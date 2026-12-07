import servir from '../../api/proxy.mjs';
import {ambienteHospedado} from '../../src/core/ambiente-hospedado.mjs';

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

// Netlify fornece (Request, Context). Context não é o ServerResponse do Node.
// O adaptador comum já traduz Request/Response e preserva os bytes do webhook.
export default async function handler(request, contexto) {
  try { configurarAmbienteNetlify(contexto); }
  catch {
    return Response.json({erro: 'serviço temporariamente indisponível'}, {
      status: 503, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'},
    });
  }
  return servir(request);
}

export const config = {path: ['/api', '/api/*']};
