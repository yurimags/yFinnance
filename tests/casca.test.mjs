import test from 'node:test';
import assert from 'node:assert/strict';
import { AREAS, resolverRota } from '../src/web/casca.js';
test('as rotas antigas abrem a área nova certa', () => {
  assert.deepEqual(resolverRota('painel'), { area: 'resumo', tela: 'painel' });
  assert.deepEqual(resolverRota('transacoes'), { area: 'lancamentos', tela: 'transacoes' });
  assert.deepEqual(resolverRota('orcamentos'), { area: 'planos', tela: 'orcamentos' });
  assert.deepEqual(resolverRota('assinaturas'), { area: 'planos', tela: 'assinaturas' });
  assert.deepEqual(resolverRota('categorias'), { area: 'mais', tela: 'categorias' });
  assert.deepEqual(resolverRota('ajustes'), { area: 'mais', tela: 'ajustes' });
  assert.deepEqual(resolverRota('relatorios'), { area: 'resumo', tela: 'relatorios' });
});
test('rota desconhecida, vazia ou hostil abre o Resumo', () => {
  for (const r of ['', 'nao-existe', '__proto__', 'constructor', undefined]) {
    assert.deepEqual(resolverRota(r), { area: 'resumo', tela: 'painel' });
  }
});
test('são quatro áreas, nesta ordem', () => {
  assert.deepEqual(AREAS.map((a) => a.id), ['resumo', 'lancamentos', 'planos', 'mais']);
});

test('áreas novas e telas secundárias conservam o destino',()=>{ for (const [r,area,tela] of [['resumo','resumo','painel'],['lancamentos','lancamentos','transacoes'],['planos','planos','planos'],['mais','mais','mais'],['faturas','lancamentos','faturas'],['importar','lancamentos','importar'],['fluxo','planos','fluxo'],['contas','mais','contas']]) assert.deepEqual(resolverRota(r),{area,tela}); });

test('Telegram, WhatsApp e Aparência mantêm Perfil selecionado', () => {
  for (const tela of ['telegram', 'whatsapp', 'aparencia']) {
    assert.deepEqual(resolverRota(tela), { area: 'mais', tela });
  }
});

test('as telas de assinatura, dados e saída mantêm Mais selecionado', () => {
  for (const tela of ['minha-assinatura', 'meus-dados', 'sair']) {
    assert.deepEqual(resolverRota(tela), { area: 'mais', tela });
  }
});


/** Revisão independente: módulo real; DOM é uma fronteira instrumental, não layout de navegador. */
import fs from 'node:fs';
import { escolherTransicao, criarControladorSlider, capturarPainel, prepararPaineis } from '../src/web/motion-slider.js';

test('review: direção vertical das quatro áreas, horizontal das subabas e reverso', () => {
  for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
    if (a !== b) assert.deepEqual(escolherTransicao({ area: a, indice: -1 }, { area: b, indice: -1 }), { eixo: 'y', sentido: Math.sign(b - a) });
  }
  for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) if (a !== b) assert.deepEqual(escolherTransicao({ area: 1, indice: a }, { area: 1, indice: b }), { eixo: 'x', sentido: Math.sign(b - a) });
  for (const [a, b] of [[null,{area:0,indice:0}],[{area:0,indice:0},null],[{area:0,indice:0},{area:0,indice:0}],[{area:NaN,indice:0},{area:1,indice:0}],[{area:-1,indice:0},{area:1,indice:0}],[{area:1,indice:-1},{area:1,indice:0}]]) assert.equal(escolherTransicao(a,b),null);
});

function motor(op = {}) {
  const tarefas = new Map(), execucoes = [], paineis = [];let numero=0, permitido=true;
  const slider = criarControladorSlider({
    animate: op.ausente ? null : (_a,_b,callbacks) => { if(op.falha)throw Error('motor falhou');const c={callbacks,cancelados:0,cancel(){this.cancelados++;callbacks.onUpdate(.99);callbacks.onComplete();}};execucoes.push(c);if(op.sincrono)callbacks.onComplete();return c; },
    preparar: () => {const p={pinturas:[],limpezas:0,pintar(n){this.pinturas.push(n);},limpar(){this.limpezas++;}};paineis.push(p);return p;},
    permitido:()=>permitido, agendar:(fn,ms)=>{assert.ok(ms>0&&ms<=1000);tarefas.set(++numero,fn);return numero;},cancelarAgenda:id=>tarefas.delete(id),
  });
  return {slider,tarefas,execucoes,paineis,bloquear(){permitido=false;},ir(a={area:0,indice:0},b={area:1,indice:0}){slider.transicionar(a,b);}};
}

test('review: clique rápido e callbacks tardios nunca reabrem nem apagam a execução atual', () => {
  const m=motor();m.ir();const velha=m.execucoes[0];m.ir({area:1,indice:0},{area:2,indice:0});
  assert.equal(m.paineis[0].limpezas,1);const pinturas=m.paineis[0].pinturas.length;
  velha.callbacks.onUpdate(.5);velha.callbacks.onComplete();assert.equal(m.paineis[0].pinturas.length,pinturas);assert.equal(m.paineis[1].limpezas,0);
  m.execucoes[1].callbacks.onComplete();m.slider.cancelar();assert.equal(m.paineis[1].limpezas,1);assert.equal(m.tarefas.size,0);
});

test('review: motor ausente/falho/síncrono, fallback e bloqueio dinâmico deixam estado final', () => {
  for(const op of[{ausente:true},{falha:true},{sincrono:true}]){const m=motor(op);assert.doesNotThrow(()=>m.ir());assert.equal(m.tarefas.size,0);assert.ok(m.paineis.every(p=>p.limpezas===1));}
  const pausado=motor();pausado.ir();[...pausado.tarefas.values()][0]();assert.equal(pausado.paineis[0].limpezas,1);assert.equal(pausado.tarefas.size,0);
  for(const motivo of['reduced','hidden','logout','ocultar valores']){const m=motor();m.ir();m.bloquear();m.execucoes[0].callbacks.onUpdate(.2);assert.equal(m.paineis[0].limpezas,1,motivo);assert.equal(m.tarefas.size,0);m.ir();assert.equal(m.execucoes.length,1,motivo);}
});

// Só implementa a superfície DOM consumida pelo helper real: propriedades,
// atributos, árvore e estilos. Não simula medidas CSS, foco nativo ou viewport.
function estilo() {
  const dados=new Map();const api={getPropertyValue:n=>dados.get(n)?.valor??'',getPropertyPriority:n=>dados.get(n)?.prioridade??'',setProperty(n,v,p=''){dados.set(n,{valor:String(v),prioridade:p});},removeProperty(n){const v=dados.get(n)?.valor??'';dados.delete(n);return v;},copiar(){const e=estilo();for(const[n,v]of dados)e.setProperty(n,v.valor,v.prioridade);return e;}};
  return new Proxy(api,{get:(o,k)=>k in o?o[k]:o.getPropertyValue(String(k).replace(/[A-Z]/g,c=>'-'+c.toLowerCase())),set:(o,k,v)=>{o.setProperty(String(k).replace(/[A-Z]/g,c=>'-'+c.toLowerCase()),v);return true;}});
}
class No {
  constructor(tag='div',classes='',texto=''){this.tagName=tag;this.nodeType=1;this.attrs=new Map();this.childNodes=[];this.parentElement=null;this.style=estilo();this.rect={top:20,left:16,width:343,height:300};this.focos=0;if(classes)this.setAttribute('class',classes);if(texto)this.append(new Texto(texto));}
  get attributes(){return [...this.attrs].map(([name,value])=>({name,value}));}
  get className(){return this.getAttribute('class')??'';}set className(v){this.setAttribute('class',v);}
  get classList(){const n=this;return{contains:c=>n.className.split(/\s+/).includes(c),add(...cs){n.className=[...new Set([...n.className.split(/\s+/).filter(Boolean),...cs])].join(' ');},remove(...cs){n.className=n.className.split(/\s+/).filter(c=>!cs.includes(c)).join(' ');}};}
  get children(){return this.childNodes.filter(n=>n.nodeType===1);}get isConnected(){return this.tagName==='body'||Boolean(this.parentElement?.isConnected);}
  get textContent(){return this.childNodes.map(c=>c.textContent).join('');}
  getAttribute(n){return this.attrs.has(n)?this.attrs.get(n):null;}setAttribute(n,v){this.attrs.set(n,String(v));}removeAttribute(n){this.attrs.delete(n);}hasAttribute(n){return this.attrs.has(n);}
  matches(sel){return sel.split(',').some(s=>{s=s.trim();if(s==='*')return true;if(s.startsWith('.'))return this.classList.contains(s.slice(1));if(s.startsWith('['))return this.hasAttribute(s.slice(1,-1));return this.tagName===s;});}
  querySelectorAll(sel){const diretos=sel.split(',').every(s=>s.trim().startsWith(':scope > '));const simples=sel.replaceAll(':scope > ','');const todos=[];const visitar=n=>{for(const c of n.children){todos.push(c);if(!diretos)visitar(c);}};visitar(this);return todos.filter(n=>n.matches(simples));}
  append(...nos){for(const n of nos){n.remove();n.parentElement=this;this.childNodes.push(n);}}
  remove(){if(this.parentElement){const p=this.parentElement;p.childNodes.splice(p.childNodes.indexOf(this),1);this.parentElement=null;}}
  replaceWith(...nos){const pai=this.parentElement;if(!pai)return;let indice=pai.childNodes.indexOf(this);this.remove();for(const n of nos){n.remove();n.parentElement=pai;pai.childNodes.splice(indice++,0,n);}}
  contains(n){return n===this||this.children.some(c=>c.contains(n));}
  cloneNode(profundo){const n=new No(this.tagName);n.attrs=new Map(this.attrs);n.style=this.style.copiar();n.rect={...this.rect};if(profundo)n.append(...this.childNodes.map(c=>c.cloneNode(true)));return n;}
  getBoundingClientRect(){return this.rect;}focus(){this.focos++;}
}
class Texto extends No {constructor(texto){super('#text');this.nodeType=3;this.texto=texto;}get textContent(){return this.texto;}cloneNode(){return new Texto(this.texto);}}
function fronteira(){const body=new No('body'),conteudo=new No('main');conteudo.setAttribute('id','conteudo');body.append(conteudo);const doc={body,documentElement:{clientHeight:800},defaultView:{innerHeight:800,getComputedStyle:n=>({transform:n.style.transform||'none'})},createElement:tag=>new No(tag)};return{body,conteudo,doc};}
function painel(){const p=new No('section','secao');p.setAttribute('id','painel');const b=new No('button','', 'Ação');b.setAttribute('id','acao');b.setAttribute('name','acao');b.setAttribute('onclick','mutar()');b.setAttribute('aria-controls','conteudo');p.append(b);return p;}

test('review DOM: clone não duplica identidade/ação; ghost fica fora do conteúdo e limpar é idempotente', () => {
  const f=fronteira(),a=painel(),b=painel();f.conteudo.append(a);const snapshot=capturarPainel(a);a.remove();f.conteudo.append(b);
  assert.equal(snapshot.copia.hasAttribute('id'),false);const cb=snapshot.copia.children[0];assert.equal(cb.hasAttribute('id'),false);assert.equal(cb.hasAttribute('name'),false);assert.equal(cb.hasAttribute('onclick'),false);assert.equal(cb.hasAttribute('aria-controls'),false);assert.equal(cb.disabled,true);
  const p=prepararPaineis({origem:snapshot,destino:b,transicao:{eixo:'y',sentido:1},documento:f.doc});assert.ok(p);p.pintar(.5);
  const ghost=f.body.children.find(n=>n!==f.conteudo);assert.ok(ghost);assert.equal(f.conteudo.contains(ghost),false);assert.equal(ghost.getAttribute('aria-hidden'),'true');assert.equal(ghost.hasAttribute('inert'),true);assert.equal(b.focos,0);
  p.limpar();p.limpar();assert.equal(f.body.children.length,1);assert.equal(b.style.transform,'');assert.equal(f.conteudo.style.getPropertyValue('clip-path'),'');
});

test('review DOM: snapshot usa cifras FINAIS e remove estado parcial de Cartões', () => {
  const p=painel(),card=new No('div','cartao'),valor=new No('span','motion-cifra');card.setAttribute('data-motion-cartao','');card.style.opacity='.2';card.style.translate='0 12px';
  valor.append(new No('span','motion-cifra-final','R$ 1.234,56'),new No('span','motion-cifra-visual','R$ 12,34'));card.append(valor);p.append(card);
  const c=capturarPainel(p).copia;assert.ok(c.textContent.includes('R$ 1.234,56'));assert.ok(!c.textContent.includes('R$ 12,34'));assert.equal(c.querySelectorAll('.motion-cifra-final').length,0);assert.equal(c.querySelectorAll('.motion-cifra-visual').length,0);assert.equal(c.querySelectorAll('[data-motion-cartao]').length,0);assert.equal(c.querySelectorAll('.cartao')[0].style.opacity,'1');assert.equal(c.querySelectorAll('.cartao')[0].style.translate,'none');
});

test('review DOM: slider restaura transform e priority, sem ressuscitar translate alterado pelo Cards', () => {
  const f=fronteira(),a=painel(),b=painel();f.conteudo.append(a);const origem=capturarPainel(a);a.remove();f.conteudo.append(b);b.style.setProperty('transform','rotate(3deg)','important');b.style.translate='0 12px';
  const p=prepararPaineis({origem,destino:b,transicao:{eixo:'x',sentido:1},documento:f.doc});assert.ok(p);p.pintar(.4);assert.ok(b.style.transform.includes('rotate(3deg)'));
  b.style.translate='none';p.limpar();assert.equal(b.style.translate,'none','cleanup não pode restaurar estado parcial de outro controlador');assert.equal(b.style.transform,'rotate(3deg)');assert.equal(b.style.getPropertyPriority('transform'),'important');
});

test('review DOM: subabas do Extrato movem só conteúdo, preservando topo e trilho', () => {
  const f=fronteira();const tela=()=>{const n=new No('div','lancamentos');n.append(new No('header','lancamentos__topo'),new No('nav','lancamentos__abas'),new No('section','lancamentos__lista'));return n;};
  const a=tela(),b=tela();f.conteudo.append(a);const origem=capturarPainel(a);a.remove();f.conteudo.append(b);
  const p=prepararPaineis({origem,destino:b,transicao:{eixo:'x',sentido:-1},documento:f.doc});assert.ok(p);p.pintar(.25);
  assert.equal(b.children[0].style.transform,'');assert.equal(b.children[1].style.transform,'');assert.ok(b.children[2].style.transform);
  assert.equal(origem.copia.children[0].style.visibility,'hidden');assert.equal(origem.copia.children[1].style.visibility,'hidden');
  p.limpar();assert.equal(b.children[2].style.transform,'');assert.equal(f.body.children.length,1);
});

test('review DOM: destino desconectado ou falha do motor não deixam ghost nem estilos', () => {
  const f=fronteira(),a=painel(),b=painel();f.conteudo.append(a);const origem=capturarPainel(a);a.remove();f.conteudo.append(b);
  const controlador=criarControladorSlider({animate(){throw Error('motor falhou');},preparar:t=>prepararPaineis({origem,destino:b,transicao:t,documento:f.doc})});controlador.transicionar({area:0,indice:0},{area:1,indice:0});assert.equal(f.body.children.length,1);assert.equal(b.style.transform,'');
  const p=prepararPaineis({origem:capturarPainel(b),destino:b,transicao:{eixo:'y',sentido:-1},documento:f.doc});p.pintar(.2);b.remove();p.pintar(.3);assert.equal(f.body.children.length,1);assert.equal(b.style.transform,'');
});

test('review adapter: observa troca interna do Extrato e possui cancelamento explícito nas fronteiras privadas', () => {
  const s=fs.readFileSync(new URL('../src/web/motion-interface.js',import.meta.url),'utf8');
  assert.match(s,/observe\(conteudo,\s*\{[^}]*childList:\s*true[^}]*subtree:\s*true[^}]*data-atual/s);
  for(const evento of ['visibilitychange','pagehide','hashchange'])assert.ok(s.includes(evento),evento);
  for(const classe of ['sem-casca','valores-ocultos'])assert.ok(s.includes(classe),classe);
  assert.ok(s.includes('reduzir.addEventListener'));assert.match(s,/ROTAS\.has/,'unknown não pode ganhar a posição de Resumo por fallback');
});

test('o endereço do Open Finance volta a Mais quando o ambiente não habilita a integração', () => {
  assert.deepEqual(resolverRota('open-finance'), { area: 'mais', tela: 'mais' });
});

test('o ambiente com Open Finance abre a tela de conexões dentro de Mais', () => {
  assert.deepEqual(resolverRota('open-finance', { openFinanceDisponivel: true }), {
    area: 'mais', tela: 'open-finance',
  });
});
