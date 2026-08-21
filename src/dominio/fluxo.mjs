/**
 * fluxo.mjs — projeção de fluxo de caixa (secao 7.4).
 *
 * A pergunta que ele responde: **quanto vou ter na conta no fim de cada um dos
 * próximos meses?**
 *
 * A ARMADILHA, e como ela é evitada
 * ---------------------------------
 * Uma compra no cartão aparece duas vezes se você não escolher uma
 * representação: como compra (no dia em que gastei) e como pagamento de fatura
 * (no dia em que o dinheiro saiu do banco). Somar as duas conta o gasto em
 * dobro.
 *
 * A escolha aqui é explícita:
 *
 *   O FLUXO SOMA PELA `data_efetiva_caixa` E IGNORA AS PERNAS DO PAGAMENTO
 *   DE FATURA.
 *
 * Uma compra no cartão tem `data_caixa` = vencimento da fatura em que caiu
 * (regra 6.4), então ela já representa a saída de dinheiro, na data certa. As
 * duas pernas do pagamento — que somam zero entre si — são descartadas pelo
 * filtro `pagamento_de_fatura_id is null`. Nada é contado duas vezes, e nada
 * some.
 *
 * O saldo de partida é o LÍQUIDO: conta corrente, poupança e dinheiro. Cartão
 * de crédito fica de fora, porque o saldo dele é dívida, não caixa — e a
 * dívida já entra no fluxo pelas compras, no vencimento.
 *
 * ## ⛔ O SALDO ACUMULA EM LAÇO, E ESSE É O PONTO EXATO DO PERIGO
 *
 * `saldo += variacao` roda doze vezes seguidas. Com `bigint` voltando como
 * STRING do `pg` (armadilha 52), a primeira iteração transformaria o saldo em
 * texto e as onze seguintes o concatenariam: doze meses viram um número de
 * setenta dígitos, `negativo: saldo < 0` compara strings, e `primeiro_mes_negativo`
 * some. `paraInteiro()` é a borda, e ela vem ANTES de qualquer soma.
 */
import { transacao } from '../core/banco.mjs';
import { hojeISO, mesDe, somarMesesNoMes, ultimoDiaDoMesISO, primeiroDiaDoMes, comparar } from '../core/datas.mjs';
import { projetar as projetarAssinaturas } from './assinaturas.mjs';
import { faturaDaCompra, dataDeVencimento } from './faturas.mjs';

/** Contas cujo saldo É caixa. Cartão não entra: o saldo dele é dívida. */
export const TIPOS_LIQUIDOS = ['conta_corrente', 'poupanca', 'dinheiro'];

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

/**
 * Saldo líquido numa data. Soma por `data`, não por `data_caixa`: o saldo de
 * uma conta corrente é o que o banco mostra, e o banco mostra pela data em que
 * o lançamento bateu.
 */
export async function saldoLiquido(db, data, { incluirArquivadas = false } = {}) {
  const filtro = incluirArquivadas ? '' : 'and c.arquivada = 0';
  // ⛔ Os placeholders da lista de tipos são numerados a partir do `push`:
  // `$1` já é a data, e escrever `$1` para o primeiro tipo compararia o tipo
  // da conta com uma data, sem erro de sintaxe e sem nenhuma linha de volta.
  const params = [data];
  const marcadores = TIPOS_LIQUIDOS.map((t) => {
    params.push(t);
    return `$${params.length}`;
  });

  const linhas = (await db.todos(
    `select c.conta_id, c.nome, c.tipo,
            (c.saldo_inicial_centavos + coalesce((
              select sum(t.valor_centavos) from transacoes t
               where t.conta_id = c.conta_id and t.data <= $1
            ), 0))::bigint as saldo_centavos
       from contas c
      where c.tipo in (${marcadores.join(', ')}) ${filtro}
      order by c.nome`,
    params,
  )).map((l) => ({
    ...l,
    conta_id: paraInteiro(l.conta_id, 'conta_id'),
    saldo_centavos: paraInteiro(l.saldo_centavos, 'saldo_centavos'),
  }));

  return { total_centavos: linhas.reduce((s, x) => s + x.saldo_centavos, 0), contas: linhas };
}

/**
 * Faturas já vencidas e ainda não pagas.
 *
 * Elas são caixa que vai sair e cuja data de vencimento já passou — ficariam
 * fora da projeção se ela olhasse só para o futuro, e a projeção sairia
 * otimista pelo valor exato da dívida atrasada.
 */
export async function faturasVencidasEmAberto(db, hoje) {
  // ⛔ `sqlite_master` não existe em Postgres. `to_regclass` é o equivalente
  // exato do que se queria aqui: devolve `null` quando o nome não resolve, e
  // resolve pelo `search_path` — isto é, dentro do schema DESTE assinante, e
  // não no catálogo inteiro do banco compartilhado.
  const existe = await db.um("select to_regclass('faturas') as t");
  if (!existe?.t) return [];

  const linhas = await db.todos(
    `select f.fatura_id, f.mes_referencia, f.data_vencimento, c.nome as conta_nome,
            coalesce((select sum(t.valor_centavos) from transacoes t where t.fatura_id = f.fatura_id), 0)::bigint
              as total_centavos
       from faturas f
       join contas c on c.conta_id = f.conta_id
      where f.pagamento_transacao_id is null and f.data_vencimento <= $1
      order by f.data_vencimento`,
    [hoje],
  );

  return linhas
    .map((f) => ({
      ...f,
      fatura_id: paraInteiro(f.fatura_id, 'fatura_id'),
      total_centavos: paraInteiro(f.total_centavos, 'total_centavos'),
    }))
    .filter((f) => f.total_centavos !== 0);
}

/**
 * A cobrança de uma assinatura sai do caixa QUANDO? Se ela é debitada na conta
 * corrente, na data da cobrança. Se é no cartão, só no vencimento da fatura em
 * que ela cair — que pode ser o mês seguinte.
 */
function mesDeCaixaDaCobranca(conta, dataPrevista) {
  if (conta?.tipo !== 'cartao_credito') return mesDe(dataPrevista);
  const mesFatura = faturaDaCompra(dataPrevista, conta.dia_fechamento);
  return mesDe(dataDeVencimento(mesFatura, conta.dia_fechamento, conta.dia_vencimento));
}

/**
 * Projeção mês a mês.
 *
 * Cada mês traz três origens, DISJUNTAS entre si:
 *
 *   `agendado`  — já lançado, com data de caixa naquele mês. Certeza alta:
 *                 são parcelas, compras de cartão a vencer, lançamentos
 *                 futuros que eu registrei.
 *   `estimado`  — assinaturas ativas cuja cobrança ainda não foi observada.
 *   `atrasado`  — só no primeiro mês: faturas vencidas e não pagas.
 */
export async function projetar(db, { meses = 12, hoje = hojeISO() } = {}) {
  // ⚠️ TUDO numa transação só, e o motivo é a armadilha 59: são doze consultas
  // de agregação em laço, mais o saldo, mais as faturas, mais a projeção de
  // assinaturas (que tem laço próprio). Avulsas, cada uma custa quatro idas de
  // rede porque o `search_path` tem de ser LOCAL à transação; aqui esse preço é
  // pago uma vez. E os doze meses passam a sair do mesmo instantâneo, o que
  // importa: um lançamento gravado no meio da projeção não consegue mais entrar
  // no mês 7 e faltar no saldo de partida.
  return transacao(db, () => projetarDentroDaTransacao(db, { meses, hoje }));
}

async function projetarDentroDaTransacao(db, { meses, hoje }) {
  const inicial = await saldoLiquido(db, hoje);
  const mesInicial = mesDe(hoje);

  const assinaturas = await projetarAssinaturas(db, { meses: meses + 2, hoje });
  // ⛔ A chave do mapa é `Number(conta_id)`, e o `get` abaixo também: `conta_id`
  // é `bigint` e volta como string, e um mapa com chave `"7"` consultado com
  // `7` devolve `undefined` PARA SEMPRE — toda cobrança de cartão passaria a
  // ser tratada como débito em conta, saindo do caixa no mês errado.
  const contas = new Map(
    (await db.todos('select * from contas')).map((c) => [Number(c.conta_id), { ...c, conta_id: Number(c.conta_id) }]),
  );

  // Cobranças previstas, remapeadas para o MÊS EM QUE O DINHEIRO SAI.
  const estimadoPorMes = new Map();
  for (const p of assinaturas.projecoes) {
    for (const item of p.itens) {
      const mesCaixa = mesDeCaixaDaCobranca(contas.get(Number(item.conta_id)), item.data_prevista);
      if (comparar(primeiroDiaDoMes(mesCaixa), primeiroDiaDoMes(mesInicial)) < 0) continue;
      const atual = estimadoPorMes.get(mesCaixa) ?? { total: 0, itens: [] };
      atual.total += item.valor_centavos;
      atual.itens.push({ ...item, mes_caixa: mesCaixa });
      estimadoPorMes.set(mesCaixa, atual);
    }
  }

  const vencidas = await faturasVencidasEmAberto(db, hoje);
  const atrasadoCentavos = vencidas.reduce((s, f) => s + f.total_centavos, 0);

  let saldo = inicial.total_centavos;
  const projecoes = [];

  for (let i = 0; i < meses; i++) {
    const mesRef = somarMesesNoMes(mesInicial, i);
    const fimDoMes = ultimoDiaDoMesISO(mesRef);
    // No mês corrente só conta o que ainda NÃO aconteceu: o que já aconteceu
    // está dentro do saldo de partida.
    const de = i === 0 ? hoje : primeiroDiaDoMes(mesRef);

    const bruto = await db.um(
      `select coalesce(sum(case when valor_centavos > 0 then valor_centavos end), 0)::bigint as entradas,
              coalesce(sum(case when valor_centavos < 0 then valor_centavos end), 0)::bigint as saidas,
              count(*)::int as quantidade
         from v_transacoes
        where pagamento_de_fatura_id is null
          and data_efetiva_caixa > $1 and data_efetiva_caixa <= $2`,
      [de, fimDoMes],
    );
    const agendado = {
      entradas: paraInteiro(bruto.entradas, 'entradas'),
      saidas: paraInteiro(bruto.saidas, 'saidas'),
      quantidade: bruto.quantidade,
    };

    const estimado = estimadoPorMes.get(mesRef) ?? { total: 0, itens: [] };
    const atrasado = i === 0 ? atrasadoCentavos : 0;

    const variacao = agendado.entradas + agendado.saidas + estimado.total + atrasado;
    const saldoInicialDoMes = saldo;
    saldo += variacao;

    projecoes.push({
      mes_referencia: mesRef,
      saldo_inicial_centavos: saldoInicialDoMes,
      entradas_agendadas_centavos: agendado.entradas,
      saidas_agendadas_centavos: agendado.saidas,
      estimado_centavos: estimado.total,
      atrasado_centavos: atrasado,
      variacao_centavos: variacao,
      saldo_final_centavos: saldo,
      quantidade_agendada: agendado.quantidade,
      negativo: saldo < 0,
      confianca: estimado.total !== 0 ? 'media' : agendado.quantidade > 0 ? 'alta' : 'vazio',
      componentes: { assinaturas: estimado.itens },
    });
  }

  // O primeiro mês em que o saldo fica negativo é o número que interessa de
  // verdade nesta tela. Nomeá-lo evita que ele se perca numa tabela de 12 linhas.
  const primeiroNegativo = projecoes.find((p) => p.negativo) ?? null;

  return {
    hoje,
    saldo_inicial_centavos: inicial.total_centavos,
    contas: inicial.contas,
    faturas_vencidas: vencidas,
    atrasado_centavos: atrasadoCentavos,
    primeiro_mes_negativo: primeiroNegativo?.mes_referencia ?? null,
    menor_saldo_centavos: Math.min(inicial.total_centavos, ...projecoes.map((p) => p.saldo_final_centavos)),
    projecoes,
  };
}
