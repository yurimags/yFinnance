import * as vinculo from '../dominio/google-vinculo.mjs';
import { REFRESH_DIAS } from '../dominio/auth.mjs';
import { registrarLogin } from '../dominio/uso-admin.mjs';
import { cookieDeRefresh, lerCookie } from './seguranca.mjs';
import * as log from '../core/log.mjs';
import { escolhaCadastroGoogle, confirmarIdentidadeGoogle } from './cadastro.mjs';

const COOKIE_GOOGLE = '__Host-yf_google';
const COOKIE_GOOGLE_DESKTOP = '__Host-yf_google_desktop';
export const INICIO_GOOGLE_WEB = '/api/cadastro/google/iniciar';
export const INICIO_CADASTRO_GOOGLE = '/api/cadastro/google/criar';
export const INICIO_GOOGLE_DESKTOP = '/api/cadastro/google/desktop/iniciar';
export const RESGATE_GOOGLE_DESKTOP = '/api/cadastro/google/desktop/resgatar';
const TOKEN_DESKTOP = '[A-Za-z0-9_-]{43}';
const RETORNO_DESKTOP = new RegExp(
  `^http://127\\.0\\.0\\.1:([1-9][0-9]{3,4})/yfinnance/google/${TOKEN_DESKTOP}\\?(?:codigo=${TOKEN_DESKTOP}|erro=1)$`,
);

export function destinoGoogleDesktopValido(destino) {
  const campos = typeof destino === 'string' && RETORNO_DESKTOP.exec(destino);
  return Boolean(campos && campos[0] === destino && Number(campos[1]) >= 1024 && Number(campos[1]) <= 65535);
}

function cookie(navegador, segundos, nome = COOKIE_GOOGLE) {
  // __Host exige Path=/ e ausência de Domain para impedir injeção do cookie por subdomínios.
  return `${nome}=${navegador}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${segundos}`;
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
  const { ctx, req } = args;
  return respostaDeInicio(ctx, await vinculo.iniciar(ctx.registro, req.origensGoogle));
}

export async function iniciarCadastro(args) {
  exigirDisponivel(args);
  const { ctx, req } = args;
  const escolha = escolhaCadastroGoogle(args);
  return respostaDeInicio(ctx, await vinculo.iniciarCadastro(ctx.registro, escolha, req.origensGoogle));
}

export async function iniciarEntradaDesktop(args) {
  exigirDisponivel(args);
  const { ctx, req, query } = args;
  if (req.headers['sec-fetch-mode'] !== 'navigate' || req.headers['sec-fetch-dest'] !== 'document'
      || (req.headers.origin && req.headers.origin !== ctx.resolvedor.origemCadastro)) {
    throw Object.assign(new Error('Abra a entrada do yFinnance Desktop no navegador do sistema.'), { status: 403 });
  }
  const fluxo = await vinculo.iniciarDesktop(ctx.registro, query, req.origensGoogle);
  return {
    __redirecionar: ctx.googleOidc.autorizar(fluxo),
    __cookie: cookie(fluxo.navegador, vinculo.SEGUNDOS_DO_ESTADO, COOKIE_GOOGLE_DESKTOP),
  };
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

function destinoCadastro(estado, mercado) {
  return '/?' + new URLSearchParams({ cadastro: '1', mercado, google: estado });
}

function metadadosDaSessao(req) {
  return { userAgent: req.headers['user-agent'] ?? '', ip: req.socket?.remoteAddress ?? '' };
}

function cookieDaSessao(ctx, sessao, tenant) {
  return cookieDeRefresh(sessao.refresh.token, {
    segundos: REFRESH_DIAS * 86400, seguro: ctx.cookieSeguro, caminho: '/api/t/' + tenant + '/auth',
  });
}

async function concluirEntrada(ctx, req, sub, cookies, estado) {
  const conta = await vinculo.contaDoVinculo(ctx.registro, sub);
  if (!conta) return estado.desktop_porta ? destinoDesktop(estado) : destino('sem-vinculo');
  const resolvido = await ctx.resolvedor.resolver(req.headers.host, conta.tenant);
  if (estado.desktop_porta) {
    const codigo = await vinculo.emitirCodigoDesktop(ctx.registro, resolvido, conta, sub, estado.estado_hash);
    return destinoDesktop(estado, codigo);
  }
  const sessao = await vinculo.abrirSessao(ctx.registro, resolvido, conta, sub, metadadosDaSessao(req));
  await registrarLogin(ctx.registro, resolvido.assinante);
  cookies.push(cookieDaSessao(ctx, sessao, conta.tenant));
  return destino('ok', conta.tenant);
}

function destinoDesktop(estado, codigo) {
  return 'http://127.0.0.1:' + estado.desktop_porta + '/yfinnance/google/' + estado.desktop_retorno
    + (codigo ? '?codigo=' + codigo : '?erro=1');
}

export async function resgatarEntradaDesktop(args) {
  exigirDisponivel(args);
  const { ctx, req, corpo } = args;
  const { codigo, verificador } = corpo ?? {};
  const conta = await vinculo.conferirCodigoDesktop(ctx.registro, codigo, verificador);
  if (!conta) throw Object.assign(new Error('Autorização inválida ou expirada.'), { status: 401 });
  const resolvido = await ctx.resolvedor.resolver(req.headers.host, conta.tenant);
  const sessao = await vinculo.resgatarSessaoDesktop(
    ctx.registro, resolvido, conta.assinante_id, codigo, verificador, metadadosDaSessao(req),
  );
  await registrarLogin(ctx.registro, resolvido.assinante);
  return { url: destino('ok', conta.tenant), __cookie: cookieDaSessao(ctx, sessao, conta.tenant) };
}

export async function retorno(args) {
  exigirDisponivel(args);
  const { ctx, req, query } = args;
  const cookies = [];
  let tenantDoVinculo;
  let estado;
  const redirecionar = (__redirecionar) => ({ __redirecionar, __cookie: cookies });
  const erro = () => {
    if (estado?.desktop_porta) return redirecionar(destinoDesktop(estado));
    if (estado?.cadastro_plano) return redirecionar(destinoCadastro('cadastro-erro', estado.cadastro_mercado));
    return redirecionar(destino('erro', tenantDoVinculo, Boolean(tenantDoVinculo)));
  };
  try {
    estado = await vinculo.consumir(ctx.registro, query.state, {
      navegador: lerCookie(req, COOKIE_GOOGLE), navegadorDesktop: lerCookie(req, COOKIE_GOOGLE_DESKTOP),
    });
    if (!estado) return erro();
    cookies.push(cookie('', 0, estado.desktop_porta ? COOKIE_GOOGLE_DESKTOP : COOKIE_GOOGLE));
    if (estado.assinante_id) tenantDoVinculo = (await vinculo.contaDoEstado(ctx.registro, estado.assinante_id))?.tenant;

    const codigo = query.code;
    if (query.error !== undefined || typeof codigo !== 'string' || codigo.length < 1 || codigo.length > 2048) return erro();
    if (estado.assinante_id && !tenantDoVinculo) return erro();

    const cadastro = Boolean(estado.cadastro_plano);
    const identidade = await ctx.googleOidc.trocar({
      codigo, emissor: query.iss, nonce: estado.nonce, verificador: estado.verificador, cadastro,
    });
    if (cadastro) {
      const resultado = await confirmarIdentidadeGoogle(args, estado, identidade);
      if (resultado.cookies) cookies.push(...resultado.cookies);
      return redirecionar(destinoCadastro(resultado.estado, resultado.mercado));
    }
    const sub = identidade;
    if (!tenantDoVinculo) return redirecionar(await concluirEntrada(ctx, req, sub, cookies, estado));

    const resolvido = await ctx.resolvedor.resolver(req.headers.host, tenantDoVinculo);
    await vinculo.vincular(ctx.registro, resolvido, estado, sub);
    return redirecionar(destino('vinculado', tenantDoVinculo, true));
  } catch {
    log.aviso('google', 'Não foi possível concluir o fluxo de autenticação.');
    return erro();
  }
}
