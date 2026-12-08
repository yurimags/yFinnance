import assert from 'node:assert/strict';
import test from 'node:test';
import { SEGREDO_MINIMO, configHospedado } from '../src/core/modo.mjs';
import { abrirCheckout, concluir, confirmarEmail, entrar, oferta, solicitarEmail } from '../src/http/cadastro.mjs';
import { fecharBanco, registroMigrado } from './ajuda.mjs';
import { avaliar } from '../src/http/seguranca.mjs';
import { assinaturaDoPlano, checkoutDoPlano, configuracaoDoPortal, criarSessaoDePortal,
  reconciliarEvento } from '../src/integracoes/stripe.mjs';

const host = 'cadastro.exemplo.test';
const origem = `https://${host}`;
const priceId = 'price_teste';
const hostAlternativo = 'yfinnance.exemplo.test';

test('hosts alternativos explícitos preservam a origem canônica e o isolamento entre origens', () => {
  const env = {
    YF_HOSTS: host, YF_URL_CADASTRO: origem, YF_HOSTS_CADASTRO_ALTERNATIVOS: hostAlternativo,
    DATABASE_URL: 'postgresql://localhost/teste',
    YF_SEGREDO_PROVISIONAMENTO: 'q'.repeat(SEGREDO_MINIMO),
    STRIPE_WEBHOOK_SECRET: 'whsec_' + 'x'.repeat(32),
    STRIPE_SECRET_KEY: 'sk_test_fixture', STRIPE_PRICE_ID: priceId,
  };
  const cfg = configHospedado(env);
  assert.equal(cfg.origemCadastro, origem);
  assert.deepEqual(cfg.hostsCadastroAlternativos, [hostAlternativo]);
  assert.deepEqual(cfg.hosts, [host, hostAlternativo]);

  const pedido = (destino, origemPedido) => ({ method: 'POST', headers: { host: destino, origin: origemPedido } });
  assert.equal(avaliar(pedido(hostAlternativo, `https://${hostAlternativo}`), cfg), null);
  assert.equal(avaliar(pedido(hostAlternativo, origem), cfg)?.status, 403);
  assert.equal(avaliar(pedido(`outro.${hostAlternativo}`, `https://outro.${hostAlternativo}`), cfg)?.status, 403);

  for (const invalido of [`https://${hostAlternativo}`, `*.${hostAlternativo}`, `${hostAlternativo}:443`, `${hostAlternativo}/x`]) {
    assert.throws(() => configHospedado({ ...env, YF_HOSTS_CADASTRO_ALTERNATIVOS: invalido }), /YF_HOSTS_CADASTRO_ALTERNATIVOS/);
  }
  assert.throws(() => configHospedado({ ...env, YF_URL_CADASTRO: '', YF_ASSINANTE: 'legado' }), /YF_HOSTS_CADASTRO_ALTERNATIVOS/);
});

async function checkoutDeTeste(t, { stripe, precos = new Map() } = {}) {
  const registro = await registroMigrado();
  t.after(() => fecharBanco(registro));
  const porChave = new Map();
  const atuais = new Map();
  const caixas = new Map();
  const clientes = new Map();
  const enviados = [];
  let emails = 0;
  const ctx = {
    resolvedor: { origemCadastro: origem },
    registro,
    stripe: stripe ?? { priceId, chaveSecreta: 'rk_test_fixture', livemode: false, diasDeTeste: 3 },
    enviarEmailCadastro: async ({ email, url }) => caixas.set(email, new URLSearchParams(new URL(url).hash.slice(1)).get('confirmar-email')),
    buscarStripe: async (url, opcoes) => {
      const caminho = new URL(url).pathname;
      if (caminho.startsWith('/v1/prices/')) return Response.json(precos.get(caminho.split('/').at(-1)));
      if (opcoes.method === 'GET') return Response.json(atuais.get(caminho.split('/').at(-1)));
      const chave = opcoes.headers['Idempotency-Key'];
      const corpo = new URLSearchParams(opcoes.body);
      assert.ok(chave);
      if (caminho === '/v1/customers') {
        if (!clientes.has(chave)) clientes.set(chave, { id: 'cus_teste' + (clientes.size + 1),
          email: corpo.get('email'), livemode: ctx.stripe.livemode });
        return Response.json(clientes.get(chave));
      }

      if (!porChave.has(chave)) {
        enviados.push(corpo);
        const id = `cs_${ctx.stripe.livemode ? 'live' : 'test'}_teste${porChave.size + 1}`;
        const sessao = { id, status: 'open', url: `https://checkout.stripe.com/c/pay/${id}`,
          currency: corpo.get('currency') ?? 'brl', customer: corpo.get('customer'),
          client_reference_id: corpo.get('client_reference_id') };
        porChave.set(chave, { corpo: opcoes.body, sessao });
        atuais.set(id, { ...sessao });
      }
      const repeticao = porChave.get(chave);
      assert.equal(opcoes.body, repeticao.corpo, 'o Stripe exige o mesmo corpo em uma repetição');
      return Response.json(repeticao.sessao);
    },
  };
  return {
    ctx, enviados,
    confirmar: async (plano = priceId, { idioma, mercado } = {}) => {
      const email = `cadastro${++emails}@example.test`;
      const req = { headers: { host, 'accept-language': idioma } };
      await solicitarEmail({ ctx, req, corpo: { email, plano, mercado } });
      const resposta = await confirmarEmail({ ctx, req, corpo: { token: caixas.get(email) } });
      return { headers: { ...req.headers, cookie: resposta.__cookie.split(';')[0] } };
    },
    abrir: (req) => abrirCheckout({ ctx, req }),
    ultimoCorpo: () => enviados.at(-1),
    encerrar: (url, status) => { atuais.get(new URL(url).pathname.split('/').at(-1)).status = status; },
    quantidade: () => atuais.size,
  };
}

test('o Checkout usa o idioma confirmado e substitui apenas sessões expiradas', async (t) => {
  const stripe = await checkoutDeTeste(t, {
    stripe: { priceId, livemode: false, chaveSecreta: 'rk_test_fixture', diasDeTeste: 3, impostoAutomatico: true },
  });
  const req = await stripe.confirmar(priceId, { idioma: 'en-US' });
  const primeiro = await stripe.abrir(req);
  assert.equal(stripe.ultimoCorpo().get('locale'), 'en');
  assert.equal(stripe.ultimoCorpo().get('line_items[0][price]'), priceId);
  assert.equal(stripe.ultimoCorpo().get('customer_update[address]'), 'auto');

  req.headers['accept-language'] = 'pt-BR';
  assert.deepEqual(await stripe.abrir(req), primeiro);
  stripe.encerrar(primeiro.url, 'expired');

  const [novo, repetido] = await Promise.all([stripe.abrir(req), stripe.abrir(req)]);
  assert.notEqual(novo.url, primeiro.url);
  assert.deepEqual(repetido, novo);
  assert.equal(stripe.ultimoCorpo().get('locale'), 'en');
  assert.equal(stripe.quantidade(), 2);

  stripe.encerrar(novo.url, 'complete');
  assert.deepEqual(await stripe.abrir(req), { destino: '/?checkout=' + new URL(novo.url).pathname.split('/').at(-1) });
  assert.equal(stripe.quantidade(), 2);
});

test('recusa explícita do reenvio preserva o link entregue antes', async (t) => {
  const { ctx } = await checkoutDeTeste(t);
  const req = { headers: { host } };
  const corpo = { email: 'reenviar@example.test', plano: priceId };
  let agora = new Date();
  let link;
  ctx.agoraEmailCadastro = () => agora;
  ctx.enviarEmailCadastro = async ({ url }) => { link = url; };
  await solicitarEmail({ ctx, req, corpo });

  agora = new Date(agora.getTime() + 61_000);
  ctx.enviarEmailCadastro = async () => { throw Object.assign(new Error('recusado'), { entregaRecusada: true }); };
  await assert.rejects(solicitarEmail({ ctx, req, corpo }), { status: 503 });
  const token = new URLSearchParams(new URL(link).hash.slice(1)).get('confirmar-email');
  assert.equal((await confirmarEmail({ ctx, req, corpo: { token } })).confirmado, true);
  await assert.rejects(solicitarEmail({ ctx, req, corpo }), { status: 429 });
});

test('cookie anterior à confirmação de e-mail não abre um novo Checkout', async () => {
  const ctx = { registro: {}, resolvedor: { origemCadastro: origem },
    stripe: { priceId, livemode: false, diasDeTeste: 3 },
    buscarStripe: async () => assert.fail('Checkout sem confirmação chamou o Stripe') };
  const req = { headers: { host, cookie: `yf_cadastro=${'f'.repeat(64)}` } };
  await assert.rejects(abrirCheckout({ ctx, req }), { status: 403 });
});

test('quatro períodos expõem o total correto e são preservados após confirmar o e-mail', async (t) => {
  const precos = [
    ['price_mensal', 1590, 'month', 1], ['price_trimestral', 4080, 'month', 3],
    ['price_semestral', 7950, 'month', 6], ['price_anual', 15900, 'year', 1],
  ];
  const config = { priceId, precosDeCadastro: precos.map(([id]) => id),
    chaveSecreta: 'rk_test_fixture', livemode: false, diasDeTeste: 3 };
  const stripe = await checkoutDeTeste(t, { stripe: config, precos: new Map(
    precos.map(([id, unit_amount, interval, interval_count]) => [id, {
      id, unit_amount, currency: 'brl', active: true, livemode: false,
      recurring: { interval, interval_count, usage_type: 'licensed' },
      product: { id: 'prod_aplicativo', name: 'yFinnance', active: true },
    }]),
  ) });
  const { ctx } = stripe;
  const req = { headers: { host } };
  const resposta = await oferta({ ctx, req });
  assert.deepEqual(resposta.planos.map((p) => [p.nome, p.centavos, p.economia_centavos, p.mensal_equivalente_centavos]), [
    ['Mensal', 1590, 0, 1590], ['Trimestral', 4080, 690, 1360],
    ['Semestral', 7950, 1590, 1325], ['Anual', 15900, 3180, 1325],
  ]);
  await assert.rejects(stripe.confirmar(priceId), { status: 400 });
  const urls = [];
  for (const [id] of precos) {
    const confirmado = await stripe.confirmar(id);
    const checkout = await stripe.abrir(confirmado);
    assert.equal(stripe.ultimoCorpo().get('line_items[0][price]'), id);
    assert.deepEqual(await stripe.abrir(confirmado), checkout);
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

test('oferta Básico e Plus deriva a economia de cada mensalidade e aceita somente os preços novos', async () => {
  const periodos = [['month', 1], ['month', 3], ['month', 6], ['year', 1]];
  const basico = [1190, 3090, 5990, 11290];
  const plus = [1690, 4490, 8890, 15990];
  const precos = new Map();
  const preparar = (lista, nome) => lista.map((unit_amount, i) => {
    const id = `price_${nome}${i}`;
    const [interval, interval_count] = periodos[i];
    precos.set(id, { id, unit_amount, currency: 'brl', active: true, livemode: false,
      recurring: { interval, interval_count, usage_type: 'licensed' },
      product: { id: 'prod_validado', name: 'yFinnance', active: true } });
    return id;
  });
  const config = { priceId, precosBasico: preparar(basico, 'basico'), precosPlus: preparar(plus, 'plus'),
    precosDeCadastro: ['price_legacy'], chaveSecreta: 'rk_test_fixture', livemode: false, diasDeTeste: 3 };
  const ctx = {
    resolvedor: { origemCadastro: origem, hostsCadastroAlternativos: [hostAlternativo] }, registro: {}, stripe: config,
    enviarEmailCadastro: async () => assert.fail('preço antigo não pode disparar confirmação'),
    buscarStripe: async (url) => Response.json(precos.get(new URL(url).pathname.split('/').at(-1))),
  };
  const req = { headers: { host } };
  const r = await oferta({ ctx, req });
  assert.equal(r.dias_de_teste, 3);
  assert.deepEqual(r.planos.map(p => p.centavos), [...basico, ...plus]);
  assert.deepEqual(r.planos.map(p => p.economia_centavos), [0, 480, 1150, 2990, 0, 580, 1250, 4290]);
  assert.deepEqual(r.planos.map(p => p.nivel), [...Array(4).fill('basico'), ...Array(4).fill('plus')]);
  const reqAlternativa = { headers: { host: hostAlternativo } };
  assert.deepEqual(await oferta({ ctx, req: reqAlternativa }), { ...r, url_cadastro: `${origem}/?cadastro=1` });
  await assert.rejects(entrar({ ctx, req: reqAlternativa, corpo: {} }), { status: 401 });
  await assert.rejects(abrirCheckout({ ctx, req: reqAlternativa, corpo: { plano: config.precosBasico[0] } }), { status: 404 });
  await assert.rejects(concluir({ ctx, req: reqAlternativa, corpo: {} }), { status: 404 });
  await assert.rejects(oferta({ ctx, req: { headers: { host: 'outro.exemplo.test' } } }), { status: 404 });
  await assert.rejects(solicitarEmail({ ctx, req, corpo: { plano: 'price_legacy', email: 'teste@example.test' } }), { status: 400 });
  for (const id of [priceId, ...config.precosBasico, ...config.precosPlus, 'price_legacy']) {
    const itens = { has_more: false, data: [{ price: { id }, quantity: 1 }] };
    assert.equal(assinaturaDoPlano({ livemode: false, items: itens }, config), true);
  }
});

test('oferta americana valida mercado, moeda, ciclo e trial', async (t) => {
  const ciclos = [['month', 1], ['month', 3], ['month', 6], ['year', 1]];
  const valores = { brl: [[1190, 3090, 5990, 11290], [1690, 4490, 8890, 15990]],
    usd: [[499, 1399, 2599, 4499], [699, 1899, 3599, 5999]] };
  const precos = new Map();
  function preparar(moeda) {
    return valores[moeda].map((plano, nivel) => plano.map((unit_amount, i) => {
      const id = 'price_' + moeda + nivel + i;
      const [interval, interval_count] = ciclos[i];
      precos.set(id, { id, unit_amount, currency: moeda, active: true, livemode: false,
        recurring: { interval, interval_count, usage_type: 'licensed' },
        product: { id: 'prod_yf' + nivel, name: 'yFinnance', active: true } });
      return id;
    }));
  }
  const [precosBasico, precosPlus] = preparar('brl');
  const [precosBasicoUsd, precosPlusUsd] = preparar('usd');
  const config = { priceId, precosBasico, precosPlus, precosBasicoUsd, precosPlusUsd, ofertaUsd: true,
    chaveSecreta: 'rk_test_fixture', livemode: false, diasDeTeste: 3 };
  const stripe = await checkoutDeTeste(t, { stripe: config, precos });
  const { ctx } = stripe;
  const req = { headers: { host } };
  const br = await oferta({ ctx, req });
  const us = await oferta({ ctx, req, query: { mercado: 'US' } });
  assert.deepEqual(br.mercados, ['BR', 'US']);
  assert.equal(us.mercado, 'US');
  assert.equal(us.dias_de_teste, 3);
  for (const [resposta, moeda] of [[br, 'brl'], [us, 'usd']]) {
    assert.deepEqual(resposta.planos.map(p => p.centavos), valores[moeda].flat());
    assert.ok(resposta.planos.every(p => p.moeda === moeda));
    assert.deepEqual(resposta.planos.map(p => [p.intervalo, p.intervalo_total]), [...ciclos, ...ciclos]);
  }
  assert.deepEqual(us.planos.map(p => p.economia_centavos), [0, 98, 395, 1489, 0, 198, 595, 2389]);
  await assert.rejects(oferta({ ctx, req, query: { mercado: 'EUR' } }), { status: 400 });
  await assert.rejects(stripe.confirmar(precosPlusUsd[0]), { status: 400 });
  await assert.rejects(stripe.confirmar(precosPlus[0], { mercado: 'US' }), { status: 400 });
  assert.equal(stripe.quantidade(), 0);

  for (const plano of [...precosBasicoUsd, ...precosPlusUsd]) {
    await stripe.abrir(await stripe.confirmar(plano, { mercado: 'US', idioma: 'en-US' }));
    const pedido = stripe.ultimoCorpo();
    assert.equal(pedido.get('line_items[0][price]'), plano);
    assert.equal(pedido.get('currency'), 'usd');
    assert.equal(pedido.get('locale'), 'en');
    assert.equal(pedido.get('adaptive_pricing[enabled]'), 'false');
    assert.equal(pedido.get('subscription_data[trial_period_days]'), '3');
    assert.equal(pedido.get('payment_method_collection'), 'if_required');
    assert.equal(pedido.get('subscription_data[trial_settings][end_behavior][missing_payment_method]'), 'cancel');
    assert.equal(new URL(pedido.get('cancel_url')).searchParams.get('mercado'), 'US');
  }

  for (const [mercado, plano] of [['BR', precosBasico[0]], ['US', precosBasicoUsd[0]]]) {
    for (const [idioma, locale] of [['pt-BR', 'pt-BR'], ['en-US', 'en']]) {
      const reqNoIdioma = { headers: { host, 'accept-language': idioma } };
      assert.equal((await oferta({ ctx, req: reqNoIdioma })).mercado, 'BR');
      await stripe.abrir(await stripe.confirmar(plano, { mercado, idioma }));
      const pedido = stripe.ultimoCorpo();
      assert.equal(pedido.get('line_items[0][price]'), plano);
      assert.equal(pedido.get('locale'), locale);
      assert.equal(pedido.get('currency'), mercado === 'US' ? 'usd' : null);
    }
  }

  const id = precosPlusUsd[0];
  const itens = { has_more: false, data: [{ price: { id, currency: 'usd' }, quantity: 1 }] };
  assert.equal(assinaturaDoPlano({ livemode: false, items: itens, currency: 'usd' }, config), true);
  assert.equal(assinaturaDoPlano({ livemode: false, items: itens, currency: 'brl' }, config), false);
  assert.equal(checkoutDoPlano({ livemode: false, mode: 'subscription', line_items: itens, currency: 'usd' }, config), true);
  assert.equal(checkoutDoPlano({ livemode: false, mode: 'subscription', line_items: itens, currency: 'brl' }, config), false);

  precos.get(id).currency = 'brl';
  await assert.rejects(stripe.abrir(await stripe.confirmar(id, { mercado: 'US' })), { status: 503 });
  await assert.rejects(oferta({ ctx, req, query: { mercado: 'US' } }), { status: 503 });
  assert.deepEqual(await oferta({ ctx, req }), br);
  config.ofertaUsd = false;
  await assert.rejects(oferta({ ctx, req, query: { mercado: 'US' } }), { status: 404 });
  assert.equal(assinaturaDoPlano({ livemode: false, items: itens, currency: 'usd' }, config), true);
});

test('os IDs USD são exclusivos e seguem disponíveis para reconciliação com a oferta desligada', () => {
  const ids = (prefixo) => [1, 2, 3, 4].map(n => 'price_' + prefixo + n).join(',');
  const env = {
    YF_HOSTS: host, YF_URL_CADASTRO: origem, DATABASE_URL: 'postgresql://localhost/teste',
    YF_SEGREDO_PROVISIONAMENTO: 'q'.repeat(SEGREDO_MINIMO), STRIPE_WEBHOOK_SECRET: 'whsec_' + 'x'.repeat(32),
    STRIPE_SECRET_KEY: 'sk_test_fixture', STRIPE_PRICE_ID: priceId,
    STRIPE_BASICO_PRECOS: ids('basicoBr'), STRIPE_PLUS_PRECOS: ids('plusBr'),
    STRIPE_BASICO_USD_PRECOS: ids('basicoUs'), STRIPE_PLUS_USD_PRECOS: ids('plusUs'),
    STRIPE_USD_PORTAL_CONFIGURATION: 'bpc_usd',
  };
  const cfg = configHospedado(env);
  assert.deepEqual(cfg.stripe.precosPlusUsd, ids('plusUs').split(','));
  assert.equal(cfg.stripe.ofertaUsd, false);
  assert.equal(configHospedado({ ...env, STRIPE_USD_OFERTA: '1' }).stripe.ofertaUsd, true);
  assert.throws(() => configHospedado({ ...env, STRIPE_PLUS_USD_PRECOS: ids('basicoBr') }), /STRIPE_PLUS_USD_PRECOS/);
  assert.throws(() => configHospedado({ ...env, STRIPE_PLUS_USD_PRECOS: '' }), /STRIPE_PLUS_USD_PRECOS/);
  assert.throws(() => configHospedado({ ...env, STRIPE_USD_PORTAL_CONFIGURATION: '' }), /STRIPE_USD_PORTAL_CONFIGURATION/);
});

test('webhook reconhece Plus USD e o Portal usa a moeda da assinatura vinculada', async () => {
  const conta = { stripe_customer_id: 'cus_fixture', stripe_subscription_id: 'sub_fixture' };
  const config = { livemode: false, chaveSecreta: 'rk_test_fixture', portalUsd: 'bpc_usd',
    precosPlus: ['price_brl'], precosPlusUsd: ['price_usd'], ofertaUsd: false };
  let moeda = 'usd';
  let status = 'trialing';
  let corpoPortal;
  const buscar = async (url, opcoes) => {
    if (url.includes('/billing_portal/sessions')) {
      corpoPortal = new URLSearchParams(opcoes.body);
      return Response.json({ id: 'bps_fixture' });
    }
    return Response.json({
      id: 'sub_fixture', customer: 'cus_fixture', livemode: false, status, currency: moeda,
      items: { has_more: false, data: [{ quantity: 1, price: { id: 'price_' + moeda, currency: moeda } }] },
    });
  };
  const evento = { id: 'evt_fixture', type: 'customer.subscription.updated', created: 1780000000, livemode: false,
    data: { object: { id: 'sub_fixture', customer: 'cus_fixture', status: 'trialing' } } };
  const reconciliado = await reconciliarEvento(evento, config, { buscar });
  assert.equal(reconciliado.estado, 'ativa');
  assert.equal(reconciliado.planoStripe, 'plus');
  status = 'canceled';
  assert.equal((await reconciliarEvento(evento, config, { buscar })).estado, 'cancelada');

  for (const moedaDaAssinatura of ['usd', 'brl']) {
    moeda = moedaDaAssinatura;
    const { configuracaoUsd } = await configuracaoDoPortal(conta, config, { buscar });
    await criarSessaoDePortal({ chave: config.chaveSecreta, customerId: conta.stripe_customer_id,
      retornoUrl: origem, configuracaoUsd, buscar });
    assert.equal(corpoPortal.get('customer'), conta.stripe_customer_id);
    assert.equal(corpoPortal.get('configuration'), moeda === 'usd' ? 'bpc_usd' : null);
    assert.equal(corpoPortal.get('locale'), moeda === 'usd' ? 'en' : null);
  }
});
