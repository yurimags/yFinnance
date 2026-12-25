/**
 * Portão do CAMINHO ABSOLUTO EM RESPOSTA DE SUCESSO (Fase G, §5.1 — ADR-0049).
 *
 * ## O que a Fase F fechou, e o que ela declarou não alcançar
 *
 * `tests/vazamento-erro.test.mjs` fechou o corpo de ERRO, e escreve no próprio
 * texto que não alcança resposta de sucesso. O `PROMPT-SAAS-FASE-G.md §4.2`
 * item 1 conhecia UM caso vivo — `GET /api/importar/arquivos` devolvendo
 * `ctx.dirImportar` num 200 — e o item 3 é explícito sobre o resto:
 * *"não houve varredura sistemática. Ausência de achado aqui é ausência de
 * busca."*
 *
 * ## A busca, e o que ela achou
 *
 * `node infra/medir-caminhos-resposta.mjs`, em 17/08/2026, sobe um servidor de
 * verdade e faz `GET` nas 34 rotas sem parâmetro:
 *
 *     rotas declaradas em api.mjs: 91
 *       GET sem parâmetro (VARRIDAS): 34
 *     rotas que devolvem o CAMINHO ABSOLUTO do volume: 3
 *       - /api/estado
 *       - /api/importar/arquivos
 *       - /api/assistente
 *
 * **TRÊS, não uma.** As duas que ninguém tinha visto:
 *
 *   · `GET /api/estado` vaza DUAS vezes — `banco.caminho` e
 *     `backups.diretorio`. É a rota de diagnóstico, aberta a qualquer titular
 *     autenticado, e é a que entrega a estrutura inteira do volume de uma vez;
 *   · `GET /api/assistente` vaza `dirAnexos`, e este é o caso que nenhum `grep`
 *     no manipulador acharia: o valor não é montado ali, é ECOADO por
 *     `assistente.estado`, que recebe `{ dirAnexos }` e o devolve no objeto.
 *
 * É a armadilha 31 outra vez, num terreno diferente: contar a FORMA (o que sai
 * na resposta) achou o triplo do que contar o MECANISMO (quem escreve o campo)
 * teria achado.
 *
 * ## A correção MOVE a informação; não a apaga
 *
 * Em modo LOCAL o caminho é informação legítima: o dono tem o disco na mão, a
 * tela de importação manda ele pôr arquivos naquela pasta, e a tela de
 * diagnóstico existe para dizer onde o banco está. Em modo HOSPEDADO nada disso
 * é verdade — quem lê não tem o disco, e o caminho só serve a quem quer mapear o
 * volume. `caminhoVisivel` é o discriminante, e é o mesmo tipo de decisão do
 * ADR-0048 §1: quem LÊ, não quem escreveu.
 *
 * Por isso este arquivo afirma os DOIS lados. Um portão que só exigisse ausência
 * em hospedado ficaria verde se alguém apagasse os campos de todo mundo — e aí a
 * tela local perderia a informação sem ninguém perceber, que é exatamente o
 * modo de falha que o último item da §8.3 do prompt descreve para o log.
 *
 * ## §5.2 da Fase H — as 7 paramétricas passaram a ser varridas
 *
 * `fabricarFixturasParametricas`, em `infra/medir-caminhos-resposta.mjs`, cria
 * pela API pública (POST de verdade) um id válido por rota `GET .../:id` — uma
 * conta cartão, uma conta corrente, um lançamento, uma fatura vinculada, um
 * parcelamento, uma reconciliação e uma assinatura — e visita as 7. Nenhuma
 * vaza, nos dois modos. A cobertura desta varredura passa de 34 para 41 das
 * 91 rotas.
 *
 * ⚠️ Isto é a armadilha 19 aceita conscientemente: um id fabricado mede a
 * fixture, não necessariamente o app. O antídoto é o teste abaixo afirmar o
 * DENOMINADOR (quantas paramétricas foram cobertas), não só a ausência de
 * vazamento — se uma rota nova entrar sem fixture, `semFixture` cresce e
 * aparece nomeada, em vez de desaparecer em silêncio.
 *
 * ## §5.1 da Fase I — 21 das 40 rotas `POST`/`PUT` passaram a ser varridas
 *
 * O `PROMPT-SAAS-FASE-I.md §5.1` chegou com uma contagem não medida: "as 47
 * não destrutivas... 3 são destrutivas". Medido antes de tocar em qualquer
 * coisa — `grep -oE "^rota\('[A-Z]+'" src/http/api.mjs | sort | uniq -c` —,
 * o real é **10 `DELETE`, 40 `POST`/`PUT`** (50 no total, o mesmo `naoGet`
 * que este arquivo já afirmava). "47" e "3" nunca foram verdade; ver
 * ADR-0051 §1 e a armadilha 43.
 *
 * `varrerMutacoes`, em `infra/medir-caminhos-resposta.mjs`, cobre 21 das 40
 * `POST`/`PUT` com corpo sintético — as que não chamam serviço externo
 * (`stripe/webhook`, `cobranca/portal`), não invalidam a própria sessão da
 * varredura (`auth/*`), não exigem bytes de arquivo real (`importar/inspecionar`,
 * `/previa`, `/confirmar`) e não são mantença interna sem estado para
 * exercitar (`assinaturas/provisionar`). As 10 `DELETE` ficam fora por
 * decisão explícita de escopo (§5.1: "sem apagar"), não por serem as únicas
 * destrutivas — a lista completa de exclusões, com o motivo de cada uma,
 * está no comentário de `varrerMutacoes`.
 *
 * Nenhuma vaza, nos dois modos.
 *
 * ## ⚠️ O que este arquivo NÃO pega (armadilha 25)
 *
 *   - **19 das 40 rotas de mutação `POST`/`PUT`**, e as **10 `DELETE`** —
 *     nomeadas no comentário de `varrerMutacoes`, não escondidas;
 *   - **vazamento sob CONDIÇÃO** — disco cheio, arquivo ausente, assinante em
 *     outro estado. O que roda é o caminho feliz;
 *   - **caminho absoluto que não seja o do volume** — `process.execPath`, o
 *     diretório do código, `os.tmpdir()` fora da raiz. A raiz do volume é o que
 *     o ADR-0041 isola;
 *   - **corpo de ERRO.** Esse é de `tests/vazamento-erro.test.mjs`, que tem
 *     dono. Aqui só a resposta 2xx — afirmar a mesma propriedade duas vezes é a
 *     armadilha 33.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { varrer, contemCaminho, rotasVarridas, coberturaMutacoes } from '../infra/medir-caminhos-resposta.mjs';
import { DIR_IMPORTAR_PADRAO, DIR_ANEXOS_PADRAO } from '../src/app.mjs';
import { montarHospedado, pedir } from '../infra/fixture-hospedado.mjs';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('TENANT: assistente não ecoa marcador inserido no contexto efetivamente resolvido', async () => {
  const app = await montarHospedado({ prefixo: 'financas-caminho-tenant-' });
  try {
    const marcador = path.join(app.dirTemp, 'tenant-segredo-caminho-205');
    app.doTenant.dirAnexos = marcador;
    app.doTenant.dirImportar = path.join(marcador, 'importar');
    const resolvido = await app.resolvedor.resolver(app.host);
    assert.equal(resolvido.preparado.dirAnexos, marcador, 'a sonda não marcou o contexto do tenant');
    assert.notEqual(app.base.dirAnexos, marcador, 'marcador foi colocado na plataforma');
    const r = await pedir({ porta: app.porta, caminho: '/api/assistente', host: app.host, access: app.access });
    assert.equal(r.status, 200, r.corpo);
    assert.equal(JSON.parse(r.corpo).dirAnexos, null);
    for (const caminho of [marcador, app.doTenant.dirImportar, RAIZ]) {
      assert.equal(contemCaminho(r.corpo, caminho), false, `resposta expõe ${caminho}`);
    }
    // Denominador: o detector precisa acusar o mesmo valor se ele for ecoado.
    assert.equal(contemCaminho(JSON.stringify({ dirAnexos: marcador }), marcador), true);
  } finally {
    await app.derrubar();
  }
});

// ---------------------------------------------------------------------------
// 1. A varredura
//
// ⚠️ Rodava nos DOIS modos até a Fase O. O modo local morreu (ADR-0060 §1), e
// com ele o discriminante `caminhoVisivel`: agora NENHUMA resposta carrega
// caminho de disco, em rota nenhuma, e os três campos que revelavam ao dono
// local (`/api/estado` ×2, `/api/importar/arquivos`, `/api/assistente`) saem
// `null` cravado. O caso 2 abaixo é o recíproco estático disso.
// ---------------------------------------------------------------------------

test('VARREDURA: NENHUMA resposta 2xx carrega a raiz do volume', async () => {
  const caminhosEfetivos = [RAIZ, DIR_IMPORTAR_PADRAO, DIR_ANEXOS_PADRAO];
  const vazamentosDoTenant = [];
  const r = await varrer({ sonda: ({ rotulo, status, corpo }) => {
    if (status >= 200 && status < 300 && caminhosEfetivos.some((c) => contemCaminho(corpo, c))) {
      vazamentosDoTenant.push(rotulo);
    }
  } });
  assert.deepEqual(vazamentosDoTenant, [], 'resposta expõe diretório efetivo do tenant ou raiz do código');
  assert.deepEqual(r.vazam, [], `rotas vazando no modo hospedado: ${r.vazam.join(', ')}`);

  // O denominador, afirmado: uma varredura que visitasse zero rotas passaria
  // neste caso sem medir nada (armadilha 1). 34 é o número de 17/08/2026, e ele
  // é DERIVADO de `ROTAS` — se subir, é rota nova, e ela foi varrida.
  assert.ok(r.visitadas.length >= 34, `varreu só ${r.visitadas.length} rotas`);
  const ok2xx = r.respostas.filter((x) => x.status >= 200 && x.status < 300).length;
  assert.ok(ok2xx >= 30, `só ${ok2xx} respostas 2xx — a fixture não está autenticada`);

  // §5.2 da Fase H: as 7 rotas com `:parâmetro`, com id fabricado pela API.
  assert.deepEqual(r.parametricas.vazam, [], `paramétricas vazando: ${r.parametricas.vazam.join(', ')}`);
  assert.ok(r.parametricas.visitadas.length >= 7, `varreu só ${r.parametricas.visitadas.length} paramétricas`);
  assert.deepEqual(
    r.parametricas.semFixture, [],
    'rota paramétrica sem fixture — fabricarFixturasParametricas precisa cobri-la',
  );

  // §5.1 da Fase J: 34 rotas de mutação distintas em hospedado (as 21 da Fase
  // I mais 13: 4 PUT de registro, POST /api/parcelamentos, 6 DELETE de
  // registro comum, o desfazimento de pagamento de fatura, e DELETE
  // /api/assinante — só alcançável hospedado, ver o teste LOCAL abaixo.
  assert.deepEqual(r.mutacoes.vazam, [], `mutações vazando: ${r.mutacoes.vazam.join(', ')}`);

  // §5.1 da Fase K: a contagem passa a ser DERIVADA e a afirmação passa a ser
  // EXATA. O `>= 34` de antes era um piso, e um piso não acusa inflação: a
  // Fase J descobriu 38 rotas "distintas" que eram 34, e só percebeu porque
  // conferiu à mão (armadilha 46). Um piso também nunca teria acusado o que a
  // Fase K achou — 5 rótulos com sufixo decorativo `(mutação)`, que não casam
  // com rota nenhuma de ROTAS e faziam o total 34 estar certo por
  // COINCIDÊNCIA (ADR-0053 §2, armadilha 48). `fantasmas` é o portão disso.
  const cob = coberturaMutacoes(r.mutacoes.visitadas);
  assert.deepEqual(
    cob.fantasmas, [],
    `rótulo que não casa com rota real de ROTAS — inflaria a contagem: ${cob.fantasmas.join(', ')}`,
  );
  /**
   * ⛔ OS NÚMEROS CAÍRAM, e a queda é DECISÃO, não regressão (Fase Q).
   *
   * O ADR-0062 desligou `POST /api/backup`, `GET /api/importar/arquivos`,
   * `POST /api/importar/inspecionar` e `POST /api/importar/previa`: elas liam
   * arquivo de um disco do servidor, e não há disco entre requisições numa
   * função do Vercel. As quatro continuam declaradas e continuam devolvendo
   * corpo (`501`), e o medidor continua ESCANEANDO esse corpo — o que ele não
   * faz mais é seguir o ciclo que dependia do retorno delas.
   *
   * O efeito na cobertura, medido em 22/08/2026:
   *
   *     41 → 38 rotas não-GET     (perdeu `previa`, `confirmar` e o
   *     31 → 29 POST/PUT           `DELETE /api/importar/lotes/:id`, que só é
   *     10 →  9 DELETE             alcançável depois de um lote existir)
   *
   * ## ✅ E A FASE R DEVOLVEU, COM JUROS
   *
   * O passo R.3 religou a importação por `POST /api/importar/upload` + `bytea`,
   * e a varredura voltou a percorrer o ciclo inteiro — upload, inspecionar,
   * prévia, confirmar e desfazer. Medido em 22/08/2026, depois da religação:
   *
   *     38 → 42 rotas não-GET     (as 3 que voltaram, MAIS a rota de upload,
   *     29 → 32 POST/PUT           que não existia quando o ADR-0062 foi
   *      9 → 10 DELETE             escrito)
   *
   * ⚠️ **42 e não 41.** O prognóstico da Fase Q previa 41, contando as três
   * rotas religadas — e não contava a QUARTA, porque a rota de upload ainda não
   * existia para ser contada. O denominador (`cob.total`) subiu de 50 para 51
   * pela mesma razão, e é essa igualdade dupla que prova que o número novo é
   * cobertura de verdade, e não um alvo movido para caber no resultado.
   *
   * ⛔ `exclusaoCobertas` é agora **10 de 10**: toda rota DELETE deste app é
   * varrida.
   */
  /**
   * ## ⛔ A FASE S SOMOU UMA, e ela nasce FORA da varredura
   *
   * `POST /api/telegram/webhook` (S.3) entrou no inventário: 51 → **52**. Ele
   * não é coberto, e a razão é a mesma das outras nove — não há como um agente
   * de varredura alcançá-lo sem violar uma regra. Aqui a regra é a credencial:
   * a rota exige o `secret_token` do Telegram no header, e a varredura não o
   * tem; sem ele a resposta é 401, que não é 2xx e portanto não carrega corpo
   * nenhum para inspecionar.
   *
   * ⚠️ O número que NÃO muda é `cob.cobertas`, e é isso que prova que a rota
   * nova entrou como não-coberta em vez de ter deslocado alguma coberta.
   */
  // As três rotas de vínculo têm cobertura em telegram-vinculo.test.mjs.
  // O fluxo público de cadastro acrescentou checkout, concluir e entrar.
  // As seis mutações da Meta têm cobertura em meta-vinculo.test.mjs.
  // Solicitações de direitos têm fluxo próprio com protocolo cifrado e replay
  // em direitos-assinante.test.mjs; não fabricamos um pedido nessa varredura.
  // A varredura inclui as quatro mutações de atendimento.
  // As três mutações de adesão são exercitadas com Stripe simulado pela suíte própria.
  // A troca de plano usa assinante e Portal configurados em troca-plano.test.mjs.
  // A varredura cobre a atualização de idioma do usuário autenticado.
  // A varredura executa as quatro mutações de Open Finance com o provedor fictício.
  // Os fluxos de vínculo, entrada web e resgate desktop usam o provedor OIDC
  // de teste e uma conta vinculada em google-oauth.test.mjs.
  // Criar o cadastro também exige OIDC e uma oferta configurada. O teste
  // google-oauth.test.mjs verifica que o corpo 200 contém apenas a URL Google.
  assert.equal(cob.escritaTotal, 72, 'o inventário POST/PUT mudou');
  assert.equal(cob.total, 86, 'o inventário não-GET mudou; recontar a cobertura antes de mexer no número');
  assert.equal(cob.cobertas, 51, `cobriu ${cob.cobertas} das ${cob.total} rotas não-GET, não 51`);
  assert.equal(cob.escritaCobertas, 41, `cobriu ${cob.escritaCobertas} das ${cob.escritaTotal} POST/PUT, não 41`);
  assert.equal(cob.exclusaoCobertas, 10, `cobriu ${cob.exclusaoCobertas} das ${cob.exclusaoTotal} DELETE, não 10`);
  assert.equal(cob.exclusaoTotal, 14, 'os DELETEs de vínculo são exercitados nas suítes de canais e Google');

  // ⛔ Fase L: a lista do que fica de FORA passa a ser cravada NOMINALMENTE.
  //
  // Até a Fase K o portão afirmava só a contagem, e uma contagem não diz QUAIS:
  // trocar uma rota coberta por outra manteria o número e mudaria o conjunto,
  // e nenhum caso acusaria. Mais importante, a lista de motivos das Fases I/J
  // era HIPÓTESE, não medição (armadilha 45) — e SETE dos seus itens não
  // sobreviveram ao teste: as 3 de `entrada/` e as 4 de `importar/` têm fixture
  // honesta e hoje estão cobertas. As 9 que sobram são as que nenhum agente
  // alcança sem violar uma regra (6 invalidam a sessão da própria varredura, 2
  // exigem a conta Stripe LIVE, 1 exige assinatura vencida pelo cron), e cada
  // uma teve o corpo de sucesso examinado à mão em ADR-0055 §2. Se esta lista
  // encolher, alguém achou caminho novo e o ADR tem de dizer qual; se crescer,
  // uma cobertura foi perdida.
  //
  // ✅ **As três de `importar/` SAÍRAM desta lista na Fase R**, e sobraram
  // exatamente as NOVE inalcançáveis por regra que o ADR-0055 §2 examinou à
  // mão. A lista voltou a ser o que ela dizia ser: o que nenhum agente alcança
  // sem violar uma regra — e não mais "isso, mais o que está desligado".
  assert.deepEqual(cob.fora, [
    'DELETE /api/assistente/instagram/vinculo',
    'DELETE /api/assistente/telegram/vinculo',
    'DELETE /api/assistente/whatsapp/vinculo',
    'DELETE /api/auth/google',
    'POST /api/assinaturas/provisionar',
    'POST /api/assistente/instagram/vincular',
    'POST /api/assistente/telegram/vincular',
    'POST /api/assistente/whatsapp/vincular',
    'POST /api/auth/google',
    'POST /api/auth/login',
    'POST /api/auth/logout',
    'POST /api/auth/refresh',
    'POST /api/auth/registrar',
    'POST /api/auth/revogar',
    'POST /api/auth/senha',
    'POST /api/cadastro/checkout',
    'POST /api/cadastro/concluir',
    'POST /api/cadastro/email',
    'POST /api/cadastro/email/confirmar',
    'POST /api/cadastro/entrar',
    'POST /api/cadastro/google/criar',
    'POST /api/cadastro/google/desktop/resgatar',
    'POST /api/cadastro/google/iniciar',
    'POST /api/cobranca/adesao',
    'POST /api/cobranca/adesao/concluir',
    'POST /api/cobranca/adesao/encerrar',
    'POST /api/cobranca/portal',
    'POST /api/cobranca/trocar-plano',
    'POST /api/direitos/solicitacoes',
    'POST /api/instagram/webhook',
    'POST /api/stripe/webhook',
    // ⛔ Fase S: exige o `secret_token` do Telegram, que a varredura não tem.
    // Sem ele a resposta é 401 — não é 2xx, e não há corpo a inspecionar.
    'POST /api/telegram/webhook',
    'POST /api/whatsapp/webhook',
    'PUT /api/assistente/telegram/estado',
    'PUT /api/assistente/telegram/ia',
  ], `o conjunto do que fica FORA da varredura mudou: ${cob.fora.join(", ")}`);
});

// ---------------------------------------------------------------------------
// 2. O recíproco estático: nenhum campo de resposta recebe o caminho CRU
// ---------------------------------------------------------------------------

/**
 * Este caso NÃO reafirma o que a varredura já mede — seria a armadilha 33. Ele
 * afirma o RECÍPROCO, e cobre o ponto cego dela: a varredura só visita 34 das 91
 * rotas, então uma rota de mutação ou paramétrica que devolvesse `ctx.dirAnexos`
 * num 201 passaria por ela inteira. Este `grep` pega a FORMA do defeito em todas
 * as 91, e em troca não vê o eco indireto — que é o que a varredura pega.
 */
test('ESTÁTICO: nenhum campo de objeto em api.mjs recebe `ctx.dir*` ou `ctx.caminhoBanco` cru', () => {
  const texto = fs.readFileSync(path.join(RAIZ, 'src', 'http', 'api.mjs'), 'utf8');
  const crus = texto
    .split('\n')
    .map((linha, i) => ({ n: i + 1, linha }))
    .filter(({ linha }) => !/^\s*(\/\/|\*|\/\*)/.test(linha))
    .filter(({ linha }) => /:\s*ctx\.(dir[A-Za-z]*|caminhoBanco)\b/.test(linha));
  assert.deepEqual(
    crus.map(({ n, linha }) => `api.mjs:${n}: ${linha.trim()}`), [],
    'campo de resposta recebendo caminho cru — o campo tem de sair `null` (ADR-0049 §1)',
  );
});

/**
 * O recíproco do de cima, e a herança direta do `caminhoVisivel` que morreu com
 * o modo local: os QUATRO campos que revelavam disco ao dono local continuam
 * existindo na resposta — some com o campo e a tela que o lê não distingue
 * "não é para você ver" de "servidor antigo" — e agora saem `null` cravado.
 */
test('ESTÁTICO: os quatro campos de caminho saem `null`, não o caminho', () => {
  const texto = fs.readFileSync(path.join(RAIZ, 'src', 'http', 'api.mjs'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(
    !/caminhoVisivel/.test(texto),
    'caminhoVisivel morreu com o modo local (ADR-0060 §1) — não deveria voltar',
  );
  for (const campo of ['caminho: null', 'diretorio: null', 'dirAnexos: null']) {
    assert.ok(texto.includes(campo), `api.mjs não crava \`${campo}\``);
  }
});

// ---------------------------------------------------------------------------
// 3. A própria medição, conferida
// ---------------------------------------------------------------------------

test('MEDIÇÃO: `contemCaminho` acha as duas formas da barra', () => {
  const barra = String.fromCharCode(92);
  const raiz = `C:${barra}Temp${barra}financas-x`;
  assert.equal(contemCaminho(JSON.stringify({ d: raiz }), raiz), true, 'não achou a forma escapada do JSON');
  assert.equal(contemCaminho(JSON.stringify({ d: raiz.split(barra).join('/') }), raiz), true, 'não achou a forma com `/`');
  assert.equal(contemCaminho('{"d":"/outro/lugar"}', raiz), false);
  assert.equal(contemCaminho('', raiz), false);
  assert.equal(contemCaminho('{"d":"x"}', ''), false, 'raiz vazia casaria com tudo');
});

test('MEDIÇÃO: `rotasVarridas` lida com a forma COMPILADA de ROTAS', () => {
  /**
   * ⚠️ `ROTAS` tem duas formas. `compilarRotas()` — chamada no topo de
   * `rotas.mjs` — troca `caminho` de string por `RegExp` nas paramétricas e
   * guarda o texto em `padraoOriginal`. A primeira versão da medição fazia
   * `caminho.includes(':')` e morreu com `is not a function` assim que passou a
   * importar `app.mjs`. É a armadilha 34.
   */
  const compiladas = [
    { metodo: 'GET', caminho: '/api/saude' },
    { metodo: 'GET', caminho: /^\/api\/contas\/(?<id>[^/]+)$/, parametrica: true, padraoOriginal: '/api/contas/:id' },
    { metodo: 'POST', caminho: '/api/backup' },
  ];
  const r = rotasVarridas(compiladas);
  assert.deepEqual(r.visitadas, ['/api/saude']);
  assert.deepEqual(r.comParametro, ['/api/contas/:id']);
  assert.equal(r.naoGet, 1);

  const cruas = [{ metodo: 'GET', caminho: '/api/contas/:id' }, { metodo: 'GET', caminho: '/api/saude' }];
  const c = rotasVarridas(cruas);
  assert.deepEqual(c.visitadas, ['/api/saude'], 'a forma NÃO compilada parou de funcionar');
  assert.deepEqual(c.comParametro, ['/api/contas/:id']);
});
