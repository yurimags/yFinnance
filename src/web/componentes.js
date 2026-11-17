/**
 * componentes.js — blocos de interface. Sem framework, sem bundler.
 *
 * Nada aqui usa innerHTML com dado da API: tudo é textContent. Um caminho de
 * arquivo do Windows ou uma descrição de extrato com `<` já basta para
 * estragar a marcação por acidente.
 */
import * as anim from './anim.js';
import * as som from './som.js';
import { indiceDaColuna } from './agregar.js';

export function el(tag, attrs = {}, filhos = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'texto') n.textContent = String(v);
    else if (k === 'html') throw new Error('html cru é proibido; use texto');
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (k === 'dados') Object.assign(n.dataset, v);
    else if (k === 'estilo') Object.assign(n.style, v);
    else n.setAttribute(k, String(v));
  }
  for (const f of [].concat(filhos)) {
    if (f === null || f === undefined || f === false || f === '') continue;
    n.appendChild(typeof f === 'string' || typeof f === 'number' ? document.createTextNode(String(f)) : f);
  }
  return n;
}

export const frag = (filhos) => {
  const f = document.createDocumentFragment();
  for (const c of [].concat(filhos)) if (c) f.appendChild(c);
  return f;
};

// ---------------------------------------------------------------------------
// SVG
// ---------------------------------------------------------------------------

const NS_SVG = 'http://www.w3.org/2000/svg';

/**
 * Irmão de `el` para SVG.
 *
 * Existe separado porque `createElement` NÃO cria elemento SVG: cria um
 * HTMLUnknownElement com o mesmo nome, que entra no DOM, não desenha nada e
 * não dá erro nenhum. O sintoma é um gráfico em branco sem uma linha no
 * console — por isso vale um construtor próprio em vez de um parâmetro.
 *
 * Os atributos vão crus no `setAttribute`: em SVG o nome é `stroke-width`, e
 * qualquer tradução de camelCase aqui só criaria uma segunda grafia para a
 * mesma coisa.
 */
export function svg(tag, attrs = {}, filhos = []) {
  const n = document.createElementNS(NS_SVG, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'texto') n.textContent = String(v);
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, String(v));
  }
  for (const f of [].concat(filhos)) if (f) n.appendChild(f);
  return n;
}

/**
 * Ícones de 24×24, traço de 2px, cor herdada.
 *
 * São desenhados aqui, e não carregados de um arquivo, por dois motivos: são
 * dezoito, e um `<img>` por ícone não herdaria a cor do item ativo do menu.
 * Cada um é uma ou duas linhas de path — a biblioteca inteira cabe numa tela.
 */
const ICONES = {
  painel: ['M3 12 L12 4 L21 12', 'M5.5 10.5 V20 h13 V10.5'],
  transacoes: ['M4 8h13', 'M14 5l3 3-3 3', 'M20 16H7', 'M10 13l-3 3 3 3'],
  relatorios: ['M4 20V10', 'M10 20V4', 'M16 20v-7', 'M22 20H2'],
  faturas: ['M2.5 7.5h19v11h-19z', 'M2.5 11h19'],
  fluxo: ['M3 17 L9 11 L13 15 L21 6', 'M21 11V6h-5'],
  orcamentos: ['M12 3a9 9 0 1 0 9 9', 'M12 3v9h9', 'M12 12l6-6'],
  assinaturas: ['M20 12a8 8 0 1 1-2.4-5.7', 'M20 4v4h-4'],
  reconciliacao: ['M4 12l5 5L20 6'],
  importar: ['M12 3v11', 'M8 10l4 4 4-4', 'M4 19h16'],
  contas: ['M3 10 L12 4 L21 10', 'M5 10v9', 'M12 10v9', 'M19 10v9', 'M3 20h18'],
  categorias: ['M3.5 3.5h7v7h-7z', 'M13.5 3.5h7v7h-7z', 'M3.5 13.5h7v7h-7z', 'M13.5 13.5h7v7h-7z'],
  ajustes: ['M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z', 'M4 12h2', 'M18 12h2', 'M12 4v2', 'M12 18v2', 'M6.9 6.9l1.4 1.4', 'M15.7 15.7l1.4 1.4', 'M17.1 6.9l-1.4 1.4', 'M8.3 15.7l-1.4 1.4'],
  entrada: ['M3 6.5h18v13H3z', 'M3 7l9 6.5L21 7'],
  sino: ['M18 9a6 6 0 1 0-12 0c0 5-2 6-2 6h16s-2-1-2-6z', 'M10.5 20a2 2 0 0 0 3 0'],
  lua: ['M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z'],
  paleta: ['M12 3a9 9 0 0 0 0 18c1.4 0 2-.9 2-1.8 0-1.2-1-1.7-1-2.7 0-.8.7-1.5 1.5-1.5H16a5 5 0 0 0 5-5c0-4-4-7-9-7z', 'M7.5 12.5h.01', 'M9.5 8.5h.01', 'M14 7.5h.01'],
  seta_cima: ['M12 19V5', 'M6 11l6-6 6 6'],
  seta_baixo: ['M12 5v14', 'M6 13l6 6 6-6'],
  cifrao: ['M12 3v18', 'M16 7.5c0-1.7-1.8-2.5-4-2.5s-4 .8-4 2.5S9.8 11 12 11s4 .9 4 2.8-1.8 2.7-4 2.7-4-.9-4-2.7'],
  cartao: ['M2.5 6.5h19v11h-19z', 'M2.5 10h19', 'M6 14h3'],
  alvo: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M12 11.5v.01'],
};

/**
 * A marca do yFinnance.
 *
 * Um "y" cujo braço direito é uma reta ascendente terminada em ponto: em 16px
 * ainda é um "y", em tamanho grande é uma linha de tendência subindo.
 *
 * Existe AQUI e em mais nenhum lugar do JavaScript. Antes havia três cópias —
 * o SVG inline do `index.html`, este desenho, e um `$` que eu pus por engano na
 * tela de login. Três cópias de uma marca é uma marca que diverge, e foi
 * exatamente o que aconteceu: a tela de entrada mostrava um cifrão genérico
 * enquanto a lateral mostrava o "y".
 *
 * O traço é mais grosso do que parece necessário na tela grande (13% da
 * largura). É proposital: em 16px, traço fino vira cinza chapado.
 */
/**
 * A marca do yFinnance.
 *
 * ⚠️ ELA MUDOU, e o desenho anterior estava errado. Ele era um "y" minúsculo
 * com braço ascendente terminado em ponto — bonito, e não era a logo. A logo
 * de `Logos/yFinnance.png` é um **Y maiúsculo que também é símbolo de moeda**:
 * duas barras horizontais atravessando a haste, como no ¥, com o braço direito
 * terminando num nó circular — que é a mesma gramática dos terminais quadrados
 * do Y da yTech, aqui em forma redonda.
 *
 * As duas leituras no mesmo traço são o ponto: é a inicial da casa E é
 * dinheiro. Perder as barras perdia metade do significado.
 *
 * ⚠️ A GEOMETRIA FOI MEDIDA DO PNG, não estimada. O arquivo foi decodificado e
 * varrido linha a linha; os números abaixo são as posições reais, convertidas
 * para o `viewBox` de 32. Estimar a olho aqui produziria uma marca "parecida",
 * que é o pior resultado possível para um logotipo.
 *
 *   haste            x 15.36–16.92  (centro 16.14, espessura 1.56)
 *   nó do braço      centro 22.3 / 8.7, raio 2.15
 *   barras           y 20.47 e 22.28, x 12.6–19.75, espessura 0.92
 *   extensão total   y 6.23 → 27.56
 *
 * ⚠️ UMA divergência deliberada: as barras são desenhadas com 1.15 e não com
 * os 0.92 medidos. A marca é usada a 26–30px, e 0.92/32 dá 0,86 pixel de
 * dispositivo num monitor sem escala — meio pixel vira um cinza chapado que
 * não desenha barra nenhuma. É a mesma correção que o `favicon.svg` já
 * documentava para si: **um logotipo não é um desenho que encolhe, é um
 * desenho por tamanho.**
 *
 * Ela devolve só o GLIFO, em `currentColor`. O quadrado azul da logo é
 * `.marca__simbolo` no CSS, e é ele que carrega o corte da identidade — a
 * moldura é casca do app e muda com o tema; o glifo é a marca e não muda.
 */
export function marcaY({ tamanho = 30, classe = '' } = {}) {
  return svg('svg', {
    viewBox: '0 0 32 32', width: tamanho, height: tamanho,
    'aria-hidden': 'true', focusable: 'false', class: classe,
  }, [
    svg('g', {
      fill: 'none', stroke: 'currentColor', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    }, [
      /**
       * ⚠️ OS DOIS BRAÇOS SÃO PATHS SEPARADOS, e não um `V` de um traço só.
       *
       * A primeira versão usava um polyline com vértice único em y=17.8, e a
       * rasterização mostrou o braço direito **0,5 unidade à esquerda** do
       * original — visível como um V simétrico demais.
       *
       * Na logo eles não convergem no mesmo ponto: o esquerdo entra na haste
       * em y≈17.95 e o direito em y≈18.39, e é essa assimetria que dá o
       * desequilíbrio do desenho. Os dois pontos foram RESOLVIDOS, não
       * escolhidos: cada reta é a que passa pelo centro medido do braço a
       * y=16.03 e pelo topo dele (o nó, à direita), estendida até x=16.14.
       */
      svg('path', { d: 'M9.44 7.05 L16.14 17.95', 'stroke-width': 1.62 }),
      svg('path', { d: 'M22.3 8.7 L16.14 18.39', 'stroke-width': 1.62 }),
      svg('path', { d: 'M16.14 17.95 L16.14 26.8', 'stroke-width': 1.62 }),
      // As duas barras de moeda.
      svg('path', { d: 'M12.6 20.47 H19.75', 'stroke-width': 1.15 }),
      svg('path', { d: 'M12.6 22.28 H19.75', 'stroke-width': 1.15 }),
    ]),
    svg('circle', { cx: 22.3, cy: 8.7, r: 2.15, fill: 'currentColor' }),
  ]);
}

export function icone(nome, { tamanho = 20, classe = '' } = {}) {
  const traços = ICONES[nome] ?? ICONES.painel;
  return svg('svg', {
    viewBox: '0 0 24 24', width: tamanho, height: tamanho,
    fill: 'none', stroke: 'currentColor', 'stroke-width': 2,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    'aria-hidden': 'true', focusable: 'false', class: classe,
  }, traços.map((d) => svg('path', { d })));
}

// ---------------------------------------------------------------------------
// Estrutura de página
// ---------------------------------------------------------------------------

let indice = 0;
export function resetarIndice() { indice = 0; }

/**
 * Bloco de conteúdo.
 *
 * A coluna de índice 00/01/02 saiu com a direção nova (ADR-0031): ela não
 * carregava informação, e as seções agora se separam por espaço e superfície,
 * não por numeração. `indice` continua sendo contado porque `resetarIndice`
 * é chamado pelo roteador e a entrada escalonada usa a ordem.
 */
export function secao(titulo, conteudo, { nota = null, acoes = null } = {}) {
  indice += 1;
  const cab = el('h2', { class: 'secao__titulo' }, [titulo]);
  return el('section', { class: 'secao' }, [
    el('div', { class: 'secao__corpo' }, [
      acoes ? el('div', { class: 'secao__cabecalho' }, [cab, acoes]) : cab,
      nota ? el('p', { class: 'secao__nota', texto: nota }) : null,
      ...[].concat(conteudo),
    ]),
  ]);
}

/**
 * Número que a tela quer que você leia primeiro.
 *
 * `contar` anima do zero até o valor — e escreve o valor final ANTES de
 * animar, então uma biblioteca ausente ou `prefers-reduced-motion` deixam o
 * número certo na tela, sem transição.
 */
export function heroValor(rotulo, centavos, formatar, { classe = '', nota = null } = {}) {
  const valor = el('span', { class: `hero__valor ${classe}`.trim() });
  anim.contar(valor, centavos, formatar);
  return el('div', { class: 'hero__bloco' }, [
    el('span', { class: 'hero__rotulo', texto: rotulo }),
    valor,
    nota ? el('span', { class: 'hero__nota', texto: nota }) : null,
  ]);
}

export function hero(blocos) {
  return el('div', { class: 'hero' }, blocos.filter(Boolean));
}

export function linha(rotulo, valor, classe = '') {
  return el('div', { class: 'linha' }, [
    el('span', { class: 'linha__rotulo', texto: rotulo }),
    el('span', { class: `linha__valor ${classe}`.trim(), texto: valor }),
  ]);
}

export function pauta(linhas) {
  return el('div', { class: 'pauta' }, linhas.filter(Boolean));
}

export function botao(rotulo, aoClicar, { classe = '', titulo = null, desabilitado = false } = {}) {
  const b = el('button', { type: 'button', class: `botao ${classe}`.trim(), texto: rotulo, title: titulo, disabled: desabilitado });
  b.addEventListener('click', async (ev) => {
    ev.preventDefault();
    if (b.disabled) return;
    const original = b.textContent;
    b.disabled = true;
    try {
      await aoClicar(ev);
    } catch (e) {
      aviso(e.message, 'erro');
    } finally {
      b.disabled = false;
      b.textContent = original;
    }
  });
  return b;
}

/**
 * Tabela. Com `detalhe`, cada linha vira abrível: o clique expande um bloco
 * logo abaixo dela, e o cursor sobre a linha mostra um cartão de prévia.
 *
 * Os dois verbos existem porque respondem a perguntas diferentes. O cartão de
 * hover responde "quem levou a maior parte disto?" sem tirar a mão do mouse; a
 * expansão responde "quais lançamentos exatamente?", e essa lista precisa
 * poder ser rolada e clicada — coisa que balão nenhum permite.
 *
 * Ambos carregam SOB DEMANDA e guardam o resultado: abrir dez categorias não
 * pode virar dez requisições repetidas a cada passada do cursor.
 */
export function tabela(colunas, linhas, {
  vazio = 'Nada aqui ainda.', aoClicarLinha = null, detalhe = null, previa = null,
} = {}) {
  if (linhas.length === 0) return el('p', { class: 'tabela__vazia', texto: vazio });
  const corpo = el('tbody', {});

  for (const [i, l] of linhas.entries()) {
    const tr = el('tr', {}, colunas.map((c) => {
      const conteudo = c.render ? c.render(l, i) : l[c.chave];
      const td = el('td', { class: [c.num ? 'num' : '', c.classe?.(l) ?? ''].filter(Boolean).join(' ') });
      if (conteudo instanceof Node) td.appendChild(conteudo);
      else td.textContent = conteudo === null || conteudo === undefined ? '—' : String(conteudo);
      return td;
    }));

    if (aoClicarLinha) {
      tr.classList.add('clicavel');
      tr.addEventListener('click', () => aoClicarLinha(l));
    }

    corpo.appendChild(tr);
    if (detalhe || previa) ligarDetalhe(tr, corpo, l, colunas.length, { detalhe, previa });
  }

  return el('div', { class: 'rolagem' }, [
    el('table', { class: 'tabela' }, [
      el('thead', {}, [el('tr', {}, colunas.map((c) => el('th', { class: c.num ? 'num' : '', texto: c.titulo })))]),
      corpo,
    ]),
  ]);
}

/** Liga o par (linha, linha-de-detalhe) e o cartão de prévia de UMA linha. */
function ligarDetalhe(tr, corpo, dados, qtdColunas, { detalhe, previa }) {
  let cartaoPrevia = null; // Node já resolvido, ou null enquanto não carregou
  let pedidoPrevia = null;
  let temporizador = 0;

  if (previa) {
    // Bandeira própria em vez de `tr.matches(':hover')`: a prévia é assíncrona,
    // e entre pedir e receber o cursor pode ter saído. `:hover` responderia a
    // isso, mas só quando o ponteiro é de verdade — teste sintético e ponteiro
    // capturado mentem. O par enter/leave é a única fonte que sempre existe.
    let dentro = false;

    tr.addEventListener('pointerenter', (ev) => {
      // `pointerType` importa: em toque, `pointerenter` dispara junto do
      // toque e o cartão apareceria por cima do que o dedo quer tocar.
      if (ev.pointerType && ev.pointerType !== 'mouse') return;
      dentro = true;
      temporizador = setTimeout(async () => {
        pedidoPrevia ??= Promise.resolve(previa(dados));
        cartaoPrevia ??= await pedidoPrevia.catch(() => null);
        if (cartaoPrevia && dentro) mostrarPrevia(cartaoPrevia, tr);
      }, 110);
    });

    const sair = () => { dentro = false; clearTimeout(temporizador); esconderPrevia(); };
    tr.addEventListener('pointerleave', sair);
    tr.addEventListener('click', sair);
  }

  if (!detalhe) return;

  const area = el('div', { class: 'detalhe__area' });
  const trDetalhe = el('tr', { class: 'linha-detalhe' }, [el('td', { colspan: String(qtdColunas) }, [area])]);
  corpo.appendChild(trDetalhe);

  tr.classList.add('clicavel', 'expansivel');
  tr.setAttribute('tabindex', '0');
  tr.setAttribute('role', 'button');
  tr.setAttribute('aria-expanded', 'false');

  let carregado = false;

  async function alternar() {
    const abrindo = tr.getAttribute('aria-expanded') !== 'true';
    tr.setAttribute('aria-expanded', String(abrindo));
    tr.classList.toggle('expansivel--aberta', abrindo);
    trDetalhe.classList.toggle('linha-detalhe--aberta', abrindo);
    if (!abrindo || carregado) return;

    carregado = true;
    area.replaceChildren(el('p', { class: 'detalhe__estado', texto: 'Carregando lançamentos…' }));
    try {
      const no = await detalhe(dados);
      area.replaceChildren(no ?? el('p', { class: 'detalhe__estado', texto: 'Nenhum lançamento.' }));
    } catch (e) {
      // Sem `carregado = false` o erro ficaria colado para sempre; fechar e
      // reabrir tem de ser uma tentativa nova.
      carregado = false;
      area.replaceChildren(el('p', { class: 'detalhe__estado detalhe__estado--erro', texto: e.message }));
    }
  }

  tr.addEventListener('click', alternar);
  tr.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    ev.preventDefault();
    alternar();
  });
}

// --- cartão de prévia: UM nó para a página inteira -------------------------

let cartao = null;

function mostrarPrevia(conteudo, ancora) {
  cartao ??= el('div', { class: 'cartao-previa', role: 'tooltip' });
  if (!cartao.isConnected) document.body.appendChild(cartao);
  cartao.replaceChildren(conteudo);
  cartao.classList.add('cartao-previa--visivel');

  const r = ancora.getBoundingClientRect();
  const largura = cartao.offsetWidth;
  const alturaCartao = cartao.offsetHeight;
  const margem = 8;

  const x = Math.max(margem, Math.min(window.innerWidth - largura - margem, r.left + 24));
  // Abaixo da linha por padrão; acima quando não couber — um cartão cortado
  // pela dobra da janela é pior do que nenhum cartão.
  const abaixo = r.bottom + margem + alturaCartao <= window.innerHeight;
  const y = abaixo ? r.bottom + margem : Math.max(margem, r.top - alturaCartao - margem);

  cartao.style.left = `${Math.round(x)}px`;
  cartao.style.top = `${Math.round(y)}px`;
}

function esconderPrevia() {
  cartao?.classList.remove('cartao-previa--visivel');
}

// Rolar com o cartão aberto o deixaria flutuando longe da linha que o gerou.
globalThis.document?.addEventListener('scroll', esconderPrevia, { passive: true, capture: true });

// ---------------------------------------------------------------------------
// Formulário
// ---------------------------------------------------------------------------

export function campo(rotulo, entrada, { dica = null, erro = null } = {}) {
  return el('label', { class: 'campo' }, [
    el('span', { class: 'campo__rotulo', texto: rotulo }),
    entrada,
    dica ? el('span', { class: 'campo__dica', texto: dica }) : null,
    erro ? el('span', { class: 'campo__erro', texto: erro }) : null,
  ]);
}

export function texto(nome, valor = '', attrs = {}) {
  return el('input', { type: 'text', name: nome, value: valor ?? '', class: 'entrada', ...attrs });
}

export function numeroInput(nome, valor = '', attrs = {}) {
  return el('input', { type: 'text', inputmode: 'decimal', name: nome, value: valor ?? '', class: 'entrada entrada--num', ...attrs });
}

export function dataInput(nome, valor = '', attrs = {}) {
  return el('input', { type: 'date', name: nome, value: valor ?? '', class: 'entrada', ...attrs });
}

export function selecao(nome, opcoes, valor = '', attrs = {}) {
  const s = el('select', { name: nome, class: 'entrada', ...attrs });
  for (const o of opcoes) {
    const opt = el('option', { value: o.valor ?? '', texto: o.rotulo });
    if (String(o.valor ?? '') === String(valor ?? '')) opt.selected = true;
    if (o.desabilitado) opt.disabled = true;
    s.appendChild(opt);
  }
  return s;
}

export function caixa(nome, marcado = false, rotulo = '') {
  const c = el('input', { type: 'checkbox', name: nome, class: 'caixa' });
  c.checked = !!marcado;
  return rotulo ? el('label', { class: 'caixa-rotulo' }, [c, el('span', { texto: rotulo })]) : c;
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

let modalAberto = null;
let focoAnterior = null;

const FOCAVEIS = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function modal(titulo, conteudo, { acoes = [], largura = '38rem' } = {}) {
  fecharModal();
  som.tocar('abrir');
  const corpo = el('div', { class: 'modal__corpo' }, [].concat(conteudo));
  const caixaModal = el('div', { class: 'modal__caixa', role: 'dialog', 'aria-modal': 'true', 'aria-label': titulo, tabindex: '-1', estilo: { maxWidth: largura } }, [
    el('div', { class: 'modal__cabecalho' }, [
      el('h3', { class: 'modal__titulo', texto: titulo }),
      el('button', { type: 'button', class: 'modal__fechar', texto: '✕', 'aria-label': 'Fechar', onclick: fecharModal }),
    ]),
    corpo,
    acoes.length ? el('div', { class: 'modal__acoes' }, acoes) : null,
  ]);
  const fundo = el('div', { class: 'modal', onclick: (e) => { if (e.target === fundo) fecharModal(); } }, [caixaModal]);

  // De onde o foco veio, para devolver ao fechar. Sem isso, fechar um modal
  // joga o foco para o começo do documento e a navegação por teclado recomeça
  // do zero — em app denso, é o suficiente para desistir do teclado.
  focoAnterior = document.activeElement;

  document.body.appendChild(fundo);
  document.body.classList.add('travado');
  modalAberto = { fundo, caixa: caixaModal };

  anim.abrirModal(fundo, caixaModal);

  const focavel = caixaModal.querySelector('input, select, textarea, button:not(.modal__fechar)');
  (focavel ?? caixaModal).focus?.();

  return { fundo, corpo, fechar: fecharModal };
}

export function fecharModal() {
  if (!modalAberto) return;
  som.tocar('fechar');
  modalAberto.fundo.remove();
  modalAberto = null;
  document.body.classList.remove('travado');
  // `isConnected`: o elemento de origem pode ter sido substituído pelo
  // redesenho da tela enquanto o modal estava aberto.
  if (focoAnterior?.isConnected) focoAnterior.focus?.();
  else document.getElementById('conteudo')?.focus?.();
  focoAnterior = null;
}

globalThis.document?.addEventListener('keydown', (e) => {
  if (!modalAberto) return;

  if (e.key === 'Escape') {
    e.preventDefault();
    fecharModal();
    return;
  }

  // Armadilha de foco: com o modal aberto, Tab não pode escapar para a página
  // atrás dele. `aria-modal` diz ao leitor de tela que o resto está inerte,
  // mas não impede o Tab — quem impede é este laço.
  if (e.key !== 'Tab') return;
  const focaveis = [...modalAberto.caixa.querySelectorAll(FOCAVEIS)].filter((n) => n.offsetParent !== null);
  if (focaveis.length === 0) return;

  const primeiro = focaveis[0];
  const ultimo = focaveis.at(-1);
  const atual = document.activeElement;

  if (e.shiftKey && (atual === primeiro || !modalAberto.caixa.contains(atual))) {
    e.preventDefault();
    ultimo.focus();
  } else if (!e.shiftKey && (atual === ultimo || !modalAberto.caixa.contains(atual))) {
    e.preventDefault();
    primeiro.focus();
  }
});

/**
 * Confirmação com backup implícito. Restrição 2.7: o app nunca apaga sem
 * confirmação explícita, e a mensagem diz exatamente o que vai sumir.
 */
export function confirmar(titulo, mensagem, { rotuloConfirmar = 'Confirmar', perigo = false } = {}) {
  return new Promise((resolve) => {
    const acoes = [
      botao('Cancelar', () => { fecharModal(); resolve(false); }, { classe: 'botao--fantasma' }),
      botao(rotuloConfirmar, () => { fecharModal(); resolve(true); }, { classe: perigo ? 'botao--perigo' : 'botao--forte' }),
    ];
    modal(titulo, el('p', { class: 'modal__texto', texto: mensagem }), { acoes, largura: '30rem' });
  });
}

// ---------------------------------------------------------------------------
// Aviso flutuante
// ---------------------------------------------------------------------------

let pilha = null;

export function aviso(mensagem, tipo = 'ok', ms = 4200) {
  if (!pilha) {
    pilha = el('div', { class: 'avisos', 'aria-live': 'polite' });
    document.body.appendChild(pilha);
  }
  const a = el('div', { class: `aviso-flutuante aviso-flutuante--${tipo}`, texto: mensagem });
  pilha.appendChild(a);
  anim.entrarAviso(a);
  // O aviso é o único lugar do app em que um som é INFORMAÇÃO e não
  // confirmação: ele toca quando algo terminou sem eu estar olhando.
  som.tocar(tipo === 'erro' ? 'estourar' : 'lancar');
  setTimeout(async () => {
    a.classList.add('saindo');
    await anim.sairAviso(a);
    a.remove();
  }, ms);
}

// ---------------------------------------------------------------------------
// Tabela virtualizada — aguenta 50.000+ linhas sem travar (secao 8, tela 2)
// ---------------------------------------------------------------------------

export const ALTURA_LINHA = 28; // casa com a pauta do fundo, de propósito

/**
 * Renderiza apenas a janela visível + margem. O truque é o espaçador de
 * altura total: a barra de rolagem se comporta como se todas as linhas
 * existissem, mas só ~40 nós vivem no DOM a qualquer momento.
 */
export function listaVirtual({ total, altura = 560, renderLinha, aoPedirFaixa, margem = 12 }) {
  const espacador = el('div', { class: 'virtual__espacador', estilo: { height: `${total * ALTURA_LINHA}px` } });
  const janela = el('div', { class: 'virtual__janela' });
  espacador.appendChild(janela);
  const rolo = el('div', { class: 'virtual', tabindex: '0', estilo: { height: `${altura}px` } }, [espacador]);

  let ultimaFaixa = [-1, -1];

  function desenhar() {
    const inicio = Math.max(0, Math.floor(rolo.scrollTop / ALTURA_LINHA) - margem);
    const fim = Math.min(total, inicio + Math.ceil(altura / ALTURA_LINHA) + margem * 2);
    if (inicio === ultimaFaixa[0] && fim === ultimaFaixa[1]) return;
    ultimaFaixa = [inicio, fim];

    const itens = aoPedirFaixa(inicio, fim);
    janela.style.transform = `translateY(${inicio * ALTURA_LINHA}px)`;
    janela.replaceChildren(...itens.map((item, i) => {
      const n = renderLinha(item, inicio + i);
      n.style.height = `${ALTURA_LINHA}px`;
      return n;
    }));
  }

  rolo.addEventListener('scroll', () => requestAnimationFrame(desenhar), { passive: true });
  queueMicrotask(desenhar);

  return { no: rolo, redesenhar: () => { ultimaFaixa = [-1, -1]; desenhar(); } };
}

// ---------------------------------------------------------------------------
// Barra e indicadores
// ---------------------------------------------------------------------------

export function barra(fracao, { classe = '', rotulo = null } = {}) {
  const pct = Math.max(0, Math.min(1, Number.isFinite(fracao) ? fracao : 0));
  const preenchida = el('div', { class: 'barra__preenchida' });
  anim.preencher(preenchida, pct);
  return el('div', { class: `barra ${classe}`.trim(), title: rotulo, role: 'img', 'aria-label': rotulo ?? '' }, [preenchida]);
}

// ---------------------------------------------------------------------------
// Gráfico de barras com leitura por cursor
// ---------------------------------------------------------------------------

/**
 * Gráfico de barras divergentes (entrada acima do eixo, saída abaixo).
 *
 * `pontos`: `{ rotulo, titulo, acima, abaixo, dica: [{ rotulo, valor, classe }] }`.
 * A escala sai do maior valor absoluto da série, como antes.
 */
export function graficoDeBarras(pontos, { aria = 'Gráfico de barras' } = {}) {
  const n = pontos.length;
  const maximo = Math.max(1, ...pontos.map((p) => Math.max(Math.abs(p.acima ?? 0), Math.abs(p.abaixo ?? 0))));
  const altura = (v) => `${(Math.abs(v ?? 0) / maximo) * 100}%`;

  const colunas = pontos.map((p) => el('div', { class: 'gb__coluna' }, [
    el('div', { class: 'gb__acima' }, [el('div', { class: 'gb__barra gb__barra--pos', estilo: { height: altura(p.acima) } })]),
    el('div', { class: 'gb__eixo' }),
    el('div', { class: 'gb__abaixo' }, [el('div', { class: 'gb__barra gb__barra--neg', estilo: { height: altura(p.abaixo) } })]),
    el('div', { class: 'gb__rotulo', texto: p.rotulo }),
  ]));

  const faixa = el('div', { class: 'grafico-barras', role: 'img', 'aria-label': aria }, colunas);
  const dica = el('div', { class: 'gb__dica', role: 'status', 'aria-live': 'polite' });
  const caixa = el('div', {
    class: 'grafico',
    tabindex: '0',
    'aria-label': `${aria}. Use as setas para percorrer os períodos.`,
  }, [faixa, dica]);

  let ativo = -1;
  let quadro = 0;

  function posicionar(i) {
    const largura = faixa.clientWidth;
    if (!largura) return;
    // A dica ancora no CENTRO da coluna, não no cursor: seguir o ponteiro pixel
    // a pixel faz o texto tremer e ficar mais difícil de ler do que o gráfico.
    const centro = ((i + 0.5) / n) * largura;
    const meia = dica.offsetWidth / 2;
    dica.style.left = `${Math.round(Math.max(meia, Math.min(largura - meia, centro)))}px`;
  }

  function mostrar(i) {
    if (i === ativo) return;
    colunas[ativo]?.classList.remove('gb__coluna--ativa');
    if (i < 0 || i >= n) {
      ativo = -1;
      caixa.classList.remove('grafico--lendo');
      return;
    }
    ativo = i;
    colunas[i].classList.add('gb__coluna--ativa');
    dica.replaceChildren(
      el('div', { class: 'gb__dica-titulo', texto: pontos[i].titulo ?? pontos[i].rotulo }),
      ...(pontos[i].dica ?? []).map((d) => el('div', { class: 'gb__dica-linha' }, [
        el('span', { class: 'gb__dica-rotulo', texto: d.rotulo }),
        el('span', { class: `gb__dica-valor ${d.classe ?? ''}`.trim(), texto: d.valor }),
      ])),
    );
    caixa.classList.add('grafico--lendo');
    posicionar(i);
  }

  function daPosicao(clientX) {
    const r = faixa.getBoundingClientRect();
    mostrar(indiceDaColuna(clientX - r.left, r.width, n));
  }

  // Um quadro, uma leitura. Sem o `requestAnimationFrame` o `pointermove`
  // dispara dezenas de vezes por quadro e cada uma mede layout — é o caminho
  // curto para o gráfico engasgar justamente enquanto se passa o cursor.
  //
  // `ultimoX` guardado FORA do quadro, e não capturado no `const` do evento:
  // capturando, o quadro usaria a PRIMEIRA posição do intervalo, isto é, a
  // mais velha das que chegaram — o destaque atrasaria um quadro inteiro em
  // relação ao cursor, que é justamente o que se quer eliminar.
  let ultimoX = null;
  caixa.addEventListener('pointermove', (ev) => {
    ultimoX = ev.clientX;
    if (quadro) return;
    quadro = requestAnimationFrame(() => { quadro = 0; daPosicao(ultimoX); });
  });
  caixa.addEventListener('pointerdown', (ev) => daPosicao(ev.clientX));
  caixa.addEventListener('pointerleave', () => mostrar(-1));
  caixa.addEventListener('blur', () => mostrar(-1));

  caixa.addEventListener('keydown', (ev) => {
    const passo = { ArrowRight: 1, ArrowLeft: -1 };
    if (ev.key in passo) mostrar(Math.min(n - 1, Math.max(0, (ativo < 0 ? (passo[ev.key] > 0 ? -1 : n) : ativo) + passo[ev.key])));
    else if (ev.key === 'Home') mostrar(0);
    else if (ev.key === 'End') mostrar(n - 1);
    else if (ev.key === 'Escape') mostrar(-1);
    else return;
    ev.preventDefault();
  });

  return caixa;
}

export { anim };

export function pip(tipo = '', rotulo = '') {
  return el('span', {}, [el('span', { class: `pip ${tipo ? `pip--${tipo}` : ''}`.trim() }), rotulo]);
}

/**
 * Etiqueta de estado ("ok", "erro", "pendente").
 *
 * A classe se chamava `marca`, o mesmo nome da marca do app, e por isso o CSS
 * precisava de uma lista de seletores de escopo (`.tabela .marca`,
 * `.alerta .marca`…) só para desempatar os dois. O nome da função continua
 * `marca` porque é o que as telas chamam; o que mudou é a classe emitida.
 */
export function marca(texto, tipo = '') {
  return el('span', { class: `etiqueta ${tipo ? `etiqueta--${tipo}` : ''}`.trim(), texto });
}

// ---------------------------------------------------------------------------
// Exportação CSV
// ---------------------------------------------------------------------------

/**
 * Gera o CSV no NAVEGADOR e baixa por `Blob`.
 *
 * É feito aqui, e não no servidor, por dois motivos: a tela já tem exatamente
 * os números que estão à vista (o arquivo não pode divergir do que eu vejo), e
 * nenhuma resposta da API precisa deixar de ser JSON.
 *
 * O separador é `;` e o decimal é vírgula — é o que o Excel em pt-BR abre sem
 * perguntar nada. `﻿` é o BOM: sem ele, acentuação vira lixo no Excel.
 */
export function baixarCsv(nomeArquivo, colunas, linhas) {
  const escapar = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const corpo = [
    colunas.map((c) => escapar(c.titulo)).join(';'),
    ...linhas.map((l) => colunas.map((c) => escapar(c.valor(l))).join(';')),
  ].join('\r\n');

  const blob = new Blob([`﻿${corpo}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: nomeArquivo });
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Centavos → "1234,56" para célula de CSV. Sem símbolo, sem milhar. */
export function csvValor(centavos) {
  if (centavos === null || centavos === undefined) return '';
  const n = Number(centavos);
  const sinal = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  return `${sinal}${Math.trunc(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Pílula, cartão de indicador e controle segmentado
// ---------------------------------------------------------------------------

/** Pílula de estado. `tom`: pos | neg | aten | info | marca | (vazio). */
export function pill(texto, tom = '', { num = false } = {}) {
  return el('span', {
    class: `pill ${tom ? `pill--${tom}` : ''} ${num ? 'pill--num' : ''}`.trim().replace(/\s+/g, ' '),
    texto,
  });
}

/**
 * Cartão de indicador.
 *
 * É o bloco que a referência usa para os quatro números do topo, e o que ele
 * acrescenta ao `hero` que existia não é enfeite: o ícone dá ao cartão uma
 * identidade que se reconhece de relance (não é preciso ler "Despesas" para
 * saber qual é o vermelho), e a pílula responde "para onde foi" — a variação
 * contra o período anterior — que antes não cabia em lugar nenhum.
 *
 * `centavos` + `formatar` fazem o número subir do zero (`anim.contar`, que
 * escreve o valor final ANTES de animar). Quem não tem dinheiro para mostrar
 * passa `texto` direto.
 */
/**
 * O cartão de indicador, agora como *die* de silício.
 *
 * ⚠️ O valor continua entrando por `anim.contar` — nunca por `decodificar`.
 * `contar` interpola em CENTAVOS INTEIROS e escreve o final antes de animar;
 * `decodificar` mostraria, por alguns quadros, um número que não existe.
 *
 * ⚠️ E o cartão é ALVO DO RETÍCULO, com o valor exato no rótulo. Ele
 * SUBSTITUI o `title`: os dois juntos seriam a mesma informação em dois
 * lugares, e a que ninguém atualizasse divergiria.
 */
export function kpi({
  rotulo, centavos = null, texto = null, formatar = String,
  icone: nomeIcone = 'cifrao', tom = 'info',
  delta = null, nota = null, aoClicar = null, marcacao = null,
}) {
  const valor = el('div', { class: 'kpi__valor' });
  const final = centavos === null ? String(texto ?? '—') : formatar(centavos);
  if (centavos === null) valor.textContent = final;
  else anim.contar(valor, centavos, formatar);

  const filhos = [
    el('span', { class: 'die__pinos', 'aria-hidden': 'true' }),
    el('div', { class: 'kpi__topo' }, [
      el('span', { class: 'kpi__icone' }, [icone(nomeIcone, { tamanho: 19 })]),
      delta ? pill(delta.texto, delta.tom ?? '') : null,
    ]),
    el('div', { class: 'kpi__rotulo', texto: rotulo }),
    valor,
    nota ? el('div', { class: 'kpi__rodape' }, [
      typeof nota === 'string' ? el('span', { class: 'kpi__nota', texto: nota }) : nota,
    ]) : null,
    // A marcação a laser carrega o identificador REAL do que o cartão mostra,
    // nunca um código bonito: número técnico decorativo ao lado de um saldo
    // verdadeiro contamina os dois.
    marcacao ? el('span', { class: 'die__marcacao', texto: marcacao }) : null,
  ];

  const classe = `kpi die kpi--${tom}`;
  const no = aoClicar
    ? el('button', { type: 'button', class: classe, onclick: aoClicar }, filhos)
    : el('div', { class: classe }, filhos);
  return alvoDoReticulo(no, rotulo, final);
}

export function kpis(cartoes) {
  return el('div', { class: 'kpis' }, cartoes.filter(Boolean));
}

/**
 * Controle segmentado (Área | Linha | Barra).
 *
 * Devolve o elemento já ligado: clicar troca a marcação e chama `aoMudar`. O
 * estado vive no DOM, e não numa variável de módulo, porque a tela é
 * redesenhada inteira a cada navegação — guardar fora duraria mais que o
 * controle e reapareceria trocado na tela seguinte.
 */
export function segmentado(opcoes, valorInicial, aoMudar, { aria = 'Formato' } = {}) {
  const botoes = [];
  const caixa = el('div', { class: 'segmentado', role: 'group', 'aria-label': aria });
  for (const o of opcoes) {
    const b = el('button', {
      type: 'button',
      class: `segmentado__op ${o.valor === valorInicial ? 'ativo' : ''}`.trim(),
      texto: o.rotulo,
      'aria-pressed': o.valor === valorInicial ? 'true' : 'false',
      onclick: () => {
        for (const outro of botoes) {
          const ativo = outro.dataset.valor === String(o.valor);
          outro.classList.toggle('ativo', ativo);
          outro.setAttribute('aria-pressed', ativo ? 'true' : 'false');
        }
        aoMudar(o.valor);
      },
    });
    b.dataset.valor = String(o.valor);
    botoes.push(b);
    caixa.appendChild(b);
  }
  return caixa;
}

/** Linha de movimento: ícone redondo, descrição, meta e valor. */
/**
 * Uma linha da lista de movimentos.
 *
 * ⚠️ Ela é alvo do retículo, e o rótulo carrega a CONTRAPARTE e a categoria —
 * que é o `meta` que já está na linha. Repetir na etiqueta o que a linha
 * mostra parece redundante e não é: o retículo é o que segue o olho, e ler
 * "Mercado · Alimentação · −R$ 214,90" sem desviar da posição é a diferença
 * entre varrer a lista e conferir linha por linha.
 */
export function movimento({ titulo, meta, valor, positivo, aoClicar = null }) {
  const filhos = [
    el('span', { class: 'movimento__icone' }, [icone(positivo ? 'seta_baixo' : 'seta_cima', { tamanho: 15 })]),
    el('span', { class: 'movimento__texto' }, [
      el('span', { class: 'movimento__nome', texto: titulo }),
      el('span', { class: 'movimento__meta', texto: meta }),
    ]),
    el('span', { class: `movimento__valor ${positivo ? 'v-pos' : 'v-neg'}`, texto: valor }),
  ];
  const classe = `movimento movimento--${positivo ? 'pos' : 'neg'}`;
  const no = aoClicar
    ? el('button', { type: 'button', class: classe, onclick: aoClicar }, filhos)
    : el('div', { class: classe }, filhos);
  return alvoDoReticulo(no, meta || titulo, valor);
}

export function movimentos(linhas) {
  return el('div', { class: 'movimentos' }, linhas.filter(Boolean));
}

// ---------------------------------------------------------------------------
// Rosca (donut)
// ---------------------------------------------------------------------------

/**
 * Paleta categórica.
 *
 * Não é a cor da marca em seis tons: fatias vizinhas de um mesmo matiz são
 * indistinguíveis num anel fino. São matizes separados, e a ordem foi escolhida
 * para que duas consecutivas nunca fiquem próximas no círculo cromático.
 *
 * Verde e vermelho ficam de FORA de propósito: neste app os dois já querem
 * dizer entrada e saída, e reaproveitá-los para "categoria 3" faria a rosca
 * mentir para quem lê rápido.
 */
export const PALETA = ['#2563eb', '#f59e0b', '#7c3aed', '#0891b2', '#db2777', '#65a30d', '#c2410c', '#0d9488', '#6366f1', '#a16207'];

/**
 * Rosca com percentual no centro e legenda clicável ao lado.
 *
 * O centro mostra o TOTAL enquanto nada está sob o cursor, e passa a mostrar a
 * fatia apontada. É o que faz o gráfico responder duas perguntas — "quanto no
 * total?" e "quanto este?" — sem precisar de um segundo número na tela.
 *
 * `fatias`: `{ nome, valor, pct? }`. `valor` é sempre positivo (módulo).
 */
export function rosca(fatias, {
  formatar = String, rotuloCentro = 'Total', aoClicar = null, aria = 'Participação por categoria',
} = {}) {
  const total = fatias.reduce((a, f) => a + Math.abs(f.valor), 0);
  const R = 52;
  const CIRC = 2 * Math.PI * R;

  const centroValor = el('div', { class: 'rosca__centro-valor', texto: formatar(total) });
  const centroRotulo = el('div', { class: 'rosca__centro-rotulo', texto: rotuloCentro });

  let deslocamento = 0;
  const arcos = [];
  const itens = [];

  fatias.forEach((f, i) => {
    const cor = f.cor ?? PALETA[i % PALETA.length];
    const fracao = total > 0 ? Math.abs(f.valor) / total : 0;
    const arco = svg('circle', {
      class: 'rosca__fatia',
      cx: 60, cy: 60, r: R,
      fill: 'none', stroke: cor, 'stroke-width': 16,
      'stroke-dasharray': `${(fracao * CIRC).toFixed(2)} ${CIRC.toFixed(2)}`,
      'stroke-dashoffset': (-deslocamento * CIRC).toFixed(2),
    });
    deslocamento += fracao;
    arcos.push(arco);

    const destacar = (ligado) => {
      for (const [j, a] of arcos.entries()) a.classList.toggle('rosca__fatia--apagada', ligado && j !== i);
      centroValor.textContent = ligado ? formatar(Math.abs(f.valor)) : formatar(total);
      centroRotulo.textContent = ligado ? f.nome : rotuloCentro;
    };

    const item = el('button', {
      type: 'button', class: 'rosca__item',
      onpointerenter: () => destacar(true),
      onpointerleave: () => destacar(false),
      onfocus: () => destacar(true),
      onblur: () => destacar(false),
      onclick: aoClicar ? () => aoClicar(f) : null,
    }, [
      el('span', { class: 'rosca__cor', estilo: { background: cor } }),
      el('span', { class: 'rosca__nome', texto: f.nome }),
      el('span', { class: 'rosca__valor', texto: formatar(Math.abs(f.valor)) }),
      el('span', { class: 'rosca__pct', texto: `${(fracao * 100).toFixed(1).replace('.', ',')}%` }),
    ]);
    itens.push(item);
  });

  return el('div', { class: 'rosca' }, [
    el('div', { class: 'rosca__grafico' }, [
      svg('svg', { class: 'rosca__svg', viewBox: '0 0 120 120', role: 'img', 'aria-label': aria }, [
        svg('circle', { cx: 60, cy: 60, r: R, fill: 'none', stroke: 'var(--realce-forte)', 'stroke-width': 16 }),
        ...arcos,
      ]),
      el('div', { class: 'rosca__centro' }, [centroValor, centroRotulo]),
    ]),
    el('div', { class: 'rosca__legenda' }, itens),
  ]);
}

// ---------------------------------------------------------------------------
// Gráfico de área / linha / barra
// ---------------------------------------------------------------------------

let seqGradiente = 0;

/**
 * Série temporal com leitura por cursor, nos três formatos da referência.
 *
 * `pontos`: `[{ rotulo, titulo, valores: { chave: número } }]`
 * `series`: `[{ chave, rotulo, cor }]`
 *
 * A escala é sempre ancorada em ZERO. Cortar o eixo faz uma diferença de 3%
 * parecer o dobro — num app de dinheiro isso não é estilo, é erro de leitura.
 *
 * A captura do cursor é feita por retângulos transparentes de coluna inteira,
 * e não pelos pontos: acertar um círculo de 4px com o mouse é trabalho, e a
 * pergunta que se faz ao gráfico é sempre "o que houve NESTE mês", não "neste
 * pixel".
 */
export function graficoDeArea(pontos, series, {
  formatar = String, formatarEixo = null, modo = 'area', altura = 240, aria = 'Série temporal',
} = {}) {
  const L = 760;
  const A = altura;
  const padE = 58; const padD = 12; const padT = 14; const padB = 26;
  const n = pontos.length;
  const curto = formatarEixo ?? formatar;

  const maximo = Math.max(1, ...pontos.flatMap((p) => series.map((s) => Math.abs(p.valores[s.chave] ?? 0))));
  const x = (i) => (n <= 1 ? (padE + L - padD) / 2 : padE + (i * (L - padE - padD)) / (n - 1));
  const y = (v) => A - padB - (Math.abs(v) / maximo) * (A - padT - padB);

  const filhos = [];
  const defs = svg('defs', {});
  filhos.push(defs);

  // Grade e eixo Y: quatro níveis. Mais que isso vira hachura.
  for (let k = 0; k <= 4; k++) {
    const v = (maximo * k) / 4;
    const yy = y(v);
    filhos.push(svg('line', { class: 'area__grade', x1: padE, y1: yy, x2: L - padD, y2: yy }));
    filhos.push(svg('text', { class: 'area__eixo-y', x: padE - 8, y: yy + 3.5, 'text-anchor': 'end', texto: curto(v) }));
  }

  // Eixo X: só alguns rótulos, senão eles se sobrepõem em 12 meses.
  const passo = Math.max(1, Math.ceil(n / 6));
  pontos.forEach((p, i) => {
    if (i % passo !== 0 && i !== n - 1) return;
    filhos.push(svg('text', { class: 'area__eixo-x', x: x(i), y: A - 8, 'text-anchor': 'middle', texto: p.rotulo }));
  });

  const pontosDaSerie = [];

  for (const [si, s] of series.entries()) {
    const coords = pontos.map((p, i) => [x(i), y(p.valores[s.chave] ?? 0)]);

    if (modo === 'barra') {
      const largura = Math.max(3, ((L - padE - padD) / Math.max(n, 1)) * 0.34);
      const desvio = (si - (series.length - 1) / 2) * (largura + 2);
      coords.forEach(([cx, cy]) => {
        filhos.push(svg('rect', {
          x: cx + desvio - largura / 2, y: cy, width: largura, height: Math.max(1, A - padB - cy),
          rx: 3, fill: s.cor,
        }));
      });
    } else {
      const d = coords.map(([cx, cy], i) => `${i ? 'L' : 'M'}${cx.toFixed(1)} ${cy.toFixed(1)}`).join(' ');
      if (modo === 'area') {
        const id = `grad-${(seqGradiente += 1)}`;
        defs.appendChild(svg('linearGradient', { id, x1: '0', y1: '0', x2: '0', y2: '1' }, [
          svg('stop', { offset: '0', 'stop-color': s.cor, 'stop-opacity': '0.32' }),
          svg('stop', { offset: '1', 'stop-color': s.cor, 'stop-opacity': '0.02' }),
        ]));
        const base = A - padB;
        filhos.push(svg('path', {
          d: `${d} L${coords[coords.length - 1][0].toFixed(1)} ${base} L${coords[0][0].toFixed(1)} ${base} Z`,
          fill: `url(#${id})`, stroke: 'none',
        }));
      }
      filhos.push(svg('path', { class: 'area__linha', d, stroke: s.cor }));
    }

    pontosDaSerie.push(coords.map(([cx, cy]) => svg('circle', {
      class: 'area__ponto', cx, cy, r: 4, fill: 'var(--papel)', stroke: s.cor, 'stroke-width': 2.5,
    })));
  }

  const cursor = svg('line', { class: 'area__cursor', x1: 0, y1: padT, x2: 0, y2: A - padB });
  filhos.push(cursor);
  for (const grupo of pontosDaSerie) for (const c of grupo) filhos.push(c);

  const dica = el('div', { class: 'area__dica', role: 'status', 'aria-live': 'polite' });
  const desenho = svg('svg', { class: 'area__svg', viewBox: `0 0 ${L} ${A}`, role: 'img', 'aria-label': aria }, filhos);
  const caixa = el('div', {
    class: 'area', tabindex: '0',
    'aria-label': `${aria}. Use as setas para percorrer os períodos.`,
  }, [desenho, dica]);

  let ativo = -1;

  function mostrar(i) {
    if (i === ativo) return;
    for (const grupo of pontosDaSerie) grupo.forEach((c, j) => { c.style.opacity = j === i ? '1' : '0'; });
    if (i < 0 || i >= n) {
      ativo = -1;
      caixa.classList.remove('area--lendo');
      return;
    }
    ativo = i;
    const px = x(i);
    cursor.setAttribute('x1', px);
    cursor.setAttribute('x2', px);
    dica.replaceChildren(
      el('div', { class: 'area__dica-titulo', texto: pontos[i].titulo ?? pontos[i].rotulo }),
      ...series.map((s) => el('div', { class: 'area__dica-linha' }, [
        el('span', { class: 'area__dica-rotulo' }, [
          el('span', { class: 'legenda__ponto', estilo: { background: s.cor } }),
          s.rotulo,
        ]),
        el('span', { class: 'area__dica-valor', texto: formatar(pontos[i].valores[s.chave] ?? 0) }),
      ])),
    );
    caixa.classList.add('area--lendo');
    // A dica é posicionada em PORCENTAGEM da largura do contêiner, não em px do
    // viewBox: o SVG escala e o `div` da dica não, então px daqui não seriam px
    // de lá. Presa às bordas para não sair da caixa nas pontas.
    const pct = Math.max(12, Math.min(88, (px / L) * 100));
    dica.style.left = `${pct}%`;
  }

  // Superfície de captura: uma faixa por ponto, cobrindo a altura inteira.
  const larguraCol = (L - padE - padD) / Math.max(n, 1);
  pontos.forEach((_, i) => {
    desenho.appendChild(svg('rect', {
      class: 'area__col',
      x: n <= 1 ? padE : x(i) - larguraCol / 2, y: padT,
      width: larguraCol, height: A - padT - padB,
      onpointerenter: () => mostrar(i),
    }));
  });

  caixa.addEventListener('pointerleave', () => mostrar(-1));
  caixa.addEventListener('blur', () => mostrar(-1));
  caixa.addEventListener('keydown', (ev) => {
    const passoTecla = { ArrowRight: 1, ArrowLeft: -1 };
    if (ev.key in passoTecla) mostrar(Math.min(n - 1, Math.max(0, (ativo < 0 ? (passoTecla[ev.key] > 0 ? -1 : n) : ativo) + passoTecla[ev.key])));
    else if (ev.key === 'Home') mostrar(0);
    else if (ev.key === 'End') mostrar(n - 1);
    else if (ev.key === 'Escape') mostrar(-1);
    else return;
    ev.preventDefault();
  });

  return caixa;
}

/** Legenda de séries, para pôr ao lado do título da seção. */
export function legenda(series) {
  return el('div', { class: 'legenda' }, series.map((s) => el('span', { class: 'legenda__item' }, [
    el('span', { class: 'legenda__ponto', estilo: { background: s.cor } }),
    s.rotulo,
  ])));
}

export function vazio(titulo, descricao, acao = null) {
  return el('div', { class: 'estado-vazio' }, [
    el('p', { class: 'estado-vazio__titulo', texto: titulo }),
    el('p', { class: 'estado-vazio__texto', texto: descricao }),
    acao,
  ]);
}

// ===========================================================================
// PRIMITIVAS DA IDENTIDADE
//
// Este bloco existe por causa de uma armadilha concreta: `telas.js` tem ~3.700
// linhas e ~60 funções que montam DOM por nó, sem componente reutilizável de
// verdade. Aplicar a identidade tela a tela significaria escrever o mesmo
// cabeçalho HUD sessenta vezes — e sessenta cópias divergem em silêncio, uma
// por vez, sem nada reprovar.
//
// Por isso as primitivas vêm PRIMEIRO e a conversão vem depois. Quem monta uma
// tela nova chama `rotuloHud`, `cartaoDie`, `trilha`, `vazioNaoMontado`; não
// reescreve o `clip-path` nem o `letter-spacing`.
// ===========================================================================

/**
 * Rótulo técnico — o tom de voz do app em texto pequeno.
 *
 * ⚠️ Ele NUNCA veste valor monetário. Num app de dinheiro o número é o
 * conteúdo, e conteúdo em `--tinta-fraca` de 11px é conteúdo escondido.
 */
export function rotuloHud(texto, { classe = '' } = {}) {
  return el('span', { class: `hud-rotulo ${classe}`.trim(), texto });
}

/** LED de estado. Quadrado, como o nó — nunca círculo. */
export function led(estado = '', rotulo = '') {
  const no = el('span', {
    class: `pip pip--${estado}`.trim(),
    dados: { estado },
    'aria-hidden': 'true',
  });
  return rotulo
    ? el('span', { class: 'led', title: rotulo }, [no, el('span', { class: 'sr-so-leitor', texto: rotulo })])
    : no;
}

const GLIFOS = '01234567890ABCDEF<>/\\|+·—ΞΔΣΩ#%';

/**
 * O texto que RESOLVE a partir de ruído — a leitura de um sensor achando sinal.
 *
 * ⛔ **NUNCA aplique isto a valor monetário, data, saldo ou qualquer número.**
 *
 * Não é questão de gosto. Um número que se embaralha antes de assentar mostra,
 * por alguns quadros, **um valor que não existe** — que é exatamente o defeito
 * que a rede de segurança do `anim.contar` foi escrita para impedir. E um
 * número em que não se confia por um instante é um número em que não se confia.
 *
 * Para número existe `anim.contar`, que interpola em CENTAVOS INTEIROS e
 * escreve o valor final antes de animar. Este aqui é para TEXTO: título de
 * tela, nome de relatório, nome de conta ou categoria, rótulo de período.
 *
 * ⚠️ ACESSIBILIDADE, e é obrigatório: o texto embaralhado é `aria-hidden` e o
 * texto real vai junto num span só para leitor de tela. Sem isso o leitor
 * anuncia a sopa de glifos, que é pior do que não ter efeito nenhum.
 */
export function decodificar(texto, { tag = 'span', classe = '', ms = 26, atraso = 0 } = {}) {
  const real = String(texto);
  const ruido = el('span', { 'aria-hidden': 'true', texto: real });
  const no = el(tag, { class: classe }, [
    ruido,
    el('span', { class: 'sr-so-leitor', texto: real }),
  ]);

  if (anim.reduzido()) return no;

  const chars = [...real];
  // O `+260` é o rabo de ruído depois de o último caractere travar.
  const total = chars.length * ms + 260;
  let raf = 0;
  const comecar = () => {
    const t0 = performance.now();
    const tique = () => {
      const p = Math.min((performance.now() - t0) / total, 1);
      // A frente de resolução avança 1,18× mais rápido que o tempo, para o fim
      // não ter uma cauda longa de um único caractere tremendo.
      const assentado = p * chars.length * 1.18;
      let saida = '';
      for (let i = 0; i < chars.length; i += 1) {
        const c = chars[i];
        if (c === ' ') saida += ' ';
        else if (i < assentado) saida += c;
        else saida += GLIFOS[(Math.random() * GLIFOS.length) | 0];
      }
      ruido.textContent = saida;
      if (p < 1) raf = requestAnimationFrame(tique);
      else ruido.textContent = real;
    };
    raf = requestAnimationFrame(tique);
  };

  /**
   * ⚠️ Rede de segurança, pelo mesmo motivo do `anim.contar`: se a aba for
   * escondida no meio, o `rAF` é estrangulado e o que sobra na tela é texto
   * PARCIAL. Aqui não é dinheiro, mas um título pela metade parece defeito.
   */
  const rede = setTimeout(() => { cancelAnimationFrame(raf); ruido.textContent = real; }, total + 500);
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(raf);
    clearTimeout(rede);
    ruido.textContent = real;
  }, { once: true });

  if (atraso > 0) setTimeout(comecar, atraso);
  else comecar();
  return no;
}

/**
 * Cartão como *die* de silício: pinos, LED de estado e marcação a laser.
 *
 * ⚠️ A marcação carrega o ID REAL do registro, não um código bonito. É a
 * mesma regra do HUD: número técnico exibido tem de ser verdadeiro, senão ele
 * contamina o número de verdade que está ao lado.
 */
export function cartaoDie(conteudo, { marcacao = null, estado = null, classe = '' } = {}) {
  return el('div', { class: `die ${classe}`.trim() }, [
    el('span', { class: 'die__pinos', 'aria-hidden': 'true' }),
    estado ? led(estado) : null,
    conteudo,
    marcacao ? el('span', { class: 'die__marcacao', texto: marcacao }) : null,
  ]);
}

/**
 * Trilha ortogonal ligando etapas — o roteamento é em ÂNGULO RETO com vias
 * quadradas, nunca em curva, porque é exatamente assim que as trilhas do logo
 * aparecem. Manter essa gramática é o que faz o app parecer a mesma coisa que
 * a marca.
 *
 * `pathLength="1"` deixa o dash independente do comprimento real do caminho,
 * então a mesma animação serve a qualquer geometria.
 *
 * @param etapas `[{ rotulo, estado }]` — estado: 'vencida' · 'atual' · 'espera'
 */
export function trilha(etapas, { aria = 'Progresso' } = {}) {
  const n = etapas.length;
  const largura = 100;
  const passo = n > 1 ? largura / (n - 1) : 0;

  const desenhos = etapas.map((etapa, i) => {
    const x = i * passo;
    /**
     * ⚠️ `data-*` vai CRU aqui, e não pelo atalho `dados` do `el`.
     *
     * `svg()` é irmão de `el` mas de propósito não traduz nada: em SVG o nome
     * do atributo é `stroke-width`, e qualquer tradução de camelCase criaria
     * uma segunda grafia para a mesma coisa. O preço é este — `dados` não
     * existe lá, e usá-lo produz um atributo literalmente chamado "dados" com
     * o valor "[object Object]".
     *
     * O sintoma era mudo: nenhum erro, nenhum aviso, e a trilha simplesmente
     * nunca acendia uma etapa. Achado medindo `[data-vencida="true"]` no
     * navegador, e não lendo o código.
     */
    const grupo = svg('g', {
      class: 'trilha__etapa',
      'data-vencida': etapa.estado === 'vencida' ? 'true' : 'false',
      'data-atual': etapa.estado === 'atual' ? 'true' : 'false',
    });
    if (i > 0) {
      // Cotovelo: sai reto, desvia no meio, entra reto. Nunca bézier.
      const meio = x - passo / 2;
      grupo.appendChild(svg('path', {
        class: 'trilha__linha',
        d: `M${x - passo} 10 H${meio} V10 H${x}`,
        pathLength: 1,
      }));
    }
    grupo.appendChild(svg('rect', { class: 'trilha__via', x: x - 3, y: 7, width: 6, height: 6 }));
    return grupo;
  });

  return el('div', { class: 'trilha-caixa', role: 'group', 'aria-label': aria }, [
    svg('svg', {
      class: 'trilha',
      viewBox: '-4 0 108 20',
      preserveAspectRatio: 'none',
      'aria-hidden': 'true',
      height: 20,
    }, desenhos),
    el('ol', { class: 'trilha__rotulos' }, etapas.map((e) => el('li', {
      class: 'trilha__rotulo',
      dados: { estado: e.estado },
      texto: e.rotulo,
    }))),
  ]);
}

/**
 * Estado vazio como MALHA NÃO MONTADA.
 *
 * Não é um desenho fofo: é a mesma retícula do substrato, pela metade, com a
 * linha técnica dizendo o que falta e o caminho para resolver. A metáfora é
 * literal — não há o que mostrar porque a rede ainda não fechou.
 */
export function vazioNaoMontado(titulo, descricao, { linha = null, acao = null } = {}) {
  return el('div', { class: 'estado-vazio' }, [
    el('p', { class: 'estado-vazio__titulo', texto: titulo }),
    el('p', { class: 'estado-vazio__texto', texto: descricao }),
    linha ? el('p', { class: 'estado-vazio__linha', texto: linha }) : null,
    acao,
  ]);
}

/**
 * Marca um nó como alvo do retículo.
 *
 * ⚠️ Ele SUBSTITUI o tooltip, não convive com ele: os dois juntos seriam a
 * mesma informação em dois lugares, e a que ninguém atualizar diverge. Se você
 * chamar isto num nó, tire o `title`.
 */
export function alvoDoReticulo(no, rotulo, valor = null) {
  if (!no) return no;
  if (rotulo) no.dataset.cursor = rotulo;
  if (valor) no.dataset.cursorValor = valor;
  no.removeAttribute('title');
  return no;
}
