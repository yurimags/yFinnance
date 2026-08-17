/**
 * manutencao.mjs — operar a FROTA de assinantes: migrar todos, restaurar um.
 *
 * Fica ao lado de `provisionar.mjs` e `cobranca.mjs`, e não em `core/`, pela
 * mesma razão dos dois: orquestra camadas (registro, tenant, banco, backup) e
 * usa `prepararBanco`. `core/` não pode importar `app.mjs` sem inverter a
 * direção das dependências.
 *
 * ## ⛔ O risco que este arquivo existe para fechar
 *
 * Até a Fase D, o banco de cada assinante era migrado **quando ele aparecia** —
 * na primeira requisição dele, uma por vez, pelo resolvedor de `http/tenants.mjs`.
 * Isso funciona e esconde a pergunta que importa numa frota: *quantos ainda
 * faltam, e qual falhou?* Com N clientes, uma migration nova entra em produção
 * em N momentos diferentes, e o primeiro que falha só é descoberto quando aquela
 * pessoa reclama.
 *
 * ## As quatro regras da migração em massa
 *
 *   1. **falha num tenant NÃO aborta os outros.** Abortar deixaria metade da
 *      frota numa versão de schema e metade noutra — a pior saída possível,
 *      pior até que não ter migrado ninguém, porque não há estado a que voltar;
 *   2. **o relatório nomeia quem falhou**, com o motivo. Um resumo que só diz
 *      "3 de 4" obriga a ir procurar no log qual foi;
 *   3. **backup antes, POR TENANT.** `migrar` já o faz quando recebe
 *      `dirBackups`, e o caminho por assinante vem de `caminhosDoTenant` — a
 *      única função do projeto que monta caminho de tenant;
 *   4. **lista vazia não é sucesso.** Ver `migrarTenants`.
 *
 * ## O que ele NÃO faz
 *
 * Não roda em paralelo. São N aberturas de SQLite com `synchronous = FULL` e um
 * `integrity_check` cada; paralelizar disputaria I/O do mesmo volume para
 * economizar num comando que se roda uma vez por deploy. Se um dia doer, o
 * número que justifica a mudança tem de ser medido antes — §5.6 da Fase D.
 */
import fs from 'node:fs';
import path from 'node:path';
import { prepararBanco, DIR_MIGRATIONS } from './app.mjs';
import { abrir, fechar, verificarIntegridade } from './core/db.mjs';
import { criarBackup, ErroDeBackup, garantirDiretorio } from './core/backup.mjs';
import { caminhosDoTenant, listarTenants, raizDosTenants, validarTenant } from './core/tenant.mjs';
import * as assinantes from './core/assinantes.mjs';
import * as log from './core/log.mjs';

/**
 * Migra o banco de TODOS os assinantes, mais o registro.
 *
 * Devolve o relatório inteiro — nunca lança por falha de um tenant. Lançar seria
 * a regra 1 ao contrário: a primeira exceção levaria embora a informação sobre
 * todos os outros, que é justamente o que se veio buscar.
 *
 * ⛔ `ok: false` quando a lista está VAZIA, e isso é decisão, não desleixo. Numa
 * máquina de produção, a causa esmagadoramente mais provável de a raiz dos
 * tenants estar vazia é `YF_DIR_DADOS` apontando para o volume errado — e
 * responder "tudo certo, migrei todos os zero clientes" é verdadeiro e é a
 * mensagem exatamente ao contrário do que se precisa ouvir. Quem realmente não
 * tem assinante nenhum lê `vazio: true` e o motivo, e segue.
 */
export function migrarTenants(dirDados, {
  dirMigrations = DIR_MIGRATIONS,
  silencioso = false,
  aoTerminarTenant = null,
} = {}) {
  const raiz = raizDosTenants(dirDados);
  const encontrados = listarTenants(raiz);

  const relatorio = {
    dirDados: path.resolve(String(dirDados)),
    raiz,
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
  // migrations — e é o banco que diz quem é a frota. Deixá-lo de fora faria
  // "migrei a frota" pular justamente a lista da frota.
  relatorio.registro = migrarRegistro(dirDados);
  if (!silencioso) {
    const r = relatorio.registro;
    log[r.erro ? 'erro' : 'info']('frota', `registro: ${r.erro ?? `${r.aplicadas.length} migration(s)`}`);
  }

  for (const tenant of encontrados) {
    const linha = migrarUm(tenant, raiz, dirMigrations);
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
    relatorio.motivo = 'nenhum assinante encontrado na raiz dos tenants — confira YF_DIR_DADOS';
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
 * Reusa `prepararBanco` de propósito, e não uma abertura própria: é ele quem
 * conhece a ordem (integridade → migrar → backup), e uma segunda versão dela
 * divergiria da primeira na primeira mudança. `comBackupAutomatico: false`
 * porque o backup que importa aqui é o PRÉ-MIGRAÇÃO, que `migrar` faz sozinho a
 * partir do `dirBackups` deste assinante — o de rotina de 24 h é outra coisa e
 * roda quando o assinante usa o app.
 */
function migrarUm(tenant, raiz, dirMigrations) {
  const inicio = process.hrtime.bigint();
  const linha = { tenant, aplicadas: [], backup: null, versaoSchema: null, erro: null, duracaoMs: 0 };
  let preparado = null;

  try {
    const caminhos = caminhosDoTenant(tenant, raiz);
    preparado = prepararBanco({
      caminhoBanco: caminhos.caminhoBanco,
      dirBackups: caminhos.dirBackups,
      dirMigrations,
      dirImportar: caminhos.dirImportar,
      dirAnexos: caminhos.dirAnexos,
      comBackupAutomatico: false,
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
      try { fechar(preparado.db); } catch { /* já fechado */ }
    }
    linha.duracaoMs = Number((process.hrtime.bigint() - inicio) / 1000000n);
  }

  return linha;
}

/** O registro de assinantes. `abrirRegistro` já migra; aqui só se mede o antes e o depois. */
function migrarRegistro(dirDados) {
  const linha = { arquivo: assinantes.caminhoDoRegistro(dirDados), aplicadas: [], erro: null };
  let db = null;
  try {
    const antes = fs.existsSync(linha.arquivo)
      ? lerMigracoesAplicadas(linha.arquivo)
      : [];
    db = assinantes.abrirRegistro(dirDados);
    const depois = db.prepare('SELECT nome FROM _migrations ORDER BY numero').all().map((l) => l.nome);
    linha.aplicadas = depois.filter((n) => !antes.includes(n));
  } catch (e) {
    linha.erro = String(e?.message ?? e);
  } finally {
    if (db) {
      try { fechar(db); } catch { /* já fechado */ }
    }
  }
  return linha;
}

function lerMigracoesAplicadas(caminho) {
  const db = abrir(caminho, { somenteLeitura: true });
  try {
    const tem = db
      .prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='_migrations'")
      .get().n;
    if (!tem) return [];
    return db.prepare('SELECT nome FROM _migrations ORDER BY numero').all().map((l) => l.nome);
  } finally {
    try { fechar(db); } catch { /* já fechado */ }
  }
}

// ---------------------------------------------------------------------------
// Restauração
// ---------------------------------------------------------------------------

/** O prefixo da cópia de segurança que a restauração tira antes de sobrescrever. */
export const PREFIXO_PRE_RESTAURACAO = 'pre-restauracao';

/**
 * Devolve o banco de UM assinante ao conteúdo de um backup dele.
 *
 * ⛔ A ORDEM É A GARANTIA INTEIRA, e ela é: (1) o backup é deste assinante?
 * (2) o backup presta? (3) só então guarda o estado atual e sobrescreve.
 * Copiar primeiro e conferir depois troca um backup ruim pelo banco bom, que é a
 * única operação deste app capaz de destruir dado de cliente sem volta.
 *
 * ⚠️ A guarda de PERTENCIMENTO é de CAMINHO, e não de conteúdo, e não por
 * preguiça: dois bancos de assinante são indistinguíveis por dentro — mesmo
 * schema, e o `usuario_id = 1` de cada um. Nenhuma inspeção do arquivo separa os
 * dois. O que os separa é `caminhosDoTenant`, que é a única função do projeto
 * que monta caminho de tenant.
 *
 * ⚠️ Exige que ninguém esteja com o banco aberto. É comando de operação, rodado
 * com o serviço parado; o `-wal` e o `-shm` do banco antigo são REMOVIDOS depois
 * da cópia, porque um WAL sobrevivente contra um arquivo principal novo não é
 * "quase certo" — é corrupção.
 */
export function restaurarTenant(dirDados, tenant, caminhoBackup, { agora = new Date() } = {}) {
  validarTenant(tenant);
  const raiz = raizDosTenants(dirDados);
  const caminhos = caminhosDoTenant(tenant, raiz);

  const origem = path.resolve(String(caminhoBackup ?? ''));
  const dirBackupsAbs = path.resolve(caminhos.dirBackups);

  // 1. É backup DESTE assinante?
  if (path.dirname(origem) !== dirBackupsAbs) {
    throw new ErroDeBackup(
      'este backup não está no diretório deste assinante; restaurar o backup de outro assinante '
        + 'entregaria o banco de uma pessoa a outra',
    );
  }
  if (!fs.existsSync(origem)) throw new ErroDeBackup(`backup não encontrado: ${origem}`);

  // 2. O backup presta? Aberto SOMENTE LEITURA — um `integrity_check` não
  // deveria escrever, e abrir para escrita criaria `-wal` dentro do diretório
  // de backups.
  conferirBackup(origem);

  // 3. Guarda o estado atual. Se o banco vivo estiver ilegível, não há o que
  // guardar — e é justamente esse o caso em que a restauração mais é necessária,
  // então ele não pode ser motivo para recusar.
  let seguranca = null;
  if (fs.existsSync(caminhos.caminhoBanco)) {
    try {
      const db = abrir(caminhos.caminhoBanco);
      try {
        seguranca = criarBackup(db, caminhos.dirBackups, { prefixo: PREFIXO_PRE_RESTAURACAO, agora });
      } finally {
        fechar(db);
      }
    } catch (e) {
      seguranca = null;
      log.aviso('restaurar', `não foi possível guardar o estado atual (${e.message}); ele provavelmente já está ilegível`);
    }
  }

  // 4. A troca.
  garantirDiretorio(path.dirname(caminhos.caminhoBanco));
  fs.copyFileSync(origem, caminhos.caminhoBanco);
  for (const sufixo of ['-wal', '-shm']) {
    fs.rmSync(`${caminhos.caminhoBanco}${sufixo}`, { force: true });
  }

  // 5. E o resultado é conferido, não presumido.
  const db = abrir(caminhos.caminhoBanco);
  let integridade;
  try {
    integridade = verificarIntegridade(db);
  } finally {
    fechar(db);
  }
  if (!integridade.ok) {
    throw new ErroDeBackup(
      `o banco restaurado reprovou na verificação de integridade: ${JSON.stringify(integridade.problemas)}`,
    );
  }

  return { tenant, backup: origem, destino: caminhos.caminhoBanco, seguranca, integridade };
}

/**
 * Um backup só presta se abrir, passar no `integrity_check` E for um banco
 * DESTE app.
 *
 * A terceira condição não é preciosismo: um SQLite qualquer passa nas duas
 * primeiras. Sem ela, restaurar o arquivo errado deixaria o assinante com um
 * banco válido, vazio de significado, e o app subiria em cima dele aplicando as
 * 13 migrations do zero — sucesso aparente, dado nenhum.
 */
function conferirBackup(origem) {
  let db;
  try {
    db = abrir(origem, { somenteLeitura: true });
  } catch (e) {
    throw new ErroDeBackup(`o backup não abre como banco SQLite: ${e.message}`, e);
  }

  try {
    /**
     * ⚠️ O `abrir` acima NÃO reprova um arquivo que não é banco: o SQLite só lê
     * o cabeçalho na primeira consulta, e `file is not a database` sai daqui,
     * cru, sem a palavra "backup" em lugar nenhum. Medido — a primeira versão
     * desta função deixava esse erro escapar como `Error` genérico, e quem
     * operasse leria uma mensagem que não diz qual dos dois arquivos é o
     * problema, justamente no momento em que confundi-los custa o banco vivo.
     */
    let integridade;
    try {
      integridade = verificarIntegridade(db);
    } catch (e) {
      throw new ErroDeBackup(`o backup não é um banco SQLite legível: ${e.message}`, e);
    }
    if (!integridade.ok) {
      throw new ErroDeBackup(`o backup reprovou na verificação de integridade: ${JSON.stringify(integridade.problemas)}`);
    }
    const temHistorico = db
      .prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name='_migrations'")
      .get().n;
    if (!temHistorico) {
      throw new ErroDeBackup('o backup não tem `_migrations`; não é um banco deste app');
    }
  } finally {
    try { fechar(db); } catch { /* já fechado */ }
  }
}
