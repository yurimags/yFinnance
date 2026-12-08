import { el, icone, marcaY } from './componentes.js';
import { cartao } from './pecas.js';
import { CONVITE_WHATSAPP, ROTA_WHATSAPP, textoDoAssistente } from './mais.js';
export const AREAS = [
  { id: 'resumo', rotulo: 'Resumo' },
  { id: 'lancamentos', rotulo: 'Lançamentos' },
  { id: 'planos', rotulo: 'Planos' },
  { id: 'mais', rotulo: 'Mais' },
];
export const ROTA_PADRAO = 'resumo';
const rotas = new Map([
  ['resumo', ['resumo', 'painel']], ['painel', ['resumo', 'painel']], ['relatorios', ['resumo', 'relatorios']],
  ['lancamentos', ['lancamentos', 'transacoes']], ['transacoes', ['lancamentos', 'transacoes']],
  ['faturas', ['lancamentos', 'faturas']], ['importar', ['lancamentos', 'importar']],
  ['planos', ['planos', 'planos']], ['orcamentos', ['planos', 'orcamentos']],
  ['assinaturas', ['planos', 'assinaturas']], ['fluxo', ['planos', 'fluxo']],
  ['minha-assinatura', ['mais', 'minha-assinatura']], ['meus-dados', ['mais', 'meus-dados']], ['sair', ['mais', 'sair']],
  ['whatsapp', ['mais', 'whatsapp']], ['instagram', ['mais', 'instagram']],
  ['open-finance', ['mais', 'open-finance']],
  ['aparencia', ['mais', 'aparencia']],
  ['mais', ['mais', 'mais']], ['categorias', ['mais', 'categorias']], ['ajustes', ['mais', 'ajustes']], ['contas', ['mais', 'contas']],
]);
export function resolverRota(nome, { openFinanceDisponivel = false } = {}) {
  if (nome === 'open-finance' && !openFinanceDisponivel) nome = 'mais';
  const [area, tela] = rotas.get(nome) ?? rotas.get(ROTA_PADRAO);
  return { area, tela };
}

const icones = { resumo: 'painel', lancamentos: 'transacoes', planos: 'orcamentos', mais: 'ajustes' };
function linkArea(a, classe) {
  return el('a', { class: classe, href: `#/${a.id}`, dados: { area: a.id } }, [
    icone(icones[a.id], { tamanho: 22 }), el('span', { texto: a.rotulo }),
  ]);
}
export function montarCasca({ aoNovoLancamento }) {
  document.getElementById('marca-simbolo')?.replaceChildren(marcaY({ tamanho: 42 }));
  document.getElementById('menu')?.replaceChildren(...AREAS.map((a) => linkArea(a,'area-link')));
  const novo = el('button', {
    type: 'button', class: 'acao acao--larga', texto: '+ Novo lançamento', onclick: aoNovoLancamento,
  });
  const convite = cartao([
    el('strong', { texto: 'Seu dinheiro, por mensagem' }),
    el('p', { class: 'convite-whatsapp__estado', texto: CONVITE_WHATSAPP }),
    el('a', { class: 'mais-link', href: ROTA_WHATSAPP, texto: 'Conectar o WhatsApp' }),
  ], { classe: 'convite-whatsapp' });
  document.getElementById('lateral-acoes')?.replaceChildren(novo, convite);
  const barra = document.querySelector('.barra-inferior');
  if (barra) {
    const itens = AREAS.map((a) => linkArea(a,'barra-inferior__area'));
    const mais = el('button', {
      type: 'button', class: 'acao barra-inferior__novo', texto: '+',
      'aria-label': 'Novo lançamento', onclick: aoNovoLancamento,
    });
    itens.splice(2,0,mais); barra.replaceChildren(...itens);
  }
}
export function mostrarAssistenteNaLateral(assistente) {
  const texto = document.querySelector('.convite-whatsapp__estado');
  if (texto) texto.textContent = assistente?.ativo === true ? textoDoAssistente(assistente) : CONVITE_WHATSAPP;
}

export function marcarArea(id) {
  for (const a of document.querySelectorAll('a[data-area]')) {
    if (a.dataset.area === id) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
}

/** Acesso permanente às telas que ainda vivem dentro de cada área. */
export function atalhosDaArea(area, tela) {
  if (area === 'mais' && tela !== 'mais') {
    return el('a', { class: 'mais-link mais-voltar', href: '#/mais' }, [
      icone('seta_esquerda', { tamanho: 16 }), 'Voltar para Mais',
    ]);
  }
  const destinos = {
    resumo: [['resumo','Resumo','painel'],['relatorios','Relatórios','relatorios']],
    planos: [['planos','Planos','planos'],['orcamentos','Orçamentos','orcamentos'],['assinaturas','Assinaturas','assinaturas'],['fluxo','Fluxo de caixa','fluxo']],
  };
  const itens = destinos[area];
  if (!itens) return null;
  return el('nav', { class: 'atalhos-area', 'aria-label': `Telas de ${area === 'resumo' ? 'Resumo' : 'Planos'}` }, itens.filter(([, , id]) => id !== 'planos' || tela !== 'planos').map(([rota,rotulo,id]) =>
    el('a', { href: `#/${rota}`, texto: rotulo, 'aria-current': id === tela ? 'location' : null })));
}

/** Selo com o número de pendências no link da área Lançamentos (lateral e barra). Some em zero. */
export function marcarPendencias(n) {
  const qtd = Math.max(0, Number(n) || 0);
  for (const a of document.querySelectorAll('a[data-area="lancamentos"]')) {
    a.querySelector('.area-pendencias')?.remove();
    if (qtd === 0) continue;
    a.append(el('span', { class: 'area-pendencias' }, [
      el('span', { class: 'area-pendencias__numero', 'aria-hidden': 'true', texto: qtd > 99 ? '99+' : String(qtd) }),
      el('span', { class: 'sr-so-leitor', texto: `, ${qtd} para conferir` }),
    ]));
  }
}
