/**
 * Portão da allowlist de autenticação (§A.1).
 *
 * `rotas.mjs` nega por default e libera por allowlist — o desenho certo. Mas os
 * dois conjuntos eram privados e nenhum teste afirmava quem estava dentro:
 *
 *   grep -rn "SEM_TOKEN\|PROVISIONAMENTO" tests/ src/ | grep -v rotas.mjs   → vazio
 *
 * Ou seja, acrescentar uma linha a `SEM_TOKEN` tornava uma rota de dados
 * PÚBLICA com os 434 testes verdes. Barreira sem portão.
 *
 * Este arquivo fecha os dois ângulos:
 *
 *   1. PERTINÊNCIA EXATA — quem está na lista é exatamente quem deve estar.
 *      Acrescentar ou remover reprova, e a reprovação é decisão de segurança
 *      que exige ADR.
 *   2. RECÍPROCO — toda rota de `ROTAS` FORA da allowlist recusa quem não
 *      apresenta credencial. A lista do recíproco é DERIVADA de `ROTAS`, nunca
 *      escrita à mão: uma lista à mão envelhece na primeira rota nova e passa a
 *      ratificar o furo em vez de pegá-lo.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepararBanco, criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { SEM_TOKEN, PROVISIONAMENTO, ehRotaDeAdmin } from '../src/http/rotas.mjs';
import { ROTAS } from '../src/http/api.mjs';
import { METODOS_DE_MUTACAO } from '../src/http/seguranca.mjs';
import { prepararDeTeste, fecharBanco } from './ajuda.mjs';

const HOST = 'allowlist-teste.invalid';

let servidor;
let ctx;
let porta;
let preparado;
let dirTemp;

before(async () => {
  dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-allow-'));
  preparado = await prepararDeTeste();
  const criado = criarServidor(preparado, { hosts: [HOST] });
  servidor = criado.servidor;
  ctx = criado.ctx;
  porta = await escutar(servidor, 0);
  ctx.porta = porta;
});

after(async () => {
  await fecharTudo(servidor, preparado.db);
  fs.rmSync(dirTemp, { recursive: true, force: true });
});

function pedir({ caminho, metodo = 'GET', origin }) {
  return new Promise((resolve, reject) => {
    const headers = { Host: HOST };
    if (origin) headers.Origin = origin;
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

/** O caminho declarado, com `:param` trocado por um valor concreto. */
function caminhoConcreto(rota) {
  const declarado = rota.padraoOriginal ?? rota.caminho;
  assert.equal(typeof declarado, 'string', 'toda rota tem de expor seu caminho declarado');
  return declarado.replace(/:[a-z_]+/g, '1');
}

// ---------------------------------------------------------------------------
// 1. Pertinência exata
// ---------------------------------------------------------------------------

/**
 * A política pretendida, declarada AQUI e não lida de `SEM_TOKEN`.
 *
 * ⚠️ Esta constante é o que ancora o recíproco, e a distinção é load-bearing.
 * A primeira versão deste arquivo derivava as rotas a auditar de `SEM_TOKEN`
 * importado; a sabotagem obrigatória mostrou que, assim, acrescentar uma rota à
 * allowlist a REMOVIA da amostra auditada — o teste recíproco seguia verde
 * porque tinha deixado de olhar justamente para a rota que acabara de ficar
 * pública. Um portão cujo denominador vem daquilo que ele audita é cego à
 * mudança que existe para pegar.
 */
const PUBLICAS_PRETENDIDAS = [
  '/api/auth/estado',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/refresh',
  '/api/auth/registrar',
  '/api/instagram/webhook',
  '/api/saude',
  /**
   * ⛔ A SÉTIMA, e a única que não é de autenticação: o webhook do Stripe
   * (ADR-0042, Fase C §5.3).
   *
   * Ela chegou aqui DEPOIS de este arquivo reprovar, e a ordem é o ponto. A
   * lista não foi atualizada para fazer o teste passar: o teste reprovou, a
   * reprovação foi lida como decisão de segurança, o ADR-0042 foi escrito, e só
   * então esta linha entrou — no mesmo commit.
   *
   * O que a torna aceitável é o que a protege no lugar da credencial: um
   * HMAC-SHA256 do corpo cru com o segredo do endpoint, janela de replay de
   * 300 s dos dois lados, e comparação em tempo constante. Não é "aberta": é
   * autenticada por outro meio, que é o único que o Stripe sabe usar.
   *
   * ⚠️ Ela é a única rota do app com QUATRO exceções ao mesmo tempo (sem
   * `Origin`, sem tenant, sem assinatura, sem credencial). Quem audita a
   * pertinência desta lista tem de olhar também `PLATAFORMA` e `SEM_ORIGEM` em
   * `rotas.mjs` — e `tests/webhook.test.mjs` prova que nenhuma outra rota
   * herdou nenhuma das quatro.
   */
  '/api/stripe/webhook',
  /**
   * ⛔ A OITAVA: o webhook do Telegram (S.3 da Fase S).
   *
   * Ela chegou aqui pelo mesmo caminho da sétima, e a ordem foi a mesma: este
   * arquivo REPROVOU com `+ '/api/telegram/webhook'` no diff, a reprovação foi
   * lida como decisão de segurança, e só então a linha entrou.
   *
   * O que a protege no lugar da credencial é o `secret_token` do Telegram, no
   * header `X-Telegram-Bot-Api-Secret-Token`, comparado em TEMPO CONSTANTE com
   * `tokensIguais`. Mínimo de 32 caracteres, conferido em `configHospedado`
   * junto do segredo de provisionamento e pela mesma razão: ele não tem freio
   * de tentativas próprio.
   *
   * ⚠️ As diferenças em relação à do Stripe, e nenhuma é acidental:
   *
   *   · ela NÃO entra em `PLATAFORMA`. O webhook do Stripe não pertence a
   *     assinante nenhum e escreve no registro; este escreve na caixa de
   *     entrada do DONO, isto é, no banco de um assinante;
   *   · ela existe SÓ no modo de um assinante por processo. Um bot tem um token
   *     e um `TELEGRAM_CHAT_ID`, e não carrega de quem é a mensagem — a rota
   *     responde 404 quando há resolvedor;
   *   · ela some quando `TELEGRAM_WEBHOOK_SECRET` não é declarada, e some como
   *     **404** e não 401: uma rota pública que responde 401 confirma que
   *     existe algo atrás dela.
   */
  '/api/telegram/webhook',
  '/api/whatsapp/webhook',
];

test('ALLOWLIST: `SEM_TOKEN` tem exatamente estes 10 caminhos', () => {
  // ⚠️ Mudar esta lista TORNA UMA ROTA PÚBLICA. Não a atualize para fazer o
  // teste passar: se a mudança é intencional, ela é decisão de segurança e
  // exige ADR — e é aqui que o ADR fica registrado.
  assert.deepEqual([...SEM_TOKEN].sort(), PUBLICAS_PRETENDIDAS);
});

test('ALLOWLIST: `PROVISIONAMENTO` tem exatamente estes 3 caminhos', () => {
  assert.deepEqual([...PROVISIONAMENTO].sort(), [
    '/api/auth/estado',
    '/api/auth/registrar',
    '/api/saude',
  ]);
});

test('ALLOWLIST: provisionamento é subconjunto ESTRITO de sem-token', () => {
  // Um caminho atendido sem dono cadastrado que exigisse token seria
  // inalcançável para sempre — o servidor hospedado nunca sairia do provisionamento.
  for (const caminho of PROVISIONAMENTO) {
    assert.ok(SEM_TOKEN.has(caminho), `${caminho} está em PROVISIONAMENTO e fora de SEM_TOKEN`);
  }
  assert.ok(PROVISIONAMENTO.size < SEM_TOKEN.size, 'PROVISIONAMENTO deve ser estritamente menor');
});

test('ALLOWLIST: todo caminho liberado EXISTE como rota declarada', () => {
  // Um caminho na allowlist que não é rota é lixo que só cresce — e esconde a
  // pergunta "por que isto está aberto?" atrás de um 404.
  const declarados = new Set(ROTAS.map((r) => r.padraoOriginal ?? r.caminho).filter((c) => typeof c === 'string'));
  for (const caminho of SEM_TOKEN) {
    assert.ok(declarados.has(caminho), `${caminho} está liberado e não é rota declarada`);
  }
});

// ---------------------------------------------------------------------------
// 2. Recíproco — derivado de ROTAS, nunca escrito à mão
// ---------------------------------------------------------------------------

test('RECÍPROCO: toda rota fora da allowlist recusa quem não tem credencial', async () => {
  const origem = `https://${HOST}`;
  // Derivado da política PRETENDIDA, não de `SEM_TOKEN` — ver o comentário de
  // `PUBLICAS_PRETENDIDAS`. É isto que faz a sabotagem reprovar aqui também.
  const publicas = new Set(PUBLICAS_PRETENDIDAS);
  const fora = ROTAS.filter((r) => !publicas.has(r.padraoOriginal ?? r.caminho));

  // Guarda de denominador: um portão que mede amostra encolhida imprime número
  // plausível e passa. Aqui o número é exato e derivado das duas pontas.
  const declaradas = ROTAS.filter((r) => publicas.has(r.padraoOriginal ?? r.caminho));
  assert.deepEqual([...new Set(declaradas.map((r) => r.padraoOriginal ?? r.caminho))].sort(), PUBLICAS_PRETENDIDAS);
  assert.equal(declaradas.length, PUBLICAS_PRETENDIDAS.length + 2, 'os webhooks da Meta têm GET e POST');
  assert.equal(fora.length + declaradas.length, ROTAS.length);
  assert.ok(fora.length >= 70, `esperava dezenas de rotas protegidas, achei ${fora.length}`);

  const vazaram = [];
  for (const rota of fora) {
    const metodo = rota.metodo;
    const caminho = caminhoConcreto(rota);
    const resposta = await pedir({
      caminho,
      metodo,
      // Mutação sem `Origin` para 403 na camada 5, ANTES da checagem de token.
      // Sem isto o teste mediria a camada errada e passaria por engano.
      origin: METODOS_DE_MUTACAO.has(metodo) ? origem : undefined,
    });
    /**
     * ⚠️ 404 é recusa LEGÍTIMA, e só para `/api/admin/`. Este servidor não tem
     * registro de assinantes, e `rotas.mjs` responde 404 em vez de 401 de
     * propósito: 401 confirmaria que o painel existe a quem só tem a URL.
     *
     * Até a Fase O elas davam 401, e não por decisão — o token de inicialização
     * as barrava antes de a checagem de registro ser alcançada. Sem ele, a
     * requisição chega à checagem, que é a recusa mais estreita das duas.
     */
    const esperado = ehRotaDeAdmin(caminho) ? [401, 404] : [401];
    if (!esperado.includes(resposta.status)) vazaram.push(`${metodo} ${caminho} -> ${resposta.status}`);
  }

  assert.deepEqual(vazaram, [], `rotas que responderam sem exigir credencial:\n${vazaram.join('\n')}`);
});

test('RECÍPROCO: as rotas da allowlist realmente respondem sem credencial', async () => {
  // O outro lado do portão: se a allowlist não liberasse de verdade, o app
  // ficaria sem caminho para autenticar — e o teste acima passaria igual.
  const resposta = await pedir({ caminho: '/api/saude' });
  assert.equal(resposta.status, 200);
  assert.equal(JSON.parse(resposta.corpo).ok, true);

  const estado = await pedir({ caminho: '/api/auth/estado' });
  assert.equal(estado.status, 200);
});
