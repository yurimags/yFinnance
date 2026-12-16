import { t } from './idioma.js';
import { el, icone, marcaY } from './componentes.js';
import { conviteDoTelegram, conviteDoWhatsApp } from './mais.js';
import { usaJanelaWindows } from './desktop-windows.js';
export const AREAS = [
  { id: 'resumo', get rotulo() { return t('Início', 'Home'); } },
  { id: 'lancamentos', get rotulo() { return t('Extrato', 'Transactions'); } },
  { id: 'planos', get rotulo() { return t('Planejar', 'Plan'); } },
  { id: 'mais', get rotulo() { return t('Perfil', 'Profile'); } },
];
export const ROTA_PADRAO = 'resumo';
const rotas = new Map([
  ['resumo', ['resumo', 'painel']], ['painel', ['resumo', 'painel']], ['relatorios', ['resumo', 'relatorios']],
  ['lancamentos', ['lancamentos', 'transacoes']], ['transacoes', ['lancamentos', 'transacoes']],
  ['faturas', ['lancamentos', 'faturas']], ['importar', ['lancamentos', 'importar']],
  ['planos', ['planos', 'planos']], ['orcamentos', ['planos', 'orcamentos']],
  ['assinaturas', ['planos', 'assinaturas']], ['fluxo', ['planos', 'fluxo']],
  ['minha-assinatura', ['mais', 'minha-assinatura']], ['meus-dados', ['mais', 'meus-dados']], ['sair', ['mais', 'sair']],
  ['telegram', ['mais', 'telegram']], ['whatsapp', ['mais', 'whatsapp']],
  ['google', ['mais', 'google']],
  ['atendimento', ['mais', 'atendimento']],
  ['open-finance', ['mais', 'open-finance']],
  ['aparencia', ['mais', 'aparencia']],
  ['mais', ['mais', 'mais']], ['categorias', ['mais', 'categorias']], ['ajustes', ['mais', 'mais']], ['contas', ['mais', 'contas']],
]);
export function resolverRota(nome) {
  const [area, tela] = rotas.get(nome) ?? rotas.get(ROTA_PADRAO);
  return { area, tela };
}

const icones = { resumo: 'painel', lancamentos: 'extrato', planos: 'relatorios', mais: 'perfil' };
const modoInstalado = globalThis.matchMedia?.('(display-mode: standalone)');
let pedidoDeInstalacao = null;
let instalado = false;

function atualizarInstalacao() {
  const disponivel = Boolean(pedidoDeInstalacao && !instalado && !modoInstalado?.matches);
  for (const botao of document.querySelectorAll('[data-instalar-yfinnance]')) {
    if (!disponivel && document.activeElement === botao) botao.closest('main')?.focus({ preventScroll: true });
    botao.hidden = !disponivel;
  }
}

globalThis.window?.addEventListener('beforeinstallprompt', (evento) => {
  evento.preventDefault();
  pedidoDeInstalacao = evento;
  atualizarInstalacao();
});
globalThis.window?.addEventListener('appinstalled', () => {
  instalado = true;
  pedidoDeInstalacao = null;
  atualizarInstalacao();
});
modoInstalado?.addEventListener('change', atualizarInstalacao);

export function botaoDeInstalacao() {
  if (usaJanelaWindows()) return null;
  const botao = el('button', {
    type: 'button', class: 'acao acao--secundaria instalar-app', 'data-instalar-yfinnance': '',
    texto: t('Instalar yFinnance', 'Install yFinnance'),
    onclick: async () => {
      if (!pedidoDeInstalacao || instalado || modoInstalado?.matches) return;
      const evento = pedidoDeInstalacao;
      pedidoDeInstalacao = null;
      try { await evento.prompt(); }
      catch { /* O navegador pode retirar a oferta antes de abrir a janela. */ }
      finally { atualizarInstalacao(); }
    },
  });
  botao.hidden = !pedidoDeInstalacao || instalado || Boolean(modoInstalado?.matches);
  return botao;
}

function linkArea(a, classe) {
  return el('a', { class: classe, href: `#/${a.id}`, dados: { area: a.id } }, [
    icone(icones[a.id], { tamanho: 22 }), el('span', { texto: a.rotulo }),
  ]);
}
export function montarCasca({ aoNovoLancamento, mostrarSaida = false }) {
  document.getElementById('marca-simbolo')?.replaceChildren(marcaY({ tamanho: 42 }));
  document.getElementById('menu')?.replaceChildren(...AREAS.map((a) => linkArea(a,'area-link')));
  const novo = el('button', {
    type: 'button', class: 'acao acao--larga', texto: t('+ Novo lançamento', '+ New transaction'), onclick: aoNovoLancamento,
  });
  const lateral = document.getElementById('lateral-acoes');
  lateral?.replaceChildren(novo);
  if (mostrarSaida) lateral?.append(el('a', { class: 'area-link', href: '#/sair' }, [
    icone('sair', { tamanho: 22 }), el('span', { texto: t('Sair', 'Sign out') }),
  ]));
  const barra = document.querySelector('.barra-inferior');
  if (barra) {
    const itens = AREAS.map((a) => linkArea(a,'barra-inferior__area'));
    const mais = el('button', {
      type: 'button', class: 'acao barra-inferior__novo', texto: '+',
      'aria-label': t('Novo lançamento', 'New transaction'), onclick: aoNovoLancamento,
    });
    itens.splice(2,0,mais); barra.replaceChildren(...itens);
  }
}
export function mostrarAssistenteNaLateral(assistente) {
  const lateral = document.getElementById('lateral-acoes');
  if (!lateral) return;
  lateral.querySelector('.convite-telegram')?.remove();
  lateral.querySelector('.convite-whatsapp')?.remove();
  const telegram = conviteDoTelegram(assistente, { classe: 'convite-telegram' });
  const whatsapp = conviteDoWhatsApp(assistente, { classe: 'convite-whatsapp' });
  if (telegram) lateral.append(telegram);
  if (whatsapp) lateral.append(whatsapp);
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
      icone('seta_esquerda', { tamanho: 16 }), t('Voltar para o Perfil', 'Back to Profile'),
    ]);
  }
  // Na Início, os atalhos redondos já levam a Relatórios: o trilho some.
  if (area === 'resumo' && tela === 'painel') return null;
  const destinos = {
    resumo: [['resumo',t('Início', 'Home'),'painel'],['relatorios',t('Relatórios', 'Reports'),'relatorios']],
    planos: [['planos',t('Planejar', 'Plan'),'planos'],['orcamentos',t('Orçamentos', 'Budgets'),'orcamentos'],['assinaturas',t('Assinaturas', 'Recurring payments'),'assinaturas'],['fluxo',t('Fluxo de caixa', 'Cash flow'),'fluxo']],
  };
  const itens = destinos[area];
  if (!itens) return null;
  return el('nav', { class: 'atalhos-area', 'aria-label': area === 'resumo' ? t('Telas de Início', 'Home pages') : t('Telas de Planejar', 'Planning pages') }, itens.filter(([, , id]) => id !== 'planos' || tela !== 'planos').map(([rota,rotulo,id]) =>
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
      el('span', { class: 'sr-so-leitor', texto: t(', {n} para conferir', ', {n} to review', { n: qtd }) }),
    ]));
  }
}
