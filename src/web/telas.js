/**
 * telas.js — as telas do app. Cada uma expõe `{ titulo, tecla, render() }`.
 */
import { idiomaAtual, nomeCategoria, t as tr } from './idioma.js';
import { avisosDaImportacao, diagnosticoDeImportacao, formatoDaImportacao, metodoDeMapeamento } from './diagnosticos-importacao.js';
import { acaoDaAuditoria, descricaoDeInvariante, descricaoDeProblemaDoBanco, detalheDaAuditoria, entidadeDaAuditoria } from './auditoria-dados.js';
import {
  el, secao, linha, pauta, botao, tabela, campo, texto, numeroInput, dataInput,
  selecao, caixa, modal, fecharModal, confirmar, aviso, listaVirtual, ALTURA_LINHA,
  barra, marca, vazio, frag, baixarCsv, csvValor, graficoDeBarras,
  kpi, kpis, pill, segmentado, rosca, graficoDeArea, legenda, movimento, movimentos, icone,
  decodificar, trilha, vazioNaoMontado, alvoDoReticulo, rotuloHud,
} from './componentes.js';
import * as F from './formato.js';
import * as A from './agregar.js';
import { renderResumo } from './resumo.js';
import { renderPlanos } from './planos.js';
import { renderMais, renderTelegram, renderWhatsApp, renderAparencia, renderMinhaAssinatura, renderMeusDados, renderSair } from './mais.js';
import { renderAtendimento } from './atendimento.js';
import { renderOpenFinance } from './open-finance.js';
import { abrirLancamento } from './lancamento.js';
import { criarEnvioIdempotente } from './envio-idempotente.js';
import { renderLancamentos, abasDeLancamentos } from './lancamentos.js';
import { renderConferir } from './conferir.js';
import { marcarRepetidas, podeMarcarImportacao } from './lancamentos-dados.js';
import { filtroDeAtalho, contextoDeAnalise, analisePermitida } from './resumo-dados.js';
import {
  api, estado, atualizar, irPara, opcoesCategoria, opcoesConta, contaPorId,
  definirRegime, navegar, rotaAtual, preferenciaDeTema, definirTema,
  tenantAtual, finalizarExclusao, sair, estaLogado, menuDaConta,
} from './app.js';

export const TELAS = {};

/** Quatro áreas; telas secundárias continuam acessíveis por favorito. */
export const ORDEM_TELAS = ['painel', 'transacoes', 'orcamentos', 'mais', 'relatorios', 'assinaturas', 'categorias', 'ajustes', 'faturas', 'importar', 'fluxo', 'contas'];
export const GRUPOS_MENU = [
  { get titulo() { return tr('Início', 'Home'); }, telas: ['painel'] },
  { get titulo() { return tr('Extrato', 'Activity'); }, telas: ['transacoes'] },
  { get titulo() { return tr('Planejar', 'Plan'); }, telas: ['orcamentos'] },
  { get titulo() { return tr('Perfil', 'Profile'); }, telas: ['mais'] },
];
TELAS.mais = {
  get titulo() { return tr('Perfil', 'Profile'); }, tecla: 'M', icone: 'ajustes',
  render: () => renderMais(estado.assinaturaBloqueada, api, { openFinanceDisponivel: estado.info?.open_finance_disponivel === true }),
};
TELAS['open-finance'] = { titulo: 'Open Finance', render: () => renderOpenFinance(api) };
TELAS['minha-assinatura'] = { get titulo() { return tr('Minha assinatura do yFinnance', 'My yFinnance subscription'); }, render: () => renderMinhaAssinatura(api, estado.assinaturaBloqueada) };
TELAS['meus-dados'] = {
  get titulo() { return tr('Meus dados', 'My data'); },
  render: () => renderMeusDados(api, { tenant: tenantAtual(), aoExcluir: finalizarExclusao, bloqueio: estado.assinaturaBloqueada }),
};
TELAS.sair = { get titulo() { return tr('Sair', 'Sign out'); }, render: () => renderSair(sair, estaLogado() && !estado.assinaturaBloqueada ? menuDaConta : null) };
TELAS.telegram = { titulo: 'Telegram', render: ([aba] = []) => renderTelegram(api, { aba, abrirLancamento }) };
TELAS.whatsapp = { titulo: 'WhatsApp', render: ([aba] = []) => renderWhatsApp(api, { aba, abrirLancamento }) };
TELAS.atendimento = { get titulo() { return tr('Atendimento', 'Support'); }, render: () => renderAtendimento(api) };
TELAS.aparencia = { get titulo() { return tr('Aparência', 'Appearance'); }, render: () => renderAparencia(preferenciaDeTema(), definirTema) };

/**
 * Usa uma tela como VISTA de outra.
 *
 * A tela embutida foi escrita para ser a página inteira e começa pelo próprio
 * `cabecalhoDeTela`. Duas faixas de título empilhadas seriam o sintoma visível
 * de que a consolidação foi só cosmética — então o cabeçalho é retirado e o
 * que ele carregava de útil (as ações e o subtítulo) volta para o cabeçalho da
 * tela hospedeira, que é onde o olho já está.
 */
async function comoVista(tela, args = []) {
  const no = await tela.render(args);
  const cab = no.querySelector('.tela__cabecalho');
  if (!cab) return { no, acoes: null, subtitulo: null };
  const acoes = cab.children[1] ?? null;
  const subtitulo = cab.querySelector('.tela__subtitulo')?.textContent ?? null;
  cab.remove();
  return { no, acoes, subtitulo };
}

const q = (raiz, nome) => raiz.querySelector(`[name="${nome}"]`);
const val = (raiz, nome) => q(raiz, nome)?.value?.trim() ?? '';
const moedaDaConta = (id) => contaPorId(id)?.moeda ?? 'BRL';
const moedaDaLinha = (linha) => moedaDaConta(linha.conta_id);
const categoriaDe = (categoria) => nomeCategoria(categoria.categoria_id, categoria.nome);
const categoriaDoOrcamento = (item) => nomeCategoria(item.categoria_id, item.categoria_nome);

function categoriaPaiDoOrcamento(item) {
  const categoria = estado.categorias.find((c) => Number(c.categoria_id) === Number(item.categoria_id));
  return nomeCategoria(categoria?.categoria_pai_id, item.categoria_pai_nome);
}

function categoriaDoRelatorio(item, fallback = tr('Sem categoria', 'Uncategorized')) {
  return item.categoria_id == null ? fallback : nomeCategoria(item.categoria_id, item.categoria);
}

function dadosDoAlertaDePreco(alerta, assinaturas) {
  const assinatura = assinaturas.find((item) => item.assinatura_id === alerta.assinatura_id);
  const moeda = moedaDaConta(assinatura?.conta_id);
  const variacao = alerta.sentido === 'aumento' ? tr('aumento', 'increase') : tr('redução', 'decrease');
  return {
    titulo: tr('{nome}: {variacao} de {valor}. ', '{nome}: {valor} {variacao}. ', {
      nome: alerta.nome, variacao, valor: F.moeda(Math.abs(alerta.diferenca_centavos), moeda),
    }),
    esperado: F.moeda(alerta.esperado_centavos, moeda),
    cobrado: F.moeda(alerta.observado_centavos, moeda),
  };
}

/** Lê valor monetário de um campo, com erro legível em vez de NaN silencioso. */
function lerValor(raiz, nome, { obrigatorio = true } = {}) {
  const bruto = val(raiz, nome);
  if (!bruto) {
    if (!obrigatorio) return null;
    throw new Error(tr('informe o valor', 'enter an amount'));
  }
  return F.paraCentavos(bruto);
}

// ===========================================================================
// PAINEL
// ===========================================================================

/** "Bom dia" / "Boa tarde" / "Boa noite", pelo relógio local. */
function saudacao() {
  const h = new Date().getHours();
  if (h < 12) return tr('Bom dia', 'Good morning');
  if (h < 18) return tr('Boa tarde', 'Good afternoon');
  return tr('Boa noite', 'Good evening');
}

/**
 * Variação percentual contra o período anterior, como pílula.
 *
 * O SENTIDO não é o sinal: gastar 20% a mais é ruim e receber 20% a mais é
 * bom. Por isso `bomSubir` — sem ele o cartão de despesa pintaria de verde
 * justamente o mês em que eu gastei demais.
 */
function pilulaDeVariacao(atual, anterior, { bomSubir = true } = {}) {
  const a = Math.abs(Number(anterior ?? 0));
  const b = Math.abs(Number(atual ?? 0));
  if (a === 0) return null;
  const v = (b - a) / a;
  if (!Number.isFinite(v)) return null;
  const subiu = v > 0;
  const tom = Math.abs(v) < 0.005 ? '' : (subiu === bomSubir ? 'pos' : 'neg');
  return { texto: `${subiu ? '+' : '−'}${F.decimal(Math.abs(v) * 100, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`, tom };
}

TELAS.painel = {
  get titulo() { return tr('Início', 'Home'); },
  tecla: 'P',
  icone: 'painel',
  get dica() { return tr('Como você está no dia, na semana, no mês e no ano', 'Your finances by day, week, month, and year'); },
  render: renderResumo,
  /** O painel anterior, mantido até a limpeza para não perder o que ele sabe fazer. */
  async renderAntigo() {
    const mes = F.mesAtual();
    const [doMes, doAnterior, serie, recentes] = await Promise.all([
      api('/api/transacoes/totais', { query: { mes, regime: estado.regime } }),
      api('/api/transacoes/totais', { query: { mes: F.somarMesesNoMes(mes, -1), regime: estado.regime } }),
      seriePorMes(12),
      api('/api/transacoes', { query: { regime: estado.regime, apenas_resultado: '1', limite: 7 } }).catch(() => ({ linhas: [] })),
    ]);
    const porCategoria = await topCategorias(mes);

    /**
     * O SUBSTRATO LÊ O MÊS.
     *
     * Densidade das motas pelo volume de lançamentos, agitação pelo aperto —
     * quanto do que entrou já saiu. É reforço, nunca informação: quem diz que
     * o mês fechou no vermelho é o cartão "Resultado do mês", em vermelho, e
     * ele continua dizendo isso com a malha desligada ou ausente.
     *
     * ⚠️ `aperto` é razão, não diferença: R$ 200 de folga em R$ 500 de renda é
     * apertado, e os mesmos R$ 200 em R$ 20.000 não são. Sem renda no mês a
     * razão não existe, e o valor neutro é 0 — nunca 1, que faria todo mês sem
     * entrada parecer uma emergência.
     */

    const contasAtivas = estado.contas.filter((c) => !c.arquivada);
    const consolidado = estado.consolidado ?? {};
    const saldoBRL = consolidado.BRL?.total_centavos ?? null;
    const semContas = Object.keys(consolidado).length === 0;

    const raiz = el('div', {});
    raiz.appendChild(cabecalhoDeTela(
      saudacao(),
      `${F.mesExtenso(mes)} · ${rotuloRegime()}`,
      el('div', { class: 'cab__acoes' }, [
        seletorDeRegime(),
        botao(tr('Novo lançamento', 'New transaction'), () => TELAS.transacoes.novo(), { classe: 'botao--forte' }),
      ]),
    ));

    if (semContas) {
      raiz.appendChild(secao(tr('Comece por aqui', 'Start here'), vazioNaoMontado(
        tr('Nenhuma conta ainda', 'No accounts yet'),
        tr('Cadastre a conta onde seu dinheiro fica. Depois dá para importar o extrato, conectar o banco ou lançar pelo assistente do Telegram.', 'Add the account where you keep your money. Then import a statement, connect your bank, or add transactions through the Telegram assistant.'),
        {
          linha: tr('rede não montada · 0 contas · 0 lançamentos', 'no accounts set up · 0 accounts · 0 transactions'),
          acao: botao(tr('Criar conta', 'Add account'), () => irPara('contas'), { classe: 'botao--forte' }),
        },
      )));
      return raiz;
    }

    // -----------------------------------------------------------------------
    // Os quatro números do topo
    // -----------------------------------------------------------------------
    raiz.appendChild(kpis([
      kpi({
        rotulo: tr('Saldo consolidado', 'Consolidated balance'), centavos: saldoBRL, formatar: (v) => F.brl(v),
        icone: 'cifrao', tom: 'marca',
        nota: `${consolidado.BRL?.contas ?? contasAtivas.length} conta(s)`,
        aoClicar: () => irPara('contas'),
      }),
      kpi({
        rotulo: tr('Entradas do mês', 'Monthly inflows'), centavos: doMes.entradas, formatar: (v) => F.brl(v),
        icone: 'seta_baixo', tom: 'pos',
        delta: pilulaDeVariacao(doMes.entradas, doAnterior.entradas, { bomSubir: true }),
        nota: tr('contra {v} no mês anterior', 'compared with {v} last month', { v: F.brl(doAnterior.entradas) }),
      }),
      kpi({
        rotulo: tr('Saídas do mês', 'Monthly outflows'), centavos: doMes.saidas, formatar: (v) => F.brl(v),
        icone: 'seta_cima', tom: 'neg',
        delta: pilulaDeVariacao(doMes.saidas, doAnterior.saidas, { bomSubir: false }),
        nota: tr('contra {v} no mês anterior', 'compared with {v} last month', { v: F.brl(doAnterior.saidas) }),
      }),
      kpi({
        rotulo: tr('Resultado do mês', 'Monthly net cash flow'), centavos: doMes.resultado, formatar: (v) => F.brl(v),
        icone: 'alvo', tom: doMes.resultado < 0 ? 'aten' : 'info',
        nota: doMes.sem_categoria > 0
          ? el('span', { class: 'pill pill--aten', texto: tr('{n} sem categoria', '{n} uncategorized', { n: doMes.sem_categoria }) })
          : tr('{n} lançamento(s)', '{n} transactions', { n: doMes.quantidade }),
        aoClicar: doMes.sem_categoria > 0 ? () => irPara('transacoes/sem-categoria') : null,
      }),
    ]));

    // -----------------------------------------------------------------------
    // Fluxo de caixa + rosca de categorias
    // -----------------------------------------------------------------------
    const SERIES = [
      { chave: 'entradas', rotulo: tr('Entradas', 'Inflows'), cor: 'var(--positivo)' },
      { chave: 'despesas', rotulo: tr('Saídas', 'Outflows'), cor: 'var(--negativo)' },
    ];
    const pontos = serie.map((s) => ({
      rotulo: F.mesCurto(s.mes),
      titulo: F.mesExtenso(s.mes),
      valores: { entradas: s.entradas, despesas: Math.abs(s.saidas) },
    }));

    const areaGrafico = el('div', {});
    const desenharFluxo = (modo) => areaGrafico.replaceChildren(graficoDeArea(pontos, SERIES, {
      modo,
      formatar: (v) => F.brl(v),
      formatarEixo: (v) => F.brlCurto(v),
      aria: tr('Entradas e saídas dos últimos 12 meses', 'Inflows and outflows for the last 12 months'),
    }));
    desenharFluxo('area');

    const totalCategorias = porCategoria.reduce((a, b) => a + b.total, 0);

    raiz.appendChild(el('div', { class: 'grade grade--2' }, [
      secao(tr('Fluxo de caixa', 'Cash flow'), [areaGrafico, legenda(SERIES)], {
        acoes: segmentado(
          [{ valor: 'area', rotulo: tr('Área', 'Area') }, { valor: 'linha', rotulo: tr('Linha', 'Line') }, { valor: 'barra', rotulo: tr('Barra', 'Bar') }],
          'area', desenharFluxo, { aria: tr('Formato do gráfico', 'Chart type') },
        ),
      }),
      secao(tr('Gastos por categoria', 'Spending by category'), porCategoria.length === 0
        ? vazio(tr('Nada categorizado neste mês', 'No categorized spending this month'), tr('Categorize seus lançamentos para ver esta análise.', 'Categorize your transactions to see this report.'))
        : rosca(porCategoria.map((c) => ({ nome: c.categoria, valor: c.total })), {
          formatar: (v) => F.brl(v),
          rotuloCentro: tr('Total de saídas', 'Total outflows'),
          aoClicar: () => irPara('relatorios'),
        })),
    ]));

    // -----------------------------------------------------------------------
    // Contas + últimos lançamentos
    // -----------------------------------------------------------------------
    raiz.appendChild(el('div', { class: 'grade grade--2' }, [
      secao(tr('Suas contas', 'Your accounts'), tabela([
        { chave: 'nome', titulo: tr('Conta', 'Account') },
        { chave: 'tipo', titulo: tr('Tipo', 'Type'), render: (c) => rotuloTipoConta(c.tipo) },
        { titulo: tr('Saldo', 'Balance'), num: true, render: (c) => el('span', { class: `destaque ${F.classeValor(c.saldo_centavos)}`, texto: F.moeda(c.saldo_centavos, c.moeda ?? 'BRL') }) },
        { chave: 'qtd_transacoes', titulo: tr('Lanç.', 'Transactions'), num: true },
      ], contasAtivas, { aoClicarLinha: (c) => irPara(`transacoes/conta/${c.conta_id}`) })),

      secao(tr('Últimos lançamentos', 'Recent transactions'), recentes.linhas.length === 0
        ? vazio(tr('Nenhum lançamento ainda', 'No transactions yet'), tr('Importe um extrato ou lance o primeiro à mão.', 'Import a statement or add your first transaction manually.'))
        : movimentos(recentes.linhas.map((t) => movimento({
          titulo: t.descricao,
          meta: `${F.data(estado.regime === 'caixa' ? (t.data_caixa ?? t.data) : t.data)} · ${nomeCategoria(t.categoria_id, t.categoria_nome ?? tr('Sem categoria', 'Uncategorized'))} · ${t.conta_nome}`,
          valor: F.moeda(t.valor_centavos, moedaDaLinha(t), { sinal: 'sempre' }),
          positivo: t.valor_centavos > 0,
          aoClicar: () => irPara('transacoes'),
        }))), {
        acoes: botao(tr('Ver todos', 'View all'), () => irPara('transacoes'), { classe: 'botao--fantasma botao--mini' }),
      }),
    ]));

    // -----------------------------------------------------------------------
    // Detalhe do mês e alertas
    // -----------------------------------------------------------------------
    raiz.appendChild(secao(tr('Resultado de {mes} em detalhe', 'Net cash flow for {mes}', { mes: F.mesExtenso(mes) }), [
      pauta([
        linha(tr('Lançamentos', 'Transactions'), String(doMes.quantidade)),
        linha(tr('Essenciais', 'Essential'), F.brl(doMes.essenciais)),
        linha(tr('Discricionários', 'Discretionary'), F.brl(doMes.discricionarios)),
        linha(tr('Sem categoria', 'Uncategorized'), String(doMes.sem_categoria), doMes.sem_categoria > 0 ? 'v-aten' : ''),
        linha(tr('Não conciliados', 'Unreconciled'), String(doMes.nao_conciliadas)),
        linha(tr('Maior categoria', 'Top category'), porCategoria[0] ? `${porCategoria[0].categoria} · ${F.percentual(porCategoria[0].total, totalCategorias)}` : '—'),
      ]),
    ], { nota: tr('Transferências entre contas e pagamentos de fatura ficam fora destes totais (regras 6.2 e 6.3).', 'These totals exclude transfers between accounts and card payments.') }));

    const alertas = montarAlertas(doMes);
    alertas.push(...await alertasDeRecorrencia());
    if (alertas.length) raiz.appendChild(secao(tr('Atenção', 'Needs attention'), el('div', { class: 'alertas' }, alertas)));

    return raiz;
  },
};

/**
 * Alertas das Fases 3 e 4 no painel. Eles existem nas telas próprias, mas o
 * painel é onde eu de fato olho — um alerta que só aparece na tela certa é um
 * alerta que chega tarde.
 */
async function alertasDeRecorrencia() {
  const blocos = [];
  const [assinaturas, orcamento, caixa] = await Promise.all([
    api('/api/assinaturas').catch(() => null),
    api('/api/orcamentos/alertas', { query: { regime: estado.regime } }).catch(() => null),
    api('/api/fluxo', { query: { meses: 12 } }).catch(() => null),
  ]);

  for (const a of assinaturas?.alertas.aumentos ?? []) {
    const { titulo, esperado, cobrado } = dadosDoAlertaDePreco(a, assinaturas.assinaturas ?? []);
    blocos.push(el('div', { class: 'alerta alerta--atencao' }, [
      el('strong', { texto: titulo }),
      tr('Esperado {esperado}, cobrado {cobrado}.', 'Expected {esperado}, charged {cobrado}.', { esperado, cobrado }),
      botao(tr('Ver', 'View'), () => irPara('assinaturas'), { classe: 'botao--fantasma botao--mini' }),
    ]));
  }
  for (const z of assinaturas?.alertas.zumbis ?? []) {
    blocos.push(el('div', { class: 'alerta alerta--erro' }, [
      el('strong', { texto: tr('{nome}: cobrança {n} dias atrasada. ', '{nome}: charge is {n} days overdue. ', { nome: z.nome, n: z.atraso_dias }) }),
      tr('Ou você cancelou e esqueceu de desativar, ou o extrato do período não foi importado.', 'The subscription may be canceled or the statement for this period may still need to be imported.'),
      botao(tr('Ver', 'View'), () => irPara('assinaturas'), { classe: 'botao--fantasma botao--mini' }),
    ]));
  }
  for (const o of orcamento?.estourados ?? []) {
    blocos.push(el('div', { class: 'alerta alerta--erro' }, [
      el('strong', { texto: tr('Orçamento de {nome} estourado em {v}. ', 'The budget for {nome} is {v} over the limit. ', { nome: categoriaDoOrcamento(o), v: F.brl(Math.abs(o.restante_centavos)) }) }),
      `Gasto ${F.brl(-o.gasto_centavos)} de ${F.brl(o.disponivel_centavos)}.`,
      botao(tr('Ver', 'View'), () => irPara('orcamentos'), { classe: 'botao--fantasma botao--mini' }),
    ]));
  }
  for (const o of orcamento?.acelerados ?? []) {
    blocos.push(el('div', { class: 'alerta alerta--atencao' }, [
      el('strong', { texto: tr('{nome} está acelerado: ', '{nome} is ahead of its budget pace: ', { nome: categoriaDoOrcamento(o) }) }),
      tr('{gasto} do orçamento com ', '{gasto} of the budget used with ', { gasto: F.percentual(o.gasto_centavos, o.disponivel_centavos) })
      + tr('{tempo} do mês decorrido. Faltam {dias} dias.', '{tempo} of the month elapsed. {dias} days remain.', { tempo: F.percentual(orcamento.fracao_do_mes, 1), dias: orcamento.dias_restantes }),
      botao(tr('Ver', 'View'), () => irPara('orcamentos'), { classe: 'botao--fantasma botao--mini' }),
    ]));
  }
  if (caixa?.primeiro_mes_negativo) {
    blocos.push(el('div', { class: 'alerta alerta--erro' }, [
      el('strong', { texto: tr('Saldo negativo previsto em {mes}. ', 'Negative balance projected for {mes}. ', { mes: F.mesExtenso(caixa.primeiro_mes_negativo) }) }),
      tr('No pior mês da projeção o saldo chega a {saldo}.', 'The lowest projected balance is {saldo}.', { saldo: F.brl(caixa.menor_saldo_centavos) }),
      botao(tr('Ver fluxo', 'View cash flow'), () => irPara('fluxo'), { classe: 'botao--fantasma botao--mini' }),
    ]));
  }
  if (caixa?.atrasado_centavos) {
    blocos.push(el('div', { class: 'alerta alerta--erro' }, [
      el('strong', { texto: tr('{total} em faturas vencidas e não pagas. ', '{total} in overdue unpaid statements. ', { total: F.brl(caixa.atrasado_centavos) }) }),
      `${caixa.faturas_vencidas.length} fatura(s).`,
      botao(tr('Ver faturas', 'View statements'), () => irPara('faturas'), { classe: 'botao--fantasma botao--mini' }),
    ]));
  }
  return blocos;
}

function montarAlertas(t) {
  const lista = [];
  if (t.sem_categoria > 0) {
    lista.push(el('div', { class: 'alerta alerta--atencao' }, [
      el('strong', { texto: tr('{n} lançamento(s) sem categoria. ', '{n} uncategorized transactions. ', { n: t.sem_categoria }) }),
      tr('Relatórios por categoria ficam incompletos até você classificá-los.', 'Categorize these transactions to complete the category reports.'),
      botao(tr('Ver', 'View'), () => irPara('transacoes/sem-categoria'), { classe: 'botao--fantasma botao--mini' }),
    ]));
  }
  if (t.resultado < 0) {
    lista.push(el('div', { class: 'alerta alerta--erro' }, [
      el('strong', { texto: tr('Resultado negativo no mês: {valor}. ', 'Negative net cash flow this month: {valor}. ', { valor: F.brl(t.resultado) }) }),
      tr('As saídas superaram as entradas neste período.', 'Outflows exceeded inflows in this period.'),
    ]));
  }
  return lista;
}

async function seriePorMes(n) {
  const hoje = F.mesAtual();
  const meses = Array.from({ length: n }, (_, i) => F.somarMesesNoMes(hoje, -(n - 1 - i)));
  const dados = await Promise.all(meses.map((m) =>
    api('/api/transacoes/totais', { query: { mes: m, regime: estado.regime } }).then((t) => ({ mes: m, ...t }))));
  return dados;
}

/**
 * As maiores saídas do mês, por categoria.
 *
 * Guarda os LANÇAMENTOS de cada grupo, e não só o total. A tela já baixou
 * todos eles para somar; jogá-los fora e ir buscar de novo ao abrir o
 * detalhe seria uma segunda consulta com um segundo filtro escrito à mão —
 * isto é, uma segunda chance de o detalhe discordar do total que ele explica.
 */
async function topCategorias(mes) {
  const r = await api('/api/transacoes', {
    query: { mes, regime: estado.regime, apenas_resultado: '1', sentido: 'saida', limite: 2000 },
  });
  const mapa = new Map();
  for (const t of r.linhas) {
    const nome = nomeCategoria(t.categoria_id, t.categoria_nome ?? tr('Sem categoria', 'Uncategorized'));
    const atual = mapa.get(nome) ?? { categoria: nome, total: 0, quantidade: 0, linhas: [] };
    atual.total += Math.abs(t.valor_centavos);
    atual.quantidade += 1;
    atual.linhas.push(t);
    mapa.set(nome, atual);
  }
  return [...mapa.values()].sort((a, b) => b.total - a.total).slice(0, 8);
}

// ---------------------------------------------------------------------------
// Detalhamento de linha agregada — "quem recebeu isto?"
//
// Toda tabela que mostra um TOTAL agregado esconde a mesma pergunta: quais
// lançamentos somaram esse número, e para quem foram. As duas funções abaixo
// respondem em dois níveis — o cartão do cursor dá a resposta curta (as cinco
// maiores contrapartes), o bloco do clique dá a lista inteira e clicável.
// ---------------------------------------------------------------------------

/** Cartão do cursor: as 5 maiores contrapartes e o peso de cada uma. */
function previaDeContrapartes(linhas, { titulo, positivo = false } = {}) {
  const grupos = A.porContraparte(linhas);
  const cabeca = el('div', { class: 'cp__titulo', texto: titulo });
  if (grupos.length === 0) {
    return el('div', {}, [cabeca, el('div', { class: 'cp__rodape', texto: tr('Nenhum lançamento.', 'No transactions.') })]);
  }

  const total = A.somaAbsoluta(linhas);
  const topo = grupos.slice(0, 5);
  const resto = grupos.slice(5);
  const restoTotal = resto.reduce((s, g) => s + g.total, 0);

  return el('div', {}, [
    cabeca,
    ...topo.map((g) => el('div', { class: 'cp__linha' }, [
      el('span', { class: 'cp__nome', texto: g.nome, title: g.nome }),
      el('span', { class: 'cp__valor', texto: `${F.brl(g.total)} · ${F.percentual(g.total, total)}` }),
      el('span', { class: `cp__barra ${positivo ? 'cp__barra--pos' : ''}`.trim() }, [
        el('i', { estilo: { width: `${(g.total / topo[0].total) * 100}%` } }),
      ]),
    ])),
    el('div', {
      class: 'cp__rodape',
      texto: resto.length
        ? tr('+ {n} outra(s) · {valor}. Clique para ver os {total} lançamentos.', '+ {n} others · {valor}. View all {total} transactions.', { n: resto.length, valor: F.brl(restoTotal), total: linhas.length })
        : tr('{n} lançamento(s). Clique para ver todos.', '{n} transactions. View all.', { n: linhas.length }),
    }),
  ]);
}

/** Bloco do clique: todo lançamento que compõe a linha, do maior ao menor. */
function detalheDeLancamentos(linhas, { esperadoCentavos = null, esperadoQuantidade = null } = {}) {
  const problemas = A.conferir({ esperadoCentavos, esperadoQuantidade }, linhas);
  const grupos = A.porContraparte(linhas);
  const ordenadas = [...linhas].sort((a, b) => Math.abs(b.valor_centavos) - Math.abs(a.valor_centavos));

  return el('div', {}, [
    el('div', { class: 'detalhe__resumo' }, [
      el('span', {}, [tr('{n} lançamento(s) · ', '{n} transactions · ', { n: linhas.length }), el('strong', { texto: F.brl(A.somaAbsoluta(linhas)) })]),
      el('span', {}, [`${grupos.length} contraparte(s)`]),
      grupos[0] ? el('span', {}, ['maior: ', el('strong', { texto: `${grupos[0].nome} — ${F.brl(grupos[0].total)}` })]) : null,
    ]),
    // O aviso é a razão de `conferir` existir: agregado e lista são DUAS
    // consultas, e se um dia discordarem a tela diz, em vez de exibir uma
    // lista plausível que não explica o total ao lado dela.
    ...problemas.map((p) => el('p', { class: 'detalhe__aviso', texto: tr('⚠ Detalhe divergente: {problema}.', '⚠ Transaction details do not match: {problema}.', { problema: p }) })),
    tabela([
      { titulo: tr('Data', 'Date'), render: (t) => F.data(estado.regime === 'caixa' ? (t.data_caixa ?? t.data) : t.data) },
      { titulo: tr('Para quem', 'Payee'), render: (t) => A.paraQuem(t) },
      { titulo: tr('Descrição', 'Description'), render: (t) => t.descricao },
      { titulo: tr('Conta', 'Account'), chave: 'conta_nome' },
      { titulo: tr('Categoria', 'Category'), render: (t) => nomeCategoria(t.categoria_id, t.categoria_nome ?? '—') },
      { titulo: tr('Valor', 'Amount'), num: true, render: (t) => el('span', { class: F.classeValor(t.valor_centavos), texto: F.moeda(t.valor_centavos, moedaDaLinha(t)) }) },
    ], ordenadas, { aoClicarLinha: (t) => formularioTransacao(t), vazio: tr('Nenhum lançamento no recorte.', 'No transactions match these filters.') }),
  ]);
}

/**
 * Busca os lançamentos que compõem uma linha agregada de relatório.
 *
 * `exata` decide se as subcategorias entram, e não é detalhe: o relatório
 * `por_categoria` soma as filhas dentro do pai (então incluir CASA com a
 * linha), enquanto `receita_para_categoria` agrupa por `categoria_id` cru
 * (então incluir traria lançamentos que aquela linha não conta).
 */
async function lancamentosDaLinha({ categoriaId = null, exata = false, sentido, de, ate, contaId = '' }) {
  const r = await api('/api/transacoes', {
    query: {
      de,
      ate,
      regime: estado.regime,
      conta_id: contaId || undefined,
      categoria_id: categoriaId ?? undefined,
      sem_categoria: categoriaId === null || categoriaId === undefined ? '1' : undefined,
      categoria_exata: exata ? '1' : undefined,
      apenas_resultado: '1',
      sentido,
      limite: 2000,
      ordenar_por: 'valor',
      ordem: sentido === 'entrada' ? 'desc' : 'asc',
    },
  });
  return r.linhas;
}

// ===========================================================================
// TRANSAÇÕES
// ===========================================================================

const filtro = {
  conta_id: '', categoria_id: '', de: '', ate: '', busca: '', sentido: '',
  conciliado: '', sem_categoria: false, origem: '', ordenar_por: 'data', ordem: 'desc',
};

let cache = { linhas: [], total: 0, carregadas: 0, totais: null };
const PAGINA = 400;
const selecionadas = new Set();

/**
 * A tela de Movimento, com três vistas.
 *
 * Lançamentos, Faturas e Importar respondem à mesma pergunta — "o que entrou e
 * saiu, e como isso chegou aqui" — e viviam em três abas. Fatura é o
 * lançamento visto pelo cartão; importar é como o lançamento entra. Separá-las
 * obrigava a decorar em qual aba mora cada metade do mesmo assunto.
 *
 * A vista vem do primeiro argumento da rota (`#/transacoes/faturas`), e os
 * argumentos que já existiam (`conta`, `sem-categoria`, `mes`, `busca`)
 * continuam valendo porque nenhum deles colide com os nomes das vistas.
 */
const VISTAS_MOVIMENTO = [
  { valor: 'lancamentos', get rotulo() { return tr('Lançamentos', 'Transactions'); } },
  { valor: 'faturas', get rotulo() { return tr('Faturas', 'Card statements'); } },
  { valor: 'importar', get rotulo() { return tr('Importar', 'Import'); } },
];

TELAS.transacoes = {
  get titulo() { return tr('Extrato', 'Activity'); },
  tecla: 'L',
  icone: 'transacoes',
  get dica() { return tr('Lançamentos, faturas do cartão e importação', 'Transactions, card statements, and imports'); },
  novo: () => formularioTransacao(null),

  async render(args) {
    if (args[0] === 'conferir') return renderConferir();
    const vista = VISTAS_MOVIMENTO.some((v) => v.valor === args[0]) ? args[0] : 'lancamentos';
    if (vista !== 'lancamentos') return movimentoEmOutraVista(vista, args.slice(1));
    return TELAS.transacoes.lancamentos(args);
  },

  /** A lista nova da parte 3 do redesenho (`lancamentos.js`). */
  lancamentos: (args) => renderLancamentos(args),

  /**
   * LIMPEZA: a tabela virtual de Movimento, substituída por `lancamentos.js`.
   * Nenhuma rota chega aqui; sai na etapa de limpeza do redesenho.
   */
  async lancamentosAntigo(args) {
    // Atalhos do Resumo: filtro limpo com o intervalo completo do período.
    const atalho = filtroDeAtalho(args);
    if (atalho) { Object.assign(filtro, atalho); delete filtro.mes; args = []; }
    if (args[0] === 'conta' && args[1]) filtro.conta_id = args[1];
    if (args[0] === 'sem-categoria') { filtro.sem_categoria = true; filtro.conta_id = ''; }
    if (args[0] === 'mes' && args[1]) { filtro.de = `${args[1]}-01`; filtro.ate = ''; filtro.mes = args[1]; }
    if (args[0] === 'busca' && args[1]) filtro.busca = decodeURIComponent(args[1]);
    if (args[0] === 'categoria' && args[1]) { filtro.categoria_id = args[1]; filtro.sem_categoria = false; }

    selecionadas.clear();
    const raiz = el('div', {});
    raiz.appendChild(cabecalhoDeTela(tr('Movimento', 'Activity'), tr('Filtro composto, busca full-text e edição em lote', 'Combined filters, full-text search, and bulk editing'),
      el('div', { class: 'cab__acoes' }, [
        seletorDeRegime(),
        botao('Novo  (N)', () => formularioTransacao(null), { classe: 'botao--forte' }),
      ])));
    raiz.appendChild(abasDoMovimento('lancamentos'));

    const areaResumo = el('div', { class: 'kpis' });
    raiz.appendChild(areaResumo);

    const areaFiltro = el('div', {});
    const areaTotais = el('div', {});
    const areaTabela = el('div', {});
    const areaLote = el('div', { class: 'barra-lote oculto' });

    raiz.appendChild(secao(tr('Filtro', 'Filter'), areaFiltro));
    raiz.appendChild(secao(tr('Totais do filtro', 'Filtered totals'), areaTotais, {
      nota: tr('Transferências e pagamentos de fatura estão excluídos destes totais.', 'These totals exclude transfers and card payments.'),
    }));
    raiz.appendChild(secao(tr('Lançamentos', 'Transactions'), [areaLote, areaTabela]));

    areaFiltro.appendChild(montarFiltro(async () => { await recarregar(); }));

    async function recarregar() {
      const r = await api('/api/transacoes', { query: consultaAtual(0) });
      cache = { linhas: r.linhas, total: r.total, carregadas: r.linhas.length, totais: r.totais };
      desenharTotais();
      desenharTabela();
    }

    function consultaAtual(deslocamento) {
      return {
        ...filtro,
        sem_categoria: filtro.sem_categoria ? '1' : '',
        regime: estado.regime,
        limite: PAGINA,
        deslocamento,
      };
    }

    // Os totais do filtro sobem para o topo da tela como cartões, no mesmo
    // vocabulário do painel: eles são a resposta da pergunta que o filtro faz,
    // e liam-se como rodapé quando ficavam numa pauta no meio da página.
    function desenharTotais() {
      const t = cache.totais ?? {};
      areaResumo.replaceChildren(
        kpi({
          rotulo: tr('Entradas no filtro', 'Filtered inflows'), centavos: t.entradas ?? 0, formatar: (v) => F.brl(v),
          icone: 'seta_baixo', tom: 'pos',
        }),
        kpi({
          rotulo: tr('Saídas no filtro', 'Filtered outflows'), centavos: t.saidas ?? 0, formatar: (v) => F.brl(v),
          icone: 'seta_cima', tom: 'neg',
        }),
        kpi({
          rotulo: tr('Resultado', 'Net cash flow'), centavos: t.resultado ?? 0, formatar: (v) => F.brl(v),
          icone: 'alvo', tom: (t.resultado ?? 0) < 0 ? 'aten' : 'info',
          nota: tr('{n} lançamento(s)', '{n} transactions', { n: t.quantidade ?? 0 }),
        }),
        kpi({
          rotulo: tr('Precisam de atenção', 'Need attention'), texto: String((t.sem_categoria ?? 0) + (t.nao_conciliadas ?? 0)),
          icone: 'sino', tom: (t.sem_categoria ?? 0) > 0 ? 'aten' : 'marca',
          nota: tr('{semCategoria} sem categoria · {naoConciliadas} não conciliados', '{semCategoria} uncategorized · {naoConciliadas} unreconciled', { semCategoria: t.sem_categoria ?? 0, naoConciliadas: t.nao_conciliadas ?? 0 }),
        }),
      );
      areaTotais.replaceChildren(pauta([
        linha(tr('Lançamentos', 'Transactions'), String(t.quantidade ?? 0)),
        linha(tr('Entradas', 'Inflows'), F.brl(t.entradas), 'v-pos'),
        linha(tr('Saídas', 'Outflows'), F.brl(t.saidas), 'v-neg'),
        linha(tr('Resultado', 'Net cash flow'), F.brl(t.resultado), `destaque ${F.classeValor(t.resultado)}`),
        linha(tr('Sem categoria', 'Uncategorized'), String(t.sem_categoria ?? 0)),
        linha(tr('Não conciliados', 'Unreconciled'), String(t.nao_conciliadas ?? 0)),
      ]));
    }

    function desenharTabela() {
      if (cache.total === 0) {
        areaTabela.replaceChildren(vazio(
          tr('Nenhum lançamento com este filtro', 'No transactions match this filter'),
          tr('Ajuste o filtro acima, ou registre o primeiro lançamento.', 'Change the filter or add your first transaction.'),
          botao(tr('Novo lançamento', 'New transaction'), () => formularioTransacao(null), { classe: 'botao--forte' }),
        ));
        return;
      }

      const cabecalho = el('div', { class: 'lv__cabecalho' }, [
        el('span', { class: 'lv__c-sel' }, [caixaTodas()]),
        colunaOrdenavel(tr('Data', 'Date'), 'data'),
        colunaOrdenavel(tr('Descrição', 'Description'), 'descricao'),
        colunaOrdenavel(tr('Categoria', 'Category'), 'categoria'),
        colunaOrdenavel(tr('Conta', 'Account'), 'conta'),
        el('span', { class: 'lv__c-metodo', texto: tr('Método', 'Method') }),
        colunaOrdenavel(tr('Valor', 'Amount'), 'valor', true),
      ]);

      const lista = listaVirtual({
        total: cache.total,
        altura: Math.min(640, Math.max(320, window.innerHeight - 420)),
        aoPedirFaixa: (inicio, fim) => {
          if (fim > cache.carregadas && cache.carregadas < cache.total) carregarMais();
          return cache.linhas.slice(inicio, fim);
        },
        renderLinha: (t, i) => (t ? linhaTransacao(t) : el('div', { class: 'lv__linha lv__linha--carregando', texto: '…' })),
      });

      areaTabela.replaceChildren(
        cabecalho,
        lista.no,
        el('p', { class: 'lv__rodape', texto: tr('{total} lançamento(s) · {carregadas} carregado(s)', '{total} transactions · {carregadas} loaded', { total: cache.total, carregadas: cache.carregadas }) }),
      );

      let carregando = false;
      async function carregarMais() {
        if (carregando) return;
        carregando = true;
        try {
          const r = await api('/api/transacoes', { query: consultaAtual(cache.carregadas) });
          cache.linhas.push(...r.linhas);
          cache.carregadas += r.linhas.length;
          lista.redesenhar();
        } finally {
          carregando = false;
        }
      }
    }

    function colunaOrdenavel(rotulo, chave, num = false) {
      const ativo = filtro.ordenar_por === chave;
      const seta = ativo ? (filtro.ordem === 'asc' ? ' ▲' : ' ▼') : '';
      return el('button', {
        type: 'button',
        class: `lv__c-${chave} ordenavel ${ativo ? 'ativo' : ''} ${num ? 'num' : ''}`.trim(),
        texto: rotulo + seta,
        onclick: async () => {
          if (filtro.ordenar_por === chave) filtro.ordem = filtro.ordem === 'asc' ? 'desc' : 'asc';
          else { filtro.ordenar_por = chave; filtro.ordem = 'desc'; }
          await recarregar();
        },
      });
    }

    function caixaTodas() {
      const c = el('input', { type: 'checkbox', class: 'caixa', title: tr('Selecionar as carregadas', 'Select loaded transactions') });
      c.addEventListener('change', () => {
        selecionadas.clear();
        if (c.checked) for (const t of cache.linhas) selecionadas.add(t.transacao_id);
        atualizarLote();
        desenharTabela();
      });
      return c;
    }

    function linhaTransacao(t) {
      const sel = el('input', { type: 'checkbox', class: 'caixa' });
      sel.checked = selecionadas.has(t.transacao_id);
      sel.addEventListener('click', (e) => e.stopPropagation());
      sel.addEventListener('change', () => {
        if (sel.checked) selecionadas.add(t.transacao_id);
        else selecionadas.delete(t.transacao_id);
        atualizarLote();
      });

      const dataMostrada = estado.regime === 'caixa' ? (t.data_caixa ?? t.data) : t.data;

      /**
       * ⚠️ A linha é ALVO DO RETÍCULO, e o rótulo carrega a contraparte, a
       * categoria e o valor exato. É o uso que mais rende neste app: numa
       * lista de milhares, ler os três sem desviar o olho da posição é a
       * diferença entre varrer e conferir.
       *
       * ⚠️ Ele SUBSTITUI o `title` de "No extrato: …" — não convive. Dois
       * balões sobre a mesma linha, um do navegador e um nosso, é a mesma
       * informação em dois lugares, e o `title` nativo aparece com um segundo
       * de atraso justamente quando o retículo já respondeu.
       */
      const naOrigem = t.descricao_original !== t.descricao ? tr(' · extrato: {descricao}', ' · statement: {descricao}', { descricao: t.descricao_original }) : '';
      const linhaNo = el('div', {
        class: `lv__linha ${t.conta_no_resultado === 0 ? 'lv__linha--transferencia' : ''}`.trim(),
        onclick: () => formularioTransacao(t),
      }, [
        el('span', { class: 'lv__c-sel' }, [sel]),
        el('span', { class: 'lv__c-data', texto: F.data(dataMostrada) }),
        el('span', { class: 'lv__c-descricao' }, [
          el('span', { texto: t.descricao }),
          t.conta_no_resultado === 0 ? marca('transf.', 'neutra') : null,
          t.parcela_total ? marca(`${t.parcela_numero}/${t.parcela_total}`, 'neutra') : null,
          t.conciliado ? marca('✓', 'ok') : null,
          ...(t.tags ?? []).map((tg) => marca(tg.nome)),
        ]),
        el('span', { class: 'lv__c-categoria', texto: nomeCategoria(t.categoria_id, t.categoria_nome ?? '—') }),
        el('span', { class: 'lv__c-conta', texto: t.conta_nome }),
        el('span', { class: 'lv__c-metodo', texto: t.metodo ?? '—' }),
        el('span', { class: `lv__c-valor num ${F.classeValor(t.valor_centavos)}`, texto: F.moeda(t.valor_centavos, moedaDaLinha(t)) }),
      ]);

      return alvoDoReticulo(
        linhaNo,
        `${t.conta_nome} · ${nomeCategoria(t.categoria_id, t.categoria_nome ?? tr('sem categoria', 'uncategorized'))}${naOrigem}`,
        F.moeda(t.valor_centavos, moedaDaLinha(t)),
      );
    }

    function atualizarLote() {
      areaLote.classList.toggle('oculto', selecionadas.size === 0);
      if (selecionadas.size === 0) return;
      areaLote.replaceChildren(
        el('span', { class: 'barra-lote__texto', texto: tr('{n} selecionado(s)', '{n} selected', { n: F.inteiro(selecionadas.size) }) }),
        botao(tr('Categorizar', 'Categorize'), () => loteCategorizar(recarregar), { classe: 'botao--mini' }),
        botao(tr('Conciliar', 'Reconcile'), () => loteMudar({ conciliado: 1 }, recarregar), { classe: 'botao--mini' }),
        botao(tr('Desconciliar', 'Unreconcile'), () => loteMudar({ conciliado: 0 }, recarregar), { classe: 'botao--mini' }),
        botao(tr('Limpar seleção', 'Clear selection'), () => { selecionadas.clear(); atualizarLote(); desenharTabela(); }, { classe: 'botao--fantasma botao--mini' }),
      );
    }

    await recarregar();
    return raiz;
  },
};

/** LIMPEZA: só a tabela antiga usa; a área nova usa `abasDeLancamentos`. */
function abasDoMovimento(atual) {
  return el('div', { class: 'abas' }, [
    segmentado(VISTAS_MOVIMENTO, atual, (v) => irPara(v === 'lancamentos' ? 'transacoes' : `transacoes/${v}`),
      { aria: tr('Vista do movimento', 'Activity view') }),
  ]);
}

/**
 * Faturas e Importar, desenhadas dentro de Movimento.
 *
 * As duas continuam telas completas em `TELAS.faturas` e `TELAS.importar` — o
 * que muda é quem as hospeda. Reescrevê-las como funções de vista custaria
 * ~500 linhas de recorte para chegar ao mesmo pixel.
 */
async function movimentoEmOutraVista(vista, args) {
  const tela = vista === 'faturas' ? TELAS.faturas : TELAS.importar;
  const { no, acoes, subtitulo } = await comoVista(tela, args);
  return el('div', { class: `lancamentos lancamentos--${vista}` }, [
    el('div', { class: 'lancamentos__topo' }, [
      el('h1', { class: 'lancamentos__titulo', texto: tr('Lançamentos', 'Transactions') }),
      acoes ? el('div', { class: 'lancamentos__acoes' }, [acoes]) : null,
    ]),
    abasDeLancamentos(vista, { pendentes: estado.pendentesConferir }),
    subtitulo ? el('p', { class: 'texto-suave lancamentos__subtitulo', texto: subtitulo }) : null,
    el('div', { class: 'lancamentos__hospedada' }, [no]),
  ]);
}

function montarFiltro(aoMudar) {
  const form = el('div', { class: 'filtro' });

  const aplicar = () => {
    filtro.conta_id = val(form, 'conta_id');
    filtro.categoria_id = val(form, 'categoria_id');
    filtro.de = val(form, 'de');
    filtro.ate = val(form, 'ate');
    filtro.busca = val(form, 'busca');
    filtro.sentido = val(form, 'sentido');
    filtro.conciliado = val(form, 'conciliado');
    filtro.origem = val(form, 'origem');
    filtro.sem_categoria = q(form, 'sem_categoria').checked;
    delete filtro.mes;
    aoMudar();
  };

  const buscaInput = texto('busca', filtro.busca, { placeholder: tr('buscar em descrição, contraparte, observação…', 'Search descriptions, payees, or notes…') });
  let debounce;
  buscaInput.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(aplicar, 220);
  });

  form.append(
    campo('Busca  (/)', buscaInput),
    campo(tr('Conta', 'Account'), selecao('conta_id', opcoesConta({ incluirVazio: true }), filtro.conta_id, { onchange: aplicar })),
    campo(tr('Categoria', 'Category'), selecao('categoria_id', [{ valor: '', rotulo: tr('— todas —', '— all —') }, ...opcoesCategoria({ incluirVazio: false })], filtro.categoria_id, { onchange: aplicar })),
    campo(tr('De', 'From'), dataInput('de', filtro.de, { onchange: aplicar })),
    campo(tr('Até', 'To'), dataInput('ate', filtro.ate, { onchange: aplicar })),
    campo(tr('Sentido', 'Direction'), selecao('sentido', [
      { valor: '', rotulo: tr('— ambos —', '— both —') }, { valor: 'saida', rotulo: tr('Saídas', 'Outflows') }, { valor: 'entrada', rotulo: tr('Entradas', 'Inflows') },
    ], filtro.sentido, { onchange: aplicar })),
    campo(tr('Conciliação', 'Reconciliation'), selecao('conciliado', [
      { valor: '', rotulo: tr('— todos —', '— all —') }, { valor: '1', rotulo: tr('Conciliados', 'Reconciled') }, { valor: '0', rotulo: tr('Não conciliados', 'Unreconciled') },
    ], filtro.conciliado, { onchange: aplicar })),
    campo(tr('Origem', 'Source'), selecao('origem', [
      { valor: '', rotulo: tr('— todas —', '— all —') },
      ...['manual', 'ofx', 'csv_conta', 'csv_fatura', 'pdf_fatura', 'recorrencia'].map((o) => ({ valor: o, rotulo: o })),
    ], filtro.origem, { onchange: aplicar })),
    el('div', { class: 'filtro__acoes' }, [
      caixa('sem_categoria', filtro.sem_categoria, tr('Só sem categoria', 'Uncategorized only')),
      botao(tr('Limpar', 'Clear'), () => {
        Object.assign(filtro, { conta_id: '', categoria_id: '', de: '', ate: '', busca: '', sentido: '', conciliado: '', origem: '', sem_categoria: false });
        aoMudar();
        navegar(rotaAtual(), { forcar: true });
      }, { classe: 'botao--fantasma botao--mini' }),
    ]),
  );

  q(form, 'sem_categoria').addEventListener('change', aplicar);
  return form;
}

/** Edição em lote; a lista nova passa o próprio conjunto de selecionados. */
export async function loteMudar(mudancas, recarregar, ids = selecionadas) {
  await api('/api/transacoes/lote', { metodo: 'POST', corpo: { ids: [...ids], mudancas } });
  aviso(tr('{n} lançamento(s) atualizado(s).', '{n} transactions updated.', { n: F.inteiro(ids.size) }));
  ids.clear();
  await recarregar();
}

export function loteCategorizar(recarregar, ids = selecionadas) {
  const sel = selecao('categoria_id', opcoesCategoria(), '');
  modal(tr('Categorizar em lote', 'Bulk categorize'), campo(tr('Categoria', 'Category'), sel, { dica: tr('{n} lançamento(s) serão alterados.', '{n} transactions will be updated.', { n: F.inteiro(ids.size) }) }), {
    acoes: [
      botao(tr('Cancelar', 'Cancel'), fecharModal, { classe: 'botao--fantasma' }),
      botao(tr('Aplicar', 'Apply'), async () => {
        const id = sel.value ? Number(sel.value) : null;
        fecharModal();
        await loteMudar({ categoria_id: id }, recarregar, ids);
      }, { classe: 'botao--forte' }),
    ],
    largura: '30rem',
  });
}

// ---------------------------------------------------------------------------
// Formulário de lançamento
// ---------------------------------------------------------------------------

/** A folha do +, para criar e editar. Mantém o nome para os consumidores antigos. */
export const formularioTransacao = abrirLancamento;

/**
 * Divide em N vezes um lançamento que JÁ foi registrado à vista.
 *
 * É o conserto do caso comum: a compra foi lançada, e só depois veio a lembrança
 * de que ela tinha sido dividida no crédito. O lançamento original some e no
 * lugar dele entram as N parcelas — o servidor faz as duas coisas na mesma
 * transação, para não existir instante em que a compra esteja contada duas
 * vezes nem em que ela tenha desaparecido.
 */
export function formularioParcelarLancamento(t) {
  const enviar = criarEnvioIdempotente(api, `/api/transacoes/${t.transacao_id}/parcelar`);
  const corpo = el('div', { class: 'formulario' });
  const previa = el('p', { class: 'campo__dica' });

  corpo.append(
    el('p', { class: 'modal__texto', texto:
      tr('{valor} passa a ser o TOTAL de "{descricao}", e {data} vira a competência da primeira parcela. O lançamento à vista é substituído pelas parcelas.',
        '{valor} becomes the total for "{descricao}", with the first installment on {data}. The installments replace the original transaction.',
        { valor: F.moeda(t.valor_centavos, moedaDaLinha(t)), descricao: t.descricao, data: F.data(t.data) }) }),
    campo(tr('Dividido em quantas vezes?', 'How many installments?'), texto('numero_parcelas', '2', { inputmode: 'numeric', autocomplete: 'off' })),
    previa,
  );

  const verParcelas = () => {
    const n = Number(val(corpo, 'numero_parcelas'));
    if (!Number.isInteger(n) || n < 2 || n > 99) {
      previa.textContent = tr('Informe um inteiro entre 2 e 99.', 'Enter a whole number from 2 to 99.');
      return;
    }
    const partes = F.ratear(t.valor_centavos, n);
    const base = partes[0];
    const iguais = partes.filter((p) => p === base).length;
    const quanto = iguais === n
      ? tr('{n}× de {valor}', '{n} × {valor}', { n, valor: F.moeda(Math.abs(base), moedaDaLinha(t)) })
      : tr('{n}× de {base} e {resto}× de {ultima}', '{n} × {base} and {resto} × {ultima}', { n: iguais, base: F.moeda(Math.abs(base), moedaDaLinha(t)), resto: n - iguais, ultima: F.moeda(Math.abs(partes[n - 1]), moedaDaLinha(t)) });
    const mesInicial = t.data.slice(0, 7);
    previa.textContent = tr('{quanto}, de {de} a {ate}. A soma fecha exata em {total}.',
      '{quanto}, from {de} to {ate}. Total: {total}.', {
        quanto, de: F.mesCurto(mesInicial), ate: F.mesCurto(F.somarMesesNoMes(mesInicial, n - 1)),
        total: F.moeda(t.valor_centavos, moedaDaLinha(t)),
      });
  };
  verParcelas();
  q(corpo, 'numero_parcelas').addEventListener('input', verParcelas);

  const salvar = async () => {
    const n = Number(val(corpo, 'numero_parcelas'));
    const p = await enviar(() => ({ numero_parcelas: n }));
    fecharModal();
    aviso(tr('Dividido em {n} parcelas, somando {valor}.', 'Split into {n} installments totaling {valor}.', { n: p.parcelas.length, valor: F.moeda(p.soma_parcelas, moedaDaLinha(t)) }));
    await atualizar();
  };

  const m = modal(tr('Parcelar lançamento', 'Split transaction into installments'), corpo, {
    acoes: [
      botao(tr('Cancelar', 'Cancel'), fecharModal, { classe: 'botao--fantasma' }),
      botao(tr('Parcelar', 'Split into installments'), salvar, { classe: 'botao--forte' }),
    ],
  });
  m.corpo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); salvar().catch((err) => aviso(err.message, 'erro')); }
  });
}

// ===========================================================================
// CONTAS
// ===========================================================================

TELAS.contas = {
  get titulo() { return tr('Contas e cartões', 'Accounts and cards'); },
  tecla: 'C',
  async render() {
    const raiz = el('div', {});
    raiz.appendChild(cabecalhoDeTela(tr('Contas e cartões', 'Accounts and cards'), tr('Onde o dinheiro está', 'Where you keep your money'),
      botao(tr('Nova conta', 'Add account'), () => formularioConta(null), { classe: 'botao--forte' })));

    const ativas = estado.contas.filter((c) => !c.arquivada);
    const arquivadas = estado.contas.filter((c) => c.arquivada);

    raiz.appendChild(secao(tr('Ativas', 'Active accounts'), ativas.length === 0
      ? vazio(tr('Nenhuma conta ativa', 'No active accounts'), tr('Cadastre uma conta ou cartão para acompanhar seus saldos e lançamentos.', 'Add an account or card to track your balances and transactions.'),
        botao(tr('Criar primeira conta', 'Add your first account'), () => formularioConta(null), { classe: 'botao--forte' }))
      : tabela([
        { chave: 'nome', titulo: tr('Conta', 'Account') },
        { titulo: tr('Tipo', 'Type'), render: (c) => rotuloTipoConta(c.tipo) },
        { titulo: tr('Saldo inicial', 'Opening balance'), num: true, render: (c) => F.moeda(c.saldo_inicial_centavos, c.moeda ?? 'BRL') },
        { titulo: tr('Saldo atual', 'Current balance'), num: true, render: (c) => el('span', { class: `destaque ${F.classeValor(c.saldo_centavos)}`, texto: F.moeda(c.saldo_centavos, c.moeda ?? 'BRL') }) },
        { chave: 'qtd_transacoes', titulo: tr('Lanç.', 'Transactions'), num: true },
        { titulo: '', render: (c) => el('div', { class: 'acoes-linha' }, [
          botao(tr('Ver', 'View'), () => irPara(`transacoes/conta/${c.conta_id}`), { classe: 'botao--fantasma botao--mini' }),
          botao(tr('Editar', 'Edit'), () => formularioConta(c), { classe: 'botao--fantasma botao--mini' }),
        ]) },
      ], ativas)));

    if (arquivadas.length) {
      raiz.appendChild(secao(tr('Arquivadas', 'Archived accounts'), tabela([
        { chave: 'nome', titulo: tr('Conta', 'Account') },
        { titulo: tr('Saldo', 'Balance'), num: true, render: (c) => F.moeda(c.saldo_centavos, c.moeda ?? 'BRL') },
        { titulo: '', render: (c) => botao(tr('Reativar', 'Restore'), async () => {
          await api(`/api/contas/${c.conta_id}`, { metodo: 'PUT', corpo: { arquivada: 0 } });
          aviso(tr('Conta reativada.', 'Account restored.'));
          await atualizar();
        }, { classe: 'botao--fantasma botao--mini' }) },
      ], arquivadas), { nota: tr('Conta arquivada some das telas mas mantém todo o histórico.', 'Archived accounts are hidden from your dashboard. Their full history is kept.') }));
    }

    return raiz;
  },
};

export function formularioConta(c, tipoInicial = 'conta_corrente') {
  const edicao = !!c;
  const corpo = el('div', { class: 'formulario' });
  const camposCartao = el('div', { class: 'formulario__grupo oculto' });

  const selTipo = selecao('tipo', [
    { valor: 'conta_corrente', rotulo: tr('Conta corrente', 'Checking account') },
    { valor: 'cartao_credito', rotulo: tr('Cartão de crédito', 'Credit card') },
    { valor: 'dinheiro', rotulo: tr('Dinheiro', 'Cash') },
    { valor: 'poupanca', rotulo: tr('Poupança', 'Savings account') },
    { valor: 'investimento', rotulo: tr('Investimento', 'Investment') },
    { valor: 'outro', rotulo: tr('Outro', 'Other') },
  ], c?.tipo ?? tipoInicial);

  const alternar = () => camposCartao.classList.toggle('oculto', selTipo.value !== 'cartao_credito');
  selTipo.addEventListener('change', alternar);

  camposCartao.append(
    campo(tr('Dia do fechamento', 'Statement closing day'), texto('dia_fechamento', c?.dia_fechamento ?? '', { inputmode: 'numeric', placeholder: '20' }), {
      dica: tr('Dia em que a fatura fecha. Compras depois disso caem na fatura seguinte.', 'Purchases made after this day appear on the next statement.'),
    }),
    campo(tr('Dia do vencimento', 'Payment due day'), texto('dia_vencimento', c?.dia_vencimento ?? '', { inputmode: 'numeric', placeholder: '27' })),
    campo(tr('Limite total', 'Credit limit'), numeroInput('limite_total_centavos', c?.limite_total_centavos ? F.paraCampo(c.limite_total_centavos) : '', { placeholder: F.paraCampo(500000) })),
  );

  corpo.append(
    campo(tr('Nome', 'Name'), texto('nome', c?.nome ?? '', { placeholder: tr('Nubank — Conta', 'E.g. Everyday checking') })),
    campo(tr('Tipo', 'Type'), selTipo),
    campo(tr('Instituição', 'Institution'), texto('instituicao', c?.instituicao ?? '', { placeholder: tr('Nubank', 'E.g. your bank') })),
    campo(tr('Saldo inicial', 'Opening balance'), numeroInput('saldo_inicial_centavos', c ? F.paraCampo(c.saldo_inicial_centavos) : F.paraCampo(0)), {
      dica: tr('O saldo na data abaixo. Todo saldo posterior é calculado a partir daqui.', 'The balance on the date below. Later balances are calculated from it.'),
    }),
    campo(tr('Data do saldo inicial', 'Opening balance date'), dataInput('data_saldo_inicial', c?.data_saldo_inicial ?? F.hojeISO())),
    campo(tr('Moeda', 'Currency'), texto('moeda', c?.moeda ?? 'BRL', { maxlength: '3' })),
    camposCartao,
    edicao ? caixa('arquivada', !!c.arquivada, tr('Arquivada', 'Archived')) : null,
  );
  alternar();

  const salvar = async () => {
    const dados = {
      nome: val(corpo, 'nome'),
      tipo: val(corpo, 'tipo'),
      instituicao: val(corpo, 'instituicao'),
      saldo_inicial_centavos: lerValor(corpo, 'saldo_inicial_centavos', { obrigatorio: false }) ?? 0,
      data_saldo_inicial: val(corpo, 'data_saldo_inicial'),
      moeda: val(corpo, 'moeda') || 'BRL',
      arquivada: edicao && q(corpo, 'arquivada')?.checked ? 1 : 0,
    };
    if (dados.tipo === 'cartao_credito') {
      dados.dia_fechamento = Number(val(corpo, 'dia_fechamento'));
      dados.dia_vencimento = Number(val(corpo, 'dia_vencimento'));
      const lim = val(corpo, 'limite_total_centavos');
      dados.limite_total_centavos = lim ? F.paraCentavos(lim) : null;
    }
    if (edicao) await api(`/api/contas/${c.conta_id}`, { metodo: 'PUT', corpo: dados });
    else await api('/api/contas', { metodo: 'POST', corpo: dados });
    fecharModal();
    aviso(edicao ? tr('Conta atualizada.', 'Account updated.') : tr('Conta criada.', 'Account added.'));
    await atualizar();
  };

  modal(edicao ? tr('Editar conta', 'Edit account') : tr('Nova conta', 'Add account'), corpo, {
    acoes: [
      edicao && c.qtd_transacoes === 0 ? botao(tr('Excluir', 'Delete'), async () => {
        const ok = await confirmar(tr('Excluir conta', 'Delete account'), tr('A conta "{nome}" será removida. Ela não tem lançamentos.', 'Delete "{nome}"? The account has no transactions.', { nome: c.nome }), { rotuloConfirmar: tr('Excluir', 'Delete'), perigo: true });
        if (!ok) return;
        await api(`/api/contas/${c.conta_id}`, { metodo: 'DELETE' });
        fecharModal();
        aviso(tr('Conta excluída.', 'Account deleted.'));
        await atualizar();
      }, { classe: 'botao--perigo' }) : null,
      botao(tr('Cancelar', 'Cancel'), fecharModal, { classe: 'botao--fantasma' }),
      botao(tr('Salvar', 'Save'), salvar, { classe: 'botao--forte' }),
    ].filter(Boolean),
  });
}

function rotuloTipoConta(tipo) {
  return {
    conta_corrente: tr('Conta corrente', 'Checking account'), cartao_credito: tr('Cartão de crédito', 'Credit card'), dinheiro: tr('Dinheiro', 'Cash'),
    investimento: tr('Investimento', 'Investment'), poupanca: tr('Poupança', 'Savings account'), outro: tr('Outro', 'Other'),
  }[tipo] ?? tipo;
}


// ===========================================================================
// CATEGORIAS
// ===========================================================================

/**
 * Categorias.
 *
 * A tela anterior mostrava as 62 categorias em quatro blocos de cartõezinhos
 * iguais, com uma contagem de lançamentos como único número. Era confusa por
 * três motivos, e os três foram atacados:
 *
 *   1. **tudo tinha o mesmo peso.** "Moradia", que leva 40% do salário, e
 *      "Doações", que teve um lançamento em março, ocupavam o mesmo espaço.
 *      Agora a lista é ordenada por DINHEIRO e cada linha tem barra de
 *      participação — a tela passa a responder "para onde vai o meu dinheiro",
 *      que é a pergunta que se faz olhando categorias;
 *   2. **não havia dinheiro nenhum na tela**, só contagem. Contar lançamentos
 *      não distingue 12 cafés de 12 aluguéis;
 *   3. **os quatro tipos apareciam juntos**, incluindo "Transferências
 *      (sistema)", que não é escolha de ninguém. Agora são vistas separadas, e
 *      as de sistema ficam na última.
 */
const TIPOS_CATEGORIA = [
  { valor: 'despesa', get rotulo() { return tr('Despesas', 'Expenses'); } },
  { valor: 'receita', get rotulo() { return tr('Receitas', 'Income'); } },
  { valor: 'sistema', get rotulo() { return tr('Sistema', 'System'); } },
];

TELAS.categorias = {
  get titulo() { return tr('Categorias', 'Categories'); },
  tecla: 'T',
  icone: 'categorias',
  get dica() { return tr('Para onde o dinheiro vai, e como você o classifica', 'See where your money goes and how you categorize it'); },

  async render(args) {
    const tipo = TIPOS_CATEGORIA.some((t) => t.valor === args[0]) ? args[0] : 'despesa';
    const mes = F.mesAtual();

    // Um pedido só: os lançamentos do mês, agregados aqui por categoria. O
    // relatório por categoria já existe, mas devolve a árvore somada no pai —
    // e esta tela precisa do valor da FILHA para desenhar as fichas.
    const r = await api('/api/transacoes', {
      query: { mes, regime: estado.regime, apenas_resultado: '1', limite: 3000 },
    }).catch(() => ({ linhas: [] }));

    const porId = new Map();
    for (const t of r.linhas) {
      if (t.categoria_id === null || t.categoria_id === undefined) continue;
      const atual = porId.get(t.categoria_id) ?? { total: 0, qtd: 0 };
      atual.total += Math.abs(t.valor_centavos);
      atual.qtd += 1;
      porId.set(t.categoria_id, atual);
    }
    const valorDe = (id) => porId.get(id)?.total ?? 0;
    const qtdDe = (id) => porId.get(id)?.qtd ?? 0;

    const daVista = estado.arvore.filter((c) => (tipo === 'sistema'
      ? (c.tipo === 'transferencia' || c.tipo === 'investimento')
      : c.tipo === tipo));

    // O total do PAI inclui as filhas: é assim que o relatório soma, e uma tela
    // que somasse diferente do relatório seria uma segunda verdade.
    const comTotais = daVista.map((raizCat) => {
      const filhas = raizCat.filhas.map((f) => ({ ...f, total: valorDe(f.categoria_id), qtd: qtdDe(f.categoria_id) }));
      const total = valorDe(raizCat.categoria_id) + filhas.reduce((a, f) => a + f.total, 0);
      const qtd = qtdDe(raizCat.categoria_id) + filhas.reduce((a, f) => a + f.qtd, 0);
      return { ...raizCat, filhas, total, qtd };
    }).sort((a, b) => b.total - a.total || categoriaDe(a).localeCompare(categoriaDe(b), idiomaAtual()));

    const totalGeral = comTotais.reduce((a, c) => a + c.total, 0);
    const maior = comTotais[0]?.total || 1;
    const usadas = comTotais.filter((c) => c.qtd > 0).length;
    const todas = estado.categorias.filter((c) => !c.arquivada).length;
    const semUso = estado.categorias.filter((c) => !c.arquivada && !c.sistema && qtdDe(c.categoria_id) === 0).length;

    const raiz = el('div', {});
    raiz.appendChild(cabecalhoDeTela(tr('Categorias', 'Categories'), `${F.mesExtenso(mes)} · ${rotuloRegime()}`,
      el('div', { class: 'cab__acoes' }, [
        seletorDeRegime(),
        botao(tr('Nova categoria', 'Add category'), () => formularioCategoria(null), { classe: 'botao--forte' }),
      ])));

    raiz.appendChild(el('div', { class: 'abas' }, [
      segmentado(TIPOS_CATEGORIA, tipo, (v) => irPara(`categorias/${v}`), { aria: tr('Tipo de categoria', 'Category type') }),
    ]));

    raiz.appendChild(kpis([
      kpi({
        rotulo: tipo === 'receita' ? tr('Entradas do mês', 'Monthly inflows') : tr('Movimentado no mês', 'Activity this month'),
        centavos: totalGeral, formatar: (v) => F.brl(v),
        icone: 'cifrao', tom: tipo === 'receita' ? 'pos' : 'marca',
        nota: tr('em {n} categoria(s)', 'in {n} categories', { n: usadas }),
      }),
      kpi({
        rotulo: tr('Maior categoria', 'Top category'), texto: comTotais[0] ? categoriaDe(comTotais[0]) : '—',
        icone: 'alvo', tom: 'info',
        nota: comTotais[0] ? `${F.brl(comTotais[0].total)} · ${F.percentual(comTotais[0].total, totalGeral)}` : null,
      }),
      kpi({
        rotulo: tr('Categorias cadastradas', 'Saved categories'), texto: String(todas),
        icone: 'categorias', tom: 'info',
        nota: tr('{n} grupo(s) de primeiro nível', '{n} top-level groups', { n: estado.arvore.length }),
      }),
      kpi({
        rotulo: tr('Sem uso neste mês', 'Unused this month'), texto: String(semUso),
        icone: 'sino', tom: semUso > 12 ? 'aten' : 'info',
        nota: tr('candidatas a arquivar', 'could be archived'),
      }),
    ]));

    if (comTotais.length === 0) {
      raiz.appendChild(secao(tr('Nada aqui', 'Nothing here'), vazio(tr('Nenhuma categoria deste tipo', 'No categories of this type'),
        tr('Crie a primeira para começar a classificar seus lançamentos.', 'Add a category to start organizing your transactions.'),
        botao(tr('Nova categoria', 'Add category'), () => formularioCategoria(null), { classe: 'botao--forte' }))));
      return raiz;
    }

    raiz.appendChild(secao(rotuloTipoCategoria(tipo === 'sistema' ? 'transferencia' : tipo),
      el('div', { class: 'cats' }, comTotais.map((c) => fichaDeCategoria(c, { maior, totalGeral }))), {
      nota: tr('Ordenadas pelo que movimentaram no mês. Clique no nome para editar, ou na etiqueta de uma ', 'Sorted by this month\'s activity. Choose a name to edit the category or select a ')
        + tr('subcategoria para ver os lançamentos dela.', 'subcategory to view its transactions.'),
    }));

    return raiz;
  },
};

/** Uma categoria de primeiro nível, com as filhas como etiquetas. */
function fichaDeCategoria(c, { maior, totalGeral }) {
  const fracao = maior > 0 ? c.total / maior : 0;
  const usadas = c.filhas.filter((f) => f.qtd > 0).sort((a, b) => b.total - a.total);
  const paradas = c.filhas.filter((f) => f.qtd === 0);

  return el('div', { class: `cat ${c.qtd === 0 ? 'cat--parada' : ''}`.trim() }, [
    el('div', { class: 'cat__cab' }, [
      el('button', {
        type: 'button', class: 'cat__nome', onclick: () => formularioCategoria(c),
        title: tr('Editar esta categoria', 'Edit this category'),
      }, [categoriaDe(c)]),
      c.essencial ? pill(tr('essencial', 'essential'), 'info') : null,
      c.sistema ? pill(tr('sistema', 'system'), '') : null,
      el('span', { class: 'cat__valor' }, [
        el('strong', { texto: F.brl(c.total) }),
        el('span', { class: 'cat__pct', texto: totalGeral > 0 ? ` · ${F.percentual(c.total, totalGeral)}` : '' }),
      ]),
    ]),
    barra(fracao, { rotulo: tr('{pct} do período', '{pct} of the period total', { pct: F.percentual(c.total, totalGeral) }) }),
    el('div', { class: 'cat__meta' }, [
      tr('{n} lançamento(s)', '{n} transactions', { n: c.qtd }),
      c.filhas.length ? tr(' · {n} subcategoria(s)', ' · {n} subcategories', { n: c.filhas.length }) : tr(' · sem subcategorias', ' · no subcategories'),
    ]),
    usadas.length || paradas.length ? el('div', { class: 'cat__filhas' }, [
      ...usadas.map((f) => el('button', {
        type: 'button', class: 'cat-ficha', title: tr('Ver lançamentos de {nome}', 'View transactions for {nome}', { nome: categoriaDe(f) }),
        onclick: () => irPara(`transacoes/categoria/${f.categoria_id}`),
      }, [
        el('span', { texto: categoriaDe(f) }),
        el('span', { class: 'cat-ficha__valor', texto: F.brl(f.total) }),
      ])),
      // As paradas ficam por último e apagadas: elas existem no cadastro e não
      // aconteceram no mês. Escondê-las faria a pessoa recriar uma categoria
      // que já existe.
      ...paradas.map((f) => el('button', {
        type: 'button', class: 'cat-ficha cat-ficha--parada', title: tr('Sem lançamentos no período — clique para editar', 'No transactions in this period. Select to edit.'),
        onclick: () => formularioCategoria(f),
      }, [el('span', { texto: categoriaDe(f) })])),
    ]) : null,
  ]);
}

function rotuloTipoCategoria(tipo) {
  return { despesa: tr('Despesas', 'Expenses'), receita: tr('Receitas', 'Income'), investimento: tr('Investimentos', 'Investments'), transferencia: tr('Transferências (sistema)', 'Transfers (system)') }[tipo] ?? tipo;
}

function formularioCategoria(c) {
  const edicao = !!c;
  const corpo = el('div', { class: 'formulario' });
  const raizes = estado.arvore.map((r) => ({ valor: r.categoria_id, rotulo: categoriaDe(r) }));

  corpo.append(
    campo(tr('Nome', 'Name'), texto('nome', c?.nome ?? '')),
    campo(tr('Tipo', 'Type'), selecao('tipo', [
      { valor: 'despesa', rotulo: tr('Despesa', 'Expense') }, { valor: 'receita', rotulo: tr('Receita', 'Income') },
      { valor: 'investimento', rotulo: tr('Investimento', 'Investment') }, { valor: 'transferencia', rotulo: tr('Transferência', 'Transfer') },
    ], c?.tipo ?? 'despesa', { disabled: c?.sistema ? 'disabled' : null })),
    campo(tr('Categoria pai', 'Parent category'), selecao('categoria_pai_id', [{ valor: '', rotulo: tr('— nível principal —', '— top level —') }, ...raizes], c?.categoria_pai_id ?? '')),
    caixa('essencial', !!c?.essencial, tr('Gasto essencial (não discricionário)', 'Essential expense (non-discretionary)')),
    edicao ? caixa('arquivada', !!c.arquivada, tr('Arquivada', 'Archived')) : null,
    c?.sistema ? el('p', { class: 'campo__dica', texto: tr('Categoria de sistema: o tipo é fixo porque as regras 6.2 e 6.3 dependem dele. O nome pode mudar.', 'This system category has a fixed type. You can change its name.') }) : null,
  );

  const salvar = async () => {
    const dados = {
      nome: val(corpo, 'nome'),
      tipo: val(corpo, 'tipo') || c?.tipo,
      categoria_pai_id: val(corpo, 'categoria_pai_id') ? Number(val(corpo, 'categoria_pai_id')) : null,
      essencial: q(corpo, 'essencial').checked ? 1 : 0,
      arquivada: edicao && q(corpo, 'arquivada')?.checked ? 1 : 0,
    };
    if (edicao) await api(`/api/categorias/${c.categoria_id}`, { metodo: 'PUT', corpo: dados });
    else await api('/api/categorias', { metodo: 'POST', corpo: dados });
    fecharModal();
    aviso(tr('Categoria salva.', 'Category saved.'));
    await atualizar();
  };

  modal(edicao ? tr('Editar categoria', 'Edit category') : tr('Nova categoria', 'Add category'), corpo, {
    acoes: [
      edicao && !c.sistema && c.qtd_transacoes === 0 ? botao(tr('Excluir', 'Delete'), async () => {
        const ok = await confirmar(tr('Excluir categoria', 'Delete category'), tr('"{nome}" será removida.', 'Delete "{nome}"?', { nome: categoriaDe(c) }), { rotuloConfirmar: tr('Excluir', 'Delete'), perigo: true });
        if (!ok) return;
        await api(`/api/categorias/${c.categoria_id}`, { metodo: 'DELETE' });
        fecharModal();
        await atualizar();
      }, { classe: 'botao--perigo' }) : null,
      botao(tr('Cancelar', 'Cancel'), fecharModal, { classe: 'botao--fantasma' }),
      botao(tr('Salvar', 'Save'), salvar, { classe: 'botao--forte' }),
    ].filter(Boolean),
    largura: '32rem',
  });
}

// ===========================================================================
// IMPORTAR
// ===========================================================================

TELAS.importar = {
  get titulo() { return tr('Importar', 'Import'); },
  tecla: 'I',
  get dica() { return tr('OFX, CSV e PDF de fatura', 'OFX, CSV, and PDF statements'); },
  async render() {
    const [arquivos, lotes] = await Promise.all([
      api('/api/importar/arquivos'),
      api('/api/importar/lotes'),
    ]);

    const raiz = el('div', {});
    raiz.appendChild(cabecalhoDeTela(tr('Importar', 'Import'), tr('Nada entra no banco sem você confirmar', 'Review and confirm before saving transactions'),
      botao(tr('Atualizar lista', 'Refresh list'), () => atualizar())));

    /**
     * ⛔ Os bytes sobem pela rota de upload e passam a ser endereçados por id
     * (Fase R). A versão anterior desta tela listava uma pasta do servidor e
     * mandava o NOME do arquivo, que a API hospedada não aceita.
     */
    const seletor = el('input', {
      type: 'file', multiple: 'multiple', accept: '.ofx,.qfx,.csv,.txt,.pdf', class: 'importar__arquivos',
      'aria-label': tr('Arquivos do banco', 'Bank files'),
    });
    const enviar = botao(tr('Enviar arquivos', 'Upload files'), async () => {
      const lista = [...(seletor.files ?? [])];
      if (lista.length === 0) { aviso(tr('Escolha ao menos um arquivo.', 'Select at least one file.'), 'atencao'); return; }
      let enviados = 0;
      for (const arquivo of lista) {
        const formulario = new FormData();
        formulario.append('arquivo', arquivo, arquivo.name);
        try {
          await api('/api/importar/upload', { metodo: 'POST', formulario });
          enviados += 1;
        } catch (e) {
          aviso(`${arquivo.name}: ${e.message}`, 'erro', 8000);
        }
      }
      if (enviados) aviso(tr('{n} arquivo(s) enviado(s). Marque os da mesma conta ou cartão e importe.', '{n} files uploaded. Select files from the same account or card to import.', { n: enviados }));
      await atualizar();
    }, { classe: 'botao--forte' });

    raiz.appendChild(secao(tr('Enviar extratos e faturas', 'Upload bank and card statements'), [
      el('div', { class: 'aviso' }, [
        tr('Exporte do app do banco o extrato (OFX ou CSV) ou a fatura do cartão (CSV ou PDF). ', 'Export a bank statement (OFX or CSV) or a card statement (CSV or PDF) from your bank. '),
        tr('Pode enviar vários meses de uma vez. ', 'You can upload several months at once. '),
        el('strong', { texto: tr('Toda importação passa por uma pré-visualização, e você escolhe linha a linha o que entra.', 'Preview each import and choose which rows to save.') }),
      ]),
      el('div', { class: 'importar__envio' }, [seletor, enviar]),
    ], { nota: tr('Extensões aceitas: .ofx, .qfx, .csv, .txt e .pdf. Os arquivos ficam guardados por 30 dias para a importação; os lançamentos ficam.', 'Accepted extensions include .ofx, .qfx, .csv, .txt, and .pdf. Files are kept for 30 days. Imported transactions stay in your history.') }));

    const marcados = new Set();
    const importarMarcados = botao(tr('Importar marcados', 'Import selected files'), async () => {
      const escolhidos = arquivos.arquivos.filter((a) => marcados.has(a.arquivo_id));
      if (escolhidos.length === 0) { aviso(tr('Marque ao menos um arquivo.', 'Select at least one file.'), 'atencao'); return; }
      await assistenteDeImportacao(escolhidos);
    }, { classe: 'botao--forte botao--mini' });

    raiz.appendChild(secao(tr('Arquivos enviados', 'Uploaded files'), arquivos.arquivos.length === 0
      ? vazio(tr('Nenhum arquivo enviado', 'No files uploaded'),
        tr('Envie acima o extrato ou a fatura exportados pelo banco. Vários meses da mesma conta entram numa importação só.', 'Upload an exported statement above. You can import several months from the same account at once.'))
      : [
        tabela([
          {
            titulo: '',
            render: (a) => {
              const c = el('input', { type: 'checkbox', class: 'caixa', 'aria-label': tr('Marcar {nome}', 'Select {nome}', { nome: a.nome }) });
              c.addEventListener('change', () => { if (c.checked) marcados.add(a.arquivo_id); else marcados.delete(a.arquivo_id); });
              return c;
            },
          },
          { chave: 'nome', titulo: tr('Arquivo', 'File') },
          { titulo: tr('Formato provável', 'Likely format'), render: (a) => marca(formatoDaImportacao(a.formato_provavel), 'neutra') },
          { titulo: tr('Tamanho', 'Size'), num: true, render: (a) => F.bytes(a.bytes) },
          { titulo: tr('Enviado', 'Uploaded'), render: (a) => F.instante(a.recebido_em) },
          { titulo: '', render: (a) => botao(tr('Importar', 'Import'), () => assistenteDeImportacao([a]), { classe: 'botao--mini' }) },
        ], arquivos.arquivos),
        el('div', { class: 'importar__acoes' }, [importarMarcados]),
      ]));

    raiz.appendChild(secao(tr('Histórico de importações', 'Import history'), lotes.lotes.length === 0
      ? vazio(tr('Nenhuma importação ainda', 'No imports yet'), tr('O histórico aparece aqui, e cada lote pode ser desfeito com um clique.', 'Your imports appear here. You can undo each batch.'))
      : tabela([
        { titulo: tr('Quando', 'When'), render: (l) => F.instante(l.importado_em) },
        { chave: 'arquivo', titulo: tr('Arquivo', 'File') },
        { chave: 'conta_nome', titulo: tr('Conta', 'Account') },
        { titulo: tr('Formato', 'Format'), render: (l) => marca(formatoDaImportacao(l.formato), 'neutra') },
        { titulo: tr('Período', 'Period'), render: (l) => `${F.data(l.periodo_inicio)} – ${F.data(l.periodo_fim)}` },
        { chave: 'qtd_novas', titulo: tr('Importados', 'Imported'), num: true },
        { titulo: tr('Ainda no banco', 'Still saved'), num: true, render: (l) => String(l.transacoes_atuais) },
        {
          titulo: '',
          render: (l) => (l.desfeito_em
            ? marca(tr('desfeito', 'undone'), 'neutra')
            : botao(tr('Desfazer', 'Undo'), async () => {
              const ok = await confirmar(tr('Desfazer importação', 'Undo import'),
                tr('Os {n} lançamento(s) do arquivo "{arquivo}" serão removidos. ', 'The {n} transactions from "{arquivo}" will be removed. ', { n: l.transacoes_atuais, arquivo: l.arquivo })
                + tr('Pagamentos de fatura e transferências que este lote pareou voltam a ficar soltos. ', 'Card payments and transfers matched in this batch will be unlinked. ')
                + tr('Lançamentos que você editou depois de importar serão mantidos.', 'Transactions you edited after importing will stay in your history.'),
                { rotuloConfirmar: tr('Desfazer', 'Undo'), perigo: true });
              if (!ok) return;
              const r = await api(`/api/importar/lotes/${l.lote_id}`, { metodo: 'DELETE' });
              aviso(r.aviso ? diagnosticoDeImportacao(r.aviso, 'The import was undone. Check the transactions kept in your history.')
                : tr('{n} lançamento(s) removido(s).', '{n} transactions removed.', { n: r.removidas }), r.aviso ? 'atencao' : 'ok', 7000);
              await atualizar();
            }, { classe: 'botao--perigo botao--mini' })),
        },
      ], lotes.lotes)));

    return raiz;
  },
};

async function assistenteDeImportacao(arquivosEscolhidos) {
  const lista = Array.isArray(arquivosEscolhidos) ? arquivosEscolhidos : [arquivosEscolhidos];
  const primeiro = lista[0];
  const varios = lista.length > 1;
  const formatos = new Set(lista.map((a) => a.formato_provavel));
  const inspecao = primeiro.formato_provavel === 'ofx' ? null : await api('/api/importar/inspecionar', {
    metodo: 'POST', corpo: { arquivo_id: primeiro.arquivo_id },
  });
  const formatoInicial = inspecao?.formato_provavel ?? primeiro.formato_provavel;

  const corpo = el('div', { class: 'formulario' });
  const areaCsv = el('div', { class: 'formulario__grupo oculto' });
  const areaFatura = el('div', { class: 'formulario__grupo oculto' });

  const selFormato = selecao('formato', [
    { valor: 'ofx', rotulo: tr('OFX — extrato ou fatura', 'OFX — bank or card statement') },
    { valor: 'csv_conta', rotulo: tr('CSV — extrato de conta', 'CSV — bank statement') },
    { valor: 'csv_fatura', rotulo: tr('CSV — fatura de cartão', 'CSV — card statement') },
    { valor: 'pdf_fatura', rotulo: tr('PDF — fatura de cartão', 'PDF — card statement') },
    { valor: 'pdf_conta', rotulo: tr('PDF — extrato de conta', 'PDF — bank statement') },
  ], formatoInicial);

  const ehFatura = (formato) => formato === 'csv_fatura' || formato === 'pdf_fatura';
  const ativas = estado.contas.filter((c) => !c.arquivada);
  const selConta = selecao('conta_id', [], '', { 'aria-labelledby': 'importacao-rotulo-destino', 'aria-describedby': 'importacao-dica-destino' });
  const rotuloDestino = el('span', { id: 'importacao-rotulo-destino', class: 'campo__rotulo' });
  const dicaDestino = el('span', { id: 'importacao-dica-destino', class: 'campo__dica' });
  const campoDestino = el('label', { class: 'campo' }, [rotuloDestino, selConta, dicaDestino]);
  const semDestino = el('div', { class: 'formulario__grupo oculto' });
  const campoSinal = caixa('inverter_sinal', formatoInicial === 'csv_fatura', tr('Inverter sinal (fatura lista compra como positivo)', 'Reverse sign (the statement lists purchases as positive)'));
  const inverterSinal = q(campoSinal, 'inverter_sinal');

  const areaMapeamento = el('div', {});
  areaCsv.append(
    el('p', {
      class: 'campo__dica',
      texto: varios
        ? tr('O layout do CSV varia entre bancos. O app propõe o mapeamento pelo primeiro arquivo e usa o mesmo nos outros: envie juntos só arquivos do mesmo banco.', 'CSV columns vary by bank. The app suggests a mapping from the first file and reuses it for the rest, so upload files from the same bank together.')
        : tr('O layout do CSV varia entre bancos e entre exportações. O app propõe o mapeamento, você confirma.', 'CSV columns vary by bank and export. Review and confirm the suggested mapping.'),
    }),
    areaMapeamento,
    botao(tr('Detectar colunas', 'Detect columns'), async () => {
      if (inspecao?.mapeamento) desenharMapeamento(inspecao);
    }, { classe: 'botao--mini' }),
  );

  let mapeamentoAtual = null;
  let temCabecalhoAtual = inspecao?.temCabecalho ?? null;

  function desenharMapeamento(r) {
    mapeamentoAtual = r.mapeamento;
    temCabecalhoAtual = r.temCabecalho;
    const colunas = Array.from({ length: r.nColunas }, (_, i) => ({
      valor: String(i),
      rotulo: `${i}: ${r.cabecalho[i] ?? tr('(coluna {n})', '(column {n})', { n: i + 1 })}`,
    }));
    const campos = [
      ['data', tr('Data', 'Date'), true], ['descricao', tr('Descrição', 'Description'), true], ['valor', tr('Valor', 'Amount'), false],
      ['entrada', tr('Entrada (se separado)', 'Inflow (if separate)'), false], ['saida', tr('Saída (se separado)', 'Outflow (if separate)'), false],
      ['identificador', tr('Identificador', 'Identifier'), false], ['contraparte', tr('Contraparte', 'Payee or payer'), false], ['parcela', tr('Parcela', 'Installment'), false],
    ];

    areaMapeamento.replaceChildren(
      r.problemas.length
        ? el('div', { class: 'aviso aviso--erro' }, [el('strong', { texto: tr('Confira: ', 'Check: ') }), r.problemas.map((p) => diagnosticoDeImportacao(p, 'Check the CSV column mapping.')).join(' · ')])
        : el('div', { class: 'aviso aviso--ok', texto: tr('Detectado: delimitador "{delimitador}", {encoding}, {n} linha(s), cabeçalho {cabecalho}.',
          'Detected: "{delimitador}" delimiter, {encoding}, {n} rows, header {cabecalho}.', {
            delimitador: r.delimitador === '\t' ? 'TAB' : r.delimitador,
            encoding: r.encoding, n: F.inteiro(r.totalLinhas), cabecalho: r.temCabecalho ? tr('sim', 'present') : tr('não', 'absent'),
          }) }),
      ...(r.datasAmbiguas > 0
        ? [el('div', { class: 'aviso' }, [
          el('strong', { texto: tr('{n} data(s) ambíguas. ', '{n} ambiguous dates. ', { n: r.datasAmbiguas }) }),
          tr('03/08 pode ser 3 de agosto ou 8 de março. O app está lendo como pt-BR (dia primeiro) — confira na pré-visualização.', '03/08 can mean August 3 or March 8. The importer reads it as day first. Check the result in the preview.'),
        ])]
        : []),
      ...campos.map(([chave, rotulo]) => campo(rotulo, selecao(`col_${chave}`, [
        { valor: '', rotulo: tr('— não usar —', '— skip —') }, ...colunas,
      ], r.mapeamento[chave] ?? ''), { dica: r.confianca[chave] ? tr('detectado por {metodo}', 'detected by {metodo}', { metodo: metodoDeMapeamento(r.confianca[chave]) }) : null })),
      el('div', { class: 'rolagem' }, [tabela(
        Array.from({ length: r.nColunas }, (_, i) => ({ chave: String(i), titulo: tr('col {n}', 'Column {n}', { n: i }) })),
        r.amostra.map((l) => Object.fromEntries(l.map((c, i) => [String(i), c]))),
        { vazio: tr('sem amostra', 'no sample') },
      )]),
    );
  }

  const dicaMes = el(varios ? 'p' : 'span', { id: 'importacao-dica-mes', class: 'campo__dica' });
  const erroMes = el('span', { id: 'importacao-erro-mes', class: 'campo__erro oculto', role: 'alert' });
  const entradaMes = varios ? null : texto('mes_referencia', '', {
    placeholder: tr('AAAA-MM (ex.: 2026-08)', 'YYYY-MM (e.g. 2026-08)'), 'aria-labelledby': 'importacao-rotulo-mes',
    'aria-describedby': 'importacao-dica-mes importacao-erro-mes',
  });
  areaFatura.append(varios ? dicaMes : el('label', { class: 'campo' }, [
    el('span', { id: 'importacao-rotulo-mes', class: 'campo__rotulo', texto: tr('Mês de referência da fatura (opcional)', 'Statement month (optional)') }),
    entradaMes, dicaMes, erroMes,
  ]));

  function limparErroMes() {
    erroMes.textContent = '';
    erroMes.classList.add('oculto');
    entradaMes?.removeAttribute('aria-invalid');
  }

  function exibirErroMes(mensagem) {
    erroMes.textContent = mensagem;
    erroMes.classList.remove('oculto');
    entradaMes.setAttribute('aria-invalid', 'true');
    entradaMes.focus();
  }

  entradaMes?.addEventListener('input', limparErroMes);

  /**
   * A TRILHA da importação — a tela-assinatura do app.
   *
   * As quatro etapas ligadas por roteamento em ângulo reto, com a via de cada
   * uma acendendo ao ser vencida. Não é enfeite: a importação é o único fluxo
   * do yFinnance que atravessa mais de um modal, e antes disso nada dizia onde
   * você estava nem quanto faltava — o segundo modal aparecia sem contexto.
   */
  corpo.append(
    trilha([
      { rotulo: tr('arquivo', 'file'), estado: 'vencida' },
      { rotulo: tr('mapear', 'map columns'), estado: 'atual' },
      { rotulo: tr('conferir', 'review'), estado: 'espera' },
      { rotulo: tr('importar', 'import'), estado: 'espera' },
    ], { aria: tr('Etapas da importação', 'Import steps') }),
    campo(varios ? tr('Arquivos ({n})', 'Files ({n})', { n: F.inteiro(lista.length) }) : tr('Arquivo', 'File'),
      el('ul', { class: 'importar__lista' }, lista.map((a) => el('li', { texto: a.nome })))),
    // `append` escreveria `null` como texto: o aviso entra só quando existe.
    ...(formatos.size > 1
      ? [el('div', { class: 'aviso' }, [tr('Os arquivos marcados parecem ser de formatos diferentes. Importe juntos só extratos ou faturas da mesma conta.', 'The selected files appear to have different formats. Import statements from the same account together.')])]
      : []),
    campo(tr('Formato', 'Format'), selFormato),
    campoDestino,
    semDestino,
    campoSinal,
    areaCsv,
    areaFatura,
  );

  const gerarPrevia = async () => {
    const formato = selFormato.value;
    const destino = selConta.value;
    if (!destino || selConta.disabled) return;

    const mes = ehFatura(formato) ? entradaMes?.value.trim() || null : null;
    limparErroMes();
    if (mes && !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) {
      exibirErroMes(tr('Informe o mês no formato AAAA-MM, por exemplo 2026-08, ou deixe em branco.', 'Enter the month in YYYY-MM format, such as 2026-08, or leave it blank.'));
      return;
    }

    if (formato.startsWith('csv') && mapeamentoAtual) {
      mapeamentoAtual = {};
      for (const chave of ['data', 'descricao', 'valor', 'entrada', 'saida', 'identificador', 'contraparte', 'parcela']) {
        const v = val(corpo, `col_${chave}`);
        if (v !== '') mapeamentoAtual[chave] = Number(v);
      }
    }
    const parametros = {
      arquivo_ids: lista.map((a) => a.arquivo_id),
      conta_id: Number(destino),
      formato,
      mapeamento: mapeamentoAtual,
      tem_cabecalho: temCabecalhoAtual,
      inverter_sinal: inverterSinal.checked,
      mes_referencia: mes,
    };
    const controles = [selFormato, selConta, entradaMes].filter(Boolean);
    for (const controle of controles) controle.disabled = true;
    try {
      const previa = await api('/api/importar/previa', { metodo: 'POST', corpo: parametros });
      if (!corpo.isConnected) return;
      fecharModal();
      telaDePrevia(previa, parametros);
    } catch (e) {
      if (!corpo.isConnected) return;
      if (e.campo !== 'mes_referencia' || !entradaMes || !ehFatura(formato)) throw e;
      entradaMes.disabled = false;
      exibirErroMes(e.message);
    } finally {
      for (const controle of controles) controle.disabled = false;
    }
  };

  const previsualizar = botao(tr('Pré-visualizar', 'Preview'), gerarPrevia, { classe: 'botao--forte' });
  function alternar() {
    const formato = selFormato.value;
    const fatura = ehFatura(formato);
    const ofx = formato === 'ofx';
    const csv = formato.startsWith('csv');
    const destinos = ativas.filter(c => ofx || (c.tipo === 'cartao_credito') === fatura);
    const anterior = selConta.value;
    const escolha = destinos.some(c => String(c.conta_id) === anterior) ? anterior
      : destinos.length === 1 ? String(destinos[0].conta_id) : '';
    const tipoDestino = ofx ? tr('conta ou cartão', 'an account or card') : fatura ? tr('cartão', 'a card') : tr('conta', 'an account');

    rotuloDestino.textContent = ofx ? tr('Conta ou cartão de destino', 'Destination account or card') : fatura ? tr('Cartão de destino', 'Destination card') : tr('Conta de destino', 'Destination account');
    dicaDestino.textContent = ofx ? tr('Use uma conta para extrato bancário ou um cartão para fatura OFX.', 'Choose an account for a bank statement or a card for an OFX card statement.') : '';
    dicaDestino.classList.toggle('oculto', !ofx);
    selConta.replaceChildren(
      el('option', { value: '', texto: tr('Selecione {destino}', 'Select {destino}', { destino: tipoDestino }), disabled: true }),
      ...destinos.map(c => el('option', { value: c.conta_id, texto: `${c.nome} — ${rotuloTipoConta(c.tipo)}` })),
    );
    selConta.value = escolha;
    selConta.disabled = destinos.length === 0;
    semDestino.classList.toggle('oculto', destinos.length > 0);
    if (destinos.length === 0) {
      semDestino.replaceChildren(
        el('p', { class: 'campo__dica', texto: fatura
          ? tr('Cadastre um cartão de crédito para importar esta fatura. O arquivo continuará em Arquivos enviados.', 'Add a credit card to import this statement. The file will remain in Uploaded files.')
          : tr('Cadastre uma conta para importar este arquivo. Ele continuará em Arquivos enviados.', 'Add an account to import this file. It will remain in Uploaded files.') }),
        botao(fatura ? tr('Cadastrar cartão', 'Add card') : tr('Cadastrar conta', 'Add account'),
          () => formularioConta(null, fatura ? 'cartao_credito' : 'conta_corrente'), { classe: 'botao--mini' }),
      );
    } else {
      semDestino.replaceChildren();
    }
    previsualizar.disabled = !escolha;

    areaCsv.classList.toggle('oculto', !csv);
    campoSinal.classList.toggle('oculto', !csv);
    inverterSinal.checked = formato === 'csv_fatura';
    areaFatura.classList.toggle('oculto', !fatura);
    limparErroMes();
    if (fatura) dicaMes.textContent = formato === 'pdf_fatura'
      ? varios
        ? tr('O app tenta deduzir o mês de cada PDF. Se faltar o mês de uma fatura, importe o arquivo sozinho e informe o mês.', 'The app tries to detect the month in each PDF. If the month is missing, import that statement separately and enter it.')
        : tr('Deixe em branco para o app tentar deduzir o mês do PDF. Confira o resultado na prévia.', 'Leave blank to detect the statement month from the PDF. Check the result in the preview.')
      : varios
        ? tr('O app usa as datas das compras e o fechamento do cartão. Para informar o mês de uma fatura com parcelas, importe o arquivo sozinho.', 'The app uses purchase dates and the card closing date. To enter a statement month for installments, import that file separately.')
        : tr('Em branco, o app usa as datas das compras e o fechamento do cartão. Se houver compras já parceladas, informe o mês da fatura para associar as parcelas corretamente.', 'Leave blank to use purchase dates and the card closing date. Enter the statement month to match purchases already split into installments.');
  }

  selConta.addEventListener('change', () => { previsualizar.disabled = !selConta.value; });
  selFormato.addEventListener('change', alternar);
  alternar();

  modal(varios ? tr('Importar {n} arquivos', 'Import {n} files', { n: F.inteiro(lista.length) }) : tr('Importar {nome}', 'Import {nome}', { nome: primeiro.nome }), corpo, {
    acoes: [botao(tr('Cancelar', 'Cancel'), fecharModal, { classe: 'botao--fantasma' }), previsualizar],
    largura: '48rem',
  });
}

const SITUACAO_DA_PREVIA = {
  get nova() { return tr('nova', 'new'); },
  get suspeita() { return tr('suspeita', 'possible duplicate'); },
  get duplicada() { return tr('já existe', 'already exists'); },
};

const NATUREZA_DA_PREVIA = {
  get compra() { return tr('compra', 'purchase'); },
  get parcela() { return tr('parcela', 'installment'); },
  get estorno() { return tr('estorno', 'refund'); },
  get pix_enviado() { return tr('Pix enviado', 'Pix sent'); },
  get pix_recebido() { return tr('Pix recebido', 'Pix received'); }, get transferencia() { return tr('transferência', 'transfer'); }, get pagamento_fatura() { return tr('pagamento de fatura', 'card payment'); },
  get credito() { return tr('entrada', 'inflow'); },
  get debito() { return tr('saída', 'outflow'); },
};

/** O que a importação fará com o vínculo do item, em uma frase. */
function textoDoVinculo(i) {
  const v = i.vinculo;
  if (!v) {
    if (i.natureza === 'pagamento_fatura' && i.situacao !== 'duplicada') {
      return tr('fica fora de receitas e despesas; escolha o par para ligar à fatura', 'excluded from income and expenses. Choose a match to link it to the card statement.');
    }
    return '';
  }
  if (v.tipo === 'pagamento_fatura') {
    return v.transacao_id
      ? tr('completa o pagamento já lançado em {conta} (fatura {mes})', 'completes a payment recorded in {conta} ({mes} statement)', { conta: v.conta_nome, mes: F.mesCurto(v.mes_referencia) })
      : tr('paga a fatura {mes} com {conta}', 'pays the {mes} statement from {conta}', { mes: F.mesCurto(v.mes_referencia), conta: v.conta_nome });
  }
  if (v.tipo === 'transferencia') return tr('transferência com {conta} ({data})', 'transfer with {conta} ({data})', { conta: v.conta_nome, data: F.data(v.data) });
  if (v.tipo === 'estorno') return tr('estorna "{descricao}" de {data}', 'refunds "{descricao}" from {data}', { descricao: v.descricao, data: F.data(v.data) });
  return '';
}

function telaDePrevia(previa, parametros = null, escolhas = {}, aceitosAntes = null) {
  const moedaDestino = previa.conta.moeda ?? moedaDaLinha(previa.conta);
  const valorNaConta = (centavos) => F.moeda(centavos, moedaDestino);
  // Compras iguais continuam visíveis; uma ocorrência sem identidade suficiente
  // só pode ser marcada depois de conferir se é distinta ou repetida.
  const itens = marcarRepetidas(previa.itens);
  const repetidas = itens.filter((i) => i.repetidaNoArquivo).length;
  const jaExistem = Math.max(0, Number(previa.resumo.duplicadas ?? 0) - repetidas);
  const importaveis = new Set(previa.itens.filter(podeMarcarImportacao).map((i) => i.hash_dedupe));
  const aceitos = new Set(aceitosAntes
    ? [...aceitosAntes].filter((h) => importaveis.has(h))
    : previa.itens.filter((i) => i.situacao === 'nova').map((i) => i.hash_dedupe));
  const varios = (previa.arquivos?.length ?? 1) > 1;

  /**
   * Mudar um vínculo refaz a prévia NO SERVIDOR: é ele quem procura a outra
   * perna, a fatura e a compra original. A marcação dos itens é preservada.
   */
  const refazer = async (novas, atualizados = parametros, corrigida = null) => {
    if (!parametros) return;
    const r = await api('/api/importar/previa', { metodo: 'POST', corpo: { ...atualizados, escolhas: novas } });
    if (corrigida?.chave_revisao) {
      const item = r.itens.find((i) => i.chave_revisao === corrigida.chave_revisao);
      if (item && podeMarcarImportacao(item)) aceitos.add(item.hash_dedupe);
    } else if (corrigida) {
      const item = r.itens.find((i) => i.arquivo_id === corrigida.arquivo_id
        && i.referencia?.linha === corrigida.referencia.linha && i.referencia?.pagina === corrigida.referencia.pagina);
      if (item?.situacao === 'nova') aceitos.add(item.hash_dedupe);
    }
    fecharModal();
    telaDePrevia(r, atualizados, novas, aceitos);
  };

  const corpo = el('div', {}, [
    trilha([
      { rotulo: tr('arquivo', 'file'), estado: 'vencida' },
      { rotulo: tr('mapear', 'map columns'), estado: 'vencida' },
      { rotulo: tr('conferir', 'review'), estado: 'atual' },
      { rotulo: tr('importar', 'import'), estado: 'espera' },
    ], { aria: tr('Etapas da importação', 'Import steps') }),
  ]);
  const areaResumo = el('div', {});
  const areaMeses = el('div', { class: 'rolagem' });
  const areaTabela = el('div', { class: 'rolagem previa__lista' });
  const avisos = avisosDaImportacao(previa);
  const avisosDaLeitura = varios && previa.formato.startsWith('pdf_') && avisos.length > 1
    ? [el('details', { class: 'aviso' }, [
      el('summary', { texto: tr('{n} avisos dos PDFs', '{n} PDF notices', { n: avisos.length }) }),
      el('ul', {}, avisos.map((texto) => el('li', { texto }))),
    ])]
    : avisos.map((texto) => el('div', { class: 'aviso', texto }));

  const localDaLinha = (r) => r.pagina ? tr('página {pag}, linha {linha}', 'page {pag}, line {linha}', { pag: r.pagina, linha: r.linha })
    : tr('linha {linha}', 'line {linha}', { linha: r.linha });
  const rotulosTotais = {
    entradas_centavos: tr('Total de entradas', 'Total inflows'), saidas_centavos: tr('Total de saídas', 'Total outflows'),
    fatura_centavos: tr('Total da fatura', 'Statement total'), saldo_inicial_centavos: tr('Saldo inicial', 'Opening balance'), saldo_final_centavos: tr('Saldo final', 'Closing balance'),
  };
  const rotulosCampos = { data: tr('data', 'date'), descricao_original: tr('descrição', 'description'), valor_centavos: tr('valor', 'amount') };
  const editar = (linha, arquivoId) => {
    const referencia = linha.referencia;
    if (!parametros || !referencia) return null;
    const data = dataInput('data_revisada', linha.data);
    const descricao = texto('descricao_revisada', linha.descricao_original);
    const valor = numeroInput('valor_revisado', F.paraCampo(linha.valor_centavos));
    return el('details', {}, [
      el('summary', { texto: tr('Editar {referencia}', 'Edit {referencia}', { referencia: localDaLinha(referencia) }) }),
      el('div', { class: 'formulario' }, [
        campo(tr('Data', 'Date'), data), campo(tr('Descrição', 'Description'), descricao),
        campo(tr('Valor com sinal', 'Signed amount'), valor, { dica: tr('Use sinal negativo para saída ou compra.', 'Use a negative amount for an outflow or purchase.') }),
        botao(tr('Atualizar prévia', 'Update preview'), async () => {
          const revisoes = parametros.revisoes ?? {};
          const chave = (referencia.pagina ?? 0) + ':' + referencia.linha;
          await refazer(escolhas, {
            ...parametros,
            revisoes: {
              ...revisoes,
              [arquivoId]: {
                ...revisoes[arquivoId],
                [chave]: {
                  data: data.value || null,
                  descricao_original: descricao.value.trim() || null,
                  valor_centavos: valor.value.trim() ? F.paraCentavos(valor.value) : null,
                },
              },
            },
          }, { arquivo_id: arquivoId, referencia });
        }, { classe: 'botao--mini' }),
      ]),
    ]);
  };
  const documentos = (previa.arquivos ?? []).filter((a) => a.documento).map((a) => {
    const d = a.documento;
    const linhas = Object.entries(d.declarados).filter(([, valor]) => valor !== null).map(([chave, valor]) => ({
      rotulo: rotulosTotais[chave], declarado_centavos: valor, ...d.conciliacao.find((c) => c.campo === chave),
    }));
    return el('section', { class: 'formulario__grupo' }, [
      el('p', { texto: [
        varios ? a.arquivo : null, d.tipo === 'fatura' ? tr('Fatura', 'Statement') : tr('Extrato', 'Activity'), d.moeda,
        tr('{inicio} a {fim}', '{inicio} to {fim}', { inicio: F.data(d.periodo.inicio), fim: F.data(d.periodo.fim) }),
      ].filter(Boolean).join(' · ') }),
      ...d.pendencias.map((mensagem) => el('div', { class: 'aviso aviso--erro', texto: diagnosticoDeImportacao(mensagem) })),
      linhas.length ? el('div', { class: 'rolagem' }, [tabela([
        { chave: 'rotulo', titulo: tr('Total ou saldo', 'Total or balance') },
        { titulo: tr('Declarado', 'Stated'), num: true, render: (r) => valorNaConta(r.declarado_centavos) },
        { titulo: tr('Calculado', 'Calculated'), num: true, render: (r) => valorNaConta(r.calculado_centavos) },
        { titulo: tr('Diferença', 'Difference'), num: true, render: (r) => valorNaConta(r.diferenca_centavos) },
      ], linhas)]) : null,
      ...d.ilegiveis.map((i) => el('div', {}, [
        el('p', { texto: [
          localDaLinha(i.referencia),
          i.descricao_original,
          tr('Campos ilegíveis: ', 'Unreadable fields: ') + i.campos.map((c) => rotulosCampos[c]).join(', '),
        ].filter(Boolean).join(' · ') }),
        editar(i, a.arquivo_id),
      ])),
    ].filter(Boolean));
  });
  const revisao = previa.requer_revisao
    ? caixa('revisado', false, tr('Conferi os campos e os totais. Quero importar as linhas marcadas.', 'I checked the fields and totals and want to import the selected rows.'))
    : null;

  const somaMarcada = () => {
    let entradas = 0;
    let saidas = 0;
    for (const i of previa.itens) {
      if (!podeMarcarImportacao(i) || !aceitos.has(i.hash_dedupe)) continue;
      if (i.valor_centavos > 0) entradas += i.valor_centavos; else saidas += i.valor_centavos;
    }
    return { entradas, saidas };
  };

  areaMeses.replaceChildren(tabela([
    { titulo: previa.conta.tipo === 'cartao_credito' ? tr('Fatura', 'Statement') : tr('Mês', 'Month'), render: (m) => F.mesCurto(m.mes) },
    { chave: 'novas', titulo: tr('Novas', 'New'), num: true },
    { titulo: tr('Já existem', 'Already saved'), num: true, render: (m) => String(m.duplicadas) },
    { chave: 'suspeitas', titulo: tr('Suspeitas', 'Possible duplicates'), num: true },
    { titulo: tr('Entradas', 'Inflows'), num: true, render: (m) => valorNaConta(m.entradas_centavos) },
    { titulo: tr('Saídas', 'Outflows'), num: true, render: (m) => valorNaConta(m.saidas_centavos) },
  ], previa.meses ?? [], { vazio: tr('nenhum lançamento lido', 'no transactions found') }));

  function desenhar() {
    const soma = somaMarcada();
    const vinc = previa.resumo.vinculos ?? {};
    areaResumo.replaceChildren(...[
      el('div', { class: 'previa__resumo' }, [
        el('span', { class: 'previa__n previa__n--nova' }, [el('strong', { texto: String(previa.resumo.novas) }), tr(' novas', ' new')]),
        el('span', { class: 'previa__n previa__n--dup' }, [el('strong', { texto: String(jaExistem) }), tr(jaExistem === 1 ? ' já existe (ignoradas)' : ' já existem (ignoradas)', ' already saved (skipped)')]),
        el('span', { class: 'previa__n previa__n--dup' }, [el('strong', { texto: String(repetidas) }), tr(repetidas === 1 ? ' repetida no arquivo (ignoradas)' : ' repetidas no arquivo (ignoradas)', ' repeated in the file (skipped)')]),
        el('span', { class: 'previa__n previa__n--sus' }, [el('strong', { texto: String(previa.resumo.suspeitas) }), tr(' possíveis duplicatas (você decide)', ' possible duplicates for review')]),
        el('span', { class: 'previa__n' }, [el('strong', { texto: String(aceitos.size) }), tr(' marcadas para importar', ' selected for import')]),
      ]),
      el('div', { class: 'previa__resumo' }, [
        el('span', { class: 'previa__n' }, [tr('Período ', 'Period '), el('strong', { texto: tr('{de} a {ate}', '{de} to {ate}', { de: F.data(previa.periodo.inicio), ate: F.data(previa.periodo.fim) }) })]),
        el('span', { class: 'previa__n' }, [tr('Marcadas: entradas ', 'Selected inflows '), el('strong', { class: F.classeValor(soma.entradas), texto: valorNaConta(soma.entradas) })]),
        el('span', { class: 'previa__n' }, [tr('saídas ', 'outflows '), el('strong', { class: F.classeValor(soma.saidas), texto: valorNaConta(soma.saidas) })]),
        el('span', { class: 'previa__n' }, [tr('líquido ', 'net '), el('strong', { class: F.classeValor(soma.entradas + soma.saidas), texto: valorNaConta(soma.entradas + soma.saidas) })]),
      ]),
      (vinc.pagamentos_de_fatura || vinc.transferencias || vinc.estornos)
        ? el('div', { class: 'aviso aviso--ok' }, [
          el('strong', { texto: tr('Vínculos encontrados: ', 'Matches found: ') }),
          [
            vinc.pagamentos_de_fatura ? tr('{n} pagamento(s) de fatura ligado(s) ao cartão', '{n} payments matched to card statements', { n: vinc.pagamentos_de_fatura }) : null,
            vinc.transferencias ? tr('{n} transferência(s) entre contas suas', '{n} transfers between your accounts', { n: vinc.transferencias }) : null,
            vinc.estornos ? tr('{n} estorno(s) ligado(s) à compra', '{n} refunds matched to purchases', { n: vinc.estornos }) : null,
          ].filter(Boolean).join(' · '),
          '. Pagamento de fatura e transferência ficam fora de receitas e despesas: as compras do cartão já são a despesa.',
        ])
        : null,
      previa.lacunas?.length
        ? el('div', { class: 'aviso' }, [
          el('strong', { texto: tr('Meses sem nenhum lançamento: ', 'Months with no transactions: ') }),
          previa.lacunas.map((m) => F.mesCurto(m)).join(', '),
          tr('. Se houve movimento nesses meses, falta um arquivo.', '. If these months had transactions, a statement file is missing.'),
        ])
        : null,
      ...(previa.arquivos ?? []).filter((a) => a.ja_importado?.length).map((a) => el('div', { class: 'aviso' }, [
        el('strong', { texto: tr('{arquivo} já foi importado antes. ', '{arquivo} has been imported before. ', { arquivo: varios ? a.arquivo : tr('Este arquivo', 'This file') }) }),
        tr('Última vez em {data}, com {n} lançamento(s).', 'Last imported on {data}, with {n} transactions.', { data: F.instante(a.ja_importado[0].importado_em), n: a.ja_importado[0].qtd_novas }),
      ])),
      repetidas
        ? el('div', { class: 'aviso previa__repetidas' }, [
          el('strong', { texto: tr(repetidas === 1 ? '{n} linha aparece repetida no lote. ' : '{n} linhas aparecem repetidas no lote. ', repetidas === 1 ? '{n} row is repeated in this batch. ' : '{n} rows are repeated in this batch. ', { n: F.inteiro(repetidas) }) }),
          tr('Uma cópia repetida não é um lançamento que já existia: só a primeira entra. ', 'Only the first copy of a transaction repeated within the batch will be imported.')
          + tr('Extratos que se sobrepõem caem aqui. Se foram mesmo duas compras iguais, lance a outra à mão depois de importar.', ' This can happen when statements overlap. If the purchases were separate, add the other one manually after importing.'),
        ])
        : null,
    ].filter(Boolean));

    const nomeDoArquivo = new Map((previa.arquivos ?? []).map((a) => [a.arquivo_id, a.arquivo]));
    areaTabela.replaceChildren(el('table', { class: 'tabela' }, [
      el('thead', {}, [el('tr', {}, [
        el('th', {}, [(() => {
          const c = el('input', { type: 'checkbox', class: 'caixa', title: tr('Marcar/desmarcar todas as importáveis', 'Select or deselect all importable rows') });
          c.checked = aceitos.size > 0;
          c.addEventListener('change', () => {
            aceitos.clear();
            if (c.checked) for (const i of previa.itens) if (podeMarcarImportacao(i)) aceitos.add(i.hash_dedupe);
            desenhar();
          });
          return c;
        })()]),
        el('th', { texto: tr('Situação', 'Status') }), el('th', { texto: tr('Data', 'Date') }), el('th', { texto: tr('Descrição', 'Description') }),
        el('th', { texto: tr('Tipo', 'Type') }),
        el('th', { class: 'num', texto: tr('Valor', 'Amount') }), el('th', { texto: tr('Vínculo e motivo', 'Match and reason') }),
      ])]),
      el('tbody', {}, itens.map((i) => {
        const c = el('input', { type: 'checkbox', class: 'caixa' });
        c.checked = aceitos.has(i.hash_dedupe);
        c.disabled = !podeMarcarImportacao(i);
        c.addEventListener('change', () => {
          if (c.checked) aceitos.add(i.hash_dedupe);
          else aceitos.delete(i.hash_dedupe);
          desenhar();
        });

        // O par de um pagamento de fatura pode ser escolhido; os outros
        // vínculos podem ser recusados. Os dois refazem a prévia.
        let controle = null;
        if (i.situacao !== 'duplicada' && parametros) {
          if (i.natureza === 'pagamento_fatura' && i.opcoes?.length) {
            const sel = selecao(`par_${i.indice}`, [
              { valor: '', rotulo: tr('— sem vínculo —', '— no match —') },
              ...i.opcoes.map((o) => ({ valor: o.conta_id, rotulo: o.nome })),
            ], i.vinculo?.conta_id ?? '');
            sel.addEventListener('change', () => {
              const novas = { ...escolhas, [i.hash_dedupe]: { ...escolhas[i.hash_dedupe], ...(sel.value ? { conta_id: Number(sel.value), recusar: false } : { recusar: true }) } };
              refazer(novas);
            });
            controle = sel;
          } else if (i.vinculo) {
            controle = botao(tr('Não ligar', 'Unlink'), () => refazer({ ...escolhas, [i.hash_dedupe]: { ...escolhas[i.hash_dedupe], recusar: true } }), { classe: 'botao--mini botao--fantasma' });
          } else if (escolhas[i.hash_dedupe]?.recusar) {
            controle = botao(tr('Ligar de novo', 'Relink'), () => {
              const novas = { ...escolhas };
              novas[i.hash_dedupe] = { ...novas[i.hash_dedupe] };
              delete novas[i.hash_dedupe].recusar;
              delete novas[i.hash_dedupe].conta_id;
              refazer(novas);
            }, { classe: 'botao--mini botao--fantasma' });
          }
        }

        const revisaoIgualdade = i.duplicidade && parametros ? selecao(`duplicidade_${i.indice}`, [
          { valor: '', rotulo: tr('Conferir compra igual…', 'Review matching purchase…') },
          { valor: 'distinta', rotulo: tr('São compras diferentes: importar esta ocorrência', 'Separate purchases: import this row') },
          { valor: 'repetida', rotulo: tr('É a mesma compra: não importar esta ocorrência', 'Same purchase: skip this row') },
        ], i.duplicidade.decisao ?? '') : null;
        revisaoIgualdade?.addEventListener('change', () => {
          const novas = { ...escolhas, [i.chave_revisao]: { ...escolhas[i.chave_revisao], duplicidade: revisaoIgualdade.value } };
          refazer(novas, parametros, { chave_revisao: i.chave_revisao }).catch((e) => aviso(e.message, 'erro'));
        });

        const descricao = [el('span', { texto: i.descricao_original })];
        if (i.duplicidade?.tipo === 'ocorrencia_no_arquivo') descricao.push(el('small', { class: 'previa__detalhe', texto: tr(' · ocorrência {id}', ' · occurrence {id}', { id: i.ocorrencia }) }));
        if (i.parcela_numero) descricao.push(el('small', { class: 'previa__detalhe', texto: tr(' parcela {parcela}/{total}', ' installment {parcela}/{total}', { parcela: i.parcela_numero, total: i.parcela_total })
          + (i.mes_fatura ? tr(' · fatura {mes}', ' · {mes} statement', { mes: F.mesCurto(i.mes_fatura) }) : '') }));
        if (varios) descricao.push(el('small', { class: 'previa__detalhe', texto: ` · ${nomeDoArquivo.get(i.arquivo_id) ?? ''}` }));
        if (i.categoria_sugerida) descricao.push(el('small', { class: 'previa__detalhe', texto: ` · ${nomeCategoria(i.categoria_sugerida.categoriaId ?? i.categoria_sugerida.categoria_id, i.categoria_sugerida.nome)}` }));
        if (i.situacao !== 'duplicada' && previa.requer_revisao && i.referencia) descricao.push(editar(i, i.arquivo_id));

        return el('tr', { class: `previa__linha previa__linha--${i.situacao}` }, [
          el('td', {}, [c]),
          el('td', {}, [marca(i.duplicidade?.pendente ? tr('conferir igualdade', 'review match') : i.repetidaNoArquivo ? tr('repetida no lote', 'repeated in this batch') : (SITUACAO_DA_PREVIA[i.situacao] ?? i.situacao),
            i.situacao === 'nova' ? 'ok' : i.situacao === 'suspeita' ? 'atencao' : 'neutra')]),
          // A parcela k>1 é gravada no mês da fatura dela; a data da compra fica ao lado.
          el('td', {}, i.data_gravada && i.data_gravada !== i.data
            ? [F.data(i.data_gravada), el('small', { class: 'previa__detalhe', texto: tr(' compra em {data}', ' purchase on {data}', { data: F.data(i.data) }) })]
            : [F.data(i.data)]),
          el('td', {}, descricao),
          el('td', {}, [marca(NATUREZA_DA_PREVIA[i.natureza] ?? i.natureza ?? '—', i.vinculo ? 'ok' : 'neutra')]),
          el('td', { class: `num ${F.classeValor(i.valor_centavos)}`, texto: valorNaConta(i.valor_centavos) }),
          el('td', { class: 'previa__motivo' }, [
            el('span', { texto: [textoDoVinculo(i), diagnosticoDeImportacao(i.motivo, 'Review this match.')].filter(Boolean).join(' · ') || '—' }),
            controle,
            revisaoIgualdade,
          ].filter(Boolean)),
        ]);
      })),
    ]));
  }

  desenhar();
  corpo.append(areaResumo, ...avisosDaLeitura,
    ...documentos, secao(previa.conta.tipo === 'cartao_credito' ? tr('Por fatura', 'By statement') : tr('Por mês', 'By month'), areaMeses), areaTabela,
    ...(revisao ? [revisao] : []));

  const arquivo = varios ? tr('{n} arquivos', '{n} files', { n: F.inteiro(previa.arquivos.length) }) : previa.arquivo;
  modal(tr('Pré-visualização · {arquivo} → {conta}', 'Preview · {arquivo} → {conta}', { arquivo, conta: previa.conta.nome }), corpo, {
    largura: '72rem',
    acoes: [
      botao(tr('Cancelar', 'Cancel'), fecharModal, { classe: 'botao--fantasma' }),
      botao(tr('Importar marcadas', 'Import selected rows'), async () => {
        if (aceitos.size === 0) { aviso(tr('Nada marcado para importar.', 'No rows selected for import.'), 'atencao'); return; }
        const revisado = q(corpo, 'revisado')?.checked ?? false;
        if (previa.requer_revisao && !revisado) { aviso(tr('Confirme a revisão dos documentos antes de importar.', 'Confirm that you reviewed the documents before importing.'), 'atencao'); return; }
        const r = await api('/api/importar/confirmar', {
          metodo: 'POST',
          corpo: {
            ...parametros,
            hashes_aceitos: [...aceitos],
            escolhas,
            revisado,
          },
        });
        fecharModal();
        // Lote concluído: a voz do `importar`, não a do `lancar` que o `aviso`
        // toca por padrão. É a única ação do app que grava dezenas de linhas
        // de uma vez, e ela merece o próprio timbre.
        const lotes = r.lotes?.length ?? 1;
        aviso(tr('{n} lançamento(s) importado(s) em "{conta}"{lotes}.', '{n} transactions imported into "{conta}"{lotes}.', {
          n: F.inteiro(r.gravadas), conta: r.conta, lotes: lotes > 1
            ? tr(', em {n} lotes', ', in {n} batches', { n: F.inteiro(lotes) }) : '',
        }));
        // A malha recebe o volume novo: mais lançamentos no mês, mais motas.
        await atualizar();
      }, { classe: 'botao--forte' }),
    ],
  });
}

// ===========================================================================
// AJUSTES
// ===========================================================================

TELAS.ajustes = {
  get titulo() { return tr('Ajustes', 'Settings'); },
  tecla: 'A',
  icone: 'ajustes',
  get dica() { return tr('Contas, assistente, backups e manutenção', 'Accounts, assistant, backups, and maintenance'); },
  async render() {
    const info = await api('/api/estado');
    const raiz = el('div', {});
    raiz.appendChild(cabecalhoDeTela(tr('Ajustes', 'Settings'), tr('Contas, assistente, backups e manutenção', 'Accounts, assistant, backups, and maintenance'),
      botao(tr('Nova conta', 'Add account'), () => formularioConta(null), { classe: 'botao--forte' })));

    // Contas vêm primeiro: é o único bloco desta tela que se mexe com alguma
    // frequência, e era uma aba inteira antes. O resto aqui é manutenção.
    const { no: noContas } = await comoVista(TELAS.contas, []);
    raiz.appendChild(noContas);

    raiz.appendChild(await secaoDoAssistente());

    raiz.appendChild(secao(tr('Banco de dados', 'Database'), [
      pauta([
        linha(tr('Versão do schema', 'Schema version'), `v${info.banco.versao_schema}`),
        linha(tr('Tamanho', 'Size'), F.bytes(info.banco.bytes)),
        linha(tr('Contas', 'Accounts'), String(info.banco.linhas.contas)),
        linha(tr('Lançamentos', 'Transactions'), String(info.banco.linhas.transacoes)),
        linha(tr('Categorias', 'Categories'), String(info.banco.linhas.categorias)),
        // `null` = modo hospedado, onde o caminho do volume não é para o titular
        // ver (ADR-0049 §1). O rótulo continua, dizendo por quê — sumir com a
        // linha faria a tela parecer quebrada.
        linha(tr('Arquivo', 'File'), info.banco.caminho ?? tr('no servidor', 'on the server'), 'linha__valor--esq v-fraco'),
      ]),
      tabela([
        { chave: 'nome', titulo: 'Migration' },
        { titulo: tr('Aplicada em', 'Applied on'), render: (m) => F.instante(m.aplicada_em) },
        { chave: 'duracao_ms', titulo: 'ms', num: true },
      ], info.banco.migracoes),
    ]));

    const areaIntegridade = el('div', {});
    const desenharIntegridade = (r) => {
      const ok = r.ok;
      areaIntegridade.replaceChildren(
        pauta([
          linha(tr('integrity_check', 'Database integrity'), r.banco?.ok ?? ok ? 'ok' : tr('FALHOU', 'Failed'), (r.banco?.ok ?? ok) ? 'v-pos' : 'v-neg'),
          linha(tr('foreign_key_check', 'Foreign keys'), r.banco?.ok ?? ok ? 'ok' : tr('FALHOU', 'Failed'), (r.banco?.ok ?? ok) ? 'v-pos' : 'v-neg'),
          linha(tr('Invariantes financeiras', 'Financial integrity checks'), r.invariantes ? (r.invariantes.ok ? 'ok' : tr('{n} problema(s)', '{n} issues', { n: F.inteiro(r.invariantes.problemas.length) })) : '—',
            r.invariantes?.ok === false ? 'v-neg' : 'v-pos'),
        ]),
        ...(r.invariantes?.problemas ?? []).map((p) => el('div', { class: 'aviso aviso--erro' }, [
          el('strong', { texto: `${p.regra}: ` }), descricaoDeInvariante(p),
        ])),
        ...(r.banco?.problemas ?? []).map((p) => el('div', { class: 'aviso aviso--erro', texto: descricaoDeProblemaDoBanco(p) })),
      );
    };
    desenharIntegridade(info.integridade.ok ? { ok: true, banco: info.integridade } : { ok: false, banco: info.integridade });

    raiz.appendChild(secao(tr('Integridade', 'Integrity'), [
      areaIntegridade,
      el('div', { class: 'acoes' }, [
        botao(tr('Verificar tudo agora', 'Check integrity now'), async () => {
          const r = await api('/api/integridade');
          desenharIntegridade(r);
          aviso(r.ok ? tr('Zero inconsistências.', 'No inconsistencies found.') : tr('Foram encontradas inconsistências.', 'Inconsistencies were found.'), r.ok ? 'ok' : 'erro');
        }, { classe: 'botao--forte' }),
      ]),
    ], { nota: tr('Roda PRAGMA integrity_check, foreign_key_check e todas as invariantes financeiras do app.', 'Runs PRAGMA integrity_check, foreign_key_check, and the app\'s financial integrity checks.') }));

    raiz.appendChild(info.backups.disponivel === false
      ? secao('Backups', el('p', { class: 'secao__nota', texto: tr('As cópias de segurança são cuidadas pelo operador do serviço.', 'The service operator manages backups.') }))
      : secao('Backups', [
      pauta([
        linha(tr('Nesta abertura', 'On this startup'), info.backups.ultimo_automatico ?? tr('não foi preciso', 'not needed'), info.backups.ultimo_automatico ? 'v-pos' : 'v-fraco'),
        linha(tr('Backups de rotina', 'Routine backups'), String(info.backups.total_rotina)),
        linha(tr('Pré-migração', 'Before migrations'), String(info.backups.pre_migracao.length)),
        linha(tr('Pasta', 'Folder'), info.backups.diretorio ?? tr('no servidor', 'on the server'), 'linha__valor--esq v-fraco'),
      ]),
      tabela([{ chave: 'nome', titulo: tr('Arquivo', 'File') }, { titulo: tr('Tamanho', 'Size'), num: true, render: (b) => F.bytes(b.bytes) }], info.backups.rotina),
      el('div', { class: 'acoes' }, [
        botao(tr('Gerar backup', 'Create backup'), async () => {
          const r = await api('/api/backup', { metodo: 'POST' });
          aviso(tr('Backup {arquivo} gerado.', 'Backup {arquivo} created.', { arquivo: r.criado }));
          await atualizar();
        }, { classe: 'botao--forte' }),
        botao(tr('Exportar JSON', 'Export JSON'), async () => {
          const r = await api('/api/exportar', { metodo: 'POST' });
          aviso(tr('Exportação {arquivo} gerada em dados/backups.', 'Export {arquivo} saved in dados/backups.', { arquivo: r.criado }));
        }),
      ]),
    ], { nota: tr('VACUUM INTO copia um snapshot consistente mesmo com o app aberto. Rotação: 30 recentes + 12 mensais, e nunca apaga o mais novo.', 'VACUUM INTO creates a consistent snapshot while the app is open. It keeps 30 recent and 12 monthly backups, including the latest.') }));

    raiz.appendChild(secao(tr('Preferências', 'Preferences'), pauta([
      el('div', { class: 'linha' }, [
        el('span', { class: 'linha__rotulo', texto: tr('Regime padrão', 'Default accounting method') }),
        el('span', { class: 'linha__valor' }, [seletorDeRegime()]),
      ]),
      ...Object.entries(info.configuracoes).filter(([k]) => !k.startsWith('categoria_')).map(([k, v]) => linha(k.replace(/_/g, ' '), v)),
    ])));

    const auditoria = await api('/api/auditoria', { query: { limite: 40 } });
    raiz.appendChild(secao(tr('Auditoria', 'Audit log'), tabela([
      { titulo: tr('Quando', 'When'), render: (r) => F.instante(r.timestamp) },
      { titulo: tr('Entidade', 'Entity'), render: (r) => entidadeDaAuditoria(r.entidade) },
      { titulo: tr('Ação', 'Action'), render: (r) => acaoDaAuditoria(r.acao) },
      { chave: 'entidade_id', titulo: 'ID', num: true },
      { titulo: tr('Detalhe', 'Details'), render: detalheDaAuditoria },
    ], auditoria.registros, { vazio: tr('Nenhuma alteração registrada ainda.', 'No changes logged yet.') }), {
      nota: tr('Append-only: o banco recusa UPDATE e DELETE nesta tabela. É o que responde "por que esse número mudou?".', 'The audit log is append-only and records the changes behind each figure.'),
    }));

    return raiz;
  },
};

/**
 * O assistente do Telegram, em Ajustes.
 *
 * Era uma aba inteira (a "Caixa de entrada"), e a aba existia por um motivo
 * que deixou de valer: as mensagens precisavam de um lugar para esperar
 * confirmação. Agora a confirmação acontece no próprio chat, com botão na
 * mensagem — então o que sobra aqui é configuração, que é o que Ajustes é.
 */
async function secaoDoAssistente() {
  const e = await api('/api/assistente').catch(() => null);
  if (!e) return secao(tr('Assistente', 'Assistant'), el('p', { class: 'secao__nota', texto: tr('Não foi possível ler o estado do assistente.', 'Could not load assistant status.') }));

  const ligar = async (chave, valor) => {
    await api(`/api/configuracoes/${chave}`, { metodo: 'PUT', corpo: { valor: valor ? '1' : '0' } });
    aviso(valor ? tr('Ligado. Reinicie o app para o assistente subir.', 'Enabled. Restart the app to start the assistant.') : tr('Desligado.', 'Disabled.'), 'ok');
    await atualizar();
  };

  const estadoGeral = e.laco?.rodando ? 'ok' : e.ativo ? 'atencao' : 'neutra';

  return secao(tr('Assistente do Telegram', 'Telegram assistant'), [
    el('div', { class: 'detalhe__resumo' }, [
      el('span', {}, [
        marca(e.laco?.rodando ? tr('no ar', 'online') : tr('parado', 'offline'), estadoGeral), ' ',
        e.laco?.rodando ? tr('Ligado e escutando o Telegram', 'Enabled and listening for Telegram messages')
          : e.ativo ? tr('Ligado nas configurações, mas parado: {motivo}', 'Enabled in settings but currently stopped: {motivo}', { motivo: e.laco?.motivo ?? tr('motivo desconhecido', 'unknown reason') })
            : tr('Desligado — nada sai desta máquina', 'Disabled. This device sends no messages.'),
      ]),
    ]),
    pauta([
      linha(tr('Token do bot', 'Bot token'), e.temToken ? tr('configurado', 'configured') : tr('ausente no .env', 'missing from .env'), e.temToken ? 'v-pos' : 'v-aten'),
      linha(tr('Chat autorizado', 'Authorized chat'), e.temChat ? tr('configurado', 'configured') : tr('ausente no .env', 'missing from .env'), e.temChat ? 'v-pos' : 'v-aten'),
      linha(tr('Leitura de foto por IA', 'AI photo recognition'), e.ia.pronta ? tr('ligada', 'enabled') : e.ia.ligada ? tr('ligada, sem chave', 'enabled, key missing') : tr('desligada', 'disabled'),
        e.ia.pronta ? 'v-pos' : e.ia.ligada ? 'v-aten' : 'v-fraco'),
      linha(tr('Lançadas pelo assistente', 'Added by the assistant'), String(e.lancadas ?? 0)),
    ]),
    el('div', { class: 'acoes' }, [
      botao(e.ativo ? tr('Desligar assistente', 'Disable assistant') : tr('Ligar assistente', 'Enable assistant'),
        () => ligar('assistente_ativo', !e.ativo),
        { classe: e.ativo ? 'botao--perigo' : 'botao--forte' }),
      botao(e.ia.ligada ? tr('Desligar leitura por IA', 'Disable AI recognition') : tr('Ligar leitura por IA', 'Enable AI recognition'),
        () => ligar('assistente_ia', !e.ia.ligada), { classe: 'botao--fantasma' }),
      botao(tr('Como configurar', 'Setup instructions'), () => ajudaDoAssistente(e), { classe: 'botao--fantasma' }),
    ]),
  ], {
    nota: tr('Vincule seu chat no Perfil. Envie texto ou comprovante e confira a prévia antes de confirmar.', 'Link your chat in Profile. Send a message or receipt and review the preview before confirming.'),
  });
}

function ajudaDoAssistente(estado) {
  modal(tr('Ligar o assistente do Telegram', 'Enable the Telegram assistant'), el('div', {}, [
    el('p', { class: 'secao__nota', texto: tr('O vínculo é feito no Perfil e precisa estar disponível para sua conta.', 'Link your chat in Profile if the feature is available for your account.') }),
    el('div', { class: 'passos' }, [
      passo(false, tr('Abra Perfil e Telegram', 'Open Profile, then Telegram'),
        tr('Se a conexão estiver disponível, gere um link de vínculo para sua conta.', 'Generate a link for your account when the connection is available.')),
      passo(false, tr('Abra o link no Telegram', 'Open the link in Telegram'),
        tr('Toque em Iniciar antes de o convite expirar. Volte ao app para verificar o vínculo.', 'Tap Start before the invitation expires. Return to the app to verify the connection.')),
      passo(false, tr('Envie e confira', 'Send and review'),
        tr('Envie um texto, uma foto ou um PDF suportado e confira a prévia antes de confirmar.', 'Send a message, photo, or supported PDF and review the preview before confirming.')),
      passo(false, tr('Revogue quando quiser', 'Revoke access at any time'),
        tr('Use Desvincular chat no Perfil para impedir novos envios por esse vínculo.', 'Unlink the chat in Profile to stop new messages from using this connection.')),
    ]),
    el('p', { class: 'aviso', texto: tr('Mensagens e anexos passam pelo Telegram e pelo servidor do yFinnance. O OCR lê documentos no servidor, sem um modelo externo. IA externa permanece separada e depende de disponibilidade e autorização. Desvincular não apaga o histórico do Telegram.', 'Messages and attachments pass through Telegram and the yFinnance server. Our server reads documents with OCR. External AI is a separate feature subject to availability and authorization. Unlinking keeps your Telegram history.') }),
  ]), { largura: '40rem' });
}

/** Um passo do assistente de configuração, marcado quando já está feito. */
function passo(feito, titulo, texto_) {
  return el('div', { class: `passo ${feito ? 'passo--feito' : ''}`.trim() }, [
    el('div', { class: 'passo__corpo' }, [
      el('span', { class: 'passo__titulo', texto: titulo }),
      el('span', { class: 'passo__texto', texto: texto_ }),
    ]),
  ]);
}

// ===========================================================================

// ===========================================================================
// FATURAS DE CARTÃO  (regras 6.3, 6.4 e 6.5)
// ===========================================================================

/** Cartão selecionado na tela de faturas. Guardado entre navegações. */
let cartaoAtual = null;

function cartoes() {
  return estado.contas.filter((c) => c.tipo === 'cartao_credito' && !c.arquivada);
}

const ROTULO_STATUS = {
  get aberta() { return tr('aberta', 'open'); },
  get fechada() { return tr('fechada', 'closed'); },
  get paga() { return tr('paga', 'paid'); },
  get vencida() { return tr('vencida', 'overdue'); },
  get futura_projetada() { return tr('projeção', 'projected'); },
};
const MARCA_STATUS = {
  aberta: 'atencao', fechada: '', paga: 'ok', futura_projetada: 'neutra',
};
const ROTULO_CONFIANCA = {
  get realizado() { return tr('realizado', 'actual'); },
  get alta() { return tr('certeza alta', 'high confidence'); },
  get media() { return tr('estimativa', 'estimate'); },
  get vazio() { return tr('sem lançamentos', 'no transactions'); },
};
const MARCA_CONFIANCA = {
  realizado: 'ok', alta: '', media: 'atencao', vazio: 'neutra',
};

TELAS.faturas = {
  get titulo() { return tr('Faturas', 'Card statements'); },
  tecla: 'F',
  get dica() { return tr('Faturas do cartão, parcelamentos e projeção de 12 meses', 'Card statements, installment plans, and 12-month forecast'); },

  async render(args) {
    const lista = cartoes();
    const raiz = el('div', {});

    if (lista.length === 0) {
      raiz.appendChild(cabecalhoDeTela(tr('Faturas', 'Card statements'), tr('Cartão de crédito', 'Credit card')));
      raiz.appendChild(secao(tr('Nenhum cartão', 'No cards'), vazio(
        tr('Você ainda não cadastrou um cartão de crédito', 'You haven\'t added a credit card yet'),
        tr('A fatura precisa do dia de fechamento e do dia de vencimento para saber em qual mês cada compra cai.', 'Enter a closing day and a payment due day so each purchase appears on the right monthly statement.'),
        botao(tr('Cadastrar cartão', 'Add card'), () => formularioConta(null, 'cartao_credito'), { classe: 'botao--forte' }),
      )));
      return raiz;
    }

    // `#/faturas/<id>` fixa o cartão; senão, o último usado, senão o primeiro.
    const pedido = Number(args[0]);
    if (Number.isInteger(pedido) && lista.some((c) => c.conta_id === pedido)) cartaoAtual = pedido;
    if (!lista.some((c) => c.conta_id === cartaoAtual)) cartaoAtual = lista[0].conta_id;
    const conta = contaPorId(cartaoAtual);
    const valor = (centavos) => F.moeda(centavos, conta.moeda ?? 'BRL');

    const seletor = selecao('cartao', lista.map((c) => ({ valor: c.conta_id, rotulo: c.nome })), cartaoAtual);
    seletor.addEventListener('change', () => irPara(`faturas/${seletor.value}`));

    raiz.appendChild(cabecalhoDeTela(
      tr('Faturas', 'Card statements'),
      tr('{conta} · fecha dia {fecha}, vence dia {vence} · {regime}', '{conta} · closes on day {fecha}, due on day {vence} · {regime}', { conta: conta.nome, fecha: conta.dia_fechamento, vence: conta.dia_vencimento, regime: rotuloRegime() }),
      el('div', { class: 'cab__acoes' }, [
        lista.length > 1 ? seletor : null,
        botao(tr('Vincular compras', 'Link purchases'), async () => {
          const r = await api('/api/faturas/vincular', { metodo: 'POST', corpo: { conta_id: cartaoAtual } });
          aviso(r.vinculadas === 0 ? tr('Tudo já estava vinculado.', 'All purchases were already linked.') : tr('{n} lançamento(s) vinculados à fatura certa.', '{n} transactions matched to the right statement.', { n: r.vinculadas }));
          await atualizar();
        }, { classe: 'botao--fantasma', titulo: tr('Recalcula em qual fatura cai cada compra deste cartão', 'Match each card purchase to its statement again') }),
        botao(tr('Novo parcelamento', 'Add installment plan'), () => formularioParcelamento(null, cartaoAtual), { classe: 'botao--forte' }),
      ].filter(Boolean)),
    ));

    const [{ faturas }, projecao, { parcelamentos }] = await Promise.all([
      api('/api/faturas', { query: { conta_id: cartaoAtual } }),
      api('/api/faturas/projecao', { query: { conta_id: cartaoAtual, meses: 12 } }),
      api('/api/parcelamentos', { query: { conta_id: cartaoAtual } }),
    ]);

    // Os três números que se procura ao abrir a fatura: quanto está aberto
    // agora, o que já venceu e não foi pago, e quanto do limite sobrou.
    const aberta = faturas.find((f) => f.status === 'aberta');
    const hoje = F.hojeISO();
    // O status indica o fechamento. O Fluxo de caixa apura o atraso pelo vencimento e pelo pagamento.
    const vencidas = faturas.filter((f) => f.data_vencimento && f.data_vencimento <= hoje
      && f.pagamento_transacao_id == null && (f.total_centavos ?? 0) !== 0);
    const atrasado = vencidas.reduce((s, f) => s + Math.abs(f.total_centavos ?? 0), 0);
    const usado = Math.abs(conta.saldo_centavos ?? 0);
    const limite = conta.limite_total_centavos ?? 0;

    raiz.appendChild(kpis([
      kpi({
        rotulo: tr('Fatura aberta', 'Open statement'), centavos: Math.abs(aberta?.total_centavos ?? 0), formatar: valor,
        icone: 'faturas', tom: 'marca',
        nota: aberta ? tr('fecha em {data}', 'closes on {data}', { data: F.data(aberta.data_fechamento) }) : tr('nenhuma fatura aberta', 'no open statement'),
      }),
      kpi({
        rotulo: tr('Vencido em aberto', 'Overdue and unpaid'), centavos: atrasado, formatar: valor,
        icone: 'sino', tom: atrasado > 0 ? 'neg' : 'info',
        nota: tr('{n} fatura(s) vencida(s)', '{n} overdue statements', { n: vencidas.length }),
      }),
      kpi({
        rotulo: tr('Limite usado', 'Credit used'), centavos: usado, formatar: valor,
        icone: 'cartao', tom: limite > 0 && usado / limite > 0.8 ? 'aten' : 'info',
        delta: limite > 0 ? { texto: F.percentual(usado, limite), tom: usado / limite > 0.8 ? 'neg' : '' } : null,
        nota: limite > 0 ? tr('de {limite}', 'of {limite}', { limite: valor(limite) }) : tr('limite não cadastrado', 'no credit limit set'),
      }),
      kpi({
        rotulo: tr('Parcelamentos ativos', 'Active installment plans'), texto: String(parcelamentos.filter((p) => p.parcelas_futuras > 0).length),
        icone: 'transacoes', tom: 'info',
        nota: tr('{saldo} a pagar', '{saldo} outstanding', { saldo: valor(parcelamentos.reduce((s, p) => s + Math.abs(p.restante_centavos ?? 0), 0)) }),
      }),
    ]));

    raiz.appendChild(secao(tr('Linha do tempo', 'Timeline'), linhaDoTempo(faturas, projecao, valor), {
      nota: tr('A compra entra na fatura do mês em que ela fecha. Depois do dia do fechamento, cai na seguinte ', 'A purchase appears on the statement for the month it closes. Purchases after the closing day appear on the next statement. ')
        + tr('(regra 6.4). Pagar a fatura NÃO é despesa: a despesa foi a compra (regra 6.3).', 'The expense is recorded when you make the purchase. The payment transfers money to the card.'),
    }));

    raiz.appendChild(secao(tr('Próximos 12 meses', 'Next 12 months'), tabelaDeProjecao(projecao, valor), {
      nota: tr('Realizado é o que já aconteceu. Agendado são parcelas já cadastradas — certeza alta. ', 'Actual amounts have already been recorded. Scheduled amounts come from saved installment plans. ')
        + tr('Estimado vem de assinaturas e é projeção. As três colunas são disjuntas: nada entra duas vezes.', 'Estimates come from expected subscriptions. Each charge appears in one column.'),
    }));

    raiz.appendChild(secao(tr('Parcelamentos', 'Installment plans'), parcelamentos.length === 0
      ? vazio(tr('Nenhum parcelamento neste cartão', 'No installment plans on this card'),
        tr('Cadastre uma compra parcelada e o app distribui as parcelas mês a mês, cada uma na sua fatura.', 'Add a purchase in installments to include each installment in its monthly statement.'),
        botao(tr('Novo parcelamento', 'Add installment plan'), () => formularioParcelamento(null, cartaoAtual), { classe: 'botao--forte' }))
      : tabela([
        { chave: 'descricao', titulo: tr('Compra', 'Purchase') },
        { titulo: 'Total', num: true, render: (p) => el('span', { class: F.classeValor(p.valor_total_centavos), texto: valor(p.valor_total_centavos) }) },
        { titulo: tr('Parcelas', 'Installments'), num: true, render: (p) => `${p.numero_parcelas}×` },
        { titulo: tr('Primeira', 'First'), render: (p) => F.data(p.data_primeira_parcela) },
        { titulo: tr('A vencer', 'Upcoming'), num: true, render: (p) => `${p.parcelas_futuras}` },
        { titulo: tr('Falta pagar', 'Outstanding'), num: true, render: (p) => el('span', { class: F.classeValor(p.restante_centavos), texto: valor(p.restante_centavos) }) },
        { titulo: tr('Categoria', 'Category'), render: (item) => nomeCategoria(item.categoria_id, item.categoria_nome ?? '—') },
        {
          titulo: '',
          render: (p) => el('div', { class: 'acoes-linha' }, [
            botao(tr('Ver', 'View'), () => detalheDoParcelamento(p.parcelamento_id), { classe: 'botao--fantasma botao--mini' }),
            botao(tr('Editar', 'Edit'), () => formularioParcelamento(p, cartaoAtual), { classe: 'botao--fantasma botao--mini' }),
          ]),
        },
      ], parcelamentos), {
      nota: tr('Editar um parcelamento propaga somente para as parcelas futuras e ainda não conciliadas. ', 'Editing an installment plan updates future, unreconciled installments. ')
        + tr('O passado nunca é reescrito.', 'Past installments remain in the transaction history.'),
    }));

    const naoAgrupados = await api('/api/parcelamentos/nao-agrupados', { query: { conta_id: cartaoAtual } });
    if (naoAgrupados.grupos.length) {
      raiz.appendChild(secao(tr('Parcelas importadas ainda sem agrupamento', 'Ungrouped imported installments'), tabela([
        { chave: 'descricao_original', titulo: tr('Descrição no extrato', 'Statement description') },
        { titulo: tr('Encontradas', 'Found'), num: true, render: (g) => tr('{n} de {total}', '{n} of {total}', { n: g.encontradas, total: g.parcela_total }) },
        { titulo: tr('Período', 'Period'), render: (g) => `${F.data(g.primeira)} – ${F.data(g.ultima)}` },
        { titulo: tr('Soma', 'Sum'), num: true, render: (g) => el('span', { class: F.classeValor(g.soma), texto: valor(g.soma) }) },
      ], naoAgrupados.grupos), {
        nota: tr('Estes lançamentos foram importados com "n/N" na descrição mas não pertencem a um parcelamento ', 'These imported transactions have “n/N” in the description and are missing an installment plan. ')
          + tr('cadastrado. Cadastrar o parcelamento faz a projeção enxergar as parcelas que ainda não vieram.', 'Add the plan to include the remaining installments in the forecast.'),
      }));
    }

    return raiz;
  },
};

/**
 * A linha do tempo é a tela principal do cartão: passadas, a atual e as
 * projetadas, na mesma régua, com o total de cada uma.
 */
function linhaDoTempo(faturas, projecao, valor) {
  // Mês projetado e VAZIO não entra na linha do tempo: doze linhas de
  // "R$ 0,00 — sem lançamentos" empurram para fora da tela justamente as
  // faturas que interessam. A tabela de projeção logo abaixo já mostra os
  // doze meses, zerados inclusive.
  const projetadasSoltas = projecao.projecoes
    .filter((p) => !faturas.some((f) => f.mes_referencia === p.mes_referencia))
    .filter((p) => p.total_previsto_centavos !== 0)
    .map((p) => ({
      fatura_id: null,
      mes_referencia: p.mes_referencia,
      data_fechamento: p.data_fechamento,
      data_vencimento: p.data_vencimento,
      status: 'futura_projetada',
      total_centavos: p.total_previsto_centavos,
      qtd_lancamentos: 0,
      total_pago_centavos: 0,
      pagamento_transacao_id: null,
      __projetada: true,
    }));

  const linhas = [...faturas, ...projetadasSoltas]
    .sort((a, b) => (a.mes_referencia < b.mes_referencia ? 1 : -1));

  if (linhas.length === 0) {
    return vazio(tr('Nenhuma fatura ainda', 'No statements yet'),
      tr('Importe o extrato do cartão ou lance uma compra, e a fatura do mês aparece aqui.', 'Import a card statement or add a purchase to see the month\'s statement here.'),
      botao(tr('Importar', 'Import'), () => irPara('importar'), { classe: 'botao--forte' }));
  }

  const limite = projecao.conta.limite_total_centavos;
  const maior = Math.max(1, ...linhas.map((f) => Math.abs(f.total_centavos)));

  return tabela([
    { titulo: tr('Mês', 'Month'), render: (f) => F.mesExtenso(f.mes_referencia) },
    { titulo: tr('Fecha', 'Closes'), render: (f) => F.data(f.data_fechamento) },
    { titulo: tr('Vence', 'Due'), render: (f) => F.data(f.data_vencimento) },
    {
      titulo: tr('Situação', 'Status'),
      render: (f) => el('span', { class: 'acoes-linha' }, [
        marca(ROTULO_STATUS[f.status] ?? f.status, MARCA_STATUS[f.status] ?? ''),
        f.__projetada ? marca(tr('sem lançamentos', 'no transactions'), 'neutra') : null,
      ].filter(Boolean)),
    },
    {
      titulo: 'Total',
      num: true,
      render: (f) => el('span', {
        class: `destaque ${F.classeValor(f.total_centavos)}`,
        texto: valor(f.total_centavos),
      }),
    },
    { titulo: tr('Lanç.', 'Transactions'), num: true, render: (f) => (f.__projetada ? '—' : String(f.qtd_lancamentos)) },
    {
      titulo: limite ? tr('Do limite', 'Of credit limit') : tr('Proporção', 'Share'),
      render: (f) => barra(Math.abs(f.total_centavos) / (limite || maior), {
        rotulo: limite ? F.percentual(Math.abs(f.total_centavos), limite) : valor(f.total_centavos),
        classe: limite && Math.abs(f.total_centavos) > limite * 0.9 ? 'barra--erro' : '',
      }),
    },
    {
      titulo: tr('Pago', 'Paid'),
      num: true,
      render: (f) => (f.pagamento_transacao_id
        ? el('span', { class: 'v-pos', texto: valor(f.total_pago_centavos) })
        : el('span', { class: 'v-fraco', texto: '—' })),
    },
    {
      titulo: '',
      render: (f) => (f.__projetada ? null : el('div', { class: 'acoes-linha' }, [
        botao(tr('Abrir', 'Open'), () => detalheDaFatura(f.fatura_id), { classe: 'botao--fantasma botao--mini' }),
        f.pagamento_transacao_id
          ? botao(tr('Desfazer pagto.', 'Undo payment'), async () => {
            const ok = await confirmar(tr('Desfazer pagamento', 'Undo payment'),
              tr('As duas pernas do pagamento da fatura {mes} serão removidas. ', 'Both transactions for the {mes} statement payment will be removed. ', { mes: F.mesExtenso(f.mes_referencia) })
              + tr('A dívida do cartão volta a aparecer.', 'The outstanding card balance will return.'), { rotuloConfirmar: tr('Desfazer', 'Undo'), perigo: true });
            if (!ok) return;
            await api(`/api/faturas/${f.fatura_id}/pagamento`, { metodo: 'DELETE' });
            aviso(tr('Pagamento desfeito.', 'Payment undone.'));
            await atualizar();
          }, { classe: 'botao--fantasma botao--mini' })
          // Fatura que ainda não fechou não se paga: o valor ainda vai mudar.
          // "aberta" continua pagável — pagar adiantado é comum.
          : f.status === 'futura_projetada'
            ? null
            : botao(tr('Pagar', 'Pay'), () => formularioPagamento(f), { classe: 'botao--forte botao--mini' }),
      ].filter(Boolean))),
    },
  ], linhas);
}

function tabelaDeProjecao(projecao, valor) {
  return tabela([
    { titulo: tr('Mês', 'Month'), render: (p) => F.mesCurto(p.mes_referencia) },
    { titulo: tr('Vence', 'Due'), render: (p) => F.data(p.data_vencimento) },
    { titulo: tr('Realizado', 'Actual'), num: true, render: (p) => el('span', { class: F.classeValor(p.realizado_centavos), texto: valor(p.realizado_centavos) }) },
    { titulo: tr('Agendado', 'Scheduled'), num: true, render: (p) => el('span', { class: F.classeValor(p.agendado_centavos), texto: valor(p.agendado_centavos) }) },
    { titulo: tr('Estimado', 'Estimated'), num: true, render: (p) => el('span', { class: `v-fraco ${F.classeValor(p.estimado_centavos)}`, texto: valor(p.estimado_centavos) }) },
    {
      titulo: tr('Previsto', 'Forecast'),
      num: true,
      render: (p) => el('span', { class: `destaque ${F.classeValor(p.total_previsto_centavos)}`, texto: valor(p.total_previsto_centavos) }),
    },
    {
      titulo: tr('Confiança', 'Confidence'),
      render: (p) => marca(ROTULO_CONFIANCA[p.confianca] ?? p.confianca, MARCA_CONFIANCA[p.confianca] ?? ''),
    },
    {
      titulo: tr('Composição', 'Breakdown'),
      render: (p) => {
        const n = p.componentes.parcelas.length;
        const a = p.componentes.assinaturas.length;
        if (n === 0 && a === 0) return '—';
        const partes = [];
        if (n) partes.push(tr('{n} parcela(s)', '{n} installments', { n }));
        if (a) partes.push(tr('{n} assinatura(s)', '{n} subscriptions', { n: a }));
        return el('span', {
          title: p.componentes.parcelas.map((x) => `${x.descricao} ${x.parcela} — ${valor(x.valor_centavos)}`).join('\n'),
          texto: partes.join(' · '),
        });
      },
    },
  ], projecao.projecoes);
}

async function detalheDaFatura(faturaId) {
  const f = await api(`/api/faturas/${faturaId}`);
  const valor = (centavos) => F.moeda(centavos, moedaDaLinha(f));
  const corpo = el('div', {});

  corpo.appendChild(pauta([
    linha(tr('Fechamento', 'Closing date'), F.data(f.data_fechamento)),
    linha(tr('Vencimento', 'Due date'), F.data(f.data_vencimento)),
    linha(tr('Situação', 'Status'), ROTULO_STATUS[f.status] ?? f.status),
    linha(tr('Lançamentos', 'Transactions'), String(f.qtd_lancamentos)),
    linha('Total', valor(f.total_centavos), `destaque ${F.classeValor(f.total_centavos)}`),
    linha(tr('Sendo em parcelas', 'Of which in installments'), valor(f.total_parcelas_centavos)),
    f.pagamento_transacao_id ? linha(tr('Pago em', 'Paid on'), F.data(f.pagamento?.data)) : null,
    f.pagamento_transacao_id ? linha(tr('Valor pago', 'Amount paid'), valor(f.total_pago_centavos), 'v-pos') : null,
  ].filter(Boolean)));

  if (f.parcelas.length) {
    corpo.appendChild(el('h4', { class: 'secao__titulo', texto: tr('Parcelas que compõem esta fatura', 'Installments on this statement') }));
    corpo.appendChild(tabela([
      { chave: 'compra', titulo: tr('Compra', 'Purchase') },
      { titulo: tr('Parcela', 'Installment'), render: (p) => `${p.parcela_numero}/${p.parcela_total}` },
      { titulo: tr('Total da compra', 'Purchase total'), num: true, render: (p) => valor(p.valor_total_centavos) },
      { titulo: tr('Nesta fatura', 'On this statement'), num: true, render: (p) => el('span', { class: F.classeValor(p.valor_centavos), texto: valor(p.valor_centavos) }) },
    ], f.parcelas));
  }

  corpo.appendChild(el('h4', { class: 'secao__titulo', texto: tr('Todos os lançamentos', 'All transactions') }));
  corpo.appendChild(tabela([
    { titulo: tr('Data', 'Date'), render: (t) => F.data(t.data) },
    { chave: 'descricao', titulo: tr('Descrição', 'Description') },
    { titulo: tr('Categoria', 'Category'), render: (item) => nomeCategoria(item.categoria_id, item.categoria_nome ?? '—') },
    { titulo: tr('Valor', 'Amount'), num: true, render: (t) => el('span', { class: F.classeValor(t.valor_centavos), texto: valor(t.valor_centavos) }) },
  ], f.lancamentos, { vazio: tr('Nenhum lançamento nesta fatura ainda.', 'There are no transactions on this statement yet.') }));

  modal(tr('Fatura de {mes} — {conta}', '{mes} statement — {conta}', { mes: F.mesExtenso(f.mes_referencia), conta: f.conta_nome }), corpo, {
    largura: '54rem',
    acoes: [
      botao(tr('Ver na lista de lançamentos', 'View in transactions'), () => {
        fecharModal();
        irPara(`transacoes/conta/${f.conta_id}`);
      }, { classe: 'botao--fantasma' }),
      f.pagamento_transacao_id ? null : botao(tr('Registrar pagamento', 'Record payment'), () => formularioPagamento(f), { classe: 'botao--forte' }),
    ].filter(Boolean),
  });
}

/**
 * Registro do pagamento. O texto do formulário diz, na tela, por que o total
 * de despesas não vai mudar — é a regra que mais confunde em app financeiro.
 */
function formularioPagamento(f) {
  const valor = (centavos) => F.moeda(centavos, moedaDaLinha(f));
  const origens = opcoesConta({ incluirVazio: false }).filter((o) => {
    const c = contaPorId(o.valor);
    return c && c.tipo !== 'cartao_credito';
  });

  if (origens.length === 0) {
    aviso(tr('Cadastre uma conta corrente para registrar o pagamento da fatura.', 'Add a checking account to record the card payment.'), 'erro');
    return;
  }

  const corpo = el('div', { class: 'formulario' });
  corpo.append(
    campo(tr('Conta de origem', 'Pay from'), selecao('conta_origem_id', origens, origens[0].valor), {
      dica: tr('De onde o dinheiro saiu para pagar a fatura.', 'The account used to pay the card statement.'),
    }),
    campo(tr('Data do pagamento', 'Payment date'), dataInput('data', f.data_vencimento)),
    campo(tr('Valor pago', 'Amount paid'), numeroInput('valor_centavos', F.paraCampo(Math.abs(f.total_centavos))), {
      dica: tr('Por padrão, o total da fatura. Mude se você pagou parcial ou com juros.', 'Defaults to the statement total. Adjust it for a partial payment or interest.'),
    }),
    campo(tr('Forma', 'Payment method'), selecao('metodo', [
      { valor: 'boleto', rotulo: 'Boleto' },
      { valor: 'pix', rotulo: 'Pix' },
      { valor: 'debito', rotulo: tr('Débito automático', 'Automatic debit') },
      { valor: 'ted', rotulo: 'TED' },
    ], 'boleto')),
    el('p', { class: 'secao__nota', texto:
      tr('Isto NÃO é uma despesa. O pagamento é uma transferência da conta de origem para o cartão — a despesa ', 'The payment transfers money from the selected account to the card. ')
      + tr('foi cada compra, no mês em que ela aconteceu. O total de despesas do mês não vai mudar (regra 6.3).', 'Each purchase counts toward expenses in the month it occurred.') }),
  );

  modal(tr('Pagar a fatura de {mes}', 'Pay the {mes} statement', { mes: F.mesExtenso(f.mes_referencia) }), corpo, {
    acoes: [
      botao(tr('Cancelar', 'Cancel'), fecharModal, { classe: 'botao--fantasma' }),
      botao(tr('Registrar pagamento', 'Record payment'), async () => {
        const r = await api(`/api/faturas/${f.fatura_id}/pagamento`, {
          metodo: 'POST',
          corpo: {
            conta_origem_id: Number(val(corpo, 'conta_origem_id')),
            data: val(corpo, 'data'),
            valor_centavos: lerValor(corpo, 'valor_centavos'),
            metodo: val(corpo, 'metodo'),
          },
        });
        fecharModal();
        aviso(r.diferenca_centavos === 0
          ? tr('Pagamento registrado. A fatura está quitada.', 'Payment recorded. The statement is fully paid.')
          : tr('Pagamento registrado. Diferença de {valor} em relação ao total.', 'Payment recorded. Difference from the statement total: {valor}.', { valor: valor(r.diferenca_centavos) }),
        r.diferenca_centavos === 0 ? 'ok' : 'atencao');
        await atualizar();
      }, { classe: 'botao--forte' }),
    ],
  });
}

export async function detalheDoParcelamento(id, visivel = () => true) {
  const p = await api(`/api/parcelamentos/${id}`);
  if (!visivel()) return;
  const valor = (centavos) => F.moeda(centavos, moedaDaLinha(p));
  const corpo = el('div', {});

  corpo.appendChild(pauta([
    linha(tr('Total da compra', 'Purchase total'), valor(p.valor_total_centavos), `destaque ${F.classeValor(p.valor_total_centavos)}`),
    linha(tr('Parcelas', 'Installments'), `${p.numero_parcelas}×`),
    linha(tr('Soma das parcelas', 'Sum of installments'), valor(p.soma_parcelas),
      p.soma_parcelas === p.valor_total_centavos ? 'v-pos' : 'v-neg'),
    linha(tr('Primeira', 'First'), F.data(p.data_primeira_parcela)),
  ]));

  if (p.soma_parcelas !== p.valor_total_centavos) {
    corpo.appendChild(el('div', { class: 'aviso aviso--erro' }, [
      el('strong', { texto: tr('A soma das parcelas não fecha com o total. ', 'The installments do not add up to the purchase total. ') }),
      tr('Isto é um defeito, não um arredondamento. Rode "Verificar integridade" em Ajustes.', 'Run “Check integrity” in Settings to investigate the discrepancy.'),
    ]));
  }

  corpo.appendChild(tabela([
    { titulo: '#', render: (x) => `${x.parcela_numero}/${x.parcela_total}` },
    { titulo: tr('Competência', 'Accrual date'), render: (x) => F.data(x.data) },
    { titulo: tr('Fatura', 'Statement'), render: (x) => (x.fatura_mes ? F.mesCurto(x.fatura_mes) : '—') },
    { titulo: tr('Caixa', 'Cash date'), render: (x) => F.data(x.data_caixa) },
    { titulo: tr('Valor', 'Amount'), num: true, render: (x) => el('span', { class: F.classeValor(x.valor_centavos), texto: valor(x.valor_centavos) }) },
    { titulo: tr('Conferida', 'Reconciled'), render: (x) => (x.conciliado ? marca(tr('sim', 'yes'), 'ok') : marca(tr('não', 'no'), 'neutra')) },
  ], p.parcelas));

  modal(p.descricao, corpo, {
    largura: '48rem',
    acoes: [botao(tr('Fechar', 'Close'), fecharModal, { classe: 'botao--fantasma' })],
  });
}

function formularioParcelamento(p, contaId) {
  const edicao = !!p;
  const enviar = edicao ? null : criarEnvioIdempotente(api, '/api/parcelamentos');
  const corpo = el('div', { class: 'formulario' });

  if (edicao) {
    corpo.append(
      campo(tr('Descrição', 'Description'), texto('descricao', p.descricao)),
      campo(tr('Categoria', 'Category'), selecao('categoria_id', opcoesCategoria(), p.categoria_id ?? '')),
      campo(tr('Observação', 'Note'), texto('observacao', p.observacao ?? '')),
      el('p', { class: 'secao__nota', texto:
        tr('Valor, número de parcelas e data não são editáveis: mudá-los reescreveria o passado. ', 'The amount, installment count, and date are fixed to preserve past transactions. ')
        + tr('A edição propaga apenas para as parcelas futuras e ainda não conciliadas (regra 6.5).', 'Changes apply to future, unreconciled installments.') }),
    );
  } else {
    corpo.append(
      campo(tr('Descrição', 'Description'), texto('descricao', '', { placeholder: tr('Notebook', 'Laptop') })),
      campo(tr('Conta', 'Account'), selecao('conta_id', opcoesConta({ incluirVazio: false }), contaId)),
      campo(tr('Valor total da compra', 'Total purchase amount'), numeroInput('valor_total_centavos', '', { placeholder: F.paraCampo(300000) }), {
        dica: tr('O valor cheio. O app divide em parcelas e garante que a soma feche exata.', 'Enter the full amount. The installments will add up to that amount.'),
      }),
      campo(tr('Número de parcelas', 'Number of installments'), texto('numero_parcelas', '', { inputmode: 'numeric', placeholder: '10' })),
      campo(tr('Data da primeira parcela', 'First installment date'), dataInput('data_primeira_parcela', F.hojeISO())),
      campo(tr('Categoria', 'Category'), selecao('categoria_id', opcoesCategoria(), '')),
      campo(tr('Observação', 'Note'), texto('observacao', '')),
      el('p', { class: 'secao__nota', texto:
        tr('O total NÃO entra como despesa do mês da compra. Cada parcela é despesa do seu próprio mês, ', 'Each installment is recorded as an expense in its own month. ')
        + tr('e num cartão cada uma cai na fatura correspondente (regra 6.5).', 'Card installments appear on the corresponding monthly statement.') }),
    );
  }

  const salvar = async () => {
    if (edicao) {
      const r = await api(`/api/parcelamentos/${p.parcelamento_id}`, {
        metodo: 'PUT',
        corpo: {
          descricao: val(corpo, 'descricao'),
          categoria_id: val(corpo, 'categoria_id') || null,
          observacao: val(corpo, 'observacao'),
        },
      });
      fecharModal();
      aviso(tr('Atualizado. {alteradas} parcela(s) futuras alteradas, {preservadas} preservadas.', 'Updated. {alteradas} future installments changed, {preservadas} kept as recorded.', { alteradas: r.propagadas, preservadas: r.preservadas }));
    } else {
      await enviar(() => ({
          descricao: val(corpo, 'descricao'),
          conta_id: Number(val(corpo, 'conta_id')),
          valor_total_centavos: lerValor(corpo, 'valor_total_centavos'),
          numero_parcelas: Number(val(corpo, 'numero_parcelas')),
          data_primeira_parcela: val(corpo, 'data_primeira_parcela'),
          categoria_id: val(corpo, 'categoria_id') || null,
          observacao: val(corpo, 'observacao'),
      }));
      fecharModal();
      aviso(tr('Parcelamento criado, com uma parcela por mês.', 'Installment plan added with one installment per month.'));
    }
    await atualizar();
  };

  modal(edicao ? tr('Editar parcelamento', 'Edit installment plan') : tr('Novo parcelamento', 'Add installment plan'), corpo, {
    acoes: [
      edicao ? botao(tr('Excluir', 'Delete'), async () => {
        const ok = await confirmar(tr('Excluir parcelamento', 'Delete installment plan'),
          tr('As {n} parcelas de "{descricao}" serão removidas. ', 'The {n} installments for "{descricao}" will be removed. ', { n: p.numero_parcelas, descricao: p.descricao })
          + tr('Parcelas já conferidas com o extrato impedem a exclusão.', 'A plan with reconciled installments cannot be deleted.'),
          { rotuloConfirmar: tr('Excluir tudo', 'Delete all'), perigo: true });
        if (!ok) return;
        await api(`/api/parcelamentos/${p.parcelamento_id}`, { metodo: 'DELETE' });
        fecharModal();
        aviso(tr('Parcelamento excluído.', 'Installment plan deleted.'));
        await atualizar();
      }, { classe: 'botao--perigo' }) : null,
      botao(tr('Cancelar', 'Cancel'), fecharModal, { classe: 'botao--fantasma' }),
      botao(tr('Salvar', 'Save'), salvar, { classe: 'botao--forte' }),
    ].filter(Boolean),
  });
}

// ===========================================================================
// RELATÓRIOS  (secao 8)
// ===========================================================================

const RELATORIOS_UI = [
  { nome: 'por_categoria', get titulo() { return tr('Gasto por categoria', 'Spending by category'); }, get dica() { return tr('Para onde o dinheiro foi, com as subcategorias somando no pai', 'See your spending, with subcategories rolled into their parent categories'); } },
  { nome: 'receita_para_categoria', get titulo() { return tr('Da receita para o gasto', 'Income and spending'); }, get dica() { return tr('Quanto entrou, quanto saiu e a taxa de poupança', 'Inflows, outflows, and savings rate'); } },
  { nome: 'serie_temporal', get titulo() { return tr('Evolução no tempo', 'Trends over time'); }, get dica() { return tr('Entradas, saídas e média móvel', 'Inflows, outflows, and moving average'); } },
  { nome: 'essencial_discricionario', get titulo() { return tr('Essencial vs. discricionário', 'Essential vs. discretionary'); }, get dica() { return tr('Quanto do gasto é indispensável', 'See how much of your spending is essential'); } },
  { nome: 'comparativo', get titulo() { return tr('Comparativo com o período anterior', 'Comparison with the previous period'); }, get dica() { return tr('O que subiu, o que caiu, o que é novo', 'See what increased, decreased, or appeared'); } },
  { nome: 'contrapartes', get titulo() { return tr('Maiores contrapartes', 'Top payees'); }, get dica() { return tr('Onde você mais gasta', 'See where you spend the most'); } },
  { nome: 'dia_da_semana', get titulo() { return tr('Por dia da semana', 'By day of the week'); }, get dica() { return tr('A semana começa no domingo', 'Weeks start on Sunday'); } },
  // A oitava é a projeção, que vinha de uma aba própria (`TELAS.fluxo`).
  { nome: 'fluxo', get titulo() { return tr('Projeção de caixa (12 meses)', 'Cash flow forecast (12 months)'); }, get dica() { return tr('Quanto vou ter na conta nos próximos meses', 'See how much cash you may have in the coming months'); } },
];

/** O seletor de relatório, usado pela tela normal e pela vista de projeção. */
function seletorDeRelatorio(contexto = null) {
  const disponiveis = RELATORIOS_UI.filter((r) => !contexto || analisePermitida(r.nome, contexto.tipo));
  const s = selecao('relatorio', disponiveis.map((r) => ({ valor: r.nome, rotulo: r.titulo })), filtroRelatorio.relatorio,
    { class: 'entrada entrada--regime' });
  s.addEventListener('change', () => {
    filtroRelatorio.relatorio = s.value;
    irPara(contexto ? `relatorios/${s.value}/periodo/${contexto.tipo}/${contexto.de}/${contexto.ate}` : `relatorios/${s.value}`);
  });
  return s;
}

const filtroRelatorio = { relatorio: 'por_categoria', de: null, ate: null, conta_id: '' };

TELAS.relatorios = {
  get titulo() { return tr('Relatórios', 'Reports'); },
  tecla: 'E',
  get dica() { return tr('As sete análises, todas respeitando o regime ativo', 'Seven reports based on the selected accounting method'); },

  async render(args) {
    // Vindo de "Ver mais análises" no Resumo: o período escolhido lá manda aqui,
    // sem mexer no recorte guardado do favorito direto de Relatórios.
    const contexto = contextoDeAnalise(args, RELATORIOS_UI.map((r) => r.nome));
    if (contexto) filtroRelatorio.relatorio = contexto.relatorio;
    else if (args[0] && RELATORIOS_UI.some((r) => r.nome === args[0])) filtroRelatorio.relatorio = args[0];

    // A projeção de caixa entra aqui como oitava análise. Ela é a única que
    // olha para a FRENTE, e por isso não usa o filtro de período das outras —
    // pedir "de/até" a uma projeção de 12 meses não quer dizer nada.
    if (args[0] === 'fluxo' || filtroRelatorio.relatorio === 'fluxo') {
      filtroRelatorio.relatorio = 'fluxo';
      const { no, acoes, subtitulo } = await comoVista(TELAS.fluxo, []);
      const raiz = el('div', {});
      raiz.appendChild(cabecalhoDeTela(tr('Relatórios', 'Reports'), subtitulo, acoes));
      raiz.appendChild(el('div', { class: 'abas' }, [seletorDeRelatorio(contexto)]));
      raiz.appendChild(no);
      return raiz;
    }

    const mes = F.mesAtual();
    filtroRelatorio.de ??= `${mes}-01`;
    filtroRelatorio.ate ??= ultimoDiaDoMesTela(mes);
    const de = contexto?.de ?? filtroRelatorio.de;
    const ate = contexto?.ate ?? filtroRelatorio.ate;

    const escolhido = RELATORIOS_UI.find((r) => r.nome === filtroRelatorio.relatorio);
    const contaId = filtroRelatorio.conta_id;
    const raiz = el('div', {});

    raiz.appendChild(cabecalhoDeTela(tr('Relatórios', 'Reports'),
      tr('{titulo} · {de} a {ate} · {regime}', '{titulo} · {de} to {ate} · {regime}', { titulo: escolhido.titulo, de: F.data(de), ate: F.data(ate), regime: rotuloRegime() }),
      seletorDeRegime()));

    // --- filtro -------------------------------------------------------------
    const formulario = el('div', { class: 'filtro' });
    const selRelatorio = seletorDeRelatorio(contexto);
    selRelatorio.className = 'entrada';

    formulario.append(
      campo(tr('Relatório', 'Report'), selRelatorio),
      campo(tr('De', 'From'), dataInput('de', de)),
      campo(tr('Até', 'To'), dataInput('ate', ate)),
      campo(tr('Conta', 'Account'), selecao('conta_id', opcoesConta({ incluirVazio: true }), filtroRelatorio.conta_id)),
    );

    const atalhos = el('div', { class: 'filtro__acoes' }, [
      botao(tr('Mês atual', 'This month'), () => aplicarPeriodo(`${mes}-01`, ultimoDiaDoMesTela(mes)), { classe: 'botao--fantasma botao--mini' }),
      botao(tr('Mês anterior', 'Previous month'), () => {
        const m = F.somarMesesNoMes(mes, -1);
        aplicarPeriodo(`${m}-01`, ultimoDiaDoMesTela(m));
      }, { classe: 'botao--fantasma botao--mini' }),
      botao(tr('Ano', 'Year'), () => aplicarPeriodo(`${mes.slice(0, 4)}-01-01`, `${mes.slice(0, 4)}-12-31`), { classe: 'botao--fantasma botao--mini' }),
      botao(tr('12 meses', '12 months'), () => aplicarPeriodo(`${F.somarMesesNoMes(mes, -11)}-01`, ultimoDiaDoMesTela(mes)), { classe: 'botao--fantasma botao--mini' }),
      botao(tr('Aplicar', 'Apply'), () => {
        filtroRelatorio.de = val(formulario, 'de');
        filtroRelatorio.ate = val(formulario, 'ate');
        filtroRelatorio.conta_id = val(formulario, 'conta_id');
        recarregarRecorte();
      }, { classe: 'botao--forte' }),
    ]);

    function aplicarPeriodo(novoDe, novoAte) {
      filtroRelatorio.de = novoDe;
      filtroRelatorio.ate = novoAte;
      recarregarRecorte();
    }
    // Mudar o recorte à mão sai do contexto do Resumo e volta ao favorito direto.
    function recarregarRecorte() {
      if (contexto) irPara(`relatorios/${filtroRelatorio.relatorio}`);
      else navegar(rotaAtual(), { forcar: true });
    }

    raiz.appendChild(secao(tr('Recorte', 'Filters'), [formulario, atalhos], { nota: escolhido.dica }));

    // --- resultado ----------------------------------------------------------
    const dados = await api(`/api/relatorios/${filtroRelatorio.relatorio}`, {
      query: {
        de,
        ate,
        regime: estado.regime,
        conta_id: contaId || undefined,
      },
    });

    raiz.appendChild(desenharRelatorio(dados, { ...escolhido, moeda: moedaDaConta(contaId) }));
    return raiz;
  },
};

function ultimoDiaDoMesTela(mesRef) {
  const ano = Number(mesRef.slice(0, 4));
  const mes = Number(mesRef.slice(5, 7));
  const bissexto = (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
  const dias = [31, bissexto ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mes - 1];
  return `${mesRef}-${String(dias).padStart(2, '0')}`;
}

/** Cabeçalho comum: o regime SEMPRE visível, e o botão de CSV. */
function comExportacao(dados, titulo, colunas, linhas, conteudo) {
  const acoes = botao(tr('Exportar CSV', 'Export CSV'), () => {
    baixarCsv(`${dados.relatorio}-${dados.periodo.inicio}-a-${dados.periodo.fim}.csv`, colunas, linhas);
    aviso(tr('{n} linha(s) exportadas.', '{n} rows exported.', { n: linhas.length }));
  }, { classe: 'botao--fantasma', desabilitado: linhas.length === 0 });

  return secao(titulo, conteudo, {
    acoes,
    nota: tr('Regime de {metodo} · ', 'Accounting method: {metodo} · ', { metodo: dados.regime === 'caixa' ? tr('caixa', 'cash basis') : tr('competência', 'accrual basis') })
      + tr('{de} a {ate}. ', '{de} to {ate}. ', { de: F.data(dados.periodo.inicio), ate: F.data(dados.periodo.fim) })
      + tr('Transferências entre contas e pagamentos de fatura ficam fora (regras 6.2 e 6.3).', 'This report excludes transfers between accounts and credit card payments.'),
  });
}

function desenharRelatorio(d, meta) {
  switch (d.relatorio) {
    case 'por_categoria': return relatorioPorCategoria(d, meta);
    case 'receita_para_categoria': return relatorioReceita(d, meta);
    case 'serie_temporal': return relatorioSerie(d, meta);
    case 'essencial_discricionario': return relatorioEssencial(d, meta);
    case 'comparativo': return relatorioComparativo(d, meta);
    case 'contrapartes': return relatorioContrapartes(d, meta);
    case 'dia_da_semana': return relatorioDiaDaSemana(d, meta);
    default: return vazio(tr('Relatório desconhecido', 'Unknown report'), d.relatorio);
  }
}

/**
 * Lançamentos de uma linha de `por_categoria`.
 *
 * `exata: i.nivel === 1` — a linha-filha é uma categoria só; a linha-pai já
 * soma as filhas dentro dela, então o detalhe do pai tem de incluí-las.
 */
function gastosDaCategoria(d, i) {
  return lancamentosDaLinha({
    categoriaId: i.categoria_id,
    exata: i.nivel === 1,
    sentido: 'saida',
    de: d.periodo.inicio,
    ate: d.periodo.fim,
    contaId: filtroRelatorio.conta_id,
  });
}

function relatorioPorCategoria(d, meta) {
  const valor = (centavos) => F.moeda(centavos, meta.moeda);
  const planas = [];
  for (const i of d.itens) {
    planas.push({ ...i, nivel: 0 });
    for (const f of i.filhas) planas.push({ ...f, nivel: 1, participacao: d.total_gasto_centavos > 0 ? f.gasto_centavos / d.total_gasto_centavos : 0 });
  }

  const conteudo = d.itens.length === 0
    ? vazio(tr('Nenhum gasto no período', 'No spending in this period'), tr('Ajuste o recorte acima ou importe seus lançamentos.', 'Adjust the filters or import your transactions.'))
    : [
      pauta([linha(tr('Total gasto', 'Total spent'), valor(-d.total_gasto_centavos), 'destaque v-neg')]),
      tabela([
        {
          titulo: tr('Categoria', 'Category'),
          render: (i) => (i.nivel === 1
            ? el('span', { class: 'cat-filha' }, [el('span', { class: 'v-fraco', texto: '↳ ' }), categoriaDoRelatorio(i)])
            : el('strong', { texto: categoriaDoRelatorio(i) })),
        },
        { titulo: 'Total', num: true, render: (i) => el('span', { class: 'v-neg', texto: valor(-i.gasto_centavos) }) },
        { titulo: tr('Lanç.', 'Transactions'), num: true, render: (i) => String(i.quantidade) },
        {
          titulo: tr('Média', 'Average'),
          num: true,
          render: (i) => valor(-Math.round(i.gasto_centavos / Math.max(1, i.quantidade))),
        },
        {
          titulo: tr('Participação', 'Share'),
          render: (i) => barra(i.participacao, { rotulo: F.percentual(i.gasto_centavos, d.total_gasto_centavos, 1) }),
        },
        { titulo: '', render: (i) => (i.nivel === 0 && i.essencial ? marca('essencial', 'ok') : '') },
      ], planas, {
        previa: async (i) => previaDeContrapartes(await gastosDaCategoria(d, i), { titulo: categoriaDoRelatorio(i) }),
        detalhe: async (i) => detalheDeLancamentos(await gastosDaCategoria(d, i), {
          // Só o VALOR é conferido. `quantidade` neste relatório é `count(*)`
          // do grupo inteiro — inclui os lançamentos POSITIVOS da categoria
          // (um estorno, por exemplo), que o detalhe de gasto não lista. Casar
          // as duas contagens acusaria divergência onde não há.
          esperadoCentavos: i.gasto_centavos,
        }),
      }),
    ];

  return comExportacao(d, meta.titulo, [
    { titulo: tr('Categoria', 'Category'), valor: (i) => (i.nivel === 1 ? `  ${categoriaDoRelatorio(i)}` : categoriaDoRelatorio(i)) },
    { titulo: tr('Gasto', 'Spent'), valor: (i) => csvValor(i.gasto_centavos) },
    { titulo: tr('Lançamentos', 'Transactions'), valor: (i) => i.quantidade },
    { titulo: tr('Participação', 'Share'), valor: (i) => F.decimal(i.participacao * 100, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false }) },
  ], planas, conteudo);
}

/**
 * Lançamentos de uma linha de `receita_para_categoria`.
 *
 * `exata: true` sempre: este relatório agrupa por `categoria_id` cru, sem
 * juntar filha no pai. Incluir as subcategorias traria lançamentos que a linha
 * clicada não conta — o detalhe mostraria mais do que o total que ele explica.
 */
function entradasOuSaidas(d, linhaAgregada, sentido) {
  return lancamentosDaLinha({
    categoriaId: linhaAgregada.categoria_id,
    exata: true,
    sentido,
    de: d.periodo.inicio,
    ate: d.periodo.fim,
    contaId: filtroRelatorio.conta_id,
  });
}

function relatorioReceita(d, meta) {
  const valor = (centavos) => F.moeda(centavos, meta.moeda);
  const conteudo = [
    pauta([
      linha(tr('Entrou', 'Money in'), valor(d.total_receita_centavos), 'destaque v-pos'),
      linha(tr('Saiu', 'Money out'), valor(-d.total_gasto_centavos), 'destaque v-neg'),
      linha(tr('Sobrou', 'Amount left'), valor(d.nao_gasto_centavos), `destaque ${F.classeValor(d.nao_gasto_centavos)}`),
      linha(tr('Taxa de poupança', 'Savings rate'), d.taxa_de_poupanca === null ? '—' : F.percentual(d.taxa_de_poupanca, 1, 1),
        d.taxa_de_poupanca > 0 ? 'v-pos' : 'v-neg'),
    ]),
    el('p', { class: 'secao__nota', texto: d.observacao ? tr('Proporção, não rastreamento: o extrato não diz qual receita pagou qual gasto.', 'The statement shows overall proportions. It does not trace individual expenses to specific sources of income.') : null }),
    el('h4', { class: 'secao__titulo', texto: tr('De onde veio', 'Where it came from') }),
    tabela([
      { titulo: tr('Origem', 'Source'), render: (r) => categoriaDoRelatorio(r, tr('Outras entradas', 'Other inflows')) },
      { titulo: 'Total', num: true, render: (r) => el('span', { class: 'v-pos', texto: valor(r.total_centavos) }) },
      { titulo: tr('Lanç.', 'Transactions'), num: true, render: (r) => String(r.quantidade) },
      { titulo: tr('Do total', 'Of total'), render: (r) => barra(r.total_centavos / (d.total_receita_centavos || 1), { rotulo: F.percentual(r.total_centavos, d.total_receita_centavos) }) },
    ], d.receitas, {
      vazio: tr('Nenhuma entrada no período.', 'No inflows in this period.'),
      previa: async (r) => previaDeContrapartes(await entradasOuSaidas(d, r, 'entrada'), { titulo: tr('{categoria} — quem pagou', '{categoria} — payers', { categoria: categoriaDoRelatorio(r, tr('Outras entradas', 'Other inflows')) }), positivo: true }),
      detalhe: async (r) => detalheDeLancamentos(await entradasOuSaidas(d, r, 'entrada'), {
        esperadoCentavos: r.total_centavos, esperadoQuantidade: r.quantidade,
      }),
    }),
    el('h4', { class: 'secao__titulo', texto: tr('Para onde foi', 'Where it went') }),
    tabela([
      { titulo: tr('Destino', 'Destination'), render: (g) => categoriaDoRelatorio(g) },
      { titulo: 'Total', num: true, render: (g) => el('span', { class: 'v-neg', texto: valor(-g.total_centavos) }) },
      { titulo: tr('Lanç.', 'Transactions'), num: true, render: (g) => String(g.quantidade) },
      {
        titulo: tr('Da receita', 'Of income'),
        render: (g) => (g.fracao_da_receita === null ? '—'
          : barra(g.fracao_da_receita, { rotulo: F.percentual(g.total_centavos, d.total_receita_centavos, 1) })),
      },
    ], d.gastos, {
      vazio: tr('Nenhuma saída no período.', 'No outflows in this period.'),
      previa: async (g) => previaDeContrapartes(await entradasOuSaidas(d, g, 'saida'), { titulo: tr('{categoria} — quem recebeu', '{categoria} — payees', { categoria: categoriaDoRelatorio(g) }) }),
      detalhe: async (g) => detalheDeLancamentos(await entradasOuSaidas(d, g, 'saida'), {
        // Aqui as DUAS conferências valem: neste relatório o `count(*)` já
        // vem filtrado pelo sinal, ao contrário do `por_categoria`.
        esperadoCentavos: g.total_centavos, esperadoQuantidade: g.quantidade,
      }),
    }),
  ];

  return comExportacao(d, meta.titulo, [
    { titulo: tr('Tipo', 'Type'), valor: (l) => l.tipo === 'entrada' ? tr('entrada', 'inflow') : tr('saída', 'outflow') },
    { titulo: tr('Categoria', 'Category'), valor: (l) => categoriaDoRelatorio(l, l.tipo === 'entrada' ? tr('Outras entradas', 'Other inflows') : undefined) },
    { titulo: 'Total', valor: (l) => csvValor(l.total_centavos) },
    { titulo: tr('Lançamentos', 'Transactions'), valor: (l) => l.quantidade },
  ], [
    ...d.receitas.map((r) => ({ ...r, tipo: 'entrada' })),
    ...d.gastos.map((g) => ({ ...g, tipo: 'saída', total_centavos: -g.total_centavos })),
  ], conteudo);
}

function relatorioSerie(d, meta) {
  const valor = (centavos) => F.moeda(centavos, meta.moeda);
  const conteudo = d.pontos.length === 0
    ? vazio(tr('Nada no período', 'No activity in this period'), tr('Ajuste o recorte acima.', 'Adjust the filters above.'))
    : [
      graficoDeBarras(d.pontos.map((p) => ({
        rotulo: p.periodo.length === 7 ? F.mesCurto(p.periodo) : F.dataCurta(p.periodo),
        titulo: p.periodo.length === 7 ? F.mesExtenso(p.periodo) : F.data(p.periodo),
        acima: p.entradas,
        abaixo: p.saidas,
        dica: [
          { rotulo: tr('Entradas', 'Inflows'), valor: valor(p.entradas), classe: 'v-pos' },
          { rotulo: tr('Saídas', 'Outflows'), valor: valor(p.saidas), classe: 'v-neg' },
          { rotulo: tr('Resultado', 'Net cash flow'), valor: valor(p.resultado), classe: F.classeValor(p.resultado) },
          { rotulo: tr('Média móvel', 'Moving average'), valor: valor(p.media_movel_saidas) },
          { rotulo: tr('Lançamentos', 'Transactions'), valor: String(p.quantidade) },
        ],
      })), { aria: tr('Entradas e saídas ao longo do tempo', 'Inflows and outflows over time') }),
      tabela([
        { titulo: tr('Período', 'Period'), render: (p) => (p.periodo.length === 7 ? F.mesExtenso(p.periodo) : F.data(p.periodo)) },
        { titulo: tr('Entradas', 'Inflows'), num: true, render: (p) => el('span', { class: 'v-pos', texto: valor(p.entradas) }) },
        { titulo: tr('Saídas', 'Outflows'), num: true, render: (p) => el('span', { class: 'v-neg', texto: valor(p.saidas) }) },
        { titulo: tr('Resultado', 'Net cash flow'), num: true, render: (p) => el('span', { class: `destaque ${F.classeValor(p.resultado)}`, texto: valor(p.resultado) }) },
        { titulo: tr('Média móvel (saídas)', 'Moving average (outflows)'), num: true, render: (p) => el('span', { class: 'v-fraco', texto: valor(p.media_movel_saidas) }) },
        { titulo: tr('Lanç.', 'Transactions'), num: true, render: (p) => String(p.quantidade) },
      ], d.pontos),
    ];

  return comExportacao(d, meta.titulo, [
    { titulo: tr('Período', 'Period'), valor: (p) => p.periodo },
    { titulo: tr('Entradas', 'Inflows'), valor: (p) => csvValor(p.entradas) },
    { titulo: tr('Saídas', 'Outflows'), valor: (p) => csvValor(p.saidas) },
    { titulo: tr('Resultado', 'Net cash flow'), valor: (p) => csvValor(p.resultado) },
    { titulo: tr('Média móvel saídas', 'Outflow moving average'), valor: (p) => csvValor(p.media_movel_saidas) },
  ], d.pontos, conteudo);
}

function relatorioEssencial(d, meta) {
  const valor = (centavos) => F.moeda(centavos, meta.moeda);
  const fatias = [
    { rotulo: tr('Essencial', 'Essential'), valor: d.essencial_centavos, fracao: d.fracao_essencial, classe: 'barra--ok' },
    { rotulo: tr('Discricionário', 'Discretionary'), valor: d.discricionario_centavos, fracao: d.fracao_discricionaria, classe: 'barra--atencao' },
    { rotulo: tr('Não classificado', 'Unclassified'), valor: d.nao_classificado_centavos, fracao: d.fracao_nao_classificada, classe: 'barra--erro' },
  ];

  const conteudo = [
    pauta([
      linha(tr('Essencial', 'Essential'), valor(-d.essencial_centavos), 'destaque'),
      linha(tr('Discricionário', 'Discretionary'), valor(-d.discricionario_centavos), 'destaque'),
      linha(tr('Não classificado', 'Unclassified'), valor(-d.nao_classificado_centavos), d.nao_classificado_centavos > 0 ? 'v-aten' : ''),
      linha(tr('Receita do período', 'Income for the period'), valor(d.receita_centavos), 'v-pos'),
      linha(tr('A receita cobre o essencial', 'Income covers essential spending'), d.cobertura_do_essencial === null ? '—' : `${F.decimal(d.cobertura_do_essencial, { maximumFractionDigits: 4 })}×`,
        d.cobertura_do_essencial >= 1 ? 'v-pos' : 'v-neg'),
    ]),
    el('div', {}, fatias.map((f) => el('div', {}, [
      linha(f.rotulo, `${valor(-f.valor)} · ${F.percentual(f.fracao, 1, 1)}`),
      barra(f.fracao, { classe: f.classe, rotulo: f.rotulo }),
    ]))),
    d.nao_classificado_centavos > 0
      ? el('div', { class: 'alerta alerta--atencao' }, [
        el('strong', { texto: tr('{v} sem categoria. ', '{v} uncategorized. ', { v: valor(-d.nao_classificado_centavos) }) }),
        tr('Gasto sem categoria não é essencial nem discricionário — jogá-lo em "discricionário" inflaria justamente o número que você usa para decidir onde cortar.', 'Uncategorized spending is shown separately so the discretionary total reflects only expenses classified as discretionary.'),
        botao(tr('Categorizar', 'Categorize'), () => irPara('transacoes/sem-categoria'), { classe: 'botao--fantasma botao--mini' }),
      ])
      : null,
    el('h4', { class: 'secao__titulo', texto: tr('Mês a mês', 'Month by month') }),
    tabela([
      { titulo: tr('Mês', 'Month'), render: (m) => F.mesExtenso(m.mes) },
      { titulo: tr('Essencial', 'Essential'), num: true, render: (m) => valor(-m.essencial) },
      { titulo: tr('Discricionário', 'Discretionary'), num: true, render: (m) => valor(-m.discricionario) },
      { titulo: tr('Não classificado', 'Unclassified'), num: true, render: (m) => valor(-m.nao_classificado) },
      {
        titulo: tr('Fração essencial', 'Essential share'),
        render: (m) => {
          const t = m.essencial + m.discricionario + m.nao_classificado;
          return barra(t > 0 ? m.essencial / t : 0, { rotulo: F.percentual(m.essencial, t, 1), classe: 'barra--ok' });
        },
      },
    ], d.por_mes, { vazio: tr('Um mês só no recorte.', 'Only one month in this period.') }),
  ];

  return comExportacao(d, meta.titulo, [
    { titulo: tr('Mês', 'Month'), valor: (m) => m.mes },
    { titulo: tr('Essencial', 'Essential'), valor: (m) => csvValor(m.essencial) },
    { titulo: tr('Discricionário', 'Discretionary'), valor: (m) => csvValor(m.discricionario) },
    { titulo: tr('Não classificado', 'Unclassified'), valor: (m) => csvValor(m.nao_classificado) },
  ], d.por_mes, conteudo);
}

function relatorioComparativo(d, meta) {
  const valor = (centavos) => F.moeda(centavos, meta.moeda);
  const conteudo = [
    pauta([
      linha(tr('Período atual', 'Current period'), valor(-d.total_atual_centavos), 'destaque v-neg'),
      linha(tr('Período anterior', 'Previous period'), valor(-d.total_anterior_centavos)),
      linha(tr('Variação', 'Change'), valor(-d.variacao_centavos, { sinal: 'sempre' }), `destaque ${d.variacao_centavos > 0 ? 'v-neg' : 'v-pos'}`),
      linha(tr('Variação %', 'Change %'), d.variacao_pct === null ? '—' : `${F.decimal(d.variacao_pct, { maximumFractionDigits: 2 })}%`),
      linha(tr('Comparando com', 'Compared with'), `${F.data(d.periodo_anterior.inicio)} a ${F.data(d.periodo_anterior.fim)}`),
    ]),
    tabela([
      { titulo: tr('Categoria', 'Category'), render: (i) => categoriaDoRelatorio(i) },
      { titulo: tr('Atual', 'Current'), num: true, render: (i) => valor(-i.atual_centavos) },
      { titulo: tr('Anterior', 'Previous'), num: true, render: (i) => valor(-i.anterior_centavos) },
      {
        titulo: tr('Variação', 'Change'),
        num: true,
        render: (i) => el('span', {
          class: `destaque ${i.variacao_centavos > 0 ? 'v-neg' : i.variacao_centavos < 0 ? 'v-pos' : ''}`,
          texto: valor(-i.variacao_centavos, { sinal: 'sempre' }),
        }),
      },
      {
        titulo: '%',
        num: true,
        render: (i) => (i.variacao_pct === null ? '—' : `${F.decimal(i.variacao_pct, { maximumFractionDigits: 2, useGrouping: false })}%`),
      },
      {
        titulo: '',
        render: (i) => (i.novo ? marca(tr('novo', 'new'), 'atencao') : i.sumiu ? marca(tr('sumiu', 'no longer active'), 'neutra') : ''),
      },
    ], d.itens, { vazio: tr('Nada a comparar nos dois períodos.', 'No activity to compare.') }),
  ];

  return comExportacao(d, meta.titulo, [
    { titulo: tr('Categoria', 'Category'), valor: (i) => categoriaDoRelatorio(i) },
    { titulo: tr('Atual', 'Current'), valor: (i) => csvValor(i.atual_centavos) },
    { titulo: tr('Anterior', 'Previous'), valor: (i) => csvValor(i.anterior_centavos) },
    { titulo: tr('Variação', 'Change'), valor: (i) => csvValor(i.variacao_centavos) },
    { titulo: tr('Variação %', 'Change %'), valor: (i) => (i.variacao_pct === null ? '' : F.decimal(i.variacao_pct, { maximumFractionDigits: 2, useGrouping: false })) },
  ], d.itens, conteudo);
}

function relatorioContrapartes(d, meta) {
  const valor = (centavos) => F.moeda(centavos, meta.moeda);
  const conteudo = tabela([
    { chave: 'quem', titulo: tr('Contraparte', 'Payee or payer') },
    { titulo: 'Total', num: true, render: (i) => el('span', { class: 'v-neg', texto: valor(-i.total_centavos) }) },
    { titulo: tr('Vezes', 'Occurrences'), num: true, render: (i) => String(i.quantidade) },
    { titulo: tr('Média', 'Average'), num: true, render: (i) => valor(-i.media_centavos) },
    { titulo: tr('Primeira', 'First'), render: (i) => F.data(i.primeira) },
    { titulo: tr('Última', 'Last'), render: (i) => F.data(i.ultima) },
    { titulo: tr('Participação', 'Share'), render: (i) => barra(i.participacao, { rotulo: F.percentual(i.total_centavos, d.total_gasto_centavos, 1) }) },
  ], d.itens, { vazio: tr('Nenhum gasto no período.', 'No spending in this period.') });

  return comExportacao(d, meta.titulo, [
    { titulo: tr('Contraparte', 'Payee or payer'), valor: (i) => i.quem },
    { titulo: 'Total', valor: (i) => csvValor(i.total_centavos) },
    { titulo: tr('Vezes', 'Occurrences'), valor: (i) => i.quantidade },
    { titulo: tr('Média', 'Average'), valor: (i) => csvValor(i.media_centavos) },
    { titulo: tr('Primeira', 'First'), valor: (i) => i.primeira },
    { titulo: tr('Última', 'Last'), valor: (i) => i.ultima },
  ], d.itens, conteudo);
}

const DIA_DA_SEMANA_INGLES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const diaDoRelatorio = (i) => idiomaAtual() === 'en-US' ? DIA_DA_SEMANA_INGLES[i.dia_indice] ?? i.dia : i.dia;

function relatorioDiaDaSemana(d, meta) {
  const valor = (centavos) => F.moeda(centavos, meta.moeda);
  const maximo = Math.max(1, ...d.itens.map((i) => i.total_centavos));
  const conteudo = [
    el('div', { class: 'grafico-barras', role: 'img', 'aria-label': tr('Gasto por dia da semana', 'Spending by day of the week') },
      d.itens.map((i) => el('div', {
        class: 'gb__coluna',
        title: tr('{dia}\nTotal {total}\n{n} lançamento(s) em {dias} dia(s)', '{dia}\nTotal {total}\n{n} transactions across {dias} days', { dia: diaDoRelatorio(i), total: valor(-i.total_centavos), n: i.quantidade, dias: i.dias_com_movimento }),
      }, [
        el('div', { class: 'gb__acima' }, [el('div', { class: 'gb__barra gb__barra--neg', estilo: { height: `${(i.total_centavos / maximo) * 100}%` } })]),
        el('div', { class: 'gb__eixo' }),
        el('div', { class: 'gb__abaixo' }),
        el('div', { class: 'gb__rotulo', texto: diaDoRelatorio(i).slice(0, 3) }),
      ]))),
    tabela([
      { titulo: tr('Dia', 'Day'), render: diaDoRelatorio },
      { titulo: 'Total', num: true, render: (i) => el('span', { class: 'v-neg', texto: valor(-i.total_centavos) }) },
      { titulo: tr('Lanç.', 'Transactions'), num: true, render: (i) => String(i.quantidade) },
      { titulo: tr('Dias com movimento', 'Days with activity'), num: true, render: (i) => String(i.dias_com_movimento) },
      { titulo: tr('Média por dia', 'Average per day'), num: true, render: (i) => valor(-i.media_por_ocorrencia_centavos) },
      { titulo: tr('Participação', 'Share'), render: (i) => barra(i.participacao, { rotulo: F.percentual(i.total_centavos, d.total_gasto_centavos, 1) }) },
    ], d.itens),
    el('p', { class: 'secao__nota', texto:
      tr('"Média por dia" divide pelo número de dias daquele nome que tiveram movimento. Sem isso, um recorte com ', '“Average per day” divides total spending by the number of dates on that weekday with activity. ')
      + tr('5 sábados e 4 domingos faria sábado parecer mais caro só por ser mais frequente.', 'This accounts for periods with more occurrences of one weekday than another.') }),
  ];

  return comExportacao(d, meta.titulo, [
    { titulo: tr('Dia', 'Day'), valor: diaDoRelatorio },
    { titulo: 'Total', valor: (i) => csvValor(i.total_centavos) },
    { titulo: tr('Lançamentos', 'Transactions'), valor: (i) => i.quantidade },
    { titulo: tr('Dias com movimento', 'Days with activity'), valor: (i) => i.dias_com_movimento },
    { titulo: tr('Média por dia', 'Average per day'), valor: (i) => csvValor(i.media_por_ocorrencia_centavos) },
  ], d.itens, conteudo);
}

// ===========================================================================
// FLUXO DE CAIXA PROJETADO  (secao 7.4)
// ===========================================================================

TELAS.fluxo = {
  get titulo() { return tr('Fluxo de caixa', 'Cash flow'); },
  tecla: 'X',
  get dica() { return tr('Quanto vou ter na conta nos próximos meses', 'See how much cash you may have in the coming months'); },

  async render() {
    const r = await api('/api/fluxo', { query: { meses: 12 } });
    const raiz = el('div', {});

    raiz.appendChild(cabecalhoDeTela(tr('Fluxo de caixa', 'Cash flow'),
      tr('Projeção de 12 meses a partir de {data} · saldo líquido', '12-month forecast starting {data} · net balance', { data: F.data(r.hoje) })));

    raiz.appendChild(kpis([
      kpi({
        rotulo: tr('Saldo líquido hoje', 'Net balance today'), centavos: r.saldo_inicial_centavos, formatar: (v) => F.brl(v),
        icone: 'cifrao', tom: r.saldo_inicial_centavos < 0 ? 'neg' : 'marca',
        nota: tr('{n} conta(s) de caixa', '{n} cash accounts', { n: r.contas.length }),
      }),
      kpi({
        rotulo: tr('Menor saldo previsto', 'Lowest projected balance'), centavos: r.menor_saldo_centavos, formatar: (v) => F.brl(v),
        icone: 'seta_baixo', tom: r.menor_saldo_centavos < 0 ? 'neg' : 'pos',
        nota: tr('no pior mês dos próximos 12', 'over the next 12 months'),
      }),
      kpi({
        rotulo: tr('Primeiro mês negativo', 'First month with a negative balance'),
        texto: r.primeiro_mes_negativo ? F.mesExtenso(r.primeiro_mes_negativo) : 'nenhum',
        icone: 'alvo', tom: r.primeiro_mes_negativo ? 'aten' : 'pos',
        nota: r.primeiro_mes_negativo ? tr('o saldo fica negativo aí', 'the balance goes below zero then') : tr('a projeção não fica negativa', 'the projected balance stays at or above zero'),
      }),
      kpi({
        rotulo: tr('Faturas vencidas', 'Overdue statements'), centavos: r.atrasado_centavos, formatar: (v) => F.brl(v),
        icone: 'sino', tom: r.atrasado_centavos === 0 ? 'info' : 'neg',
        nota: r.atrasado_centavos === 0 ? tr('nada em atraso', 'nothing overdue') : `${r.faturas_vencidas.length} fatura(s)`,
      }),
    ]));

    raiz.appendChild(secao(tr('Ponto de partida', 'Starting point'), [
      r.contas.length ? tabela([
        { chave: 'nome', titulo: tr('Conta', 'Account') },
        { titulo: tr('Saldo', 'Balance'), num: true, render: (c) => el('span', { class: F.classeValor(c.saldo_centavos), texto: F.moeda(c.saldo_centavos, c.moeda ?? 'BRL') }) },
      ], r.contas) : null,
    ], {
      nota: tr('Cartão de crédito não entra no saldo líquido: o saldo dele é dívida, não caixa. A dívida aparece ', 'Net balance includes available cash. ')
        + tr('no fluxo pelas compras, na data de vencimento da fatura em que cada uma caiu.', 'Card purchases appear in the forecast on the date their statement payment is due.'),
    }));

    if (r.primeiro_mes_negativo) {
      raiz.appendChild(el('div', { class: 'alerta alerta--erro' }, [
        el('strong', { texto: tr('Saldo negativo previsto em {mes}. ', 'Negative balance projected for {mes}. ', { mes: F.mesExtenso(r.primeiro_mes_negativo) }) }),
        tr('No pior mês da projeção o saldo chega a {valor}.', 'The lowest projected balance is {valor}.', { valor: F.brl(r.menor_saldo_centavos) }),
      ]));
    }

    raiz.appendChild(secao(tr('Mês a mês', 'Month by month'), [
      graficoDeSaldo(r.projecoes),
      tabela([
        { titulo: tr('Mês', 'Month'), render: (p) => F.mesCurto(p.mes_referencia) },
        { titulo: tr('Saldo inicial', 'Opening balance'), num: true, render: (p) => F.brl(p.saldo_inicial_centavos) },
        { titulo: tr('Entradas', 'Inflows'), num: true, render: (p) => el('span', { class: 'v-pos', texto: F.brl(p.entradas_agendadas_centavos) }) },
        { titulo: tr('Saídas', 'Outflows'), num: true, render: (p) => el('span', { class: 'v-neg', texto: F.brl(p.saidas_agendadas_centavos) }) },
        { titulo: tr('Assinaturas', 'Subscriptions'), num: true, render: (p) => el('span', { class: `v-fraco ${F.classeValor(p.estimado_centavos)}`, texto: F.brl(p.estimado_centavos) }) },
        {
          titulo: tr('Atrasado', 'Overdue'),
          num: true,
          render: (p) => (p.atrasado_centavos === 0 ? '—' : el('span', { class: 'v-neg', texto: F.brl(p.atrasado_centavos) })),
        },
        {
          titulo: tr('Saldo final', 'Closing balance'),
          num: true,
          render: (p) => el('span', {
            class: `destaque ${F.classeValor(p.saldo_final_centavos)}`,
            texto: F.brl(p.saldo_final_centavos),
          }),
        },
        {
          titulo: tr('Confiança', 'Confidence'),
          render: (p) => marca(ROTULO_CONFIANCA[p.confianca] ?? p.confianca, MARCA_CONFIANCA[p.confianca] ?? ''),
        },
      ], r.projecoes),
    ], {
      nota: tr('Entradas e saídas são o que JÁ está lançado com data de caixa naquele mês — parcelas, compras de ', 'Inflows and outflows are recorded transactions with a cash date that month, including installments, upcoming card purchases, and future transactions. ')
        + tr('cartão a vencer, lançamentos futuros. Assinaturas são estimativa. As colunas não se sobrepõem: ', 'Subscriptions are estimates. ')
        + tr('uma compra no cartão aparece uma vez só, no vencimento da fatura.', 'Each card purchase appears on its statement\'s due date.'),
    }));

    if (r.faturas_vencidas.length) {
      raiz.appendChild(secao(tr('Faturas vencidas e não pagas', 'Overdue unpaid statements'), tabela([
        { chave: 'conta_nome', titulo: tr('Cartão', 'Card') },
        { titulo: tr('Fatura', 'Statement'), render: (f) => F.mesExtenso(f.mes_referencia) },
        { titulo: tr('Venceu em', 'Was due on'), render: (f) => F.data(f.data_vencimento) },
        { titulo: 'Total', num: true, render: (f) => el('span', { class: 'v-neg', texto: F.brl(f.total_centavos) }) },
        { titulo: '', render: () => botao(tr('Ir para faturas', 'Go to card statements'), () => irPara('faturas'), { classe: 'botao--fantasma botao--mini' }) },
      ], r.faturas_vencidas), {
        nota: tr('Elas entram no primeiro mês da projeção, porque o dinheiro ainda vai sair — não somem por já terem vencido.', 'The forecast includes overdue card payments in its first month because the money is still due.'),
      }));
    }

    return raiz;
  },
};

function graficoDeSaldo(projecoes) {
  return graficoDeBarras(projecoes.map((p) => ({
    rotulo: F.mesCurto(p.mes_referencia),
    titulo: F.mesExtenso(p.mes_referencia),
    acima: Math.max(0, p.saldo_final_centavos),
    abaixo: Math.min(0, p.saldo_final_centavos),
    dica: [
      { rotulo: tr('Saldo final', 'Closing balance'), valor: F.brl(p.saldo_final_centavos), classe: F.classeValor(p.saldo_final_centavos) },
      { rotulo: tr('Variação', 'Change'), valor: F.brl(p.variacao_centavos), classe: F.classeValor(p.variacao_centavos) },
    ],
  })), { aria: tr('Saldo projetado dos próximos 12 meses', 'Projected balance for the next 12 months') });
}

// ===========================================================================
// ORÇAMENTOS  (secao 7.5)
// ===========================================================================

TELAS.planos = {
  get titulo() { return tr('Planejar', 'Plan'); },
  render: () => renderPlanos({
    api, regime: estado.regime, categoriaPai: categoriaPaiDoOrcamento, moedaDaConta,
    editarOrcamento: formularioOrcamento,
    editarAssinatura: () => formularioAssinatura(null, {}, { tipo: 'despesa' }),
    abrirAssinatura: detalheDaAssinatura,
    abrirParcelamento: detalheDoParcelamento,
    primeiraParcela: estado.contas.some((c) => !c.arquivada)
      ? { rotulo: tr('Registrar compra parcelada', 'Add purchase in installments'), abrir: () => abrirLancamento(null, { mostrarParcelas: true }) }
      : { rotulo: tr('Criar uma conta', 'Add an account'), abrir: () => formularioConta(null) },
  }),
};

let mesOrcamento = null;

const ROTULO_SITUACAO = {
  get no_ritmo() { return tr('no ritmo', 'on track'); },
  get acelerado() { return tr('acelerado', 'ahead of pace'); },
  get no_limite() { return tr('no limite', 'at limit'); },
  get estourado() { return tr('estourado', 'over budget'); },
};
const MARCA_SITUACAO = {
  no_ritmo: 'ok', acelerado: 'atencao', no_limite: 'atencao', estourado: 'erro',
};

TELAS.orcamentos = {
  get titulo() { return tr('Orçamentos', 'Budgets'); },
  tecla: 'O',
  get dica() { return tr('Teto de gasto por categoria, com alerta de ritmo', 'Spending limits by category with alerts when spending is ahead of pace'); },

  async render(args) {
    if (args[0] && /^\d{4}-\d{2}$/.test(args[0])) mesOrcamento = args[0];
    const mes = mesOrcamento ?? F.mesAtual();

    const { situacao, meses } = await api('/api/orcamentos', { query: { mes, regime: estado.regime } });
    const raiz = el('div', {});

    const opcoesMes = [...new Set([mes, F.mesAtual(), ...meses])]
      .sort()
      .reverse()
      .map((m) => ({ valor: m, rotulo: F.mesExtenso(m) }));
    const seletor = selecao('mes', opcoesMes, mes);
    seletor.addEventListener('change', () => irPara(`orcamentos/${seletor.value}`));

    raiz.appendChild(cabecalhoDeTela(tr('Orçamentos', 'Budgets'), `${F.mesExtenso(mes)} · ${rotuloRegime()}`,
      el('div', { class: 'cab__acoes' }, [
        seletor,
        botao(tr('Copiar do mês anterior', 'Copy from previous month'), async () => {
          const r = await api('/api/orcamentos/copiar', {
            metodo: 'POST',
            corpo: { de: F.somarMesesNoMes(mes, -1), para: mes },
          });
          aviso(tr('{n} orçamento(s) copiados, {existentes} já existiam.', '{n} budgets copied, {existentes} already existed.', { n: r.copiados, existentes: r.ignorados }));
          await atualizar();
        }, { classe: 'botao--fantasma' }),
        botao(tr('Definir orçamento', 'Set budget'), () => formularioOrcamento(null, mes), { classe: 'botao--forte' }),
      ])));

    const pct = situacao.total_orcado_centavos > 0
      ? situacao.total_gasto_centavos / situacao.total_orcado_centavos
      : 0;

    // O ritmo é a informação que o orçamento existe para dar: gastar 70% do
    // teto não quer dizer nada sozinho — quer dizer muito se o mês está em 40%.
    const acelerado = pct > situacao.fracao_do_mes + 0.15;
    raiz.appendChild(kpis([
      kpi({
        rotulo: tr('Orçado no mês', 'Budgeted this month'), centavos: situacao.total_orcado_centavos, formatar: (v) => F.brl(v),
        icone: 'orcamentos', tom: 'marca',
      }),
      kpi({
        rotulo: tr('Gasto até agora', 'Spent so far'), centavos: -situacao.total_gasto_centavos, formatar: (v) => F.brl(v),
        icone: 'seta_cima', tom: 'neg',
        delta: situacao.total_orcado_centavos > 0
          ? { texto: F.percentual(situacao.total_gasto_centavos, situacao.total_orcado_centavos), tom: pct > 1 ? 'neg' : acelerado ? 'aten' : 'pos' }
          : null,
        nota: tr('mês {percentual} decorrido', '{percentual} of the month elapsed', { percentual: F.percentual(situacao.fracao_do_mes, 1) }),
      }),
      kpi({
        rotulo: tr('Restante', 'Remaining'), centavos: situacao.total_restante_centavos, formatar: (v) => F.brl(v),
        icone: 'alvo', tom: situacao.total_restante_centavos < 0 ? 'aten' : 'pos',
        nota: tr('{dias} dia(s) até o fim do mês', '{dias} days until the end of the month', { dias: situacao.dias_restantes }),
      }),
      kpi({
        rotulo: tr('Gasto fora de orçamento', 'Unbudgeted spending'), centavos: -situacao.gasto_sem_orcamento_centavos, formatar: (v) => F.brl(v),
        icone: 'sino', tom: situacao.gasto_sem_orcamento_centavos > 0 ? 'aten' : 'info',
        nota: tr('em categorias sem teto definido', 'in categories without a spending limit'),
      }),
    ]));

    raiz.appendChild(secao(tr('Resumo do mês', 'Monthly summary'), [
      situacao.total_orcado_centavos > 0
        ? barra(pct, { rotulo: tr('{pct} do orçamento', '{pct} of the budget', { pct: F.percentual(situacao.total_gasto_centavos, situacao.total_orcado_centavos) }), classe: pct > 1 ? 'barra--erro' : pct > situacao.fracao_do_mes + 0.15 ? 'barra--atencao' : 'barra--ok' })
        : null,
    ], {
      nota: tr('Transferências e pagamento de fatura ficam de fora do gasto (regras 6.2 e 6.3). ', 'Spending excludes transfers and card payments. ')
        + tr('"Gasto fora de orçamento" é o que você gastou em categorias que não têm teto definido — sem essa linha, ', '“Unbudgeted spending” tracks categories without a spending limit. ')
        + tr('um mês dentro do orçamento pode ter estourado por fora dele.', 'It shows expenses beyond the categories in your budget.'),
    }));

    raiz.appendChild(secao(tr('Por categoria', 'By category'), situacao.itens.length === 0
      ? vazio(tr('Nenhum orçamento neste mês', 'No budget this month'),
        tr('Defina um teto para as categorias que você quer controlar. O app avisa quando o ritmo de gasto passa o ritmo do mês.', 'Set a limit for the categories you want to track. You’ll get a notice when spending is ahead of pace for the month.'),
        botao('Definir o primeiro', () => formularioOrcamento(null, mes), { classe: 'botao--forte' }))
      : tabela([
        {
          titulo: tr('Categoria', 'Category'),
          render: (i) => (i.categoria_pai_nome
            ? el('span', {}, [el('span', { class: 'v-fraco', texto: `${categoriaPaiDoOrcamento(i)} · ` }), categoriaDoOrcamento(i)])
            : categoriaDoOrcamento(i)),
        },
        { titulo: tr('Orçado', 'Budgeted'), num: true, render: (i) => F.brl(i.orcado_centavos) },
        {
          titulo: tr('Rollover', 'Carryover'),
          num: true,
          render: (i) => (i.rollover !== 1 ? '—'
            : el('span', { class: F.classeValor(i.rollover_centavos), texto: F.brl(i.rollover_centavos, { sinal: 'sempre' }) })),
        },
        { titulo: tr('Disponível', 'Available'), num: true, render: (i) => F.brl(i.disponivel_centavos) },
        { titulo: tr('Gasto', 'Spent'), num: true, render: (i) => el('span', { class: 'v-neg', texto: F.brl(-i.gasto_centavos) }) },
        {
          titulo: tr('Restante', 'Remaining'),
          num: true,
          render: (i) => el('span', {
            class: `destaque ${i.restante_centavos < 0 ? 'v-neg' : 'v-pos'}`,
            texto: F.brl(i.restante_centavos),
          }),
        },
        {
          titulo: tr('Ritmo', 'Pace'),
          render: (i) => barra(i.fracao_gasta ?? 1.2, {
            rotulo: tr('{gasto} gasto · {tempo} do mês', '{gasto} spent · {tempo} of the month', { gasto: F.percentual(i.gasto_centavos, i.disponivel_centavos), tempo: F.percentual(situacao.fracao_do_mes, 1) }),
            classe: i.situacao === 'estourado' ? 'barra--erro' : i.situacao === 'acelerado' ? 'barra--atencao' : 'barra--ok',
          }),
        },
        { titulo: '', render: (i) => marca(ROTULO_SITUACAO[i.situacao] ?? i.situacao, MARCA_SITUACAO[i.situacao] ?? '') },
        {
          titulo: '',
          render: (i) => el('div', { class: 'acoes-linha' }, [
            botao(tr('Editar', 'Edit'), () => formularioOrcamento(i, mes), { classe: 'botao--fantasma botao--mini' }),
            botao(tr('Ver gastos', 'View spending'), () => irPara(`transacoes/categoria/${i.categoria_id}`), { classe: 'botao--fantasma botao--mini' }),
          ]),
        },
      ], situacao.itens)));

    return raiz;
  },
};

function formularioOrcamento(item, mes) {
  const edicao = !!item;
  const corpo = el('div', { class: 'formulario' });

  const despesas = opcoesCategoria({ incluirVazio: false, tipos: ['despesa'] });
  corpo.append(
    campo(tr('Categoria', 'Category'), selecao('categoria_id', despesas, item?.categoria_id ?? despesas[0]?.valor ?? '', { disabled: edicao || undefined }), {
      dica: tr('Orçar uma categoria pai cobre as filhas dela.', 'A parent category\'s budget includes its subcategories.'),
    }),
    campo(tr('Mês', 'Month'), texto('mes', item?.mes ?? mes, { placeholder: '2026-02', pattern: '\\d{4}-\\d{2}' })),
    campo(tr('Valor do teto', 'Spending limit'), numeroInput('valor_centavos', item ? F.paraCampo(item.orcado_centavos) : '', { placeholder: F.paraCampo(80000) })),
    caixa('rollover', item?.rollover === 1, tr('Levar a sobra (ou o estouro) para o mês seguinte', 'Carry unused or overspent amounts into the next month')),
    campo(tr('Observação', 'Note'), texto('observacao', item?.observacao ?? '')),
  );

  modal(edicao ? tr('Orçamento de {nome}', 'Budget for {nome}', { nome: categoriaDoOrcamento(item) }) : tr('Definir orçamento', 'Set budget'), corpo, {
    acoes: [
      edicao ? botao(tr('Remover', 'Remove'), async () => {
        const ok = await confirmar(tr('Remover orçamento', 'Remove budget'),
          tr('O teto de {nome} em {mes} será removido. Os lançamentos ficam.', 'Remove the limit for {nome} in {mes}? Existing transactions will stay in your history.', { nome: categoriaDoOrcamento(item), mes: F.mesExtenso(item.mes) }),
          { rotuloConfirmar: tr('Remover', 'Remove'), perigo: true });
        if (!ok) return;
        await api(`/api/orcamentos/${item.orcamento_id}`, { metodo: 'DELETE' });
        fecharModal();
        aviso(tr('Orçamento removido.', 'Budget removed.'));
        await atualizar();
      }, { classe: 'botao--perigo' }) : null,
      botao(tr('Cancelar', 'Cancel'), fecharModal, { classe: 'botao--fantasma' }),
      botao(tr('Salvar', 'Save'), async () => {
        await api('/api/orcamentos', {
          metodo: 'PUT',
          corpo: {
            categoria_id: Number(edicao ? item.categoria_id : val(corpo, 'categoria_id')),
            mes: val(corpo, 'mes'),
            valor_centavos: Math.abs(lerValor(corpo, 'valor_centavos')),
            rollover: q(corpo, 'rollover')?.checked ? 1 : 0,
            observacao: val(corpo, 'observacao'),
          },
        });
        fecharModal();
        aviso(tr('Orçamento salvo.', 'Budget saved.'));
        await atualizar();
      }, { classe: 'botao--forte' }),
    ].filter(Boolean),
  });
}

// ===========================================================================
// ASSINATURAS  (secao 7.5)
// ===========================================================================

const ROTULO_PERIODICIDADE = {
  get semanal() { return tr('semanal', 'weekly'); },
  get mensal() { return tr('mensal', 'monthly'); },
  get bimestral() { return tr('bimestral', 'every two months'); },
  get trimestral() { return tr('trimestral', 'quarterly'); },
  get semestral() { return tr('semestral', 'twice a year'); },
  get anual() { return tr('anual', 'yearly'); },
};

TELAS.assinaturas = {
  get titulo() { return tr('Recorrências', 'Recurring transactions'); },
  tecla: 'S',
  icone: 'assinaturas',
  get dica() { return tr('Salário e assinaturas: o que entra e o que sai todo mês', 'Income and expenses that recur monthly, including salaries and subscriptions'); },

  async render(args = []) {
    const [{ assinaturas, alertas }, projecao, naoCadastradas] = await Promise.all([
      api('/api/assinaturas'),
      api('/api/assinaturas/projecao', { query: { meses: 12 } }),
      api('/api/assinaturas/nao-cadastradas'),
    ]);

    const vista = args?.[0] === 'renda' ? 'renda' : 'assinaturas';
    const ehRenda = vista === 'renda';
    const daVista = assinaturas.filter((a) => (ehRenda ? a.tipo === 'renda' : a.tipo !== 'renda'));

    const raiz = el('div', {});
    raiz.appendChild(cabecalhoDeTela(
      tr('Recorrências', 'Recurring transactions'),
      ehRenda ? tr('O que entra todo mês: salário e outras rendas', 'Monthly inflows such as salary and other income') : tr('O que sai da conta todo mês sem você pedir', 'Expenses charged automatically each month'),
      botao(ehRenda ? tr('Nova renda', 'Add income') : tr('Nova assinatura', 'Add subscription'),
        () => formularioAssinatura(null, {}, { tipo: ehRenda ? 'renda' : 'despesa' }),
        { classe: 'botao--forte' }),
    ));

    raiz.appendChild(el('div', { class: 'abas' }, [
      segmentado(
        [{ valor: 'renda', rotulo: tr('Renda', 'Income') }, { valor: 'assinaturas', rotulo: tr('Assinaturas', 'Subscriptions') }],
        vista,
        (v) => irPara(v === 'renda' ? 'assinaturas/renda' : 'assinaturas'),
        { aria: tr('Tipo de recorrência', 'Recurrence type') },
      ),
    ]));

    if (ehRenda) return vistaDeRenda(raiz, daVista);

    const ativas = daVista.filter((a) => a.ativa === 1);
    const mensalEquivalente = ativas.reduce((s, a) => s + custoMensalizado(a), 0);
    const maisCara = [...ativas].sort((a, b) => custoMensalizado(b) - custoMensalizado(a))[0];

    raiz.appendChild(kpis([
      kpi({
        rotulo: tr('Custo por mês', 'Monthly cost'), centavos: mensalEquivalente, formatar: (v) => F.brl(v),
        icone: 'assinaturas', tom: 'neg',
        nota: `${ativas.length} assinatura(s) ativa(s)`,
      }),
      kpi({
        rotulo: tr('No ano', 'Annual total'), centavos: mensalEquivalente * 12, formatar: (v) => F.brl(v),
        icone: 'cifrao', tom: 'aten',
        nota: tr('se nada mudar de preço', 'at current prices'),
      }),
      kpi({
        rotulo: tr('A mais cara', 'Highest cost'), texto: maisCara?.nome ?? '—',
        icone: 'alvo', tom: 'info',
        nota: maisCara ? tr('{valor} por mês', '{valor} per month', { valor: F.moeda(custoMensalizado(maisCara), moedaDaLinha(maisCara)) }) : null,
      }),
      kpi({
        rotulo: tr('Precisam de atenção', 'Need attention'), texto: String(alertas.total),
        icone: 'sino', tom: alertas.total > 0 ? 'aten' : 'info',
        nota: tr('{mudou} mudou de preço · {sumiu} sumiu', '{mudou} price changes · {sumiu} missed charges', { mudou: alertas.aumentos.length, sumiu: alertas.zumbis.length }),
      }),
    ]));

    if (alertas.total > 0) {
      const blocos = [];
      for (const a of alertas.aumentos) {
        const { titulo, esperado, cobrado } = dadosDoAlertaDePreco(a, daVista);
        blocos.push(el('div', { class: 'alerta alerta--atencao' }, [
          el('strong', { texto: titulo }),
          tr('Esperado {esperado}, cobrado {cobrado} em {data}', 'Expected {esperado}, charged {cobrado} on {data}', {
            esperado, cobrado, data: F.data(a.data),
          })
          + (a.variacao_pct === null ? '' : ` (${F.decimal(a.variacao_pct, { maximumFractionDigits: 2 })}%)`),
          botao(tr('Ver histórico', 'View history'), () => detalheDaAssinatura(a.assinatura_id), { classe: 'botao--fantasma botao--mini' }),
        ]));
      }
      for (const z of alertas.zumbis) {
        blocos.push(el('div', { class: 'alerta alerta--erro' }, [
          el('strong', { texto: tr('{nome}: cobrança não apareceu. ', '{nome}: charge not found. ', { nome: z.nome }) }),
          z.nunca_observada
            ? tr('Nenhuma cobrança foi observada desde o cadastro. A esperada era {data}, {dias} dias atrás.', 'No charge has been recorded since setup. One was expected on {data}, {dias} days ago.', { data: F.data(z.esperada_em), dias: z.atraso_dias })
            : tr('A cobrança de {data} está {dias} dias atrasada. A última foi em {ultima}.', 'The charge due on {data} is {dias} days late. The previous charge was on {ultima}.', { data: F.data(z.esperada_em), dias: z.atraso_dias, ultima: F.data(z.ultima_cobranca) }),
          botao(tr('Ver', 'View'), () => detalheDaAssinatura(z.assinatura_id), { classe: 'botao--fantasma botao--mini' }),
        ]));
      }
      raiz.appendChild(secao(tr('Atenção', 'Needs attention'), el('div', { class: 'alertas' }, blocos), {
        nota: tr('O alerta de aumento só dispara quando a diferença estoura as duas tolerâncias, a absoluta e a ', 'Price increase alerts require the change to exceed both the amount and percentage thresholds. ')
          + tr('percentual. O de zumbi aparece quando o ciclo esperado passou e nada foi cobrado — ou você cancelou ', 'A missed charge appears if the expected billing date passed without a matching charge. ')
          + tr('e esqueceu de desativar aqui, ou o extrato do período ainda não foi importado.', 'Check whether the subscription ended or the statement still needs to be imported.'),
      }));
    }

    raiz.appendChild(secao(tr('Cadastradas', 'Saved recurring charges'), daVista.length === 0
      ? vazio(tr('Nenhuma assinatura', 'No subscriptions'),
        tr('Cadastre suas cobranças recorrentes e o app projeta os próximos 12 meses, avisa quando o preço muda e quando uma cobrança some.', 'Add recurring charges to forecast the next 12 months and get alerts about price changes or missed charges.'),
        botao('Cadastrar a primeira', () => formularioAssinatura(null, {}, { tipo: 'despesa' }), { classe: 'botao--forte' }))
      : [
        // Eram DEZ colunas, e nove delas eu não leio ao passar o olho: o que se
        // quer saber de uma assinatura é o nome, quanto custa, de quanto em
        // quanto tempo e se o preço mudou. O resto continua a um clique, no
        // detalhe — que já existia e ninguém abria, porque a tabela dava a
        // impressão de já mostrar tudo.
        el('div', { class: 'assinaturas' },
          [...daVista].sort((a, b) => b.ativa - a.ativa || custoMensalizado(b) - custoMensalizado(a))
            .map((a) => fichaDeAssinatura(a))),
      ], {
      nota: tr('Assinatura PROJETA cobrança; ela não cria lançamento. O gasto só existe quando a cobrança aparece ', 'Subscriptions create forecasts. Actual expenses appear when the charge is recorded ')
        + tr('de verdade no extrato e é vinculada aqui.', 'on the statement and linked here.'),
    }));

    const comItens = projecao.projecoes.filter((p) => p.total_centavos !== 0);
    if (comItens.length) {
      raiz.appendChild(secao(tr('Cobranças previstas', 'Expected charges'), tabela([
        { titulo: tr('Mês', 'Month'), render: (p) => F.mesExtenso(p.mes_referencia) },
        { titulo: 'Total', num: true, render: (p) => el('span', { class: 'v-neg', texto: F.brl(p.total_centavos) }) },
        {
          titulo: tr('Cobranças', 'Charges'),
          render: (p) => el('span', {
            title: p.itens.map((i) => `${i.nome} — ${F.data(i.data_prevista)} — ${F.brl(i.valor_centavos)}`).join('\n'),
            texto: p.itens.map((i) => i.nome + (i.vezes > 1 ? ` ×${i.vezes}` : '')).join(', '),
          }),
        },
      ], comItens), {
        nota: tr('Um mês cuja cobrança já foi observada não aparece: ela deixou de ser previsão e virou lançamento.', 'A charge leaves the forecast once it has been recorded as a transaction.'),
      }));
    }

    if (naoCadastradas.candidatas.length) {
      raiz.appendChild(secao(tr('Parece assinatura e não está cadastrada', 'Possible unsaved subscriptions'), tabela([
        { chave: 'descricao', titulo: tr('Descrição no extrato', 'Statement description') },
        { chave: 'meses', titulo: tr('Meses distintos', 'Distinct months'), num: true },
        { chave: 'ocorrencias', titulo: tr('Ocorrências', 'Occurrences'), num: true },
        {
          titulo: tr('Faixa de valor', 'Amount range'),
          num: true,
          render: (c) => (c.menor === c.maior ? F.brl(c.menor) : `${F.brl(c.maior)} – ${F.brl(c.menor)}`),
        },
        { titulo: tr('Última', 'Last'), render: (c) => F.data(c.ultima) },
        {
          titulo: '',
          render: (c) => botao(tr('Cadastrar', 'Add'), () => formularioAssinatura(null, {
            nome: c.descricao,
            conta_id: c.conta_id,
            valor_centavos: c.maior,
            data_inicio: c.ultima,
          }), { classe: 'botao--forte botao--mini' }),
        },
      ], naoCadastradas.candidatas), {
        nota: tr('O mesmo lançamento em 3 meses distintos ou mais, sem assinatura cadastrada. Cadastrar faz a ', 'Similar transactions in at least 3 different months may be recurring. ')
          + tr('projeção e os alertas passarem a enxergá-lo.', 'Add them as a subscription to include them in forecasts and alerts.'),
      }));
    }

    return raiz;
  },
};

/**
 * A vista de RENDA.
 *
 * Ela responde uma pergunta que a de assinaturas não responde: "quanto eu
 * ganho por mês, e quando cai". Por isso o número grande é o total mensal
 * previsto, e cada linha mostra o DIA — que é o que decide se a conta do dia 5
 * pode ser paga antes do salário do dia 10.
 */
function vistaDeRenda(raiz, rendas) {
  const ativas = rendas.filter((r) => r.ativa === 1);
  const mensal = ativas.reduce((s, r) => s + custoMensalizado(r), 0);
  const automaticas = ativas.filter((r) => r.lancar_automatico === 1).length;
  const proxima = ativas
    .map((r) => ({ nome: r.nome, dia: r.dia_cobranca ?? Number(r.data_inicio.slice(8, 10)), valor: r.valor_centavos }))
    .sort((a, b) => a.dia - b.dia)[0];

  raiz.appendChild(kpis([
    kpi({
      rotulo: tr('Renda mensal', 'Monthly income'), centavos: mensal, formatar: (v) => F.brl(v),
      icone: 'seta_baixo', tom: 'pos',
      nota: tr('{n} fonte(s) de renda', '{n} income sources', { n: ativas.length }),
    }),
    kpi({
      rotulo: tr('No ano', 'Annual total'), centavos: mensal * 12, formatar: (v) => F.brl(v),
      icone: 'cifrao', tom: 'info',
      nota: tr('se nada mudar', 'if current income continues'),
    }),
    kpi({
      rotulo: tr('Próxima entrada do mês', 'Next inflow this month'), texto: proxima ? tr('dia {dia}', 'day {dia}', { dia: proxima.dia }) : '—',
      icone: 'faturas', tom: 'marca',
      nota: proxima ? `${proxima.nome} · ${F.brl(proxima.valor)}` : tr('nenhuma renda cadastrada', 'no income sources saved'),
    }),
    kpi({
      rotulo: tr('Lançadas sozinhas', 'Recorded automatically'), texto: String(automaticas),
      icone: 'assinaturas', tom: automaticas > 0 ? 'aten' : 'info',
      nota: automaticas > 0 ? tr('entram sem esperar o extrato', 'recorded on the expected date') : tr('todas esperam o extrato', 'all are recorded from statements'),
    }),
  ]));

  raiz.appendChild(secao(tr('Suas rendas', 'Your income sources'), rendas.length === 0
    ? vazio(tr('Nenhuma renda cadastrada', 'No income sources saved'),
      tr('Cadastre seu salário com o dia em que ele cai. O app passa a contar essa entrada na projeção dos ', 'Add your salary and payday to include it in the forecast for the ')
      + tr('próximos 12 meses — e, se você quiser, lança sozinho no dia certo.', 'next 12 months. You can also record it automatically on payday.'),
      botao(tr('Cadastrar salário', 'Add salary'), () => formularioAssinatura(null, {}, { tipo: 'renda' }), { classe: 'botao--forte' }))
    : el('div', { class: 'assinaturas' },
      [...rendas].sort((a, b) => b.ativa - a.ativa || custoMensalizado(b) - custoMensalizado(a))
        .map((r) => fichaDeAssinatura(r))), {
    nota: tr('A renda entra na projeção de caixa dos próximos 12 meses (Relatórios → Projeção). ', 'Income is included in the 12-month cash flow forecast under Reports. ')
      + tr('Marcar "lançar automaticamente" faz o app criar o lançamento no dia — útil para quem não importa extrato.', 'Choose automatic recording if you want the app to add it on payday and you do not import the statement.'),
  }));

  return raiz;
}

/**
 * Uma assinatura, em uma linha legível.
 *
 * O valor grande é o do CICLO (o que aparece na fatura), e o mensal
 * equivalente vem embaixo, menor — inverter os dois faria "R$ 10/mês" numa
 * anual de R$ 120 parecer o valor cobrado, e a pessoa procuraria R$ 10 no
 * extrato.
 */
function fichaDeAssinatura(a) {
  const mudouDePreco = a.ultimo_valor_centavos !== null && a.ultimo_valor_centavos !== a.valor_centavos;
  const mensal = custoMensalizado(a);
  const ehRenda = a.tipo === 'renda';
  const dia = a.dia_cobranca ?? Number(String(a.data_inicio).slice(8, 10));

  return el('button', {
    type: 'button',
    class: `assinatura ${ehRenda ? 'assinatura--renda' : ''} ${a.ativa === 1 ? '' : 'assinatura--inativa'}`.trim().replace(/\s+/g, ' '),
    onclick: () => detalheDaAssinatura(a.assinatura_id),
    title: ehRenda ? tr('Ver histórico desta renda', 'View income history') : tr('Ver histórico de preço e cobranças', 'View pricing and billing history'),
  }, [
    el('span', { class: 'assinatura__icone' }, [icone(ehRenda ? 'seta_baixo' : 'assinaturas', { tamanho: 17 })]),
    el('span', { class: 'assinatura__corpo' }, [
      el('span', { class: 'assinatura__nome' }, [
        a.nome,
        a.ativa === 1 ? null : pill('inativa', ''),
        a.lancar_automatico === 1 ? pill(tr('lança sozinho', 'automatic recording'), 'marca') : null,
        mudouDePreco ? pill(ehRenda ? tr('valor mudou', 'amount changed') : tr('mudou de preço', 'price changed'), 'aten') : null,
      ]),
      el('span', { class: 'assinatura__meta', texto: [
        ehRenda ? tr('todo dia {dia}', 'day {dia} of each month', { dia }) : ROTULO_PERIODICIDADE[a.periodicidade] ?? a.periodicidade,
        a.conta_nome,
        nomeCategoria(a.categoria_id, a.categoria_nome ?? tr('sem categoria', 'uncategorized')),
        a.ultima_cobranca ? tr('última em {data}', 'last recorded on {data}', { data: F.data(a.ultima_cobranca) }) : (ehRenda ? tr('ainda não recebida', 'not yet received') : tr('nunca cobrada', 'not yet charged')),
      ].filter(Boolean).join(' · ') }),
    ]),
    el('span', { class: 'assinatura__valores' }, [
      el('span', { class: `assinatura__valor ${F.classeValor(a.valor_centavos)}`, texto: F.moeda(a.valor_centavos, moedaDaLinha(a)) }),
      a.periodicidade === 'mensal'
        ? null
        : el('span', { class: 'assinatura__mensal', texto: tr('{valor}/mês', '{valor}/month', { valor: F.moeda(mensal, moedaDaLinha(a)) }) }),
    ]),
  ]);
}

/** Custo mensal equivalente: uma anual de R$ 120 pesa R$ 10 por mês. */
function custoMensalizado(a) {
  const porMes = { semanal: 52 / 12, mensal: 1, bimestral: 1 / 2, trimestral: 1 / 3, semestral: 1 / 6, anual: 1 / 12 };
  return Math.round(a.valor_centavos * (porMes[a.periodicidade] ?? 1));
}

async function detalheDaAssinatura(id, visivel = () => true) {
  const a = await api(`/api/assinaturas/${id}`);
  if (!visivel()) return;
  const valor = (centavos, opcoes) => F.moeda(centavos, moedaDaLinha(a), opcoes);
  const corpo = el('div', {});

  corpo.appendChild(pauta([
    linha(tr('Valor esperado', 'Expected amount'), valor(a.valor_centavos), `destaque ${F.classeValor(a.valor_centavos)}`),
    linha(tr('Ciclo', 'Billing cycle'), ROTULO_PERIODICIDADE[a.periodicidade] ?? a.periodicidade),
    linha(tr('Cobrada em', 'Charged to'), a.conta_nome),
    linha(tr('Dia da cobrança', 'Billing day'), String(a.dia_cobranca ?? '—')),
    linha(tr('Início', 'Home'), F.data(a.data_inicio)),
    linha(tr('Término', 'End date'), a.data_fim ? F.data(a.data_fim) : tr('sem previsão', 'no end date set')),
    linha(tr('Tolerância', 'Threshold'), tr('{valor} e {pct}', '{valor} and {pct}', {
      valor: valor(a.tolerancia_centavos), pct: `${F.decimal(a.tolerancia_pct, { maximumFractionDigits: 2 })}%`,
    })),
  ]));

  corpo.appendChild(el('h4', { class: 'secao__titulo', texto: tr('Histórico de preço', 'Price history') }));
  if (a.historico.length === 0) {
    corpo.appendChild(vazio(tr('Nenhuma cobrança observada ainda', 'No charges recorded yet'),
      tr('Quando a cobrança aparecer no extrato, vincule-a aqui e o histórico começa.', 'Link a charge here when it appears on your statement to start the history.')));
  } else {
    corpo.appendChild(graficoDePreco(a.historico, a.valor_centavos, valor));
    corpo.appendChild(tabela([
      { titulo: tr('Data', 'Date'), render: (h) => F.data(h.data) },
      { chave: 'descricao', titulo: tr('Descrição', 'Description') },
      { titulo: tr('Valor', 'Amount'), num: true, render: (h) => el('span', { class: F.classeValor(h.valor_centavos), texto: valor(h.valor_centavos) }) },
      {
        titulo: tr('Contra o esperado', 'Compared with expected'),
        num: true,
        render: (h) => {
          const d = h.valor_centavos - a.valor_centavos;
          return d === 0 ? '—' : el('span', { class: F.classeValor(d), texto: valor(d, { sinal: 'sempre' }) });
        },
      },
      {
        titulo: '',
        render: (h) => botao(tr('Desvincular', 'Unlink'), async () => {
          await api('/api/assinaturas/desvincular', { metodo: 'POST', corpo: { transacao_id: h.transacao_id } });
          fecharModal();
          aviso(tr('Cobrança desvinculada. O lançamento continua no extrato.', 'Charge unlinked. The transaction remains in your history.'));
          await atualizar();
        }, { classe: 'botao--fantasma botao--mini' }),
      },
    ], a.historico));
  }

  if (a.candidatas.length) {
    corpo.appendChild(el('h4', { class: 'secao__titulo', texto: tr('Cobranças que parecem ser desta assinatura', 'Possible charges for this subscription') }));
    corpo.appendChild(tabela([
      { titulo: tr('Data', 'Date'), render: (t) => F.data(t.data) },
      { chave: 'descricao', titulo: tr('Descrição', 'Description') },
      { titulo: tr('Valor', 'Amount'), num: true, render: (t) => el('span', { class: F.classeValor(t.valor_centavos), texto: F.moeda(t.valor_centavos, moedaDaLinha(t)) }) },
      {
        titulo: '',
        render: (t) => botao(tr('Vincular', 'Link'), async () => {
          await api(`/api/assinaturas/${a.assinatura_id}/vincular`, { metodo: 'POST', corpo: { transacao_id: t.transacao_id } });
          fecharModal();
          aviso(tr('Cobrança vinculada.', 'Charge linked.'));
          await atualizar();
        }, { classe: 'botao--forte botao--mini' }),
      },
    ], a.candidatas));
  }

  modal(a.nome, corpo, {
    largura: '52rem',
    acoes: [botao(tr('Editar', 'Edit'), () => formularioAssinatura(a), { classe: 'botao--fantasma' })],
  });
}

/** Gráfico do preço observado ao longo do tempo, contra a linha do esperado. */
function graficoDePreco(historico, esperado, valor) {
  const valores = historico.map((h) => Math.abs(h.valor_centavos));
  const maximo = Math.max(Math.abs(esperado), ...valores);
  return el('div', { class: 'grafico-barras', role: 'img', 'aria-label': tr('Preço observado ao longo do tempo', 'Recorded price over time') },
    historico.map((h) => {
      const v = Math.abs(h.valor_centavos);
      return el('div', {
        class: 'gb__coluna',
        title: tr('{data}\nCobrado {cobrado}\nEsperado {esperado}', '{data}\nCharged {cobrado}\nExpected {esperado}', {
          data: F.data(h.data), cobrado: valor(h.valor_centavos), esperado: valor(esperado),
        }),
      }, [
        el('div', { class: 'gb__acima' }, [
          el('div', {
            class: `gb__barra ${v > Math.abs(esperado) ? 'gb__barra--neg' : 'gb__barra--pos'}`,
            estilo: { height: `${(v / maximo) * 100}%` },
          }),
        ]),
        el('div', { class: 'gb__eixo' }),
        el('div', { class: 'gb__abaixo' }),
        el('div', { class: 'gb__rotulo', texto: F.dataCurta(h.data) }),
      ]);
    }));
}

function formularioAssinatura(a, preenchido = {}, { tipo = null } = {}) {
  const edicao = !!a;
  const ehRenda = (tipo ?? a?.tipo ?? 'despesa') === 'renda';
  const corpo = el('div', { class: 'formulario' });

  const auto = caixa('lancar_automatico', a?.lancar_automatico === 1,
    ehRenda ? tr('Lançar automaticamente no dia', 'Record automatically on payday') : tr('Lançar automaticamente (não recomendado para cartão)', 'Record automatically (not recommended for cards)'));

  corpo.append(
    campo(ehRenda ? tr('De onde vem', 'Income source') : tr('Nome', 'Name'),
      texto('nome', a?.nome ?? preenchido.nome ?? '', { placeholder: ehRenda ? tr('Salário', 'Salary') : 'Streaming' })),
    campo(ehRenda ? tr('Cai em qual conta', 'Deposit account') : tr('Conta', 'Account'),
      selecao('conta_id', opcoesConta({ incluirVazio: false }), a?.conta_id ?? preenchido.conta_id ?? ''), {
        dica: ehRenda
          ? tr('A conta onde o dinheiro entra.', 'The account that receives this income.')
          : tr('Onde a cobrança cai. No cartão, ela entra na fatura do mês correspondente.', 'The account charged. Card charges appear on the corresponding month\'s statement.'),
      }),
    campo(ehRenda ? tr('Quanto você recebe', 'Amount received') : tr('Valor esperado', 'Expected amount'), numeroInput('valor_centavos',
      a ? F.paraCampo(Math.abs(a.valor_centavos)) : preenchido.valor_centavos ? F.paraCampo(Math.abs(preenchido.valor_centavos)) : '',
      { placeholder: F.paraCampo(ehRenda ? 450000 : 3990) }), {
      dica: ehRenda ? tr('Valor líquido, o que de fato cai na conta.', 'The net amount deposited in your account.') : null,
    }),
    campo(tr('Ciclo', 'Billing cycle'), selecao('periodicidade', Object.entries(ROTULO_PERIODICIDADE).map(([valor, rotulo]) => ({ valor, rotulo })), a?.periodicidade ?? 'mensal')),
    campo(ehRenda ? tr('Dia do recebimento', 'Payday') : tr('Dia da cobrança', 'Billing day'),
      texto('dia_cobranca', a?.dia_cobranca ?? '', { inputmode: 'numeric', placeholder: ehRenda ? '5' : '15' }), {
        dica: tr('Vazio usa o dia da data de início. Dia 31 satura no fim do mês (fevereiro vira 28).', 'Leave blank to use the day of the start date. If a month has fewer days, the charge falls on its last day.'),
      }),
    campo(ehRenda ? tr('Recebe desde', 'First payment date') : tr('Início', 'Home'), dataInput('data_inicio', a?.data_inicio ?? preenchido.data_inicio ?? F.hojeISO())),
    campo(tr('Término', 'End date'), dataInput('data_fim', a?.data_fim ?? ''), { dica: tr('Vazio = sem previsão de fim.', 'Leave blank if there is no planned end date.') }),
    campo(tr('Categoria', 'Category'), selecao('categoria_id', opcoesCategoria({ tipos: [ehRenda ? 'receita' : 'despesa'] }), a?.categoria_id ?? '')),
    campo(tr('Tolerância em reais', 'Amount threshold'), numeroInput('tolerancia_centavos', F.paraCampo(a?.tolerancia_centavos ?? 100)), {
      dica: ehRenda
        ? tr('Só avisa que o valor mudou se a diferença estourar esta E a percentual abaixo.', 'An amount change alert requires both thresholds to be exceeded.')
        : tr('O alerta de aumento só dispara se a diferença estourar esta E a percentual abaixo.', 'A price increase alert requires both thresholds to be exceeded.'),
    }),
    campo(tr('Tolerância percentual', 'Percentage threshold'), texto('tolerancia_pct', String(a?.tolerancia_pct ?? 5), { inputmode: 'numeric' })),
    campo(tr('Observação', 'Note'), texto('observacao', a?.observacao ?? '')),
    el('div', { class: 'formulario__grupo' }, [
      auto,
      el('p', { class: 'campo__dica', texto: ehRenda
        ? tr('Ligado: no dia do recebimento o app cria o lançamento sozinho, sem esperar o extrato. ', 'Automatic recording adds the transaction on payday. ')
          + tr('⚠️ Se você IMPORTA extrato, deixe desligado — o salário entraria duas vezes, uma pelo app e outra pelo arquivo do banco.', '⚠️ Turn it off when importing statements to avoid duplicate salary transactions.')
        : tr('⚠️ Só ligue se você não importa extrato desta conta. Com importação, a cobrança entraria duas vezes.', '⚠️ Turn this on only if you do not import this account\'s statements. Importing and automatic recording together can duplicate the charge.') }),
    ]),
    edicao ? caixa('ativa', a.ativa === 1, tr('Ativa', 'Active')) : null,
    el('p', { class: 'secao__nota', texto: ehRenda
      ? tr('A renda entra na projeção dos próximos 12 meses assim que for salva. Ela só vira lançamento de verdade ', 'Saved income appears in the forecast for the next 12 months. It becomes a transaction ')
        + tr('quando o dinheiro aparecer no extrato — ou no dia certo, se você ligar o lançamento automático acima.', 'when the deposit appears on the statement or on payday with automatic recording.')
      : tr('Cadastrar uma assinatura NÃO cria lançamento nenhum e não muda nenhum total. Ela projeta a cobrança; ', 'Saved subscriptions add expected charges to the forecast. ')
        + tr('o gasto só existe quando a cobrança aparecer de verdade.', 'Actual spending changes when the charge is recorded.') }),
  );

  const dados = () => ({
    nome: val(corpo, 'nome'),
    conta_id: Number(val(corpo, 'conta_id')),
    valor_centavos: lerValor(corpo, 'valor_centavos'),
    periodicidade: val(corpo, 'periodicidade'),
    dia_cobranca: val(corpo, 'dia_cobranca') ? Number(val(corpo, 'dia_cobranca')) : null,
    data_inicio: val(corpo, 'data_inicio'),
    data_fim: val(corpo, 'data_fim') || null,
    categoria_id: val(corpo, 'categoria_id') || null,
    tolerancia_centavos: Math.abs(lerValor(corpo, 'tolerancia_centavos', { obrigatorio: false }) ?? 100),
    tolerancia_pct: Number(val(corpo, 'tolerancia_pct') || 5),
    observacao: val(corpo, 'observacao'),
    tipo: ehRenda ? 'renda' : 'despesa',
    lancar_automatico: q(corpo, 'lancar_automatico')?.checked ? 1 : 0,
    ...(edicao ? { ativa: q(corpo, 'ativa')?.checked ? 1 : 0 } : {}),
  });

  const titulo = edicao
    ? (ehRenda ? tr('Editar renda', 'Edit income') : tr('Editar assinatura', 'Edit subscription'))
    : (ehRenda ? tr('Nova renda', 'Add income') : tr('Nova assinatura', 'Add subscription'));

  modal(titulo, corpo, {
    acoes: [
      edicao ? botao(tr('Excluir', 'Delete'), async () => {
        const ok = await confirmar(tr('Excluir assinatura', 'Delete subscription'),
          tr('"{nome}" será removida. As {n} cobrança(s) já observadas CONTINUAM no extrato — ', 'Delete "{nome}"? The {n} recorded charges will stay in your history. ', { nome: a.nome, n: a.cobrancas_observadas })
          + tr('elas são gastos que aconteceram. Só o vínculo é desfeito.', 'Only the links to the subscription are removed.'),
          { rotuloConfirmar: tr('Excluir', 'Delete'), perigo: true });
        if (!ok) return;
        await api(`/api/assinaturas/${a.assinatura_id}`, { metodo: 'DELETE' });
        fecharModal();
        aviso(tr('Assinatura excluída. As cobranças observadas foram preservadas.', 'Subscription deleted. Recorded charges stay in your history.'));
        await atualizar();
      }, { classe: 'botao--perigo' }) : null,
      botao(tr('Cancelar', 'Cancel'), fecharModal, { classe: 'botao--fantasma' }),
      botao(tr('Salvar', 'Save'), async () => {
        if (edicao) await api(`/api/assinaturas/${a.assinatura_id}`, { metodo: 'PUT', corpo: dados() });
        else await api('/api/assinaturas', { metodo: 'POST', corpo: dados() });

        // Salvar com lançamento automático ligado provisiona na hora o que já
        // venceu: sem isto, o salário só apareceria na próxima abertura do app,
        // e a tela ficaria mostrando "renda cadastrada" sem nenhum efeito.
        let provisionadas = 0;
        if (q(corpo, 'lancar_automatico')?.checked) {
          provisionadas = (await api('/api/assinaturas/provisionar', { metodo: 'POST' }).catch(() => ({ criadas: 0 }))).criadas;
        }

        fecharModal();
        aviso(provisionadas > 0
          ? tr('Salvo. {n} lançamento(s) já provisionado(s).', 'Saved. {n} transactions already created.', { n: provisionadas })
          : (edicao ? tr('Atualizado.', 'Updated.') : tr('Criado. Nenhum lançamento foi gerado.', 'Saved. No transactions were created.')));
        await atualizar();
      }, { classe: 'botao--forte' }),
    ].filter(Boolean),
  });
}

// ===========================================================================
// Comuns
// ===========================================================================

/**
 * O cabeçalho de toda tela.
 *
 * ⚠️ É aqui que o `decodificar` entra, e num lugar só — este é o ponto por onde
 * as ~60 telas passam. Aplicá-lo tela a tela produziria sessenta chamadas
 * divergindo em silêncio, e é exatamente o que a extração das primitivas
 * existe para evitar.
 *
 * ⚠️ O SUBTÍTULO NÃO é decodificado, e a razão não é estética: ele carrega
 * competência e regime — "Agosto de 2026 · regime de caixa" —, e data
 * embaralhando é a mesma classe de defeito que valor embaralhando. A regra é
 * a do `decodificar`: texto sim, cifra e data nunca.
 */
export function cabecalhoDeTela(titulo, subtitulo, acoes = null) {
  return el('div', { class: 'tela__cabecalho' }, [
    el('div', {}, [
      el('h1', { class: 'tela__titulo', texto: titulo }),
      subtitulo ? el('p', { class: 'tela__subtitulo', texto: subtitulo }) : null,
    ]),
    acoes,
  ]);
}

export function rotuloRegime(regime = estado.regime) {
  return regime === 'caixa' ? tr('regime de caixa', 'cash basis') : tr('regime de competência', 'accrual basis');
}

export function seletorDeRegime() {
  const s = selecao('regime', [
    { valor: 'competencia', rotulo: tr('Regime: competência', 'Method: accrual') },
    { valor: 'caixa', rotulo: tr('Regime: caixa', 'Method: cash') },
  ], estado.regime, { class: 'entrada entrada--regime' });
  s.addEventListener('change', () => definirRegime(s.value));
  s.title = tr('Competência: quando o gasto aconteceu. Caixa: quando o dinheiro saiu da conta.', 'Accrual uses the transaction date. Cash uses the date money moves in or out of the account.');
  return s;
}

export { frag, ALTURA_LINHA };
