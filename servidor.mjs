#!/usr/bin/env node
/**
 * servidor.mjs — bootstrap. Valida o ambiente, prepara o banco, sobe o HTTP em
 * 127.0.0.1, confere o healthcheck e só então abre o navegador.
 *
 * Zero rede (restrição 2.1): nada aqui fala com nada fora desta máquina. O
 * único `http.request` do processo é o healthcheck contra o próprio loopback.
 */
import { spawn } from 'node:child_process';
import process from 'node:process';
import {
  prepararBanco,
  criarServidor,
  escutarNaFaixa,
  verificarSaude,
  fecharTudo,
  lerVersaoDoPacote,
  ErroDeIntegridade,
  ENDERECO,
} from './src/app.mjs';
import { ErroDeMigracao } from './src/core/migracoes.mjs';
import { carregarEnv } from './src/core/env.mjs';
import { iniciarLaco } from './src/dominio/assistente.mjs';
import { provisionar } from './src/dominio/assinaturas.mjs';
import * as log from './src/core/log.mjs';

const PORTA_INICIAL = 8734;
const PORTA_FINAL = 8743;
const NODE_MINIMO = 22;

const args = new Set(process.argv.slice(2));
const semNavegador = args.has('--sem-navegador');

function exigirNode() {
  const maior = Number(process.versions.node.split('.')[0]);
  if (maior < NODE_MINIMO) {
    log.fatal('Node.js muito antigo', [
      `Instalado: v${process.versions.node}`,
      `Necessário: v${NODE_MINIMO}.0.0 ou superior`,
      '',
      'O app usa o modulo nativo node:sqlite, que so existe a partir do Node 22.',
      'Baixe a versao LTS em: https://nodejs.org/pt-br/download',
    ]);
    process.exit(1);
  }
}

function abrirNavegador(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd.exe', ['/c', `start "" "${url}"`], {
        windowsVerbatimArguments: true,
        detached: true,
        stdio: 'ignore',
      }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
    return true;
  } catch (e) {
    log.aviso('navegador', `não foi possível abrir automaticamente: ${e.message}`);
    return false;
  }
}

async function principal() {
  exigirNode();

  // O `.env` é lido UMA VEZ, aqui, antes de qualquer coisa consultar
  // `process.env`. Antes ele era carregado sob demanda de dentro do módulo da
  // Pluggy, e qualquer outro leitor (o assistente é o primeiro) encontrava as
  // variáveis vazias na subida — com o arquivo preenchido do lado.
  carregarEnv();

  log.info('app', `yFinnance v${lerVersaoDoPacote()}`);
  log.info('app', `Node ${process.version} · ${process.platform} ${process.arch}`);

  let preparado;
  try {
    preparado = prepararBanco();
  } catch (e) {
    if (e instanceof ErroDeIntegridade) {
      log.fatal('O banco de dados esta corrompido', [
        'PRAGMA integrity_check reprovou. O app NAO vai subir com banco suspeito.',
        '',
        ...e.problemas.map((p) => `${p.tipo}: ${p.detalhe}`),
        '',
        'Como restaurar:',
        '  1. Feche este console.',
        '  2. Abra a pasta dados\\backups\\',
        '  3. Escolha o backup mais recente (financas-AAAAMMDD-HHMMSS.db).',
        '  4. Renomeie dados\\financas.db para financas-corrompido.db (NAO apague).',
        '  5. Copie o backup para dados\\financas.db',
        '  6. Rode iniciar.bat de novo.',
      ]);
      process.exit(2);
    }
    if (e instanceof ErroDeMigracao) {
      log.fatal('Falha nas migrations', String(e.message).split('\n'));
      process.exit(3);
    }
    // `split` e nao `[e.message]`: as mensagens de varias linhas (banco
    // bloqueado, por exemplo) sairiam com a indentacao do bloco quebrada.
    log.fatal('Falha ao preparar o banco de dados', String(e.message).split('\n'));
    process.exit(4);
  }

  log.info('banco', `${preparado.caminhoBanco}`);
  log.info('banco', `schema v${preparado.versaoSchema}`
    + (preparado.migracoesAplicadas.length ? ` (${preparado.migracoesAplicadas.length} migration(s) nesta abertura)` : ''));
  if (preparado.backupPreMigracao) log.info('backup', `pré-migração: ${preparado.backupPreMigracao}`);

  const { servidor, ctx } = criarServidor(preparado);

  let porta;
  try {
    porta = await escutarNaFaixa(servidor, PORTA_INICIAL, PORTA_FINAL);
  } catch (e) {
    log.fatal('Nenhuma porta disponivel', [
      `Tentei de ${PORTA_INICIAL} a ${PORTA_FINAL} em 127.0.0.1 e todas estao ocupadas.`,
      'Provavelmente ja existe uma instancia do app rodando. Feche o outro console e tente de novo.',
      e.message,
    ]);
    process.exit(5);
  }
  ctx.porta = porta;

  if (porta !== PORTA_INICIAL) log.aviso('rede', `porta ${PORTA_INICIAL} ocupada; usando ${porta}`);
  log.info('rede', `escutando em http://${ENDERECO}:${porta} (somente loopback)`);

  try {
    await verificarSaude(porta);
  } catch (e) {
    log.fatal('O servidor subiu mas nao respondeu ao healthcheck', [e.message]);
    await fecharTudo(servidor, preparado.db);
    process.exit(6);
  }
  log.info('rede', 'healthcheck ok');

  // O token vai no FRAGMENTO da URL (#), não na query: fragmento não é enviado
  // ao servidor, não entra em log de acesso e não vaza por Referer.
  const url = `http://${ENDERECO}:${porta}/#token=${ctx.token}`;

  if (semNavegador) {
    log.info('navegador', 'desativado por --sem-navegador');
    log.info('app', `abra manualmente: ${url}`);
  } else if (abrirNavegador(url)) {
    log.info('navegador', 'aberto no navegador padrão');
  } else {
    log.info('app', `abra manualmente: ${url}`);
  }

  // Salário e outras rendas marcadas para lançar sozinhas. Roda a cada
  // inicialização e é idempotente — só cria o que ainda não existe. Um erro
  // aqui não pode impedir o app de abrir: sem isto, uma recorrência mal
  // cadastrada deixaria o programa inutilizável.
  try {
    const p = provisionar(preparado.db);
    if (p.criadas > 0) log.info('recorrencia', `${p.criadas} lançamento(s) provisionado(s)`);
  } catch (e) {
    log.aviso('recorrencia', `provisionamento não rodou: ${e.message}`);
  }

  // O assistente sobe DEPOIS do healthcheck e nunca bloqueia a subida: se o
  // Telegram estiver fora do ar, o app tem de abrir do mesmo jeito. Ele é um
  // acessório opcional, não um pré-requisito.
  ctx.laco = iniciarLaco(preparado.db, { dirAnexos: preparado.dirAnexos });
  if (ctx.laco.rodando) log.info('assistente', 'Telegram ligado');
  else log.info('assistente', `desligado (${ctx.laco.motivo})`);

  log.info('app', 'pronto. Feche esta janela para encerrar o app.');

  let encerrando = false;
  const encerrar = async (motivo) => {
    if (encerrando) return;
    encerrando = true;
    log.info('app', `encerrando (${motivo})`);
    // Parar o laço ANTES de fechar o banco: um `getUpdates` que retorna depois
    // do `fechar(db)` tentaria gravar num handle fechado.
    ctx.laco?.parar?.();
    await fecharTudo(servidor, preparado.db);
    process.exit(0);
  };

  process.on('SIGINT', () => encerrar('Ctrl+C'));
  process.on('SIGTERM', () => encerrar('SIGTERM'));
  process.on('SIGHUP', () => encerrar('console fechado'));
}

principal().catch((e) => {
  log.fatal('Erro inesperado na inicializacao', [e.message, ...(e.stack ?? '').split('\n').slice(1, 4)]);
  process.exit(1);
});
