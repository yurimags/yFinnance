/**
 * app.js — cliente HTTP, roteador e casca da aplicação.
 *
 * ES modules nativos servidos pelo próprio servidor. Sem bundler, sem
 * framework, sem dependência (secao 8).
 */
import { el, aviso, fecharModal, resetarIndice } from './componentes.js';
import { TELAS, ORDEM_TELAS, GRUPOS_MENU } from './telas.js';
import * as anim from './anim.js';

// ---------------------------------------------------------------------------
// Token de sessão (ADR-0003: vem no fragmento, não na query)
// ---------------------------------------------------------------------------

const CHAVE_TOKEN = 'financas.token';

function capturarToken() {
  const doHash = new URLSearchParams(location.hash.replace(/^#/, '')).get('token');
  if (doHash) {
    sessionStorage.setItem(CHAVE_TOKEN, doHash);
    history.replaceState(null, '', `${location.pathname}#/painel`);
    return doHash;
  }
  return sessionStorage.getItem(CHAVE_TOKEN);
}

export const token = capturarToken();

export async function api(caminho, { metodo = 'GET', corpo = null, query = null } = {}) {
  let url = caminho;
  if (query) {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === '') continue;
      if (Array.isArray(v)) v.forEach((x) => sp.append(k, String(x)));
      else sp.append(k, String(v));
    }
    const s = sp.toString();
    if (s) url += `?${s}`;
  }

  const opcoes = {
    method: metodo,
    headers: { 'X-Token': token ?? '', Accept: 'application/json' },
    cache: 'no-store',
  };
  if (corpo !== null) {
    opcoes.headers['Content-Type'] = 'application/json';
    opcoes.body = JSON.stringify(corpo);
  }

  const resp = await fetch(url, opcoes);
  const dados = await resp.json().catch(() => ({ erro: `resposta ilegível (HTTP ${resp.status})` }));
  if (!resp.ok && resp.status !== 409) {
    const e = new Error(dados.erro ?? `HTTP ${resp.status}`);
    e.status = resp.status;
    e.campo = dados.campo ?? null;
    throw e;
  }
  if (resp.status === 409 && dados.erro) {
    const e = new Error(dados.erro);
    e.status = 409;
    e.campo = dados.campo ?? null;
    throw e;
  }
  return dados;
}

// ---------------------------------------------------------------------------
// Estado compartilhado — carregado uma vez e reaproveitado pelas telas
// ---------------------------------------------------------------------------

export const estado = {
  contas: [],
  categorias: [],
  arvore: [],
  config: {},
  regime: 'competencia',
  info: null,
};

export async function recarregarBase() {
  const [c, cat, est] = await Promise.all([
    api('/api/contas', { query: { arquivadas: '1' } }),
    api('/api/categorias', { query: { arquivadas: '1' } }),
    api('/api/estado'),
  ]);
  estado.contas = c.contas;
  estado.consolidado = c.consolidado;
  estado.categorias = cat.categorias;
  estado.arvore = cat.arvore;
  estado.info = est;
  estado.config = est.configuracoes;
  estado.regime = localStorage.getItem('financas.regime') ?? est.configuracoes.regime_padrao ?? 'competencia';
}

export function definirRegime(r) {
  estado.regime = r;
  localStorage.setItem('financas.regime', r);
  navegar(rotaAtual(), { forcar: true });
}

export function contaPorId(id) {
  return estado.contas.find((c) => c.conta_id === Number(id)) ?? null;
}

export function categoriaPorId(id) {
  return estado.categorias.find((c) => c.categoria_id === Number(id)) ?? null;
}

/** Opções de categoria com hierarquia visível no <select>. */
export function opcoesCategoria({ incluirVazio = true, tipos = null } = {}) {
  const opcoes = incluirVazio ? [{ valor: '', rotulo: '— sem categoria —' }] : [];
  for (const raiz of estado.arvore) {
    if (tipos && !tipos.includes(raiz.tipo)) continue;
    opcoes.push({ valor: raiz.categoria_id, rotulo: raiz.nome });
    for (const f of raiz.filhas) opcoes.push({ valor: f.categoria_id, rotulo: `    ${f.nome}` });
  }
  return opcoes;
}

export function opcoesConta({ incluirVazio = false, apenasAtivas = true, tipos = null } = {}) {
  const opcoes = incluirVazio ? [{ valor: '', rotulo: '— todas as contas —' }] : [];
  for (const c of estado.contas) {
    if (apenasAtivas && c.arquivada) continue;
    if (tipos && !tipos.includes(c.tipo)) continue;
    opcoes.push({ valor: c.conta_id, rotulo: c.nome });
  }
  return opcoes;
}

// ---------------------------------------------------------------------------
// Roteador por hash
// ---------------------------------------------------------------------------

const conteudo = () => document.getElementById('conteudo');

export function rotaAtual() {
  const bruto = location.hash.replace(/^#\/?/, '');
  const [nome, ...resto] = bruto.split('/');
  return { nome: nome || 'painel', args: resto };
}

let renderizando = false;

export async function navegar(rota, { forcar = false } = {}) {
  const alvo = typeof rota === 'string' ? { nome: rota, args: [] } : rota;
  const tela = TELAS[alvo.nome] ?? TELAS.painel;

  if (renderizando && !forcar) return;
  renderizando = true;
  fecharModal();

  marcarMenu(alvo.nome);
  const area = conteudo();
  area.setAttribute('aria-busy', 'true');

  try {
    resetarIndice();
    const no = await tela.render(alvo.args);
    area.replaceChildren(no);
    document.title = `${tela.titulo} · Finanças`;
    // Entrada escalonada dos blocos. Puramente visual: o conteúdo já está no
    // DOM e legível antes de a animação começar.
    anim.surgir(area.querySelectorAll('.secao'));
    anim.crescer(area.querySelectorAll('.gb__barra'));
  } catch (e) {
    area.replaceChildren(telaDeErro(e));
  } finally {
    area.removeAttribute('aria-busy');
    renderizando = false;
  }
}

export function irPara(caminho) {
  location.hash = `#/${caminho}`;
}

/** Recarrega dados-base e redesenha a tela atual. Usado após qualquer escrita. */
export async function atualizar() {
  await recarregarBase();
  document.getElementById('barra-estado')?.replaceChildren(...barraDeEstado());
  montarConexao();
  await navegar(rotaAtual(), { forcar: true });
}

function marcarMenu(nome) {
  for (const a of document.querySelectorAll('.menu__item')) {
    a.classList.toggle('ativo', a.dataset.tela === nome);
    if (a.dataset.tela === nome) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

function telaDeErro(e) {
  const dica = e.status === 401
    ? 'O token de sessão vale só para esta aba e é gerado a cada inicialização. Se você abriu de um favorito antigo, feche a aba e rode o iniciar.bat de novo.'
    : 'Confira se a janela de console do iniciar.bat ainda está aberta — fechar o console encerra o app.';
  return el('div', { class: 'secao' }, [
    el('div', { class: 'secao__indice', texto: '!!' }),
    el('div', { class: 'secao__corpo' }, [
      el('h2', { class: 'secao__titulo', texto: 'Algo deu errado' }),
      el('div', { class: 'aviso aviso--erro' }, [
        el('strong', { texto: `${e.status ? `HTTP ${e.status}: ` : ''}${e.message}` }),
      ]),
      el('p', { class: 'secao__nota', texto: dica }),
    ]),
  ]);
}

// ---------------------------------------------------------------------------
// Tema
// ---------------------------------------------------------------------------

const CICLO = ['auto', 'claro', 'escuro'];
const NOMES = { auto: 'automático', claro: 'claro', escuro: 'escuro' };

function iniciarTema() {
  let atual = localStorage.getItem('financas.tema') ?? 'auto';
  if (!CICLO.includes(atual)) atual = 'auto';
  const aplicar = () => {
    if (atual === 'auto') document.documentElement.removeAttribute('data-tema');
    else document.documentElement.setAttribute('data-tema', atual);
    const b = document.getElementById('botao-tema');
    if (b) b.textContent = `Tema: ${NOMES[atual]}`;
  };
  aplicar();
  document.getElementById('botao-tema')?.addEventListener('click', () => {
    atual = CICLO[(CICLO.indexOf(atual) + 1) % CICLO.length];
    localStorage.setItem('financas.tema', atual);
    aplicar();
  });
}

// ---------------------------------------------------------------------------
// Menu e atalhos
// ---------------------------------------------------------------------------

function montarMenu() {
  const nav = document.getElementById('menu');
  nav.replaceChildren(...GRUPOS_MENU.map((grupo) => el('div', { class: 'menu__grupo' }, [
    el('p', { class: 'menu__grupo-titulo', texto: grupo.titulo }),
    ...grupo.telas.filter((nome) => TELAS[nome]).map((nome) => {
      const t = TELAS[nome];
      return el('a', {
        class: 'menu__item',
        href: `#/${nome}`,
        dados: { tela: nome },
        title: `${t.dica ?? t.titulo}${t.tecla ? `  (G ${t.tecla})` : ''}`,
      }, [
        el('span', { class: 'menu__nome', texto: t.titulo }),
        el('span', { class: 'menu__tecla', texto: t.tecla ?? '' }),
      ]);
    }),
  ])));
}

/**
 * Chamada da Pluggy na lateral, acima do rodapé.
 *
 * Ela ficava só dentro de Ajustes, no meio de banco, backups e auditoria —
 * ou seja, invisível para quem não fosse procurar. Aqui ela é encontrável e
 * diz, em uma linha, em que estado está.
 */
async function montarConexao() {
  const alvo = document.getElementById('conexao');
  if (!alvo) return;

  let p;
  try {
    p = await api('/api/pluggy');
  } catch {
    return; // sem estado, melhor não mostrar nada do que mostrar errado
  }

  const pronta = p.ativa && p.credenciais.completo;
  const classe = pronta ? 'conectar--ligada' : p.ativa ? 'conectar--pendente' : '';
  const sub = pronta
    ? (p.ultima_sincronizacao ? `Sincronizado ${formatarQuando(p.ultima_sincronizacao)}` : 'Pronta para sincronizar')
    : p.ativa ? 'Falta preencher as credenciais' : 'Importe do banco automaticamente';

  const botaoConexao = el('button', {
    type: 'button',
    class: `conectar ${classe}`.trim(),
    title: pronta ? 'Sincronizar ou ajustar a conexão' : 'Conectar sua conta pelo Open Finance',
    onclick: () => TELAS.ajustes.conectar?.(),
  }, [
    el('span', { class: 'conectar__ponto' }),
    el('span', { class: 'conectar__texto' }, [
      el('span', { texto: pronta ? 'Banco conectado' : 'Conectar banco' }),
      el('span', { class: 'conectar__sub', texto: sub }),
    ]),
  ]);

  alvo.replaceChildren(botaoConexao);
}

function formatarQuando(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'agora';
  const minutos = Math.round((Date.now() - d.getTime()) / 60000);
  if (minutos < 1) return 'agora';
  if (minutos < 60) return `há ${minutos} min`;
  const horas = Math.round(minutos / 60);
  if (horas < 24) return `há ${horas} h`;
  return `há ${Math.round(horas / 24)} d`;
}

function atalhos() {
  let aguardandoG = false;
  document.addEventListener('keydown', (e) => {
    const emCampo = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    if (aguardandoG) {
      aguardandoG = false;
      const destino = ORDEM_TELAS.find((n) => TELAS[n].tecla?.toLowerCase() === e.key.toLowerCase());
      if (destino) { e.preventDefault(); irPara(destino); }
      return;
    }

    if (emCampo) return;

    if (e.key === 'g' || e.key === 'G') { aguardandoG = true; setTimeout(() => { aguardandoG = false; }, 1500); return; }
    if (e.key === 'n' || e.key === 'N') { e.preventDefault(); TELAS.transacoes.novo?.(); return; }
    if (e.key === '/') {
      e.preventDefault();
      const busca = document.querySelector('[name="busca"]');
      if (busca) busca.focus();
      else irPara('transacoes');
      return;
    }
    if (e.key === '?') { e.preventDefault(); mostrarAtalhos(); }
  });
}

function mostrarAtalhos() {
  import('./componentes.js').then(({ modal, el: e2 }) => {
    const linhas = [
      ['N', 'novo lançamento'],
      ['/', 'buscar'],
      ['G depois a tecla', 'ir para a tela'],
      ['Esc', 'fechar janela'],
      ['?', 'esta ajuda'],
      ...ORDEM_TELAS.filter((n) => TELAS[n].tecla).map((n) => [`G ${TELAS[n].tecla}`, TELAS[n].titulo]),
    ];
    modal('Atalhos de teclado', e2('div', { class: 'pauta' }, linhas.map(([k, v]) => e2('div', { class: 'linha' }, [
      e2('span', { class: 'linha__rotulo', texto: v }),
      e2('span', { class: 'linha__valor', texto: k }),
    ]))), { largura: '28rem' });
  });
}

// ---------------------------------------------------------------------------
// Início
// ---------------------------------------------------------------------------

async function iniciar() {
  iniciarTema();

  if (!token) {
    conteudo().replaceChildren(telaDeErro(Object.assign(new Error('token de sessão ausente nesta aba'), { status: 401 })));
    return;
  }

  montarMenu();
  atalhos();
  window.addEventListener('hashchange', () => navegar(rotaAtual(), { forcar: true }));

  try {
    await recarregarBase();
  } catch (e) {
    conteudo().replaceChildren(telaDeErro(e));
    return;
  }

  document.getElementById('barra-estado')?.replaceChildren(...barraDeEstado());
  montarConexao();
  if (!location.hash) location.hash = '#/painel';
  await navegar(rotaAtual(), { forcar: true });
}

/**
 * Rodapé da lateral. Só o que muda a minha decisão: se o banco está íntegro e
 * quanto tem dentro. A versão do schema e o estado da Pluggy saíram — a
 * primeira é informação de desenvolvedor, e a segunda passou a ter o botão de
 * conexão logo acima, que diz a mesma coisa com mais utilidade.
 */
function barraDeEstado() {
  const i = estado.info;
  return [
    el('span', { title: i.integridade.ok ? 'Banco íntegro' : 'Falha na verificação de integridade' }, [
      el('span', { class: `pip ${i.integridade.ok ? 'pip--ok' : 'pip--erro'}` }),
      i.integridade.ok ? 'Íntegro' : 'Problema',
    ]),
    el('span', { texto: `${i.banco.linhas.transacoes} lanç.` }),
    el('span', { texto: `${i.banco.linhas.contas} conta(s)` }),
  ];
}

export { aviso };
iniciar();
