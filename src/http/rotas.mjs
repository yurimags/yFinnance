/**
 * rotas.mjs — roteamento HTTP.
 *
 * Os arquivos do frontend são servidos por um MAPA EXPLÍCITO de caminho para
 * arquivo, não por resolução de caminho a partir da URL. Isso elimina por
 * construção a classe inteira de path traversal (secao 3.2): não existe
 * caminho arbitrário a percorrer.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  avaliar, identificar, segredoConfere,
  cabecalhosDeDados, cabecalhosDeDocumento, METODOS_DE_MUTACAO,
} from './seguranca.mjs';
import { ROTAS, compilarRotas } from './api.mjs';
import { quantosUsuarios, verificarAccess } from '../dominio/auth.mjs';
import { HOSPEDADO } from '../core/modo.mjs';
import * as log from '../core/log.mjs';

compilarRotas();

const DIR_WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');

const ESTATICOS = new Map([
  ['/', { arquivo: 'index.html', tipo: 'text/html; charset=utf-8' }],
  ['/index.html', { arquivo: 'index.html', tipo: 'text/html; charset=utf-8' }],
  ['/app.js', { arquivo: 'app.js', tipo: 'text/javascript; charset=utf-8' }],
  ['/estilo.css', { arquivo: 'estilo.css', tipo: 'text/css; charset=utf-8' }],
  ['/fontes.css', { arquivo: 'fontes.css', tipo: 'text/css; charset=utf-8' }],
  ['/favicon.svg', { arquivo: 'favicon.svg', tipo: 'image/svg+xml' }],
]);

for (const [nome, tipo] of [
  ['telas.js', 'text/javascript; charset=utf-8'],
  ['componentes.js', 'text/javascript; charset=utf-8'],
  ['formato.js', 'text/javascript; charset=utf-8'],
  ['agregar.js', 'text/javascript; charset=utf-8'],
  ['anim.js', 'text/javascript; charset=utf-8'],
  ['substrato.js', 'text/javascript; charset=utf-8'],
  ['som.js', 'text/javascript; charset=utf-8'],
  ['hud.js', 'text/javascript; charset=utf-8'],
]) {
  ESTATICOS.set(`/${nome}`, { arquivo: nome, tipo });
}

/**
 * As fontes da identidade, hospedadas aqui (OFL 1.1 — ver `vendor/LICENCAS.md`).
 *
 * A lista é DERIVADA do diretório, e não escrita à mão, porque são 14 arquivos
 * gerados por `infra/baixar-fontes.mjs` — repetir os nomes aqui criaria a
 * segunda fonte que envelhece na primeira vez que um peso for acrescentado.
 *
 * Isso NÃO reabre o path traversal que o mapa explícito fecha: a leitura do
 * diretório acontece uma vez, na subida, e o que entra no mapa são as chaves
 * fixas resultantes. Nenhum caminho vem da URL. O filtro por extensão é a
 * segunda guarda — um arquivo solto ali não vira rota.
 */
for (const nome of fs.readdirSync(path.join(DIR_WEB, 'fontes')).filter((n) => n.endsWith('.woff2'))) {
  ESTATICOS.set(`/fontes/${nome}`, { arquivo: `fontes/${nome}`, tipo: 'font/woff2' });
}

/**
 * Bibliotecas de terceiro, servidas do PRÓPRIO app (ADR-0030).
 *
 * Entrada explícita por arquivo, e não um diretório servido: o mapa do
 * ADR-0009 existe justamente para não haver caminho arbitrário a percorrer.
 * Três linhas é o preço de manter essa garantia.
 */
for (const nome of [
  'motion.js',
  'gsap.js',
  'anime.js',
  // O three é ESM e vem em DOIS arquivos: o build principal abre com
  // `import … from "./three.core.min.js"`, resolvido pelo navegador contra a
  // URL do próprio módulo. Servir só o primeiro daria um 404 tardio, dentro do
  // `import()` — que o `catch` de `substrato.js` trata como "sem malha", ou
  // seja, o app pareceria degradar corretamente enquanto o defeito era nosso.
  'three.module.min.js',
  'three.core.min.js',
]) {
  ESTATICOS.set(`/vendor/${nome}`, { arquivo: `vendor/${nome}`, tipo: 'text/javascript; charset=utf-8' });
}

/**
 * Rotas que dispensam token de inicialização.
 *
 * O healthcheck, que não revela nada, e as de autenticação — que não podem
 * exigir estar autenticado para autenticar. Elas têm proteção própria: senha,
 * refresh token e o freio de tentativas em `auth.mjs`.
 *
 * ⚠️ ACRESCENTAR UMA LINHA AQUI TORNA UMA ROTA PÚBLICA. O desenho nega por
 * default, então esta lista é a única superfície pública do app — e até a
 * `T-A.1` ela era privada, não exportada, e NENHUM teste afirmava quem estava
 * dentro. Era barreira sem portão: a suíte inteira ficava verde com uma rota de
 * dados acrescentada aqui.
 *
 * Por isso ela é exportada: `tests/allowlist.test.mjs` crava a pertinência
 * exata e prova o recíproco (toda rota de fora exige credencial). Mudar este
 * conjunto é decisão de segurança e exige ADR — o teste vai reprovar, e a
 * reprovação é o portão funcionando, não um teste a amansar.
 */
export const SEM_TOKEN = new Set([
  '/api/saude',
  '/api/auth/estado',
  '/api/auth/registrar',
  '/api/auth/login',
  '/api/auth/refresh',
  '/api/auth/logout',
  /**
   * O webhook do Stripe (ADR-0042). Entra aqui porque nenhuma credencial deste
   * app pode chegar ao Stripe — o que ele apresenta é uma assinatura HMAC do
   * corpo, conferida na própria rota, com janela de replay de 300 s.
   *
   * ⚠️ Acrescentar esta linha FEZ `tests/allowlist.test.mjs` REPROVAR, e a
   * reprovação era o portão funcionando. A lista de lá foi atualizada JUNTO com
   * o ADR, nunca antes dele — é o §5.3 do prompt da Fase C.
   */
  '/api/stripe/webhook',
]);

const ehRotaDeAuth = (caminho) => caminho.startsWith('/api/auth/');

/**
 * Os únicos caminhos que um servidor HOSPEDADO e sem dono cadastrado atende.
 *
 * Subconjunto estrito de `SEM_TOKEN`: `login`, `refresh` e `logout` ficam de
 * fora porque, sem conta, não há o que autenticar, renovar ou encerrar — e
 * mantê-los abertos daria superfície de graça.
 *
 * ⚠️ Exportado pelo mesmo motivo de `SEM_TOKEN`, e com o mesmo aviso: mudar
 * este conjunto é decisão de segurança e exige ADR. Ele governa a janela entre
 * o primeiro deploy e o cadastro do dono — a mais perigosa que este app tem.
 */
export const PROVISIONAMENTO = new Set(['/api/saude', '/api/auth/estado', '/api/auth/registrar']);

/**
 * Rotas da PLATAFORMA — servidas pelo servidor, não por um assinante.
 *
 * Hoje é uma só: o webhook do Stripe. Ela é diferente de toda outra rota deste
 * app em quatro coisas ao mesmo tempo, e cada uma tem de ser uma decisão:
 *
 *   1. não pede `Origin`      — é POST de servidor, não existe navegador;
 *   2. não tem tenant         — escreve no REGISTRO, não no banco de ninguém;
 *   3. não pede assinatura    — é ela que decide quem tem assinatura;
 *   4. não pede credencial    — o que autentica é o HMAC do corpo.
 *
 * ⚠️ Quatro exceções na mesma rota é muita exceção, e é por isso que ela é
 * nomeada num conjunto EXPORTADO em vez de espalhada em `if (caminho === …)`.
 * `tests/webhook.test.mjs` crava a pertinência exata dos quatro conjuntos e
 * prova o recíproco: nenhuma outra rota herdou nenhuma das quatro.
 */
export const PLATAFORMA = new Set(['/api/stripe/webhook']);

/** As rotas dispensadas da EXIGÊNCIA de `Origin`. Ver `avaliar` em seguranca.mjs. */
export const SEM_ORIGEM = new Set(['/api/stripe/webhook']);

const LIMITE_CORPO = 32 * 1024 * 1024; // 32 MB: um OFX de anos inteiros cabe

/**
 * O webhook tem limite PRÓPRIO, e muito menor.
 *
 * Os 32 MB acima foram dimensionados para um OFX de anos inteiros, chegando por
 * uma rota que exige credencial. O webhook é público — o que o protege é o HMAC,
 * e o HMAC só é conferido DEPOIS de o corpo inteiro estar na memória. Aceitar
 * 32 MB ali daria a quem descobrisse a URL um jeito barato de ocupar memória do
 * processo sem ter segredo nenhum.
 *
 * Um evento do Stripe tem dezenas de KB; 256 KB é folgado para o maior deles.
 */
export const LIMITE_CORPO_WEBHOOK = 256 * 1024;

function casar(caminho) {
  const encontradas = [];
  for (const rota of ROTAS) {
    if (typeof rota.caminho === 'string') {
      if (rota.caminho === caminho) encontradas.push({ rota, params: {} });
      continue;
    }
    const m = rota.caminho.exec(caminho);
    if (m) encontradas.push({ rota, params: m.groups ?? {} });
  }
  return encontradas;
}

export function criarManipulador(ctx) {
  return function manipular(req, res) {
    const inicio = process.hrtime.bigint();
    let url;
    try {
      url = new URL(req.url, `http://127.0.0.1:${ctx.porta}`);
    } catch {
      return responder(res, 400, cabecalhosDeDados(), JSON.stringify({ erro: 'URL inválida' }));
    }

    const caminho = url.pathname;
    const metodo = (req.method ?? 'GET').toUpperCase();
    const ehApi = caminho.startsWith('/api/');
    const candidatas = ehApi ? casar(caminho) : [];

    // GET num caminho que só existe como mutação tem de dar 405, não 404.
    const mutacaoConhecida =
      candidatas.length > 0
      && !METODOS_DE_MUTACAO.has(metodo)
      && candidatas.every((c) => METODOS_DE_MUTACAO.has(c.rota.metodo));

    // Existe conta cadastrada? A resposta troca QUAL credencial vale.
    //
    // ⚠️ Esta pergunta precisa vir ANTES de `avaliar`, e foi um defeito real
    // não vir: com conta criada, `avaliar` ainda exigia o token de
    // inicialização e respondia 401 antes de o access token sequer ser olhado.
    // O sintoma era perverso — a pessoa fazia login com sucesso e levava
    // "token de sessão ausente" em toda tela seguinte. Não aparecia em quem
    // abriu o app pelo atalho (o token vem na URL e fica no sessionStorage),
    // só em quem abriu pelo favorito ou noutro navegador.
    // Rota da plataforma: não pertence a assinante nenhum, e por isso não
    // pergunta pelo banco de ninguém. Ver `PLATAFORMA`.
    const dePlataforma = ehApi && PLATAFORMA.has(caminho);

    const temUsuarios = ehApi && !dePlataforma ? quantosUsuarios(ctx.db) > 0 : false;
    const hospedado = ctx.modo === HOSPEDADO;

    const recusa = avaliar(req, {
      porta: ctx.porta,
      token: ctx.token,
      // Sem conta, o token de inicialização é a única barreira e continua
      // valendo. Com conta, quem manda é o access token, conferido logo abaixo.
      //
      // ⚠️ Hospedado ele NUNCA vale, e não por relaxamento: ele é entregue
      // abrindo o navegador em `#token=…`, e não existe navegador para abrir do
      // outro lado. Exigi-lo tornaria a API inalcançável; aceitá-lo como
      // opcional seria pior. Quem ocupa o lugar dele é o bloco logo abaixo.
      exigeToken: ehApi && !SEM_TOKEN.has(caminho) && !temUsuarios && !hospedado,
      mutacaoConhecida,
      modo: ctx.modo,
      hosts: ctx.hosts,
      exigeOrigem: !SEM_ORIGEM.has(caminho),
    });

    if (recusa) {
      log.aviso('http', `${metodo} ${caminho} -> ${recusa.status} (${recusa.motivo})`);
      return responder(res, recusa.status, cabecalhosDeDados(), JSON.stringify({ erro: recusa.motivo }));
    }

    if (!ehApi) return servirEstatico(res, caminho, metodo);

    /**
     * ⛔ A JANELA DE EXPOSIÇÃO DO MODO HOSPEDADO, fechada aqui.
     *
     * `identificar()` libera tudo enquanto `temUsuarios` é falso — é o que
     * permite abrir o app local e usar antes de criar login, e em 127.0.0.1
     * isso é seguro. Público, é o contrário: entre o primeiro deploy e o
     * cadastro do dono, a API inteira ficaria aberta a quem descobrisse a URL,
     * e `registrar_` só aceita UMA conta — ou seja, um estranho que chegasse
     * primeiro viraria o dono, para sempre.
     *
     * Hospedado, portanto, banco sem conta atende exatamente três caminhos:
     * o healthcheck, o estado (que só diz "precisa criar conta") e o cadastro.
     */
    if (hospedado && !dePlataforma && !temUsuarios && !PROVISIONAMENTO.has(caminho)) {
      const motivo = 'este servidor ainda não tem dono cadastrado';
      log.aviso('http', `${metodo} ${caminho} -> 401 (${motivo})`);
      return responder(res, 401, cabecalhosDeDados(), JSON.stringify({ erro: motivo }));
    }

    /**
     * E o cadastro do dono exige o segredo de provisionamento.
     *
     * Sem isto, o parágrafo acima só troca "roubam seus dados" por "roubam sua
     * vaga": qualquer um poderia registrar a única conta que o app aceita. O
     * segredo é comparado em tempo constante e vive só no ambiente do host —
     * nunca no repositório, nunca em log.
     */
    if (hospedado && caminho === '/api/auth/registrar') {
      if (!segredoConfere(req.headers['x-provisionamento'], ctx.segredoProvisionamento)) {
        const motivo = 'segredo de provisionamento ausente ou inválido';
        log.aviso('http', `${metodo} ${caminho} -> 403 (${motivo})`);
        return responder(res, 403, cabecalhosDeDados(), JSON.stringify({ erro: motivo }));
      }
    }

    // Identidade. Enquanto não houver conta cadastrada, o app é o local de
    // sempre; a partir da primeira, só o access token abre as rotas de dados.
    let identidade = { ok: true, usuario: null, modo: 'local' };
    if (!SEM_TOKEN.has(caminho)) {
      identidade = identificar(req, {
        temUsuarios,
        ehRotaDeAuth: ehRotaDeAuth(caminho),
        /**
         * ⛔ O verificador vai AMARRADO ao assinante deste contexto.
         *
         * Passar `verificarAccess` cru — como estava — aceita qualquer token
         * assinado por este processo, e o processo assina com UM segredo só
         * para todos os assinantes. Como cada banco de assinante tem o próprio
         * `usuario_id = 1`, o `sub` não distingue ninguém: o token do cliente A
         * seria reconhecido como o dono do cliente B.
         *
         * O vínculo é conferido aqui, e não dentro do manipulador, porque um
         * manipulador que esquecesse a conferência não teria sintoma nenhum.
         */
        verificarAccess: (t) => verificarAccess(t, { tenant: ctx.tenant ?? null }),
      });
      if (!identidade.ok) {
        log.aviso('http', `${metodo} ${caminho} -> ${identidade.status} (${identidade.motivo})`);
        return responder(res, identidade.status, cabecalhosDeDados(), JSON.stringify({ erro: identidade.motivo }));
      }
    }

    const escolhida = candidatas.find((c) => c.rota.metodo === metodo);
    if (!escolhida) {
      const status = candidatas.length > 0 ? 405 : 404;
      const erro = candidatas.length > 0
        ? `use ${[...new Set(candidatas.map((c) => c.rota.metodo))].join(' ou ')}`
        : 'rota não encontrada';
      return responder(res, status, cabecalhosDeDados(), JSON.stringify({ erro }));
    }

    /**
     * ⛔ Corpo CRU para quem verifica assinatura, e limite próprio para quem é
     * público. Ver `LIMITE_CORPO_WEBHOOK` e o cabeçalho de `integracoes/stripe.mjs`.
     *
     * `lerCorpo` faz `JSON.parse` e DESCARTA o buffer. Reserializar depois muda
     * espaço em branco e ordem de chave, e a assinatura deixa de casar — com um
     * sintoma que aponta para o lugar errado ("o Stripe mandou assinatura
     * errada"). Por isso a rota declara `corpoCru: true` e recebe o Buffer.
     */
    const lido = escolhida.rota.corpoCru
      ? lerCorpoCru(req, LIMITE_CORPO_WEBHOOK)
      : lerCorpo(req);

    lido
      // `await` no resultado: um manipulador `async` (a sincronização com a
      // Pluggy é o primeiro) devolve uma Promise, e serializá-la direto
      // responderia `{}` com HTTP 200 — sucesso falso — enquanto a rejeição
      // virava unhandledRejection. Ver ADR-0026.
      .then(async (corpo) => {
        const resultado = await escolhida.rota.manipular({
          ctx,
          db: ctx.db,
          params: escolhida.params,
          query: Object.fromEntries(paramsMultivalorados(url.searchParams)),
          corpo,
          req,
          usuario: identidade.usuario,
        });
        const status = escolhida.rota.status ?? (metodo === 'POST' ? 201 : 200);
        // `__cookie` e `__status` saem do corpo antes de serializar: são
        // instruções para o transporte, não dados da resposta. Sem removê-los,
        // o refresh token voltaria TAMBÉM no JSON — e aí o `HttpOnly` do
        // cookie não protegeria nada, porque a cópia legível estaria no corpo.
        const { __cookie, __status, ...dados } = resultado ?? {};
        const cabecalhos = cabecalhosDeDados();
        if (__cookie) cabecalhos['Set-Cookie'] = __cookie;
        responder(res, __status ?? status, cabecalhos, JSON.stringify(dados, null, 2));
      })
      .catch((e) => {
        const status = e.status ?? 500;
        if (status >= 500) log.erro('http', `${metodo} ${caminho} -> ${status}: ${e.message}`);
        responder(res, status, cabecalhosDeDados(), JSON.stringify({ erro: e.message, campo: e.campo ?? null, tipo: e.name }));
      })
      .finally(() => {
        const ms = Number((process.hrtime.bigint() - inicio) / 1000000n);
        log.info('http', `${metodo} ${caminho} -> ${res.statusCode} (${ms}ms)`);
      });
  };
}

/** `?conta_id=1&conta_id=2` vira `{conta_id: [1,2]}`; valor único fica escalar. */
function paramsMultivalorados(sp) {
  const mapa = new Map();
  for (const chave of new Set(sp.keys())) {
    const todos = sp.getAll(chave);
    mapa.set(chave, todos.length > 1 ? todos : todos[0]);
  }
  return mapa;
}

function servirEstatico(res, caminho, metodo) {
  if (metodo !== 'GET' && metodo !== 'HEAD') {
    return responder(res, 405, cabecalhosDeDados(), JSON.stringify({ erro: 'método não permitido' }));
  }
  const estatico = ESTATICOS.get(caminho);
  if (!estatico) return responder(res, 404, cabecalhosDeDados(), JSON.stringify({ erro: 'não encontrado' }));

  // Uma entrada do mapa apontando para arquivo inexistente derrubaria o
  // PROCESSO: `readFileSync` lança de dentro do listener de `http`, e um throw
  // síncrono ali é `uncaughtException`. O mapa tinha `graficos.js`, que nunca
  // existiu — bastava um GET nele para o app morrer (ADR-0018).
  let conteudo;
  try {
    conteudo = fs.readFileSync(path.join(DIR_WEB, estatico.arquivo));
  } catch (e) {
    log.erro('http', `estático ausente: ${estatico.arquivo} (${e.code})`);
    return responder(res, 404, cabecalhosDeDados(), JSON.stringify({ erro: 'não encontrado' }));
  }
  return responder(res, 200, cabecalhosDeDocumento(estatico.tipo), conteudo);
}

/**
 * Junta os bytes do corpo, com um teto. Não interpreta nada.
 *
 * Extraído de `lerCorpo` em vez de duplicado: o teto e o `req.destroy()` são a
 * proteção contra corpo infinito, e uma segunda cópia deles divergiria na
 * primeira vez que um dos dois fosse ajustado.
 */
function lerCorpoCru(req, limite) {
  const metodo = (req.method ?? 'GET').toUpperCase();
  if (!METODOS_DE_MUTACAO.has(metodo)) return Promise.resolve(Buffer.alloc(0));

  return new Promise((resolve, reject) => {
    const pedacos = [];
    let tamanho = 0;
    req.on('data', (c) => {
      tamanho += c.length;
      if (tamanho > limite) {
        const e = new Error('corpo da requisição excede o limite');
        e.status = 413;
        req.destroy();
        return reject(e);
      }
      pedacos.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(pedacos)));
    req.on('error', reject);
  });
}

function lerCorpo(req) {
  const metodo = (req.method ?? 'GET').toUpperCase();
  if (!METODOS_DE_MUTACAO.has(metodo)) return Promise.resolve(null);

  return lerCorpoCru(req, LIMITE_CORPO).then((bytes) => {
    const texto = bytes.toString('utf8');
    if (!texto.trim()) return {};
    try {
      return JSON.parse(texto);
    } catch {
      const e = new Error('corpo não é JSON válido');
      e.status = 400;
      throw e;
    }
  });
}

function responder(res, status, cabecalhos, corpo) {
  if (res.headersSent) return;
  res.writeHead(status, cabecalhos);
  res.end(corpo);
}
