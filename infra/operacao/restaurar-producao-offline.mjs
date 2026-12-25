// Offline recovery only: accepts an explicit private package and stdin material.
import fs from 'node:fs';
import path from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {IMAGEM,abrirPacote,materialDeRecuperacao,chaveResumos,coletarResumos,extrairTabelasToc,sqlFisico,SQL_INVENTARIO,SQL_DATABASE,SQL_CATALOGO,resumirCatalogo,sha,schemaApp,canonico,literal,identificador,diretorioPacote,prepararPapeisOffline} from './pacote-producao.mjs';
const fail=()=>{throw Error('Recuperação offline recusada.');};
const equal=(a,b)=>JSON.stringify(canonico(a))===JSON.stringify(canonico(b));
const command=(...a)=>execFileSync('docker',a,{encoding:'utf8',stdio:['ignore','pipe','ignore'],windowsHide:true,maxBuffer:16*1024*1024,timeout:120000});
async function pipe(args,input){return await new Promise((resolve,reject)=>{const p=spawn('docker',args,{stdio:['pipe','pipe','ignore'],windowsHide:true,timeout:900000});const out=[];let n=0;p.stdout.on('data',b=>{n+=b.length;if(n>16*1024*1024)p.kill('SIGKILL');else out.push(b);});p.stdin.on('error',()=>{});p.on('error',()=>reject(Error('cliente offline')));p.on('close',c=>c===0&&n<=16*1024*1024?resolve(Buffer.concat(out).toString()):reject(Error('cliente offline')));p.stdin.end(input);});}
export function validarDaemonLocal({ambiente=process.env,consultarContexto=()=>JSON.parse(command('context','inspect','--format','{{json .Endpoints.docker.Host}}'))}={}){const local=h=>typeof h==='string'&&(/^(?:unix:\/\/\/(?:var\/run|run\/user\/\d+)\/docker\.sock|npipe:\/{4}\.\/pipe\/[a-zA-Z0-9_-]+)$/.test(h));if(ambiente.DOCKER_HOST&&!local(ambiente.DOCKER_HOST))fail();if(!local(consultarContexto()))fail();return true;}
export function validarIsolamento(i,{nome,volume,id}){
 const v=i.Mounts?.filter(m=>m.Type==='volume')??[],t=i.Mounts?.filter(m=>m.Type==='tmpfs')??[],tf=i.HostConfig?.Tmpfs??{};
 if(i.Name!=='/'+nome||i.Config?.Labels?.['yf.execucao']!==id||i.Config?.Labels?.['yf.finalidade']!=='recuperacao-offline-producao'||i.Config.Image!==IMAGEM||i.Config.User!=='postgres'||i.HostConfig.NetworkMode!=='none'||Object.keys(i.HostConfig.PortBindings??{}).length||i.Mounts.some(m=>!['volume','tmpfs'].includes(m.Type))||v.length!==1||v[0].Name!==volume||v[0].Destination!=='/var/lib/postgresql/data'||Object.keys(tf).sort().join(',')!=='/tmp,/var/run/postgresql'||Object.values(tf).some(s=>s!=='uid=999,gid=999,mode=0700')||(t.length!==0&&(t.length!==2||t.map(m=>m.Destination).sort().join(',')!=='/tmp,/var/run/postgresql'))||!i.HostConfig.ReadonlyRootfs||i.HostConfig.CapAdd?.length||i.HostConfig.CapDrop?.join(',')!=='ALL'||!i.HostConfig.SecurityOpt?.includes('no-new-privileges')||i.HostConfig.LogConfig?.Type!=='none')fail();return true;
}
export function validarPreparador(i,{nome,volume,id}){
 const mounts=i.Mounts??[],chown=i.HostConfig?.CapAdd;if(i.Name!=='/'+nome+'-preparar'||i.Config?.Labels?.['yf.execucao']!==id||i.Config?.Labels?.['yf.finalidade']!=='recuperacao-offline-producao'||i.Config.Image!==IMAGEM||i.Config.User!=='0:0'||i.HostConfig?.NetworkMode!=='none'||Object.keys(i.HostConfig.PortBindings??{}).length||mounts.length!==1||mounts[0].Type!=='volume'||mounts[0].Name!==volume||mounts[0].Destination!=='/var/lib/postgresql/data'||!i.HostConfig.ReadonlyRootfs||!Array.isArray(chown)||chown.length!==1||!['CHOWN','CAP_CHOWN'].includes(chown[0])||i.HostConfig.CapDrop?.join(',')!=='ALL'||!i.HostConfig.SecurityOpt?.includes('no-new-privileges')||i.HostConfig.LogConfig?.Type!=='none')fail();return true;
}
/** Deletes only resources whose exact names, labels and isolation match this UUID. */
export function limparRecursosRecuperacao({nome,volume,id}){
 if(!/^[a-f0-9-]{36}$/.test(id)||nome!=='yf-recuperacao-producao-'+id.replaceAll('-','')||volume!==nome)fail();validarDaemonLocal();
 // Listing first distinguishes absence from an unreachable daemon; inspect errors never mean absent.
 for(const n of [nome+'-preparar',nome]){const ids=command('container','ls','-a','--filter','name=^/'+n+'$','--format','{{.ID}}').trim();if(!ids)continue;const i=JSON.parse(command('inspect',n))[0];if(n.endsWith('-preparar'))validarPreparador(i,{nome,volume,id});else validarIsolamento(i,{nome,volume,id});command('rm','-f',n);}
 const nomes=command('volume','ls','--filter','label=yf.execucao='+id,'--format','{{.Name}}').trim().split('\n').filter(Boolean);
 if(nomes.some(n=>n!==volume))fail();if(nomes.includes(volume)){const v=JSON.parse(command('volume','inspect',volume))[0];if(v.Name!==volume||v.Labels['yf.execucao']!==id||v.Labels['yf.finalidade']!=='recuperacao-offline-producao')fail();command('volume','rm',volume);}
 return {containerNovoRemovido:true,preparadorNovoRemovido:true,volumeNovoRemovido:true};
}
function validarPastaPrivada(dir){
 diretorioPacote(dir);if(process.platform==='win32'){const script=fileURLToPath(new URL('./restaurar-producao-offline.ps1',import.meta.url));const r=execFileSync('pwsh',['-NoProfile','-File',script,'-ConferirAcl','-Diretorio',dir],{encoding:'utf8',stdio:['ignore','pipe','ignore'],windowsHide:true});if(JSON.parse(r)!==true)fail();}
 else {const s=fs.statSync(dir);if(s.uid!==process.getuid()||(s.mode&0o077)!==0)fail();for(const f of ['frota.yfbackup','papeis.yfbackup','manifesto.yfbackup','pacote.json']){const s=fs.statSync(path.join(dir,f));if(s.uid!==process.getuid()||(s.mode&0o077)!==0)fail();}}
}
const tabelasDiario=['diario_estado','diario_identidades','diario_exclusoes'];
const doDiario=t=>t.schema==='registro'&&tabelasDiario.includes(t.tabela);

// O diário não concede leitura ao aplicativo. Após util.proteger_acesso,
// pode existir SELECT, mas a política restritiva deve continuar negando linhas.
// O REVOKE da instalação materializa a ACL padrão do dono. pg_dump pode
// omiti-la e o restore então deixa relacl nula. No clone isolado só reaplicamos
// esse REVOKE se a representação explícita reproduzir o HMAC do catálogo inteiro.
export async function recomporAclDiarioOffline({consultar,psql,key,esperado}){
 const cat=await consultar(SQL_CATALOGO);
 const diario=cat[0].v.relations.filter(r=>r.schema==='registro' && r.relkind==='r' && tabelasDiario.includes(r.nome));
 if(diario.length!==tabelasDiario.length || diario.some(r=>r.relacl!==null))fail();
 const padrao=await consultar("select relname as nome, pg_catalog.acldefault('r',relowner) as acl from pg_catalog.pg_class where relnamespace='registro'::regnamespace and relkind='r' and relname in ('diario_estado','diario_identidades','diario_exclusoes')");
 for(const r of diario){
  const original=padrao.find(a=>a.nome===r.nome);
  if(!original || !Array.isArray(original.acl))fail();
  r.relacl=original.acl;
 }
 if(resumirCatalogo(cat,key,esperado)!==esperado)fail();
 await psql('revoke all on table registro.diario_estado, registro.diario_identidades, registro.diario_exclusoes from public;');
 const efetivo=resumirCatalogo(await consultar(SQL_CATALOGO),key,esperado);
 if(efetivo!==esperado)fail();
 return efetivo;
}

export async function conferirDiarioOffline({tabelas,consultar,psql,base}){
 const diario=tabelas.filter(doDiario);
 if(!diario.length)return 0;
 if(new Set(diario.map(t=>t.tabela)).size!==tabelasDiario.length)fail();
 const [estado]=await consultar(`select
  (select count(*)=2 from pg_trigger
   where tgrelid='registro._yf_assinantes'::regclass and tgenabled='A'
   and tgfoid='registro.diario_capturar()'::regprocedure
   and tgname in ('diario_ciclo','diario_sem_truncate')) as gatilhos,
  (select count(*)=3 from pg_policies where schemaname='registro'
   and tablename in ('diario_estado','diario_identidades','diario_exclusoes')
   and policyname='diario_guardar' and permissive='RESTRICTIVE' and cmd='ALL') as politicas`);
 if(estado?.gatilhos!==true||estado.politicas!==true)fail();
 for(const papel of ['yf_runtime','yf_provisionador']){
  await psql(base+`set local role ${papel};
   do $prova$
   declare alvo regclass; escopo text; visivel boolean;
   begin
    foreach alvo in array array['registro.diario_estado'::regclass,
      'registro.diario_identidades'::regclass,'registro.diario_exclusoes'::regclass] loop
     if has_table_privilege(current_user,alvo,'TRUNCATE') then raise exception 'truncamento permitido'; end if;
     if has_table_privilege(current_user,alvo,'SELECT') then
      foreach escopo in array array['registro','tenant_recuperacao-negada'] loop
       perform set_config('yf.escopo',escopo,true);
       execute format('select exists(select from %s)',alvo) into strict visivel;
       if visivel then raise exception 'diario visivel'; end if;
      end loop;
     elsif has_any_column_privilege(current_user,alvo,'SELECT') then
      raise exception 'leitura parcial do diario';
     end if;
    end loop;
   end $prova$;rollback;`);
 }
 return diario.length;
}
export async function restaurarOffline({diretorio,material}){
 const start=Date.now(),dir=path.resolve(diretorio);validarPastaPrivada(dir);const chaves=materialDeRecuperacao(material),pacote=abrirPacote({diretorio:dir,chaves}),m=pacote.manifesto,key=chaveResumos(chaves,m),globals=prepararPapeisOffline(pacote.papeis,m);
 let container=null,volume=null,recursosTentados=false,resultado=null,etapa='preflight offline',temporarios=null;
 const id=randomUUID(),nome='yf-recuperacao-producao-'+id.replaceAll('-',''),label=['--label','yf.execucao='+id,'--label','yf.finalidade=recuperacao-offline-producao'];
 const psql=sql=>pipe(['exec','-i',container,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U',m.bootstrap.nome,'-d','yf_recuperacao_operacional'],sql);
 const base="begin isolation level repeatable read read only;set local temp_file_limit=0;set local work_mem='128MB';set local search_path=pg_catalog;set local timezone='UTC';set local bytea_output='hex';set local statement_timeout='10min';";
 const consultar=async q=>JSON.parse((await psql(base+`select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) from(${q})q;rollback;`)).trim());
 const noEscopo=async(s,q,escopo=s)=>{if(!schemaApp(s))fail();return JSON.parse((await psql(base+`set local role yf_runtime;set local search_path=${identificador(s)},util,extensions,pg_temp;do $$begin perform set_config('yf.escopo',${literal(escopo)},true);perform set_config('yf.chaves_dados',${literal(JSON.stringify(chaves.chaves))},true);perform set_config('yf.versao_chave_dados',${literal(chaves.atual)},true);perform set_config('yf.chave_indices',${literal(chaves.indice)},true);end$$;select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) from(${q})q;rollback;`)).trim());};
 try{
  validarDaemonLocal();if(!JSON.parse(command('image','inspect',IMAGEM,'--format','{{json .RepoDigests}}')).includes(IMAGEM))fail();
  const toc=await pipe(['run','--rm','--pull','never','--network','none','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--log-driver','none',...label,'-i',IMAGEM,'pg_restore','--list'],pacote.banco),tabelas=extrairTabelasToc(toc);if(sha(toc)!==m.tocSha256||tabelas.length!==m.inventario.tabelas)fail();
  etapa='volume novo';container=nome;volume=nome;recursosTentados=true;command('volume','create',...label,volume);const vi=JSON.parse(command('volume','inspect',volume))[0];if(vi.Name!==volume||vi.Labels['yf.execucao']!==id)fail();
  command('run','--rm','--pull','never','--name',nome+'-preparar','--network','none','--read-only','--user','0:0','--cap-drop','ALL','--cap-add','CHOWN','--security-opt','no-new-privileges','--log-driver','none',...label,'--mount',`type=volume,source=${volume},target=/var/lib/postgresql/data`,'--entrypoint','/bin/sh',IMAGEM,'-ec','chown 0:0 /var/lib/postgresql/data; test -z "$(find /var/lib/postgresql/data -mindepth 1 -maxdepth 1 -print -quit)"; chmod 0700 /var/lib/postgresql/data; chown 999:999 /var/lib/postgresql/data');
  command('run','-d','--pull','never','--name',container,'--network','none','--user','postgres','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges','--log-driver','none','--memory','1536m','--cpus','2',...label,'--mount',`type=volume,source=${volume},target=/var/lib/postgresql/data`,'--tmpfs','/tmp:uid=999,gid=999,mode=0700','--tmpfs','/var/run/postgresql:uid=999,gid=999,mode=0700','--env','POSTGRES_DB=yf_recuperacao_operacional','--env','POSTGRES_USER='+m.bootstrap.nome,'--env','POSTGRES_HOST_AUTH_METHOD=trust',IMAGEM,'postgres','-c','listen_addresses=','-c','log_statement=none','-c','log_min_error_statement=panic','-c','log_error_verbosity=terse','-c','temp_file_limit=0');
  validarIsolamento(JSON.parse(command('inspect',container))[0],{nome,volume,id});etapa='inicialização';let ready=false;for(let i=0;i<100;i++){try{const s=await psql("select current_setting('listen_addresses')='',current_setting('server_version_num');");if(s.trim()==='t|170006'&&command('exec',container,'readlink','/proc/1/exe').includes('/postgres')){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,300));}if(!ready)fail();
  etapa='papéis';await psql(globals);await psql(`alter database yf_recuperacao_operacional owner to ${identificador(m.database.owner)};`);
  etapa='arquivo nativo';await pipe(['exec','-i','--env','PGOPTIONS=-c work_mem=128MB -c maintenance_work_mem=128MB -c temp_file_limit=262144',container,'pg_restore','--single-transaction','--exit-on-error','-U',m.bootstrap.nome,'-d','yf_recuperacao_operacional'],pacote.banco);
  etapa='ACL database';await psql('revoke all privileges on database yf_recuperacao_operacional from public;\n'+m.database.acl.map(a=>`grant ${a.privilege} on database yf_recuperacao_operacional to ${a.role==='PUBLIC'?'public':identificador(a.role)}${a.grantable?' with grant option':''};`).join('\n'));if(!equal((await consultar(SQL_DATABASE))[0],m.database))fail();
  etapa='inventário';const inv=await consultar(SQL_INVENTARIO);if(inv.length!==m.inventario.tabelas||new Set(inv.map(t=>t.schema)).size!==m.inventario.schemas||inv.filter(t=>t.tabela.startsWith('_yf_')).length!==m.inventario.cifradas||inv.some(t=>!t.rls||!t.force))fail();
  etapa='HMAC do snapshot original';const resumo=await coletarResumos({consultar,noEscopo,tabelas,key,catalogoEsperado:m.resumos.catalogoHmac});
  if(resumo.catalogoHmac!==m.resumos.catalogoHmac && tabelas.some(doDiario)){
   etapa='ACL explícita do diário';
   resumo.catalogoHmac=await recomporAclDiarioOffline({consultar,psql,key,esperado:m.resumos.catalogoHmac});
  }
  etapa='HMAC do snapshot original';
  if(!equal(resumo,m.resumos))fail();
  etapa='autenticação de todas views cifradas';let logicas=0;for(const t of tabelas.filter(t=>t.tabela.startsWith('_yf_')))logicas+=Number((await noEscopo(t.schema,sqlFisico(t.schema,t.tabela.slice(4),key)))[0].n);
  etapa='isolamento do diário';const diario=await conferirDiarioOffline({tabelas,consultar,psql,base});
  etapa='isolamento RLS';let rls=0;for(const s of [...new Set(tabelas.map(t=>t.schema))]){const ts=tabelas.filter(t=>t.schema===s&&!doDiario(t)),q=`select coalesce(sum(n),0)::text as n from(${ts.map(t=>`select count(*)::bigint as n from ${identificador(s)}.${identificador(t.tabela)}`).join(' union all ')})x`;if((await noEscopo(s,q,'tenant_recuperacao-negada'))[0].n!=='0')fail();rls+=ts.length;}
  etapa='extensões e integridade';const ext=await consultar("select e.extname as nome,e.extversion as versao,n.nspname as schema from pg_extension e join pg_namespace n on n.oid=e.extnamespace where e.extname in('pgcrypto','unaccent') order by e.extname");if(!equal(ext,m.extensoes))fail();const integrity=(await consultar("select (select count(*) from pg_index i join pg_class c on c.oid=i.indrelid join pg_namespace n on n.oid=c.relnamespace where (n.nspname='registro' or left(n.nspname,7)='tenant_') and not i.indisvalid)::int as indices_invalidos,util.sem_acento('ação')='acao' as unaccent,to_tsvector('simple',util.sem_acento('Pão francês')) @@ plainto_tsquery('simple',util.sem_acento('pao')) as fts"))[0];if(integrity.indices_invalidos||!integrity.unaccent||!integrity.fts)fail();
  temporarios=(await consultar("select temp_files::text as arquivos,temp_bytes::text as bytes,(select count(*) from pg_tablespace where spcname not in('pg_default','pg_global'))::int as tablespaces_externos,current_setting('data_directory')='/var/lib/postgresql/data' as diretorio_guardado,current_setting('temp_tablespaces')='' as tablespace_padrao from pg_stat_database where datname=current_database()"))[0];if(temporarios.tablespaces_externos||!temporarios.diretorio_guardado||!temporarios.tablespace_padrao)fail();
  resultado={ok:true,instante:new Date().toISOString(),duracaoMs:Date.now()-start,pacote:m.id,origemConsultada:false,materialObtidoAutomaticamente:false,snapshotOriginalConferido:true,tabelas:inv.length,linhasFisicas:resumo.fisicos.reduce((s,r)=>s+Number(r.n),0),viewsCifradas:m.inventario.cifradas,linhasAutenticadas:logicas,saldos:resumo.financeiros.filter(r=>r.tipo==='saldos'&&r.presente).reduce((s,r)=>s+Number(r.n),0),faturas:resumo.financeiros.filter(r=>r.tipo==='faturas'&&r.presente).reduce((s,r)=>s+Number(r.n),0),viewsFinanceirasAusentes:resumo.financeiros.filter(r=>!r.presente).length,rlsTabelas:rls+diario,tabelasDiario:diario,tocSha256:sha(toc),manifestoAutenticado:true,temporarios,cofreIndependenteComprovado:false};
 }catch{resultado={ok:false,etapa,erro:'Recuperação offline recusada; nenhum erro cru, dado ou segredo foi emitido.'};}
 finally{
  try{resultado.limpeza=recursosTentados?limparRecursosRecuperacao({nome,volume,id}):{recursosCriados:false};}catch{resultado.ok=false;resultado.limpeza={ok:false};}
  try{for(const f of pacote.index.arquivos){const b=fs.readFileSync(path.join(dir,f.nome));if(b.length!==f.bytes||sha(b)!==f.sha256)fail();}resultado.arquivosOriginaisPreservados=true;}catch{resultado.ok=false;}
  pacote.banco.fill(0);pacote.papeis.fill(0);key.fill(0);
 }
 return resultado;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 let input='';try{if(process.argv.length!==3)fail();for await(const b of process.stdin){input+=b;if(Buffer.byteLength(input)>65536)fail();}const material=JSON.parse(input);input='';const result=await restaurarOffline({diretorio:process.argv[2],material});console.log(JSON.stringify(result));if(!result.ok)process.exitCode=1;}catch{console.error('Recuperação offline recusada; pacote, material, daemon local ou isolamento inválidos.');process.exitCode=1;}
}
