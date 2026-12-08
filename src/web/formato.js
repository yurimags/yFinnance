/**
 * formato.js — apresentação pt-BR e en-US. Espelha `src/core/money.mjs` e
 * `src/core/datas.mjs`, e é a ÚNICA fonte de formatação do frontend.
 *
 * Regra 6.8 no navegador também: nenhuma função aqui usa `new Date(iso)` para
 * lógica de data. "2026-01-15" seria lido como UTC e voltaria um dia.
 */

import { idiomaAtual } from './idioma.js';

const formatadores = new Map();

function numeros(opcoes) {
  const locale = idiomaAtual();
  const chave = JSON.stringify([locale, opcoes]);
  if (!formatadores.has(chave)) formatadores.set(chave, new Intl.NumberFormat(locale, opcoes));
  return formatadores.get(chave);
}

export function inteiro(valor) {
  return numeros({ maximumFractionDigits: 0 }).format(valor);
}

export function decimal(valor, opcoes = {}) {
  return numeros(opcoes).format(valor);
}

function formatarCentavos(valor, casas, opcoes = {}) {
  const escala = 10 ** casas;
  const absoluto = Math.round(Math.abs(valor));
  const fracao = absoluto % escala;
  const unidades = (absoluto - fracao) / escala;
  const casasFixas = { minimumFractionDigits: casas, maximumFractionDigits: casas };
  return numeros({ ...opcoes, ...casasFixas }).formatToParts(unidades)
    .map(({ type, value }) => type === 'fraction' ? String(fracao).padStart(casas, '0') : value)
    .join('').replace(/\u00a0/g, ' ');
}

/** As contas usam centésimos. Preços externos podem usar a unidade menor da moeda. */
export function moeda(centavos, codigo, { sinal = 'auto', vazio = '—', unidadeMenor = false } = {}) {
  if (centavos === null || centavos === undefined || !Number.isFinite(Number(centavos))) return vazio;
  const n = Number(centavos);
  const currency = typeof codigo === 'string' && /^[A-Za-z]{3}$/.test(codigo) ? codigo.toUpperCase() : null;
  const prefixo = n < 0 ? '−' : sinal === 'sempre' && n > 0 ? '+' : '';
  if (!currency) return prefixo + numero(Math.abs(n), { vazio });
  const casas = unidadeMenor
    ? numeros({ style: 'currency', currency }).resolvedOptions().maximumFractionDigits
    : 2;
  return prefixo + formatarCentavos(n, casas, { style: 'currency', currency });
}

export function simboloMoeda(codigo) {
  if (typeof codigo !== 'string' || !/^[A-Za-z]{3}$/.test(codigo)) return '';
  return numeros({ style: 'currency', currency: codigo.toUpperCase() }).formatToParts(0)
    .find((parte) => parte.type === 'currency')?.value ?? '';
}

export function brl(centavos, opcoes) {
  return moeda(centavos, 'BRL', opcoes);
}

/** Valor abreviado para eixos. A dica do gráfico usa o valor exato. */
export function brlCurto(centavos) {
  if (centavos === null || centavos === undefined || !Number.isFinite(Number(centavos))) return '—';
  const n = Number(centavos);
  if (idiomaAtual() === 'en-US') {
    const sinal = n < 0 ? '−' : '';
    return sinal + numeros({ style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 })
      .format(Math.abs(n) / 100);
  }
  const reais = Math.abs(n) / 100;
  const sinal = n < 0 ? '−' : '';
  const uma = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
  if (reais >= 1e6) return `${sinal}R$ ${uma(reais / 1e6)} mi`;
  if (reais >= 1000) return `${sinal}R$ ${uma(reais / 1000)} mil`;
  return `${sinal}R$ ${Math.round(reais)}`;
}

export function numero(centavos, { vazio = '—' } = {}) {
  if (centavos === null || centavos === undefined || !Number.isFinite(Number(centavos))) return vazio;
  const n = Number(centavos);
  const sinal = n < 0 ? '−' : '';
  return sinal + formatarCentavos(n, 2);
}

export function data(iso, { vazio = '—' } = {}) {
  if (typeof iso !== 'string' || iso.length < 10) return vazio;
  return `${dataCurta(iso)}/${iso.slice(0, 4)}`;
}

export function dataCurta(iso) {
  if (typeof iso !== 'string' || iso.length < 10) return '—';
  const dia = iso.slice(8, 10);
  const mes = iso.slice(5, 7);
  return idiomaAtual() === 'en-US' ? `${mes}/${dia}` : `${dia}/${mes}`;
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

function mesEmIngles(mesRef, month, year) {
  const mes = Number(mesRef.slice(5, 7));
  if (mes < 1 || mes > 12 || !/^\d{4}-\d{2}/.test(mesRef)) return '—';
  const d = new Date(Date.UTC(Number(mesRef.slice(0, 4)), mes - 1, 1));
  return new Intl.DateTimeFormat('en-US', { month, year, timeZone: 'UTC' }).format(d);
}

export function mesExtenso(mesRef) {
  if (typeof mesRef !== 'string' || mesRef.length < 7) return '—';
  if (idiomaAtual() === 'en-US') return mesEmIngles(mesRef, 'long', 'numeric');
  const mes = MESES[Number(mesRef.slice(5, 7)) - 1];
  return mes ? `${mes} de ${mesRef.slice(0, 4)}` : '—';
}

export function mesCurto(mesRef) {
  if (typeof mesRef !== 'string' || mesRef.length < 7) return '—';
  if (idiomaAtual() === 'en-US') return mesEmIngles(mesRef, 'short', '2-digit');
  const mes = MESES[Number(mesRef.slice(5, 7)) - 1];
  return mes ? `${mes.slice(0, 3)}/${mesRef.slice(2, 4)}` : '—';
}

export function instante(iso, { vazio = '—' } = {}) {
  if (!iso) return vazio;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  if (idiomaAtual() === 'en-US') {
    return new Intl.DateTimeFormat('en-US', {
      year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit',
    }).format(d);
  }
  const p = (x) => String(x).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function bytes(n) {
  if (typeof n !== 'number') return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${decimal(n / 1024, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} KB`;
  return `${decimal(n / 1048576, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MB`;
}

export function percentual(parte, total, casas = 0) {
  if (!total) return '—';
  return numeros({ style: 'percent', minimumFractionDigits: casas, maximumFractionDigits: casas }).format(parte / total);
}

/**
 * Texto pt-BR → centavos. Espelha `paraCentavos` do backend, incluindo a
 * recusa do ambíguo — o formulário mostra o erro antes de enviar.
 */
function centavosEmIngles(texto) {
  let valor = String(texto ?? '').trim();
  const parenteses = valor.startsWith('(') && valor.endsWith(')');
  if (parenteses) valor = valor.slice(1, -1).trim();
  const partes = /^([+-]?)\s*(?:R\$\s*)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/i.exec(valor);
  if (!partes) throw new Error('Enter an amount with up to two decimal places (e.g. 1,234.56).');
  const [, sinal, principal, fracao = ''] = partes;
  const centavos = Number(principal.replaceAll(',', '') + fracao.padEnd(2, '0'));
  if (!Number.isSafeInteger(centavos)) throw new Error('Amount is too large.');
  return parenteses || sinal === '-' ? -centavos : centavos;
}

export function paraCentavos(texto) {
  if (idiomaAtual() === 'en-US') return centavosEmIngles(texto);
  let s = String(texto ?? '').replace(/[   ]/g, ' ').trim();
  if (!s) throw new Error('valor vazio');
  s = s.replace(/^R\$/i, '').trim();

  let negativo = false;
  if (s.startsWith('(') && s.endsWith(')')) { negativo = true; s = s.slice(1, -1).trim().replace(/^R\$/i, '').trim(); }
  if (s.startsWith('-')) { negativo = true; s = s.slice(1).trim(); } else if (s.startsWith('+')) s = s.slice(1).trim();
  s = s.replace(/^R\$/i, '').trim();
  if (s.startsWith('-')) { negativo = true; s = s.slice(1).trim(); }
  s = s.replace(/\s/g, '');

  if (!/^[0-9.,]+$/.test(s) || !/[0-9]/.test(s)) throw new Error('valor inválido');

  const temV = s.includes(',');
  const temP = s.includes('.');
  let inteiro = s;
  let decimal = '';

  if (temV && temP) {
    const i = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
    inteiro = s.slice(0, i);
    decimal = s.slice(i + 1);
  } else if (temV) {
    const partes = s.split(',');
    if (partes.length === 2) {
      if (partes[1].length === 3) throw new Error('"1,500" é ambíguo: informe com 2 casas decimais');
      [inteiro, decimal] = partes;
    }
  } else if (temP) {
    const partes = s.split('.');
    if (partes.length === 2 && partes[1].length !== 3) [inteiro, decimal] = partes;
  }

  if (decimal.length > 2) throw new Error('dinheiro em BRL tem no máximo 2 casas decimais');
  const digitos = inteiro.replace(/[.,]/g, '');
  if (!/^[0-9]+$/.test(digitos)) throw new Error('valor inválido');

  const centavos = Number(digitos + decimal.padEnd(2, '0'));
  if (!Number.isSafeInteger(centavos)) throw new Error('valor grande demais');
  return negativo ? -centavos : centavos;
}

/** Centavos → "1234,56", para preencher campo de edição. */
export function paraCampo(centavos) {
  if (centavos === null || centavos === undefined) return '';
  return numero(centavos).replace('−', '-');
}

export function classeValor(centavos) {
  if (centavos === null || centavos === undefined) return '';
  return centavos < 0 ? 'v-neg' : centavos > 0 ? 'v-pos' : '';
}

export function hojeISO() {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  });
  return f.format(new Date());
}

export function mesAtual() {
  return hojeISO().slice(0, 7);
}

export function somarMesesNoMes(mesRef, n) {
  const ano = Number(mesRef.slice(0, 4));
  const mes = Number(mesRef.slice(5, 7));
  const total = ano * 12 + (mes - 1) + n;
  return `${String(Math.floor(total / 12)).padStart(4, '0')}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/**
 * Divide `total` em `n` partes inteiras cuja soma é EXATAMENTE `total`.
 *
 * Espelha `ratear` de `src/core/money.mjs`, incluindo o residual na ÚLTIMA
 * parcela (ADR-0004). Existe para a prévia do formulário mostrar os MESMOS
 * centavos que o servidor vai gravar — uma prévia que arredonda por conta
 * própria é justamente o número errado exibido em silêncio que o app recusa.
 *
 * `tests/cartao.test.mjs` compara as duas implementações. Se divergirem, o
 * teste quebra; a autoridade continua sendo o servidor.
 */
export function ratear(total, n) {
  if (!Number.isSafeInteger(total)) throw new Error('total precisa ser centavos inteiros');
  if (!Number.isInteger(n) || n < 1) throw new Error('número de partes precisa ser inteiro >= 1');

  const base = Math.trunc(total / n);
  const partes = new Array(n).fill(base);
  const sobra = total - base * n;
  const passo = Math.sign(sobra);
  for (let i = 0; i < Math.abs(sobra); i++) partes[n - 1 - i] += passo;

  const soma = partes.reduce((a, b) => a + b, 0);
  if (soma !== total) throw new Error(`rateio não fechou: ${soma} != ${total}`);
  return partes;
}
