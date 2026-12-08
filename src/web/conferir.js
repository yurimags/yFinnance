/**
 * conferir.js — a aba Conferir: o que o assistente entendeu das mensagens e
 * ainda espera a sua confirmação.
 *
 * Confirmar e descartar usam as rotas do assistente (`/api/entrada/...`), não
 * a folha de lançamento: a regra de virar lançamento é dele, inclusive a trava
 * que faz a segunda confirmação da mesma mensagem receber 409. Do lado da tela,
 * cada botão passa por `botaoAcao`, a trava de envio único.
 */
import { el, aviso } from './componentes.js';
import * as F from './formato.js';
import { cartao, folha, vazio, botaoAcao } from './pecas.js';
import { api, estado, atualizar } from './app.js';
import { abasDeLancamentos } from './lancamentos.js';
import { linkDoTelegram, linkDoWhatsApp } from './mais.js';

const CANAIS = { telegram: 'pelo Telegram', whatsapp: 'pelo WhatsApp', instagram: 'pelo Instagram', manual: 'pelo app' };

const completa = (m) => m.valor_centavos !== null && m.valor_centavos !== undefined && Number(m.valor_centavos) !== 0 && Boolean(m.conta_id && m.data_sugerida && (!m.previa || m.descricao));

/** Os ajustes que a rota aceita, a partir do que o assistente entendeu. */
const ajustesDe = (m) => ({
  valor_centavos: Number(m.valor_centavos),
  descricao: m.descricao ?? '',
  categoria_id: m.categoria_id == null ? null : Number(m.categoria_id),
  conta_id: Number(m.conta_id),
  data: m.data_sugerida,
});

function linhaEntendida(rotulo, valor, { falta = false } = {}) {
  return el('div', { class: 'conferir__dado' }, [
    el('dt', { texto: rotulo }),
    el('dd', { class: falta ? 'conferir__falta' : '', texto: valor }),
  ]);
}

function campo(rotulo, controle) {
  return el('div', { class: 'lancamento__campo' }, [el('label', { for: controle.id, texto: rotulo }), controle]);
}

export async function renderConferir() {
  let versao = 0;
  const alerta = el('p', { class: 'conferir__alerta', role: 'alert' });
  const lista = el('div', { class: 'conferir__lista' });
  const atalhos = el('div', { hidden: true });
  const raiz = el('div', { class: 'lancamentos conferir' }, [
    el('div', { class: 'lancamentos__topo' }, [el('h1', { class: 'lancamentos__titulo', texto: 'Extrato' })]),
    abasDeLancamentos('conferir', { pendentes: estado.pendentesConferir }),
    el('p', { class: 'texto-suave conferir__intro', texto: 'O que o assistente entendeu das suas mensagens. Confira antes de virar lançamento.' }),
    atalhos,
    alerta,
    lista,
  ]);

  const avisar = (texto) => { alerta.textContent = texto; };

  /** Envia a confirmação; 409 avisa e recarrega a lista, outro erro avisa e mantém o item. */
  async function confirmar(m, ajustes) {
    try {
      await api(`/api/entrada/confirmar/${Number(m.entrada_id)}`, { metodo: 'POST', corpo: ajustes });
    } catch (e) {
      avisar(e.status === 409 ? 'Esta mensagem já virou lançamento. A lista foi atualizada.' : `Não deu para confirmar: ${e.message}`);
      if (e.status === 409) await carregar();
      return false;
    }
    aviso('Lançamento confirmado.');
    await atualizar();
    return true;
  }

  function abrirRevisao(m) {
    const sentidoInicial = Number(m.valor_centavos) > 0 ? 'entrada' : 'saida';
    const id = (nome) => `conferir-${nome}`;
    const valor = el('input', { name: 'valor', id: id('valor'), class: 'entrada', inputmode: 'decimal', autocomplete: 'off', placeholder: '0,00', value: m.valor_centavos == null ? '' : F.paraCampo(Math.abs(Number(m.valor_centavos))) });
    const sentido = el('select', { name: 'sentido', id: id('sentido'), class: 'entrada' }, [
      el('option', { value: 'saida', texto: 'Saída (gasto)', selected: sentidoInicial === 'saida' }),
      el('option', { value: 'entrada', texto: 'Entrada (dinheiro que chegou)', selected: sentidoInicial === 'entrada' }),
    ]);
    const descricao = el('input', { name: 'descricao', id: id('descricao'), class: 'entrada', autocomplete: 'off', value: m.descricao ?? '' });
    const categoria = el('select', { name: 'categoria_id', id: id('categoria'), class: 'entrada' }, [
      el('option', { value: '', texto: 'Sem categoria' }),
      ...estado.categorias.filter((c) => !c.arquivada || Number(c.categoria_id) === Number(m.categoria_id))
        .map((c) => el('option', { value: String(c.categoria_id), texto: c.nome, selected: Number(c.categoria_id) === Number(m.categoria_id) })),
    ]);
    const conta = el('select', { name: 'conta_id', id: id('conta'), class: 'entrada' }, [
      el('option', { value: '', texto: 'Escolha a conta' }),
      ...estado.contas.filter((c) => !c.arquivada || Number(c.conta_id) === Number(m.conta_id))
        .map((c) => el('option', { value: String(c.conta_id), texto: c.nome, selected: Number(c.conta_id) === Number(m.conta_id) })),
    ]);
    const data = el('input', { type: 'date', name: 'data', id: id('data'), class: 'entrada', value: m.data_sugerida ?? (m.previa ? '' : F.hojeISO()) });
    const erro = el('p', { class: 'lancamento__erro', role: 'alert' });

    let d;
    const enviar = async () => {
      erro.textContent = '';
      let centavos = null;
      try { centavos = Math.abs(F.paraCentavos(valor.value)); } catch { centavos = null; }
      const faltas = [];
      if (!centavos) faltas.push('quanto foi');
      if (!conta.value) faltas.push('a conta');
      if (!data.value) faltas.push('a data');
      if (m.previa && !descricao.value.trim()) faltas.push('a descrição');
      if (faltas.length) { erro.textContent = `Falta informar ${faltas.join(' e ')}.`; return; }
      const ajustes = {
        valor_centavos: sentido.value === 'entrada' ? centavos : -centavos,
        descricao: descricao.value.trim(),
        categoria_id: categoria.value ? Number(categoria.value) : null,
        conta_id: Number(conta.value),
        data: data.value,
      };
      try {
        await api(`/api/entrada/confirmar/${Number(m.entrada_id)}`, { metodo: 'POST', corpo: ajustes });
      } catch (e) {
        if (e.status === 409) { d.close(); avisar('Esta mensagem já virou lançamento. A lista foi atualizada.'); await carregar(); return; }
        erro.textContent = `Não deu para confirmar: ${e.message}`;
        return;
      }
      d.close();
      aviso('Lançamento confirmado.');
      await atualizar();
    };

    d = folha('Revisar o que o assistente entendeu', el('div', { class: 'lancamento' }, [
      el('blockquote', { class: 'conferir__texto', texto: m.texto || m.leitura || 'Mensagem sem texto' }),
      el('div', { class: 'lancamento__grade' }, [
        campo('Valor', valor), campo('Entrada ou saída', sentido), campo('Descrição', descricao),
        campo('Categoria', categoria), campo('Conta', conta), campo('Data', data),
      ]),
      erro,
      botaoAcao('Confirmar lançamento', enviar, { largo: true }),
    ]));
    d.classList.add('folha-conferir');
    valor.focus();
  }

  function abrirLote(m) {
    const cartao = el('select', { id: 'conferir-cartao', class: 'entrada' }, [
      el('option', { value: '', texto: 'Escolha um cartão' }),
      ...estado.contas.filter((c) => c.tipo === 'cartao_credito' && !c.arquivada)
        .map((c) => el('option', { value: String(c.conta_id), texto: c.nome })),
    ]);
    const listaCompras = el('div', { class: 'lancamento' });
    const erro = el('p', { class: 'lancamento__erro', role: 'alert' });
    const linhas = new Map();
    let chave = 0;
    const adicionar = (item = {}) => {
      if (linhas.size >= 100) return;
      chave += 1;
      const data = el('input', { type: 'date', id: 'compra-data-' + chave, class: 'entrada', value: item.data ?? '' });
      const descricao = el('input', { id: 'compra-descricao-' + chave, class: 'entrada', value: item.descricao ?? '', maxlength: 240 });
      const valor = el('input', { id: 'compra-valor-' + chave, class: 'entrada', inputmode: 'decimal',
        value: item.valor_centavos ? F.paraCampo(-Number(item.valor_centavos)) : '' });
      const linha = el('fieldset', { class: 'lancamento__grade' }, [
        el('legend', { texto: 'Compra' }), campo('Data', data), campo('Estabelecimento', descricao),
        campo('Valor (negativo para estorno)', valor),
        botaoAcao('Remover compra', () => { linhas.delete(linha); linha.remove(); }, { secundario: true }),
      ]);
      linhas.set(linha, { data, descricao, valor });
      listaCompras.append(linha);
    };
    const avisoLote = (m.previa.avisos ?? []).map((texto) => el('p', { class: 'texto-suave', texto }));
    const itens = m.previa.itens;
    if (itens.length) itens.forEach(adicionar);
    else adicionar();

    const d = folha('Revisar fatura', el('div', { class: 'lancamento' }, [
      campo('Cartão', cartao), ...avisoLote, listaCompras,
      botaoAcao('Adicionar compra', () => adicionar(), { secundario: true }),
      erro,
      botaoAcao('Confirmar lote', async () => {
        erro.textContent = '';
        let compras;
        try {
          compras = [...linhas.values()].map(({ data, descricao, valor }) => ({
            data: data.value, descricao: descricao.value.trim(), valor_centavos: -F.paraCentavos(valor.value),
          }));
        } catch {
          erro.textContent = 'Confira os valores das compras.';
          return;
        }
        if (!cartao.value || !compras.length || compras.some((c) => !c.data || !c.descricao || !c.valor_centavos)) {
          erro.textContent = 'Escolha o cartão e complete os dados das compras.';
          return;
        }
        try {
          await api('/api/entrada/confirmar/' + Number(m.entrada_id), {
            metodo: 'POST', corpo: { conta_id: Number(cartao.value), itens: compras },
          });
        } catch (e) {
          if (e.status === 409) { d.close(); await carregar(); }
          erro.textContent = e.message;
          return;
        }
        d.close();
        aviso('Lote confirmado.');
        await atualizar();
      }, { largo: true }),
    ]));
    d.classList.add('folha-conferir');
    cartao.focus();
  }

  function item(m) {
    const lote = m.previa?.tipo === 'lote';
    const ok = !lote && completa(m);
    const acoes = el('div', { class: 'conferir__acoes' });
    const desenharAcoes = () => acoes.replaceChildren(...[
      ok ? botaoAcao('Confirmar', () => confirmar(m, ajustesDe(m))) : null,
      botaoAcao(lote ? 'Revisar fatura' : 'Revisar', () => lote ? abrirLote(m) : abrirRevisao(m), { secundario: ok }),
      botaoAcao('Descartar', () => pedirDescarte(), { secundario: true }),
    ].filter(Boolean));
    const pedirDescarte = () => {
      acoes.replaceChildren(
        el('p', { class: 'conferir__pergunta', texto: 'Descartar esta mensagem? Ela não vira lançamento.' }),
        botaoAcao('Descartar de vez', async () => {
          try {
            await api(`/api/entrada/descartar/${Number(m.entrada_id)}`, { metodo: 'POST' });
          } catch (e) {
            avisar(e.status === 409 ? 'Esta mensagem já virou lançamento; para desfazer, exclua o lançamento.' : `Não deu para descartar: ${e.message}`);
            await carregar();
            return;
          }
          aviso('Mensagem descartada.');
          await atualizar();
        }),
        botaoAcao('Manter', () => { desenharAcoes(); acoes.querySelector('button')?.focus(); }, { secundario: true }),
      );
      acoes.querySelector('button')?.focus();
    };
    desenharAcoes();

    const valor = m.valor_centavos == null ? null : Number(m.valor_centavos);
    return el('li', { class: 'conferir__item', dados: { id: Number(m.entrada_id) } }, [
      el('div', { class: 'conferir__cabeca' }, [
        el('span', { class: 'conferir__canal', texto: CANAIS[m.canal] ?? 'pelo assistente' }),
        el('span', { class: 'texto-suave', texto: m.recebida_em ? F.instante(m.recebida_em) : '' }),
      ]),
      el('p', { class: 'conferir__rotulo', texto: 'Você escreveu' }),
      el('blockquote', { class: 'conferir__texto', texto: m.texto || m.leitura || 'Mensagem sem texto' }),
      el('p', { class: 'conferir__rotulo', texto: 'O assistente entendeu' }),
      lote ? el('p', { texto: m.previa.itens.length + ' compra(s) na prévia' }) : el('dl', { class: 'conferir__dados' }, [
        linhaEntendida('Valor', valor === null || valor === 0 ? 'não entendi o valor' : `${valor > 0 ? '+ ' : ''}${F.brl(Math.abs(valor))}`, { falta: valor === null || valor === 0 }),
        linhaEntendida('Descrição', m.descricao || 'sem descrição'),
        linhaEntendida('Categoria', m.categoria_nome ?? 'Sem categoria'),
        linhaEntendida('Conta', m.conta_nome ?? 'falta escolher a conta', { falta: !m.conta_id }),
        linhaEntendida('Data', m.data_sugerida ? F.data(m.data_sugerida) : (m.previa ? 'falta informar a data' : 'hoje')),
      ]),
      acoes,
    ]);
  }

  async function carregarAtalhos(minha) {
    const assistente = await api('/api/assistente').catch(() => null);
    if (minha !== versao) return;
    const links = [
      linkDoTelegram(assistente, { class: 'mais-link', texto: 'Configurar Telegram' }),
      linkDoWhatsApp(assistente, { class: 'mais-link', texto: 'Configurar WhatsApp' }),
    ].filter(Boolean);
    atalhos.replaceChildren(...links);
    atalhos.hidden = links.length === 0;
    atalhos.className = atalhos.hidden ? '' : 'conferir__acoes';
  }

  async function carregar() {
    const minha = ++versao;
    atalhos.hidden = true;
    atalhos.className = '';
    atalhos.replaceChildren();
    lista.setAttribute('aria-busy', 'true');
    void carregarAtalhos(minha);
    try {
      const r = await api('/api/entrada', { query: { situacao: 'pendente' } });
      if (minha !== versao) return;
      const mensagens = r.mensagens ?? [];
      lista.replaceChildren(mensagens.length
        ? el('ul', { class: 'conferir__itens' }, mensagens.map(item))
        : cartao(vazio({
          titulo: 'Nada para conferir',
          texto: 'Quando o assistente tiver dúvida sobre uma mensagem sua, ela aparece aqui para você confirmar.',
        })));
    } catch (e) {
      if (minha !== versao) return;
      lista.replaceChildren(cartao([
        el('p', { role: 'alert', texto: `Não deu para carregar as mensagens: ${e.message}` }),
        el('button', { type: 'button', class: 'acao', texto: 'Tentar de novo', onclick: () => carregar() }),
      ]));
    } finally {
      if (minha === versao) lista.removeAttribute('aria-busy');
    }
  }

  await carregar();
  return raiz;
}
