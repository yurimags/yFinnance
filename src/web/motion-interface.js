import { iniciarPeriodo } from './motion-periodo.js';
import { AREAS, resolverRota } from './casca.js';
import { iniciarCifras } from './motion-cifras.js';
import { iniciarCartoes } from './motion-cartoes.js';
import { iniciarIndicadores } from './motion-abas.js';
import { capturarPainel, criarControladorSlider, prepararPaineis } from './motion-slider.js';

const animate = globalThis.Motion?.animate;
const conteudo = document.getElementById('conteudo');
const reduzir = matchMedia('(prefers-reduced-motion: reduce)');
const GRUPOS = {
  resumo: ['painel', 'relatorios'],
  lancamentos: ['tudo', 'faturas', 'importar', 'conferir'],
  planos: ['planos', 'orcamentos', 'assinaturas', 'fluxo'],
};
const ROTAS = new Set(['resumo', 'painel', 'relatorios', 'lancamentos', 'transacoes',
  'faturas', 'importar', 'planos', 'orcamentos', 'assinaturas', 'fluxo', 'mais',
  'minha-assinatura', 'meus-dados', 'sair', 'telegram', 'whatsapp', 'aparencia', 'atendimento',
  'categorias', 'ajustes', 'contas']);
let posicaoAnterior;
let telaAnterior;
let retanguloAnterior;
let captura;
let abasAnteriores;
let origemDaTransicao;
let destinoDaTransicao;
let abaComFoco;
let selecionarInternas;
const EDITAVEIS = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

const podeDeslizar = () => !reduzir.matches && !document.hidden && conteudo?.isConnected
  && !document.body.classList.contains('sem-casca')
  && !document.body.classList.contains('valores-ocultos')
  && !document.activeElement?.matches?.(EDITAVEIS)
  && location.hash.split('/')[1] !== 'sair';
const slider = criarControladorSlider({
  animate, permitido: podeDeslizar,
  preparar: (transicao) => prepararPaineis({ origem: origemDaTransicao, destino: destinoDaTransicao, transicao }),
});

function interromper() {
  slider.cancelar();
  captura = null;
  origemDaTransicao = null;
  destinoDaTransicao = null;
}

function guardarSaida() {
  interromper();
  if (podeDeslizar() && telaAnterior?.isConnected) captura = capturarPainel(telaAnterior);
}

function mostrarAbasDePlanejar(atalhos, tela) {
  if (tela !== 'planos' || !atalhos || atalhos.querySelector('a[href="#/planos"]')) return;
  const inicio = document.createElement('a');
  inicio.href = '#/planos';
  inicio.textContent = 'Planejar';
  inicio.setAttribute('aria-current', 'location');
  atalhos.prepend(inicio);
}

function animarNavegacao(tela, destino, abasExtrato) {
  const conhecida = ROTAS.has(location.hash.split('/')[1]);
  const area = conhecida ? AREAS.findIndex(({ id }) => id === destino.area) : -1;
  const aba = abasExtrato?.dataset.atual ?? destino.tela;
  const indice = GRUPOS[destino.area]?.indexOf(aba) ?? -1;
  const nova = { area, indice };
  // Contagens, filtros e algarismos não são navegação. Só uma nova tela ou
  // seleção dispara a fronteira, mesmo quando o painel troca sem root render.
  if (tela === telaAnterior && nova.area === posicaoAnterior?.area && nova.indice === posicaoAnterior?.indice) return;
  slider.cancelar();
  origemDaTransicao = captura ?? (telaAnterior && telaAnterior !== tela
    ? capturarPainel(telaAnterior, retanguloAnterior) : null);
  destinoDaTransicao = tela;
  const anterior = posicaoAnterior;
  posicaoAnterior = nova;
  telaAnterior = tela;
  const { top, left, width, height } = tela.getBoundingClientRect();
  retanguloAnterior = { top, left, width, height };
  captura = null;
  slider.transicionar(anterior, nova);
  origemDaTransicao = null;
  destinoDaTransicao = null;
}

function montar() {
  const tela = conteudo.lastElementChild;
  const rota = location.hash.split('/')[1];
  if (!tela || !rota || document.body.classList.contains('sem-casca')) {
    interromper();
    posicaoAnterior = telaAnterior = retanguloAnterior = abasAnteriores = null;
    return;
  }

  const destino = resolverRota(rota);
  const atalhos = conteudo.querySelector(':scope > .atalhos-area');
  const abasExtrato = tela.querySelector(':scope > .lancamentos__abas');
  mostrarAbasDePlanejar(atalhos, destino.tela);
  const abasPlanejar = destino.area === 'planos' ? atalhos : null;
  const internas = abasExtrato ?? abasPlanejar;
  if (internas !== abasAnteriores) {
    selecionarInternas(internas, abasExtrato ? 'extrato' : 'planejar');
    abasAnteriores = internas;
  }
  const abas = abasExtrato ?? atalhos;
  if (abaComFoco && !abaComFoco.isConnected && document.activeElement === document.body) {
    [...(abas?.querySelectorAll('a') ?? [])]
      .find((link) => link.hash === abaComFoco.hash)?.focus({ preventScroll: true });
  }

  animarNavegacao(tela, destino, abasExtrato);
}

if (animate && conteudo) {
  document.documentElement.dataset.interfaceMotion = '';
  document.addEventListener('focusin', ({ target }) => {
    abaComFoco = target.closest?.('.atalhos-area a, .lancamentos__abas a');
    if (target.matches?.(EDITAVEIS)) interromper();
  });
  // Hashchange inclui teclado, favoritos e histórico. A cópia é capturada
  // antes do await do roteador; um clique cancela a transição já em curso.
  window.addEventListener('hashchange', guardarSaida, { capture: true });
  document.addEventListener('click', ({ target }) => {
    const link = target.closest?.('a[href^="#/"]');
    if (link && link.hash !== location.hash) guardarSaida();
  }, { capture: true });
  reduzir.addEventListener('change', () => { if (reduzir.matches) interromper(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) interromper(); });
  window.addEventListener('pagehide', interromper);
  new MutationObserver(() => {
    if (!podeDeslizar()) interromper();
    if (document.body.classList.contains('sem-casca')) posicaoAnterior = telaAnterior = retanguloAnterior = null;
  }).observe(document.body, { attributeFilter: ['class'] });
  iniciarPeriodo(globalThis.Motion?.springValue, conteudo, reduzir);
  iniciarCifras(animate, reduzir);
  iniciarCartoes(conteudo, animate, reduzir);
  selecionarInternas = iniciarIndicadores(animate, reduzir);
  new MutationObserver((registros) => {
    // A subárvore é necessária para Extrato, mas callbacks de cifras e
    // indicadores não remontam a interface nem provocam leituras de layout.
    const tela = conteudo.lastElementChild;
    if (registros.some(({ type, target }) => type === 'childList'
      ? target === conteudo || (target === tela && target.matches('.lancamentos'))
      : target.parentElement === tela && target.matches('.lancamentos__abas'))) montar();
  }).observe(conteudo, { childList: true, subtree: true, attributeFilter: ['data-atual'] });
  montar();
}
