/**
 * categorias.mjs — plano de contas hierárquico.
 *
 * Uma categoria de `sistema` (transferência, pagamento de fatura, ajuste,
 * não categorizado) não pode ser excluída nem ter o `tipo` alterado: elas são
 * o mecanismo das regras 6.2 e 6.3, não preferência de usuário. O nome, sim,
 * é editável — por isso o código as referencia por ID guardado em
 * `configuracoes`, nunca por nome.
 */
import { transacao } from '../core/banco.mjs';
import { registrar, diferenca } from './auditoria.mjs';
import { ErroDeDominio, limitarTexto } from './contas.mjs';

export const TIPOS = ['despesa', 'receita', 'transferencia', 'investimento'];

/**
 * ⛔ A BORDA ONDE `bigint` DEIXA DE SER STRING (armadilha 52), em duas colunas.
 *
 * `categoria_id` e `categoria_pai_id` são `bigint`, e o driver `pg` os devolve
 * como STRING. Aqui isso não seria só um tipo esquisito na resposta: a
 * hierarquia inteira é COMPARADA por identidade — `arvore()` casa filha com pai
 * por `===`, e `validar()` recusa "pai de si mesma" comparando `Number(paiId)`
 * com `atual.categoria_id`. Com string de um lado e número do outro as duas
 * comparações dão `false` PARA SEMPRE: a árvore nasceria sem filha nenhuma e o
 * ciclo de auto-parentesco passaria batido, e nenhum dos dois lança erro.
 *
 * ⚠️ Os flags (`essencial`, `sistema`, `arquivada`) são `smallint` e já voltam
 * como NÚMERO — por isso ficam de fora, e `antes.sistema === 1` continua exato.
 */
const COLUNAS_INTEIRAS = ['categoria_id', 'categoria_pai_id', 'qtd_transacoes'];

function normalizar(linha) {
  if (!linha) return null;
  const saida = { ...linha };
  for (const coluna of COLUNAS_INTEIRAS) {
    if (coluna in saida && saida[coluna] !== null && saida[coluna] !== undefined) {
      saida[coluna] = Number(saida[coluna]);
    }
  }
  return saida;
}

/**
 * ⛔ A violação de unicidade é reconhecida por CÓDIGO, não por mensagem.
 *
 * O índice é sobre EXPRESSÃO — `unique (nome, coalesce(categoria_pai_id, -1))`
 * — e o Postgres o denuncia como "duplicate key value violates unique
 * constraint", texto que o `/UNIQUE/i` de antes não casa. `23505` é o
 * `unique_violation` do SQLSTATE: não depende de idioma, de versão nem de o
 * índice ser sobre coluna ou sobre expressão.
 */
const UNIQUE_VIOLATION = '23505';

export async function idDeSistema(db, chave) {
  const linha = await db.um('select valor from configuracoes where chave = $1', [chave]);
  if (!linha) throw new ErroDeDominio(`configuração "${chave}" ausente`, { status: 500 });
  return Number(linha.valor);
}

export async function porId(db, id) {
  return normalizar(await db.um('select * from categorias where categoria_id = $1', [id]));
}

export async function listar(db, { incluirArquivadas = false } = {}) {
  // `c.` é obrigatório: o LEFT JOIN com a própria tabela torna `arquivada`
  // ambígua, e o Postgres recusa a consulta inteira — igual ao SQLite.
  const filtro = incluirArquivadas ? '' : 'where c.arquivada = 0';
  // `count(*)` é `bigint` e voltaria como string; `::int` o traz como número,
  // que é o que `qtd_transacoes === 0` da tela pressupõe.
  const linhas = await db.todos(
    `select c.*,
            p.nome as pai_nome,
            (select count(*) from transacoes t where t.categoria_id = c.categoria_id)::int as qtd_transacoes
       from categorias c
       left join categorias p on p.categoria_id = c.categoria_pai_id
       ${filtro}
      order by coalesce(p.nome, c.nome), (c.categoria_pai_id is not null), c.nome`,
  );
  return linhas.map(normalizar);
}

/** Árvore pai → filhas, para a tela. */
export async function arvore(db, opcoes = {}, lista = null) {
  const todas = lista ?? await listar(db, opcoes);
  const raizes = todas.filter((c) => c.categoria_pai_id === null);
  return raizes.map((r) => ({ ...r, filhas: todas.filter((c) => c.categoria_pai_id === r.categoria_id) }));
}

async function validar(db, entrada, { atual = null } = {}) {
  const nome = limitarTexto(String(entrada.nome ?? '').trim(), 'nome', { rotulo: 'nome da categoria' });
  if (!nome) throw new ErroDeDominio('nome da categoria é obrigatório', { campo: 'nome' });

  if (!TIPOS.includes(entrada.tipo)) {
    throw new ErroDeDominio(`tipo inválido; use um de: ${TIPOS.join(', ')}`, { campo: 'tipo' });
  }

  let paiId = entrada.categoria_pai_id ?? null;
  if (paiId !== null) {
    paiId = Number(paiId);
    const pai = await porId(db, paiId);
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

export async function criar(db, entrada) {
  const c = await validar(db, entrada);
  const agora = new Date().toISOString();

  return transacao(db, async () => {
    let id;
    try {
      // `criado_em` e `atualizado_em` reusam `$8`: é o mesmo instante, e um
      // `$9` a mais seria uma segunda chance de os dois divergirem.
      const r = await db.um(
        `insert into categorias (nome, categoria_pai_id, tipo, cor, icone, essencial, sistema, arquivada, criado_em, atualizado_em)
         values ($1, $2, $3, $4, $5, $6, 0, $7, $8, $8)
         returning categoria_id`,
        [c.nome, c.categoria_pai_id, c.tipo, c.cor, c.icone, c.essencial, c.arquivada, agora],
      );
      id = Number(r.categoria_id);
    } catch (e) {
      if (e.code === UNIQUE_VIOLATION) throw new ErroDeDominio(`já existe "${c.nome}" sob o mesmo pai`, { status: 409, campo: 'nome' });
      throw e;
    }
    const criada = await porId(db, id);
    await registrar(db, { entidade: 'categoria', entidadeId: id, acao: 'criar', depois: criada });
    return criada;
  });
}

export async function atualizar(db, id, entrada) {
  const antes = await porId(db, id);
  if (!antes) throw new ErroDeDominio('categoria não encontrada', { status: 404 });

  const mesclada = { ...antes, ...entrada };
  // ⛔ `sistema` é `smallint`, e `smallint` volta como NÚMERO: o `=== 1` está
  // certo como está. Trocá-lo por booleano quebraria o contrato JSON visto pelo
  // cliente sem consertar nada (decisão 3 do cabeçalho da 001-inicial.sql).
  if (antes.sistema === 1 && mesclada.tipo !== antes.tipo) {
    throw new ErroDeDominio(
      `"${antes.nome}" é categoria de sistema: o tipo não pode mudar, porque as regras 6.2 e 6.3 dependem dele. O nome pode.`,
      { status: 409, campo: 'tipo' },
    );
  }

  const c = await validar(db, mesclada, { atual: antes });

  return transacao(db, async () => {
    try {
      await db.executar(
        `update categorias set nome = $1, categoria_pai_id = $2, tipo = $3, cor = $4, icone = $5,
                               essencial = $6, arquivada = $7, atualizado_em = $8
          where categoria_id = $9`,
        [c.nome, c.categoria_pai_id, c.tipo, c.cor, c.icone, c.essencial, c.arquivada, new Date().toISOString(), id],
      );
    } catch (e) {
      if (e.code === UNIQUE_VIOLATION) throw new ErroDeDominio(`já existe "${c.nome}" sob o mesmo pai`, { status: 409, campo: 'nome' });
      throw e;
    }
    const depois = await porId(db, id);
    await registrar(db, { entidade: 'categoria', entidadeId: id, acao: 'atualizar', antes: diferenca(antes, depois), depois });
    return depois;
  });
}

export async function excluir(db, id) {
  const antes = await porId(db, id);
  if (!antes) throw new ErroDeDominio('categoria não encontrada', { status: 404 });
  if (antes.sistema === 1) {
    throw new ErroDeDominio(`"${antes.nome}" é categoria de sistema e não pode ser excluída`, { status: 409 });
  }

  // `::int` nas duas contagens: `count(*)` é `bigint` e voltaria como string,
  // e `"0" > 0` é falso por sorte — o próximo caso, `"12" > 0`, seria verdadeiro
  // por coerção. O cast tira a sorte da conta.
  const emUso = await db.um('select count(*)::int as n from transacoes where categoria_id = $1', [id]);
  const usos = emUso.n;
  if (usos > 0) throw new ErroDeDominio(`"${antes.nome}" está em ${usos} lançamento(s). Arquive-a em vez de excluir.`, { status: 409 });

  const comFilhas = await db.um('select count(*)::int as n from categorias where categoria_pai_id = $1', [id]);
  const filhas = comFilhas.n;
  if (filhas > 0) throw new ErroDeDominio(`"${antes.nome}" tem ${filhas} subcategoria(s). Remova-as primeiro.`, { status: 409 });

  return transacao(db, async () => {
    await db.executar('delete from categorias where categoria_id = $1', [id]);
    await registrar(db, { entidade: 'categoria', entidadeId: id, acao: 'excluir', antes });
    return { excluida: true, categoria: antes };
  });
}
