/**
 * telegram.mjs — cliente da Bot API. Só transporte.
 *
 * Nada de regra de negócio aqui: este arquivo sabe falar Telegram e mais nada.
 * Quem decide o que fazer com a mensagem é `dominio/assistente.mjs`. A
 * separação é o que permite trocar o canal (WhatsApp, e-mail, o que for) sem
 * tocar em uma linha do que vira lançamento.
 *
 * Por que Telegram e não WhatsApp: o WhatsApp Cloud API exige conta Meta
 * Business verificada, número dedicado e um WEBHOOK com URL pública — isto é,
 * exigiria expor este app, que escuta só em 127.0.0.1 por decisão de segurança
 * (restrição 2.2). O Telegram funciona por LONG POLLING: o app abre uma
 * conexão de SAÍDA e espera. Nenhuma porta é aberta, nenhum túnel, nenhum
 * endereço público. É a única forma de ter bot sem desmontar a restrição.
 *
 * Zero dependência: `fetch` e `FormData` são nativos no Node 22.
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const BASE = 'https://api.telegram.org';
const TEMPO_LIMITE_MS = 70_000; // long poll de 60 s + folga

export function credenciais() {
  return {
    token: process.env.TELEGRAM_BOT_TOKEN?.trim() || null,
    // Quem pode falar com o bot. Sem isto, qualquer pessoa que descubra o nome
    // do bot lança despesa no MEU banco — o token identifica o bot, não o
    // interlocutor.
    chatId: process.env.TELEGRAM_CHAT_ID?.trim() || null,
  };
}

export function configurado() {
  const c = credenciais();
  return Boolean(c.token && c.chatId);
}

async function chamar(metodo, corpo = null, { sinal = null } = {}) {
  const { token } = credenciais();
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN ausente no .env');

  const resposta = await fetch(`${BASE}/bot${token}/${metodo}`, {
    method: corpo ? 'POST' : 'GET',
    signal: sinal,
    headers: corpo ? { 'content-type': 'application/json' } : {},
    body: corpo ? JSON.stringify(corpo) : undefined,
  });

  const dados = await resposta.json().catch(() => null);
  if (!dados?.ok) {
    // A mensagem do Telegram é útil ("chat not found", "unauthorized") e vai
    // inteira para o log: um erro de configuração que aparece como "falhou" faz
    // perder meia hora.
    throw new Error(`Telegram ${metodo}: ${dados?.description ?? `HTTP ${resposta.status}`}`);
  }
  return dados.result;
}

/**
 * Long polling.
 *
 * `timeout: 60` é o que faz isto NÃO ser uma consulta em laço: a conexão fica
 * aberta e o Telegram responde quando houver mensagem, ou vazio ao fim do
 * minuto. Um `getUpdates` sem timeout, num `setInterval`, seria uma requisição
 * por segundo sem nenhum ganho.
 *
 * `offset` é o ack: mandar `ultimo + 1` confirma tudo até ali. Sem isso o
 * Telegram reentrega as mesmas mensagens para sempre.
 */
export async function receberAtualizacoes(offset, { sinal = null } = {}) {
  return chamar('getUpdates', {
    offset: Number(offset) > 0 ? Number(offset) : undefined,
    timeout: 60,
    // `edited_message` de fora: editar a mensagem depois de ela ter virado
    // lançamento não pode gerar um segundo lançamento, e tratar edição como
    // correção exigiria decidir o que fazer com o que já foi lançado.
    //
    // `callback_query` entra porque a confirmação acontece NO CHAT, por botão
    // na própria mensagem: sem ele, o toque no botão não chega aqui.
    allowed_updates: ['message', 'callback_query'],
  }, { sinal: sinal ?? AbortSignal.timeout(TEMPO_LIMITE_MS) });
}

export async function responder(chatId, texto, { markdown = true, botoes = null } = {}) {
  return chamar('sendMessage', {
    chat_id: chatId,
    text: texto,
    parse_mode: markdown ? 'Markdown' : undefined,
    disable_web_page_preview: true,
    reply_markup: botoes ? { inline_keyboard: botoes } : undefined,
  });
}

/**
 * Reescreve uma mensagem já enviada.
 *
 * É o que faz a confirmação parecer uma conversa e não um mural: o "confirmar?"
 * VIRA "lançado", no lugar onde estava, em vez de empilhar uma segunda
 * mensagem. Também é o que apaga os botões — sem isso, tocar de novo no
 * "Confirmar" de uma mensagem antiga tentaria lançar duas vezes.
 */
export async function editarMensagem(chatId, messageId, texto, { markdown = true, botoes = null } = {}) {
  return chamar('editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text: texto,
    parse_mode: markdown ? 'Markdown' : undefined,
    disable_web_page_preview: true,
    reply_markup: botoes ? { inline_keyboard: botoes } : { inline_keyboard: [] },
  });
}

/**
 * Responde ao toque no botão.
 *
 * OBRIGATÓRIO, mesmo sem texto: enquanto o Telegram não recebe este `answer`,
 * o cliente mostra um relógio girando no botão por até 30 s. É a diferença
 * entre "travou" e "funcionou" na percepção de quem tocou.
 */
export async function confirmarToque(callbackId, texto = null) {
  return chamar('answerCallbackQuery', { callback_query_id: callbackId, text: texto ?? undefined });
}

/**
 * Baixa um arquivo (foto/áudio) para `destino`.
 *
 * O arquivo vai para o DISCO, não para o banco: um .db que engorda com JPEG
 * estraga o backup automático de 24 h, que copia o arquivo inteiro.
 *
 * Devolve `{ caminho, bytes, tipoMime }` ou `null` se falhar — falha ao baixar
 * anexo não pode derrubar o recebimento da mensagem.
 */
export async function baixarArquivo(fileId, destinoDir, { nomeBase = 'anexo' } = {}) {
  try {
    const { token } = credenciais();
    const info = await chamar(`getFile?file_id=${encodeURIComponent(fileId)}`);
    if (!info?.file_path) return null;

    const resposta = await fetch(`${BASE}/file/bot${token}/${info.file_path}`, {
      signal: AbortSignal.timeout(TEMPO_LIMITE_MS),
    });
    if (!resposta.ok) return null;

    const bytes = Buffer.from(await resposta.arrayBuffer());
    // A extensão vem do CAMINHO devolvido pelo Telegram, e é saneada: ela é
    // dado de fora, e concatenar dado de fora num caminho de arquivo é como se
    // escreve um path traversal sem querer.
    const ext = (path.extname(info.file_path).toLowerCase().match(/^\.[a-z0-9]{1,5}$/) ?? ['.bin'])[0];
    const nome = `${nomeBase}${ext}`;
    const caminho = path.join(destinoDir, nome);
    fs.writeFileSync(caminho, bytes);

    return { caminho, nome, bytes: bytes.length, base64: bytes.toString('base64'), tipoMime: mime(ext) };
  } catch {
    return null;
  }
}

function mime(ext) {
  return {
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
    '.webp': 'image/webp', '.gif': 'image/gif',
  }[ext] ?? 'application/octet-stream';
}

/**
 * Traduz um `update` do Telegram para a forma que o domínio entende.
 *
 * Devolve `null` para o que não interessa (entrar/sair do grupo, enquete,
 * mensagem de serviço). É aqui, e só aqui, que o vocabulário do Telegram
 * termina.
 */
export function traduzir(update) {
  // Toque em botão. Vem antes da mensagem porque um `callback_query` TAMBÉM
  // carrega a mensagem em que o botão estava — tratar a mensagem primeiro
  // faria cada toque reprocessar a proposta como se fosse texto novo.
  const cb = update?.callback_query;
  if (cb) {
    return {
      updateId: update.update_id,
      tipo: 'toque',
      callbackId: cb.id,
      dados: String(cb.data ?? ''),
      remetente: String(cb.message?.chat?.id ?? cb.from?.id ?? ''),
      chatId: cb.message?.chat?.id,
      messageId: cb.message?.message_id,
    };
  }

  const m = update?.message;
  if (!m) return null;

  const remetente = String(m.chat?.id ?? m.from?.id ?? '');
  const base = {
    updateId: update.update_id,
    // `chat.id:message_id` e não só `message_id`: o id da mensagem é único por
    // CHAT, não globalmente. Com dois chats, dois lançamentos diferentes
    // colidiriam no índice de dedupe e o segundo sumiria em silêncio.
    origemMsgId: `${remetente}:${m.message_id}`,
    remetente,
    chatId: m.chat?.id,
    texto: (m.text ?? m.caption ?? '').trim(),
  };

  if (m.photo?.length) {
    // A última é a de maior resolução — e resolução importa: nota fiscal
    // fotografada de longe fica ilegível na miniatura.
    return { ...base, tipo: 'foto', fileId: m.photo[m.photo.length - 1].file_id };
  }
  if (m.voice) return { ...base, tipo: 'audio', fileId: m.voice.file_id };
  if (m.audio) return { ...base, tipo: 'audio', fileId: m.audio.file_id };
  if (m.document) return { ...base, tipo: 'documento', fileId: m.document.file_id };
  if (base.texto) return { ...base, tipo: 'texto', fileId: null };

  return null;
}
