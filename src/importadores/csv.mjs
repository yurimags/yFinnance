/**
 * csv.mjs — leitor de CSV com detecção e mapeamento assistido.
 *
 * Secao 7.2: "não hardcode colunas". Os layouts de extrato e de fatura são
 * diferentes entre si, mudam entre exportações, e o layout exato do Nubank
 * NÃO foi validado contra um arquivo real (README, pendência nº 2).
 *
 * Portanto: este módulo DETECTA e PROPÕE, e a confirmação é da tela. Ele
 * nunca decide sozinho qual coluna é o valor.
 */
import { paraCentavos, ErroMonetario } from '../core/money.mjs';
import { ehDataISO, montar } from '../core/datas.mjs';
import { camposIlegiveis, movimento } from './documento.mjs';

// Limites de estrutura, além do teto de bytes: separadores vazios também
// consomem memória quando viram arrays e células. Contam inclusive linhas vazias.
export const LIMITES_CSV = Object.freeze({ bytes: 10 * 1024 * 1024, linhas: 100000, colunas: 256, celulas: 500000 });

export class ErroDeCsv extends Error {
  constructor(mensagem, { linha = null } = {}) {
    super(mensagem);
    this.name = 'ErroDeCsv';
    this.linha = linha;
    this.status = 400;
  }
}

/** Decodifica respeitando BOM e caindo para latin1 quando UTF-8 falha. */
export function decodificar(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return { texto: buffer.subarray(3).toString('utf8'), encoding: 'utf8-bom' };
  }
  const utf8 = buffer.toString('utf8');
  if (utf8.includes('�')) return { texto: buffer.toString('latin1'), encoding: 'latin1' };
  return { texto: utf8, encoding: 'utf8' };
}

/** Delimitador por contagem fora de aspas, nas primeiras linhas. */
export function detectarDelimitador(texto) {
  const inicio = texto.slice(0, 64 * 1024);
  const amostra = inicio.split(/\r?\n/, 8).join('\n');
  const candidatos = [';', ',', '\t', '|'];
  let melhor = ',';
  let melhorPontuacao = -1;

  for (const d of candidatos) {
    const linhas = amostra.split('\n').filter((l) => l.trim());
    const contagens = linhas.map((l) => contarFora(l, d));
    if (contagens.length === 0 || contagens[0] === 0) continue;
    // Boa escolha = muitas ocorrências E mesma contagem em todas as linhas.
    const consistente = contagens.every((c) => c === contagens[0]);
    const pontuacao = contagens[0] * (consistente ? 10 : 1);
    if (pontuacao > melhorPontuacao) { melhorPontuacao = pontuacao; melhor = d; }
  }
  return melhor;
}

function contarFora(linha, delim) {
  let n = 0;
  let aspas = false;
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i];
    if (c === '"') { if (aspas && linha[i + 1] === '"') i++; else aspas = !aspas; } else if (c === delim && !aspas) n++;
  }
  return n;
}

/** Parser RFC 4180: aspas, aspas escapadas e quebra de linha dentro do campo. */
export function analisar(texto, delimitador, numerosLinhas = null) {
  const linhas = [];
  let partes = [];
  let inicioTrecho = 0;
  let linha = [];
  let aspas = false;
  let numero = 1;
  let inicioLinha = 1;
  let totalLinhas = 0;
  let totalCelulas = 0;
  const trecho = (fim) => { if (fim > inicioTrecho) partes.push(texto.slice(inicioTrecho, fim)); };
  const concluirCampo = (fim) => {
    if (linha.length >= LIMITES_CSV.colunas) throw new ErroDeCsv(`CSV excede o limite de ${LIMITES_CSV.colunas} colunas; divida o arquivo`, { linha: inicioLinha });
    if (++totalCelulas > LIMITES_CSV.celulas) throw new ErroDeCsv(`CSV excede o limite de ${LIMITES_CSV.celulas} células; divida o arquivo`, { linha: inicioLinha });
    trecho(fim);
    linha.push(partes.join('').trim());
    partes = [];
    inicioTrecho = fim + 1;
  };
  const concluirLinha = (fim) => {
    if (++totalLinhas > LIMITES_CSV.linhas) throw new ErroDeCsv(`CSV excede o limite de ${LIMITES_CSV.linhas} linhas; divida o arquivo`, { linha: inicioLinha });
    concluirCampo(fim);
    if (linha.some(Boolean)) {
      linhas.push(linha);
      numerosLinhas?.push(inicioLinha);
    }
    linha = [];
  };

  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"') {
        trecho(i);
        if (texto[i + 1] === '"') { partes.push('"'); i++; } else aspas = false;
        inicioTrecho = i + 1;
      } else {
        if (c === '\n') numero += 1;
      }
      continue;
    }
    if (c === '"') { trecho(i); inicioTrecho = i + 1; aspas = true; continue; }
    if (c === delimitador) { concluirCampo(i); continue; }
    if (c === '\r') { trecho(i); inicioTrecho = i + 1; continue; }
    if (c === '\n') { concluirLinha(i); inicioLinha = ++numero; }
  }
  if (inicioTrecho < texto.length || partes.length || linha.length) concluirLinha(texto.length);

  if (aspas) throw new ErroDeCsv('o arquivo termina com aspas abertas — provavelmente está truncado');

  return linhas;
}

// ---------------------------------------------------------------------------
// Datas
// ---------------------------------------------------------------------------

/**
 * Converte data de CSV. Tenta, nesta ordem: ISO, DD/MM/AAAA, DD-MM-AAAA,
 * DD/MM/AA. `MM/DD/AAAA` é DELIBERADAMENTE recusado quando ambíguo.
 *
 * 03/04/2026 é 3 de abril (pt-BR) ou 4 de março (en-US)? Sem saber o layout,
 * adivinhar troca o mês de um lançamento em silêncio — e é por isso que a tela
 * mostra a data já convertida na pré-visualização, para eu conferir.
 */
export function lerData(bruto, { formato = 'auto' } = {}) {
  const s = String(bruto ?? '').trim();
  if (!s) return null;

  if (ehDataISO(s.slice(0, 10))) return s.slice(0, 10);

  const m = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/.exec(s);
  if (m) {
    let [, a, b, ano] = m;
    if (ano.length === 2) ano = `20${ano}`;
    const primeiro = Number(a);
    const segundo = Number(b);

    if (formato === 'MDY') return tentarMontar(Number(ano), primeiro, segundo);
    if (formato === 'DMY') return tentarMontar(Number(ano), segundo, primeiro);

    // auto: se o primeiro número não pode ser mês, é dia — pt-BR.
    if (primeiro > 12) return tentarMontar(Number(ano), segundo, primeiro);
    if (segundo > 12) return tentarMontar(Number(ano), primeiro, segundo); // MDY inequívoco
    return tentarMontar(Number(ano), segundo, primeiro); // ambíguo: pt-BR é o padrão do app
  }

  const comMes = /^(\d{1,2})\s+de\s+([a-zç]+)\.?\s+de\s+(\d{4})/i.exec(s);
  if (comMes) {
    const meses = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    const idx = meses.indexOf(comMes[2].slice(0, 3).toLowerCase());
    if (idx >= 0) return tentarMontar(Number(comMes[3]), idx + 1, Number(comMes[1]));
  }

  return null;
}

function tentarMontar(ano, mes, dia) {
  try {
    return montar(ano, mes, dia);
  } catch {
    return null;
  }
}

/** true quando `DD/MM` e `MM/DD` dariam datas diferentes e ambas existem. */
export function dataAmbigua(bruto) {
  const m = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/.exec(String(bruto ?? '').trim());
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return a <= 12 && b <= 12 && a !== b;
}

// ---------------------------------------------------------------------------
// Detecção de colunas
// ---------------------------------------------------------------------------

const PISTAS = {
  data: ['data', 'date', 'dt', 'data da compra', 'data do lancamento', 'data lancamento', 'data de compra'],
  descricao: ['descricao', 'description', 'historico', 'histórico', 'detalhe', 'estabelecimento', 'titulo', 'title', 'lancamento', 'memo'],
  valor: ['valor', 'amount', 'value', 'quantia', 'montante', 'valor (r$)', 'valor em r$'],
  entrada: ['entrada', 'credito', 'crédito', 'receita', 'deposito'],
  saida: ['saida', 'saída', 'debito', 'débito', 'despesa', 'retirada'],
  identificador: ['id', 'identificador', 'fitid', 'transaction id', 'codigo', 'código'],
  categoria: ['categoria', 'category', 'tipo'],
  contraparte: ['contraparte', 'beneficiario', 'beneficiário', 'favorecido', 'pagador', 'destino'],
  parcela: ['parcela', 'parcelas', 'installment'],
};

const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export function tipoCsv(linhas) {
  const colunas = new Set((linhas[0] ?? []).map(semAcento));
  if (colunas.has('date') && colunas.has('title') && colunas.has('amount')) return 'fatura';
  if (colunas.has('data') && colunas.has('valor') && colunas.has('identificador') && colunas.has('descricao')) return 'extrato';
  return null;
}

/** Um cabeçalho é provável quando nenhuma célula da 1ª linha parece data/valor. */
export function pareceCabecalho(linhas) {
  if (linhas.length < 2) return false;
  const primeira = linhas[0];
  const temDado = primeira.some((c) => lerData(c) !== null || ehValorMonetario(c));
  if (temDado) return false;
  return primeira.some((c) => Object.values(PISTAS).flat().includes(semAcento(c)));
}

function ehValorMonetario(c) {
  const s = String(c ?? '').trim();
  if (!s || !/[0-9]/.test(s)) return false;
  if (!/^[R$\s\-+()0-9.,]+$/i.test(s)) return false;
  try {
    paraCentavos(s);
    return true;
  } catch (e) {
    return !(e instanceof ErroMonetario) ? false : false;
  }
}

/**
 * Propõe o mapeamento campo → índice de coluna.
 *
 * A proposta usa o cabeçalho quando existe e, na ausência dele, o CONTEÚDO:
 * a coluna que converte em data em quase toda linha é a data; a que converte
 * em dinheiro é o valor. Nada disso é aplicado sozinho — é sugestão de tela.
 */
export function proporMapeamento(linhas, { temCabecalho = null } = {}) {
  const comCabecalho = temCabecalho ?? pareceCabecalho(linhas);
  const cabecalho = comCabecalho ? linhas[0] : [];
  const dados = comCabecalho ? linhas.slice(1) : linhas;
  const amostra = dados.slice(0, 40);
  let nColunas = 0;
  for (const linha of linhas) nColunas = Math.max(nColunas, linha.length);

  const mapa = {};
  const confianca = {};

  // 1) Pelo nome do cabeçalho.
  if (comCabecalho) {
    cabecalho.forEach((nome, i) => {
      const n = semAcento(nome);
      for (const [campo, pistas] of Object.entries(PISTAS)) {
        if (mapa[campo] !== undefined) continue;
        if (pistas.some((p) => n === p || (p.length > 2 && n.includes(p)))) {
          mapa[campo] = i;
          confianca[campo] = 'cabeçalho';
        }
      }
    });
  }

  // 2) Pelo conteúdo, para o que ficou faltando.
  const taxa = (i, fn) => (amostra.length ? amostra.filter((l) => fn(l[i])).length / amostra.length : 0);

  if (mapa.data === undefined) {
    let melhor = -1;
    let melhorTaxa = 0.6;
    for (let i = 0; i < nColunas; i++) {
      const t = taxa(i, (c) => lerData(c) !== null);
      if (t > melhorTaxa) { melhorTaxa = t; melhor = i; }
    }
    if (melhor >= 0) { mapa.data = melhor; confianca.data = `conteúdo (${Math.round(melhorTaxa * 100)}%)`; }
  }

  if (mapa.valor === undefined && mapa.entrada === undefined) {
    let melhor = -1;
    let melhorTaxa = 0.6;
    for (let i = 0; i < nColunas; i++) {
      if (i === mapa.data) continue;
      const t = taxa(i, ehValorMonetario);
      if (t > melhorTaxa) { melhorTaxa = t; melhor = i; }
    }
    if (melhor >= 0) { mapa.valor = melhor; confianca.valor = `conteúdo (${Math.round(melhorTaxa * 100)}%)`; }
  }

  if (mapa.descricao === undefined) {
    // A coluna de texto mais longa, tirando as já usadas.
    const usadas = new Set(Object.values(mapa));
    let melhor = -1;
    let melhorMedia = 2;
    for (let i = 0; i < nColunas; i++) {
      if (usadas.has(i)) continue;
      const media = amostra.reduce((a, l) => a + String(l[i] ?? '').length, 0) / (amostra.length || 1);
      const ehTexto = taxa(i, (c) => c && !ehValorMonetario(c) && lerData(c) === null) > 0.7;
      if (ehTexto && media > melhorMedia) { melhorMedia = media; melhor = i; }
    }
    if (melhor >= 0) { mapa.descricao = melhor; confianca.descricao = 'conteúdo (coluna de texto)'; }
  }

  const problemas = [];
  if (mapa.data === undefined) problemas.push('não identifiquei a coluna de DATA');
  if (mapa.valor === undefined && (mapa.entrada === undefined || mapa.saida === undefined)) {
    problemas.push('não identifiquei a coluna de VALOR (nem o par entrada/saída)');
  }
  if (mapa.descricao === undefined) problemas.push('não identifiquei a coluna de DESCRIÇÃO');

  const ambiguas = mapa.data !== undefined ? amostra.filter((l) => dataAmbigua(l[mapa.data])).length : 0;

  return {
    temCabecalho: comCabecalho,
    cabecalho,
    nColunas,
    mapeamento: mapa,
    confianca,
    problemas,
    datasAmbiguas: ambiguas,
    amostra: linhas.slice(0, 6),
  };
}

// ---------------------------------------------------------------------------
// Aplicação do mapeamento
// ---------------------------------------------------------------------------

/**
 * Converte as linhas em lançamentos usando o mapeamento confirmado.
 *
 * `inverterSinal` existe porque fatura de cartão costuma listar a compra como
 * valor POSITIVO (é o quanto você deve), enquanto neste app despesa é
 * NEGATIVA. Quem decide é a tela, não o parser.
 */
export function aplicar(linhas, {
  mapeamento, temCabecalho = true, formatoData = 'auto', inverterSinal = false, numerosLinhas = null,
}) {
  if (mapeamento.data === undefined) throw new ErroDeCsv('mapeamento sem coluna de data');
  const dados = temCabecalho ? linhas.slice(1) : linhas;

  const lancamentos = [];
  const movimentos = [];
  const rejeitadas = [];

  dados.forEach((linha, i) => {
    const indice = i + (temCabecalho ? 1 : 0);
    const numeroLinha = numerosLinhas?.[indice] ?? indice + 1;
    const data = lerData(linha[mapeamento.data], { formato: formatoData });
    const problemas = [];
    if (!data) problemas.push('data ilegível');
    let valor = null;
    try {
      if (mapeamento.valor !== undefined) {
        valor = paraCentavos(String(linha[mapeamento.valor] ?? ''));
      } else {
        const ent = String(linha[mapeamento.entrada] ?? '').trim();
        const sai = String(linha[mapeamento.saida] ?? '').trim();
        if (ent && ent !== '0' && ent !== '0,00') valor = Math.abs(paraCentavos(ent));
        else if (sai && sai !== '0' && sai !== '0,00') valor = -Math.abs(paraCentavos(sai));
        else problemas.push('entrada e saída vazias');
      }
    } catch (e) {
      problemas.push(e.message);
    }

    if (valor === 0) {
      problemas.push('valor zero');
      valor = null;
    }
    if (inverterSinal && valor !== null) valor = -valor;

    const descricao = String(linha[mapeamento.descricao] ?? '').trim() || null;
    const parcelaBruta = mapeamento.parcela !== undefined ? String(linha[mapeamento.parcela] ?? '') : '';
    const parcela = lerParcela(parcelaBruta) ?? lerParcela(descricao);

    const l = {
      data,
      valor_centavos: valor,
      descricao_original: descricao,
      contraparte: mapeamento.contraparte !== undefined ? String(linha[mapeamento.contraparte] ?? '').trim() : '',
      fitid: mapeamento.identificador !== undefined ? String(linha[mapeamento.identificador] ?? '').trim() || null : null,
      categoria_sugerida: mapeamento.categoria !== undefined ? String(linha[mapeamento.categoria] ?? '').trim() : '',
      parcela_numero: parcela?.numero ?? null,
      parcela_total: parcela?.total ?? null,
      linha: numeroLinha,
    };
    const normalizado = movimento(l, numeroLinha);
    movimentos.push(normalizado);
    if (camposIlegiveis(normalizado).length) {
      rejeitadas.push({ linha: numeroLinha, motivo: problemas.join(', ') || 'descrição ilegível', bruto: linha });
    } else {
      lancamentos.push(l);
    }
  });

  const datas = lancamentos.map((l) => l.data).sort();
  return {
    lancamentos,
    movimentos,
    rejeitadas,
    periodo: { inicio: datas[0] ?? null, fim: datas.at(-1) ?? null },
  };
}

/** "3/10", "Parcela 3 de 10", "3 de 10" → { numero: 3, total: 10 } */
export function lerParcela(texto) {
  const s = String(texto ?? '');
  const barra = /(?:^|\s)(\d{1,2})\s*\/\s*(\d{1,2})(?:\s|$)/.exec(s);
  if (barra) {
    const numero = Number(barra[1]);
    const total = Number(barra[2]);
    if (total >= 2 && total <= 99 && numero >= 1 && numero <= total) return { numero, total };
  }
  const porExtenso = /(\d{1,2})\s+de\s+(\d{1,2})/i.exec(s);
  if (porExtenso) {
    const numero = Number(porExtenso[1]);
    const total = Number(porExtenso[2]);
    if (total >= 2 && total <= 99 && numero >= 1 && numero <= total) return { numero, total };
  }
  return null;
}

/** Assinatura do layout, para reencontrar o perfil na próxima importação. */
export function assinatura(linhas, delimitador) {
  const primeira = (linhas[0] ?? []).map((c) => semAcento(c)).join('|');
  return `${delimitador}::${linhas[0]?.length ?? 0}::${primeira}`;
}

export function lerCsv(entrada, { delimitador = null } = {}) {
  const buffer = Buffer.isBuffer(entrada) ? entrada : Buffer.from(String(entrada), 'utf8');
  if (buffer.length > LIMITES_CSV.bytes) throw new ErroDeCsv('CSV excede o limite de 10 MiB; divida o arquivo');
  const { texto, encoding } = decodificar(buffer);
  if (!texto.trim()) throw new ErroDeCsv('arquivo vazio');

  const d = delimitador ?? detectarDelimitador(texto);
  const numerosLinhas = [];
  const linhas = analisar(texto, d, numerosLinhas);
  if (linhas.length === 0) throw new ErroDeCsv('nenhuma linha com conteúdo');

  return { encoding, delimitador: d, linhas, numerosLinhas, assinatura: assinatura(linhas, d) };
}
