import test from 'node:test';
import assert from 'node:assert/strict';
import {ROTAS} from '../src/http/api.mjs';

test('Netlify: webhook legado sem vínculo recusa antes de abrir qualquer tenant', async () => {
  const nomes = ['NETLIFY', 'CONTEXT', 'YF_AMBIENTE', 'VERCEL', 'VERCEL_ENV'];
  const anterior = Object.fromEntries(nomes.map(n => [n, process.env[n]]));
  Object.assign(process.env, {NETLIFY: 'true', CONTEXT: 'production', YF_AMBIENTE: 'homologacao'});
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  let bancoTocado = false;
  const db = new Proxy({}, {get() { bancoTocado = true; throw Error('tenant não autorizado'); }});
  const rota = ROTAS.find(r => r.metodo === 'POST' && r.caminho === '/api/telegram/webhook');
  try {
    await assert.rejects(rota.manipular({
      ctx: {telegram: {segredoWebhook: 'sintetico'.repeat(5)}}, db,
      corpo: Buffer.from(JSON.stringify({update_id: 1, message: {chat: {id: 123}, text: 'teste'}})),
      req: {headers: {'x-telegram-bot-api-secret-token': 'sintetico'.repeat(5)}},
    }), e => e.status === 404);
    assert.equal(bancoTocado, false);
  } finally {
    for (const n of nomes) {
      if (anterior[n] === undefined) delete process.env[n];
      else process.env[n] = anterior[n];
    }
  }
});
