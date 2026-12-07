import {transacao} from '../core/banco.mjs';
import {resolverRisco} from '../integracoes/stripe-risco.mjs';
import {interpretarEvento} from '../integracoes/stripe.mjs';
import {registrarAdmin} from './auditoria.mjs';
import * as log from '../core/log.mjs';

export async function aplicarRisco(db,evento,{stripe,buscarStripe}={}) {
 const base=interpretarEvento(evento);
 try {
  const resultado=await transacao(db,async b=>{
   const agora=new Date().toISOString();
   await b.executar('insert into stripe_eventos(event_id,tipo,evento_em,aplicado,motivo,processado_em) values($1,$2,$3,0,$4,$5)',[base.id,base.tipo,base.eventoEm,'triagem de risco em processamento',agora]);
   const r=await resolverRisco(evento,stripe,{buscar:buscarStripe??undefined});
   if(r.ignorar){await b.executar('update stripe_eventos set motivo=$1 where event_id=$2',[r.motivo,base.id]);return {...base,novo:true,aplicado:false,tenant:null};}
   let tenant=null;
   if(r.subscriptionId && r.customerId){
    await b.um('select pg_advisory_xact_lock(hashtextextended($1,0))',['stripe-cliente:'+r.customerId]);
    const a=await b.um('select tenant,stripe_customer_id from assinantes where stripe_subscription_id=$1',[r.subscriptionId]);
    if(a?.stripe_customer_id===r.customerId)tenant=a.tenant;
   }
   const associacao=tenant?'vínculo confirmado':(r.associacao==='assinatura Stripe confirmada'?'assinatura sem vínculo local':r.associacao);
   await b.executar(`insert into cobranca_riscos(event_id,tipo,objeto_id,charge_id,customer_id,subscription_id,tenant,associacao,recebido_em)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[base.id,base.tipo,r.objetoId,r.chargeId,r.customerId,r.subscriptionId,tenant,associacao,agora]);
   await b.executar('update stripe_eventos set tenant=$1,motivo=$2 where event_id=$3',[tenant,'risco registrado para revisão operacional',base.id]);
   return {...base,novo:true,aplicado:false,tenant,riscoRegistrado:true};
  });
  if(resultado.riscoRegistrado)log.aviso('cobranca',`risco ${base.tipo} ${base.id} aguardando revisão no painel`);
  return resultado;
 } catch(e){
  if(e?.code==='23505' && e.constraint==='stripe_eventos_pkey')return {...base,novo:false,aplicado:false};
  throw e;
 }
}

const erro=(texto,status=400)=>Object.assign(new Error(texto),{status});
export async function listarRiscos(registro,{estado='pendente',antes,limite=50}={}) {
 if(!['pendente','revisada','todas'].includes(estado))throw erro('Situação de risco inválida.');
 const n=Number(limite);if(!Number.isInteger(n)||n<1||n>100)throw erro('Limite deve ser de 1 a 100.');
 if(antes!==undefined&&!/^[1-9][0-9]{0,17}$/.test(String(antes)))throw erro('Cursor inválido.');
 const riscos=await registro.todos(`select * from cobranca_riscos where ($1='todas' or estado=$1) and ($2::bigint is null or risco_id<$2) order by risco_id desc limit $3`,[estado,antes??null,n+1]);
 const mais=riscos.length>n;const pagina=riscos.slice(0,n);
 return {riscos:pagina,proxima_pagina:mais?pagina.at(-1).risco_id:null};
}
export async function revisarRisco(registro,id,corpo,admin) {
 if(!/^[1-9][0-9]{0,17}$/.test(String(id)))throw erro('Identificador de risco inválido.');
 if(!corpo||Array.isArray(corpo)||Object.keys(corpo).length!==2||typeof corpo.nota!=='string'||corpo.conferido_no_stripe!==true)throw erro('Confirme a conferência no Stripe e informe a nota da revisão.');
 const nota=corpo.nota.trim();if(nota.length<10||nota.length>500)throw erro('A nota deve ter de 10 a 500 caracteres.');
 return transacao(registro,async b=>{
  const antes=await b.um('select * from cobranca_riscos where risco_id=$1 for update',[id]);
  if(!antes)throw erro('Risco não encontrado.',404);
  if(antes.estado==='revisada')return {risco:antes,repetido:true};
  const depois=await b.um("update cobranca_riscos set estado='revisada',nota=$1,admin_id=$2,revisado_em=$3 where risco_id=$4 returning *",[nota,admin.admin_id,new Date().toISOString(),id]);
  await registrarAdmin(b,{adminId:admin.admin_id,adminEmail:admin.email,acao:'revisar_risco_cobranca',alvoTenant:antes.tenant,antes:{risco_id:antes.risco_id,event_id:antes.event_id,estado:antes.estado},depois:{risco_id:depois.risco_id,event_id:depois.event_id,estado:depois.estado,nota},contexto:'Revisão operacional; nenhuma ação financeira ou alteração de acesso automática.'});
  return {risco:depois,repetido:false};
 });
}
