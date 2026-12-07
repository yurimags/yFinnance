/**
 * telegram-webhook.test.mjs — o assistente pela porta nova (S.3, Fase S).
 *
 * ## ⛔ NENHUM CASO DAQUI TOCA A REDE
 *
 * `integracoes/telegram.mjs` passou a receber o `fetch` por parâmetro nesta
 * fase, e o contexto o carrega em `buscarTelegram`. O que estes casos injetam é
 * um `fetch` de mentira que ANOTA as chamadas — e é ele que permite afirmar não
 * só que a rota respondeu, mas o que ela mandou de volta ao chat e o que ela
 * NÃO mandou. É a restrição 2 do produto: só `src/integracoes/` fala com a
 * rede, e a fronteira recebe quem executa de fora.
 *
 * ## O que este arquivo mede, e por que cada coisa
 *
 *   1. **a porta é fechada por default.** Sem `TELEGRAM_WEBHOOK_SECRET` a rota
 *      responde 404 — e não 401, que confirmaria que existe algo atrás dela;
 *   2. **o `secret_token` é a credencial**, e comparado em tempo constante;
 *   3. **idempotência por `update_id`**: a reentrega não vira segunda pendência;
 *   4. **remetente desconhecido é ignorado EM SILÊNCIO** — nada gravado, e
 *      nenhuma mensagem de volta;
 *   5. **nada vira lançamento sozinho**, e as quatro condições de
 *      `assistente_lancar_direto` são medidas UMA A UMA.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import crypto from 'node:crypto';
import { tokensIguais, segredoConfere } from '../src/http/seguranca.mjs';
import { servidorDeTeste, contaCorrente, categoriaPorNome } from './ajuda.mjs';

const SEGREDO = 's'.repeat(40);
const CHAT = '987654321';
const CAMINHO = '/api/telegram/webhook';

const derrubar = [];
after(async () => {
  for (const f of derrubar) await f();
});

/**
 * O `fetch` de mentira.
 *
 * ⚠️ Ele devolve `{ ok: true, result: {} }` em tudo, que é a forma que
 * `chamar()` exige — um stub que devolvesse qualquer outra coisa faria o
 * cliente lançar, e o caso reprovaria por causa da fixture e não do produto.
 */
function buscarFalso({ bytesDoArquivo = null } = {}) {
  const chamadas = [];
  const buscar = async (url, opcoes = {}) => {
    const alvo = String(url);
    chamadas.push({
      // ⚠️ `url` inteira, e não só o método: o `file_id` viaja na QUERYSTRING de
      // `getFile`, e um registro que a descartasse não conseguiria provar QUAL
      // foto foi baixada — que é justamente o que o caso do anexo afirma.
      url: alvo,
      metodo: alvo.split('/').pop().split('?')[0],
      corpo: opcoes.body ? JSON.parse(opcoes.body) : null,
    });

    /**
     * ⛔ O DOWNLOAD do arquivo não é uma chamada de método: a Bot API entrega os
     * bytes por `/file/bot<token>/<file_path>`, sem JSON nenhum. Um stub que só
     * soubesse responder JSON faria `baixarBytes` cair no `catch` e devolver
     * `null` — e o caso do anexo passaria verde medindo "não guardou nada".
     */
    if (alvo.includes('/file/bot')) {
      return { ok: true, status: 200, arrayBuffer: async () => bytesDoArquivo };
    }
    if (alvo.includes('getFile')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, result: { file_path: 'photos/sintetica.jpg' } }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, result: {} }) };
  };
  buscar.chamadas = chamadas;
  buscar.de = (metodo) => chamadas.filter((c) => c.metodo === metodo);
  return buscar;
}

/**
 * ⛔ `TELEGRAM_CHAT_ID` é lido de `process.env` por `telegram.credenciais()`, e
 * por isso ele é POSTO aqui e devolvido no fim.
 *
 * Não é preguiça de injetar: essa variável é a barreira que separa o dono de um
 * estranho, e ela mora no ambiente de propósito — quem a lê é a integração, num
 * lugar só. O que o teste não pode é deixá-la vazando para as outras suítes.
 */
async function subir({ comSegredo = true, bytesDoArquivo = null } = {}) {
  const antesChat = process.env.TELEGRAM_CHAT_ID;
  const antesToken = process.env.TELEGRAM_BOT_TOKEN;
  process.env.TELEGRAM_CHAT_ID = CHAT;
  // Sintético, e nunca uma credencial real: `buscarTelegram` intercepta antes
  // de qualquer byte sair da máquina.
  process.env.TELEGRAM_BOT_TOKEN = '000000:sintetico-de-teste';

  const buscar = buscarFalso({ bytesDoArquivo });
  const s = await servidorDeTeste({
    telegram: comSegredo ? { segredoWebhook: SEGREDO } : null,
    buscarTelegram: buscar,
  });
  derrubar.push(async () => {
    await s.fechar();
    if (antesChat === undefined) delete process.env.TELEGRAM_CHAT_ID;
    else process.env.TELEGRAM_CHAT_ID = antesChat;
    if (antesToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = antesToken;
  });
  return { ...s, buscar };
}

/**
 * ⚠️ `update` e não `insert`: a chave já NASCE na migration 010, com valor
 * `'0'`. Um `insert` aqui viola o `not null` de `configuracoes.tipo` — e o
 * primeiro rascunho deste arquivo fez exatamente isso, com um `on conflict` que
 * mascarava metade do problema.
 */
async function ligarLancamentoDireto(db) {
  const r = await db.executar(
    "update configuracoes set valor = '1', atualizado_em = $1 where chave = 'assistente_lancar_direto'",
    [new Date().toISOString()],
  );
  // O denominador: se a chave sumisse da semente, os casos de "não lançou"
  // ficariam verdes por não terem ligado nada.
  // ⚠️ `linhas`, e não `rowCount`: é o nome que `Banco.executar` devolve
  // (armadilha 56). Escrito errado, ele seria `undefined`, a comparação seria
  // falsa e o denominador acusaria a semente por um erro que é do teste.
  assert.ok(r.linhas >= 1, 'a chave `assistente_lancar_direto` não existe na semente');
}

let proximoUpdate = 5000;
function mensagem({ texto, de = CHAT, updateId = null, messageId = null } = {}) {
  const id = updateId ?? (proximoUpdate += 1);
  return {
    update_id: id,
    message: {
      message_id: messageId ?? id,
      chat: { id: Number(de) },
      from: { id: Number(de) },
      text: texto,
    },
  };
}

const entregar = (s, update, { segredo = SEGREDO, ...extra } = {}) => s.pedir(CAMINHO, {
  metodo: 'POST',
  corpoCru: JSON.stringify(update),
  tipo: 'application/json',
  semAuth: true,
  cabecalhos: segredo === null
    ? { 'Content-Type': 'application/json' }
    : { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': segredo },
  ...extra,
});

// ---------------------------------------------------------------------------
// 1. A porta: quem entra, e quem não entra
// ---------------------------------------------------------------------------

/**
 * ⛔ Sem `TELEGRAM_WEBHOOK_SECRET`, a rota NÃO EXISTE — e o código é 404.
 *
 * 401 diria "existe algo aqui, e você não tem a chave". Para um deploy que não
 * configurou o assistente, isso é informação de graça sobre a superfície do
 * app, entregue a quem só chutou um caminho.
 */
test('PORTA: sem segredo configurado, o webhook responde 404 e não 401', async () => {
  const s = await subir({ comSegredo: false });
  const r = await entregar(s, mensagem({ texto: 'almoço 32,90' }));
  assert.equal(r.status, 404, `respondeu ${r.status}: ${JSON.stringify(r.corpo)}`);
});

test('PORTA: sem o header `secret_token`, é 401 e nada é gravado', async () => {
  const s = await subir();
  const r = await entregar(s, mensagem({ texto: 'almoço 32,90' }), { segredo: null });
  assert.equal(r.status, 401);
  assert.equal(await s.db.um('select count(*)::int as n from entrada_mensagens').then((x) => x.n), 0);
});

test('PORTA: com o `secret_token` ERRADO, é 401 e nada é gravado', async () => {
  const s = await subir();
  const r = await entregar(s, mensagem({ texto: 'almoço 32,90' }), { segredo: 'x'.repeat(40) });
  assert.equal(r.status, 401);
  assert.equal(await s.db.um('select count(*)::int as n from entrada_mensagens').then((x) => x.n), 0);
});

/**
 * ⚠️ O denominador do caso acima: um segredo do TAMANHO CERTO e conteúdo
 * errado. Um segredo de tamanho diferente poderia ser recusado por um `length`
 * antes da comparação, e o caso passaria sem provar nada sobre a comparação.
 */
test('PORTA: primitiva e webhook usam timingSafeEqual para segredos do mesmo tamanho', async () => {
  const s = await subir();
  const original = crypto.timingSafeEqual;
  const comparacoes = [];
  crypto.timingSafeEqual = (a, b) => {
    comparacoes.push([a.toString('utf8'), b.toString('utf8')]);
    return original(a, b);
  };
  try {
    assert.equal(tokensIguais(SEGREDO, SEGREDO), true);
    assert.equal(segredoConfere('x'.repeat(40), SEGREDO), false);
    assert.equal(comparacoes.length, 2, 'a primitiva foi substituída por igualdade comum');
    comparacoes.length = 0;
    const r = await entregar(s, mensagem({ texto: 'almoço 32,90' }), { segredo: 'x'.repeat(40) });
    assert.equal(r.status, 401);
    assert.ok(comparacoes.some(([a, b]) => a === 'x'.repeat(40) && b === SEGREDO),
      'o manipulador do Telegram contornou a primitiva de tempo constante');
    assert.equal((await s.db.um('select count(*)::int as n from entrada_mensagens')).n, 0);
  } finally {
    crypto.timingSafeEqual = original;
  }
});

// ---------------------------------------------------------------------------
// 2. A mensagem vira pendência na caixa de entrada
// ---------------------------------------------------------------------------

test('ENTRADA: uma mensagem do dono vira PENDÊNCIA, e o bot responde no chat', async () => {
  const s = await subir();
  await contaCorrente(s.db, 'Conta Corrente');

  const r = await entregar(s, mensagem({ texto: 'mercado 45,80' }));
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual(r.corpo, { recebido: true });

  const linhas = await s.db.todos('select * from entrada_mensagens order by entrada_id');
  assert.equal(linhas.length, 1, 'a mensagem não virou pendência');
  assert.equal(linhas[0].situacao, 'pendente', 'ela não podia nascer lançada');
  assert.equal(linhas[0].canal, 'telegram');
  assert.equal(linhas[0].valor_centavos, -4580, 'o valor foi lido errado');

  // ⛔ A resposta ao chat é parte do produto: um assistente que engole a
  // mensagem em silêncio é indistinguível de um assistente quebrado.
  assert.equal(s.buscar.de('sendMessage').length, 1, 'o bot não respondeu no chat');
});

/**
 * ⛔ IDEMPOTÊNCIA. O Telegram reentrega tudo o que não for 2xx, e a plataforma
 * pode invocar a função duas vezes para a mesma entrega. Sem a trava, uma
 * reentrega vira uma segunda pendência — e, com lançamento direto ligado, um
 * segundo lançamento.
 */
test('IDEMPOTÊNCIA: o MESMO `update_id` duas vezes gera UMA pendência só', async () => {
  const s = await subir();
  await contaCorrente(s.db, 'Conta Corrente');
  const u = mensagem({ texto: 'padaria 12,50' });

  const primeira = await entregar(s, u);
  const segunda = await entregar(s, u);

  assert.equal(primeira.status, 200);
  assert.equal(segunda.status, 200, 'a reentrega tem de ser 200, ou o Telegram reenvia por três dias');

  const n = await s.db.um('select count(*)::int as n from entrada_mensagens').then((x) => x.n);
  assert.equal(n, 1, `a reentrega criou ${n} pendências`);

  const updates = await s.db.todos('select * from telegram_updates');
  assert.equal(updates.length, 1, 'o `update_id` não foi travado');
  assert.equal(updates[0].desfecho, 'recebida');

  // E o bot NÃO respondeu duas vezes no chat.
  assert.equal(s.buscar.de('sendMessage').length, 1, 'a reentrega respondeu de novo no chat');
});

test('IDEMPOTÊNCIA: `update_id` ausente é ignorado, e ainda assim 200', async () => {
  const s = await subir();
  const r = await entregar(s, { message: { message_id: 1, chat: { id: Number(CHAT) }, text: 'oi' } });
  assert.equal(r.status, 200, 'reentregar não faria o `update_id` nascer');
  assert.equal(await s.db.um('select count(*)::int as n from entrada_mensagens').then((x) => x.n), 0);
});

// ---------------------------------------------------------------------------
// 3. ⛔ O ESTRANHO — ignorado em silêncio
// ---------------------------------------------------------------------------

/**
 * O token identifica o BOT, não o interlocutor: qualquer pessoa que descubra o
 * nome do bot pode escrever para ele. Sem esta barreira, um estranho lança
 * despesa no banco do dono.
 *
 * ⛔ E o silêncio é a resposta. "Não autorizado" confirmaria a um desconhecido
 * que o bot é de alguém e está ativo; nenhuma resposta é indistinguível de um
 * bot morto, que é exatamente o que ele deve parecer.
 */
test('ESTRANHO: mensagem de outro chat não grava nada e NÃO recebe resposta', async () => {
  const s = await subir();
  const r = await entregar(s, mensagem({ texto: 'mercado 45,80', de: '111222333' }));

  assert.equal(r.status, 200, 'responder outra coisa faria o Telegram reentregar para sempre');

  const n = await s.db.um('select count(*)::int as n from entrada_mensagens').then((x) => x.n);
  assert.equal(n, 0, 'a mensagem de um estranho virou pendência no banco do dono');

  assert.equal(s.buscar.chamadas.length, 0, '⛔ o bot RESPONDEU a um estranho — isso confirma que ele existe');

  // E o desfecho fica anotado: "por que esta mensagem não apareceu?" tem
  // resposta neste banco.
  const u = await s.db.um('select * from telegram_updates');
  assert.equal(u.desfecho, 'ignorado');
  assert.equal(u.entrada_id, null);
});

// ---------------------------------------------------------------------------
// 3b. ⛔ O ANEXO VAI PARA O `bytea`, e não para disco (S.3.2)
// ---------------------------------------------------------------------------

/**
 * ⛔ Ele vai para `arquivos_importados` — a tabela que o R.3 criou —, e NÃO
 * para uma tabela nova.
 *
 * A razão é de operação, e o prompt da Fase S a escreve inteira: *"duas tabelas
 * de bytes com prazos diferentes é como se descobre, meses depois, que só uma
 * estava sendo limpa"*. O expurgo de 30 dias já existe e já roda; o anexo do
 * assistente entra debaixo dele de graça.
 *
 * ⚠️ E `entrada_mensagens.anexo` guarda `arquivo:<id>`, não um nome de arquivo.
 * A versão anterior escrevia em disco e guardava o nome — numa função sem disco
 * isso é uma promessa de anexo que ninguém consegue abrir.
 */
test('ANEXO: a foto vira linha em `arquivos_importados`, e o disco não é tocado', async () => {
  const bytes = Buffer.from('JPEG-SINTETICO-NAO-E-UMA-FOTO-DE-VERDADE', 'utf8');
  const s = await subir({ bytesDoArquivo: bytes });
  await contaCorrente(s.db, 'Conta Corrente');

  const r = await entregar(s, {
    update_id: (proximoUpdate += 1),
    message: {
      message_id: 4242,
      chat: { id: Number(CHAT) },
      from: { id: Number(CHAT) },
      caption: 'mercado 45,80',
      photo: [
        { file_id: 'pequena', width: 90 },
        { file_id: 'grande', width: 1280 },
      ],
    },
  });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));

  const arquivos = await s.db.todos('select * from arquivos_importados');
  assert.equal(arquivos.length, 1, 'a foto não foi guardada no `bytea`');
  assert.equal(Number(arquivos[0].bytes), bytes.length);
  assert.equal(Buffer.from(arquivos[0].conteudo).toString('utf8'), bytes.toString('utf8'), 'os bytes chegaram trocados');
  assert.ok(arquivos[0].expira_em > arquivos[0].recebido_em, 'o anexo nasceu sem prazo de expurgo');

  const m = await s.db.um('select * from entrada_mensagens');
  assert.equal(m.tipo, 'foto');
  assert.equal(m.anexo, `arquivo:${arquivos[0].arquivo_id}`, '`anexo` tem de endereçar por id, nunca por nome');

  // ⛔ A de MAIOR resolução, e não a primeira: nota fiscal fotografada de longe
  // fica ilegível na miniatura.
  const pedidos = s.buscar.chamadas.filter((c) => c.metodo === 'getFile');
  assert.equal(pedidos.length, 1, `pediu ${pedidos.length} arquivos`);
  assert.ok(pedidos[0].url.includes('file_id=grande'), `baixou a miniatura no lugar da foto grande: ${pedidos[0].url}`);
});

/**
 * ⛔ QUANDO SÓ A CONVERSA FALHA, a trilha não pode dizer que nada chegou.
 *
 * Achado da primeira entrega sintética contra o preview (25/08/2026): a
 * pendência nasceu, `responder` falhou por falta de token de bot, e
 * `telegram_updates` guardou `desfecho = 'erro'` com `entrada_id` NULO. A
 * mensagem estava no banco e a trilha mandava procurar em outro lugar.
 */
test('TRILHA: falha só ao responder mantém a pendência E o vínculo com ela', async () => {
  const s = await subir();
  await contaCorrente(s.db, 'Conta Corrente');

  // O `fetch` injetado passa a falhar SÓ no `sendMessage` — o recebimento
  // acontece antes e não é tocado.
  const original = s.buscar;
  s.ctx.buscarTelegram = async (url, opcoes) => {
    if (String(url).endsWith('/sendMessage')) throw new Error('Telegram fora do ar');
    return original(url, opcoes);
  };

  const r = await entregar(s, mensagem({ texto: 'mercado 45,80' }));
  assert.equal(r.status, 200, 'falha de conversa não pode virar reentrega eterna');

  const m = await s.db.um('select * from entrada_mensagens');
  assert.ok(m, 'a pendência sumiu porque a resposta ao chat falhou');

  const u = await s.db.um('select * from telegram_updates');
  assert.equal(u.desfecho, 'erro');
  assert.equal(
    Number(u.entrada_id), Number(m.entrada_id),
    'a trilha diz `erro` sem apontar para a pendência que nasceu',
  );
});

// ---------------------------------------------------------------------------
// 4. ⛔ NADA VIRA LANÇAMENTO SOZINHO (S.3.4)
// ---------------------------------------------------------------------------

/**
 * Com `assistente_lancar_direto` DESLIGADO — que é o default — tudo para na
 * caixa de entrada, por completo e sem exceção.
 */
test('DIRETO: desligado (default), nem a mensagem mais completa vira lançamento', async () => {
  const s = await subir();
  await contaCorrente(s.db, 'Nubank');

  await entregar(s, mensagem({ texto: 'mercado 45,80 no nubank' }));

  const m = await s.db.um('select * from entrada_mensagens');
  assert.equal(m.situacao, 'pendente');
  assert.equal(await s.db.um('select count(*)::int as n from transacoes').then((x) => x.n), 0);
});

/**
 * ⛔ E LIGADO, as quatro condições valem — medidas UMA A UMA.
 *
 * Um caso só, com tudo presente, provaria que o caminho feliz funciona e nada
 * sobre as barreiras. O que interessa aqui é o contrário: cada coisa que falta
 * segura o lançamento sozinha.
 */
test('DIRETO: ligado, falta de CONTA segura o lançamento', async () => {
  const s = await subir();
  // Nenhuma conta cadastrada: `escolherConta` devolve null e a confiança cai
  // para 40, abaixo dos 80 exigidos.
  await ligarLancamentoDireto(s.db);

  await entregar(s, mensagem({ texto: 'mercado 45,80' }));

  const m = await s.db.um('select * from entrada_mensagens');
  assert.equal(m.conta_id, null);
  assert.equal(m.situacao, 'pendente', 'lançou sem saber em qual conta');
  assert.ok(m.confianca < 80, `a confiança devia cair sem conta, e ficou em ${m.confianca}`);
});

test('DIRETO: confiança abaixo de 80 é a única guarda que impede o lançamento', async () => {
  const s = await subir();
  const conta = await contaCorrente(s.db, 'Nubank');
  await ligarLancamentoDireto(s.db);
  // Sem data explícita, o parser dá 70; valor, conta e categoria existem.
  const resposta = await entregar(s, mensagem({ texto: 'mercado 45,80 no nubank' }));
  assert.equal(resposta.status, 200);
  const m = await s.db.um('select * from entrada_mensagens');
  assert.equal(m.valor_centavos, -4580);
  assert.equal(Number(m.conta_id), Number(conta.conta_id));
  assert.ok(m.categoria_id !== null);
  assert.equal(m.confianca, 70);
  assert.equal((await s.db.um("select valor from configuracoes where chave='assistente_lancar_direto'")).valor, '1');
  assert.equal(m.situacao, 'pendente');
  assert.equal((await s.db.um('select count(*)::int as n from transacoes')).n, 0);
});

test('DIRETO: ligado, falta de VALOR segura o lançamento', async () => {
  const s = await subir();
  await contaCorrente(s.db, 'Nubank');
  await ligarLancamentoDireto(s.db);

  await entregar(s, mensagem({ texto: 'fui no mercado hoje' }));

  const m = await s.db.um('select * from entrada_mensagens');
  assert.equal(m.valor_centavos, null);
  assert.equal(m.situacao, 'pendente', 'lançou uma mensagem sem valor nenhum');
  assert.equal(await s.db.um('select count(*)::int as n from transacoes').then((x) => x.n), 0);
});

/**
 * ⛔ O RECÍPROCO, e sem ele os três casos acima seriam vácuo.
 *
 * Se nada jamais fosse lançado automaticamente — porque a configuração não é
 * lida, porque o caminho está morto — todos os casos de "não lançou" passariam
 * verdes. Este prova que o caminho EXISTE, e é o denominador deles.
 */
test('DIRETO: ligado e com tudo presente, a mensagem VIRA lançamento', async () => {
  const s = await subir();
  await contaCorrente(s.db, 'Nubank');
  await ligarLancamentoDireto(s.db);

  /**
   * ⚠️ O texto tem DATA de propósito, e o número explica por quê: `interpretar`
   * dá 55 pelo valor e 15 pela descrição, o que para em **70** — abaixo do piso
   * de 80. Sem "hoje" (mais 15), este caso reprovaria por confiança e pareceria
   * dizer que o lançamento automático está quebrado, quando o que faltava era a
   * mensagem ser boa o bastante. Medido: 70 sem a data, 85 com ela.
   */
  await entregar(s, mensagem({ texto: 'mercado 45,80 no nubank hoje' }));

  const m = await s.db.um('select * from entrada_mensagens');
  assert.ok(m.valor_centavos !== null, 'o valor não foi lido');
  assert.ok(m.conta_id !== null, 'a conta não foi escolhida');
  assert.ok(m.categoria_id !== null, 'a categoria não foi aprendida');
  assert.ok(m.confianca >= 80, `confiança ${m.confianca} — abaixo do piso, o recíproco não mede o que promete`);
  assert.equal(m.situacao, 'lancada', 'o caminho do lançamento automático está morto');

  const n = await s.db.um('select count(*)::int as n from transacoes').then((x) => x.n);
  assert.equal(n, 1, 'a transação não foi criada');
});

// ---------------------------------------------------------------------------
// 5. O portão da categoria — o denominador do caso acima
// ---------------------------------------------------------------------------

test('SANIDADE: existe categoria para "mercado", ou o recíproco acima mede o vazio', async () => {
  const s = await subir();
  const c = await categoriaPorNome(s.db, 'Mercado');
  assert.ok(c, 'a semente de categorias não trouxe "Mercado" — o caso do recíproco perde o sentido');
});
