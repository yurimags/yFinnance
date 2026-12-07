/**
 * esquemas.mjs — o ciclo de vida de um SCHEMA. O que `core/tenant.mjs` fazia
 * com diretórios (ADR-0060).
 *
 * ## Por que é um módulo separado de `banco.mjs`
 *
 * `banco.mjs` abre um handle para um schema que **já existe** — ele nem
 * conecta, e não sabe criar nada. Um `create schema` acontece antes disso, na
 * conexão crua, e é a única parte do app que emite DDL de nome variável.
 * Concentrar essas quatro operações num arquivo é o que torna possível auditar
 * a superfície inteira de injeção de schema lendo 100 linhas.
 *
 * ## ⛔ Como o nome do schema chega ao SQL, e por que NUNCA por concatenação
 *
 * O Postgres não aceita parâmetro (`$1`) onde vai um identificador — é
 * limitação do protocolo, não deste código. A saída NÃO é montar a string em
 * JS; é mandar o nome como PARÂMETRO para uma função do banco que o valida e o
 * cita, e deixar o `execute` acontecer lá dentro:
 *
 *   - `util.slug_valido($1)` recusa a forma errada;
 *   - `util.schema_do_tenant($1)` devolve `tenant_<slug>` ou LEVANTA;
 *   - `quote_ident` cita o resultado.
 *
 * São TRÊS cintas, e a de JS (`FORMA_TENANT`, em `core/tenant.mjs`) é a
 * primeira, antes de a string sair do processo. ⛔ Nenhuma delas é redundante:
 * a de JS protege contra chamada interna errada, e as do banco protegem contra
 * um caminho de código que um dia esqueça a de JS.
 *
 * ## ⛔ `dropSchema` é a QUINTA operação que destrói dado de cliente sem volta
 *
 * `drop schema tenant_<slug> cascade` apaga o financeiro inteiro de uma pessoa
 * e não há desfazer. Ela tem o mesmo tratamento das outras quatro (regra 6):
 * o chamador confirma, e a função **recusa** um nome que não tenha passado por
 * `schemaDoTenant` — nunca um nome livre.
 */
import { pool as poolPadrao, poolProvisionamento } from './conexao.mjs';
import { ErroDeBanco, emTransacao } from './banco.mjs';
import { FORMA_TENANT } from './tenant.mjs';

/**
 * Os schemas que este módulo NUNCA apaga nem cria por engano.
 *
 * ⛔ `registro` está aqui apesar de ser criado por `criarRegistro`: o que a
 * lista proíbe é ele cair no caminho de assinante, onde `dropSchema` mora.
 */
const INTOCAVEIS = new Set(['public', 'util', 'extensions', 'registro', 'information_schema']);

/** O schema da plataforma. Um só, com nome fixo — não é de assinante nenhum. */
export const SCHEMA_REGISTRO = 'registro';

function exigirSlug(slug) {
  const s = String(slug ?? '').trim();
  // A primeira das três cintas. As outras duas são `util.slug_valido` e
  // `util.schema_do_tenant`, no lado do banco.
  if (!FORMA_TENANT.test(s)) {
    // O slug NÃO entra na mensagem: pode ter vindo do cliente, e ecoar entrada
    // literal em erro é refletor de conteúdo (mesma regra de `ErroDeTenant`).
    throw new ErroDeBanco('identificador de assinante fora da forma');
  }
  return s;
}

/**
 * Aplica o bootstrap do BANCO — `extensions`, `util` e as três funções.
 *
 * ⚠️ Roda uma vez por BANCO, e não uma vez por assinante. É idempotente por
 * construção (`if not exists` / `or replace`), e por isso NÃO passa pelo
 * executor de migrations: não há histórico a guardar de algo que se pode
 * reaplicar sem consequência.
 *
 * ⛔ Exige a conexão de SESSÃO (porta 5432), não o pooler: `create extension`
 * pede privilégio que o papel do pooler pode não ter, e a falha aparece só na
 * criação do primeiro assinante.
 */
export async function aplicarBootstrap(sql, { pool = null } = {}) {
  const p = pool ?? poolPadrao();
  const cliente = await p.connect();
  try {
    await cliente.query(sql);
  } finally {
    cliente.release();
  }
}

/**
 * Cria o schema de um assinante. Devolve o nome do schema criado.
 *
 * ⛔ Recusa se já existir, e a recusa é a mesma disciplina do `tenantExiste` que
 * ela substitui: um schema que já existe é o banco de alguém, e o custo de
 * errar aqui é destruir dado de cliente pagante. Com tenant sorteado de 128
 * bits isto é inalcançável na prática — e fica exatamente por isso, porque a
 * guarda barata é a que sobrevive.
 */
export async function criarSchema(slug, { pool = null } = {}) {
  const s = exigirSlug(slug);
  const p = pool ?? poolPadrao();
  const cliente = await p.connect();
  try {
    // O nome sai daqui como PARÂMETRO, e o `create schema` acontece dentro do
    // banco, sobre o resultado já validado e citado por `%I`.
    //
    // ⛔ NÃO tente trocar isto por um bloco `do $$ … $$` com `$1`: bloco anônimo
    // não recebe parâmetro. Foi tentado e falhou com `bind message supplies 1
    // parameters, but prepared statement "" requires 0`. O motivo inteiro está
    // no cabeçalho de `util.criar_schema_de_tenant`, no bootstrap.
    const r = await cliente.query('select util.criar_schema_de_tenant($1) as schema', [s]);
    return r.rows[0].schema;
  } finally {
    cliente.release();
  }
}

/** Cria o schema da plataforma, se ele não existir. Nome fixo — sem parâmetro. */
export async function criarRegistro({ pool = null } = {}) {
  const p = pool ?? poolPadrao();
  const cliente = await p.connect();
  try {
    await cliente.query('create schema if not exists registro');
    return SCHEMA_REGISTRO;
  } finally {
    cliente.release();
  }
}

/** O schema de um assinante existe? */
export async function schemaExiste(slug, { pool = null } = {}) {
  const s = exigirSlug(slug);
  const p = pool ?? poolPadrao();
  const r = await p.query('select 1 from pg_namespace where nspname = util.schema_do_tenant($1)', [s]);
  return r.rowCount > 0;
}

/**
 * ⛔ Um NOME DE SCHEMA existe? Não é o mesmo que `schemaExiste`, e a diferença
 * é o que evita o vazamento do achado B-4.
 *
 * `schemaExiste` recebe o SLUG de um assinante e o converte. Esta recebe o nome
 * já montado — `registro`, `tenant_x`, o que for — porque quem precisa dela é
 * `prepararBanco`, que trabalha em nomes de schema e não em slugs.
 *
 * ## Por que ela nasceu
 *
 * `abrir(schema)` monta `search_path = '<schema>, util, extensions'`. Um schema
 * que NÃO EXISTE é ignorado em silêncio pelo Postgres, e todo nome sem
 * qualificação passa a resolver no PRÓXIMO da lista: `util`. Medido em
 * 21/08/2026 — `prepararTenant` de um slug inexistente devolveu
 * `versaoSchema: 2` e `select count(*) from categorias` respondeu 62, lendo as
 * tabelas de `util`. Todo assinante nesse estado compartilharia o MESMO banco,
 * que é o colapso que o ADR-0041 existe para impedir.
 *
 * ⚠️ Não há como o `search_path` denunciar isso sozinho: silêncio é o
 * comportamento documentado do Postgres para schema inexistente no caminho. A
 * conferência tem de ser explícita, e tem de estar ANTES da primeira consulta.
 */
export async function nomeDeSchemaExiste(nome, { pool = null } = {}) {
  const p = pool ?? poolPadrao();
  const r = await p.query('select 1 from pg_namespace where nspname = $1', [String(nome ?? '')]);
  return r.rowCount > 0;
}

/**
 * Os slugs de todos os assinantes que têm schema. Substitui `listarTenants`.
 *
 * ⚠️ Lê do CATÁLOGO, e não de `registro.assinantes`: a diferença entre as duas
 * listas é o que `contarAssinantes` chama de `esquemasOrfaos` — dado de cliente
 * que nenhuma listagem por assinante alcança.
 */
export async function listarSchemasDeTenant({ pool = null } = {}) {
  const p = pool ?? poolPadrao();
  const r = await p.query(
    `select nspname from pg_namespace
      where nspname like 'tenant\\_%' and nspname <> 'tenant_modelo'
      order by nspname`,
  );
  return r.rows.map((x) => x.nspname.slice('tenant_'.length)).filter((s) => FORMA_TENANT.test(s));
}

/**
 * ⛔ APAGA O SCHEMA DE UM ASSINANTE. Dado de cliente, sem volta.
 *
 * A quinta das cinco operações da regra 6. Não tem modo seco aqui de propósito:
 * o modo seco é do CHAMADOR (`descreverExclusao`, `varrerRetencao`), que é
 * quem sabe se a retenção venceu. Uma função que apaga e também finge apagar é
 * uma função em que um `if` errado vira perda de dado.
 */
export async function dropSchema(slug, { pool = null, banco = null } = {}) {
  const s = exigirSlug(slug);
  const alvo = `tenant_${s}`;
  if (INTOCAVEIS.has(alvo) || INTOCAVEIS.has(s)) {
    throw new ErroDeBanco('recusado: este schema não é de assinante');
  }
  if (banco) {
    if (!emTransacao(banco)) throw new ErroDeBanco('dropSchema com banco exige uma transação aberta');
    return (await banco.um('select util.dropar_schema_de_tenant($1) as schema', [s])).schema;
  }
  const p = pool ?? poolProvisionamento();
  const cliente = await p.connect();
  try {
    const r = await cliente.query('select util.dropar_schema_de_tenant($1) as schema', [s]);
    return r.rows[0].schema;
  } finally {
    cliente.release();
  }
}

/**
 * ⛔ NÃO EXISTE `criarSchemaDeTeste` AQUI, e a ausência é decisão.
 *
 * A tentação era um par de funções com prefixo próprio (`t_…`) para o schema
 * temporário de cada suíte. Ele teria de ser aceito por `validarSchema` em
 * `core/banco.mjs`, que hoje só admite `registro` ou `tenant_<slug>` — ou seja,
 * a suíte compraria uma terceira forma de schema que só existe em teste, e
 * afrouxaria a validação do caminho de produção para acomodá-la.
 *
 * A suíte usa SLUG SORTEADO na forma de assinante (`tenant_t<aleatório>`), e
 * com isso testa o caminho real: as mesmas três cintas, a mesma
 * `util.schema_do_tenant`, o mesmo `dropSchema`. Ver `tests/ajuda.mjs`.
 */
