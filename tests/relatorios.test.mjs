/**
 * Fase 5 — relatórios.
 *
 * Três afirmações que valem para os sete, e que esta suíte trava:
 *
 *   1. Todo relatório DECLARA o regime que usou.
 *   2. Transferência e pagamento de fatura ficam FORA de qualquer análise de
 *      gasto — senão pagar a fatura vira a maior "despesa" do mês.
 *   3. Nenhum número é derivado de outro número (regra 6.9). As partes somam
 *      o todo porque saem da mesma fonte, não porque uma foi calculada da outra.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoMigrado, fecharBanco, contaCorrente, cartao, categoriaPorNome, lancar, servidorDeTeste } from './ajuda.mjs';
import * as relatorios from '../src/dominio/relatorios.mjs';
import * as faturas from '../src/dominio/faturas.mjs';
import * as transacoes from '../src/dominio/transacoes.mjs';
import { paraCentavos } from '../src/core/money.mjs';

const HOJE = '2026-02-10';
const JANEIRO = { de: '2026-01-01', ate: '2026-01-31' };

/**
 * Cenário fixo de janeiro: 7.000 de receita e 1.480 de gasto — 1.220
 * essenciais (Aluguel + Mercado) e 260 discricionários (Restaurante).
 */
async function cenario() {
  const db = await bancoMigrado();
  const cc = await contaCorrente(db, 'Conta Corrente', { saldo_inicial_centavos: paraCentavos('1.000,00') });
  const c = await cartao(db, 'Cartão Sintético');
  const cat = async (nome) => (await categoriaPorNome(db, nome)).categoria_id;

  await lancar(db, cc.conta_id, '2026-01-05', 'Salário', '7.000,00', { categoria_id: await cat('Salário') });

  await lancar(db, cc.conta_id, '2026-01-10', 'Aluguel', '-800,00', { categoria_id: await cat('Aluguel'), contraparte: 'Imobiliária' });
  await lancar(db, cc.conta_id, '2026-01-12', 'Mercado Central', '-300,00', { categoria_id: await cat('Mercado') });
  await lancar(db, cc.conta_id, '2026-01-13', 'Mercado Central', '-120,00', { categoria_id: await cat('Mercado') });
  await lancar(db, cc.conta_id, '2026-01-17', 'Restaurante Bom', '-180,00', { categoria_id: await cat('Restaurante') });
  await lancar(db, cc.conta_id, '2026-01-24', 'Restaurante Bom', '-80,00', { categoria_id: await cat('Restaurante') });

  return { db, cc, cartao: c, cat };
}

// ===========================================================================
// Regras transversais
// ===========================================================================

test('relatórios: todos declaram o regime e o período que usaram', async () => {
  const { db } = await cenario();
  for (const nome of relatorios.RELATORIOS) {
    const r = await relatorios.gerar(db, nome, { ...JANEIRO, regime: 'caixa' });
    assert.equal(r.regime, 'caixa', `${nome} não declarou o regime`);
    assert.equal(r.periodo.inicio, JANEIRO.de, `${nome} não declarou o período`);
    assert.equal(r.periodo.fim, JANEIRO.ate);
  }
  await fecharBanco(db);
});

test('relatório desconhecido é recusado com o campo nomeado', async () => {
  const { db } = await cenario();
  await assert.rejects(() => relatorios.gerar(db, 'inventado', JANEIRO),
    (e) => e.status === 400 && e.campo === 'relatorio',
  );
  await fecharBanco(db);
});

test('REGRA 6.3 nos relatórios — pagar a fatura não vira a maior despesa do mês', async () => {
  const { db, cc, cartao: c, cat } = await cenario();
  await lancar(db, c.conta_id, '2026-01-08', 'Compra no cartão', '-900,00', { categoria_id: await cat('Hobbies'), metodo: 'credito' });
  await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });
  const f = (await faturas.listar(db, { contaId: c.conta_id, hoje: HOJE }))[0];

  const antes = await relatorios.porCategoria(db, JANEIRO);
  await faturas.registrarPagamento(db, f.fatura_id, { contaOrigemId: cc.conta_id, data: '2026-01-27', hoje: HOJE });
  const depois = await relatorios.porCategoria(db, JANEIRO);

  assert.equal(depois.total_gasto_centavos, antes.total_gasto_centavos, 'o total não pode mudar');
  assert.ok(
    !depois.itens.some((i) => /Pagamento de fatura/i.test(i.categoria)),
    'a categoria de pagamento de fatura não pode aparecer em relatório de gasto',
  );
  await fecharBanco(db);
});

// ===========================================================================
// 1. Por categoria
// ===========================================================================

test('por categoria: as filhas somam no pai, e as participações fecham 100%', async () => {
  const { db } = await cenario();
  const r = await relatorios.porCategoria(db, JANEIRO);

  assert.equal(r.total_gasto_centavos, paraCentavos('1.480,00'));

  const alimentacao = r.itens.find((i) => i.categoria === 'Alimentação');
  assert.equal(alimentacao.gasto_centavos, paraCentavos('680,00'), 'mercado 420 + restaurante 260');
  assert.equal(alimentacao.filhas.length, 2);
  assert.equal(alimentacao.filhas[0].categoria, 'Mercado', 'a maior filha vem primeiro');
  assert.equal(alimentacao.filhas[0].gasto_centavos, paraCentavos('420,00'));

  const soma = r.itens.reduce((s, i) => s + i.gasto_centavos, 0);
  assert.equal(soma, r.total_gasto_centavos, 'as partes somam o todo');
  const participacoes = r.itens.reduce((s, i) => s + i.participacao, 0);
  assert.ok(Math.abs(participacoes - 1) < 0.005, `participações somam ${participacoes}`);
  await fecharBanco(db);
});

test('por categoria: categoria de RECEITA não aparece no relatório de gasto', async () => {
  const { db } = await cenario();
  const r = await relatorios.porCategoria(db, JANEIRO);

  // A fixture tem 7.000 de salário. "Receitas — R$ 0,00" numa lista de gasto
  // é ruído que ainda por cima parece defeito.
  assert.ok(!r.itens.some((i) => i.categoria === 'Receitas'), 'entradas têm relatório próprio');
  assert.ok(r.itens.every((i) => i.gasto_centavos > 0));
  assert.ok(r.itens.every((i) => i.filhas.every((f) => f.gasto_centavos > 0)));
  await fecharBanco(db);
});

test('por categoria: "Sem categoria" é linha própria, não é escondida', async () => {
  const { db, cc } = await cenario();
  await lancar(db, cc.conta_id, '2026-01-20', 'Não sei o que foi', '-77,00');

  const r = await relatorios.porCategoria(db, JANEIRO);
  const sem = r.itens.find((i) => i.categoria === 'Sem categoria');
  assert.ok(sem, 'esconder faria as participações somarem menos que 100% sem explicação');
  assert.equal(sem.gasto_centavos, paraCentavos('77,00'));
  await fecharBanco(db);
});

test('por categoria: o regime muda o número, e os dois estão certos', async () => {
  const { db, cartao: c, cat } = await cenario();
  // Compra em 28/01, cartão fecha dia 20: cai na fatura de fevereiro.
  await lancar(db, c.conta_id, '2026-01-28', 'Compra tardia', '-500,00', { categoria_id: await cat('Hobbies'), metodo: 'credito' });
  await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });

  const competencia = await relatorios.porCategoria(db, { ...JANEIRO, regime: 'competencia' });
  const caixa = await relatorios.porCategoria(db, { ...JANEIRO, regime: 'caixa' });

  assert.equal(competencia.total_gasto_centavos, paraCentavos('1.980,00'), 'gastei em janeiro');
  assert.equal(caixa.total_gasto_centavos, paraCentavos('1.480,00'), 'o dinheiro só sai em fevereiro');
  await fecharBanco(db);
});

// ===========================================================================
// 2. Receita → categoria
// ===========================================================================

test('receita para categoria: taxa de poupança e a ressalva de que é proporção', async () => {
  const { db } = await cenario();
  const r = await relatorios.receitaParaCategoria(db, JANEIRO);

  assert.equal(r.total_receita_centavos, paraCentavos('7.000,00'));
  assert.equal(r.total_gasto_centavos, paraCentavos('1.480,00'));
  assert.equal(r.nao_gasto_centavos, paraCentavos('5.520,00'));
  assert.equal(r.taxa_de_poupanca, 0.789);

  const aluguel = r.gastos.find((g) => g.categoria === 'Aluguel');
  assert.equal(aluguel.fracao_da_receita, 0.114, '800 de 7.000');

  assert.match(r.observacao, /não rastreamento/i, 'o dinheiro é fungível e a tela precisa dizer isso');
  await fecharBanco(db);
});

test('receita para categoria: sem receita no período, a taxa é null e não Infinity', async () => {
  const db = await bancoMigrado();
  const cc = await contaCorrente(db, 'CC');
  await lancar(db, cc.conta_id, '2026-01-10', 'Gasto', '-50,00');
  const r = await relatorios.receitaParaCategoria(db, JANEIRO);
  assert.equal(r.taxa_de_poupanca, null);
  assert.equal(r.gastos[0].fracao_da_receita, null);
  await fecharBanco(db);
});

// ===========================================================================
// 3. Série temporal
// ===========================================================================

test('série temporal: agrupa por mês e traz média móvel de 3 pontos', async () => {
  const { db, cc } = await cenario();
  await lancar(db, cc.conta_id, '2026-02-10', 'Fevereiro', '-200,00');
  await lancar(db, cc.conta_id, '2026-03-10', 'Março', '-500,00');

  const r = await relatorios.serieTemporal(db, { de: '2026-01-01', ate: '2026-03-31' });
  assert.equal(r.granularidade, 'mes');
  assert.equal(r.pontos.length, 3);
  assert.deepEqual(r.pontos.map((p) => p.periodo), ['2026-01', '2026-02', '2026-03']);

  assert.equal(r.pontos[0].entradas, paraCentavos('7.000,00'));
  assert.equal(r.pontos[0].saidas, paraCentavos('-1.480,00'));
  assert.equal(r.pontos[0].resultado, paraCentavos('5.520,00'));

  // Média móvel do 3º ponto: (−1480 − 200 − 500) / 3.
  assert.equal(r.pontos[2].media_movel_saidas, Math.round((-148000 - 20000 - 50000) / 3));
  await fecharBanco(db);
});

test('série temporal: granularidade diária agrupa por data', async () => {
  const { db } = await cenario();
  const r = await relatorios.serieTemporal(db, { ...JANEIRO, granularidade: 'dia' });
  assert.equal(r.granularidade, 'dia');
  assert.ok(r.pontos.every((p) => /^\d{4}-\d{2}-\d{2}$/.test(p.periodo)));
  await fecharBanco(db);
});

// ===========================================================================
// 4. Essencial vs. discricionário
// ===========================================================================

test('essencial vs discricionário: sem categoria não é nem um nem outro', async () => {
  const { db, cc } = await cenario();
  await lancar(db, cc.conta_id, '2026-01-20', 'Não classificado', '-100,00');

  const r = await relatorios.essencialDiscricionario(db, JANEIRO);

  assert.equal(r.nao_classificado_centavos, paraCentavos('100,00'));
  assert.equal(
    r.essencial_centavos + r.discricionario_centavos + r.nao_classificado_centavos,
    r.total_gasto_centavos,
    'as três fatias somam o total',
  );
  assert.ok(
    Math.abs(r.fracao_essencial + r.fracao_discricionaria + r.fracao_nao_classificada - 1) < 0.005,
    'e as frações somam 1',
  );
  await fecharBanco(db);
});

test('essencial vs discricionário: cobertura do essencial pela receita', async () => {
  const { db } = await cenario();
  const r = await relatorios.essencialDiscricionario(db, JANEIRO);
  assert.equal(r.receita_centavos, paraCentavos('7.000,00'));
  assert.ok(r.essencial_centavos > 0, 'aluguel e supermercado são essenciais na fixture');
  assert.equal(r.cobertura_do_essencial, Math.round((700000 / r.essencial_centavos) * 100) / 100);
  assert.ok(r.cobertura_do_essencial > 1, 'a receita cobre o indispensável');
  await fecharBanco(db);
});

// ===========================================================================
// 5. Comparativo
// ===========================================================================

test('comparativo: mês cheio compara com o mês cheio anterior', () => {
  assert.deepEqual(relatorios.periodoAnterior('2026-02-01', '2026-02-28'), { de: '2026-01-01', ate: '2026-01-31' });
  assert.deepEqual(relatorios.periodoAnterior('2026-03-01', '2026-03-31'), { de: '2026-02-01', ate: '2026-02-28' });
});

test('comparativo compartilha a decifragem e mantém períodos independentes, sobreposição e filtros', async t => {
  const { db, cc, cartao: c, cat } = await cenario();t.after(() => fecharBanco(db));
  await lancar(db, cc.conta_id, '2026-02-04', 'Mercado fevereiro', '-90,00', { categoria_id: await cat('Mercado') });
  await lancar(db, c.conta_id, '2026-02-05', 'Outra conta', '-22,00', { categoria_id: await cat('Restaurante') });
  const cenarios = [
    { de: '2026-02-01', ate: '2026-02-28', deAnterior: '2026-01-01', ateAnterior: '2026-01-31' },
    { de: '2026-01-10', ate: '2026-02-10', deAnterior: '2026-01-01', ateAnterior: '2026-01-20' },
    { de: '2026-01-01', ate: '2026-01-31', deAnterior: '2026-01-01', ateAnterior: '2026-01-31' },
    { de: '2025-01-01', ate: '2025-01-31', deAnterior: '2025-02-01', ateAnterior: '2025-02-28' },
    { de: '2026-02-01', ate: '2026-02-28', deAnterior: '2026-01-01', ateAnterior: '2026-01-31', regime: 'caixa', contaId: cc.conta_id },
    { de: '2026-01-20', ate: '2026-01-10', deAnterior: '2026-01-01', ateAnterior: '2026-01-31' },
  ];
  for (const op of cenarios) {
    const a = await relatorios.porCategoria(db, op);
    const b = await relatorios.porCategoria(db, { ...op, de: op.deAnterior, ate: op.ateAnterior });
    const consultas = [];const original = db.todos;
    db.todos = async function(sql, params) { const linhas = await original.call(this, sql, params);if (/from v_transacoes/i.test(sql)) consultas.push({ sql, linhas: linhas.length });return linhas; };
    let r;try { r = await relatorios.comparativo(db, op); } finally { db.todos = original; }
    assert.equal(r.total_atual_centavos, a.total_gasto_centavos);assert.equal(r.total_anterior_centavos, b.total_gasto_centavos);
    const nomes = new Set([...a.itens.map(i => i.categoria), ...b.itens.map(i => i.categoria)]);
    assert.deepEqual(new Set(r.itens.map(i => i.categoria)), nomes);
    for (const i of r.itens) { assert.equal(i.atual_centavos, a.itens.find(x => x.categoria === i.categoria)?.gasto_centavos ?? 0);assert.equal(i.anterior_centavos, b.itens.find(x => x.categoria === i.categoria)?.gasto_centavos ?? 0); }
    assert.equal(consultas.length, 1, 'os períodos precisam compartilhar uma base cifrada, mantendo agregados independentes');
    assert.match(consultas[0].sql, /materialized/i);
    assert.equal(consultas[0].sql.match(/from v_transacoes/gi).length, 1, 'a consulta não pode esconder uma segunda varredura da view');
    assert.ok(consultas[0].linhas <= 124, 'a consulta deve devolver grupos, nunca o extrato bruto');
  }
});

test('comparativo: variação, categoria nova e categoria que sumiu', async () => {
  const { db, cc, cat } = await cenario();
  // Fevereiro: aluguel sobe, restaurante some, aparece uma categoria nova.
  await lancar(db, cc.conta_id, '2026-02-10', 'Aluguel', '-1.000,00', { categoria_id: await cat('Aluguel') });
  await lancar(db, cc.conta_id, '2026-02-12', 'Farmácia', '-60,00', { categoria_id: await cat('Farmácia') });

  const r = await relatorios.gerar(db, 'comparativo', { de: '2026-02-01', ate: '2026-02-28' });

  assert.deepEqual(r.periodo_anterior, { inicio: '2026-01-01', fim: '2026-01-31' });

  const moradia = r.itens.find((i) => i.categoria === 'Moradia');
  assert.equal(moradia.variacao_centavos, paraCentavos('200,00'));
  assert.equal(moradia.variacao_pct, 25);

  const alimentacao = r.itens.find((i) => i.categoria === 'Alimentação');
  assert.equal(alimentacao.sumiu, true, '680 em janeiro, zero em fevereiro');

  const saude = r.itens.find((i) => i.categoria === 'Saúde');
  assert.equal(saude.novo, true);
  assert.equal(saude.variacao_pct, null, 'crescer a partir de zero não tem percentual');
  await fecharBanco(db);
});

// ===========================================================================
// 6. Contrapartes
// ===========================================================================

test('contrapartes: agrupa o mesmo lugar e ordena pelo maior total', async () => {
  const { db } = await cenario();
  const r = await relatorios.contrapartes(db, JANEIRO);

  assert.equal(r.itens[0].quem, 'Imobiliária', 'contraparte tem precedência sobre a descrição');
  assert.equal(r.itens[0].total_centavos, paraCentavos('800,00'));

  const mercado = r.itens.find((i) => i.quem === 'Mercado Central');
  assert.equal(mercado.quantidade, 2, 'duas compras no mesmo lugar são uma linha');
  assert.equal(mercado.total_centavos, paraCentavos('420,00'));
  assert.equal(mercado.media_centavos, paraCentavos('210,00'));
  assert.equal(mercado.primeira, '2026-01-12');
  assert.equal(mercado.ultima, '2026-01-13');

  const soma = r.itens.reduce((s, i) => s + i.total_centavos, 0);
  assert.equal(soma, r.total_gasto_centavos);
  await fecharBanco(db);
});

// ===========================================================================
// 7. Dia da semana
// ===========================================================================

test('dia da semana: a semana começa no domingo e a média é por ocorrência', async () => {
  const { db, cc } = await cenario();
  const r = await relatorios.diaDaSemanaRelatorio(db, JANEIRO);

  assert.equal(r.itens.length, 7);
  assert.equal(r.itens[0].dia, 'domingo', 'a semana começa domingo (secao 8)');
  assert.equal(r.itens[6].dia, 'sábado');

  // 10, 17 e 24 de janeiro de 2026 são sábados: aluguel 800 + dois
  // restaurantes 260. Três lançamentos em três sábados distintos.
  const sabado = r.itens[6];
  assert.equal(sabado.total_centavos, paraCentavos('1.060,00'));
  assert.equal(sabado.quantidade, 3);
  assert.equal(sabado.dias_com_movimento, 3);
  assert.equal(sabado.media_por_ocorrencia_centavos, Math.round(106000 / 3));

  // 12 e 13 de janeiro são segunda e terça: um lançamento cada, e é isso que
  // separa "gastei muito na segunda" de "a segunda aparece mais vezes".
  assert.equal(r.itens[1].dia, 'segunda');
  assert.equal(r.itens[1].dias_com_movimento, 1);
  assert.equal(r.itens[1].media_por_ocorrencia_centavos, r.itens[1].total_centavos);

  const soma = r.itens.reduce((s, i) => s + i.total_centavos, 0);
  assert.equal(soma, r.total_gasto_centavos);
  await fecharBanco(db);
});

test('dia da semana: o dia sai de datas.mjs, não de strftime — sem armadilha de fuso', async () => {
  const db = await bancoMigrado();
  const cc = await contaCorrente(db, 'CC');
  // 2026-01-01 é uma quinta-feira. `strftime('%w')` leria como UTC e, em
  // America/Sao_Paulo, poderia devolver o dia anterior.
  await lancar(db, cc.conta_id, '2026-01-01', 'Ano novo', '-10,00');
  const r = await relatorios.diaDaSemanaRelatorio(db, JANEIRO);
  assert.equal(r.itens.find((i) => i.total_centavos > 0).dia, 'quinta');
  await fecharBanco(db);
});

// ===========================================================================
// API
// ===========================================================================

test('API: os sete relatórios respondem e declaram o regime', async () => {
  const s = await servidorDeTeste();
  try {
    const lista = await s.pedir('/api/relatorios');
    assert.equal(lista.status, 200);
    assert.equal(lista.corpo.relatorios.length, 7);

    const conta = await s.pedir('/api/contas', {
      metodo: 'POST',
      corpo: { nome: 'CC', tipo: 'conta_corrente', saldo_inicial_centavos: 100000, data_saldo_inicial: '2026-01-01' },
    });
    await s.pedir('/api/transacoes', {
      metodo: 'POST',
      corpo: { conta_id: conta.corpo.conta_id, data: '2026-01-10', descricao: 'Mercado', valor_centavos: -5000 },
    });

    for (const nome of lista.corpo.relatorios) {
      const r = await s.pedir(`/api/relatorios/${nome}?de=2026-01-01&ate=2026-01-31&regime=caixa`);
      assert.equal(r.status, 200, `${nome} respondeu ${r.status}`);
      assert.equal(r.corpo.regime, 'caixa', `${nome} não declarou o regime`);
    }

    const ruim = await s.pedir('/api/relatorios/inventado?de=2026-01-01&ate=2026-01-31');
    assert.equal(ruim.status, 400);
    assert.equal(ruim.corpo.campo, 'relatorio');
  } finally {
    await s.fechar();
  }
});

// ===========================================================================
// Detalhamento de linha — a tela abre a categoria e lista os lançamentos
//
// A tela mostra um TOTAL agregado e, ao lado, a lista que supostamente o
// explica. São duas consultas com dois filtros escritos à mão: se o filtro do
// detalhe não casar com o agrupamento do relatório, a tela exibe uma lista
// plausível que soma outro número. Estes testes travam o casamento dos dois.
// ===========================================================================

test('detalhe de "por categoria": o filtro do pai soma exatamente o total do pai', async () => {
  const { db } = await cenario();
  const r = await relatorios.porCategoria(db, JANEIRO);
  const alimentacao = r.itens.find((i) => i.categoria === 'Alimentação');

  // A tela do pai NÃO usa `categoria_exata`, porque a linha do pai já soma as
  // filhas. É este casamento que se está medindo.
  const detalhe = await transacoes.listar(db, {
    ...JANEIRO, categoria_id: alimentacao.categoria_id, sentido: 'saida', apenas_resultado: '1', limite: 2000,
  });
  const soma = detalhe.linhas.reduce((s, t) => s + Math.abs(t.valor_centavos), 0);

  assert.equal(soma, alimentacao.gasto_centavos, 'o detalhe do pai tem de explicar o total do pai');
  assert.equal(detalhe.linhas.length, 4, 'mercado 2 + restaurante 2');
});

test('detalhe de "por categoria": a linha-filha usa categoria_exata e não puxa as irmãs', async () => {
  const { db } = await cenario();
  const r = await relatorios.porCategoria(db, JANEIRO);
  const mercado = r.itens.find((i) => i.categoria === 'Alimentação').filhas.find((f) => f.categoria === 'Mercado');

  const exato = await transacoes.listar(db, {
    ...JANEIRO, categoria_id: mercado.categoria_id, categoria_exata: '1', sentido: 'saida', apenas_resultado: '1',
  });
  assert.equal(exato.linhas.reduce((s, t) => s + Math.abs(t.valor_centavos), 0), mercado.gasto_centavos);
  assert.equal(exato.linhas.length, 2);
});

test('receita para categoria devolve categoria_id — nome não é chave', async () => {
  const { db } = await cenario();
  const r = await relatorios.receitaParaCategoria(db, JANEIRO);

  // Sem `categoria_id` na resposta, a tela só teria o NOME para achar os
  // lançamentos da linha. Duas categorias podem ter o mesmo nome sob pais
  // diferentes, e "Sem categoria" não tem nome nenhum no banco.
  assert.ok(r.receitas.every((x) => 'categoria_id' in x), 'toda origem precisa de chave');
  assert.ok(r.gastos.every((x) => 'categoria_id' in x), 'todo destino precisa de chave');
});

test('detalhe de "receita para categoria": exata, porque a linha NÃO soma as filhas', async () => {
  const { db } = await cenario();
  const r = await relatorios.receitaParaCategoria(db, JANEIRO);
  const mercado = r.gastos.find((g) => g.categoria === 'Mercado');

  const exato = await transacoes.listar(db, {
    ...JANEIRO, categoria_id: mercado.categoria_id, categoria_exata: '1', sentido: 'saida', apenas_resultado: '1',
  });
  assert.equal(exato.linhas.reduce((s, t) => s + Math.abs(t.valor_centavos), 0), mercado.total_centavos);
  assert.equal(exato.linhas.length, mercado.quantidade, 'aqui o count(*) já vem filtrado pelo sinal');

  // E a prova de que `categoria_exata` não é enfeite: sem ele, a mesma linha
  // traria as irmãs junto e o detalhe somaria mais do que a linha declara.
  const largo = await transacoes.listar(db, {
    ...JANEIRO, categoria_id: mercado.categoria_id, sentido: 'saida', apenas_resultado: '1',
  });
  assert.equal(largo.linhas.length, exato.linhas.length, 'Mercado é folha: sem filhas, os dois coincidem');

  const alimentacao = (await categoriaPorNome(db, 'Alimentação')).categoria_id;
  const paiExato = await transacoes.listar(db, { ...JANEIRO, categoria_id: alimentacao, categoria_exata: '1', sentido: 'saida' });
  const paiLargo = await transacoes.listar(db, { ...JANEIRO, categoria_id: alimentacao, sentido: 'saida' });
  assert.equal(paiExato.linhas.length, 0, 'nada é lançado no pai diretamente nesta fixture');
  assert.equal(paiLargo.linhas.length, 4, 'sem categoria_exata, o pai puxa as 4 das filhas');
});


test('relatórios compartilham uma leitura cifrada entre resumo e detalhes', async t => {
  for (const nome of ['receita_para_categoria', 'essencial_discricionario', 'contrapartes']) await t.test(nome, async st => {
    const { db } = await cenario(); st.after(() => fecharBanco(db));
    const consultas = [];
    const originais = { todos: db.todos, um: db.um };
    for (const metodo of ['todos', 'um']) db[metodo] = async function (sql, params) {
      const r = await originais[metodo].call(this, sql, params);
      if (/from v_transacoes/i.test(sql)) consultas.push(sql);
      return r;
    };
    let r;
    try { r = await relatorios.gerar(db, nome, JANEIRO); }
    finally { Object.assign(db, originais); }
    assert.equal(r.total_gasto_centavos, 148000);
    if (nome === 'essencial_discricionario') assert.equal(r.receita_centavos, 700000);
    if (nome === 'receita_para_categoria') assert.equal(r.total_receita_centavos, 700000);
    assert.equal(consultas.length, 1, 'o mesmo recorte não pode ser decifrado de novo para o detalhe');
  });
});
