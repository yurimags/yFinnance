import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import * as proxy from '../api/proxy.mjs';

const homologacao={VERCEL:'1',VERCEL_ENV:'production',YF_AMBIENTE:'homologacao',YF_DIAGNOSTICO_HTTP:'1'};
function ambiente(env,fn){const nomes=['VERCEL','VERCEL_ENV','NETLIFY','CONTEXT','YF_AMBIENTE','YF_DIAGNOSTICO_HTTP','STRIPE_SECRET_KEY'];const antes=Object.fromEntries(nomes.map(n=>[n,process.env[n]]));for(const n of nomes)delete process.env[n];Object.assign(process.env,env);return Promise.resolve().then(fn).finally(()=>{for(const n of nomes){if(antes[n]===undefined)delete process.env[n];else process.env[n]=antes[n];}});}
function entrada(){const req=Readable.from([]);Object.assign(req,{headers:{host:'homologacao.invalid'},method:'GET',url:'/api/saude'});return req;}
const web=()=>new Request('https://homologacao.invalid/api/saude');
const headers={'Content-Security-Policy':"default-src 'self'",'Cache-Control':'no-store','Set-Cookie':['a=1; HttpOnly; Secure','b=2; HttpOnly; Secure']};
function alvo(){return {manipular:async(req,res)=>{res.writeHead(202,headers);res.end('{"ok":true}');}};}

test('diagnóstico explicitamente autorizado alcança também falha de montagem sem banco',()=>ambiente({...homologacao,STRIPE_SECRET_KEY:'pk_invalida_sintetica'},async()=>{
  const r=await proxy.default(web());assert.equal(r.status,503);assert.match(r.headers.get('Server-Timing')??'',/yf_ctx;dur=\d/);assert.match(r.headers.get('Server-Timing'),/yf_rota;dur=0\.0/);assert.deepEqual(await r.json(),{erro:'serviço temporariamente indisponível'});
}));

test('diagnóstico mede contexto e rota preservando corpo, status, CSP e dois cookies em Web e Node',()=>ambiente(homologacao,async()=>{
  const resposta=proxy.coletorDeResposta();let liberar;const portao=new Promise(r=>{liberar=r;});let entrou;const entradaContexto=new Promise(r=>{entrou=r;});
  const pendente=proxy.servirComContexto(async()=>{entrou();await portao;return alvo();},entrada(),resposta.res,{contextoReutilizado:true});await entradaContexto;assert.equal(resposta.res.headersSent,false);liberar();await pendente;
  const node=await resposta.pronta;const r=await proxy.servirComContexto(async()=>alvo(),web(),undefined,{contextoReutilizado:false});
  for(const x of[node,r]){assert.equal(x.status,202);assert.deepEqual(await x.json(),{ok:true});assert.equal(x.headers.get('Content-Security-Policy'),headers['Content-Security-Policy']);assert.equal(x.headers.get('Cache-Control'),'no-store');assert.equal(x.headers.getSetCookie().length,2);assert.match(x.headers.get('Server-Timing'),/^yf_ctx;dur=\d+\.\d, yf_rota;dur=\d+\.\d, yf_reuso;desc="[01]", yf_instancia;desc="[a-f0-9-]{36}"$/);}
  assert.match(node.headers.get('Server-Timing'),/yf_reuso;desc="1"/);assert.match(r.headers.get('Server-Timing'),/yf_reuso;desc="0"/);assert.equal(node.headers.get('Server-Timing').match(/yf_instancia;desc="([^"]+)"/)[1],r.headers.get('Server-Timing').match(/yf_instancia;desc="([^"]+)"/)[1]);
}));

test('diagnóstico recusa produção, flag ausente, homologação implícita e configuração de plataforma conflitante',async()=>{
  for(const env of[{...homologacao,YF_AMBIENTE:'producao'},{...homologacao,YF_DIAGNOSTICO_HTTP:undefined},{...homologacao,YF_DIAGNOSTICO_HTTP:'true'},{...homologacao,YF_AMBIENTE:undefined,VERCEL_ENV:'preview'},{...homologacao,NETLIFY:'true',CONTEXT:'production'},{YF_AMBIENTE:'homologacao',YF_DIAGNOSTICO_HTTP:'1'}])await ambiente(Object.fromEntries(Object.entries(env).filter(([,v])=>v!==undefined)),async()=>{const x=await proxy.servirComContexto(async()=>alvo(),web());assert.equal(x.headers.get('Server-Timing'),null);});
});

test('Netlify homologação explícita permite diagnóstico, produção continua fechada',async()=>{
  for(const financeiro of['homologacao','producao'])await ambiente({NETLIFY:'true',CONTEXT:'production',YF_AMBIENTE:financeiro,YF_DIAGNOSTICO_HTTP:'1'},async()=>{const r=await proxy.servirComContexto(async()=>alvo(),web());assert.equal(r.headers.has('Server-Timing'),financeiro==='homologacao');});
});

test('tempos de contexto e rota são independentes e o writeHead Node é restaurado',t=>ambiente(homologacao,async()=>{
  let agora=10;t.mock.method(performance,'now',()=>agora);
  const coletor=proxy.coletorDeResposta();const original=coletor.res.writeHead;
  await proxy.servirComContexto(async()=>{agora=30;return {manipular:async(req,res)=>{agora=55;res.writeHead(204);res.end();}};},entrada(),coletor.res);
  const r=await coletor.pronta;assert.equal(r.status,204);assert.match(r.headers.get('Server-Timing'),/^yf_ctx;dur=20\.0, yf_rota;dur=25\.0,/);assert.equal(coletor.res.writeHead,original);
}));
