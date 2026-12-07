import test from 'node:test';
import assert from 'node:assert/strict';
import { reconciliarEvento, cancelarAntesDeExcluir } from '../src/integracoes/stripe.mjs';

const configuracao = { chaveSecreta: 'rk_test_ficticia', priceId: 'price_yf', livemode: false };
const assinatura = (status = 'active') => ({
  id: 'sub_yf', customer: 'cus_yf', status, livemode: false,
  items: { has_more: false, data: [{ price: { id: 'price_yf' }, quantity: 1 }] },
});
const evento = (type = 'invoice.paid') => ({
  id: 'evt_reconciliacao', created: 1796650000, livemode: false, type,
  data: { object: { id: 'sub_yf', subscription: 'sub_yf', customer: 'cus_yf',
    parent: { subscription_details: { subscription: 'sub_yf' } }, status: 'active' } },
});

test('reconciliação usa estado atual para pagamento antigo, renovação recuperada e fim do trial', async () => {
  for (const [tipo, remoto, esperado] of [
    ['invoice.paid', 'canceled', 'cancelada'],
    ['invoice.payment_failed', 'active', 'ativa'],
    ['customer.subscription.updated', 'trialing', 'ativa'],
    ['customer.subscription.paused', 'paused', 'pendente'],
    ['customer.subscription.resumed', 'active', 'ativa'],
  ]) {
    const r = await reconciliarEvento(evento(tipo), configuracao,
      { buscar: async () => Response.json(assinatura(remoto)) });
    assert.equal(r.estado, esperado, tipo);
    assert.equal(r.estadoAtualDoStripe, true);
  }
});

test('reconciliação revoga preço removido e recusa outro cliente, ambiente ou fatura sem assinatura', async () => {
  const foraDoPlano = assinatura(); foraDoPlano.items.data[0].price.id = 'price_outro';
  assert.equal((await reconciliarEvento(evento(), configuracao,
    { buscar: async () => Response.json(foraDoPlano) })).estado, 'pendente');
  for (const alterar of [
    (s) => { s.customer = 'cus_outro'; },
    (s) => { s.livemode = true; },
  ]) {
    const s = assinatura(); alterar(s);
    const r = await reconciliarEvento(evento(), configuracao, { buscar: async () => Response.json(s) });
    assert.equal(r.aplicar, false);
  }
  const outroAmbiente = { ...evento(), livemode: true };
  assert.equal((await reconciliarEvento(outroAmbiente, configuracao,
    { buscar: async () => assert.fail('evento de outro ambiente não consulta Stripe') })).aplicar, false);
  const avulsa = evento(); delete avulsa.data.object.subscription; delete avulsa.data.object.parent;
  assert.equal((await reconciliarEvento(avulsa, configuracao,
    { buscar: async () => assert.fail('fatura avulsa não consulta assinatura') })).aplicar, false);
});

test('checkout atrasado de assinatura cancelada não cria novo acesso', async () => {
  const e = evento('checkout.session.completed');
  e.data.object = { id: 'cs_test_reconciliacao', mode: 'subscription', subscription: 'sub_yf',
    customer: 'cus_yf', payment_status: 'no_payment_required', customer_details: { email: 'sintetico@example.invalid' } };
  const checkout = { ...e.data.object, livemode: false, status: 'complete',
    line_items: { has_more: false, data: [{ price: { id: 'price_yf' }, quantity: 1 }] } };
  const r = await reconciliarEvento(e, configuracao, { buscar: async (url) =>
    Response.json(url.includes('/checkout/') ? checkout : assinatura('canceled')) });
  assert.equal(r.estado, 'cancelada');
});

test('exclusão confirma cliente e modo e cancela mesmo quando estado local está cancelado', async () => {
  const assinante = { estado: 'cancelada', stripe_customer_id: 'cus_yf', stripe_subscription_id: 'sub_yf' };
  const r = await cancelarAntesDeExcluir({ assinante, stripe: configuracao,
    buscar: async (_url, opcoes) => {
      if (opcoes.method === 'DELETE') {
        assert.equal(new URLSearchParams(opcoes.body).get('prorate'), 'false');
        return Response.json(assinatura('canceled'));
      }
      return Response.json(assinatura());
    } });
  assert.equal(r.cancelada, true);
  for (const remoto of [{ ...assinatura(), customer: 'cus_outro' }, { ...assinatura(), livemode: true }]) {
    await assert.rejects(cancelarAntesDeExcluir({ assinante, stripe: configuracao,
      buscar: async (_url, opcoes) => {
        assert.equal(opcoes.method, 'GET'); return Response.json(remoto);
      } }), /confirmar o vínculo/);
  }
});

test('exclusão repetida aceita status cancelado confirmado e recusa 404 ou resposta incoerente', async () => {
  const assinante = { stripe_customer_id: 'cus_yf', stripe_subscription_id: 'sub_yf' };
  assert.equal((await cancelarAntesDeExcluir({ assinante, stripe: configuracao,
    buscar: async (_url, opcoes) => {
      assert.equal(opcoes.method, 'GET'); return Response.json(assinatura('canceled'));
    } })).jaCancelada, true);
  await assert.rejects(cancelarAntesDeExcluir({ assinante, stripe: configuracao,
    buscar: async () => Response.json({ error: { code: 'resource_missing' } }, { status: 404 }) }), /recusou/);
  await assert.rejects(cancelarAntesDeExcluir({ assinante, stripe: configuracao,
    buscar: async () => Response.json(assinatura('active')) }), /não confirmou/);
});
