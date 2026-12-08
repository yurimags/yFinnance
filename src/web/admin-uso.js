import { baixarArquivo, botao, campo, el, graficoDeBarras, pill, secao, selecao, tabela, texto } from './componentes.js';

const PADRAO = { dias: 30, busca: '', atividade: 'todas', telegram: 'todos', ordem: 'atividade' };
const NUMERO = new Intl.NumberFormat('pt-BR');
const QUANDO = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short',
});
const DATA = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' });
const emailDe = (item) => item.email ?? 'Titular sem e-mail disponível';
const dataDe = (iso) => DATA.format(new Date(iso.length === 10 ? iso + 'T12:00:00Z' : iso));
const curta = (iso) => iso.slice(8, 10) + '/' + iso.slice(5, 7);

function resumoNumerico(totais) {
  const vinculadas = totais.telegram_indisponivel === totais.contas && totais.contas > 0 ? null : totais.telegram_vinculado;
  const numeros = [
    ['Logins', totais.logins, 'Novas sessões no período'],
    ['Contas ativas', totais.contas_com_login, 'Com pelo menos um login no período'],
    ['Contas no relatório', totais.contas, 'Correspondem aos filtros aplicados'],
    ['Telegram vinculado', vinculadas, 'Vínculos registrados com o bot deste ambiente'],
  ];
  return el('dl', { class: 'uso-kpis', 'aria-label': 'Indicadores do período' }, numeros.map(([rotulo, valor, nota]) =>
    el('div', { class: 'uso-kpi' }, [
      el('dt', { texto: rotulo }),
      el('dd', { texto: valor === null ? '—' : NUMERO.format(valor) }),
      el('dd', { class: 'uso-kpi__nota', texto: nota }),
    ])));
}

function tendencia(serie) {
  const passo = Math.ceil((serie.length - 1) / 5);
  const pontos = serie.map(({ dia, logins, contas }, i) => ({
    acima: logins ?? 0,
    titulo: dataDe(dia),
    rotulo: i % passo === 0 || i === serie.length - 1 ? curta(dia) : '',
    dica: logins === null
      ? [{ rotulo: 'Coleta', valor: 'Histórico indisponível' }]
      : [{ rotulo: 'Logins', valor: NUMERO.format(logins) }, { rotulo: 'Contas ativas', valor: NUMERO.format(contas) }],
  }));
  const grafico = graficoDeBarras(pontos, { aria: 'Logins por dia' });
  grafico.querySelectorAll('.gb__coluna').forEach((coluna, i) => {
    if (serie[i].logins === null) coluna.classList.add('uso-dia--indisponivel');
    else if (serie[i].logins === 0) coluna.classList.add('uso-dia--zero');
  });
  const eixo = el('div', { class: 'uso-eixo', 'aria-hidden': 'true' }, [
    el('span', { texto: NUMERO.format(Math.max(1, ...pontos.map((p) => p.acima))) }),
    el('span', { texto: '0' }),
  ]);
  return secao('Logins por dia', [
    el('div', { class: 'uso-grafico' }, [eixo, grafico]),
    ...(serie.some((d) => d.logins === null)
      ? [el('p', { class: 'uso-nota', texto: 'A área listrada indica dias sem histórico disponível.' })] : []),
  ], { nota: 'Novas sessões dos titulares no horário de São Paulo.' });
}

function composicao(totais) {
  const grupos = [
    ['Vinculado', totais.telegram_vinculado, 'vinculado'],
    ['Sem vínculo', totais.telegram_sem_vinculo, 'sem'],
    ['Indisponível', totais.telegram_indisponivel, 'indisponivel'],
  ];
  const faixa = el('div', { class: 'uso-composicao', 'aria-hidden': 'true' }, grupos
    .filter(([, qtd]) => qtd > 0)
    .map(([, qtd, classe]) => el('span', { class: 'uso-amostra uso-amostra--' + classe, estilo: { flexGrow: String(qtd) } })));
  const legenda = el('ul', { class: 'uso-legenda', 'aria-label': 'Contas por estado de vínculo' }, grupos.map(([rotulo, qtd, classe]) =>
    el('li', {}, [
      el('span', { class: 'uso-amostra uso-amostra--' + classe, 'aria-hidden': 'true' }),
      el('span', { texto: rotulo }),
      el('strong', { texto: NUMERO.format(qtd) }),
    ])));
  return secao('Vínculo com Telegram', totais.contas
    ? [faixa, legenda] : el('p', { class: 'uso-nota', texto: 'Nenhuma conta corresponde aos filtros.' }),
  { nota: 'Situação atual do vínculo registrado, por conta no relatório.' });
}

export function montarUso({ pedir, abrirConta, ativo }) {
  const periodo = selecao('dias', [7, 14, 30].map((dias) => ({ valor: String(dias), rotulo: dias + ' dias' })), '30');
  const busca = texto('busca', '', { type: 'search', autocomplete: 'off', maxlength: 254, placeholder: 'exemplo@dominio.com' });
  const atividade = selecao('atividade', [
    { valor: 'todas', rotulo: 'Todas' },
    { valor: 'com_login', rotulo: 'Com login' },
    { valor: 'sem_login', rotulo: 'Sem login' },
  ], 'todas');
  const telegram = selecao('telegram', [
    { valor: 'todos', rotulo: 'Todos' },
    { valor: 'vinculado', rotulo: 'Vinculado' },
    { valor: 'sem_vinculo', rotulo: 'Sem vínculo' },
    { valor: 'indisponivel', rotulo: 'Indisponível' },
  ], 'todos');
  const ordem = selecao('ordem', [
    { valor: 'atividade', rotulo: 'Mais logins' },
    { valor: 'recente', rotulo: 'Login mais recente no período' },
    { valor: 'email', rotulo: 'E-mail de A a Z' },
  ], 'atividade');
  const intervalo = el('p', { class: 'uso-intervalo' });
  const cobertura = el('p', { class: 'uso-cobertura' });
  const avisoFiltro = el('p', { class: 'uso-nota', role: 'status' });
  const graficos = el('div', { class: 'uso-graficos' });
  const analise = el('div', { class: 'uso-analise' });
  const geral = el('div');
  const pagina = el('div', { tabindex: '-1', 'aria-label': 'Relatório de atividade' });
  const estado = el('p', { class: 'uso-nota', role: 'status' });
  let filtros = { ...PADRAO };
  let cursores = ['0'];
  let requisicao = 0;
  let carregando = false;

  const consulta = (modo, selecaoAtual, depois = '0') => pedir('/api/admin/uso/consulta', {
    metodo: 'POST', corpo: { ...selecaoAtual, modo, depois },
  });
  const conta = {
    titulo: 'E-mail do titular',
    render: (reg) => el('button', {
      type: 'button', class: 'uso-email', texto: emailDe(reg), onclick: () => abrirConta(reg.tenant),
    }),
  };
  const colunas = [
    conta,
    { titulo: 'Logins no período', chave: 'logins', num: true },
    { titulo: 'Último login observado', render: (r) => r.ultimo_login_em ? QUANDO.format(new Date(r.ultimo_login_em))
      : r.ultimo_acesso_legado_em ? 'Acesso legado em ' + QUANDO.format(new Date(r.ultimo_acesso_legado_em)) : 'Sem registro' },
    { titulo: 'Lançamentos no livro', num: true, render: (r) => r.lancamentos ?? 'Indisponível' },
    { titulo: 'Telegram', render: (r) => r.telegram_vinculado === null ? pill('Indisponível')
      : r.telegram_vinculado ? pill('Vinculado', 'info') : pill('Sem vínculo') },
  ];
  const exportar = botao('Baixar CSV de atividade', async () => {
    const atual = requisicao;
    exportar.disabled = true;
    estado.textContent = 'Preparando CSV…';
    try {
      const { csv } = await consulta('csv', filtros);
      if (!ativo() || atual !== requisicao) return;
      baixarArquivo('atividade-yfinnance.csv', new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
      estado.textContent = 'CSV de atividade baixado.';
    } catch (e) {
      if (ativo() && atual === requisicao) estado.textContent = e.message;
    } finally {
      if (ativo() && atual === requisicao) exportar.disabled = false;
    }
  }, { classe: 'botao--fantasma', desabilitado: true });

  const controles = el('fieldset', { class: 'uso-filtros' }, [
    el('legend', { texto: 'Filtros de uso' }),
    campo('Período', periodo), campo('Buscar por e-mail', busca),
    campo('Atividade', atividade), campo('Telegram', telegram),
    el('button', { type: 'submit', class: 'botao botao--forte', texto: 'Aplicar filtros' }),
  ]);
  const form = el('form', { onsubmit: (ev) => {
    ev.preventDefault();
    void carregar('painel', { ...filtros, dias: Number(periodo.value), busca: busca.value,
      atividade: atividade.value, telegram: telegram.value }, ['0']);
  } }, [controles, avisoFiltro]);
  const relatorio = secao('Relatório por conta', [
    el('div', { class: 'uso-opcoes-relatorio' }, [campo('Ordenar por', ordem), exportar]),
    el('p', { class: 'uso-nota', texto: 'Lançamentos são o total atual do livro da conta. O CSV inclui a atividade de todas as contas filtradas.' }),
    estado, pagina,
  ]);
  const elemento = el('div', { class: 'uso-painel' }, [
    el('header', { class: 'uso-cabecalho' }, [
      el('h1', { class: 'tela__titulo', texto: 'Uso da plataforma' }), intervalo, cobertura,
    ]),
    form, geral, graficos, relatorio, analise,
  ]);

  function mostrarResumo(r) {
    intervalo.textContent = dataDe(r.inicio) + ' a ' + dataDe(r.fim);
    const inicio = dataDe(r.coleta_iniciada_em ?? r.coleta_de);
    const historico = dataDe(r.coleta_de);
    cobertura.textContent = 'Coleta iniciada em ' + inicio + (inicio !== historico
      ? '. Histórico disponível desde ' + historico + '.' : '. Renovações de sessão ficam fora da contagem.');
    geral.replaceChildren(resumoNumerico(r.totais));
    graficos.replaceChildren(tendencia(r.serie), composicao(r.totais));
    analise.replaceChildren(
      secao('Contas mais ativas', tabela([
        conta, { titulo: 'Logins no período', chave: 'logins', num: true },
      ], r.ranking, { vazio: 'Nenhum login observado com estes filtros.' })),
      secao('Logins recentes', tabela([
        conta, { titulo: 'Data e hora', render: (a) => QUANDO.format(new Date(a.ocorrido_em)) },
      ], r.recentes, { vazio: 'Nenhum login observado com estes filtros.' })),
    );
  }

  function mostrarPagina(r) {
    pagina.replaceChildren(
      tabela(colunas, r.itens, { vazio: 'Nenhuma conta corresponde aos filtros.' }),
      el('div', { class: 'uso-paginacao' }, [
        botao('Anterior', () => carregar('pagina', filtros, cursores.slice(0, -1)), {
          classe: 'botao--fantasma', desabilitado: cursores.length === 1,
        }),
        botao('Próxima', () => carregar('pagina', filtros, [...cursores, r.proximo_cursor]), {
          classe: 'botao--fantasma', desabilitado: !r.proximo_cursor,
        }),
      ]),
    );
  }

  async function carregar(modo, selecionados, destino) {
    if (carregando) return;
    const atual = ++requisicao;
    carregando = controles.disabled = ordem.disabled = exportar.disabled = true;
    pagina.setAttribute('aria-busy', 'true');
    (modo === 'painel' ? avisoFiltro : estado).textContent = 'Carregando dados de uso…';
    try {
      const r = await consulta(modo, selecionados, destino.at(-1));
      if (!ativo() || atual !== requisicao) return;
      filtros = selecionados;
      cursores = destino;
      if (r.resumo) mostrarResumo(r.resumo);
      mostrarPagina(r);
      if (modo === 'pagina') pagina.focus();
      estado.textContent = 'Página ' + cursores.length;
      avisoFiltro.textContent = '';
    } catch (e) {
      if (ativo() && atual === requisicao) {
        (modo === 'painel' ? avisoFiltro : estado).textContent = e.message;
        ordem.value = filtros.ordem;
      }
    } finally {
      carregando = controles.disabled = ordem.disabled = false;
      exportar.disabled = !pagina.querySelector('tbody tr');
      pagina.setAttribute('aria-busy', 'false');
    }
  }

  ordem.addEventListener('change', () => { void carregar('pagina', { ...filtros, ordem: ordem.value }, ['0']); });
  return { elemento, iniciar: () => carregar('painel', filtros, cursores) };
}
