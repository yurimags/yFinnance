#!/usr/bin/env node
/**
 * servidor-hospedado.mjs — entrypoint do modo hospedado.
 *
 * Existe SEPARADO de `servidor.mjs` em vez de virar uma bifurcação dentro dele,
 * e a separação é o ponto: o bootstrap local abre navegador, varre a faixa de
 * portas 8734–8743 e imprime instruções de Windows. Nada disso faz sentido num
 * container, e um `if (hospedado)` em volta de cada um desses trechos deixaria
 * os dois caminhos entrelaçados justamente no arquivo que decide quem escuta
 * onde.
 *
 * O que muda em relação ao local, e só isso:
 *
 *   · escuta em 0.0.0.0 na porta que a plataforma injeta, em vez da faixa fixa
 *   · não abre navegador, não imprime URL com `#token=`
 *   · o banco vem do VOLUME (`YF_DIR_DADOS`), não de `<raiz>/dados`
 *   · encerra em SIGTERM, que é como orquestrador pede para parar
 *
 * Tudo o mais — migrations, integridade, backup automático, invariantes — é a
 * mesma `prepararBanco()` do modo local, de propósito.
 */
import process from 'node:process';
import {
  prepararBanco,
  criarServidor,
  escutar,
  verificarSaude,
  fecharTudo,
  lerVersaoDoPacote,
  ErroDeIntegridade,
  ENDERECO_HOSPEDADO,
  DIR_DADOS,
} from './src/app.mjs';
import { ErroDeMigracao } from './src/core/migracoes.mjs';
import { fechar } from './src/core/db.mjs';
import { carregarEnv } from './src/core/env.mjs';
import { configHospedado, ErroDeConfiguracao, HOSPEDADO, lerModo } from './src/core/modo.mjs';
import { provisionar } from './src/dominio/assinaturas.mjs';
import { abrirRegistro } from './src/core/assinantes.mjs';
import { garantirAdminInicial, limparSessoes as limparSessoesDeAdmin, quantos as quantosAdmins } from './src/dominio/admin.mjs';
import { criarResolvedor } from './src/http/tenants.mjs';
import * as log from './src/core/log.mjs';

const NODE_MINIMO = 22;

function exigirNode() {
  const maior = Number(process.versions.node.split('.')[0]);
  if (maior < NODE_MINIMO) {
    log.fatal('Node.js muito antigo', [
      `Instalado: v${process.versions.node}`,
      `Necessário: v${NODE_MINIMO}.0.0 ou superior (node:sqlite)`,
    ]);
    process.exit(1);
  }
}

async function principal() {
  exigirNode();
  carregarEnv();

  /**
   * ⚠️ A checagem que impede o pior erro possível deste arquivo.
   *
   * Se `YF_MODO` não estiver definida, `modo.mjs` responde LOCAL — e aí este
   * entrypoint subiria um servidor em 0.0.0.0 com as regras de LOOPBACK: a
   * guarda de socket recusaria todo tráfego real, e o container ficaria de pé
   * respondendo 403 para tudo, parecendo problema de rede. Melhor recusar a
   * subir e dizer o motivo.
   */
  if (lerModo() !== HOSPEDADO) {
    log.fatal('Este entrypoint exige YF_MODO=hospedado', [
      `Veio: ${process.env.YF_MODO ?? '(ausente)'}`,
      '',
      'Para rodar localmente use `npm run iniciar` (servidor.mjs), que escuta',
      'só em 127.0.0.1 e abre o navegador.',
    ]);
    process.exit(7);
  }

  let config;
  try {
    config = configHospedado();
  } catch (e) {
    if (e instanceof ErroDeConfiguracao) {
      log.fatal('Configuração do modo hospedado incompleta', String(e.message).split('\n'));
      process.exit(8);
    }
    throw e;
  }

  log.info('app', `yFinnance v${lerVersaoDoPacote()} — modo HOSPEDADO`);
  log.info('app', `Node ${process.version} · ${process.platform} ${process.arch}`);
  log.info('app', `hosts aceitos: ${config.hosts.join(', ')}`);

  let preparado;
  try {
    preparado = prepararBanco();
  } catch (e) {
    if (e instanceof ErroDeIntegridade) {
      log.fatal('O banco falhou na verificação de integridade', [
        'O app NÃO sobe com banco suspeito.',
        '',
        ...e.problemas.map((p) => `${p.tipo}: ${p.detalhe}`),
        '',
        `Restaure a partir de ${DIR_DADOS}/backups/ e reinicie.`,
      ]);
      process.exit(2);
    }
    if (e instanceof ErroDeMigracao) {
      log.fatal('Falha nas migrations', String(e.message).split('\n'));
      process.exit(3);
    }
    log.fatal('Falha ao preparar o banco de dados', String(e.message).split('\n'));
    process.exit(4);
  }

  log.info('banco', preparado.caminhoBanco);
  log.info('banco', `schema v${preparado.versaoSchema}`
    + (preparado.migracoesAplicadas.length ? ` (${preparado.migracoesAplicadas.length} migration(s) nesta abertura)` : ''));

  /**
   * O registro de assinantes e, se declarado, o resolvedor por subdomínio.
   *
   * ⚠️ O registro é aberto SEMPRE, mesmo sem multi-assinante: é ele que o
   * webhook do Stripe escreve, e a cobrança existe nos dois modos. O que
   * `YF_DOMINIO_ASSINANTES` liga é a resolução por `Host`, não a cobrança.
   */
  const registro = abrirRegistro(config.dirDados);

  /**
   * ⛔ O BOOTSTRAP DO PAINEL, na subida e antes de escutar.
   *
   * Antes de escutar de propósito: se `ADMIN_SENHA_HASH` estiver malformada, o
   * processo tem de MORRER agora, com a mensagem certa. Descobrir isso na
   * primeira tentativa de login seria descobrir num momento em que a mensagem
   * já não chega a quem configurou.
   *
   * ⚠️ A ausência das duas variáveis NÃO impede a subida, e não é inconsistência
   * com o parágrafo acima: sem elas o painel simplesmente não abre para ninguém,
   * que é o estado seguro. O que não se admite é uma configuração PELA METADE —
   * ela promete uma porta protegida que não existe. Ver `garantirAdminInicial`.
   */
  try {
    const boot = garantirAdminInicial(registro);
    if (boot.criado) log.aviso('admin', `administrador inicial criado: #${boot.admin_id}`);
    limparSessoesDeAdmin(registro);
    if (quantosAdmins(registro) === 0) {
      log.aviso('admin', 'NENHUM ADMINISTRADOR CADASTRADO — o painel /admin não abre para ninguém.');
      log.aviso('admin', 'Declare ADMIN_EMAIL e ADMIN_SENHA_HASH (ver docs/admin.md) e reinicie.');
    }
  } catch (e) {
    log.fatal('Configuração do painel de administração inválida', String(e.message).split('\n'));
    process.exit(9);
  }

  let resolvedor = null;
  if (config.dominioAssinantes) {
    resolvedor = criarResolvedor({
      dirDados: config.dirDados,
      dominio: config.dominioAssinantes,
      registro,
      // O banco de cada assinante nasce por ESTA função, e não por uma cópia:
      // duas versões de "como nasce um banco de assinante" divergiriam na
      // primeira migration nova.
      preparar: (opcoes) => prepararBanco(opcoes),
    });
    log.info('app', `MULTI-ASSINANTE ligado: <assinante>.${config.dominioAssinantes}`);
  } else {
    // Um modo que se escolhe em silêncio é um modo que ninguém sabe em qual
    // está. Sem `YF_DOMINIO_ASSINANTES`, este é o servidor de UM dono só do
    // ADR-0040, e o segredo de provisionamento continua sendo a barreira.
    log.info('app', 'multi-assinante DESLIGADO (YF_DOMINIO_ASSINANTES não declarada) —');
    log.info('app', 'este processo serve UM assinante, e o cadastro exige X-Provisionamento.');
  }

  const { servidor, ctx } = criarServidor(preparado, {
    porta: config.porta,
    modo: HOSPEDADO,
    hosts: config.hosts,
    segredoProvisionamento: config.segredo,
    registro,
    resolvedor,
    stripe: config.stripe,
  });

  try {
    await escutar(servidor, config.porta, ENDERECO_HOSPEDADO);
  } catch (e) {
    log.fatal('Não foi possível escutar', [`porta ${config.porta}: ${e.message}`]);
    process.exit(5);
  }
  log.info('rede', `escutando em ${ENDERECO_HOSPEDADO}:${config.porta}`);

  try {
    await verificarSaude(config.porta);
  } catch (e) {
    log.fatal('O servidor subiu mas não respondeu ao healthcheck', [e.message]);
    await fecharTudo(servidor, preparado.db);
    process.exit(6);
  }
  log.info('rede', 'healthcheck ok');

  // Idempotente, e um erro aqui não pode impedir o app de servir.
  try {
    const p = provisionar(preparado.db);
    if (p?.criadas) log.info('recorrencia', `${p.criadas} lançamento(s) provisionado(s)`);
  } catch (e) {
    log.aviso('recorrencia', `provisionamento falhou: ${e.message}`);
  }

  // ⚠️ Só faz sentido sem multi-assinante. Com resolvedor, o banco base NÃO é
  // de ninguém e nunca terá conta — o aviso apareceria em toda subida, para
  // sempre, e um aviso que sempre aparece deixa de ser lido.
  if (!resolvedor && !ctx.db.prepare('SELECT count(*) AS n FROM usuarios').get().n) {
    log.aviso('auth', 'NENHUMA CONTA CADASTRADA — só /api/saude, /api/auth/estado e');
    log.aviso('auth', '/api/auth/registrar respondem, e o cadastro exige o header');
    log.aviso('auth', 'X-Provisionamento com o valor de YF_SEGREDO_PROVISIONAMENTO.');
  }

  /**
   * Encerramento por sinal.
   *
   * `fecharTudo` faz `wal_checkpoint(TRUNCATE)` antes de soltar a conexão. Sem
   * isto, um SIGTERM no meio de um deploy deixaria o `-wal` para trás — o
   * SQLite se recupera disso, mas a próxima subida gastaria a recuperação, e
   * num volume compartilhado é onde mora a corrupção.
   */
  let encerrando = false;
  for (const sinal of ['SIGTERM', 'SIGINT']) {
    process.on(sinal, () => {
      if (encerrando) return;
      encerrando = true;
      log.info('app', `${sinal} recebido; encerrando`);
      // Os bancos dos assinantes saem ANTES: `fecharTudo` faz
      // `wal_checkpoint(TRUNCATE)` no banco base, e deixar N `-wal` de
      // assinante para trás é onde mora a corrupção num volume compartilhado.
      try { resolvedor?.fecharTudo(); } catch { /* já fechados */ }
      try { fechar(registro); } catch { /* já fechado */ }
      fecharTudo(servidor, preparado.db).then(() => process.exit(0));
    });
  }
}

principal().catch((e) => {
  log.fatal('Falha inesperada na subida', String(e?.stack ?? e).split('\n'));
  process.exit(1);
});
