import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { bancoMigrado, fecharBanco, contaCorrente } from './ajuda.mjs';
import { abrir, transacao } from '../src/core/banco.mjs';
import { criar, atualizar } from '../src/dominio/transacoes.mjs';
import { parcelar } from '../src/dominio/parcelamentos.mjs';

test('parcelar e editar usam a mesma ordem de locks e concluem sem deadlock', async () => {
  const db = await bancoMigrado();
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 3 });
  const paralelo = abrir(db.schema, { pool });
  let liberarEditor;
  const portao = new Promise((resolve) => { liberarEditor = resolve; });
  let resultados;
  try {
    const conta = await contaCorrente(db, 'Conta concorrente sintética');
    const original = await criar(db, { conta_id: conta.conta_id, data: '2026-12-07', descricao: 'Compra concorrente sintética', valor_centavos: -9000 });
    let avisarEditor;
    const pronto = new Promise((resolve) => { avisarEditor = resolve; });
    const editor = transacao(paralelo, async (b) => { // await-ok: sobreposição controlada, aguardada em resultados e no finally.
      await b.um("select pg_advisory_xact_lock(hashtextextended(current_schema() || ':transacao:' || $1, 0))", [String(original.transacao_id)]);
      avisarEditor((await b.um('select pg_backend_pid() as pid')).pid);
      await portao;
      return atualizar(b, original.transacao_id, { observacao: 'Editada antes de parcelar' });
    });
    const pid = await pronto;
    const conversao = parcelar(paralelo, original.transacao_id, { numero_parcelas: 3 }); // await-ok: aguardada imediatamente em Promise.allSettled, sem rejeição solta.
    resultados = Promise.allSettled([editor, conversao]);

    // A edição só avança quando o PG confirma que a conversão aguarda o lock
    // do editor. A ordem é determinada pelo banco, nunca por sleep/scheduling.
    const limiteDeObservacao = Date.now() + 10000;
    for (;;) {
      const r = await pool.query(`select 1 from pg_locks espera join pg_locks posse
        on posse.locktype = espera.locktype and posse.classid = espera.classid
          and posse.objid = espera.objid and posse.objsubid = espera.objsubid
        where posse.pid = $1 and posse.granted and not espera.granted
          and espera.locktype = 'advisory' limit 1`, [pid]);
      if (r.rows.length) break;
      assert.ok(Date.now() < limiteDeObservacao, 'não foi possível observar a espera de lock no PostgreSQL');
      await new Promise((resolve) => setImmediate(resolve));
    }
    liberarEditor();
    const r = await resultados;
    assert.deepEqual(r.map((item) => ({ status: item.status, erro: item.reason?.code })),
      [{ status: 'fulfilled', erro: undefined }, { status: 'fulfilled', erro: undefined }]);
    assert.equal(r[1].value.observacao, 'Editada antes de parcelar');
    assert.equal((await db.um('select count(*)::int as n from parcelamentos')).n, 1);
    assert.equal((await db.um('select count(*)::int as n from transacoes')).n, 3);
  } finally {
    liberarEditor();
    if (resultados) await resultados;
    await pool.end();
    await fecharBanco(db);
  }
});
