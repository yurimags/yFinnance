/**
 * resumo-dados.js — o que o Resumo calcula sem tocar no DOM nem na rede.
 * Os totais vêm sempre do servidor; aqui só se completa a série, se escolhe
 * o selo e se decide o que mostrar.
 */
import { diasDe, contem } from './periodo.js';
import { brl } from './formato.js';

export { indicesDosRotulos } from './pecas.js';

const SEMANA = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const gasto = (p) => Math.abs(Math.min(0, Number(p?.saidas ?? 0)));

/** Barras do período: magnitude das saídas, com os vazios preenchidos. Dia não tem gráfico. */
export function completarSerie(periodo, pontos, hojeISO) {
  const porChave = new Map((pontos ?? []).map((p) => [p.periodo, p]));
  if (periodo.tipo === 'dia') return [];
  if (periodo.tipo === 'ano') {
    const ano = periodo.de.slice(0, 4);
    return MESES.map((rotulo, i) => {
      const chave = `${ano}-${String(i + 1).padStart(2, '0')}`;
      return { rotulo, centavos: gasto(porChave.get(chave)), hoje: chave === hojeISO.slice(0, 7) };
    });
  }
  return diasDe(periodo).map((dia, i) => ({
    rotulo: periodo.tipo === 'semana' ? SEMANA[i] : String(Number(dia.slice(8))),
    centavos: gasto(porChave.get(dia)),
    hoje: dia === hojeISO,
  }));
}

const ANTERIOR = { dia: 'no dia anterior', semana: 'na semana anterior', mes: 'no mês anterior', ano: 'no ano anterior' };

/**
 * O selo do cartão principal. Em Mês com orçamento cadastrado, o restante é o
 * do servidor (com rollover); nos outros casos, a comparação com o anterior.
 * O orçamento é mensal: nunca é rateado por dia nem somado por ano.
 */
export function seloDoPeriodo({ periodo, atual, anterior, orcamento }) {
  const s = orcamento?.situacao;
  if (periodo.tipo === 'mes' && s?.itens?.length > 0) {
    const resto = Number(s.total_restante_centavos);
    return resto < 0
      ? { texto: `Passou ${brl(-resto)} do planejado`, tom: 'alerta' }
      : { texto: `Sobram ${brl(resto)} do planejado`, tom: 'bom' };
  }
  const quando = ANTERIOR[periodo.tipo];
  const diferenca = Number(atual) - Number(anterior);
  if (diferenca === 0) return { texto: `Mesmo gasto que ${quando}`, tom: 'neutro' };
  return diferenca < 0
    ? { texto: `${brl(-diferenca)} a menos que ${quando}`, tom: 'bom' }
    : { texto: `${brl(diferenca)} a mais que ${quando}`, tom: 'neutro' };
}

/** O saldo é o de hoje; num período que não contém hoje, ele não aparece. */
export const mostrarSaldo = (periodo, hojeISO) => contem(periodo, hojeISO);
