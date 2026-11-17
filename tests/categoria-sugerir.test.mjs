/**
 * GET /api/categorias/sugerir, pelo HTTP de verdade.
 *
 * A rota expõe o `categorizar()` que só o assistente usava, para a folha do +
 * sugerir a categoria enquanto a pessoa digita. É leitura pura: não aprende,
 * não grava auditoria e não enxerga o histórico de outro assinante.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { servidorDeTeste, categoriaPorNome } from './ajuda.mjs';

let a;
let b;

before(async () => {
  a = await servidorDeTeste();
  b = await servidorDeTeste();
});
after(async () => {
  await a?.fechar();
  await b?.fechar();
});

const sugerir = (srv, consulta, opcoes) => srv.pedir(`/api/categorias/sugerir?${new URLSearchParams(consulta)}`, opcoes);
const contagens = async (db) => ({
  aprendida: (await db.um('select count(*)::int as n from categorizacao_aprendida')).n,
  auditoria: (await db.um('select count(*)::int as n from audit_log')).n,
  transacoes: (await db.um('select count(*)::int as n from transacoes')).n,
  categorias: (await db.um('select count(*)::int as n from categorias')).n,
});

test('sem sessão responde 401', async () => {
  const r = await sugerir(a, { descricao: 'mercado' }, { semAuth: true });
  assert.equal(r.status, 401);
});

test('termo conhecido devolve a categoria do assinante, com nome', async () => {
  const mercado = await categoriaPorNome(a.db, 'Mercado');
  const r = await sugerir(a, { descricao: 'Supermercado do bairro' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo, { sugestao: { categoria_id: Number(mercado.categoria_id), nome: 'Mercado', motivo: 'palavra-chave', confianca: 60 } });
});

test('desconhecido e vazio devolvem nulo', async () => {
  for (const descricao of ['xpto qwerty', '', '   ']) {
    const r = await sugerir(a, { descricao });
    assert.equal(r.status, 200, descricao);
    assert.deepEqual(r.corpo, { sugestao: null }, descricao);
  }
  const semParametro = await a.pedir('/api/categorias/sugerir');
  assert.deepEqual([semParametro.status, semParametro.corpo], [200, { sugestao: null }]);
});

test('sentido incompatível não sugere receita para saída', async () => {
  assert.deepEqual((await sugerir(a, { descricao: 'salario de novembro' })).corpo, { sugestao: null });
  assert.deepEqual((await sugerir(a, { descricao: 'salario de novembro', sentido: 'saida' })).corpo, { sugestao: null });
  const entrada = await sugerir(a, { descricao: 'salario de novembro', sentido: 'entrada' });
  assert.equal(entrada.corpo.sugestao.nome, 'Salário');
});

test('categoria arquivada não é sugerida', async () => {
  const cat = await categoriaPorNome(b.db, 'Farmácia');
  await b.db.executar('update categorias set arquivada = 1 where categoria_id = $1', [cat.categoria_id]);
  try {
    assert.deepEqual((await sugerir(b, { descricao: 'farmacia da esquina' })).corpo, { sugestao: null });
  } finally {
    await b.db.executar('update categorias set arquivada = 0 where categoria_id = $1', [cat.categoria_id]);
  }
});

test('termo longo e sentido inválido dão 400', async () => {
  assert.equal((await sugerir(a, { descricao: 'm'.repeat(501) })).status, 400);
  assert.equal((await sugerir(a, { descricao: 'mercado', sentido: 'transferencia' })).status, 400);
  assert.equal((await sugerir(a, { descricao: 'mercado\u0007' })).status, 400);
});

test('consultar não grava nada', async () => {
  const antes = await contagens(a.db);
  for (const descricao of ['mercado', 'zorblax', 'uber para casa']) await sugerir(a, { descricao });
  assert.deepEqual(await contagens(a.db), antes);
});

test('o aprendizado de um assinante não aparece para outro', async () => {
  const delivery = await categoriaPorNome(a.db, 'Delivery');
  await a.db.executar('insert into categorizacao_aprendida (termo, categoria_id, acertos, atualizado_em) values ($1, $2, 1, now())', ['zorblax', delivery.categoria_id]);
  const deA = await sugerir(a, { descricao: 'Zorblax' });
  assert.deepEqual(deA.corpo.sugestao, { categoria_id: Number(delivery.categoria_id), nome: 'Delivery', motivo: 'aprendido', confianca: 95 });
  assert.deepEqual((await sugerir(b, { descricao: 'Zorblax' })).corpo, { sugestao: null });
});
