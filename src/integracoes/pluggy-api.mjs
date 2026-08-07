/**
 * pluggy-api.mjs — cliente HTTP da Pluggy. **O ÚNICO arquivo do app que fala
 * com a rede.**
 *
 * Restrição 2.1: o app funciona com a internet desligada. Nada aqui é chamado
 * a não ser que EU tenha ligado a Pluggy explicitamente (`pluggy_ativo = '1'`)
 * e preenchido o `.env`. Não há retry automático, não há chamada no boot, não
 * há telemetria.
 *
 * Restrição 2.3: as credenciais são lidas do `.env` pelo backend e **nunca**
 * são serializadas para o navegador. `estado()` devolve só booleanos.
 *
 * ⚠️ AVISO: usar a Pluggy faz os dados financeiros transitarem e ficarem
 * armazenados na infraestrutura dela. Isso contraria o "tudo local" deste
 * projeto, e é por isso que a integração é opt-in e nasce desligada.
 *
 * `fetch` é injetável (`{ buscar }`) porque a suíte precisa exercitar o
 * cliente sem tocar a rede — um teste que dependesse da Pluggy de pé não seria
 * teste.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A raiz é derivada daqui, e NÃO importada de `app.mjs`: `app.mjs` monta as
// rotas, que chegam em `dominio/pluggy.mjs`, que chega neste arquivo. Importar
// de lá fecharia um ciclo de módulos.
const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export const BASE = 'https://api.pluggy.ai';

export class ErroPluggy extends Error {
  constructor(mensagem, { status = 502, dica = null } = {}) {
    super(mensagem);
    this.name = 'ErroPluggy';
    this.status = status;
    this.dica = dica;
  }
}

/**
 * Lê o `.env` sem dependência. `process.loadEnvFile` existe no Node 22 e não
 * sobrescreve variável já definida no ambiente.
 */
export function carregarEnv({ raiz = RAIZ } = {}) {
  const caminho = path.join(raiz, '.env');
  if (!fs.existsSync(caminho)) return false;
  try {
    process.loadEnvFile(caminho);
    return true;
  } catch {
    return false;
  }
}

/**
 * Credenciais. Devolve o objeto COM os segredos — só o backend chama isto, e
 * o retorno nunca vai para uma resposta HTTP.
 */
export function credenciais({ env = process.env } = {}) {
  return {
    clientId: env.PLUGGY_CLIENT_ID?.trim() || null,
    clientSecret: env.PLUGGY_CLIENT_SECRET?.trim() || null,
    itemId: env.PLUGGY_ITEM_ID?.trim() || null,
  };
}

/**
 * O que a tela pode ver: apenas se cada credencial ESTÁ PRESENTE. Nunca o
 * valor, nem prefixo, nem tamanho.
 */
export function estadoDasCredenciais({ env = process.env } = {}) {
  const c = credenciais({ env });
  return {
    client_id_presente: !!c.clientId,
    client_secret_presente: !!c.clientSecret,
    item_id_presente: !!c.itemId,
    completo: !!(c.clientId && c.clientSecret && c.itemId),
  };
}

async function chamar(caminho, { metodo = 'GET', corpo = null, apiKey = null, buscar = fetch }) {
  const cabecalhos = { Accept: 'application/json' };
  if (apiKey) cabecalhos['X-API-KEY'] = apiKey;
  if (corpo) cabecalhos['Content-Type'] = 'application/json';

  let resposta;
  try {
    resposta = await buscar(`${BASE}${caminho}`, {
      method: metodo,
      headers: cabecalhos,
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
  } catch (e) {
    throw new ErroPluggy(`não consegui falar com a Pluggy: ${e.message}`, {
      dica: 'Confira a conexão com a internet. Com a Pluggy desligada, o resto do app funciona offline normalmente.',
    });
  }

  const texto = await resposta.text();
  let dados = null;
  try { dados = texto ? JSON.parse(texto) : null; } catch { dados = null; }

  if (!resposta.ok) {
    // A mensagem da Pluggy é repassada, mas nunca o corpo cru inteiro: ele
    // pode conter eco das credenciais enviadas.
    const detalhe = dados?.message ?? dados?.error ?? `HTTP ${resposta.status}`;
    throw new ErroPluggy(`Pluggy respondeu ${resposta.status}: ${detalhe}`, {
      status: resposta.status === 401 || resposta.status === 403 ? 401 : 502,
      dica: resposta.status === 401 || resposta.status === 403
        ? 'Confira PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET no arquivo .env.'
        : null,
    });
  }

  return dados;
}

/** Troca client_id + client_secret por uma apiKey de curta duração. */
export async function autenticar({ env = process.env, buscar = fetch } = {}) {
  const c = credenciais({ env });
  if (!c.clientId || !c.clientSecret) {
    throw new ErroPluggy('credenciais da Pluggy ausentes', {
      status: 400,
      dica: 'Preencha PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET no arquivo .env (copie de .env.example).',
    });
  }
  const r = await chamar('/auth', {
    metodo: 'POST',
    corpo: { clientId: c.clientId, clientSecret: c.clientSecret },
    buscar,
  });
  if (!r?.apiKey) throw new ErroPluggy('a Pluggy autenticou mas não devolveu apiKey');
  return r.apiKey;
}

export async function listarContas(apiKey, itemId, { buscar = fetch } = {}) {
  const r = await chamar(`/accounts?itemId=${encodeURIComponent(itemId)}`, { apiKey, buscar });
  return r?.results ?? [];
}

/**
 * Transações de uma conta, paginadas.
 *
 * ⚠️ LIMITAÇÃO CONHECIDA, e não é bug deste app: a Pluggy busca ~12 meses de
 * transações de cartão na conexão inicial e, depois disso, atualiza apenas os
 * ÚLTIMOS 7 DIAS. Pedir uma janela maior não faz a Pluggy ir buscar mais no
 * banco — devolve o que ela já tem. Ver README, pendência nº 4.
 */
export async function listarTransacoes(apiKey, accountId, { de, ate, buscar = fetch, maxPaginas = 20 } = {}) {
  const todas = [];
  for (let pagina = 1; pagina <= maxPaginas; pagina++) {
    const params = new URLSearchParams({ accountId, pageSize: '500', page: String(pagina) });
    if (de) params.set('from', de);
    if (ate) params.set('to', ate);
    const r = await chamar(`/transactions?${params}`, { apiKey, buscar });
    const lote = r?.results ?? [];
    todas.push(...lote);
    if (lote.length === 0 || todas.length >= (r?.total ?? todas.length)) break;
  }
  return todas;
}

/**
 * Faturas de cartão.
 *
 * ⚠️ NÃO CONFIRMADO para o Nubank: se `/bills` traz as parcelas FUTURAS de uma
 * compra parcelada. A pendência nº 4 do README existe por causa disto, e por
 * isso o app **não** usa a resposta daqui para projetar fatura — a projeção
 * continua saindo de parcelamentos cadastrados e assinaturas, que são fontes
 * cuja semântica eu conheço.
 */
export async function listarFaturas(apiKey, accountId, { buscar = fetch } = {}) {
  const r = await chamar(`/bills?accountId=${encodeURIComponent(accountId)}`, { apiKey, buscar });
  return r?.results ?? [];
}
