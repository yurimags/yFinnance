/**
 * renda.test.mjs — salário e outras rendas recorrentes.
 *
 * A regra que este arquivo protege: **provisionar é seguro de repetir.** A
 * função roda a cada inicialização do app, então se ela criasse um lançamento
 * por execução, abrir o programa três vezes num dia triplicaria o salário.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoMigrado, fecharBanco, contaCorrente } from './ajuda.mjs';
import { paraCentavos } from '../src/core/money.mjs';
import * as assinaturas from '../src/dominio/assinaturas.mjs';
import * as transacoes from '../src/dominio/transacoes.mjs';
import { projetar as projetarFluxo } from '../src/dominio/fluxo.mjs';

const HOJE = '2026-03-20';

function comBanco(fn) {
  const db = bancoMigrado();
  try {
    return fn(db);
  } finally {
    fecharBanco(db);
  }
}

const salario = (db, contaId, extra = {}) => assinaturas.criar(db, {
  nome: 'Salário',
  conta_id: contaId,
  tipo: 'renda',
  valor_centavos: paraCentavos('4.500,00'),
  periodicidade: 'mensal',
  dia_cobranca: 5,
  data_inicio: '2026-01-05',
  ...extra,
});

// ---------------------------------------------------------------------------
// Sinal
// ---------------------------------------------------------------------------

test('renda é guardada POSITIVA, mesmo digitada sem sinal', () => comBanco((db) => {
  const cc = contaCorrente(db);
  const r = salario(db, cc.conta_id);
  assert.equal(r.valor_centavos, paraCentavos('4.500,00'));
  assert.equal(r.tipo, 'renda');
}));

test('assinatura continua negativa — o tipo é que manda no sinal', () => comBanco((db) => {
  const cc = contaCorrente(db);
  const a = assinaturas.criar(db, {
    nome: 'Streaming', conta_id: cc.conta_id, valor_centavos: paraCentavos('39,90'),
    periodicidade: 'mensal', dia_cobranca: 15, data_inicio: '2026-01-15',
  });
  assert.equal(a.valor_centavos, -paraCentavos('39,90'));
  assert.equal(a.tipo, 'despesa', 'o padrão preserva o comportamento de antes');
}));

test('renda cadastrada sem categoria NÃO vira despesa', () => comBanco((db) => {
  // O sinal poderia ter sido inferido da categoria; não foi, justamente porque
  // `categoria_id` é opcional. Sem tipo explícito, o salário entraria negativo
  // na projeção — o dinheiro chegando e DIMINUINDO o saldo previsto.
  const cc = contaCorrente(db);
  const r = salario(db, cc.conta_id, { categoria_id: null });
  assert.ok(r.valor_centavos > 0);
}));

// ---------------------------------------------------------------------------
// Projeção
// ---------------------------------------------------------------------------

test('a renda entra na projeção dos próximos meses como ENTRADA', () => comBanco((db) => {
  const cc = contaCorrente(db);
  const semRenda = projetarFluxo(db, { meses: 6, hoje: HOJE }).projecoes.at(-1).saldo_final_centavos;

  salario(db, cc.conta_id);
  const comRenda = projetarFluxo(db, { meses: 6, hoje: HOJE }).projecoes.at(-1).saldo_final_centavos;

  assert.ok(comRenda > semRenda, 'o saldo projetado tem de SUBIR ao cadastrar salário');
  // Seis meses à frente, com a renda começando em janeiro: o ganho é de vários
  // salários. A asserção é de ordem de grandeza, não do número exato — o
  // número exato é do teste de projeção, não deste.
  assert.ok(comRenda - semRenda >= paraCentavos('4.500,00'));
}));

// ---------------------------------------------------------------------------
// Provisionamento
// ---------------------------------------------------------------------------

test('sem lançar_automatico, provisionar não cria nada', () => comBanco((db) => {
  const cc = contaCorrente(db);
  salario(db, cc.conta_id);

  const r = assinaturas.provisionar(db, { hoje: HOJE });
  assert.equal(r.criadas, 0, 'o padrão continua sendo PROJETAR, não lançar');
  assert.equal(db.prepare('SELECT count(*) n FROM transacoes').get().n, 0);
}));

test('com lançar_automatico, cria o que já venceu', () => comBanco((db) => {
  const cc = contaCorrente(db);
  salario(db, cc.conta_id, { lancar_automatico: 1 });

  // Hoje é 20/03; a renda começou em 05/01. Com a janela de 3 meses, vencem
  // 05/01, 05/02 e 05/03.
  const r = assinaturas.provisionar(db, { hoje: HOJE });
  assert.equal(r.criadas, 3);

  const linhas = db.prepare('SELECT data, valor_centavos FROM transacoes ORDER BY data').all();
  assert.deepEqual(linhas.map((l) => l.data), ['2026-01-05', '2026-02-05', '2026-03-05']);
  assert.ok(linhas.every((l) => l.valor_centavos === paraCentavos('4.500,00')), 'entram como entrada');
}));

test('PROVISIONAR DUAS VEZES NÃO DUPLICA', () => comBanco((db) => {
  // É a garantia central: a função roda a cada abertura do app.
  const cc = contaCorrente(db);
  salario(db, cc.conta_id, { lancar_automatico: 1 });

  assert.equal(assinaturas.provisionar(db, { hoje: HOJE }).criadas, 3);
  assert.equal(assinaturas.provisionar(db, { hoje: HOJE }).criadas, 0, 'a segunda execução não cria nada');
  assert.equal(assinaturas.provisionar(db, { hoje: HOJE }).criadas, 0);

  assert.equal(db.prepare('SELECT count(*) n FROM transacoes').get().n, 3);
}));

test('nunca provisiona o FUTURO', () => comBanco((db) => {
  const cc = contaCorrente(db);
  // Recebe dia 28; hoje é 20. A parcela deste mês ainda não caiu.
  salario(db, cc.conta_id, { dia_cobranca: 28, data_inicio: '2026-03-01', lancar_automatico: 1 });

  const r = assinaturas.provisionar(db, { hoje: HOJE });
  assert.equal(r.criadas, 0, 'provisionar o futuro viraria saldo que ainda não existe');
}));

test('o lançamento provisionado aponta para a recorrência que o gerou', () => comBanco((db) => {
  const cc = contaCorrente(db);
  const s = salario(db, cc.conta_id, { lancar_automatico: 1 });
  assinaturas.provisionar(db, { hoje: HOJE });

  const t = db.prepare('SELECT * FROM transacoes ORDER BY data LIMIT 1').get();
  assert.equal(t.assinatura_id, s.assinatura_id, 'é o vínculo que permite detectar duplicata depois');
  assert.equal(t.origem, 'recorrencia');
  assert.match(t.observacao, /Provisionado automaticamente/);
}));

test('desligar a recorrência para de provisionar, sem apagar o que já entrou', () => comBanco((db) => {
  const cc = contaCorrente(db);
  const s = salario(db, cc.conta_id, { lancar_automatico: 1 });
  assinaturas.provisionar(db, { hoje: HOJE });
  assert.equal(db.prepare('SELECT count(*) n FROM transacoes').get().n, 3);

  assinaturas.atualizar(db, s.assinatura_id, { ativa: 0 });
  assert.equal(assinaturas.provisionar(db, { hoje: '2026-04-20' }).criadas, 0);
  assert.equal(db.prepare('SELECT count(*) n FROM transacoes').get().n, 3, 'o passado é histórico, não some');
}));

test('a janela retroativa limita o susto', () => comBanco((db) => {
  // Renda cadastrada com início de dois anos atrás não pode despejar 24
  // lançamentos de uma vez no saldo.
  const cc = contaCorrente(db);
  salario(db, cc.conta_id, { data_inicio: '2024-01-05', lancar_automatico: 1 });

  const r = assinaturas.provisionar(db, { hoje: HOJE });
  assert.ok(r.criadas <= 4, `criou ${r.criadas}; a janela padrão é de 3 meses retroativos`);
}));

test('o lançamento provisionado conta como entrada no resultado do mês', () => comBanco((db) => {
  const cc = contaCorrente(db);
  salario(db, cc.conta_id, { lancar_automatico: 1 });
  assinaturas.provisionar(db, { hoje: HOJE });

  const t = transacoes.totais(db, { mes: '2026-03' });
  assert.equal(t.entradas, paraCentavos('4.500,00'));
  assert.equal(t.saidas, 0);
}));
