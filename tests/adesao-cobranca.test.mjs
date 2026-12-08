import assert from 'node:assert/strict';
import test from 'node:test';
import { bancoMigrado, fecharBanco, registroMigrado } from './ajuda.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import { registrar_, porEmail } from '../src/dominio/auth.mjs';
import { abrirAdesao, consultarCobranca, confirmarAdesao, conferirExclusao, encerrarAdesao,
  tratarEventoAdesao } from '../src/http/adesao.mjs';

const origem = 'https://cadastro.example.test';
const email = 'titular@example.test';
const sandbox = { chaveSecreta: 'rk_test_fixture', livemode: false };
const valores = new Map([
  ['price_b1', [1190, 'month', 1]], ['price_b3', [3090, 'month', 3]],
  ['price_b6', [5990, 'month', 6]], ['price_ba', [11290, 'year', 1]],
  ['price_p1', [1690, 'month', 1]], ['price_p3', [4490, 'month', 3]],
  ['price_p6', [8890, 'month', 6]], ['price_pa', [15990, 'year', 1]],
]);

test('adesão do titular beta usa o Checkout confirmado no mesmo tenant e não altera a assinatura de teste', async (t) => {
  const registro = await registroMigrado();
  const db = await bancoMigrado();
  t.after(async () => { await fecharBanco(db); await fecharBanco(registro); });
  const tenant = db.__slug;
  const conta = await assinantes.criar(registro, { tenant, email });
  const anterior = await assinantes.definirEstado(registro, tenant, 'ativa', {
    stripe: { customerId: 'cus_beta', subscriptionId: 'sub_beta' },
  });
  await registrar_(db, { email, senha: 'senha-forte-de-teste' });
  const usuario = { sub: (await porEmail(db, email)).usuario_id };
  const stripe = {
    chaveSecreta: 'rk_live_fixture', livemode: true, cadastroLive: true, sandbox,
    diasDeTeste: 3, precosBasico: [...valores.keys()].slice(0, 4), precosPlus: [...valores.keys()].slice(4),
  };
  const assinatura = (live, preco = 'price_p1') => ({
    id: live ? 'sub_real' : 'sub_beta', livemode: live, customer: live ? 'cus_real' : 'cus_beta',
    status: 'trialing', items: { has_more: false, data: [{ price: { id: preco, unit_amount: live ? 1690 : 990,
      currency: 'brl', recurring: { interval: 'month', interval_count: 1 } }, quantity: 1 }] },
  });
  let sessao;
  let sessoesCriadas = 0;
  let perderPrimeiraResposta = true;
  const sessoesPorChave = new Map();
  const ctx = {
    registro, db, tenant, stripe, assinante: anterior, resolvedor: { origemCadastro: origem },
    buscarStripe: async (url, opcoes) => {
      const [, , tipo, id, acao] = new URL(url).pathname.split('/');
      const live = opcoes.headers.Authorization === 'Bearer rk_live_fixture';
      if (tipo === 'subscriptions') {
        assert.equal(opcoes.method, 'GET');
        if (id === 'sub_beta' && !live) return Response.json(assinatura(false));
        if (id === 'sub_real' && live) return Response.json(assinatura(true));
        return Response.json({ error: { message: 'inexistente' } }, { status: 404 });
      }
      if (tipo === 'prices') {
        assert.ok(live);
        const [unit_amount, interval, interval_count] = valores.get(id);
        return Response.json({ id, livemode: true, active: true, currency: 'brl', unit_amount,
          product: { id: 'prod_fixture', name: 'yFinnance', active: true },
          recurring: { interval, interval_count, usage_type: 'licensed' } });
      }
      assert.equal(tipo, 'checkout');
      assert.equal(id, 'sessions');
      assert.ok(live);
      if (acao && opcoes.method === 'GET') {
        assert.equal(acao, sessao.id);
        return Response.json(sessao);
      }
      if (acao && opcoes.method === 'POST') {
        assert.match(url, /\/expire$/);
        sessao.status = 'expired';
        return Response.json(sessao);
      }
      const corpo = new URLSearchParams(opcoes.body);
      assert.equal(corpo.get('customer_email'), email);
      assert.equal(corpo.get('subscription_data[trial_period_days]'), '3');
      assert.equal(corpo.get('line_items[0][price]'), 'price_p1');
      const chave = opcoes.headers['Idempotency-Key'];
      assert.match(chave, /yf-adesao/);
      if (sessoesPorChave.has(chave)) {
        assert.equal(opcoes.body, sessoesPorChave.get(chave), 'retomada usa os parâmetros originais no Stripe');
        return Response.json(sessao);
      }
      sessoesPorChave.set(chave, opcoes.body);
      assert.equal(corpo.get('locale'), sessoesCriadas === 0 ? 'en' : 'pt-BR');
      sessoesCriadas++;
      sessao = {
        id: 'cs_live_' + sessoesCriadas, mode: 'subscription', livemode: true, status: 'open',
        url: 'https://checkout.stripe.com/c/pay/fixture', success_url: corpo.get('success_url'),
        client_reference_id: corpo.get('client_reference_id'), customer_email: email,
        line_items: { has_more: false, data: [{ quantity: 1, price: { id: 'price_p1' } }] },
      };
      if (perderPrimeiraResposta) {
        perderPrimeiraResposta = false;
        throw new TypeError('resposta do Stripe perdida');
      }
      return Response.json(sessao);
    },
  };
  const req = { headers: { host: new URL(origem).host } };
  const arg = { ctx, usuario, req, corpo: { plano: 'price_p1' } };
  const argIngles = { ...arg, req: { headers: { ...req.headers, 'accept-language': 'en-US' } } };
  const leitura = await consultarCobranca(arg);
  assert.equal(leitura.atual.teste, true);
  assert.equal(leitura.atual.centavos, 990);
  assert.equal(leitura.oferta.planos.length, 8);
  assert.equal(leitura.pode_aderir, true);
  await assert.rejects(abrirAdesao({ ...arg, usuario: { sub: 100_000_000 } }), { status: 403 });
  await assert.rejects(async () => abrirAdesao({ ...arg, ctx: { ...ctx, stripe: { ...stripe, livemode: false } } }), { status: 404 });
  await assert.rejects(abrirAdesao(argIngles), /resposta do Stripe perdida/);
  const paralelas = await Promise.all([abrirAdesao(arg), abrirAdesao(arg)]);
  assert.deepEqual(paralelas[0], paralelas[1]);
  assert.equal(sessoesCriadas, 1);
  await assert.rejects(abrirAdesao({ ...arg, corpo: { plano: 'price_b1' } }), { status: 409 });
  assert.deepEqual(await confirmarAdesao(arg), { concluida: false });
  await assert.rejects(conferirExclusao(ctx, anterior), { status: 409 });
  assert.deepEqual(await encerrarAdesao(arg), { encerrada: true });
  await abrirAdesao(arg);
  assert.equal(sessoesCriadas, 2);

  Object.assign(sessao, { status: 'complete', payment_status: 'no_payment_required',
    customer: 'cus_real', subscription: assinatura(true), customer_details: { email: 'outro@example.test' } });
  await assert.rejects(confirmarAdesao(arg), { status: 403 });
  assert.equal((await assinantes.porTenant(registro, tenant)).stripe_customer_id, 'cus_beta');
  sessao.customer_details.email = email;
  const evento = { type: 'checkout.session.completed', livemode: true, data: { object: sessao } };
  assert.equal(await tratarEventoAdesao(ctx, stripe, evento), true);
  assert.equal(await tratarEventoAdesao(ctx, stripe, evento), true);
  assert.deepEqual(await confirmarAdesao(arg), { concluida: true });

  const vinculada = await assinantes.porTenant(registro, tenant);
  assert.equal(vinculada.assinante_id, conta.assinante_id);
  assert.equal(vinculada.stripe_subscription_id, 'sub_real');
  assert.equal(vinculada.plano, 'plus');
  assert.equal((await porEmail(db, email)).usuario_id, usuario.sub);
  assert.deepEqual(await registro.um('select cliente_sandbox, assinatura_sandbox from adesoes_cobranca'),
    { cliente_sandbox: 'cus_beta', assinatura_sandbox: 'sub_beta' });
});
