// Executa os mesmos portões do npm test e preserva a saída integral em arquivo.
// Não aceita conexões remotas, mesmo que o .env antigo tenha sido copiado.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { opcoesTlsPg } from '../src/core/tls-pg.mjs';
const raiz=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
process.loadEnvFile(path.join(raiz,'.env'));
const alvosOpcionais = ['YF_DATABASE_URL_PROVISIONAMENTO', 'YF_DATABASE_URL_TESTE_EXECUCAO'];
for (const nome of ['DATABASE_URL', 'DATABASE_URL_SESSAO', ...alvosOpcionais]) {
  const valor = process.env[nome];
  if (!valor && alvosOpcionais.includes(nome)) continue;
  const url = URL.parse(valor ?? '');
  if (!url || !['postgres:', 'postgresql:'].includes(url.protocol)
      || url.hostname !== '127.0.0.1' || url.port !== '55437'
      || url.pathname !== '/yf_lancamento_sintetico'
      || ['host', 'hostaddr', 'port'].some((parametro) => url.searchParams.has(parametro))) {
    throw new Error('Alvo isolado obrigatório em ' + nome);
  }
}
const c=new pg.Client(opcoesTlsPg(process.env.DATABASE_URL));
await c.connect();
try {
  const {rows:[r]}=await c.query('select current_database() banco, version() versao');
  if(r.banco!=='yf_lancamento_sintetico')throw Error('Banco inesperado');
  console.log(JSON.stringify({alvo:'127.0.0.1:55437',...r,dados:'sintéticos'}));
} finally { await c.end(); }
const diretorio=path.join(raiz,'docs/evidencias/lancamento-2026-12-07');
fs.mkdirSync(diretorio,{recursive:true});
const destino=path.join(diretorio,`suite-${new Date().toISOString().replace(/[:.]/g,'-')}.tap`);
const saida=fs.createWriteStream(destino,{flags:'wx'});
const inicio=Date.now();
const args=['--disable-warning=ExperimentalWarning','--import=./tests/setup.mjs','--test','--test-concurrency=4','--test-reporter=tap'];
const filho=spawn(process.execPath,args,{cwd:raiz,env:process.env,stdio:['ignore','pipe','pipe']});
filho.stdout.pipe(saida,{end:false}); filho.stderr.pipe(saida,{end:false});
const codigo=await new Promise((resolve,reject)=>{filho.on('error',reject);filho.on('close',resolve);});
await new Promise(resolve=>saida.end(resolve));
const texto=fs.readFileSync(destino,'utf8');
const resumo=texto.split(/\r?\n/).filter(l=>/^# (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms)\b/.test(l)||/^not ok /.test(l));
console.log(JSON.stringify({arquivo:destino,comando:[process.execPath,...args],codigo,duracao_ms:Date.now()-inicio,resumo},null,2));
process.exitCode=codigo??1;
