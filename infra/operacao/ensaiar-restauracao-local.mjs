// Ensaio nativo descartável: só aceita o laboratório sintético desta execução.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {abrir} from '../../src/core/banco.mjs';
import {fechar} from '../../src/core/conexao.mjs';
process.loadEnvFile('.env');
const u=new URL(process.env.DATABASE_URL);
if(u.hostname!=='127.0.0.1'||u.port!=='55437'||u.pathname!=='/yf_lancamento_sintetico')throw Error('alvo local sintético obrigatório');
const fonte='yf-lancamento-20261207';
const destino='yf-restauracao-20261207-'+Date.now();
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['pipe','pipe','pipe'],windowsHide:true});
const original=JSON.parse(docker('inspect',fonte))[0];
assert.equal(original.Config.Labels['yf.execucao'],'lancamento-20261207');
const dir=path.resolve('.vercel/resguardo-nativo-'+Date.now());fs.mkdirSync(dir,{recursive:true});
const arquivo=path.join(dir,'laboratorio.dump');const globais=path.join(dir,'papeis.sql');
const inicio=Date.now();
const snapshot={};
for(const tenant of ['teste-qa-alfa','teste-qa-beta']){
 const b=abrir('tenant_'+tenant);
 snapshot[tenant]={saldos:await b.todos('select conta_id,saldo_centavos from v_saldos order by conta_id'),faturas:await b.todos('select fatura_id,conta_id,total_centavos,total_pago_centavos from v_faturas order by fatura_id')};
}
await fechar();
docker('exec',fonte,'pg_dump','-U','postgres','-d','yf_lancamento_sintetico','-Fc','-f','/tmp/yf-laboratorio.dump');
docker('exec',fonte,'pg_dumpall','-U','postgres','--globals-only','--no-role-passwords','-f','/tmp/yf-papeis.sql');
docker('cp',fonte+':/tmp/yf-laboratorio.dump',arquivo);docker('cp',fonte+':/tmp/yf-papeis.sql',globais);
// O postgres inicial da imagem já existe. Demais papéis/propriedades vêm do dump.
fs.writeFileSync(globais,fs.readFileSync(globais,'utf8').split('\n').filter(l=>!/^CREATE ROLE postgres;|^ALTER ROLE postgres /.test(l)).join('\n'));
let criado=false;
try {
 docker('run','-d','--pull','never','--network','none','--name',destino,'--label','yf.execucao=lancamento-20261207-restauracao','--env-file','.vercel/postgres-container.env','postgres:17.6');criado=true;
 // O servidor temporário de initdb aceita só socket Unix. TCP confirma a
 // instância final, evitando restaurar durante o reinício do entrypoint.
 let pronto=false;for(let i=0;i<60;i++){const r=spawnSync('docker',['exec',destino,'pg_isready','-h','127.0.0.1','-U','postgres'],{windowsHide:true});if(r.status===0){pronto=true;break;}await new Promise(resolve=>setTimeout(resolve,250));}assert.ok(pronto,'Postgres de restauração iniciou');
 docker('cp',globais,destino+':/tmp/papeis.sql');docker('cp',arquivo,destino+':/tmp/laboratorio.dump');
 docker('exec',destino,'psql','-X','-q','-v','ON_ERROR_STOP=1','-U','postgres','-d','yf_lancamento_sintetico','-f','/tmp/papeis.sql');
 docker('exec',destino,'pg_restore','--exit-on-error','-U','postgres','-d','yf_lancamento_sintetico','/tmp/laboratorio.dump');
 const literal=s=>"'"+String(s).replaceAll("'","''")+"'";
 for(const tenant of Object.keys(snapshot)){
  const schema='tenant_'+tenant;
  const sql=`begin; set local role yf_runtime; do $$begin
   perform set_config('yf.escopo',${literal(schema)},true);
   perform set_config('yf.chaves_dados',${literal(process.env.YF_CHAVES_DADOS)},true);
   perform set_config('yf.versao_chave_dados',${literal(process.env.YF_VERSAO_CHAVE_DADOS)},true);
   perform set_config('yf.chave_indices',${literal(process.env.YF_CHAVE_INDICES)},true);
  end$$;
  select json_build_object('saldos',(select coalesce(json_agg(t),'[]'::json) from(select conta_id,saldo_centavos from "${schema}".v_saldos order by conta_id)t),
   'faturas',(select coalesce(json_agg(t),'[]'::json) from(select fatura_id,conta_id,total_centavos,total_pago_centavos from "${schema}".v_faturas order by fatura_id)t));rollback;`;
  const r=spawnSync('docker',['exec','-i',destino,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','yf_lancamento_sintetico'],{input:sql,encoding:'utf8',windowsHide:true});
  if(r.status!==0)throw Error('consulta cifrada no destino falhou; nenhum segredo impresso');
  const recuperado=JSON.parse(r.stdout.trim());assert.deepEqual(recuperado,snapshot[tenant]);
 }
 const papeis=JSON.parse(docker('exec',destino,'psql','-X','-qAt','-U','postgres','-d','yf_lancamento_sintetico','-c',"select json_agg(t) from (select rolname,rolsuper,rolbypassrls from pg_roles where rolname in ('yf_runtime','yf_provisionador') order by rolname)t"));
 assert.equal(papeis.length,2);assert.ok(papeis.every(p=>!p.rolsuper&&!p.rolbypassrls));
 const r={ok:true,verificado_em:new Date().toISOString(),dados:'somente sintéticos',destino:'container novo sem rede e sem portas publicadas',duracao_ms:Date.now()-inicio,sha256_dump:createHash('sha256').update(fs.readFileSync(arquivo)).digest('hex'),bytes_dump:fs.statSync(arquivo).size,tenants:Object.fromEntries(Object.entries(snapshot).map(([t,s])=>[t,{saldos:s.saldos.length,faturas:s.faturas.length}])),papeis,credenciais:'senhas dos papéis não exportadas; contexto de cifra sintético passado somente por stdin'};
 fs.writeFileSync('docs/evidencias/lancamento-2026-12-07/restauracao-nativa.json',JSON.stringify(r,null,2));console.log(JSON.stringify(r));
}finally{
 if(criado){const alvo=JSON.parse(docker('inspect',destino))[0];assert.equal(alvo.Name,'/'+destino);assert.equal(alvo.Config.Labels['yf.execucao'],'lancamento-20261207-restauracao');docker('rm','-f','-v',destino);}
}
