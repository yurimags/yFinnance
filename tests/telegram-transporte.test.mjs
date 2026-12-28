import test from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import { iniciarLaco } from '../src/dominio/assistente.mjs';
import { editarMensagem, receberAtualizacoes, responder } from '../src/integracoes/telegram.mjs';

function configurar(t) {
  const anterior = process.env.TELEGRAM_BOT_TOKEN;
  process.env.TELEGRAM_BOT_TOKEN = '123:sintetico';
  t.after(() => {
    if (anterior == null) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = anterior;
  });
}

test('Telegram não propaga URL, token ou resposta livre nos erros', async t => {
  configurar(t);
  const rede = async url => { throw new Error(url); };
  await assert.rejects(responder(1, 'texto', { buscar: rede }), {
    message: 'Telegram sendMessage: falha de transporte',
  });
  const buscar = async () => Response.json({ ok: false, description: 'dado privado' }, { status: 403 });
  await assert.rejects(responder(1, 'texto', { buscar }), { message: 'Telegram sendMessage: HTTP 403' });
  const inconsistente = async () => Response.json({ ok: true }, { status: 503 });
  await assert.rejects(responder(1, 'texto', { buscar: inconsistente }), { message: 'Telegram sendMessage: HTTP 503' });
});

test('Telegram aceita edição já aplicada, mas preserva outros erros para reentrega', async t => {
  configurar(t);
  const resposta = (status, description = 'Bad Request: message is not modified: unchanged') =>
    async () => Response.json({ ok: false, description }, { status });
  assert.equal(await editarMensagem(1, 2, 'texto', { buscar: resposta(400) }), true);
  await assert.rejects(editarMensagem(1, 2, 'texto', { buscar: resposta(400, 'Bad Request: other') }), /HTTP 400/);
  await assert.rejects(editarMensagem(1, 2, 'texto', { buscar: resposta(503) }), /HTTP 503/);
  await assert.rejects(responder(1, 'texto', { buscar: resposta(400) }), /HTTP 400/);
});

test('Telegram mantém o prazo de polling mesmo com cancelamento externo', async t => {
  configurar(t);
  const externo = new AbortController();
  const limite = new AbortController();
  const timeout = t.mock.method(AbortSignal, 'timeout', () => limite.signal);
  let sinal;
  const buscar = async (_, opcoes) => {
    sinal = opcoes.signal;
    return Response.json({ ok: true, result: [] });
  };
  await receberAtualizacoes(0, { sinal: externo.signal, buscar });
  assert.deepEqual(timeout.mock.calls[0].arguments, [70000]);
  limite.abort();
  assert.equal(sinal.aborted, true);
  assert.equal(externo.signal.aborted, false);
  timeout.mock.restore();
  await receberAtualizacoes(0, { sinal: externo.signal, buscar });
  assert.equal(sinal.aborted, false);
  externo.abort();
  assert.equal(sinal.aborted, true);
});

test('Logs de polling ocultam remetente, callback e texto da exceção', { timeout: 3000 }, async t => {
  configurar(t);
  const anterior = process.env.TELEGRAM_CHAT_ID;
  process.env.TELEGRAM_CHAT_ID = '777777';
  t.after(() => {
    if (anterior == null) delete process.env.TELEGRAM_CHAT_ID;
    else process.env.TELEGRAM_CHAT_ID = anterior;
  });
  let saida = '';
  for (const fluxo of [process.stdout, process.stderr]) {
    t.mock.method(fluxo, 'write', trecho => { saida += String(trecho); return true; });
  }
  const db = {
    todos: async () => [{ chave: 'assistente_ativo', valor: '1' }],
    executar: async () => {},
    um: async sql => {
      if (sql.includes('assistente_offset')) return null;
      throw Object.assign(new Error('segredo_sintetico'), { code: '08006' });
    },
  };
  const toque = (id, data) => ({
    update_id: id, callback_query: { id: String(id), message: { chat: { id: 777777 } }, data },
  });
  const fim = Promise.withResolvers();
  let primeira = true;
  t.mock.method(globalThis, 'fetch', async url => {
    if (!url.endsWith('/getUpdates')) return Response.json({ ok: true, result: true });
    if (!primeira) {
      laco.parar();
      fim.resolve();
      return Response.json({ ok: true, result: [] });
    }
    primeira = false;
    return Response.json({ ok: true, result: [
      { update_id: 1, message: { chat: { id: 888888 }, text: 'oi' } },
      toque(2, 'privado_sintetico'), toque(3, 'privado_sintetico:3'),
    ] });
  });
  const laco = await iniciarLaco(db);
  try {
    await fim.promise;
    assert.match(saida, /chat não autorizado/);
    assert.match(saida, /toque tratado/);
    assert.match(saida, /falha ao processar mensagem sqlstate=08006/);
    assert.doesNotMatch(saida, /777777|888888|privado_sintetico|segredo_sintetico/);
  } finally {
    laco.parar();
  }
});
