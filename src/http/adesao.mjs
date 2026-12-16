import { randomUUID } from 'node:crypto';
import { comCicloTenant } from '../core/ciclo-tenant.mjs';
import * as assinantes from '../core/assinantes.mjs';
import * as stripe from '../integracoes/stripe.mjs';
import { porId } from '../dominio/auth.mjs';
import { opcoesDeTroca } from './troca-plano.mjs';
import { comClienteStripeBloqueado } from '../cobranca.mjs';
import { oferta, origensAlternativasDoCadastro, validarMercado, validarPrecoOfertado } from './cadastro.mjs';

const MARCA = 'yf-adesao-';
const DUAS_HORAS = 2 * 60 * 60;
const erro = (status, mensagem) => Object.assign(new Error(mensagem), { status });
const emailDaSessao = (sessao) => String(sessao.customer_details?.email ?? sessao.customer_email ?? '').trim().toLowerCase();
const configuracaoLive = (ctx) => ({ chave: ctx.stripe.chaveSecreta, buscar: ctx.buscarStripe ?? undefined });

function retorno(origem, tenant) {
  return origem + '/?conta=' + encodeURIComponent(tenant) + '&adesao=1';
}

export function retornoDoPortal(ctx) {
  const { origemCadastro, dominio } = ctx.resolvedor;
  if (!origemCadastro) return `https://${ctx.tenant}.${dominio}/`;
  const url = new URL('/', origemCadastro);
  url.searchParams.set('conta', ctx.tenant);
  url.hash = '/minha-assinatura';
  return url.href;
}

function habilitada(ctx) {
  return Boolean(ctx.stripe?.livemode && ctx.stripe.cadastroLive && ctx.stripe.sandbox
    && ctx.stripe.precosPlus && ctx.resolvedor?.origemCadastro && ctx.registro);
}

async function titular(ctx, usuario) {
  const conta = await assinantes.porTenant(ctx.registro, ctx.tenant);
  const pessoa = usuario?.sub && await porId(ctx.db, usuario.sub);
  if (!conta || !pessoa?.ativo || pessoa.email.toLowerCase() !== conta.email.toLowerCase()) {
    throw erro(403, 'Somente o titular da conta pode fazer a adesão.');
  }
  return { conta, pessoa };
}

function corresponde(conta, tentativa) {
  return conta?.stripe_customer_id === tentativa.cliente_sandbox
    && conta.stripe_subscription_id === tentativa.assinatura_sandbox;
}

function semSuspensao(conta) {
  if (conta.suspenso_em) throw erro(403, 'A conta está suspensa. Fale com o atendimento.');
}

const tentativaDaConta = (db, a) => db.um('select * from adesoes_cobranca where assinante_id=$1', [a.assinante_id]);
const consultar = (ctx, id) => stripe.consultarCheckout({ id, ...configuracaoLive(ctx) });

function urlCheckout(sessao) {
  const url = URL.parse(sessao.url);
  if (url?.origin !== 'https://checkout.stripe.com') throw erro(502, 'O Stripe não retornou o Checkout.');
  return url.href;
}

export async function consultarCobranca({ ctx, req, usuario, query }) {
  let vinculo;
  try {
    vinculo = await stripe.assinaturaDoCliente(ctx.assinante, ctx.stripe, { buscar: ctx.buscarStripe ?? undefined });
  } catch (e) {
    if (!(e instanceof stripe.ErroDeStripe)) throw e;
    return { atual: null, atual_indisponivel: true, pode_aderir: false, pendente: null, oferta: await oferta({ ctx, req }) };
  }
  const { assinatura, configuracao } = vinculo;
  const item = assinatura?.items?.data?.[0];
  const preco = item?.price;
  const atual = assinatura ? {
    teste: !configuracao.livemode, estado: assinatura.status,
    centavos: preco?.unit_amount ?? null, moeda: assinatura.currency ?? preco?.currency ?? null,
    intervalo: preco?.recurring?.interval ?? null, intervalo_total: preco?.recurring?.interval_count ?? null,
    plano: ctx.assinante.plano,
  } : null;
  const pessoa = usuario?.sub && await porId(ctx.db, usuario.sub);
  const podeAderir = Boolean(habilitada(ctx) && atual?.teste && pessoa?.ativo
    && pessoa.email.toLowerCase() === ctx.assinante.email.toLowerCase() && !ctx.assinante.suspenso_em);
  const tentativa = podeAderir ? await tentativaDaConta(ctx.registro, ctx.assinante) : null;
  let pendente = null;
  if (tentativa?.checkout_id && !tentativa.concluida_em) {
    const sessao = await consultar(ctx, tentativa.checkout_id);
    if (sessao.status !== 'expired') pendente = { preco: tentativa.preco_id, estado: sessao.status,
      mercado: stripe.moedaDoPreco(tentativa.preco_id, ctx.stripe) ? 'US' : 'BR' };
  }
  const vinculadoUsd = Boolean(atual && !atual.teste && stripe.moedaDoPreco(preco?.id, configuracao))
    || pendente?.mercado === 'US';
  const mercado = pendente?.mercado ?? (vinculadoUsd ? 'US' : podeAderir ? query?.mercado : undefined);
  const catalogo = await oferta({ ctx, req, query: { mercado } }, { vinculadoUsd });
  const troca = !podeAderir && opcoesDeTroca(ctx.assinante, pessoa, assinatura, configuracao);
  return { atual, pode_aderir: podeAderir, pendente, oferta: catalogo, ...(troca ? { troca } : {}) };
}

export function abrirAdesao({ ctx, usuario, corpo, req }) {
  if (!habilitada(ctx)) throw erro(404, 'A adesão live está indisponível neste ambiente.');
  return comCicloTenant(ctx.tenant, async () => {
    const { conta, pessoa } = await titular(ctx, usuario);
    semSuspensao(conta);
    const { assinatura } = await stripe.assinaturaDoCliente(conta, ctx.stripe, { buscar: ctx.buscarStripe ?? undefined });
    if (!assinatura || assinatura.livemode) throw erro(409, 'Esta conta não tem uma assinatura beta a migrar.');
    const preco = String(corpo?.plano ?? '');
    let tentativa = await tentativaDaConta(ctx.registro, conta);
    if (tentativa?.concluida_em || (tentativa && !corresponde(conta, tentativa))) {
      throw erro(409, 'A assinatura desta conta já foi atualizada.');
    }
    const moeda = stripe.moedaDoPreco(preco, ctx.stripe);
    const mercado = validarMercado(ctx.stripe, corpo?.mercado,
      { vinculadoUsd: Boolean(moeda && tentativa?.preco_id === preco) });
    if ((mercado === 'US') !== (moeda === 'usd')) throw erro(400, 'Selecione um plano disponível neste mercado.');
    if (tentativa?.checkout_id) {
      const sessao = await consultar(ctx, tentativa.checkout_id);
      if (sessao.status === 'complete') throw erro(409, 'O Checkout foi concluído. Confira a confirmação nesta página.');
      if (sessao.status === 'open') {
        if (preco !== tentativa.preco_id) throw erro(409, 'Retome ou encerre o Checkout em andamento antes de escolher outro plano.');
        if (moeda && sessao.currency !== moeda) throw erro(502, 'O Stripe não confirmou a moeda do Checkout.');
        return { url: urlCheckout(sessao) };
      }
      if (sessao.status !== 'expired') throw erro(502, 'O Stripe não confirmou o estado do Checkout.');
      await ctx.registro.executar('delete from adesoes_cobranca where referencia=$1', [tentativa.referencia]);
      tentativa = null;
    }
    if (tentativa && preco !== tentativa.preco_id) throw erro(409, 'Retome a adesão do plano já escolhido.');
    if (!tentativa) validarMercado(ctx.stripe, mercado);
    await validarPrecoOfertado(ctx.stripe, preco, configuracaoLive(ctx), mercado);
    if (!tentativa) {
      const locale = stripe.localeDoApp(req?.headers?.['accept-language'])
        ?? stripe.localeDoApp(pessoa.idioma) ?? 'pt-BR';
      tentativa = await ctx.registro.um(`insert into adesoes_cobranca
        (referencia,assinante_id,preco_id,cliente_sandbox,assinatura_sandbox,criada_em,locale_checkout)
        values ($1,$2,$3,$4,$5,$6,$7) returning *`,
      [randomUUID(), conta.assinante_id, preco, conta.stripe_customer_id, conta.stripe_subscription_id, new Date().toISOString(), locale]);
    }
    const expira = Math.floor(Date.parse(tentativa.criada_em) / 1000) + DUAS_HORAS;
    if (expira <= Math.floor(Date.now() / 1000)) throw erro(409, 'A primeira tentativa ainda precisa ser verificada pelo atendimento.');
    const retornoDaConta = retorno(ctx.resolvedor.origemCadastro, conta.tenant);
    const destinosAlternativos = origensAlternativasDoCadastro(ctx.resolvedor).map((origem) => {
      const url = retorno(origem, conta.tenant);
      return { retorno: url, cancelar: url };
    });
    const sessao = await stripe.criarCheckout({
      ...configuracaoLive(ctx), priceId: tentativa.preco_id, moeda, referencia: MARCA + tentativa.referencia,
      dias: ctx.stripe.diasDeTeste, impostoAutomatico: ctx.stripe.impostoAutomatico,
      email: conta.email, expira, retorno: retornoDaConta, cancelar: retornoDaConta,
      locale: tentativa.locale_checkout, destinosAlternativos,
    });
    if (sessao.status !== 'open' || !/^cs_live_[A-Za-z0-9]+$/.test(sessao.id) || (moeda && sessao.currency !== moeda)) {
      throw erro(502, 'O Stripe não retornou uma sessão live aberta.');
    }
    await ctx.registro.executar('update adesoes_cobranca set checkout_id=$1 where referencia=$2',
      [sessao.id, tentativa.referencia]);
    return { url: urlCheckout(sessao) };
  });
}

export function encerrarAdesao({ ctx, usuario }) {
  if (!habilitada(ctx)) throw erro(404, 'A adesão live está indisponível neste ambiente.');
  return comCicloTenant(ctx.tenant, async () => {
    const { conta } = await titular(ctx, usuario);
    const tentativa = await tentativaDaConta(ctx.registro, conta);
    if (!tentativa) return { encerrada: true };
    if (!corresponde(conta, tentativa) || tentativa.concluida_em || !tentativa.checkout_id) {
      throw erro(409, 'Esta tentativa precisa ser confirmada antes de abrir outro Checkout.');
    }
    let sessao = await consultar(ctx, tentativa.checkout_id);
    if (sessao.status === 'open') sessao = await stripe.expirarCheckout({ id: sessao.id, ...configuracaoLive(ctx) });
    if (sessao.status !== 'expired') throw erro(409, 'O Stripe ainda precisa confirmar esta adesão.');
    await ctx.registro.executar('delete from adesoes_cobranca where referencia=$1', [tentativa.referencia]);
    return { encerrada: true };
  });
}

async function aplicar(ctx, conta, tentativa, sessao) {
  if (tentativa.concluida_em) return { concluida: true };
  if (!corresponde(conta, tentativa)) throw erro(409, 'O vínculo atual da conta mudou.');
  if (sessao.status !== 'complete' || !['paid', 'no_payment_required'].includes(sessao.payment_status)) {
    return { concluida: false };
  }
  const precoDaAdesao = { priceId: tentativa.preco_id, livemode: true,
    moeda: stripe.moedaDoPreco(tentativa.preco_id, ctx.stripe) };
  const destinos = {
    retorno: retorno(ctx.resolvedor.origemCadastro, conta.tenant),
    retornosAlternativos: origensAlternativasDoCadastro(ctx.resolvedor).map((origem) => retorno(origem, conta.tenant)),
  };
  if (sessao.client_reference_id !== MARCA + tentativa.referencia
    || (tentativa.checkout_id && sessao.id !== tentativa.checkout_id)
    || emailDaSessao(sessao) !== conta.email.toLowerCase()
    || typeof sessao.customer !== 'string'
    || !stripe.checkoutDoPlano(sessao, { ...precoDaAdesao, ...destinos })) {
    throw erro(403, 'Este Checkout não corresponde à adesão da conta.');
  }
  const subscriptionId = sessao.subscription?.id;
  const atual = await stripe.consultarAssinatura({ subscriptionId, ...configuracaoLive(ctx) });
  if (atual.id !== subscriptionId || atual.customer !== sessao.customer
    || !stripe.assinaturaDoPlano(atual, precoDaAdesao)
    || !['active', 'trialing'].includes(atual.status)) return { concluida: false };
  const plano = stripe.planoDoPreco(tentativa.preco_id, ctx.stripe);
  if (!plano) throw erro(409, 'O preço não está associado a um plano de adesão.');

  return comClienteStripeBloqueado(ctx.registro, tentativa.cliente_sandbox, async (b) => {
    const vigente = await assinantes.porTenant(b, conta.tenant);
    if (!corresponde(vigente, tentativa)) throw erro(409, 'O vínculo atual da conta mudou.');
    const emUso = await assinantes.porCustomerStripe(b, sessao.customer);
    if (emUso && emUso.assinante_id !== conta.assinante_id) throw erro(409, 'O cliente Stripe já está vinculado.');
    await assinantes.definirEstado(b, conta.tenant, 'ativa', { estadoAtualDoStripe: true,
      stripe: { customerId: sessao.customer, subscriptionId, plano } });
    await b.executar('update adesoes_cobranca set checkout_id=$1, concluida_em=$2 where referencia=$3',
      [sessao.id, new Date().toISOString(), tentativa.referencia]);
    return { concluida: true };
  });
}

export function confirmarAdesao({ ctx, usuario }) {
  if (!habilitada(ctx)) throw erro(404, 'A adesão live está indisponível neste ambiente.');
  return comCicloTenant(ctx.tenant, async () => {
    const { conta } = await titular(ctx, usuario);
    const tentativa = await tentativaDaConta(ctx.registro, conta);
    if (tentativa?.concluida_em) return { concluida: true };
    if (!tentativa?.checkout_id) return { concluida: false };
    return aplicar(ctx, conta, tentativa, await consultar(ctx, tentativa.checkout_id));
  });
}

/** Só recebe eventos depois do HMAC Stripe. O tenant vem da tentativa criada pelo titular. */
export async function tratarEventoAdesao(ctx, configuracao, evento) {
  const sessao = evento.data?.object;
  if (!evento.type?.startsWith('checkout.session.') || !sessao?.client_reference_id?.startsWith?.(MARCA)) return false;
  if (!habilitada(ctx) || configuracao.livemode !== true || evento.livemode !== true
    || !['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(evento.type)) return true;
  const id = sessao.client_reference_id.slice(MARCA.length);
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)) return true;
  const linha = await ctx.registro.um(`select a.tenant from adesoes_cobranca m
    join assinantes a using (assinante_id) where referencia=$1`, [id]);
  if (!linha) return true;
  await comCicloTenant(linha.tenant, async () => {
    const conta = await assinantes.porTenant(ctx.registro, linha.tenant);
    const tentativa = conta && await tentativaDaConta(ctx.registro, conta);
    if (!tentativa || tentativa.referencia !== id || tentativa.concluida_em) return;
    const resultado = await aplicar(ctx, conta, tentativa, await consultar(ctx, sessao.id));
    if (!resultado.concluida) throw erro(503, 'Aguardando a confirmação da adesão.');
  });
  return true;
}

export async function conferirExclusao(ctx, conta) {
  if (!habilitada(ctx)) return;
  const tentativa = await tentativaDaConta(ctx.registro, conta).catch((e) => {
    if (e.code === '42P01') return null;
    throw e;
  });
  if (!tentativa || tentativa.concluida_em) return;
  if (!tentativa.checkout_id) throw erro(409, 'Uma adesão está em verificação. Encerre o Checkout antes de excluir a conta.');
  const sessao = await consultar(ctx, tentativa.checkout_id);
  if (sessao.status !== 'expired') throw erro(409, 'Encerre ou confirme a adesão em Minha assinatura antes de excluir a conta.');
}
