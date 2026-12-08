/** Coordena nascimento e exclusão de um titular entre processos/instâncias. */
import { AsyncLocalStorage } from 'node:async_hooks';
import { transacao } from './banco.mjs';
import { poolCoordenacao } from './conexao.mjs';
import { validarTenant } from './tenant.mjs';

const CONTEXTO = new AsyncLocalStorage();
const CICLO_OCUPADO = Symbol();

function chaveDoCiclo(tenant) {
  validarTenant(tenant);
  return 'ciclo-tenant:' + tenant;
}

/** Lê um snapshot sem reter conexão do runtime enquanto aguarda exclusão. */
export async function lerComCicloTenant(tenant, banco, executar) {
  const ler = (fn = executar) => transacao(banco, fn, { repetivel: true, somenteLeitura: true });
  if (!tenant) return ler();

  const chave = chaveDoCiclo(tenant);
  const resultado = await ler(async (db) => {
    // O DELETE toma a trava exclusiva antes da transação de exclusão. A
    // tentativa aqui precisa ser imediata para não bloquear seu pool.
    const { adquirida } = await db.um('select pg_try_advisory_xact_lock_shared(hashtextextended($1, 0)) as adquirida', [chave]);
    return adquirida ? executar(db) : CICLO_OCUPADO;
  });
  if (resultado !== CICLO_OCUPADO) return resultado;

  // O empréstimo do runtime já voltou ao pool. Se o DELETE tiver concluído
  // quando a leitura recomeçar, o roteador confirma a ausência e devolve 404.
  return comCicloTenant(tenant, ler, { compartilhado: true });
}

export async function comCicloTenant(tenant, executar, { compartilhado = false } = {}) {
  const chave = chaveDoCiclo(tenant);
  const atual = CONTEXTO.getStore();
  if (atual?.ativo && atual.tenant === tenant) {
    if (atual.compartilhado && !compartilhado) throw new Error('ciclo compartilhado não pode promover para exclusivo');
    return executar();
  }
  if (atual?.ativo) throw new Error('ciclos de titulares diferentes não podem ser aninhados');
  const cliente = await poolCoordenacao().connect();
  const estado = { tenant, compartilhado, ativo: true };
  try {
    await cliente.query('begin');
    const trava = compartilhado ? 'pg_advisory_xact_lock_shared' : 'pg_advisory_xact_lock';
    await cliente.query(`select ${trava}(hashtextextended($1, 0))`, [chave]);
    let resultado;
    try { resultado = await CONTEXTO.run(estado, executar); }
    finally { estado.ativo = false; }
    await cliente.query('commit');
    return resultado;
  } catch (e) {
    try { await cliente.query('rollback'); } catch (rollback) { e.erroDeRollback ??= rollback; }
    throw e;
  } finally { estado.ativo = false; cliente.release(); }
}
