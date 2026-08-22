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
import {
  prepararBanco,
  prepararTenant,
  criarContexto,
  lerVersaoDoPacote,
  ErroDeIntegridade,
  DIR_MIGRATIONS_REGISTRO,
} from '../src/app.mjs';
import { SCHEMA_REGISTRO } from '../src/core/esquemas.mjs';
import { criarManipulador } from '../src/http/rotas.mjs';
import { carregarEnv } from '../src/core/env.mjs';
import { configHospedado, ErroDeConfiguracao } from '../src/core/modo.mjs';
import { criarResolvedor } from '../src/http/tenants.mjs';
import { garantirAdminInicial, limparSessoes as limparSessoesDeAdmin, quantos as quantosAdmins } from '../src/dominio/admin.mjs';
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

async function montarContexto() {
  carregarEnv();
  const cfg = configHospedado();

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
  const boot = await garantirAdminInicial(registro);
  if (boot?.criado) log.aviso('admin', `administrador inicial criado: #${boot.admin_id}`);
  await limparSessoesDeAdmin(registro);
  if ((await quantosAdmins(registro)) === 0) {
    log.aviso('admin', 'NENHUM ADMINISTRADOR CADASTRADO — o painel /admin não abre para ninguém.');
  }

  let resolvedor = null;
  let preparado = registroPreparado;

  if (cfg.dominioAssinantes) {
    resolvedor = criarResolvedor({
      dominio: cfg.dominioAssinantes,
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
      preparar: ({ tenant, silencioso }) => prepararTenant(tenant, { silencioso, criarSeFaltar: true }),
    });
    log.info('app', `MULTI-ASSINANTE ligado: <assinante>.${cfg.dominioAssinantes}`);
  } else {
    log.info('app', 'multi-assinante DESLIGADO (YF_DOMINIO_ASSINANTES não declarada) —');
    log.info('app', 'esta função serve UM assinante, e o cadastro exige X-Provisionamento.');
  }

  const ctx = criarContexto(preparado, {
    porta: 0,
    hosts: cfg.hosts,
    segredoProvisionamento: cfg.segredo,
    registro,
    resolvedor,
    stripe: cfg.stripe,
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
// O ADAPTADOR — `Request`/`Response` da Web ↔ o `(req, res)` que `rotas.mjs` fala
//
// ⛔ A superfície é MINÚSCULA de propósito, e foi medida antes de escrever:
// `rotas.mjs` usa de `req` só `headers`, `method`, `url`, `on` e `destroy`; e de
// `res` só `writeHead`, `end`, `statusCode` e `headersSent`. Reescrever o
// roteador para falar Web nativamente custaria tocar 103 rotas já testadas para
// comprar nada — o adaptador cabe em 60 linhas e não muda o que já está provado.
// ---------------------------------------------------------------------------

/**
 * `Request` da Web → algo com cara de `http.IncomingMessage`.
 *
 * ⚠️ `Readable.fromWeb` só entra quando há corpo. Um GET tem `request.body`
 * nulo, e `fromWeb(null)` lança — o que transformaria toda leitura em erro
 * antes mesmo de a rota existir.
 */
function comoRequisicaoNode(request) {
  const url = new URL(request.url);
  const temCorpo = request.body && !['GET', 'HEAD'].includes(request.method.toUpperCase());
  const fluxo = temCorpo ? Readable.fromWeb(request.body) : Readable.from([]);

  const cabecalhos = Object.create(null);
  for (const [nome, valor] of request.headers) cabecalhos[nome.toLowerCase()] = valor;

  /**
   * ⛔ O `Host` vem de `x-forwarded-host` quando ele existe.
   *
   * A plataforma reescreve `host` para o domínio interno do deploy, e a camada
   * 3 de `seguranca.mjs` confere `Host` contra a allowlist — com o valor
   * reescrito, TODA requisição levaria 403. Pior: a resolução de assinante por
   * subdomínio leria o host errado e serviria o schema errado.
   */
  const encaminhado = cabecalhos['x-forwarded-host'];
  if (encaminhado) cabecalhos.host = encaminhado;

  fluxo.headers = cabecalhos;
  fluxo.method = request.method;
  fluxo.url = url.pathname + url.search;
  // `socket` existe porque código que loga conexão costuma tocá-lo. Uma função
  // não tem socket exposto; `null` é a resposta honesta.
  fluxo.socket = null;
  return fluxo;
}

/**
 * Algo com cara de `http.ServerResponse` que, no `end`, resolve uma `Response`.
 */
function coletorDeResposta() {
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

function erroDeInfra(status, mensagem) {
  return new Response(JSON.stringify({ erro: mensagem }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export default async function servir(request) {
  let alvo;
  try {
    alvo = await contexto();
  } catch (e) {
    // ⛔ As três falhas de MONTAGEM são distinguidas, e não achatadas num 500.
    // Um deploy sem variável e um banco atrasado exigem ações diferentes de
    // quem está de plantão, e "500 Internal Server Error" não diz qual é qual.
    if (e instanceof ErroDeConfiguracao) {
      return erroDeInfra(503, `configuração incompleta neste deploy:\n${e.message}`);
    }
    if (e instanceof ErroDeIntegridade) {
      const pendentes = e.problemas.filter((p) => p.tipo === 'migracao_pendente').map((p) => p.detalhe);
      return erroDeInfra(
        503,
        pendentes.length
          ? `o banco está atrás do código: migration(s) pendente(s) — ${pendentes.join(', ')}. `
            + 'Esta função NÃO migra sozinha; rode `npm run banco:preparar` e `npm run migrar:frota`.'
          : `o banco falhou na verificação: ${e.problemas.map((p) => p.tipo).join(', ')}`,
      );
    }
    log.erro('app', `falha ao montar o contexto: ${e.message}`);
    // ⚠️ A mensagem do erro NÃO vai para o cliente: ela pode carregar host,
    // caminho ou detalhe de driver. O log do servidor tem; a resposta, não.
    return erroDeInfra(503, 'o serviço não conseguiu iniciar. O erro está no log do servidor.');
  }

  const req = comoRequisicaoNode(request);
  const { res, pronta } = coletorDeResposta();

  try {
    alvo.manipular(req, res);
  } catch (e) {
    log.erro('http', `exceção síncrona no roteador: ${e.message}`);
    return erroDeInfra(500, 'erro interno');
  }

  return pronta;
}
