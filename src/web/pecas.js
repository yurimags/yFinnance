import { barra, el, icone, aviso } from './componentes.js';
import { brl as dinheiro } from './formato.js';

export function alturasDasBarras(valores) {
  const max = Math.max(0, ...valores.map(Math.abs));
  return valores.map((v) => max ? Math.round(Math.abs(v) / max * 100) : 0);
}
export function partirValor(valor) {
  const n = Math.abs(Math.round(valor));
  return { inteiro: Math.floor(n / 100).toLocaleString('pt-BR'), centavos: String(n % 100).padStart(2, '0'), negativo: valor < 0 };
}
export function siglaDe(texto) {
  const t = [...texto.trim()].slice(0, 2);
  return t.length ? t[0].toLocaleUpperCase('pt-BR') + (t[1]?.toLocaleLowerCase('pt-BR') ?? '') : '··';
}
export function cartao(filhos, { titulo = null, principal = false, classe = '' } = {}) {
  return el('section', { class: `cartao ${principal ? 'cartao--principal' : ''} ${classe}`.trim() }, [
    titulo ? el('h2', { class: 'cartao__titulo', texto: titulo }) : null, ...[].concat(filhos),
  ]);
}
export function botaoAcao(rotulo, aoClicar, { secundario = false, largo = false } = {}) {
  let enviando = false;
  const b = el('button', { type: 'button', class: `acao ${secundario ? 'acao--secundaria' : ''} ${largo ? 'acao--larga' : ''}`.trim(), texto: rotulo,
    onclick: async (ev) => {
      if (enviando) return;
      enviando = true; b.disabled = true; b.setAttribute('aria-busy', 'true');
      try { await aoClicar(ev); } catch (e) { aviso(e.message, 'erro'); }
      finally { enviando = false; b.disabled = false; b.removeAttribute('aria-busy'); }
    },
  });
  return b;
}
export function pilulas(opcoes, valor, aoMudar, { aria } = {}) {
  const grupo = el('div', { class: 'pilulas', role: 'tablist', 'aria-label': aria });
  const selecionar = (v, focar = false) => {
    for (const b of grupo.children) {
      const ativo = b.dataset.valor === String(v);
      b.setAttribute('aria-selected', String(ativo)); b.tabIndex = ativo ? 0 : -1;
      if (ativo && focar) b.focus();
    }
    aoMudar(v);
  };
  for (const [i, o] of opcoes.entries()) grupo.append(el('button', {
    type: 'button', role: 'tab', class: 'pilula', texto: o.rotulo, dados: { valor: o.valor },
    'aria-selected': String(o.valor === valor), tabindex: o.valor === valor ? 0 : -1,
    onclick: () => selecionar(o.valor),
    onkeydown: (e) => {
      const destinos = { ArrowRight: (i + 1) % opcoes.length, ArrowLeft: (i + opcoes.length - 1) % opcoes.length, Home: 0, End: opcoes.length - 1 };
      if (!Object.hasOwn(destinos, e.key)) return;
      e.preventDefault(); selecionar(opcoes[destinos[e.key]].valor, true);
    },
  }));
  return grupo;
}
export const selo = (texto, { tom = 'bom' } = {}) => el('span', { class: `selo selo--${['alerta', 'neutro'].includes(tom) ? tom : 'bom'}` }, [tom === 'alerta' ? icone('sino', { tamanho: 16 }) : null, texto]);
export function valorGrande(valor, { rotulo } = {}) {
  const p = partirValor(valor);
  return el('div', { class: 'valor-grande' }, [
    rotulo ? el('p', { class: 'valor-grande__rotulo', texto: rotulo }) : null,
    el('p', { class: 'valor-grande__numero num', 'aria-label': dinheiro(valor) }, [
      el('span', { class: 'valor-grande__moeda', texto: p.negativo ? '− R$' : 'R$' }),
      el('span', { texto: p.inteiro }), el('span', { class: 'valor-grande__centavos', texto: `,${p.centavos}` }),
    ]),
  ]);
}
export function linhaDeLista({ sigla, titulo, detalhe, valor, entrada = false, aoClicar = null }) {
  return el(aoClicar ? 'button' : 'div', { class: 'lista-linha', ...(aoClicar ? { type: 'button', onclick: aoClicar } : {}) }, [
    el('span', { class: 'lista-linha__sigla', texto: sigla ?? siglaDe(titulo) }),
    el('span', { class: 'lista-linha__texto' }, [el('strong', { texto: titulo }), el('span', { class: 'texto-suave', texto: detalhe })]),
    el('span', { class: `lista-linha__valor num ${entrada ? 'valor-entrada' : ''}`, texto: `${entrada ? '+ ' : ''}${dinheiro(valor)}` }),
  ]);
}
export function barraDeGasto({ rotulo, valor, fracao, tom = 0 }) {
  const preenchimento = el('span', { class: `barra-gasto__cor serie-${Math.abs(tom) % 4}` });
  preenchimento.style.width = `${Math.max(0, Math.min(1, fracao)) * 100}%`;
  return el('div', { class: 'barra-gasto' }, [
    el('div', { class: 'barra-gasto__cab' }, [el('span', { texto: rotulo }), el('strong', { class: 'num', texto: dinheiro(valor) })]),
    el('div', { class: 'barra-gasto__trilho', role: 'meter', 'aria-label': rotulo, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(Math.max(0, Math.min(1, fracao)) * 100) }, [preenchimento]),
  ]);
}
/**
 * Quais rótulos do eixo aparecem: todos até o limite; acima dele, um a cada
 * passo, sempre com o primeiro e o último. As barras continuam todas, e a
 * descrição acessível continua com todos os pontos.
 */
export function indicesDosRotulos(quantidade, limite = 7) {
  if (quantidade <= limite) return Array.from({ length: quantidade }, (_, i) => i);
  const passo = Math.ceil((quantidade - 1) / (limite - 1));
  const ultimo = quantidade - 1;
  const indices = [];
  for (let i = 0; i < ultimo; i += passo) indices.push(i);
  if (indices.length > 1 && ultimo - indices.at(-1) < passo) indices.pop();
  indices.push(ultimo);
  return indices;
}
export function barrasDoPeriodo(pontos, { aria } = {}) {
  const alturas = alturasDasBarras(pontos.map((p) => p.centavos));
  const visiveis = new Set(indicesDosRotulos(pontos.length));
  return el('div', { class: 'barras-periodo', role: 'img', 'aria-label': `${aria}: ${pontos.map((p) => `${p.rotulo}, ${dinheiro(p.centavos)}`).join('; ')}` }, pontos.map((p, i) => {
    const barra = el('span', { class: `barras-periodo__barra ${p.hoje ? 'barras-periodo__barra--hoje' : ''}` });
    barra.style.height = `${alturas[i]}%`;
    return el('div', { class: 'barras-periodo__ponto', title: `${p.rotulo}: ${dinheiro(p.centavos)}`, 'aria-hidden': 'true' }, [
      el('div', { class: 'barras-periodo__espaco' }, [barra]), el('span', { class: 'barras-periodo__rotulo', texto: visiveis.has(i) ? p.rotulo : '' }),
    ]);
  }));
}
let sequencia = 0;
export function folha(titulo, conteudo, { aoFechar = () => {}, rotuloFechar = 'Fechar' } = {}) {
  const foco = document.activeElement;
  const id = `folha-titulo-${++sequencia}`;
  const d = el('dialog', { class: 'folha-modal', 'aria-labelledby': id }, [
    el('div', { class: 'folha-modal__topo' }, [el('h2', { id, texto: titulo }), botaoAcao(rotuloFechar, () => d.close(), { secundario: true })]),
    conteudo,
  ]);
  // O foco só volta se nenhuma outra folha abriu enquanto o evento de fechar estava na fila.
  d.addEventListener('close', () => { d.remove(); if (foco?.isConnected && !document.querySelector('dialog[open]')) foco.focus(); aoFechar(); }, { once: true });
  document.body.append(d); d.showModal();
  return d;
}
export const vazio = ({ titulo, texto, acao = null }) => el('div', { class: 'estado-vazio' }, [
  icone('alvo', { tamanho: 36 }), el('h2', { texto: titulo }), el('p', { class: 'texto-suave', texto }), acao,
]);

/** O olho do topo: esconde e mostra os valores em todo o app, e lembra. */
const CHAVE_OCULTAR = 'financas.ocultarValores';
export function valoresOcultos() {
  try { return localStorage.getItem(CHAVE_OCULTAR) === '1'; } catch { return false; }
}
export function aplicarOcultos(sim = valoresOcultos()) {
  document.body.classList.toggle('valores-ocultos', Boolean(sim));
}
export function botaoOlho({ classe = '' } = {}) {
  const b = el('button', { type: 'button', class: `olho ${classe}`.trim() });
  const pintar = () => {
    const oculto = valoresOcultos();
    b.setAttribute('aria-pressed', String(oculto));
    b.setAttribute('aria-label', oculto ? 'Mostrar valores' : 'Esconder valores');
    b.replaceChildren(icone(oculto ? 'olho_fechado' : 'olho', { tamanho: 22 }));
  };
  b.addEventListener('click', () => {
    const novo = !valoresOcultos();
    try { localStorage.setItem(CHAVE_OCULTAR, novo ? '1' : '0'); } catch { /* sem armazenamento: vale só nesta tela */ }
    aplicarOcultos(novo);
    pintar();
  });
  pintar();
  return b;
}

const percentualOrcamento = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
export const formatarUsoOrcamento = (fracao) => percentualOrcamento.format(fracao);

/** Situação mensal já calculada pelo servidor, com os mesmos totais nas duas telas. */
export function indicadorOrcamento(situacao) {
  const orcado = Number(situacao.total_orcado_centavos ?? 0);
  const gasto = Number(situacao.total_gasto_centavos ?? 0);
  const restante = Number(situacao.total_restante_centavos ?? orcado - gasto);
  const fracao = orcado > 0 ? gasto / orcado : Number(gasto > 0);
  const pct = orcado > 0 ? fracao : 0;
  const dias = Number(situacao.dias_restantes);
  const passou = restante < 0;
  const trilho = barra(fracao, { classe: 'orcamento-indicador__barra' });
  trilho.removeAttribute('role');
  trilho.removeAttribute('aria-label');
  trilho.setAttribute('aria-hidden', 'true');

  return el('section', { class: `orcamento-indicador${passou ? ' orcamento-indicador--estouro' : ''}`, 'aria-label': 'Situação do orçamento' }, [
    el('p', { class: 'orcamento-indicador__rotulo', texto: passou ? 'Você passou do orçamento em' : 'Ainda dá para gastar' }),
    el('p', { class: 'orcamento-indicador__valor num ocultavel', texto: dinheiro(Math.abs(restante)) }),
    trilho,
    el('dl', { class: 'orcamento-indicador__numeros' }, [
      el('div', {}, [el('dt', { texto: 'Gasto' }), el('dd', { class: 'num ocultavel', texto: dinheiro(gasto) })]),
      el('div', {}, [el('dt', { texto: 'Planejado' }), el('dd', { class: 'num ocultavel', texto: dinheiro(orcado) })]),
    ]),
    el('p', { class: 'orcamento-indicador__nota' }, [
      el('span', { class: 'num', texto: `${formatarUsoOrcamento(pct)} usado` }),
      Number.isFinite(dias) && dias > 0
        ? el('span', { texto: dias === 1 ? 'Falta 1 dia para o mês acabar' : `Faltam ${dias} dias para o mês acabar` })
        : null,
    ]),
  ]);
}

export function seletorDeMercado(oferta, selecionar) {
  if (!(oferta?.mercados?.length > 1)) return null;
  const nomes = { BR: 'Brasil (BRL)', US: 'Estados Unidos (USD)' };
  const select = el('select', { name: 'mercado', class: 'entrada', onchange: async () => {
    select.disabled = true;
    try { await selecionar(select.value, select); }
    finally { select.disabled = false; }
  } }, oferta.mercados.map(valor => el('option', { value: valor, texto: nomes[valor] })));
  select.value = oferta.mercado;
  return el('label', { class: 'campo' }, [el('span', { class: 'campo__rotulo', texto: 'Mercado da oferta' }), select]);
}
