import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { comEscopoNaTransacao, transacao } from '../core/banco.mjs';
import { temAcesso } from '../core/assinantes.mjs';
import { configuracaoDeChaves } from '../core/chaves-dados.mjs';
import { porId as usuarioPorId } from './auth.mjs';
import { ErroDeDominio } from './contas.mjs';
import * as entrada from './entrada.mjs';
import { abrirContaDoChat, titularDoChat } from './vinculo-chat.mjs';
import { dataDoChat, mensagensDoChat, valorDoChat } from './mensagens-chat.mjs';
import { prepararPreviaVinculada } from './assistente.mjs';
import { EXTENSOES_DE_ANEXO } from './importacao.mjs';
import { lerComprovante } from './comprovantes.mjs';
import { baixarAnexoMeta, configMeta, destinoDoConvite, responderMeta } from '../integracoes/meta-mensagens.mjs';

const WHATSAPP = 'whatsapp';
const IDENTIDADE_CONFLITANTE = Symbol('identidades de WhatsApp em conflito');
const operacaoWhatsAppLiberada = (config) => config.modo === 'teste' || config.exibir === true;
const CONVITE = /^\/vincular\s+([A-Za-z0-9_-]{32})$/;
const EXTENSOES_META = new Set([...EXTENSOES_DE_ANEXO, '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx']);
const hashConvite = (codigo) => createHash('sha256').update(codigo).digest('hex');

function hashMeta(config, tipo, valor) {
  const { indice } = configuracaoDeChaves({ obrigatoria: true });
  return createHmac('sha256', Buffer.from(indice, 'hex'))
    .update(JSON.stringify([tipo, config.canal, config.conta, valor])).digest('hex');
}

export function canalDisponivel(ctx, canal) {
  return ctx.registro ? configMeta(canal) : null;
}

async function titular(ctx, usuario, canal) {
  const config = canalDisponivel(ctx, canal);
  if (!config || !ctx.tenant) throw new ErroDeDominio('canal indisponível', { status: 404 });
  return { config, ...await titularDoChat(ctx, usuario, canal) };
}

const COLUNAS_VINCULO = 'vinculo_id, usuario_id, assinante_id, chat_hash, vinculado_em';

async function travar(banco, canal, assinanteId) {
  await banco.um("select pg_advisory_xact_lock(hashtextextended('meta:vinculo:' || $1, 0))", [canal + ':' + assinanteId]);
}

export async function estadoDoVinculo(ctx, usuario, canal) {
  if (!canalDisponivel(ctx, canal) || !usuario || !ctx.tenant) return { disponivel: false };
  const { config, assinante, assinanteId, usuarioId } = await titular(ctx, usuario, canal);
  const r = await ctx.registro.um(
    'select chat_hash from meta_vinculos where assinante_id = $1 and usuario_id = $2 and canal = $3',
    [assinanteId, usuarioId, canal],
  );
  const vinculado = Boolean(r?.chat_hash);
  if (canal === WHATSAPP) {
    const exigePlus = assinante.plano !== 'plus';
    return {
      exibivel: config.exibir === true,
      disponivel: acessoAoWhatsApp(assinante) && operacaoWhatsAppLiberada(config),
      vinculado,
      ...(exigePlus ? { exigePlus } : {}),
    };
  }
  return { disponivel: true, vinculado };
}

// O plano e a suspensão também mudam por rotinas de cobrança e administração.
async function assinanteBloqueado(registro, assinanteId) {
  const presente = await registro.um(
    'select assinante_id from _yf_assinantes where assinante_id = $1 for share', [assinanteId],
  );
  return presente && registro.um('select * from assinantes where assinante_id = $1', [assinanteId]);
}

function acessoAoWhatsApp(assinante) {
  return assinante?.plano === 'plus' && temAcesso(assinante);
}

export async function convidar(ctx, usuario, canal) {
  const { config, assinanteId, usuarioId } = await titular(ctx, usuario, canal);
  if (canal === WHATSAPP && !operacaoWhatsAppLiberada(config)) {
    throw new ErroDeDominio('canal indisponível', { status: 404 });
  }
  const codigo = randomBytes(24).toString('base64url');
  const expiraEm = new Date(Date.now() + 300_000).toISOString();
  await transacao(ctx.registro, async (b) => {
    await travar(b, canal, assinanteId);
    if (canal === WHATSAPP && !acessoAoWhatsApp(await assinanteBloqueado(b, assinanteId))) {
      throw new ErroDeDominio('O vínculo com o WhatsApp está disponível no plano Plus.', { status: 402 });
    }
    const r = await b.um('select vinculo_id, chat_hash from meta_vinculos where assinante_id = $1 and canal = $2',
      [assinanteId, canal]);
    if (r?.chat_hash) throw new ErroDeDominio('desvincule o chat atual antes de emitir outro convite', { status: 409 });
    if (r) await b.executar('delete from meta_vinculos where vinculo_id = $1', [r.vinculo_id]);
    await b.executar(
      'insert into meta_vinculos (assinante_id, usuario_id, canal, convite_hash, expira_em) values ($1,$2,$3,$4,$5)',
      [assinanteId, usuarioId, canal, hashConvite(codigo), expiraEm],
    );
  });
  const comando = '/vincular ' + codigo;
  return { comando, url: destinoDoConvite(config, comando), expira_em: expiraEm };
}

export async function desvincular(ctx, usuario, canal) {
  const { assinanteId, usuarioId } = await titular(ctx, usuario, canal);
  await transacao(ctx.registro, async (b) => {
    await travar(b, canal, assinanteId);
    await b.executar('delete from meta_vinculos where assinante_id = $1 and usuario_id = $2 and canal = $3',
      [assinanteId, usuarioId, canal]);
  });
  return { vinculado: false };
}

async function localizarChat(registro, canal, hash) {
  return registro.um(
    'select ' + COLUNAS_VINCULO + ' from meta_vinculos where canal = $1 and chat_hash = $2', [canal, hash],
  );
}

function identidadesWhatsApp(config, msg, chat) {
  const telefone = msg.telefone && msg.telefone !== msg.remetente
    ? hashMeta(config, 'chat', msg.telefone) : null;
  return { chat, telefone };
}

async function localizarWhatsApp(registro, { chat, telefone }) {
  const chaves = telefone ? [chat, telefone] : [chat];
  const linhas = await registro.todos(
    'select v.vinculo_id, v.usuario_id, v.assinante_id, v.chat_hash, v.vinculado_em, a.origem_hash'
    + ' from meta_vinculos v left join meta_whatsapp_aliases a using (vinculo_id)'
    + " where v.canal = 'whatsapp' and (v.chat_hash = any($1) or a.chat_hash = any($1))", [chaves],
  );
  const [alvo] = linhas;
  // Um telefone reatribuído não pode substituir o BSUID de um vínculo antigo.
  if (linhas.length > 1 || (alvo && !chaves.includes(alvo.chat_hash))) return IDENTIDADE_CONFLITANTE;
  return alvo ?? null;
}

async function travarIdentidades(registro, { chat, telefone }) {
  const chaves = telefone ? [chat, telefone].sort() : [chat];
  for (const chave of chaves) {
    await registro.um("select pg_advisory_xact_lock(hashtextextended('whatsapp:chat:' || $1, 0))", [chave]);
  }
}

async function gravarAlias(registro, vinculoId, telefone, origem) {
  await registro.executar(
    'insert into meta_whatsapp_aliases (chat_hash, vinculo_id, origem_hash) values ($1, $2, $3)'
    + ' on conflict (vinculo_id) do update set chat_hash = excluded.chat_hash'
    + ' where meta_whatsapp_aliases.chat_hash is distinct from excluded.chat_hash', [telefone, vinculoId, origem],
  );
}

async function comWhatsAppAutorizado(ctx, vinculo, ids, acao, { atualizarAlias = true } = {}) {
  return transacao(ctx.registro, async (b) => {
    await travar(b, WHATSAPP, vinculo.assinante_id);
    if (!acessoAoWhatsApp(await assinanteBloqueado(b, vinculo.assinante_id))) return null;
    await travarIdentidades(b, ids);
    const atual = await localizarWhatsApp(b, ids);
    if (atual?.vinculo_id !== vinculo.vinculo_id) return null;
    if (ids.telefone && atualizarAlias) {
      if (atual.chat_hash !== ids.chat) {
        await b.executar('update meta_vinculos set chat_hash = $1 where vinculo_id = $2', [ids.chat, vinculo.vinculo_id]);
      }
      await gravarAlias(b, vinculo.vinculo_id, ids.telefone, atual.chat_hash);
    }
    return acao(b, atual);
  });
}

async function localizarConvite(registro, canal, hash) {
  return registro.um(
    'select ' + COLUNAS_VINCULO + ' from meta_vinculos where canal = $1 and convite_hash = $2 and expira_em > now()',
    [canal, hash],
  );
}

async function aceitarConvite(registro, canal, alvo, convite, chat, ids) {
  try {
    return await transacao(registro, async (b) => {
      await travar(b, canal, alvo.assinante_id);
      if (ids) {
        if (!acessoAoWhatsApp(await assinanteBloqueado(b, alvo.assinante_id))) return false;
        await travarIdentidades(b, ids);
      }
      const atual = await localizarConvite(b, canal, convite);
      const ocupado = ids ? await localizarWhatsApp(b, ids) : await localizarChat(b, canal, chat);
      if (atual?.vinculo_id !== alvo.vinculo_id || ocupado) return false;
      const aceito = await b.um(
        'update meta_vinculos set chat_hash = $1, vinculado_em = now(), convite_hash = null, expira_em = null'
        + ' where vinculo_id = $2 returning vinculo_id', [chat, alvo.vinculo_id],
      );
      if (aceito && ids?.telefone) await gravarAlias(b, alvo.vinculo_id, ids.telefone, chat);
      return Boolean(aceito);
    });
  } catch (erro) {
    if (erro.code === '23505') return false;
    throw erro;
  }
}

async function abrirDestino(ctx, vinculo, host, canal) {
  const assinante = await ctx.registro.um('select * from assinantes where assinante_id = $1',
    [vinculo.assinante_id]);
  if (canal === WHATSAPP ? !acessoAoWhatsApp(assinante) : !temAcesso(assinante)) return null;
  const destino = await abrirContaDoChat(ctx, { ...vinculo, tenant: assinante.tenant }, host);
  if (destino) destino.url.hash = '/transacoes/conferir';
  return destino;
}

async function reservarEntrega(registro, evento, vinculoId, whats) {
  const lease = randomBytes(16).toString('hex');
  // Remove um bloco pequeno de chaves fora da janela em que aceitamos webhooks.
  await registro.executar(
    "delete from meta_entregas where evento_hash in (select evento_hash from meta_entregas"
    + " where recebido_em < now() - interval '8 days' order by recebido_em limit 50)",
  );
  const reserva = await registro.um(
    "insert into meta_entregas (evento_hash, vinculo_id, lease, tentar_apos)"
    + " values ($1, $2, $3, now() + interval '120 seconds')"
    + " on conflict (evento_hash) do update set lease = excluded.lease, tentar_apos = excluded.tentar_apos"
    + " where meta_entregas.vinculo_id = excluded.vinculo_id and not meta_entregas.concluido"
    + " and meta_entregas.tentar_apos <= now() returning lease, resposta"
    + (whats ? ", previa_id, resposta_status" : ""),
    [evento, vinculoId, lease],
  );
  if (reserva) return reserva;
  const atual = await registro.um('select vinculo_id, concluido from meta_entregas where evento_hash = $1', [evento]);
  if (atual?.vinculo_id !== vinculoId || atual.concluido) return null;
  throw new ErroDeDominio('mensagem em processamento', { status: 503 });
}

function lerDocumento(arquivo, opcoes) {
  if (arquivo.nome.endsWith('.txt')) {
    const texto = arquivo.conteudo.toString('utf8', 0, 16_000);
    if (!texto.includes('\0')) return { leitor: 'regras', leitura: texto };
  }
  return lerComprovante(arquivo, opcoes);
}

function contextoDoBotao(config, vinculo) {
  const { indice } = configuracaoDeChaves({ obrigatoria: true });
  const chave = createHmac('sha256', Buffer.from(indice, 'hex')).update('whatsapp:confirmacao').digest();
  const aad = Buffer.from(JSON.stringify([config.conta, String(vinculo.vinculo_id)]));
  return { chave, aad };
}

function botaoDeConfirmacao(config, vinculo, previa) {
  const { chave, aad } = contextoDoBotao(config, vinculo);
  const dados = Buffer.alloc(12);
  dados.writeBigUInt64BE(BigInt(previa.entrada_id));
  dados.writeUInt32BE(Math.floor(Date.now() / 1000) + 24 * 60 * 60, 8);
  const nonce = randomBytes(12);
  const cifra = createCipheriv('aes-256-gcm', chave, nonce);
  cifra.setAAD(aad);
  const cifrado = Buffer.concat([cifra.update(dados), cifra.final()]);
  return 'c1.' + Buffer.concat([nonce, cifra.getAuthTag(), cifrado]).toString('base64url');
}

function idDoBotao(config, vinculo, botao) {
  if (!/^c1\.[A-Za-z0-9_-]{54}$/.test(botao)) return null;
  const bytes = Buffer.from(botao.slice(3), 'base64url');
  if (bytes.toString('base64url') !== botao.slice(3)) return null;
  const { chave, aad } = contextoDoBotao(config, vinculo);
  try {
    const cifra = createDecipheriv('aes-256-gcm', chave, bytes.subarray(0, 12));
    cifra.setAAD(aad);
    cifra.setAuthTag(bytes.subarray(12, 28));
    const dados = Buffer.concat([cifra.update(bytes.subarray(28)), cifra.final()]);
    const id = Number(dados.readBigUInt64BE());
    return Number.isSafeInteger(id) && id > 0 && dados.readUInt32BE(8) > Date.now() / 1000 ? id : null;
  } catch {
    return null;
  }
}

function previaDoVinculo(m, vinculo) {
  return m?.canal === WHATSAPP && m.remetente === (vinculo.origem_hash ?? vinculo.chat_hash)
    && new Date(m.recebida_em).getTime() >= new Date(vinculo.vinculado_em).getTime();
}

function podeConfirmar(m) {
  return m?.canal === WHATSAPP && m.situacao === 'pendente' && m.previa?.tipo !== 'lote'
    && Boolean(m.valor_centavos && m.conta_id && m.data_sugerida && m.descricao);
}

function comDestinoAutorizado(ctx, vinculo, ids, destino, acao) {
  return comWhatsAppAutorizado(ctx, vinculo, ids, (b) => comEscopoNaTransacao(b, destino.db, async (db) => {
    if (!(await usuarioPorId(db, vinculo.usuario_id))?.ativo) return null;
    return acao(db);
  }));
}

async function confirmarNoWhatsApp(ctx, config, msg, vinculo, ids, destino) {
  const id = idDoBotao(config, vinculo, msg.botaoId);
  if (!id) return 'silencio';
  return await comDestinoAutorizado(ctx, vinculo, ids, destino, async (db) => {
    const previa = await entrada.porId(db, id);
    if (!previaDoVinculo(previa, vinculo)) return 'silencio';
    if (previa.situacao === 'lancada') return 'confirmada';
    if (!podeConfirmar(previa)) return 'revisao';
    try {
      await entrada.confirmar(db, id);
      return 'confirmada';
    } catch (erro) {
      if (!(erro instanceof ErroDeDominio)) throw erro;
      if (erro.status === 409 && (await entrada.porId(db, id))?.situacao === 'lancada') return 'confirmada';
      return 'revisao';
    }
  }) ?? 'silencio';
}

async function processarMensagem(ctx, config, msg, vinculo, chat, convite, destino, buscar, ids) {
  if (convite) {
    const ativo = vinculo.chat_hash || await aceitarConvite(ctx.registro, config.canal, vinculo, convite, chat, ids);
    return { resposta: ativo ? 'vinculo' : 'silencio' };
  }

  // Uma entrega anterior ao vínculo não pode ser encaminhada a uma conta nova.
  if (msg.instante < Math.ceil(new Date(vinculo.vinculado_em).getTime() / 1000)) return { resposta: 'silencio' };
  if (ids && msg.botaoId) {
    return { resposta: await confirmarNoWhatsApp(ctx, config, msg, vinculo, ids, destino) };
  }
  let incompativel = msg.incompatível;
  let previaId = null;
  const preparar = async (arquivo, tipo) => {
    if (!ids) {
      const atual = await localizarChat(ctx.registro, config.canal, chat);
      if (atual?.vinculo_id !== vinculo.vinculo_id) return;
    }
    const persistir = ids ? (gravar) => comDestinoAutorizado(ctx, vinculo, ids, destino, gravar) : undefined;
    const previa = await prepararPreviaVinculada(destino.db, { ...msg, tipo, remetente: vinculo.origem_hash ?? vinculo.chat_hash }, arquivo, {
      canal: config.canal, ler: lerDocumento, extensoes: EXTENSOES_META, persistir,
    });
    previaId ??= previa?.entrada_id ?? null;
  };
  for (const anexo of msg.anexos) {
    const arquivo = await baixarAnexoMeta(config, anexo, { buscar });
    if (arquivo) await preparar(arquivo, anexo.tipo === 'imagem' ? 'foto' : 'documento');
    else incompativel = true;
  }
  if (!msg.anexos.length && !incompativel && msg.texto) await preparar(null, 'texto');

  if (previaId && incompativel) return { resposta: 'previa_upload', previa_id: previaId };
  if (previaId) return { resposta: 'previa', previa_id: previaId };
  return { resposta: incompativel ? 'upload' : 'silencio' };
}

function textoDaResposta(resposta, destino, previa, idioma = 'pt-BR') {
  const texto = mensagensDoChat(idioma);
  if (resposta === 'vinculo') return texto.vinculadoWhatsApp;
  if (resposta === 'confirmada') return texto.confirmado;
  const textos = [];
  if (resposta === 'previa' || resposta === 'previa_upload' || resposta === 'revisao') {
    if (previa?.previa?.tipo === 'lote') textos.push(texto.faturaWhatsApp(previa.previa.itens.length));
    else if (podeConfirmar(previa)) {
      textos.push([
        texto.previa,
        valorDoChat(previa.valor_centavos, idioma),
        previa.descricao.slice(0, 160),
        dataDoChat(previa.data_sugerida, idioma),
        (previa.conta_nome ?? '').slice(0, 100),
      ].filter(Boolean).join('\n'));
    }
    textos.push(texto.revisarWhatsApp + '\n' + destino.url.href);
  }
  if (resposta === 'upload' || resposta === 'previa_upload') {
    const upload = new URL(destino.url);
    upload.hash = '/transacoes/importar';
    textos.push(texto.importarWhatsApp + '\n' + upload.href);
  }
  return textos.join('\n\n');
}

const ORDEM_STATUS = ['janela_encerrada', 'aceito', 'sent', 'failed', 'delivered', 'read'];
const STATUS_META = new Set(['sent', 'failed', 'delivered', 'read']);

async function atualizarStatusWhatsApp(registro, config, { id, status, codigo, correlacao, lease }) {
  const idHash = id ? hashMeta(config, 'saida', id) : null;
  const chave = /^[a-f0-9]{64}$/.test(correlacao ?? '') ? correlacao : null;
  if (!chave && !idHash) return;
  const codigoSeguro = status === 'failed' && /^\d{1,12}$/.test(String(codigo ?? '')) ? String(codigo) : null;
  await transacao(registro, async (b) => {
    const atual = await b.um(
      "select evento_hash, resposta_id_hash, resposta_status, lease from meta_entregas"
      + " where resposta is not null and resposta <> 'silencio'"
      + " and (evento_hash = $1 or ($1 is null and resposta_id_hash = $2)) for update", [chave, idHash],
    );
    if (!atual || (lease && atual.lease !== lease)) return;
    if (idHash && atual.resposta_id_hash && idHash !== atual.resposta_id_hash) return;
    const avancou = ORDEM_STATUS.indexOf(status) > ORDEM_STATUS.indexOf(atual.resposta_status);
    await b.executar(
      'update meta_entregas set resposta_id_hash = coalesce(resposta_id_hash, $2),'
      + ' resposta_status = case when $3 then $4 else resposta_status end,'
      + ' resposta_codigo = case when $3 then $5 else resposta_codigo end where evento_hash = $1',
      [atual.evento_hash, idHash, avancou, status, codigoSeguro],
    );
  });
}

export async function atenderStatusWhatsApp(ctx, config, statuses) {
  if (config.canal !== WHATSAPP) return;
  for (const status of statuses) {
    if (STATUS_META.has(status.status) && status.id) await atualizarStatusWhatsApp(ctx.registro, config, status);
  }
}

export async function atenderMeta(ctx, config, mensagens, { host, buscar }) {
  const whats = config.canal === WHATSAPP;
  if (whats && !operacaoWhatsAppLiberada(config)) return;
  for (const msg of mensagens) {
    const comercial = config.modo === 'producao';
    if (comercial && msg.remetente === msg.telefone) continue;
    const chat = hashMeta(config, 'chat', msg.remetente);
    const ids = whats ? identidadesWhatsApp(config, msg, chat) : null;
    const localizar = () => ids
      ? localizarWhatsApp(ctx.registro, ids)
      : localizarChat(ctx.registro, config.canal, chat);
    const codigo = CONVITE.exec(msg.texto)?.[1];
    const convite = codigo && hashConvite(codigo);
    if (msg.texto.startsWith('/vincular') && !convite) continue;
    const vinculo = await localizar() ?? (convite && await localizarConvite(ctx.registro, config.canal, convite));
    if (!vinculo || vinculo === IDENTIDADE_CONFLITANTE) continue;
    // Um vínculo comercial legado por telefone exige novo convite autenticado.
    if (comercial && vinculo.chat_hash && vinculo.chat_hash !== chat) continue;

    const evento = hashMeta(config, 'entrega', msg.id);
    let reserva;
    try {
      reserva = await reservarEntrega(ctx.registro, evento, vinculo.vinculo_id, whats);
    } catch (erro) {
      if (erro.code === '23503') continue; // A revogação removeu o vínculo.
      throw erro;
    }
    if (!reserva) continue;
    const { lease } = reserva;
    try {
      const destino = await abrirDestino(ctx, vinculo, host, config.canal);
      const resultado = reserva.resposta ? reserva : destino
        ? await processarMensagem(ctx, config, msg, vinculo, chat, convite, destino, buscar, ids)
        : { resposta: 'silencio' };
      const { resposta, previa_id: previaId } = resultado;
      if (!reserva.resposta) {
        const sql = 'update meta_entregas set resposta = $3' + (whats ? ', previa_id = $4' : '')
          + ' where evento_hash = $1 and lease = $2';
        const efeito = await ctx.registro.executar(sql, whats ? [evento, lease, resposta, previaId ?? null] : [evento, lease, resposta]);
        if (!efeito.linhas) continue;
      }
      const atual = await localizar();
      if (destino && resposta !== 'silencio' && !reserva.resposta_status && atual?.vinculo_id === vinculo.vinculo_id) {
        if (whats) {
          // A decisão pode mudar após o OCR ou enquanto uma resposta era retentada.
          const autorizado = await abrirDestino(ctx, atual, host, config.canal);
          if (autorizado) {
            const previa = previaId ? await entrada.porId(autorizado.db, Number(previaId)) : null;
            const texto = textoDaResposta(resposta, autorizado, previa, autorizado.idioma);
            const botao = previaDoVinculo(previa, atual) && podeConfirmar(previa)
              ? { id: botaoDeConfirmacao(config, vinculo, previa), titulo: mensagensDoChat(autorizado.idioma).confirmarWhatsApp } : undefined;
            const continua = await comWhatsAppAutorizado(ctx, vinculo, ids, () => true, { atualizarAlias: false });
            if (continua) {
              const envio = await responderMeta(config, msg, { texto, botao, correlacao: evento }, { buscar });
              if (envio?.status) await atualizarStatusWhatsApp(ctx.registro, config, { ...envio, correlacao: evento, lease });
            }
          }
        } else {
          await responderMeta(config, msg, textoDaResposta(resposta, destino), { buscar });
        }
      }
      await ctx.registro.executar('update meta_entregas set concluido = true where evento_hash = $1 and lease = $2', [evento, lease]);
    } catch (erro) {
      await ctx.registro.executar(
        'update meta_entregas set tentar_apos = now() where evento_hash = $1 and lease = $2', [evento, lease],
      ).catch(() => {});
      // Evita que exceções de rede, OCR ou SQL levem dados da mensagem aos logs.
      throw new ErroDeDominio('falha temporária ao processar mensagem da Meta', { status: 503 });
    }
  }
}
