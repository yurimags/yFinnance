/**
 * anim.js — a ÚNICA porta para as bibliotecas de animação (ADR-0030).
 *
 * `motion.js`, `gsap.js` e `anime.js` são builds UMD carregados por `<script
 * defer>` no `index.html` e expõem `Motion`, `gsap` e `anime` no escopo
 * global. Nada no app toca esses globais direto: tudo passa por aqui.
 *
 * Por que uma camada só, com dois consumidores reais já no dia um:
 *
 *  1. **Degradar sem quebrar.** Se um arquivo faltar — repositório clonado
 *     sem `vendor/`, bloqueio de script, o que for — o app continua
 *     funcionando, só sem a animação. Nenhuma tela pode depender de uma
 *     biblioteca para MOSTRAR o número.
 *  2. **`prefers-reduced-motion` num lugar só.** A verificação vive aqui;
 *     nenhuma tela precisa lembrar dela.
 *  3. **Três APIs diferentes não se espalham pelas telas.** `telas.js` chama
 *     `surgir`, `contar`, `crescer` — não `Motion.animate`, `anime.timeline`
 *     e `gsap.fromTo` misturados no mesmo arquivo.
 *
 * Regra que vale para tudo aqui: **nenhuma animação pode atrasar a leitura de
 * um número.** O valor final é escrito no DOM antes de a animação começar, e
 * o estado de repouso é sempre o estado correto.
 */

const M = globalThis.Motion ?? null;
const G = globalThis.gsap ?? null;
const A = globalThis.anime ?? null;

/** Qual biblioteca está de pé. Aparece em Ajustes. */
export const disponiveis = {
  motion: !!M?.animate,
  gsap: !!G?.fromTo,
  anime: !!(A?.animate || A?.default),
};

/** anime.js v4 exporta `animate`; a v3 era função direta. */
const animeAnimate = A?.animate ?? (typeof A === 'function' ? null : null);

const consultaReduzida = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

/**
 * Movimento é decoração. Quem pediu para reduzir recebe o estado final, sem
 * transição — e a consulta é relida a cada chamada, porque a preferência do
 * sistema muda sem recarregar a página.
 */
export function reduzido() {
  return !!consultaReduzida?.matches;
}

// ---------------------------------------------------------------------------
// Entrada de conteúdo — Motion
// ---------------------------------------------------------------------------

/**
 * Entrada escalonada dos blocos de uma tela.
 *
 * O deslocamento é pequeno (8px) e a duração curta: numa tela que troca a cada
 * clique, animação longa vira espera. O `stagger` para no 8º elemento — depois
 * disso ele só atrasaria o que está fora da dobra.
 */
export function surgir(nos, { distancia = 8, duracao = 0.32, intervalo = 0.035 } = {}) {
  const lista = [...(nos?.length !== undefined ? nos : [nos])].filter(Boolean);
  if (lista.length === 0 || reduzido() || !disponiveis.motion) return;

  for (const [i, no] of lista.entries()) {
    M.animate(
      no,
      { opacity: [0, 1], transform: [`translateY(${distancia}px)`, 'translateY(0px)'] },
      { duration: duracao, delay: Math.min(i, 8) * intervalo, easing: [0.22, 0.7, 0.3, 1] },
    );
  }
}

/** Entrada do modal: escala sutil + fade. Sem mola — diálogo não deve quicar. */
export function abrirModal(fundo, caixa) {
  if (reduzido() || !disponiveis.motion) return;
  M.animate(fundo, { opacity: [0, 1] }, { duration: 0.16 });
  M.animate(
    caixa,
    { opacity: [0, 1], transform: ['scale(0.985) translateY(6px)', 'scale(1) translateY(0px)'] },
    { duration: 0.22, easing: [0.22, 0.7, 0.3, 1] },
  );
}

/** Aviso flutuante entrando pela direita, com mola curta. */
export function entrarAviso(no) {
  if (reduzido() || !disponiveis.motion) return;
  M.animate(
    no,
    { opacity: [0, 1], transform: ['translateX(16px)', 'translateX(0px)'] },
    { type: 'spring', stiffness: 420, damping: 32 },
  );
}

export function sairAviso(no) {
  if (reduzido() || !disponiveis.motion) return Promise.resolve();
  return M.animate(
    no,
    { opacity: [1, 0], transform: ['translateX(0px)', 'translateX(16px)'] },
    { duration: 0.18 },
  ).finished?.catch(() => {});
}

// ---------------------------------------------------------------------------
// Números — anime.js
// ---------------------------------------------------------------------------

/**
 * Conta um valor monetário até o final.
 *
 * `formatar` recebe CENTAVOS inteiros a cada quadro — a interpolação acontece
 * em centavos, nunca em reais fracionários, então nenhum quadro mostra um
 * valor que não existe em dinheiro.
 *
 * O texto final é escrito ANTES de animar: se a biblioteca faltar, se o
 * usuário pediu movimento reduzido, ou se a animação for interrompida, o que
 * fica na tela é o número certo.
 */
export function contar(no, centavos, formatar, { duracao = 620 } = {}) {
  const alvo = Number(centavos) || 0;
  const final = formatar(alvo);
  no.textContent = final;

  // Aba oculta: o motor de animação é estrangulado pelo navegador (medido: 4
  // quadros em 2 s). Nem começa — o número certo já está na tela.
  if (reduzido() || !animeAnimate || document.hidden || Math.abs(alvo) < 100) return;

  const estado = { v: 0 };
  const parar = () => { no.textContent = final; };

  /**
   * REDE DE SEGURANÇA, e não refinamento.
   *
   * `contar` escreve o valor final e DEPOIS anima a partir do zero. Se a
   * animação travar no meio — aba escondida, `rAF` estrangulado, motor pausado
   * — o que sobra na tela é um valor PARCIAL, ou seja, um número errado. Num
   * app financeiro isso é pior do que não animar.
   *
   * Este temporizador garante o valor correto mesmo que nenhum quadro rode.
   */
  const rede = setTimeout(parar, duracao + 400);
  document.addEventListener('visibilitychange', parar, { once: true });

  animeAnimate(estado, {
    v: alvo,
    duration: duracao,
    ease: 'outExpo',
    onUpdate: () => { no.textContent = formatar(Math.round(estado.v)); },
    onComplete: () => { clearTimeout(rede); parar(); },
  });
}

// ---------------------------------------------------------------------------
// Gráficos e barras — GSAP
// ---------------------------------------------------------------------------

/**
 * Barras de gráfico crescendo a partir do eixo.
 *
 * `transformOrigin` na base é o ponto: uma barra que cresce do centro sugere
 * que o valor "apareceu", e uma que cresce do eixo mostra a leitura correta —
 * a distância até a linha do zero é a grandeza.
 */
export function crescer(nos, { de = 'bottom', duracao = 0.5 } = {}) {
  const lista = [...(nos?.length !== undefined ? nos : [nos])].filter(Boolean);
  if (lista.length === 0 || reduzido() || !disponiveis.gsap) return;

  G.fromTo(
    lista,
    { scaleY: 0, transformOrigin: de === 'top' ? 'center top' : 'center bottom' },
    { scaleY: 1, duration: duracao, ease: 'power3.out', stagger: { amount: Math.min(0.35, lista.length * 0.02) } },
  );
}

/** Barra de progresso preenchendo até a fração final. */
export function preencher(no, fracao) {
  const alvo = `${(Math.max(0, Math.min(1, fracao)) * 100).toFixed(2)}%`;
  no.style.width = alvo;
  if (reduzido() || !disponiveis.gsap) return;
  G.fromTo(no, { width: '0%' }, { width: alvo, duration: 0.55, ease: 'power2.out' });
}

/**
 * Chama a atenção para um número que acabou de mudar por ação minha.
 * Só cor e peso — nada de sacudir: em app financeiro, movimento brusco num
 * valor sugere erro.
 */
export function destacar(no) {
  if (reduzido() || !disponiveis.gsap) return;
  G.fromTo(no, { backgroundColor: 'var(--realce-forte)' }, { backgroundColor: 'transparent', duration: 1.1, ease: 'power2.out' });
}
