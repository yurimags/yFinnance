/**
 * O parser de `multipart/form-data`, escrito à mão — Fase R, passo R.3.2.
 *
 * ⛔ POR QUE ESCREVER UM, em vez de instalar `busboy` ou `formidable`.
 *
 * A **regra 8** deste produto é uma dependência de NPM, exatamente `pg`. Uma
 * segunda exige um ADR escrito e commitado ANTES da linha de código que a usa.
 * O que este app precisa de multipart é uma fatia estreita — **um** arquivo,
 * poucos campos de texto, corpo já inteiro na memória e limitado a 10 MiB pelo
 * `lerCorpoCru` da camada de rotas —, e essa fatia cabe em ~150 linhas.
 *
 * ⚠️ Uma biblioteca de multipart de propósito geral é código que roda ANTES de
 * qualquer autenticação, sobre bytes que um estranho escolheu. Trocar 150 linhas
 * auditáveis por milhares que ninguém neste repositório leu não é uma economia
 * de trabalho; é uma troca de superfície de ataque por conveniência.
 *
 * ## ⛔ ESTE ARQUIVO FOI ESCRITO ANTES DO PARSER
 *
 * E a ordem não é cerimônia. Os casos que importam aqui não são o feliz — é o
 * corpo sem fronteira, o nome de arquivo com `../`, o segundo arquivo onde cabe
 * um. Escrever o parser primeiro produziria um parser que passa nos casos que o
 * autor lembrou de imaginar enquanto o escrevia.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { analisarMultipart, ErroDeMultipart, TETO_ARQUIVO } from '../src/http/multipart.mjs';

const FRONTEIRA = '----financasTeste9d8f7a6b';
const TIPO = `multipart/form-data; boundary=${FRONTEIRA}`;

/**
 * Monta um corpo multipart de verdade, byte a byte.
 *
 * ⚠️ `\r\n` e não `\n`: a RFC 7578 manda CRLF, e um parser que aceite só `\n`
 * passa em teste escrito com template literal e falha com navegador de verdade.
 * Montar aqui com CRLF explícito é o que impede o teste de ser mais frouxo que
 * a realidade.
 */
function montar(partes, { fronteira = FRONTEIRA, fecharFinal = true } = {}) {
  const pedacos = [];
  for (const p of partes) {
    let cabecalho = `--${fronteira}\r\nContent-Disposition: form-data; name="${p.campo}"`;
    if (p.nome !== undefined) cabecalho += `; filename="${p.nome}"`;
    cabecalho += '\r\n';
    if (p.tipo) cabecalho += `Content-Type: ${p.tipo}\r\n`;
    cabecalho += '\r\n';
    pedacos.push(Buffer.from(cabecalho, 'utf8'));
    pedacos.push(Buffer.isBuffer(p.conteudo) ? p.conteudo : Buffer.from(String(p.conteudo), 'utf8'));
    pedacos.push(Buffer.from('\r\n', 'utf8'));
  }
  if (fecharFinal) pedacos.push(Buffer.from(`--${fronteira}--\r\n`, 'utf8'));
  return Buffer.concat(pedacos);
}

/**
 * Devolve o `ErroDeMultipart` que `fn()` levantou.
 *
 * ⛔ `assert.throws` DEVOLVE `undefined`. Ele AFIRMA que houve lançamento, não
 * entrega o erro lançado — e um caso que o usasse como se entregasse
 * e depois lesse `e.status` quebraria com
 * `Cannot read properties of undefined`: uma falha do TESTE vestida de falha do
 * código, que é o pior tipo de vermelho porque manda procurar no lugar errado.
 *
 * ⚠️ É o mesmo defeito do achado C-9 (`tests/auth.test.mjs`) na forma síncrona.
 * Lá o `try/catch` não pegava porque a função era async; aqui a função é
 * síncrona e quem não entrega é o próprio `assert.throws`.
 */
function capturar(fn) {
  try {
    fn();
  } catch (e) {
    assert.ok(
      e instanceof ErroDeMultipart,
      `esperava ErroDeMultipart, veio ${e?.name}: ${e?.message}`,
    );
    return e;
  }
  return assert.fail('esperava ErroDeMultipart, e nada foi lançado');
}

const umArquivo = (extra = {}) => montar([
  { campo: 'arquivo', nome: 'extrato.ofx', tipo: 'application/x-ofx', conteudo: 'OFXHEADER:100', ...extra },
]);

// ---------------------------------------------------------------------------
// 1. O caminho feliz, e o que ele tem de preservar
// ---------------------------------------------------------------------------

test('MULTIPART: um arquivo e um campo de texto', () => {
  const corpo = montar([
    { campo: 'conta_id', conteudo: '7' },
    { campo: 'arquivo', nome: 'extrato.ofx', tipo: 'application/x-ofx', conteudo: 'OFXHEADER:100' },
  ]);
  const r = analisarMultipart(corpo, TIPO);

  assert.equal(r.arquivos.length, 1);
  assert.equal(r.arquivos[0].campo, 'arquivo');
  assert.equal(r.arquivos[0].nome, 'extrato.ofx');
  assert.equal(r.arquivos[0].tipo, 'application/x-ofx');
  assert.equal(r.arquivos[0].conteudo.toString('utf8'), 'OFXHEADER:100');
  assert.equal(r.campos.conta_id, '7');
});

test('MULTIPART: bytes binários atravessam INTACTOS', () => {
  /**
   * ⛔ O caso que pega um parser escrito sobre `String`. Um PDF de fatura tem
   * `0x00`, `0xFF` e sequências que não são UTF-8 válido; converter para string
   * e voltar substitui cada uma por `U+FFFD`, e o arquivo chega corrompido no
   * banco — com o tamanho certo e o conteúdo errado.
   */
  const binario = Buffer.from([0x00, 0xff, 0xfe, 0x0d, 0x0a, 0x25, 0x50, 0x44, 0x46, 0x00, 0x80]);
  const r = analisarMultipart(umArquivo({ nome: 'fatura.pdf', tipo: 'application/pdf', conteudo: binario }), TIPO);

  assert.deepEqual([...r.arquivos[0].conteudo], [...binario]);
  assert.equal(r.arquivos[0].conteudo.length, binario.length);
});

test('MULTIPART: CRLF DENTRO do conteúdo não corta a parte', () => {
  // Um CSV tem uma quebra de linha por lançamento. Um parser que procure o
  // próximo `\r\n` em vez da próxima FRONTEIRA devolve só a primeira linha.
  const csv = 'data;descricao;valor\r\n2026-01-02;Padaria;-12,50\r\n2026-01-03;Posto;-200,00';
  const r = analisarMultipart(umArquivo({ nome: 'extrato.csv', tipo: 'text/csv', conteudo: csv }), TIPO);

  assert.equal(r.arquivos[0].conteudo.toString('utf8'), csv);
});

test('MULTIPART: a fronteira aceita aspas, como a RFC permite', () => {
  const r = analisarMultipart(umArquivo(), `multipart/form-data; boundary="${FRONTEIRA}"`);
  assert.equal(r.arquivos[0].nome, 'extrato.ofx');
});

test('MULTIPART: arquivo sem `Content-Type` declarado não quebra', () => {
  const r = analisarMultipart(umArquivo({ tipo: null }), TIPO);
  assert.equal(r.arquivos[0].tipo, '');
});

// ---------------------------------------------------------------------------
// 2. ⛔ O nome do arquivo NUNCA vira caminho
// ---------------------------------------------------------------------------

/**
 * ⛔ Este bloco é o mais importante do arquivo.
 *
 * O nome vem do cliente. Ele existe para aparecer numa tela e para virar
 * `lotes_importacao.arquivo` — é DADO, e não endereço. Não há disco neste app,
 * então hoje um `../` não alcançaria nada; a barreira fica porque "hoje não há
 * disco" é uma propriedade da hospedagem, e não uma decisão que este parser
 * possa assumir para sempre.
 *
 * ⚠️ A escolha é SANEAR para o último segmento, e não recusar: navegador antigo
 * manda o caminho inteiro (`C:\Users\alguem\extrato.ofx`), e recusar isso seria
 * recusar um upload legítimo por um detalhe do cliente.
 */
test('CAMINHO: `../` é descascado até o último segmento', () => {
  for (const [entrada, esperado] of [
    ['../../etc/passwd', 'passwd'],
    ['../extrato.ofx', 'extrato.ofx'],
    ['/etc/shadow', 'shadow'],
    ['pasta/sub/extrato.ofx', 'extrato.ofx'],
    ['C:\\Users\\alguem\\extrato.ofx', 'extrato.ofx'],
    ['\\\\servidor\\share\\extrato.ofx', 'extrato.ofx'],
  ]) {
    const r = analisarMultipart(umArquivo({ nome: entrada }), TIPO);
    assert.equal(r.arquivos[0].nome, esperado, `"${entrada}" devia virar "${esperado}"`);
    assert.ok(!r.arquivos[0].nome.includes('/'), 'sobrou barra no nome');
    assert.ok(!r.arquivos[0].nome.includes('\\'), 'sobrou contrabarra no nome');
    assert.ok(!r.arquivos[0].nome.includes('..'), 'sobrou `..` no nome');
  }
});

test('CAMINHO: byte nulo e caracteres de controle saem do nome', () => {
  /**
   * O byte nulo é o truque clássico contra código em C: `extrato.ofx\0.exe`
   * é lido como `extrato.ofx` por um lado e como outra coisa pelo outro.
   * Nada neste app é C, e ele sai mesmo assim — um nome com `\0` só chega aqui
   * por má-fé, e guardar má-fé no banco é guardar um problema para depois.
   */
  const r = analisarMultipart(umArquivo({ nome: 'extrato\u0000.ofx\u0007\u001b' }), TIPO);
  assert.equal(r.arquivos[0].nome, 'extrato.ofx');
  assert.ok(!r.arquivos[0].nome.includes('\u0000'));
});

test('CAMINHO: nome que sobra VAZIO depois do saneamento é 400', () => {
  // `..` sozinho, ou só barras: não sobra nome nenhum, e inventar um
  // ("arquivo.dat") esconderia do dono que o cliente mandou lixo.
  for (const nome of ['..', '../..', '/', '\\', '   ', '\u0000']) {
    const e = capturar(() => analisarMultipart(umArquivo({ nome }), TIPO));
    assert.equal(e.status, 400);
    assert.match(e.message, /nome/i);
  }
});

test('CAMINHO: nome absurdamente longo é recusado, não truncado', () => {
  // A coluna aceita 255. Truncar aqui faria dois arquivos diferentes virarem o
  // mesmo nome sem ninguém avisar; recusar devolve a decisão a quem enviou.
  const e = capturar(() => analisarMultipart(umArquivo({ nome: `${'a'.repeat(300)}.ofx` }), TIPO));
  assert.equal(e.status, 400);
});

// ---------------------------------------------------------------------------
// 3. Corpo malformado: 400 com o campo nomeado, nunca 500
// ---------------------------------------------------------------------------

test('MALFORMADO: `Content-Type` sem fronteira é 400, e DIZ qual falta', () => {
  const e = capturar(() => analisarMultipart(umArquivo(), 'multipart/form-data'));
  assert.equal(e.status, 400);
  assert.equal(e.campo, 'boundary');
  assert.match(e.message, /boundary/i);
});

test('MALFORMADO: `Content-Type` que não é multipart é 400', () => {
  for (const tipo of ['application/json', '', 'text/plain; charset=utf-8', 'multipart/mixed; boundary=x']) {
    const e = capturar(() => analisarMultipart(umArquivo(), tipo));
    assert.equal(e.status, 400);
  }
});

test('MALFORMADO: corpo sem a fronteira de fechamento é 400', () => {
  /**
   * ⛔ Um upload cortado no meio — conexão que caiu — chega exatamente assim.
   * Aceitá-lo gravaria no banco um extrato TRUNCADO, com hash próprio e cara de
   * arquivo válido, e o titular veria lançamentos faltando sem nenhum erro em
   * lugar nenhum. É a pior forma de falhar: em silêncio e com dado errado.
   */
  const e = capturar(() => analisarMultipart(montar([{ campo: 'arquivo', nome: 'x.ofx', conteudo: 'abc' }], { fecharFinal: false }), TIPO));
  assert.equal(e.status, 400);
  assert.match(e.message, /fechamento|incompleto|truncad/i);
});

test('MALFORMADO: corpo vazio é 400, e não 500', () => {
  const e = capturar(() => analisarMultipart(Buffer.alloc(0), TIPO));
  assert.equal(e.status, 400);
});

test('MALFORMADO: parte sem `Content-Disposition` é 400', () => {
  const corpo = Buffer.from(
    `--${FRONTEIRA}\r\nContent-Type: text/plain\r\n\r\nsem disposition\r\n--${FRONTEIRA}--\r\n`,
    'utf8',
  );
  const e = capturar(() => analisarMultipart(corpo, TIPO));
  assert.equal(e.status, 400);
});

// ---------------------------------------------------------------------------
// 4. Quantidade: zero é 400, dois onde cabe um é recusa EXPLÍCITA
// ---------------------------------------------------------------------------

test('QUANTIDADE: nenhum arquivo é 400 — nunca 500, nunca sucesso vazio', () => {
  const e = capturar(() => analisarMultipart(montar([{ campo: 'conta_id', conteudo: '7' }]), TIPO));
  assert.equal(e.status, 400);
  assert.match(e.message, /nenhum arquivo/i);
});

test('QUANTIDADE: dois arquivos onde cabe um é recusa EXPLÍCITA', () => {
  /**
   * ⚠️ A alternativa cômoda seria pegar o primeiro e ignorar o resto. Ela é a
   * errada: quem mandou dois arquivos acha que importou dois, e o segundo
   * simplesmente não existiria — sem erro, sem aviso, sem nada na tela.
   */
  const corpo = montar([
    { campo: 'arquivo', nome: 'janeiro.ofx', conteudo: 'A' },
    { campo: 'arquivo', nome: 'fevereiro.ofx', conteudo: 'B' },
  ]);
  const e = capturar(() => analisarMultipart(corpo, TIPO));
  assert.equal(e.status, 400);
  assert.match(e.message, /um arquivo por vez|apenas um|2 arquivos/i);
});

test('QUANTIDADE: `maxArquivos` maior deixa passar mais de um', () => {
  const corpo = montar([
    { campo: 'arquivo', nome: 'janeiro.ofx', conteudo: 'A' },
    { campo: 'arquivo', nome: 'fevereiro.ofx', conteudo: 'B' },
  ]);
  const r = analisarMultipart(corpo, TIPO, { maxArquivos: 2 });
  assert.deepEqual(r.arquivos.map((a) => a.nome), ['janeiro.ofx', 'fevereiro.ofx']);
});

test('QUANTIDADE: arquivo VAZIO é 400', () => {
  // Zero byte não é extrato. E o CHECK do banco (`bytes > 0`) recusaria de
  // qualquer jeito — melhor 400 com motivo do que 500 vindo do Postgres.
  const e = capturar(() => analisarMultipart(umArquivo({ conteudo: '' }), TIPO));
  assert.equal(e.status, 400);
  assert.match(e.message, /vazio/i);
});

// ---------------------------------------------------------------------------
// 5. Tamanho: 413, e o teto é o mesmo do banco
// ---------------------------------------------------------------------------

test('TAMANHO: arquivo acima do teto é 413', () => {
  const grande = Buffer.alloc(TETO_ARQUIVO + 1, 0x41);
  const e = capturar(() => analisarMultipart(umArquivo({ conteudo: grande }), TIPO));
  assert.equal(e.status, 413);
});

test('TAMANHO: exatamente no teto PASSA — o limite é inclusivo', () => {
  /**
   * ⚠️ Um teste de limite que só mede o lado de fora não distingue `>` de `>=`.
   * O valor exato tem de passar, porque é ele que o `CHECK` do banco aceita
   * (`bytes <= 10485760`): um parser mais rígido que o banco recusaria um
   * arquivo que o schema guardaria sem reclamar.
   */
  const noTeto = Buffer.alloc(TETO_ARQUIVO, 0x41);
  const r = analisarMultipart(umArquivo({ conteudo: noTeto }), TIPO);
  assert.equal(r.arquivos[0].conteudo.length, TETO_ARQUIVO);
});

test('TAMANHO: o teto do parser é o MESMO do CHECK da migration', () => {
  // Dois tetos para a mesma coisa é como o segundo envelhece calado: o parser
  // aceitaria e o banco recusaria com 500, ou o contrário.
  assert.equal(TETO_ARQUIVO, 10 * 1024 * 1024);
});

test('TAMANHO: soma dos campos de texto também tem teto', () => {
  // Sem isto, um corpo de 10 MiB de campos de texto (nenhum arquivo) passaria
  // pelo teto por arquivo sem esbarrar em nada.
  const e = capturar(() => analisarMultipart(montar([
      { campo: 'observacao', conteudo: 'x'.repeat(200 * 1024) },
      { campo: 'arquivo', nome: 'x.ofx', conteudo: 'A' },
    ]), TIPO));
  assert.equal(e.status, 413);
});
