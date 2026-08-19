/**
 * Portão 2 — segurança HTTP (secao 3.2).
 *
 * Testes de INTEGRAÇÃO: sobem o servidor de verdade numa porta efêmera e
 * batem nele com http.request. Um mock aqui não provaria nada — o que se está
 * verificando é justamente o comportamento da pilha HTTP real.
 *
 * Critérios da secao 10 e 11:
 *   - Host forjado -> 403
 *   - sem token -> 401
 *   - mutação via GET -> 405
 *   - bind apenas em 127.0.0.1
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepararBanco, criarServidor, escutar, fecharTudo, ENDERECO, DIR_MIGRATIONS } from '../src/app.mjs';
import { listarArquivos } from '../src/core/migracoes.mjs';
import { CSP, tokensIguais, gerarToken } from '../src/http/seguranca.mjs';

let servidor;
let ctx;
let porta;
let preparado;
let dirTemp;

before(async () => {
  dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-seg-'));
  preparado = prepararBanco({
    caminhoBanco: ':memory:',
    dirBackups: path.join(dirTemp, 'backups'),
    comBackupAutomatico: false,
    silencioso: true,
  });
  const criado = criarServidor(preparado);
  servidor = criado.servidor;
  ctx = criado.ctx;
  porta = await escutar(servidor, 0);
  ctx.porta = porta;
});

after(async () => {
  await fecharTudo(servidor, preparado.db);
  fs.rmSync(dirTemp, { recursive: true, force: true });
});

function pedir({ caminho = '/api/estado', metodo = 'GET', host, origin, token, fetchSite } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { Host: host ?? `127.0.0.1:${porta}` };
    if (origin) headers.Origin = origin;
    if (token) headers['X-Token'] = token;
    if (fetchSite) headers['Sec-Fetch-Site'] = fetchSite;

    const req = http.request({ host: ENDERECO, port: porta, path: caminho, method: metodo, headers }, (res) => {
      let corpo = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { corpo += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, corpo }));
    });
    req.on('error', reject);
    req.end();
  });
}

const comToken = (extra = {}) => pedir({ token: ctx.token, ...extra });

// ---------------------------------------------------------------------------

test('BIND: o servidor escuta exclusivamente em 127.0.0.1', () => {
  const endereco = servidor.address();
  assert.equal(endereco.address, '127.0.0.1');
  assert.notEqual(endereco.address, '0.0.0.0');
  assert.equal(endereco.family, 'IPv4');
});

test('healthcheck responde sem token e não revela nada', async () => {
  const r = await pedir({ caminho: '/api/saude' });
  assert.equal(r.status, 200);
  const corpo = JSON.parse(r.corpo);
  assert.deepEqual(corpo, { ok: true }, 'o healthcheck não pode vazar informação');
});

test('SEM TOKEN -> 401', async () => {
  const r = await pedir({ caminho: '/api/estado' });
  assert.equal(r.status, 401);
  assert.match(JSON.parse(r.corpo).erro, /token/i);
});

test('TOKEN ERRADO -> 401', async () => {
  const r = await pedir({ caminho: '/api/estado', token: gerarToken() });
  assert.equal(r.status, 401);
});

test('token de comprimento diferente também é 401 (sem estourar timingSafeEqual)', async () => {
  const r = await pedir({ caminho: '/api/estado', token: 'curto' });
  assert.equal(r.status, 401);
});

test('token correto -> 200 e estado completo', async () => {
  const r = await comToken({ caminho: '/api/estado' });
  assert.equal(r.status, 200);
  const e = JSON.parse(r.corpo);
  assert.equal(e.rede.endereco, '127.0.0.1');
  assert.equal(e.rede.somenteLoopback, true);
  assert.equal(e.banco.versao_schema, listarArquivos(DIR_MIGRATIONS).length, 'a versao do schema segue a quantidade de migrations');
  assert.equal(e.integridade.ok, true);
  // A Pluggy saiu do app na Fase 7: o estado não expõe mais nada dela. E na
  // Fase L saiu do schema também — a migration 014 derrubou as tabelas de
  // staging que a 009 tinha criado (ADR-0054).
  assert.equal(e.pluggy, undefined, 'nada da Pluggy no estado — a integração foi removida');
  assert.equal(e.assistente, undefined, 'e o estado geral não fala do assistente; ele tem rota própria');
});

test('o estado NUNCA serializa o token para o navegador (restrição 2.3)', async () => {
  const r = await comToken({ caminho: '/api/estado' });
  assert.ok(!r.corpo.includes(ctx.token), 'o token não pode aparecer no corpo da resposta');
});

test('HOST FORJADO -> 403 (anti DNS rebinding)', async () => {
  for (const host of [
    'evil.com',
    `evil.com:${porta}`,
    `192.168.0.10:${porta}`,
    'localhost',
    `localhost:${porta + 1}`,
    `127.0.0.1:${porta + 1}`,
    `127.0.0.1.evil.com:${porta}`,
  ]) {
    const r = await pedir({ caminho: '/api/estado', token: ctx.token, host });
    assert.equal(r.status, 403, `Host "${host}" deveria dar 403`);
    assert.match(JSON.parse(r.corpo).erro, /Host/);
  }
});

test('HOST AUSENTE -> 403 (requisição HTTP/1.0 crua)', async () => {
  // http.request sempre preenche o Host sozinho, então este caso só é
  // alcançável escrevendo a requisição byte a byte no socket.
  const bruto = await new Promise((resolve, reject) => {
    const s = net.connect(porta, ENDERECO, () => {
      s.write(`GET /api/estado HTTP/1.0\r\nX-Token: ${ctx.token}\r\n\r\n`);
    });
    let dados = '';
    s.setEncoding('utf8');
    s.on('data', (c) => { dados += c; });
    s.on('end', () => resolve(dados));
    s.on('error', reject);
  });
  assert.match(bruto.split('\r\n')[0], /^HTTP\/1\.\d 403 /, `esperava 403, veio: ${bruto.split('\r\n')[0]}`);
});

test('Host permitido: 127.0.0.1 e localhost na porta certa', async () => {
  for (const host of [`127.0.0.1:${porta}`, `localhost:${porta}`, `LOCALHOST:${porta}`]) {
    const r = await pedir({ caminho: '/api/estado', token: ctx.token, host });
    assert.equal(r.status, 200, `Host "${host}" deveria passar`);
  }
});

test('MUTAÇÃO VIA GET -> 405', async () => {
  for (const caminho of ['/api/backup', '/api/exportar']) {
    const r = await comToken({ caminho, metodo: 'GET' });
    assert.equal(r.status, 405, `${caminho} por GET deveria dar 405`);
  }
});

test('mutação sem Origin -> 403 (anti CSRF)', async () => {
  const r = await comToken({ caminho: '/api/backup', metodo: 'POST' });
  assert.equal(r.status, 403);
  assert.match(JSON.parse(r.corpo).erro, /Origin/);
});

test('mutação com Origin de outro site -> 403', async () => {
  for (const origin of ['http://evil.com', `http://evil.com:${porta}`, `https://127.0.0.1:${porta}`, `http://127.0.0.1:${porta + 1}`]) {
    const r = await comToken({ caminho: '/api/backup', metodo: 'POST', origin });
    assert.equal(r.status, 403, `Origin "${origin}" deveria dar 403`);
  }
});

test('Sec-Fetch-Site cross-site -> 403 mesmo com token e Origin certos', async () => {
  const r = await comToken({
    caminho: '/api/backup',
    metodo: 'POST',
    origin: `http://127.0.0.1:${porta}`,
    fetchSite: 'cross-site',
  });
  assert.equal(r.status, 403);
  assert.match(JSON.parse(r.corpo).erro, /Sec-Fetch-Site/);
});

test('mutação legítima passa: token + Origin + POST', async () => {
  const r = await comToken({
    caminho: '/api/backup',
    metodo: 'POST',
    origin: `http://127.0.0.1:${porta}`,
    fetchSite: 'same-origin',
  });
  assert.equal(r.status, 201);
  const corpo = JSON.parse(r.corpo);
  assert.match(corpo.criado, /^financas-\d{8}-\d{6}/);
  assert.ok(fs.existsSync(path.join(dirTemp, 'backups', corpo.criado)));
});

test('mutação sem token -> 401, mesmo com Origin correto', async () => {
  const r = await pedir({
    caminho: '/api/backup',
    metodo: 'POST',
    origin: `http://127.0.0.1:${porta}`,
  });
  assert.equal(r.status, 401);
});

test('POST em rota estática -> 405', async () => {
  const r = await pedir({ caminho: '/', metodo: 'POST', origin: `http://127.0.0.1:${porta}`, token: ctx.token });
  assert.equal(r.status, 405);
});

test('CSP e cabeçalhos de segurança no HTML', async () => {
  const r = await pedir({ caminho: '/' });
  assert.equal(r.status, 200);
  assert.match(r.headers['content-type'], /text\/html/);
  assert.equal(r.headers['content-security-policy'], CSP);
  assert.equal(r.headers['x-content-type-options'], 'nosniff');
  assert.equal(r.headers['referrer-policy'], 'no-referrer');
  assert.equal(r.headers['x-frame-options'], 'DENY');
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.ok(!r.headers['access-control-allow-origin'], 'CORS jamais pode ser liberado');
});

test('a CSP não tem unsafe-inline nem host externo', () => {
  assert.ok(!CSP.includes('unsafe-inline'));
  assert.ok(!CSP.includes('unsafe-eval'));
  assert.ok(!/https?:\/\//.test(CSP), 'nenhuma origem externa na CSP');
  assert.ok(CSP.includes("default-src 'self'"));
  assert.ok(CSP.includes("object-src 'none'"));
  assert.ok(CSP.includes("base-uri 'none'"));
});

test('rotas de dados são no-store', async () => {
  const r = await comToken({ caminho: '/api/estado' });
  assert.equal(r.headers['cache-control'], 'no-store');
});

test('caminho desconhecido -> 404, sem vazar caminho do sistema', async () => {
  const r = await pedir({ caminho: '/nao-existe' });
  assert.equal(r.status, 404);
  assert.ok(!r.corpo.includes(os.tmpdir()));
});

test('PATH TRAVERSAL não tem superfície: estáticos vêm de mapa explícito', async () => {
  const tentativas = [
    '/../package.json',
    '/../../.env',
    '/..%2f..%2fpackage.json',
    '/src/core/db.mjs',
    '/dados/financas.db',
    '/.env',
    '/%2e%2e/%2e%2e/package.json',
  ];
  for (const caminho of tentativas) {
    const r = await pedir({ caminho });
    assert.ok(r.status === 404 || r.status === 400, `"${caminho}" deveria dar 404/400, deu ${r.status}`);
    assert.ok(!r.corpo.includes('PLUGGY_CLIENT_SECRET'), 'nunca pode servir o .env');
    assert.ok(!r.corpo.includes('"name": "financas"'), 'nunca pode servir o package.json');
  }
});

test('tokensIguais é resistente a tipo e comprimento', () => {
  const t = gerarToken();
  assert.equal(tokensIguais(t, t), true);
  assert.equal(tokensIguais(t, gerarToken()), false);
  assert.equal(tokensIguais(t, t.slice(0, -1)), false);
  assert.equal(tokensIguais(t, null), false);
  assert.equal(tokensIguais(undefined, t), false);
  assert.equal(tokensIguais('', ''), true);
});

test('integridade responde 200 quando o banco está são', async () => {
  const r = await comToken({ caminho: '/api/integridade' });
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(r.corpo).ok, true);
});
