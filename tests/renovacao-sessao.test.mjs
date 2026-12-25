import test from 'node:test';
import assert from 'node:assert/strict';
import { criarRenovacao } from '../src/web/renovacao-sessao.js';
import { brl, inteiro, moeda } from '../src/web/formato.js';
import { AVISO_FIM_DO_TESTE } from '../src/web/mais.js';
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

function appReal({buscar,locks,tenant='teste-a',telas={},idiomaSalvo=null,agendar,cancelarAgenda=clearTimeout,
 busca,fragmento='',origem='https://exemplo.test',publicacaoWindows,armazenamentoLocal=new Map(),aoIniciarApp,
 iniciarPrimeiroAcesso,webview}={}) {
 const original=fs.readFileSync(new URL('../src/web/app.js',import.meta.url),'utf8');
 const idioma=fs.readFileSync(new URL('../src/web/idioma.js',import.meta.url),'utf8').replace(/^export /gm,'');
 const desktop=fs.readFileSync(new URL('../src/web/desktop-windows.js',import.meta.url),'utf8')
  .replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'');
 assert.match(original,/\niniciar\(\);\s*$/);
 const codigo=original.replace(/^import\b[\s\S]*?;\r?\n/gm,'').replace(/^export /gm,'').replace(/\niniciar\(\);\s*$/,'');
 let foco=null;
 const descendentes=nos=>nos.filter(Boolean).flatMap(no=>[no,...descendentes(no.filhos??[])]);
 const area={filhos:[],atributos:new Map(),classList:{add(){},remove(){}},
  replaceChildren(...nos){if(foco!==this&&this.contains(foco))foco=null;this.filhos=nos;},
  setAttribute(k,v){this.atributos.set(k,v);},removeAttribute(k){this.atributos.delete(k);},
  contains(no){return no===this||descendentes(this.filhos).includes(no);},
  querySelector(seletor){
   if(seletor==='[data-repetir-navegacao]:focus')return this.contains(foco)&&foco?.attrs?.['data-repetir-navegacao']===''?foco:null;
   if(seletor.startsWith('.'))return descendentes(this.filhos).find(no=>no.attrs?.class?.split(' ').includes(seletor.slice(1)))??null;
   return descendentes(this.filhos).find(no=>no.tag===seletor||'#'+no.attrs?.id===seletor)??null;
  },
  addEventListener(){},focus(){foco=this;}};
 const estadoDaNavegacao={textContent:''};
 let recargas=0;const armazenado=new Map();
 const eventos=new WeakMap();
 const eventosDocumento=new EventTarget();
 const enderecos=[];
 const el=(tag,attrs={},filhos=[])=>({tag,attrs,filhos,setAttribute(k,v){this.attrs[k]=v;},focus(){foco=this;},
  classList:{add(nome){attrs.class=[attrs.class,nome].filter(Boolean).join(' ');}},
  append(...nos){this.filhos.push(...nos);},
  prepend(...nos){this.filhos.unshift(...nos);},
  addEventListener(tipo,fn){if(tipo==='submit')eventos.set(this,fn);}});
 const contexto={URL,URLSearchParams,Date,AbortController,AbortSignal,DOMException,Promise,JSON,console,
  setTimeout:agendar??((fn,ms)=>setTimeout(fn,Math.min(ms,25))),clearTimeout:cancelarAgenda,
  criarRenovacao:(fn,opcoes)=>criarRenovacao(fn,{...opcoes,esperaMs:20}),
  fetch:buscar,navigator:{locks},ROTA_PADRAO:'resumo',moeda,AVISO_FIM_DO_TESTE,seletorDeMercado:()=>null,
  location:{search:busca??(tenant===null?'':'?conta='+tenant),hash:fragmento,pathname:'/',origin:origem,
   reload(){recargas++;},assign(destino){enderecos.push(destino);}},
  history:{replaceState(_estado,_titulo,destino){enderecos.push(destino);}},sessionStorage:{getItem:k=>armazenado.get(k)??null,setItem:(k,v)=>armazenado.set(k,v),removeItem:k=>armazenado.delete(k)},
  localStorage:{getItem:k=>k==='yfinnance.idioma'?idiomaSalvo:armazenamentoLocal.get(k)??null,setItem:(k,v)=>armazenamentoLocal.set(k,v),removeItem:k=>armazenamentoLocal.delete(k)},
  document:{documentElement:{},createElement:el,body:{classList:{add(){},remove(){},contains(){return false;}}},get activeElement(){return foco;},
   addEventListener:eventosDocumento.addEventListener.bind(eventosDocumento),removeEventListener:eventosDocumento.removeEventListener.bind(eventosDocumento),
   getElementById:id=>id==='navegacao-status'?estadoDaNavegacao:area,querySelector(seletor){
    if(seletor==='meta[name="yf-windows-installer"]')return publicacaoWindows?{content:publicacaoWindows}:null;
    return area;}},
  window:{scrollTo(){},addEventListener(){},yFinnanceDesktop:Boolean(webview),chrome:{webview}},TELAS:telas,resolverRota:nome=>({area:nome,tela:nome}),
  fecharModal(){},marcarArea(){},resetarIndice(){},atalhosDaArea(){return null;},atualizarAbas(){},
  montarCasca(){},marcarPendencias(){},mostrarAssistenteNaLateral(){},tenantDaSessao:()=>tenant,
  abrirLancamento(){},iniciarPrimeiroAcesso,
  aplicar(){},aviso(){},lerPreferencia(){return 'claro';},CHAVE:'tema',
  el,botaoAcao:(texto,onclick)=>el('button',{texto,onclick}),cartao:filho=>el('div',{},[filho]),marcaY:()=>el('svg'),icone:()=>el('svg'),brl,inteiro,
  botaoDeInstalacao:()=>el('button',{hidden:true}),aoIniciarApp,
 };
 vm.createContext(contexto);
 vm.runInContext(idioma,contexto);
 vm.runInContext(desktop,contexto);
 vm.runInContext(codigo+`
if (aoIniciarApp) iniciarApp = aoIniciarApp;
globalThis.appEmTeste={api,definirAcesso,estaLogado,definirExigeLogin,renovarAcesso,requisitar,iniciar,navegar,sair};`,contexto);
 return {app:contexto.appEmTeste,area,armazenado,estadoDaNavegacao,el,enderecos,
  enviarFormulario:()=>eventos.get(area.querySelector('form'))({preventDefault(){}}),
  pressionarTecla:(key)=>!eventosDocumento.dispatchEvent(Object.assign(new Event('keydown',{cancelable:true}),{key})),
  get foco(){return foco;},get recargas(){return recargas;}};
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

test('fetch e corpo HTTP sem fim são abortados uma vez, sem reentrega automática de POST', { timeout: 5000 }, async (t) => {
  const postLendoCorpo = Promise.withResolvers();
  const postFechado = Promise.withResolvers();
  const getSemCabecalhos = Promise.withResolvers();
  const getFechado = Promise.withResolvers();
  const chamadas = [];
  const server = http.createServer((req, res) => {
    chamadas.push(req.method);
    req.resume();
    if (req.method === 'POST') {
      req.socket.once('close', postFechado.resolve);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('{');
    } else {
      req.socket.once('close', getFechado.resolve);
      getSemCabecalhos.resolve();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  });

  const prazos = new Map();
  const { app } = appReal({
    async buscar(url, opcoes) {
      const resposta = await fetch('http://127.0.0.1:' + server.address().port + url, opcoes);
      const ler = resposta.json.bind(resposta);
      resposta.json = () => {
        const leitura = ler();
        postLendoCorpo.resolve();
        return leitura;
      };
      return resposta;
    },
    agendar(disparar, ms) {
      const id = Symbol();
      prazos.set(id, { disparar, ms });
      return id;
    },
    cancelarAgenda: id => prazos.delete(id),
  });
  function vencerPrazo() {
    assert.equal(prazos.size, 1);
    const [{ disparar, ms }] = prazos.values();
    assert.equal(ms, 45_000);
    disparar();
  }

  const post = app.requisitar('/api/transacoes', { metodo: 'POST', corpo: { descricao: 'sintetica' } });
  await postLendoCorpo.promise;
  vencerPrazo();
  await assert.rejects(post, erro => erro.codigo === 'tempo_requisicao' && erro.resultadoIncerto === true);
  await postFechado.promise;

  const get = app.requisitar('/api/espera');
  await getSemCabecalhos.promise;
  vencerPrazo();
  await assert.rejects(get, erro => erro.codigo === 'tempo_requisicao' && erro.resultadoIncerto === false);
  await getFechado.promise;
  assert.deepEqual(chamadas, ['POST', 'GET']);
  assert.equal(prazos.size, 0);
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

test('endereço de conta excluída exibe o 404 da abertura com mensagem neutra (R7)', async () => {
  const pedidos = [];
  const { app, area } = appReal({ buscar: async (url) => {
    pedidos.push(url);
    return Response.json({ erro: 'detalhe interno da conta' }, { status: 404 });
  } });

  await app.iniciar();

  assert.deepEqual(pedidos, ['/api/t/teste-a/auth/estado']);
  const exibido = JSON.stringify(area.filhos);
  assert.match(exibido, /Conta indisponível/);
  assert.match(exibido, /HTTP 404/);
  assert.doesNotMatch(exibido, /503|detalhe interno|excluída/);
});

test('a abertura distingue falta de permissão, assinatura, rede e indisponibilidade', async () => {
  const cenarios = [
    [401, /Sessão expirada/, /HTTP 401/],
    [403, /Acesso negado/, /HTTP 403/],
    [402, /Assinatura sem acesso/, /HTTP 402/],
    [null, /Sem conexão com o servidor/, /Verifique sua conexão/],
    [503, /Serviço indisponível/, /HTTP 503/],
  ];
  for (const [status, titulo, detalhe] of cenarios) {
    const { app, area } = appReal({ buscar: async () => {
      if (status === null) throw new TypeError('Failed to fetch');
      return Response.json({ erro: 'resposta do servidor' }, { status });
    } });

    await app.iniciar();

    const exibido = JSON.stringify(area.filhos);
    assert.match(exibido, titulo, `status ${status ?? 'rede'}`);
    assert.match(exibido, detalhe, `status ${status ?? 'rede'}`);
  }
});

test('a abertura em inglês envia o idioma escolhido e apresenta a recuperação da sessão em inglês', async () => {
  const pedidos = [];
  const { app, area } = appReal({ idiomaSalvo: 'en-US', buscar: async (url, opcoes) => {
    pedidos.push([url, opcoes.headers['Accept-Language']]);
    return Response.json({ erro: 'sessão expirada' }, { status: 401 });
  } });

  await app.iniciar();

  assert.deepEqual(pedidos, [['/api/t/teste-a/auth/estado', 'en-US']]);
  const exibido = JSON.stringify(area.filhos);
  assert.match(exibido, /Session expired/);
  assert.match(exibido, /Sign in again/);
  assert.doesNotMatch(exibido, /Sessão expirada/);
});

test('endereço comercial sem titular orienta a conclusão pelo Checkout e preserva cadastro legado', async () => {
  for (const tenant of ['teste-a', null]) {
    const pedidos = [];
    const { app, area } = appReal({ tenant, buscar: async (url) => {
      pedidos.push(url);
      if (url === '/api/cadastro/oferta') return Response.json({ erro: 'indisponível neste endereço' }, { status: 404 });
      return Response.json({ precisa_criar_conta: true, exige_login: false });
    } });

    await app.iniciar();

    const exibido = JSON.stringify(area.filhos);
    if (tenant) {
      assert.match(exibido, /Conclua o cadastro pelo Checkout/);
      assert.doesNotMatch(exibido, /Crie a sua conta|new-password/);
      assert.deepEqual(pedidos, ['/api/t/teste-a/auth/estado']);
    } else {
      assert.match(exibido, /Crie a sua conta/);
      assert.deepEqual(pedidos, ['/api/cadastro/oferta', '/api/auth/estado']);
    }
  }
});

test('abrir o link só exibe a confirmação e clicar libera a retomada do Checkout', async () => {
  const token = 'd'.repeat(64);
  const pedidos = [];
  const confirmacao = { confirmado: true, plano: 'price_sintetico', mercado: 'BR' };
  const checkout = 'https://checkout.stripe.com/c/pay/cs_test_sintetico';
  const buscar = async (url, opcoes) => {
    pedidos.push([url, opcoes.method, opcoes.body && JSON.parse(opcoes.body)]);
    return Response.json(url === '/api/cadastro/checkout' ? { url: checkout } : confirmacao);
  };
  const armazenamentoLocal = new Map([['yfinnance.conta', 'outra-conta']]);
  const pagina = appReal({ tenant: null, busca: '?cadastro=1', fragmento: '#confirmar-email=' + token, buscar, armazenamentoLocal });
  await pagina.app.iniciar();
  assert.match(JSON.stringify(pagina.area.filhos), /Confirmar e-mail/);
  assert.deepEqual(pedidos, []);
  await pagina.enviarFormulario();
  assert.deepEqual(pedidos, [['/api/cadastro/email/confirmar', 'POST', { token }]]);
  assert.deepEqual(pagina.enderecos, ['/?cadastro=1']);
  assert.equal(pagina.armazenado.size, 0);
  assert.match(JSON.stringify(pagina.area.filhos), /Continuar para o Checkout/);

  const reaberta = appReal({ tenant: null, busca: '?cadastro=1', buscar });
  await reaberta.app.iniciar();
  assert.deepEqual(pedidos.at(-1), ['/api/cadastro/email', 'GET', undefined]);
  await reaberta.enviarFormulario();
  assert.deepEqual(pedidos.at(-1), ['/api/cadastro/checkout', 'POST', {}]);
  assert.deepEqual(reaberta.enderecos, [checkout]);
});

test('retorno Google confirma a sessão do tenant antes de lembrar sua rota no Windows', async () => {
  const armazenamentoLocal = new Map([['yfinnance.conta', 'outra-conta']]);
  const pedidos = [];
  let aberturas = 0;
  const opcoes = {
    armazenamentoLocal,
    aoIniciarApp: () => { aberturas++; },
    buscar: async (url, { method }) => {
      pedidos.push([url, method]);
      if (url.endsWith('/estado')) return Response.json({ exige_login: true });
      if (url.endsWith('/logout')) return Response.json({ encerradas: 1 });
      return Response.json({ access: 'sintetico', expira_em: new Date(Date.now() + 900_000).toISOString() });
    },
  };
  const outraAba = appReal({ ...opcoes, busca: '?conta=teste-a&google=ok' });
  await outraAba.app.iniciar();
  assert.deepEqual(outraAba.enderecos, ['/?conta=teste-a']);
  assert.deepEqual([...armazenamentoLocal], [['yfinnance.conta', 'teste-a']]);
  assert.equal(outraAba.armazenado.size, 0);

  const janelaInstalada = appReal({ ...opcoes, tenant: null });
  await janelaInstalada.app.iniciar();
  assert.deepEqual(janelaInstalada.enderecos, ['/?conta=teste-a']);
  assert.equal(aberturas, 2);
  await janelaInstalada.app.sair();
  assert.equal(armazenamentoLocal.size, 0);
  assert.equal(janelaInstalada.recargas, 1);
  assert.deepEqual(pedidos, [
    ['/api/t/teste-a/auth/estado', 'GET'], ['/api/t/teste-a/auth/refresh', 'POST'],
    ['/api/t/teste-a/auth/refresh', 'POST'], ['/api/t/teste-a/auth/logout', 'POST'],
  ]);
});

test('só a entrada confirmada com Google na janela Windows segue direto ao painel', async () => {
  const webview = { postMessage() {} };
  for (const [janela, consulta, autentica, esperado] of [
    [webview, '?conta=teste-a&google=ok', true, true],
    [null, '?conta=teste-a&google=ok', true, false],
    [webview, '?conta=teste-a', true, false],
    [webview, '?conta=teste-a&google=ok', false, undefined],
  ]) {
    const decisoes = [];
    const { app, enderecos } = appReal({
      webview: janela, busca: consulta,
      iniciarPrimeiroAcesso(opcoes) { decisoes.push(opcoes.abrirDiretoNoPainel); return true; },
      buscar: async (url) => {
        if (url.endsWith('/auth/estado')) return Response.json({ exige_login: true });
        if (url.endsWith('/auth/refresh')) {
          if (!autentica) return Response.json({ erro: 'sessão inválida' }, { status: 401 });
          return Response.json({ access: 'sintetico', expira_em: new Date(Date.now() + 900_000).toISOString(),
            usuario: { idioma: 'pt-BR' } });
        }
        if (url.endsWith('/base')) return Response.json({ contas: [], banco: { linhas: { transacoes: 0 } } });
        return Response.json({});
      },
    });

    await app.iniciar();

    assert.deepEqual(decisoes, esperado === undefined ? [] : [esperado]);
    assert.deepEqual(enderecos, consulta.includes('google=ok') ? ['/?conta=teste-a'] : []);
  }
});

test('a reabertura esquece a rota após sessão inválida e preserva o marcador após indisponibilidade', async () => {
  for (const [status, erro, preserva] of [
    [401, 'sessão indisponível', false], [404, 'sessão indisponível', false],
    [403, 'conta indisponível', false], [403, 'origem recusada', true],
    [503, 'sessão indisponível', true],
  ]) {
    const armazenamentoLocal = new Map([['yfinnance.conta', 'teste-a']]);
    const pedidos = [];
    const pagina = appReal({ tenant: null, armazenamentoLocal, buscar: async (url) => {
      pedidos.push(url);
      return url === '/api/cadastro/oferta'
        ? Response.json({ google_disponivel: true, cadastro_disponivel: false })
        : Response.json({ erro }, { status });
    } });
    await pagina.app.iniciar();
    const exibido = JSON.stringify(pagina.area.filhos);
    if (preserva) {
      assert.deepEqual(pedidos, ['/api/t/teste-a/auth/refresh']);
      assert.equal(armazenamentoLocal.get('yfinnance.conta'), 'teste-a');
      assert.match(exibido, new RegExp('HTTP ' + status));
    } else {
      assert.deepEqual(pedidos, ['/api/t/teste-a/auth/refresh', '/api/cadastro/oferta']);
      assert.equal(armazenamentoLocal.size, 0);
      assert.match(exibido, /Entrar com Google/);
      const google = pagina.area.querySelector('.acao--google');
      assert.equal(google.attrs.texto, 'Entrar com Google');
      assert.equal(google.filhos[0].attrs.src, '/google-g.png');
      assert.equal(google.filhos[0].attrs.alt, '');
      assert.doesNotMatch(exibido, /Criar conta/);
    }
    assert.deepEqual(pagina.enderecos, []);
  }
});

test('cadastro vincula os planos ao aviso de cancelamento ou ao aviso de sandbox', async () => {
  for (const [idiomaSalvo, teste, aviso] of [
    ['pt-BR', false, /antes do fim do teste.*assinatura será cancelada/],
    ['en-US', false, /before your trial ends.*subscription will be canceled/],
    ['pt-BR', true, /não faz cobranças reais/],
    ['en-US', true, /You won’t be charged/],
  ]) {
    const pagina = appReal({ tenant: null, busca: '?cadastro=1', idiomaSalvo, buscar: async url => {
      assert.equal(url, '/api/cadastro/oferta');
      return Response.json({ teste, dias_de_teste: 3,
        planos: [{ id: 'basico', moeda: 'brl', intervalo: 'month', intervalo_total: 1, centavos: 1190 }] });
    } });
    await pagina.app.iniciar();
    assert.match(pagina.area.querySelector('#cadastro-plano-termos').attrs.texto, aviso);
    assert.match(pagina.area.querySelector('.cadastro__radio').attrs['aria-describedby'], /\bcadastro-plano-termos\b/);
  }
});

test('no Windows a entrada Google libera outra tentativa ao cancelar ou expirar', async () => {
  const webview = new EventTarget();
  const mensagens = [];
  webview.postMessage = (mensagem) => mensagens.push(mensagem);
  const iniciouResgate = Promise.withResolvers();
  const respostaResgate = Promise.withResolvers();
  const pagina = appReal({
    tenant: null, webview,
    buscar: async (url) => {
      if (url === '/api/cadastro/google/desktop/resgatar') {
        iniciouResgate.resolve();
        return respostaResgate.promise;
      }
      assert.equal(url, '/api/cadastro/oferta');
      return Response.json({ google_disponivel: true, cadastro_disponivel: false });
    },
  });
  await pagina.app.iniciar();
  const { filhos } = pagina.area.querySelector('.google-entrada');
  const [botao, aviso, erro] = filhos.filter(Boolean);
  assert.deepEqual(Array.from(filhos.filter((no) => no?.tag === 'button'), (no) => no.attrs.texto), ['Entrar com Google']);
  assert.equal(pagina.pressionarTecla('Escape'), false);

  let tentativa = botao.attrs.onclick();
  assert.match(aviso.textContent, /Esc cancela/);
  assert.equal(pagina.pressionarTecla('Tab'), false);
  assert.equal(pagina.pressionarTecla('Escape'), true);
  await tentativa;
  assert.equal(aviso.textContent, '');
  assert.equal(erro.textContent, '');
  assert.equal(pagina.pressionarTecla('Escape'), false);
  assert.deepEqual(mensagens, ['iniciar-google-desktop', 'cancelar-google-desktop']);

  tentativa = botao.attrs.onclick();
  webview.dispatchEvent(new MessageEvent('message', {
    data: { tipo: 'google-desktop', erro: true, motivo: 'expirado' },
  }));
  await tentativa;
  assert.match(erro.textContent, /entrada com Google expirou/i);
  assert.equal(pagina.foco, erro);
  assert.equal(aviso.textContent, '');
  assert.equal(pagina.pressionarTecla('Escape'), false);
  assert.deepEqual(pagina.enderecos, []);

  tentativa = botao.attrs.onclick();
  assert.equal(erro.textContent, '');
  webview.dispatchEvent(new MessageEvent('message', {
    data: { tipo: 'google-desktop', codigo: 'a'.repeat(43), verificador: 'b'.repeat(43) },
  }));
  await iniciouResgate.promise;
  assert.match(aviso.textContent, /Concluindo a entrada/);
  assert.equal(pagina.pressionarTecla('Escape'), false);
  respostaResgate.resolve(Response.json({ url: '/?conta=teste-a&google=ok' }));
  await tentativa;
  assert.ok(pagina.enderecos.includes('/?conta=teste-a&google=ok'));
  assert.deepEqual(mensagens, ['iniciar-google-desktop', 'cancelar-google-desktop', 'iniciar-google-desktop', 'iniciar-google-desktop']);
});

test('retornos de Checkout e falha Google têm prioridade sobre a rota lembrada', async () => {
  const armazenamentoLocal = new Map([['yfinnance.conta', 'teste-a']]);
  const pedidos = [];
  const opcoes = { tenant: null, armazenamentoLocal, buscar: async (url, { method }) => {
    pedidos.push([url, method]);
    return Response.json({ google_disponivel: true });
  } };
  const checkout = appReal({ ...opcoes, busca: '?checkout=cs_test_sintetico' });
  await checkout.app.iniciar();
  assert.match(JSON.stringify(checkout.area.filhos), /Crie uma senha/);
  assert.deepEqual(pedidos, [['/api/cadastro/email', 'GET']]);

  const semVinculo = appReal({ ...opcoes, busca: '?google=sem-vinculo' });
  await semVinculo.app.iniciar();
  assert.match(JSON.stringify(semVinculo.area.filhos), /não está vinculada/);
  assert.deepEqual(semVinculo.enderecos, ['/']);
  assert.deepEqual(pedidos, [['/api/cadastro/email', 'GET'], ['/api/cadastro/oferta', 'GET']]);
  assert.equal(armazenamentoLocal.get('yfinnance.conta'), 'teste-a');
});

test('a entrada oferece somente o instalador aprovado para a origem e publicação correspondentes', async () => {
  const hml = 'https://yfinnance-hml.ytech.app.br';
  const prd = 'https://yfinnance.ytech.app.br';
  for (const [origem, publicacaoWindows, arquivo] of [
    [hml, 'available', 'yFinnance-HML-Setup-x64.exe'],
    [prd, 'production', 'yFinnance-Setup-x64.exe'],
    [hml, 'production'], [prd, 'available'], [prd], ['https://preview.test', 'production'],
  ]) {
    const pagina = appReal({
      tenant: null, origem, publicacaoWindows,
      buscar: async () => Response.json({ cadastro_disponivel: false }),
    });
    await pagina.app.iniciar();
    assert.equal(pagina.area.querySelector('.entrada__privacidade').attrs.href, '/privacidade.html');
    const link = pagina.area.querySelector('.acao--baixar-windows');
    if (arquivo) {
      assert.equal(link.attrs.href, '/downloads/' + arquivo);
      assert.equal(link.attrs.download, '');
      const rotulo = link.filhos[1].attrs.texto;
      assert.equal(rotulo.includes('(HML)'), origem === hml);
    } else {
      assert.equal(link, null);
    }
  }
});

test('navegação pendente avisa imediatamente e mantém os dados até o último destino', async () => {
  const antiga = Promise.withResolvers();
  const recente = Promise.withResolvers();
  const { app, area, estadoDaNavegacao } = appReal({ telas: {
    planos: { titulo: 'Planejar', render: () => antiga.promise },
    contas: { titulo: 'Contas', render: () => recente.promise },
  } });
  const painelAnterior = { texto: 'Saldo atual' };
  area.replaceChildren(painelAnterior);

  const primeira = app.navegar('planos');
  assert.match(estadoDaNavegacao.textContent, /Carregando Planejar/);
  assert.equal(area.atributos.get('aria-busy'), 'true');
  assert.equal(area.filhos[0], painelAnterior);

  const segunda = app.navegar('contas');
  antiga.reject(new Error('falha da navegação antiga'));
  await primeira;
  assert.match(estadoDaNavegacao.textContent, /Carregando Contas/);
  assert.equal(area.atributos.get('aria-busy'), 'true');
  assert.equal(area.filhos[0], painelAnterior);

  const painelAtual = { texto: 'Contas carregadas' };
  recente.resolve(painelAtual);
  await segunda;
  assert.equal(area.filhos[0], painelAtual);
  assert.equal(estadoDaNavegacao.textContent, '');
  assert.equal(area.atributos.has('aria-busy'), false);
});

test('falha de rede ao navegar pode repetir o destino sem recarregar a aplicação', async () => {
  const painel = { texto: 'Contas carregadas' };
  let falhar = true;
  const cenario = appReal({ telas: {
    contas: { titulo: 'Contas', async render(args) {
      assert.equal(args[0], 'detalhe');
      if (falhar) throw Object.assign(new Error('Não foi possível conectar ao servidor.'), { codigo: 'rede' });
      return painel;
    } },
  } });
  const { app, area } = cenario;

  await app.navegar({ nome: 'contas', args: ['detalhe'] });
  assert.match(JSON.stringify(area.filhos), /Sem conexão com o servidor/);
  const botao = area.querySelector('button');
  assert.ok(botao);

  falhar = false;
  await botao.attrs.onclick();
  assert.equal(area.filhos[0], painel);
  assert.equal(cenario.recargas, 0);
});

test('tentar novamente após atualização transfere foco do botão removido e preserva foco em modal externo', async () => {
  let falhar = true;
  const cenario = appReal({ telas: {
    contas: { titulo: 'Contas', async render() {
      if (falhar) throw Object.assign(new Error('Não foi possível conectar ao servidor.'), { codigo: 'rede' });
      return { texto: 'Contas carregadas' };
    } },
  } });
  const { app, area, el } = cenario;
  const campoDoModal = el('input');
  campoDoModal.focus();

  await app.navegar('contas', { preservarModal: true });
  assert.equal(cenario.foco, campoDoModal);

  const botao = area.querySelector('button');
  botao.focus();
  await botao.attrs.onclick();
  const novoBotao = area.querySelector('button');
  assert.notEqual(novoBotao, botao);
  assert.equal(cenario.foco, novoBotao, 'um novo erro deve manter o foco na ação de recuperação');

  falhar = false;
  await novoBotao.attrs.onclick();
  assert.equal(cenario.foco, area, 'a tela carregada deve receber o foco do botão removido');

  campoDoModal.focus();
  await app.navegar('contas', { preservarModal: true });
  assert.equal(cenario.foco, campoDoModal);
});
