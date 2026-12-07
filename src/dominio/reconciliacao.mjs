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
 *
 * ## ⛔ ESTE MÓDULO INTEIRO COMPARA DINHEIRO POR IDENTIDADE
 *
 * `confere: delta === 0`, `explica_sozinho: t.valor_centavos === -delta`,
 * `rec.delta_centavos === 0`. Todas as três são `bigint`, e `bigint` volta do
 * `pg` como STRING (armadilha 52): `"0" === 0` é `false`, e `"-5000" === -5000`
 * também. Sem a borda abaixo, a reconciliação que bate exatamente passaria a
 * dizer que não bate, e o candidato que explica o delta nunca seria marcado —
 * os dois em silêncio, com números de aparência correta na tela.
 *
 * ⚠️ `saldoCalculado` é o pior dos três: `conta.saldo_inicial_centavos + soma`
 * com duas strings CONCATENA — "100000" + "-5000" vira "100000-5000", que vira
 * `NaN` no primeiro `-` seguinte. Aí o delta é `NaN`, `NaN === 0` é falso, e o
 * app diz "diverge" para sempre.
 */
import { transacao } from '../core/banco.mjs';
import { exigirDataISO, hojeISO, somarDias } from '../core/datas.mjs';
import { ehCentavosValidos } from '../core/money.mjs';
import { registrar } from './auditoria.mjs';
import { ErroDeDominio, limitarTexto, porId as contaPorId } from './contas.mjs';
import { idDeSistema } from './categorias.mjs';
import { hashDedupe } from '../importadores/dedupe.mjs';
import crypto from 'node:crypto';

export const MODOS = ['conciliar', 'ajustar', 'ignorar'];

/** Janela padrão de busca de candidatos, em dias antes da data de corte. */
const JANELA_DIAS = 45;

/** As colunas `bigint` de `reconciliacoes` — todo id e todo centavo. */
const COLUNAS_RECONCILIACAO = [
  'reconciliacao_id', 'conta_id', 'ajuste_transacao_id',
  'saldo_informado_centavos', 'saldo_calculado_centavos', 'delta_centavos',
];

/**
 * As colunas `bigint` de `v_transacoes`.
 *
 * ⚠️ `conciliado`, `categoria_manual`, `parcela_numero`, `parcela_total` e
 * `conta_no_resultado` NÃO estão aqui: são `smallint`/`integer` e já voltam
 * como número. `valor_original` e `cotacao` também não — são TEXT de propósito
 * (regra 6.6), e convertê-los inventaria a precisão que a fonte não deu.
 */
const COLUNAS_TRANSACAO = [
  'transacao_id', 'conta_id', 'valor_centavos', 'categoria_id', 'iof_centavos',
  'transferencia_par_id', 'estorno_de_id', 'lote_importacao_id', 'fatura_id',
  'parcelamento_id', 'pagamento_de_fatura_id', 'assinatura_id',
];

function paraInteiro(valor, coluna) {
  if (valor === null || valor === undefined) return null;
  const n = Number(valor);
  if (!Number.isSafeInteger(n)) {
    throw new ErroDeDominio(`${coluna} passou do inteiro seguro do JS: ${valor}`, { status: 500, campo: coluna });
  }
  return n;
}

function normalizar(linha, colunas) {
  if (!linha) return null;
  const saida = { ...linha };
  for (const coluna of colunas) {
    if (coluna in saida) saida[coluna] = paraInteiro(saida[coluna], coluna);
  }
  return saida;
}

/**
 * A conta, com os `bigint` já convertidos.
 *
 * Reusa `contas.porId` em vez de repetir o `select`: a borda de conversão de
 * `contas` mora lá, e duas bordas para a mesma tabela é a receita para uma
 * delas ficar para trás quando a tabela ganhar coluna.
 */
async function exigirConta(db, contaId) {
  const conta = await contaPorId(db, Number(contaId));
  if (!conta) throw new ErroDeDominio('conta não encontrada', { campo: 'conta_id' });
  return conta;
}

/**
 * Saldo do app na data de corte: saldo inicial + tudo que foi lançado até ela.
 *
 * Regra 6.9: sai direto de `transacoes`, nunca de outro total. É a mesma
 * fórmula de `v_saldos`, com um recorte de data a mais.
 */
export async function saldoCalculado(db, contaId, data) {
  const conta = await exigirConta(db, contaId);
  exigirDataISO(data, 'data de corte');
  // `::bigint` porque `sum(bigint)` devolve `numeric`, que é justamente o tipo
  // que a regra 1 proíbe para dinheiro — é o que as views do schema já fazem.
  const linha = await db.um(
    'select coalesce(sum(valor_centavos), 0)::bigint as s from transacoes where conta_id = $1 and data <= $2',
    [conta.conta_id, data],
  );
  return conta.saldo_inicial_centavos + paraInteiro(linha.s, 'saldo_calculado_centavos');
}

/**
 * Lançamentos que podem explicar o delta.
 *
 * Só entram os NÃO conciliados: um lançamento já conferido contra o extrato
 * não é suspeito. `explica_sozinho` marca aquele cujo valor, sozinho, fecha a
 * diferença — se ele for um engano, removê-lo zera o delta.
 */
export async function candidatos(db, contaId, data, delta, { janelaDias = JANELA_DIAS, limite = 50 } = {}) {
  const inicio = somarDias(data, -janelaDias);
  const linhas = await db.todos(
    `select * from v_transacoes
      where conta_id = $1 and conciliado = 0 and data <= $2 and data >= $3
      order by abs(abs(valor_centavos) - $4), data desc
      limit $5`,
    [Number(contaId), data, inicio, Math.abs(delta), limite],
  );

  return linhas.map((bruta) => {
    const t = normalizar(bruta, COLUNAS_TRANSACAO);
    return {
      ...t,
      // O saldo do app está baixo demais em `delta`. Um lançamento de -delta que
      // não deveria existir explica exatamente isso.
      explica_sozinho: delta !== 0 && t.valor_centavos === -delta,
    };
  });
}

/**
 * Compara sem gravar nada. É o que a tela chama enquanto eu digito o saldo.
 */
export async function analisar(db, { contaId, data, saldoInformadoCentavos, janelaDias = JANELA_DIAS }) {
  const conta = await exigirConta(db, contaId);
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

  const calculado = await saldoCalculado(db, conta.conta_id, corte);
  const delta = saldoInformadoCentavos - calculado;

  // `count(*)::int`: `count` é `bigint` e voltaria como string, e a tela usa
  // este número para decidir se mostra o aviso de "há lançamentos pendentes".
  const naoConciliadas = (await db.um(
    'select count(*)::int as n from transacoes where conta_id = $1 and conciliado = 0 and data <= $2',
    [conta.conta_id, corte],
  )).n;

  return {
    conta_id: conta.conta_id,
    conta_nome: conta.nome,
    data: corte,
    saldo_informado_centavos: saldoInformadoCentavos,
    saldo_calculado_centavos: calculado,
    delta_centavos: delta,
    confere: delta === 0,
    qtd_nao_conciliadas: naoConciliadas,
    candidatos: delta === 0 ? [] : await candidatos(db, conta.conta_id, corte, delta, { janelaDias }),
  };
}

/**
 * Grava a conferência. Quando bate exatamente, marca como resolvida e concilia
 * tudo até a data — é esse o ganho: um prefixo do extrato em que eu confio.
 */
export async function conferir(db, { contaId, data, saldoInformadoCentavos, observacao = '', conciliarSeBater = true }) {
  return transacaoDeConferencia(db, async () => {
    await travarExtrato(db);
    const analise = await analisar(db, { contaId, data, saldoInformadoCentavos });
    const agora = new Date().toISOString();
    let conciliadas = 0;
    if (analise.confere && conciliarSeBater) conciliadas = (await conciliarAte(db, contaId, data)).conciliadas;

    // ⛔ `um()` com `returning`, e não `executar()`: em Postgres não existe
    // `lastInsertRowid` (armadilha 55), e um insert que perdesse o `returning`
    // na conversão devolveria `rows: []` sem erro nenhum — o `um()` devolve
    // `null` e a linha seguinte estoura, que é o que se quer.
    const r = await db.um(
      `insert into reconciliacoes (conta_id, data, saldo_informado_centavos, saldo_calculado_centavos,
                                   delta_centavos, resolvida, observacao, criado_em)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       returning reconciliacao_id`,
      [
        analise.conta_id, analise.data, analise.saldo_informado_centavos, analise.saldo_calculado_centavos,
        analise.delta_centavos, analise.confere ? 1 : 0,
        limitarTexto(String(observacao), 'observacao', { rotulo: 'observação' }), agora,
      ],
    );
    const reconciliacaoId = Number(r.reconciliacao_id);

    await registrar(db, {
      entidade: 'reconciliacao',
      entidadeId: reconciliacaoId,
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

    return { ...analise, reconciliacao_id: reconciliacaoId, conciliadas };
  });
}

async function transacaoDeConferencia(db, fn) {
  try {
    return await transacao(db, async (b) => {
      await b.executar("set local lock_timeout = '5s'");
      return fn(b);
    });
  } catch (e) {
    if (e.code === '55P03') throw new ErroDeDominio('o extrato está sendo alterado; tente conferir novamente em instantes', { status: 503 });
    throw e;
  }
}

async function travarExtrato(db) {
  // Reconciliação é uma conferência explícita do extrato. O lock do schema do
  // titular impede inserts/edições/exclusões entre a soma e sua confirmação,
  // incluindo lançamentos que ainda não existiam na análise (phantoms).
  await db.executar('lock table transacoes in share row exclusive mode');
}

/** Marca como conferido tudo o que já entrou até a data. */
export async function conciliarAte(db, contaId, data) {
  const conta = await exigirConta(db, contaId);
  const corte = exigirDataISO(data, 'data de corte');
  // `.linhas` é o `rowCount` do `pg`, que substitui o `.changes` do SQLite
  // (armadilha 56).
  const r = await db.executar(
    'update transacoes set conciliado = 1, atualizado_em = $1 where conta_id = $2 and data <= $3 and conciliado = 0',
    [new Date().toISOString(), conta.conta_id, corte],
  );
  return { conciliadas: r.linhas };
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
export async function resolver(db, id, { modo, transacaoIds = [], observacao = '', hoje = hojeISO() }) {
  if (!MODOS.includes(modo)) throw new ErroDeDominio(`modo inválido; use um de: ${MODOS.join(', ')}`, { campo: 'modo' });
  return transacaoDeConferencia(db, async () => {
    const rec = normalizar(
      await db.um('select * from reconciliacoes where reconciliacao_id = $1 for update', [Number(id)]),
      COLUNAS_RECONCILIACAO,
    );
    if (!rec) throw new ErroDeDominio('reconciliação não encontrada', { status: 404 });
    // `resolvida` é `smallint` e volta como NÚMERO: o `=== 1` está certo assim.
    if (rec.resolvida === 1) throw new ErroDeDominio('esta reconciliação já foi resolvida', { status: 409 });
    const agora = new Date().toISOString();
    let analise = rec;
    if (modo !== 'ignorar') {
      await travarExtrato(db);
      analise = await analisar(db, { contaId: rec.conta_id, data: rec.data, saldoInformadoCentavos: rec.saldo_informado_centavos });
    }
    let ajusteId = null;
    let conciliadas = 0;

    if (modo === 'conciliar') {
      if (analise.delta_centavos !== 0) {
        throw new ErroDeDominio('o saldo ainda diverge do extrato; revise os lançamentos antes de conciliar', { status: 409 });
      }
      const ids = transacaoIds.map(Number).filter(Number.isInteger);
      if (ids.length === 0) throw new ErroDeDominio('selecione ao menos um lançamento para conciliar', { campo: 'transacao_ids' });
      // O laço escreve N linhas e já está dentro de `transacao()` (armadilha 59).
      for (const tid of ids) {
        const r = await db.executar(
          'update transacoes set conciliado = 1, atualizado_em = $1 where transacao_id = $2 and conta_id = $3',
          [agora, tid, rec.conta_id],
        );
        conciliadas += r.linhas;
      }
    }

    if (modo === 'ajustar') {
      if (analise.delta_centavos === 0) throw new ErroDeDominio('não há diferença para ajustar', { status: 409 });
      const descricao = `Ajuste de reconciliação — ${rec.data}`;
      const dataAjuste = exigirDataISO(rec.data, 'data do ajuste');
      const r = await db.um(
        `insert into transacoes (conta_id, data, data_caixa, descricao_original, descricao, valor_centavos,
                                 categoria_id, categoria_manual, contraparte, metodo, origem, hash_dedupe,
                                 conciliado, observacao, criado_em, atualizado_em)
         values ($1, $2, $2, $3, $3, $4, $5, 1, '', null, 'manual', $6, 1, $7, $8, $8)
         returning transacao_id`,
        [
          rec.conta_id, dataAjuste, descricao, analise.delta_centavos,
          await idDeSistema(db, 'categoria_ajuste_id'),
          hashDedupe({
            contaId: rec.conta_id,
            data: dataAjuste,
            valorCentavos: analise.delta_centavos,
            descricaoOriginal: descricao,
            nonce: crypto.randomUUID(),
          }),
          limitarTexto(String(observacao), 'observacao', { rotulo: 'observação' }), agora,
        ],
      );
      ajusteId = Number(r.transacao_id);
      conciliadas = (await conciliarAte(db, rec.conta_id, rec.data)).conciliadas;
    }

    await db.executar(
      `update reconciliacoes set resolvida = 1, ajuste_transacao_id = $1, observacao = $2,
         saldo_calculado_centavos = $4, delta_centavos = $5 where reconciliacao_id = $3`,
      [ajusteId, limitarTexto(String(observacao || rec.observacao), 'observacao', { rotulo: 'observação' }),
        rec.reconciliacao_id, analise.saldo_calculado_centavos, analise.delta_centavos],
    );

    await registrar(db, {
      entidade: 'reconciliacao',
      entidadeId: rec.reconciliacao_id,
      acao: 'conciliar',
      antes: { calculado: rec.saldo_calculado_centavos, delta: rec.delta_centavos },
      depois: { modo, ajuste_transacao_id: ajusteId, conciliadas, delta: analise.delta_centavos },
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

export async function listar(db, { contaId = null, limite = 50 } = {}) {
  // ⛔ Os placeholders derivam do `push`, nunca de um número escrito à mão:
  // com `conta_id`, `limite` é `$2`; sem ele, é `$1`.
  const params = [];
  let cond = '';
  if (contaId) {
    params.push(Number(contaId));
    cond = `where r.conta_id = $${params.length}`;
  }
  params.push(limite);

  const linhas = await db.todos(
    `select r.*, c.nome as conta_nome
       from reconciliacoes r
       join contas c on c.conta_id = r.conta_id
       ${cond}
      order by r.data desc, r.reconciliacao_id desc
      limit $${params.length}`,
    params,
  );
  return linhas.map((l) => normalizar(l, COLUNAS_RECONCILIACAO));
}

export async function porId(db, id) {
  const r = normalizar(
    await db.um(
      `select r.*, c.nome as conta_nome from reconciliacoes r
         join contas c on c.conta_id = r.conta_id
        where r.reconciliacao_id = $1`,
      [Number(id)],
    ),
    COLUNAS_RECONCILIACAO,
  );
  if (!r) return null;
  return { ...r, candidatos: r.resolvida ? [] : await candidatos(db, r.conta_id, r.data, r.delta_centavos) };
}
