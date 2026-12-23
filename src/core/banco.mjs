/**
 * banco.mjs — a camada de dados sobre Postgres (ADR-0060).
 *
 * Substitui `core/db.mjs` (SQLite) mantendo os MESMOS NOMES de export e a mesma
 * semântica, agora assíncrona. Os dois convivem durante a O.3, e `db.mjs` morre
 * quando o último dos 30 arquivos migrar para cá.
 *
 * ## O que mudou de significado, e não só de dialeto
 *
 * `abrir()` não recebe mais um CAMINHO — recebe um SCHEMA. É o ADR-0041 dito em
 * Postgres: um assinante é `tenant_<slug>`, o registro é `registro`, e não
 * existe `tenant_id` em lugar nenhum (regra 18). O handle devolvido não é uma
 * conexão: é um par (schema, pool), e a conexão é tomada emprestada por unidade
 * de trabalho.
 *
 * `verificarPragmas` e `verificarIntegridade` não têm equivalente em Postgres —
 * não há PRAGMA, e `integrity_check` é um problema do ARQUIVO, que deixou de
 * existir. O que os substitui é o §4.B B2 do plano: três fatos conferíveis —
 * conectividade, versão do schema aplicado, ausência de migration pendente.
 *
 * ## ⛔ Por que TODA consulta roda dentro de uma transação
 *
 * `search_path` é estado de SESSÃO. O pooler do Supabase opera em modo
 * TRANSAÇÃO: a conexão de servidor é reatribuída a cada transação, e um `SET`
 * solto vazaria o `search_path` de um assinante para a requisição do próximo —
 * o colapso exato que o ADR-0041 existe para impedir, e sem erro nenhum para
 * denunciá-lo.
 *
 * `set_config(..., true)` é LOCAL à transação, e por isso a transação não é
 * opcional aqui: é o que torna o vazamento impossível por construção.
 *
 * ⚠️ O preço é medido e conhecido: uma consulta avulsa custa quatro idas de rede
 * (`begin`, `set_config`, a consulta, `commit`) em vez de uma. É por isso que
 * `transacao()` deixa de ser só uma garantia de atomicidade e passa a ser também
 * o caminho RÁPIDO — ela paga o `begin`/`set_config` uma vez para N consultas.
 * Ver armadilha 59: um laço de 500 parcelas fora de `transacao()` são 2000
 * viagens de rede.
 *
 * ⛔ E o `search_path` NUNCA é concatenado (regra 20): vai como parâmetro `$1`
 * de `set_config`, e o schema é validado por forma antes de sair daqui.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { pool as poolPadrao } from './conexao.mjs';
import { configuracaoDeChaves } from './chaves-dados.mjs';

export class ErroDeBanco extends Error {
  constructor(mensagem, causa) {
    super(mensagem);
    this.name = 'ErroDeBanco';
    if (causa) this.cause = causa;
  }
}

/**
 * Os schemas da PLATAFORMA — os que não são de assinante nenhum.
 *
 * `public` não está aqui, e a ausência é a regra 17: nada do produto vive lá,
 * porque o PostgREST publica `public` com a chave anônima.
 */
const ESQUEMAS_PLATAFORMA = new Set(['registro']);

/**
 * A forma de um schema de assinante.
 *
 * ⛔ Espelha `FORMA_TENANT` de `core/tenant.mjs` com o prefixo já aplicado, e o
 * teto continua sendo o do Postgres: `length('tenant_')` + 56 = 63 bytes, o
 * `max_identifier_length`. Alargar aqui sem alargar lá (e `util.slug_valido`)
 * reabre a mina 1 por um lado só.
 */
const FORMA_SCHEMA_TENANT = /^tenant_[a-z0-9][a-z0-9-]{2,55}$/;

/**
 * O `search_path` de um schema, montado num lugar só.
 *
 * `util` entra porque `sem_acento` e `slug_valido` vivem lá; `extensions`
 * porque `unaccent` vive lá. ⛔ `public` NÃO entra, e a omissão é deliberada:
 * um objeto que só resolvesse por `public` estaria em `public`, o que a regra
 * 17 proíbe — e o erro de "não existe" é o que denuncia isso.
 */
function caminhoDeBusca(schema) {
  return `${schema.includes('-') ? `"${schema}"` : schema}, util, extensions, pg_temp`;
}

async function configurarTransacao(cliente, schema) {
  // Uma única ida ao banco, também quando a cifra está ativa. Os valores
  // continuam parametrizados e locais à transação, inclusive ao trocar escopo.
  const escopo = "select set_config('search_path', $1, true), set_config('yf.escopo', $2, true)";
  const parametros = [caminhoDeBusca(schema), schema];
  const chaves = configuracaoDeChaves();
  if (!chaves) return cliente.query(escopo, parametros);
  await cliente.query(
    escopo + ", set_config('yf.chaves_dados', $3, true), "
    + "set_config('yf.versao_chave_dados', $4, true), set_config('yf.chave_indices', $5, true)",
    [...parametros, JSON.stringify(chaves.chaves), chaves.atual, chaves.indice],
  );
}

function validarSchema(schema) {
  const nome = String(schema ?? '').trim();
  if (!nome) throw new ErroDeBanco('abrir() exige o schema; sem ele não há de quem é o banco');
  if (ESQUEMAS_PLATAFORMA.has(nome)) return nome;
  if (FORMA_SCHEMA_TENANT.test(nome)) return nome;
  // O nome NÃO entra na mensagem: pode ter vindo do cliente, e ecoar entrada
  // literal em erro é refletor de conteúdo (mesma regra de `ErroDeTenant`).
  throw new ErroDeBanco('schema fora da forma');
}

const INTERNO = Symbol('banco.interno');

/**
 * ⛔ O ESTADO DA TRANSAÇÃO É DA REQUISIÇÃO, e não do handle (N-8 da triagem,
 * a causa-raiz registrada como qa-postgres A).
 *
 * O cliente emprestado e a profundidade moravam em campos do `Banco`. Só que o
 * `Banco` de um assinante é UM por instância (`http/tenants.mjs` o guarda em
 * cache), e todas as requisições dele o compartilham. A segunda requisição que
 * chegava com a transação da primeira aberta via `profundidade > 0` e entrava
 * NELA: virava SAVEPOINT na mesma conexão, as duas se intercalavam, e as duas
 * falhavam (`current transaction is aborted`, `savepoint "sp_3" does not
 * exist`). Uma leitura solta de outra requisição também rodava dentro da
 * transação alheia, vendo trabalho não commitado.
 *
 * `AsyncLocalStorage` dá a cada cadeia assíncrona o próprio mapa
 * `handle → { cliente, profundidade }`. Quem está DENTRO de uma `transacao()`
 * enxerga o cliente dela, inclusive nas chamadas aninhadas; quem vem de outra
 * requisição não enxerga nada e toma a própria conexão.
 *
 * ⚠️ `encerrado` existe porque o contexto sobrevive à transação em tudo o que
 * foi disparado de dentro dela e não foi esperado (um timer, uma promessa
 * solta). Sem a marca, esse código usaria um cliente que já voltou ao pool e
 * que pode estar na mão de outro assinante.
 */
const CONTEXTO = new AsyncLocalStorage();

function estadoDe(banco) {
  const estado = CONTEXTO.getStore()?.get(banco);
  if (estado?.suspenso || (estado?.dentroDeEscopo && estado.encerrado)) {
    throw new ErroDeBanco('o banco está fora do escopo da operação atual');
  }
  return estado && !estado.encerrado ? estado : null;
}

/**
 * Um handle de banco: um schema e o pool de onde se toma conexão emprestada.
 *
 * ⛔ NÃO é uma conexão. Guardar conexão por handle furaria a armadilha 64 — o
 * pool existe justamente para que N handles compartilhem M conexões.
 */
class Banco {
  #schema;
  #pool;

  constructor(schema, pool) {
    this.#schema = schema;
    this.#pool = pool;
  }

  get schema() {
    return this.#schema;
  }

  /**
   * A superfície que `transacao()` usa. Atrás de um Symbol para não virar API
   * pública por acidente. ⚠️ Não há cliente nem profundidade aqui: eles são da
   * requisição, e moram em `CONTEXTO`.
   */
  get [INTERNO]() {
    return {
      pool: this.#pool,
      schema: this.#schema,
    };
  }

  /**
   * Roda `fn(cliente)` com o `search_path` correto.
   *
   * Dentro de transação, reusa o cliente emprestado — é a regra 21: uma
   * transação, uma conexão. Fora dela, abre uma transação implícita, porque é
   * ela que torna o `set_config` local (ver o cabeçalho).
   */
  async #comCliente(fn) {
    const estado = estadoDe(this);
    if (estado) return fn(estado.cliente);

    const cliente = await this.#pool.connect();
    // ⛔ A soltura é guardada AGORA, e não lida no `finally` (AUD-003). A razão
    // inteira está em `transacao()`.
    const soltarEmprestimo = cliente.release;
    try {
      await cliente.query('begin');
      await configurarTransacao(cliente, this.#schema);
      const resultado = await fn(cliente);
      await cliente.query('commit');
      return resultado;
    } catch (e) {
      try {
        await cliente.query('rollback');
      } catch (eRollback) {
        // O erro original é o que importa; o do rollback vai anexado.
        e.erroDeRollback = eRollback;
      }
      throw e;
    } finally {
      soltarEmprestimo();
    }
  }

  /** Uma linha ou `null`. Substitui `.get()`. */
  async um(sql, params = []) {
    const r = await this.#comCliente((c) => c.query(sql, params));
    return r.rows[0] ?? null;
  }

  /** Todas as linhas. Substitui `.all()`. */
  async todos(sql, params = []) {
    const r = await this.#comCliente((c) => c.query(sql, params));
    return r.rows;
  }

  /**
   * Executa e devolve `{ linhas, rows }`. Substitui `.run()`.
   *
   * ⛔ `linhas` é `rowCount`, e NÃO `.changes` (armadilha 56). `rows` vem junto
   * porque em Postgres o id de um INSERT sai por `RETURNING` e não por
   * `lastInsertRowid` (armadilha 55) — e um INSERT que perdeu o `RETURNING` na
   * conversão devolve `rows: []`, não erro (armadilha 62). Quem precisa do id
   * usa `um()` com `RETURNING`, que devolve `null` de forma visível.
   */
  async executar(sql, params = []) {
    const r = await this.#comCliente((c) => c.query(sql, params));
    return { linhas: r.rowCount ?? 0, rows: r.rows };
  }

  /**
   * SQL BRUTO, sem parâmetro, possivelmente com vários comandos. Substitui
   * `.exec()`.
   *
   * ⛔ NÃO ACEITA PARÂMETRO, E A RECUSA É O PONTO. O protocolo simples do
   * Postgres — o único que aceita mais de um comando por chamada — não tem
   * onde vincular valor, então SQL montado por concatenação seria a única forma
   * de usar esta função com dado variável. Ela existe para UM caso: aplicar um
   * arquivo de migration, que é texto do repositório e nunca do cliente.
   *
   * ⛔ Se você chegou aqui querendo interpolar um valor, o que você quer é
   * `executar(sql, params)`. Se o valor é um NOME DE OBJETO (schema, tabela),
   * o que você quer é validar a forma e usar `quote_ident` no lado do banco —
   * ver `util.schema_do_tenant`.
   *
   * ⚠️ Com mais de um comando o `pg` devolve um ARRAY de resultados, e não um
   * resultado. `linhas` soma o `rowCount` de todos; um `create table` contribui
   * com zero, o que é o esperado.
   */
  async exec(sql) {
    const r = await this.#comCliente((c) => c.query(sql));
    const lista = Array.isArray(r) ? r : [r];
    return { linhas: lista.reduce((soma, x) => soma + (x?.rowCount ?? 0), 0) };
  }
}

function interno(banco) {
  const i = banco?.[INTERNO];
  if (!i) throw new ErroDeBanco('esperava um handle de banco aberto por abrir()');
  return i;
}

/**
 * Abre um handle para um schema. NÃO conecta — a conexão vem por uso.
 *
 * ⛔ Não existe default de schema. Um default aqui serviria o banco de outra
 * pessoa, que é a mesma razão pela qual `core/tenant.mjs` falha fechado.
 */
export function abrir(schema, { pool = null } = {}) {
  return new Banco(validarSchema(schema), pool ?? poolPadrao());
}

/** O schema de um assinante, montado num lugar só. Espelha `util.schema_do_tenant`. */
export function schemaDoTenant(slug) {
  return validarSchema(`tenant_${String(slug ?? '').trim()}`);
}

/**
 * Executa `fn` dentro de uma transação. Aninha com SAVEPOINT.
 *
 * ⛔ Toma UM cliente do pool e faz tudo nele (regra 21). `BEGIN` numa conexão e
 * `COMMIT` noutra corrompe o raciocínio inteiro, e o `finally` que devolve o
 * cliente é o que impede o pool de secar quando `fn` lança.
 *
 * ⛔ O cliente é devolvido DEPOIS do `COMMIT`, nunca antes (armadilha 60).
 */
export async function transacao(banco, fn, { repetivel = false, somenteLeitura = false } = {}) {
  const i = interno(banco);
  const estado = estadoDe(banco);
  if (estado && somenteLeitura && !estado.somenteLeitura) {
    throw new Error('não é possível iniciar validação somente leitura dentro de transação de escrita');
  }

  if (!estado) {
    const cliente = await i.pool.connect();
    /**
     * ⛔ A SOLTURA É GUARDADA NA HORA DO EMPRÉSTIMO, e não lida no `finally`
     * (AUD-003, achado A3-01).
     *
     * O pg-pool troca `client.release` a CADA empréstimo, por uma função que
     * só vale uma vez. Lida no `finally`, ela é a do empréstimo que estiver em
     * curso naquele momento: se qualquer outro código devolveu este cliente
     * antes da hora, o próximo assinante já o tomou, e o `finally` daqui
     * soltaria o empréstimo DELE, com a transação dele aberta. O terceiro
     * assinante receberia o cliente, mudaria o `search_path`, e o segundo
     * passaria a ler e gravar no schema do terceiro.
     *
     * Guardada aqui, uma segunda soltura LANÇA (`already been released`) em vez
     * de liberar o que é de outro. Falhar alto é a única saída certa.
     */
    const soltarEmprestimo = cliente.release;
    // O estado desta transação. Só quem roda DENTRO de `fn` o enxerga (N-8).
    const proprio = { cliente, profundidade: 1, encerrado: false, somenteLeitura };
    try {
      await cliente.query((repetivel ? 'begin isolation level repeatable read' : 'begin') + (somenteLeitura ? ' read only' : ''));
      await configurarTransacao(cliente, i.schema);
      // O mapa é COPIADO: uma transação em outro handle, aberta mais acima na
      // mesma requisição, continua visível aqui dentro.
      const mapa = new Map(CONTEXTO.getStore() ?? []);
      mapa.set(banco, proprio);
      const resultado = await CONTEXTO.run(mapa, () => fn(banco));
      await cliente.query('commit');
      return resultado;
    } catch (e) {
      try { await cliente.query('rollback'); } catch (erro) { e.erroDeRollback ??= erro; }
      throw e;
    } finally {
      proprio.encerrado = true;
      soltarEmprestimo();
    }
  }

  const ponto = `sp_${estado.profundidade}`;
  const { cliente } = estado;
  await cliente.query(`savepoint ${ponto}`);
  estado.profundidade += 1;
  let resultado;
  try {
    resultado = await fn(banco);
  } catch (e) {
    estado.profundidade -= 1;
    try {
      await cliente.query(`rollback to ${ponto}`);
      await cliente.query(`release ${ponto}`);
    } catch (eRollback) {
      e.erroDeRollback = eRollback;
    }
    throw e;
  }
  estado.profundidade -= 1;
  await cliente.query(`release ${ponto}`);
  return resultado;
}

/**
 * Mantém as travas atuais e executa uma etapa sequencial no schema de um
 * assinante já resolvido. O savepoint restaura o escopo em caso de falha.
 */
export async function comEscopoNaTransacao(banco, destino, executar) {
  const origem = interno(banco);
  const alvo = interno(destino);
  const estado = estadoDe(banco);
  if (!estado || estado.dentroDeEscopo || banco === destino || estadoDe(destino)
    || origem.pool !== alvo.pool || !FORMA_SCHEMA_TENANT.test(alvo.schema)) {
    throw new ErroDeBanco('o destino exige uma transação e um handle de assinante do mesmo pool');
  }

  try {
    const tarefa = transacao(banco, async () => { // await-ok: suspende a origem antes de aguardar o savepoint.
      await configurarTransacao(estado.cliente, alvo.schema);
      const escopo = { ...estado, suspenso: false, dentroDeEscopo: true };
      const mapa = new Map(CONTEXTO.getStore());
      mapa.set(banco, { suspenso: true });
      mapa.set(destino, escopo);
      let resultado;
      try {
        resultado = await CONTEXTO.run(mapa, () => executar(destino));
      } finally {
        escopo.encerrado = true;
      }
      await configurarTransacao(estado.cliente, origem.schema);
      return resultado;
    });
    // A transação aninhada já reservou o savepoint. Bloqueia inclusive as
    // outras tarefas da transação externa até restaurar ou desfazer o escopo.
    estado.suspenso = true;
    return await tarefa;
  } finally {
    estado.suspenso = false;
  }
}

/**
 * Há transação aberta neste handle, NA REQUISIÇÃO QUE PERGUNTA?
 *
 * ⚠️ A resposta é da cadeia assíncrona que chama, e não do handle (N-8). Uma
 * requisição que não abriu transação ouve "não", mesmo com outra em voo no
 * mesmo handle; ouvir "sim" a faria rodar sem transação própria.
 */
export async function inserirOuAtualizar(banco, inserir, atualizar) {
  return transacao(banco, async (b) => {
    try {
      return await transacao(b, inserir);
    } catch (e) {
      if (e.code !== '23505') throw e;
      return atualizar(b);
    }
  });
}

export function emTransacao(banco) {
  interno(banco);
  return estadoDe(banco) !== null;
}

/**
 * Os três fatos que substituem `verificarPragmas`/`verificarIntegridade`
 * (§4.B B2): conectividade, versão do schema aplicado, migration pendente.
 *
 * ⛔ NÃO é `integrity_check`, e a diferença importa: aquilo verificava o
 * ARQUIVO, que deixou de existir. Isto verifica que o banco responde e que o
 * schema que o código pressupõe é o que está lá.
 *
 * `pendentes` chega de fora porque quem sabe quais migrations EXISTEM é
 * `core/migracoes.mjs`, e ele lê disco — este módulo não lê disco nenhum.
 */
export async function verificarIntegridade(banco, { pendentes = [] } = {}) {
  const problemas = [];

  let versaoSchema = null;
  try {
    const consultar = (db) => db.um('select max(numero) as v from _migrations');
    // A falha vira diagnóstico. Dentro de um snapshot, o savepoint evita
    // que o PostgreSQL transforme o COMMIT do leitor em rollback silencioso.
    const linha = await (estadoDe(banco) ? transacao(banco, consultar) : consultar(banco));
    versaoSchema = linha?.v === null || linha?.v === undefined ? 0 : Number(linha.v);
  } catch (e) {
    if (estadoDe(banco) && e?.erroDeRollback) throw e;
    problemas.push({ tipo: 'conectividade', detalhe: 'não foi possível verificar o banco' });
    return { ok: false, problemas, versaoSchema: null };
  }

  for (const nome of pendentes) {
    problemas.push({ tipo: 'migracao_pendente', detalhe: String(nome) });
  }

  return { ok: problemas.length === 0, problemas, versaoSchema };
}

/**
 * Nomes das tabelas do schema deste handle.
 *
 * ⛔ Filtra pelo schema do handle, e não por `current_schema()` (armadilha 65):
 * `current_schema()` depende do `search_path`, e um `search_path` errado faria
 * esta função descrever o banco de outra pessoa.
 */
export async function tabelasDeUsuario(banco) {
  const linhas = await banco.todos(
    `select table_name from information_schema.tables as t
      where table_schema = $1 and (
        (table_type = 'BASE TABLE' and left(table_name, 4) <> '_yf_')
        or (table_type = 'VIEW' and exists (
          select 1 from information_schema.tables as fisico
           where fisico.table_schema = t.table_schema and fisico.table_type = 'BASE TABLE'
             and fisico.table_name = '_yf_' || t.table_name
        ))
      )
      order by table_name`,
    [banco.schema],
  );
  return linhas.map((r) => r.table_name);
}

/**
 * O tamanho ocupado pelo schema, em bytes.
 *
 * ⚠️ `sum()` de `bigint` devolve `numeric`, que o `pg` entrega como STRING
 * (armadilha 52). A conversão acontece AQUI, na borda, e recusa em vez de
 * arredondar em silêncio se algum dia passar do inteiro seguro do JS.
 */
export async function tamanhoDoBancoBytes(banco) {
  const linha = await banco.um(
    `select coalesce(sum(pg_total_relation_size(c.oid)), 0)::text as bytes
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = $1 and c.relkind in ('r', 'm', 't')`,
    [banco.schema],
  );
  const bytes = Number(linha?.bytes ?? 0);
  if (!Number.isSafeInteger(bytes)) {
    throw new ErroDeBanco(`tamanho do schema passou do inteiro seguro do JS: ${linha?.bytes}`);
  }
  return bytes;
}

/**
 * Solta o que este handle estiver segurando. NÃO fecha o pool.
 *
 * ⛔ O pool é módulo-global e vive além de qualquer handle (armadilha 64) —
 * quem o fecha é `conexao.fechar()`, no fim do processo. Fechar o pool aqui
 * derrubaria a conexão de todos os outros assinantes servidos pela mesma
 * instância.
 */
export async function fechar(banco) {
  /**
   * ⛔ `fechar()` NÃO TOCA EM CLIENTE NENHUM (AUD-003, achado A3-01).
   *
   * Ela mandava `rollback` e devolvia `i.cliente` ao pool. Só que o handle só
   * segura cliente DENTRO de `transacao()`, então `i.cliente` preenchido quer
   * dizer exatamente uma coisa: há uma transação em voo, de OUTRA requisição,
   * neste handle compartilhado (`fecharTenant` chama isto no handle do cache,
   * na exclusão de um assinante). Devolver esse cliente entregava-o ao próximo
   * assinante com a transação original ainda viva no código.
   *
   * Quem solta o cliente de uma transação é o `finally` dela, e mais ninguém.
   * Fora de transação o handle não segura conexão, e não há o que soltar.
   *
   * A validação do argumento fica: `fechar(algoQueNãoÉHandle)` continua sendo
   * um não-fazer silencioso, como sempre foi.
   */
  void banco?.[INTERNO];
}
