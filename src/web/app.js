/**
 * app.js — cliente HTTP, roteador e casca da aplicação.
 *
 * ES modules nativos servidos pelo próprio servidor. Sem bundler, sem
 * framework, sem dependência (secao 8).
 */
import { el, aviso, fecharModal, resetarIndice, icone, marcaY, modal } from './componentes.js';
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

/**
 * Access token da sessão.
 *
 * Vive em MEMÓRIA — nem `localStorage`, nem `sessionStorage`. Os dois são
 * legíveis por qualquer script da página, então um XSS levaria o token embora.
 * Em memória, ele morre com a aba, e quem sobrevive ao recarregamento é o
 * refresh: cookie `HttpOnly`, que script nenhum lê.
 *
 * O custo é uma chamada a `/api/auth/refresh` a cada abertura, e ela é barata.
 */
let acesso = null;
let expiraEm = 0;

export function definirAcesso(r) {
  acesso = r?.access ?? null;
  expiraEm = r?.expira_em ? Date.parse(r.expira_em) : 0;
}

export function estaLogado() {
  return Boolean(acesso);
}

/** Renova quando falta menos de um minuto. Devolve `true` se há acesso válido. */
async function garantirAcesso() {
  if (acesso && Date.now() < expiraEm - 60_000) return true;
  try {
    const r = await requisitar('/api/auth/refresh', { metodo: 'POST' });
    definirAcesso(r);
    return true;
  } catch {
    definirAcesso(null);
    return false;
  }
}

/** A chamada crua, sem a renovação automática — usada pelo próprio refresh. */
async function requisitar(caminho, { metodo = 'GET', corpo = null, query = null } = {}) {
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
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    // O cookie do refresh é `SameSite=Strict` e `Path=/api/auth`; sem
    // `credentials`, o `fetch` não o envia nem para a própria origem.
    credentials: 'same-origin',
  };
  // O token de inicialização continua indo enquanto não houver conta criada;
  // o servidor o ignora a partir da primeira. Mandar os dois não é redundância
  // inútil: é o que faz a transição de "app local" para "app com login"
  // acontecer sem uma versão intermediária quebrada.
  if (token) opcoes.headers['X-Token'] = token;
  if (acesso) opcoes.headers.Authorization = `Bearer ${acesso}`;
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

/**
 * A chamada que as telas usam.
 *
 * Renova o access token ANTES de precisar dele, e não depois de tomar 401 —
 * reagir ao 401 significaria refazer a requisição, e a que falhou pode ter
 * sido um POST: repetir uma mutação por conta própria é como se lança a mesma
 * despesa duas vezes.
 */
export async function api(caminho, opcoes = {}) {
  if (exigeLogin) await garantirAcesso();
  return requisitar(caminho, opcoes);
}

/** Ligado quando o servidor diz que existe conta cadastrada. */
let exigeLogin = false;
export function definirExigeLogin(v) { exigeLogin = Boolean(v); }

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
    document.title = `${tela.titulo} · yFinnance`;
    // Voltar ao topo é parte de navegar: sem isto, ir de uma tela longa para
    // uma curta deixa a nova tela começando no meio.
    document.querySelector('.folha')?.scrollTo?.({ top: 0 });
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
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
  atualizarPendencias();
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

/**
 * As seis cores de marca.
 *
 * O `hex` aqui existe só para pintar a bolinha do seletor — quem manda na
 * interface é o `data-cor` na raiz e o CSS. Duplicar o valor nos dois lugares é
 * feio, mas a alternativa (ler a variável computada) depende de o tema já ter
 * sido aplicado, e o seletor é desenhado antes disso.
 */
const CORES = [
  { id: 'azul', nome: 'Azul', hex: '#2563eb' },
  { id: 'verde', nome: 'Verde', hex: '#059669' },
  { id: 'violeta', nome: 'Violeta', hex: '#7c3aed' },
  { id: 'grafite', nome: 'Grafite', hex: '#475467' },
  { id: 'carmim', nome: 'Carmim', hex: '#e11d48' },
  { id: 'ambar', nome: 'Âmbar', hex: '#d97706' },
];

let temaAtual = 'auto';
let corAtual = 'azul';

function aplicarTema() {
  if (temaAtual === 'auto') document.documentElement.removeAttribute('data-tema');
  else document.documentElement.setAttribute('data-tema', temaAtual);
  if (corAtual === 'azul') document.documentElement.removeAttribute('data-cor');
  else document.documentElement.setAttribute('data-cor', corAtual);
}

function iniciarTema() {
  temaAtual = localStorage.getItem('financas.tema') ?? 'auto';
  if (!CICLO.includes(temaAtual)) temaAtual = 'auto';
  corAtual = localStorage.getItem('financas.cor') ?? 'azul';
  if (!CORES.some((c) => c.id === corAtual)) corAtual = 'azul';
  aplicarTema();
}

function trocarTema() {
  temaAtual = CICLO[(CICLO.indexOf(temaAtual) + 1) % CICLO.length];
  localStorage.setItem('financas.tema', temaAtual);
  aplicarTema();
  montarTopo();
}

function escolherCor() {
  const bolinhas = CORES.map((c) => el('button', {
    type: 'button',
    class: `cor ${c.id === corAtual ? 'ativa' : ''}`.trim(),
    estilo: { background: c.hex },
    title: c.nome,
    'aria-label': c.nome,
    'aria-pressed': c.id === corAtual ? 'true' : 'false',
    onclick: (ev) => {
      corAtual = c.id;
      localStorage.setItem('financas.cor', c.id);
      aplicarTema();
      for (const b of ev.currentTarget.parentElement.children) {
        const ativa = b.title === c.nome;
        b.classList.toggle('ativa', ativa);
        b.setAttribute('aria-pressed', ativa ? 'true' : 'false');
      }
    },
  }));

  modal('Cor do yFinnance', el('div', {}, [
    el('p', { class: 'secao__nota', texto: 'A cor pinta a lateral, os botões e o destaque. Entrada e saída continuam verde e vermelho em qualquer uma delas — cor de marca nunca diz se o número é bom ou ruim.' }),
    el('div', { class: 'cores' }, bolinhas),
  ]), { largura: '26rem' });
}

// ---------------------------------------------------------------------------
// Barra superior
// ---------------------------------------------------------------------------

let pendencias = 0;

function botaoDeIcone(nome, rotulo, aoClicar, selo = 0) {
  return el('button', {
    type: 'button', class: 'icone-botao', title: rotulo, 'aria-label': rotulo, onclick: aoClicar,
  }, [
    icone(nome, { tamanho: 19 }),
    selo > 0 ? el('span', { class: 'icone-botao__selo', texto: selo > 99 ? '99+' : String(selo) }) : null,
  ]);
}

function montarTopo() {
  const alvo = document.getElementById('topo-acoes');
  if (!alvo) return;
  alvo.replaceChildren(
    botaoDeIcone('sino',
      pendencias > 0 ? `${pendencias} lançamento(s) sem categoria neste mês` : 'Nada sem categoria neste mês',
      () => irPara('transacoes/sem-categoria'), pendencias),
    botaoDeIcone('lua', `Tema: ${NOMES[temaAtual]} — clique para trocar`, trocarTema),
    botaoDeIcone('paleta', 'Cor do app', escolherCor),
    estaLogado() ? botaoDeIcone('ajustes', 'Sua conta', menuDaConta) : null,
  );
}

/** Conta: quem sou, sessões abertas, trocar senha, sair. */
async function menuDaConta() {
  const eu = await api('/api/auth/eu').catch(() => null);
  const sessoes = await api('/api/auth/sessoes').catch(() => ({ sessoes: [] }));
  const abertas = sessoes.sessoes.filter((s) => !s.revogada_em);

  const atual = el('input', { type: 'password', class: 'entrada', autocomplete: 'current-password' });
  const nova = el('input', { type: 'password', class: 'entrada', autocomplete: 'new-password' });
  const erro = el('p', { class: 'campo__erro' });

  modal('Sua conta', el('div', { class: 'formulario' }, [
    el('div', { class: 'pauta' }, [
      el('div', { class: 'linha' }, [
        el('span', { class: 'linha__rotulo', texto: 'E-mail' }),
        el('span', { class: 'linha__valor linha__valor--esq', texto: eu?.usuario?.email ?? '—' }),
      ]),
      el('div', { class: 'linha' }, [
        el('span', { class: 'linha__rotulo', texto: 'Sessões abertas' }),
        el('span', { class: 'linha__valor', texto: String(abertas.length) }),
      ]),
    ]),
    el('h4', { class: 'secao__titulo', texto: 'Trocar a senha' }),
    el('label', { class: 'campo' }, [el('span', { class: 'campo__rotulo', texto: 'Senha atual' }), atual]),
    el('label', { class: 'campo' }, [
      el('span', { class: 'campo__rotulo', texto: 'Nova senha' }), nova,
      el('span', { class: 'campo__dica', texto: 'Trocar a senha encerra TODAS as sessões, inclusive esta — você entra de novo em seguida.' }),
    ]),
    erro,
  ]), {
    largura: '28rem',
    acoes: [
      el('button', {
        type: 'button', class: 'botao botao--perigo', texto: 'Sair',
        onclick: async () => {
          await api('/api/auth/logout', { metodo: 'POST' }).catch(() => {});
          definirAcesso(null);
          location.reload();
        },
      }),
      el('button', { type: 'button', class: 'botao botao--fantasma', texto: 'Fechar', onclick: fecharModal }),
      el('button', {
        type: 'button', class: 'botao botao--forte', texto: 'Trocar senha',
        onclick: async () => {
          erro.textContent = '';
          try {
            await api('/api/auth/senha', { metodo: 'POST', corpo: { atual: atual.value, nova: nova.value } });
            definirAcesso(null);
            location.reload();
          } catch (e) {
            erro.textContent = e.message;
          }
        },
      }),
    ],
  });
}

/**
 * Conta o que espera decisão minha.
 *
 * Era a caixa de entrada do assistente, que deixou de existir como tela — a
 * confirmação passou para o próprio chat. O que sobrou como pendência de
 * verdade é o lançamento SEM CATEGORIA: enquanto ele existe, todo relatório
 * por categoria está incompleto, e nada na tela diz isso.
 *
 * Falhar aqui zera o contador em vez de derrubar a barra: sino quebrado é pior
 * que sino zerado.
 */
async function atualizarPendencias() {
  try {
    const mes = new Date().toISOString().slice(0, 7);
    const t = await api('/api/transacoes/totais', { query: { mes, regime: estado.regime } });
    pendencias = t.sem_categoria ?? 0;
  } catch {
    pendencias = 0;
  }
  montarTopo();
  marcarSeloDoMenu();
}

function marcarSeloDoMenu() {
  const item = document.querySelector('.menu__item[data-tela="transacoes"]');
  if (!item) return;
  item.querySelector('.menu__selo')?.remove();
  if (pendencias > 0) {
    item.insertBefore(el('span', { class: 'menu__selo', texto: pendencias > 99 ? '99+' : String(pendencias) }),
      item.querySelector('.menu__tecla'));
  }
}

// ---------------------------------------------------------------------------
// Gaveta (mobile), busca global e botão flutuante
// ---------------------------------------------------------------------------

function gaveta() {
  const lateral = document.getElementById('lateral');
  const veu = document.getElementById('veu');
  const abrir = document.getElementById('abrir-menu');

  const alternar = (aberta) => {
    lateral.classList.toggle('aberta', aberta);
    veu.hidden = !aberta;
    document.body.classList.toggle('travado', aberta);
    abrir?.setAttribute('aria-expanded', aberta ? 'true' : 'false');
    if (aberta) lateral.querySelector('.menu__item')?.focus();
  };

  abrir?.addEventListener('click', () => alternar(true));
  document.getElementById('fechar-menu')?.addEventListener('click', () => alternar(false));
  veu?.addEventListener('click', () => alternar(false));
  // Navegar fecha a gaveta: sem isto, tocar num item do menu troca a tela
  // atrás de um painel que continua cobrindo a tela inteira.
  window.addEventListener('hashchange', () => alternar(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && lateral.classList.contains('aberta')) alternar(false);
  });
}

function buscaGlobal() {
  const campo = document.getElementById('busca-global');
  campo?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const termo = campo.value.trim();
    campo.blur();
    irPara(termo ? `transacoes/busca/${encodeURIComponent(termo)}` : 'transacoes');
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
        el('span', { class: 'menu__icone' }, [icone(t.icone ?? nome, { tamanho: 18 })]),
        el('span', { class: 'menu__nome', texto: t.titulo }),
        el('span', { class: 'menu__tecla', texto: t.tecla ?? '' }),
      ]);
    }),
  ])));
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
      // A busca da tela de lançamentos ganha do campo global quando existe: ela
      // já está no contexto do filtro que está à vista.
      (document.querySelector('[name="busca"]') ?? document.getElementById('busca-global'))?.focus();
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

/**
 * Tela de entrada: criar a conta do dono, ou entrar.
 *
 * Ela é desenhada aqui e não em `telas.js` de propósito: `telas.js` só roda
 * depois de `recarregarBase()`, que precisa de sessão. A tela que dá a sessão
 * não pode depender dela.
 */
function telaDeEntrada({ criar }) {
  const erro = el('p', { class: 'campo__erro' });
  const email = el('input', { type: 'email', name: 'email', class: 'entrada', autocomplete: 'username', required: 'required' });
  const senha = el('input', { type: 'password', name: 'senha', class: 'entrada', autocomplete: criar ? 'new-password' : 'current-password', required: 'required' });
  const nome = el('input', { type: 'text', name: 'nome', class: 'entrada', autocomplete: 'name' });

  const enviar = async () => {
    erro.textContent = '';
    try {
      const r = await requisitar(criar ? '/api/auth/registrar' : '/api/auth/login', {
        metodo: 'POST',
        corpo: { email: email.value.trim(), senha: senha.value, nome: nome.value.trim() },
      });
      definirAcesso(r);
      definirExigeLogin(true);
      await iniciarApp();
    } catch (e) {
      erro.textContent = e.message;
      senha.value = '';
      senha.focus();
    }
  };

  const formulario = el('form', {
    class: 'entrar__caixa',
    onsubmit: (ev) => { ev.preventDefault(); enviar(); },
  }, [
    el('div', { class: 'entrar__marca' }, [
      el('span', { class: 'marca__simbolo' }, [marcaY({ tamanho: 26 })]),
      el('span', { class: 'entrar__nome' }, [el('b', { texto: 'y' }), 'Finnance']),
    ]),
    el('h1', { class: 'entrar__titulo', texto: criar ? 'Crie a sua conta' : 'Entrar' }),
    el('p', { class: 'entrar__sub', texto: criar
      ? 'Esta é a conta dona do app. A senha protege os seus dados nesta máquina.'
      : 'Use o e-mail e a senha que você cadastrou.' }),
    el('label', { class: 'campo' }, [el('span', { class: 'campo__rotulo', texto: 'E-mail' }), email]),
    criar ? el('label', { class: 'campo' }, [el('span', { class: 'campo__rotulo', texto: 'Nome' }), nome]) : null,
    el('label', { class: 'campo' }, [
      el('span', { class: 'campo__rotulo', texto: 'Senha' }), senha,
      criar ? el('span', { class: 'campo__dica', texto: 'Pelo menos 10 caracteres. Comprimento vale mais que símbolo — prefira uma frase.' }) : null,
    ]),
    erro,
    el('button', { type: 'submit', class: 'botao botao--forte entrar__acao', texto: criar ? 'Criar conta e entrar' : 'Entrar' }),
  ]);

  return el('div', { class: 'entrar' }, [formulario]);
}

async function iniciar() {
  iniciarTema();
  document.getElementById('marca-simbolo')?.replaceChildren(marcaY({ tamanho: 30 }));

  // Antes de qualquer coisa: este app já tem dono?
  let estadoAuth = { precisa_criar_conta: false, exige_login: false };
  try {
    estadoAuth = await requisitar('/api/auth/estado');
  } catch {
    // Servidor antigo ou fora do ar: segue o caminho local de sempre.
  }
  definirExigeLogin(estadoAuth.exige_login);

  if (estadoAuth.precisa_criar_conta || estadoAuth.exige_login) {
    document.body.classList.add('sem-casca');
    if (estadoAuth.exige_login && await garantirAcesso()) {
      // Já havia refresh válido no cookie: entra direto.
      document.body.classList.remove('sem-casca');
      return iniciarApp();
    }
    conteudo().replaceChildren(telaDeEntrada({ criar: estadoAuth.precisa_criar_conta }));
    document.querySelector('[name="email"]')?.focus();
    return;
  }

  return iniciarApp();
}

async function iniciarApp() {
  document.body.classList.remove('sem-casca');

  if (!token && !estaLogado()) {
    conteudo().replaceChildren(telaDeErro(Object.assign(new Error('token de sessão ausente nesta aba'), { status: 401 })));
    return;
  }

  montarMenu();
  montarTopo();
  atalhos();
  gaveta();
  buscaGlobal();
  document.getElementById('fab')?.addEventListener('click', () => TELAS.transacoes.novo?.());
  window.addEventListener('hashchange', () => navegar(rotaAtual(), { forcar: true }));

  try {
    await recarregarBase();
  } catch (e) {
    conteudo().replaceChildren(telaDeErro(e));
    return;
  }

  document.getElementById('barra-estado')?.replaceChildren(...barraDeEstado());
  atualizarPendencias();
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
