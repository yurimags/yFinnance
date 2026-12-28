/**
 * Fase 6 — o app é local, e isso é MEDIDO.
 *
 * O Definition of Done tem itens que, até aqui, eram verificados à mão e
 * escritos no README. Este arquivo os transforma em portão:
 *
 *   - nenhuma URL externa fora das saídas de rede declaradas;
 *   - nenhuma chamada de rede fora delas;
 *   - o servidor escuta exclusivamente em 127.0.0.1;
 *   - dependências diretas limitadas às aprovadas;
 *   - nenhum segredo versionado.
 *
 * A lição que o projeto já registrou três vezes vale aqui também: **uma
 * barreira afirmada em documento não é uma barreira.** Enquanto isto era um
 * parágrafo do README, uma importação distraída de fonte de CDN passaria.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { SEGREDO_MINIMO, configHospedado, origensHospedadas } from '../src/core/modo.mjs';
import { CSP, cabecalhosBase, origemPermitida } from '../src/http/seguranca.mjs';
import { ORIGENS } from '../src/dominio/transacoes.mjs';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const DIR_VENDOR = path.join(RAIZ, 'src', 'web', 'vendor');

/**
 * Todo arquivo de código ESCRITO NESTE PROJETO.
 *
 * `src/web/vendor/` fica de fora. O portão `VENDOR` valida separadamente a
 * única biblioteca aprovada por nome, licença, hash e ausência de primitivas
 * de rede ou execução dinâmica.
 */
function arquivosDoApp() {
  const encontrados = [];
  const percorrer = (dir) => {
    for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', '.git', 'dados', 'importar', 'fixtures', 'vendor'].includes(entrada.name)) continue;
      const completo = path.join(dir, entrada.name);
      if (entrada.isDirectory()) { percorrer(completo); continue; }
      if (/\.(mjs|js|html|css|svg)$/.test(entrada.name)) encontrados.push(completo);
    }
  };
  percorrer(path.join(RAIZ, 'src'));
  // ⛔ `api/` é a função de PRODUÇÃO no Vercel (AUD-017, A12-203). Ela ficava fora
  // de todos os portões abaixo: uma chamada de rede, um pacote de terceiro ou
  // uma chave colada em `api/proxy.mjs` passava verde nos cinco.
  percorrer(path.join(RAIZ, 'api'));
  encontrados.push(path.join(RAIZ, 'servidor-hospedado.mjs'));
  return encontrados;
}

const relativo = (p) => path.relative(RAIZ, p).replace(/\\/g, '/');

/**
 * Remove comentários antes de procurar por padrão proibido.
 *
 * Sem isso, o próprio comentário *"nunca 0.0.0.0"* — que existe para explicar
 * a regra — reprovaria o teste que verifica a regra. É a armadilha do
 * ADR-0017 em outra forma: um portão que acusa a documentação dele mesmo.
 */
function semComentarios(conteudo) {
  return conteudo
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/^\s*\/\/.*$/gm, ' ')
    .replace(/^\s*(--|<!--)[\s\S]*?$/gm, ' ');
}

// ===========================================================================
// Zero rede, e zero Pluggy
// ===========================================================================

/**
 * O portão da decisão da Fase L: **não haverá integração com a Pluggy neste
 * app** (ADR-0054).
 *
 * Ele varre CÓDIGO, com os comentários removidos, e é essa a diferença que o
 * torna útil. As migrations 009 e 014 nomeiam a Pluggy porque contam a
 * história — a 009 criou a staging, a 014 a derrubou —, e `env.mjs`,
 * `rotas.mjs`, `servidor.mjs` e `estilo.css` a citam para explicar por que uma
 * decisão foi tomada. Apagar essas frases não tornaria o produto mais limpo;
 * tornaria as decisões inexplicáveis. O que não pode voltar é IDENTIFICADOR:
 * uma tabela, uma variável, uma chave de configuração, uma URL.
 *
 * ⚠️ Este portão NÃO alcança (armadilha 25): um cliente da Pluggy escrito sob
 * outro nome. Ele pega o retorno pelo caminho óbvio — alguém reabrindo o que
 * a 014 fechou — e não uma reimplementação deliberadamente disfarçada. Para
 * essa, quem responde é o portão de URL externa logo abaixo, que conta as
 * saídas de rede e reprova na quarta seja qual for o nome dela.
 */
test('DoD — a Pluggy não voltou: nenhum identificador dela em código (ADR-0054)', () => {
  const reincidentes = [];
  for (const arquivo of arquivosDoApp()) {
    const codigo = semComentarios(fs.readFileSync(arquivo, 'utf8'));
    if (/pluggy/i.test(codigo)) reincidentes.push(relativo(arquivo));
  }
  assert.deepEqual(
    reincidentes, [],
    `a Pluggy saiu do produto na Fase L; estes arquivos a trouxeram de volta em código: ${reincidentes.join(', ')}`,
  );

  // O recíproco no domínio: `ORIGENS` é o teto que `transacoes.criar` consulta,
  // e ele tem de recusar a origem mesmo com o CHECK da migration 003 ainda
  // aceitando 'pluggy' — mudar aquele CHECK exigiria recriar `transacoes`, e a
  // migration 010 já decidiu que o risco é desproporcional. O piso do banco tem
  // sete valores; o teto tem seis, e é o teto que decide.
  assert.ok(!ORIGENS.includes('pluggy'), 'ORIGENS não pode aceitar a origem pluggy');
  assert.equal(ORIGENS.length, 6, `ORIGENS deveria ter 6 valores, tem ${ORIGENS.length}: ${ORIGENS.join(', ')}`);
});

test('DoD — nenhuma URL externa no código, fora das saídas declaradas', () => {
  // Exceções, cada uma com o motivo:
  //  * `telegram.mjs` e `ia.mjs` são o assistente (Fase 7). Os dois nascem
  //    DESLIGADOS e exigem credencial no .env; sem isso não há chamada. A
  //    lista aqui é o que torna essa saída uma decisão registrada em vez de
  //    uma exceção que apareceu sozinha — se um terceiro host aparecer em
  //    qualquer arquivo, este teste reprova, e é para reprovar mesmo;
  //  * `favicon.svg` e `componentes.js` trazem o namespace XML do SVG, que é
  //    identificador de vocabulário e nunca é buscado — `createElementNS`
  //    exige a string literal.
  // A Pluggy saiu do app na Fase 7 (o dono pediu para desfazer a conexão com
  // o banco): com ela, saiu o único módulo que falava com `api.pluggy.ai`. Na
  // Fase L saiu o resto — a migration 014 derrubou as tabelas de staging da
  // 009, e `importacao.mjs` não as consulta mais (ADR-0054).
  const permitidos = new Map([
    // Constantes de comparação de origem da sonda. Não são chamadas HTTP.
    ['src/http/checagem-entrega.mjs', /^https:\/\/yfinnance(?:-hml)?\.ytech\.app\.br$/],
    ['src/integracoes/telegram.mjs', /api\.telegram\.org/],
    ['src/integracoes/ia.mjs', /api\.anthropic\.com/],
    ['src/integracoes/meta-mensagens.mjs', /^https:\/\/(?:graph\.facebook\.com|wa\.me\/|ig\.me\/m\/)$/],
    ['src/integracoes/openrouter.mjs', /^https:\/\/openrouter\.ai\/api\/v1\/chat\/completions$/],
    ['src/dominio/telegram-vinculo.mjs', /^https:\/\/t\.me\/$/],
    // A TERCEIRA saída, e a primeira que não é opt-in: cobrança (ADR-0042).
    // Ela não fica atrás de um `.env` opcional como as duas acima — no modo
    // hospedado ela é o produto. Entra aqui como decisão registrada, e é por
    // isso que o portão reprovou antes desta linha existir.
    ['src/integracoes/stripe.mjs', /api\.stripe\.com/],
    // Provedor transacional com chave restrita ao envio da confirmação.
    ['src/integracoes/email-cadastro.mjs', /^https:\/\/api\.resend\.com\/emails$/],
    // Emissor, autorização, troca de código e chaves públicas do Google OIDC.
    ['src/integracoes/google-oidc.mjs', /^https:\/\/(?:accounts\.google\.com(?:\/o\/oauth2\/v2\/auth)?|oauth2\.googleapis\.com\/token|www\.googleapis\.com\/oauth2\/v3\/certs)$/],
    // Checkout hospedado: este endereço só valida o redirecionamento do navegador.
    ['src/http/cadastro.mjs', /^https:\/\/checkout\.stripe\.com$/],
    // As telas de adesão e assinatura validam a origem antes do redirecionamento.
    ['src/http/adesao.mjs', /^https:\/\/checkout\.stripe\.com$/],
    ['src/http/troca-plano.mjs', /^https:\/\/billing\.stripe\.com$/],
    ['src/web/mais.js', /^https:\/\/(?:billing|checkout)\.stripe\.com$/],
    // Literais usados para validar a navegação OAuth e o retorno ao executável.
    ['src/http/rotas.mjs', /^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?$/],
    ['src/http/google.mjs', /^http:\/\/127\\\\\.0\\\\\.0\\\\\.1:\(\[1-9\]\[0-9\]\{3,4\}$/],
    // O app compara origens antes de navegar ao Google, ao Checkout ou de oferecer o instalador do ambiente.
    ['src/web/app.js', /^https:\/\/(?:accounts\.google\.com|checkout\.stripe\.com|yfinnance(?:-hml)?\.ytech\.app\.br|yfinnance\.vercel\.app|yfinnance-stripe-preview\.vercel\.app\/\?cadastro=1)$/],
    // Referência legal acessada apenas quando o leitor segue o link da política.
    ['src/web/privacidade.html', /^https:\/\/www\.planalto\.gov\.br\/ccivil_03\/_ato2015-2018\/2018\/lei\/l13709\.htm$/],
    ['src/web/favicon.svg', /www\.w3\.org/],
    ['src/web/componentes.js', /www\.w3\.org\/2000\/svg/],
    // O grão do substrato é um `data:image/svg+xml` embutido, e SVG inline
    // exige o namespace literal. É a mesma classe das duas linhas acima:
    // identificador de vocabulário, nunca buscado — e neste caso a imagem já
    // está DENTRO da URL, então não há requisição possível nem em teoria.
    ['src/web/estilo.css', /www\.w3\.org\/2000\/svg/],
    // AUD-017: `api/` entrou na varredura, e trouxe UMA URL. Ela é a BASE do
    // `new URL(request.url, base)` do adaptador, que só existe para o parser
    // aceitar um caminho relativo: só `pathname` e `search` seguem adiante, e
    // nada é buscado nela (`tests/adaptador.test.mjs` tem o portão de texto).
    ['api/proxy.mjs', /^http:\/\/adaptador\.invalido$/],
  ]);

  const infracoes = [];
  for (const arquivo of arquivosDoApp()) {
    const nome = relativo(arquivo);
    const conteudo = fs.readFileSync(arquivo, 'utf8');
    for (const url of conteudo.match(/https?:\/\/[^\s"'`)]+/g) ?? []) {
      if (/127\.0\.0\.1|localhost|\[::1\]|\$\{/.test(url)) continue;
      const permitido = permitidos.get(nome);
      if (permitido && permitido.test(url)) continue;
      infracoes.push(`${nome}: ${url}`);
    }
  }

  assert.deepEqual(infracoes, [], `URL externa fora do permitido:\n${infracoes.join('\n')}`);
});

/**
 * Os arquivos do frontend que podem chamar `fetch`. Fechada, e nomeada.
 *
 * Cada um é o cliente HTTP de UMA interface, e cada um fala só com a própria
 * origem por caminho relativo — o que o caso mais abaixo afirma, arquivo a
 * arquivo, em vez de confiar na intenção.
 */
const CLIENTES_DO_FRONTEND = new Set(['src/web/app.js', 'src/web/admin.js']);

test('DoD — só os módulos de integração chamam a rede', () => {
  // `src/app.mjs` usa `node:http` para CRIAR o servidor e para o healthcheck
  // contra o próprio loopback. É o oposto de sair para a rede.
  const servidorLocal = new Set(['src/app.mjs']);

  // As saídas para a rede são declaradas por módulo.
  const podemSair = new Set([
    'src/integracoes/telegram.mjs',
    'src/integracoes/ia.mjs',
    'src/integracoes/stripe.mjs',
    'src/integracoes/email-cadastro.mjs',
    'src/integracoes/google-oidc.mjs',
    'src/integracoes/openrouter.mjs',
    'src/integracoes/meta-mensagens.mjs',
  ]);
  const infracoes = [];

  for (const arquivo of arquivosDoApp()) {
    const nome = relativo(arquivo);
    if (podemSair.has(nome)) continue;
    const conteudo = semComentarios(fs.readFileSync(arquivo, 'utf8'));

    /**
     * `fetch(` no frontend é a chamada à PRÓPRIA API, em caminho relativo. Os
     * clientes do frontend são NOMEADOS, e são dois desde o painel de
     * administração (ADR-0057): `app.js` para o titular, `admin.js` para o
     * operador.
     *
     * ⚠️ Era um nome só, e virar um conjunto NÃO afrouxa o portão — a lista
     * continua fechada, e um terceiro arquivo com `fetch` reprova. O que a
     * mudança admite é que existem duas interfaces, e elas não podem
     * compartilhar cliente HTTP: `app.js` renova access token de titular por
     * cookie de refresh, `admin.js` manda uma sessão de operador que vive só em
     * memória. Um cliente comum aos dois faria a credencial de um caber no
     * caminho do outro, que é exatamente o que a separação de identidades
     * existe para impedir. O caso de origem própria passou a cobrir os dois.
     */
    if (!CLIENTES_DO_FRONTEND.has(nome) && /\bfetch\s*\(/.test(conteudo)) infracoes.push(`${nome}: fetch(`);

    /**
     * ⛔ FURO MEDIDO, e a medição está no ADR-0042 §7.
     *
     * A linha acima procura `fetch` COM PARÊNTESE, ou seja, a chamada. Uma
     * REFERÊNCIA — `{ buscar = globalThis.fetch }`, injeção de dependência — não
     * tem parêntese nenhum, e passava. Medido em 17/08/2026: `stripe.mjs`
     * entrou no repositório com `globalThis.fetch` e este teste ficou VERDE
     * enquanto o de URL externa reprovava.
     *
     * O padrão que existe para pegar saída de rede não pode ser cego justamente
     * para a forma que um módulo bem escrito usa — e injeção de `fetch` é a
     * forma que este projeto adotou para poder testar sem tocar a rede.
     */
    if (/\b(?:globalThis|window|self)\.fetch\b/.test(conteudo)) infracoes.push(`${nome}: referência a fetch`);
    if (/\bXMLHttpRequest\b|\bnew WebSocket\b|\bnavigator\.sendBeacon\b|\bimport\(['"]https?:/.test(conteudo)) {
      infracoes.push(`${nome}: cliente de rede`);
    }
    if (!servidorLocal.has(nome) && /from '(node:https?)'/.test(conteudo)) {
      infracoes.push(`${nome}: importa ${/from '(node:https?)'/.exec(conteudo)[1]}`);
    }
  }
  assert.deepEqual(infracoes, [], `chamada de rede fora dos módulos de integração:\n${infracoes.join('\n')}`);
});

test('DoD — cada cliente do frontend só fala com a própria origem, por caminho relativo', () => {
  /**
   * ⚠️ O denominador é afirmado: o laço percorre `CLIENTES_DO_FRONTEND`, e um
   * conjunto vazio passaria sem medir nada (armadilha 1).
   */
  assert.equal(CLIENTES_DO_FRONTEND.size, 2, 'a lista de clientes do frontend mudou');

  for (const nome of CLIENTES_DO_FRONTEND) {
    const conteudo = fs.readFileSync(path.join(RAIZ, ...nome.split('/')), 'utf8');
    const chamadas = conteudo.match(/fetch\s*\([^)]*/g) ?? [];
    assert.equal(chamadas.length, 1, `${nome}: um cliente HTTP tem UM ponto de saída, achei ${chamadas.length}`);
    assert.match(chamadas[0], /fetch\(url/, `${nome}: a chamada não usa a URL montada a partir de caminho relativo`);
    assert.ok(!/fetch\(\s*['"`]https?:/.test(conteudo), `${nome}: URL absoluta no fetch`);
    // `url` começa como o `caminho` recebido, e todo chamador passa "/api/...".
    assert.match(conteudo, /let url = caminho;/, `${nome}: a URL não nasce do caminho relativo recebido`);
  }
});

// ===========================================================================
// Bind, dependências e segredos
// ===========================================================================

/**
 * Hospedado é o único modo (ADR-0060 §1, Fase O): não há mais opt-in a
 * conferir, só a garantia de que existe UMA fonte para o endereço aberto, e
 * que nenhum outro arquivo carrega a literal.
 */
test('DoD — o endereço de escuta: ENDERECO é loopback, ENDERECO_HOSPEDADO é a única literal aberta', () => {
  const app = fs.readFileSync(path.join(RAIZ, 'src', 'app.mjs'), 'utf8');
  assert.match(app, /export const ENDERECO = '127\.0\.0\.1'/);
  assert.match(
    app,
    /export function escutar\(servidor, porta, endereco = ENDERECO\)/,
    'o parâmetro de endereço tem de ter ENDERECO como default; sem isso, um chamador esquecido abre o servidor',
  );
  assert.match(app, /servidor\.listen\(porta, endereco\)/);
  assert.match(app, /export const ENDERECO_HOSPEDADO = /);

  // Nenhum arquivo do app carrega a literal do endereço aberto. `app.mjs` a
  // monta por partes, e é justamente para esta varredura continuar valendo.
  for (const arquivo of arquivosDoApp()) {
    const conteudo = semComentarios(fs.readFileSync(arquivo, 'utf8'));
    assert.ok(!/0\.0\.0\.0/.test(conteudo), `${relativo(arquivo)} menciona 0.0.0.0 em código`);
    for (const chamada of conteudo.match(/\.listen\([^)]*\)/g) ?? []) {
      assert.match(
        chamada,
        /ENDERECO|endereco/,
        `${relativo(arquivo)} chama listen sem passar pelo endereço nomeado: ${chamada}`,
      );
    }
  }
});

test('MODO — o modo hospedado RECUSA subir sem cada variável que o protege', () => {
  const completo = {
    YF_HOSTS: 'exemplo.com',
    /**
     * ⛔ Era `YF_DIR_DADOS`, e ela MORREU (`src/core/modo.mjs`, cabeçalho).
     *
     * O portão dizia medir "cada variável que protege o modo hospedado" e
     * media a de ontem: cobrava um diretório de dados que não existe mais, e
     * deixava `DATABASE_URL` — a que decide se a função fala com banco algum —
     * completamente fora da lista.
     *
     * ⚠️ Valor sintético: nenhum caso deste arquivo abre conexão.
     */
    DATABASE_URL: 'postgresql://naoexiste:naoexiste@127.0.0.1:5432/naoexiste',
    YF_SEGREDO_PROVISIONAMENTO: 'a'.repeat(SEGREDO_MINIMO),
    PORT: '8080',
    /**
     * ⛔ As três do Stripe entraram DEPOIS de este teste reprovar (ADR-0042 §5).
     *
     * Elas não são opt-in como o Telegram e a IA, e a diferença é de natureza:
     * ali a ausência desliga um recurso; aqui ela desliga a COBRANÇA — e o
     * silêncio é total. Sem `STRIPE_WEBHOOK_SECRET` o app responde 500 em todo
     * webhook, o Stripe reenvia por três dias e desiste, e a partir daí quem
     * pagou nunca vira pagante e quem cancelou nunca perde o acesso. Nada no
     * app parece quebrado.
     */
    STRIPE_WEBHOOK_SECRET: 'whsec_' + 'p'.repeat(32),
    STRIPE_SECRET_KEY: 'sk_test_placeholder',
    STRIPE_PRICE_ID: 'price_placeholder',
    /**
     * ⛔ `YF_ASSINANTE` entrou na Fase S, e ela custou um defeito de PRODUÇÃO
     * (achado E-2).
     *
     * O modo de um assinante por processo (ADR-0040) atravessou a migração para
     * Postgres sem nunca dizer QUAL schema servir. O entrypoint entregava o
     * handle do registro como se fosse o banco do cliente, e a primeira rota de
     * API perguntava `quantosUsuarios` — tabela que não existe lá. Medido no
     * preview em 25/08/2026: **500 em toda rota de dados**, com o log falando de
     * uma relação ausente e não de configuração.
     *
     * ⚠️ Por isso ela está na lista de OBRIGATÓRIAS logo abaixo, e não aqui como
     * enfeite: "ausente" não era um modo seguro, era um app quebrado que subia
     * dizendo que estava bem.
     */
    YF_ASSINANTE: 'teste-assinante-unico',
  };
  assert.doesNotThrow(() => configHospedado(completo));

  for (const chave of [
    'YF_HOSTS', 'DATABASE_URL', 'YF_SEGREDO_PROVISIONAMENTO',
    'STRIPE_WEBHOOK_SECRET', 'STRIPE_SECRET_KEY', 'STRIPE_PRICE_ID',
    'YF_ASSINANTE',
  ]) {
    const sem = { ...completo };
    delete sem[chave];
    assert.throws(
      () => configHospedado(sem),
      (e) => e.name === 'ErroDeConfiguracao' && e.message.includes(chave),
      `sem ${chave} o modo hospedado tinha de recusar subir, e dizer qual falta`,
    );
  }

  /**
   * ⛔ `PORT` SAIU DA LISTA ACIMA, e não porque deixou de importar.
   *
   * Ela deixou de ser OBRIGATÓRIA na Fase O, e está escrito no cabeçalho de
   * `src/core/modo.mjs`: numa função Vercel quem escolhe a porta é a
   * plataforma, e exigi-la faria o app recusar subir no ambiente para o qual
   * ele foi feito. Exigir aqui uma variável que o produto não exige mais é o
   * portão cobrando a arquitetura de ontem.
   *
   * ⚠️ Mas o que ela protege AGORA continua tendo de ser medido, e é outra
   * coisa: ausente é decisão da plataforma; PRESENTE E INVÁLIDA é engano — e
   * engano silencioso é exatamente o que este arquivo existe para impedir.
   */
  for (const valorRuim of ['abacaxi', '0', '-1', '65536', '8080.5']) {
    assert.throws(
      () => configHospedado({ ...completo, PORT: valorRuim }),
      (e) => e.name === 'ErroDeConfiguracao' && e.message.includes('PORT'),
      `PORT="${valorRuim}" não é porta válida, e o app tinha de recusar subir`,
    );
  }

  // E a ausência dela passa, que é o modo em que a Vercel roda.
  const semPorta = { ...completo };
  delete semPorta.PORT;
  assert.doesNotThrow(() => configHospedado(semPorta));

  // Segredo curto é pior que segredo ausente: parece configurado.
  assert.throws(
    () => configHospedado({ ...completo, YF_SEGREDO_PROVISIONAMENTO: 'curto' }),
    /YF_SEGREDO_PROVISIONAMENTO tem 5 caracteres/,
  );

  // ⚠️ O erro mais provável com a chave do Stripe é colar a PUBLICÁVEL no lugar
  // da secreta. Sem esta conferência, isso daria 401 do Stripe só na primeira
  // cobrança de verdade — o pior momento possível para descobrir.
  assert.throws(
    () => configHospedado({ ...completo, STRIPE_SECRET_KEY: 'pk_test_publicavel' }),
    /forma de chave secreta/,
  );

  /**
   * ⛔ EXATAMENTE UM DOS DOIS MODOS. Nem nenhum, nem os dois.
   *
   * `YF_DOMINIO_ASSINANTES` continua sendo opt-in, e a ausência dele continua
   * sendo um MODO — mas o outro modo agora tem de dizer o próprio nome. O que
   * deixou de ser aceito é a configuração que não escolhe: ela subia, logava
   * bem, e respondia 500 em toda rota de dados (achado E-2).
   */
  const soDominio = { ...completo, YF_DOMINIO_ASSINANTES: 'exemplo.com' };
  delete soDominio.YF_ASSINANTE;

  assert.doesNotThrow(() => configHospedado(completo));
  assert.equal(configHospedado(completo).dominioAssinantes, null);
  assert.equal(configHospedado(completo).assinante, 'teste-assinante-unico');
  assert.doesNotThrow(() => configHospedado(soDominio));
  assert.equal(configHospedado(soDominio).dominioAssinantes, 'exemplo.com');
  assert.equal(
    configHospedado(soDominio).assinante, null,
    'no modo multi-assinante quem responde por uma requisição é o resolvedor, e `assinante` tem de ser null',
  );

  /**
   * ⛔ E os DOIS juntos é erro — o achado C-21 em forma de variável de ambiente.
   *
   * Um alvo declarado em dois lugares é um comando que não sabe qual é o dele.
   * Aqui venceria o domínio, em silêncio, e o schema nomeado em `YF_ASSINANTE`
   * nunca seria servido: o operador leria a própria configuração e concluiria o
   * contrário do que está rodando.
   */
  assert.throws(
    () => configHospedado({ ...completo, YF_DOMINIO_ASSINANTES: 'exemplo.com' }),
    (e) => e.name === 'ErroDeConfiguracao' && /mutuamente exclusiv/.test(e.message),
    'declarar os DOIS modos ao mesmo tempo tinha de recusar subir',
  );

  // ⛔ Mas declarado FORA de `YF_HOSTS` é erro, e é um erro que só apareceria em
  // produção: o webhook do Stripe chega no domínio RAIZ, não num subdomínio, e
  // sem ele na camada 3 todo evento levaria 403 antes de qualquer coisa.
  // ⚠️ Sobre `soDominio`, e não sobre `completo`: com as duas variáveis
  // declaradas o erro de exclusividade entra na mesma lista, e o caso passaria
  // pela razão errada — verde por causa de um defeito que não é o medido aqui.
  assert.throws(
    () => configHospedado({ ...soDominio, YF_DOMINIO_ASSINANTES: 'outro.app' }),
    /tem de estar também em YF_HOSTS/,
  );
});

/**
 * `vercel.json` é uma SEGUNDA FONTE dos cabeçalhos de segurança, e ela é
 * inevitável: o Vercel serve `src/web/` como arquivo estático, sem passar pelo
 * Node, então `cabecalhosDeDocumento()` não roda ali. O que dá para fazer é
 * impedir que as duas divirjam em silêncio — que é o modo como uma segunda
 * fonte sempre estraga.
 *
 * ⚠️ E o teste do `//` não é decoração: a primeira versão deste arquivo trazia
 * a explicação acima DENTRO do JSON, na convenção `"//"`. O Vercel valida o
 * schema estritamente e recusou o deploy inteiro com
 * `should NOT have additional property "//"` — sem log de build, porque falha
 * antes de construir. JSON não tem comentário, e aqui nem a convenção vale.
 */
test('VERCEL — os cabeçalhos servidos pelo Vercel são os mesmos que o Node serve', () => {
  const bruto = fs.readFileSync(path.join(RAIZ, 'vercel.json'), 'utf8');
  const conf = JSON.parse(bruto);

  const contemChaveDeComentario = (v) => {
    if (Array.isArray(v)) return v.some(contemChaveDeComentario);
    if (v && typeof v === 'object') {
      return Object.keys(v).includes('//') || Object.values(v).some(contemChaveDeComentario);
    }
    return false;
  };
  assert.ok(!contemChaveDeComentario(conf), 'o schema do Vercel recusa a chave "//" e derruba o deploy inteiro');

  assert.equal(conf.outputDirectory, 'src/web', 'servir a raiz do repo publicaria código, testes e docs');

  const regra = conf.headers?.find((h) => h.source === '/(.*)');
  assert.ok(regra, 'tem de haver uma regra de cabeçalho valendo para todo caminho');
  const servidos = Object.fromEntries(regra.headers.map((h) => [h.key, h.value]));

  assert.equal(servidos['Content-Security-Policy'], CSP, 'a CSP do Vercel divergiu da de seguranca.mjs');

  for (const [chave, valor] of Object.entries(cabecalhosBase())) {
    assert.equal(servidos[chave], valor, `${chave} divergiu entre o Vercel e cabecalhosBase()`);
  }

  // HSTS só existe do lado hospedado — local é http://127.0.0.1.
  assert.match(servidos['Strict-Transport-Security'] ?? '', /max-age=\d{7,}/);
});

test('MODO — hospedado só aceita origem HTTPS em mutação', () => {
  const origens = origensHospedadas(['exemplo.com', 'outro.app']);
  assert.ok(origens.has('https://exemplo.com'));
  assert.ok(origens.has('https://outro.app'));
  assert.ok(!origens.has('http://exemplo.com'), 'origem em texto claro não pode entrar na allowlist');
});

/**
 * ⛔ A exceção de DEV para `http://localhost`, e o tamanho dela.
 *
 * Sem ela não há login pelo navegador em `http://localhost` (achado O-5): a
 * camada anti-CSRF só aceita origem HTTPS. Ela é opt-in por
 * `YF_DEV_LOOPBACK_HTTP=1`, que só o lançador `.claude/dev-hospedado.mjs` liga,
 * vale só para os hosts de LOOPBACK já listados em `YF_HOSTS` (com a porta
 * exata) e o app recusa subir com ela no Vercel.
 */
test('MODO — a exceção de dev aceita http só em loopback da lista, e só ligada', () => {
  const hosts = ['localhost:8734', '127.0.0.1:8734', 'exemplo.com'];

  const desligada = origensHospedadas(hosts);
  assert.ok(!desligada.has('http://localhost:8734'), 'sem a variável, http continua fora');

  const ligada = origensHospedadas(hosts, { loopbackHttp: true });
  assert.ok(ligada.has('https://localhost:8734'));
  assert.ok(ligada.has('http://localhost:8734'));
  assert.ok(ligada.has('http://127.0.0.1:8734'));
  assert.ok(!ligada.has('http://exemplo.com'), 'host que não é loopback nunca ganha http');
  assert.ok(!ligada.has('http://localhost:9999'), 'só a porta listada em YF_HOSTS');

  assert.equal(origemPermitida('http://localhost:8734', { hosts, loopbackHttp: true }), true);
  assert.equal(origemPermitida('http://localhost:8734', { hosts }), false);
  assert.equal(origemPermitida('http://exemplo.com', { hosts, loopbackHttp: true }), false);
});

test('MODO — YF_DEV_LOOPBACK_HTTP liga a exceção e é recusada no Vercel', () => {
  const env = {
    YF_HOSTS: 'localhost:8734',
    DATABASE_URL: 'postgresql://naoexiste:naoexiste@127.0.0.1:5432/naoexiste',
    YF_SEGREDO_PROVISIONAMENTO: 'a'.repeat(SEGREDO_MINIMO),
    STRIPE_WEBHOOK_SECRET: 'whsec_' + 'p'.repeat(32),
    STRIPE_SECRET_KEY: 'sk_test_placeholder',
    STRIPE_PRICE_ID: 'price_placeholder',
    YF_ASSINANTE: 'teste-assinante-unico',
  };
  const comOpenFinance = { ...env, YF_OPEN_FINANCE_FICTICIO: '1' };
  assert.equal(configHospedado(env).openFinanceFicticio, false);
  assert.throws(() => configHospedado(comOpenFinance), /YF_OPEN_FINANCE_FICTICIO/);
  const local = { ...comOpenFinance, YF_DEV_LOOPBACK_HTTP: '1' };
  assert.equal(configHospedado(local).openFinanceFicticio, true);
  assert.throws(
    () => configHospedado({ ...local, DATABASE_URL: 'postgresql://127.0.0.1/yf?host=banco.exemplo.com' }),
    /YF_OPEN_FINANCE_FICTICIO/,
  );
  assert.throws(
    () => configHospedado({ ...local, DATABASE_URL: 'postgresql://banco.exemplo.com/financeiro' }),
    /YF_OPEN_FINANCE_FICTICIO/,
  );
  assert.throws(
    () => configHospedado({ ...local, YF_DATABASE_URL_PROVISIONAMENTO: 'postgresql://banco.exemplo.com/financeiro' }),
    /YF_OPEN_FINANCE_FICTICIO/,
  );
  assert.throws(
    () => configHospedado({ ...local, YF_HOSTS: 'localhost:8734,exemplo.com' }),
    /YF_OPEN_FINANCE_FICTICIO/,
  );
  assert.throws(
    () => configHospedado({ ...local, VERCEL: '1' }),
    /YF_OPEN_FINANCE_FICTICIO/,
  );
  assert.equal(configHospedado(env).loopbackHttp, false, 'desligada por padrão');
  assert.equal(configHospedado({ ...env, YF_DEV_LOOPBACK_HTTP: '1' }).loopbackHttp, true);
  assert.throws(
    () => configHospedado({ ...env, YF_DEV_LOOPBACK_HTTP: '1', VERCEL: '1' }),
    (e) => e.name === 'ErroDeConfiguracao' && e.message.includes('YF_DEV_LOOPBACK_HTTP'),
    'a exceção de dev nunca pode valer num deploy',
  );
});

/**
 * As dependências do projeto usam versões fixas.
 *
 * Fixa, e não em faixa (`^8.23.0`), por uma razão que já custou caro em outros
 * projetos: uma faixa deixa a PRÓXIMA instalação escolher código que ninguém
 * auditou, em qualquer máquina, sem que nada no repositório mude.
 */
const VERSAO_PG = '8.23.0';

test('DoD — dependências fixas de Postgres, OCR local e Google OIDC', () => {
  const dependencias = {
    pg: VERSAO_PG,
    '@napi-rs/canvas': '1.2.1',
    '@tesseract.js-data/por': '1.0.0',
    jose: '6.3.1',
    'pdfjs-dist': '6.5.438',
    'tesseract.js': '7.0.0',
  };
  const pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));

  assert.deepEqual(
    pkg.dependencies ?? {},
    dependencias,
    'a lista de dependências é fechada e as versões são fixas',
  );
  assert.deepEqual(pkg.devDependencies ?? {}, {}, 'nem "só para teste" (regra 8)');
  assert.match(pkg.engines.node, />=22/, 'o piso de Node 22 continua, agora por ESM e pelo runtime da plataforma');

  /**
   * O que substitui a asserção de `node_modules`: as importações REAIS.
   *
   * Um especificador é de terceiro quando não é relativo (`./`, `../`), não é
   * do próprio Node (`node:`) e não é URL — a mesma classificação que o
   * carregador de ESM faz.
   */
  const deTerceiro = new Map();
  const anotar = (espec, arquivo) => {
    if (/^[.\/]/.test(espec) || espec.startsWith('node:') || /^[a-z]+:\/\//.test(espec)) return;
    const pacote = espec.startsWith('@') ? espec.split('/').slice(0, 2).join('/') : espec.split('/')[0];
    if (!deTerceiro.has(pacote)) deTerceiro.set(pacote, new Set());
    deTerceiro.get(pacote).add(relativo(arquivo));
  };

  for (const arquivo of arquivosDoApp().filter((a) => a.endsWith('.mjs'))) {
    const codigo = semComentarios(fs.readFileSync(arquivo, 'utf8'));
    for (const m of codigo.matchAll(/(?:^|[\s;}])(?:import|export)\b[^;'"]*?\bfrom\s*['"]([^'"]+)['"]/g)) anotar(m[1], arquivo);
    for (const m of codigo.matchAll(/(?:^|[\s;}])import\s*['"]([^'"]+)['"]/g)) anotar(m[1], arquivo);
    for (const m of codigo.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) anotar(m[1], arquivo);
    for (const m of codigo.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) anotar(m[1], arquivo);
  }

  const intrusos = [...deTerceiro].filter(([pacote, arquivos]) =>
    pacote !== 'pg' && (!Object.hasOwn(dependencias, pacote)
      || [...arquivos].some((arquivo) => arquivo !== (pacote === 'jose'
        ? 'src/integracoes/google-oidc.mjs'
        : 'src/integracoes/ocr.mjs'))))
    .map(([pacote]) => pacote).sort();
  assert.deepEqual(
    intrusos,
    [],
    `pacote de terceiro importado em src/ fora da lista: ${intrusos.map((p) => `${p} em ${[...deTerceiro.get(p)].join(', ')}`).join(' | ')}`,
  );

  // ⛔ A contrapartida — que o `pg` esteja de fato IMPORTADO, e não só
  // declarado — entra na N.2, junto com `core/db.mjs`, que é quem o importa.
  // Afirmá-la aqui seria um portão vermelho por desenho até lá.
});

test('SEGREDOS — o `.env.example` documenta as chaves do Stripe e NÃO traz valor real', () => {
  /**
   * Duas coisas ao mesmo tempo, e as duas importam:
   *
   *   1. as três chaves estão DOCUMENTADAS. Uma variável obrigatória que só
   *      existe dentro de `configHospedado` é descoberta na primeira subida que
   *      falha, em produção;
   *   2. nenhuma delas tem valor. `.env.example` é VERSIONADO, e é o arquivo
   *      mais fácil de preencher por engano com a chave de verdade enquanto se
   *      testa — o `.env` de verdade está no `.gitignore`, este não.
   */
  const exemplo = fs.readFileSync(path.join(RAIZ, '.env.example'), 'utf8');

  for (const chave of ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'STRIPE_PRICE_ID', 'YF_DOMINIO_ASSINANTES']) {
    assert.match(exemplo, new RegExp(`^#?\\s*${chave}=`, 'm'), `${chave} não está documentada no .env.example`);
  }

  /**
   * ⛔ As formas reais das credenciais do Stripe, e nenhuma pode aparecer.
   *
   * `sk_test_` e `sk_live_` NÃO entram nesta lista, e a ausência é deliberada:
   * o texto acima precisa citar a forma da chave para explicar o erro de colar
   * a publicável no lugar. O que denuncia uma chave DE VERDADE é o comprimento
   * do corpo depois do prefixo — as do Stripe têm dezenas de caracteres.
   */
  const suspeitas = [
    /\bsk_(?:test|live)_[A-Za-z0-9]{12,}/,
    /\bwhsec_[A-Za-z0-9]{16,}/,
    /\bpk_(?:test|live)_[A-Za-z0-9]{12,}/,
    /\bprice_[A-Za-z0-9]{12,}/,
    /\brk_(?:test|live)_[A-Za-z0-9]{12,}/,
  ];
  for (const re of suspeitas) {
    // Sem imprimir o que casou: reportar o caminho basta, e ecoar o segredo no
    // relatório de teste seria vazá-lo num lugar novo.
    assert.ok(!re.test(exemplo), `.env.example parece carregar uma credencial real do Stripe (${re.source})`);
  }
});

/** A única biblioteca aprovada é o build Motion 15.0.1 pinado, local e imutável. */
test('VENDOR — somente Motion aprovado, pinado e MIT, sem rede ou código dinâmico', () => {
  const codigo = fs.readdirSync(DIR_VENDOR).filter(n => /\.(m?js|css|html|svg)$/.test(n)).sort();
  assert.deepEqual(codigo, ['motion-15.0.1.js']);
  const bytes = fs.readFileSync(path.join(DIR_VENDOR, 'motion-15.0.1.js'));
  assert.equal(bytes.length, 205036);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), 'bbf8d020067141d25a1879cf5e8e666ed245ffc97a79887a3fefe536b9d362aa');
  const fonte = bytes.toString('utf8');
  for (const re of [/\bfetch\b/, /\bXMLHttpRequest\b/, /\bWebSocket\b/, /\bEventSource\b/, /\bsendBeacon\b/, /\beval\b/, /\bFunction\b/]) assert.ok(!re.test(fonte), 'vendor contém primitiva proibida: ' + re);
  const mit = fs.readFileSync(path.join(DIR_VENDOR, 'motion-LICENSE.md'), 'utf8');
  assert.match(mit, /The MIT License/);assert.match(mit, /Permission is hereby granted/);assert.match(mit, /THE SOFTWARE IS PROVIDED "AS IS"/);
  const licencas = fs.readFileSync(path.join(DIR_VENDOR, 'LICENCAS.md'), 'utf8');
  assert.match(licencas, /Motion/);assert.match(licencas, /15\.0\.1/);assert.match(licencas, /MIT/);assert.match(licencas, /Plus Jakarta Sans/);
});

/** Scripts self-only; só o adaptador conhece o global da biblioteca. */
test('VENDOR — app carrega Motion e adaptador locais; painel continua só com módulo próprio', async () => {
  const dir = path.join(RAIZ, 'src', 'web');
  const esperados = {
    'index.html': ['<script defer src="/vendor/motion-15.0.1.js">', '<script type="module" src="/app.js">', '<script type="module" src="/motion-interface.js">'],
    'admin.html': ['<script type="module" src="/admin.js">'],
  };
  for (const [pagina, scripts] of Object.entries(esperados)) {
    const html = fs.readFileSync(path.join(dir, pagina), 'utf8');
    assert.deepEqual((html.match(/<script\b[^>]*>/g) ?? []).sort(), [...scripts].sort());
    for (const attr of html.match(/(?:src|href)="([^"]+)"/g) ?? []) assert.match(attr, /="(?:\/(?!\/)|#)/, 'carregamento externo em ' + pagina);
    assert.ok(!/<script(?![^>]*\bsrc=)/.test(html));
  }
  const rotas = fs.readFileSync(path.join(RAIZ, 'src', 'http', 'rotas.mjs'), 'utf8');
  assert.ok(rotas.includes("'/vendor/motion-15.0.1.js'"));
  assert.ok(rotas.includes("'vendor/motion-15.0.1.js'"), 'vendor precisa ter arquivo explícito, sem resolução livre de diretório');
  for (const nome of ['motion-interface.js', 'motion-periodo.js']) assert.ok(rotas.includes("'" + nome + "'"), nome + ' ausente do mapa explícito');
  assert.ok(!rotas.includes("'anim.js'"));assert.ok(!fs.existsSync(path.join(dir, 'anim.js')));
  for (const nome of fs.readdirSync(dir).filter(n => n.endsWith('.js'))) {
    const fonte = fs.readFileSync(path.join(dir, nome), 'utf8');
    assert.ok(!fonte.includes("'./anim.js'"));
    assert.ok(!/\b(?:globalThis|window|self)\s*(?:\.\s*(?:gsap|anime)|\[\s*['"](?:gsap|anime)['"])/.test(fonte), nome);
    if (nome !== 'motion-interface.js') assert.ok(!/\b(?:globalThis|window|self)\s*(?:\.\s*Motion|\[\s*['"]Motion['"])|(?<![\w.])Motion\s*(?:\?\.|\.)/.test(fonte), nome + ' acessa Motion fora do adaptador');
  }
  const periodo = await import('../src/web/motion-periodo.js');
  assert.equal(typeof periodo.iniciarPeriodo, 'function');assert.equal(periodo.iniciarPeriodo.length, 3);
  assert.match(CSP, /script-src 'self'/);assert.ok(!/unsafe-eval|unsafe-inline/.test(CSP));
});

test('CASCA — o tema antigo saiu', () => {
  const rotas = fs.readFileSync(path.join(RAIZ, 'src/http/rotas.mjs'), 'utf8');
  const dir = path.join(RAIZ, 'src/web');
  const modulos = fs.readdirSync(dir).filter((n) => n.endsWith('.js')).map((n) => fs.readFileSync(path.join(dir,n),'utf8')).join('\n');
  for (const nome of ['hud.js','substrato.js','som.js']) {
    assert.ok(!fs.existsSync(path.join(dir,nome)), nome);
    assert.ok(!rotas.includes(`'${nome}'`), nome);
    assert.ok(!modulos.includes(`from './${nome}'`), nome);
  }
  assert.ok(!/<canvas/.test(fs.readFileSync(path.join(dir,'index.html'),'utf8')));
  assert.ok(!fs.readdirSync(DIR_VENDOR).some((n) => n.startsWith('three')));
});

/**
 * As fontes da identidade são OFL e estão HOSPEDADAS AQUI.
 *
 * ⚠️ Este portão existe porque a alternativa é invisível: um `<link>` para o
 * Google Fonts funcionaria perfeitamente na máquina de quem tem internet, e o
 * app só quebraria — em silêncio, caindo para a pilha do sistema — na máquina
 * de quem não tem. Que é exatamente o usuário que a restrição 2.1 protege.
 */
test('FONTES — a voz da identidade é servida por este processo', () => {
  const dir = path.join(RAIZ, 'src', 'web', 'fontes');
  const arquivos = fs.readdirSync(dir).filter((n) => n.endsWith('.woff2'));
  // Duas famílias variáveis da identidade e um subset do botão Google.
  assert.equal(arquivos.length, 5, 'subsets das famílias aprovadas');
  assert.ok(arquivos.includes('google-sans-medium-latin.woff2'));

  // Cada família e seus dois subsets. O `latin-ext` não é opcional: sem ele
  // os glifos de português caem para a pilha do sistema NO MEIO de uma palavra
  // acentuada, o que é pior que não ter a fonte.
  for (const familia of ['plus-jakarta-sans', 'bricolage-grotesque']) {
    for (const subset of ['latin', 'latin-ext']) {
      assert.ok(arquivos.some((a) => a.startsWith(familia) && a.includes(subset)),
        `falta ${familia} / ${subset}`);
    }
  }

  assert.ok(!arquivos.some((n) => /^(chakra-petch|space-grotesk|jetbrains-mono|fraunces|source-sans-3|inter-)/.test(n)));
  // E nenhuma pilha de fonte, folha ou página ainda pede as famílias antigas.
  const web = path.join(RAIZ, 'src', 'web');
  for (const nome of fs.readdirSync(web).filter((n) => /\.(css|html|js)$/.test(n))) {
    const fonte = fs.readFileSync(path.join(web, nome), 'utf8');
    assert.ok(!/Chakra Petch|Space Grotesk|JetBrains Mono|Fraunces|Source Sans 3/i.test(fonte), `${nome} ainda cita uma família de uma identidade antiga`);
  }
  const css = fs.readFileSync(path.join(RAIZ, 'src', 'web', 'fontes.css'), 'utf8');
  assert.ok(!/https?:/.test(css), 'fontes.css aponta para fora');
  for (const url of css.match(/url\('([^']+)'\)/g) ?? []) {
    assert.match(url, /^url\('\/fontes\//, `fonte servida de caminho inesperado: ${url}`);
  }

  const licencas = fs.readFileSync(path.join(DIR_VENDOR, 'LICENCAS.md'), 'utf8');
  assert.match(licencas, /Plus Jakarta Sans/);
  assert.match(licencas, /Bricolage Grotesque/);
  const ofl = fs.readFileSync(path.join(dir, 'bricolage-grotesque-OFL.txt'), 'utf8');
  assert.match(ofl, /SIL OPEN FONT LICENSE/i);
  for (const nome of arquivos) assert.equal(fs.readFileSync(path.join(dir, nome)).subarray(0, 4).toString(), 'wOF2', nome);
  assert.match(licencas, /Open Font License/, 'a OFL da fonte precisa continuar declarada');
});

/**
 * A marca tem DOIS desenhos, e eles não podem divergir.
 *
 * `marcaY()` vive no JavaScript (para herdar `currentColor` e o tema) e o
 * `favicon.svg` é um arquivo, porque o navegador pede um arquivo. O cabeçalho
 * do favicon já dizia *"se um dos dois mudar, o outro tem de mudar junto"* —
 * e isso era exatamente uma barreira afirmada em comentário, que este projeto
 * já aprendeu a não confiar. Agora é portão.
 *
 * ⚠️ Ele compara a GEOMETRIA, não o arquivo: as espessuras são deliberadamente
 * diferentes (2,7 no favicon contra 1,62 na marca), porque ícone de aba é
 * desenho próprio para 16 px e não logotipo reduzido. O que tem de bater são
 * os PONTOS — mexer num braço e esquecer o outro desenho é o defeito real.
 */
test('MARCA — favicon e marcaY desenham o mesmo y', () => {
  const favicon = fs.readFileSync(path.join(RAIZ, 'src/web/favicon.svg'), 'utf8');
  const comp = fs.readFileSync(path.join(RAIZ, 'src/web/componentes.js'), 'utf8');
  const marca = comp.slice(comp.indexOf('export function marcaY'), comp.indexOf('export function icone'));
  const pathsF = [...favicon.matchAll(/<path[^>]*d="([^"]+)"/g)].map((m) => m[1]);
  const pathsM = [...marca.matchAll(/d: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(pathsF.length > 0);
  assert.deepEqual(pathsM, pathsF);
});

test('MARCA — o favicon é SVG válido', () => {
  const favicon = fs.readFileSync(path.join(RAIZ, 'src', 'web', 'favicon.svg'), 'utf8');

  for (const comentario of favicon.match(/<!--[\s\S]*?-->/g) ?? []) {
    const miolo = comentario.slice(4, -3);
    assert.ok(!miolo.includes('--'),
      'comentário XML com hífen duplo — o arquivo deixa de ser SVG e o ícone some sem erro');
    assert.ok(!miolo.endsWith('-'), 'comentário XML não pode terminar em hífen');
  }

  // Estrutura mínima: um comentário aberto sem fechar também derruba o arquivo.
  assert.equal((favicon.match(/<!--/g) ?? []).length, (favicon.match(/-->/g) ?? []).length,
    'comentário aberto e não fechado');
  assert.match(favicon, /^<svg\b/, 'o arquivo tem de começar pelo elemento raiz');
  assert.match(favicon, /<\/svg>\s*$/);
  assert.equal((favicon.match(/<(svg|g|defs|linearGradient)\b/g) ?? []).length,
    (favicon.match(/<\/(svg|g|defs|linearGradient)>/g) ?? []).length,
    'elemento aberto e não fechado');
});

test('MARCA — y branco no quadrado azul meia-noite, sem gradiente', () => {
  for (const arquivo of ['favicon.svg', 'componentes.js']) {
    const s = fs.readFileSync(path.join(RAIZ, 'src/web', arquivo), 'utf8');
    assert.match(s, /#0c2279/); assert.match(s, /#ffffff/);
    assert.ok(!/#3677f0|#1f54df|--logo-/.test(s));
    const marca = arquivo === 'componentes.js' ? s.slice(s.indexOf('export function marcaY'), s.indexOf('export function icone')) : s;
    assert.ok(!/linearGradient/.test(marca));
  }
  const css = fs.readFileSync(path.join(RAIZ, 'src/web/estilo.css'), 'utf8');
  assert.ok(!/#3677f0|#1f54df|--logo-/.test(css));
});

/**
 * A identidade tem uma cor só. O seletor de "cor da marca" (seis cores) saiu
 * de Ajustes, e as regras `.cores` e `.cor` que o desenhavam saem junto.
 */
test('MARCA — sem escolha de cor da marca', () => {
  const web = path.join(RAIZ, 'src', 'web');
  for (const nome of fs.readdirSync(web).filter((n) => n.endsWith('.css'))) {
    const css = fs.readFileSync(path.join(web, nome), 'utf8');
    assert.ok(!/(^|[\s,}])\.cores?(?![\w-])/m.test(css), `${nome} ainda desenha o seletor de cor da marca`);
  }
  for (const nome of fs.readdirSync(web).filter((n) => n.endsWith('.js'))) {
    const js = fs.readFileSync(path.join(web, nome), 'utf8');
    assert.ok(!/class: '(cores|cor)[ ']/.test(js), `${nome} ainda monta o seletor de cor da marca`);
  }
});

test('DoD — nenhum segredo versionado, e o .env está ignorado', () => {
  const ignore = fs.readFileSync(path.join(RAIZ, '.gitignore'), 'utf8');
  const linhas = ignore.split(/\r?\n/).map((l) => l.trim());
  // `importar/*` com `!importar/.gitkeep` é a forma correta: ignora o
  // conteúdo e mantém a pasta versionada.
  for (const alvo of [/^\.env$/, /^dados\/?$/, /^importar\/\*?$/, /^\*\.db$/]) {
    assert.ok(linhas.some((l) => alvo.test(l)), `o .gitignore precisa cobrir ${alvo}`);
  }

  // ⚠️ Este caso afirmava que `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET` e
  // `PLUGGY_ITEM_ID` existiam com valor vazio — elas eram as ÚNICAS chaves não
  // comentadas do `.env.example`, e saíram com a Pluggy na Fase L (ADR-0054).
  // Reescrever a asserção para outra chave qualquer seria trocar de refém: o
  // que ela queria garantir nunca foi "esta chave existe", e sim "nenhum valor
  // deste arquivo é um segredo de verdade".
  //
  // ⛔ E NÃO reafirme aqui que os valores do `.env.example` não são segredos
  // de verdade: isso já tem portão DONO, o caso `.env.example não carrega
  // credencial` mais abaixo neste mesmo arquivo, com regexes por forma e a
  // decisão deliberada de não ecoar o que casou. Uma segunda afirmação da
  // mesma propriedade não envelhece calada — ela nasce errada (armadilha 33),
  // e a primeira versão desta correção cometeu exatamente isso: a asserção
  // duplicada era ANCORADA (`^…$`) e portanto mais fraca que a dona, e as duas
  // reprovaram juntas na sabotagem, que foi como a duplicação apareceu.
  //
  // O que sobra aqui, e não tem dono em lugar nenhum, é a varredura de
  // credencial embutida em `src/` — o portão de cima só lê o `.env.example`.
  //
  // A forma varrida é a do Stripe, porque é a única credencial que o app ainda
  // usa: a do Telegram e a da IA chegam por ambiente e não têm prefixo próprio.
  // varrida é a do Stripe, porque é a única credencial que o app ainda usa —
  // a do Telegram e a da IA chegam por ambiente e não têm prefixo próprio.
  for (const arquivo of arquivosDoApp()) {
    const conteudo = fs.readFileSync(arquivo, 'utf8');
    assert.ok(
      !/(sk_live_|sk_test_|whsec_)[A-Za-z0-9]{12,}/.test(conteudo),
      `${relativo(arquivo)} parece ter credencial embutida`,
    );
  }
});

// ===========================================================================
// A CSP não afrouxou
// ===========================================================================

test('DoD — a CSP continua sem unsafe-inline e sem origem externa', async () => {
  const { CSP } = await import('../src/http/seguranca.mjs');
  assert.ok(!/unsafe-inline|unsafe-eval/.test(CSP), 'nada inline: o CSS e o JS são arquivos próprios');
  assert.match(CSP, /default-src 'self'/);
  assert.match(CSP, /font-src 'self'/, 'fonte de CDN é impossível por construção (ADR-0011)');
  assert.match(CSP, /frame-ancestors 'none'/);
  assert.match(CSP, /frame-src 'none'/);
  assert.equal(cabecalhosBase()['Permissions-Policy'], 'camera=(), microphone=(), geolocation=()');
  assert.ok(!/https?:/.test(CSP), 'nenhuma origem externa liberada');

  // E o HTML não tem script nem style inline.
  const html = fs.readFileSync(path.join(RAIZ, 'src', 'web', 'index.html'), 'utf8');
  assert.ok(!/<script(?![^>]*\bsrc=)/.test(html), 'nenhum <script> inline');
  assert.ok(!/<style/.test(html), 'nenhum <style> inline');
  assert.ok(!/\son\w+=/.test(html), 'nenhum manipulador inline (onclick=…)');
});

test('DoD — todo arquivo servido está no mapa explícito de estáticos', () => {
  const rotas = fs.readFileSync(path.join(RAIZ, 'src', 'http', 'rotas.mjs'), 'utf8');
  const dirWeb = path.join(RAIZ, 'src', 'web');

  const servivel = (n) => /\.(html|js|css|svg)$/.test(n);
  for (const entrada of fs.readdirSync(dirWeb, { withFileTypes: true })) {
    if (entrada.isDirectory()) continue;
    if (!servivel(entrada.name)) continue;
    assert.ok(rotas.includes(`'${entrada.name}'`), `${entrada.name} existe em src/web mas não está no mapa`);
  }
  for (const arquivo of fs.readdirSync(DIR_VENDOR).filter(servivel)) {
    assert.ok(rotas.includes(`'vendor/${arquivo}'`), `vendor/${arquivo} existe mas não está no mapa explícito`);
  }

  // E o inverso: o mapa não pode apontar para arquivo inexistente. Foi
  // exatamente esse caso (`graficos.js`) que derrubava o processo — ver
  // ADR-0018.
  for (const nome of rotas.match(/arquivo: `?'?([\w./-]+\.\w+)'?`?/g) ?? []) {
    const alvo = nome.replace(/arquivo: |['`]/g, '');
    if (alvo.includes('${')) continue; // entrada montada em laço, conferida acima
    assert.ok(fs.existsSync(path.join(dirWeb, alvo)), `o mapa aponta para ${alvo}, que não existe`);
  }
});

// ===========================================================================
// Documentação bate com o código
// ===========================================================================

// ===========================================================================
// O frontend é analisado COMO MÓDULO
// ===========================================================================

test('DoD — todo arquivo de src/web analisa como ES module', () => {
  // ⚠️ Este portão existe por um erro real, e o detalhe importa:
  //
  //   `node --check arquivo.js` analisa o arquivo como script CommonJS,
  //   onde declarar duas funções com o MESMO NOME é legal. Em módulo, é
  //   SyntaxError. O resultado é que `--check` passava num telas.js que o
  //   navegador recusava a carregar inteiro — a tela ficava presa em
  //   "Lendo o estado do servidor…", sem erro no terminal e sem pista.
  //
  // `--input-type=module` pela ENTRADA PADRÃO é o que força a análise certa.
  const dirWeb = path.join(RAIZ, 'src', 'web');
  const modulos = fs.readdirSync(dirWeb).filter((n) => n.endsWith('.js'));
  assert.ok(modulos.length >= 5, 'a lista de módulos do frontend não pode vir vazia');

  for (const nome of modulos) {
    const conteudo = fs.readFileSync(path.join(dirWeb, nome));
    const r = spawnSync(process.execPath, ['--input-type=module', '--check'], {
      input: conteudo, encoding: 'utf8',
    });
    assert.equal(r.status, 0, `src/web/${nome} não analisa como módulo:\n${r.stderr}`);
  }
});

/**
 * ⛔ São TRÊS conjuntos de migrations, e não um.
 *
 * Este portão lia `src/migrations/` — as 14 migrations do SQLite, que nenhum
 * código usa desde a Fase O. Enquanto `docs/schema.md` também descrevia o
 * SQLite, os dois lados combinavam entre si e ninguém percebia que o portão
 * media um diretório MORTO. É a mesma classe do achado B-9: um portão que
 * afirma verificar algo, verifica outra coisa, e fica verde.
 *
 * `bootstrap`, `registro` e `tenant` têm numeração INDEPENDENTE, cada uma
 * começando em 001 — os três têm um `001-inicial.sql`. Por isso a conferência
 * é por SEÇÃO do documento, e a comparação é por NOME DE ARQUIVO inteiro: um
 * número de três dígitos casaria com o conjunto errado, e um rename passaria.
 */
test('DoD — cada migration no disco está documentada em docs/schema.md', () => {
  const schema = fs.readFileSync(path.join(RAIZ, 'docs', 'schema.md'), 'utf8');
  const base = path.join(RAIZ, 'src', 'migrations-pg');

  const conjuntos = fs.readdirSync(base, { withFileTypes: true })
    .filter((d) => d.isDirectory()).map((d) => d.name).sort();

  // Conjunto novo (ou sumido) é mudança de arquitetura: o documento e este
  // portão têm de acompanhar, e falhar aqui é mais barato que descobrir depois.
  assert.deepEqual(
    conjuntos, ['bootstrap', 'registro', 'tenant'],
    'o conjunto de migrations mudou — docs/schema.md e este portão precisam acompanhar',
  );

  for (const conjunto of conjuntos) {
    const migrations = fs.readdirSync(path.join(base, conjunto))
      .filter((n) => n.endsWith('.sql')).sort();
    assert.ok(migrations.length > 0, `o conjunto "${conjunto}" está vazio`);

    // A seção vai do título do conjunto até o próximo título de nível 2.
    const titulo = `## Migrations — \`${conjunto}\``;
    const inicio = schema.indexOf(titulo);
    assert.notEqual(inicio, -1, `docs/schema.md não tem a seção "${titulo}"`);
    const resto = schema.slice(inicio + titulo.length);
    const fim = resto.indexOf('\n## ');
    const secao = fim === -1 ? resto : resto.slice(0, fim);

    for (const m of migrations) {
      assert.ok(
        secao.includes(`| \`${m}\` |`),
        `a migration ${conjunto}/${m} não aparece na tabela de docs/schema.md`,
      );
    }

    const versaoDocumentada = /Vers[ãa]o atual: \*\*v(\d+)\*\*/.exec(secao)?.[1];
    assert.equal(
      Number(versaoDocumentada),
      migrations.length,
      `docs/schema.md diz v${versaoDocumentada} para "${conjunto}", `
        + `mas há ${migrations.length} migrations no disco`,
    );
  }
});

test('DoD — os ADRs são numerados sem lacuna e sem repetição', () => {
  const decisoes = fs.readFileSync(path.join(RAIZ, 'docs', 'decisoes.md'), 'utf8');
  const numeros = [...decisoes.matchAll(/^## ADR-(\d{4}) —/gm)].map((m) => Number(m[1]));

  assert.ok(numeros.length >= 26, `esperava pelo menos 26 ADRs, achei ${numeros.length}`);
  assert.deepEqual(numeros, [...numeros].sort((a, b) => a - b), 'os ADRs estão fora de ordem');
  assert.equal(new Set(numeros).size, numeros.length, 'há número de ADR repetido');
  for (let i = 0; i < numeros.length; i++) {
    assert.equal(numeros[i], i + 1, `lacuna na numeração: esperava ADR-${String(i + 1).padStart(4, '0')}`);
  }
});

/**
 * ⛔ A TABELA DE SUÍTES DO README, DERIVADA (Fase G, §5.4 — ADR-0049 §3).
 *
 * ## Por que ela não podia continuar escrita à mão
 *
 * A tabela foi medida em 12/08/2026 e ficou parada. Em 17/08/2026 ela tinha 18
 * linhas para 44 arquivos, listava `pluggy.test.mjs` — que não existe mais — e
 * não trazia nenhuma das suítes de SaaS. É a armadilha 24 sobre documentação:
 * duas listas para o mesmo conjunto, e a que não tem dono envelhece calada.
 *
 * A `PROMPT-SAAS-FASE-G.md §5.4` avisa que a correção óbvia é a errada:
 * *"reescrever a tabela à mão cria a próxima tabela que envelhece calada"*. As
 * duas saídas oferecidas eram derivar ou parar de enumerar. Derivar ganhou
 * porque a coluna "Cobre" tem valor real para quem chega no repositório — o
 * nome do arquivo sozinho não diz que `isolamento.test.mjs` é O portão.
 *
 * ## A regra
 *
 * BIJEÇÃO, nos dois sentidos, e não "toda suíte aparece". Só um sentido deixaria
 * passar a linha de uma suíte apagada, que é exatamente o defeito que o
 * `pluggy.test.mjs` da tabela antiga era.
 *
 * ## ⚠️ O que este caso NÃO pega (armadilha 25)
 *
 *   - **se a descrição está certa.** Ele confere que a linha EXISTE, não que
 *     ela diz a verdade. Uma descrição que mente passa daqui, e nada a mede;
 *   - **o número de testes** na frase acima da tabela. Ele muda a cada suíte
 *     nova, e travá-lo faria toda tarefa reprovar aqui por último em vez de
 *     falhar onde importa. A frase carrega a DATA da medição por isso;
 *   - **`tests/ajuda.mjs`**, que não é suíte e não roda sozinho.
 */
/**
 * ⛔ TODO SUPOSIÇÃO NÃO CONFIRMADA EM `src/` TEM DE ESTAR NA TABELA DO README.
 *
 * Medido na Fase L: `grep -rn "TODO(validar)" src/` devolvia 3 marcadores e a
 * tabela listava 3 pendências, e os dois números batiam **por coincidência** —
 * `dedupe.mjs` tinha marcador e nenhuma linha, e a pendência do layout do CSV
 * tinha linha e nenhum marcador. Um complemento correto escondendo uma
 * atribuição errada é a armadilha 47, aqui em duas listas de prosa.
 *
 * ⚠️ O portão é de UMA direção só, e isso é desenho. Marcador sem linha é
 * defeito: é suposição que ninguém sabe que existe. Linha sem marcador é
 * legítimo: a pendência 2 (layout do CSV) não tem suposição em código para
 * marcar, porque o app não adivinha o layout — ele pergunta. Exigir bijeção
 * forçaria um marcador decorativo em código que não supõe nada.
 */
test('README — todo `TODO(validar)` de src/ tem linha na tabela de pend\u00eancias', () => {
  const readme = fs.readFileSync(path.join(RAIZ, 'README.md'), 'utf8');

  const comMarcador = new Set();
  const varrer = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'web') varrer(p); continue; }
      if (!e.name.endsWith('.mjs')) continue;
      if (/TODO\(validar\)/.test(fs.readFileSync(p, 'utf8'))) comMarcador.add(e.name);
    }
  };
  varrer(path.join(RAIZ, 'src'));

  assert.ok(comMarcador.size >= 3, `s\u00f3 ${comMarcador.size} arquivos com TODO(validar) — o regex parou de casar`);

  // A tabela nomeia o arquivo na coluna "Onde", entre crases.
  /**
   * ⚠️ Só as LINHAS DA TABELA contam, e a seção termina no próximo título.
   *
   * A primeira versão deste portão fatiava do título até o FIM do arquivo e
   * procurava o nome do arquivo em qualquer lugar do texto. Ele passou VERDE
   * com a linha 4 removida à mão — porque o parágrafo logo abaixo da tabela,
   * escrito para EXPLICAR que a `dedupe.mjs` tinha ficado de fora, menciona o
   * nome dela. Documentar a ausência criou o termo que poluiu a varredura que
   * a prova: armadilha 27, cometida dentro do próprio portão que a corrige.
   */
  const daSecao = readme.slice(readme.indexOf('## Pend\u00eancias de valida\u00e7\u00e3o'));
  const secao = daSecao.slice(0, daSecao.indexOf('\n---'));
  const linhas = secao.split('\n').filter((l) => l.trimStart().startsWith('|'));
  const semLinha = [...comMarcador].filter((nome) => !linhas.some((l) => l.includes(nome))).sort();
  assert.deepEqual(
    semLinha, [],
    'suposi\u00e7\u00e3o marcada com TODO(validar) e ausente da tabela de pend\u00eancias do README',
  );
});
test('README — a tabela de suítes é uma BIJEÇÃO com tests/*.test.mjs', () => {
  const readme = fs.readFileSync(path.join(RAIZ, 'README.md'), 'utf8');

  const naTabela = new Set(
    [...readme.matchAll(/^\|\s*`([a-z0-9-]+\.test\.mjs)`\s*\|/gm)].map((m) => m[1]),
  );
  const noDisco = new Set(
    fs.readdirSync(path.join(RAIZ, 'tests')).filter((n) => n.endsWith('.test.mjs')),
  );

  // O denominador, afirmado: um regex que deixasse de casar devolveria conjunto
  // vazio, e um `deepEqual` de dois vazios passaria (armadilha 1).
  assert.ok(naTabela.size > 20, `a tabela do README rendeu só ${naTabela.size} linhas — o regex parou de casar`);
  assert.ok(noDisco.size > 20, `tests/ rendeu só ${noDisco.size} arquivos`);

  const faltando = [...noDisco].filter((n) => !naTabela.has(n)).sort();
  const sobrando = [...naTabela].filter((n) => !noDisco.has(n)).sort();
  assert.deepEqual(faltando, [], 'suíte sem linha na tabela do README');
  assert.deepEqual(sobrando, [], 'linha na tabela do README para suíte que não existe');
});

test('ENTRADA — a tela de login não fala mais do app local', () => {
  const app = fs.readFileSync(path.join(RAIZ, 'src/web/app.js'), 'utf8');
  assert.ok(!/nesta máquina/.test(app), 'o texto do tempo do app local continua na tela de entrada');
  assert.match(app, /Entre na sua conta/);
  assert.match(app, /Crie a sua conta/);
});
