/**
 * categorias.mjs — plano de contas hierárquico.
 *
 * Uma categoria de `sistema` (transferência, pagamento de fatura, ajuste,
 * não categorizado) não pode ser excluída nem ter o `tipo` alterado: elas são
 * o mecanismo das regras 6.2 e 6.3, não preferência de usuário. O nome, sim,
 * é editável — por isso o código as referencia por ID guardado em
 * `configuracoes`, nunca por nome.
 */
import { transacao } from '../core/db.mjs';
import { registrar, diferenca } from './auditoria.mjs';
import { ErroDeDominio, limitarTexto } from './contas.mjs';

export const TIPOS = ['despesa', 'receita', 'transferencia', 'investimento'];

export function idDeSistema(db, chave) {
  const linha = db.prepare('SELECT valor FROM configuracoes WHERE chave = ?').get(chave);
  if (!linha) throw new ErroDeDominio(`configuração "${chave}" ausente`, { status: 500 });
  return Number(linha.valor);
}

export function porId(db, id) {
  return db.prepare('SELECT * FROM categorias WHERE categoria_id = ?').get(id) ?? null;
}

export function listar(db, { incluirArquivadas = false } = {}) {
  // `c.` é obrigatório: o LEFT JOIN com a própria tabela torna `arquivada`
  // ambígua, e o SQLite recusa a consulta inteira.
  const filtro = incluirArquivadas ? '' : 'WHERE c.arquivada = 0';
  return db
    .prepare(
      `SELECT c.*,
              p.nome AS pai_nome,
              (SELECT count(*) FROM transacoes t WHERE t.categoria_id = c.categoria_id) AS qtd_transacoes
         FROM categorias c
         LEFT JOIN categorias p ON p.categoria_id = c.categoria_pai_id
         ${filtro}
        ORDER BY ifnull(p.nome, c.nome), (c.categoria_pai_id IS NOT NULL), c.nome`,
    )
    .all();
}

/** Árvore pai → filhas, para a tela. */
export function arvore(db, opcoes = {}) {
  const todas = listar(db, opcoes);
  const raizes = todas.filter((c) => c.categoria_pai_id === null);
  return raizes.map((r) => ({ ...r, filhas: todas.filter((c) => c.categoria_pai_id === r.categoria_id) }));
}

function validar(db, entrada, { atual = null } = {}) {
  const nome = limitarTexto(String(entrada.nome ?? '').trim(), 'nome', { rotulo: 'nome da categoria' });
  if (!nome) throw new ErroDeDominio('nome da categoria é obrigatório', { campo: 'nome' });

  if (!TIPOS.includes(entrada.tipo)) {
    throw new ErroDeDominio(`tipo inválido; use um de: ${TIPOS.join(', ')}`, { campo: 'tipo' });
  }

  let paiId = entrada.categoria_pai_id ?? null;
  if (paiId !== null) {
    paiId = Number(paiId);
    const pai = porId(db, paiId);
    if (!pai) throw new ErroDeDominio('categoria pai não encontrada', { campo: 'categoria_pai_id' });
    if (pai.categoria_pai_id !== null) {
      // Dois níveis bastam e mantêm todo relatório previsível.
      throw new ErroDeDominio('a hierarquia tem no máximo dois níveis', { campo: 'categoria_pai_id' });
    }
    if (atual && paiId === atual.categoria_id) {
      throw new ErroDeDominio('uma categoria não pode ser pai de si mesma', { campo: 'categoria_pai_id' });
    }
    if (atual && pai.tipo !== entrada.tipo) {
      throw new ErroDeDominio(`a categoria pai é do tipo "${pai.tipo}"; a filha precisa ser do mesmo tipo`, { campo: 'tipo' });
    }
  }

  return {
    nome,
    tipo: entrada.tipo,
    categoria_pai_id: paiId,
    cor: limitarTexto(String(entrada.cor ?? ''), 'cor'),
    icone: limitarTexto(String(entrada.icone ?? ''), 'icone', { rotulo: 'ícone' }),
    essencial: entrada.essencial ? 1 : 0,
    arquivada: entrada.arquivada ? 1 : 0,
  };
}

export function criar(db, entrada) {
  const c = validar(db, entrada);
  const agora = new Date().toISOString();

  return transacao(db, () => {
    let id;
    try {
      const r = db
        .prepare(
          `INSERT INTO categorias (nome, categoria_pai_id, tipo, cor, icone, essencial, sistema, arquivada, criado_em, atualizado_em)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
        )
        .run(c.nome, c.categoria_pai_id, c.tipo, c.cor, c.icone, c.essencial, c.arquivada, agora, agora);
      id = Number(r.lastInsertRowid);
    } catch (e) {
      if (/UNIQUE/i.test(e.message)) throw new ErroDeDominio(`já existe "${c.nome}" sob o mesmo pai`, { status: 409, campo: 'nome' });
      throw e;
    }
    const criada = porId(db, id);
    registrar(db, { entidade: 'categoria', entidadeId: id, acao: 'criar', depois: criada });
    return criada;
  });
}

export function atualizar(db, id, entrada) {
  const antes = porId(db, id);
  if (!antes) throw new ErroDeDominio('categoria não encontrada', { status: 404 });

  const mesclada = { ...antes, ...entrada };
  if (antes.sistema === 1 && mesclada.tipo !== antes.tipo) {
    throw new ErroDeDominio(
      `"${antes.nome}" é categoria de sistema: o tipo não pode mudar, porque as regras 6.2 e 6.3 dependem dele. O nome pode.`,
      { status: 409, campo: 'tipo' },
    );
  }

  const c = validar(db, mesclada, { atual: antes });

  return transacao(db, () => {
    try {
      db.prepare(
        `UPDATE categorias SET nome = ?, categoria_pai_id = ?, tipo = ?, cor = ?, icone = ?,
                               essencial = ?, arquivada = ?, atualizado_em = ?
          WHERE categoria_id = ?`,
      ).run(c.nome, c.categoria_pai_id, c.tipo, c.cor, c.icone, c.essencial, c.arquivada, new Date().toISOString(), id);
    } catch (e) {
      if (/UNIQUE/i.test(e.message)) throw new ErroDeDominio(`já existe "${c.nome}" sob o mesmo pai`, { status: 409, campo: 'nome' });
      throw e;
    }
    const depois = porId(db, id);
    registrar(db, { entidade: 'categoria', entidadeId: id, acao: 'atualizar', antes: diferenca(antes, depois), depois });
    return depois;
  });
}

export function excluir(db, id) {
  const antes = porId(db, id);
  if (!antes) throw new ErroDeDominio('categoria não encontrada', { status: 404 });
  if (antes.sistema === 1) {
    throw new ErroDeDominio(`"${antes.nome}" é categoria de sistema e não pode ser excluída`, { status: 409 });
  }

  const usos = db.prepare('SELECT count(*) AS n FROM transacoes WHERE categoria_id = ?').get(id).n;
  if (usos > 0) throw new ErroDeDominio(`"${antes.nome}" está em ${usos} lançamento(s). Arquive-a em vez de excluir.`, { status: 409 });

  const filhas = db.prepare('SELECT count(*) AS n FROM categorias WHERE categoria_pai_id = ?').get(id).n;
  if (filhas > 0) throw new ErroDeDominio(`"${antes.nome}" tem ${filhas} subcategoria(s). Remova-as primeiro.`, { status: 409 });

  return transacao(db, () => {
    db.prepare('DELETE FROM categorias WHERE categoria_id = ?').run(id);
    registrar(db, { entidade: 'categoria', entidadeId: id, acao: 'excluir', antes });
    return { excluida: true, categoria: antes };
  });
}
