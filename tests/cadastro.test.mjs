import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { criarServidor, escutar, fecharTudo, prepararTenant } from '../src/app.mjs';
import { dropSchema } from '../src/core/esquemas.mjs';
import { HOSPEDADO, SEGREDO_MINIMO } from '../src/core/modo.mjs';
import { criar as criarAssinante, porEmail as assinantePorEmail } from '../src/core/assinantes.mjs';
import { novoIdDeTenant } from '../src/core/tenant.mjs';
import { registrar_ } from '../src/dominio/auth.mjs';
import { criarResolvedor } from '../src/http/tenants.mjs';
import { oferta } from '../src/http/cadastro.mjs';
import { assinar } from '../src/integracoes/stripe.mjs';
import { fecharBanco, prepararDeTeste, registroMigrado } from './ajuda.mjs';
import { recuperarCadastroDoStripe } from '../src/cobranca.mjs';

test('um Checkout legítimo pode recuperar cadastro atrasado sem duplicar ou trocar titular', async (t) => {
  const registro = await registroMigrado();
  t.after(() => fecharBanco(registro));
  const sessao = { customer: 'cus_checkout', subscription: { id: 'sub_checkout' },
    customer_details: { email: 'recuperacao@example.test' } };
  const plano = { priceId: 'price_live', precosPlus: ['price_plus'], livemode: true, chaveSecreta: 'rk_live_fixture' };
  const assinatura = { id: 'sub_checkout', customer: 'cus_checkout', livemode: true, status: 'trialing',
    items: { has_more: false, data: [{ price: { id: 'price_plus' }, quantity: 1 }] } };
  const buscar = async () => Response.json(assinatura);
  assert.equal(await recuperarCadastroDoStripe(registro, sessao, plano, {
    buscar: async () => Response.json({ ...assinatura, customer: 'cus_outro' }),
  }), null);
  const [a, b] = await Promise.all([recuperarCadastroDoStripe(registro, sessao, plano, { buscar }),
    recuperarCadastroDoStripe(registro, sessao, plano, { buscar })]);
  assert.equal(a.tenant, b.tenant);
  assert.equal(a.estado, 'ativa');
  assert.equal(a.plano, 'plus');
  assert.equal(a.stripe_subscription_id, assinatura.id);
  assert.equal(await recuperarCadastroDoStripe(registro, { ...sessao, customer: 'cus_outro' }, plano, { buscar }), null);
});

test('o cadastro pode usar o plano live sem retirar as credenciais sandbox das contas antigas', async () => {
  const host = 'yf-cadastro.exemplo.com';
  const sandbox = { priceId: 'price_teste', chaveSecreta: 'rk_test_sintetica', livemode: false, diasDeTeste: 3 };
  const live = { priceId: 'price_real', chaveSecreta: 'rk_live_sintetica', livemode: true,
    diasDeTeste: 3, cadastroLive: true, sandbox };
  const ctx = {
    stripe: sandbox, registro: {}, resolvedor: { origemCadastro: 'https://' + host },
    buscarStripe: async (url, { headers }) => {
      const plano = ctx.stripe;
      assert.equal(new URL(url).pathname, '/v1/prices/' + plano.priceId);
      assert.equal(headers.Authorization, 'Bearer ' + plano.chaveSecreta);
      return Response.json({
        id: plano.priceId, active: true, livemode: plano.livemode, unit_amount: 990, currency: 'brl',
        recurring: { interval: 'month', interval_count: 1 }, product: { name: 'Essencial', active: true },
      });
    },
  };
  const req = { headers: { host } };
  assert.equal((await oferta({ ctx, req })).teste, true);
  ctx.stripe = live;
  assert.equal((await oferta({ ctx, req })).teste, false);
});

test('CADASTRO: oferta, Checkout de teste, webhook, criação de usuário e renovação da sessão', async () => {
  const host = 'yf-cadastro.exemplo.com';
  const origemCadastro = 'https://' + host;
  const priceId = 'price_essencial';
  const webhookSecret = 'whsec_cadastro_ficticio';
  const checkout = {
    id: 'cs_test_cadastro123', url: 'https://checkout.stripe.com/c/pay/cs_test_cadastro123',
    success_url: origemCadastro + '/?checkout={CHECKOUT_SESSION_ID}',
    mode: 'subscription', status: 'complete', livemode: false, payment_status: 'no_payment_required',
    customer: 'cus_cadastro', subscription: { id: 'sub_cadastro', status: 'trialing' },
    customer_details: { email: 'cadastro@exemplo.com' },
    line_items: { has_more: false, data: [{ price: { id: priceId }, quantity: 1 }] },
  };
  const registro = await registroMigrado();
  const base = await prepararDeTeste();
  const schemas = [];
  const assinanteLegado = novoIdDeTenant();
  const emailLegado = 'outro-dono@exemplo.com';
  const senhaLegada = 'senha anterior de teste';
  const resolvedor = criarResolvedor({
    registro, origemCadastro, assinanteLegado,
    preparar: async ({ tenant }) => {
      const preparado = await prepararTenant(tenant, { criarSeFaltar: true, silencioso: true });
      schemas.push({ tenant, preparado });
      return preparado;
    },
  });
  const stripe = {
    priceId, webhookSecret, livemode: false, diasDeTeste: 3,
    chaveSecreta: 'rk_test_chave_ficticia', impostoAutomatico: false,
  };
  let iniciouCheckout = 0;
  let assinaturaDisponivel = false;
  const buscarStripe = async (url, opcoes) => {
    assert.equal(opcoes.headers.Authorization, 'Bearer rk_test_chave_ficticia');
    if (url.includes('/v1/subscriptions/')) {
      return Response.json({ ...checkout.subscription, livemode: false, customer: checkout.customer,
        status: assinaturaDisponivel ? checkout.subscription.status : 'incomplete',
        items: { has_more: false, data: [{ price: { id: priceId }, quantity: 1 }] } });
    }
    if (url.includes('/v1/prices/')) {
      return Response.json({
        id: priceId, active: true, livemode: false, unit_amount: 990, currency: 'brl',
        recurring: { interval: 'month', interval_count: 1 }, product: { name: 'Essencial', active: true },
      });
    }
    if (opcoes.method === 'POST') {
      const corpo = new URLSearchParams(opcoes.body);
      assert.equal(corpo.get('line_items[0][price]'), priceId);
      assert.equal(corpo.get('payment_method_collection'), 'if_required');
      assert.equal(corpo.get('subscription_data[trial_period_days]'), '3');
      assert.equal(corpo.get('subscription_data[trial_settings][end_behavior][missing_payment_method]'), 'cancel');
      assert.equal(corpo.get('automatic_tax[enabled]'), 'false');
      assert.equal(corpo.get('success_url'), checkout.success_url);
      checkout.client_reference_id = corpo.get('client_reference_id');
      iniciouCheckout++;
      return Response.json({ ...checkout, status: 'open' });
    }
    return Response.json(checkout);
  };
  const { servidor, ctx } = criarServidor(base, {
    modo: HOSPEDADO, hosts: [host], segredoProvisionamento: 'x'.repeat(SEGREDO_MINIMO),
    registro, resolvedor, buscarStripe, stripe,
  });
  const porta = await escutar(servidor, 0);
  ctx.porta = porta;

  function pedir(caminho, { corpo, headers = {} } = {}) {
    return new Promise((resolve, reject) => {
      const metodo = corpo === undefined ? 'GET' : 'POST';
      const dados = corpo === undefined ? '' : typeof corpo === 'string' ? corpo : JSON.stringify(corpo);
      const cabecalhos = { Host: host, ...headers };
      if (metodo === 'POST') {
        cabecalhos['Content-Type'] = 'application/json';
        cabecalhos['Content-Length'] = Buffer.byteLength(dados);
        if (!cabecalhos['Stripe-Signature']) cabecalhos.Origin = origemCadastro;
      }
      const req = http.request({ host: '127.0.0.1', port: porta, path: caminho, method: metodo, headers: cabecalhos }, (res) => {
        let texto = '';
        res.setEncoding('utf8');
        res.on('data', (trecho) => { texto += trecho; });
        res.on('end', () => resolve({ status: res.statusCode, corpo: texto, json: JSON.parse(texto), cookies: res.headers['set-cookie'] }));
      });
      req.on('error', reject);
      req.end(dados);
    });
  }

  try {
    await criarAssinante(registro, { tenant: assinanteLegado, email: 'titular-legado@exemplo.com', estado: 'ativa' });
    const legado = await resolvedor.resolver(host, assinanteLegado);
    await registrar_(legado.preparado.db, { email: emailLegado, senha: senhaLegada });
    const loginLegado = await pedir('/api/cadastro/entrar', { corpo: { email: emailLegado, senha: senhaLegada } });
    assert.equal(loginLegado.status, 200, loginLegado.corpo);
    assert.equal(loginLegado.json.destino, '/?conta=' + assinanteLegado);

    const oferta = await pedir('/api/cadastro/oferta');
    assert.equal(oferta.status, 200, oferta.corpo);
    assert.equal(oferta.json.plano.centavos, 990);
    assert.equal(oferta.json.dias_de_teste, 3);
    const inicio = await pedir('/api/cadastro/checkout', { corpo: { plano: priceId } });
    assert.equal(inicio.status, 201, inicio.corpo);
    assert.equal(iniciouCheckout, 1);
    assert.equal(inicio.json.url, checkout.url);
    assert.match(inicio.cookies[0], /HttpOnly; Secure/);

    const cadastro = { checkout: checkout.id, nome: 'Titular de teste', senha: 'uma senha segura 1234' };
    const cookieCadastro = inicio.cookies[0].split(';')[0];
    const pendente = await pedir('/api/cadastro/concluir', { corpo: cadastro, headers: { Cookie: cookieCadastro } });
    assert.equal(pendente.status, 409, pendente.corpo);

    const eventoDoCheckout = (id) => JSON.stringify({
      id, type: 'checkout.session.completed', livemode: false,
      created: Math.floor(Date.now() / 1000), data: { object: checkout },
    });
    const entregarWebhook = (evento) => pedir('/api/stripe/webhook', {
      corpo: evento, headers: { 'Stripe-Signature': assinar(Buffer.from(evento), webhookSecret) },
    });

    const retornoLocal = checkout.success_url;
    checkout.success_url = 'https://outro-yfinnance.exemplo.com/?checkout={CHECKOUT_SESSION_ID}';
    const hookExterno = await entregarWebhook(eventoDoCheckout('evt_checkout_outro_ambiente'));
    assert.equal(hookExterno.status, 200, hookExterno.corpo);
    const concluirExterno = await pedir('/api/cadastro/concluir', { corpo: cadastro, headers: { Cookie: cookieCadastro } });
    assert.equal(concluirExterno.status, 403, concluirExterno.corpo);
    checkout.success_url = retornoLocal;
    const antesDoHook = await pedir('/api/cadastro/concluir', { corpo: cadastro, headers: { Cookie: cookieCadastro } });
    assert.equal(antesDoHook.status, 409, antesDoHook.corpo);

    assinaturaDisponivel = true;
    const emailNovo = checkout.customer_details.email;
    checkout.customer_details.email = emailLegado;
    const hookLegado = await entregarWebhook(eventoDoCheckout('evt_checkout_email_legado'));
    assert.equal(hookLegado.status, 200, hookLegado.corpo);
    assert.equal(await assinantePorEmail(registro, emailLegado), null);
    const tentarDuplicarLegado = await pedir('/api/cadastro/concluir', { corpo: cadastro, headers: { Cookie: cookieCadastro } });
    assert.equal(tentarDuplicarLegado.status, 409, tentarDuplicarLegado.corpo);
    assert.match(tentarDuplicarLegado.json.erro, /Este e-mail já tem uma conta/);
    checkout.customer_details.email = emailNovo;

    const hook = await entregarWebhook(eventoDoCheckout('evt_checkout_cadastro'));
    assert.equal(hook.status, 200, hook.corpo);
    assert.equal(hook.json.recebido, true);

    const concluido = await pedir('/api/cadastro/concluir', { corpo: cadastro, headers: { Cookie: cookieCadastro } });
    assert.equal(concluido.status, 201, concluido.corpo);
    const live = { priceId: 'price_live', chaveSecreta: 'rk_live_ficticia', webhookSecret: 'whsec_live_ficticio',
      livemode: true, cadastroLive: true, sandbox: stripe };
    ctx.stripe = live;
    try {
      const reentrega = await pedir('/api/cadastro/concluir', { corpo: cadastro, headers: { Cookie: cookieCadastro } });
      assert.equal(reentrega.status, 201, reentrega.corpo);
      assert.equal(reentrega.json.destino, concluido.json.destino);

      const email = 'fixture-modo-live@example.test';
      const sessaoLive = { ...checkout, id: 'cs_live_fixture', livemode: true,
        customer: 'cus_fixture_live', subscription: { id: 'sub_fixture_live', status: 'trialing' },
        customer_details: { email }, line_items: { has_more: false, data: [{ price: { id: live.priceId }, quantity: 1 }] } };
      ctx.buscarStripe = async (url, { headers }) => {
        assert.equal(headers.Authorization, 'Bearer ' + live.chaveSecreta);
        if (new URL(url).pathname.startsWith('/v1/checkout/sessions/')) return Response.json(sessaoLive);
        return Response.json({ ...sessaoLive.subscription, customer: sessaoLive.customer, livemode: true,
          items: sessaoLive.line_items });
      };
      for (const cadastroLive of [false, true]) {
        ctx.stripe = { ...live, cadastroLive };
        const evento = JSON.stringify({ id: 'evt_fixture_live_' + Number(cadastroLive),
          type: 'checkout.session.completed', livemode: true, created: Math.floor(Date.now() / 1000),
          data: { object: sessaoLive } });
        const r = await pedir('/api/stripe/webhook', {
          corpo: evento, headers: { 'Stripe-Signature': assinar(Buffer.from(evento), live.webhookSecret) },
        });
        assert.equal(r.status, 200, r.corpo);
        assert.equal(Boolean(await assinantePorEmail(registro, email)), cadastroLive);
      }
    } finally {
      ctx.stripe = stripe;
      ctx.buscarStripe = buscarStripe;
    }
    const senhaDiferente = await pedir('/api/cadastro/concluir', {
      corpo: { ...cadastro, senha: 'outra senha segura 4567' }, headers: { Cookie: cookieCadastro },
    });
    assert.equal(senhaDiferente.status, 401, senhaDiferente.corpo);
    const tenant = new URL(concluido.json.destino, origemCadastro).searchParams.get('conta');
    const auth = '/api/t/' + tenant + '/auth';
    assert.ok(concluido.cookies[0].includes('Path=' + auth));
    const renovado = await pedir(auth + '/refresh', {
      corpo: {}, headers: { Cookie: concluido.cookies[0].split(';')[0] },
    });
    assert.equal(renovado.status, 200, renovado.corpo);
    assert.ok(renovado.json.access);
    const contas = await pedir('/api/t/' + tenant + '/contas', { headers: { Authorization: 'Bearer ' + renovado.json.access } });
    assert.equal(contas.status, 200, contas.corpo);
    const clienteOriginal = checkout.customer;
    checkout.customer = 'cus_cadastro_duplicado';
    try {
      const duplicado = await pedir('/api/cadastro/concluir', { corpo: cadastro, headers: { Cookie: cookieCadastro } });
      assert.equal(duplicado.status, 409, duplicado.corpo);
      assert.match(duplicado.json.erro, /Este e-mail já tem uma conta/);
    } finally {
      checkout.customer = clienteOriginal;
    }

    const retornou = await pedir('/api/cadastro/entrar', { corpo: { email: checkout.customer_details.email, senha: cadastro.senha } });
    assert.equal(retornou.status, 200, retornou.corpo);
    assert.equal(retornou.json.destino, concluido.json.destino);

    const logins = await registro.todos(`
      select a.tenant, count(*)::int as total
        from uso_logins join assinantes a using (assinante_id)
       group by a.tenant
    `);
    assert.deepEqual(new Map(logins.map((a) => [a.tenant, a.total])), new Map([
      [assinanteLegado, 1], [tenant, 3],
    ]));
  } finally {
    await fecharTudo(servidor, base.db);
    for (const { tenant, preparado } of schemas) {
      await fecharBanco(preparado.db);
      await dropSchema(tenant);
    }
    await fecharBanco(registro);
  }
});
