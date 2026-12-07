import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';

const IMAGEM = 'node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb';
const ROTULO = 'yf.execucao=lancamento-20261207-netlify-pacote';
const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const linux = process.argv[2]?.startsWith('--linux-');
const PROVA = linux ? '/prova' : path.join(RAIZ, '.vercel', 'netlify-prova-linux');
const APP = path.join(PROVA, 'app');
const sha = b => createHash('sha256').update(b).digest('hex');
const json = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const gravar = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
const arquivos = (dir, prefixo = '') => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? arquivos(path.join(dir, e.name), prefixo + e.name + '/') : [prefixo + e.name]);
const proibido = p => /(^|\/)(?:\.env(?:\..*)?|\.git|backups?|chaves)(?:\/|$)|\.(?:key|pem|p12|pfx|sqlite|sql\.gz)$/i.test(p);
async function executar(comando, args) {
  await new Promise((resolve, reject) => {
    const filho = spawn(comando, args, { stdio: 'inherit', windowsHide: true });
    filho.on('error', reject);
    filho.on('exit', code => code === 0 ? resolve() : reject(new Error(`${comando} saiu com ${code}`)));
  });
}
const docker = (args, offline = false) => executar('docker', ['run', '--rm', '--pull', 'never', '--label', ROTULO,
  ...(offline ? ['--network', 'none', '-e', 'YF_AMBIENTE=homologacao', '-e', 'NODE_ENV=production'] : []),
  '--mount', `type=bind,source=${PROVA},target=/prova`, '-w', '/prova/app', IMAGEM, ...args]);

function atualizarSnapshot() {
  fs.mkdirSync(APP, { recursive: true });
  const raizReal = fs.realpathSync(RAIZ);
  const provaReal = fs.realpathSync(PROVA);
  const appReal = fs.realpathSync(APP);
  assert.ok(provaReal.startsWith(raizReal + path.sep));
  assert.ok(appReal.startsWith(provaReal + path.sep));
  for (const nome of ['src', 'api', 'netlify']) {
    const alvo = path.resolve(APP, nome);
    assert.ok(alvo.startsWith(path.resolve(PROVA) + path.sep));
    if (fs.existsSync(alvo)) assert.ok(fs.realpathSync(alvo).startsWith(appReal + path.sep));
    // Somente três árvores autorizadas dentro do stage; nunca workspace/env.
    fs.rmSync(alvo, { recursive: true, force: true });
    fs.cpSync(path.join(RAIZ, nome), alvo, { recursive: true });
  }
  for (const nome of ['package.json', 'package-lock.json', 'netlify.toml']) fs.copyFileSync(path.join(RAIZ, nome), path.join(APP, nome));
  const copiados = ['src', 'api', 'netlify'].flatMap(p => arquivos(path.join(APP, p)).map(a => p + '/' + a));
  assert.deepEqual(copiados.filter(proibido), []);
  gravar(path.join(PROVA, 'snapshot.json'), Object.fromEntries([...copiados, 'package.json', 'package-lock.json', 'netlify.toml']
    .map(p => [p, sha(fs.readFileSync(path.join(APP, p)))])));
  fs.copyFileSync(fileURLToPath(import.meta.url), path.join(PROVA, 'harness.mjs'));
}

function extrairZip(zip, destino) {
  const b = fs.readFileSync(zip);
  let eocd = b.length - 22;
  while (eocd >= Math.max(0, b.length - 65558) && b.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  assert.ok(eocd >= 0, 'ZIP sem diretório central');
  const n = b.readUInt16LE(eocd + 10);
  let offset = b.readUInt32LE(eocd + 16);
  const entradas = [];
  for (let i = 0; i < n; i++) {
    assert.equal(b.readUInt32LE(offset), 0x02014b50);
    const metodo = b.readUInt16LE(offset + 10), comprimido = b.readUInt32LE(offset + 20), tamanho = b.readUInt32LE(offset + 24);
    const tamNome = b.readUInt16LE(offset + 28), extra = b.readUInt16LE(offset + 30), comentario = b.readUInt16LE(offset + 32);
    const nome = b.subarray(offset + 46, offset + 46 + tamNome).toString('utf8');
    const local = b.readUInt32LE(offset + 42);
    offset += 46 + tamNome + extra + comentario;
    const alvo = path.resolve(destino, nome);
    assert.ok(alvo.startsWith(path.resolve(destino) + path.sep), `ZIP traversal: ${nome}`);
    if (nome.endsWith('/')) continue;
    assert.equal(b.readUInt32LE(local), 0x04034b50);
    const inicio = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const bytes = b.subarray(inicio, inicio + comprimido);
    assert.ok([0, 8].includes(metodo));
    const dados = metodo === 8 ? inflateRawSync(bytes) : bytes;
    assert.equal(dados.length, tamanho);
    fs.mkdirSync(path.dirname(alvo), { recursive: true }); fs.writeFileSync(alvo, dados);
    entradas.push({ nome, bytes: tamanho, sha256: sha(dados) });
  }
  return entradas;
}

async function empacotarLinux() {
  process.chdir(APP);
  const requireTool = createRequire(path.join(PROVA, 'tooling', 'package.json'));
  const { resolveConfig } = await import(pathToFileURL(requireTool.resolve('@netlify/config')));
  const { zipFunctions } = await import(pathToFileURL(requireTool.resolve('@netlify/zip-it-and-ship-it')));
  const r = await resolveConfig({ cwd: APP, repositoryRoot: APP, config: path.join(APP, 'netlify.toml'), offline: true });
  const c = r.config;
  assert.equal(c.build.publish, path.join(APP, 'src', 'web'));
  assert.equal(c.functionsDirectory, path.join(APP, 'netlify', 'functions'));
  const cfg = Object.fromEntries(Object.entries(c.functions).map(([chave, v]) => [chave,
    { nodeBundler: v.node_bundler, includedFiles: v.included_files, nodeVersion: '22' }]));
  const funcoes = await zipFunctions(c.functionsDirectory, path.join(PROVA, 'dist'), {
    basePath: APP, repositoryRoot: APP, config: cfg, manifest: path.join(PROVA, 'manifest.json'), parallelLimit: 1,
  });
  assert.equal(funcoes.length, 1);
  assert.equal(funcoes[0].name, 'yfinnance');
  assert.equal(funcoes[0].runtimeAPIVersion, 2);
  assert.equal(funcoes[0].runtimeVersion, 'nodejs22.x');
  assert.deepEqual(funcoes[0].routes.map(r => r.pattern).sort(), ['/api', '/api/*']);
  const extraido = path.resolve(PROVA, 'extraido');
  assert.ok(extraido.startsWith(path.resolve(PROVA) + path.sep));
  fs.rmSync(extraido, { recursive: true, force: true });
  const entradas = extrairZip(funcoes[0].path, extraido);
  const nomes = entradas.map(e => e.nome);
  assert.deepEqual(nomes.filter(proibido), []);
  for (const esperado of ['src/migrations-pg/registro/009-solicitacoes-direitos.sql',
    'src/migrations-pg/registro/010-cobranca-riscos.sql',
    'src/migrations-pg/tenant/001-inicial.sql', 'src/migrations-pg/bootstrap/004-armazenamento-cifrado-v1.sql',
    'node_modules/tesseract.js/src/worker-script/node/index.js', 'node_modules/tesseract.js-core/tesseract-core.wasm',
    'node_modules/@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz',
    'node_modules/@napi-rs/canvas-linux-x64-gnu/skia.linux-x64-gnu.node']) {
    assert.ok(nomes.some(n => n === esperado || n.endsWith('/' + esperado)), `ausente: ${esperado}`);
  }
  assert.ok(nomes.includes('package.json'));
  const segredos = [];
  for (const e of entradas.filter(e => /\.(?:mjs|js|json|toml|sql|txt)$/.test(e.nome))) {
    if (/(?:sk|rk)_live_[A-Za-z0-9]{20,}|whsec_[A-Za-z0-9]{32,}|-----BEGIN (?:RSA )?PRIVATE KEY-----\s*\n/.test(fs.readFileSync(path.join(PROVA, 'extraido', e.nome), 'utf8'))) segredos.push(e.nome);
  }
  assert.deepEqual(segredos, []);
  const publicos = arquivos(c.build.publish);
  assert.deepEqual(publicos.filter(p => proibido(p) || /(^|\/)(api|core|migrations-pg|integracoes|node_modules)\//.test(p) || /\.(mjs|sql|node|wasm)$/.test(p)), []);
  const resumo = { criado_em: new Date().toISOString(), imagem: IMAGEM, node: process.version,
    ferramentas: { config: '25.8.1', zipItAndShipIt: '16.7.0' }, configuracao: { publish: c.build.publish, functions: c.functions, headers: c.headers },
    funcoes, manifest: json(path.join(PROVA, 'manifest.json')), zip: { bytes: fs.statSync(funcoes[0].path).size,
      sha256: sha(fs.readFileSync(funcoes[0].path)), arquivos: entradas.length, bytesExtraidos: entradas.reduce((s, e) => s + e.bytes, 0), segredos },
    snapshot: json(path.join(PROVA, 'snapshot.json')), publicos, entradas };
  gravar(path.join(PROVA, 'pacote.json'), resumo);
  console.log(JSON.stringify({ funcoes: funcoes.map(f => ({ nome: f.name, bundler: f.bundler,
    motivo: f.bundlerReason, runtime: f.runtimeVersion, api: f.runtimeAPIVersion, rotas: f.routes })), zip: resumo.zip, publicos: publicos.length }));
}

function pdfImagem(jpeg, largura, altura) {
  const conteudo = Buffer.from(`q ${largura} 0 0 ${altura} 0 0 cm /Im0 Do Q`);
  const objetos = [Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'), Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${largura} ${altura}] /Resources << /XObject << /Im0 5 0 R >> >> /Contents 4 0 R >>`),
    Buffer.concat([Buffer.from(`<< /Length ${conteudo.length} >>\nstream\n`), conteudo, Buffer.from('\nendstream')]),
    Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${largura} /Height ${altura} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`), jpeg, Buffer.from('\nendstream')])];
  const partes = [Buffer.from('%PDF-1.4\n')], offsets = [0];
  for (const [i, o] of objetos.entries()) { offsets.push(Buffer.concat(partes).length); partes.push(Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from('\nendobj\n')); }
  const xref = Buffer.concat(partes).length;
  partes.push(Buffer.from(`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
  return Buffer.concat(partes);
}
async function criarAmostras() {
  const { createCanvas } = await import('@napi-rs/canvas');
  const canvas = createCanvas(1400, 430), g = canvas.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 1400, 430); g.fillStyle = '#000'; g.font = '52px Arial';
  for (const [i, texto] of ['COMPROVANTE SINTETICO', 'PADARIA TESTE', 'DATA 07/12/2026', 'TOTAL R$ 28,70'].entries()) g.fillText(texto, 60, 80 + 90 * i);
  const dir = path.join(PROVA, 'amostras'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'sintetico.png'), canvas.toBuffer('image/png'));
  fs.writeFileSync(path.join(dir, 'digitalizado.pdf'), pdfImagem(canvas.toBuffer('image/jpeg'), 1400, 430));
}
async function usarOffline({ somenteImportar = false } = {}) {
  assert.equal(process.platform, 'linux');
  const resumo = json(path.join(PROVA, 'pacote.json'));
  const nomes = resumo.entradas.map(e => e.nome);
  const achar = sufixo => path.join(PROVA, 'extraido', nomes.find(n => n === sufixo || n.endsWith('/' + sufixo)) ?? assert.fail(sufixo));
  const modulo = await import(pathToFileURL(achar('netlify/functions/yfinnance.mjs')));
  assert.equal(process.env.NETLIFY, undefined, 'a prova não deve semear marcadores reservados de build');
  assert.equal(process.env.CONTEXT, undefined, 'o contexto deve vir da plataforma, não de env reservado');
  const resposta = await modulo.default(new Request('https://pacote.exemplo.invalid/api/saude'), {
    deploy: { context: 'deploy-preview' },
  });
  assert.equal(process.env.NETLIFY, 'true');
  assert.equal(process.env.CONTEXT, 'deploy-preview');
  assert.equal(resposta.status, 503);
  const corpo = await resposta.text();
  if (somenteImportar) {
    resumo.importacaoOffline = { rede: 'docker --network none', status: resposta.status, corpo };
    gravar(path.join(PROVA, 'pacote.json'), resumo);
    console.log(JSON.stringify(resumo.importacaoOffline));
    return;
  }
  const probe = await import(pathToFileURL(achar('src/integracoes/ocr.mjs')));
  const dirs = await import(pathToFileURL(achar('src/core/migracoes.mjs')));
  const migrations = {};
  for (const [tipo, dir] of [['tenant', dirs.DIR_MIGRATIONS_TENANT], ['registro', dirs.DIR_MIGRATIONS_REGISTRO], ['bootstrap', dirs.DIR_MIGRATIONS_BOOTSTRAP]]) {
    migrations[tipo] = fs.readdirSync(dir).filter(p => p.endsWith('.sql')).length;
    assert.ok(migrations[tipo] > 0);
  }
  assert.ok(fs.existsSync(path.join(dirs.DIR_MIGRATIONS_REGISTRO, '009-solicitacoes-direitos.sql')));
  assert.ok(fs.existsSync(path.join(dirs.DIR_MIGRATIONS_REGISTRO, '010-cobranca-riscos.sql')));
  const semTexto = await probe.lerTextoPdf(fs.readFileSync(path.join(PROVA, 'amostras', 'digitalizado.pdf')));
  assert.ok(semTexto.paginas.length > 0 && semTexto.paginas.every(p => p.linhas.length === 0), 'PDF de OCR não deve conter texto embutido');
  const ocr = {};
  for (const [nome, pdf] of [['sintetico.png', false], ['digitalizado.pdf', true]]) {
    const inicio = performance.now();
    const r = await probe.lerOCR(fs.readFileSync(path.join(PROVA, 'amostras', nome)), { pdf });
    assert.match(r.texto, /PADARIA/i, `OCR vazio/incorreto de ${nome}: ${r.texto}`);
    assert.match(r.texto, /28[,.]70/);
    ocr[nome] = { texto: r.texto, ms: performance.now() - inicio };
  }
  resumo.offline = { rede: 'docker --network none', handler: { status: resposta.status, corpo },
    modulosOriginais: true, migrations, pdfSemTexto: true, ocr };
  gravar(path.join(PROVA, 'pacote.json'), resumo);
  console.log(JSON.stringify(resumo.offline));
}

if (process.argv[2] === '--linux-pack') await empacotarLinux();
else if (process.argv[2] === '--linux-offline') await usarOffline();
else if (process.argv[2] === '--linux-import') await usarOffline({ somenteImportar: true });
else if (process.argv[2] === '--linux-red-import') {
  const dir = path.join(PROVA, 'extraido-nft-falhou');
  extrairZip(path.join(PROVA, 'nft-falhou.zip'), dir);
  await assert.rejects(() => import(pathToFileURL(path.join(dir, 'netlify/functions/yfinnance.mjs'))), e => {
    assert.equal(e.code, 'ENOENT');
    assert.match(e.path, /netlify\/web\/fontes$/);
    console.log(JSON.stringify({ estado: 'falha de importação reproduzida', code: e.code, path: e.path, stack: e.stack }));
    return true;
  });
}
else {
  const fase = process.argv[2] ?? '--tudo';
  assert.ok(['--tudo', '--preparar', '--empacotar', '--importar', '--usar-offline', '--reproduzir-falha'].includes(fase), 'fase desconhecida');
  await executar('docker', ['image', 'inspect', IMAGEM, '--format', '{{.Id}}']);
  if (['--preparar', '--tudo'].includes(fase)) {
    atualizarSnapshot(); fs.mkdirSync(path.join(PROVA, 'tooling'), { recursive: true });
    await docker(['sh', '-lc', 'npm ci --no-audit --no-fund && cd /prova/tooling && npm install --no-audit --no-fund --save-exact @netlify/zip-it-and-ship-it@16.7.0 @netlify/config@25.8.1']);
  }
  if (['--empacotar', '--tudo'].includes(fase)) { atualizarSnapshot(); await docker(['node', '/prova/harness.mjs', '--linux-pack'], true); }
  if (fase === '--importar') {
    fs.copyFileSync(fileURLToPath(import.meta.url), path.join(PROVA, 'harness.mjs'));
    await docker(['node', '/prova/harness.mjs', '--linux-import'], true);
  }
  if (fase === '--reproduzir-falha') {
    fs.copyFileSync(fileURLToPath(import.meta.url), path.join(PROVA, 'harness.mjs'));
    await docker(['node', '/prova/harness.mjs', '--linux-red-import'], true);
  }
  if (['--usar-offline', '--tudo'].includes(fase)) {
    await criarAmostras(); fs.copyFileSync(fileURLToPath(import.meta.url), path.join(PROVA, 'harness.mjs'));
    await docker(['node', '/prova/harness.mjs', '--linux-offline'], true);
  }
}
