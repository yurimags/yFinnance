import test from 'node:test';
import assert from 'node:assert/strict';
import { periodoDe } from '../src/web/periodo.js';
import { completarSerie, seloDoPeriodo, mostrarSaldo, indicesDosRotulos } from '../src/web/resumo-dados.js';
import { indicesDosRotulos as daPeca } from '../src/web/pecas.js';

const ponto = (periodo, saidas, entradas = 0) => ({ periodo, entradas, saidas, resultado: entradas + saidas, quantidade: 1 });

test('completarSerie: mês preenche todos os dias, com fevereiro bissexto', () => {
  assert.equal(completarSerie(periodoDe('mes', '2028-02-10'), [], '2028-02-10').length, 29);
  assert.equal(completarSerie(periodoDe('mes', '2026-11-17'), [], '2026-11-17').length, 30);
  const dez = completarSerie(periodoDe('mes', '2026-12-05'), [ponto('2026-12-31', -700)], '2026-12-05');
  assert.equal(dez.length, 31);
  assert.deepEqual(dez.at(-1), { rotulo: '31', centavos: 700, hoje: false });
  assert.deepEqual(dez[4], { rotulo: '5', centavos: 0, hoje: true });
});

test('completarSerie: saída negativa vira barra positiva e entrada não conta', () => {
  const s = completarSerie(periodoDe('semana', '2026-11-17'), [ponto('2026-11-17', -2500, 9000)], '2026-11-17');
  assert.deepEqual(s.map((p) => p.rotulo), ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']);
  assert.deepEqual(s.map((p) => p.centavos), [0, 2500, 0, 0, 0, 0, 0]);
  assert.deepEqual(s.map((p) => p.hoje), [false, true, false, false, false, false, false]);
});

test('completarSerie: ano tem doze meses e dia não desenha gráfico', () => {
  const a = completarSerie(periodoDe('ano', '2026-11-17'), [ponto('2026-03', -100), ponto('2026-11', -300)], '2026-11-17');
  assert.equal(a.length, 12);
  assert.deepEqual(a.map((p) => p.centavos), [0, 0, 100, 0, 0, 0, 0, 0, 0, 0, 300, 0]);
  assert.equal(a[0].rotulo, 'jan');
  assert.equal(a[10].hoje, true);
  assert.deepEqual(completarSerie(periodoDe('dia', '2026-11-17'), [ponto('2026-11-17', -1)], '2026-11-17'), []);
});

test('completarSerie: gasto zero produz zeros', () => {
  const s = completarSerie(periodoDe('mes', '2026-11-17'), [ponto('2026-11-02', 0, 500)], '2026-11-17');
  assert.ok(s.every((p) => p.centavos === 0));
});

const orcamento = (restante, itens = 1) => ({
  situacao: { total_orcado_centavos: 100000, total_gasto_centavos: 1, total_restante_centavos: restante, itens: Array.from({ length: itens }, () => ({})) },
});

test('seloDoPeriodo: mês com orçamento usa o restante do servidor sem recalcular', () => {
  const mes = periodoDe('mes', '2026-11-17');
  assert.deepEqual(seloDoPeriodo({ periodo: mes, atual: 999999, anterior: 0, orcamento: orcamento(65270) }), { texto: 'Sobram R$ 652,70 do planejado', tom: 'bom' });
  assert.deepEqual(seloDoPeriodo({ periodo: mes, atual: 0, anterior: 0, orcamento: orcamento(-1050) }), { texto: 'Passou R$ 10,50 do planejado', tom: 'alerta' });
  assert.deepEqual(seloDoPeriodo({ periodo: mes, atual: 0, anterior: 0, orcamento: orcamento(0) }), { texto: 'Sobram R$ 0,00 do planejado', tom: 'bom' });
});

test('seloDoPeriodo: mês sem orçamento cadastrado compara com o mês anterior', () => {
  const mes = periodoDe('mes', '2026-11-17');
  assert.deepEqual(seloDoPeriodo({ periodo: mes, atual: 1000, anterior: 3000, orcamento: orcamento(5000, 0) }), { texto: 'R$ 20,00 a menos que no mês anterior', tom: 'bom' });
  assert.deepEqual(seloDoPeriodo({ periodo: mes, atual: 1000, anterior: 3000, orcamento: null }), { texto: 'R$ 20,00 a menos que no mês anterior', tom: 'bom' });
});

test('seloDoPeriodo: dia, semana e ano ignoram o orçamento mensal', () => {
  const o = orcamento(-99999);
  assert.deepEqual(seloDoPeriodo({ periodo: periodoDe('dia', '2026-11-17'), atual: 500, anterior: 200, orcamento: o }), { texto: 'R$ 3,00 a mais que no dia anterior', tom: 'neutro' });
  assert.deepEqual(seloDoPeriodo({ periodo: periodoDe('semana', '2026-11-17'), atual: 200, anterior: 500, orcamento: o }), { texto: 'R$ 3,00 a menos que na semana anterior', tom: 'bom' });
  assert.deepEqual(seloDoPeriodo({ periodo: periodoDe('ano', '2026-11-17'), atual: 700, anterior: 700, orcamento: o }), { texto: 'Mesmo gasto que no ano anterior', tom: 'neutro' });
});

test('mostrarSaldo: só quando o período contém hoje', () => {
  assert.equal(mostrarSaldo(periodoDe('mes', '2026-11-01'), '2026-11-17'), true);
  assert.equal(mostrarSaldo(periodoDe('mes', '2026-10-01'), '2026-11-17'), false);
  assert.equal(mostrarSaldo(periodoDe('dia', '2026-11-16'), '2026-11-17'), false);
  assert.equal(mostrarSaldo(periodoDe('ano', '2026-01-01'), '2026-11-17'), true);
});

test('indicesDosRotulos: no máximo sete, com o primeiro e o último', () => {
  assert.equal(indicesDosRotulos, daPeca);
  for (const n of [28, 29, 30, 31, 12]) {
    const i = indicesDosRotulos(n);
    assert.ok(i.length <= 7, `${n}: ${i}`);
    assert.equal(i[0], 0);
    assert.equal(i.at(-1), n - 1);
    assert.deepEqual(i, [...new Set(i)].sort((a, b) => a - b));
  }
  assert.deepEqual(indicesDosRotulos(31), [0, 5, 10, 15, 20, 25, 30]);
  assert.deepEqual(indicesDosRotulos(7), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(indicesDosRotulos(1), [0]);
  assert.deepEqual(indicesDosRotulos(0), []);
});
