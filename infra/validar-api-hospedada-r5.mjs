/** Prova autorizada HTTP real: duas fixtures próprias no Neon de homologação. */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { parseEnv } from 'node:util';
import { randomBytes, createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const etapa = process.argv.find(x => x.startsWith('--etapa='))?.slice(8) ?? 'planejar';
assert.ok(['planejar','preparar','http','extras','portas','estavel','limpar'].includes(etapa));
const BASE = 'https://yfinnance-homologacao-20261207.netlify.app';
const PROJETO = 'rapid-water-94447087', STORE = 'store_VudXOn9Bhow5gb4G';
const HOST = 'ep-square-firefly-b6ramjn4.c-2.sa-east-1.aws.neon.tech';
const privado = '.vercel/api-hospedada-r5-privado.json';
const evidencia = 'docs/evidencias/lancamento-2026-12-07/api-hospedada-r5.json';
const runtime = parseEnv(fs.readFileSync('.vercel/neon-homologacao-runtime.env','utf8'));
function guardas() {
  assert.equal(runtime.NEON_PROJECT_ID, PROJETO);
  for (const [url, host, role] of [[runtime.DATABASE_URL,HOST.replace('.c-2','-pooler.c-2'),'yf_runtime'],[runtime.YF_DATABASE_URL_PROVISIONAMENTO,HOST,'yf_provisionador']]) {
    const u = new URL(url); assert.equal(u.hostname,host); assert.equal(u.pathname,'/neondb'); assert.equal(u.username,role);
  }
  const recurso = JSON.parse(fs.readFileSync('docs/evidencias/lancamento-2026-12-07/neon-homologacao-r3.json','utf8')).recurso;
  assert.equal(recurso.storeId,STORE); assert.equal(recurso.externalProjectId,PROJETO);
  assert.equal(new URL(BASE).hostname,'yfinnance-homologacao-20261207.netlify.app');
}
guardas();
if (etapa === 'planejar') {
  console.log(JSON.stringify({etapa,projeto:PROJETO,store:STORE,base:BASE,fixtures:2,plano:'essencial padrão, cortesia de um dia, sem Stripe',criacao:'registro e schema ausentes; rotinas genuínas; manifesto ACL usuário/SYSTEM',limpeza:'exclusivamente IDs revalidados do manifesto',senhas:'aleatórias, somente arquivo ignorado restrito',http:'API real sem interceptação; nenhum owner/admin preexistente'}));
  process.exit(0);
}
assert.ok(process.argv.includes('--executar'),'Necessário --executar, com alvo fixo neste arquivo.');
assert.ok(fs.readFileSync('.gitignore','utf8').includes('.vercel'));
Object.assign(process.env,runtime,{VERCEL_ENV:'production'}); delete process.env.NETLIFY; delete process.env.CONTEXT;
const conexao = await import('../src/core/conexao.mjs');
const { abrir, fechar } = await import('../src/core/banco.mjs');
const { prepararTenant } = await import('../src/app.mjs');
const assinantes = await import('../src/core/assinantes.mjs');
const auth = await import('../src/dominio/auth.mjs');
const { excluirAssinante, CONFIRMACAO_EXCLUSAO } = await import('../src/core/exclusao.mjs');
const { comCicloTenant } = await import('../src/core/ciclo-tenant.mjs');
const reg = abrir('registro');
const handles = [];
let manifest = fs.existsSync(privado) ? JSON.parse(fs.readFileSync(privado,'utf8')) : null;
if (!manifest) {
  assert.equal(etapa,'preparar');
  // Restrict the empty file before writing any credentials.
  fs.writeFileSync(privado,'{}',{flag:'wx'});
  const user = spawnSync('whoami',[],{encoding:'utf8'}).stdout.trim(); assert.ok(user);
  assert.equal(spawnSync('icacls',[privado,'/inheritance:r','/grant:r',user+':(F)','*S-1-5-18:(F)']).status,0);
  const run = Date.now().toString(36)+'-'+randomBytes(3).toString('hex');
  manifest = {projeto:PROJETO,store:STORE,run,tenants:['a','b'].map(s=>({tenant:`teste-http-r5-${run}-${s}`,email:`http-r5-${run}-${s}@example.invalid`,senha:randomBytes(24).toString('base64url'),criado:false,limpo:false}))};
  fs.writeFileSync(privado,JSON.stringify(manifest));
}
assert.equal(manifest.projeto,PROJETO); assert.equal(manifest.store,STORE); assert.equal(manifest.tenants.length,2);
for (const t of manifest.tenants) assert.match(t.tenant,/^teste-http-r5-[a-z0-9]+-[a-f0-9]{6}-[ab]$/);
const schemas = new Set(manifest.tenants.map(t=>'tenant_'+t.tenant));
let result = fs.existsSync(evidencia) ? JSON.parse(fs.readFileSync(evidencia,'utf8')) : {inicio:new Date().toISOString(),projeto:PROJETO,store:STORE,base:BASE,shaCoordenador:'c4043be',shaLocal:spawnSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).stdout.trim(),tenants:manifest.tenants.map(t=>t.tenant),sintetico:true,semStripe:true,preparacao:[],casos:[],http:[],limpeza:[],limites:['Prova API, sem navegador ou interceptação.','Amostras bancárias inteiramente sintéticas, sem afirmar compatibilidade de documentos reais.','Não usa credenciais de operador real: aprovação administrativa de direitos não é fabricada.','Descarte deliberado de resposta pelo consumidor prova replay; não comprova perda real na rede.']};
assert.deepEqual(result.tenants,manifest.tenants.map(t=>t.tenant));
function salvar() { fs.writeFileSync(privado,JSON.stringify(manifest)); fs.writeFileSync(evidencia,JSON.stringify(result,null,2)+'\n'); }
for (const pool of new Set([conexao.pool(),conexao.poolProvisionamento(),conexao.poolCoordenacao()])) pool.on('connect',client=>{
  const original=client.query.bind(client);
  client.query=async(...args)=>{
    const sql=typeof args[0]==='string'?args[0]:args[0].text;
    if (/\b(create|alter|drop|grant|revoke|insert|update|delete|truncate|comment|do)\b/i.test(sql)||/util\.(criar|dropar)_schema/.test(sql)) {
      guardas(); const row=(await original("select current_database() banco,session_user papel,current_setting('yf.escopo',true) escopo")).rows[0];
      assert.equal(row.banco,'neondb'); assert.ok(['yf_runtime','yf_provisionador'].includes(row.papel)); assert.ok(!row.escopo||row.escopo==='registro'||schemas.has(row.escopo));
    }
    return original(...args);
  };
});
async function identidade(t,{ausente=false}={}) {
  guardas(); assert.ok(manifest.tenants.includes(t)); const a=await assinantes.porTenant(reg,t.tenant);
  if(ausente){assert.equal(a,null);return;}
  assert.ok(a); assert.equal(a.tenant,t.tenant); assert.equal(a.email,t.email); assert.equal(a.plano,'essencial'); assert.equal(a.stripe_customer_id,null); assert.equal(a.stripe_subscription_id,null); return a;
}
async function preparar() {
  for(const t of manifest.tenants){
    if(!t.criado){await identidade(t,{ausente:true});assert.equal((await reg.um('select count(*)::int n from pg_namespace where nspname=$1',['tenant_'+t.tenant])).n,0);await assinantes.criar(reg,{tenant:t.tenant,email:t.email});t.criado=true;salvar();await assinantes.definirLicenca(reg,t.tenant,{acao:'conceder',dias:1});}
    await identidade(t);const p=await prepararTenant(t.tenant,{criarSeFaltar:true,silencioso:true});handles.push(p.db);
    if(!t.authCriada){assert.equal(await auth.quantosUsuarios(p.db),0);await auth.registrar_(p.db,{email:t.email,senha:t.senha,nome:'Titular sintético HTTP R5'});t.authCriada=true;salvar();}
    assert.equal(await auth.quantosUsuarios(p.db),1);
    result.preparacao.push({tenant:t.tenant,registro:true,schema:true,usuarioUnico:true,plano:'essencial',cortesiaDias:1,semStripe:true});salvar();
  }
}
async function pedir(t,path,{metodo='GET',corpo,form,token=t.access,cookie=t.cookie,status=200,anonimo=false,origin=BASE}={}) {
  assert.ok(manifest.tenants.includes(t));assert.ok(path.startsWith('/')&&!path.includes('://'));
  if(metodo!=='GET')await identidade(t);
  const url=BASE+'/api/t/'+t.tenant+path;assert.equal(new URL(url).origin,BASE);
  const inicio=performance.now(); const iniciadoEm=new Date().toISOString(); let r;
  try { r=await fetch(url,{method:metodo,redirect:'error',headers:{Accept:'application/json',Origin:origin,...(!anonimo&&token?{Authorization:'Bearer '+token}:{}),...(!anonimo&&cookie?{Cookie:cookie}:{}),...(corpo!==undefined?{'Content-Type':'application/json'}:{})},body:form??(corpo!==undefined?JSON.stringify(corpo):undefined),signal:AbortSignal.timeout(60000)}); }
  catch(e){result.http.push({tenant:t.tenant,path,metodo,ms:Math.round(performance.now()-inicio),erroTransporte:e.name});salvar();throw e;}
  const text=await r.text();let dados;try{dados=JSON.parse(text);}catch{dados=null;}
  const meta={tenant:t.tenant,path,metodo,iniciadoEm,concluidoEm:new Date().toISOString(),status:r.status,ms:Math.round(performance.now()-inicio),bytes:Buffer.byteLength(text),netlifyId:r.headers.get('x-nf-request-id'),serverTiming:r.headers.get('server-timing'),originEsperado:origin===BASE};
  if(r.status>=400)meta.erro=dados?.erro??'Resposta não JSON';
  result.http.push(meta);salvar();
  assert.ok((Array.isArray(status)?status:[status]).includes(r.status),`${metodo} ${path}: HTTP${r.status}; ${dados?.erro??(dados===null?'resposta não JSON':'JSON sem campo erro')}`);
  return {dados,status:r.status,cookie:r.headers.getSetCookie().find(x=>x.startsWith('yf_refresh='))?.split(';')[0],meta,text};
}
const post=(t,p,corpo,status=201)=>pedir(t,p,{metodo:'POST',corpo,status});
async function caso(nome,f) {
  if(process.argv.includes('--retomar')&&result.casos.some(x=>x.nome===nome&&x.sucesso))return;
  const inicio=performance.now();try{const fatos=await f();result.casos.push({nome,sucesso:true,ms:Math.round(performance.now()-inicio),fatos});console.log(JSON.stringify({nome,sucesso:true}));}
  catch(e){result.casos.push({nome,sucesso:false,ms:Math.round(performance.now()-inicio),erro:e.message});console.log(JSON.stringify({nome,sucesso:false,erro:e.message}));}
  salvar();
}
async function subir(t,nome,bytes,tipo='text/plain') {const form=new FormData();form.append('arquivo',new Blob([bytes],{type:tipo}),nome);return (await pedir(t,'/importar/upload',{metodo:'POST',form,status:201})).dados;}
async function previa(t,p){return(await post(t,'/importar/previa',p,200)).dados;}
async function confirmar(t,p,pr,extra={}){return(await post(t,'/importar/confirmar',{...p,hashes_aceitos:pr.itens.filter(i=>i.situacao!=='duplicada').map(i=>i.hash_dedupe),...extra})).dados;}
async function total(t){return(await pedir(t,'/transacoes?limite=400')).dados;}
async function http() {
  assert.ok(manifest.tenants.every(t=>t.authCriada&&!t.limpo));
  const [a,b]=manifest.tenants;
  for(const t of manifest.tenants){await identidade(t);const r=await pedir(t,'/auth/login',{metodo:'POST',corpo:{email:t.email,senha:t.senha},anonimo:true});assert.ok(r.dados.access);assert.ok(r.cookie);t.access=r.dados.access;t.cookie=r.cookie;salvar();}
  await caso('Sessão isolada entre tenants',async()=>{
    await pedir(b,'/contas',{token:a.access,cookie:a.cookie,status:401});
    await pedir(b,'/auth/refresh',{metodo:'POST',token:a.access,cookie:a.cookie,corpo:{},status:401});
    return {tokenECookieDoOutroTenantRecusados:true};
  });
  for(const t of manifest.tenants)await caso('Contas e CRUD '+t.tenant.slice(-1),async()=>{
    const c=(await post(t,'/contas',{nome:'Corrente sintética '+t.tenant,tipo:'conta_corrente',saldo_inicial_centavos:100000,data_saldo_inicial:'2026-12-01'})).dados;t.conta=c.conta_id;
    t.cartao=(await post(t,'/contas',{nome:'Cartão sintético '+t.tenant,tipo:'cartao_credito',dia_fechamento:20,dia_vencimento:27,data_saldo_inicial:'2026-12-01'})).dados.conta_id;salvar();
    const tr=(await post(t,'/transacoes',{conta_id:t.conta,data:'2026-12-02',descricao:'Mercado sintético CRUD',valor_centavos:-2590})).dados;
    assert.equal((await pedir(t,'/transacoes/'+tr.transacao_id)).dados.valor_centavos,-2590);
    assert.equal((await pedir(t,'/transacoes/'+tr.transacao_id,{metodo:'PUT',corpo:{descricao:'Mercado sintético revisado',valor_centavos:-2690}})).dados.valor_centavos,-2690);
    await pedir(t,'/transacoes/'+tr.transacao_id,{metodo:'DELETE'});await pedir(t,'/transacoes/'+tr.transacao_id,{status:404});
    const cs=(await pedir(t,'/contas')).dados.contas;assert.ok(cs.every(c=>c.nome.includes(t.tenant)));assert.equal(cs.length,2);return{contas:2,crudCentavosExatos:true};
  });
  await caso('Parcelamento concorrente e replay após descarte da resposta',async()=>{
    const p={conta_id:a.cartao,descricao:'Parcelamento sintético concorrente',valor_total_centavos:10001,numero_parcelas:3,data_primeira_parcela:'2026-12-03',chave_idempotencia:'r5-concorrente-'+manifest.run};
    const rs=await Promise.all([post(a,'/parcelamentos',p),post(a,'/parcelamentos',p)]);assert.equal(rs[0].dados.parcelamento_id,rs[1].dados.parcelamento_id);
    const id=rs[0].dados.parcelamento_id;const info=(await pedir(a,'/parcelamentos/'+id)).dados;assert.equal(info.parcelas.length,3);assert.equal(info.soma_parcelas,-10001);
    // The consumer intentionally does not retain the first successful response.
    const perdido={...p,descricao:'Parcelamento resposta descartada',chave_idempotencia:'r5-descartada-'+manifest.run};await post(a,'/parcelamentos',perdido);const replay=await post(a,'/parcelamentos',perdido);
    const list=(await pedir(a,'/parcelamentos')).dados.parcelamentos;assert.equal(list.filter(x=>x.descricao===perdido.descricao).length,1);assert.ok(replay.dados.parcelamento_id);
    await post(a,'/parcelamentos',{...p,valor_total_centavos:10002},409);
    return{concorrentesMesmoId:id,parcelas:3,somaCentavos:-10001,replaySemDuplicacao:true,simulacao:'resposta HTTP recebida e descartada pelo consumidor; sem alegar falha real da rede'};
  });
  await caso('Fatura: vínculo, pagamento e estorno do pagamento',async()=>{
    await post(a,'/transacoes',{conta_id:a.cartao,data:'2026-12-04',descricao:'Compra cartão sintética',valor_centavos:-4200,metodo:'credito'});
    await post(a,'/faturas/vincular',{conta_id:a.cartao},200);
    const f=(await pedir(a,'/faturas?conta_id='+a.cartao)).dados.faturas.find(x=>x.mes_referencia==='2026-12');assert.ok(f);
    await post(a,'/faturas/'+f.fatura_id+'/pagamento',{conta_origem_id:a.conta,data:'2026-12-07'});
    const pago=(await pedir(a,'/faturas/'+f.fatura_id)).dados;assert.equal(pago.status,'paga');
    await pedir(a,'/faturas/'+f.fatura_id+'/pagamento',{metodo:'DELETE'});const rev=(await pedir(a,'/faturas/'+f.fatura_id)).dados;assert.notEqual(rev.status,'paga');return{fatura:f.fatura_id,pagamentoRevertido:true};
  });
  await caso('Orçamento, recorrência e relatórios',async()=>{
    const cat=(await pedir(a,'/categorias')).dados.categorias.find(c=>c.tipo==='despesa'&&!c.sistema);assert.ok(cat);
    const orc=(await pedir(a,'/orcamentos',{metodo:'PUT',corpo:{categoria_id:cat.categoria_id,mes:'2026-12',valor_centavos:50000}})).dados;assert.equal(orc.valor_centavos,50000);
    await post(a,'/orcamentos/copiar',{de:'2026-12',para:'2027-01'},200);await pedir(a,'/orcamentos?mes=2027-01');
    const rec=(await post(a,'/assinaturas',{nome:'Recorrência sintética HTTP',conta_id:a.conta,valor_centavos:1500,periodicidade:'mensal',data_inicio:'2026-12-01',data_fim:'2026-12-31',dia_cobranca:2,lancar_automatico:1})).dados;
    await post(a,'/assinaturas/provisionar',{},200);await post(a,'/assinaturas/provisionar',{},200);
    const rows=(await total(a)).linhas.filter(x=>x.assinatura_id===rec.assinatura_id);assert.equal(rows.length,1);assert.equal(rows[0].valor_centavos,-1500);
    const reports=(await pedir(a,'/relatorios')).dados.relatorios;for(const n of reports)await pedir(a,'/relatorios/'+n+'?de=2026-12-01&ate=2026-12-31');await pedir(a,'/fluxo?meses=3');assert.equal((await pedir(a,'/integridade')).dados.ok,true);
    return{orcamentoCentavos:50000,recorrenciaSemDuplicacao:1,relatorios:reports};
  });
  await caso('D7 CSV: duas compras iguais, revisão, concorrência e reenvio',async()=>{
    if(process.argv.includes('--retomar')) {
      const anteriores=(await pedir(b,'/importar/lotes')).dados.lotes.filter(x=>x.arquivo==='compras-iguais.csv');
      for(const lote of anteriores)await pedir(b,'/importar/lotes/'+lote.lote_id,{metodo:'DELETE'});
      result.retomadas??=[];result.retomadas.push({instante:new Date().toISOString(),motivo:'Execução anterior interrompida para preservar fixtures de UI antes da exclusão. Estado de confirmação não inferido: lotes desta amostra explicitamente consultados e desfeitos antes da nova prova.',lotesDaAmostraDesfeitos:anteriores.map(x=>x.lote_id)});salvar();
    }
    const base=await total(b);const csv=Buffer.from('Data;Descrição;Valor\n2026-12-02;Compra sintética D7;-15,00\n2026-12-02;Compra sintética D7;-15,00\n');
    const file=await subir(b,'compras-iguais.csv',csv);const p={arquivo_id:file.arquivo_id,conta_id:b.conta,formato:'csv_conta'};const pr=await previa(b,p);assert.equal(pr.itens.length,2);assert.equal(pr.itens[1].duplicidade.pendente,true);
    await post(b,'/importar/confirmar',{...p,hashes_aceitos:pr.itens.map(i=>i.hash_dedupe)},409);
    p.escolhas={[pr.itens[1].chave_revisao]:{duplicidade:'distinta'}};const reviewed=await previa(b,p);
    const respostas=await Promise.all([pedir(b,'/importar/confirmar',{metodo:'POST',corpo:{...p,hashes_aceitos:reviewed.itens.map(i=>i.hash_dedupe)},status:[201,409]}),pedir(b,'/importar/confirmar',{metodo:'POST',corpo:{...p,hashes_aceitos:reviewed.itens.map(i=>i.hash_dedupe)},status:[201,409]})]);
    assert.deepEqual(respostas.map(x=>x.status).sort(),[201,409]);assert.equal((await total(b)).total,base.total+2);
    const same=await subir(b,'compras-iguais-reenvio.csv',csv);const replay=await previa(b,{...p,arquivo_id:same.arquivo_id});assert.equal(replay.resumo.duplicadas,2);
    await pedir(a,'/importar/inspecionar',{metodo:'POST',corpo:{arquivo_id:file.arquivo_id},status:404});
    const lote=respostas.find(x=>x.status===201).dados;await pedir(b,'/importar/lotes/'+lote.lote_id,{metodo:'DELETE'});assert.equal((await total(b)).total,base.total);
    return{revisaoObrigatoria:true,comprasPreservadas:2,concorrencia:[201,409],reenvioDuplicadas:2,reversaoCompleta:true,arquivoDoOutroInacessivel:true};
  });
  const { bancosSinteticos, amostrasDoBanco }=await import('./amostras-bancarias-sinteticas.mjs');
  const casos=amostrasDoBanco(bancosSinteticos[0]);
  for(const sample of casos)await caso('Formato sintético Bradesco '+sample.chave,async()=>{
    const start=await total(b);const file=await subir(b,sample.nome,sample.dados,sample.nome.endsWith('.pdf')?'application/pdf':'text/plain');
    const p={arquivo_id:file.arquivo_id,conta_id:sample.cartao?b.cartao:b.conta,formato:sample.formato,...sample.opcoes};
    const pr=await previa(b,p);assert.deepEqual(pr.itens.map(i=>i.valor_centavos),sample.valores);assert.equal((await total(b)).total,start.total);
    if(sample.nome.endsWith('.pdf'))assert.equal(pr.arquivos[0].meta.leitura,sample.ocr?'ocr':'texto');
    if(sample.ocr)await post(b,'/importar/confirmar',{...p,hashes_aceitos:pr.itens.map(i=>i.hash_dedupe)},409);
    const done=await confirmar(b,p,pr,{revisado:!!sample.ocr});assert.equal(done.gravadas,3);assert.equal((await total(b)).total,start.total+3);
    const refile=await subir(b,sample.nome,sample.dados);const re=await previa(b,{...p,arquivo_id:refile.arquivo_id});assert.equal(re.resumo.duplicadas,3);
    await pedir(b,'/importar/lotes/'+done.lote_id,{metodo:'DELETE'});assert.equal((await total(b)).total,start.total);
    return{dados:'inteiramente sintéticos; não exportação real de banco',sha256:createHash('sha256').update(sample.dados).digest('hex'),bytes:sample.dados.length,valores:sample.valores,leitura:pr.arquivos[0].meta.leitura??sample.formato,ocrRevisado:!!sample.ocr,gravadas:3,reenvioDuplicadas:3,reversao:true};
  });
  await caso('Exportações, direitos e sessão encerrada',async()=>{
    const rights=(await pedir(a,'/direitos')).dados;assert.equal(rights.atendimento_necessario,false);
    const contasAtuais=(await pedir(a,'/contas')).dados.contas.map(c=>({id:c.conta_id,nome:c.nome})).sort((x,y)=>x.id-y.id);
    const exp=(await post(a,'/exportar',{})).dados;assert.deepEqual(exp.dados.contas.map(c=>({id:c.conta_id,nome:c.nome})).sort((x,y)=>x.id-y.id),contasAtuais);assert.ok(!JSON.stringify(exp).includes(b.tenant));
    const expRights=(await pedir(a,'/direitos/exportar')).dados;assert.equal(expRights.dados.contas.length,contasAtuais.length);
    await pedir(b,'/direitos/exportar',{token:a.access,cookie:a.cookie,status:401});
    await post(a,'/direitos/solicitacoes',{tipo:'exportar'},400);
    await pedir(a,'/auth/logout',{metodo:'POST',corpo:{}});await pedir(a,'/contas',{status:401});await pedir(a,'/auth/refresh',{metodo:'POST',corpo:{},status:401});
    return{exportSomenteTenant:true,duasPortasExportReais:true,logoutRevogaAccessERefresh:true,aprovacaoOperador:'não exercitada: não usa credencial preexistente nem cria operador universal'};
  });
  if(process.argv.includes('--excluir-fixture-b'))await caso('Exclusão HTTP da fixture B e não recriação',async()=>{
    await pedir(b,'/assinante',{metodo:'DELETE',corpo:{tenant:a.tenant,confirmacao:CONFIRMACAO_EXCLUSAO},status:400});
    const done=(await pedir(b,'/assinante',{metodo:'DELETE',corpo:{tenant:b.tenant,confirmacao:CONFIRMACAO_EXCLUSAO}})).dados;assert.equal(done.dados_apagados,true);
    await identidade(b,{ausente:true});assert.equal((await reg.um('select count(*)::int n from pg_namespace where nspname=$1',['tenant_'+b.tenant])).n,0);b.limpo=true;salvar();
    await pedir(b,'/auth/estado',{status:[400,404]});await identidade(b,{ausente:true});return{dadosApagados:true,registroESchemaAusentes:true,requisicaoTardiaNaoRecria:true,semCancelamentoStripe:'fixture não possui Stripe'};
  });
}
async function extras(){
  const a=manifest.tenants[0];assert.ok(a.authCriada&&!a.limpo);await identidade(a);
  const login=await pedir(a,'/auth/login',{metodo:'POST',corpo:{email:a.email,senha:a.senha},anonimo:true});a.access=login.dados.access;a.cookie=login.cookie;salvar();
  await caso('Exportação não inclui material de autenticação',async()=>{
    const contasAtuais=(await pedir(a,'/contas')).dados.contas.map(c=>({id:c.conta_id,nome:c.nome})).sort((x,y)=>x.id-y.id);
    const exported=(await post(a,'/exportar',{})).dados;
    const denied=new Set(['senha_hash','password_hash','refresh_hash','token_hash','familia_hash','access_token','refresh_token','segredo']);
    const inspect=v=>{if(!v||typeof v!=='object')return;for(const[k,w]of Object.entries(v)){assert.ok(!denied.has(k),'Exportação contém chave interna de autenticação: '+k);inspect(w);}};
    inspect(exported);assert.deepEqual(exported.dados.contas.map(c=>({id:c.conta_id,nome:c.nome})).sort((x,y)=>x.id-y.id),contasAtuais);return{chavesInternasAusentes:true,somenteContasDaFixture:true};
  });
  await caso('Origin externo não autoriza mutação',async()=>{
    const before=(await pedir(a,'/contas')).dados.contas.length;
    await pedir(a,'/contas',{metodo:'POST',corpo:{nome:'Não deve nascer',tipo:'conta_corrente'},origin:'https://ataque.example.invalid',status:403});
    assert.equal((await pedir(a,'/contas')).dados.contas.length,before);return{originExternoRecusado:true,semEfeito:true};
  });
  await caso('Transferência entre contas: pareamento e reversão',async()=>{
    const destino=(await post(a,'/contas',{nome:'Reserva sintética '+a.tenant,tipo:'conta_corrente',data_saldo_inicial:'2026-12-01'})).dados.conta_id;
    const csv=(valor)=>Buffer.from('Data;Descrição;Valor\n2026-12-05;TED TRANSF SINTETICA;'+valor+'\n');
    const upload1=await subir(a,'ted-entrada.csv',csv('250,00'));
    const p1={arquivo_id:upload1.arquivo_id,conta_id:destino,formato:'csv_conta'};const pr1=await previa(a,p1);const r1=await confirmar(a,p1,pr1);
    const upload2=await subir(a,'ted-saida.csv',csv('-250,00'));
    const p2={arquivo_id:upload2.arquivo_id,conta_id:a.conta,formato:'csv_conta'};const pr2=await previa(a,p2);assert.equal(pr2.itens[0].vinculo?.tipo,'transferencia');const r2=await confirmar(a,p2,pr2);assert.equal(r2.vinculos.transferencias,1);
    const rows=(await total(a)).linhas.filter(x=>x.descricao_original==='TED TRANSF SINTETICA');assert.equal(rows.length,2);assert.equal(rows.reduce((s,x)=>s+x.valor_centavos,0),0);assert.ok(rows.every(x=>x.transferencia_par_id&&x.conta_no_resultado===0));
    await pedir(a,'/importar/lotes/'+r2.lote_id,{metodo:'DELETE'});const orfa=(await total(a)).linhas.find(x=>x.descricao_original==='TED TRANSF SINTETICA');assert.equal(orfa.transferencia_par_id,null);await pedir(a,'/importar/lotes/'+r1.lote_id,{metodo:'DELETE'});
    return{pernas:2,somaCentavos:0,foraResultado:true,reversaoSoltaPar:true};
  });
  await caso('Sobreposição sem FITID: repetida e distinta explícitas',async()=>{
    const csv1=Buffer.from('Data;Descrição;Valor\n2026-12-06;Compra sobreposta sintética;-18,00\n');
    const f1=await subir(a,'sobreposicao1.csv',csv1);const p1={arquivo_id:f1.arquivo_id,conta_id:a.conta,formato:'csv_conta'};const r1=await confirmar(a,p1,await previa(a,p1));
    const csv2=Buffer.concat([csv1,Buffer.from('2026-12-07;Outra sobreposição sintética;-9,00\n')]);const f2=await subir(a,'sobreposicao2.csv',csv2);const p2={...p1,arquivo_id:f2.arquivo_id};const pr=await previa(a,p2);const amb=pr.itens.find(x=>x.duplicidade?.pendente);assert.ok(amb);
    await post(a,'/importar/confirmar',{...p2,hashes_aceitos:pr.itens.map(i=>i.hash_dedupe)},409);
    const repetida={...p2,escolhas:{[amb.chave_revisao]:{duplicidade:'repetida'}}};assert.equal((await previa(a,repetida)).resumo.duplicadas,1);
    const distinta={...p2,escolhas:{[amb.chave_revisao]:{duplicidade:'distinta'}}};const r2=await confirmar(a,distinta,await previa(a,distinta));assert.equal(r2.gravadas,2);
    const f3=await subir(a,'sobreposicao2-reenvio.csv',csv2);assert.equal((await previa(a,{...p2,arquivo_id:f3.arquivo_id})).resumo.duplicadas,2);
    await pedir(a,'/importar/lotes/'+r2.lote_id,{metodo:'DELETE'});await pedir(a,'/importar/lotes/'+r1.lote_id,{metodo:'DELETE'});return{confirmacaoAmbigua409:true,repetidaExcluidaNaPrevia:true,distintaPreservada:true,reenvio:2};
  });
  await caso('Estorno importado vincula compra e desfazer preserva original',async()=>{
    const original=(await post(a,'/transacoes',{conta_id:a.cartao,data:'2026-12-03',descricao:'LOJA ESTORNO SINTETICA',valor_centavos:-1790})).dados;
    const file=await subir(a,'estorno.csv',Buffer.from('Data;Descrição;Valor\n2026-12-06;ESTORNO LOJA ESTORNO SINTETICA;-17,90\n'));
    const p={arquivo_id:file.arquivo_id,conta_id:a.cartao,formato:'csv_fatura',mes_referencia:'2026-12'};const pr=await previa(a,p);assert.equal(pr.itens[0].valor_centavos,1790);assert.equal(pr.itens[0].vinculo?.tipo,'estorno');const r=await confirmar(a,p,pr);assert.equal(r.vinculos.estornos,1);
    const refund=(await total(a)).linhas.find(x=>x.estorno_de_id===original.transacao_id);assert.equal(refund.valor_centavos,1790);await pedir(a,'/importar/lotes/'+r.lote_id,{metodo:'DELETE'});assert.equal((await pedir(a,'/transacoes/'+original.transacao_id)).dados.valor_centavos,-1790);return{estornoCentavos:1790,compraOriginalPreservada:true};
  });
  if(process.argv.includes('--direitos-suspensao'))await caso('Direitos sob suspensão: fila real, sem fabricar decisão de operador',async()=>{
    const antes=await identidade(a);assert.equal(antes.suspenso_em,null,'Fixture já suspensa por outra operação; não alterar.');
    let segundaFamilia;
    await assinantes.suspender(reg,a.tenant,{motivo:'Ensaio sintético HTTP R5 isolado '+manifest.run});
    try {
      await pedir(a,'/contas',{status:402});await post(a,'/exportar',{},402);await pedir(a,'/direitos/exportar',{status:403});
      const r=(await post(a,'/direitos/solicitacoes',{tipo:'exportar'},200)).dados;const replay=(await post(a,'/direitos/solicitacoes',{tipo:'exportar'},200)).dados;assert.equal(r.protocolo,replay.protocolo);assert.equal(r.estado,'aberta');
      const list=(await pedir(a,'/direitos')).dados;assert.equal(list.atendimento_necessario,true);assert.equal(list.solicitacoes.filter(x=>x.protocolo===r.protocolo).length,1);
      await pedir(a,'/direitos/exportar?protocolo='+r.protocolo,{status:403});
      segundaFamilia=await pedir(a,'/auth/login',{metodo:'POST',corpo:{email:a.email,senha:a.senha},anonimo:true});
      const outra=(await pedir(a,'/direitos',{token:segundaFamilia.dados.access,cookie:segundaFamilia.cookie})).dados;assert.ok(!outra.solicitacoes.some(x=>x.protocolo===r.protocolo));
      await pedir(a,'/direitos/exportar?protocolo='+r.protocolo,{token:segundaFamilia.dados.access,cookie:segundaFamilia.cookie,status:403});
      return{financeiroBloqueado:true,exportSemDecisaoBloqueado:true,pedidoUnicoPendente:true,pedidoNaoHerdadoPorOutraFamilia:true,operador:'aprovação não exercitada; nenhum operador preexistente ou universal usado'};
    } finally {
      try {if(segundaFamilia)await pedir(a,'/auth/logout',{metodo:'POST',corpo:{},token:segundaFamilia.dados.access,cookie:segundaFamilia.cookie});}
      finally {await identidade(a);await assinantes.reativar(reg,a.tenant);assert.equal((await identidade(a)).suspenso_em,null);await pedir(a,'/contas');}
    }
  });
  await pedir(a,'/auth/logout',{metodo:'POST',corpo:{}});delete a.access;delete a.cookie;salvar();
}
async function portas(){
  const [a,b]=manifest.tenants;await identidade(a);
  const login=await pedir(a,'/auth/login',{metodo:'POST',corpo:{email:a.email,senha:a.senha},anonimo:true});a.access=login.dados.access;a.cookie=login.cookie;salvar();
  await caso('Direitos: download direto, isolamento e protocolo não exigido na conta normal',async()=>{
    const contasAtuais=(await pedir(a,'/contas')).dados.contas.map(c=>({id:c.conta_id,nome:c.nome})).sort((x,y)=>x.id-y.id);
    const rights=(await pedir(a,'/direitos')).dados;assert.equal(rights.atendimento_necessario,false);
    const r=(await pedir(a,'/direitos/exportar')).dados;assert.deepEqual(r.dados.contas.map(c=>({id:c.conta_id,nome:c.nome})).sort((x,y)=>x.id-y.id),contasAtuais);assert.ok(!JSON.stringify(r).includes(b.tenant));
    await pedir(b,'/direitos/exportar',{token:a.access,cookie:a.cookie,status:401});await post(a,'/direitos/solicitacoes',{tipo:'exportar'},400);
    return{downloadSemProtocolo:true,somenteContasDaFixture:true,tokenDoOutroTenantRecusado:true,solicitacaoAdministrativaDesnecessaria400:true};
  });
  await caso('Logout revoga access e refresh da própria sessão',async()=>{
    const outra=await pedir(a,'/auth/login',{metodo:'POST',corpo:{email:a.email,senha:a.senha},anonimo:true});assert.ok(outra.dados.access&&outra.cookie);
    await pedir(a,'/auth/logout',{metodo:'POST',corpo:{}});await pedir(a,'/contas',{status:401});await pedir(a,'/auth/refresh',{metodo:'POST',corpo:{},status:401});
    await pedir(a,'/contas',{token:outra.dados.access,cookie:outra.cookie});await pedir(a,'/auth/logout',{metodo:'POST',corpo:{},token:outra.dados.access,cookie:outra.cookie});
    return{accessRecusado401:true,refreshRecusado401:true,segundaFamiliaPermaneceuValida200:true};
  });
  delete a.access;delete a.cookie;salvar();
}
async function estavel(){
  const a=manifest.tenants[0];await identidade(a);
  const login=await pedir(a,'/auth/login',{metodo:'POST',corpo:{email:a.email,senha:a.senha},anonimo:true});a.access=login.dados.access;a.cookie=login.cookie;salvar();
  const db=abrir('tenant_'+a.tenant);handles.push(db);
  const fingerprint=async()=>({
    transacoes:await db.um("select count(*)::int n,md5(coalesce(jsonb_agg(to_jsonb(t) order by transacao_id)::text,'')) assinatura from v_transacoes t"),
    contas:await db.um("select count(*)::int n,md5(coalesce(jsonb_agg(to_jsonb(c) order by conta_id)::text,'')) assinatura from contas c"),
    categorias:await db.um("select count(*)::int n,md5(coalesce(jsonb_agg(to_jsonb(c) order by categoria_id)::text,'')) assinatura from categorias c"),
  });
  try {await caso('Comparação estável: séries, categorias e contas sem escritas financeiras',async()=>{
    const {periodoDe,TIPOS,granularidade}=await import('../src/web/periodo.js');
    const antes=await fingerprint();const referencia=(await db.todos('select conta_id,tipo,moeda,saldo_centavos from v_saldos where arquivada=0 order by conta_id')).map(c=>({...c,conta_id:Number(c.conta_id),saldo_centavos:Number(c.saldo_centavos)}));
    const rodadas=[];
    for(let rodada=1;rodada<=2;rodada++){
      const contasHttp=(await pedir(a,'/contas')).dados.contas.map(c=>({conta_id:c.conta_id,tipo:c.tipo,moeda:c.moeda,saldo_centavos:c.saldo_centavos})).sort((a,b)=>a.conta_id-b.conta_id);assert.deepEqual(contasHttp,referencia);
      const periodos=[];
      for(const tipo of TIPOS){
        const p=periodoDe(tipo,'2026-12-07');const q='?de='+p.de+'&ate='+p.ate+'&regime=competencia';
        const receita=(await pedir(a,'/relatorios/receita_para_categoria'+q)).dados;
        const categorias=(await pedir(a,'/relatorios/por_categoria'+q)).dados;
        const serie=(await pedir(a,'/relatorios/serie_temporal'+q+'&granularidade='+granularidade(tipo))).dados;
        assert.ok(serie.pontos.every(x=>x.saidas<=0),'Saídas da série devem usar sinal negativo ou zero.');
        const totalSerie=Math.abs(serie.pontos.reduce((s,x)=>s+x.saidas,0));const totalCategorias=categorias.itens.reduce((s,x)=>s+x.gasto_centavos,0);
        assert.equal(totalCategorias,categorias.total_gasto_centavos);assert.equal(receita.total_gasto_centavos,totalCategorias);assert.equal(totalSerie,totalCategorias);
        const maior=categorias.itens[0]?.gasto_centavos??0;const percentual=totalCategorias?Math.round(maior/totalCategorias*100):null;assert.ok(percentual===null||percentual<=100);
        periodos.push({...p,regime:'competencia',receitaGastoCentavos:receita.total_gasto_centavos,categoriasGastoCentavos:totalCategorias,serieGastoCentavos:totalSerie,maiorCategoriaCentavos:maior,percentualMaior:percentual});
      }
      rodadas.push({rodada,contas:contasHttp,periodos});
    }
    const depois=await fingerprint();assert.deepEqual(depois,antes,'Os dados mudaram durante a leitura; não atribuir divergência a bug sem repetir estável.');assert.deepEqual(rodadas[0].contas,rodadas[1].contas);assert.deepEqual(rodadas[0].periodos,rodadas[1].periodos);
    return{antes,depois,rodadas,dadosFinanceirosEstaveisObservados:true,percentual114Reproduzido:false,limite:'Sem escritor conhecido durante a comparação, fingerprints antes/depois iguais; não explica causalmente a captura anterior durante escritas.'};
  });}finally{await pedir(a,'/auth/logout',{metodo:'POST',corpo:{}});delete a.access;delete a.cookie;salvar();}
}
async function limpar(){for(const t of manifest.tenants){if(!t.criado||t.limpo)continue;await comCicloTenant(t.tenant,async()=>{await identidade(t);await excluirAssinante(t.tenant,{forcar:true,registro:reg});});await identidade(t,{ausente:true});assert.equal((await reg.um('select count(*)::int n from pg_namespace where nspname=$1',['tenant_'+t.tenant])).n,0);t.limpo=true;delete t.access;delete t.cookie;result.limpeza.push({tenant:t.tenant,registroRemovido:true,schemaRemovido:true,semStripe:true});salvar();}}
const primeiroCasoDaEtapa=result.casos.length;
try {
  await conexao.verificarPapeisDeProducao();
  if(etapa==='preparar')await preparar();if(etapa==='http')await http();if(etapa==='extras')await extras();if(etapa==='portas')await portas();if(etapa==='estavel')await estavel();if(etapa==='limpar')await limpar();
  result.etapas??=[];result.etapas.push({etapa,instante:new Date().toISOString(),concluida:true,sucesso:!result.casos.slice(primeiroCasoDaEtapa).some(x=>!x.sucesso)});salvar();
  if([...new Map(result.casos.map(x=>[x.nome,x])).values()].some(x=>!x.sucesso))process.exitCode=1;
}catch(e){result.etapas??=[];result.etapas.push({etapa,instante:new Date().toISOString(),sucesso:false,erro:e.message});salvar();console.error(e.message);process.exitCode=1;}
finally{for(const db of handles)await fechar(db);await fechar(reg);await conexao.fechar();}
