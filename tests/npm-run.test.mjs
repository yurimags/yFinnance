/**
 * `npm run` de verdade (Fase H, §5.3 — PROMPT-SAAS-FASE-H.md §4.2 item 2).
 *
 * ## O que existia antes deste arquivo
 *
 * Cada ferramenta em `src/ferramentas/` tem suíte própria (`exclusao-manual`,
 * `retencao-varredura`, `frota`, …), e todas chamam o `.mjs` direto —
 * `execFileSync(process.execPath, [COMANDO, ...args])`. O cabeçalho de
 * `tests/exclusao-manual.test.mjs` já dizia isto no próprio texto: *"o `npm run
 * assinante:excluir` em si [...] um erro no `package.json` passaria"*. Nenhuma
 * suíte executava o `npm run` de verdade, para nenhum dos comandos.
 *
 * ## O que este arquivo mede, e por que só um comando de verdade
 *
 * Três formas de quebra que só `npm run` provoca, e que chamar o `.mjs` direto
 * nunca veria:
 *
 *   1. `package.json` apontando para um arquivo que sumiu ou foi renomeado;
 *   2. uma FLAG (`--aplicar`) engolida pelo `npm run` antes de chegar em
 *      `process.argv`, porque faltou o `--` separador;
 *   3. o código de saída sendo reescrito pelo `npm` (ele documenta que propaga
 *      o do processo filho, mas documentado não é medido).
 *
 * O primeiro é barato de medir para os SEIS comandos de uma vez, direto do
 * `package.json` — nenhum precisa rodar. O segundo e o terceiro só aparecem
 * executando de verdade, e exigem uma fixture isolada (`YF_DIR_DADOS` num
 * diretório temporário) por comando. Escrevê-la seis vezes por simetria seria
 * o oposto do método (§3: "não adicione o que a tarefa não pede") sem que
 * ninguém tivesse medido um defeito nos outros cinco. Um comando de verdade —
 * `assinante:excluir`, o mesmo que o `PROMPT-SAAS-FASE-H.md` nomeia — cobre os
 * dois riscos porque exercita exatamente o mecanismo (`process.argv`, código de
 * saída) que é comum aos seis; não há nada em `npm run` que varie por comando.
 *
 * ⚠️ **O risco 2 não era o que a primeira versão deste arquivo supunha.**
 * Medido antes de escrever o teste: um argumento POSICIONAL (`tenant-x`) sem
 * `--` atravessa normalmente com o npm 11 deste ambiente — `npm run
 * assinante:excluir tenant-x` chega ao script igual a `npm run
 * assinante:excluir -- tenant-x`. O que REALMENTE é engolido é uma FLAG:
 *
 *     npm run assinante:excluir tenant-x --aplicar
 *     npm warn Unknown cli config "--aplicar". [...]
 *     > node src/ferramentas/excluir-assinante.mjs tenant-x     ← sem --aplicar
 *
 * O `npm` interpreta `--aplicar` como configuração DELE, não como argumento do
 * script, e a ferramenta nunca vê a flag — silenciosamente roda em modo SECO. É
 * um achado real desta fase, não hipotético: o `.env.example`/`§2.2` do prompt
 * escrevem o comando de exclusão SEMPRE com `--` antes de `--aplicar`, e este
 * teste é a razão medida para isso ser obrigatório, não estilo.
 *
 * ⚠️ **Isto NÃO prova que os outros cinco comandos funcionam sob `npm run`** —
 * só que o MECANISMO funciona para um deles, e o teste 1 (existência do
 * arquivo) cobre os seis. Nenhum dos outros cinco recebe flag nem argumento
 * posicional — todos leem só `YF_DIR_DADOS` do ambiente — então o risco 2 é
 * específico deste comando, e é o único dos seis que tem por que ser exercido
 * de verdade.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Os comandos operacionais: exclui os três `iniciar*` (sobem servidor e nunca
 * saem sozinhos — não são o tipo de comando que este arquivo mede) e os dois
 * `test*` (é o `node --test` que já está rodando este arquivo).
 *
 * Derivado de `package.json`, nunca escrito à mão — uma segunda lista para o
 * mesmo conjunto envelheceria calada (armadilha 24).
 */
function comandosOperacionais(pacote) {
  return Object.entries(pacote.scripts).filter(
    ([nome]) => !nome.startsWith('iniciar') && !nome.startsWith('test'),
  );
}

test('DoD — todo comando operacional do package.json aponta para um arquivo que existe', () => {
  const pacote = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
  const comandos = comandosOperacionais(pacote);
  assert.ok(comandos.length >= 6, `só ${comandos.length} comandos operacionais — a lista ficou menor que o esperado`);

  for (const [nome, linha] of comandos) {
    // Cada linha é `node [flags...] <arquivo> [args]`. O arquivo é o primeiro
    // argumento que não começa com `-` depois do `node`.
    const partes = linha.split(' ');
    const arquivo = partes.slice(1).find((p) => !p.startsWith('-'));
    assert.ok(arquivo, `${nome}: não consegui achar o arquivo na linha "${linha}"`);
    const caminho = path.join(RAIZ, arquivo);
    assert.ok(fs.existsSync(caminho), `${nome}: "${arquivo}" não existe em disco — o script aponta para o nada`);
  }
});

/**
 * Roda `npm run <script>` de verdade — não o `.mjs` direto — num diretório de
 * dados isolado. `cmd.exe /c` no Windows porque `execFileSync('npm.cmd', …)`
 * sem `shell` falha com `EINVAL` (é como o Windows resolve `.cmd`); os
 * argumentos são todos literais fixos deste arquivo, nunca entrada externa,
 * então a montagem em uma linha não abre injeção nenhuma.
 */
function rodarNpmRun(script, args, dirDados) {
  const linha = ['npm', 'run', script, ...(args.length ? ['--', ...args] : [])].join(' ');
  const opcoes = {
    cwd: RAIZ,
    env: { ...process.env, YF_DIR_DADOS: dirDados },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  };
  try {
    const saida = process.platform === 'win32'
      ? execFileSync('cmd.exe', ['/d', '/s', '/c', linha], opcoes)
      : execFileSync('npm', ['run', script, ...(args.length ? ['--', ...args] : [])], opcoes);
    return { codigo: 0, saida };
  } catch (e) {
    return { codigo: e.status, saida: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
}

test('`npm run assinante:excluir` sem alvo: código de saída 4 sobrevive ao npm (risco 3)', () => {
  const dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-npmrun-'));
  try {
    // Mesmo código (4) que `excluir-assinante.mjs` devolve chamado direto —
    // ver `tests/exclusao-manual.test.mjs`. Se o `npm` reescrevesse a saída,
    // seria 1 (o código genérico de falha do próprio npm), não 4.
    const r = rodarNpmRun('assinante:excluir', [], dirTemp);
    assert.equal(r.codigo, 4, `saída ${r.codigo}, não 4 — o npm pode estar reescrevendo o código: ${r.saida}`);
  } finally {
    fs.rmSync(dirTemp, { recursive: true, force: true });
  }
});

test('`npm run assinante:excluir -- <tenant>`: o argumento posicional atravessa (risco 2, metade boa)', () => {
  const dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-npmrun-'));
  try {
    const r = rodarNpmRun('assinante:excluir', ['tenant-inexistente-xyz'], dirTemp);
    // 3 = "tenant não está no registro". Só sai se o tenant chegou até a
    // ferramenta — a alternativa (engolido) cairia de volta no 4 ("falta o
    // assinante"), que é o caso já coberto pelo teste anterior.
    assert.equal(r.codigo, 3, `saída ${r.codigo}, não 3 — o argumento pode ter sido engolido pelo npm: ${r.saida}`);
    assert.match(r.saida, /não está no registro/, 'a saída não confirma que o tenant chegou até a ferramenta');
  } finally {
    fs.rmSync(dirTemp, { recursive: true, force: true });
  }
});

test('`npm run assinante:excluir tenant --aplicar` SEM `--`: a flag é engolida pelo npm, não pela ferramenta (risco 2, a metade real)', () => {
  const dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-npmrun-'));
  try {
    // Sem `--`, `--aplicar` é lido como configuração do PRÓPRIO npm — ele avisa
    // "Unknown cli config" e não repassa a flag ao script. A linha que o npm
    // ecoa antes de rodar mostra exatamente o que o processo filho recebeu.
    // `rodarNpmRun` sempre insere `--`, então esta chamada é feita crua.
    const linhaSemSeparador = ['npm', 'run', 'assinante:excluir', 'tenant-inexistente-xyz', '--aplicar'].join(' ');
    const opcoes = {
      cwd: RAIZ,
      env: { ...process.env, YF_DIR_DADOS: dirTemp },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    };
    let saida;
    try {
      saida = process.platform === 'win32'
        ? execFileSync('cmd.exe', ['/d', '/s', '/c', linhaSemSeparador], opcoes)
        : execFileSync('npm', ['run', 'assinante:excluir', 'tenant-inexistente-xyz', '--aplicar'], opcoes);
    } catch (e) {
      saida = `${e.stdout ?? ''}${e.stderr ?? ''}`;
    }
    assert.match(
      saida, /node src[/\\]ferramentas[/\\]excluir-assinante\.mjs tenant-inexistente-xyz\s*$/m,
      `a linha executada ainda deveria trazer --aplicar sumido, e não trouxe — o comportamento do npm mudou: ${saida}`,
    );

    // O RECÍPROCO, com `--`: a mesma flag chega inteira ao script.
    const comSeparador = rodarNpmRun('assinante:excluir', ['tenant-inexistente-xyz', '--aplicar'], dirTemp);
    assert.match(
      comSeparador.saida, /node src[/\\]ferramentas[/\\]excluir-assinante\.mjs tenant-inexistente-xyz --aplicar/,
      `com -- a flag deveria chegar ao script, e a linha executada não mostra isso: ${comSeparador.saida}`,
    );
  } finally {
    fs.rmSync(dirTemp, { recursive: true, force: true });
  }
});
