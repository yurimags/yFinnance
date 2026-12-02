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
import { cartao, valorGrande, pilulas, selo, barraDeGasto, barrasDoPeriodo, linhaDeLista, vazio } from './pecas.js';
import { criarLeitorResumo, lerTipoGuardado } from './resumo-dados.js';
import { api, estado } from './app.js';
import { CONVITE_WHATSAPP, ROTA_WHATSAPP, textoDoAssistente } from './mais.js';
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

function convite(assistente) {
  return cartao([
    el('strong', { texto: 'Seu dinheiro, por mensagem' }),
    el('p', { texto: assistente?.ativo === true ? textoDoAssistente(assistente) : CONVITE_WHATSAPP }),
    link('Conectar o WhatsApp', ROTA_WHATSAPP, 'mais-link'),
  ], { classe: 'resumo__convite' });
}

function desenhar(d, hoje) {
  const { periodo: p } = d;
  const intervalo = `${p.de}/${p.ate}`;
  const principal = cartao([
    valorGrande(d.gastou, { rotulo: fraseDoGasto(p, hoje) }),
    selo(d.selo.texto, { tom: d.selo.tom }),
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
    el('div', { class: 'resumo__coluna' }, [principal, numeros, categorias]),
    el('div', { class: 'resumo__coluna' }, [grafico, recentes, convite(d.assistente),
      link('Ver mais análises', `#/relatorios/por_categoria/periodo/${p.tipo}/${intervalo}`, 'resumo__link resumo__analises')]),
  ];
}

function semContas(assistente) {
  return el('div', { class: 'resumo' }, [
    el('h1', { class: 'resumo__saudacao', texto: 'Oi!' }),
    cartao(vazio({
      titulo: 'Onde está o seu dinheiro?',
      texto: 'Cadastre a conta ou o cartão que você usa. Depois é só lançar um gasto e o Resumo mostra para onde ele foi.',
      acao: el('a', { class: 'acao', href: '#/contas', texto: estado.contas.length
        ? 'Criar uma conta' : 'Criar sua primeira conta' }),
    })),
    convite(assistente),
  ]);
}

export async function renderResumo() {
  if (!estado.contas.some((c) => !c.arquivada)) return semContas(await api('/api/assistente').catch(() => null));
  const hoje = F.hojeISO();
  const leitor = criarLeitorResumo({ api, hojeISO: hoje });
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
    el('div', { class: 'resumo__topo' }, [
      el('div', {}, [
        el('h1', { class: 'resumo__saudacao', texto: 'Oi!' }),
        el('div', { class: 'resumo__navegar' }, [seta('seta_esquerda', 'Período anterior', anterior), rotulo, seta('seta_direita', 'Próximo período', proximo)]),
      ]),
      escolha,
    ]),
    corpo,
  );

  async function mostrar(p) {
    const minha = ++versao;
    periodo = p;
    raiz.dataset.de = p.de;
    rotulo.textContent = rotuloDoPeriodo(p, hoje);
    rotulo.textContent = rotulo.textContent.charAt(0).toLocaleUpperCase('pt-BR') + rotulo.textContent.slice(1);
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
      if (minha === versao) corpo.removeAttribute('aria-busy');
    }
  }

  await mostrar(periodo);
  return raiz;
}

