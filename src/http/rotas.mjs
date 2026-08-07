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
import { avaliar, cabecalhosDeDados, cabecalhosDeDocumento, METODOS_DE_MUTACAO } from './seguranca.mjs';
import { ROTAS, compilarRotas } from './api.mjs';
import * as log from '../core/log.mjs';

compilarRotas();

const DIR_WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');

const ESTATICOS = new Map([
  ['/', { arquivo: 'index.html', tipo: 'text/html; charset=utf-8' }],
  ['/index.html', { arquivo: 'index.html', tipo: 'text/html; charset=utf-8' }],
  ['/app.js', { arquivo: 'app.js', tipo: 'text/javascript; charset=utf-8' }],
  ['/estilo.css', { arquivo: 'estilo.css', tipo: 'text/css; charset=utf-8' }],
  ['/favicon.svg', { arquivo: 'favicon.svg', tipo: 'image/svg+xml' }],
]);

for (const [nome, tipo] of [
  ['telas.js', 'text/javascript; charset=utf-8'],
  ['componentes.js', 'text/javascript; charset=utf-8'],
  ['formato.js', 'text/javascript; charset=utf-8'],
  ['agregar.js', 'text/javascript; charset=utf-8'],
  ['anim.js', 'text/javascript; charset=utf-8'],
]) {
  ESTATICOS.set(`/${nome}`, { arquivo: nome, tipo });
}

/**
 * Bibliotecas de terceiro, servidas do PRÓPRIO app (ADR-0030).
 *
 * Entrada explícita por arquivo, e não um diretório servido: o mapa do
 * ADR-0009 existe justamente para não haver caminho arbitrário a percorrer.
 * Três linhas é o preço de manter essa garantia.
 */
for (const nome of ['motion.js', 'gsap.js', 'anime.js']) {
  ESTATICOS.set(`/vendor/${nome}`, { arquivo: `vendor/${nome}`, tipo: 'text/javascript; charset=utf-8' });
}

/** Rotas que dispensam token: só o healthcheck, e ele não revela nada. */
const SEM_TOKEN = new Set(['/api/saude']);

const LIMITE_CORPO = 32 * 1024 * 1024; // 32 MB: um OFX de anos inteiros cabe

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

    const recusa = avaliar(req, {
      porta: ctx.porta,
      token: ctx.token,
      exigeToken: ehApi && !SEM_TOKEN.has(caminho),
      mutacaoConhecida,
    });

    if (recusa) {
      log.aviso('http', `${metodo} ${caminho} -> ${recusa.status} (${recusa.motivo})`);
      return responder(res, recusa.status, cabecalhosDeDados(), JSON.stringify({ erro: recusa.motivo }));
    }

    if (!ehApi) return servirEstatico(res, caminho, metodo);

    const escolhida = candidatas.find((c) => c.rota.metodo === metodo);
    if (!escolhida) {
      const status = candidatas.length > 0 ? 405 : 404;
      const erro = candidatas.length > 0
        ? `use ${[...new Set(candidatas.map((c) => c.rota.metodo))].join(' ou ')}`
        : 'rota não encontrada';
      return responder(res, status, cabecalhosDeDados(), JSON.stringify({ erro }));
    }

    lerCorpo(req)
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
        });
        const status = escolhida.rota.status ?? (metodo === 'POST' ? 201 : 200);
        responder(res, resultado?.__status ?? status, cabecalhosDeDados(), JSON.stringify(resultado ?? {}, null, 2));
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

function lerCorpo(req) {
  const metodo = (req.method ?? 'GET').toUpperCase();
  if (!METODOS_DE_MUTACAO.has(metodo)) return Promise.resolve(null);

  return new Promise((resolve, reject) => {
    const pedacos = [];
    let tamanho = 0;
    req.on('data', (c) => {
      tamanho += c.length;
      if (tamanho > LIMITE_CORPO) {
        const e = new Error('corpo da requisição excede o limite');
        e.status = 413;
        req.destroy();
        return reject(e);
      }
      pedacos.push(c);
    });
    req.on('end', () => {
      const texto = Buffer.concat(pedacos).toString('utf8');
      if (!texto.trim()) return resolve({});
      try {
        resolve(JSON.parse(texto));
      } catch {
        const e = new Error('corpo não é JSON válido');
        e.status = 400;
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function responder(res, status, cabecalhos, corpo) {
  if (res.headersSent) return;
  res.writeHead(status, cabecalhos);
  res.end(corpo);
}
