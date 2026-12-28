import test from 'node:test';
import assert from 'node:assert/strict';
import { selarMaterial, abrirMaterial } from '../infra/operacao/recuperacao-portatil.mjs';
import { diretorioBackupsDoTenant } from '../src/core/diretorio-backup.mjs';
import { montarExportacao, rotacionar } from '../src/core/backup.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('CLI de backup recusa ausência das chaves antes de abrir conexão ou escrever cópia',()=>{
  const r=spawnSync(process.execPath,['src/ferramentas/backup-agora.mjs','teste-sem-chave'],{
    cwd:fileURLToPath(new URL('../',import.meta.url)),encoding:'utf8',timeout:10000,
    env:{...process.env,DATABASE_URL:'postgres://sintetico:sintetico@127.0.0.1:1/invalido',YF_CHAVES_DADOS:'',YF_VERSAO_CHAVE_DADOS:'',YF_CHAVE_INDICES:''},
  });
  assert.equal(r.status,1);
  assert.match(r.stdout+r.stderr,/YF_CHAVES_DADOS/);
  assert.doesNotMatch(r.stdout+r.stderr,/ECONNREFUSED|connect /);
});

test('recuperação portátil reabre sem DPAPI e recusa senha incorreta ou adulteração', () => {
  const senha = 'ensaio-sintetico-frase-com-32-caracteres';
  const material = { dados: 'segredo-sintetico', ca: 'certificado sintético' };
  const pacote = JSON.parse(JSON.stringify(selarMaterial(material, senha)));
  assert.ok(!JSON.stringify(pacote).includes(material.dados));
  assert.deepEqual(abrirMaterial(pacote, senha), material);
  assert.throws(() => abrirMaterial(pacote, 'outra-frase-sintetica-com-32-caracteres'));
  for (const campo of ['sal', 'nonce', 'tag', 'dados', 'formato', 'kdf']) {
    const alterado = { ...pacote, [campo]: (pacote[campo][0] === 'a' ? 'b' : 'a') + pacote[campo].slice(1) };
    assert.throws(() => abrirMaterial(alterado, senha), campo);
  }
});

test('rotação de um assinante preserva o único resguardo do outro e o legado', () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'yf-rotacao-isolada-'));
  // Diretório sintético novo e exclusivo; nenhuma operação alcança produção.
  try {
    const a = diretorioBackupsDoTenant(raiz, 'teste-a');
    const b = diretorioBackupsDoTenant(raiz, 'teste-b');
    fs.mkdirSync(a); fs.mkdirSync(b);
    const unicoA = path.join(a, 'financas-20260101-120000.sql');
    const legado = path.join(raiz, 'financas-20260101-120000.sql');
    fs.writeFileSync(unicoA, 'sintetico-a'); fs.writeFileSync(legado, 'legado-sintetico');
    for (const dia of ['01', '02', '03']) fs.writeFileSync(path.join(b, `financas-202601${dia}-120000.sql`), 'sintetico-b');
    const resultado = rotacionar(b, { manterRecentes: 1, manterMensais: 0 });
    assert.equal(resultado.removidos.length, 2);
    assert.equal(fs.readFileSync(unicoA, 'utf8'), 'sintetico-a');
    assert.equal(fs.readFileSync(legado, 'utf8'), 'legado-sintetico');
    for (const invalido of ['../outro', 'TESTE', '', 'a'.repeat(57)]) {
      assert.throws(() => diretorioBackupsDoTenant(raiz, invalido));
    }
  } finally {
    fs.rmSync(raiz, { recursive: true, force: true });
  }
});

test('portabilidade entrega financeiro e identidade sem sessão nem verificadores de senha', async () => {
  // A fronteira é o catálogo/driver: credenciais sintéticas nunca chegam a banco.
  const linhas = {
    usuarios: [{ usuario_id: 1, nome: 'Pessoa sintética', senha_hash: 'hash', senha_sal: 'sal', senha_params: 'scrypt', falhas_seguidas: 2, bloqueado_ate: null }],
    sessoes: [{ token_hash: 'credencial-sintetica' }], _saude: [{}], _migrations: [{}],
    telegram_updates: [{}], meta_entregas: [{}],
    transacoes: [{ id: 1, valor_centavos: 1234, descricao: 'Compra sintética' }],
  };
  const db = { schema: 'tenant_teste', async todos(sql) {
    if (sql.includes('information_schema')) return Object.keys(linhas).map((table_name) => ({ table_name }));
    return linhas[/from "([^"]+)"/.exec(sql)[1]];
  } };
  const exportado = await montarExportacao(db);
  assert.deepEqual(Object.keys(exportado.dados).sort(), ['transacoes', 'usuarios']);
  assert.deepEqual(exportado.dados.usuarios, [{ usuario_id: 1, nome: 'Pessoa sintética' }]);
  assert.deepEqual(exportado.dados.transacoes, linhas.transacoes);
  assert.deepEqual(exportado.tabelas, { usuarios: 1, transacoes: 1 });
});


const chavesOperacao = { chaves: { '1': 'a'.repeat(64) }, atual: '1', indice: 'b'.repeat(64) };
const alvoOperacao = { host: '127.0.0.1', porta: 55437, banco: 'yf_lancamento_sintetico' };
const urlOperacao = 'postgres://operador:senha-sintetica@127.0.0.1:55437/yf_lancamento_sintetico';
const nativoSintetico = Buffer.concat([Buffer.from('PGDMP'), Buffer.from([0, 255, 10, 13]), Buffer.from('registro e financeiro inteiramente sintéticos')]);
const papeisSinteticos = Buffer.from('CREATE ROLE yf_runtime;\nALTER ROLE yf_runtime NOLOGIN NOSUPERUSER NOBYPASSRLS;\n');
const modRotina = () => import('../infra/operacao/rotina-backup.mjs');
async function comRotina(fazer) {
  const m = await modRotina();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yf-rotina-sintetica-'));
  const config = { formato: 'yf-rotina-backup-1', alvo: alvoOperacao, diretorio: dir, maxIdadeHoras: 24,
    verificadores: m.publicasDeMonitoramento(chavesOperacao) };
  try { await fazer({ m, dir, config }); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const obterSintetico = async tipo => tipo === 'banco' ? nativoSintetico : papeisSinteticos;

test('rotina recusa alvo diferente antes do cliente nativo e nunca usa URL implícita', async () => comRotina(async ({ m, config }) => {
  let chamadas = 0;
  for (const url of [undefined, urlOperacao.replace(':senha-sintetica', ''), urlOperacao.replace('55437', '5432'), urlOperacao.replace('127.0.0.1', 'remoto.invalid'),
    urlOperacao.replace('yf_lancamento_sintetico', 'outro'), urlOperacao + '?host=remoto.invalid']) {
    await assert.rejects(() => m.executarRotina({ config, url, chaves: chavesOperacao,
      obter: async () => { chamadas++; return nativoSintetico; } }));
  }
  assert.equal(chamadas, 0);
  assert.equal(fs.existsSync(path.join(config.diretorio, 'estado-assinado.json')), false);
}));

test('duas cópias cifradas nativas são autenticadas e monitoradas só com chave pública', async () => comRotina(async ({ m, dir, config }) => {
  const agora = new Date('2026-12-07T18:00:00Z');
  for (const minuto of [0, 1]) {
    const instante = new Date(agora.getTime() + minuto * 60000);
    const r = await m.executarRotina({ config, url: urlOperacao, chaves: chavesOperacao, obter: obterSintetico, agora: instante });
    assert.equal(r.ok, true);
    const s = m.verificarRotina({ config, agora: instante });
    assert.equal(s.ok, true); assert.equal(s.motivo, 'ok');
  }
  const pastas = fs.readdirSync(dir).filter(n => n !== 'estado-assinado.json');
  assert.equal(pastas.length, 2);
  for (const pasta of pastas) for (const tipo of ['banco', 'papeis']) {
    const arquivo = path.join(dir, pasta, tipo + '.yfnativo');
    const cifrado = fs.readFileSync(arquivo, 'utf8');
    assert.ok(!cifrado.includes('financeiro inteiramente') && !cifrado.includes('CREATE ROLE'));
    const aberto = m.abrirArquivoNativo({ arquivo, tipo, alvo: alvoOperacao, chaves: chavesOperacao });
    assert.deepEqual(aberto, tipo === 'banco' ? nativoSintetico : papeisSinteticos);
    assert.throws(() => m.abrirArquivoNativo({ arquivo, tipo, alvo: { ...alvoOperacao, banco: 'outro' }, chaves: chavesOperacao }));
  }
  const estado = fs.readFileSync(path.join(dir, 'estado-assinado.json'), 'utf8');
  assert.doesNotMatch(estado, /senha-sintetica|financeiro inteiramente|CREATE ROLE|postgres:\/\//);
}));

test('falha parcial não declara cópia íntegra nem publica erro nativo e sentinela detecta', async () => comRotina(async ({ m, dir, config }) => {
  await m.executarRotina({ config, url: urlOperacao, chaves: chavesOperacao, obter: obterSintetico });
  const resultado = await m.executarRotina({ config, url: urlOperacao, chaves: chavesOperacao,
    obter: async tipo => { if (tipo === 'papeis') throw Error('postgres://usuario:segredo@host/PII'); return nativoSintetico; } });
  assert.equal(resultado.ok, false);
  assert.equal(m.verificarRotina({ config }).motivo, 'falha');
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'estado-assinado.json'), 'utf8'), /segredo|PII|postgres:\/\//);
  assert.equal(fs.readdirSync(dir).filter(n => n.includes('lock')).length, 0);
}));

test('sentinela separa ausência, atraso, relógio, corrupção e chave verificadora errada', async () => comRotina(async ({ m, dir, config }) => {
  const agora = new Date('2026-12-07T18:00:00Z');
  assert.equal(m.verificarRotina({ config, agora }).motivo, 'ausente');
  await m.executarRotina({ config, url: urlOperacao, chaves: chavesOperacao, obter: obterSintetico, agora });
  assert.equal(m.verificarRotina({ config, agora: new Date(+agora + 24 * 3600000) }).ok, true);
  assert.equal(m.verificarRotina({ config, agora: new Date(+agora + 24 * 3600000 + 1) }).motivo, 'atrasado');
  assert.equal(m.verificarRotina({ config, agora: new Date(+agora - 60001) }).motivo, 'relogio');
  const verificadorErrado = m.publicasDeMonitoramento({ ...chavesOperacao, chaves: { '1': 'c'.repeat(64) } });
  assert.equal(m.verificarRotina({ config: { ...config, verificadores: verificadorErrado }, agora }).motivo, 'invalido');
  const caminho = path.join(dir, 'estado-assinado.json');
  const estado = JSON.parse(fs.readFileSync(caminho, 'utf8'));
  estado.conteudo.instante = '2026-12-08T18:00:00Z'; fs.writeFileSync(caminho, JSON.stringify(estado));
  assert.equal(m.verificarRotina({ config, agora }).motivo, 'invalido');
}));

test('monitor verifica arquivos e assinatura; corrupção é recusada antes de retornar bytes restauráveis', async () => comRotina(async ({ m, dir, config }) => {
  await m.executarRotina({ config, url: urlOperacao, chaves: chavesOperacao, obter: obterSintetico });
  const estado = JSON.parse(fs.readFileSync(path.join(dir, 'estado-assinado.json'), 'utf8')).conteudo;
  const arquivo = path.join(dir, estado.execucao, 'banco.yfnativo');
  const original = fs.readFileSync(arquivo, 'utf8');
  const envelope = JSON.parse(original); envelope.dados = (envelope.dados[0] === 'a' ? 'b' : 'a') + envelope.dados.slice(1);
  fs.writeFileSync(arquivo, JSON.stringify(envelope));
  assert.equal(m.verificarRotina({ config }).motivo, 'integridade');
  assert.throws(() => m.abrirArquivoNativo({ arquivo, tipo: 'banco', alvo: alvoOperacao, chaves: chavesOperacao }));
  fs.writeFileSync(arquivo, original); fs.rmSync(arquivo);
  assert.equal(m.verificarRotina({ config }).motivo, 'integridade');
}));

test('lock concorrente não inicia outro dump nem sobrescreve o estado; papéis com senha são recusados', async () => comRotina(async ({ m, dir, config }) => {
  fs.writeFileSync(path.join(dir, 'execucao.lock'), 'execução sintética em curso');
  let chamadas = 0;
  await assert.rejects(() => m.executarRotina({ config, url: urlOperacao, chaves: chavesOperacao,
    obter: async () => { chamadas++; return nativoSintetico; } }));
  assert.equal(chamadas, 0); assert.equal(fs.existsSync(path.join(dir, 'estado-assinado.json')), false);
  fs.rmSync(path.join(dir, 'execucao.lock'));
  const r = await m.executarRotina({ config, url: urlOperacao, chaves: chavesOperacao,
    obter: async tipo => tipo === 'banco' ? nativoSintetico : Buffer.from("ALTER ROLE usuario PASSWORD 'segredo';") });
  assert.equal(r.ok, false);
  assert.equal(m.verificarRotina({ config }).motivo, 'falha');
}));


test('rotina não grava na CDN nem converte falta de segredo em backup legado', async () => comRotina(async ({ m, config }) => {
  const publicado = path.resolve(fileURLToPath(new URL('../src/web', import.meta.url)));
  let chamadas = 0;
  for (const alteracao of [{ diretorio: publicado }, { diretorio: path.join(publicado, 'backup') }]) {
    await assert.rejects(() => m.executarRotina({ config: { ...config, ...alteracao }, url: urlOperacao, chaves: chavesOperacao,
      obter: async () => { chamadas++; return nativoSintetico; } }));
  }
  await assert.rejects(() => m.executarRotina({ config, url: urlOperacao, chaves: null, obter: obterSintetico }));
  assert.equal(chamadas, 0);
}));


const modActions = () => import('../infra/operacao/sentinela-actions.mjs');
const repoOperacao = { full_name: 'yurimags/yFinnance-operacao', private: true, default_branch: 'main' };
const runOperacao = { id: 123, event: 'schedule', status: 'completed', conclusion: 'success',
 head_branch: 'main', head_sha: 'a'.repeat(40), path: '.github/workflows/backup-privado.yml', created_at: '2026-12-07T05:17:00Z' };
const artifactOperacao = { id: 456, name: 'yf-backup-123', expired: false, size_in_bytes: 5000,
 digest: 'sha256:' + 'b'.repeat(64), expires_at: '2026-12-21T05:17:00Z', workflow_run: { id: 123 } };
test('sentinela Actions recusa repo público/errado sem consultar nem baixar nada', async () => {
 const m = await modActions();let consultas=0;
 for(const repositorio of [{...repoOperacao,private:false},{...repoOperacao,full_name:'yurimags/outro'}]){
  const r=await m.verificarExecucaoActions({repositorio,consultar:async()=>{consultas++;}});
  assert.equal(r.ok,false);assert.equal(r.motivo,'repositorio');
 }
 assert.equal(consultas,0);
});
test('sentinela Actions exige execução agendada recente na main e artifact privado íntegro em metadados', async () => {
 const m=await modActions(); const agora=new Date('2026-12-07T06:00:00Z');
 const consultar=async p=>p.includes('/artifacts')?{artifacts:[artifactOperacao]}:{workflow_runs:[runOperacao]};
 const r=await m.verificarExecucaoActions({repositorio:repoOperacao,agora,consultar});
 assert.equal(r.ok,true);assert.equal(r.run_id,123);assert.equal(r.artifact_name,'yf-backup-123');
 for(const run of [{...runOperacao,conclusion:'failure'},{...runOperacao,event:'workflow_dispatch'},
  {...runOperacao,head_branch:'outra'},{...runOperacao,created_at:'2026-12-06T05:17:00Z'}]){
  const ruim=await m.verificarExecucaoActions({repositorio:repoOperacao,agora,
   consultar:async p=>p.includes('/artifacts')?{artifacts:[artifactOperacao]}:{workflow_runs:[run]}});
  assert.equal(ruim.ok,false);
 }
});
test('sentinela Actions detecta execução ausente e artifact faltante, vencido ou sem digest sem expor resposta', async () => {
 const m=await modActions(); const agora=new Date('2026-12-07T06:00:00Z');
 assert.equal((await m.verificarExecucaoActions({repositorio:repoOperacao,agora,consultar:async()=>({workflow_runs:[]})})).motivo,'ausente');
 for(const artifacts of [[],[{...artifactOperacao,expired:true}],[{...artifactOperacao,digest:null}],[{...artifactOperacao,size_in_bytes:43*1024*1024}],[{...artifactOperacao,workflow_run:{id:124}}]]){
  const r=await m.verificarExecucaoActions({repositorio:repoOperacao,agora,
   consultar:async p=>p.includes('/artifacts')?{artifacts}:{workflow_runs:[runOperacao]}});
  assert.equal(r.ok,false);assert.equal(r.motivo,'artifact');
 }
 const erro=await m.verificarExecucaoActions({repositorio:repoOperacao,consultar:async()=>{throw Error('Bearer segredo sintético');}});
 assert.deepEqual(erro,{ok:false,motivo:'consulta'});
});


test('rotação preserva leitura e recibo antigo quando o monitor conserva os verificadores públicos', async () => comRotina(async ({ m, dir, config }) => {
  await m.executarRotina({ config, url:urlOperacao, chaves:chavesOperacao, obter:obterSintetico });
  const rotacionadas={...chavesOperacao,chaves:{...chavesOperacao.chaves,'2':'c'.repeat(64)},atual:'2'};
  const novaConfig={...config,verificadores:m.publicasDeMonitoramento(rotacionadas)};
  assert.equal(m.verificarRotina({config:novaConfig}).ok,true);
  const e=JSON.parse(fs.readFileSync(path.join(dir,'estado-assinado.json'),'utf8')).conteudo;
  const arquivo=path.join(dir,e.execucao,'banco.yfnativo');
  assert.deepEqual(m.abrirArquivoNativo({arquivo,tipo:'banco',alvo:alvoOperacao,chaves:rotacionadas}),nativoSintetico);
  assert.throws(()=>m.abrirArquivoNativo({arquivo,tipo:'papeis',alvo:alvoOperacao,chaves:rotacionadas}));
  await m.executarRotina({config:novaConfig,url:urlOperacao,chaves:rotacionadas,obter:obterSintetico});
  assert.equal(m.verificarRotina({config:novaConfig}).ok,true);
  assert.equal(m.verificarRotina({config}).motivo,'invalido');
}));


test('junction/symlink para a árvore publicada não permite vazar um backup cifrado na CDN', async () => comRotina(async ({m,dir,config})=>{
 const atalho=path.join(dir,'atalho-publicado');
 fs.symlinkSync(path.resolve(fileURLToPath(new URL('../src/web',import.meta.url))),atalho,'junction');
 let chamadas=0;
 try{await assert.rejects(()=>m.executarRotina({config:{...config,diretorio:path.join(atalho,'copias')},url:urlOperacao,chaves:chavesOperacao,
  obter:async()=>{chamadas++;return nativoSintetico;}}));assert.equal(chamadas,0);}
 finally{fs.unlinkSync(atalho);}
}));


const modResguardoReal=()=>import('../infra/operacao/resguardar-producao.mjs');
const refReal='qogpfhaeqlgznkrwanjl';
test('preparação real aceita somente postgres no projeto exato e sessão5432, sem retornar senha',async()=>{
 const m=await modResguardoReal();
 const direta=`postgres://postgres:senha-sintetica@db.${refReal}.supabase.co:5432/postgres?sslmode=require`;
 const pooler=`postgres://postgres.${refReal}:senha-sintetica@aws-0-sa-east-1.pooler.supabase.com:6543/postgres`;
 assert.deepEqual(m.validarDsnReal(direta,'direta'),{hostname:`db.${refReal}.supabase.co`,porta:5432,username:'postgres',papel:'postgres',banco:'postgres'});
 const sessao=m.validarDsnReal(pooler,'pooler-sessao');assert.equal(sessao.porta,5432);
 assert.doesNotMatch(JSON.stringify(sessao),/senha-sintetica|postgres:\/\//);
 for(const dsn of [direta.replace(refReal,'outroprojeto'),direta.replace('postgres:senha','yf_provisionador:senha'),
  direta.replace(':5432',':6543'),direta.replace('/postgres?','/outro?'),direta.replace('sslmode=require','sslmode=disable'),
  direta+'&hostaddr=127.0.0.1',direta.replace('postgres:senha-sintetica','postgres'),pooler]){
  assert.throws(()=>m.validarDsnReal(dsn,'direta'));
 }
 assert.throws(()=>m.validarDsnReal(pooler.replace('aws-0-sa-east-1','aws-0-us-east-1'),'pooler-sessao'));
});
test('preflight real falha se faltar bypass, TLS, leitura integral, RLS ou armazenamento físico cifrado',async()=>{
 const m=await modResguardoReal();
 const base={papel:'postgres',sessao:'postgres',banco:'postgres',versao:170006,super:false,bypass:true,tls:true,somente_leitura:true,
 schemas:26,tabelas:482,cifradas:393,sem_rls:0,sem_leitura:0,sem_conteudo:0,financeiras_claras:0};
 assert.equal(m.validarPreflightReal(base),true);
 for(const alteracao of [{papel:'yf_provisionador'},{sessao:'yf_runtime'},{banco:'outro'},{versao:180000},{tls:false},
  {somente_leitura:false},{super:false,bypass:false},{tabelas:0},{cifradas:0},{sem_rls:1},{sem_leitura:1},{sem_conteudo:1},{financeiras_claras:1}]){
  assert.throws(()=>m.validarPreflightReal({...base,...alteracao}));
 }
});


test('TOC real exige DDL pgcrypto/unaccent e cada tabela física exatamente uma vez, sem copiar conteúdo',async()=>{
 const m=await modResguardoReal();
 const tabelas=[{schema:'registro',tabela:'_yf_assinantes'},{schema:'tenant_teste-a',tabela:'_yf_contas'}];
 const dados='20; 0 200 TABLE DATA registro _yf_assinantes postgres\n21; 0 201 TABLE DATA tenant_teste-a _yf_contas postgres\n';
 const soCrypto='2; 3079 123 EXTENSION - pgcrypto\n';
 const extensao=soCrypto+'3; 3079 124 EXTENSION - unaccent\n';
 assert.equal(m.conferirTocReal(extensao+dados,tabelas),2);
 for(const toc of [soCrypto+dados,dados,'; comentário EXTENSION - pgcrypto\n'+dados,extensao+dados.split('\n')[0]+'\n',extensao+dados+dados,
  extensao+dados.replace('_yf_contas','outra')])assert.throws(()=>m.conferirTocReal(toc,tabelas));
});


const mod=()=>import('../infra/operacao/pacote-producao.mjs');
const keys={chaves:{'1':'a'.repeat(64)},atual:'1',indice:'b'.repeat(64)};
const hash='c'.repeat(64);
function fixture(){return {formato:'yf-prod-manifesto-1',id:'11111111-1111-4111-8111-111111111111',ref:'qogpfhaeqlgznkrwanjl',regiao:'sa-east-1',versaoDados:'1',banco:'postgres',servidorVersao:170006,criadoEm:'2026-12-07T00:00:00Z',snapshotSha256:hash,bootstrap:{nome:'supabase_admin',oid:10,super:true,login:true},database:{owner:'postgres',acl:[{role:'postgres',privilege:'CREATE',grantable:false},{role:'yf_provisionador',privilege:'CREATE',grantable:false}]},extensoes:[{nome:'pgcrypto',versao:'1.3',schema:'extensions'},{nome:'unaccent',versao:'1.1',schema:'extensions'}],tocSha256:hash,inventario:{schemas:2,tabelas:1,cifradas:1},resumos:{fisicos:[{id:hash,n:'2',h:hash}],financeiros:[],catalogoHmac:hash,papeisHmac:hash}};}
async function temp(f){const d=fs.mkdtempSync(path.join(os.tmpdir(),'yf-r5-sintetico-'));try{return await f(d);}finally{assert.ok(path.resolve(d).startsWith(path.resolve(os.tmpdir())+path.sep)&&path.basename(d).startsWith('yf-r5-sintetico-'));fs.rmSync(d,{recursive:true,force:true});}}
test('R5 verifica a ACL independentemente da ordem dos GRANTs sem descartar alterações',async()=>{
 const {coletarResumos,hmacObjeto,SQL_CATALOGO,SQL_PAPEIS}=await mod();
 const key=Buffer.alloc(32,7);
 const a='admin=arwdDxt/admin', b='leitor=r/admin';
 const catalogo=(relacl,owner='admin')=>[{v:{relations:[{nome:'contas',owner,relacl}],constraints:[],policies:[]}}];
 async function resumir(rows,catalogoEsperado){
  const consultar=async sql=>{
   if(sql===SQL_CATALOGO)return rows;
   assert.equal(sql,SQL_PAPEIS);
   return [];
  };
  return (await coletarResumos({consultar,key,tabelas:[],catalogoEsperado})).catalogoHmac;
 }
 const original=catalogo([b,a]);
 const atual=await resumir(original);
 assert.deepEqual(original,catalogo([b,a]));
 assert.equal(await resumir(catalogo([a,b]),atual),atual);
 for(const acl of [[a],[a,b,b],[a,'leitor=rw/admin'],[a,'leitor=r/outro'],[a,'leitor=r*/admin']]){
  assert.notEqual(await resumir(catalogo(acl),atual),atual);
 }
 assert.notEqual(await resumir(catalogo([b,a],'outro'),atual),atual);
 assert.notEqual(await resumir(catalogo(null)),await resumir(catalogo([])));
 const antigo=hmacObjeto(original,key);
 assert.notEqual(antigo,atual);
 assert.equal(await resumir(original,antigo),antigo);
 assert.notEqual(await resumir(catalogo([a]),antigo),antigo);
});

test('diário só materializa a ACL no clone se o catálogo completo coincidir antes e depois',async()=>{
 const {recomporAclDiarioOffline}=await import('../infra/operacao/restaurar-producao-offline.mjs');
 const {resumirCatalogo,SQL_CATALOGO}=await mod();
 const key=Buffer.alloc(32,8);
 const acl=['dono=arwdDxtm/dono'];
 const nomes=['diario_estado','diario_identidades','diario_exclusoes'];
 const catalogo=relacl=>[{v:{relations:nomes.map(nome=>({schema:'registro',nome,relkind:'r',relacl})),policies:[]}}];
 const esperado=resumirCatalogo(catalogo(acl),key);
 async function simular({antes=catalogo(null),depois=catalogo(acl),padrao=acl,executa=false}={}){
  const comandos=[];
  const consultar=async sql=>{
   if(sql===SQL_CATALOGO)return structuredClone(comandos.length?depois:antes);
   assert.match(sql,/acldefault/);
   return nomes.map(nome=>({nome,acl:padrao}));
  };
  try{
   return await recomporAclDiarioOffline({consultar,psql:async sql=>comandos.push(sql),key,esperado});
  }finally{
   assert.deepEqual(comandos,executa?['revoke all on table registro.diario_estado, registro.diario_identidades, registro.diario_exclusoes from public;']:[]);
  }
 }
 assert.equal(await simular({executa:true}),esperado);
 const outra=catalogo(null);
 outra[0].v.policies.push({policyname:'outra'});
 await assert.rejects(simular({antes:outra}),/recusada/);
 await assert.rejects(simular({antes:catalogo([])}),/recusada/);
 await assert.rejects(simular({antes:catalogo(['publico=r/dono'])}),/recusada/);
 await assert.rejects(simular({padrao:['outro=arwdDxtm/outro']}),/recusada/);
 await assert.rejects(simular({depois:catalogo([...acl,'outro=r/dono']),executa:true}),/recusada/);
});

test('R5 manifesto cifrado liga os dois arquivos e recusa mistura/adulteração antes de cliente',async()=>temp(async d=>{const m=await mod();const p=m.gravarPacote({diretorio:d,banco:Buffer.from('PGDMPsintetico'),papeis:Buffer.from('CREATE ROLE yf_runtime;'),manifesto:fixture(),chaves:keys});assert.equal(p.formato,'yf-prod-pacote-2');const r=m.abrirPacote({diretorio:d,chaves:keys});assert.equal(r.banco.toString(),'PGDMPsintetico');assert.equal(r.manifesto.bootstrap.nome,'supabase_admin');assert.equal(fs.readdirSync(d).length,4);const text=fs.readFileSync(path.join(d,'manifesto.yfbackup'),'utf8');assert.doesNotMatch(text,/supabase_admin|catalogoHmac|snapshotSha256/);const a=fs.readFileSync(path.join(d,'frota.yfbackup'));a[20]^=1;fs.writeFileSync(path.join(d,'frota.yfbackup'),a);assert.throws(()=>m.abrirPacote({diretorio:d,chaves:keys}));}));
test('R5 material explicito versionado preserva rotação e não herda chave do ambiente',async()=>{const m=await mod();const old=process.env.YF_CHAVES_DADOS;process.env.YF_CHAVES_DADOS='segredo-sintetico-nao-usar';try{assert.deepEqual(m.materialDeRecuperacao({chaves:keys.chaves,atual:'1',indice:keys.indice}),keys);assert.throws(()=>m.materialDeRecuperacao({}));assert.throws(()=>m.materialDeRecuperacao({dados:keys.chaves['1'],indice:keys.chaves['1']}));}finally{if(old===undefined)delete process.env.YF_CHAVES_DADOS;else process.env.YF_CHAVES_DADOS=old;}});
test('R5 manifesto rejeita alvo, bootstrap, ACL e segredos fora de contrato',async()=>{const m=await mod();assert.equal(m.validarManifesto(fixture()),true);for(const change of [{ref:'outro'},{regiao:'us-east-1'},{servidorVersao:180000},{bootstrap:{nome:'postgres',oid:20,super:true,login:true}},{database:{owner:'postgres',acl:[{role:'public',privilege:'SUPERUSER',grantable:true}]}},{DATABASE_URL:'postgres://segredo'},{email:'cliente-sintetico@example.invalid'}])assert.throws(()=>m.validarManifesto({...fixture(),...change}));});
test('R5 chave de HMAC é derivada por pacote/versão e resumo nunca contém valor financeiro',async()=>{const m=await mod();const a=m.chaveResumos(keys,fixture());assert.equal(a.length,32);assert.notDeepEqual(a,m.chaveResumos(keys,{...fixture(),id:'22222222-2222-4222-8222-222222222222'}));const q=m.sqlFinanceiro('tenant_sintetico','saldos',a);assert.match(q,/hmac/);assert.match(q,/sum/);assert.doesNotMatch(q,/email|descricao|nome/);});
test('R5 pacote parcial, roles com senha e sobrescrita nunca viram pacote recuperável',async()=>temp(async d=>{const m=await mod();assert.throws(()=>m.abrirPacote({diretorio:d,chaves:keys}));assert.throws(()=>m.gravarPacote({diretorio:d,banco:Buffer.from('PGDMPx'),papeis:Buffer.from("ALTER ROLE yf_runtime PASSWORD 'sintetica';"),manifesto:fixture(),chaves:keys}));m.gravarPacote({diretorio:d,banco:Buffer.from('PGDMPx'),papeis:Buffer.from('CREATE ROLE yf_runtime;'),manifesto:fixture(),chaves:keys});const before=fs.readFileSync(path.join(d,'pacote.json'));assert.throws(()=>m.gravarPacote({diretorio:d,banco:Buffer.from('PGDMPy'),papeis:Buffer.from('CREATE ROLE yf_runtime;'),manifesto:fixture(),chaves:keys}));assert.deepEqual(fs.readFileSync(path.join(d,'pacote.json')),before);}));
test('R5 restaurador não importa cliente PG/HTTP nem lê env, DPAPI ou origem',async()=>{const s=fs.readFileSync(new URL('../infra/operacao/restaurar-producao-offline.mjs',import.meta.url),'utf8');assert.doesNotMatch(s,/from ['"](?:pg|node:https?|node:net|node:tls)['"]|fetch\(|loadEnvFile|DATABASE_URL|ProtectedData|C:\/financas|lerDsn|Client\(/);assert.match(s,/--network/);assert.match(s,/none/);assert.match(s,/process\.stdin/);});
test('R5 mistura de arquivo com índice recalculado continua recusada pelo manifesto GCM',async()=>temp(async d=>{const m=await mod();const a=path.join(d,'a'),b=path.join(d,'b');fs.mkdirSync(a);fs.mkdirSync(b);const copy=x=>m.gravarPacote({diretorio:x,banco:Buffer.from('PGDMPx'),papeis:Buffer.from('CREATE ROLE yf_runtime;'),manifesto:fixture(),chaves:keys});copy(a);copy(b);const index=JSON.parse(fs.readFileSync(path.join(a,'pacote.json'))),other=JSON.parse(fs.readFileSync(path.join(b,'pacote.json')));fs.copyFileSync(path.join(b,'frota.yfbackup'),path.join(a,'frota.yfbackup'));index.arquivos[0]=other.arquivos[0];fs.writeFileSync(path.join(a,'pacote.json'),JSON.stringify(index));assert.throws(()=>m.abrirPacote({diretorio:a,chaves:keys}));}));
test('R5 rotação conserva o HMAC original pelo número da chave no manifesto',async()=>temp(async d=>{const m=await mod();m.gravarPacote({diretorio:d,banco:Buffer.from('PGDMPx'),papeis:Buffer.from('CREATE ROLE yf_runtime;'),manifesto:fixture(),chaves:keys});const rotated={...keys,chaves:{...keys.chaves,'2':'d'.repeat(64)},atual:'2'};const p=m.abrirPacote({diretorio:d,chaves:rotated});assert.deepEqual(m.chaveResumos(rotated,p.manifesto),m.chaveResumos(keys,p.manifesto));assert.throws(()=>m.abrirPacote({diretorio:d,chaves:{...rotated,chaves:{'2':'d'.repeat(64)}}}));}));
test('R5 arquivo e diretório por symlink/junction não fornecem pacote recuperável',async()=>temp(async d=>{const m=await mod();const original=path.join(d,'original'),alias=path.join(d,'alias');fs.mkdirSync(original);fs.symlinkSync(original,alias,process.platform==='win32'?'junction':'dir');assert.throws(()=>m.diretorioPacote(alias));}));
test('R5 Docker aceita só volume próprio + tmpfs exatos e nega bind/caps/rede/portas',async()=>{const {validarIsolamento}=await import('../infra/operacao/restaurar-producao-offline.mjs');const {IMAGEM}=await mod();const target={nome:'yf-recuperacao-producao-sintetico',volume:'volume-sintetico',id:'id-sintetico'};const base={Name:'/'+target.nome,Config:{Labels:{'yf.execucao':target.id,'yf.finalidade':'recuperacao-offline-producao'},Image:IMAGEM,User:'postgres'},Mounts:[{Type:'volume',Name:target.volume,Destination:'/var/lib/postgresql/data'}],HostConfig:{NetworkMode:'none',PortBindings:{},Tmpfs:{'/tmp':'uid=999,gid=999,mode=0700','/var/run/postgresql':'uid=999,gid=999,mode=0700'},ReadonlyRootfs:true,CapAdd:null,CapDrop:['ALL'],SecurityOpt:['no-new-privileges'],LogConfig:{Type:'none'}}};assert.equal(validarIsolamento(base,target),true);for(const mutation of [i=>i.HostConfig.NetworkMode='bridge',i=>i.HostConfig.PortBindings={'5432/tcp':[{HostPort:'5432'}]},i=>i.Mounts.push({Type:'bind',Destination:'/host'}),i=>i.HostConfig.CapAdd=['SYS_ADMIN'],i=>i.HostConfig.ReadonlyRootfs=false,i=>i.HostConfig.LogConfig.Type='json-file',i=>i.HostConfig.Tmpfs['/tmp']='mode=0777',i=>i.Config.Labels['yf.execucao']='outro']){const i=structuredClone(base);mutation(i);assert.throws(()=>validarIsolamento(i,target));}});

const rolesR5=Buffer.from('CREATE ROLE supabase_admin;\nALTER ROLE supabase_admin WITH SUPERUSER INHERIT CREATEROLE CREATEDB LOGIN REPLICATION BYPASSRLS;\nCREATE ROLE postgres;\nALTER ROLE postgres WITH NOSUPERUSER INHERIT NOCREATEROLE NOCREATEDB LOGIN NOREPLICATION BYPASSRLS;\nCREATE ROLE anon;\nCREATE ROLE authenticator;\nGRANT anon TO authenticator WITH INHERIT TRUE GRANTED BY supabase_admin;');
test('R5 bootstrap17 preserva grantor e ALTER, remove somente CREATE duplicado e recusa bootstrap contraditório',async()=>temp(async d=>{const m=await mod();m.gravarPacote({diretorio:d,banco:Buffer.from('PGDMPx'),papeis:rolesR5,manifesto:fixture(),chaves:keys});const p=m.abrirPacote({diretorio:d,chaves:keys});const sql=m.prepararPapeisOffline(p.papeis,p.manifesto);assert.equal(sql,rolesR5.toString().split('\n').filter(l=>l!=='CREATE ROLE supabase_admin;').join('\n'));assert.match(sql,/GRANTED BY supabase_admin/);assert.throws(()=>m.prepararPapeisOffline(p.papeis,{...p.manifesto,bootstrap:{...p.manifesto.bootstrap,nome:'postgres'}}));assert.throws(()=>m.prepararPapeisOffline(Buffer.concat([rolesR5,Buffer.from('\nCREATE ROLE supabase_admin;')]),p.manifesto));}));
test('R5 reordenação do índice e tag GCM com SHA externo recalculado não abrem pacote',async()=>temp(async d=>{const m=await mod();m.gravarPacote({diretorio:d,banco:Buffer.from('PGDMPx'),papeis:rolesR5,manifesto:fixture(),chaves:keys});const file=path.join(d,'pacote.json'),index=fs.readFileSync(file);const i=JSON.parse(index);i.arquivos.reverse();fs.writeFileSync(file,JSON.stringify(i));assert.throws(()=>m.abrirPacote({diretorio:d,chaves:keys}));fs.writeFileSync(file,index);const e=JSON.parse(fs.readFileSync(path.join(d,'manifesto.yfbackup')));e.tag=(e.tag[0]==='a'?'b':'a')+e.tag.slice(1);const b=Buffer.from(JSON.stringify(e));fs.writeFileSync(path.join(d,'manifesto.yfbackup'),b);const j=JSON.parse(index);const ref=j.arquivos.find(f=>f.nome==='manifesto.yfbackup');ref.bytes=b.length;ref.sha256=m.sha(b);fs.writeFileSync(file,JSON.stringify(j));assert.throws(()=>m.abrirPacote({diretorio:d,chaves:keys}));}));
test('R5 transporte remoto falha antes de consultar contexto; contexto remoto só é inspecionado como metadado',async()=>{const {validarDaemonLocal}=await import('../infra/operacao/restaurar-producao-offline.mjs');let n=0;assert.throws(()=>validarDaemonLocal({ambiente:{DOCKER_HOST:'tcp://nao-conectar.invalid:2376'},consultarContexto:()=>{n++;return 'unix:///var/run/docker.sock';}}));assert.equal(n,0);assert.throws(()=>validarDaemonLocal({ambiente:{},consultarContexto:()=>{n++;return 'ssh://nao-conectar.invalid';}}));assert.equal(n,1);assert.equal(validarDaemonLocal({ambiente:{},consultarContexto:()=> 'unix:///var/run/docker.sock'}),true);});
test('R5 preparador root aceita só CHOWN e volume UUID próprio, sem bind/rede/log',async()=>{const {validarPreparador}=await import('../infra/operacao/restaurar-producao-offline.mjs');const {IMAGEM}=await mod();const t={nome:'sintetico',volume:'volume-sintetico',id:'id-sintetico'},i={Name:'/sintetico-preparar',Config:{Labels:{'yf.execucao':t.id,'yf.finalidade':'recuperacao-offline-producao'},Image:IMAGEM,User:'0:0'},Mounts:[{Type:'volume',Name:t.volume,Destination:'/var/lib/postgresql/data'}],HostConfig:{NetworkMode:'none',PortBindings:{},ReadonlyRootfs:true,CapAdd:['CHOWN'],CapDrop:['ALL'],SecurityOpt:['no-new-privileges'],LogConfig:{Type:'none'}}};assert.equal(validarPreparador(i,t),true);assert.equal(validarPreparador({...i,HostConfig:{...i.HostConfig,CapAdd:['CAP_CHOWN']}},t),true);for(const change of [x=>x.Config.User='postgres',x=>x.HostConfig.CapAdd.push('SYS_ADMIN'),x=>x.Mounts[0].Name='volume-alheio',x=>x.Mounts[0].Type='bind',x=>x.HostConfig.NetworkMode='host',x=>x.Config.Labels['yf.execucao']='alheio']){const x=structuredClone(i);change(x);assert.throws(()=>validarPreparador(x,t));}});

import { abrirDiario, lerDiario, planoDeExclusoes, reconciliarExclusoes, selarDiario } from '../infra/operacao/diario-exclusoes.mjs';

function diarioSintetico(n = 2) {
  return {
    ambiente: 'hml', origem: '14c1eaa5-c89b-48f2-8d62-da3401a84d23',
    inicio: '2026-12-25T10:00:00.000001Z', corte: '2026-12-25T11:00:00.000000Z', cursor: String(n),
    eventos: Array.from({ length: n }, (_, i) => ({
      posicao: String(i + 1), identidade: 'af61e478-6686-4d45-8d01-' + String(i).padStart(12, '0'),
      instante: '2026-12-25T10:59:59.123456Z',
    })),
  };
}

test('diário recusa resultados parciais, outras origens e campos pessoais', async () => {
  const d = diarioSintetico();
  for (const mudar of [
    x => x.eventos.splice(0, 1), x => x.eventos[0].posicao = '2',
    x => x.eventos[1].identidade = x.eventos[0].identidade,
    x => x.eventos[0].instante = '2026-12-25T09:59:00.123456Z',
    x => x.eventos[0].email = 'sintetico@example.invalid', x => x.tenant = 'sintetico',
    x => x.ambiente = 'prd', x => x.cursor = '02',
  ]) {
    const alterado = structuredClone(d);
    mudar(alterado);
    await assert.rejects(lerDiario({ query: async () => ({ rows: [alterado] }) }, 'hml'), /isolado/);
  }
  await assert.rejects(lerDiario({ query: async () => ({ rows: [] }) }, 'hml'), /isolado/);
  assert.deepEqual(await lerDiario({ query: async () => ({ rows: [d] }) }, 'hml'), d);
});

test('diário exige envelope autenticado, ambiente e continuidade inclusive entre leituras sem exclusão', () => {
  const chave = Buffer.alloc(32, 81);
  const d = diarioSintetico();
  const salvo = selarDiario(d, chave, 'hml');
  assert.equal(salvo.includes(d.eventos[0].identidade), false);
  assert.deepEqual(abrirDiario(salvo, chave, 'hml'), d);
  assert.throws(() => abrirDiario(salvo, chave, 'prd'));
  assert.throws(() => abrirDiario(JSON.stringify(d), chave, 'hml'));
  assert.throws(() => abrirDiario(salvo, Buffer.alloc(32, 82), 'hml'));
  const corrompido = JSON.parse(salvo);
  corrompido.tag = (corrompido.tag[0] === 'a' ? 'b' : 'a') + corrompido.tag.slice(1);
  assert.throws(() => abrirDiario(JSON.stringify(corrompido), chave, 'hml'));
  for (const mudar of [
    x => x.origem = x.eventos[0].identidade, x => x.eventos[0].instante = x.inicio,
    x => x.corte = '2026-12-25T10:59:59.999999Z',
  ]) {
    const alterado = structuredClone(d);
    mudar(alterado);
    assert.throws(() => selarDiario(alterado, chave, 'hml', salvo));
  }
  assert.throws(() => selarDiario(diarioSintetico(1), chave, 'hml', salvo));
  assert.doesNotThrow(() => selarDiario(d, chave, 'hml', salvo));
  assert.doesNotThrow(() => selarDiario(diarioSintetico(3), chave, 'hml', salvo));
});

test('reconciliação usa o cursor do snapshot, preserva slug reutilizado e exige prova final', async () => {
  const d = diarioSintetico(3);
  const chave = Buffer.alloc(32, 83);
  const { origem, cursor, corte } = d;
  const restaurado = diarioSintetico(1);
  restaurado.corte = '2026-12-25T14:00:00.000000Z';
  const parametros = { chave, ambiente: 'hml', restaurado, cifrado: selarDiario(d, chave, 'hml'),
    marcoFinal: { origem, cursor, corte } };
  const [, removida, inexistente] = d.eventos;
  assert.deepEqual(planoDeExclusoes(parametros), [removida.identidade, inexistente.identidade]);
  const ativos = new Map([[removida.identidade, 'slug-reutilizado'], ['novo-id', 'outro-slug']]);
  const destino = { isolado: true, origem, presente: id => ativos.has(id),
    excluirPorIdentidade: id => ativos.delete(id), ausenciaConfirmada: id => !ativos.has(id) };
  await assert.rejects(reconciliarExclusoes(parametros, { ...destino, isolado: false }));
  await assert.rejects(reconciliarExclusoes({ ...parametros, marcoFinal: { origem, cursor: '4', corte } }, destino));
  await assert.rejects(reconciliarExclusoes({ ...parametros, restaurado: diarioSintetico(4) }, destino));
  assert.equal(ativos.size, 2);
  assert.deepEqual(await reconciliarExclusoes(parametros, destino), { conferidas: 2, reaplicadas: 1 });
  ativos.set('novo-id', 'slug-reutilizado');
  assert.deepEqual(await reconciliarExclusoes(parametros, destino), { conferidas: 2, reaplicadas: 0 });
  assert.equal(ativos.get('novo-id'), 'slug-reutilizado');
  await assert.rejects(reconciliarExclusoes(parametros, { ...destino, ausenciaConfirmada: () => false }));
});

test('cópia portátil recusa checkout e worktree antes de criar pasta ou ler dados', async () => comRotina(async ({ m, config, dir }) => {
  const repo = path.join(dir, 'repositorio');
  const atalho = path.join(dir, 'atalho');
  fs.mkdirSync(repo);
  fs.symlinkSync(repo, atalho, 'junction');
  let chamadas = 0;
  const marcador = path.join(repo, '.git');
  fs.writeFileSync(marcador, 'gitdir: outro');
  for (const raiz of [repo, atalho]) {
    const diretorio = path.join(raiz, 'privado', 'copias');
    await assert.rejects(() => m.executarRotina({
      config: { ...config, diretorio }, url: urlOperacao, chaves: chavesOperacao,
      obter: async () => { chamadas++; return nativoSintetico; },
    }), /recusada/);
    assert.equal(fs.existsSync(path.join(repo, 'privado')), false);
    if (raiz === repo) {
      fs.unlinkSync(marcador);
      fs.mkdirSync(marcador);
      fs.writeFileSync(path.join(marcador, 'HEAD'), 'ref: refs/heads/main');
    }
  }
  assert.equal(chamadas, 0);
}));
