import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {criarServidor, escutar, fecharTudo, ENDERECO} from '../src/app.mjs';
import {HOSPEDADO} from '../src/core/modo.mjs';
import {assinar} from '../src/integracoes/stripe.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import * as admins from '../src/dominio/admin.mjs';
import {registroMigrado, prepararDeTeste, fecharBanco} from './ajuda.mjs';
import {transacao} from '../src/core/banco.mjs';

const HOST='risco.exemplo.test', SECRET='whsec_risco_ficticio';
let registro,base,server,port,token,conta,ctx;
const objetos=new Map(); const falhasRemotas=new Map(); let chamadas=[];
function pedir(path,{method='GET',body,admin=true,assinatura,host=HOST,origin=true}={}) {
 return new Promise((resolve,reject)=>{
  const raw=body===undefined?null:Buffer.from(typeof body==='string'?body:JSON.stringify(body));
  const headers={Host:host}; if(origin)headers.Origin='https://'+host;
  if(admin&&token)headers.Authorization='Bearer '+token;
  if(raw){headers['Content-Type']='application/json';headers['Content-Length']=raw.length;}
  if(assinatura)headers['Stripe-Signature']=assinatura;
  const req=http.request({host:ENDERECO,port,path,method,headers},res=>{let s='';res.on('data',x=>s+=x);res.on('end',()=>resolve({status:res.statusCode,json:JSON.parse(s),text:s}));});
  req.on('error',reject);if(raw)req.write(raw);req.end();
 });
}
before(async()=>{
 assert.equal(new URL(process.env.DATABASE_URL).hostname,'127.0.0.1');
 registro=await registroMigrado();base=await prepararDeTeste();
 conta=await assinantes.criar(registro,{email:'risco-sintetico@example.invalid',estado:'ativa'});
 await registro.executar('update assinantes set stripe_customer_id=$1,stripe_subscription_id=$2 where tenant=$3',['cus_risco','sub_risco',conta.tenant]);
 objetos.set('/v1/charges/ch_risco',{id:'ch_risco',livemode:false,customer:'cus_risco',invoice:'in_risco',amount:1990,amount_refunded:990,refunded:false});
 objetos.set('/v1/invoices/in_risco',{id:'in_risco',livemode:false,customer:'cus_risco',subscription:'sub_risco'});
 objetos.set('/v1/subscriptions/sub_risco',{id:'sub_risco',livemode:false,customer:'cus_risco',status:'active'});
 const criado=criarServidor(base,{modo:HOSPEDADO,hosts:[HOST],segredoProvisionamento:'r'.repeat(32),registro,
  stripe:{webhookSecret:SECRET,chaveSecreta:'rk_test_ficticia',priceId:'price_risco',livemode:false},
  buscarStripe:async(url,opts)=>{chamadas.push({url,method:opts.method});assert.equal(opts.method,'GET');const path=new URL(url).pathname;const falha=falhasRemotas.get(path);if(falha)return Response.json({error:{message:'detalhe não deve ser persistido'}},{status:falha});const o=objetos.get(path);return o?Response.json(o):Response.json({error:{message:'indisponivel'}},{status:503});}});
 server=criado.servidor;ctx=criado.ctx;port=await escutar(server,0);ctx.porta=port;
 const a=await admins.criar(registro,{email:'operador-risco@example.invalid',senhaHash:admins.formatarHash('senha-risco-ficticia-123')});
 token=(await admins.abrirSessao(registro,a)).token;
});
after(async()=>{await fecharBanco(registro);await fecharTudo(server,base.db);});
let seq=0;
function evento(type,object,extra={}){return{id:'evt_risco'+(++seq),created:Math.floor(Date.now()/1000),livemode:false,type,data:{object},...extra};}
async function enviar(e){const raw=JSON.stringify(e);return pedir('/api/stripe/webhook',{method:'POST',body:raw,admin:false,origin:false,assinatura:assinar(Buffer.from(raw),SECRET)});}

test('risco assinado entra na fila operacional sem alterar assinatura ou mover dinheiro',async()=>{
 const antes=await assinantes.porTenant(registro,conta.tenant);
 const e=evento('charge.refunded',{id:'ch_risco',customer:'cus_risco',customer_email:'outro@example.invalid'});
 assert.equal((await enviar(e)).status,200);
 const r=await pedir('/api/admin/cobranca/riscos');assert.equal(r.status,200,r.text);
 const risco=r.json.riscos.find(x=>x.event_id===e.id);assert.ok(risco,'evento não chegou à fila');
 assert.equal(risco.tenant,conta.tenant);assert.equal(risco.estado,'pendente');assert.equal(risco.charge_id,'ch_risco');
 assert.deepEqual(await assinantes.porTenant(registro,conta.tenant),antes);
 assert.ok(chamadas.length>=3);assert.ok(chamadas.every(x=>x.method==='GET'));
 assert.doesNotMatch(r.text,/customer_email|outro@example|senha|token_hash/);
});

test('disputa e aviso de fraude resolvem pelo Charge, nunca pelo email ou metadata',async()=>{
 for(const [type,id,path] of [['charge.dispute.created','dp_risco','/v1/disputes/dp_risco'],['radar.early_fraud_warning.created','issfr_risco','/v1/radar/early_fraud_warnings/issfr_risco']]){
  objetos.set(path,{id,livemode:false,charge:'ch_risco'});
  const e=evento(type,{id,charge:'ch_alheio',metadata:{tenant:'alheio'},customer_email:'risco-sintetico@example.invalid'});
  assert.equal((await enviar(e)).status,200);
  const fila=(await pedir('/api/admin/cobranca/riscos')).json.riscos;
  assert.equal(fila.find(r=>r.event_id===e.id).tenant,conta.tenant);
 }
});

test('replay simultâneo e resolução concorrente geram uma ocorrência e uma trilha',async()=>{
 const e=evento('charge.refunded',{id:'ch_risco'});
 const respostas=await Promise.all([enviar(e),enviar(e)]);assert.deepEqual(respostas.map(r=>r.status),[200,200]);
 const riscos=(await pedir('/api/admin/cobranca/riscos')).json.riscos.filter(x=>x.event_id===e.id);assert.equal(riscos.length,1);
 const id=riscos[0].risco_id;
 const url='/api/admin/cobranca/riscos/'+id+'/resolver';
 assert.equal((await pedir(url,{method:'POST',body:{nota:'curta'}})).status,400);
 const antes=await assinantes.porTenant(registro,conta.tenant);
 const rev=await Promise.all([pedir(url,{method:'POST',body:{nota:'Revisado no Dashboard sem ação automática.',conferido_no_stripe:true}}),pedir(url,{method:'POST',body:{nota:'Revisado no Dashboard sem ação automática.',conferido_no_stripe:true}})]);
 assert.ok(rev.every(r=>r.status===200));assert.equal(rev.filter(r=>r.json.repetido).length,1);
 const trilha=await registro.todos("select antes,depois from admin_auditoria where acao='revisar_risco_cobranca'");
 assert.equal(trilha.filter(x=>JSON.parse(x.depois).event_id===e.id).length,1);
 assert.deepEqual(await assinantes.porTenant(registro,conta.tenant),antes);
 const corpoFisico=await registro.um('select to_jsonb(t)::text as dados from _yf_cobranca_riscos t where risco_id=$1',[id]);
 assert.doesNotMatch(corpoFisico.dados,/Revisado no Dashboard|ch_risco|sub_risco|charge.refunded/);
 const rls=await registro.um("select relrowsecurity,relforcerowsecurity from pg_class where oid='_yf_cobranca_riscos'::regclass");
 assert.deepEqual(rls,{relrowsecurity:true,relforcerowsecurity:true});
 await transacao(registro,async b=>{await b.executar('set local role yf_runtime');await b.um("select set_config('yf.escopo',$1,true)",['tenant_inexistente']);assert.equal((await b.um('select count(*)::int as n from cobranca_riscos')).n,0);});
});

test('modo divergente e assinatura inválida não geram fila nem consultas remotas',async()=>{
 const n=Number((await registro.um('select count(*) n from cobranca_riscos')).n);const inicio=chamadas.length;
 const e=evento('charge.refunded',{id:'ch_risco'},{livemode:true});assert.equal((await enviar(e)).status,200);
 assert.equal(chamadas.length,inicio);
 assert.equal((await pedir('/api/stripe/webhook',{method:'POST',body:JSON.stringify(e),admin:false,origin:false,assinatura:'t=1,v1=00'})).status,400);
 assert.equal(Number((await registro.um('select count(*) n from cobranca_riscos')).n),n);
});

test('falha remota reverte reserva e permite retry do mesmo evento',async()=>{
 const e=evento('charge.refunded',{id:'ch_transitorio'});
 assert.equal((await enviar(e)).status,502);
 assert.equal(await registro.um('select event_id from stripe_eventos where event_id=$1',[e.id]),null);
 objetos.set('/v1/charges/ch_transitorio',{id:'ch_transitorio',livemode:false,customer:'cus_risco',invoice:'in_risco'});
 assert.equal((await enviar(e)).status,200);
 assert.ok((await pedir('/api/admin/cobranca/riscos')).json.riscos.some(r=>r.event_id===e.id));
});

test('cliente cruzado ou assinatura desconhecida não associa por email, mas fica na triagem',async()=>{
 for(const [charge,invoice] of [['ch_cruzado','in_cruzada'],['ch_avulso',null]]){
  objetos.set('/v1/charges/'+charge,{id:charge,livemode:false,customer:'cus_risco',invoice,customer_email:'risco-sintetico@example.invalid'});
  objetos.set('/v1/invoices/in_cruzada',{id:'in_cruzada',livemode:false,customer:'cus_alheio',subscription:'sub_risco'});
  const e=evento('charge.refunded',{id:charge});assert.equal((await enviar(e)).status,200);
  const risco=(await pedir('/api/admin/cobranca/riscos')).json.riscos.find(r=>r.event_id===e.id);
  assert.equal(risco.tenant,null);assert.equal(risco.subscription_id,null);assert.notEqual(risco.associacao,'vínculo confirmado');
 }
});

test('fila e revisão exigem sessão operador na raiz e validam paginação',async()=>{
 assert.equal((await pedir('/api/admin/cobranca/riscos',{admin:false})).status,401);
 assert.notEqual((await pedir('/api/admin/cobranca/riscos',{host:conta.tenant+'.'+HOST})).status,200);
 assert.equal((await pedir('/api/admin/cobranca/riscos?limite=101')).status,400);
 const p1=(await pedir('/api/admin/cobranca/riscos?estado=todas&limite=2')).json;assert.equal(p1.riscos.length,2);assert.ok(p1.proxima_pagina);
 const p2=(await pedir('/api/admin/cobranca/riscos?estado=todas&limite=2&antes='+p1.proxima_pagina)).json;assert.equal(p2.riscos.length,2);assert.ok(p2.riscos.every(r=>!p1.riscos.some(a=>a.event_id===r.event_id)));
 assert.equal((await pedir('/api/admin/cobranca/riscos/1/resolver',{method:'POST',admin:false,body:{nota:'Sem acesso autorizado.'}})).status,401);
});

test('reembolsos parciais e totais distintos conservam ocorrências sem alterar entitlement',async()=>{
 const antes=await assinantes.porTenant(registro,conta.tenant);
 const ids=[];
 for(const n of [990,1990]){
  objetos.get('/v1/charges/ch_risco').amount_refunded=n;
  objetos.get('/v1/charges/ch_risco').refunded=n===1990;
  const e=evento('charge.refunded',{id:'ch_risco'});ids.push(e.id);assert.equal((await enviar(e)).status,200);
 }
 const riscos=(await pedir('/api/admin/cobranca/riscos')).json.riscos;
 assert.equal(riscos.filter(r=>ids.includes(r.event_id)).length,2);
 assert.deepEqual(await assinantes.porTenant(registro,conta.tenant),antes);
});

test('grafo remoto com modo ou ID incoerente reverte a reserva, sem associação',async()=>{
 for(const [name,obj] of [['ch_ambiente',{id:'ch_ambiente',livemode:true,customer:'cus_risco',invoice:'in_risco'}],['ch_id',{id:'ch_alheio',livemode:false,customer:'cus_risco',invoice:'in_risco'}]]){
  objetos.set('/v1/charges/'+name,obj);
  const e=evento('charge.refunded',{id:name});assert.equal((await enviar(e)).status,502);
  assert.equal(await registro.um('select event_id from stripe_eventos where event_id=$1',[e.id]),null);
 }
});

test('403/404 retêm alerta sem vínculo para Workbench, em vez de retry permanente',async()=>{
 for(const status of [403,404]){
  const id='ch_semleitura'+status;falhasRemotas.set('/v1/charges/'+id,status);
  const e=evento('charge.refunded',{id,customer:'cus_risco',metadata:{tenant:conta.tenant}});
  assert.equal((await enviar(e)).status,200);
  const risco=(await pedir('/api/admin/cobranca/riscos')).json.riscos.find(r=>r.event_id===e.id);
  assert.ok(risco);assert.equal(risco.objeto_id,id);assert.equal(risco.tenant,null);assert.equal(risco.customer_id,null);assert.equal(risco.subscription_id,null);
  assert.match(risco.associacao,/Workbench/);assert.doesNotMatch(JSON.stringify(risco),/detalhe não deve ser persistido/);
  assert.equal((await enviar(e)).status,200);assert.equal(Number((await registro.um('select count(*) n from cobranca_riscos where event_id=$1',[e.id])).n),1);
  assert.equal((await pedir('/api/admin/cobranca/riscos/'+risco.risco_id+'/resolver',{method:'POST',body:{nota:'Conferência ainda não confirmada.'}})).status,400);
 }
});
