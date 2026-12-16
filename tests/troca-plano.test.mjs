import test from 'node:test';
import assert from 'node:assert/strict';
import { abrirTroca, opcoesDeTroca } from '../src/http/troca-plano.mjs';
import { configHospedado, SEGREDO_MINIMO } from '../src/core/modo.mjs';

const dono = { ativo: 1, email: 'titular@example.test', idioma: 'en-US', usuario_id: 7 };
const conta = { email: dono.email, stripe_customer_id: 'cus_dono', stripe_subscription_id: 'sub_dono' };
const basico = ['price_b1', 'price_b3', 'price_b6', 'price_ba'];
const plus = ['price_p1', 'price_p3', 'price_p6', 'price_pa'];
const portal = ['bpc_a', 'bpc_b', 'bpc_c', 'bpc_d', 'bpc_e', 'bpc_f', 'bpc_g', 'bpc_h'];
const retornoUrl = 'https://yfinnance-hml.ytech.app.br/?conta=terceiro#/minha-assinatura';

function fixture({ pessoa = dono, assinatura = {}, configuracaoPortal = {}, respostaPortal = {} } = {}) {
  const chamadas = [];
  const base = {
    id: conta.stripe_subscription_id, customer: conta.stripe_customer_id, livemode: false,
    status: 'trialing', collection_method: 'charge_automatically', currency: 'brl',
    items: { has_more: false, data: [{ id: 'si_dono', quantity: 1, price: { id: basico[0], currency: 'brl' } }] },
    ...assinatura,
  };
  const stripe = { chaveSecreta: 'rk_test_fixture', livemode: false, precosBasico: basico, precosPlus: plus,
    portaisTroca: { brl: portal } };
  const ctx = {
    tenant: 'terceiro', assinante: conta, stripe,
    registro: { um: async () => conta }, db: { um: async () => pessoa },
    buscarStripe: async (alvo, opcoes) => {
      const url = new URL(alvo);
      const path = url.pathname;
      chamadas.push({ path, metodo: opcoes.method, corpo: new URLSearchParams(opcoes.body) });
      assert.equal(opcoes.headers.Authorization, 'Bearer rk_test_fixture');
      if (path === '/v1/subscriptions/sub_dono') return Response.json(base);
      if (path === '/v1/prices/price_p3') return Response.json({ id: plus[1], type: 'recurring', active: true, livemode: false,
        currency: 'brl', unit_amount: 4490, product: { id: 'prod_assinatura', active: true, name: 'yFinnance' },
        recurring: { interval: 'month', interval_count: 3, usage_type: 'licensed' } });
      if (path === '/v1/billing_portal/configurations/bpc_f') {
        assert.equal(url.searchParams.get('expand[]'), 'features.subscription_update.products');
        assert.equal(opcoes.headers['Stripe-Version'], '2026-11-18.endive');
        return Response.json({ id: portal[5], livemode: false, active: true,
          features: { subscription_update: { enabled: true, default_allowed_updates: ['price'],
            trial_update_behavior: 'continue_trial', proration_behavior: 'create_prorations',
            products: [{ product: 'prod_assinatura', prices: [plus[1]], adjustable_quantity: { enabled: true } }],
            ...configuracaoPortal } } });
      }
      assert.equal(path, '/v1/billing_portal/sessions');
      assert.equal(opcoes.headers['Stripe-Version'], '2026-11-18.endive');
      return Response.json({ url: 'https://billing.stripe.com/p/session/fixture', livemode: false,
        customer: conta.stripe_customer_id, configuration: portal[5], return_url: retornoUrl, ...respostaPortal });
    },
  };
  const args = { ctx, usuario: { sub: 7 }, req: { headers: {} }, corpo: { plano: plus[1] } };
  return { ctx, base, stripe, chamadas, args };
}

test('a oferta de troca exclui o preço atual e só usa o catálogo da moeda da assinatura', () => {
  const { base, stripe } = fixture();
  assert.deepEqual(opcoesDeTroca(conta, dono, base, stripe), {
    preco_atual: basico[0], precos: [...basico.slice(1), ...plus],
  });
  assert.equal(opcoesDeTroca(conta, dono, { ...base, currency: 'usd' }, stripe), null);
  assert.equal(opcoesDeTroca(conta, dono, { ...base, schedule: 'sub_sched_compat' }, stripe), null);
  assert.equal(opcoesDeTroca(conta, dono, { ...base, status: 'past_due' }, stripe), null);
});

test('o titular confirma outro preço no Stripe com a mesma assinatura e retorno fixado pelo app', async () => {
  const { args, chamadas } = fixture();
  const r = await abrirTroca(args, retornoUrl);
  assert.deepEqual(r, { url: 'https://billing.stripe.com/p/session/fixture' });
  assert.deepEqual(chamadas.map(({ path, metodo }) => [metodo, path]), [
    ['GET', '/v1/subscriptions/sub_dono'], ['GET', '/v1/prices/price_p3'],
    ['GET', '/v1/billing_portal/configurations/bpc_f'], ['POST', '/v1/billing_portal/sessions'],
  ]);
  const corpo = chamadas.at(-1).corpo;
  assert.deepEqual(Object.fromEntries(corpo), {
    customer: 'cus_dono', configuration: 'bpc_f', return_url: retornoUrl, locale: 'en',
    'flow_data[type]': 'subscription_update_confirm',
    'flow_data[subscription_update_confirm][subscription]': 'sub_dono',
    'flow_data[subscription_update_confirm][items][0][id]': 'si_dono',
    'flow_data[subscription_update_confirm][items][0][price]': plus[1],
    'flow_data[subscription_update_confirm][items][0][quantity]': '1',
    'flow_data[after_completion][type]': 'redirect',
    'flow_data[after_completion][redirect][return_url]': retornoUrl,
  });
});

test('outra pessoa, preço de fora da moeda e configuração que encerra trial são recusados', async () => {
  const outro = fixture({ pessoa: { ...dono, email: 'outro@example.test' } });
  await assert.rejects(abrirTroca(outro.args, retornoUrl), { status: 403 });
  assert.equal(outro.chamadas.length, 0);

  const fora = fixture();
  fora.args.corpo.plano = 'price_usd';
  await assert.rejects(abrirTroca(fora.args, retornoUrl), { status: 400 });
  assert.ok(fora.chamadas.every(c => c.metodo === 'GET'));

  const trial = fixture({ configuracaoPortal: { trial_update_behavior: 'end_trial' } });
  await assert.rejects(abrirTroca(trial.args, retornoUrl), { status: 503 });
  assert.ok(trial.chamadas.every(c => c.metodo === 'GET'));

  const quantidade = fixture({ configuracaoPortal: { default_allowed_updates: ['price', 'quantity'] } });
  await assert.rejects(abrirTroca(quantidade.args, retornoUrl), { status: 503 });
  assert.ok(quantidade.chamadas.every(c => c.metodo === 'GET'));
});

test('no runtime hospedado, o transporte HTTP padrão atende Stripe sem injeção de teste', async t => {
  const { args, ctx, chamadas } = fixture();
  t.mock.method(globalThis, 'fetch', ctx.buscarStripe);
  ctx.buscarStripe = null;
  await abrirTroca(args, retornoUrl);
  assert.equal(chamadas.at(-1).path, '/v1/billing_portal/sessions');
});

test('assinatura fora do vínculo e URL de retorno do provedor inválida não resultam em sessão utilizável', async () => {
  const outro = fixture({ assinatura: { customer: 'cus_alheio' } });
  await assert.rejects(abrirTroca(outro.args, retornoUrl), { status: 502 });
  assert.ok(outro.chamadas.every(c => c.metodo === 'GET'));

  const falsa = fixture({ respostaPortal: { url: 'https://billing.stripe.com.example.test/p/session/falso' } });
  await assert.rejects(abrirTroca(falsa.args, retornoUrl), { status: 502 });
});

test('os portais de troca exigem oito posições na ordem do catálogo da moeda', () => {
  const env = {
    YF_HOSTS: 'cadastro.example.test', YF_URL_CADASTRO: 'https://cadastro.example.test',
    DATABASE_URL: 'postgresql://localhost/teste',
    YF_SEGREDO_PROVISIONAMENTO: 's'.repeat(SEGREDO_MINIMO),
    STRIPE_WEBHOOK_SECRET: 'whsec_' + 'x'.repeat(32), STRIPE_SECRET_KEY: 'sk_test_fixture',
    STRIPE_PRICE_ID: 'price_legado', STRIPE_BASICO_PRECOS: basico.join(','), STRIPE_PLUS_PRECOS: plus.join(','),
  };
  assert.equal(configHospedado(env).stripe.portaisTroca, undefined);
  const repetidos = [portal[0], portal[1], portal[2], portal[0], ...portal.slice(4)];
  const brl = configHospedado({ ...env, STRIPE_TROCA_PLANOS_BRL_PORTAIS: repetidos.join(', ') });
  assert.deepEqual(brl.stripe.portaisTroca, { brl: repetidos });
  for (const invalido of [portal.slice(0, -1).join(','), [...portal.slice(0, -1), 'price_errado'].join(',')]) {
    assert.throws(() => configHospedado({ ...env, STRIPE_TROCA_PLANOS_BRL_PORTAIS: invalido }), /STRIPE_TROCA_PLANOS_BRL_PORTAIS/);
  }
  assert.throws(() => configHospedado({ ...env, STRIPE_TROCA_PLANOS_USD_PORTAIS: portal.join(',') }), /STRIPE_TROCA_PLANOS_USD_PORTAIS/);

  const usd = configHospedado({ ...env, STRIPE_TROCA_PLANOS_USD_PORTAIS: portal.join(','),
    STRIPE_BASICO_USD_PRECOS: basico.map(id => id + 'u').join(','),
    STRIPE_PLUS_USD_PRECOS: plus.map(id => id + 'u').join(','), STRIPE_USD_PORTAL_CONFIGURATION: 'bpc_usd' });
  assert.deepEqual(usd.stripe.portaisTroca, { usd: portal });
});

test('respostas de outro cliente, ambiente ou retorno são recusadas', async () => {
  for (const respostaPortal of [{ customer: 'cus_outro' }, { livemode: true },
    { return_url: 'https://example.test/' }, { configuration: 'bpc_outro' }]) {
    const { args } = fixture({ respostaPortal });
    await assert.rejects(abrirTroca(args, retornoUrl), { status: 502 });
  }
});
