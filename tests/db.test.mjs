/**
 * Portão 4 — atomicidade de transação e PRAGMAs (regras 4.1 e 4.5).
 *
 * "Falha no meio de uma importação de lote deixa o banco EXATAMENTE como
 * estava" é o critério da secao 10. Aqui ele é testado no helper que toda
 * operação multi-tabela vai usar.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { abrir, transacao, emTransacao, verificarPragmas, verificarIntegridade, tabelasDeUsuario, tamanhoDoBancoBytes, fechar } from '../src/core/db.mjs';

function bancoDeTeste() {
  const db = abrir(':memory:');
  db.exec(`
    CREATE TABLE contas (id INTEGER PRIMARY KEY, nome TEXT NOT NULL) STRICT;
    CREATE TABLE lancamentos (
      id INTEGER PRIMARY KEY,
      conta_id INTEGER NOT NULL REFERENCES contas(id) ON DELETE RESTRICT,
      valor_centavos INTEGER NOT NULL
    ) STRICT;
  `);
  return db;
}

const contar = (db, t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;

test('PRAGMAs são aplicados e verificados na abertura', () => {
  const db = abrir(':memory:');
  assert.equal(verificarPragmas(db, { emMemoria: true }), true);
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  assert.equal(db.prepare('PRAGMA busy_timeout').get().timeout, 5000);
  fechar(db);
});

test('arquivo em disco entra em WAL e synchronous FULL', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-db-'));
  const db = abrir(path.join(dir, 'teste.db'));
  assert.equal(String(db.prepare('PRAGMA journal_mode').get().journal_mode).toLowerCase(), 'wal');
  assert.equal(db.prepare('PRAGMA synchronous').get().synchronous, 2, '2 = FULL');
  fechar(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * Regressão medida em 07/08/2026: com uma instância do app já rodando, o boot
 * morria em `PRAGMA journal_mode = WAL` com um "database is locked" cru e
 * `exit 4` genérico. Duas causas, as duas cobertas aqui:
 *
 *   1. `busy_timeout` era o ÚLTIMO PRAGMA. A única operação da abertura que
 *      disputa lock exclusivo rodava com o timeout ainda em 0 — falhava em 0ms
 *      em vez de esperar os 5 s. Aqui isso vira uma asserção de DURAÇÃO;
 *   2. o erro não dizia que a causa provável é outra instância aberta.
 *
 * O cenário exige banco em modo `delete`: em WAL a troca é no-op e duas
 * conexões convivem — foi assim que o defeito passou despercebido.
 */
test('banco travado por outra conexão: espera o busy_timeout e explica a causa', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-lock-'));
  const caminho = path.join(dir, 'teste.db');

  const outra = new DatabaseSync(caminho);
  outra.exec('PRAGMA journal_mode = DELETE');
  outra.exec('CREATE TABLE t (id INTEGER PRIMARY KEY)');
  outra.exec('BEGIN'); // segura um SHARED até o ROLLBACK
  outra.prepare('SELECT * FROM t').all();

  const inicio = Date.now();
  try {
    assert.throws(
      () => abrir(caminho),
      (e) => {
        assert.equal(e.name, 'ErroDeBanco');
        assert.equal(e.cause?.errcode & 0xff, 5, 'SQLITE_BUSY');
        assert.match(e.message, /JA ESTA ABERTO/);
        assert.match(e.message, /iniciar\.bat/);
        return true;
      },
    );
    // Antes da correção: ~0ms. O piso confirma que o busy_timeout pegou.
    assert.ok(Date.now() - inicio >= 4000, `esperou apenas ${Date.now() - inicio}ms`);
  } finally {
    outra.exec('ROLLBACK');
    outra.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('foreign_keys ON de verdade: ON DELETE RESTRICT bloqueia', () => {
  const db = bancoDeTeste();
  db.prepare('INSERT INTO contas (id, nome) VALUES (1, ?)').run('Nubank');
  db.prepare('INSERT INTO lancamentos (conta_id, valor_centavos) VALUES (1, -12345)').run();
  // Secao 4.2: excluir conta com lançamento tem de FALHAR, não cascatear.
  assert.throws(() => db.prepare('DELETE FROM contas WHERE id = 1').run(), /FOREIGN KEY/i);
  assert.equal(contar(db, 'lancamentos'), 1);
  fechar(db);
});

test('STRICT recusa tipo errado em vez de converter em silêncio', () => {
  const db = bancoDeTeste();
  db.prepare('INSERT INTO contas (id, nome) VALUES (1, ?)').run('Nubank');
  // Sem STRICT, o SQLite aceitaria 12.5 numa coluna INTEGER e guardaria 12.5.
  assert.throws(
    () => db.prepare('INSERT INTO lancamentos (conta_id, valor_centavos) VALUES (1, 12.5)').run(),
    /cannot store REAL value in INTEGER column/i,
  );
  assert.throws(
    () => db.prepare('INSERT INTO lancamentos (conta_id, valor_centavos) VALUES (1, ?)').run('abc'),
    /cannot store TEXT value in INTEGER column/i,
  );
  // E o valor inteiro equivalente passa, para provar que não é a coluna que
  // está simplesmente recusando tudo.
  db.prepare('INSERT INTO lancamentos (conta_id, valor_centavos) VALUES (1, ?)').run(1250);
  assert.equal(contar(db, 'lancamentos'), 1);
  fechar(db);
});

test('ATOMICIDADE — falha no meio do lote não deixa resíduo', () => {
  const db = bancoDeTeste();
  db.prepare('INSERT INTO contas (id, nome) VALUES (1, ?)').run('Nubank');

  const antes = { contas: contar(db, 'contas'), lanc: contar(db, 'lancamentos') };

  assert.throws(() => {
    transacao(db, () => {
      const ins = db.prepare('INSERT INTO lancamentos (conta_id, valor_centavos) VALUES (?, ?)');
      ins.run(1, -1000);
      ins.run(1, -2000);
      ins.run(1, -3000);
      // 10ª linha do "arquivo" referencia conta inexistente: o lote inteiro cai.
      ins.run(999, -4000);
    });
  });

  assert.equal(contar(db, 'lancamentos'), antes.lanc, 'nenhuma das 3 primeiras pode ter ficado');
  assert.equal(contar(db, 'contas'), antes.contas);
  assert.equal(emTransacao(db), false, 'a transação tem de estar encerrada');
  fechar(db);
});

test('ATOMICIDADE — o banco segue utilizável depois do rollback', () => {
  const db = bancoDeTeste();
  db.prepare('INSERT INTO contas (id, nome) VALUES (1, ?)').run('Nubank');

  assert.throws(() => transacao(db, () => {
    db.prepare('INSERT INTO lancamentos (conta_id, valor_centavos) VALUES (1, -100)').run();
    throw new Error('erro de parsing na linha 42 do OFX');
  }));

  // Uma transação seguinte precisa funcionar normalmente.
  transacao(db, () => {
    db.prepare('INSERT INTO lancamentos (conta_id, valor_centavos) VALUES (1, -500)').run();
  });
  assert.equal(contar(db, 'lancamentos'), 1);
  assert.equal(db.prepare('SELECT valor_centavos AS v FROM lancamentos').get().v, -500);
  fechar(db);
});

test('transação confirma quando tudo dá certo, e devolve o valor', () => {
  const db = bancoDeTeste();
  const r = transacao(db, () => {
    db.prepare('INSERT INTO contas (id, nome) VALUES (1, ?)').run('Nubank');
    db.prepare('INSERT INTO lancamentos (conta_id, valor_centavos) VALUES (1, -777)').run();
    return 'ok';
  });
  assert.equal(r, 'ok');
  assert.equal(contar(db, 'lancamentos'), 1);
  fechar(db);
});

test('aninhamento por SAVEPOINT: o interno cai, o externo permanece', () => {
  const db = bancoDeTeste();
  db.prepare('INSERT INTO contas (id, nome) VALUES (1, ?)').run('Nubank');

  transacao(db, () => {
    db.prepare('INSERT INTO lancamentos (conta_id, valor_centavos) VALUES (1, -100)').run();

    try {
      transacao(db, () => {
        db.prepare('INSERT INTO lancamentos (conta_id, valor_centavos) VALUES (1, -200)').run();
        throw new Error('esta linha do arquivo é inválida');
      });
    } catch {
      // tratado: seguimos com o resto do lote
    }

    db.prepare('INSERT INTO lancamentos (conta_id, valor_centavos) VALUES (1, -300)').run();
  });

  const valores = db.prepare('SELECT valor_centavos AS v FROM lancamentos ORDER BY id').all().map((r) => r.v);
  assert.deepEqual(valores, [-100, -300], 'a linha do savepoint revertido não pode aparecer');
  fechar(db);
});

test('aninhamento: erro no interno propaga e derruba o externo se não tratado', () => {
  const db = bancoDeTeste();
  db.prepare('INSERT INTO contas (id, nome) VALUES (1, ?)').run('Nubank');

  assert.throws(() => {
    transacao(db, () => {
      db.prepare('INSERT INTO lancamentos (conta_id, valor_centavos) VALUES (1, -100)').run();
      transacao(db, () => {
        throw new Error('falhou lá no fundo');
      });
    });
  }, /falhou lá no fundo/);

  assert.equal(contar(db, 'lancamentos'), 0);
  assert.equal(emTransacao(db), false);
  fechar(db);
});

test('verificarIntegridade aprova banco são', () => {
  const db = bancoDeTeste();
  db.prepare('INSERT INTO contas (id, nome) VALUES (1, ?)').run('Nubank');
  db.prepare('INSERT INTO lancamentos (conta_id, valor_centavos) VALUES (1, -1)').run();
  const r = verificarIntegridade(db);
  assert.equal(r.ok, true);
  assert.deepEqual(r.problemas, []);
  fechar(db);
});

test('verificarIntegridade acusa violação de FK deixada por trás', () => {
  const db = bancoDeTeste();
  db.prepare('INSERT INTO contas (id, nome) VALUES (1, ?)').run('Nubank');
  db.prepare('INSERT INTO lancamentos (conta_id, valor_centavos) VALUES (1, -1)').run();

  // Desliga as FKs, cria a inconsistência e religa — simula banco corrompido
  // por edição externa. foreign_key_check tem de pegar.
  db.exec('PRAGMA foreign_keys = OFF');
  db.prepare('DELETE FROM contas WHERE id = 1').run();
  db.exec('PRAGMA foreign_keys = ON');

  const r = verificarIntegridade(db);
  assert.equal(r.ok, false);
  assert.ok(r.problemas.some((p) => p.tipo === 'foreign_key_check'));
  fechar(db);
});

test('utilitários de inspeção', () => {
  const db = bancoDeTeste();
  assert.deepEqual(tabelasDeUsuario(db), ['contas', 'lancamentos']);
  assert.ok(tamanhoDoBancoBytes(db) > 0);
  fechar(db);
});
