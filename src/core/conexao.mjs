/**
 * conexao.mjs — o pool de Postgres (ADR-0060), e a quarta saída de rede.
 *
 * Módulo-global de propósito (armadilha 64): Fluid Compute reaproveita a
 * instância entre invocações, e um pool criado dentro do handler abriria uma
 * conexão nova a cada chamada até estourar `max_connections` do Postgres.
 *
 * O host NUNCA é literal aqui — vem de `DATABASE_URL`/`DATABASE_URL_SESSAO`
 * (regra 9), e é isso que o portão de `tests/conexao.test.mjs` afirma.
 *
 * `rejectUnauthorized: false`: o pooler do Supabase serve um certificado cuja
 * cadeia não bate com a CA padrão do Node (`SELF_SIGNED_CERT_IN_CHAIN`,
 * medido). A conexão continua cifrada — só não valida a cadeia.
 */
import pg from 'pg';
import process from 'node:process';

export class ErroDeConexao extends Error {
  constructor(mensagem, causa) {
    super(mensagem);
    this.name = 'ErroDeConexao';
    if (causa) this.cause = causa;
  }
}

function poolMax() {
  const valor = Number(process.env.YF_PG_POOL_MAX);
  return Number.isInteger(valor) && valor > 0 ? valor : 3;
}

let instancia;

/** O pool módulo-global, criado uma vez. Usa o pooler (porta 6543, `DATABASE_URL`). */
export function pool() {
  if (instancia) return instancia;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new ErroDeConexao('DATABASE_URL não está definida');
  }
  instancia = new pg.Pool({
    connectionString,
    max: poolMax(),
    ssl: { rejectUnauthorized: false },
  });
  return instancia;
}

/**
 * Fecha o pool e ESPERA o evento de fim — nunca um `setTimeout` (armadilha
 * 68/M-BL-04). Idempotente: chamar sem pool aberto não faz nada.
 */
export async function fechar() {
  if (!instancia) return;
  const alvo = instancia;
  instancia = undefined;
  await alvo.end();
}
