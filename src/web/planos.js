import { nomeCategoria, t as tr } from './idioma.js';
import { aviso, barra, el, icone } from './componentes.js';
import { cartao, formatarUsoOrcamento, indicadorOrcamento, selo, siglaDe } from './pecas.js';
import { brl, moeda, data, hojeISO, mesExtenso } from './formato.js';
import { parcelasPorMes, progressoOrcamento, recorrenciasDoMes } from './planos-dados.js';

const acao = (texto, onclick, secundario = false) => el('button', {
  type: 'button', texto, onclick, class: secundario ? 'acao acao--secundaria' : 'acao',
});
const link = (texto, href) => el('a', { class: 'planos__link', texto, href });

function grupo(id, titulo, carregar, { acaoPrincipal = null } = {}) {
  const cabecalho = el('h2', { id, texto: titulo, tabindex: -1 });
  const corpo = el('div', { class: 'planos__corpo' });
  const buscar = async () => {
    corpo.setAttribute('aria-busy', 'true');
    corpo.replaceChildren(el('p', { role: 'status', class: 'texto-suave', texto: tr('Carregando…', 'Loading…') }));
    try {
      corpo.replaceChildren(await carregar());
    } catch {
      corpo.replaceChildren(cartao([
        el('p', { role: 'status', texto: tr('Esta seção não carregou.', 'This section failed to load.') }),
        acao(tr('Tentar de novo', 'Try again'), () => {
          cabecalho.focus();
          void buscar();
        }, true),
      ], { classe: 'planos__mensagem' }));
    } finally {
      corpo.removeAttribute('aria-busy');
    }
  };
  void buscar();
  return el('section', { 'aria-labelledby': id }, [
    el('div', { class: 'planos__secao-topo' }, [cabecalho, acaoPrincipal]),
    corpo,
  ]);
}

function mensagem(titulo, descricao, ...acoes) {
  return cartao([
    el('h3', { texto: titulo }),
    el('p', { class: 'texto-suave', texto: descricao }),
    ...acoes,
  ], { classe: 'planos__mensagem' });
}

const cifra = (valor, codigo = 'BRL') => el('strong', { class: 'num', texto: moeda(valor, codigo) });

function cartaoOrcamento(item, mes, editar, categoriaPai) {
  const { fracao, estouro } = progressoOrcamento(item);
  const nome = nomeCategoria(item.categoria_id, item.categoria_nome);
  const { gasto_centavos: gasto, disponivel_centavos: disponivel, orcado_centavos: orcado } = item;
  const botaoEditar = acao(tr('Editar', 'Edit'), () => editar(item, mes), true);
  botaoEditar.setAttribute('aria-label', tr('Editar orçamento de {categoria}', 'Edit budget for {categoria}', { categoria: nome }));
  const pct = formatarUsoOrcamento(disponivel > 0 ? gasto / disponivel : 0);
  return cartao([
    el('div', { class: 'planos__orcamento-topo' }, [
      el('span', { class: 'planos__sigla', 'aria-hidden': 'true', texto: siglaDe(nome ?? '') }),
      el('div', { class: 'planos__orcamento-nome' }, [
        item.categoria_pai_nome ? el('p', { class: 'texto-suave planos__categoria-pai', texto: categoriaPai(item) }) : null,
        el('h3', { texto: nome }),
      ]),
      el('span', { class: `planos__pct${estouro ? ' planos__pct--estouro' : ''}`, texto: pct }),
    ]),
    el('dl', { class: 'planos__valores' }, [
      el('div', {}, [el('dt', { texto: tr('Gasto', 'Spent') }), el('dd', {}, [cifra(gasto)])]),
      el('div', {}, [el('dt', { texto: tr('Planejado', 'Planned') }), el('dd', {}, [cifra(orcado)])]),
      disponivel !== orcado
        ? el('div', {}, [el('dt', { texto: tr('Com saldo acumulado', 'Includes the previous balance') }), el('dd', {}, [cifra(disponivel)])])
        : null,
    ]),
    barra(fracao, {
      classe: estouro ? 'planos__barra planos__barra--estouro' : 'planos__barra',
      rotulo: tr('{gasto} gastos de {disponivel} disponíveis', '{gasto} spent out of {disponivel} available', { gasto: brl(gasto), disponivel: brl(disponivel) }),
    }),
    estouro ? el('div', { class: 'planos__estouro' }, [selo(tr('Passou {valor}', '{valor} over budget', { valor: brl(estouro) }), { tom: 'alerta' })]) : null,
    el('div', { class: 'planos__acoes' }, [
      botaoEditar,
      link(tr('Ver gastos', 'View spending'), `#/transacoes/categoria/${item.categoria_id}`),
    ]),
  ], { classe: 'planos__orcamento' });
}

function linhaDetalhe({ nome, subtitulo, nota, valor, moeda, rotuloValor, abrir }) {
  const botao = el('button', { type: 'button', class: 'planos__linha', onclick: async () => {
    if (botao.hasAttribute('aria-busy')) return;
    botao.setAttribute('aria-busy', 'true');
    try {
      await abrir(() => botao.isConnected && !document.querySelector('#conteudo[aria-busy]'));
    } catch {
      if (botao.isConnected) aviso(tr('O detalhe não carregou. Tente de novo.', 'Could not load details. Try again.'), 'erro');
    } finally {
      botao.removeAttribute('aria-busy');
    }
  } }, [
    el('span', { class: 'planos__sigla planos__sigla--linha', 'aria-hidden': 'true', texto: siglaDe(nome ?? '') }),
    el('span', { class: 'planos__linha-texto' }, [
      el('strong', { texto: nome }),
      el('span', { class: 'texto-suave', texto: subtitulo }),
      nota ? el('span', { class: 'texto-suave', texto: nota }) : null,
    ]),
    el('span', { class: 'planos__linha-valor' }, [
      cifra(valor, moeda),
      rotuloValor ? el('span', { class: 'texto-suave', texto: rotuloValor }) : null,
    ]),
  ]);
  return el('li', {}, [botao]);
}

async function carregarRecorrencias(api, hoje) {
  const { assinaturas } = await api('/api/assinaturas');
  const contas = [...new Set(assinaturas.filter((a) => a.tipo !== 'renda').map((a) => a.conta_id))];
  if (!contas.length) return { itens: [], total: 0 };

  const mes = hoje.slice(0, 7);
  const lerLancamentos = async () => {
    const linhas = [];
    let deslocamento = 0;
    for (;;) {
      const pagina = await api('/api/transacoes', {
        query: { de: mes + '-01', conta_id: contas, regime: 'competencia', ordem: 'asc', limite: 2000, deslocamento },
      });
      linhas.push(...pagina.linhas.filter((linha) => linha.assinatura_id != null));
      deslocamento += pagina.linhas.length;
      if (deslocamento >= pagina.total || pagina.linhas.length === 0) return linhas;
    }
  };
  const [{ projecoes }, linhas] = await Promise.all([
    api('/api/assinaturas/projecao', { query: { meses: 13 } }),
    lerLancamentos(),
  ]);
  return recorrenciasDoMes(assinaturas, projecoes, linhas, hoje);
}

function painelRecorrencias({ itens }, abrirAssinatura, moedaDaConta) {
  if (!itens.length) return mensagem(tr('Nenhuma conta fixa ou assinatura', 'No recurring bills or subscriptions'), tr('Cadastre uma cobrança recorrente para acompanhar os vencimentos.', 'Add a recurring charge to track upcoming due dates.'));
  const totais = new Map();
  for (const item of itens) {
    const moeda = moedaDaConta(item.assinatura.conta_id);
    totais.set(moeda, (totais.get(moeda) ?? 0) + item.valorMes);
  }
  return cartao([
    ...[...totais].map(([moeda, total]) => el('div', { class: 'planos__total planos__total--destaque' }, [
      el('span', { texto: tr('Total do mês', 'Monthly total') }), cifra(total, moeda),
    ])),
    el('p', { class: 'texto-suave planos__nota', texto: tr('Inclui as cobranças registradas e as que ainda estão previstas.', 'Includes recorded and expected charges.') }),
    el('ul', { class: 'planos__lista' }, itens.map((item) => {
      const { assinatura, vencimento, valorMes, vinculado, previsaoSemData, dataAgrupada } = item;
      const semanalAgrupada = dataAgrupada || (assinatura.periodicidade === 'semanal' && previsaoSemData);
      const rotuloData = semanalAgrupada ? tr('Data de referência na projeção', 'Forecast reference date') : tr('Próx. vencimento', 'Next due date');
      const semData = assinatura.ativa === 1 ? tr('Sem data futura na previsão', 'No upcoming date in the forecast') : tr('Recorrência inativa', 'Inactive recurring charge');
      const temValorNoMes = valorMes !== 0 || vinculado;
      return linhaDetalhe({
        nome: assinatura.nome,
        subtitulo: vencimento ? `${rotuloData}: ${data(vencimento)}` : semData,
        nota: semanalAgrupada ? tr('A projeção agrupa as cobranças semanais.', 'Weekly charges are grouped in the forecast.')
          : previsaoSemData ? tr('Há cobrança deste mês sem confirmação.', 'A charge this month is awaiting confirmation.') : null,
        moeda: moedaDaConta(assinatura.conta_id),
        valor: temValorNoMes ? valorMes : Math.abs(assinatura.valor_centavos),
        rotuloValor: temValorNoMes ? tr('no mês', 'this month') : tr('por cobrança', 'per charge'),
        abrir: (visivel) => abrirAssinatura(assinatura.assinatura_id, visivel),
      });
    })),
  ], { classe: 'planos__painel' });
}

async function carregarParcelas(api, hoje) {
  const { parcelamentos } = await api('/api/parcelamentos');
  const ativos = parcelamentos.filter((p) => p.parcelas_futuras > 0);
  const detalhes = [];
  for (let i = 0; i < ativos.length; i += 4) {
    const lote = ativos.slice(i, i + 4);
    const respostas = await Promise.all(lote.map((p) => api(`/api/parcelamentos/${p.parcelamento_id}`)));
    detalhes.push(...respostas);
  }
  return parcelasPorMes(detalhes, hoje);
}

function painelParcelas(grupos, abrirParcelamento, primeiraParcela, moedaDaConta) {
  const faturas = link(tr('Ver faturas', 'View statements'), '#/faturas');
  if (!grupos.length) {
    return mensagem(tr('Nenhuma parcela a vencer', 'No upcoming installments'), tr('As próximas parcelas aparecem aqui quando você registra uma compra parcelada.', 'Upcoming installments appear here when you record a purchase in installments.'),
      el('div', { class: 'planos__acoes' }, [primeiraParcela, faturas]));
  }
  return cartao(grupos.map(({ mes, itens }) => {
    const totais = new Map();
    for (const parcela of itens) {
      const moeda = moedaDaConta(parcela.conta_id);
      totais.set(moeda, (totais.get(moeda) ?? 0) + parcela.valor);
    }
    return el('div', { class: 'planos__mes' }, [
      el('div', { class: 'planos__total planos__total--mes' }, [
        el('h3', { texto: mesExtenso(mes) }),
        ...[...totais].map(([moeda, total]) => el('span', { class: 'planos__chip' }, [cifra(total, moeda)])),
      ]),
      el('ul', { class: 'planos__lista' }, itens.map((p) => linhaDetalhe({
        nome: p.descricao,
        subtitulo: tr('Parcela {numero}/{total} · {data}', 'Installment {numero}/{total} · {data}', { numero: p.parcela_numero, total: p.parcela_total, data: data(p.data) }),
        valor: p.valor,
        moeda: moedaDaConta(p.conta_id),
        abrir: (visivel) => abrirParcelamento(p.id, visivel),
      }))),
    ]);
  }).concat(faturas), { classe: 'planos__painel' });
}

export function renderPlanos({ api, regime, editarOrcamento, editarAssinatura, abrirAssinatura, abrirParcelamento, primeiraParcela, categoriaPai = (item) => item.categoria_pai_nome, moedaDaConta = () => 'BRL' }) {
  const hoje = hojeISO();
  const mes = hoje.slice(0, 7);
  return el('div', { class: 'planos' }, [
    el('header', { class: 'planos__cabecalho' }, [
      el('h1', { texto: tr('Planejar', 'Plan') }),
      el('p', { class: 'planos__mes-atual' }, [icone('orcamentos', { tamanho: 16 }), el('span', { texto: mesExtenso(mes) })]),
    ]),
    el('div', { class: 'planos__grade' }, [
      grupo('planos-orcamento', tr('Orçamento do mês', 'Monthly budget'), async () => {
        const { situacao } = await api('/api/orcamentos', { query: { mes, regime } });
        if (!situacao.itens.length) return mensagem(tr('Nenhum orçamento neste mês', 'No budget this month'), tr('Defina quanto você quer gastar em cada categoria.', 'Set how much you want to spend in each category.'));
        return el('div', { class: 'planos__coluna' }, [
          indicadorOrcamento(situacao),
          ...situacao.itens.map((item) => cartaoOrcamento(item, mes, editarOrcamento, categoriaPai)),
        ]);
      }, { acaoPrincipal: acao(tr('Definir orçamento', 'Set budget'), () => editarOrcamento(null, mes)) }),
      el('div', { class: 'planos__coluna' }, [
        grupo('planos-recorrencias', tr('Contas fixas e assinaturas', 'Recurring bills and subscriptions'), async () =>
          painelRecorrencias(await carregarRecorrencias(api, hoje), abrirAssinatura, moedaDaConta),
        { acaoPrincipal: acao(tr('Cadastrar conta fixa ou assinatura', 'Add a recurring bill or subscription'), editarAssinatura, true) }),
        grupo('planos-parcelas', tr('Parcelas a vencer', 'Upcoming installments'), async () =>
          painelParcelas(await carregarParcelas(api, hoje), abrirParcelamento,
            acao(primeiraParcela.rotulo, primeiraParcela.abrir), moedaDaConta)),
      ]),
    ]),
  ]);
}
