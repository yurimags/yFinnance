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
import { HOSPEDADO, LOCAL, caminhoVisivel } from '../src/core/modo.mjs';
import { varrer, contemCaminho, rotasVarridas, coberturaMutacoes } from '../infra/medir-caminhos-resposta.mjs';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * As rotas que hoje carregam o caminho no modo LOCAL.
 *
 * Escrita à mão de propósito, e é a ÚNICA lista à mão deste arquivo: ela é a
 * política PRETENDIDA — "estas três, e só estas, mostram o disco ao dono" —, e
 * não pode ser derivada do código sem virar o portão cego da armadilha 1. Rota
 * nova que passe a mostrar caminho reprova aqui, e essa reprovação é o portão
 * pedindo uma decisão de destinatário.
 */
const MOSTRAM_O_DISCO_EM_LOCAL = ['/api/estado', '/api/importar/arquivos', '/api/assistente'];

// ---------------------------------------------------------------------------
// 1. O discriminante, isolado
// ---------------------------------------------------------------------------

test('MODO: `caminhoVisivel` só revela em LOCAL, e falha FECHADO no desconhecido', () => {
  const c = '/vol/dados/tenants/abc/financas.db';
  assert.equal(caminhoVisivel(LOCAL, c), c, 'o dono local tem o disco na mão');
  assert.equal(caminhoVisivel(HOSPEDADO, c), null);

  /**
   * ⚠️ Qualquer coisa que não seja LOCAL esconde. É o oposto da leitura de
   * `lerModo`, que falha fechado para LOCAL — e é de propósito: lá o risco é
   * abrir a API para a internet, aqui o risco é mostrar o volume. Um `modo`
   * ausente ou com erro de digitação num `ctx` montado à mão revelaria o
   * caminho se a comparação fosse `!== HOSPEDADO`.
   */
  for (const m of [undefined, null, '', 'Local', 'hospedado ', 'qualquer']) {
    assert.equal(caminhoVisivel(m, c), null, `modo ${JSON.stringify(m)} revelou o caminho`);
  }

  assert.equal(caminhoVisivel(LOCAL, null), null, 'nada a mostrar continua sendo `null`, não `undefined`');
  assert.equal(caminhoVisivel(LOCAL, undefined), null);
});

// ---------------------------------------------------------------------------
// 2. A varredura, nos dois modos
// ---------------------------------------------------------------------------

test('VARREDURA: no modo HOSPEDADO, NENHUMA resposta 2xx carrega a raiz do volume', async () => {
  const r = await varrer({ modo: HOSPEDADO });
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
  assert.equal(cob.total, 50, 'o inventário não-GET mudou; recontar a cobertura antes de mexer no número');
  assert.equal(cob.cobertas, 41, `cobriu ${cob.cobertas} das ${cob.total} rotas não-GET, não 41`);
  assert.equal(cob.escritaCobertas, 31, `cobriu ${cob.escritaCobertas} das ${cob.escritaTotal} POST/PUT, não 31`);
  assert.equal(cob.exclusaoCobertas, 10, `cobriu ${cob.exclusaoCobertas} das ${cob.exclusaoTotal} DELETE, não 10 — TODAS`);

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
  assert.deepEqual(cob.fora, [
    'POST /api/assinaturas/provisionar',
    'POST /api/auth/login',
    'POST /api/auth/logout',
    'POST /api/auth/refresh',
    'POST /api/auth/registrar',
    'POST /api/auth/revogar',
    'POST /api/auth/senha',
    'POST /api/cobranca/portal',
    'POST /api/stripe/webhook',
  ], `o conjunto do que fica FORA da varredura mudou: ${cob.fora.join(", ")}`);
});

test('VARREDURA: no modo LOCAL o caminho CONTINUA saindo — a correção move, não apaga', async () => {
  const r = await varrer({ modo: LOCAL });
  assert.deepEqual(
    [...r.vazam].sort(), [...MOSTRAM_O_DISCO_EM_LOCAL].sort(),
    'o dono local perdeu (ou ganhou) informação de disco',
  );

  // §5.2 da Fase H — mesmo recíproco, do lado LOCAL.
  assert.deepEqual(r.parametricas.vazam, [], `paramétricas vazando em LOCAL: ${r.parametricas.vazam.join(', ')}`);
  assert.ok(r.parametricas.visitadas.length >= 7, `varreu só ${r.parametricas.visitadas.length} paramétricas`);

  // §5.1 da Fase J — mesmo recíproco, do lado LOCAL, mas com 33: DELETE
  // /api/assinante exige `ctx.registro`/`ctx.assinante`, que só existem
  // hospedado (ADR-0041 §7.3) — não é lacuna, é a mesma rota indisponível.
  assert.deepEqual(r.mutacoes.vazam, [], `mutações vazando em LOCAL: ${r.mutacoes.vazam.join(', ')}`);
  const cob = coberturaMutacoes(r.mutacoes.visitadas);
  assert.deepEqual(
    cob.fantasmas, [],
    `rótulo que não casa com rota real de ROTAS em LOCAL: ${cob.fantasmas.join(', ')}`,
  );
  assert.equal(cob.cobertas, 40, `cobriu ${cob.cobertas} das ${cob.total} rotas não-GET em LOCAL, não 40`);
  // A fatia POST/PUT é a MESMA dos dois lados (26): a única rota que o modo
  // local não alcança é `DELETE /api/assinante`, e ela é DELETE. Afirmar as
  // duas fatias separadamente é o que torna essa assimetria visível — um
  // total só diria "33 em vez de 34" sem dizer de que lado veio a diferença.
  assert.equal(cob.escritaCobertas, 31, `cobriu ${cob.escritaCobertas} POST/PUT em LOCAL, não 31`);
  assert.equal(cob.exclusaoCobertas, 9, `cobriu ${cob.exclusaoCobertas} DELETE em LOCAL, não 9`);

  // A MESMA lista de 9 do modo hospedado, mais `DELETE /api/assinante`, que em
  // LOCAL não existe por falta de `ctx.registro`/`ctx.assinante` (ADR-0041
  // §7.3) — não é lacuna de cobertura, é a rota indisponível neste modo.
  assert.deepEqual(cob.fora, [
    'DELETE /api/assinante',
    'POST /api/assinaturas/provisionar',
    'POST /api/auth/login',
    'POST /api/auth/logout',
    'POST /api/auth/refresh',
    'POST /api/auth/registrar',
    'POST /api/auth/revogar',
    'POST /api/auth/senha',
    'POST /api/cobranca/portal',
    'POST /api/stripe/webhook',
  ], `o conjunto do que fica FORA da varredura em LOCAL mudou: ${cob.fora.join(", ")}`);
});

// ---------------------------------------------------------------------------
// 3. O recíproco estático: nenhum campo de resposta recebe o caminho CRU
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
    .filter(({ linha }) => /:\s*ctx\.(dir[A-Za-z]*|caminhoBanco)\b/.test(linha))
    // `dirImportar: ctx.dirImportar` dentro de um objeto de OPÇÕES não é
    // resposta — é argumento para quem vai ler o disco. O discriminante é o
    // nome do campo: um campo que se chama igual ao caminho é passagem; um
    // campo com nome de resposta (`diretorio`, `caminho`, `dirAnexos`) sai.
    .filter(({ linha }) => !/(\w+):\s*ctx\.\1\b/.test(linha.trim()));
  assert.deepEqual(
    crus.map(({ n, linha }) => `api.mjs:${n}: ${linha.trim()}`), [],
    'campo de resposta recebendo caminho cru — passe por `caminhoVisivel(ctx.modo, …)`',
  );
});

test('ESTÁTICO: `caminhoVisivel` é importado e usado em api.mjs', () => {
  const texto = fs.readFileSync(path.join(RAIZ, 'src', 'http', 'api.mjs'), 'utf8');
  assert.match(texto, /caminhoVisivel/, 'api.mjs não usa o discriminante');
  const usos = texto.match(/caminhoVisivel\(ctx\.modo,/g) ?? [];
  // Quatro CAMPOS em três rotas: `/api/estado` vaza duas vezes.
  assert.ok(usos.length >= 4, `só ${usos.length} usos de caminhoVisivel — eram 4 em 17/08/2026`);
});

// ---------------------------------------------------------------------------
// 4. A própria medição, conferida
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
