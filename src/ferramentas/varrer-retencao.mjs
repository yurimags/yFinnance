#!/usr/bin/env node
/**
 * varrer-retencao.mjs — apaga os assinantes cuja retenção de 90 dias VENCEU.
 *
 * ⛔ ESTE É O COMANDO MAIS DESTRUTIVO DESTE APP depois de `restaurar:tenant`, e
 * o único que destrói dado de VÁRIOS clientes numa chamada. Leia o cabeçalho de
 * `varrerRetencao` em `src/manutencao.mjs` antes de rodá-lo com `--aplicar`.
 *
 * Uso:
 *   node src/ferramentas/varrer-retencao.mjs            # SECO
 *   node src/ferramentas/varrer-retencao.mjs --aplicar  # APAGA
 *   … --json
 *
 * ⛔ O DEFAULT É SECO, e não é conveniência: é a decisão do ADR-0046 §2. Um
 * comando cujo primeiro efeito é apagar o banco de um cliente não pode fazê-lo
 * para quem digitou o nome dele sem argumento nenhum — e "sem argumento nenhum" é
 * exatamente o que se digita ao explorar um comando desconhecido em produção.
 *
 * Saída (exit code), e cada um significa uma coisa diferente de propósito:
 *   0  nada a fazer, ou tudo o que venceu foi apagado
 *   1  pelo menos um falhou — o relatório nomeia quais
 *   2  modo SECO com assinante vencido na lista. Não é erro e não é sucesso: é
 *      "há trabalho pendente e eu não o fiz". Um 0 aqui faria um `&&` de deploy
 *      seguir como se a retenção estivesse cumprida, quando ela só foi ensaiada
 *   3  NENHUM assinante no registro. Como em `migrar:frota`, em produção isso é
 *      quase sempre `DATABASE_URL` apontando para o banco errado
 *
 * ⚠️ NÃO agenda nada. Não há agendador neste app (ADR-0047 §1): quem chama este
 * comando é o cron do host, e a decisão de ser assim está escrita lá.
 */
import process from 'node:process';
import { fechar as fecharPool } from '../core/conexao.mjs';
import { varrerRetencao } from '../manutencao.mjs';
import { carregarEnv } from '../core/env.mjs';
import * as log from '../core/log.mjs';

carregarEnv();

const comJson = process.argv.includes('--json');
const aplicar = process.argv.includes('--aplicar');

/**
 * ⛔ O MODO É ANUNCIADO ANTES DE ABRIR O BANCO (AUD-001).
 *
 * Ele saía depois da varredura, junto do resumo. Duas consequências: quem
 * opera só descobria em que modo estava depois de o estrago estar feito, e o
 * teste da travessia da flag pelo npm precisava deixar a varredura RODAR para
 * ler a linha, com `--aplicar`, contra o banco do `.env`.
 *
 * O modo vem de `aplicar`, que é o que `varrerRetencao` recebe; o relatório
 * devolve o mesmo valor em `seco`.
 */
if (!comJson) {
  log.info('retencao', aplicar ? 'modo APLICAR — os vencidos SERÃO apagados' : 'modo SECO — nada será apagado (use --aplicar)');
}

const relatorio = await varrerRetencao({ aplicar, silencioso: comJson });

if (comJson) {
  process.stdout.write(`${JSON.stringify(relatorio, null, 2)}\n`);
} else {
  log.info('retencao', `dados: ${relatorio.dirDados}`);
  log.info('retencao', `assinantes: ${relatorio.total} · vencidos: ${relatorio.vencidos} · apagados: ${relatorio.apagados} · falharam: ${relatorio.falharam}`);
  for (const a of relatorio.assinantes.filter((x) => x.erro)) log.erro('retencao', `${a.tenant}: ${a.erro}`);
  if (relatorio.motivo) log.aviso('retencao', relatorio.motivo);
}


// ⛔ O pool é módulo-global e mantém o processo VIVO. Sem fechá-lo, o comando
// imprime tudo e não sai — e um cron que acumula processos pendurados é uma
// falha que só aparece dias depois, como memória que não volta.
await fecharPool();
if (relatorio.vazio) process.exit(3);
if (!relatorio.ok) process.exit(1);
if (relatorio.seco && relatorio.vencidos > 0) process.exit(2);
process.exit(0);
