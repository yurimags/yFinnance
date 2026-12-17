import assert from 'node:assert/strict';
import { test } from 'node:test';
import { entrarComGoogleNoWindows, usaJanelaWindows } from '../src/web/desktop-windows.js';

const codigo = 'a'.repeat(43);
const verificador = 'b'.repeat(43);
const aceito = { tipo: 'google-desktop', codigo, verificador };

function montarJanela(t) {
  const mensagens = [];
  const destinos = [];
  const webview = new EventTarget();
  webview.postMessage = (mensagem) => mensagens.push(mensagem);
  const windowAnterior = globalThis.window;
  const locationAnterior = globalThis.location;
  globalThis.window = { yFinnanceDesktop: true, chrome: { webview } };
  globalThis.location = { origin: 'https://yfinnance-hml.ytech.app.br', assign: (url) => destinos.push(url) };
  t.after(() => {
    globalThis.window = windowAnterior;
    globalThis.location = locationAnterior;
  });
  return {
    mensagens, destinos,
    receber: (data) => webview.dispatchEvent(new MessageEvent('message', { data })),
  };
}

test('o navegador só usa o fluxo Windows com a marca da janela nativa', (t) => {
  montarJanela(t);
  assert.equal(usaJanelaWindows(), true);
  globalThis.window.yFinnanceDesktop = false;
  assert.equal(usaJanelaWindows(), false);
});

test('a página aceita somente a resposta do fluxo nativo e navega para a conta interna', async (t) => {
  const janela = montarJanela(t);
  const pedidos = [];
  const andamento = entrarComGoogleNoWindows(async (...args) => {
    pedidos.push(args);
    return { url: '/?conta=qa-desktop&google=ok' };
  });
  janela.receber({ ...aceito, tipo: 'outra-mensagem' });
  assert.deepEqual(pedidos, []);
  janela.receber(aceito);
  await andamento;
  janela.receber(aceito);
  assert.deepEqual(janela.mensagens, ['iniciar-google-desktop']);
  assert.deepEqual(pedidos, [['/api/cadastro/google/desktop/resgatar', { metodo: 'POST', corpo: { codigo, verificador } }]]);
  assert.deepEqual(janela.destinos, ['/?conta=qa-desktop&google=ok']);
});

test('cancelar libera a tela e descarta uma resposta tardia da janela do navegador', async (t) => {
  const janela = montarJanela(t);
  const autorizacao = new AbortController();
  const andamento = entrarComGoogleNoWindows(() => assert.fail('cancelamento não resgata a sessão'), {
    sinal: autorizacao.signal,
  });
  autorizacao.abort();
  janela.receber(aceito);
  await assert.rejects(andamento, /entrada no aplicativo/);
  assert.deepEqual(janela.mensagens, ['iniciar-google-desktop', 'cancelar-google-desktop']);
  assert.deepEqual(janela.destinos, []);
});

test('o prazo de reserva encerra a espera quando a janela nativa não responde', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const janela = montarJanela(t);
  const andamento = entrarComGoogleNoWindows(() => assert.fail('expiração não resgata a sessão'));
  const expirou = assert.rejects(andamento, { code: 'google-desktop-expirado' });
  t.mock.timers.tick(305_000);
  assert.deepEqual(janela.mensagens, ['iniciar-google-desktop']);
  t.mock.timers.tick(10_000);
  await expirou;
  janela.receber(aceito);
  assert.deepEqual(janela.mensagens, ['iniciar-google-desktop', 'cancelar-google-desktop']);
  assert.deepEqual(janela.destinos, []);
});

test('uma resposta sem prova ou um destino externo não abre a janela de conta', async (t) => {
  const janela = montarJanela(t);
  let andamento = entrarComGoogleNoWindows(() => assert.fail('resposta inválida não resgata a sessão'));
  janela.receber({ ...aceito, verificador: null });
  await assert.rejects(andamento, /entrada no aplicativo/);

  andamento = entrarComGoogleNoWindows(async () => ({ url: 'https://outro.example/?conta=qa-desktop&google=ok' }));
  janela.receber(aceito);
  await assert.rejects(andamento, /entrada no aplicativo/);
  assert.deepEqual(janela.destinos, []);
});
