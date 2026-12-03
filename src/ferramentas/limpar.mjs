/**
 * limpar.mjs — zera os dados e deixa o app pronto para uso real.
 *
 * O que APAGA: contas, lançamentos, faturas, parcelamentos, assinaturas,
 * orçamentos, conferências, tags e lotes de importação.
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
import { prepararTenant } from '../app.mjs';
import { transacao, fechar } from '../core/banco.mjs';
import { fechar as fecharPool } from '../core/conexao.mjs';
import { criarBackup } from '../core/backup.mjs';
import { carregarEnv } from '../core/env.mjs';
import * as log from '../core/log.mjs';

/**
 * Ordem de remoção. Ela importa: as chaves estrangeiras são `RESTRICT`, e
 * `transacoes` ↔ `faturas` se referenciam nos DOIS sentidos.
 */
const TABELAS = [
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

/**
 * ⛔ Filtra pelo SCHEMA DESTE handle, e nunca por `current_schema()`.
 *
 * `current_schema()` depende do `search_path`, e num comando cujo próximo
 * passo é `delete from` isso significaria apagar a tabela de OUTRA PESSOA se
 * o caminho de busca estivesse errado. É a armadilha 65, no lugar em que ela
 * custa mais caro.
 */
async function existe(db, nome) {
  const linha = await db.um(
    `select 1 from information_schema.tables
      where table_schema = $1 and table_name = $2 and table_type = 'BASE TABLE'`,
    [db.schema, nome],
  );
  return linha !== null;
}

export async function contar(db) {
  const contagem = {};
  for (const t of [...TABELAS, ...PRESERVADAS]) {
    // ⛔ O nome da tabela é interpolado, e só é seguro porque vem das duas
    // constantes literais deste arquivo — nunca de entrada. As aspas duplas
    // são a segunda cinta. ⚠️ `count(*)::int`: sem o cast ele volta STRING, e
    // a soma logo abaixo viraria concatenação de texto.
    if (await existe(db, t)) {
      contagem[t] = (await db.um(`select count(*)::int as n from "${t}"`)).n;
    }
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
export async function limpar(db) {
  const antes = await contar(db);

  return transacao(db, async (b) => {
    // As referências cruzadas são soltas ANTES dos `delete`: sem isso, as FKs
    // `restrict` entre `transacoes` e `faturas` — que se referenciam nos DOIS
    // sentidos — impedem a remoção em qualquer ordem que se tente.
    if (await existe(b, 'faturas')) await b.executar('update faturas set pagamento_transacao_id = null');
    if (await existe(b, 'reconciliacoes')) await b.executar('update reconciliacoes set ajuste_transacao_id = null');

    // `pragma_table_info` não existe em Postgres. `information_schema.columns`
    // responde o mesmo, e é filtrado pelo schema deste handle.
    const colunas = (await b.todos(
      "select column_name from information_schema.columns where table_schema = $1 and table_name = 'transacoes'",
      [b.schema],
    )).map((c) => c.column_name);
    const soltar = ['transferencia_par_id', 'estorno_de_id', 'fatura_id', 'parcelamento_id',
      'pagamento_de_fatura_id', 'assinatura_id', 'lote_importacao_id'].filter((c) => colunas.includes(c));
    if (soltar.length) {
      await b.executar(`update transacoes set ${soltar.map((c) => `"${c}" = null`).join(', ')}`);
    }

    const removidas = {};
    for (const t of TABELAS) {
      if (!(await existe(b, t))) continue;
      // ⛔ `.linhas` (rowCount), e não `.changes` (armadilha 56).
      removidas[t] = (await b.executar(`delete from "${t}"`)).linhas;
    }

    /**
     * ⛔ AS SEQUÊNCIAS, e por que isto NÃO é `delete from sqlite_sequence`.
     *
     * Em SQLite o contador de `AUTOINCREMENT` era uma LINHA numa tabela, e
     * zerá-lo era um `delete`. Em Postgres `generated always as identity` é uma
     * SEQUÊNCIA — objeto do catálogo, não linha —, e a operação é `setval`.
     *
     * ⚠️ `is_called = false` faz a próxima chamada devolver 1, e não 2.
     */
    const auditoria = (await existe(b, '_yf_audit_log')) ? '_yf_audit_log' : 'audit_log';
    const sequencias = await b.todos(
      `select c.relname as tabela, a.attname as coluna,
              pg_get_serial_sequence(quote_ident($1) || '.' || quote_ident(c.relname), a.attname) as seq
         from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
         join pg_attribute a on a.attrelid = c.oid
        where n.nspname = $1
          and c.relkind = 'r'
          and a.attidentity in ('a', 'd')
          and (c.relname = any($2) or substring(c.relname from 5) = any($2) and left(c.relname, 4) = '_yf_')`,
      [b.schema, [...TABELAS, 'audit_log']],
    );

    /**
     * ⛔ `audit_log` é append-only por TRÊS triggers, e continua sendo.
     *
     * O histórico de teste some junto com os dados a que ele se refere, mas a
     * remoção fica registrada como a primeira linha do log novo — e é o único
     * lugar do app autorizado a derrubar a guarda, por um instante, dentro de
     * uma transação que a repõe.
     *
     * ⚠️ São TRÊS e não uma: `delete`, `update` e **`truncate`**. A terceira é
     * a que o SQLite não tinha (ele não tem `TRUNCATE`), e esquecê-la aqui na
     * recriação deixaria a trilha esvaziável por um comando — que é justamente
     * o buraco que o schema novo fechou.
     */
    await b.exec(`drop trigger if exists trg_audit_sem_delete on ${auditoria}`);
    await b.exec(`drop trigger if exists trg_audit_sem_update on ${auditoria}`);
    await b.exec(`drop trigger if exists trg_audit_sem_truncate on ${auditoria}`);
    const apagadosDoLog = (await b.executar(`delete from ${auditoria}`)).linhas;
    await b.exec(`create trigger trg_audit_sem_delete
      before delete on ${auditoria}
      for each row execute function trg_audit_append_only()`);
    await b.exec(`create trigger trg_audit_sem_update
      before update on ${auditoria}
      for each row execute function trg_audit_append_only()`);
    await b.exec(`create trigger trg_audit_sem_truncate
      before truncate on ${auditoria}
      for each statement execute function trg_audit_append_only()`);

    for (const s of sequencias) {
      if (!s.seq) continue;
      await b.executar('select setval($1, 1, false)', [s.seq]);
    }

    await b.executar(
      `insert into audit_log (timestamp, entidade, entidade_id, acao, antes, depois, contexto)
       values ($1, 'banco', null, 'sistema', $2, null, $3)`,
      [
        new Date().toISOString(),
        JSON.stringify({ ...antes, audit_log: apagadosDoLog }),
        'banco zerado para início de uso real (src/ferramentas/limpar.mjs)',
      ],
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
  carregarEnv();
  const confirmado = process.argv.includes('--confirmar');

  /**
   * ⛔ O TENANT É OBRIGATÓRIO AGORA, e não tem default.
   *
   * Enquanto havia um banco por processo, `prepararBanco()` sem argumento era
   * inequívoco: existia UM banco. Com schema por assinante, um default aqui
   * escolheria o banco de alguém — e o próximo passo deste comando é apagar
   * tudo o que há dentro dele. Falhar fechado é a única saída aceitável.
   */
  const tenant = process.argv.find((a) => !a.startsWith('--') && a !== process.argv[0] && a !== process.argv[1]);
  if (!tenant) {
    log.erro('limpar', 'informe o assinante: node src/ferramentas/limpar.mjs <tenant> [--confirmar]');
    process.exitCode = 2;
  } else {
    const preparado = await prepararTenant(tenant, { silencioso: true });
    const { db } = preparado;

    try {
      const contagem = await contar(db);
      const aRemover = TABELAS.filter((t) => (contagem[t] ?? 0) > 0);
      const total = aRemover.reduce((s, t) => s + contagem[t], 0);

      log.info('limpar', `schema: ${preparado.schema}`);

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
        const dirBackups = process.env.YF_DIR_BACKUPS || path.join(process.cwd(), 'backups');
        const backup = await criarBackup(db, dirBackups);
        log.info('limpar', `backup criado: ${path.basename(backup)}`);
        const r = await limpar(db);
        const saiu = Object.values(r.removidas).reduce((s, x) => s + x, 0);
        log.info('limpar', `${saiu} linha(s) removida(s), mais ${r.audit_log} do log de auditoria.`);
        log.info('limpar', 'pronto. O app está limpo para uso real.');
      }
    } finally {
      await fechar(db);
      await fecharPool();
    }
  }
}
