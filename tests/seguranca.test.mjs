/**
 * Portão 2 — segurança HTTP (secao 3.2).
 *
 * Testes de INTEGRAÇÃO: sobem o servidor de verdade numa porta efêmera e
 * batem nele com http.request. Um mock aqui não provaria nada — o que se está
 * verificando é justamente o comportamento da pilha HTTP real.
 *
 * ⚠️ ESTE ARQUIVO MUDOU DE CREDENCIAL NA FASE O, e a mudança precisa ser lida
 * antes de confiar nele. Ele media o **token de inicialização** (a camada 4 do
 * modo local): um UUID por processo, entregue abrindo o navegador em `#token=`,
 * mandado em `X-Token`. Esse token morreu com o modo local (ADR-0060 §1) —
 * não há navegador para abrir do outro lado.
 *
 * Quem ocupa o lugar dele é o **access token** de `dominio/auth.mjs`, em
 * `Authorization: Bearer`. Os casos continuam medindo a mesma propriedade
 * ("rota de dados exige credencial, e a credencial errada não entra"); o que
 * mudou é QUAL credencial. Um caso que passasse a aceitar `X-Token` de novo
 * seria a ressurreição de uma porta que o produto fechou.
 *
 * Critérios da secao 10 e 11:
 *   - Host forjado -> 403
 *   - sem credencial -> 401
 *   - mutação via GET -> 405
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
import { prepararDeTeste, fecharBanco } from './ajuda.mjs';

const HOST = 'seguranca-teste.invalid';
const SEGREDO_PROV = 's'.repeat(32);
const EMAIL = 'dono@exemplo.invalido';
const SENHA = 'uma-senha-bem-comprida-9';

let servidor;
let ctx;
let porta;
let preparado;
let dirTemp;
let access;

before(async () => {
  dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-seg-'));
  preparado = await prepararDeTeste();
  const criado = criarServidor(preparado, { hosts: [HOST], segredoProvisionamento: SEGREDO_PROV });
  servidor = criado.servidor;
  ctx = criado.ctx;
  porta = await escutar(servidor, 0);
  ctx.porta = porta;

  const r = await pedir({
    caminho: '/api/auth/registrar', metodo: 'POST', origin: `https://${HOST}`,
    corpo: { email: EMAIL, senha: SENHA, nome: 'Dono' }, provisionamento: SEGREDO_PROV,
  });
  assert.equal(r.status, 201, r.corpo);
  access = JSON.parse(r.corpo).access;
});

after(async () => {
  await fecharTudo(servidor, preparado.db);
  fs.rmSync(dirTemp, { recursive: true, force: true });
});

function pedir({ caminho = '/api/estado', metodo = 'GET', host, origin, token, fetchSite, corpo, provisionamento } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { Host: host ?? HOST };
    if (origin) headers.Origin = origin;
    if (token) headers.Authorization = `Bearer ${token}`;
    if (fetchSite) headers['Sec-Fetch-Site'] = fetchSite;
    if (provisionamento) headers['X-Provisionamento'] = provisionamento;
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
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, corpo: texto }));
    });
    req.on('error', reject);
    if (dados) req.write(dados);
    req.end();
  });
}

const comToken = (extra = {}) => pedir({ token: access, ...extra });

// ---------------------------------------------------------------------------

/**
 * ⚠️ O que este caso mede ENCOLHEU na Fase O, e dizer isso importa.
 *
 * Ele afirmava a camada 1 do modo local: o app inteiro escutava só em
 * 127.0.0.1, e isso era garantia de produto. Hospedado, o servidor escuta em
 * todas as interfaces por necessidade (`ENDERECO_HOSPEDADO`), e a garantia
 * passou a ser das outras camadas — Host, credencial, Origin.
 *
 * O que sobra aqui é honesto e menor: `escutar()` sem endereço explícito
 * continua caindo no loopback, que é o default que impede um chamador
 * distraído de abrir o servidor. Quem confere a fonte única do endereço aberto
 * é `tests/local.test.mjs`.
 */
test('BIND: `escutar()` sem endereço explícito continua no loopback', () => {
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

test('SEM CREDENCIAL -> 401', async () => {
  const r = await pedir({ caminho: '/api/estado' });
  assert.equal(r.status, 401);
  assert.match(JSON.parse(r.corpo).erro, /login|sessão/i);
});

test('ACCESS TOKEN ERRADO -> 401', async () => {
  const r = await pedir({ caminho: '/api/estado', token: gerarToken() });
  assert.equal(r.status, 401);
});

test('token de comprimento diferente também é 401 (sem estourar a verificação)', async () => {
  const r = await pedir({ caminho: '/api/estado', token: 'curto' });
  assert.equal(r.status, 401);
});

/**
 * ⛔ O RECÍPROCO DA FASE O: o token de inicialização não pode ressuscitar.
 *
 * Ele era um UUID por processo em `X-Token`, e abria toda rota de dados
 * enquanto não houvesse conta. Se alguém reintroduzir aquela camada, este caso
 * é o que acusa — um `X-Token` qualquer tem de continuar não valendo nada.
 */
test('X-Token não abre nada: a camada 4 morreu com o modo local', async () => {
  const r = await new Promise((resolve, reject) => {
    const req = http.request({
      host: ENDERECO, port: porta, path: '/api/estado', method: 'GET',
      headers: { Host: HOST, 'X-Token': gerarToken() },
    }, (res) => {
      let texto = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { texto += c; });
      res.on('end', () => resolve({ status: res.statusCode, corpo: texto }));
    });
    req.on('error', reject);
    req.end();
  });
  assert.equal(r.status, 401, 'X-Token voltou a abrir rota de dados');
});

test('access token correto -> 200 e estado completo', async () => {
  const r = await comToken({ caminho: '/api/estado' });
  assert.equal(r.status, 200);
  const e = JSON.parse(r.corpo);
  assert.equal(e.rede.endereco, 'todas as interfaces');
  assert.equal(e.rede.somenteLoopback, false);
  assert.equal(e.banco.versao_schema, listarArquivos(DIR_MIGRATIONS).length, 'a versao do schema segue a quantidade de migrations');
  assert.equal(e.integridade.ok, true);
  // A Pluggy saiu do app na Fase 7: o estado não expõe mais nada dela. E na
  // Fase L saiu do schema também — a migration 014 derrubou as tabelas de
  // staging que a 009 tinha criado (ADR-0054).
  assert.equal(e.pluggy, undefined, 'nada da Pluggy no estado — a integração foi removida');
  assert.equal(e.assistente, undefined, 'e o estado geral não fala do assistente; ele tem rota própria');
});

test('o estado NUNCA serializa o segredo de provisionamento (restrição 2.3)', async () => {
  const r = await comToken({ caminho: '/api/estado' });
  assert.ok(!r.corpo.includes(SEGREDO_PROV), 'o segredo não pode aparecer no corpo da resposta');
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
    `${HOST}.evil.com`,
  ]) {
    const r = await pedir({ caminho: '/api/estado', token: access, host });
    assert.equal(r.status, 403, `Host "${host}" deveria dar 403`);
    assert.match(JSON.parse(r.corpo).erro, /Host/);
  }
});

test('HOST AUSENTE -> 403 (requisição HTTP/1.0 crua)', async () => {
  // http.request sempre preenche o Host sozinho, então este caso só é
  // alcançável escrevendo a requisição byte a byte no socket.
  const bruto = await new Promise((resolve, reject) => {
    const s = net.connect(porta, ENDERECO, () => {
      s.write(`GET /api/estado HTTP/1.0\r\nAuthorization: Bearer ${access}\r\n\r\n`);
    });
    let dados = '';
    s.setEncoding('utf8');
    s.on('data', (c) => { dados += c; });
    s.on('end', () => resolve(dados));
    s.on('error', reject);
  });
  assert.match(bruto.split('\r\n')[0], /^HTTP\/1\.\d 403 /, `esperava 403, veio: ${bruto.split('\r\n')[0]}`);
});

/**
 * O loopback continua aceito, e é necessidade, não descuido: o healthcheck da
 * subida e o do orquestrador batem no container por 127.0.0.1. Ver
 * `hostsPermitidosHospedado`. O domínio configurado passa com e sem `:443`.
 */
test('Host permitido: o domínio da allowlist, e o loopback do healthcheck', async () => {
  for (const host of [HOST, `${HOST}:443`, `127.0.0.1:${porta}`, `localhost:${porta}`, `LOCALHOST:${porta}`]) {
    const r = await pedir({ caminho: '/api/estado', token: access, host });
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
  for (const origin of [
    'http://evil.com',
    `http://evil.com:${porta}`,
    // ⛔ O MESMO domínio da allowlist, em texto claro: continua 403.
    // `origensHospedadas` só monta origem HTTPS, e aceitar `http://` deixaria
    // passar um proxy mal configurado ou um `Origin` forjado fora do navegador.
    `http://${HOST}`,
    `https://${HOST}.evil.com`,
    `https://evil.com`,
  ]) {
    const r = await comToken({ caminho: '/api/backup', metodo: 'POST', origin });
    assert.equal(r.status, 403, `Origin "${origin}" deveria dar 403`);
  }
});

test('Sec-Fetch-Site cross-site -> 403 mesmo com credencial e Origin certos', async () => {
  const r = await comToken({
    caminho: '/api/backup',
    metodo: 'POST',
    origin: `https://${HOST}`,
    fetchSite: 'cross-site',
  });
  assert.equal(r.status, 403);
  assert.match(JSON.parse(r.corpo).erro, /Sec-Fetch-Site/);
});

test('mutação legítima passa: access token + Origin + POST', async () => {
  /**
   * ⛔ A rota era `POST /api/backup`, e ela responde **501** de propósito desde
   * o Postgres: o backup virou operação de operador (`pg_dump --schema`),
   * porque uma função sem disco não tem onde escrever arquivo.
   *
   * ⚠️ O caso nunca mediu backup — ele mede a CADEIA de mutação: access token,
   * mais `Origin`, mais método. Trocar a rota preserva o que ele existia para
   * medir; deixá-lo vermelho o transformaria em ruído, e apagá-lo devolveria a
   * cadeia inteira ao escuro.
   *
   * `POST /api/exportar` é a substituta certa: é mutação por método, exige
   * assinatura em dia, e devolve os dados NO CORPO, sem tocar disco.
   */
  const r = await comToken({
    caminho: '/api/exportar',
    metodo: 'POST',
    origin: `https://${HOST}`,
    fetchSite: 'same-origin',
  });
  assert.equal(r.status, 201);
  const corpo = JSON.parse(r.corpo);
  assert.equal(corpo.formato, 'financas-export-v1');
  assert.ok(corpo.tabelas && typeof corpo.tabelas === 'object', 'a exportação veio sem tabelas');
});

test('mutação sem credencial -> 401, mesmo com Origin correto', async () => {
  const r = await pedir({
    caminho: '/api/backup',
    metodo: 'POST',
    origin: `https://${HOST}`,
  });
  assert.equal(r.status, 401);
});

test('POST em rota estática -> 405', async () => {
  const r = await pedir({ caminho: '/', metodo: 'POST', origin: `https://${HOST}`, token: access });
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
