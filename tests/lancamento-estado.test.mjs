import test from 'node:test';
import assert from 'node:assert/strict';
import { criarLancamento } from '../src/web/lancamento-estado.js';

const CONTAS = [
  { conta_id: 3, nome: 'Arquivada', arquivada: 1 },
  { conta_id: 7, nome: 'Conta do dia a dia', arquivada: 0 },
  { conta_id: 9, nome: 'Cartão', arquivada: 0 },
];

/** API controlada: cada pedido fica pendente até o teste responder. */
function apiControlada() {
  const pedidos = [];
  const api = (url, opcoes = {}) => new Promise((resolve, reject) => {
    pedidos.push({ url, metodo: opcoes.metodo ?? 'GET', corpo: opcoes.corpo ? structuredClone(opcoes.corpo) : null, resolve, reject });
  });
  return { api, pedidos };
}
const erroHttp = (status, mensagem = 'erro') => Object.assign(new Error(mensagem), { status });
let n = 0;
const uuid = () => `chave-${String(++n).padStart(4, '0')}`;
const novo = (extra = {}) => {
  const c = apiControlada();
  const l = criarLancamento({ api: c.api, uuid, hojeISO: '2026-11-17', contas: CONTAS, ...extra });
  return { ...c, l };
};
const tique = () => new Promise((r) => setImmediate(r));

test('abre com data de hoje, saída, conta ativa padrão e chave sorteada', () => {
  const { l } = novo();
  assert.equal(l.dados.data, '2026-11-17');
  assert.equal(l.dados.sentido, 'saida');
  assert.equal(l.dados.conta_id, 7);
  assert.equal(l.dados.parcelas, '1');
  assert.match(l.chave, /^chave-\d{4}$/);
});

test('valor pt-BR vira centavos negativos na saída e positivos na entrada', async () => {
  const { l, pedidos } = novo();
  l.definir('valor', '1.250.000,00');
  l.definir('descricao', 'Apartamento');
  const p = l.enviar();
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].url, '/api/transacoes');
  assert.equal(pedidos[0].metodo, 'POST');
  assert.deepEqual(pedidos[0].corpo, {
    conta_id: 7, data: '2026-11-17', data_caixa: null, descricao: 'Apartamento', valor_centavos: -125000000,
    categoria_id: null, contraparte: '', metodo: null, observacao: '', conciliado: 0, tags: [], chave_idempotencia: l.chave,
  });
  pedidos[0].resolve({ transacao_id: 1 });
  assert.deepEqual(await p, { ok: true, tipo: 'simples', resposta: { transacao_id: 1 } });

  const e = novo();
  e.l.definir('sentido', 'entrada');
  e.l.definir('valor', '-12,5');
  e.l.definir('descricao', 'Pix recebido');
  e.l.enviar();
  assert.equal(e.pedidos[0].corpo.valor_centavos, 1250);
});

test('valor inválido, zero ou vazio não chega à rede', async () => {
  for (const valor of ['', '0,00', '1,500', 'abc']) {
    const { l, pedidos } = novo();
    l.definir('valor', valor);
    l.definir('descricao', 'x');
    const r = await l.enviar();
    assert.equal(r.ok, false, valor);
    assert.equal(r.campo, 'valor', valor);
    assert.equal(pedidos.length, 0, valor);
    assert.ok(l.estado().erro, valor);
  }
});

test('nenhuma conta ativa impede o envio sem chamar a rede', async () => {
  const { l, pedidos } = novo({ contas: [{ conta_id: 3, arquivada: 1 }] });
  assert.equal(l.dados.conta_id, null);
  assert.equal(l.semConta, true);
  l.definir('valor', '10,00');
  const r = await l.enviar();
  assert.equal(r.ok, false);
  assert.equal(r.campo, 'conta_id');
  assert.equal(pedidos.length, 0);
});

test('chamadas simultâneas a enviar fazem um pedido só', async () => {
  const { l, pedidos } = novo();
  l.definir('valor', '10,00');
  const a = l.enviar();
  const b = l.enviar();
  assert.equal(pedidos.length, 1);
  assert.equal(l.estado().enviando, true);
  pedidos[0].resolve({ transacao_id: 5 });
  assert.equal(await a, await b);
  assert.equal(l.estado().enviando, false);
});

test('falha sem resposta: reenvio usa a mesma chave e o mesmo payload, mesmo com campos mexidos', async () => {
  const { l, pedidos } = novo();
  l.definir('valor', '42,00');
  l.definir('descricao', 'Feira');
  const primeiro = l.enviar();
  pedidos[0].reject(new TypeError('Failed to fetch'));
  const r = await primeiro;
  assert.equal(r.ok, false);
  assert.equal(l.estado().pendente, true);
  assert.equal(l.definir('conta_id', 9), false);
  assert.equal(l.definir('valor', '99,00'), false);
  assert.equal(l.dados.conta_id, 7);
  const segundo = l.enviar();
  assert.equal(pedidos.length, 2);
  assert.deepEqual(pedidos[1].corpo, pedidos[0].corpo);
  pedidos[1].resolve({ transacao_id: 8 });
  assert.equal((await segundo).ok, true);
});

test('erro 5xx também é incerto e congela o payload', async () => {
  const { l, pedidos } = novo();
  l.definir('valor', '5,00');
  const p = l.enviar();
  pedidos[0].reject(erroHttp(502, 'gateway'));
  await p;
  assert.equal(l.estado().pendente, true);
});

test('erro de validação conclusivo libera correção, com a mesma chave', async () => {
  const { l, pedidos } = novo();
  l.definir('valor', '5,00');
  l.definir('data', '2026-02-31');
  const p = l.enviar();
  pedidos[0].reject(Object.assign(erroHttp(400, 'data inválida'), { campo: 'data' }));
  const r = await p;
  assert.deepEqual([r.ok, r.campo, r.erro], [false, 'data', 'data inválida']);
  assert.equal(l.estado().pendente, false);
  assert.equal(l.definir('data', '2026-02-28'), true);
  l.enviar();
  assert.equal(pedidos[1].corpo.data, '2026-02-28');
  assert.equal(pedidos[1].corpo.chave_idempotencia, pedidos[0].corpo.chave_idempotencia);
});

test('409 mostra a instrução do servidor e não sorteia chave nova', async () => {
  const { l, pedidos } = novo();
  const chave = l.chave;
  l.definir('valor', '5,00');
  const p = l.enviar();
  pedidos[0].reject(erroHttp(409, 'esta chave de idempotência já foi usada em outro lançamento desta conta; abra o formulário de novo'));
  const r = await p;
  assert.match(r.erro, /abra o formulário de novo/);
  assert.equal(l.chave, chave);
});

test('duas aberturas novas usam chaves distintas', () => {
  assert.notEqual(novo().l.chave, novo().l.chave);
});

test('fechar invalida a sugestão pendente, mas não esconde a gravação', async () => {
  const { l, pedidos } = novo();
  l.definir('valor', '5,00');
  const p = l.enviar();
  l.fechar();
  pedidos[0].resolve({ transacao_id: 1 });
  assert.deepEqual(await p, { ok: true, tipo: 'simples', resposta: { transacao_id: 1 }, fechado: true });
  const s = l.sugerir('mercado', 'saida');
  pedidos[1]?.resolve({ sugestao: { categoria_id: 2, nome: 'Mercado' } });
  await s;
  assert.equal(l.dados.categoria_id, null);
});

const transacao = {
  transacao_id: 41, conta_id: 9, data: '2026-11-10', data_caixa: '2026-12-05', descricao: 'Tênis', descricao_original: 'TENIS LOJA',
  valor_centavos: -35990, categoria_id: 4, contraparte: 'Loja', metodo: 'credito', observacao: 'presente', conciliado: 1,
  tags: [{ nome: 'natal' }, { nome: 'familia' }], origem: 'ofx', parcelamento_id: null,
};

test('edição usa PUT no mesmo ID, sem chave, preservando os campos de Mais opções', async () => {
  const { l, pedidos } = novo({ transacao });
  assert.equal(l.dados.valor, '359,90');
  assert.equal(l.dados.sentido, 'saida');
  l.definir('descricao', 'Tênis de corrida');
  const p = l.enviar();
  assert.equal(pedidos[0].url, '/api/transacoes/41');
  assert.equal(pedidos[0].metodo, 'PUT');
  assert.deepEqual(pedidos[0].corpo, {
    conta_id: 9, data: '2026-11-10', data_caixa: '2026-12-05', descricao: 'Tênis de corrida', valor_centavos: -35990,
    categoria_id: 4, contraparte: 'Loja', metodo: 'credito', observacao: 'presente', conciliado: 1, tags: ['natal', 'familia'],
  });
  assert.ok(!('origem' in pedidos[0].corpo));
  pedidos[0].resolve({});
  assert.equal((await p).tipo, 'edicao');
});

test('parcela de parcelamento não muda valor, data nem conta', () => {
  const { l, pedidos } = novo({ transacao: { ...transacao, parcelamento_id: 12, parcela_numero: 2, parcela_total: 3 } });
  assert.deepEqual(l.protegidos, ['valor', 'sentido', 'data', 'conta_id', 'parcelas']);
  assert.equal(l.definir('valor', '1,00'), false);
  assert.equal(l.definir('data', '2026-01-01'), false);
  l.definir('observacao', 'troquei o tamanho');
  l.enviar();
  assert.equal(pedidos[0].corpo.valor_centavos, -35990);
  assert.equal(pedidos[0].corpo.data, '2026-11-10');
  assert.equal(pedidos[0].corpo.observacao, 'troquei o tamanho');
});

test('parcelamento com resposta perdida mantém chave e conteúdo no reenvio', async () => {
  const { l, pedidos } = novo();
  l.definir('valor', '300,00');
  l.definir('descricao', 'Geladeira');
  l.definir('parcelas', '3');
  l.escolherCategoria(5);
  const p = l.enviar();
  assert.equal(pedidos[0].url, '/api/parcelamentos');
  assert.deepEqual(pedidos[0].corpo, {
    descricao: 'Geladeira', conta_id: 7, tipo: 'despesa', valor_total_centavos: -30000, numero_parcelas: 3,
    data_primeira_parcela: '2026-11-17', categoria_id: 5, contraparte: '', metodo: null, observacao: '', tags: [], chave_idempotencia: l.chave,
  });
  pedidos[0].reject(new TypeError('Failed to fetch'));
  const r = await p;
  assert.equal(l.estado().pendente, true);
  assert.match(r.erro, /Tente de novo/);
  assert.equal(l.definir('valor', '500,00'), false);
  const reenvio = l.enviar();
  assert.deepEqual(pedidos[1].corpo, pedidos[0].corpo);
  pedidos[1].resolve({ parcelamento_id: 1 });
  assert.equal((await reenvio).ok, true);
});

test('parcelas fora de 1 a 99 não chegam à rede', async () => {
  for (const parcelas of ['0', '100', '2,5', 'x']) {
    const { l, pedidos } = novo();
    l.definir('valor', '10,00');
    l.definir('parcelas', parcelas);
    assert.equal((await l.enviar()).campo, 'parcelas', parcelas);
    assert.equal(pedidos.length, 0);
  }
});

test('sugestão A lenta e B rápida: só a última descrição vale', async () => {
  const { l, pedidos } = novo();
  l.definir('descricao', 'uber');
  const a = l.sugerir('uber', 'saida');
  l.definir('descricao', 'mercado');
  const b = l.sugerir('mercado', 'saida');
  assert.equal(pedidos[0].url, '/api/categorias/sugerir?descricao=uber&sentido=saida');
  pedidos[1].resolve({ sugestao: { categoria_id: 2, nome: 'Mercado' } });
  await b;
  pedidos[0].resolve({ sugestao: { categoria_id: 1, nome: 'Aplicativo de transporte' } });
  await a;
  assert.equal(l.dados.categoria_id, 2);
  assert.deepEqual(l.estado().sugestao, { categoria_id: 2, nome: 'Mercado' });
});

test('escolha manual durante a sugestão não é sobrescrita', async () => {
  const { l, pedidos } = novo();
  l.definir('descricao', 'mercado');
  const s = l.sugerir('mercado', 'saida');
  l.escolherCategoria(8);
  pedidos[0].resolve({ sugestao: { categoria_id: 2, nome: 'Mercado' } });
  await s;
  assert.equal(l.dados.categoria_id, 8);
  await l.sugerir('mercado de novo', 'saida');
  assert.equal(pedidos.length, 1);
});

test('mudar o sentido invalida a sugestão anterior e limpa a categoria sugerida', async () => {
  const { l, pedidos } = novo();
  l.definir('descricao', 'salario');
  const antiga = l.sugerir('salario', 'saida');
  l.definir('sentido', 'entrada');
  pedidos[0].resolve({ sugestao: { categoria_id: 6, nome: 'Outros' } });
  await antiga;
  assert.equal(l.dados.categoria_id, null);
  const nova = l.sugerir('salario', 'entrada');
  assert.equal(pedidos[1].url, '/api/categorias/sugerir?descricao=salario&sentido=entrada');
  pedidos[1].resolve({ sugestao: { categoria_id: 10, nome: 'Salário' } });
  await nova;
  assert.equal(l.dados.categoria_id, 10);
  l.definir('sentido', 'saida');
  assert.equal(l.dados.categoria_id, null);
  assert.equal(l.estado().sugestao, null);
});

test('erro de sugestão deixa escolher à mão; descrição vazia não consulta', async () => {
  const { l, pedidos } = novo();
  l.definir('descricao', 'farmacia');
  const s = l.sugerir('farmacia', 'saida');
  pedidos[0].reject(erroHttp(500));
  await s;
  assert.equal(l.dados.categoria_id, null);
  l.escolherCategoria(3);
  assert.equal(l.dados.categoria_id, 3);
  const vazio = novo();
  await vazio.l.sugerir('   ', 'saida');
  assert.equal(vazio.pedidos.length, 0);
  await tique();
});

// ------------------------------------------------- correções da revisão final
test('I-2: 401, 403, 408 e 429 depois de falha incerta mantêm o payload congelado', async () => {
  for (const status of [401, 403, 408, 429]) {
    const { l, pedidos } = novo();
    l.definir('valor', '20,00');
    const p1 = l.enviar();
    pedidos[0].reject(new TypeError('Failed to fetch'));
    await p1;
    const p2 = l.enviar();
    pedidos[1].reject(erroHttp(status, 'sessão'));
    await p2;
    assert.equal(l.estado().pendente, true, String(status));
    assert.equal(l.definir('conta_id', 9), false, String(status));
  }
});

test('I-2: 400 depois de falha incerta libera a correção', async () => {
  const { l, pedidos } = novo();
  l.definir('valor', '20,00');
  const p1 = l.enviar();
  pedidos[0].reject(new TypeError('Failed to fetch'));
  await p1;
  const p2 = l.enviar();
  pedidos[1].reject(Object.assign(erroHttp(400, 'data inválida'), { campo: 'data' }));
  await p2;
  assert.equal(l.estado().pendente, false);
  assert.equal(l.definir('data', '2026-11-16'), true);
});

test('I-3: gravação que termina depois de fechar ainda é informada como gravada', async () => {
  const { l, pedidos } = novo();
  l.definir('valor', '5,00');
  const p = l.enviar();
  l.fechar();
  pedidos[0].resolve({ transacao_id: 3 });
  assert.deepEqual(await p, { ok: true, tipo: 'simples', resposta: { transacao_id: 3 }, fechado: true });
});

test('M-1: trocar o sentido limpa a categoria manual de outro tipo', async () => {
  const tipos = { 4: 'despesa', 10: 'receita', 12: 'investimento' };
  const { l } = novo({ tipoDaCategoria: (id) => tipos[id] ?? null });
  l.escolherCategoria(4);
  l.definir('sentido', 'entrada');
  assert.equal(l.dados.categoria_id, null);
  assert.equal(l.estado().categoriaManual, false);
  l.escolherCategoria(12);
  l.definir('sentido', 'saida');
  assert.equal(l.dados.categoria_id, 12);
  assert.equal(l.estado().categoriaManual, true);
});

test('M-2: mudar a descrição tira a sugestão anterior', async () => {
  const { l, pedidos } = novo();
  l.definir('descricao', 'mercado');
  const s = l.sugerir('mercado', 'saida');
  pedidos[0].resolve({ sugestao: { categoria_id: 2, nome: 'Mercado' } });
  await s;
  assert.equal(l.dados.categoria_id, 2);
  l.definir('descricao', 'uber');
  assert.equal(l.dados.categoria_id, null);
  assert.equal(l.estado().sugestao, null);
});
