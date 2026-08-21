/**
 * manutencao.mjs — operar a FROTA: migrar todos, restaurar um, apagar os
 * vencidos, contar quantos são.
 *
 * Fica ao lado de `provisionar.mjs` e `cobranca.mjs`, e não em `core/`, pela
 * mesma razão dos dois: orquestra camadas (registro, tenant, banco, backup) e
 * usa `prepararBanco`. `core/` não pode importar `app.mjs` sem inverter a
 * direção das dependências.
 *
 * ## ⛔ O risco que este arquivo existe para fechar
 *
 * Até a Fase D, o banco de cada assinante era migrado **quando ele aparecia** —
 * na primeira requisição dele, uma por vez, pelo resolvedor de
 * `http/tenants.mjs`. Isso funciona e esconde a pergunta que importa numa
 * frota: *quantos ainda faltam, e qual falhou?* Com N clientes, uma migration
 * nova entra em produção em N momentos diferentes, e o primeiro que falha só é
 * descoberto quando aquela pessoa reclama.
 *
 * ⚠️ E na função do Vercel isso deixou de ser só inconveniente: ela **não migra
 * sozinha** (ver o cabeçalho de `prepararBanco`), porque N instâncias
 * concorrentes colidiriam na chave primária de `_migrations`. Migrar a frota
 * daqui, à mão e serializado, passou de "boa prática" a **único caminho**.
 *
 * ## As quatro regras da migração em massa
 *
 *   1. **falha num tenant NÃO aborta os outros.** Abortar deixaria metade da
 *      frota numa versão de schema e metade noutra — a pior saída possível,
 *      pior até que não ter migrado ninguém, porque não há estado a que voltar;
 *   2. **o relatório nomeia quem falhou**, com o motivo. Um resumo que só diz
 *      "3 de 4" obriga a ir procurar no log qual foi;
 *   3. **resguardo antes, POR TENANT.** O executor de `core/migracoes.mjs`
 *      EXIGE `antesDeAplicar` em schema com histórico — ele lança em vez de
 *      migrar sem cópia. Quem chama daqui injeta o dump;
 *   4. **lista vazia não é sucesso.** Ver `migrarTenants`.
 *
 * ## O que ele NÃO faz
 *
 * Não roda em paralelo. ⚠️ O motivo MUDOU e vale registrar: antes era disputa
 * de I/O no mesmo volume; agora é o pool. `YF_PG_POOL_MAX` é 3 por default, e N
 * migrações concorrentes disputariam três conexões — o paralelismo aparente
 * viraria fila, com a diferença de que uma falha no meio ficaria mais difícil de
 * atribuir. Se um dia doer, o número que justifica a mudança tem de ser medido
 * antes.
 */
import path from 'node:path';
import process from 'node:process';
import { prepararTenant, prepararRegistro, DIR_MIGRATIONS } from './app.mjs';
import { abrir, fechar, transacao, tabelasDeUsuario } from './core/banco.mjs';
import { criarBackup, dumpLogico, ErroDeBackup } from './core/backup.mjs';
import { listarSchemasDeTenant, schemaExiste } from './core/esquemas.mjs';
import { validarTenant } from './core/tenant.mjs';
import { excluirAssinante } from './core/exclusao.mjs';
import * as assinantes from './core/assinantes.mjs';
import * as log from './core/log.mjs';

/**
 * O resguardo pré-migração, injetado no executor.
 *
 * ⛔ Ele é OBRIGATÓRIO em schema com histórico — `migrar` lança sem ele. Quando
 * `dirBackups` não é informado, a migração de um schema já povoado **falha**, e
 * é isso que se quer: melhor um comando que recusa do que uma frota migrada sem
 * cópia de segurança nenhuma.
 */
function resguardo(dirBackups) {
  if (!dirBackups) return null;
  return async (banco, primeiraPendente) => {
    const numero = String(primeiraPendente.numero).padStart(3, '0');
    return criarBackup(banco, dirBackups, { prefixo: `pre-migracao-${numero}` });
  };
}

/**
 * Migra o SCHEMA de TODOS os assinantes, mais o registro.
 *
 * Devolve o relatório inteiro — nunca lança por falha de um tenant. Lançar seria
 * a regra 1 ao contrário: a primeira exceção levaria embora a informação sobre
 * todos os outros, que é justamente o que se veio buscar.
 *
 * ⛔ `ok: false` quando a lista está VAZIA, e isso é decisão, não desleixo. Numa
 * máquina de produção, a causa esmagadoramente mais provável de não haver schema
 * de assinante nenhum é `DATABASE_URL` apontando para o banco errado — e
 * responder "tudo certo, migrei todos os zero clientes" é verdadeiro e é a
 * mensagem exatamente ao contrário do que se precisa ouvir. Quem realmente não
 * tem assinante nenhum lê `vazio: true` e o motivo, e segue.
 */
export async function migrarTenants({
  dirMigrations = DIR_MIGRATIONS,
  dirBackups = null,
  silencioso = false,
  aoTerminarTenant = null,
} = {}) {
  const encontrados = await listarSchemasDeTenant();

  const relatorio = {
    dirMigrations: path.resolve(dirMigrations),
    iniciadoEm: new Date().toISOString(),
    total: encontrados.length,
    migrados: 0,
    falharam: 0,
    vazio: encontrados.length === 0,
    motivo: null,
    registro: null,
    tenants: [],
    ok: false,
  };

  // O REGISTRO primeiro. Ele não é um tenant — tem sequência própria de
  // migrations — e é o schema que diz quem é a frota. Deixá-lo de fora faria
  // "migrei a frota" pular justamente a lista da frota.
  relatorio.registro = await migrarRegistro({ dirBackups });
  if (!silencioso) {
    const r = relatorio.registro;
    log[r.erro ? 'erro' : 'info']('frota', `registro: ${r.erro ?? `${r.aplicadas.length} migration(s)`}`);
  }

  for (const tenant of encontrados) {
    const linha = await migrarUm(tenant, dirMigrations, dirBackups);
    relatorio.tenants.push(linha);
    if (linha.erro) relatorio.falharam += 1;
    else relatorio.migrados += 1;
    if (!silencioso) {
      const resumo = linha.erro ? `FALHOU: ${linha.erro}` : `${linha.aplicadas.length} migration(s)`;
      log[linha.erro ? 'erro' : 'info']('frota', `${tenant}: ${resumo} (${linha.duracaoMs}ms)`);
    }
    if (aoTerminarTenant) aoTerminarTenant(linha);
  }

  relatorio.terminadoEm = new Date().toISOString();

  if (relatorio.vazio) {
    relatorio.motivo = 'nenhum schema de assinante encontrado — confira DATABASE_URL';
    relatorio.ok = false;
  } else {
    relatorio.ok = relatorio.falharam === 0 && relatorio.registro.erro === null;
    if (!relatorio.ok) relatorio.motivo = `${relatorio.falharam} assinante(s) falharam`;
  }

  return relatorio;
}

/**
 * Um tenant. Nunca lança: a exceção vira campo do relatório.
 *
 * Reusa `prepararTenant` de propósito, e não uma abertura própria: é ele quem
 * conhece a ordem (migrar → verificar), e uma segunda versão dela divergiria da
 * primeira na primeira mudança.
 */
async function migrarUm(tenant, dirMigrations, dirBackups) {
  const inicio = process.hrtime.bigint();
  const linha = { tenant, aplicadas: [], backup: null, versaoSchema: null, erro: null, duracaoMs: 0 };
  let preparado = null;

  try {
    preparado = await prepararTenant(tenant, {
      dirMigrations,
      antesDeAplicar: resguardo(dirBackups),
      silencioso: true,
    });
    linha.aplicadas = preparado.migracoesAplicadas.map((m) => m.nome);
    linha.backup = preparado.backupPreMigracao;
    linha.versaoSchema = preparado.versaoSchema;
  } catch (e) {
    // `e.message` e nada além: o motivo tem de caber numa linha de relatório, e
    // o stack não acrescenta nada a quem opera. Quem quiser o stack roda o
    // comando de novo com o tenant nomeado.
    linha.erro = String(e?.message ?? e);
  } finally {
    if (preparado?.db) {
      try { await fechar(preparado.db); } catch { /* já solto */ }
    }
    linha.duracaoMs = Number((process.hrtime.bigint() - inicio) / 1000000n);
  }

  return linha;
}

/** O schema do registro. Mede o antes e o depois do histórico. */
async function migrarRegistro({ dirBackups = null } = {}) {
  const linha = { schema: 'registro', aplicadas: [], erro: null };
  let preparado = null;
  try {
    preparado = await prepararRegistro({
      antesDeAplicar: resguardo(dirBackups),
      silencioso: true,
    });
    linha.aplicadas = preparado.migracoesAplicadas.map((m) => m.nome);
  } catch (e) {
    linha.erro = String(e?.message ?? e);
  } finally {
    if (preparado?.db) {
      try { await fechar(preparado.db); } catch { /* já solto */ }
    }
  }
  return linha;
}

// ---------------------------------------------------------------------------
// Restauração
// ---------------------------------------------------------------------------

/** O prefixo da cópia de segurança que a restauração tira antes de sobrescrever. */
export const PREFIXO_PRE_RESTAURACAO = 'pre-restauracao';

/** A primeira linha de todo dump lógico, e o que faz a guarda de pertencimento. */
const RE_CABECALHO_DUMP = /^--\s*yFinnance — dump lógico de (tenant_[a-z0-9-]+)\s*$/m;

/**
 * Devolve o schema de UM assinante ao conteúdo de um backup dele.
 *
 * ⛔ A ORDEM É A GARANTIA INTEIRA, e ela é: (1) o backup é deste assinante?
 * (2) o backup presta? (3) só então guarda o estado atual e sobrescreve.
 * Aplicar primeiro e conferir depois troca um backup ruim pelo banco bom, que é
 * a única classe de operação deste app capaz de destruir dado de cliente sem
 * volta.
 *
 * ## ⚠️ A GUARDA DE PERTENCIMENTO FICOU MELHOR, e vale dizer por quê
 *
 * Em SQLite ela era de CAMINHO, e o comentário desta função explicava a
 * limitação com todas as letras: *"dois bancos de assinante são indistinguíveis
 * por dentro — mesmo schema, e o `usuario_id = 1` de cada um. Nenhuma inspeção
 * do arquivo separa os dois."* Era verdade, e por isso a única separação
 * possível era a pasta em que o arquivo estava.
 *
 * O dump lógico **diz de quem ele é**, na primeira linha:
 * `-- yFinnance — dump lógico de tenant_<slug>`. A guarda passa a ser de
 * CONTEÚDO, e é estritamente mais forte: um arquivo movido de lugar continua
 * sabendo a quem pertence, e mover não engana mais ninguém.
 *
 * ⛔ Ela NÃO é opcional e não tem `--forcar`. Restaurar o dump de A sobre o
 * schema de B entrega o financeiro de uma pessoa a outra.
 *
 * ⚠️ Exige que ninguém esteja usando aquele assinante. É comando de operação, e
 * a troca acontece dentro de UMA transação: quem estiver lendo no meio dela vê o
 * estado antigo até o commit, e o novo depois — nunca metade.
 */
export async function restaurarTenant(tenant, caminhoBackup, { agora = new Date(), dirBackups = null } = {}) {
  const fs = await import('node:fs');
  validarTenant(tenant);
  const schema = `tenant_${tenant}`;
  const origem = path.resolve(String(caminhoBackup ?? ''));

  if (!fs.existsSync(origem)) throw new ErroDeBackup(`backup não encontrado: ${origem}`);
  const sql = fs.readFileSync(origem, 'utf8');

  // 1. É backup DESTE assinante? Ver o cabeçalho.
  const cabecalho = RE_CABECALHO_DUMP.exec(sql);
  if (!cabecalho) {
    throw new ErroDeBackup(
      'este arquivo não tem o cabeçalho de um dump do yFinnance; não dá para saber de quem ele é, '
      + 'e restaurar sem saber entregaria o banco de uma pessoa a outra',
    );
  }
  if (cabecalho[1] !== schema) {
    throw new ErroDeBackup(
      `este backup é de ${cabecalho[1]}, e não de ${schema}; restaurar o backup de outro assinante `
      + 'entregaria o banco de uma pessoa a outra',
    );
  }

  // 2. O backup presta? Um dump truncado no meio é o caso realista — disco
  // cheio, processo morto —, e ele tem `begin;` sem `commit;`.
  if (!/^begin;$/m.test(sql) || !/^commit;$/m.test(sql)) {
    throw new ErroDeBackup('o backup está truncado: falta `begin;` ou `commit;`. Não é seguro aplicá-lo.');
  }
  if (!(await schemaExiste(tenant))) {
    throw new ErroDeBackup(
      `o schema ${schema} não existe. O dump lógico NÃO traz DDL: crie e migre o assinante antes `
      + '(ver o cabeçalho de `core/backup.mjs`).',
    );
  }

  const banco = abrir(schema);
  try {
    // 3. Guarda o estado atual. Se o schema vivo estiver ilegível, não há o que
    // guardar — e é justamente esse o caso em que a restauração mais é
    // necessária, então ele não pode ser motivo para recusar.
    let seguranca = null;
    if (dirBackups) {
      try {
        seguranca = await criarBackup(banco, dirBackups, { prefixo: PREFIXO_PRE_RESTAURACAO, agora });
      } catch (e) {
        seguranca = null;
        log.aviso('restaurar', `não foi possível guardar o estado atual (${e.message}); ele provavelmente já está ilegível`);
      }
    } else {
      log.aviso('restaurar', '⛔ SEM dirBackups: o estado atual NÃO está sendo guardado antes da troca.');
    }

    // 4. A troca, dentro de UMA transação.
    //
    // ⛔ `delete` e não `truncate`: `audit_log` tem trigger que barra TRUNCATE
    // (é tabela append-only), e um `truncate` aqui abortaria a restauração
    // inteira no meio. `delete` respeita o trigger e é revertível pelo rollback.
    const tabelas = await tabelasDeUsuario(banco);
    const resultado = await transacao(banco, async (b) => {
      for (const t of tabelas) {
        if (t === '_migrations') continue;
        await b.exec(`delete from "${t}"`);
      }
      // O dump traz o próprio `begin;`/`commit;`. Eles são retirados: já
      // estamos DENTRO de uma transação, e um `commit;` no meio dela fecharia a
      // transação cedo demais — deixando o resto dos `insert`s fora dela.
      const corpo = sql.replace(/^begin;$/m, '').replace(/^commit;$/m, '');
      await b.exec(corpo);
      return { tabelas: tabelas.length };
    });

    // 5. As SEQUÊNCIAS. O dump não as traz (ver `core/backup.mjs`), e sem isto o
    // primeiro `insert` do assinante depois da restauração colidiria com um id
    // que o dump acabou de repor.
    const sequencias = await recomporSequencias(banco);

    return { tenant, schema, backup: origem, seguranca, tabelas: resultado.tabelas, sequencias };
  } finally {
    try { await fechar(banco); } catch { /* já solto */ }
  }
}

/**
 * Recoloca cada sequência de identidade acima do maior id existente.
 *
 * ⛔ Sem isto, um schema restaurado responde `duplicate key` no primeiro insert
 * do cliente — e o cliente lê "erro ao salvar" numa conta que acabou de ser
 * "restaurada com sucesso".
 *
 * ⚠️ `setval(…, max, true)` com `coalesce(max, 1)`: numa tabela vazia o `max` é
 * nulo, e `setval` com nulo lança. O `1` com `is_called = false` faz a próxima
 * chamada devolver 1, que é o começo certo.
 */
async function recomporSequencias(banco) {
  const linhas = await banco.todos(
    `select c.relname as tabela, a.attname as coluna,
            pg_get_serial_sequence(quote_ident($1) || '.' || quote_ident(c.relname), a.attname) as seq
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       join pg_attribute a on a.attrelid = c.oid
      where n.nspname = $1
        and c.relkind = 'r'
        and a.attidentity in ('a', 'd')`,
    [banco.schema],
  );

  let ajustadas = 0;
  for (const l of linhas) {
    if (!l.seq) continue;
    await banco.executar(
      `select setval($1,
                     coalesce((select max("${l.coluna}") from "${l.tabela}"), 1),
                     (select count(*) from "${l.tabela}") > 0)`,
      [l.seq],
    );
    ajustadas += 1;
  }
  return ajustadas;
}

// ---------------------------------------------------------------------------
// A retenção que EXECUTA (ADR-0046)
// ---------------------------------------------------------------------------

/**
 * Apaga os assinantes cuja retenção de 90 dias VENCEU. Modo seco por default.
 *
 * ## ⛔ O que estava errado antes desta função
 *
 * O ADR-0041 §5 promete apagar depois de 90 dias, e nada neste app era capaz de
 * fazê-lo: `excluirAssinante` existia desde a Fase B com **zero chamadores em
 * produção**. Os 90 dias acabavam e o dado ficava para sempre. Não é lentidão: é
 * o **oposto** da promessa, com a documentação afirmando o contrário.
 *
 * ## ⛔ SECO POR DEFAULT, e isso é a decisão mais importante daqui
 *
 * `aplicar` começa em `false`. Uma função cujo primeiro efeito é apagar o banco
 * de um cliente não pode ter o apagar como comportamento de quem esqueceu o
 * argumento — e o chamador de linha de comando é justamente onde se esquece. O
 * modo seco percorre a MESMA lista, com a MESMA regra, e só não chama a
 * exclusão: se o seco e o aplicado divergissem na escolha de quem entra, o seco
 * deixaria de ser ensaio e passaria a ser outra coisa.
 *
 * ## ⛔ `forcar` NUNCA é passado daqui
 *
 * `excluirAssinante` recusa sozinho quem não venceu, e é essa recusa que faz a
 * regra ter DOIS guardas independentes: o filtro desta função e a guarda de lá.
 * Passar `forcar` aqui — "eu já filtrei, ela não precisa conferir de novo" — é a
 * armadilha em forma pura: a redundância só é redundância enquanto a guarda
 * anterior estiver certa, e a anterior aqui é um `filter` a uma refatoração de
 * distância de mudar de sentido.
 *
 * ## Por que `vazio` significa outra coisa aqui, e não o que significa na frota
 *
 *   · **nenhum assinante no registro** → `vazio: true`, e isso continua sendo
 *     suspeito de `DATABASE_URL` errada (o comando devolve 3);
 *   · **nenhum assinante VENCIDO** → `vencidos: 0` e `ok: true`. É o caso
 *     normal, é o que se espera ver quase sempre, e tratá-lo como erro treinaria
 *     quem opera a ignorar a saída — que é o jeito mais rápido de perder um
 *     portão.
 *
 * ⚠️ Nem `email` nem qualquer PII entram no relatório. Ele é impresso em stdout
 * de deploy e vai para agregador de log; o `tenant` é sorteado justamente para
 * poder aparecer ali (regra 15).
 */
export async function varrerRetencao({ agora = new Date(), aplicar = false, silencioso = false } = {}) {
  const registro = await assinantes.abrirRegistro();

  const relatorio = {
    seco: !aplicar,
    iniciadoEm: new Date(agora).toISOString(),
    total: 0,
    vazio: false,
    vencidos: 0,
    apagados: 0,
    falharam: 0,
    motivo: null,
    assinantes: [],
    ok: false,
  };

  try {
    const todos = await assinantes.listar(registro);

    relatorio.total = todos.length;
    relatorio.vazio = todos.length === 0;

    const vencidos = todos.filter((a) => assinantes.retencaoVencida(a, { agora }));
    relatorio.vencidos = vencidos.length;

    for (const a of vencidos) {
      const linha = { tenant: a.tenant, retencaoAte: a.retencao_ate, apagado: false, schema: null, erro: null };
      if (aplicar) {
        /**
         * ⛔ O RELATO ANTECIPADO — escrito ANTES de apagar, e nunca silenciável.
         *
         * A linha de resultado logo abaixo é escrita DEPOIS de
         * `excluirAssinante` retornar. Um `Ctrl-C`, um OOM kill ou um timeout do
         * host entre as duas apaga o assinante e não deixa registro nenhum de
         * que ele foi apagado — e o ADR-0048 §3 decidiu que NÃO existe registro
         * de auditoria da exclusão dentro do app, justamente porque reter o
         * identificador de quem pediu para ser esquecido não cumpre exclusão. A
         * saída do comando é o único registro que existe, e ela não pode começar
         * depois do ato.
         *
         * ⚠️ Duas coisas o fazem valer, e as duas são deliberadas:
         *
         *   1. vai para o **stderr** (`log.aviso`), não para o stdout. `--json`
         *      escreve o relatório em stdout, e uma linha de progresso ali
         *      quebraria o `JSON.parse` de quem consome o comando;
         *   2. **não obedece `silencioso`.** Uma operação destrutiva que pode
         *      ser calada por completo é o defeito, não a configuração.
         *
         * `migrarTenants` NÃO ganhou o par disto, e a assimetria é medida:
         * migrar é transacional e tira resguardo pré-migração, então uma
         * interrupção no meio não perde dado. Aqui perde.
         */
        log.aviso('retencao', `APAGANDO ${a.tenant} (retenção venceu em ${a.retencao_ate})`);
        try {
          // ⛔ Só o tenant e o instante. A exclusão confere o prazo POR SI, e é
          // essa segunda conferência que faz a regra ter dois guardas
          // independentes — ver o cabeçalho.
          const r = await excluirAssinante(a.tenant, { agora, registro });
          linha.apagado = true;
          linha.schema = r.schema;
        } catch (e) {
          // Como em `migrarUm`: a exceção de um vira campo do relatório e não
          // leva embora a informação sobre os outros.
          linha.erro = String(e?.message ?? e);
          relatorio.falharam += 1;
        }
      }
      if (linha.apagado) relatorio.apagados += 1;
      relatorio.assinantes.push(linha);
      if (!silencioso) {
        const o = linha.erro
          ? `FALHOU: ${linha.erro}`
          : (linha.apagado ? 'apagado' : 'venceu (modo seco: NADA foi apagado)');
        log[linha.erro ? 'erro' : 'info']('retencao', `${a.tenant}: ${o}`);
      }
    }
  } finally {
    try { await fechar(registro); } catch { /* já solto */ }
  }

  relatorio.terminadoEm = new Date().toISOString();

  if (relatorio.vazio) {
    relatorio.motivo = 'nenhum assinante no registro — confira DATABASE_URL';
    relatorio.ok = false;
  } else {
    relatorio.ok = relatorio.falharam === 0;
    if (!relatorio.ok) relatorio.motivo = `${relatorio.falharam} assinante(s) falharam ao ser apagados`;
    else if (relatorio.seco && relatorio.vencidos > 0) {
      relatorio.motivo = `${relatorio.vencidos} assinante(s) com retenção vencida; rode com --aplicar para apagar`;
    }
  }

  return relatorio;
}

// ---------------------------------------------------------------------------
// Saber quantos são (ADR-0047)
// ---------------------------------------------------------------------------

/**
 * Conta a frota por estado, e mais o que só a comparação com o CATÁLOGO revela.
 *
 * ⛔ NÃO consulta o Stripe. Tudo o que ela devolve sai do registro local, que é
 * o que o webhook escreve — o mesmo lugar de onde o entitlement decide. Uma
 * contagem que fosse buscar a verdade no fornecedor daria um número que não é o
 * que o app usa para deixar alguém entrar, o que é pior que não ter contagem.
 *
 * ⛔ E NÃO é rota HTTP, por decisão registrada no ADR-0047 §2.
 *
 * Os dois números do fim existem porque nenhum dos outros os revelaria:
 *
 *   · `esquemasOrfaos` — schema no banco sem linha no registro. É o resíduo
 *     possível de uma exclusão interrompida entre o `drop schema` e o `delete`,
 *     e é o único estado em que há dado de cliente que **nenhuma** listagem por
 *     assinante encontra;
 *   · `semEsquema` — linha no registro sem schema. É o caso NORMAL de quem pagou
 *     e ainda não apareceu: o schema nasce na primeira requisição
 *     (`http/tenants.mjs`), não no webhook. Vem nomeado para que ninguém o
 *     confunda com o de cima, que é defeito.
 *
 * ⚠️ Os dois nomes MUDARAM (`diretoriosOrfaos` → `esquemasOrfaos`,
 * `semDiretorio` → `semEsquema`) porque a coisa que eles descrevem mudou. Manter
 * o nome antigo faria o relatório de diagnóstico da frota descrever um objeto
 * que não existe mais.
 */
export async function contarAssinantes({ agora = new Date() } = {}) {
  const registro = await assinantes.abrirRegistro();
  let todos;
  try {
    todos = await assinantes.listar(registro);
  } finally {
    try { await fechar(registro); } catch { /* já solto */ }
  }

  // A amostra sai de `ESTADOS`, e não das linhas: derivar do que existe faria um
  // estado com zero assinantes DESAPARECER da saída em vez de aparecer como 0 —
  // e "não vi `inadimplente`" e "não há nenhum inadimplente" são leituras
  // diferentes para quem opera.
  const porEstado = Object.fromEntries(assinantes.ESTADOS.map((e) => [e, 0]));
  for (const a of todos) {
    if (a.estado in porEstado) porEstado[a.estado] += 1;
    else porEstado[a.estado] = (porEstado[a.estado] ?? 0) + 1;
  }

  const noBanco = new Set(await listarSchemasDeTenant());
  const noRegistro = new Set(todos.map((a) => a.tenant));

  return {
    medidoEm: new Date(agora).toISOString(),
    total: todos.length,
    porEstado,
    comAcesso: todos.filter((a) => assinantes.temAcesso(a, { agora })).length,
    emGraca: todos.filter((a) => a.estado === 'inadimplente' && assinantes.temAcesso(a, { agora })).length,
    emRetencao: todos.filter((a) => a.estado === 'cancelada' && !assinantes.retencaoVencida(a, { agora })).length,
    retencaoVencida: todos.filter((a) => assinantes.retencaoVencida(a, { agora })).length,
    esquemasOrfaos: [...noBanco].filter((t) => !noRegistro.has(t)),
    semEsquema: [...noRegistro].filter((t) => !noBanco.has(t)),
  };
}

// `dumpLogico` é reexportado porque a ferramenta de backup manual precisa dele e
// importar `core/backup.mjs` de lá duplicaria a origem do dump.
export { dumpLogico };
