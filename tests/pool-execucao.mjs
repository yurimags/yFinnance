import pg from 'pg';
import { opcoesTlsPg } from '../src/core/tls-pg.mjs';

// O bootstrap cria yf_runtime NOLOGIN. Só no banco local de testes o
// operador assume esse papel. Fora dele é obrigatória a URL dedicada.
export async function poolDeExecucao(max) {
  const dedicada = process.env.YF_DATABASE_URL_TESTE_EXECUCAO;
  const url = new URL(dedicada || process.env.DATABASE_URL);
  if (!dedicada && url.hostname !== '127.0.0.1') throw Error('Informe YF_DATABASE_URL_TESTE_EXECUCAO');
  if (!dedicada) url.searchParams.set('options', '-c role=yf_runtime');
  const pool = new pg.Pool({ ...opcoesTlsPg(url.href), max });
  try {
    const { rows } = await pool.query(`select 1 from pg_roles where rolname = current_user
      and rolname = 'yf_runtime' and not rolsuper and not rolbypassrls`);
    if (rows.length !== 1) throw Error('Papel de execução inesperado');
    return pool;
  } catch (erro) {
    await pool.end();
    throw erro;
  }
}
