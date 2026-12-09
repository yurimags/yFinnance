import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { criarServidor, escutar, fecharTudo, prepararTenant } from '../src/app.mjs';
import { porEmail as assinantePorEmail } from '../src/core/assinantes.mjs';
import { fechar as fecharConexoes } from '../src/core/conexao.mjs';
import { HOSPEDADO, SEGREDO_MINIMO } from '../src/core/modo.mjs';
import { dropSchema } from '../src/core/esquemas.mjs';
import { criarResolvedor } from '../src/http/tenants.mjs';
import { assinar } from '../src/integracoes/stripe.mjs';
import { fecharBanco, prepararDeTeste, registroMigrado } from './ajuda.mjs';

const host = 'confirmacao.exemplo.test';
const origem = 'https://' + host;
const hostPago = 'pago.exemplo.test';
const email = 'titular@example.test';
const plano = 'price_confirmacao';
const emailApi = '/api/cadastro/email';
const checkoutApi = '/api/cadastro/checkout';
const minuto = 60_000;
const dia = 24 * 60 * minuto;
const webhookSecret = 'whsec_confirmacao_fixture';

test.after(fecharConexoes);

function stripeLocal() {
  const clientes = new Map();
  const sessoes = new Map();
  const chaves = new Map();
  const gravacoes = [];

  const buscar = async (url, opcoes) => {
    const alvo = new URL(url);
    assert.equal(alvo.origin, 'https://api.stripe.com');
    assert.equal(opcoes.headers.Authorization, 'Bearer rk_test_confirmacao_fixture');
    const caminho = alvo.pathname;
    if (opcoes.method === 'POST') {
      const corpo = new URLSearchParams(opcoes.body);
      const chave = opcoes.headers['Idempotency-Key'];
      assert.ok(chave);
      if (chaves.has(chave)) {
        const anterior = chaves.get(chave);
        assert.equal(anterior.corpo, opcoes.body);
        return Response.json(anterior.valor);
      }
      gravacoes.push(caminho);
      let valor;
      if (caminho === '/v1/customers') {
        valor = { id: 'cus_confirmacao' + (clientes.size + 1), email: corpo.get('email'), livemode: false };
        clientes.set(valor.id, valor);
      } else {
        assert.equal(caminho, '/v1/checkout/sessions');
        const cliente = clientes.get(corpo.get('customer'));
        assert.ok(cliente, 'a sessão deve usar o Customer vinculado ao e-mail confirmado');
        const id = 'cs_test_confirmacao' + (sessoes.size + 1);
        assert.equal(corpo.get('line_items[0][price]'), plano);
        assert.equal(corpo.get('payment_method_collection'), 'if_required');
        assert.equal(corpo.get('subscription_data[trial_period_days]'), '3');
        assert.equal(corpo.get('subscription_data[trial_settings][end_behavior][missing_payment_method]'), 'cancel');
        assert.equal(corpo.get('automatic_tax[enabled]'), 'false');
        valor = {
          id, customer: cliente.id, client_reference_id: corpo.get('client_reference_id'),
          url: 'https://checkout.stripe.com/c/pay/' + id, status: 'open', mode: 'subscription',
          livemode: false, success_url: corpo.get('success_url'),
          customer_details: { email: cliente.email },
          line_items: { has_more: false, data: [{ price: { id: plano }, quantity: 1 }] },
        };
        sessoes.set(id, { ...valor });
      }
      chaves.set(chave, { corpo: opcoes.body, valor });
      return Response.json(valor);
    }
    if (caminho.startsWith('/v1/checkout/sessions/')) return Response.json(sessoes.get(caminho.split('/').at(-1)));
    if (caminho === '/v1/subscriptions/sub_confirmacao') {
      const sessao = [...sessoes.values()].find(s => s.subscription?.id === 'sub_confirmacao');
      return Response.json({
        ...sessao.subscription, customer: sessao.customer, livemode: false, items: sessao.line_items,
      });
    }
    assert.fail('Chamada Stripe inesperada: ' + caminho);
  };
  return { buscar, clientes, gravacoes, sessoes };
}

async function laboratorio(t, { indisponivel = false } = {}) {
  const registro = await registroMigrado();
  const base = await prepararDeTeste();
  const preparados = new Map();
  const caixa = [];
  const stripe = stripeLocal();
  let agora = Date.now();
  let falhaEntrega = indisponivel ? new Error('falha sintética do provedor') : null;
  const resolvedor = criarResolvedor({
    registro, origemCadastro: origem,
    preparar: async ({ tenant }) => {
      const preparado = await prepararTenant(tenant, { criarSeFaltar: true, silencioso: true });
      preparados.set(tenant, preparado);
      return preparado;
    },
  });
  const { servidor, ctx } = criarServidor(base, {
    modo: HOSPEDADO, hosts: [host, hostPago], segredoProvisionamento: 'x'.repeat(SEGREDO_MINIMO),
    resolvedor, registro, buscarStripe: stripe.buscar,
    stripe: { priceId: plano, webhookSecret, livemode: false, diasDeTeste: 3, chaveSecreta: 'rk_test_confirmacao_fixture' },
    enviarEmailCadastro: async (mensagem) => {
      if (falhaEntrega) throw falhaEntrega;
      caixa.push(mensagem);
    },
    agoraEmailCadastro: () => new Date(agora),
  });
  const porta = await escutar(servidor, 0);
  ctx.porta = porta;
  t.after(async () => {
    await fecharTudo(servidor, base.db);
    await fecharBanco(base.db);
    for (const [tenant, preparado] of preparados) {
      await fecharBanco(preparado.db);
      await dropSchema(tenant);
    }
    await fecharBanco(registro);
  });

  function pedir(caminho, { corpo, cookie, assinatura, destino = host } = {}) {
    return new Promise((resolve, reject) => {
      const dados = corpo === undefined ? null : typeof corpo === 'string' ? corpo : JSON.stringify(corpo);
      const headers = { Host: destino, 'Accept-Language': 'pt-BR' };
      if (cookie) headers.Cookie = cookie;
      if (dados !== null) {
        headers['Content-Type'] = 'application/json';
        headers['Content-Length'] = Buffer.byteLength(dados);
        if (assinatura) headers['Stripe-Signature'] = assinatura;
        else headers.Origin = 'https://' + destino;
      }
      const req = http.request({ host: '127.0.0.1', port: porta, path: caminho, method: dados === null ? 'GET' : 'POST', headers }, (res) => {
        let texto = '';
        res.setEncoding('utf8');
        res.on('data', trecho => { texto += trecho; });
        res.on('error', reject);
        res.on('end', () => resolve({
          status: res.statusCode,
          corpo: res.headers['content-type']?.includes('application/json') ? JSON.parse(texto) : texto,
          cookies: res.headers['set-cookie'] ?? [],
        }));
      });
      req.on('error', reject);
      req.end(dados);
    });
  }

  function webhook(sessao, identificador) {
    const evento = JSON.stringify({ id: 'evt_confirmacao_' + identificador, type: 'checkout.session.completed',
      created: Math.floor(Date.now() / 1000), livemode: false, data: { object: sessao } });
    return pedir('/api/stripe/webhook', { corpo: evento, assinatura: assinar(Buffer.from(evento), webhookSecret) });
  }

  return {
    caixa, pedir, registro, stripe, webhook,
    enviar: (destino = email) => pedir(emailApi, { corpo: { email: destino, plano } }),
    confirmar: (token, cookie) => pedir(emailApi + '/confirmar', { corpo: { token }, cookie }),
    adotarDominioPago: () => {
      resolvedor.origemCadastro = 'https://' + hostPago;
      resolvedor.hostsCadastroAlternativos = [host];
    },
    avancar: ms => { agora += ms; },
    recuperarTransporte: () => { falhaEntrega = null; },
    recusarTransporte: () => {
      falhaEntrega = Object.assign(new Error('recusa sintética do provedor'), { entregaRecusada: true });
    },
  };
}

function linkDaMensagem(caixa) {
  const mensagem = caixa.at(-1);
  assert.ok(mensagem, 'o transporte local deve receber a mensagem');
  const link = new URL(mensagem.url);
  assert.equal(link.origin, origem);
  assert.equal(link.searchParams.get('cadastro'), '1');
  const token = new URLSearchParams(link.hash.slice(1)).get('confirmar-email');
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.equal(link.search.includes(token), false);
  return { link, token };
}

test('a confirmação em outro navegador libera Checkout, preserva a retomada e conclui o cadastro confirmado', async t => {
  const lab = await laboratorio(t);
  const pedidoCheckout = { corpo: { plano } };
  assert.equal((await lab.pedir(checkoutApi, pedidoCheckout)).status, 403);
  assert.deepEqual(lab.stripe.gravacoes, []);
  const envio = await lab.enviar(' Titular@Example.Test ');
  assert.equal(envio.status, 202, JSON.stringify(envio.corpo));
  assert.equal(lab.caixa[0].email, email);
  const { link, token } = linkDaMensagem(lab.caixa);

  assert.equal((await lab.pedir(link.pathname + link.search)).status, 200);
  assert.equal((await lab.pedir(emailApi)).corpo.confirmado, false);
  assert.deepEqual(lab.stripe.gravacoes, []);
  const confirmacoes = await Promise.all([lab.confirmar(token), lab.confirmar(token)]);
  const [confirmada] = confirmacoes.filter(r => r.status === 200);
  assert.equal(confirmacoes.filter(r => r.status === 200).length, 1, JSON.stringify(confirmacoes));
  assert.equal(confirmacoes.filter(r => r.status === 400).length, 1, JSON.stringify(confirmacoes));
  assert.equal(confirmada.corpo.plano, plano);
  assert.match(confirmada.cookies[0], /HttpOnly/i);
  assert.match(confirmada.cookies[0], /Secure/i);
  const cookie = confirmada.cookies[0].split(';')[0];
  assert.equal((await lab.pedir(emailApi, { cookie })).corpo.confirmado, true);
  assert.equal((await lab.pedir(checkoutApi, pedidoCheckout)).status, 403);

  const inicio = await lab.pedir(checkoutApi, { corpo: { plano: 'price_fornecido_depois_da_confirmacao' }, cookie });
  assert.equal(inicio.status, 201, JSON.stringify(inicio.corpo));
  const retomada = await lab.pedir(checkoutApi, { ...pedidoCheckout, cookie });
  assert.equal(retomada.corpo.url, inicio.corpo.url);
  assert.deepEqual(lab.stripe.gravacoes, ['/v1/customers', '/v1/checkout/sessions']);
  assert.equal([...lab.stripe.clientes.values()][0].email, email);

  lab.avancar(minuto + 1);
  assert.equal((await lab.enviar()).status, 202);
  assert.equal((await lab.pedir(emailApi, { cookie })).corpo.confirmado, true);
  const confirmadaEmOutroNavegador = await lab.confirmar(linkDaMensagem(lab.caixa).token);
  assert.equal(confirmadaEmOutroNavegador.status, 200);
  const cookieNovo = confirmadaEmOutroNavegador.cookies[0].split(';')[0];
  assert.equal((await lab.pedir(emailApi, { cookie })).corpo.confirmado, false);
  assert.equal((await lab.pedir(checkoutApi, { ...pedidoCheckout, cookie: cookieNovo })).corpo.url, inicio.corpo.url);

  const [sessao] = lab.stripe.sessoes.values();
  Object.assign(sessao, { status: 'complete', payment_status: 'no_payment_required',
    subscription: { id: 'sub_confirmacao', status: 'trialing' } });
  const retorno = await lab.pedir(checkoutApi, { ...pedidoCheckout, cookie: cookieNovo });
  assert.equal(retorno.corpo.destino, '/?checkout=' + sessao.id);
  assert.deepEqual(lab.stripe.gravacoes, ['/v1/customers', '/v1/checkout/sessions']);
  const senha = 'uma senha sintética longa';
  const concluir = { corpo: { checkout: sessao.id, nome: 'Pessoa de teste', senha },
    cookie: cookieNovo };

  sessao.customer_details = { email: 'outro@example.test' };
  assert.equal((await lab.webhook(sessao, 'email_divergente')).status, 200);
  assert.equal(await assinantePorEmail(lab.registro, 'outro@example.test'), null);
  assert.equal((await lab.pedir('/api/cadastro/concluir', concluir)).status, 403);

  sessao.customer_details = { email };
  assert.equal((await lab.webhook(sessao, 'email_confirmado')).status, 200);
  const concluido = await lab.pedir('/api/cadastro/concluir', concluir);
  assert.equal(concluido.status, 201, JSON.stringify(concluido.corpo));
  assert.match(concluido.corpo.destino, /^\/\?conta=/);
  const login = await lab.pedir('/api/cadastro/entrar', { corpo: { email, senha } });
  assert.equal(login.status, 200, JSON.stringify(login.corpo));
  assert.equal(login.corpo.destino, concluido.corpo.destino);
});

test('a troca canônica preserva o link e o Checkout antigo e emite links novos no domínio pago', async t => {
  const lab = await laboratorio(t);
  assert.equal((await lab.enviar()).status, 202);
  const antigo = linkDaMensagem(lab.caixa);
  lab.adotarDominioPago();

  const confirmado = await lab.confirmar(antigo.token);
  assert.equal(confirmado.status, 200);
  assert.doesNotMatch(confirmado.cookies[0], /domain=/i);
  const cookie = confirmado.cookies[0].split(';')[0];
  assert.equal((await lab.pedir(emailApi, { cookie })).corpo.confirmado, true);
  assert.equal((await lab.pedir(checkoutApi, { corpo: {}, destino: hostPago })).status, 403);
  assert.equal((await lab.pedir(checkoutApi, { corpo: {}, cookie })).status, 201);
  const [sessao] = lab.stripe.sessoes.values();
  assert.equal(sessao.success_url, origem + '/?checkout={CHECKOUT_SESSION_ID}');
  Object.assign(sessao, { status: 'complete', payment_status: 'no_payment_required',
    subscription: { id: 'sub_confirmacao', status: 'trialing' } });

  const retornoValido = sessao.success_url;
  sessao.success_url = retornoValido.replace(host, 'terceiro.exemplo.test');
  assert.equal((await lab.webhook(sessao, 'dominio_terceiro')).status, 200);
  assert.equal(await assinantePorEmail(lab.registro, email), null);
  sessao.success_url = retornoValido;
  assert.equal((await lab.webhook(sessao, 'dominio_anterior')).status, 200);
  assert.ok(await assinantePorEmail(lab.registro, email));
  assert.equal((await lab.pedir('/api/cadastro/concluir', {
    corpo: { checkout: sessao.id, nome: 'Pessoa', senha: 'uma senha sintética longa' }, cookie,
  })).status, 201);

  const corpo = { email: 'nova-pessoa@example.test', plano };
  assert.equal((await lab.pedir(emailApi, { corpo })).status, 404);
  assert.equal((await lab.pedir(emailApi, { corpo, destino: hostPago })).status, 202);
  const novo = new URL(lab.caixa.at(-1).url);
  assert.equal(novo.origin, 'https://' + hostPago);
  const novoToken = new URLSearchParams(novo.hash.slice(1)).get('confirmar-email');
  const novaConfirmacao = await lab.pedir(emailApi + '/confirmar', { corpo: { token: novoToken }, destino: hostPago });
  assert.equal(novaConfirmacao.status, 200);
  const cookieNovo = novaConfirmacao.cookies[0].split(';')[0];
  assert.equal((await lab.pedir(checkoutApi, { corpo: {}, cookie: cookieNovo, destino: hostPago })).status, 201);
  assert.equal([...lab.stripe.sessoes.values()].at(-1).success_url,
    'https://' + hostPago + '/?checkout={CHECKOUT_SESSION_ID}');
});

test('expiração, rotação do link e limite de reenvio persistem mesmo sem cookies', async t => {
  const lab = await laboratorio(t);
  assert.equal((await lab.enviar()).status, 202);
  const primeiro = linkDaMensagem(lab.caixa).token;
  assert.equal((await lab.enviar()).status, 429);
  assert.equal(lab.caixa.length, 1);

  lab.avancar(30 * minuto + 1);
  assert.equal((await lab.confirmar(primeiro)).status, 400);
  const simultaneos = await Promise.all([lab.enviar(), lab.enviar()]);
  assert.deepEqual(simultaneos.map(r => r.status).sort(), [202, 429]);
  const segundo = linkDaMensagem(lab.caixa).token;
  lab.avancar(minuto + 1);
  assert.equal((await lab.enviar()).status, 202);
  assert.equal((await lab.confirmar(segundo)).status, 400, 'o reenvio revoga o link anterior ainda válido');

  for (let envio = 4; envio <= 5; envio += 1) {
    lab.avancar(minuto + 1);
    assert.equal((await lab.enviar()).status, 202);
  }
  lab.avancar(minuto + 1);
  assert.equal((await lab.enviar()).status, 429);
  assert.equal(lab.caixa.length, 5);
  const ultimo = linkDaMensagem(lab.caixa).token;
  assert.equal((await lab.confirmar(ultimo)).status, 200);
  assert.equal((await lab.confirmar(ultimo)).status, 400);

  lab.avancar(dia + 1);
  assert.equal((await lab.enviar()).status, 202);
  assert.equal(lab.caixa.length, 6);
});

test('falha do transporte permite novo envio após o intervalo e mantém o Checkout bloqueado', async t => {
  const lab = await laboratorio(t, { indisponivel: true });
  const falhou = await lab.enviar();
  assert.equal(falhou.status, 503, JSON.stringify(falhou.corpo));
  assert.equal(JSON.stringify(falhou.corpo).includes('falha sintética'), false);
  assert.equal(lab.caixa.length, 0);
  assert.equal((await lab.pedir(checkoutApi, { corpo: { plano } })).status, 403);
  lab.recuperarTransporte();
  assert.equal((await lab.enviar()).status, 429);
  lab.avancar(minuto + 1);
  assert.equal((await lab.enviar()).status, 202);
  const entregue = linkDaMensagem(lab.caixa).token;
  lab.avancar(minuto + 1);
  lab.recusarTransporte();
  assert.equal((await lab.enviar()).status, 503);
  assert.equal(lab.caixa.length, 1);
  assert.equal((await lab.enviar()).status, 429);
  assert.equal((await lab.confirmar(entregue)).status, 200, 'a recusa do reenvio preserva o link já entregue');
});
