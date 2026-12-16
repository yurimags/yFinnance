#!/usr/bin/env node
/**
 * servidor-hospedado.mjs — o app como PROCESSO, num container.
 *
 * ## ⚠️ ELE NÃO É MAIS O CAMINHO PRINCIPAL, e continua existindo de propósito
 *
 * Desde a O.5 o alvo de produção é a função do Vercel (`api/proxy.mjs`), que
 * monta o mesmo contexto e chama o mesmo roteador. Este arquivo permanece como
 * o segundo alvo, e não como legado a apagar, por duas razões concretas:
 *
 *   1. **desenvolvimento com HTTP de verdade.** Uma função só existe dentro da
 *      plataforma; um processo que escuta numa porta é o que se aponta um
 *      `curl` e um navegador sem deploy nenhum;
 *   2. **saída sem reescrita.** Se o serverless mostrar um limite que não se
 *      contorna — corpo grande na importação é o candidato conhecido —, este
 *      arquivo é o plano B pronto, e não um projeto novo.
 *
 * ⛔ Os dois compartilham TUDO abaixo de `criarContexto`. Se você se pegar
 * escrevendo lógica de produto aqui, ela está no lugar errado: o que é daqui é
 * escutar numa porta, responder a SIGTERM e imprimir o que subiu.
 *
 * ## O que a Fase O mudou
 *
 * `YF_DIR_DADOS` morreu com o volume: não há disco a persistir, e o banco é o
 * `DATABASE_URL`. Com isso morreu também "um processo por volume"
 * (ADR-0056 §1) — duas réplicas deste container contra o mesmo Postgres é
 * agora um desenho válido, e era corrupção garantida antes.
 */
import process from 'node:process';
import {
  prepararBanco,
  prepararTenant,
  criarServidor,
  escutar,
  verificarSaude,
  fecharTudo,
  lerVersaoDoPacote,
  ErroDeIntegridade,
  ENDERECO,
  ENDERECO_HOSPEDADO,
  DIR_MIGRATIONS_REGISTRO,
} from './src/app.mjs';
import { ErroDeMigracao } from './src/core/migracoes.mjs';
import { SCHEMA_REGISTRO } from './src/core/esquemas.mjs';
import { fechar as fecharPool } from './src/core/conexao.mjs';
import { carregarEnv } from './src/core/env.mjs';
import { configHospedado, ErroDeConfiguracao } from './src/core/modo.mjs';
import { provisionar } from './src/dominio/assinaturas.mjs';
import { criarResolvedor } from './src/http/tenants.mjs';
import { garantirAdminInicial, limparSessoes as limparSessoesDeAdmin, quantos as quantosAdmins } from './src/dominio/admin.mjs';
import { definirSegredoDeAcesso } from './src/dominio/auth.mjs';
import * as log from './src/core/log.mjs';

const NODE_MINIMO = 22;
const PORTA_PADRAO = 8734;

function exigirNode() {
  const maior = Number(process.versions.node.split('.')[0]);
  if (maior < NODE_MINIMO) {
    log.fatal('Node.js muito antigo', [
      `Instalado: v${process.versions.node}`,
      `Necessário: v${NODE_MINIMO}.0.0 ou superior`,
    ]);
    process.exit(1);
  }
}

async function principal() {
  exigirNode();
  carregarEnv();

  let config;
  try {
    config = configHospedado();
  } catch (e) {
    if (e instanceof ErroDeConfiguracao) {
      log.fatal('Configuração incompleta', String(e.message).split('\n'));
      process.exit(8);
    }
    throw e;
  }
  // Processo único: sem a variável, o sorteio em memória basta.
  if (config.segredoAccess) definirSegredoDeAcesso(config.segredoAccess);

  log.info('app', `yFinnance v${lerVersaoDoPacote()} — processo`);
  log.info('app', `Node ${process.version} · ${process.platform} ${process.arch}`);
  log.info('app', `hosts aceitos: ${config.hosts.join(', ')}`);

  /**
   * ⛔ AQUI as migrations SÃO aplicadas, e na função do Vercel não são.
   *
   * A diferença não é inconsistência: é a contagem de subidas. Este processo
   * sobe UMA vez, e migrar na subida serializa naturalmente. A função sobe N
   * vezes em paralelo, e N migrações concorrentes colidem na chave primária de
   * `_migrations` — ver o cabeçalho de `prepararBanco`.
   *
   * ⚠️ Duas réplicas DESTE container sobem duas vezes, e a colisão volta. Se
   * você for rodar mais de uma, rode `npm run banco:preparar` antes e ponha
   * `YF_NAO_MIGRAR=1` — sem isso, a segunda réplica pode morrer na subida.
   */
  const migrarNaSubida = String(process.env.YF_NAO_MIGRAR ?? '').trim() !== '1';

  let registroPreparado;
  try {
    registroPreparado = await prepararBanco({
      schema: SCHEMA_REGISTRO,
      dirMigrations: DIR_MIGRATIONS_REGISTRO,
      aplicarMigrations: migrarNaSubida,
    });
  } catch (e) {
    if (e instanceof ErroDeIntegridade) {
      log.fatal('O banco falhou na verificação', [
        'O app NÃO sobe com banco suspeito.',
        '',
        ...e.problemas.map((p) => `${p.tipo}: ${p.detalhe}`),
        '',
        'Se a lista acima é de migration pendente, rode `npm run banco:preparar`.',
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

  const registro = registroPreparado.db;
  // ⛔ O schema sai no log; a `DATABASE_URL` NUNCA. Ela carrega a senha embutida.
  log.info('banco', `schema ${registroPreparado.schema} v${registroPreparado.versaoSchema}`
    + (registroPreparado.migracoesAplicadas.length
      ? ` (${registroPreparado.migracoesAplicadas.length} migration(s) nesta subida)`
      : ''));

  /**
   * ⛔ O BOOTSTRAP DO PAINEL, na subida e antes de escutar.
   *
   * Antes de escutar de propósito: se `ADMIN_SENHA_HASH` estiver malformada, o
   * processo tem de MORRER agora, com a mensagem certa. Descobrir isso na
   * primeira tentativa de login seria descobrir num momento em que a mensagem
   * já não chega a quem configurou.
   *
   * ⚠️ A ausência das duas variáveis NÃO impede a subida: sem elas o painel não
   * abre para ninguém, que é o estado seguro. O que não se admite é uma
   * configuração PELA METADE — ela promete uma porta protegida que não existe.
   */
  try {
    const boot = await garantirAdminInicial(registro);
    if (boot?.criado) log.aviso('admin', `administrador inicial criado: #${boot.admin_id}`);
    await limparSessoesDeAdmin(registro);
    if ((await quantosAdmins(registro)) === 0) {
      log.aviso('admin', 'NENHUM ADMINISTRADOR CADASTRADO — o painel /admin não abre para ninguém.');
      log.aviso('admin', 'Declare ADMIN_EMAIL e ADMIN_SENHA_HASH (ver docs/admin.md) e reinicie.');
    }
  } catch (e) {
    log.fatal('Configuração do painel de administração inválida', String(e.message).split('\n'));
    process.exit(9);
  }

  /**
   * ⛔ Ver o mesmo bloco em `api/proxy.mjs`: o achado E-2 da Fase S morava
   * nos DOIS entrypoints. `criarServidor` recebia `registroPreparado`, e no modo
   * de um assinante o `ctx.db` virava o schema do registro — onde `usuarios` não
   * existe. Este arquivo nunca foi flagrado porque o modo de um assinante nunca
   * rodou aqui: as fixtures sempre preparam um tenant e passam ELE.
   */
  let preparado;
  let resolvedor = null;
  if (config.dominioAssinantes || config.origemCadastro) {
    resolvedor = criarResolvedor({
      dominio: config.dominioAssinantes,
      origemCadastro: config.origemCadastro,
      hostsCadastroAlternativos: config.hostsCadastroAlternativos,
      assinanteLegado: config.assinanteLegado,
      registro,
      // Ver o mesmo ponto em `api/proxy.mjs`: sem `criarSeFaltar`, o assinante
      // que ainda não tem schema resolve em `util` pelo `search_path` e passa a
      // dividir o banco com todos os outros (achado B-4 da Fase Q).
      preparar: ({ tenant, silencioso }) => prepararTenant(tenant, { silencioso, criarSeFaltar: true }),
      verificarExistente: ({ tenant, silencioso }) => prepararTenant(tenant, { silencioso, somenteLeitura: true }),
    });
    log.info('app', 'MULTI-ASSINANTE ligado');
    preparado = registroPreparado;
  } else {
    // Um modo que se escolhe em silêncio é um modo que ninguém sabe em qual
    // está. Sem `YF_DOMINIO_ASSINANTES`, este processo serve UM dono, e o
    // segredo de provisionamento continua sendo a barreira.
    log.info('app', 'multi-assinante DESLIGADO (YF_DOMINIO_ASSINANTES não declarada) —');
    log.info('app', `este processo serve UM assinante: ${config.assinante}.`);
    try {
      // ⚠️ Aqui `aplicarMigrations` fica LIGADO (o default), e a diferença para
      // `api/proxy.mjs` não é inconsistência: é a contagem de subidas. Este
      // processo sobe UMA vez, e migrar na subida serializa naturalmente — é a
      // mesma razão escrita no bloco de `migrarNaSubida`, acima. A função sobe N
      // vezes em paralelo, e lá a migration só roda no boot que CRIA o schema.
      preparado = await prepararTenant(config.assinante, {
        criarSeFaltar: true,
        aplicarMigrations: migrarNaSubida,
      });
    } catch (e) {
      // ⛔ Aqui o processo MORRE, e no Vercel a montagem vira 503. A diferença é
      // do formato, não da regra: um assinante que não se consegue preparar é
      // configuração errada, e servir mesmo assim seria servir o schema errado.
      log.fatal('Não foi possível preparar o schema do assinante', [
        `YF_ASSINANTE="${config.assinante}"`,
        ...String(e.message).split('\n'),
      ]);
      process.exit(10);
    }
  }

  const porta = config.porta || PORTA_PADRAO;

  const { servidor, ctx } = criarServidor(preparado, {
    porta,
    hosts: config.hosts,
    segredoProvisionamento: config.segredo,
    // Ver o mesmo campo em `api/proxy.mjs`: não é rótulo, é o que vincula o
    // access token ao assinante.
    tenant: config.assinante,
    registro,
    resolvedor,
    stripe: config.stripe,
    emailCadastro: config.emailCadastro,
    googleOAuth: config.googleOAuth,
    telegram: config.telegram,
    loopbackHttp: config.loopbackHttp,
    openFinanceFicticio: config.openFinanceFicticio,
  });
  if (config.loopbackHttp) {
    // Um modo que se escolhe em silêncio é um modo que ninguém sabe em qual está.
    log.aviso('app', 'YF_DEV_LOOPBACK_HTTP ligada: mutação aceita Origin http:// de loopback (só dev)');
  }

  const endereco = config.openFinanceFicticio ? ENDERECO : ENDERECO_HOSPEDADO;
  try {
    await escutar(servidor, porta, endereco);
  } catch (e) {
    log.fatal('Não foi possível escutar', [`porta ${porta}: ${e.message}`]);
    process.exit(5);
  }
  log.info('rede', `escutando em ${endereco}:${porta}`);

  try {
    await verificarSaude(porta);
  } catch (e) {
    log.fatal('O servidor subiu mas não respondeu ao healthcheck', [e.message]);
    await fecharTudo(servidor, registroPreparado.db);
    process.exit(6);
  }
  log.info('rede', 'healthcheck ok');

  // ⚠️ Só faz sentido sem multi-assinante. Com resolvedor, o schema base NÃO é
  // de ninguém e nunca terá lançamento — o provisionamento de recorrência
  // rodaria sobre o registro, onde não há transação nenhuma.
  if (!resolvedor) {
    try {
      const p = await provisionar(ctx.db);
      if (p?.criadas) log.info('recorrencia', `${p.criadas} lançamento(s) provisionado(s)`);
    } catch (e) {
      // Idempotente, e um erro aqui não pode impedir o app de servir.
      log.aviso('recorrencia', `provisionamento falhou: ${e.message}`);
    }
  }

  /**
   * Encerramento por sinal.
   *
   * ⚠️ O QUE ELE FAZ MUDOU. Em SQLite, `fecharTudo` fazia
   * `wal_checkpoint(TRUNCATE)` e deixar um `-wal` para trás era onde morava a
   * corrupção. Não há `-wal`: o que se solta agora são os clientes emprestados
   * do pool e, por último, o pool.
   *
   * ⛔ O POOL SAI POR ÚLTIMO. Fechá-lo antes dos handles derrubaria a conexão
   * debaixo de uma transação em curso, e o cliente veria a requisição morrer
   * sem resposta em vez de terminar.
   */
  let encerrando = false;
  for (const sinal of ['SIGTERM', 'SIGINT']) {
    process.on(sinal, async () => {
      if (encerrando) return;
      encerrando = true;
      log.info('app', `${sinal} recebido; encerrando`);
      try { await resolvedor?.fecharTudo(); } catch { /* já soltos */ }
      try { await fecharTudo(servidor, registroPreparado.db); } catch { /* já fechado */ }
      try { await fecharPool(); } catch { /* já fechado */ }
      process.exit(0);
    });
  }
}

principal().catch((e) => {
  log.fatal('Falha inesperada na subida', String(e?.stack ?? e).split('\n'));
  process.exit(1);
});
