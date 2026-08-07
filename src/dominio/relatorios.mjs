/**
 * relatorios.mjs — as sete análises da secao 8.
 *
 * Três regras valem para TODOS eles, sem exceção:
 *
 *  1. **Toda agregação parte de `v_transacoes`** (regra 6.9). Nenhum relatório
 *     consome o resultado de outro; nenhum número é derivado de outro número.
 *  2. **Todo relatório declara o REGIME** no que devolve, e o cabeçalho da tela
 *     o exibe (regra 6.4). Um gasto por categoria em competência e outro em
 *     caixa dão números diferentes, e os dois estão certos — o que não pode é
 *     não dizer qual é qual.
 *  3. **`conta_no_resultado = 1` sempre.** Transferência entre contas e
 *     pagamento de fatura ficam de fora de qualquer análise de gasto (regras
 *     6.2 e 6.3). Sem isso, pagar a fatura viraria a maior "despesa" do mês.
 */
import { exigirDataISO, hojeISO, mesDe, somarMesesNoMes, primeiroDiaDoMes, ultimoDiaDoMesISO, nomeDoDia, diaDaSemana } from '../core/datas.mjs';

export const RELATORIOS = [
  'por_categoria', 'receita_para_categoria', 'serie_temporal',
  'essencial_discricionario', 'comparativo', 'contrapartes', 'dia_da_semana',
];

/**
 * Recorte comum: período, regime e conta. Devolve o `WHERE` já com
 * `conta_no_resultado = 1`, que nunca é opcional.
 */
function recorte({ de, ate, regime = 'competencia', contaId = null, categoriaId = null }) {
  const coluna = regime === 'caixa' ? 'data_efetiva_caixa' : 'data';
  const cond = ['conta_no_resultado = 1', `${coluna} >= ?`, `${coluna} <= ?`];
  const params = [exigirDataISO(de, 'data inicial'), exigirDataISO(ate, 'data final')];

  if (contaId) { cond.push('conta_id = ?'); params.push(Number(contaId)); }
  if (categoriaId) {
    cond.push('(categoria_id = ? OR categoria_id IN (SELECT categoria_id FROM categorias WHERE categoria_pai_id = ?))');
    params.push(Number(categoriaId), Number(categoriaId));
  }

  return { where: `WHERE ${cond.join(' AND ')}`, params, coluna, regime };
}

const cabecalho = (nome, r, extra = {}) => ({
  relatorio: nome,
  regime: r.regime,
  periodo: { inicio: r.params[0], fim: r.params[1] },
  ...extra,
});

// ---------------------------------------------------------------------------
// 1. Gasto por categoria
// ---------------------------------------------------------------------------

/**
 * Hierárquico: cada categoria pai traz as filhas, e o total do pai é o dele
 * MAIS o das filhas. "Sem categoria" entra como linha própria — escondê-la
 * faria as participações somarem menos que 100% sem explicação.
 */
export function porCategoria(db, opcoes) {
  const r = recorte(opcoes);
  const linhas = db
    .prepare(
      `SELECT categoria_id,
              ifnull(categoria_nome, 'Sem categoria') AS categoria,
              ifnull(sum(CASE WHEN valor_centavos < 0 THEN -valor_centavos END), 0) AS gasto_centavos,
              ifnull(sum(CASE WHEN valor_centavos > 0 THEN valor_centavos END), 0)  AS entrada_centavos,
              count(*) AS quantidade,
              ifnull(max(categoria_essencial), 0) AS essencial
         FROM v_transacoes ${r.where}
        GROUP BY categoria_id
        HAVING gasto_centavos > 0 OR entrada_centavos > 0`,
    )
    .all(...r.params);

  const info = new Map(
    db.prepare('SELECT categoria_id, nome, categoria_pai_id FROM categorias').all().map((c) => [c.categoria_id, c]),
  );

  const raizes = new Map();
  for (const l of linhas) {
    const meta = info.get(l.categoria_id);
    const paiId = meta?.categoria_pai_id ?? null;
    const chave = paiId ?? l.categoria_id ?? 'sem';
    if (!raizes.has(chave)) {
      raizes.set(chave, {
        categoria_id: paiId ?? l.categoria_id,
        categoria: paiId ? info.get(paiId).nome : l.categoria,
        gasto_centavos: 0,
        entrada_centavos: 0,
        quantidade: 0,
        essencial: 0,
        filhas: [],
      });
    }
    const raiz = raizes.get(chave);
    raiz.gasto_centavos += l.gasto_centavos;
    raiz.entrada_centavos += l.entrada_centavos;
    raiz.quantidade += l.quantidade;
    if (paiId) raiz.filhas.push(l);
    else raiz.essencial = l.essencial;
  }

  // Categoria que só teve ENTRADA sai fora: este é o relatório de GASTO por
  // categoria, e listar "Receitas — R$ 0,00" ali é ruído que ainda por cima
  // parece defeito. As entradas têm relatório próprio (`receitaParaCategoria`).
  const itens = [...raizes.values()]
    .filter((i) => i.gasto_centavos > 0)
    .sort((a, b) => b.gasto_centavos - a.gasto_centavos);
  for (const i of itens) {
    i.filhas = i.filhas.filter((f) => f.gasto_centavos > 0).sort((a, b) => b.gasto_centavos - a.gasto_centavos);
  }

  const total = itens.reduce((s, x) => s + x.gasto_centavos, 0);
  for (const i of itens) i.participacao = total > 0 ? Math.round((i.gasto_centavos / total) * 1000) / 1000 : 0;

  return cabecalho('por_categoria', r, { total_gasto_centavos: total, itens });
}

// ---------------------------------------------------------------------------
// 2. Fluxo receita → categoria
// ---------------------------------------------------------------------------

/**
 * Para onde foi o dinheiro que entrou.
 *
 * ⚠️ Isto é uma **proporção, não um rastreamento.** O dinheiro é fungível: não
 * existe, no extrato, informação de que ESTE salário pagou AQUELE mercado. O
 * relatório mostra quanto entrou, quanto saiu por categoria, e a fração da
 * receita que cada gasto consumiu. Chamar isso de rastreamento seria inventar
 * um vínculo que o dado não tem — e o campo `observacao` diz isso na resposta.
 */
export function receitaParaCategoria(db, opcoes) {
  const r = recorte(opcoes);

  const receitas = db
    .prepare(
      // `categoria_id` vai junto porque a tela detalha a linha: sem ele, o
      // único jeito de achar os lançamentos seria casar pelo NOME da
      // categoria, e nome não é chave.
      `SELECT categoria_id, ifnull(categoria_nome, 'Outras entradas') AS categoria, sum(valor_centavos) AS total_centavos, count(*) AS quantidade
         FROM v_transacoes ${r.where} AND valor_centavos > 0
        GROUP BY categoria_id ORDER BY total_centavos DESC`,
    )
    .all(...r.params);

  const gastos = db
    .prepare(
      `SELECT categoria_id, ifnull(categoria_nome, 'Sem categoria') AS categoria, -sum(valor_centavos) AS total_centavos, count(*) AS quantidade
         FROM v_transacoes ${r.where} AND valor_centavos < 0
        GROUP BY categoria_id ORDER BY total_centavos DESC`,
    )
    .all(...r.params);

  const totalReceita = receitas.reduce((s, x) => s + x.total_centavos, 0);
  const totalGasto = gastos.reduce((s, x) => s + x.total_centavos, 0);

  return cabecalho('receita_para_categoria', r, {
    total_receita_centavos: totalReceita,
    total_gasto_centavos: totalGasto,
    nao_gasto_centavos: totalReceita - totalGasto,
    taxa_de_poupanca: totalReceita > 0 ? Math.round(((totalReceita - totalGasto) / totalReceita) * 1000) / 1000 : null,
    receitas,
    gastos: gastos.map((g) => ({
      ...g,
      fracao_da_receita: totalReceita > 0 ? Math.round((g.total_centavos / totalReceita) * 1000) / 1000 : null,
    })),
    observacao: 'Proporção, não rastreamento: o extrato não diz qual receita pagou qual gasto.',
  });
}

// ---------------------------------------------------------------------------
// 3. Série temporal
// ---------------------------------------------------------------------------

export function serieTemporal(db, opcoes) {
  const r = recorte(opcoes);
  const granularidade = opcoes.granularidade === 'dia' ? 'dia' : 'mes';
  const expressao = granularidade === 'dia' ? r.coluna : `substr(${r.coluna}, 1, 7)`;

  const pontos = db
    .prepare(
      `SELECT ${expressao} AS periodo,
              ifnull(sum(CASE WHEN valor_centavos > 0 THEN valor_centavos END), 0) AS entradas,
              ifnull(sum(CASE WHEN valor_centavos < 0 THEN valor_centavos END), 0) AS saidas,
              sum(valor_centavos) AS resultado,
              count(*) AS quantidade
         FROM v_transacoes ${r.where}
        GROUP BY periodo ORDER BY periodo`,
    )
    .all(...r.params);

  // Média móvel de 3 pontos das saídas: um mês atípico não vira tendência.
  const comMedia = pontos.map((p, i) => {
    const janela = pontos.slice(Math.max(0, i - 2), i + 1);
    return { ...p, media_movel_saidas: Math.round(janela.reduce((s, x) => s + x.saidas, 0) / janela.length) };
  });

  return cabecalho('serie_temporal', r, { granularidade, pontos: comMedia });
}

// ---------------------------------------------------------------------------
// 4. Essencial vs. discricionário
// ---------------------------------------------------------------------------

/**
 * `essencial` é atributo da CATEGORIA, e é editável. Gasto sem categoria não
 * é nem um nem outro — vira `nao_classificado`, com nome próprio, porque
 * jogá-lo em "discricionário" inflaria o número que eu uso para decidir onde
 * cortar.
 */
export function essencialDiscricionario(db, opcoes) {
  const r = recorte(opcoes);
  const linha = db
    .prepare(
      `SELECT
         ifnull(sum(CASE WHEN valor_centavos < 0 AND categoria_essencial = 1 THEN -valor_centavos END), 0) AS essencial,
         ifnull(sum(CASE WHEN valor_centavos < 0 AND categoria_essencial = 0 THEN -valor_centavos END), 0) AS discricionario,
         ifnull(sum(CASE WHEN valor_centavos < 0 AND categoria_id IS NULL THEN -valor_centavos END), 0)    AS nao_classificado,
         ifnull(sum(CASE WHEN valor_centavos > 0 THEN valor_centavos END), 0) AS receita
       FROM v_transacoes ${r.where}`,
    )
    .get(...r.params);

  const totalGasto = linha.essencial + linha.discricionario + linha.nao_classificado;
  const fracao = (v) => (totalGasto > 0 ? Math.round((v / totalGasto) * 1000) / 1000 : 0);

  const porMes = db
    .prepare(
      `SELECT substr(${r.coluna}, 1, 7) AS mes,
              ifnull(sum(CASE WHEN valor_centavos < 0 AND categoria_essencial = 1 THEN -valor_centavos END), 0) AS essencial,
              ifnull(sum(CASE WHEN valor_centavos < 0 AND categoria_essencial = 0 THEN -valor_centavos END), 0) AS discricionario,
              ifnull(sum(CASE WHEN valor_centavos < 0 AND categoria_id IS NULL THEN -valor_centavos END), 0)    AS nao_classificado
         FROM v_transacoes ${r.where}
        GROUP BY mes ORDER BY mes`,
    )
    .all(...r.params);

  return cabecalho('essencial_discricionario', r, {
    essencial_centavos: linha.essencial,
    discricionario_centavos: linha.discricionario,
    nao_classificado_centavos: linha.nao_classificado,
    receita_centavos: linha.receita,
    total_gasto_centavos: totalGasto,
    fracao_essencial: fracao(linha.essencial),
    fracao_discricionaria: fracao(linha.discricionario),
    fracao_nao_classificada: fracao(linha.nao_classificado),
    // Quanto do essencial a receita cobre. Abaixo de 1, o mês não fecha nem
    // pagando só o indispensável.
    cobertura_do_essencial: linha.essencial > 0 ? Math.round((linha.receita / linha.essencial) * 100) / 100 : null,
    por_mes: porMes,
  });
}

// ---------------------------------------------------------------------------
// 5. Comparativo período a período
// ---------------------------------------------------------------------------

/**
 * Dois recortes lado a lado, por categoria. `variacao_pct` é `null` quando o
 * período anterior foi zero: crescer a partir de zero não tem percentual, e
 * imprimir `Infinity` ou `100%` ali seria inventar.
 */
export function comparativo(db, { de, ate, deAnterior, ateAnterior, regime = 'competencia', contaId = null }) {
  const atual = porCategoria(db, { de, ate, regime, contaId });
  const anterior = porCategoria(db, { de: deAnterior, ate: ateAnterior, regime, contaId });

  const mapaAnterior = new Map(anterior.itens.map((i) => [i.categoria, i]));
  const nomes = new Set([...atual.itens.map((i) => i.categoria), ...anterior.itens.map((i) => i.categoria)]);

  const itens = [...nomes].map((nome) => {
    const a = atual.itens.find((i) => i.categoria === nome);
    const b = mapaAnterior.get(nome);
    const agora = a?.gasto_centavos ?? 0;
    const antes = b?.gasto_centavos ?? 0;
    return {
      categoria: nome,
      atual_centavos: agora,
      anterior_centavos: antes,
      variacao_centavos: agora - antes,
      variacao_pct: antes > 0 ? Math.round(((agora - antes) / antes) * 1000) / 10 : null,
      novo: antes === 0 && agora > 0,
      sumiu: agora === 0 && antes > 0,
    };
  }).sort((x, y) => Math.abs(y.variacao_centavos) - Math.abs(x.variacao_centavos));

  return {
    relatorio: 'comparativo',
    regime,
    periodo: { inicio: de, fim: ate },
    periodo_anterior: { inicio: deAnterior, fim: ateAnterior },
    total_atual_centavos: atual.total_gasto_centavos,
    total_anterior_centavos: anterior.total_gasto_centavos,
    variacao_centavos: atual.total_gasto_centavos - anterior.total_gasto_centavos,
    variacao_pct: anterior.total_gasto_centavos > 0
      ? Math.round(((atual.total_gasto_centavos - anterior.total_gasto_centavos) / anterior.total_gasto_centavos) * 1000) / 10
      : null,
    itens,
  };
}

/** O período imediatamente anterior, do mesmo tamanho. */
export function periodoAnterior(de, ate) {
  exigirDataISO(de);
  exigirDataISO(ate);
  // Mês cheio compara com o mês cheio anterior; qualquer outro recorte desloca
  // pela mesma quantidade de meses, preservando o dia.
  if (de === primeiroDiaDoMes(mesDe(de)) && ate === ultimoDiaDoMesISO(mesDe(ate))) {
    const mesAnterior = somarMesesNoMes(mesDe(de), -1);
    return { de: primeiroDiaDoMes(mesAnterior), ate: ultimoDiaDoMesISO(mesAnterior) };
  }
  const meses = (Number(ate.slice(0, 4)) - Number(de.slice(0, 4))) * 12
    + (Number(ate.slice(5, 7)) - Number(de.slice(5, 7))) + 1;
  return {
    de: somarMesesNoMes(mesDe(de), -meses) + de.slice(7),
    ate: somarMesesNoMes(mesDe(ate), -meses) + ate.slice(7),
  };
}

// ---------------------------------------------------------------------------
// 6. Maiores contrapartes
// ---------------------------------------------------------------------------

/**
 * Agrupa pela descrição NORMALIZADA, não pela crua: "MERCADO XYZ 12/08" e
 * "MERCADO XYZ 19/08" são a mesma contraparte, e agrupar pelo texto original
 * daria duas linhas de uma compra cada.
 */
export function contrapartes(db, opcoes) {
  const r = recorte(opcoes);
  const limite = Math.min(Math.max(Number(opcoes.limite ?? 25), 1), 200);

  const itens = db
    .prepare(
      `SELECT CASE WHEN contraparte <> '' THEN contraparte ELSE descricao END AS quem,
              -sum(valor_centavos) AS total_centavos,
              count(*) AS quantidade,
              min(${r.coluna}) AS primeira,
              max(${r.coluna}) AS ultima,
              -round(avg(valor_centavos)) AS media_centavos
         FROM v_transacoes ${r.where} AND valor_centavos < 0
        GROUP BY lower(CASE WHEN contraparte <> '' THEN contraparte ELSE descricao END)
        ORDER BY total_centavos DESC
        LIMIT ?`,
    )
    .all(...r.params, limite);

  const total = db
    .prepare(`SELECT ifnull(-sum(valor_centavos), 0) AS t FROM v_transacoes ${r.where} AND valor_centavos < 0`)
    .get(...r.params).t;

  return cabecalho('contrapartes', r, {
    total_gasto_centavos: total,
    itens: itens.map((i) => ({
      ...i,
      participacao: total > 0 ? Math.round((i.total_centavos / total) * 1000) / 1000 : 0,
    })),
  });
}

// ---------------------------------------------------------------------------
// 7. Análise por dia da semana
// ---------------------------------------------------------------------------

/**
 * A semana começa no DOMINGO (secao 8). O dia é calculado em JS, e não com
 * `strftime('%w')` do SQLite, porque `strftime` interpretaria a data como UTC
 * — a mesma armadilha de fuso da regra 6.8, agora dentro do SQL.
 */
export function diaDaSemanaRelatorio(db, opcoes) {
  const r = recorte(opcoes);
  const linhas = db
    .prepare(
      `SELECT ${r.coluna} AS dia, valor_centavos FROM v_transacoes ${r.where} AND valor_centavos < 0`,
    )
    .all(...r.params);

  const baldes = Array.from({ length: 7 }, (_, i) => ({
    dia_indice: i,
    dia: ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][i],
    total_centavos: 0,
    quantidade: 0,
    dias_distintos: new Set(),
  }));

  for (const l of linhas) {
    const b = baldes[diaDaSemana(l.dia)];
    b.total_centavos += -l.valor_centavos;
    b.quantidade += 1;
    b.dias_distintos.add(l.dia);
  }

  const total = baldes.reduce((s, b) => s + b.total_centavos, 0);

  return cabecalho('dia_da_semana', r, {
    total_gasto_centavos: total,
    itens: baldes.map((b) => ({
      dia_indice: b.dia_indice,
      dia: b.dia,
      total_centavos: b.total_centavos,
      quantidade: b.quantidade,
      // Média POR DIA daquele nome que teve movimento — sem isso, um período
      // com 5 sábados e 4 domingos faria sábado parecer mais caro só por ser
      // mais frequente.
      media_por_ocorrencia_centavos: b.dias_distintos.size > 0 ? Math.round(b.total_centavos / b.dias_distintos.size) : 0,
      dias_com_movimento: b.dias_distintos.size,
      participacao: total > 0 ? Math.round((b.total_centavos / total) * 1000) / 1000 : 0,
    })),
  });
}

// ---------------------------------------------------------------------------
// Despacho
// ---------------------------------------------------------------------------

export function gerar(db, nome, opcoes) {
  const de = opcoes.de ?? primeiroDiaDoMes(mesDe(opcoes.hoje ?? hojeISO()));
  const ate = opcoes.ate ?? ultimoDiaDoMesISO(mesDe(opcoes.hoje ?? hojeISO()));
  const comum = { ...opcoes, de, ate };

  switch (nome) {
    case 'por_categoria': return porCategoria(db, comum);
    case 'receita_para_categoria': return receitaParaCategoria(db, comum);
    case 'serie_temporal': return serieTemporal(db, comum);
    case 'essencial_discricionario': return essencialDiscricionario(db, comum);
    case 'contrapartes': return contrapartes(db, comum);
    case 'dia_da_semana': return diaDaSemanaRelatorio(db, comum);
    case 'comparativo': {
      const anterior = periodoAnterior(de, ate);
      return comparativo(db, { ...comum, deAnterior: anterior.de, ateAnterior: anterior.ate });
    }
    default: {
      const e = new Error(`relatório desconhecido; use um de: ${RELATORIOS.join(', ')}`);
      e.status = 400;
      e.campo = 'relatorio';
      throw e;
    }
  }
}

export { nomeDoDia };
