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

/**
 * ⛔ AS TRÊS ÁRVORES, e não só `src/` (Fase Q, passo Q.2).
 *
 * O portão varria apenas `src/`, e a omissão custou caro. Apontado para
 * `tests/` em 21/08/2026, ele acusou 66 suspeitas — e as 22 de
 * `relatorios.test.mjs` eram REAIS: o cenário inteiro não gravava nada, e os
 * relatórios passavam conferidos contra um banco vazio. Um teste que não grava
 * o que diz gravar é pior que teste nenhum, porque ele produz confiança.
 *
 * ⚠️ A resolução por import continua sendo por ARQUIVO, e o mapa de fontes
 * precisa conter as três árvores: `tests/relatorios.test.mjs` importa de
 * `../src/dominio/…`, e sem `src/` no mapa nenhum nome seria reconhecido como
 * `async`. É por isso que o conjunto varrido é um subconjunto do mapa, e não o
 * mapa inteiro.
 */
const ARVORES = ['src', 'tests', 'infra'];

function arquivosMjs(...dirs) {
  const encontrados = [];
  const percorrer = (dir) => {
    for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
      const completo = path.join(dir, entrada.name);
      if (entrada.isDirectory()) { percorrer(completo); continue; }
      if (entrada.name.endsWith('.mjs')) encontrados.push(completo);
    }
  };
  for (const d of dirs) percorrer(path.join(RAIZ, d));
  return encontrados.sort();
}

function arquivosDeSrc() {
  return arquivosMjs('src');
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
  // Wrappers que devolvem a Promise do banco também são assíncronos no ponto
  // de uso, mesmo sem a palavra async (por exemplo admins.criar).
  const codigo = conteudo.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const m of codigo.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\([^]*?\)\s*\{/g)) {
    const inicio = m.index + m[0].length - 1;
    let nivel = 0, aspas = null, fim = inicio;
    for (; fim < codigo.length; fim++) {
      const c = codigo[fim];
      if (aspas) {
        if (c === '\\') fim++;
        else if (c === aspas) aspas = null;
      } else if (["'", '"', '`'].includes(c)) aspas = c;
      else if (c === '{') nivel++;
      else if (c === '}' && --nivel === 0) break;
    }
    const corpo = codigo.slice(inicio + 1, fim);
    if (/^\s*return\s+(?:transacao\s*\(|(?:db|b|banco)\.(?:um|todos|executar)\s*\()/m.test(corpo)) nomes.add(m[1]);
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

/** Índice do parêntese que fecha o aberto em `inicio`; pode atravessar linhas. */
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

  /**
   * ⛔ A CAUDA DA LINHA DE CÓDIGO ANTERIOR — e por que uma varredura por linha
   * precisa dela.
   *
   * "Chamada solta" quer dizer *a instrução COMEÇA aqui*. Uma varredura por
   * linha não sabe disso: ela vê o começo da linha e conclui que nada veio
   * antes. Duas formas legítimas caem exatamente nesse buraco, e as duas são
   * comuns:
   *
   *     const criarTabela = (banco) =>        // arrow com retorno implícito
   *       banco.executar(`create table …`);   // ← acusada como solta
   *
   *     await assert.rejects(                 // o argumento abre na linha de cima
   *       transacao(banco, async (b) => {     // ← acusada como solta
   *
   * Nas duas, a promessa é devolvida ou entregue a quem a aguarda. Pôr `await`
   * ali seria ERRADO na segunda — é o mesmo estrago que já custou três testes de
   * rollback de `banco.test.mjs` (ver a nota de `assert.rejects` abaixo).
   *
   * ⚠️ A alternativa era anotar `await-ok` em cada uma, e isso é pior: ensina a
   * desligar o portão nas formas mais corretas que o projeto tem.
   */
  let caudaAnterior = '';
  const CONTINUA = /(=>|[([,{]|&&|\|\||\?|:|return|await|yield|void)$/;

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

    /**
     * ⛔ Os LITERAIS DE TEXTO saem junto com os comentários.
     *
     * Uma chamada dentro de aspas nunca é uma chamada — e este arquivo é a
     * prova viva: os casos do "portão do portão" logo abaixo são strings com
     * `if (achar(id))` dentro, e a varredura acusava as próprias fixtures que
     * existem para provar que ela funciona. Anotá-las com `await-ok` seria
     * ensinar a desligar o portão dentro do teste do portão.
     *
     * ⚠️ Só aspas simples e duplas. CRASE FICA: `${listar()}` é interpolação, é
     * código de verdade, e uma promessa ali sai como `[object Promise]` no meio
     * de um SQL ou de uma mensagem — exatamente a classe de defeito que este
     * arquivo persegue.
     */
    const semComentario = linha
      .replace(/\/\*.*?\*\//g, '')
      .replace(/\/\/.*$/, '')
      .replace(/'(?:[^'\\]|\\.)*'/g, "''")
      .replace(/"(?:[^"\\]|\\.)*"/g, '""');
    if (/^\s*(export\s+)?(async\s+)?function\b/.test(semComentario)) continue;

    const alvos = [
      // ⛔ O espalhamento entra EXPLICITAMENTE na alternativa da esquerda.
      // `[^\w$.]` exclui o ponto de propósito — é o que impede `obj.listar(` de
      // ser confundido com o `listar(` importado. Só que ele excluía junto
      // `...listar(db)`, que é a forma mais silenciosa de todas: `{ ...promessa }`
      // é `{}`, e a rota responde 200 sem campo nenhum. Medido na Fase Q, em
      // `GET /api/assistente` e `POST /api/admin/logout`.
      ...[...nomes].map((n) => [n, `(^|\\.\\.\\.|[^\\w$.])${n.replace(/[$]/g, '\\$')}\\s*\\(`, false]),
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
        /**
         * ⛔ O RECEPTOR é descartado — mas NUNCA o `...` que vem antes dele.
         *
         * `[\w$#.]+$` engolia os três pontos junto com o nome, porque `.` está
         * na classe. Consequência medida em 22/08/2026: `...assistente.estado(db)`
         * — espalhamento de uma função `async` — chegava aqui com `antes` vazio
         * e escapava de TODAS as formas. E `{ ...promessa }` é `{}`: a rota
         * `GET /api/assistente` respondia **200 sem nenhum campo**, e a promessa
         * solta ia estourar noutro lugar, depois.
         *
         * O padrão novo exige que a captura COMECE por caractere de palavra, e
         * por isso ela não pode começar no ponto: `banco.um(` continua tendo o
         * receptor removido, e `...banco.um(` conserva os três pontos.
         */
        const antes = ehMetodo
          ? semComentario.slice(0, m.index).replace(/[\w$#]+(?:\.[\w$#]+)*$/, '').trimEnd()
          : semComentario.slice(0, m.index + m[1].length).trimEnd();
        if (/(function|class)\s*$/.test(antes)) continue;

        // A chamada pode fechar em outra linha; await tem a mesma precedência
        // em ambas as formas. Preserva o ponto de início para o diagnóstico.
        const restante = [semComentario, ...linhas.slice(i + 1)].join('\n')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/\/\/[^\n]*/g, '')
          .replace(/'(?:[^'\\]|\\.)*'/g, "''")
          .replace(/"(?:[^"\\]|\\.)*"/g, '""');
        const fecha = fimDaChamada(restante, m.index + m[0].length - 1);
        const cauda = fecha === -1 ? '' : restante.slice(fecha + 1);
        // Uma chave na mesma linha distingue a forma abreviada de método. Uma chamada
        // solta seguida de um bloco na linha seguinte continua sendo verificada.
        if (!ehMetodo && /(?:^|[{,])\s*(?:async)?$/.test(antes) && /^[ \t]*\{/.test(cauda)) continue;
        if (/^\s*\.\s*(then|catch|finally)\b/.test(cauda)) continue;

        /**
         * ⛔ ACESSO A MEMBRO — conferido ANTES do `await`, e a ordem é o ponto.
         *
         * `await listar(db).length` **parece** aguardado e não é: `await` tem
         * precedência MENOR que o acesso a membro, então o motor avalia
         * `listar(db).length` primeiro — `.length` de uma Promise, que é
         * `undefined` — e só então aguarda esse `undefined`. O certo é
         * `(await listar(db)).length`.
         *
         * ⚠️ Medido em 22/08/2026 em `tests/recorrencia.test.mjs`:
         * `await assinaturas.alertas(db, …).aumentos.length` e
         * `await orcamentos.situacao(db, …).itens[0]`. O sintoma é
         * `TypeError: Cannot read properties of undefined`, longe da linha, e o
         * portão estava CEGO para ele — o `await` no começo o fazia pular a
         * suspeita inteira.
         *
         * `(await f()).x` não cai aqui: o `)` do próprio `await` fica na cauda,
         * e ela não começa por ponto.
         */
        if (/^\s*\.\s*[A-Za-z_$]/.test(cauda) || /^\s*\[/.test(cauda)) {
          achados.push({ linha: i + 1, nome, motivo: 'membro do resultado', texto: linha.trim() });
          continue;
        }

        // Já aguardada, devolvida ou explicitamente descartada.
        if (/\b(await|return|void|yield|typeof|new)$/.test(antes)) continue;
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

        // ⛔ Só é SOLTA se a instrução começa aqui. Ver `caudaAnterior`.
        const corpoDeControle = /^(?:for|if|while)\s*\(.*\)\s*$/.test(antes.trim());
        if ((antes === '' || corpoDeControle) && /^\s*;?\s*$/.test(cauda.split('\n')[0]) && (corpoDeControle || !CONTINUA.test(caudaAnterior))) {
          achados.push({ linha: i + 1, nome, motivo: 'chamada solta', texto: linha.trim() });
        }
      }
    }

    const codigo = semComentario.trimEnd();
    if (codigo.trim()) caudaAnterior = codigo;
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

/**
 * O mapa de fontes das três árvores, lido UMA vez.
 *
 * ⚠️ Ele é o universo de RESOLUÇÃO, não o de varredura: um arquivo de `tests/`
 * só reconhece `contas.criar` como `async` porque `src/dominio/contas.mjs` está
 * neste mapa.
 */
function mapaDeFontes() {
  const arquivos = arquivosMjs(...ARVORES);
  return { arquivos, fontes: new Map(arquivos.map((a) => [a, fs.readFileSync(a, 'utf8')])) };
}

function infracoesDe(prefixo) {
  const { arquivos, fontes } = mapaDeFontes();
  const infracoes = [];
  for (const arquivo of arquivos) {
    if (!relativo(arquivo).startsWith(`${prefixo}/`)) continue;
    const nomes = nomesAssincronosVisiveis(arquivo, fontes);
    const qualificados = qualificadosAssincronos(arquivo, fontes);
    for (const s of suspeitas(fontes.get(arquivo), nomes, METODOS_DE_BANCO, qualificados)) {
      infracoes.push(`${relativo(arquivo)}:${s.linha} — ${s.motivo} de ${s.nome}(): ${s.texto}`);
    }
  }
  return infracoes;
}

/**
 * ⛔ UM CASO POR ÁRVORE, e não um só com as três dentro.
 *
 * Um `deepEqual` único diria "há 3 infrações" sem dizer onde a disciplina
 * quebrou — e as três árvores têm donos diferentes: `src/` é o produto,
 * `tests/` é a suíte que o prova, `infra/` são as ferramentas de medição. Um
 * vermelho em `src/` é defeito no que o cliente usa; um vermelho em `tests/` é
 * um portão que aprova sem medir.
 */
for (const arvore of ARVORES) {
  test(`DoD — nenhuma Promise usada como se fosse o valor em ${arvore}/ (armadilha 58)`, () => {
    const infracoes = infracoesDe(arvore);
    assert.deepEqual(
      infracoes, [],
      `await esquecido em ${arvore}/ (ou anote "await-ok" na linha, com a razão):\n${infracoes.join('\n')}`,
    );
  });
}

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
    ['  achar(id)\n  { const outro = 1; }', 'chamada solta'],
    // A forma que a O.3 produz 284 vezes.
    ['  banco.executar(sql, params);', 'chamada solta'],
    ['if (banco.um(sql, [id])) return 1;', 'condição'],
    ['const n = banco.todos(sql).length;', 'membro do resultado'],
    ['for (const l of banco.todos(sql)) {}', 'iteração do resultado'],
    ['if (!this.#db.um(sql)) return 1;', 'negação do resultado'],
    // ⛔ O espalhamento. `{ ...promessa }` é `{}` — a rota responde 200 com o
    // objeto VAZIO, e a promessa solta estoura noutro lugar, depois.
    ['  ...listar(db),', 'iteração do resultado'],
    ['  ...banco.todos(sql),', 'iteração do resultado'],
    // ⛔ `await` com precedência menor que o acesso a membro: o `.length`
    // acontece ANTES do await, sobre a Promise.
    ['const n = await listar(db).length;', 'membro do resultado'],
    ['const p = await banco.todos(sql)[0];', 'membro do resultado'],
    ['const n = await listar(db, {\n  limite: 2,\n}).length;', 'membro do resultado'],
    ['for (let i = 0; i < 10; i++) achar(i);', 'chamada solta'],
    ['if (pronto) achar(id);', 'chamada solta'],
    ['while (pronto) achar(id);', 'chamada solta'],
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
    'const stub = { outro: 1, achar(id) { return id; } };',
    'const stub = {\n  async achar(id) { return id; }\n};',
    'obj.achar(id);',
    'const linha = await banco.um(sql, [id]);',
    'return banco.todos(sql);',
    'await this.#pool.executar(sql);',
    'const nomes = (await banco.todos(sql)).map((r) => r.nome);',
    'const n = (await listar(db)).length;',
    'for (const l of await banco.todos(sql)) {}',
    'const n = (await listar(db, {\n  limite: 2,\n})).length;',
    'for (let i = 0; i < 10; i++) await achar(i);',
    'await Promise.all([\n achar(1),\n achar(2),\n]);',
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
    'function geradorSincrono(g) { return g.um([1, 2]); }',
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

test('wrapper sem async que retorna transacao é vigiado no import de namespace', () => {
  const consumidor = path.join(RAIZ, 'tests', 'wrapper.mjs');
  const modulo = path.join(RAIZ, 'src', 'wrapper.mjs');
  const fontes = new Map([
    [modulo, 'export function criar(db) {\n return transacao(db, async () => 1);\n}'],
    [consumidor, "import * as admins from '../src/wrapper.mjs';\nadmins.criar(db);"],
  ]);
  const qualificados = qualificadosAssincronos(consumidor, fontes);
  assert.ok(qualificados.has('admins.criar'));
  assert.equal(suspeitas(fontes.get(consumidor), new Set(), METODOS_DE_BANCO, qualificados).length, 1);
});
