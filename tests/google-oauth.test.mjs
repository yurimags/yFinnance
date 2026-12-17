import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { criarServidor, escutar, fecharTudo, prepararTenant } from '../src/app.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import * as auth from '../src/dominio/auth.mjs';
import { abrir, schemaDoTenant } from '../src/core/banco.mjs';
import { criarSchema } from '../src/core/esquemas.mjs';
import { DIR_MIGRATIONS_REGISTRO, migrar, pendentes } from '../src/core/migracoes.mjs';
import { criarResolvedor } from '../src/http/tenants.mjs';
import { criarManipulador } from '../src/http/rotas.mjs';
import { servirComContexto } from '../api/proxy.mjs';
import { origensDeRequisicaoGoogle } from '../netlify/functions/yfinnance.mjs';
import { fecharBanco, prepararDeTeste, registroMigrado, slugDeTeste, tempDir } from './ajuda.mjs';

const host = 'google-yf.exemplo.invalid';
const origem = 'https://' + host;
const retorno = '/api/cadastro/google/retorno';
const inicio = '/api/cadastro/google/iniciar';
const inicioCadastro = '/api/cadastro/google/criar';
const inicioDesktop = '/api/cadastro/google/desktop/iniciar';
const resgateDesktop = '/api/cadastro/google/desktop/resgatar';
const senha = 'senha sintética para autorização';
const clientId = 'fixture.apps.googleusercontent.com';
const clientSecret = 'segredo_google_sintetico';
const sujeito = 'sujeito-google-teste';
const siteExterno = {
  'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document',
};

async function googleFalso() {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const outraChave = await generateKeyPair('RS256');
  const jwk = { ...await exportJWK(publicKey), kid: 'chave-sintetica', alg: 'RS256' };
  const codigos = new Map();
  let trocas = 0;
  return {
    get trocas() { return trocas; },
    autorizar(codigo, autorizacao, opcoes) { codigos.set(codigo, { autorizacao, ...opcoes }); },
    async buscar(url, opcoes) {
      if (String(url) === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({ keys: [jwk] });
      assert.equal(String(url), 'https://oauth2.googleapis.com/token');
      trocas++;
      const dados = opcoes.body;
      assert.equal(dados.get('client_id'), clientId);
      assert.equal(dados.get('client_secret'), clientSecret);
      assert.equal(dados.get('redirect_uri'), origem + retorno);
      const fluxo = codigos.get(dados.get('code'));
      assert.ok(fluxo);
      codigos.delete(dados.get('code'));
      const { autorizacao, claims, falha, chaveDiferente, aguardar } = fluxo;
      assert.equal(createHash('sha256').update(dados.get('code_verifier')).digest('base64url'),
        autorizacao.searchParams.get('code_challenge'));
      if (aguardar) await aguardar();
      if (falha) return Response.json({ erro: 'mensagem sintética do provedor' }, { status: 503 });
      const instante = Math.floor(Date.now() / 1000);
      const token = await new SignJWT({
        iss: 'https://accounts.google.com', aud: clientId, sub: sujeito,
        nonce: autorizacao.searchParams.get('nonce'), iat: instante, exp: instante + 3600, ...claims,
      }).setProtectedHeader({ alg: 'RS256', kid: jwk.kid }).sign(chaveDiferente ? outraChave.privateKey : privateKey);
      return Response.json({ id_token: token, access_token: 'somente-para-fixture' });
    },
  };
}

async function laboratorio(t, cadastro = {}) {
  const registro = await registroMigrado();
  t.after(() => fecharBanco(registro));
  const base = await prepararDeTeste();
  t.after(() => fecharBanco(base.db));
  const preparados = new Map();
  async function criarTitular(nome) {
    const preparado = await prepararDeTeste();
    t.after(() => fecharBanco(preparado.db));
    const email = nome + '@yf.exemplo.invalid';
    const tenant = preparado.db.__slug;
    preparados.set(tenant, preparado);
    const conta = await assinantes.criar(registro, { email, tenant, estado: 'ativa' });
    await auth.registrar_(preparado.db, { email, senha });
    return { ...conta, db: preparado.db, caminho: '/api/t/' + tenant + '/auth' };
  }
  const a = await criarTitular('alfa');
  const b = await criarTitular('beta');
  const resolvedor = criarResolvedor({
    registro, origemCadastro: origem, hostsCadastroAlternativos: ['preview.exemplo.invalid'],
    preparar: async ({ tenant }) => {
      if (preparados.has(tenant) || !cadastro.stripe) return preparados.get(tenant);
      const preparado = await prepararTenant(tenant, { criarSeFaltar: true, silencioso: true });
      preparado.db.__slug = tenant;
      t.after(() => fecharBanco(preparado.db));
      preparados.set(tenant, preparado);
      return preparado;
    },
  });
  const google = await googleFalso();
  const { servidor, ctx } = criarServidor(base, {
    hosts: [host, 'preview.exemplo.invalid'], registro, resolvedor, googleOAuth: { clientId, clientSecret },
    buscarGoogle: google.buscar, ...cadastro,
  });
  const porta = await escutar(servidor, 0);
  ctx.porta = porta;
  t.after(() => fecharTudo(servidor, base.db));

  function pedir(caminho, { metodo = 'GET', corpo, destino = host, cabecalhos = {} } = {}) {
    return new Promise((resolve, reject) => {
      const headers = { Host: destino, ...(metodo !== 'GET' ? { Origin: 'https://' + destino } : {}), ...cabecalhos };
      const dados = corpo === undefined ? undefined : JSON.stringify(corpo);
      if (dados !== undefined) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(dados);
      }
      const req = http.request({ host: '127.0.0.1', port: porta, path: caminho, method: metodo, headers }, (res) => {
        const partes = [];
        res.on('data', (parte) => partes.push(parte));
        res.on('error', reject);
        res.on('end', () => {
          const texto = Buffer.concat(partes).toString('utf8');
          resolve({ status: res.statusCode, headers: res.headers, corpo: texto ? JSON.parse(texto) : null });
        });
      });
      req.on('error', reject);
      req.end(dados);
    });
  }

  const post = (caminho, corpo, cabecalhos) => pedir(caminho, { metodo: 'POST', corpo, cabecalhos });
  const bearer = (access) => ({ Authorization: 'Bearer ' + access });
  const parCookie = (resposta, posicao = 0) => resposta.headers['set-cookie']?.[posicao]?.split(';')[0];
  async function entrar(conta, senhaAtual = senha) {
    const resposta = await post(conta.caminho + '/login', { email: conta.email, senha: senhaAtual });
    assert.equal(resposta.status, 200);
    return { cookie: parCookie(resposta), cabecalhos: bearer(resposta.corpo.access) };
  }

  async function iniciar(caminho, corpo, cabecalhos) {
    const resposta = await post(caminho, corpo, cabecalhos);
    assert.equal(resposta.status, 200, JSON.stringify(resposta.corpo));
    assert.deepEqual(Object.keys(resposta.corpo), ['url']);
    const autorizacao = new URL(resposta.corpo.url);
    assert.equal(autorizacao.origin, 'https://accounts.google.com');
    assert.equal(autorizacao.searchParams.get('scope'), caminho === inicioCadastro ? 'openid email' : 'openid');
    assert.equal(autorizacao.searchParams.get('code_challenge_method'), 'S256');
    assert.match(resposta.headers['set-cookie'][0], /^__Host-yf_google=[^;]+; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=600$/);
    const estado = autorizacao.searchParams.get('state');
    const cookie = parCookie(resposta);
    return { autorizacao, estado, cookie };
  }

  let sequencia = 0;
  function concluir(fluxo, { parametros = {}, cookie = fluxo.cookie, opcoesGoogle } = {}) {
    const codigo = 'codigo-sintetico-' + ++sequencia;
    google.autorizar(codigo, fluxo.autorizacao, opcoesGoogle);
    const busca = new URLSearchParams({ state: fluxo.estado, code: codigo, ...parametros });
    return pedir(retorno + '?' + busca, { cabecalhos: { ...siteExterno, Cookie: cookie } });
  }
  return { a, b, registro, ctx, pedir, post, bearer, parCookie, entrar, iniciar, concluir, google };
}

test('cadastro Google reserva Checkout uma vez e provisiona titular, vínculo e sessão juntos', async (t) => {
  const email = 'titular-cadastro-sintetico@gmail.com';
  const plano = 'price_cadastro';
  const cliente = 'cus_cadastrogoogle';
  const idCheckout = 'cs_test_cadastrogoogle';
  const assinatura = {
    id: 'sub_cadastrogoogle', status: 'trialing', livemode: false, customer: cliente,
    items: { has_more: false, data: [{ price: { id: plano }, quantity: 1 }] },
  };
  let sessao;
  let postsStripe = 0;
  let tokenEmail;
  const { a, pedir, post, iniciar, concluir, registro, entrar, parCookie } = await laboratorio(t, {
    stripe: { priceId: plano, chaveSecreta: 'rk_test_sintetica', livemode: false, diasDeTeste: 3 },
    enviarEmailCadastro: async ({ url }) => { tokenEmail = new URL(url).hash.split('=')[1]; },
    buscarStripe: async (url, opcoes) => {
      const caminho = new URL(url).pathname;
      if (caminho === '/v1/subscriptions/' + assinatura.id) return Response.json(assinatura);
      if (caminho === '/v1/checkout/sessions/' + idCheckout) return Response.json(sessao);
      const corpo = new URLSearchParams(opcoes.body);
      assert.equal(opcoes.method, 'POST');
      postsStripe++;
      if (caminho === '/v1/customers') {
        assert.equal(corpo.get('email'), email);
        return Response.json({ id: cliente, email, livemode: false });
      }
      assert.equal(caminho, '/v1/checkout/sessions');
      sessao = {
        id: idCheckout, status: 'open', mode: 'subscription', livemode: false, customer: cliente,
        url: 'https://checkout.stripe.com/c/pay/' + idCheckout, success_url: origem + '/?checkout={CHECKOUT_SESSION_ID}',
        client_reference_id: corpo.get('client_reference_id'), customer_details: { email },
        line_items: { has_more: false, data: [{ price: { id: plano }, quantity: 1 }] },
      };
      return Response.json(sessao);
    },
  });
  const reservar = () => iniciar(inicioCadastro, { plano });
  const autorizar = (fluxo, claims) => concluir(fluxo, { opcoesGoogle: { claims } });
  assert.equal((await post(inicioCadastro, { plano: 'price_fora_do_catalogo' })).status, 400);
  assert.equal((await pedir(inicioCadastro, { metodo: 'POST', corpo: { plano }, destino: 'preview.exemplo.invalid' })).status, 404);
  const externo = await autorizar(await reservar(), { email: 'teste@external.example', email_verified: true });
  assert.match(externo.headers.location, /google=cadastro-email$/);
  const existente = await autorizar(await reservar(), { email: a.email, email_verified: true, hd: 'yf.exemplo.invalid' });
  assert.match(existente.headers.location, /google=cadastro-existente$/);
  assert.equal(postsStripe, 0);

  await post('/api/cadastro/email', { email, plano });
  const fluxo = await reservar();
  const autorizado = await autorizar(fluxo, { email, email_verified: true });
  assert.match(autorizado.headers.location, /google=cadastro-ok$/);
  assert.equal((await autorizar(fluxo, { email, email_verified: true })).headers.location, '/?google=erro');
  assert.equal((await post('/api/cadastro/email/confirmar', { token: tokenEmail })).status, 400);
  const cookieGoogle = parCookie(autorizado, 1);
  assert.match(autorizado.headers['set-cookie'][1], /^__Host-yf_cadastro_google=.*; Path=\/; HttpOnly; Secure; SameSite=Strict;/);
  assert.deepEqual((await pedir('/api/cadastro/email', { cabecalhos: { Cookie: cookieGoogle } })).corpo,
    { confirmado: true, plano, mercado: 'BR', metodo: 'google' });

  const contaA = await entrar(a);
  const desvinculado = await iniciar(a.caminho + '/google', { senha }, contaA.cabecalhos);
  assert.match((await concluir(desvinculado)).headers.location, /google=erro/);

  const cookieTroca = cookieGoogle.replace('__Host-yf_cadastro_google=', 'yf_email_cadastro=');
  assert.equal((await post('/api/cadastro/checkout', {}, { Cookie: cookieTroca })).status, 403);
  assert.equal((await post('/api/cadastro/checkout', {}, { Cookie: cookieGoogle })).corpo.url, sessao.url);
  assert.equal((await post('/api/cadastro/concluir', { checkout: idCheckout }, { Cookie: cookieGoogle })).status, 403);
  assert.equal(await assinantes.porEmail(registro, email), null);

  sessao = { ...sessao, status: 'complete', payment_status: 'no_payment_required', subscription: assinatura };
  const concluirCadastro = () => post('/api/cadastro/concluir', { checkout: idCheckout, nome: 'Titular de teste' }, { Cookie: cookieGoogle });
  const respostas = await Promise.all([concluirCadastro(), concluirCadastro()]);
  assert.deepEqual(respostas.map((r) => r.status).sort(), [201, 403], JSON.stringify(respostas.map((r) => r.corpo)));
  const resposta = respostas.find((r) => r.status === 201);
  assert.match(resposta.headers['set-cookie'][1], /^__Host-yf_cadastro_google=;.*Max-Age=0$/);
  assert.equal((await concluirCadastro()).status, 403);
  assert.equal((await pedir('/api/cadastro/email', { cabecalhos: { Cookie: cookieGoogle } })).corpo.confirmado, false);
  const conta = await assinantes.porEmail(registro, email);
  assert.equal(resposta.corpo.destino, '/?conta=' + conta.tenant);
  assert.equal((await post('/api/cadastro/concluir', { checkout: idCheckout, senha }, { Cookie: cookieTroca })).status, 403);
  assert.equal((await post('/api/cadastro/entrar', { email, senha })).status, 401);
  assert.equal((await concluir(await iniciar(inicio, {}))).headers.location, '/?conta=' + conta.tenant + '&google=ok');
  assert.equal((await autorizar(await reservar(), { email, email_verified: true })).headers.location,
    '/?cadastro=1&mercado=BR&google=cadastro-existente');
  assert.equal(postsStripe, 2);
});

test('Google Desktop entrega apenas código efêmero ao loopback e cria sessão no resgate canônico', async (t) => {
  const { a, b, registro, pedir, post, parCookie, iniciar, concluir, entrar } = await laboratorio(t);
  const portaLocal = 51234;
  const baseLocal = `http://127.0.0.1:${portaLocal}`;
  const aleatorio = () => randomBytes(32).toString('base64url');
  const gerarDesafio = (valor) => createHash('sha256').update(valor).digest('base64url');
  const linkA = a.caminho + '/google';
  const sessaoA = await entrar(a);
  const retornoLocal = aleatorio();
  const verificadorLocal = aleatorio();
  const parametros = new URLSearchParams({
    porta: String(portaLocal), retorno: retornoLocal, desafio: gerarDesafio(verificadorLocal),
  });
  const caminho = inicioDesktop + '?' + parametros;

  assert.equal((await pedir(caminho)).status, 403);
  assert.equal((await pedir(caminho, { destino: 'preview.exemplo.invalid' })).status, 404);
  assert.equal((await pedir(caminho + '&porta=23456', { cabecalhos: siteExterno })).status, 400);

  async function abrirDesktop() {
    const resposta = await pedir(caminho, { cabecalhos: siteExterno });
    assert.equal(resposta.status, 303, JSON.stringify(resposta.corpo));
    const autorizacao = new URL(resposta.headers.location);
    assert.equal(autorizacao.origin, 'https://accounts.google.com');
    assert.equal(autorizacao.searchParams.get('redirect_uri'), origem + retorno);
    assert.equal(autorizacao.searchParams.get('scope'), 'openid');
    assert.equal(autorizacao.searchParams.get('code_challenge_method'), 'S256');
    assert.notEqual(autorizacao.searchParams.get('code_challenge'), parametros.get('desafio'));
    assert.match(resposta.headers['set-cookie'][0], /^__Host-yf_google_desktop=[^;]+; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=600$/);
    return { autorizacao, estado: autorizacao.searchParams.get('state'), cookie: parCookie(resposta) };
  }

  const pastaLocal = '/yfinnance/google/' + retornoLocal;
  const erroLocal = baseLocal + pastaLocal + '?erro=1';
  const cancelado = await concluir(await abrirDesktop(), { parametros: { error: 'access_denied' } });
  assert.equal(cancelado.headers.location, erroLocal);
  const pendenteWeb = await iniciar(inicio, {});
  const pendenteDesktop = await abrirDesktop();
  const cookiesEmComum = pendenteWeb.cookie + '; ' + pendenteDesktop.cookie;
  const semVinculo = await concluir(pendenteDesktop, { cookie: cookiesEmComum });
  assert.equal(semVinculo.headers.location, erroLocal);
  assert.equal(semVinculo.headers['set-cookie'].length, 1);
  assert.match(semVinculo.headers['set-cookie'][0], /^__Host-yf_google_desktop=;/);
  const mantidoWeb = await concluir(pendenteWeb, { cookie: pendenteWeb.cookie });
  assert.equal(mantidoWeb.headers.location, '/?google=sem-vinculo');
  assert.match(mantidoWeb.headers['set-cookie'][0], /^__Host-yf_google=;/);

  const vincular = () => iniciar(linkA, { senha }, sessaoA.cabecalhos);
  const desvincular = () => pedir(linkA, { metodo: 'DELETE', corpo: { senha }, cabecalhos: sessaoA.cabecalhos });
  await concluir(await vincular());
  async function autorizarDesktop() {
    const fluxo = await abrirDesktop();
    const autorizado = await concluir(fluxo);
    assert.equal(autorizado.status, 303);
    const retorno = new URL(autorizado.headers.location);
    assert.equal(retorno.origin, baseLocal);
    assert.equal(retorno.pathname, pastaLocal);
    assert.deepEqual([...retorno.searchParams.keys()], ['codigo']);
    assert.equal(autorizado.headers['set-cookie'].length, 1);
    assert.doesNotMatch(autorizado.headers['set-cookie'][0], /^yf_refresh=/);
    assert.equal((await concluir(fluxo)).headers.location, '/?google=erro');
    const codigo = retorno.searchParams.get('codigo');
    assert.match(codigo, /^[A-Za-z0-9_-]{43}$/);
    return { codigo, verificador: verificadorLocal };
  }

  const expirado = await autorizarDesktop();
  await registro.executar('update google_oauth_desktop set codigo_expira_em = clock_timestamp() where codigo_hash = $1',
    [gerarDesafio(expirado.codigo)]);
  assert.equal((await post(resgateDesktop, expirado)).status, 401);

  const anterior = await autorizarDesktop();
  assert.deepEqual((await desvincular()).corpo, { vinculado: false });
  await concluir(await vincular());
  assert.equal((await post(resgateDesktop, anterior)).status, 401);

  const credencial = await autorizarDesktop();
  assert.equal((await post(resgateDesktop, credencial, { Origin: 'https://outro.exemplo.invalid' })).status, 403);
  assert.equal((await post(resgateDesktop, { ...credencial, verificador: aleatorio() })).status, 401);
  const respostas = await Promise.all([post(resgateDesktop, credencial), post(resgateDesktop, credencial)]);
  assert.deepEqual(respostas.map(r => r.status).sort(), [200, 401]);
  const login = respostas.find(r => r.status === 200);
  assert.deepEqual(login.corpo, { url: '/?conta=' + a.tenant + '&google=ok' });
  assert.match(login.headers['set-cookie'][0], /^yf_refresh=[^;]+; HttpOnly; SameSite=Strict; Path=\/api\/t\/[^/]+\/auth; Max-Age=\d+; Secure$/);
  const Cookie = parCookie(login);
  assert.equal((await post(b.caminho + '/refresh', {}, { Cookie })).status, 401);
  const renovada = await post(a.caminho + '/refresh', {}, { Cookie });
  assert.equal(renovada.status, 200);
  assert.equal(renovada.corpo.usuario.email, a.email);
});

test('Google OIDC usa a sessão titular e as mesmas guardas de acesso no HTTP real', async (t) => {
  const l = await laboratorio(t);
  const { a, b, registro, pedir, post, iniciar, concluir, entrar, parCookie, bearer, google } = l;
  const sessaoA = await entrar(a);
  const sessaoB = await entrar(b);
  const linkA = a.caminho + '/google';
  const linkB = b.caminho + '/google';
  const destinoA = '/?conta=' + a.tenant;
  const estadoB = '/?conta=' + b.tenant + '&google=erro#/google';

  await t.test('oferta desativada e habilitada, origem, autenticação e método', async () => {
    assert.deepEqual((await pedir('/api/cadastro/oferta')).corpo, { cadastro_disponivel: false, google_disponivel: true });
    assert.equal((await pedir(a.caminho + '/estado')).corpo.google_disponivel, true);
    assert.equal((await pedir(a.caminho + '/eu', { cabecalhos: sessaoA.cabecalhos })).corpo.google_disponivel, true);
    assert.equal((await pedir(linkA)).status, 401);
    assert.equal((await post(linkA, { senha })).status, 401);
    assert.equal((await pedir(linkA, { metodo: 'DELETE', corpo: { senha } })).status, 401);
    assert.equal((await pedir(linkB, { cabecalhos: sessaoA.cabecalhos })).status, 401);
    assert.equal((await post(linkA, { senha: 'errada' }, sessaoA.cabecalhos)).status, 401);
    assert.equal((await post(inicio, {}, { Origin: 'https://outro.exemplo.invalid' })).status, 403);
    assert.equal((await pedir(inicio, { metodo: 'POST', destino: 'preview.exemplo.invalid', corpo: {} })).status, 404);
    assert.equal((await pedir('/api/cadastro/oferta', { cabecalhos: siteExterno })).status, 403);
    const provedor = l.ctx.googleOidc;
    l.ctx.googleOidc = null;
    try {
      assert.equal((await post(inicio, {})).status, 404);
      assert.equal((await pedir(a.caminho + '/estado')).corpo.google_disponivel, undefined);
      assert.equal((await pedir(retorno)).status, 404);
    } finally { l.ctx.googleOidc = provedor; }
  });

  await t.test('recusa estado incorreto ou expirado e falhas do provedor com destino genérico', async () => {
    const fluxo = await iniciar(inicio, {});
    const anterior = google.trocas;
    assert.equal((await concluir(fluxo, { cookie: 'outro=valor' })).headers.location, '/?google=erro');
    assert.equal((await concluir({ ...fluxo, estado: 'a'.repeat(43) })).headers.location, '/?google=erro');
    assert.equal(google.trocas, anterior);
    assert.equal((await concluir(fluxo, { opcoesGoogle: { falha: true } })).headers.location, '/?google=erro');
    assert.equal((await concluir(fluxo)).headers.location, '/?google=erro');
    assert.equal(google.trocas, anterior + 1);
    const expirado = await iniciar(inicio, {});
    await registro.executar('update google_oauth_estados set expira_em = clock_timestamp()');
    assert.equal((await concluir(expirado)).headers.location, '/?google=erro');
    const cancelado = await iniciar(inicio, {});
    assert.equal((await concluir(cancelado, { parametros: { error: 'access_denied' } })).headers.location, '/?google=erro');
  });

  await t.test('valida issuer, audience, nonce, expiração, assinatura e subject', async () => {
    for (const claims of [
      { iss: 'https://outro.exemplo.invalid' }, { aud: 'outro' }, { azp: 'outro' }, { nonce: 'outro' },
      { exp: Math.floor(Date.now() / 1000) - 120 }, { sub: '' },
    ]) {
      const fluxo = await iniciar(inicio, {});
      assert.equal((await concluir(fluxo, { opcoesGoogle: { claims } })).headers.location, '/?google=erro');
    }
    const fluxo = await iniciar(inicio, {});
    assert.equal((await concluir(fluxo, { opcoesGoogle: { chaveDiferente: true } })).headers.location, '/?google=erro');
  });

  await t.test('Google sem vínculo orienta o assinante. O mesmo estado rende uma única troca', async () => {
    const fluxo = await iniciar(inicio, {});
    const resultados = await Promise.all([concluir(fluxo), concluir(fluxo)]);
    assert.deepEqual(resultados.map((r) => r.headers.location).sort(), ['/?google=erro', '/?google=sem-vinculo']);
    assert.ok(resultados.every((r) => r.status === 303 && r.headers['cache-control'] === 'no-store'));
    assert.ok(resultados.every((r) => r.headers['referrer-policy'] === 'no-referrer'));
    assert.equal((await assinantes.quantos(registro)), 2);
  });

  await t.test('revogação invalida vínculo pendente. Concorrência permite um vínculo por sub', async () => {
    const revogavel = await entrar(b);
    const pendente = await iniciar(linkB, { senha }, revogavel.cabecalhos);
    assert.equal((await post(b.caminho + '/logout', {}, { Cookie: revogavel.cookie })).status, 200);
    assert.equal((await concluir(pendente)).headers.location, estadoB);
    const alvo = await iniciar(linkA, { senha }, sessaoA.cabecalhos);
    const concorrente = await iniciar(linkA, { senha }, sessaoA.cabecalhos);
    const outroTitular = await iniciar(linkB, { senha }, sessaoB.cabecalhos);
    const resultados = await Promise.all([concluir(alvo), concluir(concorrente)]);
    assert.deepEqual(resultados.map((r) => r.headers.location).sort(),
      [destinoA + '&google=erro#/google', destinoA + '&google=vinculado#/google']);
    assert.equal((await concluir(outroTitular)).headers.location, estadoB);
    assert.deepEqual((await pedir(linkA, { cabecalhos: sessaoA.cabecalhos })).corpo, { vinculado: true });
    assert.deepEqual((await pedir(linkB, { cabecalhos: sessaoB.cabecalhos })).corpo, { vinculado: false });
  });

  await t.test('suspensão, usuário desativado e bloqueio de senha também se aplicam ao Google', async () => {
    await assinantes.suspender(registro, a.tenant, { motivo: 'suspensão sintética' });
    assert.equal((await concluir(await iniciar(inicio, {}))).headers.location, '/?google=erro');
    await assinantes.reativar(registro, a.tenant);
    await a.db.executar('update usuarios set ativo = 0');
    assert.equal((await concluir(await iniciar(inicio, {}))).headers.location, '/?google=erro');
    await a.db.executar('update usuarios set ativo = 1, bloqueado_ate = $1', [new Date(Date.now() + 120_000).toISOString()]);
    assert.equal((await concluir(await iniciar(inicio, {}))).headers.location, '/?google=erro');
    await a.db.executar('update usuarios set bloqueado_ate = null');
  });

  await t.test('Google abre refresh no tenant certo e desvínculo preserva sessão já aberta', async () => {
    const login = await concluir(await iniciar(inicio, {}));
    assert.equal(login.headers.location, destinoA + '&google=ok');
    assert.match(login.headers['set-cookie'][1], /SameSite=Strict; Path=\/api\/t\/[^/]+\/auth; Max-Age=\d+; Secure$/);
    const Cookie = parCookie(login, 1);
    assert.equal((await post(b.caminho + '/refresh', {}, { Cookie })).status, 401);
    const renovada = await post(a.caminho + '/refresh', {}, { Cookie });
    assert.equal(renovada.status, 200);
    assert.equal(renovada.corpo.usuario.email, a.email);
    assert.equal((await pedir(b.caminho + '/eu', { cabecalhos: bearer(renovada.corpo.access) })).corpo.usuario, null);
    const desconectar = (senhaAtual) => pedir(linkA, {
      metodo: 'DELETE', corpo: { senha: senhaAtual }, cabecalhos: sessaoA.cabecalhos,
    });
    assert.equal((await desconectar('errada')).status, 401);
    assert.deepEqual((await desconectar(senha)).corpo, { vinculado: false });
    assert.equal((await concluir(await iniciar(inicio, {}))).headers.location, '/?google=sem-vinculo');
    const sessaoMantida = await post(a.caminho + '/refresh', {}, { Cookie: parCookie(renovada) });
    assert.equal(sessaoMantida.status, 200);
    assert.equal((await post(a.caminho + '/logout', {}, { Cookie: parCookie(sessaoMantida) })).status, 200);
    assert.equal((await post(a.caminho + '/refresh', {}, { Cookie: parCookie(sessaoMantida) })).status, 401);
    assert.ok((await entrar(a)).cookie);
  });

  await t.test('remoção do assinante limpa vínculo e desafios pendentes do registro', async () => {
    const pendente = await iniciar(linkB, { senha }, sessaoB.cabecalhos);
    const fluxo = await iniciar(linkB, { senha }, sessaoB.cabecalhos);
    const vinculado = await concluir(fluxo);
    assert.equal(vinculado.headers.location, '/?conta=' + b.tenant + '&google=vinculado#/google');
    await registro.executar('delete from assinantes where assinante_id = $1', [b.assinante_id]);
    assert.equal((await concluir(pendente)).headers.location, '/?google=erro');
    assert.equal((await concluir(await iniciar(inicio, {}))).headers.location, '/?google=sem-vinculo');
    assert.deepEqual(await registro.um('select count(*)::int as n from google_vinculos'), { n: 0 });
    assert.deepEqual(await registro.um('select count(*)::int as n from google_oauth_estados where assinante_id = $1',
      [b.assinante_id]), { n: 0 });
  });

  await t.test('desvínculo cancela retorno pendente e troca de código em voo, com senha longa', { timeout: 20_000 }, async () => {
    const titular = await auth.porEmail(a.db, a.email);
    const senhaLonga = 'senha sintética de perfil '.repeat(11);
    await auth.trocarSenha(a.db, titular.usuario_id, { atual: senha, nova: senhaLonga });
    const sessao = await entrar(a, senhaLonga);
    const comSenha = { senha: senhaLonga };
    const vincular = await iniciar(linkA, comSenha, sessao.cabecalhos);
    const pendente = await iniciar(linkA, comSenha, sessao.cabecalhos);
    const emVoo = await iniciar(linkA, comSenha, sessao.cabecalhos);
    assert.equal((await concluir(vincular)).headers.location, destinoA + '&google=vinculado#/google');

    const iniciouTroca = Promise.withResolvers();
    const continuarTroca = Promise.withResolvers();
    const retornoEmVoo = concluir(emVoo, { opcoesGoogle: { aguardar: () => {
      iniciouTroca.resolve();
      return continuarTroca.promise;
    } } });
    await iniciouTroca.promise;
    try {
      const removido = await pedir(linkA, { metodo: 'DELETE', corpo: comSenha, cabecalhos: sessao.cabecalhos });
      assert.equal(removido.status, 200);
      const trocas = google.trocas;
      assert.equal((await concluir(pendente)).headers.location, '/?google=erro');
      assert.equal(google.trocas, trocas);
    } finally {
      continuarTroca.resolve();
    }
    assert.equal((await retornoEmVoo).headers.location, destinoA + '&google=erro#/google');
    assert.deepEqual((await pedir(linkA, { cabecalhos: sessao.cabecalhos })).corpo, { vinculado: false });
    assert.equal((await concluir(await iniciar(inicio, {}))).headers.location, '/?google=sem-vinculo');
  });
});

test('iniciações Google compartilham cota por janela, contam estados usados e expurgam em lotes', async (t) => {
  const { a, b, registro, post, entrar } = await laboratorio(t);
  await registro.executar(
    `insert into google_oauth_estados (estado_hash, navegador_hash, expira_em, consumido_em)
       select 'reserva-' || seq, 'navegador', clock_timestamp() + interval '9 minutes', clock_timestamp()
         from generate_series(1, 299) seq`,
  );
  await registro.executar(
    `insert into google_oauth_estados (estado_hash, navegador_hash, expira_em)
       select 'expirado-' || seq, 'navegador', clock_timestamp() - interval '1 minute'
         from generate_series(1, 150) seq`,
  );
  const inicios = await Promise.all([1, 2, 3].map((n) =>
    post(inicio, {}, { 'X-Forwarded-For': '192.0.2.' + n }),
  ));
  assert.deepEqual(inicios.map((r) => r.status).sort(), [200, 429, 429]);
  assert.ok(inicios.filter((r) => r.status === 429).every((r) => r.headers['set-cookie'] === undefined));
  const expirados = () => registro.um(
    'select count(*)::int as n from google_oauth_estados where expira_em <= statement_timestamp()',
  );
  assert.deepEqual(await expirados(), { n: 50 });
  await registro.executar("update google_oauth_estados set expira_em = statement_timestamp() where estado_hash = 'reserva-1'");
  assert.equal((await post(inicio, {})).status, 200);
  assert.deepEqual(await expirados(), { n: 0 });
  assert.equal((await post(inicio, {})).status, 429);

  const sessaoA = await entrar(a);
  const sessaoB = await entrar(b);
  const titular = await auth.porEmail(a.db, a.email);
  await registro.executar(
    `insert into google_oauth_estados
      (estado_hash, navegador_hash, expira_em, invalidado_em, assinante_id, usuario_id, familia, senha_versao)
       select 'perfil-' || seq, 'navegador', clock_timestamp() + interval '9 minutes', clock_timestamp(),
              $1, $2, '10000000-0000-4000-8000-000000000000', 'versao'
         from generate_series(1, 10) seq`,
    [a.assinante_id, titular.usuario_id],
  );
  assert.equal((await post(a.caminho + '/google', { senha }, sessaoA.cabecalhos)).status, 429);
  assert.equal((await post(b.caminho + '/google', { senha }, sessaoB.cabecalhos)).status, 200);
});


test('cota anônima Google usa somente o contexto Netlify, com pseudônimo diário por ambiente', () => {
  const req = new Request(origem + inicio, {
    method: 'POST', headers: { 'X-Forwarded-For': '192.0.2.41', 'X-Nf-Client-Connection-Ip': '192.0.2.42' },
  });
  const env = { YF_SEGREDO_ACCESS: 'segredo-sintetico-de-teste-de-cota', YF_AMBIENTE: 'homologacao' };
  const dia = Date.UTC(2026, 11, 16);
  const origemHash = (ip, agora = dia, ambiente = env) => origensDeRequisicaoGoogle(req, { ip }, ambiente, agora);
  const rede = origemHash('2001:db8:abcd:ef00::10');
  assert.equal(rede.length, 3);
  for (const pseudonimo of rede) assert.match(pseudonimo, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(origemHash('2001:db8:abcd:ef00:90:20:12:70'), rede);
  assert.notDeepEqual(origemHash('2001:db8:abcd:ef01::10'), rede);
  assert.notDeepEqual(origemHash('2001:db8:abcd:ef00::10', dia, { ...env, YF_AMBIENTE: 'producao' }), rede);
  assert.deepEqual(origemHash('::ffff:192.0.2.41'), origemHash('192.0.2.41'));
  assert.deepEqual(origemHash('::ffff:c000:229'), origemHash('192.0.2.41'));
  assert.equal(origemHash('2001:db8:abcd:ef00::10', dia - 1)[0], rede[1]);
  assert.equal(origensDeRequisicaoGoogle(req, {}, env, dia), undefined);
  assert.equal(origemHash('192.0.2.41, 192.0.2.42'), undefined);
  assert.equal(origemHash('fe80::1%nic'), undefined);
  assert.equal(origensDeRequisicaoGoogle(new Request(origem + retorno), {}, env, dia), null);
});

test('cota Google por origem preserva vaga em redes independentes e limites por modalidade', async (t) => {
  const { ctx, registro, post } = await laboratorio(t);
  const env = { YF_SEGREDO_ACCESS: 'segredo-sintetico-de-teste-de-cota', YF_AMBIENTE: 'homologacao' };
  const dia = Date.UTC(2026, 11, 16);
  const redeA = '2001:db8:100:50::f1';
  const redeB = '2001:db8:100:51::f1';
  const requisicao = () => new Request(origem + inicio, {
    method: 'POST', headers: { Host: host, Origin: origem, 'Content-Type': 'application/json' }, body: '{}',
  });
  const origemOntem = origensDeRequisicaoGoogle(requisicao(), { ip: redeA }, env, dia - 1)[0];
  await registro.executar(
    `insert into google_oauth_estados (estado_hash, navegador_hash, expira_em, consumido_em, origem_hash)
       select 'cota-sintetica-' || seq, 'navegador', clock_timestamp() + interval '9 minutes', clock_timestamp(), $1
         from generate_series(1, 29) seq`, [origemOntem],
  );
  const manipular = criarManipulador(ctx);
  const adaptar = (req, ip) => servirComContexto(() => ({ manipular }), req, undefined, {
    origensGoogle: origensDeRequisicaoGoogle(req, { ip }, env, dia),
  });

  const concorrentes = await Promise.all([
    adaptar(requisicao(), redeA),
    adaptar(requisicao(), '2001:db8:100:50:51:70:90:ff'),
  ]);
  assert.deepEqual(concorrentes.map((r) => r.status).sort(), [200, 429]);
  const bloqueada = concorrentes.find((r) => r.status === 429);
  assert.equal(bloqueada.headers.get('set-cookie'), null);
  assert.equal((await adaptar(requisicao(), redeB)).status, 200);

  const query = new URLSearchParams({
    porta: '51234', retorno: randomBytes(32).toString('base64url'), desafio: randomBytes(32).toString('base64url'),
  });
  const desktop = new Request(`${origem}${inicioDesktop}?${query}`, { headers: { Host: host, ...siteExterno } });
  assert.equal((await adaptar(desktop, redeA)).status, 303);
  // O caminho local continua funcional com cota global e sem origem persistida.
  assert.equal((await post(inicio, {}, { 'X-Forwarded-For': redeA })).status, 200);
  assert.equal((await registro.um(
    "select count(*)::int as n from google_oauth_estados where origem_hash is null",
  )).n, 1);
});


test('migração 020 aceita o registro 019 preservando estados e compatibilidade com o runtime de ponte', async (t) => {
  const slug = slugDeTeste();
  await criarSchema(slug);
  const banco = abrir(schemaDoTenant(slug));
  banco.__slug = slug;
  t.after(() => fecharBanco(banco));
  const temporario = tempDir('yf-cota-migracao-');
  t.after(() => fs.rm(temporario, { recursive: true, force: true }));
  const dir019 = path.join(temporario, 'registro');
  await fs.mkdir(dir019);
  const arquivo020 = '020-quota-oauth-origem.sql';
  for (const arquivo of await fs.readdir(DIR_MIGRATIONS_REGISTRO)) {
    if (arquivo.endsWith('.sql') && Number(arquivo.slice(0, 3)) < 20) {
      await fs.copyFile(path.join(DIR_MIGRATIONS_REGISTRO, arquivo), path.join(dir019, arquivo));
    }
  }
  await migrar(banco, dir019);
  const inserirLegado = (estado) => banco.executar(
    `insert into google_oauth_estados (estado_hash, navegador_hash, expira_em)
       values ($1, 'navegador', statement_timestamp() + interval '10 minutes')`, [estado],
  );
  await inserirLegado('antes-da-020');
  const dir020 = path.join(temporario, '020', 'registro');
  await fs.cp(dir019, dir020, { recursive: true });
  await fs.copyFile(path.join(DIR_MIGRATIONS_REGISTRO, arquivo020), path.join(dir020, arquivo020));
  assert.deepEqual(await pendentes(banco, dir020), [arquivo020]);

  let copia;
  const resultado = await migrar(banco, dir020, {
    antesDeAplicar: async () => {
      copia = await banco.um("select estado_hash from google_oauth_estados where estado_hash = 'antes-da-020'");
      return 'estado sintético copiado na memória do teste';
    },
  });
  assert.equal(copia.estado_hash, 'antes-da-020');
  assert.deepEqual(resultado.aplicadas.map(({ nome }) => nome), [arquivo020]);
  assert.deepEqual(await pendentes(banco, dir020), []);
  // A SQL de início anterior se mantém válida depois da migração.
  await inserirLegado('apos-a-020');
  const estadoLegado = await banco.um(
    'select count(*)::int as n from google_oauth_estados where origem_hash is null',
  );
  assert.deepEqual(estadoLegado, { n: 2 });

  // Voltar ao pacote 019 é recusado pelo histórico; a ponte conhece a 020.
  await assert.rejects(() => pendentes(banco, dir019), /banco está à frente do código/);

  const arquivo021 = '021-cadastro-google.sql';
  assert.deepEqual(await pendentes(banco, DIR_MIGRATIONS_REGISTRO), [arquivo021]);
  const cadastro = await migrar(banco, DIR_MIGRATIONS_REGISTRO, {
    antesDeAplicar: async () => {
      copia = await banco.um("select estado_hash from google_oauth_estados where estado_hash = 'apos-a-020'");
      return 'estado sintético de 020 copiado na memória do teste';
    },
  });
  assert.equal(copia.estado_hash, 'apos-a-020');
  assert.deepEqual(cadastro.aplicadas.map(({ nome }) => nome), [arquivo021]);
  await inserirLegado('apos-a-021');
  assert.deepEqual(await banco.um(
    'select count(*)::int as n from google_oauth_estados where cadastro_plano is null',
  ), { n: 3 });
  assert.deepEqual(await banco.um(
    `select relrowsecurity, relforcerowsecurity from pg_class
      where relnamespace = current_schema()::regnamespace and relname = 'google_cadastros'`,
  ), { relrowsecurity: true, relforcerowsecurity: true });
  assert.deepEqual(await pendentes(banco, DIR_MIGRATIONS_REGISTRO), []);
});
