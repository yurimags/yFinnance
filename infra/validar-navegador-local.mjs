import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { amostrasDoBanco, bancosSinteticos } from './amostras-bancarias-sinteticas.mjs';
const argumento=(nome)=>process.argv.find(a=>a.startsWith(`--${nome}=`))?.split('=').slice(1).join('=');
const modulo=argumento('playwright');
if(!modulo)throw Error('Informe --playwright=<caminho do index.mjs instalado>; nenhuma instalação automática.');
const {chromium}=await import(pathToFileURL(path.resolve(modulo)).href);
const origem='https://localhost:3187';
const dir='docs/evidencias/lancamento-2026-12-07/navegador';
fs.mkdirSync(dir,{recursive:true});
const resultado={origem,dados:'sintéticos',api:'real; complementos de perda de resposta e logout 500 identificados',verificacoes:[],capturas:[],erros:[]};
const b=await chromium.launch({headless:true,...(argumento('chromium')?{executablePath:argumento('chromium')}: {})});
const verificar=(nome,condicao)=>{assert.ok(condicao,nome);resultado.verificacoes.push(nome);};
const api=(p,caminho,opcoes={})=>p.evaluate(async([c,o])=>(await import('/app.js')).api(c,o),[caminho,opcoes]);
const login=async(p,tenant,email)=>{
  await p.goto(`${origem}/?conta=${tenant}`);
  await p.getByLabel('E-mail',{exact:true}).fill(email);
  await p.getByLabel('Senha',{exact:true}).fill('Sintetica-QA-2026!teste');
  const resposta=p.waitForResponse(r=>r.url().endsWith('/auth/login')&&r.request().method()==='POST');
  await p.getByRole('button',{name:'Entrar',exact:true}).click();
  const r=await resposta;assert.equal(r.status(),200);const dados=await r.json();
  await p.waitForLoadState('networkidle');
  for(let i=0;i<3 && await p.getByRole('button',{name:'Pular',exact:true}).isVisible();i++){
    await p.getByRole('button',{name:'Pular',exact:true}).click();await p.waitForLoadState('networkidle');
  }
  return dados.access;
};
try{
  const c=await b.newContext({ignoreHTTPSErrors:true,reducedMotion:'reduce',viewport:{width:1280,height:900}});
  const p=await c.newPage();p.on('pageerror',e=>resultado.erros.push(e.message));
  const access=await login(p,'teste-qa-alfa','alfa@qa.invalid');
  verificar('login pela interface HTTPS',Boolean(access));
  // Reload usa o cookie real e rotaciona o refresh; duas abas compartilham o mesmo cookie.
  const outra=await c.newPage();
  await Promise.all([p.reload(),outra.goto(`${origem}/?conta=teste-qa-alfa`)]);
  await Promise.all([p.waitForLoadState('networkidle'),outra.waitForLoadState('networkidle')]);
  verificar('recarga e renovação simultânea em duas abas',(await api(p,'/api/auth/eu')).usuario!==null && (await api(outra,'/api/auth/eu')).usuario!==null);
  await outra.close();
  const contas=await api(p,'/api/contas');
  let cc=contas.contas.find(x=>x.tipo==='conta_corrente');
  if(!cc)cc=await api(p,'/api/contas',{metodo:'POST',corpo:{nome:'Conta QA sintética',tipo:'conta_corrente',data_saldo_inicial:'2026-12-01',saldo_inicial_centavos:100000}});
  await p.reload();await p.waitForLoadState('networkidle');
  const antes=(await api(p,'/api/transacoes')).total;
  await p.getByRole('button',{name:'+ Novo lançamento',exact:true}).click();
  await p.locator('#lanc-valor').fill('28,70');await p.getByLabel('Descrição',{exact:true}).fill('Compra UI sintética');
  const grava=p.waitForResponse(r=>r.url().endsWith('/transacoes')&&r.request().method()==='POST');
  await p.getByRole('button',{name:'Lançar',exact:true}).click();verificar('lançamento pela folha real',(await grava).status()===201);
  await p.locator('dialog[open]').waitFor({state:'hidden'});
  verificar('lançamento UI gravou exatamente uma linha',(await api(p,'/api/transacoes')).total===antes+1);
  const chave=`qa-${Date.now()}`;
  const pedido={conta_id:cc.conta_id,data:'2026-12-07',descricao:'CRUD sintético',valor_centavos:-1234,chave_idempotencia:chave};
  const [a,r]=await Promise.all([api(p,'/api/transacoes',{metodo:'POST',corpo:pedido}),api(p,'/api/transacoes',{metodo:'POST',corpo:pedido})]);
  verificar('API real idempotência concorrente manual',a.transacao_id===r.transacao_id);
  const editado=await api(p,`/api/transacoes/${a.transacao_id}`,{metodo:'PUT',corpo:{descricao:'CRUD editado sintético'}});
  verificar('edição real',editado.descricao==='CRUD editado sintético');
  await api(p,`/api/transacoes/${a.transacao_id}`,{metodo:'DELETE'});
  verificar('exclusão real de lançamento sintético',true);
  const pc={conta_id:cc.conta_id,descricao:'Parcelado QA',valor_total_centavos:10001,numero_parcelas:3,data_primeira_parcela:'2026-12-07',chave_idempotencia:`${chave}-parcelas`};
  const [pa,pb]=await Promise.all([api(p,'/api/parcelamentos',{metodo:'POST',corpo:pc}),api(p,'/api/parcelamentos',{metodo:'POST',corpo:pc})]);
  verificar('API real parcelamento concorrente com residual',pa.parcelamento_id===pb.parcelamento_id&&pa.soma_parcelas===-10001&&pa.parcelas.length===3);
  const cartao=await api(p,'/api/contas',{metodo:'POST',corpo:{nome:`Cartão ${chave}`,tipo:'cartao_credito',data_saldo_inicial:'2026-11-01',saldo_inicial_centavos:0,dia_fechamento:20,dia_vencimento:27}});
  await api(p,'/api/transacoes',{metodo:'POST',corpo:{conta_id:cartao.conta_id,data:'2026-11-02',descricao:'Compra cartão sintética',valor_centavos:-10000,metodo:'credito',chave_idempotencia:`${chave}-cartao`}});
  await api(p,'/api/faturas/vincular',{metodo:'POST',corpo:{conta_id:cartao.conta_id}});
  const fatura=(await api(p,'/api/faturas',{query:{conta_id:cartao.conta_id}})).faturas.find(f=>f.mes_referencia==='2026-11');
  verificar('compra vinculada à fatura real',fatura?.total_centavos===-10000);
  const totalAntes=(await api(p,'/api/transacoes/totais')).resultado;
  const pagamentos=await p.evaluate(async({id,conta})=>{
    const {api}=await import('/app.js');
    return Promise.all([1,2].map(async()=>{try{return {ok:true,dados:await api(`/api/faturas/${id}/pagamento`,{metodo:'POST',corpo:{conta_origem_id:conta,data:'2026-12-07'}})};}catch(e){return {ok:false,status:e.status};}}));
  },{id:fatura.fatura_id,conta:cc.conta_id});
  verificar('pagamento concorrente real: um sucesso e um conflito',pagamentos.filter(x=>x.ok).length===1&&pagamentos.find(x=>!x.ok)?.status===409);
  verificar('pagamento de fatura não duplica a despesa',(await api(p,'/api/transacoes/totais')).resultado===totalAntes);
  await api(p,`/api/faturas/${fatura.fatura_id}/pagamento`,{metodo:'DELETE'});
  verificar('desfazer pagamento preserva a compra',(await api(p,`/api/faturas/${fatura.fatura_id}`)).total_pago_centavos===0);
  const cat=(await api(p,'/api/categorias')).categorias.find(x=>x.nome==='Mercado');
  await api(p,'/api/orcamentos',{metodo:'PUT',corpo:{categoria_id:cat.categoria_id,mes:'2026-12',valor_centavos:50000,rollover:1}});
  verificar('orçamento real',(await api(p,'/api/orcamentos',{query:{mes:'2026-12'}})).situacao!==undefined);
  await api(p,'/api/assinaturas',{metodo:'POST',corpo:{nome:`Recorrência ${chave}`,conta_id:cc.conta_id,valor_centavos:5000,periodicidade:'mensal',dia_cobranca:5,data_inicio:'2026-12-01'}});
  verificar('recorrência real',(await api(p,'/api/assinaturas')).assinaturas.length>0);
  verificar('relatório real',(await api(p,'/api/relatorios/por_categoria',{query:{de:'2026-12-01',ate:'2026-12-31'}}))!==null);
  for(const caso of amostrasDoBanco(bancosSinteticos[0]).filter(x=>!x.cartao)){
    const conta=await api(p,'/api/contas',{metodo:'POST',corpo:{nome:`Importação ${caso.chave} ${chave}`,tipo:'conta_corrente',data_saldo_inicial:'2026-12-01',saldo_inicial_centavos:10000}});
    const enviar=()=>p.evaluate(async({nome,base64})=>{
      const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));const form=new FormData();form.append('arquivo',new Blob([bytes]),nome);
      return (await import('/app.js')).api('/api/importar/upload',{metodo:'POST',formulario:form});
    },{nome:caso.nome,base64:caso.dados.toString('base64')});
    const arquivo=await enviar();const parametros={arquivo_id:arquivo.arquivo_id,conta_id:conta.conta_id,formato:caso.formato,...caso.opcoes};
    const previa=await api(p,'/api/importar/previa',{metodo:'POST',corpo:parametros});
    verificar(`${caso.chave}: upload e prévia reais`,previa.itens.length===3);
    const corpo={...parametros,hashes_aceitos:previa.itens.map(i=>i.hash_dedupe)};
    if(caso.ocr){const recusado=await p.evaluate(async(corpo)=>{try{await (await import('/app.js')).api('/api/importar/confirmar',{metodo:'POST',corpo});return false;}catch(e){return e.status===409;}},corpo);verificar('PDF OCR exige revisão antes de gravar',recusado);}
    const lote=await api(p,'/api/importar/confirmar',{metodo:'POST',corpo:{...corpo,revisado:!!caso.ocr}});
    verificar(`${caso.chave}: confirmação real`,lote.gravadas===3);
    const repetido=await enviar();const novaPrevia=await api(p,'/api/importar/previa',{metodo:'POST',corpo:{...parametros,arquivo_id:repetido.arquivo_id}});
    verificar(`${caso.chave}: reenvio deduplicado`,novaPrevia.resumo.duplicadas===3);
    const reversao=await api(p,`/api/importar/lotes/${lote.lote_id}`,{metodo:'DELETE'});
    verificar(`${caso.chave}: reversão real`,reversao.removidas===3);
  }
  const exportacao=await api(p,'/api/exportar',{metodo:'POST'});
  verificar('exportação sem hashes ou sessões',!JSON.stringify(exportacao).match(/senha_hash|senha_sal|senha_params|token_hash|"sessoes"/));
  const trocado=await c.request.get(`${origem}/api/t/teste-qa-beta/transacoes`,{headers:{Authorization:`Bearer ${access}`}});
  verificar('token de alfa recusado em beta',trocado.status()===401);
  const beta=await b.newContext({ignoreHTTPSErrors:true,reducedMotion:'reduce'});const pBeta=await beta.newPage();
  await login(pBeta,'teste-qa-beta','beta@qa.invalid');
  verificar('beta permanece vazio após todas as escritas de alfa',(await api(pBeta,'/api/transacoes')).total===0);
  await beta.close();
  // Sincroniza o cache da casca depois das operações feitas pela API real.
  await p.reload();await p.waitForLoadState('networkidle');
  for(const largura of [1280,375])for(const tema of ['claro','escuro'])for(const rota of ['resumo','lancamentos','planos','mais']){
    await p.setViewportSize({width:largura,height:900});
    await p.evaluate(async({tema,rota})=>{const t=await import('/tema.js');localStorage.setItem(t.CHAVE,tema);t.aplicar(tema);location.hash=`#/${rota}`;},{tema,rota});
    const titulo=rota==='resumo'?/Olá/:({lancamentos:'Extrato',planos:'Planejar',mais:'Perfil'})[rota];
    await p.getByRole('heading',{level:1,name:titulo}).waitFor();
    await p.waitForFunction(()=>![...document.querySelectorAll('main *')].some(n=>n.childElementCount===0 && /^Carregando/.test(n.textContent.trim())));
    await p.waitForLoadState('networkidle');
    const dimensoes=await p.evaluate(()=>({pagina:document.documentElement.scrollWidth,janela:innerWidth}));
    verificar(`${rota} ${largura}px ${tema} sem transbordamento`,dimensoes.pagina<=dimensoes.janela+1);
    await p.keyboard.press('Tab');
    verificar(`${rota} ${largura}px ${tema} foco por teclado`,await p.evaluate(()=>document.activeElement!==document.body));
    const nome=`${rota}-${largura}-${tema}.png`;await p.screenshot({path:`${dir}/${nome}`,fullPage:true});resultado.capturas.push(nome);
  }
  verificar('sem exceções JavaScript',resultado.erros.length===0);
  // Logout pela rota usada pelo navegador; o access anterior passa a ser recusado.
  await api(p,'/api/auth/logout',{metodo:'POST'});
  const revogado=await c.request.get(`${origem}/api/t/teste-qa-alfa/contas`,{headers:{Authorization:`Bearer ${access}`}});
  verificar('logout revoga access real',revogado.status()===401);
  await p.reload();await p.getByRole('button',{name:'Entrar',exact:true}).waitFor();
  verificar('recarga após saída pede login',true);
  const ac=await b.newContext({ignoreHTTPSErrors:true,reducedMotion:'reduce'});const ap=await ac.newPage();
  await ap.goto(`${origem}/admin`);await ap.getByLabel('E-mail',{exact:true}).fill('operador@qa.invalid');await ap.getByLabel('Senha',{exact:true}).fill('Sintetica-QA-2026!teste');
  const entradaAdmin=ap.waitForResponse(r=>r.url().endsWith('/api/admin/login'));
  await ap.getByRole('button',{name:'Entrar',exact:true}).click();
  const admin=await (await entradaAdmin).json();await ap.getByRole('button',{name:'Operadores',exact:true}).waitFor();
  verificar('entrada real do operador',Boolean(admin.token));
  await ap.getByRole('button',{name:'Operadores',exact:true}).click();
  await ap.getByRole('button',{name:'Novo operador',exact:true}).click();
  const emailNovo=`operador-${Date.now()}@qa.invalid`;
  await ap.getByLabel('E-mail',{exact:true}).fill(emailNovo);await ap.getByLabel(/^Nome/).fill('Sintético replay');
  const pedidos=[];let primeiraConcluida;
  const perdeu=new Promise(resolve=>{primeiraConcluida=resolve;});
  await ap.route('**/api/admin/admins',async r=>{
    if(r.request().method()!=='POST')return r.continue();
    pedidos.push(r.request().postDataJSON());
    if(pedidos.length===1){
      const real=await r.fetch();assert.equal(real.status(),201);
      await r.abort('failed');primeiraConcluida();
    }else await r.continue();
  });
  await ap.getByRole('button',{name:'Criar',exact:true}).click();await perdeu;
  await ap.getByRole('dialog',{name:'Novo operador',exact:true}).locator('.campo__erro').filter({hasText:/./}).waitFor();
  await ap.getByRole('button',{name:'Criar',exact:true}).click();
  await ap.getByRole('heading',{name:'Operador criado',exact:true}).waitFor();
  const senhaNova=await ap.getByLabel('Senha inicial',{exact:true}).inputValue();
  verificar('perda de resposta após commit real recupera criação com mesma chave',pedidos.length===2&&JSON.stringify(pedidos[0])===JSON.stringify(pedidos[1])&&senhaNova.length>=20);
  await ap.unroute('**/api/admin/admins');
  const lista=await (await ac.request.get(`${origem}/api/admin/admins`,{headers:{Authorization:`Bearer ${admin.token}`}})).json();
  const criados=lista.admins.filter(x=>x.email===emailNovo);verificar('reenvio da criação gerou um único operador',criados.length===1);
  await ap.getByRole('dialog',{name:'Operador criado',exact:true}).getByRole('button',{name:'Fechar',exact:true}).last().click();
  const nc=await b.newContext({ignoreHTTPSErrors:true});const np=await nc.newPage();await np.goto(`${origem}/admin`);
  await np.getByLabel('E-mail',{exact:true}).fill(emailNovo);await np.getByLabel('Senha',{exact:true}).fill(senhaNova);
  const loginNovo=np.waitForResponse(r=>r.url().endsWith('/api/admin/login'));
  await np.getByRole('button',{name:'Entrar',exact:true}).click();
  const respostaNovo=await loginNovo;verificar('senha recuperada autentica operador novo no servidor real',respostaNovo.status()===200);
  const sessaoNova=await respostaNovo.json();
  const desativado=await ac.request.post(`${origem}/api/admin/admins/${criados[0].admin_id}/desativar`,{headers:{Authorization:`Bearer ${admin.token}`,Origin:origem},data:{}});
  verificar('desativação administrativa real',desativado.status()===200);
  const sessaoEncerrada=await nc.request.get(`${origem}/api/admin/eu`,{headers:{Authorization:`Bearer ${sessaoNova.token}`}});
  verificar('desativação revoga sessão já aberta do operador',sessaoEncerrada.status()===401);
  await nc.close();
  await ap.getByRole('button',{name:'Operadores',exact:true}).click();await ap.waitForLoadState('networkidle');
  const tokenOperadorNoTitular=await ac.request.get(`${origem}/api/t/teste-qa-alfa/contas`,{headers:{Authorization:`Bearer ${admin.token}`}});
  verificar('sessão do operador não autoriza dados financeiros do titular',tokenOperadorNoTitular.status()===401);
  for(const largura of [1280,375])for(const tema of ['claro','escuro']){
    await ap.setViewportSize({width:largura,height:900});await ap.evaluate(async(tema)=>(await import('/tema.js')).aplicar(tema),tema);await ap.waitForLoadState('networkidle');
    verificar(`operador ${largura}px ${tema} sem transbordamento`,await ap.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    const nome=`operador-${largura}-${tema}.png`;await ap.screenshot({path:`${dir}/${nome}`,fullPage:true});resultado.capturas.push(nome);
  }
  // Complemento de falha de transporte: somente esta resposta é interceptada.
  await ap.route('**/api/admin/logout',r=>r.fulfill({status:500,contentType:'application/json',body:JSON.stringify({erro:'Falha sintética de logout'})}));
  await ap.getByRole('button',{name:'Sair',exact:true}).click();await ap.getByText('Falha sintética de logout',{exact:true}).waitFor();
  verificar('erro de logout mantém o painel autenticado (resposta 500 sintética)',await ap.getByRole('button',{name:'Sair',exact:true}).isVisible());
  await ap.unroute('**/api/admin/logout');await ap.getByRole('button',{name:'Sair',exact:true}).click();await ap.getByRole('button',{name:'Entrar',exact:true}).waitFor();
  const adminRevogado=await ac.request.get(`${origem}/api/admin/eu`,{headers:{Authorization:`Bearer ${admin.token}`}});
  verificar('logout real revoga sessão do operador',adminRevogado.status()===401);
  await ac.close();
  resultado.ok=true;
}catch(e){resultado.ok=false;resultado.falha=e.message;throw e;}
finally{fs.writeFileSync(`${dir}/resultado.json`,JSON.stringify(resultado,null,2));await b.close();console.log(JSON.stringify({ok:resultado.ok,verificacoes:resultado.verificacoes.length,capturas:resultado.capturas.length,falha:resultado.falha}));}
