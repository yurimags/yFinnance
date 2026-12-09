import * as assinantes from '../core/assinantes.mjs';
import { porId } from '../dominio/auth.mjs';
import * as stripe from '../integracoes/stripe.mjs';
import { validarPrecoOfertado } from './cadastro.mjs';

const erro = (status, mensagem) => Object.assign(new Error(mensagem), { status });

function titular(conta, pessoa) {
  return Boolean(conta?.email && pessoa?.ativo && pessoa.email?.toLowerCase() === conta.email.toLowerCase());
}

function configuracoesDaMoeda(stripeDoCliente, moeda) {
  const ids = moeda === 'brl' ? [stripeDoCliente?.precosBasico, stripeDoCliente?.precosPlus]
    : moeda === 'usd' ? [stripeDoCliente?.precosBasicoUsd, stripeDoCliente?.precosPlusUsd] : [];
  const portais = stripeDoCliente?.portaisTroca?.[moeda];
  return new Map(ids.flat().map((preco, i) => [preco, portais?.[i]]).filter(([preco, portal]) => preco && portal));
}

export function opcoesDeTroca(conta, pessoa, assinatura, configuracao) {
  if (!conta || conta.suspenso_em || !titular(conta, pessoa)
    || !['active', 'trialing'].includes(assinatura?.status) || assinatura.collection_method !== 'charge_automatically'
    || assinatura.schedule || assinatura.pending_update || assinatura.pause_collection || assinatura.cancel_at || assinatura.cancel_at_period_end
    || !configuracao?.portaisTroca?.[assinatura.currency]
    || !stripe.assinaturaDoPlano(assinatura, configuracao)) return null;

  const item = assinatura.items.data[0];
  if (!/^si_[A-Za-z0-9_]+$/.test(item.id ?? '') || item.price.currency !== assinatura.currency) return null;
  const precoAtual = item.price.id;
  const precos = [...configuracoesDaMoeda(configuracao, assinatura.currency).keys()].filter(preco => preco !== precoAtual);
  return precos.length ? { preco_atual: precoAtual, precos } : null;
}

function permiteConfirmacao(portal, portalId, configuracao, preco, assinatura, precosPermitidos) {
  const recurso = portal?.features?.subscription_update;
  return portal?.id === portalId && portal.active === true && portal.livemode === configuracao.livemode
    && recurso?.enabled === true && recurso.default_allowed_updates?.length === 1
    && recurso.default_allowed_updates[0] === 'price'
    && recurso.proration_behavior === 'create_prorations'
    && (assinatura.status !== 'trialing' || recurso.trial_update_behavior === 'continue_trial')
    && recurso.billing_cycle_anchor !== 'now' && !recurso.schedule_at_period_end?.conditions?.length
    && recurso.products?.some(produto => produto.prices?.includes(preco))
    && recurso.products.every(produto => produto.adjustable_quantity?.enabled !== true
      && produto.prices?.every(id => precosPermitidos.has(id)));
}

export async function abrirTroca({ ctx, usuario, req, corpo }, retornoUrl) {
  if (!ctx.registro || !ctx.stripe?.portaisTroca || !retornoUrl) throw erro(404, 'A troca de plano está indisponível nesta conta.');
  const conta = await assinantes.porTenant(ctx.registro, ctx.tenant);
  const pessoa = usuario?.sub && await porId(ctx.db, usuario.sub);
  if (!titular(conta, pessoa)) throw erro(403, 'Somente o titular da conta pode trocar de plano.');

  const buscar = ctx.buscarStripe ?? undefined;
  const { configuracao, assinatura } = await stripe.assinaturaDoCliente(conta, ctx.stripe, { buscar });
  const troca = opcoesDeTroca(conta, pessoa, assinatura, configuracao);
  if (!troca) throw erro(409, 'Esta assinatura não está disponível para troca de plano.');
  const preco = String(corpo?.plano ?? '');
  if (!troca.precos.includes(preco)) throw erro(400, 'Selecione outro plano disponível para esta assinatura.');

  const portais = configuracoesDaMoeda(configuracao, assinatura.currency);
  const portalId = portais.get(preco);
  const stripeHttp = { chave: configuracao.chaveSecreta, buscar };
  const mercado = assinatura.currency === 'usd' ? 'US' : 'BR';
  await validarPrecoOfertado(configuracao, preco, stripeHttp, mercado);
  const portal = await stripe.consultarConfiguracaoDoPortal({ portalId, ...stripeHttp });
  if (!permiteConfirmacao(portal, portalId, configuracao, preco, assinatura, portais)) {
    throw erro(503, 'O Stripe ainda não está configurado para essa troca de plano.');
  }

  const sessao = await stripe.criarSessaoDeTroca({
    ...stripeHttp, portalId, preco, retornoUrl, customerId: conta.stripe_customer_id,
    subscriptionId: assinatura.id, itemId: assinatura.items.data[0].id,
    locale: stripe.localeDoApp(req.headers['accept-language']) ?? stripe.localeDoApp(pessoa.idioma) ?? 'pt-BR',
  });
  const url = URL.parse(sessao?.url ?? '');
  if (url?.origin !== 'https://billing.stripe.com'
    || sessao.livemode !== configuracao.livemode || sessao.customer !== conta.stripe_customer_id
    || sessao.configuration !== portalId || sessao.return_url !== retornoUrl) {
    throw erro(502, 'O Stripe não retornou uma sessão válida para trocar de plano.');
  }
  return { url: url.href };
}
