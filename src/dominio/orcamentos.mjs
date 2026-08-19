/**
 * orcamentos.mjs — orçamento por categoria e mês (secao 7.5).
 *
 * Duas coisas que este módulo NÃO faz, de propósito:
 *
 *  1. Não guarda "quanto já gastei". Esse número sai de `transacoes` toda vez
 *     que é pedido (regra 6.9). Um contador incrementado a cada lançamento
 *     seria um total derivado de outro total, e divergiria em silêncio na
 *     primeira exclusão.
 *  2. Não guarda o saldo acumulado do rollover. Ele é RECALCULADO desde o
 *     primeiro mês orçado daquela categoria, sempre. Guardar o acumulado
 *     significaria que editar um orçamento de três meses atrás deixaria o
 *     acumulado de hoje errado, sem aviso.
 *
 * O alerta de RITMO compara duas frações: quanto do orçamento foi gasto e
 * quanto do mês já passou. "70% do orçamento com 40% do mês decorrido" é o
 * aviso que chega a tempo de mudar o comportamento.
 */
import { transacao } from '../core/db.mjs';
import {
  exigirMesISO, hojeISO, mesDe, primeiroDiaDoMes, ultimoDiaDoMesISO,
  somarMesesNoMes, comparar, diffDias,
} from '../core/datas.mjs';
import { ehCentavosValidos } from '../core/money.mjs';
import { registrar } from './auditoria.mjs';
import { ErroDeDominio, limitarTexto } from './contas.mjs';

/** Teto de meses que o rollover retrocede. Sem ele, um banco antigo varre tudo. */
const MAX_MESES_ROLLOVER = 36;

export function definir(db, entrada) {
  const mes = exigirMesISO(entrada.mes, 'mês do orçamento');

  const categoriaId = Number(entrada.categoria_id);
  const categoria = db.prepare('SELECT * FROM categorias WHERE categoria_id = ?').get(categoriaId);
  if (!categoria) throw new ErroDeDominio('categoria não encontrada', { campo: 'categoria_id' });
  if (categoria.tipo !== 'despesa') {
    throw new ErroDeDominio(
      `"${categoria.nome}" é do tipo "${categoria.tipo}". Orçamento é teto de GASTO — só faz sentido em categoria de despesa.`,
      { campo: 'categoria_id' },
    );
  }

  const valor = entrada.valor_centavos;
  if (!ehCentavosValidos(valor) || valor <= 0) {
    throw new ErroDeDominio('o valor do orçamento precisa ser centavos inteiros positivos', { campo: 'valor_centavos' });
  }

  const rollover = entrada.rollover ? 1 : 0;
  const agora = new Date().toISOString();

  return transacao(db, () => {
    db.prepare(
      `INSERT INTO orcamentos (categoria_id, mes, valor_centavos, rollover, observacao, criado_em, atualizado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (categoria_id, mes) DO UPDATE SET
         valor_centavos = excluded.valor_centavos,
         rollover       = excluded.rollover,
         observacao     = excluded.observacao,
         atualizado_em  = excluded.atualizado_em`,
    ).run(categoriaId, mes, valor, rollover,
      limitarTexto(String(entrada.observacao ?? ''), 'observacao', { rotulo: 'observação' }), agora, agora);

    const salvo = db.prepare('SELECT * FROM orcamentos WHERE categoria_id = ? AND mes = ?').get(categoriaId, mes);
    registrar(db, { entidade: 'orcamento', entidadeId: salvo.orcamento_id, acao: 'atualizar', depois: salvo });
    return salvo;
  });
}

export function excluir(db, id) {
  const antes = db.prepare('SELECT * FROM orcamentos WHERE orcamento_id = ?').get(Number(id));
  if (!antes) throw new ErroDeDominio('orçamento não encontrado', { status: 404 });
  return transacao(db, () => {
    db.prepare('DELETE FROM orcamentos WHERE orcamento_id = ?').run(antes.orcamento_id);
    registrar(db, { entidade: 'orcamento', entidadeId: antes.orcamento_id, acao: 'excluir', antes });
    return { excluido: true };
  });
}

/** Copia os orçamentos de um mês para outro. Não sobrescreve o que já existe. */
export function copiarMes(db, { de, para }) {
  exigirMesISO(de, 'mês de origem');
  exigirMesISO(para, 'mês de destino');
  if (de === para) throw new ErroDeDominio('origem e destino são o mesmo mês', { campo: 'para' });

  const origem = db.prepare('SELECT * FROM orcamentos WHERE mes = ?').all(de);
  if (origem.length === 0) throw new ErroDeDominio(`não há orçamento em ${de} para copiar`, { status: 409 });

  const agora = new Date().toISOString();
  return transacao(db, () => {
    let copiados = 0;
    for (const o of origem) {
      const existe = db.prepare('SELECT 1 FROM orcamentos WHERE categoria_id = ? AND mes = ?').get(o.categoria_id, para);
      if (existe) continue;
      db.prepare(
        `INSERT INTO orcamentos (categoria_id, mes, valor_centavos, rollover, observacao, criado_em, atualizado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(o.categoria_id, para, o.valor_centavos, o.rollover, o.observacao, agora, agora);
      copiados += 1;
    }
    registrar(db, { entidade: 'orcamento', acao: 'criar', depois: { de, para, copiados }, contexto: 'cópia de mês' });
    return { copiados, ignorados: origem.length - copiados };
  });
}

/**
 * Quanto foi gasto numa categoria num mês.
 *
 * Sai de `v_transacoes` com `conta_no_resultado = 1` — transferência e
 * pagamento de fatura ficam de fora (regras 6.2 e 6.3), senão pagar a fatura
 * estouraria o orçamento de qualquer categoria que ela tocasse.
 *
 * Inclui as subcategorias: orçar "Alimentação" tem de cobrir "Restaurante".
 */
export function gastoDaCategoria(db, categoriaId, mes, { regime = 'competencia' } = {}) {
  const coluna = regime === 'caixa' ? 'data_efetiva_caixa' : 'data';
  return Math.abs(db
    .prepare(
      `SELECT ifnull(sum(valor_centavos), 0) AS s FROM v_transacoes
        WHERE conta_no_resultado = 1 AND valor_centavos < 0
          AND substr(${coluna}, 1, 7) = ?
          AND (categoria_id = ?
               OR categoria_id IN (SELECT categoria_id FROM categorias WHERE categoria_pai_id = ?))`,
    )
    .get(mes, Number(categoriaId), Number(categoriaId)).s);
}

/**
 * Saldo que o rollover traz do passado para `mes`.
 *
 * Recalculado desde o primeiro mês orçado da categoria. Positivo é sobra;
 * negativo é estouro carregado adiante. A cadeia quebra em qualquer mês SEM
 * orçamento ou com `rollover = 0`: se eu não orcei aquele mês, não há sobra
 * daquele mês para carregar.
 */
export function saldoAcumulado(db, categoriaId, mes, { regime = 'competencia' } = {}) {
  const primeiro = db
    .prepare('SELECT min(mes) AS m FROM orcamentos WHERE categoria_id = ?')
    .get(Number(categoriaId)).m;
  if (!primeiro || comparar(primeiroDiaDoMes(primeiro), primeiroDiaDoMes(mes)) >= 0) return 0;

  let acumulado = 0;
  let cursor = primeiro;
  for (let i = 0; i < MAX_MESES_ROLLOVER && cursor !== mes; i++) {
    const o = db.prepare('SELECT * FROM orcamentos WHERE categoria_id = ? AND mes = ?').get(Number(categoriaId), cursor);
    if (!o || o.rollover !== 1) acumulado = 0;
    else acumulado += o.valor_centavos - gastoDaCategoria(db, categoriaId, cursor, { regime });
    cursor = somarMesesNoMes(cursor, 1);
  }
  return acumulado;
}

/**
 * Situação de todos os orçamentos de um mês.
 *
 * `fracao_do_mes` é quanto do mês já passou — 0 antes do primeiro dia, 1 depois
 * do último. É contra ela que o alerta de ritmo compara.
 */
export function situacao(db, mes, { hoje = hojeISO(), regime = 'competencia' } = {}) {
  exigirMesISO(mes);

  const fracaoMes = fracaoDecorrida(mes, hoje);
  const linhas = db
    .prepare(
      `SELECT o.*, c.nome AS categoria_nome, c.essencial, c.cor,
              p.nome AS categoria_pai_nome
         FROM orcamentos o
         JOIN categorias c ON c.categoria_id = o.categoria_id
         LEFT JOIN categorias p ON p.categoria_id = c.categoria_pai_id
        WHERE o.mes = ?
        ORDER BY c.nome`,
    )
    .all(mes);

  const itens = linhas.map((o) => {
    const gasto = gastoDaCategoria(db, o.categoria_id, mes, { regime });
    const acumulado = o.rollover === 1 ? saldoAcumulado(db, o.categoria_id, mes, { regime }) : 0;
    const disponivel = o.valor_centavos + acumulado;
    const restante = disponivel - gasto;
    const fracaoGasta = disponivel > 0 ? gasto / disponivel : gasto > 0 ? Infinity : 0;

    return {
      orcamento_id: o.orcamento_id,
      categoria_id: o.categoria_id,
      categoria_nome: o.categoria_nome,
      categoria_pai_nome: o.categoria_pai_nome,
      essencial: o.essencial,
      mes,
      rollover: o.rollover,
      orcado_centavos: o.valor_centavos,
      rollover_centavos: acumulado,
      disponivel_centavos: disponivel,
      gasto_centavos: gasto,
      restante_centavos: restante,
      fracao_gasta: Number.isFinite(fracaoGasta) ? Math.round(fracaoGasta * 1000) / 1000 : null,
      situacao: classificar(fracaoGasta, fracaoMes),
      observacao: o.observacao,
    };
  });

  const orcado = itens.reduce((s, x) => s + x.disponivel_centavos, 0);
  const gasto = itens.reduce((s, x) => s + x.gasto_centavos, 0);

  return {
    mes,
    regime,
    fracao_do_mes: Math.round(fracaoMes * 1000) / 1000,
    dias_restantes: diasRestantes(mes, hoje),
    total_orcado_centavos: orcado,
    total_gasto_centavos: gasto,
    total_restante_centavos: orcado - gasto,
    // Gasto do mês que não está sob orçamento nenhum. Sem esta linha, um mês
    // "dentro do orçamento" pode ter estourado por fora dele.
    gasto_sem_orcamento_centavos: gastoForaDoOrcamento(db, mes, itens.map((x) => x.categoria_id), { regime }),
    itens,
  };
}

/**
 * Classificação do ritmo. `estourado` vem primeiro porque é o único estado em
 * que a fração do mês já não importa.
 */
function classificar(fracaoGasta, fracaoMes) {
  if (fracaoGasta === null || !Number.isFinite(fracaoGasta)) return 'estourado';
  if (fracaoGasta > 1) return 'estourado';
  if (fracaoGasta >= 1) return 'no_limite';
  // 15 pontos de folga: sem isso, todo dia 2 com uma compra vira alarme.
  if (fracaoGasta > fracaoMes + 0.15) return 'acelerado';
  return 'no_ritmo';
}

function fracaoDecorrida(mes, hoje) {
  const inicio = primeiroDiaDoMes(mes);
  const fim = ultimoDiaDoMesISO(mes);
  if (comparar(hoje, inicio) < 0) return 0;
  if (comparar(hoje, fim) >= 0) return 1;
  const total = diffDias(inicio, fim) + 1;
  return (diffDias(inicio, hoje) + 1) / total;
}

function diasRestantes(mes, hoje) {
  const fim = ultimoDiaDoMesISO(mes);
  if (comparar(hoje, fim) >= 0) return 0;
  if (comparar(hoje, primeiroDiaDoMes(mes)) < 0) return diffDias(primeiroDiaDoMes(mes), fim) + 1;
  return diffDias(hoje, fim);
}

function gastoForaDoOrcamento(db, mes, categoriasOrcadas, { regime }) {
  const coluna = regime === 'caixa' ? 'data_efetiva_caixa' : 'data';
  // Uma categoria filha está coberta se ela OU o pai dela foi orçado.
  const cobertas = new Set(categoriasOrcadas.map(Number));
  for (const id of categoriasOrcadas) {
    for (const f of db.prepare('SELECT categoria_id FROM categorias WHERE categoria_pai_id = ?').all(Number(id))) {
      cobertas.add(f.categoria_id);
    }
  }
  const lista = [...cobertas];
  const filtro = lista.length ? `AND ifnull(categoria_id, -1) NOT IN (${lista.map(() => '?').join(',')})` : '';
  return Math.abs(db
    .prepare(
      `SELECT ifnull(sum(valor_centavos), 0) AS s FROM v_transacoes
        WHERE conta_no_resultado = 1 AND valor_centavos < 0
          AND substr(${coluna}, 1, 7) = ? ${filtro}`,
    )
    .get(mes, ...lista).s);
}

/** Alertas para o painel: estourados e acelerados do mês corrente. */
export function alertas(db, { hoje = hojeISO(), regime = 'competencia' } = {}) {
  const s = situacao(db, mesDe(hoje), { hoje, regime });
  return {
    mes: s.mes,
    estourados: s.itens.filter((x) => x.situacao === 'estourado'),
    acelerados: s.itens.filter((x) => x.situacao === 'acelerado'),
    fracao_do_mes: s.fracao_do_mes,
    dias_restantes: s.dias_restantes,
  };
}

export function listar(db, { mes = null } = {}) {
  const cond = mes ? 'WHERE o.mes = ?' : '';
  const params = mes ? [mes] : [];
  return db
    .prepare(
      `SELECT o.*, c.nome AS categoria_nome FROM orcamentos o
         JOIN categorias c ON c.categoria_id = o.categoria_id
         ${cond}
        ORDER BY o.mes DESC, c.nome`,
    )
    .all(...params);
}

/** Meses que têm orçamento, para o seletor não oferecer vazio. */
export function mesesComOrcamento(db) {
  return db.prepare('SELECT DISTINCT mes FROM orcamentos ORDER BY mes DESC').all().map((r) => r.mes);
}
