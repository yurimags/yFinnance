#!/usr/bin/env node
/**
 * excluir-assinante.mjs — apaga UM assinante nomeado, a pedido dele, ANTES do prazo.
 *
 * ⛔ ESTA É A TERCEIRA OPERAÇÃO CAPAZ DE DESTRUIR DADO DE CLIENTE SEM VOLTA, e a
 * única que ignora a retenção de 90 dias de propósito. Leia o cabeçalho de
 * `excluirAssinante` em `src/core/exclusao.mjs` antes de rodá-la com `--aplicar`.
 *
 * Uso:
 *   YF_DIR_DADOS=/dados node src/ferramentas/excluir-assinante.mjs <tenant>
 *   YF_DIR_DADOS=/dados node src/ferramentas/excluir-assinante.mjs <tenant> \
 *       --aplicar --confirmar="APAGAR A CONTA DESTE ASSINANTE"
 *   … --json
 *
 * ## ⛔ Por que ela NÃO é `retencao:varrer` com uma flag a mais
 *
 * O ADR-0046 §3 proíbe `forcar` no caminho da varredura, e o portão que o
 * garante é ESTÁTICO (`tests/retencao-varredura.test.mjs`) porque nenhum portão
 * de comportamento o alcança: `forcar: true` lá dentro é inofensivo sozinho e
 * DESARMA o detector do defeito grave (armadilha 26). Uma flag `--forcar` na
 * varredura teria posto exatamente essa palavra naquele caminho.
 *
 * As duas operações também diferem no que mais importa numa operação
 * destrutiva — o ALVO:
 *
 *   · `retencao:varrer` age sobre um CONJUNTO derivado de uma data. Quem opera
 *     não digita nome nenhum, e o número de vítimas é descoberto na saída;
 *   · esta age sobre UM tenant que o operador digitou. Errar aqui exige errar o
 *     nome; errar lá exige errar o relógio.
 *
 * ## As três barreiras, e nenhuma delas é o `DELETE` do HTTP
 *
 *   1. o `tenant` é POSICIONAL e obrigatório — não há default, não há "todos";
 *   2. o default é SECO. Sem `--aplicar` nada é apagado, e a saída 2 diz que
 *      ficou trabalho pendente;
 *   3. `--confirmar` tem de trazer a frase do OPERADOR, que é diferente da do
 *      titular de propósito (ver `CONFIRMACAO_EXCLUSAO_OPERADOR`).
 *
 * ## ⚠️ O QUE NÃO FICA REGISTRADO, e por que não é esquecimento
 *
 * A exclusão apaga a linha do registro. Não há, depois dela, onde anotar que ela
 * foi pedida — e a decisão de NÃO construir esse lugar é do ADR-0048 §3:
 * guardar "o assinante t-abc, de fulano@x, foi apagado em tal data" seria reter
 * dado de quem pediu para ser esquecido, dentro do banco que a exclusão existe
 * para esvaziar. Um registro de auditoria que preserva o identificador do
 * excluído não cumpre exclusão nenhuma; cumpre metade dela e documenta a outra.
 *
 * O que existe no lugar: esta saída. Ela é COMPLETA de propósito — guarde-a no
 * chamado que originou o pedido, FORA do volume. É o mesmo tratamento que o
 * ADR-0044 dá à saída de `migrar:frota`.
 *
 * ⚠️ E ela não traz e-mail. A `D.7` tirou o e-mail do dono do log e
 * `tests/observabilidade.test.mjs` reprova se ele voltar; quem identifica o
 * alvo aqui é o `tenant`.
 *
 * Saída (exit code):
 *   0  apagado com sucesso
 *   1  a exclusão falhou — a mensagem diz por quê
 *   2  modo SECO com um assinante de verdade na mira. Não é erro e não é
 *      sucesso: é "há trabalho pendente e eu não o fiz", como em `retencao:varrer`
 *   3  o `tenant` não está no registro. Em produção isso é quase sempre nome
 *      digitado errado, ou `YF_DIR_DADOS` apontando para o volume errado
 *   4  `--aplicar` sem a frase de confirmação correta. Separado do 2 porque é
 *      erro de USO, não estado do mundo — e um `&&` de script não deve
 *      confundir "faltou confirmar" com "havia trabalho"
 *
 * ⛔ RODE COM O SERVIÇO PARADO, ou aceite que o processo pode estar com o banco
 * daquele assinante aberto. No Windows o `rmSync` falha com EPERM nesse caso (é
 * o que `tests/exclusao.test.mjs` mede na rota); em Linux ele passa e sobra uma
 * conexão escrevendo num inode sem nome.
 */
import process from 'node:process';
import { DIR_DADOS } from '../app.mjs';
import {
  descreverExclusao, excluirAssinante, CONFIRMACAO_EXCLUSAO_OPERADOR,
} from '../core/exclusao.mjs';
import { carregarEnv } from '../core/env.mjs';
import * as log from '../core/log.mjs';

carregarEnv();

const argumentos = process.argv.slice(2);
const comJson = argumentos.includes('--json');
const aplicar = argumentos.includes('--aplicar');
const confirmacao = (argumentos.find((a) => a.startsWith('--confirmar=')) ?? '').slice('--confirmar='.length);
const [tenant] = argumentos.filter((a) => !a.startsWith('--'));

function sair(codigo, relatorio) {
  if (comJson) process.stdout.write(`${JSON.stringify(relatorio, null, 2)}\n`);
  process.exit(codigo);
}

if (!tenant) {
  log.fatal('falta o assinante', [
    'Uso: node src/ferramentas/excluir-assinante.mjs <tenant> [--aplicar --confirmar="<frase>"]',
    '',
    'O `tenant` é POSICIONAL e obrigatório: esta ferramenta não tem alvo default,',
    'e não existe forma de pedir "todos". Para o conjunto que venceu os 90 dias,',
    'o comando é `npm run retencao:varrer`.',
  ]);
  process.exit(4);
}

const plano = descreverExclusao(DIR_DADOS, tenant);

if (!comJson) {
  log.info('exclusao', `dados: ${DIR_DADOS}`);
  log.info('exclusao', `assinante: ${plano.tenant}`);
}

if (!plano.noRegistro) {
  if (!comJson) {
    log.erro('exclusao', 'este assinante não está no registro — confira o nome e o YF_DIR_DADOS');
  }
  sair(3, { ...plano, aplicado: false, motivo: 'assinante não encontrado no registro' });
}

if (!comJson) {
  log.info('exclusao', `estado: ${plano.estado} · retenção vencida: ${plano.retencaoVencida ? 'sim' : 'não'}`);
  log.info('exclusao', `diretório: ${plano.diretorio}`);
  if (!plano.existeNoDisco) {
    log.aviso('exclusao', 'o diretório NÃO existe no disco; só a linha do registro será apagada');
  }
  if (plano.retencaoVencida) {
    log.aviso('exclusao', 'a retenção deste assinante JÁ venceu — `npm run retencao:varrer -- --aplicar` o apagaria sem esta ferramenta');
  }
}

if (!aplicar) {
  if (!comJson) {
    log.info('exclusao', 'modo SECO — nada foi apagado.');
    log.info('exclusao', `para apagar: --aplicar --confirmar="${CONFIRMACAO_EXCLUSAO_OPERADOR}"`);
  }
  sair(2, { ...plano, seco: true, aplicado: false });
}

if (confirmacao !== CONFIRMACAO_EXCLUSAO_OPERADOR) {
  if (!comJson) {
    log.fatal('a exclusão NÃO aconteceu', [
      '`--aplicar` exige a frase de confirmação do operador, literal:',
      '',
      `    --confirmar="${CONFIRMACAO_EXCLUSAO_OPERADOR}"`,
      '',
      'Ela é comparada sem normalização de caixa, e é DIFERENTE da frase que o',
      'titular usa na rota HTTP — de propósito: aquela circula em documentação e',
      'em chamados, e uma barreira que aceita frase que circula não é barreira.',
    ]);
  }
  sair(4, { ...plano, seco: false, aplicado: false, motivo: 'confirmação ausente ou incorreta' });
}

try {
  const r = excluirAssinante(DIR_DADOS, tenant, { forcar: true });
  if (!comJson) {
    log.info('exclusao', `APAGADO: ${r.tenant}`);
    log.info('exclusao', `diretório removido: ${r.diretorio}`);
    log.info('exclusao', 'guarde esta saída no chamado: não sobrou registro desta exclusão no app (ADR-0048 §3)');
  }
  // ⚠️ `r.email` existe e NÃO entra aqui. Ver o cabeçalho.
  sair(0, { tenant: r.tenant, diretorio: r.diretorio, seco: false, aplicado: true });
} catch (e) {
  if (!comJson) log.fatal('a exclusão NÃO aconteceu', String(e?.message ?? e).split('\n'));
  sair(1, { ...plano, seco: false, aplicado: false, motivo: String(e?.message ?? e) });
}
