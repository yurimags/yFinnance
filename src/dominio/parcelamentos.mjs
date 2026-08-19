/**
 * parcelamentos.mjs — REGRA 6.5.
 *
 * O total de uma compra parcelada NÃO é despesa do mês da compra. Cada parcela
 * é despesa do SEU mês de competência. E a soma das parcelas tem de dar
 * exatamente o total — é para isso que `ratear` existe.
 *
 * Editar um parcelamento propaga SOMENTE para parcelas futuras não
 * conciliadas. O passado nunca é reescrito.
 *
 * `parcelar` faz o caminho de trás para a frente: pega um lançamento à vista
 * que já existe e o troca pelas N parcelas. É o caso comum — a compra é lançada
 * antes de a pessoa lembrar em quantas vezes dividiu.
 */
import { transacao } from '../core/db.mjs';
import { exigirDataISO, somarMeses, hojeISO, comparar } from '../core/datas.mjs';
import { ratear, ehCentavosValidos, formatarBRL } from '../core/money.mjs';
import { registrar } from './auditoria.mjs';
import { ErroDeDominio, limitarTexto } from './contas.mjs';
import { faturaDaCompra, garantirFatura } from './faturas.mjs';
import { aplicarTags, porId as transacaoPorId, excluir as excluirTransacao } from './transacoes.mjs';
import { hashDedupe } from '../importadores/dedupe.mjs';
import crypto from 'node:crypto';

/**
 * `hoje` entra por parâmetro em toda consulta que separa passado de futuro.
 *
 * A versão anterior usava `date('now')` dentro do SQL, que é UTC — às 21h de
 * Brasília o SQLite já está no dia seguinte, e a parcela do dia deixaria de
 * ser "futura" três horas antes da hora. É a regra 6.8 valendo também no SQL.
 */
export function listar(db, { contaId = null, hoje = hojeISO() } = {}) {
  const cond = contaId ? 'WHERE p.conta_id = ?' : '';
  const params = contaId ? [hoje, hoje, Number(contaId)] : [hoje, hoje];
  return db
    .prepare(
      `SELECT p.*, c.nome AS conta_nome, c.tipo AS conta_tipo, cat.nome AS categoria_nome,
              (SELECT count(*) FROM transacoes t WHERE t.parcelamento_id = p.parcelamento_id) AS parcelas_geradas,
              (SELECT ifnull(sum(t.valor_centavos), 0) FROM transacoes t WHERE t.parcelamento_id = p.parcelamento_id) AS soma_parcelas,
              (SELECT ifnull(sum(t.valor_centavos), 0) FROM transacoes t
                WHERE t.parcelamento_id = p.parcelamento_id AND t.data > ?) AS restante_centavos,
              (SELECT count(*) FROM transacoes t
                WHERE t.parcelamento_id = p.parcelamento_id AND t.data > ?) AS parcelas_futuras
         FROM parcelamentos p
         JOIN contas c ON c.conta_id = p.conta_id
         LEFT JOIN categorias cat ON cat.categoria_id = p.categoria_id
         ${cond}
        ORDER BY p.data_primeira_parcela DESC`,
    )
    .all(...params);
}

export function porId(db, id) {
  const p = db.prepare('SELECT * FROM parcelamentos WHERE parcelamento_id = ?').get(Number(id));
  if (!p) return null;
  const parcelas = db
    .prepare(
      `SELECT t.*, f.mes_referencia AS fatura_mes, f.status AS fatura_status
         FROM v_transacoes t
         LEFT JOIN faturas f ON f.fatura_id = t.fatura_id
        WHERE t.parcelamento_id = ?
        ORDER BY t.parcela_numero`,
    )
    .all(p.parcelamento_id);
  return { ...p, parcelas, soma_parcelas: parcelas.reduce((a, b) => a + b.valor_centavos, 0) };
}

/**
 * Cria o parcelamento e gera as N transações filhas, uma por mês.
 *
 * O sinal segue a convenção do app: compra parcelada é DESPESA, portanto o
 * total é negativo. Aceito positivo por conveniência e normalizo.
 */
export function criar(db, entrada, {
  hoje = hojeISO(),
  contexto = 'cada parcela é despesa do seu mês de competência (regra 6.5)',
} = {}) {
  const descricao = limitarTexto(String(entrada.descricao ?? '').trim(), 'descricao', { rotulo: 'descrição' });
  if (!descricao) throw new ErroDeDominio('descrição é obrigatória', { campo: 'descricao' });

  const n = Number(entrada.numero_parcelas);
  if (!Number.isInteger(n) || n < 2 || n > 99) {
    throw new ErroDeDominio('número de parcelas precisa ser inteiro entre 2 e 99', { campo: 'numero_parcelas' });
  }

  const bruto = entrada.valor_total_centavos;
  if (!ehCentavosValidos(bruto) || bruto === 0) {
    throw new ErroDeDominio('valor total precisa ser centavos inteiros diferentes de zero', { campo: 'valor_total_centavos' });
  }
  const total = entrada.tipo === 'receita' ? Math.abs(bruto) : -Math.abs(bruto);

  /**
   * ⛔ NÃO EXISTE PARCELA DE ZERO CENTAVO (ADR-0059 §1).
   *
   * `ratear(-1, 3)` devolve `[0, 0, -1]`, e está CERTO: a regra 6.1 manda a
   * soma das partes ser exatamente o total, e com um centavo para três partes
   * duas delas só podem ser zero. O defeito não era o rateio — era ninguém
   * perguntar antes se o pedido fazia sentido. As duas parcelas de zero batiam
   * no `CHECK (valor_centavos <> 0)` do banco, e o titular recebia **500
   * "erro interno do servidor"** por um pedido que só estava errado.
   *
   * A guarda mora aqui, e não em `parcelar`, porque `parcelar` chama `criar`:
   * pôr a conferência na porta de fora deixaria a porta de dentro aberta, e a
   * criação direta de parcelamento tem exatamente o mesmo pedido possível.
   *
   * ⚠️ `Math.abs` porque despesa é negativa: comparar o total com sinal contra
   * `n` aprovaria −5 em 3 parcelas (−5 < 3) — o caso que se quer barrar.
   */
  if (Math.abs(total) < n) {
    throw new ErroDeDominio(
      `valor total de ${formatarBRL(total)} é pequeno demais para ${n} parcelas: `
      + 'cada parcela precisa de ao menos 1 centavo',
      { campo: 'numero_parcelas' },
    );
  }

  const primeira = exigirDataISO(entrada.data_primeira_parcela, 'data da primeira parcela');

  const conta = db.prepare('SELECT * FROM contas WHERE conta_id = ?').get(Number(entrada.conta_id));
  if (!conta) throw new ErroDeDominio('conta não encontrada', { campo: 'conta_id' });

  let categoriaId = entrada.categoria_id ? Number(entrada.categoria_id) : null;
  if (categoriaId && !db.prepare('SELECT 1 FROM categorias WHERE categoria_id = ?').get(categoriaId)) {
    throw new ErroDeDominio('categoria não encontrada', { campo: 'categoria_id' });
  }

  // Regra 6.1: a soma das partes é EXATAMENTE o total. O residual vai para a
  // última parcela (ADR-0004).
  const valores = ratear(total, n);
  const agora = new Date().toISOString();

  // Tags valem para o parcelamento inteiro, e portanto para cada parcela: o
  // formulário de lançamento é o MESMO, e uma tag que some ao marcar "parcelar"
  // seria perda silenciosa de dado do usuário.
  const tags = Array.isArray(entrada.tags) ? entrada.tags.map(String).filter((s) => s.trim()) : [];

  return transacao(db, () => {
    const r = db.prepare(
      `INSERT INTO parcelamentos (descricao, valor_total_centavos, numero_parcelas, data_primeira_parcela,
                                  conta_id, categoria_id, observacao, criado_em, atualizado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(descricao, total, n, primeira, conta.conta_id, categoriaId,
      limitarTexto(String(entrada.observacao ?? ''), 'observacao', { rotulo: 'observação' }), agora, agora);
    const parcelamentoId = Number(r.lastInsertRowid);

    const inserir = db.prepare(
      `INSERT INTO transacoes (conta_id, data, data_caixa, descricao_original, descricao, valor_centavos,
                               categoria_id, categoria_manual, contraparte, metodo, origem, hash_dedupe,
                               conciliado, observacao, parcelamento_id, parcela_numero, parcela_total,
                               criado_em, atualizado_em)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, 0, '', ?, ?, ?, ?, ?)`,
    );

    for (let i = 0; i < n; i++) {
      // Competência da parcela i é o mês da primeira + i. `somarMeses` satura
      // no fim do mês: 31/01 + 1 é 28/02, não 03/03.
      const data = somarMeses(primeira, i);
      const texto = `${descricao} — ${i + 1}/${n}`;
      const inserida = inserir.run(
        conta.conta_id, data, texto, texto, valores[i], categoriaId, categoriaId ? 1 : 0,
        limitarTexto(String(entrada.contraparte ?? ''), 'contraparte'), conta.tipo === 'cartao_credito' ? 'credito' : (entrada.metodo ?? null),
        hashDedupe({ contaId: conta.conta_id, data, valorCentavos: valores[i], descricaoOriginal: texto, nonce: crypto.randomUUID() }),
        parcelamentoId, i + 1, n, agora, agora,
      );
      if (tags.length) aplicarTags(db, Number(inserida.lastInsertRowid), tags);
    }

    // Cartão: cada parcela precisa cair na fatura do seu mês.
    if (conta.tipo === 'cartao_credito') vincularParcelasAFaturas(db, conta, parcelamentoId, hoje);

    const criado = porId(db, parcelamentoId);
    if (criado.soma_parcelas !== total) {
      // Invariante da regra 6.5. Se cair aqui, é bug — não arredonde por cima.
      throw new ErroDeDominio(`soma das parcelas (${criado.soma_parcelas}) difere do total (${total})`, { status: 500 });
    }

    registrar(db, {
      entidade: 'parcelamento',
      entidadeId: parcelamentoId,
      acao: 'criar',
      depois: { descricao, valor_total_centavos: total, numero_parcelas: n, primeira_parcela: primeira },
      contexto,
    });
    return criado;
  });
}

/**
 * Converte um lançamento JÁ REGISTRADO à vista em parcelamento de N vezes.
 *
 * Existe porque o caso real é esse: a compra é lançada primeiro, e só depois se
 * lembra de que foi dividida no crédito. O valor do lançamento vira o TOTAL, a
 * data dele vira a competência da primeira parcela, e o original é REMOVIDO —
 * não somado às parcelas, o que contaria a compra duas vezes.
 *
 * Recusa em três situações, e nenhuma delas é conservadorismo:
 *  - já é parcela: reparcelar reescreveria um total que não é o dele;
 *  - conciliado: o extrato já bateu com aquela linha (regra 6.10);
 *  - transferência ou pagamento de fatura: não são compra (regras 6.2 e 6.3).
 */
export function parcelar(db, transacaoId, { numero_parcelas: n, hoje = hojeISO() } = {}) {
  const t = transacaoPorId(db, Number(transacaoId));
  if (!t) throw new ErroDeDominio('lançamento não encontrado', { status: 404 });
  if (t.parcelamento_id) {
    throw new ErroDeDominio('este lançamento já é parcela de um parcelamento', { status: 409 });
  }
  if (t.conciliado === 1) {
    throw new ErroDeDominio(
      'lançamento conciliado com o extrato não pode ser reescrito; desconcilie antes',
      { status: 409 },
    );
  }
  if (t.transferencia_par_id !== null || t.pagamento_de_fatura_id !== null) {
    throw new ErroDeDominio('transferência e pagamento de fatura não são compra parcelada', { status: 409 });
  }

  return transacao(db, () => {
    const criado = criar(db, {
      // A descrição base é a do lançamento; `criar` acrescenta o " — i/N".
      descricao: t.descricao,
      // O sinal do lançamento manda: uma venda a prazo continua receita.
      tipo: t.valor_centavos > 0 ? 'receita' : 'despesa',
      valor_total_centavos: t.valor_centavos,
      numero_parcelas: n,
      data_primeira_parcela: t.data,
      conta_id: t.conta_id,
      categoria_id: t.categoria_id,
      contraparte: t.contraparte,
      metodo: t.metodo,
      observacao: t.observacao,
      tags: (t.tags ?? []).map((x) => x.nome),
    }, { hoje, contexto: `parcelamento criado a partir do lançamento ${t.transacao_id} (regra 6.5)` });

    excluirTransacao(db, t.transacao_id, {
      contexto: `substituído pelas ${n} parcelas do parcelamento ${criado.parcelamento_id}`,
    });

    return criado;
  });
}

function vincularParcelasAFaturas(db, conta, parcelamentoId, hoje) {
  const parcelas = db.prepare('SELECT transacao_id, data FROM transacoes WHERE parcelamento_id = ?').all(parcelamentoId);
  for (const p of parcelas) {
    const mesRef = faturaDaCompra(p.data, conta.dia_fechamento);
    const fatura = garantirFatura(db, conta.conta_id, mesRef, { hoje });
    db.prepare('UPDATE transacoes SET fatura_id = ?, data_caixa = ? WHERE transacao_id = ?')
      .run(fatura.fatura_id, fatura.data_vencimento, p.transacao_id);
  }
}

/**
 * Edita o parcelamento propagando SOMENTE para parcelas futuras e não
 * conciliadas. O passado não é reescrito — se ele estivesse errado, a correção
 * é lançamento a lançamento, com registro em auditoria.
 */
export function atualizar(db, id, mudancas, { hoje = hojeISO() } = {}) {
  const antes = porId(db, id);
  if (!antes) throw new ErroDeDominio('parcelamento não encontrado', { status: 404 });

  const editaveis = {};
  if (mudancas.descricao !== undefined) {
    const d = limitarTexto(String(mudancas.descricao).trim(), 'descricao', { rotulo: 'descrição' });
    if (!d) throw new ErroDeDominio('descrição não pode ficar vazia', { campo: 'descricao' });
    editaveis.descricao = d;
  }
  if (mudancas.categoria_id !== undefined) {
    const c = mudancas.categoria_id ? Number(mudancas.categoria_id) : null;
    if (c !== null && !db.prepare('SELECT 1 FROM categorias WHERE categoria_id = ?').get(c)) {
      throw new ErroDeDominio('categoria não encontrada', { campo: 'categoria_id' });
    }
    editaveis.categoria_id = c;
  }
  if (mudancas.observacao !== undefined) editaveis.observacao = String(mudancas.observacao);

  return transacao(db, () => {
    db.prepare(
      `UPDATE parcelamentos SET descricao = ?, categoria_id = ?, observacao = ?, atualizado_em = ?
        WHERE parcelamento_id = ?`,
    ).run(
      editaveis.descricao ?? antes.descricao,
      editaveis.categoria_id !== undefined ? editaveis.categoria_id : antes.categoria_id,
      editaveis.observacao ?? antes.observacao,
      new Date().toISOString(), antes.parcelamento_id,
    );

    const futuras = antes.parcelas.filter((p) => comparar(p.data, hoje) > 0 && p.conciliado === 0);
    const preservadas = antes.parcelas.length - futuras.length;

    for (const p of futuras) {
      const novaDescricao = editaveis.descricao
        ? `${editaveis.descricao} — ${p.parcela_numero}/${p.parcela_total}`
        : p.descricao;
      db.prepare('UPDATE transacoes SET descricao = ?, categoria_id = ?, categoria_manual = ?, atualizado_em = ? WHERE transacao_id = ?')
        .run(
          novaDescricao,
          editaveis.categoria_id !== undefined ? editaveis.categoria_id : p.categoria_id,
          (editaveis.categoria_id !== undefined ? editaveis.categoria_id : p.categoria_id) ? 1 : 0,
          new Date().toISOString(), p.transacao_id,
        );
    }

    registrar(db, {
      entidade: 'parcelamento',
      entidadeId: antes.parcelamento_id,
      acao: 'atualizar',
      depois: { propagadas: futuras.length, preservadas },
      contexto: 'edição propaga só para parcelas futuras não conciliadas (regra 6.5)',
    });

    return { ...porId(db, antes.parcelamento_id), propagadas: futuras.length, preservadas };
  });
}

export function excluir(db, id) {
  const antes = porId(db, id);
  if (!antes) throw new ErroDeDominio('parcelamento não encontrado', { status: 404 });

  const conciliadas = antes.parcelas.filter((p) => p.conciliado === 1);
  if (conciliadas.length > 0) {
    throw new ErroDeDominio(
      `${conciliadas.length} parcela(s) já foram conciliadas com o extrato e não podem ser removidas. `
      + 'Desconcilie antes, ou exclua as parcelas restantes uma a uma.',
      { status: 409 },
    );
  }

  return transacao(db, () => {
    for (const p of antes.parcelas) {
      db.prepare('DELETE FROM transacao_tags WHERE transacao_id = ?').run(p.transacao_id);
      db.prepare('DELETE FROM transacoes WHERE transacao_id = ?').run(p.transacao_id);
    }
    db.prepare('DELETE FROM parcelamentos WHERE parcelamento_id = ?').run(antes.parcelamento_id);
    registrar(db, {
      entidade: 'parcelamento',
      entidadeId: antes.parcelamento_id,
      acao: 'excluir',
      antes: { descricao: antes.descricao, parcelas: antes.parcelas.length },
    });
    return { excluido: true, parcelas_removidas: antes.parcelas.length };
  });
}

/**
 * Agrupa transações importadas que são parcelas do mesmo parcelamento.
 * A fatura em PDF é a única fonte confiável de "3/10" (secao 7.2), e o
 * importador já extrai `parcela_numero`/`parcela_total` quando reconhece.
 */
export function detectarNaoAgrupadas(db, contaId) {
  return db
    .prepare(
      `SELECT descricao_original, parcela_total, count(*) AS encontradas,
              min(data) AS primeira, max(data) AS ultima, sum(valor_centavos) AS soma
         FROM transacoes
        WHERE conta_id = ? AND parcela_total IS NOT NULL AND parcelamento_id IS NULL
        GROUP BY replace(descricao_original, parcela_numero || '/' || parcela_total, ''), parcela_total
        ORDER BY primeira DESC`,
    )
    .all(Number(contaId));
}
