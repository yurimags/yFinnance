import { ehDataISO } from '../core/datas.mjs';
import { normalizarDescricao } from './dedupe.mjs';

export const CAMPOS_MOVIMENTO = ['data', 'descricao_original', 'valor_centavos'];
const CAMPOS_TOTAIS = ['entradas_centavos', 'saidas_centavos', 'fatura_centavos', 'saldo_inicial_centavos', 'saldo_final_centavos'];

export function movimento(valores, linha, pagina = null) {
  return {
    ...valores,
    data: valores.data ?? null,
    descricao_original: valores.descricao_original ?? null,
    valor_centavos: valores.valor_centavos ?? null,
    fitid: valores.fitid ?? null,
    parcela_numero: valores.parcela_numero ?? null,
    parcela_total: valores.parcela_total ?? null,
    referencia: { pagina, linha },
  };
}

export function camposIlegiveis(m) {
  return CAMPOS_MOVIMENTO.filter((campo) => m[campo] === null);
}

const objeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const texto = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max && !v.includes('\0');
const numeroLinha = (v) => Number.isSafeInteger(v) && v > 0;

export function referenciaDe(m) {
  return (m.referencia.pagina ?? 0) + ':' + m.referencia.linha;
}

export function validarMovimento(m) {
  const r = m?.referencia;
  if (!objeto(m) || !objeto(r) || (r.pagina !== null && !numeroLinha(r.pagina)) || !numeroLinha(r.linha)
    || (m.data !== null && !ehDataISO(m.data))
    || (m.descricao_original !== null && !texto(m.descricao_original, 4000))
    || (m.valor_centavos !== null && (!Number.isSafeInteger(m.valor_centavos) || m.valor_centavos === 0))
    || (m.fitid !== null && !texto(m.fitid, 255))
    || !((m.parcela_numero === null && m.parcela_total === null)
      || (numeroLinha(m.parcela_numero) && numeroLinha(m.parcela_total)
        && m.parcela_total >= 2 && m.parcela_numero <= m.parcela_total && m.parcela_total <= 99))) {
    throw new TypeError('movimento com data, valor, descrição, parcela ou referência inválida');
  }
  return m;
}

/** Contrato da leitura assistida. A referência precisa apontar para uma linha do PDF local. */
export function validarLeituraAssistida(proposta, { tipo, referencias }) {
  if (!objeto(proposta) || proposta.tipo !== tipo || proposta.moeda !== 'BRL'
    || !Array.isArray(proposta.movimentos) || !proposta.movimentos.length
    || proposta.movimentos.length > referencias.size) {
    throw new TypeError('resposta da leitura assistida inválida');
  }
  const vistos = new Set();
  return proposta.movimentos.map((m) => {
    if (!objeto(m) || !objeto(m.referencia)) throw new TypeError('movimento sem referência');
    for (const campo of CAMPOS_MOVIMENTO) {
      if (!Object.hasOwn(m, campo)) throw new TypeError('campo ausente na leitura assistida');
    }
    const limpo = validarMovimento(movimento({
      data: m.data, descricao_original: m.descricao_original, valor_centavos: m.valor_centavos,
      fitid: m.fitid, parcela_numero: m.parcela_numero, parcela_total: m.parcela_total,
    }, m.referencia.linha, m.referencia.pagina));
    const chave = referenciaDe(limpo);
    if (!referencias.has(chave) || vistos.has(chave)) throw new TypeError('referência ausente ou repetida na leitura assistida');
    vistos.add(chave);
    return limpo;
  });
}

export function reconciliar({ tipo, movimentos, declarados }) {
  let entradas = 0n;
  let saidas = 0n;
  let fatura = 0n;
  for (const m of movimentos) {
    if (m.valor_centavos === null) continue;
    const valor = BigInt(m.valor_centavos);
    if (valor > 0n) entradas += valor;
    else saidas -= valor;
    // O pagamento anterior é um crédito do cartão, mas não compõe a fatura fechada.
    if (!/\bpagamento\b|\bpagto\b/.test(normalizarDescricao(m.descricao_original)) || valor < 0n) fatura -= valor;
  }

  const calculados = tipo === 'fatura'
    ? { fatura_centavos: fatura }
    : {
      entradas_centavos: entradas,
      saidas_centavos: saidas,
      saldo_final_centavos: declarados.saldo_inicial_centavos == null
        ? null : BigInt(declarados.saldo_inicial_centavos) + entradas - saidas,
    };

  return CAMPOS_TOTAIS.flatMap((campo) => {
    const declarado = declarados[campo];
    const calculado = calculados[campo];
    if (declarado == null || calculado == null) return [];
    const diferenca = calculado - BigInt(declarado);
    const paraJson = (valor) => Number.isSafeInteger(Number(valor)) ? Number(valor) : String(valor);
    return [{
      campo, declarado_centavos: declarado, calculado_centavos: paraJson(calculado),
      diferenca_centavos: paraJson(diferenca), coincide: diferenca === 0n,
    }];
  });
}
