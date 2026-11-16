/**
 * banco.test.mjs — a camada de dados sobre Postgres (O.2b).
 *
 * ⛔ Os testes que TOCAM O BANCO pulam sem `DATABASE_URL`, nunca reprovam — a
 * suíte não pode ficar refém do `.env` de cada máquina. Os que só exercitam
 * validação de forma rodam sempre, porque não dependem de rede nenhuma.
 *
 * ⚠️ Cada teste cria e destrói o PRÓPRIO schema temporário, no banco de
 * DESENVOLVIMENTO (§0.2 do plano), e o `drop schema … cascade` acontece no
 * `finally` — inclusive quando o teste falha. Um schema órfão por rodada
 * vermelha viraria lixo que ninguém varre.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import process from 'node:process';
import { carregarEnv } from '../src/core/env.mjs';
import { pool, fechar as fecharPool } from '../src/core/conexao.mjs';
import { prepararBanco } from '../src/app.mjs';
import {
  ErroDeBanco,
  abrir,
  schemaDoTenant,
  transacao,
  emTransacao,
  verificarIntegridade,
  tabelasDeUsuario,
  tamanhoDoBancoBytes,
  fechar,
} from '../src/core/banco.mjs';

carregarEnv();

const TEM_BANCO = Boolean(process.env.DATABASE_URL);

/** Slug sorteado: sem hífen e sem caixa alta, para caber em `%I` sem citação. */
const novoSlug = () => `tb${crypto.randomBytes(6).toString('hex')}`;

/**
 * Cria um schema de assinante descartável, roda `fn(banco)`, e o destrói.
 *
 * ⛔ `format('%I')` no servidor, nunca concatenação em JS (armadilha 61), e o
 * nome vai COMPLETO no `drop` — nada de `current_schema()` (armadilha 65).
 */
async function comSchema(fn) {
  const slug = novoSlug();
  const schema = schemaDoTenant(slug);
  const p = pool();
  await p.query(`do $$ begin execute format('create schema %I', ${literalSeguro(schema)}); end $$;`);
  const banco = abrir(schema);
  try {
    return await fn(banco, schema);
  } finally {
    await fechar(banco);
    await p.query(`do $$ begin execute format('drop schema %I cascade', ${literalSeguro(schema)}); end $$;`);
  }
}

/**
 * O nome do schema como LITERAL SQL, e não como identificador concatenado.
 *
 * ⚠️ Isto é o ajudante de TESTE, e existe porque `create schema` não aceita
 * `$1` (armadilha 61). O nome já passou por `schemaDoTenant`, que só devolve
 * `tenant_` + `[a-z0-9-]`; a citação aqui é a segunda cinta.
 */
function literalSeguro(nome) {
  if (!/^tenant_[a-z0-9][a-z0-9-]*$/.test(nome)) throw new Error('nome de schema fora da forma');
  return `'${nome}'`;
}

const criarTabela = (banco) =>
  banco.executar(`create table itens (
     item_id bigint generated always as identity primary key,
     nome text not null,
     valor_centavos bigint not null default 0
   )`);

// ---------------------------------------------------------------------------
// Forma do schema — sem rede.
// ---------------------------------------------------------------------------

test('abrir — recusa schema fora da forma, e nunca ecoa a entrada de volta', () => {
  for (const ruim of ['', '   ', 'public', 'util', 'extensions', 'tenant_', '../etc', 'TENANT_abc', 'tenant_ab']) {
    assert.throws(() => abrir(ruim, { pool: {} }), ErroDeBanco, `deveria recusar ${JSON.stringify(ruim)}`);
  }
  // A mensagem não pode conter a entrada: ela pode ter vindo do cliente.
  try {
    abrir('tenant_INJECAO"; drop schema registro cascade; --', { pool: {} });
    assert.fail('deveria ter lançado');
  } catch (e) {
    assert.ok(!/INJECAO|drop schema/i.test(e.message), `a mensagem ecoou a entrada: ${e.message}`);
  }
});

test('abrir — aceita `registro` e um tenant bem formado; `public` NUNCA (regra 17)', () => {
  assert.equal(abrir('registro', { pool: {} }).schema, 'registro');
  assert.equal(abrir('tenant_abc', { pool: {} }).schema, 'tenant_abc');
  assert.throws(() => abrir('public', { pool: {} }), ErroDeBanco);
});

test('schemaDoTenant — o teto é 56, e 57 é recusado (mina 1: `max_identifier_length`)', () => {
  const cabe = 'a'.repeat(56);
  const estoura = 'a'.repeat(57);
  assert.equal(schemaDoTenant(cabe), `tenant_${cabe}`);
  assert.equal(`tenant_${cabe}`.length, 63);
  assert.throws(() => schemaDoTenant(estoura), ErroDeBanco);
});

// ---------------------------------------------------------------------------
// Contra o banco de desenvolvimento.
// ---------------------------------------------------------------------------

test('um / todos / executar — as três substituem .get(), .all() e .run()', async (t) => {
  if (!TEM_BANCO) return t.skip('DATABASE_URL ausente');
  await comSchema(async (banco) => {
    await criarTabela(banco);

    const inserido = await banco.executar('insert into itens (nome, valor_centavos) values ($1, $2)', ['café', 350]);
    assert.equal(inserido.linhas, 1, 'rowCount é o que substitui .changes (armadilha 56)');
    assert.deepEqual(inserido.rows, [], 'INSERT sem RETURNING devolve rows vazio, não erro (armadilha 62)');

    const um = await banco.um('select nome, valor_centavos from itens where nome = $1', ['café']);
    assert.equal(um.nome, 'café');

    assert.equal(await banco.um('select 1 as x from itens where nome = $1', ['inexistente']), null);

    await banco.executar('insert into itens (nome) values ($1)', ['pão']);
    const todos = await banco.todos('select nome from itens order by nome');
    assert.deepEqual(todos.map((r) => r.nome), ['café', 'pão']);
  });
});

test('RETURNING — o id de um INSERT vem por ele, nunca por lastInsertRowid (armadilha 55)', async (t) => {
  if (!TEM_BANCO) return t.skip('DATABASE_URL ausente');
  await comSchema(async (banco) => {
    await criarTabela(banco);
    const linha = await banco.um('insert into itens (nome) values ($1) returning item_id', ['x']);
    assert.ok(linha, 'RETURNING tem de devolver linha');
    assert.equal(typeof linha.item_id, 'number', 'o parser de `core/conexao.mjs` converte int8 na BORDA');
    assert.equal(linha.item_id, 1);
  });
});

/**
 * ⛔ ESTE CASO AFIRMAVA O CONTRÁRIO, e a inversão é a correção `c32a03d`.
 *
 * O `pg` desserializa `bigint` em STRING por padrão, e a razão dele é boa: o
 * intervalo de `int8` não cabe no `Number` do JS. O preço, aqui, é que
 * `valor_centavos` — que o ADR do dinheiro obriga a ser INTEIRO DE CENTAVOS —
 * chegava como `'-14590'`, e `soma + valor` CONCATENAVA em vez de somar. O
 * defeito saía como um número plausível num relatório: 19 falhas de
 * `strictEqual` e 11 de "contaId precisa ser inteiro" tinham esta única causa.
 *
 * `core/conexao.mjs` passa a converter no parser de tipo — na BORDA, uma vez,
 * para todo o app —, e a conversão tem GUARDA: um `int8` fora de
 * `Number.MAX_SAFE_INTEGER` continua saindo como string, porque perder precisão
 * em silêncio é exatamente o defeito que o padrão do `pg` existe para evitar.
 *
 * Os dois lados são medidos: o que cabe vira número, o que não cabe fica string.
 */
test('bigint — o que CABE em Number vira número; o que não cabe continua string (armadilha 52)', async (t) => {
  if (!TEM_BANCO) return t.skip('DATABASE_URL ausente');
  await comSchema(async (banco) => {
    await criarTabela(banco);
    await banco.executar('insert into itens (nome, valor_centavos) values ($1, $2), ($3, $4)', ['a', 1234, 'b', 1]);
    const linha = await banco.um('select sum(valor_centavos)::bigint as total from itens');
    assert.equal(typeof linha.total, 'number', 'a conversão acontece na BORDA');
    assert.equal(linha.total, 1235);

    // ⛔ O outro lado da guarda: um valor que estoura `Number.MAX_SAFE_INTEGER`
    // NÃO é convertido. Quem receber string onde esperava número vê na hora —
    // um teto de centavos que estoure 9 quatrilhões não é dinheiro, é defeito.
    const enorme = await banco.um("select '9223372036854775807'::bigint as gigante");
    assert.equal(typeof enorme.gigante, 'string', 'int8 fora do intervalo seguro perdeu precisão em silêncio');
  });
});

test('transacao — commit persiste; erro desfaz TUDO', async (t) => {
  if (!TEM_BANCO) return t.skip('DATABASE_URL ausente');
  await comSchema(async (banco) => {
    await criarTabela(banco);

    await transacao(banco, async (b) => {
      await b.executar('insert into itens (nome) values ($1)', ['commitado']);
      assert.equal(emTransacao(b), true);
    });
    assert.equal(emTransacao(banco), false, 'saiu da transação depois do commit');
    assert.ok(await banco.um('select 1 as x from itens where nome = $1', ['commitado']));

    await assert.rejects(
      transacao(banco, async (b) => {
        await b.executar('insert into itens (nome) values ($1)', ['descartado']);
        throw new Error('boom');
      }),
      /boom/,
    );
    assert.equal(await banco.um('select 1 as x from itens where nome = $1', ['descartado']), null);
    assert.equal(emTransacao(banco), false, 'a profundidade volta a 0 mesmo quando fn lança');
  });
});

test('transacao — SAVEPOINT: o aninhado falha, o de fora sobrevive inteiro', async (t) => {
  if (!TEM_BANCO) return t.skip('DATABASE_URL ausente');
  await comSchema(async (banco) => {
    await criarTabela(banco);

    await transacao(banco, async (b) => {
      await b.executar('insert into itens (nome) values ($1)', ['externo']);
      await assert.rejects(
        transacao(b, async (b2) => {
          await b2.executar('insert into itens (nome) values ($1)', ['interno']);
          throw new Error('interno falhou');
        }),
        /interno falhou/,
      );
      // Depois do ROLLBACK TO, a transação de fora continua utilizável — é isso
      // que o SAVEPOINT compra, e é o que um ROLLBACK inteiro teria destruído.
      await b.executar('insert into itens (nome) values ($1)', ['depois']);
    });

    const nomes = (await banco.todos('select nome from itens order by nome')).map((r) => r.nome);
    assert.deepEqual(nomes, ['depois', 'externo']);
  });
});

test('armadilha 60 — o cliente volta ao pool só DEPOIS do commit: transação que falha não leva a outra junto', async (t) => {
  if (!TEM_BANCO) return t.skip('DATABASE_URL ausente');
  await comSchema(async (banco, schema) => {
    await criarTabela(banco);
    // Dois handles do MESMO schema: cada transação tem de tomar o próprio
    // cliente. Se `transacao()` devolvesse o cliente antes do COMMIT, as duas
    // acabariam na mesma conexão e o ROLLBACK de uma apagaria a outra.
    const outro = abrir(schema);

    // ⛔ SEM `await` aqui (AUD-015, A12-101). Com ele a transação boa terminava
    // inteira antes de a ruim ser chamada: as duas rodavam em SÉRIE, e o caso
    // ficava verde com um `transacao()` que devolve o cliente antes do commit.
    const boa = transacao(banco, async (b) => { // await-ok: fica em voo de propósito; é esperada mais abaixo
      await b.executar('insert into itens (nome) values ($1)', ['sobrevivente']);
      // Segura a transação aberta enquanto a outra falha, para que as duas se
      // sobreponham de verdade — sem isso o teste passaria por acidente.
      await b.um('select pg_sleep(0.2) as _');
      return 'ok';
    });

    const ruim = assert.rejects(
      transacao(outro, async (b) => {
        await b.executar('insert into itens (nome) values ($1)', ['perdida']);
        throw new Error('a outra falhou');
      }),
      /a outra falhou/,
    );

    assert.equal(await boa, 'ok');
    await ruim;
    await fechar(outro);

    const nomes = (await banco.todos('select nome from itens order by nome')).map((r) => r.nome);
    assert.deepEqual(nomes, ['sobrevivente'], 'a que falhou não levou a que deu certo');
  });
});

test('search_path — é LOCAL à transação e não vaza entre assinantes (regra 20)', async (t) => {
  if (!TEM_BANCO) return t.skip('DATABASE_URL ausente');
  await comSchema(async (a, schemaA) => {
    await comSchema(async (b, schemaB) => {
      assert.notEqual(schemaA, schemaB);
      await criarTabela(a);
      await a.executar('insert into itens (nome) values ($1)', ['de A']);

      // B não tem a tabela `itens`: se o `search_path` de A tivesse vazado para
      // a conexão emprestada a B, esta consulta acharia os dados de A.
      await assert.rejects(b.todos('select nome from itens'), (e) => e.code === '42P01');

      await criarTabela(b);
      assert.deepEqual(await b.todos('select nome from itens'), [], 'B enxerga a PRÓPRIA tabela, vazia');
      assert.equal((await a.todos('select nome from itens')).length, 1);
    });
  });
});

test('search_path — `public` fica de fora, e é isso que denuncia objeto criado lá (regra 17)', async (t) => {
  if (!TEM_BANCO) return t.skip('DATABASE_URL ausente');
  await comSchema(async (banco) => {
    const linha = await banco.um('select current_setting($1) as caminho', ['search_path']);
    assert.ok(!/\bpublic\b/.test(linha.caminho), `public entrou no search_path: ${linha.caminho}`);
    assert.match(linha.caminho, /util/);
  });
});

/**
 * ⛔ O VAZAMENTO QUE O `search_path` FAZ EM SILÊNCIO — achado B-4 da Fase Q.
 *
 * Os dois casos acima medem o `search_path` com o schema EXISTINDO. O que não
 * era medido, e custou caro:
 *
 * `caminhoDeBusca` monta `'<schema>, util, extensions'`. Um schema que **não
 * existe** é ignorado pelo Postgres sem erro nenhum, e todo nome sem
 * qualificação passa a resolver no PRÓXIMO da lista — `util`. Medido em
 * 21/08/2026, contra o banco de desenvolvimento: `prepararTenant` de um slug
 * inexistente devolveu `versaoSchema: 2` e `select count(*) from categorias`
 * respondeu 62, lendo tabelas que estavam dentro de `util` — um schema de
 * assinante inteiro, materializado ali por este mesmo defeito.
 *
 * ⚠️ O efeito é o colapso do ADR-0041: TODO assinante sem schema compartilharia
 * as MESMAS tabelas, escrevendo o dado um do outro, sem um erro para denunciar.
 * E não é hipotético — é o estado em que fica quem paga pelo webhook do Stripe
 * e ainda não abriu o app.
 *
 * São DUAS afirmações, e as duas são necessárias:
 *
 *   1. `util` não tem TABELA nenhuma. Enquanto tiver, um schema faltante tem
 *      onde cair, e o vazamento volta a ser possível;
 *   2. `prepararBanco` **recusa** um schema que não existe, em vez de abrir um
 *      handle que resolve noutro lugar.
 */
test('ISOLAMENTO — `util` não tem tabela nenhuma, senão o schema faltante cai lá (B-4)', async (t) => {
  if (!TEM_BANCO) return t.skip('DATABASE_URL ausente');
  const { rows } = await pool().query(
    `select table_name from information_schema.tables
      where table_schema = 'util' order by table_name`,
  );
  assert.deepEqual(rows.map((r) => r.table_name), [],
    'há tabela em `util`: um assinante sem schema resolveria nela, e todos dividiriam o mesmo banco');
});

test('ISOLAMENTO — `prepararBanco` RECUSA schema inexistente, e não abre handle mudo (B-4)', async (t) => {
  if (!TEM_BANCO) return t.skip('DATABASE_URL ausente');
  const fantasma = schemaDoTenant(novoSlug());
  await assert.rejects(
    () => prepararBanco({ schema: fantasma, silencioso: true }),
    /não existe/i,
    'abriu um schema que não existe — o search_path resolveria em `util`',
  );
});

test('verificarIntegridade — os três fatos do B2, no lugar dos PRAGMAs', async (t) => {
  if (!TEM_BANCO) return t.skip('DATABASE_URL ausente');
  await comSchema(async (banco) => {
    // Sem `_migrations`, o problema é de CONECTIVIDADE/schema, e é reportado —
    // nunca engolido num default (armadilha 51).
    const semTabela = await verificarIntegridade(banco);
    assert.equal(semTabela.ok, false);
    assert.equal(semTabela.problemas[0].tipo, 'conectividade');

    await banco.executar('create table _migrations (numero int primary key, nome text not null)');
    await banco.executar('insert into _migrations (numero, nome) values (1, $1)', ['001-inicial']);

    const limpo = await verificarIntegridade(banco);
    assert.deepEqual(limpo, { ok: true, problemas: [], versaoSchema: 1 });

    const pendente = await verificarIntegridade(banco, { pendentes: ['002-nova'] });
    assert.equal(pendente.ok, false);
    assert.deepEqual(pendente.problemas, [{ tipo: 'migracao_pendente', detalhe: '002-nova' }]);
  });
});

test('tabelasDeUsuario e tamanhoDoBancoBytes — descrevem ESTE schema, não o que o search_path apontar', async (t) => {
  if (!TEM_BANCO) return t.skip('DATABASE_URL ausente');
  await comSchema(async (banco) => {
    assert.deepEqual(await tabelasDeUsuario(banco), []);
    await criarTabela(banco);
    assert.deepEqual(await tabelasDeUsuario(banco), ['itens']);

    const bytes = await tamanhoDoBancoBytes(banco);
    assert.equal(typeof bytes, 'number');
    assert.ok(Number.isSafeInteger(bytes) && bytes > 0, `tamanho inesperado: ${bytes}`);
  });
});

test('fechar — solta o cliente emprestado sem fechar o pool (armadilha 64)', async (t) => {
  if (!TEM_BANCO) return t.skip('DATABASE_URL ausente');
  const banco = abrir('registro');
  await fechar(banco); // sem transação aberta: não faz nada, e não explode
  assert.equal(await banco.um('select 1 as x').then((r) => r.x), 1, 'o pool continua vivo depois de fechar()');
});

test.after(async () => {
  await fecharPool();
});
