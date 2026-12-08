import test from 'node:test';
import assert from 'node:assert/strict';
import { validarPlano } from '../src/dominio/plano-chat-financeiro.mjs';

const dia = '2028-03-01';
const periodo = (tipo, deslocamento = null, de = null, ate = null) => ({ tipo, deslocamento, de, ate });
const plano = (ajustes = {}) => ({
  acao: 'consulta', ferramenta: 'total', periodo: periodo('dia_relativo', -1), comparacao: null,
  categoria: null, destinatario: null, limite: null, continuar: false, motivo: null, ...ajustes,
});

test('resolve datas civis e valida comparações e limites escolhidos no plano', () => {
  const ontem = validarPlano(plano(), { dia }).chamada;
  assert.deepEqual([ontem.de, ontem.ate], ['2028-02-29', '2028-02-29']);
  const comparacao = validarPlano(plano({
    ferramenta: 'comparar', periodo: periodo('mes_relativo', -1), comparacao: periodo('mes_relativo', -2),
  }), { dia }).chamada;
  assert.deepEqual([comparacao.de, comparacao.ate, comparacao.deAnterior, comparacao.ateAnterior],
    ['2028-02-01', '2028-02-29', '2028-01-01', '2028-01-31']);
  const ranking = validarPlano(plano({ ferramenta: 'maiores', periodo: null }), { dia }).chamada;
  assert.deepEqual([ranking.de, ranking.ate, ranking.limite], [dia, dia, 5]);
});

test('continuação herda filtros do contexto e exige que haja uma consulta anterior', () => {
  const contexto = validarPlano(plano({ categoria: 'Mercado', periodo: periodo('mes_relativo', -1) }), { dia }).chamada;
  const dados = plano({ continuar: true, ferramenta: null, periodo: periodo('mes_anterior') });
  const anterior = validarPlano(dados, { dia, contexto }).chamada;
  assert.deepEqual([anterior.categoria, anterior.de, anterior.ate], ['Mercado', '2028-01-01', '2028-01-31']);
  assert.deepEqual(validarPlano(dados, { dia }), { acao: 'esclarecer', motivo: 'periodo' });
});

test('recusa campos de acesso e valida datas, janela máxima e limite do ranking', () => {
  assert.equal(validarPlano(plano({ tenant: 'outra-conta' }), { dia }), null);
  assert.equal(validarPlano(plano({ acao: 'consulta', ferramenta: 'excluir' }), { dia }), null);
  for (const ajustes of [
    { periodo: periodo('intervalo', null, '2028-02-30', dia) },
    { periodo: periodo('intervalo', null, '2020-01-01', dia) },
    { periodo: periodo('dia_relativo', 1) },
    { ferramenta: 'maiores', limite: 1000 },
    { ferramenta: 'comparar' },
  ]) {
    assert.equal(validarPlano(plano(ajustes), { dia })?.acao, 'esclarecer');
  }
});
