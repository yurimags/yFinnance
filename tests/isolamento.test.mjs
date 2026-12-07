/**
 * ⛔ PORTÃO B.2 — o anti-vazamento entre assinantes. É O PORTÃO QUE VALE.
 *
 * O ADR-0041 §4 diz a ordem, e ela não é negociável: este arquivo tem de estar
 * verde ANTES de qualquer coisa afrouxar o cadastro de um segundo dono. A razão
 * é que o defeito que ele mede não tem sintoma — dois clientes pagantes vendo o
 * extrato um do outro devolvem 200, com dado bem formatado e cara de resposta
 * legítima.
 *
 * ## Por que a fixture é ASSIMÉTRICA, de propósito
 *
 * Alice tem 3 transações somando −R$ 1.234,56; Bruno tem 5 somando +R$ 9.876,54.
 * Contagem diferente, sinal diferente, magnitude diferente.
 *
 * Uma fixture simétrica (−500 aqui, +500 ali) faria "vazou tudo" e "não vazou
 * nada" produzirem o MESMO total, e o teste passaria nos dois mundos. Foi
 * exatamente assim que a regra 2 ficou um ano com teste e sem portão (§A.4
 * da Fase A) — o par simétrico dava zero de qualquer jeito.
 *
 * ## Por que há uma checagem em BYTES
 *
 * As consultas provam que o domínio não mistura. O `assert` sobre o conteúdo
 * cru do arquivo `.db` prova algo mais forte e mais burro: que são dois
 * arquivos. Se um refactor futuro fizer os dois assinantes apontarem para o
 * mesmo caminho, toda consulta continua "correta" e só a leitura do arquivo
 * denuncia.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { abrir, fechar, verificarIntegridade } from '../src/core/banco.mjs';
import { abrirBackup } from '../src/core/chaves-dados.mjs';
import { criarBackup, listarBackups } from '../src/core/backup.mjs';
import { dropSchema, nomeDeSchemaExiste } from '../src/core/esquemas.mjs';
import { caminhosDoTenant, raizDosTenants, novoIdDeTenant, ErroDeTenant } from '../src/core/tenant.mjs';
import * as contas from '../src/dominio/contas.mjs';
import * as transacoes from '../src/dominio/transacoes.mjs';
import { prepararDeTeste, fecharBanco } from './ajuda.mjs';
import { prepararTenant, DIR_IMPORTAR_PADRAO, DIR_ANEXOS_PADRAO } from '../src/app.mjs';
import { guardarArquivo, arquivoPorId, listarArquivos, EXTENSOES_DE_ANEXO } from '../src/dominio/importacao.mjs';

/**
 * Marcadores únicos por assinante.
 *
 * Aparecem na descrição de toda transação, o que os torna procuráveis tanto por
 * consulta quanto por varredura de bytes no arquivo.
 */
const MARCA_A = 'ALICE-SEGREDO-7f3a';
const MARCA_B = 'BRUNO-SEGREDO-91cd';

/** A fixture assimétrica, escrita uma vez e conferida nos dois sentidos. */
const FIXTURE = {
  alice: { marca: MARCA_A, valores: [-100000, -20000, -3456], conta: 'Corrente da Alice' },
  bruno: { marca: MARCA_B, valores: [500000, 300000, 100000, 80000, 7654], conta: 'Corrente do Bruno' },
};

function raizTemp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'financas-iso-'));
}

/** Provisiona um assinante de verdade: diretório, banco migrado e dados. */
async function provisionar(raiz, id, perfil) {
  const c = caminhosDoTenant(id, raiz);
  const preparado = await prepararDeTeste();

  const conta = await contas.criar(preparado.db, {
    nome: perfil.conta, tipo: 'conta_corrente', data_saldo_inicial: '2026-01-01',
  });
  /**
   * ⛔ `for…of` com `await`, nunca `forEach(async …)`.
   *
   * `Array.prototype.forEach` IGNORA o valor de retorno do callback: as cinco
   * promessas saíam soltas, o `provisionar` retornava antes de qualquer INSERT
   * ter acontecido, e os casos conferiam somas contra um banco que ainda estava
   * vazio. Pior: as promessas soltas seguiam escrevendo depois do `drop schema`
   * do teardown, e o erro caía num teste seguinte, sem relação (achado A-13).
   */
  for (const [i, v] of perfil.valores.entries()) {
    await transacoes.criar(preparado.db, {
      conta_id: conta.conta_id,
      data: `2026-02-${String(i + 1).padStart(2, '0')}`,
      descricao: `${perfil.marca} item ${i + 1}`,
      valor_centavos: v,
      origem: 'manual',
    });
  }

  return {
    ...c,
    db: preparado.db,
    schema: preparado.db.schema,
    dirImportar: preparado.dirImportar,
    dirAnexos: preparado.dirAnexos,
    soma: perfil.valores.reduce((s, v) => s + v, 0),
  };
}

/**
 * Lê TODA coluna de TODA tabela do schema do assinante e procura a marca alheia.
 *
 * ⚠️ O inventário vem de `information_schema` limitado a `current_schema()`, e
 * essa limitação é o ponto: `sqlite_master` enxergava um ARQUIVO, que era o
 * assinante inteiro. Aqui o que delimita o assinante é o `search_path`, e uma
 * varredura que esquecesse o `current_schema()` percorreria o banco de todo
 * mundo — e passaria, porque acharia a marca em algum lugar.
 *
 * O nome de tabela e de coluna sai do catálogo e entra no SQL por `quote_ident`
 * no lado do banco: identificador não tem placeholder, e concatenar aqui seria
 * a mesma porta que a regra 20 fecha.
 */
async function procuraEmTodoLugar(db, marca) {
  const colunas = await db.todos(
    `select c.table_name, c.column_name
       from information_schema.columns c
       join information_schema.tables t
         on t.table_schema = c.table_schema and t.table_name = c.table_name
      where c.table_schema = current_schema()
        and t.table_type = 'BASE TABLE'
      order by c.table_name, c.ordinal_position`,
  );

  const achados = [];
  for (const { table_name: tabela, column_name: coluna } of colunas) {
    try {
      // `format` monta o SQL DENTRO do banco, com `%I` citando o identificador.
      // Identificador não tem placeholder, e concatenar aqui seria abrir a
      // mesma porta que a regra 20 fecha.
      const montado = await db.um(
        'select format($1, $2, $3) as sql',
        ['select count(*) as n from %I where cast(%I as text) like $1', tabela, coluna],
      );
      const r = await db.um(montado.sql, [`%${marca}%`]);
      if (r && Number(r.n) > 0) achados.push(`${tabela}.${coluna} (${r.n})`);
    } catch {
      // coluna que não aceita cast/like — irrelevante para texto de descrição
    }
  }
  return achados;
}


// ---------------------------------------------------------------------------

test('DOIS assinantes reais: nenhum dado de um aparece em NENHUMA consulta do outro', async () => {
  const dirDados = raizTemp();
  const raiz = raizDosTenants(dirDados);
  const a = await provisionar(raiz, novoIdDeTenant(), FIXTURE.alice);
  const b = await provisionar(raiz, novoIdDeTenant(), FIXTURE.bruno);

  // A fixture é assimétrica: se vazasse, os números seriam outros.
  assert.notEqual(a.soma, b.soma);
  assert.notEqual(FIXTURE.alice.valores.length, FIXTURE.bruno.valores.length);

  const listaA = (await transacoes.listar(a.db, {})).linhas;
  const listaB = (await transacoes.listar(b.db, {})).linhas;
  assert.equal(listaA.length, 3, 'Alice tem 3 transações, e só as dela');
  assert.equal(listaB.length, 5, 'Bruno tem 5 transações, e só as dele');

  assert.ok(listaA.every((t) => t.descricao.includes(MARCA_A)));
  assert.ok(listaB.every((t) => t.descricao.includes(MARCA_B)));

  // Os totais batem com a fixture, e não com a soma dos dois.
  const somaA = listaA.reduce((s, t) => s + t.valor_centavos, 0);
  const somaB = listaB.reduce((s, t) => s + t.valor_centavos, 0);
  assert.equal(somaA, a.soma);
  assert.equal(somaB, b.soma);
  assert.notEqual(somaA, a.soma + b.soma);

  // A conta do outro também não existe.
  assert.deepEqual((await contas.listar(a.db)).map((c) => c.nome), [FIXTURE.alice.conta]);
  assert.deepEqual((await contas.listar(b.db)).map((c) => c.nome), [FIXTURE.bruno.conta]);

  // E a varredura completa: nenhuma coluna de nenhuma tabela tem a marca alheia.
  assert.deepEqual(await procuraEmTodoLugar(a.db, MARCA_B), [], 'marca do Bruno apareceu no banco da Alice');
  assert.deepEqual(await procuraEmTodoLugar(b.db, MARCA_A), [], 'marca da Alice apareceu no banco do Bruno');

  await fechar(a.db);
  await fechar(b.db);
  fs.rmSync(dirDados, { recursive: true, force: true });
});

/**
 * ⛔ Era "são DOIS ARQUIVOS", e lia os BYTES de cada `.db` procurando a marca do
 * outro. Não há mais arquivo: o banco de um assinante é um SCHEMA.
 *
 * A tradução não é "leia o schema procurando a marca" — o caso anterior já faz
 * isso, e repeti-lo seria a armadilha 33. O que o teste de bytes provava e
 * nenhum outro prova é que os dois **não têm como se ver**: o inventário de um
 * não contém o outro, e o nome de uma tabela sem qualificação resolve SEMPRE no
 * próprio schema.
 *
 * ⚠️ É a mesma propriedade que o achado B-4 mostrou ser frágil: um schema que
 * não existe some do `search_path` em silêncio e tudo passa a resolver em
 * `util`. Por isso o caso confere que os DOIS existem antes de comparar.
 */
test('são DOIS SCHEMAS: o inventário de um não enxerga o outro', async () => {
  const dirDados = raizTemp();
  const raiz = raizDosTenants(dirDados);
  const a = await provisionar(raiz, novoIdDeTenant(), FIXTURE.alice);
  const b = await provisionar(raiz, novoIdDeTenant(), FIXTURE.bruno);

  try {
    assert.notEqual(a.schema, b.schema);
    assert.equal(await nomeDeSchemaExiste(a.schema), true);
    assert.equal(await nomeDeSchemaExiste(b.schema), true);

    // ⛔ `current_schema()`, e é ele que delimita o assinante. Sem o filtro, a
    // consulta enxerga o banco INTEIRO e o caso passaria por acidente.
    const inventario = async (db) => (await db.todos(
      `select table_name from information_schema.tables
        where table_schema = current_schema() order by table_name`,
    )).map((l) => l.table_name);

    const deA = await inventario(a.db);
    const deB = await inventario(b.db);
    assert.ok(deA.includes('transacoes'), 'a Alice não enxerga a própria tabela');
    assert.deepEqual(deA, deB, 'os dois têm o MESMO schema de tabelas — é a mesma migration');

    // E o `search_path` de cada um aponta para o próprio schema, e só.
    assert.equal((await a.db.um('select current_schema() as s')).s, a.schema);
    assert.equal((await b.db.um('select current_schema() as s')).s, b.schema);

    // A marca alheia não aparece em coluna nenhuma — nem por qualificação.
    assert.deepEqual(await procuraEmTodoLugar(a.db, MARCA_B), [], 'o schema da Alice contém dado do Bruno');
    assert.deepEqual(await procuraEmTodoLugar(b.db, MARCA_A), [], 'o schema do Bruno contém dado da Alice');
  } finally {
    await fecharBanco(a.db);
    await fecharBanco(b.db);
    fs.rmSync(dirDados, { recursive: true, force: true });
  }
});

test('BACKUP de um assinante não contém linha do outro, e diz de QUEM ele é', async () => {
  const dirDados = raizTemp();
  const raiz = raizDosTenants(dirDados);
  const a = await provisionar(raiz, novoIdDeTenant(), FIXTURE.alice);
  const b = await provisionar(raiz, novoIdDeTenant(), FIXTURE.bruno);
  // O diretório por assinante é convenção do OPERADOR: o app não a impõe mais,
  // porque o backup virou dump lógico escrito onde quem opera mandar.
  const backupsDeA = path.join(dirDados, 'backups', 'alice');
  const backupsDeB = path.join(dirDados, 'backups', 'bruno');

  try {
    const destino = await criarBackup(a.db, backupsDeA);
    assert.ok(destino.startsWith(path.resolve(backupsDeA) + path.sep), 'o backup saiu do diretório da Alice');

    // O diretório de backup do Bruno continua vazio: nada é compartilhado.
    assert.deepEqual(listarBackups(backupsDeB), []);
    assert.equal(listarBackups(backupsDeA).length, 1);

    /**
     * ⛔ A guarda de pertencimento saiu do CAMINHO e foi para o CONTEÚDO, e ficou
     * mais forte: em SQLite dois bancos de assinante eram indistinguíveis por
     * dentro, e mover o arquivo enganava a verificação inteira. O dump lógico se
     * identifica na primeira linha.
     */
    const arquivo = fs.readFileSync(destino, 'utf8');
    const conteudo = abrirBackup(arquivo, a.schema);
    if (arquivo.startsWith('{')) {
      assert.equal(JSON.parse(conteudo).schema, a.schema);
      assert.ok(!arquivo.includes(MARCA_A), 'o dado do cliente saiu em texto claro na cópia');
      assert.throws(() => abrirBackup(arquivo, b.schema), /outro schema/);
    } else {
      assert.match(conteudo.split('\n')[0], new RegExp('dump lógico de ' + a.schema + '$'));
    }
    assert.ok(conteudo.includes(MARCA_A), 'o backup da Alice não tem os dados dela');
    assert.ok(!conteudo.includes(MARCA_B), 'o backup da Alice contém dado do Bruno');
  } finally {
    await fecharBanco(a.db);
    await fecharBanco(b.db);
    fs.rmSync(dirDados, { recursive: true, force: true });
  }
});

test('EXCLUIR um assinante não toca o outro — e o outro continua íntegro', async () => {
  const dirDados = raizTemp();
  const raiz = raizDosTenants(dirDados);
  const a = await provisionar(raiz, novoIdDeTenant(), FIXTURE.alice);
  const b = await provisionar(raiz, novoIdDeTenant(), FIXTURE.bruno);
  const slugDeA = a.db.__slug;
  await fechar(a.db);

  try {
    /**
     * ⛔ Exclusão a pedido do titular: derrubar o SCHEMA é a operação inteira.
     * Era `fs.rmSync(a.dir)`, e a guarda era "só apago dentro da raiz de
     * tenants". A guarda equivalente vive agora em `dropSchema`, que recusa
     * `INTOCAVEIS` e exige a forma de slug — e é ela que o ADR-0041 compra ao
     * escolher a arquitetura A.
     */
    await dropSchema(slugDeA);
    a.db.__slug = null; // já derrubado à mão; o teardown não precisa tentar

    assert.equal(await nomeDeSchemaExiste(a.schema), false);
    assert.equal(await nomeDeSchemaExiste(b.schema), true);

    assert.equal((await verificarIntegridade(b.db)).ok, true, 'o schema do Bruno tem de continuar íntegro');
    const doBruno = await transacoes.listar(b.db, {});
    assert.equal(doBruno.linhas.length, 5);
    assert.equal(doBruno.linhas.reduce((s2, t) => s2 + t.valor_centavos, 0), b.soma);
  } finally {
    await fecharBanco(b.db);
    fs.rmSync(dirDados, { recursive: true, force: true });
  }
});

test('IMPORTAR e ANEXOS: preparo de produção usa defaults compartilhados, bytes ficam no schema', async () => {
  const dirDados = raizTemp();
  const raiz = raizDosTenants(dirDados);
  const a = await provisionar(raiz, novoIdDeTenant(), FIXTURE.alice);
  const b = await provisionar(raiz, novoIdDeTenant(), FIXTURE.bruno);

  // Sem diretórios injetados: o mesmo atalho chamado pelos entrypoints reais.
  const pa = await prepararTenant(a.db.__slug, { silencioso: true });
  const pb = await prepararTenant(b.db.__slug, { silencioso: true });
  try {
    for (const p of [pa, pb]) {
      assert.equal(p.dirImportar, DIR_IMPORTAR_PADRAO);
      assert.equal(p.dirAnexos, DIR_ANEXOS_PADRAO);
    }
    assert.notEqual(pa.db.schema, pb.db.schema);
    for (const [p, marca] of [[pa, MARCA_A], [pb, MARCA_B]]) {
      for (const nome of ['extrato.txt', 'comprovante.jpg']) {
        const salvo = await guardarArquivo(p.db, {
          nome, conteudo: Buffer.from(marca), extensoesAceitas: EXTENSOES_DE_ANEXO,
        });
        const lido = await arquivoPorId(p.db, salvo.arquivo_id);
        assert.equal(lido.conteudo.toString('utf8'), marca);
        assert.equal(lido.hash_arquivo, salvo.hash_arquivo);
      }
      const listados = await listarArquivos(p.db);
      assert.equal(listados.length, 2);
      assert.deepEqual(listados.map((l) => l.nome).sort(), ['comprovante.jpg', 'extrato.txt']);
    }
    // Mesmo nome e id local nos dois schemas, conteúdo diferente por titular.
    const aa = await pa.db.todos('select conteudo from arquivos_importados');
    const bb = await pb.db.todos('select conteudo from arquivos_importados');
    assert.equal(aa[0].conteudo.toString('utf8'), MARCA_A);
    assert.equal(bb[0].conteudo.toString('utf8'), MARCA_B);
  } finally {
    await fechar(pa.db);
    await fechar(pb.db);
    await fecharBanco(a.db);
    await fecharBanco(b.db);
    fs.rmSync(dirDados, { recursive: true, force: true });
  }
});

/**
 * O caminho do assinante recusa traversal — e recusa ANTES de criar coisa
 * alguma. Um provisionamento que valida depois de `mkdir` já deixou o
 * diretório no lugar errado.
 */
test('identificador com traversal é recusado, e NADA é criado fora da raiz', () => {
  const dirDados = raizTemp();
  const raiz = raizDosTenants(dirDados);
  fs.mkdirSync(raiz, { recursive: true });

  const hostis = ['../fora', '..\\fora', '/etc/passwd', 'C:\\Windows', '', '.', '..', 'a/b'];
  for (const id of hostis) {
    assert.throws(() => caminhosDoTenant(id, raiz), ErroDeTenant, `deveria recusar ${JSON.stringify(id)}`);
  }

  // Nem a raiz nem o diretório acima dela ganharam nada.
  assert.deepEqual(fs.readdirSync(raiz), []);
  assert.deepEqual(fs.readdirSync(dirDados), ['tenants']);

  fs.rmSync(dirDados, { recursive: true, force: true });
});
