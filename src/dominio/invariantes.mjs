/**
 * invariantes.mjs — "Verificar integridade" para as REGRAS, não para o arquivo.
 *
 * `PRAGMA integrity_check` responde se o arquivo SQLite está são. Não responde
 * se a soma das parcelas bate com o total, nem se um pagamento de fatura
 * escapou para dentro das despesas. Este módulo responde essas.
 *
 * Cada verificação devolve as LINHAS ofensoras, não um booleano: um relatório
 * que só diz "algo está errado" não conserta nada. E todas leem — nenhuma
 * escreve, nunca.
 */
import { faturaDaCompra } from './faturas.mjs';
import { TETO_CENTAVOS } from '../core/money.mjs';

/**
 * Uma verificação = um nome, uma pergunta em português e um SQL que devolve
 * SÓ o que está errado. Zero linha é o resultado bom.
 */
const CONSULTAS = [
  {
    /**
     * ⛔ A CONDIÇÃO QUE TIJOLAVA A CONTA, e que "verificar integridade" dizia
     * estar ok (ADR-0058 §2).
     *
     * `PRAGMA integrity_check` responde pelo ARQUIVO e responde `ok` aqui: as
     * linhas são íntegras, o `CHECK` do schema passa, o SQLite soma em int64
     * sem reclamar. O que quebra é a LEITURA em JavaScript — `node:sqlite`
     * lança quando o `SUM()` de `v_saldos` ou de `transacoes.totais` passa de
     * 2^53, e o titular fica com 500 permanente na tela de onde removeria as
     * linhas. Um relatório que responde `ok: true` nesse estado é pior que
     * relatório nenhum: ele afirma que não há o que consertar.
     *
     * ⚠️ Ela mede LINHA e não SOMA, de propósito, e por duas razões. A soma é
     * exatamente o que não se pode ler sem estourar — perguntar por ela aqui
     * faria a verificação morrer do mesmo erro que existe para diagnosticar. E
     * a linha é o que se conserta: o relatório sai com `transacao_id`, e
     * `DELETE /api/transacoes/:id` não passa por `SUM` nenhum.
     *
     * O teto vem de `money.mjs` e não é um literal daqui: dois números para a
     * mesma regra divergiriam na primeira revisão do teto.
     */
    nome: 'valor_acima_do_teto',
    regra: '6.1',
    descricao: `Nenhum lançamento pode passar de ${TETO_CENTAVOS} centavos de magnitude: acima disso a SOMA estoura o inteiro seguro do JavaScript e a leitura falha.`,
    sql: `SELECT transacao_id, conta_id, data, valor_centavos
            FROM transacoes
           WHERE valor_centavos > ${TETO_CENTAVOS} OR valor_centavos < ${-TETO_CENTAVOS}
           ORDER BY abs(valor_centavos) DESC`,
  },
  {
    nome: 'parcelamento_soma',
    regra: '6.5',
    descricao: 'A soma das parcelas tem de ser exatamente o valor total do parcelamento.',
    sql: `SELECT p.parcelamento_id, p.descricao, p.valor_total_centavos,
                 coalesce((SELECT sum(t.valor_centavos) FROM transacoes t
                          WHERE t.parcelamento_id = p.parcelamento_id), 0) AS soma_parcelas
            FROM parcelamentos p
           WHERE p.valor_total_centavos <> coalesce((SELECT sum(t.valor_centavos) FROM transacoes t
                                                    WHERE t.parcelamento_id = p.parcelamento_id), 0)`,
  },
  {
    nome: 'parcelamento_contagem',
    regra: '6.5',
    descricao: 'O parcelamento tem de ter exatamente o número de parcelas que declara.',
    sql: `SELECT p.parcelamento_id, p.descricao, p.numero_parcelas,
                 (SELECT count(*) FROM transacoes t WHERE t.parcelamento_id = p.parcelamento_id) AS geradas
            FROM parcelamentos p
           WHERE p.numero_parcelas <> (SELECT count(*) FROM transacoes t WHERE t.parcelamento_id = p.parcelamento_id)`,
  },
  // NÃO existe aqui a verificação óbvia — "pagamento de fatura com
  // conta_no_resultado = 1". Ela seria TAUTOLÓGICA: `v_transacoes` calcula
  // `conta_no_resultado` a partir de `pagamento_de_fatura_id IS NOT NULL`, e
  // por isso nunca devolveria linha nenhuma. Uma verificação que não pode
  // falhar não é verificação; é decoração. Escrevi essa versão primeiro e o
  // teste que a sabotava passou — foi assim que descobri (ADR-0017).
  //
  // O que a view NÃO garante, e portanto vale medir, é o par: as duas pernas
  // do pagamento têm de existir e somar zero.
  {
    nome: 'pagamento_desbalanceado',
    regra: '6.3',
    descricao: 'As duas pernas do pagamento de fatura têm de somar exatamente zero.',
    sql: `SELECT pagamento_de_fatura_id AS fatura_id, count(*) AS pernas,
                 sum(valor_centavos) AS soma
            FROM transacoes
           WHERE pagamento_de_fatura_id IS NOT NULL
           GROUP BY pagamento_de_fatura_id
          HAVING sum(valor_centavos) <> 0 OR count(*) <> 2`,
  },
  {
    nome: 'pagamento_com_categoria_errada',
    regra: '6.3',
    descricao: 'O pagamento de fatura usa a categoria de sistema, cujo tipo é "transferencia".',
    sql: `SELECT t.transacao_id, t.data, t.descricao, cat.nome AS categoria, cat.tipo
            FROM transacoes t
            LEFT JOIN categorias cat ON cat.categoria_id = t.categoria_id
           WHERE t.pagamento_de_fatura_id IS NOT NULL
             AND (cat.tipo IS NULL OR cat.tipo <> 'transferencia')`,
  },
  {
    nome: 'pagamento_sem_par',
    regra: '6.3',
    descricao: 'Pagamento de fatura são DUAS pernas: sem par, virou despesa solta.',
    sql: `SELECT transacao_id, conta_id, data, descricao, valor_centavos
            FROM transacoes
           WHERE pagamento_de_fatura_id IS NOT NULL AND transferencia_par_id IS NULL`,
  },
  {
    nome: 'transferencia_nao_reciproca',
    regra: '6.2',
    descricao: 'Se A aponta para B como par de transferência, B tem de apontar de volta para A.',
    sql: `SELECT a.transacao_id, a.transferencia_par_id, a.data, a.descricao
            FROM transacoes a
            LEFT JOIN transacoes b ON b.transacao_id = a.transferencia_par_id
           WHERE a.transferencia_par_id IS NOT NULL
             -- IS DISTINCT FROM, e nao IS NOT. Em SQLite, IS NOT e a
             -- desigualdade que trata NULL como valor comparavel; em Postgres
             -- IS NOT so existe em IS NOT NULL/TRUE/FALSE, e o resto e erro de
             -- sintaxe. O equivalente exato e IS DISTINCT FROM.
             AND (b.transacao_id IS NULL OR b.transferencia_par_id IS DISTINCT FROM a.transacao_id)`,
  },
  {
    nome: 'fatura_de_outra_conta',
    regra: '6.3',
    descricao: 'Um lançamento não pode estar na fatura de um cartão que não é o dele.',
    sql: `SELECT t.transacao_id, t.conta_id, f.conta_id AS conta_da_fatura, t.descricao
            FROM transacoes t
            JOIN faturas f ON f.fatura_id = t.fatura_id
           WHERE t.conta_id <> f.conta_id`,
  },
  {
    nome: 'fatura_data_caixa',
    regra: '6.4',
    descricao: 'A data de caixa de uma compra no cartão é o vencimento da fatura em que ela caiu.',
    sql: `SELECT t.transacao_id, t.data, t.data_caixa, f.data_vencimento, t.descricao
            FROM transacoes t
            JOIN faturas f ON f.fatura_id = t.fatura_id
           -- IS DISTINCT FROM: ver a nota em transferencia_nao_reciproca.
           WHERE t.data_caixa IS DISTINCT FROM f.data_vencimento`,
  },
  {
    nome: 'fatura_pagamento_incoerente',
    regra: '6.3',
    descricao: 'Fatura com valor pago tem de ter a transação do pagamento, e vice-versa.',
    sql: `SELECT fatura_id, mes_referencia, total_pago_centavos, pagamento_transacao_id
            FROM faturas
           WHERE (total_pago_centavos <> 0) <> (pagamento_transacao_id IS NOT NULL)`,
  },
  {
    nome: 'reconciliacao_delta',
    regra: '6.10',
    descricao: 'O delta gravado tem de ser exatamente informado menos calculado.',
    sql: `SELECT reconciliacao_id, data, saldo_informado_centavos, saldo_calculado_centavos, delta_centavos
            FROM reconciliacoes
           WHERE delta_centavos <> saldo_informado_centavos - saldo_calculado_centavos`,
  },
  {
    nome: 'assinatura_conta_errada',
    regra: '7.5',
    descricao: 'A cobrança vinculada a uma assinatura tem de estar na conta em que ela é cobrada.',
    sql: `SELECT t.transacao_id, t.data, t.descricao, t.conta_id, a.conta_id AS conta_da_assinatura, a.nome
            FROM transacoes t
            JOIN assinaturas a ON a.assinatura_id = t.assinatura_id
           WHERE t.conta_id <> a.conta_id`,
  },
  {
    nome: 'assinatura_cobranca_como_entrada',
    regra: '7.5',
    descricao: 'Cobrança de assinatura é saída. Uma entrada vinculada é estorno mal classificado.',
    sql: `SELECT t.transacao_id, t.data, t.descricao, t.valor_centavos, a.nome
            FROM transacoes t
            JOIN assinaturas a ON a.assinatura_id = t.assinatura_id
           WHERE t.valor_centavos > 0`,
  },
  {
    nome: 'orcamento_em_categoria_nao_despesa',
    regra: '7.5',
    descricao: 'Orçamento é teto de gasto: só existe em categoria de despesa.',
    sql: `SELECT o.orcamento_id, o.mes, c.nome AS categoria, c.tipo
            FROM orcamentos o
            JOIN categorias c ON c.categoria_id = o.categoria_id
           WHERE c.tipo <> 'despesa'`,
  },
  {
    nome: 'dinheiro_fracionario',
    regra: '4.2',
    descricao: 'Todo valor monetário é inteiro em centavos (`bigint`). Nada de `numeric` nem de ponto flutuante.',
    /**
     * ⛔ ESTA VERIFICAÇÃO MUDOU DE NATUREZA, e a mudança é uma boa notícia.
     *
     * Em SQLite ela era por LINHA: `typeof(valor_centavos) <> 'integer'`.
     * Precisava ser, porque o SQLite tem tipagem por VALOR — a coluna
     * declarada `INTEGER` aceitava `1.5` numa linha e ninguém reclamava.
     *
     * O Postgres tem tipagem por COLUNA: `bigint` não guarda `1.5`, ponto
     * final. A pergunta certa deixou de ser "alguma linha escorregou?" e
     * passou a ser **"alguma coluna de dinheiro foi declarada com o tipo
     * errado?"** — que é a única forma de o defeito entrar agora, e é uma
     * migration mal escrita, não um lançamento.
     *
     * ⚠️ Ela varre TODAS as colunas `%_centavos` do schema, e não só
     * `transacoes.valor_centavos` — cobertura que a versão SQLite não tinha.
     * `numeric` é o candidato realista: é o que `sum(bigint)` devolve, e
     * materializar uma soma numa coluna sem `::bigint` de volta a criaria.
     */
    sql: `SELECT table_name, column_name, data_type
            FROM information_schema.columns
           WHERE table_schema = current_schema()
             AND column_name LIKE '%centavos%'
             AND data_type <> 'bigint'
           ORDER BY table_name, column_name`,
  },
  {
    nome: 'parcela_fora_da_faixa',
    regra: '6.5',
    descricao: 'A parcela 4/3 não existe.',
    sql: `SELECT transacao_id, descricao, parcela_numero, parcela_total
            FROM transacoes
           WHERE parcela_total IS NOT NULL
             AND (parcela_numero IS NULL OR parcela_numero < 1 OR parcela_numero > parcela_total)`,
  },
];

/**
 * Esta não vira SQL: precisa do calendário do cartão, que é código.
 * Confere se cada compra está na fatura em que o dia de fechamento manda.
 */
async function faturasNoMesCerto(db) {
  const linhas = await db.todos(
      `SELECT t.transacao_id, t.data, t.descricao, f.mes_referencia, c.dia_fechamento
         FROM transacoes t
         JOIN faturas f ON f.fatura_id = t.fatura_id
         JOIN contas c  ON c.conta_id = f.conta_id
        WHERE c.dia_fechamento IS NOT NULL`,
  );

  return linhas
    .filter((l) => faturaDaCompra(l.data, l.dia_fechamento) !== l.mes_referencia)
    .map((l) => ({
      transacao_id: l.transacao_id,
      data: l.data,
      descricao: l.descricao,
      fatura_atual: l.mes_referencia,
      fatura_correta: faturaDaCompra(l.data, l.dia_fechamento),
    }));
}

/**
 * Tabela ausente = fase que ainda não rodou. Não é inconsistência.
 *
 * ⛔ O filtro é pelo SCHEMA DESTE handle (`db.schema`), e nunca por
 * `current_schema()`: aquele depende do `search_path`, e um `search_path`
 * errado faria esta função responder sobre o banco de OUTRA PESSOA. É a mesma
 * disciplina — e a mesma armadilha — de `tabelasDeUsuario` em `core/banco.mjs`.
 *
 * ⚠️ `information_schema.tables` já traz VIEW em `table_type`, então uma
 * consulta só cobre os dois casos que o `sqlite_master` cobria com
 * `type IN ('table','view')`.
 */
async function tabelaExiste(db, nome) {
  const linha = await db.um(
    `select 1 from information_schema.tables
      where table_schema = $1 and table_name = $2
        and table_type in ('BASE TABLE', 'VIEW')`,
    [db.schema, nome],
  );
  return linha !== null;
}

const DEPENDENCIAS = {
  parcelamento_soma: 'parcelamentos',
  parcelamento_contagem: 'parcelamentos',
  pagamento_desbalanceado: 'faturas',
  pagamento_com_categoria_errada: 'faturas',
  pagamento_sem_par: 'faturas',
  fatura_de_outra_conta: 'faturas',
  fatura_data_caixa: 'faturas',
  fatura_pagamento_incoerente: 'faturas',
  reconciliacao_delta: 'reconciliacoes',
  assinatura_conta_errada: 'assinaturas',
  assinatura_cobranca_como_entrada: 'assinaturas',
  orcamento_em_categoria_nao_despesa: 'orcamentos',
};

/**
 * Roda tudo e devolve `{ ok, problemas, verificadas }`.
 *
 * `problemas` traz, por regra violada, as linhas concretas — no máximo 20 de
 * cada, porque um relatório de 5.000 linhas não é lido por ninguém.
 */
export async function verificar(db, { limitePorRegra = 20 } = {}) {
  const problemas = [];
  const verificadas = [];

  for (const c of CONSULTAS) {
    const dependencia = DEPENDENCIAS[c.nome];
    if (dependencia && !(await tabelaExiste(db, dependencia))) continue;

    const linhas = await db.todos(c.sql);
    verificadas.push(c.nome);
    if (linhas.length === 0) continue;
    problemas.push({
      nome: c.nome,
      regra: c.regra,
      descricao: c.descricao,
      quantidade: linhas.length,
      exemplos: linhas.slice(0, limitePorRegra),
    });
  }

  if (await tabelaExiste(db, 'faturas')) {
    verificadas.push('fatura_mes_de_competencia');
    const erradas = await faturasNoMesCerto(db);
    if (erradas.length > 0) {
      problemas.push({
        nome: 'fatura_mes_de_competencia',
        regra: '6.4',
        descricao: 'A compra tem de estar na fatura que o dia de fechamento determina.',
        quantidade: erradas.length,
        exemplos: erradas.slice(0, limitePorRegra),
      });
    }
  }

  return { ok: problemas.length === 0, problemas, verificadas };
}
