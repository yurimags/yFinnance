import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import pg from 'pg';
import { criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { HOSPEDADO } from '../src/core/modo.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import * as admins from '../src/dominio/admin.mjs';
import { abrir, fechar, transacao } from '../src/core/banco.mjs';
import { opcoesTlsPg } from '../src/core/tls-pg.mjs';
import { CONFIRMACAO_EXCLUSAO } from '../src/core/exclusao.mjs';
import { contemCaminho } from '../infra/medir-caminhos-resposta.mjs';
import { registroMigrado, prepararDeTeste, fecharBanco, resolvedorDeTeste, fecharResolvedor } from './ajuda.mjs';

const DOMINIO = 'direitos.exemplo.test';
const SENHA = 'senha-sintetica-direitos-123';
const nascidos = new Set();
let registro, base, resolvedor, servidor, porta, tokenAdmin, ctx;
const host = tenant => `${tenant}.${DOMINIO}`;
function pedir(caminho, { tenant, token, metodo = 'GET', corpo } = {}) {
  return new Promise((resolve, reject) => {
    const hostname = tenant ? host(tenant) : DOMINIO;
    const headers = { Host: hostname, Origin: `https://${hostname}` };
    if (token) headers.Authorization = `Bearer ${token}`;
    const dados = corpo === undefined ? null : JSON.stringify(corpo);
    if (dados) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = Buffer.byteLength(dados); }
    const req = http.request({ host: ENDERECO, port: porta, path: caminho, method: metodo, headers }, res => {
      let texto = ''; res.setEncoding('utf8'); res.on('data', parte => { texto += parte; });
      res.on('end', () => resolve({ status: res.statusCode, texto, json: JSON.parse(texto) }));
    });
    req.on('error', reject); if (dados) req.write(dados); req.end();
  });
}
before(async () => {
  registro = await registroMigrado(); base = await prepararDeTeste();
  resolvedor = resolvedorDeTeste({ dominio: DOMINIO, registro });
  const criado = criarServidor(base, { modo: HOSPEDADO, hosts: [DOMINIO], registro, resolvedor,
    segredoProvisionamento: 'd'.repeat(32), stripe: { webhookSecret: 'whsec_x', chaveSecreta: 'sk_test_x', priceId: 'price_x', livemode: false } });
  servidor = criado.servidor; ctx = criado.ctx; porta = await escutar(servidor, 0); ctx.porta = porta;
  const admin = await admins.criar(registro, { email: 'operador-direitos@exemplo.test', nome: 'Operador sintético', senhaHash: admins.formatarHash(SENHA) });
  tokenAdmin = (await admins.abrirSessao(registro, admin)).token;
});
after(async () => {
  await fecharResolvedor(resolvedor, nascidos); await fecharTudo(servidor, base.db);
  await fecharBanco(base.db); await fecharBanco(registro);
});
async function criar(nome) {
  const a = await assinantes.criar(registro, { email: `${nome}@exemplo.test` }); nascidos.add(a.tenant);
  await assinantes.definirEstado(registro, a.tenant, 'ativa');
  const login = await pedir('/api/auth/registrar', { tenant: a.tenant, metodo: 'POST', corpo: { email: a.email, senha: SENHA, nome: 'Titular sintético' } });
  assert.equal(login.status, 201, login.texto);
  const opcoes = { tenant: a.tenant, token: login.json.access };
  assert.equal((await pedir('/api/contas', { ...opcoes, metodo: 'POST', corpo: { nome, tipo: 'conta_corrente' } })).status, 201);
  return { a, opcoes };
}

test('A8-09: inadimplência e licença vencida preservam exportação/exclusão sem reabrir finanças', async t => {
  for (const motivo of ['inadimplente', 'licenca']) await t.test(motivo, async () => {
    const { a, opcoes } = await criar('direito-' + motivo);
    if (motivo === 'inadimplente') await registro.executar("update assinantes set estado='inadimplente',graca_ate='2000-01-01T00:00:00.000Z' where tenant=$1", [a.tenant]);
    else await registro.executar("update assinantes set licenca_fim='2000-01-01T00:00:00.000Z' where tenant=$1", [a.tenant]);
    assert.equal((await pedir('/api/contas', opcoes)).status, 402);
    const estado = await pedir('/api/direitos', opcoes);
    assert.equal(estado.status, 200, estado.texto); assert.equal(estado.json.atendimento_necessario, false);
    const exportacao = await pedir('/api/direitos/exportar', opcoes);
    assert.equal(exportacao.status, 200, exportacao.texto);
    assert.ok(exportacao.json.dados.contas.some(c => c.nome === 'direito-' + motivo));
    assert.equal((await pedir('/api/transacoes', opcoes)).status, 402);
    const apagar = await pedir('/api/assinante', { ...opcoes, metodo: 'DELETE', corpo: { confirmacao: CONFIRMACAO_EXCLUSAO, tenant: a.tenant } });
    assert.equal(apagar.status, 200, apagar.texto); assert.equal(apagar.json.dados_apagados, true);
    assert.equal(await assinantes.porTenant(registro, a.tenant), null);
  });
});

test('A8-09: suspensão usa protocolo cifrado, operador e sessão própria, sem liberar finanças', async () => {
  const { a, opcoes } = await criar('seguranca-direitos');
  const outro = await criar('outro-direitos');
  await registro.executar("update assinantes set suspenso_em='2026-12-07T12:00:00.000Z',suspensao_motivo='revisao sintetica' where tenant=$1", [a.tenant]);
  assert.equal((await pedir('/api/direitos/exportar', opcoes)).status, 403);
  assert.equal((await pedir('/api/assinante', { ...opcoes, metodo: 'DELETE', corpo: { confirmacao: CONFIRMACAO_EXCLUSAO, tenant: a.tenant } })).status, 403);
  assert.equal((await pedir('/api/direitos/solicitacoes', { tenant: a.tenant, metodo: 'POST', corpo: { tipo: 'exportar' } })).status, 401);
  assert.equal((await pedir('/api/direitos/solicitacoes', { ...opcoes, metodo: 'POST', corpo: { tipo: 'exportar', tenant: outro.a.tenant } })).status, 400);
  const criarPedido = () => pedir('/api/direitos/solicitacoes', { ...opcoes, metodo: 'POST', corpo: { tipo: 'exportar' } });
  const [primeiro, replay] = await Promise.all([criarPedido(), criarPedido()]);
  assert.equal(primeiro.status, 200, primeiro.texto); assert.equal(replay.json.protocolo, primeiro.json.protocolo);
  assert.deepEqual(Object.keys(primeiro.json).sort(), ['criada_em', 'estado', 'protocolo', 'resolvida_em', 'tipo']);
  const ativo = await resolvedor.resolver(host(a.tenant));
  assert.equal(ativo.preparado.db.schema, 'tenant_' + a.tenant);
  for (const raiz of [process.cwd(), ativo.preparado.dirImportar, ativo.preparado.dirAnexos].filter(Boolean)) {
    assert.ok(contemCaminho(JSON.stringify({ caminho: raiz }), raiz), 'o detector deve reconhecer o caminho efetivo');
    assert.equal(contemCaminho(primeiro.texto, raiz), false, 'a resposta vazou um diretório do contexto real');
  }
  const protocolo = primeiro.json.protocolo; assert.match(protocolo, /^YFD-[a-f0-9]{32}$/);
  assert.equal(primeiro.json.estado, 'aberta');
  assert.equal((await registro.um('select count(*)::int as n from solicitacoes_direitos')).n, 1);
  const fisica = await registro.um('select to_jsonb(t)::text as dados from _yf_solicitacoes_direitos t limit 1');
  assert.doesNotMatch(fisica.dados, /exportar|familia_hash|revisao sintetica/);
  const rls = await registro.um("select relrowsecurity,relforcerowsecurity from pg_class where oid='_yf_solicitacoes_direitos'::regclass");
  assert.ok(rls.relrowsecurity && rls.relforcerowsecurity);
  await transacao(registro, async b => {
    await b.executar('set local role yf_runtime');
    await b.um("select set_config('yf.escopo',$1,true)", ['tenant_' + outro.a.tenant]);
    assert.deepEqual(await b.todos('select * from solicitacoes_direitos'), []);
  });
  assert.equal((await pedir('/api/admin/direitos', { token: opcoes.token })).status, 401);
  const fila = await pedir('/api/admin/direitos', { token: tokenAdmin });
  assert.equal(fila.status, 200, fila.texto); assert.equal(fila.json.solicitacoes[0].protocolo, protocolo);
  assert.doesNotMatch(fila.texto, /familia_hash|seguranca-direitos@/);
  assert.equal((await pedir(`/api/admin/direitos/${protocolo}/resolver`, { token: tokenAdmin, metodo: 'POST', corpo: { decisao: 'autorizar' } })).status, 200);
  const registroPedido = await registro.um('select usuario_id,estado from solicitacoes_direitos where protocolo=$1', [protocolo]);
  assert.equal(Number(registroPedido.usuario_id), 1); assert.equal(registroPedido.estado, 'autorizada');
  assert.equal((await pedir('/api/direitos/exportar?protocolo=' + protocolo, outro.opcoes)).status, 403);
  const exportado = await pedir('/api/direitos/exportar?protocolo=' + protocolo, opcoes);
  assert.equal(exportado.status, 200, exportado.texto); assert.ok(exportado.json.dados.contas.some(c => c.nome === 'seguranca-direitos'));
  assert.equal((await pedir('/api/direitos/exportar?protocolo=' + protocolo, opcoes)).status, 200, 'resposta perdida permite repetir download');
  assert.equal((await pedir('/api/contas', opcoes)).status, 402);
  assert.equal((await assinantes.porTenant(registro, a.tenant)).suspenso_em, '2026-12-07T12:00:00.000Z');
  const login = await pedir('/api/auth/login', { tenant: a.tenant, metodo: 'POST', corpo: { email: a.email, senha: SENHA } });
  assert.equal(login.status, 200);
  assert.equal((await pedir('/api/direitos/exportar?protocolo=' + protocolo, { tenant: a.tenant, token: login.json.access })).status, 403, 'outra sessão não herda autorização da sessão solicitante');
  assert.equal((await registro.um("select count(*)::int as n from admin_auditoria where acao='direitos:autorizar'")).n, 1);
  assert.equal((await registro.um('select estado from solicitacoes_direitos where protocolo=$1', [protocolo])).estado, 'concluida');
});

test('A8-09: suspensão sobre conta cancelada não usa exportação legada como atalho', async () => {
  const { a, opcoes } = await criar('cancelada-suspensa');
  await assinantes.definirEstado(registro, a.tenant, 'cancelada');
  await registro.executar("update assinantes set suspenso_em='2026-12-07T12:00:00.000Z' where tenant=$1", [a.tenant]);
  assert.equal((await pedir('/api/retencao/exportar', opcoes)).status, 403);
});

test('A8-09: pedido de exclusão suspenso exige decisão e mantém cancelamento Stripe antes da remoção', async () => {
  const { a, opcoes } = await criar('exclusao-direitos');
  await registro.executar(`update assinantes set suspenso_em='2026-12-07T12:00:00.000Z',
    stripe_customer_id='cus_direitos',stripe_subscription_id='sub_direitos' where tenant=$1`, [a.tenant]);
  const chamadas = [];
  const transporteAnterior = ctx.buscarStripe;
  ctx.buscarStripe = async (url, op) => {
    assert.equal(new URL(url).pathname, '/v1/subscriptions/sub_direitos');
    assert.ok(await assinantes.porTenant(registro, a.tenant), 'removeu registro antes de confirmar cancelamento');
    chamadas.push(op.method);
    return Response.json({ id: 'sub_direitos', customer: 'cus_direitos', livemode: false,
      status: op.method === 'DELETE' ? 'canceled' : 'active' });
  };
  try {
    const solicitar = () => pedir('/api/direitos/solicitacoes', { ...opcoes, metodo: 'POST', corpo: { tipo: 'excluir' } });
    const recusa = await solicitar(); assert.equal(recusa.status, 200);
    assert.equal((await pedir(`/api/admin/direitos/${recusa.json.protocolo}/resolver`, { token: tokenAdmin, metodo: 'POST', corpo: { decisao: 'recusar' } })).status, 200);
    const apagar = protocolo => pedir('/api/assinante', { ...opcoes, metodo: 'DELETE', corpo: { confirmacao: CONFIRMACAO_EXCLUSAO, tenant: a.tenant, protocolo } });
    assert.equal((await apagar(recusa.json.protocolo)).status, 403);
    assert.deepEqual(chamadas, [], 'a recusa não pode iniciar efeito remoto');
    const pedido = await solicitar(); assert.equal(pedido.status, 200); assert.notEqual(pedido.json.protocolo, recusa.json.protocolo);
    const autorizar = () => pedir(`/api/admin/direitos/${pedido.json.protocolo}/resolver`, { token: tokenAdmin, metodo: 'POST', corpo: { decisao: 'autorizar' } });
    assert.equal((await autorizar()).status, 200); assert.equal((await autorizar()).status, 200, 'replay da decisão deve ser idempotente');
    assert.equal((await pedir('/api/transacoes', opcoes)).status, 402);
    const r = await apagar(pedido.json.protocolo);
    assert.equal(r.status, 200, r.texto); assert.equal(r.json.dados_apagados, true);
    assert.deepEqual(chamadas, ['GET', 'DELETE']);
    assert.equal(await assinantes.porTenant(registro, a.tenant), null);
    assert.equal((await registro.um('select count(*)::int as n from solicitacoes_direitos where assinante_id=$1', [a.assinante_id])).n, 0, 'pedido da conta apagada também precisa sair');
    assert.equal((await registro.um("select count(*)::int as n from admin_auditoria where alvo_tenant=$1 and acao='direitos:autorizar'", [a.tenant])).n, 1);
  } finally { ctx.buscarStripe = transporteAnterior; }
});

test('exportações legadas revalidam suspensão e sessão após a leitura, antes de entregar dados', async t => {
  for (const retencao of [false, true]) for (const evento of ['suspensao', 'logout']) {
    await t.test(`${retencao ? 'retencao' : 'normal'} / ${evento}`, async () => {
      const { a, opcoes } = await criar(`legado-${retencao ? 'ret' : 'normal'}-${evento}`);
      if (retencao) await assinantes.definirEstado(registro, a.tenant, 'cancelada');
      const pool = new pg.Pool({ ...opcoesTlsPg(process.env.DATABASE_URL), max: 3 });
      const externoReg = abrir(registro.schema, { pool });
      const externoTenant = abrir('tenant_' + a.tenant, { pool });
      const barreira = await pool.connect();
      let travada = false;
      let requisicao;
      try {
        await barreira.query('begin'); travada = true;
        const alvo = `"tenant_${a.tenant}"."_yf_contas"`;
        await barreira.query(`lock table ${alvo} in access exclusive mode`);
        requisicao = pedir(retencao ? '/api/retencao/exportar' : '/api/exportar', {
          ...opcoes, metodo: retencao ? 'GET' : 'POST',
        });
        // A barreira é a espera observada no catálogo PostgreSQL, sem estimar
        // latência ou dublar o exportador. O request já foi admitido e lê dados.
        const limite = Date.now() + 10000;
        let aguardando = false;
        while (Date.now() < limite) {
          const r = await pool.query(`select exists(select 1 from pg_locks
            where relation=$1::regclass and not granted) as aguardando`, [alvo]);
          if (r.rows[0].aguardando) { aguardando = true; break; }
          await new Promise(resolve => setTimeout(resolve, 10));
        }
        assert.ok(aguardando, 'a exportação não atingiu a barreira real de leitura');
        if (evento === 'suspensao') {
          await externoReg.executar('update assinantes set suspenso_em=$1 where tenant=$2', [new Date().toISOString(), a.tenant]);
        } else {
          const claims = JSON.parse(Buffer.from(opcoes.token.split('.')[1], 'base64url').toString('utf8'));
          await externoTenant.executar('update sessoes set revogada_em=$1,motivo=$2 where familia=$3',
            [new Date().toISOString(), 'logout sintético na barreira', claims.fam]);
        }
        // Mutação feita e commitada por conexão independente; só então libera
        // a leitura. Testa a última conferência mesmo contra escritor sem ciclo.
        await barreira.query('rollback'); travada = false;
        const resposta = await requisicao;
        assert.equal(resposta.status, evento === 'suspensao' ? 403 : 401, resposta.texto);
        assert.equal(resposta.json.dados, undefined, 'entregou conteúdo após perder autorização');
        assert.ok(!resposta.texto.includes('legado-'), 'vazou o nome da conta na resposta recusada');
      } finally {
        if (travada) await barreira.query('rollback');
        barreira.release();
        if (requisicao) await requisicao.catch(() => {});
        await fechar(externoReg); await fechar(externoTenant); await pool.end();
      }
    });
  }
});
