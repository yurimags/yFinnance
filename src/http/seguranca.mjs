/**
 * seguranca.mjs — endurecimento do servidor hospedado (secao 3.2, Fase O).
 *
 * O modo local morreu (ADR-0060 §1). O modelo de ameaça agora é só "qualquer
 * pessoa na internet" — as camadas que existiam para "qualquer aba aberta no
 * meu navegador" (bind em loopback, guarda de socket, token por inicialização)
 * saíram com ele. Restam as três que continuam fazendo sentido:
 *
 *   1. allowlist do header Host           (anti DNS rebinding)
 *   2. autenticação por sessão            (`identificar`, `dominio/auth.mjs`)
 *   3. Origin + método em toda mutação    (anti CSRF)
 */
import crypto from 'node:crypto';
import { origensHospedadas } from '../core/modo.mjs';
import { aceitaHost, subdominioDe } from './tenants.mjs';

export const METODOS_DE_MUTACAO = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Compara o segredo de provisionamento em tempo constante.
 *
 * Existe separado de `tokensIguais` só para o nome dizer o que guarda: a
 * criação da PRIMEIRA conta. Ver `rotas.mjs` e o ADR-0040.
 */
export function segredoConfere(enviado, esperado) {
  const valor = String(esperado ?? '');
  return valor.length > 0 && tokensIguais(String(enviado ?? ''), valor);
}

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

/**
 * Hospedado, o `Host` pode ou não trazer porta — o proxy da plataforma às vezes
 * a inclui. Aceitar as duas formas do MESMO domínio não afrouxa nada: o que a
 * camada 3 impede é DNS rebinding, ou seja, um domínio ESTRANHO resolvendo para
 * este servidor. `exemplo.com` e `exemplo.com:443` são o mesmo domínio.
 */
export function hostsPermitidosHospedado(hosts, porta) {
  const set = new Set();
  for (const h of hosts) {
    set.add(h);
    set.add(`${h}:443`);
  }
  // O loopback entra TAMBÉM no modo hospedado, e é necessidade, não descuido:
  // o healthcheck da subida e o do orquestrador (Fly, Railway, Render) batem
  // no container por 127.0.0.1, com esse Host. Sem isto o app sobe e é
  // declarado insalubre para sempre.
  //
  // Não afrouxa a camada 3. O que ela impede é DNS rebinding — um domínio
  // ESTRANHO resolvendo para cá — e `127.0.0.1` não serve de alvo para isso.
  // Forjar `Host: 127.0.0.1` de fora não rende nada: as rotas de dados seguem
  // exigindo access token, e mutação segue exigindo Origin HTTPS da allowlist.
  set.add(`127.0.0.1:${porta}`);
  set.add(`localhost:${porta}`);
  return set;
}

/**
 * Aplica as camadas 2 a 5. Devolve `null` quando a requisição passa, ou
 * `{ status, motivo }` quando deve ser recusada.
 *
 * `mutacaoConhecida` indica que o caminho existe, mas só como rota de mutação;
 * acessá-lo por GET tem de dar 405, não 404 (secao 10, testes de segurança).
 */
/**
 * O token de sessão de ADMIN, lido do `Authorization: Bearer`.
 *
 * ⛔ Do MESMO cabeçalho que o access token do titular, e isso é seguro por uma
 * razão estrutural, não por sorte: os dois nunca são conferidos no mesmo
 * caminho. `rotas.mjs` pula `identificar()` inteiro nas rotas `/api/admin/`, e
 * nenhuma outra rota chama esta função. Um token de titular apresentado aqui não
 * casa com nenhuma linha de `admin_sessoes` (o formato é outro, e o conteúdo
 * também), e um token de admin apresentado numa rota de dados não tem assinatura
 * HMAC — `verificarAccess` o recusa antes de olhar o conteúdo.
 *
 * ⚠️ NÃO existe fallback para cookie, e a ausência é a decisão: cookie viaja
 * sozinho em toda requisição para a origem, e é isso que torna CSRF possível. O
 * painel guarda o token em memória e o manda à mão. Ver o cabeçalho de
 * `dominio/admin.mjs`.
 */
export function tokenDeAdmin(req) {
  const m = /^Bearer\s+(.+)$/i.exec(String(req?.headers?.authorization ?? '').trim());
  return m ? m[1].trim() : null;
}

/** Lê um cookie do header, sem dependência. */
export function lerCookie(req, nome) {
  const bruto = req.headers.cookie;
  if (typeof bruto !== 'string' || !bruto) return null;
  let encontrado = null;
  for (const parte of bruto.split(';')) {
    const i = parte.indexOf('=');
    if (i < 0) continue;
    if (parte.slice(0, i).trim() === nome) {
      // O navegador não informa Domain/Path de cada ocorrência. Escolher a
      // primeira deixaria um cookie do domínio pai substituir o do titular.
      if (encontrado !== null) return null;
      encontrado = parte.slice(i + 1).trim();
    }
  }
  if (encontrado === null) return null;
  try { return decodeURIComponent(encontrado); } catch { return null; }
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
export function cookieDeRefresh(token, { segundos, seguro = false, caminho = '/api/auth' }) {
  const partes = [
    `yf_refresh=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=' + caminho,
    `Max-Age=${segundos}`,
  ];
  // A "primeira linha a mudar" que o comentário acima previa. `Secure` só entra
  // sob TLS: posto no modo local, o cookie simplesmente não seria enviado por
  // `http://127.0.0.1`, e o refresh pararia de funcionar sem erro visível.
  if (seguro) partes.push('Secure');
  return partes.join('; ');
}

export function cookieApagado({ seguro = false, caminho = '/api/auth' } = {}) {
  const partes = ['yf_refresh=', 'HttpOnly', 'SameSite=Strict', 'Path=' + caminho, 'Max-Age=0'];
  // O apagamento tem de casar com os atributos do cookie que apaga: o navegador
  // trata `Secure` como parte da identidade do cookie. Apagar sem ele deixaria
  // o cookie seguro VIVO no logout — a falha mais silenciosa possível aqui.
  if (seguro) partes.push('Secure');
  return partes.join('; ');
}

/**
 * A camada 5, com o domínio dos assinantes dentro.
 *
 * ⛔ DEFEITO REAL, achado por `tests/multiassinante.test.mjs` na primeira
 * execução: `origensHospedadas` monta a origem HTTPS de cada host da LISTA
 * FIXA, e nada mais. Com subdomínio por assinante, o navegador de quem está em
 * `alice.yfinnance.app` manda o `Origin` daquele subdomínio — que não está na
 * lista. **Toda mutação de todo assinante daria 403.**
 *
 * ⚠️ Este bloco não escreve nenhuma URL por extenso de propósito: o portão
 * `DoD — nenhuma URL externa no código` audita comentários também (é assim que
 * a menção a nodejs.org em `servidor.mjs` virou exceção nomeada), e ele
 * REPROVOU a primeira versão deste texto. Quem cede aqui é a prosa: pôr
 * `seguranca.mjs` numa allowlist de rede seria mentir sobre quais módulos
 * saem para a rede — e são três, nenhum deles este.
 *
 * O app teria subido, servido as telas, e falhado em criar a primeira conta
 * bancária — com uma mensagem sobre `Origin` que não aponta para cá.
 *
 * ⚠️ O alargamento é o MESMO da camada 3, e é estreito pela mesma razão:
 * `subdominioDe` exige um rótulo só e a forma de `FORMA_TENANT`. E o esquema
 * seguro continua obrigatório — aceitar texto claro deixaria passar uma origem
 * sem TLS, que é o que `origensHospedadas` recusa desde o ADR-0040.
 */
export function origemPermitida(origem, { hosts = [], dominio = null, loopbackHttp = false }) {
  const alvo = String(origem ?? '').toLowerCase();
  if (origensHospedadas(hosts, { loopbackHttp }).has(alvo)) return true;
  if (dominio === null) return false;
  if (!alvo.startsWith('https://')) return false;
  return subdominioDe(alvo.slice('https://'.length), dominio) !== null;
}

function origemDoMesmoHost(origem, host) {
  try {
    const url = new URL(origem);
    // O protocolo já passou pela allowlist HTTPS/exceção dev. URL normaliza
    // só a porta padrão: Host com :443 continua sendo a mesma origem HTTPS.
    return url.origin === new URL(`${url.protocol}//${host}`).origin;
  } catch { return false; }
}

export function avaliar(req, {
  porta, mutacaoConhecida = false, hosts = [],
  /**
   * ⛔ A ÚNICA exceção à camada 5, e ela é ESTREITA de propósito.
   *
   * O webhook do Stripe é um POST de servidor para servidor: não há navegador,
   * não há aba, não há `Origin`. Medido em 17/08/2026, com um POST exatamente
   * na forma que o Stripe usa:
   *
   *     POST estilo-webhook (sem Origin, sem Sec-Fetch): 403 {"erro":"mutação
   *     sem header Origin"}
   *
   * ⚠️ E o prompt da Fase B afirmava que DUAS camadas o recusariam. É UMA. A
   * checagem de `Sec-Fetch-Site` logo acima só rejeita o header quando ele está
   * PRESENTE; ausente, passa. Quem recusa é a linha do `Origin`, e só ela —
   * o que torna a exceção mais estreita, que é melhor.
   *
   * `exigeOrigem: false` dispensa a EXIGÊNCIA, e não a conferência: um `Origin`
   * presente continua tendo de estar na allowlist. A diferença é o que mantém a
   * barreira anti-CSRF de pé — uma aba que tente este caminho manda `Origin`, e
   * continua levando 403. O que autentica o webhook é o HMAC, verificado na
   * rota; esta camada não sabe nem tem de saber disso.
   */
  exigeOrigem = true,
  /**
   * O domínio dos assinantes (`yfinnance.app`), quando o modo multi-assinante
   * está ligado. `null` desliga a família inteira.
   *
   * ⚠️ Isto ALARGA a camada 3, e o alargamento é declarado em vez de curinga:
   * `aceitaHost` só aceita `<forma-de-tenant>.<domínio>`, com exatamente um
   * rótulo antes do domínio e a forma estreita de `FORMA_TENANT`. Um curinga
   * frouxo (`*.dominio`) reabriria o DNS rebinding para qualquer nome terminado
   * no domínio, que é justamente o que a camada 3 existe para impedir.
   *
   * E aceitar o host NÃO é autorizar nada: `http/tenants.mjs` ainda exige que
   * aquele subdomínio seja um assinante REAL do registro, e o access token
   * continua sendo de um assinante só.
   */
  dominioAssinantes = null,
  /** A exceção de dev para `http://` em loopback. Ver `YF_DEV_LOOPBACK_HTTP`. */
  loopbackHttp = false,
  retornoExterno = false,
}) {
  // Camada 1 (allowlist do header Host). A guarda de loopback e o bind em
  // 127.0.0.1 saíram com o modo local (ADR-0060 §1) — quem os substitui é a
  // autenticação de `auth.mjs`, obrigatória em toda rota que não seja pública.
  const host = (req.headers.host ?? '').toLowerCase();
  const permitidos = hostsPermitidosHospedado(hosts, porta);
  if (!aceitaHost(host, { hosts, dominio: dominioAssinantes, permitidos })) {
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
  const navegacaoExterna = retornoExterno && metodo === 'GET' && fetchSite === 'cross-site'
    && req.headers['sec-fetch-mode'] === 'navigate' && req.headers['sec-fetch-dest'] === 'document';
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none' && !navegacaoExterna) {
    return { status: 403, motivo: `Sec-Fetch-Site inesperado: ${fetchSite}` };
  }

  // Camada 2 (Origin + método, anti-CSRF). Só HTTPS entra na lista.
  if (METODOS_DE_MUTACAO.has(metodo)) {
    const origem = req.headers.origin;
    if (!origem) {
      if (exigeOrigem) return { status: 403, motivo: 'mutação sem header Origin' };
    } else {
      // Presente, é conferido SEMPRE — inclusive nas rotas dispensadas da
      // exigência. Ver o comentário de `exigeOrigem`.
      if (!origemPermitida(origem, { hosts, dominio: dominioAssinantes, loopbackHttp })
        || !origemDoMesmoHost(origem, host)) {
        return { status: 403, motivo: `Origin não permitido: ${origem}` };
      }
    }
  }

  return null;
}

/**
 * Identifica quem está pedindo, quando existe conta cadastrada.
 *
 * A precedência é o ponto:
 *
 *   · **sem nenhuma conta**, a rota trata a requisição como anônima — é o
 *     estado de um assinante recém-provisionado, antes de criar a primeira
 *     conta de usuário;
 *   · **com conta criada**, só o access token identifica. Criar a primeira
 *     conta fecha a porta anônima para tudo que não seja `/api/auth/*`.
 *
 * Devolve `{ ok }` ou `{ status, motivo }`.
 */
export function identificar(req, { temUsuarios, ehRotaDeAuth, verificarAccess }) {
  if (!temUsuarios) return { ok: true, usuario: null, modo: 'local' };

  const cabecalho = req.headers.authorization ?? '';
  const m = /^Bearer\s+(.+)$/i.exec(cabecalho.trim());

  /**
   * Rotas de `/api/auth/*` NUNCA exigem access token — mas identificam quando
   * ele vem, e é essa segunda metade que faltava.
   *
   * ⛔ Antes daqui a linha era `if (ehRotaDeAuth) return { usuario: null }`, e
   * ela deixava QUATRO das nove rotas de autenticação mortas, porque os
   * manipuladores derivam o dono exatamente desse campo:
   *
   *   · `/api/auth/eu`      respondia `{usuario: null, modo: 'local'}` COM
   *                          Bearer válido — a tela de perfil via anônimo;
   *   · `/api/auth/sessoes` respondia sempre `[]`;
   *   · `/api/auth/senha`   respondia sempre 401 — ninguém nunca conseguiu
   *                          trocar a própria senha;
   *   · `/api/auth/revogar` respondia sempre 401 — ninguém nunca conseguiu
   *                          derrubar uma sessão roubada.
   *
   * As duas últimas são o caminho de recuperação depois de um vazamento de
   * credencial, e ele simplesmente não existia. `tests/auth.test.mjs` não podia
   * ver: ele chama `trocarSenha(db, …)` direto, e a função sempre funcionou —
   * o que faltava era alguém PASSAR o dono. Defeito de pipeline, invisível a
   * teste de domínio.
   *
   * Por que opcional e não obrigatório: `login`, `refresh` e `logout` têm de
   * funcionar sem access token — o caso normal do `refresh` é justamente o
   * access ter expirado. Token ausente OU inválido segue como anônimo, e cada
   * manipulador que precisa de dono recusa por conta própria (é o que `senha` e
   * `revogar` já faziam, e agora conseguem alcançar).
   */
  if (ehRotaDeAuth) {
    if (!m) return { ok: true, usuario: null, modo: 'auth' };
    const conteudo = verificarAccess(m[1]);
    if (!conteudo) return { ok: true, usuario: null, modo: 'auth' };
    return { ok: true, usuario: conteudo, modo: 'sessao' };
  }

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
  "frame-src 'none'",
  "frame-ancestors 'none'",
].join('; ');

export function cabecalhosBase() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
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
