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
 * O Vercel valida o certificado do pooler com a CA configurada no ambiente.
 */
import pg from 'pg';
import process from 'node:process';
import * as log from './log.mjs';
import { protecaoHospedadaObrigatoria } from './ambiente-hospedado.mjs';
import { opcoesTlsPg } from './tls-pg.mjs';

/**
 * ⛔ `int8` (OID 20) volta como STRING, e é isso que quebra o dinheiro.
 *
 * O `pg` desserializa `bigint` em string por padrão, e a razão dele é boa: o
 * intervalo de `int8` não cabe no `Number` do JS. O preço, aqui, é que
 * `valor_centavos` — que o ADR do dinheiro obriga a ser INTEIRO DE CENTAVOS —
 * chega como `'-14590'`, e aí `'-14590' !== -14590` reprova a asserção, ou
 * pior: `soma + valor` concatena em vez de somar, e o defeito sai como um
 * número plausível num relatório.
 *
 * Medido em 21/08/2026: 19 falhas de `strictEqual` e 11 de "contaId precisa ser
 * inteiro" tinham esta única causa.
 *
 * A conversão é feita **com guarda**. Um `int8` fora de `Number.MAX_SAFE_INTEGER`
 * perde precisão silenciosamente, que é exatamente o defeito que o padrão do
 * `pg` existe para evitar — então esse caso continua saindo como string, e quem
 * receber uma string onde esperava número vai ver isso na hora. Um teto de
 * centavos que estoure 9 quatrilhões não é dinheiro: é defeito, e tem de doer.
 *
 * ⚠️ É global ao processo, por construção — `pg.types` não tem escopo por pool.
 * Fica aqui porque este é o único módulo que configura o `pg`, e porque toda
 * consulta do app passa por este pool.
 */
const OID_INT8 = 20;
pg.types.setTypeParser(OID_INT8, (texto) => {
  if (texto === null) return null;
  const n = Number(texto);
  return Number.isSafeInteger(n) ? n : texto;
});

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
let instanciaProvisionamento;
let instanciaCoordenacao;

/** O pool módulo-global, criado uma vez. Usa o pooler (porta 6543, `DATABASE_URL`). */
export function pool() {
  if (instancia) return instancia;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new ErroDeConexao('DATABASE_URL não está definida');
  }
  instancia = criarPool(connectionString, poolMax());
  return instancia;
}

export function poolProvisionamento() {
  const connectionString = process.env.YF_DATABASE_URL_PROVISIONAMENTO;
  if (!connectionString) {
    if (protecaoHospedadaObrigatoria()) {
      throw new ErroDeConexao('YF_DATABASE_URL_PROVISIONAMENTO não está definida');
    }
    if (!process.env.DATABASE_URL) return pool();
    // Operações de schema podem ocorrer com uma transação de registro aberta.
    // Mesmo no fallback local, não disputam a única conexão desse empréstimo.
    instanciaProvisionamento ??= criarPool(process.env.DATABASE_URL, 1);
    return instanciaProvisionamento;
  }
  instanciaProvisionamento ??= criarPool(connectionString, 1);
  return instanciaProvisionamento;
}

/** Um empréstimo próprio para locks de ciclo de vida, sem disputar o runtime. */
export function poolCoordenacao() {
  if (!process.env.DATABASE_URL) throw new ErroDeConexao('DATABASE_URL não está definida');
  instanciaCoordenacao ??= criarPool(process.env.DATABASE_URL, 1);
  return instanciaCoordenacao;
}

export async function verificarPapeisDeProducao() {
  if (!protecaoHospedadaObrigatoria()) return;
  const verificar = async (conexao, esperado) => {
    const { rows: [r] } = await conexao.query(
      'select current_user as papel, session_user as sessao, rolbypassrls, rolsuper, rolcreaterole '
      + 'from pg_roles where rolname = current_user',
    );
    if (r?.papel !== esperado || r.sessao !== esperado || r.rolbypassrls || r.rolsuper || r.rolcreaterole) {
      throw new ErroDeConexao('Papel de banco de produção incompatível com ' + esperado);
    }
  };
  await Promise.all([
    verificar(pool(), 'yf_runtime'),
    verificar(poolProvisionamento(), 'yf_provisionador'),
  ]);
  const { rows: [permissoes] } = await poolProvisionamento().query(`select
    has_schema_privilege(current_user, to_regnamespace('registro'), 'USAGE') as schema,
    has_table_privilege(current_user, to_regclass('registro.assinantes'), 'SELECT') as ler,
    has_table_privilege(current_user, to_regclass('registro.assinantes'), 'DELETE') as apagar,
    has_table_privilege(current_user, to_regclass('registro._yf_assinantes'), 'SELECT') as ler_fisico,
    has_table_privilege(current_user, to_regclass('registro._yf_assinantes'), 'DELETE') as apagar_fisico,
    has_function_privilege(current_user, 'util.decifrar_dados(bytea,jsonb)', 'EXECUTE') as cifra`);
  if (!permissoes || !Object.values(permissoes).every((valor) => valor === true)) {
    throw new ErroDeConexao('Permissões de exclusão do registro incompletas; aplique a migration 007 do registro antes de publicar');
  }
}

function criarPool(connectionString, max) {
  let opcoes;
  try { opcoes=opcoesTlsPg(connectionString); }
  catch(e){throw new ErroDeConexao(e.message,e);}
  const novoPool = new pg.Pool({
    ...opcoes,
    max,
  });

  /**
   * ⛔ CONEXÃO PERDIDA NÃO DERRUBA O PROCESSO (AUD-009, achado A9-01).
   *
   * O pooler encerra conexões por conta própria (reciclagem, pausa do plano
   * grátis, estrangulamento). Um `EventEmitter` que emite `error` sem ouvinte
   * LANÇA, e isso vira `uncaughtException`: a instância inteira caía, com todas
   * as requisições que ela atendia, por causa de UMA conexão.
   *
   * São dois ouvintes porque são dois emissores:
   *
   *   · o POOL emite `error` quando a conexão perdida estava ociosa. O pg-pool
   *     já a removeu da fila; só faltava não morrer;
   *   · o CLIENTE emite `error` quando estava emprestado. A consulta em curso
   *     já é rejeitada pelo driver, e é por essa rejeição que a requisição fica
   *     sabendo; `release()` descarta o cliente que não serve mais.
   *
   * ⚠️ Só o código e a mensagem do driver vão para o log. A `DATABASE_URL`
   * nunca aparece em erro de conexão do `pg`, e não é posta aqui.
   */
  const anotar = (onde) => (e) => {
    log.erro('banco', `conexão ${onde} perdida: ${e?.code ?? ''} ${e?.message ?? e}`.trim());
  };
  novoPool.on('error', anotar('ociosa'));
  novoPool.on('connect', (cliente) => { cliente.on('error', anotar('emprestada')); });

  return novoPool;
}

/**
 * Fecha o pool e ESPERA o evento de fim — nunca um `setTimeout` (armadilha
 * 68/M-BL-04). Idempotente: chamar sem pool aberto não faz nada.
 */
export async function fechar() {
  const abertos = [instancia, instanciaProvisionamento, instanciaCoordenacao].filter(Boolean);
  instancia = undefined;
  instanciaProvisionamento = undefined;
  instanciaCoordenacao = undefined;
  await Promise.all(abertos.map((p) => p.end()));
}
