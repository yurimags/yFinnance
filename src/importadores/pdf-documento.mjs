import { lerData, lerParcela } from './csv.mjs';
import { detectarMesReferencia, derivarAno, ErroDePdf, extrairTexto } from './pdf-fatura.mjs';
import { ehMesISO } from '../core/datas.mjs';
import { paraCentavos } from '../core/money.mjs';
import { lerOCR, lerTextoPdf } from '../integracoes/ocr.mjs';
import { CAMPOS_MOVIMENTO, movimento, referenciaDe, validarLeituraAssistida } from './documento.mjs';

const semAcentos = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const DATA = /^(?<dia>[\d?*X]{1,2})(?:[/-](?<mes>\d{1,2})(?:[/-](?<ano>\d{4}))?|\s+(?:de\s+)?(?<mesTexto>[A-Za-zçÇ]{3,9})\.?(?:\s+(?:de\s+)?(?<anoTexto>\d{4}))?)(?:\s+|$)(?<resto>.*)$/i;
const VALOR = /(?:^|\s)(?<valor>(?:[+\-−]\s*)?(?:R\$\s*)?[+\-−]?\s*[\d.]+,\d{2})$/i;
const ROTULOS = [
  [/^saldo inicial\b/, 'saldo_inicial_centavos'],
  [/^saldo final\b/, 'saldo_final_centavos'],
  [/^total de entradas\b/, 'entradas_centavos'],
  [/^total de saidas\b/, 'saidas_centavos'],
  [/^(?:total (?:d[ae] |a pagar\b)?fatura\b|valor total da fatura\b|total a pagar\b|valor da fatura\b|esta e a sua fatura de\b)/, 'fatura_centavos'],
];
// Em extratos agrupados por dia, cada seção determina o sinal dos valores sem sinal.
const SECAO = /^total de (entradas|saidas)\b/;
const MOVIMENTO_AGRUPADO = /^(pix\b|transfer[eê]ncia\b|compra\b|pagamento\b|dep[oó]sito\b|estorno\b|saque\b|resgate\b|rendimento\b|d[eé]bito\b|cr[eé]dito\b|tarifa\b)/i;

function valorNoFim(texto) {
  const m = VALOR.exec(texto);
  if (!m) return null;
  try {
    const bruto = m.groups.valor.replace('−', '-');
    return { bruto, valor: paraCentavos(bruto), inicio: m.index };
  } catch {
    return null;
  }
}

function tipoPeloTexto(linhas) {
  if (linhas.some((l) => /^extrato\b|^saldo (?:inicial|final)\b/.test(semAcentos(l.texto)))) return 'extrato';
  if (linhas.some((l) => /^fatura\b|^esta e a sua fatura\b|^(?:total|valor total) da fatura\b/.test(semAcentos(l.texto)))) return 'fatura';
  return null;
}

function linhasDe(paginas) {
  return paginas.flatMap(({ numero, linhas }) => linhas.map((texto, i) => ({ texto, pagina: numero, linha: i + 1 })));
}

async function textoLocal(bytes, { ocr }) {
  if (bytes.subarray(0, 5).toString('ascii') !== '%PDF-') throw new ErroDePdf('o arquivo não começa com %PDF-');
  let paginas = [];
  let avisos = [];
  let pendencias = [];
  let usouOcr = false;
  let antigo;
  try {
    antigo = extrairTexto(bytes);
  } catch (e) {
    if (!(e instanceof ErroDePdf) || !e.message.startsWith('não encontrei texto')) throw e;
  }
  // PDF.js preserva páginas e resolve fontes com mapeamento próprio. O extrator
  // leve cobre PDFs com estrutura mínima que o leitor completo não consegue abrir.
  try {
    const r = await lerTextoPdf(bytes);
    if (r.limite) throw new ErroDePdf('o PDF excede 60 páginas. Divida o documento para importar.');
    paginas = r.paginas;
  } catch (e) {
    if (e instanceof ErroDePdf) throw e;
  }
  if (antigo && !paginas.some((p) => p.linhas.length)) {
    paginas = [{ numero: antigo.paginas === 1 ? 1 : null, linhas: antigo.linhas }];
    if (antigo.streamsIgnorados) avisos = ['Há blocos do PDF com texto que o extrator local não leu.'];
    if (antigo.paginas > 1) pendencias.push('Confira o PDF inteiro. A extração local não conseguiu separar as páginas.');
  }
  const semTexto = paginas.filter((p) => !p.linhas.length).map((p) => p.numero);
  if (ocr && (!paginas.length || semTexto.length)) {
    const r = await lerOCR(bytes, { pdf: true, somentePaginas: paginas.length ? semTexto : null });
    const lidas = new Map((r.paginas ?? []).map((p) => [p.numero, p.texto.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)]));
    usouOcr = [...lidas.values()].some((linhas) => linhas.length > 0);
    paginas = paginas.length
      ? paginas.map((p) => ({ ...p, linhas: lidas.get(p.numero) ?? p.linhas }))
      : [...lidas].map(([numero, linhas]) => ({ numero, linhas }));
    if (r.limite) pendencias.push('O OCR lê até oito páginas digitalizadas por arquivo. Divida o PDF para ler as páginas restantes.');
    const vazias = paginas.filter((p) => !p.linhas.length).map((p) => p.numero);
    if (vazias.length) pendencias.push('Páginas sem texto legível: ' + vazias.join(', ') + '.');
    if (!paginas.length && !r.limite) pendencias.push('Nenhuma página teve texto legível no OCR local.');
  }
  return { linhas: linhasDe(paginas), avisos, pendencias, usouOcr };
}

export async function inspecionarPdf(bytes) {
  const { linhas } = await textoLocal(bytes, { ocr: false });
  return tipoPeloTexto(linhas);
}

function dataDaLinha(data, mesReferencia) {
  const mes = data.mes ? Number(data.mes) : MESES.indexOf(data.mesTexto?.toLowerCase().slice(0, 3)) + 1;
  if (mes < 1 || mes > 12) return null;
  const ano = data.ano ?? data.anoTexto ?? (mesReferencia ? derivarAno(mes, mesReferencia) : null);
  return ano ? lerData(data.dia + '/' + mes + '/' + ano, { formato: 'DMY' }) : null;
}

function lerLinhas(linhas, { tipo, mesReferencia }) {
  const movimentos = [];
  const declarados = {};
  let inicio = null;
  let fim = null;
  let dataBloco = null;
  let sinal = null;
  let semAno = 0;
  const ambiguos = new Set();
  for (const [i, l] of linhas.entries()) {
    const texto = semAcentos(l.texto);
    const periodo = /^(?:periodo\s*[:\-]?\s*)?(\d{1,2}(?:\/\d{1,2}\/|\s+de\s+[a-z]+\s+de\s+)\d{4})\s+(?:a|ate)\s+(\d{1,2}(?:\/\d{1,2}\/|\s+de\s+[a-z]+\s+de\s+)\d{4})\b/.exec(texto);
    if (periodo) {
      inicio = lerData(periodo[1], { formato: 'DMY' });
      fim = lerData(periodo[2], { formato: 'DMY' });
      continue;
    }

    const dataNoInicio = DATA.exec(l.texto)?.groups;
    const data = dataNoInicio ? dataDaLinha(dataNoInicio, tipo === 'fatura' ? mesReferencia : (fim?.slice(0, 7) ?? null)) : null;
    const resto = dataNoInicio?.resto.trim() ?? l.texto;
    const secao = tipo === 'extrato' ? SECAO.exec(semAcentos(resto)) : null;
    if (secao) {
      if (dataNoInicio) dataBloco = data;
      sinal = secao[1] === 'entradas' ? 1 : -1;
      // Com data, é subtotal de um dia. Totais sem data só são usados no
      // cabeçalho, antes do início dos blocos de movimentos.
      if (dataNoInicio || dataBloco) continue;
    }

    const rotulo = ROTULOS.find(([re]) => re.test(texto));
    if (rotulo) {
      const valor = valorNoFim(l.texto) ?? valorNoFim(linhas[i + 1]?.texto ?? '');
      if (valor) {
        const campo = rotulo[1];
        const v = campo.startsWith('saldo') || campo === 'fatura_centavos' ? valor.valor : Math.abs(valor.valor);
        if (Object.hasOwn(declarados, campo) && declarados[campo] !== v) ambiguos.add(campo);
        declarados[campo] = v;
      }
      continue;
    }
    if (dataNoInicio && !resto) {
      dataBloco = data;
      sinal = null;
      continue;
    }
    const agrupado = tipo === 'extrato' && (dataBloco || sinal !== null) && MOVIMENTO_AGRUPADO.test(resto);
    if (!dataNoInicio && !agrupado) continue;
    const valorNaLinha = valorNoFim(resto);
    const proxima = linhas[i + 1];
    const valorNaProxima = proxima?.pagina === l.pagina ? valorNoFim(proxima?.texto ?? '') : null;
    const valorIsolado = valorNaProxima?.inicio === 0 ? valorNaProxima : null;
    // O início zero também pode conter a descrição, se a linha começar por
    // espaços. O texto das páginas chega aqui com essas margens removidas.
    const parteValor = valorNaLinha ?? valorIsolado;
    const descricao = (valorNaLinha ? resto.slice(0, valorNaLinha.inicio) : resto)
      .replace(/(?:\s+|^)R\$\s*(?:[?*Xx…]+)?$/, '').trim();
    let valor = parteValor?.valor || null;
    if (valor !== null) {
      if (tipo === 'fatura') valor = -valor;
      else if (!/[+-]/.test(parteValor.bruto) && agrupado) valor = sinal === null ? null : Math.abs(valor) * sinal;
    }
    if (data && !dataNoInicio.ano && !dataNoInicio.anoTexto) semAno += 1;
    const parcela = lerParcela(descricao);
    movimentos.push(movimento({
      data: dataNoInicio ? data : dataBloco,
      descricao_original: descricao || null,
      valor_centavos: valor,
      metodo: tipo === 'fatura' ? 'credito' : null,
      parcela_numero: parcela?.numero ?? null,
      parcela_total: parcela?.total ?? null,
    }, l.linha, l.pagina));
  }

  for (const campo of ambiguos) delete declarados[campo];
  return { movimentos, declarados, periodo_declarado: inicio && fim ? { inicio, fim } : null, semAno, ambiguos };
}

export async function lerPdfDocumento(bytes, { tipo, mesReferencia, leituraAssistida = null }) {
  const { linhas, avisos, pendencias, usouOcr } = await textoLocal(bytes, { ocr: true });
  const detectado = tipoPeloTexto(linhas);
  if (detectado && detectado !== tipo) throw new ErroDePdf('o conteúdo indica ' + detectado + '. Confira o tipo e a conta de destino.');
  const mesDetectado = tipo === 'fatura' ? detectarMesReferencia(linhas.map((l) => l.texto)) : null;
  const mes = mesReferencia ?? (ehMesISO(mesDetectado) ? mesDetectado : null);
  const r = lerLinhas(linhas, { tipo, mesReferencia: mes });
  if (mes && !mesReferencia) avisos.push('Mês de referência ' + mes + ' foi DEDUZIDO do texto do PDF — confira antes de confirmar.');
  if (r.semAno && tipo === 'fatura') avisos.push(r.semAno + ' lançamento(s) vieram SEM ANO no PDF. Confira as datas perto da virada do ano.');
  if (r.ambiguos.size) pendencias.push('O PDF declara valores diferentes para o mesmo total. Confira o documento original.');
  if (usouOcr) pendencias.push('O PDF contém páginas lidas por OCR. Compare datas, descrições e valores com o original.');

  if (leituraAssistida && linhas.length && (!r.movimentos.length || r.movimentos.some((m) => !m.data || !m.valor_centavos || !m.descricao_original))) {
    try {
      const proposta = await leituraAssistida({ tipo, linhas });
      const assistidos = validarLeituraAssistida(proposta, {
        tipo, referencias: new Set(linhas.map((l) => referenciaDe({ referencia: l }))),
      });
      const combinados = new Map(r.movimentos.map((m) => [referenciaDe(m), m]));
      for (const assistido of assistidos) {
        const chave = referenciaDe(assistido);
        const local = combinados.get(chave);
        if (!local) {
          combinados.set(chave, assistido);
          continue;
        }
        const completo = { ...local };
        for (const campo of CAMPOS_MOVIMENTO) {
          if (local[campo] === null) completo[campo] = assistido[campo];
        }
        combinados.set(chave, completo);
      }
      r.movimentos = [...combinados.values()];
      pendencias.push('A leitura assistida propôs estes lançamentos. Compare cada linha com o documento original.');
    } catch {
      pendencias.push('A leitura assistida falhou na validação. Confira a leitura local.');
    }
  }

  if (!r.movimentos.length) pendencias.push('Nenhum lançamento reconhecido. Confira as páginas ou tente outro formato.');
  return { ...r, moeda: 'BRL', mesReferencia: mes, avisos, pendencias, leitura: usouOcr ? 'ocr' : 'texto' };
}
