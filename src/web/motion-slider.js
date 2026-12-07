/** Posições desconhecidas nunca ganham uma direção por acaso. */
export function escolherTransicao(anterior, atual) {
  const conhecida = (n) => Number.isInteger(n) && n >= 0;
  if (!anterior || !atual || !conhecida(anterior.area) || !conhecida(atual.area)) return null;
  if (anterior.area !== atual.area) return { eixo: 'y', sentido: Math.sign(atual.area - anterior.area) };
  if (!conhecida(anterior.indice) || !conhecida(atual.indice) || anterior.indice === atual.indice) return null;
  return { eixo: 'x', sentido: Math.sign(atual.indice - anterior.indice) };
}

/** O motor recebe somente um número; o adaptador é dono do DOM e dos estilos. */
export function criarControladorSlider({ animate, preparar, permitido = () => true,
  agendar = setTimeout, cancelarAgenda = clearTimeout }) {
  let ativo;
  function encerrar(execucao) {
    if (!execucao || execucao.finalizada) return;
    execucao.finalizada = true;
    if (ativo === execucao) ativo = null;
    cancelarAgenda(execucao.rede);
    try { execucao.controle?.cancel?.(); } catch { /* Ainda restaura a tela. */ }
    try { execucao.paineis?.limpar(); } catch { /* Nunca propaga erro para a navegação. */ }
  }
  function cancelar() { encerrar(ativo); }
  function transicionar(anterior, atual) {
    cancelar();
    const transicao = escolherTransicao(anterior, atual);
    if (!transicao || typeof animate !== 'function' || !permitido()) return;
    const execucao = { finalizada: false };
    ativo = execucao;
    try {
      execucao.paineis = preparar(transicao);
      if (!execucao.paineis) return encerrar(execucao);
      execucao.paineis.pintar(0);
      execucao.controle = animate(0, 1, {
        duration: 0.28, ease: [0.22, 0.76, 0.32, 1],
        onUpdate(progresso) {
          if (execucao.finalizada || ativo !== execucao) return;
          try {
            if (!permitido()) return encerrar(execucao);
            execucao.paineis.pintar(progresso);
          } catch { encerrar(execucao); }
        },
        onComplete: () => encerrar(execucao),
      });
      // Motor pode concluir durante a própria chamada de animate().
      if (execucao.finalizada) {
        try { execucao.controle?.cancel?.(); } catch { /* A tela já está limpa. */ }
      } else execucao.rede = agendar(() => encerrar(execucao), 700);
    } catch { encerrar(execucao); }
  }
  return { transicionar, cancelar };
}

const FIXAS = '.lancamentos__topo, .lancamentos__abas';
function caixa(no) {
  const { top, left, width, height } = no.getBoundingClientRect();
  return { top, left, width, height };
}

/** Cópia visual desconectada, sem identidade, ações ou controles ativos. */
export function capturarPainel(tela, retangulo = null) {
  if (!tela) return null;
  const copia = tela.cloneNode(true);
  for (const no of [copia, ...copia.querySelectorAll('*')]) {
    for (const atributo of [...no.attributes]) {
      if (/^on/i.test(atributo.name) || ['id', 'name', 'for', 'autofocus', 'form', 'list', 'headers', 'itemref', 'popovertarget', 'commandfor', 'aria-controls', 'aria-labelledby', 'aria-describedby', 'aria-details', 'aria-errormessage', 'aria-owns', 'aria-activedescendant'].includes(atributo.name)) no.removeAttribute(atributo.name);
    }
    if (no.matches('input, select, textarea, button, fieldset')) no.disabled = true;
    if (no.matches('a, area')) { no.removeAttribute('href'); no.tabIndex = -1; }
    if (no.hasAttribute('contenteditable')) no.setAttribute('contenteditable', 'false');
    if (no.matches('[data-motion-cartao]')) {
      no.removeAttribute('data-motion-cartao'); no.style.opacity = '1'; no.style.translate = 'none';
    }
  }
  for (const no of copia.querySelectorAll('script, iframe, object, embed, audio, video, .motion-cifra-visual, .motion-marca-aba')) no.remove();
  for (const no of copia.querySelectorAll('.motion-cifra-final')) no.replaceWith(...no.childNodes);
  for (const no of copia.querySelectorAll('.motion-cifra')) no.classList.remove('motion-cifra');
  copia.setAttribute('inert', ''); copia.setAttribute('aria-hidden', 'true');
  return { copia, retangulo: retangulo ?? caixa(tela) };
}

/** Prepara saída e entrada sem deslocar a rolagem ou o foco da tela real. */
export function prepararPaineis({ origem, destino, transicao, documento = document }) {
  if (!origem?.copia || !destino?.isConnected) return null;
  const janela = documento.defaultView;
  const retangulo = caixa(destino);
  if (!retangulo.width || !retangulo.height) return null;
  const horizontal = transicao.eixo === 'x';
  const partes = horizontal && destino.matches('.lancamentos')
    ? [...destino.children].filter((no) => !no.matches(FIXAS)) : [destino];
  if (!partes.length) return null;
  const recorte = horizontal ? destino : destino.parentElement;
  const distancia = horizontal ? retangulo.width : documento.documentElement.clientHeight;
  if (!(distancia > 0) || !recorte) return null;
  // Cartões possuem seu próprio `translate`; o slider possui `transform`.
  // Compor a transformação prévia preserva escalas/rotações da tela.
  const anteriores = partes.map((no) => [no, no.style.getPropertyValue('transform'),
    no.style.getPropertyPriority('transform'), janela.getComputedStyle(no).transform]);
  const clipAnterior = [recorte.style.getPropertyValue('clip-path'), recorte.style.getPropertyPriority('clip-path')];
  const fantasma = documento.createElement('div');
  fantasma.className = 'motion-slider-janela';
  fantasma.setAttribute('inert', ''); fantasma.setAttribute('aria-hidden', 'true');
  const copia = origem.copia;
  copia.classList.add('motion-slider-copia');
  if (horizontal && copia.matches('.lancamentos')) {
    for (const no of copia.querySelectorAll(':scope > .lancamentos__topo, :scope > .lancamentos__abas')) no.style.visibility = 'hidden';
  }
  let limpa = false;
  function limpar() {
    if (limpa) return;
    limpa = true;
    fantasma.remove();
    for (const [no, valor, prioridade] of anteriores) {
      if (valor) no.style.setProperty('transform', valor, prioridade);
      else no.style.removeProperty('transform');
    }
    if (clipAnterior[0]) recorte.style.setProperty('clip-path', ...clipAnterior);
    else recorte.style.removeProperty('clip-path');
  }
  try {
    // A janela fixa recorta a cópia na área útil e nunca participa do layout.
    const topo = Math.max(0, retangulo.top);
    fantasma.style.top = `${topo}px`;
    fantasma.style.left = `${retangulo.left}px`;
    fantasma.style.width = `${retangulo.width}px`;
    fantasma.style.height = `${Math.max(0, Math.min(janela.innerHeight, retangulo.top + retangulo.height) - topo)}px`;
    copia.style.width = `${origem.retangulo.width}px`;
    copia.style.top = `${origem.retangulo.top - topo}px`;
    copia.style.left = `${origem.retangulo.left - retangulo.left}px`;
    fantasma.append(copia);
    documento.body.append(fantasma);
    recorte.style.setProperty('clip-path', 'inset(0)');
    return {
      pintar(progresso) {
        if (limpa) return;
        if (!destino.isConnected) return limpar();
        const p = Math.min(1, Math.max(0, progresso));
        const entrada = transicao.sentido * distancia * (1 - p);
        const saida = -transicao.sentido * distancia * p;
        for (const [no, , prioridade, previa] of anteriores) {
          const transformar = horizontal ? `translateX(${entrada}px)` : `translateY(${entrada}px)`;
          no.style.setProperty('transform', previa && previa !== 'none' ? `${transformar} ${previa}` : transformar, prioridade);
        }
        copia.style.transform = horizontal ? `translateX(${saida}px)` : `translateY(${saida}px)`;
      }, limpar,
    };
  } catch { limpar(); return null; }
}
