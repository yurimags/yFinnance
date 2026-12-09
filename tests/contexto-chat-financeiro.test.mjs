import test from 'node:test';
import assert from 'node:assert/strict';
import {
  consentimentoDoChat, consultaEmContexto, estadoDoChat, guardarContexto, marcarRespostaDoChat, mudarConsentimentoDoChat,
} from '../src/dominio/contexto-chat-financeiro.mjs';
import { bancoMigrado, fecharBanco } from './ajuda.mjs';
import { atenderTextoFinanceiro, chatFinanceiroDisponivel } from '../src/dominio/chat-financeiro.mjs';

test('usar OpenRouter para comprovantes não habilita o chat financeiro', () => {
  const base = { OPENROUTER_API_KEY: 'chave-sintetica', YF_OPENROUTER_MODELO: 'fixture/visao:free' };
  const chat = { ...base, YF_OPENROUTER_MODELO_CHAT: 'fixture/texto:free' };
  assert.equal(chatFinanceiroDisponivel(base), false);
  assert.equal(chatFinanceiroDisponivel(chat), false);
  assert.equal(chatFinanceiroDisponivel({ ...base, YF_TELEGRAM_CHAT_IA: '1' }), false);
  assert.equal(chatFinanceiroDisponivel({ ...chat, YF_TELEGRAM_CHAT_IA: '0' }), false);
  assert.equal(chatFinanceiroDisponivel({ ...chat, YF_TELEGRAM_CHAT_IA: '1' }), true);
});

test('reentregas e mudança de vínculo preservam o consentimento mais novo e isolam o contexto', async t => {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const antigo = { canal: 'telegram', chaveChat: 'chat-sintetico', geracao: 'anterior', ordem: 10 };
  const atual = { ...antigo, geracao: 'atual', ordem: 20 };
  const consulta = { ferramenta: 'total', de: '2026-11-01', ate: '2026-11-30', categoria: 'Filtro sintético' };

  await mudarConsentimentoDoChat(db, antigo, true);
  await mudarConsentimentoDoChat(db, atual, true);
  await guardarContexto(db, { ...atual, ordem: 23 }, 20, consulta);
  assert.equal(consultaEmContexto(await estadoDoChat(db, atual), 24), null);
  await marcarRespostaDoChat(db, { ...atual, ordem: 23 }, 20);
  await guardarContexto(db, { ...atual, ordem: 22 }, 20, { ...consulta, categoria: 'Outra' });
  await mudarConsentimentoDoChat(db, { ...antigo, ordem: 100 }, false);
  assert.equal(await consentimentoDoChat(db, atual, 20), true);
  assert.equal(consultaEmContexto(await estadoDoChat(db, antigo), 101), null);
  assert.equal(await estadoDoChat(db, { ...atual, chaveChat: 'outro-chat' }), null);
  assert.equal(await estadoDoChat(db, { ...atual, canal: 'whatsapp' }), null);

  const contexto = await estadoDoChat(db, atual);
  assert.deepEqual(consultaEmContexto(contexto, 24), consulta);
  assert.equal(consultaEmContexto(contexto, 24, contexto.expiraEm), null);
  const colunas = await db.todos(`select column_name from information_schema.columns
    where table_schema = current_schema() and table_name = '_yf_chat_financeiro_contextos' order by column_name`);
  assert.deepEqual(colunas.map(c => c.column_name), ['_yf_conteudo', 'vinculo']);

  await mudarConsentimentoDoChat(db, { ...atual, ordem: 25 }, false);
  await mudarConsentimentoDoChat(db, atual, true);
  await guardarContexto(db, { ...atual, ordem: 26 }, 20, consulta);
  assert.equal(await consentimentoDoChat(db, atual), false);
  assert.equal(consultaEmContexto(await estadoDoChat(db, atual), 27), null);
});

test('revogar enquanto o vínculo é revalidado impede o primeiro envio ao modelo', { timeout: 20_000 }, async t => {
  const configuracao = { OPENROUTER_API_KEY: 'chave-sintetica', YF_OPENROUTER_MODELO_CHAT: 'fixture/texto:free', YF_TELEGRAM_CHAT_IA: '1' };
  const anterior = Object.fromEntries(Object.keys(configuracao).map(nome => [nome, process.env[nome]]));
  Object.assign(process.env, configuracao);
  t.after(() => {
    for (const [nome, valor] of Object.entries(anterior)) {
      if (valor === undefined) delete process.env[nome];
      else process.env[nome] = valor;
    }
  });
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const vinculo = { canal: 'telegram', chaveChat: 'chat-sintetico', geracao: 'geracao', ordem: 10 };
  await mudarConsentimentoDoChat(db, vinculo, true);
  const inicioDaValidacao = Promise.withResolvers();
  const liberarValidacao = Promise.withResolvers();
  const buscar = t.mock.fn(async () => { throw new Error('Modelo não autorizado'); });
  const pedido = atenderTextoFinanceiro(db, { // await-ok: a revogação precisa ocorrer antes de aguardar o pedido.
    ...vinculo, ordem: 11, texto: 'Me ajuda a entender como foram meus gastos?', dia: '2026-12-08',
  }, {
    buscar,
    autorizar: async () => {
      inicioDaValidacao.resolve();
      await liberarValidacao.promise;
      return true;
    },
  });
  try {
    await Promise.race([inicioDaValidacao.promise, pedido]);
    await mudarConsentimentoDoChat(db, { ...vinculo, ordem: 12 }, false);
  } finally {
    liberarValidacao.resolve();
  }
  assert.deepEqual(await pedido, { tipo: 'ignorar' });
  assert.equal(buscar.mock.callCount(), 0);
});

test('registros explícitos e formatos curtos continuam aceitos com a IA indisponível', async t => {
  const chave = process.env.OPENROUTER_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  t.after(() => { if (chave !== undefined) process.env.OPENROUTER_API_KEY = chave; });
  for (const texto of ['Registre a compra do mercado', 'Uber 23', 'ontem 30 padaria', 'pix 50 fulano', '20 gasolina']) {
    const resultado = await atenderTextoFinanceiro(null, { texto, dia: '2026-12-08' });
    assert.equal(resultado.tipo, 'lancamento', texto);
  }
  const consulta = await atenderTextoFinanceiro(null, { texto: 'Como foi meu gasto de 50,00', dia: '2026-12-08' });
  assert.equal(consulta.tipo, 'indisponivel');
  const emIngles = await atenderTextoFinanceiro(null, { texto: 'How much did I spend 50', dia: '2026-12-08', idioma: 'en-US' });
  assert.equal(emIngles.tipo, 'indisponivel');
  assert.match(emIngles.texto, /AI queries are currently unavailable/);
});
