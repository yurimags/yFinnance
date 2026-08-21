#!/usr/bin/env node
/**
 * contar-assinantes.mjs — quantos são, por estado, sem abrir o banco na mão.
 *
 * Até a Fase E, responder *"quantos clientes ativos eu tenho?"* exigia `sqlite3`
 * contra `assinantes.db` em produção (ADR-0045 §5). O custo disso não é o
 * incômodo: é que a resposta passava por um caminho sem teste, digitado sob
 * pressão, num arquivo que o app está usando.
 *
 * Uso:
 *   node src/ferramentas/contar-assinantes.mjs [--json]
 *
 * ⛔ SÓ LÊ. Não apaga, não migra, não escreve — é o único comando de operação
 * deste app do qual isso é verdade, e por isso não tem modo seco nem `--aplicar`.
 *
 * ⛔ NÃO é rota HTTP, por decisão registrada no ADR-0047 §2. Ver o cabeçalho de
 * `contarAssinantes`.
 *
 * Saída (exit code):
 *   0  contou
 *   3  NENHUM assinante no registro — como em `migrar:frota` e `retencao:varrer`
 *
 * ⚠️ Nenhum e-mail sai daqui, nem em `--json`. Ver a regra 15 e `ADR-0045 §3`.
 */
import process from 'node:process';
import { fechar as fecharPool } from '../core/conexao.mjs';
import { contarAssinantes } from '../manutencao.mjs';
import { carregarEnv } from '../core/env.mjs';
import * as log from '../core/log.mjs';

carregarEnv();

const comJson = process.argv.includes('--json');
const r = await contarAssinantes();

if (comJson) {
  process.stdout.write(`${JSON.stringify(r, null, 2)}\n`);
} else {
  log.info('frota', `dados: ${r.dirDados}`);
  log.info('frota', `assinantes: ${r.total}`);
  for (const [estado, n] of Object.entries(r.porEstado)) log.info('frota', `  ${estado}: ${n}`);
  log.info('frota', `com acesso: ${r.comAcesso} (dos quais ${r.emGraca} em graça)`);
  log.info('frota', `em retenção: ${r.emRetencao} · retenção VENCIDA: ${r.retencaoVencida}`);
  if (r.retencaoVencida > 0) log.aviso('frota', `${r.retencaoVencida} assinante(s) deveriam ter sido apagados; rode retencao:varrer`);
  if (r.semEsquema.length) log.info('frota', `sem diretório (pagou e não apareceu ainda): ${r.semEsquema.length}`);
  if (r.esquemasOrfaos.length) {
    log.erro('frota', `SCHEMA ÓRFÃO (dado de cliente sem linha no registro): ${r.esquemasOrfaos.join(', ')}`);
  }
}


// ⛔ O pool é módulo-global e mantém o processo VIVO. Sem fechá-lo, o comando
// imprime tudo e não sai — e um cron que acumula processos pendurados é uma
// falha que só aparece dias depois, como memória que não volta.
await fecharPool();
process.exit(r.total === 0 ? 3 : 0);
