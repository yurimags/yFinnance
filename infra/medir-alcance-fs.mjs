/**
 * Mede QUANTAS rotas podem produzir um erro de `fs` cuja mensagem carrega o
 * caminho absoluto do servidor. Repetível: `node medir-alcance-fs.mjs`.
 *
 * Método: monta o grafo de imports a partir de `src/http/api.mjs`, marca os
 * módulos que chamam `fs.` diretamente, e depois confere, para cada bloco
 * `rota(...)` de `api.mjs`, se o corpo do manipulador menciona algum símbolo
 * importado de um módulo marcado (ou `fs.` direto).
 *
 * NÃO PEGA: chamada indireta por variável, `import()` dinâmico, e erro de `fs`
 * levantado por middleware antes de a rota ser escolhida.
 */
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = path.resolve(process.argv[2] ?? 'C:/financas');
const SRC = path.join(RAIZ, 'src');

/** Módulos de `src/` que chamam `fs.` no próprio corpo. */
const tocaFs = new Set();
function varrer(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'web') varrer(p); continue; }
    if (!e.name.endsWith('.mjs')) continue;
    const texto = fs.readFileSync(p, 'utf8');
    if (/\bfs\.[a-zA-Z]/.test(texto)) tocaFs.add(path.relative(SRC, p).replace(/\\/g, '/'));
  }
}
varrer(SRC);

const api = fs.readFileSync(path.join(SRC, 'http/api.mjs'), 'utf8');

// Símbolos importados em api.mjs vindos de módulos que tocam fs.
const simbolosFs = new Set();
for (const m of api.matchAll(/import\s+(?:(\w+)|\{([^}]*)\}|\*\s+as\s+(\w+))\s+from\s+'([^']+)'/g)) {
  const [, padrao, chaves, estrela, alvo] = m;
  if (!alvo.startsWith('.')) { if (alvo === 'node:fs') simbolosFs.add(padrao ?? 'fs'); continue; }
  const rel = path.relative(SRC, path.resolve(path.dirname(path.join(SRC, 'http/api.mjs')), alvo)).replace(/\\/g, '/');
  if (!tocaFs.has(rel)) continue;
  if (padrao) simbolosFs.add(padrao);
  if (estrela) simbolosFs.add(estrela);
  if (chaves) for (const c of chaves.split(',')) { const n = c.trim().split(/\s+as\s+/).pop(); if (n) simbolosFs.add(n); }
}

// Cada bloco `rota(...)`: do `rota(` até o `rota(` seguinte (ou fim do arquivo).
const inicios = [...api.matchAll(/^rota\('(\w+)', '([^']+)'/gm)].map((m) => ({
  metodo: m[1], caminho: m[2], de: m.index,
}));
const rotas = inicios.map((r, i) => ({
  ...r, corpo: api.slice(r.de, i + 1 < inicios.length ? inicios[i + 1].de : api.length),
}));

const alcancaveis = rotas.filter((r) => [...simbolosFs].some((s) => new RegExp(`\\b${s}\\b`).test(r.corpo)));

console.log('módulos de src/ que chamam fs.:', [...tocaFs].sort().join(' '));
console.log('símbolos fs-capazes importados em api.mjs:', [...simbolosFs].sort().join(' '));
console.log('rotas declaradas em api.mjs:', rotas.length);
console.log('rotas que ALCANÇAM fs:', alcancaveis.length);
for (const r of alcancaveis) console.log('  -', r.metodo, r.caminho);
