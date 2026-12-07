/**
 * renda.test.mjs — salário e outras rendas recorrentes.
 *
 * A regra que este arquivo protege: **provisionar é seguro de repetir.** A
 * função roda a cada inicialização do app, então se ela criasse um lançamento
 * por execução, abrir o programa três vezes num dia triplicaria o salário.
 *
 * ## ⛔ O QUE MUDOU COM O POSTGRES
 *
 * `bancoMigrado()` é async e cria um SCHEMA temporário no banco de
 * desenvolvimento; `fecharBanco()` o DERRUBA. O `finally` de `comBanco` é o que
 * garante que ele caia inclusive quando o teste falha — um `drop schema` que
 * não roda deixa lixo no banco compartilhado.
 *
 * ⚠️ E as consultas cruas desta suíte leem `bigint`, que o `pg` devolve como
 * STRING (armadilha 52). `assert.ok(l.valor_centavos === 450000)` seria FALSO
 * para sempre com `"450000"` do lado esquerdo — e um teste que compara
 * identidade com o tipo errado fica vermelho por motivo nenhum, ou (pior) verde
 * quando a asserção é de desigualdade. Por isso o `Number()` explícito onde a
 * suíte fala com o banco sem passar pelo domínio.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoMigrado, fecharBanco, contaCorrente } from './ajuda.mjs';
import { paraCentavos } from '../src/core/money.mjs';
import * as assinaturas from '../src/dominio/assinaturas.mjs';
import * as transacoes from '../src/dominio/transacoes.mjs';
import { projetar as projetarFluxo } from '../src/dominio/fluxo.mjs';

const HOJE = '2026-03-20';

async function comBanco(fn) {
  const db = await bancoMigrado();
  try {
    return await fn(db);
  } finally {
    // ⛔ Derruba o schema temporário SEMPRE, inclusive no caminho de erro.
    await fecharBanco(db);
  }
}

/** Quantos lançamentos existem. `count(*)::int` para não voltar string. */
const contarTransacoes = async (db) => (await db.um('select count(*)::int as n from transacoes')).n;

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

test('renda é guardada POSITIVA, mesmo digitada sem sinal', () => comBanco(async (db) => {
  const cc = await contaCorrente(db);
  const r = await salario(db, cc.conta_id);
  assert.equal(r.valor_centavos, paraCentavos('4.500,00'));
  assert.equal(r.tipo, 'renda');
}));

test('assinatura continua negativa — o tipo é que manda no sinal', () => comBanco(async (db) => {
  const cc = await contaCorrente(db);
  const a = await assinaturas.criar(db, {
    nome: 'Streaming', conta_id: cc.conta_id, valor_centavos: paraCentavos('39,90'),
    periodicidade: 'mensal', dia_cobranca: 15, data_inicio: '2026-01-15',
  });
  assert.equal(a.valor_centavos, -paraCentavos('39,90'));
  assert.equal(a.tipo, 'despesa', 'o padrão preserva o comportamento de antes');
}));

test('renda cadastrada sem categoria NÃO vira despesa', () => comBanco(async (db) => {
  // O sinal poderia ter sido inferido da categoria; não foi, justamente porque
  // `categoria_id` é opcional. Sem tipo explícito, o salário entraria negativo
  // na projeção — o dinheiro chegando e DIMINUINDO o saldo previsto.
  const cc = await contaCorrente(db);
  const r = await salario(db, cc.conta_id, { categoria_id: null });
  assert.ok(r.valor_centavos > 0);
}));

// ---------------------------------------------------------------------------
// Projeção
// ---------------------------------------------------------------------------

test('a renda entra na projeção dos próximos meses como ENTRADA', () => comBanco(async (db) => {
  const cc = await contaCorrente(db);
  const semRenda = (await projetarFluxo(db, { meses: 6, hoje: HOJE })).projecoes.at(-1).saldo_final_centavos;

  await salario(db, cc.conta_id);
  const comRenda = (await projetarFluxo(db, { meses: 6, hoje: HOJE })).projecoes.at(-1).saldo_final_centavos;

  assert.ok(comRenda > semRenda, 'o saldo projetado tem de SUBIR ao cadastrar salário');
  // Seis meses à frente, com a renda começando em janeiro: o ganho é de vários
  // salários. A asserção é de ordem de grandeza, não do número exato — o
  // número exato é do teste de projeção, não deste.
  assert.ok(comRenda - semRenda >= paraCentavos('4.500,00'));
}));

// ---------------------------------------------------------------------------
// Provisionamento
// ---------------------------------------------------------------------------

test('sem lançar_automatico, provisionar não cria nada', () => comBanco(async (db) => {
  const cc = await contaCorrente(db);
  await salario(db, cc.conta_id);

  const r = await assinaturas.provisionar(db, { hoje: HOJE });
  assert.equal(r.criadas, 0, 'o padrão continua sendo PROJETAR, não lançar');
  assert.equal(await contarTransacoes(db), 0);
}));

test('com lançar_automatico, cria o que já venceu', () => comBanco(async (db) => {
  const cc = await contaCorrente(db);
  await salario(db, cc.conta_id, { lancar_automatico: 1 });

  // Hoje é 20/03; a renda começou em 05/01. Com a janela de 3 meses, vencem
  // 05/01, 05/02 e 05/03.
  const r = await assinaturas.provisionar(db, { hoje: HOJE });
  assert.equal(r.criadas, 3);

  const linhas = await db.todos('select data, valor_centavos from transacoes order by data');
  assert.deepEqual(linhas.map((l) => l.data), ['2026-01-05', '2026-02-05', '2026-03-05']);
  // `valor_centavos` é `bigint`: sem o `Number()`, o `===` compararia
  // `"450000"` com `450000` e seria falso nas três linhas.
  assert.ok(linhas.every((l) => Number(l.valor_centavos) === paraCentavos('4.500,00')), 'entram como entrada');
}));

test('PROVISIONAR DUAS VEZES NÃO DUPLICA', () => comBanco(async (db) => {
  // É a garantia central: a função roda a cada abertura do app.
  const cc = await contaCorrente(db);
  await salario(db, cc.conta_id, { lancar_automatico: 1 });

  assert.equal((await assinaturas.provisionar(db, { hoje: HOJE })).criadas, 3);
  assert.equal((await assinaturas.provisionar(db, { hoje: HOJE })).criadas, 0, 'a segunda execução não cria nada');
  assert.equal((await assinaturas.provisionar(db, { hoje: HOJE })).criadas, 0);

  assert.equal(await contarTransacoes(db), 3);
}));

test('nunca provisiona o FUTURO', () => comBanco(async (db) => {
  const cc = await contaCorrente(db);
  // Recebe dia 28; hoje é 20. A parcela deste mês ainda não caiu.
  await salario(db, cc.conta_id, { dia_cobranca: 28, data_inicio: '2026-03-01', lancar_automatico: 1 });

  const r = await assinaturas.provisionar(db, { hoje: HOJE });
  assert.equal(r.criadas, 0, 'provisionar o futuro viraria saldo que ainda não existe');
}));

test('o lançamento provisionado aponta para a recorrência que o gerou', () => comBanco(async (db) => {
  const cc = await contaCorrente(db);
  const s = await salario(db, cc.conta_id, { lancar_automatico: 1 });
  await assinaturas.provisionar(db, { hoje: HOJE });

  const t = await db.um('select * from transacoes order by data limit 1');
  // `assinatura_id` sai da consulta CRUA, isto é, `bigint`, isto é string; do
  // outro lado, `s.assinatura_id` já passou pela borda do domínio e é número.
  assert.equal(Number(t.assinatura_id), s.assinatura_id, 'é o vínculo que permite detectar duplicata depois');
  assert.equal(t.origem, 'recorrencia');
  assert.match(t.observacao, /Provisionado automaticamente/);
}));

test('desligar a recorrência para de provisionar, sem apagar o que já entrou', () => comBanco(async (db) => {
  const cc = await contaCorrente(db);
  const s = await salario(db, cc.conta_id, { lancar_automatico: 1 });
  await assinaturas.provisionar(db, { hoje: HOJE });
  assert.equal(await contarTransacoes(db), 3);

  await assinaturas.atualizar(db, s.assinatura_id, { ativa: 0 });
  assert.equal((await assinaturas.provisionar(db, { hoje: '2026-04-20' })).criadas, 0);
  assert.equal(await contarTransacoes(db), 3, 'o passado é histórico, não some');
}));

test('a janela retroativa limita o susto', () => comBanco(async (db) => {
  // Renda cadastrada com início de dois anos atrás não pode despejar 24
  // lançamentos de uma vez no saldo.
  const cc = await contaCorrente(db);
  await salario(db, cc.conta_id, { data_inicio: '2024-01-05', lancar_automatico: 1 });

  const r = await assinaturas.provisionar(db, { hoje: HOJE });
  assert.equal(r.criadas, 4, 'três meses retroativos mais o mês atual precisam ser provisionados');
  const linhas = await db.todos('select data, valor_centavos from transacoes order by data');
  assert.deepEqual(linhas.map(l => ({ data: l.data, valor_centavos: Number(l.valor_centavos) })), [
    { data: '2025-12-05', valor_centavos: 450000 },
    { data: '2026-01-05', valor_centavos: 450000 },
    { data: '2026-02-05', valor_centavos: 450000 },
    { data: '2026-03-05', valor_centavos: 450000 },
  ]);
}));

test('o lançamento provisionado conta como entrada no resultado do mês', () => comBanco(async (db) => {
  const cc = await contaCorrente(db);
  await salario(db, cc.conta_id, { lancar_automatico: 1 });
  await assinaturas.provisionar(db, { hoje: HOJE });

  const t = await transacoes.totais(db, { mes: '2026-03' });
  assert.equal(t.entradas, paraCentavos('4.500,00'));
  assert.equal(t.saidas, 0);
}));
