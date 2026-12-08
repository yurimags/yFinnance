/**
 * app.js — cliente HTTP, roteador e casca da aplicação.
 *
 * ES modules nativos servidos pelo próprio servidor. Sem bundler, sem
 * framework, sem dependência (secao 8).
 */
import { el, aviso, fecharModal, resetarIndice, icone, marcaY, modal, decodificar } from './componentes.js';
import { TELAS, ORDEM_TELAS } from './telas.js';
import { cartao, botaoAcao, seletorDeMercado } from './pecas.js';
import { resolverRota, ROTA_PADRAO, montarCasca, marcarArea, atalhosDaArea, marcarPendencias, mostrarAssistenteNaLateral } from './casca.js';
import { atualizarAbas } from './lancamentos.js';
import { CHAVE, lerPreferencia, aplicar } from './tema.js';
import { tenantDaSessao } from './mais.js';
import { abrirLancamento } from './lancamento.js';
import { iniciarPrimeiroAcesso } from './primeiro-acesso.js';
import { criarRenovacao } from './renovacao-sessao.js';

// ---------------------------------------------------------------------------
// Token de sessão (ADR-0003: vem no fragmento, não na query)
// ---------------------------------------------------------------------------

const CHAVE_TOKEN = 'financas.token';
const parametrosDaConta = new URLSearchParams(location.search);
const identificadorDaConta = parametrosDaConta.get('conta') ?? '';
const prefixoDaConta = /^[a-z0-9][a-z0-9-]{2,55}$/.test(identificadorDaConta) ? '/api/t/' + identificadorDaConta : '';

function capturarToken() {
  const doHash = new URLSearchParams(location.hash.replace(/^#/, '')).get('token');
  if (doHash) {
    sessionStorage.setItem(CHAVE_TOKEN, doHash);
    history.replaceState(null, '', `${location.pathname}${location.search}#/${ROTA_PADRAO}`);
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
const renovarAcesso = criarRenovacao(async () => {
  try {
    const r = await requisitar('/api/auth/refresh', { metodo: 'POST' });
    if (typeof r?.access !== 'string' || !r.access || !Number.isFinite(Date.parse(r.expira_em ?? ''))) {
      throw Object.assign(new Error('O servidor não confirmou a renovação da sessão. Tente novamente.'), { status: 502 });
    }
    definirAcesso(r);
    return true;
  } catch (e) {
    if (e.status === 401) {
      definirAcesso(null);
      return false;
    }
    // Rede/5xx/tempo de espera não comprovam revogação. Preserva o access
    // em memória, mas não autoriza a próxima operação até renovar com sucesso.
    throw e;
  }
  // Abas da mesma conta compartilham o cookie; cada rotação espera a anterior.
}, { locks: globalThis.navigator?.locks, nome: `yf-refresh:${prefixoDaConta}` });

async function garantirAcesso() {
  if (acesso && Date.now() < expiraEm - 60_000) return true;
  return renovarAcesso();
}

/** A chamada crua, sem a renovação automática — usada pelo próprio refresh. */
async function requisitar(caminho, { metodo = 'GET', corpo = null, query = null, formulario = null } = {}) {
  let url = caminho;
  if (prefixoDaConta && caminho.startsWith('/api/') && !caminho.startsWith('/api/cadastro/')) {
    url = prefixoDaConta + caminho.slice(4);
  }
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
  const controle = new AbortController();
  opcoes.signal = controle.signal;
  // O token de inicialização continua indo enquanto não houver conta criada;
  // o servidor o ignora a partir da primeira. Mandar os dois não é redundância
  // inútil: é o que faz a transição de "app local" para "app com login"
  // acontecer sem uma versão intermediária quebrada.
  if (token) opcoes.headers['X-Token'] = token;
  if (acesso) opcoes.headers.Authorization = `Bearer ${acesso}`;
  if (formulario !== null) {
    // `FormData` (o upload de extrato): o navegador monta o `multipart` e o
    // `boundary`. Um `Content-Type` escrito à mão perderia o `boundary`.
    opcoes.body = formulario;
  } else if (corpo !== null) {
    opcoes.headers['Content-Type'] = 'application/json';
    opcoes.body = JSON.stringify(corpo);
  }

  const limite = setTimeout(() => controle.abort(), 45_000);
  try {
  const resp = await fetch(url, opcoes).catch((e) => {
    if (controle.signal.aborted) throw e;
    throw Object.assign(new Error('Não foi possível conectar ao servidor.', { cause: e }), { status: 0, codigo: 'rede' });
  });
  const dados = await resp.json().catch((e) => {
    if (controle.signal.aborted) throw e;
    return { erro: `resposta ilegível (HTTP ${resp.status})` };
  });
  if (!resp.ok && resp.status !== 409) {
    const e = new Error(dados?.erro ?? `HTTP ${resp.status}`);
    e.status = resp.status;
    e.campo = dados?.campo ?? null;
    e.assinatura = dados?.assinatura ?? null;
    throw e;
  }
  if (resp.status === 409 && dados.erro) {
    const e = new Error(dados.erro);
    e.status = 409;
    e.campo = dados.campo ?? null;
    throw e;
  }
  return dados;
  } catch (e) {
    if (controle.signal.aborted) {
      const escrita = !['GET', 'HEAD'].includes(metodo);
      throw Object.assign(new Error('O servidor não respondeu em 45s. '
        + (escrita ? 'A operação pode ter sido concluída. Confira os dados antes de tentar novamente.' : 'Tente novamente.')),
      { status: 0, codigo: 'tempo_requisicao', resultadoIncerto: escrita });
    }
    throw e;
  } finally { clearTimeout(limite); }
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
  if (exigeLogin && !await garantirAcesso()) {
    throw Object.assign(new Error('Sua sessão expirou ou é inválida. Faça login novamente.'), { status: 401 });
  }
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

function anunciarNavegacao(texto) {
  const status = document.getElementById('navegacao-status');
  if (status) status.textContent = texto;
}

export function rotaAtual() {
  const bruto = location.hash.replace(/^#\/?/, '');
  const [nome, ...resto] = bruto.split('/');
  return { nome: nome || ROTA_PADRAO, args: resto };
}

let navegacaoAtual = 0;
let focarBusca = false;
let ultimaTela = null;
const TELAS_SEM_ASSINATURA = new Set(['mais', 'minha-assinatura', 'meus-dados', 'sair']);

export async function navegar(rota, { preservarModal = false } = {}) {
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
  if (!preservarModal) fecharModal();

  marcarArea(destino.area);
  const area = conteudo();
  area.setAttribute('aria-busy', 'true');
  anunciarNavegacao(`${preservarModal ? 'Atualizando' : 'Carregando'} ${tela.titulo}…`);

  try {
    resetarIndice();
    const no = await tela.render(alvo.args);
    if (sequencia !== navegacaoAtual) return;
    const atalhos = atalhosDaArea(destino.area, destino.tela);
    const focoNoBotaoDeRecuperacao = area.querySelector('[data-repetir-navegacao]:focus');
    area.replaceChildren(...(atalhos ? [atalhos, no] : [no]));
    if (focoNoBotaoDeRecuperacao) area.focus({ preventScroll: true });
    // O número de pendências pode ter chegado enquanto a tela era montada.
    atualizarAbas(estado.pendentesConferir);
    if (!preservarModal && focarBusca && destino.area === 'lancamentos') { area.querySelector('[name="busca"]')?.focus(); focarBusca = false; }
    document.title = `${tela.titulo} · yFinnance`;
    if (!preservarModal && destino.area === 'mais' && destino.tela !== ultimaTela) {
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
    if (!preservarModal) {
      document.querySelector('.folha')?.scrollTo?.({ top: 0 });
      window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
    }
  } catch (e) {
    if (sequencia === navegacaoAtual) {
      const recuperarFoco = area.contains(document.activeElement);
      area.replaceChildren(telaDeErro(e, { repetir: () => navegar(alvo, { preservarModal }) }));
      if (recuperarFoco) area.querySelector('button')?.focus({ preventScroll: true });
    }
  } finally {
    if (sequencia === navegacaoAtual) {
      area.removeAttribute('aria-busy');
      anunciarNavegacao('');
    }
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
  // Um formulário novo pode ter sido aberto enquanto a base era recarregada.
  // Só a navegação explícita fecha modais e desloca foco/rolagem.
  await navegar(rotaAtual(), { preservarModal: true });
}

const ERROS_DE_ACESSO = {
  401: ['Sessão expirada', 'Entre na sua conta para continuar.'],
  402: ['Assinatura sem acesso', 'Consulte o estado da sua assinatura.'],
  403: ['Acesso negado', 'Você não tem permissão para abrir esta página.'],
  404: ['Página indisponível', 'Não foi possível encontrar a página solicitada.'],
};

function telaDeErro(e, { abertura = false, repetir } = {}) {
  let texto = ERROS_DE_ACESSO[e.status];
  if (abertura && e.status === 404) texto = ['Conta indisponível', 'Confira o endereço da sua conta.'];
  if (e.status >= 500) texto = ['Serviço indisponível', 'Tente novamente em instantes.'];
  if (e.codigo === 'rede') texto = ['Sem conexão com o servidor', 'Verifique sua conexão e tente novamente.'];
  const [titulo, mensagem] = texto ?? ['Não foi possível carregar a tela', e.message];
  const entrar = e.status === 401;
  return el('section', { class: 'secao tela-erro' }, [
    el('div', { class: 'secao__corpo' }, [
      el('div', { role: 'alert' }, [
        el('h1', { class: 'secao__titulo', texto: titulo }),
        el('p', { class: 'aviso aviso--erro', texto: mensagem }),
        e.status ? el('p', { class: 'secao__nota', texto: `HTTP ${e.status}` }) : null,
      ]),
      el('button', {
        type: 'button', class: 'botao', texto: entrar ? 'Entrar novamente' : 'Tentar novamente',
        'data-repetir-navegacao': !entrar && repetir ? '' : null,
        onclick: !entrar && repetir ? repetir : () => location.reload(),
      }),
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
  anunciarNavegacao('');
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
  const ofereceCadastro = !criar && !prefixoDaConta && location.origin === 'https://yfinnance.vercel.app';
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
      ofereceCadastro ? el('a', {
        class: 'botao entrar__cadastro',
        href: '/?cadastro=1',
        texto: 'Criar conta',
      }) : null,
      el('p', { class: 'entrar__rodape', texto: 'Seu dinheiro com mais clareza.' }),
    ]),
  ]);
}

function previaDoCadastro() {
  return el('section', { class: 'cadastro__previa' }, [
    el('h2', { texto: 'Suas finanças em ordem.' }),
    el('p', { texto: 'Acompanhe suas contas, organize os gastos e planeje o mês em um só lugar.' }),
    el('div', { class: 'cadastro__exemplo', 'aria-hidden': 'true' }, [
      el('div', { class: 'cadastro__exemplo-topo' }, [
        el('span', { texto: 'Visão do mês' }),
        el('span', { class: 'cadastro__exemplo-legenda', texto: 'Exemplo' }),
      ]),
      el('p', { class: 'cadastro__exemplo-saldo' }, [
        el('span', { texto: 'Saldo disponível' }),
        el('strong', { texto: 'R$ 2.480,00' }),
      ]),
      el('div', { class: 'cadastro__grafico' }, [1, 2, 3, 4, 5, 6, 7, 8].map(() => el('span'))),
    ]),
  ]);
}

function telaDeCadastro({ oferta, checkout, criar, cadastroFechado }) {
  const etapa = checkout ? 'concluir' : criar ? 'plano' : 'entrar';
  const erro = el('p', { class: 'campo__erro', role: 'alert' });
  const campo = (rotulo, entrada, dica) => el('label', { class: 'campo' }, [
    el('span', { class: 'campo__rotulo', texto: rotulo }), entrada,
    dica ? el('span', { class: 'cadastro__dica', texto: dica }) : null,
  ]);
  const email = el('input', { type: 'email', name: 'email', class: 'entrada', autocomplete: 'username', required: '' });
  const senha = el('input', { type: 'password', name: 'senha', class: 'entrada', autocomplete: checkout ? 'new-password' : 'current-password', required: '' });
  const nome = el('input', { type: 'text', name: 'nome', class: 'entrada', autocomplete: 'name' });
  if (checkout) senha.minLength = 10;
  const formulario = el('form', { class: 'entrada-conta' });
  const titulos = { concluir: 'Finalize sua conta', plano: 'Crie sua conta', entrar: 'Entre na sua conta' };
  const ctas = { concluir: 'Criar conta e entrar', plano: oferta?.url_cadastro ? 'Continuar para cadastro' : 'Iniciar teste grátis', entrar: 'Entrar' };
  const pendencias = { concluir: 'Criando sua conta…', plano: 'Abrindo o Stripe…', entrar: 'Entrando…' };
  const planos = oferta?.planos ?? (oferta?.plano ? [oferta.plano] : []);
  const planoInicial = planos.find((plano) => plano.id === parametrosDaConta.get('plano')) ?? planos[0];
  const temPlanos = planos.length > 0;
  const mercado = oferta?.mercado ?? 'BR';
  const dias = oferta?.dias_de_teste;
  const periodoDeTeste = dias === 1 ? '1 dia' : dias + ' dias';
  const subtitulos = {
    concluir: 'Defina seu nome e senha para acessar o yFinnance.',
    plano: temPlanos ? `${periodoDeTeste} grátis, sem precisar de cartão.` : null,
    entrar: 'Acesse sua conta para acompanhar suas finanças.',
  };
  if (etapa === 'plano') {
    const seletor = seletorDeMercado(oferta, (valor) => {
      location.assign('/?cadastro=1' + (valor === 'US' ? '&mercado=US' : ''));
    });
    if (seletor) formulario.append(seletor);
    if (temPlanos) {
      const termos = el('p', { class: 'cadastro__dica', id: 'cadastro-plano-termos', texto: oferta.teste
        ? 'O Checkout é de teste e não faz cobranças reais.'
        : 'Após o teste, adicione um meio de pagamento para manter o acesso.' });
      const cartoes = planos.map((plano, i) => {
        const moeda = new Intl.NumberFormat(mercado === 'US' ? 'en-US' : 'pt-BR', { style: 'currency', currency: plano.moeda });
        const unidades = { day: ['dia', 'dias'], week: ['semana', 'semanas'], month: ['mês', 'meses'], year: ['ano', 'anos'] };
        const unidade = unidades[plano.intervalo];
        const periodo = plano.intervalo_total === 1 ? unidade?.[0] : plano.intervalo_total + ' ' + unidade?.[1];
        const nomeId = `cadastro-plano-nome-${i}`;
        const detalhesId = `cadastro-plano-detalhes-${i}`;
        const escolha = el('input', {
          type: 'radio', name: 'plano', value: plano.id, class: 'cadastro__radio', required: '',
          checked: plano === planoInicial ? '' : null, 'aria-labelledby': nomeId,
          'aria-describedby': `${detalhesId} cadastro-plano-termos`,
        });
        const economia = plano.economia_centavos > 0
          ? `Economize ${moeda.format(plano.economia_centavos / 100)} por renovação` : '';
        if (plano.nivel) escolha.setAttribute('aria-labelledby', `cadastro-nivel-${plano.nivel} ${nomeId}`);
        return el('label', { class: 'cadastro__plano' }, [
          el('span', { class: 'cadastro__plano-topo' }, [el('span', { id: nomeId, texto: plano.nome }), escolha]),
          el('span', { id: detalhesId, class: 'cadastro__plano-detalhes' }, [
            el('span', { class: 'cadastro__preco' }, [
              el('strong', { texto: moeda.format(plano.centavos / 100) }),
              el('span', { texto: plano.intervalo_total === 1 ? 'por ' + periodo : 'a cada ' + periodo }),
            ]),
            economia ? el('span', { class: 'cadastro__dica', texto: economia }) : null,
            plano.nivel && plano.intervalo === 'year' ? el('span', {
              class: 'cadastro__maior-economia', texto: 'Maior economia',
            }) : null,
          ]),
        ]);
      });
      const grade = (itens) => el('div', { class: itens.length > 1 ? 'cadastro__grade-planos' : '' }, itens);
      const grupos = planos[0].nivel ? ['basico', 'plus'].map((nivel) => {
        const id = `cadastro-nivel-${nivel}`;
        const comum = 'Gerencie contas e cartões, registre lançamentos no app, acompanhe faturas e consulte relatórios.';
        return el('section', { class: 'cadastro__oferta', 'aria-labelledby': id }, [
          el('h2', { id, texto: nivel === 'plus' ? 'Plus' : 'Básico' }),
          el('p', { class: 'cadastro__dica', texto: comum }),
          nivel === 'plus' ? el('p', {
            class: 'cadastro__beneficio-plus', texto: 'Registre lançamentos pelo bot do yFinnance no Telegram.',
          }) : null,
          grade(cartoes.filter((_, i) => planos[i].nivel === nivel)),
        ]);
      }) : [grade(cartoes)];
      formulario.append(el('fieldset', { class: 'cadastro__planos' }, [
        el('legend', { texto: 'Escolha seu plano' }),
        ...grupos,
        termos,
      ]));
    } else {
      formulario.append(el('p', { class: 'cadastro__indisponivel', role: 'status' }, [
        cadastroFechado ? 'O cadastro está fechado no momento.' : 'O plano está indisponível no momento. ',
        cadastroFechado && !parametrosDaConta.has('mercado') ? null : el('a', {
          class: 'cadastro__link', href: '/?cadastro=1', texto: parametrosDaConta.has('mercado') ? 'Ver oferta do Brasil' : 'Tentar novamente',
        }),
      ]));
    }
  } else if (etapa === 'concluir') {
    formulario.append(campo('Seu nome', nome), campo('Crie uma senha', senha, 'Use pelo menos 10 caracteres.'));
  } else formulario.append(campo('E-mail', email), campo('Senha', senha));

  const rotuloAcao = el('span', { texto: ctas[etapa] });
  const acao = el('button', { type: 'submit', class: 'cadastro__acao' }, [rotuloAcao, icone('seta_direita', { tamanho: 21 })]);
  formulario.append(erro);
  if (etapa !== 'plano' || temPlanos) {
    formulario.append(acao);
    if (etapa === 'plano') formulario.append(el('p', { class: 'cadastro__stripe' }, [
      icone('cartao', { tamanho: 17 }), 'Checkout seguro com Stripe',
    ]));
  }
  formulario.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (acao.disabled || (etapa === 'plano' && !temPlanos)) return;
    acao.disabled = true;
    rotuloAcao.textContent = pendencias[etapa];
    erro.textContent = '';
    try {
      if (etapa === 'plano') {
        const plano = new FormData(formulario).get('plano');
        if (oferta.url_cadastro) {
          const destino = new URL(oferta.url_cadastro);
          destino.searchParams.set('plano', plano);
          if (mercado === 'US') destino.searchParams.set('mercado', mercado);
          location.assign(destino.href);
          return;
        }
        const r = await requisitar('/api/cadastro/checkout', { metodo: 'POST', corpo: { plano, mercado } });
        if (new URL(r.url).origin !== 'https://checkout.stripe.com') throw new Error('O Checkout retornou um endereço inesperado.');
        location.assign(r.url);
      } else {
        const r = await requisitar('/api/cadastro/' + etapa, {
          metodo: 'POST', corpo: checkout ? { checkout, nome: nome.value, senha: senha.value } : { email: email.value, senha: senha.value },
        });
        if (!/^\/\?conta=[a-z0-9][a-z0-9-]{2,55}$/.test(r.destino)) throw new Error('O aplicativo retornou um endereço inesperado.');
        location.assign(r.destino);
      }
    } catch (e) { erro.textContent = e.message; }
    finally {
      acao.disabled = false;
      rotuloAcao.textContent = ctas[etapa];
    }
  });
  const entrando = etapa === 'entrar';
  return el('div', { class: 'cadastro' }, [
    el('header', { class: 'cadastro__topo' }, [
      el('a', { href: '/', class: 'cadastro__marca' }, [marcaY({ tamanho: 37 }), 'yFinnance']),
      el('a', {
        href: entrando ? '/?cadastro=1' : '/', class: 'cadastro__link cadastro__alternar',
        texto: entrando ? 'Criar conta' : 'Já tenho uma conta',
      }),
    ]),
    el('div', { class: 'cadastro__corpo' }, [
      previaDoCadastro(),
      el('section', { class: 'cadastro__painel', 'aria-labelledby': 'cadastro-titulo' }, [
        el('div', { class: 'cadastro__formulario' }, [
          el('h1', { class: 'cadastro__titulo', id: 'cadastro-titulo', texto: titulos[etapa] }),
          subtitulos[etapa] ? el('p', { class: 'cadastro__subtitulo', texto: subtitulos[etapa] }) : null,
          formulario,
        ]),
      ]),
    ]),
  ]);
}

async function iniciar() {
  try {
  aplicar(preferenciaDeTema());
  if (!prefixoDaConta) {
    const checkout = parametrosDaConta.get('checkout');
    const criar = parametrosDaConta.get('cadastro') === '1';
    let oferta;
    let cadastroFechado = false;
    let cadastroDisponivel = Boolean(checkout || criar);
    if (!checkout) {
      const mercado = criar && parametrosDaConta.get('mercado') === 'US' ? '?mercado=US' : '';
      try { oferta = await requisitar('/api/cadastro/oferta' + mercado); cadastroDisponivel = true; }
      catch (e) {
        cadastroFechado = e.status === 401 || e.status === 404;
        if (e.status === 502 || e.status === 503) cadastroDisponivel = true;
      }
    }
    if (cadastroDisponivel) {
      document.body.classList.add('sem-casca');
      conteudo().classList.add('folha--cadastro');
      conteudo().replaceChildren(telaDeCadastro({ oferta, checkout, criar, cadastroFechado }));
      return;
    }
  }
  const estadoAuth = await requisitar('/api/auth/estado');
  definirExigeLogin(estadoAuth.exige_login);
  if (prefixoDaConta && estadoAuth.precisa_criar_conta) {
    document.body.classList.add('sem-casca');
    conteudo().replaceChildren(el('section', { class: 'secao tela-erro' }, [
      el('div', { class: 'secao__corpo' }, [
        el('h1', { class: 'secao__titulo', texto: 'Conclua o cadastro pelo Checkout' }),
        el('p', { class: 'secao__nota', texto: 'Abra o link de conclusão do Checkout no mesmo navegador em que iniciou a assinatura.' }),
      ]),
    ]));
    return;
  }
  if (estadoAuth.precisa_criar_conta || estadoAuth.exige_login) {
    document.body.classList.add('sem-casca');
    if (estadoAuth.exige_login && await garantirAcesso()) return await iniciarApp();
    conteudo().replaceChildren(telaDeEntrada({ criar: estadoAuth.precisa_criar_conta }));
    document.querySelector('[name="email"]')?.focus();
    return;
  }
  return await iniciarApp();
  } catch (e) {
    document.body.classList.add('sem-casca');
    conteudo().replaceChildren(telaDeErro(e, { abertura: true }));
  }
}
let eventosInstalados = false;
async function iniciarApp() {
  if (!token && !estaLogado()) {
    document.body.classList.add('sem-casca');
    conteudo().replaceChildren(telaDeErro({ status: 401 }));
    return;
  }
  document.body.classList.remove('sem-casca');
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
    } else {
      document.body.classList.add('sem-casca');
      conteudo().replaceChildren(telaDeErro(e, { abertura: true }));
    }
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
  if (!location.hash) {
    const retorno = parametrosDaConta.get('adesao') === '1' ? 'minha-assinatura' : ROTA_PADRAO;
    history.replaceState(null, '', `${location.pathname}${location.search}#/${retorno}`);
  }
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
