import test from 'node:test';
import assert from 'node:assert/strict';
import { ROTAS } from '../src/http/api.mjs';

for (const caminho of ['/api/parcelamentos', '/api/transacoes/:id/parcelar']) {
  test(`${caminho} recusa criação sem chave antes de tocar banco`, async () => {
    const manipular = ROTAS.find((r) => r.caminho === caminho && r.metodo === 'POST').manipular;
    for (const chave of [undefined, null, '', 'curta', 'com espaços inválidos']) {
      await assert.rejects(async () => manipular({ db: {}, params: { id: '1' }, corpo: { chave_idempotencia: chave } }),
        (e) => e.status === 400 && e.campo === 'chave_idempotencia');
    }
  });
}
