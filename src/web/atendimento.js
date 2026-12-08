import { botao, campo, confirmar, el } from './componentes.js';
import { criarEnvioIdempotente } from './envio-idempotente.js';
import { idiomaAtual, t } from './idioma.js';

const CATEGORIAS = {
  duvida: ['Dúvida', 'Question'],
  sugestao: ['Sugestão', 'Suggestion'],
  problema: ['Problema', 'Problem'],
  bug: ['Bug', 'Bug'],
};
const ERROS_ATENDIMENTO = new Map([
  ['Entre para usar o atendimento.', 'Sign in to contact support.'],
  ['Atendimento indisponível para esta conta.', 'Support is unavailable for this account.'],
  ['Escreva uma mensagem de até 3.000 caracteres.', 'Enter a message of up to 3,000 characters.'],
  ['Identificador da mensagem inválido.', 'Invalid message ID.'],
  ['Conversa não encontrada.', 'Conversation not found.'],
  ['Página inválida.', 'Invalid page.'],
  ['Esta mensagem já foi enviada com outro conteúdo.', 'This message was already sent with different content.'],
  ['Esta conversa foi encerrada. Abra outro chamado para continuar.', 'This conversation is closed. Start a new conversation to continue.'],
  ['Escolha uma categoria para a conversa.', 'Choose a category for the conversation.'],
  ['A categoria desta conversa já foi definida.', 'This conversation already has a category.'],
  ['Não foi possível iniciar a conversa com este identificador.', 'Could not start a conversation with this ID.'],
  ['Escolha uma nota inteira de 1 a 5.', 'Choose a whole-number rating from 1 to 5.'],
  ['O comentário pode ter até 1.000 caracteres.', 'The comment can be up to 1,000 characters long.'],
  ['Encerre o atendimento antes de avaliar.', 'Close the conversation before rating it.'],
  ['Esta conversa já foi avaliada.', 'This conversation has already been rated.'],
]);

function erroAtendimento(erro) {
  const mensagem = erro.dados?.erro ?? erro.message;
  return t(erro.message, ERROS_ATENDIMENTO.get(mensagem) ?? 'Could not complete the support request. Please try again.');
}

function rotuloCategoria(id) {
  return Object.hasOwn(CATEGORIAS, id) ? t(...CATEGORIAS[id]) : id;
}

const INTERVALO = 12_000;

function formulario(api, url, { nova = false, depoisDeEnviar }) {
  let enviar = criarEnvioIdempotente(api, url);
  const mensagem = el('textarea', { class: 'entrada', rows: 4, name: 'mensagem', required: true, maxlength: 3000 });
  const categoria = nova ? el('select', { class: 'entrada', name: 'categoria', required: true }, [
    el('option', { value: '', texto: t('Selecione a categoria', 'Select a category') }),
    ...Object.keys(CATEGORIAS).map((value) => el('option', { value, texto: rotuloCategoria(value) })),
  ]) : null;
  const erro = el('p', { class: 'campo__erro', role: 'alert' });
  const botaoEnviar = el('button', { type: 'submit', class: 'botao botao--forte', texto: nova ? t('Abrir conversa', 'Start a conversation') : t('Enviar mensagem', 'Send message') });
  const controles = [categoria, mensagem, botaoEnviar].filter(Boolean);
  const form = el('form', { class: 'atendimento__form', onsubmit: async (e) => {
    e.preventDefault();
    if (botaoEnviar.disabled) return;
    const texto = mensagem.value.trim();
    if (!texto) { erro.textContent = t('Escreva uma mensagem.', 'Enter a message.'); mensagem.focus(); return; }
    erro.textContent = '';
    for (const controle of controles) controle.disabled = true;
    try {
      const resposta = await enviar(() => nova ? { texto, categoria: categoria.value } : { texto });
      enviar = criarEnvioIdempotente(api, url);
      mensagem.value = '';
      if (categoria) categoria.value = '';
      if (form.isConnected) await depoisDeEnviar(resposta);
    } catch (e) {
      erro.textContent = e.cause ? e.message : erroAtendimento(e);
    } finally {
      for (const controle of controles) controle.disabled = false;
    }
  } }, [categoria ? campo(t('Categoria', 'Category'), categoria) : null, campo(t('Mensagem', 'Message'), mensagem), erro, botaoEnviar]);
  return form;
}

function formularioAvaliacao(api, url, receber) {
  const nota = el('select', { class: 'entrada', required: true }, [
    el('option', { value: '', texto: t('Selecione uma nota', 'Select a rating') }),
    ...[1, 2, 3, 4, 5].map((valor) => el('option', { value: valor, texto: String(valor) })),
  ]);
  const comentario = el('textarea', { class: 'entrada', rows: 3, maxlength: 1000 });
  const erro = el('p', { class: 'campo__erro', role: 'alert' });
  const acao = el('button', { type: 'submit', class: 'botao botao--forte', texto: t('Enviar avaliação', 'Submit rating') });
  const controles = [nota, comentario, acao];
  return el('form', { class: 'atendimento__form', onsubmit: async (e) => {
    e.preventDefault();
    if (acao.disabled) return;
    erro.textContent = '';
    const corpo = { nota: Number(nota.value), comentario: comentario.value };
    for (const controle of controles) controle.disabled = true;
    try { receber(await api(url, { metodo: 'POST', corpo })); }
    catch (e) { erro.textContent = erroAtendimento(e); }
    finally { for (const controle of controles) controle.disabled = false; }
  } }, [el('h3', { texto: t('Avalie o atendimento', 'Rate your support experience') }), campo(t('Nota de 1 a 5', 'Rating from 1 to 5'), nota),
    campo(t('Comentário (opcional)', 'Comment (optional)'), comentario), erro, acao]);
}

export async function renderAtendimento(api, { operador = false } = {}) {
  const momento = new Intl.DateTimeFormat(idiomaAtual(), { dateStyle: 'short', timeStyle: 'short' });
  const base = operador ? '/api/admin/atendimento' : '/api/atendimento';
  const painel = el('div', { class: 'atendimento__painel' });
  const raiz = el('section', { class: 'atendimento' }, [
    el('h1', { texto: t('Atendimento', 'Support') }), painel,
  ]);
  let versao = 0;
  let atualizarTela;

  function vista(conteudo) {
    painel.replaceChildren(conteudo);
    return ++versao;
  }

  async function listar(deslocamento = 0) {
    const fila = el('div', { class: 'atendimento__fila' });
    const erro = el('p', { class: 'campo__erro', role: 'status' });
    const lista = el('ul', { class: 'atendimento__lista' });
    const novo = operador ? null : formulario(api, base, {
      nova: true, depoisDeEnviar: ({ protocolo }) => abrir(protocolo),
    });
    const atual = vista(el('div', { class: 'atendimento__painel' }, [novo, fila]));
    let ultimo;
    let buscando = false;
    atualizarTela = async () => {
      if (buscando) return;
      buscando = true;
      try {
        const r = await api(base, { query: { deslocamento } });
        if (atual !== versao) return;
        if (JSON.stringify(r) !== ultimo) {
          ultimo = JSON.stringify(r);
          lista.replaceChildren(...r.conversas.map((c) => el('li', {}, [
            botao(`${rotuloCategoria(c.categoria)}${c.email ? ' · ' + c.email : ''} · ${momento.format(new Date(c.atualizada_em))}${c.encerrada_em ? ' · ' + t('Encerrado', 'Closed') : ''}`,
              () => abrir(c.protocolo), { classe: 'botao--fantasma' }),
          ])));
          fila.replaceChildren(el('h2', { texto: operador ? t('Conversas de clientes', 'Customer conversations') : t('Minhas conversas', 'My conversations') }),
            r.conversas.length ? lista : el('p', { texto: t('Nenhuma conversa nesta página.', 'No conversations on this page.') }),
            el('div', { class: 'atendimento__acoes' }, [
              deslocamento ? botao(t('Anterior', 'Previous'), () => listar(Math.max(0, deslocamento - 40))) : null,
              r.proxima_pagina !== null ? botao(t('Próxima', 'Next'), () => listar(r.proxima_pagina)) : null,
            ]), erro);
        }
        erro.textContent = '';
      } catch (e) {
        if (atual === versao) {
          if (!erro.isConnected) fila.append(erro);
          erro.textContent = erroAtendimento(e);
        }
      } finally { buscando = false; }
    };
    await atualizarTela();
  }

  async function abrir(protocolo) {
    const voltar = botao(t('Voltar às conversas', 'Back to conversations'), () => listar(), { classe: 'botao--fantasma' });
    const titulo = el('h2', { texto: t('Conversa', 'Conversation'), tabindex: -1 });
    const lista = el('ol', { class: 'atendimento__mensagens', 'aria-label': t('Mensagens da conversa', 'Conversation messages') });
    const erro = el('p', { class: 'campo__erro', role: 'status' });
    const url = base + '/' + encodeURIComponent(protocolo);
    const mensagens = new Map();
    let cursorAnterior = null;
    let cursorNovo = 0;
    let buscando = false;
    const anteriores = botao(t('Ver mensagens anteriores', 'View previous messages'), () => carregar({ antes: cursorAnterior }));
    anteriores.hidden = true;
    const escrever = formulario(api, url, { depoisDeEnviar: () => carregar({ depois: cursorNovo }) });
    const estado = el('p', { role: 'status' });
    const avaliacao = el('div');
    const fechar = botao(t('Encerrar atendimento', 'Close conversation'), async () => {
      try {
        if (!await confirmar(t('Encerrar atendimento', 'Close conversation'), t('O histórico ficará disponível. Para continuar, abra outro chamado.', 'The conversation history will remain available. Start a new conversation if you need more help.'),
          { rotuloConfirmar: t('Encerrar atendimento', 'Close conversation') })) return;
        const conversa = await api(url + '/encerrar', { metodo: 'POST', corpo: {} });
        if (atual === versao) aplicarEstado(conversa);
      } catch (e) {
        if (atual === versao) erro.textContent = erroAtendimento(e);
      }
    }, { classe: 'botao--fantasma' });
    fechar.hidden = escrever.hidden = true;
    const atual = vista(el('div', { class: 'atendimento__painel' },
      [voltar, titulo, estado, anteriores, lista, erro, escrever, fechar, avaliacao]));
    titulo.focus();

    let encerrada = false;
    let avaliada = false;

    function mostrarAvaliacao(r) {
      avaliada = true;
      avaliacao.replaceChildren(el('section', { class: 'atendimento__fila' }, [
        el('h3', { texto: t('Avaliação do atendimento', 'Support rating') }), el('p', { texto: t('Nota {nota} de 5', 'Rated {nota} out of 5', { nota: r.nota }) }),
        r.comentario ? el('p', { texto: r.comentario }) : null,
      ]));
    }

    function aplicarEstado(conversa) {
      if (conversa.encerrada_em && !encerrada) {
        encerrada = true;
        estado.textContent = conversa.encerrada_por === 'equipe'
          ? t('Atendimento encerrado pela equipe.', 'Conversation closed by the support team.')
          : t('Atendimento encerrado pelo cliente.', 'Conversation closed by the customer.');
        if (!operador && !conversa.avaliacao) avaliacao.append(formularioAvaliacao(api, url + '/avaliacao', mostrarAvaliacao));
      }
      if (conversa.avaliacao && !avaliada) mostrarAvaliacao(conversa.avaliacao);
      escrever.hidden = fechar.hidden = encerrada;
    }

    async function carregar(query = {}) {
      if (buscando) return;
      buscando = true;
      try {
        const r = await api(url, { query });
        if (atual !== versao) return;
        titulo.textContent = rotuloCategoria(r.conversa.categoria);
        aplicarEstado(r.conversa);
        if (query.depois === undefined) {
          cursorAnterior = r.antes;
          anteriores.hidden = cursorAnterior === null;
        }
        let mudou = false;
        for (const m of r.mensagens) {
          if (!mensagens.has(m.mensagem_id)) mudou = true;
          mensagens.set(m.mensagem_id, m);
          cursorNovo = Math.max(cursorNovo, Number(m.mensagem_id));
        }
        if (mudou) lista.replaceChildren(...Array.from(mensagens.values()).sort((a, b) =>
          Number(a.mensagem_id) - Number(b.mensagem_id)).map((m) => {
          const propria = (m.autor === 'equipe') === operador;
          return el('li', { class: 'atendimento__mensagem' + (propria ? ' atendimento__mensagem--enviada' : '') }, [
            el('strong', { texto: propria ? t('Você', 'You') : operador ? t('Cliente', 'Customer') : t('Equipe yFinnance', 'yFinnance team') }),
            el('time', { datetime: m.criada_em, texto: momento.format(new Date(m.criada_em)) }),
            el('p', { texto: m.texto }),
          ]);
        }));
        erro.textContent = '';
      } catch (e) {
        if (atual === versao) erro.textContent = erroAtendimento(e);
      } finally { buscando = false; }
    }

    atualizarTela = () => carregar(cursorNovo ? { depois: cursorNovo } : {});
    await carregar();
  }

  async function consultar() {
    if (!raiz.isConnected) return;
    if (!document.hidden) await atualizarTela();
    if (raiz.isConnected) setTimeout(consultar, INTERVALO);
  }

  await listar();
  setTimeout(consultar, INTERVALO);
  return raiz;
}
