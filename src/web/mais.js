import { inteiro, moeda } from './formato.js';
import { focarSeletorIdioma, idiomaAtual, nomeDoCiclo, nomePlano, periodoDeCobranca, seletorIdioma, t } from './idioma.js';
import { gerenciarGoogleNoWindows, usaJanelaWindows } from './desktop-windows.js';
import { el, icone, modal, fecharModal, baixarArquivo, aviso } from './componentes.js';
import { botaoAcao, cartao, seletorDeMercado } from './pecas.js';
import { TEMAS } from './tema.js';
import { renderLancamentosCanal } from './lancamentos-canal.js';

export const ROTA_TELEGRAM = '#/telegram';
const ROTA_WHATSAPP = '#/whatsapp';

/** Disponibilidade vem de /api/assistente; ausência/falha nunca é convite. */
export function linkDoTelegram(assistente, atributos = {}, filhos = []) {
  return assistente?.telegram?.disponivel === true
    ? el('a', { ...atributos, href: ROTA_TELEGRAM }, filhos) : null;
}

export function conviteDoTelegram(assistente, { classe = 'resumo__convite' } = {}) {
  const abrir = linkDoTelegram(assistente, { class: 'mais-link', texto: t('Configurar Telegram', 'Set up Telegram') });
  if (!abrir) return null;
  return cartao([
    el('strong', { texto: t('Comprovantes pelo Telegram', 'Receipts via Telegram') }),
    abrir,
  ], { classe });
}

export function linkDoWhatsApp(assistente, atributos = {}) {
  const { exibivel, disponivel, exigePlus } = assistente?.whatsapp ?? {};
  return exibivel === true && disponivel === true && exigePlus !== true
    ? el('a', { ...atributos, href: ROTA_WHATSAPP }) : null;
}

export function conviteDoWhatsApp(assistente, { classe = 'resumo__convite' } = {}) {
  const abrir = linkDoWhatsApp(assistente, { class: 'mais-link', texto: t('Configurar WhatsApp', 'Set up WhatsApp') });
  if (!abrir) return null;
  return cartao([el('strong', { texto: t('Comprovantes pelo WhatsApp', 'Receipts via WhatsApp') }), abrir], { classe });
}

export function textoDoAssistente(assistente) {
  if (typeof assistente?.ativo !== 'boolean') return t('Não foi possível consultar o assistente do Telegram.', 'Could not check the Telegram assistant.');
  if (!assistente.ativo) return t('O assistente do Telegram está desligado.', 'The Telegram assistant is off.');
  if (assistente.configurado === false) return t('O assistente do Telegram está ligado, mas falta configurar o bot.', 'The Telegram assistant is on. The bot still needs to be set up.');
  const estado = assistente.laco?.rodando ? t('ligado', 'running') : t('ligado nas configurações', 'enabled in settings');
  const n = Number(assistente.lancadas) || 0;
  return t('O assistente do Telegram está {estado}. Já anotou {n} {tipo} por mensagem.',
    'The Telegram assistant is {estado}. It has logged {n} {tipo} from messages.',
    { estado, n: inteiro(n), tipo: n === 1 ? t('lançamento', 'transaction') : t('lançamentos', 'transactions') });
}

const organizacaoPerfil = () => [
  ['contas', 'contas', t('Contas e cartões', 'Accounts and cards'), t('Veja saldos e organize seus cartões.', 'See balances and manage your cards.')],
  ['categorias', 'categorias', t('Categorias', 'Categories'), t('Organize seus gastos e entradas.', 'Organize your expenses and income.')],
  ['telegram', 'entrada', 'Telegram', t('Consulte o histórico e gerencie o vínculo.', 'View history and manage your connection.')],
  ['atendimento', 'entrada', t('Atendimento', 'Support'), t('Abra uma conversa com a equipe do yFinnance.', 'Start a conversation with the yFinnance team.')],
];

export const ORGANIZACAO_PERFIL = organizacaoPerfil();

const assinatura = () => ['minha-assinatura', 'cartao', t('Minha assinatura do yFinnance', 'My yFinnance subscription'), t('Gerencie pagamentos e faturas.', 'Manage payments and invoices.')];
const dados = () => ['meus-dados', 'arquivo', t('Meus dados', 'My data'), t('Baixe seus dados ou exclua sua conta.', 'Download your data or delete your account.')];
const preferencias = () => [
  dados(),
  ['aparencia', 'paleta', t('Aparência', 'Appearance'), t('Escolha como você quer ver o app.', 'Choose how the app looks.')],
];
function entradaDoPerfil([rota, simbolo, titulo, detalhe]) {
  return el('li', {}, [el('a', { class: 'mais-entrada', href: `#/${rota}` }, [
    el('span', { class: 'mais-entrada__icone' }, [icone(simbolo, { tamanho: 22 })]),
    el('span', { class: 'mais-entrada__texto' }, [
      el('strong', { texto: titulo }),
      el('span', { class: 'texto-suave', texto: detalhe }),
    ]),
    icone('seta_direita', { tamanho: 18 }),
  ])]);
}

/** Cartão de quem está usando o app: avatar com a inicial, nome e e-mail. */
function cartaoDoPerfil(aoConsultar) {
  const avatar = el('span', { class: 'perfil-cartao__avatar', 'aria-hidden': 'true', texto: 'y' });
  const nome = el('strong', { class: 'perfil-cartao__nome', texto: t('Seu perfil', 'Your profile') });
  const email = el('span', { class: 'perfil-cartao__email', hidden: true });
  const raiz = el('section', { class: 'perfil-cartao', 'aria-label': t('Sua conta', 'Your account') }, [
    avatar, el('span', { class: 'perfil-cartao__texto' }, [nome, email]),
    el('a', { class: 'perfil-cartao__sair', href: '#/sair' }, [
      icone('sair', { tamanho: 18 }), t('Sair', 'Sign out'),
    ]),
  ]);
  // Import tardio: mais.js também é lido pelos testes de casca, fora do navegador.
  import('./app.js').then(({ api }) => api('/api/auth/eu')).then((eu) => {
    const u = eu?.usuario;
    const nomeCompleto = String(u?.nome ?? '').trim();
    if (nomeCompleto) {
      nome.textContent = nomeCompleto;
      avatar.textContent = nomeCompleto.charAt(0).toLocaleUpperCase(idiomaAtual());
    }
    if (u?.email) { email.textContent = u.email; email.hidden = false; }
    aoConsultar?.(eu);
  }).catch(() => { /* sem resposta, fica o "Seu perfil" */ });
  return raiz;
}

const titulosDosGrupos = () => [t('Sua conta', 'Your account'), t('Preferências', 'Preferences')];

export function renderMais(bloqueio, chamarApi, instalar) {
  const openFinance = ['open-finance', 'contas', 'Open Finance',
    t('Veja a disponibilidade da conexão com bancos e como importar seu extrato.', 'Check bank connection availability and how to import a statement.')];
  const grupos = bloqueio
    ? [[assinatura(), ['meus-dados', 'arquivo', t('Meus dados', 'My data'), t('Veja as opções para baixar seus dados.', 'See your data download options.')]]]
    : [[...organizacaoPerfil(), openFinance, assinatura()], preferencias()];
  const titulos = bloqueio ? [t('Sua assinatura', 'Your subscription')] : titulosDosGrupos();
  const listas = grupos.map(itens => el('ul', { class: 'cartao mais-lista' }, itens.map(entradaDoPerfil)));
  if (!bloqueio && chamarApi) {
    const itemDaAssinatura = listas[0].lastChild;
    chamarApi('/api/assistente').then(assistente => {
      if (assistente?.whatsapp?.exibivel === true) {
        listas[0].insertBefore(entradaDoPerfil(['whatsapp', 'entrada', 'WhatsApp',
          t('Consulte o histórico e gerencie o vínculo.', 'View history and manage your connection.')]), itemDaAssinatura);
      }
    }).catch(() => {});
  }
  return paginaMais(t('Perfil', 'Profile'), [
    cartaoDoPerfil((eu) => {
      if (!bloqueio && eu?.google_disponivel === true) {
        listas[0].append(entradaDoPerfil(['google', 'ajustes', t('Conta Google', 'Google account'),
          t('Gerencie a entrada com Google.', 'Manage sign-in with Google.')]));
      }
    }),
    el('nav', { class: 'mais-grade', 'aria-label': t('Configurações do Perfil', 'Profile settings') }, listas.map((lista, i) =>
      el('section', { class: 'mais-grupo' }, [el('h2', { class: 'mais-grupo__titulo', texto: titulos[i] }), lista]))),
    controleDeIdioma(),
    instalar,
  ], bloqueio?.mensagem ?? t('Gerencie suas contas, sua assinatura e suas preferências.', 'Manage your accounts, subscription, and preferences.'));
}

export async function renderGoogle(chamarApi, redirecionar, consumirRetorno) {
  const titulo = t('Conta Google', 'Google account');
  if (usaJanelaWindows()) {
    return paginaMais(titulo, [cartao([
      el('p', { texto: t('Entre pelo navegador para vincular ou desvincular sua conta Google.',
        'Sign in through your browser to link or unlink your Google account.') }),
      botaoAcao(t('Gerenciar vínculo no navegador', 'Manage link in browser'), gerenciarGoogleNoWindows),
    ], { classe: 'mais-cartao' })]);
  }
  const indisponivel = t('A entrada com Google está indisponível.', 'Sign-in with Google is unavailable.');
  const resposta = await chamarApi('/api/auth/google').catch((e) => {
    if (e.status === 404) return null;
    throw e;
  });
  if (typeof resposta?.vinculado !== 'boolean') {
    return paginaMais(titulo, [cartao(el('p', { role: 'status', texto: indisponivel }), { classe: 'mais-cartao' })]);
  }

  const retorno = consumirRetorno();
  const status = el('p', { class: 'acesso-status', role: 'status', tabindex: '-1' });
  const erro = el('p', { class: 'campo__erro', role: 'alert' });
  const bloco = cartao([], { classe: 'mais-cartao mais-formulario' });
  const sucessoDoVinculo = t('Conta Google vinculada.', 'Google account linked.');
  const falhaDoVinculo = t('Não foi possível concluir o vínculo. Tente novamente.', 'Could not finish linking your Google account. Try again.');

  function montar(vinculado) {
    const rotulo = vinculado ? t('Desvincular conta Google', 'Unlink Google account') : t('Vincular conta Google', 'Link Google account');
    bloco.replaceChildren(
      el('p', { texto: vinculado
        ? t('Sua conta Google está vinculada e pode ser usada para entrar.', 'Your linked Google account can be used to sign in.')
        : t('Vincule sua conta Google para usá-la na entrada. Você continuará podendo entrar com e-mail e senha.', 'Link your Google account to use it when signing in. You can still sign in with email and password.') }),
      botaoAcao(rotulo, () => confirmar(vinculado, rotulo), { secundario: vinculado }),
      status,
      erro,
    );
  }

  function confirmar(vinculado, rotulo) {
    status.textContent = erro.textContent = '';
    const senha = el('input', { type: 'password', class: 'entrada', name: 'senha', autocomplete: 'current-password', required: '' });
    const falha = el('p', { class: 'campo__erro', role: 'alert' });
    const progresso = el('p', { class: 'acesso-status', role: 'status' });
    const cancelar = el('button', { type: 'button', class: 'acao acao--secundaria', texto: t('Cancelar', 'Cancel'), onclick: fecharModal });
    const confirmarAcao = el('button', { type: 'submit', class: 'acao', texto: rotulo });
    const formulario = el('form', { class: 'mais-formulario' }, [
      el('p', { texto: vinculado
        ? t('Após desvincular, novas entradas com Google serão bloqueadas. Sessões abertas seguem as regras atuais de encerramento e revogação.', 'After unlinking, you can no longer sign in with Google. Open sessions follow the current sign-out and revocation rules.')
        : t('Confirme sua senha atual para continuar no Google.', 'Confirm your current password to continue to Google.') }),
      el('label', { class: 'campo' }, [el('span', { class: 'campo__rotulo', texto: t('Senha atual', 'Current password') }), senha]),
      progresso, falha,
      el('div', { class: 'acoes' }, [cancelar, confirmarAcao]),
    ]);
    const dialogo = modal(rotulo, formulario, { largura: '30rem' });
    formulario.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (confirmarAcao.disabled) return;
      const corpo = { senha: senha.value };
      senha.value = '';
      falha.textContent = '';
      progresso.textContent = vinculado ? t('Desvinculando…', 'Unlinking…') : t('Abrindo o Google…', 'Opening Google…');
      senha.disabled = cancelar.disabled = confirmarAcao.disabled = true;
      dialogo.bloquearFechamento(true);
      try {
        const r = await chamarApi('/api/auth/google', { metodo: vinculado ? 'DELETE' : 'POST', corpo });
        if (!vinculado) return redirecionar(r);
        if (r?.vinculado !== false) throw new Error(t('Não foi possível confirmar o desvínculo.', 'Could not confirm that the account was unlinked.'));
        dialogo.fechar();
        montar(false);
        status.textContent = t('Conta Google desvinculada.', 'Google account unlinked.');
        status.focus();
      } catch (e) {
        falha.textContent = e.message || t('Não foi possível prosseguir.', 'Could not continue.');
      } finally {
        progresso.textContent = '';
        senha.disabled = cancelar.disabled = confirmarAcao.disabled = false;
        dialogo.bloquearFechamento(false);
        if (falha.textContent) senha.focus();
      }
    });
  }

  montar(resposta.vinculado);
  if (retorno === 'vinculado' && resposta.vinculado) status.textContent = sucessoDoVinculo;
  if (retorno === 'erro' || (retorno === 'vinculado' && !resposta.vinculado)) erro.textContent = falhaDoVinculo;
  return paginaMais(titulo, [bloco]);
}

function controleDeIdioma() {
  const erro = el('p', { class: 'campo__erro', role: 'alert' });
  const status = el('p', { class: 'sr-so-leitor', role: 'status' });
  const seletor = seletorIdioma(async (valor, no) => {
    no.disabled = true;
    erro.textContent = '';
    status.textContent = t('Salvando idioma…', 'Saving language…');
    try {
      const { salvarIdiomaDoPerfil } = await import('./app.js');
      await salvarIdiomaDoPerfil(valor);
    } catch (e) {
      no.querySelector(`input[value="${idiomaAtual()}"]`).checked = true;
      erro.textContent = e.message || t('Não foi possível salvar o idioma.', 'Could not save the language.');
      no.disabled = false;
      focarSeletorIdioma(no);
    } finally {
      status.textContent = '';
    }
  }, { rotuloVisivel: t('Idioma do app', 'App language') });
  return el('div', { class: 'cartao mais-idioma' }, [seletor, status, erro]);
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

export async function renderTelegram(chamarApi, { aba, abrirLancamento } = {}) {
  const lancamentos = aba === 'lancamentos';
  const abas = abasDoCanal('Telegram', ROTA_TELEGRAM, lancamentos);
  if (lancamentos) {
    const lista = await renderLancamentosCanal(chamarApi, abrirLancamento, 'telegram');
    return paginaMais('Telegram', [abas, lista]);
  }

  const corpo = el('div', { class: 'lancamento' });
  const status = el('p', { role: 'status' });
  const erro = el('p', { class: 'campo__erro', role: 'alert' });
  const acoes = el('div', { class: 'conferir__acoes' });
  corpo.append(status, acoes, erro);

  function botaoDesvincular() {
    return botaoAcao(t('Desvincular chat', 'Disconnect chat'), async () => {
      await chamarApi('/api/assistente/telegram/vinculo', { metodo: 'DELETE' });
      await carregar();
    }, { secundario: true });
  }

  function botaoPreferenciaIA(iaAtiva) {
    return botaoAcao(iaAtiva ? t('Desativar IA para fotos', 'Turn off AI for photos') : t('Ativar IA para fotos', 'Turn on AI for photos'), async () => {
      await chamarApi('/api/assistente/telegram/ia', { metodo: 'PUT', corpo: { ativa: !iaAtiva } });
      await carregar();
    }, { secundario: true });
  }

  function botaoEstadoDoAssistente(ativo) {
    const botao = botaoAcao(ativo ? t('Pausar assistente', 'Pause assistant') : t('Retomar assistente', 'Resume assistant'), async () => {
      erro.textContent = '';
      try {
        await chamarApi('/api/assistente/telegram/estado', { metodo: 'PUT', corpo: { ativo: !ativo } });
        await carregar();
        acoes.querySelector('[data-telegram-estado]')?.focus();
      } catch {
        erro.textContent = t('Não foi possível atualizar o estado do assistente. Tente novamente.', 'Could not update the assistant status. Try again.');
      }
    }, { secundario: true });
    botao.setAttribute('data-telegram-estado', '');
    return botao;
  }

  async function carregar() {
    const { telegram } = await chamarApi('/api/assistente');
    corpo.replaceChildren(status, acoes, erro);
    acoes.replaceChildren();
    if (telegram?.exigePlus) {
      status.textContent = t('O vínculo com o bot do yFinnance no Telegram está disponível no plano Plus.', 'Connecting the yFinnance Telegram bot requires the Plus plan.');
      if (telegram.vinculado) {
        status.textContent = t('Seu plano atual não inclui o bot do Telegram. Você ainda pode desvincular o chat e consultar o histórico.', 'Your current plan does not include the Telegram bot. You can still disconnect the chat and view its history.');
        acoes.append(botaoDesvincular());
        if (telegram.iaAtiva) acoes.append(botaoPreferenciaIA(true));
      }
      return;
    }
    if (!telegram?.disponivel) {
      status.textContent = t('O bot do Telegram ainda está indisponível.', 'The Telegram bot is currently unavailable.');
      return;
    }
    if (!telegram.vinculado) {
      status.textContent = t('Abra o bot pelo link e toque em Iniciar. O link expira em 5 minutos.', 'Open the bot using the link and tap Start. The link expires in 5 minutes.');
      acoes.append(
        botaoAcao(t('Gerar link de vínculo', 'Create connection link'), async () => {
          const { url } = await chamarApi('/api/assistente/telegram/vincular', { metodo: 'POST' });
          acoes.querySelector('a')?.remove();
          acoes.append(el('a', { href: url, class: 'mais-link', target: '_blank', rel: 'noopener noreferrer',
            texto: t('Abrir o bot no Telegram', 'Open the bot in Telegram') }));
        }),
        botaoAcao(t('Verificar vínculo', 'Check connection'), async () => {
          erro.textContent = '';
          try {
            await carregar();
          } catch {
            erro.textContent = t('Não foi possível verificar o vínculo. Tente novamente.', 'Could not check the connection. Try again.');
          }
        }, { secundario: true }),
      );
      return;
    }
    const assistenteAtivo = telegram.assistenteAtivo;
    status.textContent = assistenteAtivo === false
      ? t('Assistente pausado. O chat continua vinculado e o histórico permanece disponível.', 'Assistant paused. The chat stays connected and its history remains available.')
      : t('Chat vinculado. Envie um comprovante ou descreva um gasto com valor para gerar uma prévia em Lançamentos.', 'Chat connected. Send a receipt or describe an expense with an amount to create a preview in Transactions.');
    acoes.append(
      ...(typeof assistenteAtivo === 'boolean' ? [botaoEstadoDoAssistente(assistenteAtivo)] : []),
      el('a', { href: '#/lancamentos/conferir', class: 'mais-link', texto: t('Abrir prévias', 'Open previews') }),
      botaoDesvincular(),
    );
    const conversa = telegram.conversaIA;
    corpo.append(el('section', { class: 'mais-cartao' }, [
      el('h3', { texto: t('Conversa com IA', 'AI chat') }),
      el('p', { texto: conversa?.disponivel
        ? conversa.autorizada
          ? t('Consultas de gastos com IA autorizadas. Use /start no bot para desativar.', 'AI spending queries are authorized. Use /start in the bot to turn them off.')
          : t('Para consultar gastos, envie /start ao bot e selecione Autorizar chat com IA. A autorização é separada da leitura de fotos.', 'To check your spending, send /start to the bot and select Allow AI chat. This consent is separate from photo reading.')
        : conversa?.autorizada
          ? t('A IA de conversa está indisponível. Use /start no bot para revogar a autorização.', 'AI chat is unavailable. Use /start in the bot to revoke consent.')
          : t('A IA de conversa está indisponível neste momento.', 'AI chat is currently unavailable.') }),
      el('p', { texto: t('Com o assistente ativo no Plus, envie “Quanto gastei esse mês?” para consultar o total no próprio yFinnance.', 'With the assistant active on Plus, ask “How much did I spend this month?” to check your total directly in yFinnance.') }),
    ]));
    if (telegram.iaDisponivel || telegram.iaAtiva) {
      corpo.append(el('p', { texto: telegram.iaAtiva
        ? t('Leitura de fotos pelo OpenRouter ativada.', 'Photo reading through OpenRouter is on.')
        : t('O OCR local lê as fotos. Ao ativar a IA, a foto também pode ser enviada ao OpenRouter.', 'Photos are read locally using OCR. Turning on AI allows images to be sent to OpenRouter.') }));
      corpo.append(botaoPreferenciaIA(telegram.iaAtiva));
    }
  }

  await carregar();
  return paginaMais('Telegram', [abas, cartao(corpo, { titulo: t('Chat do assistente', 'Assistant chat'), classe: 'mais-cartao' })]);
}

function abasDoCanal(rotulo, rota, lancamentos) {
  return el('nav', { class: 'pilulas', 'aria-label': t('Telas do {canal}', '{canal} pages', { canal: rotulo }) }, [
    el('a', { class: 'pilula', href: rota, 'aria-current': lancamentos ? null : 'page', texto: t('Vínculo', 'Connection') }),
    el('a', { class: 'pilula', href: rota + '/lancamentos', 'aria-current': lancamentos ? 'page' : null, texto: t('Lançamentos', 'Transactions') }),
  ]);
}

export async function renderWhatsApp(chamarApi, { aba, abrirLancamento } = {}) {
  const consultar = async () => (await chamarApi('/api/assistente'))?.whatsapp;
  const whatsapp = await consultar();
  if (whatsapp?.exibivel !== true) throw Object.assign(new Error(t('Página indisponível', 'Page unavailable')), { status: 404 });

  const lancamentos = aba === 'lancamentos';
  const abas = abasDoCanal('WhatsApp', ROTA_WHATSAPP, lancamentos);
  if (lancamentos) {
    const lista = await renderLancamentosCanal(chamarApi, abrirLancamento, 'whatsapp');
    return paginaMais('WhatsApp', [abas, lista]);
  }

  const status = el('p', { role: 'status', tabindex: -1 });
  const erro = el('p', { class: 'campo__erro', role: 'alert' });
  const acoes = el('div', { class: 'conferir__acoes' });
  const convite = el('div');
  let ocupado = false;

  function acao(rotulo, executar, mensagem, secundario = false) {
    return botaoAcao(rotulo, async () => {
      if (ocupado) return;
      ocupado = true;
      erro.textContent = '';
      try { await executar(); }
      catch { erro.textContent = mensagem; }
      finally { ocupado = false; }
    }, { secundario });
  }

  function mostrar(atual) {
    acoes.replaceChildren();
    if (atual?.exibivel !== true) {
      convite.replaceChildren();
      status.textContent = t('O WhatsApp está indisponível.', 'WhatsApp is currently unavailable.');
      return;
    }
    if (atual.exigePlus === true) {
      convite.replaceChildren();
      status.textContent = t('O vínculo com o WhatsApp está disponível no plano Plus.', 'Connecting WhatsApp requires the Plus plan.');
    } else if (atual.vinculado === true && atual.disponivel === true) {
      convite.replaceChildren();
      status.textContent = t('Chat vinculado. Envie um texto, uma foto ou um PDF e confira a prévia em Lançamentos.', 'Chat connected. Send a text, photo, or PDF and review the preview in Transactions.');
      acoes.append(el('a', { href: '#/lancamentos/conferir', class: 'mais-link', texto: t('Abrir prévias', 'Open previews') }));
    } else if (atual.disponivel === true) {
      status.textContent = t('Gere o link e envie a mensagem que o WhatsApp abrir com o convite. O link expira em 5 minutos.', 'Create the link and send the invite message that WhatsApp opens. The link expires in 5 minutes.');
      acoes.append(
        acao(t('Gerar link de vínculo', 'Create connection link'), async () => {
          convite.replaceChildren();
          const { url } = await chamarApi('/api/assistente/whatsapp/vincular', { metodo: 'POST' });
          const link = el('a', { href: url, class: 'mais-link', target: '_blank', rel: 'noopener noreferrer',
            texto: t('Abrir no WhatsApp', 'Open in WhatsApp') });
          convite.append(link);
          link.focus();
        }, t('Não foi possível gerar o link. Tente novamente.', 'Could not create the link. Try again.')),
        acao(t('Verificar vínculo', 'Check connection'), async () => {
          const resultado = await consultar();
          mostrar(resultado);
          if (resultado?.exibivel && resultado.disponivel && !resultado.vinculado) {
            status.textContent = t('O vínculo ainda não foi confirmado. Envie o convite no WhatsApp e verifique novamente.', 'The connection is pending. Send the invite in WhatsApp and check again.');
          }
          status.focus();
        }, t('Não foi possível verificar o vínculo. Tente novamente.', 'Could not check the connection. Try again.'), true),
      );
    } else {
      convite.replaceChildren();
      status.textContent = t('O WhatsApp está indisponível.', 'WhatsApp is currently unavailable.');
    }
    if (atual.vinculado === true) {
      acoes.append(acao(t('Desvincular chat', 'Disconnect chat'), async () => {
        await chamarApi('/api/assistente/whatsapp/vinculo', { metodo: 'DELETE' });
        mostrar({ ...atual, vinculado: false });
        status.textContent = t('Chat desvinculado. Você ainda pode consultar o histórico.', 'Chat disconnected. You can still view its history.');
        status.focus();
      }, t('Não foi possível desvincular o chat. Tente novamente.', 'Could not disconnect the chat. Try again.'), true));
    }
  }

  mostrar(whatsapp);
  const corpo = el('div', { class: 'lancamento' }, [status, acoes, convite, erro]);
  return paginaMais('WhatsApp', [abas, cartao(corpo, { titulo: t('Chat do assistente', 'Assistant chat'), classe: 'mais-cartao' })]);
}

const temas = {
  claro: [['Claro', 'Light'], ['Fundo claro o tempo todo.', 'Always use a light background.']],
  escuro: [['Escuro', 'Dark'], ['Fundo escuro o tempo todo.', 'Always use a dark background.']],
  sistema: [['Seguir o sistema', 'Use system settings'], ['Use o tema do seu dispositivo.', 'Follow your device’s appearance.']],
};

export function renderAparencia(atual, aoMudar) {
  return paginaMais(t('Aparência', 'Appearance'), cartao(el('fieldset', { class: 'mais-temas' }, [
    el('legend', { texto: t('Tema do app', 'App theme') }),
    ...TEMAS.map((valor) => {
      const [rotulo, detalhe] = temas[valor].map(([pt, en]) => t(pt, en));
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

const CICLOS_ASSINATURA = ['month-1', 'month-3', 'month-6', 'year-1'];
const NIVEIS_ASSINATURA = { basico: 'Básico', plus: 'Plus' };
const recursosAssinatura = () => [
  [t('Contas e cartões', 'Accounts and cards'), 'cartao'],
  [t('Lançamentos no app', 'Transactions in the app'), 'extrato'],
  [t('Faturas', 'Card bills'), 'faturas'],
  [t('Relatórios', 'Reports'), 'fluxo'],
  [t('Lançamentos pelo bot no Telegram', 'Transactions via the Telegram bot'), 'entrada', true],
];

function moedaDaAssinatura(centavos, codigo) {
  return moeda(centavos, codigo, { unidadeMenor: true });
}

function chaveDoCiclo({ intervalo, intervalo_total }) {
  return `${intervalo}-${intervalo_total}`;
}

function valorDaAssinatura(p) {
  if (!Number.isSafeInteger(p.centavos) || !p.moeda) return '';
  const frequencia = periodoDeCobranca(p.intervalo, p.intervalo_total);
  return frequencia ? moedaDaAssinatura(p.centavos, p.moeda) + ' ' + frequencia : '';
}

function matrizDaAssinatura(niveis) {
  return el('table', { class: 'mais-assinatura__matriz' }, [
    el('colgroup', {}, [el('col'), ...niveis.map(({ nivel }) => el('col', { class: `mais-assinatura__coluna--${nivel}` }))]),
    el('thead', {}, el('tr', {}, [
      el('th', { scope: 'col', texto: t('Recursos', 'Features') }),
      ...niveis.map(({ nivel, nome }) => el('th', { scope: 'col', dados: { nivel }, texto: nome })),
    ])),
    el('tbody', {}, recursosAssinatura().map(([texto, simbolo, exclusivo]) =>
      el('tr', { class: exclusivo ? 'mais-assinatura__exclusivo' : null }, [
        el('th', { scope: 'row' }, [
          el('span', { class: 'mais-assinatura__recurso' }, [icone(simbolo, { tamanho: 17 }), texto]),
        ]),
        ...niveis.map(({ nivel }) => {
          const incluso = !exclusivo || nivel === 'plus';
          return el('td', { dados: { nivel } }, [
            el('span', { class: 'sr-so-leitor', texto: incluso ? t('Incluído', 'Included') : t('Indisponível', 'Unavailable') }),
            el('span', {
              class: incluso ? 'mais-assinatura__check' : 'mais-assinatura__ausente', 'aria-hidden': 'true',
            }, incluso ? icone('reconciliacao', { tamanho: 16 }) : '—'),
          ]);
        }),
      ]))),
  ]);
}

export const AVISO_FIM_DO_TESTE = [
  'Adicione um meio de pagamento antes do fim do teste. Sem ele, a assinatura será cancelada ao fim do teste.',
  'Add a payment method before your trial ends. Without one, your subscription will be canceled when the trial ends.',
];

function compararAssinaturas({ oferta, podeAderir, pendente, iniciar, troca, trocar }) {
  const precos = oferta?.planos ?? (oferta?.plano ? [oferta.plano] : []);
  if (!precos.length) return el('p', { role: 'status', texto: t('Os planos estão indisponíveis no momento.', 'Plans are currently unavailable.') });

  const ciclos = new Map();
  for (const chave of CICLOS_ASSINATURA) {
    const preco = precos.find(p => chaveDoCiclo(p) === chave);
    if (preco) ciclos.set(chave, nomeDoCiclo(preco.intervalo, preco.intervalo_total));
  }
  for (const p of precos) {
    const chave = chaveDoCiclo(p);
    if (!ciclos.has(chave)) ciclos.set(chave, p.nome);
  }
  const precoAtual = precos.find(preco => preco.id === troca?.preco_atual);
  const elegiveis = new Set(troca?.precos ?? []);
  const iniciando = podeAderir && !pendente;
  let ciclo = precoAtual ? chaveDoCiclo(precoAtual) : ciclos.keys().next().value;
  const seletor = el('fieldset', { class: 'mais-assinatura__ciclos' }, el('legend', { class: 'sr-so-leitor', texto: t('Ciclo de cobrança', 'Billing cycle') }));
  const resumo = el('p', { class: 'sr-so-leitor', role: 'status', 'aria-atomic': 'true' });
  const erro = el('p', { class: 'mais-assinatura__estado mais-assinatura__estado--escolha', role: 'alert' });
  const niveis = Object.entries(NIVEIS_ASSINATURA).map(([nivel, nome]) => ({
    nivel, nome: nomePlano(nivel, nome), precos: precos.filter(p => (p.nivel ?? 'basico') === nivel),
  })).filter(item => item.precos.length);
  const anualMaisEconomico = niveis.every(({ precos }) => {
    const anual = precos.find(p => chaveDoCiclo(p) === 'year-1');
    return precos.length > 1 && anual?.economia_centavos > 0
      && Number.isFinite(anual.mensal_equivalente_centavos)
      && precos.every(p => p === anual || (p.moeda === anual.moeda
        && p.mensal_equivalente_centavos > anual.mensal_equivalente_centavos));
  });

  const colunas = niveis.map(({ nivel, nome, precos: precosDoNivel }) => {
    const numero = el('strong', { class: 'mais-assinatura__numero' });
    const unidade = el('span', { class: 'mais-assinatura__unidade' });
    const renovacao = el('p', { class: 'mais-assinatura__renovacao' });
    const economia = el('p', { class: 'mais-assinatura__economia' });
    let preco;
    const disponivel = () => Boolean(preco && (iniciando || elegiveis.has(preco.id)));
    const escolher = t('Escolher {nome}', 'Choose {nome}', { nome });
    const alterar = t('Trocar para {nome}', 'Switch to {nome}', { nome });
    const acao = iniciando || troca ? botaoAcao(iniciando ? escolher : alterar, async () => {
      if (!disponivel()) return;
      seletor.disabled = true;
      for (const coluna of colunas) if (coluna.acao) coluna.acao.disabled = true;
      erro.textContent = '';
      try {
        if (iniciando) await iniciar(preco.id, oferta.mercado);
        else await trocar(preco.id);
      } catch (e) {
        erro.textContent = e.message;
        if (document.activeElement === document.body) requestAnimationFrame(() => acao.focus());
      } finally {
        seletor.disabled = false;
        for (const coluna of colunas) if (coluna.acao) coluna.acao.disabled = !coluna.disponivel();
      }
    }, { secundario: nivel === 'basico' }) : null;
    if (acao) acao.className += ' mais-assinatura__escolher';
    const atualizar = () => {
      preco = precosDoNivel.find(p => chaveDoCiclo(p) === ciclo);
      const total = preco ? valorDaAssinatura(preco) : '';
      const mensal = Number.isFinite(preco?.mensal_equivalente_centavos);
      numero.textContent = total ? moedaDaAssinatura(mensal ? preco.mensal_equivalente_centavos : preco.centavos, preco.moeda) : '—';
      unidade.textContent = mensal ? t('/mês', '/month') : '';
      renovacao.textContent = total || t('Indisponível neste ciclo', 'Unavailable for this billing cycle');
      economia.textContent = preco?.economia_centavos > 0
        ? t('Economize {valor}', 'Save {valor}', { valor: moedaDaAssinatura(preco.economia_centavos, preco.moeda) }) : '';
      if (acao) {
        const atual = preco && preco.id === troca?.preco_atual;
        const rotulo = atual ? t('Seu plano atual', 'Your current plan') : iniciando ? escolher : alterar;
        acao.disabled = !disponivel();
        acao.textContent = rotulo;
        acao.setAttribute('aria-label', t('{acao}, ciclo {ciclo}', '{acao}, {ciclo} billing',
          { acao: rotulo, ciclo: ciclos.get(ciclo).toLowerCase() }));
      }
      return `${nome}. ${renovacao.textContent}. ${economia.textContent}`;
    };
    return {
      acao, atualizar, disponivel,
      elemento: el('section', { class: `mais-assinatura__plano mais-assinatura__plano--${nivel}` }, [
        el('h3', { texto: nome }),
        el('p', { class: 'mais-assinatura__preco' }, [numero, unidade]),
        renovacao, economia, acao,
      ]),
    };
  });

  for (const [valor, rotulo] of ciclos) {
    const economiaAnual = valor === 'year-1' && anualMaisEconomico;
    const descricao = economiaAnual ? 'assinatura-ciclo-maior-economia' : null;
    seletor.append(el('label', { class: 'mais-assinatura__ciclo' }, [
      el('input', {
        class: 'sr-so-leitor', type: 'radio', name: 'ciclo-assinatura', value: valor, checked: valor === ciclo,
        'aria-label': economiaAnual ? rotulo : null, 'aria-describedby': descricao,
        onchange: () => {
          ciclo = valor;
          resumo.textContent = colunas.map(coluna => coluna.atualizar()).join(' ');
          erro.textContent = '';
        },
      }),
      el('span', {}, [rotulo, economiaAnual
        ? el('small', { id: descricao, texto: t('Maior economia', 'Best value') })
        : null]),
    ]));
  }
  colunas.forEach(coluna => coluna.atualizar());

  const dias = oferta?.dias_de_teste;
  const nota = troca
    ? t('Confira o valor e a data da troca no Stripe antes de confirmar.', 'Review the price and effective date on Stripe before confirming.')
    : oferta?.teste
      ? t('Os preços de homologação são de teste.', 'These are test prices.')
      : podeAderir
      ? t('Você pode aderir ao plano com sua conta atual.', 'You can subscribe with your current account.')
        + (dias === 1 ? t(' O teste grátis dura 1 dia.', ' The free trial lasts 1 day.') : dias > 1
          ? t(' O teste grátis dura {dias} dias.', ' The free trial lasts {dias} days.', { dias: inteiro(dias) }) : '')
        + (dias > 0 ? ' ' + t(...AVISO_FIM_DO_TESTE) : '')
      : t('Preços para novas adesões.', 'Prices for new subscriptions.');
  return el('section', {
    class: 'mais-assinatura__comparacao', 'aria-labelledby': 'assinatura-comparar',
    dados: { planos: niveis.length },
  }, [
    el('header', { class: 'mais-assinatura__topo' }, [
      el('div', {}, [
        el('h2', { id: 'assinatura-comparar', texto: t('Compare os planos', 'Compare plans') }),
        el('p', { texto: nota }),
      ]),
      ciclos.size > 1 ? seletor : null,
    ]),
    resumo,
    el('div', { class: 'mais-assinatura__planos' }, [
      ciclos.size > 1 && precos.some(p => p.economia_centavos > 0)
        ? el('p', { class: 'mais-assinatura__referencia', texto: t('Economia por renovação em relação à cobrança mensal.', 'Savings per renewal compared with monthly billing.') })
        : null,
      ...colunas.map(coluna => coluna.elemento),
    ]),
    erro, matrizDaAssinatura(niveis),
  ]);
}

export async function renderMinhaAssinatura(api, bloqueio) {
  const destaque = el('div', { class: 'mais-assinatura', 'data-cifras-estaticas': '' });
  const pagina = paginaMais(t('Minha assinatura do yFinnance', 'My yFinnance subscription'), destaque, bloqueio?.mensagem);
  const avisoEstado = el('p', { role: 'status', class: 'mais-assinatura__estado' });
  const aoVoltar = new URLSearchParams(location.search).get('adesao') === '1';

  async function abrirPortal() {
    const { url } = await api('/api/cobranca/portal', { metodo: 'POST' });
    const portal = URL.parse(url);
    if (portal?.origin !== 'https://billing.stripe.com') throw new Error(t('O portal de cobrança não enviou um endereço válido.', 'The billing portal did not return a valid address.'));
    location.assign(portal.href);
  }

  async function trocar(preco) {
    const { url } = await api('/api/cobranca/trocar-plano', { metodo: 'POST', corpo: { plano: preco } });
    const portal = URL.parse(url);
    if (portal?.origin !== 'https://billing.stripe.com') throw new Error(t('O Stripe não retornou um endereço válido para trocar de plano.', 'Stripe did not return a valid URL to switch plans.'));
    location.assign(portal.href);
  }

  async function iniciar(preco, mercado) {
    const { url } = await api('/api/cobranca/adesao', {
      metodo: 'POST', corpo: { plano: preco, ...(mercado === 'US' ? { mercado } : {}) },
    });
    const checkout = URL.parse(url);
    if (checkout?.origin !== 'https://checkout.stripe.com') throw new Error(t('O Stripe não retornou um endereço de Checkout válido.', 'Stripe did not return a valid Checkout address.'));
    location.assign(checkout.href);
  }

  async function carregar(mercado, seletor) {
    const comparacaoAnterior = seletor && destaque.querySelector('.mais-assinatura__comparacao');
    if (comparacaoAnterior) comparacaoAnterior.inert = true;
    const contrato = (texto, comPortal = true) => el('section', { class: 'mais-assinatura__contrato' }, [
      el('div', { class: 'mais-assinatura__contrato-texto' }, [
        el('span', { class: 'mais-assinatura__contrato-icone' }, icone('cartao', { tamanho: 21 })),
        el('div', {}, [
          el('h2', { texto: t('Assinatura atual', 'Current subscription') }),
          el('p', { texto }),
        ]),
      ]),
      comPortal ? botaoAcao(t('Abrir portal de cobrança', 'Open billing portal'), abrirPortal, { secundario: true }) : null,
    ]);
    try {
      const { atual, atual_indisponivel: indisponivel, oferta, pode_aderir: podeAderir, pendente, troca } =
        await api('/api/cobranca/minha-assinatura' + (mercado ? '?mercado=' + mercado : ''));
      const atualCard = atual ? contrato([
        atual.teste ? t('Modo de teste', 'Test mode') : nomePlano(atual.plano, NIVEIS_ASSINATURA[atual.plano]),
        valorDaAssinatura(atual), t('Gerencie pagamentos e faturas.', 'Manage payments and invoices.'),
      ].filter(Boolean).join('. '))
        : indisponivel ? contrato(t('Não foi possível consultar o estado da assinatura no Stripe.', 'Could not check your subscription status on Stripe.'))
          : contrato(t('Nenhuma assinatura Stripe está vinculada à conta.', 'This account has no Stripe subscription.'), false);
      const retomar = () => iniciar(pendente.preco, pendente.mercado);
      const encerrar = async () => {
        avisoEstado.textContent = '';
        try {
          await api('/api/cobranca/adesao/encerrar', { metodo: 'POST' });
          await carregar();
          if (destaque.isConnected) destaque.querySelector('.mais-assinatura__ciclo input:checked')?.focus();
        } catch (e) { avisoEstado.textContent = e.message; }
      };
      const emAberto = pendente?.estado === 'open';
      const andamento = emAberto || pendente?.estado === 'complete' ? el('section', { class: 'mais-assinatura__andamento' }, [
        el('h2', { texto: emAberto ? t('Checkout em andamento', 'Checkout in progress') : t('Confirmação da adesão', 'Subscription confirmation') }),
        el('p', { texto: emAberto
          ? t('Retome o Checkout ou encerre a tentativa para escolher outro plano.', 'Resume Checkout or end this attempt to choose another plan.')
          : t('Consulte a confirmação do Stripe para esta conta.', 'Check Stripe’s confirmation for this account.') }),
        el('div', { class: 'mais-assinatura__andamento-acoes' }, [
          emAberto ? botaoAcao(t('Retomar Checkout', 'Resume Checkout'), retomar) : botaoAcao(t('Verificar adesão', 'Check subscription'), verificar),
          emAberto ? botaoAcao(t('Encerrar Checkout', 'End Checkout'), encerrar, { secundario: true }) : null,
        ]),
      ]) : null;
      avisoEstado.textContent = '';
      destaque.replaceChildren(...[andamento, avisoEstado,
        podeAderir && !pendente ? seletorDeMercado(oferta, carregar) : null,
        compararAssinaturas({ oferta, podeAderir, pendente, iniciar, troca, trocar }), atualCard,
      ].filter(Boolean));
      if (seletor) destaque.querySelector('select[name="mercado"]')?.focus();
    } catch (e) {
      if (seletor) {
        seletor.value = mercado === 'US' ? 'BR' : 'US';
        if (comparacaoAnterior) comparacaoAnterior.inert = false;
        avisoEstado.textContent = e.message;
        return;
      }
      destaque.replaceChildren(
        el('p', { role: 'status', texto: t('Não foi possível carregar sua assinatura e os planos.', 'Could not load your subscription and plans.') }),
        botaoAcao(t('Tentar novamente', 'Try again'), carregar, { secundario: true }),
        contrato(t('Gerencie pagamentos, faturas e cancelamento.', 'Manage payments, invoices, and cancellation.')));
    }
  }

  async function verificar() {
    try {
      const { concluida } = await api('/api/cobranca/adesao/concluir', { metodo: 'POST' });
      avisoEstado.textContent = concluida ? t('Adesão confirmada. Seus dados seguem nesta conta.', 'Subscription confirmed. Your data stays in this account.') : t('A adesão ainda aguarda confirmação no Stripe.', 'Stripe has yet to confirm the subscription.');
      if (concluida) await carregar();
    } catch (e) { avisoEstado.textContent = e.message; }
  }

  await carregar();
  if (aoVoltar) {
    const url = new URL(location.href);
    url.searchParams.delete('adesao');
    history.replaceState(history.state, '', url);
    await verificar();
  }
  return pagina;
}

function baixarExportacao(dados) {
  if (dados?.formato !== 'financas-export-v1' || !dados.dados || !dados.tabelas) {
    throw new Error(t('A exportação chegou incompleta. Tente de novo.', 'The export was incomplete. Try again.'));
  }
  const blob = new Blob([JSON.stringify(dados, null, 2) + '\n'], { type: 'application/json;charset=utf-8' });
  baixarArquivo('yfinnance-meus-dados.json', blob);
}

const FRASE = 'APAGAR MINHA CONTA';
const efeito = () => t('Excluir a conta apaga seus dados e cancela sua assinatura. A exclusão é definitiva.', 'Deleting your account permanently erases your data and cancels your subscription.');
let exclusaoEmCurso = false;

function abrirExclusao(api, tenant, aoExcluir, protocolo = null) {
  const id = 'mais-confirmar-exclusao';
  const fraseDaTela = t(FRASE, 'DELETE MY ACCOUNT');
  const entrada = el('input', {
    name: 'confirmacao', class: 'entrada', type: 'text', autocomplete: 'off',
    autocapitalize: 'off', spellcheck: 'false',
  });
  const erro = el('p', { class: 'campo__erro', role: 'alert' });
  const andamento = el('p', { class: 'texto-suave', role: 'status' });
  const excluir = el('button', {
    type: 'submit', form: id, class: 'acao', texto: t('Excluir definitivamente', 'Delete permanently'), disabled: true,
  });
  const cancelar = el('button', { type: 'button', class: 'acao acao--secundaria', texto: t('Cancelar', 'Cancel'), onclick: fecharModal });
  const conferir = () => { excluir.disabled = exclusaoEmCurso || entrada.value !== fraseDaTela; };
  entrada.addEventListener('input', conferir);
  const formulario = el('form', { id, class: 'mais-formulario', onsubmit: async (e) => {
    e.preventDefault();
    if (exclusaoEmCurso || entrada.value !== fraseDaTela) return;
    exclusaoEmCurso = true;
    conferir();
    entrada.readOnly = true;
    cancelar.disabled = true;
    janela.bloquearFechamento(true);
    erro.textContent = '';
    andamento.textContent = t('Excluindo sua conta. Aguarde a confirmação.', 'Deleting your account. Wait for confirmation.');
    excluir.setAttribute('aria-busy', 'true');
    try {
      const r = await api('/api/assinante', { metodo: 'DELETE', corpo: { confirmacao: FRASE, tenant,
        ...(protocolo ? { protocolo } : {}) } });
      if (!r?.excluido || !r.dados_apagados || !r.registro_apagado || r.tenant !== tenant) throw new Error();
      fecharModal();
      aoExcluir(paginaMais(t('Conta excluída', 'Account deleted'), cartao(
        el('p', { texto: t('Seus dados foram apagados. Sua assinatura foi cancelada.', 'Your data was deleted and your subscription was canceled.') }), { classe: 'mais-cartao' },
      )));
    } catch (falha) {
      const incerta = !falha.status || falha.status >= 500;
      const conferirAcesso = t('Recarregue a página para conferir o acesso à sua conta antes de tentar de novo.', 'Reload the page to check your account access before trying again.');
      const mensagem = incerta
        ? `${falha.status ? falha.message : t('Não foi possível confirmar a exclusão.', 'Could not confirm deletion.')} ${conferirAcesso}`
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
    el('p', { texto: efeito() }),
    el('label', { class: 'campo' }, [el('span', { class: 'campo__rotulo', texto: t('Digite {frase} para confirmar', 'Type {frase} to confirm', { frase: fraseDaTela }) }), entrada]),
    andamento,
    erro,
  ]);
  const janela = modal(t('Excluir sua conta', 'Delete your account'), formulario, { acoes: [cancelar, excluir] });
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
      const titulo = tipo === 'exportar' ? t('Cópia dos seus dados', 'Copy of your data') : t('Exclusão da sua conta', 'Account deletion');
      if (pedido) {
        const autorizado = ['autorizada', 'concluida'].includes(pedido.estado);
        const acao = autorizado ? (tipo === 'exportar'
          ? botaoAcao(t('Baixar cópia autorizada', 'Download approved copy'), async () => baixarExportacao(await api('/api/direitos/exportar', { query: { protocolo: pedido.protocolo } })))
          : botaoAcao(t('Excluir conta autorizada', 'Delete account'), () => abrirExclusao(api, tenant, aoExcluir, pedido.protocolo)))
          : botaoAcao(t('Atualizar andamento', 'Refresh status'), atualizarPedidos, { secundario: true });
        return cartao([
          el('p', { texto: t('Protocolo: {id}', 'Request ID: {id}', { id: pedido.protocolo }) }),
          el('p', { role: 'status', texto: autorizado ? t('Solicitação autorizada para esta sessão.', 'This request has been approved for this session.') : t('Solicitação registrada. Aguarde a análise do operador e acompanhe por aqui.', 'Your request was submitted. Check here for updates after support reviews it.') }),
          acao,
        ], { titulo, classe: 'mais-cartao' });
      }
      if (tipo === 'exportar' && !direitos.exportacao_disponivel) {
        return cartao(el('p', { texto: t('O prazo de retenção para baixar os dados terminou.', 'The data download retention period has ended.') }), { titulo });
      }
      return blocoDeAcao(titulo,
        t('O pedido usa sua sessão autenticada. Nenhum documento ou dado financeiro precisa ser enviado aqui.', 'Submit the request while signed in. No documents or financial details are required.'),
        tipo === 'exportar' ? t('Solicitar uma cópia', 'Request a copy') : t('Solicitar exclusão', 'Request account deletion'), async () => {
          await api('/api/direitos/solicitacoes', { metodo: 'POST', corpo: { tipo } });
          await atualizarPedidos();
        });
    });
    const recusadas = direitos.solicitacoes.filter(p => p.estado === 'recusada');
    raiz = paginaMais(t('Meus dados', 'My data'), [
      el('p', { texto: t('Sua conta está em revisão de segurança. O acesso financeiro continua bloqueado. Registre seu pedido e acompanhe a resposta nesta mesma sessão.', 'Your account is under security review, so financial features are locked. Submit your request and check the response during this session.') }),
      ...cartoes,
      ...recusadas.map(p => el('p', { role: 'status', texto: t('Protocolo {id}: solicitação não autorizada pelo operador. Você pode registrar um novo pedido.',
        'Support declined request {id}. You can submit a new request.', { id: p.protocolo }) })),
    ]);
    return raiz;
  }
  const exportar = blocoDeAcao(
    t('Baixar uma cópia', 'Download a copy'), t('Leve seus lançamentos e outros dados em um arquivo JSON.', 'Get your transactions and other data in a JSON file.'),
    t('Baixar meus dados', 'Download my data'), async () => {
      const dados = tenant ? await api('/api/direitos/exportar') : await api('/api/exportar', { metodo: 'POST' });
      baixarExportacao(dados);
    },
  );
  const encerrar = cartao([
    el('p', { texto: efeito() }),
    tenant ? el('button', { type: 'button', class: 'acao acao--secundaria', texto: t('Excluir minha conta', 'Delete my account'), onclick: () => {
      if (exclusaoEmCurso) aviso(t('Seu pedido de exclusão está em andamento.', 'Your account deletion request is in progress.'), 'atencao');
      else abrirExclusao(api, tenant, aoExcluir);
    } }) : el('p', { class: 'texto-suave', texto: t('A exclusão pelo app está disponível na sua conta com assinatura.', 'In-app account deletion is available for subscription accounts.') }),
  ], { titulo: t('Excluir conta', 'Delete account'), classe: 'mais-cartao mais-cartao--excluir' });
  return paginaMais(t('Meus dados', 'My data'), [
    direitos.exportacao_disponivel ? exportar : el('p', { texto: t('O prazo de retenção para baixar os dados terminou.', 'The data download retention period has ended.') }),
    encerrar,
    bloqueio ? el('a', { class: 'mais-link', href: '#/minha-assinatura', texto: t('Ir para minha assinatura', 'Go to my subscription') }) : null,
  ], bloqueio?.mensagem);
}

export function renderSair(sair, abrirConta) {
  return paginaMais(t('Sair', 'Sign out'), [
    blocoDeAcao(t('Encerrar sessão', 'End session'), t('Você pode entrar de novo a qualquer momento.', 'You can sign in again at any time.'), t('Sair da minha conta', 'Sign out of my account'), sair),
    abrirConta ? el('button', { type: 'button', class: 'acao acao--secundaria', texto: t('Senha e sessões', 'Password and sessions'), onclick: abrirConta }) : null,
  ]);
}
