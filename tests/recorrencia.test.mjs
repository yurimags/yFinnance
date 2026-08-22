/**
 * Fase 4 — assinaturas, orçamentos e projeção de fluxo de caixa.
 *
 * A afirmação central desta suíte:
 *
 *   ASSINATURA PROJETA E NÃO LANÇA. Criar uma assinatura não pode mudar
 *   nenhum total, porque nenhum gasto aconteceu ainda.
 *
 * E a que mais custa se estiver errada: a projeção de fluxo NÃO conta a compra
 * no cartão duas vezes — uma como compra e outra como pagamento de fatura.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoMigrado, fecharBanco, contaCorrente, cartao, categoriaPorNome, lancar, servidorDeTeste } from './ajuda.mjs';
import * as assinaturas from '../src/dominio/assinaturas.mjs';
import * as orcamentos from '../src/dominio/orcamentos.mjs';
import * as fluxo from '../src/dominio/fluxo.mjs';
import * as faturas from '../src/dominio/faturas.mjs';
import * as parcelamentos from '../src/dominio/parcelamentos.mjs';
import * as transacoes from '../src/dominio/transacoes.mjs';
import * as invariantes from '../src/dominio/invariantes.mjs';
import { ErroDeDominio } from '../src/dominio/contas.mjs';
import { paraCentavos } from '../src/core/money.mjs';

const HOJE = '2026-02-10';

async function cenario() {
  const db = await bancoMigrado();
  const cc = await contaCorrente(db, 'Conta Corrente', { saldo_inicial_centavos: paraCentavos('5.000,00') });
  const c = await cartao(db, 'Cartão Sintético');
  return { db, cc, cartao: c };
}

const assinaturaBase = (contaId, extra = {}) => ({
  nome: 'Streaming',
  conta_id: contaId,
  valor_centavos: paraCentavos('39,90'),
  periodicidade: 'mensal',
  dia_cobranca: 15,
  data_inicio: '2026-01-15',
  ...extra,
});

// ===========================================================================
// Calendário da recorrência — funções puras
// ===========================================================================

test('recorrência: cada periodicidade cobra nos meses certos', () => {
  const a = (periodicidade) => ({ periodicidade, data_inicio: '2026-01-10', data_fim: null });

  assert.equal(assinaturas.cobraNoMes(a('mensal'), '2026-05'), true);
  assert.equal(assinaturas.cobraNoMes(a('bimestral'), '2026-03'), true);
  assert.equal(assinaturas.cobraNoMes(a('bimestral'), '2026-02'), false);
  assert.equal(assinaturas.cobraNoMes(a('trimestral'), '2026-04'), true);
  assert.equal(assinaturas.cobraNoMes(a('trimestral'), '2026-03'), false);
  assert.equal(assinaturas.cobraNoMes(a('semestral'), '2026-07'), true);
  assert.equal(assinaturas.cobraNoMes(a('anual'), '2027-01'), true);
  assert.equal(assinaturas.cobraNoMes(a('anual'), '2026-12'), false);

  assert.equal(assinaturas.cobraNoMes(a('mensal'), '2025-12'), false, 'antes do início não cobra');
});

test('recorrência: assinatura encerrada para de cobrar', () => {
  const a = { periodicidade: 'mensal', data_inicio: '2026-01-10', data_fim: '2026-03-31' };
  assert.equal(assinaturas.cobraNoMes(a, '2026-03'), true);
  assert.equal(assinaturas.cobraNoMes(a, '2026-04'), false);
});

test('recorrência: dia de cobrança 31 satura no fim do mês', () => {
  const a = { periodicidade: 'mensal', data_inicio: '2026-01-31', dia_cobranca: 31, data_fim: null };
  assert.equal(assinaturas.dataDaCobranca(a, '2026-02'), '2026-02-28');
  assert.equal(assinaturas.dataDaCobranca(a, '2028-02'), '2028-02-29');
  assert.equal(assinaturas.dataDaCobranca(a, '2026-03'), '2026-03-31');
});

test('recorrência: semanal cobra 4 ou 5 vezes por mês, não 1', () => {
  const a = { periodicidade: 'semanal', data_inicio: '2026-01-01', data_fim: null };
  // Janeiro de 2026 tem 31 dias a partir do dia 1: 1, 8, 15, 22, 29 → 5.
  assert.equal(assinaturas.cobrancasNoMes(a, '2026-01'), 5);
  assert.equal(assinaturas.cobrancasNoMes(a, '2026-02'), 4, 'fevereiro tem 28 dias: 4 semanas');

  const mensal = { periodicidade: 'mensal', data_inicio: '2026-01-01', data_fim: null };
  assert.equal(assinaturas.cobrancasNoMes(mensal, '2026-01'), 1);
});

test('recorrência: a próxima cobrança respeita periodicidade e término', () => {
  const trimestral = { periodicidade: 'trimestral', data_inicio: '2026-01-10', dia_cobranca: 10, data_fim: null };
  assert.equal(assinaturas.proximaCobranca(trimestral, '2026-02-01'), '2026-04-10');
  assert.equal(assinaturas.proximaCobranca(trimestral, '2026-04-10'), '2026-04-10', 'o próprio dia conta');

  const encerrada = { ...trimestral, data_fim: '2026-02-01' };
  assert.equal(assinaturas.proximaCobranca(encerrada, '2026-02-02'), null);
});

// ===========================================================================
// A assinatura NÃO lança
// ===========================================================================

test('REGRA 7.5 — criar assinatura não cria lançamento nem muda total nenhum', async () => {
  const { db, cc } = await cenario();
  await lancar(db, cc.conta_id, '2026-02-03', 'Mercado', '-200,00');

  const antes = await transacoes.totais(db, { mes: '2026-02' });
  const qtdAntes = (await db.um('SELECT count(*) AS n FROM transacoes')).n;

  await assinaturas.criar(db, assinaturaBase(cc.conta_id));

  const depois = await transacoes.totais(db, { mes: '2026-02' });
  assert.equal((await db.um('SELECT count(*) AS n FROM transacoes')).n, qtdAntes, 'zero lançamento criado');
  assert.deepEqual(depois, antes, 'nenhum total mudou');
  await fecharBanco(db);
});

test('REGRA 7.5 — o valor é normalizado para despesa, mesmo informado positivo', async () => {
  const { db, cc } = await cenario();
  const a = await assinaturas.criar(db, assinaturaBase(cc.conta_id, { valor_centavos: paraCentavos('39,90') }));
  assert.equal(a.valor_centavos, paraCentavos('-39,90'));
  await fecharBanco(db);
});

test('assinatura: entrada inválida é recusada com o campo nomeado', async () => {
  const { db, cc } = await cenario();
  const base = assinaturaBase(cc.conta_id);
  await assert.rejects(() => assinaturas.criar(db, { ...base, periodicidade: 'quinzenal' }), /periodicidade inválida/);
  await assert.rejects(() => assinaturas.criar(db, { ...base, valor_centavos: 0 }), /diferentes de zero/);
  await assert.rejects(() => assinaturas.criar(db, { ...base, nome: '  ' }), /nome da assinatura/);
  await assert.rejects(() => assinaturas.criar(db, { ...base, dia_cobranca: 45 }), /entre 1 e 31/);
  await assert.rejects(() => assinaturas.criar(db, { ...base, data_fim: '2025-12-01' }), /anterior à de início/);
  await assert.rejects(() => assinaturas.criar(db, { ...base, conta_id: 9999 }), /conta não encontrada/);

  await assinaturas.criar(db, base);
  await assert.rejects(() => assinaturas.criar(db, base),
    (e) => e instanceof ErroDeDominio && e.status === 409,
  );
  await fecharBanco(db);
});

test('assinatura: excluir preserva as cobranças observadas e só desfaz o vínculo', async () => {
  const { db, cc } = await cenario();
  const a = await assinaturas.criar(db, assinaturaBase(cc.conta_id));
  const t = await lancar(db, cc.conta_id, '2026-01-15', 'Streaming', '-39,90');
  await assinaturas.vincular(db, t.transacao_id, a.assinatura_id);

  const r = await assinaturas.excluir(db, a.assinatura_id);
  assert.equal(r.cobrancas_desvinculadas, 1);

  const depois = await transacoes.porId(db, t.transacao_id);
  assert.ok(depois, 'o gasto aconteceu; ele não some junto com a assinatura');
  assert.equal(depois.assinatura_id, null);
  await fecharBanco(db);
});

// ===========================================================================
// Vínculo e histórico de preço
// ===========================================================================

test('assinatura: vínculo em conta errada é recusado', async () => {
  const { db, cc, cartao: c } = await cenario();
  const a = await assinaturas.criar(db, assinaturaBase(cc.conta_id));
  const noCartao = await lancar(db, c.conta_id, '2026-01-15', 'Streaming', '-39,90', { metodo: 'credito' });

  await assert.rejects(() => assinaturas.vincular(db, noCartao.transacao_id, a.assinatura_id), /outra conta/);
  await fecharBanco(db);
});

test('assinatura: o histórico de preço são as cobranças observadas, em ordem', async () => {
  const { db, cc } = await cenario();
  const a = await assinaturas.criar(db, assinaturaBase(cc.conta_id));

  for (const [data, valor] of [['2026-01-15', '-39,90'], ['2026-02-15', '-39,90'], ['2026-03-15', '-44,90']]) {
    const t = await lancar(db, cc.conta_id, data, 'Streaming', valor);
    await assinaturas.vincular(db, t.transacao_id, a.assinatura_id);
  }

  const h = await assinaturas.historico(db, a.assinatura_id);
  assert.equal(h.length, 3);
  assert.deepEqual(h.map((x) => x.valor_centavos), [-3990, -3990, -4490]);

  const depois = await assinaturas.porId(db, a.assinatura_id);
  assert.equal(depois.cobrancas_observadas, 3);
  assert.equal(depois.ultima_cobranca, '2026-03-15');
  assert.equal(depois.ultimo_valor_centavos, paraCentavos('-44,90'));
  assert.equal(depois.primeiro_valor_centavos, paraCentavos('-39,90'));
  await fecharBanco(db);
});

test('assinatura: candidatas a vincular respeitam valor e proximidade da data', async () => {
  const { db, cc } = await cenario();
  const a = await assinaturas.criar(db, assinaturaBase(cc.conta_id));

  await lancar(db, cc.conta_id, '2026-02-16', 'STREAMING SA', '-39,90');   // certa
  await lancar(db, cc.conta_id, '2026-02-15', 'Mercado', '-350,00');       // valor longe
  await lancar(db, cc.conta_id, '2026-02-02', 'STREAMING SA', '-39,90');   // data longe

  const c = await assinaturas.candidatasAVincular(db, a.assinatura_id);
  assert.equal(c.length, 1);
  assert.equal(c[0].data, '2026-02-16');
  await fecharBanco(db);
});

test('assinatura: gasto repetido em 3 meses vira candidata a cadastro', async () => {
  const { db, cc } = await cenario();
  for (const data of ['2026-01-08', '2026-02-08', '2026-03-08']) {
    await lancar(db, cc.conta_id, data, 'ACADEMIA XYZ', '-119,00');
  }
  await lancar(db, cc.conta_id, '2026-01-20', 'Padaria', '-12,00');

  const r = await assinaturas.detectarNaoCadastradas(db, { hoje: '2026-03-20' });
  assert.equal(r.length, 1);
  assert.equal(r[0].descricao, 'ACADEMIA XYZ');
  assert.equal(r[0].meses, 3);
  await fecharBanco(db);
});

// ===========================================================================
// Alertas
// ===========================================================================

test('ALERTA de aumento: dispara só quando estoura as DUAS tolerâncias', async () => {
  const { db, cc } = await cenario();
  // Tolerância padrão: R$ 1,00 absoluta e 5%. Em R$ 39,90, 5% é R$ 2,00.
  const a = await assinaturas.criar(db, assinaturaBase(cc.conta_id));

  const cobrar = async (data, valor) => {
    const t = await lancar(db, cc.conta_id, data, 'Streaming', valor);
    await assinaturas.vincular(db, t.transacao_id, a.assinatura_id);
    return t;
  };

  const pequeno = await cobrar('2026-01-15', '-41,40'); // +1,50: passa de 1,00 mas não de 2,00
  assert.equal((await assinaturas.alertas(db, { hoje: HOJE })).aumentos.length, 0, 'reajuste dentro da tolerância não vira alarme');

  await transacoes.excluir(db, pequeno.transacao_id);
  await cobrar('2026-01-15', '-44,90'); // +5,00: estoura as duas

  const alerta = await assinaturas.alertas(db, { hoje: HOJE });
  assert.equal(alerta.aumentos.length, 1);
  assert.equal(alerta.aumentos[0].nome, 'Streaming');
  assert.equal(alerta.aumentos[0].diferenca_centavos, paraCentavos('-5,00'));
  assert.equal(alerta.aumentos[0].sentido, 'aumento');
  assert.equal(alerta.aumentos[0].variacao_pct, 12.5);
  await fecharBanco(db);
});

test('ALERTA de aumento: redução também é divergência, e é nomeada como tal', async () => {
  const { db, cc } = await cenario();
  const a = await assinaturas.criar(db, assinaturaBase(cc.conta_id));
  const t = await lancar(db, cc.conta_id, '2026-01-15', 'Streaming', '-19,90');
  await assinaturas.vincular(db, t.transacao_id, a.assinatura_id);

  const r = await assinaturas.alertas(db, { hoje: HOJE });
  assert.equal(r.aumentos.length, 1);
  assert.equal(r.aumentos[0].sentido, 'reducao');
  await fecharBanco(db);
});

test('ALERTA zumbi: assinatura ativa cuja cobrança não apareceu no ciclo', async () => {
  const { db, cc } = await cenario();
  const a = await assinaturas.criar(db, assinaturaBase(cc.conta_id));
  const t = await lancar(db, cc.conta_id, '2026-01-15', 'Streaming', '-39,90');
  await assinaturas.vincular(db, t.transacao_id, a.assinatura_id);

  // Em 20/02 a cobrança de 15/02 está 5 dias atrasada — dentro da folga de 10.
  assert.equal((await assinaturas.alertas(db, { hoje: '2026-02-20' })).zumbis.length, 0);

  // Em 01/03 são 14 dias. Passou da folga.
  const r = await assinaturas.alertas(db, { hoje: '2026-03-01' });
  assert.equal(r.zumbis.length, 1);
  assert.equal(r.zumbis[0].esperada_em, '2026-02-15');
  assert.equal(r.zumbis[0].atraso_dias, 14);
  assert.equal(r.zumbis[0].nunca_observada, false);
  await fecharBanco(db);
});

test('ALERTA zumbi: assinatura desativada ou encerrada não é zumbi', async () => {
  const { db, cc } = await cenario();
  const a = await assinaturas.criar(db, assinaturaBase(cc.conta_id));
  await assinaturas.atualizar(db, a.assinatura_id, { ativa: 0 });
  assert.equal((await assinaturas.alertas(db, { hoje: '2026-06-01' })).zumbis.length, 0);

  await assinaturas.atualizar(db, a.assinatura_id, { ativa: 1, data_fim: '2026-01-31' });
  assert.equal((await assinaturas.alertas(db, { hoje: '2026-06-01' })).zumbis.length, 0, 'encerrada não cobra mais');
  await fecharBanco(db);
});

// ===========================================================================
// Projeção de assinaturas
// ===========================================================================

test('projeção: cobrança JÁ observada não é projetada de novo', async () => {
  const { db, cc } = await cenario();
  const a = await assinaturas.criar(db, assinaturaBase(cc.conta_id));
  const t = await lancar(db, cc.conta_id, '2026-02-15', 'Streaming', '-39,90');
  await assinaturas.vincular(db, t.transacao_id, a.assinatura_id);

  const r = await assinaturas.projetar(db, { meses: 3, hoje: HOJE });
  const fev = r.projecoes.find((p) => p.mes_referencia === '2026-02');
  const mar = r.projecoes.find((p) => p.mes_referencia === '2026-03');

  assert.equal(fev.total_centavos, 0, 'fevereiro já foi cobrado: nada a projetar');
  assert.equal(mar.total_centavos, paraCentavos('-39,90'));
  await fecharBanco(db);
});

test('projeção: semanal projeta o mês inteiro, não uma cobrança', async () => {
  const { db, cc } = await cenario();
  await assinaturas.criar(db, assinaturaBase(cc.conta_id, {
    nome: 'Semanal', periodicidade: 'semanal', valor_centavos: paraCentavos('10,00'), data_inicio: '2026-01-01',
  }));
  const r = await assinaturas.projetar(db, { meses: 1, hoje: '2026-02-01' });
  assert.equal(r.projecoes[0].total_centavos, paraCentavos('-40,00'), 'fevereiro tem 4 semanas');
  assert.equal(r.projecoes[0].itens[0].vezes, 4);
  await fecharBanco(db);
});

test('projeção de fatura: assinatura no cartão entra como ESTIMADO, não como agendado', async () => {
  const { db, cartao: c } = await cenario();
  await assinaturas.criar(db, assinaturaBase(c.conta_id, { data_inicio: '2026-01-15', dia_cobranca: 15 }));

  const r = await faturas.projetar(db, c.conta_id, { meses: 3, hoje: HOJE });
  const marco = r.projecoes.find((p) => p.mes_referencia === '2026-03');

  assert.equal(marco.agendado_centavos, 0);
  assert.equal(marco.estimado_centavos, paraCentavos('-39,90'));
  assert.equal(marco.confianca, 'media', 'assinatura é estimativa, não certeza');
  assert.equal(marco.componentes.assinaturas[0].nome, 'Streaming');
  await fecharBanco(db);
});

// ===========================================================================
// ORÇAMENTOS
// ===========================================================================

test('orçamento: só existe em categoria de despesa', async () => {
  const { db } = await cenario();
  const receita = await categoriaPorNome(db, 'Salário');
  await assert.rejects(() => orcamentos.definir(db, { categoria_id: receita.categoria_id, mes: '2026-02', valor_centavos: 10000 }),
    /teto de GASTO/,
  );
  await fecharBanco(db);
});

test('orçamento: definir é upsert e o valor precisa ser positivo', async () => {
  const { db } = await cenario();
  const cat = await categoriaPorNome(db, 'Restaurante');

  await orcamentos.definir(db, { categoria_id: cat.categoria_id, mes: '2026-02', valor_centavos: paraCentavos('400,00') });
  await orcamentos.definir(db, { categoria_id: cat.categoria_id, mes: '2026-02', valor_centavos: paraCentavos('500,00') });

  const lista = await orcamentos.listar(db, { mes: '2026-02' });
  assert.equal(lista.length, 1, 'o segundo definir atualiza, não duplica');
  assert.equal(lista[0].valor_centavos, paraCentavos('500,00'));

  await assert.rejects(() => orcamentos.definir(db, { categoria_id: cat.categoria_id, mes: '2026-02', valor_centavos: 0 }), /positivos/);
  await assert.rejects(() => orcamentos.definir(db, { categoria_id: cat.categoria_id, mes: '2026-2', valor_centavos: 100 }), /YYYY-MM/);
  await fecharBanco(db);
});

test('orçamento: o gasto inclui as subcategorias', async () => {
  const { db, cc } = await cenario();
  const pai = await categoriaPorNome(db, 'Alimentação');
  const filha = await categoriaPorNome(db, 'Restaurante');
  assert.equal(filha.categoria_pai_id, pai.categoria_id, 'a fixture depende dessa hierarquia');

  await lancar(db, cc.conta_id, '2026-02-05', 'Almoço', '-60,00', { categoria_id: filha.categoria_id });
  await lancar(db, cc.conta_id, '2026-02-06', 'Feira', '-140,00', { categoria_id: pai.categoria_id });

  await orcamentos.definir(db, { categoria_id: pai.categoria_id, mes: '2026-02', valor_centavos: paraCentavos('800,00') });
  const s = await orcamentos.situacao(db, '2026-02', { hoje: HOJE });

  assert.equal(s.itens[0].gasto_centavos, paraCentavos('200,00'), 'orçar o pai cobre a filha');
  assert.equal(s.itens[0].restante_centavos, paraCentavos('600,00'));
  await fecharBanco(db);
});

test('REGRA 6.3 no orçamento — pagamento de fatura não estoura orçamento nenhum', async () => {
  const { db, cc, cartao: c } = await cenario();
  const cat = await categoriaPorNome(db, 'Restaurante');
  await lancar(db, c.conta_id, '2026-01-05', 'Jantar', '-100,00', { categoria_id: cat.categoria_id, metodo: 'credito' });
  await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });
  await orcamentos.definir(db, { categoria_id: cat.categoria_id, mes: '2026-01', valor_centavos: paraCentavos('300,00') });

  const antes = (await orcamentos.situacao(db, '2026-01', { hoje: HOJE })).itens[0].gasto_centavos;
  const f = (await faturas.listar(db, { contaId: c.conta_id, hoje: HOJE }))[0];
  await faturas.registrarPagamento(db, f.fatura_id, { contaOrigemId: cc.conta_id, hoje: HOJE });
  const depois = (await orcamentos.situacao(db, '2026-01', { hoje: HOJE })).itens[0].gasto_centavos;

  assert.equal(depois, antes);
  assert.equal(depois, paraCentavos('100,00'));
  await fecharBanco(db);
});

test('ALERTA de ritmo: 70% do orçamento com 40% do mês decorrido', async () => {
  const { db, cc } = await cenario();
  const cat = await categoriaPorNome(db, 'Restaurante');
  await orcamentos.definir(db, { categoria_id: cat.categoria_id, mes: '2026-02', valor_centavos: paraCentavos('1.000,00') });
  await lancar(db, cc.conta_id, '2026-02-05', 'Jantares', '-700,00', { categoria_id: cat.categoria_id });

  // Dia 11 de fevereiro: 11/28 do mês = 39,3%.
  const s = await orcamentos.situacao(db, '2026-02', { hoje: '2026-02-11' });
  assert.equal(s.itens[0].fracao_gasta, 0.7);
  assert.equal(s.fracao_do_mes, 0.393);
  assert.equal(s.itens[0].situacao, 'acelerado');

  // No fim do mês, 70% gastos com 100% decorridos é ritmo normal.
  assert.equal((await orcamentos.situacao(db, '2026-02', { hoje: '2026-02-28' })).itens[0].situacao, 'no_ritmo');
  await fecharBanco(db);
});

test('ALERTA de ritmo: estourado ignora a fração do mês', async () => {
  const { db, cc } = await cenario();
  const cat = await categoriaPorNome(db, 'Restaurante');
  await orcamentos.definir(db, { categoria_id: cat.categoria_id, mes: '2026-02', valor_centavos: paraCentavos('100,00') });
  await lancar(db, cc.conta_id, '2026-02-01', 'Jantar', '-150,00', { categoria_id: cat.categoria_id });

  const s = await orcamentos.situacao(db, '2026-02', { hoje: '2026-02-02' });
  assert.equal(s.itens[0].situacao, 'estourado');
  assert.equal(s.itens[0].restante_centavos, paraCentavos('-50,00'));

  const a = await orcamentos.alertas(db, { hoje: '2026-02-02' });
  assert.equal(a.estourados.length, 1);
  await fecharBanco(db);
});

test('orçamento: rollover carrega a sobra, e o estouro também', async () => {
  const { db, cc } = await cenario();
  const cat = await categoriaPorNome(db, 'Restaurante');
  const definir = (mes) => orcamentos.definir(db, {
    categoria_id: cat.categoria_id, mes, valor_centavos: paraCentavos('300,00'), rollover: 1,
  });
  /**
   * ⛔ OS TRÊS `await` NÃO SÃO ESTILO — sem eles o teste INVENTA um erro, e o
   * erro inventado manda procurar um defeito que não existe.
   *
   * `orcamentos.definir` abre transação, e `transacao()` guarda o cliente
   * emprestado num ÚNICO slot do handle (regra 21: uma transação, uma
   * conexão). Três chamadas soltas disputam esse slot ao mesmo tempo.
   *
   * ⚠️ E o estrago não aparece na chamada solta, aparece na SEGUINTE:
   * `set_config('search_path', …, true)` é LOCAL À TRANSAÇÃO, então quem pegar
   * o cliente reusado depois do `commit` roda sem `search_path` nenhum — e o
   * Postgres responde `relation "categorias" does not exist`, apontando para
   * um schema quebrado que está perfeitamente inteiro.
   *
   * É o achado A-13 na forma mais cara, e foi a raiz de 16 das 29 falhas da
   * primeira rodada completa da Fase R.
   */
  await definir('2026-01');
  await definir('2026-02');
  await definir('2026-03');

  // Janeiro: gastou 200 de 300 → sobra 100.
  await lancar(db, cc.conta_id, '2026-01-10', 'Jantar', '-200,00', { categoria_id: cat.categoria_id });
  const fev = (await orcamentos.situacao(db, '2026-02', { hoje: '2026-02-01' })).itens[0];
  assert.equal(fev.rollover_centavos, paraCentavos('100,00'));
  assert.equal(fev.disponivel_centavos, paraCentavos('400,00'));

  // Fevereiro: gastou 500 de 400 → estouro de 100, carregado para março.
  await lancar(db, cc.conta_id, '2026-02-10', 'Jantar', '-500,00', { categoria_id: cat.categoria_id });
  const mar = (await orcamentos.situacao(db, '2026-03', { hoje: '2026-03-01' })).itens[0];
  assert.equal(mar.rollover_centavos, paraCentavos('-100,00'), 'estouro também rola');
  assert.equal(mar.disponivel_centavos, paraCentavos('200,00'));
  await fecharBanco(db);
});

test('orçamento: sem rollover, cada mês começa do zero', async () => {
  const { db, cc } = await cenario();
  const cat = await categoriaPorNome(db, 'Restaurante');
  for (const mes of ['2026-01', '2026-02']) {
    await orcamentos.definir(db, { categoria_id: cat.categoria_id, mes, valor_centavos: paraCentavos('300,00'), rollover: 0 });
  }
  await lancar(db, cc.conta_id, '2026-01-10', 'Jantar', '-50,00', { categoria_id: cat.categoria_id });

  const fev = (await orcamentos.situacao(db, '2026-02', { hoje: '2026-02-01' })).itens[0];
  assert.equal(fev.rollover_centavos, 0);
  assert.equal(fev.disponivel_centavos, paraCentavos('300,00'));
  await fecharBanco(db);
});

test('orçamento: um mês sem orçamento quebra a cadeia do rollover', async () => {
  const { db, cc } = await cenario();
  const cat = await categoriaPorNome(db, 'Restaurante');
  await orcamentos.definir(db, { categoria_id: cat.categoria_id, mes: '2026-01', valor_centavos: paraCentavos('300,00'), rollover: 1 });
  // Fevereiro fica SEM orçamento; março volta a ter.
  await orcamentos.definir(db, { categoria_id: cat.categoria_id, mes: '2026-03', valor_centavos: paraCentavos('300,00'), rollover: 1 });
  await lancar(db, cc.conta_id, '2026-01-10', 'Jantar', '-50,00', { categoria_id: cat.categoria_id });

  const mar = (await orcamentos.situacao(db, '2026-03', { hoje: '2026-03-01' })).itens[0];
  assert.equal(mar.rollover_centavos, 0, 'não orcei fevereiro: não há sobra de fevereiro para carregar');
  await fecharBanco(db);
});

test('orçamento: o gasto fora de qualquer orçamento é reportado', async () => {
  const { db, cc } = await cenario();
  const cat = await categoriaPorNome(db, 'Restaurante');
  const outra = await categoriaPorNome(db, 'Farmácia');
  await orcamentos.definir(db, { categoria_id: cat.categoria_id, mes: '2026-02', valor_centavos: paraCentavos('300,00') });

  await lancar(db, cc.conta_id, '2026-02-05', 'Jantar', '-100,00', { categoria_id: cat.categoria_id });
  await lancar(db, cc.conta_id, '2026-02-06', 'Remédio', '-80,00', { categoria_id: outra.categoria_id });
  await lancar(db, cc.conta_id, '2026-02-07', 'Sem categoria', '-20,00');

  const s = await orcamentos.situacao(db, '2026-02', { hoje: HOJE });
  assert.equal(s.total_gasto_centavos, paraCentavos('100,00'));
  assert.equal(s.gasto_sem_orcamento_centavos, paraCentavos('100,00'), 'um mês "dentro do orçamento" pode estourar por fora dele');
  await fecharBanco(db);
});

test('orçamento: copiar mês não sobrescreve o que já existe', async () => {
  const { db } = await cenario();
  const a = await categoriaPorNome(db, 'Restaurante');
  const b = await categoriaPorNome(db, 'Farmácia');
  await orcamentos.definir(db, { categoria_id: a.categoria_id, mes: '2026-01', valor_centavos: paraCentavos('300,00') });
  await orcamentos.definir(db, { categoria_id: b.categoria_id, mes: '2026-01', valor_centavos: paraCentavos('100,00') });
  await orcamentos.definir(db, { categoria_id: a.categoria_id, mes: '2026-02', valor_centavos: paraCentavos('999,00') });

  const r = await orcamentos.copiarMes(db, { de: '2026-01', para: '2026-02' });
  assert.equal(r.copiados, 1);
  assert.equal(r.ignorados, 1);

  const fev = await orcamentos.listar(db, { mes: '2026-02' });
  assert.equal(fev.find((x) => x.categoria_id === a.categoria_id).valor_centavos, paraCentavos('999,00'), 'o existente foi preservado');
  await fecharBanco(db);
});

// ===========================================================================
// FLUXO DE CAIXA
// ===========================================================================

test('FLUXO — a compra no cartão entra UMA vez, no vencimento da fatura', async () => {
  const { db, cc, cartao: c } = await cenario();
  // Compra em 05/03 (futuro): fecha 20/03, vence 27/03.
  await lancar(db, c.conta_id, '2026-03-05', 'Compra futura', '-500,00', { metodo: 'credito' });
  await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });

  const r = await fluxo.projetar(db, { meses: 4, hoje: HOJE });
  assert.equal(r.saldo_inicial_centavos, paraCentavos('5.000,00'), 'o cartão não entra no caixa: o saldo dele é dívida');

  const fev = r.projecoes.find((p) => p.mes_referencia === '2026-02');
  const mar = r.projecoes.find((p) => p.mes_referencia === '2026-03');
  const abr = r.projecoes.find((p) => p.mes_referencia === '2026-04');

  assert.equal(fev.saidas_agendadas_centavos, 0, 'a compra é de março');
  assert.equal(mar.saidas_agendadas_centavos, paraCentavos('-500,00'), 'sai no vencimento, 27/03');
  assert.equal(abr.saidas_agendadas_centavos, 0);
  assert.equal(abr.saldo_final_centavos, paraCentavos('4.500,00'), 'os 500 saíram uma vez só');
  await fecharBanco(db);
});

test('FLUXO — registrar o pagamento da fatura NÃO muda o fluxo', async () => {
  const { db, cc, cartao: c } = await cenario();
  await lancar(db, c.conta_id, '2026-03-05', 'Compra futura', '-500,00', { metodo: 'credito' });
  await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });

  const antes = await fluxo.projetar(db, { meses: 6, hoje: HOJE });
  const f = (await faturas.listar(db, { contaId: c.conta_id, hoje: HOJE })).find((x) => x.mes_referencia === '2026-03');
  await faturas.registrarPagamento(db, f.fatura_id, { contaOrigemId: cc.conta_id, data: '2026-03-27', hoje: HOJE });
  const depois = await fluxo.projetar(db, { meses: 6, hoje: HOJE });

  assert.equal(
    depois.projecoes.at(-1).saldo_final_centavos,
    antes.projecoes.at(-1).saldo_final_centavos,
    'se mudasse, a compra estaria sendo contada duas vezes',
  );
  await fecharBanco(db);
});

test('FLUXO — parcelamento aparece mês a mês, e a soma fecha com o total', async () => {
  const { db, cartao: c } = await cenario();
  await parcelamentos.criar(db, {
    descricao: 'Geladeira',
    valor_total_centavos: paraCentavos('1.200,00'),
    numero_parcelas: 12,
    data_primeira_parcela: '2026-03-05',
    conta_id: c.conta_id,
  }, { hoje: HOJE });

  const r = await fluxo.projetar(db, { meses: 15, hoje: HOJE });
  const saidas = r.projecoes.reduce((s, p) => s + p.saidas_agendadas_centavos, 0);
  assert.equal(saidas, paraCentavos('-1.200,00'), 'as 12 parcelas, uma vez cada');
  assert.equal(r.projecoes.at(-1).saldo_final_centavos, paraCentavos('3.800,00'));
  await fecharBanco(db);
});

test('FLUXO — assinatura no cartão sai do caixa no vencimento da fatura, não na cobrança', async () => {
  const { db, cartao: c } = await cenario();
  // Cobrança dia 25: depois do fechamento (20), cai na fatura do mês seguinte.
  await assinaturas.criar(db, assinaturaBase(c.conta_id, { dia_cobranca: 25, data_inicio: '2026-03-25' }));

  const r = await fluxo.projetar(db, { meses: 4, hoje: HOJE });
  const mar = r.projecoes.find((p) => p.mes_referencia === '2026-03');
  const abr = r.projecoes.find((p) => p.mes_referencia === '2026-04');

  assert.equal(mar.estimado_centavos, 0, 'a cobrança é em março, mas o dinheiro sai em abril');
  assert.equal(abr.estimado_centavos, paraCentavos('-39,90'));
  assert.equal(abr.confianca, 'media');
  await fecharBanco(db);
});

test('FLUXO — assinatura em conta corrente sai no dia da cobrança', async () => {
  const { db, cc } = await cenario();
  await assinaturas.criar(db, assinaturaBase(cc.conta_id, { dia_cobranca: 25, data_inicio: '2026-03-25' }));
  const r = await fluxo.projetar(db, { meses: 3, hoje: HOJE });
  assert.equal(r.projecoes.find((p) => p.mes_referencia === '2026-03').estimado_centavos, paraCentavos('-39,90'));
  await fecharBanco(db);
});

test('FLUXO — fatura vencida e não paga entra como atrasada, não some', async () => {
  const { db, cartao: c } = await cenario();
  await lancar(db, c.conta_id, '2026-01-05', 'Compra antiga', '-800,00', { metodo: 'credito' });
  await faturas.vincularCompras(db, c.conta_id, { hoje: HOJE });

  // A fatura de janeiro venceu em 27/01 e não foi paga. Hoje é 10/02.
  const r = await fluxo.projetar(db, { meses: 3, hoje: HOJE });
  assert.equal(r.atrasado_centavos, paraCentavos('-800,00'));
  assert.equal(r.faturas_vencidas.length, 1);
  assert.equal(r.projecoes[0].atrasado_centavos, paraCentavos('-800,00'));
  assert.equal(r.projecoes[0].saldo_final_centavos, paraCentavos('4.200,00'));
  assert.equal(r.projecoes[1].atrasado_centavos, 0, 'a dívida atrasada entra uma vez, no primeiro mês');
  await fecharBanco(db);
});

test('FLUXO — o primeiro mês negativo é nomeado', async () => {
  const { db, cc } = await cenario();
  await lancar(db, cc.conta_id, '2026-04-10', 'Gasto grande', '-6.000,00');

  const r = await fluxo.projetar(db, { meses: 6, hoje: HOJE });
  assert.equal(r.primeiro_mes_negativo, '2026-04');
  assert.equal(r.menor_saldo_centavos, paraCentavos('-1.000,00'));
  assert.equal(r.projecoes.find((p) => p.mes_referencia === '2026-04').negativo, true);
  await fecharBanco(db);
});

test('FLUXO — o que já aconteceu está no saldo de partida, e não é somado de novo', async () => {
  const { db, cc } = await cenario();
  await lancar(db, cc.conta_id, '2026-02-03', 'Já pago', '-300,00'); // antes de HOJE
  await lancar(db, cc.conta_id, '2026-02-20', 'Ainda vai sair', '-100,00');

  const r = await fluxo.projetar(db, { meses: 2, hoje: HOJE });
  assert.equal(r.saldo_inicial_centavos, paraCentavos('4.700,00'), 'os 300 já saíram');
  assert.equal(r.projecoes[0].saidas_agendadas_centavos, paraCentavos('-100,00'));
  assert.equal(r.projecoes[0].saldo_final_centavos, paraCentavos('4.600,00'));
  await fecharBanco(db);
});

// ===========================================================================
// Invariantes da Fase 4
// ===========================================================================

test('invariantes: um banco com assinatura e orçamento está consistente', async () => {
  const { db, cc } = await cenario();
  const a = await assinaturas.criar(db, assinaturaBase(cc.conta_id));
  const t = await lancar(db, cc.conta_id, '2026-01-15', 'Streaming', '-39,90');
  await assinaturas.vincular(db, t.transacao_id, a.assinatura_id);
  await orcamentos.definir(db, {
    categoria_id: (await categoriaPorNome(db, 'Restaurante')).categoria_id,
    mes: '2026-02',
    valor_centavos: paraCentavos('300,00'),
  });

  const r = await invariantes.verificar(db);
  assert.equal(r.ok, true, JSON.stringify(r.problemas, null, 2));
  assert.ok(r.verificadas.includes('assinatura_conta_errada'));
  assert.ok(r.verificadas.includes('orcamento_em_categoria_nao_despesa'));
  await fecharBanco(db);
});

test('invariantes: cobrança vinculada em conta errada é detectada', async () => {
  const { db, cc, cartao: c } = await cenario();
  const a = await assinaturas.criar(db, assinaturaBase(cc.conta_id));
  const noCartao = await lancar(db, c.conta_id, '2026-01-15', 'Streaming', '-39,90', { metodo: 'credito' });

  // O domínio recusaria; escrevo direto no banco para provar que a invariante
  // pega o estado, e não só o caminho feliz do código.
  await db.executar('UPDATE transacoes SET assinatura_id = $1 WHERE transacao_id = $2', [a.assinatura_id, noCartao.transacao_id]);

  const r = await invariantes.verificar(db);
  assert.equal(r.ok, false);
  assert.ok(r.problemas.find((x) => x.nome === 'assinatura_conta_errada'));
  await fecharBanco(db);
});

// ===========================================================================
// API
// ===========================================================================

test('API: assinaturas, orçamentos e fluxo pelas rotas HTTP', async () => {
  const s = await servidorDeTeste();
  try {
    const conta = await s.pedir('/api/contas', {
      metodo: 'POST',
      corpo: { nome: 'CC', tipo: 'conta_corrente', saldo_inicial_centavos: 500000, data_saldo_inicial: '2026-01-01' },
    });
    const contaId = conta.corpo.conta_id;

    const nova = await s.pedir('/api/assinaturas', {
      metodo: 'POST',
      corpo: {
        nome: 'Streaming', conta_id: contaId, valor_centavos: 3990,
        periodicidade: 'mensal', dia_cobranca: 15, data_inicio: '2026-01-15',
      },
    });
    assert.equal(nova.status, 201);
    assert.equal(nova.corpo.valor_centavos, -3990);

    const lista = await s.pedir('/api/assinaturas');
    assert.equal(lista.status, 200);
    assert.equal(lista.corpo.assinaturas.length, 1);
    assert.ok(Array.isArray(lista.corpo.alertas.zumbis));

    const proj = await s.pedir('/api/assinaturas/projecao?meses=6');
    assert.equal(proj.status, 200);
    assert.equal(proj.corpo.projecoes.length, 6);
    assert.ok(!('assinatura_id' in proj.corpo), '/projecao não pode cair na rota paramétrica');

    const cat = await s.pedir('/api/categorias');
    const restaurante = cat.corpo.categorias.find((c) => c.nome === 'Restaurante');

    const orc = await s.pedir('/api/orcamentos', {
      metodo: 'PUT',
      corpo: { categoria_id: restaurante.categoria_id, mes: '2026-02', valor_centavos: 30000, rollover: 1 },
    });
    assert.equal(orc.status, 200);

    const situacao = await s.pedir('/api/orcamentos?mes=2026-02');
    assert.equal(situacao.status, 200);
    assert.equal(situacao.corpo.situacao.itens.length, 1);
    assert.equal(situacao.corpo.situacao.itens[0].disponivel_centavos, 30000);

    const f = await s.pedir('/api/fluxo?meses=6');
    assert.equal(f.status, 200);
    assert.equal(f.corpo.projecoes.length, 6);
    assert.equal(f.corpo.saldo_inicial_centavos, 500000);

    const integridade = await s.pedir('/api/integridade');
    assert.equal(integridade.corpo.ok, true, JSON.stringify(integridade.corpo.invariantes?.problemas));
  } finally {
    await s.fechar();
  }
});
