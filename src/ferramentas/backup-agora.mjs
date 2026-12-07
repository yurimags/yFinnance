#!/usr/bin/env node
/**
 * backup-agora.mjs — backup manual sob demanda, de UM assinante.
 *
 * ## ⛔ O QUE MUDOU, e a mudança é de natureza
 *
 * Antes ele copiava o `financas.db` do processo com `VACUUM INTO`, e funcionava
 * com o app aberto porque o WAL permite um segundo leitor.
 *
 * Agora ele escreve um **dump lógico** do schema de um assinante — a saída
 * alternativa enquanto `pg_dump` não existe no PATH (pré-voo P8). As três
 * limitações dele estão no cabeçalho de `core/backup.mjs`, e a que mais importa
 * aqui é a primeira: **o dump NÃO leva o DDL**. Restaurar exige um schema já
 * criado e migrado.
 *
 * ⛔ O ASSINANTE É OBRIGATÓRIO e não tem default. Enquanto havia um banco por
 * processo, `CAMINHO_BANCO_PADRAO` era inequívoco: existia UM banco. Com schema
 * por assinante, um default escolheria o banco de alguém — e quem roda um
 * backup sem dizer de quem quase nunca queria aquele.
 *
 * ⚠️ Continua funcionando com o app no ar: o dump roda dentro de uma transação,
 * que é o que faz dele um retrato coerente sem parar ninguém.
 */
import path from 'node:path';
import process from 'node:process';
import { criarBackup, rotacionar, exportarJson } from '../core/backup.mjs';
import { diretorioBackupsDoTenant } from '../core/diretorio-backup.mjs';
import { configuracaoDeChaves } from '../core/chaves-dados.mjs';
import { verificarIntegridade, fechar } from '../core/banco.mjs';
import { pendentes as migracoesPendentes, DIR_MIGRATIONS_TENANT } from '../core/migracoes.mjs';
import { fechar as fecharPool } from '../core/conexao.mjs';
import { carregarEnv } from '../core/env.mjs';
import { carimbo } from '../core/datas.mjs';
import { prepararTenant } from '../app.mjs';
import { schemaExiste } from '../core/esquemas.mjs';
import * as log from '../core/log.mjs';

carregarEnv();

const comJson = process.argv.includes('--json');
const tenant = process.argv.slice(2).find((a) => !a.startsWith('--'));

/**
 * Onde os dumps ficam. ⚠️ NÃO é mais um caminho derivado do banco: um schema não
 * tem diretório. É um diretório do OPERADOR, e por isso vem de ambiente com um
 * default relativo a quem rodou o comando.
 */
const RAIZ_BACKUPS = process.env.YF_DIR_BACKUPS || path.join(process.cwd(), 'backups');

if (!tenant) {
  log.fatal('Informe o assinante', [
    'Uso: npm run backup -- <tenant> [--json]',
    '',
    'Não há default: com um schema por assinante, escolher sozinho seria',
    'fazer backup do banco de alguém que você não nomeou.',
  ]);
  process.exit(1);
}

try {
  // Os arquivos antigos da raiz são preservados. Só o diretório deste
  // assinante participa da nova rotação; nada é movido ou purgado aqui.
  const DIR_BACKUPS = diretorioBackupsDoTenant(RAIZ_BACKUPS, tenant);
  // A rotina operacional nunca pode cair no dump legado sem cifra.
  configuracaoDeChaves({ obrigatoria: true });
  if (!(await schemaExiste(tenant))) {
    log.fatal('Não há schema para copiar', [
      `Não existe schema para o assinante "${tenant}".`,
      'Confira o identificador com `npm run assinantes:contar`.',
    ]);
    process.exit(1);
  }

  /**
   * ⛔ `aplicarMigrations: false`. Um backup NÃO migra.
   *
   * Migrar aqui faria o comando que existe para proteger o estado atual ser o
   * comando que o altera — e alteraria ANTES de haver cópia, que é a ordem
   * exatamente invertida.
   */
  const preparado = await prepararTenant(tenant, { aplicarMigrations: false, silencioso: true });
  const { db } = preparado;

  try {
    const integridade = await verificarIntegridade(db, {
      pendentes: await migracoesPendentes(db, DIR_MIGRATIONS_TENANT),
    });
    if (!integridade.ok) {
      log.fatal('O schema reprovou na verificação', [
        'Um backup tirado de um banco em estado suspeito propaga o problema. Nada foi gravado.',
        ...integridade.problemas.map((p) => `${p.tipo}: ${p.detalhe}`),
      ]);
      process.exitCode = 2;
    } else {
      log.info('integridade', `ok — ${preparado.schema} v${preparado.versaoSchema}`);

      const destino = await criarBackup(db, DIR_BACKUPS);
      const fs = await import('node:fs');
      const bytes = fs.statSync(destino).size;
      log.info('backup', `${path.basename(destino)} (${Math.ceil(bytes / 1024)} KB)`);

      if (comJson) {
        const alvo = path.join(DIR_BACKUPS, `export-${tenant}-${carimbo()}.json`);
        const r = await exportarJson(db, alvo);
        log.info('backup', `exportação JSON: ${path.basename(alvo)}`);
        for (const [t, n] of Object.entries(r.tabelas)) log.info('backup', `  ${t}: ${n} linha(s)`);
      }

      const rot = rotacionar(DIR_BACKUPS);
      if (rot.removidos.length) log.info('backup', `rotação removeu ${rot.removidos.length} arquivo(s) antigo(s)`);

      log.info('backup', 'concluído');
    }
  } finally {
    await fechar(db);
  }
} finally {
  await fecharPool();
}
