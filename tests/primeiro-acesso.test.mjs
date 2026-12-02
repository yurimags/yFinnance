import test from 'node:test';
import assert from 'node:assert/strict';
import { dadosPrimeiraConta, etapaInicial } from '../src/web/primeiro-acesso.js';

const ativa = { conta_id: 1, arquivada: 0 };
const arquivada = { conta_id: 2, arquivada: 1 };
const etapa = (guardada, contas = [], transacoes = 0) => etapaInicial({ guardada, contas, transacoes });

test('sem progresso, só dados de um assinante vazio iniciam o primeiro acesso', () => {
  assert.equal(etapa(null), 'conta');
  assert.equal(etapa('desconhecida'), 'conta');
  assert.equal(etapa(null, [ativa]), null);
  assert.equal(etapa(null, [arquivada]), null);
  assert.equal(etapa(null, [], 1), null);
  assert.equal(etapaInicial({ contas: [] }), null);
});

test('progresso retoma pela confirmação das contas e dos gastos no servidor', () => {
  assert.equal(etapa('conta'), 'conta');
  assert.equal(etapa('conta', [ativa]), 'gasto');
  assert.equal(etapa('conta', [arquivada]), 'conta');
  assert.equal(etapa('gasto'), 'gasto');
  assert.equal(etapa('gasto', [ativa]), 'gasto');
  assert.equal(etapa('gasto', [ativa], 1), 'whatsapp');
  assert.equal(etapa('whatsapp', [ativa], 1), 'whatsapp');
  assert.equal(etapa('concluido'), null);
});

test('primeira conta usa os campos da API, com saldo em centavos e data de hoje', () => {
  const hoje = '2026-12-02';
  assert.deepEqual(dadosPrimeiraConta('  Conta do dia a dia  ', '-1.250,30', hoje), {
    nome: 'Conta do dia a dia', tipo: 'conta_corrente', saldo_inicial_centavos: -125030, data_saldo_inicial: hoje, moeda: 'BRL',
  });
  assert.equal(dadosPrimeiraConta('Carteira', '0,00', hoje).saldo_inicial_centavos, 0);
  assert.throws(() => dadosPrimeiraConta('   ', '0,00', hoje), { campo: 'nome' });
  assert.throws(() => dadosPrimeiraConta('Carteira', '1,500', hoje), { campo: 'saldo_inicial_centavos' });
});
