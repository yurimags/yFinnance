/**
 * lancamentos.js — a área Lançamentos: busca e filtros no topo, abas e a lista
 * de tudo o que entrou e saiu, agrupada por dia.
 *
 * As contas (filtro, consulta, rótulos, grupos, origem) moram em
 * `lancamentos-dados.js`. Cada consulta ganha um número de versão: resposta ou
 * erro de uma seleção antiga nunca escreve na lista. Editar um item abre a
 * folha da parte 2 (`abrirLancamento`); este arquivo não tem formulário de
 * lançamento.
 */
import { nomeCategoria, t as tr } from './idioma.js';
import { el, icone } from './componentes.js';
import * as F from './formato.js';
import { cartao, folha, vazio, siglaDe, botaoAcao } from './pecas.js';
import {
  FILTRO_PADRAO, filtroDosArgs, consultaDoFiltro, filtrosAtivos, agruparPorDia, origemDoItem,
} from './lancamentos-dados.js';
import { api, estado, contaPorId, opcoesConta, opcoesCategoria } from './app.js';
import { abrirLancamento } from './lancamento.js';
import { formularioConta, loteMudar, loteCategorizar } from './telas.js';

const PAGINA = 100;
const PAUSA_DA_BUSCA = 250;

/** O filtro vive enquanto a página está aberta, como na tela antiga. */
let filtro = { ...FILTRO_PADRAO };

const ABAS = [
  { id: 'tudo', get rotulo() { return tr('Tudo', 'All'); }, rota: '#/transacoes' },
  { id: 'faturas', get rotulo() { return tr('Faturas', 'Card statements'); }, rota: '#/transacoes/faturas' },
  { id: 'importar', get rotulo() { return tr('Importar', 'Import'); }, rota: '#/transacoes/importar' },
  { id: 'conferir', get rotulo() { return tr('Conferir', 'Review'); }, rota: '#/transacoes/conferir' },
];

/** Abas em pílula. Navegam por URL, então o voltar do navegador funciona. */
export function abasDeLancamentos(atual, { pendentes = 0 } = {}) {
  const n = Number(pendentes) || 0;
  const visiveis = ABAS.filter((a) => a.id !== 'conferir' || n > 0 || atual === 'conferir');
  return el('nav', { class: 'lancamentos__abas pilulas', 'aria-label': tr('Vistas do Extrato', 'Activity views'), dados: { atual } }, visiveis.map((a) => el('a', {
    class: 'pilula',
    href: a.rota,
    'aria-current': a.id === atual ? 'page' : null,
    'aria-label': a.id === 'conferir' && n > 0 ? tr('Conferir, {quantidade} pendente' + (n === 1 ? '' : 's'), 'Review, {quantidade} pending', { quantidade: F.inteiro(n) }) : null,
  }, [a.rotulo, a.id === 'conferir' && n > 0 ? el('span', { class: 'lancamentos__contagem', 'aria-hidden': 'true', texto: n > 99 ? '99+' : String(n) }) : null])));
}

/** Redesenha as abas já na tela quando o número de pendências chega depois dela. */
export function atualizarAbas(pendentes) {
  for (const nav of document.querySelectorAll('nav.lancamentos__abas')) {
    nav.replaceWith(abasDeLancamentos(nav.dataset.atual, { pendentes }));
  }
}

const METODOS = { pix: 'Pix', get debito() { return tr('Débito', 'Debit'); }, get credito() { return tr('Crédito', 'Credit'); }, boleto: 'Boleto', ted: 'TED', get dinheiro() { return tr('Dinheiro', 'Cash'); }, get transferencia_interna() { return tr('Transferência', 'Transfer'); } };

function detalheDoItem(t, { comData, regime }) {
  const partes = [];
  if (comData) partes.push(F.dataCurta(regime === 'caixa' ? (t.data_caixa ?? t.data) : t.data));
  partes.push(nomeCategoria(t.categoria_id, t.categoria_nome ?? tr('Sem categoria', 'Uncategorized')));
  const origem = origemDoItem(t, contaPorId(t.conta_id));
  if (origem) partes.push(origem);
  if (t.parcela_total) partes.push(tr('parcela {numero} de {total}', 'installment {numero} of {total}', { numero: t.parcela_numero, total: t.parcela_total }));
  if (t.conta_no_resultado === 0) partes.push(tr('transferência', 'transfer'));
  return partes.join(' · ');
}

function itemDaLista(t, { comData, regime, selecionadas, aoMarcar }) {
  const valor = Number(t.valor_centavos ?? 0);
  const entrada = valor > 0;
  const marcar = el('input', {
    type: 'checkbox', class: 'lanc-item__marcar', 'aria-label': tr('Selecionar {descricao}', 'Select {descricao}', { descricao: t.descricao }),
    checked: selecionadas.has(t.transacao_id),
  });
  marcar.addEventListener('change', () => aoMarcar(t.transacao_id, marcar.checked));
  const conta = [t.conta_nome, METODOS[t.metodo] ?? null].filter(Boolean).join(' · ');
  return el('li', { class: 'lancamentos__item' }, [
    el('label', { class: 'lanc-item__caixa' }, [marcar]),
    el('button', { type: 'button', class: 'lanc-item', dados: { id: t.transacao_id }, onclick: () => abrirLancamento(t) }, [
      el('span', { class: 'lanc-item__sigla', 'aria-hidden': 'true', texto: siglaDe(nomeCategoria(t.categoria_id, t.categoria_nome ?? t.descricao ?? '')) }),
      el('span', { class: 'lanc-item__texto' }, [
        el('strong', { class: 'lanc-item__titulo', texto: t.descricao }),
        el('span', { class: 'lanc-item__detalhe', texto: detalheDoItem(t, { comData, regime }) }),
      ]),
      el('span', { class: 'lanc-item__extra', texto: conta }),
      el('span', { class: `lanc-item__valor num ${entrada ? 'valor-entrada' : ''}`.trim(), texto: `${entrada ? '+ ' : ''}${F.moeda(Math.abs(valor), contaPorId(t.conta_id)?.moeda ?? 'BRL')}` }),
    ]),
  ]);
}

function selecao(nome, opcoes, valor) {
  return el('select', { name: nome, class: 'entrada', id: `filtro-${nome}` }, opcoes.map((o) => el('option', {
    value: String(o.valor), texto: String(o.rotulo).trim(), selected: String(o.valor) === String(valor ?? ''),
  })));
}
const campo = (rotulo, controle) => el('div', { class: 'lancamento__campo' }, [el('label', { for: controle.id, texto: rotulo }), controle]);

/** A folha de filtros. Aplicar devolve o filtro novo; a busca e a ordenação não mudam aqui. */
function abrirFiltros(atual, aoAplicar) {
  const conta = selecao('conta_id', opcoesConta({ incluirVazio: true, apenasAtivas: false }).map((o) => (o.valor === '' ? { ...o, rotulo: tr('Todas as contas', 'All accounts') } : o)), atual.conta_id);
  const categoria = selecao('categoria_id', [{ valor: '', rotulo: tr('Todas as categorias', 'All categories') }, ...opcoesCategoria({ incluirVazio: false })], atual.categoria_id);
  const sentido = selecao('sentido', [{ valor: '', rotulo: tr('Entradas e saídas', 'Inflows and outflows') }, { valor: 'saida', rotulo: tr('Só saídas', 'Outflows only') }, { valor: 'entrada', rotulo: tr('Só entradas', 'Inflows only') }], atual.sentido);
  const origem = selecao('origem', [
    { valor: '', rotulo: tr('Qualquer origem', 'Any source') }, { valor: 'manual', rotulo: tr('Feito à mão ou pelo assistente', 'Entered manually or by an assistant') },
    { valor: 'ofx', rotulo: tr('Arquivo OFX', 'OFX file') }, { valor: 'csv_conta', rotulo: tr('Extrato CSV', 'CSV bank statement') }, { valor: 'csv_fatura', rotulo: tr('Fatura CSV', 'CSV card statement') },
    { valor: 'pdf_fatura', rotulo: tr('Fatura PDF', 'PDF card statement') }, { valor: 'recorrencia', rotulo: tr('Recorrente', 'Recurring') },
  ], atual.origem);
  const conferido = selecao('conciliado', [{ valor: '', rotulo: tr('Conferidos ou não', 'Reconciled or unreconciled') }, { valor: '1', rotulo: tr('Só conferidos', 'Reconciled only') }, { valor: '0', rotulo: tr('Só não conferidos', 'Unreconciled only') }], atual.conciliado);
  const de = el('input', { type: 'date', name: 'de', id: 'filtro-de', class: 'entrada', value: atual.de });
  const ate = el('input', { type: 'date', name: 'ate', id: 'filtro-ate', class: 'entrada', value: atual.ate });
  const semCategoria = el('input', { type: 'checkbox', name: 'sem_categoria', id: 'filtro-sem-categoria', checked: Boolean(atual.sem_categoria) });

  let d;
  const aplicar = (novo) => { d.close(); aoAplicar(novo); };
  const conteudo = el('div', { class: 'lancamento lancamentos-filtros' }, [
    el('div', { class: 'lancamento__grade' }, [
      campo(tr('Conta', 'Account'), conta), campo(tr('Categoria', 'Category'), categoria), campo(tr('Entrada ou saída', 'Inflow or outflow'), sentido), campo(tr('Origem', 'Source'), origem),
      campo(tr('De', 'From'), de), campo(tr('Até', 'To'), ate), campo(tr('Conferência', 'Reconciliation'), conferido),
      el('label', { class: 'lancamento__marcar', for: 'filtro-sem-categoria' }, [semCategoria, tr('Só lançamentos sem categoria', 'Uncategorized transactions only')]),
    ]),
    el('div', { class: 'lancamento__secundarias' }, [
      botaoAcao(tr('Limpar filtros', 'Clear filters'), () => aplicar({ ...FILTRO_PADRAO, busca: atual.busca, ordenar_por: atual.ordenar_por, ordem: atual.ordem }), { secundario: true }),
      botaoAcao(tr('Aplicar', 'Apply'), () => aplicar({
        ...atual, conta_id: conta.value, categoria_id: categoria.value, sentido: sentido.value, origem: origem.value,
        conciliado: conferido.value, de: de.value, ate: ate.value, sem_categoria: semCategoria.checked,
      })),
    ]),
  ]);
  d = folha(tr('Filtros', 'Filters'), conteudo);
  d.classList.add('folha-filtros');
  return d;
}

const ORDENACOES = [{ chave: 'data', get rotulo() { return tr('Data', 'Date'); } }, { chave: 'descricao', get rotulo() { return tr('Descrição', 'Description'); } }, { chave: 'valor', get rotulo() { return tr('Valor', 'Amount'); } }];

export async function renderLancamentos(args = []) {
  filtro = filtroDosArgs(args, filtro);
  const regime = estado.regime;
  const hoje = F.hojeISO();
  const selecionadas = new Set();
  let linhas = [];
  let total = 0;
  let versao = 0;
  let pausa = null;

  const raiz = el('div', { class: 'lancamentos' });
  const busca = el('input', {
    type: 'search', name: 'busca', class: 'entrada lancamentos__busca-campo', value: filtro.busca,
    placeholder: tr('Buscar lançamentos', 'Search transactions'), 'aria-label': tr('Buscar por descrição ou por quem recebeu', 'Search by description or payee'), autocomplete: 'off', enterkeyhint: 'search',
  });
  const botaoFiltros = el('button', { type: 'button', class: 'acao acao--secundaria lancamentos__filtros', 'aria-haspopup': 'dialog' });
  const ativos = el('div', { class: 'lancamentos__ativos' });
  const totais = el('div', { class: 'lancamentos__totais-area' });
  const ordem = el('div', { class: 'lancamentos__ordem', role: 'group', 'aria-label': tr('Ordenar por', 'Sort by') });
  const lista = el('div', { class: 'lancamentos__lista' });
  const rodape = el('div', { class: 'lancamentos__rodape' });
  const lote = el('div', { class: 'lancamentos__lote', role: 'region', 'aria-label': tr('Ações nos selecionados', 'Actions for selected transactions'), hidden: true });

  raiz.append(
    el('div', { class: 'lancamentos__topo' }, [el('h1', { class: 'lancamentos__titulo', texto: tr('Extrato', 'Activity') })]),
    abasDeLancamentos('tudo', { pendentes: estado.pendentesConferir }),
    el('div', { class: 'lancamentos__busca' }, [el('div', { class: 'lancamentos__busca-caixa' }, [icone('lupa', { tamanho: 20 }), busca]), botaoFiltros]),
    ativos, totais, ordem, lote, lista, rodape,
  );

  busca.addEventListener('input', () => {
    clearTimeout(pausa);
    pausa = setTimeout(() => {
      if (!raiz.isConnected) return;
      filtro = { ...filtro, busca: busca.value };
      carregar();
    }, PAUSA_DA_BUSCA);
  });
  botaoFiltros.addEventListener('click', () => abrirFiltros(filtro, (novo) => { filtro = novo; carregar(); }));

  /** Qual controle tinha o foco antes de redesenhar, para devolvê-lo ao equivalente novo. */
  function focoAtual() {
    const a = document.activeElement;
    if (!a || !raiz.contains(a)) return null;
    if (a.dataset.ordem) return { tipo: 'ordem', valor: a.dataset.ordem };
    if (a.classList.contains('lancamentos__direcao')) return { tipo: 'direcao' };
    if (a.classList.contains('lancamentos__ativo')) return { tipo: 'pilula', indice: [...ativos.children].indexOf(a) };
    return null;
  }
  function devolverFoco(f) {
    if (!f) return;
    if (f.tipo === 'ordem') ordem.querySelector(`[data-ordem="${f.valor}"]`)?.focus();
    if (f.tipo === 'direcao') ordem.querySelector('.lancamentos__direcao')?.focus();
    if (f.tipo === 'pilula') (ativos.children[Math.min(f.indice, ativos.children.length - 1)] ?? busca).focus();
  }

  function desenharControles() {
    const foco = focoAtual();
    const pilulas = filtrosAtivos(filtro, { contas: estado.contas, categorias: estado.categorias });
    botaoFiltros.replaceChildren(icone('filtro', { tamanho: 18 }), pilulas.length ? tr('Filtros ({n})', 'Filters ({n})', { n: F.inteiro(pilulas.length) }) : tr('Filtros', 'Filters'));
    ativos.replaceChildren(...pilulas.map((p) => el('button', {
      type: 'button', class: 'lancamentos__ativo', 'aria-label': tr('Remover filtro {rotulo}', 'Remove filter {rotulo}', { rotulo: p.rotulo }),
      onclick: () => {
        const sem = { ...filtro };
        if (p.chave === 'periodo') { sem.de = ''; sem.ate = ''; } else sem[p.chave] = FILTRO_PADRAO[p.chave];
        filtro = sem;
        carregar();
      },
    }, [el('span', { texto: p.rotulo }), el('span', { class: 'lancamentos__ativo-x', 'aria-hidden': 'true', texto: '×' })])));
    ordem.replaceChildren(
      el('span', { class: 'lancamentos__ordem-rotulo', texto: tr('Ordenar por', 'Sort by') }),
      ...ORDENACOES.map((o) => el('button', {
        type: 'button', class: 'lancamentos__ordem-opcao', dados: { ordem: o.chave }, texto: o.rotulo,
        'aria-pressed': String(filtro.ordenar_por === o.chave),
        onclick: () => { if (filtro.ordenar_por === o.chave) return; filtro = { ...filtro, ordenar_por: o.chave, ordem: 'desc' }; carregar(); },
      })),
      el('button', {
        type: 'button', class: 'lancamentos__direcao',
        'aria-label': filtro.ordem === 'asc' ? tr('Ordem crescente. Inverter', 'Ascending order. Reverse') : tr('Ordem decrescente. Inverter', 'Descending order. Reverse'),
        onclick: () => { filtro = { ...filtro, ordem: filtro.ordem === 'asc' ? 'desc' : 'asc' }; carregar(); },
      }, [icone(filtro.ordem === 'asc' ? 'seta_cima' : 'seta_baixo', { tamanho: 18 }), filtro.ordem === 'asc' ? tr('Crescente', 'Ascending') : tr('Decrescente', 'Descending')]),
    );
    devolverFoco(foco);
  }

  function desenharTotais(t = {}) {
    const moeda = contaPorId(filtro.conta_id)?.moeda ?? 'BRL';
    const numero = (rotulo, centavos, classe = '') => el('div', { class: 'lancamentos__total' }, [
      el('dt', { texto: rotulo }), el('dd', { class: `num ${classe}`.trim(), texto: F.moeda(centavos, moeda) }),
    ]);
    const qtd = Number(t.quantidade ?? total ?? 0);
    totais.replaceChildren(cartao([
      el('dl', { class: 'lancamentos__numeros' }, [
        numero(tr('Entrou', 'Money in'), Number(t.entradas ?? 0), 'valor-entrada'),
        numero(tr('Saiu', 'Money out'), Math.abs(Number(t.saidas ?? 0))),
        numero(tr('Resultado', 'Net cash flow'), Number(t.resultado ?? 0)),
      ]),
      el('p', { class: 'texto-suave lancamentos__nota', texto: tr(qtd === 1 ? '{quantidade} lançamento com este filtro.' : '{quantidade} lançamentos com este filtro.', qtd === 1 ? '{quantidade} transaction matches this filter.' : '{quantidade} transactions match this filter.', { quantidade: F.inteiro(qtd) }) + ' ' + tr('Transferências e pagamentos de fatura ficam fora destes totais.', 'These totals exclude transfers and card payments.') }),
    ], { classe: 'lancamentos__totais' }));
  }

  function aoMarcar(id, marcado) {
    if (marcado) selecionadas.add(id); else selecionadas.delete(id);
    desenharLote();
  }

  function desenharLote() {
    lote.hidden = selecionadas.size === 0;
    if (lote.hidden) { lote.replaceChildren(); return; }
    const n = selecionadas.size;
    const depois = () => carregar();
    lote.replaceChildren(
      el('strong', { class: 'lancamentos__lote-texto', texto: tr(n === 1 ? '{quantidade} selecionado' : '{quantidade} selecionados', '{quantidade} selected', { quantidade: F.inteiro(n) }) }),
      botaoAcao(tr('Categorizar', 'Categorize'), () => loteCategorizar(depois, selecionadas), { secundario: true }),
      botaoAcao(tr('Marcar como conferidos', 'Mark as reconciled'), () => loteMudar({ conciliado: 1 }, depois, selecionadas), { secundario: true }),
      botaoAcao(tr('Desmarcar conferidos', 'Mark as unreconciled'), () => loteMudar({ conciliado: 0 }, depois, selecionadas), { secundario: true }),
      botaoAcao(tr('Limpar seleção', 'Clear selection'), () => {
        selecionadas.clear();
        for (const c of lista.querySelectorAll('.lanc-item__marcar')) c.checked = false;
        desenharLote();
        lista.querySelector('.lanc-item__marcar')?.focus();
      }, { secundario: true }),
    );
  }

  function desenharLista({ focarId = null } = {}) {
    if (total === 0) {
      const comFiltro = filtrosAtivos(filtro, { contas: estado.contas, categorias: estado.categorias }).length > 0 || Boolean(filtro.busca);
      const semConta = !estado.contas.some((c) => !c.arquivada);
      const primeiroPasso = semConta ? tr('Criar uma conta', 'Add an account') : tr('Lançar um gasto', 'Add an expense');
      const aoLancar = () => semConta ? formularioConta(null) : abrirLancamento();
      const limpar = () => {
        filtro = { ...FILTRO_PADRAO, ordenar_por: filtro.ordenar_por, ordem: filtro.ordem };
        busca.focus();
        void carregar();
      };
      lista.replaceChildren(cartao(vazio({
        titulo: comFiltro ? tr('Nada com estes filtros', 'No matching transactions') : tr('Nenhum lançamento ainda', 'No transactions yet'),
        texto: comFiltro
          ? tr('Tire um filtro ou mude a busca para ver mais lançamentos.', 'Remove a filter or change your search to see more transactions.')
          : semConta ? tr('Crie uma conta para começar a ver o que entra e sai do seu bolso.', 'Add an account to start tracking your income and expenses.')
            : tr('Aqui aparece tudo o que entrou e saiu, agrupado por dia.', 'Your inflows and outflows appear here, grouped by day.'),
        acao: el('button', { type: 'button', class: 'acao', texto: comFiltro ? tr('Limpar busca e filtros', 'Clear search and filters') : primeiroPasso,
          onclick: comFiltro ? limpar : aoLancar }),
      })));
      rodape.replaceChildren();
      return;
    }
    const porData = ['data', 'data_caixa'].includes(filtro.ordenar_por);
    const grupos = agruparPorDia(linhas, { regime, hojeISO: hoje, porData });
    lista.replaceChildren(...grupos.map((g) => el('section', { class: 'lancamentos__dia', 'aria-label': g.rotulo ?? tr('Lançamentos', 'Transactions') }, [
      g.rotulo ? el('h3', { class: 'lancamentos__dia-titulo', texto: g.rotulo }) : null,
      el('ul', { class: 'lancamentos__itens' }, g.itens.map((t) => itemDaLista(t, { comData: !porData, regime, selecionadas, aoMarcar }))),
    ])));
    const faltam = total - linhas.length;
    rodape.replaceChildren(...[
      el('p', { class: 'texto-suave', texto: `Mostrando ${linhas.length} de ${total}.` }),
      faltam > 0 ? botaoAcao(tr('Carregar mais', 'Load more'), carregarMais, { secundario: true }) : null,
    ].filter(Boolean));
    if (focarId !== null) lista.querySelector(`.lanc-item[data-id="${focarId}"]`)?.focus();
  }

  function falha(e, tentar) {
    lista.replaceChildren(cartao([
      el('p', { role: 'alert', texto: tr('Não deu para carregar os lançamentos: {erro}', 'Could not load transactions: {erro}', { erro: e.message }) }),
      el('button', { type: 'button', class: 'acao', texto: tr('Tentar de novo', 'Try again'), onclick: tentar }),
    ]));
    rodape.replaceChildren();
  }

  async function carregar() {
    const minha = ++versao;
    desenharControles();
    if (busca.value !== filtro.busca) busca.value = filtro.busca;
    lista.setAttribute('aria-busy', 'true');
    try {
      const r = await api('/api/transacoes', { query: consultaDoFiltro(filtro, { regime, limite: PAGINA, deslocamento: 0 }) });
      if (minha !== versao) return;
      linhas = r.linhas ?? [];
      total = Number(r.total ?? linhas.length);
      selecionadas.clear();
      desenharLote();
      desenharTotais(r.totais);
      desenharLista();
    } catch (e) {
      if (minha !== versao) return;
      falha(e, carregar);
    } finally {
      if (minha === versao) lista.removeAttribute('aria-busy');
    }
  }

  async function carregarMais() {
    const minha = versao;
    const deslocamento = linhas.length;
    lista.setAttribute('aria-busy', 'true');
    try {
      const r = await api('/api/transacoes', { query: consultaDoFiltro(filtro, { regime, limite: PAGINA, deslocamento }) });
      if (minha !== versao || deslocamento !== linhas.length) return;
      const ids = new Set(linhas.map((t) => t.transacao_id));
      const novas = (r.linhas ?? []).filter((t) => !ids.has(t.transacao_id));
      linhas = linhas.concat(novas);
      total = Number(r.total ?? total);
      desenharLista({ focarId: novas[0]?.transacao_id ?? null });
    } finally {
      if (minha === versao) lista.removeAttribute('aria-busy');
    }
  }

  await carregar();
  return raiz;
}
