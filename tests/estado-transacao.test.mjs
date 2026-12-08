import assert from 'node:assert/strict';
import test from 'node:test';
import pg from 'pg';
import { abrir, transacao } from '../src/core/banco.mjs';
import { opcoesTlsPg } from '../src/core/tls-pg.mjs';
import { contaCorrente, servidorDeTeste } from './ajuda.mjs';

test('ESTADO: snapshot somente leitura sob RLS preserva o diagnóstico de integridade', { timeout: 30_000 }, async t => {
  const a = await servidorDeTeste();
  t.after(() => a.fechar());
  const b = await servidorDeTeste();
  t.after(() => b.fechar());
  const pool = new pg.Pool({ ...opcoesTlsPg(process.env.DATABASE_URL), options: '-c role=yf_runtime', max: 1 });
  t.after(() => pool.end());
  a.ctx.db = abrir(a.db.schema, { pool });
  b.ctx.db = abrir(b.db.schema, { pool });

  const chave = 'teste_snapshot_estado';
  const gravarMarca = (db, marca) => db.executar(
    "insert into configuracoes (chave, valor, tipo, descricao, atualizado_em) values ($1, $2, 'texto', 'Marcador de teste', '2026-12-08T00:00:00Z')",
    [chave, marca],
  );
  await gravarMarca(a.db, 'alfa');
  await gravarMarca(b.db, 'beta');
  await contaCorrente(a.db);
  await contaCorrente(b.db, 'Conta beta');
  const ler = s => s.pedir('/api/estado');
  const snapshot = r => [r.status, r.corpo.configuracoes[chave], r.corpo.banco.linhas.contas];
  const iniciou = Promise.withResolvers();
  const retomar = Promise.withResolvers();
  const query = pg.Client.prototype.query;
  let pid;
  let coordenar = true;
  let falha = null;
  let consultasVersao = 0;
  let fim;
  let consultasDoSnapshot;
  const fronteira = t.mock.method(pg.Client.prototype, 'query', function (sql, ...args) {
    if ((this.processID === pid || coordenar) && typeof sql === 'string') {
      if (coordenar && sql === 'select chave, valor from configuracoes order by chave') {
        coordenar = false;
        pid = this.processID;
        return query.call(this, sql, ...args).then(async resultado => {
          try {
            const { rows: [ctx] } = await query.call(this, "select current_user papel, current_setting('transaction_read_only') leitura, current_setting('transaction_isolation') isolamento, row_security_active('_yf_contas'::regclass) rls");
            const { rows: [outra] } = await query.call(this, 'select count(*)::int as n from "' + b.db.schema + '"._yf_contas');
            consultasDoSnapshot = { ...ctx, outroTitular: outra.n };
          } finally {
            iniciou.resolve();
          }
          await retomar.promise;
          return resultado;
        });
      }
      if (falha) {
        const consultaIntermediaria = falha === 'meio' && sql === 'select count(*)::int as n from transacoes';
        const consultaIntegridade = falha === 'integridade'
          && sql === 'select max(numero) as v from _migrations' && ++consultasVersao === 2;
        if (consultaIntermediaria || consultaIntegridade) {
          return query.call(this, 'select 1 / $1::int', [0]);
        }
        if (sql === 'commit' || sql === 'rollback') {
          return query.call(this, sql, ...args).then(resultado => {
            fim = resultado.command;
            return resultado;
          });
        }
      }
    }
    return query.call(this, sql, ...args);
  });

  const primeira = ler(a);
  try {
    await Promise.race([iniciou.promise, primeira.then(() => assert.fail('A leitura terminou antes da barreira'))]);
    await transacao(a.db, async db => {
      await db.executar('update configuracoes set valor = $1 where chave = $2', ['alfa-novo', chave]);
      await contaCorrente(db, 'Conta concorrente');
    });
    retomar.resolve();
    assert.deepEqual(consultasDoSnapshot, {
      papel: 'yf_runtime', leitura: 'on', isolamento: 'repeatable read', rls: true, outroTitular: 0,
    });
    assert.deepEqual(snapshot(await primeira), [200, 'alfa', 1]);
    assert.deepEqual(snapshot(await ler(b)), [200, 'beta', 1]);
    assert.deepEqual(snapshot(await ler(a)), [200, 'alfa-novo', 2]);

    falha = 'meio';
    const intermediaria = await ler(a);
    assert.equal(intermediaria.status, 500);
    assert.deepEqual(intermediaria.corpo, { erro: 'erro interno do servidor', campo: null, tipo: 'ErroInterno' });
    assert.equal(fim, 'ROLLBACK');
    falha = 'integridade';
    fim = null;
    const diagnostico = await ler(a);
    assert.deepEqual(snapshot(diagnostico), [200, 'alfa-novo', 2]);
    assert.deepEqual(diagnostico.corpo.integridade, {
      ok: false, problemas: [{ tipo: 'conectividade', detalhe: 'não foi possível verificar o banco' }], versaoSchema: null,
    });
    assert.equal(fim, 'COMMIT', 'a falha recuperável precisa permitir o commit do snapshot');
    falha = null;
    assert.equal((await ler(a)).corpo.integridade.ok, true);
    assert.equal(pool.idleCount, 1);
    assert.deepEqual(snapshot(await ler(b)), [200, 'beta', 1]);
  } finally {
    retomar.resolve();
    await Promise.allSettled([primeira]);
    fronteira.mock.restore();
  }
});
