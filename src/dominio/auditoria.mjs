/**
 * auditoria.mjs — o log append-only que responde "por que esse número mudou?".
 *
 * Toda escrita em entidade de negócio passa por aqui. Sem isso, um saldo
 * diferente do esperado vira arqueologia.
 */

export function registrar(db, { entidade, entidadeId = null, acao, antes = null, depois = null, contexto = '' }) {
  db.prepare(
    `INSERT INTO audit_log (timestamp, entidade, entidade_id, acao, antes, depois, contexto)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    new Date().toISOString(),
    entidade,
    entidadeId,
    acao,
    antes === null ? null : JSON.stringify(antes),
    depois === null ? null : JSON.stringify(depois),
    contexto,
  );
}

export function listar(db, { entidade = null, entidadeId = null, limite = 200, desde = null } = {}) {
  const cond = [];
  const params = [];
  if (entidade) {
    cond.push('entidade = ?');
    params.push(entidade);
  }
  if (entidadeId !== null) {
    cond.push('entidade_id = ?');
    params.push(entidadeId);
  }
  if (desde) {
    cond.push('timestamp >= ?');
    params.push(desde);
  }
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
  params.push(limite);

  return db
    .prepare(`SELECT * FROM audit_log ${where} ORDER BY audit_id DESC LIMIT ?`)
    .all(...params)
    .map((r) => ({
      ...r,
      antes: r.antes ? JSON.parse(r.antes) : null,
      depois: r.depois ? JSON.parse(r.depois) : null,
    }));
}

// ---------------------------------------------------------------------------
// A trilha do OPERADOR — outro banco, outra tabela, mesma disciplina
// ---------------------------------------------------------------------------

/**
 * ⛔ POR QUE NÃO É A MESMA TABELA.
 *
 * `audit_log` vive no `financas.db` de CADA assinante, e responde "por que este
 * saldo mudou?". A trilha de admin vive no REGISTRO, e responde "quem, daqui de
 * dentro, mexeu na conta de um cliente?". Gravar a segunda dentro do banco do
 * cliente teria dois defeitos ao mesmo tempo: entraria na exportação JSON e no
 * backup dele (regra 11 do README), e uma ação sobre um assinante cujo banco
 * ainda não nasceu — trocar o plano de quem pagou e nunca entrou — não teria
 * onde ser gravada. A trilha da plataforma não pode depender de o cliente já
 * existir em disco.
 *
 * As duas funções abaixo são gêmeas de `registrar` e `listar` de propósito:
 * mesmo formato de `antes`/`depois` (JSON), mesma ordem decrescente, mesmo teto
 * de `limite`. `diferenca()` serve às duas sem alteração.
 *
 * ⚠️ NÃO existe `atualizarAdmin` nem `excluirAdmin`, e a ausência é a
 * propriedade: a trilha é append-only por não haver código que a altere.
 * `tests/admin.test.mjs` afirma isso por varredura estática, porque o SQLite não
 * sabe declarar append-only.
 */
export function registrarAdmin(registro, {
  adminId = null, adminEmail, acao, alvoTenant = null, antes = null, depois = null, contexto = '',
}) {
  registro.prepare(
    `INSERT INTO admin_auditoria (timestamp, admin_id, admin_email, acao, alvo_tenant, antes, depois, contexto)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    new Date().toISOString(),
    adminId === null ? null : Number(adminId),
    String(adminEmail),
    String(acao),
    alvoTenant === null ? null : String(alvoTenant),
    antes === null ? null : JSON.stringify(antes),
    depois === null ? null : JSON.stringify(depois),
    String(contexto ?? ''),
  );
}

export function listarAdmin(registro, { acao = null, alvoTenant = null, adminId = null, limite = 200, desde = null } = {}) {
  const cond = [];
  const params = [];
  if (acao) {
    cond.push('acao = ?');
    params.push(acao);
  }
  if (alvoTenant) {
    cond.push('alvo_tenant = ?');
    params.push(alvoTenant);
  }
  if (adminId !== null && adminId !== undefined) {
    cond.push('admin_id = ?');
    params.push(Number(adminId));
  }
  if (desde) {
    cond.push('timestamp >= ?');
    params.push(desde);
  }
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
  params.push(Math.min(Math.max(Number(limite) || 200, 1), 500));

  return registro
    .prepare(`SELECT * FROM admin_auditoria ${where} ORDER BY auditoria_id DESC LIMIT ?`)
    .all(...params)
    .map((r) => ({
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
