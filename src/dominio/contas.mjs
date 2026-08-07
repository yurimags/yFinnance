/**
 * contas.mjs — CRUD de contas e saldos.
 *
 * Regra 4.5: saldo NUNCA é coluna. Vem sempre da view `v_saldos`, que soma
 * `transacoes`. Um saldo denormalizado é um número que pode divergir, e
 * divergir em silêncio é o que este app recusa.
 */
import { transacao } from '../core/db.mjs';
import { exigirDataISO, hojeISO } from '../core/datas.mjs';
import { ehCentavosValidos } from '../core/money.mjs';
import { registrar, diferenca } from './auditoria.mjs';

export class ErroDeDominio extends Error {
  constructor(mensagem, { status = 400, campo = null } = {}) {
    super(mensagem);
    this.name = 'ErroDeDominio';
    this.status = status;
    this.campo = campo;
  }
}

export const TIPOS = ['conta_corrente', 'cartao_credito', 'dinheiro', 'investimento', 'poupanca', 'outro'];

function validar(entrada, { parcial = false } = {}) {
  const c = {};

  if (!parcial || entrada.nome !== undefined) {
    const nome = String(entrada.nome ?? '').trim();
    if (!nome) throw new ErroDeDominio('nome da conta é obrigatório', { campo: 'nome' });
    if (nome.length > 80) throw new ErroDeDominio('nome muito longo (máx. 80)', { campo: 'nome' });
    c.nome = nome;
  }

  if (!parcial || entrada.tipo !== undefined) {
    if (!TIPOS.includes(entrada.tipo)) {
      throw new ErroDeDominio(`tipo inválido; use um de: ${TIPOS.join(', ')}`, { campo: 'tipo' });
    }
    c.tipo = entrada.tipo;
  }

  if (!parcial || entrada.instituicao !== undefined) c.instituicao = String(entrada.instituicao ?? '').trim();

  if (!parcial || entrada.saldo_inicial_centavos !== undefined) {
    const v = entrada.saldo_inicial_centavos ?? 0;
    if (!ehCentavosValidos(v)) throw new ErroDeDominio('saldo inicial precisa ser centavos inteiros', { campo: 'saldo_inicial_centavos' });
    c.saldo_inicial_centavos = v;
  }

  if (!parcial || entrada.data_saldo_inicial !== undefined) {
    c.data_saldo_inicial = exigirDataISO(entrada.data_saldo_inicial ?? hojeISO(), 'data do saldo inicial');
  }

  if (!parcial || entrada.moeda !== undefined) {
    const m = String(entrada.moeda ?? 'BRL').toUpperCase();
    if (m.length !== 3) throw new ErroDeDominio('moeda precisa ter 3 letras (ex.: BRL)', { campo: 'moeda' });
    c.moeda = m;
  }

  if (entrada.arquivada !== undefined) c.arquivada = entrada.arquivada ? 1 : 0;
  if (entrada.cor !== undefined) c.cor = String(entrada.cor ?? '');

  // Campos de cartão. O schema também recusa, mas o erro daqui é legível.
  const tipoFinal = c.tipo ?? entrada.tipo;
  if (tipoFinal === 'cartao_credito') {
    for (const campo of ['dia_fechamento', 'dia_vencimento']) {
      const v = entrada[campo];
      if (!parcial || v !== undefined) {
        const n = Number(v);
        if (!Number.isInteger(n) || n < 1 || n > 31) {
          throw new ErroDeDominio(`${campo} é obrigatório para cartão e deve estar entre 1 e 31`, { campo });
        }
        c[campo] = n;
      }
    }
    if (entrada.limite_total_centavos !== undefined && entrada.limite_total_centavos !== null) {
      const l = entrada.limite_total_centavos;
      if (!ehCentavosValidos(l) || l < 0) throw new ErroDeDominio('limite precisa ser centavos inteiros >= 0', { campo: 'limite_total_centavos' });
      c.limite_total_centavos = l;
    }
  } else if (tipoFinal !== undefined) {
    c.dia_fechamento = null;
    c.dia_vencimento = null;
    c.limite_total_centavos = null;
  }

  return c;
}

export function criar(db, entrada) {
  const c = validar(entrada);
  const agora = new Date().toISOString();

  return transacao(db, () => {
    let id;
    try {
      const r = db
        .prepare(
          `INSERT INTO contas (nome, tipo, instituicao, saldo_inicial_centavos, data_saldo_inicial,
                               moeda, arquivada, dia_fechamento, dia_vencimento, limite_total_centavos,
                               cor, criado_em, atualizado_em)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          c.nome, c.tipo, c.instituicao ?? '', c.saldo_inicial_centavos ?? 0, c.data_saldo_inicial,
          c.moeda ?? 'BRL', c.arquivada ?? 0, c.dia_fechamento ?? null, c.dia_vencimento ?? null,
          c.limite_total_centavos ?? null, c.cor ?? '', agora, agora,
        );
      id = Number(r.lastInsertRowid);
    } catch (e) {
      if (/UNIQUE/i.test(e.message)) throw new ErroDeDominio(`já existe uma conta chamada "${c.nome}"`, { status: 409, campo: 'nome' });
      throw e;
    }
    const criada = porId(db, id);
    registrar(db, { entidade: 'conta', entidadeId: id, acao: 'criar', depois: criada });
    return criada;
  });
}

export function atualizar(db, id, entrada) {
  const antes = porId(db, id);
  if (!antes) throw new ErroDeDominio('conta não encontrada', { status: 404 });

  const c = validar({ ...antes, ...entrada }, { parcial: false });
  const agora = new Date().toISOString();

  return transacao(db, () => {
    try {
      db.prepare(
        `UPDATE contas SET nome = ?, tipo = ?, instituicao = ?, saldo_inicial_centavos = ?,
                           data_saldo_inicial = ?, moeda = ?, arquivada = ?, dia_fechamento = ?,
                           dia_vencimento = ?, limite_total_centavos = ?, cor = ?, atualizado_em = ?
          WHERE conta_id = ?`,
      ).run(
        c.nome, c.tipo, c.instituicao ?? '', c.saldo_inicial_centavos ?? 0, c.data_saldo_inicial,
        c.moeda ?? 'BRL', c.arquivada ?? 0, c.dia_fechamento ?? null, c.dia_vencimento ?? null,
        c.limite_total_centavos ?? null, c.cor ?? '', agora, id,
      );
    } catch (e) {
      if (/UNIQUE/i.test(e.message)) throw new ErroDeDominio(`já existe uma conta chamada "${c.nome}"`, { status: 409, campo: 'nome' });
      throw e;
    }
    const depois = porId(db, id);
    registrar(db, { entidade: 'conta', entidadeId: id, acao: 'atualizar', antes: diferenca(antes, depois), depois });
    return depois;
  });
}

/**
 * Exclusão. Regra 4.2: conta com transação NÃO é excluída — a operação falha
 * e o app sugere arquivar. Apagar histórico financeiro por engano não tem volta.
 */
export function excluir(db, id) {
  const antes = porId(db, id);
  if (!antes) throw new ErroDeDominio('conta não encontrada', { status: 404 });

  const qtd = db.prepare('SELECT count(*) AS n FROM transacoes WHERE conta_id = ?').get(id).n;
  if (qtd > 0) {
    throw new ErroDeDominio(
      `a conta "${antes.nome}" tem ${qtd} lançamento(s) e não pode ser excluída. Arquive-a em vez disso.`,
      { status: 409 },
    );
  }

  return transacao(db, () => {
    db.prepare('DELETE FROM contas WHERE conta_id = ?').run(id);
    registrar(db, { entidade: 'conta', entidadeId: id, acao: 'excluir', antes });
    return { excluida: true, conta: antes };
  });
}

export function porId(db, id) {
  return db.prepare('SELECT * FROM contas WHERE conta_id = ?').get(id) ?? null;
}

export function listar(db, { incluirArquivadas = false } = {}) {
  const filtro = incluirArquivadas ? '' : 'WHERE arquivada = 0';
  return db.prepare(`SELECT * FROM v_saldos ${filtro} ORDER BY arquivada, tipo, nome`).all();
}

/** Saldo consolidado por moeda. Somar moedas diferentes seria inventar câmbio. */
export function consolidado(db, { incluirArquivadas = false } = {}) {
  const contas = listar(db, { incluirArquivadas });
  const porMoeda = {};
  for (const c of contas) {
    porMoeda[c.moeda] ??= { total_centavos: 0, contas: 0, por_tipo: {} };
    porMoeda[c.moeda].total_centavos += c.saldo_centavos;
    porMoeda[c.moeda].contas += 1;
    porMoeda[c.moeda].por_tipo[c.tipo] = (porMoeda[c.moeda].por_tipo[c.tipo] ?? 0) + c.saldo_centavos;
  }
  return porMoeda;
}
