import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const REPOSITORIO = 'yurimags/yFinnance-operacao';
const BASE = '/repos/' + REPOSITORIO;
const falha = motivo => ({ok:false,motivo});
/** Metadados somente. A integridade do conteúdo é conferida depois de baixar o artifact privado. */
export async function verificarExecucaoActions({repositorio,consultar,agora=new Date()}) {
  if(repositorio?.full_name!==REPOSITORIO || repositorio.private!==true || !repositorio.default_branch) return falha('repositorio');
  try {
    const dados=await consultar(BASE+'/actions/workflows/backup-privado.yml/runs?event=schedule&per_page=10');
    const runs=(dados?.workflow_runs??[]).filter(r=>r.event==='schedule'&&r.head_branch===repositorio.default_branch
      &&r.path==='.github/workflows/backup-privado.yml').sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
    if(!runs.length)return falha('ausente');
    const r=runs[0],idade=+agora-Date.parse(r.created_at);
    if(!Number.isFinite(idade)||idade< -60000||idade>24*3600000)return falha('atrasado');
    if(r.status!=='completed'||r.conclusion!=='success'||!Number.isSafeInteger(r.id)||! /^[a-f0-9]{40}$/.test(r.head_sha??''))return falha('falha');
    const artifacts=await consultar(BASE+'/actions/runs/'+r.id+'/artifacts');
    const encontrados=(artifacts?.artifacts??[]).filter(a=>a.name==='yf-backup-'+r.id);
    if(encontrados.length!==1)return falha('artifact');
    const a=encontrados[0];
    if(a.expired!==false||!Number.isSafeInteger(a.id)||!Number.isSafeInteger(a.size_in_bytes)||a.size_in_bytes<=0||a.size_in_bytes>42*1024*1024
      || ! /^sha256:[a-f0-9]{64}$/.test(a.digest??'')||!Number.isFinite(Date.parse(a.expires_at))
      ||Date.parse(a.expires_at)<=+agora||a.workflow_run?.id!==r.id)return falha('artifact');
    return {ok:true,motivo:'ok',run_id:r.id,artifact_name:a.name,digest:a.digest};
  }catch{return falha('consulta');}
}
async function cli(){
  if(process.env.GITHUB_REPOSITORY!==REPOSITORIO||!process.env.GITHUB_TOKEN)throw Error('alvo');
  const consultar=async p=>{
    if(!p.startsWith(BASE))throw Error('alvo');
    const r=await fetch('https://api.github.com'+p,{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(20000),
      headers:{Authorization:'Bearer '+process.env.GITHUB_TOKEN,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'}});
    if(!r.ok)throw Error('consulta');
    const reader=r.body.getReader(),partes=[];let tamanho=0;
    try{for(;;){const {done,value}=await reader.read();if(done)break;tamanho+=value.length;if(tamanho>1024*1024)throw Error('limite');partes.push(Buffer.from(value));}}
    finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
    return JSON.parse(Buffer.concat(partes).toString('utf8'));
  };
  const r=await verificarExecucaoActions({repositorio:await consultar(BASE),consultar});
  console.log(JSON.stringify(r));
  if(r.ok&&process.env.GITHUB_OUTPUT)fs.appendFileSync(process.env.GITHUB_OUTPUT,`run_id=${r.run_id}\nartifact_name=${r.artifact_name}\n`);
  process.exitCode=r.ok?0:1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)cli().catch(()=>{
  console.error('Sentinela recusada: confira repositório privado, permissão de leitura e execução agendada.');process.exitCode=1;
});
