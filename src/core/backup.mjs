/**
 * backup.mjs — cópia de segurança do banco.
 *
 * Secao 4.4: usa `VACUUM INTO`, que é a forma correta de copiar um SQLite em
 * uso. Copiar o arquivo .db com fs.copyFile enquanto o WAL tem páginas não
 * checkpointadas produz um backup silenciosamente incompleto — e "silenciosamente
 * errado" é o que este projeto recusa.
 */
import fs from 'node:fs';
import path from 'node:path';
import { carimbo } from './datas.mjs';
import { tabelasDeUsuario } from './db.mjs';

export class ErroDeBackup extends Error {
  constructor(mensagem, causa) {
    super(mensagem);
    this.name = 'ErroDeBackup';
    if (causa) this.cause = causa;
  }
}

const RE_BACKUP = /^financas-(\d{8})-(\d{6})(?:-(\d+))?\.db$/;
const RE_PRE_MIGRACAO = /^pre-migracao-\d{3}-\d{8}-\d{6}(?:-\d+)?\.db$/;

export function garantirDiretorio(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Gera um backup. `prefixo` é "financas" (rotina) ou "pre-migracao-NNN".
 * Devolve o caminho absoluto do arquivo criado.
 */
export function criarBackup(db, dirBackups, { prefixo = 'financas', agora = new Date() } = {}) {
  garantirDiretorio(dirBackups);

  const base = `${prefixo}-${carimbo(agora)}`;
  let destino = path.join(dirBackups, `${base}.db`);
  let n = 1;
  while (fs.existsSync(destino)) {
    // Dois backups no mesmo segundo: desempata sem sobrescrever nada.
    destino = path.join(dirBackups, `${base}-${n}.db`);
    n += 1;
  }

  try {
    // Parâmetro vinculado: nenhum caminho é interpolado em SQL.
    db.prepare('VACUUM INTO ?').run(destino);
  } catch (e) {
    throw new ErroDeBackup(`falha ao gerar backup em ${destino}: ${e.message}`, e);
  }

  if (!fs.existsSync(destino) || fs.statSync(destino).size === 0) {
    throw new ErroDeBackup(`backup ${destino} saiu vazio`);
  }
  return destino;
}

/** Lista backups de rotina, do mais novo para o mais antigo. */
export function listarBackups(dirBackups) {
  if (!fs.existsSync(dirBackups)) return [];
  return fs
    .readdirSync(dirBackups)
    .filter((nome) => RE_BACKUP.test(nome))
    .map((nome) => {
      const m = RE_BACKUP.exec(nome);
      return {
        nome,
        caminho: path.join(dirBackups, nome),
        dia: m[1], // YYYYMMDD
        mes: m[1].slice(0, 6), // YYYYMM
        chave: `${m[1]}${m[2]}${String(m[3] ?? '0').padStart(4, '0')}`,
        bytes: fs.statSync(path.join(dirBackups, nome)).size,
      };
    })
    .sort((a, b) => (a.chave < b.chave ? 1 : a.chave > b.chave ? -1 : 0));
}

export function listarBackupsPreMigracao(dirBackups) {
  if (!fs.existsSync(dirBackups)) return [];
  return fs
    .readdirSync(dirBackups)
    .filter((nome) => RE_PRE_MIGRACAO.test(nome))
    .map((nome) => ({ nome, caminho: path.join(dirBackups, nome) }))
    .sort((a, b) => (a.nome < b.nome ? 1 : -1));
}

/**
 * Rotação: mantém os 30 backups mais recentes + o mais recente de cada um dos
 * últimos 12 meses. NUNCA apaga o mais recente.
 *
 * Backups `pre-migracao-*` ficam de fora da rotação de propósito: são raros e
 * são a última linha de defesa contra uma migration ruim.
 */
export function rotacionar(dirBackups, { manterRecentes = 30, manterMensais = 12 } = {}) {
  const todos = listarBackups(dirBackups);
  if (todos.length === 0) return { mantidos: [], removidos: [] };

  const manter = new Set();
  manter.add(todos[0].nome); // o mais recente, sempre

  for (const b of todos.slice(0, manterRecentes)) manter.add(b.nome);

  const mesesVistos = new Set();
  for (const b of todos) {
    if (mesesVistos.has(b.mes)) continue;
    mesesVistos.add(b.mes);
    if (mesesVistos.size <= manterMensais) manter.add(b.nome);
  }

  const removidos = [];
  for (const b of todos) {
    if (manter.has(b.nome)) continue;
    fs.rmSync(b.caminho, { force: true });
    removidos.push(b.nome);
  }

  return { mantidos: [...manter], removidos };
}

/** Idade do backup mais recente, em horas. `null` se não houver nenhum. */
export function horasDesdeUltimoBackup(dirBackups, agora = new Date()) {
  const todos = listarBackups(dirBackups);
  if (todos.length === 0) return null;
  const mtime = fs.statSync(todos[0].caminho).mtimeMs;
  return (agora.getTime() - mtime) / 3600000;
}

/**
 * Secao 4.4: ao iniciar, se o último backup tem mais de 24 h, gera um novo.
 */
export function backupAutomatico(db, dirBackups, { horas = 24, agora = new Date() } = {}) {
  const idade = horasDesdeUltimoBackup(dirBackups, agora);
  if (idade !== null && idade < horas) {
    return { criado: false, motivo: `último backup tem ${idade.toFixed(1)} h`, caminho: null };
  }
  const caminho = criarBackup(db, dirBackups, { agora });
  const rot = rotacionar(dirBackups);
  return {
    criado: true,
    motivo: idade === null ? 'nenhum backup existente' : `último backup tem ${idade.toFixed(1)} h`,
    caminho,
    removidos: rot.removidos,
  };
}

/**
 * A exportação inteira, EM MEMÓRIA (secao 4.4: garantia contra lock-in).
 *
 * Separada de `exportarJson` porque tem dois consumidores com necessidades
 * opostas: a ferramenta quer um arquivo no disco, e a rota de retenção precisa
 * entregar os bytes ao titular pela resposta HTTP — ele não tem acesso ao disco
 * do servidor. Escrever num arquivo e depois lê-lo de volta seria a mesma
 * exportação por um caminho a mais, com o efeito colateral de deixar uma cópia
 * dos dados de um cliente CANCELADO no volume.
 *
 * Não usa streaming de propósito — um banco pessoal cabe em memória com folga, e
 * a saída precisa ser um JSON válido único.
 */
export function montarExportacao(db, { agora = new Date() } = {}) {
  const tabelas = tabelasDeUsuario(db);
  const dados = {};
  for (const t of tabelas) {
    // Nome de tabela vem do sqlite_master, não de entrada do usuário.
    dados[t] = db.prepare(`SELECT * FROM "${t}"`).all().map((linha) => ({ ...linha }));
  }
  return {
    formato: 'financas-export-v1',
    exportado_em: agora.toISOString(),
    tabelas: Object.fromEntries(Object.entries(dados).map(([k, v]) => [k, v.length])),
    dados,
  };
}

/** A exportação, escrita num arquivo. */
export function exportarJson(db, caminhoDestino, { agora = new Date() } = {}) {
  const saida = montarExportacao(db, { agora });
  garantirDiretorio(path.dirname(caminhoDestino));
  fs.writeFileSync(caminhoDestino, JSON.stringify(saida, null, 2), 'utf8');
  return { caminho: caminhoDestino, tabelas: saida.tabelas };
}
