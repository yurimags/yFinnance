// One-shot real LOCAL. This module never reads credentials or connects by import.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawn,execFileSync} from 'node:child_process';
import {createHash,X509Certificate,randomUUID} from 'node:crypto';
import pg from 'pg';
import {cifrarBackup,abrirBackup,configuracaoDeChaves} from '../../src/core/chaves-dados.mjs';
import {gravarPacote,coletarResumos,chaveResumos,SQL_DATABASE,SQL_PAPEIS as SQL_PAPEIS_MANIFESTO,identificador} from './pacote-producao.mjs';
const REF='qogpfhaeqlgznkrwanjl';
const IMAGEM='postgres@sha256:00bc86618629af00d2937fdc5a5d63db3ff8450acf52f0636ec813c7f4902929';
const CA_FP='80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA';
const ENV_ORIGINAL='C:/financas/.env';
const TETO=256*1024*1024;
const sha=b=>createHash('sha256').update(b).digest('hex');
const recusar=()=>{throw Error('Resguardo recusado por alvo, identidade, CA, permissão ou integridade.');};
const schemaApp=s=>s==='registro'||/^tenant_[a-z0-9][a-z0-9-]{2,55}$/.test(s);
function urlValidada(dsn,conexao){
  try{
    const u=new URL(dsn);
    if(!['postgres:','postgresql:'].includes(u.protocol)||!u.password||u.hash||u.pathname!=='/postgres')recusar();
    for(const [k,v] of u.searchParams)if(k!=='sslmode'||!['require','verify-full'].includes(v))recusar();
    u.search='';
    if(conexao==='direta'){
      if(u.hostname!==`db.${REF}.supabase.co`||u.username!=='postgres'||Number(u.port||5432)!==5432)recusar();
    }else if(conexao==='pooler-sessao'){
      if(u.hostname!=='aws-0-sa-east-1.pooler.supabase.com'||u.username!==`postgres.${REF}`||u.port!=='6543')recusar();
      u.port='5432'; // única transformação permitida, no pooler/projeto já identificados.
    }else recusar();
    return u;
  }catch{recusar();}
}
/** Somente metadados retornam pela API pública desta validação. */
export function validarDsnReal(dsn,conexao){
  const u=urlValidada(dsn,conexao);
  return {hostname:u.hostname,porta:Number(u.port||5432),username:u.username,papel:'postgres',banco:'postgres'};
}
export function validarPreflightReal(m){
  if(!m||m.papel!=='postgres'||m.sessao!=='postgres'||m.banco!=='postgres'||!Number.isInteger(m.versao)||m.versao<170000||m.versao>=180000
    ||m.tls!==true||m.somente_leitura!==true||!(m.super===true||m.bypass===true)
    ||!Number.isInteger(m.schemas)||m.schemas<1||!Number.isInteger(m.tabelas)||m.tabelas<1
    ||!Number.isInteger(m.cifradas)||m.cifradas<1||[m.sem_rls,m.sem_leitura,m.sem_conteudo,m.financeiras_claras].some(n=>n!==0))recusar();
  return true;
}
export function conferirTocReal(toc,tabelas){
  for(const nome of ['pgcrypto','unaccent']){
    if(!new RegExp('^\\d+;\\s+\\d+\\s+\\d+\\s+EXTENSION\\s+-\\s+'+nome+'(?:\\s|$)','m').test(toc))recusar();
  }
  const dados=toc.split('\n').map(l=>/ TABLE DATA (\S+) (\S+) \S+$/.exec(l)).filter(Boolean)
    .filter(m=>schemaApp(m[1])).map(m=>m[1]+'\0'+m[2]);
  const esperadas=new Set(tabelas.map(t=>t.schema+'\0'+t.tabela));
  if(dados.length!==esperadas.size||new Set(dados).size!==esperadas.size||dados.some(t=>!esperadas.has(t)))recusar();
  return dados.length;
}
async function lerDsn(conexao){
  const variavel=conexao==='direta'?'DATABASE_URL_SESSAO':conexao==='pooler-sessao'?'DATABASE_URL':null;
  if(!variavel||!fs.existsSync(ENV_ORIGINAL)||fs.statSync(ENV_ORIGINAL).size>1024*1024)recusar();
  const stream=fs.createReadStream(ENV_ORIGINAL,{encoding:'utf8'}),linhas=readline.createInterface({input:stream,crlfDelay:Infinity});
  let encontrado=null,n=0;
  try{for await(const linha of linhas){const m=/^\s*(?:export\s+)?(DATABASE_URL|DATABASE_URL_SESSAO)\s*=\s*(.*?)\s*$/.exec(linha);if(!m||m[1]!==variavel)continue;
    let v=m[2];if((v.startsWith('"')&&v.endsWith('"'))||(v.startsWith("'")&&v.endsWith("'")))v=v.slice(1,-1);encontrado=v;n++;}}
  finally{linhas.close();stream.destroy();}
  if(n!==1)recusar();urlValidada(encontrado,conexao);return encontrado;
}
function diretorioPrivado(destino){
  if(process.platform!=='win32'||!process.env.LOCALAPPDATA)recusar();
  const base=path.resolve(process.env.LOCALAPPDATA,'yFinnance','execucao-2026-12-07');
  const d=path.resolve(destino||'');
  if(!d.toLowerCase().startsWith((base+path.sep).toLowerCase())||!fs.lstatSync(d).isDirectory()||fs.lstatSync(d).isSymbolicLink())recusar();
  const ps=fileURLToPath(new URL('./resguardar-producao.ps1',import.meta.url));
  const r=execFileSync('pwsh',['-NoProfile','-File',ps,'-Modo','ConferirAcl','-Destino',d],{encoding:'utf8',stdio:['ignore','pipe','ignore'],windowsHide:true});
  if(JSON.parse(r)!==true)recusar();return d;
}
function nativo(comando,args,{env={},ca=null,entrada=null,offline=false}={}){
  const dockerArgs=['run','--rm','--pull','never','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges',
    '--label','yf.execucao=resguardo-producao-20261207',...(offline?['--network','none']:[]),
    ...(ca?['--mount',`type=bind,source=${ca},target=/yf-ca.crt,readonly`]:[]),
    ...(!offline?['--env','PGHOST','--env','PGPORT','--env','PGUSER','--env','PGPASSWORD','--env','PGDATABASE','--env','PGOPTIONS',
      '--env','PGSSLMODE=verify-full','--env','PGSSLROOTCERT=/yf-ca.crt','--env','PGPASSFILE=/yf-sem-pgpass','--env','PGCONNECT_TIMEOUT=15']:[]),
    ...(entrada?['-i']:[]),IMAGEM,comando,...args];
  return new Promise((resolve,reject)=>{
    const p=spawn('docker',dockerArgs,{env:{...process.env,...env},stdio:['pipe','pipe','ignore'],windowsHide:true,timeout:600000,killSignal:'SIGKILL'});
    const partes=[];let bytes=0;p.stdout.on('data',b=>{bytes+=b.length;if(bytes>TETO)p.kill('SIGKILL');else partes.push(b);});
    p.stdin.on('error',()=>{});p.on('error',()=>reject(Error('cliente-nativo')));p.on('close',c=>c===0&&bytes<=TETO?resolve(Buffer.concat(partes)):reject(Error('cliente-nativo')));p.stdin.end(entrada);
  });
}
const SQL_INVENTARIO=`select n.nspname as schema,c.relname as tabela,c.relkind,
 c.relrowsecurity and c.relforcerowsecurity as rls,
 has_table_privilege(current_user,c.oid,'SELECT') as leitura,
 exists(select 1 from pg_attribute a where a.attrelid=c.oid and a.attname='_yf_conteudo' and a.atttypid='pg_catalog.bytea'::regtype and not a.attisdropped) as conteudo
 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where (n.nspname='registro' or left(n.nspname,7)='tenant_') and c.relkind in('r','p') order by n.nspname,c.relname`;
const SQL_PAPEIS=`select json_build_object('papeis',
 (select json_agg(r) from(select rolname,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolcanlogin,rolreplication,rolbypassrls from pg_roles order by rolname)r),
 'membros',(select json_agg(m) from(select roleid,member,grantor,admin_option,inherit_option,set_option from pg_auth_members order by roleid,member,grantor)m)) catalogo`;
async function main(){
  const [modo,conexao,destino,...extras]=process.argv.slice(2);
  if(!['preflight','copiar'].includes(modo)||extras.length)recusar();
  const dir=diretorioPrivado(destino);
  const caArquivo=path.join(process.env.LOCALAPPDATA,'yFinnance','etapa-1','producao','prod-ca-2021.crt');
  const ca=fs.readFileSync(caArquivo,'utf8');const cert=new X509Certificate(ca);
  if(cert.fingerprint256!==CA_FP||Date.parse(cert.validTo)<=Date.now())recusar();
  const digests=JSON.parse(execFileSync('docker',['image','inspect',IMAGEM,'--format','{{json .RepoDigests}}'],{encoding:'utf8',stdio:['ignore','pipe','ignore'],windowsHide:true}));
  if(!digests.includes(IMAGEM))recusar();
  const u=urlValidada(await lerDsn(conexao),conexao);
  const conectar=()=>new pg.Client({host:u.hostname,port:5432,database:'postgres',user:decodeURIComponent(u.username),password:decodeURIComponent(u.password),
    ssl:{ca,rejectUnauthorized:true},connectionTimeoutMillis:20000,application_name:'yf-resguardo-readonly-20261207',options:'-c default_transaction_read_only=on'});
  const c=conectar();
  let banco=null,papeis=null;
  try{
    await c.connect();await c.query('begin isolation level repeatable read read only');await c.query("set local lock_timeout='15s'");await c.query("set local statement_timeout='10min'");
    const identidade=(await c.query("select current_user papel,session_user sessao,current_database() banco,current_setting('server_version_num')::int versao,r.rolsuper super,r.rolbypassrls bypass,current_setting('transaction_read_only')='on' somente_leitura from pg_roles r where rolname=current_user")).rows[0];
    const tabelas=(await c.query(SQL_INVENTARIO)).rows;
    const schemas=(await c.query("select nspname from pg_namespace where nspname='registro' or left(nspname,7)='tenant_' order by nspname")).rows.map(r=>r.nspname);
    if(!schemas.includes('registro')||schemas.some(s=>!schemaApp(s))||tabelas.some(t=>!schemaApp(t.schema)||!/^[_a-z][_a-z0-9]*$/.test(t.tabela)))recusar();
    const meta={...identidade,tls:c.connection.stream?.encrypted===true,schemas:schemas.length,tabelas:tabelas.length,
      cifradas:tabelas.filter(t=>t.tabela.startsWith('_yf_')).length,sem_rls:tabelas.filter(t=>!t.rls).length,sem_leitura:tabelas.filter(t=>!t.leitura).length,
      sem_conteudo:tabelas.filter(t=>t.tabela.startsWith('_yf_')&&!t.conteudo).length,
      financeiras_claras:tabelas.filter(t=>['transacoes','contas','faturas','audit_log','assinantes','admins'].includes(t.tabela)).length};
    validarPreflightReal(meta);
    const contagens={schemas:meta.schemas,tabelas:meta.tabelas,cifradas:meta.cifradas,sha256Inventario:sha(JSON.stringify(tabelas))};
    const extensoes=(await c.query("select e.extname nome,e.extversion versao,n.nspname schema from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname in('pgcrypto','unaccent') order by e.extname")).rows;
    if(extensoes.length!==2||extensoes.map(e=>e.nome).join(',')!=='pgcrypto,unaccent'||extensoes.some(e=>e.schema!=='extensions'||!e.versao))recusar();
    fs.writeFileSync(path.join(dir,'preflight.json'),JSON.stringify({...contagens,identidade,tls:meta.tls,extensoes},null,2),{flag:'wx',mode:0o600});
    if(modo==='preflight'){
      console.log(JSON.stringify(contagens));return;
    }
    let stdin='';for await(const p of process.stdin){stdin+=p;if(Buffer.byteLength(stdin)>16384)recusar();}
    const material=JSON.parse(stdin);stdin='';
    const chaves=configuracaoDeChaves({obrigatoria:true,ambiente:{YF_CHAVES_DADOS:JSON.stringify({'1':material.dados}),YF_VERSAO_CHAVE_DADOS:'1',YF_CHAVE_INDICES:material.indice}});
    material.dados=null;material.indice=null;
    const snapshot=(await c.query('select pg_export_snapshot() snapshot')).rows[0].snapshot;
    if(!/^[a-f0-9-]{1,128}$/i.test(snapshot))recusar();
    const bootstrap=(await c.query("select rolname as nome,oid::int as oid,rolsuper as super,rolcanlogin as login from pg_roles where oid=10")).rows[0];
    if(!bootstrap||!['supabase_admin','postgres'].includes(bootstrap.nome)||!bootstrap.super||!bootstrap.login)recusar();
    const database=(await c.query(SQL_DATABASE)).rows[0];
    const globaisNormalizados=(await c.query(SQL_PAPEIS_MANIFESTO)).rows;
    const manifesto={formato:'yf-prod-manifesto-1',id:randomUUID(),ref:REF,regiao:'sa-east-1',banco:'postgres',
      servidorVersao:identidade.versao,versaoDados:chaves.atual,criadoEm:new Date().toISOString(),snapshotSha256:sha(snapshot),
      bootstrap,database,extensoes,inventario:{schemas:meta.schemas,tabelas:meta.tabelas,cifradas:meta.cifradas}};
    const globaisAntes=sha(JSON.stringify((await c.query(SQL_PAPEIS)).rows));
    const env={PGHOST:u.hostname,PGPORT:'5432',PGDATABASE:'postgres',PGUSER:decodeURIComponent(u.username),PGPASSWORD:decodeURIComponent(u.password),
      PGOPTIONS:'-c default_transaction_read_only=on -c lock_timeout=15000 -c statement_timeout=600000'};
    banco=await nativo('pg_dump',['--no-password','--format=custom','--dbname=postgres','--snapshot='+snapshot,
      ...[...schemas,'util','extensions'].map(s=>'--schema="'+s+'"'),'--extension=pgcrypto','--extension=unaccent','--strict-names'],{env,ca:caArquivo});
    if(banco.subarray(0,5).toString()!=='PGDMP')recusar();
    papeis=await nativo('pg_dumpall',['--no-password','--database=postgres','--globals-only','--no-role-passwords'],{env,ca:caArquivo});
    if(!papeis.length||/\bPASSWORD\b/i.test(papeis.toString('utf8')))recusar();
    // Uma segunda transação lê o catálogo atual; o snapshot repetível antigo
    // não poderia detectar alterações de papéis/membros durante a cópia.
    const fresco=conectar();
    try{await fresco.connect();await fresco.query('begin read only');
      if(globaisAntes!==sha(JSON.stringify((await fresco.query(SQL_PAPEIS)).rows))
        ||JSON.stringify(database)!==JSON.stringify((await fresco.query(SQL_DATABASE)).rows[0])
        ||JSON.stringify(globaisNormalizados)!==JSON.stringify((await fresco.query(SQL_PAPEIS_MANIFESTO)).rows))recusar();
    }finally{await fresco.query('rollback').catch(()=>{});await fresco.end().catch(()=>{});}
    const toc=(await nativo('pg_restore',['--list'],{entrada:banco,offline:true})).toString('utf8');
    const itensDadosToc=conferirTocReal(toc,tabelas);
    // Same repeatable snapshot used by pg_dump --snapshot; no later baseline.
    await c.query("set local search_path=pg_catalog;set local timezone='UTC';set local bytea_output='hex'");
    const consultar=async sql=>(await c.query(sql)).rows;
    const noEscopo=async(schema,sql)=>{await c.query('savepoint resumo_financeiro');try{
      await c.query("select set_config('search_path',$1,true),set_config('yf.escopo',$2,true),set_config('yf.chaves_dados',$3,true),set_config('yf.versao_chave_dados',$4,true),set_config('yf.chave_indices',$5,true)",
        [identificador(schema)+',util,extensions,pg_temp',schema,JSON.stringify(chaves.chaves),chaves.atual,chaves.indice]);
      return(await c.query(sql)).rows;
    }finally{await c.query('rollback to savepoint resumo_financeiro');}};
    const key=chaveResumos(chaves,manifesto);try{
      manifesto.resumos=await coletarResumos({consultar,noEscopo,tabelas,key});
    }finally{key.fill(0);}
    manifesto.tocSha256=sha(toc);
    const pacote=gravarPacote({diretorio:dir,banco,papeis,manifesto,chaves});
    await c.query('rollback');
    const resultado={...contagens,itensDadosToc,pacote:pacote.id,formato:pacote.formato,manifestoCifrado:true,
      resumosDoMesmoSnapshot:true,arquivos:pacote.arquivos};
    fs.writeFileSync(path.join(dir,'resultado.json'),JSON.stringify(resultado,null,2),{flag:'wx',mode:0o600});console.log(JSON.stringify(resultado));
  }finally{
    banco?.fill(0);papeis?.fill(0);await c.query('rollback').catch(()=>{});await c.end().catch(()=>{});
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(()=>{
  console.error('Resguardo não concluído. Alvo, CA, papel, leitura física integral ou cliente reprovaram; nenhum segredo foi exibido.');process.exitCode=1;
});
