/**
 * assinaturas.mjs — cobranças recorrentes (secao 7.5).
 *
 * A regra que dá forma a este módulo:
 *
 *   A ASSINATURA PROJETA. ELA NÃO LANÇA.
 *
 * Nenhuma função aqui cria transação. A assinatura diz "espero uma cobrança de
 * R$ 39,90 no dia 15 de cada mês"; quando a cobrança de verdade aparece — pelo
 * importador ou lançada à mão — ela é VINCULADA. Todo total continua saindo de
 * `transacoes` (regra 6.9).
 *
 * Dois alertas saem desse vínculo:
 *
 *   AUMENTO — a última cobrança observada divergiu do valor esperado além da
 *             tolerância. É o reajuste silencioso de streaming.
 *   ZUMBI   — a assinatura está ativa, o ciclo esperado passou, e nenhuma
 *             cobrança apareceu. Ou eu cancelei e esqueci de desativar, ou a
 *             cobrança falhou, ou o extrato não foi importado.
 *
 * ## ⛔ `cobrancas_observadas` É `count(*)` DENTRO DA VIEW — logo, STRING
 *
 * `v_assinaturas` traz quatro colunas derivadas, e três delas são `bigint`:
 * `cobrancas_observadas` (um `count`), `ultimo_valor_centavos` e
 * `primeiro_valor_centavos`. O `pg` entrega `bigint` como STRING (armadilha 52),
 * e `alertas()` faz `a.cobrancas_observadas === 0` — que com `"0"` do lado
 * esquerdo é `false` PARA SEMPRE. O campo `nunca_observada` de todo alerta de
 * zumbi passaria a mentir, sem erro nenhum para denunciá-lo.
 *
 * `normalizar()` é a borda, num lugar só, e recusa alto acima de 2^53 em vez de
 * arredondar calado.
 *
 * ⚠️ `ativa`, `lancar_automatico`, `dia_cobranca` e `tolerancia_pct` ficam de
 * FORA da borda de propósito: são `smallint` e já voltam como número —
 * `a.ativa !== 1` continua exato, e trocá-los por booleano quebraria o contrato
 * JSON visto pelo cliente sem consertar nada (decisão 3 do cabeçalho da
 * 001-inicial.sql).
 */
import { transacao } from '../core/banco.mjs';
import {
  exigirDataISO, exigirMesISO, hojeISO, comparar, mesDe, montar, somarDias,
  somarMeses, somarMesesNoMes, ultimoDiaDoMes, diffDias, primeiroDiaDoMes, ultimoDiaDoMesISO,
} from '../core/datas.mjs';
import { ehCentavosValidos } from '../core/money.mjs';
import { registrar, diferenca } from './auditoria.mjs';
import { ErroDeDominio, limitarTexto, porId as contaPorId } from './contas.mjs';
// `criar` de transações entra com nome próprio: o provisionamento passa pela
// MESMA porta de um lançamento digitado à mão, com as mesmas validações e o
// mesmo log de auditoria.
import { criar as criarTransacao } from './transacoes.mjs';

export const PERIODICIDADES = ['semanal', 'mensal', 'bimestral', 'trimestral', 'semestral', 'anual'];

/**
 * Recorrência de saída (assinatura) ou de entrada (salário, aluguel recebido,
 * mesada, pró-labore). A mecânica das duas é idêntica — valor esperado,
 * periodicidade, dia do mês, conta. O que muda é o sinal, e por isso o tipo é
 * uma coluna e não uma tabela nova.
 */
export const TIPOS = ['despesa', 'renda'];

/** Quantos meses entre duas cobranças. `semanal` não é mensal e é tratada à parte. */
const PASSO_EM_MESES = { mensal: 1, bimestral: 2, trimestral: 3, semestral: 6, anual: 12 };

/** Folga antes de chamar uma assinatura de zumbi, por periodicidade. */
const FOLGA_DIAS = { semanal: 10, mensal: 10, bimestral: 15, trimestral: 20, semestral: 30, anual: 45 };

/**
 * ⛔ A violação de unicidade é reconhecida por CÓDIGO, não por mensagem.
 *
 * O `/UNIQUE/i` de antes casava com o "UNIQUE constraint failed" do SQLite e
 * NÃO casa com o "duplicate key value violates unique constraint" do Postgres:
 * o 409 de `idx_assinaturas_nome_conta` viraria 500, e só em produção. `23505`
 * é o `unique_violation` do SQLSTATE e não depende de idioma nem de versão.
 */
const UNIQUE_VIOLATION = '23505';

/** As colunas `bigint` de `assinaturas` e de `v_assinaturas`. */
const COLUNAS_ASSINATURA = [
  'assinatura_id', 'conta_id', 'categoria_id', 'valor_centavos', 'tolerancia_centavos',
  'cobrancas_observadas', 'ultimo_valor_centavos', 'primeiro_valor_centavos',
];

/** As colunas `bigint` de `transacoes`/`v_transacoes` que este módulo devolve. */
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

function normalizar(linha, colunas = COLUNAS_ASSINATURA) {
  if (!linha) return null;
  const saida = { ...linha };
  for (const coluna of colunas) {
    if (coluna in saida) saida[coluna] = paraInteiro(saida[coluna], coluna);
  }
  return saida;
}

// ---------------------------------------------------------------------------
// Calendário da recorrência — funções puras
// ---------------------------------------------------------------------------

/**
 * Uma assinatura cobra neste mês de referência?
 *
 * Vive aqui, e não em `faturas.mjs`, porque a recorrência é o assunto deste
 * módulo. `faturas.projetar` importa daqui — e importa, e não copia, porque
 * duas implementações da mesma regra é a receita para divergirem.
 */
export function cobraNoMes(assinatura, mesRef) {
  exigirMesISO(mesRef);
  const inicio = assinatura.data_inicio ?? `${mesRef}-01`;

  // Uma assinatura que começa em 20/03 não cobra em fevereiro, mas cobra em
  // março — por isso a comparação é de MÊS, não de dia.
  const mesesDesdeInicio = (Number(mesRef.slice(0, 4)) - Number(inicio.slice(0, 4))) * 12
    + (Number(mesRef.slice(5, 7)) - Number(inicio.slice(5, 7)));
  if (mesesDesdeInicio < 0) return false;

  if (assinatura.data_fim && comparar(primeiroDiaDoMes(mesRef), assinatura.data_fim) > 0) return false;

  if (assinatura.periodicidade === 'semanal') return true;
  const passo = PASSO_EM_MESES[assinatura.periodicidade];
  if (!passo) return false;
  return mesesDesdeInicio % passo === 0;
}

/**
 * Em que dia do mês a cobrança cai. `dia_cobranca` maior que o último dia do
 * mês satura — cobrança dia 31 em fevereiro é dia 28.
 */
export function dataDaCobranca(assinatura, mesRef) {
  const ano = Number(mesRef.slice(0, 4));
  const mes = Number(mesRef.slice(5, 7));
  const dia = assinatura.dia_cobranca ?? Number(assinatura.data_inicio.slice(8, 10));
  return montar(ano, mes, Math.min(dia, ultimoDiaDoMes(ano, mes)));
}

/**
 * Quantas cobranças a assinatura faz num mês. É 1 para tudo, menos `semanal`:
 * uma assinatura semanal cobra 4 ou 5 vezes por mês, e tratar como 1 subestima
 * o gasto em mais de 300%.
 */
export function cobrancasNoMes(assinatura, mesRef) {
  if (assinatura.periodicidade !== 'semanal') return cobraNoMes(assinatura, mesRef) ? 1 : 0;
  if (!cobraNoMes(assinatura, mesRef)) return 0;

  const primeiro = primeiroDiaDoMes(mesRef);
  const ultimo = ultimoDiaDoMesISO(mesRef);
  const inicio = comparar(assinatura.data_inicio, primeiro) > 0 ? assinatura.data_inicio : primeiro;
  const fim = assinatura.data_fim && comparar(assinatura.data_fim, ultimo) < 0 ? assinatura.data_fim : ultimo;
  if (comparar(inicio, fim) > 0) return 0;
  return Math.floor(diffDias(inicio, fim) / 7) + 1;
}

/** Data da cobrança seguinte a `desde`. `null` se a assinatura já terminou. */
export function proximaCobranca(assinatura, desde = hojeISO()) {
  let mesRef = mesDe(desde);
  for (let i = 0; i < 24; i++) {
    if (cobraNoMes(assinatura, mesRef)) {
      const data = dataDaCobranca(assinatura, mesRef);
      if (comparar(data, desde) >= 0 && (!assinatura.data_fim || comparar(data, assinatura.data_fim) <= 0)) {
        return data;
      }
    }
    mesRef = somarMesesNoMes(mesRef, 1);
    if (assinatura.data_fim && comparar(primeiroDiaDoMes(mesRef), assinatura.data_fim) > 0) return null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Provisionamento — o salário que cai sozinho
// ---------------------------------------------------------------------------

/**
 * Cria os lançamentos das recorrências marcadas com `lancar_automatico`.
 *
 * ⚠️ Esta função INVERTE a regra que vale para todo o resto do módulo — "uma
 * assinatura projeta, nunca cria lançamento" (ADR-0021). A inversão é
 * deliberada e limitada às recorrências que o usuário marcou uma a uma, e
 * existe porque para salário a regra antiga não serve: quem não importa extrato
 * nunca veria o dinheiro entrar.
 *
 * Três guardas, e cada uma cobre um jeito diferente de duplicar:
 *
 *   1. **nunca no futuro.** Só provisiona data <= hoje. Sem isso, um saldo
 *      projetado viraria saldo real e eu gastaria dinheiro que ainda não caiu;
 *   2. **uma por data.** Se já existe lançamento daquela assinatura naquela
 *      data, pula. É o que torna a função segura de chamar quantas vezes for —
 *      e ela é chamada em toda inicialização do app;
 *   3. **janela limitada.** Não volta mais que `mesesRetroativos` (padrão 3).
 *      Uma renda cadastrada com `data_inicio` de dois anos atrás geraria 24
 *      lançamentos de uma vez, e a pessoa levaria um susto no saldo.
 *
 * ⛔ O LAÇO INTEIRO VIVE DENTRO DE `transacao()` (armadilha 59). Ele escreve N
 * linhas e, para cada mês de cada recorrência, faz ao menos uma consulta de
 * guarda. Fora de uma transação, cada consulta avulsa custa quatro idas de rede
 * — dez recorrências com três meses de janela seriam mais de duzentas viagens
 * até `sa-east-1` numa função que roda a cada abertura do app.
 *
 * ⚠️ E ganha-se a atomicidade de brinde: ou o provisionamento inteiro entra, ou
 * nada entra. Metade dos salários lançados é pior que nenhum.
 */
export async function provisionar(db, { hoje = hojeISO(), mesesRetroativos = 3 } = {}) {
  return transacao(db, async () => {
    // Serializa a leitura da guarda e a criação; cada processo enxerga o efeito anterior.
    await db.um("select pg_advisory_xact_lock(hashtextextended(current_schema() || ':recorrencias', 0))");
    const ativas = (await db.todos(
      'select * from assinaturas where ativa = 1 and lancar_automatico = 1',
    )).map((a) => normalizar(a));

    const criadas = [];
    const mesInicial = somarMesesNoMes(mesDe(hoje), -Math.max(0, mesesRetroativos));

    for (const a of ativas) {
      let mesRef = mesInicial;
      for (let i = 0; i <= mesesRetroativos; i++) {
        if (cobraNoMes(a, mesRef)) {
          const data = dataDaCobranca(a, mesRef);

          // Guarda 1: o futuro não se provisiona.
          if (comparar(data, hoje) <= 0
            && comparar(data, a.data_inicio) >= 0
            && (!a.data_fim || comparar(data, a.data_fim) <= 0)) {
            // Alterar o dia não cria outra cobrança na mesma competência mensal.
            const jaTem = await db.um(
              a.periodicidade === 'semanal'
                ? 'select 1 from transacoes where assinatura_id = $1 and data = $2'
                : 'select 1 from transacoes where assinatura_id = $1 and left(data, 7) = $2',
              [a.assinatura_id, a.periodicidade === 'semanal' ? data : mesRef],
            );

            if (!jaTem) {
              const t = await criarTransacao(db, {
                conta_id: a.conta_id,
                data,
                descricao: a.nome,
                valor_centavos: a.valor_centavos,
                categoria_id: a.categoria_id,
                origem: 'recorrencia',
                observacao: `Provisionado automaticamente pela recorrência "${a.nome}".`,
              }, { contexto: `provisionamento automático da recorrência ${a.assinatura_id}` });

              await db.executar(
                'update transacoes set assinatura_id = $1 where transacao_id = $2',
                [a.assinatura_id, t.transacao_id],
              );
              criadas.push({ ...t, assinatura_id: a.assinatura_id, assinatura: a.nome });
            }
          }
        }
        mesRef = somarMesesNoMes(mesRef, 1);
      }
    }

    return { criadas: criadas.length, lancamentos: criadas };
  });
}

// ---------------------------------------------------------------------------
// CRUD
// ---------------------------------------------------------------------------

async function validar(db, entrada, { atual = null } = {}) {
  const a = {};

  const nome = limitarTexto(String(entrada.nome ?? atual?.nome ?? '').trim(), 'nome', { rotulo: 'nome da assinatura' });
  if (!nome) throw new ErroDeDominio('nome da assinatura é obrigatório', { campo: 'nome' });
  a.nome = nome;

  const contaId = Number(entrada.conta_id ?? atual?.conta_id);
  // `contas.porId` já converte os `bigint` da conta — reusar evita uma segunda
  // borda de conversão para a mesma tabela.
  const conta = await contaPorId(db, contaId);
  if (!conta) throw new ErroDeDominio('conta não encontrada', { campo: 'conta_id' });
  a.conta_id = conta.conta_id;

  const catId = entrada.categoria_id === undefined ? atual?.categoria_id ?? null : entrada.categoria_id;
  if (catId !== null && catId !== '' && catId !== undefined) {
    if (!await db.um('select 1 from categorias where categoria_id = $1', [Number(catId)])) {
      throw new ErroDeDominio('categoria não encontrada', { campo: 'categoria_id' });
    }
    a.categoria_id = Number(catId);
  } else {
    a.categoria_id = null;
  }

  const bruto = entrada.valor_centavos ?? atual?.valor_centavos;
  if (!ehCentavosValidos(bruto) || bruto === 0) {
    throw new ErroDeDominio('valor precisa ser centavos inteiros diferentes de zero', { campo: 'valor_centavos' });
  }
  // O TIPO manda no sinal, e o usuário digita sempre em positivo.
  //
  // Esta linha era `-Math.abs(bruto)` com o comentário "assinatura é despesa",
  // e era ela — não o banco — que impedia cadastrar salário: a tabela sempre
  // aceitou valor positivo. Inferir o sinal da categoria não serve, porque
  // `categoria_id` é opcional e uma renda sem categoria entraria negativa na
  // projeção, isto é, o salário DIMINUINDO o saldo previsto.
  a.tipo = entrada.tipo ?? atual?.tipo ?? 'despesa';
  if (!TIPOS.includes(a.tipo)) {
    throw new ErroDeDominio(`tipo inválido; use um de: ${TIPOS.join(', ')}`, { campo: 'tipo' });
  }
  a.valor_centavos = a.tipo === 'renda' ? Math.abs(bruto) : -Math.abs(bruto);

  a.lancar_automatico = (entrada.lancar_automatico ?? atual?.lancar_automatico ?? 0) ? 1 : 0;

  const periodicidade = entrada.periodicidade ?? atual?.periodicidade;
  if (!PERIODICIDADES.includes(periodicidade)) {
    throw new ErroDeDominio(`periodicidade inválida; use uma de: ${PERIODICIDADES.join(', ')}`, { campo: 'periodicidade' });
  }
  a.periodicidade = periodicidade;

  a.data_inicio = exigirDataISO(entrada.data_inicio ?? atual?.data_inicio, 'data de início');

  const fim = entrada.data_fim === undefined ? atual?.data_fim ?? null : entrada.data_fim;
  a.data_fim = fim ? exigirDataISO(fim, 'data de término') : null;
  if (a.data_fim && comparar(a.data_fim, a.data_inicio) < 0) {
    throw new ErroDeDominio('a data de término não pode ser anterior à de início', { campo: 'data_fim' });
  }

  const dia = entrada.dia_cobranca === undefined ? atual?.dia_cobranca ?? null : entrada.dia_cobranca;
  if (dia !== null && dia !== '' && dia !== undefined) {
    const n = Number(dia);
    if (!Number.isInteger(n) || n < 1 || n > 31) {
      throw new ErroDeDominio('dia da cobrança precisa ser inteiro entre 1 e 31', { campo: 'dia_cobranca' });
    }
    a.dia_cobranca = n;
  } else {
    // Sem dia informado, o dia do início é a melhor evidência que existe.
    a.dia_cobranca = Number(a.data_inicio.slice(8, 10));
  }

  a.ativa = (entrada.ativa ?? atual?.ativa ?? 1) ? 1 : 0;
  a.observacao = limitarTexto(String(entrada.observacao ?? atual?.observacao ?? ''), 'observacao', { rotulo: 'observação' });

  const tolC = entrada.tolerancia_centavos ?? atual?.tolerancia_centavos ?? 100;
  const tolP = entrada.tolerancia_pct ?? atual?.tolerancia_pct ?? 5;
  if (!Number.isInteger(Number(tolC)) || Number(tolC) < 0) {
    throw new ErroDeDominio('tolerância em centavos precisa ser inteiro >= 0', { campo: 'tolerancia_centavos' });
  }
  if (!Number.isInteger(Number(tolP)) || Number(tolP) < 0 || Number(tolP) > 100) {
    throw new ErroDeDominio('tolerância percentual precisa ser inteiro entre 0 e 100', { campo: 'tolerancia_pct' });
  }
  a.tolerancia_centavos = Number(tolC);
  a.tolerancia_pct = Number(tolP);

  return a;
}

export async function criar(db, entrada) {
  const a = await validar(db, entrada);
  const agora = new Date().toISOString();

  return transacao(db, async () => {
    let id;
    try {
      // `criado_em` e `atualizado_em` reusam `$15`: é o mesmo instante, e um
      // `$16` a mais seria uma segunda chance de os dois divergirem.
      const r = await db.um(
        `insert into assinaturas (nome, conta_id, categoria_id, valor_centavos, periodicidade,
                                  dia_cobranca, data_inicio, data_fim, ativa, tolerancia_centavos,
                                  tolerancia_pct, observacao, tipo, lancar_automatico, criado_em, atualizado_em)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $15)
         returning assinatura_id`,
        [a.nome, a.conta_id, a.categoria_id, a.valor_centavos, a.periodicidade, a.dia_cobranca,
          a.data_inicio, a.data_fim, a.ativa, a.tolerancia_centavos, a.tolerancia_pct, a.observacao,
          a.tipo, a.lancar_automatico, agora],
      );
      id = Number(r.assinatura_id);
    } catch (e) {
      if (e.code === UNIQUE_VIOLATION) {
        throw new ErroDeDominio(`já existe a assinatura "${a.nome}" nesta conta`, { status: 409, campo: 'nome' });
      }
      throw e;
    }
    const criada = await porId(db, id);
    await registrar(db, {
      entidade: 'assinatura',
      entidadeId: id,
      acao: 'criar',
      depois: criada,
      contexto: 'assinatura projeta cobrança futura; não cria lançamento',
    });
    return criada;
  });
}

export async function atualizar(db, id, entrada) {
  const antes = await porId(db, id);
  if (!antes) throw new ErroDeDominio('assinatura não encontrada', { status: 404 });
  const a = await validar(db, entrada, { atual: antes });

  return transacao(db, async () => {
    try {
      await db.executar(
        `update assinaturas set nome = $1, conta_id = $2, categoria_id = $3, valor_centavos = $4,
                                periodicidade = $5, dia_cobranca = $6, data_inicio = $7, data_fim = $8,
                                ativa = $9, tolerancia_centavos = $10, tolerancia_pct = $11,
                                observacao = $12, tipo = $13, lancar_automatico = $14, atualizado_em = $15
          where assinatura_id = $16`,
        [a.nome, a.conta_id, a.categoria_id, a.valor_centavos, a.periodicidade, a.dia_cobranca,
          a.data_inicio, a.data_fim, a.ativa, a.tolerancia_centavos, a.tolerancia_pct, a.observacao,
          a.tipo, a.lancar_automatico, new Date().toISOString(), antes.assinatura_id],
      );
    } catch (e) {
      if (e.code === UNIQUE_VIOLATION) {
        throw new ErroDeDominio(`já existe a assinatura "${a.nome}" nesta conta`, { status: 409, campo: 'nome' });
      }
      throw e;
    }
    const depois = await porId(db, antes.assinatura_id);
    await registrar(db, { entidade: 'assinatura', entidadeId: antes.assinatura_id, acao: 'atualizar', antes: diferenca(antes, depois), depois });
    return depois;
  });
}

/**
 * Excluir apaga a assinatura, NUNCA as cobranças já observadas: elas são
 * gastos que aconteceram. O vínculo é desfeito e os lançamentos ficam.
 */
export async function excluir(db, id) {
  const antes = await porId(db, id);
  if (!antes) throw new ErroDeDominio('assinatura não encontrada', { status: 404 });

  return transacao(db, async () => {
    // `.linhas` é o `rowCount` do `pg` e substitui o `.changes` do SQLite
    // (armadilha 56).
    const r = await db.executar('update transacoes set assinatura_id = null where assinatura_id = $1', [antes.assinatura_id]);
    await db.executar('delete from assinaturas where assinatura_id = $1', [antes.assinatura_id]);
    await registrar(db, {
      entidade: 'assinatura',
      entidadeId: antes.assinatura_id,
      acao: 'excluir',
      antes: { nome: antes.nome, valor_centavos: antes.valor_centavos },
      contexto: `${r.linhas} cobrança(s) observada(s) foram preservadas, só o vínculo caiu`,
    });
    return { excluida: true, cobrancas_desvinculadas: r.linhas };
  });
}

export async function porId(db, id) {
  return normalizar(await db.um('select * from v_assinaturas where assinatura_id = $1', [Number(id)]));
}

export async function listar(db, { contaId = null, incluirInativas = true } = {}) {
  const cond = [];
  const params = [];
  if (contaId) {
    params.push(Number(contaId));
    cond.push(`conta_id = $${params.length}`);
  }
  if (!incluirInativas) cond.push('ativa = 1');
  const where = cond.length ? `where ${cond.join(' and ')}` : '';
  const linhas = await db.todos(`select * from v_assinaturas ${where} order by ativa desc, nome`, params);
  return linhas.map((l) => normalizar(l));
}

/** Histórico de preço: são as cobranças observadas, em ordem. Nada guardado. */
export async function historico(db, id) {
  const linhas = await db.todos(
    `select transacao_id, data, valor_centavos, descricao
       from transacoes where assinatura_id = $1 order by data, transacao_id`,
    [Number(id)],
  );
  return linhas.map((l) => normalizar(l, COLUNAS_TRANSACAO));
}

// ---------------------------------------------------------------------------
// Vínculo cobrança ↔ assinatura
// ---------------------------------------------------------------------------

export async function vincular(db, transacaoId, assinaturaId) {
  const a = await porId(db, assinaturaId);
  if (!a) throw new ErroDeDominio('assinatura não encontrada', { status: 404 });
  const t = normalizar(
    await db.um('select * from transacoes where transacao_id = $1', [Number(transacaoId)]),
    COLUNAS_TRANSACAO,
  );
  if (!t) throw new ErroDeDominio('lançamento não encontrado', { status: 404 });
  // ⛔ Os dois lados passaram pela borda: comparar `bigint` cru seria comparar
  // string com string por acaso hoje e string com número amanhã, e o `!==`
  // recusaria um vínculo legítimo sem dizer por quê.
  if (t.conta_id !== a.conta_id) {
    throw new ErroDeDominio(
      `o lançamento está em outra conta: a assinatura "${a.nome}" é cobrada em "${a.conta_nome}"`,
      { campo: 'transacao_id' },
    );
  }

  return transacao(db, async () => {
    await db.executar(
      'update transacoes set assinatura_id = $1, atualizado_em = $2 where transacao_id = $3',
      [a.assinatura_id, new Date().toISOString(), t.transacao_id],
    );
    await registrar(db, {
      entidade: 'assinatura',
      entidadeId: a.assinatura_id,
      acao: 'atualizar',
      depois: { vinculou: t.transacao_id, data: t.data, valor_centavos: t.valor_centavos },
      contexto: 'cobrança observada vinculada à assinatura',
    });
    return porId(db, a.assinatura_id);
  });
}

export async function desvincular(db, transacaoId) {
  const t = normalizar(
    await db.um('select * from transacoes where transacao_id = $1', [Number(transacaoId)]),
    COLUNAS_TRANSACAO,
  );
  if (!t) throw new ErroDeDominio('lançamento não encontrado', { status: 404 });
  await db.executar(
    'update transacoes set assinatura_id = null, atualizado_em = $1 where transacao_id = $2',
    [new Date().toISOString(), t.transacao_id],
  );
  return { desvinculado: true };
}

/**
 * Lançamentos que PARECEM cobrança desta assinatura e ainda não estão
 * vinculados: mesma conta, valor dentro da tolerância, data perto do dia
 * esperado. É sugestão para eu confirmar, nunca vínculo automático.
 */
export async function candidatasAVincular(db, assinaturaId, { janelaDias = 6, limite = 20 } = {}) {
  const a = await porId(db, assinaturaId);
  if (!a) throw new ErroDeDominio('assinatura não encontrada', { status: 404 });

  const esperado = Math.abs(a.valor_centavos);
  const folga = Math.max(a.tolerancia_centavos, Math.round((esperado * a.tolerancia_pct) / 100), 100);

  const linhas = await db.todos(
    `select * from v_transacoes
      where conta_id = $1 and assinatura_id is null and valor_centavos < 0
        and abs(abs(valor_centavos) - $2) <= $3
        and data >= $4
      order by data desc
      limit $5`,
    [a.conta_id, esperado, folga, a.data_inicio, limite],
  );

  return linhas
    .map((l) => normalizar(l, COLUNAS_TRANSACAO))
    .filter((t) => {
      // Perto do dia esperado do mês em que caiu.
      const esperada = dataDaCobranca(a, mesDe(t.data));
      return Math.abs(diffDias(esperada, t.data)) <= janelaDias;
    });
}

/**
 * Gastos recorrentes que ainda NÃO são assinatura cadastrada: a mesma
 * descrição, com valor parecido, aparecendo em 3 meses distintos ou mais.
 */
export async function detectarNaoCadastradas(db, { minMeses = 3, hoje = hojeISO() } = {}) {
  const desde = somarMeses(hoje, -12);
  // ⛔ O `having` repete a expressão em vez de citar o apelido `meses`: o
  // Postgres não enxerga apelido de saída no `having` (o SQLite enxergava), e a
  // consulta inteira seria recusada com "column meses does not exist".
  const linhas = await db.todos(
    `select lower(descricao_original)            as chave,
            min(descricao_original)              as descricao,
            conta_id,
            count(distinct left(data, 7))::int   as meses,
            count(*)::int                        as ocorrencias,
            min(valor_centavos)                  as menor,
            max(valor_centavos)                  as maior,
            max(data)                            as ultima
       from transacoes
      where assinatura_id is null and valor_centavos < 0 and data >= $1
      group by lower(descricao_original), conta_id
     having count(distinct left(data, 7)) >= $2
      order by meses desc, ocorrencias desc`,
    [desde, minMeses],
  );
  return linhas.map((l) => normalizar(l, ['conta_id', 'menor', 'maior']));
}

// ---------------------------------------------------------------------------
// Projeção
// ---------------------------------------------------------------------------

/**
 * Cobranças esperadas dos próximos meses.
 *
 * Um mês em que a cobrança JÁ foi observada não é projetado de novo — senão o
 * mesmo gasto entraria como realizado e como previsão. É a mesma armadilha que
 * inflava a fatura projetada (ADR-0015).
 *
 * ⚠️ O laço é `meses × assinaturas ativas` consultas. Doze meses com dez
 * assinaturas são 120 consultas — 480 idas de rede se cada uma abrir a própria
 * transação (armadilha 59). Dentro de `transacao()`, é uma abertura só.
 */
export async function projetar(db, { meses = 12, contaId = null, hoje = hojeISO() } = {}) {
  return transacao(db, async () => {
    const ativas = await listar(db, { contaId, incluirInativas: false });
    const mesInicial = mesDe(hoje);
    const projecoes = [];

    for (let i = 0; i < meses; i++) {
      const mesRef = somarMesesNoMes(mesInicial, i);
      const itens = [];

      for (const a of ativas) {
        const vezes = cobrancasNoMes(a, mesRef);
        if (vezes === 0) continue;

        // `count(*)::int` porque `count` é `bigint` e voltaria como string:
        // `vezes - "1"` daria 0 por coerção, mas `Math.max(0, …)` sobre uma
        // string vazia de sorte é a espécie de acerto que quebra na próxima
        // linha. O `sum` leva `::bigint` pela regra 1.
        const observadas = await db.um(
          `select count(*)::int as n, coalesce(sum(valor_centavos), 0)::bigint as soma
             from transacoes where assinatura_id = $1 and left(data, 7) = $2`,
          [a.assinatura_id, mesRef],
        );

        const restantes = Math.max(0, vezes - observadas.n);
        if (restantes === 0) continue;

        itens.push({
          assinatura_id: a.assinatura_id,
          nome: a.nome,
          conta_id: a.conta_id,
          conta_nome: a.conta_nome,
          categoria_id: a.categoria_id,
          categoria_nome: a.categoria_nome,
          data_prevista: dataDaCobranca(a, mesRef),
          vezes: restantes,
          valor_centavos: a.valor_centavos * restantes,
          ja_observadas: observadas.n,
        });
      }

      projecoes.push({
        mes_referencia: mesRef,
        total_centavos: itens.reduce((s, x) => s + x.valor_centavos, 0),
        itens,
      });
    }

    return { projecoes };
  });
}

// ---------------------------------------------------------------------------
// Alertas
// ---------------------------------------------------------------------------

/**
 * Aumento de preço e assinatura zumbi.
 *
 * O alerta de aumento só dispara quando a diferença estoura AS DUAS
 * tolerâncias — a absoluta e a percentual. Só a percentual transformaria
 * R$ 0,50 num alarme; só a absoluta deixaria passar R$ 40,00 em R$ 400,00.
 */
export async function alertas(db, { hoje = hojeISO() } = {}) {
  const lista = await listar(db);
  const aumentos = [];
  const zumbis = [];

  for (const a of lista) {
    if (a.ultimo_valor_centavos !== null) {
      const esperado = Math.abs(a.valor_centavos);
      const observado = Math.abs(a.ultimo_valor_centavos);
      const dif = observado - esperado;
      const limiteAbs = a.tolerancia_centavos;
      const limitePct = Math.round((esperado * a.tolerancia_pct) / 100);
      if (Math.abs(dif) > limiteAbs && Math.abs(dif) > limitePct) {
        aumentos.push({
          assinatura_id: a.assinatura_id,
          nome: a.nome,
          conta_nome: a.conta_nome,
          esperado_centavos: -esperado,
          observado_centavos: -observado,
          diferenca_centavos: -dif,
          variacao_pct: esperado === 0 ? null : Math.round((dif / esperado) * 1000) / 10,
          data: a.ultima_cobranca,
          sentido: dif > 0 ? 'aumento' : 'reducao',
        });
      }
    }

    // `ativa` é `smallint` e volta como NÚMERO: o `!== 1` está certo assim.
    if (a.ativa !== 1) continue;
    if (a.data_fim && comparar(a.data_fim, hoje) < 0) continue;

    // Zumbi: a cobrança que era esperada ANTES de hoje não apareceu.
    const referencia = a.ultima_cobranca ?? somarDias(a.data_inicio, -1);
    const esperadaSeguinte = proximaCobranca(a, somarDias(referencia, 1));
    if (!esperadaSeguinte) continue;

    const atraso = diffDias(esperadaSeguinte, hoje);
    const folga = FOLGA_DIAS[a.periodicidade] ?? 10;
    if (atraso > folga) {
      zumbis.push({
        assinatura_id: a.assinatura_id,
        nome: a.nome,
        conta_nome: a.conta_nome,
        valor_centavos: a.valor_centavos,
        esperada_em: esperadaSeguinte,
        atraso_dias: atraso,
        ultima_cobranca: a.ultima_cobranca,
        // ⛔ `cobrancas_observadas` é `count(*)` da view, isto é `bigint`, isto
        // é STRING: sem a borda, `"0" === 0` seria `false` e este campo diria
        // "já foi observada" para uma assinatura que nunca cobrou.
        nunca_observada: a.cobrancas_observadas === 0,
      });
    }
  }

  return { aumentos, zumbis, total: aumentos.length + zumbis.length };
}

export { somarMesesNoMes };
