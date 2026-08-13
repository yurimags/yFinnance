/**
 * seguranca.mjs — endurecimento do servidor local (secao 3.2).
 *
 * O modelo de ameaça aqui NÃO é "alguém na internet". É "qualquer página web
 * aberta no meu navegador". Um servidor em localhost sem cuidado pode ser
 * alcançado por JavaScript de qualquer aba, e por DNS rebinding até de fora.
 * As cinco camadas abaixo são independentes: cada uma sozinha barra o ataque.
 *
 *   1. bind explícito em 127.0.0.1        (em servidor.mjs)
 *   2. guarda de loopback no socket
 *   3. allowlist do header Host           (anti DNS rebinding)
 *   4. token de sessão por inicialização
 *   5. Origin + método em toda mutação    (anti CSRF)
 */
import crypto from 'node:crypto';

export const METODOS_DE_MUTACAO = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export function gerarToken() {
  return crypto.randomUUID();
}

/** Comparação em tempo constante, para não vazar o token por timing. */
export function tokensIguais(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export function ehLoopback(req) {
  return LOOPBACK.has(req.socket?.remoteAddress ?? '');
}

export function hostsPermitidos(porta) {
  return new Set([`127.0.0.1:${porta}`, `localhost:${porta}`, `[::1]:${porta}`]);
}

export function origensPermitidas(porta) {
  return new Set([`http://127.0.0.1:${porta}`, `http://localhost:${porta}`, `http://[::1]:${porta}`]);
}

/**
 * Aplica as camadas 2 a 5. Devolve `null` quando a requisição passa, ou
 * `{ status, motivo }` quando deve ser recusada.
 *
 * `mutacaoConhecida` indica que o caminho existe, mas só como rota de mutação;
 * acessá-lo por GET tem de dar 405, não 404 (secao 10, testes de segurança).
 */
/** Lê um cookie do header, sem dependência. */
export function lerCookie(req, nome) {
  const bruto = req.headers.cookie;
  if (!bruto) return null;
  for (const parte of bruto.split(';')) {
    const i = parte.indexOf('=');
    if (i < 0) continue;
    if (parte.slice(0, i).trim() === nome) return decodeURIComponent(parte.slice(i + 1).trim());
  }
  return null;
}

/**
 * Cookie do refresh token.
 *
 * `HttpOnly` para que XSS não consiga lê-lo; `SameSite=Strict` para que
 * nenhuma outra origem consiga enviá-lo; `Path=/api/auth` para que ele não
 * acompanhe TODA requisição do app — só as três rotas que precisam dele.
 *
 * Sem `Secure`: o app roda em `http://127.0.0.1`, e um cookie `Secure` não é
 * enviado por HTTP. Em servidor de verdade, com TLS, esta é a primeira linha a
 * mudar — e é por isso que ela está isolada aqui, e não espalhada.
 */
export function cookieDeRefresh(token, { segundos }) {
  const partes = [
    `yf_refresh=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/api/auth',
    `Max-Age=${segundos}`,
  ];
  return partes.join('; ');
}

export function cookieApagado() {
  return 'yf_refresh=; HttpOnly; SameSite=Strict; Path=/api/auth; Max-Age=0';
}

export function avaliar(req, { porta, token, exigeToken, mutacaoConhecida = false }) {
  if (!ehLoopback(req)) {
    return { status: 403, motivo: 'origem fora do loopback' };
  }

  const host = req.headers.host ?? '';
  if (!hostsPermitidos(porta).has(host.toLowerCase())) {
    return { status: 403, motivo: `header Host não permitido: ${host || '(ausente)'}` };
  }

  const metodo = (req.method ?? 'GET').toUpperCase();

  if (mutacaoConhecida && !METODOS_DE_MUTACAO.has(metodo)) {
    return { status: 405, motivo: 'esta rota altera estado e não aceita GET' };
  }

  // Sec-Fetch-Site é enviado por navegadores modernos e é a barreira mais
  // barata contra requisição vinda de outra aba. Ausente = cliente antigo ou
  // não-navegador; as outras camadas seguem valendo.
  const fetchSite = req.headers['sec-fetch-site'];
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return { status: 403, motivo: `Sec-Fetch-Site inesperado: ${fetchSite}` };
  }

  if (METODOS_DE_MUTACAO.has(metodo)) {
    const origem = req.headers.origin;
    if (!origem) return { status: 403, motivo: 'mutação sem header Origin' };
    if (!origensPermitidas(porta).has(origem.toLowerCase())) {
      return { status: 403, motivo: `Origin não permitido: ${origem}` };
    }
  }

  if (exigeToken) {
    const enviado = req.headers['x-token'];
    if (!enviado) return { status: 401, motivo: 'token de sessão ausente' };
    if (!tokensIguais(String(enviado), token)) return { status: 401, motivo: 'token de sessão inválido' };
  }

  return null;
}

/**
 * Identifica quem está pedindo, quando existe conta cadastrada.
 *
 * A precedência é o ponto:
 *
 *   · **sem nenhuma conta**, o token de inicialização vale — é o app local
 *     de sempre, e é o que permite abrir o programa e usar antes de criar
 *     login;
 *   · **com conta criada**, o token de inicialização DEIXA DE VALER para tudo
 *     que não seja `/api/auth/*`, e só o access token identifica. Criar uma
 *     senha fecha a porta que existia antes dela — se a porta velha continuasse
 *     aberta, a senha seria decoração.
 *
 * Devolve `{ ok }` ou `{ status, motivo }`.
 */
export function identificar(req, { temUsuarios, ehRotaDeAuth, verificarAccess }) {
  if (!temUsuarios) return { ok: true, usuario: null, modo: 'local' };
  if (ehRotaDeAuth) return { ok: true, usuario: null, modo: 'auth' };

  const cabecalho = req.headers.authorization ?? '';
  const m = /^Bearer\s+(.+)$/i.exec(cabecalho.trim());
  if (!m) return { status: 401, motivo: 'faça login para continuar' };

  const conteudo = verificarAccess(m[1]);
  if (!conteudo) return { status: 401, motivo: 'sessão expirada' };

  return { ok: true, usuario: conteudo, modo: 'sessao' };
}

/**
 * CSP da secao 3.2. `'unsafe-inline'` NÃO aparece: o CSS e o JS são servidos
 * como arquivo próprio, então nada precisa ser inline.
 */
export const CSP = [
  "default-src 'self'",
  "connect-src 'self'",
  "img-src 'self' data:",
  "style-src 'self'",
  "script-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export function cabecalhosBase() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Cross-Origin-Opener-Policy': 'same-origin',
  };
}

export function cabecalhosDeDados() {
  return { ...cabecalhosBase(), 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' };
}

export function cabecalhosDeDocumento(tipo) {
  return {
    ...cabecalhosBase(),
    'Content-Security-Policy': CSP,
    'Cache-Control': 'no-store',
    'Content-Type': tipo,
  };
}
