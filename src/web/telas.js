/**
 * telas.js — as telas do app. Cada uma expõe `{ titulo, tecla, render() }`.
 */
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
  { titulo: 'Início', telas: ['painel'] },
  { titulo: 'Extrato', telas: ['transacoes'] },
  { titulo: 'Planejar', telas: ['orcamentos'] },
  { titulo: 'Perfil', telas: ['mais'] },
];
TELAS.mais = { titulo: 'Perfil', tecla: 'M', icone: 'ajustes', render: () => renderMais(estado.assinaturaBloqueada, api) };
TELAS['minha-assinatura'] = { titulo: 'Minha assinatura do yFinnance', render: () => renderMinhaAssinatura(api, estado.assinaturaBloqueada) };
TELAS['meus-dados'] = {
  titulo: 'Meus dados',
  render: () => renderMeusDados(api, { tenant: tenantAtual(), aoExcluir: finalizarExclusao, bloqueio: estado.assinaturaBloqueada }),
};
TELAS.sair = { titulo: 'Sair', render: () => renderSair(sair, estaLogado() && !estado.assinaturaBloqueada ? menuDaConta : null) };
TELAS.telegram = { titulo: 'Telegram', render: ([aba] = []) => renderTelegram(api, { aba, abrirLancamento }) };
TELAS.whatsapp = { titulo: 'WhatsApp', render: ([aba] = []) => renderWhatsApp(api, { aba, abrirLancamento }) };
TELAS.atendimento = { titulo: 'Atendimento', render: () => renderAtendimento(api) };
TELAS.aparencia = { titulo: 'Aparência', render: () => renderAparencia(preferenciaDeTema(), definirTema) };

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

/** Lê valor monetário de um campo, com erro legível em vez de NaN silencioso. */
function lerValor(raiz, nome, { obrigatorio = true } = {}) {
  const bruto = val(raiz, nome);
  if (!bruto) {
    if (!obrigatorio) return null;
    throw new Error('informe o valor');
  }
  return F.paraCentavos(bruto);
}

// ===========================================================================
// PAINEL
// ===========================================================================

/** "Bom dia" / "Boa tarde" / "Boa noite", pelo relógio local. */
function saudacao() {
  const h = new Date().getHours();
  if (h < 12) return 'Bom dia';
  if (h < 18) return 'Boa tarde';
  return 'Boa noite';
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
  return { texto: `${subiu ? '+' : '−'}${(Math.abs(v) * 100).toFixed(1).replace('.', ',')}%`, tom };
}

TELAS.painel = {
  titulo: 'Início',
  tecla: 'P',
  icone: 'painel',
  dica: 'Como você está no dia, na semana, no mês e no ano',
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
        botao('Novo lançamento', () => TELAS.transacoes.novo(), { classe: 'botao--forte' }),
      ]),
    ));

    if (semContas) {
      raiz.appendChild(secao('Comece por aqui', vazioNaoMontado(
        'Nenhuma conta ainda',
        'Cadastre a conta onde seu dinheiro fica. Depois dá para importar o extrato, conectar o banco ou lançar pelo assistente do Telegram.',
        {
          linha: 'rede não montada · 0 contas · 0 lançamentos',
          acao: botao('Criar conta', () => irPara('contas'), { classe: 'botao--forte' }),
        },
      )));
      return raiz;
    }

    // -----------------------------------------------------------------------
    // Os quatro números do topo
    // -----------------------------------------------------------------------
    raiz.appendChild(kpis([
      kpi({
        rotulo: 'Saldo consolidado', centavos: saldoBRL, formatar: (v) => F.brl(v),
        icone: 'cifrao', tom: 'marca',
        nota: `${consolidado.BRL?.contas ?? contasAtivas.length} conta(s)`,
        aoClicar: () => irPara('contas'),
      }),
      kpi({
        rotulo: 'Entradas do mês', centavos: doMes.entradas, formatar: (v) => F.brl(v),
        icone: 'seta_baixo', tom: 'pos',
        delta: pilulaDeVariacao(doMes.entradas, doAnterior.entradas, { bomSubir: true }),
        nota: `contra ${F.brl(doAnterior.entradas)} no mês anterior`,
      }),
      kpi({
        rotulo: 'Saídas do mês', centavos: doMes.saidas, formatar: (v) => F.brl(v),
        icone: 'seta_cima', tom: 'neg',
        delta: pilulaDeVariacao(doMes.saidas, doAnterior.saidas, { bomSubir: false }),
        nota: `contra ${F.brl(doAnterior.saidas)} no mês anterior`,
      }),
      kpi({
        rotulo: 'Resultado do mês', centavos: doMes.resultado, formatar: (v) => F.brl(v),
        icone: 'alvo', tom: doMes.resultado < 0 ? 'aten' : 'info',
        nota: doMes.sem_categoria > 0
          ? el('span', { class: 'pill pill--aten', texto: `${doMes.sem_categoria} sem categoria` })
          : `${doMes.quantidade} lançamento(s)`,
        aoClicar: doMes.sem_categoria > 0 ? () => irPara('transacoes/sem-categoria') : null,
      }),
    ]));

    // -----------------------------------------------------------------------
    // Fluxo de caixa + rosca de categorias
    // -----------------------------------------------------------------------
    const SERIES = [
      { chave: 'entradas', rotulo: 'Entradas', cor: 'var(--positivo)' },
      { chave: 'despesas', rotulo: 'Saídas', cor: 'var(--negativo)' },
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
      aria: 'Entradas e saídas dos últimos 12 meses',
    }));
    desenharFluxo('area');

    const totalCategorias = porCategoria.reduce((a, b) => a + b.total, 0);

    raiz.appendChild(el('div', { class: 'grade grade--2' }, [
      secao('Fluxo de caixa', [areaGrafico, legenda(SERIES)], {
        acoes: segmentado(
          [{ valor: 'area', rotulo: 'Área' }, { valor: 'linha', rotulo: 'Linha' }, { valor: 'barra', rotulo: 'Barra' }],
          'area', desenharFluxo, { aria: 'Formato do gráfico' },
        ),
      }),
      secao('Gastos por categoria', porCategoria.length === 0
        ? vazio('Nada categorizado neste mês', 'Categorize seus lançamentos para ver esta análise.')
        : rosca(porCategoria.map((c) => ({ nome: c.categoria, valor: c.total })), {
          formatar: (v) => F.brl(v),
          rotuloCentro: 'Total de saídas',
          aoClicar: () => irPara('relatorios'),
        })),
    ]));

    // -----------------------------------------------------------------------
    // Contas + últimos lançamentos
    // -----------------------------------------------------------------------
    raiz.appendChild(el('div', { class: 'grade grade--2' }, [
      secao('Suas contas', tabela([
        { chave: 'nome', titulo: 'Conta' },
        { chave: 'tipo', titulo: 'Tipo', render: (c) => rotuloTipoConta(c.tipo) },
        { titulo: 'Saldo', num: true, render: (c) => el('span', { class: `destaque ${F.classeValor(c.saldo_centavos)}`, texto: F.brl(c.saldo_centavos) }) },
        { chave: 'qtd_transacoes', titulo: 'Lanç.', num: true },
      ], contasAtivas, { aoClicarLinha: (c) => irPara(`transacoes/conta/${c.conta_id}`) })),

      secao('Últimos lançamentos', recentes.linhas.length === 0
        ? vazio('Nenhum lançamento ainda', 'Importe um extrato ou lance o primeiro à mão.')
        : movimentos(recentes.linhas.map((t) => movimento({
          titulo: t.descricao,
          meta: `${F.data(estado.regime === 'caixa' ? (t.data_caixa ?? t.data) : t.data)} · ${t.categoria_nome ?? 'Sem categoria'} · ${t.conta_nome}`,
          valor: F.brl(t.valor_centavos, { sinal: 'sempre' }),
          positivo: t.valor_centavos > 0,
          aoClicar: () => irPara('transacoes'),
        }))), {
        acoes: botao('Ver todos', () => irPara('transacoes'), { classe: 'botao--fantasma botao--mini' }),
      }),
    ]));

    // -----------------------------------------------------------------------
    // Detalhe do mês e alertas
    // -----------------------------------------------------------------------
    raiz.appendChild(secao(`Resultado de ${F.mesExtenso(mes)} em detalhe`, [
      pauta([
        linha('Lançamentos', String(doMes.quantidade)),
        linha('Essenciais', F.brl(doMes.essenciais)),
        linha('Discricionários', F.brl(doMes.discricionarios)),
        linha('Sem categoria', String(doMes.sem_categoria), doMes.sem_categoria > 0 ? 'v-aten' : ''),
        linha('Não conciliados', String(doMes.nao_conciliadas)),
        linha('Maior categoria', porCategoria[0] ? `${porCategoria[0].categoria} · ${F.percentual(porCategoria[0].total, totalCategorias)}` : '—'),
      ]),
    ], { nota: 'Transferências entre contas e pagamentos de fatura ficam fora destes totais (regras 6.2 e 6.3).' }));

    const alertas = montarAlertas(doMes);
    alertas.push(...await alertasDeRecorrencia());
    if (alertas.length) raiz.appendChild(secao('Atenção', el('div', { class: 'alertas' }, alertas)));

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
    blocos.push(el('div', { class: 'alerta alerta--atencao' }, [
      el('strong', { texto: `${a.nome}: ${a.sentido === 'aumento' ? 'aumento' : 'redução'} de ${F.brl(Math.abs(a.diferenca_centavos))}. ` }),
      `Esperado ${F.brl(a.esperado_centavos)}, cobrado ${F.brl(a.observado_centavos)}.`,
      botao('Ver', () => irPara('assinaturas'), { classe: 'botao--fantasma botao--mini' }),
    ]));
  }
  for (const z of assinaturas?.alertas.zumbis ?? []) {
    blocos.push(el('div', { class: 'alerta alerta--erro' }, [
      el('strong', { texto: `${z.nome}: cobrança ${z.atraso_dias} dias atrasada. ` }),
      'Ou você cancelou e esqueceu de desativar, ou o extrato do período não foi importado.',
      botao('Ver', () => irPara('assinaturas'), { classe: 'botao--fantasma botao--mini' }),
    ]));
  }
  for (const o of orcamento?.estourados ?? []) {
    blocos.push(el('div', { class: 'alerta alerta--erro' }, [
      el('strong', { texto: `Orçamento de ${o.categoria_nome} estourado em ${F.brl(Math.abs(o.restante_centavos))}. ` }),
      `Gasto ${F.brl(-o.gasto_centavos)} de ${F.brl(o.disponivel_centavos)}.`,
      botao('Ver', () => irPara('orcamentos'), { classe: 'botao--fantasma botao--mini' }),
    ]));
  }
  for (const o of orcamento?.acelerados ?? []) {
    blocos.push(el('div', { class: 'alerta alerta--atencao' }, [
      el('strong', { texto: `${o.categoria_nome} está acelerado: ` }),
      `${F.percentual(o.gasto_centavos, o.disponivel_centavos)} do orçamento com `
      + `${F.percentual(orcamento.fracao_do_mes, 1)} do mês decorrido. Faltam ${orcamento.dias_restantes} dias.`,
      botao('Ver', () => irPara('orcamentos'), { classe: 'botao--fantasma botao--mini' }),
    ]));
  }
  if (caixa?.primeiro_mes_negativo) {
    blocos.push(el('div', { class: 'alerta alerta--erro' }, [
      el('strong', { texto: `Saldo negativo previsto em ${F.mesExtenso(caixa.primeiro_mes_negativo)}. ` }),
      `No pior mês da projeção o saldo chega a ${F.brl(caixa.menor_saldo_centavos)}.`,
      botao('Ver fluxo', () => irPara('fluxo'), { classe: 'botao--fantasma botao--mini' }),
    ]));
  }
  if (caixa?.atrasado_centavos) {
    blocos.push(el('div', { class: 'alerta alerta--erro' }, [
      el('strong', { texto: `${F.brl(caixa.atrasado_centavos)} em faturas vencidas e não pagas. ` }),
      `${caixa.faturas_vencidas.length} fatura(s).`,
      botao('Ver faturas', () => irPara('faturas'), { classe: 'botao--fantasma botao--mini' }),
    ]));
  }
  return blocos;
}

function montarAlertas(t) {
  const lista = [];
  if (t.sem_categoria > 0) {
    lista.push(el('div', { class: 'alerta alerta--atencao' }, [
      el('strong', { texto: `${t.sem_categoria} lançamento(s) sem categoria. ` }),
      'Relatórios por categoria ficam incompletos até você classificá-los.',
      botao('Ver', () => irPara('transacoes/sem-categoria'), { classe: 'botao--fantasma botao--mini' }),
    ]));
  }
  if (t.resultado < 0) {
    lista.push(el('div', { class: 'alerta alerta--erro' }, [
      el('strong', { texto: `Resultado negativo no mês: ${F.brl(t.resultado)}. ` }),
      'As saídas superaram as entradas neste período.',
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
    const nome = t.categoria_nome ?? 'Sem categoria';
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
    return el('div', {}, [cabeca, el('div', { class: 'cp__rodape', texto: 'Nenhum lançamento.' })]);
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
        ? `+ ${resto.length} outra(s) · ${F.brl(restoTotal)}. Clique para ver os ${linhas.length} lançamentos.`
        : `${linhas.length} lançamento(s). Clique para ver todos.`,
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
      el('span', {}, [`${linhas.length} lançamento(s) · `, el('strong', { texto: F.brl(A.somaAbsoluta(linhas)) })]),
      el('span', {}, [`${grupos.length} contraparte(s)`]),
      grupos[0] ? el('span', {}, ['maior: ', el('strong', { texto: `${grupos[0].nome} — ${F.brl(grupos[0].total)}` })]) : null,
    ]),
    // O aviso é a razão de `conferir` existir: agregado e lista são DUAS
    // consultas, e se um dia discordarem a tela diz, em vez de exibir uma
    // lista plausível que não explica o total ao lado dela.
    ...problemas.map((p) => el('p', { class: 'detalhe__aviso', texto: `⚠ Detalhe divergente: ${p}.` })),
    tabela([
      { titulo: 'Data', render: (t) => F.data(estado.regime === 'caixa' ? (t.data_caixa ?? t.data) : t.data) },
      { titulo: 'Para quem', render: (t) => A.paraQuem(t) },
      { titulo: 'Descrição', render: (t) => t.descricao },
      { titulo: 'Conta', chave: 'conta_nome' },
      { titulo: 'Categoria', render: (t) => t.categoria_nome ?? '—' },
      { titulo: 'Valor', num: true, render: (t) => el('span', { class: F.classeValor(t.valor_centavos), texto: F.brl(t.valor_centavos) }) },
    ], ordenadas, { aoClicarLinha: (t) => formularioTransacao(t), vazio: 'Nenhum lançamento no recorte.' }),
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
  { valor: 'lancamentos', rotulo: 'Lançamentos' },
  { valor: 'faturas', rotulo: 'Faturas' },
  { valor: 'importar', rotulo: 'Importar' },
];

TELAS.transacoes = {
  titulo: 'Extrato',
  tecla: 'L',
  icone: 'transacoes',
  dica: 'Lançamentos, faturas do cartão e importação',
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
    raiz.appendChild(cabecalhoDeTela('Movimento', 'Filtro composto, busca full-text e edição em lote',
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

    raiz.appendChild(secao('Filtro', areaFiltro));
    raiz.appendChild(secao('Totais do filtro', areaTotais, {
      nota: 'Transferências e pagamentos de fatura estão excluídos destes totais.',
    }));
    raiz.appendChild(secao('Lançamentos', [areaLote, areaTabela]));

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
          rotulo: 'Entradas no filtro', centavos: t.entradas ?? 0, formatar: (v) => F.brl(v),
          icone: 'seta_baixo', tom: 'pos',
        }),
        kpi({
          rotulo: 'Saídas no filtro', centavos: t.saidas ?? 0, formatar: (v) => F.brl(v),
          icone: 'seta_cima', tom: 'neg',
        }),
        kpi({
          rotulo: 'Resultado', centavos: t.resultado ?? 0, formatar: (v) => F.brl(v),
          icone: 'alvo', tom: (t.resultado ?? 0) < 0 ? 'aten' : 'info',
          nota: `${t.quantidade ?? 0} lançamento(s)`,
        }),
        kpi({
          rotulo: 'Precisam de atenção', texto: String((t.sem_categoria ?? 0) + (t.nao_conciliadas ?? 0)),
          icone: 'sino', tom: (t.sem_categoria ?? 0) > 0 ? 'aten' : 'marca',
          nota: `${t.sem_categoria ?? 0} sem categoria · ${t.nao_conciliadas ?? 0} não conciliados`,
        }),
      );
      areaTotais.replaceChildren(pauta([
        linha('Lançamentos', String(t.quantidade ?? 0)),
        linha('Entradas', F.brl(t.entradas), 'v-pos'),
        linha('Saídas', F.brl(t.saidas), 'v-neg'),
        linha('Resultado', F.brl(t.resultado), `destaque ${F.classeValor(t.resultado)}`),
        linha('Sem categoria', String(t.sem_categoria ?? 0)),
        linha('Não conciliados', String(t.nao_conciliadas ?? 0)),
      ]));
    }

    function desenharTabela() {
      if (cache.total === 0) {
        areaTabela.replaceChildren(vazio(
          'Nenhum lançamento com este filtro',
          'Ajuste o filtro acima, ou registre o primeiro lançamento.',
          botao('Novo lançamento', () => formularioTransacao(null), { classe: 'botao--forte' }),
        ));
        return;
      }

      const cabecalho = el('div', { class: 'lv__cabecalho' }, [
        el('span', { class: 'lv__c-sel' }, [caixaTodas()]),
        colunaOrdenavel('Data', 'data'),
        colunaOrdenavel('Descrição', 'descricao'),
        colunaOrdenavel('Categoria', 'categoria'),
        colunaOrdenavel('Conta', 'conta'),
        el('span', { class: 'lv__c-metodo', texto: 'Método' }),
        colunaOrdenavel('Valor', 'valor', true),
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
        el('p', { class: 'lv__rodape', texto: `${cache.total} lançamento(s) · ${cache.carregadas} carregado(s)` }),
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
      const c = el('input', { type: 'checkbox', class: 'caixa', title: 'Selecionar as carregadas' });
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
      const naOrigem = t.descricao_original !== t.descricao ? ` · extrato: ${t.descricao_original}` : '';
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
        el('span', { class: 'lv__c-categoria', texto: t.categoria_nome ?? '—' }),
        el('span', { class: 'lv__c-conta', texto: t.conta_nome }),
        el('span', { class: 'lv__c-metodo', texto: t.metodo ?? '—' }),
        el('span', { class: `lv__c-valor num ${F.classeValor(t.valor_centavos)}`, texto: F.brl(t.valor_centavos) }),
      ]);

      return alvoDoReticulo(
        linhaNo,
        `${t.conta_nome} · ${t.categoria_nome ?? 'sem categoria'}${naOrigem}`,
        F.brl(t.valor_centavos),
      );
    }

    function atualizarLote() {
      areaLote.classList.toggle('oculto', selecionadas.size === 0);
      if (selecionadas.size === 0) return;
      areaLote.replaceChildren(
        el('span', { class: 'barra-lote__texto', texto: `${selecionadas.size} selecionado(s)` }),
        botao('Categorizar', () => loteCategorizar(recarregar), { classe: 'botao--mini' }),
        botao('Conciliar', () => loteMudar({ conciliado: 1 }, recarregar), { classe: 'botao--mini' }),
        botao('Desconciliar', () => loteMudar({ conciliado: 0 }, recarregar), { classe: 'botao--mini' }),
        botao('Limpar seleção', () => { selecionadas.clear(); atualizarLote(); desenharTabela(); }, { classe: 'botao--fantasma botao--mini' }),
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
      { aria: 'Vista do movimento' }),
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
      el('h1', { class: 'lancamentos__titulo', texto: 'Lançamentos' }),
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

  const buscaInput = texto('busca', filtro.busca, { placeholder: 'buscar em descrição, contraparte, observação…' });
  let debounce;
  buscaInput.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(aplicar, 220);
  });

  form.append(
    campo('Busca  (/)', buscaInput),
    campo('Conta', selecao('conta_id', opcoesConta({ incluirVazio: true }), filtro.conta_id, { onchange: aplicar })),
    campo('Categoria', selecao('categoria_id', [{ valor: '', rotulo: '— todas —' }, ...opcoesCategoria({ incluirVazio: false })], filtro.categoria_id, { onchange: aplicar })),
    campo('De', dataInput('de', filtro.de, { onchange: aplicar })),
    campo('Até', dataInput('ate', filtro.ate, { onchange: aplicar })),
    campo('Sentido', selecao('sentido', [
      { valor: '', rotulo: '— ambos —' }, { valor: 'saida', rotulo: 'Saídas' }, { valor: 'entrada', rotulo: 'Entradas' },
    ], filtro.sentido, { onchange: aplicar })),
    campo('Conciliação', selecao('conciliado', [
      { valor: '', rotulo: '— todos —' }, { valor: '1', rotulo: 'Conciliados' }, { valor: '0', rotulo: 'Não conciliados' },
    ], filtro.conciliado, { onchange: aplicar })),
    campo('Origem', selecao('origem', [
      { valor: '', rotulo: '— todas —' },
      ...['manual', 'ofx', 'csv_conta', 'csv_fatura', 'pdf_fatura', 'recorrencia'].map((o) => ({ valor: o, rotulo: o })),
    ], filtro.origem, { onchange: aplicar })),
    el('div', { class: 'filtro__acoes' }, [
      caixa('sem_categoria', filtro.sem_categoria, 'Só sem categoria'),
      botao('Limpar', () => {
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
  aviso(`${ids.size} lançamento(s) atualizado(s).`);
  ids.clear();
  await recarregar();
}

export function loteCategorizar(recarregar, ids = selecionadas) {
  const sel = selecao('categoria_id', opcoesCategoria(), '');
  modal('Categorizar em lote', campo('Categoria', sel, { dica: `${ids.size} lançamento(s) serão alterados.` }), {
    acoes: [
      botao('Cancelar', fecharModal, { classe: 'botao--fantasma' }),
      botao('Aplicar', async () => {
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
      `${F.brl(t.valor_centavos)} passa a ser o TOTAL de "${t.descricao}", e ${F.data(t.data)} vira a `
      + 'competência da primeira parcela. O lançamento à vista é substituído pelas parcelas.' }),
    campo('Dividido em quantas vezes?', texto('numero_parcelas', '2', { inputmode: 'numeric', autocomplete: 'off' })),
    previa,
  );

  const verParcelas = () => {
    const n = Number(val(corpo, 'numero_parcelas'));
    if (!Number.isInteger(n) || n < 2 || n > 99) {
      previa.textContent = 'Informe um inteiro entre 2 e 99.';
      return;
    }
    const partes = F.ratear(t.valor_centavos, n);
    const base = partes[0];
    const iguais = partes.filter((p) => p === base).length;
    const quanto = iguais === n
      ? `${n}× de ${F.brl(Math.abs(base))}`
      : `${iguais}× de ${F.brl(Math.abs(base))} e ${n - iguais}× de ${F.brl(Math.abs(partes[n - 1]))}`;
    const mesInicial = t.data.slice(0, 7);
    previa.textContent = `${quanto}, de ${F.mesCurto(mesInicial)} a `
      + `${F.mesCurto(F.somarMesesNoMes(mesInicial, n - 1))}. A soma fecha exata em ${F.brl(t.valor_centavos)}.`;
  };
  verParcelas();
  q(corpo, 'numero_parcelas').addEventListener('input', verParcelas);

  const salvar = async () => {
    const n = Number(val(corpo, 'numero_parcelas'));
    const p = await enviar(() => ({ numero_parcelas: n }));
    fecharModal();
    aviso(`Dividido em ${p.parcelas.length} parcelas, somando ${F.brl(p.soma_parcelas)}.`);
    await atualizar();
  };

  const m = modal('Parcelar lançamento', corpo, {
    acoes: [
      botao('Cancelar', fecharModal, { classe: 'botao--fantasma' }),
      botao('Parcelar', salvar, { classe: 'botao--forte' }),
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
  titulo: 'Contas e cartões',
  tecla: 'C',
  async render() {
    const raiz = el('div', {});
    raiz.appendChild(cabecalhoDeTela('Contas e cartões', 'Onde o dinheiro está',
      botao('Nova conta', () => formularioConta(null), { classe: 'botao--forte' })));

    const ativas = estado.contas.filter((c) => !c.arquivada);
    const arquivadas = estado.contas.filter((c) => c.arquivada);

    raiz.appendChild(secao('Ativas', ativas.length === 0
      ? vazio('Nenhuma conta ativa', 'Cadastre uma conta ou cartão para acompanhar seus saldos e lançamentos.',
        botao('Criar primeira conta', () => formularioConta(null), { classe: 'botao--forte' }))
      : tabela([
        { chave: 'nome', titulo: 'Conta' },
        { titulo: 'Tipo', render: (c) => rotuloTipoConta(c.tipo) },
        { titulo: 'Saldo inicial', num: true, render: (c) => F.brl(c.saldo_inicial_centavos) },
        { titulo: 'Saldo atual', num: true, render: (c) => el('span', { class: `destaque ${F.classeValor(c.saldo_centavos)}`, texto: F.brl(c.saldo_centavos) }) },
        { chave: 'qtd_transacoes', titulo: 'Lanç.', num: true },
        { titulo: '', render: (c) => el('div', { class: 'acoes-linha' }, [
          botao('Ver', () => irPara(`transacoes/conta/${c.conta_id}`), { classe: 'botao--fantasma botao--mini' }),
          botao('Editar', () => formularioConta(c), { classe: 'botao--fantasma botao--mini' }),
        ]) },
      ], ativas)));

    if (arquivadas.length) {
      raiz.appendChild(secao('Arquivadas', tabela([
        { chave: 'nome', titulo: 'Conta' },
        { titulo: 'Saldo', num: true, render: (c) => F.brl(c.saldo_centavos) },
        { titulo: '', render: (c) => botao('Reativar', async () => {
          await api(`/api/contas/${c.conta_id}`, { metodo: 'PUT', corpo: { arquivada: 0 } });
          aviso('Conta reativada.');
          await atualizar();
        }, { classe: 'botao--fantasma botao--mini' }) },
      ], arquivadas), { nota: 'Conta arquivada some das telas mas mantém todo o histórico.' }));
    }

    return raiz;
  },
};

export function formularioConta(c, tipoInicial = 'conta_corrente') {
  const edicao = !!c;
  const corpo = el('div', { class: 'formulario' });
  const camposCartao = el('div', { class: 'formulario__grupo oculto' });

  const selTipo = selecao('tipo', [
    { valor: 'conta_corrente', rotulo: 'Conta corrente' },
    { valor: 'cartao_credito', rotulo: 'Cartão de crédito' },
    { valor: 'dinheiro', rotulo: 'Dinheiro' },
    { valor: 'poupanca', rotulo: 'Poupança' },
    { valor: 'investimento', rotulo: 'Investimento' },
    { valor: 'outro', rotulo: 'Outro' },
  ], c?.tipo ?? tipoInicial);

  const alternar = () => camposCartao.classList.toggle('oculto', selTipo.value !== 'cartao_credito');
  selTipo.addEventListener('change', alternar);

  camposCartao.append(
    campo('Dia do fechamento', texto('dia_fechamento', c?.dia_fechamento ?? '', { inputmode: 'numeric', placeholder: '20' }), {
      dica: 'Dia em que a fatura fecha. Compras depois disso caem na fatura seguinte.',
    }),
    campo('Dia do vencimento', texto('dia_vencimento', c?.dia_vencimento ?? '', { inputmode: 'numeric', placeholder: '27' })),
    campo('Limite total', numeroInput('limite_total_centavos', c?.limite_total_centavos ? F.paraCampo(c.limite_total_centavos) : '', { placeholder: '5.000,00' })),
  );

  corpo.append(
    campo('Nome', texto('nome', c?.nome ?? '', { placeholder: 'Nubank — Conta' })),
    campo('Tipo', selTipo),
    campo('Instituição', texto('instituicao', c?.instituicao ?? '', { placeholder: 'Nubank' })),
    campo('Saldo inicial', numeroInput('saldo_inicial_centavos', c ? F.paraCampo(c.saldo_inicial_centavos) : '0,00'), {
      dica: 'O saldo na data abaixo. Todo saldo posterior é calculado a partir daqui.',
    }),
    campo('Data do saldo inicial', dataInput('data_saldo_inicial', c?.data_saldo_inicial ?? F.hojeISO())),
    campo('Moeda', texto('moeda', c?.moeda ?? 'BRL', { maxlength: '3' })),
    camposCartao,
    edicao ? caixa('arquivada', !!c.arquivada, 'Arquivada') : null,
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
    aviso(edicao ? 'Conta atualizada.' : 'Conta criada.');
    await atualizar();
  };

  modal(edicao ? 'Editar conta' : 'Nova conta', corpo, {
    acoes: [
      edicao && c.qtd_transacoes === 0 ? botao('Excluir', async () => {
        const ok = await confirmar('Excluir conta', `A conta "${c.nome}" será removida. Ela não tem lançamentos.`, { rotuloConfirmar: 'Excluir', perigo: true });
        if (!ok) return;
        await api(`/api/contas/${c.conta_id}`, { metodo: 'DELETE' });
        fecharModal();
        aviso('Conta excluída.');
        await atualizar();
      }, { classe: 'botao--perigo' }) : null,
      botao('Cancelar', fecharModal, { classe: 'botao--fantasma' }),
      botao('Salvar', salvar, { classe: 'botao--forte' }),
    ].filter(Boolean),
  });
}

function rotuloTipoConta(tipo) {
  return {
    conta_corrente: 'Conta corrente', cartao_credito: 'Cartão de crédito', dinheiro: 'Dinheiro',
    investimento: 'Investimento', poupanca: 'Poupança', outro: 'Outro',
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
  { valor: 'despesa', rotulo: 'Despesas' },
  { valor: 'receita', rotulo: 'Receitas' },
  { valor: 'sistema', rotulo: 'Sistema' },
];

TELAS.categorias = {
  titulo: 'Categorias',
  tecla: 'T',
  icone: 'categorias',
  dica: 'Para onde o dinheiro vai, e como você o classifica',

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
    }).sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome, 'pt-BR'));

    const totalGeral = comTotais.reduce((a, c) => a + c.total, 0);
    const maior = comTotais[0]?.total || 1;
    const usadas = comTotais.filter((c) => c.qtd > 0).length;
    const todas = estado.categorias.filter((c) => !c.arquivada).length;
    const semUso = estado.categorias.filter((c) => !c.arquivada && !c.sistema && qtdDe(c.categoria_id) === 0).length;

    const raiz = el('div', {});
    raiz.appendChild(cabecalhoDeTela('Categorias', `${F.mesExtenso(mes)} · ${rotuloRegime()}`,
      el('div', { class: 'cab__acoes' }, [
        seletorDeRegime(),
        botao('Nova categoria', () => formularioCategoria(null), { classe: 'botao--forte' }),
      ])));

    raiz.appendChild(el('div', { class: 'abas' }, [
      segmentado(TIPOS_CATEGORIA, tipo, (v) => irPara(`categorias/${v}`), { aria: 'Tipo de categoria' }),
    ]));

    raiz.appendChild(kpis([
      kpi({
        rotulo: tipo === 'receita' ? 'Entradas do mês' : 'Movimentado no mês',
        centavos: totalGeral, formatar: (v) => F.brl(v),
        icone: 'cifrao', tom: tipo === 'receita' ? 'pos' : 'marca',
        nota: `em ${usadas} categoria(s)`,
      }),
      kpi({
        rotulo: 'Maior categoria', texto: comTotais[0]?.nome ?? '—',
        icone: 'alvo', tom: 'info',
        nota: comTotais[0] ? `${F.brl(comTotais[0].total)} · ${F.percentual(comTotais[0].total, totalGeral)}` : null,
      }),
      kpi({
        rotulo: 'Categorias cadastradas', texto: String(todas),
        icone: 'categorias', tom: 'info',
        nota: `${estado.arvore.length} grupo(s) de primeiro nível`,
      }),
      kpi({
        rotulo: 'Sem uso neste mês', texto: String(semUso),
        icone: 'sino', tom: semUso > 12 ? 'aten' : 'info',
        nota: 'candidatas a arquivar',
      }),
    ]));

    if (comTotais.length === 0) {
      raiz.appendChild(secao('Nada aqui', vazio('Nenhuma categoria deste tipo',
        'Crie a primeira para começar a classificar seus lançamentos.',
        botao('Nova categoria', () => formularioCategoria(null), { classe: 'botao--forte' }))));
      return raiz;
    }

    raiz.appendChild(secao(rotuloTipoCategoria(tipo === 'sistema' ? 'transferencia' : tipo),
      el('div', { class: 'cats' }, comTotais.map((c) => fichaDeCategoria(c, { maior, totalGeral }))), {
      nota: 'Ordenadas pelo que movimentaram no mês. Clique no nome para editar, ou na etiqueta de uma '
        + 'subcategoria para ver os lançamentos dela.',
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
        title: 'Editar esta categoria',
      }, [c.nome]),
      c.essencial ? pill('essencial', 'info') : null,
      c.sistema ? pill('sistema', '') : null,
      el('span', { class: 'cat__valor' }, [
        el('strong', { texto: F.brl(c.total) }),
        el('span', { class: 'cat__pct', texto: totalGeral > 0 ? ` · ${F.percentual(c.total, totalGeral)}` : '' }),
      ]),
    ]),
    barra(fracao, { rotulo: `${F.percentual(c.total, totalGeral)} do período` }),
    el('div', { class: 'cat__meta' }, [
      `${c.qtd} lançamento(s)`,
      c.filhas.length ? ` · ${c.filhas.length} subcategoria(s)` : ' · sem subcategorias',
    ]),
    usadas.length || paradas.length ? el('div', { class: 'cat__filhas' }, [
      ...usadas.map((f) => el('button', {
        type: 'button', class: 'cat-ficha', title: `Ver lançamentos de ${f.nome}`,
        onclick: () => irPara(`transacoes/categoria/${f.categoria_id}`),
      }, [
        el('span', { texto: f.nome }),
        el('span', { class: 'cat-ficha__valor', texto: F.brl(f.total) }),
      ])),
      // As paradas ficam por último e apagadas: elas existem no cadastro e não
      // aconteceram no mês. Escondê-las faria a pessoa recriar uma categoria
      // que já existe.
      ...paradas.map((f) => el('button', {
        type: 'button', class: 'cat-ficha cat-ficha--parada', title: 'Sem lançamentos no período — clique para editar',
        onclick: () => formularioCategoria(f),
      }, [el('span', { texto: f.nome })])),
    ]) : null,
  ]);
}

function rotuloTipoCategoria(tipo) {
  return { despesa: 'Despesas', receita: 'Receitas', investimento: 'Investimentos', transferencia: 'Transferências (sistema)' }[tipo] ?? tipo;
}

function formularioCategoria(c) {
  const edicao = !!c;
  const corpo = el('div', { class: 'formulario' });
  const raizes = estado.arvore.map((r) => ({ valor: r.categoria_id, rotulo: r.nome }));

  corpo.append(
    campo('Nome', texto('nome', c?.nome ?? '')),
    campo('Tipo', selecao('tipo', [
      { valor: 'despesa', rotulo: 'Despesa' }, { valor: 'receita', rotulo: 'Receita' },
      { valor: 'investimento', rotulo: 'Investimento' }, { valor: 'transferencia', rotulo: 'Transferência' },
    ], c?.tipo ?? 'despesa', { disabled: c?.sistema ? 'disabled' : null })),
    campo('Categoria pai', selecao('categoria_pai_id', [{ valor: '', rotulo: '— nível principal —' }, ...raizes], c?.categoria_pai_id ?? '')),
    caixa('essencial', !!c?.essencial, 'Gasto essencial (não discricionário)'),
    edicao ? caixa('arquivada', !!c.arquivada, 'Arquivada') : null,
    c?.sistema ? el('p', { class: 'campo__dica', texto: 'Categoria de sistema: o tipo é fixo porque as regras 6.2 e 6.3 dependem dele. O nome pode mudar.' }) : null,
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
    aviso('Categoria salva.');
    await atualizar();
  };

  modal(edicao ? 'Editar categoria' : 'Nova categoria', corpo, {
    acoes: [
      edicao && !c.sistema && c.qtd_transacoes === 0 ? botao('Excluir', async () => {
        const ok = await confirmar('Excluir categoria', `"${c.nome}" será removida.`, { rotuloConfirmar: 'Excluir', perigo: true });
        if (!ok) return;
        await api(`/api/categorias/${c.categoria_id}`, { metodo: 'DELETE' });
        fecharModal();
        await atualizar();
      }, { classe: 'botao--perigo' }) : null,
      botao('Cancelar', fecharModal, { classe: 'botao--fantasma' }),
      botao('Salvar', salvar, { classe: 'botao--forte' }),
    ].filter(Boolean),
    largura: '32rem',
  });
}

// ===========================================================================
// IMPORTAR
// ===========================================================================

TELAS.importar = {
  titulo: 'Importar',
  tecla: 'I',
  dica: 'OFX, CSV e PDF de fatura',
  async render() {
    const [arquivos, lotes] = await Promise.all([
      api('/api/importar/arquivos'),
      api('/api/importar/lotes'),
    ]);

    const raiz = el('div', {});
    raiz.appendChild(cabecalhoDeTela('Importar', 'Nada entra no banco sem você confirmar',
      botao('Atualizar lista', () => atualizar())));

    /**
     * ⛔ Os bytes sobem pela rota de upload e passam a ser endereçados por id
     * (Fase R). A versão anterior desta tela listava uma pasta do servidor e
     * mandava o NOME do arquivo, que a API hospedada não aceita.
     */
    const seletor = el('input', {
      type: 'file', multiple: 'multiple', accept: '.ofx,.qfx,.csv,.txt,.pdf', class: 'importar__arquivos',
      'aria-label': 'Arquivos do banco',
    });
    const enviar = botao('Enviar arquivos', async () => {
      const lista = [...(seletor.files ?? [])];
      if (lista.length === 0) { aviso('Escolha ao menos um arquivo.', 'atencao'); return; }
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
      if (enviados) aviso(`${enviados} arquivo(s) enviado(s). Marque os da mesma conta ou cartão e importe.`);
      await atualizar();
    }, { classe: 'botao--forte' });

    raiz.appendChild(secao('Enviar extratos e faturas', [
      el('div', { class: 'aviso' }, [
        'Exporte do app do banco o extrato (OFX ou CSV) ou a fatura do cartão (CSV ou PDF). ',
        'Pode enviar vários meses de uma vez. ',
        el('strong', { texto: 'Toda importação passa por uma pré-visualização, e você escolhe linha a linha o que entra.' }),
      ]),
      el('div', { class: 'importar__envio' }, [seletor, enviar]),
    ], { nota: 'Extensões aceitas: .ofx, .qfx, .csv, .txt e .pdf. Os arquivos ficam guardados por 30 dias para a importação; os lançamentos ficam.' }));

    const marcados = new Set();
    const importarMarcados = botao('Importar marcados', async () => {
      const escolhidos = arquivos.arquivos.filter((a) => marcados.has(a.arquivo_id));
      if (escolhidos.length === 0) { aviso('Marque ao menos um arquivo.', 'atencao'); return; }
      await assistenteDeImportacao(escolhidos);
    }, { classe: 'botao--forte botao--mini' });

    raiz.appendChild(secao('Arquivos enviados', arquivos.arquivos.length === 0
      ? vazio('Nenhum arquivo enviado',
        'Envie acima o extrato ou a fatura exportados pelo banco. Vários meses da mesma conta entram numa importação só.')
      : [
        tabela([
          {
            titulo: '',
            render: (a) => {
              const c = el('input', { type: 'checkbox', class: 'caixa', 'aria-label': `Marcar ${a.nome}` });
              c.addEventListener('change', () => { if (c.checked) marcados.add(a.arquivo_id); else marcados.delete(a.arquivo_id); });
              return c;
            },
          },
          { chave: 'nome', titulo: 'Arquivo' },
          { titulo: 'Formato provável', render: (a) => marca(a.formato_provavel, 'neutra') },
          { titulo: 'Tamanho', num: true, render: (a) => F.bytes(a.bytes) },
          { titulo: 'Enviado', render: (a) => F.instante(a.recebido_em) },
          { titulo: '', render: (a) => botao('Importar', () => assistenteDeImportacao([a]), { classe: 'botao--mini' }) },
        ], arquivos.arquivos),
        el('div', { class: 'importar__acoes' }, [importarMarcados]),
      ]));

    raiz.appendChild(secao('Histórico de importações', lotes.lotes.length === 0
      ? vazio('Nenhuma importação ainda', 'O histórico aparece aqui, e cada lote pode ser desfeito com um clique.')
      : tabela([
        { titulo: 'Quando', render: (l) => F.instante(l.importado_em) },
        { chave: 'arquivo', titulo: 'Arquivo' },
        { chave: 'conta_nome', titulo: 'Conta' },
        { titulo: 'Formato', render: (l) => marca(l.formato, 'neutra') },
        { titulo: 'Período', render: (l) => `${F.data(l.periodo_inicio)} – ${F.data(l.periodo_fim)}` },
        { chave: 'qtd_novas', titulo: 'Importados', num: true },
        { titulo: 'Ainda no banco', num: true, render: (l) => String(l.transacoes_atuais) },
        {
          titulo: '',
          render: (l) => (l.desfeito_em
            ? marca('desfeito', 'neutra')
            : botao('Desfazer', async () => {
              const ok = await confirmar('Desfazer importação',
                `Os ${l.transacoes_atuais} lançamento(s) do arquivo "${l.arquivo}" serão removidos. `
                + 'Pagamentos de fatura e transferências que este lote pareou voltam a ficar soltos. '
                + 'Lançamentos que você editou depois de importar serão mantidos.',
                { rotuloConfirmar: 'Desfazer', perigo: true });
              if (!ok) return;
              const r = await api(`/api/importar/lotes/${l.lote_id}`, { metodo: 'DELETE' });
              aviso(r.aviso ?? `${r.removidas} lançamento(s) removido(s).`, r.aviso ? 'atencao' : 'ok', 7000);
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
    { valor: 'ofx', rotulo: 'OFX — extrato ou fatura' },
    { valor: 'csv_conta', rotulo: 'CSV — extrato de conta' },
    { valor: 'csv_fatura', rotulo: 'CSV — fatura de cartão' },
    { valor: 'pdf_fatura', rotulo: 'PDF — fatura de cartão' },
    { valor: 'pdf_conta', rotulo: 'PDF — extrato de conta' },
  ], formatoInicial);

  const ehFatura = (formato) => formato === 'csv_fatura' || formato === 'pdf_fatura';
  const ativas = estado.contas.filter((c) => !c.arquivada);
  const selConta = selecao('conta_id', [], '', { 'aria-labelledby': 'importacao-rotulo-destino', 'aria-describedby': 'importacao-dica-destino' });
  const rotuloDestino = el('span', { id: 'importacao-rotulo-destino', class: 'campo__rotulo' });
  const dicaDestino = el('span', { id: 'importacao-dica-destino', class: 'campo__dica' });
  const campoDestino = el('label', { class: 'campo' }, [rotuloDestino, selConta, dicaDestino]);
  const semDestino = el('div', { class: 'formulario__grupo oculto' });
  const campoSinal = caixa('inverter_sinal', formatoInicial === 'csv_fatura', 'Inverter sinal (fatura lista compra como positivo)');
  const inverterSinal = q(campoSinal, 'inverter_sinal');

  const areaMapeamento = el('div', {});
  areaCsv.append(
    el('p', {
      class: 'campo__dica',
      texto: varios
        ? 'O layout do CSV varia entre bancos. O app propõe o mapeamento pelo primeiro arquivo e usa o mesmo nos outros: envie juntos só arquivos do mesmo banco.'
        : 'O layout do CSV varia entre bancos e entre exportações. O app propõe o mapeamento, você confirma.',
    }),
    areaMapeamento,
    botao('Detectar colunas', async () => {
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
      rotulo: `${i}: ${r.cabecalho[i] ?? `(coluna ${i + 1})`}`,
    }));
    const campos = [
      ['data', 'Data', true], ['descricao', 'Descrição', true], ['valor', 'Valor', false],
      ['entrada', 'Entrada (se separado)', false], ['saida', 'Saída (se separado)', false],
      ['identificador', 'Identificador', false], ['contraparte', 'Contraparte', false], ['parcela', 'Parcela', false],
    ];

    areaMapeamento.replaceChildren(
      r.problemas.length
        ? el('div', { class: 'aviso aviso--erro' }, [el('strong', { texto: 'Confira: ' }), r.problemas.join(' · ')])
        : el('div', { class: 'aviso aviso--ok', texto: `Detectado: delimitador "${r.delimitador === '\t' ? 'TAB' : r.delimitador}", ${r.encoding}, ${r.totalLinhas} linha(s), cabeçalho ${r.temCabecalho ? 'sim' : 'não'}.` }),
      ...(r.datasAmbiguas > 0
        ? [el('div', { class: 'aviso' }, [
          el('strong', { texto: `${r.datasAmbiguas} data(s) ambíguas. ` }),
          '03/08 pode ser 3 de agosto ou 8 de março. O app está lendo como pt-BR (dia primeiro) — confira na pré-visualização.',
        ])]
        : []),
      ...campos.map(([chave, rotulo]) => campo(rotulo, selecao(`col_${chave}`, [
        { valor: '', rotulo: '— não usar —' }, ...colunas,
      ], r.mapeamento[chave] ?? ''), { dica: r.confianca[chave] ? `detectado por ${r.confianca[chave]}` : null })),
      el('div', { class: 'rolagem' }, [tabela(
        Array.from({ length: r.nColunas }, (_, i) => ({ chave: String(i), titulo: `col ${i}` })),
        r.amostra.map((l) => Object.fromEntries(l.map((c, i) => [String(i), c]))),
        { vazio: 'sem amostra' },
      )]),
    );
  }

  const dicaMes = el(varios ? 'p' : 'span', { id: 'importacao-dica-mes', class: 'campo__dica' });
  const erroMes = el('span', { id: 'importacao-erro-mes', class: 'campo__erro oculto', role: 'alert' });
  const entradaMes = varios ? null : texto('mes_referencia', '', {
    placeholder: 'AAAA-MM (ex.: 2026-08)', 'aria-labelledby': 'importacao-rotulo-mes',
    'aria-describedby': 'importacao-dica-mes importacao-erro-mes',
  });
  areaFatura.append(varios ? dicaMes : el('label', { class: 'campo' }, [
    el('span', { id: 'importacao-rotulo-mes', class: 'campo__rotulo', texto: 'Mês de referência da fatura (opcional)' }),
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
      { rotulo: 'arquivo', estado: 'vencida' },
      { rotulo: 'mapear', estado: 'atual' },
      { rotulo: 'conferir', estado: 'espera' },
      { rotulo: 'importar', estado: 'espera' },
    ], { aria: 'Etapas da importação' }),
    campo(varios ? `Arquivos (${lista.length})` : 'Arquivo',
      el('ul', { class: 'importar__lista' }, lista.map((a) => el('li', { texto: a.nome })))),
    // `append` escreveria `null` como texto: o aviso entra só quando existe.
    ...(formatos.size > 1
      ? [el('div', { class: 'aviso' }, ['Os arquivos marcados parecem ser de formatos diferentes. Importe juntos só extratos ou faturas da mesma conta.'])]
      : []),
    campo('Formato', selFormato),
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
      exibirErroMes('Informe o mês no formato AAAA-MM, por exemplo 2026-08, ou deixe em branco.');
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

  const previsualizar = botao('Pré-visualizar', gerarPrevia, { classe: 'botao--forte' });
  function alternar() {
    const formato = selFormato.value;
    const fatura = ehFatura(formato);
    const ofx = formato === 'ofx';
    const csv = formato.startsWith('csv');
    const destinos = ativas.filter(c => ofx || (c.tipo === 'cartao_credito') === fatura);
    const anterior = selConta.value;
    const escolha = destinos.some(c => String(c.conta_id) === anterior) ? anterior
      : destinos.length === 1 ? String(destinos[0].conta_id) : '';
    const tipoDestino = ofx ? 'conta ou cartão' : fatura ? 'cartão' : 'conta';

    rotuloDestino.textContent = ofx ? 'Conta ou cartão de destino' : fatura ? 'Cartão de destino' : 'Conta de destino';
    dicaDestino.textContent = ofx ? 'Use uma conta para extrato bancário ou um cartão para fatura OFX.' : '';
    dicaDestino.classList.toggle('oculto', !ofx);
    selConta.replaceChildren(
      el('option', { value: '', texto: `Selecione ${tipoDestino}`, disabled: true }),
      ...destinos.map(c => el('option', { value: c.conta_id, texto: `${c.nome} — ${rotuloTipoConta(c.tipo)}` })),
    );
    selConta.value = escolha;
    selConta.disabled = destinos.length === 0;
    semDestino.classList.toggle('oculto', destinos.length > 0);
    if (destinos.length === 0) {
      semDestino.replaceChildren(
        el('p', { class: 'campo__dica', texto: fatura
          ? 'Cadastre um cartão de crédito para importar esta fatura. O arquivo continuará em Arquivos enviados.'
          : 'Cadastre uma conta para importar este arquivo. Ele continuará em Arquivos enviados.' }),
        botao(fatura ? 'Cadastrar cartão' : 'Cadastrar conta',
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
        ? 'O app tenta deduzir o mês de cada PDF. Se faltar o mês de uma fatura, importe o arquivo sozinho e informe o mês.'
        : 'Deixe em branco para o app tentar deduzir o mês do PDF. Confira o resultado na prévia.'
      : varios
        ? 'O app usa as datas das compras e o fechamento do cartão. Para informar o mês de uma fatura com parcelas, importe o arquivo sozinho.'
        : 'Em branco, o app usa as datas das compras e o fechamento do cartão. Se houver compras já parceladas, informe o mês da fatura para associar as parcelas corretamente.';
  }

  selConta.addEventListener('change', () => { previsualizar.disabled = !selConta.value; });
  selFormato.addEventListener('change', alternar);
  alternar();

  modal(varios ? `Importar ${lista.length} arquivos` : `Importar ${primeiro.nome}`, corpo, {
    acoes: [botao('Cancelar', fecharModal, { classe: 'botao--fantasma' }), previsualizar],
    largura: '48rem',
  });
}

const SITUACAO_DA_PREVIA = { nova: 'nova', suspeita: 'suspeita', duplicada: 'já existe' };

const NATUREZA_DA_PREVIA = {
  compra: 'compra', parcela: 'parcela', estorno: 'estorno', pix_enviado: 'Pix enviado',
  pix_recebido: 'Pix recebido', transferencia: 'transferência', pagamento_fatura: 'pagamento de fatura',
  credito: 'entrada', debito: 'saída',
};

/** O que a importação fará com o vínculo do item, em uma frase. */
function textoDoVinculo(i) {
  const v = i.vinculo;
  if (!v) {
    if (i.natureza === 'pagamento_fatura' && i.situacao !== 'duplicada') {
      return 'fica fora de receitas e despesas; escolha o par para ligar à fatura';
    }
    return '';
  }
  if (v.tipo === 'pagamento_fatura') {
    return v.transacao_id
      ? `completa o pagamento já lançado em ${v.conta_nome} (fatura ${F.mesCurto(v.mes_referencia)})`
      : `paga a fatura ${F.mesCurto(v.mes_referencia)} com ${v.conta_nome}`;
  }
  if (v.tipo === 'transferencia') return `transferência com ${v.conta_nome} (${F.data(v.data)})`;
  if (v.tipo === 'estorno') return `estorna "${v.descricao}" de ${F.data(v.data)}`;
  return '';
}

function telaDePrevia(previa, parametros = null, escolhas = {}, aceitosAntes = null) {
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
      { rotulo: 'arquivo', estado: 'vencida' },
      { rotulo: 'mapear', estado: 'vencida' },
      { rotulo: 'conferir', estado: 'atual' },
      { rotulo: 'importar', estado: 'espera' },
    ], { aria: 'Etapas da importação' }),
  ]);
  const areaResumo = el('div', {});
  const areaMeses = el('div', { class: 'rolagem' });
  const areaTabela = el('div', { class: 'rolagem previa__lista' });
  const avisos = previa.meta.avisos ?? [];
  const avisosDaLeitura = varios && previa.formato.startsWith('pdf_') && avisos.length > 1
    ? [el('details', { class: 'aviso' }, [
      el('summary', { texto: `${avisos.length} avisos dos PDFs` }),
      el('ul', {}, avisos.map((texto) => el('li', { texto }))),
    ])]
    : avisos.map((texto) => el('div', { class: 'aviso', texto }));

  const localDaLinha = (r) => r.pagina ? `página ${r.pagina}, linha ${r.linha}` : `linha ${r.linha}`;
  const rotulosTotais = {
    entradas_centavos: 'Total de entradas', saidas_centavos: 'Total de saídas',
    fatura_centavos: 'Total da fatura', saldo_inicial_centavos: 'Saldo inicial', saldo_final_centavos: 'Saldo final',
  };
  const rotulosCampos = { data: 'data', descricao_original: 'descrição', valor_centavos: 'valor' };
  const editar = (linha, arquivoId) => {
    const referencia = linha.referencia;
    if (!parametros || !referencia) return null;
    const data = dataInput('data_revisada', linha.data);
    const descricao = texto('descricao_revisada', linha.descricao_original);
    const valor = numeroInput('valor_revisado', F.paraCampo(linha.valor_centavos));
    return el('details', {}, [
      el('summary', { texto: 'Editar ' + localDaLinha(referencia) }),
      el('div', { class: 'formulario' }, [
        campo('Data', data), campo('Descrição', descricao),
        campo('Valor com sinal', valor, { dica: 'Use sinal negativo para saída ou compra.' }),
        botao('Atualizar prévia', async () => {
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
        varios ? a.arquivo : null, d.tipo === 'fatura' ? 'Fatura' : 'Extrato', d.moeda,
        `${F.data(d.periodo.inicio)} a ${F.data(d.periodo.fim)}`,
      ].filter(Boolean).join(' · ') }),
      ...d.pendencias.map((mensagem) => el('div', { class: 'aviso aviso--erro', texto: mensagem })),
      linhas.length ? el('div', { class: 'rolagem' }, [tabela([
        { chave: 'rotulo', titulo: 'Total ou saldo' },
        { titulo: 'Declarado', num: true, render: (r) => F.brl(r.declarado_centavos) },
        { titulo: 'Calculado', num: true, render: (r) => F.brl(r.calculado_centavos) },
        { titulo: 'Diferença', num: true, render: (r) => F.brl(r.diferenca_centavos) },
      ], linhas)]) : null,
      ...d.ilegiveis.map((i) => el('div', {}, [
        el('p', { texto: [
          localDaLinha(i.referencia),
          i.descricao_original,
          'Campos ilegíveis: ' + i.campos.map((c) => rotulosCampos[c]).join(', '),
        ].filter(Boolean).join(' · ') }),
        editar(i, a.arquivo_id),
      ])),
    ].filter(Boolean));
  });
  const revisao = previa.requer_revisao
    ? caixa('revisado', false, 'Conferi os campos e os totais. Quero importar as linhas marcadas.')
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
    { titulo: previa.conta.tipo === 'cartao_credito' ? 'Fatura' : 'Mês', render: (m) => F.mesCurto(m.mes) },
    { chave: 'novas', titulo: 'Novas', num: true },
    { titulo: 'Já existem', num: true, render: (m) => String(m.duplicadas) },
    { chave: 'suspeitas', titulo: 'Suspeitas', num: true },
    { titulo: 'Entradas', num: true, render: (m) => F.brl(m.entradas_centavos) },
    { titulo: 'Saídas', num: true, render: (m) => F.brl(m.saidas_centavos) },
  ], previa.meses ?? [], { vazio: 'nenhum lançamento lido' }));

  function desenhar() {
    const soma = somaMarcada();
    const vinc = previa.resumo.vinculos ?? {};
    areaResumo.replaceChildren(...[
      el('div', { class: 'previa__resumo' }, [
        el('span', { class: 'previa__n previa__n--nova' }, [el('strong', { texto: String(previa.resumo.novas) }), ' novas']),
        el('span', { class: 'previa__n previa__n--dup' }, [el('strong', { texto: String(jaExistem) }), ` já ${jaExistem === 1 ? 'existe' : 'existem'} (ignoradas)`]),
        el('span', { class: 'previa__n previa__n--dup' }, [el('strong', { texto: String(repetidas) }), ` ${repetidas === 1 ? 'repetida' : 'repetidas'} no arquivo (ignoradas)`]),
        el('span', { class: 'previa__n previa__n--sus' }, [el('strong', { texto: String(previa.resumo.suspeitas) }), ' possíveis duplicatas (você decide)']),
        el('span', { class: 'previa__n' }, [el('strong', { texto: String(aceitos.size) }), ' marcadas para importar']),
      ]),
      el('div', { class: 'previa__resumo' }, [
        el('span', { class: 'previa__n' }, ['Período ', el('strong', { texto: `${F.data(previa.periodo.inicio)} a ${F.data(previa.periodo.fim)}` })]),
        el('span', { class: 'previa__n' }, ['Marcadas: entradas ', el('strong', { class: F.classeValor(soma.entradas), texto: F.brl(soma.entradas) })]),
        el('span', { class: 'previa__n' }, ['saídas ', el('strong', { class: F.classeValor(soma.saidas), texto: F.brl(soma.saidas) })]),
        el('span', { class: 'previa__n' }, ['líquido ', el('strong', { class: F.classeValor(soma.entradas + soma.saidas), texto: F.brl(soma.entradas + soma.saidas) })]),
      ]),
      (vinc.pagamentos_de_fatura || vinc.transferencias || vinc.estornos)
        ? el('div', { class: 'aviso aviso--ok' }, [
          el('strong', { texto: 'Vínculos encontrados: ' }),
          [
            vinc.pagamentos_de_fatura ? `${vinc.pagamentos_de_fatura} pagamento(s) de fatura ligado(s) ao cartão` : null,
            vinc.transferencias ? `${vinc.transferencias} transferência(s) entre contas suas` : null,
            vinc.estornos ? `${vinc.estornos} estorno(s) ligado(s) à compra` : null,
          ].filter(Boolean).join(' · '),
          '. Pagamento de fatura e transferência ficam fora de receitas e despesas: as compras do cartão já são a despesa.',
        ])
        : null,
      previa.lacunas?.length
        ? el('div', { class: 'aviso' }, [
          el('strong', { texto: 'Meses sem nenhum lançamento: ' }),
          previa.lacunas.map((m) => F.mesCurto(m)).join(', '),
          '. Se houve movimento nesses meses, falta um arquivo.',
        ])
        : null,
      ...(previa.arquivos ?? []).filter((a) => a.ja_importado?.length).map((a) => el('div', { class: 'aviso' }, [
        el('strong', { texto: `${varios ? a.arquivo : 'Este arquivo'} já foi importado antes. ` }),
        `Última vez em ${F.instante(a.ja_importado[0].importado_em)}, com ${a.ja_importado[0].qtd_novas} lançamento(s).`,
      ])),
      repetidas
        ? el('div', { class: 'aviso previa__repetidas' }, [
          el('strong', { texto: `${repetidas} ${repetidas === 1 ? 'linha aparece repetida' : 'linhas aparecem repetidas'} no lote. ` }),
          'Uma cópia repetida não é um lançamento que já existia: só a primeira entra. '
          + 'Extratos que se sobrepõem caem aqui. Se foram mesmo duas compras iguais, lance a outra à mão depois de importar.',
        ])
        : null,
    ].filter(Boolean));

    const nomeDoArquivo = new Map((previa.arquivos ?? []).map((a) => [a.arquivo_id, a.arquivo]));
    areaTabela.replaceChildren(el('table', { class: 'tabela' }, [
      el('thead', {}, [el('tr', {}, [
        el('th', {}, [(() => {
          const c = el('input', { type: 'checkbox', class: 'caixa', title: 'Marcar/desmarcar todas as importáveis' });
          c.checked = aceitos.size > 0;
          c.addEventListener('change', () => {
            aceitos.clear();
            if (c.checked) for (const i of previa.itens) if (podeMarcarImportacao(i)) aceitos.add(i.hash_dedupe);
            desenhar();
          });
          return c;
        })()]),
        el('th', { texto: 'Situação' }), el('th', { texto: 'Data' }), el('th', { texto: 'Descrição' }),
        el('th', { texto: 'Tipo' }),
        el('th', { class: 'num', texto: 'Valor' }), el('th', { texto: 'Vínculo e motivo' }),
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
              { valor: '', rotulo: '— sem vínculo —' },
              ...i.opcoes.map((o) => ({ valor: o.conta_id, rotulo: o.nome })),
            ], i.vinculo?.conta_id ?? '');
            sel.addEventListener('change', () => {
              const novas = { ...escolhas, [i.hash_dedupe]: { ...escolhas[i.hash_dedupe], ...(sel.value ? { conta_id: Number(sel.value), recusar: false } : { recusar: true }) } };
              refazer(novas);
            });
            controle = sel;
          } else if (i.vinculo) {
            controle = botao('Não ligar', () => refazer({ ...escolhas, [i.hash_dedupe]: { ...escolhas[i.hash_dedupe], recusar: true } }), { classe: 'botao--mini botao--fantasma' });
          } else if (escolhas[i.hash_dedupe]?.recusar) {
            controle = botao('Ligar de novo', () => {
              const novas = { ...escolhas };
              novas[i.hash_dedupe] = { ...novas[i.hash_dedupe] };
              delete novas[i.hash_dedupe].recusar;
              delete novas[i.hash_dedupe].conta_id;
              refazer(novas);
            }, { classe: 'botao--mini botao--fantasma' });
          }
        }

        const revisaoIgualdade = i.duplicidade && parametros ? selecao(`duplicidade_${i.indice}`, [
          { valor: '', rotulo: 'Conferir compra igual…' },
          { valor: 'distinta', rotulo: 'São compras diferentes: importar esta ocorrência' },
          { valor: 'repetida', rotulo: 'É a mesma compra: não importar esta ocorrência' },
        ], i.duplicidade.decisao ?? '') : null;
        revisaoIgualdade?.addEventListener('change', () => {
          const novas = { ...escolhas, [i.chave_revisao]: { ...escolhas[i.chave_revisao], duplicidade: revisaoIgualdade.value } };
          refazer(novas, parametros, { chave_revisao: i.chave_revisao }).catch((e) => aviso(e.message, 'erro'));
        });

        const descricao = [el('span', { texto: i.descricao_original })];
        if (i.duplicidade?.tipo === 'ocorrencia_no_arquivo') descricao.push(el('small', { class: 'previa__detalhe', texto: ` · ocorrência ${i.ocorrencia}` }));
        if (i.parcela_numero) descricao.push(el('small', { class: 'previa__detalhe', texto: ` parcela ${i.parcela_numero}/${i.parcela_total}${i.mes_fatura ? ` · fatura ${F.mesCurto(i.mes_fatura)}` : ''}` }));
        if (varios) descricao.push(el('small', { class: 'previa__detalhe', texto: ` · ${nomeDoArquivo.get(i.arquivo_id) ?? ''}` }));
        if (i.categoria_sugerida) descricao.push(el('small', { class: 'previa__detalhe', texto: ` · ${i.categoria_sugerida.nome}` }));
        if (i.situacao !== 'duplicada' && previa.requer_revisao && i.referencia) descricao.push(editar(i, i.arquivo_id));

        return el('tr', { class: `previa__linha previa__linha--${i.situacao}` }, [
          el('td', {}, [c]),
          el('td', {}, [marca(i.duplicidade?.pendente ? 'conferir igualdade' : i.repetidaNoArquivo ? 'repetida no lote' : (SITUACAO_DA_PREVIA[i.situacao] ?? i.situacao),
            i.situacao === 'nova' ? 'ok' : i.situacao === 'suspeita' ? 'atencao' : 'neutra')]),
          // A parcela k>1 é gravada no mês da fatura dela; a data da compra fica ao lado.
          el('td', {}, i.data_gravada && i.data_gravada !== i.data
            ? [F.data(i.data_gravada), el('small', { class: 'previa__detalhe', texto: ` compra em ${F.data(i.data)}` })]
            : [F.data(i.data)]),
          el('td', {}, descricao),
          el('td', {}, [marca(NATUREZA_DA_PREVIA[i.natureza] ?? i.natureza ?? '—', i.vinculo ? 'ok' : 'neutra')]),
          el('td', { class: `num ${F.classeValor(i.valor_centavos)}`, texto: F.brl(i.valor_centavos) }),
          el('td', { class: 'previa__motivo' }, [
            el('span', { texto: [textoDoVinculo(i), i.motivo].filter(Boolean).join(' · ') || '—' }),
            controle,
            revisaoIgualdade,
          ].filter(Boolean)),
        ]);
      })),
    ]));
  }

  desenhar();
  corpo.append(areaResumo, ...avisosDaLeitura,
    ...documentos, secao(previa.conta.tipo === 'cartao_credito' ? 'Por fatura' : 'Por mês', areaMeses), areaTabela,
    ...(revisao ? [revisao] : []));

  modal(`Pré-visualização · ${previa.arquivo} → ${previa.conta.nome}`, corpo, {
    largura: '72rem',
    acoes: [
      botao('Cancelar', fecharModal, { classe: 'botao--fantasma' }),
      botao('Importar marcadas', async () => {
        if (aceitos.size === 0) { aviso('Nada marcado para importar.', 'atencao'); return; }
        const revisado = q(corpo, 'revisado')?.checked ?? false;
        if (previa.requer_revisao && !revisado) { aviso('Confirme a revisão dos documentos antes de importar.', 'atencao'); return; }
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
        aviso(`${r.gravadas} lançamento(s) importado(s) em "${r.conta}"${lotes > 1 ? `, em ${lotes} lotes` : ''}.`);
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
  titulo: 'Ajustes',
  tecla: 'A',
  icone: 'ajustes',
  dica: 'Contas, assistente, backups e manutenção',
  async render() {
    const info = await api('/api/estado');
    const raiz = el('div', {});
    raiz.appendChild(cabecalhoDeTela('Ajustes', 'Contas, assistente, backups e manutenção',
      botao('Nova conta', () => formularioConta(null), { classe: 'botao--forte' })));

    // Contas vêm primeiro: é o único bloco desta tela que se mexe com alguma
    // frequência, e era uma aba inteira antes. O resto aqui é manutenção.
    const { no: noContas } = await comoVista(TELAS.contas, []);
    raiz.appendChild(noContas);

    raiz.appendChild(await secaoDoAssistente());

    raiz.appendChild(secao('Banco de dados', [
      pauta([
        linha('Versão do schema', `v${info.banco.versao_schema}`),
        linha('Tamanho', F.bytes(info.banco.bytes)),
        linha('Contas', String(info.banco.linhas.contas)),
        linha('Lançamentos', String(info.banco.linhas.transacoes)),
        linha('Categorias', String(info.banco.linhas.categorias)),
        // `null` = modo hospedado, onde o caminho do volume não é para o titular
        // ver (ADR-0049 §1). O rótulo continua, dizendo por quê — sumir com a
        // linha faria a tela parecer quebrada.
        linha('Arquivo', info.banco.caminho ?? 'no servidor', 'linha__valor--esq v-fraco'),
      ]),
      tabela([
        { chave: 'nome', titulo: 'Migration' },
        { titulo: 'Aplicada em', render: (m) => F.instante(m.aplicada_em) },
        { chave: 'duracao_ms', titulo: 'ms', num: true },
      ], info.banco.migracoes),
    ]));

    const areaIntegridade = el('div', {});
    const desenharIntegridade = (r) => {
      const ok = r.ok;
      areaIntegridade.replaceChildren(
        pauta([
          linha('integrity_check', r.banco?.ok ?? ok ? 'ok' : 'FALHOU', (r.banco?.ok ?? ok) ? 'v-pos' : 'v-neg'),
          linha('foreign_key_check', r.banco?.ok ?? ok ? 'ok' : 'FALHOU', (r.banco?.ok ?? ok) ? 'v-pos' : 'v-neg'),
          linha('Invariantes financeiras', r.invariantes ? (r.invariantes.ok ? 'ok' : `${r.invariantes.problemas.length} problema(s)`) : '—',
            r.invariantes?.ok === false ? 'v-neg' : 'v-pos'),
        ]),
        ...(r.invariantes?.problemas ?? []).map((p) => el('div', { class: 'aviso aviso--erro' }, [
          el('strong', { texto: `${p.regra}: ` }), p.detalhe,
        ])),
        ...(r.banco?.problemas ?? []).map((p) => el('div', { class: 'aviso aviso--erro', texto: `${p.tipo}: ${p.detalhe}` })),
      );
    };
    desenharIntegridade(info.integridade.ok ? { ok: true, banco: info.integridade } : { ok: false, banco: info.integridade });

    raiz.appendChild(secao('Integridade', [
      areaIntegridade,
      el('div', { class: 'acoes' }, [
        botao('Verificar tudo agora', async () => {
          const r = await api('/api/integridade');
          desenharIntegridade(r);
          aviso(r.ok ? 'Zero inconsistências.' : 'Foram encontradas inconsistências.', r.ok ? 'ok' : 'erro');
        }, { classe: 'botao--forte' }),
      ]),
    ], { nota: 'Roda PRAGMA integrity_check, foreign_key_check e todas as invariantes financeiras do app.' }));

    raiz.appendChild(info.backups.disponivel === false
      ? secao('Backups', el('p', { class: 'secao__nota', texto: 'As cópias de segurança são cuidadas pelo operador do serviço.' }))
      : secao('Backups', [
      pauta([
        linha('Nesta abertura', info.backups.ultimo_automatico ?? 'não foi preciso', info.backups.ultimo_automatico ? 'v-pos' : 'v-fraco'),
        linha('Backups de rotina', String(info.backups.total_rotina)),
        linha('Pré-migração', String(info.backups.pre_migracao.length)),
        linha('Pasta', info.backups.diretorio ?? 'no servidor', 'linha__valor--esq v-fraco'),
      ]),
      tabela([{ chave: 'nome', titulo: 'Arquivo' }, { titulo: 'Tamanho', num: true, render: (b) => F.bytes(b.bytes) }], info.backups.rotina),
      el('div', { class: 'acoes' }, [
        botao('Gerar backup', async () => {
          const r = await api('/api/backup', { metodo: 'POST' });
          aviso(`Backup ${r.criado} gerado.`);
          await atualizar();
        }, { classe: 'botao--forte' }),
        botao('Exportar JSON', async () => {
          const r = await api('/api/exportar', { metodo: 'POST' });
          aviso(`Exportação ${r.criado} gerada em dados/backups.`);
        }),
      ]),
    ], { nota: 'VACUUM INTO copia um snapshot consistente mesmo com o app aberto. Rotação: 30 recentes + 12 mensais, e nunca apaga o mais novo.' }));

    raiz.appendChild(secao('Preferências', pauta([
      el('div', { class: 'linha' }, [
        el('span', { class: 'linha__rotulo', texto: 'Regime padrão' }),
        el('span', { class: 'linha__valor' }, [seletorDeRegime()]),
      ]),
      ...Object.entries(info.configuracoes).filter(([k]) => !k.startsWith('categoria_')).map(([k, v]) => linha(k.replace(/_/g, ' '), v)),
    ])));

    const auditoria = await api('/api/auditoria', { query: { limite: 40 } });
    raiz.appendChild(secao('Auditoria', tabela([
      { titulo: 'Quando', render: (r) => F.instante(r.timestamp) },
      { chave: 'entidade', titulo: 'Entidade' },
      { chave: 'acao', titulo: 'Ação' },
      { chave: 'entidade_id', titulo: 'ID', num: true },
      { titulo: 'Detalhe', render: (r) => resumoAuditoria(r) },
    ], auditoria.registros, { vazio: 'Nenhuma alteração registrada ainda.' }), {
      nota: 'Append-only: o banco recusa UPDATE e DELETE nesta tabela. É o que responde "por que esse número mudou?".',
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
  if (!e) return secao('Assistente', el('p', { class: 'secao__nota', texto: 'Não foi possível ler o estado do assistente.' }));

  const ligar = async (chave, valor) => {
    await api(`/api/configuracoes/${chave}`, { metodo: 'PUT', corpo: { valor: valor ? '1' : '0' } });
    aviso(valor ? 'Ligado. Reinicie o app para o assistente subir.' : 'Desligado.', 'ok');
    await atualizar();
  };

  const estadoGeral = e.laco?.rodando ? 'ok' : e.ativo ? 'atencao' : 'neutra';

  return secao('Assistente do Telegram', [
    el('div', { class: 'detalhe__resumo' }, [
      el('span', {}, [
        marca(e.laco?.rodando ? 'no ar' : 'parado', estadoGeral), ' ',
        e.laco?.rodando ? 'Ligado e escutando o Telegram'
          : e.ativo ? `Ligado nas configurações, mas parado: ${e.laco?.motivo ?? 'motivo desconhecido'}`
            : 'Desligado — nada sai desta máquina',
      ]),
    ]),
    pauta([
      linha('Token do bot', e.temToken ? 'configurado' : 'ausente no .env', e.temToken ? 'v-pos' : 'v-aten'),
      linha('Chat autorizado', e.temChat ? 'configurado' : 'ausente no .env', e.temChat ? 'v-pos' : 'v-aten'),
      linha('Leitura de foto por IA', e.ia.pronta ? 'ligada' : e.ia.ligada ? 'ligada, sem chave' : 'desligada',
        e.ia.pronta ? 'v-pos' : e.ia.ligada ? 'v-aten' : 'v-fraco'),
      linha('Lançadas pelo assistente', String(e.lancadas ?? 0)),
    ]),
    el('div', { class: 'acoes' }, [
      botao(e.ativo ? 'Desligar assistente' : 'Ligar assistente',
        () => ligar('assistente_ativo', !e.ativo),
        { classe: e.ativo ? 'botao--perigo' : 'botao--forte' }),
      botao(e.ia.ligada ? 'Desligar leitura por IA' : 'Ligar leitura por IA',
        () => ligar('assistente_ia', !e.ia.ligada), { classe: 'botao--fantasma' }),
      botao('Como configurar', () => ajudaDoAssistente(e), { classe: 'botao--fantasma' }),
    ]),
  ], {
    nota: 'Vincule seu chat no Perfil. Envie texto ou comprovante e confira a prévia antes de confirmar.',
  });
}

function ajudaDoAssistente(estado) {
  modal('Ligar o assistente do Telegram', el('div', {}, [
    el('p', { class: 'secao__nota', texto: 'O vínculo é feito no Perfil e precisa estar disponível para sua conta.' }),
    el('div', { class: 'passos' }, [
      passo(false, 'Abra Perfil e Telegram',
        'Se a conexão estiver disponível, gere um link de vínculo para sua conta.'),
      passo(false, 'Abra o link no Telegram',
        'Toque em Iniciar antes de o convite expirar. Volte ao app para verificar o vínculo.'),
      passo(false, 'Envie e confira',
        'Envie um texto, uma foto ou um PDF suportado e confira a prévia antes de confirmar.'),
      passo(false, 'Revogue quando quiser',
        'Use Desvincular chat no Perfil para impedir novos envios por esse vínculo.'),
    ]),
    el('p', { class: 'aviso', texto: 'Mensagens e anexos passam pelo Telegram e pelo servidor do yFinnance. O OCR lê documentos no servidor, sem um modelo externo. IA externa permanece separada e depende de disponibilidade e autorização. Desvincular não apaga o histórico do Telegram.' }),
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

function resumoAuditoria(r) {
  if (r.acao === 'atualizar' && r.antes) {
    const campos = Object.keys(r.antes);
    return campos.length ? campos.slice(0, 4).join(', ') : '—';
  }
  if (r.depois?.descricao) return r.depois.descricao;
  if (r.depois?.nome) return r.depois.nome;
  if (r.antes?.descricao) return r.antes.descricao;
  if (r.antes?.nome) return r.antes.nome;
  return r.contexto || '—';
}

// ===========================================================================
// FATURAS DE CARTÃO  (regras 6.3, 6.4 e 6.5)
// ===========================================================================

/** Cartão selecionado na tela de faturas. Guardado entre navegações. */
let cartaoAtual = null;

function cartoes() {
  return estado.contas.filter((c) => c.tipo === 'cartao_credito' && !c.arquivada);
}

const ROTULO_STATUS = {
  aberta: 'aberta', fechada: 'fechada', paga: 'paga', futura_projetada: 'projeção',
};
const MARCA_STATUS = {
  aberta: 'atencao', fechada: '', paga: 'ok', futura_projetada: 'neutra',
};
const ROTULO_CONFIANCA = {
  realizado: 'realizado', alta: 'certeza alta', media: 'estimativa', vazio: 'sem lançamentos',
};
const MARCA_CONFIANCA = {
  realizado: 'ok', alta: '', media: 'atencao', vazio: 'neutra',
};

TELAS.faturas = {
  titulo: 'Faturas',
  tecla: 'F',
  dica: 'Faturas do cartão, parcelamentos e projeção de 12 meses',

  async render(args) {
    const lista = cartoes();
    const raiz = el('div', {});

    if (lista.length === 0) {
      raiz.appendChild(cabecalhoDeTela('Faturas', 'Cartão de crédito'));
      raiz.appendChild(secao('Nenhum cartão', vazio(
        'Você ainda não cadastrou um cartão de crédito',
        'A fatura precisa do dia de fechamento e do dia de vencimento para saber em qual mês cada compra cai.',
        botao('Cadastrar cartão', () => formularioConta(null, 'cartao_credito'), { classe: 'botao--forte' }),
      )));
      return raiz;
    }

    // `#/faturas/<id>` fixa o cartão; senão, o último usado, senão o primeiro.
    const pedido = Number(args[0]);
    if (Number.isInteger(pedido) && lista.some((c) => c.conta_id === pedido)) cartaoAtual = pedido;
    if (!lista.some((c) => c.conta_id === cartaoAtual)) cartaoAtual = lista[0].conta_id;
    const conta = contaPorId(cartaoAtual);

    const seletor = selecao('cartao', lista.map((c) => ({ valor: c.conta_id, rotulo: c.nome })), cartaoAtual);
    seletor.addEventListener('change', () => irPara(`faturas/${seletor.value}`));

    raiz.appendChild(cabecalhoDeTela(
      'Faturas',
      `${conta.nome} · fecha dia ${conta.dia_fechamento}, vence dia ${conta.dia_vencimento} · ${rotuloRegime()}`,
      el('div', { class: 'cab__acoes' }, [
        lista.length > 1 ? seletor : null,
        botao('Vincular compras', async () => {
          const r = await api('/api/faturas/vincular', { metodo: 'POST', corpo: { conta_id: cartaoAtual } });
          aviso(r.vinculadas === 0 ? 'Tudo já estava vinculado.' : `${r.vinculadas} lançamento(s) vinculados à fatura certa.`);
          await atualizar();
        }, { classe: 'botao--fantasma', titulo: 'Recalcula em qual fatura cai cada compra deste cartão' }),
        botao('Novo parcelamento', () => formularioParcelamento(null, cartaoAtual), { classe: 'botao--forte' }),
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
        rotulo: 'Fatura aberta', centavos: Math.abs(aberta?.total_centavos ?? 0), formatar: (v) => F.brl(v),
        icone: 'faturas', tom: 'marca',
        nota: aberta ? `fecha em ${F.data(aberta.data_fechamento)}` : 'nenhuma fatura aberta',
      }),
      kpi({
        rotulo: 'Vencido em aberto', centavos: atrasado, formatar: (v) => F.brl(v),
        icone: 'sino', tom: atrasado > 0 ? 'neg' : 'info',
        nota: `${vencidas.length} fatura(s) vencida(s)`,
      }),
      kpi({
        rotulo: 'Limite usado', centavos: usado, formatar: (v) => F.brl(v),
        icone: 'cartao', tom: limite > 0 && usado / limite > 0.8 ? 'aten' : 'info',
        delta: limite > 0 ? { texto: F.percentual(usado, limite), tom: usado / limite > 0.8 ? 'neg' : '' } : null,
        nota: limite > 0 ? `de ${F.brl(limite)}` : 'limite não cadastrado',
      }),
      kpi({
        rotulo: 'Parcelamentos ativos', texto: String(parcelamentos.filter((p) => p.parcelas_futuras > 0).length),
        icone: 'transacoes', tom: 'info',
        nota: `${F.brl(parcelamentos.reduce((s, p) => s + Math.abs(p.restante_centavos ?? 0), 0))} a pagar`,
      }),
    ]));

    raiz.appendChild(secao('Linha do tempo', linhaDoTempo(faturas, projecao), {
      nota: 'A compra entra na fatura do mês em que ela fecha. Depois do dia do fechamento, cai na seguinte '
        + '(regra 6.4). Pagar a fatura NÃO é despesa: a despesa foi a compra (regra 6.3).',
    }));

    raiz.appendChild(secao('Próximos 12 meses', tabelaDeProjecao(projecao), {
      nota: 'Realizado é o que já aconteceu. Agendado são parcelas já cadastradas — certeza alta. '
        + 'Estimado vem de assinaturas e é projeção. As três colunas são disjuntas: nada entra duas vezes.',
    }));

    raiz.appendChild(secao('Parcelamentos', parcelamentos.length === 0
      ? vazio('Nenhum parcelamento neste cartão',
        'Cadastre uma compra parcelada e o app distribui as parcelas mês a mês, cada uma na sua fatura.',
        botao('Novo parcelamento', () => formularioParcelamento(null, cartaoAtual), { classe: 'botao--forte' }))
      : tabela([
        { chave: 'descricao', titulo: 'Compra' },
        { titulo: 'Total', num: true, render: (p) => el('span', { class: F.classeValor(p.valor_total_centavos), texto: F.brl(p.valor_total_centavos) }) },
        { titulo: 'Parcelas', num: true, render: (p) => `${p.numero_parcelas}×` },
        { titulo: 'Primeira', render: (p) => F.data(p.data_primeira_parcela) },
        { titulo: 'A vencer', num: true, render: (p) => `${p.parcelas_futuras}` },
        { titulo: 'Falta pagar', num: true, render: (p) => el('span', { class: F.classeValor(p.restante_centavos), texto: F.brl(p.restante_centavos) }) },
        { chave: 'categoria_nome', titulo: 'Categoria' },
        {
          titulo: '',
          render: (p) => el('div', { class: 'acoes-linha' }, [
            botao('Ver', () => detalheDoParcelamento(p.parcelamento_id), { classe: 'botao--fantasma botao--mini' }),
            botao('Editar', () => formularioParcelamento(p, cartaoAtual), { classe: 'botao--fantasma botao--mini' }),
          ]),
        },
      ], parcelamentos), {
      nota: 'Editar um parcelamento propaga somente para as parcelas futuras e ainda não conciliadas. '
        + 'O passado nunca é reescrito.',
    }));

    const naoAgrupados = await api('/api/parcelamentos/nao-agrupados', { query: { conta_id: cartaoAtual } });
    if (naoAgrupados.grupos.length) {
      raiz.appendChild(secao('Parcelas importadas ainda sem agrupamento', tabela([
        { chave: 'descricao_original', titulo: 'Descrição no extrato' },
        { titulo: 'Encontradas', num: true, render: (g) => `${g.encontradas} de ${g.parcela_total}` },
        { titulo: 'Período', render: (g) => `${F.data(g.primeira)} – ${F.data(g.ultima)}` },
        { titulo: 'Soma', num: true, render: (g) => el('span', { class: F.classeValor(g.soma), texto: F.brl(g.soma) }) },
      ], naoAgrupados.grupos), {
        nota: 'Estes lançamentos foram importados com "n/N" na descrição mas não pertencem a um parcelamento '
          + 'cadastrado. Cadastrar o parcelamento faz a projeção enxergar as parcelas que ainda não vieram.',
      }));
    }

    return raiz;
  },
};

/**
 * A linha do tempo é a tela principal do cartão: passadas, a atual e as
 * projetadas, na mesma régua, com o total de cada uma.
 */
function linhaDoTempo(faturas, projecao) {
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
    return vazio('Nenhuma fatura ainda',
      'Importe o extrato do cartão ou lance uma compra, e a fatura do mês aparece aqui.',
      botao('Importar', () => irPara('importar'), { classe: 'botao--forte' }));
  }

  const limite = projecao.conta.limite_total_centavos;
  const maior = Math.max(1, ...linhas.map((f) => Math.abs(f.total_centavos)));

  return tabela([
    { titulo: 'Mês', render: (f) => F.mesExtenso(f.mes_referencia) },
    { titulo: 'Fecha', render: (f) => F.data(f.data_fechamento) },
    { titulo: 'Vence', render: (f) => F.data(f.data_vencimento) },
    {
      titulo: 'Situação',
      render: (f) => el('span', { class: 'acoes-linha' }, [
        marca(ROTULO_STATUS[f.status] ?? f.status, MARCA_STATUS[f.status] ?? ''),
        f.__projetada ? marca('sem lançamentos', 'neutra') : null,
      ].filter(Boolean)),
    },
    {
      titulo: 'Total',
      num: true,
      render: (f) => el('span', {
        class: `destaque ${F.classeValor(f.total_centavos)}`,
        texto: F.brl(f.total_centavos),
      }),
    },
    { titulo: 'Lanç.', num: true, render: (f) => (f.__projetada ? '—' : String(f.qtd_lancamentos)) },
    {
      titulo: limite ? 'Do limite' : 'Proporção',
      render: (f) => barra(Math.abs(f.total_centavos) / (limite || maior), {
        rotulo: limite ? F.percentual(Math.abs(f.total_centavos), limite) : F.brl(f.total_centavos),
        classe: limite && Math.abs(f.total_centavos) > limite * 0.9 ? 'barra--erro' : '',
      }),
    },
    {
      titulo: 'Pago',
      num: true,
      render: (f) => (f.pagamento_transacao_id
        ? el('span', { class: 'v-pos', texto: F.brl(f.total_pago_centavos) })
        : el('span', { class: 'v-fraco', texto: '—' })),
    },
    {
      titulo: '',
      render: (f) => (f.__projetada ? null : el('div', { class: 'acoes-linha' }, [
        botao('Abrir', () => detalheDaFatura(f.fatura_id), { classe: 'botao--fantasma botao--mini' }),
        f.pagamento_transacao_id
          ? botao('Desfazer pagto.', async () => {
            const ok = await confirmar('Desfazer pagamento',
              `As duas pernas do pagamento da fatura ${F.mesExtenso(f.mes_referencia)} serão removidas. `
              + 'A dívida do cartão volta a aparecer.', { rotuloConfirmar: 'Desfazer', perigo: true });
            if (!ok) return;
            await api(`/api/faturas/${f.fatura_id}/pagamento`, { metodo: 'DELETE' });
            aviso('Pagamento desfeito.');
            await atualizar();
          }, { classe: 'botao--fantasma botao--mini' })
          // Fatura que ainda não fechou não se paga: o valor ainda vai mudar.
          // "aberta" continua pagável — pagar adiantado é comum.
          : f.status === 'futura_projetada'
            ? null
            : botao('Pagar', () => formularioPagamento(f), { classe: 'botao--forte botao--mini' }),
      ].filter(Boolean))),
    },
  ], linhas);
}

function tabelaDeProjecao(projecao) {
  return tabela([
    { titulo: 'Mês', render: (p) => F.mesCurto(p.mes_referencia) },
    { titulo: 'Vence', render: (p) => F.data(p.data_vencimento) },
    { titulo: 'Realizado', num: true, render: (p) => el('span', { class: F.classeValor(p.realizado_centavos), texto: F.brl(p.realizado_centavos) }) },
    { titulo: 'Agendado', num: true, render: (p) => el('span', { class: F.classeValor(p.agendado_centavos), texto: F.brl(p.agendado_centavos) }) },
    { titulo: 'Estimado', num: true, render: (p) => el('span', { class: `v-fraco ${F.classeValor(p.estimado_centavos)}`, texto: F.brl(p.estimado_centavos) }) },
    {
      titulo: 'Previsto',
      num: true,
      render: (p) => el('span', { class: `destaque ${F.classeValor(p.total_previsto_centavos)}`, texto: F.brl(p.total_previsto_centavos) }),
    },
    {
      titulo: 'Confiança',
      render: (p) => marca(ROTULO_CONFIANCA[p.confianca] ?? p.confianca, MARCA_CONFIANCA[p.confianca] ?? ''),
    },
    {
      titulo: 'Composição',
      render: (p) => {
        const n = p.componentes.parcelas.length;
        const a = p.componentes.assinaturas.length;
        if (n === 0 && a === 0) return '—';
        const partes = [];
        if (n) partes.push(`${n} parcela(s)`);
        if (a) partes.push(`${a} assinatura(s)`);
        return el('span', {
          title: p.componentes.parcelas.map((x) => `${x.descricao} ${x.parcela} — ${F.brl(x.valor_centavos)}`).join('\n'),
          texto: partes.join(' · '),
        });
      },
    },
  ], projecao.projecoes);
}

async function detalheDaFatura(faturaId) {
  const f = await api(`/api/faturas/${faturaId}`);
  const corpo = el('div', {});

  corpo.appendChild(pauta([
    linha('Fechamento', F.data(f.data_fechamento)),
    linha('Vencimento', F.data(f.data_vencimento)),
    linha('Situação', ROTULO_STATUS[f.status] ?? f.status),
    linha('Lançamentos', String(f.qtd_lancamentos)),
    linha('Total', F.brl(f.total_centavos), `destaque ${F.classeValor(f.total_centavos)}`),
    linha('Sendo em parcelas', F.brl(f.total_parcelas_centavos)),
    f.pagamento_transacao_id ? linha('Pago em', F.data(f.pagamento?.data)) : null,
    f.pagamento_transacao_id ? linha('Valor pago', F.brl(f.total_pago_centavos), 'v-pos') : null,
  ].filter(Boolean)));

  if (f.parcelas.length) {
    corpo.appendChild(el('h4', { class: 'secao__titulo', texto: 'Parcelas que compõem esta fatura' }));
    corpo.appendChild(tabela([
      { chave: 'compra', titulo: 'Compra' },
      { titulo: 'Parcela', render: (p) => `${p.parcela_numero}/${p.parcela_total}` },
      { titulo: 'Total da compra', num: true, render: (p) => F.brl(p.valor_total_centavos) },
      { titulo: 'Nesta fatura', num: true, render: (p) => el('span', { class: F.classeValor(p.valor_centavos), texto: F.brl(p.valor_centavos) }) },
    ], f.parcelas));
  }

  corpo.appendChild(el('h4', { class: 'secao__titulo', texto: 'Todos os lançamentos' }));
  corpo.appendChild(tabela([
    { titulo: 'Data', render: (t) => F.data(t.data) },
    { chave: 'descricao', titulo: 'Descrição' },
    { chave: 'categoria_nome', titulo: 'Categoria' },
    { titulo: 'Valor', num: true, render: (t) => el('span', { class: F.classeValor(t.valor_centavos), texto: F.brl(t.valor_centavos) }) },
  ], f.lancamentos, { vazio: 'Nenhum lançamento nesta fatura ainda.' }));

  modal(`Fatura de ${F.mesExtenso(f.mes_referencia)} — ${f.conta_nome}`, corpo, {
    largura: '54rem',
    acoes: [
      botao('Ver na lista de lançamentos', () => {
        fecharModal();
        irPara(`transacoes/conta/${f.conta_id}`);
      }, { classe: 'botao--fantasma' }),
      f.pagamento_transacao_id ? null : botao('Registrar pagamento', () => formularioPagamento(f), { classe: 'botao--forte' }),
    ].filter(Boolean),
  });
}

/**
 * Registro do pagamento. O texto do formulário diz, na tela, por que o total
 * de despesas não vai mudar — é a regra que mais confunde em app financeiro.
 */
function formularioPagamento(f) {
  const origens = opcoesConta({ incluirVazio: false }).filter((o) => {
    const c = contaPorId(o.valor);
    return c && c.tipo !== 'cartao_credito';
  });

  if (origens.length === 0) {
    aviso('Cadastre uma conta corrente para registrar o pagamento da fatura.', 'erro');
    return;
  }

  const corpo = el('div', { class: 'formulario' });
  corpo.append(
    campo('Conta de origem', selecao('conta_origem_id', origens, origens[0].valor), {
      dica: 'De onde o dinheiro saiu para pagar a fatura.',
    }),
    campo('Data do pagamento', dataInput('data', f.data_vencimento)),
    campo('Valor pago', numeroInput('valor_centavos', F.paraCampo(Math.abs(f.total_centavos))), {
      dica: 'Por padrão, o total da fatura. Mude se você pagou parcial ou com juros.',
    }),
    campo('Forma', selecao('metodo', [
      { valor: 'boleto', rotulo: 'Boleto' },
      { valor: 'pix', rotulo: 'Pix' },
      { valor: 'debito', rotulo: 'Débito automático' },
      { valor: 'ted', rotulo: 'TED' },
    ], 'boleto')),
    el('p', { class: 'secao__nota', texto:
      'Isto NÃO é uma despesa. O pagamento é uma transferência da conta de origem para o cartão — a despesa '
      + 'foi cada compra, no mês em que ela aconteceu. O total de despesas do mês não vai mudar (regra 6.3).' }),
  );

  modal(`Pagar a fatura de ${F.mesExtenso(f.mes_referencia)}`, corpo, {
    acoes: [
      botao('Cancelar', fecharModal, { classe: 'botao--fantasma' }),
      botao('Registrar pagamento', async () => {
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
          ? 'Pagamento registrado. A fatura está quitada.'
          : `Pagamento registrado. Diferença de ${F.brl(r.diferenca_centavos)} em relação ao total.`,
        r.diferenca_centavos === 0 ? 'ok' : 'atencao');
        await atualizar();
      }, { classe: 'botao--forte' }),
    ],
  });
}

export async function detalheDoParcelamento(id, visivel = () => true) {
  const p = await api(`/api/parcelamentos/${id}`);
  if (!visivel()) return;
  const corpo = el('div', {});

  corpo.appendChild(pauta([
    linha('Total da compra', F.brl(p.valor_total_centavos), `destaque ${F.classeValor(p.valor_total_centavos)}`),
    linha('Parcelas', `${p.numero_parcelas}×`),
    linha('Soma das parcelas', F.brl(p.soma_parcelas),
      p.soma_parcelas === p.valor_total_centavos ? 'v-pos' : 'v-neg'),
    linha('Primeira', F.data(p.data_primeira_parcela)),
  ]));

  if (p.soma_parcelas !== p.valor_total_centavos) {
    corpo.appendChild(el('div', { class: 'aviso aviso--erro' }, [
      el('strong', { texto: 'A soma das parcelas não fecha com o total. ' }),
      'Isto é um defeito, não um arredondamento. Rode "Verificar integridade" em Ajustes.',
    ]));
  }

  corpo.appendChild(tabela([
    { titulo: '#', render: (x) => `${x.parcela_numero}/${x.parcela_total}` },
    { titulo: 'Competência', render: (x) => F.data(x.data) },
    { titulo: 'Fatura', render: (x) => (x.fatura_mes ? F.mesCurto(x.fatura_mes) : '—') },
    { titulo: 'Caixa', render: (x) => F.data(x.data_caixa) },
    { titulo: 'Valor', num: true, render: (x) => el('span', { class: F.classeValor(x.valor_centavos), texto: F.brl(x.valor_centavos) }) },
    { titulo: 'Conferida', render: (x) => (x.conciliado ? marca('sim', 'ok') : marca('não', 'neutra')) },
  ], p.parcelas));

  modal(p.descricao, corpo, {
    largura: '48rem',
    acoes: [botao('Fechar', fecharModal, { classe: 'botao--fantasma' })],
  });
}

function formularioParcelamento(p, contaId) {
  const edicao = !!p;
  const enviar = edicao ? null : criarEnvioIdempotente(api, '/api/parcelamentos');
  const corpo = el('div', { class: 'formulario' });

  if (edicao) {
    corpo.append(
      campo('Descrição', texto('descricao', p.descricao)),
      campo('Categoria', selecao('categoria_id', opcoesCategoria(), p.categoria_id ?? '')),
      campo('Observação', texto('observacao', p.observacao ?? '')),
      el('p', { class: 'secao__nota', texto:
        'Valor, número de parcelas e data não são editáveis: mudá-los reescreveria o passado. '
        + 'A edição propaga apenas para as parcelas futuras e ainda não conciliadas (regra 6.5).' }),
    );
  } else {
    corpo.append(
      campo('Descrição', texto('descricao', '', { placeholder: 'Notebook' })),
      campo('Conta', selecao('conta_id', opcoesConta({ incluirVazio: false }), contaId)),
      campo('Valor total da compra', numeroInput('valor_total_centavos', '', { placeholder: '3.000,00' }), {
        dica: 'O valor cheio. O app divide em parcelas e garante que a soma feche exata.',
      }),
      campo('Número de parcelas', texto('numero_parcelas', '', { inputmode: 'numeric', placeholder: '10' })),
      campo('Data da primeira parcela', dataInput('data_primeira_parcela', F.hojeISO())),
      campo('Categoria', selecao('categoria_id', opcoesCategoria(), '')),
      campo('Observação', texto('observacao', '')),
      el('p', { class: 'secao__nota', texto:
        'O total NÃO entra como despesa do mês da compra. Cada parcela é despesa do seu próprio mês, '
        + 'e num cartão cada uma cai na fatura correspondente (regra 6.5).' }),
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
      aviso(`Atualizado. ${r.propagadas} parcela(s) futuras alteradas, ${r.preservadas} preservadas.`);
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
      aviso('Parcelamento criado, com uma parcela por mês.');
    }
    await atualizar();
  };

  modal(edicao ? 'Editar parcelamento' : 'Novo parcelamento', corpo, {
    acoes: [
      edicao ? botao('Excluir', async () => {
        const ok = await confirmar('Excluir parcelamento',
          `As ${p.numero_parcelas} parcelas de "${p.descricao}" serão removidas. `
          + 'Parcelas já conferidas com o extrato impedem a exclusão.',
          { rotuloConfirmar: 'Excluir tudo', perigo: true });
        if (!ok) return;
        await api(`/api/parcelamentos/${p.parcelamento_id}`, { metodo: 'DELETE' });
        fecharModal();
        aviso('Parcelamento excluído.');
        await atualizar();
      }, { classe: 'botao--perigo' }) : null,
      botao('Cancelar', fecharModal, { classe: 'botao--fantasma' }),
      botao('Salvar', salvar, { classe: 'botao--forte' }),
    ].filter(Boolean),
  });
}

// ===========================================================================
// RELATÓRIOS  (secao 8)
// ===========================================================================

const RELATORIOS_UI = [
  { nome: 'por_categoria', titulo: 'Gasto por categoria', dica: 'Para onde o dinheiro foi, com as subcategorias somando no pai' },
  { nome: 'receita_para_categoria', titulo: 'Da receita para o gasto', dica: 'Quanto entrou, quanto saiu e a taxa de poupança' },
  { nome: 'serie_temporal', titulo: 'Evolução no tempo', dica: 'Entradas, saídas e média móvel' },
  { nome: 'essencial_discricionario', titulo: 'Essencial vs. discricionário', dica: 'Quanto do gasto é indispensável' },
  { nome: 'comparativo', titulo: 'Comparativo com o período anterior', dica: 'O que subiu, o que caiu, o que é novo' },
  { nome: 'contrapartes', titulo: 'Maiores contrapartes', dica: 'Onde você mais gasta' },
  { nome: 'dia_da_semana', titulo: 'Por dia da semana', dica: 'A semana começa no domingo' },
  // A oitava é a projeção, que vinha de uma aba própria (`TELAS.fluxo`).
  { nome: 'fluxo', titulo: 'Projeção de caixa (12 meses)', dica: 'Quanto vou ter na conta nos próximos meses' },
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
  titulo: 'Relatórios',
  tecla: 'E',
  dica: 'As sete análises, todas respeitando o regime ativo',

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
      raiz.appendChild(cabecalhoDeTela('Relatórios', subtitulo, acoes));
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
    const raiz = el('div', {});

    raiz.appendChild(cabecalhoDeTela('Relatórios',
      `${escolhido.titulo} · ${F.data(de)} a ${F.data(ate)} · ${rotuloRegime()}`,
      seletorDeRegime()));

    // --- filtro -------------------------------------------------------------
    const formulario = el('div', { class: 'filtro' });
    const selRelatorio = seletorDeRelatorio(contexto);
    selRelatorio.className = 'entrada';

    formulario.append(
      campo('Relatório', selRelatorio),
      campo('De', dataInput('de', de)),
      campo('Até', dataInput('ate', ate)),
      campo('Conta', selecao('conta_id', opcoesConta({ incluirVazio: true }), filtroRelatorio.conta_id)),
    );

    const atalhos = el('div', { class: 'filtro__acoes' }, [
      botao('Mês atual', () => aplicarPeriodo(`${mes}-01`, ultimoDiaDoMesTela(mes)), { classe: 'botao--fantasma botao--mini' }),
      botao('Mês anterior', () => {
        const m = F.somarMesesNoMes(mes, -1);
        aplicarPeriodo(`${m}-01`, ultimoDiaDoMesTela(m));
      }, { classe: 'botao--fantasma botao--mini' }),
      botao('Ano', () => aplicarPeriodo(`${mes.slice(0, 4)}-01-01`, `${mes.slice(0, 4)}-12-31`), { classe: 'botao--fantasma botao--mini' }),
      botao('12 meses', () => aplicarPeriodo(`${F.somarMesesNoMes(mes, -11)}-01`, ultimoDiaDoMesTela(mes)), { classe: 'botao--fantasma botao--mini' }),
      botao('Aplicar', () => {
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

    raiz.appendChild(secao('Recorte', [formulario, atalhos], { nota: escolhido.dica }));

    // --- resultado ----------------------------------------------------------
    const dados = await api(`/api/relatorios/${filtroRelatorio.relatorio}`, {
      query: {
        de,
        ate,
        regime: estado.regime,
        conta_id: filtroRelatorio.conta_id || undefined,
      },
    });

    raiz.appendChild(desenharRelatorio(dados, escolhido));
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
  const acoes = botao('Exportar CSV', () => {
    baixarCsv(`${dados.relatorio}-${dados.periodo.inicio}-a-${dados.periodo.fim}.csv`, colunas, linhas);
    aviso(`${linhas.length} linha(s) exportadas.`);
  }, { classe: 'botao--fantasma', desabilitado: linhas.length === 0 });

  return secao(titulo, conteudo, {
    acoes,
    nota: `Regime de ${dados.regime === 'caixa' ? 'caixa' : 'competência'} · `
      + `${F.data(dados.periodo.inicio)} a ${F.data(dados.periodo.fim)}. `
      + 'Transferências entre contas e pagamentos de fatura ficam fora (regras 6.2 e 6.3).',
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
    default: return vazio('Relatório desconhecido', d.relatorio);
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
  const planas = [];
  for (const i of d.itens) {
    planas.push({ ...i, nivel: 0 });
    for (const f of i.filhas) planas.push({ ...f, nivel: 1, participacao: d.total_gasto_centavos > 0 ? f.gasto_centavos / d.total_gasto_centavos : 0 });
  }

  const conteudo = d.itens.length === 0
    ? vazio('Nenhum gasto no período', 'Ajuste o recorte acima ou importe seus lançamentos.')
    : [
      pauta([linha('Total gasto', F.brl(-d.total_gasto_centavos), 'destaque v-neg')]),
      tabela([
        {
          titulo: 'Categoria',
          render: (i) => (i.nivel === 1
            ? el('span', { class: 'cat-filha' }, [el('span', { class: 'v-fraco', texto: '↳ ' }), i.categoria])
            : el('strong', { texto: i.categoria })),
        },
        { titulo: 'Total', num: true, render: (i) => el('span', { class: 'v-neg', texto: F.brl(-i.gasto_centavos) }) },
        { titulo: 'Lanç.', num: true, render: (i) => String(i.quantidade) },
        {
          titulo: 'Média',
          num: true,
          render: (i) => F.brl(-Math.round(i.gasto_centavos / Math.max(1, i.quantidade))),
        },
        {
          titulo: 'Participação',
          render: (i) => barra(i.participacao, { rotulo: F.percentual(i.gasto_centavos, d.total_gasto_centavos, 1) }),
        },
        { titulo: '', render: (i) => (i.nivel === 0 && i.essencial ? marca('essencial', 'ok') : '') },
      ], planas, {
        previa: async (i) => previaDeContrapartes(await gastosDaCategoria(d, i), { titulo: i.categoria }),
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
    { titulo: 'Categoria', valor: (i) => (i.nivel === 1 ? `  ${i.categoria}` : i.categoria) },
    { titulo: 'Gasto', valor: (i) => csvValor(i.gasto_centavos) },
    { titulo: 'Lançamentos', valor: (i) => i.quantidade },
    { titulo: 'Participação', valor: (i) => (i.participacao * 100).toFixed(1).replace('.', ',') },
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
  const conteudo = [
    pauta([
      linha('Entrou', F.brl(d.total_receita_centavos), 'destaque v-pos'),
      linha('Saiu', F.brl(-d.total_gasto_centavos), 'destaque v-neg'),
      linha('Sobrou', F.brl(d.nao_gasto_centavos), `destaque ${F.classeValor(d.nao_gasto_centavos)}`),
      linha('Taxa de poupança', d.taxa_de_poupanca === null ? '—' : F.percentual(d.taxa_de_poupanca, 1, 1),
        d.taxa_de_poupanca > 0 ? 'v-pos' : 'v-neg'),
    ]),
    el('p', { class: 'secao__nota', texto: d.observacao }),
    el('h4', { class: 'secao__titulo', texto: 'De onde veio' }),
    tabela([
      { chave: 'categoria', titulo: 'Origem' },
      { titulo: 'Total', num: true, render: (r) => el('span', { class: 'v-pos', texto: F.brl(r.total_centavos) }) },
      { titulo: 'Lanç.', num: true, render: (r) => String(r.quantidade) },
      { titulo: 'Do total', render: (r) => barra(r.total_centavos / (d.total_receita_centavos || 1), { rotulo: F.percentual(r.total_centavos, d.total_receita_centavos) }) },
    ], d.receitas, {
      vazio: 'Nenhuma entrada no período.',
      previa: async (r) => previaDeContrapartes(await entradasOuSaidas(d, r, 'entrada'), { titulo: `${r.categoria} — quem pagou`, positivo: true }),
      detalhe: async (r) => detalheDeLancamentos(await entradasOuSaidas(d, r, 'entrada'), {
        esperadoCentavos: r.total_centavos, esperadoQuantidade: r.quantidade,
      }),
    }),
    el('h4', { class: 'secao__titulo', texto: 'Para onde foi' }),
    tabela([
      { chave: 'categoria', titulo: 'Destino' },
      { titulo: 'Total', num: true, render: (g) => el('span', { class: 'v-neg', texto: F.brl(-g.total_centavos) }) },
      { titulo: 'Lanç.', num: true, render: (g) => String(g.quantidade) },
      {
        titulo: 'Da receita',
        render: (g) => (g.fracao_da_receita === null ? '—'
          : barra(g.fracao_da_receita, { rotulo: F.percentual(g.total_centavos, d.total_receita_centavos, 1) })),
      },
    ], d.gastos, {
      vazio: 'Nenhuma saída no período.',
      previa: async (g) => previaDeContrapartes(await entradasOuSaidas(d, g, 'saida'), { titulo: `${g.categoria} — quem recebeu` }),
      detalhe: async (g) => detalheDeLancamentos(await entradasOuSaidas(d, g, 'saida'), {
        // Aqui as DUAS conferências valem: neste relatório o `count(*)` já
        // vem filtrado pelo sinal, ao contrário do `por_categoria`.
        esperadoCentavos: g.total_centavos, esperadoQuantidade: g.quantidade,
      }),
    }),
  ];

  return comExportacao(d, meta.titulo, [
    { titulo: 'Tipo', valor: (l) => l.tipo },
    { titulo: 'Categoria', valor: (l) => l.categoria },
    { titulo: 'Total', valor: (l) => csvValor(l.total_centavos) },
    { titulo: 'Lançamentos', valor: (l) => l.quantidade },
  ], [
    ...d.receitas.map((r) => ({ ...r, tipo: 'entrada' })),
    ...d.gastos.map((g) => ({ ...g, tipo: 'saída', total_centavos: -g.total_centavos })),
  ], conteudo);
}

function relatorioSerie(d, meta) {
  const conteudo = d.pontos.length === 0
    ? vazio('Nada no período', 'Ajuste o recorte acima.')
    : [
      graficoDeBarras(d.pontos.map((p) => ({
        rotulo: p.periodo.length === 7 ? F.mesCurto(p.periodo) : F.dataCurta(p.periodo),
        titulo: p.periodo.length === 7 ? F.mesExtenso(p.periodo) : F.data(p.periodo),
        acima: p.entradas,
        abaixo: p.saidas,
        dica: [
          { rotulo: 'Entradas', valor: F.brl(p.entradas), classe: 'v-pos' },
          { rotulo: 'Saídas', valor: F.brl(p.saidas), classe: 'v-neg' },
          { rotulo: 'Resultado', valor: F.brl(p.resultado), classe: F.classeValor(p.resultado) },
          { rotulo: 'Média móvel', valor: F.brl(p.media_movel_saidas) },
          { rotulo: 'Lançamentos', valor: String(p.quantidade) },
        ],
      })), { aria: 'Entradas e saídas ao longo do tempo' }),
      tabela([
        { titulo: 'Período', render: (p) => (p.periodo.length === 7 ? F.mesExtenso(p.periodo) : F.data(p.periodo)) },
        { titulo: 'Entradas', num: true, render: (p) => el('span', { class: 'v-pos', texto: F.brl(p.entradas) }) },
        { titulo: 'Saídas', num: true, render: (p) => el('span', { class: 'v-neg', texto: F.brl(p.saidas) }) },
        { titulo: 'Resultado', num: true, render: (p) => el('span', { class: `destaque ${F.classeValor(p.resultado)}`, texto: F.brl(p.resultado) }) },
        { titulo: 'Média móvel (saídas)', num: true, render: (p) => el('span', { class: 'v-fraco', texto: F.brl(p.media_movel_saidas) }) },
        { titulo: 'Lanç.', num: true, render: (p) => String(p.quantidade) },
      ], d.pontos),
    ];

  return comExportacao(d, meta.titulo, [
    { titulo: 'Período', valor: (p) => p.periodo },
    { titulo: 'Entradas', valor: (p) => csvValor(p.entradas) },
    { titulo: 'Saídas', valor: (p) => csvValor(p.saidas) },
    { titulo: 'Resultado', valor: (p) => csvValor(p.resultado) },
    { titulo: 'Média móvel saídas', valor: (p) => csvValor(p.media_movel_saidas) },
  ], d.pontos, conteudo);
}

function relatorioEssencial(d, meta) {
  const fatias = [
    { rotulo: 'Essencial', valor: d.essencial_centavos, fracao: d.fracao_essencial, classe: 'barra--ok' },
    { rotulo: 'Discricionário', valor: d.discricionario_centavos, fracao: d.fracao_discricionaria, classe: 'barra--atencao' },
    { rotulo: 'Não classificado', valor: d.nao_classificado_centavos, fracao: d.fracao_nao_classificada, classe: 'barra--erro' },
  ];

  const conteudo = [
    pauta([
      linha('Essencial', F.brl(-d.essencial_centavos), 'destaque'),
      linha('Discricionário', F.brl(-d.discricionario_centavos), 'destaque'),
      linha('Não classificado', F.brl(-d.nao_classificado_centavos), d.nao_classificado_centavos > 0 ? 'v-aten' : ''),
      linha('Receita do período', F.brl(d.receita_centavos), 'v-pos'),
      linha('A receita cobre o essencial', d.cobertura_do_essencial === null ? '—' : `${String(d.cobertura_do_essencial).replace('.', ',')}×`,
        d.cobertura_do_essencial >= 1 ? 'v-pos' : 'v-neg'),
    ]),
    el('div', {}, fatias.map((f) => el('div', {}, [
      linha(f.rotulo, `${F.brl(-f.valor)} · ${F.percentual(f.fracao, 1, 1)}`),
      barra(f.fracao, { classe: f.classe, rotulo: f.rotulo }),
    ]))),
    d.nao_classificado_centavos > 0
      ? el('div', { class: 'alerta alerta--atencao' }, [
        el('strong', { texto: `${F.brl(-d.nao_classificado_centavos)} sem categoria. ` }),
        'Gasto sem categoria não é essencial nem discricionário — jogá-lo em "discricionário" inflaria justamente o número que você usa para decidir onde cortar.',
        botao('Categorizar', () => irPara('transacoes/sem-categoria'), { classe: 'botao--fantasma botao--mini' }),
      ])
      : null,
    el('h4', { class: 'secao__titulo', texto: 'Mês a mês' }),
    tabela([
      { titulo: 'Mês', render: (m) => F.mesExtenso(m.mes) },
      { titulo: 'Essencial', num: true, render: (m) => F.brl(-m.essencial) },
      { titulo: 'Discricionário', num: true, render: (m) => F.brl(-m.discricionario) },
      { titulo: 'Não classificado', num: true, render: (m) => F.brl(-m.nao_classificado) },
      {
        titulo: 'Fração essencial',
        render: (m) => {
          const t = m.essencial + m.discricionario + m.nao_classificado;
          return barra(t > 0 ? m.essencial / t : 0, { rotulo: F.percentual(m.essencial, t, 1), classe: 'barra--ok' });
        },
      },
    ], d.por_mes, { vazio: 'Um mês só no recorte.' }),
  ];

  return comExportacao(d, meta.titulo, [
    { titulo: 'Mês', valor: (m) => m.mes },
    { titulo: 'Essencial', valor: (m) => csvValor(m.essencial) },
    { titulo: 'Discricionário', valor: (m) => csvValor(m.discricionario) },
    { titulo: 'Não classificado', valor: (m) => csvValor(m.nao_classificado) },
  ], d.por_mes, conteudo);
}

function relatorioComparativo(d, meta) {
  const conteudo = [
    pauta([
      linha('Período atual', F.brl(-d.total_atual_centavos), 'destaque v-neg'),
      linha('Período anterior', F.brl(-d.total_anterior_centavos)),
      linha('Variação', F.brl(-d.variacao_centavos, { sinal: 'sempre' }), `destaque ${d.variacao_centavos > 0 ? 'v-neg' : 'v-pos'}`),
      linha('Variação %', d.variacao_pct === null ? '—' : `${String(d.variacao_pct).replace('.', ',')}%`),
      linha('Comparando com', `${F.data(d.periodo_anterior.inicio)} a ${F.data(d.periodo_anterior.fim)}`),
    ]),
    tabela([
      { chave: 'categoria', titulo: 'Categoria' },
      { titulo: 'Atual', num: true, render: (i) => F.brl(-i.atual_centavos) },
      { titulo: 'Anterior', num: true, render: (i) => F.brl(-i.anterior_centavos) },
      {
        titulo: 'Variação',
        num: true,
        render: (i) => el('span', {
          class: `destaque ${i.variacao_centavos > 0 ? 'v-neg' : i.variacao_centavos < 0 ? 'v-pos' : ''}`,
          texto: F.brl(-i.variacao_centavos, { sinal: 'sempre' }),
        }),
      },
      {
        titulo: '%',
        num: true,
        render: (i) => (i.variacao_pct === null ? '—' : `${String(i.variacao_pct).replace('.', ',')}%`),
      },
      {
        titulo: '',
        render: (i) => (i.novo ? marca('novo', 'atencao') : i.sumiu ? marca('sumiu', 'neutra') : ''),
      },
    ], d.itens, { vazio: 'Nada a comparar nos dois períodos.' }),
  ];

  return comExportacao(d, meta.titulo, [
    { titulo: 'Categoria', valor: (i) => i.categoria },
    { titulo: 'Atual', valor: (i) => csvValor(i.atual_centavos) },
    { titulo: 'Anterior', valor: (i) => csvValor(i.anterior_centavos) },
    { titulo: 'Variação', valor: (i) => csvValor(i.variacao_centavos) },
    { titulo: 'Variação %', valor: (i) => (i.variacao_pct === null ? '' : String(i.variacao_pct).replace('.', ',')) },
  ], d.itens, conteudo);
}

function relatorioContrapartes(d, meta) {
  const conteudo = tabela([
    { chave: 'quem', titulo: 'Contraparte' },
    { titulo: 'Total', num: true, render: (i) => el('span', { class: 'v-neg', texto: F.brl(-i.total_centavos) }) },
    { titulo: 'Vezes', num: true, render: (i) => String(i.quantidade) },
    { titulo: 'Média', num: true, render: (i) => F.brl(-i.media_centavos) },
    { titulo: 'Primeira', render: (i) => F.data(i.primeira) },
    { titulo: 'Última', render: (i) => F.data(i.ultima) },
    { titulo: 'Participação', render: (i) => barra(i.participacao, { rotulo: F.percentual(i.total_centavos, d.total_gasto_centavos, 1) }) },
  ], d.itens, { vazio: 'Nenhum gasto no período.' });

  return comExportacao(d, meta.titulo, [
    { titulo: 'Contraparte', valor: (i) => i.quem },
    { titulo: 'Total', valor: (i) => csvValor(i.total_centavos) },
    { titulo: 'Vezes', valor: (i) => i.quantidade },
    { titulo: 'Média', valor: (i) => csvValor(i.media_centavos) },
    { titulo: 'Primeira', valor: (i) => i.primeira },
    { titulo: 'Última', valor: (i) => i.ultima },
  ], d.itens, conteudo);
}

function relatorioDiaDaSemana(d, meta) {
  const maximo = Math.max(1, ...d.itens.map((i) => i.total_centavos));
  const conteudo = [
    el('div', { class: 'grafico-barras', role: 'img', 'aria-label': 'Gasto por dia da semana' },
      d.itens.map((i) => el('div', {
        class: 'gb__coluna',
        title: `${i.dia}\nTotal ${F.brl(-i.total_centavos)}\n${i.quantidade} lançamento(s) em ${i.dias_com_movimento} dia(s)`,
      }, [
        el('div', { class: 'gb__acima' }, [el('div', { class: 'gb__barra gb__barra--neg', estilo: { height: `${(i.total_centavos / maximo) * 100}%` } })]),
        el('div', { class: 'gb__eixo' }),
        el('div', { class: 'gb__abaixo' }),
        el('div', { class: 'gb__rotulo', texto: i.dia.slice(0, 3) }),
      ]))),
    tabela([
      { chave: 'dia', titulo: 'Dia' },
      { titulo: 'Total', num: true, render: (i) => el('span', { class: 'v-neg', texto: F.brl(-i.total_centavos) }) },
      { titulo: 'Lanç.', num: true, render: (i) => String(i.quantidade) },
      { titulo: 'Dias com movimento', num: true, render: (i) => String(i.dias_com_movimento) },
      { titulo: 'Média por dia', num: true, render: (i) => F.brl(-i.media_por_ocorrencia_centavos) },
      { titulo: 'Participação', render: (i) => barra(i.participacao, { rotulo: F.percentual(i.total_centavos, d.total_gasto_centavos, 1) }) },
    ], d.itens),
    el('p', { class: 'secao__nota', texto:
      '"Média por dia" divide pelo número de dias daquele nome que tiveram movimento. Sem isso, um recorte com '
      + '5 sábados e 4 domingos faria sábado parecer mais caro só por ser mais frequente.' }),
  ];

  return comExportacao(d, meta.titulo, [
    { titulo: 'Dia', valor: (i) => i.dia },
    { titulo: 'Total', valor: (i) => csvValor(i.total_centavos) },
    { titulo: 'Lançamentos', valor: (i) => i.quantidade },
    { titulo: 'Dias com movimento', valor: (i) => i.dias_com_movimento },
    { titulo: 'Média por dia', valor: (i) => csvValor(i.media_por_ocorrencia_centavos) },
  ], d.itens, conteudo);
}

// ===========================================================================
// FLUXO DE CAIXA PROJETADO  (secao 7.4)
// ===========================================================================

TELAS.fluxo = {
  titulo: 'Fluxo de caixa',
  tecla: 'X',
  dica: 'Quanto vou ter na conta nos próximos meses',

  async render() {
    const r = await api('/api/fluxo', { query: { meses: 12 } });
    const raiz = el('div', {});

    raiz.appendChild(cabecalhoDeTela('Fluxo de caixa',
      `Projeção de 12 meses a partir de ${F.data(r.hoje)} · saldo líquido`));

    raiz.appendChild(kpis([
      kpi({
        rotulo: 'Saldo líquido hoje', centavos: r.saldo_inicial_centavos, formatar: (v) => F.brl(v),
        icone: 'cifrao', tom: r.saldo_inicial_centavos < 0 ? 'neg' : 'marca',
        nota: `${r.contas.length} conta(s) de caixa`,
      }),
      kpi({
        rotulo: 'Menor saldo previsto', centavos: r.menor_saldo_centavos, formatar: (v) => F.brl(v),
        icone: 'seta_baixo', tom: r.menor_saldo_centavos < 0 ? 'neg' : 'pos',
        nota: 'no pior mês dos próximos 12',
      }),
      kpi({
        rotulo: 'Primeiro mês negativo',
        texto: r.primeiro_mes_negativo ? F.mesExtenso(r.primeiro_mes_negativo) : 'nenhum',
        icone: 'alvo', tom: r.primeiro_mes_negativo ? 'aten' : 'pos',
        nota: r.primeiro_mes_negativo ? 'o saldo fica negativo aí' : 'a projeção não fica negativa',
      }),
      kpi({
        rotulo: 'Faturas vencidas', centavos: r.atrasado_centavos, formatar: (v) => F.brl(v),
        icone: 'sino', tom: r.atrasado_centavos === 0 ? 'info' : 'neg',
        nota: r.atrasado_centavos === 0 ? 'nada em atraso' : `${r.faturas_vencidas.length} fatura(s)`,
      }),
    ]));

    raiz.appendChild(secao('Ponto de partida', [
      r.contas.length ? tabela([
        { chave: 'nome', titulo: 'Conta' },
        { titulo: 'Saldo', num: true, render: (c) => el('span', { class: F.classeValor(c.saldo_centavos), texto: F.brl(c.saldo_centavos) }) },
      ], r.contas) : null,
    ], {
      nota: 'Cartão de crédito não entra no saldo líquido: o saldo dele é dívida, não caixa. A dívida aparece '
        + 'no fluxo pelas compras, na data de vencimento da fatura em que cada uma caiu.',
    }));

    if (r.primeiro_mes_negativo) {
      raiz.appendChild(el('div', { class: 'alerta alerta--erro' }, [
        el('strong', { texto: `Saldo negativo previsto em ${F.mesExtenso(r.primeiro_mes_negativo)}. ` }),
        `No pior mês da projeção o saldo chega a ${F.brl(r.menor_saldo_centavos)}.`,
      ]));
    }

    raiz.appendChild(secao('Mês a mês', [
      graficoDeSaldo(r.projecoes),
      tabela([
        { titulo: 'Mês', render: (p) => F.mesCurto(p.mes_referencia) },
        { titulo: 'Saldo inicial', num: true, render: (p) => F.brl(p.saldo_inicial_centavos) },
        { titulo: 'Entradas', num: true, render: (p) => el('span', { class: 'v-pos', texto: F.brl(p.entradas_agendadas_centavos) }) },
        { titulo: 'Saídas', num: true, render: (p) => el('span', { class: 'v-neg', texto: F.brl(p.saidas_agendadas_centavos) }) },
        { titulo: 'Assinaturas', num: true, render: (p) => el('span', { class: `v-fraco ${F.classeValor(p.estimado_centavos)}`, texto: F.brl(p.estimado_centavos) }) },
        {
          titulo: 'Atrasado',
          num: true,
          render: (p) => (p.atrasado_centavos === 0 ? '—' : el('span', { class: 'v-neg', texto: F.brl(p.atrasado_centavos) })),
        },
        {
          titulo: 'Saldo final',
          num: true,
          render: (p) => el('span', {
            class: `destaque ${F.classeValor(p.saldo_final_centavos)}`,
            texto: F.brl(p.saldo_final_centavos),
          }),
        },
        {
          titulo: 'Confiança',
          render: (p) => marca(ROTULO_CONFIANCA[p.confianca] ?? p.confianca, MARCA_CONFIANCA[p.confianca] ?? ''),
        },
      ], r.projecoes),
    ], {
      nota: 'Entradas e saídas são o que JÁ está lançado com data de caixa naquele mês — parcelas, compras de '
        + 'cartão a vencer, lançamentos futuros. Assinaturas são estimativa. As colunas não se sobrepõem: '
        + 'uma compra no cartão aparece uma vez só, no vencimento da fatura.',
    }));

    if (r.faturas_vencidas.length) {
      raiz.appendChild(secao('Faturas vencidas e não pagas', tabela([
        { chave: 'conta_nome', titulo: 'Cartão' },
        { titulo: 'Fatura', render: (f) => F.mesExtenso(f.mes_referencia) },
        { titulo: 'Venceu em', render: (f) => F.data(f.data_vencimento) },
        { titulo: 'Total', num: true, render: (f) => el('span', { class: 'v-neg', texto: F.brl(f.total_centavos) }) },
        { titulo: '', render: () => botao('Ir para faturas', () => irPara('faturas'), { classe: 'botao--fantasma botao--mini' }) },
      ], r.faturas_vencidas), {
        nota: 'Elas entram no primeiro mês da projeção, porque o dinheiro ainda vai sair — não somem por já terem vencido.',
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
      { rotulo: 'Saldo final', valor: F.brl(p.saldo_final_centavos), classe: F.classeValor(p.saldo_final_centavos) },
      { rotulo: 'Variação', valor: F.brl(p.variacao_centavos), classe: F.classeValor(p.variacao_centavos) },
    ],
  })), { aria: 'Saldo projetado dos próximos 12 meses' });
}

// ===========================================================================
// ORÇAMENTOS  (secao 7.5)
// ===========================================================================

TELAS.planos = {
  titulo: 'Planejar',
  render: () => renderPlanos({
    api, regime: estado.regime,
    editarOrcamento: formularioOrcamento,
    editarAssinatura: () => formularioAssinatura(null, {}, { tipo: 'despesa' }),
    abrirAssinatura: detalheDaAssinatura,
    abrirParcelamento: detalheDoParcelamento,
    primeiraParcela: estado.contas.some((c) => !c.arquivada)
      ? { rotulo: 'Registrar compra parcelada', abrir: () => abrirLancamento(null, { mostrarParcelas: true }) }
      : { rotulo: 'Criar uma conta', abrir: () => formularioConta(null) },
  }),
};

let mesOrcamento = null;

const ROTULO_SITUACAO = {
  no_ritmo: 'no ritmo', acelerado: 'acelerado', no_limite: 'no limite', estourado: 'estourado',
};
const MARCA_SITUACAO = {
  no_ritmo: 'ok', acelerado: 'atencao', no_limite: 'atencao', estourado: 'erro',
};

TELAS.orcamentos = {
  titulo: 'Orçamentos',
  tecla: 'O',
  dica: 'Teto de gasto por categoria, com alerta de ritmo',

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

    raiz.appendChild(cabecalhoDeTela('Orçamentos', `${F.mesExtenso(mes)} · ${rotuloRegime()}`,
      el('div', { class: 'cab__acoes' }, [
        seletor,
        botao('Copiar do mês anterior', async () => {
          const r = await api('/api/orcamentos/copiar', {
            metodo: 'POST',
            corpo: { de: F.somarMesesNoMes(mes, -1), para: mes },
          });
          aviso(`${r.copiados} orçamento(s) copiados, ${r.ignorados} já existiam.`);
          await atualizar();
        }, { classe: 'botao--fantasma' }),
        botao('Definir orçamento', () => formularioOrcamento(null, mes), { classe: 'botao--forte' }),
      ])));

    const pct = situacao.total_orcado_centavos > 0
      ? situacao.total_gasto_centavos / situacao.total_orcado_centavos
      : 0;

    // O ritmo é a informação que o orçamento existe para dar: gastar 70% do
    // teto não quer dizer nada sozinho — quer dizer muito se o mês está em 40%.
    const acelerado = pct > situacao.fracao_do_mes + 0.15;
    raiz.appendChild(kpis([
      kpi({
        rotulo: 'Orçado no mês', centavos: situacao.total_orcado_centavos, formatar: (v) => F.brl(v),
        icone: 'orcamentos', tom: 'marca',
      }),
      kpi({
        rotulo: 'Gasto até agora', centavos: -situacao.total_gasto_centavos, formatar: (v) => F.brl(v),
        icone: 'seta_cima', tom: 'neg',
        delta: situacao.total_orcado_centavos > 0
          ? { texto: F.percentual(situacao.total_gasto_centavos, situacao.total_orcado_centavos), tom: pct > 1 ? 'neg' : acelerado ? 'aten' : 'pos' }
          : null,
        nota: `mês ${F.percentual(situacao.fracao_do_mes, 1)} decorrido`,
      }),
      kpi({
        rotulo: 'Restante', centavos: situacao.total_restante_centavos, formatar: (v) => F.brl(v),
        icone: 'alvo', tom: situacao.total_restante_centavos < 0 ? 'aten' : 'pos',
        nota: `${situacao.dias_restantes} dia(s) até o fim do mês`,
      }),
      kpi({
        rotulo: 'Gasto fora de orçamento', centavos: -situacao.gasto_sem_orcamento_centavos, formatar: (v) => F.brl(v),
        icone: 'sino', tom: situacao.gasto_sem_orcamento_centavos > 0 ? 'aten' : 'info',
        nota: 'em categorias sem teto definido',
      }),
    ]));

    raiz.appendChild(secao('Resumo do mês', [
      situacao.total_orcado_centavos > 0
        ? barra(pct, { rotulo: `${F.percentual(situacao.total_gasto_centavos, situacao.total_orcado_centavos)} do orçamento`, classe: pct > 1 ? 'barra--erro' : pct > situacao.fracao_do_mes + 0.15 ? 'barra--atencao' : 'barra--ok' })
        : null,
    ], {
      nota: 'Transferências e pagamento de fatura ficam de fora do gasto (regras 6.2 e 6.3). '
        + '"Gasto fora de orçamento" é o que você gastou em categorias que não têm teto definido — sem essa linha, '
        + 'um mês dentro do orçamento pode ter estourado por fora dele.',
    }));

    raiz.appendChild(secao('Por categoria', situacao.itens.length === 0
      ? vazio('Nenhum orçamento neste mês',
        'Defina um teto para as categorias que você quer controlar. O app avisa quando o ritmo de gasto passa o ritmo do mês.',
        botao('Definir o primeiro', () => formularioOrcamento(null, mes), { classe: 'botao--forte' }))
      : tabela([
        {
          titulo: 'Categoria',
          render: (i) => (i.categoria_pai_nome
            ? el('span', {}, [el('span', { class: 'v-fraco', texto: `${i.categoria_pai_nome} · ` }), i.categoria_nome])
            : i.categoria_nome),
        },
        { titulo: 'Orçado', num: true, render: (i) => F.brl(i.orcado_centavos) },
        {
          titulo: 'Rollover',
          num: true,
          render: (i) => (i.rollover !== 1 ? '—'
            : el('span', { class: F.classeValor(i.rollover_centavos), texto: F.brl(i.rollover_centavos, { sinal: 'sempre' }) })),
        },
        { titulo: 'Disponível', num: true, render: (i) => F.brl(i.disponivel_centavos) },
        { titulo: 'Gasto', num: true, render: (i) => el('span', { class: 'v-neg', texto: F.brl(-i.gasto_centavos) }) },
        {
          titulo: 'Restante',
          num: true,
          render: (i) => el('span', {
            class: `destaque ${i.restante_centavos < 0 ? 'v-neg' : 'v-pos'}`,
            texto: F.brl(i.restante_centavos),
          }),
        },
        {
          titulo: 'Ritmo',
          render: (i) => barra(i.fracao_gasta ?? 1.2, {
            rotulo: `${F.percentual(i.gasto_centavos, i.disponivel_centavos)} gasto · ${F.percentual(situacao.fracao_do_mes, 1)} do mês`,
            classe: i.situacao === 'estourado' ? 'barra--erro' : i.situacao === 'acelerado' ? 'barra--atencao' : 'barra--ok',
          }),
        },
        { titulo: '', render: (i) => marca(ROTULO_SITUACAO[i.situacao] ?? i.situacao, MARCA_SITUACAO[i.situacao] ?? '') },
        {
          titulo: '',
          render: (i) => el('div', { class: 'acoes-linha' }, [
            botao('Editar', () => formularioOrcamento(i, mes), { classe: 'botao--fantasma botao--mini' }),
            botao('Ver gastos', () => irPara(`transacoes/categoria/${i.categoria_id}`), { classe: 'botao--fantasma botao--mini' }),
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
    campo('Categoria', selecao('categoria_id', despesas, item?.categoria_id ?? despesas[0]?.valor ?? '', { disabled: edicao || undefined }), {
      dica: 'Orçar uma categoria pai cobre as filhas dela.',
    }),
    campo('Mês', texto('mes', item?.mes ?? mes, { placeholder: '2026-02', pattern: '\\d{4}-\\d{2}' })),
    campo('Valor do teto', numeroInput('valor_centavos', item ? F.paraCampo(item.orcado_centavos) : '', { placeholder: '800,00' })),
    caixa('rollover', item?.rollover === 1, 'Levar a sobra (ou o estouro) para o mês seguinte'),
    campo('Observação', texto('observacao', item?.observacao ?? '')),
  );

  modal(edicao ? `Orçamento de ${item.categoria_nome}` : 'Definir orçamento', corpo, {
    acoes: [
      edicao ? botao('Remover', async () => {
        const ok = await confirmar('Remover orçamento',
          `O teto de ${item.categoria_nome} em ${F.mesExtenso(item.mes)} será removido. Os lançamentos ficam.`,
          { rotuloConfirmar: 'Remover', perigo: true });
        if (!ok) return;
        await api(`/api/orcamentos/${item.orcamento_id}`, { metodo: 'DELETE' });
        fecharModal();
        aviso('Orçamento removido.');
        await atualizar();
      }, { classe: 'botao--perigo' }) : null,
      botao('Cancelar', fecharModal, { classe: 'botao--fantasma' }),
      botao('Salvar', async () => {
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
        aviso('Orçamento salvo.');
        await atualizar();
      }, { classe: 'botao--forte' }),
    ].filter(Boolean),
  });
}

// ===========================================================================
// ASSINATURAS  (secao 7.5)
// ===========================================================================

const ROTULO_PERIODICIDADE = {
  semanal: 'semanal', mensal: 'mensal', bimestral: 'bimestral',
  trimestral: 'trimestral', semestral: 'semestral', anual: 'anual',
};

TELAS.assinaturas = {
  titulo: 'Recorrências',
  tecla: 'S',
  icone: 'assinaturas',
  dica: 'Salário e assinaturas: o que entra e o que sai todo mês',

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
      'Recorrências',
      ehRenda ? 'O que entra todo mês: salário e outras rendas' : 'O que sai da conta todo mês sem você pedir',
      botao(ehRenda ? 'Nova renda' : 'Nova assinatura',
        () => formularioAssinatura(null, {}, { tipo: ehRenda ? 'renda' : 'despesa' }),
        { classe: 'botao--forte' }),
    ));

    raiz.appendChild(el('div', { class: 'abas' }, [
      segmentado(
        [{ valor: 'renda', rotulo: 'Renda' }, { valor: 'assinaturas', rotulo: 'Assinaturas' }],
        vista,
        (v) => irPara(v === 'renda' ? 'assinaturas/renda' : 'assinaturas'),
        { aria: 'Tipo de recorrência' },
      ),
    ]));

    if (ehRenda) return vistaDeRenda(raiz, daVista);

    const ativas = daVista.filter((a) => a.ativa === 1);
    const mensalEquivalente = ativas.reduce((s, a) => s + custoMensalizado(a), 0);
    const maisCara = [...ativas].sort((a, b) => custoMensalizado(b) - custoMensalizado(a))[0];

    raiz.appendChild(kpis([
      kpi({
        rotulo: 'Custo por mês', centavos: mensalEquivalente, formatar: (v) => F.brl(v),
        icone: 'assinaturas', tom: 'neg',
        nota: `${ativas.length} assinatura(s) ativa(s)`,
      }),
      kpi({
        rotulo: 'No ano', centavos: mensalEquivalente * 12, formatar: (v) => F.brl(v),
        icone: 'cifrao', tom: 'aten',
        nota: 'se nada mudar de preço',
      }),
      kpi({
        rotulo: 'A mais cara', texto: maisCara?.nome ?? '—',
        icone: 'alvo', tom: 'info',
        nota: maisCara ? `${F.brl(custoMensalizado(maisCara))} por mês` : null,
      }),
      kpi({
        rotulo: 'Precisam de atenção', texto: String(alertas.total),
        icone: 'sino', tom: alertas.total > 0 ? 'aten' : 'info',
        nota: `${alertas.aumentos.length} mudou de preço · ${alertas.zumbis.length} sumiu`,
      }),
    ]));

    if (alertas.total > 0) {
      const blocos = [];
      for (const a of alertas.aumentos) {
        blocos.push(el('div', { class: 'alerta alerta--atencao' }, [
          el('strong', { texto: `${a.nome}: ${a.sentido === 'aumento' ? 'aumento' : 'redução'} de ${F.brl(Math.abs(a.diferenca_centavos))}. ` }),
          `Esperado ${F.brl(a.esperado_centavos)}, cobrado ${F.brl(a.observado_centavos)} em ${F.data(a.data)}`
          + (a.variacao_pct === null ? '' : ` (${String(a.variacao_pct).replace('.', ',')}%)`),
          botao('Ver histórico', () => detalheDaAssinatura(a.assinatura_id), { classe: 'botao--fantasma botao--mini' }),
        ]));
      }
      for (const z of alertas.zumbis) {
        blocos.push(el('div', { class: 'alerta alerta--erro' }, [
          el('strong', { texto: `${z.nome}: cobrança não apareceu. ` }),
          z.nunca_observada
            ? `Nenhuma cobrança foi observada desde o cadastro. A esperada era ${F.data(z.esperada_em)}, ${z.atraso_dias} dias atrás.`
            : `A cobrança de ${F.data(z.esperada_em)} está ${z.atraso_dias} dias atrasada. A última foi em ${F.data(z.ultima_cobranca)}.`,
          botao('Ver', () => detalheDaAssinatura(z.assinatura_id), { classe: 'botao--fantasma botao--mini' }),
        ]));
      }
      raiz.appendChild(secao('Atenção', el('div', { class: 'alertas' }, blocos), {
        nota: 'O alerta de aumento só dispara quando a diferença estoura as duas tolerâncias, a absoluta e a '
          + 'percentual. O de zumbi aparece quando o ciclo esperado passou e nada foi cobrado — ou você cancelou '
          + 'e esqueceu de desativar aqui, ou o extrato do período ainda não foi importado.',
      }));
    }

    raiz.appendChild(secao('Cadastradas', daVista.length === 0
      ? vazio('Nenhuma assinatura',
        'Cadastre suas cobranças recorrentes e o app projeta os próximos 12 meses, avisa quando o preço muda e quando uma cobrança some.',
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
      nota: 'Assinatura PROJETA cobrança; ela não cria lançamento. O gasto só existe quando a cobrança aparece '
        + 'de verdade no extrato e é vinculada aqui.',
    }));

    const comItens = projecao.projecoes.filter((p) => p.total_centavos !== 0);
    if (comItens.length) {
      raiz.appendChild(secao('Cobranças previstas', tabela([
        { titulo: 'Mês', render: (p) => F.mesExtenso(p.mes_referencia) },
        { titulo: 'Total', num: true, render: (p) => el('span', { class: 'v-neg', texto: F.brl(p.total_centavos) }) },
        {
          titulo: 'Cobranças',
          render: (p) => el('span', {
            title: p.itens.map((i) => `${i.nome} — ${F.data(i.data_prevista)} — ${F.brl(i.valor_centavos)}`).join('\n'),
            texto: p.itens.map((i) => i.nome + (i.vezes > 1 ? ` ×${i.vezes}` : '')).join(', '),
          }),
        },
      ], comItens), {
        nota: 'Um mês cuja cobrança já foi observada não aparece: ela deixou de ser previsão e virou lançamento.',
      }));
    }

    if (naoCadastradas.candidatas.length) {
      raiz.appendChild(secao('Parece assinatura e não está cadastrada', tabela([
        { chave: 'descricao', titulo: 'Descrição no extrato' },
        { chave: 'meses', titulo: 'Meses distintos', num: true },
        { chave: 'ocorrencias', titulo: 'Ocorrências', num: true },
        {
          titulo: 'Faixa de valor',
          num: true,
          render: (c) => (c.menor === c.maior ? F.brl(c.menor) : `${F.brl(c.maior)} – ${F.brl(c.menor)}`),
        },
        { titulo: 'Última', render: (c) => F.data(c.ultima) },
        {
          titulo: '',
          render: (c) => botao('Cadastrar', () => formularioAssinatura(null, {
            nome: c.descricao,
            conta_id: c.conta_id,
            valor_centavos: c.maior,
            data_inicio: c.ultima,
          }), { classe: 'botao--forte botao--mini' }),
        },
      ], naoCadastradas.candidatas), {
        nota: 'O mesmo lançamento em 3 meses distintos ou mais, sem assinatura cadastrada. Cadastrar faz a '
          + 'projeção e os alertas passarem a enxergá-lo.',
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
      rotulo: 'Renda mensal', centavos: mensal, formatar: (v) => F.brl(v),
      icone: 'seta_baixo', tom: 'pos',
      nota: `${ativas.length} fonte(s) de renda`,
    }),
    kpi({
      rotulo: 'No ano', centavos: mensal * 12, formatar: (v) => F.brl(v),
      icone: 'cifrao', tom: 'info',
      nota: 'se nada mudar',
    }),
    kpi({
      rotulo: 'Próxima entrada do mês', texto: proxima ? `dia ${proxima.dia}` : '—',
      icone: 'faturas', tom: 'marca',
      nota: proxima ? `${proxima.nome} · ${F.brl(proxima.valor)}` : 'nenhuma renda cadastrada',
    }),
    kpi({
      rotulo: 'Lançadas sozinhas', texto: String(automaticas),
      icone: 'assinaturas', tom: automaticas > 0 ? 'aten' : 'info',
      nota: automaticas > 0 ? 'entram sem esperar o extrato' : 'todas esperam o extrato',
    }),
  ]));

  raiz.appendChild(secao('Suas rendas', rendas.length === 0
    ? vazio('Nenhuma renda cadastrada',
      'Cadastre seu salário com o dia em que ele cai. O app passa a contar essa entrada na projeção dos '
      + 'próximos 12 meses — e, se você quiser, lança sozinho no dia certo.',
      botao('Cadastrar salário', () => formularioAssinatura(null, {}, { tipo: 'renda' }), { classe: 'botao--forte' }))
    : el('div', { class: 'assinaturas' },
      [...rendas].sort((a, b) => b.ativa - a.ativa || custoMensalizado(b) - custoMensalizado(a))
        .map((r) => fichaDeAssinatura(r))), {
    nota: 'A renda entra na projeção de caixa dos próximos 12 meses (Relatórios → Projeção). '
      + 'Marcar "lançar automaticamente" faz o app criar o lançamento no dia — útil para quem não importa extrato.',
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
    title: ehRenda ? 'Ver histórico desta renda' : 'Ver histórico de preço e cobranças',
  }, [
    el('span', { class: 'assinatura__icone' }, [icone(ehRenda ? 'seta_baixo' : 'assinaturas', { tamanho: 17 })]),
    el('span', { class: 'assinatura__corpo' }, [
      el('span', { class: 'assinatura__nome' }, [
        a.nome,
        a.ativa === 1 ? null : pill('inativa', ''),
        a.lancar_automatico === 1 ? pill('lança sozinho', 'marca') : null,
        mudouDePreco ? pill(ehRenda ? 'valor mudou' : 'mudou de preço', 'aten') : null,
      ]),
      el('span', { class: 'assinatura__meta', texto: [
        ehRenda ? `todo dia ${dia}` : ROTULO_PERIODICIDADE[a.periodicidade] ?? a.periodicidade,
        a.conta_nome,
        a.categoria_nome ?? 'sem categoria',
        a.ultima_cobranca ? `última em ${F.data(a.ultima_cobranca)}` : (ehRenda ? 'ainda não recebida' : 'nunca cobrada'),
      ].filter(Boolean).join(' · ') }),
    ]),
    el('span', { class: 'assinatura__valores' }, [
      el('span', { class: `assinatura__valor ${F.classeValor(a.valor_centavos)}`, texto: F.brl(a.valor_centavos) }),
      a.periodicidade === 'mensal'
        ? null
        : el('span', { class: 'assinatura__mensal', texto: `${F.brl(mensal)}/mês` }),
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
  const corpo = el('div', {});

  corpo.appendChild(pauta([
    linha('Valor esperado', F.brl(a.valor_centavos), `destaque ${F.classeValor(a.valor_centavos)}`),
    linha('Ciclo', ROTULO_PERIODICIDADE[a.periodicidade] ?? a.periodicidade),
    linha('Cobrada em', a.conta_nome),
    linha('Dia da cobrança', String(a.dia_cobranca ?? '—')),
    linha('Início', F.data(a.data_inicio)),
    linha('Término', a.data_fim ? F.data(a.data_fim) : 'sem previsão'),
    linha('Tolerância', `${F.brl(a.tolerancia_centavos)} e ${a.tolerancia_pct}%`),
  ]));

  corpo.appendChild(el('h4', { class: 'secao__titulo', texto: 'Histórico de preço' }));
  if (a.historico.length === 0) {
    corpo.appendChild(vazio('Nenhuma cobrança observada ainda',
      'Quando a cobrança aparecer no extrato, vincule-a aqui e o histórico começa.'));
  } else {
    corpo.appendChild(graficoDePreco(a.historico, a.valor_centavos));
    corpo.appendChild(tabela([
      { titulo: 'Data', render: (h) => F.data(h.data) },
      { chave: 'descricao', titulo: 'Descrição' },
      { titulo: 'Valor', num: true, render: (h) => el('span', { class: F.classeValor(h.valor_centavos), texto: F.brl(h.valor_centavos) }) },
      {
        titulo: 'Contra o esperado',
        num: true,
        render: (h) => {
          const d = h.valor_centavos - a.valor_centavos;
          return d === 0 ? '—' : el('span', { class: F.classeValor(d), texto: F.brl(d, { sinal: 'sempre' }) });
        },
      },
      {
        titulo: '',
        render: (h) => botao('Desvincular', async () => {
          await api('/api/assinaturas/desvincular', { metodo: 'POST', corpo: { transacao_id: h.transacao_id } });
          fecharModal();
          aviso('Cobrança desvinculada. O lançamento continua no extrato.');
          await atualizar();
        }, { classe: 'botao--fantasma botao--mini' }),
      },
    ], a.historico));
  }

  if (a.candidatas.length) {
    corpo.appendChild(el('h4', { class: 'secao__titulo', texto: 'Cobranças que parecem ser desta assinatura' }));
    corpo.appendChild(tabela([
      { titulo: 'Data', render: (t) => F.data(t.data) },
      { chave: 'descricao', titulo: 'Descrição' },
      { titulo: 'Valor', num: true, render: (t) => el('span', { class: F.classeValor(t.valor_centavos), texto: F.brl(t.valor_centavos) }) },
      {
        titulo: '',
        render: (t) => botao('Vincular', async () => {
          await api(`/api/assinaturas/${a.assinatura_id}/vincular`, { metodo: 'POST', corpo: { transacao_id: t.transacao_id } });
          fecharModal();
          aviso('Cobrança vinculada.');
          await atualizar();
        }, { classe: 'botao--forte botao--mini' }),
      },
    ], a.candidatas));
  }

  modal(a.nome, corpo, {
    largura: '52rem',
    acoes: [botao('Editar', () => formularioAssinatura(a), { classe: 'botao--fantasma' })],
  });
}

/** Gráfico do preço observado ao longo do tempo, contra a linha do esperado. */
function graficoDePreco(historico, esperado) {
  const valores = historico.map((h) => Math.abs(h.valor_centavos));
  const maximo = Math.max(Math.abs(esperado), ...valores);
  return el('div', { class: 'grafico-barras', role: 'img', 'aria-label': 'Preço observado ao longo do tempo' },
    historico.map((h) => {
      const v = Math.abs(h.valor_centavos);
      return el('div', {
        class: 'gb__coluna',
        title: `${F.data(h.data)}\nCobrado ${F.brl(h.valor_centavos)}\nEsperado ${F.brl(esperado)}`,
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
    ehRenda ? 'Lançar automaticamente no dia' : 'Lançar automaticamente (não recomendado para cartão)');

  corpo.append(
    campo(ehRenda ? 'De onde vem' : 'Nome',
      texto('nome', a?.nome ?? preenchido.nome ?? '', { placeholder: ehRenda ? 'Salário' : 'Streaming' })),
    campo(ehRenda ? 'Cai em qual conta' : 'Conta',
      selecao('conta_id', opcoesConta({ incluirVazio: false }), a?.conta_id ?? preenchido.conta_id ?? ''), {
        dica: ehRenda
          ? 'A conta onde o dinheiro entra.'
          : 'Onde a cobrança cai. No cartão, ela entra na fatura do mês correspondente.',
      }),
    campo(ehRenda ? 'Quanto você recebe' : 'Valor esperado', numeroInput('valor_centavos',
      a ? F.paraCampo(Math.abs(a.valor_centavos)) : preenchido.valor_centavos ? F.paraCampo(Math.abs(preenchido.valor_centavos)) : '',
      { placeholder: ehRenda ? '4.500,00' : '39,90' }), {
      dica: ehRenda ? 'Valor líquido, o que de fato cai na conta.' : null,
    }),
    campo('Ciclo', selecao('periodicidade', Object.entries(ROTULO_PERIODICIDADE).map(([valor, rotulo]) => ({ valor, rotulo })), a?.periodicidade ?? 'mensal')),
    campo(ehRenda ? 'Dia do recebimento' : 'Dia da cobrança',
      texto('dia_cobranca', a?.dia_cobranca ?? '', { inputmode: 'numeric', placeholder: ehRenda ? '5' : '15' }), {
        dica: 'Vazio usa o dia da data de início. Dia 31 satura no fim do mês (fevereiro vira 28).',
      }),
    campo(ehRenda ? 'Recebe desde' : 'Início', dataInput('data_inicio', a?.data_inicio ?? preenchido.data_inicio ?? F.hojeISO())),
    campo('Término', dataInput('data_fim', a?.data_fim ?? ''), { dica: 'Vazio = sem previsão de fim.' }),
    campo('Categoria', selecao('categoria_id', opcoesCategoria({ tipos: [ehRenda ? 'receita' : 'despesa'] }), a?.categoria_id ?? '')),
    campo('Tolerância em reais', numeroInput('tolerancia_centavos', F.paraCampo(a?.tolerancia_centavos ?? 100)), {
      dica: ehRenda
        ? 'Só avisa que o valor mudou se a diferença estourar esta E a percentual abaixo.'
        : 'O alerta de aumento só dispara se a diferença estourar esta E a percentual abaixo.',
    }),
    campo('Tolerância percentual', texto('tolerancia_pct', String(a?.tolerancia_pct ?? 5), { inputmode: 'numeric' })),
    campo('Observação', texto('observacao', a?.observacao ?? '')),
    el('div', { class: 'formulario__grupo' }, [
      auto,
      el('p', { class: 'campo__dica', texto: ehRenda
        ? 'Ligado: no dia do recebimento o app cria o lançamento sozinho, sem esperar o extrato. '
          + '⚠️ Se você IMPORTA extrato, deixe desligado — o salário entraria duas vezes, uma pelo app e outra pelo arquivo do banco.'
        : '⚠️ Só ligue se você não importa extrato desta conta. Com importação, a cobrança entraria duas vezes.' }),
    ]),
    edicao ? caixa('ativa', a.ativa === 1, 'Ativa') : null,
    el('p', { class: 'secao__nota', texto: ehRenda
      ? 'A renda entra na projeção dos próximos 12 meses assim que for salva. Ela só vira lançamento de verdade '
        + 'quando o dinheiro aparecer no extrato — ou no dia certo, se você ligar o lançamento automático acima.'
      : 'Cadastrar uma assinatura NÃO cria lançamento nenhum e não muda nenhum total. Ela projeta a cobrança; '
        + 'o gasto só existe quando a cobrança aparecer de verdade.' }),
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
    ? (ehRenda ? 'Editar renda' : 'Editar assinatura')
    : (ehRenda ? 'Nova renda' : 'Nova assinatura');

  modal(titulo, corpo, {
    acoes: [
      edicao ? botao('Excluir', async () => {
        const ok = await confirmar('Excluir assinatura',
          `"${a.nome}" será removida. As ${a.cobrancas_observadas} cobrança(s) já observadas CONTINUAM no extrato — `
          + 'elas são gastos que aconteceram. Só o vínculo é desfeito.',
          { rotuloConfirmar: 'Excluir', perigo: true });
        if (!ok) return;
        await api(`/api/assinaturas/${a.assinatura_id}`, { metodo: 'DELETE' });
        fecharModal();
        aviso('Assinatura excluída. As cobranças observadas foram preservadas.');
        await atualizar();
      }, { classe: 'botao--perigo' }) : null,
      botao('Cancelar', fecharModal, { classe: 'botao--fantasma' }),
      botao('Salvar', async () => {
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
          ? `Salvo. ${provisionadas} lançamento(s) já provisionado(s).`
          : (edicao ? 'Atualizado.' : 'Criado. Nenhum lançamento foi gerado.'));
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

export function rotuloRegime() {
  return estado.regime === 'caixa' ? 'regime de caixa' : 'regime de competência';
}

export function seletorDeRegime() {
  const s = selecao('regime', [
    { valor: 'competencia', rotulo: 'Regime: competência' },
    { valor: 'caixa', rotulo: 'Regime: caixa' },
  ], estado.regime, { class: 'entrada entrada--regime' });
  s.addEventListener('change', () => definirRegime(s.value));
  s.title = 'Competência: quando o gasto aconteceu. Caixa: quando o dinheiro saiu da conta.';
  return s;
}

export { frag, ALTURA_LINHA };
