/**
 * Portão do webhook do Stripe — a pilha HTTP de verdade (Fase C, §5.3).
 *
 * ⛔ ESTE ARQUIVO EXISTE POR CAUSA DE UMA MEDIÇÃO, e ela contradisse o prompt
 * da Fase B. Aquele documento afirmava que DUAS camadas recusariam o webhook:
 * `Sec-Fetch-Site` e `Origin`. Medido em 17/08/2026, com um POST exatamente na
 * forma do Stripe (sem `Origin`, sem `Sec-Fetch-*`):
 *
 *     POST estilo-webhook: 403 {"erro":"mutação sem header Origin"}
 *
 * É UMA. `seguranca.mjs` só rejeita `Sec-Fetch-Site` quando ele está PRESENTE;
 * ausente, passa. Isso não tornou a tarefa menor — tornou a exceção mais
 * estreita, e é a exceção estreita que este arquivo guarda.
 *
 * ## Os dois ângulos, e o segundo é o que importa
 *
 *   1. o webhook FUNCIONA na forma em que o Stripe o manda;
 *   2. **nenhuma outra rota herdou nenhuma das quatro exceções.** Uma exceção
 *      que vaza é pior que exceção nenhuma, porque ela chega com a justificativa
 *      pronta e a próxima pessoa confia.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepararBanco, criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { HOSPEDADO, SEGREDO_MINIMO } from '../src/core/modo.mjs';
import { PLATAFORMA, SEM_ORIGEM, SEM_TOKEN, LIMITE_CORPO_WEBHOOK } from '../src/http/rotas.mjs';
import { ROTAS } from '../src/http/api.mjs';
import { METODOS_DE_MUTACAO } from '../src/http/seguranca.mjs';
import { fechar } from '../src/core/banco.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import { assinar } from '../src/integracoes/stripe.mjs';
import {
  prepararDeTeste, fecharBanco, registroMigrado,
} from './ajuda.mjs';

const DOMINIO = 'yfinnance.exemplo.com';
const SEGREDO_PROV = 'z'.repeat(SEGREDO_MINIMO);
const WEBHOOK_SECRET = 'whsec_teste_que_nunca_e_uma_chave_real';
const CAMINHO = '/api/stripe/webhook';
const SAUDE = '/api/saude';
const TELEGRAM = '/api/telegram/webhook';

let servidor;
let ctx;
let porta;
let preparado;
let registro;
let dirTemp;
const objetosStripe = new Map();

before(async () => {
  dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-wh-'));
  preparado = await prepararDeTeste();
  registro = await registroMigrado();

  const criado = criarServidor(preparado, {
    modo: HOSPEDADO,
    hosts: [DOMINIO],
    segredoProvisionamento: SEGREDO_PROV,
    registro,
    stripe: { webhookSecret: WEBHOOK_SECRET, chaveSecreta: 'sk_test_nunca_real', priceId: 'price_teste', livemode: false },
    buscarStripe: async (url, opcoes) => {
      assert.equal(opcoes.method, 'GET');
      const objeto = objetosStripe.get(new URL(url).pathname);
      assert.ok(objeto, 'objeto sintético conhecido na consulta Stripe');
      return Response.json(objeto);
    },
  });
  servidor = criado.servidor;
  ctx = criado.ctx;
  porta = await escutar(servidor, 0);
  ctx.porta = porta;
});

after(async () => {
  try { await fecharBanco(registro); } catch { /* já fechado */ }
  await fecharTudo(servidor, preparado.db);
  fs.rmSync(dirTemp, { recursive: true, force: true });
});

/**
 * Uma requisição EXATAMENTE na forma do Stripe: POST, sem `Origin`, sem
 * `Sec-Fetch-*`, `Content-Type: application/json`, e a assinatura no header.
 *
 * Os headers que ele NÃO manda são a parte importante desta função. Acrescentar
 * um `Origin` "para o teste passar" mediria a camada errada e faria este
 * arquivo inteiro ratificar um webhook que não funcionaria em produção.
 */
function pedirWebhook({ corpo, assinatura, metodo = 'POST', host = DOMINIO, origin, extras = {} } = {}) {
  return new Promise((resolve, reject) => {
    const bytes = Buffer.isBuffer(corpo) ? corpo : Buffer.from(String(corpo ?? ''), 'utf8');
    const headers = {
      Host: host,
      'Content-Type': 'application/json',
      'Content-Length': bytes.length,
      ...extras,
    };
    if (assinatura !== undefined) headers['Stripe-Signature'] = assinatura;
    if (origin !== undefined) headers.Origin = origin;

    const req = http.request({ host: ENDERECO, port: porta, path: CAMINHO, method: metodo, headers }, (res) => {
      let texto = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { texto += c; });
      res.on('end', () => resolve({ status: res.statusCode, corpo: texto }));
    });
    req.on('error', reject);
    if (metodo !== 'GET' && metodo !== 'HEAD') req.write(bytes);
    req.end();
  });
}

let seq = 0;
function eventoAssinado({ email = 'quem@pagou.com', id, quando = new Date(), tipo = 'checkout.session.completed' } = {}) {
  const evento = {
    id: id ?? `evt_${String(++seq).padStart(10, '0')}webhook`,
    type: tipo,
    livemode: false,
    created: Math.floor(quando.getTime() / 1000),
    data: {
      object: {
        id: `cs_test_webhook${seq}`,
        mode: 'subscription',
        payment_status: 'paid',
        customer: `cus_${seq}`,
        subscription: `sub_${seq}`,
        customer_details: { email },
      },
    },
  };
  const itens = { has_more: false, data: [{ price: { id: 'price_teste' }, quantity: 1 }] };
  objetosStripe.set('/v1/checkout/sessions/' + evento.data.object.id, {
    ...evento.data.object, livemode: false, status: 'complete', line_items: itens,
  });
  objetosStripe.set('/v1/subscriptions/' + evento.data.object.subscription, {
    id: evento.data.object.subscription, customer: evento.data.object.customer,
    livemode: false, status: 'active', items: itens,
  });
  const corpo = Buffer.from(JSON.stringify(evento), 'utf8');
  return { evento, corpo, assinatura: assinar(corpo, WEBHOOK_SECRET) };
}

// ---------------------------------------------------------------------------
// 1. A forma real do Stripe atravessa
// ---------------------------------------------------------------------------

test('WEBHOOK: um POST na forma do Stripe — SEM Origin — é aceito e tem efeito', async () => {
  const { corpo, assinatura } = eventoAssinado({ email: 'primeiro@pagou.com' });
  const r = await pedirWebhook({ corpo, assinatura });

  assert.equal(r.status, 200, `o webhook foi recusado: ${r.corpo}`);
  const a = await assinantes.porEmail(registro, 'primeiro@pagou.com');
  assert.ok(a, 'o assinante não nasceu');
  assert.equal(a.estado, 'ativa');
});

test('WEBHOOK: a resposta NÃO vaza tenant, e-mail nem estado', async () => {
  // Rota pública: o que sai daqui sai para a internet. Quem forjou já sabe o
  // que mandou; quem não forjou não pode aprender nada.
  const { corpo, assinatura } = eventoAssinado({ email: 'discreto@pagou.com' });
  const r = await pedirWebhook({ corpo, assinatura });

  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(r.corpo), { recebido: true });
  for (const vazamento of ['discreto@pagou.com', 'tenant', 'ativa', 'cus_', 'sub_']) {
    assert.ok(!r.corpo.includes(vazamento), `a resposta do webhook vazou "${vazamento}"`);
  }
});

test('WEBHOOK: reentrega do MESMO evento responde 200 e não dobra nada', async () => {
  const { corpo, assinatura } = eventoAssinado({ email: 'repetido@pagou.com' });

  assert.equal((await pedirWebhook({ corpo, assinatura })).status, 200);
  assert.equal((await pedirWebhook({ corpo, assinatura })).status, 200, 'reenvio tem de ser 200, senão o Stripe martela');

  const quantos = (await registro.um('SELECT count(*) n FROM assinantes WHERE email = $1', ['repetido@pagou.com'])).n;
  assert.equal(quantos, 1);
});

// ---------------------------------------------------------------------------
// 2. O que a assinatura barra
// ---------------------------------------------------------------------------

test('WEBHOOK: um byte alterado no corpo dá 400 — e o Stripe DESISTE', async () => {
  // 400 é deliberado: um corpo que não confere nunca vai conferir, e reenviar
  // seria martelar a rota por três dias.
  const { corpo, assinatura } = eventoAssinado({ email: 'adulterado@x.com' });
  const outro = Buffer.from(corpo);
  outro[outro.length - 2] ^= 0x01;

  const r = await pedirWebhook({ corpo: outro, assinatura });
  assert.equal(r.status, 400);
  assert.equal(await assinantes.porEmail(registro, 'adulterado@x.com'), null, 'corpo adulterado teve efeito');
});

test('WEBHOOK: sem `Stripe-Signature` é 400, não 500', async () => {
  const { corpo } = eventoAssinado({ email: 'sem-assinatura@x.com' });
  const r = await pedirWebhook({ corpo, assinatura: undefined });
  assert.equal(r.status, 400);
  assert.equal(await assinantes.porEmail(registro, 'sem-assinatura@x.com'), null);
});

test('WEBHOOK: carimbo de dez minutos atrás é recusado (replay)', async () => {
  const { corpo } = eventoAssinado({ email: 'replay@x.com' });
  const velha = assinar(corpo, WEBHOOK_SECRET, { agora: new Date(Date.now() - 600_000) });

  const r = await pedirWebhook({ corpo, assinatura: velha });
  assert.equal(r.status, 400);
  assert.match(JSON.parse(r.corpo).erro, /tolerância/);
  assert.equal(await assinantes.porEmail(registro, 'replay@x.com'), null);
});

test('WEBHOOK: assinatura de OUTRO segredo não passa', async () => {
  const { corpo } = eventoAssinado({ email: 'segredo-errado@x.com' });
  const r = await pedirWebhook({ corpo, assinatura: assinar(corpo, 'whsec_outro_qualquer') });
  assert.equal(r.status, 400);
  assert.equal(await assinantes.porEmail(registro, 'segredo-errado@x.com'), null);
});

// ---------------------------------------------------------------------------
// 3. ⛔ O RECÍPROCO — a exceção não vazou
// ---------------------------------------------------------------------------

test('EXCEÇÃO: `SEM_ORIGEM` tem exatamente QUATRO caminhos, e `PLATAFORMA` exatamente DOIS', () => {
  // ⚠️ Mudar qualquer um destes dois conjuntos é decisão de segurança e exige
  // ADR. Não atualize a lista para o teste passar — ver `allowlist.test.mjs`.
  //
  // `PLATAFORMA` passou de um para DOIS caminhos no ADR-0058 §1: `/api/saude`
  // entrou porque o modo hospedado multi-assinante NÃO SUBIA sem ela — o
  // healthcheck da própria subida chega pelo domínio raiz e levava 400.
  //
  // ⛔ E o denominador cresceu com a exigência: este caso já não afirma só a
  // PERTINÊNCIA. Ele afirma, para cada membro, POR QUE é seguro ele estar aí —
  // ou o conjunto voltaria a ser uma lista onde qualquer rota cabe desde que
  // alguém edite a linha de cima.
  assert.deepEqual([...PLATAFORMA].sort(), [CAMINHO, SAUDE].sort());
  assert.equal(PLATAFORMA.size, 2, 'o denominador de `PLATAFORMA` é DOIS');

  /**
   * ⛔ `SEM_ORIGEM` PASSOU DE UM PARA DOIS na Fase S, e a segunda entrada é o
   * webhook do Telegram (S.3).
   *
   * A dispensa de `Origin` é pela mesma razão exata: é POST de servidor, não
   * existe navegador, e exigir `Origin` faria toda entrega levar 403. O que
   * autentica no lugar da credencial é o `secret_token`, comparado em tempo
   * constante na própria rota.
   *
   * ⛔ E o ponto do recíproco continua sendo o mesmo: `PLATAFORMA` NÃO cresceu
   * junto. As duas listas medem coisas diferentes, e é fácil confundi-las — o
   * webhook do Telegram escreve na caixa de entrada do DONO, isto é, no banco
   * de um assinante, então ele pergunta sim de quem é o banco. Se alguém um dia
   * o puser em `PLATAFORMA` "por simetria", este caso reprova.
   */
  assert.deepEqual([...SEM_ORIGEM].sort(), [CAMINHO, TELEGRAM, '/api/instagram/webhook', '/api/whatsapp/webhook'].sort());
  assert.equal(SEM_ORIGEM.size, 4, 'o denominador de `SEM_ORIGEM` é QUATRO');
  assert.ok(!PLATAFORMA.has(TELEGRAM), 'o webhook do Telegram NÃO é rota de plataforma: ele escreve no banco de um assinante');
  assert.ok(SEM_TOKEN.has(CAMINHO), 'o webhook não apresenta credencial deste app');
  assert.ok(SEM_TOKEN.has(TELEGRAM), 'o webhook do Telegram não apresenta credencial deste app');
});

/**
 * ⛔ O QUE JUSTIFICA `/api/saude` EM `PLATAFORMA`, medido e não prometido.
 *
 * `PLATAFORMA` significa "esta rota não pergunta de quem é o banco". Para o
 * webhook isso é uma decisão; para `/api/saude` é uma PROPRIEDADE do
 * manipulador — ele é a constante `() => ({ ok: true })`. Se um dia alguém lhe
 * der um corpo que leia `db`, `ctx` ou o registro, a rota passa a poder
 * responder dado do assinante errado (ou do banco base, que não é de ninguém), e
 * este caso reprova ANTES de isso chegar a produção.
 *
 * Medido pela ARIDADE e pela FONTE do manipulador, e não por um comentário: um
 * manipulador que não declara parâmetro nenhum não tem por onde alcançar dado.
 */
test('EXCEÇÃO: o manipulador de `/api/saude` não alcança dado de assinante nenhum', () => {
  const rota = ROTAS.filter((r) => r.caminho === SAUDE);
  assert.equal(rota.length, 1, `esperava UMA rota para ${SAUDE}; achei ${rota.length}`);

  const fonte = String(rota[0].manipular);
  assert.equal(
    (rota[0].manipular).length, 0,
    `o manipulador de ${SAUDE} passou a receber argumento (${fonte}) — ele alcança contexto, e não pode mais ser rota de plataforma`,
  );
  assert.deepEqual(
    citadosNaFonte(fonte), [],
    `o manipulador de ${SAUDE} passou a citar ${citadosNaFonte(fonte).join(', ')}: ${fonte}`,
  );
});

/**
 * Os nomes de contexto que a FONTE de um manipulador cita.
 *
 * ⛔ O REGEX ANTERIOR NUNCA CASAVA (AUD-018, achado A12-204). Ele era montado
 * num template literal com UMA barra antes do `b`, e ali isso é o caractere de
 * BACKSPACE, não a fronteira de palavra. O padrão virava "backspace + nome +
 * backspace", e o portão ficava verde com um manipulador de aridade zero que
 * lê `db` por closure: exatamente a regressão que ele existe para impedir.
 *
 * `String.raw` tira a armadilha do caminho: nele a barra é só uma barra.
 */
const PROIBIDOS_EM_PLATAFORMA = ['db', 'ctx', 'registro', 'resolvedor', 'assinante', 'tenant'];
const citadosNaFonte = (fonte) => PROIBIDOS_EM_PLATAFORMA
  .filter((proibido) => new RegExp(String.raw`\b${proibido}\b`).test(fonte));

test('AUD-018: o portão de `/api/saude` ACUSA um manipulador de aridade zero que alcança dado por closure', () => {
  // Fontes escritas como texto: são o que `String(manipulador)` devolveria.
  assert.deepEqual(citadosNaFonte("() => db.todos('select 1')"), ['db']);
  assert.deepEqual(citadosNaFonte("() => registro.um('select 1')"), ['registro']);
  assert.deepEqual(citadosNaFonte('() => abrir(schemaDoTenant(tenant))'), ['tenant']);
  assert.deepEqual(citadosNaFonte('async () => (await ctx.resolvedor.de(x)).db'), ['db', 'ctx', 'resolvedor']);
  // E a fronteira de palavra vale nos dois sentidos: `debito` não é `db`, e
  // `contexto` não é `ctx`.
  assert.deepEqual(citadosNaFonte("() => ({ ok: true, debito: 1, contexto: 'x' })"), []);
});

test('EXCEÇÃO: `/api/saude` NÃO herdou as outras exceções do webhook', () => {
  // As quatro exceções do webhook andam juntas na cabeça de quem lê, e é
  // exatamente por isso que este caso existe: entrar em `PLATAFORMA` dispensa a
  // resolução de tenant, e NADA ALÉM DISSO.
  assert.ok(!SEM_ORIGEM.has(SAUDE), '`/api/saude` não pode dispensar `Origin`');
  const mutacao = ROTAS.some((r) => r.caminho === SAUDE && METODOS_DE_MUTACAO.has(r.metodo));
  assert.equal(mutacao, false, '`/api/saude` é GET; uma mutação aqui mudaria o raciocínio inteiro');
});

test('EXCEÇÃO: toda OUTRA mutação continua exigindo `Origin`', async () => {
  /**
   * O recíproco, derivado de `ROTAS` e nunca escrito à mão — pelo mesmo motivo
   * de `allowlist.test.mjs`: lista à mão envelhece na primeira rota nova e
   * passa a ratificar o furo em vez de pegá-lo.
   *
   * Este é o caso que a §5.3 do prompt pede: *"acrescentar OUTRA rota à isenção
   * de `Origin` → o teste da exceção reprova"*.
   */
  const mutacoes = ROTAS.filter((r) => METODOS_DE_MUTACAO.has(r.metodo))
    .map((r) => r.padraoOriginal ?? r.caminho)
    .filter((c) => typeof c === 'string' && !SEM_ORIGEM.has(c));

  assert.ok(mutacoes.length >= 20, `esperava dezenas de mutações, achei ${mutacoes.length}`);

  const vazaram = [];
  for (const declarado of mutacoes) {
    const caminho = declarado.replace(/:[a-z_]+/g, '1');
    const r = await new Promise((resolve, reject) => {
      const req = http.request(
        { host: ENDERECO, port: porta, path: caminho, method: 'POST', headers: { Host: DOMINIO, 'Content-Length': 0 } },
        (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); },
      );
      req.on('error', reject);
      req.end();
    });
    // 403 é o que a camada 5 devolve. Qualquer outra coisa significa que a
    // requisição passou da camada 5 sem `Origin`.
    if (r !== 403) vazaram.push(`POST ${caminho} -> ${r}`);
  }
  assert.deepEqual(vazaram, [], `mutação que dispensou Origin sem estar em SEM_ORIGEM:\n${vazaram.join('\n')}`);
});

test('EXCEÇÃO: no webhook, `Origin` PRESENTE e estranho continua sendo 403', async () => {
  /**
   * ⛔ A exceção é da EXIGÊNCIA, não da conferência, e a distinção é o que
   * mantém a barreira anti-CSRF de pé.
   *
   * Um navegador não escolhe o `Origin` que manda. Se uma aba de um site
   * qualquer tentar este caminho, o header vem — e tem de levar 403 antes de o
   * HMAC sequer ser olhado. Dispensar a checagem inteira daria a essa aba uma
   * porta que o resto do app não tem.
   */
  const { corpo, assinatura } = eventoAssinado({ email: 'csrf@x.com' });
  const r = await pedirWebhook({ corpo, assinatura, origin: 'https://site-malicioso.exemplo' });

  assert.equal(r.status, 403);
  assert.match(JSON.parse(r.corpo).erro, /Origin não permitido/);
  assert.equal(await assinantes.porEmail(registro, 'csrf@x.com'), null);
});

test('EXCEÇÃO: `Sec-Fetch-Site` inesperado continua barrando o webhook', async () => {
  // A camada que o prompt da Fase B achava que barraria sozinha. Ela não barra
  // a AUSÊNCIA — e é por isso que a exceção foi necessária —, mas barra a
  // presença errada, e isso não foi afrouxado.
  const { corpo, assinatura } = eventoAssinado({ email: 'fetchsite@x.com' });
  const r = await pedirWebhook({ corpo, assinatura, extras: { 'Sec-Fetch-Site': 'cross-site' } });

  assert.equal(r.status, 403);
  assert.match(JSON.parse(r.corpo).erro, /Sec-Fetch-Site/);
});

// ---------------------------------------------------------------------------
// 4. Superfície: método, tamanho e o modo local
// ---------------------------------------------------------------------------

test('SUPERFÍCIE: GET no webhook é 405, não 404', async () => {
  const r = await pedirWebhook({ metodo: 'GET' });
  assert.equal(r.status, 405);
});

test('SUPERFÍCIE: o webhook tem limite PRÓPRIO, muito menor que os 32 MB', async () => {
  /**
   * Os 32 MB gerais foram dimensionados para um OFX de anos, atrás de
   * credencial. Aqui a rota é pública e o HMAC só é conferido DEPOIS de o corpo
   * inteiro estar na memória — 32 MB dariam a quem achasse a URL um jeito
   * barato de ocupar memória sem ter segredo nenhum.
   */
  assert.ok(LIMITE_CORPO_WEBHOOK <= 1024 * 1024, 'o limite do webhook não pode ser da ordem do limite geral');

  const gordo = Buffer.alloc(LIMITE_CORPO_WEBHOOK + 4096, 0x20);
  const r = await pedirWebhook({ corpo: gordo, assinatura: assinar(gordo, WEBHOOK_SECRET) })
    .catch((e) => ({ status: 'conexão derrubada', erro: e.code }));

  // 413 quando a resposta chega; conexão derrubada quando o `req.destroy()`
  // vence a escrita. As duas são "recusado antes de processar" — o que não
  // pode acontecer é 200.
  assert.notEqual(r.status, 200, 'um corpo acima do limite foi processado');
});

/**
 * ⚠️ Este caso se chamava `LOCAL:` e media um servidor de modo local. O modo
 * morreu (ADR-0060 §1), mas a PROPRIEDADE que ele mede sobreviveu inteira e
 * continua valendo: um processo sem registro de assinantes — o servidor de UM
 * assinante do ADR-0040 — não tem cobrança, e a rota de webhook não existe
 * para ele. 404 é a resposta honesta; qualquer outra coisa convida a procurar.
 */
test('SEM REGISTRO de assinantes, o webhook simplesmente NÃO EXISTE', async () => {
  const HOST_SEM_REGISTRO = 'sem-registro.invalid';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-wh-sem-reg-'));
  const p = await prepararDeTeste();
  const { servidor: s, ctx: c } = criarServidor(p, { hosts: [HOST_SEM_REGISTRO] });
  const portaLocal = await escutar(s, 0);
  c.porta = portaLocal;

  const { corpo, assinatura } = eventoAssinado({ email: 'local@x.com' });
  const status = await new Promise((resolve, reject) => {
    const req = http.request({
      host: ENDERECO,
      port: portaLocal,
      path: CAMINHO,
      method: 'POST',
      headers: {
        Host: HOST_SEM_REGISTRO,
        'Content-Length': corpo.length,
        'Stripe-Signature': assinatura,
        Origin: `https://${HOST_SEM_REGISTRO}`,
      },
    }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', reject);
    req.write(corpo);
    req.end();
  });

  assert.equal(status, 404);

  await fecharTudo(s, p.db);
  fs.rmSync(dir, { recursive: true, force: true });
});
