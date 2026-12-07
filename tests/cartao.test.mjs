/**
 * Fase 3 — cartão de crédito: faturas, parcelamentos, competência vs. caixa
 * e reconciliação.
 *
 * Cobre as REGRAS 6.3, 6.4, 6.5 e 6.10, cada uma com suíte própria. A de
 * nº 6.3 tem o teste que o Definition of Done nomeia:
 *
 *   "o total de despesas do mês não muda ao registrar o pagamento da fatura"
 *
 * Todas as fixtures são sintéticas (restrição 2.8). `hoje` é sempre injetado:
 * um teste que dependesse da data real da máquina passaria hoje e falharia em
 * março.
 *
 * ## ⛔ O QUE MUDOU COM O POSTGRES
 *
 * Cada teste daqui cria um SCHEMA no Postgres de desenvolvimento, e todo acesso
 * a banco virou `async`. Duas consequências que valem para o arquivo inteiro:
 *
 *  1. o `fecharBanco` mora em `t.after`, NUNCA na última linha do teste — uma
 *     asserção que falha aborta antes dela e deixaria o schema de pé no banco
 *     compartilhado, para sempre (§6 da receita);
 *  2. `assert.throws` não vê rejeição de promessa: ele passaria VERDE com a
 *     função lançando, porque o que a chamada devolve é uma `Promise` rejeitada
 *     e não uma exceção. Toda recusa é conferida com `await assert.rejects`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoMigrado, fecharBanco, contaCorrente, cartao, categoriaPorNome, lancar, servidorDeTeste } from './ajuda.mjs';
import * as faturas from '../src/dominio/faturas.mjs';
import * as parcelamentos from '../src/dominio/parcelamentos.mjs';
import * as reconciliacao from '../src/dominio/reconciliacao.mjs';
import * as transacoes from '../src/dominio/transacoes.mjs';
import * as invariantes from '../src/dominio/invariantes.mjs';
import * as contas from '../src/dominio/contas.mjs';
import { ErroDeDominio } from '../src/dominio/contas.mjs';
import { paraCentavos, ratear } from '../src/core/money.mjs';
import { ratear as rateiaNoNavegador } from '../src/web/formato.js';

// O "hoje" de referência de toda esta suíte. Fica depois das compras de
// janeiro e antes das parcelas de março em diante, de propósito.
const HOJE = '2026-02-10';

/**
 * Cartão fecha dia 20, vence dia 27 — o ciclo do exemplo da regra 6.4.
 *
 * Recebe o contexto do teste para pendurar o `fecharBanco` no `after` dele: o
 * schema temporário é derrubado com o teste verde OU vermelho.
 */
async function cenario(t) {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const cc = await contaCorrente(db, 'Conta Corrente', { saldo_inicial_centavos: paraCentavos('10.000,00') });
  const cartaoDeCredito = await cartao(db, 'Cartão Sintético');
  return { db, cc, cartao: cartaoDeCredito };
}

/**
 * `count(*)` é `bigint`, e `bigint` volta como STRING (armadilha 52): sem o
 * `::int` a asserção compararia `"2"` com `2` e falharia — ou, pior, passaria
 * por coerção em `>` e daria a impressão de estar medindo.
 */
async function contar(db, tabela) {
  const linha = await db.um(`select count(*)::int as n from ${tabela}`);
  return linha.n;
}

// ===========================================================================
// Calendário do cartão — funções puras
// ===========================================================================

test('calendário: fechamento 31 satura no último dia do mês', () => {
  assert.equal(faturas.dataDeFechamento('2026-02', 31), '2026-02-28');
  assert.equal(faturas.dataDeFechamento('2028-02', 31), '2028-02-29', '2028 é bissexto');
  assert.equal(faturas.dataDeFechamento('2026-01', 20), '2026-01-20');
});

test('calendário: vencimento anterior ao fechamento cai no mês seguinte', () => {
  // Fecha 25, vence 5: o vencimento é sempre do mês seguinte.
  assert.equal(faturas.dataDeVencimento('2026-01', 25, 5), '2026-02-05');
  // Fecha 20, vence 27: mesmo mês.
  assert.equal(faturas.dataDeVencimento('2026-01', 20, 27), '2026-01-27');
  // Virada de ano.
  assert.equal(faturas.dataDeVencimento('2026-12', 25, 5), '2027-01-05');
});

test('A11-03: mês curto não faz vencimento posterior coincidir com fechamento', () => {
  assert.equal(faturas.dataDeVencimento('2026-02', 30, 31), '2026-03-31');
  assert.equal(faturas.dataDeVencimento('2028-02', 30, 31), '2028-03-31');
  assert.equal(faturas.dataDeVencimento('2026-04', 30, 31), '2026-05-31');
  assert.equal(faturas.dataDeVencimento('2026-01', 30, 31), '2026-01-31');
});

test('REGRA 6.4 — compra em 28/01 com fechamento dia 20 cai na fatura de fevereiro', () => {
  assert.equal(faturas.faturaDaCompra('2026-01-28', 20), '2026-02', 'é o exemplo literal do briefing');
  assert.equal(faturas.faturaDaCompra('2026-01-20', 20), '2026-01', 'o dia do fechamento ainda entra na fatura do mês');
  assert.equal(faturas.faturaDaCompra('2026-01-19', 20), '2026-01');
});

test('calendário: compra depois do fechamento em dezembro vira fatura de janeiro do ano seguinte', () => {
  assert.equal(faturas.faturaDaCompra('2026-12-28', 20), '2027-01');
});

test('calendário: o status sai do mês corrente do cartão, não do relógio', () => {
  // Em 10/02, com fechamento 20, a fatura corrente é a de fevereiro.
  assert.equal(faturas.statusDeFatura('2026-02', 20, { hoje: HOJE }), 'aberta');
  assert.equal(faturas.statusDeFatura('2026-01', 20, { hoje: HOJE }), 'fechada');
  assert.equal(faturas.statusDeFatura('2026-03', 20, { hoje: HOJE }), 'futura_projetada');
  assert.equal(faturas.statusDeFatura('2026-01', 20, { hoje: HOJE, quitada: true }), 'paga');
});

// ===========================================================================
// REGRA 6.3 — PAGAMENTO DE FATURA NÃO É DESPESA
// ===========================================================================

test('REGRA 6.3 — o total de despesas do mês NÃO muda ao registrar o pagamento da fatura', async (t) => {
  const { db, cc, cartao: c } = await cenario(t);

  // Duas compras de janeiro, antes do fechamento: caem na fatura de janeiro.
  await lancar(db, c.conta_id, '2026-01-05', 'Mercado', '-250,00', { metodo: 'credito' });
  await lancar(db, c.conta_id, '2026-01-12', 'Farmácia', '-130,00', { metodo: 'credito' });
  await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });

  const fatura = (await faturas.listar(db, { contaId: c.conta_id, hoje: HOJE }))
    .find((f) => f.mes_referencia === '2026-01');
  assert.equal(fatura.total_centavos, paraCentavos('-380,00'));

  // A fatura vence em 27/01 e é paga na data do vencimento: mesmo MÊS das
  // compras. É o caso em que a contagem dupla apareceria.
  const antes = await transacoes.totais(db, { mes: '2026-01', regime: 'competencia' });

  await faturas.registrarPagamento(db, fatura.fatura_id, {
    contaOrigemId: cc.conta_id,
    data: '2026-01-27',
    hoje: HOJE,
  });

  const depois = await transacoes.totais(db, { mes: '2026-01', regime: 'competencia' });

  assert.equal(depois.saidas, antes.saidas, 'o pagamento não pode aparecer como saída');
  assert.equal(depois.entradas, antes.entradas, 'nem como entrada');
  assert.equal(depois.resultado, antes.resultado, 'nem mexer no resultado');
  assert.equal(depois.saidas, paraCentavos('-380,00'), 'a despesa é a COMPRA, e continua sendo só ela');

  // O que muda é a coluna de transferências, que é justamente onde o
  // pagamento deve aparecer.
  assert.equal(depois.transferencias - antes.transferencias, 0, 'as duas pernas se anulam');
  assert.equal(depois.quantidade - antes.quantidade, 2, 'mas as duas pernas existem');
});

test('REGRA 6.3 — o mesmo vale no regime de caixa', async (t) => {
  const { db, cc, cartao: c } = await cenario(t);
  await lancar(db, c.conta_id, '2026-01-28', 'Compra depois do fechamento', '-400,00', { metodo: 'credito' });
  await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });

  // Compra em 28/01 cai na fatura de fevereiro, que vence 27/02.
  const fatura = (await faturas.listar(db, { contaId: c.conta_id, hoje: HOJE }))
    .find((f) => f.mes_referencia === '2026-02');

  const antes = await transacoes.totais(db, { mes: '2026-02', regime: 'caixa' });
  await faturas.registrarPagamento(db, fatura.fatura_id, { contaOrigemId: cc.conta_id, data: '2026-02-27', hoje: HOJE });
  const depois = await transacoes.totais(db, { mes: '2026-02', regime: 'caixa' });

  assert.equal(depois.saidas, antes.saidas);
  assert.equal(depois.resultado, antes.resultado);
});

test('REGRA 6.3 — o pagamento move dinheiro de verdade entre as duas contas', async (t) => {
  const { db, cc, cartao: c } = await cenario(t);
  await lancar(db, c.conta_id, '2026-01-10', 'Compra', '-300,00', { metodo: 'credito' });
  await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });
  const fatura = (await faturas.listar(db, { contaId: c.conta_id, hoje: HOJE }))[0];

  // `saldo_centavos` é `bigint` na view e volta como STRING: sem o `Number` a
  // comparação com `paraCentavos(...)` seria `"1000000" === 1000000`, falso.
  const saldo = async (id) => Number(
    (await db.um('select saldo_centavos from v_saldos where conta_id = $1', [id])).saldo_centavos,
  );
  assert.equal(await saldo(cc.conta_id), paraCentavos('10.000,00'));
  assert.equal(await saldo(c.conta_id), paraCentavos('-300,00'), 'a dívida do cartão');

  await faturas.registrarPagamento(db, fatura.fatura_id, { contaOrigemId: cc.conta_id, data: '2026-01-27', hoje: HOJE });

  assert.equal(await saldo(cc.conta_id), paraCentavos('9.700,00'), 'saiu da conta corrente');
  assert.equal(await saldo(c.conta_id), 0, 'a dívida do cartão foi quitada');
});

test('REGRA 6.3 — as duas pernas do pagamento apontam uma para a outra', async (t) => {
  const { db, cc, cartao: c } = await cenario(t);
  await lancar(db, c.conta_id, '2026-01-10', 'Compra', '-100,00', { metodo: 'credito' });
  await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });
  const fatura = (await faturas.listar(db, { contaId: c.conta_id, hoje: HOJE }))[0];

  const r = await faturas.registrarPagamento(db, fatura.fatura_id, { contaOrigemId: cc.conta_id, hoje: HOJE });
  const saida = await transacoes.porId(db, r.transacao_saida_id);
  const entrada = await transacoes.porId(db, r.transacao_entrada_id);

  assert.equal(saida.transferencia_par_id, entrada.transacao_id);
  assert.equal(entrada.transferencia_par_id, saida.transacao_id);
  assert.equal(saida.valor_centavos + entrada.valor_centavos, 0, 'somadas, as pernas se anulam');
  assert.equal(saida.conta_no_resultado, 0);
  assert.equal(entrada.conta_no_resultado, 0);
  assert.equal(saida.pagamento_de_fatura_id, fatura.fatura_id);
});

test('fatura: pagar duas vezes é recusado, e desfazer devolve ao estado anterior', async (t) => {
  const { db, cc, cartao: c } = await cenario(t);
  await lancar(db, c.conta_id, '2026-01-10', 'Compra', '-100,00', { metodo: 'credito' });
  await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });
  const fatura = (await faturas.listar(db, { contaId: c.conta_id, hoje: HOJE }))[0];

  const qtdAntes = await contar(db, 'transacoes');
  await faturas.registrarPagamento(db, fatura.fatura_id, { contaOrigemId: cc.conta_id, hoje: HOJE });

  await assert.rejects(
    () => faturas.registrarPagamento(db, fatura.fatura_id, { contaOrigemId: cc.conta_id, hoje: HOJE }),
    (e) => e instanceof ErroDeDominio && e.status === 409,
  );

  const desfeito = await faturas.desfazerPagamento(db, fatura.fatura_id, { hoje: HOJE });
  assert.equal(desfeito.removidas, 2);
  assert.equal(await contar(db, 'transacoes'), qtdAntes);

  const depois = await db.um('select * from faturas where fatura_id = $1', [fatura.fatura_id]);
  assert.equal(depois.pagamento_transacao_id, null);
  // Linha CRUA da tabela: `total_pago_centavos` é `bigint` e chega como string.
  assert.equal(Number(depois.total_pago_centavos), 0);
  assert.equal(depois.status, 'fechada');
});

test('fatura: pagamento parcial não marca como paga', async (t) => {
  const { db, cc, cartao: c } = await cenario(t);
  await lancar(db, c.conta_id, '2026-01-10', 'Compra', '-500,00', { metodo: 'credito' });
  await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });
  const fatura = (await faturas.listar(db, { contaId: c.conta_id, hoje: HOJE }))[0];

  const r = await faturas.registrarPagamento(db, fatura.fatura_id, {
    contaOrigemId: cc.conta_id,
    valorCentavos: paraCentavos('200,00'),
    hoje: HOJE,
  });
  assert.equal(r.status, 'fechada', 'pagou menos que o total: não está paga');
  assert.equal(r.diferenca_centavos, paraCentavos('-300,00'), 'falta pagar 300');
});

test('fatura: só cartão tem fatura, e cartão não paga cartão', async (t) => {
  const { db, cc, cartao: c } = await cenario(t);
  await assert.rejects(() => faturas.garantirFatura(db, cc.conta_id, '2026-01'), /não é cartão de crédito/);

  const outro = await cartao(db, 'Segundo Cartão');
  await lancar(db, c.conta_id, '2026-01-10', 'Compra', '-100,00', { metodo: 'credito' });
  await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });
  const fatura = (await faturas.listar(db, { contaId: c.conta_id, hoje: HOJE }))[0];

  await assert.rejects(
    () => faturas.registrarPagamento(db, fatura.fatura_id, { contaOrigemId: outro.conta_id, hoje: HOJE }),
    /não se paga com outro cartão/,
  );
});

test('fatura: garantir é idempotente', async (t) => {
  const { db, cartao: c } = await cenario(t);
  const a = await faturas.garantirFatura(db, c.conta_id, '2026-01', { hoje: HOJE });
  const b = await faturas.garantirFatura(db, c.conta_id, '2026-01', { hoje: HOJE });
  assert.equal(a.fatura_id, b.fatura_id);
  assert.equal(await contar(db, 'faturas'), 1);
});

test('fatura: vincular compras é idempotente', async (t) => {
  const { db, cartao: c } = await cenario(t);
  await lancar(db, c.conta_id, '2026-01-05', 'A', '-10,00', { metodo: 'credito' });
  await lancar(db, c.conta_id, '2026-01-28', 'B', '-20,00', { metodo: 'credito' });

  const primeira = await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });
  assert.equal(primeira.vinculadas, 2);
  assert.deepEqual(primeira.meses, ['2026-01', '2026-02']);

  const segunda = await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });
  assert.equal(segunda.vinculadas, 0, 'nada mudou, nada a fazer');
});

// ===========================================================================
// REGRA 6.4 — COMPETÊNCIA vs. CAIXA
// ===========================================================================

test('REGRA 6.4 — competência é a data da compra; caixa é o vencimento da fatura', async (t) => {
  const { db, cartao: c } = await cenario(t);
  await lancar(db, c.conta_id, '2026-01-28', 'Compra depois do fechamento', '-400,00', { metodo: 'credito' });
  await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });

  const lancamento = await db.um('select * from v_transacoes where descricao = $1', ['Compra depois do fechamento']);
  assert.equal(lancamento.data, '2026-01-28', 'competência: quando eu gastei');
  assert.equal(lancamento.data_caixa, '2026-02-27', 'caixa: quando o dinheiro sai, no vencimento da fatura de fevereiro');
  assert.equal(lancamento.data_efetiva_caixa, '2026-02-27');
});

test('REGRA 6.4 — a mesma compra aparece em janeiro por competência e em fevereiro por caixa', async (t) => {
  const { db, cartao: c } = await cenario(t);
  await lancar(db, c.conta_id, '2026-01-28', 'Compra', '-400,00', { metodo: 'credito' });
  await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });

  const janCompetencia = await transacoes.totais(db, { mes: '2026-01', regime: 'competencia' });
  const fevCompetencia = await transacoes.totais(db, { mes: '2026-02', regime: 'competencia' });
  const janCaixa = await transacoes.totais(db, { mes: '2026-01', regime: 'caixa' });
  const fevCaixa = await transacoes.totais(db, { mes: '2026-02', regime: 'caixa' });

  assert.equal(janCompetencia.saidas, paraCentavos('-400,00'));
  assert.equal(fevCompetencia.saidas, 0);
  assert.equal(janCaixa.saidas, 0);
  assert.equal(fevCaixa.saidas, paraCentavos('-400,00'));

  // E o total do ano é o mesmo nos dois regimes — se não fosse, um dos dois
  // estaria inventando ou perdendo dinheiro.
  const anoCompetencia = await transacoes.totais(db, { de: '2026-01-01', ate: '2026-12-31', regime: 'competencia' });
  const anoCaixa = await transacoes.totais(db, { de: '2026-01-01', ate: '2026-12-31', regime: 'caixa' });
  assert.equal(anoCompetencia.resultado, anoCaixa.resultado);
});

// ===========================================================================
// REGRA 6.5 — PARCELAMENTO
// ===========================================================================

test('REGRA 6.5 — a soma das parcelas é EXATAMENTE o total, com residual na última', async (t) => {
  const { db, cartao: c } = await cenario(t);
  // 100,00 em 3: 33,33 + 33,33 + 33,34.
  const p = await parcelamentos.criar(db, {
    descricao: 'Fone de ouvido',
    valor_total_centavos: paraCentavos('100,00'),
    numero_parcelas: 3,
    data_primeira_parcela: '2026-01-15',
    conta_id: c.conta_id,
  }, { hoje: HOJE });

  assert.equal(p.parcelas.length, 3);
  assert.equal(p.soma_parcelas, paraCentavos('-100,00'), 'a soma fecha exata');
  assert.deepEqual(p.parcelas.map((x) => x.valor_centavos), [-3333, -3333, -3334]);
  assert.deepEqual(p.parcelas.map((x) => x.valor_centavos), ratear(-10000, 3), 'é o mesmo ratear da regra 6.1');
});

test('REGRA 6.5 — o total NÃO é despesa do mês da compra', async (t) => {
  const { db, cartao: c } = await cenario(t);
  await parcelamentos.criar(db, {
    descricao: 'Geladeira',
    valor_total_centavos: paraCentavos('1.200,00'),
    numero_parcelas: 12,
    data_primeira_parcela: '2026-01-15',
    conta_id: c.conta_id,
  }, { hoje: HOJE });

  const jan = await transacoes.totais(db, { mes: '2026-01', regime: 'competencia' });
  assert.equal(jan.saidas, paraCentavos('-100,00'), 'janeiro vê UMA parcela, não os 1.200');

  const mar = await transacoes.totais(db, { mes: '2026-03', regime: 'competencia' });
  assert.equal(mar.saidas, paraCentavos('-100,00'), 'março vê a sua');

  const doze = await transacoes.totais(db, { de: '2026-01-01', ate: '2026-12-31', regime: 'competencia' });
  assert.equal(doze.saidas, paraCentavos('-1.200,00'), 'o ano inteiro vê o total, uma vez só');
});

test('REGRA 6.5 — cada parcela cai na fatura do SEU mês', async (t) => {
  const { db, cartao: c } = await cenario(t);
  // Primeira parcela em 25/01, depois do fechamento (dia 20): a parcela 1 já
  // cai na fatura de fevereiro, e as seguintes acompanham.
  const p = await parcelamentos.criar(db, {
    descricao: 'Notebook',
    valor_total_centavos: paraCentavos('900,00'),
    numero_parcelas: 3,
    data_primeira_parcela: '2026-01-25',
    conta_id: c.conta_id,
  }, { hoje: HOJE });

  assert.deepEqual(p.parcelas.map((x) => x.fatura_mes), ['2026-02', '2026-03', '2026-04']);
  assert.deepEqual(p.parcelas.map((x) => x.data), ['2026-01-25', '2026-02-25', '2026-03-25']);
  assert.deepEqual(p.parcelas.map((x) => x.data_caixa), ['2026-02-27', '2026-03-27', '2026-04-27']);
});

test('REGRA 6.5 — parcela mensal satura no fim do mês, sem pular para março', async (t) => {
  const { db, cartao: c } = await cenario(t);
  const p = await parcelamentos.criar(db, {
    descricao: 'Curso',
    valor_total_centavos: paraCentavos('300,00'),
    numero_parcelas: 3,
    data_primeira_parcela: '2026-01-31',
    conta_id: c.conta_id,
  }, { hoje: HOJE });
  assert.deepEqual(p.parcelas.map((x) => x.data), ['2026-01-31', '2026-02-28', '2026-03-31']);
});

test('REGRA 6.5 — editar propaga SÓ para parcelas futuras e não conciliadas', async (t) => {
  const { db, cartao: c } = await cenario(t);
  // ⚠️ `categoriaPorNome` devolve a linha CRUA: `categoria_id` é `bigint` e
  // chega como STRING. Os módulos de domínio convertem na borda deles, então
  // toda comparação com `===` contra o que eles devolvem passa por `Number`.
  const alimentacao = await categoriaPorNome(db, 'Restaurante');
  const idAlimentacao = Number(alimentacao.categoria_id);
  const p = await parcelamentos.criar(db, {
    descricao: 'Compra antiga',
    valor_total_centavos: paraCentavos('600,00'),
    numero_parcelas: 6,
    data_primeira_parcela: '2026-01-10',
    conta_id: c.conta_id,
  }, { hoje: HOJE });

  // Concilia a parcela de março, que é futura em relação a HOJE (10/02).
  const marco = p.parcelas.find((x) => x.data === '2026-03-10');
  await db.executar('update transacoes set conciliado = 1 where transacao_id = $1', [marco.transacao_id]);

  const r = await parcelamentos.atualizar(db, p.parcelamento_id, {
    descricao: 'Compra renomeada',
    categoria_id: idAlimentacao,
  }, { hoje: HOJE });

  // 6 parcelas: jan e fev são passado; março está conciliada. Sobram abr/mai/jun.
  assert.equal(r.propagadas, 3);
  assert.equal(r.preservadas, 3);

  const depois = await parcelamentos.porId(db, p.parcelamento_id);
  const janeiro = depois.parcelas.find((x) => x.data === '2026-01-10');
  const abril = depois.parcelas.find((x) => x.data === '2026-04-10');

  assert.match(janeiro.descricao, /Compra antiga/, 'o passado NUNCA é reescrito');
  assert.equal(janeiro.categoria_id, null);
  assert.match(abril.descricao, /Compra renomeada/);
  assert.equal(abril.categoria_id, idAlimentacao);

  const marcoDepois = depois.parcelas.find((x) => x.data === '2026-03-10');
  assert.match(marcoDepois.descricao, /Compra antiga/, 'conciliada com o extrato: também não se toca');

  assert.equal(depois.soma_parcelas, paraCentavos('-600,00'), 'editar não pode mudar o total');
});

test('REGRA 6.5 — parcelamento com parcela conciliada não pode ser excluído', async (t) => {
  const { db, cartao: c } = await cenario(t);
  const p = await parcelamentos.criar(db, {
    descricao: 'Compra',
    valor_total_centavos: paraCentavos('200,00'),
    numero_parcelas: 2,
    data_primeira_parcela: '2026-01-10',
    conta_id: c.conta_id,
  }, { hoje: HOJE });

  await db.executar('update transacoes set conciliado = 1 where transacao_id = $1', [p.parcelas[0].transacao_id]);
  await assert.rejects(
    () => parcelamentos.excluir(db, p.parcelamento_id),
    (e) => e instanceof ErroDeDominio && e.status === 409 && /concilia/i.test(e.message),
  );

  await db.executar('update transacoes set conciliado = 0 where transacao_id = $1', [p.parcelas[0].transacao_id]);
  const r = await parcelamentos.excluir(db, p.parcelamento_id);
  assert.equal(r.parcelas_removidas, 2);
  assert.equal(await contar(db, 'parcelamentos'), 0);
});

test('parcelamento: entrada inválida é recusada com mensagem de campo', async (t) => {
  const { db, cartao: c } = await cenario(t);
  const base = {
    descricao: 'X', valor_total_centavos: 10000, numero_parcelas: 3,
    data_primeira_parcela: '2026-01-10', conta_id: c.conta_id,
  };
  await assert.rejects(() => parcelamentos.criar(db, { ...base, numero_parcelas: 1 }), /entre 2 e 99/);
  await assert.rejects(() => parcelamentos.criar(db, { ...base, valor_total_centavos: 0 }), /diferentes de zero/);
  await assert.rejects(() => parcelamentos.criar(db, { ...base, valor_total_centavos: 100.5 }), /centavos inteiros/);
  await assert.rejects(() => parcelamentos.criar(db, { ...base, descricao: '  ' }), /descrição é obrigatória/);
  await assert.rejects(() => parcelamentos.criar(db, { ...base, data_primeira_parcela: '15/01/2026' }), /YYYY-MM-DD/);
});

test('parcelamento: as tags do lançamento valem para TODAS as parcelas', async (t) => {
  const { db, cartao: c } = await cenario(t);
  const p = await parcelamentos.criar(db, {
    descricao: 'Bicicleta',
    valor_total_centavos: paraCentavos('900,00'),
    numero_parcelas: 3,
    data_primeira_parcela: '2026-01-10',
    conta_id: c.conta_id,
    tags: ['lazer', 'presente'],
  }, { hoje: HOJE });

  for (const parcela of p.parcelas) {
    const nomes = (await db.todos(
      `select t.nome from transacao_tags tt
         join tags t on t.tag_id = tt.tag_id
        where tt.transacao_id = $1 order by t.nome`,
      [parcela.transacao_id],
    )).map((x) => x.nome);
    assert.deepEqual(nomes, ['lazer', 'presente'], 'tag marcada no formulário não some ao parcelar');
  }
  assert.equal(await contar(db, 'tags'), 2, 'a tag é criada uma vez, não uma por parcela');
});

// ===========================================================================
// REGRA 6.5 — PARCELAR UM LANÇAMENTO QUE JÁ EXISTE
// ===========================================================================

test('parcelar: o lançamento à vista é SUBSTITUÍDO pelas parcelas, não somado a elas', async (t) => {
  const { db, cartao: c } = await cenario(t);
  const restaurante = await categoriaPorNome(db, 'Restaurante');
  const idRestaurante = Number(restaurante.categoria_id);
  const lancamento = await lancar(db, c.conta_id, '2026-01-15', 'Geladeira', '-1.200,00', {
    categoria_id: idRestaurante,
    contraparte: 'Loja Sintética',
    observacao: 'chegou com risco',
    tags: ['casa'],
  });

  const antes = await transacoes.totais(db, { de: '2026-01-01', ate: '2026-12-31', regime: 'competencia' });
  assert.equal(antes.saidas, paraCentavos('-1.200,00'));

  const p = await parcelamentos.parcelar(db, lancamento.transacao_id, { numero_parcelas: 12, hoje: HOJE });

  assert.equal(p.parcelas.length, 12);
  assert.equal(p.soma_parcelas, paraCentavos('-1.200,00'), 'a soma continua fechando com a compra');
  assert.equal(await transacoes.porId(db, lancamento.transacao_id), null, 'o lançamento original deixou de existir');

  const depois = await transacoes.totais(db, { de: '2026-01-01', ate: '2026-12-31', regime: 'competencia' });
  assert.equal(depois.saidas, paraCentavos('-1.200,00'), 'o ano vê a compra UMA vez, não duas');

  const jan = await transacoes.totais(db, { mes: '2026-01', regime: 'competencia' });
  assert.equal(jan.saidas, paraCentavos('-100,00'), 'janeiro passou a ver só a primeira parcela');

  // O que o usuário tinha preenchido no lançamento acompanha as parcelas.
  assert.equal(p.categoria_id, idRestaurante);
  assert.ok(p.parcelas.every((x) => x.categoria_id === idRestaurante));
  assert.ok(p.parcelas.every((x) => x.contraparte === 'Loja Sintética'));
  assert.equal(p.observacao, 'chegou com risco');
  const tagsDaPrimeira = (await db.todos(
    `select t.nome from transacao_tags tt
       join tags t on t.tag_id = tt.tag_id
      where tt.transacao_id = $1`,
    [p.parcelas[0].transacao_id],
  )).map((x) => x.nome);
  assert.deepEqual(tagsDaPrimeira, ['casa']);

  // Cartão: cada parcela entrou na fatura do seu mês, como se tivesse nascido
  // parcelada. A compra é do dia 15, antes do fechamento (20).
  assert.deepEqual(p.parcelas.slice(0, 3).map((x) => x.fatura_mes), ['2026-01', '2026-02', '2026-03']);

  assert.equal((await invariantes.verificar(db)).ok, true);
});

test('parcelar: a data do lançamento vira a competência da PRIMEIRA parcela', async (t) => {
  const { db, cartao: c } = await cenario(t);
  const lancamento = await lancar(db, c.conta_id, '2026-01-31', 'Curso', '-300,00');
  const p = await parcelamentos.parcelar(db, lancamento.transacao_id, { numero_parcelas: 3, hoje: HOJE });
  assert.deepEqual(p.parcelas.map((x) => x.data), ['2026-01-31', '2026-02-28', '2026-03-31'],
    'e a mensal continua saturando no fim do mês');
  assert.equal(p.data_primeira_parcela, '2026-01-31');
});

test('parcelar: receita à vista vira receita parcelada, com o sinal preservado', async (t) => {
  const { db, cc } = await cenario(t);
  const lancamento = await lancar(db, cc.conta_id, '2026-01-10', 'Venda a prazo', '300,00');
  const p = await parcelamentos.parcelar(db, lancamento.transacao_id, { numero_parcelas: 3, hoje: HOJE });
  assert.equal(p.soma_parcelas, paraCentavos('300,00'));
  assert.ok(p.parcelas.every((x) => x.valor_centavos > 0));
});

test('parcelar: recusa o que não pode ser reescrito', async (t) => {
  const { db, cc, cartao: c } = await cenario(t);

  const conciliado = await lancar(db, c.conta_id, '2026-01-10', 'Compra conferida', '-100,00', { conciliado: 1 });
  await assert.rejects(
    () => parcelamentos.parcelar(db, conciliado.transacao_id, { numero_parcelas: 2, hoje: HOJE }),
    (e) => e instanceof ErroDeDominio && e.status === 409 && /desconcilie/i.test(e.message),
  );

  const p = await parcelamentos.criar(db, {
    descricao: 'Já parcelado',
    valor_total_centavos: paraCentavos('200,00'),
    numero_parcelas: 2,
    data_primeira_parcela: '2026-01-10',
    conta_id: c.conta_id,
  }, { hoje: HOJE });
  await assert.rejects(
    () => parcelamentos.parcelar(db, p.parcelas[0].transacao_id, { numero_parcelas: 3, hoje: HOJE }),
    (e) => e instanceof ErroDeDominio && e.status === 409 && /já é parcela/i.test(e.message),
  );

  await assert.rejects(
    () => parcelamentos.parcelar(db, 999999, { numero_parcelas: 2, hoje: HOJE }),
    (e) => e instanceof ErroDeDominio && e.status === 404,
  );

  const lancamento = await lancar(db, cc.conta_id, '2026-01-10', 'Compra', '-100,00');
  await assert.rejects(
    () => parcelamentos.parcelar(db, lancamento.transacao_id, { numero_parcelas: 1, hoje: HOJE }),
    /entre 2 e 99/,
  );
});

test('parcelar: a recusa não deixa rastro — nem parcelamento, nem parcela', async (t) => {
  const { db, cc } = await cenario(t);
  const lancamento = await lancar(db, cc.conta_id, '2026-01-10', 'Compra', '-100,00');
  await assert.rejects(() => parcelamentos.parcelar(db, lancamento.transacao_id, { numero_parcelas: 0, hoje: HOJE }));

  assert.equal(await contar(db, 'parcelamentos'), 0);
  assert.ok(await transacoes.porId(db, lancamento.transacao_id), 'o lançamento original continua lá');
  assert.equal(await contar(db, 'transacoes'), 1);
});

test('parcelar: a prévia do navegador reparte os centavos como o servidor', () => {
  // `formato.js` espelha `money.mjs` de propósito (é a única fonte de
  // formatação do frontend). Este teste é o que impede as duas de divergirem:
  // uma prévia que arredondasse por conta própria mostraria na tela um valor de
  // parcela que o banco não vai gravar.
  const casos = [
    [-10000, 3], [-10000, 7], [10000, 3], [-120000, 12], [-1, 2], [-99999, 99],
    [-3, 2], [7, 4], [-100000, 6], [-250050, 5],
  ];
  for (const [total, n] of casos) {
    assert.deepEqual(rateiaNoNavegador(total, n), ratear(total, n), `total ${total} em ${n}`);
  }
});

test('parcelamento: receita parcelada mantém o sinal positivo', async (t) => {
  const { db, cc } = await cenario(t);
  const p = await parcelamentos.criar(db, {
    descricao: 'Venda a prazo',
    tipo: 'receita',
    valor_total_centavos: paraCentavos('300,00'),
    numero_parcelas: 3,
    data_primeira_parcela: '2026-01-10',
    conta_id: cc.conta_id,
  }, { hoje: HOJE });
  assert.equal(p.soma_parcelas, paraCentavos('300,00'));
  assert.ok(p.parcelas.every((x) => x.valor_centavos > 0));
});

// ===========================================================================
// PROJEÇÃO DE FATURA
// ===========================================================================

test('projeção: parcela futura NÃO é contada duas vezes', async (t) => {
  const { db, cartao: c } = await cenario(t);
  // 3 parcelas de 100: jan (passado), fev (passado — dia 5), mar (futuro).
  await parcelamentos.criar(db, {
    descricao: 'Parcelado',
    valor_total_centavos: paraCentavos('300,00'),
    numero_parcelas: 3,
    data_primeira_parcela: '2026-01-05',
    conta_id: c.conta_id,
  }, { hoje: HOJE });

  const r = await faturas.projetar(db, c.conta_id, { meses: 6, hoje: HOJE });
  assert.equal(r.mes_corrente, '2026-02');

  const soma = r.projecoes.reduce((a, p) => a + p.total_previsto_centavos, 0);
  const marco = r.projecoes.find((p) => p.mes_referencia === '2026-03');

  assert.equal(marco.realizado_centavos, 0, 'a parcela de março ainda não aconteceu');
  assert.equal(marco.agendado_centavos, paraCentavos('-100,00'), 'está agendada, e conta uma vez');
  assert.equal(marco.total_previsto_centavos, paraCentavos('-100,00'));
  assert.equal(marco.confianca, 'alta', 'parcela cadastrada é certeza alta');

  // A projeção começa em fevereiro, então só as parcelas de fev e mar entram.
  assert.equal(soma, paraCentavos('-200,00'), 'somando os 6 meses, nada é duplicado');
});

test('projeção: 12 meses coerentes, com a decomposição por parcelamento', async (t) => {
  const { db, cartao: c } = await cenario(t);
  await parcelamentos.criar(db, {
    descricao: 'Geladeira',
    valor_total_centavos: paraCentavos('1.200,00'),
    numero_parcelas: 12,
    data_primeira_parcela: '2026-02-05',
    conta_id: c.conta_id,
  }, { hoje: HOJE });

  const r = await faturas.projetar(db, c.conta_id, { meses: 12, hoje: HOJE });
  assert.equal(r.projecoes.length, 12);

  const total = r.projecoes.reduce((a, p) => a + p.total_previsto_centavos, 0);
  assert.equal(total, paraCentavos('-1.200,00'), 'as 12 parcelas, uma vez cada');

  const fev = r.projecoes[0];
  assert.equal(fev.componentes.parcelas.length, 1);
  assert.equal(fev.componentes.parcelas[0].descricao, 'Geladeira');
  assert.equal(fev.componentes.parcelas[0].parcela, '1/12');
  assert.equal(fev.realizado_centavos, paraCentavos('-100,00'), '05/02 já passou em 10/02');

  const mar = r.projecoes[1];
  assert.equal(mar.componentes.parcelas[0].parcela, '2/12');
  assert.ok(mar.projetada, 'meses futuros são sempre marcados como projeção');
});

test('projeção: cartão vazio devolve 12 meses zerados, não erro', async (t) => {
  const { db, cartao: c } = await cenario(t);
  const r = await faturas.projetar(db, c.conta_id, { meses: 12, hoje: HOJE });
  assert.equal(r.projecoes.length, 12);
  assert.ok(r.projecoes.every((p) => p.total_previsto_centavos === 0));
  assert.ok(r.projecoes.every((p) => p.confianca === 'vazio'), 'mês sem nada não é "realizado"');
});

// ===========================================================================
// REGRA 6.10 — RECONCILIAÇÃO
// ===========================================================================

test('REGRA 6.10 — saldo que bate concilia tudo até a data', async (t) => {
  const { db, cc } = await cenario(t);
  await lancar(db, cc.conta_id, '2026-01-05', 'Salário', '3.000,00');
  await lancar(db, cc.conta_id, '2026-01-10', 'Aluguel', '-1.500,00');
  await lancar(db, cc.conta_id, '2026-02-20', 'Depois do corte', '-99,00');

  const r = await reconciliacao.conferir(db, {
    contaId: cc.conta_id,
    data: '2026-01-31',
    saldoInformadoCentavos: paraCentavos('11.500,00'), // 10.000 + 3.000 − 1.500
  });

  assert.equal(r.confere, true);
  assert.equal(r.delta_centavos, 0);
  assert.equal(r.conciliadas, 2, 'só o que entrou até 31/01');

  const depoisDoCorte = await db.um('select conciliado from transacoes where descricao = $1', ['Depois do corte']);
  assert.equal(depoisDoCorte.conciliado, 0, 'o que veio depois do corte não foi conferido');
});

test('REGRA 6.10 — saldo que diverge mostra o delta e o candidato que o explica', async (t) => {
  const { db, cc } = await cenario(t);
  await lancar(db, cc.conta_id, '2026-01-05', 'Salário', '3.000,00');
  await lancar(db, cc.conta_id, '2026-01-10', 'Lançamento duplicado por engano', '-250,00');

  // O banco diz que sobrou 250 a mais: aquele lançamento não existia.
  const r = await reconciliacao.analisar(db, {
    contaId: cc.conta_id,
    data: '2026-01-31',
    saldoInformadoCentavos: paraCentavos('13.000,00'),
  });

  assert.equal(r.confere, false);
  assert.equal(r.saldo_calculado_centavos, paraCentavos('12.750,00'));
  assert.equal(r.delta_centavos, paraCentavos('250,00'));

  const exato = r.candidatos.filter((x) => x.explica_sozinho);
  assert.equal(exato.length, 1);
  assert.equal(exato[0].descricao, 'Lançamento duplicado por engano');
  assert.equal(r.candidatos[0].transacao_id, exato[0].transacao_id, 'o mais próximo vem primeiro');
});

test('REGRA 6.10 — ajustar cria um lançamento visível do valor exato do delta', async (t) => {
  const { db, cc } = await cenario(t);
  await lancar(db, cc.conta_id, '2026-01-05', 'Salário', '3.000,00');

  const conferida = await reconciliacao.conferir(db, {
    contaId: cc.conta_id,
    data: '2026-01-31',
    saldoInformadoCentavos: paraCentavos('12.960,00'), // 40,00 a menos que o calculado
  });
  assert.equal(conferida.delta_centavos, paraCentavos('-40,00'));
  assert.equal(conferida.confere, false);

  const r = await reconciliacao.resolver(db, conferida.reconciliacao_id, {
    modo: 'ajustar',
    observacao: 'tarifa que não veio no extrato',
  });

  const ajuste = await transacoes.porId(db, r.ajuste_transacao_id);
  assert.equal(ajuste.valor_centavos, paraCentavos('-40,00'));
  assert.equal(ajuste.categoria_nome, 'Ajuste de saldo', 'a categoria de sistema, não uma inventada');
  assert.equal(ajuste.conciliado, 1);

  // O ajuste move o SALDO e não mexe nas despesas: ele é o app admitindo que
  // não sabe o que houve, não um gasto descoberto. Se entrasse como despesa,
  // o relatório por categoria ganharia um gasto fantasma de 40,00 (ADR-0016).
  assert.equal(ajuste.categoria_tipo, 'transferencia');
  assert.equal(ajuste.conta_no_resultado, 0);
  assert.equal(
    (await transacoes.totais(db, { mes: '2026-01', regime: 'competencia' })).saidas,
    0,
    'janeiro não tinha despesa nenhuma, e continua sem',
  );

  // E agora o saldo do app bate com o extrato.
  assert.equal(
    await reconciliacao.saldoCalculado(db, cc.conta_id, '2026-01-31'),
    paraCentavos('12.960,00'),
  );
});

test('REGRA 6.10 — resolver de novo é recusado, e modo inválido também', async (t) => {
  const { db, cc } = await cenario(t);
  await lancar(db, cc.conta_id, '2026-01-05', 'Salário', '3.000,00');
  const c = await reconciliacao.conferir(db, {
    contaId: cc.conta_id, data: '2026-01-31', saldoInformadoCentavos: paraCentavos('12.000,00'),
  });

  await assert.rejects(() => reconciliacao.resolver(db, c.reconciliacao_id, { modo: 'inventado' }), /modo inválido/);
  await reconciliacao.resolver(db, c.reconciliacao_id, { modo: 'ignorar' });
  await assert.rejects(
    () => reconciliacao.resolver(db, c.reconciliacao_id, { modo: 'ignorar' }),
    (e) => e.status === 409,
  );
});

test('REGRA 6.10 — cartão de crédito é recusado: cartão se confere pela fatura', async (t) => {
  const { db, cartao: c } = await cenario(t);
  await assert.rejects(
    () => reconciliacao.analisar(db, { contaId: c.conta_id, data: '2026-01-31', saldoInformadoCentavos: 0 }),
    /cartão de crédito/,
  );
});

test('REGRA 6.10 — o delta gravado é sempre informado menos calculado', async (t) => {
  const { db, cc } = await cenario(t);
  await lancar(db, cc.conta_id, '2026-01-05', 'Salário', '1.234,56');
  const r = await reconciliacao.conferir(db, {
    contaId: cc.conta_id, data: '2026-01-31', saldoInformadoCentavos: paraCentavos('9.876,54'),
  });
  const linha = await db.um('select * from reconciliacoes where reconciliacao_id = $1', [r.reconciliacao_id]);
  // Linha CRUA: os três são `bigint` e chegam como STRING. Sem os `Number`, a
  // subtração da direita ainda funcionaria por coerção, mas o lado esquerdo
  // seria a string `"-1358802"` comparada com o número — falso por tipo.
  assert.equal(
    Number(linha.delta_centavos),
    Number(linha.saldo_informado_centavos) - Number(linha.saldo_calculado_centavos),
  );
});

// ===========================================================================
// INVARIANTES — "Verificar integridade" sobre as REGRAS
// ===========================================================================

test('invariantes: um banco construído pelo app está consistente', async (t) => {
  const { db, cc, cartao: c } = await cenario(t);
  await lancar(db, c.conta_id, '2026-01-28', 'Compra', '-400,00', { metodo: 'credito' });
  await parcelamentos.criar(db, {
    descricao: 'Parcelado', valor_total_centavos: paraCentavos('100,00'),
    numero_parcelas: 3, data_primeira_parcela: '2026-01-15', conta_id: c.conta_id,
  }, { hoje: HOJE });
  await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });
  const f = (await faturas.listar(db, { contaId: c.conta_id, hoje: HOJE })).find((x) => x.mes_referencia === '2026-01');
  await faturas.registrarPagamento(db, f.fatura_id, { contaOrigemId: cc.conta_id, hoje: HOJE });
  await reconciliacao.conferir(db, { contaId: cc.conta_id, data: '2026-01-31', saldoInformadoCentavos: paraCentavos('1,00') });

  const r = await invariantes.verificar(db);
  assert.equal(r.ok, true, JSON.stringify(r.problemas, null, 2));
  assert.ok(r.verificadas.length >= 12, 'todas as verificações rodaram');
});

test('invariantes: soma de parcelas sabotada é detectada', async (t) => {
  const { db, cartao: c } = await cenario(t);
  const p = await parcelamentos.criar(db, {
    descricao: 'Parcelado', valor_total_centavos: paraCentavos('300,00'),
    numero_parcelas: 3, data_primeira_parcela: '2026-01-15', conta_id: c.conta_id,
  }, { hoje: HOJE });

  await db.executar('update transacoes set valor_centavos = -9999 where transacao_id = $1', [p.parcelas[0].transacao_id]);

  const r = await invariantes.verificar(db);
  assert.equal(r.ok, false);
  const achado = r.problemas.find((x) => x.nome === 'parcelamento_soma');
  assert.ok(achado, 'a divergência de soma tem de aparecer nomeada');
  assert.equal(achado.regra, '6.5');
  // Os exemplos vêm CRUS do SQL das invariantes: `parcelamento_id` é `bigint`.
  assert.equal(Number(achado.exemplos[0].parcelamento_id), p.parcelamento_id);
});

test('invariantes: pagamento de fatura recategorizado como despesa é detectado', async (t) => {
  const { db, cc, cartao: c } = await cenario(t);
  await lancar(db, c.conta_id, '2026-01-10', 'Compra', '-100,00', { metodo: 'credito' });
  await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });
  const f = (await faturas.listar(db, { contaId: c.conta_id, hoje: HOJE }))[0];
  const pago = await faturas.registrarPagamento(db, f.fatura_id, { contaOrigemId: cc.conta_id, hoje: HOJE });

  // Alguém "consertou" a categoria do pagamento para uma de despesa e quebrou
  // o par. As duas coisas têm de ser vistas.
  const despesa = await categoriaPorNome(db, 'Restaurante');
  await db.executar(
    'update transacoes set categoria_id = $1, transferencia_par_id = null where transacao_id = $2',
    [despesa.categoria_id, pago.transacao_saida_id],
  );

  const r = await invariantes.verificar(db);
  assert.equal(r.ok, false);
  assert.ok(r.problemas.find((x) => x.nome === 'pagamento_com_categoria_errada'), 'regra 6.3 violada e detectada');
  assert.ok(r.problemas.find((x) => x.nome === 'pagamento_sem_par'));
});

test('invariantes: perna de pagamento apagada desbalanceia e é detectada', async (t) => {
  const { db, cc, cartao: c } = await cenario(t);
  await lancar(db, c.conta_id, '2026-01-10', 'Compra', '-100,00', { metodo: 'credito' });
  await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });
  const f = (await faturas.listar(db, { contaId: c.conta_id, hoje: HOJE }))[0];
  const pago = await faturas.registrarPagamento(db, f.fatura_id, { contaOrigemId: cc.conta_id, hoje: HOJE });

  await db.executar('update transacoes set valor_centavos = -1 where transacao_id = $1', [pago.transacao_entrada_id]);

  const r = await invariantes.verificar(db);
  assert.equal(r.ok, false);
  const achado = r.problemas.find((x) => x.nome === 'pagamento_desbalanceado');
  assert.ok(achado, 'as duas pernas não somam mais zero');
  assert.equal(Number(achado.exemplos[0].fatura_id), f.fatura_id);
});

test('invariantes: compra na fatura do mês errado é detectada', async (t) => {
  const { db, cartao: c } = await cenario(t);
  await lancar(db, c.conta_id, '2026-01-28', 'Compra', '-400,00', { metodo: 'credito' });
  await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });

  const janeiro = await faturas.garantirFatura(db, c.conta_id, '2026-01', { hoje: HOJE });
  await db.executar(
    'update transacoes set fatura_id = $1, data_caixa = $2 where descricao = $3',
    [janeiro.fatura_id, janeiro.data_vencimento, 'Compra'],
  );

  const r = await invariantes.verificar(db);
  assert.equal(r.ok, false);
  const achado = r.problemas.find((x) => x.nome === 'fatura_mes_de_competencia');
  assert.ok(achado);
  assert.equal(achado.exemplos[0].fatura_correta, '2026-02');
});

// ===========================================================================
// v_saldos — a view que alimenta `estado.contas` no frontend
// ===========================================================================

test('v_saldos carrega a conta INTEIRA, não uma projeção parcial', async (t) => {
  const { db } = await cenario(t);
  const lista = await contas.listar(db);
  const c = lista.find((x) => x.tipo === 'cartao_credito');

  // Sem estes três, o cabeçalho da tela de faturas escrevia "fecha dia
  // undefined" e o formulário de edição perdia o ciclo do cartão.
  assert.equal(c.dia_fechamento, 20);
  assert.equal(c.dia_vencimento, 27);
  assert.equal(c.limite_total_centavos, paraCentavos('5.000,00'));

  const corrente = lista.find((x) => x.tipo === 'conta_corrente');
  assert.equal(corrente.instituicao, 'Banco Sintético');
  assert.equal(corrente.data_saldo_inicial, '2026-01-01');
  assert.equal(corrente.dia_fechamento, null, 'conta corrente não tem ciclo de fatura');
});

test('editar uma conta a partir do que a listagem devolve não perde campo nenhum', async (t) => {
  const { db } = await cenario(t);
  const antes = (await contas.listar(db)).find((x) => x.tipo === 'cartao_credito');

  // É exatamente o que a tela faz: pega o objeto da listagem, muda um campo e
  // manda de volta. Se a view não trouxesse os campos, isto os apagaria.
  const depois = await contas.atualizar(db, antes.conta_id, { ...antes, nome: 'Cartão Renomeado' });

  assert.equal(depois.nome, 'Cartão Renomeado');
  assert.equal(depois.dia_fechamento, 20);
  assert.equal(depois.dia_vencimento, 27);
  assert.equal(depois.instituicao, 'Banco Sintético');
  assert.equal(depois.data_saldo_inicial, '2026-01-01');
});

test('v_saldos: o uso do limite só existe para cartão COM limite', async (t) => {
  const { db, cartao: c } = await cenario(t);
  await lancar(db, c.conta_id, '2026-01-10', 'Compra', '-1.500,00', { metodo: 'credito' });

  const lista = await contas.listar(db);
  assert.equal(lista.find((x) => x.conta_id === c.conta_id).usado_do_limite_centavos, paraCentavos('1.500,00'));
  assert.equal(lista.find((x) => x.tipo === 'conta_corrente').usado_do_limite_centavos, null);

  const semLimite = await cartao(db, 'Sem limite', { limite_total_centavos: null });
  assert.equal(
    (await contas.listar(db)).find((x) => x.conta_id === semLimite.conta_id).usado_do_limite_centavos,
    null,
    'sem limite informado, a fração não significa nada — melhor null que um número inventado',
  );
});

// ===========================================================================
// API — as rotas existem e respondem (o defeito da Fase 3 era não existirem)
// ===========================================================================

test('API: o ciclo inteiro do cartão pelas rotas HTTP', async () => {
  const s = await servidorDeTeste();
  try {
    const cc = await s.pedir('/api/contas', {
      metodo: 'POST',
      corpo: { nome: 'CC', tipo: 'conta_corrente', saldo_inicial_centavos: 1000000, data_saldo_inicial: '2026-01-01' },
    });
    assert.equal(cc.status, 201);

    const cartaoResp = await s.pedir('/api/contas', {
      metodo: 'POST',
      corpo: {
        nome: 'Cartão', tipo: 'cartao_credito', data_saldo_inicial: '2026-01-01',
        dia_fechamento: 20, dia_vencimento: 27, limite_total_centavos: 500000,
      },
    });
    assert.equal(cartaoResp.status, 201);
    const contaCartao = cartaoResp.corpo.conta_id;

    const parc = await s.pedir('/api/parcelamentos', {
      metodo: 'POST',
      corpo: {
        descricao: 'Notebook', valor_total_centavos: 300000, numero_parcelas: 3,
        data_primeira_parcela: '2026-01-10', conta_id: contaCartao,
        chave_idempotencia: 'cartao-notebook-001',
      },
    });
    assert.equal(parc.status, 201);
    assert.equal(parc.corpo.soma_parcelas, -300000);

    const lista = await s.pedir(`/api/faturas?conta_id=${contaCartao}`);
    assert.equal(lista.status, 200);
    assert.equal(lista.corpo.faturas.length, 3, 'três parcelas, três faturas');

    const projecao = await s.pedir(`/api/faturas/projecao?conta_id=${contaCartao}&meses=6`);
    assert.equal(projecao.status, 200);
    assert.equal(projecao.corpo.projecoes.length, 6);

    // A rota literal não pode ser engolida pela paramétrica `/api/faturas/:id`.
    assert.ok(!('fatura_id' in projecao.corpo), '/projecao não é um id de fatura');

    const primeira = lista.corpo.faturas.at(-1);
    const detalhe = await s.pedir(`/api/faturas/${primeira.fatura_id}`);
    assert.equal(detalhe.status, 200);
    assert.equal(detalhe.corpo.parcelas.length, 1);
    assert.equal(detalhe.corpo.parcelas[0].compra, 'Notebook');

    const pagamento = await s.pedir(`/api/faturas/${primeira.fatura_id}/pagamento`, {
      metodo: 'POST',
      corpo: { conta_origem_id: cc.corpo.conta_id, data: '2026-01-27' },
    });
    assert.equal(pagamento.status, 201);

    const dobrado = await s.pedir(`/api/faturas/${primeira.fatura_id}/pagamento`, {
      metodo: 'POST',
      corpo: { conta_origem_id: cc.corpo.conta_id },
    });
    assert.equal(dobrado.status, 409);

    const desfeito = await s.pedir(`/api/faturas/${primeira.fatura_id}/pagamento`, { metodo: 'DELETE' });
    assert.equal(desfeito.status, 200);

    const rec = await s.pedir('/api/reconciliacoes/analisar', {
      metodo: 'POST',
      corpo: { conta_id: cc.corpo.conta_id, data: '2026-01-31', saldo_informado_centavos: 1000000 },
    });
    assert.equal(rec.status, 200);
    assert.equal(rec.corpo.confere, true);

    const integridade = await s.pedir('/api/integridade');
    assert.equal(integridade.status, 200);
    assert.equal(integridade.corpo.ok, true, JSON.stringify(integridade.corpo.invariantes?.problemas));
  } finally {
    await s.fechar();
  }
});

test('API: erro de domínio vira status e campo, não 500', async () => {
  const s = await servidorDeTeste();
  try {
    const semConta = await s.pedir('/api/faturas/projecao');
    assert.equal(semConta.status, 400);
    assert.equal(semConta.corpo.campo, 'conta_id');

    const inexistente = await s.pedir('/api/faturas/999');
    assert.equal(inexistente.status, 404);

    const parcRuim = await s.pedir('/api/parcelamentos', {
      metodo: 'POST',
      corpo: { descricao: 'X', valor_total_centavos: 100, numero_parcelas: 1, data_primeira_parcela: '2026-01-01', conta_id: 1, chave_idempotencia: 'cartao-invalido-001' },
    });
    assert.equal(parcRuim.status, 400);
    assert.equal(parcRuim.corpo.campo, 'numero_parcelas');
  } finally {
    await s.fechar();
  }
});

test('API: POST /api/transacoes/:id/parcelar divide um lançamento já registrado', async () => {
  const s = await servidorDeTeste();
  try {
    const conta = await s.pedir('/api/contas', {
      metodo: 'POST',
      corpo: {
        nome: 'Cartão', tipo: 'cartao_credito', data_saldo_inicial: '2026-01-01',
        dia_fechamento: 20, dia_vencimento: 27, limite_total_centavos: 500000,
      },
    });
    const contaId = conta.corpo.conta_id;

    const lancamento = await s.pedir('/api/transacoes', {
      metodo: 'POST',
      corpo: { conta_id: contaId, data: '2026-01-10', descricao: 'Notebook', valor_centavos: -300000 },
    });
    assert.equal(lancamento.status, 201);
    const id = lancamento.corpo.transacao_id;

    // A paramétrica `/api/transacoes/:id` não pode engolir `/:id/parcelar`.
    const r = await s.pedir(`/api/transacoes/${id}/parcelar`, {
      metodo: 'POST',
      corpo: { numero_parcelas: 3, chave_idempotencia: 'cartao-conversao-001' },
    });
    assert.equal(r.status, 201);
    assert.equal(r.corpo.parcelas.length, 3);
    assert.equal(r.corpo.soma_parcelas, -300000);

    const sumiu = await s.pedir(`/api/transacoes/${id}`);
    assert.equal(sumiu.status, 404, 'o lançamento à vista foi substituído pelas parcelas');

    const repetido = await s.pedir(`/api/transacoes/${r.corpo.parcelas[0].transacao_id}/parcelar`, {
      metodo: 'POST',
      corpo: { numero_parcelas: 2, chave_idempotencia: 'cartao-reparcelar-001' },
    });
    assert.equal(repetido.status, 409, 'parcela não se reparcela');

    const integridade = await s.pedir('/api/integridade');
    assert.equal(integridade.status, 200);
    assert.equal(integridade.corpo.ok, true, JSON.stringify(integridade.corpo.invariantes?.problemas));
  } finally {
    await s.fechar();
  }
});
