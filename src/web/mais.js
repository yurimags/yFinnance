import { el, icone, modal, fecharModal, baixarArquivo, aviso } from './componentes.js';
import { botaoAcao, cartao } from './pecas.js';
import { TEMAS } from './tema.js';

export const CONVITE_WHATSAPP = 'Confira no Perfil se o WhatsApp está disponível para sua conta.';
export const ROTA_WHATSAPP = '#/whatsapp';
export const ROTA_TELEGRAM = '#/telegram';

/** Disponibilidade vem de /api/assistente; ausência/falha nunca é convite. */
export function linkDoWhatsApp(assistente, atributos = {}, filhos = []) {
  return assistente?.whatsapp?.disponivel === true
    ? el('a', { ...atributos, href: ROTA_WHATSAPP }, filhos) : null;
}

export function conviteDoWhatsApp(assistente, { classe = 'resumo__convite' } = {}) {
  const abrir = linkDoWhatsApp(assistente, { class: 'mais-link', texto: 'Ver disponibilidade do WhatsApp' });
  if (!abrir) return null;
  return cartao([
    el('strong', { texto: 'Seu dinheiro, por mensagem' }),
    el('p', { texto: CONVITE_WHATSAPP }),
    abrir,
  ], { classe });
}

export function textoDoAssistente(assistente) {
  if (typeof assistente?.ativo !== 'boolean') return 'Não foi possível consultar o assistente do Telegram.';
  if (!assistente.ativo) return 'O assistente do Telegram está desligado.';
  if (assistente.configurado === false) return 'O assistente do Telegram está ligado, mas falta configurar o bot.';
  const estado = assistente.laco?.rodando ? 'ligado' : 'ligado nas configurações';
  const n = Number(assistente.lancadas) || 0;
  return `O assistente do Telegram está ${estado}. Já anotou ${n} ${n === 1 ? 'lançamento' : 'lançamentos'} por mensagem.`;
}

export const ORGANIZACAO_PERFIL = [
  ['contas', 'contas', 'Contas e cartões', 'Veja saldos e organize seus cartões.'],
  ['categorias', 'categorias', 'Categorias', 'Organize seus gastos e entradas.'],
  ['telegram', 'entrada', 'Telegram', 'Vincule um chat para enviar comprovantes.'],
  ['whatsapp', 'entrada', 'WhatsApp', 'Indisponível neste lançamento.'],
  ['instagram', 'entrada', 'Instagram', 'Indisponível neste lançamento.'],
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
    : [[...ORGANIZACAO_PERFIL, assinatura], [...preferencias, saida]];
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

export async function renderCanalMeta(chamarApi, canal) {
  const nome = canal === 'whatsapp' ? 'WhatsApp' : 'Instagram';
  const status = el('p', { role: 'status' });
  const convite = el('div', { class: 'lancamento' });
  const acoes = el('div', { class: 'conferir__acoes' });

  async function carregar() {
    convite.replaceChildren();
    acoes.replaceChildren();
    const assistente = await chamarApi('/api/assistente').catch(() => null);
    if (!assistente) {
      status.textContent = 'Não foi possível consultar o vínculo.';
      acoes.append(botaoAcao('Tentar de novo', carregar, { secundario: true }));
      return;
    }
    if (!assistente[canal]?.disponivel) {
      status.textContent = 'A conexão com o ' + nome + ' está indisponível.';
      return;
    }
    if (assistente[canal].vinculado) {
      status.textContent = 'Chat vinculado. Envie o comprovante e confirme a prévia no yFinnance.';
      acoes.append(
        el('a', { href: '#/transacoes/conferir', class: 'mais-link', texto: 'Abrir prévias' }),
        el('a', { href: '#/transacoes/importar', class: 'mais-link', texto: 'Importar arquivo' }),
        botaoAcao('Desvincular chat', async () => {
          await chamarApi('/api/assistente/' + canal + '/vinculo', { metodo: 'DELETE' });
          await carregar();
        }, { secundario: true }),
      );
      return;
    }
    status.textContent = 'Emita um convite para vincular o chat à sua conta.';
    acoes.append(
      botaoAcao('Gerar convite', async () => {
        const r = await chamarApi('/api/assistente/' + canal + '/vincular', { metodo: 'POST' });
        const dica = canal === 'instagram' ? 'Copie o comando abaixo e envie no chat em até cinco minutos.'
          : 'Abra o chat e envie a mensagem preenchida em até cinco minutos.';
        convite.replaceChildren(
          el('p', { texto: dica }),
          canal === 'instagram' ? el('input', { type: 'text', readonly: '',
            value: r.comando, 'aria-label': 'Comando de vínculo' }) : null,
          el('a', { href: r.url, class: 'mais-link', target: '_blank', rel: 'noopener noreferrer',
            texto: 'Abrir o chat no ' + nome }),
        );
      }),
      botaoAcao('Verificar vínculo', carregar, { secundario: true }),
      el('a', { href: '#/transacoes/importar', class: 'mais-link', texto: 'Importar arquivo' }),
    );
  }

  await carregar();
  return paginaMais(nome, cartao([status, convite, acoes], { titulo: 'Chat do assistente', classe: 'mais-cartao' }));
}

export async function renderTelegram(chamarApi) {
  const corpo = el('div', { class: 'lancamento' });
  const status = el('p', { role: 'status' });
  const acoes = el('div', { class: 'conferir__acoes' });
  corpo.append(status, acoes);

  async function carregar() {
    corpo.replaceChildren(status, acoes);
    acoes.replaceChildren();
    const r = await chamarApi('/api/assistente');
    if (!r.telegram?.disponivel) {
      status.textContent = 'O bot do Telegram ainda está indisponível.';
      return;
    }
    if (!r.telegram.vinculado) {
      status.textContent = 'Abra o bot pelo link e toque em Iniciar. O link expira em 5 minutos.';
      acoes.append(
        botaoAcao('Gerar link de vínculo', async () => {
          const { url } = await chamarApi('/api/assistente/telegram/vincular', { metodo: 'POST' });
          acoes.querySelector('a')?.remove();
          acoes.append(el('a', { href: url, class: 'mais-link', target: '_blank', rel: 'noopener noreferrer',
            texto: 'Abrir o bot no Telegram' }));
        }),
        botaoAcao('Verificar vínculo', carregar, { secundario: true }),
      );
      return;
    }
    status.textContent = 'Chat vinculado. Envie um texto, uma foto ou um PDF e confira a prévia em Lançamentos.';
    acoes.append(
      el('a', { href: '#/lancamentos/conferir', class: 'mais-link', texto: 'Abrir prévias' }),
      botaoAcao('Desvincular chat', async () => {
        await chamarApi('/api/assistente/telegram/vinculo', { metodo: 'DELETE' });
        await carregar();
      }, { secundario: true }),
    );
    if (r.telegram.iaDisponivel) {
      corpo.append(el('p', { texto: r.telegram.iaAtiva
        ? 'Leitura de fotos pelo OpenRouter ativada.'
        : 'O OCR local lê as fotos. Ao ativar a IA, a foto também pode ser enviada ao OpenRouter.' }));
      corpo.append(botaoAcao(r.telegram.iaAtiva ? 'Desativar IA' : 'Ativar IA', async () => {
        await chamarApi('/api/assistente/telegram/ia', { metodo: 'PUT', corpo: { ativa: !r.telegram.iaAtiva } });
        corpo.replaceChildren(status, acoes);
        await carregar();
      }, { secundario: true }));
    }
  }

  await carregar();
  return paginaMais('Telegram', cartao(corpo, { titulo: 'Chat do assistente', classe: 'mais-cartao' }));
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

function abrirExclusao(api, tenant, aoExcluir, protocolo = null) {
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
      const r = await api('/api/assinante', { metodo: 'DELETE', corpo: { confirmacao: entrada.value, tenant,
        ...(protocolo ? { protocolo } : {}) } });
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

export async function renderMeusDados(api, { tenant, aoExcluir, bloqueio }) {
  const direitos = tenant ? await api('/api/direitos')
    : { atendimento_necessario: false, exportacao_disponivel: true, solicitacoes: [] };
  if (direitos.atendimento_necessario) {
    let raiz;
    const atualizarPedidos = async () => {
      const nova = await renderMeusDados(api, { tenant, aoExcluir, bloqueio });
      if (raiz.isConnected) raiz.replaceWith(nova);
    };
    const cartoes = ['exportar', 'excluir'].map(tipo => {
      const pedido = direitos.solicitacoes.find(p => p.tipo === tipo && p.estado !== 'recusada');
      const titulo = tipo === 'exportar' ? 'Cópia dos seus dados' : 'Exclusão da sua conta';
      if (pedido) {
        const autorizado = ['autorizada', 'concluida'].includes(pedido.estado);
        const acao = autorizado ? (tipo === 'exportar'
          ? botaoAcao('Baixar cópia autorizada', async () => baixarExportacao(await api('/api/direitos/exportar', { query: { protocolo: pedido.protocolo } })))
          : botaoAcao('Excluir conta autorizada', () => abrirExclusao(api, tenant, aoExcluir, pedido.protocolo)))
          : botaoAcao('Atualizar andamento', atualizarPedidos, { secundario: true });
        return cartao([
          el('p', { texto: `Protocolo: ${pedido.protocolo}` }),
          el('p', { role: 'status', texto: autorizado ? 'Solicitação autorizada para esta sessão.' : 'Solicitação registrada. Aguarde a análise do operador e acompanhe por aqui.' }),
          acao,
        ], { titulo, classe: 'mais-cartao' });
      }
      if (tipo === 'exportar' && !direitos.exportacao_disponivel) {
        return cartao(el('p', { texto: 'O prazo de retenção para baixar os dados terminou.' }), { titulo });
      }
      return blocoDeAcao(titulo,
        'O pedido usa sua sessão autenticada. Nenhum documento ou dado financeiro precisa ser enviado aqui.',
        tipo === 'exportar' ? 'Solicitar uma cópia' : 'Solicitar exclusão', async () => {
          await api('/api/direitos/solicitacoes', { metodo: 'POST', corpo: { tipo } });
          await atualizarPedidos();
        });
    });
    const recusadas = direitos.solicitacoes.filter(p => p.estado === 'recusada');
    raiz = paginaMais('Meus dados', [
      el('p', { texto: 'Sua conta está em revisão de segurança. O acesso financeiro continua bloqueado. Registre seu pedido e acompanhe a resposta nesta mesma sessão.' }),
      ...cartoes,
      ...recusadas.map(p => el('p', { role: 'status', texto: `Protocolo ${p.protocolo}: solicitação não autorizada pelo operador. Você pode registrar um novo pedido.` })),
    ]);
    return raiz;
  }
  const exportar = blocoDeAcao(
    'Baixar uma cópia', 'Leve seus lançamentos e outros dados em um arquivo JSON.',
    'Baixar meus dados', async () => {
      const dados = tenant ? await api('/api/direitos/exportar') : await api('/api/exportar', { metodo: 'POST' });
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
    direitos.exportacao_disponivel ? exportar : el('p', { texto: 'O prazo de retenção para baixar os dados terminou.' }),
    encerrar,
    bloqueio ? el('a', { class: 'mais-link', href: '#/minha-assinatura', texto: 'Ir para minha assinatura' }) : null,
  ], bloqueio?.mensagem);
}

export function renderSair(sair, abrirConta) {
  return paginaMais('Sair', [
    blocoDeAcao('Encerrar sessão', 'Você pode entrar de novo a qualquer momento.', 'Sair da minha conta', sair),
    abrirConta ? el('button', { type: 'button', class: 'acao acao--secundaria', texto: 'Senha e sessões', onclick: abrirConta }) : null,
  ]);
}
