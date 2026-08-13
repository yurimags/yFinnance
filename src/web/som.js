/**
 * som.js — síntese de UI por WebAudio. ZERO arquivo de áudio.
 *
 * Nenhum `.wav`, nenhum `.mp3`, nenhuma requisição: cada voz é um oscilador com
 * envelope e filtro. Isso não é virtuosismo — é o que mantém a restrição 2.1
 * intacta. Um pacote de sons seria um diretório de ativos a servir, versionar e
 * licenciar; aqui são 40 linhas de matemática.
 *
 * ⚠️ DESLIGADO por default, e isso não é timidez: som que toca sem ser pedido é
 * defeito. E o navegador bloqueia o `AudioContext` antes do primeiro gesto de
 * qualquer forma — o contexto só nasce quando o usuário liga o interruptor, que
 * já é o gesto.
 *
 * O interruptor vive em Ajustes, ao lado de tema e cor.
 */

const CHAVE = 'financas.som';

let ctx = null;
let mestre = null;
let ligado = false;

/** Piso de intervalo entre sons. Sem isto, varrer uma tabela METRALHA. */
let ultimoEm = 0;

function garantir() {
  if (!ligado) return false;
  if (ctx) return true;
  const Ctor = window.AudioContext ?? window.webkitAudioContext;
  if (!Ctor) return false;
  try {
    ctx = new Ctor();
    mestre = ctx.createGain();
    // Volume proposital de INSTRUMENTO, não de notificação. Este app é usado
    // em silêncio, e um som que se anuncia vira o motivo de desligar tudo.
    mestre.gain.value = 0.055;
    mestre.connect(ctx.destination);
    return true;
  } catch {
    ctx = null;
    return false;
  }
}

export function estaLigado() {
  return ligado;
}

export function definirLigado(v) {
  ligado = Boolean(v);
  try {
    localStorage.setItem(CHAVE, ligado ? '1' : '0');
  } catch {
    /* sem localStorage a preferência vale só para esta aba — não é defeito */
  }
  if (!ligado) return;
  if (garantir() && ctx?.state === 'suspended') void ctx.resume();
  // ⚠️ O clique que LIGA o som precisa soar; o que desliga, não. Sem isto o
  // usuário liga e não recebe confirmação nenhuma de que funcionou.
  tocar('abrir');
}

export function iniciar() {
  try {
    ligado = localStorage.getItem(CHAVE) === '1';
  } catch {
    ligado = false;
  }
}

/**
 * As vozes.
 *
 * Seis vêm da página institucional e mantêm o timbre exato — é o que faz o app
 * SOAR como a mesma casa. Cinco são deste app, e existem porque carregam
 * informação; som que só confirma clique não vale o incômodo.
 *
 * ⚠️ `estourar` é o ÚNICO timbre dissonante do conjunto (um trítono descendente
 * em onda quadrada). Ele é reservado ao orçamento passando do teto, e é o único
 * lugar do app em que o som diz "isto está errado". Gastá-lo em qualquer outra
 * coisa o transformaria em ruído, e a próxima vez que importasse ninguém
 * ouviria.
 */
const VOZES = {
  // -- herdadas da yTech --------------------------------------------------
  passar:  { de: 2100, para: 2100, dur: 0.03, tipo: 'square',   ganho: 0.18, piso: 45 },
  clicar:  { de: 880,  para: 1760, dur: 0.07, tipo: 'triangle', ganho: 0.6,  piso: 30 },
  prender: { de: 1450, para: 980,  dur: 0.06, tipo: 'square',   ganho: 0.32, piso: 30 },
  abrir:   { de: 420,  para: 1180, dur: 0.16, tipo: 'triangle', ganho: 0.7,  piso: 0 },
  fechar:  { de: 1180, para: 380,  dur: 0.13, tipo: 'triangle', ganho: 0.55, piso: 0 },
  montar:  { de: 180,  para: 1320, dur: 0.5,  tipo: 'sawtooth', ganho: 0.45, piso: 0 },

  // -- deste app ----------------------------------------------------------
  /** Transação gravada. Curto e seco: acontece dezenas de vezes por sessão. */
  lancar:    { de: 640,  para: 1280, dur: 0.09, tipo: 'triangle', ganho: 0.5,  piso: 60 },
  /** Par confirmado na importação. Um ENCAIXE — duas notas que fecham. */
  conciliar: { de: 990,  para: 1480, dur: 0.11, tipo: 'sine',     ganho: 0.62, piso: 40 },
  /** Fatura paga, parcelamento encerrado. Grave para agudo, resolvido. */
  quitar:    { de: 330,  para: 990,  dur: 0.22, tipo: 'triangle', ganho: 0.66, piso: 0 },
  /** Lote de importação concluído. */
  importar:  { de: 520,  para: 1560, dur: 0.3,  tipo: 'sawtooth', ganho: 0.5,  piso: 0 },
  /** Orçamento passou do teto. O único dissonante. */
  estourar:  { de: 740,  para: 523,  dur: 0.26, tipo: 'square',   ganho: 0.42, piso: 0 },
};

export function tocar(voz) {
  if (!garantir() || !ctx || !mestre) return;
  const forma = VOZES[voz];
  if (!forma) return;

  const agora = performance.now();
  if (forma.piso && agora - ultimoEm < forma.piso) return;
  ultimoEm = agora;

  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const ganho = ctx.createGain();
  const lp = ctx.createBiquadFilter();

  lp.type = 'lowpass';
  lp.frequency.value = 4200;

  osc.type = forma.tipo;
  osc.frequency.setValueAtTime(forma.de, t);
  if (forma.para !== forma.de) osc.frequency.exponentialRampToValueAtTime(forma.para, t + forma.dur);

  // ⚠️ Ataque de 4 ms: instantâneo ao ouvido, e sem o ESTALO que o degrau em
  // zero produz. `exponentialRampToValueAtTime` não aceita zero, e é por isso
  // que os extremos são 0.0001 e não 0.
  ganho.gain.setValueAtTime(0.0001, t);
  ganho.gain.exponentialRampToValueAtTime(forma.ganho, t + 0.004);
  ganho.gain.exponentialRampToValueAtTime(0.0001, t + forma.dur);

  osc.connect(ganho);
  ganho.connect(lp);
  lp.connect(mestre);

  osc.start(t);
  osc.stop(t + forma.dur + 0.02);
  // ⚠️ Sem o `disconnect` no fim, cada som deixa um nó vivo no grafo. Numa
  // sessão longa isso é um vazamento que só aparece como travada.
  osc.onended = () => {
    osc.disconnect();
    ganho.disconnect();
    lp.disconnect();
  };
}
