const ATIVA = ':scope > a[aria-current]:not([aria-current="false"])';
const TRANSICAO = { duration: 0.26, ease: [0.22, 0.76, 0.32, 1] };

function caixa(aba) {
  return { x: aba.offsetLeft, y: aba.offsetTop, largura: aba.offsetWidth, altura: aba.offsetHeight };
}

function rotularSubabas(nav) {
  for (const link of nav.querySelectorAll(':scope > a')) {
    const texto = [...link.childNodes].find((no) => no.nodeType === Node.TEXT_NODE && no.textContent.trim());
    if (!texto) continue;
    const rotulo = document.createElement('span');
    rotulo.className = 'motion-rotulo-aba';
    texto.replaceWith(rotulo);
    rotulo.append(texto);
  }
  nav.dataset.motionSubabas = '';
}

function criarIndicador(nav, animate, reduzir, { anterior, subabas = false } = {}) {
  if (subabas) rotularSubabas(nav);
  const marca = anterior?.marca ?? document.createElement('span');
  marca.className = 'motion-marca-aba';
  marca.setAttribute('aria-hidden', 'true');
  marca.hidden = !anterior?.pintada;
  nav.prepend(marca);
  nav.dataset.motionIndicador = '';
  if (anterior) nav.scrollLeft = anterior.rolagem;

  let destino;
  let pintada = anterior?.pintada;
  let hash = anterior?.hash;
  let rolagem = nav.scrollLeft;
  let controle;

  function posicionar(posicao) {
    pintada = posicao;
    marca.style.transform = `translate(${posicao.x}px, ${posicao.y}px)`;
    marca.style.width = `${posicao.largura}px`;
    marca.style.height = `${posicao.altura}px`;
  }

  function atualizar() {
    const ativa = nav.querySelector(ATIVA);
    if (!ativa || !nav.getClientRects().length) {
      marca.hidden = true;
      destino = null;
      controle?.stop();
      return;
    }

    if (marca.parentElement !== nav) {
      nav.prepend(marca);
      marca.hidden = true;
      destino = null;
    }
    const nova = caixa(ativa);
    const mudouAba = hash !== ativa.hash;
    const chaves = Object.keys(nova);
    if (!mudouAba && destino && chaves.every((chave) => nova[chave] === destino[chave])) return;

    const podeDeslizar = mudouAba && !marca.hidden && pintada && !reduzir.matches;
    marca.hidden = false;
    controle?.stop();
    controle = null;

    if (podeDeslizar) {
      const inicio = pintada;
      controle = animate(0, 1, {
        ...TRANSICAO,
        onUpdate: (progresso) => posicionar(Object.fromEntries(chaves.map((chave) =>
          [chave, inicio[chave] + (nova[chave] - inicio[chave]) * progresso]))),
      });
    } else {
      posicionar(nova);
    }

    hash = ativa.hash;
    destino = nova;
  }

  const registrarRolagem = () => { rolagem = nav.scrollLeft; };
  nav.addEventListener('scroll', registrarRolagem, { passive: true });
  const redimensionar = new ResizeObserver(atualizar);
  redimensionar.observe(nav);
  const selecao = new MutationObserver(atualizar);
  selecao.observe(nav, { childList: true, subtree: true, attributeFilter: ['aria-current'] });
  atualizar();

  return {
    nav,
    get estado() { return { marca, hash, pintada, rolagem }; },
    parar() {
      controle?.stop();
      controle = null;
      if (destino) posicionar(destino);
    },
    desmontar() {
      nav.removeEventListener('scroll', registrarRolagem);
      redimensionar.disconnect();
      selecao.disconnect();
      controle?.stop();
    },
  };
}

export function iniciarIndicadores(animate, reduzir) {
  const principais = ['#menu', '.barra-inferior'].map((seletor) =>
    criarIndicador(document.querySelector(seletor), animate, reduzir));
  let interno, grupoInterno, observarExtrato;

  function selecionarInternas(nav, grupo) {
    observarExtrato?.disconnect();
    if (nav !== interno?.nav) {
      const anterior = grupo === grupoInterno ? interno?.estado : null;
      interno?.desmontar();
      interno = nav ? criarIndicador(nav, animate, reduzir, { subabas: true, anterior }) : null;
    }
    grupoInterno = grupo;

    // O selo de pendências pode substituir apenas a barra do Extrato.
    if (grupo === 'extrato' && nav) {
      const tela = nav.parentElement;
      observarExtrato = new MutationObserver(() => {
        const atual = tela.querySelector(':scope > .lancamentos__abas');
        if (atual !== interno?.nav) selecionarInternas(atual, 'extrato');
      });
      observarExtrato.observe(tela, { childList: true });
    }
  }

  reduzir.addEventListener('change', () => {
    if (!reduzir.matches) return;
    principais.forEach((indicador) => indicador.parar());
    interno?.parar();
  });
  return selecionarInternas;
}
