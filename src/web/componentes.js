/**
 * componentes.js — blocos de interface. Sem framework, sem bundler.
 *
 * Nada aqui usa innerHTML com dado da API: tudo é textContent. Um caminho de
 * arquivo do Windows ou uma descrição de extrato com `<` já basta para
 * estragar a marcação por acidente.
 */
import * as anim from './anim.js';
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
  modalAberto.fundo.remove();
  modalAberto = null;
  document.body.classList.remove('travado');
  // `isConnected`: o elemento de origem pode ter sido substituído pelo
  // redesenho da tela enquanto o modal estava aberto.
  if (focoAnterior?.isConnected) focoAnterior.focus?.();
  else document.getElementById('conteudo')?.focus?.();
  focoAnterior = null;
}

document.addEventListener('keydown', (e) => {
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

export function marca(texto, tipo = '') {
  return el('span', { class: `marca ${tipo ? `marca--${tipo}` : ''}`.trim(), texto });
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

export function vazio(titulo, descricao, acao = null) {
  return el('div', { class: 'estado-vazio' }, [
    el('p', { class: 'estado-vazio__titulo', texto: titulo }),
    el('p', { class: 'estado-vazio__texto', texto: descricao }),
    acao,
  ]);
}
