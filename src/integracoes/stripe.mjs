/**
 * stripe.mjs — a BORDA do Stripe: assinatura HMAC e tradução de vocabulário.
 *
 * Sem SDK, como todo o resto deste app (regra 7 do prompt da Fase C, ADR-0002).
 * O que o SDK oficial faria aqui cabe em `node:crypto` e umas trinta linhas —
 * e o que ele traria junto é uma árvore de dependências no caminho do dinheiro.
 *
 * ## O que este módulo faz, e o que ele NÃO faz
 *
 * Faz: verificar que um corpo veio mesmo do Stripe, e traduzir o vocabulário
 * dele (`active`, `past_due`, `canceled`) para o de `core/assinantes.mjs`
 * (`ativa`, `inadimplente`, `cancelada`).
 *
 * NÃO faz: decidir acesso (isso é `temAcesso`), escrever no banco (isso é a
 * rota), nem conhecer tenant. A tradução mora aqui de propósito — o cabeçalho de
 * `assinantes.mjs` diz por quê: *"o vocabulário de um fornecedor não deve vazar
 * para o núcleo"*.
 *
 * ## ⛔ O corpo tem de ser o RAW, byte a byte
 *
 * `verificarAssinatura` recebe **Buffer**, nunca objeto. Reserializar um JSON
 * muda espaço em branco e ordem de chave, e a assinatura deixa de casar — o
 * sintoma seria "o Stripe está mandando assinatura errada", que é a hipótese
 * errada e cara. Por isso a função **recusa** o que não for Buffer, em vez de
 * aceitar string e parecer funcionar até o primeiro acento.
 *
 * ## A saída de rede
 *
 * `chamar()` é o ÚNICO ponto deste app que fala com `api.stripe.com`, e ela
 * recebe o `fetch` por parâmetro (default `globalThis.fetch`). É isso que
 * permite a suíte inteira rodar sem tocar a conta de verdade — ver a regra 10
 * do prompt da Fase C e `tests/stripe.test.mjs`.
 */
import crypto from 'node:crypto';

export const BASE = 'https://api.stripe.com';
const VERSAO_PORTAL_TROCA = '2026-11-18.endive';

/**
 * Janela de replay, em segundos. É a mesma que o SDK oficial usa por default.
 *
 * Sem ela, um corpo assinado capturado uma vez vale para sempre: quem
 * interceptasse um `invoice.payment_failed` poderia reenviá-lo meses depois e
 * derrubar o acesso de um cliente adimplente. A janela é dos DOIS lados —
 * carimbo no futuro também é recusado, senão relógio adiantado vira brecha.
 */
export const TOLERANCIA_S = 300;

export class ErroDeStripe extends Error {
  constructor(mensagem, { status = 400 } = {}) {
    super(mensagem);
    this.name = 'ErroDeStripe';
    this.status = status;
  }
}

/**
 * Quebra o header `Stripe-Signature`.
 *
 * Formato: `t=<unix>,v1=<hex>[,v1=<hex>…]`. Vários `v1` são o caso NORMAL
 * durante rotação de segredo do endpoint — o Stripe assina com o antigo e com o
 * novo ao mesmo tempo. Ficar só com o primeiro faria a rotação derrubar o
 * webhook de um lado ou do outro.
 */
export function lerCabecalhoDeAssinatura(cabecalho) {
  const bruto = String(cabecalho ?? '').trim();
  if (!bruto) throw new ErroDeStripe('cabeçalho Stripe-Signature ausente');

  let t = null;
  const v1 = [];
  for (const parte of bruto.split(',')) {
    const i = parte.indexOf('=');
    if (i < 0) continue;
    const chave = parte.slice(0, i).trim();
    const valor = parte.slice(i + 1).trim();
    if (chave === 't' && t === null) t = valor;
    else if (chave === 'v1') v1.push(valor);
  }

  const carimbo = Number(t);
  if (!Number.isInteger(carimbo) || carimbo <= 0) {
    throw new ErroDeStripe('cabeçalho Stripe-Signature sem carimbo de tempo válido');
  }
  if (v1.length === 0) throw new ErroDeStripe('cabeçalho Stripe-Signature sem assinatura v1');

  return { carimbo, v1 };
}

/** O payload assinado é literalmente `<t>.<corpo cru>`, em bytes. */
export function payloadAssinado(carimbo, corpoCru) {
  return Buffer.concat([Buffer.from(`${carimbo}.`, 'utf8'), corpoCru]);
}

/**
 * Verifica a assinatura do webhook. Lança em qualquer dúvida; devolve o carimbo
 * quando passa.
 *
 * `agora` entra por parâmetro (ADR-0014) — sem isso o teste da janela de replay
 * seria refém do relógio da máquina e pareceria flake.
 *
 * A comparação é em TEMPO CONSTANTE, e não por `===`: comparar hex com `===`
 * sai no primeiro byte diferente, e a diferença de tempo é mensurável pela rede.
 * `tokensIguais` de `http/seguranca.mjs` faz isso, mas importá-lo aqui inverteria
 * a direção das dependências (integração não conhece transporte), então a
 * comparação usa `crypto.timingSafeEqual` direto — mesma primitiva.
 */
export function verificarAssinatura(corpoCru, cabecalho, segredo, { agora = new Date(), toleranciaS = TOLERANCIA_S } = {}) {
  if (!Buffer.isBuffer(corpoCru)) {
    // Recusa em vez de coagir. Uma string aqui é o sintoma de que alguém
    // reserializou o corpo, e aceitar faria a assinatura falhar por um motivo
    // que não é o verdadeiro.
    throw new ErroDeStripe('a verificação exige o corpo CRU em Buffer, não texto nem objeto', { status: 500 });
  }
  /**
   * ⛔ O segredo pode ser UM ou VÁRIOS, e isso é a rotação do lado de cá.
   *
   * Vários `v1` no cabeçalho já eram aceitos desde a Fase C — é o que o Stripe
   * manda quando o ENDPOINT tem dois segredos. Mas isso não bastava: durante uma
   * rotação de verdade quem tem dois valores é **o app**, e ele aceitava um só.
   * A janela em que o antigo e o novo valem ao mesmo tempo não existia (ADR-0047
   * §4). Aceitar `string | string[]` aqui é o que a torna possível.
   *
   * ⚠️ String continua valendo, e não por compatibilidade preguiçosa: é a forma
   * de todo chamador de teste, e coagir um array de um elemento em toda fixture
   * seria ruído sem ganho. A coerção acontece num lugar só.
   */
  /**
   * ⚠️ O `trim` NÃO é cosmético, e a primeira versão desta função não o tinha.
   * MEDIDO: `['', '  ']` passava por `.filter(Boolean)` com o segundo elemento
   * inteiro — `'  '` é truthy — e virava uma chave VÁLIDA e errada. O resultado
   * era **400** ("assinatura não confere") onde a verdade é 500 ("não
   * configurado"), e a diferença entre os dois decide se o Stripe reenvia: com
   * 400 ele desiste, e a partir dali quem pagou nunca é marcado como pagante.
   *
   * Uma entrada só de espaço é o resíduo típico de uma lista colada num painel de
   * variáveis de ambiente. `configHospedado` já apara cada item; aparar aqui
   * também é a guarda no ponto de USO, para o caso de o chamador não ser ele.
   */
  const chaves = (Array.isArray(segredo) ? segredo : [segredo])
    .map((s) => String(s ?? '').trim())
    .filter(Boolean);
  if (chaves.length === 0) throw new ErroDeStripe('segredo do webhook não configurado', { status: 500 });

  const { carimbo, v1 } = lerCabecalhoDeAssinatura(cabecalho);

  const agoraS = Math.floor(new Date(agora).getTime() / 1000);
  if (!Number.isFinite(agoraS)) throw new ErroDeStripe('instante de referência inválido', { status: 500 });
  if (Math.abs(agoraS - carimbo) > toleranciaS) {
    // Sem o valor no texto: a mensagem volta pela rede, e ecoar o relógio do
    // servidor é presente de graça para quem está testando a janela.
    throw new ErroDeStripe('assinatura fora da janela de tolerância');
  }

  const assinado = payloadAssinado(carimbo, corpoCru);
  const esperados = chaves.map((chave) => crypto.createHmac('sha256', chave).update(assinado).digest());

  let confere = false;
  for (const candidata of v1) {
    let recebida;
    try {
      recebida = Buffer.from(candidata, 'hex');
    } catch {
      continue;
    }
    for (const esperado of esperados) {
      // `timingSafeEqual` LANÇA com comprimentos diferentes — a guarda de tamanho
      // não é otimização, é o que impede a exceção. Ela não vaza nada: o tamanho
      // de um HMAC-SHA256 é público e fixo.
      if (recebida.length !== esperado.length) continue;
      // Sem `break`: sair no primeiro acerto devolveria o tempo da comparação
      // como sinal de QUAL assinatura — e agora também de QUAL SEGREDO — casou.
      // São no máximo duas de cada lado, ou seja quatro comparações de 32 bytes.
      if (crypto.timingSafeEqual(recebida, esperado)) confere = true;
    }
  }

  if (!confere) throw new ErroDeStripe('assinatura do webhook não confere');
  return { carimbo };
}

/**
 * Assina um corpo como o Stripe assinaria. Existe para o TESTE poder produzir
 * uma requisição legítima sem tocar a conta de verdade.
 *
 * Fica no módulo de produção, e não no arquivo de teste, porque um assinador
 * escrito à parte é uma SEGUNDA implementação da mesma convenção: ele erraria
 * junto com o verificador, e o teste passaria com os dois errados.
 */
export function assinar(corpoCru, segredo, { agora = new Date() } = {}) {
  const carimbo = Math.floor(new Date(agora).getTime() / 1000);
  const mac = crypto
    .createHmac('sha256', String(segredo ?? ''))
    .update(payloadAssinado(carimbo, corpoCru))
    .digest('hex');
  return `t=${carimbo},v1=${mac}`;
}

// ---------------------------------------------------------------------------
// Tradução do vocabulário
// ---------------------------------------------------------------------------

/**
 * `subscription.status` do Stripe → estado daqui.
 *
 * ⛔ FALHA FECHADO: o que não estiver nesta tabela vira `pendente`, que NÃO dá
 * acesso. O Stripe pode acrescentar um status amanhã, e a assimetria do custo
 * decide o default — igual ao de `temAcesso`: o pior caso de `pendente` é um
 * cliente pagante bloqueado, que reclama e se conserta; o pior caso de `ativa`
 * é o produto de graça, que ninguém reclama.
 */
export const ESTADO_POR_STATUS = Object.freeze({
  active: 'ativa',
  trialing: 'ativa',
  past_due: 'inadimplente',
  unpaid: 'inadimplente',
  canceled: 'cancelada',
  incomplete: 'pendente',
  incomplete_expired: 'cancelada',
  paused: 'pendente',
});

export function estadoDeStatus(status) {
  return ESTADO_POR_STATUS[String(status ?? '')] ?? 'pendente';
}

/** Os tipos de evento que este app age sobre. Qualquer outro é ignorado. */
export const TIPOS_TRATADOS = Object.freeze([
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'customer.subscription.paused',
  'customer.subscription.resumed',
  'invoice.paid',
  'invoice.payment_failed',
  'invoice.payment_succeeded',
]);

/**
 * Traduz um evento já verificado para a intenção deste app.
 *
 * Devolve sempre `{ id, tipo, eventoEm, aplicar, … }`. `aplicar: false` significa
 * "registre como processado e não faça nada" — e registrar o ignorado é
 * deliberado: sem isso o Stripe reenviaria para sempre um tipo que não nos
 * interessa, e o log encheria de reentrega.
 *
 * `eventoEm` sai do `created` do evento, em ISO. É ele que `definirEstado` usa
 * para descartar evento fora de ordem — e fora de ordem é o caso NORMAL.
 */
export function interpretarEvento(evento) {
  if (!evento || typeof evento !== 'object') throw new ErroDeStripe('evento do Stripe ilegível');

  const id = String(evento.id ?? '');
  if (!/^evt_[A-Za-z0-9_]+$/.test(id)) throw new ErroDeStripe('evento sem identificador na forma do Stripe');

  const tipo = String(evento.type ?? '');
  const criadoS = Number(evento.created);
  if (!Number.isInteger(criadoS) || criadoS <= 0) throw new ErroDeStripe('evento sem `created`');
  const eventoEm = new Date(criadoS * 1000).toISOString();

  const objeto = evento.data?.object ?? {};
  const base = { id, tipo, eventoEm };

  if (!TIPOS_TRATADOS.includes(tipo)) return { ...base, aplicar: false, motivo: 'tipo não tratado' };

  // O identificador do cliente aparece em dois formatos conforme o objeto: em
  // `customer.subscription.*` ele é `customer`; na sessão de checkout também,
  // mas pode vir expandido como objeto. Aceitar as duas formas aqui evita um
  // `?.id` espalhado por cada ramo abaixo.
  const idDe = (v) => (typeof v === 'string' ? v : (typeof v?.id === 'string' ? v.id : null));
  const customerId = idDe(objeto.customer);
  const assinaturaDeFatura = idDe(objeto.parent?.subscription_details?.subscription ?? objeto.subscription);

  switch (tipo) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      /**
       * ⛔ O redirect do checkout NÃO é prova de pagamento, e esta rama é a
       * única que poderia ser confundida com ele. A prova é este evento, que
       * chega assinado pelo Stripe pelo canal do servidor — e ainda assim só
       * vale quando a sessão é de ASSINATURA e está paga. Uma sessão em
       * `unpaid` completada existe (pagamento assíncrono, boleto) e liberar
       * nela entregaria o produto antes do dinheiro.
       */
      const assinatura = objeto.mode === 'subscription';
      const paga = objeto.payment_status === 'paid' || objeto.payment_status === 'no_payment_required';
      if (!assinatura || !paga) {
        return { ...base, aplicar: false, motivo: 'sessão de checkout não é assinatura paga' };
      }
      return {
        ...base,
        aplicar: true,
        estado: 'ativa',
        customerId,
        subscriptionId: idDe(objeto.subscription),
        // O e-mail é o que amarra o pagamento a uma pessoa quando o assinante
        // ainda não existe. `customer_details.email` é o que o Stripe coleta na
        // sessão hospedada; `customer_email` é o pré-preenchido.
        email: objeto.customer_details?.email ?? objeto.customer_email ?? null,
      };
    }

    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.paused':
    case 'customer.subscription.resumed':
    case 'customer.subscription.deleted': {
      // `deleted` não olha `status`: o evento É o cancelamento. Confiar no
      // campo aqui deixaria o cancelamento à mercê de um status que o Stripe
      // preenche de forma diferente conforme o motivo.
      const estado = tipo === 'customer.subscription.deleted' ? 'cancelada' : estadoDeStatus(objeto.status);
      return { ...base, aplicar: true, estado, customerId, subscriptionId: idDe(objeto.id), email: null };
    }

    /**
     * A fatura TAMBÉM traz e-mail (`customer_email`), e ele é carregado aqui de
     * propósito — não para criar ninguém, mas para que `cobranca.mjs` possa
     * associar o evento a um assinante que ainda não tem `customer_id` gravado.
     *
     * ⚠️ É por causa desta linha que a guarda `estado === 'ativa'` do lado de lá
     * é load-bearing: sem ela, uma fatura VENCIDA de um e-mail desconhecido
     * faria nascer um assinante — conta criada por não-pagamento. Enquanto o
     * e-mail vinha só do checkout, a guarda era inerte e nenhuma sabotagem a
     * alcançava; medido em 17/08/2026.
     */
    case 'invoice.payment_failed':
      return { ...base, aplicar: true, estado: 'inadimplente', customerId, subscriptionId: assinaturaDeFatura, email: objeto.customer_email ?? null };

    case 'invoice.paid':
    case 'invoice.payment_succeeded':
      return { ...base, aplicar: true, estado: 'ativa', customerId, subscriptionId: assinaturaDeFatura, email: objeto.customer_email ?? null };

    default:
      // Inalcançável: `TIPOS_TRATADOS` já filtrou. Fica porque um `case` novo
      // esquecido aqui cairia num `undefined` silencioso.
      return { ...base, aplicar: false, motivo: 'tipo não tratado' };
  }
}

// ---------------------------------------------------------------------------
// A única saída de rede
// ---------------------------------------------------------------------------

/**
 * Chama a API do Stripe. `buscar` entra por parâmetro para que teste nenhum
 * toque a conta de verdade.
 *
 * O corpo vai em `application/x-www-form-urlencoded` porque é o que a API do
 * Stripe aceita — ela não recebe JSON. `URLSearchParams` faz o achatamento de
 * chave simples; parâmetro aninhado (`line_items[0][price]`) é escrito assim
 * pelo chamador, que é como a própria documentação do Stripe o escreve.
 */
export async function chamar(caminho, { chave, corpo = null, metodo = 'POST', buscar = globalThis.fetch, base = BASE,
  idempotencia = null, versao } = {}) {
  const segredo = String(chave ?? '');
  if (!segredo) throw new ErroDeStripe('chave secreta do Stripe não configurada', { status: 500 });
  if (typeof buscar !== 'function') throw new ErroDeStripe('cliente HTTP indisponível', { status: 500 });

  const cabecalhos = {
    // `Bearer` com a chave secreta. Ela NUNCA entra em log — nem aqui, nem no
    // `catch` de quem chama: `erroDeResposta` abaixo devolve só o que o Stripe
    // disse, e o que o Stripe diz não contém a chave.
    Authorization: `Bearer ${segredo}`,
    'Content-Type': 'application/x-www-form-urlencoded',
  };

  if (idempotencia) cabecalhos['Idempotency-Key'] = idempotencia;
  if (versao) cabecalhos['Stripe-Version'] = versao;

  const resposta = await buscar(`${base}${caminho}`, {
    method: metodo,
    headers: cabecalhos,
    body: corpo === null ? undefined : new URLSearchParams(corpo).toString(),
    signal: AbortSignal.timeout(15_000),
  });

  const texto = await resposta.text();
  let dados = null;
  try {
    dados = texto ? JSON.parse(texto) : null;
  } catch {
    dados = null;
  }

  if (!resposta.ok) {
    const erro = new ErroDeStripe('O Stripe recusou a operação de cobrança. Tente novamente.', { status: 502 });
    // O status que o STRIPE devolveu, à parte do `status` que este app responde.
    // `cancelarAssinatura` precisa distinguir "não existe mais" de "falhou".
    erro.statusDoStripe = resposta.status;
    erro.parametrosIdempotentesDivergentes = resposta.status === 400
      && dados?.error?.type === 'idempotency_error' && !dados.error.code;
    throw erro;
  }
  return dados;
}

/**
 * Cancela uma assinatura, agora (AUD-005, decisão D-3 do dono em 16/11/2026).
 *
 * Existe para a exclusão a pedido do titular: sem isto ele apagava a conta e
 * continuava sendo cobrado, e a renovação seguinte recriava o cadastro dele
 * com o mesmo e-mail. É a mesma saída de rede do portal, e nenhuma outra.
 *
 * Um 404 não comprova cancelamento: chave de outra conta ou modo também
 * retorna recurso ausente. A exclusão exige status remoto confirmado.
 */
export async function cancelarAssinatura({ chave, subscriptionId, ...resto } = {}) {
  const id = String(subscriptionId ?? '').trim();
  if (!id) throw new ErroDeStripe('assinatura do Stripe ausente', { status: 500 });
  const assinatura = await chamar(`/v1/subscriptions/${encodeURIComponent(id)}`, {
    chave, ...resto, metodo: 'DELETE', corpo: { prorate: 'false', invoice_now: 'false' },
  });
  if (assinatura?.id !== id || assinatura.status !== 'canceled') {
    throw new ErroDeStripe('O Stripe não confirmou o cancelamento da assinatura.', { status: 502 });
  }
  return { cancelada: true, jaNaoExistia: false };
}

export function consultarAssinatura({ subscriptionId, ...opcoes }) {
  if (!/^sub_[A-Za-z0-9_]+$/.test(String(subscriptionId ?? ''))) {
    throw new ErroDeStripe('Assinatura do Stripe inválida.', { status: 400 });
  }
  return chamar('/v1/subscriptions/' + encodeURIComponent(subscriptionId), { ...opcoes, metodo: 'GET' });
}

const idStripe = (v) => typeof v === 'string' ? v : v?.id;

/** A produção pode ter clientes live e contas novas criadas no sandbox. */
export async function assinaturaDoCliente(assinante, stripe, { buscar } = {}) {
  if (!assinante?.stripe_subscription_id) return { configuracao: stripe, assinatura: null };
  const consultar = async (configuracao) => {
    const atual = await consultarAssinatura({
      subscriptionId: assinante.stripe_subscription_id, chave: configuracao.chaveSecreta, buscar,
    });
    if (atual?.id !== assinante.stripe_subscription_id || atual.livemode !== configuracao.livemode
      || !assinante.stripe_customer_id || idStripe(atual.customer) !== assinante.stripe_customer_id) {
      throw new ErroDeStripe('O Stripe não confirmou o vínculo desta assinatura.', { status: 502 });
    }
    return { configuracao, assinatura: atual };
  };
  if (!stripe?.sandbox) return consultar(stripe);
  try {
    return await consultar(stripe.sandbox);
  } catch (erro) {
    if (erro.statusDoStripe !== 404) throw erro;
    return consultar(stripe);
  }
}

export async function configuracaoDoPortal(assinante, stripe, opcoes) {
  if (!stripe?.portalUsd) return { configuracao: await configuracaoDoCliente(assinante, stripe, opcoes) };
  const { configuracao, assinatura } = await assinaturaDoCliente(assinante, stripe, opcoes);
  if (!configuracao.portalUsd || assinatura?.currency !== 'usd') return { configuracao };
  return { configuracao, configuracaoUsd: configuracao.portalUsd };
}

export async function configuracaoDoCliente(assinante, stripe, opcoes) {
  if (!stripe?.sandbox) return stripe;
  return (await assinaturaDoCliente(assinante, stripe, opcoes)).configuracao;
}

/** Estado local cancelado não comprova que a cobrança remota terminou. */
export async function cancelarAntesDeExcluir({ assinante, stripe, buscar = globalThis.fetch }) {
  if (!assinante?.stripe_subscription_id) return { semAssinatura: true };
  const configuracao = await configuracaoDoCliente(assinante, stripe, { buscar });
  const opcoes = { chave: configuracao?.chaveSecreta, subscriptionId: assinante.stripe_subscription_id, buscar };
  const atual = await consultarAssinatura(opcoes);
  if (atual?.id !== assinante.stripe_subscription_id || atual?.livemode !== configuracao?.livemode
    || !assinante.stripe_customer_id || idStripe(atual.customer) !== assinante.stripe_customer_id) {
    throw new ErroDeStripe('Não foi possível confirmar o vínculo da assinatura para cancelar.', { status: 502 });
  }
  if (['canceled', 'incomplete_expired'].includes(atual.status)) return { jaCancelada: true };
  return cancelarAssinatura(opcoes);
}

export function planoDoPreco(id, configuracao) {
  if (configuracao.precosPlus?.includes(id) || configuracao.precosPlusUsd?.includes(id)) return 'plus';
  if (configuracao.precosBasico?.includes(id) || configuracao.precosBasicoUsd?.includes(id)) return 'basico';
  return null;
}

export function moedaDoPreco(id, configuracao) {
  if (configuracao.precosPlusUsd?.includes(id) || configuracao.precosBasicoUsd?.includes(id)) return 'usd';
  return null;
}

function itemDoPlano(itens, objeto, configuracao) {
  if (itens?.has_more !== false || itens.data?.length !== 1) return false;
  const { price, quantity } = itens.data[0];
  const moeda = configuracao.moeda ?? moedaDoPreco(price?.id, configuracao);
  return precoReconhecido(price?.id, configuracao) && quantity === 1
    && (!moeda || (objeto.currency === moeda && price.currency === moeda));
}

function precoReconhecido(id, configuracao) {
  return Boolean(id) && (id === configuracao.priceId || configuracao.precosDeCadastro?.includes(id) === true
    || planoDoPreco(id, configuracao) !== null);
}

export function assinaturaDoPlano(assinatura, configuracao) {
  return assinatura?.livemode === configuracao.livemode && itemDoPlano(assinatura?.items, assinatura, configuracao);
}

/** O evento é um aviso: fatura antiga e empate de created não determinam acesso. */
export async function reconciliarEvento(evento, configuracao, { buscar = globalThis.fetch } = {}) {
  const intencao = interpretarEvento(evento);
  if (evento.livemode !== configuracao.livemode) {
    return { ...intencao, aplicar: false, motivo: 'ambiente do evento diverge da configuração' };
  }
  if (!intencao.aplicar) return intencao;
  const checkout = intencao.tipo.startsWith('checkout.session.');
  const opcoes = { chave: configuracao.chaveSecreta, buscar };
  if (checkout) {
    const sessao = await consultarCheckout({ ...opcoes, id: evento.data?.object?.id });
    if (!checkoutDoPlano(sessao, configuracao) || sessao.id !== evento.data?.object?.id || sessao.status !== 'complete'
      || !['paid', 'no_payment_required'].includes(sessao.payment_status)
      || idStripe(sessao.subscription) !== intencao.subscriptionId
      || idStripe(sessao.customer) !== intencao.customerId) {
      return { ...intencao, aplicar: false, motivo: 'checkout não corresponde ao plano e vínculo configurados' };
    }
    intencao.email = sessao.customer_details?.email ?? sessao.customer_email ?? null;
    intencao.referenciaCheckout = sessao.client_reference_id;
    intencao.idCheckout = sessao.id;
  }
  if (!intencao.subscriptionId || !intencao.customerId) {
    return { ...intencao, aplicar: false, motivo: 'evento sem assinatura ou cliente' };
  }
  const assinatura = await consultarAssinatura({ ...opcoes, subscriptionId: intencao.subscriptionId });
  if (assinatura?.id !== intencao.subscriptionId || idStripe(assinatura.customer) !== intencao.customerId
    || assinatura?.livemode !== configuracao.livemode) {
    return { ...intencao, aplicar: false, motivo: 'assinatura não corresponde ao ambiente e cliente' };
  }
  if (!assinaturaDoPlano(assinatura, configuracao)) {
    // Uma assinatura já vinculada pode ter seu preço alterado no portal ou
    // Dashboard. Ignorar o evento conservaria acesso ao plano abandonado.
    return { ...intencao, estado: 'pendente', estadoAtualDoStripe: true, motivo: 'assinatura fora do plano configurado' };
  }
  return { ...intencao, estado: estadoDeStatus(assinatura.status), estadoAtualDoStripe: true,
    planoStripe: planoDoPreco(assinatura.items.data[0].price.id, configuracao) };
}

export function consultarPreco({ priceId, ...opcoes }) {
  return chamar('/v1/prices/' + encodeURIComponent(priceId) + '?expand%5B%5D=product', { ...opcoes, metodo: 'GET' });
}

const retornoDoCheckout = (origem) => origem + '/?checkout={CHECKOUT_SESSION_ID}';

export function localeDoApp(idioma) {
  if (idioma === 'en-US') return 'en';
  if (idioma === 'pt-BR') return 'pt-BR';
  return null;
}

export function criarClienteDeCadastro({ email, referencia, ...opcoes }) {
  return chamar('/v1/customers', { ...opcoes, idempotencia: 'yfinnance-cliente-cadastro-' + referencia,
    corpo: { email } });
}

export async function criarCheckout({ priceId, origem, referencia, dias, impostoAutomatico, chavePorPreco = false,
  retorno, cancelar, email, cliente, expira, moeda, locale, tentativa, destinosAlternativos = [], ...opcoes }) {
  const pedido = {
    ...opcoes,
    idempotencia: 'yfinnance-cadastro-' + referencia + (chavePorPreco ? '-' + priceId : '')
      + (tentativa ? '-' + tentativa : ''),
    corpo: {
      mode: 'subscription',
      ...(moeda === 'usd' ? { currency: moeda, locale: locale ?? 'en', 'adaptive_pricing[enabled]': 'false' } : {}),
      client_reference_id: referencia,
      'line_items[0][price]': priceId,
      'line_items[0][quantity]': '1',
      'automatic_tax[enabled]': String(impostoAutomatico === true),
      ...(cliente && impostoAutomatico === true ? { 'customer_update[address]': 'auto' } : {}),
      payment_method_collection: 'if_required',
      'subscription_data[trial_period_days]': String(dias),
      'subscription_data[trial_settings][end_behavior][missing_payment_method]': 'cancel',
      success_url: retorno ?? retornoDoCheckout(origem),
      cancel_url: cancelar ?? origem + '/?cadastro=1',
      ...(moeda !== 'usd' && locale ? { locale } : {}),
      ...(cliente ? { customer: cliente } : email ? { customer_email: email } : {}),
      ...(expira ? { expires_at: String(expira) } : {}),
    },
  };
  const enviar = (corpo) => chamar('/v1/checkout/sessions', { ...pedido, corpo });
  try {
    return await enviar(pedido.corpo);
  } catch (falha) {
    if (!falha?.parametrosIdempotentesDivergentes) throw falha;
    // O Stripe já recebeu esta chave. Só repetimos com as URLs antigas e a mesma chave.
    for (const destino of destinosAlternativos) {
      try {
        return await enviar({ ...pedido.corpo, success_url: destino.retorno, cancel_url: destino.cancelar });
      } catch (e) {
        if (!e?.parametrosIdempotentesDivergentes) throw e;
      }
    }
    throw falha;
  }
}

export function consultarCheckout({ id, ...opcoes }) {
  if (!/^cs_(?:test|live)_[A-Za-z0-9]+$/.test(String(id ?? ''))) {
    throw new ErroDeStripe('Sessão de checkout inválida.', { status: 400 });
  }
  return chamar('/v1/checkout/sessions/' + id + '?expand%5B%5D=line_items&expand%5B%5D=subscription', { ...opcoes, metodo: 'GET' });
}

export function expirarCheckout({ id, ...opcoes }) {
  if (!/^cs_(?:test|live)_[A-Za-z0-9]+$/.test(String(id ?? ''))) {
    throw new ErroDeStripe('Sessão de checkout inválida.', { status: 400 });
  }
  return chamar('/v1/checkout/sessions/' + id + '/expire', opcoes);
}

export function checkoutDoPlano(sessao, configuracao) {
  const retorno = configuracao.retorno
    ?? (configuracao.origem ? retornoDoCheckout(configuracao.origem) : null);
  const retornos = [
    retorno,
    ...(configuracao.origensAlternativas ?? []).map(retornoDoCheckout),
    ...(configuracao.retornosAlternativos ?? []),
  ].filter(Boolean);
  return sessao?.livemode === configuracao.livemode && sessao?.mode === 'subscription'
    && (!retornos.length || retornos.includes(sessao.success_url))
    && itemDoPlano(sessao?.line_items, sessao, configuracao);
}

/**
 * Portal de cobrança HOSPEDADO — trocar cartão, ver faturas, cancelar.
 *
 * Existe para que este app nunca precise de tela de cobrança própria. Toda tela
 * de cobrança que não existe é uma superfície de PCI que não existe.
 */
export function criarSessaoDePortal({ chave, customerId, retornoUrl, configuracaoUsd, locale, ...resto } = {}) {
  const idioma = locale ?? (configuracaoUsd ? 'en' : null);
  return chamar('/v1/billing_portal/sessions', {
    chave,
    corpo: { customer: String(customerId ?? ''), return_url: String(retornoUrl ?? ''),
      ...(configuracaoUsd ? { configuration: configuracaoUsd } : {}), ...(idioma ? { locale: idioma } : {}) },
    ...resto,
  });
}

export function consultarConfiguracaoDoPortal({ portalId, ...opcoes }) {
  const rota = '/v1/billing_portal/configurations/' + encodeURIComponent(portalId);
  const expansao = new URLSearchParams({ 'expand[]': 'features.subscription_update.products' });
  return chamar(rota + '?' + expansao, { ...opcoes, metodo: 'GET', versao: VERSAO_PORTAL_TROCA });
}

export function criarSessaoDeTroca({ customerId, retornoUrl, portalId, subscriptionId, itemId, preco, locale, ...opcoes }) {
  return chamar('/v1/billing_portal/sessions', {
    ...opcoes, versao: VERSAO_PORTAL_TROCA,
    corpo: {
      customer: customerId, configuration: portalId, return_url: retornoUrl, locale,
      'flow_data[type]': 'subscription_update_confirm',
      'flow_data[subscription_update_confirm][subscription]': subscriptionId,
      'flow_data[subscription_update_confirm][items][0][id]': itemId,
      'flow_data[subscription_update_confirm][items][0][price]': preco,
      'flow_data[subscription_update_confirm][items][0][quantity]': '1',
      'flow_data[after_completion][type]': 'redirect',
      'flow_data[after_completion][redirect][return_url]': retornoUrl,
    },
  });
}
