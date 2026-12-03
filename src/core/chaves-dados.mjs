import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

const FORMATO_BACKUP = 'yf-backup-1';
const VAR_CHAVES = 'YF_CHAVES_DADOS';
const VAR_ATUAL = 'YF_VERSAO_CHAVE_DADOS';
const VAR_INDICE = 'YF_CHAVE_INDICES';

function chaveValida(valor) {
  return typeof valor === 'string' && /^[0-9a-f]{64}$/.test(valor);
}

export function configuracaoDeChaves({ obrigatoria = false, ambiente = process.env } = {}) {
  const texto = ambiente[VAR_CHAVES];
  const atual = ambiente[VAR_ATUAL];
  const indice = ambiente[VAR_INDICE];

  if (!texto && !atual && !indice && !obrigatoria) return null;
  let chaves;
  try {
    chaves = JSON.parse(texto);
  } catch {
    throw new Error(`Configuração inválida em ${VAR_CHAVES}`);
  }
  if (!chaves || Array.isArray(chaves) || typeof chaves !== 'object'
      || !Object.entries(chaves).every(([v, k]) => /^[1-9]\d{0,4}$/.test(v) && chaveValida(k))
      || !Object.hasOwn(chaves, atual) || !chaveValida(indice)
      || Object.values(chaves).includes(indice)) {
    throw new Error('Configuração de chaves de dados incompleta ou inválida');
  }
  return { chaves, atual, indice };
}

function chaveDeBackup(chaves, versao) {
  const chave = Object.hasOwn(chaves, versao) ? chaves[versao] : null;
  if (!chave) throw new Error('Versão da chave de backup indisponível');
  return Buffer.from(hkdfSync('sha256', Buffer.from(chave, 'hex'), '', 'yfinnance:backup:1', 32));
}

export function cifrarBackup(sql, schema, configuracao = configuracaoDeChaves({ obrigatoria: true })) {
  const { chaves, atual } = configuracao;
  const nonce = randomBytes(12);
  const cifra = createCipheriv('aes-256-gcm', chaveDeBackup(chaves, atual), nonce);
  cifra.setAAD(Buffer.from(JSON.stringify([FORMATO_BACKUP, schema, atual])));
  const dados = Buffer.concat([cifra.update(sql, 'utf8'), cifra.final()]);
  return JSON.stringify({
    formato: FORMATO_BACKUP,
    schema,
    versao: atual,
    nonce: nonce.toString('hex'),
    tag: cifra.getAuthTag().toString('hex'),
    dados: dados.toString('base64'),
  });
}

export function abrirBackup(texto, schema, configuracao = null) {
  // Compatibilidade com as cópias SQL geradas antes da proteção por chave.
  if (!texto.trimStart().startsWith('{')) return texto;
  const envelope = JSON.parse(texto);
  const { formato, versao, nonce, tag, dados } = envelope;
  if (formato !== FORMATO_BACKUP || schema !== envelope.schema
      || typeof versao !== 'string' || !/^[1-9]\d{0,4}$/.test(versao)
      || typeof nonce !== 'string' || !/^[0-9a-f]{24}$/.test(nonce)
      || typeof tag !== 'string' || !/^[0-9a-f]{32}$/.test(tag)
      || typeof dados !== 'string') {
    throw new Error('Backup cifrado inválido ou de outro schema');
  }
  const chaves = (configuracao ?? configuracaoDeChaves({ obrigatoria: true })).chaves;
  const cifra = createDecipheriv('aes-256-gcm', chaveDeBackup(chaves, versao), Buffer.from(nonce, 'hex'));
  cifra.setAAD(Buffer.from(JSON.stringify([formato, schema, versao])));
  cifra.setAuthTag(Buffer.from(tag, 'hex'));
  return Buffer.concat([cifra.update(Buffer.from(dados, 'base64')), cifra.final()]).toString('utf8');
}
