import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { createHash, hkdfSync, createPrivateKey, createPublicKey, sign, verify, randomUUID } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { cifrarBackup, abrirBackup, configuracaoDeChaves } from '../../src/core/chaves-dados.mjs';

const FORMATO = 'yf-rotina-backup-1';
const TETO = 128 * 1024 * 1024;
const sha = dados => createHash('sha256').update(dados).digest('hex');
const escopo = tipo => 'yf_operacao_nativa_' + tipo;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const recusar = () => { throw Error('Operação recusada; confira configuração, alvo e integridade.'); };
function caminhoRealProjetado(p) {
  const alvo = path.resolve(p); let existente = alvo;
  while (!fs.existsSync(existente)) {
    const pai = path.dirname(existente); if (pai === existente) recusar(); existente = pai;
  }
  return path.resolve(fs.realpathSync(existente), path.relative(existente, alvo));
}
function alvoNormalizado(a) {
  if (!a || typeof a.host !== 'string' || !a.host || a.host !== a.host.trim().toLowerCase()
    || !Number.isInteger(a.porta) || a.porta < 1 || a.porta > 65535
    || !/^[a-zA-Z0-9_-]{1,63}$/.test(a.banco ?? '')) recusar();
  const u = new URL(`postgres://${a.host}:${a.porta}/${a.banco}`);
  if (u.hostname !== a.host || u.username || u.password) recusar();
  return { host: a.host, porta: a.porta, banco: a.banco };
}
const idAlvo = a => sha(JSON.stringify(alvoNormalizado(a)));
function configuracao(c) {
  if (c?.formato !== FORMATO || !path.isAbsolute(c.diretorio ?? '')
    || !Number.isFinite(c.maxIdadeHoras) || c.maxIdadeHoras <= 0 || c.maxIdadeHoras > 168) recusar();
  alvoNormalizado(c.alvo);
  // Nunca usar a árvore publicada da aplicação como destino de backups.
  const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const publicado = caminhoRealProjetado(path.resolve(raiz, 'src/web'));
  const destino = caminhoRealProjetado(c.diretorio);
  if (destino === publicado || destino.startsWith(publicado + path.sep)) recusar();
  return c;
}
export function conferirAlvo(url, esperado) {
  const u = new URL(url);
  if (!['postgres:', 'postgresql:'].includes(u.protocol) || u.search || u.hash || !u.username || !u.password) recusar();
  const atual = { host: u.hostname, porta: Number(u.port || 5432), banco: decodeURIComponent(u.pathname.slice(1)) };
  if (idAlvo(atual) !== idAlvo(esperado)) recusar();
  return u;
}
function validarChaves(c) {
  return configuracaoDeChaves({ obrigatoria: true, ambiente: {
    YF_CHAVES_DADOS: JSON.stringify(c?.chaves), YF_VERSAO_CHAVE_DADOS: c?.atual, YF_CHAVE_INDICES: c?.indice,
  } });
}
function chaveDeAssinatura(chave) {
  // Semente Ed25519 de 32 bytes, derivada em domínio separado do AES dos backups.
  const semente = Buffer.from(hkdfSync('sha256', Buffer.from(chave, 'hex'), '', 'yfinnance:recibo-operacional:1', 32));
  try { return createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), semente]), type: 'pkcs8', format: 'der' }); }
  finally { semente.fill(0); }
}
/** O monitor recebe somente verificadores públicos; não precisa das chaves de dados. */
export function publicasDeMonitoramento(chaves) {
  const c = validarChaves(chaves);
  return Object.fromEntries(Object.entries(c.chaves).map(([v, k]) => [v,
    createPublicKey(chaveDeAssinatura(k)).export({ type: 'spki', format: 'der' }).toString('base64')]));
}
function gravarEstado(dir, conteudo, c) {
  const mensagem = Buffer.from(JSON.stringify(conteudo));
  const estado = { formato: FORMATO, versao: c.atual, conteudo,
    assinatura: sign(null, mensagem, chaveDeAssinatura(c.chaves[c.atual])).toString('base64') };
  const temporario = path.join(dir, '.estado-' + randomUUID());
  try {
    fs.writeFileSync(temporario, JSON.stringify(estado), { flag: 'wx', mode: 0o600 });
    fs.renameSync(temporario, path.join(dir, 'estado-assinado.json'));
  } finally { if (fs.existsSync(temporario)) fs.rmSync(temporario); }
}
function validarNativo(tipo, dados) {
  if (!Buffer.isBuffer(dados) || dados.length === 0 || dados.length > TETO) recusar();
  if (tipo === 'banco') { if (dados.subarray(0, 5).toString() !== 'PGDMP') recusar(); }
  else if (tipo !== 'papeis' || /\bPASSWORD\b/i.test(dados.toString('utf8'))
    || !/\b(?:CREATE|ALTER) ROLE\b/.test(dados.toString('utf8'))) recusar();
}
export function abrirArquivoNativo({ arquivo, tipo, alvo, chaves }) {
  if (!['banco', 'papeis'].includes(tipo) || fs.lstatSync(arquivo).isSymbolicLink() || fs.statSync(arquivo).size > 2 * TETO) recusar();
  const texto = fs.readFileSync(arquivo, 'utf8');
  // abrirBackup aceita SQL legado; o pacote operacional deliberadamente NÃO.
  if (JSON.parse(texto)?.formato !== 'yf-backup-1') recusar();
  const claro = JSON.parse(abrirBackup(texto, escopo(tipo), validarChaves(chaves)));
  if (claro.formato !== FORMATO || claro.tipo !== tipo || claro.alvo !== idAlvo(alvo)
    || typeof claro.dados !== 'string' || claro.dados.length > Math.ceil(TETO / 3) * 4) recusar();
  const dados = Buffer.from(claro.dados, 'base64');
  if (dados.toString('base64') !== claro.dados) recusar();
  validarNativo(tipo, dados);
  return dados; // autenticação GCM finalizada ANTES de oferecer bytes ao restaurador.
}
/** Não conecta por import, não migra, não expurga, não rotaciona cópias anteriores. */
export async function executarRotina({ config, url, chaves, obter, agora = new Date() }) {
  const c = configuracao(config); conferirAlvo(url, c.alvo);
  const k = validarChaves(chaves);
  if (typeof obter !== 'function' || !Number.isFinite(+agora)) recusar();
  if (c.verificadores?.[k.atual] !== publicasDeMonitoramento(k)[k.atual]) recusar();
  // A cópia pode rodar de uma instalação avulsa. Confira também outros
  // checkouts e worktrees (.git pode ser arquivo), inclusive via junction.
  const destino = caminhoRealProjetado(c.diretorio);
  for (let pasta = destino; ; pasta = path.dirname(pasta)) {
    const git = path.join(pasta, '.git');
    // Alguns sandboxes montam .git vazio em /tmp para impedir sua criação.
    const marca = fs.lstatSync(git, { throwIfNoEntry: false });
    if (marca && (!marca.isDirectory() || fs.readdirSync(git).length > 0)) recusar();
    if (pasta === path.dirname(pasta)) break;
  }
  fs.mkdirSync(c.diretorio, { recursive: true, mode: 0o700 });
  const lock = path.join(c.diretorio, 'execucao.lock');
  const fd = fs.openSync(lock, 'wx', 0o600); // concorrente não altera estado de quem já executa.
  const execucao = randomUUID();
  const base = { alvo: idAlvo(c.alvo), execucao, instante: agora.toISOString() };
  try {
    fs.writeFileSync(fd, String(process.pid));
    const dir = path.join(c.diretorio, execucao); fs.mkdirSync(dir, { mode: 0o700 });
    const arquivos = [];
    for (const tipo of ['banco', 'papeis']) {
      const dados = Buffer.from(await obter(tipo));
      try {
        validarNativo(tipo, dados);
        const claro = JSON.stringify({ formato: FORMATO, tipo, alvo: base.alvo, dados: dados.toString('base64') });
        const arquivo = path.join(dir, tipo + '.yfnativo');
        fs.writeFileSync(arquivo, cifrarBackup(claro, escopo(tipo), k), { flag: 'wx', mode: 0o600 });
        if (!abrirArquivoNativo({ arquivo, tipo, alvo: c.alvo, chaves: k }).equals(dados)) recusar();
        arquivos.push({ tipo, bytes: fs.statSync(arquivo).size, sha256: sha(fs.readFileSync(arquivo)) });
      } finally { dados.fill(0); }
    }
    gravarEstado(c.diretorio, { ...base, estado: 'ok', arquivos }, k);
    return { ok: true, estado: 'ok', instante: base.instante, execucao };
  } catch {
    gravarEstado(c.diretorio, { ...base, estado: 'falha', arquivos: [] }, k);
    return { ok: false, estado: 'falha', instante: base.instante, execucao };
  } finally { fs.closeSync(fd); fs.rmSync(lock); }
}
/** Verificação offline independente do produtor, com chave pública e sem acesso ao banco. */
export function verificarRotina({ config, agora = new Date() }) {
  const falha = motivo => ({ ok: false, motivo });
  try {
    const c = configuracao(config);
    const arquivo = path.join(c.diretorio, 'estado-assinado.json');
    if (!fs.existsSync(arquivo)) return falha('ausente');
    const stat = fs.lstatSync(arquivo);
    if (!stat.isFile() || stat.size > 65536) return falha('invalido');
    const s = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    if (s.formato !== FORMATO || !/^[1-9]\d{0,4}$/.test(s.versao ?? '') || !s.conteudo
      || typeof s.assinatura !== 'string' || Buffer.from(s.assinatura, 'base64').length !== 64) return falha('invalido');
    const publica = createPublicKey({ key: Buffer.from(c.verificadores[s.versao], 'base64'), format: 'der', type: 'spki' });
    if (!verify(null, Buffer.from(JSON.stringify(s.conteudo)), publica, Buffer.from(s.assinatura, 'base64'))) return falha('invalido');
    const e = s.conteudo;
    if (e.alvo !== idAlvo(c.alvo) || !uuid.test(e.execucao) || !Number.isFinite(Date.parse(e.instante))
      || !Number.isFinite(+agora) || !['ok', 'falha'].includes(e.estado)) return falha('invalido');
    if (+agora < Date.parse(e.instante) - 60000) return falha('relogio');
    if (e.estado !== 'ok') return falha('falha');
    if (+agora - Date.parse(e.instante) > c.maxIdadeHoras * 3600000) return falha('atrasado');
    if (!Array.isArray(e.arquivos) || e.arquivos.length !== 2
      || e.arquivos.map(a => a.tipo).join(',') !== 'banco,papeis') return falha('invalido');
    const dir = path.join(c.diretorio, e.execucao);
    if (!fs.lstatSync(dir).isDirectory() || fs.lstatSync(dir).isSymbolicLink()) return falha('integridade');
    for (const a of e.arquivos) {
      const p = path.join(dir, a.tipo + '.yfnativo');
      if (!fs.existsSync(p) || !fs.lstatSync(p).isFile() || fs.lstatSync(p).size !== a.bytes || a.bytes > 2 * TETO
        || sha(fs.readFileSync(p)) !== a.sha256) return falha('integridade');
    }
    return { ok: true, motivo: 'ok', instante: e.instante, execucao: e.execucao };
  } catch { return falha('invalido'); }
}
function coletar(comando, args, env) {
  return new Promise((resolve, reject) => {
    const filho = spawn(comando, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout: 240000, killSignal: 'SIGKILL' });
    const pedacos = []; let tamanho = 0;
    filho.stdout.on('data', p => { tamanho += p.length; if (tamanho > TETO) filho.kill('SIGKILL'); else pedacos.push(p); });
    filho.on('error', () => reject(Error('cliente-nativo')));
    filho.on('close', code => code === 0 && tamanho <= TETO ? resolve(Buffer.concat(pedacos)) : reject(Error('cliente-nativo')));
  });
}
/** Adaptador da fronteira de processo; nenhuma senha é argumento ou saída. */
export function criarLeitorNativo({ config, url, ca }) {
  const c = configuracao(config); const u = conferirAlvo(url, c.alvo);
  if (c.cliente?.modo === 'docker-laboratorio') {
    if (JSON.stringify(alvoNormalizado(c.alvo)) !== JSON.stringify({ host: '127.0.0.1', porta: 55437, banco: 'yf_lancamento_sintetico' })) recusar();
    const nome = 'yf-lancamento-20261207';
    const info = JSON.parse(execFileSync('docker', ['inspect', nome], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))[0];
    if (info.Config.Labels['yf.execucao'] !== 'lancamento-20261207' || info.Config.Image !== 'postgres:17.6'
      || JSON.stringify(info.HostConfig.PortBindings['5432/tcp']) !== JSON.stringify([{ HostIp: '127.0.0.1', HostPort: '55437' }])) recusar();
    return { obter: tipo => coletar('docker', ['exec', nome, tipo === 'banco' ? 'pg_dump' : 'pg_dumpall', '-U', 'postgres',
      ...(tipo === 'banco' ? ['--dbname=yf_lancamento_sintetico', '--format=custom'] : ['--database=yf_lancamento_sintetico', '--globals-only', '--no-role-passwords']), '--no-password'], process.env), fechar() {} };
  }
  if (c.cliente?.modo && c.cliente.modo !== 'binario') recusar();
  if (typeof ca !== 'string' || !ca.includes('BEGIN CERTIFICATE')) recusar();
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'yf-cliente-backup-'));
  const certificado = path.join(temp, 'ca.crt'); fs.writeFileSync(certificado, ca, { mode: 0o600 });
  const env = Object.fromEntries(Object.entries(process.env).filter(([nome]) => !nome.startsWith('PG')));
  Object.assign(env, { PGHOST: u.hostname, PGPORT: u.port || '5432', PGDATABASE: c.alvo.banco,
    PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGSSLMODE: 'verify-full',
    PGSSLROOTCERT: certificado, PGPASSFILE: path.join(temp, 'sem-pgpass'), PGCONNECT_TIMEOUT: '15' });
  return { obter: tipo => coletar(tipo === 'banco' ? c.cliente?.pgDump ?? 'pg_dump' : c.cliente?.pgDumpall ?? 'pg_dumpall',
    tipo === 'banco' ? ['--format=custom', '--no-password', '--dbname=' + c.alvo.banco]
      : ['--globals-only', '--no-role-passwords', '--no-password', '--database=' + c.alvo.banco], env),
    fechar() { if (!path.resolve(temp).startsWith(path.resolve(os.tmpdir()) + path.sep)) recusar(); fs.rmSync(temp, { recursive: true, force: true }); } };
}
async function cli() {
  const [acao, arquivo, ...extras] = process.argv.slice(2);
  if (!['copiar', 'conferir'].includes(acao) || !arquivo || extras.length || fs.statSync(arquivo).size > 65536) recusar();
  const config = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  let r;
  if (acao === 'conferir') r = verificarRotina({ config });
  else {
    const chaves = configuracaoDeChaves({ obrigatoria: true });
    const nativo = criarLeitorNativo({ config, url: process.env.YF_BACKUP_DATABASE_URL, ca: process.env.YF_PG_CA });
    try { r = await executarRotina({ config, url: process.env.YF_BACKUP_DATABASE_URL, chaves, obter: nativo.obter }); }
    finally { nativo.fechar(); }
  }
  process.stdout.write(JSON.stringify(r) + '\n'); process.exitCode = r.ok ? 0 : 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) cli().catch(() => {
  process.stderr.write('Rotina recusada; confira alvo explícito, chaves, cliente e destino privado. Nenhum segredo foi exibido.\n'); process.exitCode = 1;
});
