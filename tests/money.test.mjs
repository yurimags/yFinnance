/**
 * Portão 1a — aritmética monetária (regra 6.1).
 *
 * Se algum teste daqui cair, TODO número exibido pelo app está sob suspeita.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  paraCentavos,
  deReais,
  deCentavos,
  formatarBRL,
  semSimbolo,
  ratear,
  somar,
  ErroMonetario,
} from '../src/core/money.mjs';

test('paraCentavos — formato pt-BR', () => {
  assert.equal(paraCentavos('1.234,56'), 123456);
  assert.equal(paraCentavos('1234,56'), 123456);
  assert.equal(paraCentavos('0,01'), 1);
  assert.equal(paraCentavos('0,10'), 10);
  assert.equal(paraCentavos('0,1'), 10, '"0,1" é dez centavos, não um');
  assert.equal(paraCentavos('1.000.000,00'), 100000000);
  assert.equal(paraCentavos('999'), 99900);
});

test('paraCentavos — símbolo, espaço e espaço não separável', () => {
  assert.equal(paraCentavos('R$ 1.234,56'), 123456);
  assert.equal(paraCentavos('R$1.234,56'), 123456);
  assert.equal(paraCentavos('r$ 1.234,56'), 123456);
  assert.equal(paraCentavos('R$ 1.234,56'), 123456, 'NBSP aparece em PDF e em HTML colado');
  assert.equal(paraCentavos('  1.234,56  '), 123456);
});

test('paraCentavos — negativos em todas as convenções de extrato', () => {
  assert.equal(paraCentavos('-1.234,56'), -123456);
  assert.equal(paraCentavos('(1.234,56)'), -123456, 'parênteses = negativo em relatório contábil');
  assert.equal(paraCentavos('(R$ 1.234,56)'), -123456);
  assert.equal(paraCentavos('R$ -1.234,56'), -123456);
  assert.equal(paraCentavos('- R$ 1.234,56'), -123456);
  assert.equal(paraCentavos('+1.234,56'), 123456);
  assert.equal(paraCentavos('-0,01'), -1);
});

test('paraCentavos — formato en (CSV exportado em locale errado)', () => {
  assert.equal(paraCentavos('1,234.56'), 123456);
  assert.equal(paraCentavos('1234.56'), 123456);
  assert.equal(paraCentavos('1,234,567.89'), 123456789);
  assert.equal(paraCentavos('12.5'), 1250, '"12.5" é doze reais e cinquenta');
});

test('paraCentavos — ponto com 3 dígitos é milhar pt-BR', () => {
  assert.equal(paraCentavos('1.500'), 150000);
  assert.equal(paraCentavos('12.345'), 1234500);
});

test('paraCentavos — ABORTA no ambíguo em vez de chutar', () => {
  // "1,500": 1500 em en-US ou 1,5 em pt-BR. Adivinhar aqui erra por 1000x.
  assert.throws(() => paraCentavos('1,500'), ErroMonetario);
  // Parte inteira "0" seguida de separador: quase certamente decimais.
  assert.throws(() => paraCentavos('0.500'), ErroMonetario);
  // Mais de 2 casas decimais não é dinheiro em BRL.
  assert.throws(() => paraCentavos('1,2345'), ErroMonetario);
  assert.throws(() => paraCentavos('1.2345'), ErroMonetario);
  // Grupo de milhar malformado.
  assert.throws(() => paraCentavos('1.23.456,78'), ErroMonetario);
  assert.throws(() => paraCentavos('12.34,56'), ErroMonetario);
});

test('paraCentavos — entrada inválida', () => {
  assert.throws(() => paraCentavos(''), ErroMonetario);
  assert.throws(() => paraCentavos('   '), ErroMonetario);
  assert.throws(() => paraCentavos('abc'), ErroMonetario);
  assert.throws(() => paraCentavos('R$'), ErroMonetario);
  assert.throws(() => paraCentavos('1,'), ErroMonetario);
  assert.throws(() => paraCentavos(null), ErroMonetario);
  assert.throws(() => paraCentavos(undefined), ErroMonetario);
});

test('paraCentavos — RECUSA número, porque o fator 100 seria um chute', () => {
  // 1234 é "1234 reais" ou "1234 centavos"? Não há resposta correta.
  assert.throws(() => paraCentavos(1234), ErroMonetario);
  assert.throws(() => paraCentavos(12.34), ErroMonetario);
});

test('paraCentavos — nunca passa por float', () => {
  // 0,1 + 0,2 em float dá 0.30000000000000004. Aqui tem de fechar exato.
  assert.equal(paraCentavos('0,10') + paraCentavos('0,20'), paraCentavos('0,30'));
  // O clássico: 8,15 * 100 em float dá 814.9999999999999.
  assert.equal(paraCentavos('8,15'), 815);
  assert.equal(paraCentavos('1,05'), 105);
  assert.equal(paraCentavos('29,97'), 2997);
  for (let c = 0; c <= 99; c++) {
    const texto = `1,${String(c).padStart(2, '0')}`;
    assert.equal(paraCentavos(texto), 100 + c, `falhou em ${texto}`);
  }
});

test('deReais e deCentavos', () => {
  assert.equal(deReais(10), 1000);
  assert.equal(deReais(-10), -1000);
  assert.equal(deReais(0), 0);
  assert.throws(() => deReais(10.5), ErroMonetario);
  assert.equal(deCentavos(1234), 1234);
  assert.throws(() => deCentavos(12.5), ErroMonetario);
});

test('formatarBRL', () => {
  assert.equal(formatarBRL(123456), 'R$ 1.234,56');
  assert.equal(formatarBRL(-123456), '-R$ 1.234,56');
  assert.equal(formatarBRL(0), 'R$ 0,00');
  assert.equal(formatarBRL(1), 'R$ 0,01');
  assert.equal(formatarBRL(-1), '-R$ 0,01');
  assert.equal(formatarBRL(100), 'R$ 1,00');
  assert.equal(formatarBRL(100000000), 'R$ 1.000.000,00');
  assert.equal(formatarBRL(99), 'R$ 0,99');
  assert.equal(semSimbolo(123456), '1.234,56');
  assert.throws(() => formatarBRL(12.5), ErroMonetario);
});

test('formatarBRL e paraCentavos são inversos', () => {
  const casos = [0, 1, 99, 100, 12345, -12345, 1, -1, 100000000, 999999999];
  for (const c of casos) {
    assert.equal(paraCentavos(formatarBRL(c)), c, `ida e volta falhou em ${c}`);
  }
});

test('ratear — o caso do briefing', () => {
  assert.deepEqual(ratear(10000, 3), [3333, 3333, 3334]);
  assert.equal(ratear(10000, 3).reduce((a, b) => a + b, 0), 10000);
});

test('ratear — soma SEMPRE fecha exata', () => {
  for (let total = -500; total <= 500; total++) {
    for (let n = 1; n <= 12; n++) {
      const partes = ratear(total, n);
      assert.equal(partes.length, n);
      assert.equal(
        partes.reduce((a, b) => a + b, 0),
        total,
        `ratear(${total}, ${n}) não fechou`,
      );
      for (const p of partes) assert.ok(Number.isInteger(p), 'parte não inteira');
    }
  }
});

test('ratear — resto vai para as últimas parcelas (secao 6.5)', () => {
  assert.deepEqual(ratear(100, 3), [33, 33, 34]);
  assert.deepEqual(ratear(101, 3), [33, 34, 34]);
  assert.deepEqual(ratear(100, 3, { resto: 'primeiras' }), [34, 33, 33]);
});

test('ratear — negativos são simétricos', () => {
  assert.deepEqual(ratear(-10000, 3), [-3333, -3333, -3334]);
  assert.deepEqual(
    ratear(-100, 3),
    ratear(100, 3).map((x) => -x),
  );
});

test('ratear — divisão exata não inventa resto', () => {
  assert.deepEqual(ratear(9000, 3), [3000, 3000, 3000]);
  assert.deepEqual(ratear(0, 5), [0, 0, 0, 0, 0]);
  assert.deepEqual(ratear(1200, 12), Array(12).fill(100));
});

test('ratear — parâmetro inválido', () => {
  assert.throws(() => ratear(100, 0), ErroMonetario);
  assert.throws(() => ratear(100, -1), ErroMonetario);
  assert.throws(() => ratear(100, 2.5), ErroMonetario);
  assert.throws(() => ratear(100.5, 2), ErroMonetario);
  assert.throws(() => ratear(100, 3, { resto: 'meio' }), ErroMonetario);
});

test('somar — detecta estouro em vez de perder precisão', () => {
  assert.equal(somar(100, 200, -50), 250);
  assert.equal(somar(), 0);
  assert.throws(() => somar(Number.MAX_SAFE_INTEGER, 10), ErroMonetario);
  assert.throws(() => somar(1.5), ErroMonetario);
});

test('parcelamento de fatura: 12x de um total quebrado', () => {
  // Cenário real: R$ 1.999,99 em 12x. A soma das parcelas TEM de dar o total.
  const total = paraCentavos('1.999,99');
  const parcelas = ratear(total, 12);
  assert.equal(parcelas.reduce((a, b) => a + b, 0), total);
  assert.equal(formatarBRL(parcelas[0]), 'R$ 166,66');
  assert.equal(formatarBRL(parcelas[11]), 'R$ 166,67');
});
