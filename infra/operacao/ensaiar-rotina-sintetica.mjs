import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {configuracaoDeChaves} from '../../src/core/chaves-dados.mjs';
import {conferirAlvo} from '../../infra/operacao/rotina-backup.mjs';
async function main(){
process.loadEnvFile('.env');
conferirAlvo(process.env.DATABASE_URL,{host:'127.0.0.1',porta:55437,banco:'yf_lancamento_sintetico'});
const inicio=Date.now(),qa=path.resolve(process.argv[2]??'.vercel/rotina-backup-qa');
assert.ok(qa.startsWith(path.resolve('.vercel')+path.sep),'ensaio exige diretório ignorado desta execução');
const config=JSON.parse(fs.readFileSync(path.join(qa,'config.json'),'utf8'));
const estado=JSON.parse(fs.readFileSync(path.join(config.diretorio,'estado-assinado.json'),'utf8'));
assert.equal(estado.conteudo.estado,'ok');
const stage=fs.mkdtempSync(path.join(qa,'linux-'));
for(const nome of ['infra/operacao/rotina-backup.mjs','src/core/chaves-dados.mjs']){
 const destino=path.join(stage,'app',nome);fs.mkdirSync(path.dirname(destino),{recursive:true});fs.copyFileSync(nome,destino);
}
fs.cpSync(path.join(config.diretorio,estado.conteudo.execucao),path.join(stage,'copias',estado.conteudo.execucao),{recursive:true});
fs.copyFileSync(path.join(config.diretorio,'estado-assinado.json'),path.join(stage,'copias','estado-assinado.json'));
fs.writeFileSync(path.join(stage,'config.json'),JSON.stringify({...config,diretorio:'/prova/copias',maxIdadeHoras:24}));
const codigo=`import fs from 'node:fs';import {abrirArquivoNativo,verificarRotina} from './app/infra/operacao/rotina-backup.mjs';
let entrada='';for await(const p of process.stdin)entrada+=p;const e=JSON.parse(entrada);
const config=JSON.parse(fs.readFileSync('config.json','utf8'));const s=JSON.parse(fs.readFileSync('copias/estado-assinado.json','utf8')).conteudo;
if(e.acao==='monitorar'){const r=verificarRotina({config});if(!r.ok)throw Error('recibo');console.log(JSON.stringify(r));}
else{const b=abrirArquivoNativo({arquivo:'copias/'+s.execucao+'/'+e.tipo+'.yfnativo',tipo:e.tipo,alvo:config.alvo,chaves:e.chaves});process.stdout.write(b);}`;
const imagem='node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb';
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['pipe','pipe','pipe'],windowsHide:true});
const linux=e=>execFileSync('docker',['run','--rm','--pull','never','--network','none','--label','yf.execucao=lancamento-20261207-backup-portatil',
 '--mount',`type=bind,source=${stage},target=/prova,readonly`,'-w','/prova','-i',imagem,'node','--input-type=module','-e',codigo],
 {input:JSON.stringify(e),maxBuffer:128*1024*1024,stdio:['pipe','pipe','pipe'],windowsHide:true});
const monitor=JSON.parse(linux({acao:'monitorar'}).toString());assert.equal(monitor.ok,true);
const banco=linux({tipo:'banco',chaves:configuracaoDeChaves({obrigatoria:true})});
const papeis=linux({tipo:'papeis',chaves:configuracaoDeChaves({obrigatoria:true})});
assert.equal(banco.subarray(0,5).toString(),'PGDMP');assert.ok(!/\bPASSWORD\b/i.test(papeis.toString()));
const destino='yf-rotina-restauracao-'+Date.now(),label='lancamento-20261207-backup-recorrente';
let criado=false;
const literal=s=>"'"+String(s).replaceAll("'","''")+"'";
const sql=tenant=>{const schema='tenant_'+tenant;return `begin;set local role yf_runtime;do $$begin
perform set_config('yf.escopo',${literal(schema)},true);perform set_config('yf.chaves_dados',${literal(process.env.YF_CHAVES_DADOS)},true);
perform set_config('yf.versao_chave_dados',${literal(process.env.YF_VERSAO_CHAVE_DADOS)},true);perform set_config('yf.chave_indices',${literal(process.env.YF_CHAVE_INDICES)},true);end$$;
select json_build_object('saldos',(select coalesce(json_agg(t),'[]'::json) from(select conta_id,saldo_centavos from "${schema}".v_saldos order by conta_id)t),
'faturas',(select coalesce(json_agg(t),'[]'::json) from(select fatura_id,conta_id,total_centavos,total_pago_centavos from "${schema}".v_faturas order by fatura_id)t));rollback;`;};
const consultar=(container,query)=>{const r=spawnSync('docker',['exec','-i',container,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','yf_lancamento_sintetico'],{input:query,encoding:'utf8',windowsHide:true});if(r.status!==0)throw Error('consulta isolada recusada');return JSON.parse(r.stdout.trim());};
try{
 docker('run','-d','--pull','never','--network','none','--name',destino,'--label','yf.execucao='+label,'--env-file','.vercel/postgres-container.env','postgres:17.6');criado=true;
 let pronto=false;for(let i=0;i<60;i++){const r=spawnSync('docker',['exec',destino,'pg_isready','-h','127.0.0.1','-U','postgres'],{windowsHide:true});if(r.status===0){pronto=true;break;}await new Promise(r=>setTimeout(r,250));}assert.ok(pronto);
 const globais=papeis.toString().split('\n').filter(l=>!/^CREATE ROLE postgres;|^ALTER ROLE postgres /.test(l)).join('\n');
 execFileSync('docker',['exec','-i',destino,'psql','-X','-q','-v','ON_ERROR_STOP=1','-U','postgres','-d','yf_lancamento_sintetico'],{input:globais,stdio:['pipe','pipe','pipe'],windowsHide:true});
 execFileSync('docker',['exec','-i',destino,'pg_restore','--single-transaction','--exit-on-error','-U','postgres','-d','yf_lancamento_sintetico'],{input:banco,stdio:['pipe','pipe','pipe'],windowsHide:true});
 const tenants={};for(const tenant of ['teste-qa-alfa','teste-qa-beta']){const origem=consultar('yf-lancamento-20261207',sql(tenant)),restaurado=consultar(destino,sql(tenant));assert.deepEqual(restaurado,origem);
 tenants[tenant]={saldos:origem.saldos.length,faturas:origem.faturas.length,sha256Valores:createHash('sha256').update(JSON.stringify(origem)).digest('hex')};}
 const papeisRestaurados=consultar(destino,"select json_agg(r) from(select rolname,rolsuper,rolbypassrls from pg_roles where rolname in('yf_runtime','yf_provisionador') order by rolname)r");
 assert.ok(papeisRestaurados.length===2&&papeisRestaurados.every(p=>!p.rolsuper&&!p.rolbypassrls));
 const extensoes=consultar(destino,"select json_agg(e) from(select extname nome,extversion versao from pg_extension where extname in('pgcrypto','unaccent') order by extname)e");
 assert.deepEqual(extensoes.map(e=>e.nome),['pgcrypto','unaccent']);
 const fts=consultar(destino,"select json_build_object('semAcento',util.sem_acento('ação'),'busca',to_tsvector('simple',util.sem_acento('Pão francês')) @@ plainto_tsquery('simple',util.sem_acento('pao')))");
 assert.deepEqual(fts,{semAcento:'acao',busca:true});
 const prova={ok:true,instante:new Date().toISOString(),duracaoMs:Date.now()-inicio,origem:'somente laboratório sintético 127.0.0.1:55437/yf_lancamento_sintetico',execucao:estado.conteudo.execucao,
 portabilidade:{node:imagem,sistema:'Linux',rede:'none',semDPAPI:true,semEnvWindows:true,monitorSemChavesDeDados:true},nativo:{bytes:banco.length,sha256:createHash('sha256').update(banco).digest('hex'),papeisSemSenhas:true},
 restauracao:{servidor:'PostgreSQL17.6 novo, sem rede ou portas',ddl:true,papeis:papeisRestaurados,tenants,extensoes,fts},residuos:{containerDestinoRemovidoAoFinal:true,copiasCifradasPreservadas:true}};
 fs.writeFileSync(path.join(qa,'restauracao-linux-'+Date.now()+'.json'),JSON.stringify(prova,null,2),{flag:'wx'});console.log(JSON.stringify(prova));
}finally{banco.fill(0);papeis.fill(0);if(criado){const i=JSON.parse(docker('inspect',destino))[0];assert.equal(i.Name,'/'+destino);assert.equal(i.Config.Labels['yf.execucao'],label);docker('rm','-f','-v',destino);}}

}
main().catch(()=>{console.error('Ensaio recusado; somente o laboratório sintético e diretório ignorado são aceitos. Nenhum segredo foi exibido.');process.exitCode=1;});
