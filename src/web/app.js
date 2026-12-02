/**
 * app.js — cliente HTTP, roteador e casca da aplicação.
 *
 * ES modules nativos servidos pelo próprio servidor. Sem bundler, sem
 * framework, sem dependência (secao 8).
 */
import { el, aviso, fecharModal, resetarIndice, icone, marcaY, modal, decodificar } from './componentes.js';
import { TELAS, ORDEM_TELAS } from './telas.js';
import * as anim from './anim.js';
import { cartao, botaoAcao } from './pecas.js';
import { resolverRota, ROTA_PADRAO, montarCasca, marcarArea, atalhosDaArea, marcarPendencias, mostrarAssistenteNaLateral } from './casca.js';
import { atualizarAbas } from './lancamentos.js';
import { CHAVE, lerPreferencia, aplicar } from './tema.js';
import { tenantDaSessao } from './mais.js';
import { abrirLancamento } from './lancamento.js';
import { iniciarPrimeiroAcesso } from './primeiro-acesso.js';

// ---------------------------------------------------------------------------
// Token de sessão (ADR-0003: vem no fragmento, não na query)
// ---------------------------------------------------------------------------

const CHAVE_TOKEN = 'financas.token';

function capturarToken() {
  const doHash = new URLSearchParams(location.hash.replace(/^#/, '')).get('token');
  if (doHash) {
    sessionStorage.setItem(CHAVE_TOKEN, doHash);
    history.replaceState(null, '', `${location.pathname}#/${ROTA_PADRAO}`);
    return doHash;
  }
  return sessionStorage.getItem(CHAVE_TOKEN);
}

export const token = capturarToken();

/**
 * A API respondeu na abertura? Só `iniciarApp` lê, e só para escolher a
 * mensagem de erro. Vive no módulo porque a montagem e `iniciarApp` são duas
 * funções, e passar isto por argumento obrigaria a mudar a assinatura de uma
 * função que já é chamada de outros dois lugares.
 */
let servidorOk = true;
let falhaDoServidor = null;
const definirServidorRespondeu = (v) => { servidorOk = v; };
const servidorRespondeuAoIniciar = () => servidorOk;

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
    e.assinatura = dados.assinatura ?? null;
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
  pendentesConferir: 0,
  assinaturaBloqueada: null,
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
  return { nome: nome || ROTA_PADRAO, args: resto };
}

let navegacaoAtual = 0;
let focarBusca = false;
let ultimaTela = null;
const TELAS_SEM_ASSINATURA = new Set(['mais', 'minha-assinatura', 'meus-dados', 'sair']);

export async function navegar(rota) {
  const bloqueio = estado.assinaturaBloqueada;
  if (document.body.classList.contains('sem-casca') && !bloqueio) return;
  const alvo = typeof rota === 'string' ? { nome: rota, args: [] } : rota;
  if (bloqueio && !TELAS_SEM_ASSINATURA.has(alvo.nome)) {
    history.replaceState(null, '', '#/mais');
    return navegar('mais');
  }
  const destino = resolverRota(alvo.nome);
  const tela = TELAS[destino.tela];

  const sequencia = ++navegacaoAtual;
  fecharModal();

  marcarArea(destino.area);
  const area = conteudo();
  area.setAttribute('aria-busy', 'true');

  try {
    resetarIndice();
    const no = await tela.render(alvo.args);
    if (sequencia !== navegacaoAtual) return;
    const atalhos = atalhosDaArea(destino.area, destino.tela);
    area.replaceChildren(...(atalhos ? [atalhos, no] : [no]));
    // O número de pendências pode ter chegado enquanto a tela era montada.
    atualizarAbas(estado.pendentesConferir);
    if (focarBusca && destino.area === 'lancamentos') { area.querySelector('[name="busca"]')?.focus(); focarBusca = false; }
    document.title = `${tela.titulo} · yFinnance`;
    if (destino.area === 'mais' && destino.tela !== ultimaTela) {
      const retorno = destino.tela === 'mais' && ultimaTela
        ? area.querySelector(`nav a[href="#/${ultimaTela}"], .mais-tela > a[href="#/${ultimaTela}"]`)
        : null;
      const foco = retorno ?? area.querySelector('h1');
      if (foco) {
        if (!retorno) foco.tabIndex = -1;
        foco.focus({ preventScroll: true });
      }
    }
    ultimaTela = destino.tela;
    // Voltar ao topo é parte de navegar: sem isto, ir de uma tela longa para
    // uma curta deixa a nova tela começando no meio.
    document.querySelector('.folha')?.scrollTo?.({ top: 0 });
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
    // Entrada escalonada dos blocos. Puramente visual: o conteúdo já está no
    // DOM e legível antes de a animação começar.
    anim.surgir(area.querySelectorAll('.secao'));
    anim.crescer(area.querySelectorAll('.gb__barra'));
  } catch (e) {
    if (sequencia === navegacaoAtual) area.replaceChildren(telaDeErro(e));
  } finally {
    if (sequencia === navegacaoAtual) area.removeAttribute('aria-busy');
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
  atualizarAssistenteNaLateral();
  await navegar(rotaAtual(), { forcar: true });
}

function telaDeErro(e) {
  const dica = e.status === 401
    ? 'Sua sessão expirou ou é inválida. Faça login novamente.'
    : 'Se o problema continuar, tente recarregar a página.';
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

export function preferenciaDeTema() {
  try { return lerPreferencia(localStorage.getItem(CHAVE)); }
  catch { return 'claro'; }
}

export function definirTema(tema) {
  try { localStorage.setItem(CHAVE, tema); } catch { /* aplica mesmo sem armazenamento */ }
  aplicar(tema);
}

// ---------------------------------------------------------------------------
// Barra superior
// ---------------------------------------------------------------------------

export const tenantAtual = () => tenantDaSessao(acesso);

function limparAcesso() {
  definirAcesso(null);
  sessionStorage.removeItem(CHAVE_TOKEN);
}

export async function sair() {
  if (exigeLogin) {
    const r = await api('/api/auth/logout', { metodo: 'POST' });
    if (r?.erro) throw new Error(r.erro);
  }
  limparAcesso();
  location.reload();
}

export function finalizarExclusao(tela) {
  limparAcesso();
  navegacaoAtual++;
  estado.assinaturaBloqueada = null;
  document.body.classList.add('sem-casca');
  const area = conteudo();
  area.removeAttribute('aria-busy');
  area.replaceChildren(tela);
  history.replaceState(null, '', location.pathname);
  document.title = 'Conta excluída · yFinnance';
  const titulo = tela.querySelector('h1');
  titulo.tabIndex = -1;
  titulo.focus();
}

/** Conta: quem sou, sessões abertas, trocar senha, sair. */
export async function menuDaConta() {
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
        onclick: async (e) => {
          const acao = e.currentTarget;
          acao.disabled = true;
          try { await sair(); }
          catch (falha) {
            erro.textContent = falha.message;
            acao.disabled = false;
            acao.focus();
          }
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
 * Conta as mensagens do assistente que esperam conferência (aba Conferir).
 *
 * Falhar aqui zera o contador em vez de derrubar a casca: selo quebrado é pior
 * que selo zerado. Cada chamada ganha um número; resposta antiga não escreve.
 */
let pedidoDeAssistente = 0;
async function atualizarAssistenteNaLateral() {
  const pedido = ++pedidoDeAssistente;
  const assistente = await api('/api/assistente').catch(() => null);
  if (pedido === pedidoDeAssistente) mostrarAssistenteNaLateral(assistente);
}

let pedidoDePendencias = 0;
async function atualizarPendencias() {
  const meu = ++pedidoDePendencias;
  let n = 0;
  try {
    const r = await api('/api/entrada/resumo');
    n = Math.max(0, Number(r?.pendentes) || 0);
  } catch {
    n = 0;
  }
  if (meu !== pedidoDePendencias) return;
  estado.pendentesConferir = n;
  marcarPendencias(n);
  atualizarAbas(n);
}

// ---------------------------------------------------------------------------
// Menu e atalhos
// ---------------------------------------------------------------------------

function atalhos() {
  let aguardandoG = false;
  document.addEventListener('keydown', (e) => {
    if (document.body.classList.contains('sem-casca') || e.target.closest?.('.modal')) return;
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
      focarBusca = true;
      if (rotaAtual().nome === 'lancamentos') void navegar(rotaAtual(), { forcar: true });
      else irPara('lancamentos');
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

  const acao = botaoAcao(criar ? 'Criar conta e entrar' : 'Entrar', async (ev) => {
    ev.preventDefault();
    if (formulario.reportValidity()) await enviar();
  }, { largo: true });
  acao.type = 'submit';
  const formulario = el('form', {
    class: 'entrada-conta',
    onsubmit: (ev) => { ev.preventDefault(); acao.click(); },
  }, [
    el('label', { class: 'campo' }, [el('span', { class: 'campo__rotulo', texto: 'E-mail' }), email]),
    criar ? el('label', { class: 'campo' }, [el('span', { class: 'campo__rotulo', texto: 'Nome' }), nome]) : null,
    el('label', { class: 'campo' }, [
      el('span', { class: 'campo__rotulo', texto: 'Senha' }), senha,
      criar ? el('span', { class: 'campo__dica', texto: 'Use pelo menos 10 caracteres. Uma frase é mais fácil de lembrar.' }) : null,
    ]),
    erro, acao,
  ]);
  erro.setAttribute('role', 'alert');
  if (criar) senha.minLength = 10;
  return el('div', { class: 'entrar' }, [
    el('div', { class: 'entrar__conteudo' }, [
      el('div', { class: 'entrar__marca' }, [marcaY({ tamanho: 56 }), el('span', { texto: 'yFinnance' })]),
      el('h1', { class: 'entrar__titulo', texto: criar ? 'Crie a sua conta' : 'Entre na sua conta' }),
      el('p', { class: 'entrar__sub', texto: criar ? 'Comece a cuidar do seu dinheiro, um passo de cada vez.' : 'Que bom ter você por aqui. Vamos olhar suas contas?' }),
      cartao(formulario, { classe: 'entrar__cartao' }),
      el('p', { class: 'entrar__rodape', texto: 'Seu dinheiro com mais clareza.' }),
    ]),
  ]);
}

async function iniciar() {
  aplicar(preferenciaDeTema());
  let estadoAuth = { precisa_criar_conta: false, exige_login: false };
  try { estadoAuth = await requisitar('/api/auth/estado'); }
  catch (e) { definirServidorRespondeu(false); falhaDoServidor = e; }
  definirExigeLogin(estadoAuth.exige_login);
  if (estadoAuth.precisa_criar_conta || estadoAuth.exige_login) {
    document.body.classList.add('sem-casca');
    if (estadoAuth.exige_login && await garantirAcesso()) return iniciarApp();
    conteudo().replaceChildren(telaDeEntrada({ criar: estadoAuth.precisa_criar_conta }));
    document.querySelector('[name="email"]')?.focus();
    return;
  }
  return iniciarApp();
}
let eventosInstalados = false;
async function iniciarApp() {
  document.body.classList.remove('sem-casca');
  if (!token && !estaLogado()) {
    conteudo().replaceChildren(telaDeErro(servidorRespondeuAoIniciar()
      ? Object.assign(new Error('Sua sessão não está disponível. Entre novamente.'), { status: 401 })
      : Object.assign(new Error(`O servidor de dados não respondeu. ${falhaDoServidor?.message ?? ''}`), { status: 503 })));
    return;
  }
  montarCasca({ aoNovoLancamento: () => TELAS.transacoes.novo?.() });
  if (!eventosInstalados) {
    atalhos();
    document.querySelector('.pular')?.addEventListener('click', (ev) => {
      ev.preventDefault();
      conteudo().focus();
    });
    window.addEventListener('hashchange', () => navegar(rotaAtual(), { forcar: true }));
    eventosInstalados = true;
  }
  estado.assinaturaBloqueada = null;
  try { await recarregarBase(); }
  catch (e) {
    if (e.status === 402 && estaLogado()) {
      estado.assinaturaBloqueada = { estado: e.assinatura, mensagem: e.message };
      document.body.classList.add('sem-casca');
      await navegar(rotaAtual());
    } else conteudo().replaceChildren(telaDeErro(e));
    return;
  }
  atualizarPendencias();
  atualizarAssistenteNaLateral();
  if (iniciarPrimeiroAcesso({
    area: conteudo(), estado, api, tenant: tenantAtual(), abrirLancamento,
    aoConcluir: async () => {
      try { await recarregarBase(); }
      catch { aviso('Não deu para atualizar as contas. Recarregue a página para tentar novamente.', 'erro'); }
      document.body.classList.remove('sem-casca', 'primeiro-acesso-ativo');
      history.replaceState(null, '', '#/resumo');
      await navegar('resumo');
      if (rotaAtual().nome !== 'resumo') return;
      const foco = conteudo().querySelector('h1') ?? conteudo();
      foco.tabIndex = -1;
      foco.focus();
    },
  })) return;
  if (!location.hash) history.replaceState(null, '', `${location.pathname}#/${ROTA_PADRAO}`);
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
