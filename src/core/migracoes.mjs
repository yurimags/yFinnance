/**
 * migracoes.mjs — migrations SQL numeradas, imutáveis, com checksum.
 *
 * Secao 4.3:
 *   - arquivos numerados, aplicados em ordem, cada um em UMA transação;
 *   - tabela `_migrations` guarda nome, checksum e timestamp;
 *   - checksum divergente de migration já aplicada ABORTA. Migration aplicada
 *     é imutável — editar uma já rodada é a forma mais comum de dois bancos
 *     com o mesmo "número de versão" e schemas diferentes;
 *   - backup automático obrigatório ANTES de aplicar qualquer migration.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { transacao } from './db.mjs';
import { criarBackup } from './backup.mjs';

export class ErroDeMigracao extends Error {
  constructor(mensagem, detalhes = {}) {
    super(mensagem);
    this.name = 'ErroDeMigracao';
    Object.assign(this, detalhes);
  }
}

const RE_NOME = /^(\d{3})-[a-z0-9-]+\.sql$/;

/**
 * Checksum do conteúdo com quebras de linha normalizadas.
 *
 * Normalizar CRLF→LF é obrigatório no Windows: o git pode reescrever a quebra
 * de linha no checkout e, sem isso, o app abortaria para sempre por uma
 * diferença que não é de conteúdo.
 */
export function checksum(texto) {
  return crypto.createHash('sha256').update(texto.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
}

export function listarArquivos(dirMigrations) {
  if (!fs.existsSync(dirMigrations)) {
    throw new ErroDeMigracao(`diretório de migrations não encontrado: ${dirMigrations}`);
  }

  const nomes = fs.readdirSync(dirMigrations).filter((n) => n.endsWith('.sql')).sort();
  const vistos = new Set();

  const arquivos = nomes.map((nome) => {
    if (!RE_NOME.test(nome)) {
      throw new ErroDeMigracao(
        `nome de migration inválido: "${nome}". Use "NNN-descricao-em-kebab.sql" (ex.: 001-inicial.sql)`,
      );
    }
    const numero = Number(RE_NOME.exec(nome)[1]);
    if (vistos.has(numero)) throw new ErroDeMigracao(`número de migration duplicado: ${numero}`);
    vistos.add(numero);

    const caminho = path.join(dirMigrations, nome);
    const sql = fs.readFileSync(caminho, 'utf8');
    return { nome, numero, caminho, sql, checksum: checksum(sql) };
  });

  arquivos.forEach((a, i) => {
    if (a.numero !== i + 1) {
      throw new ErroDeMigracao(
        `sequência de migrations com lacuna: esperado ${String(i + 1).padStart(3, '0')}, encontrado "${a.nome}"`,
      );
    }
  });

  return arquivos;
}

function garantirTabela(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      nome        TEXT    PRIMARY KEY,
      numero      INTEGER NOT NULL,
      checksum    TEXT    NOT NULL,
      aplicada_em TEXT    NOT NULL,
      duracao_ms  INTEGER NOT NULL
    )
  `);
}

export function listarAplicadas(db) {
  garantirTabela(db);
  return db.prepare('SELECT nome, numero, checksum, aplicada_em, duracao_ms FROM _migrations ORDER BY numero').all();
}

/**
 * Confere o histórico contra os arquivos. Lança em qualquer divergência.
 * Devolve a lista de migrations pendentes.
 */
export function planejar(db, dirMigrations) {
  const arquivos = listarArquivos(dirMigrations);
  const aplicadas = listarAplicadas(db);
  const porNome = new Map(aplicadas.map((a) => [a.nome, a]));

  for (const a of aplicadas) {
    const arquivo = arquivos.find((f) => f.nome === a.nome);
    if (!arquivo) {
      throw new ErroDeMigracao(
        `a migration "${a.nome}" consta como aplicada no banco mas o arquivo sumiu. `
          + 'O banco está à frente do código — não é seguro continuar.',
        { migration: a.nome },
      );
    }
    if (arquivo.checksum !== a.checksum) {
      throw new ErroDeMigracao(
        `a migration "${a.nome}" foi editada depois de aplicada.\n`
          + `  checksum no banco:   ${a.checksum}\n`
          + `  checksum do arquivo: ${arquivo.checksum}\n`
          + '  Migration aplicada é imutável. Crie uma migration nova em vez de editar esta.',
        { migration: a.nome, esperado: a.checksum, encontrado: arquivo.checksum },
      );
    }
  }

  const pendentes = arquivos.filter((f) => !porNome.has(f.nome));

  // As aplicadas precisam ser um prefixo contíguo da lista de arquivos.
  const primeiraPendente = arquivos.findIndex((f) => !porNome.has(f.nome));
  if (primeiraPendente !== -1) {
    const posteriorAplicada = arquivos.slice(primeiraPendente + 1).find((f) => porNome.has(f.nome));
    if (posteriorAplicada) {
      throw new ErroDeMigracao(
        `lacuna no histórico: "${arquivos[primeiraPendente].nome}" está pendente, mas `
          + `"${posteriorAplicada.nome}", posterior, já foi aplicada.`,
      );
    }
  }

  return { arquivos, aplicadas, pendentes };
}

/**
 * Aplica as pendentes. Cada uma em sua própria transação.
 *
 * `dirBackups` é obrigatório quando há pendentes e o banco não está vazio:
 * secao 4.3 exige backup antes de migrar.
 */
export function migrar(db, dirMigrations, { dirBackups = null, agora = new Date(), aoAplicar = null } = {}) {
  const { pendentes, aplicadas } = planejar(db, dirMigrations);
  if (pendentes.length === 0) return { aplicadas: [], backup: null, jaAplicadas: aplicadas.length };

  let backup = null;
  const bancoJaTemHistorico = aplicadas.length > 0;
  if (bancoJaTemHistorico) {
    if (!dirBackups) {
      throw new ErroDeMigracao(
        'há migrations pendentes num banco já migrado, mas nenhum diretório de backup foi informado. '
          + 'A secao 4.3 exige backup antes de aplicar migration.',
      );
    }
    const numero = String(pendentes[0].numero).padStart(3, '0');
    backup = criarBackup(db, dirBackups, { prefixo: `pre-migracao-${numero}`, agora });
  }

  const feitas = [];
  for (const m of pendentes) {
    const inicio = process.hrtime.bigint();
    try {
      transacao(db, () => {
        db.exec(m.sql);
        db.prepare(
          'INSERT INTO _migrations (nome, numero, checksum, aplicada_em, duracao_ms) VALUES (?, ?, ?, ?, ?)',
        ).run(m.nome, m.numero, m.checksum, new Date().toISOString(), 0);
      });
    } catch (e) {
      throw new ErroDeMigracao(
        `falha ao aplicar "${m.nome}": ${e.message}\n`
          + '  O banco foi revertido ao estado anterior a esta migration.'
          + (backup ? `\n  Backup pré-migração: ${backup}` : ''),
        { migration: m.nome, cause: e },
      );
    }
    const ms = Number((process.hrtime.bigint() - inicio) / 1000000n);
    db.prepare('UPDATE _migrations SET duracao_ms = ? WHERE nome = ?').run(ms, m.nome);
    feitas.push({ nome: m.nome, duracao_ms: ms });
    if (aoAplicar) aoAplicar(m.nome, ms);
  }

  return { aplicadas: feitas, backup, jaAplicadas: aplicadas.length };
}

export function versaoDoSchema(db) {
  garantirTabela(db);
  const linha = db.prepare('SELECT MAX(numero) AS v FROM _migrations').get();
  return linha?.v ?? 0;
}
