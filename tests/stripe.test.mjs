/**
 * Portão da borda do Stripe (Fase C, §5.2 e §5.8).
 *
 * O que este arquivo prova, e o que ele deliberadamente NÃO prova:
 *
 *   PROVA  · que um corpo alterado em UM byte deixa de conferir;
 *          · que a janela de replay recusa dos DOIS lados;
 *          · que o vocabulário do Stripe é traduzido, e que o desconhecido
 *            cai no estado SEM ACESSO;
 *          · que `chamar()` não toca a rede quando lhe dão um duplo.
 *
 *   NÃO PROVA · que a conta de verdade aceita estes parâmetros. Isso exige
 *               test mode e chave real, e é passo humano (§8.3 do prompt). O
 *               conector deste ambiente está em LIVE e é proibido escrever nele.
 *
 * ⚠️ O assinador vem do MÓDULO DE PRODUÇÃO (`assinar`), de propósito. Escrever
 * um segundo assinador aqui faria os dois errarem juntos: uma troca de ordem no
 * payload assinado passaria despercebida, porque quem assina e quem verifica
 * teriam a mesma ideia errada. O que impede isso é o teste de VETOR FIXO logo
 * abaixo, que confere o HMAC contra um valor calculado fora deste código.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  assinar,
  verificarAssinatura,
  lerCabecalhoDeAssinatura,
  payloadAssinado,
  interpretarEvento,
  estadoDeStatus,
  ESTADO_POR_STATUS,
  TIPOS_TRATADOS,
  chamar,
  criarSessaoDePortal,
  configuracaoDoCliente,
  ErroDeStripe,
  TOLERANCIA_S,
  BASE,
} from '../src/integracoes/stripe.mjs';

const SEGREDO = 'whsec_teste_nunca_e_uma_chave_real_0000';
const AGORA = new Date('2026-08-17T12:00:00.000Z');

const corpoDe = (obj) => Buffer.from(JSON.stringify(obj), 'utf8');

/**
 * Captura a exceção para poder afirmar sobre ela.
 *
 * `assert.throws` devolve `undefined`, e afirmar `e.status` sobre ele dá um
 * `TypeError` que parece defeito do módulo. Aqui a ausência de exceção reprova
 * com a mensagem certa.
 */
function capturar(fn) {
  try {
    fn();
  } catch (e) {
    return e;
  }
  return assert.fail('esperava exceção e não houve nenhuma');
}

const eventoDe = (over = {}) => ({
  id: 'evt_0000000000teste',
  type: 'customer.subscription.updated',
  created: Math.floor(AGORA.getTime() / 1000),
  data: { object: { id: 'sub_123', customer: 'cus_123', status: 'active' } },
  ...over,
});

// ---------------------------------------------------------------------------
// 1. Assinatura — o portão que separa o Stripe de qualquer um na internet
// ---------------------------------------------------------------------------

/**
 * VETOR FIXO. O HMAC esperado é calculado aqui a partir da DEFINIÇÃO
 * (`<t>.<corpo>`, HMAC-SHA256, hex), e não pedindo ao módulo que se confirme.
 *
 * É este caso que impede a crítica óbvia de usar `assinar` nos demais: se o
 * módulo inteiro combinasse o payload de outro jeito, aqui ele reprovaria.
 */
test('ASSINATURA: o payload assinado é literalmente `<t>.<corpo cru>`', () => {
  const corpo = Buffer.from('{"a":1}', 'utf8');
  const t = 1_755_432_000;

  assert.equal(payloadAssinado(t, corpo).toString('utf8'), '1755432000.{"a":1}');

  const esperado = crypto.createHmac('sha256', SEGREDO).update(`${t}.{"a":1}`).digest('hex');
  const cabecalho = `t=${t},v1=${esperado}`;
  const r = verificarAssinatura(corpo, cabecalho, SEGREDO, { agora: new Date(t * 1000) });
  assert.equal(r.carimbo, t);
});

test('ASSINATURA: um corpo legítimo confere', () => {
  const corpo = corpoDe(eventoDe());
  const cabecalho = assinar(corpo, SEGREDO, { agora: AGORA });
  assert.doesNotThrow(() => verificarAssinatura(corpo, cabecalho, SEGREDO, { agora: AGORA }));
});

test('ASSINATURA: alterar UM byte do corpo derruba a verificação', () => {
  const corpo = corpoDe(eventoDe());
  const cabecalho = assinar(corpo, SEGREDO, { agora: AGORA });

  const adulterado = Buffer.from(corpo);
  adulterado[adulterado.length - 2] ^= 0x01; // um bit, dentro do JSON

  assert.throws(
    () => verificarAssinatura(adulterado, cabecalho, SEGREDO, { agora: AGORA }),
    /não confere/,
  );
});

test('ASSINATURA: o mesmo corpo com OUTRO segredo não confere', () => {
  const corpo = corpoDe(eventoDe());
  const cabecalho = assinar(corpo, SEGREDO, { agora: AGORA });
  assert.throws(() => verificarAssinatura(corpo, cabecalho, `${SEGREDO}x`, { agora: AGORA }), /não confere/);
});

test('ASSINATURA: segredo ausente é erro de CONFIGURAÇÃO (500), não recusa (400)', () => {
  // A distinção importa em produção: 400 faz o Stripe desistir do evento; 500
  // faz ele reenviar. Configuração faltando é nossa, e queremos a reentrega.
  const corpo = corpoDe(eventoDe());
  const cabecalho = assinar(corpo, SEGREDO, { agora: AGORA });
  const e = capturar(() => verificarAssinatura(corpo, cabecalho, '', { agora: AGORA }));
  assert.equal(e.status, 500);
});

test('REPLAY: carimbo velho demais é recusado', () => {
  const corpo = corpoDe(eventoDe());
  const dezMinutosAtras = new Date(AGORA.getTime() - 600_000);
  const cabecalho = assinar(corpo, SEGREDO, { agora: dezMinutosAtras });

  // A assinatura é criptograficamente PERFEITA — o que a recusa é só o relógio.
  assert.throws(() => verificarAssinatura(corpo, cabecalho, SEGREDO, { agora: AGORA }), /janela de tolerância/);
});

test('REPLAY: carimbo no FUTURO também é recusado', () => {
  // A janela é dos dois lados. Só olhar o passado deixaria um relógio adiantado
  // (ou um carimbo forjado com HMAC roubado) valer por tempo indefinido.
  const corpo = corpoDe(eventoDe());
  const daquiADezMinutos = new Date(AGORA.getTime() + 600_000);
  const cabecalho = assinar(corpo, SEGREDO, { agora: daquiADezMinutos });
  assert.throws(() => verificarAssinatura(corpo, cabecalho, SEGREDO, { agora: AGORA }), /janela de tolerância/);
});

test('REPLAY: a borda da janela é inclusiva, e a de fora não', () => {
  const corpo = corpoDe(eventoDe());
  const naBorda = new Date(AGORA.getTime() - TOLERANCIA_S * 1000);
  assert.doesNotThrow(() =>
    verificarAssinatura(corpo, assinar(corpo, SEGREDO, { agora: naBorda }), SEGREDO, { agora: AGORA }));

  const umSegundoAlem = new Date(AGORA.getTime() - (TOLERANCIA_S + 1) * 1000);
  assert.throws(() =>
    verificarAssinatura(corpo, assinar(corpo, SEGREDO, { agora: umSegundoAlem }), SEGREDO, { agora: AGORA }));
});

test('ROTAÇÃO: vários `v1` e um deles certo é ACEITO', () => {
  // O caso normal durante rotação do secret do endpoint: o Stripe assina com o
  // antigo e o novo. Ficar só com o primeiro derrubaria um dos dois lados.
  const corpo = corpoDe(eventoDe());
  const bom = assinar(corpo, SEGREDO, { agora: AGORA });
  const { carimbo, v1 } = lerCabecalhoDeAssinatura(bom);
  const falsa = 'a'.repeat(64);

  assert.doesNotThrow(() =>
    verificarAssinatura(corpo, `t=${carimbo},v1=${falsa},v1=${v1[0]}`, SEGREDO, { agora: AGORA }));
  assert.throws(() =>
    verificarAssinatura(corpo, `t=${carimbo},v1=${falsa}`, SEGREDO, { agora: AGORA }), /não confere/);
});

test('ASSINATURA: `v1` de tamanho errado é recusa, NUNCA exceção de comparação', () => {
  // `timingSafeEqual` lança com comprimentos diferentes. Se a guarda de tamanho
  // sumisse, este caso viraria um 500 no webhook — e um 500 faz o Stripe
  // reenviar para sempre um corpo que nunca vai conferir.
  const corpo = corpoDe(eventoDe());
  const { carimbo } = lerCabecalhoDeAssinatura(assinar(corpo, SEGREDO, { agora: AGORA }));
  const e = capturar(() => verificarAssinatura(corpo, `t=${carimbo},v1=abcd`, SEGREDO, { agora: AGORA }));
  assert.match(e.message, /não confere/);
  assert.equal(e.status, 400);
});

test('CORPO CRU: texto ou objeto é RECUSADO em vez de coagido', () => {
  // Reserializar muda espaço e ordem de chave, e a assinatura deixa de casar
  // por um motivo que não é o verdadeiro. Recusar aqui faz o defeito aparecer
  // onde ele nasceu — em quem já tinha feito `JSON.parse`.
  const evento = eventoDe();
  const corpo = corpoDe(evento);
  const cabecalho = assinar(corpo, SEGREDO, { agora: AGORA });

  for (const errado of [corpo.toString('utf8'), evento, null]) {
    const e = capturar(() => verificarAssinatura(errado, cabecalho, SEGREDO, { agora: AGORA }));
    assert.equal(e.status, 500, 'corpo na forma errada é defeito NOSSO, não recusa do Stripe');
  }
});

test('CABEÇALHO: ausente, sem `t` ou sem `v1` é recusado com motivo distinto', () => {
  assert.throws(() => lerCabecalhoDeAssinatura(''), /ausente/);
  assert.throws(() => lerCabecalhoDeAssinatura('v1=abc'), /carimbo/);
  assert.throws(() => lerCabecalhoDeAssinatura('t=1755432000'), /assinatura v1/);
  assert.throws(() => lerCabecalhoDeAssinatura('t=zero,v1=abc'), /carimbo/);
});

// ---------------------------------------------------------------------------
// 2. Tradução — e o default que falha fechado
// ---------------------------------------------------------------------------

test('TRADUÇÃO: os status conhecidos do Stripe viram os estados daqui', () => {
  assert.equal(estadoDeStatus('active'), 'ativa');
  assert.equal(estadoDeStatus('trialing'), 'ativa');
  assert.equal(estadoDeStatus('past_due'), 'inadimplente');
  assert.equal(estadoDeStatus('unpaid'), 'inadimplente');
  assert.equal(estadoDeStatus('canceled'), 'cancelada');
  assert.equal(estadoDeStatus('incomplete_expired'), 'cancelada');
});

test('TRADUÇÃO: status DESCONHECIDO cai em `pendente` — sem acesso', () => {
  // ⛔ Este é o item "estado de assinatura desconhecido → sem acesso" da lista
  // de sabotagem. Um default `ativa` aqui entregaria o produto de graça no dia
  // em que o Stripe inventar um status novo, e ninguém reclamaria.
  for (const desconhecido of ['status_que_ainda_nao_existe', '', null, undefined, 'ATIVE']) {
    assert.equal(estadoDeStatus(desconhecido), 'pendente');
  }
});

test('TRADUÇÃO: nenhum status mapeia para `ativa` sem estar na tabela', () => {
  // Guarda de denominador: a tabela é pequena e a lista de quem dá acesso tem
  // de continuar sendo escolhida, não herdada.
  const dãoAcesso = Object.entries(ESTADO_POR_STATUS).filter(([, e]) => e === 'ativa').map(([s]) => s).sort();
  assert.deepEqual(dãoAcesso, ['active', 'trialing']);
});

test('EVENTO: checkout de ASSINATURA e PAGO libera', () => {
  const r = interpretarEvento(eventoDe({
    type: 'checkout.session.completed',
    data: {
      object: {
        mode: 'subscription',
        payment_status: 'paid',
        customer: 'cus_9',
        subscription: 'sub_9',
        customer_details: { email: 'quem@pagou.com' },
      },
    },
  }));
  assert.equal(r.aplicar, true);
  assert.equal(r.estado, 'ativa');
  assert.equal(r.customerId, 'cus_9');
  assert.equal(r.subscriptionId, 'sub_9');
  assert.equal(r.email, 'quem@pagou.com');
});

test('EVENTO: checkout NÃO PAGO ou que não é assinatura não libera nada', () => {
  // Pagamento assíncrono (boleto, débito) fecha a sessão com `unpaid`. Liberar
  // aqui entregaria o produto antes do dinheiro.
  for (const objeto of [
    { mode: 'subscription', payment_status: 'unpaid' },
    { mode: 'payment', payment_status: 'paid' },
    { mode: 'subscription' },
  ]) {
    const r = interpretarEvento(eventoDe({ type: 'checkout.session.completed', data: { object: objeto } }));
    assert.equal(r.aplicar, false, JSON.stringify(objeto));
  }
});

test('EVENTO: `subscription.deleted` cancela mesmo com `status: active` no corpo', () => {
  // O evento É o cancelamento. Ler `status` aqui deixaria o cancelamento à
  // mercê de um campo que o Stripe preenche conforme o motivo.
  const r = interpretarEvento(eventoDe({
    type: 'customer.subscription.deleted',
    data: { object: { id: 'sub_1', customer: 'cus_1', status: 'active' } },
  }));
  assert.equal(r.estado, 'cancelada');
});

test('EVENTO: `invoice.payment_failed` marca inadimplente', () => {
  const r = interpretarEvento(eventoDe({
    type: 'invoice.payment_failed',
    data: { object: { customer: 'cus_1', subscription: 'sub_1' } },
  }));
  assert.equal(r.aplicar, true);
  assert.equal(r.estado, 'inadimplente');
});

test('EVENTO: tipo não tratado é IGNORADO, e não é erro', () => {
  // Registrar como processado é deliberado — senão o Stripe reenviaria para
  // sempre um tipo que não nos interessa.
  const r = interpretarEvento(eventoDe({ type: 'radar.early_fraud_warning.created' }));
  assert.equal(r.aplicar, false);
  assert.equal(r.id, 'evt_0000000000teste');
  assert.ok(r.eventoEm, 'mesmo ignorado, o evento tem de ser identificável para não repetir');
});

test('EVENTO: `created` vira ISO — é ele que descarta evento fora de ordem', () => {
  const r = interpretarEvento(eventoDe({ created: 1_755_432_000 }));
  assert.equal(r.eventoEm, new Date(1_755_432_000_000).toISOString());
});

test('EVENTO: sem id na forma do Stripe, ou sem `created`, é ILEGÍVEL', () => {
  assert.throws(() => interpretarEvento(eventoDe({ id: 'nao_e_evento' })), ErroDeStripe);
  assert.throws(() => interpretarEvento(eventoDe({ id: '' })), ErroDeStripe);
  assert.throws(() => interpretarEvento(eventoDe({ created: null })), ErroDeStripe);
  assert.throws(() => interpretarEvento(null), ErroDeStripe);
});

test('EVENTO: a lista de tipos tratados é fechada e nomeada', () => {
  assert.deepEqual([...TIPOS_TRATADOS].sort(), [
    'checkout.session.async_payment_succeeded',
    'checkout.session.completed',
    'customer.subscription.created',
    'customer.subscription.deleted',
    'customer.subscription.paused',
    'customer.subscription.resumed',
    'customer.subscription.updated',
    'invoice.paid',
    'invoice.payment_failed',
    'invoice.payment_succeeded',
  ]);
});

// ---------------------------------------------------------------------------
// 3. A saída de rede — DUBLADA, nunca a conta de verdade
// ---------------------------------------------------------------------------

/** Duplo de `fetch`. Grava o que recebeu e nunca abre socket. */
function duplo(resposta = { ok: true, status: 200, corpo: '{"id":"cs_1","url":"https://checkout.stripe.com/x"}' }) {
  const chamadas = [];
  const buscar = async (url, opcoes) => {
    chamadas.push({ url, opcoes });
    return { ok: resposta.ok, status: resposta.status, text: async () => resposta.corpo };
  };
  return { buscar, chamadas };
}

test('REDE: `chamar` fala form-urlencoded com Bearer, e só com api.stripe.com', async () => {
  const { buscar, chamadas } = duplo();
  await chamar('/v1/checkout/sessions', { chave: 'sk_test_x', corpo: { mode: 'subscription' }, buscar });

  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].url, `${BASE}/v1/checkout/sessions`);
  assert.equal(chamadas[0].opcoes.headers.Authorization, 'Bearer sk_test_x');
  assert.equal(chamadas[0].opcoes.headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.equal(chamadas[0].opcoes.body, 'mode=subscription');
  assert.ok(BASE.startsWith('https://'), 'a base é HTTPS e nada mais');
});

test('REDE: sem chave, `chamar` nem tenta — e o erro é 500, não 502', async () => {
  const { buscar, chamadas } = duplo();
  await assert.rejects(() => chamar('/v1/x', { chave: '', buscar }), (e) => e.status === 500);
  assert.equal(chamadas.length, 0, 'não pode haver requisição sem chave');
});

test('REDE: recusa do Stripe vira 502 e NÃO ecoa a chave secreta', async () => {
  const { buscar } = duplo({ ok: false, status: 400, corpo: '{"error":{"message":"No such price"}}' });
  const e = await chamar('/v1/checkout/sessions', {
    chave: 'sk_test_SEGREDO_QUE_NAO_PODE_VAZAR', corpo: {}, buscar,
  }).then(() => null, (x) => x);

  assert.ok(e instanceof ErroDeStripe, 'recusa do Stripe tem de virar ErroDeStripe, não erro cru');
  assert.equal(e.status, 502);
  assert.match(e.message, /Stripe recusou a operação de cobrança/);
  assert.doesNotMatch(e.message, /No such price/);
  assert.ok(!e.message.includes('SEGREDO_QUE_NAO_PODE_VAZAR'), 'a chave nunca entra em mensagem de erro');
});

test('CHECKOUT: nenhuma chamada deste módulo carrega dado de cartão', async () => {
  /**
   * ⛔ §5.1 da Fase C: nenhum dado de cartão entra neste domínio, e a garantia
   * não é disciplina de quem escreve a chamada — é que não existe PARÂMETRO
   * para ele em lugar nenhum do módulo.
   *
   * ⚠️ Este caso media a sessão de CHECKOUT até a Fase D. `criarSessaoDeCheckout`
   * foi REMOVIDA (ADR-0045): ela tinha teste verde e zero chamadores, e a
   * resposta certa era declarar que a primeira venda é um Payment Link do
   * painel do Stripe — uma URL, não uma chamada de API. Medir o corpo de uma
   * chamada que ninguém faz era medir a fixture.
   *
   * O que sobrou é a propriedade que importa, e agora sobre o ARQUIVO INTEIRO:
   * nenhum caminho deste módulo tem por onde receber um cartão.
   */
  const fs = await import('node:fs');
  const fonte = fs.readFileSync(new URL('../src/integracoes/stripe.mjs', import.meta.url), 'utf8');
  for (const proibido of ['cvc', 'cvv', 'exp_month', 'exp_year', 'card[number]', 'card_number']) {
    assert.ok(!fonte.includes(proibido), `stripe.mjs menciona "${proibido}"`);
  }
});

test('PORTAL: a sessão do portal leva o cliente e a URL de volta, e nada mais', async () => {
  const { buscar, chamadas } = duplo();
  await criarSessaoDePortal({ chave: 'sk_test_x', customerId: 'cus_1', retornoUrl: 'https://exemplo.com/', buscar });
  assert.equal(chamadas[0].url, `${BASE}/v1/billing_portal/sessions`);
  assert.equal(chamadas[0].opcoes.body, 'customer=cus_1&return_url=https%3A%2F%2Fexemplo.com%2F');
});

test('PORTAL: na configuração dupla, só escolhe um modo com vínculo confirmado', async () => {
  const sandbox = { chaveSecreta: 'rk_test_sintetica', livemode: false };
  const live = { chaveSecreta: 'rk_live_sintetica', livemode: true, sandbox };
  const assinante = { stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1' };
  for (const esperado of [sandbox, live]) {
    const buscar = async (_url, { headers }) => headers.Authorization === 'Bearer ' + esperado.chaveSecreta
      ? Response.json({ id: 'sub_1', customer: 'cus_1', livemode: esperado.livemode })
      : Response.json({}, { status: 404 });
    assert.equal(await configuracaoDoCliente(assinante, live, { buscar }), esperado);
  }
  const buscar = async (_url, { headers }) => headers.Authorization === 'Bearer ' + sandbox.chaveSecreta
    ? Response.json({}, { status: 404 })
    : Response.json({ id: 'sub_1', customer: 'cus_outro', livemode: true });
  await assert.rejects(configuracaoDoCliente(assinante, live, { buscar }), /não confirmou o vínculo/);
});

test('REDE: sem `fetch` disponível, o erro é nosso (500) e não uma exceção crua', async () => {
  await assert.rejects(() => chamar('/v1/x', { chave: 'sk_test_x', buscar: null }), (e) => e.status === 500);
});

// ---------------------------------------------------------------------------
// 4. O ângulo que NENHUM teste de comportamento alcança
// ---------------------------------------------------------------------------

/**
 * ⛔ PORTÃO ESTÁTICO, e a razão de ele existir foi MEDIDA.
 *
 * Das sete sabotagens aplicadas a `stripe.mjs` em 17/08/2026, seis reprovaram
 * algum caso deste arquivo. A sétima — trocar `crypto.timingSafeEqual` por
 * `candidata === esperado.toString('hex')` — deixou os 29 casos VERDES, e é a
 * única que abre um canal lateral de tempo: comparar hex com `===` sai no
 * primeiro byte diferente, e a diferença é mensurável pela rede por quem tenta
 * forjar a assinatura byte a byte.
 *
 * Nenhum teste de comportamento pode ver isso: as duas implementações devolvem
 * exatamente o mesmo resultado para toda entrada. O que distingue é o TEMPO, e
 * medir tempo em teste é flake por construção (armadilha 17 do CLAUDE.md deste
 * ambiente, na forma temporal). Sobra o portão estático — que não prova que a
 * comparação é constante, prova que a primitiva certa está lá e a errada não.
 *
 * ⚠️ Ele é declaradamente PARCIAL, e é isso que o torna honesto: se alguém
 * escrever a comparação de outro jeito ainda inseguro, ele não vê. O que ele
 * impede é a regressão exata que a sabotagem produziu.
 */
test('TEMPO CONSTANTE: a comparação de assinatura usa `timingSafeEqual`, e não `===`', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const url = await import('node:url');
  const raiz = path.join(path.dirname(url.fileURLToPath(import.meta.url)), '..');
  const fonte = fs.readFileSync(path.join(raiz, 'src', 'integracoes', 'stripe.mjs'), 'utf8');

  // Recorta só o corpo de `verificarAssinatura` — auditar o arquivo inteiro
  // acusaria esta mesma docstring, que precisa citar o defeito para explicá-lo.
  const inicio = fonte.indexOf('export function verificarAssinatura');
  const fim = fonte.indexOf('export function assinar');
  assert.ok(inicio > 0 && fim > inicio, 'as duas funções têm de continuar existindo com estes nomes');
  const corpo = fonte.slice(inicio, fim);

  assert.match(corpo, /crypto\.timingSafeEqual\(/, 'a comparação da assinatura tem de ser em tempo constante');
  assert.ok(
    !/===\s*esperado|esperado\s*===|esperado\.toString\(['"]hex['"]\)/.test(corpo),
    'comparação do HMAC por igualdade de string abre canal lateral de tempo',
  );
});
