import test from 'node:test';
import assert from 'node:assert/strict';
import { criarRenovacao } from '../src/web/renovacao-sessao.js';
import fs from 'node:fs';
import vm from 'node:vm';
import http from 'node:http';

const pausa = ms => new Promise(resolve=>setTimeout(resolve,ms));
// Controla somente a concessão/abort de locks; executa o callback real do app.
function locksControlados() {
 let ocupada=true;const fila=[];let ativos=0,maxAtivos=0;
 const proximo=()=>{if(ocupada)return;const p=fila.shift();if(!p)return;ocupada=true;ativos++;maxAtivos=Math.max(maxAtivos,ativos);p.signal?.removeEventListener('abort',p.abortar);Promise.resolve().then(p.fn).then(p.resolve,p.reject).finally(()=>{ativos--;ocupada=false;proximo();});};
 return {fila,get maxAtivos(){return maxAtivos;},liberar(){ocupada=false;proximo();},request(nome,opcoes,fn){if(typeof opcoes==='function'){fn=opcoes;opcoes={};}return new Promise((resolve,reject)=>{const p={nome,signal:opcoes.signal,fn,resolve,reject};p.abortar=()=>{const i=fila.indexOf(p);if(i>=0)fila.splice(i,1);reject(p.signal.reason??new DOMException('aborted','AbortError'));};fila.push(p);if(p.signal?.aborted)p.abortar();else p.signal?.addEventListener('abort',p.abortar,{once:true});proximo();});}};
}

function appReal({buscar,locks,tenant='teste-a'}={}) {
 const original=fs.readFileSync(new URL('../src/web/app.js',import.meta.url),'utf8');
 assert.match(original,/\niniciar\(\);\s*$/);
 const codigo=original.replace(/^import\b[\s\S]*?;\r?\n/gm,'').replace(/^export /gm,'').replace(/\niniciar\(\);\s*$/,'');
 const area={filhos:[],replaceChildren(...x){this.filhos=x;},classList:{add(){},remove(){}},removeAttribute(){},focus(){}};
 let recargas=0;const armazenado=new Map();
 const contexto={URLSearchParams,Date,AbortController,AbortSignal,DOMException,Promise,JSON,console,
  setTimeout:(fn,ms)=>setTimeout(fn,Math.min(ms,25)),clearTimeout,
  criarRenovacao:(fn,opcoes)=>criarRenovacao(fn,{...opcoes,esperaMs:20}),
  fetch:buscar,navigator:{locks},ROTA_PADRAO:'resumo',
  location:{search:'?conta='+tenant,hash:'',pathname:'/',origin:'https://exemplo.test',reload(){recargas++;}},
  history:{replaceState(){}},sessionStorage:{getItem:k=>armazenado.get(k)??null,setItem:(k,v)=>armazenado.set(k,v),removeItem:k=>armazenado.delete(k)},localStorage:{getItem(){return null;}},
  document:{body:{classList:{add(){},remove(){}}},getElementById(){return area;},querySelector(){return area;}},
  aplicar(){},aviso(){},lerPreferencia(){return 'claro';},CHAVE:'tema',
  el:(tag,attrs={},filhos=[])=>({tag,attrs,filhos}),
 };
 vm.createContext(contexto);
 vm.runInContext(codigo+'\nglobalThis.appEmTeste={api,definirAcesso,estaLogado,definirExigeLogin,renovarAcesso,requisitar,iniciar};',contexto);
 return {app:contexto.appEmTeste,area,armazenado,get recargas(){return recargas;}};
}

async function resultadoLimitado(p) {
 return Promise.race([p.then(valor=>({valor}),erro=>({erro})),pausa(90).then(()=>({pendente:true}))]);
}

test('requisições simultâneas compartilham uma renovação, inclusive erro, e permitem nova tentativa', async()=>{
  let concluir;
  let chamadas=0;
  const renovar=criarRenovacao(()=>{chamadas++;return new Promise((resolve,reject)=>{concluir={resolve,reject};});});
  const a=renovar(), b=renovar(), c=renovar();
  await Promise.resolve();
  assert.equal(chamadas,1);
  concluir.resolve({access:'sintetico'});
  assert.deepEqual(await Promise.all([a,b,c]),[{access:'sintetico'},{access:'sintetico'},{access:'sintetico'}]);
  const d=renovar(), e=renovar();
  await Promise.resolve();
  assert.equal(chamadas,2);
  concluir.reject(new Error('rede sintética'));
  const falhas=await Promise.allSettled([d,e]);
  assert.ok(falhas.every(r=>r.status==='rejected' && r.reason.message==='rede sintética'));
  const f=renovar(); await Promise.resolve(); concluir.resolve({access:'novo'});
  assert.equal((await f).access,'novo');
  assert.equal(chamadas,3);
});

test('lock retido em outra aba termina com erro visível, remove pedido e não dispara refresh tardio',async()=>{
 const locks=locksControlados();let chamadas=0;
 const {app}=appReal({locks,buscar:async()=>{chamadas++;return Response.json({access:'novo',expira_em:new Date(Date.now()+900000).toISOString()});}});
 const p=app.renovarAcesso();const r=await resultadoLimitado(p);
 try {assert.ok(r.erro,'renovação permaneceu esperando lock sem limite');assert.match(r.erro.message,/outra aba|sessão/i);assert.equal(chamadas,0);assert.equal(locks.fila.length,0);}
 finally{locks.liberar();await p.catch(()=>{});}
});

test('falha transitória de refresh preserva acesso em memória e não envia mutação de negócio',async()=>{
 const chamadas=[];const {app,armazenado}=appReal({buscar:async(url)=>{chamadas.push(url);return Response.json({erro:'indisponível'},{status:503});}});
 app.definirAcesso({access:'sintetico-preservar',expira_em:new Date(Date.now()+1000).toISOString()});app.definirExigeLogin(true);
 await assert.rejects(app.api('/api/transacoes',{metodo:'POST',corpo:{descricao:'não repetir'}}),e=>e.status===503);
 assert.equal(app.estaLogado(),true);assert.deepEqual(chamadas,['/api/t/teste-a/auth/refresh']);assert.equal(armazenado.size,0);
});

test('401 de refresh encerra acesso e impede envio da mutação',async()=>{
 const chamadas=[];const {app}=appReal({buscar:async(url)=>{chamadas.push(url);return Response.json({erro:'sessão inválida'},{status:401});}});
 app.definirAcesso({access:'sintetico',expira_em:new Date(Date.now()+1000).toISOString()});app.definirExigeLogin(true);
 await assert.rejects(app.api('/api/transacoes',{metodo:'POST',corpo:{}}),e=>e.status===401);
 assert.equal(app.estaLogado(),false);assert.deepEqual(chamadas,['/api/t/teste-a/auth/refresh']);
});

test('resposta inválida de refresh não apaga acesso nem libera POST sem credencial',async()=>{
 const chamadas=[];const {app}=appReal({buscar:async(url)=>{chamadas.push(url);return Response.json({erro:'resposta incompleta'});}});
 app.definirAcesso({access:'sintetico-preservar',expira_em:new Date(Date.now()+1000).toISOString()});app.definirExigeLogin(true);
 await assert.rejects(app.api('/api/transacoes',{metodo:'POST',corpo:{}}),e=>e.status===502);
 assert.equal(app.estaLogado(),true);assert.deepEqual(chamadas,['/api/t/teste-a/auth/refresh']);
});

test('fetch e corpo HTTP sem fim são abortados uma vez, sem reentrega automática de POST',async()=>{
 let chamadas=0,abortos=0;
 const server=http.createServer((req,res)=>{chamadas++;req.resume();if(!req.url.endsWith('/espera')){res.writeHead(200,{'Content-Type':'application/json'});res.write('{');}req.socket.on('close',()=>abortos++);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try {
  const {app}=appReal({buscar:(url,opcoes)=>fetch('http://127.0.0.1:'+server.address().port+url,opcoes)});
  const p=app.requisitar('/api/transacoes',{metodo:'POST',corpo:{descricao:'sintetica'}});
  const r=await resultadoLimitado(p);assert.ok(r.erro,'corpo de resposta manteve espera sem prazo');assert.match(r.erro.message,/tempo|respondeu|demor/i);assert.equal(r.erro.resultadoIncerto,true);assert.equal(chamadas,1);
  await pausa(10);assert.equal(abortos,1);
  const espera=await resultadoLimitado(app.requisitar('/api/espera'));
  assert.ok(espera.erro,'fetch sem cabeçalhos manteve espera sem prazo');assert.equal(espera.erro.resultadoIncerto,false);assert.equal(chamadas,2);
  await pausa(10);assert.equal(abortos,2);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});

test('uma renovação concedida mantém exclusividade até terminar, sem steal ou execução paralela',async()=>{
 const locks=locksControlados();locks.liberar();let concluir;let chamadas=0;
 const a=criarRenovacao(()=>{chamadas++;return new Promise(r=>concluir=r);},{locks,nome:'yf-refresh:/api/t/teste-a',esperaMs:20});
 const b=criarRenovacao(()=>{chamadas++;return true;},{locks,nome:'yf-refresh:/api/t/teste-a',esperaMs:20});
 const p=a();await pausa(5);assert.equal(chamadas,1);
 const negada=await resultadoLimitado(b());assert.ok(negada.erro);assert.equal(chamadas,1);assert.equal(locks.maxAtivos,1);
 concluir(true);assert.equal(await p,true);await pausa(0);assert.equal(await b(),true);assert.equal(chamadas,2);assert.equal(locks.maxAtivos,1);
});

test('duas contas usam locks distintos e não compartilham access em memória',async()=>{
 const gerentes=new Map();const nomes=[];let chamadasA=0,chamadasB=0;
 const gerente={request(nome,...args){nomes.push(nome);if(!gerentes.has(nome))gerentes.set(nome,locksControlados());return gerentes.get(nome).request(nome,...args);}};
 const a=appReal({locks:gerente,tenant:'teste-a',buscar:async()=>{chamadasA++;return Response.json({access:'a',expira_em:new Date(Date.now()+900000).toISOString()});}});
 const b=appReal({locks:gerente,tenant:'teste-b',buscar:async()=>{chamadasB++;return Response.json({access:'b',expira_em:new Date(Date.now()+900000).toISOString()});}});
 const pa=a.app.renovarAcesso(),pb=b.app.renovarAcesso();await pausa(0);
 gerentes.get('yf-refresh:/api/t/teste-b').liberar();assert.equal(await pb,true);assert.equal(b.app.estaLogado(),true);
 const ra=await resultadoLimitado(pa);assert.ok(ra.erro);assert.equal(a.app.estaLogado(),false);assert.equal(chamadasA,0);assert.equal(chamadasB,1);
 assert.deepEqual([...new Set(nomes)].sort(),['yf-refresh:/api/t/teste-a','yf-refresh:/api/t/teste-b']);
 assert.equal(a.armazenado.size,0);assert.equal(b.armazenado.size,0);
});

test('início com refresh pendente apresenta erro e retry sem mostrar login falso',async()=>{
 const locks=locksControlados();
 const {app,area}=appReal({locks,buscar:async()=>Response.json({exige_login:true,precisa_criar_conta:false})});
 const p=app.iniciar();const r=await resultadoLimitado(p);
 try {assert.equal(r.pendente,undefined,'iniciar ficou preso no lock');assert.equal(r.erro,undefined);const texto=JSON.stringify(area.filhos);assert.match(texto,/outra aba|sessão/i);assert.match(texto,/Tentar novamente/);assert.doesNotMatch(texto,/Entre na sua conta/);}
 finally{locks.liberar();await p.catch(()=>{});}
});
