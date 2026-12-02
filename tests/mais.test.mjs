import test from 'node:test';
import assert from 'node:assert/strict';
import { textoDoAssistente } from '../src/web/mais.js';

test('o texto do Telegram distingue falha, desligado, escuta e configuração sem escuta', () => {
  assert.match(textoDoAssistente(null), /Não foi possível/);
  assert.match(textoDoAssistente({ ativo: false }), /desligado/);
  assert.match(textoDoAssistente({ ativo: true, laco: { rodando: false } }), /sem escuta/);
  assert.match(textoDoAssistente({ ativo: true, laco: { rodando: true }, lancadas: 2 }), /2 lançamentos/);
});
