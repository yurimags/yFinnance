#!/usr/bin/env node
/**
 * backup-agora.mjs — backup manual sob demanda, sem passar pelo servidor.
 *
 * Funciona com o app aberto ou fechado: o WAL permite um segundo leitor, e
 * `VACUUM INTO` copia um snapshot consistente.
 */
import path from 'node:path';
import fs from 'node:fs';
import { abrir, verificarIntegridade, fechar } from '../core/db.mjs';
import { criarBackup, rotacionar, exportarJson } from '../core/backup.mjs';
import { carimbo } from '../core/datas.mjs';
import { CAMINHO_BANCO_PADRAO, DIR_BACKUPS_PADRAO } from '../app.mjs';
import * as log from '../core/log.mjs';

const comJson = process.argv.includes('--json');

if (!fs.existsSync(CAMINHO_BANCO_PADRAO)) {
  log.fatal('Nao ha banco para copiar', [
    `Esperava encontrar: ${CAMINHO_BANCO_PADRAO}`,
    'Rode iniciar.bat pelo menos uma vez antes de pedir um backup.',
  ]);
  process.exit(1);
}

const db = abrir(CAMINHO_BANCO_PADRAO, { somenteLeitura: false });

const integridade = verificarIntegridade(db);
if (!integridade.ok) {
  log.fatal('O banco reprovou na verificacao de integridade', [
    'Um backup de banco corrompido propaga a corrupcao. Nada foi gravado.',
    ...integridade.problemas.map((p) => `${p.tipo}: ${p.detalhe}`),
  ]);
  fechar(db);
  process.exit(2);
}
log.info('integridade', 'ok');

const destino = criarBackup(db, DIR_BACKUPS_PADRAO);
const bytes = fs.statSync(destino).size;
log.info('backup', `${path.basename(destino)} (${Math.ceil(bytes / 1024)} KB)`);

if (comJson) {
  const alvo = path.join(DIR_BACKUPS_PADRAO, `export-${carimbo()}.json`);
  const r = exportarJson(db, alvo);
  log.info('backup', `exportacao JSON: ${path.basename(alvo)}`);
  for (const [t, n] of Object.entries(r.tabelas)) log.info('backup', `  ${t}: ${n} linha(s)`);
}

const rot = rotacionar(DIR_BACKUPS_PADRAO);
if (rot.removidos.length) log.info('backup', `rotacao removeu ${rot.removidos.length} arquivo(s) antigo(s)`);

fechar(db);
log.info('backup', 'concluido');
