/**
 * app.mjs — montagem da aplicação, sem nada de CLI.
 *
 * Existe separado de `servidor.mjs` porque tem dois consumidores reais: o
 * bootstrap de produção e a suíte de testes de segurança, que precisa subir um
 * servidor de verdade numa porta efêmera.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrir, verificarIntegridade, fechar } from './core/db.mjs';
import { migrar, versaoDoSchema } from './core/migracoes.mjs';
import { backupAutomatico, garantirDiretorio } from './core/backup.mjs';
import { criarManipulador } from './http/rotas.mjs';
import { gerarToken } from './http/seguranca.mjs';
import { verificar as verificarInvariantes } from './dominio/invariantes.mjs';
import * as log from './core/log.mjs';

export const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DIR_MIGRATIONS = path.join(RAIZ, 'src', 'migrations');
export const CAMINHO_BANCO_PADRAO = path.join(RAIZ, 'dados', 'financas.db');
export const DIR_BACKUPS_PADRAO = path.join(RAIZ, 'dados', 'backups');
export const DIR_IMPORTAR_PADRAO = path.join(RAIZ, 'importar');
// Fotos de comprovante que chegam pelo assistente. Ficam no disco, fora do
// .db: o backup automático copia o banco inteiro a cada 24 h, e imagem dentro
// dele multiplicaria o tamanho de cada cópia.
export const DIR_ANEXOS_PADRAO = path.join(RAIZ, 'dados', 'anexos');

export class ErroDeIntegridade extends Error {
  constructor(problemas) {
    super('o banco falhou na verificação de integridade');
    this.name = 'ErroDeIntegridade';
    this.problemas = problemas;
  }
}

/**
 * Abre o banco, verifica integridade, aplica migrations pendentes e faz o
 * backup automático de 24 h. Aborta em vez de seguir com banco suspeito.
 */
export function prepararBanco({
  caminhoBanco = CAMINHO_BANCO_PADRAO,
  dirBackups = DIR_BACKUPS_PADRAO,
  dirMigrations = DIR_MIGRATIONS,
  dirImportar = DIR_IMPORTAR_PADRAO,
  dirAnexos = DIR_ANEXOS_PADRAO,
  comBackupAutomatico = true,
  silencioso = false,
} = {}) {
  const emMemoria = caminhoBanco === ':memory:';
  if (!emMemoria) garantirDiretorio(path.dirname(caminhoBanco));
  garantirDiretorio(dirBackups);
  garantirDiretorio(dirImportar);
  garantirDiretorio(dirAnexos);

  const db = abrir(caminhoBanco);

  // Secao 4.4: integridade ANTES de qualquer escrita. Falhou, não sobe.
  const integridade = verificarIntegridade(db);
  if (!integridade.ok) {
    fechar(db);
    throw new ErroDeIntegridade(integridade.problemas);
  }

  const resultadoMigracao = migrar(db, dirMigrations, {
    dirBackups,
    aoAplicar: (nome, ms) => {
      if (!silencioso) log.info('migracoes', `aplicada ${nome} (${ms}ms)`);
    },
  });

  let backup = { criado: false, motivo: 'desativado' };
  if (comBackupAutomatico && !emMemoria) {
    backup = backupAutomatico(db, dirBackups);
    if (!silencioso && backup.criado) {
      log.info('backup', `automático: ${path.basename(backup.caminho)} (${backup.motivo})`);
      if (backup.removidos?.length) log.info('backup', `rotação removeu ${backup.removidos.length} arquivo(s)`);
    }
  }

  try {
    db.prepare('UPDATE _saude SET ultima_abertura = ? WHERE id = 1').run(new Date().toISOString());
  } catch {
    // Banco recém-criado por uma migration futura que ainda não tem _saude.
  }

  return {
    db,
    caminhoBanco,
    dirBackups,
    dirImportar,
    dirAnexos,
    versaoSchema: versaoDoSchema(db),
    migracoesAplicadas: resultadoMigracao.aplicadas,
    backupPreMigracao: resultadoMigracao.backup,
    ultimoBackupAutomatico: backup.criado ? path.basename(backup.caminho) : null,
  };
}

export function criarServidor(preparado, { token = gerarToken(), porta = 0 } = {}) {
  const ctx = {
    db: preparado.db,
    caminhoBanco: preparado.caminhoBanco,
    dirBackups: preparado.dirBackups,
    dirImportar: preparado.dirImportar,
    dirAnexos: preparado.dirAnexos,
    // As invariantes de REGRA (soma de parcelas, pagamento fora do resultado,
    // fatura no mês certo). O `integrity_check` do SQLite cuida do arquivo;
    // estas cuidam do significado. Ver `dominio/invariantes.mjs`.
    invariantes: verificarInvariantes,
    ultimoBackupAutomatico: preparado.ultimoBackupAutomatico,
    iniciadoEm: new Date().toISOString(),
    token,
    porta,
  };
  const servidor = http.createServer(criarManipulador(ctx));
  return { servidor, ctx };
}

/**
 * Restrição 2.2: escuta EXCLUSIVAMENTE em 127.0.0.1. Nunca 0.0.0.0, nunca IP
 * de rede local — é requisito de segurança e também evita o prompt de firewall
 * do Windows.
 */
export const ENDERECO = '127.0.0.1';

export function escutar(servidor, porta) {
  return new Promise((resolve, reject) => {
    const aoErrar = (e) => {
      servidor.off('listening', aoOuvir);
      reject(e);
    };
    const aoOuvir = () => {
      servidor.off('error', aoErrar);
      resolve(servidor.address().port);
    };
    servidor.once('error', aoErrar);
    servidor.once('listening', aoOuvir);
    servidor.listen(porta, ENDERECO);
  });
}

/** Tenta a faixa de portas e devolve a primeira livre. */
export async function escutarNaFaixa(servidor, inicio, fim) {
  for (let p = inicio; p <= fim; p++) {
    try {
      return await escutar(servidor, p);
    } catch (e) {
      if (e.code !== 'EADDRINUSE') throw e;
    }
  }
  const erro = new Error(`nenhuma porta livre entre ${inicio} e ${fim}`);
  erro.code = 'SEM_PORTA';
  throw erro;
}

/** Healthcheck contra o próprio servidor, pelo loopback. */
export function verificarSaude(porta, { tentativas = 40, intervaloMs = 100 } = {}) {
  return new Promise((resolve, reject) => {
    let restantes = tentativas;
    const tentar = () => {
      const req = http.request(
        { host: ENDERECO, port: porta, path: '/api/saude', method: 'GET', headers: { Host: `127.0.0.1:${porta}` } },
        (res) => {
          res.resume();
          if (res.statusCode === 200) return resolve(true);
          repetir(new Error(`healthcheck respondeu ${res.statusCode}`));
        },
      );
      req.on('error', repetir);
      req.end();
    };
    const repetir = (e) => {
      restantes -= 1;
      if (restantes <= 0) return reject(e);
      setTimeout(tentar, intervaloMs);
    };
    tentar();
  });
}

export function fecharTudo(servidor, db) {
  return new Promise((resolve) => {
    servidor.close(() => {
      try {
        fechar(db);
      } catch {
        // já fechado
      }
      resolve();
    });
    servidor.closeAllConnections?.();
  });
}

export function lerVersaoDoPacote() {
  try {
    return JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8')).version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}
