import { pathToFileURL } from 'node:url';

const ORIGENS = Object.freeze({
  prd: 'https://yfinnance.ytech.app.br',
  hml: 'https://yfinnance-hml.ytech.app.br',
});

// O monitor roda sozinho no Actions, sem carregar dependências da aplicação.
const ciclos = [['month', 1], ['month', 3], ['month', 6], ['year', 1]];
const precos = { basico: [1190, 3090, 5990, 11290], plus: [1690, 4490, 8890, 15990] };

function ofertaValida(corpo, ambiente) {
  return corpo?.teste === (ambiente === 'hml') && corpo.dias_de_teste === 3
    && corpo.google_disponivel === true && corpo.google_cadastro_disponivel === true
    && Array.isArray(corpo.planos) && corpo.planos.length === 8
    && Object.entries(precos).every(([nivel, valores]) =>
      ciclos.every(([intervalo, total], i) => corpo.planos.some(p =>
        p?.nivel === nivel && p.moeda === 'brl' && p.intervalo === intervalo
        && p.intervalo_total === total && p.centavos === valores[i])));
}
const TETO_MS = 20000;
const TETO_BYTES = 16384;

async function lerJsonLimitado(resposta) {
  const leitor = resposta.body?.getReader();
  if (!leitor) throw Error('corpo');
  const partes = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      bytes += value.length;
      if (bytes > TETO_BYTES) throw Error('corpo');
      partes.push(Buffer.from(value));
    }
    return JSON.parse(Buffer.concat(partes).toString('utf8'));
  } finally {
    await leitor.cancel().catch(() => {});
    leitor.releaseLock();
  }
}

/** Somente GETs públicos fixos. Nunca persiste corpo, cabeçalhos ou exceção remota. */
export async function verificarDisponibilidade({ ambiente = 'prd', obter = fetch, agora = () => performance.now() } = {}) {
  if (!Object.hasOwn(ORIGENS, ambiente)) throw Error('Ambiente inválido');
  const origem = ORIGENS[ambiente];
  const alvos = [
    { caminho: '/api/saude', validar: corpo => corpo?.ok === true },
    { caminho: '/api/cadastro/oferta', validar: corpo => ofertaValida(corpo, ambiente) },
  ];
  const verificacoes = await Promise.all(alvos.map(async ({ caminho, validar }) => {
    const inicio = agora();
    let status = null;
    let motivo = 'rede-ou-resposta';
    let valido = false;
    try {
      const resposta = await obter(origem + caminho, {
        method: 'GET', redirect: 'error', credentials: 'omit',
        headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(TETO_MS),
      });
      status = resposta.status;
      if (status === 200) {
        valido = validar(await lerJsonLimitado(resposta));
        motivo = valido ? 'ok' : 'contrato';
      } else {
        await resposta.body?.cancel();
        motivo = 'http';
      }
    } catch { /* Não expor URL/erro/corpo recebido. */ }
    const duracao_ms = Math.round(agora() - inicio);
    if (duracao_ms > TETO_MS) { valido = false; motivo = 'latencia'; }
    return { caminho, status, duracao_ms, ok: valido, motivo };
  }));
  return { instante: new Date().toISOString(), ambiente, origem, ok: verificacoes.every(v => v.ok), verificacoes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const resultado = await Promise.all(Object.keys(ORIGENS).map(ambiente =>
    verificarDisponibilidade({ ambiente })));
  process.stdout.write(JSON.stringify(resultado) + '\n');
  process.exitCode = resultado.every(r => r.ok) ? 0 : 1;
}
