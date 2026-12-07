import {chamar, interpretarEvento, ErroDeStripe} from './stripe.mjs';

export const TIPOS_RISCO = Object.freeze(['charge.refunded','charge.dispute.created','radar.early_fraud_warning.created']);
const id = v => typeof v === 'string' ? v : v?.id;
const valido = (v,prefixo) => typeof v==='string' && new RegExp('^'+prefixo+'_[A-Za-z0-9_]+$').test(v);

/** Resolve só por recursos Stripe; email e metadata nunca autorizam associação. */
export async function resolverRisco(evento,config,{buscar}={}) {
 const base=interpretarEvento(evento);
 if(!config || typeof config.livemode!=='boolean')throw new ErroDeStripe('Configuração de risco Stripe indisponível.',{status:500});
 if(evento.livemode!==config.livemode)return {...base,ignorar:true,motivo:'ambiente do evento diverge da configuração'};
 const objetoId=evento.data?.object?.id;
 const prefixoObjeto=evento.type==='charge.refunded'?'ch':evento.type==='charge.dispute.created'?'dp':'issfr';
 if(!valido(objetoId,prefixoObjeto))throw new ErroDeStripe('Objeto de risco Stripe inválido.');
 try {
 const get=async(caminho,esperado)=>{
  const o=await chamar(caminho,{chave:config.chaveSecreta,buscar,metodo:'GET'});
  if(o?.id!==esperado || o?.livemode!==config.livemode)throw new ErroDeStripe('Não foi possível confirmar o recurso de risco Stripe.',{status:502});
  return o;
 };
 let chargeId;
 if(evento.type==='charge.refunded')chargeId=objetoId;
 else {
  const prefixo=evento.type==='charge.dispute.created'?'dp':'issfr';
  if(!valido(objetoId,prefixo))throw new ErroDeStripe('Objeto de risco Stripe inválido.');
  const caminho=prefixo==='dp'?'/v1/disputes/':'/v1/radar/early_fraud_warnings/';
  chargeId=id((await get(caminho+encodeURIComponent(objetoId),objetoId)).charge);
 }
 if(!valido(chargeId,'ch'))throw new ErroDeStripe('Cobrança de risco Stripe inválida.');
 const charge=await get('/v1/charges/'+encodeURIComponent(chargeId),chargeId);
 const r={...base,objetoId,chargeId,customerId:id(charge.customer)??null,subscriptionId:null,associacao:'cobrança sem fatura de assinatura'};
 const invoiceId=id(charge.invoice);
 // Grafo Acacia: Charge.invoice → Invoice.subscription. Nunca busca por email.
 if(!invoiceId)return r;
 if(!valido(invoiceId,'in'))throw new ErroDeStripe('Fatura de risco Stripe inválida.');
 const invoice=await get('/v1/invoices/'+encodeURIComponent(invoiceId),invoiceId);
 if(!r.customerId || id(invoice.customer)!==r.customerId)return {...r,associacao:'cliente da fatura diverge da cobrança'};
 const subscriptionId=id(invoice.parent?.subscription_details?.subscription??invoice.subscription);
 if(!subscriptionId)return r;
 if(!valido(subscriptionId,'sub'))throw new ErroDeStripe('Assinatura de risco Stripe inválida.');
 const sub=await get('/v1/subscriptions/'+encodeURIComponent(subscriptionId),subscriptionId);
 if(id(sub.customer)!==r.customerId)return {...r,associacao:'cliente da assinatura diverge da cobrança'};
 return {...r,subscriptionId,associacao:'assinatura Stripe confirmada'};
 } catch(e) {
  // Um segredo sem permissão de leitura não pode fazer o alerta desaparecer.
  // Preserva apenas o ID autenticado do evento; nenhum vínculo é inferido.
  if([403,404].includes(e?.statusDoStripe))return {...base,objetoId,chargeId:null,customerId:null,subscriptionId:null,
   associacao:`Consulta Stripe ${e.statusDoStripe}; conferir objeto no Workbench antes de revisar`};
  throw e;
 }
}
