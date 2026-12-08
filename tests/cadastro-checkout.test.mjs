import assert from 'node:assert/strict';
import test from 'node:test';
import { abrirCheckout, oferta } from '../src/http/cadastro.mjs';
import { assinaturaDoPlano, checkoutDoPlano } from '../src/integracoes/stripe.mjs';

const host = 'cadastro.exemplo.test';
const origem = `https://${host}`;
const priceId = 'price_teste';

function checkoutDeTeste() {
  const porChave = new Map();
  const atuais = new Map();
  const ctx = {
    resolvedor: { origemCadastro: origem },
    registro: {},
    stripe: { priceId, chaveSecreta: 'rk_test_fixture', livemode: false, diasDeTeste: 3 },
    buscarStripe: async (url, opcoes) => {
      if (opcoes.method === 'GET') {
        const id = new URL(url).pathname.split('/').at(-1);
        return Response.json(atuais.get(id));
      }
      const chave = opcoes.headers['Idempotency-Key'];
      assert.ok(chave);
      if (!porChave.has(chave)) {
        const id = `cs_test_${porChave.size + 1}`;
        const sessao = { id, status: 'open', url: `https://checkout.stripe.com/c/pay/${id}` };
        porChave.set(chave, sessao);
        atuais.set(id, { ...sessao });
      }
      // Uma repetição de POST devolve o corpo inicial mesmo após o encerramento.
      return Response.json(porChave.get(chave));
    },
  };
  return {
    abrir: (cookie) => abrirCheckout({ ctx, req: { headers: { host, cookie } }, corpo: { plano: priceId } }),
    encerrar: (url, status) => { atuais.get(new URL(url).pathname.split('/').at(-1)).status = status; },
    quantidade: () => atuais.size,
  };
}

function cookieDaSessao(resposta) {
  return resposta.__cookie.split(';')[0];
}

for (const status of ['complete', 'expired']) {
  test(`Checkout ${status} é substituído no mesmo navegador, inclusive em tentativas simultâneas`, async () => {
    const stripe = checkoutDeTeste();
    const primeira = await stripe.abrir();
    const cookieAnterior = cookieDaSessao(primeira);
    assert.deepEqual(await stripe.abrir(cookieAnterior), primeira);
    stripe.encerrar(primeira.url, status);

    const [nova, repetida] = await Promise.all([stripe.abrir(cookieAnterior), stripe.abrir(cookieAnterior)]);
    assert.notEqual(nova.url, primeira.url);
    assert.notEqual(cookieDaSessao(nova), cookieAnterior);
    assert.deepEqual(repetida, nova);
    assert.deepEqual(await stripe.abrir(cookieDaSessao(nova)), nova);
    assert.equal(stripe.quantidade(), 2);
  });
}

test('cadastros recém-abertos sem cookie recebem Checkouts independentes', async () => {
  const stripe = checkoutDeTeste();
  const primeira = await stripe.abrir();
  const segunda = await stripe.abrir();
  assert.notEqual(primeira.url, segunda.url);
  assert.notEqual(cookieDaSessao(primeira), cookieDaSessao(segunda));
  assert.equal(stripe.quantidade(), 2);
});

test('quatro períodos expõem o total correto e abrem Checkouts distintos no mesmo navegador', async () => {
  const precos = [
    ['price_mensal', 1590, 'month', 1], ['price_trimestral', 4080, 'month', 3],
    ['price_semestral', 7950, 'month', 6], ['price_anual', 15900, 'year', 1],
  ];
  const enviados = new Map();
  const config = { priceId, precosDeCadastro: precos.map(([id]) => id),
    chaveSecreta: 'rk_test_fixture', livemode: false, diasDeTeste: 3 };
  const ctx = {
    resolvedor: { origemCadastro: origem }, registro: {}, stripe: config,
    buscarStripe: async (url, opcoes) => {
      const path = new URL(url).pathname;
      if (path.includes('/prices/')) {
        const [id, unit_amount, interval, interval_count] = precos.find(([id]) => path.endsWith('/' + id));
        return Response.json({ id, unit_amount, currency: 'brl', active: true, livemode: false,
          recurring: { interval, interval_count, usage_type: 'licensed' },
          product: { id: 'prod_aplicativo', name: 'yFinnance', active: true } });
      }
      if (opcoes.method === 'GET') return Response.json([...enviados.values()].find((s) => path.endsWith('/' + s.id)));
      const chave = opcoes.headers['Idempotency-Key'];
      const corpo = new URLSearchParams(opcoes.body);
      assert.equal(corpo.get('subscription_data[trial_period_days]'), '3');
      assert.equal(corpo.get('line_items[0][quantity]'), '1');
      assert.ok(chave.endsWith('-' + corpo.get('line_items[0][price]')));
      const id = `cs_test_preco${enviados.size + 1}`;
      if (!enviados.has(chave)) enviados.set(chave, { id, status: 'open', url: `https://checkout.stripe.com/c/pay/${id}` });
      return Response.json(enviados.get(chave));
    },
  };
  const req = { headers: { host } };
  const resposta = await oferta({ ctx, req });
  assert.deepEqual(resposta.planos.map((p) => [p.nome, p.centavos, p.economia_centavos, p.mensal_equivalente_centavos]), [
    ['Mensal', 1590, 0, 1590], ['Trimestral', 4080, 690, 1360],
    ['Semestral', 7950, 1590, 1325], ['Anual', 15900, 3180, 1325],
  ]);
  await assert.rejects(abrirCheckout({ ctx, req, corpo: { plano: priceId } }), { status: 400 });
  const urls = [];
  for (const [id] of precos) {
    const checkout = await abrirCheckout({ ctx, req, corpo: { plano: id } });
    req.headers.cookie = cookieDaSessao(checkout);
    assert.deepEqual(await abrirCheckout({ ctx, req, corpo: { plano: id } }), checkout);
    urls.push(checkout.url);
  }
  assert.equal(new Set(urls).size, 4);
  for (const id of [priceId, ...config.precosDeCadastro]) {
    const itens = { has_more: false, data: [{ price: { id }, quantity: 1 }] };
    assert.equal(assinaturaDoPlano({ livemode: false, items: itens }, config), true);
    assert.equal(checkoutDoPlano({ livemode: false, mode: 'subscription', line_items: itens }, config), true);
    assert.equal(assinaturaDoPlano({ livemode: true, items: itens }, config), false);
  }
});
