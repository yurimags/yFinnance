import { exigirDataISO, formatarBR } from '../core/datas.mjs';
import { semSimbolo } from '../core/money.mjs';
import { dataDoChat } from './mensagens-chat.mjs';
import { FERRAMENTAS } from './plano-chat-financeiro.mjs';
import { montarFiltro } from './transacoes.mjs';

const PORTUGUES = Object.freeze({
  total: 'Total de gastos', maiores: 'Maiores gastos', por_categoria: 'Gastos por categoria',
  por_destinatario: 'Gastos por destinatário', comparar: 'Comparação de gastos',
  categoria: 'categoria', destinatario: 'destinatário', competencia: 'Competência',
  semCategoria: 'Sem categoria', semGastos: 'Nenhum gasto no recorte.', diferenca: 'diferença',
  intervalo: (de, ate) => de === ate ? 'em ' + formatarBR(de) : 'de ' + formatarBR(de) + ' a ' + formatarBR(ate),
  limitePorMoeda: n => n === 1 ? 'Até 1 item por moeda.' : 'Até ' + n + ' itens por moeda.',
  limiteTotal: n => 'Exibindo os primeiros ' + n + ' itens no total.',
});
const INGLES = Object.freeze({
  total: 'Total spending', maiores: 'Largest expenses', por_categoria: 'Spending by category',
  por_destinatario: 'Spending by payee', comparar: 'Spending comparison',
  categoria: 'category', destinatario: 'payee', competencia: 'Accrual basis',
  semCategoria: 'Uncategorized', semGastos: 'No expenses in this period.', diferenca: 'difference',
  intervalo: (de, ate) => de === ate ? 'on ' + dataDoChat(de, 'en-US')
    : 'from ' + dataDoChat(de, 'en-US') + ' to ' + dataDoChat(ate, 'en-US'),
  limitePorMoeda: n => n === 1 ? 'Up to 1 item per currency.' : 'Up to ' + n + ' items per currency.',
  limiteTotal: n => 'Showing the first ' + n + ' items in total.',
});
const LIMITE_ITENS_RESPOSTA = 20;
const DESTINATARIO = "coalesce(nullif(btrim(v.contraparte), ''), v.descricao)";

function formatarMoeda(moeda, valor, ingles) {
  const centavos = Number(valor);
  const codigo = moeda === 'BRL' ? 'R$' : etiqueta(moeda);
  const sinal = centavos < 0 ? '-' : '';
  const numero = semSimbolo(centavos);
  if (!ingles) return sinal + codigo + ' ' + numero;
  const [parteInteira, fracao] = numero.split(',');
  return sinal + codigo + (moeda === 'BRL' ? '' : ' ') + parteInteira.replaceAll('.', ',') + '.' + fracao;
}

function etiqueta(valor) {
  const caracteres = [...String(valor).replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim()];
  return caracteres.length <= 70 ? caracteres.join('') : caracteres.slice(0, 69).join('') + '…';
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
  if (!linhas.length && ['sem categoria', 'uncategorized'].includes(nome.toLowerCase())) return {};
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
  select moeda, data, rotulo, chave, gasto, quantidade_moeda > ${limite} as limitado
    from ranking where posicao <= ${limite}
   order by posicao, moeda limit ${LIMITE_ITENS_RESPOSTA + 1}`, params);
}

function textoDoResultado(chamada, categoria, linhas, idioma) {
  const ingles = idioma === 'en-US';
  const mensagens = ingles ? INGLES : PORTUGUES;
  const moedaDoResultado = (moeda, gasto) => formatarMoeda(moeda, gasto, ingles);
  const periodo = mensagens.intervalo(chamada.de, chamada.ate);
  const comparacao = chamada.ferramenta === 'comparar';
  const outroPeriodo = comparacao ? ' × ' + mensagens.intervalo(chamada.deAnterior, chamada.ateAnterior) : '';
  const filtros = [
    categoria && mensagens.categoria + ' ' + (categoria.categoria_id == null ? mensagens.semCategoria : etiqueta(categoria.nome)),
    chamada.destinatario && mensagens.destinatario + ' ' + etiqueta(chamada.destinatario),
  ].filter(Boolean);
  const cabecalho = mensagens[chamada.ferramenta] + ' ' + periodo + outroPeriodo + ' · ' + mensagens.competencia;
  const texto = [cabecalho, ...filtros];
  if (!linhas.length) {
    return [...texto, chamada.ferramenta === 'total' ? moedaDoResultado('BRL', 0) : mensagens.semGastos].join('\n');
  }

  if (chamada.ferramenta === 'total') {
    return [...texto, ...linhas.map(linha => moedaDoResultado(linha.moeda, linha.gasto))].join('\n');
  }
  if (comparacao) {
    for (const linha of linhas) {
      const atual = moedaDoResultado(linha.moeda, linha.gasto);
      const anterior = moedaDoResultado(linha.moeda, linha.gasto_anterior);
      const diferenca = Number(linha.gasto) - Number(linha.gasto_anterior);
      const variacao = (diferenca > 0 ? '+' : '') + moedaDoResultado(linha.moeda, diferenca);
      texto.push(atual + ' × ' + anterior + ' (' + mensagens.diferenca + ' ' + variacao + ')');
    }
    return texto.join('\n');
  }

  const grupos = new Map();
  for (const linha of linhas.slice(0, LIMITE_ITENS_RESPOSTA)) {
    if (!grupos.has(linha.moeda)) grupos.set(linha.moeda, []);
    const data = linha.data ? (ingles ? dataDoChat(linha.data, idioma) : formatarBR(linha.data)) + ' · ' : '';
    const rotulo = chamada.ferramenta === 'por_categoria' && linha.chave == null ? mensagens.semCategoria : etiqueta(linha.rotulo);
    grupos.get(linha.moeda).push(data + rotulo + ' — ' + moedaDoResultado(linha.moeda, linha.gasto));
  }
  for (const [moeda, itens] of grupos) texto.push(etiqueta(moeda), ...itens);
  if (linhas.some(linha => linha.limitado)) texto.push(mensagens.limitePorMoeda(chamada.limite));
  if (linhas.length > LIMITE_ITENS_RESPOSTA) texto.push(mensagens.limiteTotal(LIMITE_ITENS_RESPOSTA));
  return texto.join('\n');
}

/** Consulta somente o Extrato do banco vinculado. A chamada já passou pelo validador do chat. */
export async function executarConsultaDeGastos(db, chamada, idioma = 'pt-BR') {
  if (!FERRAMENTAS.includes(chamada.ferramenta)) throw new RangeError('Consulta de gastos desconhecida');
  const categoria = chamada.categoria ? await buscarCategoria(db, chamada.categoria) : null;
  if (chamada.categoria && !categoria) return { estado: 'esclarecer', motivo: 'categoria' };
  const linhas = await linhasDeGastos(db, chamada, categoria);
  return { estado: 'ok', texto: textoDoResultado(chamada, categoria, linhas, idioma) };
}
