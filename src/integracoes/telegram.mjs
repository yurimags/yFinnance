/**
 * telegram.mjs — cliente da Bot API. Só transporte.
 *
 * Nada de regra de negócio aqui: este arquivo sabe falar Telegram e mais nada.
 * Quem decide o que fazer com a mensagem é `dominio/assistente.mjs`. A
 * separação é o que permite trocar o canal (WhatsApp, e-mail, o que for) sem
 * tocar em uma linha do que vira lançamento.
 *
 * ## ⛔ O LONG POLLING DEIXOU DE SER A ÚNICA FORMA, e a razão mudou de lado
 *
 * O parágrafo original dizia: *"o WhatsApp exigiria um WEBHOOK com URL pública,
 * isto é, expor este app, que escuta só em 127.0.0.1"*. Aquilo era verdade
 * enquanto o app era local. Não é mais: desde a Fase O ele É uma URL pública,
 * e uma função serverless **não pode** manter uma conexão de saída aberta por
 * 60 segundos esperando mensagem — não há processo entre invocações.
 *
 * Então o polling não foi trocado por gosto: ele parou de ser possível. O que
 * o substitui é `POST /api/telegram/webhook`, com autenticação própria
 * (`secret_token`), idempotência por `update_id` e nenhuma sessão.
 *
 * ⚠️ `receberAtualizacoes` CONTINUA aqui, e não é resíduo: `servidor-hospedado.mjs`
 * é um processo de verdade e pode fazer polling. Os dois caminhos entram no
 * mesmo `traduzir` e no mesmo domínio, e é isso que os mantém equivalentes.
 *
 * ## ⛔ O `fetch` ENTRA POR PARÂMETRO (restrição 2)
 *
 * Nenhum teste toca a rede real. `buscar` tem `globalThis.fetch` como default,
 * exatamente como `integracoes/stripe.mjs` faz — a fronteira é o único lugar
 * onde a rede existe, e ela recebe quem a executa de fora.
 *
 * Zero dependência: `fetch` e `FormData` são nativos no Node 22.
 */
import path from 'node:path';
import process from 'node:process';

const BASE = 'https://api.telegram.org';
export const LIMITE_ANEXO = 8 * 1024 * 1024;
const TEMPO_LIMITE_MS = 70_000; // long poll de 60 s + folga

export function credenciais() {
  return {
    token: process.env.TELEGRAM_BOT_TOKEN?.trim() || null,
    bot: process.env.TELEGRAM_BOT_USERNAME?.trim() || null,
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

async function chamar(metodo, corpo = null, { sinal = null, buscar = globalThis.fetch } = {}) {
  const { token } = credenciais();
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN ausente no .env');

  // A URL contém o token e pode incluir file_id. Nem o erro original de rede
  // nem o texto livre da Bot API podem chegar aos logs do webhook ou do laço.
  const operacao = metodo.split('?')[0];
  let resposta;
  try {
    resposta = await buscar(`${BASE}/bot${token}/${metodo}`, {
      method: corpo ? 'POST' : 'GET',
      signal: sinal ?? AbortSignal.timeout(8000),
      redirect: 'error',
      headers: corpo ? { 'content-type': 'application/json' } : {},
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
  } catch (erro) {
    const tempo = erro?.name === 'TimeoutError';
    throw new Error(`Telegram ${operacao}: ${tempo ? 'tempo esgotado' : 'falha de transporte'}`);
  }

  const dados = await resposta.json().catch(() => null);
  if (!resposta.ok || dados?.ok !== true) {
    // Uma reentrega pode repetir a edição que já removeu os botões.
    if (operacao === 'editMessageText' && resposta.status === 400 && dados?.ok === false
      && /^Bad Request: message is not modified(?:$|:)/i.test(dados.description)) return true;
    throw new Error(`Telegram ${operacao}: HTTP ${resposta.status}`);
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
export async function receberAtualizacoes(offset, { sinal = null, buscar = globalThis.fetch } = {}) {
  // O cancelamento do laço não substitui o limite de espera da rede.
  const limite = AbortSignal.timeout(TEMPO_LIMITE_MS);
  const prazo = sinal ? AbortSignal.any([sinal, limite]) : limite;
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
  }, { sinal: prazo, buscar });
}

export async function responder(chatId, texto, { markdown = true, botoes = null, buscar = globalThis.fetch } = {}) {
  return chamar('sendMessage', {
    chat_id: chatId,
    text: texto,
    parse_mode: markdown ? 'Markdown' : undefined,
    disable_web_page_preview: true,
    reply_markup: botoes ? { inline_keyboard: botoes } : undefined,
  }, { buscar });
}

/**
 * Reescreve uma mensagem já enviada.
 *
 * É o que faz a confirmação parecer uma conversa e não um mural: o "confirmar?"
 * VIRA "lançado", no lugar onde estava, em vez de empilhar uma segunda
 * mensagem. Também é o que apaga os botões — sem isso, tocar de novo no
 * "Confirmar" de uma mensagem antiga tentaria lançar duas vezes.
 */
export async function editarMensagem(chatId, messageId, texto, { markdown = true, botoes = null, buscar = globalThis.fetch } = {}) {
  return chamar('editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text: texto,
    parse_mode: markdown ? 'Markdown' : undefined,
    disable_web_page_preview: true,
    reply_markup: botoes ? { inline_keyboard: botoes } : { inline_keyboard: [] },
  }, { buscar });
}

/**
 * Responde ao toque no botão.
 *
 * OBRIGATÓRIO, mesmo sem texto: enquanto o Telegram não recebe este `answer`,
 * o cliente mostra um relógio girando no botão por até 30 s. É a diferença
 * entre "travou" e "funcionou" na percepção de quem tocou.
 */
export async function confirmarToque(callbackId, texto = null, { buscar = globalThis.fetch } = {}) {
  return chamar('answerCallbackQuery', { callback_query_id: callbackId, text: texto ?? undefined }, { buscar });
}

/**
 * ⛔ Baixa os bytes de um arquivo e NÃO TOCA EM DISCO.
 *
 * ## Por que ela substituiu `baixarArquivo` no caminho hospedado
 *
 * A versão antiga escrevia em `destinoDir` e devolvia um `caminho`. Isso era
 * correto quando o app rodava na máquina do dono, com volume; numa função
 * serverless não há disco entre requisições — o arquivo escrito some junto com
 * a instância, e o `anexo` gravado em `entrada_mensagens` viraria o nome de um
 * arquivo que não existe em lugar nenhum.
 *
 * O comentário que ela carregava — *"o arquivo vai para o DISCO, não para o
 * banco: um .db que engorda com JPEG estraga o backup de 24 h"* — era uma razão
 * de SQLite, onde o backup copiava o arquivo inteiro. Em Postgres o resguardo é
 * `pg_dump --schema`, e os bytes no `bytea` do schema do assinante trazem de
 * graça o isolamento, o backup e o expurgo por `drop schema` (ver o cabeçalho
 * de `tenant/003-arquivos-importados.sql`).
 *
 * Devolve `{ nome, bytes, conteudo, base64, tipoMime }` ou `null` se falhar —
 * falha ao baixar anexo não pode derrubar o recebimento da mensagem, porque a
 * legenda dela pode ser tudo o que interessa.
 *
 * ⚠️ `conteudo` é `Buffer`, e `base64` existe só para a IA, que recebe imagem
 * assim. Duas formas dos mesmos bytes é desperdício aceito aqui: a alternativa
 * seria a chamada de IA reconverter, e a conversão ficaria longe de quem sabe
 * o tipo do arquivo.
 */
export async function baixarBytes(fileId, { nomeBase = 'anexo', buscar = globalThis.fetch, limite = Infinity } = {}) {
  try {
    const { token } = credenciais();
    const info = await chamar(`getFile?file_id=${encodeURIComponent(fileId)}`, null, { buscar });
    if (!info?.file_path || Number(info.file_size) > limite) return null;

    const resposta = await buscar(`${BASE}/file/bot${token}/${info.file_path}`, {
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    });
    if (!resposta.ok) return null;

    let conteudo;
    if (Number.isFinite(limite) && resposta.body?.getReader) {
      const leitor = resposta.body.getReader();
      const blocos = [];
      let bytes = 0;
      try {
        while (true) {
          const { done, value } = await leitor.read();
          if (done) break;
          bytes += value.byteLength;
          if (bytes > limite) {
            await leitor.cancel();
            return null;
          }
          blocos.push(value);
        }
        conteudo = Buffer.concat(blocos, bytes);
      } finally {
        leitor.releaseLock();
      }
    } else {
      conteudo = Buffer.from(await resposta.arrayBuffer());
      if (conteudo.length > limite) return null;
    }
    /**
     * A extensão vem do CAMINHO devolvido pelo Telegram, e é saneada.
     *
     * ⚠️ Ela continua sendo saneada mesmo sem sistema de arquivos por baixo, e
     * a razão mudou de lugar: o nome vai para `arquivos_importados.nome` e para
     * a tela. Um `../` ali não faz traversal nenhum hoje — mas o dia em que
     * alguém escrever esse nome em disco (uma exportação, um anexo de e-mail) é
     * o dia em que faria, e a barreira estaria a três arquivos de distância.
     */
    const ext = (path.extname(info.file_path).toLowerCase().match(/^\.[a-z0-9]{1,5}$/) ?? ['.bin'])[0];
    const nome = `${String(nomeBase).replace(/[^0-9a-z._-]/gi, '-').slice(0, 200)}${ext}`;

    return { nome, bytes: conteudo.length, conteudo, base64: conteudo.toString('base64'), tipoMime: mime(ext) };
  } catch {
    return null;
  }
}

function mime(ext) {
  return {
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
    '.webp': 'image/webp', '.gif': 'image/gif', '.pdf': 'application/pdf',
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
      chatPrivado: cb.message?.chat?.type === 'private' && cb.from?.id === cb.message?.chat?.id,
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
    chatPrivado: m.chat?.type === 'private' && m.from?.id === m.chat?.id && !m.from?.is_bot,
    instante: m.date,
    texto: (m.text ?? m.caption ?? '').trim(),
  };

  if (m.photo?.length) {
    // A última é a de maior resolução — e resolução importa: nota fiscal
    // fotografada de longe fica ilegível na miniatura.
    const foto = m.photo.at(-1);
    return { ...base, tipo: 'foto', fileId: foto.file_id, fileSize: foto.file_size };
  }
  if (m.voice) return { ...base, tipo: 'audio', fileId: m.voice.file_id };
  if (m.audio) return { ...base, tipo: 'audio', fileId: m.audio.file_id };
  if (m.document) return { ...base, tipo: 'documento', fileId: m.document.file_id, fileSize: m.document.file_size };
  if (base.texto) return { ...base, tipo: 'texto', fileId: null };

  return null;
}
