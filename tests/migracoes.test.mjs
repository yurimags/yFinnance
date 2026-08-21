/**
 * Portão 3a — migrations (secao 4.3), agora contra Postgres.
 *
 * Critérios da secao 10, que não mudaram com o banco:
 *   - aplicar em sequência produz o mesmo schema que aplicar num banco novo;
 *   - checksum alterado aborta;
 *   - migration que falha não deixa resíduo nem conta como aplicada.
 *
 * ## ⛔ O que mudou de forma, e por quê
 *
 * `abrir(':memory:')` não existe mais: `abrir` recebe um SCHEMA, não um
 * caminho, e não há banco em memória num Postgres remoto. Cada caso cria um
 * schema temporário de teste (`teste-…`) e o derruba no fim — a mesma disciplina
 * de `tests/ajuda.mjs`, e pela mesma razão medida na Fase P: schema esquecido
 * incha o catálogo até o projeto virar somente-leitura.
 *
 * `dirBackups` virou `antesDeAplicar`, uma FUNÇÃO injetada. O resguardo em
 * Postgres é `pg_dump --schema`, que é processo externo, e `core/migracoes.mjs`
 * não executa processo (está dito no cabeçalho dele). Aqui o resguardo é uma
 * função de teste que registra a chamada — o que o portão afirma é que ele é
 * EXIGIDO e CHAMADO, e isso independe de quem faz o dump.
 *
 * `sqlite_master` virou `information_schema`, limitado a `current_schema()`.
 * Sem esse limite a varredura enxergaria o banco inteiro, e passaria por
 * acidente.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { abrir, fechar, schemaDoTenant } from '../src/core/banco.mjs';
import { criarSchema, dropSchema } from '../src/core/esquemas.mjs';
import {
  migrar, planejar, listarArquivos, listarAplicadas, versaoDoSchema, checksum, ErroDeMigracao,
} from '../src/core/migracoes.mjs';
import { DIR_MIGRATIONS } from '../src/app.mjs';
import { slugDeTeste } from './ajuda.mjs';

function temp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'financas-mig-'));
}

function escrever(dir, nome, sql) {
  fs.writeFileSync(path.join(dir, nome), sql, 'utf8');
}

/** Um schema vazio, com o handle já aberto sobre ele. */
async function schemaVazio() {
  const slug = slugDeTeste();
  await criarSchema(slug);
  const banco = abrir(schemaDoTenant(slug));
  banco.__slug = slug;
  return banco;
}

async function derrubar(banco) {
  await fechar(banco).catch(() => {});
  if (banco?.__slug) await dropSchema(banco.__slug).catch(() => {});
}

/**
 * Um resguardo de mentira, que só anota que foi chamado.
 *
 * O que o portão afirma é a EXIGÊNCIA — migrar schema com histórico sem
 * resguardo é recusado —, e não como o dump é feito. Um resguardo real aqui
 * arrastaria `pg_dump` para dentro da suíte, que é dependência de sistema.
 */
function resguardoFalso() {
  const chamadas = [];
  const fn = async (banco, primeiraPendente) => {
    chamadas.push({ schema: banco.schema, migration: primeiraPendente.nome });
    return `resguardo:${primeiraPendente.nome}`;
  };
  fn.chamadas = chamadas;
  return fn;
}

/**
 * Assinatura estrutural do schema: tabela, coluna, tipo, nulidade e default,
 * em ordem — para comparar dois schemas sem olhar duas telas e achar parecido.
 */
async function assinaturaDoSchema(banco) {
  const linhas = await banco.todos(
    `select table_name, column_name, data_type, is_nullable, column_default
       from information_schema.columns
      where table_schema = current_schema()
      order by table_name, column_name`,
  );
  return linhas
    .map((r) => `${r.table_name}.${r.column_name}:${r.data_type}:${r.is_nullable}:${r.column_default ?? ''}`)
    .join('\n');
}

/** As tabelas de usuário do schema — as que não começam com `_`. */
async function tabelasDeUsuario(banco) {
  const linhas = await banco.todos(
    `select table_name
       from information_schema.tables
      where table_schema = current_schema()
        and table_type = 'BASE TABLE'
        and left(table_name, 1) <> '_'
      order by table_name`,
  );
  return linhas.map((r) => r.table_name);
}

// ---------------------------------------------------------------------------

test('as migrations reais do projeto aplicam num schema novo', async () => {
  const db = await schemaVazio();
  try {
    const r = await migrar(db, DIR_MIGRATIONS);

    // Derivado dos arquivos, nunca cravado: acrescentar uma migration não pode
    // fazer este teste reprovar por um número que envelheceu.
    const esperado = listarArquivos(DIR_MIGRATIONS).length;
    assert.equal(r.aplicadas.length, esperado);
    assert.equal(await versaoDoSchema(db), esperado);
    assert.equal(r.backup, null, 'schema novo não precisa de resguardo');

    const config = (await db.um('select count(*) as n from configuracoes')).n;
    assert.ok(config >= 7, 'a semeadura põe as configurações padrão');

    // O RECÍPROCO da saída da Pluggy: nada dela sobrevive a uma migração
    // completa. Afirmar a AUSÊNCIA mede a ordem das migrations — se a que
    // apaga parasse de apagar, estas chaves voltariam e o teste cairia.
    for (const chave of ['pluggy_ativo', 'pluggy_ultima_sincronizacao', 'pluggy_dias_janela']) {
      assert.equal(
        await db.um('select valor from configuracoes where chave = $1', [chave]), null,
        `${chave} não pode existir — a Pluggy saiu do produto`,
      );
    }
    for (const tabela of ['pluggy_staging', 'pluggy_sincronizacoes', 'pluggy_contas']) {
      assert.equal(
        await db.um(
          `select 1 from information_schema.tables
            where table_schema = current_schema() and table_name = $1`,
          [tabela],
        ),
        null,
        `a tabela ${tabela} não pode existir`,
      );
    }
  } finally {
    await derrubar(db);
  }
});

test('rodar de novo é no-op', async () => {
  const db = await schemaVazio();
  try {
    await migrar(db, DIR_MIGRATIONS);
    const segunda = await migrar(db, DIR_MIGRATIONS);
    assert.equal(segunda.aplicadas.length, 0);
    assert.equal(segunda.jaAplicadas, listarArquivos(DIR_MIGRATIONS).length);
  } finally {
    await derrubar(db);
  }
});

test('SEQUÊNCIA == SCHEMA NOVO: aplicar uma a uma dá o mesmo schema que aplicar todas de uma vez', async () => {
  const dirParcial = temp();
  const arquivos = listarArquivos(DIR_MIGRATIONS);
  const a = await schemaVazio();
  const b = await schemaVazio();
  try {
    // Schema A: recebe as migrations UMA A UMA, como um assinante que foi
    // acompanhando as versões do app ao longo do tempo. A partir da segunda ele
    // já tem histórico, e aí o resguardo passa a ser obrigatório.
    const resguardo = resguardoFalso();
    for (const [i, arq] of arquivos.entries()) {
      fs.copyFileSync(path.join(DIR_MIGRATIONS, arq.nome), path.join(dirParcial, arq.nome));
      await migrar(a, dirParcial, { antesDeAplicar: resguardo });
      assert.equal(await versaoDoSchema(a), i + 1);
    }
    assert.equal(resguardo.chamadas.length, arquivos.length - 1,
      'o resguardo é exigido em toda migração sobre schema com histórico, e só nelas');

    // Schema B: nasce já com todas.
    await migrar(b, DIR_MIGRATIONS);

    assert.equal(await assinaturaDoSchema(a), await assinaturaDoSchema(b));
    assert.equal(await versaoDoSchema(a), await versaoDoSchema(b));
  } finally {
    await derrubar(a);
    await derrubar(b);
    fs.rmSync(dirParcial, { recursive: true, force: true });
  }
});

test('CHECKSUM ALTERADO ABORTA — migration aplicada é imutável', async () => {
  const dirMig = temp();
  const db = await schemaVazio();
  try {
    escrever(dirMig, '001-inicial.sql', 'create table a (id integer primary key);');
    await migrar(db, dirMig);

    // Alguém edita a migration já aplicada.
    escrever(dirMig, '001-inicial.sql', 'create table a (id integer primary key, extra text);');

    await assert.rejects(() => planejar(db, dirMig), (e) => {
      assert.ok(e instanceof ErroDeMigracao);
      assert.match(e.message, /editada depois de aplicada/);
      return true;
    });
    await assert.rejects(() => migrar(db, dirMig, { antesDeAplicar: resguardoFalso() }), ErroDeMigracao);
  } finally {
    await derrubar(db);
    fs.rmSync(dirMig, { recursive: true, force: true });
  }
});

test('checksum ignora CRLF — o git no Windows não pode travar o app', () => {
  const comLf = 'create table a (id integer);\ncreate table b (id integer);\n';
  const comCrlf = comLf.replace(/\n/g, '\r\n');
  assert.equal(checksum(comLf), checksum(comCrlf));
  assert.notEqual(checksum(comLf), checksum(`${comLf}-- comentário\n`));
});

test('migration sumida do disco aborta', async () => {
  const dirMig = temp();
  const db = await schemaVazio();
  try {
    escrever(dirMig, '001-inicial.sql', 'create table a (id integer primary key);');
    await migrar(db, dirMig);

    fs.rmSync(path.join(dirMig, '001-inicial.sql'));
    await assert.rejects(() => planejar(db, dirMig), /o arquivo sumiu/);
  } finally {
    await derrubar(db);
    fs.rmSync(dirMig, { recursive: true, force: true });
  }
});

test('nome fora do padrão e lacuna na numeração abortam', () => {
  const dir = temp();
  escrever(dir, '001-inicial.sql', 'select 1;');
  escrever(dir, 'dois.sql', 'select 1;');
  assert.throws(() => listarArquivos(dir), /nome de migration inválido/);
  fs.rmSync(path.join(dir, 'dois.sql'));

  escrever(dir, '003-pulei-a-dois.sql', 'select 1;');
  assert.throws(() => listarArquivos(dir), /lacuna/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('lacuna no histórico aplicado aborta', async () => {
  const dirMig = temp();
  const db = await schemaVazio();
  try {
    escrever(dirMig, '001-a.sql', 'create table a (id integer primary key);');
    escrever(dirMig, '002-b.sql', 'create table b (id integer primary key);');
    await migrar(db, dirMig, { antesDeAplicar: resguardoFalso() });

    // Apaga o registro da 001 mas mantém o da 002: histórico com buraco.
    await db.executar("delete from _migrations where nome = '001-a.sql'");
    await assert.rejects(() => planejar(db, dirMig), /lacuna no histórico/);
  } finally {
    await derrubar(db);
    fs.rmSync(dirMig, { recursive: true, force: true });
  }
});

test('MIGRATION QUE FALHA reverte e não conta como aplicada', async () => {
  const dirMig = temp();
  const db = await schemaVazio();
  try {
    escrever(dirMig, '001-ok.sql', 'create table a (id integer primary key);');
    escrever(
      dirMig,
      '002-ruim.sql',
      'create table b (id integer primary key);\nESTA LINHA NAO E SQL;',
    );

    await assert.rejects(
      () => migrar(db, dirMig, { antesDeAplicar: resguardoFalso() }),
      (e) => {
        assert.ok(e instanceof ErroDeMigracao);
        assert.match(e.message, /falha ao aplicar "002-ruim\.sql"/);
        return true;
      },
    );

    // A 001 permanece; a 002 não deixou resíduo nenhum. O Postgres reverte DDL
    // num rollback igual ao SQLite, e é isso que este caso afirma.
    assert.equal(await versaoDoSchema(db), 1);
    assert.deepEqual((await listarAplicadas(db)).map((m) => m.nome), ['001-ok.sql']);
    assert.deepEqual(await tabelasDeUsuario(db), ['a'],
      'a tabela b da migration que falhou NÃO pode existir');
  } finally {
    await derrubar(db);
    fs.rmSync(dirMig, { recursive: true, force: true });
  }
});

test('RESGUARDO obrigatório em schema já migrado, e dispensado no vazio', async () => {
  const dirMig = temp();
  const db = await schemaVazio();
  try {
    escrever(dirMig, '001-a.sql', 'create table a (id integer primary key);');

    const resguardo = resguardoFalso();
    const primeira = await migrar(db, dirMig, { antesDeAplicar: resguardo });
    assert.equal(primeira.backup, null, 'schema vazio não gera resguardo');
    assert.equal(resguardo.chamadas.length, 0);

    // Agora chega uma migration nova num schema que já tem histórico.
    escrever(dirMig, '002-b.sql', 'create table b (id integer primary key);');
    const segunda = await migrar(db, dirMig, { antesDeAplicar: resguardo });

    assert.equal(segunda.backup, 'resguardo:002-b.sql', 'o rótulo do resguardo volta ao chamador');
    assert.deepEqual(resguardo.chamadas, [{ schema: db.schema, migration: '002-b.sql' }]);
    assert.deepEqual(await tabelasDeUsuario(db), ['a', 'b']);
  } finally {
    await derrubar(db);
    fs.rmSync(dirMig, { recursive: true, force: true });
  }
});

test('migration pendente sem resguardo é recusada', async () => {
  const dirMig = temp();
  const db = await schemaVazio();
  try {
    escrever(dirMig, '001-a.sql', 'create table a (id integer primary key);');
    await migrar(db, dirMig);

    escrever(dirMig, '002-b.sql', 'create table b (id integer primary key);');
    await assert.rejects(
      () => migrar(db, dirMig, { antesDeAplicar: null }),
      /nenhum resguardo foi informado/,
    );
    assert.deepEqual(await tabelasDeUsuario(db), ['a'], 'a recusa é ANTES de tocar no schema');
  } finally {
    await derrubar(db);
    fs.rmSync(dirMig, { recursive: true, force: true });
  }
});
