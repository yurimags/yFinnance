// Shared package contract. No connection or credential/profile lookup by import.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,createHmac,hkdfSync} from 'node:crypto';
import {cifrarBackup,abrirBackup,configuracaoDeChaves} from '../../src/core/chaves-dados.mjs';
export const REF='qogpfhaeqlgznkrwanjl';
export const IMAGEM='postgres@sha256:00bc86618629af00d2937fdc5a5d63db3ff8450acf52f0636ec813c7f4902929';
export const TETO=256*1024*1024;
export const sha=b=>createHash('sha256').update(b).digest('hex');
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const bad=()=>{throw Error('Pacote de recuperação inválido.');};
export const literal=s=>"'"+String(s).replaceAll("'","''")+"'";
export const identificador=s=>'"'+String(s).replaceAll('"','""')+'"';
export const schemaApp=s=>s==='registro'||/^tenant_[a-z0-9][a-z0-9-]{2,55}$/.test(s);
export const idTabela=(s,t)=>sha(s+'\0'+t);
export function canonico(v){return Array.isArray(v)?v.map(canonico):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonico(v[k])])):v;}
export const hmacObjeto=(v,key)=>createHmac('sha256',key).update(JSON.stringify(canonico(v))).digest('hex');
export function materialDeRecuperacao(m){
 if(!m||typeof m!=='object')bad();const chaves=m.chaves??{'1':m.dados},atual=m.atual??'1';
 return configuracaoDeChaves({obrigatoria:true,ambiente:{YF_CHAVES_DADOS:JSON.stringify(chaves),YF_VERSAO_CHAVE_DADOS:atual,YF_CHAVE_INDICES:m.indice}});
}
/** pg_dumpall preserves grantors. The OID10 role must be bootstrapped, not renamed. */
export function prepararPapeisOffline(bytes,manifesto){
 validarManifesto(manifesto,{comArquivos:true});if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>TETO)bad();
 const texto=bytes.toString('utf8');if(/\bPASSWORD\b/i.test(texto))bad();const linhas=texto.split('\n'),boot=manifesto.bootstrap.nome;
 const criar=`CREATE ROLE ${boot};`,alterar=linhas.filter(l=>l.startsWith(`ALTER ROLE ${boot} WITH `));
 if(linhas.filter(l=>l===criar).length!==1||alterar.length!==1||!(/\bSUPERUSER\b/.test(alterar[0]))||/\bNOSUPERUSER\b/.test(alterar[0])||!(/\bLOGIN\b/.test(alterar[0]))||/\bNOLOGIN\b/.test(alterar[0]))bad();
 return linhas.filter(l=>l!==criar).join('\n');
}
function chavesExatas(o,keys){if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).some(k=>!keys.includes(k)))bad();}
export function validarManifesto(m,{comArquivos=false}={}){
 chavesExatas(m,['formato','id','ref','regiao','banco','servidorVersao','clienteImagem','versaoDados','criadoEm','snapshotSha256','bootstrap','database','extensoes','tocSha256','inventario','resumos','arquivos']);
 if(m.formato!=='yf-prod-manifesto-1'||m.ref!==REF||m.regiao!=='sa-east-1'||m.banco!=='postgres'||m.servidorVersao!==170006
 ||!/^[-a-f0-9]{36}$/.test(m.id)||!(/^[1-9]\d{0,4}$/.test(m.versaoDados))||!Number.isFinite(Date.parse(m.criadoEm))||!hex(m.snapshotSha256)||!hex(m.tocSha256)||(m.clienteImagem&&m.clienteImagem!==IMAGEM))bad();
 chavesExatas(m.bootstrap,['nome','oid','super','login']);if(m.bootstrap.oid!==10||m.bootstrap.super!==true||m.bootstrap.login!==true||!['supabase_admin','postgres'].includes(m.bootstrap.nome))bad();
 chavesExatas(m.database,['owner','acl']);if(!/^[a-z_][a-z0-9_]{0,62}$/.test(m.database.owner)||!Array.isArray(m.database.acl)||m.database.acl.length>500)bad();
 for(const a of m.database.acl){chavesExatas(a,['role','privilege','grantable']);if(!(a.role==='PUBLIC'||/^[a-z_][a-z0-9_]{0,62}$/.test(a.role))||!['CREATE','CONNECT','TEMPORARY'].includes(a.privilege)||typeof a.grantable!=='boolean'||(a.role==='PUBLIC'&&a.grantable))bad();}
 if(!Array.isArray(m.extensoes)||m.extensoes.length!==2||m.extensoes.map(e=>e.nome).sort().join(',')!=='pgcrypto,unaccent')bad();
 for(const e of m.extensoes){chavesExatas(e,['nome','versao','schema']);if(e.schema!=='extensions'||!/^\d+\.\d+$/.test(e.versao))bad();}
 chavesExatas(m.inventario,['schemas','tabelas','cifradas']);if(!Number.isInteger(m.inventario.schemas)||m.inventario.schemas<1||!Number.isInteger(m.inventario.tabelas)||m.inventario.tabelas<1||m.inventario.tabelas>50000||!Number.isInteger(m.inventario.cifradas)||m.inventario.cifradas<1)bad();
 chavesExatas(m.resumos,['fisicos','financeiros','catalogoHmac','papeisHmac']);if(!hex(m.resumos.catalogoHmac)||!hex(m.resumos.papeisHmac)||!Array.isArray(m.resumos.fisicos)||m.resumos.fisicos.length!==m.inventario.tabelas||!Array.isArray(m.resumos.financeiros))bad();
 const ids=new Set();for(const p of m.resumos.fisicos){chavesExatas(p,['id','n','h']);if(!hex(p.id)||!hex(p.h)||!/^\d+$/.test(p.n)||ids.has(p.id))bad();ids.add(p.id);}
 const financeiros=new Set();for(const p of m.resumos.financeiros){chavesExatas(p,['id','tipo','presente','n','h','total_h']);const id=p.id+':'+p.tipo;if(!hex(p.id)||!['saldos','faturas'].includes(p.tipo)||typeof p.presente!=='boolean'||financeiros.has(id))bad();financeiros.add(id);if(p.presente&&(!/^\d+$/.test(p.n)||!hex(p.h)||!hex(p.total_h)))bad();if(!p.presente&&Object.keys(p).length!==3)bad();}
 if(comArquivos||m.arquivos){if(!Array.isArray(m.arquivos)||m.arquivos.length!==2)bad();validarArquivos(m.arquivos,['frota.yfbackup','papeis.yfbackup']);if(m.clienteImagem!==IMAGEM)bad();}
 return true;
}
function validarArquivos(a,names){if(a.length!==names.length||new Set(a.map(f=>f.nome)).size!==names.length)bad();for(const f of a){chavesExatas(f,['nome','bytes','sha256']);if(!names.includes(f.nome)||!Number.isSafeInteger(f.bytes)||f.bytes<1||f.bytes>TETO*2||!hex(f.sha256))bad();}}
export function chaveResumos(chaves,m){const v=chaves.chaves[m.versaoDados];if(!hex(v)||!/^[-a-f0-9]{36}$/.test(m.id))bad();return Buffer.from(hkdfSync('sha256',Buffer.from(v,'hex'),m.id,'yfinnance:recuperacao-resumos:1',32));}
function regular(dir,n){const p=path.join(dir,n),s=fs.lstatSync(p),cap=n==='pacote.json'?65536:n==='manifesto.yfbackup'?16*1024*1024:TETO*2;if(!s.isFile()||s.isSymbolicLink()||s.size>cap)bad();return p;}
export function diretorioPacote(d){
 const dir=path.resolve(d);if(!path.isAbsolute(d)||!fs.lstatSync(dir).isDirectory()||fs.lstatSync(dir).isSymbolicLink())bad();
 const real=fs.realpathSync(dir);if(real!==dir||/(?:^|[\\/])src[\\/]web(?:[\\/]|$)/i.test(real))bad();return dir;
}
function gravarNovo(p,b){fs.writeFileSync(p,b,{flag:'wx',mode:0o600});const fd=fs.openSync(p,'r+');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}}
export function gravarPacote({diretorio,banco,papeis,manifesto,chaves}){
 const d=diretorioPacote(diretorio);validarManifesto(manifesto);if(!Buffer.isBuffer(banco)||banco.length>TETO||banco.subarray(0,5).toString()!=='PGDMP'||!Buffer.isBuffer(papeis)||!papeis.length||papeis.length>TETO||/\bPASSWORD\b/i.test(papeis.toString()))bad();
 for(const n of ['frota.yfbackup','papeis.yfbackup','manifesto.yfbackup','pacote.json'])if(fs.existsSync(path.join(d,n)))bad();
 const files=[];for(const [nome,bytes,escopo] of [['frota.yfbackup',banco,REF],['papeis.yfbackup',papeis,REF+':papeis']]){const b=Buffer.from(cifrarBackup(bytes.toString('base64'),escopo,chaves));gravarNovo(path.join(d,nome),b);if(!Buffer.from(abrirBackup(b.toString(),escopo,chaves),'base64').equals(bytes))bad();files.push({nome,bytes:b.length,sha256:sha(b)});}
 const m={...manifesto,clienteImagem:IMAGEM,arquivos:files};validarManifesto(m,{comArquivos:true});const b=Buffer.from(cifrarBackup(JSON.stringify(m),REF+':manifesto:2',chaves));gravarNovo(path.join(d,'manifesto.yfbackup'),b);if(JSON.stringify(JSON.parse(abrirBackup(b.toString(),REF+':manifesto:2',chaves)))!==JSON.stringify(m))bad();
 const index={formato:'yf-prod-pacote-2',id:m.id,arquivos:[...files,{nome:'manifesto.yfbackup',bytes:b.length,sha256:sha(b)}]};gravarNovo(path.join(d,'pacote.json'),JSON.stringify(index));return index;
}
export function abrirPacote({diretorio,chaves}){
 const dir=diretorioPacote(diretorio),i=JSON.parse(fs.readFileSync(regular(dir,'pacote.json'),'utf8'));chavesExatas(i,['formato','id','arquivos']);if(i.formato!=='yf-prod-pacote-2'||!Array.isArray(i.arquivos))bad();validarArquivos(i.arquivos,['frota.yfbackup','papeis.yfbackup','manifesto.yfbackup']);
 const bytes={};for(const f of i.arquivos){const b=fs.readFileSync(regular(dir,f.nome));if(b.length!==f.bytes||sha(b)!==f.sha256)bad();bytes[f.nome]=b;}
 const m=JSON.parse(abrirBackup(bytes['manifesto.yfbackup'].toString(),REF+':manifesto:2',chaves));validarManifesto(m,{comArquivos:true});if(m.id!==i.id||JSON.stringify(m.arquivos)!==JSON.stringify(i.arquivos.filter(f=>f.nome!=='manifesto.yfbackup')))bad();
 const banco=Buffer.from(abrirBackup(bytes['frota.yfbackup'].toString(),REF,chaves),'base64'),papeis=Buffer.from(abrirBackup(bytes['papeis.yfbackup'].toString(),REF+':papeis',chaves),'base64');if(banco.length>TETO||!papeis.length||papeis.length>TETO||banco.subarray(0,5).toString()!=='PGDMP'||/\bPASSWORD\b/i.test(papeis.toString()))bad();return {manifesto:m,banco,papeis,index:i};
}
export function extrairTabelasToc(toc){const t=toc.split('\n').map(l=>/ TABLE DATA (\S+) (\S+) \S+$/.exec(l)).filter(Boolean).map(m=>({schema:m[1],tabela:m[2]}));if(!t.length||t.some(t=>!schemaApp(t.schema)||!/^[_a-z][_a-z0-9]*$/.test(t.tabela))||new Set(t.map(t=>idTabela(t.schema,t.tabela))).size!==t.length)bad();for(const n of ['pgcrypto','unaccent'])if(!new RegExp('^\\d+;\\s+\\d+\\s+\\d+\\s+EXTENSION\\s+-\\s+'+n+'(?:\\s|$)','m').test(toc))bad();return t;}
export function sqlFisico(schema,tabela,key){if(!schemaApp(schema)||!/^[_a-z][_a-z0-9]*$/.test(tabela)||!Buffer.isBuffer(key)||key.length!==32)bad();const k=literal(key.toString('hex'));return `select count(*)::text as n,encode(extensions.hmac(convert_to(coalesce(string_agg(j,E'\\n' order by j collate "C"),''),'UTF8'),decode(${k},'hex'),'sha256'),'hex') as h from(select encode(extensions.hmac(convert_to(to_jsonb(t)::text,'UTF8'),decode(${k},'hex'),'sha256'),'hex') as j from ${identificador(schema)}.${identificador(tabela)} t)x`;}
export function sqlFinanceiro(schema,tipo,key){if(!schemaApp(schema)||!['saldos','faturas'].includes(tipo)||!Buffer.isBuffer(key)||key.length!==32)bad();const s=tipo==='saldos',cols=s?['conta_id','saldo_centavos']:['fatura_id','conta_id','total_centavos','total_pago_centavos'],id=s?'conta_id':'fatura_id',sum=s?'saldo_centavos':'total_centavos',k=literal(key.toString('hex'));return `select count(*)::text as n,encode(extensions.hmac(convert_to(coalesce(string_agg(j,E'\\n' order by o),''),'UTF8'),decode(${k},'hex'),'sha256'),'hex') as h,encode(extensions.hmac(convert_to(coalesce(sum(s)::text,'0'),'UTF8'),decode(${k},'hex'),'sha256'),'hex') as total_h from(select ${identificador(id)} as o,${sum}::numeric as s,jsonb_build_array(${cols.map(identificador).join(',')})::text as j from ${identificador(schema)}.${identificador('v_'+tipo)})x`;}
// O pg_restore pode emitir GRANTs em ordem diferente. Somente a ordem das
// entradas de relacl é irrelevante. Preserve a relação, o concedente, cada
// privilégio, repetições e a distinção entre a ACL padrão (null) e a vazia.
export function resumirCatalogo(catalogo,key,esperado){
 const legado=hmacObjeto(catalogo,key);
 // Pacotes anteriores usavam a ordem física e continuam verificáveis quando
 // a restauração reproduz exatamente seu catálogo original.
 if(legado===esperado)return legado;
 const ordenado=catalogo.map(linha=>({...linha,v:{...linha.v,
  relations:linha.v.relations.map(r=>({...r,relacl:r.relacl===null?null:[...r.relacl].sort()})),
 }}));
 return hmacObjeto(ordenado,key);
}
export async function coletarResumos({consultar,noEscopo,tabelas,key,catalogoEsperado}){
 const fisicos=[];for(const t of tabelas){const r=(await consultar(sqlFisico(t.schema,t.tabela,key)))[0];fisicos.push({id:idTabela(t.schema,t.tabela),n:r.n,h:r.h});}fisicos.sort((a,b)=>a.id.localeCompare(b.id));
 const schemas=[...new Set(tabelas.map(t=>t.schema).filter(s=>s.startsWith('tenant_')))].sort();const financeiros=[];
 for(const schema of schemas)for(const tipo of ['saldos','faturas']){const present=(await consultar(`select exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname=${literal(schema)} and c.relname=${literal('v_'+tipo)} and c.relkind='v') as ok`))[0].ok;const meta={id:sha(schema),tipo,presente:present};if(present)Object.assign(meta,(await noEscopo(schema,sqlFinanceiro(schema,tipo,key)))[0]);financeiros.push(meta);}
 return {fisicos,financeiros,catalogoHmac:resumirCatalogo(await consultar(SQL_CATALOGO),key,catalogoEsperado),papeisHmac:hmacObjeto(await consultar(SQL_PAPEIS),key)};
}
export const SQL_INVENTARIO=`select n.nspname as schema,c.relname as tabela,c.relrowsecurity as rls,c.relforcerowsecurity as force,c.relkind from pg_class c join pg_namespace n on n.oid=c.relnamespace where (n.nspname='registro' or left(n.nspname,7)='tenant_') and c.relkind in('r','p') order by n.nspname collate "C",c.relname collate "C"`;
export const SQL_DATABASE=`select pg_get_userbyid(d.datdba) as owner,(select coalesce(jsonb_agg(jsonb_build_object('role',case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,'privilege',a.privilege_type,'grantable',a.is_grantable) order by case when a.grantee=0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end,a.privilege_type),'[]'::jsonb) from aclexplode(coalesce(d.datacl,acldefault('d',d.datdba))) a) as acl from pg_database d where datname=current_database()`;
export const SQL_PAPEIS=`select jsonb_build_object('roles',(select jsonb_agg(r order by r.rolname collate "C") from(select rolname,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolcanlogin,rolreplication,rolbypassrls,rolconnlimit,rolvaliduntil from pg_roles)r),'membros',(select jsonb_agg(r order by r.papel collate "C",r.membro collate "C",r.grantor collate "C") from(select p.rolname as papel,u.rolname as membro,g.rolname as grantor,m.admin_option,m.inherit_option,m.set_option from pg_auth_members m join pg_roles p on p.oid=m.roleid join pg_roles u on u.oid=m.member join pg_roles g on g.oid=m.grantor)r)) as v`;
export const SQL_CATALOGO=`select jsonb_build_object('relations',(select jsonb_agg(r order by r.schema collate "C",r.nome collate "C") from(select n.nspname as schema,c.relname as nome,c.relkind,c.relrowsecurity,c.relforcerowsecurity,c.reloptions,c.relacl,pg_get_userbyid(c.relowner) as owner,case when c.relkind='v' then pg_get_viewdef(c.oid,true) else null end as viewdef from pg_class c join pg_namespace n on n.oid=c.relnamespace where (n.nspname='registro' or left(n.nspname,7)='tenant_') and c.relkind in('r','p','v','S'))r), 'policies',(select jsonb_agg(r order by r.schemaname collate "C",r.tablename collate "C",r.policyname collate "C") from(select * from pg_policies where schemaname='registro' or left(schemaname,7)='tenant_')r),'constraints',(select jsonb_agg(r order by r.schema collate "C",r.nome collate "C",r.def collate "C") from(select n.nspname as schema,c.conname as nome,c.contype,c.convalidated,pg_get_constraintdef(c.oid,true) as def from pg_constraint c join pg_namespace n on n.oid=c.connamespace where n.nspname='registro' or left(n.nspname,7)='tenant_')r)) as v`;
