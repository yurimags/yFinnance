/**
 * orcamentos.mjs — orçamento por categoria e mês (secao 7.5).
 *
 * Duas coisas que este módulo NÃO faz, de propósito:
 *
 *  1. Não guarda "quanto já gastei". Esse número sai de `transacoes` toda vez
 *     que é pedido (regra 6.9). Um contador incrementado a cada lançamento
 *     seria um total derivado de outro total, e divergiria em silêncio na
 *     primeira exclusão.
 *  2. Não guarda o saldo acumulado do rollover. Ele é RECALCULADO desde o
 *     primeiro mês orçado daquela categoria, sempre. Guardar o acumulado
 *     significaria que editar um orçamento de três meses atrás deixaria o
 *     acumulado de hoje errado, sem aviso.
 *
 * O alerta de RITMO compara duas frações: quanto do orçamento foi gasto e
 * quanto do mês já passou. "70% do orçamento com 40% do mês decorrido" é o
 * aviso que chega a tempo de mudar o comportamento.
 *
 * ## ⛔ `valor_centavos` É STRING vindo do Postgres (armadilha 52)
 *
 * E aqui o defeito não seria erro nenhum: `disponivel = o.valor_centavos +
 * acumulado` com `"50000" + 0` dá `"500000"` — dez vezes o orçamento, num campo
 * que a tela imprime formatado, com aparência perfeita. `normalizar()` é a
 * borda, e ela existe antes de qualquer aritmética.
 *
 * ## ⚠️ Por que `situacao()` inteira roda dentro de `transacao()`
 *
 * Ela é o laço mais caro do módulo: para CADA categoria orçada, um gasto do mês
 * e — quando há rollover — até 36 meses de recálculo, dois `select` por mês.
 * Fora de uma transação, cada um desses `select` custa quatro idas de rede
 * (`begin`, `set_config`, a consulta, `commit`), porque o `search_path` tem de
 * ser local à transação (armadilha 59). Dentro dela, esse preço é pago UMA vez.
 *
 * ⚠️ E há um segundo ganho, que não é de desempenho: os totais passam a sair
 * todos do MESMO instantâneo. Um lançamento gravado no meio da leitura não
 * consegue mais aparecer no gasto de uma categoria e não no total.
 */
import { transacao, inserirOuAtualizar } from '../core/banco.mjs';
import {
  exigirMesISO, hojeISO, mesDe, primeiroDiaDoMes, ultimoDiaDoMesISO,
  somarMesesNoMes, comparar, diffDias,
} from '../core/datas.mjs';
import { ehCentavosValidos } from '../core/money.mjs';
import { registrar } from './auditoria.mjs';
import { ErroDeDominio, limitarTexto } from './contas.mjs';

/**
 * ⛔ As colunas `bigint` deste módulo — as que o `pg` devolve como STRING.
 *
 * ⚠️ `rollover` NÃO está aqui, e a ausência é deliberada: é `smallint`, volta
 * como NÚMERO, e `o.rollover === 1` continua exato. `essencial`, que vem do
 * join com `categorias`, é `smallint` pelo mesmo motivo.
 */
const COLUNAS_INTEIRAS = ['orcamento_id', 'categoria_id', 'valor_centavos'];

function paraInteiro(valor, coluna) {
  if (valor === null || valor === undefined) return null;
  const n = Number(valor);
  if (!Number.isSafeInteger(n)) {
    throw new ErroDeDominio(`${coluna} passou do inteiro seguro do JS: ${valor}`, { status: 500, campo: coluna });
  }
  return n;
}

/** Uma linha de `orcamentos` com os `bigint` já em número. `null` passa reto. */
function normalizar(linha) {
  if (!linha) return null;
  const saida = { ...linha };
  for (const coluna of COLUNAS_INTEIRAS) {
    if (coluna in saida) saida[coluna] = paraInteiro(saida[coluna], coluna);
  }
  return saida;
}

export async function definir(db, entrada) {
  const mes = exigirMesISO(entrada.mes, 'mês do orçamento');

  const categoriaId = Number(entrada.categoria_id);
  const categoria = await db.um('select * from categorias where categoria_id = $1', [categoriaId]);
  if (!categoria) throw new ErroDeDominio('categoria não encontrada', { campo: 'categoria_id' });
  if (categoria.tipo !== 'despesa') {
    throw new ErroDeDominio(
      `"${categoria.nome}" é do tipo "${categoria.tipo}". Orçamento é teto de GASTO — só faz sentido em categoria de despesa.`,
      { campo: 'categoria_id' },
    );
  }

  const valor = entrada.valor_centavos;
  if (!ehCentavosValidos(valor) || valor <= 0) {
    throw new ErroDeDominio('o valor do orçamento precisa ser centavos inteiros positivos', { campo: 'valor_centavos' });
  }

  const rollover = entrada.rollover ? 1 : 0;
  const agora = new Date().toISOString();

  return transacao(db, async () => {
    const parametros = [categoriaId, mes, valor, rollover,
      limitarTexto(String(entrada.observacao ?? ''), 'observacao', { rotulo: 'observação' }), agora];
    await inserirOuAtualizar(db,
      (b) => b.executar(
        `insert into orcamentos (categoria_id, mes, valor_centavos, rollover, observacao, criado_em, atualizado_em)
         values ($1, $2, $3, $4, $5, $6, $6)`,
        parametros,
      ),
      (b) => b.executar(
        `update orcamentos set valor_centavos = $3, rollover = $4, observacao = $5, atualizado_em = $6
          where categoria_id = $1 and mes = $2`,
        parametros,
      ),
    );

    const salvo = normalizar(
      await db.um('select * from orcamentos where categoria_id = $1 and mes = $2', [categoriaId, mes]),
    );
    await registrar(db, { entidade: 'orcamento', entidadeId: salvo.orcamento_id, acao: 'atualizar', depois: salvo });
    return salvo;
  });
}

export async function excluir(db, id) {
  const antes = normalizar(await db.um('select * from orcamentos where orcamento_id = $1', [Number(id)]));
  if (!antes) throw new ErroDeDominio('orçamento não encontrado', { status: 404 });
  return transacao(db, async () => {
    await db.executar('delete from orcamentos where orcamento_id = $1', [antes.orcamento_id]);
    await registrar(db, { entidade: 'orcamento', entidadeId: antes.orcamento_id, acao: 'excluir', antes });
    return { excluido: true };
  });
}

/** Copia os orçamentos de um mês para outro. Não sobrescreve o que já existe. */
export async function copiarMes(db, { de, para }) {
  exigirMesISO(de, 'mês de origem');
  exigirMesISO(para, 'mês de destino');
  if (de === para) throw new ErroDeDominio('origem e destino são o mesmo mês', { campo: 'para' });

  const origem = (await db.todos('select * from orcamentos where mes = $1', [de])).map(normalizar);
  if (origem.length === 0) throw new ErroDeDominio(`não há orçamento em ${de} para copiar`, { status: 409 });

  const agora = new Date().toISOString();
  // ⛔ O laço escreve N linhas e por isso vive DENTRO de `transacao()`
  // (armadilha 59). Doze categorias copiadas fora dela seriam 96 idas de rede.
  return transacao(db, async () => {
    let copiados = 0;
    for (const o of origem) {
      const existe = await db.um('select 1 from orcamentos where categoria_id = $1 and mes = $2', [o.categoria_id, para]);
      if (existe) continue;
      await db.executar(
        `insert into orcamentos (categoria_id, mes, valor_centavos, rollover, observacao, criado_em, atualizado_em)
         values ($1, $2, $3, $4, $5, $6, $6)`,
        [o.categoria_id, para, o.valor_centavos, o.rollover, o.observacao, agora],
      );
      copiados += 1;
    }
    await registrar(db, { entidade: 'orcamento', acao: 'criar', depois: { de, para, copiados }, contexto: 'cópia de mês' });
    return { copiados, ignorados: origem.length - copiados };
  });
}

/**
 * Quanto foi gasto numa categoria num mês.
 *
 * Sai de `v_transacoes` com `conta_no_resultado = 1` — transferência e
 * pagamento de fatura ficam de fora (regras 6.2 e 6.3), senão pagar a fatura
 * estouraria o orçamento de qualquer categoria que ela tocasse.
 *
 * Inclui as subcategorias: orçar "Alimentação" tem de cobrir "Restaurante".
 */
export async function gastoDaCategoria(db, categoriaId, mes, { regime = 'competencia' } = {}) {
  const coluna = regime === 'caixa' ? 'data_efetiva_caixa' : 'data';
  // `left(x, 7)` e não `substr(x, 1, 7)`: a data é TEXT ISO e o prefixo é o mês.
  // `$2` é reusado nas duas pontas do filtro de categoria — é o mesmo id.
  const linha = await db.um(
    `select coalesce(sum(valor_centavos), 0)::bigint as s from v_transacoes
      where conta_no_resultado = 1 and (valor_centavos < 0 or estorno_de_id is not null)
        and left(${coluna}, 7) = $1
        and (categoria_id = $2
             or categoria_id in (select categoria_id from categorias where categoria_pai_id = $2))`,
    [mes, Number(categoriaId)],
  );
  return Math.max(0, -paraInteiro(linha.s, 'gasto_centavos'));
}

/**
 * Saldo que o rollover traz do passado para `mes`.
 *
 * Recalculado desde o primeiro mês orçado da categoria. Positivo é sobra;
 * negativo é estouro carregado adiante. A cadeia quebra em qualquer mês SEM
 * orçamento ou com `rollover = 0`: se eu não orcei aquele mês, não há sobra
 * daquele mês para carregar.
 */
export async function saldoAcumulado(db, categoriaId, mes, { regime = 'competencia' } = {}) {
  exigirMesISO(mes);
  const coluna = regime === 'caixa' ? 'data_efetiva_caixa' : 'data';
  const historico = (await db.todos(
    'select * from orcamentos where categoria_id=$1 and mes<$2 order by mes',
    [Number(categoriaId), mes],
  )).map(normalizar);
  if (!historico.length) return 0;
  // Duas consultas para toda a história; sem truncar meses antigos nem consultar por mês.
  const gastos = new Map((await db.todos(
    `select left(${coluna},7) mes, sum(valor_centavos)::bigint s from v_transacoes
      where conta_no_resultado=1 and (valor_centavos<0 or estorno_de_id is not null)
        and left(${coluna},7)>=$2 and left(${coluna},7)<$3
        and (categoria_id=$1 or categoria_id in (select categoria_id from categorias where categoria_pai_id=$1))
      group by left(${coluna},7)`, [Number(categoriaId), historico[0].mes, mes],
  )).map(r=>[r.mes,Math.max(0,-paraInteiro(r.s,'gasto_centavos'))]));
  let acumulado = 0;
  let proximo = null;
  for (const o of historico) {
    if (proximo !== o.mes || o.rollover !== 1) acumulado = 0;
    if (o.rollover === 1) acumulado += o.valor_centavos - (gastos.get(o.mes) ?? 0);
    proximo = somarMesesNoMes(o.mes, 1);
  }
  return proximo === mes ? acumulado : 0;
}

/**
 * Situação de todos os orçamentos de um mês.
 *
 * `fracao_do_mes` é quanto do mês já passou — 0 antes do primeiro dia, 1 depois
 * do último. É contra ela que o alerta de ritmo compara.
 */
export async function situacao(db, mes, { hoje = hojeISO(), regime = 'competencia' } = {}) {
  exigirMesISO(mes);

  const fracaoMes = fracaoDecorrida(mes, hoje);

  // ⚠️ Tudo o que lê banco daqui para baixo cabe numa transação só — ver o
  // cabeçalho do arquivo. É leitura, mas é MUITA leitura em laço.
  return transacao(db, async () => {
    const linhas = (await db.todos(
      `select o.*, c.nome as categoria_nome, c.essencial, c.cor,
              p.nome as categoria_pai_nome
         from orcamentos o
         join categorias c on c.categoria_id = o.categoria_id
         left join categorias p on p.categoria_id = c.categoria_pai_id
        where o.mes = $1
        order by c.nome`,
      [mes],
    )).map(normalizar);

    const itens = [];
    for (const o of linhas) {
      const gasto = await gastoDaCategoria(db, o.categoria_id, mes, { regime });
      const acumulado = o.rollover === 1 ? await saldoAcumulado(db, o.categoria_id, mes, { regime }) : 0;
      const disponivel = o.valor_centavos + acumulado;
      const restante = disponivel - gasto;
      const fracaoGasta = disponivel > 0 ? gasto / disponivel : gasto > 0 ? Infinity : 0;

      itens.push({
        orcamento_id: o.orcamento_id,
        categoria_id: o.categoria_id,
        categoria_nome: o.categoria_nome,
        categoria_pai_nome: o.categoria_pai_nome,
        essencial: o.essencial,
        mes,
        rollover: o.rollover,
        orcado_centavos: o.valor_centavos,
        rollover_centavos: acumulado,
        disponivel_centavos: disponivel,
        gasto_centavos: gasto,
        restante_centavos: restante,
        fracao_gasta: Number.isFinite(fracaoGasta) ? Math.round(fracaoGasta * 1000) / 1000 : null,
        situacao: classificar(fracaoGasta, fracaoMes),
        observacao: o.observacao,
      });
    }

    const orcado = itens.reduce((s, x) => s + x.disponivel_centavos, 0);
    const gasto = itens.reduce((s, x) => s + x.gasto_centavos, 0);

    return {
      mes,
      regime,
      fracao_do_mes: Math.round(fracaoMes * 1000) / 1000,
      dias_restantes: diasRestantes(mes, hoje),
      total_orcado_centavos: orcado,
      total_gasto_centavos: gasto,
      total_restante_centavos: orcado - gasto,
      // Gasto do mês que não está sob orçamento nenhum. Sem esta linha, um mês
      // "dentro do orçamento" pode ter estourado por fora dele.
      gasto_sem_orcamento_centavos: await gastoForaDoOrcamento(db, mes, itens.map((x) => x.categoria_id), { regime }),
      itens,
    };
  });
}

/**
 * Classificação do ritmo. `estourado` vem primeiro porque é o único estado em
 * que a fração do mês já não importa.
 */
function classificar(fracaoGasta, fracaoMes) {
  if (fracaoGasta === null || !Number.isFinite(fracaoGasta)) return 'estourado';
  if (fracaoGasta > 1) return 'estourado';
  if (fracaoGasta >= 1) return 'no_limite';
  // 15 pontos de folga: sem isso, todo dia 2 com uma compra vira alarme.
  if (fracaoGasta > fracaoMes + 0.15) return 'acelerado';
  return 'no_ritmo';
}

function fracaoDecorrida(mes, hoje) {
  const inicio = primeiroDiaDoMes(mes);
  const fim = ultimoDiaDoMesISO(mes);
  if (comparar(hoje, inicio) < 0) return 0;
  if (comparar(hoje, fim) >= 0) return 1;
  const total = diffDias(inicio, fim) + 1;
  return (diffDias(inicio, hoje) + 1) / total;
}

function diasRestantes(mes, hoje) {
  const fim = ultimoDiaDoMesISO(mes);
  if (comparar(hoje, fim) >= 0) return 0;
  if (comparar(hoje, primeiroDiaDoMes(mes)) < 0) return diffDias(primeiroDiaDoMes(mes), fim) + 1;
  return diffDias(hoje, fim);
}

async function gastoForaDoOrcamento(db, mes, categoriasOrcadas, { regime }) {
  const coluna = regime === 'caixa' ? 'data_efetiva_caixa' : 'data';
  // Uma categoria filha está coberta se ela OU o pai dela foi orçado.
  //
  // ⛔ `Number()` nas DUAS pontas do `Set`: `categoria_id` é `bigint` e volta
  // como string, e um conjunto com `7` e `"7"` dentro tem dois elementos — a
  // filha entraria duas vezes na lista de exclusão e, pior, o `has` de um
  // número contra uma string diria "não coberta".
  const cobertas = new Set(categoriasOrcadas.map(Number));
  for (const id of categoriasOrcadas) {
    for (const f of await db.todos('select categoria_id from categorias where categoria_pai_id = $1', [Number(id)])) {
      cobertas.add(Number(f.categoria_id));
    }
  }
  const lista = [...cobertas];

  // ⛔ Os placeholders da lista são numerados a partir do `push`, e nunca
  // escritos à mão: `$1` já é o mês, e uma lista que começasse em `$1`
  // compararia a categoria com o mês, calada.
  const params = [mes];
  const marcadores = lista.map((id) => {
    params.push(id);
    return `$${params.length}`;
  });
  const filtro = lista.length ? `and coalesce(categoria_id, -1) not in (${marcadores.join(', ')})` : '';

  const linha = await db.um(
    `select coalesce(sum(valor_centavos), 0)::bigint as s from v_transacoes
      where conta_no_resultado = 1 and valor_centavos < 0
        and left(${coluna}, 7) = $1 ${filtro}`,
    params,
  );
  return Math.abs(paraInteiro(linha.s, 'gasto_sem_orcamento_centavos'));
}

/** Alertas para o painel: estourados e acelerados do mês corrente. */
export async function alertas(db, { hoje = hojeISO(), regime = 'competencia' } = {}) {
  const s = await situacao(db, mesDe(hoje), { hoje, regime });
  return {
    mes: s.mes,
    estourados: s.itens.filter((x) => x.situacao === 'estourado'),
    acelerados: s.itens.filter((x) => x.situacao === 'acelerado'),
    fracao_do_mes: s.fracao_do_mes,
    dias_restantes: s.dias_restantes,
  };
}

export async function listar(db, { mes = null } = {}) {
  const cond = mes ? 'where o.mes = $1' : '';
  const params = mes ? [mes] : [];
  const linhas = await db.todos(
    `select o.*, c.nome as categoria_nome from orcamentos o
       join categorias c on c.categoria_id = o.categoria_id
       ${cond}
      order by o.mes desc, c.nome`,
    params,
  );
  return linhas.map(normalizar);
}

/** Meses que têm orçamento, para o seletor não oferecer vazio. */
export async function mesesComOrcamento(db) {
  return (await db.todos('select distinct mes from orcamentos order by mes desc')).map((r) => r.mes);
}
