import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoMigrado, fecharBanco, contaCorrente, lancar, servidorDeTeste } from './ajuda.mjs';
import * as parcelamentos from '../src/dominio/parcelamentos.mjs';

const entrada = (contaId, extra = {}) => ({
  descricao: 'Geladeira sintética', valor_total_centavos: -10001, numero_parcelas: 3,
  data_primeira_parcela: '2026-11-20', conta_id: contaId,
  categoria_id: null, contraparte: 'Loja sintética', metodo: 'debito', observacao: 'Entrega', tags: ['casa'],
  chave_idempotencia: 'pedido-sintetico-001', ...extra,
});

async function cenario(t) {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const conta = await contaCorrente(db, 'Conta sintética');
  return { db, contaId: conta.conta_id };
}

test('parcelamento concorrente com a mesma chave cria uma compra e replay preserva a resposta', async (t) => {
  const { db, contaId } = await cenario(t);
  const corpo = entrada(contaId);
  const respostas = await Promise.all(Array.from({ length: 3 }, () => parcelamentos.criar(db, corpo, { usuarioId: 1 })));
  assert.deepEqual(respostas[1], respostas[0]);
  assert.deepEqual(respostas[2], respostas[0]);
  assert.equal((await db.um('select count(*)::int as n from parcelamentos')).n, 1);
  assert.equal((await db.um('select count(*)::int as n from transacoes')).n, 3);
  await parcelamentos.atualizar(db, respostas[0].parcelamento_id, { descricao: 'Descrição posterior' });
  assert.deepEqual(await parcelamentos.criar(db, corpo, { usuarioId: 1 }), respostas[0]);
});

test('mesma chave com outro campo do pedido é conflito e não grava mais parcelas', async (t) => {
  const { db, contaId } = await cenario(t);
  const corpo = entrada(contaId);
  const anterior = await parcelamentos.criar(db, corpo, { usuarioId: 1 });
  for (const alteracao of [
    { conta_id: contaId + 1 }, { valor_total_centavos: -10002 }, { numero_parcelas: 4 },
    { data_primeira_parcela: '2026-12-20' }, { categoria_id: 99 }, { contraparte: 'Outra loja' },
    { metodo: 'pix' }, { observacao: 'Outra observação' }, { tags: ['outro'] }, { tipo: 'receita' },
  ]) {
    await assert.rejects(() => parcelamentos.criar(db, { ...corpo, ...alteracao }, { usuarioId: 1 }),
      (e) => e.status === 409 && e.campo === 'chave_idempotencia');
  }
  assert.equal((await db.um('select count(*)::int as n from transacoes')).n, 3);
  assert.deepEqual(await parcelamentos.criar(db, corpo, { usuarioId: 1 }), anterior);
});

test('chaves de parcelamento separam usuários, tenants e compras legítimas iguais', async (t) => {
  const a = await cenario(t);
  const b = await cenario(t);
  const p1 = await parcelamentos.criar(a.db, entrada(a.contaId), { usuarioId: 1 });
  const p2 = await parcelamentos.criar(a.db, entrada(a.contaId), { usuarioId: 2 });
  const p3 = await parcelamentos.criar(a.db, entrada(a.contaId, { chave_idempotencia: 'pedido-sintetico-002' }), { usuarioId: 1 });
  assert.notEqual(p1.parcelamento_id, p2.parcelamento_id);
  assert.notEqual(p1.parcelamento_id, p3.parcelamento_id);
  await parcelamentos.criar(b.db, entrada(b.contaId), { usuarioId: 1 });
  assert.equal((await b.db.um('select count(*)::int as n from parcelamentos')).n, 1);
});

test('falha do efeito desfaz reserva da chave e permite corrigir o pedido', async (t) => {
  const { db, contaId } = await cenario(t);
  await assert.rejects(() => parcelamentos.criar(db, entrada(contaId, { conta_id: 99999 }), { usuarioId: 1 }), /conta não encontrada/);
  const p = await parcelamentos.criar(db, entrada(contaId), { usuarioId: 1 });
  assert.equal(p.parcelas.length, 3);
});

test('parcelar original concorrentemente com chave não duplica e repete resposta após exclusão do original', async (t) => {
  const { db, contaId } = await cenario(t);
  const original = await lancar(db, contaId, '2026-11-20', 'Compra sintética', '-100,01');
  const opcoes = { numero_parcelas: 3, chave_idempotencia: 'converter-sintetico-001', usuarioId: 1 };
  const [a, b] = await Promise.all([
    parcelamentos.parcelar(db, original.transacao_id, opcoes), // await-ok: Promise.all aguarda as duas conversões concorrentes abaixo.
    parcelamentos.parcelar(db, original.transacao_id, opcoes), // await-ok: Promise.all aguarda o resultado, sem dispara-e-esquece.
  ]);
  assert.deepEqual(a, b);
  assert.equal((await db.um('select count(*)::int as n from transacoes')).n, 3);
  await assert.rejects(() => parcelamentos.parcelar(db, original.transacao_id, { ...opcoes, numero_parcelas: 4 }),
    (e) => e.status === 409);
});

test('duas conversões sem chave ou com chaves diferentes só consomem original uma vez', async (t) => {
  const { db, contaId } = await cenario(t);
  const original = await lancar(db, contaId, '2026-11-20', 'Compra concorrente', '-100,01');
  const resultados = await Promise.allSettled([
    parcelamentos.parcelar(db, original.transacao_id, { numero_parcelas: 3 }),
    parcelamentos.parcelar(db, original.transacao_id, { numero_parcelas: 3, chave_idempotencia: 'converter-sintetico-002' }),
  ]);
  assert.equal(resultados.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal((await db.um('select count(*)::int as n from parcelamentos')).n, 1);
});

test('HTTP de criação e conversão mantém a chave até o domínio', async (t) => {
  const s = await servidorDeTeste();
  t.after(() => s.fechar());
  const conta = await contaCorrente(s.db, 'Conta HTTP sintética');
  const corpo = entrada(conta.conta_id);
  const a = await s.pedir('/api/parcelamentos', { metodo: 'POST', corpo });
  const b = await s.pedir('/api/parcelamentos', { metodo: 'POST', corpo });
  assert.equal(a.status, 201);
  assert.deepEqual(b.corpo, a.corpo);
  const original = await lancar(s.db, conta.conta_id, '2026-11-20', 'Conversão HTTP', '-200,00');
  const url = `/api/transacoes/${original.transacao_id}/parcelar`;
  const opcoes = { metodo: 'POST', corpo: { numero_parcelas: 2, chave_idempotencia: 'converter-http-001' } };
  const c = await s.pedir(url, opcoes);
  const d = await s.pedir(url, opcoes);
  assert.equal(c.status, 201);
  assert.deepEqual(d.corpo, c.corpo);
});
