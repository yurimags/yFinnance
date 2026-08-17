/**
 * modo.mjs — local ou hospedado, decidido em UM lugar só.
 *
 * O app nasceu 100% local, e as cinco camadas de `seguranca.mjs` foram
 * desenhadas contra um modelo de ameaça específico: "qualquer página aberta no
 * meu navegador", não "qualquer pessoa na internet". Hospedar troca o modelo
 * inteiro, e três das cinco camadas deixam de fazer sentido literal:
 *
 *   1. bind em 127.0.0.1        → 0.0.0.0:$PORT, senão a plataforma não alcança
 *   2. guarda de loopback       → recusaria 100% do tráfego real
 *   3. allowlist do header Host → o host passa a ser o domínio de verdade
 *   4. token por inicialização  → é entregue abrindo o navegador com `#token=`,
 *                                 e não há navegador para abrir do outro lado
 *   5. Origin + método          → continua valendo, com a origem real
 *
 * ⚠️ ESTE ARQUIVO FALHA FECHADO. Qualquer coisa que não seja o opt-in explícito
 * `YF_MODO=hospedado` é lida como LOCAL. Um erro de digitação na variável, um
 * `.env` não carregado, uma plataforma que não propagou o ambiente — todos caem
 * no modo restrito, que recusa tráfego não-loopback. O contrário (assumir
 * hospedado por engano) abriria a API para a internet em silêncio.
 */

export const LOCAL = 'local';
export const HOSPEDADO = 'hospedado';

export class ErroDeConfiguracao extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = 'ErroDeConfiguracao';
  }
}

/** O opt-in é EXATO: só a palavra inteira liga o modo hospedado. */
export function lerModo(env = process.env) {
  return String(env.YF_MODO ?? '').trim().toLowerCase() === HOSPEDADO ? HOSPEDADO : LOCAL;
}

export function ehHospedado(env = process.env) {
  return lerModo(env) === HOSPEDADO;
}

/**
 * O caminho absoluto do volume: informação para o dono LOCAL, mapa do volume
 * para quem lê num serviço hospedado (ADR-0049 §1).
 *
 * A decisão é de DESTINATÁRIO, exatamente como a de `corpoDoErro` (ADR-0048 §1).
 * Em modo local quem lê é a pessoa que tem o disco na mão: a tela de importação
 * manda ela pôr arquivos naquela pasta, e a de diagnóstico existe para dizer
 * onde o banco está — esconder ali não protege ninguém e quebra o produto. Em
 * modo hospedado quem lê não tem acesso ao disco, e o caminho só serve para
 * mapear a estrutura do volume de um serviço multi-assinante.
 *
 * ⚠️ FALHA FECHADO PARA O LADO OPOSTO ao de `lerModo`, e é de propósito. Ali o
 * risco de errar é abrir a API para a internet, então tudo que não é o opt-in
 * exato vira LOCAL. Aqui o risco de errar é mostrar o volume, então tudo que não
 * é `LOCAL` exato esconde. Escrever `modo !== HOSPEDADO` revelaria o caminho
 * para um `ctx` montado à mão sem `modo`, e o `ctx` de `criarServidor` tem
 * default — mas quem monta um à mão num teste ou numa ferramenta não tem.
 *
 * Devolve sempre `null` no lugar de sumir com o campo: uma tela que lê
 * `info.banco.caminho` distingue `null` (não é para você ver) de `undefined`
 * (servidor antigo, ou eu li o campo errado).
 */
export function caminhoVisivel(modo, caminho) {
  return modo === LOCAL ? (caminho ?? null) : null;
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

  const hosts = String(env.YF_HOSTS ?? '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (hosts.length === 0) faltando.push('YF_HOSTS (domínios que podem aparecer no header Host, separados por vírgula)');

  const dirDados = String(env.YF_DIR_DADOS ?? '').trim();
  if (!dirDados) faltando.push('YF_DIR_DADOS (caminho do volume persistente — sem ele o banco morre no próximo deploy)');

  const segredo = String(env.YF_SEGREDO_PROVISIONAMENTO ?? '').trim();
  if (!segredo) {
    faltando.push(`YF_SEGREDO_PROVISIONAMENTO (mínimo ${SEGREDO_MINIMO} caracteres — libera a criação da PRIMEIRA conta)`);
  } else if (segredo.length < SEGREDO_MINIMO) {
    faltando.push(`YF_SEGREDO_PROVISIONAMENTO tem ${segredo.length} caracteres; o mínimo é ${SEGREDO_MINIMO}`);
  }

  const porta = Number(env.PORT ?? 0);
  if (!Number.isInteger(porta) || porta <= 0 || porta > 65535) {
    faltando.push(`PORT (a plataforma normalmente a injeta; veio "${env.PORT ?? '(ausente)'}")`);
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
  if (webhookSecrets.length === 0) {
    faltando.push('STRIPE_WEBHOOK_SECRET (o segredo do endpoint de webhook — sem ele nenhum pagamento é reconhecido)');
  }
  if (!stripe.chaveSecreta) {
    faltando.push('STRIPE_SECRET_KEY (a chave secreta — sem ela não há como abrir checkout nem portal)');
  } else if (!/^sk_(test|live)_/.test(stripe.chaveSecreta)) {
    // A forma é conferida porque o erro mais provável é colar a PUBLICÁVEL
    // (`pk_…`) no lugar da secreta — e isso daria 401 do Stripe só na primeira
    // cobrança de verdade, que é o pior momento possível para descobrir.
    faltando.push('STRIPE_SECRET_KEY não tem a forma de chave secreta (`sk_test_…` ou `sk_live_…`)');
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

  if (faltando.length > 0) {
    throw new ErroDeConfiguracao(
      ['YF_MODO=hospedado exige variáveis que não estão definidas:', '', ...faltando.map((f) => `  · ${f}`)].join('\n'),
    );
  }

  return { hosts, dirDados, segredo, porta, stripe, dominioAssinantes: dominioAssinantes || null };
}

/**
 * Origens aceitas em mutação, no modo hospedado: HTTPS e nada mais.
 *
 * Sem `http://` na lista de propósito. Aceitá-lo permitiria que uma origem em
 * texto claro — um proxy mal configurado, um `Origin` forjado por cliente fora
 * do navegador — passasse pela camada 5.
 */
export function origensHospedadas(hosts) {
  return new Set(hosts.map((h) => `https://${h}`));
}
