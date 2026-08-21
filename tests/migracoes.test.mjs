/**
 * Portão 3a — migrations (secao 4.3).
 *
 * Critérios da secao 10:
 *   - aplicar em sequência produz o mesmo schema que aplicar num banco novo;
 *   - checksum alterado aborta.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { abrir, fechar } from '../src/core/banco.mjs';
import { migrar, planejar, listarArquivos, listarAplicadas, versaoDoSchema, checksum, ErroDeMigracao } from '../src/core/migracoes.mjs';
import { listarBackupsPreMigracao } from '../src/core/backup.mjs';
import { DIR_MIGRATIONS } from '../src/app.mjs';

function temp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'financas-mig-'));
}

function escrever(dir, nome, sql) {
  fs.writeFileSync(path.join(dir, nome), sql, 'utf8');
}

/** Assinatura do schema: nome + SQL de cada objeto, para comparar dois bancos. */
function assinaturaDoSchema(db) {
  return db
    .prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name")
    .all()
    .map((r) => `${r.type}:${r.name}:${(r.sql ?? '').replace(/\s+/g, ' ').trim()}`)
    .join('\n');
}

// ---------------------------------------------------------------------------

test('as migrations reais do projeto aplicam num banco novo', () => {
  const dir = temp();
  const db = abrir(':memory:');
  const r = migrar(db, DIR_MIGRATIONS, { dirBackups: dir });

  // Derivado dos arquivos, nunca cravado: acrescentar uma migration não pode
  // fazer este teste reprovar por um número que envelheceu.
  const esperado = listarArquivos(DIR_MIGRATIONS).length;
  assert.equal(r.aplicadas.length, esperado);
  assert.equal(versaoDoSchema(db), esperado);
  assert.equal(r.backup, null, 'banco novo não precisa de backup pré-migração');

  const config = db.prepare('SELECT COUNT(*) AS n FROM configuracoes').get().n;
  assert.ok(config >= 7, 'a 002 semeia as configurações padrão');
  // O RECÍPROCO da 014: a Pluggy sai do schema, e nada dela sobrevive a uma
  // migração completa. Este caso afirmava `pluggy_ativo = '0'` ("desligada por
  // padrão"); afirmar "desligada" pressupõe que existe algo para ligar, e a
  // Fase L decidiu que não existe. A asserção vira ausência — e ela mede a
  // 002 e a 009 rodando ANTES da 014, porque `migrar` aplica todas em ordem:
  // se a 014 parasse de apagar, estas três chaves voltariam e o teste cairia.
  for (const chave of ['pluggy_ativo', 'pluggy_ultima_sincronizacao', 'pluggy_dias_janela']) {
    assert.equal(
      db.prepare('SELECT valor FROM configuracoes WHERE chave = ?').get(chave), undefined,
      `${chave} não pode sobreviver à migration 014 — a Pluggy saiu do produto`,
    );
  }
  for (const tabela of ['pluggy_staging', 'pluggy_sincronizacoes', 'pluggy_contas']) {
    assert.equal(
      db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(tabela), undefined,
      `a tabela ${tabela} não pode sobreviver à migration 014`,
    );
  }

  fechar(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('rodar de novo é no-op', () => {
  const dir = temp();
  const db = abrir(':memory:');
  migrar(db, DIR_MIGRATIONS, { dirBackups: dir });
  const segunda = migrar(db, DIR_MIGRATIONS, { dirBackups: dir });
  assert.equal(segunda.aplicadas.length, 0);
  assert.equal(segunda.jaAplicadas, listarArquivos(DIR_MIGRATIONS).length);
  fechar(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('SEQUÊNCIA == BANCO NOVO: aplicar uma a uma dá o mesmo schema que aplicar todas de uma vez', () => {
  const dirBk = temp();
  const dirParcial = temp();
  const arquivos = listarArquivos(DIR_MIGRATIONS);

  // Banco A: recebe as migrations UMA A UMA, como um banco que foi
  // acompanhando as versões do app ao longo do tempo.
  const a = abrir(':memory:');
  arquivos.forEach((arq, i) => {
    fs.copyFileSync(path.join(DIR_MIGRATIONS, arq.nome), path.join(dirParcial, arq.nome));
    migrar(a, dirParcial, { dirBackups: dirBk });
    assert.equal(versaoDoSchema(a), i + 1);
  });

  // Banco B: nasce já com todas.
  const b = abrir(':memory:');
  migrar(b, DIR_MIGRATIONS, { dirBackups: dirBk });

  assert.equal(assinaturaDoSchema(a), assinaturaDoSchema(b));
  assert.equal(versaoDoSchema(a), versaoDoSchema(b));

  fechar(a);
  fechar(b);
  fs.rmSync(dirBk, { recursive: true, force: true });
  fs.rmSync(dirParcial, { recursive: true, force: true });
});

test('CHECKSUM ALTERADO ABORTA — migration aplicada é imutável', () => {
  const dirMig = temp();
  const dirBk = temp();
  escrever(dirMig, '001-inicial.sql', 'CREATE TABLE a (id INTEGER PRIMARY KEY) STRICT;');

  const db = abrir(':memory:');
  migrar(db, dirMig, { dirBackups: dirBk });

  // Alguém edita a migration já aplicada.
  escrever(dirMig, '001-inicial.sql', 'CREATE TABLE a (id INTEGER PRIMARY KEY, extra TEXT) STRICT;');

  assert.throws(() => planejar(db, dirMig), (e) => {
    assert.ok(e instanceof ErroDeMigracao);
    assert.match(e.message, /editada depois de aplicada/);
    return true;
  });
  assert.throws(() => migrar(db, dirMig, { dirBackups: dirBk }), ErroDeMigracao);

  fechar(db);
  fs.rmSync(dirMig, { recursive: true, force: true });
  fs.rmSync(dirBk, { recursive: true, force: true });
});

test('checksum ignora CRLF — o git no Windows não pode travar o app', () => {
  const comLf = 'CREATE TABLE a (id INTEGER);\nCREATE TABLE b (id INTEGER);\n';
  const comCrlf = comLf.replace(/\n/g, '\r\n');
  assert.equal(checksum(comLf), checksum(comCrlf));
  assert.notEqual(checksum(comLf), checksum(comLf + '-- comentário\n'));
});

test('migration sumida do disco aborta', () => {
  const dirMig = temp();
  const dirBk = temp();
  escrever(dirMig, '001-inicial.sql', 'CREATE TABLE a (id INTEGER PRIMARY KEY) STRICT;');
  const db = abrir(':memory:');
  migrar(db, dirMig, { dirBackups: dirBk });

  fs.rmSync(path.join(dirMig, '001-inicial.sql'));
  assert.throws(() => planejar(db, dirMig), /o arquivo sumiu/);

  fechar(db);
  fs.rmSync(dirMig, { recursive: true, force: true });
  fs.rmSync(dirBk, { recursive: true, force: true });
});

test('nome fora do padrão e lacuna na numeração abortam', () => {
  const dir = temp();
  escrever(dir, '001-inicial.sql', 'SELECT 1;');
  escrever(dir, 'dois.sql', 'SELECT 1;');
  assert.throws(() => listarArquivos(dir), /nome de migration inválido/);
  fs.rmSync(path.join(dir, 'dois.sql'));

  escrever(dir, '003-pulei-a-dois.sql', 'SELECT 1;');
  assert.throws(() => listarArquivos(dir), /lacuna/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('lacuna no histórico aplicado aborta', () => {
  const dirMig = temp();
  const dirBk = temp();
  escrever(dirMig, '001-a.sql', 'CREATE TABLE a (id INTEGER PRIMARY KEY) STRICT;');
  escrever(dirMig, '002-b.sql', 'CREATE TABLE b (id INTEGER PRIMARY KEY) STRICT;');
  const db = abrir(':memory:');
  migrar(db, dirMig, { dirBackups: dirBk });

  // Apaga o registro da 001 mas mantém o da 002: histórico com buraco.
  db.prepare("DELETE FROM _migrations WHERE nome = '001-a.sql'").run();
  assert.throws(() => planejar(db, dirMig), /lacuna no histórico/);

  fechar(db);
  fs.rmSync(dirMig, { recursive: true, force: true });
  fs.rmSync(dirBk, { recursive: true, force: true });
});

test('MIGRATION QUE FALHA reverte e não conta como aplicada', () => {
  const dirMig = temp();
  const dirBk = temp();
  escrever(dirMig, '001-ok.sql', 'CREATE TABLE a (id INTEGER PRIMARY KEY) STRICT;');
  escrever(
    dirMig,
    '002-ruim.sql',
    'CREATE TABLE b (id INTEGER PRIMARY KEY) STRICT;\nESTA LINHA NAO E SQL;',
  );

  const db = abrir(':memory:');
  assert.throws(() => migrar(db, dirMig, { dirBackups: dirBk }), (e) => {
    assert.ok(e instanceof ErroDeMigracao);
    assert.match(e.message, /falha ao aplicar "002-ruim\.sql"/);
    return true;
  });

  // A 001 permanece; a 002 não deixou resíduo nenhum.
  assert.equal(versaoDoSchema(db), 1);
  assert.deepEqual(listarAplicadas(db).map((m) => m.nome), ['001-ok.sql']);
  const tabelas = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND substr(name, 1, 1) <> '_'").all().map((r) => r.name);
  assert.deepEqual(tabelas, ['a'], 'a tabela b da migration que falhou NÃO pode existir');

  fechar(db);
  fs.rmSync(dirMig, { recursive: true, force: true });
  fs.rmSync(dirBk, { recursive: true, force: true });
});

test('BACKUP PRÉ-MIGRAÇÃO obrigatório em banco já migrado', () => {
  const dirMig = temp();
  const dirBk = temp();
  const dirDados = temp();
  escrever(dirMig, '001-a.sql', 'CREATE TABLE a (id INTEGER PRIMARY KEY) STRICT;');

  const caminho = path.join(dirDados, 'financas.db');
  const db = abrir(caminho);
  const primeira = migrar(db, dirMig, { dirBackups: dirBk });
  assert.equal(primeira.backup, null, 'banco vazio não gera backup pré-migração');
  assert.equal(listarBackupsPreMigracao(dirBk).length, 0);

  // Agora chega uma migration nova num banco que já tem histórico.
  escrever(dirMig, '002-b.sql', 'CREATE TABLE b (id INTEGER PRIMARY KEY) STRICT;');
  const segunda = migrar(db, dirMig, { dirBackups: dirBk });

  assert.ok(segunda.backup, 'tinha de ter gerado backup antes de migrar');
  assert.match(path.basename(segunda.backup), /^pre-migracao-002-\d{8}-\d{6}/);
  assert.equal(listarBackupsPreMigracao(dirBk).length, 1);
  assert.ok(fs.statSync(segunda.backup).size > 0);

  // E o backup é um banco válido no estado ANTERIOR (só com a tabela a).
  const doBackup = abrir(segunda.backup, { somenteLeitura: true });
  const tabelas = doBackup.prepare("SELECT name FROM sqlite_master WHERE type='table' AND substr(name, 1, 1) <> '_'").all().map((r) => r.name);
  assert.deepEqual(tabelas, ['a']);
  fechar(doBackup);

  fechar(db);
  fs.rmSync(dirMig, { recursive: true, force: true });
  fs.rmSync(dirBk, { recursive: true, force: true });
  fs.rmSync(dirDados, { recursive: true, force: true });
});

test('migration pendente sem diretório de backup é recusada', () => {
  const dirMig = temp();
  const dirBk = temp();
  escrever(dirMig, '001-a.sql', 'CREATE TABLE a (id INTEGER PRIMARY KEY) STRICT;');
  const db = abrir(':memory:');
  migrar(db, dirMig, { dirBackups: dirBk });

  escrever(dirMig, '002-b.sql', 'CREATE TABLE b (id INTEGER PRIMARY KEY) STRICT;');
  assert.throws(() => migrar(db, dirMig, { dirBackups: null }), /exige backup antes de aplicar/);

  fechar(db);
  fs.rmSync(dirMig, { recursive: true, force: true });
  fs.rmSync(dirBk, { recursive: true, force: true });
});
