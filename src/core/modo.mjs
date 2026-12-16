/**
 * modo.mjs — configuração do único modo que resta: hospedado (Fase O, ADR-0061).
 *
 * O app nasceu local; a Fase O matou esse modo (ADR-0060 §1). O que sobra
 * aqui é só a validação da config obrigatória — as cinco camadas de
 * `seguranca.mjs` continuam de pé, agora com um modelo de ameaça só: "qualquer
 * pessoa na internet", nunca mais "qualquer aba aberta no meu navegador".
 *
 * `HOSPEDADO` sobrevive como CONSTANTE — não há mais `LOCAL` para comparar
 * contra, e nenhum código ramifica mais nele. Existe só para os lugares que
 * ainda rotulam a config com o nome do modo (ex.: `ctx.modo` em testes).
 */

import { ambienteHospedado } from './ambiente-hospedado.mjs';
import { configuracaoDeChaves } from './chaves-dados.mjs';
import { opcoesTlsPg } from './tls-pg.mjs';

export const HOSPEDADO = 'hospedado';

export class ErroDeConfiguracao extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = 'ErroDeConfiguracao';
  }
}

/**
 * Tamanho mínimo do segredo de provisionamento.
 *
 * Ele é comparado em tempo constante e não tem freio de tentativas próprio (o
 * de `auth.mjs` protege senha, não isto), então o único custo de um ataque é a
 * rede. 32 caracteres hex são 128 bits — fora de alcance de força bruta.
 */
export const SEGREDO_MINIMO = 32;

/**
 * Lê e VALIDA a configuração do modo hospedado. Lança em vez de assumir default:
 * cada uma destas variáveis, ausente, vira um buraco de segurança silencioso.
 */
export function configHospedado(env = process.env) {
  const faltando = [];
  let ambiente;
  try { ambiente = ambienteHospedado(env); }
  catch (e) { throw new ErroDeConfiguracao(e.message); }
  const netlify = ambiente.plataforma === 'netlify';

  const hosts = String(env.YF_HOSTS ?? '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (hosts.length === 0) faltando.push('YF_HOSTS (domínios que podem aparecer no header Host, separados por vírgula)');

  /**
   * ⛔ `YF_DIR_DADOS` MORREU AQUI, e `DATABASE_URL` tomou o lugar dela.
   *
   * A variável antiga apontava para o volume persistente, e a mensagem de erro
   * dela dizia a verdade daquele desenho: "sem ele o banco morre no próximo
   * deploy". Com Postgres não há volume — e a mesma frase vale, palavra por
   * palavra, para `DATABASE_URL`: sem ela a função sobe e não fala com banco
   * nenhum.
   *
   * ⚠️ Só a PRESENÇA é conferida aqui. Se a URL está certa é `conexao.mjs` quem
   * descobre, na primeira conexão — e o erro dele é `ErroDeConexao`,
   * classificado como do OPERADOR em `rotas.mjs`. Tentar validar a forma da URL
   * aqui daria uma segunda opinião sobre o que é um DSN válido, e a que valeria
   * seria a do driver de qualquer jeito.
   */
  const bancoUrl = String(env.DATABASE_URL ?? '').trim();
  if (!bancoUrl) {
    faltando.push('DATABASE_URL (a conexão com o Postgres — sem ela a função sobe e não fala com banco nenhum)');
  }

  const segredo = String(env.YF_SEGREDO_PROVISIONAMENTO ?? '').trim();
  if (!segredo) {
    faltando.push(`YF_SEGREDO_PROVISIONAMENTO (mínimo ${SEGREDO_MINIMO} caracteres — libera a criação da PRIMEIRA conta)`);
  } else if (segredo.length < SEGREDO_MINIMO) {
    faltando.push(`YF_SEGREDO_PROVISIONAMENTO tem ${segredo.length} caracteres; o mínimo é ${SEGREDO_MINIMO}`);
  }

  /**
   * ⛔ `YF_SEGREDO_ACCESS`: o segredo que assina o access token, IGUAL em todas
   * as instâncias.
   *
   * Obrigatória no Vercel (`VERCEL` definida), onde a função sobe em mais de
   * uma instância. Medido no preview em 03/12/2026: sem ela, cada instância
   * sorteava o próprio segredo e a segunda respondia 401 "sessão expirada" ao
   * token que a primeira emitira. Fora do Vercel há um processo só, e a
   * ausência mantém o sorteio em memória de `dominio/auth.mjs`.
   *
   * Não pode repetir `YF_SEGREDO_PROVISIONAMENTO`: quem vazasse um ganharia os
   * dois papéis.
   */
  const segredoAccess = String(env.YF_SEGREDO_ACCESS ?? '').trim();
  if (!segredoAccess) {
    if (env.VERCEL || netlify) {
      faltando.push(
        `YF_SEGREDO_ACCESS (mínimo ${SEGREDO_MINIMO} caracteres; assina o access token e precisa ser `
        + 'igual em todas as instâncias da função, ou a segunda recusa o login da primeira)',
      );
    }
  } else if (segredoAccess.length < SEGREDO_MINIMO) {
    faltando.push(`YF_SEGREDO_ACCESS tem ${segredoAccess.length} caracteres; o mínimo é ${SEGREDO_MINIMO}`);
  } else if (segredoAccess === segredo) {
    faltando.push('YF_SEGREDO_ACCESS repete YF_SEGREDO_PROVISIONAMENTO; use um valor próprio para cada uma');
  }

  /**
   * ⚠️ `PORT` deixou de ser OBRIGATÓRIA, e a mudança é da Fase O.
   *
   * Ela só faz sentido para um processo que ESCUTA. Uma função do Vercel não
   * escuta: a plataforma entrega `Request` e recebe `Response`, e não há socket
   * para ligar. Exigi-la faria a função recusar subir por falta de uma variável
   * que ninguém deveria definir ali.
   *
   * ⛔ Presente e inválida continua sendo erro. "Ausente" é decisão de
   * arquitetura; "PORT=abacaxi" é engano, e engano silencioso é o que este
   * arquivo inteiro existe para impedir.
   */
  let porta = 0;
  if (env.PORT !== undefined && String(env.PORT).trim() !== '') {
    porta = Number(env.PORT);
    if (!Number.isInteger(porta) || porta <= 0 || porta > 65535) {
      faltando.push(`PORT veio "${env.PORT}", que não é porta válida`);
    }
  }

  /**
   * ⛔ As três do Stripe são OBRIGATÓRIAS no modo hospedado (ADR-0042).
   *
   * Elas não são opt-in como o Telegram e a IA, e a diferença é de natureza: ali
   * a ausência desliga um recurso; aqui ela desliga a **cobrança**. Um app
   * hospedado que sobe sem `STRIPE_WEBHOOK_SECRET` responde 500 em todo webhook
   * — e o Stripe reenvia por três dias e desiste. Depois disso, **quem pagou
   * nunca é marcado como pagante e quem cancelou nunca perde o acesso**, e nada
   * no app parece quebrado.
   *
   * ⚠️ E o valor não é conferido além de "existe": um segredo ERRADO produz
   * exatamente o mesmo silêncio. O que separa os dois é o passo humano da §8.3
   * do prompt — uma assinatura real de ponta a ponta em test mode. Este portão
   * pega a ausência, e é honesto dizer que só isso.
   */
  /**
   * ⛔ `STRIPE_WEBHOOK_SECRET` aceita MAIS DE UM valor, separados por vírgula, e
   * isso é a rotação do §5.4 da Fase E (ADR-0047 §4).
   *
   * O que existia antes: `verificarAssinatura` já aceitava vários `v1` no
   * cabeçalho — o Stripe assina com o segredo antigo e com o novo durante uma
   * rotação, e `tests/stripe.test.mjs` tem o caso `ROTAÇÃO` desde a Fase C. Só que
   * o app aceitava **um** segredo, então nada daquilo servia: para trocar o
   * segredo era preciso reiniciar o processo com o novo valor, e todo evento
   * assinado só com o antigo que estivesse em voo naquele instante levava 400.
   *
   * O Stripe reenvia, então "perder eventos" era exagero — mas 400 é a resposta
   * que faz o Stripe reenviar por três dias e desistir, e a janela em que os dois
   * segredos valem não existia de jeito nenhum. Com a lista, existe: declare os
   * dois, reinicie, troque no Dashboard, e só então remova o antigo. O
   * procedimento inteiro está em `.env.example`.
   *
   * ⚠️ A vírgula é segura como separador porque `whsec_…` é `[A-Za-z0-9]` — não há
   * segredo do Stripe com vírgula dentro. Um separador que pudesse aparecer no
   * valor partiria o segredo em dois pedaços inválidos e daria 400 em TUDO, com
   * uma mensagem que fala de assinatura e não de configuração.
   *
   * ⚠️ `webhookSecret` (singular) continua existindo e é DERIVADO — o primeiro da
   * lista. Derivado, e não escrito à mão ao lado: duas listas para o mesmo
   * conjunto fazem a segunda envelhecer calada (armadilha 24).
   */
  const webhookSecrets = String(env.STRIPE_WEBHOOK_SECRET ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const stripe = {
    webhookSecrets,
    webhookSecret: webhookSecrets[0] ?? '',
    chaveSecreta: String(env.STRIPE_SECRET_KEY ?? '').trim(),
    priceId: String(env.STRIPE_PRICE_ID ?? '').trim(),
  };
  const precosDeCadastro = String(env.STRIPE_CADASTRO_PRECOS ?? '').trim();
  if (precosDeCadastro) {
    const ids = precosDeCadastro.split(',').map((id) => id.trim());
    if (ids.length !== 4 || new Set(ids).size !== 4
      || ids.includes(stripe.priceId) || ids.some((id) => !/^price_[A-Za-z0-9]+$/.test(id))) {
      faltando.push('STRIPE_CADASTRO_PRECOS exige quatro preços Stripe distintos na ordem mensal, trimestral, semestral e anual');
    } else {
      stripe.precosDeCadastro = ids;
    }
  }
  const basico = String(env.STRIPE_BASICO_PRECOS ?? '').trim();
  const plus = String(env.STRIPE_PLUS_PRECOS ?? '').trim();
  if (basico || plus) {
    const separar = (texto) => texto.split(',').map((id) => id.trim());
    const precosBasico = separar(basico);
    const precosPlus = separar(plus);
    const anteriores = [stripe.priceId, ...(stripe.precosDeCadastro ?? [])];
    const ids = [...precosBasico, ...precosPlus, ...anteriores];
    if (precosBasico.length !== 4 || precosPlus.length !== 4 || new Set(ids).size !== ids.length
      || ids.some((id) => !/^price_[A-Za-z0-9]+$/.test(id))) {
      faltando.push('STRIPE_BASICO_PRECOS e STRIPE_PLUS_PRECOS exigem quatro IDs distintos por plano, na ordem mensal, trimestral, semestral e anual');
    } else {
      stripe.precosBasico = precosBasico;
      stripe.precosPlus = precosPlus;
    }
  }
  const basicoUsd = String(env.STRIPE_BASICO_USD_PRECOS ?? '').trim();
  const plusUsd = String(env.STRIPE_PLUS_USD_PRECOS ?? '').trim();
  const portalUsd = String(env.STRIPE_USD_PORTAL_CONFIGURATION ?? '').trim();
  stripe.ofertaUsd = String(env.STRIPE_USD_OFERTA ?? '').trim() === '1';
  if (basicoUsd || plusUsd || portalUsd || stripe.ofertaUsd) {
    const precosBasicoUsd = basicoUsd.split(',').map((id) => id.trim());
    const precosPlusUsd = plusUsd.split(',').map((id) => id.trim());
    const usd = [...precosBasicoUsd, ...precosPlusUsd];
    const brl = [stripe.priceId, ...(stripe.precosDeCadastro ?? []),
      ...(stripe.precosBasico ?? []), ...(stripe.precosPlus ?? [])];
    if (!stripe.precosBasico || !stripe.precosPlus || precosBasicoUsd.length !== 4 || precosPlusUsd.length !== 4
      || new Set(usd).size !== usd.length || usd.some(id => !/^price_[A-Za-z0-9]+$/.test(id) || brl.includes(id))) {
      faltando.push('STRIPE_BASICO_USD_PRECOS e STRIPE_PLUS_USD_PRECOS exigem quatro IDs por plano, distintos dos preços BRL, na ordem mensal, trimestral, semestral e anual');
    } else {
      stripe.precosBasicoUsd = precosBasicoUsd;
      stripe.precosPlusUsd = precosPlusUsd;
    }
    if (!/^bpc_[A-Za-z0-9]+$/.test(portalUsd)) {
      faltando.push('STRIPE_USD_PORTAL_CONFIGURATION exige o ID da configuração de Portal em USD');
    } else {
      stripe.portalUsd = portalUsd;
    }
  }

  const portaisTroca = {};
  for (const [moeda, nome, catalogo] of [
    ['brl', 'STRIPE_TROCA_PLANOS_BRL_PORTAIS', stripe.precosBasico && stripe.precosPlus],
    ['usd', 'STRIPE_TROCA_PLANOS_USD_PORTAIS', stripe.precosBasicoUsd && stripe.precosPlusUsd],
  ]) {
    const valor = String(env[nome] ?? '').trim();
    if (!valor) continue;
    const ids = valor.split(',').map(id => id.trim());
    if (!catalogo || ids.length !== 8 || ids.some(id => !/^bpc_[A-Za-z0-9]+$/.test(id))) {
      faltando.push(nome + ' exige oito IDs de Portal para os preços Básico e Plus na ordem do catálogo');
    } else {
      portaisTroca[moeda] = ids;
    }
  }
  if (Object.keys(portaisTroca).length) stripe.portaisTroca = portaisTroca;

  if (webhookSecrets.length === 0) {
    faltando.push('STRIPE_WEBHOOK_SECRET (o segredo do endpoint de webhook — sem ele nenhum pagamento é reconhecido)');
  } else if (webhookSecrets.some(s => !/^whsec_[A-Za-z0-9_]{26,}$/.test(s))) {
    faltando.push('STRIPE_WEBHOOK_SECRET exige segredos whsec_ com pelo menos 32 caracteres; confira todos os valores da rotação');
  }
  if (!stripe.chaveSecreta) {
    faltando.push('STRIPE_SECRET_KEY (a chave secreta — sem ela não há como abrir checkout nem portal)');
  } else if (!/^(?:sk|rk)_(test|live)_/.test(stripe.chaveSecreta)) {
    // A forma é conferida porque o erro mais provável é colar a PUBLICÁVEL
    // (`pk_…`) no lugar da secreta — e isso daria 401 do Stripe só na primeira
    // cobrança de verdade, que é o pior momento possível para descobrir.
    faltando.push('STRIPE_SECRET_KEY não tem a forma de chave secreta ou restrita do Stripe');
  }
  if (!stripe.priceId) {
    faltando.push('STRIPE_PRICE_ID (o preço da assinatura, criado no Dashboard — nunca no código)');
  }

  /**
   * O domínio dos assinantes é OPT-IN, e a ausência dele é um MODO, não um erro.
   *
   * Declarado → multi-assinante: `<tenant>.<domínio>` resolve contra o registro,
   * e quem autoriza criar conta é ter pagado.
   * Ausente → o modo de um assinante por processo do ADR-0040, em que o segredo
   * de provisionamento continua sendo a barreira.
   *
   * ⚠️ Os dois são mutuamente exclusivos por construção (ver `rotas.mjs`), e a
   * escolha é logada na subida — um modo que se escolhe em silêncio é um modo
   * que ninguém sabe em qual está.
   */
  const dominioAssinantes = String(env.YF_DOMINIO_ASSINANTES ?? '').trim().toLowerCase();
  if (dominioAssinantes && !hosts.includes(dominioAssinantes)) {
    // Sem isto, o domínio raiz não estaria na camada 3 e o WEBHOOK — que chega
    // nele, não num subdomínio — levaria 403 antes de qualquer coisa.
    faltando.push(
      `YF_DOMINIO_ASSINANTES ("${dominioAssinantes}") tem de estar também em YF_HOSTS: `
      + 'o webhook do Stripe chega no domínio raiz, não num subdomínio',
    );
  }

  /**
   * ⛔ `YF_ASSINANTE` — QUEM é o assinante servido no modo de um por processo.
   *
   * ## O buraco que ela fecha (achado E-2 da Fase S)
   *
   * O parágrafo acima descreve dois modos, e o segundo — o do ADR-0040 —
   * atravessou a migração para Postgres **sem nunca dizer qual schema servir**.
   * O sintoma foi medido no preview, em 25/08/2026: sem `YF_DOMINIO_ASSINANTES`,
   * o entrypoint entregava o handle do REGISTRO como se fosse o banco do
   * cliente, e a primeira coisa que `rotas.mjs` faz numa rota de API é perguntar
   * `quantosUsuarios` — tabela que não existe no registro. **500 em toda rota de
   * dados**, com a mensagem falando de uma relação ausente e não de
   * configuração.
   *
   * Em SQLite a pergunta não existia: um assinante por processo era um ARQUIVO,
   * e o caminho vinha de `YF_DIR_DADOS`. Quando o banco virou schema, a variável
   * que respondia "qual" morreu junto com o volume e nada tomou o lugar dela.
   *
   * ## ⛔ EXATAMENTE UM dos dois modos, e o app recusa subir sem escolha
   *
   * Nem "nenhum" nem "os dois":
   *
   *   - **nenhum** não é estado seguro, é estado quebrado. O app sobe, o log diz
   *     que está tudo bem, e toda rota de dados responde 500. É a configuração
   *     PELA METADE que este arquivo inteiro existe para recusar;
   *   - **os dois** é o achado **C-21** em forma de variável de ambiente: um
   *     alvo declarado em dois lugares, e ninguém sabendo qual vence. Aqui
   *     venceria o `dominioAssinantes`, em silêncio, e o schema nomeado em
   *     `YF_ASSINANTE` nunca seria servido.
   *
   * ## ⚠️ A FORMA do slug NÃO é conferida aqui, e isso é decisão
   *
   * `FORMA_TENANT` mora em `core/tenant.mjs`, que importa `ErroDeConfiguracao`
   * DESTE arquivo. Trazê-la para cá fecharia um ciclo `modo → tenant → modo`
   * para comprar uma segunda opinião sobre o que é um slug válido — e a que
   * valeria seria a de lá de qualquer jeito, porque `prepararTenant` chama
   * `validarTenant` antes de tocar no banco. Copiar o regex seria pior ainda:
   * duas listas para o mesmo conjunto, e a segunda envelhecendo calada.
   *
   * É a mesma divisão já feita com `DATABASE_URL` no topo deste arquivo: a
   * PRESENÇA é assunto de configuração, a FORMA é assunto de quem usa o valor.
   * Um slug malformado morre na subida, em `validarTenant`, com uma mensagem
   * que distingue `../` de "o regex quebrou" — melhor do que a que caberia aqui.
   */
  /**
   * ⛔ O SEGREDO DO WEBHOOK DO TELEGRAM — opt-in, e a ausência DESLIGA a rota.
   *
   * Ele não é obrigatório como os três do Stripe, e a diferença é a mesma que o
   * bloco daquele grupo descreve: ali a ausência desliga a COBRANÇA em silêncio;
   * aqui ela desliga um recurso, e o app diz que desligou. Sem este valor,
   * `POST /api/telegram/webhook` responde 404 — a rota não existe neste deploy.
   *
   * ⚠️ 404 e não 401: uma rota pública que responde 401 confirma que existe algo
   * atrás dela. Para quem não configurou o assistente, ela simplesmente não está
   * lá, e é essa a verdade.
   *
   * ⛔ E ele é o `secret_token` que se registra no `setWebhook` do Telegram — o
   * MESMO valor dos dois lados. Não é derivado do `TELEGRAM_BOT_TOKEN`: o token
   * do bot nunca deve viajar num header de requisição de entrada.
   */
  const telegramSegredo = String(env.TELEGRAM_WEBHOOK_SECRET ?? '').trim();
  if (telegramSegredo && telegramSegredo.length < SEGREDO_MINIMO) {
    // Mesma régua do segredo de provisionamento, e pela mesma razão: ele é
    // comparado em tempo constante, não tem freio de tentativas, e o único
    // custo de um ataque é a rede.
    faltando.push(
      `TELEGRAM_WEBHOOK_SECRET tem ${telegramSegredo.length} caracteres; o mínimo é ${SEGREDO_MINIMO}`,
    );
  }

  if (netlify) {
    if (!String(env.YF_DATABASE_URL_PROVISIONAMENTO ?? '').trim()) {
      faltando.push('YF_DATABASE_URL_PROVISIONAMENTO é obrigatória na Netlify');
    }
    try { configuracaoDeChaves({ obrigatoria: true, ambiente: env }); }
    catch (e) { faltando.push(e.message); }
    for (const url of [bancoUrl, env.YF_DATABASE_URL_PROVISIONAMENTO].filter(Boolean)) {
      try { opcoesTlsPg(url, { ambiente: env }); }
      catch (e) { faltando.push(e.message); }
    }
  }
  if (ambiente.ambiente) {
    const live = ambiente.ambiente === 'producao';
    if ((live && !/^(?:sk|rk)_live_/.test(stripe.chaveSecreta))
        || (!live && !/^(?:sk|rk)_test_/.test(stripe.chaveSecreta))) {
      faltando.push('STRIPE_SECRET_KEY precisa pertencer ao ambiente Stripe definido por YF_AMBIENTE ou pelo contexto do deploy');
    }
  }

  const urlCadastro = String(env.YF_URL_CADASTRO ?? '').trim();
  let origemCadastro = null;
  if (urlCadastro) {
    try {
      const url = new URL(urlCadastro);
      if (url.protocol !== 'https:' || url.origin !== urlCadastro || url.port) throw new Error();
      origemCadastro = url.origin;
      if (!hosts.includes(url.hostname)) hosts.push(url.hostname);
    } catch {
      faltando.push('YF_URL_CADASTRO precisa ser uma origem HTTPS sem porta, caminho ou credenciais');
    }
    if (dominioAssinantes) faltando.push('YF_URL_CADASTRO e YF_DOMINIO_ASSINANTES são mutuamente exclusivos');
  }
  const remetenteCadastro = String(env.YF_EMAIL_CADASTRO_DE ?? '').trim();
  const googleClientId = String(env.YF_GOOGLE_CLIENT_ID ?? '').trim();
  const googleClientSecret = String(env.YF_GOOGLE_CLIENT_SECRET ?? '').trim();
  if ((googleClientId || googleClientSecret) && (!origemCadastro
      || !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(googleClientId)
      || !/^[A-Za-z0-9_-]{16,255}$/.test(googleClientSecret))) {
    faltando.push('YF_GOOGLE_CLIENT_ID e YF_GOOGLE_CLIENT_SECRET exigem um cliente OAuth Web e YF_URL_CADASTRO');
  }
  const chaveEmailCadastro = String(env.RESEND_API_KEY ?? '').trim();
  if ((remetenteCadastro || chaveEmailCadastro) && (!origemCadastro || !remetenteCadastro
      || remetenteCadastro.length > 254 || /[\r\n]/.test(remetenteCadastro)
      || !/^re_[A-Za-z0-9_-]+$/.test(chaveEmailCadastro))) {
    faltando.push('YF_EMAIL_CADASTRO_DE e RESEND_API_KEY exigem remetente, chave Resend e YF_URL_CADASTRO');
  }
  const hostsCadastroAlternativos = [...new Set(String(env.YF_HOSTS_CADASTRO_ALTERNATIVOS ?? '')
    .split(',').map((host) => host.trim().toLowerCase()).filter(Boolean))];
  const nomeDns = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  if (hostsCadastroAlternativos.length && (!origemCadastro || !hostsCadastroAlternativos.every((host) => nomeDns.test(host)))) {
    faltando.push('YF_HOSTS_CADASTRO_ALTERNATIVOS exige YF_URL_CADASTRO e nomes DNS exatos, sem porta ou curinga');
  } else {
    hosts.push(...hostsCadastroAlternativos.filter((host) => !hosts.includes(host)));
  }
  stripe.livemode = stripe.chaveSecreta.includes('_live_');
  stripe.diasDeTeste = 3;
  stripe.impostoAutomatico = String(env.STRIPE_AUTOMATIC_TAX ?? '').trim() === '1';
  stripe.cadastroLive = String(env.STRIPE_CADASTRO_LIVE ?? '').trim() === '1';
  if (stripe.cadastroLive && (!origemCadastro || !stripe.livemode)) {
    faltando.push('STRIPE_CADASTRO_LIVE exige chave Stripe live e origem de cadastro');
  }

  const chaveSandbox = String(env.STRIPE_SANDBOX_SECRET_KEY ?? '').trim();
  const precoSandbox = String(env.STRIPE_SANDBOX_PRICE_ID ?? '').trim();
  const webhookSandbox = String(env.STRIPE_SANDBOX_WEBHOOK_SECRET ?? '').trim();
  if (origemCadastro && (chaveSandbox || precoSandbox || webhookSandbox)) {
    const priceId = precoSandbox;
    const webhookSecret = webhookSandbox;
    if (!/^(?:sk|rk)_test_/.test(chaveSandbox) || !/^price_[A-Za-z0-9]+$/.test(priceId)
      || !/^whsec_[A-Za-z0-9_]{26,}$/.test(webhookSecret) || !stripe.livemode) {
      faltando.push('o cadastro sandbox exige chave Stripe de teste, preço, segredo de webhook e origem de cadastro no ambiente live');
    }
    stripe.sandbox = {
      chaveSecreta: chaveSandbox, priceId, webhookSecret, livemode: false,
      diasDeTeste: stripe.diasDeTeste, impostoAutomatico: false,
    };
  }

  const assinanteUnico = String(env.YF_ASSINANTE ?? '').trim().toLowerCase();
  const assinante = urlCadastro ? '' : assinanteUnico;
  if (assinante && dominioAssinantes) {
    faltando.push(
      'YF_ASSINANTE e YF_DOMINIO_ASSINANTES foram declaradas JUNTAS, e os dois modos são '
      + 'mutuamente exclusivos: declare o domínio (multi-assinante) OU o assinante único, nunca ambos',
    );
  } else if (!assinante && !dominioAssinantes && !urlCadastro) {
    faltando.push(
      'YF_ASSINANTE (o assinante único servido por esta instância) ou YF_DOMINIO_ASSINANTES '
      + '(o domínio do modo multi-assinante) — sem uma das duas o app sobe e responde 500 em '
      + 'toda rota de dados, porque não sabe de quem é o banco',
    );
  }

  /**
   * ⛔ `YF_DEV_LOOPBACK_HTTP` — a exceção de DEV ao "só HTTPS" da camada 2.
   *
   * Sem ela não há login pelo navegador em `http://localhost` (achado O-5 da
   * auditoria): o `Origin` em texto claro leva 403. Ligada com "1", aceita
   * `http://` só para os hosts de LOOPBACK já listados em `YF_HOSTS` (ver
   * `origensHospedadas`). Quem a liga é o lançador `.claude/dev-hospedado.mjs`.
   *
   * ⛔ E o app recusa subir com ela no Vercel: lá ela não tem uso legítimo, e
   * declarada por engano seria texto claro aceito num deploy.
   */
  const loopbackHttp = String(env.YF_DEV_LOOPBACK_HTTP ?? '').trim() === '1';
  if (loopbackHttp && (env.VERCEL || netlify)) {
    faltando.push('YF_DEV_LOOPBACK_HTTP é só para desenvolvimento local e não pode ser declarada num deploy do Vercel ou Netlify');
  }

  const openFinanceFicticio = String(env.YF_OPEN_FINANCE_FICTICIO ?? '').trim() === '1';
  if (openFinanceFicticio) {
    const bancos = [env.DATABASE_URL, env.DATABASE_URL_SESSAO, env.YF_DATABASE_URL_PROVISIONAMENTO]
      .filter(Boolean);
    const bancoLocal = bancos.every((dsn) => {
      if (!URL.canParse(dsn)) return false;
      const url = new URL(dsn);
      return ['postgres:', 'postgresql:'].includes(url.protocol)
        && LOOPBACK.test(url.hostname) && !url.searchParams.has('host');
    });
    if (!loopbackHttp || env.VERCEL || env.VERCEL_ENV || env.NODE_ENV === 'production'
        || !hosts.every((host) => LOOPBACK.test(host)) || !bancoLocal) {
      faltando.push('YF_OPEN_FINANCE_FICTICIO exige HTTP e Postgres de loopback e YF_DEV_LOOPBACK_HTTP=1');
    }
  }

  if (faltando.length > 0) {
    throw new ErroDeConfiguracao(
      ['o app exige variáveis que não estão definidas:', '', ...faltando.map((f) => `  · ${f}`)].join('\n'),
    );
  }

  // ⛔ `DATABASE_URL` NÃO SAI DAQUI. Ela carrega a senha do banco embutida: é
  // segredo inteiro, não "uma URL" (regra 15). Quem precisa dela lê de
  // `process.env` dentro de `core/conexao.mjs`, num lugar só. Devolvê-la num
  // objeto de config a faria aparecer no primeiro `JSON.stringify(config)` que
  // alguém puser num log.
  return {
    hosts,
    segredo,
    segredoAccess: segredoAccess || null,
    porta,
    stripe,
    telegram: { segredoWebhook: telegramSegredo || null },
    dominioAssinantes: dominioAssinantes || null,
    origemCadastro,
    googleOAuth: googleClientId && googleClientSecret ? { clientId: googleClientId, clientSecret: googleClientSecret } : null,
    emailCadastro: remetenteCadastro && chaveEmailCadastro ? { remetente: remetenteCadastro, chave: chaveEmailCadastro } : null,
    hostsCadastroAlternativos,
    assinante: assinante || null,
    assinanteLegado: origemCadastro ? assinanteUnico || null : null,
    loopbackHttp,
    openFinanceFicticio,
  };
}

/** Hosts de loopback, com ou sem porta. Nada além destes ganha `http://`. */
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/**
 * Origens aceitas em mutação, no modo hospedado: HTTPS e nada mais.
 *
 * Sem `http://` na lista de propósito. Aceitá-lo permitiria que uma origem em
 * texto claro — um proxy mal configurado, um `Origin` forjado por cliente fora
 * do navegador — passasse pela camada 5.
 *
 * ⚠️ A única exceção é `loopbackHttp` (ver `YF_DEV_LOOPBACK_HTTP` em
 * `configHospedado`): ligada, os hosts de LOOPBACK da lista ganham também a
 * origem `http://`, com a mesma porta. Nenhum outro host ganha.
 */
export function origensHospedadas(hosts, { loopbackHttp = false } = {}) {
  const origens = new Set(hosts.map((h) => `https://${h}`));
  if (loopbackHttp) {
    for (const h of hosts) if (LOOPBACK.test(h)) origens.add(`http://${h}`);
  }
  return origens;
}
