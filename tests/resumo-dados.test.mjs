import test from 'node:test';
import assert from 'node:assert/strict';
import { periodoDe } from '../src/web/periodo.js';
import { completarSerie, seloDoPeriodo, mostrarSaldo, indicesDosRotulos } from '../src/web/resumo-dados.js';
import { indicesDosRotulos as daPeca } from '../src/web/pecas.js';

const ponto = (periodo, saidas, entradas = 0) => ({ periodo, entradas, saidas, resultado: entradas + saidas, quantidade: 1 });

test('completarSerie: mês preenche todos os dias, com fevereiro bissexto', () => {
  assert.equal(completarSerie(periodoDe('mes', '2028-02-10'), [], '2028-02-10').length, 29);
  assert.equal(completarSerie(periodoDe('mes', '2026-11-17'), [], '2026-11-17').length, 30);
  const dez = completarSerie(periodoDe('mes', '2026-12-05'), [ponto('2026-12-31', -700)], '2026-12-05');
  assert.equal(dez.length, 31);
  assert.deepEqual(dez.at(-1), { rotulo: '31', centavos: 700, hoje: false });
  assert.deepEqual(dez[4], { rotulo: '5', centavos: 0, hoje: true });
});

test('completarSerie: saída negativa vira barra positiva e entrada não conta', () => {
  const s = completarSerie(periodoDe('semana', '2026-11-17'), [ponto('2026-11-17', -2500, 9000)], '2026-11-17');
  assert.deepEqual(s.map((p) => p.rotulo), ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']);
  assert.deepEqual(s.map((p) => p.centavos), [0, 2500, 0, 0, 0, 0, 0]);
  assert.deepEqual(s.map((p) => p.hoje), [false, true, false, false, false, false, false]);
});

test('completarSerie: ano tem doze meses e dia não desenha gráfico', () => {
  const a = completarSerie(periodoDe('ano', '2026-11-17'), [ponto('2026-03', -100), ponto('2026-11', -300)], '2026-11-17');
  assert.equal(a.length, 12);
  assert.deepEqual(a.map((p) => p.centavos), [0, 0, 100, 0, 0, 0, 0, 0, 0, 0, 300, 0]);
  assert.equal(a[0].rotulo, 'jan');
  assert.equal(a[10].hoje, true);
  assert.deepEqual(completarSerie(periodoDe('dia', '2026-11-17'), [ponto('2026-11-17', -1)], '2026-11-17'), []);
});

test('completarSerie: gasto zero produz zeros', () => {
  const s = completarSerie(periodoDe('mes', '2026-11-17'), [ponto('2026-11-02', 0, 500)], '2026-11-17');
  assert.ok(s.every((p) => p.centavos === 0));
});

const orcamento = (restante, itens = 1) => ({
  situacao: { total_orcado_centavos: 100000, total_gasto_centavos: 1, total_restante_centavos: restante, itens: Array.from({ length: itens }, () => ({})) },
});

test('seloDoPeriodo: mês com orçamento usa o restante do servidor sem recalcular', () => {
  const mes = periodoDe('mes', '2026-11-17');
  assert.deepEqual(seloDoPeriodo({ periodo: mes, atual: 999999, anterior: 0, orcamento: orcamento(65270) }), { texto: 'Sobram R$ 652,70 do planejado', tom: 'bom' });
  assert.deepEqual(seloDoPeriodo({ periodo: mes, atual: 0, anterior: 0, orcamento: orcamento(-1050) }), { texto: 'Passou R$ 10,50 do planejado', tom: 'alerta' });
  assert.deepEqual(seloDoPeriodo({ periodo: mes, atual: 0, anterior: 0, orcamento: orcamento(0) }), { texto: 'Sobram R$ 0,00 do planejado', tom: 'bom' });
});

test('seloDoPeriodo: mês sem orçamento cadastrado compara com o mês anterior', () => {
  const mes = periodoDe('mes', '2026-11-17');
  assert.deepEqual(seloDoPeriodo({ periodo: mes, atual: 1000, anterior: 3000, orcamento: orcamento(5000, 0) }), { texto: 'R$ 20,00 a menos que no mês anterior', tom: 'bom' });
  assert.deepEqual(seloDoPeriodo({ periodo: mes, atual: 1000, anterior: 3000, orcamento: null }), { texto: 'R$ 20,00 a menos que no mês anterior', tom: 'bom' });
});

test('seloDoPeriodo: dia, semana e ano ignoram o orçamento mensal', () => {
  const o = orcamento(-99999);
  assert.deepEqual(seloDoPeriodo({ periodo: periodoDe('dia', '2026-11-17'), atual: 500, anterior: 200, orcamento: o }), { texto: 'R$ 3,00 a mais que no dia anterior', tom: 'neutro' });
  assert.deepEqual(seloDoPeriodo({ periodo: periodoDe('semana', '2026-11-17'), atual: 200, anterior: 500, orcamento: o }), { texto: 'R$ 3,00 a menos que na semana anterior', tom: 'bom' });
  assert.deepEqual(seloDoPeriodo({ periodo: periodoDe('ano', '2026-11-17'), atual: 700, anterior: 700, orcamento: o }), { texto: 'Mesmo gasto que no ano anterior', tom: 'neutro' });
});

test('mostrarSaldo: só quando o período contém hoje', () => {
  assert.equal(mostrarSaldo(periodoDe('mes', '2026-11-01'), '2026-11-17'), true);
  assert.equal(mostrarSaldo(periodoDe('mes', '2026-10-01'), '2026-11-17'), false);
  assert.equal(mostrarSaldo(periodoDe('dia', '2026-11-16'), '2026-11-17'), false);
  assert.equal(mostrarSaldo(periodoDe('ano', '2026-01-01'), '2026-11-17'), true);
});

test('indicesDosRotulos: no máximo sete, com o primeiro e o último', () => {
  assert.equal(indicesDosRotulos, daPeca);
  for (const n of [28, 29, 30, 31, 12]) {
    const i = indicesDosRotulos(n);
    assert.ok(i.length <= 7, `${n}: ${i}`);
    assert.equal(i[0], 0);
    assert.equal(i.at(-1), n - 1);
    assert.deepEqual(i, [...new Set(i)].sort((a, b) => a - b));
  }
  assert.deepEqual(indicesDosRotulos(31), [0, 5, 10, 15, 20, 25, 30]);
  assert.deepEqual(indicesDosRotulos(7), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(indicesDosRotulos(1), [0]);
  assert.deepEqual(indicesDosRotulos(0), []);
});

// ---------------------------------------------------------------- leitor
import { criarLeitorResumo } from '../src/web/resumo-dados.js';

/** API falsa: responde por caminho sem query e registra cada pedido. */
function apiFalsa(respostas = {}) {
  const pedidos = [];
  const padrao = {
    '/api/relatorios/receita_para_categoria': { total_gasto_centavos: 4000, total_receita_centavos: 9000 },
    '/api/relatorios/serie_temporal': { pontos: [] },
    '/api/relatorios/por_categoria': { total_gasto_centavos: 4000, itens: [{ categoria_id: 1, categoria: 'Mercado', gasto_centavos: 4000 }] },
    '/api/transacoes': { linhas: [{ transacao_id: 9, valor_centavos: -999999 }], totais: { saidas: -123 } },
    '/api/contas': { consolidado: { BRL: { total_centavos: 77000 } } },
    '/api/orcamentos': { situacao: { total_restante_centavos: 1500, itens: [{}] } },
    '/api/assistente': { ativo: false },
  };
  const api = async (url) => {
    pedidos.push(url);
    const r = respostas[url] ?? respostas[url.split('?')[0]] ?? padrao[url.split('?')[0]];
    if (typeof r === 'function') return r(url);
    if (r instanceof Error) throw r;
    return structuredClone(r);
  };
  return { api, pedidos };
}

test('leitor: orçamento mensal expõe a mesma situação recebida do servidor, sem recalcular', async () => {
  const situacao = { total_orcado_centavos: 100000, total_gasto_centavos: 112500, total_restante_centavos: -12500, itens: [{ categoria_id: 7, restante_centavos: -12500 }] };
  const { api } = apiFalsa({ '/api/orcamentos': () => ({ situacao }) });
  const d = await criarLeitorResumo({ api, hojeISO: '2026-11-17' }).carregar(periodoDe('mes', '2026-11-17'));
  assert.equal(d.orcamento, situacao, 'o total mensal já calculado não pode ser substituído pelo gasto dos recentes ou do resumo');
  assert.equal(d.orcamento.total_gasto_centavos, 112500);assert.equal(d.orcamento.total_restante_centavos, -12500);
});

test('leitor: orçamento vazio fica null e períodos não mensais não usam situação mensal', async () => {
  const { api } = apiFalsa({ '/api/orcamentos': { situacao: { total_restante_centavos: 999, itens: [] } } });
  assert.equal((await criarLeitorResumo({ api, hojeISO: '2026-11-17' }).carregar(periodoDe('mes', '2026-11-17'))).orcamento, null);
  for (const tipo of ['dia', 'semana', 'ano']) {
    const f = apiFalsa();const d = await criarLeitorResumo({ api: f.api, hojeISO: '2026-11-17' }).carregar(periodoDe(tipo, '2026-11-17'));
    assert.equal(d.orcamento, null);assert.ok(!f.pedidos.some(url => url.startsWith('/api/orcamentos')));
  }
});

test('leitor: mês atual pede cada número ao seu endpoint, em competência', async () => {
  const { api, pedidos } = apiFalsa();
  const d = await criarLeitorResumo({ api, hojeISO: '2026-11-17' }).carregar(periodoDe('mes', '2026-11-17'));
  assert.deepEqual([...pedidos].sort(), [
    '/api/assistente',
    '/api/contas',
    '/api/orcamentos?mes=2026-11&regime=competencia',
    '/api/relatorios/por_categoria?de=2026-10-01&ate=2026-10-31&regime=competencia',
    '/api/relatorios/por_categoria?de=2026-11-01&ate=2026-11-30&regime=competencia',
    '/api/relatorios/receita_para_categoria?de=2026-11-01&ate=2026-11-30&regime=competencia',
    '/api/relatorios/serie_temporal?de=2026-11-01&ate=2026-11-30&regime=competencia&granularidade=dia',
    '/api/transacoes?de=2026-11-01&ate=2026-11-30&regime=competencia&limite=3&ordem=desc',
  ]);
  assert.equal(d.gastou, 4000);
  assert.equal(d.entrou, 9000);
  assert.equal(d.saldoHoje, 77000);
  assert.equal(d.serie.length, 30);
  assert.deepEqual(d.categorias.map((c) => c.categoria), ['Mercado']);
  assert.deepEqual(d.recentes.map((t) => t.transacao_id), [9]);
  assert.deepEqual(d.selo, { texto: 'Sobram R$ 15,00 do planejado', tom: 'bom' });
  assert.deepEqual(d.assistente, { ativo: false });
  assert.equal(d.periodo.de, '2026-11-01');
});

test('leitor: semana compara com a semana anterior de periodo.js, sem comparativo', async () => {
  const { api, pedidos } = apiFalsa({
    '/api/relatorios/por_categoria?de=2026-11-09&ate=2026-11-15&regime=competencia': { total_gasto_centavos: 1000, itens: [] },
    '/api/relatorios/por_categoria?de=2026-11-16&ate=2026-11-22&regime=competencia': { total_gasto_centavos: 1500, itens: [] },
  });
  const d = await criarLeitorResumo({ api, hojeISO: '2026-11-17' }).carregar(periodoDe('semana', '2026-11-17'));
  assert.ok(!pedidos.some((u) => u.includes('comparativo')));
  assert.ok(!pedidos.some((u) => u.startsWith('/api/orcamentos')));
  assert.deepEqual(d.selo, { texto: 'R$ 5,00 a mais que na semana anterior', tom: 'neutro' });
});

test('leitor: ano pede série mensal; dia dispensa série; passado dispensa saldo', async () => {
  const ano = apiFalsa();
  await criarLeitorResumo({ api: ano.api, hojeISO: '2026-11-17' }).carregar(periodoDe('ano', '2026-11-17'));
  assert.ok(ano.pedidos.includes('/api/relatorios/serie_temporal?de=2026-01-01&ate=2026-12-31&regime=competencia&granularidade=mes'));
  const dia = apiFalsa();
  const d = await criarLeitorResumo({ api: dia.api, hojeISO: '2026-11-17' }).carregar(periodoDe('dia', '2026-11-17'));
  assert.ok(!dia.pedidos.some((u) => u.includes('serie_temporal')));
  assert.deepEqual(d.serie, []);
  const passado = apiFalsa();
  const p = await criarLeitorResumo({ api: passado.api, hojeISO: '2026-11-17' }).carregar(periodoDe('mes', '2026-10-17'));
  assert.ok(!passado.pedidos.includes('/api/contas'));
  assert.equal(p.saldoHoje, null);
  assert.ok(passado.pedidos.includes('/api/orcamentos?mes=2026-10&regime=competencia'));
});

test('leitor: trocar e voltar não repete leitura; limpar volta a ler', async () => {
  const { api, pedidos } = apiFalsa();
  const leitor = criarLeitorResumo({ api, hojeISO: '2026-11-17' });
  const nov = periodoDe('mes', '2026-11-17');
  const a = await leitor.carregar(nov);
  await leitor.carregar(periodoDe('semana', '2026-11-17'));
  const n = pedidos.length;
  const b = await leitor.carregar(periodoDe('mes', '2026-11-03'));
  assert.equal(pedidos.length, n);
  assert.equal(a, b);
  leitor.limpar();
  await leitor.carregar(nov);
  assert.ok(pedidos.length > n);
});

test('leitor: erro deixa retentar o mesmo período', async () => {
  let falhar = true;
  const { api } = apiFalsa({ '/api/relatorios/receita_para_categoria': () => { if (falhar) throw new Error('rede'); return { total_gasto_centavos: 1, total_receita_centavos: 2 }; } });
  const leitor = criarLeitorResumo({ api, hojeISO: '2026-11-17' });
  await assert.rejects(leitor.carregar(periodoDe('mes', '2026-11-17')), /rede/);
  falhar = false;
  const d = await leitor.carregar(periodoDe('mes', '2026-11-17'));
  assert.equal(d.entrou, 2);
});

test('leitor: falha do assistente não derruba os números', async () => {
  const { api } = apiFalsa({ '/api/assistente': new Error('fora') });
  const d = await criarLeitorResumo({ api, hojeISO: '2026-11-17' }).carregar(periodoDe('mes', '2026-11-17'));
  assert.equal(d.assistente, null);
  assert.equal(d.gastou, 4000);
});

test('leitor: pedidos concorrentes do mesmo período compartilham a leitura', async () => {
  let soltar;
  const portao = new Promise((r) => { soltar = r; });
  const { api, pedidos } = apiFalsa({ '/api/contas': async () => { await portao; return { consolidado: { BRL: { total_centavos: 5 } } }; } });
  const leitor = criarLeitorResumo({ api, hojeISO: '2026-11-17' });
  const p1 = leitor.carregar(periodoDe('mes', '2026-11-17'));
  const p2 = leitor.carregar(periodoDe('mes', '2026-11-17'));
  soltar();
  assert.equal(await p1, await p2);
  assert.equal(pedidos.filter((u) => u === '/api/contas').length, 1);
});

// ---------------------------------------------------------------- atalhos
import { filtroDeAtalho, contextoDeAnalise, analisePermitida, lerTipoGuardado } from '../src/web/resumo-dados.js';

test('filtroDeAtalho: categoria com intervalo completo vira filtro de saída limpo', () => {
  assert.deepEqual(filtroDeAtalho(['categoria', '7', 'de', '2026-11-01', 'ate', '2026-11-30']), {
    conta_id: '', categoria_id: '7', de: '2026-11-01', ate: '2026-11-30', busca: '', sentido: 'saida',
    conciliado: '', sem_categoria: false, origem: '',
  });
  assert.deepEqual(filtroDeAtalho(['periodo', '2026-11-16', '2026-11-22']), {
    conta_id: '', categoria_id: '', de: '2026-11-16', ate: '2026-11-22', busca: '', sentido: '',
    conciliado: '', sem_categoria: false, origem: '',
  });
});

test('filtroDeAtalho: formatos antigos ou inválidos não são atalho', () => {
  assert.equal(filtroDeAtalho(['categoria', '7']), null);
  assert.equal(filtroDeAtalho(['categoria', 'x', 'de', '2026-11-01', 'ate', '2026-11-30']), null);
  assert.equal(filtroDeAtalho(['periodo', '2026-13-01', '2026-11-30']), null);
  assert.equal(filtroDeAtalho(['periodo', '2026-11-30', '2026-11-01']), null);
  assert.equal(filtroDeAtalho(['mes', '2026-11']), null);
  assert.equal(filtroDeAtalho([]), null);
});

test('contextoDeAnalise: lê o período do Resumo e protege o comparativo', () => {
  const nomes = ['por_categoria', 'comparativo', 'fluxo'];
  assert.deepEqual(contextoDeAnalise(['por_categoria', 'periodo', 'mes', '2026-11-01', '2026-11-30'], nomes),
    { relatorio: 'por_categoria', tipo: 'mes', de: '2026-11-01', ate: '2026-11-30' });
  assert.deepEqual(contextoDeAnalise(['comparativo', 'periodo', 'semana', '2026-11-16', '2026-11-22'], nomes),
    { relatorio: 'por_categoria', tipo: 'semana', de: '2026-11-16', ate: '2026-11-22' });
  assert.equal(contextoDeAnalise(['comparativo', 'periodo', 'ano', '2026-01-01', '2026-12-31'], nomes).relatorio, 'comparativo');
  assert.equal(contextoDeAnalise(['por_categoria'], nomes), null);
  assert.equal(contextoDeAnalise(['por_categoria', 'periodo', 'quinzena', '2026-11-01', '2026-11-15'], nomes), null);
  assert.equal(contextoDeAnalise(['inexistente', 'periodo', 'mes', '2026-11-01', '2026-11-30'], nomes), null);
  assert.deepEqual(['dia', 'semana', 'mes', 'ano'].map((t) => analisePermitida('comparativo', t)), [false, false, true, true]);
  assert.equal(analisePermitida('por_categoria', 'dia'), true);
});

test('lerTipoGuardado: só o tipo, e desconhecido volta a Mês', () => {
  assert.equal(lerTipoGuardado('semana'), 'semana');
  assert.equal(lerTipoGuardado(null), 'mes');
  assert.equal(lerTipoGuardado('quinzena'), 'mes');
  assert.equal(lerTipoGuardado('{"tipo":"ano"}'), 'mes');
});
