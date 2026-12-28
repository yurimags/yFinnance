import { createHash, createHmac, randomBytes } from 'node:crypto';
import { transacao } from '../core/banco.mjs';
import { configuracaoDeChaves } from '../core/chaves-dados.mjs';
import { mensagensDoChat, textoDaPrevia } from './mensagens-chat.mjs';
import * as bot from '../integracoes/telegram.mjs';
import { configComprovantes } from '../integracoes/ia-comprovantes.mjs';
import { abrirContaDoChat, titularDoChat } from './vinculo-chat.mjs';
import { ErroDeDominio } from './contas.mjs';
import { assistenteDoChatAtivo, mudarEstadoDoAssistenteDoChat } from './contexto-chat-financeiro.mjs';
import {
  atenderTextoFinanceiro, chatFinanceiroDisponivel, chatFinanceiroHabilitado, consentimentoDoChat,
  comandoLancamento, marcarRespostaDoChat, mudarConsentimentoDoChat, perguntaDoMesAtual, podePrepararPrevia, totalDoMesNoChat,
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
  const exigePlus = precisaDePlus(ctx);
  const indisponivel = exigePlus ? { disponivel: false, exigePlus } : { disponivel: false };
  if (!habilitado(ctx) || !usuario || !ctx.tenant) return indisponivel;
  const { assinanteId, usuarioId } = await titular(ctx, usuario);
  const r = await ctx.registro.um(
    'select chat_hash, geracao, permite_ia from telegram_vinculos where assinante_id = $1 and usuario_id = $2',
    [assinanteId, usuarioId],
  );
  const vinculado = chatDoBotAtual(r?.chat_hash);
  const iaAtiva = vinculado && Boolean(r?.permite_ia);
  if (exigePlus) return vinculado ? { ...indisponivel, vinculado, iaAtiva } : indisponivel;
  const ia = configComprovantes();
  const plus = ctx.assinante?.plano === 'plus';
  const conversaIA = {
    disponivel: plus && chatFinanceiroDisponivel(),
    autorizada: vinculado && plus && await consentimentoDoChat(ctx.db, {
      canal: 'telegram', chaveChat: r.chat_hash, geracao: r.geracao,
    }),
  };
  const assistenteAtivo = vinculado && await assistenteDoChatAtivo(ctx.db, escopoDoChat(r.chat_hash, r));
  return {
    disponivel: true, vinculado,
    iaDisponivel: Boolean(ia.chave && ia.modelo?.endsWith(':free')), iaAtiva, conversaIA, assistenteAtivo,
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
  if (ativa) exigirPlus(ctx);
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

export async function mudarEstadoDoAssistente(ctx, usuario, ativo) {
  if (typeof ativo !== 'boolean') throw new ErroDeDominio('Informe se o assistente deve ficar ativo.');
  if (ativo) exigirPlus(ctx);
  const { assinanteId, usuarioId } = await titular(ctx, usuario);
  const vinculo = await ctx.registro.um(
    'select chat_hash, geracao from telegram_vinculos where assinante_id = $1 and usuario_id = $2',
    [assinanteId, usuarioId],
  );
  if (!chatDoBotAtual(vinculo?.chat_hash)) throw new ErroDeDominio('Vincule o Telegram antes de configurar o assistente.', { status: 409 });
  await mudarEstadoDoAssistenteDoChat(ctx.db, escopoDoChat(vinculo.chat_hash, vinculo), ativo);
  return { ativo };
}

async function localizar(ctx, chat, host, { revogarChatIA = false } = {}) {
  const r = await ctx.registro.um(
    `select v.usuario_id, v.geracao, v.permite_ia, a.tenant, a.plano from telegram_vinculos v
       join assinantes a on a.assinante_id = v.assinante_id where v.chat_hash = $1`, [chat],
  );
  if (!r || (!revogarChatIA && precisaDePlus(ctx, r.plano))) return null;
  const destino = await abrirContaDoChat(ctx, r, host, escopoDoChat(chat, r));
  if (!destino) return null;
  const { db, url, idioma, assistenteAtivo } = destino;
  url.hash = '/lancamentos/conferir';
  return { db, idioma, geracao: r.geracao, permiteIA: r.permite_ia, plano: r.plano, url: url.toString(), assistenteAtivo };
}

function botoesDaPrevia(m, vinculo) {
  const texto = mensagensDoChat(vinculo.idioma);
  const botoes = [[{ text: texto.revisar, url: vinculo.url }]];
  if (m.situacao === 'pendente' && m.previa?.tipo !== 'lote' && m.valor_centavos && m.conta_id && m.data_sugerida && m.descricao) {
    botoes.push([{ text: texto.confirmar, callback_data: 'c:' + m.entrada_id + ':' + vinculo.geracao }]);
  }
  return botoes;
}

function escopoDoChat(chat, vinculo) {
  return { canal: 'telegram', chaveChat: chat, geracao: vinculo.geracao };
}

// Só abrevia o reconhecimento. A prévia ainda passa pela validação do vínculo,
// pela deduplicação e pela confirmação no mesmo fluxo de /lancar.
function interpretarTextoLocal(texto, dia, idioma) {
  if (texto.length > 600) return null;
  const frase = texto.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();
  if (/^(?:qual (?:foi )?(?:o )?meu gasto|quanto (?:eu )?gastei|how much (?:did i spend|have i spent)|what (?:is|was) my spending)[?!.]*$/iu.test(frase)) {
    return { tipo: 'resposta', texto: mensagensDoChat(idioma).chatIA.esclarecer.periodo };
  }
  // Exige um valor em reais e um estabelecimento reconhecido, sem perguntas,
  // períodos ou outras instruções. Uma frase ambígua segue para o classificador.
  const local = /^(?:r\$ ?\d+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})? (?:real|reais)) (?:no|na|at(?: the)?) (.+)$/iu.exec(frase)?.[1];
  if (local && /^(?:posto(?: de (?:gasolina|combustivel))?|supermercado|mercado|padaria|restaurante|farmacia|gas station|supermarket|bakery|restaurant|pharmacy)$/iu.test(local)
      && podePrepararPrevia(texto, dia)) return { tipo: 'lancamento' };
  return null;
}

// A confirmação de uma prévia simples cria só uma transação. Exija uma
// indicação de titularidade, pois TED e Pix também pagam terceiros.
function transferenciaPropria({ texto, tipo }) {
  if (!texto) return false;
  const comando = comandoLancamento(texto)?.[1];
  // Comando e legenda podem gerar prévia mesmo se terminarem em interrogação.
  if (!comando && tipo === 'texto' && /[?¿]/u.test(texto)) return false;
  const frase = (comando ?? texto).normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase()
    .replace(/^(?:lance|lancar|registre|registrar|anote|record|log) /u, '')
    .replace(/^(?:hoje |ontem |today |yesterday )?(?:eu |i )?(?:fiz (?:uma? )?|made a )?/u, '');
  if (!/^(?:transferi|transferir|transfira|transferencia|pix|ted|transfer|transferred|moved|sent)\b/u.test(frase)) return false;
  return /\bentre (?:as )?(?:minhas (?:proprias )?contas|contas proprias)\b/u.test(frase)
    || /\b(?:para|pra) (?:a )?minha (?:outra conta|poupanca|conta (?:corrente|poupanca|bancaria|no banco))\b/u.test(frase)
    || /\b(?:between my (?:own )?accounts|to my (?:other |own )?(?:checking |savings |bank )?account)\b/u.test(frase);
}

function botoesDeConsentimento(vinculo, consentiu = false) {
  const mensagens = mensagensDoChat(vinculo.idioma).chatIA;
  return [[{
    text: consentiu ? mensagens.desativar : mensagens.autorizar,
    callback_data: 'ia-chat:' + (consentiu ? '0:' : '1:') + vinculo.geracao,
  }]];
}

export async function atenderVinculado(ctx, update, { host, buscar, preparar }) {
  const msg = bot.traduzir(update);
  if (!msg?.chatPrivado || !Number.isSafeInteger(msg.chatId) || msg.tipo === 'audio') return;
  const chat = hashChat(msg.chatId);
  const opcoes = { buscar, markdown: false };
  const comando = /^\/start(?:\s+([A-Za-z0-9_-]{32}))?$/.exec(msg.texto ?? '');
  if (comando) {
    const aceito = comando[1] && await aceitarConvite(ctx, comando[1], chat, host);
    const vinculo = await localizar(ctx, chat, host);
    const mensagens = mensagensDoChat(vinculo?.idioma);
    let texto = mensagens.convite;
    let botoes;
    if (vinculo && comando[1] && !aceito) {
      texto = mensagens.jaVinculado;
    } else if (vinculo) {
      texto = mensagens.vinculado;
      if (!vinculo.assistenteAtivo) texto += '\n\n' + mensagens.assistentePausado;
      if (vinculo.plano === 'plus') {
        const consentiu = await consentimentoDoChat(vinculo.db, escopoDoChat(chat, vinculo));
        const disponivel = chatFinanceiroDisponivel();
        if (consentiu || disponivel) {
          botoes = botoesDeConsentimento(vinculo, consentiu);
          texto += '\n\n' + (!disponivel ? mensagens.chatIA.indisponivel
            : consentiu ? mensagens.chatIA.ativado : mensagens.chatIA.aviso);
        }
      }
    }
    await bot.responder(msg.chatId, texto, { ...opcoes, botoes });
    return;
  }

  const escolhaDeIA = msg.tipo === 'toque' ? /^ia-chat:([01]):([A-Za-z0-9_-]{16})$/.exec(msg.dados) : null;
  const revogarChatIA = escolhaDeIA?.[1] === '0';
  const vinculo = await localizar(ctx, chat, host, { revogarChatIA });
  if (msg.tipo === 'toque') {
    await bot.confirmarToque(msg.callbackId, null, opcoes).catch(() => {});
    if (escolhaDeIA) {
      const [, , geracao] = escolhaDeIA;
      const consentiu = !revogarChatIA;
      if (!vinculo || (consentiu && (vinculo.plano !== 'plus' || !chatFinanceiroDisponivel())) || geracao !== vinculo.geracao
        || !Number.isSafeInteger(msg.messageId) || msg.messageId <= 0) return;
      const escopo = escopoDoChat(chat, vinculo);
      await mudarConsentimentoDoChat(vinculo.db, { ...escopo, ordem: msg.messageId }, consentiu);
      const atual = await localizar(ctx, chat, host, { revogarChatIA });
      if (!atual || (consentiu && (atual.plano !== 'plus' || !chatFinanceiroDisponivel())) || atual.geracao !== geracao
        || await consentimentoDoChat(atual.db, escopo) !== consentiu) return;
      const mensagens = mensagensDoChat(atual.idioma).chatIA;
      const texto = consentiu ? mensagens.autorizacaoConfirmada : mensagens.autorizacaoRevogada;
      await bot.editarMensagem(msg.chatId, msg.messageId, texto, opcoes);
      return;
    }
    const [, id, geracao] = /^c:(\d{1,15}):([A-Za-z0-9_-]{16})$/.exec(msg.dados) ?? [];
    if (!vinculo || geracao !== vinculo.geracao) return;
    if (!vinculo.assistenteAtivo) {
      await bot.responder(msg.chatId, mensagensDoChat(vinculo.idioma).assistentePausado, opcoes);
      return;
    }
    const m = await entrada.porId(vinculo.db, Number(id));
    if (!m || m.canal !== 'telegram' || m.remetente !== msg.remetente || m.previa?.tipo === 'lote') return;
    try {
      await entrada.confirmar(vinculo.db, Number(id));
    } catch (erro) {
      if (erro.status === 409) {
        const atual = await entrada.porId(vinculo.db, Number(id));
        await bot.editarMensagem(msg.chatId, msg.messageId, textoDaPrevia(atual, vinculo.idioma), opcoes);
        return;
      }
      if (!(erro instanceof ErroDeDominio)) throw erro;
      await bot.responder(msg.chatId, mensagensDoChat(vinculo.idioma).reviseAntes, { ...opcoes, botoes: botoesDaPrevia(m, vinculo) });
      return;
    }
    await bot.editarMensagem(msg.chatId, msg.messageId, mensagensDoChat(vinculo.idioma).confirmado, opcoes);
    return;
  }

  if (!vinculo) return;
  if (!vinculo.assistenteAtivo) {
    await bot.responder(msg.chatId, mensagensDoChat(vinculo.idioma).assistentePausado, opcoes);
    return;
  }
  if (transferenciaPropria(msg)) {
    await bot.responder(msg.chatId, mensagensDoChat(vinculo.idioma).transferenciaPropria, opcoes);
    return;
  }
  if (msg.tipo === 'texto' && /^(?:oi|ol[aá]|opa|e\s+a[ií]|bom dia|boa tarde|boa noite|hi|hey|hello)[\s!?.…]*$/iu.test(msg.texto.trim())) {
    await bot.responder(msg.chatId, mensagensDoChat(vinculo.idioma).chatIA.saudacao, opcoes);
    return;
  }
  if (msg.tipo === 'texto' && vinculo.plano === 'plus' && perguntaDoMesAtual(msg.texto)) {
    const resultado = await totalDoMesNoChat(vinculo.db, diaDaMensagem(msg.instante), vinculo.idioma);
    const atual = await localizar(ctx, chat, host);
    if (atual?.plano === 'plus' && atual.assistenteAtivo && atual.geracao === vinculo.geracao) {
      await bot.responder(msg.chatId, resultado.texto, opcoes);
    }
    return;
  }
  if (msg.tipo === 'texto' && (vinculo.plano !== 'plus' || !chatFinanceiroHabilitado())) {
    const dia = diaDaMensagem(msg.instante);
    const explicito = comandoLancamento(msg.texto);
    if (explicito?.[1]) {
      msg.texto = explicito[1];
    } else if (explicito || !podePrepararPrevia(msg.texto, dia)) {
      const mensagens = mensagensDoChat(vinculo.idioma).chatIA;
      const texto = explicito ? mensagens.esclarecer.pedido : mensagens.indisponivel;
      await bot.responder(msg.chatId, texto, opcoes);
      return;
    }
  } else if (msg.tipo === 'texto') {
    const ordem = update.message.message_id;
    if (!Number.isSafeInteger(ordem) || ordem <= 0) return;
    const escopo = escopoDoChat(chat, vinculo);
    const localizarAtual = async () => {
      const atual = await localizar(ctx, chat, host);
      return atual?.plano === 'plus' && atual.assistenteAtivo && atual.geracao === escopo.geracao ? atual : null;
    };
    const dia = diaDaMensagem(msg.instante);
    const resposta = interpretarTextoLocal(msg.texto, dia, vinculo.idioma) ?? await atenderTextoFinanceiro(vinculo.db, {
      ...escopo, texto: msg.texto, dia, ordem, idioma: vinculo.idioma,
    }, { autorizar: async () => Boolean(await localizarAtual()) });
    if (resposta.tipo === 'ignorar') return;
    const atual = await localizarAtual();
    if (!atual || !chatFinanceiroHabilitado()) return;
    if (resposta.ordemConsentimento != null && !await consentimentoDoChat(atual.db, escopo, resposta.ordemConsentimento)) return;
    if (resposta.tipo !== 'lancamento') {
      const botoes = resposta.tipo === 'consentimento' ? botoesDeConsentimento(atual) : undefined;
      const texto = resposta.tipo === 'consentimento' ? mensagensDoChat(atual.idioma).chatIA.aviso : resposta.texto;
      if (texto) {
        await bot.responder(msg.chatId, texto, { ...opcoes, botoes });
        if (resposta.registrarEntrega) await marcarRespostaDoChat(atual.db, { ...escopo, ordem }, resposta.ordemConsentimento);
      }
      return;
    }
    if (typeof resposta.texto === 'string') msg.texto = resposta.texto;
  }
  if (!await assistenteDoChatAtivo(vinculo.db, escopoDoChat(chat, vinculo))) return;
  if (msg.fileSize > bot.LIMITE_ANEXO) {
    await bot.responder(msg.chatId, mensagensDoChat(vinculo.idioma).arquivoGrande, opcoes);
    return;
  }
  const previa = await preparar(vinculo.db, msg, { buscar, permiteIA: vinculo.permiteIA });
  const atual = await localizar(ctx, chat, host);
  if (atual?.geracao !== vinculo.geracao || !atual.assistenteAtivo) return;
  await bot.responder(msg.chatId, textoDaPrevia(previa, atual.idioma), { ...opcoes, botoes: botoesDaPrevia(previa, atual) });
}
