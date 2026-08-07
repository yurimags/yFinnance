/**
 * `anim.js` — a camada única sobre as bibliotecas de animação (ADR-0030).
 *
 * A propriedade que estes testes existem para travar:
 *
 *   NENHUMA ANIMAÇÃO PODE DEIXAR UM NÚMERO ERRADO NA TELA.
 *
 * `contar` escreve o valor final e **depois** anima a partir do zero. Se a
 * animação não rodar — biblioteca ausente, `prefers-reduced-motion`, aba
 * oculta, motor estrangulado pelo navegador — o que fica é o valor correto.
 *
 * Isso não é hipótese: medido no navegador com a aba em segundo plano, o motor
 * do anime.js rodou **4 quadros em 2 segundos**, e a contagem parava em ~12%
 * do valor. Sem as guardas abaixo, o painel exibiria um saldo errado.
 *
 * O módulo é de navegador, então o DOM mínimo de que ele precisa é forjado
 * aqui. Nenhuma biblioteca real é carregada: o que está sob teste é a camada,
 * não elas.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

/** DOM mínimo: só o que `anim.js` toca no carregamento e em `contar`. */
function prepararAmbiente({ hidden = false, reduzir = false, comAnime = true } = {}) {
  const ouvintes = [];
  const temporizadores = [];

  globalThis.document = {
    hidden,
    addEventListener: (evento, fn) => ouvintes.push({ evento, fn }),
  };
  globalThis.matchMedia = () => ({ matches: reduzir });

  const chamadas = [];
  globalThis.anime = comAnime
    ? {
      animate: (alvo, params) => {
        chamadas.push({ alvo, params });
        return { pausar: () => {} };
      },
    }
    : undefined;
  globalThis.Motion = { animate: () => ({ finished: Promise.resolve() }) };
  globalThis.gsap = { fromTo: () => {} };

  const setTimeoutOriginal = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms) => {
    temporizadores.push({ fn, ms });
    return temporizadores.length;
  };
  globalThis.clearTimeout = () => {};

  return {
    chamadas,
    ouvintes,
    /** Dispara a rede de segurança, como o navegador faria. */
    correrTemporizadores: () => temporizadores.forEach((t) => t.fn()),
    temporizadores,
    restaurar: () => { globalThis.setTimeout = setTimeoutOriginal; },
  };
}

/** `<span>` de mentira, só com `textContent`. */
const noFalso = () => ({ textContent: '', style: {} });

const emCentavos = (v) => `R$ ${(v / 100).toFixed(2)}`;

/** O módulo lê os globais na importação, então cada cenário recarrega. */
async function carregarAnim() {
  return import(`../src/web/anim.js?t=${Math.random()}`);
}

test('contar: escreve o valor FINAL antes de qualquer animação', async () => {
  const amb = prepararAmbiente();
  try {
    const anim = await carregarAnim();
    const no = noFalso();
    anim.contar(no, 1913277, emCentavos);
    // A biblioteca foi chamada, mas o texto já é o final: se nenhum quadro
    // rodar, é este valor que fica.
    assert.equal(amb.chamadas.length, 1);
    assert.equal(no.textContent, 'R$ 19132.77');
  } finally {
    amb.restaurar();
  }
});

test('contar: aba OCULTA não anima — o motor é estrangulado e sobraria número parcial', async () => {
  const amb = prepararAmbiente({ hidden: true });
  try {
    const anim = await carregarAnim();
    const no = noFalso();
    anim.contar(no, 1913277, emCentavos);
    assert.equal(amb.chamadas.length, 0, 'nem começa');
    assert.equal(no.textContent, 'R$ 19132.77');
  } finally {
    amb.restaurar();
  }
});

test('contar: com prefers-reduced-motion, valor direto e nenhuma animação', async () => {
  const amb = prepararAmbiente({ reduzir: true });
  try {
    const anim = await carregarAnim();
    const no = noFalso();
    anim.contar(no, -41290, emCentavos);
    assert.equal(amb.chamadas.length, 0);
    assert.equal(no.textContent, 'R$ -412.90');
    assert.equal(anim.reduzido(), true);
  } finally {
    amb.restaurar();
  }
});

test('contar: sem a biblioteca, o número aparece igual', async () => {
  const amb = prepararAmbiente({ comAnime: false });
  try {
    const anim = await carregarAnim();
    const no = noFalso();
    anim.contar(no, 720000, emCentavos);
    assert.equal(no.textContent, 'R$ 7200.00');
    assert.equal(anim.disponiveis.anime, false, 'a camada sabe que a biblioteca faltou');
  } finally {
    amb.restaurar();
  }
});

test('contar: a rede de segurança restaura o valor final se a animação travar', async () => {
  const amb = prepararAmbiente();
  try {
    const anim = await carregarAnim();
    const no = noFalso();
    anim.contar(no, 1913277, emCentavos);

    // Simula o motor rodando UM quadro e parando — foi o que o navegador fez
    // com a aba em segundo plano.
    const { alvo, params } = amb.chamadas[0];
    alvo.v = 125.5;
    params.onUpdate();
    assert.notEqual(no.textContent, 'R$ 19132.77', 'a essa altura o texto está parcial');

    // A rede de segurança dispara e conserta.
    amb.correrTemporizadores();
    assert.equal(no.textContent, 'R$ 19132.77', 'o valor correto tem de voltar sozinho');
  } finally {
    amb.restaurar();
  }
});

test('contar: a rede de segurança é agendada, e vence a duração da animação', async () => {
  const amb = prepararAmbiente();
  try {
    const anim = await carregarAnim();
    anim.contar(noFalso(), 1913277, emCentavos, { duracao: 620 });
    assert.equal(amb.temporizadores.length, 1, 'sem rede de segurança, um travamento deixaria número errado');
    assert.ok(amb.temporizadores[0].ms > 620, 'a rede tem de esperar mais que a animação');
    assert.ok(amb.ouvintes.some((o) => o.evento === 'visibilitychange'), 'trocar de aba também restaura');
  } finally {
    amb.restaurar();
  }
});

test('contar: valor pequeno não anima — contagem de centavos é ruído', async () => {
  const amb = prepararAmbiente();
  try {
    const anim = await carregarAnim();
    const no = noFalso();
    anim.contar(no, 42, emCentavos);
    assert.equal(amb.chamadas.length, 0);
    assert.equal(no.textContent, 'R$ 0.42');
  } finally {
    amb.restaurar();
  }
});

test('a camada reporta quais bibliotecas estão de pé', async () => {
  const amb = prepararAmbiente();
  try {
    const anim = await carregarAnim();
    assert.deepEqual(anim.disponiveis, { motion: true, gsap: true, anime: true });
  } finally {
    amb.restaurar();
  }
});
