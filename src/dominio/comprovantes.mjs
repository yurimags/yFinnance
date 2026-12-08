import { createHash } from 'node:crypto';
import { ehDataISO, hojeISO } from '../core/datas.mjs';
import { paraCentavos } from '../core/money.mjs';
import { extrairTexto, lerLinhasFatura } from '../importadores/pdf-fatura.mjs';
import { configComprovantes, medirImagem } from '../integracoes/ia-comprovantes.mjs';
import { lerOCR } from '../integracoes/ocr.mjs';

export const PREFACIO_PREVIA = 'yf-comprovante-1:';
export const MAX_COMPRAS = 100;

export function guardarPrevia(previa) {
  return PREFACIO_PREVIA + JSON.stringify(previa);
}

export function lerPrevia(leitura) {
  if (!leitura?.startsWith(PREFACIO_PREVIA)) return null;
  return JSON.parse(leitura.slice(PREFACIO_PREVIA.length));
}

export function identidadeDaMensagem(msg, arquivo, hoje) {
  const hash = createHash('sha256').update(msg.remetente).update('\0');
  if (arquivo) return 'arquivo:' + hash.update(arquivo.conteudo).digest('hex');
  const texto = msg.texto.normalize('NFC').replace(/\s+/g, ' ').trim();
  return 'texto:' + hash.update(hoje).update('\0').update(texto).digest('hex');
}

export function dadosDoRecibo(texto) {
  const linhas = texto.split(/\r?\n/).map((linha) => linha.trim()).filter(Boolean);
  const total = /^(?:(?:valor\s+(?:total|pago|da\s+transa[çc][aã]o))|total(?:\s+(?:pago|a pagar|da nota))?)\s*[:=]?\s*(?:R\$\s*)?([\d.]+,\d{2})(?:\s|$)/i;
  const valores = [...new Set(linhas.map((linha) => total.exec(linha)?.[1]).filter(Boolean))];
  let valor = null;
  if (valores.length === 1) {
    try { valor = paraCentavos(valores[0]); } catch { /* requer revisão */ }
  }
  const datas = new Set();
  for (const [, dia, mes, ano] of texto.matchAll(/\b(\d{2})\/(\d{2})\/(\d{4})\b/g)) {
    const data = `${ano}-${mes}-${dia}`;
    if (ehDataISO(data)) datas.add(data);
  }
  const rotulo = /^(?:estabelecimento|recebedor|benefici[aá]rio|emitente|fornecedor|merchant|vendor)\s*:\s*(.+)$/i;
  const nome = linhas.map((linha) => rotulo.exec(linha)?.[1]).find(Boolean);
  const cabecalho = linhas.find((linha) => /^[\p{L}][\p{L}\s&.'-]{3,70}$/u.test(linha)
    && !/^(?:comprovante|recibo|fatura|invoice|nota fiscal|transfer[êe]ncia|pix|pagamento|total|valor|data|documento|sint[eé]tico|demonstra[çc][aã]o)\b/i.test(linha));
  return {
    valor_centavos: valor > 0 ? valor : null,
    data: datas.size === 1 ? [...datas][0] : null,
    estabelecimento: (nome || cabecalho)?.slice(0, 160) ?? null,
  };
}

function previaDeTexto(texto, leitor, { paginas, streamsIgnorados } = {}) {
  const linhas = texto.split(/\r?\n/);
  const pareceFatura = /\bfatura\b|\bcompras do cart[aã]o\b/i.test(texto);
  const compras = linhas.filter((linha) => /^\s*\d{1,2}(?:\/\d{1,2}|\s+[A-Z]{3}).*\d,\d{2}\s*$/i.test(linha)).length;
  if (pareceFatura || compras > 1) {
    try {
      const { lancamentos, avisos, mesReferencia } = lerLinhasFatura(
        linhas.map((linha) => linha.trim().replace(/\s+/g, ' ')), { paginas, streamsIgnorados },
      );
      if (lancamentos.length > MAX_COMPRAS) throw new Error('fatura excede o limite de itens');
      return {
        leitor,
        previa: {
          tipo: 'lote', avisos, mesReferencia, itens: lancamentos.map((l) => ({
            data: l.data, valor_centavos: l.valor_centavos, descricao: l.descricao_original,
          })),
        },
      };
    } catch {
      return { leitor, previa: { tipo: 'lote', itens: [], avisos: ['Confira e informe as compras no app.'] } };
    }
  }
  return { leitor, previa: { tipo: 'recibo', ...dadosDoRecibo(texto) } };
}

export async function lerComprovante(arquivo, { permiteIA = false } = {}) {
  const pdf = arquivo.tipoMime === 'application/pdf' && arquivo.conteudo.subarray(0, 5).toString() === '%PDF-';
  if (!pdf && !arquivo.tipoMime.startsWith('image/')) return null;
  if (pdf) {
    try {
      const dados = extrairTexto(arquivo.conteudo);
      const previa = previaDeTexto(dados.linhas.join('\n'), 'regras', dados);
      const p = previa.previa;
      if (p.tipo === 'lote' || (p.estabelecimento && p.data && p.valor_centavos)) return previa;
      const ocr = await lerOCR(arquivo.conteudo, { pdf: true });
      if (!ocr.texto.trim()) return previa;
      const resultado = previaDeTexto(ocr.texto, 'regras');
      if (resultado.previa.tipo === 'lote') return resultado;
      for (const campo of ['valor_centavos', 'data', 'estabelecimento']) p[campo] ??= resultado.previa[campo];
      return previa;
    } catch {
      // PDFs sem texto selecionável são renderizados em memória para OCR.
    }
  }
  const ocr = await lerOCR(arquivo.conteudo, { pdf });
  if (ocr.limite) {
    return { leitor: 'regras', previa: { tipo: 'lote', itens: [], avisos: ['O OCR aceita até 8 páginas por PDF.'] } };
  }
  const resultado = previaDeTexto(ocr.texto, 'regras');
  if (pdf || resultado.previa.tipo === 'lote' || !permiteIA) return resultado;
  const ia = await medirImagem(arquivo, configComprovantes());
  if (ia.estado !== 'ok') return resultado;
  return { leitor: 'ia', previa: { tipo: 'recibo', ...ia.leitura } };
}

export function diaDaMensagem(segundos, agora = new Date()) {
  const data = Number.isSafeInteger(segundos) && segundos > 0 && segundos < 10_000_000_000
    ? new Date(segundos * 1000) : agora;
  return hojeISO(data);
}
