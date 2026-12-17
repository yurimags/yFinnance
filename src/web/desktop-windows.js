import { t } from './idioma.js';

const PROVA = /^[a-zA-Z0-9_-]{43}$/;
const CONTA = /^[a-z0-9][a-z0-9-]{2,55}$/;
// O aplicativo encerra a autorização após 5 minutos. Este prazo só cobre a ausência da resposta nativa.
const esperaDaRespostaNativaMs = 5 * 60 * 1000 + 15000;
export const GOOGLE_DESKTOP_EXPIRADO = 'google-desktop-expirado';

export function usaJanelaWindows() {
  return globalThis.window?.yFinnanceDesktop === true
    && typeof globalThis.window?.chrome?.webview?.postMessage === 'function';
}

export function gerenciarGoogleNoWindows() {
  window.chrome.webview.postMessage('gerenciar-google-desktop');
}

function erroDaEntrada() {
  return new Error(t('Não foi possível concluir a entrada no aplicativo.', 'Could not finish signing in to the app.'));
}

function erroDeExpiracao() {
  return Object.assign(new Error(t('A entrada com Google expirou.', 'Google sign-in expired.')), {
    code: GOOGLE_DESKTOP_EXPIRADO,
  });
}

function receberProva(sinal) {
  const ponte = window.chrome.webview;
  return new Promise((resolve, reject) => {
    const limpar = () => {
      clearTimeout(prazo);
      ponte.removeEventListener('message', receber);
      sinal?.removeEventListener('abort', cancelar);
    };
    const receber = ({ data }) => {
      if (data?.tipo !== 'google-desktop') return;
      limpar();
      if (data.erro === true && data.motivo === 'expirado') {
        reject(erroDeExpiracao());
        return;
      }
      if (data.erro || typeof data.codigo !== 'string' || typeof data.verificador !== 'string'
          || !PROVA.test(data.codigo) || !PROVA.test(data.verificador)) {
        reject(erroDaEntrada());
        return;
      }
      resolve({ codigo: data.codigo, verificador: data.verificador });
    };
    const encerrarEspera = (erro) => {
      limpar();
      try { ponte.postMessage('cancelar-google-desktop'); } catch { /* O aplicativo já pode ter fechado. */ }
      reject(erro);
    };
    const cancelar = () => encerrarEspera(erroDaEntrada());
    const prazo = setTimeout(() => encerrarEspera(erroDeExpiracao()), esperaDaRespostaNativaMs);
    if (sinal?.aborted) {
      cancelar();
      return;
    }
    sinal?.addEventListener('abort', cancelar, { once: true });
    ponte.addEventListener('message', receber);
    try { ponte.postMessage('iniciar-google-desktop'); }
    catch (e) { limpar(); reject(e); }
  });
}

export async function entrarComGoogleNoWindows(requisitar, { sinal, aoRetornar } = {}) {
  const prova = await receberProva(sinal);
  if (sinal?.aborted) throw erroDaEntrada();
  aoRetornar?.();
  const r = await requisitar('/api/cadastro/google/desktop/resgatar', { metodo: 'POST', corpo: prova });
  const destino = typeof r?.url === 'string' && r.url.startsWith('/?') ? new URL(r.url, location.origin) : null;
  if (destino?.origin !== location.origin || destino.pathname !== '/' || destino.hash
      || !CONTA.test(destino.searchParams.get('conta') ?? '') || destino.searchParams.get('google') !== 'ok') {
    throw erroDaEntrada();
  }
  location.assign('/?' + new URLSearchParams({ conta: destino.searchParams.get('conta'), google: 'ok' }));
}
