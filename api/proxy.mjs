/**
 * Encaminhamento de `/api/*` para a API real.
 *
 * POR QUE ISTO EXISTE. O Vercel serve a interface; a API roda noutro host,
 * porque ela é `node:sqlite` síncrono e precisa de disco persistente (ver o
 * bloco "//" de `vercel.json`). Sem um proxy, o front teria de chamar uma URL
 * absoluta — e isso custaria três coisas de uma vez:
 *
 *   1. quebraria o portão `DoD — o app.js só fala com a própria origem, por
 *      caminho relativo`, que hoje é verdade medida e não intenção;
 *   2. exigiria CORS na API, isto é, uma allowlist de origem a mais para manter;
 *   3. obrigaria o cookie de refresh a `SameSite=None`, que é exatamente a
 *      proteção que `seguranca.mjs` escolheu com `Strict`.
 *
 * Com o proxy, o navegador vê UMA origem só. Nada disso muda.
 *
 * ⛔ O ROTEAMENTO É EXPLÍCITO, e o nome deste arquivo NÃO é decorativo.
 *
 * Ele já se chamou `[...caminho].mjs`, e o catch-all do nome NÃO funcionou:
 * medido em produção, `/api/estado` chegava aqui e `/api/auth/estado`,
 * `/api/admin/login` e qualquer caminho de dois segmentos ou mais respondiam
 * 404 do próprio Vercel — antes de esta função existir. Um assinante nunca
 * conseguiria sequer carregar a tela de login, porque `/api/auth/estado` é a
 * PRIMEIRA chamada que o `app.js` faz.
 *
 * A correção é o `rewrites` de `vercel.json`, que manda `/api/(.*)` para cá por
 * regra escrita em vez de por convenção de nome de arquivo. Com o roteamento
 * declarado, o nome do arquivo volta a ser só um nome.
 *
 * ⚠️ LIMITE DE CORPO. Função do Vercel recusa corpo acima de ~4,5 MB, e
 * `rotas.mjs` aceita 32 MB (`LIMITE_CORPO`, dimensionado para "um OFX de anos
 * inteiros"). Importação grande passa a falhar com 413 ANTES de chegar aqui —
 * a plataforma corta na borda, então não há como traduzir a mensagem daqui.
 * Está registrado no ADR-0040 como a dívida conhecida deste desenho.
 */
export const config = { runtime: 'edge' };

/** Sem barra no fim: o caminho já vem com a dele. */
const ORIGEM = (process.env.API_ORIGIN ?? '').trim().replace(/\/+$/, '');

/**
 * Hop-by-hop (RFC 9110 §7.6.1) mais os que o `fetch` tem de recalcular.
 *
 * `host` sai porque quem decide o Host é o destino — e a API confere esse
 * header contra a própria allowlist (camada 3 de `seguranca.mjs`). Reencaminhar
 * o host do Vercel faria toda requisição ser recusada com 403.
 */
const NAO_ENCAMINHAR = new Set([
  'host',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'content-length',
  'accept-encoding',
]);

/**
 * O caminho ORIGINAL do pedido, que é o que a API do outro lado espera ver.
 *
 * `rewrites` do Vercel é interno: o navegador continua vendo `/api/auth/estado`
 * e esta função continua recebendo esse mesmo `req.url`. O `catch` existe porque
 * uma URL relativa aqui derrubaria o encaminhamento inteiro num `TypeError` —
 * e um proxy que morre é pior que um proxy que erra o caminho.
 */
function caminhoPedido(req) {
  try {
    const u = new URL(req.url);
    return u.pathname + u.search;
  } catch {
    return String(req.url ?? '/');
  }
}

function erro(status, mensagem) {
  return new Response(JSON.stringify({ erro: mensagem }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export default async function encaminhar(req) {
  if (!ORIGEM) {
    // Falha declarada, e não 502 genérico: sem esta mensagem, um deploy sem a
    // variável configurada pareceria API fora do ar, que é outro problema.
    // O caminho entra na mensagem porque ele é a prova de que o `rewrites`
    // está roteando: sem ele, "503" e "404" contam a mesma história curta
    // demais para distinguir "API desligada" de "rota não chegou aqui".
    return erro(
      503,
      'API_ORIGIN não está configurada neste projeto do Vercel — a interface subiu, a API não está ligada.'
      + ` (caminho pedido: ${caminhoPedido(req)})`,
    );
  }

  let alvo;
  try {
    const entrada = new URL(req.url);
    alvo = new URL(ORIGEM + entrada.pathname + entrada.search);
  } catch {
    return erro(500, `API_ORIGIN inválida: ${ORIGEM}`);
  }

  const cabecalhos = new Headers();
  for (const [nome, valor] of req.headers) {
    if (!NAO_ENCAMINHAR.has(nome.toLowerCase())) cabecalhos.set(nome, valor);
  }

  // A API precisa saber que o cliente chegou por HTTPS para decidir o `Secure`
  // do cookie de refresh. O Vercel já preenche estes dois; reafirmá-los aqui
  // deixa o contrato explícito em vez de dependente da plataforma.
  cabecalhos.set('X-Forwarded-Proto', 'https');
  cabecalhos.set('X-Encaminhado-Por', 'vercel');

  const temCorpo = !['GET', 'HEAD'].includes(req.method.toUpperCase());

  let resposta;
  try {
    resposta = await fetch(alvo, {
      method: req.method,
      headers: cabecalhos,
      body: temCorpo ? req.body : undefined,
      // Streaming de corpo exige declarar half-duplex; sem isto o runtime
      // recusa `body` que seja ReadableStream.
      ...(temCorpo ? { duplex: 'half' } : {}),
      redirect: 'manual',
    });
  } catch (e) {
    return erro(502, `não foi possível falar com a API em ${alvo.origin}: ${e.message}`);
  }

  const saida = new Headers();
  for (const [nome, valor] of resposta.headers) {
    if (nome.toLowerCase() === 'set-cookie') continue; // tratado abaixo
    if (NAO_ENCAMINHAR.has(nome.toLowerCase())) continue;
    saida.set(nome, valor);
  }

  // `Set-Cookie` é o único header que pode repetir e NÃO pode ser juntado por
  // vírgula: a data do `Expires` tem vírgula dentro. Iterar `headers` acima
  // devolveria os cookies já colados num valor só, e o navegador leria um
  // cookie deformado — por isso a exclusão acima e o `getSetCookie()` aqui.
  for (const cookie of resposta.headers.getSetCookie?.() ?? []) {
    saida.append('Set-Cookie', cookie);
  }

  return new Response(resposta.body, { status: resposta.status, headers: saida });
}
