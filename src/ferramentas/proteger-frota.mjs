import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHmac, pbkdf2Sync, randomBytes, createHash } from 'node:crypto';
import pg from 'pg';
import { abrirBackup, cifrarBackup, configuracaoDeChaves } from '../core/chaves-dados.mjs';
import { carregarEnv } from '../core/env.mjs';
import {
  DIR_MIGRATIONS_BOOTSTRAP, DIR_MIGRATIONS_REGISTRO, DIR_MIGRATIONS_TENANT, listarArquivos,
} from '../core/migracoes.mjs';

const ESCOPO = /^(registro|tenant_[a-z0-9][a-z0-9-]{2,55})$/;
const identificar = (valor) => '"' + valor.replaceAll('"', '""') + '"';

function ambientePg(url) {
  return {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    PGSSLMODE: process.env.YF_PG_CA_ARQUIVO ? 'verify-full' : (url.searchParams.get('sslmode') ?? 'require'),
    ...(process.env.YF_PG_CA_ARQUIVO ? { PGSSLROOTCERT: process.env.YF_PG_CA_ARQUIVO } : {}),
  };
}

function ferramenta(comando, args, { ambiente, entrada = null } = {}) {
  return new Promise((resolve, reject) => {
    const filho = spawn(comando, args, { env: ambiente, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const partes = [];
    filho.stdout.on('data', (dados) => partes.push(dados));
    filho.stderr.resume();
    filho.stdin.on('error', () => {});
    filho.on('error', () => reject(new Error('Falha ao iniciar utilitário PostgreSQL')));
    filho.on('close', (codigo) => {
      if (codigo === 0) resolve(Buffer.concat(partes));
      else reject(new Error('Utilitário PostgreSQL terminou com código ' + codigo));
    });
    filho.stdin.end(entrada);
  });
}

async function salvarResguardo(url, destino, escopos, alvo, chaves, snapshot = null) {
  const nomes = escopos.map((nome) => '--schema=' + identificar(nome));
  const args = ['--format=custom', '--no-owner', '--no-privileges', ...nomes];
  if (snapshot) args.push('--snapshot=' + snapshot);
  const dump = await ferramenta(process.env.YF_PG_DUMP || 'pg_dump', args, { ambiente: ambientePg(url) });
  if (dump.subarray(0, 5).toString() !== 'PGDMP') throw new Error('O resguardo PostgreSQL saiu inválido');
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, cifrarBackup(dump.toString('base64'), alvo, chaves), { flag: 'wx', mode: 0o600 });
  const fd = fs.openSync(destino, 'r+');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  const salvo = Buffer.from(abrirBackup(fs.readFileSync(destino, 'utf8'), alvo, chaves), 'base64');
  const itens = await ferramenta(process.env.YF_PG_RESTORE || 'pg_restore', ['--list'], { entrada: salvo });
  const tabelas = itens.toString().split('\n').filter((linha) => / TABLE DATA /.test(linha)).length;
  if (tabelas === 0) throw new Error('O resguardo não lista dados');
  return tabelas;
}

function verificadorScram(senha) {
  const salt = randomBytes(16);
  const derivada = pbkdf2Sync(senha, salt, 4096, 32, 'sha256');
  const cliente = createHmac('sha256', derivada).update('Client Key').digest();
  const armazenada = createHash('sha256').update(cliente).digest('base64');
  const servidor = createHmac('sha256', derivada).update('Server Key').digest('base64');
  return 'SCRAM-SHA-256$4096:' + salt.toString('base64') + '$' + armazenada + ':' + servidor;
}

async function planoDeSchema(c, schema, tabelas) {
  const reg = tabela => identificar(schema) + '.' + identificar(tabela);
  if (!tabelas.includes('_migrations')) throw new Error('Histórico ausente no schema ' + schema);
  const { rows: historico } = await c.query('select numero, nome, checksum from ' + reg('_migrations') + ' order by numero');
  if (tabelas.length === 1 && historico.length === 0) return { schema, tipo: 'vazio', pendentes: [] };
  const tipo = tabelas.includes('assinantes') || tabelas.includes('_yf_assinantes') ? 'registro' : 'tenant';
  if (tipo === 'tenant' && !(tabelas.includes('transacoes') || tabelas.includes('_yf_transacoes'))) throw new Error('Schema de tipo desconhecido: ' + schema);
  const arquivos = listarArquivos(tipo === 'registro' ? DIR_MIGRATIONS_REGISTRO : DIR_MIGRATIONS_TENANT);
  for (const [i, aplicada] of historico.entries()) {
    const esperado = arquivos[i];
    if (!esperado || esperado.nome !== aplicada.nome || esperado.numero !== aplicada.numero
        || esperado.checksum !== aplicada.checksum) {
      throw new Error('Histórico divergente em ' + schema + ' na versão ' + aplicada.numero);
    }
  }
  return { schema, tipo, pendentes: arquivos.slice(historico.length) };
}

async function inventario(c) {
  const { rows } = await c.query(`
    select n.nspname as esquema, array_agg(c.relname order by c.relname) as tabelas
      from pg_namespace n join pg_class c on n.oid = c.relnamespace
     where (n.nspname = 'registro' or left(n.nspname, 7) = 'tenant_') and c.relkind in ('r','p')
     group by n.nspname order by n.nspname`);
  if (!rows.some((r) => r.esquema === 'registro') || rows.some((r) => !ESCOPO.test(r.esquema))) {
    throw new Error('Inventário de schemas inesperado');
  }
  return rows.map(({ esquema, tabelas }) => ({ esquema, tabelas: Array.isArray(tabelas)
    ? tabelas : tabelas.slice(1, -1).split(',') }));
}

async function alterarSchema(c, plano) {
  const { schema, tipo, pendentes } = plano;
  await c.query("select set_config('search_path', $1, true), set_config('yf.escopo', $2, true)",
    [identificar(schema) + ', util, extensions, pg_temp', schema]);
  if (tipo === 'vazio') {
    await c.query('select util.proteger_acesso($1)', [schema]);
    return;
  }
  await c.query('alter table _migrations add column if not exists alvo text');
  for (const m of pendentes) {
    await c.query(m.sql);
    await c.query(`insert into _migrations (nome, numero, checksum, aplicada_em, duracao_ms, alvo)
      values ($1,$2,$3,$4,0,$5)`, [m.nome, m.numero, m.checksum, new Date().toISOString(), tipo]);
  }
}

async function instalarBootstrap(c) {
  for (const nome of fs.readdirSync(DIR_MIGRATIONS_BOOTSTRAP).filter((n) => n.endsWith('.sql')).sort()) {
    await c.query(fs.readFileSync(path.join(DIR_MIGRATIONS_BOOTSTRAP, nome), 'utf8'));
  }
}

async function configurarPapeis(c) {
  for (const [papel, senha] of [
    ['yf_runtime', process.env.YF_SENHA_SQL_RUNTIME],
    ['yf_provisionador', process.env.YF_SENHA_SQL_PROVISIONADOR],
  ]) {
    if (!/^[a-f0-9]{64}$/.test(senha ?? '')) throw new Error('Senha de papel dedicada indisponível');
    await c.query("alter role " + papel + " login password '" + verificadorScram(senha) + "'");
  }
}

async function conferirLogins(url, ca) {
  for (const [papel, senha, porta] of [
    ['yf_runtime', process.env.YF_SENHA_SQL_RUNTIME, '6543'],
    ['yf_provisionador', process.env.YF_SENHA_SQL_PROVISIONADOR, '5432'],
  ]) {
    const destino = new URL(url);
    if (url.hostname !== '127.0.0.1') destino.port = porta;
    const partes = url.username.split('.');
    destino.username = partes.length > 1 ? papel + '.' + partes.at(-1) : papel;
    destino.password = senha;
    const teste = new pg.Client({ connectionString: destino.href,
      ssl: ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false }, connectionTimeoutMillis: 10000 });
    try {
      await teste.connect();
      const { rows: [r] } = await teste.query(
        'select current_user as papel, rolbypassrls from pg_roles where rolname=current_user');
      if (r.papel !== papel || r.rolbypassrls) throw new Error('Papel de execução do pooler incompatível');
    } finally { await teste.end(); }
  }
}

async function conferirRls(c, schema, esperado) {
  const { rows: [{ sem_rls, total }] } = await c.query(`
    select count(*) filter (where not relrowsecurity or not relforcerowsecurity)::int sem_rls,
           count(*)::int total
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = $1 and relkind in ('r','p')`, [schema]);
  if (sem_rls || total !== esperado) throw new Error('Cobertura RLS ou inventário divergente em ' + schema);
}

async function iniciarTransacao(c, repetivel = false) {
  await c.query(repetivel ? 'begin isolation level repeatable read' : 'begin');
  await c.query("set local lock_timeout = '15s'");
  await c.query("set local statement_timeout = '10min'");
}

async function main() {
  carregarEnv();
  const [modo, destino] = process.argv.slice(2);
  const alvo = process.env.YF_ALVO_PROTECAO;
  const url = new URL(process.env.DATABASE_URL_SESSAO);
  const projeto = url.hostname === '127.0.0.1' ? 'local'
    : url.username.split('.').at(-1) === alvo || url.hostname.split('.').includes(alvo) ? alvo : null;
  if (!alvo || alvo !== projeto || !['ensaiar','aplicar'].includes(modo) || !destino || url.port === '6543') {
    throw new Error('Informe o alvo exato, a conexão de sessão e o caminho do resguardo');
  }
  const aplicar = modo === 'aplicar';
  const chaves = configuracaoDeChaves({ obrigatoria: true });
  const ca = process.env.YF_PG_CA_ARQUIVO ? fs.readFileSync(process.env.YF_PG_CA_ARQUIVO, 'utf8') : null;
  if (alvo !== 'local' && !ca) throw new Error('Informe a CA PostgreSQL do ambiente de destino');
  const c = new pg.Client({ connectionString: url.href, ssl: ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false } });
  try {
    await c.connect();
    await c.query("select pg_advisory_lock(hashtext('yfinnance:protecao-frota:v1'))");
    await iniciarTransacao(c, true);
    const esquemas = await inventario(c);
    const tabelas = esquemas.flatMap(({ esquema, tabelas }) => tabelas.map((t) => identificar(esquema) + '.' + identificar(t)));
    await c.query('lock table ' + tabelas.join(', ') + ' in share mode');
    for (const { esquema, tabelas } of esquemas) await planoDeSchema(c, esquema, tabelas);
    console.log('Inventário validado em', esquemas.length, 'schemas e', tabelas.length, 'tabelas.');
    const { rows: [{ snapshot }] } = await c.query('select pg_export_snapshot() as snapshot');
    const n = await salvarResguardo(url, path.resolve(destino), esquemas.map((s) => s.esquema), alvo, chaves, snapshot);
    if (n !== tabelas.length) throw new Error('O resguardo difere do inventário');
    console.log('Resguardo autenticado, com', n, 'itens de dados na lista de restauração.');
    await c.query('commit');

    if (aplicar) {
      await iniciarTransacao(c);
      await instalarBootstrap(c);
      await configurarPapeis(c);
      await c.query('commit');
      await conferirLogins(url, ca);
    }

    for (const [i, { esquema, tabelas }] of esquemas.entries()) {
      await iniciarTransacao(c);
      if (!aplicar) await instalarBootstrap(c);
      await c.query(`select set_config('yf.chaves_dados', $1, true),
        set_config('yf.versao_chave_dados', $2, true), set_config('yf.chave_indices', $3, true)`,
        [JSON.stringify(chaves.chaves), chaves.atual, chaves.indice]);
      const plano = await planoDeSchema(c, esquema, tabelas);
      await alterarSchema(c, plano);
      await conferirRls(c, esquema, tabelas.length);
      await c.query(aplicar ? 'commit' : 'rollback');
      if ((i + 1) % 5 === 0 || i + 1 === esquemas.length) console.log('Schemas conferidos:', i + 1);
    }
    console.log(n, 'tabelas conferidas com RLS forçada.', aplicar ? 'publicadas no banco' : 'ensaio revertido');
  } catch (error) {
    await c.query('rollback').catch(() => {});
    throw error;
  } finally { await c.end(); }
}

main().catch((e) => {
  console.error('Proteção da frota interrompida', e.code ?? '', e.message);
  process.exitCode = 1;
});
