#!/usr/bin/env node
/**
 * restaurar-tenant.mjs — devolve o banco de UM assinante a um backup dele.
 *
 * Uso:
 *   node src/ferramentas/restaurar-tenant.mjs <tenant> <arquivo.sql>
 *
 * ⛔ RODE COM O SERVIÇO PARADO. A restauração troca o arquivo principal e apaga
 * o `-wal`/`-shm` do banco antigo; um processo que estiver com aquele banco
 * aberto continuaria enxergando páginas que deixaram de existir.
 *
 * ⛔ Ele recusa backup que não esteja no diretório DAQUELE assinante. Dois bancos
 * de assinante são indistinguíveis por dentro — mesmo schema, mesmo
 * `usuario_id = 1` —, então nenhuma inspeção do conteúdo separa os dois: o que
 * separa é o caminho.
 *
 * O estado atual NÃO é jogado fora: sai um `pre-restauracao-*.db` antes da
 * troca, no mesmo diretório, e o caminho dele é impresso.
 */
import process from 'node:process';
import path from 'node:path';
import { fechar as fecharPool } from '../core/conexao.mjs';
import { restaurarTenant } from '../manutencao.mjs';
import { carregarEnv } from '../core/env.mjs';
import * as log from '../core/log.mjs';

carregarEnv();

const [tenant, arquivo] = process.argv.slice(2).filter((a) => !a.startsWith('--'));

if (!tenant || !arquivo) {
  log.fatal('faltam argumentos', [
    'Uso: node src/ferramentas/restaurar-tenant.mjs <tenant> <arquivo.sql>',
    '',
    // ⛔ A guarda de pertencimento passou a ser de CONTEÚDO: o dump lógico diz
// de quem ele é na primeira linha. O arquivo pode estar em qualquer lugar.
    'O arquivo é um dump gerado por `npm run backup`; ele diz de quem é no cabeçalho.',
  ]);
  process.exit(2);
}

try {
  const dirBackups = process.env.YF_DIR_BACKUPS || path.join(process.cwd(), 'backups');
  const r = await restaurarTenant(tenant, arquivo, { dirBackups });
  log.info('restaurar', `assinante: ${r.tenant}`);
  log.info('restaurar', `de: ${r.backup}`);
  log.info('restaurar', `para: ${r.destino}`);
  log.info('restaurar', r.seguranca
    ? `o estado anterior ficou em ${path.basename(r.seguranca)}`
    : 'o estado anterior NÃO pôde ser copiado (provavelmente já estava ilegível)');
  log.info('restaurar', 'integridade do banco restaurado: ok');
} catch (e) {
  log.fatal('a restauração NÃO aconteceu', String(e?.message ?? e).split('\n'));
  process.exit(1);
}
