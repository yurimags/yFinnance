import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';
const baselineCommit = '0cb2c3c48738c8069fa016fa169fb68056c42e84';
const account = '6809cb3b319a7962d7aa3e69';
const sites = {
  hml: {id:'317d02ed-6db1-4761-b2f9-77fcdccf676b',
    name:'yfinnance-hml-20261215', domain:'yfinnance-hml.ytech.app.br', app:'homologacao',
    meta:'available', exe:'downloads/yFinnance-HML-Setup-x64.exe'},
  prd: {id:'94dcc34f-997b-44d0-8eee-0d5e48be14f7',
    name:'yfinnance-prd-20261215', domain:'yfinnance.ytech.app.br', app:'producao',
    meta:'production', exe:'downloads/yFinnance-Setup-x64.exe'},
};
const [environment, commit, dir] = process.argv.slice(2);
const target = sites[environment];
const opposite = sites[environment === 'hml' ? 'prd' : 'hml'];
const check = (ok, reason) => { if (!ok) throw Error(reason); };
const read = async file => JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
const digest = (bytes, alg = 'sha256') => createHash(alg).update(bytes).digest('hex');
const revision = /^[0-9a-f]{40}$/;
const hash = /^[0-9a-f]{64}$/;
const id = /^[0-9a-f]{24}$/;
const origin = 'https://' + target?.domain;
const token = process.env.NETLIFY_AUTH_TOKEN;
async function api(endpoint, method = 'GET', body) {
  const binary = Buffer.isBuffer(body);
  for (let tries = 0;; tries++) {
    const response = await fetch('https://api.netlify.com/api/v1' + endpoint, {
      method, body:body ? (binary ? body : JSON.stringify(body)) : undefined,
      headers:{authorization:'Bearer ' + token, ...(body ? {'content-type':binary ? 'application/octet-stream' : 'application/json'} : {})},
      redirect:'error', signal:AbortSignal.timeout(binary ? 120000 : 22000),
    }).catch(() => null);
    if (response?.ok) return method === 'PUT' ? null : response.json();
    check(method === 'PUT' && tries < 2 && (!response || response.status === 429 || response.status >= 500),
      'Netlify ' + method + ' HTTP ' + (response?.status ?? 'indisponível'));
    await wait(800 * (tries + 1));
  }
}

async function active(site = target) {
  const info = await api('/sites/' + site.id);
  check(info.id === site.id && info.account_id === account && info.name === site.name &&
    info.custom_domain === site.domain && info.ssl_url === 'https://' + site.domain && info.plan === 'nf_team_dev' &&
    info.published_deploy?.context === 'production' && info.published_deploy?.state === 'ready',
  'Site, domínio ou plano divergiu');
  return info.published_deploy;
}

async function settings() {
  const [team, band, vars] = await Promise.all([api('/accounts/' + account), api('/accounts/' + account + '/bandwidth'),
    api('/accounts/' + account + '/env?site_id=' + target.id)]);
  const caps = team.capabilities ?? {};
  check(team.type_slug === 'free-is-free' && team.lifecycle_state === 'active' && team.auto_topup_enabled === false &&
      caps.credit_features?.included === false && caps.accumulate_overages?.included === false &&
      Array.isArray(team.usages_exceeded) && team.usages_exceeded.length === 0 &&
      band.included - band.used >= 1024 * 1024 * 1024 && caps.build_minutes?.included - caps.build_minutes?.used >= 10 &&
      caps.functions?.included - caps.functions?.used >= 1000, 'Plano gratuito ou margem divergiu');
  const has = (key, value) => vars.some(v => v.key === key && v.values.some(x => x.context === 'production' && x.value === value));
  const secret = key => vars.some(v => v.key === key && v.is_secret === true && v.values.some(x => x.context === 'production'));
  check(has('YF_AMBIENTE', target.app) && has('YF_URL_CADASTRO', origin) &&
    ['TELEGRAM_BOT_TOKEN','TELEGRAM_WEBHOOK_SECRET'].every(key=>vars.some(v=>v.key===key&&v.values.some(x=>x.context==='production'))) &&
    ['DATABASE_URL','YF_DATABASE_URL_PROVISIONAMENTO','STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','YF_GOOGLE_CLIENT_ID','YF_GOOGLE_CLIENT_SECRET'].every(secret) &&
    (environment === 'hml' || has('STRIPE_CADASTRO_LIVE', '1') && !vars.some(v => v.key.startsWith('STRIPE_SANDBOX_'))),
  'Configuração comercial ou segredo do alvo divergiu');
}

const installers={hml:'af9528d7da951902e9e0e64b4b03442d1c39346c71e3975b5e105797e6180caf',
  prd:'c9e268cbde3837b99c85be5682714c68d0e78e5942575cd123308ed83e9b57fb'};
const request = (point, init = {}) => fetch(origin + point, {cache:'no-store', redirect:'manual',
  signal:AbortSignal.timeout(22000), ...init});

async function smoke(receipt) {
  const health=await request('/api/saude');
  const offer=await request('/api/cadastro/oferta');
  const cross=await request('/'+opposite.exe,{method:'HEAD'});
  const [a,o] = await Promise.all([health.json(), offer.json()]);
  check(health.status === 200 && a.ok === true && offer.status === 200 && o.teste === (environment === 'hml') &&
    o.google_disponivel === true && o.google_cadastro_disponivel === true && o.planos?.length === 8 &&
    cross.status === 404, 'Saúde, catálogo, cadastro Google ou isolamento divergiu');

  const files=receipt.files??Object.fromEntries(Object.entries(receipt.public).map(([key,sha])=>[key.toLowerCase(),sha]));
  const assets=['index.html','app.js','mais.js','base.css','casca.css','desktop-windows.js',target.exe+'.sha256',target.exe+'.proveniencia.json'];
  await Promise.all(assets.map(async key=>{
    const response=await request(key==='index.html'?'/':'/'+key);
    const bytes=Buffer.from(await response.arrayBuffer());
    const html=key==='index.html'?bytes.toString().replace("href='/privacidade'",'href="/privacidade.html"'):null;
    const expected=files['/'+key.toLowerCase()];
    check(response.status===200 && (digest(bytes,'sha1')===expected||html!==null&&digest(html,'sha1')===expected),
      'Ativo servido divergente '+key);
    if(html) check(html.includes('name="yf-windows-installer" content="'+target.meta+'"') &&
      response.headers.get('content-security-policy')?.includes("default-src 'self'"),'HTML perdeu isolamento');
    if(key.endsWith('.proveniencia.json')){
      const data=JSON.parse(bytes);
      check(data.version==='0.1.3' && data.environment===environment && data.release===baselineCommit && data.sha256===installers[environment],
        'Proveniência do instalador divergiu');
    }
  }));
  return {health:200,sandbox:o.teste,offers:o.planos.length,signupGoogle:true,oppositeInstaller:404,
    assetsChecked:assets.length,installerSHA256:installers[environment]};
}


const key = process.env.YF_VERIFICACAO_ENTREGA;
async function database() {
  const denied = await request('/api/interno/entrega', {method:'POST'});
  check(denied.status===404 && (await denied.json()).ok===false,'Sonda sem isolamento');
  const r = await request('/api/interno/entrega', {method:'POST', headers:{'x-yf-entrega':key}});
  check(r.status===200 && (await r.json()).ok===true, 'Esquema, versão ou capacidade não confirmados');
}

async function run() {
  check(Object.hasOwn(sites,environment) && revision.test(commit) && token && hash.test(key), 'Destino ou configuração ausente');
  const stage = path.join(dir,environment);
  const receipt = await read(path.join(stage,'build.json'));
  const zip = await fs.readFile(path.join(dir,'yfinnance.zip'));
  const {functions:[fn]} = await read(path.join(dir,'manifest.json'));
  check(receipt.environment===environment && receipt.commit===commit && receipt.zipSHA256===digest(zip) &&
    receipt.zipBytes===zip.length && fn.name==='yfinnance' && fn.runtimeVersion==='nodejs22.x' &&
    fn.buildData.runtimeAPIVersion===2 && fn.invocationMode==='stream', 'Pacote divergente');
  const map=receipt.public;
  const assets=new Map();
  const previous=(await active()).id;
  await settings();
  const files=await api('/deploys/'+previous+'/files?per_page=1000');
  const old=Object.fromEntries(files.map(f=>[f.path.toLowerCase(),f.sha]));
  check(map['/index.html'] && map['/_headers'] && map['/'+target.exe] && Object.keys(map).length<1000,'Inventário incompleto');
  for(const [name,sha] of Object.entries(map)){
    check(/^\/[a-zA-Z0-9_./-]+$/.test(name) && !name.includes('/.') && !name.includes('..') && revision.test(sha),'Caminho inválido');
    if(name==='/_headers'||name.startsWith('/downloads/')){
      check(old[name.toLowerCase()]===sha && !name.includes(opposite.exe),'Proteção ou instalador divergente');
    } else {
      const bytes=await fs.readFile(path.join(stage,'public',name));
      check(digest(bytes,'sha1')===sha,'Arquivo divergente');
      assets.set(name,bytes);
    }
  }
  const title='yFinnance '+environment+' '+commit+' '+receipt.zipSHA256;
  if(environment==='prd'){
    const hml=await active(sites.hml);
    const accepted=await read('aceite-hml.json');
    check(accepted.commit===commit && accepted.zipSHA256===digest(zip) && accepted.deploy===hml.id &&
      accepted.verified.sandbox===true && accepted.verified.health===200 && accepted.verified.signupGoogle &&
      accepted.verified.oppositeInstaller===404 && accepted.verified.probe==='404/200', 'Aceite funcional ausente');
    check(process.env.SOURCE_BRANCH==='main' && hml.id===process.env.ACCEPTED_HML &&
      hml.title===title.replace(' prd ',' hml '),'Aceite HML divergente');
  }
  // Os dois deploys iniciais antecedem a sonda. Sua conferência é local e restrita a esses IDs.
  const initial={hml:'6b2e7e8fa2f0e89435c04484',prd:'6b2e814d17caeefdf17b44dc'};
  if(previous!==initial[environment]) await database();
  else check(process.env.BASELINE_VERIFIED===previous,'Verificação inicial necessária');
  check((await active()).id===previous,'Deploy concorrente');
  let job;
  try {
    job = await api('/sites/' + target.id + '/deploys','POST',{draft:false,async:false,title,files:map,
      functions:{yfinnance:receipt.zipSHA256}, functions_config:{yfinnance:{build_data:fn.buildData,routes:fn.routes,priority:fn.priority}}});
    check(job.site_id === target.id && id.test(job.id), 'Resposta Netlify fora do alvo');
    for(const sha of job.required??[]){
        const entry=[...assets].find(([key,bytes])=>map[key]===sha&&digest(bytes,'sha1')===sha);
        check(entry,'Arquivo inesperado');
        await api('/deploys/'+job.id+'/files'+entry[0],'PUT',entry[1]);
      }
    for (const sha of job.required_functions ?? []) {
      check(sha === receipt.zipSHA256, 'Função pedida fora do inventário');
      const query = new URLSearchParams({runtime:fn.runtimeVersion,invocation_mode:fn.invocationMode,size:String(zip.length)});
      await api('/deploys/' + job.id + '/functions/yfinnance?' + query,'PUT',zip);
    }
    for (let i=0;i<43;i++) {
      const state = await api('/sites/' + target.id + '/deploys/' + job.id);
      check(state.site_id === target.id && state.title === title && !['error','failed','rejected','canceled'].includes(state.state), 'Deploy rejeitado');
      if (state.state === 'ready' && (await active()).id === job.id) {
        const rows=await api('/deploys/'+job.id+'/files?per_page=1000');
        const expected=Object.fromEntries(Object.entries(map).map(([k,v])=>[k.toLowerCase(),v]));
        check(rows.length===Object.keys(map).length && rows.every(f=>expected[f.path.toLowerCase()]===f.sha),'Arquivos publicados divergentes');
        for(let attempt=0;;attempt++){
          try {
            const verified=await smoke(receipt);
            await database();
            check((await active()).id===job.id,'Publicação superada');
            verified.probe='404/200';
            const evidence=JSON.stringify({environment,commit,previous,deploy:job.id,zipSHA256:receipt.zipSHA256,verified});
            console.log(evidence);
            await fs.writeFile('aceite-'+environment+'.json',evidence,{flag:'wx'});
            await fs.appendFile(process.env.GITHUB_OUTPUT,'deploy='+job.id+'\n');
            await fs.appendFile(process.env.GITHUB_STEP_SUMMARY,
              '### '+environment.toUpperCase()+' validado\n\n'+commit+' · '+job.id+'\n\nSHA-256 '+receipt.zipSHA256+
              '\n\nSaúde, oferta, Google, isolamento, estáticos, esquema e capacidade conferidos. Anterior '+previous+'\n');
            return;
          } catch(e) { if(attempt>=3)throw e; await wait(3000); }
        }
      }
      await wait(2000);
    }
    throw Error('Tempo de publicação excedido');
  } catch(e) {
    if(job?.id && (await active()).id===job.id){
      await api('/sites/'+target.id+'/deploys/'+previous+'/restore','POST');
      check((await active()).id===previous,'Verifique a reversão');
      console.error('Restaurado',previous);
    }
    throw e;
  }
}
run().catch(e=>{
  console.error(e.constructor===Error && !e.code ? e.message : 'Falha de leitura ou comunicação');
  process.exitCode=1;
});
