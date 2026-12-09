/**
 * transacoes.mjs — o coração do app.
 *
 * Duas coisas aqui não são negociáveis:
 *
 *  1. Todo total sai de `v_transacoes`, que já aplica as regras 6.2/6.3
 *     (transferência interna e pagamento de fatura fora do resultado).
 *     Nenhum total é derivado de outro total (regra 6.9).
 *  2. A paginação é feita no BANCO. Trazer 50.000 linhas para a memória e
 *     fatiar em JS funciona no teste e morre no uso real.
 */
import { transacao, emTransacao, inserirOuAtualizar } from '../core/banco.mjs';
import { exigirDataISO, ehDataISO, hojeISO, agoraISO, mesDe } from '../core/datas.mjs';
import { ehCentavosValidos, TETO_BRL } from '../core/money.mjs';
import { hashDedupe } from '../importadores/dedupe.mjs';
import { registrar, diferenca } from './auditoria.mjs';
import { ErroDeDominio, limitarTexto } from './contas.mjs';
import { idDeSistema } from './categorias.mjs';
import { PREFACIO_PREVIA } from './comprovantes.mjs';
import crypto from 'node:crypto';

export const METODOS = ['pix', 'debito', 'credito', 'boleto', 'ted', 'dinheiro', 'transferencia_interna'];
export const ORIGENS = ['manual', 'ofx', 'csv_conta', 'csv_fatura', 'pdf_fatura', 'recorrencia'];
export const REGIMES = ['competencia', 'caixa'];

/**
 * ⛔ A violação de unicidade é reconhecida por CÓDIGO, não por mensagem.
 *
 * O SQLite dizia "UNIQUE constraint failed"; o Postgres diz "duplicate key value
 * violates unique constraint". O `/UNIQUE/i` de antes casava com o primeiro e
 * NÃO casa com o segundo — o 409 do lançamento duplicado viraria 500, e só na
 * primeira reimportação de um OFX em produção. `23505` é o `unique_violation` do
 * SQLSTATE e não depende de idioma nem de versão.
 */
const UNIQUE_VIOLATION = '23505';

// ---------------------------------------------------------------------------
// A borda onde `bigint` deixa de ser string (armadilha 52)
// ---------------------------------------------------------------------------

/**
 * ⛔ TODO ID E TODO CENTAVO DESTA TABELA É `bigint`, E `bigint` VOLTA STRING.
 *
 * Aqui isso não seria "um tipo esquisito na resposta": `transacao_id` é
 * comparado por identidade em quase todo o resto do projeto (o par de
 * transferência, a fatura, a parcela), e `valor_centavos` entra em SOMA. Com
 * string, `-12345 === "-12345"` é falso e `0 + "-12345"` é `"0-12345"` — nenhum
 * dos dois lança, os dois mentem.
 *
 * ⚠️ Ficam FORA da lista, e a ausência é deliberada: `categoria_manual`,
 * `conciliado` e `categoria_essencial` são `smallint`; `parcela_numero` e
 * `parcela_total` são `integer`; `conta_no_resultado` é o `case` da view. Todos
 * já voltam como NÚMERO, e `t.conciliado === 1` segue exato.
 */
const COLUNAS_INTEIRAS = [
  'transacao_id',
  'conta_id',
  'categoria_id',
  'valor_centavos',
  'iof_centavos',
  'transferencia_par_id',
  'estorno_de_id',
  'lote_importacao_id',
  'fatura_id',
  'parcelamento_id',
  'pagamento_de_fatura_id',
  'assinatura_id',
];

function paraInteiro(valor, coluna) {
  if (valor === null || valor === undefined) return null;
  const n = Number(valor);
  if (!Number.isSafeInteger(n)) {
    throw new ErroDeDominio(`${coluna} passou do inteiro seguro do JS: ${valor}`, { status: 500, campo: coluna });
  }
  return n;
}

/**
 * Uma linha de `transacoes`/`v_transacoes` pronta para sair daqui.
 *
 * ⛔ `busca` é REMOVIDA, e não é firula. A coluna `tsvector` nasceu num `ALTER
 * TABLE` anterior ao `create view v_transacoes`, então o `t.*` da view a
 * arrasta junto — e `select *` a devolveria em TODA linha de TODA listagem, na
 * resposta da API, no export JSON e no backup. É o índice, não o dado: quem
 * pede um lançamento não pediu o vetor de busca dele.
 */
function normalizar(linha) {
  if (!linha) return null;
  const saida = { ...linha };
  delete saida.busca;
  for (const coluna of COLUNAS_INTEIRAS) {
    if (coluna in saida) saida[coluna] = paraInteiro(saida[coluna], coluna);
  }
  return saida;
}

/**
 * Roda `fn` numa unidade de trabalho só — mas SEM abrir savepoint à toa.
 *
 * ⚠️ Armadilha 59: fora de transação, cada consulta avulsa custa quatro idas de
 * rede (`begin`, `set_config`, a consulta, `commit`). `listar()` faz quatro
 * consultas (linhas, contagem, tags e canal de entrada); pagá-las juntas poupa
 * três viagens em cada uma, e de quebra todas enxergam o MESMO instantâneo —
 * `total` deixa de poder discordar das linhas.
 *
 * ⛔ O `emTransacao` é o ponto: chamado de DENTRO de uma transação já aberta
 * (`criar`, `atualizar`, um laço de importação), `transacao()` abriria um
 * SAVEPOINT, que são duas viagens a mais para não garantir nada de novo. Aqui o
 * caminho aninhado não paga nada.
 */
function numaIdaSo(db, fn) {
  return emTransacao(db) ? fn() : transacao(db, fn);
}

// ---------------------------------------------------------------------------
// Consulta
// ---------------------------------------------------------------------------

/**
 * Monta o WHERE do filtro composto. Devolve `{ sql, params }`.
 * Toda comparação é parametrizada — nenhuma concatenação de valor (regra 4.5).
 *
 * ⛔ OS PLACEHOLDERS SÃO POSICIONAIS, e é por isso que existe `marcar()`.
 * `$1` é o primeiro valor do ARRAY, e não "o próximo `?`": montar uma condição
 * antes de empurrar o valor dela não dá erro de sintaxe nenhum — compara a
 * coluna errada com o valor errado, calado. `marcar()` empurra e devolve o
 * número na mesma expressão, que é a única forma de os dois não se separarem.
 */
export function montarFiltro(f = {}, { entradaCanal = null } = {}) {
  const cond = [];
  const params = [];
  const regime = REGIMES.includes(f.regime) ? f.regime : 'competencia';
  const colunaData = regime === 'caixa' ? 'data_efetiva_caixa' : 'data';

  const marcar = (valor) => {
    params.push(valor);
    return `$${params.length}`;
  };

  const listaDeIds = (v) => (Array.isArray(v) ? v : [v]).map(Number).filter(Number.isInteger);

  if (f.conta_id !== undefined && f.conta_id !== null && f.conta_id !== '') {
    const ids = listaDeIds(f.conta_id);
    // `= any($n::bigint[])` e não `IN (?, ?, ?)`: um placeholder só para a lista
    // inteira. A forma antiga fazia o número de `$n` depender do TAMANHO da
    // lista, e é aí que a numeração posicional desanda na revisão seguinte.
    if (ids.length) cond.push(`conta_id = any(${marcar(ids)}::bigint[])`);
  }

  if (f.sem_categoria) {
    cond.push('categoria_id is null');
  } else if (f.categoria_id !== undefined && f.categoria_id !== null && f.categoria_id !== '') {
    const ids = listaDeIds(f.categoria_id);
    if (ids.length) {
      // Filtrar por categoria pai inclui as filhas — é o que a tela promete.
      //
      // `categoria_exata` desliga isso, e existe porque nem toda tela agrega
      // igual: o relatório `por_categoria` soma as filhas dentro do pai (a
      // inclusão CASA com a linha), mas `receita_para_categoria` agrupa por
      // `categoria_id` cru, uma linha por categoria. Detalhar a linha do pai
      // com as filhas juntas mostraria mais lançamentos do que a linha conta —
      // o detalhe divergindo do total que ele explica.
      // O MESMO `$n` serve às duas metades da condição: a versão de SQLite
      // empurrava a lista de ids duas vezes porque `?` é posicional-por-ordem.
      // Com `$n` o valor é nomeado, e repeti-lo seria só uma segunda chance de
      // as duas cópias divergirem.
      const p = marcar(ids);
      cond.push(f.categoria_exata
        ? `categoria_id = any(${p}::bigint[])`
        : `(categoria_id = any(${p}::bigint[])
            or categoria_id in (select categoria_id from categorias where categoria_pai_id = any(${p}::bigint[])))`);
    }
  }

  if (f.de) cond.push(`${colunaData} >= ${marcar(exigirDataISO(f.de, 'data inicial'))}`);
  if (f.ate) cond.push(`${colunaData} <= ${marcar(exigirDataISO(f.ate, 'data final'))}`);
  // `substr(x, 1, 7)` → `left(x, 7)`. As datas continuam TEXT ISO-8601, então o
  // recorte de mês continua sendo os 7 primeiros caracteres — e não uma
  // extração de `timestamptz`, que não existe em lugar nenhum deste schema.
  if (f.mes) cond.push(`left(${colunaData}, 7) = ${marcar(String(f.mes))}`);

  if (f.valor_min !== undefined && f.valor_min !== null && f.valor_min !== '') {
    cond.push(`valor_centavos >= ${marcar(Number(f.valor_min))}`);
  }
  if (f.valor_max !== undefined && f.valor_max !== null && f.valor_max !== '') {
    cond.push(`valor_centavos <= ${marcar(Number(f.valor_max))}`);
  }

  if (f.sentido === 'saida') cond.push('valor_centavos < 0');
  if (f.sentido === 'entrada') cond.push('valor_centavos > 0');

  if (f.metodo) cond.push(`metodo = ${marcar(String(f.metodo))}`);
  if (f.origem) cond.push(`origem = ${marcar(String(f.origem))}`);
  if (entradaCanal) {
    const canal = marcar(entradaCanal.canal);
    const lotes = marcar(entradaCanal.lotes);
    cond.push(`(transacao_id in (
        select transacao_id from entrada_mensagens where canal = ${canal} and situacao = 'lancada'
      ) or parcelamento_id in (
        select t.parcelamento_id from entrada_mensagens e
        join transacoes t on t.transacao_id = e.transacao_id
        where e.canal = ${canal} and e.situacao = 'lancada' and t.parcelamento_id is not null
      ) or lote_importacao_id = any(${lotes}::bigint[]))`);
  }

  if (f.conciliado === true || f.conciliado === 'true' || f.conciliado === '1') cond.push('conciliado = 1');
  if (f.conciliado === false || f.conciliado === 'false' || f.conciliado === '0') cond.push('conciliado = 0');

  if (f.essencial === true || f.essencial === 'true' || f.essencial === '1') cond.push('categoria_essencial = 1');
  if (f.essencial === false || f.essencial === 'false' || f.essencial === '0') cond.push('coalesce(categoria_essencial, 0) = 0');

  // Só o que conta como receita/despesa: exclui transferência e pagamento
  // de fatura (regras 6.2 e 6.3).
  if (f.apenas_resultado) cond.push('conta_no_resultado = 1');

  if (f.tag_id) {
    const ids = listaDeIds(f.tag_id);
    if (ids.length) {
      cond.push(`transacao_id in (select transacao_id from transacao_tags where tag_id = any(${marcar(ids)}::bigint[]))`);
    }
  }

  if (f.busca && String(f.busca).trim()) {
    // ⛔ `util.sem_acento` NOS DOIS LADOS, e o lado que falta aqui é o da
    // CONSULTA. A coluna `busca` é gerada com `to_tsvector('simple',
    // util.sem_acento(...))` — o conteúdo já entrou sem acento. Sem a mesma
    // função aqui, `to_tsquery('simple', 'zé:*')` procura o lexema `zé`, que
    // não existe no índice, e "Padaria do Zé" some para quem digita com
    // acento. Medido: das quatro combinações (ze/zé/ZE/Zé), duas falhavam.
    //
    // ⛔ E tem de ser a MESMA função, não um `normalize('NFD')` em JS: a tabela
    // do `unaccent` e a do Unicode do Node divergem, e a divergência produz
    // termo que existe no índice e não é achado — em silêncio.
    cond.push(`busca @@ to_tsquery('simple', util.sem_acento(lower(${marcar(consultaBusca(String(f.busca)))})))`);
  }

  return { where: cond.length ? `where ${cond.join(' and ')}` : '', params, colunaData, regime };
}

/**
 * Converte texto livre da caixa de busca em `tsquery` seguro.
 *
 * ⛔ SANEAR É OBRIGATÓRIO, e a razão é um 500. `to_tsquery` tem SINTAXE: `&`,
 * `|`, `!`, `<->`, `:` e parênteses são operadores dela. Um titular que digita
 * `(a` ou `'` na busca recebe `syntax error in tsquery` — erro 42601 do
 * Postgres, que chega à tela como 500. Não é hipótese: está medido.
 *
 * ⚠️ A defesa é LISTA BRANCA — letra e dígito, e nada mais —, e não uma lista
 * dos operadores conhecidos. A lista negra envelhece: `<->` entrou no Postgres
 * 9.6 e `<N>` depois dele; a lista branca não precisa saber quais são.
 *
 * Cada termo vira um prefixo (`termo:*`) e os termos são combinados com `&`,
 * que é o AND de antes. `plainto_tsquery` faria o saneamento sozinho e é a
 * alternativa óbvia — mas ela NÃO faz prefixo, e "gaso" deixaria de achar
 * "gasolina", que é metade do que a caixa de busca serve para fazer.
 *
 * ⚠️ Devolve `''` quando não sobra termo nenhum (busca só de pontuação).
 * `to_tsquery('simple', '')` é uma query VAZIA, e vazia não casa com nada —
 * medido. É o comportamento certo: `&&&` não pode listar o extrato inteiro.
 */
export function consultaBusca(texto) {
  const termos = String(texto ?? '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0)
    .slice(0, 12);
  if (termos.length === 0) return '';
  return termos.map((t) => `${t}:*`).join(' & ');
}

const ORDENS = {
  data: 'data',
  data_caixa: 'data_efetiva_caixa',
  valor: 'valor_centavos',
  descricao: 'descricao',
  conta: 'conta_nome',
  categoria: 'categoria_nome',
  criado_em: 'criado_em',
};

const FONTE_RECORTE = `v_transacoes_recorte r
  cross join lateral jsonb_to_record(r.dados)
    aberto(data text, valor_centavos bigint, conciliado smallint, metodo text, origem text, descricao text, criado_em text)`;

// Os mesmos critérios da vista v_transacoes classificam o resultado. A conta
// referenciada existe por FK e as categorias continuam no escopo do assinante.
const FONTE_RECORTE_TOTAIS = `(
  select r.transacao_id, r.conta_id, r.categoria_id, aberto.*,
         cat.tipo as categoria_tipo, cat.essencial as categoria_essencial,
         case when r.transferencia_par_id is not null or r.pagamento_de_fatura_id is not null
                   or cat.tipo = 'transferencia' or aberto.metodo = 'transferencia_interna'
              then 0 else 1 end as conta_no_resultado
    from ${FONTE_RECORTE} left join categorias cat using (categoria_id)
) recorte`;

export async function listar(db, filtro = {}, { incluirTotais = false, entradaCanal = null } = {}) {
  const { where, params } = montarFiltro(filtro, { entradaCanal });
  const colunaOrdem = ORDENS[filtro.ordenar_por] ?? 'data';
  const direcao = String(filtro.ordem ?? 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';
  const limite = Math.min(Math.max(Number(filtro.limite ?? 200), 1), 2000);
  const deslocamento = Math.max(Number(filtro.deslocamento ?? 0), 0);
  const parametroLimite = '$' + (params.length + 1);
  const parametroDeslocamento = '$' + (params.length + 2);

  const ordenaPeloLancamento = !['categoria_nome', 'conta_nome', 'data_efetiva_caixa'].includes(colunaOrdem);
  const buscaTextual = filtro.busca && String(filtro.busca).trim();
  const intervaloDeCompetencia = filtro.de && filtro.ate && filtro.regime !== 'caixa';
  const filtraPeloLancamento = intervaloDeCompetencia && !buscaTextual && !entradaCanal
    && filtro.essencial === undefined && !filtro.apenas_resultado;
  // A FK mantém a conta da transação no mesmo schema. No recorte por competência,
  // a junção com conta e categoria fica restrita aos lançamentos da página.
  const origemPagina = ordenaPeloLancamento && (!where || filtraPeloLancamento) ? 'transacoes' : 'v_transacoes';

  return numaIdaSo(db, async () => {
    // A leitura seletiva é opcional durante a atualização dos schemas.
    const usarRecorte = origemPagina === 'transacoes' && (where || colunaOrdem === 'data')
      && Boolean((await db.um("select to_regclass('v_transacoes_recorte') as vista"))?.vista);
    const fontePagina = usarRecorte ? 'v_transacoes_recorte' : origemPagina;
    let linhas, total, totaisDaPagina;
    if (incluirTotais) {
      // A resposta HTTP precisa da página e de todos os totais do recorte.
      // Decifra/filtra uma vez e agrega no banco; nunca envia o conjunto ao JS.
      // Abertura padrão e intervalos por data podem ordenar e decifrar em
      // paralelo antes da materialização. Mantém o plano da busca textual.
      const ordemPagina = 'order by ordem ' + direcao + ', transacao_id ' + direcao;
      const aberturaPadrao = !where && colunaOrdem === 'data' && direcao === 'desc';
      const intervaloPorData = (colunaOrdem === 'data' || colunaOrdem === 'data_efetiva_caixa')
        && filtro.de && filtro.ate && !buscaTextual;
      const ordemRecorte = aberturaPadrao || intervaloPorData ? ordemPagina : '';
      const registros = await db.todos(
        `with filtradas as materialized (
           select transacao_id, ${colunaOrdem} as ordem, valor_centavos,
                  conta_no_resultado, categoria_tipo, categoria_essencial, categoria_id, conciliado
             from ${usarRecorte ? FONTE_RECORTE_TOTAIS : 'v_transacoes'} ${where} ${ordemRecorte}
         ), pagina as (
           select transacao_id, ordem from filtradas
            ${ordemPagina}
            limit ${parametroLimite} offset ${parametroDeslocamento}
         ), totais as (select ${PROJECAO_TOTAIS} from filtradas)
         select v.*, to_jsonb(totais) as __yf_totais from totais
           left join pagina p on true left join v_transacoes v using (transacao_id)
          order by p.ordem ${direcao}, v.transacao_id ${direcao}`,
        [...params, limite, deslocamento],
      );
      totaisDaPagina = registros[0].__yf_totais;
      for (const campo of CAMPOS_DE_TOTAL) totaisDaPagina[campo] = paraInteiro(totaisDaPagina[campo], campo);
      total = totaisDaPagina.quantidade;
      linhas = registros.filter(l => l.transacao_id !== null)
        .map(({ __yf_totais, ...linha }) => normalizar(linha));
    } else if (where) {
      // Na view cifrada o predicado pode precisar decifrar todo o extrato.
      // Materializa só IDs/ordem uma vez: página e total leem o mesmo conjunto,
      // em vez de pagar a busca (inclusive FTS) novamente no count separado.
      const fonteFiltrada = usarRecorte ? FONTE_RECORTE : fontePagina;
      const registros = await db.todos(
        `with filtradas as materialized (
           select transacao_id, ${colunaOrdem} as ordem from ${fonteFiltrada} ${where}
         ), pagina as (
           select * from filtradas order by ordem ${direcao}, transacao_id ${direcao}
            limit ${parametroLimite} offset ${parametroDeslocamento}
         ), contagem as (select count(*)::int as __yf_total from filtradas)
         select v.*, contagem.__yf_total from contagem
           left join pagina p on true left join v_transacoes v using (transacao_id)
          order by p.ordem ${direcao}, v.transacao_id ${direcao}`,
        [...params, limite, deslocamento],
      );
      // A linha da contagem sobrevive também a filtro sem resultado ou OFFSET
      // além do fim. Esse sentinela nunca vira um lançamento na resposta.
      total = registros[0].__yf_total;
      linhas = registros.filter(l => l.transacao_id !== null)
        .map(({ __yf_total, ...linha }) => normalizar(linha));
    } else {
      const expressaoOrdem = usarRecorte ? "dados ->> 'data'" : colunaOrdem;
      linhas = (await db.todos(
        `with pagina as materialized (
           select transacao_id, ${expressaoOrdem} as ordem from ${fontePagina}
            order by ordem ${direcao}, transacao_id ${direcao}
            limit ${parametroLimite} offset ${parametroDeslocamento}
         )
         select v.* from pagina p join v_transacoes v using (transacao_id)
          order by p.ordem ${direcao}, v.transacao_id ${direcao}`,
        [limite, deslocamento],
      )).map(normalizar);
      const fisica = usarRecorte || (await db.um("select to_regclass('_yf_transacoes') as tabela"))?.tabela;
      const tabela = fisica ? '_yf_transacoes' : 'v_transacoes';
      total = (await db.um(`select count(*)::int as n from ${tabela}`)).n;
    }
    await anexarTags(db, linhas);
    if (!entradaCanal) await anexarCanal(db, linhas);
    else for (const linha of linhas) linha.canal_entrada = entradaCanal.canal;
    return { linhas, total, limite, deslocamento,
      ...(incluirTotais ? { totais: totaisDaPagina } : {}) };
  });
}

/** Lotes de fatura guardam o identificador na prévia confirmada. */
export async function lotesDaEntrada(db, { canal = null, ids = null } = {}) {
  return db.todos(
    `with documentos as (
       select canal, entrada_id, case when pg_input_is_valid(substr(leitura, $2::integer), 'jsonb')
         then substr(leitura, $2::integer)::jsonb ->> 'lote_id' end as lote_id
       from entrada_mensagens
       where situacao = 'lancada' and transacao_id is null and tipo = 'documento'
         and canal in ('telegram', 'whatsapp') and ($3::text is null or canal = $3)
         and starts_with(leitura, $1)
     )
     select canal, lote_id from documentos
     where lote_id is not null and ($4::text[] is null or lote_id = any($4::text[]))
     order by entrada_id`,
    [PREFACIO_PREVIA, PREFACIO_PREVIA.length + 1, canal, ids?.map(String) ?? null],
  );
}

/** A entrada aponta para o lançamento individual, a primeira parcela ou o lote. */
async function anexarCanal(db, linhas) {
  if (linhas.length === 0) return linhas;
  const idsParcelamentos = [...new Set(linhas.map((l) => l.parcelamento_id).filter(Boolean))];
  const idsLotes = [...new Set(linhas.map((l) => l.lote_importacao_id).filter(Boolean))];
  const canais = await db.todos(
    `select transacao_id, canal
       from entrada_mensagens
      where transacao_id = any($1::bigint[]) and situacao = 'lancada'
        and canal in ('telegram', 'whatsapp', 'instagram')
      order by entrada_id`,
    [linhas.map((l) => l.transacao_id)],
  );
  const parcelas = idsParcelamentos.length ? await db.todos(
    `select t.parcelamento_id, e.canal
       from transacoes t join entrada_mensagens e using (transacao_id)
      where t.parcelamento_id = any($1::bigint[]) and e.situacao = 'lancada'
        and e.canal in ('telegram', 'whatsapp')
      order by e.entrada_id`,
    [idsParcelamentos],
  ) : [];
  const lotes = idsLotes.length ? await lotesDaEntrada(db, { ids: idsLotes }) : [];
  const porTransacao = new Map(canais.map((c) => [String(c.transacao_id), c.canal]));
  const porParcelamento = new Map(parcelas.map((p) => [String(p.parcelamento_id), p.canal]));
  const porLote = new Map(lotes.map((l) => [l.lote_id, l.canal]));
  for (const linha of linhas) {
    linha.canal_entrada = porTransacao.get(String(linha.transacao_id))
      ?? porParcelamento.get(String(linha.parcelamento_id)) ?? porLote.get(String(linha.lote_importacao_id)) ?? null;
  }
  return linhas;
}

/**
 * Pendura as tags das linhas já lidas — numa consulta só, e não numa por linha.
 *
 * ⛔ A versão de SQLite guardava um `prepare` e o executava por linha. Traduzida
 * ao pé da letra, uma página de 200 lançamentos vira 200 consultas (armadilha
 * 59). `= any($1)` traz os vínculos das 200 de uma vez e o agrupamento é feito
 * aqui, onde não custa rede.
 *
 * ⚠️ A chave do mapa é `String(...)`: os `transacao_id` das linhas já passaram
 * por `normalizar()` e são NÚMERO, os que voltam desta consulta ainda são
 * STRING. Casar os dois com `===` sem uniformizar daria zero tag em toda linha,
 * sem erro nenhum.
 */
async function anexarTags(db, linhas) {
  if (linhas.length === 0) return linhas;
  const vinculos = await db.todos(
    `select tt.transacao_id, t.tag_id, t.nome, t.cor
       from transacao_tags tt
       join tags t on t.tag_id = tt.tag_id
      where tt.transacao_id = any($1::bigint[])
      order by t.nome`,
    [linhas.map((l) => l.transacao_id)],
  );

  const porTransacao = new Map();
  for (const v of vinculos) {
    const chave = String(v.transacao_id);
    if (!porTransacao.has(chave)) porTransacao.set(chave, []);
    porTransacao.get(chave).push({ tag_id: Number(v.tag_id), nome: v.nome, cor: v.cor });
  }
  for (const linha of linhas) linha.tags = porTransacao.get(String(linha.transacao_id)) ?? [];
  return linhas;
}

/**
 * ⛔ TODA SOMA VOLTA COMO STRING, e por dois motivos empilhados.
 *
 * `sum(bigint)` devolve `numeric` no Postgres (não `bigint`), e o `pg` entrega
 * `numeric` como STRING para não perder precisão. O `::bigint` da consulta
 * conserta o TIPO — a regra 1 proíbe `numeric` para dinheiro —, mas `bigint`
 * também volta string. Quem converte é esta lista, aqui, na borda, uma vez.
 *
 * ⚠️ Sem ela `entradas + saidas === resultado` do teste de propriedade viraria
 * concatenação de strings e daria falso; e `total.entradas` deixaria de ser um
 * inteiro seguro para `tests/teto-monetario.test.mjs`.
 */
const CAMPOS_DE_TOTAL = [
  'entradas', 'saidas', 'resultado', 'transferencias',
  'receitas_categorizadas', 'despesas_categorizadas',
  'essenciais', 'discricionarios',
  'quantidade', 'sem_categoria', 'nao_conciliadas',
];

const PROJECAO_TOTAIS = `
       coalesce(sum(case when conta_no_resultado = 1 and valor_centavos > 0 then valor_centavos end), 0)::bigint as entradas,
       coalesce(sum(case when conta_no_resultado = 1 and valor_centavos < 0 then valor_centavos end), 0)::bigint as saidas,
       coalesce(sum(case when conta_no_resultado = 1 then valor_centavos end), 0)::bigint                        as resultado,
       coalesce(sum(case when conta_no_resultado = 0 then valor_centavos end), 0)::bigint                        as transferencias,
       coalesce(sum(case when conta_no_resultado = 1 and categoria_tipo = 'receita' then valor_centavos end), 0)::bigint as receitas_categorizadas,
       coalesce(sum(case when conta_no_resultado = 1 and categoria_tipo = 'despesa' then valor_centavos end), 0)::bigint  as despesas_categorizadas,
       coalesce(sum(case when conta_no_resultado = 1 and categoria_essencial = 1 and valor_centavos < 0 then valor_centavos end), 0)::bigint as essenciais,
       coalesce(sum(case when conta_no_resultado = 1 and coalesce(categoria_essencial, 0) = 0 and valor_centavos < 0 then valor_centavos end), 0)::bigint as discricionarios,
       count(*)::int as quantidade,
       coalesce(sum(case when categoria_id is null then 1 end), 0)::int as sem_categoria,
       coalesce(sum(case when conciliado = 0 then 1 end), 0)::int       as nao_conciliadas`;

/**
 * Totais do conjunto filtrado.
 *
 * Regra 6.9: cada número sai de uma agregação sobre `transacoes`, e nenhum é
 * derivado de outro. `resultado` é somado independentemente, e o teste de
 * propriedade confere que `receitas + despesas === resultado`.
 */
export async function totais(db, filtro = {}) {
  const { where, params } = montarFiltro(filtro);
  const r = await db.um(
    `select ${PROJECAO_TOTAIS}
     from v_transacoes ${where}`,
    params,
  );
  const saida = { ...r };
  for (const campo of CAMPOS_DE_TOTAL) saida[campo] = paraInteiro(saida[campo], campo);
  return saida;
}

export async function porId(db, id) {
  return numaIdaSo(db, async () => {
    const linha = normalizar(await db.um('select * from v_transacoes where transacao_id = $1', [id]));
    if (!linha) return null;
    return (await anexarTags(db, [linha]))[0];
  });
}

// ---------------------------------------------------------------------------
// Escrita
// ---------------------------------------------------------------------------

async function validar(db, entrada, { atual = null } = {}) {
  const t = {};

  const contaId = Number(entrada.conta_id ?? atual?.conta_id);
  if (!Number.isInteger(contaId)) throw new ErroDeDominio('conta é obrigatória', { campo: 'conta_id' });
  const conta = await db.um('select conta_id from contas where conta_id = $1', [contaId]);
  if (!conta) throw new ErroDeDominio('conta não encontrada', { campo: 'conta_id' });
  t.conta_id = contaId;

  t.data = exigirDataISO(entrada.data ?? atual?.data ?? hojeISO(), 'data');

  const dataCaixa = entrada.data_caixa === undefined ? atual?.data_caixa ?? null : entrada.data_caixa;
  if (dataCaixa !== null && dataCaixa !== '' && dataCaixa !== undefined) {
    t.data_caixa = exigirDataISO(dataCaixa, 'data de caixa');
  } else {
    t.data_caixa = null;
  }

  const valor = entrada.valor_centavos ?? atual?.valor_centavos;
  if (!ehCentavosValidos(valor)) {
    throw new ErroDeDominio(
      `valor precisa ser centavos inteiros, entre -${TETO_BRL} e ${TETO_BRL}`,
      { campo: 'valor_centavos' },
    );
  }
  if (valor === 0) throw new ErroDeDominio('valor zero não é um lançamento', { campo: 'valor_centavos' });
  t.valor_centavos = valor;

  const descricao = limitarTexto(String(entrada.descricao ?? atual?.descricao ?? '').trim(), 'descricao', { rotulo: 'descrição' });
  if (!descricao) throw new ErroDeDominio('descrição é obrigatória', { campo: 'descricao' });
  t.descricao = descricao;

  // `descricao_original` só é definida na criação e nunca mais muda — e a
  // coluna é `not null`, então o fallback para `descricao` não é conveniência:
  // é o que impede um insert sem ela de virar 23502 em vez de 400.
  t.descricao_original = atual
    ? atual.descricao_original
    : limitarTexto(String(entrada.descricao_original ?? descricao).trim(), 'descricao_original', { rotulo: 'descrição original' });

  const catId = entrada.categoria_id === undefined ? atual?.categoria_id ?? null : entrada.categoria_id;
  if (catId !== null && catId !== '' && catId !== undefined) {
    const cat = await db.um('select categoria_id from categorias where categoria_id = $1', [Number(catId)]);
    if (!cat) throw new ErroDeDominio('categoria não encontrada', { campo: 'categoria_id' });
    t.categoria_id = Number(catId);
  } else {
    t.categoria_id = null;
  }

  const metodo = entrada.metodo === undefined ? atual?.metodo ?? null : entrada.metodo;
  if (metodo && !METODOS.includes(metodo)) throw new ErroDeDominio(`método inválido; use um de: ${METODOS.join(', ')}`, { campo: 'metodo' });
  t.metodo = metodo || null;

  const origem = entrada.origem ?? atual?.origem ?? 'manual';
  if (!ORIGENS.includes(origem)) throw new ErroDeDominio(`origem inválida; use uma de: ${ORIGENS.join(', ')}`, { campo: 'origem' });
  t.origem = origem;

  t.contraparte = limitarTexto(String(entrada.contraparte ?? atual?.contraparte ?? '').trim(), 'contraparte');
  t.observacao = limitarTexto(String(entrada.observacao ?? atual?.observacao ?? '').trim(), 'observacao', { rotulo: 'observação' });
  t.conciliado = (entrada.conciliado ?? atual?.conciliado ?? 0) ? 1 : 0;
  t.fitid = entrada.fitid ?? atual?.fitid ?? null;

  // Compra internacional (regra 6.6): guardados separados, nunca fundidos.
  t.valor_original = entrada.valor_original ?? atual?.valor_original ?? null;
  t.moeda_original = entrada.moeda_original ? String(entrada.moeda_original).toUpperCase() : atual?.moeda_original ?? null;
  t.cotacao = entrada.cotacao ?? atual?.cotacao ?? null;
  t.iof_centavos = entrada.iof_centavos ?? atual?.iof_centavos ?? null;
  if (t.iof_centavos !== null && !ehCentavosValidos(t.iof_centavos)) {
    throw new ErroDeDominio(`IOF precisa ser centavos inteiros, no máximo ${TETO_BRL}`, { campo: 'iof_centavos' });
  }

  // Categorização manual: quando o usuário informa a categoria, a marca fica.
  // Regra automática NUNCA sobrescreve isso (secao 5).
  if (entrada.categoria_id !== undefined) t.categoria_manual = t.categoria_id !== null ? 1 : 0;
  else t.categoria_manual = atual?.categoria_manual ?? 0;

  return t;
}

export async function criar(db, entrada, { contexto = '' } = {}) {
  const t = await validar(db, entrada);
  const agora = agoraISO();

  // Lançamento manual precisa de nonce: dois cafés de R$ 8,00 no mesmo dia são
  // dois eventos, não uma duplicata. Ver dedupe.mjs.
  //
  // ⚠️ `hash_dedupe` é `not null` no schema: esta é a única fonte dele, e um
  // insert que o perdesse falharia com 23502 em vez de gravar nada.
  /**
   * ⛔ CHAVE DE IDEMPOTÊNCIA DO LANÇAMENTO MANUAL (AUD-007, achado A7-01).
   *
   * O `nonce` sorteado por chamada resolve "dois cafés de R$ 8,00 no mesmo dia
   * são dois eventos", e cria o defeito oposto: o MESMO café enviado duas
   * vezes (Enter repetido, ou a rede que cai depois do commit e o cliente
   * tenta de novo) também vira dois lançamentos, porque cada envio sorteia o
   * seu.
   *
   * Com `chave_idempotencia` (sorteada pelo cliente UMA vez, quando o
   * formulário abre, e reenviada em toda nova tentativa) a identidade do
   * lançamento passa a ser a chave, e SÓ ela: o hash não leva data, valor nem
   * descrição. É isso que deixa a `unique (conta_id, hash_dedupe)` ser a
   * reivindicação atômica, no mesmo `insert` do efeito, e que deixa distinguir
   * o reenvio (mesmo conteúdo: devolve o que já existe) do engano (mesma chave,
   * outro conteúdo: 409).
   *
   * ⚠️ Sem chave nada muda: o `nonce` sorteado continua valendo.
   */
  const chave = entrada.hash_dedupe || t.origem !== 'manual' ? null : lerChaveDeIdempotencia(entrada.chave_idempotencia);
  const nonce = entrada.hash_dedupe ? null : t.origem === 'manual' ? crypto.randomUUID() : null;
  const hash = entrada.hash_dedupe
    ?? (chave ? hashDedupe({
      contaId: t.conta_id, data: '', valorCentavos: 0, descricaoOriginal: '', nonce: `idempotencia:${chave}`,
    }) : null)
    ?? hashDedupe({
      contaId: t.conta_id,
      data: t.data,
      valorCentavos: t.valor_centavos,
      descricaoOriginal: t.descricao_original,
      fitid: t.fitid,
      nonce,
    });

  try {
    return await gravar();
  } catch (e) {
    if (!(e instanceof ReenvioComChave)) throw e;
    // Fora da transação que falhou: no Postgres ela ficou abortada pelo
    // `unique_violation`, e ler dentro dela devolveria 25P02.
    const existente = await db.um(
      'select transacao_id from transacoes where conta_id = $1 and hash_dedupe = $2',
      [t.conta_id, hash],
    );
    const anterior = existente ? await porId(db, Number(existente.transacao_id)) : null;
    const mesmoConteudo = anterior
      && Number(anterior.valor_centavos) === Number(t.valor_centavos)
      && String(anterior.data) === String(t.data)
      && String(anterior.descricao ?? '') === String(t.descricao ?? '');
    if (mesmoConteudo) return anterior;
    throw new ErroDeDominio(
      'esta chave de idempotência já foi usada em outro lançamento desta conta; abra o formulário de novo',
      { status: 409, campo: 'chave_idempotencia' },
    );
  }

  function gravar() {
    return transacao(db, async () => {
    let id;
    try {
      // ⛔ `um()` com `returning`, e nunca `executar()`: em Postgres não existe
      // `lastInsertRowid`, e um insert que perdesse o `returning` na conversão
      // devolveria `rows: []` em vez de erro (armadilha 62). `um()` devolve
      // `null` de forma visível, e a linha seguinte estoura em vez de gravar
      // `undefined` como id.
      //
      // `criado_em` e `atualizado_em` reusam `$20`: é o mesmo instante, e um
      // `$21` a mais seria uma segunda chance de os dois divergirem.
      const r = await db.um(
        `insert into transacoes (conta_id, data, data_caixa, descricao_original, descricao, valor_centavos,
                                 categoria_id, categoria_manual, contraparte, metodo, origem, hash_dedupe,
                                 fitid, conciliado, observacao, valor_original, moeda_original, cotacao,
                                 iof_centavos, criado_em, atualizado_em)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $20)
         returning transacao_id`,
        [
          t.conta_id, t.data, t.data_caixa, t.descricao_original, t.descricao, t.valor_centavos,
          t.categoria_id, t.categoria_manual, t.contraparte, t.metodo, t.origem, hash,
          t.fitid, t.conciliado, t.observacao, t.valor_original, t.moeda_original, t.cotacao,
          t.iof_centavos, agora,
        ],
      );
      id = Number(r.transacao_id);
    } catch (e) {
      if (e.code === UNIQUE_VIOLATION) {
        if (chave) throw new ReenvioComChave();
        throw new ErroDeDominio('este lançamento já existe nesta conta (mesma identidade de deduplicação)', { status: 409 });
      }
      throw e;
    }

    if (Array.isArray(entrada.tags)) await aplicarTags(db, id, entrada.tags);

    const criada = await porId(db, id);
    await registrar(db, { entidade: 'transacao', entidadeId: id, acao: 'criar', depois: criada, contexto });
    return criada;
    });
  }
}

/** Sinal interno de `criar`: o `insert` colidiu numa chave de idempotência. */
class ReenvioComChave extends Error {}

/**
 * Confere a forma da chave de idempotência. `undefined`/`null` quer dizer "sem
 * chave"; qualquer outra coisa tem de ser um identificador opaco de 8 a 100
 * caracteres. A forma é fechada porque a chave entra num hash e num log, e uma
 * chave vazia ou de um caractere viraria colisão entre formulários diferentes.
 */
function lerChaveDeIdempotencia(valor) {
  if (valor === undefined || valor === null) return null;
  if (typeof valor !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(valor)) {
    throw new ErroDeDominio(
      'chave de idempotência inválida: use de 8 a 100 letras, dígitos, hífen ou sublinhado',
      { campo: 'chave_idempotencia' },
    );
  }
  return valor;
}

export async function atualizar(db, id, entrada, { contexto = '' } = {}) {
  return transacao(db, async () => {
  await db.um("select pg_advisory_xact_lock(hashtextextended(current_schema() || ':transacao:' || $1, 0))", [String(id)]);
  const antes = await porId(db, id);
  if (!antes) throw new ErroDeDominio('lançamento não encontrado', { status: 404 });
  if (antes.pagamento_de_fatura_id || (antes.parcelamento_id
    && ['conta_id', 'data', 'data_caixa', 'valor_centavos'].some(c => Object.hasOwn(entrada, c) && entrada[c] !== antes[c]))) {
    throw new ErroDeDominio('use a operação de fatura ou parcelamento para alterar este lançamento', { status: 409 });
  }

  const t = await validar(db, entrada, { atual: antes });

    // ⛔ `descricao_original` NÃO está no SET, e a ausência é a regra. O trigger
    // `before update of descricao_original` do Postgres dispara pela MENÇÃO da
    // coluna no SET, não só pela mudança de valor — pôr `descricao_original =
    // $n` aqui, ainda que com o mesmo valor, seria pedir a exceção.
    await db.executar(
      `update transacoes set conta_id = $1, data = $2, data_caixa = $3, descricao = $4, valor_centavos = $5,
                             categoria_id = $6, categoria_manual = $7, contraparte = $8, metodo = $9,
                             conciliado = $10, observacao = $11, valor_original = $12, moeda_original = $13,
                             cotacao = $14, iof_centavos = $15, atualizado_em = $16
        where transacao_id = $17`,
      [
        t.conta_id, t.data, t.data_caixa, t.descricao, t.valor_centavos, t.categoria_id, t.categoria_manual,
        t.contraparte, t.metodo, t.conciliado, t.observacao, t.valor_original, t.moeda_original,
        t.cotacao, t.iof_centavos, agoraISO(), id,
      ],
    );

    if (Array.isArray(entrada.tags)) await aplicarTags(db, id, entrada.tags);

    const depois = await porId(db, id);
    await registrar(db, { entidade: 'transacao', entidadeId: id, acao: 'atualizar', antes: diferenca(antes, depois), depois, contexto });
    return depois;
  });
}

export async function excluir(db, id, { contexto = '' } = {}) {
  return transacao(db, async () => {
  await db.um("select pg_advisory_xact_lock(hashtextextended(current_schema() || ':transacao:' || $1, 0))", [String(id)]);
  const antes = await porId(db, id);
  if (!antes) throw new ErroDeDominio('lançamento não encontrado', { status: 404 });
  if (antes.pagamento_de_fatura_id || antes.parcelamento_id) {
    throw new ErroDeDominio('use a operação de fatura ou parcelamento para excluir este lançamento', { status: 409 });
  }

    // Um par de transferência não pode ficar apontando para o vazio.
    await db.executar('update transacoes set transferencia_par_id = null where transferencia_par_id = $1', [id]);
    await db.executar('update transacoes set estorno_de_id = null where estorno_de_id = $1', [id]);
    await db.executar('delete from transacao_tags where transacao_id = $1', [id]);
    await db.executar('delete from transacoes where transacao_id = $1', [id]);
    await registrar(db, { entidade: 'transacao', entidadeId: id, acao: 'excluir', antes, contexto });
    return { excluida: true, transacao: antes };
  });
}

/** Ação em lote: categorizar, conciliar, marcar método, aplicar tag. */
export async function emLote(db, ids, mudancas, { contexto = 'acao em lote' } = {}) {
  const lista = (Array.isArray(ids) ? ids : [ids]).map(Number).filter(Number.isInteger);
  if (lista.length === 0) throw new ErroDeDominio('nenhum lançamento selecionado');

  // ⛔ O laço inteiro dentro de UMA transação (armadilha 59). Cada `atualizar`
  // faz várias consultas; fora daqui, cada uma delas pagaria `begin` e `commit`
  // próprios. E é isto que dá a atomicidade que o teste exige: se a última
  // falha, nenhuma das anteriores fica.
  return transacao(db, async () => {
    const alteradas = [];
    for (const id of lista) alteradas.push(await atualizar(db, id, mudancas, { contexto }));
    return { alteradas: alteradas.length, transacoes: alteradas };
  });
}

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

export async function aplicarTags(db, transacaoId, nomes) {
  // O laço escreve N linhas: ele vai dentro de `transacao()` mesmo quando já há
  // uma aberta (aí vira savepoint, que é barato) — chamada de fora, sem isto,
  // cinco tags seriam vinte viagens de rede.
  return transacao(db, async () => {
    await db.executar('delete from transacao_tags where transacao_id = $1', [transacaoId]);
    for (const bruto of nomes) {
      const nome = limitarTexto(String(bruto).trim(), 'tag');
      if (!nome) continue;
      const tag = await db.um('select tag_id from tags where nome = $1', [nome])
        ?? await inserirOuAtualizar(db,
          (b) => b.um("insert into tags (nome, cor, criado_em) values ($1, '', $2) returning tag_id", [nome, agoraISO()]),
          (b) => b.um('select tag_id from tags where nome = $1', [nome]),
        );
      await db.executar(
        `insert into transacao_tags (transacao_id, tag_id) values ($1, $2)
         on conflict do nothing`,
        [transacaoId, tag.tag_id],
      );
    }
  });
}

export async function listarTags(db) {
  const linhas = await db.todos(
    `select t.*, (select count(*) from transacao_tags tt where tt.tag_id = t.tag_id)::int as usos
       from tags t order by t.nome`,
  );
  return linhas.map((r) => ({ ...r, tag_id: Number(r.tag_id) }));
}

// ---------------------------------------------------------------------------
// Autocomplete — alimenta o formulário rápido (secao 7.2)
// ---------------------------------------------------------------------------

/**
 * ⚠️ O `GROUP BY` desta consulta foi REESCRITO, e não traduzido.
 *
 * O SQLite aceitava `select descricao, contraparte, metodo … group by
 * lower(descricao), categoria_id` e escolhia uma linha qualquer do grupo para
 * as três colunas soltas. O Postgres RECUSA a consulta inteira ("column must
 * appear in the GROUP BY clause or be used in an aggregate function") — não é
 * uma diferença de resultado, é erro de sintaxe.
 *
 * A escolha, então, passa a ser explícita, e a que se escolheu é a MAIS
 * RECENTE: `(array_agg(x order by data desc))[1]`. Um `min()`/`max()` também
 * compilaria e escolheria por ordem alfabética — o autocomplete sugeriria a
 * contraparte de 2019 em vez da de ontem.
 */
export async function sugestoes(db, termo, limite = 8) {
  const t = `%${String(termo ?? '').trim().toLowerCase()}%`;
  const linhas = await db.todos(
    `select max(descricao)                                                            as descricao,
            (array_agg(contraparte order by data desc, transacao_id desc))[1]         as contraparte,
            categoria_id,
            (array_agg(metodo order by data desc, transacao_id desc))[1]              as metodo,
            count(*)::int                                                             as vezes
       from transacoes
      where lower(descricao) like $1 or lower(contraparte) like $1
      group by lower(descricao), categoria_id
      order by vezes desc, max(data) desc
      limit $2`,
    [t, limite],
  );
  return linhas.map((r) => ({ ...r, categoria_id: paraInteiro(r.categoria_id, 'categoria_id') }));
}

/** Meses que têm lançamento, para o seletor de período não oferecer vazio. */
export async function mesesComMovimento(db, regime = 'competencia') {
  const coluna = regime === 'caixa' ? 'coalesce(data_caixa, data)' : 'data';
  const linhas = await db.todos(`select distinct left(${coluna}, 7) as mes from transacoes order by mes desc`);
  return linhas.map((r) => r.mes);
}

export { mesDe, ehDataISO, idDeSistema };
