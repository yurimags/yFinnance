import test from 'node:test';
import assert from 'node:assert/strict';
import { progressoOrcamento, recorrenciasDoMes, parcelasPorMes } from '../src/web/planos-dados.js';

test('Orçamento mede o gasto contra o disponível, com saldo acumulado', () => {
  assert.deepEqual(progressoOrcamento({
    orcado_centavos: 90000, disponivel_centavos: 100000, gasto_centavos: 75000, restante_centavos: 25000,
  }), { fracao: 0.75, estouro: 0 });
});

test('Orçamento distingue teto exato, zero sem gasto e estouro de um centavo', () => {
  const progresso = (limite, gasto) => progressoOrcamento({
    disponivel_centavos: limite, gasto_centavos: gasto, restante_centavos: limite - gasto,
  });
  assert.deepEqual(progresso(100000, 100000), { fracao: 1, estouro: 0 });
  assert.deepEqual(progresso(100000, 100001), { fracao: 1, estouro: 1 });
  assert.deepEqual(progresso(0, 0), { fracao: 0, estouro: 0 });
  assert.deepEqual(progresso(0, 150), { fracao: 1, estouro: 150 });
  assert.deepEqual(progresso(-100, 0), { fracao: 0, estouro: 100 });
});

test('Recorrências somam valores vinculados e as previsões restantes e excluem renda', () => {
  const assinaturas = [
    { assinatura_id: 1, tipo: 'despesa', ativa: 1, periodicidade: 'semanal' },
    { assinatura_id: 2, tipo: 'despesa', ativa: 1 },
    { assinatura_id: 3, tipo: 'renda', ativa: 1 },
    { assinatura_id: 4, tipo: 'despesa', ativa: 0 },
    { assinatura_id: 5, tipo: 'despesa', ativa: 0 },
  ];
  const projecoes = [
    { mes_referencia: '2026-12', itens: [
      { assinatura_id: 1, data_prevista: '2026-12-04', valor_centavos: -6000, vezes: 3 },
      { assinatura_id: 3, data_prevista: '2026-12-22', valor_centavos: 250000 },
    ] },
    { mes_referencia: '2027-01', itens: [
      { assinatura_id: 1, data_prevista: '2027-01-04', valor_centavos: -8000 },
      { assinatura_id: 2, data_prevista: '2027-01-15', valor_centavos: -4900 },
    ] },
  ];
  const linha = (id, data, valor) => ({ assinatura_id: id, data, valor_centavos: valor });
  const linhas = [
    linha(1, '2026-12-04', -1900), linha(1, '2026-12-11', -2000),
    linha(4, '2026-12-09', -2500), linha(5, '2026-11-09', -9000),
    linha(3, '2026-12-08', 250000), linha(null, '2026-12-10', -7000),
  ];
  const resultado = recorrenciasDoMes(assinaturas, projecoes, linhas, '2026-12-12');
  assert.equal(resultado.total, 12400);
  assert.deepEqual(resultado.itens.map(({ assinatura, vencimento, valorMes, previsaoSemData }) =>
    [assinatura.assinatura_id, vencimento, valorMes, previsaoSemData]),
  [[1, '2027-01-04', 9900, true], [2, '2027-01-15', 0, false], [4, null, 2500, false]]);
});

test('Recorrências apresentam vencimento do próprio dia e ausência de projeção futura', () => {
  const assinaturas = [
    { assinatura_id: 1, tipo: 'despesa', ativa: 1, periodicidade: 'semanal' },
    { assinatura_id: 2, tipo: 'despesa', ativa: 1 },
    { assinatura_id: 3, tipo: 'despesa', ativa: 1, data_fim: '2026-12-02' },
  ];
  const projecoes = [{ mes_referencia: '2026-12', itens: [
    { assinatura_id: 2, data_prevista: '2026-12-12', valor_centavos: -2900 },
  ] }];
  const { itens } = recorrenciasDoMes(assinaturas, projecoes, [], '2026-12-12');
  assert.deepEqual(itens.map(({ assinatura, vencimento }) => [assinatura.assinatura_id, vencimento]),
    [[2, '2026-12-12'], [1, null]]);
});

test('Parcelas preservam as datas e centavos do servidor e agrupam o futuro na virada do ano', () => {
  const parcela = (data, valor, n) => ({ data, valor_centavos: -valor, parcela_numero: n, parcela_total: 4 });
  const grupos = parcelasPorMes([
    { parcelamento_id: 7, descricao: 'Curso', parcelas: [
      parcela('2026-12-19', 1000, 1), parcela('2026-12-20', 1000, 2),
      parcela('2027-01-04', 1000, 3), parcela('2027-02-04', 1001, 4),
    ] },
    { parcelamento_id: 8, descricao: 'Celular', parcelas: [
      parcela('2027-01-02', 1200, 2), parcela('2026-12-29', 1800, 1),
    ] },
  ], '2026-12-20');
  assert.deepEqual(grupos.map(({ mes, total, itens }) => [mes, total, itens.map((i) =>
    [i.id, i.descricao, i.data, i.parcela_numero])]), [
    ['2026-12', 1800, [[8, 'Celular', '2026-12-29', 1]]],
    ['2027-01', 2200, [[8, 'Celular', '2027-01-02', 2], [7, 'Curso', '2027-01-04', 3]]],
    ['2027-02', 1001, [[7, 'Curso', '2027-02-04', 4]]],
  ]);
  assert.deepEqual(parcelasPorMes([], '2026-12-20'), []);
});

test('Cobrança vinculada em outro mês continua sendo o próximo vencimento', () => {
  const assinaturas = [{ assinatura_id: 1, tipo: 'despesa', ativa: 1 }];
  const projecoes = [{ mes_referencia: '2027-02', itens: [
    { assinatura_id: 1, data_prevista: '2027-02-28', valor_centavos: -5100 },
  ] }];
  const linhas = [
    { assinatura_id: 1, data: '2026-12-01', valor_centavos: -4900 },
    { assinatura_id: 1, data: '2027-01-28', valor_centavos: -5100 },
  ];
  const { itens, total } = recorrenciasDoMes(assinaturas, projecoes, linhas, '2026-12-12');
  assert.equal(total, 4900);
  assert.equal(itens[0].vencimento, '2027-01-28');
});
