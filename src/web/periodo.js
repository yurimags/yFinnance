/** Datas civis com aritmética UTC; o relógio vem de quem chama. */
export const TIPOS = ['dia', 'semana', 'mes', 'ano'];
const iso = (d) => d.toISOString().slice(0, 10);
const data = (s) => new Date(`${s}T00:00:00Z`);
const somarDias = (s, n) => { const d = data(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
export function periodoDe(tipo, dataISO) {
  if (!TIPOS.includes(tipo)) throw new Error('tipo de período desconhecido');
  const d = data(dataISO);
  let de = dataISO, ate = dataISO;
  if (tipo === 'semana') { de = somarDias(dataISO, -((d.getUTCDay() + 6) % 7)); ate = somarDias(de, 6); }
  if (tipo === 'mes') { d.setUTCDate(1); de = iso(d); d.setUTCMonth(d.getUTCMonth() + 1); ate = somarDias(iso(d), -1); }
  if (tipo === 'ano') { de = `${d.getUTCFullYear()}-01-01`; ate = `${d.getUTCFullYear()}-12-31`; }
  return { tipo, de, ate };
}
export const anterior = (p) => periodoDe(p.tipo, somarDias(p.de, -1));
export const proximo = (p) => periodoDe(p.tipo, somarDias(p.ate, 1));
export const contem = (p, s) => s >= p.de && s <= p.ate;
export const granularidade = (tipo) => tipo === 'ano' ? 'mes' : 'dia';
export function diasDe(p) {
  const dias = [];
  for (let s = p.de; s <= p.ate; s = somarDias(s, 1)) dias.push(s);
  return dias;
}
const meses = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const curtos = ['jan.','fev.','mar.','abr.','mai.','jun.','jul.','ago.','set.','out.','nov.','dez.'];
export function rotulo(p, hojeISO) {
  const a = data(p.de), b = data(p.ate), mes = a.getUTCMonth();
  if (p.tipo === 'ano') return String(a.getUTCFullYear());
  if (p.tipo === 'mes') return `${meses[mes]} de ${a.getUTCFullYear()}`;
  if (p.tipo === 'dia') {
    if (p.de === hojeISO) return 'hoje';
    if (p.de === somarDias(hojeISO, -1)) return 'ontem';
    return `${a.getUTCDate()} de ${meses[mes]}`;
  }
  if (mes === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear()) return `${a.getUTCDate()} a ${b.getUTCDate()} de ${meses[mes]}`;
  return `${a.getUTCDate()} de ${curtos[mes]} a ${b.getUTCDate()} de ${curtos[b.getUTCMonth()]}`;
}
