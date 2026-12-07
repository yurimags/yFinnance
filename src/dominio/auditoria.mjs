/**
 * auditoria.mjs — o log append-only que responde "por que esse número mudou?".
 *
 * Toda escrita em entidade de negócio passa por aqui. Sem isso, um saldo
 * diferente do esperado vira arqueologia.
 *
 * ## ⚠️ Duas coisas mudaram com o Postgres, e as duas quebram em silêncio
 *
 * 1. **`antes` e `depois` continuam `text` com JSON dentro, não `jsonb`.** As
 *    funções abaixo fazem `JSON.stringify` na escrita e `JSON.parse` na leitura,
 *    e é esse par que define o formato. Com `jsonb`, o `pg` devolveria o objeto
 *    já montado e o `JSON.parse` lançaria `SyntaxError: "[object Object]" is not
 *    valid JSON` — em toda leitura da trilha. O schema foi corrigido para `text`
 *    justamente por isto; ver `src/migrations-pg/registro/001-inicial.sql` §2 (c).
 *
 * 2. **Os placeholders são POSICIONAIS.** `$1` é o primeiro valor do array, e
 *    não "o próximo `?`". Montar a lista de condições fora de ordem não dá erro
 *    de sintaxe: compara a coluna errada com o valor errado, calado. Por isso as
 *    duas funções de listagem fazem `params.push` ANTES de montar a condição, e
 *    derivam o índice de `params.length`.
 */

export async function registrar(db, { entidade, entidadeId = null, acao, antes = null, depois = null, contexto = '' }) {
  await db.executar(
    `insert into audit_log (timestamp, entidade, entidade_id, acao, antes, depois, contexto)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [
      new Date().toISOString(),
      entidade,
      entidadeId,
      acao,
      antes === null ? null : JSON.stringify(antes),
      depois === null ? null : JSON.stringify(depois),
      contexto,
    ],
  );
}

export async function listar(db, { entidade = null, entidadeId = null, limite = 200, desde = null } = {}) {
  const cond = [];
  const params = [];
  if (entidade) {
    params.push(entidade);
    cond.push(`entidade = $${params.length}`);
  }
  if (entidadeId !== null) {
    params.push(entidadeId);
    cond.push(`entidade_id = $${params.length}`);
  }
  if (desde) {
    params.push(desde);
    cond.push(`timestamp >= $${params.length}`);
  }
  const where = cond.length ? `where ${cond.join(' and ')}` : '';
  params.push(limite);

  const linhas = await db.todos(
    `select * from audit_log ${where} order by audit_id desc limit $${params.length}`,
    params,
  );
  return linhas.map((r) => ({
    ...r,
    antes: r.antes ? JSON.parse(r.antes) : null,
    depois: r.depois ? JSON.parse(r.depois) : null,
  }));
}

// ---------------------------------------------------------------------------
// A trilha do OPERADOR — outro schema, outra tabela, mesma disciplina
// ---------------------------------------------------------------------------

/**
 * ⛔ POR QUE NÃO É A MESMA TABELA.
 *
 * `audit_log` vive no SCHEMA de CADA assinante, e responde "por que este saldo
 * mudou?". A trilha de admin vive no REGISTRO, e responde "quem, daqui de
 * dentro, mexeu na conta de um cliente?". Gravar a segunda dentro do schema do
 * cliente teria dois defeitos ao mesmo tempo: entraria na exportação JSON e no
 * backup dele (regra 11 do README), e uma ação sobre um assinante cujo schema
 * ainda não nasceu — trocar o plano de quem pagou e nunca entrou — não teria
 * onde ser gravada. A trilha da plataforma não pode depender de o cliente já
 * ter schema.
 *
 * As duas funções abaixo são gêmeas de `registrar` e `listar` de propósito:
 * mesmo formato de `antes`/`depois` (JSON em texto), mesma ordem decrescente,
 * mesmo teto de `limite`. `diferenca()` serve às duas sem alteração.
 *
 * ⚠️ NÃO existe `atualizarAdmin` nem `excluirAdmin`, e a ausência é a
 * propriedade: a trilha é append-only por não haver código que a altere.
 * `tests/admin.test.mjs` afirma isso por varredura estática.
 *
 * ⛔ E agora há uma SEGUNDA cinta, que o SQLite não tinha: um trigger
 * `before truncate` na tabela. `before delete for each row` NÃO dispara em
 * `TRUNCATE`, e uma trilha que se esvazia com um comando não é trilha.
 */
export async function registrarAdmin(registro, {
  adminId = null, adminEmail, acao, alvoTenant = null, antes = null, depois = null, contexto = '',
}) {
  const minimizar = (valor) => {
    if (Array.isArray(valor)) return valor.map(minimizar);
    if (valor && typeof valor === 'object') return Object.fromEntries(Object.entries(valor)
      .filter(([campo]) => campo !== 'email').map(([campo,v])=>[campo,minimizar(v)]));
    return valor;
  };
  // A trilha do operador sobrevive à exclusão do assinante; não perpetua seu email.
  const estado = (valor) => valor === null ? null : JSON.stringify(alvoTenant === null ? valor : minimizar(valor));
  await registro.executar(
    `insert into admin_auditoria (timestamp, admin_id, admin_email, acao, alvo_tenant, antes, depois, contexto)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      new Date().toISOString(),
      // ⚠️ `admin_id` é `bigint` e volta como STRING das leituras; aqui ele vai
      // de VOLTA, e o `Number()` continua certo — a coluna aceita o número, e o
      // teto de 2^53 não é alcançável por uma tabela de operadores.
      adminId === null ? null : Number(adminId),
      String(adminEmail),
      String(acao),
      alvoTenant === null ? null : String(alvoTenant),
      estado(antes),
      estado(depois),
      String(contexto ?? ''),
    ],
  );
}

export async function listarAdmin(registro, { acao = null, alvoTenant = null, adminId = null, limite = 200, desde = null } = {}) {
  const cond = [];
  const params = [];
  if (acao) {
    params.push(acao);
    cond.push(`acao = $${params.length}`);
  }
  if (alvoTenant) {
    params.push(alvoTenant);
    cond.push(`alvo_tenant = $${params.length}`);
  }
  if (adminId !== null && adminId !== undefined) {
    params.push(Number(adminId));
    cond.push(`admin_id = $${params.length}`);
  }
  if (desde) {
    params.push(desde);
    cond.push(`timestamp >= $${params.length}`);
  }
  const where = cond.length ? `where ${cond.join(' and ')}` : '';
  params.push(Math.min(Math.max(Number(limite) || 200, 1), 500));

  const linhas = await registro.todos(
    `select * from admin_auditoria ${where} order by auditoria_id desc limit $${params.length}`,
    params,
  );
  return linhas.map((r) => ({
    ...r,
    antes: r.antes ? JSON.parse(r.antes) : null,
    depois: r.depois ? JSON.parse(r.depois) : null,
  }));
}

/** Diferença campo a campo, para o log não guardar a linha inteira à toa. */
export function diferenca(antes, depois) {
  const mudou = {};
  for (const k of new Set([...Object.keys(antes ?? {}), ...Object.keys(depois ?? {})])) {
    if (k === 'atualizado_em') continue;
    if (antes?.[k] !== depois?.[k]) mudou[k] = { de: antes?.[k] ?? null, para: depois?.[k] ?? null };
  }
  return mudou;
}
