/**
 * banco-emprestimo.test.mjs — de quem é o cliente emprestado do pool (AUD-003).
 *
 * Sem banco e sem rede: o `pg-pool` é o REAL (é dele o comportamento que o
 * achado A3-01 explora, a troca de `client.release` a cada empréstimo), e o
 * `Client` é falso, só o bastante para registrar o que chegou no fio.
 *
 * O pool tem `max: 1` de propósito. Com um cliente só, todo assinante que
 * espera recebe o MESMO cliente do anterior, e uma soltura fora de hora vira
 * cruzamento de schema em vez de uma conexão ociosa a mais.
 *
 * O cenário é o do relatório `docs/auditoria/03-multi-tenant-safety-checker.md`:
 * a transação do assinante A está em voo, alguém chama `fechar()` no handle de
 * A (é o que `fecharTenant` faz na exclusão), e B e C esperam conexão.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import pg from 'pg';
import { abrir, transacao, fechar, emTransacao } from '../src/core/banco.mjs';

/** Um `Client` que não fala com ninguém, e lembra o `search_path` da vez. */
function fabricaDeCliente(rastro) {
  let serie = 0;
  return class ClienteFalso extends EventEmitter {
    constructor() {
      super();
      serie += 1;
      this.nome = `c${serie}`;
      this.caminho = null;
      // O pg-pool descarta, em vez de devolver à fila, um cliente que não se
      // declare utilizável. Sem isto o reuso que o cenário exige não acontece.
      this._queryable = true;
    }

    connect(cb) {
      queueMicrotask(() => cb(null));
    }

    async query(sql, params = []) {
      const texto = String(sql).trim();
      rastro.push(`${this.nome} ${texto.split(/\s+/)[0]}${params[0] ? ` ${String(params[0]).split(',')[0]}` : ''}`);
      if (/set_config\('search_path'/.test(texto)) this.caminho = String(params[0]).split(',')[0];
      if (/^(commit|rollback)$/i.test(texto)) this.caminho = null;
      if (/^select 'onde'/.test(texto)) return { rows: [{ schema: this.caminho }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    }

    end(cb) {
      if (cb) queueMicrotask(cb);
      return Promise.resolve();
    }
  };
}

/** Uma promessa que o teste resolve quando quer: segura uma transação aberta. */
function portao() {
  let abrirPortao;
  const espera = new Promise((resolve) => { abrirPortao = resolve; });
  return { espera, abrir: abrirPortao };
}

const respirar = () => new Promise((resolve) => { setImmediate(resolve); });

function montar({ max = 1 } = {}) {
  const rastro = [];
  const pool = new pg.Pool({ Client: fabricaDeCliente(rastro), max });
  return {
    rastro,
    pool,
    a: abrir('tenant_aaa', { pool }),
    b: abrir('tenant_bbb', { pool }),
    c: abrir('tenant_ccc', { pool }),
  };
}

const onde = async (banco) => (await banco.um("select 'onde' as _")).schema;

test('consulta com cifra configura chaves e escopo em uma única ida ao banco', async t => {
  const { pool, rastro, a } = montar();
  t.after(() => pool.end());
  const ambiente = process.env;
  t.after(() => { process.env = ambiente; });
  process.env = {
    ...ambiente, YF_CHAVES_DADOS: JSON.stringify({ 1: 'a'.repeat(64) }),
    YF_VERSAO_CHAVE_DADOS: '1', YF_CHAVE_INDICES: 'b'.repeat(64),
  };
  assert.equal(await onde(a), 'tenant_aaa');
  assert.deepEqual(rastro, ['c1 begin', 'c1 select tenant_aaa', 'c1 select', 'c1 commit']);
});

test('AUD-003: fechar() com transação em voo NÃO devolve o cliente dela ao pool', async () => {
  const { rastro, pool, a } = montar();
  const segura = portao();

  const deA = transacao(a, async (banco) => { // await-ok: fica em voo de propósito; é esperada mais abaixo
    await banco.executar('insert into x values (1)');
    await segura.espera;
    return 'a terminou';
  });
  await respirar();

  await fechar(a);

  assert.equal(pool.idleCount, 0, 'o cliente da transação de A voltou ao pool com ela aberta');
  assert.ok(
    !rastro.includes('c1 rollback'),
    `fechar() mandou rollback na transação de outra requisição: ${rastro.join(' | ')}`,
  );

  segura.abrir();
  assert.equal(await deA, 'a terminou');
  assert.equal(rastro.at(-1), 'c1 commit', 'a transação de A tem de terminar com o commit DELA');
  assert.equal(pool.idleCount, 1, 'depois do commit o cliente volta, uma vez só');
  await pool.end();
});

test('AUD-003: com fechar() no meio da transação de A, B nunca lê no schema de C', async () => {
  const { pool, a, b, c } = montar();
  const seguraA = portao();
  const seguraB = portao();

  const deA = transacao(a, async (banco) => { // await-ok: fica em voo de propósito; é esperada mais abaixo
    await banco.executar('insert into x values (1)');
    await seguraA.espera;
  });
  await respirar();

  await fechar(a);

  const leiturasDeB = [];
  const deB = transacao(b, async (banco) => { // await-ok: fica em voo de propósito; é esperada mais abaixo
    leiturasDeB.push(await onde(banco));
    await seguraB.espera;
    leiturasDeB.push(await onde(banco));
  });
  await respirar();

  seguraA.abrir();
  await deA;
  await respirar();

  const deC = transacao(c, async (banco) => onde(banco)); // await-ok: fica em voo de propósito; é esperada mais abaixo
  await respirar();

  seguraB.abrir();
  await deB;

  assert.deepEqual(leiturasDeB, ['tenant_bbb', 'tenant_bbb'], 'B leu fora do próprio schema');
  assert.equal(await deC, 'tenant_ccc');
  await pool.end();
});

test('AUD-003: a transação solta o PRÓPRIO empréstimo; uma segunda soltura lança em vez de liberar o cliente de outro assinante', async () => {
  const { pool, a, b } = montar();
  const seguraA = portao();
  const seguraB = portao();

  const deA = transacao(a, async (banco) => { // await-ok: fica em voo de propósito; é esperada mais abaixo
    await banco.executar('insert into x values (1)');
    await seguraA.espera;
  });
  await respirar();

  // Um defeito qualquer devolve o cliente de A antes da hora. O `finally` da
  // transação de A não pode transformar essa soltura dupla em soltura ALHEIA:
  // o pg-pool troca `client.release` a cada empréstimo, e ler a função só na
  // hora de soltar pega a do empréstimo seguinte, que é o de B.
  pool._clients[0].release();

  const deB = transacao(b, async () => { await seguraB.espera; }); // await-ok: fica em voo de propósito; é esperada mais abaixo
  await respirar();

  seguraA.abrir();
  await assert.rejects(deA, /already been released/, 'a segunda soltura de A tinha de lançar');
  assert.equal(pool.idleCount, 0, 'a soltura de A liberou o empréstimo de B, com a transação dele aberta');

  seguraB.abrir();
  await deB;
  assert.equal(pool.idleCount, 1);
  await pool.end();
});

// ---------------------------------------------------------------------------
// N-8: o estado da transação é da REQUISIÇÃO, e não do handle compartilhado
// ---------------------------------------------------------------------------

/**
 * `http/tenants.mjs` guarda UM `Banco` por assinante, e todas as requisições
 * dele na mesma instância usam esse handle. Enquanto o cliente e a profundidade
 * moravam NO handle, a segunda requisição que chegava com a transação da
 * primeira aberta entrava nela: virava SAVEPOINT na mesma conexão, as duas se
 * intercalavam, e as duas falhavam (`current transaction is aborted`,
 * `savepoint "sp_3" does not exist`). É a causa-raiz registrada como
 * qa-postgres A, e a N-8 da triagem.
 */
test('N-8: uma segunda transação no MESMO handle, com a primeira em voo, toma a PRÓPRIA conexão', async () => {
  const { rastro, pool, a } = montar({ max: 2 });
  const segura = portao();

  const primeira = transacao(a, async (banco) => { // await-ok: fica em voo de propósito; é esperada mais abaixo
    await banco.executar('insert into x values (1)');
    await segura.espera;
    return 'primeira';
  });
  await respirar();

  const segunda = await transacao(a, async (banco) => {
    await banco.executar('insert into x values (2)');
    return 'segunda';
  });

  assert.equal(segunda, 'segunda');
  assert.ok(rastro.includes('c2 begin'), `a segunda requisição não abriu a própria transação: ${rastro.join(' | ')}`);
  assert.ok(!rastro.some((l) => /savepoint/.test(l)), `a segunda requisição entrou como SAVEPOINT na transação da primeira: ${rastro.join(' | ')}`);
  assert.ok(rastro.includes('c2 commit'));

  segura.abrir();
  assert.equal(await primeira, 'primeira');
  assert.ok(rastro.includes('c1 commit'));
  await pool.end();
});

test('N-8: uma leitura de OUTRA requisição no mesmo handle não roda dentro da transação em voo', async () => {
  const { rastro, pool, a } = montar({ max: 2 });
  const segura = portao();

  const primeira = transacao(a, async (banco) => { // await-ok: fica em voo de propósito; é esperada mais abaixo
    await banco.executar('insert into x values (1)');
    await segura.espera;
  });
  await respirar();

  // Fora da transação: se esta leitura fosse para `c1`, ela veria (e um erro
  // dela abortaria) o trabalho ainda não commitado de outra requisição.
  await a.um("select 'onde' as _");
  assert.ok(rastro.includes('c2 select'), `a leitura de fora rodou na conexão da transação alheia: ${rastro.join(' | ')}`);

  segura.abrir();
  await primeira;
  await pool.end();
});

test('N-8: DENTRO da mesma requisição, a transação aninhada continua sendo SAVEPOINT na mesma conexão', async () => {
  const { rastro, pool, a } = montar({ max: 2 });

  await transacao(a, async (banco) => {
    assert.equal(emTransacao(banco), true);
    await banco.executar('insert into x values (1)');
    await transacao(banco, async (dentro) => {
      await dentro.executar('insert into x values (2)');
    });
  });

  assert.equal(emTransacao(a), false, 'fora da requisição, o handle não está em transação');
  assert.ok(rastro.includes('c1 savepoint'), `a transação aninhada não virou SAVEPOINT: ${rastro.join(' | ')}`);
  assert.ok(!rastro.some((l) => l.startsWith('c2 ')), `a transação aninhada abriu outra conexão: ${rastro.join(' | ')}`);
  await pool.end();
});

test('N-8: `emTransacao` responde pela REQUISIÇÃO que pergunta, e não pelo handle', async () => {
  const { pool, a } = montar({ max: 2 });
  const segura = portao();

  const primeira = transacao(a, async () => { await segura.espera; }); // await-ok: fica em voo de propósito; é esperada mais abaixo
  await respirar();

  // `transacoes.mjs` usa `emTransacao(db) ? fn() : transacao(db, fn)`. Uma
  // requisição que NÃO abriu transação não pode ouvir "sim" por causa de outra.
  assert.equal(emTransacao(a), false, 'outra requisição viu a transação alheia como se fosse dela');

  segura.abrir();
  await primeira;
  await pool.end();
});
