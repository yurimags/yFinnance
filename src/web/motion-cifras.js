import { idiomaAtual, t } from './idioma.js';
import { numero, paraCentavos } from './formato.js';
import { partirValor, valoresOcultos } from './pecas.js';

const REAIS = /(?:[+−-][ \u00a0]*)?R\$[ \u00a0]*\d+(?:\.\d{3})*,\d{2}/g;
const REAIS_EN = /(?:[+−-][ \u00a0]*)?R\$[ \u00a0]*\d+(?:,\d{3})*\.\d{2}/g;
const FRACIONADO = '.valor-grande__numero[aria-label]';
const IGNORAR = [
  '.motion-cifra', '.motion-cifra-grupo', '[aria-hidden="true"]', '[role="status"]',
  '[role="alert"]', '[aria-live]', '[data-cifras-estaticas]', '[contenteditable]', 'input', 'textarea',
  'select', 'option', 'svg', 'canvas', 'script', 'style',
].join(', ');

function lerCentavos(texto) {
  try { return paraCentavos(texto.replace('−', '-')); } catch { return null; }
}

function criarCamadas(alvo, texto = null) {
  const final = document.createElement('span');
  final.className = 'motion-cifra-final';
  if (texto === null) final.append(...alvo.childNodes);
  else final.textContent = texto;

  const visual = final.cloneNode(true);
  visual.className = 'motion-cifra-visual';
  visual.setAttribute('aria-hidden', 'true');
  alvo.classList.add('motion-cifra');
  alvo.append(final, visual);
  return { final, visual };
}

function cifrasDoTexto(no) {
  const texto = no.data;
  const grupo = document.createElement('span');
  grupo.className = 'motion-cifra-grupo';
  const valores = [];
  let posicao = 0;
  for (const trecho of texto.matchAll(idiomaAtual() === 'en-US' ? REAIS_EN : REAIS)) {
    const valor = trecho[0];
    const centavos = lerCentavos(valor);
    if (!centavos) continue;
    const prefixo = valor.slice(0, valor.search(/\d/));
    grupo.append(texto.slice(posicao, trecho.index));
    const cifra = document.createElement('span');
    cifra.className = 'motion-cifra-em-linha';
    const { visual } = criarCamadas(cifra, valor);
    grupo.append(cifra);
    valores.push({
      centavos,
      pintar: (parcial) => { visual.textContent = prefixo + numero(Math.abs(parcial)); },
    });
    posicao = trecho.index + valor.length;
  }
  if (!valores.length) return null;
  grupo.append(texto.slice(posicao));
  no.replaceWith(grupo);
  return { valores, remover: () => grupo.replaceWith(no) };
}

function cifraFracionada(alvo) {
  const centavos = lerCentavos(alvo.getAttribute('aria-label'));
  if (!centavos) return null;
  const { final, visual } = criarCamadas(alvo);
  const [, inteiro, decimais] = visual.children;
  return {
    valores: [{
      centavos,
      pintar(parcial) {
        const valor = partirValor(parcial);
        inteiro.textContent = valor.inteiro;
        decimais.textContent = t(',', '.') + valor.centavos;
      },
    }],
    remover() {
      alvo.classList.remove('motion-cifra');
      visual.remove();
      final.replaceWith(...final.childNodes);
    },
  };
}

export function iniciarCifras(animate, reduzir) {
  const pendentes = new Map();
  const vistos = new WeakMap();
  const cancelar = new Set();
  const podeAnimar = () => !reduzir.matches && !document.hidden
    && !document.body.classList.contains('valores-ocultos')
    && !valoresOcultos();

  function registrar(no) {
    const pai = no.parentElement;
    if (!pai?.closest('#conteudo, dialog') || pai.closest(IGNORAR)) return;
    const fracionado = pai.closest(FRACIONADO);
    if (!fracionado && !no.data.includes('R$')) return;
    const parte = fracionado ?? no;
    const texto = fracionado?.getAttribute('aria-label') ?? no.data;
    if (!texto || vistos.get(parte) === texto) return;
    const alvo = fracionado ?? pai;
    const grupo = pendentes.get(alvo);
    if (grupo) grupo.add(parte);
    else {
      pendentes.set(alvo, new Set([parte]));
      visibilidade.observe(alvo);
    }
  }

  function ler(no) {
    if (no.nodeType === Node.TEXT_NODE) return registrar(no);
    if (no.nodeType !== Node.ELEMENT_NODE || no.closest(IGNORAR)) return;
    const filhos = document.createTreeWalker(no, NodeFilter.SHOW_TEXT);
    for (let texto = filhos.nextNode(); texto; texto = filhos.nextNode()) registrar(texto);
  }

  function animar(partes) {
    if (!partes.length) return;
    const valores = partes.flatMap(({ valores }) => valores);
    for (const valor of valores) valor.pintar(0);
    let finalizada = false;
    let rede;
    let controle;
    const finalizar = () => {
      if (finalizada) return;
      finalizada = true;
      clearTimeout(rede);
      for (const parte of partes) parte.remover();
      cancelar.delete(interromper);
    };
    function interromper() {
      controle?.stop();
      finalizar();
    }
    cancelar.add(interromper);
    try {
      controle = animate(0, 1, {
      duration: 0.48,
      ease: [0.2, 0.65, 0.25, 1],
      onUpdate: (progresso) => {
        if (finalizada) return;
        for (const valor of valores) valor.pintar(Math.round(valor.centavos * progresso));
      },
      onComplete: finalizar,
      });
      // O número final já está no DOM. Um motor pausado não deixa a camada
      // visual presa num valor parcial, mesmo sem novos quadros de animação.
      if (!finalizada) rede = setTimeout(interromper, 880);
    } catch {
      interromper();
    }
  }

  const visibilidade = new IntersectionObserver((entradas) => {
    const partes = [];
    const habilitada = podeAnimar();
    for (const { target, isIntersecting } of entradas) {
      if (!isIntersecting) continue;
      const encontrados = pendentes.get(target);
      visibilidade.unobserve(target);
      pendentes.delete(target);
      for (const no of encontrados ?? []) {
        if (!no.isConnected) continue;
        const fracionado = no.nodeType === Node.ELEMENT_NODE;
        const texto = fracionado ? no.getAttribute('aria-label') : no.data;
        if (!texto || vistos.get(no) === texto) continue;
        vistos.set(no, texto);
        if (!habilitada) continue;
        const parte = fracionado ? cifraFracionada(no) : cifrasDoTexto(no);
        if (parte) partes.push(parte);
      }
    }
    animar(partes);
  });

  const mutacoes = new MutationObserver((registros) => {
    let houveRemocao = false;
    for (const registro of registros) {
      const alvo = registro.target.nodeType === Node.ELEMENT_NODE ? registro.target : registro.target.parentElement;
      if (alvo?.closest(IGNORAR)) continue;
      if (registro.type === 'characterData') ler(registro.target);
      else for (const no of registro.addedNodes) ler(no);
      houveRemocao ||= registro.removedNodes.length > 0;
    }
    if (houveRemocao) for (const alvo of pendentes.keys()) {
      if (alvo.isConnected) continue;
      visibilidade.unobserve(alvo);
      pendentes.delete(alvo);
    }
  });
  mutacoes.observe(document.body, { childList: true, subtree: true, characterData: true });
  for (const escopo of document.querySelectorAll('#conteudo, dialog')) ler(escopo);

  const respeitarPreferencias = () => {
    if (!podeAnimar()) for (const interromper of cancelar) interromper();
  };
  reduzir.addEventListener('change', respeitarPreferencias);
  document.addEventListener('visibilitychange', respeitarPreferencias);
  new MutationObserver(respeitarPreferencias).observe(document.body, { attributeFilter: ['class'] });
}
