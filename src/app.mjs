/**
 * app.mjs — montagem da aplicação, sem nada de CLI.
 *
 * Existe separado do entrypoint porque tem dois consumidores reais: o bootstrap
 * de produção e a suíte de testes, que precisa subir um servidor de verdade
 * numa porta efêmera.
 *
 * ## O que a migração para Postgres mudou aqui (ADR-0060)
 *
 * `prepararBanco` recebia um CAMINHO DE ARQUIVO e passa a receber um SCHEMA.
 * É a mesma troca que `core/banco.mjs` descreve no cabeçalho dele, subida um
 * nível: não há mais `dados/financas.db`, não há volume persistente, e não há
 * "um processo por volume" (ADR-0056 §1) — o único ganho da migração inteira, e
 * o que torna a função do Vercel possível.
 *
 * ⚠️ E ela virou `async`. Toda chamada precisa de `await`, e o portão da
 * armadilha 58 (`tests/await-esquecido.test.mjs`) é o que impede que uma delas
 * fique sem — uma Promise não-esperada aqui devolveria um servidor cujo `ctx.db`
 * é uma Promise, e a primeira rota a usá-lo falharia com "b.um is not a
 * function", longe da causa.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { abrir, verificarIntegridade, fechar, schemaDoTenant, transacao } from './core/banco.mjs';
import {
  migrar, versaoDoSchema, pendentes as migracoesPendentes,
  DIR_MIGRATIONS_TENANT, DIR_MIGRATIONS_REGISTRO as DIR_REG, DIR_MIGRATIONS_BOOTSTRAP as DIR_BOOT,
} from './core/migracoes.mjs';
import { SCHEMA_REGISTRO, nomeDeSchemaExiste } from './core/esquemas.mjs';
import { poolProvisionamento } from './core/conexao.mjs';
import { criarManipulador } from './http/rotas.mjs';
import { verificar as verificarInvariantes } from './dominio/invariantes.mjs';
import * as log from './core/log.mjs';
import { criarTransporteDeCadastro } from './integracoes/email-cadastro.mjs';
import { criarGoogleOidc } from './integracoes/google-oidc.mjs';

export const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Os três diretórios de migration, e por que são três.
 *
 * `tenant/` roda uma vez POR ASSINANTE; `registro/` uma vez por BANCO, no
 * schema da plataforma; `bootstrap/` uma vez por banco, fora de schema nenhum
 * (`extensions`, `util` e as três funções).
 *
 * ⛔ `bootstrap/` NÃO passa pelo executor de migrations, e a diferença está no
 * cabeçalho de `core/esquemas.mjs`: ele é idempotente por construção, e não há
 * histórico a guardar de algo que se reaplica sem consequência.
 */
// ⛔ Definidos em `core/migracoes.mjs` e REEXPORTADOS aqui. A definição não
// pode morar neste arquivo: `http/api.mjs` precisa deles e importar `app.mjs`
// de lá fecharia o ciclo `app → rotas → api → app`. Ver o cabeçalho de lá.
export const DIR_MIGRATIONS = DIR_MIGRATIONS_TENANT;
export const DIR_MIGRATIONS_REGISTRO = DIR_REG;
export const DIR_MIGRATIONS_BOOTSTRAP = DIR_BOOT;

/**
 * ⛔ NÃO EXISTE MAIS `DIR_DADOS`, `CAMINHO_BANCO_PADRAO` NEM `DIR_BACKUPS_PADRAO`.
 *
 * Eles morreram com o volume persistente. Um schema não tem caminho, e inventar
 * um faria `GET /api/estado` voltar a ter o que vazar — o que a O.2a fechou e
 * `tests/vazamento-caminho.test.mjs` afirma que não volta (invariante 23).
 *
 * ⚠️ `DIR_IMPORTAR_PADRAO` e `DIR_ANEXOS_PADRAO` continuam existindo, e
 * continuam apontando para disco local, porque as duas features que dependem
 * deles NÃO SOBREVIVEM AO SERVERLESS e ainda não foram decididas — é a O.8b, com
 * ADR-0062 próprio. Deixá-los aqui, apontando para um disco que em produção é
 * efêmero, é honesto enquanto a decisão não sai: o defeito fica visível em vez
 * de disfarçado por um caminho que finge funcionar.
 */
export const DIR_IMPORTAR_PADRAO = path.join(RAIZ, 'importar');
export const DIR_ANEXOS_PADRAO = path.join(RAIZ, 'dados', 'anexos');

/**
 * ⛔ A MENSAGEM CARREGA OS PROBLEMAS, e antes não carregava.
 *
 * Ela dizia só *"o banco falhou na verificação de integridade"*, e a lista ficava
 * num campo `problemas` que só quem inspeciona o objeto enxerga. Todo lugar que
 * imprime `e.message` — o log de deploy, o relatório de `migrarTenants`, o
 * `catch` de `migrarUm` que guarda `e.message` e nada além — mostrava uma
 * mensagem sem informação nenhuma sobre o que estava errado.
 *
 * ⚠️ Nenhum `problema` carrega PII: são nomes de schema (sorteados, e por isso
 * publicáveis — regra 15) e nomes de tabela.
 */
export class ErroDeIntegridade extends Error {
  constructor(problemas) {
    const lista = Array.isArray(problemas) ? problemas : [String(problemas)];
    super(`o banco falhou na verificação de integridade: ${lista.join(' · ')}`);
    this.name = 'ErroDeIntegridade';
    this.problemas = lista;
  }
}

/**
 * Abre o schema, verifica os três fatos do §4.B B2 e aplica migrations
 * pendentes. Aborta em vez de seguir com banco suspeito.
 *
 * ⛔ A ORDEM É: migrar, DEPOIS verificar. Ela é o inverso da versão SQLite, e a
 * inversão é obrigatória — lá `verificarIntegridade` conferia o ARQUIVO, que
 * existe antes de qualquer migration. Aqui ela confere "não há migration
 * pendente", que é falso por definição num schema recém-criado. Verificar antes
 * faria todo provisionamento de assinante novo abortar na própria criação.
 *
 * ⚠️ `antesDeAplicar` é o resguardo do `core/migracoes.mjs`, e ele é
 * OBRIGATÓRIO num schema que já tem histórico. Passar `null` aqui não é
 * negligência: schema novo não tem o que resguardar, e schema povoado faz o
 * executor lançar em vez de migrar sem cópia. Quem migra frota povoada injeta
 * o `pg_dump` (O.7).
 *
 * ## ⛔ `aplicarMigrations: false` — e por que ele EXISTE
 *
 * Em servidor de processo único, migrar na subida era seguro: havia UMA subida.
 * Numa função do Vercel não há: N instâncias sobem ao mesmo tempo num pico de
 * tráfego, e todas elas tentariam aplicar a mesma migration pendente. O
 * executor põe cada migration numa transação, então o `insert into _migrations`
 * de duas delas colide na chave primária — a que perde recebe erro, e a
 * requisição do cliente vira 500 por uma corrida que não é dele.
 *
 * ⛔ Por isso a função do Vercel passa `false`: ela **verifica** a versão e
 * **recusa servir** se houver pendência, em vez de tentar consertar. Quem migra
 * é um passo de deploy, serializado, à mão — `npm run banco:preparar` e
 * `npm run migrar:frota`.
 *
 * ⚠️ O provisionamento de um assinante NOVO continua migrando, e não é exceção
 * à regra: ali o schema acabou de ser criado por aquela requisição, e não há
 * segunda instância disputando um schema que ainda não existia.
 */
export async function prepararBanco({
  schema = SCHEMA_REGISTRO,
  dirMigrations = DIR_MIGRATIONS,
  dirImportar = DIR_IMPORTAR_PADRAO,
  dirAnexos = DIR_ANEXOS_PADRAO,
  antesDeAplicar = null,
  aplicarMigrations = true,
  pendentesPermitidas = [],
  criarSeFaltar = false,
  somenteLeitura = false,
  pool = null,
  silencioso = false,
} = {}) {
  const conferir = async (banco, resultadoMigracao, criado, registrarAbertura = true) => {
    const integridade = await verificarIntegridade(banco, {
      pendentes: (await migracoesPendentes(banco, dirMigrations)).filter((nome) => !pendentesPermitidas.includes(nome)),
    });
    if (!integridade.ok) {
      throw new ErroDeIntegridade(integridade.problemas);
    }

    // `_saude` não existe no schema da plataforma; só no do assinante.
    if (registrarAbertura) {
      try {
        await banco.executar('update _saude set ultima_abertura = $1 where id = 1', [new Date().toISOString()]);
      } catch {
        // Schema do registro, ou schema recém-criado por uma migration futura.
      }
    }

    return {
      db: banco,
      schema: banco.schema,
      criado,
      dirImportar,
      dirAnexos,
      versaoSchema: await versaoDoSchema(banco),
      migracoesAplicadas: resultadoMigracao.aplicadas,
      backupPreMigracao: resultadoMigracao.backup,
      /**
       * ⛔ SEMPRE `null` até a O.7. O backup automático de 24 h era `VACUUM INTO`
       * num arquivo; em Postgres é `pg_dump --schema`, que é processo externo e
       * ainda não existe nesta máquina (P8). O campo fica para que a resposta de
       * `/api/estado` não mude de forma, e `null` é a resposta honesta: não há
       * backup automático hoje.
       */
      ultimoBackupAutomatico: null,
    };
  };

  // A validação de handle existente não provisiona, migra nem registra abertura.
  // READ ONLY pertence somente a esta transação; o handle devolvido segue normal.
  if (somenteLeitura) {
    if (criarSeFaltar) throw new ErroDeIntegridade(['validação somente leitura não pode criar schema']);
    const banco = abrir(schema, { pool });
    try {
      return await transacao(banco, async () => {
        if (!await banco.um('select 1 from pg_namespace where nspname = $1', [schema])) {
          throw new ErroDeIntegridade(['o schema esperado não existe para validação']);
        }
        return conferir(banco, { aplicadas: [], backup: null }, false, false);
      }, { somenteLeitura: true, repetivel: true });
    } catch (e) { await fechar(banco);throw e; }
  }

  /**
   * ⛔ O SCHEMA TEM DE EXISTIR ANTES DA PRIMEIRA CONSULTA. Não é zelo.
   *
   * `abrir` monta `search_path = '<schema>, util, extensions'`, e o Postgres
   * IGNORA EM SILÊNCIO um schema que não existe: todo nome sem qualificação
   * passa a resolver em `util`. Medido em 21/08/2026 — `prepararTenant` de um
   * slug inexistente devolveu `versaoSchema: 2`, `migracoesAplicadas: []` e
   * `select count(*) from categorias` respondeu 62, porque `util` tinha um
   * schema de assinante inteiro dentro, deixado por este mesmo defeito.
   *
   * ⚠️ O efeito é o colapso do ADR-0041: **todo** assinante sem schema
   * compartilharia as MESMAS tabelas, lendo e escrevendo o dado um do outro,
   * sem um único erro para denunciá-lo.
   *
   * `criarSeFaltar` é para UM caminho só: o resolvedor de subdomínio, onde o
   * schema de quem pagou e nunca apareceu nasce na primeira requisição dele.
   * Em qualquer outro, faltar schema é defeito, e defeito tem de doer.
   */
  let criado = false;
  if (!(await nomeDeSchemaExiste(schema, { pool }))) {
    if (!criarSeFaltar) {
      throw new ErroDeIntegridade([
        `o schema "${schema}" não existe. Sem ele, o search_path resolveria em `
        + '`util` e o banco deste assinante seria o de todos os outros.',
      ]);
    }
    if (schema === SCHEMA_REGISTRO) throw new ErroDeIntegridade(['o schema do registro não existe']);
    const bancoNovo = abrir(schema, { pool: pool ?? poolProvisionamento() });
    criado = await transacao(bancoNovo, async (b) => {
      await b.um('select pg_advisory_xact_lock(hashtextextended($1, 0))', [schema]);
      if (await b.um('select 1 from pg_namespace where nspname = $1', [schema])) return false;
      await b.um('select util.criar_schema_de_tenant($1)', [schema.slice('tenant_'.length)]);
      await migrar(b, dirMigrations);
      return true;
    });
  }

  const banco = abrir(schema, { pool });

  const resultadoMigracao = aplicarMigrations && !criarSeFaltar
    ? await migrar(banco, dirMigrations, {
      antesDeAplicar,
      aoAplicar: (nome, ms) => {
        if (!silencioso) log.info('migracoes', `aplicada ${nome} (${ms}ms)`);
      },
    })
    : { aplicadas: [], backup: null };

  try { return await conferir(banco, resultadoMigracao, criado); }
  catch (e) { await fechar(banco);throw e; }
}

/**
 * Atalho: prepara o schema de um assinante a partir do slug.
 *
 * ⛔ `dirMigrations` é DEFAULT, não imposição — e essa palavra estava trocada.
 *
 * A versão anterior escrevia `{ ...opcoes, dirMigrations: DIR_MIGRATIONS }`, com
 * o literal DEPOIS do espalhamento: o `dirMigrations` de quem chamava era
 * sobrescrito em silêncio. `migrarTenants({ dirMigrations })` documenta o
 * parâmetro, o põe no relatório como `dirMigrations` e **nunca o usava** — a
 * frota migrava sempre pelo diretório embutido, e o relatório afirmava outra
 * coisa. Medido na Fase Q, com uma migration de teste que jamais era aplicada.
 */
export function prepararTenant(slug, { dirMigrations = DIR_MIGRATIONS, ...opcoes } = {}) {
  return prepararBanco({ ...opcoes, schema: schemaDoTenant(slug), dirMigrations });
}

/** Atalho: prepara o schema da plataforma. */
export function prepararRegistro(opcoes = {}) {
  return prepararBanco({ ...opcoes, schema: SCHEMA_REGISTRO, dirMigrations: DIR_MIGRATIONS_REGISTRO });
}

/**
 * O CONTEXTO da aplicação, separado do servidor HTTP.
 *
 * ⛔ A separação nasceu na O.5 e não é cosmética: a função do Vercel não tem
 * servidor. Ela recebe `Request` e devolve `Response`, e o que ela precisa é
 * exatamente isto — o `ctx` que `criarManipulador` consome. Enquanto os dois
 * vinham juntos, usar o roteador fora de um `http.Server` exigia construir um
 * servidor que nunca escutaria, só para jogar fora.
 */
export function criarContexto(preparado, {
  porta = 0,
  hosts = [],
  segredoProvisionamento = '',
  tenant = null,
  registro = null,
  stripe = null,
  telegram = null,
  resolvedor = null,
  buscarStripe = null,
  emailCadastro = null,
  googleOAuth = null,
  buscarGoogle = undefined,
  enviarEmailCadastro = null,
  agoraEmailCadastro = () => new Date(),
  buscarTelegram = null,
  loopbackHttp = false,
  openFinanceFicticio = false,
} = {}) {
  const ctx = {
    /** A exceção de dev para `http://` em loopback. Ver `YF_DEV_LOOPBACK_HTTP`. */
    loopbackHttp,
    openFinanceFicticio: openFinanceFicticio === true,
    db: preparado.db,
    /**
     * O resolvedor de assinante por subdomínio (`http/tenants.mjs`), ou `null`.
     *
     * ⚠️ `null` é o modo de UM assinante por processo — o do ADR-0040, e o que
     * o entrypoint faz quando `YF_DOMINIO_ASSINANTES` não é declarada. A
     * presença dele troca DUAS coisas ao mesmo tempo: de qual schema a
     * requisição sai, e quem autoriza criar a primeira conta. As duas ficam em
     * `rotas.mjs`, e nenhuma outra parte do app olha para este campo.
     */
    resolvedor,
    /**
     * O handle do schema `registro` — os assinantes, os admins e os eventos do
     * Stripe. `null` quando não há quem assine.
     *
     * Fica separado de `db` de propósito, e a separação é a regra 11 do README:
     * é ele que o webhook do Stripe escreve, e nada de cobrança pode encostar
     * no schema financeiro do cliente. Uma rota que confundir os dois grava a
     * mensalidade do produto dentro do extrato de quem paga.
     *
     * ⛔ Em Postgres a separação ficou FÍSICA de um jeito que em SQLite era
     * convenção: são dois schemas, nunca no mesmo `search_path`, sem FK e sem
     * JOIN possível entre eles (regra 19).
     */
    registro,
    /**
     * A configuração do Stripe: `{ webhookSecret, chaveSecreta, priceId }`.
     * `null` quando a cobrança não está configurada.
     *
     * Guardada no contexto e não lida de `process.env` dentro da rota, pelo
     * mesmo motivo de `segredoProvisionamento`: a configuração é validada na
     * SUBIDA e o app recusa iniciar sem. Ler tarde faria a falta de uma
     * variável virar um 500 na primeira cobrança, e não um erro de boot.
     */
    stripe,
    /**
     * A configuração do Telegram: `{ segredoWebhook }`, ou `null`.
     *
     * ⛔ `null` DESLIGA `POST /api/telegram/webhook`, e a rota responde 404 — não
     * 401. Uma rota pública que responde 401 confirma que existe algo atrás
     * dela; para quem não configurou o assistente, ela não está lá.
     *
     * ⚠️ Guardada no contexto e não lida de `process.env` dentro da rota, pela
     * mesma razão de `stripe` e de `segredoProvisionamento`: a configuração é
     * validada na SUBIDA, e ler tarde faria a falta de uma variável virar um 500
     * na primeira mensagem em vez de um erro de boot.
     */
    telegram,
    /**
     * O `fetch` que a borda do Telegram usa, ou `null`.
     *
     * `null` significa "o de verdade" — `integracoes/telegram.mjs` tem
     * `globalThis.fetch` como default de parâmetro. Ele existe para que o teste
     * exercite a ROTA inteira sem tocar a Bot API, exatamente como
     * `buscarStripe` faz do outro lado.
     */
    buscarTelegram,
    /**
     * O `fetch` que a borda do Stripe usa, ou `null`.
     *
     * `null` significa "o de verdade" — `integracoes/stripe.mjs` tem
     * `globalThis.fetch` como default de parâmetro. Ele existe para que o teste
     * do portal exercite a ROTA inteira sem tocar a conta do Stripe, que é
     * proibido: o conector deste ambiente está em LIVE.
     */
    buscarStripe,
    googleOidc: googleOAuth && resolvedor?.origemCadastro
      ? criarGoogleOidc({ ...googleOAuth, origem: resolvedor.origemCadastro }, buscarGoogle) : null,
    enviarEmailCadastro: enviarEmailCadastro ?? criarTransporteDeCadastro(emailCadastro ?? undefined),
    agoraEmailCadastro,
    /**
     * De QUEM é este schema. `null` quando não há assinante.
     *
     * Não é rótulo: é o que vincula o access token ao assinante. Sem ele, um
     * token emitido para um cliente vale para todos os outros servidos pela
     * mesma instância — ver `emitirAccess` em `dominio/auth.mjs`, que traz a
     * medição.
     */
    tenant,
    /**
     * ⛔ `caminhoBanco` e `dirBackups` NÃO existem mais no contexto. Ver o
     * comentário de `DIR_IMPORTAR_PADRAO`: os campos de caminho que sobraram na
     * RESPOSTA saem `null` cravado (invariante 23), e os que sumiram daqui
     * sumiram porque o volume sumiu.
     */
    schema: preparado.schema,
    dirImportar: preparado.dirImportar,
    dirAnexos: preparado.dirAnexos,
    hosts,
    segredoProvisionamento,
    // Sempre TLS de verdade em produção (Vercel termina o TLS); em teste, o
    // atributo `Secure` no `Set-Cookie` não é aplicado pelo cliente HTTP cru.
    cookieSeguro: true,
    // As invariantes de REGRA (soma de parcelas, pagamento fora do resultado,
    // fatura no mês certo). Elas cuidam do SIGNIFICADO; o `integrity_check` que
    // cuidava do arquivo morreu com o arquivo.
    invariantes: verificarInvariantes,
    ultimoBackupAutomatico: preparado.ultimoBackupAutomatico,
    iniciadoEm: new Date().toISOString(),
    porta,
  };
  return ctx;
}

/**
 * O contexto MAIS um `http.Server` em volta. É o que o teste usa, porque ele
 * precisa de uma porta de verdade para bater com `http.request`.
 */
export function criarServidor(preparado, opcoes = {}) {
  const ctx = criarContexto(preparado, opcoes);
  const servidor = http.createServer(criarManipulador(ctx));
  return { servidor, ctx };
}

/** O loopback: onde o servidor de TESTE escuta (nunca precisa ser alcançável de fora). */
export const ENDERECO = '127.0.0.1';

/**
 * A ÚNICA ocorrência de endereço aberto em código no projeto inteiro, e o
 * portão `DoD — o endereço de escuta` existe para que continue sendo uma só.
 */
export const ENDERECO_HOSPEDADO = ['0', '0', '0', '0'].join('.');

export function escutar(servidor, porta, endereco = ENDERECO) {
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
    servidor.listen(porta, endereco);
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

/**
 * Fecha o servidor e solta o handle.
 *
 * ⛔ NÃO fecha o pool, e a diferença importa: o pool é módulo-global e vive
 * além de qualquer servidor (armadilha 64). Quem o fecha é `conexao.fechar()`,
 * no fim do PROCESSO. Fechá-lo aqui derrubaria a conexão de todo mundo.
 */
export function fecharTudo(servidor, banco) {
  return new Promise((resolve) => {
    servidor.close(async () => {
      try {
        await fechar(banco);
      } catch {
        // já solto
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
