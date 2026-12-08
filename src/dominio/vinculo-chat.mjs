import { porTenant, temAcesso } from '../core/assinantes.mjs';
import { porId } from './auth.mjs';
import { ErroDeDominio } from './contas.mjs';

export async function titularDoChat(ctx, usuario, canal) {
  const u = usuario?.sub && await porId(ctx.db, usuario.sub);
  if (!u?.ativo) throw new ErroDeDominio('entre na sua conta para vincular o ' + canal, { status: 401 });
  const assinante = await porTenant(ctx.registro, ctx.tenant);
  if (!assinante) throw new ErroDeDominio('assinante não encontrado', { status: 404 });
  return { assinanteId: assinante.assinante_id, usuarioId: u.usuario_id, assinante };
}

export async function abrirContaDoChat(ctx, vinculo, host) {
  if (!vinculo || (!ctx.resolvedor && vinculo.tenant !== ctx.tenant)) return null;
  const resolvido = ctx.resolvedor ? await ctx.resolvedor.resolverChatVinculado(vinculo.tenant) : null;
  if (ctx.resolvedor && !temAcesso(resolvido?.assinante)) return null;
  const db = resolvido?.preparado.db ?? ctx.db;
  const usuario = await porId(db, vinculo.usuario_id);
  if (!usuario?.ativo) return null;
  const origem = ctx.resolvedor?.origemCadastro
    ?? 'https://' + (ctx.resolvedor?.dominio ? vinculo.tenant + '.' + ctx.resolvedor.dominio : host);
  const url = new URL(origem);
  if (ctx.resolvedor?.origemCadastro) url.searchParams.set('conta', vinculo.tenant);
  return { db, url, idioma: usuario.idioma === 'en-US' ? 'en-US' : 'pt-BR' };
}
