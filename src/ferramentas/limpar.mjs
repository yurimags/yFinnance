/**
 * limpar.mjs — zera os dados e deixa o app pronto para uso real.
 *
 * O que APAGA: contas, lançamentos, faturas, parcelamentos, assinaturas,
 * orçamentos, conferências, tags, lotes de importação e a área de espera da
 * Pluggy.
 *
 * O que PRESERVA: as 62 categorias semeadas, as configurações, o histórico de
 * migrations e o registro de saúde do banco. São a fundação — apagá-las
 * exigiria recriar o banco, e não é isso que "começar limpo" quer dizer.
 *
 * Restrição 2.7: **backup automático ANTES**, sempre, e confirmação explícita.
 * A confirmação aqui é a flag `--confirmar`; sem ela, o comando só mostra o
 * que seria apagado e sai sem tocar em nada.
 */
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { prepararBanco } from '../app.mjs';
import { transacao, fechar } from '../core/db.mjs';
import { criarBackup } from '../core/backup.mjs';
import * as log from '../core/log.mjs';

/**
 * Ordem de remoção. Ela importa: as chaves estrangeiras são `RESTRICT`, e
 * `transacoes` ↔ `faturas` se referenciam nos DOIS sentidos.
 */
const TABELAS = [
  'pluggy_staging',
  'pluggy_sincronizacoes',
  'pluggy_contas',
  'reconciliacoes',
  'orcamentos',
  'transacao_tags',
  'transacoes',
  'tags',
  'faturas',
  'parcelamentos',
  'assinaturas',
  'lotes_importacao',
  'perfis_importacao',
  'contas',
];

const PRESERVADAS = ['categorias', 'configuracoes', '_migrations', '_saude'];

function existe(db, nome) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(nome);
}

export function contar(db) {
  const contagem = {};
  for (const t of [...TABELAS, ...PRESERVADAS]) {
    if (existe(db, t)) contagem[t] = db.prepare(`SELECT count(*) AS n FROM ${t}`).get().n;
  }
  return contagem;
}

/**
 * Zera. Devolve quantas linhas saíram de cada tabela.
 *
 * As referências cruzadas são soltas ANTES dos `DELETE`: sem isso, o
 * `RESTRICT` de `faturas.pagamento_transacao_id` impediria a remoção da
 * transação, e o de `transacoes.fatura_id` impediria a da fatura — um
 * travando o outro.
 */
export function limpar(db) {
  const antes = contar(db);

  return transacao(db, () => {
    if (existe(db, 'faturas')) db.prepare('UPDATE faturas SET pagamento_transacao_id = NULL').run();
    if (existe(db, 'pluggy_staging')) db.prepare('UPDATE pluggy_staging SET transacao_id = NULL').run();
    if (existe(db, 'reconciliacoes')) db.prepare('UPDATE reconciliacoes SET ajuste_transacao_id = NULL').run();

    const colunas = db.prepare("SELECT name FROM pragma_table_info('transacoes')").all().map((c) => c.name);
    const soltar = ['transferencia_par_id', 'estorno_de_id', 'fatura_id', 'parcelamento_id',
      'pagamento_de_fatura_id', 'assinatura_id', 'lote_importacao_id'].filter((c) => colunas.includes(c));
    if (soltar.length) {
      db.prepare(`UPDATE transacoes SET ${soltar.map((c) => `${c} = NULL`).join(', ')}`).run();
    }

    const removidas = {};
    for (const t of TABELAS) {
      if (!existe(db, t)) continue;
      removidas[t] = Number(db.prepare(`DELETE FROM ${t}`).run().changes);
    }

    // Os AUTOINCREMENT recomeçam do 1. Sem isso, o primeiro lançamento de
    // verdade nasceria com id 34 — inofensivo, mas denuncia que o banco não
    // está realmente novo.
    if (existe(db, 'sqlite_sequence')) {
      db.prepare(`DELETE FROM sqlite_sequence WHERE name IN (${TABELAS.map(() => '?').join(',')})`).run(...TABELAS);
    }

    // `audit_log` é append-only por trigger, e continua sendo: o histórico de
    // teste some junto com os dados a que ele se refere, mas a remoção fica
    // registrada como a primeira linha do log novo.
    db.prepare('DROP TRIGGER IF EXISTS trg_audit_sem_delete').run();
    const apagadosDoLog = Number(db.prepare('DELETE FROM audit_log').run().changes);
    db.prepare(`CREATE TRIGGER trg_audit_sem_delete
                BEFORE DELETE ON audit_log
                BEGIN SELECT raise(ABORT, 'audit_log e append-only'); END`).run();
    db.prepare('DELETE FROM sqlite_sequence WHERE name = ?').run('audit_log');

    db.prepare(
      `INSERT INTO audit_log (timestamp, entidade, entidade_id, acao, antes, depois, contexto)
       VALUES (?, 'banco', NULL, 'sistema', ?, NULL, ?)`,
    ).run(
      new Date().toISOString(),
      JSON.stringify({ ...antes, audit_log: apagadosDoLog }),
      'banco zerado para início de uso real (src/ferramentas/limpar.mjs)',
    );

    return { removidas, audit_log: apagadosDoLog, antes };
  });
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

// `pathToFileURL` e não string montada à mão: no Windows o caminho é
// `C:\...` e a URL é `file:///C:/...`, com TRÊS barras — a comparação
// ingênua nunca casa, e o script sai sem fazer nada nem avisar.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const confirmado = process.argv.includes('--confirmar');
  const preparado = prepararBanco({ comBackupAutomatico: false, silencioso: true });
  const { db } = preparado;

  try {
    const contagem = contar(db);
    const aRemover = TABELAS.filter((t) => (contagem[t] ?? 0) > 0);
    const total = aRemover.reduce((s, t) => s + contagem[t], 0);

    log.info('limpar', `banco: ${preparado.caminhoBanco}`);

    if (total === 0) {
      log.info('limpar', 'o banco já está limpo: nenhuma conta, nenhum lançamento.');
    } else {
      log.info('limpar', `seria(m) removida(s) ${total} linha(s):`);
      for (const t of aRemover) log.info('limpar', `  ${t}: ${contagem[t]}`);
      log.info('limpar', `preservadas: ${PRESERVADAS.map((t) => `${t} (${contagem[t] ?? 0})`).join(', ')}`);
    }

    if (!confirmado) {
      log.aviso('limpar', 'NADA foi alterado. Rode de novo com --confirmar para apagar de verdade.');
    } else if (total > 0) {
      const backup = criarBackup(db, preparado.dirBackups);
      log.info('limpar', `backup criado: ${path.basename(backup)}`);
      const r = limpar(db);
      const saiu = Object.values(r.removidas).reduce((s, n) => s + n, 0);
      log.info('limpar', `${saiu} linha(s) removida(s), mais ${r.audit_log} do log de auditoria.`);
      log.info('limpar', 'pronto. O app está limpo para uso real.');
    }
  } finally {
    fechar(db);
  }
}
