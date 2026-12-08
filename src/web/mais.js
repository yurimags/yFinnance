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
  const abrir = linkDoTelegram(assistente, { class: 'mais-link', texto: 'Configurar Telegram' });
  if (!abrir) return null;
  return cartao([
    el('strong', { texto: 'Comprovantes pelo Telegram' }),
    abrir,
  ], { classe });
}

export function linkDoWhatsApp(assistente, atributos = {}) {
  const { exibivel, disponivel, exigePlus } = assistente?.whatsapp ?? {};
  return exibivel === true && disponivel === true && exigePlus !== true
    ? el('a', { ...atributos, href: ROTA_WHATSAPP }) : null;
}

export function conviteDoWhatsApp(assistente, { classe = 'resumo__convite' } = {}) {
  const abrir = linkDoWhatsApp(assistente, { class: 'mais-link', texto: 'Configurar WhatsApp' });
  if (!abrir) return null;
  return cartao([el('strong', { texto: 'Comprovantes pelo WhatsApp' }), abrir], { classe });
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
  ['telegram', 'entrada', 'Telegram', 'Consulte o histórico e gerencie o vínculo.'],
  ['atendimento', 'entrada', 'Atendimento', 'Abra uma conversa com a equipe do yFinnance.'],
];

const assinatura = ['minha-assinatura', 'cartao', 'Minha assinatura do yFinnance', 'Gerencie pagamentos e faturas.'];
const dados = ['meus-dados', 'arquivo', 'Meus dados', 'Baixe seus dados ou exclua sua conta.'];
const preferencias = [
  dados,
  ['aparencia', 'paleta', 'Aparência', 'Escolha como você quer ver o app.'],
];
const saida = ['sair', 'sair', 'Sair', 'Encerre a sessão neste navegador.'];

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

export function renderMais(bloqueio, chamarApi) {
  const grupos = bloqueio
    ? [[assinatura, ['meus-dados', 'arquivo', 'Meus dados', 'Veja as opções para baixar seus dados.'], saida]]
    : [[...ORGANIZACAO_PERFIL, assinatura], [...preferencias, saida]];
  const titulos = bloqueio ? ['Sua assinatura'] : TITULOS_DOS_GRUPOS;
  const listas = grupos.map(itens => el('ul', { class: 'cartao mais-lista' }, itens.map(entradaDoPerfil)));
  if (!bloqueio && chamarApi) {
    const itemDaAssinatura = listas[0].lastChild;
    chamarApi('/api/assistente').then(assistente => {
      if (assistente?.whatsapp?.exibivel === true) {
        listas[0].insertBefore(entradaDoPerfil(['whatsapp', 'entrada', 'WhatsApp', 'Consulte o histórico e gerencie o vínculo.']), itemDaAssinatura);
      }
    }).catch(() => {});
  }
  return paginaMais('Perfil', [
    cartaoDoPerfil(),
    el('nav', { class: 'mais-grade', 'aria-label': 'Configurações do Perfil' }, listas.map((lista, i) =>
      el('section', { class: 'mais-grupo' }, [el('h2', { class: 'mais-grupo__titulo', texto: titulos[i] }), lista]))),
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
    return botaoAcao('Desvincular chat', async () => {
      await chamarApi('/api/assistente/telegram/vinculo', { metodo: 'DELETE' });
      await carregar();
    }, { secundario: true });
  }

  function botaoPreferenciaIA(iaAtiva) {
    return botaoAcao(iaAtiva ? 'Desativar IA' : 'Ativar IA', async () => {
      await chamarApi('/api/assistente/telegram/ia', { metodo: 'PUT', corpo: { ativa: !iaAtiva } });
      await carregar();
    }, { secundario: true });
  }

  async function carregar() {
    const { telegram } = await chamarApi('/api/assistente');
    corpo.replaceChildren(status, acoes, erro);
    acoes.replaceChildren();
    if (telegram?.exigePlus) {
      status.textContent = 'O vínculo com o bot do yFinnance no Telegram está disponível no plano Plus.';
      if (telegram.vinculado) {
        status.textContent = 'Seu plano atual não inclui o bot do Telegram. Você ainda pode desvincular o chat e consultar o histórico.';
        acoes.append(botaoDesvincular());
        if (telegram.iaAtiva) acoes.append(botaoPreferenciaIA(true));
      }
      return;
    }
    if (!telegram?.disponivel) {
      status.textContent = 'O bot do Telegram ainda está indisponível.';
      return;
    }
    if (!telegram.vinculado) {
      status.textContent = 'Abra o bot pelo link e toque em Iniciar. O link expira em 5 minutos.';
      acoes.append(
        botaoAcao('Gerar link de vínculo', async () => {
          const { url } = await chamarApi('/api/assistente/telegram/vincular', { metodo: 'POST' });
          acoes.querySelector('a')?.remove();
          acoes.append(el('a', { href: url, class: 'mais-link', target: '_blank', rel: 'noopener noreferrer',
            texto: 'Abrir o bot no Telegram' }));
        }),
        botaoAcao('Verificar vínculo', async () => {
          erro.textContent = '';
          try {
            await carregar();
          } catch {
            erro.textContent = 'Não foi possível verificar o vínculo. Tente novamente.';
          }
        }, { secundario: true }),
      );
      return;
    }
    status.textContent = 'Chat vinculado. Envie um texto, uma foto ou um PDF e confira a prévia em Lançamentos.';
    acoes.append(
      el('a', { href: '#/lancamentos/conferir', class: 'mais-link', texto: 'Abrir prévias' }),
      botaoDesvincular(),
    );
    if (telegram.iaDisponivel) {
      corpo.append(el('p', { texto: telegram.iaAtiva
        ? 'Leitura de fotos pelo OpenRouter ativada.'
        : 'O OCR local lê as fotos. Ao ativar a IA, a foto também pode ser enviada ao OpenRouter.' }));
      corpo.append(botaoPreferenciaIA(telegram.iaAtiva));
    }
  }

  await carregar();
  return paginaMais('Telegram', [abas, cartao(corpo, { titulo: 'Chat do assistente', classe: 'mais-cartao' })]);
}

function abasDoCanal(rotulo, rota, lancamentos) {
  return el('nav', { class: 'pilulas', 'aria-label': 'Telas do ' + rotulo }, [
    el('a', { class: 'pilula', href: rota, 'aria-current': lancamentos ? null : 'page', texto: 'Vínculo' }),
    el('a', { class: 'pilula', href: rota + '/lancamentos', 'aria-current': lancamentos ? 'page' : null, texto: 'Lançamentos' }),
  ]);
}

export async function renderWhatsApp(chamarApi, { aba, abrirLancamento } = {}) {
  const consultar = async () => (await chamarApi('/api/assistente'))?.whatsapp;
  const whatsapp = await consultar();
  if (whatsapp?.exibivel !== true) throw Object.assign(new Error('Página indisponível'), { status: 404 });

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
      status.textContent = 'O WhatsApp está indisponível.';
      return;
    }
    if (atual.exigePlus === true) {
      convite.replaceChildren();
      status.textContent = 'O vínculo com o WhatsApp está disponível no plano Plus.';
    } else if (atual.vinculado === true && atual.disponivel === true) {
      convite.replaceChildren();
      status.textContent = 'Chat vinculado. Envie um texto, uma foto ou um PDF e confira a prévia em Lançamentos.';
      acoes.append(el('a', { href: '#/lancamentos/conferir', class: 'mais-link', texto: 'Abrir prévias' }));
    } else if (atual.disponivel === true) {
      status.textContent = 'Gere o link e envie a mensagem que o WhatsApp abrir com o convite. O link expira em 5 minutos.';
      acoes.append(
        acao('Gerar link de vínculo', async () => {
          convite.replaceChildren();
          const { url } = await chamarApi('/api/assistente/whatsapp/vincular', { metodo: 'POST' });
          const link = el('a', { href: url, class: 'mais-link', target: '_blank', rel: 'noopener noreferrer',
            texto: 'Abrir no WhatsApp' });
          convite.append(link);
          link.focus();
        }, 'Não foi possível gerar o link. Tente novamente.'),
        acao('Verificar vínculo', async () => {
          const resultado = await consultar();
          mostrar(resultado);
          if (resultado?.exibivel && resultado.disponivel && !resultado.vinculado) {
            status.textContent = 'O vínculo ainda não foi confirmado. Envie o convite no WhatsApp e verifique novamente.';
          }
          status.focus();
        }, 'Não foi possível verificar o vínculo. Tente novamente.', true),
      );
    } else {
      convite.replaceChildren();
      status.textContent = 'O WhatsApp está indisponível.';
    }
    if (atual.vinculado === true) {
      acoes.append(acao('Desvincular chat', async () => {
        await chamarApi('/api/assistente/whatsapp/vinculo', { metodo: 'DELETE' });
        mostrar({ ...atual, vinculado: false });
        status.textContent = 'Chat desvinculado. Você ainda pode consultar o histórico.';
        status.focus();
      }, 'Não foi possível desvincular o chat. Tente novamente.', true));
    }
  }

  mostrar(whatsapp);
  const corpo = el('div', { class: 'lancamento' }, [status, acoes, convite, erro]);
  return paginaMais('WhatsApp', [abas, cartao(corpo, { titulo: 'Chat do assistente', classe: 'mais-cartao' })]);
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

const PERIODOS_ASSINATURA = {
  day: ['dia', 'dias'], week: ['semana', 'semanas'], month: ['mês', 'meses'], year: ['ano', 'anos'],
};

const CICLOS_ASSINATURA = {
  'month-1': 'Mensal', 'month-3': 'Trimestral', 'month-6': 'Semestral', 'year-1': 'Anual',
};
const NIVEIS_ASSINATURA = { basico: 'Básico', plus: 'Plus' };
const RECURSOS_ASSINATURA = [
  ['Contas e cartões', 'cartao'],
  ['Lançamentos no app', 'extrato'],
  ['Faturas', 'faturas'],
  ['Relatórios', 'fluxo'],
  ['Lançamentos pelo bot no Telegram', 'entrada', true],
];

function moedaDaAssinatura(centavos, moeda) {
  return new Intl.NumberFormat(moeda === 'usd' ? 'en-US' : 'pt-BR', { style: 'currency', currency: moeda }).format(centavos / 100);
}

function chaveDoCiclo({ intervalo, intervalo_total }) {
  return `${intervalo}-${intervalo_total}`;
}

function valorDaAssinatura(p) {
  if (!Number.isSafeInteger(p.centavos) || !p.moeda || !PERIODOS_ASSINATURA[p.intervalo]) return '';
  const [unidade, plural] = PERIODOS_ASSINATURA[p.intervalo];
  const frequencia = p.intervalo_total === 1 ? `por ${unidade}` : `a cada ${p.intervalo_total} ${plural}`;
  return `${moedaDaAssinatura(p.centavos, p.moeda)} ${frequencia}`;
}

function matrizDaAssinatura(niveis) {
  return el('table', { class: 'mais-assinatura__matriz' }, [
    el('colgroup', {}, [el('col'), ...niveis.map(({ nivel }) => el('col', { class: `mais-assinatura__coluna--${nivel}` }))]),
    el('thead', {}, el('tr', {}, [
      el('th', { scope: 'col', texto: 'Recursos' }),
      ...niveis.map(({ nivel, nome }) => el('th', { scope: 'col', dados: { nivel }, texto: nome })),
    ])),
    el('tbody', {}, RECURSOS_ASSINATURA.map(([texto, simbolo, exclusivo]) =>
      el('tr', { class: exclusivo ? 'mais-assinatura__exclusivo' : null }, [
        el('th', { scope: 'row' }, [
          el('span', { class: 'mais-assinatura__recurso' }, [icone(simbolo, { tamanho: 17 }), texto]),
        ]),
        ...niveis.map(({ nivel }) => {
          const incluso = !exclusivo || nivel === 'plus';
          return el('td', { dados: { nivel } }, [
            el('span', { class: 'sr-so-leitor', texto: incluso ? 'Incluído' : 'Indisponível' }),
            el('span', {
              class: incluso ? 'mais-assinatura__check' : 'mais-assinatura__ausente', 'aria-hidden': 'true',
            }, incluso ? icone('reconciliacao', { tamanho: 16 }) : '—'),
          ]);
        }),
      ]))),
  ]);
}

function compararAssinaturas({ oferta, podeAderir, pendente, iniciar }) {
  const precos = oferta?.planos ?? (oferta?.plano ? [oferta.plano] : []);
  if (!precos.length) return el('p', { role: 'status', texto: 'Os planos estão indisponíveis no momento.' });

  const ciclos = new Map(Object.entries(CICLOS_ASSINATURA).filter(([chave]) => precos.some(p => chaveDoCiclo(p) === chave)));
  for (const p of precos) {
    const chave = chaveDoCiclo(p);
    if (!ciclos.has(chave)) ciclos.set(chave, p.nome);
  }
  let ciclo = ciclos.keys().next().value;
  const seletor = el('fieldset', { class: 'mais-assinatura__ciclos' }, el('legend', { class: 'sr-so-leitor', texto: 'Ciclo de cobrança' }));
  const resumo = el('p', { class: 'sr-so-leitor', role: 'status', 'aria-atomic': 'true' });
  const erro = el('p', { class: 'mais-assinatura__estado mais-assinatura__estado--escolha', role: 'alert' });
  const niveis = Object.entries(NIVEIS_ASSINATURA).map(([nivel, nome]) => ({
    nivel, nome, precos: precos.filter(p => (p.nivel ?? 'basico') === nivel),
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
    const acao = podeAderir && !pendente ? botaoAcao(`Escolher ${nome}`, async () => {
      seletor.disabled = true;
      for (const coluna of colunas) if (coluna.acao) coluna.acao.disabled = true;
      erro.textContent = '';
      try {
        await iniciar(preco.id, oferta.mercado);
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
      unidade.textContent = mensal ? '/mês' : '';
      renovacao.textContent = total || 'Indisponível neste ciclo';
      economia.textContent = preco?.economia_centavos > 0
        ? `Economize ${moedaDaAssinatura(preco.economia_centavos, preco.moeda)}` : '';
      if (acao) {
        acao.disabled = !preco;
        acao.setAttribute('aria-label', `Escolher ${nome}, ciclo ${ciclos.get(ciclo).toLowerCase()}`);
      }
      return `${nome}. ${renovacao.textContent}. ${economia.textContent}`;
    };
    return {
      acao, atualizar, disponivel: () => Boolean(preco),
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
        ? el('small', { id: descricao, texto: 'Maior economia' })
        : null]),
    ]));
  }
  colunas.forEach(coluna => coluna.atualizar());

  const dias = oferta?.dias_de_teste;
  const nota = oferta?.teste
    ? 'Os preços de homologação são de teste.'
    : podeAderir
      ? `Sua conta e seus dados continuam os mesmos.${dias > 0 ? ` O teste grátis dura ${dias} ${dias === 1 ? 'dia' : 'dias'}.` : ''}`
      : 'Preços para novas adesões.';
  return el('section', {
    class: 'mais-assinatura__comparacao', 'aria-labelledby': 'assinatura-comparar',
    dados: { planos: niveis.length },
  }, [
    el('header', { class: 'mais-assinatura__topo' }, [
      el('div', {}, [
        el('h2', { id: 'assinatura-comparar', texto: 'Compare os planos' }),
        el('p', { texto: nota }),
      ]),
      ciclos.size > 1 ? seletor : null,
    ]),
    resumo,
    el('div', { class: 'mais-assinatura__planos' }, [
      ciclos.size > 1 && precos.some(p => p.economia_centavos > 0)
        ? el('p', { class: 'mais-assinatura__referencia', texto: 'Economia por renovação em relação à cobrança mensal.' })
        : null,
      ...colunas.map(coluna => coluna.elemento),
    ]),
    erro, matrizDaAssinatura(niveis),
  ]);
}

export async function renderMinhaAssinatura(api, bloqueio) {
  const destaque = el('div', { class: 'mais-assinatura', 'data-cifras-estaticas': '' });
  const pagina = paginaMais('Minha assinatura do yFinnance', destaque, bloqueio?.mensagem);
  const avisoEstado = el('p', { role: 'status', class: 'mais-assinatura__estado' });
  const aoVoltar = new URLSearchParams(location.search).get('adesao') === '1';

  async function abrirPortal() {
    const { url } = await api('/api/cobranca/portal', { metodo: 'POST' });
    const portal = URL.parse(url);
    if (portal?.origin !== 'https://billing.stripe.com') throw new Error('O portal de cobrança não enviou um endereço válido.');
    location.assign(portal.href);
  }

  async function iniciar(preco, mercado) {
    const { url } = await api('/api/cobranca/adesao', {
      metodo: 'POST', corpo: { plano: preco, ...(mercado === 'US' ? { mercado } : {}) },
    });
    const checkout = URL.parse(url);
    if (checkout?.origin !== 'https://checkout.stripe.com') throw new Error('O Stripe não retornou um endereço de Checkout válido.');
    location.assign(checkout.href);
  }

  async function carregar(mercado, seletor) {
    const comparacaoAnterior = seletor && destaque.querySelector('.mais-assinatura__comparacao');
    if (comparacaoAnterior) comparacaoAnterior.inert = true;
    const contrato = (texto, comPortal = true) => el('section', { class: 'mais-assinatura__contrato' }, [
      el('div', { class: 'mais-assinatura__contrato-texto' }, [
        el('span', { class: 'mais-assinatura__contrato-icone' }, icone('cartao', { tamanho: 21 })),
        el('div', {}, [
          el('h2', { texto: 'Assinatura atual' }),
          el('p', { texto }),
        ]),
      ]),
      comPortal ? botaoAcao('Abrir portal de cobrança', abrirPortal, { secundario: true }) : null,
    ]);
    try {
      const { atual, atual_indisponivel: indisponivel, oferta, pode_aderir: podeAderir, pendente } =
        await api('/api/cobranca/minha-assinatura' + (mercado ? '?mercado=' + mercado : ''));
      const atualCard = atual ? contrato([
        atual.teste ? 'Modo de teste' : NIVEIS_ASSINATURA[atual.plano],
        valorDaAssinatura(atual), 'Gerencie pagamentos e faturas.',
      ].filter(Boolean).join('. '))
        : indisponivel ? contrato('Não foi possível consultar o estado da assinatura no Stripe.')
          : contrato('Nenhuma assinatura Stripe está vinculada à conta.', false);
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
        el('h2', { texto: emAberto ? 'Checkout em andamento' : 'Confirmação da adesão' }),
        el('p', { texto: emAberto
          ? 'Retome o Checkout ou encerre a tentativa para escolher outro plano.'
          : 'Consulte a confirmação do Stripe para esta conta.' }),
        el('div', { class: 'mais-assinatura__andamento-acoes' }, [
          emAberto ? botaoAcao('Retomar Checkout', retomar) : botaoAcao('Verificar adesão', verificar),
          emAberto ? botaoAcao('Encerrar Checkout', encerrar, { secundario: true }) : null,
        ]),
      ]) : null;
      avisoEstado.textContent = '';
      destaque.replaceChildren(...[andamento, avisoEstado,
        podeAderir && !pendente ? seletorDeMercado(oferta, carregar) : null,
        compararAssinaturas({ oferta, podeAderir, pendente, iniciar }), atualCard,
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
        el('p', { role: 'status', texto: 'Não foi possível carregar sua assinatura e os planos.' }),
        botaoAcao('Tentar novamente', () => carregar(), { secundario: true }),
        contrato('Gerencie pagamentos, faturas e cancelamento.'));
    }
  }

  async function verificar() {
    try {
      const { concluida } = await api('/api/cobranca/adesao/concluir', { metodo: 'POST' });
      avisoEstado.textContent = concluida ? 'Adesão confirmada. Seus dados seguem nesta conta.' : 'A adesão ainda aguarda confirmação no Stripe.';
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
