import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoMigrado, fecharBanco, contaCorrente } from './ajuda.mjs';
import { criar } from '../src/dominio/transacoes.mjs';
import { conferir, resolver, saldoCalculado, porId } from '../src/dominio/reconciliacao.mjs';
import pg from 'pg';
import process from 'node:process';
import { abrir, transacao } from '../src/core/banco.mjs';

const DATA = '2026-12-07';
async function cenario(fn) {
  const db = await bancoMigrado();
  try {
    const conta = await contaCorrente(db, 'Conta sintética');
    const rec = await conferir(db, { contaId: conta.conta_id, data: DATA, saldoInformadoCentavos: 10000 });
    const lancar = (valor) => criar(db, { conta_id: conta.conta_id, data: DATA, valor_centavos: valor,
      descricao: 'Depósito sintético' });
    await fn({ db, conta, rec, lancar });
  } finally { await fecharBanco(db); }
}

test('A4-08: conciliar recusa diferença corrente e não marca lançamento ou resolução', async () => {
  await cenario(async ({ db, rec, lancar }) => {
    const t = await lancar(1000);
    await assert.rejects(resolver(db, rec.reconciliacao_id, { modo: 'conciliar', transacaoIds: [t.transacao_id] }),
      (e) => e.status === 409);
    assert.equal((await porId(db, rec.reconciliacao_id)).resolvida, 0);
    assert.equal((await db.um('select conciliado from transacoes where transacao_id=$1', [t.transacao_id])).conciliado, 0);
  });
});

test('A4-08: ajuste usa diferença restante depois de novos lançamentos, sem repetir delta antigo', async () => {
  await cenario(async ({ db, conta, rec, lancar }) => {
    await lancar(7000);
    const r = await resolver(db, rec.reconciliacao_id, { modo: 'ajustar' });
    assert.equal(Number((await db.um('select valor_centavos from transacoes where transacao_id=$1', [r.ajuste_transacao_id])).valor_centavos), 3000);
    assert.equal(await saldoCalculado(db, conta.conta_id, DATA), 10000);
  });
});

test('A4-08: saldo corrigido não aceita ajuste e pode ser conciliado sem lançamento novo', async () => {
  await cenario(async ({ db, rec, lancar }) => {
    const t = await lancar(10000);
    await assert.rejects(resolver(db, rec.reconciliacao_id, { modo: 'ajustar' }), (e) => e.status === 409);
    assert.equal((await db.um('select count(*)::int n from transacoes')).n, 1);
    const r = await resolver(db, rec.reconciliacao_id, { modo: 'conciliar', transacaoIds: [t.transacao_id] });
    assert.equal(r.conciliadas, 1);
    assert.equal((await porId(db, rec.reconciliacao_id)).resolvida, 1);
  });
});

test('A7-03: duas resoluções concorrentes criam um ajuste e a outra leva409', async () => {
  await cenario(async ({ db, conta, rec }) => {
    const rs = await Promise.allSettled([resolver(db, rec.reconciliacao_id, { modo: 'ajustar' }),
      resolver(db, rec.reconciliacao_id, { modo: 'ajustar' })]);
    assert.equal(rs.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(rs.find((r) => r.status === 'rejected')?.reason.status, 409);
    assert.equal((await db.um('select count(*)::int n from transacoes')).n, 1);
    assert.equal(await saldoCalculado(db, conta.conta_id, DATA), 10000);

    // Um escritor normal já em voo não pode ser omitido da análise corrente.
    // Pool separado permite concorrência real mesmo com max=1 na fixture padrão.
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 3 });
    const paralelo = abrir(db.schema, { pool });
    let liberarEscritor;
    let avisarInsercao;
    const inserido = new Promise((r) => { avisarInsercao = r; });
    const liberar = new Promise((r) => { liberarEscritor = r; });
    let escritor;
    try {
      const proxima = await conferir(paralelo, { contaId: conta.conta_id, data: DATA, saldoInformadoCentavos: 20000 });
      escritor = transacao(paralelo, async (b) => { // await-ok: retida para sobrepor a reconciliação, aguardada após liberarEscritor e no finally.
        await criar(b, { conta_id: conta.conta_id, data: DATA, valor_centavos: 3000, descricao: 'Depósito concorrente' });
        avisarInsercao();
        await liberar;
      });
      await inserido;
      await assert.rejects(resolver(paralelo, proxima.reconciliacao_id, { modo: 'ajustar' }), (e) => e.status === 503);
      assert.equal((await porId(paralelo, proxima.reconciliacao_id)).resolvida, 0);
      liberarEscritor(); await escritor;
      const atual = await resolver(paralelo, proxima.reconciliacao_id, { modo: 'ajustar' });
      assert.equal(Number((await paralelo.um('select valor_centavos from transacoes where transacao_id=$1', [atual.ajuste_transacao_id])).valor_centavos), 7000);
      assert.equal(await saldoCalculado(paralelo, conta.conta_id, DATA), 20000);
    } finally {
      liberarEscritor();
      await escritor;
      await pool.end();
    }
  });
});

test('ignorar conserva a diferença registrada e não altera o extrato', async () => {
  await cenario(async ({ db, rec, conta }) => {
    await resolver(db, rec.reconciliacao_id, { modo: 'ignorar', observacao: 'Revisar depois' });
    const depois = await porId(db, rec.reconciliacao_id);
    assert.equal(depois.resolvida, 1);
    assert.equal(depois.delta_centavos, rec.delta_centavos);
    assert.equal(depois.observacao, 'Revisar depois');
    assert.equal(await saldoCalculado(db, conta.conta_id, DATA), 0);
  });
});
