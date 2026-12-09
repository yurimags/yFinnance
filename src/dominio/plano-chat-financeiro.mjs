import {
  diaDaSemana, diffDias, exigirDataISO, mesDe, primeiroDiaDoMes, somarDias, somarMesesNoMes, ultimoDiaDoMesISO,
} from '../core/datas.mjs';

export const FERRAMENTAS = ['total', 'maiores', 'por_categoria', 'por_destinatario', 'comparar'];
export const MOTIVOS = ['periodo', 'categoria', 'destinatario', 'pedido', 'fora_do_escopo'];
export const ACOES = ['consulta', 'lancamento', 'esclarecer'];
export const PERIODOS = ['intervalo', 'dia_relativo', 'mes_relativo', 'semana_relativa', 'dias_recentes', 'mes_anterior'];
const TIPOS_AGRUPADOS = ['maiores', 'por_categoria', 'por_destinatario'];

const periodoPropriedades = {
  tipo: { enum: PERIODOS }, deslocamento: { type: ['integer', 'null'] },
  de: { type: ['string', 'null'] }, ate: { type: ['string', 'null'] },
};

function objeto(properties) {
  return { type: 'object', additionalProperties: false, properties, required: Object.keys(properties) };
}

const nulo = { type: 'null' };
const periodo = {
  description: 'Use mes_relativo -1 para o mês passado do calendário. mes_anterior exige uma continuação de outro recorte.',
  anyOf: [
    objeto({
      tipo: { enum: PERIODOS.filter(tipo => tipo !== 'intervalo' && tipo !== 'mes_anterior') },
      deslocamento: { type: 'integer' }, de: nulo, ate: nulo,
    }),
    objeto({ tipo: { enum: ['intervalo'] }, deslocamento: nulo, de: { type: 'string' }, ate: { type: 'string' } }),
    objeto({ tipo: { enum: ['mes_anterior'] }, deslocamento: nulo, de: nulo, ate: nulo }),
    nulo,
  ],
};
const filtro = { type: ['string', 'null'] };
const planoPropriedades = {
  acao: { enum: ACOES },
  ferramenta: { enum: [...FERRAMENTAS, null] },
  periodo, comparacao: periodo,
  categoria: filtro, destinatario: filtro,
  limite: { type: ['integer', 'null'] },
  continuar: { type: 'boolean' },
  motivo: { enum: [...MOTIVOS, null] },
};
export const esquemaDoPlano = objeto(planoPropriedades);

function camposExatos(valor, campos) {
  return valor !== null && typeof valor === 'object' && !Array.isArray(valor)
    && Object.keys(valor).length === campos.length && campos.every(campo => Object.hasOwn(valor, campo));
}

function periodoComFormato(valor) {
  return valor === null || (camposExatos(valor, Object.keys(periodoPropriedades)) && PERIODOS.includes(valor.tipo));
}

function filtroAceito(valor) {
  return valor === null || (typeof valor === 'string' && valor.trim().length > 0
    && valor.length <= 120 && !/[\p{Cc}\p{Cf}]/u.test(valor));
}

function mesCivil(dia, deslocamento) {
  const mes = somarMesesNoMes(mesDe(dia), deslocamento);
  return { de: primeiroDiaDoMes(mes), ate: ultimoDiaDoMesISO(mes) };
}

function periodoCivil(valor, dia, contexto) {
  if (!valor) return contexto && { de: contexto.de, ate: contexto.ate };
  const { tipo, deslocamento, de, ate } = valor;
  if (tipo === 'intervalo') {
    return deslocamento === null ? { de: exigirDataISO(de), ate: exigirDataISO(ate) } : null;
  }
  if (de !== null || ate !== null) return null;
  if (tipo === 'mes_anterior') return contexto && deslocamento === null ? mesCivil(contexto.de, -1) : null;
  if (!Number.isSafeInteger(deslocamento)) return null;
  if (tipo === 'dias_recentes') {
    return deslocamento >= 1 && deslocamento <= 366 ? { de: somarDias(dia, 1 - deslocamento), ate: dia } : null;
  }
  if (deslocamento > 0 || deslocamento < -366) return null;
  if (tipo === 'dia_relativo') {
    const data = somarDias(dia, deslocamento);
    return { de: data, ate: data };
  }
  if (tipo === 'semana_relativa') {
    const inicio = somarDias(dia, deslocamento * 7 - diaDaSemana(dia));
    return { de: inicio, ate: deslocamento === 0 ? dia : somarDias(inicio, 6) };
  }
  const mes = mesCivil(dia, deslocamento);
  return { de: mes.de, ate: deslocamento === 0 ? dia : mes.ate };
}

function periodoPermitido(recorte, dia) {
  return recorte && recorte.de <= recorte.ate && recorte.ate <= dia && diffDias(recorte.de, recorte.ate) < 366;
}

/** A saída do modelo nunca define conta, origem de dados ou código a executar. */
export function validarPlano(plano, { dia, contexto = null }) {
  if (!camposExatos(plano, Object.keys(planoPropriedades)) || !ACOES.includes(plano.acao)
    || ![null, ...FERRAMENTAS].includes(plano.ferramenta) || typeof plano.continuar !== 'boolean'
    || ![null, ...MOTIVOS].includes(plano.motivo) || !periodoComFormato(plano.periodo)
    || !periodoComFormato(plano.comparacao) || !filtroAceito(plano.categoria) || !filtroAceito(plano.destinatario)) return null;

  const esclarecer = motivo => ({ acao: 'esclarecer', motivo });
  if (plano.acao === 'lancamento') {
    const { acao, continuar, ...parametros } = plano;
    return !continuar && Object.values(parametros).every(valor => valor === null) ? { acao } : null;
  }
  if (plano.acao === 'esclarecer') return esclarecer(plano.motivo ?? 'pedido');
  if (plano.motivo !== null) return esclarecer(plano.motivo);

  const anterior = plano.continuar ? contexto : null;
  const ferramenta = plano.ferramenta ?? anterior?.ferramenta;
  if (plano.continuar && !anterior) return esclarecer('periodo');
  if (!ferramenta) return esclarecer('pedido');
  if (plano.comparacao && ferramenta !== 'comparar') return esclarecer('pedido');
  const limite = plano.limite ?? anterior?.limite ?? 5;
  if (!Number.isSafeInteger(limite) || limite < 1 || limite > 10) return esclarecer('pedido');

  try {
    let atual = periodoCivil(plano.periodo, dia, anterior);
    if (!atual && !plano.periodo && TIPOS_AGRUPADOS.includes(ferramenta)) {
      atual = periodoCivil({ tipo: 'mes_relativo', deslocamento: 0, de: null, ate: null }, dia, null);
    }
    if (!periodoPermitido(atual, dia)) return esclarecer('periodo');
    let equivalente = null;
    if (ferramenta === 'comparar') {
      const base = anterior?.deAnterior ? { de: anterior.deAnterior, ate: anterior.ateAnterior } : null;
      equivalente = periodoCivil(plano.comparacao, dia, base ?? atual);
      if ((!plano.comparacao && !base) || !periodoPermitido(equivalente, dia)) return esclarecer('periodo');
    }

    return { acao: 'consulta', chamada: {
      ferramenta, ...atual, deAnterior: equivalente?.de ?? null, ateAnterior: equivalente?.ate ?? null,
      categoria: plano.categoria?.trim() ?? anterior?.categoria ?? null,
      destinatario: plano.destinatario?.trim() ?? anterior?.destinatario ?? null, limite,
    } };
  } catch {
    return esclarecer('periodo');
  }
}
