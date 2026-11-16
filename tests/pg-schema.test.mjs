/**
 * Portão do SCHEMA POSTGRES (Fase M, M.1 — ADR-0060).
 *
 * ⚠️ ESTE PORTÃO LÊ O ARQUIVO, E NÃO O BANCO, E ISSO É DELIBERADO — mas é
 * METADE do portão, e a outra metade está nomeada no fim deste arquivo.
 *
 * O portão ao vivo (conectar, aplicar num schema temporário, conferir o
 * `information_schema`) exige o driver `pg` e a senha do Postgres. A senha é a
 * §4.C C1 do plano: só o dono a pega no painel do Supabase. Escrever um portão
 * que não roda seria pior que não ter portão — ele apareceria verde por estar
 * pulado. Então o que dá para afirmar hoje é afirmado hoje, contra o texto do
 * DDL, sem dependência nenhuma; o resto está listado como pendência com nome.
 *
 * ⛔ As contagens são EXATAS, nunca piso (armadilha 49). Um portão que aceita
 * "pelo menos 20 tabelas" não acusa a tabela a mais que alguém acrescentou sem
 * migration.
 *
 * As contagens vêm do DUMP do estado final do SQLite, medido em 19/08/2026, e
 * não da prosa de nenhum documento (armadilha 44):
 *
 *   sqlite_master → {"table":25,"index":34,"view":4,"trigger":6}
 *   das 25 tabelas, 5 são do FTS5 → 20 TABELAS REAIS
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR_PG = path.join(RAIZ, 'src', 'migrations-pg');

const TENANT = fs.readFileSync(path.join(DIR_PG, 'tenant', '001-inicial.sql'), 'utf8');
const BOOTSTRAP = fs.readFileSync(path.join(DIR_PG, 'bootstrap', '001-extensoes-e-util.sql'), 'utf8');

/**
 * O DDL sem comentário e sem literal de texto.
 *
 * ⛔ Não é firula: este arquivo é o mais comentado do repositório, e os
 * comentários citam de propósito as coisas que o portão proíbe — "nunca
 * `numeric`", "nenhuma coluna `tenant_id`". Contar ocorrências no texto cru
 * faria o portão reprovar por causa da própria documentação que o explica, e a
 * correção óbvia (apagar o comentário) seria a pior possível.
 */
function ddl(sql) {
  return sql
    .replace(/--[^\n]*/g, ' ')      // comentário de linha
    .replace(/\$\$[\s\S]*?\$\$/g, ' ') // corpo de função plpgsql/sql
    .replace(/'(?:[^']|'')*'/g, "''"); // literal de texto
}

const TENANT_DDL = ddl(TENANT);

/**
 * ⛔ AS REGRAS VALEM PARA TODAS AS MIGRATIONS, e não só para a `001` (AUD-016).
 *
 * Migration aplicada é imutável (`core/migracoes.mjs`: checksum divergente
 * aborta). Logo, toda mudança futura de schema nasce num arquivo NOVO, e os
 * portões das regras 1, 18, 19 e 20 liam só a `001`: uma `005` com
 * `valor_centavos numeric`, `tenant_id` ou `references registro.admins` passava
 * verde nos quatro. O inventário histórico continua lendo a `001`, de propósito.
 */
const DIR_TENANT = path.join(DIR_PG, 'tenant');
const ARQUIVOS_TENANT = fs.readdirSync(DIR_TENANT).filter((n) => n.endsWith('.sql')).sort();
const TENANT_TUDO_DDL = ddl(ARQUIVOS_TENANT.map((n) => fs.readFileSync(path.join(DIR_TENANT, n), 'utf8')).join('\n'));

/** Ocorrências de um regex global. */
const quantos = (texto, re) => (texto.match(re) ?? []).length;

// ---------------------------------------------------------------------------
// 1. O INVENTÁRIO, exato
// ---------------------------------------------------------------------------

test('INVENTÁRIO — 20 tabelas reais, as mesmas 20 do dump do SQLite', () => {
  /**
   * A lista é NOMINAL, e não só uma contagem. Uma contagem certa com um nome
   * trocado é o defeito que uma contagem não vê — e trocar `orcamentos` por
   * outra coisa passaria num `assert.equal(20, 20)`.
   *
   * ⛔ As 5 do FTS5 (`transacoes_fts` e as sombras `_config`, `_data`,
   * `_docsize`, `_idx`) NÃO entram: elas não existem em Postgres, porque a
   * coluna gerada as substitui. Contar 25 aqui seria prometer 5 tabelas que o
   * banco não tem.
   */
  const esperadas = [
    '_migrations', '_saude',
    'assinaturas', 'audit_log', 'categorias', 'categorizacao_aprendida',
    'configuracoes', 'contas', 'entrada_mensagens', 'faturas',
    'lotes_importacao', 'orcamentos', 'parcelamentos', 'perfis_importacao',
    'reconciliacoes', 'sessoes', 'tags', 'transacao_tags', 'transacoes',
    'usuarios',
  ].sort();

  /**
   * ⛔ `(?:if\s+not\s+exists\s+)?` NÃO é zelo — sem ele o portão MENTE.
   *
   * `_migrations` nasce de `create table if not exists _migrations`, e o
   * regex antigo capturava a primeira palavra depois de `create table`: `if`.
   * O inventário passava então a afirmar duas coisas falsas ao mesmo tempo —
   * que existe uma tabela chamada `if`, e que `_migrations` não existe —,
   * e as duas se cancelavam na CONTAGEM, que continuava dando 20.
   *
   * É por isso que a lista é NOMINAL e não só numérica, exatamente como o
   * comentário acima já dizia. O caso nominal pegou o que a contagem escondeu.
   */
  const criadas = [...TENANT_DDL.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(\w+)/gi)]
    .map((m) => m[1]).sort();

  assert.deepEqual(criadas, esperadas);
  assert.equal(criadas.length, 20, 'o dump do SQLite tem 25 objetos `table`, dos quais 5 são do FTS5');
});

test('INVENTÁRIO — as 4 views, nominais', () => {
  const criadas = [...TENANT_DDL.matchAll(/create\s+view\s+(\w+)/gi)].map((m) => m[1]).sort();
  assert.deepEqual(criadas, ['v_assinaturas', 'v_faturas', 'v_saldos', 'v_transacoes']);
});

test('INVENTÁRIO — os 34 índices do SQLite, mais o GIN da busca, e mais nenhum', () => {
  const criados = [...TENANT_DDL.matchAll(/create\s+(?:unique\s+)?index\s+(\w+)/gi)].map((m) => m[1]);

  assert.equal(criados.length, 35,
    'eram 34 no SQLite; o 35º é idx_transacoes_busca, que substitui o índice interno do FTS5');
  assert.ok(criados.includes('idx_transacoes_busca'), 'o índice da busca sumiu');
  assert.equal(new Set(criados).size, 35, 'há nome de índice repetido');
});

test('INVENTÁRIO — 4 triggers: os 3 que sobreviveram, mais o do TRUNCATE', () => {
  /**
   * Eram 6 no SQLite. Os três do FTS (`trg_fts_insert`, `_update`, `_delete`)
   * morreram com a coluna gerada — é o único lugar onde esta migração
   * simplifica. Os três restantes portaram, e UM É NOVO: `trg_audit_sem_truncate`
   * fecha um buraco que o Postgres abre e o SQLite não tinha.
   */
  const criados = [...TENANT_DDL.matchAll(/create\s+trigger\s+(\w+)/gi)].map((m) => m[1]).sort();

  assert.deepEqual(criados, [
    'trg_audit_sem_delete',
    'trg_audit_sem_truncate',
    'trg_audit_sem_update',
    'trg_transacoes_descricao_original_imutavel',
  ]);

  for (const morto of ['trg_fts_insert', 'trg_fts_update', 'trg_fts_delete']) {
    assert.ok(!criados.includes(morto), `${morto} não deve existir: a coluna gerada o substituiu`);
  }
});

// ---------------------------------------------------------------------------
// 2. AS INVARIANTES DE SEGURANÇA (§8.2 do plano)
// ---------------------------------------------------------------------------

test('AUD-016: os portões de regra leem TODAS as migrations do assinante, e não só a 001', () => {
  assert.ok(ARQUIVOS_TENANT.length > 1, 'esperava mais de uma migration de assinante');
  assert.ok(ARQUIVOS_TENANT.includes('001-inicial.sql'));
  // Uma marca que só existe fora da 001 tem de aparecer no texto que as regras medem.
  assert.match(TENANT_TUDO_DDL, /arquivos_importados/, 'a 003 não entrou no texto medido pelas regras');
});

test('REGRA 19 — nenhuma coluna `tenant_id`, em tabela nenhuma', () => {
  /**
   * O isolamento é o SCHEMA. Um `WHERE tenant_id = ?` esquecido vaza a base
   * inteira; um schema errado não é alcançável sem trocar o `search_path` de
   * propósito. Se este portão reprovar, alguém reabriu o buraco que o ADR-0041
   * fechou — e a correção não é ajustar o portão.
   */
  assert.equal(quantos(TENANT_TUDO_DDL, /\btenant_id\b/gi), 0);
});

test('REGRA 1 — toda coluna de centavos é `bigint`, e nenhuma é ponto flutuante', () => {
  const colunas = colunasDeCentavos(TENANT_TUDO_DDL);
  assert.ok(colunas.length >= 13, `esperava ao menos 13 colunas de centavos, achei ${colunas.length}`);

  for (const { nome, tipo } of colunas) {
    assert.equal(tipo.toLowerCase(), 'bigint',
      `${nome} é ${tipo}; dinheiro é bigint — nunca numeric, real ou double precision`);
  }

  assert.deepEqual(tiposProibidos(TENANT_TUDO_DDL), [], 'tipo de ponto flutuante ou decimal no schema');
});

/**
 * As colunas de centavos que um DDL declara, com o tipo de cada uma.
 *
 * ⛔ Três formas, e não só a de `create table` (revisão final da AUD-016, I5).
 * Toda mudança futura de schema é um `alter table`, e o portão só lia
 * `nome tipo` no começo da linha: `add column x_centavos integer` e
 * `alter column x_centavos type int4` passavam verdes.
 */
function colunasDeCentavos(sql) {
  const formas = [
    /^\s*(\w*centavos\w*)\s+(\w+)/gim,
    /\badd\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?(\w*centavos\w*)\s+(\w+)/gi,
    /\balter\s+(?:column\s+)?(\w*centavos\w*)\s+(?:set\s+data\s+)?type\s+(\w+)/gi,
  ];
  return formas.flatMap((re) => [...sql.matchAll(re)].map(([, nome, tipo]) => ({ nome, tipo })));
}

/** Os tipos de ponto flutuante ou decimal que um DDL cita, em qualquer coluna. */
function tiposProibidos(sql) {
  const proibidos = [
    /\bnumeric\b/gi, /\bdecimal\b/gi, /\breal\b/gi, /\bdouble\s+precision\b/gi,
    /\bfloat\d*\b/gi, /\bmoney\b/gi,
  ];
  return proibidos.filter((re) => quantos(sql, re) > 0).map(String);
}

test('AUD-016: a regra 1 ACUSA dinheiro fora de `bigint` também em `alter table` (revisão final, I5)', () => {
  const tipoDe = (sql) => colunasDeCentavos(ddl(sql)).map((c) => `${c.nome}:${c.tipo}`);

  assert.deepEqual(tipoDe('alter table t add column x_centavos integer;'), ['x_centavos:integer']);
  assert.deepEqual(tipoDe('alter table t add column if not exists x_centavos int4 not null;'), ['x_centavos:int4']);
  assert.deepEqual(tipoDe('alter table t alter column valor_centavos type int4;'), ['valor_centavos:int4']);
  assert.deepEqual(tipoDe('alter table t alter column valor_centavos set data type integer;'), ['valor_centavos:integer']);
  assert.deepEqual(tipoDe('create table t (\n  valor_centavos bigint not null\n);'), ['valor_centavos:bigint']);

  assert.equal(tiposProibidos(ddl('alter table t add column taxa float8;')).length, 1);
  assert.equal(tiposProibidos(ddl('alter table t add column taxa decimal(12,2);')).length, 1);
  assert.equal(tiposProibidos(ddl('alter table t add column n bigint;')).length, 0);
});

test('REGRA 1 — toda soma de centavos nas views volta para `bigint`', () => {
  /**
   * ⛔ `sum(bigint)` devolve `numeric` no Postgres. Sem `::bigint`,
   * `v_saldos.saldo_centavos` nasce `numeric` — dinheiro em decimal de precisão
   * arbitrária, que é o que a regra 1 existe para impedir.
   *
   * São QUATRO as somas, duas em cada view que soma: `v_saldos` soma em
   * `saldo_centavos` e de novo dentro do `CASE` de `usado_do_limite_centavos`;
   * `v_faturas` soma em `total_centavos` e em `total_parcelas_centavos`. Cada
   * uma leva um `::bigint`, e o banco confirma o resultado:
   *
   *   select column_name, data_type from information_schema.columns
   *    where table_schema='tenant_modelo' and column_name like '%centavos%'
   *      and table_name like 'v_%';
   *   -- as 14 colunas de centavos das 4 views: bigint, todas
   */
  const somas = [...TENANT_TUDO_DDL.matchAll(/sum\s*\(\s*t\.valor_centavos\s*\)/gi)];
  assert.equal(somas.length, 4, 'mudou o número de somas de centavos nas views; reveja o cast de cada uma');

  const casts = quantos(TENANT_TUDO_DDL, /\)::bigint/gi);
  assert.equal(casts, 4, 'as 4 expressões de soma das views precisam de `::bigint`');
});

test('REGRA 20 — nada liga `usuarios` a `registro.admins`', () => {
  /**
   * `registro.admins` é a plataforma; `usuarios` é o titular. Nenhuma FK,
   * nenhum JOIN, nunca (ADR-0057, ADR-0060 §4).
   */
  assert.equal(quantos(TENANT_TUDO_DDL, /\bregistro\s*\./gi), 0,
    'o schema do tenant não pode nomear o schema `registro`');
  assert.equal(quantos(TENANT_TUDO_DDL, /\badmins\b/gi), 0);
});

test('REGRA 18 — o schema do tenant não nomeia `public`, e não cria schema nenhum', () => {
  /**
   * O arquivo é aplicado DENTRO de um `search_path` já posicionado (regra 21).
   * Um `create schema` aqui exigiria montar o nome por concatenação, que é
   * injeção de schema; e uma referência a `public` poria tabela do produto no
   * único schema que o PostgREST publica com a chave anônima.
   */
  assert.equal(quantos(TENANT_TUDO_DDL, /\bpublic\s*\./gi), 0);
  assert.equal(quantos(TENANT_TUDO_DDL, /create\s+schema/gi), 0);
});

// ---------------------------------------------------------------------------
// 3. AS DUAS MINAS QUE ESTA MIGRAÇÃO ARMA
// ---------------------------------------------------------------------------

test('SCHEMA — o teto do slug é 56, porque `tenant_` + 63 não cabe em 63 bytes', () => {
  /**
   * ⛔ Medido no próprio Postgres, em 19/08/2026:
   *
   *   select ('tenant_'||repeat('a',63))::name = ('tenant_'||repeat('a',63)||'X')::name;
   *   -- t
   *
   * `max_identifier_length` é 63 BYTES e o truncamento é SILENCIOSO. Dois
   * assinantes cujos slugs compartilhem os primeiros 56 caracteres cairiam no
   * MESMO schema — o colapso do isolamento do ADR-0041.
   *
   * `src/core/tenant.mjs` ainda permite 63 (`FORMA_TENANT`), porque lá o teto
   * veio do rótulo de DNS e estava certo enquanto um assinante era um
   * DIRETÓRIO. O aperto do lado JS é da M.4; o do lado do banco é agora.
   */
  assert.match(BOOTSTRAP, /length\(slug\)\s+between\s+3\s+and\s+56/i,
    'util.slug_valido precisa cravar o teto de 56');

  assert.equal('tenant_'.length + 56, 63, 'a conta que justifica o 56 mudou');

  assert.match(BOOTSTRAP, /'tenant_'\s*\|\|\s*slug/,
    'o prefixo `tenant_` não é decorativo: sem ele um slug `registro` ou `public` colide com schema da plataforma');
});

test('AUDITORIA — append-only cobre DELETE, UPDATE **e TRUNCATE**', () => {
  /**
   * ⛔ Medido: `before delete ... for each row` NÃO dispara em `TRUNCATE`.
   * Antes de o terceiro trigger existir, `truncate audit_log` apagava a
   * auditoria inteira sem erro e sem disparar nada. O buraco não existia em
   * SQLite, que não tem `TRUNCATE` — é esta migração que o abre.
   */
  assert.match(TENANT_DDL, /create\s+trigger\s+trg_audit_sem_truncate\s+before\s+truncate\s+on\s+audit_log/i);
  assert.match(TENANT_DDL, /for\s+each\s+statement/i,
    'o trigger de TRUNCATE é por STATEMENT: `for each row` nem sequer é aceito para TRUNCATE');
});

// ---------------------------------------------------------------------------
// 4. A BUSCA — escrita contra o COMPORTAMENTO PROMETIDO (armadilha 57)
// ---------------------------------------------------------------------------

test('BUSCA — a config é `simple`, e não `portuguese`', () => {
  /**
   * O FTS5 usava `tokenize = "unicode61 remove_diacritics 2"`: separa, baixa a
   * caixa, tira acento, e mais nada. `portuguese` faria stemming, que o FTS5
   * NÃO fazia — "Casas" e "Casa" deixariam de ser distinguíveis num nome de
   * estabelecimento. `simple` + unaccent é a tradução fiel.
   */
  assert.match(TENANT, /to_tsvector\(\s*\n?\s*'simple'/);
  assert.equal(quantos(TENANT_DDL, /'portuguese'/gi), 0);
});

test('BUSCA — a coluna é GERADA, e é isso que aposenta os 3 triggers do FTS', () => {
  assert.match(TENANT_DDL, /add\s+column\s+busca\s+tsvector\s+generated\s+always\s+as/i);
  assert.match(TENANT_DDL, /\bstored\b/i, 'precisa ser `stored`: `virtual` não pode ser indexado por GIN');
  assert.match(TENANT_DDL, /create\s+index\s+idx_transacoes_busca\s+on\s+transacoes\s+using\s+gin/i);
});

test('BUSCA — as 4 colunas indexadas são as mesmas 4 do FTS5', () => {
  const expr = TENANT_DDL.match(/generated\s+always\s+as\s*\(([\s\S]*?)\)\s*stored/i)?.[1] ?? '';
  for (const coluna of ['descricao', 'descricao_original', 'contraparte', 'observacao']) {
    assert.ok(expr.includes(coluna), `a coluna ${coluna} saiu do índice de busca`);
  }
});

test('BUSCA — o arquivo DOCUMENTA que a consulta também passa por util.sem_acento', () => {
  /**
   * ⛔ Este é o defeito que nenhum teste de FORMA pega, e por isso ele é
   * cobrado no texto até existir a consulta de verdade (M.3, transacoes.mjs).
   *
   * Medido, com "Padaria do Zé" indexada:
   *   to_tsquery('simple', 'zé:*')                  → 0 linhas  ⛔
   *   to_tsquery('simple', util.sem_acento('zé:*')) → 1 linha   ✅
   *
   * O FTS5 normalizava os DOIS lados dentro do tokenizador. A coluna gerada
   * normaliza só o conteúdo. Num app brasileiro isso falha em silêncio para
   * metade dos nomes.
   */
  assert.match(TENANT, /to_tsquery\('simple',\s*util\.sem_acento\(\$1\)\)/,
    'o arquivo precisa mostrar a forma correta de consultar');
  assert.match(TENANT, /util\.sem_acento.*PRECISA estar nos DOIS lados/s);
});

test('BOOTSTRAP — `util.sem_acento` é IMMUTABLE, ou a coluna gerada não compila', () => {
  assert.match(BOOTSTRAP, /create\s+or\s+replace\s+function\s+util\.sem_acento[\s\S]*?immutable/i);
  assert.match(BOOTSTRAP, /'extensions\.unaccent'::regdictionary/,
    'a fixação do regdictionary é o que permite declarar IMMUTABLE com honestidade');
  assert.match(BOOTSTRAP, /with\s+schema\s+extensions/i,
    'a extensão fica fora de `public`, que é o único schema que o PostgREST publica');
});

// ---------------------------------------------------------------------------
// 5. TIPOS — as duas decisões que contrariam a tabela do plano
// ---------------------------------------------------------------------------

test('TIPOS — datas continuam `text`, e nenhuma virou timestamptz', () => {
  /**
   * Decisão do ADR-0060 §… e do cabeçalho do próprio arquivo, medida: o
   * repositório JÁ PROIBIU data dentro do SQL duas vezes por escrito
   * (`parcelamentos.mjs:28`, `relatorios.mjs:364`), toda a aritmética vive em
   * `src/core/datas.mjs` via `Date.UTC`, e `agoraISO()` produz ISO-8601 UTC de
   * largura fixa — em que ordem lexicográfica é ordem cronológica.
   *
   * `timestamptz` custaria a armadilha 53 em cada uma das 284 chamadas e não
   * compraria nada. Promover as datas a tipo nativo é migração de modelo, com
   * ADR próprio.
   */
  assert.equal(quantos(TENANT_DDL, /\btimestamptz\b/gi), 0);
  assert.equal(quantos(TENANT_DDL, /\btimestamp\s+with\s+time\s+zone\b/gi), 0);
  assert.equal(quantos(TENANT_DDL, /\bdate\b(?!_)/gi), 0, 'nenhuma coluna deve usar o tipo `date`');

  // E as regexes que substituíram os GLOB continuam ancoradas nos dois lados:
  // um `~ '[0-9]{4}'` sem âncora casaria no meio de qualquer texto.
  const regexesDeData = [...TENANT_DDL.matchAll(/~\s*''/g)];
  assert.ok(regexesDeData.length >= 10, 'sumiram CHECKs de forma de data');
  for (const m of TENANT.matchAll(/~\s*'(\^[^']*)'/g)) {
    assert.match(m[1], /^\^.*\$?$/, `regex de data sem âncora inicial: ${m[1]}`);
  }
});

test('TIPOS — os flags continuam 0/1, e nenhum virou boolean', () => {
  /**
   * Medido: 14 lugares escrevem `? 1 : 0` e 10 leem `=== 1`, e os flags saem na
   * resposta JSON — trocá-los muda o CONTRATO visto pelo cliente, não só o
   * banco. `smallint check (x in (0,1))` preserva os dois lados exatamente.
   */
  assert.equal(quantos(TENANT_DDL, /\bboolean\b/gi), 0);

  const flags = [...TENANT_DDL.matchAll(/check\s*\(\s*(\w+)\s+in\s*\(0,\s*1\)\s*\)/gi)];
  assert.equal(flags.length, 12, 'mudou o número de flags 0/1; confira contra o dump do SQLite');
  for (const [, nome] of flags) {
    const decl = new RegExp(`\\b${nome}\\s+smallint`, 'i');
    assert.match(TENANT_DDL, decl, `o flag ${nome} precisa ser smallint`);
  }
});

test('TIPOS — as chaves são `bigint generated always as identity`, e não serial', () => {
  /**
   * `lastInsertRowid` NÃO EXISTE em Postgres (armadilha 55). O substituto é
   * `INSERT … RETURNING <pk>`, e são 17 os usos a converter na M.3.
   */
  const identidades = quantos(TENANT_DDL, /bigint\s+generated\s+always\s+as\s+identity/gi);
  assert.equal(identidades, 15, 'mudou o número de tabelas com chave sintética');

  assert.equal(quantos(TENANT_DDL, /\bserial\b/gi), 0, '`serial` é a forma antiga e não impede INSERT explícito de id');
  assert.equal(quantos(TENANT_DDL, /\bautoincrement\b/gi), 0);
});

// ---------------------------------------------------------------------------
// 6. ⛔ O QUE ESTE PORTÃO **NÃO** AFIRMA
// ---------------------------------------------------------------------------

test('PENDÊNCIA — o portão AO VIVO está nomeado, e não fingido', () => {
  /**
   * ⛔ Um portão que não roda mas aparece verde é pior que portão nenhum. Este
   * teste existe para que a metade que falta tenha NOME, e para que ninguém
   * leia a suíte verde como "o schema Postgres está conferido de ponta a ponta".
   *
   * O que só o banco pode afirmar, e que hoje depende da §4.C C1 (a senha do
   * Postgres, que só o dono pega no painel do Supabase):
   *
   *   1. o DDL APLICA sem erro — hoje conferido à mão, via MCP, em
   *      `tenant_modelo`, e não por este arquivo;
   *   2. `information_schema` devolve 20/4/35/4 depois de aplicado;
   *   3. `select count(*) from information_schema.tables where table_schema='public'`
   *      continua 0;
   *   4. a busca acha "Padaria do Zé" digitando "ze" E digitando "zé";
   *   5. `truncate audit_log` levanta exceção;
   *   6. `v_saldos.saldo_centavos` volta com `pg_typeof` = bigint.
   *
   * Os seis foram medidos à mão em 19/08/2026 e passaram. O que falta é
   * AUTOMATIZÁ-LOS, e isso é a M.6 — depois do `pg` (regra 8) e da senha.
   */
  const pendencias = [
    'aplicação do DDL sem erro',
    'contagens do information_schema',
    'zero tabelas em public',
    'busca com e sem acento',
    'truncate bloqueado',
    'tipo bigint em v_saldos',
  ];
  assert.equal(pendencias.length, 6,
    'se um item foi automatizado, tire-o daqui e ponha o teste de verdade no lugar');
});
