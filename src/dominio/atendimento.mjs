import { transacao } from '../core/banco.mjs';
import { ErroDeDominio } from './contas.mjs';
import { registrarAdmin } from './auditoria.mjs';

const CATEGORIAS = new Set(['duvida', 'sugestao', 'problema', 'bug']);
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const LIMITE = 40;
const erro = (mensagem, status = 400) => new ErroDeDominio(mensagem, { status });

export function cliente(ctx, usuario) {
  if (!usuario?.sub) throw erro('Entre para usar o atendimento.', 401);
  if (!ctx.registro || !ctx.assinante) throw erro('Atendimento indisponível para esta conta.', 404);
  return { assinanteId: ctx.assinante.assinante_id, usuarioId: usuario.sub };
}

function dadosDaMensagem(corpo) {
  const texto = typeof corpo?.texto === 'string' ? corpo.texto.trim() : '';
  if (!texto || Array.from(texto).length > 3000 || texto.includes('\0')) {
    throw erro('Escreva uma mensagem de até 3.000 caracteres.');
  }
  if (typeof corpo?.chave_idempotencia !== 'string' || !UUID.test(corpo.chave_idempotencia)) {
    throw erro('Identificador da mensagem inválido.');
  }
  return { chave: corpo.chave_idempotencia, texto };
}

function filtroDoCliente(dono) {
  return dono ? {
    condicao: ' and c.assinante_id = $2 and c.usuario_id = $3', params: [dono.assinanteId, dono.usuarioId],
  } : { condicao: '', params: [] };
}

function publicarConversa(c) {
  return {
    protocolo: c.protocolo, categoria: c.categoria, atualizada_em: c.atualizada_em,
    ...(c.email ? { email: c.email } : {}),
  };
}

async function localizar(db, protocolo, dono) {
  if (!UUID.test(protocolo ?? '')) throw erro('Conversa não encontrada.', 404);
  const { condicao, params } = filtroDoCliente(dono);
  const conversa = await db.um(`select c.*, a.tenant ${dono ? '' : ', a.email'} from atendimento_conversas c
    join assinantes a using (assinante_id) where c.protocolo = $1${condicao}`, [protocolo, ...params]);
  if (!conversa) throw erro('Conversa não encontrada.', 404);
  return conversa;
}

export async function listar(db, dono, { deslocamento = 0 } = {}) {
  const inicio = Number(deslocamento);
  if (!Number.isSafeInteger(inicio) || inicio < 0) throw erro('Página inválida.');
  const { condicao, params } = filtroDoCliente(dono);
  const linhas = await db.todos(`select c.protocolo, c.categoria, c.atualizada_em ${dono ? '' : ', a.email'}
      from atendimento_conversas c ${dono ? '' : 'join assinantes a using (assinante_id)'}
     where true${condicao} order by c.atualizada_em desc, c.conversa_id desc limit ${LIMITE + 1} offset $1`,
  [inicio, ...params]);
  return { conversas: linhas.slice(0, LIMITE).map(publicarConversa),
    proxima_pagina: linhas.length > LIMITE ? inicio + LIMITE : null };
}

export async function abrir(db, protocolo, dono, { antes, depois } = {}) {
  const conversa = await localizar(db, protocolo, dono);
  const cursor = Number(antes ?? depois ?? 0);
  if ((antes !== undefined && depois !== undefined) || !Number.isSafeInteger(cursor) || cursor < 0) {
    throw erro('Página inválida.');
  }
  const novas = depois !== undefined;
  const mensagens = await db.todos(`select mensagem_id, autor, texto, criada_em from atendimento_mensagens
    where conversa_id = $1 and ($2::bigint = 0 or mensagem_id ${novas ? '>' : '<'} $2)
    order by mensagem_id ${novas ? 'asc' : 'desc'} limit ${LIMITE + 1}`, [conversa.conversa_id, cursor]);
  const pagina = mensagens.slice(0, LIMITE);
  if (!novas) pagina.reverse();
  return { conversa: publicarConversa(conversa), mensagens: pagina,
    antes: !novas && mensagens.length > LIMITE ? pagina[0].mensagem_id : null };
}

async function registrarMensagem(db, conversa, { chave, texto, autor }) {
  const anterior = await db.um('select autor, texto from atendimento_mensagens where conversa_id = $1 and chave = $2',
    [conversa.conversa_id, chave]);
  if (anterior) {
    if (anterior.autor !== autor || anterior.texto !== texto) throw erro('Esta mensagem já foi enviada com outro conteúdo.', 409);
    return false;
  }
  const agora = new Date().toISOString();
  await db.executar(`insert into atendimento_mensagens (conversa_id,chave,autor,texto,criada_em)
    values ($1,$2,$3,$4,$5)`, [conversa.conversa_id, chave, autor, texto, agora]);
  await db.executar('update atendimento_conversas set atualizada_em = $1 where conversa_id = $2',
    [agora, conversa.conversa_id]);
  return true;
}

async function travar(db, protocolo) {
  await db.um("select pg_advisory_xact_lock(hashtextextended('atendimento:' || $1, 0))", [protocolo]);
}

export async function criar(db, dono, corpo) {
  const { chave, texto } = dadosDaMensagem(corpo);
  if (!CATEGORIAS.has(corpo.categoria)) throw erro('Escolha uma categoria para a conversa.');
  return transacao(db, async (b) => {
    await travar(b, chave);
    let conversa;
    try { conversa = await localizar(b, chave, dono); }
    catch (e) { if (e.status !== 404) throw e; }
    if (conversa && conversa.categoria !== corpo.categoria) throw erro('A categoria desta conversa já foi definida.', 409);
    if (!conversa) {
      try {
        conversa = await b.um(`insert into atendimento_conversas (protocolo,assinante_id,usuario_id,categoria,atualizada_em)
          values ($1,$2,$3,$4,$5) returning *`, [chave, dono.assinanteId, dono.usuarioId, corpo.categoria, new Date().toISOString()]);
      } catch (e) {
        if (e.code !== '23505') throw e;
        throw erro('Não foi possível iniciar a conversa com este identificador.', 409);
      }
    }
    await registrarMensagem(b, conversa, { chave, texto, autor: 'cliente' });
    return { protocolo: conversa.protocolo };
  });
}

export async function responder(db, protocolo, dono, admin, corpo) {
  const mensagem = dadosDaMensagem(corpo);
  return transacao(db, async (b) => {
    const conversa = await localizar(b, protocolo, dono);
    await travar(b, protocolo);
    const nova = await registrarMensagem(b, conversa, { ...mensagem, autor: admin ? 'equipe' : 'cliente' });
    if (nova && admin) await registrarAdmin(b, {
      adminId: admin.admin_id, adminEmail: admin.email, acao: 'atendimento:responder',
      alvoTenant: conversa.tenant, contexto: conversa.protocolo,
    });
    return { enviada: true };
  });
}
