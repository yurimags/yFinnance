/**
 * resumo.js — "Como estou?" em dia, semana, mês e ano.
 *
 * A tela não fala com a rede: os números vêm do leitor de `resumo-dados.js`,
 * com a `api()` de `app.js` injetada. Cada abertura cria um leitor novo, e
 * cada troca de período ganha um número de versão: resposta ou erro de uma
 * seleção antiga nunca escreve no DOM.
 */
import { idiomaAtual, nomeCategoria, t as tr } from './idioma.js';
import { el, icone } from './componentes.js';
import * as F from './formato.js';
import { TIPOS, periodoDe, anterior, proximo, rotulo as rotuloDoPeriodo } from './periodo.js';
import { cartao, valorGrande, pilulas, selo, indicadorOrcamento, barraDeGasto, barrasDoPeriodo, linhaDeLista, vazio, botaoOlho, aplicarOcultos } from './pecas.js';
import { criarLeitorResumo, lerTipoGuardado } from './resumo-dados.js';
import { api, consultarAssistente, contaPorId, estado, usuarioDaSessaoAtual } from './app.js';
import { conviteDoTelegram, conviteDoWhatsApp, linkDoTelegram } from './mais.js';
import { formularioTransacao, TELAS } from './telas.js';

const CHAVE = 'financas.periodo';
const NOMES = { get dia() { return tr('Dia', 'Day'); }, get semana() { return tr('Semana', 'Week'); }, get mes() { return tr('Mês', 'Month'); }, get ano() { return tr('Ano', 'Year'); } };

function lerGuardado() {
  try { return lerTipoGuardado(localStorage.getItem(CHAVE)); } catch { return 'mes'; }
}
function guardar(tipo) {
  try { localStorage.setItem(CHAVE, tipo); } catch { /* aparelho sem armazenamento: só não lembra */ }
}

function fraseDoGasto(p, hoje) {
  const r = rotuloDoPeriodo(p, hoje);
  if (p.tipo === 'dia') {
    return [tr('hoje', 'today'), tr('ontem', 'yesterday')].includes(r)
      ? tr('Você gastou {periodo}', 'You spent {periodo}', { periodo: r })
      : tr('Você gastou em {periodo}', 'You spent on {periodo}', { periodo: r });
  }
  if (p.tipo === 'semana') return tr('Você gastou de {periodo}', 'You spent during {periodo}', { periodo: r });
  return tr('Você gastou em {periodo}', 'You spent in {periodo}', { periodo: r });
}

const link = (texto, href, classe = 'resumo__link') => el('a', { class: classe, href, texto });
const nomeDoGasto = (categoria) => categoria.categoria_id == null
  ? tr('Sem categoria', 'Uncategorized')
  : nomeCategoria(categoria.categoria_id, categoria.categoria ?? tr('Sem categoria', 'Uncategorized'));

function numeroPequeno(rotulo, centavos, classe = '') {
  return el('div', { class: 'resumo__numero' }, [
    el('dt', { texto: rotulo }),
    el('dd', { class: `num ${classe}`.trim(), texto: F.brl(centavos) }),
  ]);
}

/** Topo azul da Início: saudação, o olho e o saldo em contas. */
function topoInicio(usuario, assistente) {
  const nome = String(usuario?.nome ?? '').trim().split(/\s+/)[0] ?? '';
  const porMoeda = new Map();
  for (const conta of estado.contas) {
    if (conta.arquivada || conta.tipo === 'cartao_credito') continue;
    const moeda = conta.moeda ?? 'BRL';
    porMoeda.set(moeda, (porMoeda.get(moeda) ?? 0) + Number(conta.saldo_centavos ?? 0));
  }
  const saldos = porMoeda.size ? [...porMoeda] : [['BRL', 0]];
  const inicial = (nome || 'y').charAt(0).toLocaleUpperCase(idiomaAtual());
  const acoes = el('div', { class: 'inicio-topo__acoes' }, [botaoOlho({ classe: 'inicio-topo__botao' })]);
  void assistente.then((capacidade) => {
    const telegram = linkDoTelegram(capacidade, {
      class: 'inicio-topo__botao tocavel', 'aria-label': tr('Configurar Telegram', 'Set up Telegram'),
    }, [icone('sino', { tamanho: 22 })]);
    if (telegram) acoes.append(telegram);
  });
  return el('section', { class: 'inicio-topo', 'aria-label': tr('Saldo', 'Balance') }, [
    el('div', { class: 'inicio-topo__linha' }, [
      el('a', { class: 'inicio-avatar tocavel', href: '#/mais', 'aria-label': tr('Abrir o Perfil', 'Open Profile'), texto: inicial }),
      acoes,
    ]),
    el('h1', { class: 'resumo__saudacao inicio-ola', texto: nome ? tr('Olá, {nome}', 'Hello, {nome}', { nome }) : tr('Olá!', 'Hello!') }),
    el('p', { class: 'inicio-rotulo', texto: tr('Saldo em contas', 'Account balance') }),
    ...saldos.map(([moeda, total]) => el('p', { class: 'inicio-saldo num ocultavel', texto: F.moeda(total, moeda) })),
  ]);
}

/** Atalhos redondos logo abaixo do topo. */
function atalhosInicio() {
  const item = (rotulo, nomeIcone, destino, aria = null) => {
    const conteudo = [el('span', { class: 'atalho__icone' }, [icone(nomeIcone, { tamanho: 22 })]), el('span', { class: 'atalho__rotulo', texto: rotulo })];
    return typeof destino === 'function'
      ? el('button', { type: 'button', class: 'atalho', 'aria-label': aria, onclick: destino }, conteudo)
      : el('a', { class: 'atalho', href: destino }, conteudo);
  };
  return el('nav', { class: 'atalhos', 'aria-label': tr('Atalhos', 'Shortcuts') }, [
    item(tr('Novo', 'New'), 'mais', () => TELAS.transacoes.novo(), tr('Novo lançamento', 'New transaction')),
    item(tr('Importar', 'Import'), 'importar', '#/importar'),
    item(tr('Faturas', 'Card statements'), 'cartao', '#/faturas'),
    item(tr('Orçamento', 'Budget'), 'orcamentos', '#/orcamentos'),
    item(tr('Assinaturas', 'Subscriptions'), 'assinaturas', '#/assinaturas'),
    item(tr('Relatórios', 'Reports'), 'relatorios', '#/relatorios'),
    item(tr('Contas', 'Accounts'), 'contas', '#/contas'),
  ]);
}

/** Cartões de crédito: a fatura de cada um, ou o convite para cadastrar. */
function cartaoDosCartoes() {
  const cartoes = estado.contas.filter((c) => !c.arquivada && c.tipo === 'cartao_credito');
  if (!cartoes.length) {
    return cartao([
      el('div', { class: 'inicio-linha' }, [
        el('span', { class: 'inicio-linha__icone' }, [icone('cartao', { tamanho: 20 })]),
        el('span', { class: 'inicio-linha__texto' }, [el('strong', { texto: tr('Cartão de crédito', 'Credit card') }), el('span', { class: 'texto-suave', texto: tr('Cadastre seu cartão para acompanhar a fatura', 'Add your card to track its statement') })]),
      ]),
      el('a', { class: 'acao acao--secundaria acao--larga', href: '#/contas', texto: tr('Cadastrar cartão', 'Add card') }),
    ], { classe: 'inicio-cartoes' });
  }
  return cartao([
    el('h2', { class: 'cartao__titulo', texto: tr('Cartões de crédito', 'Credit cards') }),
    ...cartoes.map((c) => el('a', { class: 'inicio-linha inicio-linha--link tocavel', href: '#/faturas' }, [
      el('span', { class: 'inicio-linha__icone' }, [icone('cartao', { tamanho: 20 })]),
      el('span', { class: 'inicio-linha__texto' }, [el('strong', { texto: c.nome }), el('span', { class: 'texto-suave', texto: tr('Ver fatura', 'View statement') })]),
      el('strong', { class: 'inicio-linha__valor num ocultavel', texto: F.moeda(Math.abs(Number(c.saldo_centavos ?? 0)), c.moeda ?? 'BRL') }),
    ])),
  ], { classe: 'inicio-cartoes' });
}

/** Um destaque lido dos números do período, sem inventar nada. */
function cartaoDeDestaque(d, p, hoje) {
  const total = Math.abs(Number(d.gastou ?? 0));
  const maior = d.categorias[0];
  if (!maior || !total) return null;
  const valor = Math.abs(Number(maior.gasto_centavos ?? 0));
  const pct = Math.round((valor / total) * 100);
  return el('a', { class: 'inicio-destaque tocavel', href: maior.categoria_id ? `#/transacoes/categoria/${maior.categoria_id}/de/${p.de}/ate/${p.ate}` : `#/transacoes/periodo/${p.de}/${p.ate}` }, [
    el('span', { class: 'inicio-destaque__icone' }, [icone('alvo', { tamanho: 20 })]),
    el('span', { class: 'inicio-destaque__texto' }, [
      el('strong', { texto: tr('{categoria} levou {percentual} dos gastos', '{categoria} accounted for {percentual} of spending', { categoria: nomeDoGasto(maior), percentual: F.percentual(pct, 100) }) }),
      el('span', { texto: tr('{periodo} · toque para ver os lançamentos', '{periodo} · view transactions', {
        periodo: rotuloDoPeriodo(p, hoje).replace(/^./, (l) => l.toLocaleUpperCase(idiomaAtual())),
      }) }),
    ]),
  ]);
}

function desenhar(d, hoje) {
  const { periodo: p } = d;
  const intervalo = `${p.de}/${p.ate}`;
  const principal = cartao([
    valorGrande(d.gastou, { rotulo: fraseDoGasto(p, hoje) }),
    d.orcamento ? null : selo(d.selo.texto, { tom: d.selo.tom }),
  ], { principal: true, classe: 'resumo__principal' });

  const numeros = cartao(el('dl', { class: 'resumo__numeros' }, [
    numeroPequeno(tr('Entrou', 'Money in'), d.entrou, 'valor-entrada'),
    numeroPequeno(tr('Saiu', 'Money out'), d.gastou),
    d.saldoHoje === null ? null : numeroPequeno(tr('Saldo hoje', 'Today\'s balance'), d.saldoHoje),
  ]), { classe: 'resumo__numeros-cartao' });

  const rotuloGrafico = p.tipo === 'ano' ? tr('Gasto por mês', 'Spending by month') : tr('Gasto por dia', 'Spending by day');
  const grafico = p.tipo === 'dia' ? null : cartao(
    barrasDoPeriodo(d.serie, { aria: tr('{grafico} em {periodo}', '{grafico} · {periodo}', { grafico: rotuloGrafico, periodo: rotuloDoPeriodo(p, hoje) }) }),
    { titulo: rotuloGrafico, classe: 'resumo__grafico' },
  );

  const top = d.categorias.slice(0, 5);
  const maior = Math.max(1, ...top.map((c) => Math.abs(Number(c.gasto_centavos ?? 0))));
  const categorias = cartao(top.length ? [
    el('ul', { class: 'resumo__categorias' }, top.map((c, i) => {
      const nome = nomeDoGasto(c);
      const barra = barraDeGasto({ rotulo: nome, valor: Math.abs(Number(c.gasto_centavos ?? 0)), fracao: Math.abs(Number(c.gasto_centavos ?? 0)) / maior, tom: i });
      return el('li', {}, [c.categoria_id
        ? el('a', { class: 'resumo__categoria', href: `#/transacoes/categoria/${c.categoria_id}/de/${p.de}/ate/${p.ate}`, 'aria-label': tr('{nome}, {valor}. Ver lançamentos', '{nome}, {valor}. View transactions', { nome, valor: F.brl(Math.abs(Number(c.gasto_centavos ?? 0))) }) }, [barra])
        : barra]);
    })),
    link(tr('Ver todas', 'View all'), `#/transacoes/periodo/${intervalo}`),
  ] : el('p', { class: 'texto-suave', texto: tr('Nenhum gasto neste período.', 'No spending in this period.') }), { titulo: tr('Para onde foi', 'Where it went'), classe: 'resumo__para-onde' });

  const recentes = cartao(d.recentes.length ? [
    el('div', { class: 'resumo__recentes' }, d.recentes.map((t) => linhaDeLista({
      titulo: t.descricao,
      codigoMoeda: contaPorId(t.conta_id)?.moeda ?? 'BRL',
      detalhe: `${F.dataCurta(t.data)} · ${nomeCategoria(t.categoria_id, t.categoria_nome ?? tr('sem categoria', 'uncategorized'))}`,
      valor: Math.abs(Number(t.valor_centavos ?? 0)),
      entrada: Number(t.valor_centavos) > 0,
      aoClicar: () => formularioTransacao(t),
    }))),
    link(tr('Ver todos', 'View all'), `#/transacoes/periodo/${intervalo}`),
  ] : [
    el('p', { class: 'texto-suave', texto: tr('Seus gastos e entradas aparecem aqui conforme você lança.', 'Your spending and income appear here as you add them.') }),
    el('button', { type: 'button', class: 'acao acao--secundaria', texto: tr('Lançar um gasto', 'Add an expense'), onclick: () => TELAS.transacoes.novo() }),
  ], { titulo: tr('Últimos lançamentos', 'Recent transactions'), classe: 'resumo__ultimos' });

  return [
    el('div', { class: 'resumo__coluna' }, [principal, d.orcamento ? indicadorOrcamento(d.orcamento) : null, numeros, cartaoDeDestaque(d, p, hoje), categorias]),
    el('div', { class: 'resumo__coluna' }, [grafico, recentes, cartaoDosCartoes(), conviteDoTelegram(d.assistente),
      conviteDoWhatsApp(d.assistente),
      link(tr('Ver mais análises', 'View more reports'), `#/relatorios/por_categoria/periodo/${p.tipo}/${intervalo}`, 'resumo__link resumo__analises')]),
  ];
}

function semContas(assistente, usuario) {
  const raiz = el('div', { class: 'resumo' }, [
    topoInicio(usuario, assistente),
    cartao(vazio({
      titulo: tr('Onde está o seu dinheiro?', 'Where do you keep your money?'),
      texto: tr('Cadastre a conta ou o cartão que você usa. Depois é só lançar um gasto e a tela Início mostra para onde ele foi.', 'Add an account or card you use. When you add an expense, Home will show where the money went.'),
      acao: el('a', { class: 'acao', href: '#/contas', texto: estado.contas.length
        ? tr('Criar uma conta', 'Add an account') : tr('Criar sua primeira conta', 'Add your first account') }),
    })),
  ]);
  void assistente.then((capacidade) => {
    const convites = [conviteDoTelegram(capacidade), conviteDoWhatsApp(capacidade)].filter(Boolean);
    raiz.append(...convites);
  });
  return raiz;
}

export async function renderResumo() {
  aplicarOcultos();
  const assistente = consultarAssistente();
  const usuario = usuarioDaSessaoAtual() ?? (await api('/api/auth/eu').catch(() => null))?.usuario;
  if (!estado.contas.some((c) => !c.arquivada)) return semContas(assistente, usuario);
  const hoje = F.hojeISO();
  // A mesma leitura de capacidade serve ao topo e ao cartão; não duplica rede.
  const leitor = criarLeitorResumo({
    api: (url) => url === '/api/assistente' ? assistente : api(url), hojeISO: hoje,
  });
  let periodo = periodoDe(lerGuardado(), hoje);
  let versao = 0;

  const rotulo = el('p', { class: 'resumo__periodo', 'aria-live': 'polite' });
  const carregamento = el('p', {
    class: 'secao__nota', role: 'status', texto: tr('Carregando os dados do período…', 'Loading data for this period…'),
  });
  const corpo = el('div', { class: 'resumo__corpo' });
  const raiz = el('div', { class: 'resumo' });

  function rotularPeriodo(p) {
    const nome = rotuloDoPeriodo(p, hoje);
    rotulo.textContent = nome.charAt(0).toLocaleUpperCase(idiomaAtual()) + nome.slice(1);
    raiz.dataset.de = p.de;
  }

  const seta = (nome, aria, passo) => el('button', { type: 'button', class: 'resumo__seta', 'aria-label': aria,
    onclick: () => mostrar(passo(periodo)) }, [icone(nome, { tamanho: 22 })]);

  const escolha = pilulas(TIPOS.map((t) => ({ valor: t, rotulo: NOMES[t] })), periodo.tipo, (tipo) => {
    if (tipo === periodo.tipo) return;
    guardar(tipo);
    mostrar(periodoDe(tipo, hoje));
  }, { aria: tr('Período', 'Period') });

  raiz.append(
    topoInicio(usuario, assistente),
    atalhosInicio(),
    el('div', { class: 'resumo__topo' }, [
      el('div', { class: 'resumo__navegar' }, [seta('seta_esquerda', tr('Período anterior', 'Previous period'), anterior), rotulo, seta('seta_direita', tr('Próximo período', 'Next period'), proximo)]),
      escolha,
    ]),
    carregamento,
    corpo,
  );

  async function mostrar(p) {
    const minha = ++versao;
    periodo = p;
    corpo.setAttribute('aria-busy', 'true');
    try {
      const dados = await leitor.carregar(p);
      if (minha !== versao) return;
      corpo.replaceChildren(...desenhar(dados, hoje));
    } catch (e) {
      if (minha !== versao) return;
      corpo.replaceChildren(cartao([
        el('p', { role: 'alert', texto: tr('Não deu para carregar este período: {erro}', 'Could not load this period: {erro}', { erro: e.message }) }),
        el('button', { type: 'button', class: 'acao', texto: tr('Tentar de novo', 'Try again'), onclick: () => mostrar(periodo) }),
      ]));
    } finally {
      if (minha === versao) {
        rotularPeriodo(p);
        carregamento.remove();
        corpo.removeAttribute('aria-busy');
      }
    }
  }

  rotularPeriodo(periodo);
  void mostrar(periodo);
  return raiz;
}

