/**
 * db.mjs — conexão SQLite via `node:sqlite` (módulo nativo do Node 22+).
 *
 * Restrição 2.5: nenhuma dependência com binding nativo. `node:sqlite` é
 * embutido no runtime, então não há `node-gyp`, não há compilação e não há a
 * classe de falha que quebra projetos assim no Windows.
 *
 * Restrição 4.1: os quatro PRAGMAs são aplicados e VERIFICADOS na abertura.
 * `synchronous = FULL` é escolha consciente — durabilidade acima de throughput.
 */
import { DatabaseSync } from 'node:sqlite';

export class ErroDeBanco extends Error {
  constructor(mensagem, causa) {
    super(mensagem);
    this.name = 'ErroDeBanco';
    if (causa) this.cause = causa;
  }
}

/** Profundidade de transação por conexão, para aninhar via SAVEPOINT. */
const profundidade = new WeakMap();

/** Código primário SQLITE_BUSY. Os estendidos (517, 261…) trazem-no no byte baixo. */
const SQLITE_BUSY = 5;

function ehBloqueio(e) {
  return typeof e?.errcode === 'number' && (e.errcode & 0xff) === SQLITE_BUSY;
}

/**
 * "database is locked" na abertura tem UMA causa dominante: já existe outra
 * instância do app com o banco aberto. O texto cru do SQLite não diz isso, e o
 * bootstrap acabava exibindo um "Falha ao preparar o banco de dados" genérico —
 * a mensagem de instância duplicada que `servidor.mjs` já tem só era alcançada
 * pela colisão de porta, tarde demais.
 */
function traduzirBloqueio(e, caminho) {
  if (!ehBloqueio(e)) {
    return new ErroDeBanco(`nao foi possivel configurar o banco em ${caminho}: ${e.message}`, e);
  }
  return new ErroDeBanco(
    [
      'o banco esta bloqueado por outro processo.',
      '',
      'Quase sempre isso significa que o app JA ESTA ABERTO nesta maquina.',
      `Arquivo: ${caminho}`,
      '',
      'O que fazer:',
      '  1. Procure outra janela de console do Financas e feche-a.',
      '  2. Espere a janela sumir e rode iniciar.bat de novo.',
      '',
      'Se nenhuma janela estiver aberta, sobrou um processo orfao: no Gerenciador',
      'de Tarefas, encerre os "Node.js JavaScript Runtime" e tente outra vez.',
    ].join('\n'),
    e,
  );
}

export function abrir(caminho, { somenteLeitura = false } = {}) {
  let db;
  try {
    db = new DatabaseSync(caminho, { readOnly: somenteLeitura, enableForeignKeyConstraints: true });
  } catch (e) {
    throw new ErroDeBanco(`não foi possível abrir o banco em ${caminho}: ${e.message}`, e);
  }

  const emMemoria = caminho === ':memory:';

  // `busy_timeout` vem PRIMEIRO, e a ordem não é estética. Trocar `journal_mode`
  // exige lock EXCLUSIVO no arquivo; com o timeout ainda no default (0), uma
  // disputa vira SQLITE_BUSY instantâneo em vez da espera de 5 s que o resto
  // deste arquivo pressupõe. Aplicá-lo por último deixava a única operação que
  // realmente disputa lock na abertura sem a proteção escrita para ela.
  db.exec('PRAGMA busy_timeout = 5000');

  if (!somenteLeitura) {
    try {
      // WAL não se aplica a banco em memória; SQLite responde "memory" e segue.
      db.exec('PRAGMA journal_mode = WAL');
      db.exec('PRAGMA synchronous = FULL');
    } catch (e) {
      try {
        db.close();
      } catch {
        // Soltar o handle é cortesia; o erro que interessa é o de cima.
      }
      throw traduzirBloqueio(e, caminho);
    }
  }
  db.exec('PRAGMA foreign_keys = ON');

  verificarPragmas(db, { emMemoria, somenteLeitura });
  profundidade.set(db, 0);
  return db;
}

/**
 * Confere que os PRAGMAs pegaram de fato. Um PRAGMA silenciosamente ignorado
 * é exatamente o tipo de "número errado em silêncio" que o briefing recusa.
 */
export function verificarPragmas(db, { emMemoria = false, somenteLeitura = false } = {}) {
  const ler = (nome) => {
    const linha = db.prepare(`PRAGMA ${nome}`).get();
    return linha ? Object.values(linha)[0] : undefined;
  };

  const fk = ler('foreign_keys');
  if (fk !== 1) throw new ErroDeBanco(`PRAGMA foreign_keys ficou em ${fk}, esperado 1`);

  if (!somenteLeitura) {
    const modo = String(ler('journal_mode')).toLowerCase();
    const esperado = emMemoria ? 'memory' : 'wal';
    if (modo !== esperado) throw new ErroDeBanco(`PRAGMA journal_mode ficou em "${modo}", esperado "${esperado}"`);

    if (!emMemoria) {
      const sync = ler('synchronous');
      if (sync !== 2) throw new ErroDeBanco(`PRAGMA synchronous ficou em ${sync}, esperado 2 (FULL)`);
    }
  }

  const timeout = ler('busy_timeout');
  if (timeout !== 5000) throw new ErroDeBanco(`PRAGMA busy_timeout ficou em ${timeout}, esperado 5000`);

  return true;
}

/**
 * Executa `fn` dentro de uma transação. Aninha com SAVEPOINT.
 *
 * Regra 4.5: toda operação multi-tabela roda aqui dentro. Se `fn` lançar, o
 * banco volta EXATAMENTE ao estado anterior — ou entra tudo, ou nada.
 *
 * BEGIN IMMEDIATE (e não BEGIN) pega o lock de escrita já na abertura, o que
 * transforma disputa em espera de `busy_timeout` em vez de erro tardio no
 * COMMIT.
 */
export function transacao(db, fn) {
  const nivel = profundidade.get(db) ?? 0;
  const ponto = `sp_${nivel}`;

  if (nivel === 0) db.exec('BEGIN IMMEDIATE');
  else db.exec(`SAVEPOINT ${ponto}`);
  profundidade.set(db, nivel + 1);

  let resultado;
  try {
    resultado = fn();
  } catch (e) {
    profundidade.set(db, nivel);
    try {
      if (nivel === 0) db.exec('ROLLBACK');
      else {
        db.exec(`ROLLBACK TO ${ponto}`);
        db.exec(`RELEASE ${ponto}`);
      }
    } catch (eRollback) {
      // O erro original é o que importa; o do rollback vai anexado.
      e.erroDeRollback = eRollback;
    }
    throw e;
  }

  profundidade.set(db, nivel);
  if (nivel === 0) db.exec('COMMIT');
  else db.exec(`RELEASE ${ponto}`);
  return resultado;
}

export function emTransacao(db) {
  return (profundidade.get(db) ?? 0) > 0;
}

/** PRAGMA integrity_check + foreign_key_check. Roda na inicialização (4.4). */
export function verificarIntegridade(db) {
  const problemas = [];

  const integridade = db.prepare('PRAGMA integrity_check').all();
  for (const linha of integridade) {
    const valor = Object.values(linha)[0];
    if (String(valor).toLowerCase() !== 'ok') problemas.push({ tipo: 'integrity_check', detalhe: String(valor) });
  }

  const fks = db.prepare('PRAGMA foreign_key_check').all();
  for (const linha of fks) {
    problemas.push({ tipo: 'foreign_key_check', detalhe: JSON.stringify(linha) });
  }

  return { ok: problemas.length === 0, problemas };
}

/**
 * Nomes das tabelas de usuário (exclui sqlite_* e as internas do FTS5).
 *
 * O ESCAPE não é decoração: no LIKE do SQLite, `_` casa com QUALQUER caractere.
 * Sem escapar, `NOT LIKE 'sqlite_%'` também descartaria uma tabela chamada
 * `sqliteXalgo`, e um `NOT LIKE '_%'` descartaria o banco inteiro.
 */
export function tabelasDeUsuario(db) {
  return db
    .prepare(
      `SELECT name FROM sqlite_master
        WHERE type = 'table'
          AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'
          AND name NOT LIKE '%\\_fts\\_%' ESCAPE '\\'
        ORDER BY name`,
    )
    .all()
    .map((r) => r.name);
}

export function tamanhoDoBancoBytes(db) {
  const paginas = Object.values(db.prepare('PRAGMA page_count').get())[0];
  const tamanho = Object.values(db.prepare('PRAGMA page_size').get())[0];
  return paginas * tamanho;
}

export function fechar(db) {
  try {
    // Devolve o WAL ao arquivo principal antes de soltar a conexão.
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } catch {
    // Banco em memória ou já fechado: nada a fazer.
  }
  db.close();
}
