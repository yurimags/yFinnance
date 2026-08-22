/**
 * Portão do STATUS de um erro na resolução de tenant (Fase G, §5.2 — ADR-0049 §2).
 *
 * ## A metade que a Fase F não tocou
 *
 * A Fase F fechou o CORPO daquele sítio e escreveu, no `PROMPT-SAAS-FASE-G.md
 * §4.2` item 2, o que ficou: *"O sítio de resolução de tenant responde
 * `e.status ?? 404`, então um erro de `fs` ali devolve 404 com corpo genérico.
 * O corpo parou de vazar; a incoerência do status não foi tocada, e nenhum caso
 * a mede."*
 *
 * Este arquivo é o caso que a mede.
 *
 * O sítio é atravessado por TODA requisição do modo hospedado. Um 404 que
 * significa "o volume não montou" é pior que um erro: 404 é ruído normal num
 * serviço com subdomínio por cliente, então a falha de infraestrutura não some
 * do painel por acidente — ela some por classificação.
 *
 * ## O discriminante é o do ADR-0048 §1, reusado
 *
 * `ERROS_DO_CLIENTE` já responde "de quem é a culpa deste erro", tem portão de
 * pertinência exata, e é a decisão mais cara do arquivo. `statusDoErro` a aplica
 * à outra metade da resposta. Um segundo critério seria a armadilha 24 sobre
 * aquela decisão.
 *
 * ## ⚠️ O que este arquivo NÃO pega (armadilha 25)
 *
 *   - **o CORPO da resposta.** Isso é de `tests/vazamento-erro.test.mjs`, que
 *     tem dono. Reafirmar aqui seria a armadilha 33 — e note que os dois
 *     portões chegam a olhar a mesma resposta HTTP, o que torna a tentação
 *     maior, não menor. Aqui só o `status` e o NÍVEL do log;
 *   - **o `catch` do fim de `rotas.mjs`**, que já defaultava para 500 e não foi
 *     mudado. A incoerência era só do sítio de tenant;
 *   - **qual erro de `fs` de verdade aparece em produção.** A fixture injeta a
 *     falha por `preparar`, que é a fronteira real por onde o disco entra na
 *     resolução — mas ela injeta um erro ESCOLHIDO. Que `prepararBanco` de fato
 *     lance essa classe num volume desmontado é afirmação de `core/db.mjs`,
 *     não daqui;
 *   - **o status de erro dentro de um manipulador.** Outro sítio, outro catch.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepararBanco, criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { HOSPEDADO, SEGREDO_MINIMO } from '../src/core/modo.mjs';
import { statusDoErro, ERROS_DO_CLIENTE, ERROS_DO_OPERADOR, PLATAFORMA, SEM_TOKEN } from '../src/http/rotas.mjs';
import { fechar, ErroDeBanco } from '../src/core/banco.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import {
  registroMigrado, fecharBanco, prepararDeTeste, resolvedorDeTeste, fecharResolvedor,
} from './ajuda.mjs';

const DOMINIO = 'yfinnance.exemplo.com';
const SEGREDO_PROV = 'z'.repeat(SEGREDO_MINIMO);

// ---------------------------------------------------------------------------
// 1. O discriminante, isolado
// ---------------------------------------------------------------------------

test('STATUS: erro do CLIENTE honra o status dele, ou cai no padrão de quem chamou', () => {
  const semStatus = Object.assign(new Error('x'), { name: 'ErroDeTenant' });
  assert.equal(statusDoErro(semStatus, 404), 404, 'o padrão do sítio de tenant é 404');
  assert.equal(statusDoErro(semStatus, 400), 400, 'o padrão é de quem chama, não fixo');

  const comStatus = Object.assign(new Error('x'), { name: 'ErroDeAssinante', status: 402 });
  assert.equal(statusDoErro(comStatus, 404), 402, 'o status explícito do cliente foi ignorado');

  // Toda classe do conjunto do cliente cai no padrão quando não traz status.
  for (const nome of ERROS_DO_CLIENTE) {
    assert.equal(statusDoErro(Object.assign(new Error('x'), { name: nome }), 404), 404, `${nome} não caiu no padrão`);
  }
});

test('STATUS: erro do OPERADOR e erro DESCONHECIDO valem 500, mesmo com 4xx colado', () => {
  for (const nome of ERROS_DO_OPERADOR) {
    assert.equal(statusDoErro(Object.assign(new Error('x'), { name: nome }), 404), 500, `${nome} saiu como não-500`);
  }

  /**
   * ⛔ O CASO DO DEFEITO: um erro cru de `fs`. `name === 'Error'`, sem `status`
   * — e portanto NÃO é o "`Error` cru deliberado" do ADR-0048 §1, que exige
   * `status` numérico. Antes da Fase G isto virava 404.
   */
  const doDisco = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
  assert.equal(statusDoErro(doDisco, 404), 500);

  // Um erro do operador com 4xx colado por engano NÃO é obedecido: o 4xx é
  // exatamente o defeito que este portão existe para impedir.
  assert.equal(statusDoErro(Object.assign(new Error('x'), { name: 'ErroDeBanco', status: 404 }), 404), 500);

  // Mas um 5xx próprio sobrevive — é a única forma de um erro de servidor dizer
  // algo mais específico que "quebrou".
  assert.equal(statusDoErro(Object.assign(new Error('x'), { name: 'ErroDeBanco', status: 503 }), 404), 503);

  assert.equal(statusDoErro(null, 404), 500, 'erro ausente tem de ser 500, nunca o padrão do cliente');
  assert.equal(statusDoErro(undefined, 404), 500);
});

test('STATUS: `Error` cru COM status continua sendo deliberado (ADR-0048 §1)', () => {
  // ~20 pontos de `api.mjs` usam essa forma para dizer "escrevi esta frase para
  // o titular ler". Ela não pode virar 500 aqui, senão o corpo e o status
  // passariam a discordar: mensagem do cliente com status de servidor.
  assert.equal(statusDoErro(Object.assign(new Error('faça login primeiro'), { status: 401 }), 404), 401);
});

// ---------------------------------------------------------------------------
// 2. O sítio de verdade, pela porta
// ---------------------------------------------------------------------------

let dirTemp;
let registro;
let servidor;
let base;
let porta;
let assinante;
let resolvedor;

/**
 * `preparar` é a fronteira por onde o DISCO entra na resolução de tenant: é ela
 * que abre o banco do assinante e roda as migrations. Injetar a falha aqui, e
 * não sabotando o `fs`, é o que torna o caso repetível em qualquer sistema —
 * e é o mesmo ponto de injeção que `criarResolvedor` já expõe por parâmetro.
 */
let falharAoPreparar = null;

before(async () => {
  dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-status-'));
  registro = await registroMigrado();
  assinante = await assinantes.criar(registro, { email: 'status@exemplo.com' });
  await assinantes.definirEstado(registro, assinante.tenant, 'ativa');

  /**
   * ⛔ O resolvedor é o de TESTE (mesma montagem de `api/proxy.mjs`), com a
   * injeção da falha por cima. A versão anterior montava um resolvedor da era do
   * disco: `dirDados` já não existia, e `prepararBanco` sem `schema` caía no do
   * REGISTRO, aplicando nele as migrations de assinante.
   */
  resolvedor = resolvedorDeTeste({
    dominio: DOMINIO,
    registro,
    antesDePreparar: () => { if (falharAoPreparar) throw falharAoPreparar; },
  });

  // O banco BASE, servido no domínio raiz. Era `:memory:`, que em Postgres
  // não quer dizer nada — e `prepararBanco` sem `schema` cai no do REGISTRO.
  base = await prepararDeTeste();

  const criado = criarServidor(base, {
    modo: HOSPEDADO,
    hosts: [DOMINIO],
    segredoProvisionamento: SEGREDO_PROV,
    registro,
    resolvedor,
    stripe: { webhookSecret: 'whsec_x', chaveSecreta: 'sk_test_x', priceId: 'price_x' },
  });
  servidor = criado.servidor;
  porta = await escutar(servidor, 0);
  criado.ctx.porta = porta;
});

/**
 * ⚠️ NO TOPO, e não dentro do `before`. A primeira versão registrava este `after`
 * de dentro do `before`, e o `node:test` o executou assim que o `before`
 * terminou — antes de qualquer caso. Os quatro casos de porta reprovaram com
 * `ECONNREFUSED`, apontando para a rede em vez de para a fixture. É a armadilha
 * 19: o defeito apontava para algo que a fixture fabricou.
 */
after(async () => {
  resolvedor?.fecharTudo();
  try { fechar(registro); } catch { /* já fechado */ }
  await fecharTudo(servidor, base.db);
  fs.rmSync(dirTemp, { recursive: true, force: true });
});

/**
 * ⛔ A SONDA PRECISA SER UMA ROTA QUE RESOLVE TENANT — e isso agora tem portão.
 *
 * Até o ADR-0058 a sonda era `/api/saude`, e a escolha era acidental: ela
 * servia porque não exigia credencial. Quando `/api/saude` entrou em
 * `PLATAFORMA` (§1 daquele ADR — sem isso o modo hospedado não sobe), ela
 * deixou de passar pela resolução de tenant, e os TRÊS casos abaixo passaram a
 * responder 200 para tudo. Eles reprovaram, e a reprovação foi o portão
 * funcionando: a sonda tinha parado de exercitar o sítio que este arquivo mede.
 *
 * `/api/auth/estado` é a substituta: dispensa credencial (`SEM_TOKEN`) como a
 * anterior, mas NÃO é de plataforma — ela lê o banco do assinante, então
 * atravessa `resolver()` obrigatoriamente.
 */
const SONDA = '/api/auth/estado';

test('FIXTURE: a sonda deste arquivo atravessa a resolução de tenant', () => {
  // ⚠️ Sem este caso, pôr a sonda em `PLATAFORMA` um dia deixaria os quatro
  // casos de porta VERDES sem medir nada — que é exatamente o que aconteceu com
  // `/api/saude`. É a armadilha 4: o sítio certo, e nenhuma requisição o alcança.
  assert.ok(SEM_TOKEN.has(SONDA), `a sonda ${SONDA} precisa dispensar credencial`);
  assert.ok(!PLATAFORMA.has(SONDA), `a sonda ${SONDA} está em PLATAFORMA e NÃO resolve tenant — ela não mede mais nada`);
  assert.ok(PLATAFORMA.has('/api/saude'), 'o motivo desta sonda existir é `/api/saude` ser de plataforma (ADR-0058 §1)');
});

function pedir(host, caminho = SONDA) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: ENDERECO, port: porta, path: caminho, method: 'GET', headers: { Host: host } },
      (res) => {
        let texto = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { texto += c; });
        res.on('end', () => resolve({ status: res.statusCode, corpo: texto }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

test('PORTA: falha de DISCO ao abrir o banco do assinante responde 500, não 404', async () => {
  falharAoPreparar = Object.assign(new Error('EACCES: permission denied, open \'/vol/dados/tenants/x/financas.db\''), { code: 'EACCES' });
  try {
    const r = await pedir(`${assinante.tenant}.${DOMINIO}`);
    assert.equal(r.status, 500, `falha de infraestrutura respondeu ${r.status} — o painel vai lê-la como assinante inexistente`);
  } finally {
    falharAoPreparar = null;
  }
});

test('PORTA: `ErroDeBanco` — a classe que `prepararBanco` lança de verdade — também é 500', async () => {
  falharAoPreparar = new ErroDeBanco('não foi possível abrir o banco em /vol/dados/tenants/x/financas.db: EACCES');
  try {
    const r = await pedir(`${assinante.tenant}.${DOMINIO}`);
    assert.equal(r.status, 500);
  } finally {
    falharAoPreparar = null;
  }
});

test('PORTA: assinante INEXISTENTE continua sendo 404 — o padrão do cliente não mudou', async () => {
  // ⚠️ O recíproco, e a razão de a §5.2 avisar "não troque tudo para 500". Um
  // `Host` que parece de assinante e não é de ninguém é erro do cliente, e
  // devolvê-lo como 500 encheria o painel do ruído oposto.
  const r = await pedir(`t${'0'.repeat(31)}.${DOMINIO}`);
  assert.equal(r.status, 404);
});

test('PORTA: o assinante que EXISTE não foi afetado — a fixture mede o que diz medir', async () => {
  // Armadilha 19: sem isto, os dois casos acima passariam igual se o servidor
  // estivesse respondendo erro para tudo.
  const r = await pedir(`${assinante.tenant}.${DOMINIO}`);
  assert.equal(r.status, 200, `o caminho feliz quebrou: ${r.corpo}`);
});
