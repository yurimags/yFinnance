const CARTOES = '.cartao, .kpi, .inicio-topo, .inicio-destaque, .orcamento-indicador, .lancamentos__dia, .perfil-cartao';
const ALVOS = `${CARTOES}, .secao`;

export function iniciarCartoes(conteudo, animate, reduzir) {
  const vistos = new WeakSet();
  const emEspera = new Map();

  function concluir(cartao) {
    const estado = emEspera.get(cartao);
    if (!estado) return;
    emEspera.delete(cartao);
    visibilidade.unobserve(cartao);
    clearTimeout(estado.rede);
    estado.controle?.cancel();
    delete cartao.dataset.motionCartao;
    cartao.style.opacity = estado.opacity;
    cartao.style.translate = estado.translate;
  }

  const visibilidade = new IntersectionObserver((entradas) => {
    const visiveis = entradas.filter(({ isIntersecting }) => isIntersecting)
      .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
    for (const [indice, { target: cartao }] of visiveis.entries()) {
      const estado = emEspera.get(cartao);
      if (!estado || estado.controle) continue;
      if (reduzir.matches || !cartao.isConnected || cartao.contains(document.activeElement)) {
        concluir(cartao);
        continue;
      }
      visibilidade.unobserve(cartao);
      try {
        estado.controle = animate(cartao, { opacity: [0, 1], translate: ['0px 12px', '0px 0px'] }, {
        duration: 0.27,
        delay: Math.min(indice * 0.045, 0.135),
        ease: [0.22, 0.76, 0.32, 1],
        });
        estado.rede = setTimeout(() => concluir(cartao), 1000);
        estado.controle.then(() => concluir(cartao));
      } catch { concluir(cartao); }
    }
  }, { rootMargin: '0px 0px -24px 0px' });

  function registrar(cartao) {
    if (vistos.has(cartao) || cartao.parentElement.closest(CARTOES)) return;
    if (cartao.matches('.secao') && cartao.querySelector(CARTOES)) return;
    vistos.add(cartao);
    if (reduzir.matches || cartao.contains(document.activeElement)) return;
    emEspera.set(cartao, { opacity: cartao.style.opacity, translate: cartao.style.translate });
    cartao.dataset.motionCartao = '';
    visibilidade.observe(cartao);
  }

  function ler(no) {
    if (no.nodeType !== Node.ELEMENT_NODE || !no.isConnected) return;
    if (no.matches(ALVOS)) registrar(no);
    for (const cartao of no.querySelectorAll(ALVOS)) registrar(cartao);
  }

  new MutationObserver((registros) => {
    let houveRemocao = false;
    for (const registro of registros) {
      if (registro.target.closest('.motion-cifra-visual')) continue;
      for (const no of registro.addedNodes) ler(no);
      houveRemocao ||= registro.removedNodes.length > 0;
    }
    if (houveRemocao) for (const cartao of emEspera.keys()) {
      if (!cartao.isConnected) concluir(cartao);
    }
  }).observe(conteudo, { childList: true, subtree: true });
  conteudo.addEventListener('focusin', ({ target }) => concluir(target.closest('[data-motion-cartao]')));
  reduzir.addEventListener('change', () => {
    if (reduzir.matches) for (const cartao of emEspera.keys()) concluir(cartao);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) for (const cartao of emEspera.keys()) concluir(cartao);
  });
  ler(conteudo);
}
