/**
 * natureza.mjs — o que uma linha de extrato ou de fatura É (etapa 3).
 *
 * O dedupe responde "isto já existe?". Esta peça responde outra pergunta:
 * "isto é uma compra, um Pix, uma transferência entre contas minhas, um estorno
 * ou o pagamento de uma fatura?". A resposta muda o que a importação grava:
 *
 *   - o pagamento de fatura no extrato da conta corrente NÃO é despesa. As
 *     despesas são as compras do cartão; contar o pagamento também as dobraria;
 *   - a transferência entre contas próprias sai de uma e entra na outra, e não
 *     é nem receita nem despesa;
 *   - o estorno anula uma compra, e não é receita.
 *
 * ⛔ Função PURA, sem banco. Ela só PROPÕE. Quem procura a outra perna, a fatura
 * ou a compra original é `importacao.mjs`, e quem decide é o titular na prévia.
 *
 * Os padrões vêm do jeito que bancos brasileiros escrevem essas linhas. Nenhum
 * exemplo dos testes vem de extrato real.
 */
import { normalizarDescricao } from './dedupe.mjs';

export const NATUREZAS = [
  'compra', 'parcela', 'estorno', 'pix_enviado', 'pix_recebido',
  'transferencia', 'pagamento_fatura', 'credito', 'debito',
];

// Sobre a descrição normalizada: minúsculas, sem acento, pontuação como espaço.
const PAGAMENTO_FATURA_CONTA = [
  /\bpag(amento|to|t)?\s*(de\s*|da\s*)?fat(ura)?\b/,
  /\bpgto\s*(de\s*|da\s*)?fat(ura)?\b/,
  /\bfatura\s*(do\s*|de\s*)?cart(ao|oes)\b/,
  /\bpag(amento|to)?\s*(de\s*|do\s*)?cart(ao)?\s*(de\s*)?cred(ito)?\b/,
  /\bpgto\s*cart(ao)?\b/,
  /\bdeb(ito)?\s*aut(omatico)?\s*(de\s*)?(fatura|cartao)\b/,
];

const PAGAMENTO_FATURA_CARTAO = [
  /\bpagamento\s*(recebido|efetuado|realizado|da\s*fatura|de\s*fatura|fatura|em)\b/,
  /\bpagto\s*(recebido|efetuado)\b/,
  /\bpgto\s*(recebido|efetuado|debito|deb)\b/,
  /\bcredito\s*(de\s*)?pagamento\b/,
  /\bpagamento\b(?!.*\bparcela)/,
];

const ESTORNO = /\b(estorno|estornad[oa]|devolucao|devolvid[oa]|reembolso|ressarcimento|chargeback|cancelamento|cancelad[oa]|credito\s*(de\s*)?compra)\b/;
const PIX = /\bpix\b/;
const TRANSFERENCIA = /\b(ted|doc|tef|transf|transferencia|transferido|transferida)\b/;

/**
 * A natureza provável de uma linha lida.
 *
 * @param {{ valor_centavos: number, descricao_original: string, metodo?: string|null,
 *           parcela_numero?: number|null }} linha
 * @param {{ tipo: string }} conta  — a conta de destino; `cartao_credito` muda a leitura.
 */
export function naturezaDe(linha, conta) {
  const d = normalizarDescricao(linha.descricao_original);
  const cartao = conta?.tipo === 'cartao_credito';
  const entrada = linha.valor_centavos > 0;

  if (cartao) {
    if (entrada && PAGAMENTO_FATURA_CARTAO.some((re) => re.test(d))) return 'pagamento_fatura';
    // No cartão, todo crédito que não é pagamento é estorno ou crédito avulso.
    if (entrada) return ESTORNO.test(d) ? 'estorno' : 'credito';
    if (linha.parcela_numero) return 'parcela';
    return 'compra';
  }

  if (!entrada && PAGAMENTO_FATURA_CONTA.some((re) => re.test(d))) return 'pagamento_fatura';
  if (entrada && ESTORNO.test(d)) return 'estorno';
  if (PIX.test(d) || linha.metodo === 'pix') return entrada ? 'pix_recebido' : 'pix_enviado';
  if (TRANSFERENCIA.test(d) || linha.metodo === 'transferencia_interna' || linha.metodo === 'ted') {
    return 'transferencia';
  }
  if (linha.parcela_numero) return 'parcela';
  return entrada ? 'credito' : 'debito';
}

/** Pix e TED/DOC podem ser entre contas próprias; compra e boleto não. */
export function podeSerTransferenciaPropria(natureza) {
  return natureza === 'pix_enviado' || natureza === 'pix_recebido' || natureza === 'transferencia';
}

/**
 * O método que a natureza implica. Pix vence o código genérico do OFX
 * (`DEBIT`, `XFER`): o banco escreve "PIX" na descrição e um tipo genérico
 * no campo, e o mais específico é o que diz como o dinheiro saiu.
 */
export function metodoDaNatureza(natureza, metodoLido) {
  if (natureza === 'pix_enviado' || natureza === 'pix_recebido') return 'pix';
  return metodoLido ?? null;
}

/**
 * A descrição de um estorno sem as palavras de estorno, para comparar com a
 * compra original ("ESTORNO LOJA ARARA" ↔ "LOJA ARARA").
 */
export function semMarcaDeEstorno(descricao) {
  return normalizarDescricao(descricao).replace(new RegExp(ESTORNO.source, 'g'), ' ')
    .replace(/\s+/g, ' ').trim();
}
