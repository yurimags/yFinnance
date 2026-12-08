/**
 * `canal_entrada` em GET /api/transacoes, pelo HTTP de verdade.
 *
 * Lançamento do assistente entra com `origem = 'manual'`, igual ao lançado à
 * mão. Sem o canal da mensagem que o originou, a lista não sabe dizer "pelo
 * Telegram" ou "pelo WhatsApp" (spec 3.2 e 7.6). A junção é com
 * `entrada_mensagens.transacao_id`, sem schema novo. Entrada pelo campo de
 * texto do app (canal `manual`) não é assistente e fica nula.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { servidorDeTeste, contaCorrente, lancar, cartao } from './ajuda.mjs';
import * as entrada from '../src/dominio/entrada.mjs';

const HOJE = '2026-11-10';
let a;
let b;
let contaA;

before(async () => {
  a = await servidorDeTeste();
  b = await servidorDeTeste();
  contaA = (await contaCorrente(a.db)).conta_id;
});
after(async () => {
  await a?.fechar();
  await b?.fechar();
});

const listar = async (srv, consulta = {}) => {
  const r = await srv.pedir(`/api/transacoes?${new URLSearchParams({ limite: '200', ...consulta })}`);
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  return r.corpo;
};
const linhaDe = async (srv, transacaoId) =>
  (await listar(srv)).linhas.find((l) => Number(l.transacao_id) === Number(transacaoId));

let seq = 0;
async function peloAssistente(db, canal, texto = 'mercado 42,90') {
  seq += 1;
  const m = await entrada.receber(db, { canal, origemMsgId: `${canal}-${seq}`, tipo: 'texto', texto, hoje: HOJE });
  const c = await entrada.confirmar(db, m.entrada_id, { conta_id: contaA });
  assert.equal(c.situacao, 'lancada');
  return Number(c.transacao_id);
}

test('lançamento manual pela API tem canal_entrada nulo', async () => {
  const r = await a.pedir('/api/transacoes', {
    metodo: 'POST',
    corpo: { conta_id: contaA, data: HOJE, descricao: 'Padaria', valor_centavos: -1200 },
  });
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  const linha = await linhaDe(a, r.corpo.transacao_id);
  assert.ok(linha, 'a linha criada aparece na listagem');
  assert.ok(Object.hasOwn(linha, 'canal_entrada'), 'o campo existe mesmo quando é nulo');
  assert.equal(linha.canal_entrada, null);
});

test('mensagem do Telegram confirmada aparece com telegram', async () => {
  const id = await peloAssistente(a.db, 'telegram');
  assert.equal((await linhaDe(a, id)).canal_entrada, 'telegram');
});

test('mensagem do WhatsApp confirmada aparece com whatsapp', async () => {
  const id = await peloAssistente(a.db, 'whatsapp');
  assert.equal((await linhaDe(a, id)).canal_entrada, 'whatsapp');
});

test('entrada pelo campo de texto do app confirmada fica nula', async () => {
  const r = await a.pedir('/api/entrada/texto', { metodo: 'POST', corpo: { texto: 'uber 23' } });
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  const c = await a.pedir(`/api/entrada/confirmar/${r.corpo.entrada_id}`, { metodo: 'POST', corpo: { conta_id: contaA } });
  assert.equal(c.status, 200, JSON.stringify(c.corpo));
  const linha = await linhaDe(a, c.corpo.transacao_id);
  assert.ok(linha);
  assert.equal(linha.canal_entrada, null);
});

test('30 mensagens numa página trazem o canal certo em todas, sem mexer em total e limite', async () => {
  const esperado = new Map();
  for (let i = 0; i < 30; i += 1) {
    const canal = i % 2 === 0 ? 'telegram' : 'whatsapp';
    esperado.set(await peloAssistente(a.db, canal, `farmacia ${10 + i},00`), canal);
  }
  const contagem = (await a.db.um('select count(*)::int as n from v_transacoes')).n;
  const corpo = await listar(a, { limite: '100' });
  assert.equal(corpo.total, contagem);
  assert.equal(corpo.limite, 100);
  assert.equal(corpo.deslocamento, 0);
  for (const [id, canal] of esperado) {
    const linha = corpo.linhas.find((l) => Number(l.transacao_id) === id);
    assert.ok(linha, `linha ${id} na página`);
    assert.equal(linha.canal_entrada, canal, `linha ${id}`);
  }
  for (const linha of corpo.linhas) {
    if (!esperado.has(Number(linha.transacao_id))) assert.ok(linha.canal_entrada === null || ['telegram', 'whatsapp'].includes(linha.canal_entrada));
  }
});

test('outro assinante não herda o canal das mensagens deste', async () => {
  // Os ids de transação recomeçam em cada schema: a linha 1 de `b` tem o mesmo
  // número de uma linha de `a` lançada pelo assistente. Uma junção que não
  // respeitasse o assinante pintaria a linha de `b` com o canal de `a`.
  const contaB = (await contaCorrente(b.db)).conta_id;
  for (let i = 0; i < 5; i += 1) await lancar(b.db, contaB, HOJE, `Lançamento B ${i}`, -100 - i);
  const corpo = await listar(b);
  assert.equal(corpo.linhas.length, 5);
  for (const linha of corpo.linhas) assert.equal(linha.canal_entrada, null, `linha ${linha.transacao_id} de b`);
  const idsDeA = new Set((await listar(a)).linhas.map((l) => l.descricao));
  assert.ok(corpo.linhas.every((l) => !idsDeA.has(l.descricao)), 'nenhuma linha de a aparece em b');
});

test('histórico do Telegram pagina só o canal confirmado e acompanha edição e exclusão', async () => {
  const rota = '/api/assistente/telegram/lancamentos';
  const telegram = await peloAssistente(a.db, 'telegram', 'mercado de teste 18,00');
  const pendente = await entrada.receber(a.db, { canal: 'telegram', origemMsgId: 'teste-pendente', tipo: 'texto',
    texto: 'mensagem pendente de teste 91,00', hoje: HOJE });
  const primeira = await a.pedir(rota + '?limite=1');
  assert.equal(primeira.status, 200);
  assert.equal(primeira.corpo.linhas.length, 1);
  assert.equal(primeira.corpo.linhas[0].transacao_id, telegram);
  assert.ok(primeira.corpo.total > 1);
  const segunda = await a.pedir(rota + '?limite=1&deslocamento=1');
  assert.notEqual(segunda.corpo.linhas[0].transacao_id, telegram);
  const todos = await a.pedir(rota);
  assert.ok(todos.corpo.linhas.every((t) => t.canal_entrada === 'telegram'));
  assert.ok(todos.corpo.linhas.every((t) => t.descricao !== pendente.descricao));
  assert.deepEqual((await b.pedir(rota)).corpo.linhas, []);
  assert.equal((await a.pedir('/api/transacoes/' + telegram, { metodo: 'PUT', corpo: { descricao: 'Telegram editado' } })).status, 200);
  assert.equal((await a.pedir(rota + '?limite=1')).corpo.linhas[0].descricao, 'Telegram editado');
  assert.equal((await a.pedir('/api/transacoes/' + telegram, { metodo: 'DELETE' })).status, 200);
  assert.ok((await a.pedir(rota)).corpo.linhas.every((t) => t.transacao_id !== telegram));
});

test('histórico do WhatsApp inclui todas as parcelas e compras de lote só da própria conta', async () => {
  const rota = '/api/assistente/whatsapp/lancamentos';
  const contaCartao = await cartao(a.db, 'Cartão do histórico');

  const entradaParcelada = await entrada.receber(a.db, { canal: 'whatsapp',
    origemMsgId: 'parcela-whatsapp', texto: 'Equipamento 120,00', hoje: HOJE });
  const parcelada = await entrada.confirmar(a.db, entradaParcelada.entrada_id, {
    conta_id: contaCartao.conta_id, metodo: 'credito', parcelas: 3,
  });
  const primeiraParcela = await a.db.um('select parcelamento_id from transacoes where transacao_id = $1', [parcelada.transacao_id]);
  const documento = await entrada.receber(a.db, { canal: 'whatsapp', origemMsgId: 'lote-whatsapp',
    tipo: 'documento', previa: { tipo: 'lote', itens: [
      { data: HOJE, descricao: 'Material sintético', valor_centavos: -2020 },
      { data: HOJE, descricao: 'Ferramenta sintética', valor_centavos: -3030 },
    ] } });
  const confirmada = await entrada.confirmar(a.db, documento.entrada_id, {
    conta_id: contaCartao.conta_id, itens: documento.previa.itens,
  });

  const mesmaOrigem = (t) => t.parcelamento_id === Number(primeiraParcela.parcelamento_id)
    || t.lote_importacao_id === Number(confirmada.lote.lote_id);
  const extrato = (await listar(a)).linhas.filter(mesmaOrigem);
  assert.equal(extrato.length, 5);
  assert.ok(extrato.every((t) => t.canal_entrada === 'whatsapp'));
  const historico = await a.pedir(rota);
  assert.equal(historico.status, 200);
  assert.deepEqual(historico.corpo.linhas.filter(mesmaOrigem).map((t) => t.transacao_id).sort(),
    extrato.map((t) => t.transacao_id).sort());
  assert.ok(historico.corpo.linhas.every((t) => t.canal_entrada === 'whatsapp'));
  assert.deepEqual((await b.pedir(rota)).corpo.linhas, []);
  const compra = extrato.find((t) => t.descricao === 'Material sintético');
  assert.equal((await a.pedir('/api/transacoes/' + compra.transacao_id, { metodo: 'PUT', corpo: { descricao: 'Material revisado' } })).status, 200);
  assert.equal((await a.pedir(rota)).corpo.linhas.find((t) => t.transacao_id === compra.transacao_id).descricao, 'Material revisado');
  assert.equal((await a.pedir('/api/transacoes/' + compra.transacao_id, { metodo: 'DELETE' })).status, 200);
  assert.ok((await a.pedir(rota)).corpo.linhas.every((t) => t.transacao_id !== compra.transacao_id));
});
