/**
 * Portão 3b — backup, rotação e RESTAURAÇÃO (secao 4.4).
 *
 * O critério da secao 11 é explícito: "restauração testada de verdade". Um
 * backup que nunca foi restaurado é uma suposição, não uma garantia.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { abrir, fechar, verificarIntegridade } from '../src/core/banco.mjs';
import {
  criarBackup,
  listarBackups,
  listarBackupsPreMigracao,
  rotacionar,
  horasDesdeUltimoBackup,
  backupAutomatico,
  exportarJson,
} from '../src/core/backup.mjs';

function temp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'financas-bk-'));
}

function bancoComDados(caminho) {
  const db = abrir(caminho);
  db.exec('CREATE TABLE lancamentos (id INTEGER PRIMARY KEY, descricao TEXT NOT NULL, valor_centavos INTEGER NOT NULL) STRICT;');
  const ins = db.prepare('INSERT INTO lancamentos (descricao, valor_centavos) VALUES (?, ?)');
  ins.run('Mercado', -12345);
  ins.run('Salário', 500000);
  ins.run('Assinatura', -2990);
  return db;
}

test('criarBackup gera arquivo válido com os mesmos dados', async () => {
  const dir = temp();
  const db = bancoComDados(path.join(dir, 'financas.db'));

  const destino = await criarBackup(db, path.join(dir, 'backups'));
  assert.ok(fs.existsSync(destino));
  assert.ok(fs.statSync(destino).size > 0);
  assert.match(path.basename(destino), /^financas-\d{8}-\d{6}\.db$/);

  const copia = abrir(destino, { somenteLeitura: true });
  assert.equal(await verificarIntegridade(copia).ok, true, 'a cópia tem de passar no integrity_check');
  const linhas = copia.prepare('SELECT descricao, valor_centavos FROM lancamentos ORDER BY id').all();
  assert.equal(linhas.length, 3);
  assert.equal(linhas[0].valor_centavos, -12345);
  assert.equal(linhas[1].descricao, 'Salário');
  await fechar(copia);

  await fechar(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('backup captura escrita que ainda está no WAL', async () => {
  // Este é o motivo de usar VACUUM INTO e não fs.copyFile: com WAL, a página
  // nova pode não estar no .db principal ainda.
  const dir = temp();
  const db = bancoComDados(path.join(dir, 'financas.db'));
  db.prepare('INSERT INTO lancamentos (descricao, valor_centavos) VALUES (?, ?)').run('Recém-gravado', -1);

  const destino = await criarBackup(db, path.join(dir, 'backups'));
  const copia = abrir(destino, { somenteLeitura: true });
  const n = copia.prepare("SELECT COUNT(*) AS n FROM lancamentos WHERE descricao = 'Recém-gravado'").get().n;
  assert.equal(n, 1, 'a linha recém-gravada tem de estar no backup');
  await fechar(copia);

  await fechar(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('RESTAURAÇÃO DE VERDADE: apagar o banco e voltar do backup', async () => {
  const dir = temp();
  const caminho = path.join(dir, 'financas.db');
  const dirBk = path.join(dir, 'backups');

  const db = bancoComDados(caminho);
  const destino = await criarBackup(db, dirBk);

  // O usuário segue usando e o banco depois se perde.
  db.prepare('INSERT INTO lancamentos (descricao, valor_centavos) VALUES (?, ?)').run('Depois do backup', -999);
  await fechar(db);

  fs.rmSync(caminho, { force: true });
  fs.rmSync(`${caminho}-wal`, { force: true });
  fs.rmSync(`${caminho}-shm`, { force: true });
  assert.equal(fs.existsSync(caminho), false);

  // Restauração: é literalmente copiar o arquivo por cima.
  fs.copyFileSync(destino, caminho);

  const restaurado = abrir(caminho);
  assert.equal(await verificarIntegridade(restaurado).ok, true);
  const linhas = restaurado.prepare('SELECT descricao FROM lancamentos ORDER BY id').all().map((r) => r.descricao);
  assert.deepEqual(linhas, ['Mercado', 'Salário', 'Assinatura']);
  assert.ok(!linhas.includes('Depois do backup'), 'o backup é do estado ANTERIOR, como esperado');

  // E o banco restaurado é gravável.
  restaurado.prepare('INSERT INTO lancamentos (descricao, valor_centavos) VALUES (?, ?)').run('Depois de restaurar', -1);
  assert.equal(restaurado.prepare('SELECT COUNT(*) AS n FROM lancamentos').get().n, 4);
  await fechar(restaurado);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('dois backups no mesmo segundo não se sobrescrevem', async () => {
  const dir = temp();
  const dirBk = path.join(dir, 'backups');
  const db = bancoComDados(path.join(dir, 'financas.db'));
  const instante = new Date('2026-01-15T12:00:00Z');

  const a = await criarBackup(db, dirBk, { agora: instante });
  const b = await criarBackup(db, dirBk, { agora: instante });
  assert.notEqual(a, b);
  assert.equal(fs.existsSync(a), true);
  assert.equal(fs.existsSync(b), true);
  assert.equal(listarBackups(dirBk).length, 2);

  await fechar(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Rotação. Arquivos falsos: a rotação só olha nome e existência.
// ---------------------------------------------------------------------------

function semear(dirBk, nomes) {
  fs.mkdirSync(dirBk, { recursive: true });
  for (const n of nomes) fs.writeFileSync(path.join(dirBk, n), 'x');
}

test('rotação mantém 30 recentes e 12 mensais, e NUNCA apaga o mais novo', () => {
  const dir = temp();
  const dirBk = path.join(dir, 'backups');

  const nomes = [];
  // 24 meses, 3 backups por mês: 72 arquivos.
  for (let m = 0; m < 24; m++) {
    const ano = 2025 + Math.floor(m / 12);
    const mes = String((m % 12) + 1).padStart(2, '0');
    for (const dia of ['05', '15', '25']) {
      nomes.push(`financas-${ano}${mes}${dia}-120000.db`);
    }
  }
  semear(dirBk, nomes);
  assert.equal(listarBackups(dirBk).length, 72);

  const maisNovo = listarBackups(dirBk)[0].nome;
  const r = rotacionar(dirBk);
  const restantes = listarBackups(dirBk).map((b) => b.nome);

  assert.ok(restantes.includes(maisNovo), 'o mais recente jamais pode ser removido');
  assert.ok(r.removidos.length > 0, 'com 72 arquivos algo tinha de sair');
  assert.equal(restantes.length + r.removidos.length, 72);

  // Os 30 mais recentes seguem lá.
  const esperados30 = nomes.slice().sort().reverse().slice(0, 30);
  for (const n of esperados30) assert.ok(restantes.includes(n), `sumiu um dos 30 recentes: ${n}`);

  // E há representante mensal para os 12 meses mais recentes.
  const mesesRestantes = new Set(restantes.map((n) => n.slice(10, 16)));
  assert.ok(mesesRestantes.size >= 12, `esperava >= 12 meses representados, veio ${mesesRestantes.size}`);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('rotação não mexe em backup pré-migração', () => {
  const dir = temp();
  const dirBk = path.join(dir, 'backups');
  const nomes = [];
  for (let i = 1; i <= 40; i++) nomes.push(`financas-202601${String(i % 28 + 1).padStart(2, '0')}-1200${String(i).padStart(2, '0')}.db`);
  nomes.push('pre-migracao-003-20260101-120000.db');
  nomes.push('pre-migracao-004-20260102-120000.db');
  semear(dirBk, nomes);

  rotacionar(dirBk);
  assert.equal(listarBackupsPreMigracao(dirBk).length, 2, 'pré-migração fica fora da rotação de propósito');

  fs.rmSync(dir, { recursive: true, force: true });
});

test('rotação com poucos arquivos não remove nada', () => {
  const dir = temp();
  const dirBk = path.join(dir, 'backups');
  semear(dirBk, ['financas-20260101-120000.db', 'financas-20260102-120000.db']);
  const r = rotacionar(dirBk);
  assert.deepEqual(r.removidos, []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('rotação em diretório vazio ou inexistente não quebra', () => {
  const dir = temp();
  assert.deepEqual(rotacionar(path.join(dir, 'nao-existe')).removidos, []);
  assert.deepEqual(listarBackups(path.join(dir, 'nao-existe')), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Backup automático de 24 h
// ---------------------------------------------------------------------------

test('backup automático: gera se não há nenhum, pula se é recente', async () => {
  const dir = temp();
  const dirBk = path.join(dir, 'backups');
  const db = bancoComDados(path.join(dir, 'financas.db'));

  assert.equal(horasDesdeUltimoBackup(dirBk), null);

  const primeiro = await backupAutomatico(db, dirBk);
  assert.equal(primeiro.criado, true);
  assert.match(primeiro.motivo, /nenhum backup existente/);

  const segundo = await backupAutomatico(db, dirBk);
  assert.equal(segundo.criado, false, 'não gera dois backups na mesma abertura');

  // Envelhece o arquivo em 25 h e tenta de novo.
  const alvo = listarBackups(dirBk)[0].caminho;
  const velho = new Date(Date.now() - 25 * 3600 * 1000);
  fs.utimesSync(alvo, velho, velho);
  assert.ok(horasDesdeUltimoBackup(dirBk) > 24);

  const terceiro = await backupAutomatico(db, dirBk);
  assert.equal(terceiro.criado, true, 'passou de 24 h: tem de gerar');

  await fechar(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Exportação JSON — garantia contra lock-in
// ---------------------------------------------------------------------------

test('exportação JSON é legível e completa', async () => {
  const dir = temp();
  const db = bancoComDados(path.join(dir, 'financas.db'));
  const destino = path.join(dir, 'export.json');

  const r = await exportarJson(db, destino);
  assert.equal(r.tabelas.lancamentos, 3);

  const conteudo = JSON.parse(fs.readFileSync(destino, 'utf8'));
  assert.equal(conteudo.formato, 'financas-export-v1');
  assert.equal(conteudo.dados.lancamentos.length, 3);
  assert.equal(conteudo.dados.lancamentos[0].valor_centavos, -12345);
  assert.equal(typeof conteudo.dados.lancamentos[0].valor_centavos, 'number');
  assert.ok(Number.isInteger(conteudo.dados.lancamentos[0].valor_centavos), 'centavos seguem inteiros no JSON');
  assert.equal(conteudo.dados.lancamentos[1].descricao, 'Salário', 'acento sobrevive ao round-trip');

  await fechar(db);
  fs.rmSync(dir, { recursive: true, force: true });
});
