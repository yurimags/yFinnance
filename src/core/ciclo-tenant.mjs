/** Coordena nascimento e exclusão de um titular entre processos/instâncias. */
import { AsyncLocalStorage } from 'node:async_hooks';
import { poolCoordenacao } from './conexao.mjs';
import { validarTenant } from './tenant.mjs';

const CONTEXTO = new AsyncLocalStorage();

export async function comCicloTenant(tenant, executar, { compartilhado = false } = {}) {
  validarTenant(tenant);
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
    await cliente.query(`select ${trava}(hashtextextended($1, 0))`, ['ciclo-tenant:' + tenant]);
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
