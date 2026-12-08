import { exigirDataISO, formatarBR } from '../core/datas.mjs';
import { formatarBRL, semSimbolo } from '../core/money.mjs';
import { montarFiltro } from './transacoes.mjs';

const TITULOS = Object.freeze({
  total: 'Total de gastos',
  maiores: 'Maiores gastos',
  por_categoria: 'Gastos por categoria',
  por_destinatario: 'Gastos por destinatário',
  comparar: 'Comparação de gastos',
});
const LIMITE_ITENS_RESPOSTA = 20;
const DESTINATARIO = "coalesce(nullif(btrim(v.contraparte), ''), v.descricao)";

function formatarMoeda(moeda, valor) {
  const centavos = Number(valor);
  if (moeda === 'BRL') return formatarBRL(centavos);
  return (centavos < 0 ? '-' : '') + etiqueta(moeda) + ' ' + semSimbolo(centavos);
}

function etiqueta(valor) {
  const caracteres = [...String(valor).replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim()];
  return caracteres.length <= 70 ? caracteres.join('') : caracteres.slice(0, 69).join('') + '…';
}

function intervalo(de, ate) {
  return de === ate ? 'em ' + formatarBR(de) : 'de ' + formatarBR(de) + ' a ' + formatarBR(ate);
}

async function buscarCategoria(db, nome) {
  const linhas = await db.todos(
    `select c.categoria_id, concat_ws(' > ', p.nome, c.nome) as nome
       from categorias c left join categorias p on p.categoria_id = c.categoria_pai_id
      where util.sem_acento(lower(c.nome)) = util.sem_acento(lower($1))
         or util.sem_acento(lower(concat_ws(' > ', p.nome, c.nome))) = util.sem_acento(lower($1))
      limit 2`,
    [nome],
  );
  if (linhas.length === 1) return linhas[0];
  if (!linhas.length && nome.toLowerCase() === 'sem categoria') return { nome: 'Sem categoria' };
  return null;
}

function baseDeGastos(chamada, categoria) {
  const { where, params } = montarFiltro({
    sentido: 'saida', apenas_resultado: true,
    categoria_id: categoria?.categoria_id, sem_categoria: Boolean(categoria && !categoria.categoria_id),
  });
  const marcar = valor => '$' + params.push(valor);
  const datas = (de, ate) => `v.data between ${marcar(exigirDataISO(de))} and ${marcar(exigirDataISO(ate))}`;
  const atual = datas(chamada.de, chamada.ate);
  const anterior = chamada.ferramenta === 'comparar' ? datas(chamada.deAnterior, chamada.ateAnterior) : 'false';
  const destinatario = chamada.destinatario
    ? `and util.sem_acento(lower(${DESTINATARIO})) = util.sem_acento(lower(${marcar(chamada.destinatario)}))` : '';

  return {
    params,
    base: `select c.moeda, v.transacao_id, v.categoria_id, v.data, v.valor_centavos,
                  v.descricao, ${DESTINATARIO} as destinatario,
                  (${atual}) as atual, (${anterior}) as anterior
             from v_transacoes v join contas c using (conta_id)
             ${where} and ((${atual}) or (${anterior})) ${destinatario}`,
  };
}

function projecaoDoRanking(ferramenta, categoria) {
  if (ferramenta === 'maiores') {
    return `select moeda, data, descricao as rotulo, transacao_id as chave, -valor_centavos as gasto
              from base`;
  }
  if (ferramenta === 'por_destinatario') {
    return `select moeda, null::text as data, min(destinatario) as rotulo, null::bigint as chave,
                   (-sum(valor_centavos))::bigint as gasto
              from base group by moeda, util.sem_acento(lower(destinatario))`;
  }

  // No relatório geral a categoria pai inclui as filhas. Dentro de um
  // recorte de categoria, cada filha conserva sua própria linha.
  const chave = categoria ? 'cat.categoria_id' : 'coalesce(pai.categoria_id, cat.categoria_id)';
  const nome = categoria ? 'cat.nome' : 'coalesce(pai.nome, cat.nome)';
  return `select b.moeda, null::text as data, coalesce(${nome}, 'Sem categoria') as rotulo,
                 ${chave} as chave, (-sum(b.valor_centavos))::bigint as gasto
            from base b left join categorias cat using (categoria_id)
                        left join categorias pai on pai.categoria_id = cat.categoria_pai_id
           group by b.moeda, ${chave}, ${nome}`;
}

async function linhasDeGastos(db, chamada, categoria) {
  const { base, params } = baseDeGastos(chamada, categoria);
  if (chamada.ferramenta === 'total') {
    return db.todos(`with base as (${base})
      select moeda, (-sum(valor_centavos))::bigint as gasto from base group by moeda order by moeda`, params);
  }
  if (chamada.ferramenta === 'comparar') {
    return db.todos(`with base as (${base})
      select moeda,
             coalesce((-(sum(valor_centavos) filter (where atual)))::bigint, 0) as gasto,
             coalesce((-(sum(valor_centavos) filter (where anterior)))::bigint, 0) as gasto_anterior
        from base group by moeda order by moeda`, params);
  }

  const projecao = projecaoDoRanking(chamada.ferramenta, categoria);
  const limite = '$' + params.push(chamada.limite);
  return db.todos(`with base as (${base}), resultados as (${projecao}), ranking as (
    select resultados.*, row_number() over (
      partition by moeda order by gasto desc, data desc, rotulo, chave desc
    ) as posicao, count(*) over (partition by moeda) as quantidade_moeda from resultados
  )
  select moeda, data, rotulo, gasto, quantidade_moeda > ${limite} as limitado
    from ranking where posicao <= ${limite}
   order by posicao, moeda limit ${LIMITE_ITENS_RESPOSTA + 1}`, params);
}

function textoDoResultado(chamada, categoria, linhas) {
  const periodo = intervalo(chamada.de, chamada.ate);
  const comparacao = chamada.ferramenta === 'comparar';
  const outroPeriodo = comparacao ? ' × ' + intervalo(chamada.deAnterior, chamada.ateAnterior) : '';
  const filtros = [
    categoria && 'categoria ' + etiqueta(categoria.nome),
    chamada.destinatario && 'destinatário ' + etiqueta(chamada.destinatario),
  ].filter(Boolean);
  const cabecalho = TITULOS[chamada.ferramenta] + ' ' + periodo + outroPeriodo + ' · Competência';
  const texto = [cabecalho, ...filtros];
  if (!linhas.length) {
    return [...texto, chamada.ferramenta === 'total' ? formatarBRL(0) : 'Nenhum gasto no recorte.'].join('\n');
  }

  if (chamada.ferramenta === 'total') {
    return [...texto, ...linhas.map(linha => formatarMoeda(linha.moeda, linha.gasto))].join('\n');
  }
  if (comparacao) {
    for (const linha of linhas) {
      const atual = formatarMoeda(linha.moeda, linha.gasto);
      const anterior = formatarMoeda(linha.moeda, linha.gasto_anterior);
      const diferenca = Number(linha.gasto) - Number(linha.gasto_anterior);
      const variacao = (diferenca > 0 ? '+' : '') + formatarMoeda(linha.moeda, diferenca);
      texto.push(atual + ' × ' + anterior + ' (diferença ' + variacao + ')');
    }
    return texto.join('\n');
  }

  const grupos = new Map();
  for (const linha of linhas.slice(0, LIMITE_ITENS_RESPOSTA)) {
    if (!grupos.has(linha.moeda)) grupos.set(linha.moeda, []);
    const data = linha.data ? formatarBR(linha.data) + ' · ' : '';
    grupos.get(linha.moeda).push(data + etiqueta(linha.rotulo) + ' — ' + formatarMoeda(linha.moeda, linha.gasto));
  }
  for (const [moeda, itens] of grupos) texto.push(etiqueta(moeda), ...itens);
  if (linhas.some(linha => linha.limitado)) texto.push('Até ' + chamada.limite + ' itens por moeda.');
  if (linhas.length > LIMITE_ITENS_RESPOSTA) texto.push('Exibindo os primeiros ' + LIMITE_ITENS_RESPOSTA + ' itens no total.');
  return texto.join('\n');
}

/** Consulta somente o Extrato do banco vinculado. A chamada já passou pelo validador do chat. */
export async function executarConsultaDeGastos(db, chamada) {
  if (!Object.hasOwn(TITULOS, chamada.ferramenta)) throw new RangeError('Consulta de gastos desconhecida');
  const categoria = chamada.categoria ? await buscarCategoria(db, chamada.categoria) : null;
  if (chamada.categoria && !categoria) return { estado: 'esclarecer', motivo: 'categoria' };
  const linhas = await linhasDeGastos(db, chamada, categoria);
  return { estado: 'ok', texto: textoDoResultado(chamada, categoria, linhas) };
}
