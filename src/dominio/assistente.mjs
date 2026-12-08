/**
 * assistente.mjs — o laço do assistente.
 *
 * Junta as três peças que existem separadas de propósito:
 *
 *   `integracoes/telegram.mjs`  fala Telegram, e só isso
 *   `integracoes/ia.mjs`        lê foto, e é opcional
 *   `dominio/entrada.mjs`       transforma mensagem em lançamento
 *
 * Este arquivo é o único que conhece os três. Trocar de canal amanhã mexe
 * aqui e no cliente do canal — nada do que vira dinheiro precisa mudar.
 *
 * ⚠️ O laço é a ÚNICA coisa do app que fica com uma conexão aberta para fora.
 * Ele nasce desligado (`assistente_ativo = '0'` na migration 010) e não sobe
 * sem token no .env. Desligado, o app é exatamente o que era: local.
 */
import { agoraISO, hojeISO } from '../core/datas.mjs';
import { formatarBRL } from '../core/money.mjs';
import * as telegram from '../integracoes/telegram.mjs';
import * as ia from '../integracoes/ia.mjs';
import * as entrada from './entrada.mjs';
import { ErroDeDominio } from './contas.mjs';
import { guardarArquivo, EXTENSOES_DE_ANEXO } from './importacao.mjs';
import * as log from '../core/log.mjs';
import { transacao } from '../core/banco.mjs';
import { diaDaMensagem, identidadeDaMensagem, lerComprovante } from './comprovantes.mjs';

const ESPERA_APOS_ERRO_MS = 15_000;

// ---------------------------------------------------------------------------
// Estado do laço
// ---------------------------------------------------------------------------

export async function estado(db, { dirAnexos } = {}) {
  const cfg = await entrada.configuracao(db);
  const cred = telegram.credenciais();
  return {
    ativo: cfg.ativo,
    configurado: telegram.configurado(),
    // O token NUNCA sai daqui, nem parcialmente: um prefixo já identifica o
    // bot, e esta resposta passa por uma API que eu leio no navegador.
    temToken: Boolean(cred.token),
    temChat: Boolean(cred.chatId),
    ia: { ligada: cfg.ia, temChave: Boolean(ia.chave()), pronta: ia.disponivel(cfg) },
    lancarDireto: cfg.lancarDireto,
    contaPadraoId: cfg.contaPadraoId,
    dirAnexos: dirAnexos ?? null,
    ...(await entrada.resumo(db)),
  };
}

async function lerOffset(db) {
  const r = await db.um("select valor from configuracoes where chave = 'assistente_offset'");
  return Number(r?.valor ?? 0) || 0;
}

async function gravarOffset(db, offset) {
  await db.executar(
    "update configuracoes set valor = $1, atualizado_em = $2 where chave = 'assistente_offset'",
    [String(offset), agoraISO()],
  );
}

// ---------------------------------------------------------------------------
// Processamento de uma mensagem
// ---------------------------------------------------------------------------

/**
 * Trata um `update` já traduzido.
 *
 * Devolve `{ entrada, resposta }`. A resposta é o texto a mandar de volta no
 * chat — e ela existe porque um assistente que engole a mensagem em silêncio é
 * indistinguível de um assistente quebrado.
 */
export async function processar(db, msg, { hoje = hojeISO(), buscar } = {}) {
  const cfg = await entrada.configuracao(db);

  let leitura = '';
  let leitor = 'regras';
  let anexo = '';
  let previa = null;

  if (msg.fileId && (msg.tipo === 'foto' || msg.tipo === 'documento')) {
    /**
     * ⛔ OS BYTES VÃO PARA O BANCO, e `dirAnexos` saiu daqui.
     *
     * A versão anterior escrevia em disco e guardava o NOME do arquivo em
     * `entrada_mensagens.anexo`. Numa função serverless não há disco entre
     * requisições: o arquivo sumia com a instância e o nome guardado apontava
     * para nada — um anexo que a tela promete e que ninguém consegue abrir.
     *
     * O destino é `arquivos_importados`, a tabela `bytea` que o R.3 criou, e
     * NÃO uma tabela nova. É o S.3.2 do prompt, e a razão dele é de operação:
     * duas tabelas de bytes com prazos diferentes é como se descobre, meses
     * depois, que só uma estava sendo varrida. Aqui o expurgo de 30 dias já
     * existe, já roda, e passa a cobrir o anexo do assistente de graça.
     *
     * ⚠️ `anexo` guarda `arquivo:<id>` e não um nome. Um id inteiro não tem
     * `../`, não colide entre assinantes e não promete um arquivo que não está
     * lá — quem quiser os bytes pede por `arquivoPorId`, dentro do schema.
     */
    const arquivo = await telegram.baixarBytes(msg.fileId, {
      nomeBase: `${msg.origemMsgId.replace(/[^0-9a-z]/gi, '-')}`,
      buscar,
    });
    if (arquivo) {
      try {
        const guardado = await guardarArquivo(db, {
          nome: arquivo.nome,
          tipoDeclarado: arquivo.tipoMime,
          conteudo: arquivo.conteudo,
          extensoesAceitas: EXTENSOES_DE_ANEXO,
        });
        anexo = `arquivo:${guardado.arquivo_id}`;
      } catch (e) {
        // ⚠️ Guardar o anexo falhar NÃO derruba a mensagem. A legenda pode ser
        // tudo o que interessa ("almoço 32,90"), e perder o lançamento porque
        // a foto veio num formato inesperado seria trocar o essencial pelo
        // acessório. O log diz o que se perdeu.
        log.aviso('assistente', `anexo de ${msg.origemMsgId} não foi guardado: ${e.message}`);
      }

      if (ia.disponivel(cfg) && arquivo.tipoMime.startsWith('image/')) {
        const lido = await ia.lerImagem(arquivo.base64, arquivo.tipoMime, { texto: msg.texto });
        if (lido) {
          leitura = lido.leitura;
          leitor = 'ia';
          previa = lido.previa;
        }
      }
    }
  }

  const registro = await entrada.receber(db, {
    canal: 'telegram',
    origemMsgId: msg.origemMsgId,
    remetente: msg.remetente,
    tipo: msg.tipo,
    texto: msg.texto,
    leitura,
    leitor,
    anexo,
    hoje,
    previa,
    exigirConfirmacao: leitor === 'ia',
  });

  return { entrada: registro, resposta: redigirResposta(registro, { contas: await contasAtivas(db) }) };
}

// Caminho vinculado. Processa o arquivo fora da transação e persiste o
// anexo mais a prévia juntos, sob a chave de reenvio do conteúdo.
export async function prepararMensagemVinculada(db, msg, { buscar, permiteIA = false, ler = lerComprovante } = {}) {
  const arquivo = msg.fileId && await telegram.baixarBytes(msg.fileId, {
    nomeBase: 'comprovante', buscar, limite: telegram.LIMITE_ANEXO,
  });
  if (msg.fileId && !arquivo) {
    throw new ErroDeDominio('Não foi possível baixar o comprovante do Telegram.', { status: 503 });
  }
  return prepararPreviaVinculada(db, msg, arquivo, { permiteIA, ler });
}

export async function prepararPreviaVinculada(db, msg, arquivo, {
  canal = 'telegram', permiteIA = false, ler = lerComprovante, extensoes = EXTENSOES_DE_ANEXO,
  persistir = (gravar) => gravar(db),
} = {}) {
  const hoje = diaDaMensagem(msg.instante);
  const origemMsgId = identidadeDaMensagem(msg, arquivo, hoje);
  const buscarExistente = (b) => b.um(
    'select entrada_id from entrada_mensagens where canal = $1 and origem_msg_id = $2',
    [canal, origemMsgId],
  );
  const anterior = await buscarExistente(db);
  if (anterior) return persistir(async (destino) =>
    ({ ...await entrada.porId(destino, anterior.entrada_id), duplicada: true }));

  const leitura = arquivo ? await ler(arquivo, { permiteIA }) : null;
  return persistir((destino) => transacao(destino, async (b) => {
    await b.um("select pg_advisory_xact_lock(hashtextextended(current_schema() || ':' || $1, 0))", [canal + ':' + origemMsgId]);
    const repetida = await buscarExistente(b);
    if (repetida) return { ...await entrada.porId(b, repetida.entrada_id), duplicada: true };

    let anexo = '';
    if (arquivo && extensoes.has(arquivo.nome.slice(arquivo.nome.lastIndexOf('.')))) {
      const guardado = await guardarArquivo(b, {
        nome: arquivo.nome, tipoDeclarado: arquivo.tipoMime, conteudo: arquivo.conteudo,
        extensoesAceitas: extensoes,
      });
      anexo = 'arquivo:' + guardado.arquivo_id;
    }
    return entrada.receber(b, {
      canal, origemMsgId, remetente: msg.remetente, tipo: msg.tipo, texto: msg.texto, leitura: leitura?.leitura,
      previa: leitura?.previa ?? (arquivo && !leitura?.leitura
        ? { tipo: 'recibo', avisos: ['Complete os campos do comprovante no app.'] } : null),
      leitor: leitura?.leitor ?? 'regras', anexo, hoje, exigirConfirmacao: true,
    });
  }));
}

/** Contas que podem receber lançamento, para virarem botão no chat. */
async function contasAtivas(db) {
  return db.todos('select conta_id, nome from contas where arquivada = 0 order by nome limit 8');
}

/**
 * O texto que volta no chat.
 *
 * Ele mostra o que foi ENTENDIDO, campo a campo, e nunca só "ok". A diferença
 * importa: "✅ lançado" me faz confiar sem conferir, e o dia em que o parser
 * ler 2390 onde eu quis dizer 23,90 eu só descubro no fim do mês.
 */
const textoMarkdown = (valor) => String(valor ?? '').replace(/[\\_*`\[\]]/g, '\\$&');

export function redigirResposta(r, { contas = [] } = {}) {
  if (r.duplicada) return null; // reentrega do Telegram: silêncio é a resposta certa

  if (r.valor_centavos === null) {
    return {
      texto: [
        '🤔 Não achei o valor nessa mensagem.',
        '',
        'Tente assim: `Uber 23`, `mercado 145,90 no crédito`, `ontem 30 padaria`.',
        'Foto de comprovante também vale.',
      ].join('\n'),
      botoes: null,
    };
  }

  const linhas = [
    r.situacao === 'lancada' ? '✅ *Lançado*' : '📝 *Confere?*',
    '',
    `💰 ${formatarBRL(Math.abs(r.valor_centavos))}  ${r.valor_centavos > 0 ? '(entrada)' : '(saída)'}`,
    `📄 ${textoMarkdown(r.descricao)}`,
    `📅 ${dataBR(r.data_sugerida)}`,
    `🏷️ ${r.categoria_nome == null ? '_sem categoria_' : textoMarkdown(r.categoria_nome)}`,
    `🏦 ${r.conta_nome == null ? '_conta não definida_' : textoMarkdown(r.conta_nome)}`,
  ];
  if (r.parcelas > 1) linhas.push(`💳 ${r.parcelas}x`);
  if (r.leitor === 'ia') linhas.push('👁️ _lido da imagem_');

  if (r.situacao === 'lancada') {
    linhas.push('', '_Já está no app._');
    return { texto: linhas.join('\n'), botoes: null };
  }

  // Sem conta o lançamento não pode existir, e adivinhar erraria o saldo de
  // DUAS contas. Em vez de mandar abrir o app, a pergunta é feita aqui: é um
  // toque, e a conversa continua onde começou.
  if (!r.conta_id) {
    linhas.push('', '⚠️ De qual conta saiu?');
    return {
      texto: linhas.join('\n'),
      botoes: [
        ...teclado(contas.map((c) => ({ text: c.nome, callback_data: `cta:${r.entrada_id}:${c.conta_id}` }))),
        [{ text: '❌ Descartar', callback_data: `no:${r.entrada_id}` }],
      ],
    };
  }

  // Os botões são a confirmação. Sem eles, a resposta seria só um aviso e a
  // decisão continuaria a acontecer noutro lugar — que é exatamente o que a
  // caixa de entrada fazia, e o motivo de ela ter saído.
  return {
    texto: linhas.join('\n'),
    botoes: [[
      { text: '✅ Lançar', callback_data: `ok:${r.entrada_id}` },
      { text: '🏷️ Categoria', callback_data: `cat:${r.entrada_id}` },
      { text: '❌ Descartar', callback_data: `no:${r.entrada_id}` },
    ]],
  };
}

const dataBR = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');

/**
 * Teclado de escolha, montado a partir de uma lista.
 *
 * Duas colunas: o nome de categoria em português cabe mal em três, e um botão
 * com o texto cortado é um botão que se toca errado.
 */
function teclado(itens, { colunas = 2 } = {}) {
  const linhas = [];
  for (let i = 0; i < itens.length; i += colunas) linhas.push(itens.slice(i, i + colunas));
  return linhas;
}

/**
 * Trata o toque num botão. Devolve `{ texto, botoes }` para reescrever a
 * mensagem, ou `null` quando não há nada a fazer.
 */
export async function processarToque(db, msg) {
  const [acao, idBruto, extra] = String(msg.dados).split(':');
  const entradaId = Number(idBruto);
  if (!Number.isInteger(entradaId)) return null;

  const m = await entrada.porId(db, entradaId);
  if (!m) return { texto: '🤷 Não achei esta mensagem no banco.', botoes: null };

  // Uma mensagem já resolvida não volta atrás por um toque tardio: o botão
  // pode ter ficado numa conversa antiga e o dedo escorregar meses depois.
  if (m.situacao === 'lancada' && acao !== 'cat') {
    return { texto: `✅ *Já estava lançado*\n\n💰 ${formatarBRL(Math.abs(m.valor_centavos ?? 0))}\n📄 ${textoMarkdown(m.descricao)}`, botoes: null };
  }

  if (acao === 'no') {
    await entrada.descartar(db, entradaId);
    return { texto: `❌ *Descartado*\n\n_${textoMarkdown(m.texto)}_`, botoes: null };
  }

  if (acao === 'cat') {
    // As mais prováveis primeiro: o que eu já usei mais neste app. Uma lista
    // alfabética das 62 exigiria rolar o teclado inteiro para achar "Mercado".
    // ⚠️ `count(…)` volta STRING no Postgres (é `bigint`), e aqui ela é usada
    // só para ORDENAR — o `order by n desc` acontece no BANCO, onde `n` ainda
    // é número. O `::int` entra mesmo assim: sem ele, o dia em que alguém
    // comparar `c.n` em JS teria uma comparação de texto que ordena "9" acima
    // de "10".
    const sugestoes = await db.todos(
      `select c.categoria_id, c.nome, count(t.transacao_id)::int as n
         from categorias c
         left join transacoes t on t.categoria_id = c.categoria_id
        where c.arquivada = 0 and c.sistema = 0
          and c.tipo = $1
        group by c.categoria_id, c.nome
        order by n desc, c.nome
        limit 8`,
      [(m.valor_centavos ?? -1) > 0 ? 'receita' : 'despesa'],
    );

    return {
      texto: `🏷️ *Qual categoria?*\n\n💰 ${formatarBRL(Math.abs(m.valor_centavos ?? 0))} · ${textoMarkdown(m.descricao)}`,
      botoes: [
        ...teclado(sugestoes.map((c) => ({ text: c.nome, callback_data: `set:${entradaId}:${c.categoria_id}` }))),
        [{ text: '↩️ Voltar', callback_data: `ver:${entradaId}` }],
      ],
    };
  }

  if (acao === 'set') {
    const categoriaId = Number(extra);
    if (!Number.isInteger(categoriaId)) return null;
    const lancada = await entrada.confirmar(db, entradaId, { categoria_id: categoriaId });
    return { ...redigirResposta({ ...lancada, situacao: 'lancada' }), aprendeu: true };
  }

  // Escolher a conta NÃO lança: devolve a proposta completa, agora com a conta
  // preenchida, para eu conferir e confirmar. Lançar direto aqui tiraria de
  // mim a última olhada no valor.
  if (acao === 'cta') {
    const contaId = Number(extra);
    if (!Number.isInteger(contaId)) return null;
    await db.executar('update entrada_mensagens set conta_id = $1 where entrada_id = $2', [contaId, entradaId]);
    return redigirResposta(await entrada.porId(db, entradaId), { contas: await contasAtivas(db) });
  }

  if (acao === 'ver') return redigirResposta(m, { contas: await contasAtivas(db) });

  if (acao === 'ok') {
    const lancada = await entrada.confirmar(db, entradaId);
    return redigirResposta({ ...lancada, situacao: 'lancada' });
  }

  return null;
}

// ---------------------------------------------------------------------------
// O WEBHOOK — a porta pela qual o assistente volta (S.3, Fase S)
// ---------------------------------------------------------------------------

/**
 * ⛔ POR QUE O POLLING NÃO SERVE MAIS, e o que o substitui.
 *
 * `iniciarLaco` mantém uma conexão de saída aberta por 60 segundos esperando
 * mensagem. Isso exige um PROCESSO — e desde a Fase O o alvo é uma função, que
 * não existe entre invocações. O laço não foi trocado por preferência: ele
 * deixou de ser executável no lugar onde o produto roda.
 *
 * O que entra no lugar é `POST /api/telegram/webhook`, e ele carrega quatro
 * decisões que o laço não precisava tomar:
 *
 *   1. **autenticação própria.** É rota pública sem sessão. Quem autentica é o
 *      `secret_token` do Telegram, comparado em TEMPO CONSTANTE — a conferência
 *      mora na rota, junto das outras camadas de transporte;
 *   2. **idempotência por `update_id`**, reservada na transação do efeito. O Telegram
 *      reentrega tudo o que não for 2xx, e a plataforma pode invocar duas vezes
 *      a mesma entrega. Sem isto, uma reentrega vira lançamento duplicado;
 *   3. **remetente desconhecido é ignorado EM SILÊNCIO** — a mesma regra do
 *      laço, e pela mesma razão: responder "não autorizado" confirmaria a um
 *      estranho que o bot existe e está vivo;
 *   4. **nada vira lançamento sozinho.** Quem decide isso é `entrada.receber`,
 *      e ele já exigia valor, conta, categoria E confiança ≥ 80, com
 *      `assistente_lancar_direto` ligado. O webhook não afrouxa nada disso, e
 *      há portão medindo cada uma das quatro condições.
 *
 * ⛔ **`buscar` NÃO tem default aqui, e a ausência é a decisão.** Escrever
 * `buscar = globalThis.fetch` neste arquivo poria uma referência a `fetch`
 * dentro de `dominio/` — e o portão `DoD — só os módulos de integração chamam a
 * rede` reprova, com razão. O domínio REPASSA quem executa; quem tem o default
 * é `integracoes/telegram.mjs`, que é o único lugar onde a rede existe.
 * `undefined` atravessa e cai no default de lá, que é exatamente o desejado.
 *
 * ⚠️ **O tratamento de um update é COMPARTILHADO com o laço** (`tratarUpdate`).
 * Uma segunda implementação aqui divergiria da primeira na correção seguinte, e
 * este repositório já pagou por isso uma vez — quatro cópias da mesma função
 * `pedir`, achado C-13 da Fase R.
 */

/** O que um update virou. Espelha o CHECK de `telegram_updates.desfecho`. */
export const DESFECHOS = ['recebida', 'toque', 'ignorado', 'sem_interesse', 'erro'];

/**
 * Reserva o `update_id`. Devolve `true` se ele é NOVO.
 *
 * A reserva acontece antes do trabalho, dentro da MESMA transação: um `select` seguido
 * de `insert` teria janela entre os dois, e duas invocações concorrentes da
 * mesma entrega — que é justamente o caso a cobrir — passariam as duas.
 * `on conflict do nothing` resolve isso no banco, onde a chave primária já
 * decide quem chegou primeiro.
 */
async function reservarUpdate(db, updateId) {
  const r = await db.um(
    `insert into telegram_updates (update_id, desfecho, recebido_em)
     values ($1, 'recebida', $2)
     on conflict (update_id) do nothing
     returning update_id`,
    [updateId, agoraISO()],
  );
  return Boolean(r);
}

async function anotarDesfecho(db, updateId, desfecho, entradaId = null) {
  await db.executar(
    'update telegram_updates set desfecho = $1, entrada_id = $2 where update_id = $3',
    [desfecho, entradaId, updateId],
  );
}

/**
 * Trata UM update já traduzido e já autorizado. Compartilhado pelo laço e pelo
 * webhook — ver o aviso acima.
 *
 * Devolve `{ desfecho, entradaId }`. Ele fala com o Telegram (responder,
 * editar, confirmar toque) através de `buscar`, que é injetável.
 */
async function tratarUpdate(db, msg, { buscar } = {}) {
  if (msg.tipo === 'toque') {
    // O `answer` vem PRIMEIRO e sempre: enquanto ele não chega, o Telegram
    // deixa um relógio girando no botão. Mesmo que o tratamento abaixo falhe,
    // o botão já parou de "carregar".
    await telegram.confirmarToque(msg.callbackId, null, { buscar }).catch(() => {});
    const r = await processarToque(db, msg);
    if (r) await telegram.editarMensagem(msg.chatId, msg.messageId, r.texto, { botoes: r.botoes, buscar });
    log.info('assistente', `toque ${msg.dados} tratado`);
    return { desfecho: 'toque', entradaId: null };
  }

  const { entrada: registro, resposta } = await processar(db, msg, { buscar });
  const entradaId = registro.entrada_id ?? null;

  /**
   * ⛔ A partir daqui a MENSAGEM JÁ EXISTE no banco, e o que pode falhar é só a
   * conversa. Se `responder` lançar — token errado, Telegram fora do ar —, o
   * `catch` de `atenderWebhook` anotaria `desfecho: 'erro'` com `entrada_id`
   * NULO, e a trilha passaria a dizer que nada foi recebido.
   *
   * Isso não é detalhe de arrumação: `telegram_updates` existe para responder
   * "por que esta mensagem não apareceu?", e uma linha que diz `erro` sem
   * apontar para a pendência que nasceu manda quem investiga procurar no lugar
   * errado. Medido em 25/08/2026, na primeira entrega sintética contra o
   * preview: a pendência estava lá, e a trilha dizia `erro` com `entrada_id`
   * nulo.
   *
   * O id viaja PENDURADO no erro porque é a única coisa que atravessa um
   * `throw` sem mudar a forma de quem chama.
   */
  try {
    if (resposta) await telegram.responder(msg.chatId, resposta.texto, { botoes: resposta.botoes, buscar });
  } catch (e) {
    e.entradaId = entradaId;
    throw e;
  }

  log.info('assistente', `mensagem ${msg.origemMsgId} → ${registro.situacao}`);
  return { desfecho: 'recebida', entradaId };
}

/**
 * O corpo do webhook, já em objeto. Devolve `{ tratado, motivo, entradaId }`.
 *
 * ⛔ ELE NUNCA LANÇA POR CULPA DO CONTEÚDO, e isso é o contrato do Telegram do
 * avesso: qualquer resposta que não seja 2xx agenda reentrega com recuo, por
 * horas. Uma mensagem que o app não sabe tratar voltaria para sempre. O que
 * falha é ANOTADO (`desfecho = 'erro'`) e respondido com 200 — o operador vê no
 * log e na tabela, e o Telegram segue em frente.
 *
 * ⚠️ Falha de INFRAESTRUTURA é outra coisa e sobe: banco fora do ar merece a
 * reentrega, porque a mensagem de fato não foi recebida. A diferença é quem
 * consegue consertar esperando.
 */
export async function atenderWebhook(db, update, { buscar } = {}) {
  // Um encerramento da função ou falha de banco desfaz reserva e efeito juntos.
  // A PK bloqueia a entrega concorrente até o commit; conteúdo inválido continua
  // tendo desfecho terminal, sem reprocessar uma mensagem venenosa para sempre.
  return transacao(db, (b) => atenderWebhookTransacional(b, update, { buscar }));
}

async function atenderWebhookTransacional(db, update, { buscar } = {}) {
  const updateId = Number(update?.update_id);
  if (!Number.isInteger(updateId) || updateId <= 0) {
    // Sem `update_id` não há idempotência possível, e um corpo assim não veio
    // do Telegram. 200 mesmo assim: reentregar não vai fazê-lo nascer.
    log.aviso('assistente', 'update sem `update_id` — ignorado');
    return { tratado: false, motivo: 'sem update_id', entradaId: null };
  }

  if (!(await reservarUpdate(db, updateId))) {
    log.info('assistente', `update ${updateId} repetido — ignorado`);
    return { tratado: false, motivo: 'repetido', entradaId: null };
  }

  const msg = telegram.traduzir(update);
  if (!msg) {
    await anotarDesfecho(db, updateId, 'sem_interesse');
    return { tratado: false, motivo: 'sem interesse', entradaId: null };
  }

  /**
   * ⛔ O remetente, conferido contra `TELEGRAM_CHAT_ID`, e o silêncio é a
   * resposta.
   *
   * O token identifica o BOT, não o interlocutor: qualquer pessoa que descubra
   * o nome do bot pode escrever para ele. Sem esta linha, um estranho lança
   * despesa no banco do dono.
   *
   * ⚠️ E não se responde nada. "Não autorizado" confirmaria a um desconhecido
   * que o bot é de alguém e está ativo; o silêncio é indistinguível de um bot
   * morto, que é exatamente o que ele deve parecer.
   */
  const { chatId: chatPermitido } = telegram.credenciais();
  if (!chatPermitido || String(msg.remetente) !== String(chatPermitido)) {
    await anotarDesfecho(db, updateId, 'ignorado');
    log.aviso('assistente', `update ${updateId} ignorado: remetente não é o chat configurado`);
    return { tratado: false, motivo: 'remetente desconhecido', entradaId: null };
  }

  try {
    const r = await tratarUpdate(db, msg, { buscar });
    await anotarDesfecho(db, updateId, r.desfecho, r.entradaId);
    return { tratado: true, motivo: null, entradaId: r.entradaId };
  } catch (e) {
    // ⚠️ `e.entradaId` vem de `tratarUpdate` quando a mensagem JÁ virou
    // pendência e o que falhou foi a conversa. Sem ele, a trilha diria `erro`
    // sem apontar para o que de fato foi recebido — ver o bloco lá.
    await anotarDesfecho(db, updateId, 'erro', e.entradaId ?? null);
    log.erro('assistente', `falha ao tratar update ${updateId}: ${e.message}`);
    await telegram
      .responder(msg.chatId, '⚠️ Não consegui registrar. Confira a prévia no app e tente novamente.', { buscar, markdown: false })
      .catch(() => {});
    return { tratado: false, motivo: 'erro no tratamento', entradaId: null };
  }
}

// ---------------------------------------------------------------------------
// O laço
// ---------------------------------------------------------------------------

/**
 * Sobe o laço de long polling. Devolve `{ parar() }`.
 *
 * Erros NÃO derrubam o laço: sem internet, Telegram fora do ar ou token
 * trocado, ele espera e tenta de novo. Um assistente que morre na primeira
 * queda de wi-fi é um assistente que eu descubro estar morto uma semana
 * depois, quando faltarem lançamentos.
 */
export async function iniciarLaco(db, { aoErro = null } = {}) {
  const cfg = await entrada.configuracao(db);
  if (!cfg.ativo) return { parar() {}, rodando: false, motivo: 'desligado nas configurações' };
  if (!telegram.configurado()) {
    return { parar() {}, rodando: false, motivo: 'TELEGRAM_BOT_TOKEN ou TELEGRAM_CHAT_ID ausente no .env' };
  }

  const { chatId: chatPermitido } = telegram.credenciais();
  let vivo = true;
  const controle = new AbortController();

  (async () => {
    log.info('assistente', 'ligado — escutando o Telegram');
    while (vivo) {
      try {
        const updates = await telegram.receberAtualizacoes(await lerOffset(db), { sinal: controle.signal });
        for (const u of updates) {
          if (!vivo) break;
          await gravarOffset(db, u.update_id + 1);

          const msg = telegram.traduzir(u);
          if (!msg) continue;

          // Mensagem de quem não é o dono: ignorada em SILÊNCIO. Responder
          // "não autorizado" confirmaria a um estranho que o bot é de alguém e
          // está ativo; não responder é indistinguível de um bot morto.
          if (String(msg.remetente) !== String(chatPermitido)) {
            log.aviso('assistente', `mensagem ignorada: remetente ${msg.remetente} não é o chat configurado`);
            continue;
          }

          try {
            // ⛔ O MESMO `tratarUpdate` do webhook, e não uma segunda cópia.
            // Duas implementações do que fazer com um update divergiriam na
            // primeira correção — e o defeito apareceria só num dos dois
            // caminhos, que é a pior forma de ele existir.
            await tratarUpdate(db, msg);
          } catch (e) {
            log.erro('assistente', `falha ao processar ${msg.origemMsgId ?? msg.dados}: ${e.message}`);
            await telegram.responder(msg.chatId, '⚠️ Não consegui registrar. Confira a prévia no app e tente novamente.', { markdown: false }).catch(() => {});
          }
        }
      } catch (e) {
        if (!vivo) break;
        // `AbortError` no encerramento é esperado, não é falha.
        if (e.name !== 'AbortError') {
          log.erro('assistente', `laço: ${e.message}`);
          aoErro?.(e);
          await new Promise((r) => setTimeout(r, ESPERA_APOS_ERRO_MS));
        }
      }
    }
    log.info('assistente', 'laço encerrado');
  })();

  return {
    rodando: true,
    motivo: null,
    parar() {
      vivo = false;
      controle.abort();
    },
  };
}
