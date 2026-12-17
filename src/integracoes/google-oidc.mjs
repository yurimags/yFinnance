import { createHash } from 'node:crypto';
import { createRemoteJWKSet, customFetch, jwtVerify } from 'jose';

export const RETORNO_GOOGLE = '/api/cadastro/google/retorno';
const EMISSORES = ['https://accounts.google.com', 'accounts.google.com'];
const AUTORIZACAO = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const JWK = 'https://www.googleapis.com/oauth2/v3/certs';

function emailVerificadoPeloGoogle(payload) {
  if (payload.email_verified !== true || typeof payload.email !== 'string') return null;
  const email = payload.email.trim().toLowerCase();
  if (email.length > 254 || !/^[^@\s<>,;"]+@[^@\s<>,;"]+\.[^@\s<>,;"]+$/.test(email)) return null;
  const dominio = email.slice(email.lastIndexOf('@') + 1);
  return dominio === 'gmail.com' || (typeof payload.hd === 'string' && payload.hd.toLowerCase() === dominio)
    ? email : null;
}

export function criarGoogleOidc({ clientId, clientSecret, origem }, buscar = globalThis.fetch) {
  const retorno = origem + RETORNO_GOOGLE;
  const chaves = createRemoteJWKSet(new URL(JWK), { [customFetch]: buscar });

  return {
    autorizar({ estado, nonce, verificador, cadastro }) {
      const url = new URL(AUTORIZACAO);
      url.search = new URLSearchParams({
        client_id: clientId, redirect_uri: retorno, response_type: 'code', scope: cadastro ? 'openid email' : 'openid',
        state: estado, nonce, prompt: 'select_account', code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verificador).digest('base64url'),
      });
      return url.href;
    },
    async trocar({ codigo, emissor, nonce, verificador, cadastro }) {
      if (emissor !== undefined && !EMISSORES.includes(emissor)) throw new Error('Resposta Google inválida.');
      const resposta = await buscar(TOKEN, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
        body: new URLSearchParams({
          grant_type: 'authorization_code', code: codigo, code_verifier: verificador,
          client_id: clientId, client_secret: clientSecret, redirect_uri: retorno,
        }),
      });
      if (!resposta.ok) throw new Error('Não foi possível confirmar a entrada com Google.');
      const { id_token: token } = await resposta.json();
      if (typeof token !== 'string' || token.length > 8192) throw new Error('Resposta Google inválida.');
      const { payload } = await jwtVerify(token, chaves, {
        algorithms: ['RS256'], issuer: EMISSORES, audience: clientId,
        requiredClaims: ['exp', 'iat', 'sub', 'nonce'], maxTokenAge: '10 minutes', clockTolerance: 30,
      });
      if (payload.aud !== clientId || (payload.azp !== undefined && payload.azp !== clientId)
        || payload.nonce !== nonce || typeof payload.sub !== 'string' || !/^[\x21-\x7e]{1,255}$/.test(payload.sub)) {
        throw new Error('Resposta Google inválida.');
      }
      return cadastro ? { sub: payload.sub, email: emailVerificadoPeloGoogle(payload) } : payload.sub;
    },
  };
}
