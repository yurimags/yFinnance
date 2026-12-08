import assert from 'node:assert/strict';
import test from 'node:test';
import { abrirCheckout, concluir, entrar, oferta } from '../src/http/cadastro.mjs';

const host = 'cadastro.exemplo.test';
const req = { headers: { host, cookie: 'yf_cadastro=' + 'a'.repeat(64) } };
const sandbox = { priceId: 'price_teste', chaveSecreta: 'rk_test_fixture', livemode: false, diasDeTeste: 3 };
const live = { priceId: 'price_live', chaveSecreta: 'rk_live_fixture', livemode: true, diasDeTeste: 3 };

function contexto(stripe, buscarStripe) {
  return { stripe, buscarStripe, registro: {}, resolvedor: { origemCadastro: 'https://' + host } };
}

test('o cadastro público rejeita modo incompatível antes de consultar o Stripe', async () => {
  for (const modo of [live, { ...live, sandbox }, { ...sandbox, cadastroLive: true }]) {
    let consultas = 0;
    const ctx = contexto(modo, async () => {
      consultas++;
      return Response.json({});
    });
    await assert.rejects(oferta({ ctx, req }), { status: 503 });
    await assert.rejects(abrirCheckout({ ctx, req, corpo: { plano: modo.priceId } }), { status: 503 });
    await assert.rejects(entrar({ ctx, req, corpo: {} }), { status: 401 });
    assert.equal(consultas, 0);
  }
});

test('o retorno live para uma conta em homologação é recusado antes de consultar o Stripe', async () => {
  let consultas = 0;
  const ctx = contexto(sandbox, async () => {
    consultas++;
    return Response.json({});
  });
  await assert.rejects(concluir({ ctx, req, corpo: { checkout: 'cs_live_fixture', senha: 'senha de teste forte' } }),
    { status: 403 });
  assert.equal(consultas, 0);
});

test('oferta e novo Checkout usam a chave principal no modo autorizado', async () => {
  for (const modo of [sandbox, { ...live, cadastroLive: true, sandbox }]) {
    const chaveObservada = [];
    const ctx = contexto(modo, async (_url, { headers, method }) => {
      chaveObservada.push(headers.Authorization);
      if (method === 'POST') return Response.json({ id: modo.livemode ? 'cs_live_fixture' : 'cs_test_fixture',
        status: 'open', url: 'https://checkout.stripe.com/c/pay/fixture' });
      return Response.json({ id: modo.priceId, active: true, livemode: modo.livemode, unit_amount: 990,
        currency: 'brl', recurring: { interval: 'month' }, product: { name: 'Oferta sintética', active: true } });
    });
    assert.equal((await oferta({ ctx, req })).teste, !modo.livemode);
    assert.equal((await abrirCheckout({ ctx, req: { headers: { host } }, corpo: { plano: modo.priceId } })).url,
      'https://checkout.stripe.com/c/pay/fixture');
    assert.deepEqual(chaveObservada, Array(2).fill('Bearer ' + modo.chaveSecreta));
  }
});
