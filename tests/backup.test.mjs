/**
 * Portão 3b — backup, rotação e RESTAURAÇÃO (secao 4.4), agora sobre Postgres.
 *
 * O critério da secao 11 não mudou e é explícito: "restauração testada de
 * verdade". Um backup que nunca foi restaurado é uma suposição, não uma
 * garantia.
 *
 * ## ⛔ O que a mudança de banco fez com este portão
 *
 * O backup deixou de ser um ARQUIVO copiado e virou um DUMP LÓGICO: texto SQL
 * com os `insert`s, escrito pelo próprio `pg` (o cabeçalho de `core/backup.mjs`
 * diz por que não é `pg_dump`). Três consequências mudam o que dá para afirmar
 * aqui, e é melhor dizê-las do que descobrir na restauração de um cliente:
 *
 *   1. **o dump não leva DDL.** Restaurar é criar o schema, aplicar o DDL e só
 *      então rodar o dump por cima — e é exatamente isso que o caso de
 *      restauração faz, em vez de copiar arquivo por cima;
 *   2. **não existe `integrity_check`.** Aquilo verificava o ARQUIVO, que não
 *      existe mais. O que o substitui é o que sempre importou de verdade: ler
 *      de volta o que se gravou, num schema diferente;
 *   3. **o caso do WAL morreu com o SQLite.** Ele existia para provar que
 *      `VACUUM INTO` via a escrita que o `fs.copyFile` não via. Em Postgres o
 *      dump é uma consulta dentro de transação — o que ele vê é o que estava
 *      commitado. O caso continua aqui, com esse sentido: **o que acabou de ser
 *      commitado entra no dump.**
 *
 * A rotação de ARQUIVOS não mudou nada — ela governa nomes num diretório do
 * operador e nunca dependeu do banco. Só a extensão saiu de `.db` para `.sql`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { abrir, fechar, schemaDoTenant } from '../src/core/banco.mjs';
import { criarSchema, dropSchema } from '../src/core/esquemas.mjs';
import {
  criarBackup,
  listarBackups,
  listarBackupsPreMigracao,
  rotacionar,
  horasDesdeUltimoBackup,
  backupAutomatico,
  exportarJson,
  montarExportacao,
  dumpLogico,
} from '../src/core/backup.mjs';
import { abrirBackup } from '../src/core/chaves-dados.mjs';
import { slugDeTeste } from './ajuda.mjs';

function temp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'financas-bk-'));
}

/**
 * O DDL do cenário, guardado numa constante e não repetido.
 *
 * Ele é aplicado DUAS vezes — no schema original e no schema de restauração —
 * e é o que torna a restauração honesta: o dump não traz DDL, então o schema
 * de destino precisa nascer com a mesma forma. Duas cópias do texto
 * divergiriam, e o teste passaria a provar outra coisa.
 */
const DDL = `
  create table lancamentos (
    id bigint generated always as identity primary key,
    descricao text not null,
    valor_centavos bigint not null
  );
`;

/** Um schema temporário com o DDL aplicado, e nada dentro. */
async function schemaVazio() {
  const slug = slugDeTeste();
  await criarSchema(slug);
  const db = abrir(schemaDoTenant(slug));
  db.__slug = slug;
  await db.exec(DDL);
  return db;
}

/** O mesmo, com as três linhas do cenário. */
async function bancoComDados() {
  const db = await schemaVazio();
  for (const [descricao, valor] of [['Mercado', -12345], ['Salário', 500000], ['Assinatura', -2990]]) {
    await db.executar('insert into lancamentos (descricao, valor_centavos) values ($1, $2)', [descricao, valor]);
  }
  return db;
}

async function derrubar(db) {
  await fechar(db).catch(() => {});
  if (db?.__slug) await dropSchema(db.__slug).catch(() => {});
}

test('criarBackup gera um dump com os mesmos dados', async () => {
  const dir = temp();
  const db = await bancoComDados();
  try {
    const destino = await criarBackup(db, path.join(dir, 'backups'));
    assert.ok(fs.existsSync(destino));
    assert.ok(fs.statSync(destino).size > 0);
    assert.match(path.basename(destino), /^financas-\d{8}-\d{6}\.sql$/);

    const arquivo = fs.readFileSync(destino, 'utf8');
    const conteudo = abrirBackup(arquivo, db.schema);
    if (arquivo.startsWith('{')) {
      const copia = JSON.parse(conteudo);
      assert.equal(copia.schema, db.schema);
      const linhas = JSON.parse(copia.tabelas.lancamentos.dados);
      assert.equal(linhas.length, 3);
      assert.ok(linhas.some((l) => l.valor_centavos === -12345));
      assert.ok(linhas.some((l) => l.descricao === 'Salário'));
      assert.ok(!Object.hasOwn(copia.tabelas, '_migrations'));
    } else {
      assert.match(conteudo, /begin;/);
      assert.match(conteudo, /commit;/);
      assert.match(conteudo, /-12345/);
      assert.match(conteudo, /'Salário'/);
      assert.doesNotMatch(conteudo, /insert into "_migrations"/);
    }
  } finally {
    await derrubar(db);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('o dump enxerga a escrita que acabou de ser commitada', async () => {
  const dir = temp();
  const db = await bancoComDados();
  try {
    await db.executar('insert into lancamentos (descricao, valor_centavos) values ($1, $2)', ['Recém-gravado', -1]);

    const destino = await criarBackup(db, path.join(dir, 'backups'));
    const sql = abrirBackup(fs.readFileSync(destino, 'utf8'), db.schema);
    assert.match(sql, /Recém-gravado/, 'a linha recém-commitada tem de estar no dump');
  } finally {
    await derrubar(db);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('RESTAURAÇÃO DE VERDADE: derrubar o schema e voltar do dump', async () => {
  const dir = temp();
  const dirBk = path.join(dir, 'backups');
  const db = await bancoComDados();
  let destino = null;
  try {
    fs.mkdirSync(dirBk);
    destino = path.join(dirBk, 'legado.sql');
    fs.writeFileSync(destino, await dumpLogico(db));

    // O titular segue usando, e o schema depois se perde.
    await db.executar('insert into lancamentos (descricao, valor_centavos) values ($1, $2)', ['Depois do backup', -999]);
  } finally {
    await derrubar(db);
  }

  // Restauração: schema NOVO, DDL por cima, e só então o dump. É a sequência
  // que `npm run restaurar:tenant` executa, e a razão de o dump não bastar
  // sozinho.
  const restaurado = await schemaVazio();
  try {
    await restaurado.exec(fs.readFileSync(destino, 'utf8'));

    const linhas = (await restaurado.todos('select descricao from lancamentos order by id')).map((r) => r.descricao);
    assert.deepEqual(linhas, ['Mercado', 'Salário', 'Assinatura']);
    assert.ok(!linhas.includes('Depois do backup'), 'o dump é do estado ANTERIOR, como esperado');

    // ⚠️ E o schema restaurado é GRAVÁVEL. O dump usa `overriding system value`
    // para preservar os ids, o que deixa a sequência de identidade para trás —
    // quem restaura de verdade refaz o `setval`, e é por isso que este insert
    // sem id explícito é a asserção que denunciaria o esquecimento.
    await restaurado.executar(
      'select setval(pg_get_serial_sequence($1, $2), coalesce((select max(id) from lancamentos), 1))',
      [`${restaurado.schema}.lancamentos`, 'id'],
    );
    await restaurado.executar('insert into lancamentos (descricao, valor_centavos) values ($1, $2)', ['Depois de restaurar', -1]);
    assert.equal((await restaurado.um('select count(*) as n from lancamentos')).n, 4);
  } finally {
    await derrubar(restaurado);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('dois backups no mesmo segundo não se sobrescrevem', async () => {
  const dir = temp();
  const dirBk = path.join(dir, 'backups');
  const db = await bancoComDados();
  try {
    const instante = new Date('2026-01-15T12:00:00Z');

    const a = await criarBackup(db, dirBk, { agora: instante });
    const b = await criarBackup(db, dirBk, { agora: instante });
    assert.notEqual(a, b);
    assert.equal(fs.existsSync(a), true);
    assert.equal(fs.existsSync(b), true);
    assert.equal(listarBackups(dirBk).length, 2);
  } finally {
    await derrubar(db);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Rotação. Arquivos falsos: a rotação só olha nome e existência.
// ---------------------------------------------------------------------------

function semear(dirBk, nomes) {
  fs.mkdirSync(dirBk, { recursive: true });
  for (const n of nomes) fs.writeFileSync(path.join(dirBk, n), 'x');
}

test('rotação mantém 30 recentes e 12 mensais, e NUNCA apaga o mais novo', () => {
  const dir = temp();
  const dirBk = path.join(dir, 'backups');

  const nomes = [];
  // 24 meses, 3 backups por mês: 72 arquivos.
  for (let m = 0; m < 24; m++) {
    const ano = 2025 + Math.floor(m / 12);
    const mes = String((m % 12) + 1).padStart(2, '0');
    for (const dia of ['05', '15', '25']) {
      nomes.push(`financas-${ano}${mes}${dia}-120000.sql`);
    }
  }
  semear(dirBk, nomes);
  assert.equal(listarBackups(dirBk).length, 72);

  const maisNovo = listarBackups(dirBk)[0].nome;
  const r = rotacionar(dirBk);
  const restantes = listarBackups(dirBk).map((b) => b.nome);

  assert.ok(restantes.includes(maisNovo), 'o mais recente jamais pode ser removido');
  assert.ok(r.removidos.length > 0, 'com 72 arquivos algo tinha de sair');
  assert.equal(restantes.length + r.removidos.length, 72);

  // Os 30 mais recentes seguem lá.
  const esperados30 = nomes.slice().sort().reverse().slice(0, 30);
  for (const n of esperados30) assert.ok(restantes.includes(n), `sumiu um dos 30 recentes: ${n}`);

  // E há representante mensal para os 12 meses mais recentes.
  const mesesRestantes = new Set(restantes.map((n) => n.slice(10, 16)));
  assert.ok(mesesRestantes.size >= 12, `esperava >= 12 meses representados, veio ${mesesRestantes.size}`);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('rotação não mexe em backup pré-migração', () => {
  const dir = temp();
  const dirBk = path.join(dir, 'backups');
  const nomes = [];
  for (let i = 1; i <= 40; i++) nomes.push(`financas-202601${String(i % 28 + 1).padStart(2, '0')}-1200${String(i).padStart(2, '0')}.sql`);
  nomes.push('pre-migracao-003-20260101-120000.sql');
  nomes.push('pre-migracao-004-20260102-120000.sql');
  semear(dirBk, nomes);

  rotacionar(dirBk);
  assert.equal(listarBackupsPreMigracao(dirBk).length, 2, 'pré-migração fica fora da rotação de propósito');

  fs.rmSync(dir, { recursive: true, force: true });
});

test('rotação com poucos arquivos não remove nada', () => {
  const dir = temp();
  const dirBk = path.join(dir, 'backups');
  semear(dirBk, ['financas-20260101-120000.sql', 'financas-20260102-120000.sql']);
  const r = rotacionar(dirBk);
  assert.deepEqual(r.removidos, []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('rotação em diretório vazio ou inexistente não quebra', () => {
  const dir = temp();
  assert.deepEqual(rotacionar(path.join(dir, 'nao-existe')).removidos, []);
  assert.deepEqual(listarBackups(path.join(dir, 'nao-existe')), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Backup automático de 24 h
// ---------------------------------------------------------------------------

test('backup automático: gera se não há nenhum, pula se é recente', async () => {
  const dir = temp();
  const dirBk = path.join(dir, 'backups');
  const db = await bancoComDados();
  try {
    assert.equal(horasDesdeUltimoBackup(dirBk), null);

    const primeiro = await backupAutomatico(db, dirBk);
    assert.equal(primeiro.criado, true);
    assert.match(primeiro.motivo, /nenhum backup existente/);

    const segundo = await backupAutomatico(db, dirBk);
    assert.equal(segundo.criado, false, 'não gera dois backups na mesma abertura');

    // Envelhece o arquivo em 25 h e tenta de novo.
    const alvo = listarBackups(dirBk)[0].caminho;
    const velho = new Date(Date.now() - 25 * 3600 * 1000);
    fs.utimesSync(alvo, velho, velho);
    assert.ok(horasDesdeUltimoBackup(dirBk) > 24);

    const terceiro = await backupAutomatico(db, dirBk);
    assert.equal(terceiro.criado, true, 'passou de 24 h: tem de gerar');
  } finally {
    await derrubar(db);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Exportação JSON — garantia contra lock-in
// ---------------------------------------------------------------------------

test('exportação JSON é legível e completa', async () => {
  const dir = temp();
  const db = await bancoComDados();
  try {
    const destino = path.join(dir, 'export.json');

    const r = await exportarJson(db, destino);
    assert.equal(r.tabelas.lancamentos, 3);

    const conteudo = JSON.parse(fs.readFileSync(destino, 'utf8'));
    assert.equal(conteudo.formato, 'financas-export-v1');
    assert.equal(conteudo.dados.lancamentos.length, 3);
    assert.equal(conteudo.dados.lancamentos[0].valor_centavos, -12345);
    assert.equal(typeof conteudo.dados.lancamentos[0].valor_centavos, 'number');
    assert.ok(Number.isInteger(conteudo.dados.lancamentos[0].valor_centavos), 'centavos seguem inteiros no JSON');
    assert.equal(conteudo.dados.lancamentos[1].descricao, 'Salário', 'acento sobrevive ao round-trip');
  } finally {
    await derrubar(db);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// AUD-012 (A8-02): a exportação com anexo cabe na resposta e é legível
// ---------------------------------------------------------------------------

/** Um handle falso, só o que `montarExportacao` usa. Sem banco. */
function handleComAnexo(foto) {
  return {
    schema: 'tenant_exportacao',
    async todos(sql) {
      if (/information_schema/.test(sql)) return [{ table_name: 'arquivos_importados' }];
      return [{ arquivo_id: 7, nome: 'comprovante.jpg', bytes: foto.length, conteudo: foto, enviado_em: '2026-08-01T10:00:00.000Z' }];
    },
  };
}

test('AUD-012: uma foto de 300 KB não faz a exportação passar do teto da função (era 4,9 MiB)', async () => {
  const foto = Buffer.alloc(300 * 1024);
  for (let i = 0; i < foto.length; i++) foto[i] = (i * 31 + 7) % 256;

  const saida = await montarExportacao(handleComAnexo(foto));
  // O MESMO `JSON.stringify` do roteador (`src/http/rotas.mjs`), que é quem
  // escreve o corpo de `GET /api/retencao/exportar`.
  const corpo = JSON.stringify(saida, null, 2);

  assert.ok(
    corpo.length < 600 * 1024,
    `a resposta ficou com ${(corpo.length / 1024 / 1024).toFixed(1)} MiB para um anexo de 0,3 MiB`,
  );
});

test('AUD-012: o anexo sai em base64 com o tamanho, e volta byte a byte', async () => {
  const foto = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255, 137, 80, 78, 71]);

  const saida = await montarExportacao(handleComAnexo(foto));
  const linha = JSON.parse(JSON.stringify(saida)).dados.arquivos_importados[0];

  assert.deepEqual(Object.keys(linha.conteudo).sort(), ['base64', 'bytes'], 'o anexo precisa dizer em que formato está');
  assert.equal(linha.conteudo.bytes, foto.length);
  assert.ok(Buffer.from(linha.conteudo.base64, 'base64').equals(foto), 'o anexo não voltou igual');
  // O resto da linha não muda de forma.
  assert.equal(linha.nome, 'comprovante.jpg');
  assert.equal(linha.arquivo_id, 7);
});

test('AUD-012: anexo VENCIDO sai só com os metadados, sem os bytes (revisão final, I4)', async () => {
  const foto = Buffer.alloc(1024, 7);
  const db = {
    schema: 'tenant_exportacao',
    async todos(sql) {
      if (/information_schema/.test(sql)) return [{ table_name: 'arquivos_importados' }];
      return [
        { arquivo_id: 1, nome: 'velho.pdf', conteudo: foto, expira_em: '2026-01-01T00:00:00.000Z' },
        { arquivo_id: 2, nome: 'novo.pdf', conteudo: foto, expira_em: '2026-12-01T00:00:00.000Z' },
      ];
    },
  };

  const saida = await montarExportacao(db, { agora: new Date('2026-11-16T12:00:00.000Z') });
  const [velho, novo] = saida.dados.arquivos_importados;

  // O expurgo de 30 dias (A8-04) ainda não roda: sem isto, a exportação carrega
  // todo arquivo que o titular já enviou, e a soma volta a passar do teto.
  assert.deepEqual(velho.conteudo, { bytes: 1024, expirado: true });
  assert.equal(velho.nome, 'velho.pdf', 'o metadado do arquivo vencido continua na exportação');
  assert.equal(novo.conteudo.bytes, 1024);
  assert.ok(Buffer.from(novo.conteudo.base64, 'base64').equals(foto));
});
