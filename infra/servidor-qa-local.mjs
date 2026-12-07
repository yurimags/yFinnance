// Laboratório descartável. Nunca aceita URL remota ou outro banco.
// Executar da raiz: node --env-file=.env infra/servidor-qa-local.mjs
// Certificado e chave sintéticos ficam em .vercel/ (não versionados).
import { schemaExiste, dropSchema } from '../src/core/esquemas.mjs';
import { excluirAssinante } from '../src/core/exclusao.mjs';
import { criarBackup } from '../src/core/backup.mjs';
import fs from 'node:fs';
import https from 'node:https';
import { prepararTenant, criarContexto } from '../src/app.mjs';
import { criarManipulador } from '../src/http/rotas.mjs';
import { criarResolvedor } from '../src/http/tenants.mjs';
import { abrir } from '../src/core/banco.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import * as admin from '../src/dominio/admin.mjs';
import * as auth from '../src/dominio/auth.mjs';
const u=new URL(process.env.DATABASE_URL);
if(u.hostname!=='127.0.0.1'||u.port!=='55437'||u.pathname!=='/yf_lancamento_sintetico')throw Error('alvo recusado');
const registro=abrir('registro');
const senha='Sintetica-QA-2026!teste';
for(const [tenant,email,nome] of [['teste-qa-alfa','alfa@qa.invalid','Alfa Sintético'],['teste-qa-beta','beta@qa.invalid','Beta Sintético']]){
 if(process.argv.includes('--recriar-sinteticos')){
  if(await assinantes.porTenant(registro,tenant))await excluirAssinante(tenant,{forcar:true,registro});
  else if(await schemaExiste(tenant))await dropSchema(tenant);
 }
 if(!await assinantes.porTenant(registro,tenant))await assinantes.criar(registro,{tenant,email,estado:'ativa'});
 const {db}=await prepararTenant(tenant,{criarSeFaltar:!(await schemaExiste(tenant)),silencioso:true,aplicarMigrations:true,antesDeAplicar:()=>criarBackup(abrir('tenant_'+tenant),'.vercel/qa-backups')});
 if(!await auth.quantosUsuarios(db))await auth.registrar_(db,{email,senha,nome});
}
if(!await admin.porEmail(registro,'operador@qa.invalid'))await admin.criar(registro,{email:'operador@qa.invalid',nome:'Operador Sintético',senhaHash:admin.formatarHash(senha)});
const origem='https://localhost:3187';
const resolvedor=criarResolvedor({origemCadastro:origem,registro,preparar:({tenant})=>prepararTenant(tenant,{silencioso:true})});
const ctx=criarContexto({db:registro,schema:'registro'}, {porta:3187,hosts:['localhost:3187'],registro,resolvedor,segredoProvisionamento:process.env.YF_SEGREDO_PROVISIONAMENTO});
const servidor=https.createServer({cert:fs.readFileSync('.vercel/postgres-local.crt'),key:fs.readFileSync('.vercel/postgres-local.key')},criarManipulador(ctx));
servidor.listen(3187,'127.0.0.1',()=>console.log(JSON.stringify({qa:origem,alfa:origem+'/?conta=teste-qa-alfa',beta:origem+'/?conta=teste-qa-beta',dados:'somente sintéticos',https:true})));
