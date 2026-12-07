/** Benchmark remoto autorizado: somente Neon de homologação e dois tenants próprios. */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { parseEnv } from 'node:util';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const argumento = nome => process.argv.find(a => a.startsWith('--' + nome + '='))?.split('=').slice(1).join('=');
const etapa = argumento('etapa') ?? 'planejar';
assert.ok(['planejar', 'preparar', 'sql', 'http', 'perfil', 'apos', 'regressao', 'limpar'].includes(etapa));
const PROJETO = 'rapid-water-94447087';
const STORE = 'store_VudXOn9Bhow5gb4G';
const HOST = 'ep-square-firefly-b6ramjn4.c-2.sa-east-1.aws.neon.tech';
const N = 50000, LOTE = 5000;
const privados = '.vercel/performance-hospedada-r3-state.json';
const evidencia = 'docs/evidencias/lancamento-2026-12-07/performance-hospedada-r3.json';
const runtime = parseEnv(fs.readFileSync('.vercel/neon-homologacao-runtime.env', 'utf8'));
function validarAlvo() {
  const e = parseEnv(fs.readFileSync('.vercel/homologacao-cli/.vercel/neon-homologacao.env', 'utf8'));
  assert.equal(e.NEON_PROJECT_ID, PROJETO); assert.equal(runtime.NEON_PROJECT_ID, PROJETO);
  for (const [valor, host] of [[e.DATABASE_URL_UNPOOLED, HOST], [runtime.DATABASE_URL, HOST.replace('.c-2', '-pooler.c-2')], [runtime.YF_DATABASE_URL_PROVISIONAMENTO, HOST]]) {
    const u = new URL(valor); assert.equal(u.hostname, host); assert.equal(u.pathname, '/neondb');
  }
  const r3 = JSON.parse(fs.readFileSync('docs/evidencias/lancamento-2026-12-07/neon-homologacao-r3.json', 'utf8'));
  assert.equal(r3.recurso.storeId, STORE); assert.equal(r3.recurso.externalProjectId, PROJETO);
}
validarAlvo();
if (etapa === 'planejar') { console.log(JSON.stringify({ etapa, projeto: PROJETO, store: STORE, tenants: 2, registrosPorTenant: N })); process.exit(0); }
assert.ok(process.argv.includes('--executar'), 'Operação remota exige --executar; o alvo permanece fixo no código.');
Object.assign(process.env, runtime);
delete process.env.NETLIFY; delete process.env.CONTEXT; process.env.VERCEL_ENV = 'production';
const conexao = await import('../src/core/conexao.mjs');
const { abrir, fechar, transacao } = await import('../src/core/banco.mjs');
const { prepararTenant } = await import('../src/app.mjs');
const assinantes = await import('../src/core/assinantes.mjs');
const auth = await import('../src/dominio/auth.mjs');
const contas = await import('../src/dominio/contas.mjs');
const transacoes = await import('../src/dominio/transacoes.mjs');
const relatorios = await import('../src/dominio/relatorios.mjs');
const fluxo = await import('../src/dominio/fluxo.mjs');
const invariantes = await import('../src/dominio/invariantes.mjs');
const { somarDias } = await import('../src/core/datas.mjs');
const { excluirAssinante } = await import('../src/core/exclusao.mjs');
const { comCicloTenant } = await import('../src/core/ciclo-tenant.mjs');
const fonteTetos = fs.readFileSync('tests/desempenho.test.mjs', 'utf8').match(/const LIMITE = (\{[\s\S]*?\});/)[1];
const tetos = Function('return (' + fonteTetos + ')')();
const historicos = { primeiraPagina: 400, ultimaPagina: 500, totais: 900, busca: 900, relatorio: 1500, fluxo: 1500, invariantes: 3000 };
const bases = [
  ['vercel', 'https://yfinnance-homologacao-20261207.vercel.app'],
  ['netlify', 'https://yfinnance-homologacao-20261207.netlify.app'],
];
let estado = fs.existsSync(privados) ? JSON.parse(fs.readFileSync(privados, 'utf8')) : null;
if (!estado) {
  assert.equal(etapa, 'preparar', 'Primeiro execute a preparação isolada.');
  const run = Date.now().toString(36);
  estado = { projeto: PROJETO, store: STORE, run, tenants: ['a', 'b'].map(sufixo => ({ tenant: `teste-perf-r3-${run}-${sufixo}`, email: `perf-${run}-${sufixo}@qa.invalid`, senha: randomBytes(24).toString('hex'), criado: false, carregado: false })) };
  fs.writeFileSync(privados, JSON.stringify(estado), { flag: 'wx' });
  const usuario = spawnSync('whoami', [], { encoding: 'utf8' }).stdout.trim();
  assert.equal(spawnSync('icacls', [privados, '/inheritance:r', '/grant:r', usuario + ':(F)', '*S-1-5-18:(F)']).status, 0, 'ACL privada não aplicada');
}
assert.equal(estado.projeto, PROJETO); assert.equal(estado.store, STORE); assert.equal(estado.tenants.length, 2);
for (const t of estado.tenants) assert.match(t.tenant, /^teste-perf-r3-[a-z0-9]+-[ab]$/);
const schemas = new Set(estado.tenants.map(t => 'tenant_' + t.tenant));
let resultado = fs.existsSync(evidencia) ? JSON.parse(fs.readFileSync(evidencia, 'utf8')) : {
  inicio: new Date().toISOString(), projeto: PROJETO, store: STORE, nPorTenant: N, tenants: estado.tenants.map(t => t.tenant), plano: 'essencial', carga: [], sql: [], http: [], perfis: [], limpeza: [], tetosVigentes: tetos, tetosHistoricosSQLite: historicos,
};
assert.deepEqual(resultado.tenants, estado.tenants.map(t => t.tenant));
function salvar() { fs.writeFileSync(privados, JSON.stringify(estado)); fs.writeFileSync(evidencia, JSON.stringify(resultado, null, 2) + '\n'); }
let escritas = 0;
function instrumentar(pool) {
  pool.on('connect', cliente => {
    const original = cliente.query.bind(cliente);
    cliente.query = async (...args) => {
      const sql = typeof args[0] === 'string' ? args[0] : args[0].text;
      if (/\b(create|alter|drop|grant|revoke|insert|update|delete|truncate|comment|do)\b/i.test(sql) || /util\.(criar|dropar)_schema/.test(sql)) {
        validarAlvo();
        const id = (await original("select current_database() banco,session_user papel,current_setting('yf.escopo',true) escopo")).rows[0];
        assert.equal(id.banco, 'neondb'); assert.ok(['yf_runtime', 'yf_provisionador'].includes(id.papel));
        assert.ok(!id.escopo || id.escopo === 'registro' || schemas.has(id.escopo), 'escrita fora dos dois tenants próprios');
        escritas += 1;
      }
      return original(...args);
    };
  });
}
for (const p of [conexao.pool(), conexao.poolProvisionamento(), conexao.poolCoordenacao()]) instrumentar(p);
const reg = abrir('registro');
const abertos = [];
async function medir(tipo, tenant, cenario, teto, executar) {
  const inicio = performance.now();
  try {
    const r = await executar();
    const ms = Number((performance.now() - inicio).toFixed(2));
    const m = { tenant, cenario, ms, teto, dentroTeto: teto === null ? null : ms < teto, sucesso: true };
    resultado[tipo].push(m); salvar(); console.log(JSON.stringify({ tipo, ...m })); return { r, m };
  } catch (e) {
    const m = { tenant, cenario, ms: Number((performance.now() - inicio).toFixed(2)), teto, sucesso: false, erro: e.message };
    resultado[tipo].push(m); salvar(); console.log(JSON.stringify({ tipo, ...m })); return { erro: e, m };
  }
}
async function conferirIdentidade(t) {
  validarAlvo(); const a = await assinantes.porTenant(reg, t.tenant);
  assert.ok(a); assert.equal(a.tenant, t.tenant); assert.equal(a.email, t.email);
  assert.equal(a.plano, 'essencial'); assert.equal(a.stripe_customer_id, null); assert.equal(a.stripe_subscription_id, null);
  return a;
}
async function preparar() {
  for (const t of estado.tenants) {
    if (!t.criado) {
      validarAlvo(); assert.equal(await assinantes.porTenant(reg, t.tenant), null);
      assert.equal((await reg.um('select count(*)::int n from pg_namespace where nspname=$1', ['tenant_' + t.tenant])).n, 0);
      const a = await assinantes.criar(reg, { email: t.email, tenant: t.tenant }); assert.equal(a.plano, 'essencial');
      t.criado = true; salvar();
      await assinantes.definirLicenca(reg, t.tenant, { acao: 'conceder', dias: 1 });
    }
    await conferirIdentidade(t);
    const p = await prepararTenant(t.tenant, { criarSeFaltar: true, silencioso: true });
    const db = p.db; abertos.push(db);
    if (t.carregado) { assert.equal((await db.um('select count(*)::int n from transacoes')).n, N);
      for (const c of await db.todos('select conta_id,nome from contas')) if (!c.nome.includes(t.tenant)) await contas.atualizar(db,c.conta_id,{nome:c.nome+' '+t.tenant});
      continue; }
    assert.equal((await db.um('select count(*)::int n from transacoes')).n, 0);
    if (await auth.quantosUsuarios(db) === 0) await auth.registrar_(db, { email: t.email, senha: t.senha, nome: 'Benchmark sintético' });
    const cc = await contas.criar(db, { nome: 'Conta Corrente Sintética '+t.tenant, tipo: 'conta_corrente', saldo_inicial_centavos: 500000, data_saldo_inicial: '2021-01-01' });
    const cartao = await contas.criar(db, { nome: 'Cartão Sintético '+t.tenant, tipo: 'cartao_credito', dia_fechamento: 20, dia_vencimento: 27, data_saldo_inicial: '2021-01-01' });
    const cats = await db.todos("select categoria_id from categorias where tipo='despesa' and sistema=0 order by categoria_id");
    const cp = ['Mercado Sintético', 'Padaria da Esquina', 'Posto Central', 'Farmácia Popular', 'Restaurante do Bairro', 'Livraria Antiga', 'Academia Vizinha', 'Cinema Municipal'];
    const inicio = performance.now();
    await transacao(db, async b => {
      for (let i = 0; i < N; i += LOTE) {
        const ids=[], datas=[], desc=[], valores=[], categorias=[], partes=[], metodos=[], hashes=[], conciliados=[];
        for (let j=i;j<Math.min(i+LOTE,N);j++) { const parte=cp[j%cp.length]; ids.push(j%3===0?cartao.conta_id:cc.conta_id); datas.push(somarDias('2021-01-01',j%1800)); desc.push(`${parte} ${j}`); valores.push(j%20===0?250000+(j%7)*137:-(500+(j%9973))); categorias.push(cats[j%cats.length].categoria_id); partes.push(parte); metodos.push(j%3===0?'credito':'debito'); hashes.push(`hash-sintetico-${j}`); conciliados.push(j%4===0?1:0); }
        await b.executar(`insert into transacoes(conta_id,data,data_caixa,descricao_original,descricao,valor_centavos,categoria_id,categoria_manual,contraparte,metodo,origem,hash_dedupe,conciliado,observacao,criado_em,atualizado_em)
          select t.conta_id,t.data,null,t.descricao,t.descricao,t.valor,t.categoria_id,0,t.contraparte,t.metodo,'ofx',t.hash,t.conciliado,'',$10,$10
          from unnest($1::bigint[],$2::text[],$3::text[],$4::bigint[],$5::bigint[],$6::text[],$7::text[],$8::text[],$9::smallint[]) as t(conta_id,data,descricao,valor,categoria_id,contraparte,metodo,hash,conciliado)`, [ids,datas,desc,valores,categorias,partes,metodos,hashes,conciliados,new Date().toISOString()]);
        console.log(JSON.stringify({ carga: t.tenant, linhas: i + LOTE }));
      }
    });
    assert.equal((await db.um('select count(*)::int n from transacoes')).n, N);
    t.carregado=true; resultado.carga.push({ tenant:t.tenant,linhas:N,ms:Math.round(performance.now()-inicio),fixture:'50k canônica por unnest; sem importação HTTP',plano:'essencial' });salvar();
  }
}
async function sql() {
  for (const t of estado.tenants) {
    await conferirIdentidade(t); assert.equal(t.carregado,true);
    const db=abrir('tenant_'+t.tenant);abertos.push(db);
    const paginas=[['primeiraPagina',{limite:400}],['ultimaPagina',{limite:400,deslocamento:N-400}],['busca',{busca:'Padaria',limite:400}],['buscaAcento',{busca:'Sintetico',limite:50}],['filtro',{de:'2023-01-01',ate:'2023-12-31',sentido:'saida',conciliado:'0',limite:400}]];
    for(const [nome,filtro] of paginas){const q=[];const original=db.todos;db.todos=async function(s,p){const r=await original.call(this,s,p);if(r.some(l=>'descricao_original' in l&&'transacao_id' in l))assert.ok(r.length<=filtro.limite,'paginação excedeu linhas da página');q.push({s,p});return r;};let med;
      try{med=await medir('sql',t.tenant,nome,tetos[nome]??tetos.busca,()=>transacoes.listar(db,filtro));if(med.r){assert.equal(med.r.linhas.length,Math.min(filtro.limite,med.r.total));if(nome==='primeiraPagina'||nome==='ultimaPagina')assert.equal(med.r.total,N);if(nome==='busca')assert.equal(med.r.total,6250);}}finally{db.todos=original;}
      if(nome==='busca')for(const consulta of q.filter(c=>c.s.includes('filtradas as materialized'))){const plano=(await db.todos('explain(analyze,buffers,format json) '+consulta.s,consulta.p))[0]['QUERY PLAN'][0];resultado.perfis.push({tenant:t.tenant,cenario:nome,plano});salvar();}
    }
    await medir('sql',t.tenant,'totais',tetos.totais,async()=>{const r=await transacoes.totais(db,{});assert.equal(r.quantidade,N);assert.equal(r.entradas+r.saidas,r.resultado);return r;});
    for(const nome of relatorios.RELATORIOS)await medir('sql',t.tenant,'relatorio:'+nome,tetos.relatorio,()=>relatorios.gerar(db,nome,{de:'2021-01-01',ate:'2026-12-31'}));
    await medir('sql',t.tenant,'fluxo',tetos.fluxo,()=>fluxo.projetar(db,{meses:12,hoje:'2026-02-10'}));
    await medir('sql',t.tenant,'invariantes',tetos.invariantes,async()=>{const r=await invariantes.verificar(db);assert.equal(r.ok,true);return r;});
  }
}
async function perfil() {
  const t=estado.tenants[0];await conferirIdentidade(t);const db=abrir('tenant_'+t.tenant);abertos.push(db);
  for(const [nome,fn] of [['contas:listar',()=>contas.listar(db)],['transacoes:totais',()=>transacoes.totais(db,{})],['relatorio:essencial',()=>relatorios.gerar(db,'essencial_discricionario',{de:'2021-01-01',ate:'2026-12-31'})]]){
    const queries=[];const orig={todos:db.todos,um:db.um};
    for(const metodo of ['todos','um'])db[metodo]=async function(s,p){const r=await orig[metodo].call(this,s,p);queries.push({s,p});return r;};
    try{await fn();}finally{Object.assign(db,orig);}
    for(const q of queries.filter(q=>/from v_saldos|from v_transacoes/i.test(q.s))){const plano=(await db.todos('explain(analyze,buffers,format json) '+q.s,q.p))[0]['QUERY PLAN'][0];resultado.perfis.push({tenant:t.tenant,cenario:nome,plano});salvar();console.log(JSON.stringify({perfil:nome,ms:plano['Execution Time']}));}
  }
}
async function apos() {
  resultado.sqlCombinada??=[];
  for(const t of estado.tenants){await conferirIdentidade(t);const db=abrir('tenant_'+t.tenant);abertos.push(db);
    await medir('sqlCombinada',t.tenant,'contas',null,async()=>{const lista=await contas.listar(db);return {contas:lista,consolidado:await contas.consolidado(db,{},lista)};});
    for(const nome of ['receita_para_categoria','essencial_discricionario','contrapartes'])await medir('sqlCombinada',t.tenant,'relatorio:'+nome,tetos.relatorio,()=>relatorios.gerar(db,nome,{de:'2021-01-01',ate:'2026-12-31'}));
    for(const [nome,filtro] of [['primeiraPagina',{limite:400}],['ultimaPagina',{limite:400,deslocamento:49600}],['busca',{busca:'Padaria',limite:400}]]){
      let consulta;const original=db.todos;db.todos=async function(s,p){const r=await original.call(this,s,p);if(s.includes('__yf_totais'))consulta={s,p};return r;};
      try{await medir('sqlCombinada',t.tenant,nome,tetos[nome],()=>transacoes.listar(db,filtro,{incluirTotais:true}));}finally{db.todos=original;}
      if(nome==='busca'){const plano=(await db.todos('explain(analyze,buffers,format json) '+consulta.s,consulta.p))[0]['QUERY PLAN'][0];resultado.perfis.push({tenant:t.tenant,cenario:'apos:buscaComTotais',plano});salvar();}
    }
  }
}
async function regressao() {
  const t=estado.tenants[0];await conferirIdentidade(t);const db=abrir('tenant_'+t.tenant);abertos.push(db);
  for(const filtro of [{limite:7},{busca:'Padaria',limite:7},{busca:'inexistente',limite:7},{limite:7,deslocamento:99999},{de:'2023-01-01',ate:'2023-12-31',sentido:'saida',conciliado:'0',ordenar_por:'conta',ordem:'asc',limite:7}]){
    const esperados=await transacoes.totais(db,filtro);const original=db.todos;const queries=[];
    db.todos=async function(s,p){const r=await original.call(this,s,p);queries.push({s,p});if(r.some(l=>'descricao_original' in l))assert.ok(r.length<=filtro.limite,'leu lançamentos acima do tamanho da página');return r;};
    let pagina;try{pagina=await transacoes.listar(db,filtro,{incluirTotais:true});}finally{db.todos=original;}
    assert.deepEqual(pagina.totais,esperados,'a página precisa trazer os totais SQL do mesmo recorte sem segunda leitura');
    const principais=queries.filter(q=>/from v_transacoes/i.test(q.s));assert.equal(principais.length,1,'página e totais devem vir na mesma consulta');
    assert.equal(pagina.total,esperados.quantidade);assert.ok(pagina.linhas.every(l=>!Object.keys(l).some(k=>k.startsWith('__yf_'))));
  }
  const lista=await contas.listar(db);const esperado=await contas.consolidado(db);const original=db.todos;let leituras=0;
  db.todos=async function(...args){leituras++;return original.apply(this,args);};
  try{assert.deepEqual(await contas.consolidado(db,{},lista),esperado);}finally{db.todos=original;}
  assert.equal(leituras,0,'consolidado não pode reler os saldos que a mesma resposta já carregou');
  resultado.regressao={instante:new Date().toISOString(),sucesso:true,cenarios:6};salvar();console.log('regressão de página/totais e consolidação:6/6');
}
async function requisitar(base,t,caminho,{metodo='GET',corpo=null,token=null}={}) {
  if(metodo!=='GET'){await conferirIdentidade(t);validarAlvo();}
  const url=base+'/api/t/'+t.tenant+caminho;const inicio=performance.now();
  const r=await fetch(url,{method:metodo,headers:{Accept:'application/json',Origin:base,...(token?{Authorization:'Bearer '+token}:{}),...(corpo?{'Content-Type':'application/json'}:{})},...(corpo?{body:JSON.stringify(corpo)}:{}),signal:AbortSignal.timeout(60000)});
  const texto=await r.text();let dados;try{dados=JSON.parse(texto);}catch{dados=null;}
  const meta={status:r.status,bytes:Buffer.byteLength(texto),redeMs:Math.round(performance.now()-inicio),vercelId:r.headers.get('x-vercel-id'),netlifyId:r.headers.get('x-nf-request-id')};
  assert.equal(r.status,200,`HTTP ${r.status} em ${caminho}: ${dados?.erro??'resposta não JSON'}`);return {dados,meta};
}
async function http() {
  for(const [provedor,base] of bases){const saude=await fetch(base+'/api/saude',{signal:AbortSignal.timeout(60000)});assert.equal(saude.status,200,provedor+': healthcheck não está pronto');assert.equal((await saude.json()).ok,true);
    const sessoes=[];
    for(const t of estado.tenants){const login=await medir('http',t.tenant,provedor+':login',null,()=>requisitar(base,t,'/auth/login',{metodo:'POST',corpo:{email:t.email,senha:t.senha}}));if(login.erro)throw login.erro;assert.ok(login.r.dados.access);sessoes.push({t,token:login.r.dados.access});}
    const alvos=[['contas','/contas',null],['primeiraPagina','/transacoes?limite=400',tetos.primeiraPagina],['ultimaPagina','/transacoes?limite=400&deslocamento=49600',tetos.ultimaPagina],['busca','/transacoes?busca=Padaria&limite=400',tetos.busca],['totais','/transacoes/totais',tetos.totais],...relatorios.RELATORIOS.map(nome=>['relatorio:'+nome,'/relatorios/'+nome+'?de=2021-01-01&ate=2026-12-31',tetos.relatorio])];
    for(const [cenario,caminho,teto]of alvos){await Promise.all(sessoes.map(async({t,token})=>{await medir('http',t.tenant,provedor+':concorrente:'+cenario,teto,async()=>{const r=await requisitar(base,t,caminho,{token});if(cenario==='contas')assert.ok(r.dados.contas.every(c=>c.nome.includes(t.tenant)));if(cenario==='busca')assert.equal(r.dados.total,6250);if(cenario==='primeiraPagina'||cenario==='ultimaPagina'){assert.equal(r.dados.total,N);assert.equal(r.dados.linhas.length,400);assert.ok(r.dados.linhas.every(l=>l.conta_nome.includes(t.tenant)),'identidade sintética da conta não confere');}const m={provedor,tenant:t.tenant,cenario,metadados:r.meta};resultado.httpMetadados??=[];resultado.httpMetadados.push(m);return r;});}));}
  }
}
async function limpar(){for(const t of estado.tenants){if(!t.criado||t.limpo)continue;await comCicloTenant(t.tenant,async()=>{const a=await conferirIdentidade(t);assert.match(a.tenant,/^teste-perf-r3-[a-z0-9]+-[ab]$/);assert.ok(!a.stripe_customer_id&&!a.stripe_subscription_id);const r=await excluirAssinante(t.tenant,{forcar:true,registro:reg});assert.equal(r.tenant,t.tenant);});assert.equal(await assinantes.porTenant(reg,t.tenant),null);assert.equal((await reg.um('select count(*)::int n from pg_namespace where nspname=$1',['tenant_'+t.tenant])).n,0);t.limpo=true;resultado.limpeza.push({tenant:t.tenant,registroRemovido:true,schemaRemovido:true,semStripe:true});salvar();}}
try{
  await conexao.verificarPapeisDeProducao();
  if(etapa==='preparar')await preparar();if(etapa==='sql')await sql();if(etapa==='perfil')await perfil();if(etapa==='apos')await apos();if(etapa==='regressao')await regressao();if(etapa==='http')await http();if(etapa==='limpar')await limpar();
  resultado.etapas??=[];resultado.etapas.push({etapa,instante:new Date().toISOString(),sucesso:true,escritasGuardadas:escritas});salvar();
}catch(e){resultado.etapas??=[];resultado.etapas.push({etapa,instante:new Date().toISOString(),sucesso:false,erro:e.message,escritasGuardadas:escritas});salvar();console.error(e.message);process.exitCode=1;}
finally{for(const db of abertos)await fechar(db);await fechar(reg);await conexao.fechar();}
