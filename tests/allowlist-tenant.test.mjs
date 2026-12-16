/**
 * Portão B.5 — o recíproco da allowlist, agora COM assinante.
 *
 * `allowlist.test.mjs` prova que toda rota fora da allowlist exige credencial —
 * medido com ZERO usuários cadastrados, o estado em que o token de
 * inicialização guarda tudo. Este arquivo mede o estado que importa para um
 * produto pago: **um assinante cadastrado, servido por um processo que também
 * serve outros**, e a pergunta deixa de ser "tem credencial?" e passa a ser
 * "tem credencial DESTE assinante?".
 *
 * ⛔ É o único arquivo que exercita, sobre HTTP real, o verificador amarrado ao
 * contexto em `rotas.mjs`. Os casos de `sessao-tenant.test.mjs` chamam
 * `verificarAccess` direto, e a função sempre esteve certa — o que faltava era
 * alguém PASSAR o tenant. É exatamente a forma de defeito da §A.2 da Fase A
 * (quatro rotas de autenticação corretas e inertes, sob teste de domínio verde)
 * e a razão de este teste bater no servidor em vez de na função.
 *
 * A lista de rotas é DERIVADA de `ROTAS`, nunca escrita à mão: uma lista à mão
 * envelhece na primeira rota nova e passa a ratificar o furo em vez de pegá-lo.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepararBanco, criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { SEM_TOKEN } from '../src/http/rotas.mjs';
import { ROTAS } from '../src/http/api.mjs';
import { METODOS_DE_MUTACAO } from '../src/http/seguranca.mjs';
import { caminhosDoTenant, raizDosTenants, novoIdDeTenant } from '../src/core/tenant.mjs';
import * as auth from '../src/dominio/auth.mjs';
import { prepararDeTeste, fecharBanco } from './ajuda.mjs';

const SENHA = 'senha-bem-longa-1';

let servidor;
let ctx;
let porta;
let preparado;
let dirTemp;

/** O assinante servido por este processo, e um VIZINHO que ele não serve. */
let tenantDaCasa;
let tenantVizinho;
let tokenDaCasa;
let tokenDoVizinho;

before(async () => {
  dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-allow-tn-'));
  const raiz = raizDosTenants(dirTemp);

  tenantDaCasa = novoIdDeTenant();
  tenantVizinho = novoIdDeTenant();
  const c = caminhosDoTenant(tenantDaCasa, raiz);

  preparado = await prepararDeTeste();

  await auth.registrar_(preparado.db, { email: 'alice@exemplo.com', senha: SENHA });
  const dono = await auth.porEmail(preparado.db, 'alice@exemplo.com');

  tokenDaCasa = (await auth.abrirSessao(preparado.db, dono, { tenant: tenantDaCasa })).access.token;
  // O token do vizinho é assinado pelo MESMO processo — é essa a armadilha.
  // Mesmo `SEGREDO`, mesmo `sub: 1`, e antes da correção da B.1b ele abriria
  // esta casa inteira.
  tokenDoVizinho = auth.emitirAccess(dono, { tenant: tenantVizinho }).token;

  const criado = criarServidor(preparado, { tenant: tenantDaCasa });
  servidor = criado.servidor;
  ctx = criado.ctx;
  porta = await escutar(servidor, 0);
  ctx.porta = porta;
});

after(async () => {
  await fecharTudo(servidor, preparado.db);
  fs.rmSync(dirTemp, { recursive: true, force: true });
});

function pedir({ caminho, metodo = 'GET', token }) {
  return new Promise((resolve, reject) => {
    const headers = { Host: `127.0.0.1:${porta}` };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (METODOS_DE_MUTACAO.has(metodo)) headers.Origin = `http://127.0.0.1:${porta}`;
    const req = http.request({ host: ENDERECO, port: porta, path: caminho, method: metodo, headers }, (res) => {
      let corpo = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { corpo += c; });
      res.on('end', () => resolve({ status: res.statusCode, corpo }));
    });
    req.on('error', reject);
    req.end();
  });
}

const caminhoConcreto = (rota) => String(rota.padraoOriginal ?? rota.caminho).replace(/:[a-z_]+/g, '1');

/**
 * As rotas de dados: fora da allowlist E fora de `/api/auth/*`. Derivado de
 * `ROTAS`, nunca escrito à mão.
 *
 * ⚠️ As de `/api/auth/*` são separadas por uma razão MEDIDA, não por
 * conveniência. Elas identificam de forma OPCIONAL (é o contrato do §A.2: o
 * caso normal do `refresh` é o access ter expirado), então respondem 200 a
 * quem chega sem sessão válida. A primeira versão deste arquivo as varreu junto
 * exigindo `>= 400` e acusou duas — e as duas estavam CERTAS:
 *
 *     /api/auth/eu       VIZINHO -> {"usuario": null, …}
 *     /api/auth/sessoes  VIZINHO -> {"sessoes": []}
 *
 * O critério certo para elas não é o código de status: é **não revelar o dono
 * da casa**. Medido antes de mudar o teste, e não deduzido — trocar o critério
 * sem olhar a resposta teria sido amansar o portão.
 */
const rotasDeDados = () => ROTAS
  .map((r) => ({ metodo: r.metodo, caminho: caminhoConcreto(r) }))
  .filter((r) => !SEM_TOKEN.has(r.caminho) && !r.caminho.startsWith('/api/auth/'));

const rotasDeAuth = () => ROTAS
  .map((r) => ({ metodo: r.metodo, caminho: caminhoConcreto(r) }))
  .filter((r) => !SEM_TOKEN.has(r.caminho) && r.caminho.startsWith('/api/auth/') && r.metodo === 'GET');

// ---------------------------------------------------------------------------

test('sanidade: o servidor SERVE o assinante da casa, e há rotas a medir', async () => {
  assert.ok(rotasDeDados().length > 20, 'a amostra tem de conter as rotas de dados de verdade');
  assert.equal(ctx.tenant, tenantDaCasa);

  const r = await pedir({ caminho: '/api/contas', token: tokenDaCasa });
  assert.equal(r.status, 200, `o dono da casa tem de entrar: ${r.corpo}`);
});

/** ⛔ O caso que vale: o token do vizinho não abre NENHUMA rota de dados. */
test('o token de OUTRO assinante é recusado em TODA rota de dados', async () => {
  const passaram = [];
  for (const r of rotasDeDados()) {
    const resp = await pedir({ caminho: r.caminho, metodo: r.metodo, token: tokenDoVizinho });
    // 401 é o esperado. 404/405 também servem — a rota não existe naquele
    // método concreto —, mas qualquer 2xx significa que o vizinho entrou.
    if (resp.status < 400) passaram.push(`${r.metodo} ${r.caminho} -> ${resp.status}`);
  }
  assert.deepEqual(passaram, [], 'o token de outro assinante abriu rota de dados');
});

test('o token de outro assinante é 401, e não 500 nem 403 — é falta de sessão', async () => {
  for (const caminho of ['/api/contas', '/api/transacoes', '/api/estado', '/api/categorias']) {
    const r = await pedir({ caminho, token: tokenDoVizinho });
    assert.equal(r.status, 401, `${caminho} devolveu ${r.status} para token de outro assinante`);
  }
});

/**
 * Um token SEM vínculo — a forma exata dos que existiam antes da B.1b — também
 * é recusado. Sem este caso, bastaria emitir um token velho para valer em todo
 * assinante, e o teste acima continuaria verde.
 */
test('token SEM vínculo de assinante é recusado onde há assinante', async () => {
  const dono = await auth.porEmail(preparado.db, 'alice@exemplo.com');
  const semVinculo = auth.emitirAccess(dono).token;

  for (const caminho of ['/api/contas', '/api/transacoes']) {
    const r = await pedir({ caminho, token: semVinculo });
    assert.equal(r.status, 401, `${caminho} aceitou token sem vínculo de assinante`);
  }
});

/**
 * ⛔ As rotas de `/api/auth/*` identificam de forma opcional, então o critério
 * delas é outro: podem responder 200, mas NÃO podem revelar o dono da casa.
 *
 * É aqui que o vazamento apareceria de verdade. `/api/auth/eu` devolvendo
 * `alice@exemplo.com` para o token do vizinho é a resposta com melhor cara de
 * legítima que este produto poderia dar errado — status 200, JSON bem formado,
 * um usuário de verdade. Só que o usuário é de outra pessoa.
 */
test('as rotas de autenticação não REVELAM o dono da casa a outro assinante', async () => {
  const alvos = rotasDeAuth();
  assert.ok(alvos.length >= 2, 'a amostra tem de conter /api/auth/eu e /api/auth/sessoes');

  for (const r of alvos) {
    const daCasa = await pedir({ caminho: r.caminho, metodo: r.metodo, token: tokenDaCasa });
    const doVizinho = await pedir({ caminho: r.caminho, metodo: r.metodo, token: tokenDoVizinho });

    if (r.caminho === '/api/auth/google') {
      // Este laboratório usa subdomínios de assinante. Google exige domínio canônico.
      assert.equal(daCasa.status, 404);
      assert.equal(doVizinho.status, 404);
      assert.equal(doVizinho.corpo, daCasa.corpo);
    } else {
      assert.notEqual(
        doVizinho.corpo, daCasa.corpo,
        `${r.caminho} respondeu ao vizinho exatamente o que responde ao dono`,
      );
    }
    assert.ok(
      !/alice@exemplo\.com/.test(doVizinho.corpo),
      `${r.caminho} revelou o e-mail do dono da casa ao vizinho: ${doVizinho.corpo}`,
    );
  }

  // A metade positiva: o dono da casa CONTINUA sendo reconhecido. Sem ela, um
  // `verificarAccess` que recusasse todo mundo passaria neste arquivo inteiro.
  const eu = await pedir({ caminho: '/api/auth/eu', token: tokenDaCasa });
  assert.equal(eu.status, 200);
  assert.match(eu.corpo, /alice@exemplo\.com/, 'o dono da casa deixou de ser reconhecido');
});

test('a allowlist continua pública, com assinante ou sem ele', async () => {
  const r = await pedir({ caminho: '/api/saude' });
  assert.equal(r.status, 200);
  const e = await pedir({ caminho: '/api/auth/estado' });
  assert.equal(e.status, 200);
});
