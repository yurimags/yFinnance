import { baixarArquivo, botao, campo, el, graficoDeBarras, pill, secao, selecao, tabela, texto } from './componentes.js';
import { inteiro as numero } from './formato.js';
import { idiomaAtual, t } from './idioma.js';

const PADRAO = { dias: 30, busca: '', atividade: 'todas', telegram: 'todos', ordem: 'atividade' };
const FUSO = 'America/Sao_Paulo';
const formatadores = new Map();

function formatarData(iso, opcoes) {
  const locale = idiomaAtual();
  const chave = JSON.stringify([locale, opcoes]);
  if (!formatadores.has(chave)) {
    formatadores.set(chave, new Intl.DateTimeFormat(locale, { timeZone: FUSO, ...opcoes }));
  }
  return formatadores.get(chave).format(new Date(iso.length === 10 ? iso + 'T12:00:00Z' : iso));
}

const quando = (iso) => formatarData(iso, { dateStyle: 'short', timeStyle: 'short' });
const emailDe = (item) => item.email ?? t('Titular sem e-mail disponível', 'Account holder email unavailable');
const dataDe = (iso) => formatarData(iso, { dateStyle: 'short' });
const curta = (iso) => formatarData(iso, { day: '2-digit', month: '2-digit' });

function resumoNumerico(totais) {
  const vinculadas = totais.telegram_indisponivel === totais.contas && totais.contas > 0 ? null : totais.telegram_vinculado;
  const numeros = [
    [t('Logins', 'Logins'), totais.logins, t('Novas sessões no período', 'New sessions during the period')],
    [t('Contas ativas', 'Active accounts'), totais.contas_com_login, t('Com pelo menos um login no período', 'At least one login during the period')],
    [t('Contas no relatório', 'Accounts in report'), totais.contas, t('Correspondem aos filtros aplicados', 'Match the selected filters')],
    [t('Telegram vinculado', 'Telegram connected'), vinculadas, t('Vínculos registrados com o bot deste ambiente', 'Connections to this environment’s bot')],
  ];
  return el('dl', { class: 'uso-kpis', 'aria-label': t('Indicadores do período', 'Period metrics') }, numeros.map(([rotulo, valor, nota]) =>
    el('div', { class: 'uso-kpi' }, [
      el('dt', { texto: rotulo }),
      el('dd', { texto: valor === null ? '—' : numero(valor) }),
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
      ? [{ rotulo: t('Coleta', 'Data collection'), valor: t('Histórico indisponível', 'History unavailable') }]
      : [{ rotulo: t('Logins', 'Logins'), valor: numero(logins) }, { rotulo: t('Contas ativas', 'Active accounts'), valor: numero(contas) }],
  }));
  const grafico = graficoDeBarras(pontos, { aria: t('Logins por dia', 'Daily logins') });
  grafico.querySelectorAll('.gb__coluna').forEach((coluna, i) => {
    if (serie[i].logins === null) coluna.classList.add('uso-dia--indisponivel');
    else if (serie[i].logins === 0) coluna.classList.add('uso-dia--zero');
  });
  const eixo = el('div', { class: 'uso-eixo', 'aria-hidden': 'true' }, [
    el('span', { texto: numero(Math.max(1, ...pontos.map((p) => p.acima))) }),
    el('span', { texto: '0' }),
  ]);
  return secao(t('Logins por dia', 'Daily logins'), [
    el('div', { class: 'uso-grafico' }, [eixo, grafico]),
    ...(serie.some((d) => d.logins === null)
      ? [el('p', { class: 'uso-nota', texto: t('A área listrada indica dias sem histórico disponível.', 'Striped areas identify days with no history available.') })] : []),
  ], { nota: t('Novas sessões dos titulares no horário de São Paulo.', 'New account holder sessions in São Paulo time.') });
}

function composicao(totais) {
  const grupos = [
    [t('Vinculado', 'Connected'), totais.telegram_vinculado, 'vinculado'],
    [t('Sem vínculo', 'Not connected'), totais.telegram_sem_vinculo, 'sem'],
    [t('Indisponível', 'Unavailable'), totais.telegram_indisponivel, 'indisponivel'],
  ];
  const faixa = el('div', { class: 'uso-composicao', 'aria-hidden': 'true' }, grupos
    .filter(([, qtd]) => qtd > 0)
    .map(([, qtd, classe]) => el('span', { class: 'uso-amostra uso-amostra--' + classe, estilo: { flexGrow: String(qtd) } })));
  const legenda = el('ul', { class: 'uso-legenda', 'aria-label': t('Contas por estado de vínculo', 'Accounts by connection status') }, grupos.map(([rotulo, qtd, classe]) =>
    el('li', {}, [
      el('span', { class: 'uso-amostra uso-amostra--' + classe, 'aria-hidden': 'true' }),
      el('span', { texto: rotulo }),
      el('strong', { texto: numero(qtd) }),
    ])));
  return secao(t('Vínculo com Telegram', 'Telegram connection'), totais.contas
    ? [faixa, legenda] : el('p', { class: 'uso-nota', texto: t('Nenhuma conta corresponde aos filtros.', 'No accounts match the filters.') }),
  { nota: t('Situação atual do vínculo registrado, por conta no relatório.', 'Current connection status for each account in the report.') });
}

export function montarUso({ pedir, abrirConta, ativo }) {
  const periodo = selecao('dias', [7, 14, 30].map((dias) => ({ valor: String(dias), rotulo: t('{dias} dias', '{dias} days', { dias }) })), '30');
  const busca = texto('busca', '', { type: 'search', autocomplete: 'off', maxlength: 254, placeholder: t('exemplo@dominio.com', 'example@domain.com') });
  const atividade = selecao('atividade', [
    { valor: 'todas', rotulo: t('Todas', 'All') },
    { valor: 'com_login', rotulo: t('Com login', 'With logins') },
    { valor: 'sem_login', rotulo: t('Sem login', 'Without logins') },
  ], 'todas');
  const telegram = selecao('telegram', [
    { valor: 'todos', rotulo: t('Todos', 'All') },
    { valor: 'vinculado', rotulo: t('Vinculado', 'Connected') },
    { valor: 'sem_vinculo', rotulo: t('Sem vínculo', 'Not connected') },
    { valor: 'indisponivel', rotulo: t('Indisponível', 'Unavailable') },
  ], 'todos');
  const ordem = selecao('ordem', [
    { valor: 'atividade', rotulo: t('Mais logins', 'Most logins') },
    { valor: 'recente', rotulo: t('Login mais recente no período', 'Most recent login during the period') },
    { valor: 'email', rotulo: t('E-mail de A a Z', 'Email A to Z') },
  ], 'atividade');
  const intervalo = el('p', { class: 'uso-intervalo' });
  const cobertura = el('p', { class: 'uso-cobertura' });
  const avisoFiltro = el('p', { class: 'uso-nota', role: 'status' });
  const graficos = el('div', { class: 'uso-graficos' });
  const analise = el('div', { class: 'uso-analise' });
  const geral = el('div');
  const pagina = el('div', { tabindex: '-1', 'aria-label': t('Relatório de atividade', 'Activity report') });
  const estado = el('p', { class: 'uso-nota', role: 'status' });
  let filtros = { ...PADRAO };
  let cursores = ['0'];
  let requisicao = 0;
  let carregando = false;

  const consulta = (modo, selecaoAtual, depois = '0') => pedir('/api/admin/uso/consulta', {
    metodo: 'POST', corpo: { ...selecaoAtual, modo, depois, ...(modo === 'csv' && { idioma: idiomaAtual() }) },
  });
  const conta = {
    titulo: t('E-mail do titular', 'Account holder email'),
    render: (reg) => el('button', {
      type: 'button', class: 'uso-email', texto: emailDe(reg), onclick: () => abrirConta(reg.tenant),
    }),
  };
  const colunas = [
    conta,
    { titulo: t('Logins no período', 'Logins during the period'), render: (r) => numero(r.logins), num: true },
    { titulo: t('Último login observado', 'Last observed login'), render: (r) => r.ultimo_login_em ? quando(r.ultimo_login_em)
      : r.ultimo_acesso_legado_em ? t('Acesso legado em {data}', 'Legacy access on {data}', { data: quando(r.ultimo_acesso_legado_em) }) : t('Sem registro', 'No record') },
    { titulo: t('Lançamentos no livro', 'Ledger entries'), num: true, render: (r) => r.lancamentos == null ? t('Indisponível', 'Unavailable') : numero(r.lancamentos) },
    { titulo: 'Telegram', render: (r) => r.telegram_vinculado === null ? pill(t('Indisponível', 'Unavailable'))
      : r.telegram_vinculado ? pill(t('Vinculado', 'Connected'), 'info') : pill(t('Sem vínculo', 'Not connected')) },
  ];
  const exportar = botao(t('Baixar CSV de atividade', 'Download activity CSV'), async () => {
    const atual = requisicao;
    exportar.disabled = true;
    estado.textContent = t('Preparando CSV…', 'Preparing CSV…');
    try {
      const { csv } = await consulta('csv', filtros);
      if (!ativo() || atual !== requisicao) return;
      baixarArquivo(t('atividade-yfinnance.csv', 'yfinnance-activity.csv'), new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
      estado.textContent = t('CSV de atividade baixado.', 'Activity CSV downloaded.');
    } catch (e) {
      if (ativo() && atual === requisicao) estado.textContent = e.message;
    } finally {
      if (ativo() && atual === requisicao) exportar.disabled = false;
    }
  }, { classe: 'botao--fantasma', desabilitado: true });

  const controles = el('fieldset', { class: 'uso-filtros' }, [
    el('legend', { texto: t('Filtros de uso', 'Usage filters') }),
    campo(t('Período', 'Period'), periodo), campo(t('Buscar por e-mail', 'Search by email'), busca),
    campo(t('Atividade', 'Activity'), atividade), campo('Telegram', telegram),
    el('button', { type: 'submit', class: 'botao botao--forte', texto: t('Aplicar filtros', 'Apply filters') }),
  ]);
  const form = el('form', { onsubmit: (ev) => {
    ev.preventDefault();
    void carregar('painel', { ...filtros, dias: Number(periodo.value), busca: busca.value,
      atividade: atividade.value, telegram: telegram.value }, ['0']);
  } }, [controles, avisoFiltro]);
  const relatorio = secao(t('Relatório por conta', 'Report by account'), [
    el('div', { class: 'uso-opcoes-relatorio' }, [campo(t('Ordenar por', 'Sort by'), ordem), exportar]),
    el('p', { class: 'uso-nota', texto: t('Lançamentos são o total atual do livro da conta. O CSV inclui a atividade de todas as contas filtradas.', 'Ledger entries show the current total for each account. The CSV includes activity for all accounts matching the filters.') }),
    estado, pagina,
  ]);
  const elemento = el('div', { class: 'uso-painel' }, [
    el('header', { class: 'uso-cabecalho' }, [
      el('h1', { class: 'tela__titulo', texto: t('Uso da plataforma', 'Platform usage') }), intervalo, cobertura,
    ]),
    form, geral, graficos, relatorio, analise,
  ]);

  function mostrarResumo(r) {
    intervalo.textContent = t('{inicio} a {fim}', '{inicio} to {fim}', { inicio: dataDe(r.inicio), fim: dataDe(r.fim) });
    const inicio = dataDe(r.coleta_iniciada_em ?? r.coleta_de);
    const historico = dataDe(r.coleta_de);
    cobertura.textContent = inicio !== historico
      ? t('Coleta iniciada em {inicio}. Histórico disponível desde {historico}.', 'Data collection started on {inicio}. History is available from {historico}.', { inicio, historico })
      : t('Coleta iniciada em {inicio}. Renovações de sessão ficam fora da contagem.', 'Data collection started on {inicio}. Session renewals are excluded.', { inicio });
    geral.replaceChildren(resumoNumerico(r.totais));
    graficos.replaceChildren(tendencia(r.serie), composicao(r.totais));
    analise.replaceChildren(
      secao(t('Contas mais ativas', 'Most active accounts'), tabela([
        conta, { titulo: t('Logins no período', 'Logins during the period'), render: (r) => numero(r.logins), num: true },
      ], r.ranking, { vazio: t('Nenhum login observado com estes filtros.', 'No logins match these filters.') })),
      secao(t('Logins recentes', 'Recent logins'), tabela([
        conta, { titulo: t('Data e hora', 'Date and time'), render: (a) => quando(a.ocorrido_em) },
      ], r.recentes, { vazio: t('Nenhum login observado com estes filtros.', 'No logins match these filters.') })),
    );
  }

  function mostrarPagina(r) {
    pagina.replaceChildren(
      tabela(colunas, r.itens, { vazio: t('Nenhuma conta corresponde aos filtros.', 'No accounts match the filters.') }),
      el('div', { class: 'uso-paginacao' }, [
        botao(t('Anterior', 'Previous'), () => carregar('pagina', filtros, cursores.slice(0, -1)), {
          classe: 'botao--fantasma', desabilitado: cursores.length === 1,
        }),
        botao(t('Próxima', 'Next'), () => carregar('pagina', filtros, [...cursores, r.proximo_cursor]), {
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
    (modo === 'painel' ? avisoFiltro : estado).textContent = t('Carregando dados de uso…', 'Loading usage data…');
    try {
      const r = await consulta(modo, selecionados, destino.at(-1));
      if (!ativo() || atual !== requisicao) return;
      filtros = selecionados;
      cursores = destino;
      if (r.resumo) mostrarResumo(r.resumo);
      mostrarPagina(r);
      if (modo === 'pagina') pagina.focus();
      estado.textContent = t('Página {pagina}', 'Page {pagina}', { pagina: numero(cursores.length) });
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
