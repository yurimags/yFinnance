import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { INICIO_CADASTRO_GOOGLE, INICIO_GOOGLE_DESKTOP, INICIO_GOOGLE_WEB } from '../../src/http/google.mjs';
import servir from '../../api/proxy.mjs';
import {ambienteHospedado} from '../../src/core/ambiente-hospedado.mjs';
import { checarEntrega } from '../../src/http/checagem-entrega.mjs';

// NETLIFY/CONTEXT são variáveis do build, sem garantia no runtime. Só o Context
// da plataforma identifica o deploy; nenhum header/URL do visitante decide isto.
export function configurarAmbienteNetlify(contexto, env = process.env) {
  const deploy = contexto?.deploy?.context;
  if (!['production', 'deploy-preview', 'branch-deploy'].includes(deploy)) {
    throw Error('Contexto Netlify indisponível');
  }
  if ((env.NETLIFY && !['true', '1'].includes(env.NETLIFY)) || (env.CONTEXT && env.CONTEXT !== deploy)) {
    throw Error('Contexto Netlify conflitante');
  }
  ambienteHospedado({...env, NETLIFY: 'true', CONTEXT: deploy});
  env.NETLIFY = 'true';
  env.CONTEXT = deploy;
}

function redeDoCliente(ip) {
  if (typeof ip !== 'string') return null;
  const familia = isIP(ip);
  if (familia === 4) return 'v4:' + ip;
  if (familia !== 6 || ip.includes('%')) return null;
  const ipv6 = new URL('http://[' + ip + ']/').hostname.slice(1, -1);
  // A mesma conexão IPv4 pode chegar representada como endereço IPv6 mapeado.
  const mapeado = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(ipv6);
  if (mapeado) {
    const a = Number.parseInt(mapeado[1], 16);
    const b = Number.parseInt(mapeado[2], 16);
    return 'v4:' + [a >> 8, a & 255, b >> 8, b & 255].join('.');
  }
  // Agrupa um prefixo /64 mesmo quando o dispositivo troca o endereço temporário.
  const [esquerda, direita] = ipv6.split('::');
  const prefixo = esquerda ? esquerda.split(':') : [];
  if (direita !== undefined) {
    const final = direita ? direita.split(':') : [];
    prefixo.push(...Array(8 - prefixo.length - final.length).fill('0'), ...final);
  }
  return 'v6:' + prefixo.slice(0, 4).join(':');
}

export function origensDeRequisicaoGoogle(request, contexto, env = process.env, agora = Date.now()) {
  const caminho = new URL(request.url).pathname;
  const inicioWeb = request.method === 'POST' && [INICIO_GOOGLE_WEB, INICIO_CADASTRO_GOOGLE].includes(caminho);
  const inicioDesktop = request.method === 'GET' && caminho === INICIO_GOOGLE_DESKTOP;
  if (!inicioWeb && !inicioDesktop) return null;

  // O contexto da plataforma é a origem de confiança. Nunca use X-Forwarded-For aqui.
  const rede = redeDoCliente(contexto?.ip);
  const chave = env.YF_SEGREDO_ACCESS?.trim();
  if (!rede || !chave) return undefined;

  const dia = Math.floor(agora / 86_400_000);
  // Persiste só o pseudônimo de hoje. Os dias adjacentes preservam a janela
  // de dez minutos ao cruzar meia-noite ou durante pequenas diferenças de relógio.
  return [dia, dia - 1, dia + 1].map((periodo) => createHmac('sha256', chave)
    .update(JSON.stringify(['yf-google-origem-v1', env.YF_AMBIENTE, periodo, rede]))
    .digest('base64url'));
}

// Netlify fornece (Request, Context). Context não é o ServerResponse do Node.
// O adaptador comum já traduz Request/Response e preserva os bytes do webhook.
export default async function handler(request, contexto) {
  let origensGoogle;
  try {
    configurarAmbienteNetlify(contexto);
    if (new URL(request.url).pathname === '/api/interno/entrega') return checarEntrega(request);
    origensGoogle = origensDeRequisicaoGoogle(request, contexto);
    if (origensGoogle === undefined) throw Error('Origem da conexão indisponível');
  } catch {
    return Response.json({erro: 'serviço temporariamente indisponível'}, {
      status: 503, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'},
    });
  }
  return servir(request, undefined, origensGoogle);
}

export const config = {path: ['/api', '/api/*']};
