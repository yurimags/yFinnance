import assert from 'node:assert/strict';
import test from 'node:test';
import { pedirJsonOpenRouter } from '../src/integracoes/openrouter.mjs';
import { esquemaDoPlano, validarPlano } from '../src/dominio/plano-chat-financeiro.mjs';

const config = {
  chave: 'chave-sintetica',
  modelo: 'scaledown/toolcall:free',
  planoPorFerramenta: true,
  messages: [{ role: 'user', content: 'quanto gastei no mes passado' }],
  response_format: { type: 'json_schema', json_schema: { name: 'plano_chat_financeiro', strict: true, schema: esquemaDoPlano } },
};
const plano = {
  acao: 'consulta', ferramenta: 'total', periodo: { tipo: 'mes_relativo', deslocamento: -1, de: null, ate: null },
  comparacao: null, categoria: null, destinatario: null, limite: null, continuar: false, motivo: null,
};
const chamada = { type: 'function', function: { name: 'plano_chat_financeiro', arguments: JSON.stringify(plano) } };
const resposta = chamadas => Response.json({
  choices: [{ message: { content: null, tool_calls: chamadas } }], usage: { cost: 0 },
});

test('o modelo gratuito de plano usa só o endpoint ZDR e produz um recorte computado no servidor', async () => {
  const r = await pedirJsonOpenRouter(config, { buscar: async (url, opcoes) => {
    const corpo = JSON.parse(opcoes.body);
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(corpo.model, config.modelo);
    assert.deepEqual(corpo.provider, { require_parameters: true, data_collection: 'deny', zdr: true,
      only: ['scaledown/us'], allow_fallbacks: false });
    assert.deepEqual(corpo.tool_choice, { type: 'function', function: { name: 'plano_chat_financeiro' } });
    assert.deepEqual(corpo.tools[0].function.parameters, esquemaDoPlano);
    assert.equal(Object.hasOwn(corpo, 'max_tokens'), false, 'o endpoint não anuncia max_tokens');
    return resposta([chamada]);
  } });
  assert.equal(r.estado, 'ok');
  assert.equal(r.custo, 0);
  const validado = validarPlano(r.valor, { dia: '2026-12-09' });
  assert.equal(validado.chamada.de, '2026-11-01');
  assert.equal(validado.chamada.ate, '2026-11-30');
});

test('a rota de ferramenta recusa modelo pago, chamada de outro tipo, múltiplas chamadas e JSON ruim', async () => {
  const pago = await pedirJsonOpenRouter({ ...config, modelo: 'upstage/solar-mini-4-5' }, {
    buscar: () => assert.fail('modelo pago não pode ser chamado'),
  });
  assert.equal(pago.estado, 'indisponivel');
  for (const chamadas of [
    [{ ...chamada, function: { ...chamada.function, name: 'escrever_extrato' } }],
    [chamada, chamada],
    [{ ...chamada, function: { ...chamada.function, arguments: 'sem JSON' } }],
  ]) {
    const r = await pedirJsonOpenRouter(config, { buscar: async () => resposta(chamadas) });
    assert.equal(r.estado, 'saida_invalida');
  }
});
