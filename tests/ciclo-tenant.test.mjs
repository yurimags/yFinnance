import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { bancoMigrado, registroMigrado, fecharBanco, contaCorrente } from './ajuda.mjs';
import { abrir, transacao } from '../src/core/banco.mjs';
import { criar as criarAssinante, porTenant } from '../src/core/assinantes.mjs';
import { excluirAssinante } from '../src/core/exclusao.mjs';
import { schemaExiste, dropSchema } from '../src/core/esquemas.mjs';
import { criarResolvedor } from '../src/http/tenants.mjs';
import { prepararTenant } from '../src/app.mjs';
import * as conexao from '../src/core/conexao.mjs';
import { opcoesTlsPg } from '../src/core/tls-pg.mjs';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { comCicloTenant } from '../src/core/ciclo-tenant.mjs';
import { randomUUID } from 'node:crypto';
import { DIR_MIGRATIONS_TENANT, listarArquivos } from '../src/core/migracoes.mjs';

const VERSAO_TENANT = listarArquivos(DIR_MIGRATIONS_TENANT).at(-1).numero;

const programaFanout = `
 import assert from 'node:assert/strict';
 import {abrir,fechar as fecharBanco} from './src/core/banco.mjs';
 import {criarResolvedor} from './src/http/tenants.mjs';
 import {prepararTenant} from './src/app.mjs';
 import {fechar} from './src/core/conexao.mjs';
 let liberar;const portao=new Promise(r=>liberar=r);process.stdin.once('data',()=>liberar());
 const registro=abrir(process.env.YF_FANOUT_REGISTRO), tenant=process.env.YF_FANOUT_TENANT;
 const resolvedor=criarResolvedor({dominio:'fanout.invalid',registro,
  preparar:async()=>{console.log('EXCLUSIVO');await portao;return prepararTenant(tenant,{criarSeFaltar:true,silencioso:true});},
  verificarExistente:async()=>{console.log('COMPARTILHADO');await portao;return prepararTenant(tenant,{somenteLeitura:true,silencioso:true});}});
 try{const r=await resolvedor.resolver(tenant+'.fanout.invalid');assert.equal(r.tenant,tenant);assert.equal(r.preparado.versaoSchema,${VERSAO_TENANT});console.log('CONCLUIDO');}
 finally{await resolvedor.fecharTudo();await fecharBanco(registro);await fechar();process.stdin.destroy();}
`;

function trabalhadores(registro, tenant) {
  return Array.from({ length: 7 }, () => {
    const eventos = [];
    const filho = spawn(process.execPath, ['--import=./tests/setup.mjs', '--input-type=module', '--eval', programaFanout], {
      cwd: process.cwd(), env: { ...process.env, YF_PG_POOL_MAX: '1', YF_FANOUT_REGISTRO: registro.schema, YF_FANOUT_TENANT: tenant },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let texto = '', erro = '';
    filho.stdout.on('data', b => { texto += b;let i;while ((i = texto.indexOf('\n')) >= 0) { eventos.push(texto.slice(0, i).trim());texto = texto.slice(i + 1); } });
    filho.stderr.on('data', b => { erro += b; });
    const fim = new Promise((resolve, reject) => { filho.once('error', reject);filho.once('exit', codigo => codigo === 0 ? resolve() : reject(new Error(`filho ${codigo}: ${erro}`))); });
    // O erro é coletado por allSettled/fim abaixo mesmo se o processo falhar cedo.
    fim.catch(() => {});
    return { eventos, fim, liberar: () => { if (!filho.stdin.destroyed) filho.stdin.end('LIBERAR\n'); } };
  });
}

async function locksDoCiclo(pool, tenant) {
  const r = await pool.query(`with chave as (select hashtextextended($1,0) h)
    select mode,granted from pg_locks cross join chave where locktype='advisory'
      and classid::bigint=((h>>32)&4294967295) and objid::bigint=(h&4294967295) and objsubid=1`, ['ciclo-tenant:' + tenant]);
  return r.rows;
}

async function ateEstado(ler, aceitar, mensagem) {
  const limite = Date.now() + 30000;
  for (;;) { const estado = await ler();if (aceitar(estado)) return estado;assert.ok(Date.now() < limite, mensagem);await new Promise(r => setImmediate(r)); }
}

test('R7: validação é READ ONLY somente na transação e handle financeiro permanece gravável e isolado', async t => {
  const financeiro = await bancoMigrado(), outro = await bancoMigrado();
  t.after(async () => { await fecharBanco(financeiro);await fecharBanco(outro); });
  await assert.rejects(() => transacao(financeiro, b => b.executar("insert into configuracoes(chave,valor,tipo,descricao,atualizado_em) values ('readonly-proibida','x','texto','Sintético','2026-12-07T00:00:00Z')"), { somenteLeitura: true }), { code: '25006' });
  assert.equal(await financeiro.um("select valor from configuracoes where chave='readonly-proibida'"), null);
  const saude = await financeiro.um('select ultima_abertura from _saude where id=1');
  const runtime = new pg.Pool({ ...opcoesTlsPg(process.env.DATABASE_URL), options: '-c role=yf_runtime', max: 1 });
  t.after(() => runtime.end());
  const preparado = await prepararTenant(financeiro.__slug, { somenteLeitura: true, silencioso: true, pool: runtime });
  t.after(() => fecharBanco(preparado.db));
  assert.equal(preparado.versaoSchema, VERSAO_TENANT);
  assert.equal((await preparado.db.um('select current_user papel')).papel, 'yf_runtime');
  assert.deepEqual(await financeiro.um('select ultima_abertura from _saude where id=1'), saude);
  await contaCorrente(preparado.db, 'Gravável após validar');
  await contaCorrente(outro, 'Somente outro titular');
  assert.equal((await financeiro.um('select count(*)::int n from contas')).n, 1);
  assert.equal((await outro.um('select count(*)::int n from contas')).n, 1);
  assert.equal((await preparado.db.um(`select count(*)::int n from "${outro.schema}".contas`)).n, 0);
});

test('R7: verificação readonly recusa schema ausente, checksum alterado e migration pendente', async t => {
  const db = await bancoMigrado();t.after(() => fecharBanco(db));
  const ausente = 'teste-ausente-' + randomUUID();
  await assert.rejects(() => prepararTenant(ausente, { somenteLeitura: true, silencioso: true }), /schema esperado não existe/);
  assert.equal(await schemaExiste(ausente), false);
  const ultima = await db.um('select * from _migrations order by numero desc limit 1');
  await db.executar('update _migrations set checksum=$1 where nome=$2', ['0'.repeat(64), ultima.nome]);
  await assert.rejects(() => prepararTenant(db.__slug, { somenteLeitura: true, silencioso: true }), /editada depois|checksum/);
  await db.executar('update _migrations set checksum=$1 where nome=$2', [ultima.checksum, ultima.nome]);
  await db.executar('delete from _migrations where nome=$1', [ultima.nome]);
  await assert.rejects(() => prepararTenant(db.__slug, { somenteLeitura: true, silencioso: true }), e => e.problemas?.some(p => p.tipo === 'migracao_pendente' && p.detalhe === ultima.nome));
  assert.equal((await db.um('select count(*)::int n from _migrations')).n, VERSAO_TENANT - 1, 'validação não pode aplicar a migration ausente');
});

test('R7: compartilhado reentra sob exclusivo, mas nunca promove shared para exclusive', async () => {
  const tenant = 'teste-ciclo-' + randomUUID();
  await comCicloTenant(tenant, () => comCicloTenant(tenant, async () => {}, { compartilhado: true }));
  await comCicloTenant(tenant, async () => {
    await comCicloTenant(tenant, async () => {}, { compartilhado: true });
    await assert.rejects(() => comCicloTenant(tenant, async () => {}), /compartilhad|promover|exclusiv/i);
  }, { compartilhado: true });
});

test('R7: sete resolvedores Node independentes validam juntos e exclusão aguarda TODOS os leitores', async t => {
  const { registro, a } = await cenario(t);
  const monitor = new pg.Pool({ ...opcoesTlsPg(process.env.DATABASE_URL), max: 1 });t.after(() => monitor.end());
  const filhos = trabalhadores(registro, a.tenant);let exclusao, excluiu = false;
  try {
    const estado = await ateEstado(() => locksDoCiclo(monitor, a.tenant), ls => filhos.every(f => f.eventos.includes('COMPARTILHADO')) || ls.filter(l => !l.granted).length >= 6, 'fanout não chegou à barreira');
    assert.equal(filhos.filter(f => f.eventos.includes('COMPARTILHADO')).length, 7, 'todos os sete precisam entrar antes de qualquer liberação');
    assert.equal(estado.filter(l => l.granted && l.mode === 'ShareLock').length, 7);
    exclusao = excluirAssinante(a.tenant, { forcar: true, registro }).then(r => { excluiu = true;return r; }); // await-ok: concorrência aguardada abaixo e no finally.
    await ateEstado(() => locksDoCiclo(monitor, a.tenant), ls => ls.some(l => !l.granted && l.mode === 'ExclusiveLock'), 'exclusão não aguardou leitores');
    for (const f of filhos.slice(0, 6)) f.liberar();
    await Promise.all(filhos.slice(0, 6).map(f => f.fim));
    assert.equal(excluiu, false, 'o sétimo leitor ainda protege o schema');
    assert.ok((await locksDoCiclo(monitor, a.tenant)).some(l => l.mode === 'ExclusiveLock' && !l.granted));
    filhos[6].liberar();await filhos[6].fim;await exclusao;
    assert.equal(await schemaExiste(a.tenant), false);assert.equal(await porTenant(registro, a.tenant), null);
  } finally { for (const f of filhos) f.liberar();await Promise.allSettled(filhos.map(f => f.fim));if (exclusao) await exclusao; }
});

test('R7: fanout de schema ausente provisiona e semeia uma única vez sob exclusivo', async t => {
  const registro = await registroMigrado();t.after(() => fecharBanco(registro));
  const a = await criarAssinante(registro, { email: 'fanout-nascimento@exemplo.invalido', estado: 'ativa' });
  t.after(() => dropSchema(a.tenant));
  const filhos = trabalhadores(registro, a.tenant);
  try {
    await ateEstado(async () => filhos.flatMap(f => f.eventos), eventos => eventos.includes('EXCLUSIVO'), 'provisionamento não iniciou');
    for (const f of filhos) f.liberar();await Promise.all(filhos.map(f => f.fim));
    assert.equal(filhos.flatMap(f => f.eventos).filter(e => e === 'EXCLUSIVO').length, 1);
    const db = abrir('tenant_' + a.tenant);t.after(() => fecharBanco(db));
    assert.equal((await db.um('select count(*)::int n from _migrations')).n, VERSAO_TENANT);
    assert.equal((await db.um('select count(*)::int n from categorias')).n, 62);
  } finally { for (const f of filhos) f.liberar();await Promise.allSettled(filhos.map(f => f.fim)); }
});

async function cenario(t) {
  const registro = await registroMigrado();
  const financeiro = await bancoMigrado();
  t.after(async () => { await fecharBanco(financeiro); await fecharBanco(registro); });
  const a = await criarAssinante(registro, { tenant: financeiro.__slug, email: 'ciclo@exemplo.invalido', estado: 'ativa' });
  return { registro, financeiro, a };
}

test('reentrada vale só durante o ciclo ativo; callback herdado após commit adquire outra trava', async () => {
  const tenant = 'teste-ciclo-' + randomUUID();
  const monitor = new pg.Pool({ ...opcoesTlsPg(process.env.DATABASE_URL), max: 2 });
  const bloqueador = await monitor.connect();
  let liberarTardia;
  const portao = new Promise((resolve) => { liberarTardia = resolve; });
  let tardia;
  let executou = false;
  try {
    let internas = 0;
    await comCicloTenant(tenant, async () => {
      await comCicloTenant(tenant, async () => { internas++; }, { compartilhado: true });
      tardia = portao.then(() => comCicloTenant(tenant, async () => { executou = true; })); // await-ok: callback retido após commit, aguardado abaixo e no finally.
    }, { compartilhado: true });
    assert.equal(internas, 1);
    await bloqueador.query('begin');
    await bloqueador.query('select pg_advisory_xact_lock(hashtextextended($1,0))', ['ciclo-tenant:' + tenant]);
    const pid = (await bloqueador.query('select pg_backend_pid() pid')).rows[0].pid;
    liberarTardia();
    const limite = Date.now() + 10000;
    while (!executou) {
      const r = await monitor.query(`select 1 from pg_locks p join pg_locks e on
        e.locktype=p.locktype and e.classid=p.classid and e.objid=p.objid and e.objsubid=p.objsubid
        where p.pid=$1 and p.granted and not e.granted and e.locktype='advisory'`, [pid]);
      if (r.rows.length) break;
      assert.ok(Date.now() < limite, 'callback não pediu a trava de ciclo');
      await new Promise((resolve) => setImmediate(resolve));
    }
    assert.equal(executou, false, 'contexto herdado não pode substituir uma trava já encerrada');
    await bloqueador.query('commit');
    await tardia;
    assert.equal(executou, true);
  } finally {
    liberarTardia();
    await bloqueador.query('rollback'); bloqueador.release();
    if (tardia) await tardia;
    await monitor.end();
  }
});

test('A3-02: falha ao apagar registro reverte também o DROP do schema', async (t) => {
  const { registro, a } = await cenario(t);
  await registro.exec(`create function impedir_exclusao() returns trigger language plpgsql as $$
    begin raise exception 'recusa sintética de exclusão'; end $$;
    create trigger impedir_exclusao before delete on _yf_assinantes
      for each row execute function impedir_exclusao()`);
  await assert.rejects(() => excluirAssinante(a.tenant, { forcar: true, registro }), /recusa sintética/);
  assert.equal(await schemaExiste(a.tenant), true, 'DROP e exclusão do registro precisam ter o mesmo commit');
  assert.ok(await porTenant(registro, a.tenant));
});

test('A3-02: resolver em cache miss não recria tenant durante a exclusão', async (t) => {
  const { registro: base, a } = await cenario(t);
  const leituras = new pg.Pool({ ...opcoesTlsPg(process.env.DATABASE_URL), max: 2 });
  t.after(() => leituras.end());
  const registro = abrir(base.schema, { pool: leituras });
  const monitor = new pg.Pool({ ...opcoesTlsPg(process.env.DATABASE_URL), max: 1 });
  t.after(() => monitor.end());
  const bloqueador = await monitor.connect();
  const chave = 'teste-ciclo-delete:' + a.tenant;
  await bloqueador.query('begin');
  await bloqueador.query('select pg_advisory_xact_lock(hashtextextended($1,0))', [chave]);
  const pid = (await bloqueador.query('select pg_backend_pid() pid')).rows[0].pid;
  await registro.exec(`create function atrasar_exclusao() returns trigger language plpgsql as $$
    begin perform pg_advisory_xact_lock(hashtextextended('teste-ciclo-delete:' || old.tenant,0)); return old; end $$;
    create trigger atrasar_exclusao before delete on _yf_assinantes
      for each row execute function atrasar_exclusao()`);
  let preparacoes = 0;
  const resolvedor = criarResolvedor({ dominio: 'ciclo.invalid', registro,
    preparar: async ({ tenant }) => { preparacoes++; return prepararTenant(tenant, { criarSeFaltar: true, silencioso: true }); },
    verificarExistente: async ({ tenant }) => { preparacoes++; return prepararTenant(tenant, { somenteLeitura: true, silencioso: true }); } });
  t.after(() => resolvedor.fecharTudo());
  const exclusao = excluirAssinante(a.tenant, { forcar: true, registro }); // await-ok: requisição sobreposta, aguardada em resultados/finally.
  let resultados;
  try {
    // A transação de exclusão já chegou ao DELETE: é a janela que antes vinha
    // depois de um DROP commitado. Confirmação do PG, sem pausas arbitrárias.
    const observador = new pg.Pool({ ...opcoesTlsPg(process.env.DATABASE_URL), max: 1 });
    try {
      const limite = Date.now() + 10000;
      for (;;) {
        const r = await observador.query(`select 1 from pg_locks p join pg_locks e on
          e.locktype=p.locktype and e.classid=p.classid and e.objid=p.objid and e.objsubid=p.objsubid
          where p.pid=$1 and p.granted and not e.granted and e.locktype='advisory'`, [pid]);
        if (r.rows.length) break;
        assert.ok(Date.now() < limite, 'exclusão não chegou à barreira do DELETE');
        await new Promise((resolve) => setImmediate(resolve));
      }
      let resolvida = false;
      const resolucao = resolvedor.resolver(a.tenant + '.ciclo.invalid').finally(() => { resolvida = true; }); // await-ok: aguardada em resultados/finally.
      resultados = Promise.allSettled([exclusao, resolucao]);
      const limiteResolver = Date.now() + 10000;
      while (!resolvida && !(conexao.poolCoordenacao?.().waitingCount > 0)) {
        assert.ok(Date.now() < limiteResolver, 'resolver não entrou em disputa com a exclusão');
        await new Promise((resolve) => setImmediate(resolve));
      }
      await bloqueador.query('commit');
      const [apagada, resolucaoFinal] = await resultados;
      assert.equal(apagada.status, 'fulfilled');
      assert.equal(resolucaoFinal.status, 'rejected');
      assert.equal(resolucaoFinal.reason.status, 404);
      assert.equal(preparacoes, 0);
      assert.equal(await schemaExiste(a.tenant), false);
      assert.equal(await porTenant(registro, a.tenant), null);
    } finally { await observador.end(); }
  } finally {
    await bloqueador.query('rollback'); bloqueador.release();
    if (resultados) await resultados; else await exclusao.catch(() => {});
    // O teste vermelho anterior podia recriar schema após a exclusão.
    await dropSchema(a.tenant);
  }
});

test('provisionador exclui com RLS e privilégio mínimo, sem escrita de cadastro nem leitura cruzada', async (t) => {
  const { registro, a } = await cenario(t);
  await registro.executar("insert into telegram_vinculos (assinante_id,usuario_id,geracao) values ($1,1,'sintetica')", [a.assinante_id]);
  await registro.executar("insert into meta_vinculos (assinante_id,canal,usuario_id) values ($1,'instagram',1)", [a.assinante_id]);
  const outro = await registroMigrado();
  t.after(() => fecharBanco(outro));
  await criarAssinante(outro, { email: 'outro@exemplo.invalido', estado: 'ativa' });
  const pool = new pg.Pool({ ...opcoesTlsPg(process.env.DATABASE_URL), options: '-c role=yf_provisionador', max: 1 });
  t.after(() => pool.end());
  const restrito = abrir(registro.schema, { pool });
  assert.equal((await restrito.um('select current_user papel')).papel, 'yf_provisionador');
  assert.equal((await porTenant(restrito, a.tenant)).email, 'ciclo@exemplo.invalido');
  assert.equal((await restrito.um(`select count(*)::int n from "${outro.schema}".assinantes`)).n, 0);
  assert.equal((await pool.query(`select count(*)::int n from "${registro.schema}".assinantes`)).rows[0].n, 0, 'sem escopo explícito o papel não lê o registro');
  await assert.rejects(() => restrito.executar("update assinantes set estado='cancelada'"), { code: '42501' });
  await assert.rejects(() => criarAssinante(restrito, { email: 'nao-pode@exemplo.invalido' }), { code: '42501' });
  await transacao(restrito, async (b) => {
    await dropSchema(a.tenant, { banco: b });
    await b.executar('delete from assinantes where tenant=$1', [a.tenant]);
  });
  assert.equal(await schemaExiste(a.tenant), false);
  assert.equal(await porTenant(registro, a.tenant), null);
  assert.equal((await registro.um('select count(*)::int n from telegram_vinculos')).n, 0);
  assert.equal((await registro.um('select count(*)::int n from meta_vinculos')).n, 0);
});

test('cache miss e exclusão de dois tenants concluem com runtime de uma conexão e sem empréstimo recursivo', async (t) => {
  const { registro, a } = await cenario(t);
  const financeiroB = await bancoMigrado();
  t.after(() => fecharBanco(financeiroB));
  const b = await criarAssinante(registro, { tenant: financeiroB.__slug, email: 'segundo-ciclo@exemplo.invalido', estado: 'ativa' });
  // Processo próprio isola o tamanho do pool. O deadline apenas encerra uma
  // regressão de deadlock; a ordem é coordenada por promessa e waitingCount.
  const programa = `
    import assert from 'node:assert/strict';
    import {abrir,fechar as fecharBanco} from './src/core/banco.mjs';
    import {registrar_,autenticar,abrirSessao,verificarAccess,sessaoDeAccessAtiva} from './src/dominio/auth.mjs';
    import {criarResolvedor} from './src/http/tenants.mjs';
    import {prepararTenant} from './src/app.mjs';
    import {porTenant} from './src/core/assinantes.mjs';
    import {ROTAS} from './src/http/api.mjs';
    import {CONFIRMACAO_EXCLUSAO} from './src/core/exclusao.mjs';
    import {pool,poolCoordenacao,fechar} from './src/core/conexao.mjs';
    const registro=abrir(process.env.YF_CICLO_REGISTRO);
    const alfa=process.env.YF_CICLO_ALFA, beta=process.env.YF_CICLO_BETA;
    const assinante=await porTenant(registro,beta);
    // A chamada direta só mede coordenação; prepara a mesma identidade real
    // que a fronteira HTTP forneceria, com senha conferida e família persistida.
    const bancoBeta=abrir('tenant_'+beta);
    const senha='Senha-sintetica-ciclo-runtime1';
    await registrar_(bancoBeta,{email:assinante.email,senha,nome:'Titular Beta sintético'});
    const autenticado=await autenticar(bancoBeta,{email:assinante.email,senha});
    const sessao=await abrirSessao(bancoBeta,autenticado,{tenant:beta});
    const usuario=verificarAccess(sessao.access.token,{tenant:beta});
    assert.equal(usuario.sub,Number(autenticado.usuario_id));
    assert.equal(usuario.ten,beta);
    assert.equal(await sessaoDeAccessAtiva(bancoBeta,usuario),true);
    assert.equal(verificarAccess(sessao.access.token,{tenant:alfa}),null);
    await fecharBanco(bancoBeta);
    let avisar,liberar;
    const pronto=new Promise(r=>avisar=r), portao=new Promise(r=>liberar=r);
    const resolvedor=criarResolvedor({dominio:'ciclo.invalid',registro,preparar:async({tenant})=>{
      avisar();await portao;return prepararTenant(tenant,{criarSeFaltar:true,silencioso:true});
    }});
    const resolucao=resolvedor.resolver(alfa+'.ciclo.invalid');
    await pronto;
    const excluir=ROTAS.find(r=>r.metodo==='DELETE'&&r.caminho==='/api/assinante').manipular;
    const apagada=excluir({ctx:{registro,tenant:beta,assinante,resolvedor},usuario,
      corpo:{tenant:beta,confirmacao:CONFIRMACAO_EXCLUSAO}});
    const resultados=Promise.all([resolucao,apagada]);
    while(poolCoordenacao().waitingCount<1)await new Promise(r=>setImmediate(r));
    const livre=pool().idleCount===pool().totalCount;
    liberar();
    const [resolvida,r]=await resultados;
    console.log(JSON.stringify({runtime:pool().options.max,coordenacao:poolCoordenacao().options.max,
      livre,tenant:resolvida.tenant,excluido:r.excluido}));
    await resolvedor.fecharTudo();await fechar();
  `;
  const { stdout } = await promisify(execFile)(process.execPath,
    ['--import=./tests/setup.mjs', '--input-type=module', '--eval', programa], {
      cwd: process.cwd(), timeout: 30000,
      env: { ...process.env, YF_PG_POOL_MAX: '1', YF_CICLO_REGISTRO: registro.schema,
        YF_CICLO_ALFA: a.tenant, YF_CICLO_BETA: b.tenant },
    });
  const resultado = JSON.parse(stdout.trim().split('\n').at(-1));
  assert.deepEqual(resultado, { runtime: 1, coordenacao: 1, livre: true, tenant: a.tenant, excluido: true });
  assert.equal(await schemaExiste(a.tenant), true);
  assert.equal(await schemaExiste(b.tenant), false);
  assert.ok(await porTenant(registro, a.tenant));
  assert.equal(await porTenant(registro, b.tenant), null);
});
