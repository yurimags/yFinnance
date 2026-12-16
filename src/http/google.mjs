import * as vinculo from '../dominio/google-vinculo.mjs';
import { REFRESH_DIAS } from '../dominio/auth.mjs';
import { registrarLogin } from '../dominio/uso-admin.mjs';
import { cookieDeRefresh, lerCookie } from './seguranca.mjs';
import * as log from '../core/log.mjs';

const COOKIE_GOOGLE = '__Host-yf_google';

function cookie(navegador, segundos) {
  // __Host exige Path=/ e ausência de Domain para impedir injeção do cookie por subdomínios.
  return `${COOKIE_GOOGLE}=${navegador}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${segundos}`;
}

export function disponivel({ ctx, req }) {
  const origem = ctx.resolvedor?.origemCadastro;
  return Boolean(ctx.googleOidc && ctx.registro && origem && req.headers.host === new URL(origem).host);
}

export function dica(args) {
  return disponivel(args) ? { google_disponivel: true } : {};
}

function exigirDisponivel(args) {
  if (!disponivel(args)) throw Object.assign(new Error('Google indisponível neste endereço.'), { status: 404 });
}

function respostaDeInicio(ctx, fluxo) {
  return { url: ctx.googleOidc.autorizar(fluxo), __cookie: cookie(fluxo.navegador, vinculo.SEGUNDOS_DO_ESTADO) };
}

export async function iniciarEntrada(args) {
  exigirDisponivel(args);
  const { ctx } = args;
  return respostaDeInicio(ctx, await vinculo.iniciar(ctx.registro));
}

function exigirTitular(args) {
  exigirDisponivel(args);
  if (!args.ctx.caminhoAuth || !args.ctx.assinante || !args.usuario) {
    throw Object.assign(new Error('Faça login primeiro.'), { status: 401 });
  }
}

export async function estadoDoVinculo(args) {
  exigirTitular(args);
  const { ctx, usuario } = args;
  return { vinculado: await vinculo.vinculado(ctx.registro, ctx.assinante.assinante_id, usuario.sub) };
}

export async function iniciarVinculo(args) {
  exigirTitular(args);
  const { ctx, db, corpo, usuario } = args;
  const assinanteId = ctx.assinante.assinante_id;
  const prova = await vinculo.confirmarSenha(db, usuario, corpo?.senha);
  const resolvido = { tenant: ctx.tenant, preparado: { db } };
  const fluxo = await vinculo.iniciarVinculo(ctx.registro, resolvido, assinanteId, prova);
  return respostaDeInicio(ctx, fluxo);
}

export async function desvincular(args) {
  exigirTitular(args);
  const { ctx, db, corpo, usuario } = args;
  const prova = await vinculo.confirmarSenha(db, usuario, corpo?.senha);
  const resolvido = { tenant: ctx.tenant, preparado: { db } };
  await vinculo.desvincular(ctx.registro, resolvido, ctx.assinante.assinante_id, prova);
  return { vinculado: false };
}

function destino(estado, tenant, perfil = false) {
  const busca = new URLSearchParams();
  if (tenant) busca.set('conta', tenant);
  busca.set('google', estado);
  return '/?' + busca + (perfil ? '#/google' : '');
}

async function concluirEntrada(ctx, req, sub, cookies) {
  const conta = await vinculo.contaDoVinculo(ctx.registro, sub);
  if (!conta) return destino('sem-vinculo');
  const resolvido = await ctx.resolvedor.resolver(req.headers.host, conta.tenant);
  const sessao = await vinculo.abrirSessao(ctx.registro, resolvido, conta, sub, {
    userAgent: req.headers['user-agent'] ?? '', ip: req.socket?.remoteAddress ?? '',
  });
  await registrarLogin(ctx.registro, resolvido.assinante);
  cookies.push(cookieDeRefresh(sessao.refresh.token, {
    segundos: REFRESH_DIAS * 86400, seguro: ctx.cookieSeguro, caminho: '/api/t/' + conta.tenant + '/auth',
  }));
  return destino('ok', conta.tenant);
}

export async function retorno(args) {
  exigirDisponivel(args);
  const { ctx, req, query } = args;
  const cookies = [];
  let tenantDoVinculo;
  const redirecionar = (__redirecionar) => ({ __redirecionar, __cookie: cookies });
  const erro = () => redirecionar(destino('erro', tenantDoVinculo, Boolean(tenantDoVinculo)));
  try {
    const estado = await vinculo.consumir(ctx.registro, query.state, lerCookie(req, COOKIE_GOOGLE));
    if (!estado) return erro();
    cookies.push(cookie('', 0));
    if (estado.assinante_id) tenantDoVinculo = (await vinculo.contaDoEstado(ctx.registro, estado.assinante_id))?.tenant;

    const codigo = query.code;
    if (query.error !== undefined || typeof codigo !== 'string' || codigo.length < 1 || codigo.length > 2048) return erro();
    if (estado.assinante_id && !tenantDoVinculo) return erro();

    const sub = await ctx.googleOidc.trocar({ codigo, emissor: query.iss, nonce: estado.nonce, verificador: estado.verificador });
    if (!tenantDoVinculo) return redirecionar(await concluirEntrada(ctx, req, sub, cookies));

    const resolvido = await ctx.resolvedor.resolver(req.headers.host, tenantDoVinculo);
    await vinculo.vincular(ctx.registro, resolvido, estado, sub);
    return redirecionar(destino('vinculado', tenantDoVinculo, true));
  } catch {
    log.aviso('google', 'Não foi possível concluir o fluxo de autenticação.');
    return erro();
  }
}
