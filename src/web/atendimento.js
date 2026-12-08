import { botao, campo, confirmar, el } from './componentes.js';
import { criarEnvioIdempotente } from './envio-idempotente.js';

const CATEGORIAS = { duvida: 'Dúvida', sugestao: 'Sugestão', problema: 'Problema', bug: 'Bug' };
const momento = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const INTERVALO = 12_000;

function formulario(api, url, { nova = false, depoisDeEnviar }) {
  let enviar = criarEnvioIdempotente(api, url);
  const mensagem = el('textarea', { class: 'entrada', rows: 4, name: 'mensagem', required: true, maxlength: 3000 });
  const categoria = nova ? el('select', { class: 'entrada', name: 'categoria', required: true }, [
    el('option', { value: '', texto: 'Selecione a categoria' }),
    ...Object.entries(CATEGORIAS).map(([value, texto]) => el('option', { value, texto })),
  ]) : null;
  const erro = el('p', { class: 'campo__erro', role: 'alert' });
  const botaoEnviar = el('button', { type: 'submit', class: 'botao botao--forte', texto: nova ? 'Abrir conversa' : 'Enviar mensagem' });
  const controles = [categoria, mensagem, botaoEnviar].filter(Boolean);
  const form = el('form', { class: 'atendimento__form', onsubmit: async (e) => {
    e.preventDefault();
    if (botaoEnviar.disabled) return;
    const texto = mensagem.value.trim();
    if (!texto) { erro.textContent = 'Escreva uma mensagem.'; mensagem.focus(); return; }
    erro.textContent = '';
    for (const controle of controles) controle.disabled = true;
    try {
      const resposta = await enviar(() => nova ? { texto, categoria: categoria.value } : { texto });
      enviar = criarEnvioIdempotente(api, url);
      mensagem.value = '';
      if (categoria) categoria.value = '';
      if (form.isConnected) await depoisDeEnviar(resposta);
    } catch (e) {
      erro.textContent = e.message;
    } finally {
      for (const controle of controles) controle.disabled = false;
    }
  } }, [categoria ? campo('Categoria', categoria) : null, campo('Mensagem', mensagem), erro, botaoEnviar]);
  return form;
}

function formularioAvaliacao(api, url, receber) {
  const nota = el('select', { class: 'entrada', required: true }, [
    el('option', { value: '', texto: 'Selecione uma nota' }),
    ...[1, 2, 3, 4, 5].map((valor) => el('option', { value: valor, texto: String(valor) })),
  ]);
  const comentario = el('textarea', { class: 'entrada', rows: 3, maxlength: 1000 });
  const erro = el('p', { class: 'campo__erro', role: 'alert' });
  const acao = el('button', { type: 'submit', class: 'botao botao--forte', texto: 'Enviar avaliação' });
  const controles = [nota, comentario, acao];
  return el('form', { class: 'atendimento__form', onsubmit: async (e) => {
    e.preventDefault();
    if (acao.disabled) return;
    erro.textContent = '';
    const corpo = { nota: Number(nota.value), comentario: comentario.value };
    for (const controle of controles) controle.disabled = true;
    try { receber(await api(url, { metodo: 'POST', corpo })); }
    catch (e) { erro.textContent = e.message; }
    finally { for (const controle of controles) controle.disabled = false; }
  } }, [el('h3', { texto: 'Avalie o atendimento' }), campo('Nota de 1 a 5', nota),
    campo('Comentário (opcional)', comentario), erro, acao]);
}

export async function renderAtendimento(api, { operador = false } = {}) {
  const base = operador ? '/api/admin/atendimento' : '/api/atendimento';
  const painel = el('div', { class: 'atendimento__painel' });
  const raiz = el('section', { class: 'atendimento' }, [
    el('h1', { texto: 'Atendimento' }), painel,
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
            botao(`${CATEGORIAS[c.categoria]}${c.email ? ' · ' + c.email : ''} · ${momento.format(new Date(c.atualizada_em))}${c.encerrada_em ? ' · Encerrado' : ''}`,
              () => abrir(c.protocolo), { classe: 'botao--fantasma' }),
          ])));
          fila.replaceChildren(el('h2', { texto: operador ? 'Conversas de clientes' : 'Minhas conversas' }),
            r.conversas.length ? lista : el('p', { texto: 'Nenhuma conversa nesta página.' }),
            el('div', { class: 'atendimento__acoes' }, [
              deslocamento ? botao('Anterior', () => listar(Math.max(0, deslocamento - 40))) : null,
              r.proxima_pagina !== null ? botao('Próxima', () => listar(r.proxima_pagina)) : null,
            ]), erro);
        }
        erro.textContent = '';
      } catch (e) {
        if (atual === versao) {
          if (!erro.isConnected) fila.append(erro);
          erro.textContent = e.message;
        }
      } finally { buscando = false; }
    };
    await atualizarTela();
  }

  async function abrir(protocolo) {
    const voltar = botao('Voltar às conversas', () => listar(), { classe: 'botao--fantasma' });
    const titulo = el('h2', { texto: 'Conversa', tabindex: -1 });
    const lista = el('ol', { class: 'atendimento__mensagens', 'aria-label': 'Mensagens da conversa' });
    const erro = el('p', { class: 'campo__erro', role: 'status' });
    const url = base + '/' + encodeURIComponent(protocolo);
    const mensagens = new Map();
    let cursorAnterior = null;
    let cursorNovo = 0;
    let buscando = false;
    const anteriores = botao('Ver mensagens anteriores', () => carregar({ antes: cursorAnterior }));
    anteriores.hidden = true;
    const escrever = formulario(api, url, { depoisDeEnviar: () => carregar({ depois: cursorNovo }) });
    const estado = el('p', { role: 'status' });
    const avaliacao = el('div');
    const fechar = botao('Encerrar atendimento', async () => {
      if (fechar.disabled) return;
      fechar.disabled = true;
      try {
        if (!await confirmar('Encerrar atendimento', 'O histórico ficará disponível. Para continuar, abra outro chamado.',
          { rotuloConfirmar: 'Encerrar atendimento' })) return;
        const conversa = await api(url + '/encerrar', { metodo: 'POST', corpo: {} });
        if (atual === versao) aplicarEstado(conversa);
      } catch (e) {
        if (atual === versao) erro.textContent = e.message;
      } finally { fechar.disabled = false; }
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
        el('h3', { texto: 'Avaliação do atendimento' }), el('p', { texto: `Nota ${r.nota} de 5` }),
        r.comentario ? el('p', { texto: r.comentario }) : null,
      ]));
    }

    function aplicarEstado(conversa) {
      if (conversa.encerrada_em && !encerrada) {
        encerrada = true;
        estado.textContent = 'Atendimento encerrado ' + (conversa.encerrada_por === 'equipe' ? 'pela equipe.' : 'pelo cliente.');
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
        titulo.textContent = CATEGORIAS[r.conversa.categoria];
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
            el('strong', { texto: propria ? 'Você' : operador ? 'Cliente' : 'Equipe yFinnance' }),
            el('time', { datetime: m.criada_em, texto: momento.format(new Date(m.criada_em)) }),
            el('p', { texto: m.texto }),
          ]);
        }));
        erro.textContent = '';
      } catch (e) {
        if (atual === versao) erro.textContent = e.message;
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
