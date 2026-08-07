/**
 * faturas.mjs — ciclo da fatura de cartão e as regras 6.3 e 6.4.
 *
 * A regra que este módulo existe para garantir:
 *
 *   O TOTAL DE DESPESAS DO MÊS NÃO MUDA AO REGISTRAR O PAGAMENTO DA FATURA.
 *
 * A despesa foi a compra. O pagamento é transferência da conta corrente para
 * a conta cartão. É a fonte nº 1 de contagem dupla em app financeiro, e tem
 * teste próprio (`tests/cartao.test.mjs`).
 *
 * Nenhuma função aqui consulta o relógio por conta própria: `hoje` é sempre
 * parâmetro, com `hojeISO()` como padrão. Sem isso, a projeção de 12 meses e o
 * ciclo de status não teriam como ser testados (ADR-0014).
 */
import { transacao } from '../core/db.mjs';
import {
  exigirDataISO, exigirMesISO, mesDe, montar, ultimoDiaDoMes,
  somarMesesNoMes, comparar, hojeISO,
} from '../core/datas.mjs';
import { ehCentavosValidos } from '../core/money.mjs';
import { registrar } from './auditoria.mjs';
import { ErroDeDominio } from './contas.mjs';
import { idDeSistema } from './categorias.mjs';
import { hashDedupe } from '../importadores/dedupe.mjs';
import { cobrancasNoMes } from './assinaturas.mjs';
import crypto from 'node:crypto';

export const STATUS = ['aberta', 'fechada', 'paga', 'futura_projetada'];

// ---------------------------------------------------------------------------
// Calendário do cartão — funções puras, sem banco
// ---------------------------------------------------------------------------

/**
 * Data de fechamento da fatura de um mês. `dia_fechamento` maior que o último
 * dia do mês satura: fechamento 31 em fevereiro é dia 28.
 */
export function dataDeFechamento(mesRef, diaFechamento) {
  exigirMesISO(mesRef);
  const ano = Number(mesRef.slice(0, 4));
  const mes = Number(mesRef.slice(5, 7));
  return montar(ano, mes, Math.min(diaFechamento, ultimoDiaDoMes(ano, mes)));
}

/**
 * Data de vencimento da fatura de um mês.
 *
 * Quando o dia de vencimento é MENOR ou igual ao de fechamento, o vencimento
 * cai no mês seguinte — fecha dia 25 e vence dia 5 é um ciclo comum.
 */
export function dataDeVencimento(mesRef, diaFechamento, diaVencimento) {
  const mesVenc = diaVencimento > diaFechamento ? mesRef : somarMesesNoMes(mesRef, 1);
  const ano = Number(mesVenc.slice(0, 4));
  const mes = Number(mesVenc.slice(5, 7));
  return montar(ano, mes, Math.min(diaVencimento, ultimoDiaDoMes(ano, mes)));
}

/**
 * Em qual fatura cai uma compra.
 *
 * Compra ATÉ o dia de fechamento entra na fatura do próprio mês; DEPOIS dele,
 * na do mês seguinte. É o exemplo literal da regra 6.4: compra em 28/01, com
 * fechamento dia 20, cai na fatura de fevereiro.
 */
export function faturaDaCompra(dataCompra, diaFechamento) {
  exigirDataISO(dataCompra);
  const mes = mesDe(dataCompra);
  const fechamento = dataDeFechamento(mes, diaFechamento);
  return comparar(dataCompra, fechamento) <= 0 ? mes : somarMesesNoMes(mes, 1);
}

/**
 * Status derivado do calendário, e SÓ dele.
 *
 * A fatura corrente é, por definição, aquela em que cairia uma compra feita
 * hoje. Anteriores estão fechadas; posteriores são projeção. `paga` é a única
 * que não vem do calendário — vem de ter pagamento registrado que cobre o
 * total, e por isso entra como parâmetro.
 */
export function statusDeFatura(mesRef, diaFechamento, { hoje = hojeISO(), quitada = false } = {}) {
  if (quitada) return 'paga';
  const corrente = faturaDaCompra(hoje, diaFechamento);
  const c = comparar(`${mesRef}-01`, `${corrente}-01`);
  if (c > 0) return 'futura_projetada';
  if (c < 0) return 'fechada';
  return 'aberta';
}

export function temTabela(db, nome) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(nome);
}

function exigirCartao(db, contaId) {
  const conta = db.prepare('SELECT * FROM contas WHERE conta_id = ?').get(Number(contaId));
  if (!conta) throw new ErroDeDominio('conta não encontrada', { campo: 'conta_id' });
  if (conta.tipo !== 'cartao_credito') {
    throw new ErroDeDominio(`"${conta.nome}" não é cartão de crédito; só cartão tem fatura`, { campo: 'conta_id' });
  }
  return conta;
}

// ---------------------------------------------------------------------------
// Ciclo da fatura
// ---------------------------------------------------------------------------

/** Cria a fatura do mês se ainda não existir. Idempotente. */
export function garantirFatura(db, contaId, mesRef, { fonte = 'derivada', hoje = hojeISO() } = {}) {
  const conta = exigirCartao(db, contaId);
  exigirMesISO(mesRef);

  const existente = db.prepare('SELECT * FROM faturas WHERE conta_id = ? AND mes_referencia = ?')
    .get(conta.conta_id, mesRef);
  if (existente) return existente;

  const agora = new Date().toISOString();
  const r = db.prepare(
    `INSERT INTO faturas (conta_id, mes_referencia, data_fechamento, data_vencimento, status, fonte, criado_em, atualizado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    conta.conta_id, mesRef,
    dataDeFechamento(mesRef, conta.dia_fechamento),
    dataDeVencimento(mesRef, conta.dia_fechamento, conta.dia_vencimento),
    statusDeFatura(mesRef, conta.dia_fechamento, { hoje }),
    fonte, agora, agora,
  );

  return db.prepare('SELECT * FROM faturas WHERE fatura_id = ?').get(Number(r.lastInsertRowid));
}

/**
 * Reavalia o status de todas as faturas de um cartão.
 *
 * Existe porque o status envelhece sozinho: a fatura "aberta" de janeiro vira
 * "fechada" em fevereiro sem que nada no app tenha sido tocado. É chamada na
 * leitura (`listar`), não por job — o app só roda quando está aberto.
 */
export function atualizarStatus(db, contaId, { hoje = hojeISO() } = {}) {
  const conta = exigirCartao(db, contaId);
  const faturas = db.prepare('SELECT * FROM v_faturas WHERE conta_id = ?').all(conta.conta_id);

  let alteradas = 0;
  for (const f of faturas) {
    const quitada = f.pagamento_transacao_id !== null
      && f.total_pago_centavos >= Math.abs(f.total_centavos);
    const novo = statusDeFatura(f.mes_referencia, conta.dia_fechamento, { hoje, quitada });
    if (novo === f.status) continue;
    db.prepare('UPDATE faturas SET status = ?, atualizado_em = ? WHERE fatura_id = ?')
      .run(novo, new Date().toISOString(), f.fatura_id);
    alteradas += 1;
  }
  return { alteradas };
}

/**
 * Vincula todas as compras soltas de um cartão às suas faturas, e define a
 * `data_caixa` de cada uma como o vencimento da fatura em que caiu (regra 6.4).
 *
 * Idempotente: rodar de novo não muda nada que já esteja certo.
 */
export function vincularCompras(db, contaId, { hoje = hojeISO() } = {}) {
  const conta = exigirCartao(db, contaId);

  return transacao(db, () => {
    const compras = db
      .prepare(
        `SELECT transacao_id, data, fatura_id, data_caixa FROM transacoes
          WHERE conta_id = ? AND pagamento_de_fatura_id IS NULL`,
      )
      .all(conta.conta_id);

    let vinculadas = 0;
    const mesesTocados = new Set();

    for (const t of compras) {
      const mesRef = faturaDaCompra(t.data, conta.dia_fechamento);
      const fatura = garantirFatura(db, conta.conta_id, mesRef, { hoje });
      mesesTocados.add(mesRef);
      if (t.fatura_id === fatura.fatura_id && t.data_caixa === fatura.data_vencimento) continue;
      db.prepare('UPDATE transacoes SET fatura_id = ?, data_caixa = ?, atualizado_em = ? WHERE transacao_id = ?')
        .run(fatura.fatura_id, fatura.data_vencimento, new Date().toISOString(), t.transacao_id);
      vinculadas += 1;
    }

    return { vinculadas, meses: [...mesesTocados].sort() };
  });
}

export function listar(db, { contaId = null, limite = 36, hoje = hojeISO() } = {}) {
  if (contaId) atualizarStatus(db, contaId, { hoje });
  else for (const c of db.prepare("SELECT conta_id FROM contas WHERE tipo = 'cartao_credito'").all()) {
    atualizarStatus(db, c.conta_id, { hoje });
  }

  const cond = contaId ? 'WHERE conta_id = ?' : '';
  const params = contaId ? [Number(contaId), limite] : [limite];
  return db.prepare(`SELECT * FROM v_faturas ${cond} ORDER BY mes_referencia DESC LIMIT ?`).all(...params);
}

/**
 * Fatura com os lançamentos e a decomposição por parcelamento — é o que a tela
 * de drill-down promete ("qual parcela de qual parcelamento compõe a fatura").
 */
export function porId(db, id) {
  const f = db.prepare('SELECT * FROM v_faturas WHERE fatura_id = ?').get(Number(id));
  if (!f) return null;

  const lancamentos = db
    .prepare('SELECT * FROM v_transacoes WHERE fatura_id = ? ORDER BY data, transacao_id')
    .all(f.fatura_id);

  const parcelas = db
    .prepare(
      `SELECT t.transacao_id, t.data, t.valor_centavos, t.parcela_numero, t.parcela_total,
              p.parcelamento_id, p.descricao AS compra, p.valor_total_centavos, p.numero_parcelas
         FROM transacoes t
         JOIN parcelamentos p ON p.parcelamento_id = t.parcelamento_id
        WHERE t.fatura_id = ?
        ORDER BY t.data, t.transacao_id`,
    )
    .all(f.fatura_id);

  const pagamento = f.pagamento_transacao_id
    ? db.prepare('SELECT * FROM v_transacoes WHERE transacao_id = ?').get(f.pagamento_transacao_id)
    : null;

  return { ...f, lancamentos, parcelas, pagamento };
}

// ---------------------------------------------------------------------------
// REGRA 6.3 — pagamento de fatura
// ---------------------------------------------------------------------------

/**
 * Registra o pagamento da fatura como TRANSFERÊNCIA.
 *
 * Cria duas pernas ligadas por `transferencia_par_id`:
 *   - saída na conta de origem (o dinheiro que saiu do banco);
 *   - entrada na conta do cartão (a dívida que foi quitada).
 *
 * Ambas ficam com a categoria de sistema "Pagamento de fatura", cujo tipo é
 * `transferencia` — e `v_transacoes.conta_no_resultado` as exclui de todo
 * total de receita e despesa. É por isso que o total de despesas do mês NÃO
 * muda ao registrar o pagamento.
 *
 * Uma fatura aceita UM pagamento. Pagamento parcial ou valor errado se corrige
 * desfazendo e registrando de novo — ver ADR-0015.
 */
export function registrarPagamento(db, faturaId, {
  contaOrigemId, data, valorCentavos = null, metodo = 'boleto', hoje = hojeISO(),
}) {
  const fatura = db.prepare('SELECT * FROM v_faturas WHERE fatura_id = ?').get(Number(faturaId));
  if (!fatura) throw new ErroDeDominio('fatura não encontrada', { status: 404 });
  if (fatura.pagamento_transacao_id) {
    throw new ErroDeDominio(
      'esta fatura já tem pagamento registrado. Desfaça o pagamento antes de registrar outro.',
      { status: 409 },
    );
  }
  if (fatura.total_centavos === 0) {
    throw new ErroDeDominio('esta fatura não tem lançamento nenhum; não há o que pagar', { status: 409 });
  }

  const origem = db.prepare('SELECT * FROM contas WHERE conta_id = ?').get(Number(contaOrigemId));
  if (!origem) throw new ErroDeDominio('conta de origem não encontrada', { campo: 'conta_origem_id' });
  if (origem.conta_id === fatura.conta_id) {
    throw new ErroDeDominio('a conta de origem não pode ser o próprio cartão', { campo: 'conta_origem_id' });
  }
  if (origem.tipo === 'cartao_credito') {
    throw new ErroDeDominio('fatura de cartão não se paga com outro cartão', { campo: 'conta_origem_id' });
  }

  const dataPagamento = exigirDataISO(data ?? fatura.data_vencimento, 'data do pagamento');

  // O total da fatura é negativo (são despesas). O pagamento é o módulo dele.
  const total = Math.abs(fatura.total_centavos);
  const valor = valorCentavos !== null && valorCentavos !== undefined ? Math.abs(valorCentavos) : total;
  if (!ehCentavosValidos(valor) || valor === 0) {
    throw new ErroDeDominio('valor do pagamento precisa ser centavos inteiros diferentes de zero', { campo: 'valor_centavos' });
  }

  const catPagamento = idDeSistema(db, 'categoria_pagamento_fatura_id');
  const agora = new Date().toISOString();
  const descricao = `Pagamento da fatura ${fatura.mes_referencia} — ${fatura.conta_nome}`;

  return transacao(db, () => {
    const inserir = (contaId, valorCentavosPerna) => {
      const hash = hashDedupe({
        contaId,
        data: dataPagamento,
        valorCentavos: valorCentavosPerna,
        descricaoOriginal: descricao,
        nonce: crypto.randomUUID(),
      });
      const r = db.prepare(
        `INSERT INTO transacoes (conta_id, data, data_caixa, descricao_original, descricao, valor_centavos,
                                 categoria_id, categoria_manual, contraparte, metodo, origem, hash_dedupe,
                                 conciliado, observacao, pagamento_de_fatura_id, criado_em, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, '', ?, 'manual', ?, 0, '', ?, ?, ?)`,
      ).run(contaId, dataPagamento, dataPagamento, descricao, descricao, valorCentavosPerna,
        catPagamento, metodo, hash, fatura.fatura_id, agora, agora);
      return Number(r.lastInsertRowid);
    };

    const idSaida = inserir(origem.conta_id, -valor);   // sai da conta corrente
    const idEntrada = inserir(fatura.conta_id, valor);  // quita a dívida no cartão

    db.prepare('UPDATE transacoes SET transferencia_par_id = ? WHERE transacao_id = ?').run(idEntrada, idSaida);
    db.prepare('UPDATE transacoes SET transferencia_par_id = ? WHERE transacao_id = ?').run(idSaida, idEntrada);

    const conta = db.prepare('SELECT dia_fechamento FROM contas WHERE conta_id = ?').get(fatura.conta_id);
    const status = statusDeFatura(fatura.mes_referencia, conta.dia_fechamento, { hoje, quitada: valor >= total });

    db.prepare(
      `UPDATE faturas SET pagamento_transacao_id = ?, total_pago_centavos = ?, status = ?, atualizado_em = ?
        WHERE fatura_id = ?`,
    ).run(idSaida, valor, status, agora, fatura.fatura_id);

    registrar(db, {
      entidade: 'fatura',
      entidadeId: fatura.fatura_id,
      acao: 'atualizar',
      depois: { pagamento: { data: dataPagamento, valor_centavos: valor, conta_origem: origem.nome }, status },
      contexto: 'registro de pagamento de fatura (regra 6.3)',
    });

    return {
      fatura_id: fatura.fatura_id,
      status,
      pago_centavos: valor,
      total_centavos: fatura.total_centavos,
      // Positivo: paguei a mais. Negativo: falta pagar.
      diferenca_centavos: valor - total,
      transacao_saida_id: idSaida,
      transacao_entrada_id: idEntrada,
    };
  });
}

export function desfazerPagamento(db, faturaId, { hoje = hojeISO() } = {}) {
  const fatura = db.prepare('SELECT * FROM faturas WHERE fatura_id = ?').get(Number(faturaId));
  if (!fatura) throw new ErroDeDominio('fatura não encontrada', { status: 404 });
  if (!fatura.pagamento_transacao_id) {
    throw new ErroDeDominio('esta fatura não tem pagamento registrado', { status: 409 });
  }

  const conta = db.prepare('SELECT dia_fechamento FROM contas WHERE conta_id = ?').get(fatura.conta_id);

  return transacao(db, () => {
    const saida = db.prepare('SELECT * FROM transacoes WHERE transacao_id = ?').get(fatura.pagamento_transacao_id);
    const ids = [saida?.transacao_id, saida?.transferencia_par_id].filter(Boolean);

    // A fatura precisa soltar o ponteiro ANTES do DELETE: `pagamento_transacao_id`
    // é RESTRICT, e o SQLite recusaria a remoção com a referência de pé.
    db.prepare('UPDATE faturas SET pagamento_transacao_id = NULL, total_pago_centavos = 0, status = ?, atualizado_em = ? WHERE fatura_id = ?')
      .run(statusDeFatura(fatura.mes_referencia, conta.dia_fechamento, { hoje }), new Date().toISOString(), fatura.fatura_id);

    for (const id of ids) db.prepare('UPDATE transacoes SET transferencia_par_id = NULL WHERE transacao_id = ?').run(id);
    for (const id of ids) db.prepare('DELETE FROM transacoes WHERE transacao_id = ?').run(id);

    registrar(db, {
      entidade: 'fatura',
      entidadeId: fatura.fatura_id,
      acao: 'atualizar',
      antes: { pagamento_transacao_id: fatura.pagamento_transacao_id, total_pago_centavos: fatura.total_pago_centavos },
      contexto: 'pagamento de fatura desfeito',
    });
    return { fatura_id: fatura.fatura_id, removidas: ids.length };
  });
}

// ---------------------------------------------------------------------------
// Projeção (secao 7.4)
// ---------------------------------------------------------------------------

/**
 * Fatura PROJETADA dos próximos meses.
 *
 * Combina, em ordem de certeza:
 *   1. o que já está lançado e já aconteceu  — `realizado`, certeza total;
 *   2. parcelas futuras já cadastradas       — `agendado`, certeza alta;
 *   3. cobranças projetadas de assinaturas   — `estimado`, certeza média.
 *
 * As três somas são DISJUNTAS de propósito. A versão anterior somava
 * `realizada.total_centavos + parcelas`, e como as parcelas futuras já estão
 * vinculadas à fatura pelo `fatura_id`, cada uma entrava duas vezes.
 *
 * O resultado é sempre marcado como projeção e nunca se mistura com realizado.
 */
export function projetar(db, contaId, { meses = 12, hoje = hojeISO() } = {}) {
  const conta = exigirCartao(db, contaId);
  const mesCorrente = faturaDaCompra(hoje, conta.dia_fechamento);

  const temAssinaturas = temTabela(db, 'assinaturas');
  const projecoes = [];

  for (let i = 0; i < meses; i++) {
    const mesRef = somarMesesNoMes(mesCorrente, i);
    const fatura = db.prepare('SELECT * FROM v_faturas WHERE conta_id = ? AND mes_referencia = ?')
      .get(conta.conta_id, mesRef);

    // 1 e 2 saem do MESMO conjunto (lançamentos vinculados à fatura), partidos
    // pela data de competência. Assim nada é contado duas vezes.
    const lancados = fatura
      ? db.prepare(
        `SELECT ifnull(sum(CASE WHEN data <= ? THEN valor_centavos END), 0) AS realizado,
                ifnull(sum(CASE WHEN data >  ? THEN valor_centavos END), 0) AS agendado
           FROM transacoes WHERE fatura_id = ?`,
      ).get(hoje, hoje, fatura.fatura_id)
      : { realizado: 0, agendado: 0 };

    const parcelas = fatura
      ? db.prepare(
        `SELECT t.valor_centavos, t.parcela_numero, t.parcela_total, t.data,
                p.descricao AS compra, p.parcelamento_id
           FROM transacoes t
           JOIN parcelamentos p ON p.parcelamento_id = t.parcelamento_id
          WHERE t.fatura_id = ?
          ORDER BY t.data`,
      ).all(fatura.fatura_id)
      : [];

    // `assinaturas` nasce na Fase 4. Bancos anteriores a ela existem (um
    // backup restaurado, por exemplo), e a ausência da tabela é um caso
    // normal, não um erro.
    //
    // A cobrança JÁ observada não é projetada de novo: ela já está lançada e
    // entrou em `realizado`. Projetá-la outra vez repetiria a duplicação que o
    // ADR-0015 corrigiu.
    const assinaturas = temAssinaturas
      ? db.prepare(
        `SELECT assinatura_id, nome, valor_centavos, periodicidade, dia_cobranca, data_inicio, data_fim
           FROM assinaturas
          WHERE conta_id = ? AND ativa = 1`,
      ).all(conta.conta_id)
        .map((a) => {
          const vezes = cobrancasNoMes(a, mesRef);
          const observadas = db
            .prepare('SELECT count(*) AS n FROM transacoes WHERE assinatura_id = ? AND substr(data, 1, 7) = ?')
            .get(a.assinatura_id, mesRef).n;
          return { ...a, vezes: Math.max(0, vezes - observadas) };
        })
        .filter((a) => a.vezes > 0)
      : [];

    const estimado = -assinaturas.reduce((s, a) => s + Math.abs(a.valor_centavos) * a.vezes, 0);
    const total = lancados.realizado + lancados.agendado + estimado;

    projecoes.push({
      mes_referencia: mesRef,
      data_fechamento: dataDeFechamento(mesRef, conta.dia_fechamento),
      data_vencimento: dataDeVencimento(mesRef, conta.dia_fechamento, conta.dia_vencimento),
      fatura_id: fatura?.fatura_id ?? null,
      status: fatura?.status ?? 'futura_projetada',
      // Só é "realizado puro" a fatura que já fechou e não tem nada estimado.
      projetada: i > 0 || lancados.agendado !== 0 || estimado !== 0,
      realizado_centavos: lancados.realizado,
      agendado_centavos: lancados.agendado,
      estimado_centavos: estimado,
      total_previsto_centavos: total,
      // `vazio` existe para não rotular de "realizado" um mês futuro em que
      // nada foi lançado. Tecnicamente ele realizou zero; na tela, "realizado"
      // ao lado de R$ 0,00 num mês que ainda nem começou lê como afirmação.
      confianca: total === 0 && lancados.realizado === 0 ? 'vazio'
        : estimado !== 0 ? 'media'
          : lancados.agendado !== 0 ? 'alta' : 'realizado',
      componentes: {
        parcelas: parcelas.map((p) => ({
          parcelamento_id: p.parcelamento_id,
          descricao: p.compra,
          parcela: `${p.parcela_numero}/${p.parcela_total}`,
          data: p.data,
          valor_centavos: p.valor_centavos,
        })),
        assinaturas: assinaturas.map((a) => ({
          nome: a.nome,
          vezes: a.vezes,
          valor_centavos: -Math.abs(a.valor_centavos) * a.vezes,
        })),
      },
    });
  }

  return {
    conta: {
      conta_id: conta.conta_id,
      nome: conta.nome,
      dia_fechamento: conta.dia_fechamento,
      dia_vencimento: conta.dia_vencimento,
      limite_total_centavos: conta.limite_total_centavos,
    },
    mes_corrente: mesCorrente,
    projecoes,
  };
}

// `cobraNoMes` e `cobrancasNoMes` vivem em `assinaturas.mjs`: recorrência é
// assunto daquele módulo. Este importa em vez de copiar — duas implementações
// da mesma regra é a receita para elas divergirem.
