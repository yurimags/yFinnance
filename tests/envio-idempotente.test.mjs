import test from 'node:test';
import assert from 'node:assert/strict';
import { criarEnvioIdempotente } from '../src/web/envio-idempotente.js';

test('Enter e clique em paralelo compartilham envio e resposta perdida repete conteúdo', async () => {
  const pedidos = [];
  const api = (url, opcoes) => new Promise((resolve, reject) => pedidos.push({ url, ...opcoes, resolve, reject }));
  const enviar = criarEnvioIdempotente(api, '/api/parcelamentos', () => 'chave-sintetica-001');
  const a = enviar(() => ({ valor_total_centavos: -10000, numero_parcelas: 2 }));
  const b = enviar(() => ({ valor_total_centavos: -20000, numero_parcelas: 3 }));
  assert.equal(pedidos.length, 1);
  pedidos[0].reject(new TypeError('rede caiu após commit'));
  await Promise.all([assert.rejects(a, /mesmos dados/), assert.rejects(b, /mesmos dados/)]);
  const c = enviar(() => ({ valor_total_centavos: -30000, numero_parcelas: 4 }));
  assert.deepEqual(pedidos[1].corpo, { valor_total_centavos: -10000, numero_parcelas: 2, chave_idempotencia: 'chave-sintetica-001' });
  pedidos[1].resolve({ parcelamento_id: 1 });
  assert.deepEqual(await c, { parcelamento_id: 1 });
});

test('validação conclusiva permite corrigir corpo mantendo a chave do formulário', async () => {
  const pedidos = [];
  const api = async (url, opcoes) => {
    pedidos.push(opcoes.corpo);
    if (pedidos.length === 1) throw Object.assign(new Error('valor inválido'), { status: 400 });
    return { parcelamento_id: 1 };
  };
  const enviar = criarEnvioIdempotente(api, '/api/parcelamentos', () => 'chave-sintetica-002');
  await assert.rejects(enviar(() => ({ valor_total_centavos: 0 })));
  await enviar(() => ({ valor_total_centavos: -200 }));
  assert.deepEqual(pedidos[1], { valor_total_centavos: -200, chave_idempotencia: 'chave-sintetica-002' });
});
