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
 * ## ⛔ A FROTA É INJETADA, e por que isso deixou de ser opcional (Fase Q)
 *
 * `migrarTenants`, `varrerRetencao` e `contarAssinantes` aceitam `registro` e
 * `tenants`. Nulos, o comportamento é o de sempre: abrir o registro global e
 * varrer todo schema `tenant_%` do banco.
 *
 * Na era do SQLite o isolamento vinha DE GRAÇA: cada teste tinha o próprio
 * `dirDados`, e "a frota" era o que estivesse naquele diretório. Em Postgres
 * não há equivalente — o banco de desenvolvimento é UM só, compartilhado por
 * todas as suítes e por quem estiver operando. Sem injeção, um
 * `migrarTenants()` disparado por um teste migra os schemas temporários de
 * qualquer outra suíte que esteja rodando ao mesmo tempo, e o resultado é uma
 * falha que não se reproduz em isolamento.
 *
 * ⛔ `tenants` é uma LISTA, nunca um prefixo de texto. A tentação é oferecer
 * `filtro: 'teste-'`, e ela está recusada: um filtro por prefixo convida
 * alguém a escrever a marca de teste num comando de produção, e a distinção
 * entre schema de teste e schema de cliente pagante voltaria a ser uma
 * comparação de strings — que é como se apaga banco de cliente sem desfazer.
 *
 * ⛔ E a injeção NÃO afrouxa a regra 4: uma lista injetada VAZIA continua
 * saindo com `ok: false`. Uma frota vazia é suspeita venha de onde vier, e
 * "migrei todos os zero clientes" é a mensagem exatamente ao contrário do que
 * quem opera precisa ouvir.
 *
 * ⚠️ Quem injeta um `registro` é DONO dele: estas funções não o fecham. Fechar
 * um handle que se recebeu deixaria o chamador com um `db` morto na mão sem
 * nunca ter pedido isso.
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
import { prepararTenant, prepararRegistro, DIR_MIGRATIONS, DIR_MIGRATIONS_REGISTRO } from './app.mjs';
import { abrir, fechar, transacao, tabelasDeUsuario } from './core/banco.mjs';
import { migrar } from './core/migracoes.mjs';
import { abrirBackup } from './core/chaves-dados.mjs';
import { criarBackup, dumpLogico, ErroDeBackup, FORMATO_LINHAS, TABELAS_CACHE_OPEN_FINANCE } from './core/backup.mjs';
import { listarSchemasDeTenant, schemaExiste } from './core/esquemas.mjs';
import { validarTenant } from './core/tenant.mjs';
import { excluirAssinante } from './core/exclusao.mjs';
import * as assinantes from './core/assinantes.mjs';
import * as log from './core/log.mjs';
import { expurgarLoginsAntigos } from './dominio/uso-admin.mjs';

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
 * ⛔ `ok: false` quando a lista está VAZIA — venha ela da descoberta ou de
 * `tenants` —, e isso é decisão, não desleixo. Numa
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
  registro = null,
  tenants = null,
} = {}) {
  const encontrados = tenants ? tenants.map(validarTenant) : await listarSchemasDeTenant();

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
  relatorio.registro = await migrarRegistro({ dirBackups, registro });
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

/**
 * O schema do registro. Mede o antes e o depois do histórico.
 *
 * ⛔ Com `registro` INJETADO, migra o handle recebido — e NÃO o schema
 * `registro` global. A alternativa (migrar o global de qualquer jeito) faria um
 * teste com registro temporário tocar o registro compartilhado do banco de
 * desenvolvimento, que é exatamente o vazamento que a injeção veio fechar.
 */
async function migrarRegistro({ dirBackups = null, registro = null } = {}) {
  const linha = { schema: registro?.schema ?? 'registro', aplicadas: [], erro: null };
  if (registro) {
    try {
      const r = await migrar(registro, DIR_MIGRATIONS_REGISTRO, { antesDeAplicar: resguardo(dirBackups) });
      linha.aplicadas = r.aplicadas.map((m) => m.nome);
    } catch (e) {
      linha.erro = String(e?.message ?? e);
    }
    // ⛔ Não fecha: o handle é de quem injetou, e fechá-lo aqui deixaria o
    // chamador com um `db` morto na mão sem nunca ter pedido isso.
    return linha;
  }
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

/**
 * A tabela que a restauração NÃO toca. Ver a seção 4 de `restaurarTenant`.
 *
 * ⛔ Nomeada numa constante para que quem procurar por `audit_log` neste arquivo
 * encontre os dois pontos de uma vez — o `delete` que não acontece e o `insert`
 * que é descartado. Separados, um deles sobreviveria a uma refatoração sozinho.
 */
const TABELA_AUDITORIA = 'audit_log';

/**
 * As linhas do dump SQL que repõem auditoria ou o cache Open Finance.
 *
 * ⚠️ Ancorada em `^…$` com `m`: casa a LINHA inteira, e as linhas de `insert`
 * que `dumpLogico` gera são de uma linha cada, por construção. Um dump com
 * `insert` quebrado em várias linhas escaparia daqui, e é por isso que o
 * gerador e este filtro moram no mesmo par de arquivos e no mesmo comentário.
 */
const TABELAS_DESCARTADAS_DUMP = [TABELA_AUDITORIA, ...TABELAS_CACHE_OPEN_FINANCE].join('|');
const RE_INSERT_DESCARTADO = new RegExp(`^insert into "(?:${TABELAS_DESCARTADAS_DUMP})" .*$`, 'gm');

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
  let sql;
  let copia;
  try {
    sql = abrirBackup(fs.readFileSync(origem, 'utf8'), schema);
    if (sql.trimStart().startsWith('{')) copia = JSON.parse(sql);
    if (copia && (copia.formato !== FORMATO_LINHAS || copia.schema !== schema || !copia.tabelas)) {
      throw new Error('formato ou schema inválido');
    }
  } catch (e) {
    throw new ErroDeBackup('backup cifrado inválido ou de outro assinante', e);
  }

  // 1. É backup DESTE assinante? Ver o cabeçalho.
  const cabecalho = RE_CABECALHO_DUMP.exec(sql);
  if (!copia && !cabecalho) {
    throw new ErroDeBackup(
      'este arquivo não tem o cabeçalho de um dump do yFinnance; não dá para saber de quem ele é, '
      + 'e restaurar sem saber entregaria o banco de uma pessoa a outra',
    );
  }
  if (!copia && cabecalho[1] !== schema) {
    throw new ErroDeBackup(
      `este backup é de ${cabecalho[1]}, e não de ${schema}; restaurar o backup de outro assinante `
      + 'entregaria o banco de uma pessoa a outra',
    );
  }

  // 2. O backup presta? Um dump truncado no meio é o caso realista — disco
  // cheio, processo morto —, e ele tem `begin;` sem `commit;`.
  if (!copia && (!/^begin;$/m.test(sql) || !/^commit;$/m.test(sql))) {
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
    // ⛔ `delete` e não `truncate`, e o motivo escrito aqui ESTAVA ERRADO — a
    // restauração não funcionava, e o comentário explicava por que funcionava.
    //
    // A versão anterior dizia: *"`audit_log` tem trigger que barra TRUNCATE, e
    // `delete` respeita o trigger"*. São três triggers, não um: `before delete
    // FOR EACH ROW`, `before update` e `before truncate`. `delete from
    // audit_log` levanta `audit_log e append-only` na primeira linha, e a
    // restauração inteira aborta. Medido na Fase Q: com uma única conta criada
    // — que já escreve auditoria —, `restaurarTenant` falhava sempre.
    //
    // `truncate` continua fora por outro motivo: ele não é revertível por
    // rollback em toda situação e derrubaria a garantia de "nunca metade".
    //
    // ## ⛔ `audit_log` NÃO ENTRA NA RESTAURAÇÃO, e isso é a decisão certa
    //
    // Ela é append-only porque é a evidência de adulteração de um ledger
    // financeiro. Restaurar um schema a um estado anterior **não pode** apagar
    // o rastro do que aconteceu desde então — se pudesse, "restaurar" seria o
    // caminho silencioso para zerar a auditoria, que é exatamente o buraco que
    // o terceiro trigger foi criado para fechar.
    //
    // Então: as linhas de auditoria vivas FICAM, e as do dump são descartadas.
    // Descartar é obrigatório e não é escolha — o dump é um retrato anterior
    // DESTE mesmo schema, suas linhas já estão lá, e reinseri-las colidiria na
    // chave de identidade.
    const tabelas = await tabelasDeUsuario(banco);
    const resultado = await transacao(banco, async (b) => {
      if (copia) return restaurarLinhas(b, tabelas, copia);
      await b.exec('set constraints all deferred');
      for (const t of tabelas) {
        if (t === '_migrations' || t === TABELA_AUDITORIA) continue;
        await b.exec(`delete from "${t}"`);
      }
      // O dump traz o próprio `begin;`/`commit;`. Eles são retirados: já
      // estamos DENTRO de uma transação, e um `commit;` no meio dela fecharia a
      // transação cedo demais — deixando o resto dos `insert`s fora dela.
      const corpo = sql
        .replace(/^begin;$/m, '')
        .replace(/^commit;$/m, '')
        .replace(RE_INSERT_DESCARTADO, '');
      await b.exec(corpo);
      await b.exec('set constraints all immediate');
      return { tabelas: tabelas.length, sequencias: await recomporSequencias(b) };
    });

    // 5. As SEQUÊNCIAS. O dump não as traz (ver `core/backup.mjs`), e sem isto o
    // primeiro `insert` do assinante depois da restauração colidiria com um id
    // que o dump acabou de repor.
    return { tenant, schema, backup: origem, seguranca, ...resultado };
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
async function restaurarLinhas(b, tabelas, copia) {
  const identificador = (nome) => '"' + nome.replaceAll('"', '""') + '"';
  const entradas = Object.entries(copia.tabelas).filter(([t]) => !TABELAS_CACHE_OPEN_FINANCE.includes(t));
  const restauraveis = tabelas.filter((t) => t !== '_migrations');
  const esperadas = restauraveis.filter((t) => !TABELAS_CACHE_OPEN_FINANCE.includes(t));
  if (entradas.length !== esperadas.length || entradas.some(([t]) => !esperadas.includes(t))) {
    throw new ErroDeBackup('as tabelas do backup diferem das tabelas do assinante');
  }

  await b.exec('set constraints all deferred');
  // O cache atual é descartado também. Restaurar um usuário antigo jamais
  // deve reativar autorizações já revogadas, nem manter extratos de outro
  // estado do assinante.
  for (const tabela of restauraveis) {
    if (tabela !== TABELA_AUDITORIA) await b.exec('delete from ' + identificador(tabela));
  }
  for (const [tabela, { colunas, dados }] of entradas) {
    if (!Array.isArray(colunas) || colunas.length === 0 || typeof dados !== 'string'
        || colunas.some((c) => typeof c !== 'string') || new Set(colunas).size !== colunas.length) {
      throw new ErroDeBackup('colunas inválidas no backup');
    }
    const alvo = identificador(b.schema) + '.' + identificador(tabela);
    const destino = colunas.map(identificador).join(', ');
    const origem = colunas.map((c) => 'r.' + identificador(c)).join(', ');
    const filtro = tabela === TABELA_AUDITORIA
      ? ' where not exists (select 1 from ' + alvo + ' atual where atual.audit_id = r.audit_id)'
      : '';
    await b.executar(
      'insert into ' + alvo + ' (' + destino + ') overriding system value select ' + origem
      + ' from jsonb_populate_recordset(null::' + alvo + ', $1::jsonb) r' + filtro,
      [dados],
    );
  }
  await b.exec('set constraints all immediate');
  return { tabelas: esperadas.length, sequencias: await recomporSequencias(b) };
}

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
export async function varrerRetencao({
  agora = new Date(), aplicar = false, silencioso = false, registro = null, tenants = null,
} = {}) {
  const reg = registro ?? await assinantes.abrirRegistro();

  const relatorio = {
    seco: !aplicar,
    iniciadoEm: new Date(agora).toISOString(),
    total: 0,
    vazio: false,
    vencidos: 0,
    apagados: 0,
    loginsExpurgados: 0,
    falharam: 0,
    motivo: null,
    assinantes: [],
    ok: false,
  };

  try {
    if (aplicar && !tenants) relatorio.loginsExpurgados = await expurgarLoginsAntigos(reg, agora);
    const listados = await assinantes.listar(reg);
    // `tenants` restringe a frota à lista INJETADA. Nunca é um filtro por
    // prefixo de texto: ver o cabeçalho do módulo.
    const alvo = tenants ? new Set(tenants.map(validarTenant)) : null;
    const todos = alvo ? listados.filter((a) => alvo.has(a.tenant)) : listados;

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
          const r = await excluirAssinante(a.tenant, { agora, registro: reg });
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
    // ⛔ Só fecha o que ABRIU. Um registro injetado é do chamador.
    if (!registro) { try { await fechar(reg); } catch { /* já solto */ } }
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
export async function contarAssinantes({ agora = new Date(), registro = null, tenants = null } = {}) {
  const reg = registro ?? await assinantes.abrirRegistro();
  let todos;
  try {
    todos = await assinantes.listar(reg);
  } finally {
    // ⛔ Só fecha o que ABRIU. Um registro injetado é do chamador.
    if (!registro) { try { await fechar(reg); } catch { /* já solto */ } }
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

  const noBanco = new Set(tenants ? tenants.map(validarTenant) : await listarSchemasDeTenant());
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
