/**
 * componentes.js — blocos de interface. Sem framework, sem bundler.
 *
 * Nada aqui usa innerHTML com dado da API: tudo é textContent. Um caminho de
 * arquivo do Windows ou uma descrição de extrato com `<` já basta para
 * estragar a marcação por acidente.
 */
import * as anim from './anim.js';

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

export function tabela(colunas, linhas, { vazio = 'Nada aqui ainda.', aoClicarLinha = null } = {}) {
  if (linhas.length === 0) return el('p', { class: 'tabela__vazia', texto: vazio });
  return el('div', { class: 'rolagem' }, [
    el('table', { class: 'tabela' }, [
      el('thead', {}, [el('tr', {}, colunas.map((c) => el('th', { class: c.num ? 'num' : '', texto: c.titulo })))]),
      el('tbody', {}, linhas.map((l, i) => {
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
        return tr;
      })),
    ]),
  ]);
}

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
