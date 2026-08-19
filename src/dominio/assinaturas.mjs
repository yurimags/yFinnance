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
 */
import { transacao } from '../core/db.mjs';
import {
  exigirDataISO, exigirMesISO, hojeISO, comparar, mesDe, montar, somarDias,
  somarMeses, somarMesesNoMes, ultimoDiaDoMes, diffDias, primeiroDiaDoMes, ultimoDiaDoMesISO,
} from '../core/datas.mjs';
import { ehCentavosValidos } from '../core/money.mjs';
import { registrar, diferenca } from './auditoria.mjs';
import { ErroDeDominio, limitarTexto } from './contas.mjs';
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
 */
export function provisionar(db, { hoje = hojeISO(), mesesRetroativos = 3 } = {}) {
  const ativas = db.prepare(
    'SELECT * FROM assinaturas WHERE ativa = 1 AND lancar_automatico = 1',
  ).all();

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
          // Guarda 2: já existe lançamento desta assinatura nesta data?
          const jaTem = db.prepare(
            'SELECT 1 FROM transacoes WHERE assinatura_id = ? AND data = ?',
          ).get(a.assinatura_id, data);

          if (!jaTem) {
            const t = criarTransacao(db, {
              conta_id: a.conta_id,
              data,
              descricao: a.nome,
              valor_centavos: a.valor_centavos,
              categoria_id: a.categoria_id,
              origem: 'recorrencia',
              observacao: `Provisionado automaticamente pela recorrência "${a.nome}".`,
            }, { contexto: `provisionamento automático da recorrência ${a.assinatura_id}` });

            db.prepare('UPDATE transacoes SET assinatura_id = ? WHERE transacao_id = ?')
              .run(a.assinatura_id, t.transacao_id);
            criadas.push({ ...t, assinatura_id: a.assinatura_id, assinatura: a.nome });
          }
        }
      }
      mesRef = somarMesesNoMes(mesRef, 1);
    }
  }

  return { criadas: criadas.length, lancamentos: criadas };
}

// ---------------------------------------------------------------------------
// CRUD
// ---------------------------------------------------------------------------

function validar(db, entrada, { atual = null } = {}) {
  const a = {};

  const nome = limitarTexto(String(entrada.nome ?? atual?.nome ?? '').trim(), 'nome', { rotulo: 'nome da assinatura' });
  if (!nome) throw new ErroDeDominio('nome da assinatura é obrigatório', { campo: 'nome' });
  a.nome = nome;

  const contaId = Number(entrada.conta_id ?? atual?.conta_id);
  const conta = db.prepare('SELECT * FROM contas WHERE conta_id = ?').get(contaId);
  if (!conta) throw new ErroDeDominio('conta não encontrada', { campo: 'conta_id' });
  a.conta_id = conta.conta_id;

  const catId = entrada.categoria_id === undefined ? atual?.categoria_id ?? null : entrada.categoria_id;
  if (catId !== null && catId !== '' && catId !== undefined) {
    if (!db.prepare('SELECT 1 FROM categorias WHERE categoria_id = ?').get(Number(catId))) {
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

export function criar(db, entrada) {
  const a = validar(db, entrada);
  const agora = new Date().toISOString();

  return transacao(db, () => {
    let id;
    try {
      const r = db.prepare(
        `INSERT INTO assinaturas (nome, conta_id, categoria_id, valor_centavos, periodicidade,
                                  dia_cobranca, data_inicio, data_fim, ativa, tolerancia_centavos,
                                  tolerancia_pct, observacao, tipo, lancar_automatico, criado_em, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(a.nome, a.conta_id, a.categoria_id, a.valor_centavos, a.periodicidade, a.dia_cobranca,
        a.data_inicio, a.data_fim, a.ativa, a.tolerancia_centavos, a.tolerancia_pct, a.observacao,
        a.tipo, a.lancar_automatico, agora, agora);
      id = Number(r.lastInsertRowid);
    } catch (e) {
      if (/UNIQUE/i.test(e.message)) {
        throw new ErroDeDominio(`já existe a assinatura "${a.nome}" nesta conta`, { status: 409, campo: 'nome' });
      }
      throw e;
    }
    const criada = porId(db, id);
    registrar(db, {
      entidade: 'assinatura',
      entidadeId: id,
      acao: 'criar',
      depois: criada,
      contexto: 'assinatura projeta cobrança futura; não cria lançamento',
    });
    return criada;
  });
}

export function atualizar(db, id, entrada) {
  const antes = porId(db, id);
  if (!antes) throw new ErroDeDominio('assinatura não encontrada', { status: 404 });
  const a = validar(db, entrada, { atual: antes });

  return transacao(db, () => {
    try {
      db.prepare(
        `UPDATE assinaturas SET nome = ?, conta_id = ?, categoria_id = ?, valor_centavos = ?,
                                periodicidade = ?, dia_cobranca = ?, data_inicio = ?, data_fim = ?,
                                ativa = ?, tolerancia_centavos = ?, tolerancia_pct = ?,
                                observacao = ?, tipo = ?, lancar_automatico = ?, atualizado_em = ?
          WHERE assinatura_id = ?`,
      ).run(a.nome, a.conta_id, a.categoria_id, a.valor_centavos, a.periodicidade, a.dia_cobranca,
        a.data_inicio, a.data_fim, a.ativa, a.tolerancia_centavos, a.tolerancia_pct, a.observacao,
        a.tipo, a.lancar_automatico, new Date().toISOString(), antes.assinatura_id);
    } catch (e) {
      if (/UNIQUE/i.test(e.message)) {
        throw new ErroDeDominio(`já existe a assinatura "${a.nome}" nesta conta`, { status: 409, campo: 'nome' });
      }
      throw e;
    }
    const depois = porId(db, antes.assinatura_id);
    registrar(db, { entidade: 'assinatura', entidadeId: antes.assinatura_id, acao: 'atualizar', antes: diferenca(antes, depois), depois });
    return depois;
  });
}

/**
 * Excluir apaga a assinatura, NUNCA as cobranças já observadas: elas são
 * gastos que aconteceram. O vínculo é desfeito e os lançamentos ficam.
 */
export function excluir(db, id) {
  const antes = porId(db, id);
  if (!antes) throw new ErroDeDominio('assinatura não encontrada', { status: 404 });

  return transacao(db, () => {
    const r = db.prepare('UPDATE transacoes SET assinatura_id = NULL WHERE assinatura_id = ?').run(antes.assinatura_id);
    db.prepare('DELETE FROM assinaturas WHERE assinatura_id = ?').run(antes.assinatura_id);
    registrar(db, {
      entidade: 'assinatura',
      entidadeId: antes.assinatura_id,
      acao: 'excluir',
      antes: { nome: antes.nome, valor_centavos: antes.valor_centavos },
      contexto: `${Number(r.changes)} cobrança(s) observada(s) foram preservadas, só o vínculo caiu`,
    });
    return { excluida: true, cobrancas_desvinculadas: Number(r.changes) };
  });
}

export function porId(db, id) {
  return db.prepare('SELECT * FROM v_assinaturas WHERE assinatura_id = ?').get(Number(id)) ?? null;
}

export function listar(db, { contaId = null, incluirInativas = true } = {}) {
  const cond = [];
  const params = [];
  if (contaId) { cond.push('conta_id = ?'); params.push(Number(contaId)); }
  if (!incluirInativas) cond.push('ativa = 1');
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
  return db.prepare(`SELECT * FROM v_assinaturas ${where} ORDER BY ativa DESC, nome`).all(...params);
}

/** Histórico de preço: são as cobranças observadas, em ordem. Nada guardado. */
export function historico(db, id) {
  return db
    .prepare(
      `SELECT transacao_id, data, valor_centavos, descricao
         FROM transacoes WHERE assinatura_id = ? ORDER BY data, transacao_id`,
    )
    .all(Number(id));
}

// ---------------------------------------------------------------------------
// Vínculo cobrança ↔ assinatura
// ---------------------------------------------------------------------------

export function vincular(db, transacaoId, assinaturaId) {
  const a = porId(db, assinaturaId);
  if (!a) throw new ErroDeDominio('assinatura não encontrada', { status: 404 });
  const t = db.prepare('SELECT * FROM transacoes WHERE transacao_id = ?').get(Number(transacaoId));
  if (!t) throw new ErroDeDominio('lançamento não encontrado', { status: 404 });
  if (t.conta_id !== a.conta_id) {
    throw new ErroDeDominio(
      `o lançamento está em outra conta: a assinatura "${a.nome}" é cobrada em "${a.conta_nome}"`,
      { campo: 'transacao_id' },
    );
  }

  return transacao(db, () => {
    db.prepare('UPDATE transacoes SET assinatura_id = ?, atualizado_em = ? WHERE transacao_id = ?')
      .run(a.assinatura_id, new Date().toISOString(), t.transacao_id);
    registrar(db, {
      entidade: 'assinatura',
      entidadeId: a.assinatura_id,
      acao: 'atualizar',
      depois: { vinculou: t.transacao_id, data: t.data, valor_centavos: t.valor_centavos },
      contexto: 'cobrança observada vinculada à assinatura',
    });
    return porId(db, a.assinatura_id);
  });
}

export function desvincular(db, transacaoId) {
  const t = db.prepare('SELECT * FROM transacoes WHERE transacao_id = ?').get(Number(transacaoId));
  if (!t) throw new ErroDeDominio('lançamento não encontrado', { status: 404 });
  db.prepare('UPDATE transacoes SET assinatura_id = NULL, atualizado_em = ? WHERE transacao_id = ?')
    .run(new Date().toISOString(), t.transacao_id);
  return { desvinculado: true };
}

/**
 * Lançamentos que PARECEM cobrança desta assinatura e ainda não estão
 * vinculados: mesma conta, valor dentro da tolerância, data perto do dia
 * esperado. É sugestão para eu confirmar, nunca vínculo automático.
 */
export function candidatasAVincular(db, assinaturaId, { janelaDias = 6, limite = 20 } = {}) {
  const a = porId(db, assinaturaId);
  if (!a) throw new ErroDeDominio('assinatura não encontrada', { status: 404 });

  const esperado = Math.abs(a.valor_centavos);
  const folga = Math.max(a.tolerancia_centavos, Math.round((esperado * a.tolerancia_pct) / 100), 100);

  return db
    .prepare(
      `SELECT * FROM v_transacoes
        WHERE conta_id = ? AND assinatura_id IS NULL AND valor_centavos < 0
          AND abs(abs(valor_centavos) - ?) <= ?
          AND data >= ?
        ORDER BY data DESC
        LIMIT ?`,
    )
    .all(a.conta_id, esperado, folga, a.data_inicio, limite)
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
export function detectarNaoCadastradas(db, { minMeses = 3, hoje = hojeISO() } = {}) {
  const desde = somarMeses(hoje, -12);
  return db
    .prepare(
      `SELECT lower(descricao_original) AS chave,
              min(descricao_original)   AS descricao,
              conta_id,
              count(DISTINCT substr(data, 1, 7)) AS meses,
              count(*)                  AS ocorrencias,
              min(valor_centavos)       AS menor,
              max(valor_centavos)       AS maior,
              max(data)                 AS ultima
         FROM transacoes
        WHERE assinatura_id IS NULL AND valor_centavos < 0 AND data >= ?
        GROUP BY lower(descricao_original), conta_id
       HAVING count(DISTINCT substr(data, 1, 7)) >= ?
        ORDER BY meses DESC, ocorrencias DESC`,
    )
    .all(desde, minMeses);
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
 */
export function projetar(db, { meses = 12, contaId = null, hoje = hojeISO() } = {}) {
  const ativas = listar(db, { contaId, incluirInativas: false });
  const mesInicial = mesDe(hoje);
  const projecoes = [];

  for (let i = 0; i < meses; i++) {
    const mesRef = somarMesesNoMes(mesInicial, i);
    const itens = [];

    for (const a of ativas) {
      const vezes = cobrancasNoMes(a, mesRef);
      if (vezes === 0) continue;

      const observadas = db
        .prepare("SELECT count(*) AS n, ifnull(sum(valor_centavos), 0) AS soma FROM transacoes WHERE assinatura_id = ? AND substr(data, 1, 7) = ?")
        .get(a.assinatura_id, mesRef);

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
export function alertas(db, { hoje = hojeISO() } = {}) {
  const lista = listar(db);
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
        nunca_observada: a.cobrancas_observadas === 0,
      });
    }
  }

  return { aumentos, zumbis, total: aumentos.length + zumbis.length };
}

export { somarMesesNoMes };
