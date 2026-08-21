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
import fs from 'node:fs';
import path from 'node:path';
import { agoraISO, hojeISO } from '../core/datas.mjs';
import { formatarBRL } from '../core/money.mjs';
import * as telegram from '../integracoes/telegram.mjs';
import * as ia from '../integracoes/ia.mjs';
import * as entrada from './entrada.mjs';
import * as log from '../core/log.mjs';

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
export async function processar(db, msg, { dirAnexos, hoje = hojeISO() } = {}) {
  const cfg = await entrada.configuracao(db);

  let leitura = '';
  let leitor = 'regras';
  let anexo = '';

  if (msg.fileId && (msg.tipo === 'foto' || msg.tipo === 'documento')) {
    fs.mkdirSync(dirAnexos, { recursive: true });
    const arquivo = await telegram.baixarArquivo(msg.fileId, dirAnexos, {
      nomeBase: `${msg.origemMsgId.replace(/[^0-9a-z]/gi, '-')}`,
    });
    if (arquivo) {
      anexo = path.basename(arquivo.caminho);
      if (ia.disponivel(cfg) && arquivo.tipoMime.startsWith('image/')) {
        const lido = await ia.lerImagem(arquivo.base64, arquivo.tipoMime, { texto: msg.texto });
        if (lido) {
          leitura = lido.leitura;
          leitor = 'ia';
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
  });

  return { entrada: registro, resposta: redigirResposta(registro, { contas: await contasAtivas(db) }) };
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
    `📄 ${r.descricao}`,
    `📅 ${dataBR(r.data_sugerida)}`,
    `🏷️ ${r.categoria_nome ?? '_sem categoria_'}`,
    `🏦 ${r.conta_nome ?? '_conta não definida_'}`,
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
    return { texto: `✅ *Já estava lançado*\n\n💰 ${formatarBRL(Math.abs(m.valor_centavos ?? 0))}\n📄 ${m.descricao}`, botoes: null };
  }

  if (acao === 'no') {
    await entrada.descartar(db, entradaId);
    return { texto: `❌ *Descartado*\n\n_${m.texto}_`, botoes: null };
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
      texto: `🏷️ *Qual categoria?*\n\n💰 ${formatarBRL(Math.abs(m.valor_centavos ?? 0))} · ${m.descricao}`,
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
export async function iniciarLaco(db, { dirAnexos, aoErro = null } = {}) {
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
            if (msg.tipo === 'toque') {
              // O `answer` vem PRIMEIRO e sempre: enquanto ele não chega, o
              // Telegram deixa um relógio girando no botão. Mesmo que o
              // tratamento abaixo falhe, o botão já parou de "carregar".
              await telegram.confirmarToque(msg.callbackId).catch(() => {});
              const r = await processarToque(db, msg);
              if (r) await telegram.editarMensagem(msg.chatId, msg.messageId, r.texto, { botoes: r.botoes });
              log.info('assistente', `toque ${msg.dados} tratado`);
              continue;
            }

            const { entrada: registro, resposta } = await processar(db, msg, { dirAnexos });
            if (resposta) await telegram.responder(msg.chatId, resposta.texto, { botoes: resposta.botoes });
            log.info('assistente', `mensagem ${msg.origemMsgId} → ${registro.situacao}`);
          } catch (e) {
            log.erro('assistente', `falha ao processar ${msg.origemMsgId ?? msg.dados}: ${e.message}`);
            await telegram.responder(msg.chatId, `⚠️ Não consegui registrar: ${e.message}`).catch(() => {});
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
