import {
  formatarBR, hojeISO, mesDe, primeiroDiaDoMes, somarDias, somarMesesNoMes, ultimoDiaDoMesISO,
} from '../core/datas.mjs';
import { formatarBRL, semSimbolo } from '../core/money.mjs';
import { gastosPorMoeda } from './transacoes.mjs';

const PERGUNTA_DE_GASTOS = /^(?:(?:me (?:diga|mostre) )?quanto (?:eu )?gastei|(?:eu )?gastei quanto)\b/;
const PERIODO_ANTECIPADO = /^(ontem|hoje|anteontem|(?:no )?mes passado)(?:, ?| )/;

/** Retorna null para outros fluxos e 'esclarecer' para perguntas de gasto sem um recorte aceito. */
export function interpretarConsultaDeGastos(texto) {
  const normalizado = texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/\s+/g, ' ').trim().replace(/^por favor(?:, ?| )/, '');
  const antecipado = PERIODO_ANTECIPADO.exec(normalizado);
  const frase = antecipado ? normalizado.slice(antecipado[0].length) : normalizado;
  const pergunta = PERGUNTA_DE_GASTOS.exec(frase);
  if (!pergunta) return null;

  const complemento = frase.slice(pergunta[0].length).replace(/[.!?]+$/, '').trim();
  if (antecipado && complemento) return 'esclarecer';
  const periodo = antecipado?.[1] ?? complemento;
  if (periodo === 'ontem') return 'ontem';
  if (periodo === 'mes passado' || periodo === 'no mes passado') return 'mes_passado';
  return 'esclarecer';
}

/** A data de referência é a data civil no fuso do app quando a pergunta foi enviada. */
export async function responderConsultaDeGastos(db, periodo, dia = hojeISO()) {
  if (periodo === 'esclarecer') {
    return 'Escolha um período. Pergunte “Quanto gastei ontem?” ou “Quanto gastei mês passado?”';
  }

  let de, ate;
  if (periodo === 'ontem') {
    de = ate = somarDias(dia, -1);
  } else if (periodo === 'mes_passado') {
    const mes = somarMesesNoMes(mesDe(dia), -1);
    de = primeiroDiaDoMes(mes);
    ate = ultimoDiaDoMesISO(mes);
  } else {
    throw new RangeError('Período de gasto inválido');
  }

  const totais = await gastosPorMoeda(db, { de, ate });
  const valores = totais.map(({ moeda, gasto_centavos }) => moeda === 'BRL'
    ? formatarBRL(gasto_centavos)
    : moeda + ' ' + semSimbolo(gasto_centavos));
  const intervalo = de === ate ? 'em ' + formatarBR(de) : 'de ' + formatarBR(de) + ' a ' + formatarBR(ate);
  return 'Total de gastos por competência ' + intervalo + '\n' + (valores.join('\n') || formatarBRL(0));
}
