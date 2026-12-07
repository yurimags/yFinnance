/**
 * Fase 2 — OFX, CSV, deduplicação, pré-visualização, lote e reversão.
 *
 * Todas as fixtures são SINTÉTICAS (restrição 2.8). Nenhum valor, descrição
 * ou identificador vem de extrato real.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoMigrado, fecharBanco, contaCorrente, cartao, lancar } from './ajuda.mjs';
import { lerOfx, dataOfx, valorOfx, decodificar, ErroDeOfx } from '../src/importadores/ofx.mjs';
import { lerCsv, analisar, detectarDelimitador, lerData, dataAmbigua, proporMapeamento, aplicar, lerParcela } from '../src/importadores/csv.mjs';
import { hashDedupe, normalizarDescricao, semelhanca } from '../src/importadores/dedupe.mjs';
import * as importacao from '../src/dominio/importacao.mjs';
import * as transacoes from '../src/dominio/transacoes.mjs';
import { paraCentavos } from '../src/core/money.mjs';

// ---------------------------------------------------------------------------
// Fixtures sintéticas
// ---------------------------------------------------------------------------

test('OFX conserva a parcela descrita em NAME/MEMO na deduplicação entre formatos', () => {
  for (const descricao of ['Oficina sintética 1/3', 'Oficina sintética Parcela 2 de 3']) {
    const numero = descricao.includes('1/3') ? 1 : 2;
    const r = lerOfx(`<OFX><CCSTMTRS><CURDEF>BRL<BANKTRANLIST><STMTTRN>`
      + `<DTPOSTED>20261202<TRNAMT>-10.60<FITID>SYN-P${numero}<NAME>Oficina sintética<MEMO>${descricao}`
      + '</STMTTRN></BANKTRANLIST></CCSTMTRS></OFX>');
    assert.equal(r.movimentos[0].parcela_numero, numero);
    assert.equal(r.movimentos[0].parcela_total, 3);
    assert.equal(r.lancamentos[0].parcela_numero, numero);
    assert.equal(r.lancamentos[0].parcela_total, 3);
  }
});

const OFX_SGML = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:USASCII
CHARSET:1252

<OFX>
<BANKMSGSRSV1><STMTTRNRS><STMTRS>
<CURDEF>BRL
<BANKACCTFROM><BANKID>0000<ACCTID>12345-6<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST>
<DTSTART>20260801<DTEND>20260831
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260803120000[-3:BRT]<TRNAMT>-89.90<FITID>SINT0001<MEMO>MERCADO SINTETICO LTDA</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260805<TRNAMT>5000.00<FITID>SINT0002<MEMO>DEPOSITO SALARIO<NAME>EMPRESA FICTICIA</STMTTRN>
<STMTTRN><TRNTYPE>PIX<DTPOSTED>20260810<TRNAMT>-150.55<FITID>SINT0003<MEMO>PIX ENVIADO</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260812<TRNAMT>-12.00<FITID>SINT0004<MEMO>CAFE DA ESQUINA</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL><BALAMT>4747.55<DTASOF>20260831</LEDGERBAL>
</STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`;

const OFX_XML = `<?xml version="1.0" encoding="UTF-8"?>
<?OFX OFXHEADER="200" VERSION="211"?>
<OFX>
  <BANKMSGSRSV1><STMTTRNRS><STMTRS>
    <CURDEF>BRL</CURDEF>
    <BANKTRANLIST>
      <STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20260901</DTPOSTED><TRNAMT>-42.10</TRNAMT><FITID>XML0001</FITID><MEMO>PADARIA S&amp;A</MEMO></STMTTRN>
      <STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20260902</DTPOSTED><TRNAMT>100.00</TRNAMT><FITID>XML0002</FITID><MEMO>ESTORNO</MEMO></STMTTRN>
    </BANKTRANLIST>
  </STMTRS></STMTTRNRS></BANKMSGSRSV1>
</OFX>`;

const CSV_EXTRATO = `Data,Descrição,Valor
03/08/2026,"MERCADO SINTETICO LTDA",-89.90
05/08/2026,"DEPOSITO SALARIO",5000.00
10/08/2026,"PIX ENVIADO - JOAO",-150.55
`;

const CSV_PT_BR = `Data;Histórico;Valor (R$)
03/08/2026;MERCADO SINTETICO;-89,90
05/08/2026;SALARIO;5.000,00
10/08/2026;PIX ENVIADO;-150,55
`;

const CSV_FATURA = `date,title,amount
2026-08-03,MERCADO SINTETICO,89.90
2026-08-07,LOJA ONLINE 2/6,120.00
2026-08-15,ESTORNO COMPRA,-45.00
`;

const CSV_ENTRADA_SAIDA = `Data;Descricao;Entrada;Saida
03/08/2026;MERCADO;;89,90
05/08/2026;SALARIO;5000,00;
`;

// ===========================================================================
// OFX
// ===========================================================================

test('OFX SGML: lê os 4 lançamentos com sinal, data e FITID', () => {
  const r = lerOfx(OFX_SGML);
  assert.equal(r.dialeto, 'sgml');
  assert.equal(r.lancamentos.length, 4);

  const [a, b, c] = r.lancamentos;
  assert.equal(a.data, '2026-08-03');
  assert.equal(a.valor_centavos, -8990);
  assert.equal(a.fitid, 'SINT0001');
  assert.equal(a.descricao_original, 'MERCADO SINTETICO LTDA');
  assert.equal(a.metodo, 'debito');

  assert.equal(b.valor_centavos, 500000);
  assert.equal(b.descricao_original, 'EMPRESA FICTICIA — DEPOSITO SALARIO', 'NAME e MEMO diferentes são juntados');
  assert.equal(b.contraparte, 'EMPRESA FICTICIA');

  assert.equal(c.valor_centavos, -15055);
  assert.equal(r.conta.numero, '12345-6');
  assert.equal(r.saldo.valor_centavos, 474755);
  assert.deepEqual(r.periodo, { inicio: '2026-08-03', fim: '2026-08-12' });
});

test('OFX XML: mesmo parser, e entidade XML é decodificada', () => {
  const r = lerOfx(OFX_XML);
  assert.equal(r.dialeto, 'xml');
  assert.equal(r.lancamentos.length, 2);
  assert.equal(r.lancamentos[0].descricao_original, 'PADARIA S&A', '&amp; tem de virar &');
  assert.equal(r.lancamentos[0].valor_centavos, -4210);
  assert.equal(r.lancamentos[1].valor_centavos, 10000);
});

test('OFX: DTPOSTED com fuso NÃO desloca o dia (regra 6.8)', () => {
  // 20260803 às 00:30 com [-3:BRT] — converter o instante mudaria o dia.
  assert.equal(dataOfx('20260803003000[-3:BRT]'), '2026-08-03');
  assert.equal(dataOfx('20260803233000[-3:BRT]'), '2026-08-03');
  assert.equal(dataOfx('20260101'), '2026-01-01');
  assert.equal(dataOfx('20261231235959.000[-3:BRT]'), '2026-12-31');
  assert.equal(dataOfx('lixo'), null);
  assert.equal(dataOfx(''), null);
});

test('OFX: TRNAMT vira centavos sem passar por float', () => {
  assert.equal(valorOfx('-89.90'), -8990);
  assert.equal(valorOfx('8.15'), 815, 'o caso que 8.15*100 quebra em float');
  assert.equal(valorOfx('5000.00'), 500000);
  assert.equal(valorOfx('100'), 10000);
  assert.equal(valorOfx('-0.01'), -1);
  assert.equal(valorOfx('+12.34'), 1234);
  assert.equal(valorOfx('12,34'), 1234, 'emissor fora do padrão usando vírgula');
  assert.equal(valorOfx('10.500'), 1050, 'terceira casa zero é aceita');
  assert.throws(() => valorOfx('10.505'), ErroDeOfx, 'centavo significativo perdido tem de abortar');
  assert.throws(() => valorOfx(''), ErroDeOfx);
  assert.throws(() => valorOfx(null), ErroDeOfx);
});

test('OFX: encoding latino é detectado mesmo declarado errado', () => {
  const latino = Buffer.from('OFXHEADER:100\nCHARSET:1252\n\n<OFX><STMTTRN><DTPOSTED>20260101<TRNAMT>-1.00<MEMO>PADARIA SÃO JOÃO</MEMO></STMTTRN></OFX>', 'latin1');
  const d = decodificar(latino);
  assert.equal(d.encoding, 'latin1');
  assert.ok(d.texto.includes('SÃO JOÃO'));

  // UTF-8 declarado como 1252 continua legível porque a declaração vence.
  const r = lerOfx(latino);
  assert.equal(r.lancamentos[0].descricao_original, 'PADARIA SÃO JOÃO');
});

test('OFX: arquivo sem <OFX> e sem lançamento aborta com mensagem clara', () => {
  assert.throws(() => lerOfx('isto não é um ofx'), /não encontrei o bloco <OFX>/);
  assert.throws(() => lerOfx('<OFX><BANKTRANLIST></BANKTRANLIST></OFX>'), /nenhum lançamento/);
});

test('OFX: lançamento ilegível é descartado COM aviso, não em silêncio', () => {
  const ruim = OFX_SGML.replace('<TRNAMT>-12.00', '<TRNAMT>xyz');
  const r = lerOfx(ruim);
  assert.equal(r.lancamentos.length, 3);
  assert.equal(r.avisos.length, 1);
  assert.match(r.avisos[0], /descartado/);
});

// ===========================================================================
// CSV
// ===========================================================================

test('CSV: detecta delimitador vírgula e ponto e vírgula', () => {
  assert.equal(detectarDelimitador(CSV_EXTRATO), ',');
  assert.equal(detectarDelimitador(CSV_PT_BR), ';');
  assert.equal(detectarDelimitador('a\tb\tc\n1\t2\t3'), '\t');
});

test('CSV: parser respeita aspas, aspas escapadas e vírgula dentro do campo', () => {
  const linhas = analisar('a,b\n"x, com vírgula","diz ""oi"""\n', ',');
  assert.deepEqual(linhas, [['a', 'b'], ['x, com vírgula', 'diz "oi"']]);
});

test('CSV: quebra de linha dentro de campo entre aspas', () => {
  const linhas = analisar('a,b\n"linha 1\nlinha 2",fim\n', ',');
  assert.equal(linhas.length, 2);
  assert.equal(linhas[1][0], 'linha 1\nlinha 2');
});

test('CSV: BOM UTF-8 é removido', () => {
  const comBom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(CSV_EXTRATO, 'utf8')]);
  const r = lerCsv(comBom);
  assert.equal(r.encoding, 'utf8-bom');
  assert.equal(r.linhas[0][0], 'Data', 'o BOM não pode grudar no primeiro cabeçalho');
});

test('CSV: encoding latino cai para latin1 sem virar caractere de substituição', () => {
  const latino = Buffer.from('Data;Histórico;Valor\n03/08/2026;PADARIA SÃO JOÃO;-10,00\n', 'latin1');
  const r = lerCsv(latino);
  assert.equal(r.encoding, 'latin1');
  assert.ok(r.linhas[1][1].includes('SÃO JOÃO'));
});

test('CSV: arquivo vazio e truncado abortam com mensagem clara', () => {
  assert.throws(() => lerCsv(''), /vazio/);
  assert.throws(() => analisar('a,b\n"aberta sem fechar\n', ','), /truncado/);
});

test('CSV: data pt-BR, ISO, curta e ambígua', () => {
  assert.equal(lerData('03/08/2026'), '2026-08-03', 'pt-BR é o padrão do app');
  assert.equal(lerData('2026-08-03'), '2026-08-03');
  assert.equal(lerData('13/08/2026'), '2026-08-13', 'primeiro > 12: só pode ser dia');
  assert.equal(lerData('08/13/2026'), '2026-08-13', 'segundo > 12: MDY inequívoco');
  assert.equal(lerData('03/08/26'), '2026-08-03');
  assert.equal(lerData('03-08-2026'), '2026-08-03');
  assert.equal(lerData('3 de ago de 2026'), '2026-08-03');
  assert.equal(lerData('31/02/2026'), null, '31/02 não existe');
  assert.equal(lerData('nada'), null);

  // O caso ambíguo é SINALIZADO para a tela avisar.
  assert.equal(dataAmbigua('03/08/2026'), true);
  assert.equal(dataAmbigua('13/08/2026'), false);
  assert.equal(dataAmbigua('05/05/2026'), false, 'mesmo número dá a mesma data');
  assert.equal(lerData('03/08/2026', { formato: 'MDY' }), '2026-03-08', 'formato explícito manda');
});

test('CSV: mapeamento é PROPOSTO pelo cabeçalho', () => {
  const { linhas } = lerCsv(CSV_PT_BR);
  const p = proporMapeamento(linhas);
  assert.equal(p.temCabecalho, true);
  assert.equal(p.mapeamento.data, 0);
  assert.equal(p.mapeamento.descricao, 1);
  assert.equal(p.mapeamento.valor, 2);
  assert.deepEqual(p.problemas, []);
  assert.equal(p.confianca.data, 'cabeçalho');
});

test('CSV: mapeamento é PROPOSTO pelo conteúdo quando não há cabeçalho', () => {
  const semCabecalho = '03/08/2026;MERCADO SINTETICO LTDA;-89,90\n05/08/2026;SALARIO DO MES;5000,00\n10/08/2026;PIX ENVIADO PARA ALGUEM;-150,55\n';
  const { linhas } = lerCsv(semCabecalho);
  const p = proporMapeamento(linhas);
  assert.equal(p.temCabecalho, false);
  assert.equal(p.mapeamento.data, 0);
  assert.equal(p.mapeamento.valor, 2);
  assert.equal(p.mapeamento.descricao, 1);
  assert.match(p.confianca.data, /conteúdo/);
});

test('CSV: colunas FORA DE ORDEM continuam sendo identificadas', () => {
  const fora = 'Valor;Data;Descrição\n-89,90;03/08/2026;MERCADO\n5.000,00;05/08/2026;SALARIO\n';
  const { linhas } = lerCsv(fora);
  const p = proporMapeamento(linhas);
  assert.equal(p.mapeamento.valor, 0);
  assert.equal(p.mapeamento.data, 1);
  assert.equal(p.mapeamento.descricao, 2);
});

test('CSV: aplicar converte com vírgula decimal e ponto de milhar', () => {
  const { linhas } = lerCsv(CSV_PT_BR);
  const p = proporMapeamento(linhas);
  const r = aplicar(linhas, { mapeamento: p.mapeamento, temCabecalho: true });
  assert.equal(r.lancamentos.length, 3);
  assert.equal(r.lancamentos[0].valor_centavos, -8990);
  assert.equal(r.lancamentos[1].valor_centavos, 500000, '5.000,00 é cinco mil');
  assert.deepEqual(r.rejeitadas, []);
  assert.deepEqual(r.periodo, { inicio: '2026-08-03', fim: '2026-08-10' });
});

test('CSV: par entrada/saída vira um único valor com sinal', () => {
  const { linhas } = lerCsv(CSV_ENTRADA_SAIDA);
  const p = proporMapeamento(linhas);
  assert.equal(p.mapeamento.entrada, 2);
  assert.equal(p.mapeamento.saida, 3);
  const r = aplicar(linhas, { mapeamento: p.mapeamento, temCabecalho: true });
  assert.equal(r.lancamentos[0].valor_centavos, -8990, 'saída é negativa');
  assert.equal(r.lancamentos[1].valor_centavos, 500000, 'entrada é positiva');
});

test('CSV de fatura: inverterSinal transforma a dívida em despesa', () => {
  const { linhas } = lerCsv(CSV_FATURA);
  const p = proporMapeamento(linhas);
  const r = aplicar(linhas, { mapeamento: p.mapeamento, temCabecalho: true, inverterSinal: true });
  assert.equal(r.lancamentos[0].valor_centavos, -8990, 'compra na fatura é despesa');
  assert.equal(r.lancamentos[2].valor_centavos, 4500, 'estorno na fatura é entrada');
});

test('CSV: linha ilegível é REJEITADA com número de linha, não descartada em silêncio', () => {
  const comLixo = 'Data;Descrição;Valor\n03/08/2026;OK;-10,00\nnão é data;RUIM;-20,00\n05/08/2026;SEM VALOR;abc\n';
  const { linhas } = lerCsv(comLixo);
  const p = proporMapeamento(linhas, { temCabecalho: true });
  const r = aplicar(linhas, { mapeamento: { data: 0, descricao: 1, valor: 2 }, temCabecalho: true });
  assert.equal(r.lancamentos.length, 1);
  assert.equal(r.rejeitadas.length, 2);
  assert.equal(r.rejeitadas[0].linha, 3, 'o número da linha é o do arquivo, contando o cabeçalho');
  assert.match(r.rejeitadas[0].motivo, /data ilegível/);
  assert.ok(p.mapeamento);
});

test('parcela "2/6" é reconhecida na descrição', () => {
  assert.deepEqual(lerParcela('LOJA ONLINE 2/6'), { numero: 2, total: 6 });
  assert.deepEqual(lerParcela('Parcela 3 de 10'), { numero: 3, total: 10 });
  assert.equal(lerParcela('MERCADO'), null);
  assert.equal(lerParcela('12/2026'), null, 'mês/ano não é parcela');
  assert.equal(lerParcela('7/5'), null, 'parcela maior que o total não existe');
});

// ===========================================================================
// Deduplicação
// ===========================================================================

test('normalização remove acento, caixa, pontuação e sufixo volátil', () => {
  assert.equal(normalizarDescricao('MERCADO SÃO JOÃO'), 'mercado sao joao');
  assert.equal(normalizarDescricao('Mercado  São   João'), 'mercado sao joao');
  assert.equal(normalizarDescricao('LOJA X - Parcela 3/10'), 'loja x');
  assert.equal(normalizarDescricao('LOJA X 3/10'), 'loja x');
  assert.equal(normalizarDescricao('COMPRA - final 1234'), 'compra');
  assert.equal(normalizarDescricao('PIX 14:32'), 'pix');
  assert.equal(normalizarDescricao('C.A.F.E.'), 'c a f e');
});

test('FITID tem precedência absoluta sobre os demais campos', () => {
  const base = { contaId: 1, data: '2026-08-03', valorCentavos: -8990, descricaoOriginal: 'MERCADO' };
  const comFitid = hashDedupe({ ...base, fitid: 'ABC123' });
  const mesmoFitidTudoDiferente = hashDedupe({
    contaId: 1, data: '2026-12-25', valorCentavos: -1, descricaoOriginal: 'OUTRA COISA', fitid: 'ABC123',
  });
  assert.equal(comFitid, mesmoFitidTudoDiferente, 'o FITID sozinho define a identidade');
  assert.notEqual(comFitid, hashDedupe(base), 'sem FITID o hash é outro');
});

test('hash é estável para descrição equivalente e muda com o essencial', () => {
  const base = { contaId: 1, data: '2026-08-03', valorCentavos: -8990, descricaoOriginal: 'MERCADO SÃO JOÃO' };
  assert.equal(hashDedupe(base), hashDedupe({ ...base, descricaoOriginal: 'mercado  sao joao' }));
  assert.notEqual(hashDedupe(base), hashDedupe({ ...base, valorCentavos: -8991 }));
  assert.notEqual(hashDedupe(base), hashDedupe({ ...base, data: '2026-08-04' }));
  assert.notEqual(hashDedupe(base), hashDedupe({ ...base, contaId: 2 }), 'conta faz parte da identidade');
});

test('semelhança separa parecido de diferente', () => {
  assert.equal(semelhanca('MERCADO SAO JOAO', 'MERCADO SAO JOAO'), 1);
  assert.ok(semelhanca('MERCADO SAO JOAO LTDA', 'MERCADO SAO JOAO') > 0.7);
  assert.ok(semelhanca('MERCADO SAO JOAO', 'POSTO IPIRANGA') < 0.2);
});

// ===========================================================================
// Pré-visualização, confirmação e reversão
// ===========================================================================

/**
 * Envia os bytes e devolve o id por onde eles passam a ser endereçados.
 *
 * ⛔ Era `comArquivo`, que escrevia num diretório temporário e devolvia o
 * CAMINHO. Não há diretório: os bytes moram em `arquivos_importados`, dentro do
 * schema do assinante, e a importação inteira passou a ser endereçada por **id**
 * (Fase R, R.3 — revoga parte do ADR-0062).
 *
 * ⚠️ A troca não é de vocabulário. Um caminho é uma string que o cliente podia
 * influenciar, e por isso existia `caminhoSeguro` com `basename`, byte nulo e
 * prefixo resolvido. Um id é um inteiro: não tem `../`, e a classe de defeito
 * deixou de existir em vez de mudar de lugar.
 */
async function enviar(db, conteudo, nome) {
  const r = await importacao.guardarArquivo(db, {
    nome,
    conteudo: Buffer.isBuffer(conteudo) ? conteudo : Buffer.from(String(conteudo), 'utf8'),
  });
  return r.arquivo_id;
}

test('a extensão é conferida NA ENTRADA, e não na listagem', async () => {
  /**
   * ⛔ A pergunta mudou de lugar, e é uma melhora.
   *
   * Antes, qualquer coisa podia estar na pasta e a LISTAGEM filtrava por
   * extensão — então um `.jpg` existia no servidor e só não aparecia. Agora
   * quem recusa é `guardarArquivo`, na porta: o que não é extrato não chega a
   * ocupar uma linha no schema de ninguém.
   */
  const db = await bancoMigrado();
  try {
    await enviar(db, OFX_SGML, 'extrato.ofx');
    await enviar(db, CSV_EXTRATO, 'planilha.csv');

    for (const nome of ['foto.jpg', 'notas.md', 'semextensao']) {
      await assert.rejects(
        () => enviar(db, 'x', nome),
        (e) => e.campo === 'arquivo' && /extens/i.test(e.message),
        `"${nome}" tinha de ser recusado na entrada`,
      );
    }

    const arquivos = await importacao.listarArquivos(db);
    assert.deepEqual(arquivos.map((a) => a.nome).sort(), ['extrato.ofx', 'planilha.csv']);
    assert.equal(arquivos.find((a) => a.nome === 'extrato.ofx').formato_provavel, 'ofx');
  } finally {
    await fecharBanco(db);
  }
});

test('ENDEREÇAMENTO: só por id inteiro — não há nome que resolva nada', async () => {
  /**
   * ⛔ Este caso substitui o de PATH TRAVERSAL, e a substituição é o ponto.
   *
   * `caminhoSeguro` existia para impedir que `../package.json` virasse um
   * caminho de verdade. Ele não existe mais porque **não há caminho**: a
   * importação é endereçada por id, e um id é um inteiro.
   *
   * ⚠️ A barreira contra `../`, byte nulo e barra não sumiu — ela mudou para
   * o PARSER DE MULTIPART, onde o nome do arquivo entra, e está medida em
   * `tests/multipart.test.mjs` (bloco "CAMINHO"). Lá o nome é saneado até o
   * último segmento antes de virar dado; aqui ele nunca é endereço.
   */
  const db = await bancoMigrado();
  try {
    const id = await enviar(db, OFX_SGML, 'extrato.ofx');

    for (const tentativa of ['../package.json', '/etc/passwd', 'extrato.ofx', '1x', '', null, -1, 0, 1.5]) {
      await assert.rejects(
        () => importacao.arquivoPorId(db, tentativa),
        (e) => e.campo === 'arquivo_id' || e.status === 404,
        `"${tentativa}" não podia resolver em arquivo nenhum`,
      );
    }

    const achado = await importacao.arquivoPorId(db, id);
    assert.equal(achado.nome, 'extrato.ofx');
  } finally {
    await fecharBanco(db);
  }
});

test('prévia classifica novas, duplicadas e suspeitas', async () => {
  const db = await bancoMigrado();
  const conta = await contaCorrente(db);
  const arquivoId = await enviar(db, OFX_SGML, 'extrato.ofx');

  const p1 = await importacao.previsualizar(db, { arquivoId, contaId: conta.conta_id, formato: 'ofx' });
  assert.equal(p1.resumo.total, 4);
  assert.equal(p1.resumo.novas, 4);
  assert.equal(p1.resumo.duplicadas, 0);
  assert.equal(p1.resumo.suspeitas, 0);
  assert.deepEqual(p1.periodo, { inicio: '2026-08-03', fim: '2026-08-12' });

  await fecharBanco(db);
});

test('NADA entra no banco só por pré-visualizar', async () => {
  const db = await bancoMigrado();
  const conta = await contaCorrente(db);
  const arquivoId = await enviar(db, OFX_SGML, 'extrato.ofx');

  await importacao.previsualizar(db, { arquivoId, contaId: conta.conta_id, formato: 'ofx' });
  assert.equal((await db.um('SELECT count(*) n FROM transacoes')).n, 0);
  assert.equal((await db.um('SELECT count(*) n FROM lotes_importacao')).n, 0);

  await fecharBanco(db);
});

test('REIMPORTAR O MESMO ARQUIVO -> ZERO NOVAS (critério da secao 11)', async () => {
  const db = await bancoMigrado();
  const conta = await contaCorrente(db);
  const arquivoId = await enviar(db, OFX_SGML, 'extrato.ofx');
  const base = { arquivoId, contaId: conta.conta_id, formato: 'ofx' };

  const p1 = await importacao.previsualizar(db, base);
  await importacao.confirmar(db, {
    arquivo: 'extrato.ofx', formato: 'ofx', contaId: conta.conta_id, itens: p1.itens,
    hashesAceitos: p1.itens.map((i) => i.hash_dedupe), hashArquivo: p1.hash_arquivo,
  });
  assert.equal((await db.um('SELECT count(*) n FROM transacoes')).n, 4);

  const p2 = await importacao.previsualizar(db, base);
  assert.equal(p2.resumo.novas, 0, 'reimportar o mesmo arquivo não pode gerar nenhuma nova');
  assert.equal(p2.resumo.duplicadas, 4);
  assert.equal(p2.ja_importado.length, 1, 'o app avisa que este arquivo exato já entrou');
  assert.match(p2.itens[0].motivo, /FITID/);

  await fecharBanco(db);
});

test('OVERLAP PARCIAL: só as linhas novas entram', async () => {
  const db = await bancoMigrado();
  const conta = await contaCorrente(db);
  const arquivoId = await enviar(db, OFX_SGML, 'agosto.ofx');
  const base = { arquivoId, contaId: conta.conta_id, formato: 'ofx' };

  const p1 = await importacao.previsualizar(db, base);
  await importacao.confirmar(db, {
    arquivo: 'agosto.ofx', formato: 'ofx', contaId: conta.conta_id, itens: p1.itens,
    hashesAceitos: p1.itens.map((i) => i.hash_dedupe),
  });

  // Segundo arquivo: repete 2 lançamentos e traz 2 novos.
  const segundo = OFX_SGML
    .replace('<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260803120000[-3:BRT]<TRNAMT>-89.90<FITID>SINT0001<MEMO>MERCADO SINTETICO LTDA</STMTTRN>', '')
    .replace('<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260805<TRNAMT>5000.00<FITID>SINT0002<MEMO>DEPOSITO SALARIO<NAME>EMPRESA FICTICIA</STMTTRN>', '')
    .replace('</BANKTRANLIST>', `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260820<TRNAMT>-33.00<FITID>SINT0005<MEMO>NOVO A</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260821<TRNAMT>-44.00<FITID>SINT0006<MEMO>NOVO B</STMTTRN>
</BANKTRANLIST>`);
  const idSetembro = await enviar(db, segundo, 'setembro.ofx');

  const p2 = await importacao.previsualizar(db, { ...base, arquivoId: idSetembro });
  assert.equal(p2.resumo.duplicadas, 2, 'as duas repetidas são reconhecidas');
  assert.equal(p2.resumo.novas, 2, 'as duas novas passam');

  await importacao.confirmar(db, {
    arquivo: 'setembro.ofx', formato: 'ofx', contaId: conta.conta_id, itens: p2.itens,
    hashesAceitos: p2.itens.filter((i) => i.situacao === 'nova').map((i) => i.hash_dedupe),
  });
  assert.equal((await db.um('SELECT count(*) n FROM transacoes')).n, 6);

  await fecharBanco(db);
});

test('lançamento parecido vira SUSPEITA, não é bloqueado', async () => {
  const db = await bancoMigrado();
  const conta = await contaCorrente(db);
  // Já existe uma compra parecida, 1 dia antes, mesmo valor, sem FITID.
  await lancar(db, conta.conta_id, '2026-08-02', 'MERCADO SINTETICO LTDA FILIAL', '-89,90');

  const semFitid = OFX_SGML.replace(/<FITID>SINT000\d/g, '<FITID>');
  const arquivoId = await enviar(db, semFitid, 'extrato.ofx');
  const p = await importacao.previsualizar(db, { arquivoId, contaId: conta.conta_id, formato: 'ofx' });

  const suspeita = p.itens.find((i) => i.situacao === 'suspeita');
  assert.ok(suspeita, 'esperava ao menos uma suspeita');
  assert.match(suspeita.motivo, /parecido com um lançamento de 2026-08-02/);
  assert.ok(suspeita.conflito.transacao_id);

  await fecharBanco(db);
});

test('só entra o que eu marquei', async () => {
  const db = await bancoMigrado();
  const conta = await contaCorrente(db);
  const arquivoId = await enviar(db, OFX_SGML, 'extrato.ofx');
  const p = await importacao.previsualizar(db, { arquivoId, contaId: conta.conta_id, formato: 'ofx' });

  const r = await importacao.confirmar(db, {
    arquivo: 'extrato.ofx', formato: 'ofx', contaId: conta.conta_id, itens: p.itens,
    hashesAceitos: [p.itens[0].hash_dedupe, p.itens[2].hash_dedupe],
  });
  assert.equal(r.gravadas, 2);
  assert.equal((await db.um('SELECT count(*) n FROM transacoes')).n, 2);

  await fecharBanco(db);
});

test('ATOMICIDADE: falha no meio do lote não deixa NADA no banco', async () => {
  const db = await bancoMigrado();
  const conta = await contaCorrente(db);
  const arquivoId = await enviar(db, OFX_SGML, 'extrato.ofx');
  const p = await importacao.previsualizar(db, { arquivoId, contaId: conta.conta_id, formato: 'ofx' });

  // O 4º item JÁ EXISTE na conta: o INSERT vai violar UNIQUE no meio do lote.
  // (Até a AUD-008 o gatilho era repetir um hash dentro de `itens`. Isso deixou
  // de ser falha: `confirmar` passou a gravar no máximo um item por hash.)
  await transacoes.criar(db, {
    conta_id: conta.conta_id, data: p.itens[3].data, descricao: 'já estava aqui', valor_centavos: -1,
    origem: 'ofx', hash_dedupe: p.itens[3].hash_dedupe,
  });
  const itens = p.itens;

  await assert.rejects(() => importacao.confirmar(db, {
    arquivo: 'extrato.ofx', formato: 'ofx', contaId: conta.conta_id, itens,
    hashesAceitos: itens.map((i) => i.hash_dedupe),
  }), /já existe nesta conta/);

  assert.equal((await db.um('SELECT count(*) n FROM transacoes')).n, 1, 'só o que já existia: nem as 3 primeiras do lote podem ter ficado');
  assert.equal((await db.um('SELECT count(*) n FROM lotes_importacao')).n, 0, 'nem o lote');

  await fecharBanco(db);
});

test('DESFAZER LOTE remove os lançamentos e preserva os que eu editei', async () => {
  const db = await bancoMigrado();
  const conta = await contaCorrente(db);
  const arquivoId = await enviar(db, OFX_SGML, 'extrato.ofx');
  const p = await importacao.previsualizar(db, { arquivoId, contaId: conta.conta_id, formato: 'ofx' });
  const r = await importacao.confirmar(db, {
    arquivo: 'extrato.ofx', formato: 'ofx', contaId: conta.conta_id, itens: p.itens,
    hashesAceitos: p.itens.map((i) => i.hash_dedupe),
  });

  // Eu edito um deles depois de importar.
  const primeira = await db.um('SELECT * FROM transacoes ORDER BY transacao_id LIMIT 1');
  await transacoes.atualizar(db, primeira.transacao_id, { descricao: 'Mercado (renomeado por mim)' });

  const desfeito = await importacao.desfazer(db, r.lote_id);
  assert.equal(desfeito.removidas, 3);
  assert.equal(desfeito.preservadas.length, 1, 'o que eu editei não pode ser apagado');
  assert.match(desfeito.aviso, /mantidos porque você os editou/);

  const restante = await db.todos('SELECT * FROM transacoes');
  assert.equal(restante.length, 1);
  assert.equal(restante[0].descricao, 'Mercado (renomeado por mim)');
  assert.equal(restante[0].lote_importacao_id, null, 'perde o vínculo com o lote');

  await assert.rejects(() => importacao.desfazer(db, r.lote_id), /já foi desfeito/);

  await fecharBanco(db);
});

test('lote registrado guarda período e contagens, e aparece no histórico', async () => {
  const db = await bancoMigrado();
  const conta = await contaCorrente(db);
  const arquivoId = await enviar(db, OFX_SGML, 'extrato.ofx');
  const p = await importacao.previsualizar(db, { arquivoId, contaId: conta.conta_id, formato: 'ofx' });
  await importacao.confirmar(db, {
    arquivo: 'extrato.ofx', formato: 'ofx', contaId: conta.conta_id, itens: p.itens,
    hashesAceitos: p.itens.map((i) => i.hash_dedupe), bytes: 1234, hashArquivo: p.hash_arquivo,
  });

  const [lote] = await importacao.listarLotes(db);
  assert.equal(lote.arquivo, 'extrato.ofx');
  assert.equal(lote.qtd_novas, 4);
  assert.equal(lote.periodo_inicio, '2026-08-03');
  assert.equal(lote.periodo_fim, '2026-08-12');
  assert.equal(lote.conta_nome, 'Conta Corrente');
  assert.equal(lote.transacoes_atuais, 4);

  await fecharBanco(db);
});

test('importação de CSV de fatura em conta de cartão, com sinal invertido', async () => {
  const db = await bancoMigrado();
  const c = await cartao(db);
  const arquivoId = await enviar(db, CSV_FATURA, 'fatura.csv');

  const p = await importacao.previsualizar(db, {
    arquivoId, contaId: c.conta_id, formato: 'csv_fatura', inverterSinal: true,
  });
  assert.equal(p.resumo.novas, 3);
  assert.equal(p.itens[0].valor_centavos, -8990);
  assert.equal(p.itens[2].valor_centavos, 4500, 'estorno vira entrada');
  assert.equal(p.itens[1].parcela_total, 6, 'parcela lida da descrição');

  await importacao.confirmar(db, {
    arquivo: 'fatura.csv', formato: 'csv_fatura', contaId: c.conta_id, itens: p.itens,
    hashesAceitos: p.itens.map((i) => i.hash_dedupe),
  });
  assert.equal((await db.um('SELECT count(*) n FROM transacoes WHERE origem = $1', ['csv_fatura'])).n, 3);

  await fecharBanco(db);
});

test('perfil de mapeamento é salvo e reencontrado pela assinatura', async () => {
  const db = await bancoMigrado();
  const lido = lerCsv(CSV_PT_BR);
  await importacao.salvarPerfil(db, {
    nome: 'Extrato sintético', formato: 'csv_conta', delimitador: ';',
    mapeamento: { data: 0, descricao: 1, valor: 2 }, temCabecalho: true, assinatura: lido.assinatura,
  });

  const achado = await importacao.perfilPorAssinatura(db, lido.assinatura);
  assert.ok(achado);
  assert.equal(achado.nome, 'Extrato sintético');
  assert.deepEqual(achado.mapeamento, { data: 0, descricao: 1, valor: 2 });
  assert.equal(await importacao.perfilPorAssinatura(db, 'outra-coisa'), null);

  // Salvar de novo com o mesmo nome atualiza em vez de duplicar.
  const r = await importacao.salvarPerfil(db, {
    nome: 'Extrato sintético', formato: 'csv_conta', delimitador: ';',
    mapeamento: { data: 1, descricao: 0, valor: 2 }, temCabecalho: true, assinatura: lido.assinatura,
  });
  assert.equal(r.atualizado, true);
  assert.equal((await importacao.listarPerfis(db)).length, 1);

  await fecharBanco(db);
});

test('importar deixa saldo correto e não conta transferência à toa', async () => {
  const db = await bancoMigrado();
  const conta = await contaCorrente(db, 'Conta', { saldo_inicial_centavos: paraCentavos('1.000,00') });
  const arquivoId = await enviar(db, OFX_SGML, 'extrato.ofx');
  const p = await importacao.previsualizar(db, { arquivoId, contaId: conta.conta_id, formato: 'ofx' });
  await importacao.confirmar(db, {
    arquivo: 'extrato.ofx', formato: 'ofx', contaId: conta.conta_id, itens: p.itens,
    hashesAceitos: p.itens.map((i) => i.hash_dedupe),
  });

  const saldo = (await db.um('SELECT saldo_centavos FROM v_saldos WHERE conta_id = $1', [conta.conta_id])).saldo_centavos;
  // 1000,00 - 89,90 + 5000,00 - 150,55 - 12,00
  assert.equal(saldo, paraCentavos('5.747,55'));

  const t = await transacoes.totais(db, {});
  assert.equal(t.entradas + t.saidas, t.resultado);

  await fecharBanco(db);
});

// ---------------------------------------------------------------------------
// Interrupção no meio da importação em massa (Fase L, §5.5)
// ---------------------------------------------------------------------------

/**
 * ⛔ O QUE ACONTECE SE A IMPORTAÇÃO MORRER NO MEIO.
 *
 * `importacao.confirmar` grava o lote e as transações dentro de UMA transação
 * de banco, e o comentário dela diz "falhou no meio, não sobra nada". Isso
 * nunca tinha sido medido — era leitura de código, e leitura de código não vê
 * `BEGIN` que não foi emitido nem `rollback` que não rodou.
 *
 * O estado PARCIAL é o desfecho caro num app de dinheiro: um lote gravado com
 * metade dos lançamentos parece importação bem-sucedida na tela, e a pessoa
 * reimporta o arquivo achando que faltou — e aí a metade que entrou duplica.
 * O desfecho certo é falhar inteiro e não deixar rastro.
 *
 * ⚠️ A morte aqui é REAL, e vem do banco: dois itens com o mesmo
 * `hash_dedupe` na mesma conta violam o `UNIQUE (conta_id, hash_dedupe)` da
 * migration 003 no SEGUNDO insert. Não é exceção fabricada em JavaScript — é a
 * mesma rede final que o schema usa para deduplicar, e ela dispara depois de o
 * lote e o primeiro lançamento já terem sido inseridos. Sem transação, o banco
 * ficaria exatamente com o lote órfão e uma transação solta.
 */
test('importa\u00e7\u00e3o interrompida no meio n\u00e3o deixa lote nem lan\u00e7amento pela metade', async () => {
  const db = await bancoMigrado();
  const conta = await contaCorrente(db);

  // \u26a0\ufe0f Etapa 3: a confirma\u00e7\u00e3o reclassifica os itens dentro da transa\u00e7\u00e3o e
  // recusa um hash que ela mesma n\u00e3o calcularia. O hash vem do dedupe.
  const item = (i, { metodo = null } = {}) => {
    const base = {
      data: '2026-02-1' + i, valor_centavos: -1000 - i, descricao_original: 'COMPRA ' + i,
    };
    return {
      indice: i, situacao: 'nova', motivo: null, conflito: null,
      hash_dedupe: hashDedupe({
        contaId: conta.conta_id, data: base.data, valorCentavos: base.valor_centavos,
        descricaoOriginal: base.descricao_original,
      }),
      ...base, data_caixa: null, descricao_normalizada: 'compra ' + i,
      contraparte: '', metodo, origem: 'csv_conta', fitid: null,
    };
  };

  // O terceiro traz um m\u00e9todo que o banco recusa: o lote e os dois primeiros
  // j\u00e1 entraram quando a restri\u00e7\u00e3o dispara.
  // (AUD-008: o gatilho deixou de ser o hash repetido dentro de `itens`, que
  // `confirmar` grava uma vez s\u00f3. Na etapa 3, a duplicata de algo que j\u00e1
  // existe na conta \u00e9 barrada pela reclassifica\u00e7\u00e3o, antes do primeiro insert.)
  await transacoes.criar(db, {
    conta_id: conta.conta_id, data: '2026-02-01', descricao: 'ja estava aqui', valor_centavos: -1,
    origem: 'csv_conta',
  });
  const itens = [item(0), item(1), item(2, { metodo: 'cheque' })];

  await assert.rejects(() => importacao.confirmar(db, {
    arquivo: 'extrato-interrompido.csv', formato: 'csv_conta', contaId: conta.conta_id,
    bytes: 123, hashArquivo: 'h'.repeat(16),
    itens,
    hashesAceitos: itens.map((i) => i.hash_dedupe),
  }), 'a importa\u00e7\u00e3o com um item inv\u00e1lido tinha de falhar');

  // ⛔ O ponto do teste: nem lote, nem transa\u00e7\u00e3o, nem meia importa\u00e7\u00e3o.
  assert.equal((await db.um('SELECT count(*) n FROM lotes_importacao')).n, 0,
    'sobrou lote \u00f3rf\u00e3o depois da falha');
  assert.equal((await db.um('SELECT count(*) n FROM transacoes')).n, 1,
    'sobrou lan\u00e7amento de uma importa\u00e7\u00e3o que falhou');

  // E o banco continua utiliz\u00e1vel: a falha n\u00e3o deixou transa\u00e7\u00e3o aberta pendurada,
  // que \u00e9 como um `rollback` que n\u00e3o rodou se manifesta na chamada SEGUINTE.
  const ok = await importacao.confirmar(db, {
    arquivo: 'extrato-bom.csv', formato: 'csv_conta', contaId: conta.conta_id,
    bytes: 123, hashArquivo: 'i'.repeat(16),
    itens: [item(5)], hashesAceitos: [item(5).hash_dedupe],
  });
  assert.ok(ok.lote_id > 0, 'o banco n\u00e3o aceitou uma importa\u00e7\u00e3o boa depois da falha');
  assert.equal((await db.um('SELECT count(*) n FROM transacoes')).n, 2);

  await fecharBanco(db);
});

// ---------------------------------------------------------------------------
// AUD-008 (A11-01): extrato com duas linhas idênticas no mesmo dia
// ---------------------------------------------------------------------------

test('AUD-008: duas compras idênticas no mesmo dia não derrubam a importação do extrato inteiro', async () => {
  const db = await bancoMigrado();
  const conta = await contaCorrente(db);
  const csv = [
    'Data;Histórico;Valor (R$)',
    '03/08/2026;UBER SINTETICO;-15,00',
    '03/08/2026;UBER SINTETICO;-15,00',
    '04/08/2026;PADARIA SINTETICA;-9,90',
    '',
  ].join('\n');
  const arq = await importacao.guardarArquivo(db, { nome: 'repetida.csv', conteudo: Buffer.from(csv, 'utf8') });
  const p = await importacao.previsualizar(db, {
    arquivoId: arq.arquivo_id, contaId: conta.conta_id, formato: 'csv_conta', temCabecalho: true,
  });
  assert.deepEqual(p.itens.map((i) => i.situacao), ['nova', 'suspeita', 'nova'], 'compras iguais precisam de revisão, sem omissão');
  const escolhas = { [p.itens[1].chave_revisao]: { duplicidade: 'distinta' } };
  const revista = await importacao.previsualizar(db, {
    arquivoId: arq.arquivo_id, contaId: conta.conta_id, formato: 'csv_conta', temCabecalho: true, escolhas,
  });

  // O que a tela manda: os hashes das `nova`. O da cópia é o MESMO da primeira.
  const r = await importacao.confirmar(db, {
    arquivo: 'repetida.csv', formato: 'csv_conta', contaId: conta.conta_id, itens: revista.itens,
    hashesAceitos: revista.itens.filter((i) => i.situacao === 'nova').map((i) => i.hash_dedupe),
    hashArquivo: p.hash_arquivo, escolhas,
  });

  assert.ok(r, 'a confirmação tem de devolver o lote');
  const linhas = await db.todos('select descricao_original, valor_centavos from transacoes order by data, transacao_id');
  assert.equal(linhas.length, 3, 'as duas corridas conferidas e a padaria precisam entrar');
  assert.deepEqual(linhas.map((l) => Number(l.valor_centavos)), [-1500, -1500, -990]);

  await fecharBanco(db);
});

// ---------------------------------------------------------------------------
// AUD-010 (A9-02): o leitor de OFX é linear no tamanho da entrada
// ---------------------------------------------------------------------------

/** Roda `fn` e devolve quantos ms levou, tenha lançado ou não. */
function cronometrar(fn) {
  const inicio = process.hrtime.bigint();
  try { fn(); } catch { /* arquivo hostil pode ser recusado; o que se mede é o tempo */ }
  return Number(process.hrtime.bigint() - inicio) / 1e6;
}

test('AUD-010: 1 MiB de espaços depois de uma tag não segura o laço de eventos', () => {
  // Com o regex antigo, 160 KB disso levavam 15 s, e dobrar quadruplicava.
  const hostil = `<OFX><A>${' '.repeat(1024 * 1024)}x`;
  const ms = cronometrar(() => lerOfx(Buffer.from(hostil, 'latin1')));
  assert.ok(ms < 1000, `lerOfx levou ${ms.toFixed(0)} ms em 1 MiB hostil; o teto é 1000 ms`);
});

test('AUD-010: milhares de <STMTTRN> abertos e nunca fechados não são relidos até o fim a cada um', () => {
  const hostil = `<OFX>${'<STMTTRN><TRNAMT>-1.00\n'.repeat(40_000)}`;
  const ms = cronometrar(() => lerOfx(Buffer.from(hostil, 'latin1')));
  assert.ok(ms < 1000, `lerOfx levou ${ms.toFixed(0)} ms com 40 mil blocos sem fechamento; o teto é 1000 ms`);
});

test('AUD-010: valor seguido de espaços e quebra de linha continua sendo lido, com e sem tag de fechamento', () => {
  const ofx = [
    'OFXHEADER:100', '', '<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS>',
    '<BANKACCTFROM><ACCTID>123   ', '</BANKACCTFROM>',
    '<BANKTRANLIST>',
    '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260803<TRNAMT>-15.00   ', '<FITID>A1<MEMO>UBER  SINTETICO  ', '</STMTTRN>',
    '<STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20260804</DTPOSTED><TRNAMT>-9.90</TRNAMT><FITID>A2</FITID><MEMO>PADARIA</MEMO></STMTTRN>',
    '</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>', '',
  ].join('\r\n');
  const r = lerOfx(Buffer.from(ofx, 'latin1'));
  const lancamentos = r.transacoes ?? r.lancamentos ?? r.itens;
  assert.equal(lancamentos.length, 2);
  assert.deepEqual(lancamentos.map((l) => l.valor_centavos ?? l.valorCentavos), [-1500, -990]);
});
