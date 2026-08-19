/**
 * transacoes.mjs — o coração do app.
 *
 * Duas coisas aqui não são negociáveis:
 *
 *  1. Todo total sai de `v_transacoes`, que já aplica as regras 6.2/6.3
 *     (transferência interna e pagamento de fatura fora do resultado).
 *     Nenhum total é derivado de outro total (regra 6.9).
 *  2. A paginação é feita no BANCO. Trazer 50.000 linhas para a memória e
 *     fatiar em JS funciona no teste e morre no uso real.
 */
import { transacao } from '../core/db.mjs';
import { exigirDataISO, ehDataISO, hojeISO, mesDe } from '../core/datas.mjs';
import { ehCentavosValidos, TETO_BRL } from '../core/money.mjs';
import { hashDedupe } from '../importadores/dedupe.mjs';
import { registrar, diferenca } from './auditoria.mjs';
import { ErroDeDominio, limitarTexto } from './contas.mjs';
import { idDeSistema } from './categorias.mjs';
import crypto from 'node:crypto';

export const METODOS = ['pix', 'debito', 'credito', 'boleto', 'ted', 'dinheiro', 'transferencia_interna'];
export const ORIGENS = ['manual', 'ofx', 'csv_conta', 'csv_fatura', 'pdf_fatura', 'recorrencia'];
export const REGIMES = ['competencia', 'caixa'];

// ---------------------------------------------------------------------------
// Consulta
// ---------------------------------------------------------------------------

/**
 * Monta o WHERE do filtro composto. Devolve `{ sql, params }`.
 * Toda comparação é parametrizada — nenhuma concatenação de valor (regra 4.5).
 */
export function montarFiltro(f = {}) {
  const cond = [];
  const params = [];
  const regime = REGIMES.includes(f.regime) ? f.regime : 'competencia';
  const colunaData = regime === 'caixa' ? 'data_efetiva_caixa' : 'data';

  const listaDeIds = (v) => (Array.isArray(v) ? v : [v]).map(Number).filter(Number.isInteger);

  if (f.conta_id !== undefined && f.conta_id !== null && f.conta_id !== '') {
    const ids = listaDeIds(f.conta_id);
    if (ids.length) {
      cond.push(`conta_id IN (${ids.map(() => '?').join(',')})`);
      params.push(...ids);
    }
  }

  if (f.sem_categoria) {
    cond.push('categoria_id IS NULL');
  } else if (f.categoria_id !== undefined && f.categoria_id !== null && f.categoria_id !== '') {
    const ids = listaDeIds(f.categoria_id);
    if (ids.length) {
      // Filtrar por categoria pai inclui as filhas — é o que a tela promete.
      //
      // `categoria_exata` desliga isso, e existe porque nem toda tela agrega
      // igual: o relatório `por_categoria` soma as filhas dentro do pai (a
      // inclusão CASA com a linha), mas `receita_para_categoria` agrupa por
      // `categoria_id` cru, uma linha por categoria. Detalhar a linha do pai
      // com as filhas juntas mostraria mais lançamentos do que a linha conta —
      // o detalhe divergindo do total que ele explica.
      cond.push(f.categoria_exata
        ? `categoria_id IN (${ids.map(() => '?').join(',')})`
        : `(categoria_id IN (${ids.map(() => '?').join(',')})
            OR categoria_id IN (SELECT categoria_id FROM categorias WHERE categoria_pai_id IN (${ids.map(() => '?').join(',')})))`);
      params.push(...ids);
      if (!f.categoria_exata) params.push(...ids);
    }
  }

  if (f.de) {
    cond.push(`${colunaData} >= ?`);
    params.push(exigirDataISO(f.de, 'data inicial'));
  }
  if (f.ate) {
    cond.push(`${colunaData} <= ?`);
    params.push(exigirDataISO(f.ate, 'data final'));
  }
  if (f.mes) {
    cond.push(`substr(${colunaData}, 1, 7) = ?`);
    params.push(String(f.mes));
  }

  if (f.valor_min !== undefined && f.valor_min !== null && f.valor_min !== '') {
    cond.push('valor_centavos >= ?');
    params.push(Number(f.valor_min));
  }
  if (f.valor_max !== undefined && f.valor_max !== null && f.valor_max !== '') {
    cond.push('valor_centavos <= ?');
    params.push(Number(f.valor_max));
  }

  if (f.sentido === 'saida') cond.push('valor_centavos < 0');
  if (f.sentido === 'entrada') cond.push('valor_centavos > 0');

  if (f.metodo) {
    cond.push('metodo = ?');
    params.push(String(f.metodo));
  }
  if (f.origem) {
    cond.push('origem = ?');
    params.push(String(f.origem));
  }
  if (f.conciliado === true || f.conciliado === 'true' || f.conciliado === '1') cond.push('conciliado = 1');
  if (f.conciliado === false || f.conciliado === 'false' || f.conciliado === '0') cond.push('conciliado = 0');

  if (f.essencial === true || f.essencial === 'true' || f.essencial === '1') cond.push('categoria_essencial = 1');
  if (f.essencial === false || f.essencial === 'false' || f.essencial === '0') cond.push('ifnull(categoria_essencial, 0) = 0');

  // Só o que conta como receita/despesa: exclui transferência e pagamento
  // de fatura (regras 6.2 e 6.3).
  if (f.apenas_resultado) cond.push('conta_no_resultado = 1');

  if (f.tag_id) {
    const ids = listaDeIds(f.tag_id);
    if (ids.length) {
      cond.push(`transacao_id IN (SELECT transacao_id FROM transacao_tags WHERE tag_id IN (${ids.map(() => '?').join(',')}))`);
      params.push(...ids);
    }
  }

  if (f.busca && String(f.busca).trim()) {
    // FTS5: junção por rowid. `prefixoFts` protege contra sintaxe de query
    // acidental (aspas, NEAR, parênteses) vinda da caixa de busca.
    cond.push('transacao_id IN (SELECT rowid FROM transacoes_fts WHERE transacoes_fts MATCH ?)');
    params.push(consultaFts(String(f.busca)));
  }

  return { where: cond.length ? `WHERE ${cond.join(' AND ')}` : '', params, colunaData, regime };
}

/**
 * Converte texto livre em query FTS5 segura.
 * Cada termo vira uma frase entre aspas com prefixo `*`, e os termos são
 * combinados com AND. Assim `Mercado 12,50` não explode na sintaxe do FTS.
 */
export function consultaFts(texto) {
  const termos = String(texto)
    .replace(/["*(){}:^]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 0)
    .slice(0, 12);
  if (termos.length === 0) return '""';
  return termos.map((t) => `"${t}"*`).join(' AND ');
}

const ORDENS = {
  data: 'data',
  data_caixa: 'data_efetiva_caixa',
  valor: 'valor_centavos',
  descricao: 'descricao',
  conta: 'conta_nome',
  categoria: 'categoria_nome',
  criado_em: 'criado_em',
};

export function listar(db, filtro = {}) {
  const { where, params } = montarFiltro(filtro);

  const colunaOrdem = ORDENS[filtro.ordenar_por] ?? 'data';
  const direcao = String(filtro.ordem ?? 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  const limite = Math.min(Math.max(Number(filtro.limite ?? 200), 1), 2000);
  const deslocamento = Math.max(Number(filtro.deslocamento ?? 0), 0);

  const linhas = db
    .prepare(
      `SELECT * FROM v_transacoes ${where}
        ORDER BY ${colunaOrdem} ${direcao}, transacao_id ${direcao}
        LIMIT ? OFFSET ?`,
    )
    .all(...params, limite, deslocamento);

  const total = db.prepare(`SELECT count(*) AS n FROM v_transacoes ${where}`).get(...params).n;

  return { linhas: linhas.map(comTags(db)), total, limite, deslocamento };
}

function comTags(db) {
  const stmt = db.prepare(
    'SELECT t.tag_id, t.nome, t.cor FROM transacao_tags tt JOIN tags t ON t.tag_id = tt.tag_id WHERE tt.transacao_id = ?',
  );
  return (linha) => ({ ...linha, tags: stmt.all(linha.transacao_id) });
}

/**
 * Totais do conjunto filtrado.
 *
 * Regra 6.9: cada número sai de uma agregação sobre `transacoes`, e nenhum é
 * derivado de outro. `resultado` é somado independentemente, e o teste de
 * propriedade confere que `receitas + despesas === resultado`.
 */
export function totais(db, filtro = {}) {
  const { where, params } = montarFiltro(filtro);
  const r = db
    .prepare(
      `SELECT
         ifnull(sum(CASE WHEN conta_no_resultado = 1 AND valor_centavos > 0 THEN valor_centavos END), 0) AS entradas,
         ifnull(sum(CASE WHEN conta_no_resultado = 1 AND valor_centavos < 0 THEN valor_centavos END), 0) AS saidas,
         ifnull(sum(CASE WHEN conta_no_resultado = 1 THEN valor_centavos END), 0)                        AS resultado,
         ifnull(sum(CASE WHEN conta_no_resultado = 0 THEN valor_centavos END), 0)                        AS transferencias,
         ifnull(sum(CASE WHEN conta_no_resultado = 1 AND categoria_tipo = 'receita' THEN valor_centavos END), 0) AS receitas_categorizadas,
         ifnull(sum(CASE WHEN conta_no_resultado = 1 AND categoria_tipo = 'despesa' THEN valor_centavos END), 0)  AS despesas_categorizadas,
         ifnull(sum(CASE WHEN conta_no_resultado = 1 AND categoria_essencial = 1 AND valor_centavos < 0 THEN valor_centavos END), 0) AS essenciais,
         ifnull(sum(CASE WHEN conta_no_resultado = 1 AND ifnull(categoria_essencial, 0) = 0 AND valor_centavos < 0 THEN valor_centavos END), 0) AS discricionarios,
         count(*) AS quantidade,
         ifnull(sum(CASE WHEN categoria_id IS NULL THEN 1 END), 0) AS sem_categoria,
         ifnull(sum(CASE WHEN conciliado = 0 THEN 1 END), 0)       AS nao_conciliadas
       FROM v_transacoes ${where}`,
    )
    .get(...params);
  return r;
}

export function porId(db, id) {
  const linha = db.prepare('SELECT * FROM v_transacoes WHERE transacao_id = ?').get(id);
  return linha ? comTags(db)(linha) : null;
}

// ---------------------------------------------------------------------------
// Escrita
// ---------------------------------------------------------------------------

function validar(db, entrada, { atual = null } = {}) {
  const t = {};

  const contaId = Number(entrada.conta_id ?? atual?.conta_id);
  if (!Number.isInteger(contaId)) throw new ErroDeDominio('conta é obrigatória', { campo: 'conta_id' });
  const conta = db.prepare('SELECT * FROM contas WHERE conta_id = ?').get(contaId);
  if (!conta) throw new ErroDeDominio('conta não encontrada', { campo: 'conta_id' });
  t.conta_id = contaId;

  t.data = exigirDataISO(entrada.data ?? atual?.data ?? hojeISO(), 'data');

  const dataCaixa = entrada.data_caixa === undefined ? atual?.data_caixa ?? null : entrada.data_caixa;
  if (dataCaixa !== null && dataCaixa !== '' && dataCaixa !== undefined) {
    t.data_caixa = exigirDataISO(dataCaixa, 'data de caixa');
  } else {
    t.data_caixa = null;
  }

  const valor = entrada.valor_centavos ?? atual?.valor_centavos;
  if (!ehCentavosValidos(valor)) {
    throw new ErroDeDominio(
      `valor precisa ser centavos inteiros, entre -${TETO_BRL} e ${TETO_BRL}`,
      { campo: 'valor_centavos' },
    );
  }
  if (valor === 0) throw new ErroDeDominio('valor zero não é um lançamento', { campo: 'valor_centavos' });
  t.valor_centavos = valor;

  const descricao = limitarTexto(String(entrada.descricao ?? atual?.descricao ?? '').trim(), 'descricao', { rotulo: 'descrição' });
  if (!descricao) throw new ErroDeDominio('descrição é obrigatória', { campo: 'descricao' });
  t.descricao = descricao;

  // `descricao_original` só é definida na criação e nunca mais muda.
  t.descricao_original = atual
    ? atual.descricao_original
    : limitarTexto(String(entrada.descricao_original ?? descricao).trim(), 'descricao_original', { rotulo: 'descrição original' });

  const catId = entrada.categoria_id === undefined ? atual?.categoria_id ?? null : entrada.categoria_id;
  if (catId !== null && catId !== '' && catId !== undefined) {
    const cat = db.prepare('SELECT * FROM categorias WHERE categoria_id = ?').get(Number(catId));
    if (!cat) throw new ErroDeDominio('categoria não encontrada', { campo: 'categoria_id' });
    t.categoria_id = Number(catId);
  } else {
    t.categoria_id = null;
  }

  const metodo = entrada.metodo === undefined ? atual?.metodo ?? null : entrada.metodo;
  if (metodo && !METODOS.includes(metodo)) throw new ErroDeDominio(`método inválido; use um de: ${METODOS.join(', ')}`, { campo: 'metodo' });
  t.metodo = metodo || null;

  const origem = entrada.origem ?? atual?.origem ?? 'manual';
  if (!ORIGENS.includes(origem)) throw new ErroDeDominio(`origem inválida; use uma de: ${ORIGENS.join(', ')}`, { campo: 'origem' });
  t.origem = origem;

  t.contraparte = limitarTexto(String(entrada.contraparte ?? atual?.contraparte ?? '').trim(), 'contraparte');
  t.observacao = limitarTexto(String(entrada.observacao ?? atual?.observacao ?? '').trim(), 'observacao', { rotulo: 'observação' });
  t.conciliado = (entrada.conciliado ?? atual?.conciliado ?? 0) ? 1 : 0;
  t.fitid = entrada.fitid ?? atual?.fitid ?? null;

  // Compra internacional (regra 6.6): guardados separados, nunca fundidos.
  t.valor_original = entrada.valor_original ?? atual?.valor_original ?? null;
  t.moeda_original = entrada.moeda_original ? String(entrada.moeda_original).toUpperCase() : atual?.moeda_original ?? null;
  t.cotacao = entrada.cotacao ?? atual?.cotacao ?? null;
  t.iof_centavos = entrada.iof_centavos ?? atual?.iof_centavos ?? null;
  if (t.iof_centavos !== null && !ehCentavosValidos(t.iof_centavos)) {
    throw new ErroDeDominio(`IOF precisa ser centavos inteiros, no máximo ${TETO_BRL}`, { campo: 'iof_centavos' });
  }

  // Categorização manual: quando o usuário informa a categoria, a marca fica.
  // Regra automática NUNCA sobrescreve isso (secao 5).
  if (entrada.categoria_id !== undefined) t.categoria_manual = t.categoria_id !== null ? 1 : 0;
  else t.categoria_manual = atual?.categoria_manual ?? 0;

  return t;
}

export function criar(db, entrada, { contexto = '' } = {}) {
  const t = validar(db, entrada);
  const agora = new Date().toISOString();

  // Lançamento manual precisa de nonce: dois cafés de R$ 8,00 no mesmo dia são
  // dois eventos, não uma duplicata. Ver dedupe.mjs.
  const nonce = entrada.hash_dedupe ? null : t.origem === 'manual' ? crypto.randomUUID() : null;
  const hash = entrada.hash_dedupe
    ?? hashDedupe({
      contaId: t.conta_id,
      data: t.data,
      valorCentavos: t.valor_centavos,
      descricaoOriginal: t.descricao_original,
      fitid: t.fitid,
      nonce,
    });

  return transacao(db, () => {
    let id;
    try {
      const r = db
        .prepare(
          `INSERT INTO transacoes (conta_id, data, data_caixa, descricao_original, descricao, valor_centavos,
                                   categoria_id, categoria_manual, contraparte, metodo, origem, hash_dedupe,
                                   fitid, conciliado, observacao, valor_original, moeda_original, cotacao,
                                   iof_centavos, criado_em, atualizado_em)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          t.conta_id, t.data, t.data_caixa, t.descricao_original, t.descricao, t.valor_centavos,
          t.categoria_id, t.categoria_manual, t.contraparte, t.metodo, t.origem, hash,
          t.fitid, t.conciliado, t.observacao, t.valor_original, t.moeda_original, t.cotacao,
          t.iof_centavos, agora, agora,
        );
      id = Number(r.lastInsertRowid);
    } catch (e) {
      if (/UNIQUE/i.test(e.message)) {
        throw new ErroDeDominio('este lançamento já existe nesta conta (mesma identidade de deduplicação)', { status: 409 });
      }
      throw e;
    }

    if (Array.isArray(entrada.tags)) aplicarTags(db, id, entrada.tags);

    const criada = porId(db, id);
    registrar(db, { entidade: 'transacao', entidadeId: id, acao: 'criar', depois: criada, contexto });
    return criada;
  });
}

export function atualizar(db, id, entrada, { contexto = '' } = {}) {
  const antes = porId(db, id);
  if (!antes) throw new ErroDeDominio('lançamento não encontrado', { status: 404 });

  const t = validar(db, entrada, { atual: antes });

  return transacao(db, () => {
    db.prepare(
      `UPDATE transacoes SET conta_id = ?, data = ?, data_caixa = ?, descricao = ?, valor_centavos = ?,
                             categoria_id = ?, categoria_manual = ?, contraparte = ?, metodo = ?,
                             conciliado = ?, observacao = ?, valor_original = ?, moeda_original = ?,
                             cotacao = ?, iof_centavos = ?, atualizado_em = ?
        WHERE transacao_id = ?`,
    ).run(
      t.conta_id, t.data, t.data_caixa, t.descricao, t.valor_centavos, t.categoria_id, t.categoria_manual,
      t.contraparte, t.metodo, t.conciliado, t.observacao, t.valor_original, t.moeda_original,
      t.cotacao, t.iof_centavos, new Date().toISOString(), id,
    );

    if (Array.isArray(entrada.tags)) aplicarTags(db, id, entrada.tags);

    const depois = porId(db, id);
    registrar(db, { entidade: 'transacao', entidadeId: id, acao: 'atualizar', antes: diferenca(antes, depois), depois, contexto });
    return depois;
  });
}

export function excluir(db, id, { contexto = '' } = {}) {
  const antes = porId(db, id);
  if (!antes) throw new ErroDeDominio('lançamento não encontrado', { status: 404 });

  return transacao(db, () => {
    // Um par de transferência não pode ficar apontando para o vazio.
    db.prepare('UPDATE transacoes SET transferencia_par_id = NULL WHERE transferencia_par_id = ?').run(id);
    db.prepare('UPDATE transacoes SET estorno_de_id = NULL WHERE estorno_de_id = ?').run(id);
    db.prepare('DELETE FROM transacao_tags WHERE transacao_id = ?').run(id);
    db.prepare('DELETE FROM transacoes WHERE transacao_id = ?').run(id);
    registrar(db, { entidade: 'transacao', entidadeId: id, acao: 'excluir', antes, contexto });
    return { excluida: true, transacao: antes };
  });
}

/** Ação em lote: categorizar, conciliar, marcar método, aplicar tag. */
export function emLote(db, ids, mudancas, { contexto = 'acao em lote' } = {}) {
  const lista = (Array.isArray(ids) ? ids : [ids]).map(Number).filter(Number.isInteger);
  if (lista.length === 0) throw new ErroDeDominio('nenhum lançamento selecionado');

  return transacao(db, () => {
    const alteradas = [];
    for (const id of lista) alteradas.push(atualizar(db, id, mudancas, { contexto }));
    return { alteradas: alteradas.length, transacoes: alteradas };
  });
}

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

export function aplicarTags(db, transacaoId, nomes) {
  db.prepare('DELETE FROM transacao_tags WHERE transacao_id = ?').run(transacaoId);
  for (const bruto of nomes) {
    const nome = limitarTexto(String(bruto).trim(), 'tag');
    if (!nome) continue;
    let tag = db.prepare('SELECT tag_id FROM tags WHERE nome = ?').get(nome);
    if (!tag) {
      const r = db.prepare('INSERT INTO tags (nome, cor, criado_em) VALUES (?, \'\', ?)').run(nome, new Date().toISOString());
      tag = { tag_id: Number(r.lastInsertRowid) };
    }
    db.prepare('INSERT OR IGNORE INTO transacao_tags (transacao_id, tag_id) VALUES (?, ?)').run(transacaoId, tag.tag_id);
  }
}

export function listarTags(db) {
  return db
    .prepare(
      `SELECT t.*, (SELECT count(*) FROM transacao_tags tt WHERE tt.tag_id = t.tag_id) AS usos
         FROM tags t ORDER BY t.nome`,
    )
    .all();
}

// ---------------------------------------------------------------------------
// Autocomplete — alimenta o formulário rápido (secao 7.2)
// ---------------------------------------------------------------------------

export function sugestoes(db, termo, limite = 8) {
  const t = `%${String(termo ?? '').trim().toLowerCase()}%`;
  return db
    .prepare(
      `SELECT descricao, contraparte, categoria_id, metodo, count(*) AS vezes
         FROM transacoes
        WHERE lower(descricao) LIKE ? OR lower(contraparte) LIKE ?
        GROUP BY lower(descricao), categoria_id
        ORDER BY vezes DESC, max(data) DESC
        LIMIT ?`,
    )
    .all(t, t, limite);
}

/** Meses que têm lançamento, para o seletor de período não oferecer vazio. */
export function mesesComMovimento(db, regime = 'competencia') {
  const coluna = regime === 'caixa' ? 'ifnull(data_caixa, data)' : 'data';
  return db
    .prepare(`SELECT DISTINCT substr(${coluna}, 1, 7) AS mes FROM transacoes ORDER BY mes DESC`)
    .all()
    .map((r) => r.mes);
}

export { mesDe, ehDataISO, idDeSistema };
