/**
 * proxy.mjs — a API inteira, numa função só do Vercel (O.5, ADR-0060).
 *
 * ## ⛔ ELE DEIXOU DE SER UM PROXY, e o nome do arquivo ficou
 *
 * Até a Fase O este arquivo ENCAMINHAVA `/api/*` para uma API que rodava noutro
 * host — porque a API era `node:sqlite` síncrono e precisava de disco
 * persistente. Com Postgres não precisa mais: a API roda AQUI, e o salto de
 * rede a mais desapareceu junto com o host separado.
 *
 * O nome continua `proxy.mjs` porque `vercel.json` roteia `/api/(.*)` para
 * `/api/proxy` por `rewrites`, e renomear os dois ao mesmo tempo é a classe de
 * mudança que quebra produção por um detalhe de configuração. ⚠️ Renomear é
 * seguro e é bem-vindo — mas num commit só para isso, não junto com a migração.
 *
 * `API_ORIGIN` deixou de existir. A API está na mesma origem, e é isso que
 * mantém de pé, de graça, as três coisas que o cabeçalho antigo listava: o
 * `app.js` só falando com a própria origem por caminho relativo, nenhuma
 * allowlist de CORS para manter, e o cookie de refresh em `SameSite=Strict`.
 *
 * ## ⛔ O RUNTIME É NODE, e não Edge
 *
 * A versão anterior declarava `runtime: 'edge'`. Não serve mais: o driver `pg`
 * abre socket TCP, e Edge não tem. Node é o default do Vercel (Fluid Compute),
 * roda nas mesmas regiões e custa o mesmo.
 *
 * ## ⛔ POR QUE O CONTEXTO É MÓDULO-GLOBAL
 *
 * Fluid Compute reaproveita a instância entre invocações. Montar o contexto
 * dentro do handler abriria um handle novo — e, pior, rodaria o bootstrap do
 * painel — a cada requisição. É a mesma razão do pool de `core/conexao.mjs`
 * (armadilha 64), um nível acima.
 *
 * ⚠️ A promessa é guardada, não o resultado: duas invocações concorrentes num
 * cold start pegam a MESMA promessa e esperam nela, em vez de montarem dois
 * contextos em paralelo.
 *
 * ## ⛔ ESTA FUNÇÃO NÃO APLICA MIGRATION
 *
 * N instâncias sobem ao mesmo tempo num pico. Todas tentariam aplicar a mesma
 * migration pendente, e o `insert into _migrations` de duas delas colidiria na
 * chave primária — a que perdesse devolveria 500 ao cliente por uma corrida que
 * não é dele. Ela **verifica** e **recusa servir** se houver pendência
 * (`ErroDeIntegridade`, 503). Quem migra é passo de deploy: `npm run
 * banco:preparar` e `npm run migrar:frota`.
 */
import { Readable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import {
  prepararBanco,
  prepararTenant,
  criarContexto,
  lerVersaoDoPacote,
  ErroDeIntegridade,
  DIR_MIGRATIONS_REGISTRO,
} from '../src/app.mjs';
import { SCHEMA_REGISTRO, nomeDeSchemaExiste } from '../src/core/esquemas.mjs';
import { schemaDoTenant, transacao } from '../src/core/banco.mjs';
import { criarManipulador } from '../src/http/rotas.mjs';
import { carregarEnv } from '../src/core/env.mjs';
import { ambienteHospedado, protecaoHospedadaObrigatoria } from '../src/core/ambiente-hospedado.mjs';
import { verificarPapeisDeProducao } from '../src/core/conexao.mjs';
import { configuracaoDeChaves } from '../src/core/chaves-dados.mjs';
import { configHospedado, ErroDeConfiguracao } from '../src/core/modo.mjs';
import { criarResolvedor } from '../src/http/tenants.mjs';
import { CANAIS_META, configMeta } from '../src/integracoes/meta-mensagens.mjs';
import { garantirAdminInicial, limparSessoes as limparSessoesDeAdmin, quantos as quantosAdmins } from '../src/dominio/admin.mjs';
import { definirSegredoDeAcesso } from '../src/dominio/auth.mjs';
import * as log from '../src/core/log.mjs';

/**
 * ⛔ Node, não Edge — ver o cabeçalho.
 *
 * `maxDuration` fica no teto do plano Hobby (60 s). ⚠️ Não é generosidade: o
 * provisionamento de um assinante novo cria schema E roda duas migrations, e
 * foi medido em ~700 ms contra `sa-east-1`. O default antigo de 10 s daria
 * margem, mas uma migration futura mais pesada cairia no timeout **no meio de
 * um `create schema`** — e é aí que sobra um schema sem dono.
 */
export const config = { runtime: 'nodejs', maxDuration: 60 };

/** A promessa do contexto, criada uma vez. Ver o cabeçalho. */
let contextoPromessa = null;
// Identifica somente esta instância, sem relação com usuário, tenant ou banco.
const instanciaDiagnostica = randomUUID();

function diagnosticoPermitido() {
  if (process.env.YF_DIAGNOSTICO_HTTP !== '1' || process.env.YF_AMBIENTE !== 'homologacao') return false;
  try {
    const ambiente = ambienteHospedado();
    return Boolean(ambiente.plataforma) && ambiente.ambiente === 'homologacao';
  } catch {
    return false;
  }
}

async function montarContexto() {
  carregarEnv();
  const cfg = configHospedado();
  // A versão com os canais desligados serve antes e depois da migração.
  // Ambos exigem a migration do registro. A do tenant é própria do Instagram.
  const metaAtiva = CANAIS_META.some((canal) => configMeta(canal));
  const whatsappAtivo = Boolean(configMeta('whatsapp'));
  const pendentesRegistro = ['011-atendimento.sql', '012-encerramento-atendimento.sql',
    '014-adesao-cobranca-live.sql', ...(metaAtiva ? [] : ['006-canais-meta.sql']),
    ...(whatsappAtivo ? [] : ['015-whatsapp-entregas.sql'])];
  const pendentesTenant = configMeta('instagram') ? [] : ['007-canal-instagram.sql'];
  if (protecaoHospedadaObrigatoria()) {
    configuracaoDeChaves({ obrigatoria: true });
    await verificarPapeisDeProducao();
  }
  // ⛔ Antes de qualquer token: no Vercel há várias instâncias, e todas
  // precisam assinar com o mesmo segredo (medido no preview em 03/12/2026).
  if (cfg.segredoAccess) definirSegredoDeAcesso(cfg.segredoAccess);

  log.info('app', `yFinnance v${lerVersaoDoPacote()} — função do Vercel`);
  log.info('app', `hosts aceitos: ${cfg.hosts.join(', ')}`);

  /**
   * O schema do REGISTRO, aberto sempre.
   *
   * ⚠️ Mesmo sem multi-assinante: é ele que o webhook do Stripe escreve, e a
   * cobrança existe nos dois modos. O que `YF_DOMINIO_ASSINANTES` liga é a
   * resolução por `Host`, não a cobrança.
   */
  const registroPreparado = await prepararBanco({
    schema: SCHEMA_REGISTRO,
    dirMigrations: DIR_MIGRATIONS_REGISTRO,
    aplicarMigrations: false,
    pendentesPermitidas: pendentesRegistro,
    silencioso: true,
  });
  const registro = registroPreparado.db;

  /**
   * ⛔ O BOOTSTRAP DO PAINEL, uma vez por instância.
   *
   * Aqui e não no handler: `ADMIN_SENHA_HASH` malformada tem de derrubar a
   * MONTAGEM, com a mensagem certa, e não virar um 500 na primeira tentativa de
   * login — momento em que a mensagem já não chega a quem configurou.
   *
   * ⚠️ A ausência das duas variáveis NÃO impede a subida, e não é
   * inconsistência: sem elas o painel não abre para ninguém, que é o estado
   * seguro. O que não se admite é configuração PELA METADE — ela promete uma
   * porta protegida que não existe.
   */
  const { boot, totalAdmins } = await transacao(registro, async b => {
    const boot = await garantirAdminInicial(b);
    await limparSessoesDeAdmin(b);
    return { boot, totalAdmins: await quantosAdmins(b) };
  });
  if (boot?.criado) log.aviso('admin', `administrador inicial criado: #${boot.admin_id}`);
  if (totalAdmins === 0) {
    log.aviso('admin', 'NENHUM ADMINISTRADOR CADASTRADO — o painel /admin não abre para ninguém.');
  }

  let resolvedor = null;
  /**
   * ⛔ `preparado` É O BANCO DO CLIENTE, e ele NÃO pode ser o do registro.
   *
   * Aqui morava o achado E-2 da Fase S: esta variável nascia valendo
   * `registroPreparado` e, no modo de um assinante, ficava assim. `ctx.db`
   * passava a ser o schema do REGISTRO — que tem `assinantes`, `admins` e
   * `stripe_eventos`, e não tem `usuarios`, `contas` nem `transacoes`. A
   * primeira coisa que `rotas.mjs` faz numa rota de API é `quantosUsuarios`, e
   * o resultado era `relation "usuarios" does not exist`: **500 em toda rota de
   * dados**, com uma mensagem que fala de tabela e não de configuração.
   *
   * ⚠️ Não é defeito do Vercel: `servidor-hospedado.mjs` tinha a mesma
   * montagem. O que o Vercel fez foi ser o primeiro lugar onde o modo de um
   * assinante rodou de verdade — no resto, as fixtures sempre preparavam um
   * tenant e passavam ELE, então a suíte inteira media um caminho que nenhum
   * entrypoint percorria.
   *
   * Sem valor inicial de propósito: `configHospedado` garante que exatamente um
   * dos dois modos foi escolhido, e cada ramo abaixo atribui o seu. Um default
   * aqui seria o mesmo erro de novo, escrito de outro jeito.
   */
  let preparado;

  if (cfg.dominioAssinantes || cfg.origemCadastro) {
    resolvedor = criarResolvedor({
      dominio: cfg.dominioAssinantes,
      origemCadastro: cfg.origemCadastro,
      hostsCadastroAlternativos: cfg.hostsCadastroAlternativos,
      assinanteLegado: cfg.assinanteLegado,
      registro,
      // O schema de cada assinante nasce por ESTA função, e não por uma cópia:
      // duas versões de "como nasce o banco de um assinante" divergiriam na
      // primeira migration nova.
      //
      // ⚠️ `aplicarMigrations` fica LIGADO aqui, e é a única exceção à regra do
      // cabeçalho: o schema acabou de ser criado por esta requisição, e não há
      // segunda instância disputando um schema que ainda não existia. Um
      // assinante novo sem as migrations seria um schema vazio — sem as 62
      // categorias, sem `_saude`, sem nada.
      // ⛔ `criarSeFaltar` é o que torna VERDADE o "o schema nasce na primeira
      // requisição" que este app afirma em dois comentários desde a Fase O — e
      // que nenhuma linha de código cumpria. Sem ele, quem pagou pelo webhook e
      // nunca apareceu chega aqui sem schema, o `search_path` resolve em `util`
      // e o banco dele passa a ser o de todo mundo (achado B-4 da Fase Q).
      preparar: ({ tenant, silencioso }) => prepararTenant(tenant, {
        silencioso, criarSeFaltar: true, pendentesPermitidas: pendentesTenant,
      }),
      verificarExistente: ({ tenant, silencioso }) => prepararTenant(tenant, {
        silencioso, somenteLeitura: true, pendentesPermitidas: pendentesTenant,
      }),
    });
    log.info('app', 'MULTI-ASSINANTE ligado');
    // No modo multi-assinante o banco base não é de ninguém: quem responde por
    // uma requisição é o resolvedor, e `ctx.db` nunca é lido para dado de
    // cliente. O registro serve de base porque é o handle que já está aberto.
    preparado = registroPreparado;
  } else {
    log.info('app', 'multi-assinante DESLIGADO (YF_DOMINIO_ASSINANTES não declarada) —');
    log.info('app', 'esta função serve um assinante.');
    /**
     * ⛔ `criarSeFaltar: true`, pelo mesmo motivo do ramo de cima e por mais um.
     *
     * O de cima: um schema que não existe resolve em `util` pelo `search_path`,
     * em silêncio, e o banco de um passa a ser o de todos (achado B-4).
     *
     * O daqui: este é o PRIMEIRO deploy de um assinante único, e exigir que
     * alguém crie o schema à mão antes da primeira requisição faria a subida
     * depender de um passo que não está escrito em lugar nenhum — e a falha
     * seria justamente o 500 opaco que o E-2 acabou de custar.
     */
    /**
     * ## ⛔ E `aplicarMigrations` SÓ quando este boot cria o schema
     *
     * `prepararTenant` migra por default, e deixar assim contradiria o
     * cabeçalho deste arquivo em cheio: N instâncias sobem num pico, todas
     * tentariam aplicar a mesma migration pendente, e o `insert into
     * _migrations` de duas delas colidiria na chave primária. A que perdesse
     * devolveria 500 por uma corrida que não é do cliente.
     *
     * A pergunta "o schema já existia?" é feita ANTES, e a resposta decide:
     *
     *   · **não existia** → este boot o cria, e migra o que acabou de criar.
     *     Não há segunda instância disputando um schema que não existia até
     *     agora. É a mesma exceção, pela mesma razão, do ramo de cima;
     *   · **já existia**  → NÃO migra. `prepararBanco` ainda VERIFICA, e recusa
     *     servir com `ErroDeIntegridade` (503) se houver pendência. Quem migra
     *     é passo de deploy: `npm run banco:preparar` e `npm run migrar:frota`.
     *
     * ⚠️ Sem esta divisão, TODA subida de TODA instância rodaria as migrations
     * — não só depois de um deploy com migration nova, mas sempre. Foi o que o
     * achado E-8 pegou: um 500 na primeiríssima requisição, com o schema
     * nascendo debaixo dela.
     */
    const schemaJaExistia = await nomeDeSchemaExiste(schemaDoTenant(cfg.assinante));
    preparado = await prepararTenant(cfg.assinante, {
      silencioso: true,
      criarSeFaltar: true,
      aplicarMigrations: !schemaJaExistia,
      pendentesPermitidas: pendentesTenant,
    });
    if (!schemaJaExistia) log.aviso('app', 'schema do assinante criado nesta subida');
  }

  const ctx = criarContexto(preparado, {
    porta: 0,
    hosts: cfg.hosts,
    segredoProvisionamento: cfg.segredo,
    /**
     * ⛔ `tenant` NÃO é rótulo: é o que vincula o access token ao assinante.
     *
     * Sem ele, `verificarAccess` recusaria todo token de titular no modo de um
     * assinante — o vínculo que `emitirAccess` grava não teria contra o que ser
     * conferido. `null` continua sendo o certo no modo multi-assinante, onde
     * quem preenche isto é a resolução por `Host`, requisição a requisição.
     */
    tenant: cfg.assinante,
    registro,
    resolvedor,
    stripe: cfg.stripe,
    emailCadastro: cfg.emailCadastro,
    googleOAuth: cfg.googleOAuth,
    telegram: cfg.telegram,
    loopbackHttp: cfg.loopbackHttp,
    openFinanceFicticio: cfg.openFinanceFicticio,
  });

  return { ctx, manipular: criarManipulador(ctx) };
}

function contexto() {
  if (!contextoPromessa) {
    contextoPromessa = montarContexto().catch((e) => {
      // ⛔ Uma montagem que falhou NÃO fica em cache. Sem isto, um erro
      // transitório (um pico de latência no banco durante o cold start) fixaria
      // a instância inteira em erro até ela ser reciclada, e todas as
      // requisições dela responderiam o mesmo 503 para sempre.
      contextoPromessa = null;
      throw e;
    });
  }
  return contextoPromessa;
}

// ---------------------------------------------------------------------------
// O ADAPTADOR — a fronteira entre a plataforma e o `(req, res)` que `rotas.mjs` fala
//
// ⛔ A superfície é MINÚSCULA de propósito, e foi medida antes de escrever:
// `rotas.mjs` usa de `req` só `headers`, `method`, `url`, `on` e `destroy`; e de
// `res` só `writeHead`, `end`, `statusCode` e `headersSent`. Reescrever o
// roteador para falar Web nativamente custaria tocar 103 rotas já testadas para
// comprar nada.
//
// ## ⛔ ELE ATENDE ÀS DUAS FORMAS, e a razão é um defeito de produção (C-24)
//
// A versão anterior atendia a UMA: `servir(request)`, um argumento, um `Request`
// da Web. O runtime do Vercel invoca no estilo **Node**, `(req, res)` — e a
// diferença não aparece na subida, aparece em cada requisição:
//
//   TypeError: Invalid URL
//       at comoRequisicaoNode (file:///var/task/api/proxy.mjs:192:15)
//       code: 'ERR_INVALID_URL', input: '/api/contas'
//
// `req.url` de um `IncomingMessage` é o CAMINHO, não uma URL absoluta. O app
// subia inteiro — o log de duas fases prova — e toda rota de API respondia 500.
//
// ⛔ No estilo Node o adaptador não adapta NADA: `req` e `res` vão direto ao
// roteador, porque ele já os fala nativamente. Traduzir Node → Web → Node seria
// trabalho para desfazer trabalho, e cada tradução é uma chance a mais de perder
// corpo, header ou status.
//
// ⚠️ O caminho Web fica vivo mesmo sem a plataforma usá-lo hoje: ele é o que um
// runtime de borda entregaria, e apagá-lo trocaria um 500 diagnosticado por um
// 500 novo no dia em que a invocação mudar. Ele custa 20 linhas e tem portão
// (`tests/adaptador.test.mjs`).
// ---------------------------------------------------------------------------

/**
 * A forma da invocação, decidida pelo SEGUNDO argumento e não pelo primeiro.
 *
 * ⚠️ Perguntar ao primeiro (`entrada instanceof Request`) seria frágil: o
 * `Request` global existe no Node 22 e um `IncomingMessage` não é instância de
 * nada reconhecível. Quem responde sem ambiguidade é `res`: no estilo Node ele
 * existe e sabe `writeHead`; no estilo Web ele não existe.
 */
function ehRespostaNode(saida) {
  return Boolean(saida) && typeof saida.writeHead === 'function' && typeof saida.end === 'function';
}

/**
 * ⛔ O `Host` vem de `x-forwarded-host` quando ele existe.
 *
 * A plataforma reescreve `host` para o domínio interno do deploy, e a camada 3
 * de `seguranca.mjs` confere `Host` contra a allowlist — com o valor reescrito,
 * TODA requisição levaria 403. Pior que o 403: a resolução de assinante por
 * subdomínio leria o host errado e serviria o schema de outro.
 *
 * Vale nas duas formas de invocação, e por isso mora numa função só: duas
 * cópias divergiriam, e a que divergisse seria a que ninguém está olhando.
 */
function corrigirHost(cabecalhos) {
  const encaminhado = cabecalhos['x-forwarded-host'];
  if (encaminhado) cabecalhos.host = encaminhado;
  return cabecalhos;
}

/**
 * `Request` da Web → algo com cara de `http.IncomingMessage`.
 *
 * ⚠️ `Readable.fromWeb` só entra quando há corpo. Um GET tem `request.body`
 * nulo, e `fromWeb(null)` lança — o que transformaria toda leitura em erro
 * antes mesmo de a rota existir.
 *
 * ⛔ A BASE do `new URL` não é decoração. Ela é o que torna esta linha imune ao
 * C-24: com base, tanto uma URL absoluta quanto um caminho relativo resolvem, e
 * `ERR_INVALID_URL` deixa de ser possível. A base é descartada logo em seguida
 * — só `pathname` e `search` seguem adiante. Há portão de texto sobre isto em
 * `tests/adaptador.test.mjs`.
 */
function comoRequisicaoNode(request, origensGoogle) {
  const url = new URL(request.url, 'http://adaptador.invalido');
  const temCorpo = request.body && !['GET', 'HEAD'].includes(request.method.toUpperCase());
  const fluxo = temCorpo ? Readable.fromWeb(request.body) : Readable.from([]);

  const cabecalhos = Object.create(null);
  for (const [nome, valor] of request.headers) cabecalhos[nome.toLowerCase()] = valor;

  fluxo.headers = corrigirHost(cabecalhos);
  fluxo.method = request.method;
  fluxo.origensGoogle = origensGoogle;
  fluxo.url = url.pathname + url.search;
  // `socket` existe porque código que loga conexão costuma tocá-lo. Uma função
  // não tem socket exposto; `null` é a resposta honesta.
  fluxo.socket = null;
  return fluxo;
}

/**
 * Algo com cara de `http.ServerResponse` que, no `end`, resolve uma `Response`.
 *
 * ⚠️ Exportado para `tests/adaptador.test.mjs`, e só para isso: o tratamento de
 * `Set-Cookie` em array é a parte que um teste de rota não alcança.
 */
export function coletorDeResposta() {
  let resolver;
  const pronta = new Promise((r) => { resolver = r; });

  const res = {
    statusCode: 200,
    headersSent: false,
    _cabecalhos: {},
    writeHead(status, cabecalhos = {}) {
      this.statusCode = status;
      this._cabecalhos = cabecalhos ?? {};
      this.headersSent = true;
      return this;
    },
    end(corpo) {
      this.headersSent = true;
      const saida = new Headers();
      for (const [nome, valor] of Object.entries(this._cabecalhos)) {
        // ⛔ `Set-Cookie` é o único header que pode repetir e NÃO pode ser
        // juntado por vírgula: a data do `Expires` tem vírgula dentro. Quando
        // ele vem como array, cada valor vira uma linha própria.
        if (Array.isArray(valor)) for (const v of valor) saida.append(nome, v);
        else saida.set(nome, valor);
      }
      resolver(new Response(corpo ?? null, { status: this.statusCode, headers: saida }));
      return this;
    },
  };

  return { res, pronta };
}

const CABECALHOS_DE_ERRO = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

/**
 * O erro de infraestrutura, nas DUAS formas.
 *
 * ⛔ Isto é o que a correção do C-24 não podia esquecer: os caminhos de erro
 * devolviam `Response`, e uma `Response` devolvida de um handler invocado no
 * estilo Node não vira resposta nenhuma — a plataforma ignora o retorno e o
 * cliente fica pendurado até o timeout. O 503 mais bem escrito do mundo não
 * chega a ninguém se sair pela porta errada.
 */
function erroDeInfra(saida, status, mensagem) {
  const corpo = JSON.stringify({ erro: mensagem });
  const id = log.idCorrelacao();
  const cabecalhos = id ? { ...CABECALHOS_DE_ERRO, 'X-Request-ID': id } : CABECALHOS_DE_ERRO;
  if (!ehRespostaNode(saida)) {
    return new Response(corpo, { status, headers: cabecalhos });
  }
  if (!saida.headersSent) {
    saida.writeHead(status, cabecalhos);
    saida.end(corpo);
  }
  return undefined;
}

/**
 * A fronteira, sem o contexto: recebe o manipulador POR PARÂMETRO.
 *
 * ⛔ Exportada para ser medida. `servir` resolve o contexto — banco, migrations,
 * bootstrap do painel — e nada disso pode ser pré-requisito para provar que uma
 * requisição atravessa a fronteira. É a mesma injeção que as integrações fazem
 * com `fetch`, um nível acima.
 *
 * No estilo Node devolve `undefined` (a resposta já foi escrita em `res`); no
 * estilo Web devolve a `Response`.
 */
export async function atender(manipular, entrada, saida, origensGoogle = null) {
  if (ehRespostaNode(saida)) {
    // ⛔ Nada é traduzido: `rotas.mjs` já fala Node. Só o `Host` é corrigido —
    // e é corrigido no lugar, porque o objeto que segue adiante é o mesmo.
    if (entrada?.headers) corrigirHost(entrada.headers);
    try {
      // ⛔ O `await` não é cerimônia: o roteador é `async`, e devolver antes de
      // ele terminar entrega a instância de volta à plataforma com a resposta
      // pela metade. `manipular` já trata o próprio erro e resolve — o `catch`
      // aqui cobre o que explodir ANTES de o despacho começar.
      await manipular(entrada, saida);
    } catch (e) {
      log.falha('http', 'exceção no adaptador Node', e);
      erroDeInfra(saida, 500, 'erro interno');
    }
    return undefined;
  }

  const { res, pronta } = coletorDeResposta();
  try {
    await manipular(comoRequisicaoNode(entrada, origensGoogle), res);
  } catch (e) {
    log.falha('http', 'exceção no adaptador Web', e);
    return erroDeInfra(null, 500, 'erro interno');
  }
  return pronta;
}

/**
 * ⛔ DOIS ARGUMENTOS, e o segundo é o que o Vercel entrega.
 *
 * Ver o cabeçalho do adaptador: o runtime invoca no estilo Node. `saida` fica
 * `undefined` quando quem invoca fala Web, e é assim que a forma é decidida.
 */
export default async function servir(entrada, saida, origensGoogle = null) {
  return servirComContexto(contexto, entrada, saida, { contextoReutilizado: contextoPromessa !== null, origensGoogle });
}

/** A mesma fronteira com obtenção de contexto injetável para provas sem banco. */
export function servirComContexto(obterContexto, entrada, saida, { contextoReutilizado = false, origensGoogle = null } = {}) {
  return log.comCorrelacao(() => servirRequisicao(obterContexto, entrada, saida, contextoReutilizado, origensGoogle));
}

async function servirRequisicao(obterContexto, entrada, saida, contextoReutilizado, origensGoogle) {
  const diagnostico = diagnosticoPermitido();
  const inicio = performance.now();
  let contextoMs = null;
  const medidas = () => {
    const agora = performance.now();
    return `yf_ctx;dur=${(contextoMs ?? agora - inicio).toFixed(1)}, yf_rota;dur=${(contextoMs === null ? 0 : agora - inicio - contextoMs).toFixed(1)}, yf_reuso;desc="${contextoReutilizado ? 1 : 0}", yf_instancia;desc="${instanciaDiagnostica}"`;
  };
  // No contrato Node os headers precisam ser acrescentados ANTES do envio.
  // Preserva os argumentos e arrays Set-Cookie do writeHead original.
  const writeHead = diagnostico && ehRespostaNode(saida) ? saida.writeHead : null;
  if (writeHead) {
    saida.writeHead = function (status, mensagemOuHeaders, headers) {
      const comMensagem = typeof mensagemOuHeaders === 'string';
      const existentes = comMensagem ? headers : mensagemOuHeaders;
      const novos = { ...(existentes ?? {}), 'Server-Timing': medidas() };
      return comMensagem ? writeHead.call(this, status, mensagemOuHeaders, novos) : writeHead.call(this, status, novos);
    };
  }
  const concluir = (resposta) => {
    if (diagnostico && resposta instanceof Response) resposta.headers.set('Server-Timing', medidas());
    return resposta;
  };
  try {
    let alvo;
    try {
      alvo = await obterContexto();
      contextoMs = performance.now() - inicio;
    } catch (e) {
      // ⛔ As três falhas de MONTAGEM são distinguidas, e não achatadas num 500.
      // Um deploy sem variável e um banco atrasado exigem ações diferentes de
      // quem está de plantão, e "500 Internal Server Error" não diz qual é qual.
      if (e instanceof ErroDeConfiguracao) {
        log.falha('app', 'configuração incompleta', e);
        return concluir(erroDeInfra(saida, 503, 'serviço temporariamente indisponível'));
      }
      if (e instanceof ErroDeIntegridade) {
        log.falha('app', 'falha de integridade', e);
        return concluir(erroDeInfra(saida, 503, 'serviço temporariamente indisponível'));
      }
      log.falha('app', 'falha ao montar o contexto', e);
      return concluir(erroDeInfra(saida, 503, 'o serviço não conseguiu iniciar. O erro está no log do servidor.'));
    }

    return concluir(await atender(alvo.manipular, entrada, saida, origensGoogle));
  } finally {
    if (writeHead) saida.writeHead = writeHead;
  }
}
