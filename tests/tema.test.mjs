import test from 'node:test';
import assert from 'node:assert/strict';
import { lerPreferencia, aplicar } from '../src/web/tema.js';
test('quem nunca escolheu abre em claro', () => {
  assert.equal(lerPreferencia(null), 'claro');
  assert.equal(lerPreferencia(undefined), 'claro');
  assert.equal(lerPreferencia('roxo'), 'claro');
});
test('a escolha de antes é respeitada, e "auto" vira "sistema"', () => {
  assert.equal(lerPreferencia('escuro'), 'escuro');
  assert.equal(lerPreferencia('claro'), 'claro');
  assert.equal(lerPreferencia('auto'), 'sistema');
  assert.equal(lerPreferencia('sistema'), 'sistema');
});
test('aplicar grava data-tema', () => {
  const atributos = {};
  aplicar('escuro', { setAttribute: (n, v) => { atributos[n] = v; } });
  assert.deepEqual(atributos, { 'data-tema': 'escuro' });
});
