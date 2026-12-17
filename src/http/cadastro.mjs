import { createHash } from 'node:crypto';
import * as assinantes from '../core/assinantes.mjs';
import * as auth from '../dominio/auth.mjs';
import * as confirmacao from '../dominio/confirmacao-email-cadastro.mjs';
import { concluirCadastro as concluirCadastroGoogle } from '../dominio/google-vinculo.mjs';
import { registrarLogin } from '../dominio/uso-admin.mjs';
import * as stripe from '../integracoes/stripe.mjs';
import { recuperarCadastroDoStripe } from '../cobranca.mjs';
import { transacao } from '../core/banco.mjs';
import { cookieDeRefresh, lerCookie, tokensIguais } from './seguranca.mjs';
import { dica as dicaGoogle } from './google.mjs';

const COOKIE_CADASTRO = 'yf_cadastro';
const COOKIE_EMAIL = 'yf_email_cadastro';
const COOKIE_CADASTRO_GOOGLE = '__Host-yf_cadastro_google';
const formatoDaProva = /^([a-f0-9]{64})(?:\.(en|pt-BR))?$/;
const PLANOS_DE_CADASTRO = [
  { nome: 'Mensal', centavos: 1590, intervalo: 'month', total: 1, meses: 1 },
  { nome: 'Trimestral', centavos: 4080, intervalo: 'month', total: 3, meses: 3 },
  { nome: 'Semestral', centavos: 7950, intervalo: 'month', total: 6, meses: 6 },
  { nome: 'Anual', centavos: 15900, intervalo: 'year', total: 1, meses: 12 },
];
const PRECOS_BASICOS = [1190, 3090, 5990, 11290];
const PRECOS_PLUS = [1690, 4490, 8890, 15990];
const PRECOS_BASICOS_USD = [499, 1399, 2599, 4499];
const PRECOS_PLUS_USD = [699, 1899, 3599, 5999];

function catalogo(plano, mercado) {
  const moeda = mercado === 'US' ? 'usd' : 'brl';
  const ofertas = (ids, valores, nivel) => ids.map((id, i) => ({
    ...PLANOS_DE_CADASTRO[i], id, moeda, centavos: valores[i], mensal: valores[0], nivel,
  }));
  if (mercado === 'US') {
    return [...ofertas(plano.precosBasicoUsd, PRECOS_BASICOS_USD, 'basico'),
      ...ofertas(plano.precosPlusUsd, PRECOS_PLUS_USD, 'plus')];
  }
  if (plano.precosPlus && plano.precosBasico) {
    return [...ofertas(plano.precosBasico, PRECOS_BASICOS, 'basico'),
      ...ofertas(plano.precosPlus, PRECOS_PLUS, 'plus')];
  }
  return plano.precosDeCadastro
    ? ofertas(plano.precosDeCadastro, PLANOS_DE_CADASTRO.map((p) => p.centavos), null) : [];
}

function erro(status, mensagem) {
  return Object.assign(new Error(mensagem), { status });
}

export function validarMercado(plano, mercado = 'BR', { vinculadoUsd = false } = {}) {
  if (mercado !== 'BR' && mercado !== 'US') throw erro(400, 'Selecione um mercado disponível.');
  if (mercado === 'US' && (!plano.precosBasicoUsd || !plano.precosPlusUsd || (!plano.ofertaUsd && !vinculadoUsd))) {
    throw erro(404, 'A oferta dos Estados Unidos está indisponível.');
  }
  return mercado;
}

function opcoes({ ctx, req }, { checkout, permitirHostAlternativo, preservarSessao } = {}) {
  const origem = origemDoCadastro({ ctx, req }, { permitirHostAlternativo, preservarSessao });
  const principal = ctx.stripe;
  const id = typeof checkout === 'string' ? checkout : '';
  // Uma sessão sandbox antiga ainda pode concluir para uma conta já registrada.
  const retornoSandbox = id.startsWith('cs_test_') && principal?.livemode === true
    && principal.sandbox?.livemode === false;
  const plano = retornoSandbox ? principal.sandbox : principal;
  if (!retornoSandbox && !permiteNovoCadastro(principal)) {
    throw erro(503, 'Cadastro indisponível no momento.');
  }
  if ((id.startsWith('cs_live_') && !plano.livemode) || (id.startsWith('cs_test_') && plano.livemode)) {
    throw erro(403, 'Não foi possível confirmar o Checkout desta conta.');
  }
  return { plano, origem, chave: plano.chaveSecreta, buscar: ctx.buscarStripe ?? undefined };
}

export function origensAlternativasDoCadastro(resolvedor) {
  return resolvedor?.origemCadastro
    ? (resolvedor.hostsCadastroAlternativos ?? []).map((host) => 'https://' + host)
    : [];
}

function origensDeCadastro(resolvedor) {
  return [resolvedor.origemCadastro, ...origensAlternativasDoCadastro(resolvedor)];
}

function origemDoCadastro({ ctx, req }, { preservarSessao = false, permitirHostAlternativo = preservarSessao } = {}) {
  const origem = ctx.resolvedor?.origemCadastro;
  const host = req.headers.host;
  const hostAlternativo = permitirHostAlternativo && ctx.resolvedor?.hostsCadastroAlternativos?.includes(host);
  if (!origem || !ctx.registro || (host !== new URL(origem).host && !hostAlternativo)) {
    throw erro(404, 'cadastro indisponível neste endereço');
  }
  // A prova e o cookie de Checkout permanecem no navegador e host originais.
  if (preservarSessao && hostAlternativo && host !== new URL(origem).host) return 'https://' + host;
  return origem;
}

export function permiteNovoCadastro(principal, plano = principal) {
  return plano === principal && plano?.livemode === (principal?.cadastroLive === true);
}

function cookieEmail(prova, segundos = confirmacao.VALIDADE_DA_PROVA_SEGUNDOS) {
  return COOKIE_EMAIL + '=' + prova + '; Path=/api/cadastro; HttpOnly; Secure; SameSite=Strict; Max-Age='
    + segundos;
}

function cookieCadastroGoogle(prova, segundos = confirmacao.VALIDADE_DA_PROVA_SEGUNDOS) {
  return COOKIE_CADASTRO_GOOGLE + '=' + prova + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + segundos;
}

async function provaDoCadastro(ctx, req) {
  const provaGoogle = lerCookie(req, COOKIE_CADASTRO_GOOGLE);
  const google = await confirmacao.porProva(ctx.registro, provaGoogle, agora(ctx), true);
  if (google) return { prova: provaGoogle, cadastro: google };
  const prova = lerCookie(req, COOKIE_EMAIL);
  return { prova, cadastro: await confirmacao.porProva(ctx.registro, prova, agora(ctx)) };
}

function lerProva(req) {
  try {
    const partes = formatoDaProva.exec(lerCookie(req, COOKIE_CADASTRO) ?? '');
    return partes ? { prova: partes[1], locale: partes[2] } : null;
  } catch {
    return null;
  }
}

const referencia = (prova) => createHash('sha256').update(prova).digest('hex');

export async function resolverEmailLegado(ctx, email) {
  const tenant = ctx.resolvedor?.assinanteLegado;
  if (!tenant || !email) return null;
  let resolvido;
  try {
    resolvido = await ctx.resolvedor.resolver(null, tenant);
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
  return await auth.porEmail(resolvido.preparado.db, email) ? resolvido : null;
}

function sessaoDoApp(req, conta, usuario, preparado) {
  return auth.abrirSessao(preparado.db, usuario, {
    tenant: conta.tenant,
    userAgent: req.headers['user-agent'] ?? '',
    ip: req.socket?.remoteAddress ?? '',
  });
}

function respostaDaSessao(ctx, conta, sessao) {
  return {
    destino: '/?conta=' + conta.tenant,
    __cookie: cookieDeRefresh(sessao.refresh.token, {
      segundos: auth.REFRESH_DIAS * 86400,
      seguro: ctx.cookieSeguro,
      caminho: '/api/t/' + conta.tenant + '/auth',
    }),
  };
}

function dadosDoPreco(preco, plano) {
  if (!preco?.active || preco.livemode !== plano.livemode || !preco.recurring
    || !Number.isSafeInteger(preco.unit_amount) || preco.unit_amount <= 0
    || typeof preco.product?.name !== 'string' || preco.product.active !== true) {
    throw erro(503, 'O plano de assinatura está indisponível.');
  }
  return {
    id: preco.id,
    nome: preco.product.name,
    descricao: preco.product.description ?? '',
    centavos: preco.unit_amount,
    moeda: preco.currency,
    intervalo: preco.recurring.interval,
    intervalo_total: preco.recurring.interval_count,
  };
}

function conferirPrecoDeCadastro(preco, plano, esperado) {
  const dados = dadosDoPreco(preco, plano);
  if (dados.id !== esperado.id || dados.moeda !== esperado.moeda
    || dados.centavos !== esperado.centavos || dados.intervalo !== esperado.intervalo
    || dados.intervalo_total !== esperado.total || preco.recurring.usage_type !== 'licensed'
    || typeof preco.product.id !== 'string') {
    throw erro(503, 'O plano de assinatura está indisponível.');
  }
  return { ...dados, nome: esperado.nome, ...(esperado.nivel ? { nivel: esperado.nivel } : {}),
    economia_centavos: esperado.mensal * esperado.meses - dados.centavos,
    mensal_equivalente_centavos: dados.centavos / esperado.meses };
}

export async function ofertaPublica(args) {
  const dica = dicaGoogle(args);
  try {
    return { ...await oferta(args), ...dica, ...(dica.google_disponivel ? { google_cadastro_disponivel: true } : {}) };
  } catch (falha) {
    if (!dica.google_disponivel || ![502, 503].includes(falha.status)) throw falha;
    return { cadastro_disponivel: false, ...dica };
  }
}

export async function oferta({ ctx, req, query }, { vinculadoUsd = false } = {}) {
  const { plano, ...configuracao } = opcoes({ ctx, req }, { permitirHostAlternativo: true });
  const mercado = validarMercado(plano, query?.mercado, { vinculadoUsd });
  const base = { dias_de_teste: plano.diasDeTeste, teste: plano.livemode === false, mercado,
    mercados: plano.ofertaUsd ? ['BR', 'US'] : [mercado] };
  // A sessão de Checkout e seu cookie começam na mesma origem para a qual o Stripe retorna.
  if (req.headers.host !== new URL(configuracao.origem).host) base.url_cadastro = configuracao.origem + '/?cadastro=1';
  const esperados = catalogo(plano, mercado);
  if (!esperados.length) {
    const preco = await stripe.consultarPreco({ ...configuracao, priceId: plano.priceId });
    return { plano: dadosDoPreco(preco, plano), ...base };
  }
  const precos = await Promise.all(esperados.map(({ id: priceId }) =>
    stripe.consultarPreco({ ...configuracao, priceId })));
  const planos = precos.map((preco, i) => conferirPrecoDeCadastro(preco, plano, esperados[i]));
  return { planos, ...base };
}

export async function validarPrecoOfertado(plano, priceId, configuracao, mercado, { legado = false } = {}) {
  const esperados = catalogo(plano, mercado);
  if (legado && !esperados.length && priceId === plano.priceId) return null;
  const esperado = esperados.find((item) => item.id === priceId);
  if (!esperado) throw erro(400, 'Selecione um plano disponível.');
  return conferirPrecoDeCadastro(await stripe.consultarPreco({ ...configuracao, priceId }), plano, esperado);
}

const agora = (ctx) => ctx.agoraEmailCadastro?.() ?? new Date();

function resumoDaConfirmacao(cadastro) {
  if (!cadastro) return { confirmado: false };
  return { confirmado: true, plano: cadastro.plano, mercado: cadastro.mercado,
    ...(cadastro.sub_indice ? { metodo: 'google' } : {}) };
}

export async function estadoEmail({ ctx, req }) {
  origemDoCadastro({ ctx, req }, { preservarSessao: true });
  return resumoDaConfirmacao((await provaDoCadastro(ctx, req)).cadastro);
}

function escolhaDoCadastro({ req, corpo }, plano) {
  const mercado = validarMercado(plano, corpo?.mercado);
  const priceId = corpo?.plano;
  const ofertas = catalogo(plano, mercado);
  if (!(ofertas.length ? ofertas.some(({ id }) => id === priceId) : priceId === plano.priceId && priceId)) {
    throw erro(400, 'Selecione um plano disponível.');
  }
  const idioma = req.headers['accept-language'] === 'en-US' ? 'en-US' : 'pt-BR';
  return { plano: priceId, mercado, idioma };
}

export function escolhaCadastroGoogle(args) {
  const { plano } = opcoes(args);
  return escolhaDoCadastro(args, plano);
}

export async function confirmarIdentidadeGoogle({ ctx, req }, estado, { email, sub }) {
  if (!email) return { estado: 'cadastro-email', mercado: estado.cadastro_mercado };
  const { plano } = opcoes({ ctx, req });
  const escolha = escolhaDoCadastro({ req, corpo: { plano: estado.cadastro_plano, mercado: estado.cadastro_mercado } }, plano);
  const instante = agora(ctx);
  const contaLegada = await resolverEmailLegado(ctx, email);
  await confirmacao.expurgarAbandonados(ctx.registro, instante);
  const confirmada = await confirmacao.reservarCadastroGoogle(ctx.registro, {
    ...escolha, idioma: estado.cadastro_idioma, email, sub, agora: instante,
    verificarConta: async (db, cadastro) => {
      const existente = await assinantes.porEmail(db, email);
      return Boolean(contaLegada || (existente
        && (!cadastro?.stripe_cliente || existente.stripe_customer_id !== cadastro.stripe_cliente)));
    },
  });
  return confirmada ? {
    estado: 'cadastro-ok', mercado: confirmada.mercado,
    cookies: [cookieCadastroGoogle(confirmada.prova), cookieEmail('', 0)],
  } : { estado: 'cadastro-existente', mercado: escolha.mercado };
}

export async function solicitarEmail(args) {
  const { ctx, req, corpo } = args;
  const { plano, origem } = opcoes(args);
  if (!ctx.enviarEmailCadastro) throw erro(503, 'O envio de e-mail está indisponível no momento.');
  const email = confirmacao.normalizarEmail(corpo?.email);
  if (email.length > 254 || !/^[^@\s<>,;"]+@[^@\s<>,;"]+\.[^@\s<>,;"]+$/.test(email)) {
    throw erro(400, 'Informe um e-mail válido.');
  }
  const escolha = escolhaDoCadastro(args, plano);
  const instante = agora(ctx);
  const contaLegada = await resolverEmailLegado(ctx, email);
  await confirmacao.expurgarAbandonados(ctx.registro, instante);
  const envio = await confirmacao.reservarEnvio(ctx.registro, {
    ...escolha, email, agora: instante,
    verificarConta: async (b, cadastro) => {
      const existente = await assinantes.porEmail(b, email);
      if (existente) return !cadastro?.stripe_cliente || cadastro.stripe_cliente !== existente.stripe_customer_id;
      return Boolean(contaLegada);
    },
  });

  if (envio) {
    const url = new URL('/?cadastro=1', origem);
    url.hash = 'confirmar-email=' + envio.token;
    try {
      await ctx.enviarEmailCadastro({ email, url: url.href, idioma: envio.idioma,
        idempotencia: 'cadastro-' + referencia(envio.token) });
    } catch (falha) {
      if (falha?.entregaRecusada) await confirmacao.restaurarTokenAnterior(ctx.registro, envio);
      throw erro(503, 'Não foi possível enviar o e-mail agora. Tente novamente em instantes.');
    }
  }
  return { enviado: true };
}

export async function confirmarEmail({ ctx, req, corpo }) {
  origemDoCadastro({ ctx, req }, { preservarSessao: true });
  const confirmada = await confirmacao.consumirToken(ctx.registro, corpo?.token, agora(ctx));
  if (!confirmada) throw erro(400, 'Este link é inválido ou expirou. Solicite outro e-mail.');
  const cookie = cookieEmail(confirmada.prova);
  return { ...resumoDaConfirmacao(confirmada.cadastro),
    __cookie: lerCookie(req, COOKIE_CADASTRO_GOOGLE) ? [cookie, cookieCadastroGoogle('', 0)] : cookie };
}

export async function abrirCheckout({ ctx, req }) {
  origemDoCadastro({ ctx, req }, { preservarSessao: true });
  const { prova, cadastro: confirmada } = await provaDoCadastro(ctx, req);
  const { plano, ...configuracao } = opcoes({ ctx, req }, { preservarSessao: Boolean(prova) });
  if (!confirmada) throw erro(403, 'Confirme seu e-mail antes de continuar para o Checkout.');
  const contaLegada = await resolverEmailLegado(ctx, confirmada.email);

  const comProva = (executar) => confirmacao.comProvaBloqueada(
    ctx.registro, prova, agora(ctx), executar, Boolean(confirmada.sub_indice),
  );
  const cadastro = await comProva(async (b, atual) => {
    const vinculado = await assinantes.porEmail(b, atual.email);
    if (contaLegada || (vinculado && (!atual.stripe_cliente || vinculado.stripe_customer_id !== atual.stripe_cliente))) {
      throw erro(409, 'Este e-mail já tem uma conta. Entre pela opção “Já tenho uma conta” ou use outro e-mail no cadastro.');
    }
    if (atual.stripe_live === null) {
      await b.executar('update confirmacoes_email_cadastro set stripe_live = $2 where id = $1', [atual.id, plano.livemode]);
    } else if (atual.stripe_live !== plano.livemode) {
      throw erro(409, 'Não foi possível confirmar o Checkout desta conta.');
    }
    return atual;
  });

  const referencia = confirmacao.referenciaCheckout(cadastro.id);
  let cliente = cadastro.stripe_cliente;
  let sessao = cadastro.checkout_id ? await stripe.consultarCheckout({ ...configuracao, id: cadastro.checkout_id }) : null;
  const sessaoConfere = (s) => s?.client_reference_id === referencia && s.customer === cliente;
  if (sessao && (!sessaoConfere(sessao) || sessao.id !== cadastro.checkout_id)) {
    throw erro(502, 'Não foi possível abrir o Checkout. Tente novamente.');
  }

  if (!sessao || sessao.status === 'expired') {
    const mercado = validarMercado(plano, cadastro.mercado);
    const priceId = cadastro.plano;
    const esperado = await validarPrecoOfertado(plano, priceId, configuracao, mercado, { legado: true });
    const moeda = mercado === 'US' ? 'usd' : undefined;
    const cancelar = (origem) => origem + '/?cadastro=1' + (moeda ? '&mercado=US' : '');
    const destinosAlternativos = origensDeCadastro(ctx.resolvedor)
      .filter((origem) => origem !== configuracao.origem)
      .map((origem) => ({ retorno: origem + '/?checkout={CHECKOUT_SESSION_ID}', cancelar: cancelar(origem) }));
    if (!cliente) {
      const criado = await stripe.criarClienteDeCadastro({ ...configuracao, email: cadastro.email, referencia });
      if (!/^cus_[A-Za-z0-9]+$/.test(criado?.id ?? '') || criado.livemode !== plano.livemode
          || confirmacao.normalizarEmail(criado.email) !== cadastro.email) {
        throw erro(502, 'Não foi possível abrir o Checkout. Tente novamente.');
      }
      cliente = await comProva(async (b, atual) => {
        if (atual.stripe_cliente) return atual.stripe_cliente;
        await b.executar('update confirmacoes_email_cadastro set stripe_cliente = $2 where id = $1', [atual.id, criado.id]);
        return criado.id;
      });
    }

    for (let tentativa = 0; tentativa < 3; tentativa += 1) {
      const criada = await stripe.criarCheckout({
        ...configuracao, priceId, moeda, cliente, referencia, tentativa: sessao?.id,
        cancelar: cancelar(configuracao.origem), destinosAlternativos,
        chavePorPreco: Boolean(esperado), dias: plano.diasDeTeste,
        impostoAutomatico: plano.impostoAutomatico, locale: stripe.localeDoApp(cadastro.idioma),
      });
      // Também consulta quando a resposta original se perdeu e o POST é uma reentrega.
      sessao = await stripe.consultarCheckout({ ...configuracao, id: criada?.id });
      if (!sessaoConfere(sessao) || sessao.status !== 'expired') break;
    }
  }

  if (!/^cs_(?:test|live)_[A-Za-z0-9]+$/.test(sessao?.id ?? '') || !sessaoConfere(sessao)
      || (cadastro.mercado === 'US' && sessao.currency !== 'usd')) {
    throw erro(502, 'Não foi possível abrir o Checkout. Tente novamente.');
  }

  let retorno;
  if (sessao.status === 'complete') {
    retorno = { destino: '/?checkout=' + sessao.id };
  } else {
    if (sessao.status !== 'open') throw erro(502, 'Não foi possível abrir o Checkout. Tente novamente.');
    let url;
    try { url = new URL(sessao.url); } catch { throw erro(502, 'O Stripe não retornou o Checkout.'); }
    if (url.origin !== 'https://checkout.stripe.com') throw erro(502, 'O Stripe não retornou o Checkout.');
    retorno = { url: url.href };
  }

  await comProva(async (b, atual) => {
    if (atual.checkout_id === sessao.id) return;
    if (atual.checkout_id !== cadastro.checkout_id) {
      throw erro(409, 'O Checkout mudou. Tente novamente para continuar.');
    }
    await b.executar('update confirmacoes_email_cadastro set checkout_id = $2 where id = $1', [atual.id, sessao.id]);
  });
  return retorno;
}

export async function concluir({ ctx, req, corpo }) {
  origemDoCadastro({ ctx, req }, { preservarSessao: true });
  const provaLegada = lerProva(req)?.prova;
  const { prova, cadastro: confirmado } = await provaDoCadastro(ctx, req);
  const { plano, ...configuracao } = opcoes({ ctx, req }, {
    checkout: corpo?.checkout, preservarSessao: Boolean(prova || provaLegada),
  });
  if (!confirmado && !provaLegada) throw erro(403, 'Reabra o cadastro no navegador em que iniciou o Checkout.');
  if (!confirmado?.sub_indice) auth.validarSenha(corpo?.senha);
  const sessao = await stripe.consultarCheckout({ ...configuracao, id: corpo?.checkout });
  const email = sessao?.customer_details?.email ?? sessao?.customer_email;
  const vinculo = await confirmacao.validarVinculoCheckout(ctx.registro, {
    referencia: sessao?.client_reference_id, cliente: sessao?.customer, checkout: sessao?.id,
    email, livemode: sessao?.livemode,
  });
  const provaConfere = vinculo === undefined
    ? !confirmado?.sub_indice && provaLegada && tokensIguais(referencia(provaLegada), sessao?.client_reference_id)
    : vinculo && confirmado?.id === vinculo.id && confirmado.prova_hash === vinculo.prova_hash;
  const origens = { origem: ctx.resolvedor.origemCadastro,
    origensAlternativas: origensAlternativasDoCadastro(ctx.resolvedor) };
  if (!stripe.checkoutDoPlano(sessao, { ...plano, ...origens }) || sessao.status !== 'complete'
    || !['paid', 'no_payment_required'].includes(sessao.payment_status)
    || !provaConfere
    || !['active', 'trialing'].includes(sessao?.subscription?.status)
    || ((plano.precosDeCadastro || plano.precosPlus) && !stripe.assinaturaDoPlano(sessao.subscription, {
      priceId: sessao.line_items.data[0].price.id, livemode: plano.livemode,
      moeda: stripe.moedaDoPreco(sessao.line_items.data[0].price.id, plano),
    }))
    || typeof sessao.customer !== 'string') {
    throw erro(403, 'Não foi possível confirmar o Checkout desta conta.');
  }
  let conta = await assinantes.porCustomerStripe(ctx.registro, sessao.customer);
  if (!conta) {
    const existente = email && (await assinantes.porEmail(ctx.registro, email)
      ?? (await resolverEmailLegado(ctx, email))?.assinante);
    if (existente) {
      throw erro(409, 'Este e-mail já tem uma conta. Entre pela opção “Já tenho uma conta” ou use outro e-mail no cadastro.');
    }
    if (plano === ctx.stripe) {
      conta = await recuperarCadastroDoStripe(ctx.registro, sessao, plano, { buscar: configuracao.buscar });
    }
  }
  if (!conta || (vinculo && conta.email !== vinculo.email)
      || conta.stripe_subscription_id !== sessao.subscription.id || !assinantes.temAcesso(conta)) {
    throw erro(409, 'O Stripe ainda está confirmando a assinatura. Tente novamente em instantes.');
  }
  const resolvido = await ctx.resolvedor.resolver(req.headers.host, conta.tenant);
  if (confirmado?.sub_indice) {
    const sessaoApp = await concluirCadastroGoogle(ctx.registro, resolvido, conta.assinante_id, {
      nome: corpo?.nome ?? '',
      comprovar: (db, atualizada, executar) => confirmacao.comProvaBloqueada(db, prova, agora(ctx), (b, atual) => {
        if (atual.id !== vinculo?.id || atual.email !== atualizada.email
          || atual.stripe_cliente !== atualizada.stripe_customer_id || atual.stripe_cliente !== sessao.customer
          || atualizada.stripe_subscription_id !== sessao.subscription.id || atual.checkout_id !== sessao.id
          || atual.stripe_live !== sessao.livemode) {
          throw erro(403, 'Não foi possível confirmar o Checkout desta conta.');
        }
        return executar(b, atual);
      }, true),
      metadados: { userAgent: req.headers['user-agent'] ?? '', ip: req.socket?.remoteAddress ?? '' },
    });
    await registrarLogin(ctx.registro, conta);
    const resposta = respostaDaSessao(ctx, conta, sessaoApp);
    return { ...resposta, __cookie: [resposta.__cookie, cookieCadastroGoogle('', 0)] };
  }
  const { preparado } = resolvido;
  const primeiraSessao = await transacao(preparado.db, async (b) => {
    await b.um('select pg_advisory_xact_lock(hashtextextended($1, 0))', ['cadastro-dono']);
    if (await auth.porEmail(b, conta.email)) return null;
    const novo = await auth.registrar_(b, { email: conta.email, senha: corpo.senha, nome: corpo.nome ?? '' });
    const usuario = await auth.porEmail(b, novo.email);
    return sessaoDoApp(req, conta, usuario, { db: b });
  });
  // A resposta pode ter se perdido depois do commit. A reentrega autentica a
  // senha já gravada; o cookie de Checkout nunca permite substituir essa senha.
  // Autenticação fora da transação acima preserva o contador de senha errada.
  const sessaoApp = primeiraSessao ?? await sessaoDoApp(req, conta,
    await auth.autenticar(preparado.db, { email: conta.email, senha: corpo.senha }), preparado);
  await registrarLogin(ctx.registro, conta);
  return respostaDaSessao(ctx, conta, sessaoApp);
}

export async function entrar({ ctx, req, corpo }) {
  origemDoCadastro({ ctx, req }, { permitirHostAlternativo: true });
  const email = String(corpo?.email ?? '').trim().toLowerCase();
  const senha = String(corpo?.senha ?? '');
  if (!email || email.length > 254 || senha.length < 1 || senha.length > 256) {
    throw erro(401, 'E-mail ou senha incorretos.');
  }
  const conta = await assinantes.porEmail(ctx.registro, email);
  const resolvido = conta ? await ctx.resolvedor.resolver(req.headers.host, conta.tenant)
    : await resolverEmailLegado(ctx, email);
  if (!resolvido) {
    auth.derivar(senha, 'sal-inexistente-para-igualar-o-tempo');
    throw erro(401, 'E-mail ou senha incorretos.');
  }
  const { assinante, preparado } = resolvido;
  const usuario = await auth.autenticar(preparado.db, { email, senha });
  const sessao = await sessaoDoApp(req, assinante, usuario, preparado);
  await registrarLogin(ctx.registro, assinante);
  return respostaDaSessao(ctx, assinante, sessao);
}
