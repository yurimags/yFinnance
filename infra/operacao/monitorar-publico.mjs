import { pathToFileURL } from 'node:url';

const ORIGEM = 'https://yfinnance.vercel.app';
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
export async function verificarDisponibilidade({ obter = fetch, agora = () => performance.now() } = {}) {
  const alvos = [
    { caminho: '/api/saude', validar: corpo => corpo?.ok === true },
    { caminho: '/api/cadastro/oferta', validar: corpo => corpo?.plano?.centavos === 1990
      && corpo.plano.moeda === 'brl' && corpo.plano.intervalo === 'month'
      && corpo.plano.intervalo_total === 1 },
  ];
  const verificacoes = await Promise.all(alvos.map(async ({ caminho, validar }) => {
    const inicio = agora();
    let status = null;
    let motivo = 'rede-ou-resposta';
    let valido = false;
    try {
      const resposta = await obter(ORIGEM + caminho, {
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
  return { instante: new Date().toISOString(), origem: ORIGEM, ok: verificacoes.every(v => v.ok), verificacoes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const resultado = await verificarDisponibilidade();
  process.stdout.write(JSON.stringify(resultado) + '\n');
  process.exitCode = resultado.ok ? 0 : 1;
}
