/**
 * reconciliacao.mjs — REGRA 6.10.
 *
 * Eu informo o saldo que li no extrato, numa data. O app compara com o saldo
 * que ele calcula e, se divergir, mostra o delta e os candidatos.
 *
 * Duas decisões que valem a leitura (ADR-0016):
 *
 *  1. O saldo é calculado sobre `data`, não sobre `data_caixa`. O extrato de
 *     uma conta corrente lista o lançamento na data em que ele bateu na conta,
 *     e para conta corrente `data_caixa` é nulo — as duas coincidem. Para
 *     cartão elas NÃO coincidem, e é por isso que cartão reconcilia por
 *     fatura, não por saldo: `analisar` recusa cartão explicitamente.
 *
 *  2. O app NUNCA conserta a divergência sozinho. Ele mostra o delta, lista o
 *     que pode explicá-lo, e espera. O ajuste, quando eu peço, é um lançamento
 *     de verdade, categorizado como "Ajuste", visível em qualquer relatório —
 *     nunca uma correção invisível de saldo.
 */
import { transacao } from '../core/db.mjs';
import { exigirDataISO, hojeISO, somarDias } from '../core/datas.mjs';
import { ehCentavosValidos } from '../core/money.mjs';
import { registrar } from './auditoria.mjs';
import { ErroDeDominio, limitarTexto } from './contas.mjs';
import { idDeSistema } from './categorias.mjs';
import { hashDedupe } from '../importadores/dedupe.mjs';
import crypto from 'node:crypto';

export const MODOS = ['conciliar', 'ajustar', 'ignorar'];

/** Janela padrão de busca de candidatos, em dias antes da data de corte. */
const JANELA_DIAS = 45;

function exigirConta(db, contaId) {
  const conta = db.prepare('SELECT * FROM contas WHERE conta_id = ?').get(Number(contaId));
  if (!conta) throw new ErroDeDominio('conta não encontrada', { campo: 'conta_id' });
  return conta;
}

/**
 * Saldo do app na data de corte: saldo inicial + tudo que foi lançado até ela.
 *
 * Regra 6.9: sai direto de `transacoes`, nunca de outro total. É a mesma
 * fórmula de `v_saldos`, com um recorte de data a mais.
 */
export function saldoCalculado(db, contaId, data) {
  const conta = exigirConta(db, contaId);
  exigirDataISO(data, 'data de corte');
  const soma = db
    .prepare('SELECT ifnull(sum(valor_centavos), 0) AS s FROM transacoes WHERE conta_id = ? AND data <= ?')
    .get(conta.conta_id, data).s;
  return conta.saldo_inicial_centavos + soma;
}

/**
 * Lançamentos que podem explicar o delta.
 *
 * Só entram os NÃO conciliados: um lançamento já conferido contra o extrato
 * não é suspeito. `explica_sozinho` marca aquele cujo valor, sozinho, fecha a
 * diferença — se ele for um engano, removê-lo zera o delta.
 */
export function candidatos(db, contaId, data, delta, { janelaDias = JANELA_DIAS, limite = 50 } = {}) {
  const inicio = somarDias(data, -janelaDias);
  const linhas = db
    .prepare(
      `SELECT * FROM v_transacoes
        WHERE conta_id = ? AND conciliado = 0 AND data <= ? AND data >= ?
        ORDER BY abs(abs(valor_centavos) - ?), data DESC
        LIMIT ?`,
    )
    .all(Number(contaId), data, inicio, Math.abs(delta), limite);

  return linhas.map((t) => ({
    ...t,
    // O saldo do app está baixo demais em `delta`. Um lançamento de -delta que
    // não deveria existir explica exatamente isso.
    explica_sozinho: delta !== 0 && t.valor_centavos === -delta,
  }));
}

/**
 * Compara sem gravar nada. É o que a tela chama enquanto eu digito o saldo.
 */
export function analisar(db, { contaId, data, saldoInformadoCentavos, janelaDias = JANELA_DIAS }) {
  const conta = exigirConta(db, contaId);
  if (conta.tipo === 'cartao_credito') {
    throw new ErroDeDominio(
      `"${conta.nome}" é cartão de crédito: cartão se confere pela fatura, não por saldo em data. `
      + 'Abra a fatura do mês e compare o total.',
      { campo: 'conta_id' },
    );
  }
  const corte = exigirDataISO(data, 'data do saldo');
  if (!ehCentavosValidos(saldoInformadoCentavos)) {
    throw new ErroDeDominio('saldo informado precisa ser centavos inteiros', { campo: 'saldo_informado_centavos' });
  }

  const calculado = saldoCalculado(db, conta.conta_id, corte);
  const delta = saldoInformadoCentavos - calculado;

  const naoConciliadas = db
    .prepare('SELECT count(*) AS n FROM transacoes WHERE conta_id = ? AND conciliado = 0 AND data <= ?')
    .get(conta.conta_id, corte).n;

  return {
    conta_id: conta.conta_id,
    conta_nome: conta.nome,
    data: corte,
    saldo_informado_centavos: saldoInformadoCentavos,
    saldo_calculado_centavos: calculado,
    delta_centavos: delta,
    confere: delta === 0,
    qtd_nao_conciliadas: naoConciliadas,
    candidatos: delta === 0 ? [] : candidatos(db, conta.conta_id, corte, delta, { janelaDias }),
  };
}

/**
 * Grava a conferência. Quando bate exatamente, marca como resolvida e concilia
 * tudo até a data — é esse o ganho: um prefixo do extrato em que eu confio.
 */
export function conferir(db, { contaId, data, saldoInformadoCentavos, observacao = '', conciliarSeBater = true }) {
  const analise = analisar(db, { contaId, data, saldoInformadoCentavos });
  const agora = new Date().toISOString();

  return transacao(db, () => {
    let conciliadas = 0;
    if (analise.confere && conciliarSeBater) conciliadas = conciliarAte(db, contaId, data).conciliadas;

    const r = db.prepare(
      `INSERT INTO reconciliacoes (conta_id, data, saldo_informado_centavos, saldo_calculado_centavos,
                                   delta_centavos, resolvida, observacao, criado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      analise.conta_id, analise.data, analise.saldo_informado_centavos, analise.saldo_calculado_centavos,
      analise.delta_centavos, analise.confere ? 1 : 0,
      limitarTexto(String(observacao), 'observacao', { rotulo: 'observação' }), agora,
    );

    registrar(db, {
      entidade: 'reconciliacao',
      entidadeId: Number(r.lastInsertRowid),
      acao: 'conciliar',
      depois: {
        data: analise.data,
        informado: analise.saldo_informado_centavos,
        calculado: analise.saldo_calculado_centavos,
        delta: analise.delta_centavos,
        conciliadas,
      },
      contexto: analise.confere ? 'saldo confere' : 'saldo diverge — aguardando resolução',
    });

    return { ...analise, reconciliacao_id: Number(r.lastInsertRowid), conciliadas };
  });
}

/** Marca como conferido tudo o que já entrou até a data. */
export function conciliarAte(db, contaId, data) {
  const conta = exigirConta(db, contaId);
  const corte = exigirDataISO(data, 'data de corte');
  const r = db
    .prepare('UPDATE transacoes SET conciliado = 1, atualizado_em = ? WHERE conta_id = ? AND data <= ? AND conciliado = 0')
    .run(new Date().toISOString(), conta.conta_id, corte);
  return { conciliadas: Number(r.changes) };
}

/**
 * Fecha uma reconciliação divergente, de um dos três jeitos:
 *
 *   `conciliar` — os lançamentos apontados estavam certos; marque-os e siga.
 *                 Só é aceito se o delta for zero, senão seria varrer para
 *                 debaixo do tapete.
 *   `ajustar`   — lançamento de ajuste do valor exato do delta, com a
 *                 categoria de sistema "Ajuste". Fica visível para sempre.
 *   `ignorar`   — eu decidi que a diferença não importa agora. O delta fica
 *                 registrado; nada é criado nem alterado.
 */
export function resolver(db, id, { modo, transacaoIds = [], observacao = '', hoje = hojeISO() }) {
  const rec = db.prepare('SELECT * FROM reconciliacoes WHERE reconciliacao_id = ?').get(Number(id));
  if (!rec) throw new ErroDeDominio('reconciliação não encontrada', { status: 404 });
  if (rec.resolvida === 1) throw new ErroDeDominio('esta reconciliação já foi resolvida', { status: 409 });
  if (!MODOS.includes(modo)) throw new ErroDeDominio(`modo inválido; use um de: ${MODOS.join(', ')}`, { campo: 'modo' });

  const agora = new Date().toISOString();

  return transacao(db, () => {
    let ajusteId = null;
    let conciliadas = 0;

    if (modo === 'conciliar') {
      const ids = transacaoIds.map(Number).filter(Number.isInteger);
      if (ids.length === 0) throw new ErroDeDominio('selecione ao menos um lançamento para conciliar', { campo: 'transacao_ids' });
      for (const tid of ids) {
        const r = db
          .prepare('UPDATE transacoes SET conciliado = 1, atualizado_em = ? WHERE transacao_id = ? AND conta_id = ?')
          .run(agora, tid, rec.conta_id);
        conciliadas += Number(r.changes);
      }
    }

    if (modo === 'ajustar') {
      if (rec.delta_centavos === 0) throw new ErroDeDominio('não há diferença para ajustar', { status: 409 });
      const descricao = `Ajuste de reconciliação — ${rec.data}`;
      const dataAjuste = exigirDataISO(rec.data, 'data do ajuste');
      const r = db.prepare(
        `INSERT INTO transacoes (conta_id, data, data_caixa, descricao_original, descricao, valor_centavos,
                                 categoria_id, categoria_manual, contraparte, metodo, origem, hash_dedupe,
                                 conciliado, observacao, criado_em, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, '', NULL, 'manual', ?, 1, ?, ?, ?)`,
      ).run(
        rec.conta_id, dataAjuste, dataAjuste, descricao, descricao, rec.delta_centavos,
        idDeSistema(db, 'categoria_ajuste_id'),
        hashDedupe({
          contaId: rec.conta_id,
          data: dataAjuste,
          valorCentavos: rec.delta_centavos,
          descricaoOriginal: descricao,
          nonce: crypto.randomUUID(),
        }),
        limitarTexto(String(observacao), 'observacao', { rotulo: 'observação' }), agora, agora,
      );
      ajusteId = Number(r.lastInsertRowid);
      conciliadas = conciliarAte(db, rec.conta_id, rec.data).conciliadas;
    }

    db.prepare(
      'UPDATE reconciliacoes SET resolvida = 1, ajuste_transacao_id = ?, observacao = ? WHERE reconciliacao_id = ?',
    ).run(ajusteId, limitarTexto(String(observacao || rec.observacao), 'observacao', { rotulo: 'observação' }), rec.reconciliacao_id);

    registrar(db, {
      entidade: 'reconciliacao',
      entidadeId: rec.reconciliacao_id,
      acao: 'conciliar',
      depois: { modo, ajuste_transacao_id: ajusteId, conciliadas, delta: rec.delta_centavos },
      contexto: `resolução por "${modo}"`,
    });

    return {
      reconciliacao_id: rec.reconciliacao_id,
      modo,
      ajuste_transacao_id: ajusteId,
      conciliadas,
      hoje,
    };
  });
}

export function listar(db, { contaId = null, limite = 50 } = {}) {
  const cond = contaId ? 'WHERE r.conta_id = ?' : '';
  const params = contaId ? [Number(contaId), limite] : [limite];
  return db
    .prepare(
      `SELECT r.*, c.nome AS conta_nome
         FROM reconciliacoes r
         JOIN contas c ON c.conta_id = r.conta_id
         ${cond}
        ORDER BY r.data DESC, r.reconciliacao_id DESC
        LIMIT ?`,
    )
    .all(...params);
}

export function porId(db, id) {
  const r = db
    .prepare(
      `SELECT r.*, c.nome AS conta_nome FROM reconciliacoes r
         JOIN contas c ON c.conta_id = r.conta_id
        WHERE r.reconciliacao_id = ?`,
    )
    .get(Number(id));
  if (!r) return null;
  return { ...r, candidatos: r.resolvida ? [] : candidatos(db, r.conta_id, r.data, r.delta_centavos) };
}
