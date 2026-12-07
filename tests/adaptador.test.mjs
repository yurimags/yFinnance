/**
 * adaptador.test.mjs — o portão da FRONTEIRA da função do Vercel (achado C-24).
 *
 * ## ⛔ O defeito que este arquivo existe para não deixar voltar
 *
 * `api/proxy.mjs` foi escrito supondo que a plataforma invocasse o handler no
 * estilo **Web**: um argumento, um `Request`, e uma `Response` devolvida. O
 * runtime do Vercel invoca no estilo **Node**: `(req, res)`. A diferença não
 * aparece na subida — o app subia inteiro, e o log de duas fases seguidas prova
 * isso — e sim em CADA requisição:
 *
 * ```
 * TypeError: Invalid URL
 *     at comoRequisicaoNode (file:///var/task/api/proxy.mjs:192:15)
 *     code: 'ERR_INVALID_URL', input: '/api/contas'
 * ```
 *
 * `new URL('/api/contas')` lança porque um `IncomingMessage` carrega o
 * **caminho** em `req.url`, e não uma URL absoluta. Toda rota de API respondeu
 * 500 no preview enquanto o log de subida dizia que estava tudo bem.
 *
 * ## ⚠️ Por que NENHUMA suíte pegou isto
 *
 * As 103 rotas são medidas contra `criarManipulador` — o roteador, que fala
 * Node nativamente e sempre falou. O adaptador ficava entre a plataforma e o
 * roteador, e a plataforma só existe depois do deploy. A fronteira era o único
 * trecho do caminho de produção que nenhum teste atravessava, e foi exatamente
 * ali que o defeito morou por duas fases.
 *
 * É a lição de sempre neste repositório, na versão mais cara dela: *código sem
 * portão é código sem prova*, e a suíte verde não estava medindo o que ela
 * parecia medir.
 *
 * ## O que este arquivo mede
 *
 * A fronteira, e só ela. Ele não sobe banco, não abre conexão e não conhece
 * rota nenhuma: o manipulador é INJETADO, do mesmo jeito que `fetch` é injetado
 * nas integrações. O que está sob prova é a tradução — quem chama, com que
 * forma, e o que sai do outro lado.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import servir, { atender, coletorDeResposta } from '../api/proxy.mjs';
import { bancoMigrado, fecharBanco } from './ajuda.mjs';
import { criarContexto } from '../src/app.mjs';
import { criarManipulador } from '../src/http/rotas.mjs';
import * as auth from '../src/dominio/auth.mjs';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('A9-06: adaptador aguarda login pelo roteador e banco reais antes de concluir', async (t) => {
  const db=await bancoMigrado();t.after(()=>fecharBanco(db));
  const credenciais={email:'adaptador@qa.invalid',senha:'Senha-sintetica-2026!'};
  await auth.registrar_(db,{...credenciais,nome:'Sintético'});
  const ctx=criarContexto({db,schema:db.schema},{hosts:['localhost'],porta:80});
  const req=requisicaoNode({url:'/api/auth/login',method:'POST',headers:{host:'localhost',origin:'https://localhost'},corpo:JSON.stringify(credenciais)});
  const res=respostaNode();
  await atender(criarManipulador(ctx),req,res);
  assert.equal(res.headersSent,true,'a função terminou antes de gravar a resposta de login');
  assert.equal(res.statusCode,200);
  assert.ok(JSON.parse(res.corpo).access);
  assert.match(String(res.cabecalhos['Set-Cookie']),/HttpOnly/);
});

test('A2-05: falha de configuração responde 503 genérico nos contratos Web e Node', async () => {
  const anterior=process.env.STRIPE_SECRET_KEY;
  process.env.STRIPE_SECRET_KEY='pk_configuracao_invalida_sintetica';
  try {
    const web=await servir(new Request('https://yfinnance-preview.vercel.app/api/saude'));
    assert.equal(web.status,503);
    assert.deepEqual(await web.json(),{erro:'serviço temporariamente indisponível'});
    const node=respostaNode();
    await servir(requisicaoNode(),node);
    assert.equal(node.statusCode,503);
    assert.deepEqual(JSON.parse(node.corpo),{erro:'serviço temporariamente indisponível'});
  } finally {
    if(anterior===undefined)delete process.env.STRIPE_SECRET_KEY;
    else process.env.STRIPE_SECRET_KEY=anterior;
  }
});

/**
 * Um `IncomingMessage` de mentira, com o que `rotas.mjs` realmente usa.
 *
 * ⚠️ `url` é o CAMINHO, com querystring, e é isso que faz este objeto valer
 * como fixture: uma fixture que trouxesse URL absoluta aqui não reproduziria o
 * C-24 e passaria verde sobre o código quebrado.
 */
function requisicaoNode({ url = '/api/contas', method = 'GET', headers = {}, corpo = null } = {}) {
  const fluxo = corpo === null ? Readable.from([]) : Readable.from([Buffer.from(corpo)]);
  fluxo.headers = { host: 'yfinnance-preview.vercel.app', ...headers };
  fluxo.method = method;
  fluxo.url = url;
  fluxo.socket = null;
  return fluxo;
}

/** Um `ServerResponse` de mentira, com o que `rotas.mjs` realmente usa. */
function respostaNode() {
  return {
    statusCode: 200,
    headersSent: false,
    cabecalhos: null,
    corpo: undefined,
    writeHead(status, cabecalhos = {}) {
      this.statusCode = status;
      this.cabecalhos = cabecalhos;
      this.headersSent = true;
      return this;
    },
    end(corpo) {
      this.headersSent = true;
      this.corpo = corpo;
      return this;
    },
  };
}

/**
 * O manipulador injetado: ele DEVOLVE o que recebeu.
 *
 * Um eco é o que prova tradução. Um stub que respondesse 200 fixo passaria com
 * o corpo perdido, o `Host` errado e a URL truncada — os três defeitos que esta
 * suíte procura.
 */
async function eco(req, res) {
  const pedacos = [];
  for await (const pedaco of req) pedacos.push(pedaco);
  const visto = {
    url: req.url,
    metodo: req.method,
    host: req.headers.host,
    tipo: req.headers['content-type'] ?? null,
    corpo: Buffer.concat(pedacos).toString('utf8'),
  };
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(visto));
}

// ---------------------------------------------------------------------------
// MODO NODE — o que o Vercel de verdade entrega
// ---------------------------------------------------------------------------

test('C-24: requisição no estilo Node, com `url` de CAMINHO, atravessa', async () => {
  const req = requisicaoNode({ url: '/api/contas' });
  const res = respostaNode();

  await atender(eco, req, res);

  assert.equal(res.statusCode, 200, 'o adaptador derrubou a requisição — é o C-24 de volta');
  const visto = JSON.parse(res.corpo);
  assert.equal(visto.url, '/api/contas');
  assert.equal(visto.metodo, 'GET');
});

test('modo Node: a querystring chega inteira ao roteador', async () => {
  const req = requisicaoNode({ url: '/api/lancamentos?conta_id=1&conta_id=2&mes=2026-08' });
  const res = respostaNode();

  await atender(eco, req, res);

  const visto = JSON.parse(res.corpo);
  assert.equal(visto.url, '/api/lancamentos?conta_id=1&conta_id=2&mes=2026-08');
});

/**
 * ⛔ O `Host` vem de `x-forwarded-host` quando ele existe.
 *
 * A plataforma reescreve `host` para o domínio interno do deploy. A camada 3 de
 * `seguranca.mjs` confere `Host` contra a allowlist — com o valor reescrito,
 * TODA requisição levaria 403. Pior que o 403: a resolução de assinante por
 * subdomínio leria o host errado e serviria o schema de outro.
 */
test('modo Node: `Host` vem de `x-forwarded-host` quando ele existe', async () => {
  const req = requisicaoNode({
    headers: { host: 'yfinnance-abc123-yurimags21.vercel.app', 'x-forwarded-host': 'meu.yfinnance.app' },
  });
  const res = respostaNode();

  await atender(eco, req, res);

  const visto = JSON.parse(res.corpo);
  assert.equal(visto.host, 'meu.yfinnance.app', 'o host reescrito pela plataforma venceu — a allowlist mede o domínio errado');
});

test('modo Node: sem `x-forwarded-host`, o `Host` original é preservado', async () => {
  const req = requisicaoNode({ headers: { host: 'yfinnance-preview.vercel.app' } });
  const res = respostaNode();

  await atender(eco, req, res);

  assert.equal(JSON.parse(res.corpo).host, 'yfinnance-preview.vercel.app');
});

test('modo Node: o corpo de um POST chega INTEIRO', async () => {
  const carga = JSON.stringify({ descricao: 'sintético', valor_centavos: 12345 });
  const req = requisicaoNode({
    url: '/api/lancamentos',
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    corpo: carga,
  });
  const res = respostaNode();

  await atender(eco, req, res);

  const visto = JSON.parse(res.corpo);
  assert.equal(visto.corpo, carga, 'o corpo chegou truncado ou vazio');
  assert.equal(visto.tipo, 'application/json');
});

test('modo Node: um GET sem corpo não quebra', async () => {
  const req = requisicaoNode({ url: '/api/saude', method: 'GET' });
  const res = respostaNode();

  await atender(eco, req, res);

  assert.equal(res.statusCode, 200);
  assert.equal(JSON.parse(res.corpo).corpo, '', 'um GET sem corpo tem de render corpo vazio, não erro');
});

/**
 * ⛔ `atender` só termina quando a resposta terminou.
 *
 * Numa função serverless, devolver antes de a resposta estar escrita é entregar
 * a instância de volta à plataforma com trabalho pela metade. O roteador é
 * `async`; esperar por ele é o que impede a resposta truncada.
 */
test('modo Node: `atender` espera o roteador terminar antes de devolver', async () => {
  const req = requisicaoNode();
  const res = respostaNode();

  const devagar = async (r, s) => {
    await new Promise((pronto) => { setTimeout(pronto, 20); });
    s.writeHead(204, {});
    s.end();
  };

  await atender(devagar, req, res);
  assert.equal(res.statusCode, 204, '`atender` devolveu antes de a resposta existir');
});

/**
 * Uma exceção do roteador vira 500 — e a MENSAGEM não vai para o cliente.
 *
 * ⚠️ O que escapa de todos os catch é justamente o erro que ninguém
 * classificou, e é o mais provável de carregar host, caminho ou detalhe de
 * driver (ver `tests/vazamento-erro.test.mjs`).
 */
test('modo Node: exceção do roteador vira 500 sem vazar a mensagem', async () => {
  const req = requisicaoNode();
  const res = respostaNode();

  const explode = () => { throw new Error('senha=hunter2 host=db.interno'); };

  await atender(explode, req, res);

  assert.equal(res.statusCode, 500);
  assert.ok(!String(res.corpo).includes('hunter2'), 'a mensagem do erro vazou para o cliente');
  assert.ok(!String(res.corpo).includes('db.interno'), 'a mensagem do erro vazou para o cliente');
});

// ---------------------------------------------------------------------------
// MODO WEB — a outra forma, mantida viva de propósito
// ---------------------------------------------------------------------------

test('modo Web: um `Request` com URL absoluta atravessa e devolve `Response`', async () => {
  const requisicao = new Request('https://yfinnance-preview.vercel.app/api/contas?ativo=1', {
    method: 'GET',
    headers: { host: 'yfinnance-preview.vercel.app' },
  });

  const resposta = await atender(eco, requisicao);

  assert.ok(resposta instanceof Response, 'o modo Web tem de devolver uma `Response`');
  assert.equal(resposta.status, 200);
  const visto = await resposta.json();
  assert.equal(visto.url, '/api/contas?ativo=1', 'a URL absoluta não virou caminho + querystring');
});

test('modo Web: o corpo de um POST chega inteiro, e o GET sem corpo não lança', async () => {
  const carga = JSON.stringify({ email: 'ninguem@exemplo.test' });
  const post = new Request('https://yfinnance-preview.vercel.app/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: carga,
  });
  assert.equal((await (await atender(eco, post)).json()).corpo, carga);

  // `Readable.fromWeb(null)` lança: um GET tem `body` nulo, e sem a guarda toda
  // leitura viraria erro antes de a rota existir.
  const get = new Request('https://yfinnance-preview.vercel.app/api/saude');
  assert.equal((await (await atender(eco, get)).json()).corpo, '');
});

test('modo Web: `Host` também vem de `x-forwarded-host`', async () => {
  const requisicao = new Request('https://interno.vercel.app/api/contas', {
    headers: { host: 'interno.vercel.app', 'x-forwarded-host': 'meu.yfinnance.app' },
  });

  const visto = await (await atender(eco, requisicao)).json();
  assert.equal(visto.host, 'meu.yfinnance.app');
});

/**
 * `Set-Cookie` é o único header que pode repetir e NÃO pode ser juntado por
 * vírgula: a data do `Expires` tem vírgula dentro. Quando ele vem como array,
 * cada valor precisa virar uma linha própria.
 */
test('modo Web: `Set-Cookie` em array vira uma linha por cookie', async () => {
  const { res, pronta } = coletorDeResposta();
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Set-Cookie': ['a=1; Expires=Wed, 21 Oct 2026 07:28:00 GMT', 'b=2; Path=/'],
  });
  res.end('{}');

  const resposta = await pronta;
  const cookies = resposta.headers.getSetCookie();
  assert.equal(cookies.length, 2, `os dois cookies viraram ${cookies.length} linha(s)`);
  assert.ok(cookies[0].startsWith('a=1'));
  assert.ok(cookies[1].startsWith('b=2'));
});

// ---------------------------------------------------------------------------
// O portão de TEXTO — o C-24 fechado por construção
// ---------------------------------------------------------------------------

/**
 * ⛔ NENHUM `new URL(...)` de UM argumento em `api/proxy.mjs`.
 *
 * Os casos acima provam o comportamento de hoje. Este portão fecha a porta pela
 * qual o defeito entrou: `new URL(x)` só funciona se `x` for absoluta, e a
 * fronteira recebe caminho relativo metade das vezes. Com base, as duas formas
 * funcionam — e a `TypeError: Invalid URL` deixa de ser possível de escrever.
 *
 * ⚠️ Ele lê TEXTO, e por isso não substitui os casos acima: um adaptador
 * logicamente errado com a base no lugar passa por aqui inteiro.
 */
test('C-24: `api/proxy.mjs` nunca constrói `new URL` sem base', () => {
  const fonte = fs.readFileSync(path.join(RAIZ, 'api', 'proxy.mjs'), 'utf8');

  const chamadas = [...fonte.matchAll(/new URL\(([^)]*)\)/g)].map((m) => m[1]);
  assert.ok(chamadas.length > 0, 'o regex parou de casar — o portão está medindo o vazio');

  const semBase = chamadas.filter((args) => !args.includes(','));
  assert.deepEqual(
    semBase, [],
    'um `new URL` de um argumento voltou ao adaptador: é o C-24 (`ERR_INVALID_URL`) pronto para repetir',
  );
});
