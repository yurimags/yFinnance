/**
 * await-esquecido.test.mjs — o portão da armadilha 58 (O.2b).
 *
 * ## Por que ele nasce ANTES das 284 conversões, e não depois
 *
 * A O.3 troca 284 chamadas síncronas por chamadas `async`. O defeito mais
 * provável dessa troca é também o mais silencioso: um `await` esquecido não
 * quebra nada — devolve uma `Promise`, que é um objeto, que é sempre
 * VERDADEIRO. `if (await achar(id))` esquecido vira `if (Promise)`, que entra
 * no ramo errado toda vez, sem erro, sem log e sem teste vermelho.
 *
 * ## ⛔ O QUE ESTE PORTÃO MEDE, e o que ele NÃO mede (método 13)
 *
 * MEDE quatro formas em que a `Promise` é usada como se fosse o valor:
 *   1. a chamada como INSTRUÇÃO solta (`fazer(x);` numa linha só) — o
 *      dispara-e-esquece, que perde a rejeição junto;
 *   2. a chamada como CONDIÇÃO (`if (achar(id))`, `!achar(id)`) — o caso do
 *      parágrafo acima, e o que mais dói;
 *   3. acesso a MEMBRO do resultado (`listar().length`, `achar(id).nome`) —
 *      `undefined` silencioso;
 *   4. iteração do resultado (`for (… of listar())`, spread) — este pelo menos
 *      lança, mas lança longe da causa.
 *
 * NÃO MEDE: promessa guardada em variável e aguardada depois
 * (`const p = fazer(); … await p`), promessa passada adiante
 * (`Promise.all([f(), g()])`), nem função `async` alcançada por REEXPORTAÇÃO
 * (`export * from`) ou por namespace (`import * as m`). Um portão que tentasse
 * isso por regex viraria fábrica de falso positivo, e portão que grita errado é
 * portão que alguém desliga.
 *
 * ## ⛔ A resolução é POR IMPORT, e a primeira versão deste arquivo provou por quê
 *
 * A versão por TEXTO — "toda chamada a `fechar(` é suspeita porque existe um
 * `fechar` async em algum lugar" — acusou 14 linhas na primeira rodada, e as 14
 * eram legítimas: `fechar` é síncrono em `core/db.mjs` (SQLite) e assíncrono em
 * `core/banco.mjs` (Postgres), e durante a O.3 os dois convivem. Silenciá-las
 * com anotação seria ensinar a desligar o portão justamente na fase em que ele
 * serve para alguma coisa.
 *
 * Agora cada arquivo resolve os próprios nomes: o que ele declara `async`, mais
 * o que ele IMPORTA de um módulo onde o nome é `async`. `app.mjs` importa
 * `fechar` de `./core/db.mjs`, que é síncrono — e some do relatório sozinho, no
 * minuto em que passar a importar de `./core/banco.mjs`.
 *
 * A escotilha de escape existe e é por linha: anotar `await-ok` num comentário
 * da linha. Deve ser rara, e cada uso pede a razão escrita ao lado.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const relativo = (p) => path.relative(RAIZ, p).replace(/\\/g, '/');

function arquivosDeSrc() {
  const encontrados = [];
  const percorrer = (dir) => {
    for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
      const completo = path.join(dir, entrada.name);
      if (entrada.isDirectory()) { percorrer(completo); continue; }
      if (entrada.name.endsWith('.mjs')) encontrados.push(completo);
    }
  };
  percorrer(path.join(RAIZ, 'src'));
  return encontrados.sort();
}

/**
 * Os nomes declarados `async` NESTE arquivo.
 *
 * Cobre as quatro formas que o projeto usa: declaração, expressão em `const`,
 * método de classe e propriedade de objeto literal.
 */
export function declaradosAsync(conteudo) {
  const nomes = new Set();
  const padroes = [
    /\basync\s+function\s*\*?\s*([A-Za-z_$][\w$]*)/g,
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*async\b/g,
    /(?:^|[{;}])\s*(?:static\s+)?async\s+(?!function\b)([A-Za-z_$][\w$]*)\s*\(/gm,
    /\b([A-Za-z_$][\w$]*)\s*:\s*async\b/g,
  ];
  for (const padrao of padroes) {
    for (const m of conteudo.matchAll(padrao)) nomes.add(m[1]);
  }
  nomes.delete('constructor');
  return nomes;
}

/**
 * Os imports nomeados: `nome local` → `{ origem, nomeExportado }`.
 *
 * Ignora `import * as m` e `export * from` de propósito — os dois estão na
 * lista do "não mede" do cabeçalho.
 */
/**
 * ⛔ OS IMPORTS DE NAMESPACE (`import * as contas from …`), e por que eles
 * são o ponto cego que mais custava.
 *
 * `importsNomeados` só via `import { criar } from …`. Mas `src/http/api.mjs`
 * — o arquivo com 103 rotas, o mais importante do projeto — importa TODOS os
 * módulos de domínio como namespace: `import * as contas`. Para o portão,
 * `contas.criar(db)` não era chamada de nada que ele conhecesse.
 *
 * ⚠️ Medido em 21/08/2026: com a resolução por namespace ligada, o portão
 * passou a acusar DEZOITO rotas devolvendo Promise como valor de propriedade.
 * Sem ela, acusava UMA — a única que usava import nomeado.
 *
 * Devolve `Map<prefixo, caminhoDoModulo>`; quem varre resolve `prefixo.nome`
 * conferindo se `nome` é `async` LÁ.
 */
export function importsDeNamespace(conteudo, arquivo) {
  const mapa = new Map();
  const padrao = /import\s*\*\s*as\s+([A-Za-z_$][\w$]*)\s*from\s*['"]([^'"]+)['"]/g;
  for (const m of conteudo.matchAll(padrao)) {
    const origem = m[2];
    if (!origem.startsWith('.')) continue;
    mapa.set(m[1], path.resolve(path.dirname(arquivo), origem));
  }
  return mapa;
}

export function importsNomeados(conteudo, arquivo) {
  const mapa = new Map();
  const padrao = /import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g;
  for (const m of conteudo.matchAll(padrao)) {
    const origem = m[2];
    if (!origem.startsWith('.')) continue; // node:*, pacote: não é nosso código
    const alvo = path.resolve(path.dirname(arquivo), origem);
    for (const pedaco of m[1].split(',')) {
      const texto = pedaco.trim();
      if (!texto) continue;
      const [exportado, local] = texto.split(/\s+as\s+/).map((s) => s.trim());
      mapa.set(local ?? exportado, { origem: alvo, exportado });
    }
  }
  return mapa;
}

/** O índice do parêntese que fecha o aberto em `inicio`. `-1` se a linha acaba antes. */
function fimDaChamada(texto, inicio) {
  let nivel = 0;
  for (let i = inicio; i < texto.length; i++) {
    if (texto[i] === '(') nivel += 1;
    else if (texto[i] === ')') {
      nivel -= 1;
      if (nivel === 0) return i;
    }
  }
  return -1;
}

/**
 * As linhas de `conteudo` que usam o resultado de uma chamada `async` como se
 * já fosse o valor.
 */
/**
 * ⛔ Os métodos ASSÍNCRONOS da camada de dados, vigiados pelo NOME em qualquer
 * receptor (`banco.um(…)`, `db.executar(…)`, `b.todos(…)`).
 *
 * Existem separados porque a resolução por import NÃO os alcança: `um` não é
 * importado de lugar nenhum, é método de `Banco` em `core/banco.mjs`. E são
 * justamente eles que as 284 conversões da O.3 produzem — um portão que
 * resolvesse só o que é importado ignoraria o caso mais comum de todos, que é
 * exatamente o que este arquivo existe para pegar.
 *
 * ⚠️ O preço é o mesmo conservadorismo de antes, agora contido a três nomes
 * curtos e distintivos: um `.um(` de qualquer outra coisa também seria acusado.
 * Nenhum existe hoje, e a escotilha continua sendo anotar `await-ok` na linha.
 */
export const METODOS_DE_BANCO = new Set(['um', 'todos', 'executar']);

/**
 * `qualificados` é o conjunto de `prefixo.nome` (ex.: `contas.criar`) que são
 * async — vindos dos imports de namespace. Eles são vigiados pelo par INTEIRO,
 * e não só pelo nome: `contas.criar` é async, mas um `criar` solto de outra
 * origem pode não ser.
 */
export function suspeitas(conteudo, nomes, metodos = METODOS_DE_BANCO, qualificados = new Set()) {
  const achados = [];
  // `\r?\n` e não `\n`: há arquivo com fim de linha MISTO no repositório
  // (armadilha 71), e dividir por `\n` deixaria um `\r` colado na linha.
  const linhas = conteudo.split(/\r?\n/);

  /**
   * ⛔ OS COMENTÁRIOS DE BLOCO SÃO PULADOS, e a correção veio de um falso
   * positivo REAL: o portão acusou `src/core/assinantes.mjs:24`, que é uma
   * linha de PROSA dentro de um `/**` explicando esta mesma armadilha —
   * a frase continha `porTenant(db, t)` como exemplo do erro.
   *
   * ⚠️ O estrago de não pular não é o ruído: é que a única saída seria anotar
   * `await-ok` num comentário, e isso ensina a desligar o portão em prosa.
   * Um portão que se cala quando alguém escreve sobre ele é pior que nenhum.
   *
   * A varredura é por LINHA, então o estado de "dentro de bloco" tem de ser
   * carregado entre elas — daí a variável fora do laço.
   */
  let emBloco = false;

  for (let i = 0; i < linhas.length; i++) {
    const linha = linhas[i];
    if (/await-ok/.test(linha)) continue;

    const abre = linha.indexOf('/*');
    const fecha = linha.lastIndexOf('*/');
    if (emBloco) {
      if (fecha === -1) continue;
      emBloco = false;
      // O que sobra DEPOIS do `*/` ainda é código e continua sendo varrido.
      if (!linha.slice(fecha + 2).trim()) continue;
    } else if (abre !== -1 && fecha < abre) {
      emBloco = true;
      if (!linha.slice(0, abre).trim()) continue;
    }

    const semComentario = linha.replace(/\/\*.*?\*\//g, '').replace(/\/\/.*$/, '');
    if (/^\s*(export\s+)?(async\s+)?function\b/.test(semComentario)) continue;

    const alvos = [
      ...[...nomes].map((n) => [n, `(^|[^\\w$.])${n.replace(/[$]/g, '\\$')}\\s*\\(`, false]),
      ...[...metodos].map((n) => [n, `()\\.\\s*${n.replace(/[$]/g, '\\$')}\\s*\\(`, true]),
      // `contas.criar(` — o par INTEIRO, com o ponto no meio. Tratado como
      // MÉTODO para que o receptor seja descartado antes de decidir se houve
      // `await`, exatamente como em `banco.um(`.
      ...[...qualificados].map((q) => [q, `()\\b${q.replace('.', '\\.')}\\s*\\(`, true]),
    ];

    for (const [nome, fonte, ehMetodo] of alvos) {
      const chamada = new RegExp(fonte, 'g');
      for (const m of semComentario.matchAll(chamada)) {
        // Na forma de MÉTODO, o que vem antes do ponto é o receptor
        // (`banco`, `this.#pool`, `ctx.db`) — e o que decide se a promessa foi
        // aguardada está antes DELE. Sem descartar o receptor, `await banco.um()`
        // pareceria terminar em "banco" e todo await legítimo viraria infração.
        const antes = ehMetodo
          ? semComentario.slice(0, m.index).replace(/[\w$#.]+$/, '').trimEnd()
          : semComentario.slice(0, m.index + m[1].length).trimEnd();
        const depois = semComentario.slice(m.index + m[0].length);

        // Já aguardada, devolvida, encadeada ou explicitamente descartada.
        if (/\b(await|return|void|yield|typeof|new)$/.test(antes)) continue;
        if (/\)\s*\.\s*(then|catch|finally)\b/.test(depois)) continue;
        if (/(function|class)\s*$/.test(antes)) continue;

        const fecha = fimDaChamada(semComentario, m.index + m[0].length - 1);
        const cauda = fecha === -1 ? '' : semComentario.slice(fecha + 1);

        if (/^\s*\.\s*[A-Za-z_$]/.test(cauda) || /^\s*\[/.test(cauda)) {
          achados.push({ linha: i + 1, nome, motivo: 'membro do resultado', texto: linha.trim() });
          continue;
        }
        if (/\b(if|while|switch)\s*\($/.test(antes)) {
          achados.push({ linha: i + 1, nome, motivo: 'condição', texto: linha.trim() });
          continue;
        }
        if (/\bof\s*$/.test(antes) || /\.\.\.$/.test(antes)) {
          achados.push({ linha: i + 1, nome, motivo: 'iteração do resultado', texto: linha.trim() });
          continue;
        }
        if (/!\s*$/.test(antes)) {
          achados.push({ linha: i + 1, nome, motivo: 'negação do resultado', texto: linha.trim() });
          continue;
        }
        /**
         * ⛔ VALOR DE PROPRIEDADE — a forma mais cara de todas, e a que este
         * portão deixava passar.
         *
         * `rota(…, ({ db }) => ({ lotes: importacao.listarLotes(db) }))` não
         * dá erro nenhum: `JSON.stringify` de uma Promise devolve `{}`, e a
         * rota responde **HTTP 200 com `{"lotes":{}}`**. O cliente vê uma
         * lista vazia e conclui que não há lotes.
         *
         * ⚠️ Medido em 21/08/2026: DEZOITO rotas de `http/api.mjs` estavam
         * nesta forma depois da O.3, e nenhum teste as pegava — os testes de
         * domínio chamam a função direto, onde ela funciona.
         *
         * A forma é `{ chave: f(…) }` ou `chave: f(…)` no começo da linha. O
         * `?` de um ternário (`a ? b : f()`) NÃO casa, porque a exigência de
         * um identificador colado no `:` o exclui.
         */
        if (/(^|[{,(])\s*[A-Za-z_$][\w$]*\s*:\s*$/.test(antes)) {
          achados.push({ linha: i + 1, nome, motivo: 'valor de propriedade', texto: linha.trim() });
          continue;
        }

        /**
         * ⛔ ARGUMENTO de outra chamada: `traduzir(lerOffset(db))`.
         *
         * A função de fora recebe uma Promise onde espera um número, e o
         * resultado é `NaN`, `[object Promise]` ou um `where` que não casa com
         * nada — nunca uma exceção.
         *
         * ⚠️ `Promise.all([f(), g()])` é legítimo e cai aqui. A escotilha é
         * anotar `await-ok` na linha, **com a razão** — que é o mesmo preço
         * das outras formas.
         */
        // ⚠️ Dentro de um ARRAY não vale: `Promise.all([f(), g()])` é a forma
        // canônica de disparar em paralelo e aguardar depois, e acusá-la
        // ensinaria a anotar `await-ok` no lugar mais legítimo que existe.
        // O teste recíproco deste arquivo crava esse caso.
        const dentroDeArray = (antes.match(/\[/g) || []).length > (antes.match(/\]/g) || []).length;

        /**
         * ⛔ `assert.rejects(promessa, …)` RECEBE a promessa não aguardada, e
         * acusá-la não é só ruído: é uma instrução para quebrar o teste.
         *
         * Aconteceu. Em 21/08/2026 o corretor automático leu esta regra, pôs
         * `await` dentro de 3 `assert.rejects` de `tests/banco.test.mjs`, e os
         * três testes de ROLLBACK passaram a falhar com o erro que eles existem
         * para provar que acontece — `Error: boom` escapando porque a promessa
         * rejeitou ANTES de o assert recebê-la. A suíte foi de 14/14 para 11/3.
         *
         * ⚠️ O `await` de FORA (`await assert.rejects(…)`) continua certo e
         * continua sendo exigido: é ele que espera a asserção terminar.
         */
        const ehArgumentoDeRejects = /assert\s*\.\s*(rejects|doesNotReject)\s*\(\s*$/.test(antes);
        if (!dentroDeArray && !ehArgumentoDeRejects
          && /[(,]\s*$/.test(antes) && !/\b(await|return|void|yield|typeof|new)\s*[(,]\s*$/.test(antes)) {
          achados.push({ linha: i + 1, nome, motivo: 'argumento de outra chamada', texto: linha.trim() });
          continue;
        }

        /**
         * ⛔ ATRIBUIÇÃO — o terceiro ponto cego, e o que custou mais caro.
         *
         * `const u = auth.registrar_(db, …); const c = auth.porEmail(db, u.email);`
         * — `u` é uma Promise, `u.email` é `undefined`, e o `where email = null`
         * da linha seguinte não casa com nada. O 500 que sai aponta para
         * `u.usuario_id`, DUAS funções depois da causa. Medido em 21/08/2026: era
         * a forma de TODA a rota de cadastro e de login depois da O.3, e nem o
         * portão nem os testes de domínio a viam.
         *
         * ⛔ O DEFAULT AQUI É INVERTIDO em relação ao resto do arquivo: guardar
         * uma promessa numa variável de propósito é legítimo, mas é RARO, e
         * esquecer o `await` numa atribuição é o erro mais comum que existe. A
         * escotilha é `await-ok` com a razão — e o teste recíproco abaixo crava
         * que a forma anotada continua passando.
         */
        if (/[^=!<>]=\s*$/.test(antes)) {
          achados.push({ linha: i + 1, nome, motivo: 'atribuição sem await', texto: linha.trim() });
          continue;
        }

        if (antes === '' && /^\s*;?\s*$/.test(cauda)) {
          achados.push({ linha: i + 1, nome, motivo: 'chamada solta', texto: linha.trim() });
        }
      }
    }
  }
  return achados;
}

/**
 * O conjunto de nomes assíncronos VISÍVEIS de dentro de `arquivo`: os que ele
 * declara, mais os que ele importa de um módulo onde são `async`.
 */
/**
 * Os pares `prefixo.nome` async visíveis de dentro de `arquivo`, vindos dos
 * imports de namespace.
 */
export function qualificadosAssincronos(arquivo, fontes) {
  const conteudo = fontes.get(arquivo);
  const fora = new Set();
  for (const [prefixo, origem] of importsDeNamespace(conteudo, arquivo)) {
    if (!fontes.has(origem)) continue;
    for (const nome of declaradosAsync(fontes.get(origem))) fora.add(`${prefixo}.${nome}`);
  }
  return fora;
}

export function nomesAssincronosVisiveis(arquivo, fontes) {
  const conteudo = fontes.get(arquivo);
  const visiveis = new Set(declaradosAsync(conteudo));
  for (const [local, { origem, exportado }] of importsNomeados(conteudo, arquivo)) {
    const alvo = fontes.has(origem) ? origem : null;
    if (!alvo) continue;
    if (declaradosAsync(fontes.get(alvo)).has(exportado)) visiveis.add(local);
  }
  return visiveis;
}

// ---------------------------------------------------------------------------
// O portão em si.
// ---------------------------------------------------------------------------

test('DoD — nenhuma Promise usada como se fosse o valor em src/ (armadilha 58)', () => {
  const arquivos = arquivosDeSrc();
  const fontes = new Map(arquivos.map((a) => [a, fs.readFileSync(a, 'utf8')]));

  const infracoes = [];
  for (const arquivo of arquivos) {
    const nomes = nomesAssincronosVisiveis(arquivo, fontes);
    const qualificados = qualificadosAssincronos(arquivo, fontes);
    for (const s of suspeitas(fontes.get(arquivo), nomes, METODOS_DE_BANCO, qualificados)) {
      infracoes.push(`${relativo(arquivo)}:${s.linha} — ${s.motivo} de ${s.nome}(): ${s.texto}`);
    }
  }

  assert.deepEqual(infracoes, [], `await esquecido (ou anote "await-ok" na linha, com a razão):\n${infracoes.join('\n')}`);
});

// ---------------------------------------------------------------------------
// O portão do portão.
//
// ⛔ Um portão que não sabe reprovar é decoração. Estes casos são o controle
// POSITIVO da armadilha 69: eles provam que o `deepEqual` acima está vazio
// porque `src/` está limpo, e não porque a varredura devolve vazio sempre.
// ---------------------------------------------------------------------------

const NOMES_DE_TESTE = new Set(['achar', 'listar']);

test('o portão reprova de verdade — os cinco motivos, um a um', () => {
  const casos = [
    ['if (achar(id)) return 1;', 'condição'],
    ['if (!achar(id)) return 1;', 'negação do resultado'],
    ['const n = listar().length;', 'membro do resultado'],
    ['for (const x of listar()) {}', 'iteração do resultado'],
    ['  achar(id);', 'chamada solta'],
    // A forma que a O.3 produz 284 vezes.
    ['  banco.executar(sql, params);', 'chamada solta'],
    ['if (banco.um(sql, [id])) return 1;', 'condição'],
    ['const n = banco.todos(sql).length;', 'membro do resultado'],
    ['for (const l of banco.todos(sql)) {}', 'iteração do resultado'],
    ['if (!this.#db.um(sql)) return 1;', 'negação do resultado'],
  ];
  for (const [codigo, motivo] of casos) {
    const achados = suspeitas(codigo, NOMES_DE_TESTE);
    assert.equal(achados.length, 1, `esperava 1 achado em ${JSON.stringify(codigo)}, veio ${achados.length}`);
    assert.equal(achados[0].motivo, motivo, `motivo errado para ${JSON.stringify(codigo)}`);
  }
});

test('o portão NÃO reprova o que é legítimo — e é isso que o mantém ligado', () => {
  const limpos = [
    'if (await achar(id)) return 1;',
    'const n = (await listar()).length;',
    'for (const x of await listar()) {}',
    'await achar(id);',
    'return achar(id);',
    'await Promise.all([achar(1), achar(2)]);',
    'achar(id).then((r) => r);',
    'void achar(id);',
    'achar(id); // await-ok: dispara e esquece de propósito',
    // ⚠️ `const p = achar(id);` SAIU desta lista e virou infração. Guardar a
    // promessa numa variável é legítimo e é raro; esquecer o `await` numa
    // atribuição é o erro mais comum que existe, e foi a forma de toda a rota de
    // cadastro depois da O.3. A escotilha continua sendo anotar — com a razão.
    'const p = achar(id); // await-ok: a promessa é passada adiante sem ser lida',
    // ⛔ Sem esta linha, o portão manda pôr `await` dentro do `assert.rejects` —
    // e isso QUEBRA o teste: a promessa rejeita antes de o assert recebê-la.
    // Já aconteceu, em 3 testes de rollback de `banco.test.mjs`.
    'await assert.rejects(achar(id), /erro/);',
    'export async function achar(id) {',
    'obj.achar(id);',
    'const linha = await banco.um(sql, [id]);',
    'return banco.todos(sql);',
    'await this.#pool.executar(sql);',
    'const nomes = (await banco.todos(sql)).map((r) => r.nome);',
    'for (const l of await banco.todos(sql)) {}',
  ];
  for (const codigo of limpos) {
    assert.deepEqual(suspeitas(codigo, NOMES_DE_TESTE), [], `falso positivo em ${JSON.stringify(codigo)}`);
  }
});

test('declaradosAsync — as quatro formas de declarar, e nenhuma síncrona junto', () => {
  const fonte = [
    'export async function a() {}',
    'const b = async () => {};',
    'class C { async c() {} }',
    'const o = { d: async () => {} };',
    'export function sincrona() {}',
    'const naoAsync = () => {};',
  ].join('\n');
  assert.deepEqual([...declaradosAsync(fonte)].sort(), ['a', 'b', 'c', 'd']);
});

test('a resolução é por IMPORT — o mesmo nome, síncrono num módulo e async noutro', () => {
  const dirA = path.join(RAIZ, 'src', 'x.mjs');
  const fontes = new Map([
    [path.join(RAIZ, 'src', 'sincrono.mjs'), 'export function fechar(db) {}'],
    [path.join(RAIZ, 'src', 'assincrono.mjs'), 'export async function fechar(db) {}'],
    [dirA, "import { fechar } from './sincrono.mjs';\nfechar(db);"],
  ]);
  assert.deepEqual([...nomesAssincronosVisiveis(dirA, fontes)], [], 'importou o síncrono: nada a vigiar');

  fontes.set(dirA, "import { fechar } from './assincrono.mjs';\nfechar(db);");
  assert.deepEqual([...nomesAssincronosVisiveis(dirA, fontes)], ['fechar']);
  assert.equal(suspeitas(fontes.get(dirA), new Set(['fechar'])).length, 1);
});
