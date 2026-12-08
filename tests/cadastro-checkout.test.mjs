import assert from 'node:assert/strict';
import test from 'node:test';
import { abrirCheckout } from '../src/http/cadastro.mjs';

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
