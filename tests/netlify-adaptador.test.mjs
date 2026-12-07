import test from 'node:test';
import assert from 'node:assert/strict';

const modulo = () => import('../netlify/functions/yfinnance.mjs');

test('Netlify: contexto da plataforma nunca é interpretado como ServerResponse Node', async () => {
  const {default: handler} = await modulo();
  const nomes = ['STRIPE_SECRET_KEY', 'NETLIFY', 'CONTEXT', 'YF_AMBIENTE', 'VERCEL', 'VERCEL_ENV'];
  const anteriores = Object.fromEntries(nomes.map(n => [n, process.env[n]]));
  delete process.env.NETLIFY; delete process.env.CONTEXT;
  delete process.env.VERCEL; delete process.env.VERCEL_ENV;
  process.env.YF_AMBIENTE = 'homologacao';
  process.env.STRIPE_SECRET_KEY = 'configuracao-sintetica-invalida';
  let contextoTocado = false;
  const contexto = {
    deploy: {context: 'production'},
    setHeader() { contextoTocado = true; throw Error('Context não é resposta Node'); },
    end() { contextoTocado = true; throw Error('Context não é resposta Node'); },
  };
  try {
    const r = await handler(new Request('https://homologacao.invalid/api/saude'), contexto);
    assert.ok(r instanceof Response);
    assert.equal(r.status, 503);
    assert.deepEqual(await r.json(), {erro: 'serviço temporariamente indisponível'});
    assert.equal(contextoTocado, false);
  } finally {
    for (const n of nomes) {
      if (anteriores[n] === undefined) delete process.env[n];
      else process.env[n] = anteriores[n];
    }
  }
});

test('Netlify: contexto confiável do runtime inicializa marcadores ausentes no processo', async () => {
  const {configurarAmbienteNetlify} = await modulo();
  const env = {YF_AMBIENTE: 'homologacao'};
  configurarAmbienteNetlify({deploy: {context: 'production'}}, env);
  assert.equal(env.NETLIFY, 'true');
  assert.equal(env.CONTEXT, 'production');
  for (const contexto of ['deploy-preview', 'branch-deploy']) {
    const preview = {YF_AMBIENTE: 'homologacao'};
    configurarAmbienteNetlify({deploy: {context: contexto}}, preview);
    assert.equal(preview.CONTEXT, contexto);
  }
});

test('Netlify: contexto ausente, conflitante ou produção em preview não vira modo local', async () => {
  const {configurarAmbienteNetlify} = await modulo();
  assert.equal(typeof configurarAmbienteNetlify, 'function');
  for (const [ctx, env] of [
    [{}, {YF_AMBIENTE: 'homologacao'}],
    [{deploy: {context: 'dev'}}, {YF_AMBIENTE: 'homologacao'}],
    [{deploy: {context: 'production'}}, {YF_AMBIENTE: 'homologacao', CONTEXT: 'branch-deploy'}],
    [{deploy: {context: 'production'}}, {YF_AMBIENTE: 'homologacao', NETLIFY: 'false'}],
    [{deploy: {context: 'production'}}, {YF_AMBIENTE: 'homologacao', VERCEL: '1'}],
    [{deploy: {context: 'production'}}, {}],
    [{deploy: {context: 'deploy-preview'}}, {YF_AMBIENTE: 'producao'}],
  ]) {
    const anterior = {...env};
    assert.throws(() => configurarAmbienteNetlify(ctx, env));
    assert.deepEqual(env, anterior, 'erro não altera o ambiente');
  }
});
