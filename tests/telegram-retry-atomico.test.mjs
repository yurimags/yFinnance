import test from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import { atenderWebhook } from '../src/dominio/assistente.mjs';
import { bancoMigrado, fecharBanco, contaCorrente } from './ajuda.mjs';

const CHAT = '737373';
const update = (id) => ({ update_id: id, message: { message_id: id,
  chat: { id: Number(CHAT), type: 'private' }, from: { id: Number(CHAT) }, text: 'mercado 25,90' } });

async function cenario(fn) {
  const anterior = { token: process.env.TELEGRAM_BOT_TOKEN, chat: process.env.TELEGRAM_CHAT_ID };
  process.env.TELEGRAM_BOT_TOKEN = '00000:sintetico'; process.env.TELEGRAM_CHAT_ID = CHAT;
  const db = await bancoMigrado();
  try {
    await contaCorrente(db, 'Conta sintética');
    await fn(db);
  } finally {
    await fecharBanco(db);
    if (anterior.token === undefined) delete process.env.TELEGRAM_BOT_TOKEN; else process.env.TELEGRAM_BOT_TOKEN = anterior.token;
    if (anterior.chat === undefined) delete process.env.TELEGRAM_CHAT_ID; else process.env.TELEGRAM_CHAT_ID = anterior.chat;
  }
}

test('A7-04: falha de infraestrutura ao finalizar desfaz reserva e efeito, e retry recupera mensagem', async () => {
  await cenario(async (db) => {
    await db.executar(`create function falhar_desfecho_sintetico() returns trigger language plpgsql as $$
      begin raise exception 'falha sintetica de infraestrutura' using errcode = '08006'; end $$`);
    await db.executar(`create trigger falhar_desfecho_sintetico before update on telegram_updates
      for each row execute function falhar_desfecho_sintetico()`);
    const buscar = async () => Response.json({ ok: true, result: {} });
    await assert.rejects(atenderWebhook(db, update(72727), { buscar }));
    assert.equal((await db.um('select count(*)::int as n from telegram_updates')).n, 0);
    assert.equal((await db.um('select count(*)::int as n from entrada_mensagens')).n, 0);
    await db.executar('drop trigger falhar_desfecho_sintetico on telegram_updates');
    await db.executar('drop function falhar_desfecho_sintetico()');
    assert.equal((await atenderWebhook(db, update(72727), { buscar })).tratado, true);
    assert.equal((await db.um('select count(*)::int as n from entrada_mensagens')).n, 1);
  });
});

test('A7-04: duas entregas concorrentes produzem uma pendência e uma resposta', async () => {
  await cenario(async (db) => {
    let respostas = 0;
    const buscar = async () => { respostas++; return Response.json({ ok: true, result: {} }); };
    const resultados = await Promise.all([atenderWebhook(db, update(73737), { buscar }), atenderWebhook(db, update(73737), { buscar })]);
    assert.equal(resultados.filter((r) => r.tratado).length, 1);
    assert.equal(resultados.filter((r) => r.motivo === 'repetido').length, 1);
    assert.equal((await db.um('select count(*)::int as n from telegram_updates')).n, 1);
    assert.equal((await db.um('select count(*)::int as n from entrada_mensagens')).n, 1);
    assert.equal(respostas, 1);
  });
});
