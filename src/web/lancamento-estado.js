/**
 * lancamento-estado.js — uma abertura da folha do +, sem DOM e sem rede própria.
 *
 * Cada abertura de lançamento novo sorteia UMA chave de idempotência e a
 * reenvia em toda tentativa daquela abertura (N-5, lado do cliente da AUD-007).
 * Se a rede cair sem resposta conclusiva, o payload enviado fica congelado: o
 * reenvio é o mesmo evento, e trocar a conta ou o valor nesse intervalo criaria
 * outra chave composta no servidor e um lançamento duplicado.
 *
 * Parcelamentos usam a mesma chave e o mesmo congelamento do lançamento simples.
 */
import { t as tr } from './idioma.js';
import * as F from './formato.js';

const CAMPOS = ['valor', 'descricao', 'sentido', 'categoria_id', 'conta_id', 'data', 'data_caixa', 'metodo', 'parcelas', 'observacao', 'contraparte', 'tags', 'conciliado'];
const PROTEGIDOS_DA_PARCELA = ['valor', 'sentido', 'data', 'conta_id', 'parcelas'];
/**
 * Só estes status dizem com certeza que nada foi gravado. 401, 403, 408 e 429
 * não dizem nada sobre a tentativa anterior: liberar o payload ali deixaria
 * trocar a conta e gravar o mesmo gasto sob outra chave composta.
 */
const CONCLUSIVOS = new Set([400, 404, 409, 422]);
const conclusivo = (e) => CONCLUSIVOS.has(e?.status);
const ehSessao = (e) => e?.status === 401 || e?.status === 403;

export function criarLancamento({ api, uuid, hojeISO, contas, transacao = null, tipoDaCategoria = () => null }) {
  const ativas = (contas ?? []).filter((c) => !c.arquivada);
  const edicao = Boolean(transacao);
  const t = transacao;
  const dados = {
    valor: edicao ? F.paraCampo(Math.abs(Number(t.valor_centavos))) : '',
    descricao: t?.descricao ?? '',
    sentido: edicao && Number(t.valor_centavos) > 0 ? 'entrada' : 'saida',
    categoria_id: t?.categoria_id ?? null,
    conta_id: t?.conta_id ?? ativas[0]?.conta_id ?? null,
    data: t?.data ?? hojeISO,
    data_caixa: t?.data_caixa ?? '',
    metodo: t?.metodo ?? '',
    parcelas: '1',
    observacao: t?.observacao ?? '',
    contraparte: t?.contraparte ?? '',
    tags: (t?.tags ?? []).map((x) => (typeof x === 'string' ? x : x.nome)),
    conciliado: Boolean(t?.conciliado),
  };
  const protegidos = edicao && t.parcelamento_id ? PROTEGIDOS_DA_PARCELA : edicao ? ['parcelas'] : [];
  const chave = edicao ? null : uuid();

  let fechado = false;
  let enviando = null;
  let pendente = null;
  let incerto = false;
  let erro = null;
  let campoDoErro = null;
  let categoriaManual = edicao && t.categoria_id != null;
  let sugestao = null;
  let versaoSugestao = 0;

  /** Categoria de despesa numa entrada (ou o contrário) não acompanha a troca de sentido. */
  const compativel = (id, sentido) => {
    const tipo = tipoDaCategoria(id);
    if (!tipo || tipo === 'investimento') return true;
    return tipo === (sentido === 'entrada' ? 'receita' : 'despesa');
  };
  const falhar = (mensagem, campo = null) => { erro = mensagem; campoDoErro = campo; return { ok: false, erro: mensagem, campo }; };

  function definir(campo, valor) {
    if (!CAMPOS.includes(campo) || pendente || protegidos.includes(campo)) return false;
    dados[campo] = valor;
    if (campo === 'sentido') {
      versaoSugestao++;
      if (!categoriaManual) { dados.categoria_id = null; sugestao = null; }
      else if (dados.categoria_id != null && !compativel(dados.categoria_id, valor)) { dados.categoria_id = null; categoriaManual = false; }
    }
    if (campo === 'descricao' && !categoriaManual) { versaoSugestao++; sugestao = null; dados.categoria_id = null; }
    return true;
  }

  function escolherCategoria(id) {
    if (pendente) return false;
    dados.categoria_id = id === '' || id == null ? null : Number(id);
    categoriaManual = true;
    sugestao = null;
    versaoSugestao++;
    return true;
  }

  async function sugerir(descricao, sentido) {
    const termo = String(descricao ?? '').trim();
    if (fechado || categoriaManual || !termo) return null;
    const minha = ++versaoSugestao;
    let r;
    try {
      r = await api(`/api/categorias/sugerir?${new URLSearchParams({ descricao: termo, sentido })}`);
    } catch {
      return null;
    }
    const valida = !fechado && !categoriaManual && minha === versaoSugestao
      && dados.descricao.trim() === termo && dados.sentido === sentido;
    if (!valida) return null;
    sugestao = r?.sugestao ? { categoria_id: Number(r.sugestao.categoria_id), nome: r.sugestao.nome } : null;
    dados.categoria_id = sugestao?.categoria_id ?? null;
    return sugestao;
  }

  /** Monta o pedido a partir dos campos; erro de forma volta antes da rede. */
  function montar() {
    if (dados.conta_id == null) throw Object.assign(new Error(tr('Crie uma conta antes de lançar. Sem conta, não há onde o dinheiro entrar ou sair.', 'Add an account before recording a transaction so there is a place for the money to move in or out.')), { campo: 'conta_id' });
    let centavos;
    try { centavos = Math.abs(F.paraCentavos(dados.valor)); } catch (e) { throw Object.assign(new Error(tr('Valor: {erro}.', 'Amount: {erro}.', { erro: e.message })), { campo: 'valor' }); }
    if (centavos === 0) throw Object.assign(new Error(tr('Informe um valor maior que zero.', 'Enter an amount greater than zero.')), { campo: 'valor' });
    const valor = dados.sentido === 'entrada' ? centavos : -centavos;
    const comuns = {
      categoria_id: dados.categoria_id == null ? null : Number(dados.categoria_id),
      contraparte: dados.contraparte,
      metodo: dados.metodo || null,
      observacao: dados.observacao,
    };
    const tags = [...dados.tags];

    if (edicao) {
      const intocado = protegidos.includes('valor');
      return {
        tipo: 'edicao', url: `/api/transacoes/${t.transacao_id}`, metodo: 'PUT',
        corpo: {
          conta_id: intocado ? t.conta_id : Number(dados.conta_id),
          data: intocado ? t.data : dados.data,
          data_caixa: dados.data_caixa || null,
          descricao: dados.descricao,
          valor_centavos: intocado ? Number(t.valor_centavos) : valor,
          ...comuns, conciliado: dados.conciliado ? 1 : 0, tags,
        },
      };
    }

    const n = Number(String(dados.parcelas).trim() || '1');
    if (!/^\d+$/.test(String(dados.parcelas).trim() || '1') || n < 1 || n > 99) {
      throw Object.assign(new Error(tr('Parcelas: use 1 (à vista) ou um número inteiro de 2 a 99.', 'Use 1 for a single payment or a whole number from 2 to 99 for installments.')), { campo: 'parcelas' });
    }
    if (n > 1) {
      return {
        tipo: 'parcelamento', url: '/api/parcelamentos', metodo: 'POST',
        corpo: {
          descricao: dados.descricao, conta_id: Number(dados.conta_id), tipo: valor > 0 ? 'receita' : 'despesa',
          valor_total_centavos: valor, numero_parcelas: n, data_primeira_parcela: dados.data,
          ...comuns, tags, chave_idempotencia: chave,
        },
      };
    }
    return {
      tipo: 'simples', url: '/api/transacoes', metodo: 'POST',
      corpo: {
        conta_id: Number(dados.conta_id), data: dados.data, data_caixa: dados.data_caixa || null,
        descricao: dados.descricao, valor_centavos: valor, ...comuns, conciliado: dados.conciliado ? 1 : 0, tags,
        chave_idempotencia: chave,
      },
    };
  }

  async function tentar(pedido) {
    try {
      const resposta = await api(pedido.url, { metodo: pedido.metodo, corpo: pedido.corpo });
      pendente = null; incerto = false; erro = null; campoDoErro = null;
      // Fechar a folha não desfaz o que o servidor gravou: quem chamou ainda
      // precisa avisar e atualizar a tela, ou a pessoa lança de novo.
      return { ok: true, tipo: pedido.tipo, resposta, ...(fechado ? { fechado: true } : {}) };
    } catch (e) {
      if (conclusivo(e)) {
        pendente = null; incerto = false;
        return falhar(e.message, e.campo ?? null);
      }
      if (pedido.tipo === 'simples' || pedido.tipo === 'parcelamento') {
        pendente = pedido;
        return falhar(ehSessao(e)
          ? tr('Sua sessão precisa ser renovada. Entre de novo e toque em Tentar de novo: o reenvio usa o mesmo lançamento e não duplica.', 'Sign in again to renew your session, then choose Try again. Retrying will use the same transaction and avoid duplicates.')
          : tr('Não deu para confirmar se o lançamento foi gravado. Tente de novo: o reenvio usa o mesmo lançamento e não duplica.', 'Could not confirm that the transaction was saved. Try again to use the same transaction and avoid duplicates.'));
      }
      incerto = true;
      return falhar(tr('Não deu para confirmar se a alteração foi gravada. Tente de novo.', 'Could not confirm that your changes were saved. Try again.'));
    }
  }

  function enviar() {
    if (enviando) return enviando;
    if (fechado) return Promise.resolve({ ok: false, fechado: true });
    let pedido = pendente;
    if (!pedido) {
      try { pedido = montar(); } catch (e) { return Promise.resolve(falhar(e.message, e.campo ?? null)); }
    }
    erro = null; campoDoErro = null;
    enviando = tentar(pedido).finally(() => { enviando = null; });
    return enviando;
  }

  return {
    dados, chave, protegidos, edicao,
    semConta: ativas.length === 0 && !edicao,
    definir, escolherCategoria, sugerir, enviar,
    fechar() { fechado = true; versaoSugestao++; },
    estado: () => ({
      enviando: Boolean(enviando), erro, campo: campoDoErro, pendente: Boolean(pendente), incerto,
      sugestao, categoriaManual,
    }),
  };
}
