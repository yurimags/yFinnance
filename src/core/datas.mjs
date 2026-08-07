/**
 * datas.mjs — datas puras como string "YYYY-MM-DD".
 *
 * Regra 6.8: NUNCA `new Date("2026-01-15")` para lógica de mês. Essa forma é
 * interpretada como UTC e, em America/Sao_Paulo (UTC-3), volta um dia ao ser
 * lida com getDate(). Toda a aritmética aqui usa Date.UTC, que não tem fuso
 * nem horário de verão, ou aritmética inteira direta.
 *
 * O único ponto que consulta o relógio é `hojeISO()`, e ele passa pelo
 * Intl.DateTimeFormat com timeZone explícito.
 */

export const FUSO = 'America/Sao_Paulo';

export class ErroDeData extends Error {
  constructor(mensagem, entrada) {
    super(entrada === undefined ? mensagem : `${mensagem} (entrada: ${JSON.stringify(entrada)})`);
    this.name = 'ErroDeData';
    this.entrada = entrada;
  }
}

const RE_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const RE_MES = /^(\d{4})-(\d{2})$/;

export function ehBissexto(ano) {
  if (!Number.isInteger(ano)) throw new ErroDeData('ano precisa ser inteiro', ano);
  return (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
}

const DIAS_POR_MES = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function ultimoDiaDoMes(ano, mes) {
  if (!Number.isInteger(mes) || mes < 1 || mes > 12) throw new ErroDeData('mês fora de 1..12', mes);
  if (mes === 2 && ehBissexto(ano)) return 29;
  return DIAS_POR_MES[mes - 1];
}

/** true se `s` é "YYYY-MM-DD" e a data existe de fato no calendário. */
export function ehDataISO(s) {
  if (typeof s !== 'string') return false;
  const m = RE_ISO.exec(s);
  if (!m) return false;
  const ano = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  if (mes < 1 || mes > 12) return false;
  if (dia < 1 || dia > ultimoDiaDoMes(ano, mes)) return false;
  return true;
}

export function exigirDataISO(s, rotulo = 'data') {
  if (!ehDataISO(s)) throw new ErroDeData(`${rotulo} precisa ser "YYYY-MM-DD" válida`, s);
  return s;
}

export function partes(iso) {
  exigirDataISO(iso);
  return { ano: Number(iso.slice(0, 4)), mes: Number(iso.slice(5, 7)), dia: Number(iso.slice(8, 10)) };
}

export function montar(ano, mes, dia) {
  if (!Number.isInteger(ano) || ano < 1 || ano > 9999) throw new ErroDeData('ano fora de 1..9999', ano);
  const iso = `${String(ano).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  return exigirDataISO(iso);
}

/** Data de hoje em America/Sao_Paulo, como "YYYY-MM-DD". */
export function hojeISO(agora = new Date(), fuso = FUSO) {
  // en-CA formata como YYYY-MM-DD, que é exatamente ISO 8601 de data.
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: fuso,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const s = fmt.format(agora);
  return exigirDataISO(s);
}

/** Carimbo local "YYYYMMDD-HHmmss", usado em nome de arquivo de backup. */
export function carimbo(agora = new Date(), fuso = FUSO) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: fuso,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const p = Object.fromEntries(fmt.formatToParts(agora).map((x) => [x.type, x.value]));
  const hora = p.hour === '24' ? '00' : p.hour; // Intl pode emitir 24 na virada
  return `${p.year}${p.month}${p.day}-${hora}${p.minute}${p.second}`;
}

/** Hora local "HH:mm:ss", para o log do console. */
export function horaLocal(agora = new Date(), fuso = FUSO) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: fuso,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  return fmt.format(agora);
}

/** Instante ISO 8601 completo em UTC, para colunas de auditoria. */
export function agoraISO(agora = new Date()) {
  return agora.toISOString();
}

// ---------------------------------------------------------------------------
// Aritmética. Tudo via Date.UTC: sem fuso, sem horário de verão.
// ---------------------------------------------------------------------------

function paraDiasUTC(iso) {
  const { ano, mes, dia } = partes(iso);
  return Date.UTC(ano, mes - 1, dia) / 86400000;
}

function deDiasUTC(dias) {
  const d = new Date(dias * 86400000);
  return montar(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function somarDias(iso, n) {
  if (!Number.isInteger(n)) throw new ErroDeData('n precisa ser inteiro', n);
  return deDiasUTC(paraDiasUTC(iso) + n);
}

/** Dias de `a` até `b`. Positivo se b > a. */
export function diffDias(a, b) {
  return paraDiasUTC(b) - paraDiasUTC(a);
}

/**
 * Soma meses preservando o fim de mês por saturação.
 * somarMeses('2026-01-31', 1) === '2026-02-28'
 */
export function somarMeses(iso, n) {
  if (!Number.isInteger(n)) throw new ErroDeData('n precisa ser inteiro', n);
  const { ano, mes, dia } = partes(iso);
  const totalMeses = ano * 12 + (mes - 1) + n;
  const novoAno = Math.floor(totalMeses / 12);
  const novoMes = (totalMeses % 12) + 1;
  const limite = ultimoDiaDoMes(novoAno, novoMes);
  return montar(novoAno, novoMes, Math.min(dia, limite));
}

export function comparar(a, b) {
  exigirDataISO(a);
  exigirDataISO(b);
  return a < b ? -1 : a > b ? 1 : 0; // ISO ordena lexicograficamente
}

export function ehAnterior(a, b) {
  return comparar(a, b) < 0;
}

export function dentroDoIntervalo(iso, inicio, fim) {
  return comparar(iso, inicio) >= 0 && comparar(iso, fim) <= 0;
}

// ---------------------------------------------------------------------------
// Mês de referência "YYYY-MM"
// ---------------------------------------------------------------------------

export function ehMesISO(s) {
  if (typeof s !== 'string') return false;
  const m = RE_MES.exec(s);
  if (!m) return false;
  const mes = Number(m[2]);
  return mes >= 1 && mes <= 12;
}

export function exigirMesISO(s, rotulo = 'mês') {
  if (!ehMesISO(s)) throw new ErroDeData(`${rotulo} precisa ser "YYYY-MM" válido`, s);
  return s;
}

export function mesDe(iso) {
  exigirDataISO(iso);
  return iso.slice(0, 7);
}

export function primeiroDiaDoMes(mesRef) {
  exigirMesISO(mesRef);
  return `${mesRef}-01`;
}

export function ultimoDiaDoMesISO(mesRef) {
  exigirMesISO(mesRef);
  const ano = Number(mesRef.slice(0, 4));
  const mes = Number(mesRef.slice(5, 7));
  return montar(ano, mes, ultimoDiaDoMes(ano, mes));
}

export function somarMesesNoMes(mesRef, n) {
  return mesDe(somarMeses(primeiroDiaDoMes(mesRef), n));
}

// ---------------------------------------------------------------------------
// Apresentação pt-BR
// ---------------------------------------------------------------------------

/** "2026-01-15" → "15/01/2026" */
export function formatarBR(iso) {
  const { ano, mes, dia } = partes(iso);
  return `${String(dia).padStart(2, '0')}/${String(mes).padStart(2, '0')}/${ano}`;
}

/** "15/01/2026" → "2026-01-15" */
export function deBR(texto) {
  if (typeof texto !== 'string') throw new ErroDeData('data pt-BR precisa ser string', texto);
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(texto.trim());
  if (!m) throw new ErroDeData('data pt-BR precisa ser "DD/MM/AAAA"', texto);
  return montar(Number(m[3]), Number(m[2]), Number(m[1]));
}

/** Domingo=0. A semana começa domingo, conforme a secao 8 do briefing. */
export function diaDaSemana(iso) {
  return new Date(paraDiasUTC(iso) * 86400000).getUTCDay();
}

const NOMES_DIA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

export function nomeDoDia(iso) {
  return NOMES_DIA[diaDaSemana(iso)];
}
