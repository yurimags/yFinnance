import { el, icone, modal, fecharModal, baixarArquivo, aviso } from './componentes.js';
import { botaoAcao, cartao } from './pecas.js';
import { TEMAS } from './tema.js';

export const CONVITE_WHATSAPP = 'Em breve: anote seus gastos pelo WhatsApp';
export const ROTA_WHATSAPP = '#/whatsapp';

export function textoDoAssistente(assistente) {
  if (typeof assistente?.ativo !== 'boolean') return 'Não foi possível consultar o assistente do Telegram.';
  if (!assistente.ativo) return 'O assistente do Telegram está desligado.';
  if (assistente.configurado === false) return 'O assistente do Telegram está ligado, mas falta configurar o bot.';
  const estado = assistente.laco?.rodando ? 'ligado' : 'ligado nas configurações';
  const n = Number(assistente.lancadas) || 0;
  return `O assistente do Telegram está ${estado}. Já anotou ${n} ${n === 1 ? 'lançamento' : 'lançamentos'} por mensagem.`;
}

const organizacao = [
  ['contas', 'contas', 'Contas e cartões', 'Veja saldos e organize seus cartões.'],
  ['categorias', 'categorias', 'Categorias', 'Organize seus gastos e entradas.'],
  ['whatsapp', 'entrada', 'Conectar o WhatsApp', 'Veja o estado do assistente.'],
];

const assinatura = ['minha-assinatura', 'cartao', 'Minha assinatura do yFinnance', 'Gerencie pagamentos e faturas.'];
const dados = ['meus-dados', 'arquivo', 'Meus dados', 'Baixe seus dados ou exclua sua conta.'];
const preferencias = [
  dados,
  ['aparencia', 'paleta', 'Aparência', 'Escolha como você quer ver o app.'],
];
const saida = ['sair', 'sair', 'Sair', 'Encerre a sessão neste navegador.'];

function listaDeEntradas(itens) {
  return el('ul', { class: 'cartao mais-lista' }, itens.map(([rota, simbolo, titulo, detalhe]) =>
    el('li', {}, [el('a', { class: 'mais-entrada', href: `#/${rota}` }, [
      el('span', { class: 'mais-entrada__icone' }, [icone(simbolo, { tamanho: 22 })]),
      el('span', { class: 'mais-entrada__texto' }, [
        el('strong', { texto: titulo }),
        el('span', { class: 'texto-suave', texto: detalhe }),
      ]),
      icone('seta_direita', { tamanho: 18 }),
    ])])));
}

/** Cartão de quem está usando o app: avatar com a inicial, nome e e-mail. */
function cartaoDoPerfil() {
  const avatar = el('span', { class: 'perfil-cartao__avatar', 'aria-hidden': 'true', texto: 'y' });
  const nome = el('strong', { class: 'perfil-cartao__nome', texto: 'Seu perfil' });
  const email = el('span', { class: 'perfil-cartao__email', hidden: true });
  const raiz = el('section', { class: 'perfil-cartao', 'aria-label': 'Sua conta' }, [
    avatar, el('span', { class: 'perfil-cartao__texto' }, [nome, email]),
  ]);
  // Import tardio: mais.js também é lido pelos testes de casca, fora do navegador.
  import('./app.js').then(({ api }) => api('/api/auth/eu')).then((eu) => {
    const u = eu?.usuario;
    const nomeCompleto = String(u?.nome ?? '').trim();
    if (nomeCompleto) {
      nome.textContent = nomeCompleto;
      avatar.textContent = nomeCompleto.charAt(0).toLocaleUpperCase('pt-BR');
    }
    if (u?.email) { email.textContent = u.email; email.hidden = false; }
  }).catch(() => { /* sem resposta, fica o "Seu perfil" */ });
  return raiz;
}

const TITULOS_DOS_GRUPOS = ['Sua conta', 'Preferências'];

export function renderMais(bloqueio) {
  const grupos = bloqueio
    ? [[assinatura, ['meus-dados', 'arquivo', 'Meus dados', 'Veja as opções para baixar seus dados.'], saida]]
    : [[...organizacao, assinatura], [...preferencias, saida]];
  const titulos = bloqueio ? ['Sua assinatura'] : TITULOS_DOS_GRUPOS;
  return paginaMais('Perfil', [
    cartaoDoPerfil(),
    el('nav', { class: 'mais-grade', 'aria-label': 'Configurações do Perfil' }, grupos.map((itens, i) =>
      el('section', { class: 'mais-grupo' }, [el('h2', { class: 'mais-grupo__titulo', texto: titulos[i] }), listaDeEntradas(itens)]))),
    bloqueio ? null : el('a', { class: 'mais-link', href: '#/ajustes', texto: 'Ajustes avançados' }),
  ], bloqueio?.mensagem ?? 'Gerencie suas contas, sua assinatura e suas preferências.');
}

export function paginaMais(titulo, conteudo, subtitulo = null) {
  return el('div', { class: 'mais-tela' }, [
    el('header', { class: 'mais-cabecalho' }, [
      el('h1', { texto: titulo }),
      subtitulo ? el('p', { class: 'texto-suave', texto: subtitulo }) : null,
    ]),
    ...[].concat(conteudo),
  ]);
}

export async function renderWhatsApp(lerAssistente) {
  const estado = el('p', { role: 'status' });
  const tentar = botaoAcao('Tentar de novo', carregar, { secundario: true });
  async function carregar() {
    estado.textContent = 'Consultando o assistente do Telegram…';
    const assistente = await lerAssistente().catch(() => null);
    estado.textContent = textoDoAssistente(assistente);
    const leuEstado = typeof assistente?.ativo === 'boolean';
    if (leuEstado && tentar.isConnected && document.activeElement === document.body) estado.focus();
    tentar.hidden = leuEstado;
  }
  estado.tabIndex = -1;
  await carregar();
  return paginaMais('Conectar o WhatsApp', [
    cartao(el('p', { texto: CONVITE_WHATSAPP }), { titulo: 'WhatsApp', classe: 'mais-cartao mais-cartao--convite' }),
    cartao([estado, tentar], { titulo: 'Assistente do Telegram', classe: 'mais-cartao' }),
  ]);
}

const temas = {
  claro: ['Claro', 'Fundo claro o tempo todo.'],
  escuro: ['Escuro', 'Fundo escuro o tempo todo.'],
  sistema: ['Seguir o sistema', 'Use o tema do seu dispositivo.'],
};

export function renderAparencia(atual, aoMudar) {
  return paginaMais('Aparência', cartao(el('fieldset', { class: 'mais-temas' }, [
    el('legend', { texto: 'Tema do app' }),
    ...TEMAS.map((valor) => {
      const [rotulo, detalhe] = temas[valor];
      return el('label', { class: 'mais-tema' }, [
        el('input', { type: 'radio', name: 'tema', value: valor, checked: valor === atual, onchange: () => aoMudar(valor) }),
        el('span', {}, [el('strong', { texto: rotulo }), el('span', { class: 'texto-suave', texto: detalhe })]),
      ]);
    }),
  ]), { classe: 'mais-cartao' }));
}

export function tenantDaSessao(token) {
  const corpo = token?.split('.')[1];
  if (!corpo) return null;
  try {
    const { ten } = JSON.parse(atob(corpo.replaceAll('-', '+').replaceAll('_', '/')));
    return typeof ten === 'string' && /^[a-z0-9][a-z0-9-]{2,55}$/.test(ten) ? ten : null;
  } catch {
    return null;
  }
}

function blocoDeAcao(titulo, texto, rotulo, executar, { secundario = false } = {}) {
  const erro = el('p', { class: 'campo__erro', role: 'alert' });
  const acao = botaoAcao(rotulo, async () => {
    erro.textContent = '';
    try { await executar(); }
    catch (e) {
      erro.textContent = e.message;
      if (document.activeElement === document.body) requestAnimationFrame(() => acao.focus());
    }
  }, { secundario });
  return cartao([el('p', { texto }), acao, erro], { titulo, classe: 'mais-cartao' });
}

export function renderMinhaAssinatura(api, bloqueio) {
  return paginaMais('Minha assinatura do yFinnance', blocoDeAcao(
    'Portal de cobrança', 'Gerencie seu pagamento, consulte faturas ou cancele sua assinatura.',
    'Abrir portal de cobrança', async () => {
      const { url } = await api('/api/cobranca/portal', { metodo: 'POST' });
      const portal = URL.parse(url);
      if (portal?.protocol !== 'https:' || portal.username || portal.password) {
        throw new Error('O portal de cobrança não enviou um endereço válido. Tente de novo.');
      }
      location.assign(portal.href);
    },
  ), bloqueio?.mensagem);
}

function baixarExportacao(dados) {
  if (dados?.formato !== 'financas-export-v1' || !dados.dados || !dados.tabelas) {
    throw new Error('A exportação chegou incompleta. Tente de novo.');
  }
  const blob = new Blob([JSON.stringify(dados, null, 2) + '\n'], { type: 'application/json;charset=utf-8' });
  baixarArquivo('yfinnance-meus-dados.json', blob);
}

const FRASE = 'APAGAR MINHA CONTA';
const EFEITO = 'Excluir a conta apaga seus dados e cancela sua assinatura. A exclusão é definitiva.';
let exclusaoEmCurso = false;

function abrirExclusao(api, tenant, aoExcluir) {
  const id = 'mais-confirmar-exclusao';
  const entrada = el('input', {
    name: 'confirmacao', class: 'entrada', type: 'text', autocomplete: 'off',
    autocapitalize: 'off', spellcheck: 'false',
  });
  const erro = el('p', { class: 'campo__erro', role: 'alert' });
  const andamento = el('p', { class: 'texto-suave', role: 'status' });
  const excluir = el('button', {
    type: 'submit', form: id, class: 'acao', texto: 'Excluir definitivamente', disabled: true,
  });
  const cancelar = el('button', { type: 'button', class: 'acao acao--secundaria', texto: 'Cancelar', onclick: fecharModal });
  const conferir = () => { excluir.disabled = exclusaoEmCurso || entrada.value !== FRASE; };
  entrada.addEventListener('input', conferir);
  const formulario = el('form', { id, class: 'mais-formulario', onsubmit: async (e) => {
    e.preventDefault();
    if (exclusaoEmCurso || entrada.value !== FRASE) return;
    exclusaoEmCurso = true;
    conferir();
    entrada.readOnly = true;
    cancelar.disabled = true;
    janela.bloquearFechamento(true);
    erro.textContent = '';
    andamento.textContent = 'Excluindo sua conta. Aguarde a confirmação.';
    excluir.setAttribute('aria-busy', 'true');
    try {
      const r = await api('/api/assinante', { metodo: 'DELETE', corpo: { confirmacao: entrada.value, tenant } });
      if (!r?.excluido || !r.dados_apagados || !r.registro_apagado || r.tenant !== tenant) throw new Error();
      fecharModal();
      aoExcluir(paginaMais('Conta excluída', cartao(
        el('p', { texto: 'Seus dados foram apagados. Sua assinatura foi cancelada.' }), { classe: 'mais-cartao' },
      )));
    } catch (falha) {
      const incerta = !falha.status || falha.status >= 500;
      const conferirAcesso = 'Recarregue a página para conferir o acesso à sua conta antes de tentar de novo.';
      const mensagem = incerta
        ? `${falha.status ? falha.message : 'Não foi possível confirmar a exclusão.'} ${conferirAcesso}`
        : falha.message;
      if (erro.isConnected) {
        erro.textContent = mensagem;
        if (incerta) entrada.value = '';
        if (document.activeElement === document.body) entrada.focus();
      } else aviso(mensagem, 'erro');
    } finally {
      exclusaoEmCurso = false;
      entrada.readOnly = false;
      cancelar.disabled = false;
      janela.bloquearFechamento(false);
      andamento.textContent = '';
      excluir.removeAttribute('aria-busy');
      conferir();
    }
  } }, [
    el('p', { texto: EFEITO }),
    el('label', { class: 'campo' }, [el('span', { class: 'campo__rotulo', texto: `Digite ${FRASE} para confirmar` }), entrada]),
    andamento,
    erro,
  ]);
  const janela = modal('Excluir sua conta', formulario, { acoes: [cancelar, excluir] });
}

export function renderMeusDados(api, { tenant, aoExcluir, bloqueio }) {
  const retencao = bloqueio?.estado === 'cancelada';
  const exportar = blocoDeAcao(
    'Baixar uma cópia', 'Leve seus lançamentos e outros dados em um arquivo JSON.',
    'Baixar meus dados', async () => {
      const dados = retencao ? await api('/api/retencao/exportar') : await api('/api/exportar', { metodo: 'POST' });
      baixarExportacao(dados);
    },
  );
  const encerrar = cartao([
    el('p', { texto: EFEITO }),
    tenant ? el('button', { type: 'button', class: 'acao acao--secundaria', texto: 'Excluir minha conta', onclick: () => {
      if (exclusaoEmCurso) aviso('Seu pedido de exclusão está em andamento.', 'atencao');
      else abrirExclusao(api, tenant, aoExcluir);
    } }) : el('p', { class: 'texto-suave', texto: 'A exclusão pelo app está disponível na sua conta com assinatura.' }),
  ], { titulo: 'Excluir conta', classe: 'mais-cartao mais-cartao--excluir' });
  return paginaMais('Meus dados', [
    !bloqueio || retencao ? exportar : el('p', { texto: 'Para baixar seus dados, resolva a situação da sua assinatura pelo portal de cobrança.' }),
    bloqueio ? el('a', { class: 'mais-link', href: '#/minha-assinatura', texto: 'Ir para minha assinatura' }) : encerrar,
  ], bloqueio?.mensagem);
}

export function renderSair(sair, abrirConta) {
  return paginaMais('Sair', [
    blocoDeAcao('Encerrar sessão', 'Você pode entrar de novo a qualquer momento.', 'Sair da minha conta', sair),
    abrirConta ? el('button', { type: 'button', class: 'acao acao--secundaria', texto: 'Senha e sessões', onclick: abrirConta }) : null,
  ]);
}
