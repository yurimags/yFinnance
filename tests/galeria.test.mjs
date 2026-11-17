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

test('os exemplos trazem os campos consumidos pelas telas reais', async () => {
  const g = await criarGaleria({ porta: 0 });
  try {
    const base = `http://127.0.0.1:${g.servidor.address().port}`;
    const ler = (rota) => fetch(base+rota).then((r) => r.json());
    const a = await ler('/api/assinaturas');
    assert.deepEqual(a.alertas, { aumentos: [], zumbis: [], total: 0 });
    const t = await ler('/api/transacoes');
    assert.equal(t.totais.quantidade, 3);
    assert.equal(t.linhas[0].valor_centavos, -125000000);
    const c = await ler('/api/categorias');
    assert.equal(c.categorias[0].nome.length, 40);
  } finally { await g.fechar(); }
});

test('relatórios e projeções de exemplo conservam o contrato da API', async () => {
  const g = await criarGaleria({ porta: 0 });
  try {
    const base = `http://127.0.0.1:${g.servidor.address().port}`;
    const ler = (r) => fetch(base+r).then((x)=>x.json());
    for (const [nome,lista] of [['por_categoria','itens'],['receita_para_categoria','gastos'],['serie_temporal','pontos'],['essencial_discricionario','por_mes'],['comparativo','itens'],['contrapartes','itens'],['dia_da_semana','itens']]) {
      const d = await ler(`/api/relatorios/${nome}`);
      assert.equal(d.relatorio,nome);
      assert.ok(Array.isArray(d[lista]),nome);
      assert.equal(d.periodo.inicio,'2026-11-01');
    }
    assert.ok(Array.isArray((await ler('/api/fluxo')).projecoes));
    assert.ok(Array.isArray((await ler('/api/assinaturas/projecao')).projecoes));
  } finally { await g.fechar(); }
});
