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
 * ⚠️ **A alegação "nenhum dos outros cinco recebe flag" foi escrita sem medir,
 * e era falsa** — a mesma armadilha 5 que o método pede para evitar. Medido em
 * seguida: `varrer-retencao.mjs` também lê `--aplicar` (`process.argv.includes`),
 * e é o comando MAIS destrutivo dos seis — apaga vários assinantes numa
 * chamada (§2.2 regra 7). O mesmo engolimento acontece lá: `npm run
 * retencao:varrer --aplicar` sem `--` cai em modo SECO, com o log dizendo "modo
 * SECO" em vez de "modo APLICAR" — silenciosamente errado na direção seca, não
 * na perigosa, mas ainda um comando que não fez o que o operador pediu. Por
 * isso este arquivo cobre os DOIS: `assinante:excluir` (alvo nomeado) e
 * `retencao:varrer` (conjunto inteiro).
 *
 * `restaurar-tenant.mjs` também tem argumento posicional (`tenant`, `arquivo`),
 * mas nenhuma FLAG — o risco 2 é especificamente de flag, não de posicional
 * (a medição da §5.3 mostrou que posicional atravessa sem `--`). A Fase H não
 * mediu a variação de DOIS posicionais (só um, em `assinante:excluir`); a
 * Fase I mede (`PROMPT-SAAS-FASE-I.md §5.3`, teste abaixo). `migrar-frota.mjs`,
 * `contar-assinantes.mjs` e `backup-agora.mjs` só leem `--json`, que ninguém
 * digita por engano sem querer, e não têm modo destrutivo — ficam cobertos só
 * pelo teste 1.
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

/**
 * ⛔ UM COMANDO NÃO PODE PREPARAR DOIS BANCOS DIFERENTES NA MESMA EXECUÇÃO.
 *
 * `preparar-banco.mjs` recebe o alvo em `DATABASE_URL_SESSAO` e faz três
 * coisas: bootstrap, o `create schema` do registro e as migrations dele. As
 * duas primeiras usavam o cliente daquela URL. A terceira abria o banco **sem
 * pool** — e nesse caso o resolvedor cai no pool padrão da aplicação, que lê
 * `DATABASE_URL`, do `.env`.
 *
 * Medido em 22/08/2026 preparando um banco de PRODUÇÃO novo, com o `.env`
 * apontando para desenvolvimento:
 *
 *   · produção recebeu `extensions`, `util` e um registro VAZIO;
 *   · o executor de migrations rodou contra o DESENVOLVIMENTO;
 *   · e o relatório terminou com "registro na versão 1", que era o banco
 *     ERRADO respondendo — com cara de sucesso.
 *
 * ⚠️ Naquele dia nada quebrou, e é isso que torna o defeito perigoso: o dev já
 * estava na versão 1, então zero migrations foram aplicadas. Com UMA pendente,
 * ela teria entrado em desenvolvimento enquanto o operador lia "preparando
 * produção" — e o dano apareceria depois, sem ninguém saber de onde veio.
 *
 * ⛔ Este portão é ESTÁTICO de propósito. O dinâmico exigiria dois bancos de
 * verdade em dois projetos diferentes — que é exatamente a montagem que
 * ninguém tem numa suíte, e a razão de o defeito ter sobrevivido até alguém
 * criar um banco de produção à mão.
 */
test('ALVO ÚNICO — `preparar-banco` nunca abre banco no pool padrão', () => {
  const bruto = fs.readFileSync(path.join(RAIZ, 'src', 'ferramentas', 'preparar-banco.mjs'), 'utf8');

  /**
   * ⛔ COMENTÁRIO FORA, e não é zelo.
   *
   * O cabeçalho daquele arquivo CITA a chamada defeituosa para explicar o
   * defeito. Varrer texto cru faria este portão reprovar por causa da própria
   * documentação que o explica — e a correção óbvia (apagar a explicação)
   * seria a pior possível. É o mesmo idioma do `ddl()` de
   * `tests/pg-schema.test.mjs`, pela mesma razão.
   */
  const fonte = bruto
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');

  const chamadas = [...fonte.matchAll(/\babrir\s*\(([^)]*)\)/g)].map((m) => m[0]);
  assert.ok(chamadas.length > 0, 'o regex parou de casar: `preparar-banco` deixou de abrir banco?');

  for (const chamada of chamadas) {
    assert.match(
      chamada, /\bpool\s*:/,
      `${chamada} abre banco sem pool explícito, e cai no pool padrão (DATABASE_URL do .env) `
      + 'em vez do alvo que o operador escolheu em DATABASE_URL_SESSAO',
    );
  }

  // Cliente e pool compartilham alvo e TLS validados a partir da MESMA URL.
  assert.match(fonte, /const opcoesConexao\s*=\s*opcoesTlsPg\(url\)/,
    'a configuração compartilhada deixou de nascer da URL de sessão');
  assert.match(fonte, /new pg\.Client\(opcoesConexao\)/,
    'o cliente de bootstrap deixou de usar o alvo e TLS compartilhados');
  assert.match(
    fonte, /new pg\.Pool\(\{[\s\S]{0,300}\.\.\.opcoesConexao\b/,
    'o pool de `preparar-banco` deixou de nascer da mesma `url` dos passos anteriores',
  );
  assert.ok(
    !/process\.env\.DATABASE_URL\b(?!_SESSAO)/.test(fonte),
    '`preparar-banco` leu DATABASE_URL: o alvo dele é DATABASE_URL_SESSAO, e só ele',
  );
});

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

/**
 * `retencao:varrer` é o comando MAIS destrutivo dos seis (§2.2 regra 7 do
 * prompt: apaga vários assinantes numa chamada), e tem o MESMO mecanismo de
 * engolimento de `--aplicar` que `assinante:excluir` — corrigindo a alegação
 * sem medição que a versão anterior deste arquivo fazia sobre ele.
 */
test('`npm run retencao:varrer --aplicar` SEM `--`: cai em modo SECO, silenciosamente', () => {
  /**
   * ⛔ AUD-001 (A12-202): este caso NÃO pode alcançar banco nenhum.
   *
   * Até 16/11/2026 o filho herdava a `DATABASE_URL` do `.env` e o recíproco
   * com `--` rodava a varredura DE VERDADE, com `--aplicar`, no registro
   * global: rodar a suíte apagava assinante vencido. O "isolamento" era
   * `YF_DIR_DADOS`, que nenhum código lê desde a Fase O.
   *
   * O que se mede aqui é a travessia da flag pelo npm, e para isso basta a
   * linha de modo, que a ferramenta anuncia ANTES de abrir o banco. As duas
   * URLs apontam para uma porta que recusa conexão: se a ferramenta voltar a
   * tocar o banco antes de anunciar o modo, o caso fica vermelho em vez de
   * destruir dado.
   */
  const BANCO_INALCANCAVEL = 'postgres://ninguem:ninguem@127.0.0.1:1/nada';
  const opcoes = {
    cwd: RAIZ,
    env: { ...process.env, DATABASE_URL: BANCO_INALCANCAVEL, DATABASE_URL_SESSAO: BANCO_INALCANCAVEL },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  };
  {
    const linhaSemSeparador = 'npm run retencao:varrer --aplicar';
    let saida;
    try {
      saida = process.platform === 'win32'
        ? execFileSync('cmd.exe', ['/d', '/s', '/c', linhaSemSeparador], opcoes)
        : execFileSync('npm', ['run', 'retencao:varrer', '--aplicar'], opcoes);
    } catch (e) {
      saida = `${e.stdout ?? ''}${e.stderr ?? ''}`;
    }
    assert.match(
      saida, /modo SECO/,
      `sem -- o comando deveria cair em modo SECO (a flag some antes do script), e não caiu: ${saida}`,
    );
    assert.doesNotMatch(saida, /modo APLICAR/, `--aplicar chegou ao script sem o --, e não deveria: ${saida}`);

    // O RECÍPROCO, com `--`: a flag chega ao script. Nada é apagado: não há banco.
    const linhaComSeparador = 'npm run retencao:varrer -- --aplicar';
    let saidaComSeparador;
    try {
      saidaComSeparador = process.platform === 'win32'
        ? execFileSync('cmd.exe', ['/d', '/s', '/c', linhaComSeparador], opcoes)
        : execFileSync('npm', ['run', 'retencao:varrer', '--', '--aplicar'], opcoes);
    } catch (e) {
      saidaComSeparador = `${e.stdout ?? ''}${e.stderr ?? ''}`;
    }
    assert.match(
      saidaComSeparador, /modo APLICAR/,
      `com -- a flag deveria chegar e o log dizer "modo APLICAR": ${saidaComSeparador}`,
    );
  }
});

/**
 * §5.3 da Fase I: `restaurar-tenant.mjs` tem DOIS posicionais (`tenant`,
 * `arquivo`), não um. `assinante:excluir` só provou que um único posicional
 * atravessa sem `--` — nada tinha medido se o segundo sobrevive junto.
 *
 * Sem tenant nem arquivo reais no disco: o primeiro portão que os dois
 * argumentos alcançam juntos é `restaurarTenant`, que verifica se o backup
 * está no diretório DAQUELE assinante (`src/manutencao.mjs`) — e só produz
 * essa mensagem se `tenant` tiver virado um caminho de diretório válido (não
 * `undefined`, que cairia no "faltam argumentos" da própria ferramenta) E
 * `arquivo` tiver chegado como string (idem). A mensagem é o RECÍPROCO dos
 * outros dois testes: aqui não é "chegou a flag", é "chegaram os DOIS
 * posicionais, na ordem certa".
 */
test('`npm run restaurar:tenant <tenant> <arquivo>` sem `--`: os DOIS posicionais atravessam (risco 2, variação não medida na Fase H)', () => {
  const dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-npmrun-restaurar-'));
  try {
    const linha = 'npm run restaurar:tenant tenant-teste-restaurar backup-inexistente.db';
    const opcoes = {
      cwd: RAIZ,
      env: { ...process.env, YF_DIR_DADOS: dirTemp },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    };
    let saida;
    try {
      saida = process.platform === 'win32'
        ? execFileSync('cmd.exe', ['/d', '/s', '/c', linha], opcoes)
        : execFileSync('npm', ['run', 'restaurar:tenant', 'tenant-teste-restaurar', 'backup-inexistente.db'], opcoes);
    } catch (e) {
      saida = `${e.stdout ?? ''}${e.stderr ?? ''}`;
    }
    assert.doesNotMatch(saida, /faltam argumentos/, `um dos dois posicionais foi engolido pelo npm: ${saida}`);
    /**
     * ⛔ A MENSAGEM MUDOU porque a GUARDA mudou, e a guarda ficou mais forte.
     *
     * Era "este backup não está no diretório deste assinante": em SQLite, dois
     * bancos de assinante eram indistinguíveis por dentro, e a única coisa que
     * dizia de quem era um arquivo era a PASTA em que ele estava. O dump lógico
     * se identifica na primeira linha, e `restaurarTenant` passou a conferir o
     * CONTEÚDO — um arquivo movido continua sabendo a quem pertence.
     *
     * O que este caso mede não mudou: que os DOIS posicionais atravessaram o
     * `npm run` na ordem certa. A prova disso é a mensagem citar o caminho do
     * arquivo que veio como segundo argumento — se ele tivesse sido engolido,
     * a ferramenta teria parado antes, em "faltam argumentos".
     */
    assert.match(
      saida, /backup não encontrado.*backup-inexistente\.db/s,
      `os dois posicionais deveriam ter chegado a restaurarTenant, e a mensagem não confirma isso: ${saida}`,
    );
  } finally {
    fs.rmSync(dirTemp, { recursive: true, force: true });
  }
});
