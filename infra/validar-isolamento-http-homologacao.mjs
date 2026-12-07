// API real, somente as duas fixtures sintéticas desta execução e sessões novas.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {parseEnv} from 'node:util';
const env=parseEnv(fs.readFileSync('.vercel/neon-homologacao-runtime.env','utf8'));
assert.equal(env.NEON_PROJECT_ID,'rapid-water-94447087');
assert.equal(new URL(env.DATABASE_URL).hostname,'ep-square-firefly-b6ramjn4-pooler.c-2.sa-east-1.aws.neon.tech');
assert.equal(new URL(env.DATABASE_URL).username,'yf_runtime');
assert.equal(new URL(env.DATABASE_URL).pathname,'/neondb');
const estado=JSON.parse(fs.readFileSync('.vercel/performance-hospedada-r3-state.json','utf8'));
assert.equal(estado.projeto,'rapid-water-94447087');
assert.equal(estado.store,'store_VudXOn9Bhow5gb4G');
assert.equal(estado.tenants.length,2);
for(const t of estado.tenants)assert.match(t.tenant,/^teste-perf-r3-[a-z0-9]+-[ab]$/);
Object.assign(process.env,env,{VERCEL_ENV:'production'});
const {abrir}=await import('../src/core/banco.mjs');
const {fechar}=await import('../src/core/conexao.mjs');
try {
 const db=abrir('registro');
 for(const t of estado.tenants){const a=await db.um('select tenant,email,stripe_customer_id,stripe_subscription_id from assinantes where tenant=$1',[t.tenant]);assert.equal(a?.email,t.email);assert.equal(a.stripe_customer_id,null);assert.equal(a.stripe_subscription_id,null);}
} finally {await fechar();}
assert.ok(process.argv.includes('--executar'),'Informe --executar para criar somente sessões sintéticas.');
const operador=JSON.parse(fs.readFileSync('.vercel/homologacao-config-r3.json','utf8'));
assert.equal(operador.projeto,'prj_4Mfix06xkS7aw97QWWzb1tSEXfXO');
assert.equal(operador.ambiente,'homologacao');
const evid={inicio:new Date().toISOString(),projetoNeon:estado.projeto,dados:'sintéticos',interceptacoes:0,verificacoes:[],falhas:[]};
const arquivo='docs/evidencias/lancamento-2026-12-07/isolamento-http-hospedado-r3.json';
const salvar=()=>fs.writeFileSync(arquivo,JSON.stringify(evid,null,2)+'\n');
async function chamar(base,rota,{metodo='GET',corpo,token,cookie,origem=base}={}){
 const ini=performance.now();
 const r=await fetch(base+rota,{method:metodo,headers:{Accept:'application/json',Origin:origem,...(token?{Authorization:'Bearer '+token}:{}),...(cookie?{Cookie:cookie}:{}),...(corpo?{'Content-Type':'application/json'}:{})},...(corpo?{body:JSON.stringify(corpo)}:{}),signal:AbortSignal.timeout(60000),redirect:'error'});
 const texto=await r.text();let dados;try{dados=JSON.parse(texto);}catch{dados=null;}
 return {status:r.status,dados,cookie:r.headers.get('set-cookie'),ms:Math.round(performance.now()-ini)};
}
function verificar(base,cenario,r,status){assert.equal(r.status,status,`${new URL(base).hostname}: ${cenario}, HTTP${r.status}, esperado${status}`);evid.verificacoes.push({host:new URL(base).hostname,cenario,status:r.status,ms:r.ms});salvar();}
const cookieDe=r=>{assert.match(r.cookie??'',/^yf_refresh=/);return r.cookie.split(';')[0];};
for(const base of ['https://yfinnance-homologacao-20261207.vercel.app','https://yfinnance-homologacao-20261207.netlify.app']){
 const sessoes=[];let adm;
 try {
  const saude=await chamar(base,'/api/saude');verificar(base,'saúde do alvo de homologação',saude,200);assert.equal(saude.dados.ok,true);
  const oferta=await chamar(base,'/api/cadastro/oferta');verificar(base,'oferta test do alvo de homologação',oferta,200);assert.equal(oferta.dados.plano.id,'price_1UiS1k2MjwEX0arv3LJ3q8TT');
  for(const t of estado.tenants){
   const r=await chamar(base,'/api/t/'+t.tenant+'/auth/login',{metodo:'POST',corpo:{email:t.email,senha:t.senha}});verificar(base,'login sintético '+t.tenant.slice(-1),r,200);assert.ok(r.dados.access);assert.match(r.cookie,/HttpOnly/i);assert.match(r.cookie,/Secure/i);assert.match(r.cookie,/SameSite=Strict/i);assert.match(r.cookie,new RegExp('Path=/api/t/'+t.tenant+'/auth'));
   sessoes.push({t,token:r.dados.access,cookie:cookieDe(r)});
  }
  const [a,b]=sessoes;const pa='/api/t/'+a.t.tenant,pb='/api/t/'+b.t.tenant;
  const publico=await chamar(base,pa+'/auth/eu');verificar(base,'estado público não entrega usuário',publico,200);assert.equal(publico.dados.usuario,null);
  verificar(base,'sem sessão não entrega financeiro',await chamar(base,pa+'/contas'),401);
  for(const [nome,r]of await Promise.all([
   chamar(base,pa+'/auth/eu',{token:a.token}).then(r=>['A própria',r]),
   chamar(base,pb+'/auth/eu',{token:b.token}).then(r=>['B própria',r]),
  ])){verificar(base,nome,r,200);assert.equal(r.dados.usuario.email,nome==='A própria'?a.t.email:b.t.email);}
  for(const [rota,token]of [[pb+'/contas',a.token],[pa+'/contas',b.token]])verificar(base,'token não cruza assinante',await chamar(base,rota,{token}),401);
  verificar(base,'titular não acessa operador',await chamar(base,'/api/admin/eu',{token:a.token}),401);
  verificar(base,'origem externa recusada no refresh',await chamar(base,pa+'/auth/refresh',{metodo:'POST',cookie:a.cookie,origem:'https://origem-invalida.example'}),403);
  const renovada=await chamar(base,pa+'/auth/refresh',{metodo:'POST',cookie:a.cookie});verificar(base,'renovação real com cookie HttpOnly',renovada,200);a.cookie=cookieDe(renovada);a.token=renovada.dados.access;
  const loginAdm=await chamar(base,'/api/admin/login',{metodo:'POST',corpo:operador.operadorSintetico});verificar(base,'entrada operador sintético',loginAdm,200);adm=loginAdm.dados.token;assert.ok(adm);
  verificar(base,'operador não vira titular',await chamar(base,pa+'/contas',{token:adm}),401);
  verificar(base,'operador autenticado',await chamar(base,'/api/admin/eu',{token:adm}),200);
  verificar(base,'logout titular espera revogação',await chamar(base,pa+'/auth/logout',{metodo:'POST',cookie:a.cookie}),200);
  verificar(base,'access titular revogado imediatamente',await chamar(base,pa+'/contas',{token:a.token}),401);
  verificar(base,'refresh titular revogado',await chamar(base,pa+'/auth/refresh',{metodo:'POST',cookie:a.cookie}),401);a.encerrada=true;
  verificar(base,'outra conta mantém sessão',await chamar(base,pb+'/auth/eu',{token:b.token}),200);
  verificar(base,'operador mantém sessão após logout titular',await chamar(base,'/api/admin/eu',{token:adm}),200);
  verificar(base,'logout operador espera revogação',await chamar(base,'/api/admin/logout',{metodo:'POST',token:adm}),200);
  verificar(base,'operador revogado imediatamente',await chamar(base,'/api/admin/eu',{token:adm}),401);adm=null;
  verificar(base,'titular B mantém sessão após logout operador',await chamar(base,pb+'/auth/eu',{token:b.token}),200);
 }catch(e){evid.falhas.push({host:new URL(base).hostname,erro:e.message});salvar();process.exitCode=1;}
 finally {
  for(const s of sessoes)if(!s.encerrada){const r=await chamar(base,'/api/t/'+s.t.tenant+'/auth/logout',{metodo:'POST',cookie:s.cookie});verificar(base,'limpeza da sessão criada neste ensaio',r,200);}
  if(adm){const r=await chamar(base,'/api/admin/logout',{metodo:'POST',token:adm});verificar(base,'limpeza sessão operador deste ensaio',r,200);}
 }
}
evid.fim=new Date().toISOString();salvar();console.log(JSON.stringify({verificacoes:evid.verificacoes.length,falhas:evid.falhas}));
