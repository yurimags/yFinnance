import { botao, campo, el } from './componentes.js';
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
            botao(`${CATEGORIAS[c.categoria]}${c.email ? ' · ' + c.email : ''} · ${momento.format(new Date(c.atualizada_em))}`,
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
    const atual = vista(el('div', { class: 'atendimento__painel' }, [voltar, titulo, anteriores, lista, erro, escrever]));
    titulo.focus();

    async function carregar(query = {}) {
      if (buscando) return;
      buscando = true;
      try {
        const r = await api(url, { query });
        if (atual !== versao) return;
        titulo.textContent = CATEGORIAS[r.conversa.categoria];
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
          Number(a.mensagem_id) - Number(b.mensagem_id)).map((m) => el('li', { class: 'atendimento__mensagem' }, [
          el('strong', { texto: m.autor === 'equipe' ? 'Equipe yFinnance' : operador ? 'Cliente' : 'Você' }),
          el('time', { datetime: m.criada_em, texto: momento.format(new Date(m.criada_em)) }),
          el('p', { texto: m.texto }),
        ])));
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
