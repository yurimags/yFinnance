import test from 'node:test';
import assert from 'node:assert/strict';
import { alturasDasBarras, partirValor, siglaDe, indicesDosRotulos } from '../src/web/pecas.js';

test('formatarUsoOrcamento preserva excesso acima de 100% e uma casa decimal', async () => {
  const { formatarUsoOrcamento } = await import('../src/web/pecas.js');
  assert.equal(typeof formatarUsoOrcamento, 'function');
  assert.equal(formatarUsoOrcamento(1.125), '112,5%');
  assert.equal(formatarUsoOrcamento(1.25), '125%');
  assert.equal(formatarUsoOrcamento(0.4326), '43,3%');
  assert.equal(formatarUsoOrcamento(0), '0%');
});
test('alturasDasBarras: a maior é 100 e as outras são proporcionais', () => {
  assert.deepEqual(alturasDasBarras([50, 100, 0, 25]), [50, 100, 0, 25]);
  assert.deepEqual(alturasDasBarras([0, 0]), [0, 0]);
  assert.deepEqual(alturasDasBarras([]), []);
  assert.deepEqual(alturasDasBarras([-300, 100]), [100, 33]);
});
test('partirValor separa inteiro e centavos, com milhar', () => {
  assert.deepEqual(partirValor(284730), { inteiro: '2.847', centavos: '30', negativo: false });
  assert.deepEqual(partirValor(-125000000), { inteiro: '1.250.000', centavos: '00', negativo: true });
  assert.deepEqual(partirValor(5), { inteiro: '0', centavos: '05', negativo: false });
});
test('siglaDe', () => {
  assert.equal(siglaDe('gasolina'), 'Ga');
  assert.equal(siglaDe('  Mercado do bairro'), 'Me');
  assert.equal(siglaDe(''), '··');
  assert.equal(siglaDe('Água'), 'Ág');
});
test('indicesDosRotulos não deixa o penúltimo rótulo colado ao último', () => {
  assert.deepEqual(indicesDosRotulos(29), [0, 5, 10, 15, 20, 28]);
  assert.deepEqual(indicesDosRotulos(12), [0, 2, 4, 6, 8, 11]);
  assert.deepEqual(indicesDosRotulos(31, 4), [0, 10, 20, 30]);
});
