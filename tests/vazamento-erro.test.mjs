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
import { criarServidor, escutar, fecharTudo, prepararTenant, ENDERECO } from '../src/app.mjs';
import { ERROS_DO_CLIENTE, ERROS_DO_OPERADOR, statusDoErro } from '../src/http/rotas.mjs';
import { HOSPEDADO } from '../src/core/modo.mjs';
import { verificarIntegridade } from '../src/core/banco.mjs';
import { criarResolvedor } from '../src/http/tenants.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import { medirErros } from '../infra/medir-erro-resposta.mjs';
import {
  prepararDeTeste, fecharBanco, registroMigrado, fecharResolvedor,
} from './ajuda.mjs';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(RAIZ, 'src');

const EMAIL = 'dono@exemplo.invalido';
const SENHA = 'uma-senha-bem-comprida-9';
const HOST_BASE = 'vazamento-erro.invalid';
const SEGREDO_PROV = 'v'.repeat(32);

test('A9-07: relatório de integridade não devolve mensagem crua do driver', async () => {
  const resultado=await verificarIntegridade({um:async()=>{throw Object.assign(new Error('host-privado/senha-sintetica'),{code:'XX000'});}});
  assert.equal(resultado.ok,false);
  assert.deepEqual(resultado.problemas,[{tipo:'conectividade',detalhe:'não foi possível verificar o banco'}]);
  assert.doesNotMatch(JSON.stringify(resultado),/host-privado|senha-sintetica|XX000/);
});

let servidor;
let preparado;
let porta;
let dirTemp;
let dirMigrationsQuebrado;
let registro;
let resolvedor;
let assinante;
let access;
let HOST_DO_TENANT;

/** Tudo que o servidor escreveu em stderr enquanto o caso rodava. */
let stderrCapturado = '';
const stderrOriginal = process.stderr.write.bind(process.stderr);

/** Ligado pelo `before`; o `comInfraQuebrada` o usa. */
let ligarQuebra = () => {};

/**
 * ⛔ O MECANISMO DESTE ARQUIVO MUDOU NA FASE Q, e a mudança é medição, não
 * conveniência.
 *
 * Ele produzia o erro de operador quebrando o diretório de backups e chamando
 * `POST /api/exportar`: o `mkdirSync` esbarrava num arquivo e lançava com o
 * caminho absoluto dentro. Isso deixou de acontecer, por dois motivos que valem
 * registrar:
 *
 *   · `POST /api/exportar` **não toca mais o disco** — ela devolve a exportação
 *     no CORPO (`montarExportacao`), e não escreve arquivo nenhum;
 *   · `POST /api/backup` responde **501** desde o ADR-0062: o backup virou
 *     `pg_dump --schema`, operação de operador, e saiu da superfície HTTP.
 *
 * ⚠️ Medido em 22/08/2026 com `infra/medir-erro-resposta.mjs`, com TODOS os
 * diretórios do volume virados arquivo: das 12 rotas que a análise estática diz
 * alcançarem `fs`, **nenhuma falha por causa do disco**. As três que respondem
 * erro respondem por outra razão (entitlement, corpo inválido, id inexistente).
 * O volume saiu do caminho de requisição — ele só existe para o operador.
 *
 * ## O que substitui, e por que é MAIS honesto
 *
 * O erro de operador com caminho absoluto continua existindo, e no lugar mais
 * real que há: `ErroDeMigracao` diz
 * `diretório de migrations não encontrado: ${dir}`, com o caminho ABSOLUTO. Um
 * assinante cujo `prepararTenant` falhe assim é uma falha de infraestrutura de
 * verdade — a mesma de um deploy com o diretório errado —, e ela chega ao
 * `catch` genérico de `rotas.mjs` pelo mesmo caminho de sempre.
 *
 * ⛔ Não é rota fabricada para o teste (armadilha 19): é o resolvedor de
 * subdomínio, a mesma injeção que `api/proxy.mjs` usa em produção, apontada
 * para um diretório que não existe.
 */
before(async () => {
  dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-vazamento-'));
  dirMigrationsQuebrado = path.join(dirTemp, 'migrations-que-nao-existem');

  preparado = await prepararDeTeste();
  registro = await registroMigrado();

  let quebrarPreparo = false;
  ligarQuebra = (v) => { quebrarPreparo = v; };

  resolvedor = criarResolvedor({
    dominio: HOST_BASE,
    registro,
    preparar: ({ tenant, silencioso }) => prepararTenant(tenant, {
      silencioso,
      criarSeFaltar: true,
      ...(quebrarPreparo ? { dirMigrations: dirMigrationsQuebrado } : {}),
    }),
  });

  assinante = await assinantes.criar(registro, { email: EMAIL });
  await assinantes.definirEstado(registro, assinante.tenant, 'ativa');
  HOST_DO_TENANT = `${assinante.tenant}.${HOST_BASE}`;

  const criado = criarServidor(preparado, {
    modo: HOSPEDADO,
    hosts: [HOST_BASE],
    segredoProvisionamento: SEGREDO_PROV,
    registro,
    resolvedor,
    stripe: { webhookSecret: 'whsec_x', chaveSecreta: 'sk_test_x', priceId: 'price_x' },
  });
  servidor = criado.servidor;
  porta = await escutar(servidor, 0);
  criado.ctx.porta = porta;

  const r = await pedir({
    caminho: '/api/auth/registrar', metodo: 'POST', host: HOST_DO_TENANT,
    corpo: { email: EMAIL, senha: SENHA, nome: 'Dono' },
  });
  assert.equal(r.status, 201, r.texto);
  access = r.json.access;
});

after(async () => {
  process.stderr.write = stderrOriginal;
  await fecharResolvedor(resolvedor, [assinante?.tenant]);
  await fecharTudo(servidor, preparado.db);
  await fecharBanco(preparado.db);
  await fecharBanco(registro);
  fs.rmSync(dirTemp, { recursive: true, force: true });
});

function pedir({ caminho, metodo = 'GET', corpo, bearer, provisionamento, host }) {
  return new Promise((resolve, reject) => {
    const alvo = host ?? HOST_DO_TENANT;
    const headers = { Host: alvo };
    if (metodo !== 'GET' && metodo !== 'HEAD') headers.Origin = `https://${alvo}`;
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
 * Faz o preparo do assinante falhar com um erro de operador REAL, roda o
 * pedido, e desfaz.
 *
 * ⛔ O erro é `ErroDeMigracao: diretório de migrations não encontrado: <caminho
 * absoluto>` — escrito pelo próprio app, com o caminho dentro, e é uma das três
 * classes que a seção 3 lista como "embute caminho na própria mensagem". Não há
 * `fs` monkeypatchado nem exceção fabricada.
 *
 * ⚠️ O resolvedor guarda a PROMESSA por tenant, então o cache é limpo antes e
 * depois — senão o caso receberia o handle bom que o anterior deixou, ou o
 * quebrado que ele deveria ter descartado.
 */
async function comInfraQuebrada(fn) {
  await resolvedor.fecharTenant(assinante.tenant);
  ligarQuebra(true);
  stderrCapturado = '';
  process.stderr.write = (pedaco, ...resto) => {
    stderrCapturado += String(pedaco);
    return stderrOriginal(pedaco, ...resto);
  };
  try {
    return await fn();
  } finally {
    process.stderr.write = stderrOriginal;
    ligarQuebra(false);
    await resolvedor.fecharTenant(assinante.tenant);
  }
}

// ---------------------------------------------------------------------------
// 1. O vazamento: erro de `fs` numa rota real
// ---------------------------------------------------------------------------

test('erro de infraestrutura não devolve o caminho absoluto do servidor no corpo', async () => {
  const r = await comInfraQuebrada(() => pedir({ caminho: '/api/contas', bearer: access }));

  assert.equal(r.status, 500, r.texto);
  assert.ok(!r.texto.includes(dirTemp), `o corpo carrega o caminho do servidor: ${r.texto}`);
  assert.ok(!r.texto.includes('migrations'), `o corpo nomeia a estrutura do servidor: ${r.texto}`);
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
   * As rotas que respondem 2xx MESMO com os diretórios do volume virados
   * arquivo.
   *
   * ⛔ A lista CRESCEU de 5 para 8 na Fase Q, e o crescimento é o achado, não o
   * ruído: **o volume saiu do caminho de requisição**. `POST /api/exportar`
   * passou a devolver a exportação no corpo em vez de escrever arquivo;
   * `GET /api/estado` e `GET /api/integridade` deixaram de medir disco quando o
   * banco virou schema. Nenhuma delas falha mais por causa de disco porque
   * nenhuma delas usa disco.
   *
   * ## ⛔ E NA FASE R ELA ENCOLHEU DE 8 PARA 5 — por SUBTRAÇÃO, não regressão
   *
   * As três de `importar/` saíram da lista porque saíram do **alcance de
   * `fs`**: `src/dominio/importacao.mjs` deixou de importar `node:fs` quando os
   * bytes do extrato foram para `bytea` (R.3). O medidor conta rotas que
   * ALCANÇAM `fs`, e cinco deixaram de alcançar — 12 → 7.
   *
   * ⚠️ Uma lista de "não erram com disco quebrado" que encolhe normalmente é
   * cobertura perdida. **Aqui não é**, e a diferença está no outro número: o
   * denominador `r.alcancaveis` caiu junto, de 12 para 7. Cobertura perdida
   * seria a lista encolher com o denominador PARADO — aí alguma rota teria
   * voltado a tocar disco e a errar. As duas caírem juntas é o disco saindo do
   * caminho, que é a direção certa.
   *
   * ⛔ Sobra **UMA** resposta de erro conferida (`GET /api/retencao/exportar`,
   * que erra por entitlement e não por disco), e não três. Isso é pouco, e o
   * pouco é honesto: quase nada neste app toca disco em requisição. "Medimos e
   * deu um" segue valendo mais que "presumimos que é zero".
   *
   * Cravadas NOMINALMENTE: se uma delas passar a errar, alguma coisa voltou a
   * tocar disco e o corpo dela nunca foi conferido; se uma das que hoje erram
   * parar de errar, a cobertura encolheu calada.
   */
  [HOSPEDADO]: [
    'GET /api/estado',
    'GET /api/integridade',
    'POST /api/exportar',
  ],
};

// ⚠️ Rodava nos DOIS modos até a Fase O; hospedado é o único que restou.
for (const modo of [HOSPEDADO]) {
  test(`VARREDURA (${modo}): com o disco quebrado, NENHUM corpo de erro carrega o volume`, async () => {
    const r = await medirErros();

    assert.deepEqual(
      r.vazam.map((v) => `${v.rotulo}: ${v.achados.join(', ')}`), [],
      'corpo de erro carregando caminho, código de fs ou estrutura do volume',
    );

    /**
     * O denominador, afirmado — uma varredura que chamasse zero rotas passaria
     * no `deepEqual` acima sem medir nada (armadilha 1).
     *
     * ⛔ Era 16, virou 12, virou 7, e agora são **5**. `medir-alcance-fs` conta
     * as rotas que ALCANÇAM `fs`: quatro saíram quando o backup virou operação
     * de operador e as leituras de arquivo viraram 501 (ADR-0062), cinco saíram
     * na Fase R, quando `dominio/importacao.mjs` deixou de importar `node:fs`
     * — os bytes do extrato foram para `bytea` (R.3) —, e as duas últimas
     * saíram na Fase S, quando `dominio/assistente.mjs` deixou de importar
     * `node:fs`: o anexo do Telegram passou a ir para o mesmo `bytea` (S.3.2).
     *
     * ⚠️ As duas que saíram foram `GET /api/assistente` e
     * `POST /api/auth/revogar`. A segunda surpreende, e a surpresa é
     * informativa: ela não lia arquivo nenhum — ela ALCANÇAVA `fs` pelo grafo
     * de importação, através do assistente. É por isso que este denominador é
     * medido e não estimado.
     *
     * ⚠️ Um denominador que cai costuma ser cobertura perdida. Aqui é o
     * contrário, e o recíproco está na lista nominal acima: as duas coisas
     * caíram JUNTAS, que é a assinatura do disco saindo do caminho de
     * requisição — e não de uma medição que parou de medir.
     */
    assert.equal(r.alcancaveis.length, 5, `rotas que alcançam fs mudou para ${r.alcancaveis.length}`);
    // 4, e não 5: `DELETE /api/assinante` é irreversível (regra 7) e não entra
    // numa varredura que roda em cima de um assinante ainda em uso.
    assert.equal(r.respostas.length, 4, `chamou ${r.respostas.length} rotas, não 4`);

    const naoErraram = r.respostas.filter((x) => !x.erro).map((x) => x.rotulo).sort();
    assert.deepEqual(
      naoErraram, NAO_ERRAM_COM_DISCO_QUEBRADO[modo],
      'mudou o conjunto de rotas que a quebra de disco NÃO alcança',
    );
    // EXATO, nunca piso (armadilha 49): 1 resposta de erro conferida.
    assert.equal(r.respostas.filter((x) => x.erro).length, 1, 'deixou de ser 1 o corpo de erro conferido');
  });
}

test('o corpo do 500 acidental diz que é interno, e não inventa campo', async () => {
  const r = await comInfraQuebrada(() => pedir({ caminho: '/api/contas', bearer: access }));

  assert.equal(r.json.erro, 'erro interno do servidor');
  assert.equal(r.json.campo, null);
  assert.equal(r.json.tipo, 'ErroInterno', 'o `tipo` também é reconhecimento: não sai o nome da classe real');
});

test('o que sai do corpo ENTRA no log — o operador não pode ficar cego', async () => {
  await comInfraQuebrada(() => pedir({ caminho: '/api/contas', bearer: access }));

  assert.ok(/ERRO/i.test(stderrCapturado), `nenhum ERRO no stderr: ${stderrCapturado}`);
  assert.ok(
    stderrCapturado.includes(dirMigrationsQuebrado),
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
   * classes do cliente que não declaram status — `ErroDeCsv`, `ErroDeData`,
   * `ErroDeOfx`, `ErroDePdf`, `ErroMonetario` — saíam como falha de servidor com
   * a mensagem certa dentro.
   *
   * ⛔ O PRODUTOR MUDOU NA FASE Q, e não por gosto: ele era
   * `POST /api/importar/inspecionar` com um CSV vazio (`ErroDeCsv`), e essa
   * rota responde **501** desde o ADR-0062 — o corpo que voltava era o aviso da
   * importação desligada, e o caso media a decisão em vez da classificação.
   *
   * O produtor agora é `ErroDeData`, pela mesma porta de sempre: `exigirDataISO`
   * recusa ano fora de 1900..2100 num filtro de listagem. É classe do CLIENTE,
   * **não declara `status`**, e é alcançável por uma rota que ninguém desligou.
   *
   * ⚠️ Duas tentativas anteriores mediram outra coisa e a medição corrigiu as
   * duas: `conta_id` inexistente disparava `ErroDeDominio` ("conta não
   * encontrada"), e um valor `number` disparava a validação da camada de API
   * (`ErroDeDominio`, COM status) antes de `paraCentavos` ser chamado. Armadilha
   * 19 duas vezes: a fixture escolhia qual guarda disparava.
   */
  const r = await pedir({ caminho: '/api/transacoes?de=1800-01-01', bearer: access });

  assert.equal(r.status, 400, `esperava 400: ErroDeData é do CLIENTE (${r.texto})`);
  assert.equal(r.json.tipo, 'ErroDeData', r.texto);
  assert.match(r.json.erro, /ano/i, `a mensagem do titular sumiu: ${r.texto}`);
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
test('o `catch` final classifica por DESTINATÁRIO — as 6 do operador continuam 500, as 12 do cliente viram 400', () => {
  const semStatus = (nome) => Object.assign(new Error('mensagem qualquer'), { name: nome });

  const doCliente = [...ERROS_DO_CLIENTE];
  const doOperador = [...ERROS_DO_OPERADOR];
  assert.equal(doOperador.length, 6, 'o denominador de ERROS_DO_OPERADOR mudou sem este caso saber');
  // ⚠️ 12 desde a Fase R: `ErroDeMultipart` entrou com a rota de upload. Ele é
  // do CLIENTE porque fala do formulário que o cliente montou — fronteira
  // faltando, dois arquivos onde cabe um —, e nenhuma mensagem dele cita
  // caminho, schema ou configuração.
  assert.equal(doCliente.length, 12, 'o denominador de ERROS_DO_CLIENTE mudou sem este caso saber');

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

/**
 * AUD-017 (A12-203): `api/proxy.mjs` é a função de PRODUÇÃO, e o portão acima
 * nunca a lia. Ela monta corpo de erro por conta própria (`erroDeInfra`), e em
 * TEMPLATE, forma que o regex de cima não casaria nem dentro de `src/http/`.
 *
 * A2-05 foi fechado: detalhes de configuração permanecem somente no log.
 * Nenhum corpo de resposta em api/ pode incluir `message` cru.
 */
test('AUD-017: em api/, nenhum corpo de resposta expõe `message` cru', () => {
  const DIR_API = path.join(SRC, '..', 'api');
  const achados = [];
  for (const nome of fs.readdirSync(DIR_API)) {
    if (!nome.endsWith('.mjs')) continue;
    fs.readFileSync(path.join(DIR_API, nome), 'utf8').split('\n').forEach((linha, i) => {
      if (/^\s*(\*|\/\/)/.test(linha)) return; // comentário
      if (/\blog\.\w+\(/.test(linha)) return;   // log não é corpo de resposta
      if (/\.message\b/.test(linha)) achados.push(`${nome}: ${linha.trim()}`);
    });
  }
  assert.deepEqual(achados, [], `corpo de erro com \`message\` em api/:\n${achados.join('\n')}`);
});
