#!/usr/bin/env node
/**
 * migrar-frota.mjs — aplica as migrations em TODOS os assinantes, de uma vez.
 *
 * É o comando que se roda no deploy, antes de o app novo servir tráfego. Sem
 * ele, uma migration nova entra em produção na PRIMEIRA REQUISIÇÃO DE CADA
 * CLIENTE, uma por vez, e a primeira que falhar só aparece quando aquela pessoa
 * reclamar.
 *
 * Uso:
 *   YF_DIR_DADOS=/dados node src/ferramentas/migrar-frota.mjs [--json]
 *
 * Saída (exit code), e cada um significa uma coisa diferente de propósito:
 *   0  todos migraram
 *   1  pelo menos um falhou — o relatório nomeia quais
 *   3  NENHUM assinante encontrado. Não é sucesso: na esmagadora maioria das
 *      vezes, em produção, isso é `YF_DIR_DADOS` apontando para o volume errado.
 *
 * ⚠️ Ele NÃO para o servidor. Rodar com o app no ar é seguro para o SQLite (WAL
 * mais `busy_timeout`), mas uma migration que reescreve tabela grande vai
 * disputar lock com quem estiver usando. O lugar dele é entre "derrubou o
 * container antigo" e "subiu o novo".
 */
import process from 'node:process';
import { DIR_DADOS } from '../app.mjs';
import { migrarTenants } from '../manutencao.mjs';
import { carregarEnv } from '../core/env.mjs';
import * as log from '../core/log.mjs';

carregarEnv();

const comJson = process.argv.includes('--json');

const relatorio = migrarTenants(DIR_DADOS, { silencioso: comJson });

if (comJson) {
  process.stdout.write(`${JSON.stringify(relatorio, null, 2)}\n`);
} else {
  log.info('frota', `dados: ${relatorio.dirDados}`);
  log.info('frota', `assinantes: ${relatorio.total} · migrados: ${relatorio.migrados} · falharam: ${relatorio.falharam}`);
  for (const t of relatorio.tenants.filter((x) => x.erro)) log.erro('frota', `${t.tenant}: ${t.erro}`);
  if (relatorio.motivo) log.aviso('frota', relatorio.motivo);
}

if (relatorio.vazio) process.exit(3);
process.exit(relatorio.ok ? 0 : 1);
