/**
 * hud.js — o enquadramento de instrumento, o retículo e a automontagem.
 *
 * Os três existem pela mesma razão: fazer a janela ser lida como o palco de um
 * instrumento, e não como uma página. É o que separa "um app financeiro com
 * tema escuro" de "a mesma coisa que a yTech".
 *
 * Nada aqui é fonte de informação. O HUD REPETE o que a tela já diz — regime,
 * competência, saldo — e o retículo REPETE o que a linha sob ele já mostra. Se
 * este arquivo inteiro não carregar, nenhum dado se perde: é a mesma regra do
 * `anim.js` e do `substrato.js`, e ela vale para toda a camada visual.
 */

import * as substrato from './substrato.js';
import * as som from './som.js';

const consultaReduzida = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
const reduzido = () => !!consultaReduzida?.matches;

// ---------------------------------------------------------------------------
// O retículo
// ---------------------------------------------------------------------------

const PARADO = 26;

/**
 * Duas rigidezes, e a diferença entre elas é o efeito inteiro.
 *
 * A POSIÇÃO persegue rápido, senão o retículo parece atrasado em relação à mão.
 * O TAMANHO acomoda devagar, e é isso que dá PESO ao momento em que ele se
 * prende a alguma coisa. Uma rigidez só para os dois deixa o movimento ou
 * borrachudo ou seco.
 */
const MOLA_POS = { k: 1500, c: 62, m: 0.32 };
const MOLA_TAM = { k: 420, c: 34, m: 0.5 };

function mola(valor, cfg) {
  return { v: valor, alvo: valor, vel: 0, ...cfg };
}

function integrar(s, dt) {
  // Integração semi-implícita de Euler. `dt` com teto: uma aba que volta do
  // background daria um passo enorme e a mola explodiria numa oscilação
  // visível de meio segundo.
  const passo = Math.min(dt, 0.032);
  const a = (-s.k * (s.v - s.alvo) - s.c * s.vel) / s.m;
  s.vel += a * passo;
  s.v += s.vel * passo;
  return s.v;
}

const CHAVE_RETICULO = 'financas.reticulo';

let reticulo = null;
let reticuloLigado = true;
/** Falso em toque ou com movimento reduzido: ali ele nunca chega a existir. */
let reticuloPossivel = false;

export function reticuloEstaLigado() {
  return reticuloLigado;
}

export function reticuloDisponivel() {
  return reticuloPossivel;
}

/**
 * Liga e desliga o retículo em runtime, e devolve o cursor do sistema.
 *
 * ⚠️ Ele é OPCIONAL por decisão, e não por timidez. O retículo esconde o
 * cursor nativo da página inteira, e isso é uma troca real: ele ganha em
 * leitura de linha (o rótulo carrega contraparte, categoria e valor sem o olho
 * sair da posição) e perde em tudo que o cursor do sistema já resolvia —
 * arrastar seleção de texto, mirar num alvo de 12px, e principalmente a
 * memória muscular de quem usa o app todo dia.
 *
 * Num app de dinheiro, "eu não consigo usar o mouse do meu jeito" é motivo
 * suficiente. A preferência persiste.
 */
export function definirReticulo(v) {
  reticuloLigado = Boolean(v) && reticuloPossivel;
  try {
    localStorage.setItem(CHAVE_RETICULO, Boolean(v) ? '1' : '0');
  } catch {
    /* sem localStorage a escolha vale só para esta aba — não é defeito */
  }
  document.body.dataset.reticulo = reticuloLigado ? 'on' : 'off';
  if (reticulo) reticulo.hidden = !reticuloLigado;
  som.tocar('clicar');
}

/**
 * ⚠️ Com o retículo DESLIGADO, o rótulo dele vira `title` nativo.
 *
 * Sem isto, desligar o cursor customizado levaria junto a informação que ele
 * carregava: `alvoDoReticulo` REMOVE o `title` de propósito, para não haver
 * dois balões sobre a mesma linha. A promoção acontece no `pointerover`, e não
 * na criação do nó, porque as telas são reconstruídas a cada navegação e a
 * preferência pode mudar no meio — decidir no momento do hover é o único ponto
 * em que os dois estados já são conhecidos.
 */
function promoverRotuloParaTitle(el) {
  if (el.hasAttribute('title')) return;
  const partes = [el.dataset.cursor, el.dataset.cursorValor].filter(Boolean);
  if (partes.length) el.title = partes.join(' · ');
}

/**
 * O cursor-retículo: um quadrado que se PRENDE ao elemento sob ele, assumindo
 * o tamanho dele mais 14px e mostrando um rótulo.
 *
 * ⚠️ Ele NÃO substitui o cursor quando o apontador é grosso (toque) ou quando o
 * sistema pediu menos movimento. Nos dois casos um cursor customizado é perda:
 * num tablet ele seria invisível e sem função, o que é defeito de
 * acessibilidade e não elegância.
 *
 * ⚠️ E a mola é integrada aqui, à mão, em vez de vir do `motion`. A API de
 * mola do motion que este efeito pede (`useSpring`) é do adaptador React; a
 * versão vanilla animaria de A para B, e o que este componente precisa é de um
 * alvo que MUDA a cada quadro. São quinze linhas, são determinísticas, e não
 * criam uma dependência para um caso que a biblioteca não cobre.
 */
export function iniciarReticulo() {
  const fino = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  reticuloPossivel = fino && !reduzido();

  /**
   * ⚠️ O DEFAULT É DESLIGADO, e essa é a correção de uma decisão minha.
   *
   * Eu o entreguei ligado porque ele é um dos comportamentos-assinatura da
   * identidade. Na primeira sessão de uso real a falta do mouse normal foi a
   * primeira coisa notada — e num app que se usa todo dia, a memória muscular
   * do cursor do sistema vale mais que um efeito, por melhor que ele seja.
   *
   * Ele continua a um clique de distância, em Aparência, e quem o liga uma vez
   * não precisa ligar de novo.
   */
  let escolhido = false;
  try {
    escolhido = localStorage.getItem(CHAVE_RETICULO) === '1';
  } catch {
    escolhido = false;
  }
  reticuloLigado = escolhido && reticuloPossivel;

  // A promoção do rótulo para `title` vale mesmo quando o retículo NUNCA vai
  // existir (toque, movimento reduzido) — ali ela é a única forma de o rótulo
  // chegar a alguém.
  window.addEventListener('pointerover', (e) => {
    if (reticuloLigado) return;
    const el = e.target?.closest?.('[data-cursor], [data-cursor-valor]');
    if (el) promoverRotuloParaTitle(el);
  }, true);

  if (!reticuloPossivel) {
    document.body.dataset.reticulo = 'off';
    return;
  }

  const no = document.createElement('div');
  no.className = 'reticulo';
  no.setAttribute('aria-hidden', 'true');
  no.style.opacity = '0';
  for (const c of ['se', 'sd', 'ie', 'id']) {
    const canto = document.createElement('span');
    canto.className = `reticulo__canto reticulo__canto--${c}`;
    no.append(canto);
  }
  const ponto = document.createElement('span');
  ponto.className = 'reticulo__ponto';
  const rotulo = document.createElement('span');
  rotulo.className = 'reticulo__rotulo';
  rotulo.hidden = true;
  no.append(ponto, rotulo);
  no.hidden = !reticuloLigado;
  document.body.append(no);
  document.body.dataset.reticulo = reticuloLigado ? 'on' : 'off';
  reticulo = no;

  const x = mola(-200, MOLA_POS);
  const y = mola(-200, MOLA_POS);
  const l = mola(PARADO, MOLA_TAM);
  const a = mola(PARADO, MOLA_TAM);

  let preso = null;
  let visivel = false;

  const sincronizar = (el) => {
    const r = el.getBoundingClientRect();
    x.alvo = r.left + r.width / 2;
    y.alvo = r.top + r.height / 2;
    l.alvo = r.width + 14;
    a.alvo = r.height + 14;
  };

  const mostrarRotulo = (el) => {
    const texto = el.dataset.cursor;
    const valor = el.dataset.cursorValor;
    if (!texto && !valor) {
      rotulo.hidden = true;
      return;
    }
    rotulo.replaceChildren();
    if (texto) rotulo.append(document.createTextNode(texto));
    if (valor) {
      const b = document.createElement('b');
      b.textContent = valor;
      rotulo.append(b);
    }
    rotulo.hidden = false;
  };

  window.addEventListener('pointermove', (e) => {
    if (!reticuloLigado || e.pointerType !== 'mouse') return;
    if (!visivel) {
      visivel = true;
      no.style.opacity = '1';
    }
    // ⚠️ Enquanto preso, a posição vem do ELEMENTO e não do ponteiro. É isso
    // que faz o retículo GRUDAR em vez de flutuar por cima.
    if (preso) return;
    x.alvo = e.clientX;
    y.alvo = e.clientY;
  }, { passive: true });

  window.addEventListener('pointerover', (e) => {
    if (!reticuloLigado) return;
    const el = e.target?.closest?.('[data-cursor], [data-cursor-valor]');
    if (!el || el === preso) return;
    preso = el;
    no.dataset.preso = 'true';
    mostrarRotulo(el);
    sincronizar(el);
    som.tocar('prender');
  }, true);

  window.addEventListener('pointerout', (e) => {
    if (!preso) return;
    const para = e.relatedTarget?.closest?.('[data-cursor], [data-cursor-valor]');
    if (para === preso) return;
    preso = null;
    no.dataset.preso = 'false';
    rotulo.hidden = true;
    l.alvo = PARADO;
    a.alvo = PARADO;
    x.alvo = e.clientX;
    y.alvo = e.clientY;
  }, true);

  window.addEventListener('pointerdown', () => { no.dataset.baixo = 'true'; });
  window.addEventListener('pointerup', () => { no.dataset.baixo = 'false'; });
  document.addEventListener('pointerleave', () => {
    visivel = false;
    no.style.opacity = '0';
  });

  let anterior = performance.now();
  const quadro = () => {
    requestAnimationFrame(quadro);
    const agora = performance.now();
    const dt = (agora - anterior) / 1000;
    anterior = agora;

    /**
     * ⚠️ Desligado, o laço não faz trabalho nenhum — mas continua VIVO.
     *
     * Matá-lo economizaria um `if` por quadro e custaria a religação: quem
     * liga o retículo em Aparência espera vê-lo na hora, e recriar o laço
     * exigiria um segundo caminho de inicialização, com a chance de os dois
     * divergirem. `anterior` é reancorado aqui para a mola não receber um
     * `dt` gigante e explodir no primeiro quadro depois de religar.
     */
    if (!reticuloLigado) return;

    // ⚠️ Reamarrar por quadro: o elemento preso PODE SE MOVER — o hover levanta
    // o cartão, a rolagem desloca a linha. Sem isto o retículo descola do que
    // está marcando, e o efeito vira defeito.
    if (preso instanceof HTMLElement) {
      if (preso.isConnected) sincronizar(preso);
      else {
        // A tela foi reconstruída sob o ponteiro (navegação por hash). Soltar,
        // senão o retículo fica preso a um nó órfão para sempre.
        preso = null;
        no.dataset.preso = 'false';
        rotulo.hidden = true;
        l.alvo = PARADO;
        a.alvo = PARADO;
      }
    }

    no.style.transform = `translate(${integrar(x, dt)}px, ${integrar(y, dt)}px)`;
    no.style.width = `${integrar(l, dt)}px`;
    no.style.height = `${integrar(a, dt)}px`;
  };
  requestAnimationFrame(quadro);
}

// ---------------------------------------------------------------------------
// O enquadramento
// ---------------------------------------------------------------------------

let leitura = null;

/**
 * Cantoneiras nos quatro cantos e a leitura inferior.
 *
 * ⚠️ TODO número técnico exibido aqui tem de ser VERDADEIRO. Na página
 * institucional a cota `1,42 Å` é o comprimento real da ligação C–C no
 * grafeno; aqui a régua é o saldo, a competência e o regime, lidos do estado
 * do app. Num app financeiro um número decorativo ao lado de um número real
 * contamina os dois — quem vê um "0.428 nm" inventado passa a duvidar do saldo
 * na linha ao lado.
 */
export function iniciarHud() {
  const hud = document.createElement('div');
  hud.className = 'hud';
  hud.setAttribute('aria-hidden', 'true');
  hud.innerHTML = `
    <svg class="hud__cantoneiras" viewBox="0 0 100 100" preserveAspectRatio="none">
      <path d="M0.6 7 V0.6 H7" />
      <path d="M93 0.6 H99.4 V7" />
      <path d="M99.4 93 V99.4 H93" />
      <path d="M7 99.4 H0.6 V93" />
    </svg>
    <div class="hud__leitura"></div>`;
  document.body.append(hud);
  leitura = hud.querySelector('.hud__leitura');

  const coord = celula('XY', '+0.000 +0.000', 'coord');
  leitura.append(coord.no);

  /**
   * ⚠️ A leitura é escrita DIRETO no DOM, nunca por re-render.
   *
   * Passar coordenada por um caminho que redesenha a árvore custaria 60+
   * atualizações por segundo para mexer em dois números — e o custo apareceria
   * como travada na rolagem, longe da causa.
   */
  const fmt = (n) => (n < 0 ? '' : '+') + n.toFixed(3);
  window.addEventListener('pointermove', (e) => {
    coord.valor.textContent = `${fmt((e.clientX / window.innerWidth) * 2 - 1)} ${fmt(-((e.clientY / window.innerHeight) * 2 - 1))}`;
  }, { passive: true });
}

function celula(chave, valor, modificador = '') {
  const no = document.createElement('span');
  no.className = `hud__celula${modificador ? ` hud__celula--${modificador}` : ''}`;
  const b = document.createElement('b');
  b.textContent = chave;
  const i = document.createElement('i');
  i.textContent = valor;
  no.append(b, i);
  return { no, valor: i };
}

/**
 * Escreve as células de estado do app na leitura inferior.
 *
 * Recebe pares `[chave, valor]` já formatados — este módulo não sabe formatar
 * dinheiro nem data, e não deveria: `formato.js` é o dono disso, e duplicar a
 * formatação aqui produziria o mesmo saldo escrito de dois jeitos na mesma
 * tela.
 */
export function definirLeitura(pares) {
  if (!leitura) return;
  const coord = leitura.querySelector('.hud__celula--coord');
  leitura.replaceChildren(...pares.map(([k, v]) => celula(k, v).no), coord ?? '');
}

// ---------------------------------------------------------------------------
// A automontagem
// ---------------------------------------------------------------------------

const CHAVE_SESSAO = 'financas.montou';

let bootNo = null;
let bootEtapas = [];
let bootBarra = null;
let bootPct = null;
let bootInicio = 0;
let bootSpan = 2500;
let bootFechado = false;
let bootRede = 0;

/**
 * A página não "carrega", ela se AUTOMONTA — que é literalmente o que
 * nanotecnologia faz. Os nós entram espalhados e assentam na rede hexagonal, e
 * o conteúdo só aparece quando a rede está estável.
 *
 * ⚠️ Neste app as linhas NÃO são decorativas: elas são as etapas reais da
 * subida — abrir a base, conferir integridade, ler contas, ler categorias.
 * A automontagem **é** a tela de carregamento, e ela diz a verdade.
 *
 * ⚠️ E ela tem um TETO RÍGIDO: se as etapas terminarem antes do tempo da
 * animação, a animação ACELERA para acompanhar, nunca o contrário. Ninguém
 * espera 2,5 s de enfeite para ver o próprio saldo.
 *
 * Três coisas que a impedem de ser obstáculo, herdadas da página:
 *   · quem pediu menos movimento nunca a vê;
 *   · qualquer clique, tecla ou rolagem acelera 8× em vez de cortar seco —
 *     cortar perde a informação de que havia algo acontecendo;
 *   · na segunda abertura da sessão ela dura um terço.
 */
export function iniciarMontagem(etapas) {
  if (reduzido()) {
    substrato.montagem(1);
    bootFechado = true;
    return;
  }

  let repetida = false;
  try {
    repetida = sessionStorage.getItem(CHAVE_SESSAO) === '1';
    sessionStorage.setItem(CHAVE_SESSAO, '1');
  } catch {
    /* sem sessionStorage, a montagem completa toca — não é defeito */
  }
  bootSpan = repetida ? 900 : 2500;

  document.body.dataset.montando = 'true';
  bootEtapas = etapas.map((e) => ({ ...e, no: null }));

  const no = document.createElement('div');
  no.className = 'boot';
  no.setAttribute('role', 'status');
  no.setAttribute('aria-live', 'polite');

  const interior = document.createElement('div');
  interior.className = 'boot__interior';

  const cabeca = document.createElement('div');
  cabeca.className = 'boot__cabeca';
  const marca = document.createElement('span');
  marca.className = 'boot__marca';
  marca.textContent = 'y';
  const titulo = document.createElement('span');
  titulo.className = 'boot__titulo';
  titulo.textContent = 'yFinnance · montando';
  cabeca.append(marca, titulo);

  const lista = document.createElement('ol');
  lista.className = 'boot__linhas';
  for (const etapa of bootEtapas) {
    const li = document.createElement('li');
    li.className = 'boot__linha';
    li.dataset.estado = 'espera';
    const i = document.createElement('i');
    li.append(i, document.createTextNode(etapa.texto));
    const em = document.createElement('em');
    li.append(em);
    etapa.no = li;
    etapa.nota = em;
    lista.append(li);
  }

  const barra = document.createElement('div');
  barra.className = 'boot__barra';
  bootBarra = document.createElement('i');
  barra.append(bootBarra);

  const pe = document.createElement('div');
  pe.className = 'boot__pe';
  bootPct = document.createElement('span');
  bootPct.textContent = '000%';
  const pular = document.createElement('span');
  pular.className = 'boot__pular';
  pular.textContent = 'clique para acelerar';
  pe.append(bootPct, pular);

  interior.append(cabeca, lista, barra, pe);
  no.append(interior);
  document.body.append(no);
  bootNo = no;
  bootInicio = performance.now();

  som.tocar('montar');

  let escala = 1;
  const acelerar = () => { escala = 8; };
  window.addEventListener('pointerdown', acelerar, { once: true });
  window.addEventListener('keydown', acelerar, { once: true });
  window.addEventListener('wheel', acelerar, { once: true, passive: true });

  /**
   * ⛔ REDE DE SEGURANÇA, e não refinamento. Medido: sem ela, o app fica em
   * BRANCO PARA SEMPRE numa aba em segundo plano.
   *
   * A montagem esconde o conteúdo (`body[data-montando] .app { visibility:
   * hidden }`) e o progresso é movido por `requestAnimationFrame` — que o
   * navegador **não dispara** enquanto a página não compõe quadros. Medido
   * numa aba oculta: `pct: 000%`, `visibility: hidden`, indefinidamente.
   *
   * E o gatilho é banal: `iniciar.bat` abre o navegador, e basta a janela
   * nascer atrás de outra, ou o usuário trocar de aba nos dois segundos da
   * subida. O que ele encontra ao voltar é um app que "não abriu".
   *
   * É a MESMA armadilha que `anim.contar` já documenta — animação interrompida
   * deixando na tela um estado que não é o correto —, aqui numa forma pior:
   * lá sobra um número parcial, aqui não sobra nada.
   *
   * São duas redes, e as duas são necessárias:
   *   1. `setTimeout`, que corre com o relógio de parede e não depende de
   *      quadro nenhum;
   *   2. `visibilitychange`, que fecha na hora — animar para uma aba que
   *      ninguém está vendo não tem propósito.
   */
  const armarRede = () => {
    clearTimeout(bootRede);
    bootRede = setTimeout(fecharMontagem, bootSpan + 600);
  };
  armarRede();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) fecharMontagem();
  }, { once: true });
  if (document.hidden) {
    fecharMontagem();
    return;
  }

  /**
   * ⚠️ O progresso é derivado do RELÓGIO, não acumulado quadro a quadro.
   *
   * Acumular `dt` faz o progresso depender de quantos quadros rodaram, então
   * uma aba estrangulada avança devagar mesmo com o tempo passando — e ao
   * voltar do background ela ainda precisaria de 2,5 s de quadros. Derivar do
   * relógio faz a barra refletir o tempo real, que é o que ela promete.
   *
   * `deslocamento` existe porque acelerar 8× tem de encurtar o que FALTA, sem
   * fazer a barra pular para trás.
   */
  let deslocamento = 0;
  let escalaAnterior = 1;
  const quadro = () => {
    if (bootFechado) return;
    const agora = performance.now();
    if (escala !== escalaAnterior) {
      // Reancorar: o tempo já decorrido conta pelo fator antigo.
      deslocamento = (agora - bootInicio) * escalaAnterior - (agora - bootInicio) * escala + deslocamento;
      escalaAnterior = escala;
    }
    const decorrido = (agora - bootInicio) * escala + deslocamento;
    const progresso = Math.min(decorrido / bootSpan, 1);

    substrato.montagem(progresso);
    if (bootBarra) bootBarra.style.transform = `scaleX(${progresso})`;
    if (bootPct) bootPct.textContent = `${String(Math.round(progresso * 100)).padStart(3, '0')}%`;

    if (progresso >= 1) fecharMontagem();
    else requestAnimationFrame(quadro);
  };
  requestAnimationFrame(quadro);
}

/** Marca uma etapa. `estado`: 'fazendo' · 'feita' · 'falhou'. */
export function marcarEtapa(id, estado, nota = '') {
  const etapa = bootEtapas.find((e) => e.id === id);
  if (!etapa?.no) return;
  etapa.no.dataset.estado = estado;
  if (nota) etapa.nota.textContent = nota;
}

/**
 * Chamado quando o app terminou de subir de verdade.
 *
 * ⚠️ Ele ACELERA o resto da animação em vez de cortar: cortar seco perderia a
 * informação de que havia algo acontecendo, e o usuário não entende o que
 * pulou. Mas o teto é curto — 380 ms — porque a partir daqui a espera é pura
 * decoração e o saldo já está pronto do outro lado.
 */
export function terminarMontagem() {
  if (bootFechado || !bootNo) return;
  const decorrido = performance.now() - bootInicio;
  const restante = Math.max(0, bootSpan - decorrido);
  bootSpan = decorrido + Math.min(restante, 380);
  // A rede de segurança tem de encolher junto: ela foi armada para o span
  // antigo, e deixá-la lá manteria o app escondido além do necessário no
  // caminho em que o `rAF` não roda.
  clearTimeout(bootRede);
  bootRede = setTimeout(fecharMontagem, Math.max(0, bootSpan - decorrido) + 600);
}

function fecharMontagem() {
  if (bootFechado) return;
  bootFechado = true;
  clearTimeout(bootRede);
  // ⚠️ O conteúdo é revelado ANTES de qualquer animação de saída. Se o
  // `substrato` ou o `som` lançarem daqui para baixo, o app já está visível —
  // a ordem inversa deixaria uma exceção escondendo a tela inteira.
  delete document.body.dataset.montando;
  substrato.montagem(1);
  // O pulso no instante em que a rede fecha: a corrente atravessa a malha
  // recém-montada, e é o que faz a montagem parecer TERMINAR em algo.
  substrato.pulsarCentro();
  som.tocar('abrir');
  const no = bootNo;
  bootNo = null;
  no.style.transition = 'opacity 420ms var(--ease-out)';
  no.style.opacity = '0';
  setTimeout(() => no.remove(), 460);
}
