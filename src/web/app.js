/**
 * app.js — cliente HTTP, roteador e casca da aplicação.
 *
 * ES modules nativos servidos pelo próprio servidor. Sem bundler, sem
 * framework, sem dependência (secao 8).
 */
import { el, aviso, fecharModal, resetarIndice, icone, marcaY, modal, decodificar } from './componentes.js';
import { TELAS, ORDEM_TELAS } from './telas.js';
import { cartao, botaoAcao, seletorDeMercado } from './pecas.js';
import { resolverRota, ROTA_PADRAO, montarCasca, marcarArea, atalhosDaArea, marcarPendencias, mostrarAssistenteNaLateral, botaoDeInstalacao } from './casca.js';
import { atualizarAbas } from './lancamentos.js';
import { CHAVE, lerPreferencia, aplicar } from './tema.js';
import { tenantDaSessao } from './mais.js';
import { abrirLancamento } from './lancamento.js';
import { iniciarPrimeiroAcesso } from './primeiro-acesso.js';
import { criarRenovacao } from './renovacao-sessao.js';
import { entrarComGoogleNoWindows, GOOGLE_DESKTOP_EXPIRADO, usaJanelaWindows } from './desktop-windows.js';
import { erroDaImportacao } from './diagnosticos-importacao.js';
import { brl, moeda, inteiro } from './formato.js';
import { definirIdioma, erroDaApi, focarSeletorIdioma, idiomaAtual, idiomaValido, nomeCategoria, nomeDoCiclo, periodoDeCobranca, preferenciaLocal, seletorIdioma, t } from './idioma.js';

// ---------------------------------------------------------------------------
// Token de sessão (ADR-0003: vem no fragmento, não na query)
// ---------------------------------------------------------------------------

const CHAVE_TOKEN = 'financas.token';
const CHAVE_CONTA = 'yfinnance.conta';
const FORMA_CONTA = /^[a-z0-9][a-z0-9-]{2,55}$/;
const parametrosDaConta = new URLSearchParams(location.search);
const aberturaPelaRaiz = location.pathname === '/' && !location.search && !location.hash;
let identificadorDaConta = parametrosDaConta.get('conta') ?? '';
let prefixoDaConta = FORMA_CONTA.test(identificadorDaConta) ? '/api/t/' + identificadorDaConta : '';
let retornoGoogle = parametrosDaConta.get('google');
if (parametrosDaConta.has('google')) {
  parametrosDaConta.delete('google');
  const consulta = parametrosDaConta.toString();
  history.replaceState(null, '', location.pathname + (consulta ? '?' + consulta : '') + location.hash);
}
const idiomaDoCadastro = parametrosDaConta.get('idioma');
let tokenEmailCadastro = !prefixoDaConta && parametrosDaConta.get('cadastro') === '1'
  ? new URLSearchParams(location.hash.slice(1)).get('confirmar-email') : null;
if (!prefixoDaConta && parametrosDaConta.get('cadastro') === '1'
    && parametrosDaConta.has('plano') && idiomaValido(idiomaDoCadastro)) definirIdioma(idiomaDoCadastro);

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

function contaLembrada() {
  try {
    const conta = localStorage.getItem(CHAVE_CONTA);
    return conta && FORMA_CONTA.test(conta) ? conta : null;
  } catch { return null; }
}

function esquecerConta() {
  try {
    if (contaLembrada() === identificadorDaConta) localStorage.removeItem(CHAVE_CONTA);
  } catch { /* O app ainda funciona quando o armazenamento está indisponível. */ }
}

export function consumirRetornoGoogle() {
  const retorno = retornoGoogle;
  retornoGoogle = null;
  return retorno;
}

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
let usuarioDaSessao = null;

export function definirAcesso(r) {
  acesso = r?.access ?? null;
  expiraEm = r?.expira_em ? Date.parse(r.expira_em) : 0;
  usuarioDaSessao = r?.usuario ?? null;
  if (acesso && prefixoDaConta && contaLembrada() !== identificadorDaConta) {
    try { localStorage.setItem(CHAVE_CONTA, identificadorDaConta); }
    catch { /* A sessão pode continuar sem lembrar o endereço. */ }
  }
}

export function estaLogado() {
  return Boolean(acesso);
}

export function usuarioDaSessaoAtual() {
  return usuarioDaSessao;
}

/** Renova quando falta menos de um minuto. Devolve `true` se há acesso válido. */
function renovacaoDaConta(prefixo) {
  // Abas da mesma conta compartilham o cookie. Cada rotação espera a anterior.
  return criarRenovacao(async () => {
    try {
      const r = await requisitar('/api/auth/refresh', { metodo: 'POST' });
      if (typeof r?.access !== 'string' || !r.access || !Number.isFinite(Date.parse(r.expira_em ?? ''))) {
        throw Object.assign(new Error(t('O servidor não confirmou a renovação da sessão. Tente novamente.', 'The server could not confirm your session. Try again.')), { status: 502 });
      }
      definirAcesso(r);
      return true;
    } catch (e) {
      if (e.status === 401) {
        definirAcesso(null);
        esquecerConta();
        return false;
      }
      // Rede/5xx/tempo de espera só permitem prosseguir após renovar com sucesso.
      throw e;
    }
  }, { locks: globalThis.navigator?.locks, nome: `yf-refresh:${prefixo}` });
}
let renovarAcesso = renovacaoDaConta(prefixoDaConta);

async function retomarContaLembrada() {
  const conta = aberturaPelaRaiz ? contaLembrada() : null;
  if (!conta) return false;
  identificadorDaConta = conta;
  prefixoDaConta = '/api/t/' + conta;
  renovarAcesso = renovacaoDaConta(prefixoDaConta);
  try {
    if (await garantirAcesso()) {
      definirExigeLogin(true);
      history.replaceState(null, '', '/?conta=' + conta);
      return true;
    }
  } catch (e) {
    const desativada = e.status === 403 && e.dados?.erro === 'conta indisponível';
    if (!desativada && e.status !== 404 && e.status !== 410) throw e;
    esquecerConta();
  }
  identificadorDaConta = prefixoDaConta = '';
  renovarAcesso = renovacaoDaConta(prefixoDaConta);
  return false;
}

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
    headers: { Accept: 'application/json', 'Accept-Language': idiomaAtual() },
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
    throw Object.assign(new Error(t('Não foi possível conectar ao servidor.', 'Could not connect to the server.'), { cause: e }), { status: 0, codigo: 'rede' });
  });
  const dados = await resp.json().catch((e) => {
    if (controle.signal.aborted) throw e;
    return { erro: t('resposta ilegível (HTTP {status})', 'Unreadable response (HTTP {status})', { status: resp.status }) };
  });
  const erroDoDocumento = !resp.ok && (caminho.startsWith('/api/importar/') || caminho.startsWith('/api/entrada/'))
    ? erroDaImportacao(dados) : null;
  if (!resp.ok && resp.status !== 409) {
    const e = new Error(erroDoDocumento ?? erroDaApi(dados?.erro, resp.status));
    e.dados = dados;
    e.status = resp.status;
    e.campo = dados?.campo ?? null;
    e.assinatura = dados?.assinatura ?? null;
    throw e;
  }
  if (resp.status === 409 && dados.erro) {
    const e = new Error(erroDoDocumento ?? erroDaApi(dados.erro, 409));
    e.dados = dados;
    e.status = 409;
    e.campo = dados.campo ?? null;
    throw e;
  }
  return dados;
  } catch (e) {
    if (controle.signal.aborted) {
      const escrita = !['GET', 'HEAD'].includes(metodo);
      throw Object.assign(new Error(escrita
        ? t('O servidor não respondeu em 45s. A operação pode ter sido concluída. Confira os dados antes de tentar novamente.',
          'The server did not respond within 45 seconds. Your changes may have been saved. Check your data before trying again.')
        : t('O servidor não respondeu em 45s. Tente novamente.', 'The server did not respond within 45 seconds. Try again.')),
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
    throw Object.assign(new Error(t('Sua sessão expirou ou é inválida. Faça login novamente.', 'Your session expired or is invalid. Sign in again.')), { status: 401 });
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
  const base = await api('/api/base');
  estado.contas = base.contas;
  estado.consolidado = base.consolidado;
  estado.categorias = base.categorias;
  estado.arvore = base.arvore;
  estado.info = base;
  estado.config = base.configuracoes;
}

export function contaPorId(id) {
  return estado.contas.find((c) => c.conta_id === Number(id)) ?? null;
}

export function categoriaPorId(id) {
  return estado.categorias.find((c) => c.categoria_id === Number(id)) ?? null;
}

/** Opções de categoria com hierarquia visível no <select>. */
export function opcoesCategoria({ incluirVazio = true, tipos = null } = {}) {
  const opcoes = incluirVazio ? [{ valor: '', rotulo: t('— sem categoria —', '— no category —') }] : [];
  for (const raiz of estado.arvore) {
    if (tipos && !tipos.includes(raiz.tipo)) continue;
    opcoes.push({ valor: raiz.categoria_id, rotulo: nomeCategoria(raiz.categoria_id, raiz.nome) });
    for (const f of raiz.filhas) opcoes.push({ valor: f.categoria_id, rotulo: `    ${nomeCategoria(f.categoria_id, f.nome)}` });
  }
  return opcoes;
}

export function opcoesConta({ incluirVazio = false, apenasAtivas = true, tipos = null } = {}) {
  const opcoes = incluirVazio ? [{ valor: '', rotulo: t('— todas as contas —', '— all accounts —') }] : [];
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
  if (alvo.nome === 'ajustes') history.replaceState(null, '', '#/mais');
  const tela = TELAS[destino.tela];

  const sequencia = ++navegacaoAtual;
  if (!preservarModal) fecharModal();

  marcarArea(destino.area);
  const area = conteudo();
  const focoAntesDeCarregar = document.activeElement;
  area.setAttribute('aria-busy', 'true');
  anunciarNavegacao(preservarModal ? t('Atualizando {tela}…', 'Updating {tela}…', { tela: tela.titulo })
    : t('Carregando {tela}…', 'Loading {tela}…', { tela: tela.titulo }));

  try {
    resetarIndice();
    const no = await tela.render(alvo.args);
    if (sequencia !== navegacaoAtual) return;
    const atalhos = atalhosDaArea(destino.area, destino.tela);
    const focoNoBotaoDeRecuperacao = area.querySelector('[data-repetir-navegacao]:focus');
    const focoAoCarregar = document.activeElement;
    const podeMoverFoco = focoAoCarregar === focoAntesDeCarregar
      || focoAoCarregar === document.body || area.contains(focoAoCarregar);
    area.replaceChildren(...(atalhos ? [atalhos, no] : [no]));
    if (focoNoBotaoDeRecuperacao) area.focus({ preventScroll: true });
    // O número de pendências pode ter chegado enquanto a tela era montada.
    atualizarAbas(estado.pendentesConferir);
    document.title = `${tela.titulo} · yFinnance`;
    if (!preservarModal && focarBusca && destino.area === 'lancamentos') {
      area.querySelector('[name="busca"]')?.focus();
      focarBusca = false;
    } else if (!preservarModal && podeMoverFoco && destino.tela !== ultimaTela && (ultimaTela || destino.area === 'mais')) {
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
  atualizarPendencias();
  atualizarAssistenteNaLateral();
  // Um formulário novo pode ter sido aberto enquanto a base era recarregada.
  // Só a navegação explícita fecha modais e desloca foco/rolagem.
  await navegar(rotaAtual(), { preservarModal: true });
}

const errosDeAcesso = () => ({
  401: [t('Sessão expirada', 'Session expired'), t('Entre na sua conta para continuar.', 'Sign in to continue.')],
  402: [t('Assinatura sem acesso', 'Subscription access unavailable'), t('Consulte o estado da sua assinatura.', 'Check your subscription status.')],
  403: [t('Acesso negado', 'Access denied'), t('Você não tem permissão para abrir esta página.', 'You do not have permission to open this page.')],
  404: [t('Página indisponível', 'Page unavailable'), t('Não foi possível encontrar a página solicitada.', 'The requested page could not be found.')],
});

function telaDeErro(e, { abertura = false, repetir } = {}) {
  let texto = errosDeAcesso()[e.status];
  if (abertura && e.status === 404) texto = [t('Conta indisponível', 'Account unavailable'), t('Confira o endereço da sua conta.', 'Check your account address.')];
  if (e.status >= 500) texto = [t('Serviço indisponível', 'Service unavailable'), t('Tente novamente em instantes.', 'Try again shortly.')];
  if (e.codigo === 'rede') texto = [t('Sem conexão com o servidor', 'Cannot connect to the server'), t('Verifique sua conexão e tente novamente.', 'Check your connection and try again.')];
  const [titulo, mensagem] = texto ?? [t('Não foi possível carregar a tela', 'Could not load the page'), e.message];
  const entrar = e.status === 401;
  return el('section', { class: 'secao tela-erro' }, [
    el('div', { class: 'secao__corpo' }, [
      el('div', { role: 'alert' }, [
        el('h1', { class: 'secao__titulo', texto: titulo }),
        el('p', { class: 'aviso aviso--erro', texto: mensagem }),
        e.status ? el('p', { class: 'secao__nota', texto: `HTTP ${e.status}` }) : null,
      ]),
      abertura ? idiomaNaEntrada(() => telaDeErro(e, { abertura, repetir })) : null,
      el('button', {
        type: 'button', class: 'botao', texto: entrar ? t('Entrar novamente', 'Sign in again') : t('Tentar novamente', 'Try again'),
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
  esquecerConta();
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
  document.title = t('Conta excluída · yFinnance', 'Account deleted · yFinnance');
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

  modal(t('Sua conta', 'Your account'), el('div', { class: 'formulario' }, [
    el('div', { class: 'pauta' }, [
      el('div', { class: 'linha' }, [
        el('span', { class: 'linha__rotulo', texto: t('E-mail', 'Email') }),
        el('span', { class: 'linha__valor linha__valor--esq', texto: eu?.usuario?.email ?? '—' }),
      ]),
      el('div', { class: 'linha' }, [
        el('span', { class: 'linha__rotulo', texto: t('Sessões abertas', 'Active sessions') }),
        el('span', { class: 'linha__valor', texto: String(abertas.length) }),
      ]),
    ]),
    el('h4', { class: 'secao__titulo', texto: t('Trocar a senha', 'Change your password') }),
    el('label', { class: 'campo' }, [el('span', { class: 'campo__rotulo', texto: t('Senha atual', 'Current password') }), atual]),
    el('label', { class: 'campo' }, [
      el('span', { class: 'campo__rotulo', texto: t('Nova senha', 'New password') }), nova,
      el('span', { class: 'campo__dica', texto: t('Trocar a senha encerra TODAS as sessões, inclusive esta — você entra de novo em seguida.', 'Changing your password signs you out of every session, including this one. You can sign in again afterward.') }),
    ]),
    erro,
  ]), {
    largura: '28rem',
    acoes: [
      el('button', {
        type: 'button', class: 'botao botao--perigo', texto: t('Sair', 'Sign out'),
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
      el('button', { type: 'button', class: 'botao botao--fantasma', texto: t('Fechar', 'Close'), onclick: fecharModal }),
      el('button', {
        type: 'button', class: 'botao botao--forte', texto: t('Trocar senha', 'Change password'),
        onclick: async () => {
          erro.textContent = '';
          try {
            await api('/api/auth/senha', { metodo: 'POST', corpo: { atual: atual.value, nova: nova.value } });
            definirAcesso(null);
            esquecerConta();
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
let consultaDeAssistente;
export function consultarAssistente() {
  if (consultaDeAssistente?.prefixo === prefixoDaConta && consultaDeAssistente.acesso === acesso) {
    return consultaDeAssistente.resultado;
  }
  const pedido = {
    prefixo: prefixoDaConta,
    acesso,
    resultado: api('/api/assistente').catch(() => null),
  };
  consultaDeAssistente = pedido;
  void pedido.resultado.then(() => {
    if (consultaDeAssistente === pedido) consultaDeAssistente = undefined;
  });
  return pedido.resultado;
}

async function atualizarAssistenteNaLateral() {
  const pedido = ++pedidoDeAssistente;
  const assistente = await consultarAssistente();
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
      ['N', t('novo lançamento', 'New transaction')],
      ['/', t('buscar', 'Search')],
      [t('G depois a tecla', 'G then the key'), t('ir para a tela', 'Open a page')],
      ['Esc', t('fechar janela', 'Close window')],
      ['?', t('esta ajuda', 'Show this help')],
      ...ORDEM_TELAS.filter((n) => TELAS[n].tecla).map((n) => [`G ${TELAS[n].tecla}`, TELAS[n].titulo]),
    ];
    modal(t('Atalhos de teclado', 'Keyboard shortcuts'), e2('div', { class: 'pauta' }, linhas.map(([k, v]) => e2('div', { class: 'linha' }, [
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
function localizarPagina() {
  const textos = [
    ['.pular', t('Pular para o conteúdo', 'Skip to content')],
    ['#conteudo .carregando', t('Preparando suas contas…', 'Getting your accounts ready…')],
  ];
  for (const [seletor, texto] of textos) {
    const no = document.querySelector(seletor);
    if (no) no.textContent = texto;
  }
  const rotulos = [
    ['.lateral .marca', t('yFinnance, ir para o Resumo', 'yFinnance, go to Home')],
    ['#menu', t('Navegação principal', 'Main navigation')],
    ['#conteudo', t('Conteúdo da tela', 'Page content')],
    ['.barra-inferior', t('Navegação principal no celular', 'Mobile navigation')],
  ];
  for (const [seletor, rotulo] of rotulos) document.querySelector(seletor)?.setAttribute('aria-label', rotulo);
}

function idiomaNaEntrada(montar) {
  return seletorIdioma((valor) => {
    const anterior = conteudo().querySelector('form');
    const campos = ['email', 'nome', 'senha', 'plano'];
    const valores = anterior ? new FormData(anterior) : null;
    definirIdioma(valor);
    localizarPagina();
    conteudo().replaceChildren(montar());
    const atual = conteudo().querySelector('form');
    if (atual && valores) {
      for (const nome of campos) {
        const campo = atual.elements.namedItem(nome);
        if (campo && valores.has(nome)) campo.value = valores.get(nome);
      }
    }
    focarSeletorIdioma(conteudo());
  });
}

export async function salvarIdiomaDoPerfil(idioma) {
  if (!idiomaValido(idioma)) return;
  if (estaLogado()) {
    await api('/api/auth/idioma', { metodo: 'PUT', corpo: { idioma } });
    if (usuarioDaSessao) usuarioDaSessao = { ...usuarioDaSessao, idioma };
  }
  definirIdioma(idioma);
  if (estado.assinaturaBloqueada) {
    estado.assinaturaBloqueada.mensagem = erroDaApi(estado.assinaturaBloqueada.mensagemOriginal, 402);
  }
  localizarPagina();
  montarCasca({ aoNovoLancamento: () => TELAS.transacoes.novo?.(), mostrarSaida: estaLogado() });
  atualizarAssistenteNaLateral();
  await navegar('mais');
  focarSeletorIdioma(conteudo());
}

async function carregarIdiomaDaConta() {
  if (!estaLogado()) return;
  const usuario = usuarioDaSessao ?? (await api('/api/auth/eu').catch(() => null))?.usuario;
  const idioma = usuario?.idioma;
  if (idiomaValido(idioma)) {
    definirIdioma(idioma);
  } else if (usuario && preferenciaLocal()) {
    const preferido = idiomaAtual();
    await api('/api/auth/idioma', { metodo: 'PUT', corpo: { idioma: preferido } }).then(() => {
      if (usuarioDaSessao === usuario) usuarioDaSessao = { ...usuario, idioma: preferido };
    }).catch(() => null);
  }
}

export function redirecionarParaGoogle(r) {
  const destino = URL.canParse(r?.url) ? new URL(r.url) : null;
  if (destino?.origin !== 'https://accounts.google.com' || destino.pathname !== '/o/oauth2/v2/auth') {
    throw new Error(t('Não foi possível abrir o Google.', 'Could not open Google.'));
  }
  location.assign(destino.href);
}

function erroNaEntradaComGoogle(cadastroDisponivel) {
  if (retornoGoogle === 'sem-vinculo') {
    return cadastroDisponivel
      ? t('Esta conta Google ainda não está vinculada. Entre com e-mail e senha e vincule-a no Perfil, ou crie sua conta.', 'This Google account is not linked yet. Sign in with email and password and link it in Profile, or create an account.')
      : t('Esta conta Google ainda não está vinculada. Entre com e-mail e senha e vincule-a no Perfil.', 'This Google account is not linked yet. Sign in with email and password and link it in Profile.');
  }
  if (retornoGoogle === 'erro' || retornoGoogle === 'ok') {
    return t('Não foi possível concluir a entrada com Google. Tente novamente ou use e-mail e senha.', 'Could not finish signing in with Google. Try again or use email and password.');
  }
  return null;
}

function acaoComMarcaGoogle(acao) {
  acao.classList.add('acao--google');
  acao.prepend(el('img', { src: '/google-g.png', alt: '', width: 20, height: 20 }));
  return acao;
}

function rotuloCadastroComGoogle() {
  return t('Criar conta com Google', 'Sign up with Google');
}

function entradaComGoogle({ cadastroDisponivel, disponivel, ocupado }) {
  const mensagem = erroNaEntradaComGoogle(cadastroDisponivel);
  if (!disponivel && !mensagem) return null;
  const erro = el('p', { class: 'campo__erro', role: 'alert', tabindex: '-1', texto: mensagem });
  const status = el('p', { class: 'acesso-status', role: 'status' });
  const windows = usaJanelaWindows();
  const botao = disponivel ? botaoAcao(t('Entrar com Google', 'Sign in with Google'), async () => {
    const autorizacao = windows ? new AbortController() : null;
    const cancelarComEsc = (evento) => {
      if (evento.key !== 'Escape' || evento.defaultPrevented) return;
      evento.preventDefault();
      autorizacao.abort();
    };
    ocupado(true);
    erro.textContent = '';
    status.textContent = windows ? t('Conclua a entrada com Google no navegador. Esc cancela.', 'Finish signing in with Google in your browser. Press Esc to cancel.')
      : t('Abrindo o Google…', 'Opening Google…');
    try {
      if (autorizacao) {
        document.addEventListener('keydown', cancelarComEsc);
        await entrarComGoogleNoWindows(requisitar, {
          sinal: autorizacao.signal,
          aoRetornar: () => {
            document.removeEventListener('keydown', cancelarComEsc);
            status.textContent = t('Concluindo a entrada…', 'Finishing sign-in…');
          },
        });
      } else {
        redirecionarParaGoogle(await requisitar('/api/cadastro/google/iniciar', { metodo: 'POST', corpo: {} }));
      }
    }
    catch (falha) {
      if (autorizacao?.signal.aborted) return;
      if (!windows) {
        erro.textContent = t('Não foi possível abrir o Google. Tente novamente ou use e-mail e senha.',
          'Could not open Google. Try again or use email and password.');
      } else if (falha?.code === GOOGLE_DESKTOP_EXPIRADO) {
        erro.textContent = t('A entrada com Google expirou. Clique em Entrar com Google para tentar novamente.',
          'Google sign-in expired. Select Sign in with Google to try again.');
      } else {
        erro.textContent = t('Não foi possível entrar com Google. Se já tem uma conta yFinnance, entre com e-mail e senha e vincule o Google no Perfil.',
          'Could not sign in with Google. If you already have a yFinnance account, sign in with email and password and link Google in Profile.');
      }
      erro.focus();
    } finally {
      if (autorizacao) document.removeEventListener('keydown', cancelarComEsc);
      ocupado(false);
      status.textContent = '';
    }
  }, { secundario: true, largo: true }) : null;
  if (botao) acaoComMarcaGoogle(botao);
  return { bloco: el('div', { class: 'google-entrada' }, [botao, status, erro]), botao };
}

function erroNoCadastroComGoogle(confirmacao) {
  switch (retornoGoogle) {
    case 'cadastro-existente':
      return t('Já existe uma conta para esta identidade. Entre com Google se já o vinculou, ou entre com e-mail e senha e faça o vínculo no Perfil.',
        'An account already exists for this identity. Sign in with Google if you linked it, or sign in with email and password and link it in Profile.');
    case 'cadastro-email':
      return t('Confirme seu endereço pelo cadastro com e-mail para continuar.', 'Confirm your address by signing up with email to continue.');
    case 'cadastro-ok':
      if (confirmacao?.metodo === 'google') return null;
      return t('A confirmação com Google expirou. Selecione um plano e tente novamente.', 'Your Google confirmation expired. Choose a plan and try again.');
    case 'cadastro-erro':
      return t('Não foi possível confirmar o cadastro com Google. Tente novamente ou use seu e-mail.',
        'Could not confirm your sign-up with Google. Try again or sign up with email.');
    default:
      return null;
  }
}

function downloadWindows() {
  if (usaJanelaWindows()) return null;
  const publicacao = document.querySelector('meta[name="yf-windows-installer"]')?.content;
  const homologacao = location.origin === 'https://yfinnance-hml.ytech.app.br' && publicacao === 'available';
  const producao = location.origin === 'https://yfinnance.ytech.app.br' && publicacao === 'production';
  if (!homologacao && !producao) return null;
  return el('div', { class: 'instalacao-na-entrada' }, [
    el('a', {
      class: 'acao acao--secundaria acao--baixar-windows',
      href: homologacao ? '/downloads/yFinnance-HML-Setup-x64.exe' : '/downloads/yFinnance-Setup-x64.exe',
      download: '',
    }, [
      icone('importar'),
      el('span', { texto: homologacao
        ? t('Baixar yFinnance para Windows (HML)', 'Download yFinnance for Windows (staging)')
        : t('Baixar yFinnance para Windows', 'Download yFinnance for Windows') }),
    ]),
    el('p', { class: 'acesso-status', texto: homologacao
      ? t('Instalador de teste sem assinatura digital.', 'Unsigned test installer.')
      : t('Instalador Windows x64 sem assinatura digital.', 'Unsigned Windows x64 installer.') }),
  ]);
}

function instalacaoNaEntrada(oferecerDownload = true) {
  const download = oferecerDownload ? downloadWindows() : null;
  if (download) return download;
  const instalar = botaoDeInstalacao();
  return instalar ? el('div', { class: 'instalacao-na-entrada' }, [instalar]) : null;
}

function linkDePrivacidade() {
  return el('a', {
    class: 'entrada__privacidade',
    href: '/privacidade.html',
    texto: t('Política de Privacidade', 'Privacy Policy'),
  });
}

function telaDeEntrada({ criar, googleDisponivel }) {
  const ofereceCadastro = !criar && !prefixoDaConta && location.origin === 'https://yfinnance.vercel.app';
  const erro = el('p', { class: 'campo__erro' });
  const email = el('input', { type: 'email', name: 'email', class: 'entrada', autocomplete: 'username', required: 'required' });
  const senha = el('input', { type: 'password', name: 'senha', class: 'entrada', autocomplete: criar ? 'new-password' : 'current-password', required: 'required' });
  const nome = el('input', { type: 'text', name: 'nome', class: 'entrada', autocomplete: 'name' });

  const seletor = idiomaNaEntrada(() => telaDeEntrada({ criar, googleDisponivel }));
  let acaoGoogle;
  const enviar = async () => {
    seletor.disabled = true;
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
    } finally {
      seletor.disabled = false;
      if (acaoGoogle) acaoGoogle.disabled = false;
    }
  };

  const acao = botaoAcao(criar ? t('Criar conta e entrar', 'Create account and sign in') : t('Entrar', 'Sign in'), async (ev) => {
    ev.preventDefault();
    if (formulario.reportValidity()) {
      if (acaoGoogle) acaoGoogle.disabled = true;
      await enviar();
    }
  }, { largo: true });
  acao.type = 'submit';
  const formulario = el('form', {
    class: 'entrada-conta',
    onsubmit: (ev) => { ev.preventDefault(); acao.click(); },
  }, [
    el('label', { class: 'campo' }, [el('span', { class: 'campo__rotulo', texto: t('E-mail', 'Email') }), email]),
    criar ? el('label', { class: 'campo' }, [el('span', { class: 'campo__rotulo', texto: t('Nome', 'Name') }), nome]) : null,
    el('label', { class: 'campo' }, [
      el('span', { class: 'campo__rotulo', texto: t('Senha', 'Password') }), senha,
      criar ? el('span', { class: 'campo__dica', texto: t('Use pelo menos 10 caracteres. Uma frase é mais fácil de lembrar.', 'Use at least 10 characters. A passphrase is easier to remember.') }) : null,
    ]),
    erro, acao,
  ]);
  if (!criar) {
    const google = entradaComGoogle({
      cadastroDisponivel: ofereceCadastro, disponivel: googleDisponivel,
      ocupado: (v) => { acao.disabled = seletor.disabled = v; },
    });
    acaoGoogle = google?.botao;
    if (google) formulario.append(google.bloco);
  }
  erro.setAttribute('role', 'alert');
  if (criar) senha.minLength = 10;
  return el('div', { class: 'entrar' }, [
    el('div', { class: 'entrar__conteudo' }, [
      el('div', { class: 'entrar__marca' }, [marcaY({ tamanho: 56 }), el('span', { texto: 'yFinnance' })]),
      el('h1', { class: 'entrar__titulo', texto: criar ? t('Crie a sua conta', 'Create your account') : t('Entre na sua conta', 'Sign in to your account') }),
      el('p', { class: 'entrar__sub', texto: criar ? t('Comece a cuidar do seu dinheiro, um passo de cada vez.', 'Start managing your money one step at a time.') : t('Que bom ter você por aqui. Vamos olhar suas contas?', 'Welcome back. Ready to check your finances?') }),
      seletor,
      cartao(formulario, { classe: 'entrar__cartao' }),
      ofereceCadastro ? el('a', {
        class: 'botao entrar__cadastro',
        href: '/?cadastro=1',
        texto: t('Criar conta', 'Create account'),
      }) : null,
      instalacaoNaEntrada(),
      el('p', { class: 'entrar__rodape' }, [linkDePrivacidade()]),
    ]),
  ]);
}

function previaDoCadastro() {
  return el('section', { class: 'cadastro__previa' }, [
    el('h2', { texto: t('Suas finanças em ordem.', 'Get your finances organized.') }),
    el('p', { texto: t('Acompanhe suas contas, organize os gastos e planeje o mês em um só lugar.', 'Track your accounts, organize spending, and plan your month in one place.') }),
    el('div', { class: 'cadastro__exemplo', 'aria-hidden': 'true' }, [
      el('div', { class: 'cadastro__exemplo-topo' }, [
        el('span', { texto: t('Visão do mês', 'Monthly overview') }),
        el('span', { class: 'cadastro__exemplo-legenda', texto: t('Exemplo', 'Example') }),
      ]),
      el('p', { class: 'cadastro__exemplo-saldo' }, [
        el('span', { texto: t('Saldo disponível', 'Available balance') }),
        el('strong', { texto: brl(248000) }),
      ]),
      el('div', { class: 'cadastro__grafico' }, [1, 2, 3, 4, 5, 6, 7, 8].map(() => el('span'))),
    ]),
  ]);
}

function telaDeCadastro({ oferta, checkout, criar, cadastroFechado, confirmacao, pendente, tokenEmail }) {
  const etapa = checkout ? 'concluir' : tokenEmail ? 'confirmar' : confirmacao?.confirmado ? 'checkout'
    : pendente ? 'enviado' : criar ? 'plano' : 'entrar';
  const reexibir = (alteracoes) => {
    conteudo().replaceChildren(telaDeCadastro({
      oferta, checkout, criar, cadastroFechado, confirmacao, pendente, tokenEmail, ...alteracoes,
    }));
    conteudo().querySelector('#cadastro-titulo')?.focus();
  };
  const erro = el('p', { class: 'campo__erro', role: 'alert' });
  const cadastroComGoogle = confirmacao?.metodo === 'google';
  const campo = (rotulo, entrada, dica) => el('label', { class: 'campo' }, [
    el('span', { class: 'campo__rotulo', texto: rotulo }), entrada,
    dica ? el('span', { class: 'cadastro__dica', texto: dica }) : null,
  ]);
  const email = el('input', { type: 'email', name: 'email', class: 'entrada', autocomplete: 'username', required: '' });
  const senha = el('input', { type: 'password', name: 'senha', class: 'entrada', autocomplete: checkout ? 'new-password' : 'current-password', required: '' });
  const nome = el('input', { type: 'text', name: 'nome', class: 'entrada', autocomplete: 'name' });
  if (checkout) senha.minLength = 10;
  const formulario = el('form', { class: 'entrada-conta' });
  const titulos = {
    concluir: t('Finalize sua conta', 'Finish setting up your account'),
    plano: t('Crie sua conta', 'Create your account'),
    entrar: t('Entre na sua conta', 'Sign in to your account'),
    enviado: t('Verifique sua caixa de entrada', 'Check your inbox'),
    confirmar: t('Confirme seu e-mail', 'Confirm your email'),
    checkout: cadastroComGoogle ? t('Conta Google confirmada', 'Google account confirmed') : t('E-mail confirmado', 'Email confirmed'),
  };
  const ctas = {
    concluir: t('Criar conta e entrar', 'Create account and sign in'),
    plano: oferta?.url_cadastro ? t('Continuar para cadastro', 'Continue to sign up') : t('Enviar link de confirmação', 'Send confirmation link'),
    entrar: t('Entrar', 'Sign in'),
    enviado: t('Reenviar link', 'Resend link'),
    confirmar: t('Confirmar e-mail', 'Confirm email'),
    checkout: t('Continuar para o Checkout', 'Continue to Checkout'),
  };
  const pendencias = {
    concluir: t('Criando sua conta…', 'Creating your account…'),
    plano: t('Enviando o link…', 'Sending the link…'),
    entrar: t('Entrando…', 'Signing in…'),
    enviado: t('Reenviando o link…', 'Resending the link…'),
    confirmar: t('Confirmando e-mail…', 'Confirming email…'),
    checkout: t('Abrindo o Stripe…', 'Opening Stripe…'),
  };
  const planos = oferta?.planos ?? (oferta?.plano ? [oferta.plano] : []);
  const planoInicial = planos.find((plano) => plano.id === parametrosDaConta.get('plano')) ?? planos[0];
  const temPlanos = planos.length > 0;
  const mercado = oferta?.mercado ?? 'BR';
  const dias = oferta?.dias_de_teste;
  const periodoDeTeste = dias === 1 ? t('1 dia', '1 day') : t('{dias} dias', '{dias} days', { dias: inteiro(dias) });
  const subtitulos = {
    concluir: cadastroComGoogle
      ? t('Informe como quer ser chamado no yFinnance. Você vai entrar com sua conta Google.', 'Enter your name. You’ll sign in with your Google account.')
      : t('Defina seu nome e senha para acessar o yFinnance.', 'Set your name and password to access yFinnance.'),
    plano: temPlanos ? t('{periodo} grátis, sem precisar de cartão.', '{periodo} free, no card required.', { periodo: periodoDeTeste }) : null,
    entrar: t('Acesse sua conta para acompanhar suas finanças.', 'Sign in to keep track of your finances.'),
    enviado: pendente && t('Se o endereço estiver disponível para cadastro, você receberá um link. Confira também a pasta de spam. O link vale por 30 minutos.', 'If the address is available for signup, you’ll receive a link. Check your spam folder as well. The link is valid for 30 minutes.'),
    confirmar: t('Confirme o endereço para continuar seu cadastro.', 'Confirm your address to continue signing up.'),
    checkout: t('Continue para revisar os detalhes da assinatura no Stripe.', 'Continue to review your subscription details in Stripe.'),
  };
  const erroDoRetornoGoogle = etapa === 'plano' ? erroNoCadastroComGoogle(confirmacao) : null;
  if (erroDoRetornoGoogle) {
    erro.id = 'cadastro-google-erro';
    erro.tabIndex = -1;
    erro.textContent = erroDoRetornoGoogle;
    formulario.append(erro);
  }
  if (etapa === 'plano') {
    const seletor = seletorDeMercado(oferta, (valor) => {
      location.assign('/?cadastro=1' + (valor === 'US' ? '&mercado=US' : ''));
    });
    if (seletor) formulario.append(seletor);
    if (temPlanos) {
      const termos = el('p', { class: 'cadastro__dica', id: 'cadastro-plano-termos', texto: oferta.teste
        ? t('O Checkout é de teste e não faz cobranças reais.', 'This is a test checkout. You won’t be charged.')
        : t('Após o teste, adicione um meio de pagamento para manter o acesso.', 'After the trial, add a payment method to keep access.') });
      const cartoes = planos.map((plano, i) => {
        const formatarPreco = (centavos) => moeda(centavos, plano.moeda, { unidadeMenor: true });
        const periodo = periodoDeCobranca(plano.intervalo, plano.intervalo_total);
        const nomeId = `cadastro-plano-nome-${i}`;
        const detalhesId = `cadastro-plano-detalhes-${i}`;
        const escolha = el('input', {
          type: 'radio', name: 'plano', value: plano.id, class: 'cadastro__radio', required: '',
          checked: plano === planoInicial ? '' : null, 'aria-labelledby': nomeId,
          'aria-describedby': `${detalhesId} cadastro-plano-termos`,
        });
        const economia = plano.economia_centavos > 0
          ? t('Economize {valor} por renovação', 'Save {valor} per renewal', { valor: formatarPreco(plano.economia_centavos) }) : '';
        if (plano.nivel) escolha.setAttribute('aria-labelledby', `cadastro-nivel-${plano.nivel} ${nomeId}`);
        return el('label', { class: 'cadastro__plano' }, [
          el('span', { class: 'cadastro__plano-topo' }, [el('span', { id: nomeId, texto: nomeDoCiclo(plano.intervalo, plano.intervalo_total, plano.nome) }), escolha]),
          el('span', { id: detalhesId, class: 'cadastro__plano-detalhes' }, [
            el('span', { class: 'cadastro__preco' }, [
              el('strong', { texto: formatarPreco(plano.centavos) }),
              el('span', { texto: periodo }),
            ]),
            economia ? el('span', { class: 'cadastro__dica', texto: economia }) : null,
            plano.nivel && plano.intervalo === 'year' ? el('span', {
              class: 'cadastro__maior-economia', texto: t('Maior economia', 'Best value'),
            }) : null,
          ]),
        ]);
      });
      const grade = (itens) => el('div', { class: itens.length > 1 ? 'cadastro__grade-planos' : '' }, itens);
      const grupos = planos[0].nivel ? ['basico', 'plus'].map((nivel) => {
        const id = `cadastro-nivel-${nivel}`;
        const comum = t('Gerencie contas e cartões, registre lançamentos no app, acompanhe faturas e consulte relatórios.', 'Manage accounts and cards, log transactions in the app, track card bills, and view reports.');
        return el('section', { class: 'cadastro__oferta', 'aria-labelledby': id }, [
          el('h2', { id, texto: nivel === 'plus' ? 'Plus' : t('Básico', 'Basic') }),
          el('p', { class: 'cadastro__dica', texto: comum }),
          nivel === 'plus' ? el('p', {
            class: 'cadastro__beneficio-plus', texto: t('Registre lançamentos pelo bot do yFinnance no Telegram.', 'Log transactions through the yFinnance Telegram bot.'),
          }) : null,
          grade(cartoes.filter((_, i) => planos[i].nivel === nivel)),
        ]);
      }) : [grade(cartoes)];
      formulario.append(el('fieldset', { class: 'cadastro__planos' }, [
        el('legend', { texto: t('Escolha seu plano', 'Choose a plan') }),
        ...grupos,
        termos,
      ]));
      if (!oferta.url_cadastro) formulario.append(campo(t('Seu e-mail', 'Your email'), email));
    } else {
      formulario.append(el('p', { class: 'cadastro__indisponivel', role: 'status' }, [
        cadastroFechado ? t('O cadastro está fechado no momento.', 'Sign-ups are currently closed.') : t('O plano está indisponível no momento. ', 'The plan is currently unavailable. '),
        cadastroFechado && !parametrosDaConta.has('mercado') ? null : el('a', {
          class: 'cadastro__link', href: '/?cadastro=1', texto: parametrosDaConta.has('mercado')
            ? t('Ver oferta do Brasil', 'See plans for Brazil') : t('Tentar novamente', 'Try again'),
        }),
      ]));
    }
  } else if (etapa === 'concluir') {
    formulario.append(campo(t('Seu nome', 'Your name'), nome));
    if (!cadastroComGoogle) {
      formulario.append(campo(t('Crie uma senha', 'Create a password'), senha, t('Use pelo menos 10 caracteres.', 'Use at least 10 characters.')));
    }
  } else if (etapa === 'entrar') {
    formulario.append(campo(t('E-mail', 'Email'), email), campo(t('Senha', 'Password'), senha));
  }

  const rotuloAcao = el('span', { texto: ctas[etapa] });
  const acao = el('button', { type: 'submit', class: 'cadastro__acao' }, [rotuloAcao, icone('seta_direita', { tamanho: 21 })]);
  if (!erroDoRetornoGoogle) formulario.append(erro);
  if (etapa !== 'plano' || temPlanos) {
    formulario.append(acao);
    if (etapa === 'plano') formulario.append(el('p', { class: 'cadastro__stripe' }, [
      icone('cartao', { tamanho: 17 }), t('Checkout seguro com Stripe', 'Secure checkout with Stripe'),
    ]));
  }
  const status = el('p', { class: 'cadastro__dica', role: 'status' });
  if (etapa === 'enviado') formulario.append(status);
  if (['enviado', 'confirmar', 'checkout'].includes(etapa)) {
    formulario.append(el('a', {
      class: 'cadastro__link',
      href: '/?cadastro=1&novo=1',
      texto: etapa === 'confirmar' ? t('Solicitar um novo link', 'Request a new link')
        : cadastroComGoogle ? t('Escolher outra forma de cadastro', 'Choose another way to sign up') : t('Usar outro e-mail', 'Use another email'),
    }));
  }
  const seletor = idiomaNaEntrada(() => telaDeCadastro({
    oferta, checkout, criar, cadastroFechado, confirmacao, pendente, tokenEmail,
  }));
  const entrando = etapa === 'entrar';
  const ofereceCadastro = oferta?.cadastro_disponivel !== false;
  const ofereceCadastroGoogle = ofereceCadastro && oferta?.google_cadastro_disponivel === true;
  const google = entrando ? entradaComGoogle({
    cadastroDisponivel: ofereceCadastro, disponivel: oferta?.google_disponivel === true,
    ocupado: (v) => { acao.disabled = seletor.disabled = v; },
  }) : null;
  if (google) formulario.append(google.bloco);
  if (entrando && ofereceCadastroGoogle) {
    formulario.append(acaoComMarcaGoogle(el('a', {
      href: '/?cadastro=1',
      class: 'acao acao--secundaria acao--larga',
      texto: rotuloCadastroComGoogle(),
    })));
  }
  const acaoCadastroGoogle = etapa === 'plano' && temPlanos && ofereceCadastroGoogle && !oferta.url_cadastro
    ? acaoComMarcaGoogle(botaoAcao(rotuloCadastroComGoogle(), async () => {
      const plano = new FormData(formulario).get('plano');
      if (!plano) {
        formulario.querySelector('input[name="plano"]')?.reportValidity();
        return;
      }
      acao.disabled = seletor.disabled = true;
      erro.textContent = '';
      status.textContent = t('Abrindo o Google…', 'Opening Google…');
      try {
        redirecionarParaGoogle(await requisitar('/api/cadastro/google/criar', {
          metodo: 'POST', corpo: { plano, mercado },
        }));
      } catch (e) {
        erro.tabIndex = -1;
        erro.textContent = e.message;
        erro.focus();
      } finally {
        status.textContent = '';
        acao.disabled = seletor.disabled = false;
      }
    }, { secundario: true, largo: true }))
    : null;
  if (acaoCadastroGoogle) {
    status.classList.add('acesso-status');
    formulario.insertBefore(el('div', { class: 'google-entrada' }, [acaoCadastroGoogle, status]), email.parentElement);
  }
  const acaoGoogle = google?.botao;
  formulario.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (acao.disabled || (etapa === 'plano' && !temPlanos)) return;
    seletor.disabled = acao.disabled = true;
    if (acaoGoogle) acaoGoogle.disabled = true;
    if (acaoCadastroGoogle) acaoCadastroGoogle.disabled = true;
    rotuloAcao.textContent = pendencias[etapa];
    erro.textContent = '';
    try {
      if (etapa === 'plano') {
        const plano = new FormData(formulario).get('plano');
        if (oferta.url_cadastro) {
          const destino = new URL(oferta.url_cadastro);
          destino.searchParams.set('plano', plano);
          destino.searchParams.set('idioma', idiomaAtual());
          if (mercado === 'US') destino.searchParams.set('mercado', mercado);
          location.assign(destino.href);
          return;
        }
        const pedido = { email: email.value, plano, mercado };
        await requisitar('/api/cadastro/email', { metodo: 'POST', corpo: pedido });
        reexibir({ pendente: pedido });
      } else if (etapa === 'enviado') {
        await requisitar('/api/cadastro/email', { metodo: 'POST', corpo: pendente });
        status.textContent = t('Solicitação de reenvio recebida.', 'We received your request for another link.');
      } else if (etapa === 'confirmar') {
        const confirmacao = await requisitar('/api/cadastro/email/confirmar', { metodo: 'POST', corpo: { token: tokenEmail } });
        tokenEmailCadastro = null;
        history.replaceState(null, '', location.pathname + location.search);
        reexibir({ confirmacao, tokenEmail: null });
      } else if (etapa === 'checkout') {
        const r = await requisitar('/api/cadastro/checkout', { metodo: 'POST', corpo: {} });
        if (/^\/\?checkout=cs_(?:live|test)_[A-Za-z0-9]+$/.test(r.destino ?? '')) {
          location.assign(r.destino);
          return;
        }
        if (new URL(r.url).origin !== 'https://checkout.stripe.com') throw new Error(t('O Checkout retornou um endereço inesperado.', 'Checkout returned an unexpected address.'));
        location.assign(r.url);
      } else {
        const corpo = etapa === 'concluir'
          ? { checkout, nome: nome.value, ...(cadastroComGoogle ? {} : { senha: senha.value }) }
          : { email: email.value, senha: senha.value };
        const r = await requisitar('/api/cadastro/' + etapa, {
          metodo: 'POST', corpo,
        });
        if (!/^\/\?conta=[a-z0-9][a-z0-9-]{2,55}$/.test(r.destino)) throw new Error(t('O aplicativo retornou um endereço inesperado.', 'The app returned an unexpected address.'));
        location.assign(r.destino);
      }
    } catch (e) { erro.textContent = e.message; }
    finally {
      seletor.disabled = acao.disabled = false;
      if (acaoGoogle) acaoGoogle.disabled = false;
      if (acaoCadastroGoogle) acaoCadastroGoogle.disabled = false;
      rotuloAcao.textContent = ctas[etapa];
    }
  });
  return el('div', { class: 'cadastro' }, [
    el('header', { class: 'cadastro__topo' }, [
      el('a', { href: '/', class: 'cadastro__marca' }, [marcaY({ tamanho: 37 }), 'yFinnance']),
      !entrando || ofereceCadastro ? el('a', {
        href: entrando ? '/?cadastro=1' : '/', class: 'cadastro__link cadastro__alternar',
        texto: entrando ? t('Criar conta', 'Create account') : t('Já tenho uma conta', 'I already have an account'),
      }) : null,
      seletor,
    ]),
    el('div', { class: 'cadastro__corpo' }, [
      previaDoCadastro(),
      el('section', { class: 'cadastro__painel', 'aria-labelledby': 'cadastro-titulo' }, [
        el('div', { class: 'cadastro__formulario' }, [
          el('h1', { class: 'cadastro__titulo', id: 'cadastro-titulo', tabindex: '-1', texto: titulos[etapa] }),
          subtitulos[etapa] ? el('p', { class: 'cadastro__subtitulo', texto: subtitulos[etapa] }) : null,
          formulario,
          instalacaoNaEntrada(entrando),
          linkDePrivacidade(),
        ]),
      ]),
    ]),
  ]);
}

async function iniciar() {
  try {
  aplicar(preferenciaDeTema());
  localizarPagina();
  if (await retomarContaLembrada()) return await iniciarApp();
  if (!prefixoDaConta) {
    const checkout = parametrosDaConta.get('checkout');
    const criar = parametrosDaConta.get('cadastro') === '1';
    let oferta;
    let confirmacao;
    let cadastroFechado = false;
    let cadastroDisponivel = Boolean(checkout || criar);
    const falhouCadastroGoogle = ['cadastro-existente', 'cadastro-email', 'cadastro-erro'].includes(retornoGoogle);
    if (checkout || (criar && !tokenEmailCadastro && !parametrosDaConta.has('novo') && !falhouCadastroGoogle)) {
      confirmacao = await requisitar('/api/cadastro/email').catch(() => null);
    }
    if (!checkout && !tokenEmailCadastro && !confirmacao?.confirmado) {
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
      conteudo().replaceChildren(telaDeCadastro({
        oferta, checkout, criar, cadastroFechado, confirmacao, tokenEmail: tokenEmailCadastro,
      }));
      const erroGoogle = conteudo().querySelector('#cadastro-google-erro, .google-entrada [role="alert"]');
      if (erroGoogle?.textContent) erroGoogle.focus();
      return;
    }
  }
  const estadoAuth = await requisitar('/api/auth/estado');
  definirExigeLogin(estadoAuth.exige_login);
  if (prefixoDaConta && estadoAuth.precisa_criar_conta) {
    document.body.classList.add('sem-casca');
    conteudo().replaceChildren(el('section', { class: 'secao tela-erro' }, [
      el('div', { class: 'secao__corpo' }, [
        el('h1', { class: 'secao__titulo', texto: t('Conclua o cadastro pelo Checkout', 'Finish signing up through Checkout') }),
        el('p', { class: 'secao__nota', texto: t('Abra o link de conclusão do Checkout no mesmo navegador em que iniciou a assinatura.', 'Open the Checkout completion link in the same browser you used to start your subscription.') }),
        seletorIdioma(async (valor, seletor) => {
          seletor.disabled = true;
          definirIdioma(valor);
          await iniciar();
          focarSeletorIdioma(conteudo());
        }),
      ]),
    ]));
    return;
  }
  if (estadoAuth.precisa_criar_conta || estadoAuth.exige_login) {
    document.body.classList.add('sem-casca');
    if (estadoAuth.exige_login && await garantirAcesso()) return await iniciarApp();
    conteudo().replaceChildren(telaDeEntrada({
      criar: estadoAuth.precisa_criar_conta, googleDisponivel: estadoAuth.google_disponivel === true,
    }));
    const erroGoogle = conteudo().querySelector('.google-entrada [role="alert"]');
    (erroGoogle?.textContent ? erroGoogle : conteudo().querySelector('[name="email"]'))?.focus();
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
  await carregarIdiomaDaConta();
  localizarPagina();
  document.body.classList.remove('sem-casca');
  montarCasca({ aoNovoLancamento: () => TELAS.transacoes.novo?.(), mostrarSaida: estaLogado() });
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
      estado.assinaturaBloqueada = {
        estado: e.assinatura, mensagem: e.message, mensagemOriginal: e.dados?.erro,
      };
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
    abrirDiretoNoPainel: usaJanelaWindows() && estaLogado() && retornoGoogle === 'ok',
    aoConcluir: async () => {
      try { await recarregarBase(); }
      catch { aviso(t('Não deu para atualizar as contas. Recarregue a página para tentar novamente.', 'Could not update your accounts. Reload the page to try again.'), 'erro'); }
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

export { aviso };
iniciar();
