import { createHash, createHmac, randomBytes } from 'node:crypto';
import { transacao } from '../core/banco.mjs';
import { temAcesso } from '../core/assinantes.mjs';
import { configuracaoDeChaves } from '../core/chaves-dados.mjs';
import { ErroDeDominio } from './contas.mjs';
import { abrirContaDoChat, titularDoChat } from './vinculo-chat.mjs';
import { prepararPreviaVinculada } from './assistente.mjs';
import { EXTENSOES_DE_ANEXO } from './importacao.mjs';
import { lerComprovante } from './comprovantes.mjs';
import { baixarAnexoMeta, configMeta, destinoDoConvite, responderMeta } from '../integracoes/meta-mensagens.mjs';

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
  const { assinanteId, usuarioId } = await titular(ctx, usuario, canal);
  const r = await ctx.registro.um(
    'select chat_hash from meta_vinculos where assinante_id = $1 and usuario_id = $2 and canal = $3',
    [assinanteId, usuarioId, canal],
  );
  return { disponivel: true, vinculado: Boolean(r?.chat_hash) };
}

export async function convidar(ctx, usuario, canal) {
  const { config, assinanteId, usuarioId } = await titular(ctx, usuario, canal);
  const codigo = randomBytes(24).toString('base64url');
  const expiraEm = new Date(Date.now() + 300_000).toISOString();
  await transacao(ctx.registro, async (b) => {
    await travar(b, canal, assinanteId);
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

async function localizarConvite(registro, canal, hash) {
  return registro.um(
    'select ' + COLUNAS_VINCULO + ' from meta_vinculos where canal = $1 and convite_hash = $2 and expira_em > now()',
    [canal, hash],
  );
}

async function aceitarConvite(registro, canal, alvo, convite, chat) {
  try {
    return await transacao(registro, async (b) => {
      await travar(b, canal, alvo.assinante_id);
      const atual = await localizarConvite(b, canal, convite);
      if (atual?.vinculo_id !== alvo.vinculo_id || await localizarChat(b, canal, chat)) return false;
      return Boolean(await b.um(
        'update meta_vinculos set chat_hash = $1, vinculado_em = now(), convite_hash = null, expira_em = null'
        + ' where vinculo_id = $2 returning vinculo_id', [chat, alvo.vinculo_id],
      ));
    });
  } catch (erro) {
    if (erro.code === '23505') return false;
    throw erro;
  }
}

async function abrirDestino(ctx, vinculo, host) {
  const assinante = await ctx.registro.um('select * from assinantes where assinante_id = $1',
    [vinculo.assinante_id]);
  if (!temAcesso(assinante)) return null;
  const destino = await abrirContaDoChat(ctx, { ...vinculo, tenant: assinante.tenant }, host);
  if (destino) destino.url.hash = '/transacoes/conferir';
  return destino;
}

async function reservarEntrega(registro, evento, vinculoId) {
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
    + " and meta_entregas.tentar_apos <= now() returning lease, resposta",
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

async function processarMensagem(ctx, config, msg, vinculo, chat, convite, destino, buscar) {
  if (convite) {
    const ativo = vinculo.chat_hash || await aceitarConvite(ctx.registro, config.canal, vinculo, convite, chat);
    return ativo ? 'vinculo' : 'silencio';
  }

  // Uma entrega anterior ao vínculo não pode ser encaminhada a uma conta nova.
  if (msg.instante < Math.ceil(new Date(vinculo.vinculado_em).getTime() / 1000)) return 'silencio';
  let incompatível = msg.incompatível;
  let previa = false;
  const preparar = async (arquivo, tipo) => {
    const atual = await localizarChat(ctx.registro, config.canal, chat);
    if (atual?.vinculo_id !== vinculo.vinculo_id) return;
    await prepararPreviaVinculada(destino.db, { ...msg, tipo, remetente: chat }, arquivo, {
      canal: config.canal, ler: lerDocumento, extensoes: EXTENSOES_META,
    });
    previa = true;
  };
  for (const anexo of msg.anexos) {
    const arquivo = await baixarAnexoMeta(config, anexo, { buscar });
    if (arquivo) await preparar(arquivo, anexo.tipo === 'imagem' ? 'foto' : 'documento');
    else incompatível = true;
  }
  if (!msg.anexos.length && !incompatível && msg.texto) await preparar(null, 'texto');

  if (previa && incompatível) return 'previa_upload';
  if (previa) return 'previa';
  return incompatível ? 'upload' : 'silencio';
}

function textoDaResposta(resposta, destino) {
  if (resposta === 'vinculo') return 'Chat vinculado. Envie o comprovante e confirme a prévia no yFinnance.';
  const textos = [];
  if (resposta === 'previa' || resposta === 'previa_upload') {
    textos.push('Revise e confirme a prévia no yFinnance:\n' + destino.url.href);
  }
  if (resposta === 'upload' || resposta === 'previa_upload') {
    const upload = new URL(destino.url);
    upload.hash = '/transacoes/importar';
    textos.push('Para importar um extrato ou uma fatura que o chat não recebe, envie OFX, CSV ou PDF no yFinnance:\n' + upload.href);
  }
  return textos.join('\n\n');
}

export async function atenderMeta(ctx, config, mensagens, { host, buscar }) {
  for (const msg of mensagens) {
    const chat = hashMeta(config, 'chat', msg.remetente);
    const codigo = CONVITE.exec(msg.texto)?.[1];
    const convite = codigo && hashConvite(codigo);
    if (msg.texto.startsWith('/vincular') && !convite) continue;
    const vinculo = await localizarChat(ctx.registro, config.canal, chat)
      ?? (convite && await localizarConvite(ctx.registro, config.canal, convite));
    if (!vinculo) continue;

    const evento = hashMeta(config, 'entrega', msg.id);
    const reserva = await reservarEntrega(ctx.registro, evento, vinculo.vinculo_id);
    if (!reserva) continue;
    const { lease } = reserva;
    try {
      const destino = await abrirDestino(ctx, vinculo, host);
      const resposta = reserva.resposta ?? (destino
        ? await processarMensagem(ctx, config, msg, vinculo, chat, convite, destino, buscar)
        : 'silencio');
      if (!reserva.resposta) {
        await ctx.registro.executar(
          'update meta_entregas set resposta = $3 where evento_hash = $1 and lease = $2', [evento, lease, resposta],
        );
      }
      const atual = await localizarChat(ctx.registro, config.canal, chat);
      if (destino && resposta !== 'silencio' && atual?.vinculo_id === vinculo.vinculo_id) {
        await responderMeta(config, msg, textoDaResposta(resposta, destino), { buscar });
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
