/**
 * money.mjs — dinheiro em centavos inteiros.
 *
 * Regra 6.1: dinheiro NUNCA é float. Toda entrada vira `INTEGER` de centavos
 * por manipulação de string, sem `parseFloat` em nenhum ponto do caminho.
 *
 * Filosofia (secao 1 do briefing): abortar alto e claro é preferível a exibir
 * silenciosamente um número errado. Entrada ambígua lança `ErroMonetario`.
 */

export class ErroMonetario extends Error {
  constructor(mensagem, entrada) {
    super(entrada === undefined ? mensagem : `${mensagem} (entrada: ${JSON.stringify(entrada)})`);
    this.name = 'ErroMonetario';
    this.entrada = entrada;
  }
}

const NBSP = /[   ]/g;

/**
 * Converte texto monetário em centavos inteiros.
 *
 * Aceita SOMENTE string. Número é recusado de propósito: `1234` é ambíguo
 * entre "1234 reais" e "1234 centavos", e adivinhar aqui é a origem clássica
 * do erro de fator 100. Use `deReais()` ou `deCentavos()` quando tiver número.
 *
 * Formatos aceitos:
 *   "1.234,56"  "1234,56"  "R$ 1.234,56"  "-1.234,56"  "(1.234,56)"  → negativos
 *   "1,234.56"  "1234.56"                                            → formato en
 *   "1.500"     → 1500,00  (ponto com 3 dígitos = separador de milhar pt-BR)
 *   "1234"      → 1234,00
 *
 * Recusado por ambiguidade:
 *   "1,500"   → vírgula com 3 dígitos: 1500 (en) ou 1,5 (pt)? Não adivinha.
 *   "0.500"   → grupo de milhar não começa com zero; provável decimal de 3 casas.
 *   "1,2345"  → mais de 2 casas decimais não é dinheiro em BRL.
 */
export function paraCentavos(entrada) {
  if (typeof entrada !== 'string') {
    throw new ErroMonetario(
      'paraCentavos aceita apenas string. Para número use deReais(n) ou deCentavos(n)',
      entrada,
    );
  }

  let s = entrada.replace(NBSP, ' ').trim();
  if (s === '') throw new ErroMonetario('valor vazio', entrada);

  s = s.replace(/^R\$/i, '').trim();

  let negativo = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negativo = true;
    s = s.slice(1, -1).trim();
    s = s.replace(/^R\$/i, '').trim();
  }
  if (s.startsWith('-')) {
    negativo = true;
    s = s.slice(1).trim();
  } else if (s.startsWith('+')) {
    s = s.slice(1).trim();
  }
  // "R$ -10,00" e "- R$ 10,00" são ambos vistos em extratos.
  s = s.replace(/^R\$/i, '').trim();
  if (s.startsWith('-')) {
    negativo = true;
    s = s.slice(1).trim();
  }

  s = s.replace(/\s/g, '');
  if (s === '') throw new ErroMonetario('valor sem dígitos', entrada);
  if (!/^[0-9.,]+$/.test(s)) throw new ErroMonetario('caractere inesperado em valor monetário', entrada);
  if (!/[0-9]/.test(s)) throw new ErroMonetario('valor sem dígitos', entrada);

  const { inteiro, decimal } = separar(s, entrada);

  const digitos = inteiro.replace(/[.,]/g, '');
  if (!/^[0-9]+$/.test(digitos)) throw new ErroMonetario('parte inteira inválida', entrada);

  const centavosTexto = digitos + decimal.padEnd(2, '0');
  // Concatenar dígitos evita qualquer aritmética de ponto flutuante.
  const centavos = Number(centavosTexto);
  if (!Number.isSafeInteger(centavos)) {
    throw new ErroMonetario('valor excede o inteiro seguro de 53 bits', entrada);
  }

  return negativo ? -centavos : centavos;
}

/** Decide qual separador é decimal e qual é milhar. Aborta no ambíguo. */
function separar(s, entrada) {
  const temVirgula = s.includes(',');
  const temPonto = s.includes('.');

  if (temVirgula && temPonto) {
    const iVirgula = s.lastIndexOf(',');
    const iPonto = s.lastIndexOf('.');
    const iDecimal = Math.max(iVirgula, iPonto);
    const sepDecimal = s[iDecimal];
    const sepMilhar = sepDecimal === ',' ? '.' : ',';

    const inteiro = s.slice(0, iDecimal);
    const decimal = s.slice(iDecimal + 1);

    if (inteiro.includes(sepDecimal)) {
      throw new ErroMonetario('separador decimal aparece mais de uma vez', entrada);
    }
    validarDecimal(decimal, entrada);
    validarGruposMilhar(inteiro, sepMilhar, entrada);
    return { inteiro, decimal };
  }

  if (temVirgula) {
    const partes = s.split(',');
    if (partes.length === 2) {
      const decimal = partes[1];
      if (decimal.length === 3) {
        throw new ErroMonetario(
          'vírgula seguida de 3 dígitos é ambígua: "1,500" pode ser 1500 (en) ou 1,5 (pt). '
            + 'Informe o valor com 2 casas decimais',
          entrada,
        );
      }
      validarDecimal(decimal, entrada);
      return { inteiro: partes[0], decimal };
    }
    validarGruposMilhar(s, ',', entrada);
    return { inteiro: s, decimal: '' };
  }

  if (temPonto) {
    const partes = s.split('.');
    if (partes.length === 2) {
      const decimal = partes[1];
      if (decimal.length === 3) {
        // pt-BR: "1.500" é mil e quinhentos. Um grupo de milhar nunca é
        // precedido por parte inteira com zero à esquerda.
        validarGruposMilhar(s, '.', entrada);
        return { inteiro: s, decimal: '' };
      }
      validarDecimal(decimal, entrada);
      return { inteiro: partes[0], decimal };
    }
    validarGruposMilhar(s, '.', entrada);
    return { inteiro: s, decimal: '' };
  }

  return { inteiro: s, decimal: '' };
}

function validarDecimal(decimal, entrada) {
  if (decimal.length === 0) {
    throw new ErroMonetario('separador decimal sem dígitos depois', entrada);
  }
  if (decimal.length > 2) {
    throw new ErroMonetario(`${decimal.length} casas decimais; dinheiro em BRL tem no máximo 2`, entrada);
  }
  if (!/^[0-9]+$/.test(decimal)) {
    throw new ErroMonetario('parte decimal inválida', entrada);
  }
}

function validarGruposMilhar(texto, sep, entrada) {
  const grupos = texto.split(sep);
  if (grupos.length === 1) return;
  const primeiro = grupos[0];
  if (primeiro.length < 1 || primeiro.length > 3) {
    throw new ErroMonetario('grupo de milhar inicial deve ter 1 a 3 dígitos', entrada);
  }
  if (primeiro.length > 1 && primeiro.startsWith('0')) {
    throw new ErroMonetario('grupo de milhar não pode ter zero à esquerda', entrada);
  }
  if (primeiro === '0') {
    throw new ErroMonetario(
      'parte inteira "0" seguida de separador de milhar é ambígua; provavelmente são decimais',
      entrada,
    );
  }
  for (const g of grupos.slice(1)) {
    if (!/^[0-9]{3}$/.test(g)) {
      throw new ErroMonetario('grupo de milhar deve ter exatamente 3 dígitos', entrada);
    }
  }
}

/** Reais inteiros → centavos. Recusa fração, que seria float disfarçado. */
export function deReais(reaisInteiros) {
  if (!Number.isInteger(reaisInteiros)) {
    throw new ErroMonetario('deReais aceita apenas inteiro; use paraCentavos com string', reaisInteiros);
  }
  const centavos = reaisInteiros * 100;
  if (!Number.isSafeInteger(centavos)) throw new ErroMonetario('valor fora do inteiro seguro', reaisInteiros);
  return centavos;
}

/** Passagem validada, para dados que já vêm em centavos (banco, API). */
export function deCentavos(n) {
  if (!Number.isSafeInteger(n)) throw new ErroMonetario('centavos precisa ser inteiro seguro', n);
  return n;
}

export function ehCentavosValidos(n) {
  return Number.isSafeInteger(n);
}

/** Formata centavos como "R$ 1.234,56". Negativo vira "-R$ 1.234,56". */
export function formatarBRL(centavos) {
  return (centavos < 0 ? '-' : '') + 'R$ ' + semSimbolo(centavos);
}

/** Formata centavos como "1.234,56", sem símbolo e sem sinal. */
export function semSimbolo(centavos) {
  if (!Number.isSafeInteger(centavos)) {
    throw new ErroMonetario('formatação exige centavos inteiros', centavos);
  }
  const abs = Math.abs(centavos);
  const reais = Math.trunc(abs / 100);
  const cent = abs % 100;
  return agruparMilhar(String(reais)) + ',' + String(cent).padStart(2, '0');
}

function agruparMilhar(digitos) {
  let saida = '';
  for (let i = 0; i < digitos.length; i++) {
    if (i > 0 && (digitos.length - i) % 3 === 0) saida += '.';
    saida += digitos[i];
  }
  return saida;
}

/**
 * Divide `total` em `n` partes inteiras cuja soma é EXATAMENTE `total`.
 *
 * Os centavos restantes vão para as ÚLTIMAS parcelas, seguindo a secao 6.5 do
 * briefing ("a última costuma absorver a diferença de arredondamento").
 *
 * ratear(10000, 3) === [3333, 3333, 3334]
 *
 * TODO(validar): confirmar contra uma fatura real do Nubank se o banco joga o
 * centavo residual na primeira ou na última parcela. Se for na primeira, use
 * `{ resto: 'primeiras' }` e ajuste o padrão. Ver docs/decisoes.md ADR-0004.
 */
export function ratear(total, n, { resto = 'ultimas' } = {}) {
  if (!Number.isSafeInteger(total)) throw new ErroMonetario('total precisa ser centavos inteiros', total);
  if (!Number.isInteger(n) || n < 1) throw new ErroMonetario('número de partes precisa ser inteiro >= 1', n);
  if (resto !== 'ultimas' && resto !== 'primeiras') {
    throw new ErroMonetario('resto precisa ser "ultimas" ou "primeiras"', resto);
  }

  const base = Math.trunc(total / n); // trunca em direção ao zero, simétrico p/ negativos
  const partes = new Array(n).fill(base);
  const sobra = total - base * n; // mesmo sinal de total
  const unidades = Math.abs(sobra);
  const passo = Math.sign(sobra);

  for (let i = 0; i < unidades; i++) {
    const idx = resto === 'ultimas' ? n - 1 - i : i;
    partes[idx] += passo;
  }

  const soma = partes.reduce((a, b) => a + b, 0);
  if (soma !== total) {
    // Invariante do briefing 6.1. Se cair aqui, é bug — não arredonde por cima.
    throw new ErroMonetario(`rateio não fechou: soma ${soma} != total ${total}`, { total, n });
  }
  return partes;
}

/** Soma centavos com verificação de estouro. */
export function somar(...valores) {
  let acc = 0;
  for (const v of valores) {
    if (!Number.isSafeInteger(v)) throw new ErroMonetario('parcela não é centavos inteiros', v);
    acc += v;
    if (!Number.isSafeInteger(acc)) throw new ErroMonetario('soma estourou o inteiro seguro', valores);
  }
  return acc;
}
