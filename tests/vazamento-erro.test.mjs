/**
 * Portão do CORPO DE ERRO (Fase F, §5.1 — ADR-0048).
 *
 * ## O defeito, medido antes de existir correção
 *
 * `rotas.mjs` tinha UM `catch` genérico servindo as 91 rotas, e ele devolvia
 * `e.message` cru no corpo. Erro de `fs` carimba o caminho ABSOLUTO dentro da
 * própria mensagem, então qualquer falha de disco respondia a estrutura do
 * volume do servidor a quem a provocasse:
 *
 *     {"erro":"EPERM, Permission denied: \\\\?\\C:\\…\\tenants\\t<id>"}
 *
 * Num app local isso é inofensivo. Hospedado, é reconhecimento de terreno de
 * graça. Medido em 17/08/2026 com `infra/medir-alcance-fs.mjs`: **15 das 91
 * rotas** alcançam `fs`, e o `catch` é UM só — ou seja, uma correção por rota
 * seria quinze correções e a décima sexta rota nasceria vazando.
 *
 * ## ⛔ Por que a divisão NÃO é "erro deliberado × erro acidental"
 *
 * Foi a primeira hipótese, e a medição a derrubou. Três classes de erro do
 * PRÓPRIO app embutem caminho absoluto na mensagem que elas mesmas escrevem:
 *
 *     src/core/backup.mjs:50     falha ao gerar backup em ${destino}: ${e.message}
 *     src/core/db.mjs:65         não foi possível abrir o banco em ${caminho}: …
 *     src/core/migracoes.mjs:41  diretório de migrations não encontrado: ${dir}
 *
 * Uma allowlist por "o app escreveu esta mensagem" deixaria as três passarem, e
 * a correção pareceria pronta vazando por outro lado — o pior desfecho possível
 * (§5.1 do prompt). A divisão que sobrevive à medição é **de destinatário**:
 *
 *   - `ERROS_DO_CLIENTE`  — a mensagem É a interface. Quem lê é o titular, e ela
 *                           fala de dado dele: valor ambíguo, CSV torto, cartão.
 *   - `ERROS_DO_OPERADOR` — a mensagem é para quem tem acesso ao servidor. Fala
 *                           de disco, banco, migration e configuração. Vai para
 *                           o LOG inteira, e para o corpo genérica.
 *
 * ## O que este arquivo NÃO pega (armadilha 25)
 *
 *   - handler que ponha um caminho no corpo de uma resposta de SUCESSO. Existe
 *     hoje: `GET /api/importar/arquivos` devolve `ctx.dirImportar` num 200, por
 *     desenho antigo. Está no backlog da Fase G, e nenhum caso aqui o alcança;
 *   - `e.cause` e `e.stack`, que este app nunca serializou e continua sem
 *     serializar — o portão estático da seção 4 só vê `message`;
 *   - caminho que chegue ao corpo por uma mensagem de `ERROS_DO_CLIENTE` que
 *     alguém venha a escrever interpolando um caminho. A seção 4 varre a FORMA
 *     do corpo, não o conteúdo de cada mensagem futura.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepararBanco, criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { ERROS_DO_CLIENTE, ERROS_DO_OPERADOR, statusDoErro } from '../src/http/rotas.mjs';
import { HOSPEDADO } from '../src/core/modo.mjs';
import { medirErros } from '../infra/medir-erro-resposta.mjs';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(RAIZ, 'src');

const EMAIL = 'dono@exemplo.invalido';
const SENHA = 'uma-senha-bem-comprida-9';
const HOST = 'vazamento-erro.invalid';
const SEGREDO_PROV = 'v'.repeat(32);

let servidor;
let preparado;
let porta;
let dirTemp;
let dirBackups;
let dirImportar;
let access;

/** Tudo que o servidor escreveu em stderr enquanto o caso rodava. */
let stderrCapturado = '';
const stderrOriginal = process.stderr.write.bind(process.stderr);

before(async () => {
  dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-vazamento-'));
  dirBackups = path.join(dirTemp, 'backups');
  dirImportar = path.join(dirTemp, 'importar');
  preparado = prepararBanco({
    caminhoBanco: ':memory:',
    dirBackups,
    dirImportar,
    comBackupAutomatico: false,
    silencioso: true,
  });
  const criado = criarServidor(preparado, { hosts: [HOST], segredoProvisionamento: SEGREDO_PROV });
  servidor = criado.servidor;
  porta = await escutar(servidor, 0);
  criado.ctx.porta = porta;

  const r = await pedir({
    caminho: '/api/auth/registrar', metodo: 'POST',
    corpo: { email: EMAIL, senha: SENHA, nome: 'Dono' },
    provisionamento: SEGREDO_PROV,
  });
  assert.equal(r.status, 201, r.texto);
  access = r.json.access;
});

after(async () => {
  process.stderr.write = stderrOriginal;
  await fecharTudo(servidor, preparado.db);
  fs.rmSync(dirTemp, { recursive: true, force: true });
});

function pedir({ caminho, metodo = 'GET', corpo, bearer, provisionamento }) {
  return new Promise((resolve, reject) => {
    const headers = { Host: HOST };
    if (metodo !== 'GET' && metodo !== 'HEAD') headers.Origin = `https://${HOST}`;
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    if (provisionamento) headers['X-Provisionamento'] = provisionamento;
    let dados = null;
    if (corpo !== undefined) {
      dados = JSON.stringify(corpo);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(dados);
    }
    const req = http.request({ host: ENDERECO, port: porta, path: caminho, method: metodo, headers }, (res) => {
      let texto = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { texto += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(texto); } catch { /* não-JSON */ }
        resolve({ status: res.statusCode, json, texto });
      });
    });
    req.on('error', reject);
    if (dados) req.write(dados);
    req.end();
  });
}

/**
 * Torna o diretório de backups um ARQUIVO, roda o pedido, e desfaz.
 *
 * É a forma mais barata de produzir um erro de `fs` REAL numa rota REAL: o
 * `mkdirSync` de `garantirDiretorio` esbarra num arquivo e lança com o caminho
 * absoluto dentro da mensagem. Não é rota fabricada para o teste (armadilha 19)
 * — é `POST /api/exportar`, uma das 15 medidas.
 */
async function comDiscoQuebrado(fn) {
  fs.rmSync(dirBackups, { recursive: true, force: true });
  fs.writeFileSync(dirBackups, 'isto não é um diretório');
  stderrCapturado = '';
  process.stderr.write = (pedaco, ...resto) => {
    stderrCapturado += String(pedaco);
    return stderrOriginal(pedaco, ...resto);
  };
  try {
    return await fn();
  } finally {
    process.stderr.write = stderrOriginal;
    fs.rmSync(dirBackups, { force: true });
    fs.mkdirSync(dirBackups, { recursive: true });
  }
}

// ---------------------------------------------------------------------------
// 1. O vazamento: erro de `fs` numa rota real
// ---------------------------------------------------------------------------

test('erro de fs não devolve o caminho absoluto do servidor no corpo', async () => {
  const r = await comDiscoQuebrado(() => pedir({ caminho: '/api/exportar', metodo: 'POST', bearer: access, corpo: {} }));

  assert.equal(r.status, 500, r.texto);
  assert.ok(!r.texto.includes(dirTemp), `o corpo carrega o caminho do servidor: ${r.texto}`);
  assert.ok(!r.texto.includes('backups'), `o corpo nomeia a estrutura do volume: ${r.texto}`);
  for (const codigo of ['EEXIST', 'ENOTDIR', 'ENOENT', 'EPERM']) {
    assert.ok(!r.texto.includes(codigo), `o corpo carrega o código de erro de fs (${codigo}): ${r.texto}`);
  }
});

// ---------------------------------------------------------------------------
// 1.1 A varredura SISTEMÁTICA do corpo de erro (Fase L, §5.3 — ADR-0055 §3)
// ---------------------------------------------------------------------------

/**
 * O caso acima cobre UMA rota com o disco quebrado. Estes cobrem as 16.
 *
 * ## ⚠️ O denominador não é 75
 *
 * O prompt da Fase L falava em "74 das 75 chamadas" sem o lado do erro medido,
 * o que sugeria 75 rotas capazes de erro de `fs`. Medido com
 * `infra/medir-alcance-fs.mjs`: **16 das 91** alcançam `fs`. As outras 75 não
 * têm "e se o disco falhar aqui" — elas não tocam o disco, e varrê-las com o
 * disco quebrado devolveria cobertura inflada de graça (armadilha 44 aplicada
 * a uma contagem que vinha do próprio documento da fase).
 *
 * A expectativa era achar ZERO — `corpoDoErro` existe para isso. E foi zero.
 * Isso não torna o portão inútil: era exatamente a "expectativa razoável" do
 * lado do SUCESSO que a Fase G descobriu estar errada, e a diferença entre
 * "medimos e deu zero" e "presumimos que é zero" é a razão de existir da
 * Fase L inteira.
 */
const NAO_ERRAM_COM_DISCO_QUEBRADO = {
  /**
   * As rotas que respondem 2xx MESMO com os três diretórios virados arquivo.
   *
   * Não é falha da injeção: cada uma tem razão própria — `importar/lotes` e
   * `importar/perfis` leem do BANCO e só o nome do arquivo, `assistente`
   * tolera o diretório ausente. As duas diferenças entre os modos são de
   * AUTORIZAÇÃO, não de disco: `auth/revogar` exige sessão (o modo local usa
   * token de inicialização, e responde 401 antes de tocar em nada) e
   * `retencao/exportar` só responde 2xx onde não há registro de assinantes.
   *
   * Cravadas NOMINALMENTE: se uma delas passar a errar, a injeção passou a
   * alcançá-la e o corpo dela nunca foi conferido; se uma das que hoje erram
   * parar de errar, a cobertura encolheu calada.
   */
  [HOSPEDADO]: [
  'GET /api/assistente',
  'GET /api/importar/lotes',
  'GET /api/importar/perfis',
  'POST /api/auth/revogar',
  'POST /api/importar/perfis',
  ],
};

// ⚠️ Rodava nos DOIS modos até a Fase O; hospedado é o único que restou.
for (const modo of [HOSPEDADO]) {
  test(`VARREDURA (${modo}): com o disco quebrado, NENHUM corpo de erro carrega o volume`, async () => {
    const r = await medirErros();

    assert.deepEqual(
      r.vazam.map((v) => `${v.rotulo}: ${v.achados.join(", ")}`), [],
      'corpo de erro carregando caminho, c\u00f3digo de fs ou estrutura do volume',
    );

    // O denominador, afirmado — uma varredura que chamasse zero rotas passaria
    // no `deepEqual` acima sem medir nada (armadilha 1).
    assert.equal(r.alcancaveis.length, 16, `rotas que alcan\u00e7am fs mudou para ${r.alcancaveis.length}`);
    // 15, e n\u00e3o 16: `DELETE /api/assinante` \u00e9 irrevers\u00edvel (regra 7) e n\u00e3o entra
    // numa varredura que roda 15 vezes.
    assert.equal(r.respostas.length, 15, `chamou ${r.respostas.length} rotas, n\u00e3o 15`);

    const naoErraram = r.respostas.filter((x) => !x.erro).map((x) => x.rotulo).sort();
    assert.deepEqual(
      naoErraram, NAO_ERRAM_COM_DISCO_QUEBRADO[modo],
      'mudou o conjunto de rotas que a quebra de disco N\u00c3O alcan\u00e7a',
    );
    // EXATO, nunca piso (armadilha 49): 10 respostas de erro conferidas.
    assert.equal(r.respostas.filter((x) => x.erro).length, 10, 'deixaram de ser 10 os corpos de erro conferidos');
  });
}
test('o corpo do 500 acidental diz que é interno, e não inventa campo', async () => {
  const r = await comDiscoQuebrado(() => pedir({ caminho: '/api/exportar', metodo: 'POST', bearer: access, corpo: {} }));

  assert.equal(r.json.erro, 'erro interno do servidor');
  assert.equal(r.json.campo, null);
  assert.equal(r.json.tipo, 'ErroInterno', 'o `tipo` também é reconhecimento: não sai o nome da classe real');
});

test('o que sai do corpo ENTRA no log — o operador não pode ficar cego', async () => {
  await comDiscoQuebrado(() => pedir({ caminho: '/api/exportar', metodo: 'POST', bearer: access, corpo: {} }));

  assert.ok(/ERRO:/.test(stderrCapturado), `nenhum ERRO no stderr: ${stderrCapturado}`);
  assert.ok(
    stderrCapturado.includes(dirBackups),
    `o log perdeu o caminho, e aí a correção só moveu a cegueira: ${stderrCapturado}`,
  );
});

// ---------------------------------------------------------------------------
// 2. O que NÃO pode ser genericizado: a mensagem que É interface
// ---------------------------------------------------------------------------

test('erro ad-hoc com status explícito mantém a mensagem', async () => {
  const r = await pedir({ caminho: '/api/contas/abc', bearer: access });
  assert.equal(r.status, 400, r.texto);
  assert.equal(r.json.erro, 'identificador inválido');
});

test('ErroDeDominio mantém mensagem E campo', async () => {
  const r = await pedir({
    caminho: '/api/contas', metodo: 'POST', bearer: access,
    corpo: { nome: 'X', tipo: 'tipo-que-nao-existe' },
  });
  assert.equal(r.status, 400, r.texto);
  assert.equal(r.json.tipo, 'ErroDeDominio');
  assert.ok(r.json.erro.length > 0 && r.json.erro !== 'erro interno do servidor', r.texto);
});

/**
 * ⛔ ESTE caso é o que torna `ERROS_DO_CLIENTE` load-bearing (armadilha 10).
 *
 * Sem ele, alguém poderia simplificar `corpoDoErro` para só
 * `Number.isInteger(e.status)` e a suíte inteira ficaria verde — e aí toda
 * mensagem de CSV, OFX, PDF, data e valor viraria "erro interno do servidor",
 * porque nenhuma dessas classes carrega `status`. O portão da lista (seção 3)
 * NÃO pega isso: ele confere a pertinência, não o uso.
 *
 * ⚠️ Duas tentativas anteriores mediram outra coisa e a medição corrigiu as
 * duas: `conta_id` inexistente disparava `ErroDeDominio` ("conta não
 * encontrada"), e um valor `number` disparava a validação da camada de API
 * (`ErroDeDominio`, COM status) antes de `paraCentavos` ser chamado. Armadilha
 * 19 duas vezes: a fixture escolhia qual guarda disparava.
 */
test('erro do CLIENTE sem status sai 400 — e continua com a mensagem', async () => {
  /**
   * ⚠️ Este caso afirmava **500** até o ADR-0058 §4, e o 500 era o defeito, não
   * a decisão: o `catch` do fim de `rotas.mjs` usava `e.status ?? 500`, e as
   * cinco classes do cliente que não declaram status — `ErroDeCsv`,
   * `ErroDeData`, `ErroDeOfx`, `ErroDePdf`, `ErroMonetario` — saíam como falha
   * de servidor com a mensagem certa dentro. A METADE que este arquivo existe
   * para medir (a mensagem chega ao titular) sempre esteve certa; a outra
   * metade não.
   *
   * O caso não foi afrouxado: ele ganhou o par que faltava, logo abaixo. Medir
   * só o 400 permitiria trocar `statusDoErro` por "tudo 400" e ficar verde.
   */
  fs.mkdirSync(dirImportar, { recursive: true });
  fs.writeFileSync(path.join(dirImportar, 'vazio.csv'), '');

  const r = await pedir({
    caminho: '/api/importar/inspecionar', metodo: 'POST', bearer: access,
    corpo: { arquivo: 'vazio.csv' },
  });

  assert.equal(r.status, 400, `esperava 400: ErroDeCsv é do CLIENTE (${r.texto})`);
  assert.equal(r.json.tipo, 'ErroDeCsv', r.texto);
  assert.equal(r.json.erro, 'arquivo vazio', `a mensagem do titular sumiu: ${r.texto}`);
});

/**
 * ⛔ O RECÍPROCO DO CASO ACIMA, e é ele que impede a correção simétrica.
 *
 * Trocar `e.status ?? 500` por `statusDoErro(e, 400)` conserta o 500 acidental;
 * trocar por "sempre 400" consertaria o mesmo sintoma e criaria o defeito
 * oposto — falha de infraestrutura carimbada como erro de digitação, sumindo do
 * painel pelo lado que importa. Os dois casos juntos só ficam verdes com a
 * classificação EXPLÍCITA por `ERROS_DO_CLIENTE`.
 *
 * ⚠️ O denominador é afirmado: as CINCO classes do cliente que não declaram
 * `status` viram 400, e as CINCO do operador continuam 500, cobrindo os dois
 * conjuntos inteiros. Um conjunto que crescesse sem que este caso soubesse
 * reprovaria na igualdade de tamanho.
 */
test('o `catch` final classifica por DESTINATÁRIO — as 6 do operador continuam 500, as 11 do cliente viram 400', () => {
  const semStatus = (nome) => Object.assign(new Error('mensagem qualquer'), { name: nome });

  const doCliente = [...ERROS_DO_CLIENTE];
  const doOperador = [...ERROS_DO_OPERADOR];
  assert.equal(doOperador.length, 6, 'o denominador de ERROS_DO_OPERADOR mudou sem este caso saber');
  assert.equal(doCliente.length, 11, 'o denominador de ERROS_DO_CLIENTE mudou sem este caso saber');

  for (const nome of doCliente) {
    assert.equal(statusDoErro(semStatus(nome), 400), 400, `${nome} é do cliente e não saiu 400`);
  }
  for (const nome of doOperador) {
    assert.equal(statusDoErro(semStatus(nome), 400), 500, `${nome} é do operador e escapou como 400`);
  }
  // Classe DESCONHECIDA — a que ainda não existe — continua 500 por omissão.
  assert.equal(statusDoErro(semStatus('ErroQueNinguemClassificou'), 400), 500);
  assert.equal(statusDoErro(new Error('cru, sem nome de classe'), 400), 500);
  assert.equal(statusDoErro(null, 400), 500);
});

// ---------------------------------------------------------------------------
// 3. Pertinência exata: a lista não pode envelhecer calada (armadilha 24)
// ---------------------------------------------------------------------------

/** Toda `export class X extends Error` de `src/`, exceto o frontend. */
function classesDeErroDeclaradas(dir = SRC) {
  const achados = new Set();
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'web') for (const n of classesDeErroDeclaradas(p)) achados.add(n);
      continue;
    }
    if (!e.name.endsWith('.mjs')) continue;
    for (const m of fs.readFileSync(p, 'utf8').matchAll(/^export class (\w+) extends Error\b/gm)) {
      achados.add(m[1]);
    }
  }
  return achados;
}

test('todo erro declarado em src/ está classificado em exatamente um dos dois conjuntos', () => {
  const declaradas = classesDeErroDeclaradas();
  assert.ok(declaradas.size >= 15, `esperava ao menos as 15 classes medidas, achei ${declaradas.size}`);

  const classificadas = new Set([...ERROS_DO_CLIENTE, ...ERROS_DO_OPERADOR]);

  const semClassificacao = [...declaradas].filter((n) => !classificadas.has(n)).sort();
  assert.deepEqual(semClassificacao, [], 'classe de erro nova sem destinatário declarado — escolha CLIENTE ou OPERADOR');

  const fantasmas = [...classificadas].filter((n) => !declaradas.has(n)).sort();
  assert.deepEqual(fantasmas, [], 'nome classificado que não corresponde a classe nenhuma em src/');

  const nosDois = [...ERROS_DO_CLIENTE].filter((n) => ERROS_DO_OPERADOR.has(n)).sort();
  assert.deepEqual(nosDois, [], 'um erro não pode ter os dois destinatários — o corpo é um só');
});

test('os erros que embutem caminho na própria mensagem são do OPERADOR', () => {
  // Medido em 17/08/2026:
  //   grep -rn "ErroDeBackup(\|ErroDeBanco(\|ErroDeMigracao(" src/
  // Estes três interpolam caminho absoluto. Se algum migrar para CLIENTE, o
  // vazamento volta por dentro da allowlist, e nenhum caso da seção 1 o vê.
  for (const nome of ['ErroDeBackup', 'ErroDeBanco', 'ErroDeMigracao']) {
    assert.ok(ERROS_DO_OPERADOR.has(nome), `${nome} interpola caminho absoluto e não pode ser do cliente`);
    assert.ok(!ERROS_DO_CLIENTE.has(nome), `${nome} não pode estar entre os erros do cliente`);
  }
});

// ---------------------------------------------------------------------------
// 4. Portão ESTÁTICO: um só lugar monta o corpo de erro
// ---------------------------------------------------------------------------

/**
 * ⚠️ Este portão vê a FORMA, não o conteúdo. Ele reprova quem monte um segundo
 * corpo de erro com `message` cru dentro de `src/http/`; ele NÃO vê um caminho
 * que chegue ao corpo por outra via — mensagem de erro do cliente que interpole
 * um caminho, ou resposta de sucesso que devolva um diretório (o caso vivo de
 * `GET /api/importar/arquivos`, no backlog da Fase G).
 */
test('só `corpoDoErro` põe `message` num corpo de resposta, em todo src/http/', () => {
  const suspeitas = [];
  for (const nome of fs.readdirSync(path.join(SRC, 'http'))) {
    if (!nome.endsWith('.mjs')) continue;
    const linhas = fs.readFileSync(path.join(SRC, 'http', nome), 'utf8').split('\n');
    linhas.forEach((linha, i) => {
      if (/^\s*\*/.test(linha)) return; // comentário de bloco
      if (/erro:\s*\w+\.message/.test(linha)) suspeitas.push(`${nome}:${i + 1}: ${linha.trim()}`);
    });
  }
  assert.equal(
    suspeitas.length, 1,
    `esperava UM único lugar montando o corpo de erro; achei ${suspeitas.length}:\n${suspeitas.join('\n')}`,
  );
  assert.ok(suspeitas[0].startsWith('rotas.mjs:'), `o único lugar tem de ser rotas.mjs; é ${suspeitas[0]}`);
});
