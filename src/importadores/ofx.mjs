/**
 * ofx.mjs — parser de OFX, nos dois dialetos.
 *
 * OFX 1.x é SGML: as tags não fecham (`<TRNAMT>-12.34` e acabou). OFX 2.x é
 * XML bem formado. O mesmo arquivo pode vir de qualquer um dos dois, então o
 * parser normaliza SGML para tags fechadas antes de percorrer.
 *
 * Encoding: o cabeçalho declara `CHARSET`/`ENCODING`, mas nem todo emissor é
 * honesto. A detecção abaixo confere o resultado e cai para ISO-8859-1 quando
 * a decodificação UTF-8 produz o caractere de substituição.
 */

import { movimento } from './documento.mjs';
import { lerParcela } from './csv.mjs';

export class ErroDeOfx extends Error {
  constructor(mensagem, { linha = null } = {}) {
    super(mensagem);
    this.name = 'ErroDeOfx';
    this.linha = linha;
  }
}

/**
 * Decodifica o buffer respeitando o cabeçalho e, principalmente, o resultado.
 * Um OFX latino declarado como UTF-8 existe no mundo real.
 */
export function decodificar(buffer) {
  const amostra = buffer.subarray(0, 2048).toString('latin1');
  const declarado = /CHARSET:\s*([\w-]+)/i.exec(amostra)?.[1]
    ?? /encoding\s*=\s*"([\w-]+)"/i.exec(amostra)?.[1]
    ?? null;

  const ehLatino = declarado && /1252|8859|LATIN/i.test(declarado);
  if (ehLatino) return { texto: buffer.toString('latin1'), encoding: 'latin1', declarado };

  const utf8 = buffer.toString('utf8');
  // U+FFFD é o sinal de que a decodificação falhou de verdade.
  if (utf8.includes('�')) {
    return { texto: buffer.toString('latin1'), encoding: 'latin1', declarado, corrigido: true };
  }
  return { texto: utf8, encoding: 'utf8', declarado };
}

/** Transforma SGML de OFX 1.x em algo percorrível: fecha as tags de valor. */
function normalizar(texto) {
  // A checagem tem de ser explícita: `replace` com lookahead que não casa
  // devolve o texto INTACTO, então testar o resultado por vazio nunca dispara.
  const inicio = texto.search(/<OFX>/i);
  if (inicio === -1) {
    throw new ErroDeOfx('não encontrei o bloco <OFX> no arquivo — ele é mesmo um extrato OFX?');
  }
  const corpo = texto.slice(inicio);

  // `<TAG>valor` sem `</TAG>` vira `<TAG>valor</TAG>`.
  /**
   * ⛔ VARREDURA LINEAR, e não um regex com lookahead (AUD-010, achado A9-02).
   *
   * Isto era `/<([A-Z0-9._]+)>([^<\r\n]*)(?=\s*<)/gi`. O grupo do valor e o
   * `\s*` do lookahead disputavam os MESMOS espaços, e cada recuo de um reabria
   * a varredura do outro: 160 KB de `<OFX><A>` seguido de espaços seguravam o
   * laço de eventos por 15 s, e dobrar o arquivo quadruplicava o tempo. O
   * formato é escolhido pelo cliente e o teto de upload é 10 MiB.
   *
   * A regra é a mesma, feita em uma passada: depois de `<TAG>`, o valor vai
   * até o primeiro `<` ou fim de linha; ele só é fechado se, pulando espaço em
   * branco, o que vem a seguir for outro `<`.
   */
  const reTag = /<([A-Z0-9._]+)>/gi;
  const EM_BRANCO = /\s/;
  let saida = '';
  let copiadoAte = 0;
  let m;
  while ((m = reTag.exec(corpo)) !== null) {
    const inicioValor = reTag.lastIndex;
    let fimValor = inicioValor;
    while (fimValor < corpo.length) {
      const c = corpo[fimValor];
      if (c === '<' || c === '\r' || c === '\n') break;
      fimValor += 1;
    }
    let proximo = fimValor;
    while (proximo < corpo.length && EM_BRANCO.test(corpo[proximo])) proximo += 1;
    if (corpo[proximo] !== '<') continue; // sem `<` adiante: fica como está

    const tag = m[1];
    const valor = corpo.slice(inicioValor, fimValor).trim();
    saida += corpo.slice(copiadoAte, m.index);
    saida += valor === '' ? `<${tag}>` : `<${tag}>${valor}</${tag}>`; // vazio: abertura de bloco
    copiadoAte = fimValor;
    reTag.lastIndex = fimValor;
  }
  return saida + corpo.slice(copiadoAte);
}

/**
 * Os blocos `<TAG>…</TAG>`, na ordem em que aparecem.
 *
 * ⚠️ `indexOf` a partir da abertura, e não `[\s\S]*?` (AUD-010): com um bloco
 * aberto e nunca fechado, o regex preguiçoso relia o arquivo até o fim a cada
 * abertura. Aqui a primeira abertura sem par encerra a busca.
 */
function extrairBlocos(texto, tag) {
  const minusculo = texto.toLowerCase();
  const abre = `<${tag}>`.toLowerCase();
  const fecha = `</${tag}>`.toLowerCase();
  const blocos = [];
  let de = 0;
  for (;;) {
    const i = minusculo.indexOf(abre, de);
    if (i === -1) break;
    const j = minusculo.indexOf(fecha, i + abre.length);
    if (j === -1) break;
    blocos.push(texto.slice(i + abre.length, j));
    de = j + fecha.length;
  }
  return blocos;
}

function campo(bloco, tag) {
  const m = new RegExp(`<${tag}>([^<]*)</${tag}>`, 'i').exec(bloco);
  return m ? decodificarEntidades(m[1].trim()) : null;
}

function decodificarEntidades(s) {
  return s
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

/**
 * `DTPOSTED` vem como `AAAAMMDD` com hora e fuso opcionais:
 * `20260115`, `20260115120000`, `20260115120000.000[-3:BRT]`.
 *
 * Só os 8 primeiros dígitos importam — e é de propósito. Converter o instante
 * com fuso para data local mudaria o dia em lançamento perto da meia-noite,
 * que é exatamente o deslocamento que a regra 6.8 proíbe.
 */
export function dataOfx(bruto) {
  if (!bruto) return null;
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(String(bruto).trim());
  if (!m) return null;
  const [, ano, mes, dia] = m;
  const iso = `${ano}-${mes}-${dia}`;
  const nMes = Number(mes);
  const nDia = Number(dia);
  if (nMes < 1 || nMes > 12 || nDia < 1 || nDia > 31) return null;
  return iso;
}

/**
 * `TRNAMT` é sempre ponto decimal no padrão OFX, mas há emissor usando
 * vírgula. Convertido por string, sem `parseFloat`.
 */
export function valorOfx(bruto) {
  if (bruto === null || bruto === undefined) throw new ErroDeOfx('lançamento sem TRNAMT');
  let s = String(bruto).trim().replace(/\s/g, '');
  if (!s) throw new ErroDeOfx('TRNAMT vazio');

  let negativo = false;
  if (s.startsWith('-')) { negativo = true; s = s.slice(1); } else if (s.startsWith('+')) s = s.slice(1);

  // Um único separador é decimal; o padrão OFX não usa separador de milhar.
  s = s.replace(',', '.');
  const partes = s.split('.');
  if (partes.length > 2) throw new ErroDeOfx(`TRNAMT com formato inesperado: ${bruto}`);
  const inteiro = partes[0] || '0';
  const decimal = (partes[1] ?? '').padEnd(2, '0');
  if (decimal.length > 2) {
    // OFX admite mais casas; dinheiro em BRL não. Truncar em silêncio seria
    // perder centavo, então só aceitamos se o excedente for zero.
    if (!/^0+$/.test(decimal.slice(2))) {
      throw new ErroDeOfx(`TRNAMT com mais de 2 casas decimais significativas: ${bruto}`);
    }
  }
  if (!/^\d+$/.test(inteiro)) throw new ErroDeOfx(`TRNAMT inválido: ${bruto}`);

  const centavos = Number(inteiro + decimal.slice(0, 2));
  if (!Number.isSafeInteger(centavos)) throw new ErroDeOfx(`TRNAMT fora do inteiro seguro: ${bruto}`);
  return negativo ? -centavos : centavos;
}

const TIPO_PARA_METODO = {
  XFER: 'transferencia_interna',
  PAYMENT: 'boleto',
  CASH: 'dinheiro',
  ATM: 'dinheiro',
  DEBIT: 'debito',
  POS: 'debito',
  CREDIT: null,
  DEP: null,
  DIRECTDEP: null,
  INT: null,
  FEE: null,
  SRVCHG: null,
  OTHER: null,
};

/**
 * Lê um OFX (buffer ou string) e devolve os lançamentos normalizados.
 * Não toca no banco: quem decide o que fazer é `importacao.mjs`.
 */
export function lerOfx(entrada) {
  const buffer = Buffer.isBuffer(entrada) ? entrada : Buffer.from(String(entrada), 'utf8');
  const { texto, encoding, declarado, corrigido } = decodificar(buffer);
  const normalizado = normalizar(texto);

  const blocos = extrairBlocos(normalizado, 'STMTTRN');
  if (blocos.length === 0) {
    throw new ErroDeOfx('nenhum lançamento <STMTTRN> encontrado. O arquivo é um extrato OFX?');
  }

  const avisos = [];
  const lancamentos = [];
  const movimentos = [];

  blocos.forEach((bloco, i) => {
    const data = dataOfx(campo(bloco, 'DTPOSTED'));
    if (!data) avisos.push(`lançamento ${i + 1}: DTPOSTED ausente ou ilegível — descartado`);
    let valor = null;
    try {
      valor = valorOfx(campo(bloco, 'TRNAMT'));
    } catch (e) {
      avisos.push(`lançamento ${i + 1}: ${e.message} — descartado`);
    }
    if (valor === 0) {
      avisos.push(`lançamento ${i + 1}: valor zero — descartado`);
      valor = null;
    }

    const memo = campo(bloco, 'MEMO');
    const nome = campo(bloco, 'NAME');
    const tipo = (campo(bloco, 'TRNTYPE') ?? '').toUpperCase();
    const descricao = (nome && memo && nome !== memo) ? `${nome} — ${memo}` : (memo || nome || null);
    const parcela = lerParcela(descricao);

    const l = {
      data,
      data_caixa: dataOfx(campo(bloco, 'DTAVAIL')) ?? null,
      valor_centavos: valor,
      descricao_original: descricao,
      parcela_numero: parcela?.numero ?? null,
      parcela_total: parcela?.total ?? null,
      contraparte: nome ?? '',
      fitid: campo(bloco, 'FITID'),
      metodo: TIPO_PARA_METODO[tipo] ?? null,
      trntype: tipo || null,
      checknum: campo(bloco, 'CHECKNUM'),
    };
    movimentos.push(movimento(l, i + 1));
    if (data && valor !== null && l.descricao_original) lancamentos.push(l);
  });

  const datas = lancamentos.map((l) => l.data).sort();

  return {
    formato: 'ofx',
    dialeto: /<\?xml/i.test(texto) ? 'xml' : 'sgml',
    encoding,
    encodingDeclarado: declarado,
    encodingCorrigido: !!corrigido,
    conta: {
      // Só informativo: quem escolhe a conta de destino sou eu, na tela.
      numero: campo(normalizado, 'ACCTID'),
      banco: campo(normalizado, 'BANKID'),
      tipo: campo(normalizado, 'ACCTTYPE'),
      moeda: campo(normalizado, 'CURDEF'),
    },
    periodo: { inicio: datas[0] ?? null, fim: datas.at(-1) ?? null },
    periodoDeclarado: {
      inicio: dataOfx(campo(normalizado, 'DTSTART')),
      fim: dataOfx(campo(normalizado, 'DTEND')),
    },
    tipoDocumento: /<CCSTMTRS>/i.test(normalizado) ? 'fatura' : 'extrato',
    saldo: (() => {
      const bloco = extrairBlocos(normalizado, 'LEDGERBAL')[0];
      if (!bloco) return null;
      try {
        return { valor_centavos: valorOfx(campo(bloco, 'BALAMT')), data: dataOfx(campo(bloco, 'DTASOF')) };
      } catch {
        return null;
      }
    })(),
    lancamentos,
    movimentos,
    avisos,
  };
}
