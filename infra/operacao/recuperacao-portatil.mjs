import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const FORMATO = 'yf-recuperacao-portatil-1';
const LIMITE = 1024 * 1024;
const AAD = Buffer.from(FORMATO);

function derivar(senha, sal) {
  if (typeof senha !== 'string' || senha.length < 24 || senha.length > 4096) {
    throw new Error('Use uma frase secreta de 24 a 4096 caracteres');
  }
  return scryptSync(senha, sal, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}

/** Cifra material em memória. Não consulta DPAPI, banco, ambiente ou rede. */
export function selarMaterial(material, senha) {
  const claro = Buffer.from(JSON.stringify(material), 'utf8');
  if (!material || typeof material !== 'object' || Array.isArray(material) || claro.length > LIMITE) {
    throw new Error('Material de recuperação inválido ou maior que 1 MiB');
  }
  const sal = randomBytes(16);
  const nonce = randomBytes(12);
  const chave = derivar(senha, sal);
  try {
    const cifra = createCipheriv('aes-256-gcm', chave, nonce);
    cifra.setAAD(AAD);
    const dados = Buffer.concat([cifra.update(claro), cifra.final()]);
    return {
      formato: FORMATO, kdf: 'scrypt-32768-8-1',
      sal: sal.toString('hex'), nonce: nonce.toString('hex'),
      tag: cifra.getAuthTag().toString('hex'), dados: dados.toString('base64'),
    };
  } finally {
    chave.fill(0);
    claro.fill(0);
  }
}

/** Reabre em qualquer plataforma com Node; o chamador não deve imprimir o resultado. */
export function abrirMaterial(pacote, senha) {
  if (!pacote || pacote.formato !== FORMATO || pacote.kdf !== 'scrypt-32768-8-1'
      || !/^[a-f0-9]{32}$/.test(pacote.sal ?? '')
      || !/^[a-f0-9]{24}$/.test(pacote.nonce ?? '')
      || !/^[a-f0-9]{32}$/.test(pacote.tag ?? '')
      || typeof pacote.dados !== 'string' || pacote.dados.length > Math.ceil(LIMITE / 3) * 4
      || pacote.dados.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(pacote.dados)) {
    throw new Error('Pacote de recuperação inválido');
  }
  const chave = derivar(senha, Buffer.from(pacote.sal, 'hex'));
  let claro;
  try {
    const cifra = createDecipheriv('aes-256-gcm', chave, Buffer.from(pacote.nonce, 'hex'));
    cifra.setAAD(AAD);
    cifra.setAuthTag(Buffer.from(pacote.tag, 'hex'));
    claro = Buffer.concat([cifra.update(Buffer.from(pacote.dados, 'base64')), cifra.final()]);
    return JSON.parse(claro.toString('utf8'));
  } finally {
    chave.fill(0);
    claro?.fill(0);
  }
}

async function executar() {
  const [modo, arquivo, ...extras] = process.argv.slice(2);
  if (!['selar', 'validar'].includes(modo) || !arquivo || extras.length) {
    throw new Error('Uso: node infra/operacao/recuperacao-portatil.mjs selar|validar <arquivo>; senha e material somente via stdin JSON');
  }
  let entrada = '';
  for await (const parte of process.stdin) {
    entrada += parte;
    if (Buffer.byteLength(entrada) > 2 * LIMITE) throw new Error('Entrada maior que o limite');
  }
  const { senha, material } = JSON.parse(entrada);
  entrada = '';
  if (modo === 'selar') {
    const pacote = selarMaterial(material, senha);
    // Verifica a abertura antes de persistir; nunca sobrescreve um resguardo.
    abrirMaterial(pacote, senha);
    fs.writeFileSync(arquivo, JSON.stringify(pacote), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  } else {
    if (fs.statSync(arquivo).size > 2 * LIMITE) throw new Error('Pacote maior que o limite');
    abrirMaterial(JSON.parse(fs.readFileSync(arquivo, 'utf8')), senha);
  }
  process.stdout.write(JSON.stringify({ ok: true, modo, formato: FORMATO }) + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  executar().catch(() => {
    // Exceções JSON/crypto/IO podem carregar entrada sensível. Mensagem fixa.
    process.stderr.write('Recuperação recusada: confira entrada, senha, integridade e destino exclusivo. Nenhum segredo foi exibido.\n');
    process.exitCode = 1;
  });
}
