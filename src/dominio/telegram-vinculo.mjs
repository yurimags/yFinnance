import { createHash, createHmac, randomBytes } from 'node:crypto';
import { transacao } from '../core/banco.mjs';
import { configuracaoDeChaves } from '../core/chaves-dados.mjs';
import { formatarBRL } from '../core/money.mjs';
import * as bot from '../integracoes/telegram.mjs';
import { configComprovantes } from '../integracoes/ia-comprovantes.mjs';
import { abrirContaDoChat, titularDoChat } from './vinculo-chat.mjs';
import { ErroDeDominio } from './contas.mjs';
import {
  atenderTextoFinanceiro, chatFinanceiroDisponivel, consentimentoDoChat, marcarRespostaDoChat, mudarConsentimentoDoChat,
} from './chat-financeiro.mjs';
import { diaDaMensagem } from './comprovantes.mjs';
import * as entrada from './entrada.mjs';

/** O identificador estável do bot é a parte pública antes dos dois pontos no token. */
function prefixoDoBot() {
  const legado = String(process.env.TELEGRAM_LEGACY_BOT_ID ?? '').trim();
  const id = bot.credenciais().token?.split(':')[0];
  return !legado || id === legado ? '' : `${id}:`;
}

function hashConvite(convite) {
  return prefixoDoBot() + createHash('sha256').update(convite).digest('hex');
}

function hashChat(chatId) {
  const { indice } = configuracaoDeChaves({ obrigatoria: true });
  const prefixo = prefixoDoBot();
  return prefixo + createHmac('sha256', Buffer.from(indice, 'hex')).update('telegram:chat:' + prefixo + chatId).digest('hex');
}

export function chatDoBotAtual(indice) {
  return typeof indice === 'string' && /^[a-f0-9]{64}$/.test(indice.slice(-64))
    && indice.slice(0, -64) === prefixoDoBot();
}

export function habilitado(ctx) {
  const { token, bot: usuario } = bot.credenciais();
  return Boolean(ctx.registro && ctx.telegram?.segredoWebhook && token
    && /^[a-z][a-z0-9_]{4,31}$/i.test(usuario ?? '') && /^(\d+:)?$/.test(prefixoDoBot()));
}

/** Prefixo público usado pelo registro para distinguir o vínculo de cada bot. */
export function prefixoVinculoDoAmbiente(ctx) {
  return habilitado(ctx) ? prefixoDoBot() : null;
}

function precisaDePlus(ctx, plano = ctx.assinante?.plano) {
  // O plano gravado no registro continua valendo mesmo se o catálogo ficar indisponível.
  return plano !== 'plus' && (plano === 'basico' || Boolean(ctx.resolvedor || ctx.stripe?.precosPlus));
}

function exigirPlus(ctx) {
  if (precisaDePlus(ctx)) throw new ErroDeDominio('O vínculo com o Telegram está disponível no plano Plus.', { status: 402 });
}

async function titular(ctx, usuario) {
  if (!habilitado(ctx) || !ctx.tenant) throw new ErroDeDominio('Telegram indisponível', { status: 404 });
  return titularDoChat(ctx, usuario, 'Telegram');
}

async function travar(registro, chave) {
  await registro.um("select pg_advisory_xact_lock(hashtextextended('telegram:vinculo:' || $1, 0))", [String(chave)]);
}

export async function estadoDoVinculo(ctx, usuario) {
  if (precisaDePlus(ctx)) return { disponivel: false, exigePlus: true };
  if (!habilitado(ctx) || !usuario || !ctx.tenant) return { disponivel: false };
  const { assinanteId, usuarioId } = await titular(ctx, usuario);
  const r = await ctx.registro.um(
    'select chat_hash, permite_ia from telegram_vinculos where assinante_id = $1 and usuario_id = $2',
    [assinanteId, usuarioId],
  );
  const ia = configComprovantes();
  const vinculado = chatDoBotAtual(r?.chat_hash);
  return {
    disponivel: true, vinculado,
    iaDisponivel: Boolean(ia.chave && ia.modelo?.endsWith(':free')), iaAtiva: vinculado && Boolean(r?.permite_ia),
  };
}

export async function convidar(ctx, usuario) {
  exigirPlus(ctx);
  const { assinanteId, usuarioId } = await titular(ctx, usuario);
  const convite = randomBytes(24).toString('base64url');
  await transacao(ctx.registro, async (b) => {
    await travar(b, assinanteId);
    const existente = await b.um('select chat_hash from telegram_vinculos where assinante_id = $1', [assinanteId]);
    if (chatDoBotAtual(existente?.chat_hash)) {
      throw new ErroDeDominio('desvincule o chat atual antes de emitir outro convite', { status: 409 });
    }
    if (existente) await b.executar('delete from telegram_vinculos where assinante_id = $1', [assinanteId]);
    await b.executar(
      'insert into telegram_vinculos (assinante_id, usuario_id, geracao, convite_hash, expira_em) values ($1,$2,$3,$4,$5)',
      [assinanteId, usuarioId, randomBytes(12).toString('base64url'), hashConvite(convite), new Date(Date.now() + 300_000).toISOString()],
    );
  });
  return { url: 'https://t.me/' + bot.credenciais().bot + '?start=' + convite };
}

export async function desvincular(ctx, usuario) {
  const { assinanteId, usuarioId } = await titular(ctx, usuario);
  await transacao(ctx.registro, async (b) => {
    await travar(b, assinanteId);
    await b.executar(
      'delete from telegram_vinculos where assinante_id = $1 and usuario_id = $2',
      [assinanteId, usuarioId],
    );
  });
  return { vinculado: false };
}

async function aceitarConvite(ctx, convite, chat, host) {
  const { registro } = ctx;
  const conviteHash = hashConvite(convite);
  const alvo = await registro.um(
    `select v.assinante_id, v.usuario_id, v.expira_em, a.tenant, a.plano from telegram_vinculos v
       join assinantes a on a.assinante_id = v.assinante_id where v.convite_hash = $1`, [conviteHash],
  );
  if (!alvo || precisaDePlus(ctx, alvo.plano) || alvo.expira_em <= new Date().toISOString()
    || !await abrirContaDoChat(ctx, alvo, host)) return false;
  try {
    return await transacao(registro, async (b) => {
      await travar(b, alvo.assinante_id);
      const r = await b.um(`select v.expira_em, a.plano from telegram_vinculos v
        join assinantes a using (assinante_id) where v.convite_hash = $1`, [conviteHash]);
      if (!r || precisaDePlus(ctx, r.plano) || r.expira_em <= new Date().toISOString()) return false;
      const efeito = await b.executar(
        'update telegram_vinculos set chat_hash = $1, convite_hash = null, expira_em = null where convite_hash = $2',
        [chat, conviteHash],
      );
      return efeito.linhas === 1;
    });
  } catch (erro) {
    if (erro.code === '23505') return false;
    throw erro;
  }
}

export async function mudarIA(ctx, usuario, ativa) {
  exigirPlus(ctx);
  const { assinanteId, usuarioId } = await titular(ctx, usuario);
  const ia = configComprovantes();
  if (ativa && !(ia.chave && ia.modelo?.endsWith(':free'))) throw new ErroDeDominio('IA indisponível para este vínculo');
  await transacao(ctx.registro, async (b) => {
    await travar(b, assinanteId);
    const alvo = await b.um(
      'select chat_hash from telegram_vinculos where assinante_id = $1 and usuario_id = $2', [assinanteId, usuarioId],
    );
    if (!chatDoBotAtual(alvo?.chat_hash)) throw new ErroDeDominio('vincule o Telegram antes de configurar a IA');
    await b.executar(
      'update telegram_vinculos set permite_ia = $1 where assinante_id = $2 and usuario_id = $3',
      [ativa, assinanteId, usuarioId],
    );
  });
  return { ativa };
}

async function localizar(ctx, chat, host) {
  const r = await ctx.registro.um(
    `select v.usuario_id, v.geracao, v.permite_ia, a.tenant, a.plano from telegram_vinculos v
       join assinantes a on a.assinante_id = v.assinante_id where v.chat_hash = $1`, [chat],
  );
  const destino = r && !precisaDePlus(ctx, r.plano) ? await abrirContaDoChat(ctx, r, host) : null;
  if (!destino) return null;
  const { db, url } = destino;
  url.hash = '/lancamentos/conferir';
  return { db, geracao: r.geracao, permiteIA: r.permite_ia, plano: r.plano, url: url.toString() };
}

function botoesDaPrevia(m, vinculo) {
  const botoes = [[{ text: 'Revisar no yFinnance', url: vinculo.url }]];
  if (m.situacao === 'pendente' && m.previa?.tipo !== 'lote' && m.valor_centavos && m.conta_id && m.data_sugerida && m.descricao) {
    botoes.push([{ text: 'Confirmar lançamento', callback_data: 'c:' + m.entrada_id + ':' + vinculo.geracao }]);
  }
  return botoes;
}

function textoDaPrevia(m) {
  if (m.situacao === 'lancada') return 'Este comprovante já foi confirmado.';
  if (m.situacao === 'descartada') return 'Este comprovante já foi descartado.';
  if (m.previa?.tipo === 'lote') {
    const n = m.previa.itens.length;
    return n ? 'Prévia da fatura com ' + n + ' compra(s). Revise e confirme o lote no yFinnance.'
      : 'Fatura recebida. Abra o yFinnance para informar as compras.';
  }
  const valor = m.valor_centavos == null ? 'Valor a preencher' : formatarBRL(Number(m.valor_centavos));
  return ['Prévia' + (m.duplicada ? ' já registrada' : ''), valor,
    m.descricao || 'Descrição a preencher', m.data_sugerida || 'Data a preencher',
    m.conta_nome || 'Conta a escolher'].join('\n');
}

function escopoDoChat(chat, vinculo) {
  return { canal: 'telegram', chaveChat: chat, geracao: vinculo.geracao };
}

function botoesDeConsentimento(vinculo, consentiu = false) {
  return [[{
    text: consentiu ? 'Desativar chat com IA' : 'Autorizar chat com IA',
    callback_data: 'ia-chat:' + (consentiu ? '0:' : '1:') + vinculo.geracao,
  }]];
}

const AVISO_DO_CHAT = 'Autorize o processamento das suas mensagens de texto pelo OpenRouter para consultar seus dados pelo chat. A autorização pode ser alterada pelo /start.';

export async function atenderVinculado(ctx, update, { host, buscar, preparar }) {
  const msg = bot.traduzir(update);
  if (!msg?.chatPrivado || !Number.isSafeInteger(msg.chatId) || msg.tipo === 'audio') return;
  const chat = hashChat(msg.chatId);
  const opcoes = { buscar, markdown: false };
  const comando = /^\/start(?:\s+([A-Za-z0-9_-]{32}))?$/.exec(msg.texto ?? '');
  if (comando) {
    const aceito = comando[1] && await aceitarConvite(ctx, comando[1], chat, host);
    const vinculo = await localizar(ctx, chat, host);
    let texto = 'Gere um link de vínculo na sua conta do yFinnance.';
    let botoes;
    if (vinculo && comando[1] && !aceito) {
      texto = 'Este chat já está vinculado a uma conta yFinnance. Para trocar de conta, desvincule o chat na conta atual e gere um novo convite.';
    } else if (vinculo) {
      texto = 'Chat vinculado. Envie um texto, uma foto ou um PDF para revisar no yFinnance.';
      if (vinculo.plano === 'plus') {
        const consentiu = await consentimentoDoChat(vinculo.db, escopoDoChat(chat, vinculo));
        if (consentiu || chatFinanceiroDisponivel()) {
          botoes = botoesDeConsentimento(vinculo, consentiu);
          texto += '\n\n' + (consentiu ? 'Consultas em linguagem livre com IA estão ativadas.' : AVISO_DO_CHAT);
        }
      }
    }
    await bot.responder(msg.chatId, texto, { ...opcoes, botoes });
    return;
  }

  const vinculo = await localizar(ctx, chat, host);
  if (msg.tipo === 'toque') {
    await bot.confirmarToque(msg.callbackId, null, opcoes).catch(() => {});
    const escolhaDeIA = /^ia-chat:([01]):([A-Za-z0-9_-]{16})$/.exec(msg.dados);
    if (escolhaDeIA) {
      const [, escolha, geracao] = escolhaDeIA;
      if (vinculo?.plano !== 'plus' || geracao !== vinculo.geracao
        || !Number.isSafeInteger(msg.messageId) || msg.messageId <= 0) return;
      const consentiu = escolha === '1';
      const escopo = escopoDoChat(chat, vinculo);
      await mudarConsentimentoDoChat(vinculo.db, { ...escopo, ordem: msg.messageId }, consentiu);
      const atual = await localizar(ctx, chat, host);
      if (atual?.plano !== 'plus' || atual.geracao !== geracao
        || await consentimentoDoChat(atual.db, escopo) !== consentiu) return;
      const texto = consentiu
        ? 'Chat com IA autorizado. Faça uma pergunta sobre seus gastos. Use /start para desativar.'
        : 'Chat com IA desativado. Você pode alterar essa escolha pelo /start.';
      await bot.editarMensagem(msg.chatId, msg.messageId, texto, opcoes)
        .catch((e) => { if (!e.message.includes('message is not modified')) throw e; });
      return;
    }
    const [, id, geracao] = /^c:(\d{1,15}):([A-Za-z0-9_-]{16})$/.exec(msg.dados) ?? [];
    if (!vinculo || geracao !== vinculo.geracao) return;
    const m = await entrada.porId(vinculo.db, Number(id));
    if (!m || m.canal !== 'telegram' || m.remetente !== msg.remetente || m.previa?.tipo === 'lote') return;
    try {
      await entrada.confirmar(vinculo.db, Number(id));
    } catch (erro) {
      if (erro.status === 409) {
        const atual = await entrada.porId(vinculo.db, Number(id));
        await bot.editarMensagem(msg.chatId, msg.messageId, textoDaPrevia(atual), opcoes)
          .catch((e) => { if (!e.message.includes('message is not modified')) throw e; });
        return;
      }
      if (!(erro instanceof ErroDeDominio)) throw erro;
      await bot.responder(msg.chatId, 'Revise os dados no yFinnance antes de confirmar.', { ...opcoes, botoes: botoesDaPrevia(m, vinculo) });
      return;
    }
    await bot.editarMensagem(msg.chatId, msg.messageId, 'Lançamento confirmado no yFinnance.', opcoes);
    return;
  }

  if (!vinculo) return;
  if (msg.tipo === 'texto' && vinculo.plano === 'plus') {
    const ordem = update.message.message_id;
    if (!Number.isSafeInteger(ordem) || ordem <= 0) return;
    const escopo = escopoDoChat(chat, vinculo);
    const localizarAtual = async () => {
      const atual = await localizar(ctx, chat, host);
      return atual?.plano === 'plus' && atual.geracao === escopo.geracao ? atual : null;
    };
    const resposta = await atenderTextoFinanceiro(vinculo.db, {
      ...escopo, texto: msg.texto, dia: diaDaMensagem(msg.instante), ordem,
    }, { autorizar: async () => Boolean(await localizarAtual()) });
    if (resposta.tipo === 'ignorar') return;
    const atual = await localizarAtual();
    if (!atual) return;
    if (resposta.ordemConsentimento != null && !await consentimentoDoChat(atual.db, escopo, resposta.ordemConsentimento)) return;
    if (resposta.tipo !== 'lancamento') {
      const botoes = resposta.tipo === 'consentimento' ? botoesDeConsentimento(vinculo) : undefined;
      const texto = resposta.tipo === 'consentimento' ? AVISO_DO_CHAT : resposta.texto;
      if (texto) {
        await bot.responder(msg.chatId, texto, { ...opcoes, botoes });
        if (resposta.registrarEntrega) await marcarRespostaDoChat(atual.db, { ...escopo, ordem }, resposta.ordemConsentimento);
      }
      return;
    }
    if (typeof resposta.texto === 'string') msg.texto = resposta.texto;
  }
  if (msg.fileSize > bot.LIMITE_ANEXO) {
    await bot.responder(msg.chatId, 'Envie uma imagem ou um PDF de até 8 MB.', opcoes);
    return;
  }
  const previa = await preparar(vinculo.db, msg, { buscar, permiteIA: vinculo.permiteIA });
  const atual = await localizar(ctx, chat, host);
  if (atual?.geracao !== vinculo.geracao) return;
  await bot.responder(msg.chatId, textoDaPrevia(previa), { ...opcoes, botoes: botoesDaPrevia(previa, vinculo) });
}
