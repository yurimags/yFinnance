/**
 * Portão 1b — datas (regra 6.8).
 *
 * O bug alvo: `new Date("2026-01-15")` é interpretado como UTC. Lido em
 * America/Sao_Paulo (UTC-3), `.getDate()` devolve 14. Um lançamento do dia 1º
 * cairia no mês anterior, e o fechamento do mês sairia errado em silêncio.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ehBissexto,
  ultimoDiaDoMes,
  ehDataISO,
  exigirDataISO,
  partes,
  montar,
  hojeISO,
  carimbo,
  somarDias,
  somarMeses,
  diffDias,
  comparar,
  ehAnterior,
  dentroDoIntervalo,
  mesDe,
  ehMesISO,
  primeiroDiaDoMes,
  ultimoDiaDoMesISO,
  somarMesesNoMes,
  formatarBR,
  deBR,
  diaDaSemana,
  nomeDoDia,
  ErroDeData,
} from '../src/core/datas.mjs';

test('AUSÊNCIA DE DESLOCAMENTO POR FUSO — o bug que a regra 6.8 proíbe', () => {
  // Prova de que a armadilha existe neste runtime:
  const armadilha = new Date('2026-01-15');
  assert.equal(armadilha.getUTCDate(), 15);

  // E prova de que as nossas funções não caem nela:
  assert.equal(formatarBR('2026-01-15'), '15/01/2026');
  assert.equal(partes('2026-01-15').dia, 15);
  assert.equal(mesDe('2026-01-01'), '2026-01', 'dia 1º NÃO pode cair no mês anterior');
  assert.equal(mesDe('2026-12-31'), '2026-12', 'dia 31 NÃO pode cair no mês seguinte');
  assert.equal(diaDaSemana('2026-01-15'), 4, '15/01/2026 é quinta');

  // Todos os dias 1º e últimos de mês de um ano inteiro, sem deslocar.
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0');
    assert.equal(mesDe(`2026-${mm}-01`), `2026-${mm}`);
    assert.equal(mesDe(ultimoDiaDoMesISO(`2026-${mm}`)), `2026-${mm}`);
  }
});

test('hojeISO usa o fuso de São Paulo, não o UTC', () => {
  // 01:30 UTC de 16/01 ainda é 15/01 às 22:30 em São Paulo.
  assert.equal(hojeISO(new Date('2026-01-16T01:30:00Z')), '2026-01-15');
  // 02:59 UTC de 01/03 ainda é 28/02 em São Paulo. Vira de mês E de ano fiscal.
  assert.equal(hojeISO(new Date('2026-03-01T02:59:00Z')), '2026-02-28');
  // 03:01 UTC já virou o dia em São Paulo.
  assert.equal(hojeISO(new Date('2026-01-16T03:01:00Z')), '2026-01-16');
  // Virada de ano.
  assert.equal(hojeISO(new Date('2027-01-01T02:00:00Z')), '2026-12-31');
  // E o formato é sempre válido.
  assert.ok(ehDataISO(hojeISO()));
});

test('carimbo de arquivo é local e ordenável', () => {
  const c = carimbo(new Date('2026-01-15T15:04:05Z'));
  assert.match(c, /^\d{8}-\d{6}$/);
  assert.equal(c, '20260115-120405', '15:04 UTC é 12:04 em São Paulo');
  // Ordem lexicográfica = ordem cronológica.
  const antes = carimbo(new Date('2026-01-15T10:00:00Z'));
  const depois = carimbo(new Date('2026-01-15T11:00:00Z'));
  assert.ok(antes < depois);
});

test('ano bissexto', () => {
  assert.equal(ehBissexto(2024), true);
  assert.equal(ehBissexto(2025), false);
  assert.equal(ehBissexto(2000), true, 'divisível por 400');
  assert.equal(ehBissexto(1900), false, 'divisível por 100 mas não por 400');
  assert.equal(ehBissexto(2100), false);
  assert.equal(ultimoDiaDoMes(2024, 2), 29);
  assert.equal(ultimoDiaDoMes(2025, 2), 28);
  assert.equal(ultimoDiaDoMes(2026, 1), 31);
  assert.equal(ultimoDiaDoMes(2026, 4), 30);
});

test('validação de data', () => {
  assert.equal(ehDataISO('2026-01-15'), true);
  assert.equal(ehDataISO('2024-02-29'), true);
  assert.equal(ehDataISO('2025-02-29'), false, '29/02 não existe em 2025');
  assert.equal(ehDataISO('2026-13-01'), false);
  assert.equal(ehDataISO('2026-04-31'), false, 'abril tem 30 dias');
  assert.equal(ehDataISO('2026-1-5'), false, 'exige zero à esquerda');
  assert.equal(ehDataISO('15/01/2026'), false);
  assert.equal(ehDataISO(''), false);
  assert.equal(ehDataISO(null), false);
  assert.equal(ehDataISO(20260115), false);
  assert.throws(() => exigirDataISO('2026-02-30'), ErroDeData);
  assert.throws(() => montar(2026, 2, 30), ErroDeData);
});

test('somarDias — virada de mês, de ano e bissexto', () => {
  assert.equal(somarDias('2026-01-31', 1), '2026-02-01');
  assert.equal(somarDias('2026-12-31', 1), '2027-01-01');
  assert.equal(somarDias('2027-01-01', -1), '2026-12-31');
  assert.equal(somarDias('2024-02-28', 1), '2024-02-29', '2024 é bissexto');
  assert.equal(somarDias('2025-02-28', 1), '2025-03-01');
  assert.equal(somarDias('2026-01-15', 0), '2026-01-15');
  assert.equal(somarDias('2026-01-15', 365), '2027-01-15');
  assert.equal(somarDias('2024-01-15', 366), '2025-01-15', 'ano bissexto tem 366');
});

test('somarDias percorre um ano inteiro sem pular nem repetir', () => {
  let d = '2024-01-01'; // bissexto de propósito
  const vistos = new Set();
  for (let i = 0; i < 366; i++) {
    assert.ok(!vistos.has(d), `data repetida: ${d}`);
    vistos.add(d);
    d = somarDias(d, 1);
  }
  assert.equal(d, '2025-01-01');
  assert.equal(vistos.size, 366);
});

test('somarMeses satura no fim do mês', () => {
  assert.equal(somarMeses('2026-01-31', 1), '2026-02-28');
  assert.equal(somarMeses('2024-01-31', 1), '2024-02-29');
  assert.equal(somarMeses('2026-01-31', 3), '2026-04-30');
  assert.equal(somarMeses('2026-03-31', -1), '2026-02-28');
  assert.equal(somarMeses('2026-12-15', 1), '2027-01-15');
  assert.equal(somarMeses('2026-01-15', -1), '2025-12-15');
  assert.equal(somarMeses('2026-01-15', 12), '2027-01-15');
  assert.equal(somarMeses('2026-06-15', 0), '2026-06-15');
});

test('somarMeses 12 vezes fecha o ano', () => {
  let d = '2026-01-15';
  for (let i = 0; i < 12; i++) d = somarMeses(d, 1);
  assert.equal(d, '2027-01-15');
});

test('diffDias', () => {
  assert.equal(diffDias('2026-01-01', '2026-01-31'), 30);
  assert.equal(diffDias('2026-01-31', '2026-01-01'), -30);
  assert.equal(diffDias('2026-01-15', '2026-01-15'), 0);
  assert.equal(diffDias('2026-12-31', '2027-01-01'), 1);
  assert.equal(diffDias('2024-01-01', '2025-01-01'), 366);
});

test('comparação e intervalo', () => {
  assert.equal(comparar('2026-01-01', '2026-01-02'), -1);
  assert.equal(comparar('2026-01-02', '2026-01-01'), 1);
  assert.equal(comparar('2026-01-01', '2026-01-01'), 0);
  assert.equal(ehAnterior('2026-01-01', '2026-02-01'), true);
  assert.equal(dentroDoIntervalo('2026-01-15', '2026-01-01', '2026-01-31'), true);
  assert.equal(dentroDoIntervalo('2026-01-01', '2026-01-01', '2026-01-31'), true, 'limite inclusivo');
  assert.equal(dentroDoIntervalo('2026-01-31', '2026-01-01', '2026-01-31'), true, 'limite inclusivo');
  assert.equal(dentroDoIntervalo('2026-02-01', '2026-01-01', '2026-01-31'), false);
});

test('mês de referência YYYY-MM', () => {
  assert.equal(ehMesISO('2026-01'), true);
  assert.equal(ehMesISO('2026-13'), false);
  assert.equal(ehMesISO('2026-1'), false);
  assert.equal(ehMesISO('2026-01-01'), false);
  assert.equal(mesDe('2026-01-15'), '2026-01');
  assert.equal(primeiroDiaDoMes('2026-02'), '2026-02-01');
  assert.equal(ultimoDiaDoMesISO('2026-02'), '2026-02-28');
  assert.equal(ultimoDiaDoMesISO('2024-02'), '2024-02-29');
  assert.equal(ultimoDiaDoMesISO('2026-12'), '2026-12-31');
  assert.equal(somarMesesNoMes('2026-12', 1), '2027-01', 'virada de ano');
  assert.equal(somarMesesNoMes('2026-01', -1), '2025-12');
  assert.equal(somarMesesNoMes('2026-01', 12), '2027-01');
});

test('apresentação pt-BR e ida e volta', () => {
  assert.equal(formatarBR('2026-01-05'), '05/01/2026');
  assert.equal(deBR('05/01/2026'), '2026-01-05');
  assert.equal(deBR('5/1/2026'), '2026-01-05', 'aceita sem zero à esquerda');
  assert.equal(deBR('  15/01/2026  '), '2026-01-15');
  assert.throws(() => deBR('2026-01-15'), ErroDeData);
  assert.throws(() => deBR('31/02/2026'), ErroDeData, '31/02 não existe');
  assert.throws(() => deBR('15-01-2026'), ErroDeData);

  let d = '2026-01-01';
  for (let i = 0; i < 400; i++) {
    assert.equal(deBR(formatarBR(d)), d);
    d = somarDias(d, 1);
  }
});

test('dia da semana — a semana começa domingo', () => {
  assert.equal(diaDaSemana('2026-08-06'), 4);
  assert.equal(nomeDoDia('2026-08-06'), 'quinta');
  assert.equal(nomeDoDia('2026-08-09'), 'domingo');
  assert.equal(diaDaSemana('2026-08-09'), 0, 'domingo é 0');
  assert.equal(nomeDoDia('2026-08-15'), 'sábado');
});
