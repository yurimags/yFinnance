import { createHash, createHmac, randomBytes } from 'node:crypto';
import { transacao } from '../core/banco.mjs';
import { configuracaoDeChaves } from '../core/chaves-dados.mjs';
import { porTenant, temAcesso } from '../core/assinantes.mjs';
import { formatarBRL } from '../core/money.mjs';
import * as bot from '../integracoes/telegram.mjs';
import { configComprovantes } from '../integracoes/ia-comprovantes.mjs';
import * as auth from './auth.mjs';
import { ErroDeDominio } from './contas.mjs';
import * as entrada from './entrada.mjs';

const hashConvite = (s) => createHash('sha256').update(s).digest('hex');

function hashChat(chatId) {
  const { indice } = configuracaoDeChaves({ obrigatoria: true });
  return createHmac('sha256', Buffer.from(indice, 'hex')).update('telegram:chat:' + chatId).digest('hex');
}

export function habilitado(ctx) {
  const { token, bot: usuario } = bot.credenciais();
  return Boolean(ctx.registro && ctx.telegram?.segredoWebhook && token
    && /^[a-z][a-z0-9_]{4,31}$/i.test(usuario ?? ''));
}

async function titular(ctx, usuario) {
  if (!habilitado(ctx) || !ctx.tenant) throw new ErroDeDominio('Telegram indisponível', { status: 404 });
  const u = usuario?.sub && await auth.porId(ctx.db, usuario.sub);
  if (!u?.ativo) throw new ErroDeDominio('entre na sua conta para vincular o Telegram', { status: 401 });
  const assinante = await porTenant(ctx.registro, ctx.tenant);
  if (!assinante) throw new ErroDeDominio('assinante não encontrado', { status: 404 });
  return { assinanteId: assinante.assinante_id, usuarioId: u.usuario_id };
}

async function travar(registro, chave) {
  await registro.um("select pg_advisory_xact_lock(hashtextextended('telegram:vinculo:' || $1, 0))", [String(chave)]);
}

export async function estadoDoVinculo(ctx, usuario) {
  if (!habilitado(ctx) || !usuario || !ctx.tenant) return { disponivel: false };
  const { assinanteId, usuarioId } = await titular(ctx, usuario);
  const r = await ctx.registro.um(
    'select chat_hash, permite_ia from telegram_vinculos where assinante_id = $1 and usuario_id = $2',
    [assinanteId, usuarioId],
  );
  const ia = configComprovantes();
  return {
    disponivel: true, vinculado: Boolean(r?.chat_hash),
    iaDisponivel: Boolean(ia.chave && ia.modelo?.endsWith(':free')), iaAtiva: Boolean(r?.permite_ia),
  };
}

export async function convidar(ctx, usuario) {
  const { assinanteId, usuarioId } = await titular(ctx, usuario);
  const convite = randomBytes(24).toString('base64url');
  await transacao(ctx.registro, async (b) => {
    await travar(b, assinanteId);
    const existente = await b.um('select chat_hash from telegram_vinculos where assinante_id = $1', [assinanteId]);
    if (existente?.chat_hash) throw new ErroDeDominio('desvincule o chat atual antes de emitir outro convite', { status: 409 });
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
    await b.executar('delete from telegram_vinculos where assinante_id = $1 and usuario_id = $2', [assinanteId, usuarioId]);
  });
  return { vinculado: false };
}

async function aceitarConvite(registro, convite, chat) {
  const conviteHash = hashConvite(convite);
  const alvo = await registro.um('select assinante_id from telegram_vinculos where convite_hash = $1', [conviteHash]);
  if (!alvo) return false;
  try {
    return await transacao(registro, async (b) => {
      await travar(b, alvo.assinante_id);
      const r = await b.um('select expira_em from telegram_vinculos where convite_hash = $1', [conviteHash]);
      if (!r || r.expira_em <= new Date().toISOString()) return false;
      await b.executar(
        'update telegram_vinculos set chat_hash = $1, convite_hash = null, expira_em = null where assinante_id = $2',
        [chat, alvo.assinante_id],
      );
      return true;
    });
  } catch (erro) {
    if (erro.code === '23505') return false;
    throw erro;
  }
}

export async function mudarIA(ctx, usuario, ativa) {
  const { assinanteId, usuarioId } = await titular(ctx, usuario);
  const ia = configComprovantes();
  if (ativa && !(ia.chave && ia.modelo?.endsWith(':free'))) throw new ErroDeDominio('IA indisponível para este vínculo');
  await transacao(ctx.registro, async (b) => {
    await travar(b, assinanteId);
    const efeito = await b.executar(
      'update telegram_vinculos set permite_ia = $1 where assinante_id = $2 and usuario_id = $3 and chat_hash is not null',
      [ativa, assinanteId, usuarioId],
    );
    if (!efeito.linhas) throw new ErroDeDominio('vincule o Telegram antes de configurar a IA');
  });
  return { ativa };
}

async function localizar(ctx, chat, host) {
  const r = await ctx.registro.um(
    `select v.usuario_id, v.geracao, v.permite_ia, a.tenant from telegram_vinculos v
       join assinantes a on a.assinante_id = v.assinante_id where v.chat_hash = $1`, [chat],
  );
  if (!r || (!ctx.resolvedor && r.tenant !== ctx.tenant)) return null;
  const resolvido = ctx.resolvedor ? await ctx.resolvedor.resolverTelegram(r.tenant) : null;
  if (ctx.resolvedor && !temAcesso(resolvido?.assinante)) return null;
  const db = resolvido?.preparado.db ?? ctx.db;
  if (!(await auth.porId(db, r.usuario_id))?.ativo) return null;
  const origem = ctx.resolvedor?.origemCadastro
    ?? 'https://' + (ctx.resolvedor?.dominio ? r.tenant + '.' + ctx.resolvedor.dominio : host);
  const url = new URL(origem);
  if (ctx.resolvedor?.origemCadastro) url.searchParams.set('conta', r.tenant);
  url.hash = '/lancamentos/conferir';
  return { db, geracao: r.geracao, permiteIA: r.permite_ia, url: url.toString() };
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

export async function atenderVinculado(ctx, update, { host, buscar, preparar }) {
  const msg = bot.traduzir(update);
  if (!msg?.chatPrivado || !Number.isSafeInteger(msg.chatId) || msg.tipo === 'audio') return;
  const chat = hashChat(msg.chatId);
  const opcoes = { buscar, markdown: false };
  const comando = /^\/start(?:\s+([A-Za-z0-9_-]{32}))?$/.exec(msg.texto ?? '');
  if (comando) {
    const aceito = comando[1] && await aceitarConvite(ctx.registro, comando[1], chat);
    const vinculo = await localizar(ctx, chat, host);
    const texto = aceito || vinculo ? 'Chat vinculado. Envie um texto, uma foto ou um PDF para revisar no yFinnance.'
      : 'Gere um link de vínculo na sua conta do yFinnance.';
    await bot.responder(msg.chatId, texto, opcoes);
    return;
  }

  const vinculo = await localizar(ctx, chat, host);
  if (msg.tipo === 'toque') {
    await bot.confirmarToque(msg.callbackId, null, opcoes).catch(() => {});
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
  if (msg.fileSize > bot.LIMITE_ANEXO) {
    await bot.responder(msg.chatId, 'Envie uma imagem ou um PDF de até 8 MB.', opcoes);
    return;
  }
  const previa = await preparar(vinculo.db, msg, { buscar, permiteIA: vinculo.permiteIA });
  const atual = await localizar(ctx, chat, host);
  if (atual?.geracao !== vinculo.geracao) return;
  await bot.responder(msg.chatId, textoDaPrevia(previa), { ...opcoes, botoes: botoesDaPrevia(previa, vinculo) });
}
