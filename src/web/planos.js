import { aviso, barra, el, icone } from './componentes.js';
import { cartao, selo, siglaDe } from './pecas.js';
import { brl, data, hojeISO, mesExtenso } from './formato.js';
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
    corpo.replaceChildren(el('p', { role: 'status', class: 'texto-suave', texto: 'Carregando…' }));
    try {
      corpo.replaceChildren(await carregar());
    } catch {
      corpo.replaceChildren(cartao([
        el('p', { role: 'status', texto: 'Esta seção não carregou.' }),
        acao('Tentar de novo', () => {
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

const cifra = (valor) => el('strong', { class: 'num', texto: brl(valor) });

/** O mês num cartão azul: quanto ainda dá para gastar, com a barra do todo. */
function resumoDoMes(situacao) {
  const orcado = Number(situacao.total_orcado_centavos ?? 0);
  const gasto = Number(situacao.total_gasto_centavos ?? 0);
  const restante = Number(situacao.total_restante_centavos ?? orcado - gasto);
  const fracao = orcado > 0 ? Math.max(0, Math.min(1, gasto / orcado)) : Number(gasto > 0);
  const pct = orcado > 0 ? Math.round((gasto / orcado) * 100) : 0;
  const dias = Number(situacao.dias_restantes);
  const passou = restante < 0;
  return el('div', { class: `planos__resumo${passou ? ' planos__resumo--passou' : ''}` }, [
    el('p', { class: 'planos__resumo-rotulo', texto: passou ? 'Você passou do planejado em' : 'Ainda dá para gastar' }),
    el('p', { class: 'planos__resumo-valor num ocultavel', texto: brl(Math.abs(restante)) }),
    barra(fracao, { classe: 'planos__resumo-barra', rotulo: `${brl(gasto)} gastos de ${brl(orcado)} planejados` }),
    el('dl', { class: 'planos__resumo-numeros' }, [
      el('div', {}, [el('dt', { texto: 'Gasto' }), el('dd', { class: 'num ocultavel', texto: brl(gasto) })]),
      el('div', {}, [el('dt', { texto: 'Planejado' }), el('dd', { class: 'num ocultavel', texto: brl(orcado) })]),
      el('div', {}, [el('dt', { texto: 'Usado' }), el('dd', { class: 'num', texto: `${pct}%` })]),
    ]),
    Number.isFinite(dias) && dias > 0
      ? el('p', { class: 'planos__resumo-dias', texto: dias === 1 ? 'Falta 1 dia para o mês acabar' : `Faltam ${dias} dias para o mês acabar` })
      : null,
  ]);
}

function cartaoOrcamento(item, mes, editar) {
  const { fracao, estouro } = progressoOrcamento(item);
  const nome = item.categoria_nome;
  const { gasto_centavos: gasto, disponivel_centavos: disponivel, orcado_centavos: orcado } = item;
  const botaoEditar = acao('Editar', () => editar(item, mes), true);
  botaoEditar.setAttribute('aria-label', `Editar orçamento de ${nome}`);
  const pct = disponivel > 0 ? Math.round((gasto / disponivel) * 100) : 0;
  return cartao([
    el('div', { class: 'planos__orcamento-topo' }, [
      el('span', { class: 'planos__sigla', 'aria-hidden': 'true', texto: siglaDe(nome ?? '') }),
      el('div', { class: 'planos__orcamento-nome' }, [
        item.categoria_pai_nome ? el('p', { class: 'texto-suave planos__categoria-pai', texto: item.categoria_pai_nome }) : null,
        el('h3', { texto: nome }),
      ]),
      el('span', { class: `planos__pct${estouro ? ' planos__pct--estouro' : ''}`, texto: `${pct}%` }),
    ]),
    el('dl', { class: 'planos__valores' }, [
      el('div', {}, [el('dt', { texto: 'Gasto' }), el('dd', {}, [cifra(gasto)])]),
      el('div', {}, [el('dt', { texto: 'Planejado' }), el('dd', {}, [cifra(orcado)])]),
      disponivel !== orcado
        ? el('div', {}, [el('dt', { texto: 'Com saldo acumulado' }), el('dd', {}, [cifra(disponivel)])])
        : null,
    ]),
    barra(fracao, {
      classe: estouro ? 'planos__barra planos__barra--estouro' : 'planos__barra',
      rotulo: `${brl(gasto)} gastos de ${brl(disponivel)} disponíveis`,
    }),
    estouro ? el('div', { class: 'planos__estouro' }, [selo(`Passou ${brl(estouro)}`, { tom: 'alerta' })]) : null,
    el('div', { class: 'planos__acoes' }, [
      botaoEditar,
      link('Ver gastos', `#/transacoes/categoria/${item.categoria_id}`),
    ]),
  ], { classe: 'planos__orcamento' });
}

function linhaDetalhe({ nome, subtitulo, nota, valor, rotuloValor, abrir }) {
  const botao = el('button', { type: 'button', class: 'planos__linha', onclick: async () => {
    if (botao.hasAttribute('aria-busy')) return;
    botao.setAttribute('aria-busy', 'true');
    try {
      await abrir(() => botao.isConnected && !document.querySelector('#conteudo[aria-busy]'));
    } catch {
      if (botao.isConnected) aviso('O detalhe não carregou. Tente de novo.', 'erro');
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
      cifra(valor),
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

function painelRecorrencias({ itens, total }, abrirAssinatura) {
  if (!itens.length) return mensagem('Nenhuma conta fixa ou assinatura', 'Cadastre uma cobrança recorrente para acompanhar os vencimentos.');
  return cartao([
    el('div', { class: 'planos__total planos__total--destaque' }, [
      el('span', { texto: 'Total do mês' }), cifra(total),
    ]),
    el('p', { class: 'texto-suave planos__nota', texto: 'Inclui as cobranças registradas e as que ainda estão previstas.' }),
    el('ul', { class: 'planos__lista' }, itens.map((item) => {
      const { assinatura, vencimento, valorMes, vinculado, previsaoSemData, dataAgrupada } = item;
      const semanalAgrupada = dataAgrupada || (assinatura.periodicidade === 'semanal' && previsaoSemData);
      const rotuloData = semanalAgrupada ? 'Data de referência na projeção' : 'Próx. vencimento';
      const semData = assinatura.ativa === 1 ? 'Sem data futura na previsão' : 'Recorrência inativa';
      const temValorNoMes = valorMes !== 0 || vinculado;
      return linhaDetalhe({
        nome: assinatura.nome,
        subtitulo: vencimento ? `${rotuloData}: ${data(vencimento)}` : semData,
        nota: semanalAgrupada ? 'A projeção agrupa as cobranças semanais.'
          : previsaoSemData ? 'Há cobrança deste mês sem confirmação.' : null,
        valor: temValorNoMes ? valorMes : Math.abs(assinatura.valor_centavos),
        rotuloValor: temValorNoMes ? 'no mês' : 'por cobrança',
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

function painelParcelas(grupos, abrirParcelamento, primeiraParcela) {
  const faturas = link('Ver faturas', '#/faturas');
  if (!grupos.length) {
    return mensagem('Nenhuma parcela a vencer', 'As próximas parcelas aparecem aqui quando você registra uma compra parcelada.',
      el('div', { class: 'planos__acoes' }, [primeiraParcela, faturas]));
  }
  return cartao([
    ...grupos.map(({ mes, total, itens }) => el('div', { class: 'planos__mes' }, [
      el('div', { class: 'planos__total planos__total--mes' }, [el('h3', { texto: mesExtenso(mes) }), el('span', { class: 'planos__chip' }, [cifra(total)])]),
      el('ul', { class: 'planos__lista' }, itens.map((p) => linhaDetalhe({
        nome: p.descricao,
        subtitulo: `Parcela ${p.parcela_numero}/${p.parcela_total} · ${data(p.data)}`,
        valor: p.valor,
        abrir: (visivel) => abrirParcelamento(p.id, visivel),
      }))),
    ])),
    faturas,
  ], { classe: 'planos__painel' });
}

export function renderPlanos({ api, regime, editarOrcamento, editarAssinatura, abrirAssinatura, abrirParcelamento, primeiraParcela }) {
  const hoje = hojeISO();
  const mes = hoje.slice(0, 7);
  return el('div', { class: 'planos' }, [
    el('header', { class: 'planos__cabecalho' }, [
      el('h1', { texto: 'Planejar' }),
      el('p', { class: 'planos__mes-atual' }, [icone('orcamentos', { tamanho: 16 }), el('span', { texto: mesExtenso(mes) })]),
    ]),
    el('div', { class: 'planos__grade' }, [
      grupo('planos-orcamento', 'Orçamento do mês', async () => {
        const { situacao } = await api('/api/orcamentos', { query: { mes, regime } });
        if (!situacao.itens.length) return mensagem('Nenhum orçamento neste mês', 'Defina quanto você quer gastar em cada categoria.');
        return el('div', { class: 'planos__coluna' }, [
          resumoDoMes(situacao),
          ...situacao.itens.map((item) => cartaoOrcamento(item, mes, editarOrcamento)),
        ]);
      }, { acaoPrincipal: acao('Definir orçamento', () => editarOrcamento(null, mes)) }),
      el('div', { class: 'planos__coluna' }, [
        grupo('planos-recorrencias', 'Contas fixas e assinaturas', async () =>
          painelRecorrencias(await carregarRecorrencias(api, hoje), abrirAssinatura),
        { acaoPrincipal: acao('Cadastrar conta fixa ou assinatura', editarAssinatura, true) }),
        grupo('planos-parcelas', 'Parcelas a vencer', async () =>
          painelParcelas(await carregarParcelas(api, hoje), abrirParcelamento,
            acao(primeiraParcela.rotulo, primeiraParcela.abrir))),
      ]),
    ]),
  ]);
}
