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

async function lerJsonLimitado(resposta, teto = TETO_BYTES) {
  const leitor = resposta.body?.getReader();
  if (!leitor) throw Error('corpo');
  const partes = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      bytes += value.length;
      if (bytes > teto) throw Error('corpo');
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

// Três janelas de 15 minutos. Uma sonda manual ou a execução ainda em
// curso não podem encobrir atraso ou falha da última sonda agendada.
export function avaliarAgenda(dados, agora = Date.now()) {
  const execucoes = dados.workflow_runs.filter(r =>
    r.path === '.github/workflows/disponibilidade.yml' && r.head_branch === 'main'
    && r.event === 'schedule' && r.status === 'completed');
  if (!execucoes.length) return { ok: false, motivo: 'sem-historico' };
  if (!Number.isFinite(agora) || execucoes.some(r => !Number.isFinite(Date.parse(r.created_at))
    || Date.parse(r.created_at) > agora)) return { ok: false, motivo: 'relogio' };
  const [ultima] = execucoes.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const idade = agora - Date.parse(ultima.created_at);
  const motivo = ultima.conclusion !== 'success' ? 'falha' : idade > 45 * 60_000 ? 'atraso' : 'ok';
  return { ok: motivo === 'ok', motivo, minutos: Math.floor(idade / 60_000) };
}

// Somente metadados públicos. Não usa token, não grava resposta e não altera
// o JSON de saúde consumido pelo monitor Windows.
async function conferirAgenda() {
  try {
    const resposta = await fetch('https://api.github.com/repos/yurimags/yFinnance/actions/workflows/disponibilidade.yml/runs?event=schedule&per_page=3', {
      redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(8000),
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'yfinnance-disponibilidade' },
    });
    if (!resposta.ok) {
      await resposta.body?.cancel();
      throw Error('consulta');
    }
    return avaliarAgenda(await lerJsonLimitado(resposta, 256 * 1024));
  } catch {
    return { ok: false, motivo: 'consulta' };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--agenda') {
    const agenda = await conferirAgenda();
    console.log(JSON.stringify(agenda));
    process.exitCode = agenda.ok ? 0 : 1;
  } else {
    const resultado = await Promise.all(Object.keys(ORIGENS).map(ambiente =>
      verificarDisponibilidade({ ambiente })));
    process.stdout.write(JSON.stringify(resultado) + '\n');
    process.exitCode = resultado.every(r => r.ok) ? 0 : 1;
    if (process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_REPOSITORY === 'yurimags/yFinnance') {
      const agenda = await conferirAgenda();
      if (!agenda.ok) console.warn('::warning title=Agenda de disponibilidade::' + JSON.stringify(agenda));
    }
  }
}
