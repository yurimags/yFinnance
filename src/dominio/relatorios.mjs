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
 *
 * ## ⛔ O QUE O POSTGRES MUDOU AQUI, e este é o módulo onde mais dói
 *
 * Este arquivo não lê linhas: ele SOMA dinheiro. E `sum(bigint)` devolve
 * `numeric` no Postgres, que o driver `pg` entrega como STRING (armadilha 52).
 * O defeito não seria um erro — seria um número errado e plausível:
 * `0 + "148000"` é `"0148000"`, e `"148000" > 90000` compara TEXTO, onde
 * `"9" > "1"`. Um relatório de gasto ordenado por string põe R$ 9,00 acima de
 * R$ 1.480,00 e não avisa ninguém.
 *
 * A defesa é dupla, e as duas metades são necessárias:
 *
 *   · `::bigint` na CONSULTA — tira o `numeric`, que é o que a regra 1 proíbe
 *     para dinheiro, e é o que as views do schema já fazem;
 *   · `Number()` na BORDA — `paraInteiro()` abaixo, num lugar só, recusando
 *     alto em vez de arredondar em silêncio acima de 2^53.
 *
 * ⚠️ E `count(*)` é `bigint` também: vai `::int` na consulta, porque contador
 * não tem por que ser string nem passar pela borda de dinheiro.
 *
 * ## ⛔ Duas armadilhas de DIALETO que o SQLite perdoava
 *
 *  1. **`HAVING` não enxerga apelido de saída.** `HAVING gasto_centavos > 0`
 *     funcionava no SQLite e o Postgres recusa a consulta inteira ("column
 *     does not exist"). A expressão é repetida no `having`, e é por isso que
 *     ela aparece duas vezes em `porCategoria`;
 *  2. **`GROUP BY` não aceita coluna solta.** `select categoria_nome … group by
 *     categoria_id` era legal no SQLite (escolhia uma linha qualquer) e é erro
 *     no Postgres. Onde a coluna é 1:1 com a chave, ela entra no `group by`;
 *     onde não é — o `quem` de `contrapartes`, agrupado por `lower(…)` —, ela
 *     vira `min(…)`, que ao menos é DETERMINÍSTICO, coisa que a escolha
 *     arbitrária do SQLite nunca foi.
 */
import { exigirDataISO, hojeISO, mesDe, somarMesesNoMes, primeiroDiaDoMes, ultimoDiaDoMesISO, nomeDoDia, diaDaSemana } from '../core/datas.mjs';

export const RELATORIOS = [
  'por_categoria', 'receita_para_categoria', 'serie_temporal',
  'essencial_discricionario', 'comparativo', 'contrapartes', 'dia_da_semana',
];

/**
 * ⛔ A BORDA ONDE O TOTAL DEIXA DE SER STRING (armadilha 52).
 *
 * Num lugar só, e recusando alto: um total acima de 2^53 vira 500 com o número
 * na mensagem, e não um arredondamento calado. O teto por lançamento de
 * `core/money.mjs` torna isso inalcançável em volume plausível — esta função é
 * a cinta que prova que continua assim.
 */
function paraInteiro(valor, nome) {
  if (valor === null || valor === undefined) return null;
  const n = Number(valor);
  if (!Number.isSafeInteger(n)) {
    const e = new Error(`${nome} passou do inteiro seguro do JS: ${valor}`);
    e.status = 500;
    e.campo = nome;
    throw e;
  }
  return n;
}

/** Aplica `paraInteiro` às colunas nomeadas de uma linha agregada. */
function normalizar(linha, colunas) {
  const saida = { ...linha };
  for (const c of colunas) {
    if (c in saida) saida[c] = paraInteiro(saida[c], c);
  }
  return saida;
}

/**
 * Recorte comum: período, regime e conta. Devolve o `where` já com
 * `conta_no_resultado = 1`, que nunca é opcional.
 *
 * ⛔ Os placeholders são POSICIONAIS e são numerados a partir de `params.length`
 * NO MOMENTO DO PUSH. Escrever `$3` à mão porque "é a terceira condição" é a
 * forma exata de comparar a coluna certa com o valor errado, calado — e quem
 * concatena mais condições depois (`and valor_centavos < 0`, `limit $n`) conta
 * a partir de `r.params.length`, nunca de um número escrito no fonte.
 */
function recorte({ de, ate, regime = 'competencia', contaId = null, categoriaId = null }) {
  const coluna = regime === 'caixa' ? 'data_efetiva_caixa' : 'data';
  const params = [exigirDataISO(de, 'data inicial'), exigirDataISO(ate, 'data final')];
  const cond = ['conta_no_resultado = 1', `${coluna} >= $1`, `${coluna} <= $2`];

  if (contaId) {
    params.push(Number(contaId));
    cond.push(`conta_id = $${params.length}`);
  }
  if (categoriaId) {
    // O mesmo valor nas duas pontas reusa o MESMO `$n`: um segundo placeholder
    // seria uma segunda chance de os dois divergirem.
    params.push(Number(categoriaId));
    cond.push(`(categoria_id = $${params.length}
                or categoria_id in (select categoria_id from categorias where categoria_pai_id = $${params.length}))`);
  }

  return { where: `where ${cond.join(' and ')}`, params, coluna, regime };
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

/** As duas somas de `porCategoria`, escritas uma vez e usadas no `select` e no `having`. */
const GASTO = "coalesce(sum(case when valor_centavos < 0 then -valor_centavos end), 0)";
const ENTRADA = "coalesce(sum(case when valor_centavos > 0 then valor_centavos end), 0)";

/**
 * Hierárquico: cada categoria pai traz as filhas, e o total do pai é o dele
 * MAIS o das filhas. "Sem categoria" entra como linha própria — escondê-la
 * faria as participações somarem menos que 100% sem explicação.
 */
export async function porCategoria(db, opcoes) {
  const r = recorte(opcoes);
  const brutas = await db.todos(
    // `categoria_nome` entra no `group by` porque é 1:1 com `categoria_id` (vem
    // do mesmo join) e o Postgres não aceita coluna solta em agregação. Agrupar
    // pelos dois não muda um único grupo.
    `select categoria_id,
            coalesce(categoria_nome, 'Sem categoria') as categoria,
            ${GASTO}::bigint as gasto_centavos,
            ${ENTRADA}::bigint as entrada_centavos,
            count(*)::int as quantidade,
            coalesce(max(categoria_essencial), 0)::int as essencial
       from v_transacoes ${r.where}
      group by categoria_id, categoria_nome
     having ${GASTO} > 0 or ${ENTRADA} > 0`,
    r.params,
  );
  const categorias = await db.todos('select categoria_id, nome, categoria_pai_id from categorias');
  return cabecalho('por_categoria', r, organizarPorCategoria(brutas, categorias));
}

/** A hierarquia e as participações partem somente dos grupos SQL agregados. */
function organizarPorCategoria(brutas, categorias) {
  const linhas = brutas.map((l) => ({
    ...normalizar(l, ['categoria_id', 'gasto_centavos', 'entrada_centavos']),
  }));

  const info = new Map(
    categorias
      .map((c) => [Number(c.categoria_id), {
        ...c,
        categoria_id: Number(c.categoria_id),
        categoria_pai_id: c.categoria_pai_id === null ? null : Number(c.categoria_pai_id),
      }]),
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

  return { total_gasto_centavos: total, itens };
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
export async function receitaParaCategoria(db, opcoes) {
  const r = recorte(opcoes);
  // Os dois sentidos compartilham a leitura cifrada e mantêm suas próprias
  // somas/contagens. Só os grupos agregados chegam ao JavaScript.
  const grupos = (await db.todos(
    `select categoria_id, categoria_nome,
            coalesce(sum(case when valor_centavos > 0 then valor_centavos end), 0)::bigint as receita_centavos,
            coalesce(-sum(case when valor_centavos < 0 then valor_centavos end), 0)::bigint as gasto_centavos,
            count(*) filter (where valor_centavos > 0)::int as quantidade_receitas,
            count(*) filter (where valor_centavos < 0)::int as quantidade_gastos
       from v_transacoes ${r.where} group by categoria_id, categoria_nome`,
    r.params,
  )).map(l => normalizar(l, ['categoria_id', 'receita_centavos', 'gasto_centavos']));
  const receitas = grupos.filter(l => l.quantidade_receitas > 0).map(l => ({
    categoria_id: l.categoria_id, categoria: l.categoria_nome ?? 'Outras entradas',
    total_centavos: l.receita_centavos, quantidade: l.quantidade_receitas,
  })).sort((a, b) => b.total_centavos - a.total_centavos);
  const gastos = grupos.filter(l => l.quantidade_gastos > 0).map(l => ({
    categoria_id: l.categoria_id, categoria: l.categoria_nome ?? 'Sem categoria',
    total_centavos: l.gasto_centavos, quantidade: l.quantidade_gastos,
  })).sort((a, b) => b.total_centavos - a.total_centavos);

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

export async function serieTemporal(db, opcoes) {
  const r = recorte(opcoes);
  const granularidade = opcoes.granularidade === 'dia' ? 'dia' : 'mes';
  // `left(x, 7)` e não `substr(x, 1, 7)`: a data é TEXT ISO, e o prefixo de 7
  // caracteres é o mês. Nenhuma aritmética de data acontece no SQL (regra 6.8).
  const expressao = granularidade === 'dia' ? r.coluna : `left(${r.coluna}, 7)`;

  const pontos = (await db.todos(
    `select ${expressao} as periodo,
            coalesce(sum(case when valor_centavos > 0 then valor_centavos end), 0)::bigint as entradas,
            coalesce(sum(case when valor_centavos < 0 then valor_centavos end), 0)::bigint as saidas,
            sum(valor_centavos)::bigint as resultado,
            count(*)::int as quantidade
       from v_transacoes ${r.where}
      group by ${expressao} order by ${expressao}`,
    r.params,
  )).map((p) => normalizar(p, ['entradas', 'saidas', 'resultado']));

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
export async function essencialDiscricionario(db, opcoes) {
  const r = recorte(opcoes);
  const fatias = ['essencial', 'discricionario', 'nao_classificado'];

  const linha = normalizar(
    await db.um(
      `with recorte as materialized (
         select left(${r.coluna}, 7) as mes, valor_centavos, categoria_id, categoria_essencial
           from v_transacoes ${r.where}
       ), geral as (
         select coalesce(sum(case when valor_centavos < 0 and categoria_essencial = 1 then -valor_centavos end), 0)::bigint as essencial,
                coalesce(sum(case when valor_centavos < 0 and categoria_essencial = 0 then -valor_centavos end), 0)::bigint as discricionario,
                coalesce(sum(case when valor_centavos < 0 and categoria_id is null then -valor_centavos end), 0)::bigint as nao_classificado,
                coalesce(sum(case when valor_centavos > 0 then valor_centavos end), 0)::bigint as receita
           from recorte
       ), mensal as (
         select mes,
                coalesce(sum(case when valor_centavos < 0 and categoria_essencial = 1 then -valor_centavos end), 0)::bigint as essencial,
                coalesce(sum(case when valor_centavos < 0 and categoria_essencial = 0 then -valor_centavos end), 0)::bigint as discricionario,
                coalesce(sum(case when valor_centavos < 0 and categoria_id is null then -valor_centavos end), 0)::bigint as nao_classificado
           from recorte group by mes
       )
       select geral.*, (select coalesce(jsonb_agg(to_jsonb(m) order by m.mes), '[]'::jsonb) from mensal m) as __yf_por_mes
         from geral`,
      r.params,
    ),
    [...fatias, 'receita'],
  );
  const totalGasto = linha.essencial + linha.discricionario + linha.nao_classificado;
  const fracao = (v) => (totalGasto > 0 ? Math.round((v / totalGasto) * 1000) / 1000 : 0);
  const porMes = linha.__yf_por_mes.map(l => normalizar(l, fatias));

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
 *
 * ⛔ São DUAS agregações independentes sobre a mesma base cifrada (regra 9).
 * A base é decifrada uma vez; derivar o anterior do atual daria outro número.
 */
export async function comparativo(db, { de, ate, deAnterior, ateAnterior, regime = 'competencia', contaId = null }) {
  const a = recorte({ de, ate, regime, contaId });
  const b = recorte({ de: deAnterior, ate: ateAnterior, regime, contaId });
  const params = [a.params[0], a.params[1], b.params[0], b.params[1]];
  if (contaId) params.push(Number(contaId));
  // UNION ALL mantém inclusive períodos sobrepostos ou idênticos: cada um
  // soma a própria seleção, sem subtrair um total do outro. Só grupos saem SQL.
  const agregar = (periodo, inicio, fim) => `
    select '${periodo}' as periodo, categoria_id,
           coalesce(categoria_nome, 'Sem categoria') as categoria,
           ${GASTO}::bigint as gasto_centavos, ${ENTRADA}::bigint as entrada_centavos,
           count(*)::int as quantidade, coalesce(max(categoria_essencial), 0)::int as essencial
      from base where data_periodo >= $${inicio} and data_periodo <= $${fim}
     group by categoria_id, categoria_nome
    having ${GASTO} > 0 or ${ENTRADA} > 0`;
  const grupos = await db.todos(`
    with base as materialized (
      select ${a.coluna} as data_periodo, categoria_id, categoria_nome,
             categoria_essencial, valor_centavos
        from v_transacoes
       where conta_no_resultado = 1
         and ((${a.coluna} >= $1 and ${a.coluna} <= $2)
           or (${a.coluna} >= $3 and ${a.coluna} <= $4))
         ${contaId ? 'and conta_id = $5' : ''}
    )
    ${agregar('atual', 1, 2)} union all ${agregar('anterior', 3, 4)}`, params);
  const categorias = await db.todos('select categoria_id, nome, categoria_pai_id from categorias');
  const atual = organizarPorCategoria(grupos.filter(g => g.periodo === 'atual'), categorias);
  const anterior = organizarPorCategoria(grupos.filter(g => g.periodo === 'anterior'), categorias);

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

/** Quem recebeu, escrito uma vez: o `select`, o `group by` e o `min()` usam o mesmo texto. */
const QUEM = "case when contraparte <> '' then contraparte else descricao end";

/**
 * Agrupa pela descrição NORMALIZADA, não pela crua: "MERCADO XYZ 12/08" e
 * "MERCADO XYZ 19/08" são a mesma contraparte, e agrupar pelo texto original
 * daria duas linhas de uma compra cada.
 *
 * ⚠️ O nome exibido é `min(…)` e não a coluna solta. O SQLite devolvia uma
 * grafia QUALQUER do grupo; o Postgres recusa a consulta. `min()` escolhe
 * sempre a mesma — a lista deixa de mudar de grafia entre duas execuções sobre
 * os mesmos dados, o que é uma propriedade melhor que a anterior, não pior.
 */
export async function contrapartes(db, opcoes) {
  const r = recorte(opcoes);
  const limite = Math.min(Math.max(Number(opcoes.limite ?? 25), 1), 200);
  const params = [...r.params, limite];

  const linha = await db.um(
    `with recorte as materialized (
       select ${QUEM} as quem_original, ${r.coluna} as dia, valor_centavos
         from v_transacoes ${r.where} and valor_centavos < 0
     ), grupos as (
       select min(quem_original) as quem, (-sum(valor_centavos))::bigint as total_centavos,
              count(*)::int as quantidade, min(dia) as primeira, max(dia) as ultima,
              (-round(avg(valor_centavos)))::bigint as media_centavos
         from recorte group by lower(quem_original)
         order by total_centavos desc limit $${params.length}
     ), geral as (select coalesce((-sum(valor_centavos))::bigint, 0) as total from recorte)
     select geral.total, (select coalesce(jsonb_agg(to_jsonb(g) order by g.total_centavos desc), '[]'::jsonb) from grupos g) as itens
       from geral`,
    params,
  );
  const itens = linha.itens.map(i => normalizar(i, ['total_centavos', 'media_centavos']));
  const total = paraInteiro(linha.total, 'total_gasto_centavos');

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
 * A semana começa no DOMINGO (secao 8). O dia é calculado em JS, e não no SQL,
 * porque uma função de data do banco interpretaria a data como UTC — a mesma
 * armadilha de fuso da regra 6.8, agora dentro do SQL. Toda aritmética de data
 * vive em `core/datas.mjs`, via `Date.UTC`.
 *
 * ⚠️ Isto ficou MAIS importante com o Postgres, não menos: `extract(dow from …)`
 * exigiria converter a coluna `text` em `date` dentro da consulta, que é
 * exatamente a conversão que a regra 6.8 recusa.
 */
export async function diaDaSemanaRelatorio(db, opcoes) {
  const r = recorte(opcoes);
  const linhas = await db.todos(
    `select ${r.coluna} as dia, valor_centavos from v_transacoes ${r.where} and valor_centavos < 0`,
    r.params,
  );

  const baldes = Array.from({ length: 7 }, (_, i) => ({
    dia_indice: i,
    dia: ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][i],
    total_centavos: 0,
    quantidade: 0,
    dias_distintos: new Set(),
  }));

  for (const l of linhas) {
    const b = baldes[diaDaSemana(l.dia)];
    // `valor_centavos` é `bigint`, isto é, STRING: sem o `paraInteiro` o `+=`
    // abaixo concatenaria texto em vez de somar centavos.
    b.total_centavos += -paraInteiro(l.valor_centavos, 'valor_centavos');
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

export async function gerar(db, nome, opcoes) {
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
