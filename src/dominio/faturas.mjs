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
 *
 * ## ⚠️ O calendário do cartão é TODO em JavaScript, e continua sendo
 *
 * `dataDeFechamento`, `dataDeVencimento` e `faturaDaCompra` são funções puras
 * sobre texto ISO — nenhuma aritmética de data acontece dentro do SQL, nem
 * antes nem depois do Postgres. O único uso de data no SQL é COMPARAÇÃO
 * (`data <= $1`) e EXTRAÇÃO DE MÊS (`left(data, 7)`), que em ISO-8601 são
 * operações de texto exatas. Ver `core/datas.mjs`.
 */
import { transacao } from '../core/banco.mjs';
import {
  exigirDataISO, exigirMesISO, mesDe, montar, ultimoDiaDoMes,
  somarMesesNoMes, comparar, hojeISO,
} from '../core/datas.mjs';
import { ehCentavosValidos } from '../core/money.mjs';
import { registrar } from './auditoria.mjs';
import { ErroDeDominio, porId as contaPorId } from './contas.mjs';
import { idDeSistema } from './categorias.mjs';
import { hashDedupe } from '../importadores/dedupe.mjs';
import { cobrancasNoMes } from './assinaturas.mjs';
import crypto from 'node:crypto';

export const STATUS = ['aberta', 'fechada', 'paga', 'futura_projetada'];

/**
 * ⛔ A BORDA ONDE `bigint` DEIXA DE SER STRING (armadilha 52).
 *
 * O driver `pg` devolve todo `bigint` como STRING, e neste módulo isso não
 * seria um tipo esquisito na resposta — seria ARITMÉTICA ERRADA, calada:
 *
 *   · `Math.abs(f.total_centavos)` sobre `"-38000"` ainda funciona por coerção,
 *     mas `f.total_pago_centavos >= Math.abs(f.total_centavos)` compararia
 *     STRING com NÚMERO em `atualizarStatus` — e `"9" >= 38000` é `false`
 *     quando devia ser, e `true` quando não devia, dependendo do dígito;
 *   · `lancados.realizado + lancados.agendado` viraria CONCATENAÇÃO:
 *     `"-10000" + "0"` é `"-100000"`, dez vezes o valor, sem erro nenhum;
 *   · `t.fatura_id === fatura.fatura_id` em `vincularCompras` daria `false`
 *     para sempre, e o vínculo seria reescrito a cada passada — matando a
 *     idempotência que `tests/cartao.test.mjs` afirma.
 *
 * A lista é única e cobre as três formas de linha que este módulo DEVOLVE
 * (fatura, transação e parcela), porque `normalizar` só toca a coluna que a
 * linha tem. Os flags e os dias do cartão são `smallint`/`int` e já voltam como
 * NÚMERO — por isso não estão aqui, e `conciliado === 1` segue exato.
 *
 * ⚠️ `qtd_lancamentos` de `v_faturas` é `count(*)`, que é `bigint`: ele entra
 * na lista por JS porque a view não é deste módulo e não pode ganhar `::int`
 * aqui.
 */
const COLUNAS_INTEIRAS = [
  // faturas / v_faturas
  'fatura_id', 'conta_id', 'total_pago_centavos', 'pagamento_transacao_id',
  'limite_total_centavos', 'total_centavos', 'total_parcelas_centavos', 'qtd_lancamentos',
  // transacoes / v_transacoes
  'transacao_id', 'valor_centavos', 'categoria_id', 'iof_centavos',
  'transferencia_par_id', 'estorno_de_id', 'lote_importacao_id',
  'parcelamento_id', 'pagamento_de_fatura_id', 'assinatura_id',
  // parcelamentos, quando vêm no JOIN da decomposição
  'valor_total_centavos',
];

function paraInteiro(valor, coluna) {
  if (valor === null || valor === undefined) return null;
  const n = Number(valor);
  if (!Number.isSafeInteger(n)) {
    throw new ErroDeDominio(
      `${coluna} passou do inteiro seguro do JS: ${valor}`,
      { status: 500, campo: coluna },
    );
  }
  return n;
}

/** Uma linha com os `bigint` já em número. `null` passa reto. */
function normalizar(linha) {
  if (!linha) return null;
  const saida = { ...linha };
  for (const coluna of COLUNAS_INTEIRAS) {
    if (coluna in saida) saida[coluna] = paraInteiro(saida[coluna], coluna);
  }
  return saida;
}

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
  const fechamento = dataDeFechamento(mesRef, diaFechamento);
  const candidato = dataDeFechamento(mesRef, diaVencimento);
  const mesVenc = candidato > fechamento ? mesRef : somarMesesNoMes(mesRef, 1);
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

/**
 * A tabela existe no schema DESTE handle?
 *
 * ⛔ `sqlite_master` não existe em Postgres, e o substituto NÃO é
 * `current_schema()`: ele depende do `search_path` e faria esta função
 * responder pelo banco de outra pessoa (a mesma armadilha 65 de
 * `tabelasDeUsuario`). O schema vai como `$1`, nunca concatenado.
 */
export async function temTabela(db, nome) {
  const linha = await db.um(
    `select 1 from information_schema.tables
      where table_schema = $1 and table_name = $2`,
    [db.schema, nome],
  );
  return !!linha;
}

/**
 * A conta, garantida cartão de crédito.
 *
 * Reusa `contas.porId` de propósito: é lá que mora a borda de `bigint` das
 * contas, e uma segunda leitura crua aqui devolveria `conta_id` como STRING —
 * que depois seria comparado com `===` contra o `conta_id` já convertido da
 * fatura, e daria `false` para sempre.
 */
async function exigirCartao(db, contaId) {
  const conta = await contaPorId(db, Number(contaId));
  if (!conta) throw new ErroDeDominio('conta não encontrada', { campo: 'conta_id' });
  if (conta.tipo !== 'cartao_credito') {
    throw new ErroDeDominio(`"${conta.nome}" não é cartão de crédito; só cartão tem fatura`, { campo: 'conta_id' });
  }
  return conta;
}

// ---------------------------------------------------------------------------
// Ciclo da fatura
// ---------------------------------------------------------------------------

/**
 * Cria a fatura do mês se ainda não existir. Idempotente.
 *
 * `conta` entra por opção para quem JÁ leu a conta (os dois laços de vínculo
 * abaixo): sem isso, cada volta do laço repetiria a leitura da mesma conta, e
 * um parcelamento de 24x pagaria 24 leituras idênticas de rede (armadilha 59).
 */
export async function garantirFatura(db, contaId, mesRef, { fonte = 'derivada', hoje = hojeISO(), conta = null } = {}) {
  const cartao = conta ?? await exigirCartao(db, contaId);
  exigirMesISO(mesRef);

  const existente = await db.um(
    'select * from faturas where conta_id = $1 and mes_referencia = $2',
    [cartao.conta_id, mesRef],
  );
  if (existente) return normalizar(existente);

  const agora = new Date().toISOString();
  // `returning *` e não `returning fatura_id`: a linha inteira já vem na mesma
  // ida de rede, e o `select` que o SQLite exigia depois do `lastInsertRowid`
  // deixa de existir.
  const criada = await db.um(
    `insert into faturas (conta_id, mes_referencia, data_fechamento, data_vencimento, status, fonte, criado_em, atualizado_em)
     values ($1, $2, $3, $4, $5, $6, $7, $7)
     returning *`,
    [
      cartao.conta_id, mesRef,
      dataDeFechamento(mesRef, cartao.dia_fechamento),
      dataDeVencimento(mesRef, cartao.dia_fechamento, cartao.dia_vencimento),
      statusDeFatura(mesRef, cartao.dia_fechamento, { hoje }),
      fonte, agora,
    ],
  );

  return normalizar(criada);
}

/**
 * Reavalia o status de todas as faturas de um cartão.
 *
 * Existe porque o status envelhece sozinho: a fatura "aberta" de janeiro vira
 * "fechada" em fevereiro sem que nada no app tenha sido tocado. É chamada na
 * leitura (`listar`), não por job — o app só roda quando está aberto.
 *
 * ⚠️ O corpo inteiro vai numa transação só: são N leituras e até N escritas, e
 * fora dela cada uma custaria quatro idas de rede em vez de uma (armadilha 59).
 */
export async function atualizarStatus(db, contaId, { hoje = hojeISO() } = {}) {
  return transacao(db, async () => {
    const conta = await exigirCartao(db, contaId);
    const linhas = await db.todos('select * from v_faturas where conta_id = $1', [conta.conta_id]);

    let alteradas = 0;
    for (const bruta of linhas) {
      const f = normalizar(bruta);
      const quitada = f.pagamento_transacao_id !== null
        && f.total_pago_centavos >= Math.abs(f.total_centavos);
      const novo = statusDeFatura(f.mes_referencia, conta.dia_fechamento, { hoje, quitada });
      if (novo === f.status) continue;
      await db.executar(
        'update faturas set status = $1, atualizado_em = $2 where fatura_id = $3',
        [novo, new Date().toISOString(), f.fatura_id],
      );
      alteradas += 1;
    }
    return { alteradas };
  });
}

/**
 * Vincula todas as compras soltas de um cartão às suas faturas, e define a
 * `data_caixa` de cada uma como o vencimento da fatura em que caiu (regra 6.4).
 *
 * Idempotente: rodar de novo não muda nada que já esteja certo.
 */
export async function vincularCompras(db, contaId, { hoje = hojeISO() } = {}) {
  const conta = await exigirCartao(db, contaId);

  return transacao(db, async () => {
    // ⛔ A compra que veio de uma FATURA importada já sabe em que fatura está:
    // a própria fatura disse. Uma parcela 2/10 traz a data da compra original,
    // e a data levaria a parcela para a fatura da 1/10 (etapa 3).
    const compras = await db.todos(
      `select transacao_id, data, fatura_id, data_caixa from transacoes
        where conta_id = $1 and pagamento_de_fatura_id is null
          and not (fatura_id is not null and origem in ('pdf_fatura', 'csv_fatura'))`,
      [conta.conta_id],
    );

    let vinculadas = 0;
    const mesesTocados = new Set();

    // Um mês, uma `garantirFatura`. Doze compras do mesmo mês são doze voltas
    // do laço, mas UMA leitura de fatura (armadilha 59).
    const cache = new Map();
    const faturaDoMes = async (mesRef) => {
      if (!cache.has(mesRef)) cache.set(mesRef, await garantirFatura(db, conta.conta_id, mesRef, { hoje, conta }));
      return cache.get(mesRef);
    };

    for (const bruta of compras) {
      const t = normalizar(bruta);
      const mesRef = faturaDaCompra(t.data, conta.dia_fechamento);
      const fatura = await faturaDoMes(mesRef);
      mesesTocados.add(mesRef);
      if (t.fatura_id === fatura.fatura_id && t.data_caixa === fatura.data_vencimento) continue;
      await db.executar(
        'update transacoes set fatura_id = $1, data_caixa = $2, atualizado_em = $3 where transacao_id = $4',
        [fatura.fatura_id, fatura.data_vencimento, new Date().toISOString(), t.transacao_id],
      );
      vinculadas += 1;
    }

    return { vinculadas, meses: [...mesesTocados].sort() };
  });
}

export async function listar(db, { contaId = null, limite = 36, hoje = hojeISO() } = {}) {
  if (contaId) {
    await atualizarStatus(db, contaId, { hoje });
  } else {
    for (const c of await db.todos("select conta_id from contas where tipo = 'cartao_credito'")) {
      await atualizarStatus(db, c.conta_id, { hoje });
    }
  }

  // ⛔ Os placeholders são POSICIONAIS: o índice do `limit` sai de
  // `params.length`, e não de um número escrito à mão que a próxima condição
  // deslocaria em silêncio.
  const cond = contaId ? 'where conta_id = $1' : '';
  const params = contaId ? [Number(contaId), limite] : [limite];
  const linhas = await db.todos(
    `select * from v_faturas ${cond} order by mes_referencia desc limit $${params.length}`,
    params,
  );
  return linhas.map(normalizar);
}

/**
 * Fatura com os lançamentos e a decomposição por parcelamento — é o que a tela
 * de drill-down promete ("qual parcela de qual parcelamento compõe a fatura").
 */
export async function porId(db, id) {
  return transacao(db, async () => {
    const f = normalizar(await db.um('select * from v_faturas where fatura_id = $1', [Number(id)]));
    if (!f) return null;

    const lancamentos = await db.todos(
      'select * from v_transacoes where fatura_id = $1 order by data, transacao_id',
      [f.fatura_id],
    );

    const parcelas = await db.todos(
      `select t.transacao_id, t.data, t.valor_centavos, t.parcela_numero, t.parcela_total,
              p.parcelamento_id, p.descricao as compra, p.valor_total_centavos, p.numero_parcelas
         from transacoes t
         join parcelamentos p on p.parcelamento_id = t.parcelamento_id
        where t.fatura_id = $1
        order by t.data, t.transacao_id`,
      [f.fatura_id],
    );

    const pagamento = f.pagamento_transacao_id
      ? await db.um('select * from v_transacoes where transacao_id = $1', [f.pagamento_transacao_id])
      : null;

    return {
      ...f,
      lancamentos: lancamentos.map(normalizar),
      parcelas: parcelas.map(normalizar),
      pagamento: normalizar(pagamento),
    };
  });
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
export async function registrarPagamento(db, faturaId, {
  contaOrigemId, data, valorCentavos = null, metodo = 'boleto', hoje = hojeISO(),
}) {
  return transacao(db, async () => {
  await db.um("select pg_advisory_xact_lock(hashtextextended(current_schema() || ':fatura:' || $1, 0))", [String(faturaId)]);
  const fatura = normalizar(await db.um('select * from v_faturas where fatura_id = $1', [Number(faturaId)]));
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

  const origem = await contaPorId(db, Number(contaOrigemId));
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

  const catPagamento = await idDeSistema(db, 'categoria_pagamento_fatura_id');
  const agora = new Date().toISOString();
  const descricao = `Pagamento da fatura ${fatura.mes_referencia} — ${fatura.conta_nome}`;

    const inserir = async (contaId, valorCentavosPerna) => {
      const hash = hashDedupe({
        // ⛔ `hashDedupe` exige INTEIRO e recusa string. `conta_id` já veio
        // convertido de `contas.porId`/`normalizar`; o `Number` aqui é a cinta
        // que sobrevive a alguém passar a linha crua um dia.
        contaId: Number(contaId),
        data: dataPagamento,
        valorCentavos: valorCentavosPerna,
        descricaoOriginal: descricao,
        nonce: crypto.randomUUID(),
      });
      // `data`/`data_caixa`, `descricao_original`/`descricao` e
      // `criado_em`/`atualizado_em` reusam o MESMO `$n`: são o mesmo valor, e um
      // placeholder a mais é uma chance a mais de os dois divergirem.
      const r = await db.um(
        `insert into transacoes (conta_id, data, data_caixa, descricao_original, descricao, valor_centavos,
                                 categoria_id, categoria_manual, contraparte, metodo, origem, hash_dedupe,
                                 conciliado, observacao, pagamento_de_fatura_id, criado_em, atualizado_em)
         values ($1, $2, $2, $3, $3, $4, $5, 1, '', $6, 'manual', $7, 0, '', $8, $9, $9)
         returning transacao_id`,
        [contaId, dataPagamento, descricao, valorCentavosPerna, catPagamento, metodo, hash, fatura.fatura_id, agora],
      );
      return Number(r.transacao_id);
    };

    const idSaida = await inserir(origem.conta_id, -valor);   // sai da conta corrente
    const idEntrada = await inserir(fatura.conta_id, valor);  // quita a dívida no cartão

    await db.executar('update transacoes set transferencia_par_id = $1 where transacao_id = $2', [idEntrada, idSaida]);
    await db.executar('update transacoes set transferencia_par_id = $1 where transacao_id = $2', [idSaida, idEntrada]);

    const conta = await db.um('select dia_fechamento from contas where conta_id = $1', [fatura.conta_id]);
    const status = statusDeFatura(fatura.mes_referencia, conta.dia_fechamento, { hoje, quitada: valor >= total });

    await db.executar(
      `update faturas set pagamento_transacao_id = $1, total_pago_centavos = $2, status = $3, atualizado_em = $4
        where fatura_id = $5`,
      [idSaida, valor, status, agora, fatura.fatura_id],
    );

    await registrar(db, {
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

export async function desfazerPagamento(db, faturaId, { hoje = hojeISO() } = {}) {
  return transacao(db, async () => {
  await db.um("select pg_advisory_xact_lock(hashtextextended(current_schema() || ':fatura:' || $1, 0))", [String(faturaId)]);
  const fatura = normalizar(await db.um('select * from faturas where fatura_id = $1', [Number(faturaId)]));
  if (!fatura) throw new ErroDeDominio('fatura não encontrada', { status: 404 });
  if (!fatura.pagamento_transacao_id) {
    throw new ErroDeDominio('esta fatura não tem pagamento registrado', { status: 409 });
  }

  const conta = await db.um('select dia_fechamento from contas where conta_id = $1', [fatura.conta_id]);

    const saida = normalizar(await db.um('select * from transacoes where transacao_id = $1', [fatura.pagamento_transacao_id]));
    const ids = [saida?.transacao_id, saida?.transferencia_par_id].filter(Boolean);

    // A fatura precisa soltar o ponteiro ANTES do DELETE: `pagamento_transacao_id`
    // é RESTRICT, e o Postgres recusa a remoção com a referência de pé.
    await db.executar(
      `update faturas set pagamento_transacao_id = null, total_pago_centavos = 0, status = $1, atualizado_em = $2
        where fatura_id = $3`,
      [statusDeFatura(fatura.mes_referencia, conta.dia_fechamento, { hoje }), new Date().toISOString(), fatura.fatura_id],
    );

    for (const id of ids) await db.executar('update transacoes set transferencia_par_id = null where transacao_id = $1', [id]);
    for (const id of ids) await db.executar('delete from transacoes where transacao_id = $1', [id]);

    await registrar(db, {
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
 *
 * ⚠️ Tudo numa transação só, e ela é de LEITURA: doze meses × quatro consultas
 * fora dela seriam ~192 idas de rede até `sa-east-1` para uma tela (armadilha
 * 59). `transacao()` paga o `begin`/`set_config` uma vez para todas.
 */
export async function projetar(db, contaId, { meses = 12, hoje = hojeISO() } = {}) {
  return transacao(db, async () => {
    const conta = await exigirCartao(db, contaId);
    const mesCorrente = faturaDaCompra(hoje, conta.dia_fechamento);

    const temAssinaturas = await temTabela(db, 'assinaturas');
    const projecoes = [];

    for (let i = 0; i < meses; i++) {
      const mesRef = somarMesesNoMes(mesCorrente, i);
      const fatura = normalizar(await db.um(
        'select * from v_faturas where conta_id = $1 and mes_referencia = $2',
        [conta.conta_id, mesRef],
      ));

      // 1 e 2 saem do MESMO conjunto (lançamentos vinculados à fatura), partidos
      // pela data de competência. Assim nada é contado duas vezes.
      //
      // ⚠️ `sum()` de `bigint` devolve `numeric`, e `numeric` também volta como
      // STRING: o `::bigint` conserta o TIPO no banco, e o `Number()` abaixo é o
      // que impede `"-10000" + "0"` de virar `"-100000"` no JavaScript.
      const somas = fatura
        ? await db.um(
          `select coalesce(sum(case when data <= $1 then valor_centavos end), 0)::bigint as realizado,
                  coalesce(sum(case when data >  $1 then valor_centavos end), 0)::bigint as agendado
             from transacoes where fatura_id = $2`,
          [hoje, fatura.fatura_id],
        )
        : { realizado: 0, agendado: 0 };
      const lancados = {
        realizado: paraInteiro(somas.realizado, 'realizado') ?? 0,
        agendado: paraInteiro(somas.agendado, 'agendado') ?? 0,
      };

      const parcelas = fatura
        ? (await db.todos(
          `select t.valor_centavos, t.parcela_numero, t.parcela_total, t.data,
                  p.descricao as compra, p.parcelamento_id
             from transacoes t
             join parcelamentos p on p.parcelamento_id = t.parcelamento_id
            where t.fatura_id = $1
            order by t.data`,
          [fatura.fatura_id],
        )).map(normalizar)
        : [];

      // `assinaturas` nasce na Fase 4. Bancos anteriores a ela existem (um
      // backup restaurado, por exemplo), e a ausência da tabela é um caso
      // normal, não um erro.
      //
      // A cobrança JÁ observada não é projetada de novo: ela já está lançada e
      // entrou em `realizado`. Projetá-la outra vez repetiria a duplicação que o
      // ADR-0015 corrigiu.
      const assinaturas = [];
      if (temAssinaturas) {
        const ativas = await db.todos(
          `select assinatura_id, nome, valor_centavos, periodicidade, dia_cobranca, data_inicio, data_fim
             from assinaturas
            where conta_id = $1 and ativa = 1`,
          [conta.conta_id],
        );
        for (const a of ativas) {
          const vezes = cobrancasNoMes(a, mesRef);
          // `count(*)` é `bigint` e voltaria como string; `::int` o traz como
          // número, que é o que a subtração abaixo pressupõe.
          // `left(data, 7)` substitui `substr(data, 1, 7)`: o mês em ISO-8601 é
          // recorte de TEXTO, não aritmética de data.
          const linha = await db.um(
            'select count(*)::int as n from transacoes where assinatura_id = $1 and left(data, 7) = $2',
            [a.assinatura_id, mesRef],
          );
          const restantes = Math.max(0, vezes - linha.n);
          if (restantes > 0) {
            assinaturas.push({ ...a, valor_centavos: paraInteiro(a.valor_centavos, 'valor_centavos'), vezes: restantes });
          }
        }
      }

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
  });
}

// `cobraNoMes` e `cobrancasNoMes` vivem em `assinaturas.mjs`: recorrência é
// assunto daquele módulo. Este importa em vez de copiar — duas implementações
// da mesma regra é a receita para elas divergirem.
