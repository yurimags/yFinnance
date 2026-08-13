/**
 * Fase 6 — o app é local, e isso é MEDIDO.
 *
 * O Definition of Done tem itens que, até aqui, eram verificados à mão e
 * escritos no README. Este arquivo os transforma em portão:
 *
 *   - nenhuma URL externa fora do módulo da Pluggy;
 *   - nenhuma chamada de rede fora do módulo da Pluggy;
 *   - o servidor escuta exclusivamente em 127.0.0.1;
 *   - nenhuma dependência de terceiro;
 *   - nenhum segredo versionado.
 *
 * A lição que o projeto já registrou três vezes vale aqui também: **uma
 * barreira afirmada em documento não é uma barreira.** Enquanto isto era um
 * parágrafo do README, uma importação distraída de fonte de CDN passaria.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Bibliotecas de terceiro versionadas (ADR-0030). Lista fechada. */
const VENDOR = ['motion.js', 'gsap.js', 'anime.js'];
const DIR_VENDOR = path.join(RAIZ, 'src', 'web', 'vendor');

/**
 * Todo arquivo de código ESCRITO NESTE PROJETO.
 *
 * `src/web/vendor/` fica de fora: são artefatos de terceiro, minificados, e
 * varrê-los com as regras de estilo do projeto não diria nada. Eles têm
 * portão próprio, logo abaixo — e o portão deles é mais forte, porque afirma
 * que não contêm primitiva de rede nenhuma.
 */
function arquivosDoApp() {
  const encontrados = [];
  const percorrer = (dir) => {
    for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', '.git', 'dados', 'importar', 'fixtures', 'vendor'].includes(entrada.name)) continue;
      const completo = path.join(dir, entrada.name);
      if (entrada.isDirectory()) { percorrer(completo); continue; }
      if (/\.(mjs|js|html|css|svg)$/.test(entrada.name)) encontrados.push(completo);
    }
  };
  percorrer(path.join(RAIZ, 'src'));
  encontrados.push(path.join(RAIZ, 'servidor.mjs'));
  return encontrados;
}

const relativo = (p) => path.relative(RAIZ, p).replace(/\\/g, '/');

/**
 * Remove comentários antes de procurar por padrão proibido.
 *
 * Sem isso, o próprio comentário *"nunca 0.0.0.0"* — que existe para explicar
 * a regra — reprovaria o teste que verifica a regra. É a armadilha do
 * ADR-0017 em outra forma: um portão que acusa a documentação dele mesmo.
 */
function semComentarios(conteudo) {
  return conteudo
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/^\s*\/\/.*$/gm, ' ')
    .replace(/^\s*(--|<!--)[\s\S]*?$/gm, ' ');
}

// ===========================================================================
// Zero rede fora da Pluggy
// ===========================================================================

test('DoD — nenhuma URL externa no código, fora do módulo da Pluggy', () => {
  // Exceções, cada uma com o motivo:
  //  * `telegram.mjs` e `ia.mjs` são o assistente (Fase 7). Os dois nascem
  //    DESLIGADOS e exigem credencial no .env; sem isso não há chamada. A
  //    lista aqui é o que torna essa saída uma decisão registrada em vez de
  //    uma exceção que apareceu sozinha — se um terceiro host aparecer em
  //    qualquer arquivo, este teste reprova, e é para reprovar mesmo;
  //  * `servidor.mjs` cita nodejs.org numa MENSAGEM de erro, para o usuário
  //    saber onde baixar o Node — é texto, não requisição;
  //  * `favicon.svg` e `componentes.js` trazem o namespace XML do SVG, que é
  //    identificador de vocabulário e nunca é buscado — `createElementNS`
  //    exige a string literal.
  // A Pluggy saiu do app (o usuário pediu para desfazer a conexão com o banco):
  // com ela, saiu o único módulo que falava com `api.pluggy.ai`. As tabelas de
  // staging da migration 009 continuam no banco — migration aplicada é
  // imutável —, e `importacao.mjs` as trata como opcionais.
  const permitidos = new Map([
    ['src/integracoes/telegram.mjs', /api\.telegram\.org/],
    ['src/integracoes/ia.mjs', /api\.anthropic\.com/],
    ['servidor.mjs', /nodejs\.org/],
    ['src/web/favicon.svg', /www\.w3\.org/],
    ['src/web/componentes.js', /www\.w3\.org\/2000\/svg/],
  ]);

  const infracoes = [];
  for (const arquivo of arquivosDoApp()) {
    const nome = relativo(arquivo);
    const conteudo = fs.readFileSync(arquivo, 'utf8');
    for (const url of conteudo.match(/https?:\/\/[^\s"'`)]+/g) ?? []) {
      if (/127\.0\.0\.1|localhost|\[::1\]|\$\{/.test(url)) continue;
      const permitido = permitidos.get(nome);
      if (permitido && permitido.test(url)) continue;
      infracoes.push(`${nome}: ${url}`);
    }
  }

  assert.deepEqual(infracoes, [], `URL externa fora do permitido:\n${infracoes.join('\n')}`);
});

test('DoD — só os módulos de integração chamam a rede', () => {
  // `src/app.mjs` usa `node:http` para CRIAR o servidor e para o healthcheck
  // contra o próprio loopback. É o oposto de sair para a rede.
  const servidorLocal = new Set(['src/app.mjs', 'servidor.mjs']);

  // Os TRÊS módulos que podem sair para a rede, e nenhum outro. A lista mora
  // aqui, e não numa pasta inteira liberada, porque `src/integracoes/` poderia
  // ganhar um quarto arquivo amanhã sem ninguém decidir nada.
  const podemSair = new Set([
    'src/integracoes/telegram.mjs',
    'src/integracoes/ia.mjs',
  ]);
  const infracoes = [];

  for (const arquivo of arquivosDoApp()) {
    const nome = relativo(arquivo);
    if (podemSair.has(nome)) continue;
    const conteudo = semComentarios(fs.readFileSync(arquivo, 'utf8'));

    // `fetch(` no frontend é a chamada à PRÓPRIA API, em caminho relativo —
    // `app.js` é o único lugar onde ela existe, e é o cliente do app.
    if (nome !== 'src/web/app.js' && /\bfetch\s*\(/.test(conteudo)) infracoes.push(`${nome}: fetch(`);
    if (/\bXMLHttpRequest\b|\bnew WebSocket\b|\bnavigator\.sendBeacon\b|\bimport\(['"]https?:/.test(conteudo)) {
      infracoes.push(`${nome}: cliente de rede`);
    }
    if (!servidorLocal.has(nome) && /from '(node:https?)'/.test(conteudo)) {
      infracoes.push(`${nome}: importa ${/from '(node:https?)'/.exec(conteudo)[1]}`);
    }
  }
  assert.deepEqual(infracoes, [], `chamada de rede fora dos módulos de integração:\n${infracoes.join('\n')}`);
});

test('DoD — o app.js só fala com a própria origem, por caminho relativo', () => {
  const conteudo = fs.readFileSync(path.join(RAIZ, 'src', 'web', 'app.js'), 'utf8');
  const chamadas = conteudo.match(/fetch\s*\([^)]*/g) ?? [];
  assert.equal(chamadas.length, 1, 'só existe um ponto de saída HTTP no frontend');
  assert.match(chamadas[0], /fetch\(url/, 'e ele usa a URL montada a partir de caminho relativo');
  assert.ok(!/fetch\(\s*['"`]https?:/.test(conteudo), 'nenhuma URL absoluta');
  // `url` começa como o `caminho` recebido, e todo chamador passa "/api/...".
  assert.match(conteudo, /let url = caminho;/);
});

// ===========================================================================
// Bind, dependências e segredos
// ===========================================================================

test('DoD — o endereço de escuta é 127.0.0.1 e não é configurável', () => {
  const app = fs.readFileSync(path.join(RAIZ, 'src', 'app.mjs'), 'utf8');
  assert.match(app, /export const ENDERECO = '127\.0\.0\.1'/);
  assert.match(app, /servidor\.listen\(porta, ENDERECO\)/, 'o listen usa a constante, não um parâmetro');

  // Em CÓDIGO, nunca 0.0.0.0. O comentário que explica a regra pode citá-lo —
  // e cita.
  for (const arquivo of arquivosDoApp()) {
    const conteudo = semComentarios(fs.readFileSync(arquivo, 'utf8'));
    assert.ok(!/0\.0\.0\.0/.test(conteudo), `${relativo(arquivo)} menciona 0.0.0.0 em código`);
    for (const chamada of conteudo.match(/\.listen\([^)]*\)/g) ?? []) {
      assert.match(chamada, /ENDERECO/, `${relativo(arquivo)} chama listen sem ENDERECO: ${chamada}`);
    }
  }
});

test('DoD — zero dependência de NPM: nada a instalar, nada a resolver', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.dependencies ?? {}, {}, 'nenhum pacote resolvido em tempo de instalação');
  assert.deepEqual(pkg.devDependencies ?? {}, {});
  assert.match(pkg.engines.node, />=22/, 'o piso de Node 22 é requisito de node:sqlite (ADR-0001)');
  assert.ok(!fs.existsSync(path.join(RAIZ, 'node_modules')), 'não deve existir node_modules');
});

/**
 * As bibliotecas de animação são de TERCEIRO e ficam versionadas (ADR-0030).
 * A lista é fechada: uma quarta não pode aparecer sem passar por aqui.
 */
test('VENDOR — exatamente três bibliotecas, nomeadas e documentadas', () => {
  const noDisco = fs.readdirSync(DIR_VENDOR).filter((n) => n.endsWith('.js')).sort();
  assert.deepEqual(noDisco, [...VENDOR].sort(), 'a lista de bibliotecas versionadas mudou sem passar pelo portão');

  const licencas = fs.readFileSync(path.join(DIR_VENDOR, 'LICENCAS.md'), 'utf8');
  for (const arquivo of VENDOR) {
    assert.ok(licencas.includes(`\`${arquivo}\``), `${arquivo} não está documentado em LICENCAS.md`);
  }
  assert.match(licencas, /GSAP não é MIT/, 'a licença não-permissiva do GSAP precisa continuar sinalizada');
});

/**
 * O portão que de fato importa: **nenhuma das três faz rede.**
 *
 * É o que permite manter a restrição 2.1 com 328 KB de código de terceiro
 * rodando no navegador. Se uma versão nova introduzir telemetria, um
 * "check for updates" ou qualquer chamada, este teste reprova.
 */
test('VENDOR — nenhuma biblioteca versionada contém primitiva de rede', () => {
  const proibidos = ['fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'importScripts', 'EventSource'];
  const infracoes = [];

  for (const arquivo of VENDOR) {
    const conteudo = fs.readFileSync(path.join(DIR_VENDOR, arquivo), 'utf8');
    for (const p of proibidos) {
      if (conteudo.includes(p)) infracoes.push(`${arquivo}: ${p}`);
    }
  }
  assert.deepEqual(infracoes, [], `biblioteca versionada com primitiva de rede:\n${infracoes.join('\n')}`);
});

test('VENDOR — as bibliotecas são carregadas do próprio app, nunca de CDN', () => {
  const html = fs.readFileSync(path.join(RAIZ, 'src', 'web', 'index.html'), 'utf8');
  for (const arquivo of VENDOR) {
    assert.match(html, new RegExp(`src="/vendor/${arquivo.replace('.', '\\.')}"`), `${arquivo} não é carregado no HTML`);
  }
  // Nenhum `src` do HTML aponta para fora.
  for (const src of html.match(/src="([^"]+)"/g) ?? []) {
    assert.match(src, /src="\//, `carregamento externo no HTML: ${src}`);
  }
});

test('DoD — nenhum segredo versionado, e o .env está ignorado', () => {
  const ignore = fs.readFileSync(path.join(RAIZ, '.gitignore'), 'utf8');
  const linhas = ignore.split(/\r?\n/).map((l) => l.trim());
  // `importar/*` com `!importar/.gitkeep` é a forma correta: ignora o
  // conteúdo e mantém a pasta versionada.
  for (const alvo of [/^\.env$/, /^dados\/?$/, /^importar\/\*?$/, /^\*\.db$/]) {
    assert.ok(linhas.some((l) => alvo.test(l)), `o .gitignore precisa cobrir ${alvo}`);
  }

  // O .env.example é modelo: as chaves existem e os valores são vazios.
  const exemplo = fs.readFileSync(path.join(RAIZ, '.env.example'), 'utf8');
  for (const chave of ['PLUGGY_CLIENT_ID', 'PLUGGY_CLIENT_SECRET', 'PLUGGY_ITEM_ID']) {
    assert.match(exemplo, new RegExp(`^${chave}=\\s*$`, 'm'), `${chave} não pode ter valor no .env.example`);
  }

  // E nenhum arquivo versionado do app carrega credencial embutida.
  for (const arquivo of arquivosDoApp()) {
    const conteudo = fs.readFileSync(arquivo, 'utf8');
    assert.ok(
      !/PLUGGY_CLIENT_SECRET\s*=\s*['"][^'"]+['"]/.test(conteudo),
      `${relativo(arquivo)} parece ter credencial embutida`,
    );
  }
});

// ===========================================================================
// A CSP não afrouxou
// ===========================================================================

test('DoD — a CSP continua sem unsafe-inline e sem origem externa', async () => {
  const { CSP } = await import('../src/http/seguranca.mjs');
  assert.ok(!/unsafe-inline|unsafe-eval/.test(CSP), 'nada inline: o CSS e o JS são arquivos próprios');
  assert.match(CSP, /default-src 'self'/);
  assert.match(CSP, /font-src 'self'/, 'fonte de CDN é impossível por construção (ADR-0011)');
  assert.match(CSP, /frame-ancestors 'none'/);
  assert.ok(!/https?:/.test(CSP), 'nenhuma origem externa liberada');

  // E o HTML não tem script nem style inline.
  const html = fs.readFileSync(path.join(RAIZ, 'src', 'web', 'index.html'), 'utf8');
  assert.ok(!/<script(?![^>]*\bsrc=)/.test(html), 'nenhum <script> inline');
  assert.ok(!/<style/.test(html), 'nenhum <style> inline');
  assert.ok(!/\son\w+=/.test(html), 'nenhum manipulador inline (onclick=…)');
});

test('DoD — todo arquivo servido está no mapa explícito de estáticos', () => {
  const rotas = fs.readFileSync(path.join(RAIZ, 'src', 'http', 'rotas.mjs'), 'utf8');
  const dirWeb = path.join(RAIZ, 'src', 'web');

  const servivel = (n) => /\.(html|js|css|svg)$/.test(n);
  for (const entrada of fs.readdirSync(dirWeb, { withFileTypes: true })) {
    if (entrada.isDirectory()) continue;
    if (!servivel(entrada.name)) continue;
    assert.ok(rotas.includes(`'${entrada.name}'`), `${entrada.name} existe em src/web mas não está no mapa`);
  }
  for (const arquivo of fs.readdirSync(DIR_VENDOR).filter(servivel)) {
    assert.ok(rotas.includes(`'${arquivo}'`), `vendor/${arquivo} existe mas não está no mapa`);
  }

  // E o inverso: o mapa não pode apontar para arquivo inexistente. Foi
  // exatamente esse caso (`graficos.js`) que derrubava o processo — ver
  // ADR-0018.
  for (const nome of rotas.match(/arquivo: `?'?([\w./-]+\.\w+)'?`?/g) ?? []) {
    const alvo = nome.replace(/arquivo: |['`]/g, '');
    if (alvo.includes('${')) continue; // entrada montada em laço, conferida acima
    assert.ok(fs.existsSync(path.join(dirWeb, alvo)), `o mapa aponta para ${alvo}, que não existe`);
  }
});

// ===========================================================================
// Documentação bate com o código
// ===========================================================================

// ===========================================================================
// O frontend é analisado COMO MÓDULO
// ===========================================================================

test('DoD — todo arquivo de src/web analisa como ES module', () => {
  // ⚠️ Este portão existe por um erro real, e o detalhe importa:
  //
  //   `node --check arquivo.js` analisa o arquivo como script CommonJS,
  //   onde declarar duas funções com o MESMO NOME é legal. Em módulo, é
  //   SyntaxError. O resultado é que `--check` passava num telas.js que o
  //   navegador recusava a carregar inteiro — a tela ficava presa em
  //   "Lendo o estado do servidor…", sem erro no terminal e sem pista.
  //
  // `--input-type=module` pela ENTRADA PADRÃO é o que força a análise certa.
  const dirWeb = path.join(RAIZ, 'src', 'web');
  const modulos = fs.readdirSync(dirWeb).filter((n) => n.endsWith('.js'));
  assert.ok(modulos.length >= 5, 'a lista de módulos do frontend não pode vir vazia');

  for (const nome of modulos) {
    const conteudo = fs.readFileSync(path.join(dirWeb, nome));
    const r = spawnSync(process.execPath, ['--input-type=module', '--check'], {
      input: conteudo, encoding: 'utf8',
    });
    assert.equal(r.status, 0, `src/web/${nome} não analisa como módulo:\n${r.stderr}`);
  }
});

test('DoD — cada migration no disco está documentada em docs/schema.md', () => {
  const migrations = fs.readdirSync(path.join(RAIZ, 'src', 'migrations')).filter((n) => n.endsWith('.sql')).sort();
  const schema = fs.readFileSync(path.join(RAIZ, 'docs', 'schema.md'), 'utf8');

  for (const m of migrations) {
    const numero = m.slice(0, 3);
    assert.ok(schema.includes(`| ${numero} |`), `a migration ${m} não aparece na tabela de docs/schema.md`);
  }

  const versaoDocumentada = /versão atual: \*\*v(\d+)\*\*/.exec(schema)?.[1];
  assert.equal(
    Number(versaoDocumentada),
    migrations.length,
    `docs/schema.md diz v${versaoDocumentada}, mas há ${migrations.length} migrations no disco`,
  );
});

test('DoD — os ADRs são numerados sem lacuna e sem repetição', () => {
  const decisoes = fs.readFileSync(path.join(RAIZ, 'docs', 'decisoes.md'), 'utf8');
  const numeros = [...decisoes.matchAll(/^## ADR-(\d{4}) —/gm)].map((m) => Number(m[1]));

  assert.ok(numeros.length >= 26, `esperava pelo menos 26 ADRs, achei ${numeros.length}`);
  assert.deepEqual(numeros, [...numeros].sort((a, b) => a - b), 'os ADRs estão fora de ordem');
  assert.equal(new Set(numeros).size, numeros.length, 'há número de ADR repetido');
  for (let i = 0; i < numeros.length; i++) {
    assert.equal(numeros[i], i + 1, `lacuna na numeração: esperava ADR-${String(i + 1).padStart(4, '0')}`);
  }
});
