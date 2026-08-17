/**
 * rotas.mjs — roteamento HTTP.
 *
 * Os arquivos do frontend são servidos por um MAPA EXPLÍCITO de caminho para
 * arquivo, não por resolução de caminho a partir da URL. Isso elimina por
 * construção a classe inteira de path traversal (secao 3.2): não existe
 * caminho arbitrário a percorrer.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  avaliar, identificar, segredoConfere,
  cabecalhosDeDados, cabecalhosDeDocumento, METODOS_DE_MUTACAO,
} from './seguranca.mjs';
import { ROTAS, compilarRotas } from './api.mjs';
import { quantosUsuarios, verificarAccess } from '../dominio/auth.mjs';
import { temAcesso, retencaoVencida, RETENCAO_DIAS } from '../core/assinantes.mjs';
import { HOSPEDADO } from '../core/modo.mjs';
import * as log from '../core/log.mjs';

compilarRotas();

const DIR_WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');

const ESTATICOS = new Map([
  ['/', { arquivo: 'index.html', tipo: 'text/html; charset=utf-8' }],
  ['/index.html', { arquivo: 'index.html', tipo: 'text/html; charset=utf-8' }],
  ['/app.js', { arquivo: 'app.js', tipo: 'text/javascript; charset=utf-8' }],
  ['/estilo.css', { arquivo: 'estilo.css', tipo: 'text/css; charset=utf-8' }],
  ['/fontes.css', { arquivo: 'fontes.css', tipo: 'text/css; charset=utf-8' }],
  ['/favicon.svg', { arquivo: 'favicon.svg', tipo: 'image/svg+xml' }],
]);

for (const [nome, tipo] of [
  ['telas.js', 'text/javascript; charset=utf-8'],
  ['componentes.js', 'text/javascript; charset=utf-8'],
  ['formato.js', 'text/javascript; charset=utf-8'],
  ['agregar.js', 'text/javascript; charset=utf-8'],
  ['anim.js', 'text/javascript; charset=utf-8'],
  ['substrato.js', 'text/javascript; charset=utf-8'],
  ['som.js', 'text/javascript; charset=utf-8'],
  ['hud.js', 'text/javascript; charset=utf-8'],
]) {
  ESTATICOS.set(`/${nome}`, { arquivo: nome, tipo });
}

/**
 * As fontes da identidade, hospedadas aqui (OFL 1.1 — ver `vendor/LICENCAS.md`).
 *
 * A lista é DERIVADA do diretório, e não escrita à mão, porque são 14 arquivos
 * gerados por `infra/baixar-fontes.mjs` — repetir os nomes aqui criaria a
 * segunda fonte que envelhece na primeira vez que um peso for acrescentado.
 *
 * Isso NÃO reabre o path traversal que o mapa explícito fecha: a leitura do
 * diretório acontece uma vez, na subida, e o que entra no mapa são as chaves
 * fixas resultantes. Nenhum caminho vem da URL. O filtro por extensão é a
 * segunda guarda — um arquivo solto ali não vira rota.
 */
for (const nome of fs.readdirSync(path.join(DIR_WEB, 'fontes')).filter((n) => n.endsWith('.woff2'))) {
  ESTATICOS.set(`/fontes/${nome}`, { arquivo: `fontes/${nome}`, tipo: 'font/woff2' });
}

/**
 * Bibliotecas de terceiro, servidas do PRÓPRIO app (ADR-0030).
 *
 * Entrada explícita por arquivo, e não um diretório servido: o mapa do
 * ADR-0009 existe justamente para não haver caminho arbitrário a percorrer.
 * Três linhas é o preço de manter essa garantia.
 */
for (const nome of [
  'motion.js',
  'gsap.js',
  'anime.js',
  // O three é ESM e vem em DOIS arquivos: o build principal abre com
  // `import … from "./three.core.min.js"`, resolvido pelo navegador contra a
  // URL do próprio módulo. Servir só o primeiro daria um 404 tardio, dentro do
  // `import()` — que o `catch` de `substrato.js` trata como "sem malha", ou
  // seja, o app pareceria degradar corretamente enquanto o defeito era nosso.
  'three.module.min.js',
  'three.core.min.js',
]) {
  ESTATICOS.set(`/vendor/${nome}`, { arquivo: `vendor/${nome}`, tipo: 'text/javascript; charset=utf-8' });
}

/**
 * Rotas que dispensam token de inicialização.
 *
 * O healthcheck, que não revela nada, e as de autenticação — que não podem
 * exigir estar autenticado para autenticar. Elas têm proteção própria: senha,
 * refresh token e o freio de tentativas em `auth.mjs`.
 *
 * ⚠️ ACRESCENTAR UMA LINHA AQUI TORNA UMA ROTA PÚBLICA. O desenho nega por
 * default, então esta lista é a única superfície pública do app — e até a
 * `T-A.1` ela era privada, não exportada, e NENHUM teste afirmava quem estava
 * dentro. Era barreira sem portão: a suíte inteira ficava verde com uma rota de
 * dados acrescentada aqui.
 *
 * Por isso ela é exportada: `tests/allowlist.test.mjs` crava a pertinência
 * exata e prova o recíproco (toda rota de fora exige credencial). Mudar este
 * conjunto é decisão de segurança e exige ADR — o teste vai reprovar, e a
 * reprovação é o portão funcionando, não um teste a amansar.
 */
export const SEM_TOKEN = new Set([
  '/api/saude',
  '/api/auth/estado',
  '/api/auth/registrar',
  '/api/auth/login',
  '/api/auth/refresh',
  '/api/auth/logout',
  /**
   * O webhook do Stripe (ADR-0042). Entra aqui porque nenhuma credencial deste
   * app pode chegar ao Stripe — o que ele apresenta é uma assinatura HMAC do
   * corpo, conferida na própria rota, com janela de replay de 300 s.
   *
   * ⚠️ Acrescentar esta linha FEZ `tests/allowlist.test.mjs` REPROVAR, e a
   * reprovação era o portão funcionando. A lista de lá foi atualizada JUNTO com
   * o ADR, nunca antes dele — é o §5.3 do prompt da Fase C.
   */
  '/api/stripe/webhook',
]);

const ehRotaDeAuth = (caminho) => caminho.startsWith('/api/auth/');

/**
 * Os únicos caminhos que um servidor HOSPEDADO e sem dono cadastrado atende.
 *
 * Subconjunto estrito de `SEM_TOKEN`: `login`, `refresh` e `logout` ficam de
 * fora porque, sem conta, não há o que autenticar, renovar ou encerrar — e
 * mantê-los abertos daria superfície de graça.
 *
 * ⚠️ Exportado pelo mesmo motivo de `SEM_TOKEN`, e com o mesmo aviso: mudar
 * este conjunto é decisão de segurança e exige ADR. Ele governa a janela entre
 * o primeiro deploy e o cadastro do dono — a mais perigosa que este app tem.
 */
export const PROVISIONAMENTO = new Set(['/api/saude', '/api/auth/estado', '/api/auth/registrar']);

/**
 * Rotas da PLATAFORMA — servidas pelo servidor, não por um assinante.
 *
 * Hoje é uma só: o webhook do Stripe. Ela é diferente de toda outra rota deste
 * app em quatro coisas ao mesmo tempo, e cada uma tem de ser uma decisão:
 *
 *   1. não pede `Origin`      — é POST de servidor, não existe navegador;
 *   2. não tem tenant         — escreve no REGISTRO, não no banco de ninguém;
 *   3. não pede assinatura    — é ela que decide quem tem assinatura;
 *   4. não pede credencial    — o que autentica é o HMAC do corpo.
 *
 * ⚠️ Quatro exceções na mesma rota é muita exceção, e é por isso que ela é
 * nomeada num conjunto EXPORTADO em vez de espalhada em `if (caminho === …)`.
 * `tests/webhook.test.mjs` crava a pertinência exata dos quatro conjuntos e
 * prova o recíproco: nenhuma outra rota herdou nenhuma das quatro.
 */
export const PLATAFORMA = new Set(['/api/stripe/webhook']);

/** As rotas dispensadas da EXIGÊNCIA de `Origin`. Ver `avaliar` em seguranca.mjs. */
export const SEM_ORIGEM = new Set(['/api/stripe/webhook']);

/**
 * As rotas que um assinante SEM assinatura válida ainda alcança.
 *
 * ⛔ O default é NEGAR: tudo o que não está aqui exige `temAcesso`. É o §5.5 do
 * prompt da Fase C — *"falhe fechado: estado desconhecido ou ausente = sem
 * acesso"* —, e a lista existe para que a exceção seja uma decisão nomeada em
 * vez de um `if` que alguém acrescentou.
 *
 * Por que cada uma está aqui:
 *
 *   · `/api/saude`         — não revela nada, e o orquestrador precisa dela;
 *   · `/api/auth/estado`   — diz só "precisa criar conta" ou "precisa entrar";
 *   · `login`/`refresh`    — quem teve o cartão recusado precisa CONSEGUIR
 *                            entrar para ver o aviso e ir ao portal de
 *                            cobrança. Bloquear o login transformaria uma
 *                            fatura vencida em conta inacessível, e a pessoa
 *                            não teria como pagar;
 *   · `logout`             — nunca se recusa alguém a sair;
 *   · `/api/auth/eu`       — é ela que a interface usa para saber quem está
 *                            logado e desenhar o aviso.
 *
 * ⚠️ **`/api/auth/registrar` fica de FORA de propósito.** Criar o dono de um
 * banco é o começo do uso, e assinatura vencida não começa uso novo.
 *
 * ⚠️ **`/api/exportar` e `/api/backup` continuam de FORA, e continuam certos
 * assim.** A promessa de exportação durante a retenção (ADR-0041 §5) foi
 * cumprida em `RETENCAO`, logo abaixo, com regra PRÓPRIA — e não afrouxando
 * esta lista. A diferença importa: afrouxar aqui entregaria as duas rotas a
 * `pendente` e a `inadimplente` fora da graça também.
 */
export const SEM_ASSINATURA = new Set([
  '/api/saude',
  '/api/auth/estado',
  '/api/auth/login',
  '/api/auth/refresh',
  '/api/auth/logout',
  '/api/auth/eu',
  /**
   * ⛔ O PORTAL DE COBRANÇA (Fase D, ADR-0045).
   *
   * Quem mais precisa dele é exatamente quem NÃO tem acesso: o cartão recusado
   * e a assinatura cancelada. Exigir `temAcesso` aqui fecharia a única porta de
   * volta — é o mesmo raciocínio que pôs `login` e `refresh` nesta lista.
   *
   * Ela NÃO é superfície de graça: continua exigindo access token (não está em
   * `SEM_TOKEN`), e o `customer` do Stripe sai da linha do registro, não do
   * cliente. O que ela devolve é uma URL do domínio do Stripe, e nada do banco.
   */
  '/api/cobranca/portal',
]);

/**
 * ⛔ As rotas que SÓ um assinante CANCELADO, e dentro dos 90 dias, alcança.
 *
 * É a única regra deste app que é mais estreita que `temAcesso` em vez de mais
 * larga, e a inversão é o ponto: quem paga NÃO entra aqui — usa `/api/exportar`,
 * que grava no diretório de backups dele. Uma rota que servisse aos dois seria
 * uma segunda porta para o mesmo dado, com uma regra a mais para divergir.
 *
 * O ADR-0041 §5 promete 90 dias de retenção *"com exportação"*, e até a Fase D
 * a promessa estava cumprida **no disco** e não **na porta**: o dado existia e o
 * titular não o alcançava sozinho.
 *
 * ⚠️ Mudar este conjunto é decisão de segurança e exige ADR, como os outros
 * quatro. O portão de pertinência está em `tests/retencao.test.mjs`, e ele mede
 * as DUAS bordas — o ativo que não entra e o prazo vencido que fecha.
 */
export const RETENCAO = new Set(['/api/retencao/exportar']);

/**
 * ⛔ QUEM É O DESTINATÁRIO DA MENSAGEM DE ERRO (ADR-0048).
 *
 * O `catch` no fim deste arquivo é UM, e serve as 91 rotas. Até a Fase F ele
 * devolvia `e.message` cru, e erro de `fs` carimba o caminho ABSOLUTO dentro da
 * mensagem — então qualquer falha de disco respondia a estrutura do volume do
 * servidor a quem a provocasse. Medido: **15 das 91 rotas** alcançam `fs`
 * (`infra/medir-alcance-fs.mjs`, 17/08/2026).
 *
 * A divisão NÃO é "erro que o app escreveu × erro que veio de fora": essa foi a
 * primeira hipótese, e a medição a derrubou. `ErroDeBackup`, `ErroDeBanco` e
 * `ErroDeMigracao` são do app, têm mensagem escrita à mão, e interpolam caminho
 * absoluto nela. Classificar por autoria deixaria os três vazando por dentro da
 * allowlist — a correção que parece pronta e conserta metade.
 *
 * A divisão é de DESTINATÁRIO:
 *
 *   - CLIENTE  — a mensagem é a interface. Quem lê é o titular, e ela fala de
 *                dado dele. Vai inteira para o corpo.
 *   - OPERADOR — a mensagem fala de disco, banco, migration ou configuração.
 *                Vai inteira para o LOG, e genérica para o corpo.
 *
 * ⚠️ Os dois conjuntos são exportados porque `tests/vazamento-erro.test.mjs`
 * crava a pertinência EXATA contra as classes declaradas em `src/`: uma classe
 * de erro nova sem destinatário reprova a suíte. Sem isso a segunda lista
 * envelheceria calada, e o default silencioso decidiria por quem esqueceu.
 */
export const ERROS_DO_CLIENTE = new Set([
  'ErroDeAssinante',
  'ErroDeAssinatura',
  'ErroDeCsv',
  'ErroDeData',
  'ErroDeDominio',
  'ErroDeOfx',
  'ErroDePdf',
  'ErroDeStripe',
  // Fala do IDENTIFICADOR que o cliente mandou, nunca do caminho: `tenant.mjs`
  // guarda o `id` numa propriedade à parte justamente para não ecoá-lo.
  'ErroDeTenant',
  'ErroMonetario',
]);

export const ERROS_DO_OPERADOR = new Set([
  'ErroDeBackup',
  'ErroDeBanco',
  'ErroDeConfiguracao',
  'ErroDeIntegridade',
  'ErroDeMigracao',
]);

/**
 * O corpo de um erro: o que o cliente lê, e o que fica só no log.
 *
 * Duas portas para o corpo, e nenhuma terceira:
 *
 *   1. classe de erro do app classificada como do CLIENTE;
 *   2. `Error` cru com `status` numérico explícito — a forma que ~20 pontos de
 *      `api.mjs` usam para dizer "escrevi esta frase para o titular ler"
 *      (inclusive um 502). Restringir a `name === 'Error'` impede que um erro
 *      do operador entre por aqui caso alguém lhe dê um `status` um dia.
 *
 * O resto sai genérico. O `tipo` também: o nome da classe real é reconhecimento
 * barato sobre o que quebrou por dentro.
 */
export function corpoDoErro(e) {
  const nome = e?.name;
  const doCliente = ERROS_DO_CLIENTE.has(nome);
  const adHocDeliberado = nome === 'Error' && Number.isInteger(e?.status);
  if (doCliente || adHocDeliberado) {
    return { erro: e.message, campo: e.campo ?? null, tipo: nome };
  }
  return { erro: 'erro interno do servidor', campo: null, tipo: 'ErroInterno' };
}

/**
 * O STATUS de um erro — o mesmo discriminante do corpo, aplicado à outra metade
 * da resposta (ADR-0049 §2).
 *
 * ## O defeito que ele conserta
 *
 * A resolução de tenant respondia `e.status ?? 404`. Um erro de DISCO ali —
 * `prepararBanco` falhando ao abrir o banco do assinante, o volume não montado,
 * permissão negada — chega sem `status`, e virava **404**. Quer dizer: o
 * orquestrador, o painel e quem lê log agregado veem "assinante inexistente"
 * onde houve falha de infraestrutura. É o tipo de erro que some do painel,
 * porque 404 é ruído normal num serviço com subdomínio por cliente.
 *
 * ## Por que reusar o discriminante do ADR-0048 §1
 *
 * A `PROMPT-SAAS-FASE-G.md §5.2` avisa que a resposta não é "troque tudo para
 * 500": `ErroDeTenant` e `ErroDeAssinante` chegam ali legitimamente, e os dois
 * são do CLIENTE. A pergunta "de quem é a culpa deste erro" já foi respondida
 * uma vez, e a resposta virou dois conjuntos com portão de pertinência exata.
 * Inventar um segundo critério seria a armadilha 24 — a segunda lista que
 * envelhece calada — sobre a decisão mais cara do arquivo.
 *
 * Erro do cliente honra o `status` que ele traz, ou cai no `padrao` de quem
 * chamou. Qualquer outro é do operador ou é desconhecido, e vale **500** — a
 * menos que já declare um 5xx próprio, que é a única forma de um erro de
 * servidor dizer algo mais específico que "quebrou".
 *
 * ⚠️ Isto NÃO decide o CORPO. Corpo é de `corpoDoErro`, logo acima, e continua
 * genérico para tudo que não seja do cliente. Um 500 com corpo genérico é o
 * comportamento certo: o operador lê o log, o titular lê "erro interno".
 */
export function statusDoErro(e, padrao = 500) {
  const nome = e?.name;
  const doCliente = ERROS_DO_CLIENTE.has(nome);
  const adHocDeliberado = nome === 'Error' && Number.isInteger(e?.status);
  if (doCliente || adHocDeliberado) return Number.isInteger(e?.status) ? e.status : padrao;
  return Number.isInteger(e?.status) && e.status >= 500 ? e.status : 500;
}

const LIMITE_CORPO = 32 * 1024 * 1024; // 32 MB: um OFX de anos inteiros cabe

/**
 * O webhook tem limite PRÓPRIO, e muito menor.
 *
 * Os 32 MB acima foram dimensionados para um OFX de anos inteiros, chegando por
 * uma rota que exige credencial. O webhook é público — o que o protege é o HMAC,
 * e o HMAC só é conferido DEPOIS de o corpo inteiro estar na memória. Aceitar
 * 32 MB ali daria a quem descobrisse a URL um jeito barato de ocupar memória do
 * processo sem ter segredo nenhum.
 *
 * Um evento do Stripe tem dezenas de KB; 256 KB é folgado para o maior deles.
 */
export const LIMITE_CORPO_WEBHOOK = 256 * 1024;

/**
 * O motivo, por estado. Sai do ESTADO e nunca de um texto genérico: "assinatura
 * inativa" não diz à pessoa se ela precisa trocar o cartão ou reassinar.
 *
 * ⚠️ O `default` cobre estado que o código não conhece — que o `CHECK` do banco
 * já torna ingravável, e que ainda assim tem de ter resposta. Guarda sem
 * gatilho é guarda; guarda sem resposta é `undefined` no corpo do erro.
 */
const MOTIVO_SEM_ACESSO = Object.freeze({
  pendente: 'sua assinatura ainda não foi confirmada',
  inadimplente: 'não conseguimos cobrar sua assinatura; atualize o pagamento',
  cancelada: 'sua assinatura foi cancelada',
  default: 'sua assinatura não está ativa',
});

function casar(caminho) {
  const encontradas = [];
  for (const rota of ROTAS) {
    if (typeof rota.caminho === 'string') {
      if (rota.caminho === caminho) encontradas.push({ rota, params: {} });
      continue;
    }
    const m = rota.caminho.exec(caminho);
    if (m) encontradas.push({ rota, params: m.groups ?? {} });
  }
  return encontradas;
}

export function criarManipulador(ctx) {
  return function manipular(req, res) {
    const inicio = process.hrtime.bigint();
    let url;
    try {
      url = new URL(req.url, `http://127.0.0.1:${ctx.porta}`);
    } catch {
      return responder(res, 400, cabecalhosDeDados(), JSON.stringify({ erro: 'URL inválida' }));
    }

    const caminho = url.pathname;
    const metodo = (req.method ?? 'GET').toUpperCase();
    const ehApi = caminho.startsWith('/api/');
    const candidatas = ehApi ? casar(caminho) : [];

    // GET num caminho que só existe como mutação tem de dar 405, não 404.
    const mutacaoConhecida =
      candidatas.length > 0
      && !METODOS_DE_MUTACAO.has(metodo)
      && candidatas.every((c) => METODOS_DE_MUTACAO.has(c.rota.metodo));

    // Existe conta cadastrada? A resposta troca QUAL credencial vale.
    //
    // ⚠️ Esta pergunta precisa vir ANTES de `avaliar`, e foi um defeito real
    // não vir: com conta criada, `avaliar` ainda exigia o token de
    // inicialização e respondia 401 antes de o access token sequer ser olhado.
    // O sintoma era perverso — a pessoa fazia login com sucesso e levava
    // "token de sessão ausente" em toda tela seguinte. Não aparecia em quem
    // abriu o app pelo atalho (o token vem na URL e fica no sessionStorage),
    // só em quem abriu pelo favorito ou noutro navegador.
    // Rota da plataforma: não pertence a assinante nenhum, e por isso não
    // pergunta pelo banco de ninguém. Ver `PLATAFORMA`.
    const dePlataforma = ehApi && PLATAFORMA.has(caminho);
    const hospedado = ctx.modo === HOSPEDADO;

    /**
     * ⚠️ Com resolvedor, `temUsuarios` NÃO pode ser lido antes de saber de quem
     * é o banco — `ctx.db` é o banco base, e a resposta viria do lugar errado.
     *
     * Isso é seguro porque `exigeToken` já é sempre falso no modo hospedado (o
     * token de inicialização é entregue abrindo o navegador em `#token=`, e não
     * há navegador do outro lado), e multi-assinante só existe hospedado. A
     * pergunta de verdade é feita mais abaixo, contra o banco JÁ RESOLVIDO.
     */
    const temUsuarios = ehApi && !dePlataforma && !ctx.resolvedor
      ? quantosUsuarios(ctx.db) > 0
      : false;

    const recusa = avaliar(req, {
      porta: ctx.porta,
      token: ctx.token,
      // Sem conta, o token de inicialização é a única barreira e continua
      // valendo. Com conta, quem manda é o access token, conferido logo abaixo.
      //
      // ⚠️ Hospedado ele NUNCA vale, e não por relaxamento: ele é entregue
      // abrindo o navegador em `#token=…`, e não existe navegador para abrir do
      // outro lado. Exigi-lo tornaria a API inalcançável; aceitá-lo como
      // opcional seria pior. Quem ocupa o lugar dele é o bloco logo abaixo.
      exigeToken: ehApi && !SEM_TOKEN.has(caminho) && !temUsuarios && !hospedado,
      mutacaoConhecida,
      modo: ctx.modo,
      hosts: ctx.hosts,
      exigeOrigem: !SEM_ORIGEM.has(caminho),
      dominioAssinantes: ctx.resolvedor?.dominio ?? null,
    });

    if (recusa) {
      log.aviso('http', `${metodo} ${caminho} -> ${recusa.status} (${recusa.motivo})`);
      return responder(res, recusa.status, cabecalhosDeDados(), JSON.stringify({ erro: recusa.motivo }));
    }

    if (!ehApi) return servirEstatico(res, caminho, metodo);

    /**
     * ⛔ DE QUEM É ESTA REQUISIÇÃO — resolvido aqui, em UM lugar só.
     *
     * A partir daqui, `ativo` substitui `ctx` para tudo o que vier depois. Cada
     * assinante tem o próprio banco, os próprios backups e o próprio diretório
     * de importação, e nenhum manipulador precisa saber disso — é o que torna
     * o ADR-0041 barato: `prepararBanco` já recebia os quatro por parâmetro.
     *
     * ⚠️ Um manipulador que use `ctx` importado em vez do recebido leria o
     * banco base, e o sintoma seria dado de outro assinante com 200. É por isso
     * que os manipuladores recebem `ctx` por argumento e este módulo não expõe
     * o contexto de outro jeito.
     */
    let ativo = ctx;
    if (ctx.resolvedor && !dePlataforma) {
      let resolvido;
      try {
        resolvido = ctx.resolvedor.resolver(req.headers.host ?? '');
      } catch (e) {
        /**
         * ⛔ 404 é o PADRÃO do erro do cliente, e não o padrão de tudo.
         *
         * Um `Host` de assinante que não existe é 404, e continua sendo. Um erro
         * de disco ao abrir o banco daquele assinante é 500, e até a Fase G era
         * 404 também — falha de infraestrutura disfarçada de assinante
         * inexistente, na resposta que TODA requisição do modo hospedado
         * atravessa. Ver `statusDoErro` e o ADR-0049 §2.
         */
        const status = statusDoErro(e, 404);
        // O log leva a mensagem INTEIRA; o corpo leva o que `corpoDoErro`
        // deixar passar. Este sítio é atravessado por TODA requisição do modo
        // hospedado — mais largo que as 15 rotas que alcançam `fs` —, e ele
        // vazava por não estar no `catch` do fim do arquivo. Quem o achou foi o
        // portão estático de `tests/vazamento-erro.test.mjs`, não a leitura.
        // ⚠️ E o NÍVEL acompanha o status, como no `catch` do fim do arquivo.
        // Um 500 saindo como `aviso` some do painel pelo outro lado: o status
        // ficaria certo e o log continuaria dizendo que não é nada.
        if (status >= 500) log.erro('http', `${metodo} ${caminho} -> ${status}: ${e.message}`);
        else log.aviso('http', `${metodo} ${caminho} -> ${status} (${e.message})`);
        return responder(res, status, cabecalhosDeDados(), JSON.stringify(corpoDoErro(e)));
      }

      if (!resolvido) {
        /**
         * O domínio raiz. Ele existe (o webhook chega nele), mas não é o banco
         * de ninguém — e responder o banco base aqui seria exatamente o
         * vazamento que o ADR-0041 existe para impedir.
         */
        const motivo = 'este endereço não pertence a nenhum assinante; use o subdomínio da sua conta';
        log.aviso('http', `${metodo} ${caminho} -> 400 (${motivo})`);
        return responder(res, 400, cabecalhosDeDados(), JSON.stringify({ erro: motivo }));
      }

      ativo = {
        ...ctx,
        tenant: resolvido.tenant,
        assinante: resolvido.assinante,
        db: resolvido.preparado.db,
        caminhoBanco: resolvido.preparado.caminhoBanco,
        dirBackups: resolvido.preparado.dirBackups,
        dirImportar: resolvido.preparado.dirImportar,
        dirAnexos: resolvido.preparado.dirAnexos,
      };

      /**
       * ⛔ O ENTITLEMENT. É aqui — e em nenhum outro lugar — que o direito de
       * acesso vira permissão.
       *
       * `temAcesso` é função PURA e já falhava fechado desde a Fase B; o que
       * faltava era **chamá-la**. Ela viveu uma fase inteira com teste verde e
       * zero consumidores em produção, que é a armadilha 4 do prompt em estado
       * conhecido e declarado (§4.3 item 4).
       *
       * O que ele deriva do cliente: NADA. Nem parâmetro, nem cabeçalho, nem
       * "o checkout redirecionou com sucesso". Só a linha do registro, que só o
       * webhook escreve.
       *
       * **402** e não 403: o significado é "pague", não "você não é você". A
       * interface precisa distinguir para mostrar o portal de cobrança em vez
       * da tela de login. E `motivo` sai do ESTADO, para que a pessoa saiba se
       * é cartão recusado (recuperável) ou cancelamento (não é).
       */
      /**
       * ⛔ A EXPORTAÇÃO DE RETENÇÃO, decidida ANTES do entitlement e por regra
       * própria — nunca por `temAcesso`, que responderia `false` para todo
       * cancelado e fecharia a porta que este bloco existe para abrir.
       *
       * As três respostas, e cada uma diz uma coisa diferente de propósito:
       *
       *   · cancelada e dentro do prazo → passa;
       *   · qualquer outro estado       → 403, e o texto manda usar
       *                                   `/api/exportar`. Não é 402: quem paga
       *                                   não está sem acesso, está na porta
       *                                   errada;
       *   · retenção vencida            → 410. O recurso existiu e o prazo
       *                                   acabou, que é exatamente o que 410
       *                                   significa — e é a única resposta que
       *                                   distingue "acabou o prazo" de "você
       *                                   não devia estar aqui".
       */
      if (RETENCAO.has(caminho)) {
        const a = resolvido.assinante;
        if (a.estado !== 'cancelada') {
          const motivo = 'esta exportação é só para conta cancelada, durante a retenção; use /api/exportar';
          log.aviso('http', `${metodo} ${caminho} -> 403 (assinatura ${a.estado})`);
          return responder(res, 403, cabecalhosDeDados(), JSON.stringify({ erro: motivo, assinatura: a.estado }));
        }
        if (retencaoVencida(a)) {
          const motivo = `a retenção de ${RETENCAO_DIAS} dias venceu; os dados não estão mais disponíveis para exportação`;
          log.aviso('http', `${metodo} ${caminho} -> 410 (retenção vencida)`);
          return responder(res, 410, cabecalhosDeDados(), JSON.stringify({ erro: motivo, assinatura: a.estado }));
        }
      } else if (!SEM_ASSINATURA.has(caminho) && !temAcesso(resolvido.assinante)) {
        const motivo = MOTIVO_SEM_ACESSO[resolvido.assinante.estado] ?? MOTIVO_SEM_ACESSO.default;
        log.aviso('http', `${metodo} ${caminho} -> 402 (assinatura ${resolvido.assinante.estado})`);
        return responder(res, 402, cabecalhosDeDados(), JSON.stringify({
          erro: motivo,
          assinatura: resolvido.assinante.estado,
        }));
      }
    }

    // Agora sim, contra o banco de QUEM É. Ver o comentário lá em cima.
    const temUsuariosDoTenant = ctx.resolvedor && !dePlataforma
      ? quantosUsuarios(ativo.db) > 0
      : temUsuarios;

    /**
     * ⛔ A JANELA DE EXPOSIÇÃO DO MODO HOSPEDADO, fechada aqui.
     *
     * `identificar()` libera tudo enquanto `temUsuarios` é falso — é o que
     * permite abrir o app local e usar antes de criar login, e em 127.0.0.1
     * isso é seguro. Público, é o contrário: entre o primeiro deploy e o
     * cadastro do dono, a API inteira ficaria aberta a quem descobrisse a URL,
     * e `registrar_` só aceita UMA conta — ou seja, um estranho que chegasse
     * primeiro viraria o dono, para sempre.
     *
     * Hospedado, portanto, banco sem conta atende exatamente três caminhos:
     * o healthcheck, o estado (que só diz "precisa criar conta") e o cadastro.
     */
    if (hospedado && !dePlataforma && !temUsuariosDoTenant && !PROVISIONAMENTO.has(caminho)) {
      const motivo = 'este servidor ainda não tem dono cadastrado';
      log.aviso('http', `${metodo} ${caminho} -> 401 (${motivo})`);
      return responder(res, 401, cabecalhosDeDados(), JSON.stringify({ erro: motivo }));
    }

    /**
     * E o cadastro do dono exige o segredo de provisionamento.
     *
     * Sem isto, o parágrafo acima só troca "roubam seus dados" por "roubam sua
     * vaga": qualquer um poderia registrar a única conta que o app aceita. O
     * segredo é comparado em tempo constante e vive só no ambiente do host —
     * nunca no repositório, nunca em log.
     */
    /**
     * ⛔ OS DOIS CAMINHOS DE PROVISIONAMENTO NAO FICAM ABERTOS AO MESMO TEMPO.
     *
     * `!ctx.resolvedor` e a condicao inteira, e e o §4.3 do prompt da Fase C:
     * *"quem autoriza criar conta ainda e o X-Provisionamento do ADR-0040 (...)
     * e e isso que a Fase C troca"*.
     *
     *   · sem resolvedor (instancia unica, ADR-0040) → o segredo compartilhado
     *     e a unica barreira, e continua valendo;
     *   · com resolvedor (multi-assinante) → quem autoriza e ter PAGADO. O
     *     subdominio ja foi resolvido contra o registro, a assinatura ja foi
     *     conferida pelo entitlement, e `auth.mjs` ainda exige que o e-mail do
     *     cadastro seja o do assinante. Exigir o segredo AQUI tambem tornaria o
     *     autoatendimento impossivel: nenhum cliente pode conhece-lo.
     */
    if (hospedado && !ctx.resolvedor && caminho === '/api/auth/registrar') {
      if (!segredoConfere(req.headers['x-provisionamento'], ctx.segredoProvisionamento)) {
        const motivo = 'segredo de provisionamento ausente ou inválido';
        log.aviso('http', `${metodo} ${caminho} -> 403 (${motivo})`);
        return responder(res, 403, cabecalhosDeDados(), JSON.stringify({ erro: motivo }));
      }
    }

    // Identidade. Enquanto não houver conta cadastrada, o app é o local de
    // sempre; a partir da primeira, só o access token abre as rotas de dados.
    let identidade = { ok: true, usuario: null, modo: 'local' };
    if (!SEM_TOKEN.has(caminho)) {
      identidade = identificar(req, {
        temUsuarios: temUsuariosDoTenant,
        ehRotaDeAuth: ehRotaDeAuth(caminho),
        /**
         * ⛔ O verificador vai AMARRADO ao assinante deste contexto.
         *
         * Passar `verificarAccess` cru — como estava — aceita qualquer token
         * assinado por este processo, e o processo assina com UM segredo só
         * para todos os assinantes. Como cada banco de assinante tem o próprio
         * `usuario_id = 1`, o `sub` não distingue ninguém: o token do cliente A
         * seria reconhecido como o dono do cliente B.
         *
         * O vínculo é conferido aqui, e não dentro do manipulador, porque um
         * manipulador que esquecesse a conferência não teria sintoma nenhum.
         */
        verificarAccess: (t) => verificarAccess(t, { tenant: ativo.tenant ?? null }),
      });
      if (!identidade.ok) {
        log.aviso('http', `${metodo} ${caminho} -> ${identidade.status} (${identidade.motivo})`);
        return responder(res, identidade.status, cabecalhosDeDados(), JSON.stringify({ erro: identidade.motivo }));
      }
    }

    const escolhida = candidatas.find((c) => c.rota.metodo === metodo);
    if (!escolhida) {
      const status = candidatas.length > 0 ? 405 : 404;
      const erro = candidatas.length > 0
        ? `use ${[...new Set(candidatas.map((c) => c.rota.metodo))].join(' ou ')}`
        : 'rota não encontrada';
      return responder(res, status, cabecalhosDeDados(), JSON.stringify({ erro }));
    }

    /**
     * ⛔ Corpo CRU para quem verifica assinatura, e limite próprio para quem é
     * público. Ver `LIMITE_CORPO_WEBHOOK` e o cabeçalho de `integracoes/stripe.mjs`.
     *
     * `lerCorpo` faz `JSON.parse` e DESCARTA o buffer. Reserializar depois muda
     * espaço em branco e ordem de chave, e a assinatura deixa de casar — com um
     * sintoma que aponta para o lugar errado ("o Stripe mandou assinatura
     * errada"). Por isso a rota declara `corpoCru: true` e recebe o Buffer.
     */
    const lido = escolhida.rota.corpoCru
      ? lerCorpoCru(req, LIMITE_CORPO_WEBHOOK)
      : lerCorpo(req);

    lido
      // `await` no resultado: um manipulador `async` (a sincronização com a
      // Pluggy é o primeiro) devolve uma Promise, e serializá-la direto
      // responderia `{}` com HTTP 200 — sucesso falso — enquanto a rejeição
      // virava unhandledRejection. Ver ADR-0026.
      .then(async (corpo) => {
        const resultado = await escolhida.rota.manipular({
          ctx: ativo,
          db: ativo.db,
          params: escolhida.params,
          query: Object.fromEntries(paramsMultivalorados(url.searchParams)),
          corpo,
          req,
          usuario: identidade.usuario,
        });
        const status = escolhida.rota.status ?? (metodo === 'POST' ? 201 : 200);
        // `__cookie` e `__status` saem do corpo antes de serializar: são
        // instruções para o transporte, não dados da resposta. Sem removê-los,
        // o refresh token voltaria TAMBÉM no JSON — e aí o `HttpOnly` do
        // cookie não protegeria nada, porque a cópia legível estaria no corpo.
        const { __cookie, __status, ...dados } = resultado ?? {};
        const cabecalhos = cabecalhosDeDados();
        if (__cookie) cabecalhos['Set-Cookie'] = __cookie;
        responder(res, __status ?? status, cabecalhos, JSON.stringify(dados, null, 2));
      })
      .catch((e) => {
        const status = e.status ?? 500;
        if (status >= 500) log.erro('http', `${metodo} ${caminho} -> ${status}: ${e.message}`);
        responder(res, status, cabecalhosDeDados(), JSON.stringify(corpoDoErro(e)));
      })
      .finally(() => {
        const ms = Number((process.hrtime.bigint() - inicio) / 1000000n);
        log.info('http', `${metodo} ${caminho} -> ${res.statusCode} (${ms}ms)`);
      });
  };
}

/** `?conta_id=1&conta_id=2` vira `{conta_id: [1,2]}`; valor único fica escalar. */
function paramsMultivalorados(sp) {
  const mapa = new Map();
  for (const chave of new Set(sp.keys())) {
    const todos = sp.getAll(chave);
    mapa.set(chave, todos.length > 1 ? todos : todos[0]);
  }
  return mapa;
}

function servirEstatico(res, caminho, metodo) {
  if (metodo !== 'GET' && metodo !== 'HEAD') {
    return responder(res, 405, cabecalhosDeDados(), JSON.stringify({ erro: 'método não permitido' }));
  }
  const estatico = ESTATICOS.get(caminho);
  if (!estatico) return responder(res, 404, cabecalhosDeDados(), JSON.stringify({ erro: 'não encontrado' }));

  // Uma entrada do mapa apontando para arquivo inexistente derrubaria o
  // PROCESSO: `readFileSync` lança de dentro do listener de `http`, e um throw
  // síncrono ali é `uncaughtException`. O mapa tinha `graficos.js`, que nunca
  // existiu — bastava um GET nele para o app morrer (ADR-0018).
  let conteudo;
  try {
    conteudo = fs.readFileSync(path.join(DIR_WEB, estatico.arquivo));
  } catch (e) {
    log.erro('http', `estático ausente: ${estatico.arquivo} (${e.code})`);
    return responder(res, 404, cabecalhosDeDados(), JSON.stringify({ erro: 'não encontrado' }));
  }
  return responder(res, 200, cabecalhosDeDocumento(estatico.tipo), conteudo);
}

/**
 * Junta os bytes do corpo, com um teto. Não interpreta nada.
 *
 * Extraído de `lerCorpo` em vez de duplicado: o teto e o `req.destroy()` são a
 * proteção contra corpo infinito, e uma segunda cópia deles divergiria na
 * primeira vez que um dos dois fosse ajustado.
 */
function lerCorpoCru(req, limite) {
  const metodo = (req.method ?? 'GET').toUpperCase();
  if (!METODOS_DE_MUTACAO.has(metodo)) return Promise.resolve(Buffer.alloc(0));

  return new Promise((resolve, reject) => {
    const pedacos = [];
    let tamanho = 0;
    req.on('data', (c) => {
      tamanho += c.length;
      if (tamanho > limite) {
        const e = new Error('corpo da requisição excede o limite');
        e.status = 413;
        req.destroy();
        return reject(e);
      }
      pedacos.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(pedacos)));
    req.on('error', reject);
  });
}

function lerCorpo(req) {
  const metodo = (req.method ?? 'GET').toUpperCase();
  if (!METODOS_DE_MUTACAO.has(metodo)) return Promise.resolve(null);

  return lerCorpoCru(req, LIMITE_CORPO).then((bytes) => {
    const texto = bytes.toString('utf8');
    if (!texto.trim()) return {};
    try {
      return JSON.parse(texto);
    } catch {
      const e = new Error('corpo não é JSON válido');
      e.status = 400;
      throw e;
    }
  });
}

function responder(res, status, cabecalhos, corpo) {
  if (res.headersSent) return;
  res.writeHead(status, cabecalhos);
  res.end(corpo);
}
