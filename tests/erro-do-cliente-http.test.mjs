/**
 * erro-do-cliente-http.test.mjs — as CINCO classes de erro do cliente que
 * respondiam 500 (ADR-0058 §4).
 *
 * ## O defeito
 *
 * O `.catch` do fim de `rotas.mjs` usava `e.status ?? 500`, e o `??` era o
 * defeito: ele lê "o erro não declarou status" como "o servidor quebrou". Cinco
 * classes do CLIENTE não declaram status — `ErroDeData`, `ErroDeCsv`,
 * `ErroDeOfx`, `ErroDePdf` e `ErroMonetario` —, então data em `DD/MM/AAAA`,
 * 29/02 em ano não bissexto, mês 13 e CSV vazio respondiam **HTTP 500** com a
 * mensagem certa no corpo. Erro de digitação carimbado como falha de servidor:
 * polui o painel por onde se descobre incidente de verdade, e faz a interface
 * tratar o conserto como indisponibilidade.
 *
 * A função certa, `statusDoErro(e, 400)`, já existia no mesmo arquivo desde o
 * ADR-0049 §2 — escrita para exatamente isto — e tinha UM consumidor: a
 * resolução de tenant. Era a armadilha 4 outra vez, e desta vez sobre a linha
 * que decide o status de 91 rotas.
 *
 * ## O que este arquivo mede que `status-erro.test.mjs` não mede
 *
 * Aquele arquivo mede a FUNÇÃO, em memória. Este mede o que sai pela SOCKET, em
 * cada uma das cinco classes, por uma rota real que um titular alcança. A
 * diferença é a mesma de sempre: a função certa e ninguém a chamando é o defeito
 * que estava aqui.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { ERROS_DO_CLIENTE } from '../src/http/rotas.mjs';
import { dropSchema } from '../src/core/esquemas.mjs';
import { prepararDeTeste, fecharBanco } from './ajuda.mjs';
import { montarMultipart } from '../infra/fixture-hospedado.mjs';

const EMAIL = 'dono@exemplo.invalido';
const SENHA = 'uma-senha-bem-comprida-9';
const HOST = 'erro-cliente-teste.invalid';
const SEGREDO_PROV = 'e'.repeat(32);

let servidor;
let preparado;
let porta;
let dirTemp;
let dirImportar;
let dirBackups;
let access;
let contaId;

before(async () => {
  dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-erro-cliente-'));
  dirImportar = path.join(dirTemp, 'importar');
  dirBackups = path.join(dirTemp, 'backups');
  preparado = await prepararDeTeste();
  const criado = criarServidor(preparado, { hosts: [HOST], segredoProvisionamento: SEGREDO_PROV });
  servidor = criado.servidor;
  porta = await escutar(servidor, 0);
  criado.ctx.porta = porta;

  const r = await pedir({ caminho: '/api/auth/registrar', metodo: 'POST', corpo: { email: EMAIL, senha: SENHA, nome: 'Dono' } });
  assert.equal(r.status, 201, r.texto);
  access = r.json.access;

  const c = await pedir({ caminho: '/api/contas', metodo: 'POST', bearer: access, corpo: { nome: 'Corrente', tipo: 'conta_corrente' } });
  assert.equal(c.status, 201, c.texto);
  contaId = c.json.conta_id;
});

after(async () => {
  await fecharTudo(servidor, preparado.db);
  fs.rmSync(dirTemp, { recursive: true, force: true });
});

function pedir({ caminho, metodo = 'GET', corpo, corpoCru, tipo, bearer, porta: portaAlvo }) {
  return new Promise((resolve, reject) => {
    const headers = { Host: HOST, 'X-Provisionamento': SEGREDO_PROV };
    if (metodo !== 'GET' && metodo !== 'HEAD') headers.Origin = `https://${HOST}`;
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    let dados = null;
    if (corpoCru !== undefined) {
      dados = Buffer.isBuffer(corpoCru) ? corpoCru : Buffer.from(String(corpoCru), 'utf8');
      headers['Content-Type'] = tipo ?? 'application/octet-stream';
      headers['Content-Length'] = dados.length;
    } else if (corpo !== undefined) {
      dados = JSON.stringify(corpo);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(dados);
    }
    const req = http.request({ host: ENDERECO, port: portaAlvo ?? porta, path: caminho, method: metodo, headers }, (res) => {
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
 * Afirma as três coisas de uma vez: o status é 400, a classe é a esperada, e a
 * mensagem do titular sobreviveu.
 *
 * ⚠️ A terceira asserção não é decorativa. "Tudo 400 com corpo genérico"
 * consertaria o status e destruiria a mensagem — que é a metade que sempre
 * esteve certa, e que o ADR-0048 §1 existe para proteger.
 */
function ehDoCliente(r, tipo, oQue) {
  assert.equal(r.status, 400, `${oQue} respondeu ${r.status} — 500 aqui é erro de digitação virando incidente: ${r.texto}`);
  assert.equal(r.json?.tipo, tipo, `${oQue}: classe inesperada — ${r.texto}`);
  assert.ok(
    r.json?.erro && r.json.erro !== 'erro interno do servidor',
    `${oQue}: a mensagem do titular sumiu — ${r.texto}`,
  );
}

// ---------------------------------------------------------------------------
// 1. ⛔ AS CINCO CLASSES, uma a uma, pela pilha HTTP de verdade
// ---------------------------------------------------------------------------

test('ErroDeData: data em DD/MM/AAAA é 400, não 500', async () => {
  const r = await pedir({
    caminho: '/api/transacoes', metodo: 'POST', bearer: access,
    corpo: { conta_id: contaId, data: '19/08/2026', descricao: 'café', valor_centavos: -800 },
  });
  ehDoCliente(r, 'ErroDeData', 'data em formato brasileiro');
});

test('ErroDeData: 29/02 em ano NÃO bissexto é 400, não 500', async () => {
  const r = await pedir({
    caminho: '/api/transacoes', metodo: 'POST', bearer: access,
    corpo: { conta_id: contaId, data: '2026-02-29', descricao: 'café', valor_centavos: -800 },
  });
  ehDoCliente(r, 'ErroDeData', 'dia que não existe no calendário');
});

test('ErroDeData: mês 13 é 400, não 500', async () => {
  const r = await pedir({
    caminho: '/api/transacoes', metodo: 'POST', bearer: access,
    corpo: { conta_id: contaId, data: '2026-13-01', descricao: 'café', valor_centavos: -800 },
  });
  ehDoCliente(r, 'ErroDeData', 'mês 13');
});

/**
 * ✅ `ErroDeCsv`, `ErroDeOfx` e `ErroDePdf` VOLTARAM — pela porta nova.
 *
 * ## O que estava aqui antes, e por quê
 *
 * Os três casos originais alcançavam as classes por
 * `POST /api/importar/inspecionar` e `POST /api/importar/previa`, escrevendo um
 * arquivo torto no `dirImportar` do servidor. O ADR-0062 desligou as duas — elas
 * liam do disco, e não há disco entre requisições numa função Vercel —, e o que
 * ficou no lugar foi um **fio de tropeço**: um caso que afirmava o `501` e que
 * REPROVARIA no dia em que a importação voltasse.
 *
 * Ele reprovou, e este bloco é o conserto que ele cobrava.
 *
 * ## Como eles alcançam as classes agora
 *
 * Os bytes sobem por `POST /api/importar/upload` em `multipart/form-data` de
 * verdade, e a rota que interpreta recebe o **id**. ⚠️ São bytes REAIS subindo
 * pela pilha HTTP inteira — não uma chamada direta ao importador —, que é a
 * única forma de medir o que o `catch` de `rotas.mjs` faz com a exceção.
 *
 * ⛔ Cada fixture é o **mínimo** que dispara a classe, e o mínimo é deliberado:
 * um arquivo elaborado poderia falhar por outro motivo no meio do caminho, e o
 * caso passaria medindo a classe errada.
 */

/** Sobe um arquivo e devolve o `arquivo_id`. */
async function enviar(nome, conteudo, tipoDeclarado) {
  const { corpo, tipo } = montarMultipart({
    arquivos: [{ campo: 'arquivo', nome, tipo: tipoDeclarado, conteudo }],
  });
  const r = await pedir({
    caminho: '/api/importar/upload', metodo: 'POST', bearer: access, corpoCru: corpo, tipo,
  });
  assert.equal(r.status, 201, `o upload de "${nome}" falhou: ${r.texto}`);
  return r.json.arquivo_id;
}

test('ErroDeCsv: CSV sem conteúdo é 400, não 500', async () => {
  // Só espaço em branco: `lerCsv` levanta "arquivo vazio". ⚠️ Não pode ser
  // ZERO byte — o upload recusa antes, e o caso mediria o parser de multipart.
  const arquivoId = await enviar('vazio.csv', '   \n  \n', 'text/csv');
  const r = await pedir({
    caminho: '/api/importar/inspecionar', metodo: 'POST', bearer: access,
    corpo: { arquivo_id: arquivoId, delimitador: ';', tem_cabecalho: true },
  });
  ehDoCliente(r, 'ErroDeCsv', 'CSV sem linha nenhuma');
});

test('ErroDeCsv: CSV truncado no meio de uma aspa é 400, não 500', async () => {
  const arquivoId = await enviar('truncado.csv', 'data;desc;valor\n2026-01-02;"MERCADO', 'text/csv');
  const r = await pedir({
    caminho: '/api/importar/inspecionar', metodo: 'POST', bearer: access,
    corpo: { arquivo_id: arquivoId, delimitador: ';', tem_cabecalho: true },
  });
  ehDoCliente(r, 'ErroDeCsv', 'CSV que termina com aspas abertas');
});

test('ErroDeOfx: arquivo sem bloco <OFX> é 400, não 500', async () => {
  const arquivoId = await enviar('naoeofx.ofx', 'isto aqui nao e um extrato OFX de jeito nenhum', 'application/x-ofx');
  const r = await pedir({
    caminho: '/api/importar/previa', metodo: 'POST', bearer: access,
    corpo: { arquivo_id: arquivoId, conta_id: contaId, formato: 'ofx' },
  });
  ehDoCliente(r, 'ErroDeOfx', 'arquivo que não é OFX');
});

test('ErroDePdf: arquivo que não começa com %PDF- é 400, não 500', async () => {
  const arquivoId = await enviar('naoepdf.pdf', 'isto aqui nao e um PDF de fatura', 'application/pdf');
  const r = await pedir({
    caminho: '/api/importar/previa', metodo: 'POST', bearer: access,
    corpo: { arquivo_id: arquivoId, conta_id: contaId, formato: 'pdf_fatura' },
  });
  ehDoCliente(r, 'ErroDePdf', 'arquivo que não é PDF');
});

test('ErroDeMultipart: formulário sem fronteira é 400, e DIZ qual campo falta', async () => {
  /**
   * ⛔ A classe NOVA da Fase R, e ela precisa do mesmo tratamento das outras:
   * é do CLIENTE, porque fala do formulário que o cliente montou.
   *
   * ⚠️ Sem isto, `ErroDeMultipart` sairia como `500 erro interno do servidor`
   * para um formulário mal montado — e quem enviasse o arquivo veria o servidor
   * levar a culpa por um cabeçalho que o navegador dele não mandou.
   */
  const { corpo } = montarMultipart({
    arquivos: [{ campo: 'arquivo', nome: 'x.csv', tipo: 'text/csv', conteudo: 'a;b\n1;2' }],
  });
  const r = await pedir({
    caminho: '/api/importar/upload', metodo: 'POST', bearer: access,
    corpoCru: corpo, tipo: 'multipart/form-data',
  });
  ehDoCliente(r, 'ErroDeMultipart', 'multipart sem boundary');
  assert.equal(r.json.campo, 'boundary', `o campo que falta tem de ser nomeado: ${r.texto}`);
});

test('as classes de arquivo continuam classificadas como do CLIENTE', async () => {
  for (const nome of ['ErroDeCsv', 'ErroDeOfx', 'ErroDePdf', 'ErroDeMultipart']) {
    assert.ok(ERROS_DO_CLIENTE.has(nome), `${nome} saiu de ERROS_DO_CLIENTE`);
  }
});

/**
 * ⛔ `ErroMonetario` NÃO tem caso de HTTP aqui, e isto é uma declaração, não um
 * esquecimento.
 *
 * O relatório de QA a lista entre as cinco classes que respondiam 500, e ela
 * ESTÁ em `ERROS_DO_CLIENTE` — a correção a alcança. O que não existe hoje é
 * uma rota por onde ela ESCAPE: medido, os dois únicos chamadores de
 * `paraCentavos` fora de `money.mjs` capturam a exceção linha a linha
 * (`csv.mjs` manda para `meta.rejeitadas`, `pdf-fatura.mjs` pula a linha), e
 * `transacoes` valida por `ehCentavosValidos`, que devolve `ErroDeDominio`.
 *
 * Fabricar uma rota para exercitá-la mediria a fixture, não o produto
 * (armadilha 19). A classificação dela é medida onde é verdadeira: no caso de
 * denominador afirmado de `vazamento-erro.test.mjs`, que passa as ONZE classes
 * do cliente por `statusDoErro` — `ErroMonetario` inclusive.
 */
test('ErroDeDominio: mês `2026-13` num orçamento é 400, e o corpo é legível', async () => {
  // ⚠️ PUT, e não POST: `/api/orcamentos` é `GET`/`PUT`. A primeira versão usava
  // POST e levava 405 — o caso "passava perto" e não media o corpo de erro.
  const r = await pedir({
    caminho: '/api/orcamentos', metodo: 'PUT', bearer: access,
    corpo: { categoria_id: 1, mes: '2026-13', valor_centavos: 50000 },
  });
  assert.equal(r.status, 400, `mês inválido respondeu ${r.status}: ${r.texto}`);
  assert.ok(r.json?.erro && r.json.erro !== 'erro interno do servidor', r.texto);
});

// ---------------------------------------------------------------------------
// 2. ⛔ O RECÍPROCO — a correção simétrica também é defeito
// ---------------------------------------------------------------------------

/**
 * Trocar `e.status ?? 500` por "sempre 400" consertaria os oito casos acima e
 * criaria o defeito oposto: falha de infraestrutura carimbada como erro de
 * digitação, sumindo do painel pelo lado que importa mais.
 *
 * Este caso e os de cima só ficam verdes juntos com a classificação EXPLÍCITA
 * por `ERROS_DO_CLIENTE`, que é o ponto do ADR-0058 §4.
 */
test('RECÍPROCO: um erro do OPERADOR continua 500 e continua genérico', async () => {
  /**
   * ⛔ O MECANISMO MUDOU, e a mudança é medição.
   *
   * Ele quebrava o diretório de backups e chamava `POST /api/exportar`: o `fs`
   * lançava com o caminho absoluto dentro. Hoje `POST /api/exportar` devolve a
   * exportação no CORPO e não escreve arquivo nenhum — medido na Fase Q, com
   * TODOS os diretórios do volume virados arquivo, nenhuma das 12 rotas que
   * alcançam `fs` falha por causa de disco.
   *
   * A falha de infraestrutura que sobrou é a que importa mais: **o schema do
   * assinante sumiu debaixo do app**. Ela é do OPERADOR, ela carrega o nome do
   * schema na mensagem do Postgres, e é exatamente o que acontece quando uma
   * exclusão é interrompida no meio.
   *
   * ⚠️ Num servidor à parte, com um schema descartável: derrubar o schema desta
   * suíte levaria embora os casos seguintes.
   */
  const efemero = await prepararDeTeste();
  const outro = criarServidor(efemero, { hosts: [HOST], segredoProvisionamento: SEGREDO_PROV });
  const portaEfemera = await escutar(outro.servidor, 0);
  outro.ctx.porta = portaEfemera;
  try {
    const reg = await pedir({
      porta: portaEfemera, caminho: '/api/auth/registrar', metodo: 'POST',
      corpo: { email: EMAIL, senha: SENHA, nome: 'Dono' },
    });
    const token = reg.json.access;

    // O schema vai embora debaixo do servidor que ainda o tem em mão.
    await dropSchema(efemero.db.__slug);

    const r = await pedir({ porta: portaEfemera, caminho: '/api/contas', bearer: token });
    assert.ok(r.status >= 500, `erro de infraestrutura saiu como ${r.status} — ele sumiu do painel: ${r.texto}`);
    // ⚠️ `erro interno` e não `erro interno do servidor`: quando a falha
    // acontece ANTES do `catch` de rota — na resolução do banco —, quem responde
    // é a borda de `rotas.mjs`, com um corpo ainda mais curto. As duas formas
    // são genéricas, que é o que importa aqui.
    assert.match(r.json?.erro ?? '', /^erro interno/, `a mensagem do operador vazou: ${r.texto}`);
    assert.ok(!r.texto.includes(efemero.schema), `o corpo carrega o nome do schema: ${r.texto}`);
  } finally {
    efemero.db.__slug = null; // já derrubado à mão
    await fecharTudo(outro.servidor, efemero.db);
    await fecharBanco(efemero.db);
  }
});

test('RECÍPROCO: o caminho FELIZ da mesma rota continua 201 — a fixture mede o que diz medir', async () => {
  // Armadilha 19: sem isto, os casos acima passariam igual se o servidor
  // estivesse respondendo 400 para tudo.
  const r = await pedir({
    caminho: '/api/transacoes', metodo: 'POST', bearer: access,
    corpo: { conta_id: contaId, data: '2026-08-19', descricao: 'café', valor_centavos: -800 },
  });
  assert.equal(r.status, 201, r.texto);
});

// ---------------------------------------------------------------------------
// 3. ⛔ O 413 QUE O CLIENTE NUNCA VIA (ADR-0059 §4)
// ---------------------------------------------------------------------------

/**
 * O status é do CLIENTE, e o cliente é quem tem de recebê-lo.
 *
 * `lerCorpoCru` chamava `req.destroy()` ANTES do `reject`. O servidor calculava
 * o 413 certo, registrava no log — e a socket já estava morta quando a resposta
 * ia ser escrita. O outro lado recebia `ECONNRESET`: um erro de tamanho, que
 * tem conserto óbvio ("mande menos"), chegando como falha de rede, que não tem
 * conserto nenhum.
 *
 * ⚠️ Este caso mede o que SAI PELA SOCKET, e é a única forma de medir este
 * defeito: `statusDoErro` já devolvia 413 antes da correção, e um teste da
 * função ficaria verde sobre um cliente que nunca recebeu nada.
 */
test('413: corpo acima do limite responde 413 ao CLIENTE, em vez de ECONNRESET', async () => {
  let r;
  try {
    r = await pedir({
      caminho: '/api/transacoes', metodo: 'POST', bearer: access,
      corpo: { conta_id: contaId, data: '2026-08-19', valor_centavos: -800, descricao: 'x'.repeat(33 * 1024 * 1024) },
    });
  } catch (e) {
    assert.fail(`o cliente recebeu ${e.code ?? e.message} em vez de uma resposta HTTP — a socket morreu antes do 413`);
  }
  assert.equal(r.status, 413, `veio ${r.status}: ${r.texto}`);
  assert.ok(r.json?.erro, `o corpo do 413 não diz nada ao titular: ${r.texto}`);
  assert.ok(
    !r.texto.includes('erro interno do servidor'),
    `413 saiu com corpo de 500: ${r.texto}`,
  );
});

/**
 * ⛔ O MESMO 413, mas com a corrida ESCANCARADA (M-BL-02).
 *
 * O caso acima era INTERMITENTE: 1 falha em 3 rodadas completas, 0 em 6
 * isoladas. A leitura registrada no backlog era "o servidor às vezes perde a
 * corrida sob carga", e ela estava certa — mas incompleta, porque não dizia
 * QUAL corrida.
 *
 * A corrida é esta: quando o corpo estoura, o servidor responde 413 e fecha a
 * conexão (`Connection: close`) **enquanto o cliente ainda está escrevendo**.
 * O que sobra no buffer de envio do cliente chega numa socket que o servidor
 * já fechou, o sistema operacional responde RST, e o `ECONNRESET` do lado do
 * cliente chega ANTES de ele ter lido a resposta. O 413 foi escrito, saiu pelo
 * fio, e morreu no caminho.
 *
 * Isolado, o cliente escreve os 33 MB num sopro e já está lendo quando o
 * servidor responde — por isso 6 rodadas limpas. Sob carga, o cliente demora,
 * e a janela abre.
 *
 * ⚠️ Este caso NÃO depende de carga: ele escreve o corpo em pedaços, com pausa
 * entre eles, de forma que o estouro acontece com megabytes ainda por enviar.
 * A janela que a carga abria por acidente, ele abre por desenho — e o defeito
 * passa de "1 em 3" para "toda vez".
 */
test('413 — o cliente que ainda está ESCREVENDO recebe o 413, não um RST', async () => {
  const PEDACO = 1024 * 1024;
  // 40 MB no total, contra um limite de 32 MB: o estouro cai no 33º pedaço, e
  // sobram 7 pedaços — dezenas de milissegundos — de cliente ainda escrevendo.
  const PEDACOS = 40;
  const enchimento = Buffer.alloc(PEDACO, 0x78); // 'x'

  const resposta = await new Promise((resolve, reject) => {
    const req = http.request({
      host: ENDERECO, port: porta, path: '/api/transacoes', method: 'POST',
      headers: {
        Host: HOST,
        Origin: `https://${HOST}`,
        Authorization: `Bearer ${access}`,
        'Content-Type': 'application/json',
        'Content-Length': PEDACO * PEDACOS,
      },
    }, (res) => {
      let texto = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { texto += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(texto); } catch { /* não-JSON */ }
        resolve({ status: res.statusCode, json, texto });
      });
    });

    req.on('error', (e) => reject(new Error(`o cliente recebeu ${e.code ?? e.message} em vez de uma resposta HTTP`)));

    let enviados = 0;
    const proximo = () => {
      if (enviados >= PEDACOS) { req.end(); return; }
      enviados += 1;
      req.write(enchimento, () => setTimeout(proximo, 5));
    };
    proximo();
  });

  assert.equal(resposta.status, 413, `veio ${resposta.status}: ${resposta.texto}`);
  assert.ok(resposta.json?.erro, `o corpo do 413 não diz nada ao titular: ${resposta.texto}`);
});

/**
 * ⛔ E o RECÍPROCO da correção, que é o que impede o conserto errado.
 *
 * A forma preguiçosa de fazer o caso acima passar é drenar o corpo inteiro
 * antes de responder, sem teto nenhum: aí o 413 sempre chega bonito — e o
 * servidor passa a aceitar upload infinito de qualquer um, que é exatamente o
 * que o limite existia para impedir. O limite viraria uma sugestão.
 *
 * Este caso afirma que a drenagem tem TETO: um corpo absurdamente maior que o
 * limite não é drenado até o fim, e a conexão morre — o `ECONNRESET` que era o
 * defeito no caso de cima é o comportamento CORRETO aqui. E, corrido ou não, o
 * que nunca pode acontecer é a transação entrar.
 */
test('413 — RECÍPROCO: corpo absurdo NÃO é drenado até o fim, e nunca vira transação', async () => {
  const antes = (await preparado.db.um('select count(*) as n from transacoes')).n;

  const PEDACO = 1024 * 1024;
  const resultado = await new Promise((resolve) => {
    const req = http.request({
      host: ENDERECO, port: porta, path: '/api/transacoes', method: 'POST',
      headers: {
        Host: HOST,
        Origin: `https://${HOST}`,
        Authorization: `Bearer ${access}`,
        'Content-Type': 'application/json',
        'Content-Length': PEDACO * 400, // 400 MB prometidos, e nunca entregues
      },
    }, (res) => {
      res.resume();
      res.on('end', () => resolve({ tipo: 'resposta', status: res.statusCode }));
    });
    req.on('error', (e) => resolve({ tipo: 'socket', code: e.code }));

    const enchimento = Buffer.alloc(PEDACO, 0x78);
    let enviados = 0;
    const proximo = () => {
      if (enviados >= 400) { req.end(); return; }
      enviados += 1;
      req.write(enchimento, () => setTimeout(proximo, 5));
    };
    proximo();
  });

  // As DUAS saídas são aceitáveis: um 413 (o servidor ainda estava dentro do
  // teto de drenagem) ou a socket derrubada (passou do teto). O que não é
  // aceitável é 2xx — e nenhuma das duas pode ter gravado nada.
  assert.ok(
    (resultado.tipo === 'resposta' && resultado.status === 413) || resultado.tipo === 'socket',
    `corpo de 400 MB terminou em ${JSON.stringify(resultado)}`,
  );

  const depois = (await preparado.db.um('select count(*) as n from transacoes')).n;
  assert.equal(depois, antes, 'um corpo acima do limite gravou transação');
});


test('413 — RECÍPROCO: a requisição do tamanho normal continua entrando na MESMA rota', async () => {
  // Sem isto, "destruir tudo" ou "413 para todo POST" ficaria verde acima.
  // Armadilha 19, na rota que o caso de cima estressa.
  const r = await pedir({
    caminho: '/api/transacoes', metodo: 'POST', bearer: access,
    corpo: { conta_id: contaId, data: '2026-08-19', descricao: 'pão', valor_centavos: -600 },
  });
  assert.equal(r.status, 201, r.texto);
});
