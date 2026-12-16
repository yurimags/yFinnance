/**
 * As 7 rotas de autenticação, pelo HTTP de verdade (§A.2).
 *
 * `tests/auth.test.mjs` tem 19 testes e importa `src/dominio/auth.mjs` direto —
 * zero referências a `/api/`. O DOMÍNIO estava testado; o PIPELINE não. E é no
 * pipeline que moram o cookie, a precedência de credencial, o mapeamento de
 * erro de domínio para status HTTP e a allowlist. Nada disso um teste de
 * domínio pode ver.
 *
 * Sobe o servidor de verdade numa porta efêmera, com banco em memória e
 * diretório temporário, e bate nele com `http.request`.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepararBanco, criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { prepararDeTeste, fecharBanco } from './ajuda.mjs';

let servidor;
let ctx;
let porta;
let preparado;
let dirTemp;

const EMAIL = 'dono@exemplo.invalido';
const SENHA = 'uma-senha-bem-comprida-9';
const HOST = 'auth-http-teste.invalid';
const SEGREDO_PROV = 'a'.repeat(32);

before(async () => {
  dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-authhttp-'));
  preparado = await prepararDeTeste();
  const criado = criarServidor(preparado, { hosts: [HOST], segredoProvisionamento: SEGREDO_PROV });
  servidor = criado.servidor;
  ctx = criado.ctx;
  porta = await escutar(servidor, 0);
  ctx.porta = porta;
});

after(async () => {
  await fecharTudo(servidor, preparado.db);
  fs.rmSync(dirTemp, { recursive: true, force: true });
});

function pedir({ caminho, metodo = 'GET', corpo, bearer, cookie }) {
  return new Promise((resolve, reject) => {
    const headers = { Host: HOST };
    const ehMutacao = metodo !== 'GET' && metodo !== 'HEAD';
    if (ehMutacao) headers.Origin = `https://${HOST}`;
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    if (cookie) headers.Cookie = `yf_refresh=${encodeURIComponent(cookie)}`;
    // Sem resolvedor, o cadastro do dono exige o segredo de provisionamento
    // (ADR-0040). Vai em toda chamada: as outras rotas o ignoram.
    headers['X-Provisionamento'] = SEGREDO_PROV;

    let dados = null;
    if (corpo !== undefined) {
      dados = JSON.stringify(corpo);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(dados);
    }

    const req = http.request({ host: ENDERECO, port: porta, path: caminho, method: metodo, headers }, (res) => {
      let texto = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { texto += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(texto); } catch { /* resposta não-JSON */ }
        resolve({ status: res.statusCode, headers: res.headers, json, texto });
      });
    });
    req.on('error', reject);
    if (dados) req.write(dados);
    req.end();
  });
}

/** Extrai o valor de `yf_refresh` do `Set-Cookie` da resposta. */
function refreshDoSetCookie(resposta) {
  const bruto = [].concat(resposta.headers['set-cookie'] ?? []);
  assert.equal(bruto.length, 1, 'esperava exatamente um Set-Cookie');
  const m = /yf_refresh=([^;]*)/.exec(bruto[0]);
  assert.ok(m, `Set-Cookie sem yf_refresh: ${bruto[0]}`);
  return { valor: decodeURIComponent(m[1]), cru: bruto[0] };
}

// ---------------------------------------------------------------------------

test('HTTP /api/auth/estado — antes de existir conta, diz para criar', async () => {
  const r = await pedir({ caminho: '/api/auth/estado' });
  assert.equal(r.status, 200);
  assert.equal(r.json.precisa_criar_conta, true);
  assert.equal(r.json.exige_login, false);
});

let refreshAtual = null;
let accessAtual = null;

test('HTTP /api/auth/registrar — cria a conta e devolve access + cookie de refresh', async () => {
  const r = await pedir({ caminho: '/api/auth/registrar', metodo: 'POST', corpo: { email: EMAIL, senha: SENHA, nome: 'Dono' } });
  assert.equal(r.status, 201);
  assert.ok(r.json.access, 'devolve access token no corpo');
  assert.equal(r.json.usuario.email, EMAIL);

  const cookie = refreshDoSetCookie(r);

  // O refresh NÃO pode voltar também no corpo: se voltasse, o HttpOnly do
  // cookie não protegeria nada, porque a cópia legível estaria no JSON.
  assert.ok(!r.texto.includes(cookie.valor), 'o refresh token vazou no corpo da resposta');

  assert.match(cookie.cru, /HttpOnly/);
  assert.match(cookie.cru, /SameSite=Strict/);
  assert.match(cookie.cru, /Path=\/api\/auth/);
  assert.match(cookie.cru, /Max-Age=\d+/);

  refreshAtual = cookie.valor;
  accessAtual = r.json.access;
});

test('HTTP /api/auth/estado — depois da conta, passa a exigir login', async () => {
  const r = await pedir({ caminho: '/api/auth/estado' });
  assert.equal(r.json.precisa_criar_conta, false);
  assert.equal(r.json.exige_login, true);
});

test('HTTP: criada a conta, o token de inicialização DEIXA de abrir rotas de dados', async () => {
  // A precedência de `identificar()`: criar senha fecha a porta que existia
  // antes dela. Se a porta velha continuasse aberta, a senha seria decoração.
  const r = await pedir({ caminho: '/api/contas' });
  assert.equal(r.status, 401);
  assert.match(r.json.erro, /login/i);
});

test('HTTP /api/auth/eu — sem Bearer responde anônimo; COM Bearer identifica', async () => {
  // `/api/auth/*` não exige access token, de propósito: `refresh` existe
  // justamente para quando o access expirou. `eu` é a sonda que o frontend usa
  // para decidir a tela, então anônimo é resposta legítima — 200 com usuário
  // nulo, sem vazar nada.
  const sem = await pedir({ caminho: '/api/auth/eu' });
  assert.equal(sem.status, 200);
  assert.equal(sem.json.usuario, null);

  // ⛔ O DEFEITO estava aqui: com Bearer VÁLIDO a resposta também vinha
  // `{usuario: null, modo: 'local'}`, porque `identificar()` zerava o dono para
  // todo `/api/auth/*`. A tela de perfil via anônimo estando autenticada.
  const com = await pedir({ caminho: '/api/auth/eu', bearer: accessAtual });
  assert.equal(com.status, 200);
  assert.equal(com.json.usuario.email, EMAIL);
  assert.equal(com.json.modo, 'sessao');
  // O hash e o sal da senha nunca podem sair pela API.
  assert.ok(!('senha_hash' in com.json.usuario), 'vazou senha_hash');
  assert.ok(!('senha_sal' in com.json.usuario), 'vazou senha_sal');
});

test('HTTP /api/auth/eu — Bearer inválido não identifica ninguém, e não é 500', async () => {
  // Token podre numa rota de auth cai para anônimo em vez de recusar: é o que
  // mantém `refresh` funcionando com access expirado. O que NÃO pode acontecer
  // é ele identificar alguém.
  const r = await pedir({ caminho: '/api/auth/eu', bearer: 'nao.e.um.token' });
  assert.equal(r.status, 200);
  assert.equal(r.json.usuario, null, 'token inválido identificou um usuário');
});

test('HTTP: rota de dados com Bearer inválido é 401 — o afrouxamento é SÓ em /api/auth/*', async () => {
  const r = await pedir({ caminho: '/api/contas', bearer: 'nao.e.um.token' });
  assert.equal(r.status, 401);
  assert.match(r.json.erro, /sess/i);
});

test('HTTP /api/auth/sessoes — lista a sessão aberta (respondia sempre [])', async () => {
  const r = await pedir({ caminho: '/api/auth/sessoes', bearer: accessAtual });
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.json.sessoes));
  assert.ok(r.json.sessoes.length >= 1);
  // Sessão é credencial: o hash do token não pode aparecer na listagem.
  assert.ok(!JSON.stringify(r.json).includes('token_hash'), 'vazou token_hash');
});

test('HTTP /api/auth/login — senha errada é 401 e não conta como sessão', async () => {
  const r = await pedir({ caminho: '/api/auth/login', metodo: 'POST', corpo: { email: EMAIL, senha: 'errada-mas-comprida-1' } });
  assert.equal(r.status, 401);
  assert.equal(r.headers['set-cookie'], undefined, 'login recusado não pode emitir cookie');
});

test('HTTP /api/auth/login — e-mail inexistente também é 401, sem revelar qual dos dois errou', async () => {
  const r = await pedir({ caminho: '/api/auth/login', metodo: 'POST', corpo: { email: 'ninguem@exemplo.invalido', senha: SENHA } });
  assert.equal(r.status, 401);
  assert.match(r.json.erro, /e-mail ou senha/i);
});

test('HTTP /api/auth/login — senha certa é 200 com access e cookie', async () => {
  const r = await pedir({ caminho: '/api/auth/login', metodo: 'POST', corpo: { email: EMAIL, senha: SENHA } });
  assert.equal(r.status, 200, 'login é 200, não o 201 default de POST');
  assert.ok(r.json.access);
  const cookie = refreshDoSetCookie(r);
  refreshAtual = cookie.valor;
  accessAtual = r.json.access;
});

test('HTTP /api/auth/refresh — sem cookie é 401', async () => {
  const r = await pedir({ caminho: '/api/auth/refresh', metodo: 'POST' });
  assert.equal(r.status, 401);
});

test('HTTP /api/auth/refresh — ROTACIONA: o token novo é diferente do usado', async () => {
  const r = await pedir({ caminho: '/api/auth/refresh', metodo: 'POST', cookie: refreshAtual });
  assert.equal(r.status, 200);
  const cookie = refreshDoSetCookie(r);
  assert.notEqual(cookie.valor, refreshAtual, 'refresh sem rotação é refresh eterno');

  const usado = refreshAtual;
  refreshAtual = cookie.valor;
  accessAtual = r.json.access;
  globalThis.__yfRefreshUsado = usado;
});

test('HTTP /api/auth/refresh — REUSO do token antigo mata a família inteira (RFC 6819 §5.2.2.3)', async () => {
  const usado = globalThis.__yfRefreshUsado;
  assert.ok(usado, 'o teste anterior tem de ter guardado o token já usado');

  const reuso = await pedir({ caminho: '/api/auth/refresh', metodo: 'POST', cookie: usado });
  assert.equal(reuso.status, 401);
  assert.match(reuso.json.erro, /segurança/i);

  // O ponto do mecanismo: não basta recusar o token roubado. O token LEGÍTIMO,
  // que ainda não tinha sido usado, também tem de morrer — é assim que o dono
  // percebe o roubo, e é isso que a revogação FORA da transação garante.
  const legitimo = await pedir({ caminho: '/api/auth/refresh', metodo: 'POST', cookie: refreshAtual });
  assert.equal(legitimo.status, 401, 'a família não foi revogada: o refresh legítimo sobreviveu ao reuso');
});

test('HTTP /api/auth/senha — sem login é 401', async () => {
  const r = await pedir({ caminho: '/api/auth/senha', metodo: 'POST', corpo: { atual: SENHA, nova: 'outra-senha-comprida-7' } });
  assert.equal(r.status, 401);
});

test('HTTP /api/auth/logout — apaga o cookie mesmo sem sessão: sair tem de sair', async () => {
  const r = await pedir({ caminho: '/api/auth/logout', metodo: 'POST' });
  assert.equal(r.status, 200);
  const cookie = refreshDoSetCookie(r);
  assert.match(cookie.cru, /Max-Age=0/);
  assert.match(cookie.cru, /HttpOnly/);
  // O apagamento tem de casar com os atributos do cookie que apaga.
  assert.match(cookie.cru, /SameSite=Strict/);
  assert.match(cookie.cru, /Path=\/api\/auth/);
});

test('HTTP /api/auth/senha — troca a senha, derruba as sessões e limpa o cookie', async () => {
  const entrar = await pedir({ caminho: '/api/auth/login', metodo: 'POST', corpo: { email: EMAIL, senha: SENHA } });
  assert.equal(entrar.status, 200);
  const bearer = entrar.json.access;

  const errada = await pedir({ caminho: '/api/auth/senha', metodo: 'POST', bearer, corpo: { atual: 'nao-e-a-atual-123', nova: 'nova-senha-comprida-7' } });
  assert.ok(errada.status >= 400 && errada.status < 500, `esperava erro de cliente, veio ${errada.status}`);

  const NOVA = 'nova-senha-comprida-7';
  const ok = await pedir({ caminho: '/api/auth/senha', metodo: 'POST', bearer, corpo: { atual: SENHA, nova: NOVA } });
  assert.equal(ok.status, 200);
  assert.match(refreshDoSetCookie(ok).cru, /Max-Age=0/);

  // A senha velha deixou de valer, a nova vale.
  const velha = await pedir({ caminho: '/api/auth/login', metodo: 'POST', corpo: { email: EMAIL, senha: SENHA } });
  assert.equal(velha.status, 401);
  const nova = await pedir({ caminho: '/api/auth/login', metodo: 'POST', corpo: { email: EMAIL, senha: NOVA } });
  assert.equal(nova.status, 200);

  globalThis.__yfSenhaAtual = NOVA;
  globalThis.__yfBearer = nova.json.access;
  globalThis.__yfRefresh = refreshDoSetCookie(nova).valor;
});

test('HTTP /api/auth/revogar — sem login 401; com login derruba as sessões', async () => {
  const sem = await pedir({ caminho: '/api/auth/revogar', metodo: 'POST' });
  assert.equal(sem.status, 401);

  const com = await pedir({ caminho: '/api/auth/revogar', metodo: 'POST', bearer: globalThis.__yfBearer });
  assert.equal(com.status, 200);
  assert.ok(com.json.revogadas >= 1);

  // Revogado, o refresh daquela sessão não renova mais.
  const depois = await pedir({ caminho: '/api/auth/refresh', metodo: 'POST', cookie: globalThis.__yfRefresh });
  assert.equal(depois.status, 401);
});

test('HTTP /api/auth/login — o freio de tentativas devolve 429 depois de 5 falhas', async () => {
  const email = globalThis.__yfSenhaAtual ? EMAIL : EMAIL;
  for (let i = 0; i < 5; i += 1) {
    const r = await pedir({ caminho: '/api/auth/login', metodo: 'POST', corpo: { email, senha: `errada-numero-${i}-x` } });
    assert.equal(r.status, 401, `tentativa ${i + 1} devia ser 401`);
  }

  // A sexta bate no bloqueio — e o bloqueio vale mesmo com a senha CERTA,
  // senão ele não freia nada: bastaria acertar na tentativa seguinte.
  const bloqueado = await pedir({ caminho: '/api/auth/login', metodo: 'POST', corpo: { email, senha: globalThis.__yfSenhaAtual } });
  assert.equal(bloqueado.status, 429);
  assert.match(bloqueado.json.erro, /tentativas/i);
});

test('PORTÃO: o afrouxamento de /api/auth/* cobre exatamente estas rotas', async () => {
  /**
   * `ehRotaDeAuth` é um afrouxamento por PREFIXO: toda rota nova sob
   * `/api/auth/` herda, em silêncio, a dispensa de access token. Foi assim que
   * quatro rotas ficaram mortas sem nenhum teste reprovar.
   *
   * Este portão obriga quem acrescentar uma rota ali a DECIDIR: ou ela é sonda
   * pública (responde anônimo sem dado de dono), ou exige dono e recusa com
   * 401. Herdar sem decidir passa a reprovar.
   */
  const { ROTAS } = await import('../src/http/api.mjs');
  const sob = ROTAS
    .map((r) => ({ metodo: r.metodo, caminho: r.padraoOriginal ?? r.caminho }))
    .filter((r) => typeof r.caminho === 'string' && r.caminho.startsWith('/api/auth/'))
    .map((r) => `${r.metodo} ${r.caminho}`)
    .sort();

  assert.deepEqual(sob, [
    'DELETE /api/auth/google',
    'GET /api/auth/estado',
    'GET /api/auth/eu',
    'GET /api/auth/google',
    'GET /api/auth/sessoes',
    'POST /api/auth/google',
    'POST /api/auth/login',
    'POST /api/auth/logout',
    'POST /api/auth/refresh',
    'POST /api/auth/registrar',
    'POST /api/auth/revogar',
    'POST /api/auth/senha',
    'PUT /api/auth/idioma',
  ]);
});

test('PORTÃO: toda rota de auth que precisa de dono RECUSA anônimo com 401', async () => {
  // Senha, sessões abertas e idioma são alterados só pelo dono autenticado.
  for (const [metodo, caminho] of [
    ['POST', '/api/auth/senha'], ['POST', '/api/auth/revogar'], ['PUT', '/api/auth/idioma'],
  ]) {
    const r = await pedir({ caminho, metodo, corpo: { atual: 'x', nova: 'y' } });
    assert.equal(r.status, 401, `${metodo} ${caminho} devia recusar anônimo`);
  }
});

test('HTTP: erro de domínio vira status de cliente, nunca 500', async () => {
  // O `catch` do roteador usa `e.status ?? 500`. Um erro de domínio sem status
  // viraria 500 e o cliente não saberia que o defeito era dele — e o log de
  // erro do servidor encheria de ruído que não é incidente.
  const r = await pedir({ caminho: '/api/auth/registrar', metodo: 'POST', corpo: { email: 'x', senha: 'curta' } });
  assert.ok(r.status >= 400 && r.status < 500, `erro de validação virou ${r.status}`);
  assert.ok(r.json.erro, 'a resposta de erro traz o motivo');
});

test('HTTP: corpo que não é JSON vira 400, não 500', async () => {
  const r = await new Promise((resolve, reject) => {
    const dados = '{isto não é json';
    const req = http.request({
      host: ENDERECO,
      port: porta,
      path: '/api/auth/login',
      method: 'POST',
      headers: {
        Host: HOST,
        Origin: `https://${HOST}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(dados),
      },
    }, (res) => {
      let texto = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { texto += c; });
      res.on('end', () => resolve({ status: res.statusCode, texto }));
    });
    req.on('error', reject);
    req.write(dados);
    req.end();
  });
  assert.equal(r.status, 400);
});


test('HTTP auth/estado usa uma única contagem própria e preserva os booleanos complementares', async () => {
  const db = preparado.db;
  const original = db.um;
  let contagens = 0;
  db.um = async function (sql, params) {
    if (/select count\(\*\)::int as n from usuarios/i.test(sql)) contagens++;
    return original.call(this, sql, params);
  };
  let r;
  try { r = await pedir({ caminho: '/api/auth/estado' }); }
  finally { db.um = original; }
  assert.equal(r.status, 200);
  assert.equal(r.json.precisa_criar_conta, !r.json.exige_login);
  // Uma conferência obrigatória do router e uma leitura da resposta.
  assert.equal(contagens, 2, 'a resposta pública não precisa repetir a contagem');
});
