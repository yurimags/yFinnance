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

/** Diferença campo a campo, para o log não guardar a linha inteira à toa. */
export function diferenca(antes, depois) {
  const mudou = {};
  for (const k of new Set([...Object.keys(antes ?? {}), ...Object.keys(depois ?? {})])) {
    if (k === 'atualizado_em') continue;
    if (antes?.[k] !== depois?.[k]) mudou[k] = { de: antes?.[k] ?? null, para: depois?.[k] ?? null };
  }
  return mudou;
}
