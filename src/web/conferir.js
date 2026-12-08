/**
 * conferir.js — a aba Conferir: o que o assistente entendeu das mensagens e
 * ainda espera a sua confirmação.
 *
 * Confirmar e descartar usam as rotas do assistente (`/api/entrada/...`), não
 * a folha de lançamento: a regra de virar lançamento é dele, inclusive a trava
 * que faz a segunda confirmação da mesma mensagem receber 409. Do lado da tela,
 * cada botão passa por `botaoAcao`, a trava de envio único.
 */
import { idiomaAtual, nomeCategoria, t as tr } from './idioma.js';
import { diagnosticoDeImportacao } from './diagnosticos-importacao.js';
import { el, aviso } from './componentes.js';
import * as F from './formato.js';
import { cartao, folha, vazio, botaoAcao } from './pecas.js';
import { api, estado, atualizar } from './app.js';
import { abasDeLancamentos } from './lancamentos.js';
import { linkDoTelegram, linkDoWhatsApp } from './mais.js';

const CANAIS = { get telegram() { return tr('pelo Telegram', 'via Telegram'); }, get whatsapp() { return tr('pelo WhatsApp', 'via WhatsApp'); }, get instagram() { return tr('pelo Instagram', 'via Instagram'); }, get manual() { return tr('pelo app', 'in the app'); } };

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
    el('div', { class: 'lancamentos__topo' }, [el('h1', { class: 'lancamentos__titulo', texto: tr('Extrato', 'Activity') })]),
    abasDeLancamentos('conferir', { pendentes: estado.pendentesConferir }),
    el('p', { class: 'texto-suave conferir__intro', texto: tr('O que o assistente entendeu das suas mensagens. Confira antes de virar lançamento.', 'Review what the assistant found in your messages before adding it as a transaction.') }),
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
      avisar(e.status === 409 ? tr('Esta mensagem já virou lançamento. A lista foi atualizada.', 'This message has already been recorded as a transaction. The list has been refreshed.') : tr('Não deu para confirmar: {erro}', 'Could not confirm: {erro}', { erro: e.message }));
      if (e.status === 409) await carregar();
      return false;
    }
    aviso(tr('Lançamento confirmado.', 'Transaction confirmed.'));
    await atualizar();
    return true;
  }

  function abrirRevisao(m) {
    const sentidoInicial = Number(m.valor_centavos) > 0 ? 'entrada' : 'saida';
    const id = (nome) => `conferir-${nome}`;
    const valor = el('input', { name: 'valor', id: id('valor'), class: 'entrada', inputmode: 'decimal', autocomplete: 'off', placeholder: F.paraCampo(0), value: m.valor_centavos == null ? '' : F.paraCampo(Math.abs(Number(m.valor_centavos))) });
    const sentido = el('select', { name: 'sentido', id: id('sentido'), class: 'entrada' }, [
      el('option', { value: 'saida', texto: tr('Saída (gasto)', 'Outflow (expense)'), selected: sentidoInicial === 'saida' }),
      el('option', { value: 'entrada', texto: tr('Entrada (dinheiro que chegou)', 'Inflow (money received)'), selected: sentidoInicial === 'entrada' }),
    ]);
    const descricao = el('input', { name: 'descricao', id: id('descricao'), class: 'entrada', autocomplete: 'off', value: m.descricao ?? '' });
    const categoria = el('select', { name: 'categoria_id', id: id('categoria'), class: 'entrada' }, [
      el('option', { value: '', texto: tr('Sem categoria', 'Uncategorized') }),
      ...estado.categorias.filter((c) => !c.arquivada || Number(c.categoria_id) === Number(m.categoria_id))
        .map((c) => el('option', { value: String(c.categoria_id), texto: nomeCategoria(c.categoria_id, c.nome), selected: Number(c.categoria_id) === Number(m.categoria_id) })),
    ]);
    const conta = el('select', { name: 'conta_id', id: id('conta'), class: 'entrada' }, [
      el('option', { value: '', texto: tr('Escolha a conta', 'Choose an account') }),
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
      if (!centavos) faltas.push(tr('quanto foi', 'the amount'));
      if (!conta.value) faltas.push(tr('a conta', 'the account'));
      if (!data.value) faltas.push(tr('a data', 'the date'));
      if (m.previa && !descricao.value.trim()) faltas.push(tr('a descrição', 'the description'));
      if (faltas.length) { erro.textContent = tr('Falta informar {campos}.', 'Enter {campos}.', { campos: new Intl.ListFormat(idiomaAtual()).format(faltas) }); return; }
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
        if (e.status === 409) { d.close(); avisar(tr('Esta mensagem já virou lançamento. A lista foi atualizada.', 'This message has already been recorded as a transaction. The list has been refreshed.')); await carregar(); return; }
        erro.textContent = tr('Não deu para confirmar: {erro}', 'Could not confirm: {erro}', { erro: e.message });
        return;
      }
      d.close();
      aviso(tr('Lançamento confirmado.', 'Transaction confirmed.'));
      await atualizar();
    };

    d = folha(tr('Revisar o que o assistente entendeu', 'Review the assistant\'s interpretation'), el('div', { class: 'lancamento' }, [
      el('blockquote', { class: 'conferir__texto', texto: m.texto || m.leitura || tr('Mensagem sem texto', 'Message without text') }),
      el('div', { class: 'lancamento__grade' }, [
        campo(tr('Valor', 'Amount'), valor), campo(tr('Entrada ou saída', 'Inflow or outflow'), sentido), campo(tr('Descrição', 'Description'), descricao),
        campo(tr('Categoria', 'Category'), categoria), campo(tr('Conta', 'Account'), conta), campo(tr('Data', 'Date'), data),
      ]),
      erro,
      botaoAcao(tr('Confirmar lançamento', 'Confirm transaction'), enviar, { largo: true }),
    ]));
    d.classList.add('folha-conferir');
    valor.focus();
  }

  function abrirLote(m) {
    const cartao = el('select', { id: 'conferir-cartao', class: 'entrada' }, [
      el('option', { value: '', texto: tr('Escolha um cartão', 'Choose a card') }),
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
        el('legend', { texto: tr('Compra', 'Purchase') }), campo(tr('Data', 'Date'), data), campo(tr('Estabelecimento', 'Merchant'), descricao),
        campo(tr('Valor (negativo para estorno)', 'Amount (negative for a refund)'), valor),
        botaoAcao(tr('Remover compra', 'Remove purchase'), () => { linhas.delete(linha); linha.remove(); }, { secundario: true }),
      ]);
      linhas.set(linha, { data, descricao, valor });
      listaCompras.append(linha);
    };
    const avisoLote = (m.previa.avisos ?? []).map((aviso) => el('p', { class: 'texto-suave', texto: diagnosticoDeImportacao(aviso) }));
    const itens = m.previa.itens;
    if (itens.length) itens.forEach(adicionar);
    else adicionar();

    const d = folha(tr('Revisar fatura', 'Review statement'), el('div', { class: 'lancamento' }, [
      campo(tr('Cartão', 'Card'), cartao), ...avisoLote, listaCompras,
      botaoAcao(tr('Adicionar compra', 'Add purchase'), () => adicionar(), { secundario: true }),
      erro,
      botaoAcao(tr('Confirmar lote', 'Confirm batch'), async () => {
        erro.textContent = '';
        let compras;
        try {
          compras = [...linhas.values()].map(({ data, descricao, valor }) => ({
            data: data.value, descricao: descricao.value.trim(), valor_centavos: -F.paraCentavos(valor.value),
          }));
        } catch {
          erro.textContent = tr('Confira os valores das compras.', 'Check the purchase amounts.');
          return;
        }
        if (!cartao.value || !compras.length || compras.some((c) => !c.data || !c.descricao || !c.valor_centavos)) {
          erro.textContent = tr('Escolha o cartão e complete os dados das compras.', 'Choose a card and fill in the purchase details.');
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
        aviso(tr('Lote confirmado.', 'Batch confirmed.'));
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
      ok ? botaoAcao(tr('Confirmar', 'Confirm'), () => confirmar(m, ajustesDe(m))) : null,
      botaoAcao(lote ? tr('Revisar fatura', 'Review statement') : tr('Revisar', 'Review'), () => lote ? abrirLote(m) : abrirRevisao(m), { secundario: ok }),
      botaoAcao(tr('Descartar', 'Discard'), () => pedirDescarte(), { secundario: true }),
    ].filter(Boolean));
    const pedirDescarte = () => {
      acoes.replaceChildren(
        el('p', { class: 'conferir__pergunta', texto: tr('Descartar esta mensagem? Ela não vira lançamento.', 'Discard this message? It will be removed from review without creating a transaction.') }),
        botaoAcao(tr('Descartar de vez', 'Discard permanently'), async () => {
          try {
            await api(`/api/entrada/descartar/${Number(m.entrada_id)}`, { metodo: 'POST' });
          } catch (e) {
            avisar(e.status === 409 ? tr('Esta mensagem já virou lançamento; para desfazer, exclua o lançamento.', 'This message has already been recorded as a transaction. Delete the transaction to undo it.') : tr('Não deu para descartar: {erro}', 'Could not discard: {erro}', { erro: e.message }));
            await carregar();
            return;
          }
          aviso(tr('Mensagem descartada.', 'Message discarded.'));
          await atualizar();
        }),
        botaoAcao(tr('Manter', 'Keep'), () => { desenharAcoes(); acoes.querySelector('button')?.focus(); }, { secundario: true }),
      );
      acoes.querySelector('button')?.focus();
    };
    desenharAcoes();

    const valor = m.valor_centavos == null ? null : Number(m.valor_centavos);
    return el('li', { class: 'conferir__item', dados: { id: Number(m.entrada_id) } }, [
      el('div', { class: 'conferir__cabeca' }, [
        el('span', { class: 'conferir__canal', texto: CANAIS[m.canal] ?? tr('pelo assistente', 'via the assistant') }),
        el('span', { class: 'texto-suave', texto: m.recebida_em ? F.instante(m.recebida_em) : '' }),
      ]),
      el('p', { class: 'conferir__rotulo', texto: tr('Você escreveu', 'You wrote') }),
      el('blockquote', { class: 'conferir__texto', texto: m.texto || m.leitura || tr('Mensagem sem texto', 'Message without text') }),
      el('p', { class: 'conferir__rotulo', texto: tr('O assistente entendeu', 'The assistant understood') }),
      lote ? el('p', { texto: tr('{quantidade} compra(s) na prévia', m.previa.itens.length === 1 ? '{quantidade} purchase in preview' : '{quantidade} purchases in preview', { quantidade: F.inteiro(m.previa.itens.length) }) }) : el('dl', { class: 'conferir__dados' }, [
        linhaEntendida(tr('Valor', 'Amount'), valor === null || valor === 0 ? tr('não entendi o valor', 'amount not recognized') : `${valor > 0 ? '+ ' : ''}${F.moeda(Math.abs(valor), estado.contas.find((c) => Number(c.conta_id) === Number(m.conta_id))?.moeda ?? 'BRL')}`, { falta: valor === null || valor === 0 }),
        linhaEntendida(tr('Descrição', 'Description'), m.descricao || tr('sem descrição', 'no description')),
        linhaEntendida(tr('Categoria', 'Category'), nomeCategoria(m.categoria_id, m.categoria_nome ?? tr('Sem categoria', 'Uncategorized'))),
        linhaEntendida(tr('Conta', 'Account'), m.conta_nome ?? tr('falta escolher a conta', 'choose an account'), { falta: !m.conta_id }),
        linhaEntendida(tr('Data', 'Date'), m.data_sugerida ? F.data(m.data_sugerida) : (m.previa ? tr('falta informar a data', 'enter a date') : tr('hoje', 'today'))),
      ]),
      acoes,
    ]);
  }

  async function carregarAtalhos(minha) {
    const assistente = await api('/api/assistente').catch(() => null);
    if (minha !== versao) return;
    const links = [
      linkDoTelegram(assistente, { class: 'mais-link', texto: tr('Configurar Telegram', 'Set up Telegram') }),
      linkDoWhatsApp(assistente, { class: 'mais-link', texto: tr('Configurar WhatsApp', 'Set up WhatsApp') }),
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
          titulo: tr('Nada para conferir', 'Nothing to review'),
          texto: tr('Quando o assistente tiver dúvida sobre uma mensagem sua, ela aparece aqui para você confirmar.', 'Messages that the assistant needs you to check appear here for confirmation.'),
        })));
    } catch (e) {
      if (minha !== versao) return;
      lista.replaceChildren(cartao([
        el('p', { role: 'alert', texto: tr('Não deu para carregar as mensagens: {erro}', 'Could not load messages: {erro}', { erro: e.message }) }),
        el('button', { type: 'button', class: 'acao', texto: tr('Tentar de novo', 'Try again'), onclick: () => carregar() }),
      ]));
    } finally {
      if (minha === versao) lista.removeAttribute('aria-busy');
    }
  }

  await carregar();
  return raiz;
}
