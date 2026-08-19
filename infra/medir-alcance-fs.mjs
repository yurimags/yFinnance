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

import { fileURLToPath } from 'node:url';

const PADRAO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * A medição inteira, agora uma FUNÇÃO — era um script que só sabia imprimir.
 *
 * Passou a ser exportada na Fase L porque a varredura de vazamento sob condição
 * de ERRO (`infra/medir-erro-resposta.mjs`) precisa exatamente desta lista, e
 * copiá-la para lá seria uma segunda lista escrita à mão para o mesmo conjunto:
 * a rota nova que passasse a tocar `fs` entraria aqui e não lá, e a segunda
 * envelheceria calada (armadilha 24). A saída do CLI não mudou.
 */
export function alcanceFs(raiz = PADRAO) {
const RAIZ = path.resolve(raiz);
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

/**
 * ⛔ AS ROTAS DE `/api/admin/` FICAM FORA DESTE DENOMINADOR, e a exclusão é
 * declarada — não um esquecimento.
 *
 * Quem consome esta lista é `infra/medir-erro-resposta.mjs`, que quebra o disco
 * de propósito e confere o CORPO DE ERRO de cada rota alcançável. A fixture dele
 * autentica um TITULAR, e nenhuma credencial de operador existe ali — a sessão
 * de admin nasce de um hash carregado por ambiente, e embutir um no repositório
 * seria versionar o material da conta que abre a base inteira. Varrê-las assim
 * mediria 401, e um denominador cheio de 401 é um denominador que mente.
 *
 * ⚠️ Elas NÃO ficam sem portão: `tests/admin.test.mjs` visita TODA rota de admin
 * com sessão de verdade e afirma que nenhuma resposta — de sucesso ou de erro —
 * carrega a raiz do volume. É a mesma propriedade; muda quem tem a credencial.
 */
const alcancaveis = rotas
  .filter((r) => !r.caminho.startsWith('/api/admin/'))
  .filter((r) => [...simbolosFs].some((s) => new RegExp(`\\b${s}\\b`).test(r.corpo)));

  return {
    tocaFs: [...tocaFs].sort(),
    simbolosFs: [...simbolosFs].sort(),
    rotas: rotas.map((r) => ({ metodo: r.metodo, caminho: r.caminho })),
    // A identidade é a chave CRUA `MÉTODO /caminho`, comparável por igualdade
    // contra o inventário de `ROTAS` — nunca decorada (armadilha 48).
    alcancaveis: alcancaveis.map((r) => `${r.metodo} ${r.caminho}`),
  };
}

function principal() {
  const r = alcanceFs(process.argv[2]);
  console.log('módulos de src/ que chamam fs.:', r.tocaFs.join(' '));
  console.log('símbolos fs-capazes importados em api.mjs:', r.simbolosFs.join(' '));
  console.log('rotas declaradas em api.mjs:', r.rotas.length);
  console.log('rotas que ALCANÇAM fs:', r.alcancaveis.length);
  for (const x of r.alcancaveis) console.log('  -', x);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('medir-alcance-fs.mjs')) {
  principal();
}
