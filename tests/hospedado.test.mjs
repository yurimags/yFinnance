/**
 * Modo hospedado — a pilha HTTP de verdade, com as regras públicas.
 *
 * Espelha `seguranca.test.mjs`, que mede o modo local, e existe separado porque
 * o que os dois medem é oposto ponto a ponto: lá, tráfego fora do loopback é
 * recusado; aqui, é o único que existe.
 *
 * ⛔ O TESTE MAIS IMPORTANTE DESTE ARQUIVO é `sem dono cadastrado`. Ele guarda
 * a janela de exposição descrita no ADR-0040: `identificar()` libera tudo
 * enquanto não há conta, porque em 127.0.0.1 isso é o que deixa abrir o app e
 * usar antes de criar login. Público, essa mesma linha entregaria o financeiro
 * inteiro a quem achasse a URL — e `registrar_` aceita UMA conta só, então
 * quem chegasse primeiro viraria o dono.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepararBanco, criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { HOSPEDADO, SEGREDO_MINIMO } from '../src/core/modo.mjs';
import { avaliar } from '../src/http/seguranca.mjs';

const DOMINIO = 'yfinnance.exemplo.com';
const SEGREDO = 'z'.repeat(SEGREDO_MINIMO);

let servidor;
let ctx;
let porta;
let preparado;
let dirTemp;

before(async () => {
  dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-hosp-'));
  preparado = prepararBanco({
    caminhoBanco: ':memory:',
    dirBackups: path.join(dirTemp, 'backups'),
    dirImportar: path.join(dirTemp, 'importar'),
    dirAnexos: path.join(dirTemp, 'anexos'),
    comBackupAutomatico: false,
    silencioso: true,
  });
  const criado = criarServidor(preparado, {
    modo: HOSPEDADO,
    hosts: [DOMINIO],
    segredoProvisionamento: SEGREDO,
  });
  servidor = criado.servidor;
  ctx = criado.ctx;
  // Escuta no loopback mesmo: o que este arquivo mede é a REGRA do modo
  // hospedado, não em qual interface o socket ficou. Abrir 0.0.0.0 numa suíte
  // de testes exporia a máquina de quem roda.
  porta = await escutar(servidor, 0);
  ctx.porta = porta;
});

after(async () => {
  await fecharTudo(servidor, preparado.db);
  fs.rmSync(dirTemp, { recursive: true, force: true });
});

function pedir({ caminho = '/api/estado', metodo = 'GET', host, origin, provisionamento, corpo, access } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { Host: host ?? DOMINIO };
    if (origin !== undefined) headers.Origin = origin;
    if (provisionamento !== undefined) headers['X-Provisionamento'] = provisionamento;
    if (access !== undefined) headers.Authorization = `Bearer ${access}`;
    let dados;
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

// ===========================================================================
// A janela de exposição
// ===========================================================================

test('sem dono cadastrado, NENHUMA rota de dados responde', async () => {
  assert.equal(preparado.db.prepare('SELECT count(*) AS n FROM usuarios').get().n, 0, 'pré-condição do teste');

  for (const caminho of ['/api/estado', '/api/contas', '/api/categorias', '/api/transacoes', '/api/integridade']) {
    const r = await pedir({ caminho });
    assert.equal(r.status, 401, `${caminho} respondeu ${r.status} num servidor sem dono — é a janela de exposição`);
    assert.match(r.corpo, /ainda não tem dono cadastrado/);
  }
});

test('sem dono cadastrado, os três caminhos de provisionamento respondem', async () => {
  const saude = await pedir({ caminho: '/api/saude' });
  assert.equal(saude.status, 200);

  const estado = await pedir({ caminho: '/api/auth/estado' });
  assert.equal(estado.status, 200);
  assert.match(estado.corpo, /precisa_criar_conta/);
});

test('o cadastro do dono EXIGE o segredo de provisionamento', async () => {
  const conta = { email: 'dono@exemplo.com', senha: 'senha-bem-longa-123', nome: 'Dono' };
  const origem = `https://${DOMINIO}`;

  const sem = await pedir({ caminho: '/api/auth/registrar', metodo: 'POST', origin: origem, corpo: conta });
  assert.equal(sem.status, 403, 'sem o segredo, qualquer um registraria a única conta que o app aceita');

  const errado = await pedir({
    caminho: '/api/auth/registrar', metodo: 'POST', origin: origem, corpo: conta,
    provisionamento: 'x'.repeat(SEGREDO_MINIMO),
  });
  assert.equal(errado.status, 403, 'segredo do tamanho certo mas com valor errado tem de ser recusado igual');
});

// ===========================================================================
// As camadas que continuam valendo
// ===========================================================================

test('camada 3 — Host fora da allowlist é recusado, inclusive o de outro domínio', async () => {
  // `yfinnance.exemplo.com.atacante.com` é o caso que uma comparação por
  // sufixo deixaria passar; `exemplo.com` é o que uma comparação por sufixo
  // invertida deixaria passar. Os dois estão aqui de propósito.
  for (const host of ['atacante.com', 'yfinnance.exemplo.com.atacante.com', 'exemplo.com', 'localhost:9999']) {
    const r = await pedir({ caminho: '/api/saude', host });
    assert.equal(r.status, 403, `Host "${host}" tinha de ser recusado`);
  }
});

/**
 * ⚠️ O Host AUSENTE não é testável pelo cliente HTTP do Node.
 *
 * Passar `Host: ''` não produz requisição sem Host: o cliente descarta o valor
 * vazio e preenche com o destino real (`127.0.0.1:porta`), que a allowlist
 * hospedada aceita de propósito para o healthcheck. O teste media 200 e parecia
 * defeito de produção — é artefato do instrumento. A condição existe e é
 * alcançável por cliente cru, então fica medida onde ela mora: em `avaliar`.
 */
test('camada 3 — Host ausente é recusado (medido em avaliar, não pelo cliente HTTP)', () => {
  const req = { headers: {}, method: 'GET', socket: { remoteAddress: '203.0.113.7' } };
  const r = avaliar(req, { porta, token: 'x', exigeToken: false, modo: HOSPEDADO, hosts: [DOMINIO] });
  assert.equal(r?.status, 403);
  assert.match(r.motivo, /\(ausente\)/);
});

test('camada 3 — o domínio configurado passa, com e sem :443', async () => {
  for (const host of [DOMINIO, `${DOMINIO}:443`]) {
    const r = await pedir({ caminho: '/api/saude', host });
    assert.equal(r.status, 200, `Host "${host}" tinha de passar`);
  }
});

test('camada 3 — o loopback passa, porque o healthcheck do orquestrador usa ele', async () => {
  const r = await pedir({ caminho: '/api/saude', host: `127.0.0.1:${porta}` });
  assert.equal(r.status, 200);
});

test('camada 5 — mutação com Origin em texto claro é recusada', async () => {
  const r = await pedir({
    caminho: '/api/auth/registrar', metodo: 'POST',
    origin: `http://${DOMINIO}`,
    provisionamento: SEGREDO,
    corpo: { email: 'a@b.com', senha: 'senha-bem-longa-123' },
  });
  assert.equal(r.status, 403, 'http:// não pode entrar na allowlist de origem do modo hospedado');
});

test('camada 5 — mutação sem Origin continua recusada', async () => {
  const r = await pedir({ caminho: '/api/auth/registrar', metodo: 'POST', provisionamento: SEGREDO, corpo: {} });
  assert.equal(r.status, 403);
});

// ===========================================================================
// O caminho feliz, e o cookie
// ===========================================================================

let access;

test('com o segredo certo, o dono é criado e o cookie de refresh vem Secure', async () => {
  const r = await pedir({
    caminho: '/api/auth/registrar', metodo: 'POST',
    origin: `https://${DOMINIO}`,
    provisionamento: SEGREDO,
    corpo: { email: 'dono@exemplo.com', senha: 'senha-bem-longa-123', nome: 'Dono' },
  });
  assert.equal(r.status, 201, r.corpo);

  const cookie = String(r.headers['set-cookie'] ?? '');
  assert.match(cookie, /yf_refresh=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Secure/, 'sob HTTPS o cookie tem de ser Secure — é a linha que seguranca.mjs previa mudar');

  access = JSON.parse(r.corpo).access;
  assert.ok(access, 'a resposta do registro traz o access token — sem ele o teste seguinte não autentica');
});

/**
 * §5.1 da Fase H: `GET /api/estado` cravava `somenteLoopback: true` mesmo
 * hospedado, onde `enderecoDeEscuta` liga em todas as interfaces (não em
 * loopback). `seguranca.test.mjs` mede o lado LOCAL, onde `true` é verdade;
 * este é o recíproco no lado HOSPEDADO, onde tinha de ser `false` e nunca foi
 * medido — a suíte inteira estava cega para a mentira.
 */
test('rede.somenteLoopback diz a verdade no modo hospedado (§5.1)', async () => {
  const r = await pedir({ caminho: '/api/estado', access });
  assert.equal(r.status, 200, r.corpo);
  const e = JSON.parse(r.corpo);
  assert.equal(e.rede.somenteLoopback, false, 'hospedado liga em todas as interfaces, não só loopback');
  assert.notEqual(e.rede.endereco, '127.0.0.1', 'o campo não pode continuar afirmando loopback fora do modo local');
});

test('criado o dono, a rota de dados passa a exigir login em vez do 401 de provisionamento', async () => {
  const r = await pedir({ caminho: '/api/estado' });
  assert.equal(r.status, 401);
  assert.match(r.corpo, /faça login/, 'a mensagem tem de mudar: sem dono é outro problema que sem sessão');
});

test('e o cadastro fecha para sempre, mesmo com o segredo certo', async () => {
  const r = await pedir({
    caminho: '/api/auth/registrar', metodo: 'POST',
    origin: `https://${DOMINIO}`,
    provisionamento: SEGREDO,
    corpo: { email: 'outro@exemplo.com', senha: 'senha-bem-longa-123' },
  });
  assert.equal(r.status, 409, 'só existe um dono; o segredo libera o primeiro cadastro, não cadastros');
});
