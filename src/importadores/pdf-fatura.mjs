/**
 * pdf-fatura.mjs — extração de texto de PDF e leitura de fatura de cartão.
 *
 * Restrição 2.6 (dependência mínima): não há biblioteca de PDF aqui. O
 * `node:zlib` da stdlib resolve o `FlateDecode`, que é o único filtro que os
 * geradores de fatura usam na prática, e os operadores de texto do PDF são
 * poucos. O que se perde: PDF cifrado, fonte CID com codificação própria e
 * PDF que é imagem escaneada — todos DETECTADOS e reportados, nunca lidos
 * pela metade em silêncio.
 *
 * ⚠️ TODO(validar): NADA aqui foi conferido contra uma fatura real do Nubank.
 * Os padrões de linha abaixo vêm do formato genérico de fatura brasileira.
 * A tela mostra tudo o que foi extraído para conferência antes de gravar, e
 * a pré-visualização é obrigatória — mas confira lançamento a lançamento na
 * primeira importação. Ver README, pendência de validação nº 3.
 */
import zlib from 'node:zlib';
import { montar, ehDataISO } from '../core/datas.mjs';
import { paraCentavos } from '../core/money.mjs';
import { lerParcela } from './csv.mjs';

export class ErroDePdf extends Error {
  constructor(mensagem, { dica = null } = {}) {
    super(mensagem);
    this.name = 'ErroDePdf';
    this.dica = dica;
  }
}

// ---------------------------------------------------------------------------
// Camada 1 — PDF para texto
// ---------------------------------------------------------------------------

/** Localiza `N M obj ... endobj` e devolve cada objeto cru. */
function objetos(buffer) {
  const bruto = buffer.toString('latin1');
  const lista = [];

  /**
   * ⛔ VARREDURA LINEAR, ancorada no `obj` (AUD-011, achado A9-03).
   *
   * Isto era `/(\d+)\s+(\d+)\s+obj\b/g` mais um `indexOf('endobj')` por
   * ocorrência, e tinha duas formas quadráticas que um arquivo de 10 MiB
   * transformava em horas de laço de eventos parado:
   *
   *   · uma sequência longa de dígitos: `\d+` a engolia, `\s+` falhava, e o
   *     recuo percorria tudo de novo a partir de CADA posição;
   *   · milhares de `1 0 obj` sem `endobj` (ou com um só, lá no fim): cada
   *     abertura relia o arquivo até o fim.
   *
   * Aqui acha-se o `obj` com `indexOf` e leem-se os dois números PARA TRÁS, uma
   * vez; e o cursor salta para depois do `endobj` do objeto aceito.
   *
   * ⚠️ Consequência do salto, e ela é desejada: um `N G obj` que apareça DENTRO
   * de um objeto (texto de um stream sem compressão, ou um objeto que o gerador
   * esqueceu de fechar) deixa de ser lido como um segundo objeto sobreposto. O
   * stream dele já é o do objeto de fora, e antes saía duas vezes.
   */
  const ehDigito = (c) => c >= 48 && c <= 57;
  const ehEspaco = (c) => c === 32 || (c >= 9 && c <= 13) || c === 160;
  const ehDePalavra = (c) => ehDigito(c) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;

  let de = 0;      // de onde procurar o próximo `obj`
  let piso = 0;    // a leitura para trás nunca passa do fim do objeto anterior
  for (;;) {
    const p = bruto.indexOf('obj', de);
    if (p === -1) break;
    de = p + 3;
    if (ehDePalavra(bruto.charCodeAt(p + 3))) continue; // `obj\b`

    // Para trás: espaço, geração, espaço, número. Cada trecho exige ao menos um.
    let i = p - 1;
    let marco = i;
    while (i >= piso && ehEspaco(bruto.charCodeAt(i))) i -= 1;
    if (i === marco) continue;
    marco = i;
    while (i >= piso && ehDigito(bruto.charCodeAt(i))) i -= 1;
    if (i === marco) continue;
    marco = i;
    while (i >= piso && ehEspaco(bruto.charCodeAt(i))) i -= 1;
    if (i === marco) continue;
    const fimDoNumero = i;
    while (i >= piso && ehDigito(bruto.charCodeAt(i))) i -= 1;
    if (i === fimDoNumero) continue;
    const inicio = i + 1;

    const fim = bruto.indexOf('endobj', inicio);
    if (fim === -1) break; // nenhum objeto daqui em diante tem fechamento
    lista.push({
      numero: Number(bruto.slice(inicio, fimDoNumero + 1)),
      inicio,
      corpo: bruto.slice(inicio, fim),
      deslocamento: inicio,
    });
    de = fim + 'endobj'.length;
    piso = de;
  }
  return { bruto, lista };
}

/**
 * Tetos de descompressão (AUD-011).
 *
 * `FlateDecode` comprime espaços na razão de ~1000:1: 64 KB viram 64 MB, e os
 * 10 MiB que o upload aceita pediriam ~10 GB antes de a instância cair. Uma
 * fatura de cartão em texto tem dezenas de KB por página; os tetos ficam duas
 * ordens de grandeza acima disso.
 */
const TETO_POR_STREAM = 16 * 1024 * 1024;
const TETO_POR_ARQUIVO = 50 * 1024 * 1024;

function inflarComTeto(dados, orcamento) {
  const maxOutputLength = Math.max(1, Math.min(TETO_POR_STREAM, orcamento.restante));
  const tentar = (fn) => {
    try {
      return fn(dados, { maxOutputLength });
    } catch (e) {
      if (e?.code === 'ERR_BUFFER_TOO_LARGE') {
        throw new ErroDePdf('este PDF é grande demais depois de descomprimido, e não foi lido', {
          dica: 'Faturas em texto são pequenas. Se o arquivo tem imagens ou muitas páginas, exporte só a fatura do mês.',
        });
      }
      return null;
    }
  };
  const saida = tentar(zlib.inflateSync) ?? tentar(zlib.inflateRawSync);
  if (saida) orcamento.restante -= saida.length;
  return saida;
}

/** Descomprime o stream de um objeto, quando houver e quando for FlateDecode. */
function conteudoDoStream(buffer, bruto, obj, orcamento) {
  const marcaStream = obj.corpo.indexOf('stream');
  if (marcaStream === -1) return null;

  const dicionario = obj.corpo.slice(0, marcaStream);
  if (/\/Image\b/.test(dicionario)) return null;

  let inicio = obj.deslocamento + marcaStream + 'stream'.length;
  if (bruto[inicio] === '\r') inicio += 1;
  if (bruto[inicio] === '\n') inicio += 1;

  // ⚠️ Uma busca que não acha `endstream` vale para tudo o que vem DEPOIS dela:
  // sem lembrar disso, cada objeto com `stream` e sem fechamento relia o
  // arquivo até o fim (revisão final da AUD-011: 430 KB levavam 2 s, e dobrar
  // quadruplicava).
  if (orcamento.semEndstreamAPartirDe !== undefined && inicio >= orcamento.semEndstreamAPartirDe) return null;
  const fimRelativo = bruto.indexOf('endstream', inicio);
  if (fimRelativo === -1) {
    orcamento.semEndstreamAPartirDe = inicio;
    return null;
  }
  const dados = buffer.subarray(inicio, fimRelativo);

  const filtros = /\/Filter\s*(\[[^\]]*\]|\/\w+)/.exec(dicionario)?.[1] ?? '';

  if (/FlateDecode/.test(filtros)) {
    // O teto estourado LANÇA `ErroDePdf`; stream corrompido continua sendo `null`.
    return inflarComTeto(dados, orcamento)?.toString('latin1') ?? null;
  }
  if (!filtros) return dados.toString('latin1');
  // ASCIIHex, LZW, DCT e afins: não suportados, e dizer isso é melhor que
  // devolver lixo.
  return null;
}

function decodificarLiteral(s) {
  let saida = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== '\\') { saida += c; continue; }
    const p = s[++i];
    if (p === undefined) break;
    if (p === 'n') saida += '\n';
    else if (p === 'r') saida += '\r';
    else if (p === 't') saida += '\t';
    else if (p === 'b') saida += '\b';
    else if (p === 'f') saida += '\f';
    else if (p === '\n') { /* continuação de linha */ }
    else if (/[0-7]/.test(p)) {
      let oct = p;
      while (oct.length < 3 && /[0-7]/.test(s[i + 1] ?? '')) oct += s[++i];
      saida += String.fromCharCode(parseInt(oct, 8));
    } else saida += p;
  }
  return saida;
}

function decodificarHex(s) {
  const limpo = s.replace(/[^0-9a-fA-F]/g, '');
  let saida = '';
  // Hex de 4 dígitos é UTF-16BE (fonte CID); de 2, byte simples.
  if (limpo.length % 4 === 0 && /^(00|20|30|D8)/i.test(limpo)) {
    for (let i = 0; i < limpo.length; i += 4) saida += String.fromCharCode(parseInt(limpo.slice(i, i + 4), 16));
    return saida;
  }
  for (let i = 0; i + 1 < limpo.length; i += 2) saida += String.fromCharCode(parseInt(limpo.slice(i, i + 2), 16));
  return saida;
}

/**
 * Percorre um content stream e reconstrói as linhas visuais.
 *
 * A posição vertical vem de `Td`/`TD`/`Tm`/`T*`. Fragmentos com o mesmo Y
 * pertencem à mesma linha visual — é assim que "03 AGO  MERCADO  89,90"
 * volta a ser uma linha, mesmo tendo sido desenhado em três operações.
 */
function linhasDoStream(conteudo) {
  const fragmentos = [];
  let x = 0;
  let y = 0;
  let baseX = 0;
  let baseY = 0;
  let entrelinha = 12; // sobrescrita por `TL` quando o PDF a declara

  // A varredura é caractere a caractere, explícita, porque um regex único para
  // content stream de PDF fica impossível de conferir.
  const tokens = conteudo;
  let i = 0;
  const n = tokens.length;

  const empurrar = (txt) => {
    if (!txt) return;
    fragmentos.push({ y: Math.round(y * 10) / 10, x, texto: txt });
  };

  while (i < n) {
    const c = tokens[i];

    if (c === '(') {
      let j = i + 1;
      let profundidade = 1;
      let cru = '';
      while (j < n && profundidade > 0) {
        if (tokens[j] === '\\') { cru += tokens[j] + (tokens[j + 1] ?? ''); j += 2; continue; }
        if (tokens[j] === '(') profundidade += 1;
        if (tokens[j] === ')') { profundidade -= 1; if (profundidade === 0) break; }
        cru += tokens[j];
        j += 1;
      }
      empurrar(decodificarLiteral(cru));
      i = j + 1;
      continue;
    }

    if (c === '<' && tokens[i + 1] !== '<') {
      const fim = tokens.indexOf('>', i);
      if (fim === -1) break;
      empurrar(decodificarHex(tokens.slice(i + 1, fim)));
      i = fim + 1;
      continue;
    }

    // Operadores de posição: leia os números que vieram antes.
    //
    // ⚠️ O fim do operador é `(?![A-Za-z0-9])`, e NÃO `\b`. Com `\b`, o
    // operador `T*` nunca era reconhecido: `*` não é caractere de palavra, e
    // `\b` depois dele exige que o PRÓXIMO caractere seja — mas depois de `T*`
    // vem sempre espaço ou quebra de linha. O efeito era que a fatura inteira
    // virava UMA linha, e a leitura terminava em "não reconheci nenhuma linha
    // de lançamento". `T*` é o operador de nova linha mais comum em PDF
    // gerado, então isso valia para a maioria das faturas (ADR-0021).
    // ⚠️ O `slice` + regex só roda quando o caractere pode COMEÇAR um operador
    // (T, B ou E). Rodá-lo em toda posição custava ~34 ms por MB de stream.
    const cc = tokens.charCodeAt(i);
    const op = cc === 84 || cc === 66 || cc === 69
      ? /^(T\*|TD|Td|Tm|TL|BT|ET)(?![A-Za-z0-9])/.exec(tokens.slice(i, i + 4))
      : null;
    if (op && (i === 0 || /[\s\]>)]/.test(tokens[i - 1]))) {
      const antes = tokens.slice(Math.max(0, i - 120), i);
      const nums = (antes.match(/-?\d*\.?\d+/g) ?? []).map(Number);
      if (op[1] === 'Td' || op[1] === 'TD') {
        const [dx, dy] = nums.slice(-2);
        if (Number.isFinite(dx) && Number.isFinite(dy)) { baseX += dx; baseY += dy; x = baseX; y = baseY; }
      } else if (op[1] === 'Tm') {
        const seis = nums.slice(-6);
        if (seis.length === 6) { baseX = seis[4]; baseY = seis[5]; x = baseX; y = baseY; }
      } else if (op[1] === 'TL') {
        // Entrelinha declarada pelo próprio PDF. É ela que `T*` consome.
        const tl = nums.at(-1);
        if (Number.isFinite(tl) && tl > 0) entrelinha = tl;
      } else if (op[1] === 'T*') {
        baseY -= entrelinha;
        y = baseY;
        x = baseX;
      } else if (op[1] === 'BT') {
        baseX = 0; baseY = 0;
      }
      i += op[1].length;
      continue;
    }

    i += 1;
  }

  // Agrupa por Y (do topo para baixo: Y maior primeiro no espaço do PDF).
  const porLinha = new Map();
  for (const f of fragmentos) {
    if (!porLinha.has(f.y)) porLinha.set(f.y, []);
    porLinha.get(f.y).push(f);
  }

  return [...porLinha.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([, frags]) => frags.sort((a, b) => a.x - b.x).map((f) => f.texto).join(' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);
}

/** PDF → linhas de texto. Lança com dica clara quando não dá para ler. */
export function extrairTexto(buffer) {
  if (!Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer);
  if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw new ErroDePdf('o arquivo não começa com %PDF- — não é um PDF', { dica: 'Confira se exportou o arquivo certo.' });
  }

  const { bruto, lista } = objetos(buffer);

  if (/\/Encrypt\b/.test(bruto)) {
    throw new ErroDePdf('este PDF está protegido por senha ou criptografado', {
      dica: 'Abra o PDF, imprima como novo PDF sem proteção, e importe o novo arquivo.',
    });
  }

  const linhas = [];
  let streamsLidos = 0;
  let streamsIgnorados = 0;

  // O orçamento de descompressão é do ARQUIVO: muitos streams médios somam.
  const orcamento = { restante: TETO_POR_ARQUIVO };

  for (const obj of lista) {
    const conteudo = conteudoDoStream(buffer, bruto, obj, orcamento);
    if (conteudo === null) {
      if (obj.corpo.includes('stream')) streamsIgnorados += 1;
      continue;
    }
    if (!/\bTj\b|\bTJ\b|\bTd\b|\bTm\b/.test(conteudo)) continue;
    streamsLidos += 1;
    linhas.push(...linhasDoStream(conteudo));
  }

  if (linhas.length === 0) {
    throw new ErroDePdf('não encontrei texto neste PDF', {
      dica: streamsIgnorados > 0
        ? 'O arquivo pode ser um PDF de imagem (escaneado) ou usar um filtro não suportado. Se o texto não pode ser selecionado ao abrir o PDF, não há o que extrair.'
        : 'Se você consegue selecionar o texto ao abrir o PDF, envie o arquivo pela tela de importação para eu investigar o formato.',
    });
  }

  return { linhas, streamsLidos, streamsIgnorados, paginas: (bruto.match(/\/Type\s*\/Page\b/g) ?? []).length };
}

// ---------------------------------------------------------------------------
// Camada 2 — linhas de texto para lançamentos de fatura
// ---------------------------------------------------------------------------

const MESES_PT = {
  jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6,
  jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12,
};

/**
 * Deriva o ano de uma data SEM ano, a partir do mês de referência da fatura.
 *
 * ⚠️ Este é o ponto que a secao 7.2 destaca: o PDF frequentemente omite o ano,
 * e assumir "ano corrente" quebra na virada. Uma fatura de JANEIRO/2027 traz
 * compras de DEZEMBRO — que são de 2026. A regra usada aqui:
 *
 *   se o mês do lançamento for MAIOR que o mês de referência,
 *   o lançamento é do ano ANTERIOR.
 *
 * Ex.: referência 2027-01, lançamento "28 DEZ" → 2026-12-28.
 */
export function derivarAno(mesLancamento, mesReferencia) {
  const ano = Number(mesReferencia.slice(0, 4));
  const mesRef = Number(mesReferencia.slice(5, 7));
  return mesLancamento > mesRef ? ano - 1 : ano;
}

/** Acha o mês de referência declarado no próprio PDF, se houver. */
export function detectarMesReferencia(linhas) {
  const texto = linhas.join('\n');
  const comAno = /(?:fatura|vencimento|refer[eê]ncia)[^\n]{0,40}?(\d{2})\/(\d{4})/i.exec(texto);
  if (comAno) return `${comAno[2]}-${comAno[1]}`;

  const porExtenso = /(?:fatura|refer[eê]ncia)[^\n]{0,30}?(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç]*\s*(?:de\s*)?(\d{4})/i.exec(texto);
  if (porExtenso) {
    const m = MESES_PT[porExtenso[1].toLowerCase()];
    return `${porExtenso[2]}-${String(m).padStart(2, '0')}`;
  }

  const venc = /vencimento[^\n]{0,30}?(\d{2})\/(\d{2})\/(\d{4})/i.exec(texto);
  if (venc) return `${venc[3]}-${venc[2]}`;

  return null;
}

const RE_LANCAMENTO = [
  // "03 AGO  MERCADO XYZ  89,90"   |   "03 AGO MERCADO 1/3 89,90"
  /^(\d{1,2})\s+(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)[a-zç.]*\s+(.+?)\s+(-?\s?R?\$?\s?[\d.]+,\d{2})$/i,
  // "03/08  MERCADO XYZ  89,90"
  /^(\d{1,2})\/(\d{1,2})\s+(.+?)\s+(-?\s?R?\$?\s?[\d.]+,\d{2})$/,
  // "03/08/2026  MERCADO XYZ  89,90"
  /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(.+?)\s+(-?\s?R?\$?\s?[\d.]+,\d{2})$/,
];

const IGNORAR = /^(saldo|total|subtotal|limite|pagamento efetuado|encargos|resumo|fatura|vencimento|p[aá]gina|linha digit[aá]vel|central de|www\.|cnpj)/i;

/**
 * Lê uma fatura de cartão em PDF.
 *
 * Sinal importante: os valores em fatura são o quanto você DEVE — positivos no
 * papel. Aqui despesa é NEGATIVA, então o sinal é invertido, exceto quando a
 * linha já vem negativa (estorno/crédito), que vira entrada.
 */
export function lerPdfFatura(buffer, { mesReferencia = null } = {}) {
  const extraido = extrairTexto(buffer);
  return lerLinhasFatura(extraido.linhas, {
    ...extraido, mesReferencia, exigirReferencia: true,
  });
}

export function lerLinhasFatura(linhas, {
  mesReferencia = null, paginas = null, streamsIgnorados = 0, exigirReferencia = false,
} = {}) {
  const mesRef = mesReferencia ?? detectarMesReferencia(linhas);
  const avisos = [];
  if (!mesRef && exigirReferencia) {
    throw new ErroDePdf('não consegui descobrir o mês de referência desta fatura', {
      dica: 'Informe o mês na tela de importação (campo "mês de referência"). Sem ele, não há como derivar o ano dos lançamentos que vêm sem ano.',
    });
  }
  if (mesRef && !mesReferencia) avisos.push(`Mês de referência ${mesRef} foi DEDUZIDO do texto do PDF — confira antes de confirmar.`);
  if (streamsIgnorados > 0) avisos.push(`${streamsIgnorados} bloco(s) do PDF usam um filtro não suportado e foram ignorados. Se faltar lançamento, é aqui.`);

  const lancamentos = [];
  let semAno = 0;
  let semReferencia = 0;

  for (const linha of linhas) {
    if (IGNORAR.test(linha)) continue;

    let data = null;
    let descricao = null;
    let valorBruto = null;

    const comMes = RE_LANCAMENTO[0].exec(linha);
    const comBarraAno = RE_LANCAMENTO[2].exec(linha);
    const comBarra = RE_LANCAMENTO[1].exec(linha);

    if (comBarraAno) {
      data = tentar(Number(comBarraAno[3]), Number(comBarraAno[2]), Number(comBarraAno[1]));
      descricao = comBarraAno[4];
      valorBruto = comBarraAno[5];
    } else if (comMes && mesRef) {
      const mes = MESES_PT[comMes[2].slice(0, 3).toLowerCase()];
      if (!mes) continue;
      semAno += 1;
      data = tentar(derivarAno(mes, mesRef), mes, Number(comMes[1]));
      descricao = comMes[3];
      valorBruto = comMes[4];
    } else if (comBarra && mesRef) {
      const mes = Number(comBarra[2]);
      semAno += 1;
      data = tentar(derivarAno(mes, mesRef), mes, Number(comBarra[1]));
      descricao = comBarra[3];
      valorBruto = comBarra[4];
    } else {
      if (comMes || comBarra) semReferencia += 1;
      continue;
    }

    if (!data) continue;

    let valor;
    try {
      valor = paraCentavos(String(valorBruto).replace(/\s/g, ''));
    } catch {
      continue;
    }
    if (valor === 0) continue;

    // Fatura lista compra como positivo; aqui despesa é negativa.
    const valorFinal = -valor;
    const parcela = lerParcela(descricao);

    lancamentos.push({
      data,
      valor_centavos: valorFinal,
      descricao_original: descricao.trim(),
      contraparte: '',
      fitid: null,
      metodo: 'credito',
      parcela_numero: parcela?.numero ?? null,
      parcela_total: parcela?.total ?? null,
    });
  }

  if (lancamentos.length === 0) {
    throw new ErroDePdf('extraí o texto do PDF, mas não reconheci nenhuma linha de lançamento', {
      dica: 'O layout desta fatura é diferente do esperado. Exporte o CSV da fatura, se disponível, ou lance manualmente.',
    });
  }

  if (semReferencia > 0) {
    avisos.push(semReferencia + ' compra(s) com data abreviada precisam ser incluídas na revisão.');
  }
  if (semAno > 0) {
    avisos.push(`${semAno} lançamento(s) vieram SEM ANO no PDF. O ano foi derivado do mês de referência ${mesRef} — confira os que estiverem perto da virada do ano.`);
  }

  const datas = lancamentos.map((l) => l.data).sort();
  return {
    formato: 'pdf_fatura',
    mesReferencia: mesRef,
    paginas,
    linhasLidas: linhas.length,
    lancamentos,
    periodo: { inicio: datas[0] ?? null, fim: datas.at(-1) ?? null },
    avisos,
    confianca: semAno > 0 ? 'media' : 'alta',
  };
}

function tentar(ano, mes, dia) {
  try {
    const iso = montar(ano, mes, dia);
    return ehDataISO(iso) ? iso : null;
  } catch {
    return null;
  }
}
