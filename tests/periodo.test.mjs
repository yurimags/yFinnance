import test from 'node:test';
import assert from 'node:assert/strict';
import { TIPOS, periodoDe, anterior, proximo, contem, rotulo, granularidade, diasDe } from '../src/web/periodo.js';
test('semana vai de segunda a domingo', () => {
  assert.deepEqual(periodoDe('semana', '2026-11-17'), { tipo: 'semana', de: '2026-11-16', ate: '2026-11-22' });
  assert.deepEqual(periodoDe('semana', '2026-11-22'), { tipo: 'semana', de: '2026-11-16', ate: '2026-11-22' });
});
test('semana que cruza o ano, e a anterior a ela', () => {
  const s = periodoDe('semana', '2026-01-01');
  assert.deepEqual(s, { tipo: 'semana', de: '2025-12-29', ate: '2026-01-04' });
  assert.deepEqual(anterior(s), { tipo: 'semana', de: '2025-12-22', ate: '2025-12-28' });
  assert.equal(rotulo(s, '2026-01-10'), '29 de dez. a 4 de jan.');
});
test('mês e ano, com fevereiro bissexto', () => {
  assert.deepEqual(periodoDe('mes', '2028-02-10'), { tipo: 'mes', de: '2028-02-01', ate: '2028-02-29' });
  assert.deepEqual(anterior(periodoDe('mes', '2026-03-31')), { tipo: 'mes', de: '2026-02-01', ate: '2026-02-28' });
  assert.deepEqual(periodoDe('ano', '2026-11-17'), { tipo: 'ano', de: '2026-01-01', ate: '2026-12-31' });
});
test('anterior e proximo são inversos, nos quatro tipos', () => {
  for (const tipo of TIPOS) {
    const p = periodoDe(tipo, '2026-03-01');
    assert.deepEqual(proximo(anterior(p)), p);
  }
});
test('rótulos', () => {
  assert.equal(rotulo(periodoDe('dia', '2026-11-17'), '2026-11-17'), 'hoje');
  assert.equal(rotulo(periodoDe('dia', '2026-11-16'), '2026-11-17'), 'ontem');
  assert.equal(rotulo(periodoDe('semana', '2026-11-17'), '2026-11-17'), '16 a 22 de novembro');
  assert.equal(rotulo(periodoDe('mes', '2026-11-17'), '2026-11-17'), 'novembro de 2026');
  assert.equal(rotulo(periodoDe('ano', '2026-11-17'), '2026-11-17'), '2026');
});
test('diasDe devolve todas as datas, e tipo desconhecido lança', () => {
  assert.equal(diasDe(periodoDe('mes', '2026-11-17')).length, 30);
  assert.throws(() => periodoDe('quinzena', '2026-11-17'), /tipo de período/);
});

test('contém os limites inclusivos e escolhe granularidade', () => { const p=periodoDe('mes','2026-11-17'); assert.equal(contem(p,'2026-11-01'),true); assert.equal(contem(p,'2026-11-30'),true); assert.equal(contem(p,'2026-12-01'),false); assert.deepEqual(TIPOS.map(granularidade),['dia','dia','dia','mes']); });
