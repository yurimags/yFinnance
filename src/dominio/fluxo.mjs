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
 * filtro `pagamento_de_fatura_id IS NULL`. Nada é contado duas vezes, e nada
 * some.
 *
 * O saldo de partida é o LÍQUIDO: conta corrente, poupança e dinheiro. Cartão
 * de crédito fica de fora, porque o saldo dele é dívida, não caixa — e a
 * dívida já entra no fluxo pelas compras, no vencimento.
 */
import { hojeISO, mesDe, somarMesesNoMes, ultimoDiaDoMesISO, primeiroDiaDoMes, comparar } from '../core/datas.mjs';
import { projetar as projetarAssinaturas } from './assinaturas.mjs';
import { faturaDaCompra, dataDeVencimento } from './faturas.mjs';

/** Contas cujo saldo É caixa. Cartão não entra: o saldo dele é dívida. */
export const TIPOS_LIQUIDOS = ['conta_corrente', 'poupanca', 'dinheiro'];

/**
 * Saldo líquido numa data. Soma por `data`, não por `data_caixa`: o saldo de
 * uma conta corrente é o que o banco mostra, e o banco mostra pela data em que
 * o lançamento bateu.
 */
export function saldoLiquido(db, data, { incluirArquivadas = false } = {}) {
  const filtro = incluirArquivadas ? '' : 'AND c.arquivada = 0';
  const linhas = db
    .prepare(
      `SELECT c.conta_id, c.nome, c.tipo,
              c.saldo_inicial_centavos + ifnull((
                SELECT sum(t.valor_centavos) FROM transacoes t
                 WHERE t.conta_id = c.conta_id AND t.data <= ?
              ), 0) AS saldo_centavos
         FROM contas c
        WHERE c.tipo IN (${TIPOS_LIQUIDOS.map(() => '?').join(',')}) ${filtro}
        ORDER BY c.nome`,
    )
    .all(data, ...TIPOS_LIQUIDOS);

  return { total_centavos: linhas.reduce((s, x) => s + x.saldo_centavos, 0), contas: linhas };
}

/**
 * Faturas já vencidas e ainda não pagas.
 *
 * Elas são caixa que vai sair e cuja data de vencimento já passou — ficariam
 * fora da projeção se ela olhasse só para o futuro, e a projeção sairia
 * otimista pelo valor exato da dívida atrasada.
 */
export function faturasVencidasEmAberto(db, hoje) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'faturas'").get()) return [];
  return db
    .prepare(
      `SELECT f.fatura_id, f.mes_referencia, f.data_vencimento, c.nome AS conta_nome,
              ifnull((SELECT sum(t.valor_centavos) FROM transacoes t WHERE t.fatura_id = f.fatura_id), 0) AS total_centavos
         FROM faturas f
         JOIN contas c ON c.conta_id = f.conta_id
        WHERE f.pagamento_transacao_id IS NULL AND f.data_vencimento <= ?
        ORDER BY f.data_vencimento`,
    )
    .all(hoje)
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
export function projetar(db, { meses = 12, hoje = hojeISO() } = {}) {
  const inicial = saldoLiquido(db, hoje);
  const mesInicial = mesDe(hoje);

  const assinaturas = projetarAssinaturas(db, { meses: meses + 2, hoje });
  const contas = new Map(db.prepare('SELECT * FROM contas').all().map((c) => [c.conta_id, c]));

  // Cobranças previstas, remapeadas para o MÊS EM QUE O DINHEIRO SAI.
  const estimadoPorMes = new Map();
  for (const p of assinaturas.projecoes) {
    for (const item of p.itens) {
      const mesCaixa = mesDeCaixaDaCobranca(contas.get(item.conta_id), item.data_prevista);
      if (comparar(primeiroDiaDoMes(mesCaixa), primeiroDiaDoMes(mesInicial)) < 0) continue;
      const atual = estimadoPorMes.get(mesCaixa) ?? { total: 0, itens: [] };
      atual.total += item.valor_centavos;
      atual.itens.push({ ...item, mes_caixa: mesCaixa });
      estimadoPorMes.set(mesCaixa, atual);
    }
  }

  const vencidas = faturasVencidasEmAberto(db, hoje);
  const atrasadoCentavos = vencidas.reduce((s, f) => s + f.total_centavos, 0);

  let saldo = inicial.total_centavos;
  const projecoes = [];

  for (let i = 0; i < meses; i++) {
    const mesRef = somarMesesNoMes(mesInicial, i);
    const fimDoMes = ultimoDiaDoMesISO(mesRef);
    // No mês corrente só conta o que ainda NÃO aconteceu: o que já aconteceu
    // está dentro do saldo de partida.
    const de = i === 0 ? hoje : primeiroDiaDoMes(mesRef);

    const agendado = db
      .prepare(
        `SELECT ifnull(sum(CASE WHEN valor_centavos > 0 THEN valor_centavos END), 0) AS entradas,
                ifnull(sum(CASE WHEN valor_centavos < 0 THEN valor_centavos END), 0) AS saidas,
                count(*) AS quantidade
           FROM v_transacoes
          WHERE pagamento_de_fatura_id IS NULL
            AND data_efetiva_caixa > ? AND data_efetiva_caixa <= ?`,
      )
      .get(de, fimDoMes);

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
