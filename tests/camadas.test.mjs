/**
 * Portão das CAMADAS DE MÓDULO (Fase F, §5.3 — ADR-0048).
 *
 * ## A barreira que não tinha portão
 *
 * `src/app.mjs` importa `src/http/rotas.mjs` (linha 15). Logo, qualquer módulo
 * de `src/http/` que importe `app.mjs` fecha o ciclo
 * `api → provisionar → app → rotas → api`. A Fase E o evitou movendo
 * `excluirAssinante` para `core/exclusao.mjs`, e deixou `provisionar.mjs`
 * REEXPORTANDO o nome antigo — ou seja, o caminho para reintroduzir o ciclo
 * continuou aberto, e continuou sem nada afirmando que ele é proibido.
 *
 * ESM tolera ciclo: os módulos resolvem, o `import` devolve um binding vivo, e o
 * sintoma só aparece quando um valor é LIDO antes de o módulo do outro lado ter
 * terminado de avaliar. `rotas.mjs` tem efeito de topo — ele chama
 * `compilarRotas()` na linha 22 —, então um ciclo aqui não dá `ReferenceError`
 * previsível: dá uma tabela de rotas pela metade, dependendo de quem foi
 * importado primeiro. É a pior categoria de defeito: ordem-dependente e mudo.
 *
 * Era barreira sem portão, exatamente como `SEM_TOKEN` antes da `T-A.1`.
 *
 * ## A regra, medida em 17/08/2026
 *
 *     ls src/*.mjs
 *     src/app.mjs  src/cobranca.mjs  src/manutencao.mjs  src/provisionar.mjs
 *
 *     grep -rn "from '\.\./\(app\|provisionar\|manutencao\|cobranca\)\.mjs'" \
 *          src/core src/dominio src/integracoes src/http src/importadores
 *     src/http/api.mjs:41:import * as cobranca from '../cobranca.mjs';
 *
 * Uma única travessia de camada para a raiz, e é `cobranca.mjs` — que não
 * importa nada de `http/` (só `core/` e `integracoes/`), então não fecha ciclo.
 *
 * A regra NÃO é uma blocklist de três nomes: seria a segunda lista que envelhece
 * calada (armadilha 24) no dia em que um quinto módulo de raiz aparecer. É uma
 * regra de CAMADA — nenhum módulo dentro de `src/<camada>/` importa módulo da
 * raiz de `src/` — mais uma lista EXPLÍCITA de bibliotecas isentas, com portão
 * de pertinência: módulo de raiz novo e não classificado reprova a suíte.
 *
 * ## ⚠️ O que este arquivo NÃO pega (armadilha 25)
 *
 *   - `import()` com especificador COMPUTADO. A varredura lê texto: ela pega
 *     `import('../app.mjs')` literal, e não pega `import('../' + nome)`;
 *   - `createRequire`, `process.binding` e afins — nenhum deles é usado hoje,
 *     e nada aqui impede que passem a ser;
 *   - ciclo INTERNO a uma camada (`http/a → http/b → http/a`). A regra é sobre
 *     a travessia camada→raiz, que é a que produz o ciclo medido acima;
 *   - o fato de `cobranca.mjs` não importar `http/`. Isso é AFIRMADO por um caso
 *     próprio abaixo, porque a isenção dela depende disso e nada mais garante.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');

/**
 * Módulos da raiz de `src/` que são PONTOS DE ENTRADA: eles montam o app, e
 * puxam as camadas para dentro. Nenhuma camada pode importá-los.
 */
const PONTOS_DE_ENTRADA = new Set(['app.mjs', 'manutencao.mjs', 'provisionar.mjs']);

/**
 * Módulos da raiz de `src/` que são BIBLIOTECA: uma camada pode importá-los.
 *
 * ⛔ Acrescentar um nome aqui é decisão de arquitetura. A isenção só é válida
 * enquanto o módulo não importar nada de `src/http/` — e é isso que o caso
 * "biblioteca de raiz não importa camada de entrega" afirma.
 */
const BIBLIOTECAS_DE_RAIZ = new Set(['cobranca.mjs']);

/**
 * Diretórios de `src/` que são CAMADA: código que o app monta por dentro.
 *
 * ⚠️ `ferramentas/` NÃO está aqui, e a primeira versão deste portão errou nisso
 * — ela derivava as camadas de `readdirSync` e reprovou com 10 travessias, todas
 * de `ferramentas/*` para `app.mjs` e `manutencao.mjs`. O portão estava certo
 * sobre o fato e errado sobre o nome: `ferramentas/` é o diretório dos pontos de
 * entrada de linha de comando, e importar o topo é o que eles existem para
 * fazer. Nenhuma outra camada tinha travessia. É a armadilha 20 — perguntar
 * "o que este nome SIGNIFICA?" antes de "o que conserto no código?".
 */
const CAMADAS = new Set(['core', 'dominio', 'http', 'importadores', 'integracoes']);

/** Diretórios de `src/` que são PONTO DE ENTRADA: podem importar o topo. */
const DIRETORIOS_DE_ENTRADA = new Set(['ferramentas']);

/** Diretórios de `src/` que não contêm módulo nenhum a classificar. */
const DIRETORIOS_SEM_CODIGO = new Set(['web', 'migrations', 'migrations-assinantes', 'migrations-pg']);

/** Todo `.mjs` sob `dir`, recursivo, como caminho relativo a `src/`. */
function arquivosDe(dir) {
  const achados = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) achados.push(...arquivosDe(p));
    else if (e.name.endsWith('.mjs')) achados.push(path.relative(SRC, p).replace(/\\/g, '/'));
  }
  return achados;
}

/** Os especificadores LITERAIS que `arquivo` importa — estáticos e dinâmicos. */
function importesDe(relativo) {
  const texto = fs.readFileSync(path.join(SRC, relativo), 'utf8');
  const especificadores = [];
  for (const m of texto.matchAll(/^\s*(?:import|export)\b[^;'"]*from\s*['"]([^'"]+)['"]/gm)) {
    especificadores.push(m[1]);
  }
  for (const m of texto.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)) especificadores.push(m[1]);
  for (const m of texto.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) especificadores.push(m[1]);
  return especificadores;
}

/** O especificador resolve para um `.mjs` na raiz de `src/`? Devolve o nome, ou null. */
function moduloDeRaiz(relativo, especificador) {
  if (!especificador.startsWith('.')) return null;
  const alvo = path.resolve(path.dirname(path.join(SRC, relativo)), especificador);
  if (path.dirname(alvo) !== SRC) return null;
  return path.basename(alvo);
}

// ---------------------------------------------------------------------------
// 1. Pertinência: nenhum módulo de raiz fica sem classificação
// ---------------------------------------------------------------------------

test('todo diretório de src/ é camada, ponto de entrada, ou declarado sem código', () => {
  const dirs = fs.readdirSync(SRC, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();

  const classificados = new Set([...CAMADAS, ...DIRETORIOS_DE_ENTRADA, ...DIRETORIOS_SEM_CODIGO]);
  const semClasse = dirs.filter((d) => !classificados.has(d));
  assert.deepEqual(
    semClasse, [],
    'diretório novo em src/ sem classificação — decida se ele é camada (não pode importar o topo) ou entrada',
  );

  const fantasmas = [...classificados].filter((d) => !dirs.includes(d)).sort();
  assert.deepEqual(fantasmas, [], 'diretório classificado que não existe em src/');

  // `web/` é o frontend e `migrations*/` são `.sql`: se algum passar a ter
  // `.mjs`, a isenção deixa de ser verdade e a classificação tem de mudar.
  for (const d of DIRETORIOS_SEM_CODIGO) {
    assert.deepEqual(
      arquivosDe(path.join(SRC, d)).filter((a) => !a.startsWith('web/')), [],
      `${d}/ foi declarado sem código e tem .mjs dentro`,
    );
  }
});

test('todo módulo na raiz de src/ é ponto de entrada ou biblioteca declarada', () => {
  const naRaiz = fs.readdirSync(SRC, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith('.mjs'))
    .map((e) => e.name)
    .sort();

  assert.ok(naRaiz.length >= 4, `esperava ao menos os 4 módulos de raiz medidos, achei ${naRaiz.length}`);

  const classificados = new Set([...PONTOS_DE_ENTRADA, ...BIBLIOTECAS_DE_RAIZ]);
  const semClasse = naRaiz.filter((n) => !classificados.has(n));
  assert.deepEqual(
    semClasse, [],
    'módulo novo na raiz de src/ sem classificação — decida se as camadas podem importá-lo',
  );

  const fantasmas = [...classificados].filter((n) => !naRaiz.includes(n)).sort();
  assert.deepEqual(fantasmas, [], 'nome classificado que não existe na raiz de src/');

  const nosDois = [...PONTOS_DE_ENTRADA].filter((n) => BIBLIOTECAS_DE_RAIZ.has(n));
  assert.deepEqual(nosDois, [], 'um módulo não pode ser ponto de entrada E biblioteca');
});

// ---------------------------------------------------------------------------
// 2. A regra: camada nenhuma importa ponto de entrada
// ---------------------------------------------------------------------------

test('nenhum módulo de camada importa um ponto de entrada da raiz', () => {
  const violacoes = [];
  for (const camada of CAMADAS) {
    for (const arquivo of arquivosDe(path.join(SRC, camada))) {
      for (const especificador of importesDe(arquivo)) {
        const raiz = moduloDeRaiz(arquivo, especificador);
        if (raiz && PONTOS_DE_ENTRADA.has(raiz)) violacoes.push(`${arquivo} -> ${raiz}`);
      }
    }
  }
  assert.deepEqual(
    violacoes, [],
    'camada importando ponto de entrada: isto fecha o ciclo api → provisionar → app → rotas → api',
  );
});

test('a API, a adesão e o cadastro usam a biblioteca declarada de cobrança', () => {
  const travessias = [];
  for (const camada of CAMADAS) {
    for (const arquivo of arquivosDe(path.join(SRC, camada))) {
      for (const especificador of importesDe(arquivo)) {
        const raiz = moduloDeRaiz(arquivo, especificador);
        if (raiz) travessias.push(`${arquivo} -> ${raiz}`);
      }
    }
  }
  const proibidas = travessias.filter((t) => !BIBLIOTECAS_DE_RAIZ.has(t.split(' -> ')[1]));
  assert.deepEqual(proibidas, [], 'travessia camada → raiz fora da lista de bibliotecas');

  // A medição de 17/08/2026, cravada para que uma travessia NOVA seja uma
  // decisão e não um efeito colateral — mesmo sendo para biblioteca isenta.
  assert.deepEqual(travessias.sort(), [
    'http/adesao.mjs -> cobranca.mjs',
    'http/api.mjs -> cobranca.mjs',
    'http/cadastro.mjs -> cobranca.mjs',
  ]);
});

// ---------------------------------------------------------------------------
// 3. A isenção de `cobranca.mjs` só vale enquanto ela não voltar para `http/`
// ---------------------------------------------------------------------------

test('biblioteca de raiz não importa a camada de entrega', () => {
  for (const nome of BIBLIOTECAS_DE_RAIZ) {
    for (const especificador of importesDe(nome)) {
      assert.ok(
        !/^\.\/http\//.test(especificador),
        `${nome} importa ${especificador}: a isenção dela existe porque ela NÃO alcança http/`,
      );
    }
  }
});

// ---------------------------------------------------------------------------
// 4. O portão vê o defeito? A afirmação de que o ciclo é possível
// ---------------------------------------------------------------------------

/**
 * Sem isto, os casos acima poderiam estar verdes por `app.mjs` não importar
 * `http/` — e aí não haveria ciclo a evitar, e o portão seria decorativo.
 * O ciclo é real porque a seta de volta existe.
 */
test('a seta de volta existe: app.mjs importa http/', () => {
  const deApp = importesDe('app.mjs');
  assert.ok(
    deApp.some((e) => e.startsWith('./http/')),
    `app.mjs deixou de importar http/ — reveja se este portão ainda descreve o ciclo: ${deApp.join(' ')}`,
  );
});
