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
import { LOCAL, HOSPEDADO, origensHospedadas } from '../core/modo.mjs';
import { aceitaHost, subdominioDe } from './tenants.mjs';

export const METODOS_DE_MUTACAO = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Compara o segredo de provisionamento em tempo constante.
 *
 * Existe separado de `tokensIguais` só para o nome dizer o que guarda: a
 * criação da PRIMEIRA conta no modo hospedado. Ver `rotas.mjs` e o ADR-0040.
 */
export function segredoConfere(enviado, esperado) {
  return tokensIguais(String(enviado ?? ''), String(esperado ?? ''));
}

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
export function cookieDeRefresh(token, { segundos, seguro = false }) {
  const partes = [
    `yf_refresh=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/api/auth',
    `Max-Age=${segundos}`,
  ];
  // A "primeira linha a mudar" que o comentário acima previa. `Secure` só entra
  // sob TLS: posto no modo local, o cookie simplesmente não seria enviado por
  // `http://127.0.0.1`, e o refresh pararia de funcionar sem erro visível.
  if (seguro) partes.push('Secure');
  return partes.join('; ');
}

export function cookieApagado({ seguro = false } = {}) {
  const partes = ['yf_refresh=', 'HttpOnly', 'SameSite=Strict', 'Path=/api/auth', 'Max-Age=0'];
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
export function origemPermitida(origem, { hospedado, hosts = [], porta, dominio = null }) {
  const alvo = String(origem ?? '').toLowerCase();
  if (!hospedado) return origensPermitidas(porta).has(alvo);
  if (origensHospedadas(hosts).has(alvo)) return true;
  if (dominio === null) return false;
  if (!alvo.startsWith('https://')) return false;
  return subdominioDe(alvo.slice('https://'.length), dominio) !== null;
}

export function avaliar(req, {
  porta, token, exigeToken, mutacaoConhecida = false, modo = LOCAL, hosts = null,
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
}) {
  const hospedado = modo === HOSPEDADO;

  // Camada 2 — só local. Hospedado, o socket vem sempre do proxy da plataforma,
  // nunca do loopback, e manter a guarda recusaria 100% do tráfego legítimo.
  // O que a substitui não é uma checagem mais fraca aqui: é a autenticação de
  // `auth.mjs`, que hospedado passa a ser OBRIGATÓRIA (ver `rotas.mjs`).
  if (!hospedado && !ehLoopback(req)) {
    return { status: 403, motivo: 'origem fora do loopback' };
  }

  // Camada 3 — vale nos dois modos; muda a lista.
  const host = (req.headers.host ?? '').toLowerCase();
  const permitidos = hospedado ? hostsPermitidosHospedado(hosts ?? [], porta) : hostsPermitidos(porta);
  // O domínio dos assinantes só alarga a lista no modo hospedado: local não tem
  // assinante, e aceitar a forma ali seria superfície de graça.
  const dominio = hospedado ? dominioAssinantes : null;
  if (!aceitaHost(host, { hosts: hosts ?? [], dominio, permitidos })) {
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

  // Camada 5 — vale nos dois modos; hospedado, só HTTPS entra na lista.
  if (METODOS_DE_MUTACAO.has(metodo)) {
    const origem = req.headers.origin;
    if (!origem) {
      if (exigeOrigem) return { status: 403, motivo: 'mutação sem header Origin' };
    } else {
      // Presente, é conferido SEMPRE — inclusive nas rotas dispensadas da
      // exigência. Ver o comentário de `exigeOrigem`.
      if (!origemPermitida(origem, { hospedado, hosts: hosts ?? [], porta, dominio })) {
        return { status: 403, motivo: `Origin não permitido: ${origem}` };
      }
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
