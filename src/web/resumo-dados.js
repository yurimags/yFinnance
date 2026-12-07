/**
 * resumo-dados.js — o que o Resumo calcula sem tocar no DOM nem na rede.
 * Os totais vêm sempre do servidor; aqui só se completa a série, se escolhe
 * o selo e se decide o que mostrar.
 */
import { diasDe, contem, anterior, granularidade, TIPOS } from './periodo.js';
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

const consulta = (base, pares) => `${base}?${new URLSearchParams(pares)}`;

/**
 * Leitor de uma tela aberta do Resumo. Guarda em memória as respostas por
 * endereço e os dados por período, para a troca entre períodos não repetir
 * consulta. Pedido que falha sai do cache e pode ser tentado de novo. Nada vai
 * para localStorage nem sobrevive à tela: `renderResumo` cria um leitor novo.
 */
export function criarLeitorResumo({ api, hojeISO }) {
  const respostas = new Map();
  const periodos = new Map();
  const memo = (mapa, chave, fazer) => {
    if (!mapa.has(chave)) mapa.set(chave, fazer().catch((e) => { mapa.delete(chave); throw e; }));
    return mapa.get(chave);
  };
  const pedir = (url) => memo(respostas, url, () => Promise.resolve().then(() => api(url)));
  const intervalo = (p) => ({ de: p.de, ate: p.ate, regime: 'competencia' });

  async function ler(periodo) {
    const ant = anterior(periodo);
    const comSaldo = mostrarSaldo(periodo, hojeISO);
    const [receita, serie, categorias, categoriasAnt, recentes, contas, orcamento, assistente] = await Promise.all([
      pedir(consulta('/api/relatorios/receita_para_categoria', intervalo(periodo))),
      periodo.tipo === 'dia' ? null : pedir(consulta('/api/relatorios/serie_temporal', { ...intervalo(periodo), granularidade: granularidade(periodo.tipo) })),
      pedir(consulta('/api/relatorios/por_categoria', intervalo(periodo))),
      pedir(consulta('/api/relatorios/por_categoria', intervalo(ant))),
      pedir(consulta('/api/transacoes', { ...intervalo(periodo), limite: 3, ordem: 'desc' })),
      comSaldo ? pedir('/api/contas') : null,
      periodo.tipo === 'mes' ? pedir(consulta('/api/orcamentos', { mes: periodo.de.slice(0, 7), regime: 'competencia' })) : null,
      pedir('/api/assistente').catch(() => null),
    ]);
    return {
      periodo,
      gastou: Number(receita.total_gasto_centavos ?? 0),
      entrou: Number(receita.total_receita_centavos ?? 0),
      saldoHoje: comSaldo ? Number(contas?.consolidado?.BRL?.total_centavos ?? 0) : null,
      serie: completarSerie(periodo, serie?.pontos ?? [], hojeISO),
      categorias: categorias.itens ?? [],
      recentes: recentes.linhas ?? [],
      orcamento: orcamento?.situacao?.itens?.length > 0 ? orcamento.situacao : null,
      selo: seloDoPeriodo({
        periodo,
        atual: Number(categorias.total_gasto_centavos ?? 0),
        anterior: Number(categoriasAnt.total_gasto_centavos ?? 0),
        orcamento,
      }),
      assistente,
    };
  }

  return {
    carregar: (periodo) => memo(periodos, `${periodo.tipo}|${periodo.de}|${periodo.ate}`, () => ler(periodo)),
    limpar: () => { respostas.clear(); periodos.clear(); },
  };
}

// ---------------------------------------------------------------- atalhos

const ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const intervaloValido = (de, ate) => ISO.test(de ?? '') && ISO.test(ate ?? '') && de <= ate;
const FILTRO_LIMPO = { conta_id: '', categoria_id: '', de: '', ate: '', busca: '', sentido: '', conciliado: '', sem_categoria: false, origem: '' };

/**
 * Os atalhos do Resumo para Lançamentos. Começam de um filtro limpo, para não
 * herdar conta, origem ou busca de uma visita anterior. Formato desconhecido
 * devolve nulo e a tela segue o caminho antigo.
 */
export function filtroDeAtalho(args) {
  const [tipo, a, b, c, d, e] = args ?? [];
  if (tipo === 'categoria' && /^\d+$/.test(a ?? '') && b === 'de' && d === 'ate' && intervaloValido(c, e)) {
    return { ...FILTRO_LIMPO, categoria_id: a, de: c, ate: e, sentido: 'saida' };
  }
  if (tipo === 'periodo' && intervaloValido(a, b)) return { ...FILTRO_LIMPO, de: a, ate: b };
  return null;
}

/** O comparativo do servidor conta em meses: numa semana ou num dia ele mentiria. */
export const analisePermitida = (relatorio, tipo) => relatorio !== 'comparativo' || tipo === 'mes' || tipo === 'ano';

/** `#/relatorios/{nome}/periodo/{tipo}/{de}/{ate}`, vindo de "Ver mais análises". */
export function contextoDeAnalise(args, nomes) {
  const [relatorio, marca, tipo, de, ate] = args ?? [];
  if (marca !== 'periodo' || !nomes.includes(relatorio) || !TIPOS.includes(tipo) || !intervaloValido(de, ate)) return null;
  return { relatorio: analisePermitida(relatorio, tipo) ? relatorio : 'por_categoria', tipo, de, ate };
}

/** O tipo de período guardado no aparelho; qualquer outra coisa volta a Mês. */
export const lerTipoGuardado = (valor) => (TIPOS.includes(valor) ? valor : 'mes');
