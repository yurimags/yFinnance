/**
 * substrato.js — a malha de grafeno em WebGL, e a ÚNICA porta para o three.
 *
 * Irmão de `anim.js`, com a mesma regra de ouro escrita no cabeçalho dele:
 *
 *   **Nenhuma tela pode depender de uma biblioteca para MOSTRAR o número.**
 *
 * Ele nasceu separado de `anim.js` de propósito. `anim.js` tem cinco funções
 * sem estado: recebem um nó, animam, acabam. O substrato tem CICLO DE VIDA
 * (criar, redimensionar, pausar, destruir), estado contínuo e um laço de
 * render — isso não é "mais uma função de animação", e enfiá-lo lá dentro
 * transformaria uma camada fina de 191 linhas numa classe com laço.
 *
 * ⚠️ O three entra por `import()` DINÂMICO, e não por `<script defer>` como as
 * outras três bibliotecas. Dois motivos, e o primeiro é que não havia escolha:
 * o three abandonou o build UMD na r160 e só publica ESM. O segundo é que isso
 * saiu melhor — ele é o maior artefato do app (733 KB nos dois arquivos,
 * contra 325 KB das outras três somadas), e como `<script defer>` ele atrasaria
 * a primeira pintura de TODA tela, inclusive as que não têm substrato nenhum.
 *
 * DEGRADAÇÃO, e ela é caminho de primeira classe:
 *
 *   · sem `vendor/three.module.min.js` no disco → o `import()` rejeita, o
 *     `catch` registra e o app fica INTEIRO, com o gradiente em CSS por baixo;
 *   · sem contexto WebGL (driver antigo, GPU bloqueada) → mesma coisa;
 *   · com `prefers-reduced-motion` → um quadro estático, montado. Não é
 *     degradação parcial: é a leitura correta do pedido do sistema.
 *
 * ⚠️ E a regra que vale para tudo aqui: **nenhum dado do app vive só no
 * canvas.** O substrato reforça a leitura financeira; ele nunca a informa
 * sozinho. Se a malha não existir, nenhuma informação se perde.
 */

const CAMINHO_THREE = '/vendor/three.module.min.js';

/** Pulsos simultâneos. Constante: o GLSL1 exige laço desenrolável. */
const MAX_PULSOS = 4;

const consultaReduzida = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

/** Relida a cada chamada: a preferência muda sem recarregar a página. */
function reduzido() {
  return !!consultaReduzida?.matches;
}

// ---------------------------------------------------------------------------
// Cor — lida do CSS, NUNCA declarada aqui
// ---------------------------------------------------------------------------

/**
 * Lê uma cor declarada em CSS e devolve rgb normalizado para o WebGL.
 *
 * Existe para que este arquivo nunca redeclare um hex que já vive no
 * `estilo.css`. É a mesma regra que `app.js` já escreve sobre `data-cor`:
 * duplicar o valor em dois lugares é defeito, não redundância.
 *
 * ⚠️ SEM CACHE, ao contrário do original do yTech. Lá os tokens são estáticos;
 * aqui o usuário troca de tema e de cor de marca em runtime, e um cache faria
 * a malha continuar na cor antiga — o defeito apareceria como "o substrato não
 * acompanha o tema", longe da causa.
 */
function lerCor(nomeVar, alternativa = [0.18, 0.42, 0.95]) {
  const bruto = getComputedStyle(document.documentElement).getPropertyValue(nomeVar).trim();
  return analisarCor(bruto) ?? alternativa;
}

function analisarCor(s) {
  const cheio = /^#([0-9a-f]{6})$/i.exec(s);
  if (cheio) {
    const h = cheio[1];
    return [
      parseInt(h.slice(0, 2), 16) / 255,
      parseInt(h.slice(2, 4), 16) / 255,
      parseInt(h.slice(4, 6), 16) / 255,
    ];
  }
  const curto = /^#([0-9a-f]{3})$/i.exec(s);
  if (curto) {
    const h = curto[1];
    return [
      parseInt(h[0] + h[0], 16) / 255,
      parseInt(h[1] + h[1], 16) / 255,
      parseInt(h[2] + h[2], 16) / 255,
    ];
  }
  // `color-mix()` e `oklch()` chegam aqui já resolvidos em `rgb()` pelo
  // getComputedStyle — o navegador computa antes de nos entregar.
  const fn = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(s);
  if (fn) return [Number(fn[1]) / 255, Number(fn[2]) / 255, Number(fn[3]) / 255];
  return null;
}

// ---------------------------------------------------------------------------
// A retícula hexagonal — matemática pura, sem three
// ---------------------------------------------------------------------------

/**
 * PRNG determinístico (mulberry32). A montagem tem de ser a mesma a cada
 * carga: com `Math.random`, duas aberturas veriam animações diferentes e um
 * defeito de posicionamento seria irreproduzível.
 */
function mulberry32(semente) {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Gera o favo hexagonal.
 *
 * A escolha do favo não é decorativa: a logo da yTech tem uma malha hexagonal
 * com nós e ligações ao fundo. Isto é aquela malha, em 3D.
 */
function favo({ meiaLargura, meiaAltura, tamanho, rng }) {
  const RAIZ3 = Math.sqrt(3);
  const passoLinha = tamanho * 1.5;
  const passoColuna = tamanho * RAIZ3;

  const rSpan = Math.ceil(meiaAltura / passoLinha) + 2;
  // O cisalhamento de r/2 empurra as colunas para o lado conforme a linha
  // sobe, então a faixa de q tem de ser maior do que a de x sozinha pediria.
  const qSpan = Math.ceil(meiaLargura / passoColuna) + rSpan + 2;

  const indice = new Map();
  const px = [];
  const py = [];
  const vistas = new Set();
  const ligA = [];
  const ligB = [];

  const margemX = meiaLargura + tamanho * 2;
  const margemY = meiaAltura + tamanho * 2;

  // 1e-3 de tolerância: os cantos partilhados são calculados por caminhos
  // diferentes (hexágonos vizinhos) e não batem bit a bit.
  const chave = (x, y) => `${Math.round(x * 1000)}|${Math.round(y * 1000)}`;

  for (let r = -rSpan; r <= rSpan; r += 1) {
    for (let q = -qSpan; q <= qSpan; q += 1) {
      const cx = passoColuna * (q + r / 2);
      const cy = passoLinha * r;
      if (cx < -margemX || cx > margemX || cy < -margemY || cy > margemY) continue;

      const anel = [];
      for (let i = 0; i < 6; i += 1) {
        const ang = (Math.PI / 180) * (60 * i + 30);
        const x = cx + tamanho * Math.cos(ang);
        const y = cy + tamanho * Math.sin(ang);
        const k = chave(x, y);
        let vi = indice.get(k);
        if (vi === undefined) {
          vi = px.length;
          indice.set(k, vi);
          px.push(x);
          py.push(y);
        }
        anel.push(vi);
      }

      for (let i = 0; i < 6; i += 1) {
        const a = anel[i];
        const b = anel[(i + 1) % 6];
        const bk = a < b ? `${a}-${b}` : `${b}-${a}`;
        if (vistas.has(bk)) continue;
        vistas.add(bk);
        ligA.push(a);
        ligB.push(b);
      }
    }
  }

  const n = px.length;
  const posicoes = new Float32Array(n * 3);
  const espalhado = new Float32Array(n * 3);
  const sementes = new Float32Array(n);

  // De onde os nós vêm antes de assentar. Maior que a área visível, para que a
  // montagem entre de fora da tela.
  const raio = Math.max(meiaLargura, meiaAltura) * 1.55;

  for (let i = 0; i < n; i += 1) {
    posicoes[i * 3] = px[i];
    posicoes[i * 3 + 1] = py[i];
    posicoes[i * 3 + 2] = 0;

    // Disco uniforme: `sqrt` no raio, senão a nuvem fica densa no centro.
    const ang = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * raio;
    espalhado[i * 3] = Math.cos(ang) * rad;
    espalhado[i * 3 + 1] = Math.sin(ang) * rad;
    espalhado[i * 3 + 2] = (rng() - 0.5) * 26;

    sementes[i] = rng();
  }

  const ligacoes = new Uint32Array(ligA.length * 2);
  for (let i = 0; i < ligA.length; i += 1) {
    ligacoes[i * 2] = ligA[i];
    ligacoes[i * 2 + 1] = ligB[i];
  }

  return { posicoes, espalhado, sementes, ligacoes, vertices: n };
}

// ---------------------------------------------------------------------------
// GLSL
// ---------------------------------------------------------------------------

/**
 * ⚠️ Nós e ligações partilham o MESMO deslocamento (`posLattice`). Se cada um
 * tivesse a sua cópia, uma divergiria da outra e as ligações descolariam dos
 * nós — o defeito clássico de duas fontes para o mesmo número, agora em GLSL.
 */
const COMUM = `
  uniform float uTime;
  uniform float uMontagem;
  uniform vec2  uPonteiro;
  uniform float uPonteiroOn;
  uniform float uOnda;
  uniform vec2  uPulsoOrigem[${MAX_PULSOS}];
  uniform float uPulsoInicio[${MAX_PULSOS}];

  attribute vec3  aEspalhado;
  attribute float aSemente;

  varying float vEnergia;

  float saidaCubica(float t) { return 1.0 - pow(1.0 - t, 3.0); }

  vec3 posLattice(out float energia, out float infl) {
    float a = saidaCubica(clamp(uMontagem, 0.0, 1.0));

    // Cada nó chega num instante próprio. Sem isto a malha inteira transladaria
    // como um bloco — lê-se como câmera se movendo, não como montagem.
    float local = saidaCubica(clamp((a - aSemente * 0.34) / 0.66, 0.0, 1.0));
    vec3 p = mix(aEspalhado, position, local);

    // Respiro lento: o substrato nunca fica completamente parado.
    float w = sin(p.x * 0.31 + uTime * 0.52) * cos(p.y * 0.26 - uTime * 0.41);
    p.z += w * uOnda;

    // Bolha sob o ponteiro. GAUSSIANA, não linear: queda linear produz um
    // círculo de corte visível na borda.
    float d = length(p.xy - uPonteiro);
    infl = uPonteiroOn * exp(-(d * d) / 16.0);
    p.z += infl * 2.6;

    energia = infl * 0.95;

    // Anéis de corrente propagando pela malha a partir de cada clique.
    for (int i = 0; i < ${MAX_PULSOS}; i++) {
      float idade = uTime - uPulsoInicio[i];
      if (idade > 0.0 && idade < 3.4) {
        float queda = 1.0 - idade / 3.4;
        float anel  = abs(length(p.xy - uPulsoOrigem[i]) - idade * 12.0);
        float bate  = (1.0 - smoothstep(0.0, 2.8, anel)) * queda;
        energia += bate;
        p.z     += bate * 1.7;
      }
    }

    // Cintilação de fundo, dessincronizada por nó.
    energia += 0.085 + 0.055 * sin(aSemente * 43.0 + uTime * 1.25);
    return p;
  }
`;

const NO_VERT = `
  ${COMUM}
  uniform float uTamanho;
  uniform float uPixelRatio;

  void main() {
    float energia;
    float infl;
    vec3 p = posLattice(energia, infl);
    vEnergia = energia;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    // Atenuação por perspectiva feita à mão: o nó cresce sob o ponteiro e
    // quando está energizado, e é isso que dá a sensação de resposta.
    gl_PointSize = uTamanho * uPixelRatio * (1.0 + infl * 2.1 + energia * 1.15) * (300.0 / max(-mv.z, 0.001));
  }
`;

/**
 * O nó é um QUADRADO, não um círculo. Os terminais do Y no logo são quadrados;
 * um ponto redondo aqui quebraria a única assinatura de forma que a marca tem.
 */
const NO_FRAG = `
  precision highp float;
  uniform vec3  uAcento;
  uniform vec3  uAcentoHi;
  uniform vec3  uRepouso;
  uniform float uOpacidade;
  varying float vEnergia;

  void main() {
    vec2 q = gl_PointCoord - 0.5;
    float sq = max(abs(q.x), abs(q.y));       // campo de distância QUADRADO
    float mascara = 1.0 - smoothstep(0.30, 0.5, sq);
    if (mascara < 0.01) discard;

    float nucleo = 1.0 - smoothstep(0.05, 0.22, sq);
    float e = clamp(vEnergia, 0.0, 1.7);

    vec3 cor = mix(uRepouso, uAcento, clamp(e * 1.35, 0.0, 1.0));
    cor = mix(cor, uAcentoHi, nucleo * clamp(e - 0.12, 0.0, 1.0));

    gl_FragColor = vec4(cor, mascara * uOpacidade * (0.30 + e * 0.72));
  }
`;

const LIG_VERT = `
  ${COMUM}
  void main() {
    float energia;
    float infl;
    vec3 p = posLattice(energia, infl);
    vEnergia = energia;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const LIG_FRAG = `
  precision highp float;
  uniform vec3  uAcento;
  uniform vec3  uRepouso;
  uniform float uOpacidade;
  varying float vEnergia;

  void main() {
    float e = clamp(vEnergia, 0.0, 1.5);
    vec3 cor = mix(uRepouso, uAcento, clamp(e * 1.2, 0.0, 1.0));
    gl_FragColor = vec4(cor, uOpacidade * (0.14 + e * 0.78));
  }
`;

/**
 * Partículas soltas — a leitura de "nanorrobô em suspensão". Elas derivam
 * sozinhas e NÃO reagem ao ponteiro: se tudo reagisse, nada pareceria material.
 *
 * Neste app a densidade delas responde ao volume de lançamentos do mês.
 */
const MOTA_VERT = `
  uniform float uTime;
  uniform float uTamanho;
  uniform float uPixelRatio;
  uniform float uMontagem;
  uniform float uVaoY;
  uniform float uFracao;
  attribute float aSemente;
  attribute vec3 aDeriva;
  varying float vFade;

  void main() {
    vec3 p = position;
    p += aDeriva * uTime;

    // Envolvimento vertical: a partícula que sai por cima reentra por baixo.
    float vao = uVaoY * 2.0;
    p.y = mod(p.y + uVaoY, vao) - uVaoY;
    p.x += sin(uTime * 0.35 + aSemente * 31.0) * 1.4;

    // uFracao corta a populacao sem realocar o buffer: a semente e estavel
    // por particula, entao a mesma metade some e volta, em vez de piscar.
    //
    // (Sem crase e sem acento neste bloco de proposito: ele vive DENTRO de um
    // template literal, e uma crase aqui fecharia a string no meio do GLSL.
    // O erro resultante aponta para a linha do comentario, nao para o shader.)
    float viva = step(aSemente, uFracao);
    vFade = viva * (0.35 + 0.65 * abs(sin(aSemente * 17.0 + uTime * 0.8))) * clamp(uMontagem, 0.0, 1.0);

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uTamanho * uPixelRatio * (300.0 / max(-mv.z, 0.001));
  }
`;

const MOTA_FRAG = `
  precision highp float;
  uniform vec3 uAcento;
  uniform float uOpacidade;
  varying float vFade;

  void main() {
    vec2 q = gl_PointCoord - 0.5;
    float sq = max(abs(q.x), abs(q.y));
    float mascara = 1.0 - smoothstep(0.24, 0.5, sq);
    if (mascara < 0.01) discard;
    gl_FragColor = vec4(uAcento, mascara * vFade * uOpacidade);
  }
`;

// ---------------------------------------------------------------------------
// A malha
// ---------------------------------------------------------------------------

const FOV = 52;
const CAM_Z = 26;

class Malha {
  #T;
  #renderizador;
  #cena;
  #camera;
  #grupo;

  #geoNo = null;
  #geoLig = null;
  #geoMota = null;
  #nos = null;
  #ligacoes = null;
  #motas = null;

  #matNo;
  #matLig;
  #matMota;

  #raf = 0;
  #rodando = false;
  #morto = false;
  #relogio = 0;
  #ultimo = 0;

  #reduzido;

  #acentoAlvo;
  #acentoHiAlvo;
  #acento;
  #acentoHi;

  #ponteiroX = 0;
  #ponteiroY = 0;
  #ponteiroOn = 0;
  #proximoPulso = 0;

  #largura = 0;
  #altura = 0;
  #dpr = 1;

  /** Média móvel de frametime, para baixar o DPR num aparelho fraco. */
  #acumulado = 0;
  #quadros = 0;
  #dprReduzido = false;

  /** Atenuação pedida pela tela corrente (0 = cheia, 1 = mínima). */
  #atenuacaoAlvo = 0;
  #atenuacao = 0;

  constructor(T, canvas, { reduzido: red }) {
    this.#T = T;
    this.#reduzido = red;

    this.#renderizador = new T.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.#renderizador.setClearColor(0x000000, 0);

    this.#cena = new T.Scene();
    this.#camera = new T.PerspectiveCamera(FOV, 1, 0.1, 240);
    this.#camera.position.z = CAM_Z;
    this.#grupo = new T.Group();
    this.#cena.add(this.#grupo);

    this.#acentoAlvo = new T.Color(0.18, 0.42, 0.95);
    this.#acentoHiAlvo = new T.Color(0.48, 0.64, 1.0);
    this.#acento = new T.Color(0.18, 0.42, 0.95);
    this.#acentoHi = new T.Color(0.48, 0.64, 1.0);

    const partilhado = {
      uTime: { value: 0 },
      uMontagem: { value: red ? 1 : 0 },
      uPonteiro: { value: [0, 0] },
      uPonteiroOn: { value: 0 },
      uOnda: { value: 0.42 },
      /**
       * ⚠️ Float32Array PLANO (x,y por pulso), não um array de arrays.
       *
       * O `flatten` do three, ao receber uniform de `vec2[]`, testa se o
       * primeiro elemento é número; se não for, chama `.toArray()` nele. Um
       * `[[0,0], ...]` passa nesse teste como objeto e estoura com
       * `firstElem.toArray is not a function` — em runtime, e não no tipo.
       */
      uPulsoOrigem: { value: new Float32Array(MAX_PULSOS * 2) },
      // -999 garante idade enorme: o pulso começa já expirado.
      uPulsoInicio: { value: Array.from({ length: MAX_PULSOS }, () => -999) },
    };

    this.#matNo = new T.ShaderMaterial({
      vertexShader: NO_VERT,
      fragmentShader: NO_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: {
        ...clonarUniforms(partilhado),
        uTamanho: { value: 0.3 },
        uPixelRatio: { value: 1 },
        uOpacidade: { value: 1 },
        uAcento: { value: this.#acento },
        uAcentoHi: { value: this.#acentoHi },
        uRepouso: { value: new T.Color(0.3, 0.46, 0.6) },
      },
    });

    this.#matLig = new T.ShaderMaterial({
      vertexShader: LIG_VERT,
      fragmentShader: LIG_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: {
        ...clonarUniforms(partilhado),
        uOpacidade: { value: 1 },
        uAcento: { value: this.#acento },
        uRepouso: { value: new T.Color(0.15, 0.27, 0.4) },
      },
    });

    this.#matMota = new T.ShaderMaterial({
      vertexShader: MOTA_VERT,
      fragmentShader: MOTA_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: T.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uTamanho: { value: 0.13 },
        uPixelRatio: { value: 1 },
        uMontagem: { value: red ? 1 : 0 },
        uVaoY: { value: 20 },
        uFracao: { value: 0.45 },
        uOpacidade: { value: 0.85 },
        uAcento: { value: this.#acentoHi },
      },
    });
  }

  // -- ciclo de vida ------------------------------------------------------

  redimensionar(largura, altura) {
    if (this.#morto) return;

    this.#dpr = Math.min(window.devicePixelRatio || 1, this.#dprReduzido ? 1 : 1.75);
    this.#renderizador.setPixelRatio(this.#dpr);
    this.#renderizador.setSize(largura, altura, false);

    this.#camera.aspect = largura / Math.max(altura, 1);
    this.#camera.updateProjectionMatrix();

    this.#altura = 2 * CAM_Z * Math.tan((FOV / 2) * (Math.PI / 180));
    this.#largura = this.#altura * this.#camera.aspect;

    this.#matNo.uniforms.uPixelRatio.value = this.#dpr;
    this.#matMota.uniforms.uPixelRatio.value = this.#dpr;

    this.#reconstruir(largura);
    this.#desenhar();
  }

  /**
   * A malha é reconstruída no resize porque a área a cobrir mudou. Hexágono
   * maior em tela estreita: o custo por nó é o mesmo, e um celular não tem de
   * pagar a densidade de um monitor.
   */
  #reconstruir(larguraCss) {
    const T = this.#T;
    const tamanho = larguraCss < 760 ? 0.95 : larguraCss < 1200 ? 0.76 : 0.66;
    const l = favo({
      meiaLargura: (this.#largura / 2) * 1.4,
      meiaAltura: (this.#altura / 2) * 1.4,
      tamanho,
      // 'yFIN' — semente fixa: a montagem é reprodutível.
      rng: mulberry32(0x7946494e),
    });

    this.#desmontarMalhas();

    // ⚠️ Os três atributos são PARTILHADOS entre nós e ligações. Se cada
    // geometria tivesse a sua cópia, um deslocamento aplicado a uma não
    // apareceria na outra e as ligações descolariam dos nós.
    const posicao = new T.BufferAttribute(l.posicoes, 3);
    const aEspalhado = new T.BufferAttribute(l.espalhado, 3);
    const aSemente = new T.BufferAttribute(l.sementes, 1);

    this.#geoNo = new T.BufferGeometry();
    this.#geoNo.setAttribute('position', posicao);
    this.#geoNo.setAttribute('aEspalhado', aEspalhado);
    this.#geoNo.setAttribute('aSemente', aSemente);

    this.#geoLig = new T.BufferGeometry();
    this.#geoLig.setAttribute('position', posicao);
    this.#geoLig.setAttribute('aEspalhado', aEspalhado);
    this.#geoLig.setAttribute('aSemente', aSemente);
    this.#geoLig.setIndex(new T.BufferAttribute(l.ligacoes, 1));

    this.#ligacoes = new T.LineSegments(this.#geoLig, this.#matLig);
    this.#ligacoes.frustumCulled = false;
    this.#nos = new T.Points(this.#geoNo, this.#matNo);
    this.#nos.frustumCulled = false;

    this.#grupo.add(this.#ligacoes);
    this.#grupo.add(this.#nos);
    this.#construirMotas();
  }

  #construirMotas() {
    const T = this.#T;
    const N = 420;
    const rng = mulberry32(0x6d6f7461); // 'mota'
    const pos = new Float32Array(N * 3);
    const deriva = new Float32Array(N * 3);
    const sementes = new Float32Array(N);
    const vaoY = this.#altura * 0.8;

    for (let i = 0; i < N; i += 1) {
      pos[i * 3] = (rng() - 0.5) * this.#largura * 1.3;
      pos[i * 3 + 1] = (rng() - 0.5) * vaoY * 2;
      // À frente da malha, para dar profundidade.
      pos[i * 3 + 2] = rng() * 9 + 1.5;
      deriva[i * 3 + 1] = 0.16 + rng() * 0.5;
      sementes[i] = rng();
    }

    this.#geoMota = new T.BufferGeometry();
    this.#geoMota.setAttribute('position', new T.BufferAttribute(pos, 3));
    this.#geoMota.setAttribute('aDeriva', new T.BufferAttribute(deriva, 3));
    this.#geoMota.setAttribute('aSemente', new T.BufferAttribute(sementes, 1));
    this.#matMota.uniforms.uVaoY.value = vaoY;

    this.#motas = new T.Points(this.#geoMota, this.#matMota);
    this.#motas.frustumCulled = false;
    this.#grupo.add(this.#motas);
  }

  #desmontarMalhas() {
    for (const m of [this.#nos, this.#ligacoes, this.#motas]) if (m) this.#grupo.remove(m);
    this.#geoNo?.dispose();
    this.#geoLig?.dispose();
    this.#geoMota?.dispose();
    this.#geoNo = this.#geoLig = this.#geoMota = null;
    this.#nos = this.#ligacoes = this.#motas = null;
  }

  iniciar() {
    if (this.#morto || this.#rodando) return;
    // Movimento reduzido: um quadro estático, sem RAF. Não é degradação
    // parcial — é a leitura correta do pedido do sistema operacional.
    if (this.#reduzido) {
      this.#relogio = 6;
      this.#desenhar();
      return;
    }
    this.#rodando = true;
    this.#ultimo = performance.now();
    this.#laco();
  }

  parar() {
    this.#rodando = false;
    if (this.#raf) cancelAnimationFrame(this.#raf);
    this.#raf = 0;
  }

  destruir() {
    this.parar();
    this.#morto = true;
    this.#desmontarMalhas();
    this.#matNo.dispose();
    this.#matLig.dispose();
    this.#matMota.dispose();
    this.#renderizador.dispose();
  }

  // -- entrada ------------------------------------------------------------

  /** Ponteiro em coordenadas normalizadas de dispositivo (-1..1). */
  ponteiro(ndcX, ndcY, ativo) {
    this.#ponteiroX = ndcX * (this.#largura / 2);
    this.#ponteiroY = ndcY * (this.#altura / 2);
    this.#ponteiroOn = ativo ? 1 : 0;
  }

  /** Dispara um anel de corrente. Sobrescreve o slot mais antigo. */
  pulsar(ndcX, ndcY) {
    if (this.#reduzido) return;
    const slot = this.#proximoPulso % MAX_PULSOS;
    this.#proximoPulso += 1;
    const x = ndcX * (this.#largura / 2);
    const y = ndcY * (this.#altura / 2);
    for (const mat of [this.#matNo, this.#matLig]) {
      const origem = mat.uniforms.uPulsoOrigem.value;
      const inicio = mat.uniforms.uPulsoInicio.value;
      origem[slot * 2] = x;
      origem[slot * 2 + 1] = y;
      inicio[slot] = this.#relogio;
    }
  }

  acento(r, g, b, hr, hg, hb) {
    this.#acentoAlvo = new this.#T.Color(r, g, b);
    this.#acentoHiAlvo = new this.#T.Color(hr, hg, hb);
  }

  /** Cor de repouso da malha — muda com o tema. */
  repouso(no, lig) {
    this.#matNo.uniforms.uRepouso.value.setRGB(no[0], no[1], no[2]);
    this.#matLig.uniforms.uRepouso.value.setRGB(lig[0], lig[1], lig[2]);
  }

  montagem(v) {
    this.#matNo.uniforms.uMontagem.value = v;
    this.#matLig.uniforms.uMontagem.value = v;
    this.#matMota.uniforms.uMontagem.value = v;
  }

  /** 0 = malha cheia · 1 = intensidade mínima. */
  atenuar(v) {
    this.#atenuacaoAlvo = Math.max(0, Math.min(1, v));
  }

  /** Densidade das motas (0..1) e vigor do respiro. */
  saude({ densidade = 0.45, agitacao = 0 } = {}) {
    this.#matMota.uniforms.uFracao.value = Math.max(0, Math.min(1, densidade));
    this.#matNo.uniforms.uOnda.value = 0.42 + agitacao * 0.55;
    this.#matLig.uniforms.uOnda.value = 0.42 + agitacao * 0.55;
  }

  // -- laço ---------------------------------------------------------------

  #laco = () => {
    if (!this.#rodando || this.#morto) return;
    this.#raf = requestAnimationFrame(this.#laco);

    const agora = performance.now();
    // ⚠️ Teto de 50 ms: uma aba que voltou do background não deve avançar o
    // tempo de simulação de uma vez e teleportar todos os pulsos.
    const dt = Math.min((agora - this.#ultimo) / 1000, 0.05);
    this.#ultimo = agora;
    this.#relogio += dt;

    this.#adaptarQualidade(dt);
    this.#passo(dt);
    this.#desenhar();
  };

  #adaptarQualidade(dt) {
    if (this.#dprReduzido) return;
    this.#acumulado += dt;
    this.#quadros += 1;
    if (this.#quadros < 90) return;
    const media = this.#acumulado / this.#quadros;
    this.#acumulado = 0;
    this.#quadros = 0;
    // ~35 ms de média => abaixo de 30 fps. Custa menos perder nitidez do que
    // manter o app travando — e num app de dinheiro, travar na tela de
    // lançamentos é o pior lugar possível.
    if (media > 0.035) {
      this.#dprReduzido = true;
      this.#dpr = 1;
      this.#renderizador.setPixelRatio(1);
      this.#matNo.uniforms.uPixelRatio.value = 1;
      this.#matMota.uniforms.uPixelRatio.value = 1;
    }
  }

  #passo(dt) {
    const k = 1 - Math.exp(-dt * 7); // suavização independente de framerate

    const pt = this.#matNo.uniforms.uPonteiro.value;
    pt[0] += (this.#ponteiroX - pt[0]) * k;
    pt[1] += (this.#ponteiroY - pt[1]) * k;
    const ptL = this.#matLig.uniforms.uPonteiro.value;
    ptL[0] = pt[0];
    ptL[1] = pt[1];

    const on = this.#matNo.uniforms.uPonteiroOn;
    on.value += (this.#ponteiroOn - on.value) * k;
    this.#matLig.uniforms.uPonteiroOn.value = on.value;

    this.#acento.lerp(this.#acentoAlvo, k * 0.55);
    this.#acentoHi.lerp(this.#acentoHiAlvo, k * 0.55);

    this.#atenuacao += (this.#atenuacaoAlvo - this.#atenuacao) * k * 0.5;

    /**
     * ⚠️ A malha CEDE ESPAÇO ao conteúdo, e aqui a regra é mais dura que na
     * página institucional: lá ela atenua depois do herói; aqui ela cai para
     * intensidade mínima sobre tabela de lançamentos e sobre qualquer valor
     * monetário. **O número nunca disputa.**
     *
     * Atenuar é melhor que escurecer a vinheta, porque a vinheta apaga as
     * BORDAS e o conteúdo vive no centro.
     */
    const dim = 1 - this.#atenuacao * 0.82;

    for (const mat of [this.#matNo, this.#matLig]) {
      mat.uniforms.uTime.value = this.#relogio;
      mat.uniforms.uOpacidade.value = dim;
    }
    this.#matMota.uniforms.uTime.value = this.#relogio;
    this.#matMota.uniforms.uOpacidade.value = 0.85 * dim;
  }

  #desenhar() {
    if (this.#morto) return;
    this.#renderizador.render(this.#cena, this.#camera);
  }
}

/**
 * ⚠️ Uniforms partilhados entre materiais precisam ser OBJETOS DISTINTOS: o
 * three escreve neles por material. Reusar a mesma referência acopla os dois em
 * silêncio, e o defeito só aparece quando um deles muda de valor.
 *
 * ⚠️ E `Array.isArray` é FALSO para `Float32Array`. Sem o primeiro ramo, os
 * dois materiais receberiam o MESMO buffer de pulsos — exatamente o
 * acoplamento que esta função existe para evitar, escondido num tipo que não
 * parece array.
 */
function clonarUniforms(origem) {
  const saida = {};
  for (const [k, v] of Object.entries(origem)) {
    const val = v.value;
    let copia = val;
    if (val instanceof Float32Array) copia = val.slice();
    else if (Array.isArray(val)) copia = val.map((x) => (Array.isArray(x) ? [...x] : x));
    saida[k] = { value: copia };
  }
  return saida;
}

// ---------------------------------------------------------------------------
// A porta pública
// ---------------------------------------------------------------------------

let malha = null;
let carregando = false;
/** Verdadeiro quando o `import()` falhou. Aparece em Ajustes. */
export let indisponivel = false;

/** O que Ajustes mostra ao lado das outras três bibliotecas. */
export function disponivel() {
  return malha !== null;
}

/**
 * Cria o canvas e liga a entrada do navegador nele.
 *
 * ⚠️ Chamado UMA VEZ, do `app.js`. O roteador por hash reconstrói o conteúdo
 * inteiro a cada navegação; se o canvas nascesse dentro dele, cada troca de
 * tela criaria um `WebGLRenderer` novo. O navegador limita quantos contextos
 * ficam vivos, e ao estourar ele **para de renderizar sem lançar erro** — o
 * defeito apareceria como "o fundo sumiu depois de um tempo de uso", sem pista.
 */
export async function iniciar() {
  if (malha || carregando) return;
  carregando = true;

  const hospedeiro = document.createElement('div');
  hospedeiro.className = 'substrato';
  hospedeiro.setAttribute('aria-hidden', 'true');
  const canvas = document.createElement('canvas');
  canvas.className = 'substrato__canvas';
  const vinheta = document.createElement('div');
  vinheta.className = 'substrato__vinheta';
  const grao = document.createElement('div');
  grao.className = 'substrato__grao';
  hospedeiro.append(canvas, vinheta, grao);
  // Antes do `.app`: o gradiente em CSS já vale a partir daqui, mesmo que o
  // three nunca chegue.
  document.body.prepend(hospedeiro);

  let T;
  try {
    T = await import(CAMINHO_THREE);
  } catch (e) {
    // Não é erro de programa: é ambiente em que o enfeite não roda. O app
    // continua inteiro, com o gradiente por baixo.
    indisponivel = true;
    carregando = false;
    console.info('[substrato] three indisponível; o app segue sem malha:', e.message);
    return;
  }

  try {
    malha = new Malha(T, canvas, { reduzido: reduzido() });
  } catch (e) {
    indisponivel = true;
    carregando = false;
    console.info('[substrato] WebGL indisponível; o app segue sem malha:', e.message);
    return;
  }
  carregando = false;

  /**
   * ⚠️ O tamanho vem do ELEMENTO, nunca de `window.innerWidth`.
   *
   * `innerWidth` inclui a barra de rolagem clássica; um `position: fixed;
   * inset: 0` não. Medido no yTech: 1280 contra 1265 — o canvas desenhava 15px
   * mais largo do que a caixa em que aparece, e a malha saía esticada ~1,2% na
   * horizontal. Hexágono esticado deixa de ser hexágono.
   */
  const ajustar = () => {
    const r = hospedeiro.getBoundingClientRect();
    malha?.redimensionar(Math.round(r.width), Math.round(r.height));
  };
  ajustar();
  aplicarTemaNaMalha();
  aplicarAcento(null);
  malha.iniciar();

  // ResizeObserver, e não o evento `resize` da janela: ele também dispara
  // quando a barra de rolagem aparece ou some, o que muda a caixa sem mudar o
  // tamanho da janela. Debounce porque o resize reconstrói a malha inteira, e
  // no Windows arrastar a borda dispara a cada pixel.
  let tempo = 0;
  new ResizeObserver(() => {
    clearTimeout(tempo);
    tempo = setTimeout(ajustar, 140);
  }).observe(hospedeiro);

  // O tema e a cor de marca mudam em runtime, e a malha tem de acompanhar. O
  // observador olha só os dois atributos que importam.
  new MutationObserver(() => {
    aplicarTemaNaMalha();
    aplicarAcento(null);
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema', 'data-cor'] });

  // Só mouse: a bolha perseguindo o dedo compete com a rolagem por toque.
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    malha?.ponteiro(
      (e.clientX / window.innerWidth) * 2 - 1,
      -((e.clientY / window.innerHeight) * 2 - 1),
      true,
    );
  }, { passive: true });

  document.addEventListener('pointerleave', () => malha?.ponteiro(0, 0, false));

  window.addEventListener('pointerdown', (e) => {
    malha?.pulsar(
      (e.clientX / window.innerWidth) * 2 - 1,
      -((e.clientY / window.innerHeight) * 2 - 1),
    );
  }, { passive: true });

  // Aba escondida não renderiza. O navegador já estrangula o RAF na maior
  // parte dos casos, mas não numa janela apenas coberta por outra.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) malha?.parar();
    else malha?.iniciar();
  });
}

/**
 * A cor de repouso da malha, por tema.
 *
 * ⚠️ No claro ela INVERTE de papel: o traço tem de ser mais ESCURO que o papel
 * para existir, e a mistura aditiva do WebGL só clareia. É por isso que no
 * claro a malha vive em intensidade baixa e o peso vem da vinheta — sem isso
 * ela apareceria como um véu esbranquiçado sobre fundo branco, ou seja, nada.
 */
function aplicarTemaNaMalha() {
  if (!malha) return;
  const claro = temaClaro();
  if (claro) {
    malha.repouso([0.62, 0.71, 0.8], [0.72, 0.79, 0.86]);
    malha.atenuar(Math.max(atenuacaoDaTela, 0.55));
  } else {
    malha.repouso([0.3, 0.46, 0.6], [0.15, 0.27, 0.4]);
    malha.atenuar(atenuacaoDaTela);
  }
}

function temaClaro() {
  const t = document.documentElement.getAttribute('data-tema');
  if (t === 'claro') return true;
  if (t === 'escuro') return false;
  // `auto` (e ausente, que agora é escuro) — o CSS decide, e a fonte de
  // verdade é o `color-scheme` computado, não uma segunda leitura da media
  // query aqui.
  return getComputedStyle(document.documentElement).colorScheme === 'light';
}

/**
 * O ACENTO QUE SANGRA.
 *
 * Ao apontar uma conta, uma categoria ou um cartão, `--accent` global passa a
 * apontar para a cor daquela entidade e o WebGL recebe o mesmo RGB. A relação
 * é SENTIDA, não afirmada.
 *
 * ⚠️ `--accent` é escrito como `var(--x)`, nunca como hex: assim o hex continua
 * com um dono único (o `estilo.css`) e a indireção fica visível no inspetor.
 *
 * ⚠️ E ele NUNCA sobrescreve verde/vermelho. Se uma categoria é azul e o valor
 * dela é negativo, o VALOR continua vermelho. Cor de identidade e cor de função
 * vivem em camadas diferentes, e confundi-las num app de dinheiro é o defeito
 * mais caro possível.
 */
export function aplicarAcento(varBase, varHi = null) {
  const raiz = document.documentElement;
  const base = varBase ?? '--marca';
  const hi = varHi ?? (varBase ? varBase : '--marca-hi');

  raiz.style.setProperty('--accent', `var(${base})`);
  raiz.style.setProperty('--accent-hi', `var(${hi})`);

  const rgb = lerCor(base);
  const rgbHi = lerCor(hi, rgb);
  raiz.style.setProperty('--accent-glow',
    `rgba(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)}, 0.5)`);

  malha?.acento(rgb[0], rgb[1], rgb[2], rgbHi[0], rgbHi[1], rgbHi[2]);
}

/**
 * Tinge o substrato com uma cor ARBITRÁRIA — a de uma categoria, que vem do
 * banco e não de um token.
 *
 * ⚠️ Ela NÃO escreve `--accent`, e a diferença importa: `--accent` aponta para
 * um token, e apontá-lo para um hex vindo do banco criaria a segunda fonte que
 * `aplicarAcento` existe para evitar. Aqui a cor vai direto ao WebGL, que é o
 * único consumidor que precisa dela.
 */
export function tingir(hex) {
  const rgb = analisarCor(hex);
  if (!rgb || !malha) return;
  const hi = rgb.map((c) => Math.min(1, c * 1.35 + 0.12));
  malha.acento(rgb[0], rgb[1], rgb[2], hi[0], hi[1], hi[2]);
}

/** Devolve o acento ao token corrente. */
export function destingir() {
  aplicarAcento(null);
}

let atenuacaoDaTela = 0;

/**
 * Quanto a malha tem de sair da frente na tela corrente.
 *
 * `0` no painel, onde ela é o fundo; `1` na tela de lançamentos e em qualquer
 * lugar com uma coluna de dinheiro. Chamado pelo roteador a cada navegação.
 */
export function atenuar(nivel) {
  atenuacaoDaTela = Math.max(0, Math.min(1, nivel));
  aplicarTemaNaMalha();
}

/**
 * O substrato LÊ O MÊS.
 *
 * Densidade das motas proporcional ao volume de lançamentos; agitação
 * proporcional ao aperto do orçamento. É reforço, nunca informação: quem diz
 * que o orçamento estourou é a barra vermelha na tela de Orçamentos, e ela
 * continua dizendo isso com a malha desligada.
 */
export function saude({ lancamentos = 0, aperto = 0 } = {}) {
  malha?.saude({
    // 200 lançamentos no mês já satura. Acima disso a diferença deixa de ser
    // legível e vira só custo de GPU.
    densidade: 0.25 + Math.min(lancamentos / 200, 1) * 0.6,
    agitacao: Math.max(0, Math.min(1, aperto)),
  });
}

/** Usado pela automontagem: 0 = espalhado, 1 = rede fechada. */
export function montagem(v) {
  malha?.montagem(v);
}

/** Um anel de corrente no centro. A automontagem o dispara ao fechar a rede. */
export function pulsarCentro() {
  malha?.pulsar(0, 0);
}

/** Um anel num ponto da tela, em pixels de viewport. */
export function pulsarEm(clientX, clientY) {
  malha?.pulsar(
    (clientX / window.innerWidth) * 2 - 1,
    -((clientY / window.innerHeight) * 2 - 1),
  );
}
