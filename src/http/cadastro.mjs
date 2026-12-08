import { createHash, randomBytes } from 'node:crypto';
import * as assinantes from '../core/assinantes.mjs';
import * as auth from '../dominio/auth.mjs';
import { registrarLogin } from '../dominio/uso-admin.mjs';
import * as stripe from '../integracoes/stripe.mjs';
import { recuperarCadastroDoStripe } from '../cobranca.mjs';
import { transacao } from '../core/banco.mjs';
import { cookieDeRefresh, lerCookie, tokensIguais } from './seguranca.mjs';

const COOKIE_CADASTRO = 'yf_cadastro';
const UMA_HORA = 3600;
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

function opcoes({ ctx, req }, { checkout, permitirHostAlternativo = false } = {}) {
  const origem = origemDoCadastro({ ctx, req }, { permitirHostAlternativo });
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

function origemDoCadastro({ ctx, req }, { permitirHostAlternativo = false } = {}) {
  const origem = ctx.resolvedor?.origemCadastro;
  const host = req.headers.host;
  const hostAlternativo = permitirHostAlternativo && ctx.resolvedor?.hostsCadastroAlternativos?.includes(host);
  if (!origem || !ctx.registro || (host !== new URL(origem).host && !hostAlternativo)) {
    throw erro(404, 'cadastro indisponível neste endereço');
  }
  return origem;
}

export function permiteNovoCadastro(principal, plano = principal) {
  return plano === principal && plano?.livemode === (principal?.cadastroLive === true);
}

function cookieCadastro(prova, locale, segundos) {
  const valor = locale ? prova + '.' + locale : prova;
  return COOKIE_CADASTRO + '=' + valor + '; Path=/api/cadastro; HttpOnly; Secure; SameSite=Strict; Max-Age=' + segundos;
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

export async function abrirCheckout({ ctx, req, corpo }) {
  const { plano, ...configuracao } = opcoes({ ctx, req });
  const priceId = String(corpo?.plano ?? '');
  const mercado = validarMercado(plano, corpo?.mercado);
  const esperado = await validarPrecoOfertado(plano, priceId, configuracao, mercado, { legado: true });
  const moeda = mercado === 'US' ? 'usd' : undefined;
  const tentativaAnterior = lerProva(req);
  let prova = tentativaAnterior?.prova ?? randomBytes(32).toString('hex');
  // Repetições precisam manter o payload associado à chave do Stripe. Cookies
  // anteriores à localização conservam o locale padrão que o Stripe recebeu.
  // Reaberturas derivadas do mesmo cookie conservam a escolha nele registrada.
  const locale = tentativaAnterior
    ? tentativaAnterior.locale
    : stripe.localeDoApp(req.headers['accept-language']) ?? 'pt-BR';
  let sessao;

  for (let tentativa = 0; tentativa < 3; tentativa += 1) {
    const criada = await stripe.criarCheckout({
      ...configuracao,
      priceId, moeda,
      cancelar: moeda ? configuracao.origem + '/?cadastro=1&mercado=US' : undefined,
      chavePorPreco: Boolean(esperado),
      referencia: referencia(prova),
      dias: plano.diasDeTeste,
      impostoAutomatico: plano.impostoAutomatico,
      locale,
    });
    // O POST idempotente pode devolver o corpo inicial de uma sessão já encerrada.
    sessao = tentativaAnterior || tentativa > 0
      ? await stripe.consultarCheckout({ ...configuracao, id: criada.id }) : criada;
    if (!['complete', 'expired'].includes(sessao?.status)) break;

    // Reenvios com o mesmo cookie antigo chegam à mesma sessão substituta.
    prova = referencia(`reabrir\0${prova}\0${sessao.id}`);
  }
  if (sessao?.status !== 'open' || (moeda && sessao.currency !== moeda)) {
    throw erro(502, 'Não foi possível abrir o Checkout. Tente novamente.');
  }

  let url;
  try { url = new URL(sessao?.url); } catch { throw erro(502, 'O Stripe não retornou o Checkout.'); }
  if (url.origin !== 'https://checkout.stripe.com') throw erro(502, 'O Stripe não retornou o Checkout.');
  return { url: url.href, __cookie: cookieCadastro(prova, locale, UMA_HORA) };
}

export async function concluir({ ctx, req, corpo }) {
  const { plano, ...configuracao } = opcoes({ ctx, req }, { checkout: corpo?.checkout });
  const prova = lerProva(req)?.prova;
  if (!prova) throw erro(403, 'Reabra o cadastro no navegador em que iniciou o Checkout.');
  auth.validarSenha(corpo?.senha);
  const sessao = await stripe.consultarCheckout({ ...configuracao, id: corpo?.checkout });
  if (!stripe.checkoutDoPlano(sessao, { ...plano, origem: configuracao.origem }) || sessao.status !== 'complete'
    || !['paid', 'no_payment_required'].includes(sessao.payment_status)
    || !tokensIguais(referencia(prova), sessao.client_reference_id)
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
    const email = sessao.customer_details?.email ?? sessao.customer_email;
    const existente = email && (await assinantes.porEmail(ctx.registro, email)
      ?? (await resolverEmailLegado(ctx, email))?.assinante);
    if (existente) {
      throw erro(409, 'Este e-mail já tem uma conta. Entre pela opção “Já tenho uma conta” ou use outro e-mail no cadastro.');
    }
    if (plano === ctx.stripe) {
      conta = await recuperarCadastroDoStripe(ctx.registro, sessao, plano, { buscar: configuracao.buscar });
    }
  }
  if (!conta || conta.stripe_subscription_id !== sessao.subscription.id || !assinantes.temAcesso(conta)) {
    throw erro(409, 'O Stripe ainda está confirmando a assinatura. Tente novamente em instantes.');
  }
  const { preparado } = await ctx.resolvedor.resolver(req.headers.host, conta.tenant);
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
