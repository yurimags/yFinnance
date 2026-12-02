import test from 'node:test';
import assert from 'node:assert/strict';
import { textoDoAssistente, tenantDaSessao } from '../src/web/mais.js';

test('o texto do Telegram distingue falha, desligado, escuta e configuração por webhook', () => {
  assert.match(textoDoAssistente(null), /Não foi possível/);
  assert.match(textoDoAssistente({ ativo: false }), /desligado/);
  assert.match(textoDoAssistente({}), /Não foi possível/);
  assert.match(textoDoAssistente({ ativo: true, configurado: false }), /falta configurar/);
  const webhook = { ativo: true, configurado: true, laco: { rodando: false, motivo: null }, lancadas: 2 };
  assert.match(textoDoAssistente(webhook), /ligado nas configurações.*2 lançamentos/);
  assert.match(textoDoAssistente({ ativo: true, laco: { rodando: true }, lancadas: 2 }), /2 lançamentos/);
});

test('a exclusão usa o tenant da sessão multi-assinante', () => {
  const sessao = (dados) => `cabecalho.${Buffer.from(JSON.stringify(dados)).toString('base64url')}.assinatura`;
  assert.equal(tenantDaSessao(sessao({ ten: 't-galeria' })), 't-galeria');
  for (const token of [null, 'ilegível', 'a.b.c', sessao({}), sessao({ ten: 'in.valido' })]) {
    assert.equal(tenantDaSessao(token), null);
  }
});
