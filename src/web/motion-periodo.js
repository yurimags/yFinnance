/** Indicador com mola; seleção e leitura de dados continuam no app. */
export function iniciarPeriodo(springValue, conteudo, reduzir) {
  if (!springValue || !conteudo) return;
  let desmontar;

  function montar() {
    desmontar?.();
    desmontar = null;
    const seletor = conteudo.querySelector('.resumo__topo .pilulas');
    if (!seletor) return;

    const abas = [...seletor.querySelectorAll('[role="tab"]')];
    const indiceSelecionado = () => abas.findIndex((aba) => aba.getAttribute('aria-selected') === 'true');
    let alvo = indiceSelecionado();
    const mola = springValue(alvo, { stiffness: 230, damping: 17, mass: 0.85 });
    const pintar = (valor) => seletor.style.setProperty('--posicao-motion', valor);
    pintar(alvo);
    seletor.dataset.movimento = 'motion';
    mola.on('change', pintar);

    const selecao = new MutationObserver(() => {
      const indice = indiceSelecionado();
      if (indice < 0 || indice === alvo) return;
      alvo = indice;
      if (reduzir.matches) mola.jump(alvo);
      else mola.set(alvo);
    });
    selecao.observe(seletor, { subtree: true, attributeFilter: ['aria-selected'] });

    const ajustarPreferencia = () => { if (reduzir.matches) mola.jump(alvo); };
    reduzir.addEventListener('change', ajustarPreferencia);
    desmontar = () => {
      selecao.disconnect();
      reduzir.removeEventListener('change', ajustarPreferencia);
      mola.destroy();
    };
  }

  new MutationObserver(montar).observe(conteudo, { childList: true });
  montar();
}
