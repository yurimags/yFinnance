import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarGaleria } from '../infra/galeria/servidor.mjs';
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
test('a galeria só escuta em loopback e recusa mutação', async () => {
  const g = await criarGaleria({ porta: 0 });
  try {
    assert.equal(g.servidor.address().address, '127.0.0.1');
    const r = await fetch(`http://127.0.0.1:${g.servidor.address().port}/api/transacoes`, { method: 'POST' });
    assert.equal(r.status, 405);
    const estado = await fetch(`http://127.0.0.1:${g.servidor.address().port}/api/auth/estado`).then((x) => x.json());
    assert.equal(estado.exige_login, false);
  } finally { await g.fechar(); }
});
test('a galeria não vai para produção', () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(RAIZ, 'vercel.json'), 'utf8'));
  assert.equal(vercel.outputDirectory, 'src/web');
  assert.ok(!fs.existsSync(path.join(RAIZ, 'src', 'web', 'galeria')));
});
