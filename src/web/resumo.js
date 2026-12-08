/**
 * resumo.js — "Como estou?" em dia, semana, mês e ano.
 *
 * A tela não fala com a rede: os números vêm do leitor de `resumo-dados.js`,
 * com a `api()` de `app.js` injetada. Cada abertura cria um leitor novo, e
 * cada troca de período ganha um número de versão: resposta ou erro de uma
 * seleção antiga nunca escreve no DOM.
 */
import { el, icone } from './componentes.js';
import * as F from './formato.js';
import { TIPOS, periodoDe, anterior, proximo, rotulo as rotuloDoPeriodo } from './periodo.js';
import { cartao, valorGrande, pilulas, selo, indicadorOrcamento, barraDeGasto, barrasDoPeriodo, linhaDeLista, vazio, botaoOlho, aplicarOcultos } from './pecas.js';
import { criarLeitorResumo, lerTipoGuardado } from './resumo-dados.js';
import { api, estado } from './app.js';
import { conviteDoTelegram, conviteDoWhatsApp, linkDoTelegram } from './mais.js';
import { formularioTransacao, TELAS } from './telas.js';

const CHAVE = 'financas.periodo';
const NOMES = { dia: 'Dia', semana: 'Semana', mes: 'Mês', ano: 'Ano' };

function lerGuardado() {
  try { return lerTipoGuardado(localStorage.getItem(CHAVE)); } catch { return 'mes'; }
}
function guardar(tipo) {
  try { localStorage.setItem(CHAVE, tipo); } catch { /* aparelho sem armazenamento: só não lembra */ }
}

function fraseDoGasto(p, hoje) {
  const r = rotuloDoPeriodo(p, hoje);
  if (p.tipo === 'dia') return ['hoje', 'ontem'].includes(r) ? `Você gastou ${r}` : `Você gastou em ${r}`;
  if (p.tipo === 'semana') return `Você gastou de ${r}`;
  return `Você gastou em ${r}`;
}

const link = (texto, href, classe = 'resumo__link') => el('a', { class: classe, href, texto });

function numeroPequeno(rotulo, centavos, classe = '') {
  return el('div', { class: 'resumo__numero' }, [
    el('dt', { texto: rotulo }),
    el('dd', { class: `num ${classe}`.trim(), texto: F.brl(centavos) }),
  ]);
}

/** Topo azul da Início: saudação, o olho e o saldo em contas. */
function topoInicio(eu, assistente) {
  const nome = String(eu?.usuario?.nome ?? '').trim().split(/\s+/)[0] ?? '';
  const total = Number(estado.consolidado?.BRL?.total_centavos ?? estado.contas
    .filter((c) => !c.arquivada && c.tipo !== 'cartao_credito')
    .reduce((s, c) => s + Number(c.saldo_centavos ?? 0), 0));
  const inicial = (nome || 'y').charAt(0).toLocaleUpperCase('pt-BR');
  return el('section', { class: 'inicio-topo', 'aria-label': 'Saldo' }, [
    el('div', { class: 'inicio-topo__linha' }, [
      el('a', { class: 'inicio-avatar tocavel', href: '#/mais', 'aria-label': 'Abrir o Perfil', texto: inicial }),
      el('div', { class: 'inicio-topo__acoes' }, [
        botaoOlho({ classe: 'inicio-topo__botao' }),
        linkDoTelegram(assistente, { class: 'inicio-topo__botao tocavel', 'aria-label': 'Configurar Telegram' }, [icone('sino', { tamanho: 22 })]),
      ]),
    ]),
    el('h1', { class: 'resumo__saudacao inicio-ola', texto: nome ? `Olá, ${nome}` : 'Olá!' }),
    el('p', { class: 'inicio-rotulo', texto: 'Saldo em contas' }),
    el('p', { class: 'inicio-saldo num ocultavel', texto: F.brl(total) }),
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
  return el('nav', { class: 'atalhos', 'aria-label': 'Atalhos' }, [
    item('Novo', 'mais', () => TELAS.transacoes.novo(), 'Novo lançamento'),
    item('Importar', 'importar', '#/importar'),
    item('Faturas', 'cartao', '#/faturas'),
    item('Orçamento', 'orcamentos', '#/orcamentos'),
    item('Assinaturas', 'assinaturas', '#/assinaturas'),
    item('Relatórios', 'relatorios', '#/relatorios'),
    item('Contas', 'contas', '#/contas'),
  ]);
}

/** Cartões de crédito: a fatura de cada um, ou o convite para cadastrar. */
function cartaoDosCartoes() {
  const cartoes = estado.contas.filter((c) => !c.arquivada && c.tipo === 'cartao_credito');
  if (!cartoes.length) {
    return cartao([
      el('div', { class: 'inicio-linha' }, [
        el('span', { class: 'inicio-linha__icone' }, [icone('cartao', { tamanho: 20 })]),
        el('span', { class: 'inicio-linha__texto' }, [el('strong', { texto: 'Cartão de crédito' }), el('span', { class: 'texto-suave', texto: 'Cadastre seu cartão para acompanhar a fatura' })]),
      ]),
      el('a', { class: 'acao acao--secundaria acao--larga', href: '#/contas', texto: 'Cadastrar cartão' }),
    ], { classe: 'inicio-cartoes' });
  }
  return cartao([
    el('h2', { class: 'cartao__titulo', texto: 'Cartões de crédito' }),
    ...cartoes.map((c) => el('a', { class: 'inicio-linha inicio-linha--link tocavel', href: '#/faturas' }, [
      el('span', { class: 'inicio-linha__icone' }, [icone('cartao', { tamanho: 20 })]),
      el('span', { class: 'inicio-linha__texto' }, [el('strong', { texto: c.nome }), el('span', { class: 'texto-suave', texto: 'Ver fatura' })]),
      el('strong', { class: 'inicio-linha__valor num ocultavel', texto: F.brl(Math.abs(Number(c.saldo_centavos ?? 0))) }),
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
      el('strong', { texto: `${maior.categoria ?? 'Sem categoria'} levou ${pct}% dos gastos` }),
      el('span', { texto: `${rotuloDoPeriodo(p, hoje).replace(/^./, (l) => l.toLocaleUpperCase('pt-BR'))} · toque para ver os lançamentos` }),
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
    numeroPequeno('Entrou', d.entrou, 'valor-entrada'),
    numeroPequeno('Saiu', d.gastou),
    d.saldoHoje === null ? null : numeroPequeno('Saldo hoje', d.saldoHoje),
  ]), { classe: 'resumo__numeros-cartao' });

  const grafico = p.tipo === 'dia' ? null : cartao(
    barrasDoPeriodo(d.serie, { aria: `${p.tipo === 'ano' ? 'Gasto por mês' : 'Gasto por dia'} em ${rotuloDoPeriodo(p, hoje)}` }),
    { titulo: p.tipo === 'ano' ? 'Gasto por mês' : 'Gasto por dia', classe: 'resumo__grafico' },
  );

  const top = d.categorias.slice(0, 5);
  const maior = Math.max(1, ...top.map((c) => Math.abs(Number(c.gasto_centavos ?? 0))));
  const categorias = cartao(top.length ? [
    el('ul', { class: 'resumo__categorias' }, top.map((c, i) => {
      const barra = barraDeGasto({ rotulo: c.categoria ?? 'Sem categoria', valor: Math.abs(Number(c.gasto_centavos ?? 0)), fracao: Math.abs(Number(c.gasto_centavos ?? 0)) / maior, tom: i });
      return el('li', {}, [c.categoria_id
        ? el('a', { class: 'resumo__categoria', href: `#/transacoes/categoria/${c.categoria_id}/de/${p.de}/ate/${p.ate}`, 'aria-label': `${c.categoria}, ${F.brl(Math.abs(Number(c.gasto_centavos ?? 0)))}. Ver lançamentos` }, [barra])
        : barra]);
    })),
    link('Ver todas', `#/transacoes/periodo/${intervalo}`),
  ] : el('p', { class: 'texto-suave', texto: 'Nenhum gasto neste período.' }), { titulo: 'Para onde foi', classe: 'resumo__para-onde' });

  const recentes = cartao(d.recentes.length ? [
    el('div', { class: 'resumo__recentes' }, d.recentes.map((t) => linhaDeLista({
      titulo: t.descricao,
      detalhe: `${F.dataCurta(t.data)} · ${t.categoria_nome ?? 'sem categoria'}`,
      valor: Math.abs(Number(t.valor_centavos ?? 0)),
      entrada: Number(t.valor_centavos) > 0,
      aoClicar: () => formularioTransacao(t),
    }))),
    link('Ver todos', `#/transacoes/periodo/${intervalo}`),
  ] : [
    el('p', { class: 'texto-suave', texto: 'Seus gastos e entradas aparecem aqui conforme você lança.' }),
    el('button', { type: 'button', class: 'acao acao--secundaria', texto: 'Lançar um gasto', onclick: () => TELAS.transacoes.novo() }),
  ], { titulo: 'Últimos lançamentos', classe: 'resumo__ultimos' });

  return [
    el('div', { class: 'resumo__coluna' }, [principal, d.orcamento ? indicadorOrcamento(d.orcamento) : null, numeros, cartaoDeDestaque(d, p, hoje), categorias]),
    el('div', { class: 'resumo__coluna' }, [grafico, recentes, cartaoDosCartoes(), conviteDoTelegram(d.assistente),
      conviteDoWhatsApp(d.assistente),
      link('Ver mais análises', `#/relatorios/por_categoria/periodo/${p.tipo}/${intervalo}`, 'resumo__link resumo__analises')]),
  ];
}

function semContas(assistente, eu) {
  return el('div', { class: 'resumo' }, [
    topoInicio(eu, assistente),
    cartao(vazio({
      titulo: 'Onde está o seu dinheiro?',
      texto: 'Cadastre a conta ou o cartão que você usa. Depois é só lançar um gasto e a tela Início mostra para onde ele foi.',
      acao: el('a', { class: 'acao', href: '#/contas', texto: estado.contas.length
        ? 'Criar uma conta' : 'Criar sua primeira conta' }),
    })),
    conviteDoTelegram(assistente),
    conviteDoWhatsApp(assistente),
  ]);
}

export async function renderResumo() {
  aplicarOcultos();
  const [eu, assistente] = await Promise.all([
    api('/api/auth/eu').catch(() => null), api('/api/assistente').catch(() => null),
  ]);
  if (!estado.contas.some((c) => !c.arquivada)) return semContas(assistente, eu);
  const hoje = F.hojeISO();
  // A mesma leitura de capacidade serve ao topo e ao cartão; não duplica rede.
  const leitor = criarLeitorResumo({
    api: (url) => url === '/api/assistente' ? Promise.resolve(assistente) : api(url), hojeISO: hoje,
  });
  let periodo = periodoDe(lerGuardado(), hoje);
  let versao = 0;

  const rotulo = el('p', { class: 'resumo__periodo', 'aria-live': 'polite' });
  const corpo = el('div', { class: 'resumo__corpo' });
  const raiz = el('div', { class: 'resumo' });

  const seta = (nome, aria, passo) => el('button', { type: 'button', class: 'resumo__seta', 'aria-label': aria,
    onclick: () => mostrar(passo(periodo)) }, [icone(nome, { tamanho: 22 })]);

  const escolha = pilulas(TIPOS.map((t) => ({ valor: t, rotulo: NOMES[t] })), periodo.tipo, (tipo) => {
    if (tipo === periodo.tipo) return;
    guardar(tipo);
    mostrar(periodoDe(tipo, hoje));
  }, { aria: 'Período' });

  raiz.append(
    topoInicio(eu, assistente),
    atalhosInicio(),
    el('div', { class: 'resumo__topo' }, [
      el('div', { class: 'resumo__navegar' }, [seta('seta_esquerda', 'Período anterior', anterior), rotulo, seta('seta_direita', 'Próximo período', proximo)]),
      escolha,
    ]),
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
        el('p', { role: 'alert', texto: `Não deu para carregar este período: ${e.message}` }),
        el('button', { type: 'button', class: 'acao', texto: 'Tentar de novo', onclick: () => mostrar(periodo) }),
      ]));
    } finally {
      if (minha === versao) {
        const nome = rotuloDoPeriodo(p, hoje);
        rotulo.textContent = nome.charAt(0).toLocaleUpperCase('pt-BR') + nome.slice(1);
        raiz.dataset.de = p.de;
        corpo.removeAttribute('aria-busy');
      }
    }
  }

  await mostrar(periodo);
  return raiz;
}

