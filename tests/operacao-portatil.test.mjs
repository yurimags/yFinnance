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
