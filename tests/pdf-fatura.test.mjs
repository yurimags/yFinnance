/**
 * Fase 4 — leitura de fatura de cartão em PDF.
 *
 * O ponto que este arquivo existe para travar é a PENDÊNCIA Nº 3 do README:
 *
 *   O PDF de fatura costuma omitir o ANO nos lançamentos, e assumir "ano
 *   corrente" quebra na virada. Uma fatura de JANEIRO/2027 traz compras de
 *   DEZEMBRO — que são de 2026.
 *
 * Os PDFs aqui são GERADOS por este arquivo, com `node:zlib`, e são 100%
 * sintéticos. Nenhum extrato real entra em teste (restrição 2.8).
 *
 * ⚠️ Isto prova que o app lê o formato que ele espera. NÃO prova que é o
 * formato do Nubank — essa validação depende de uma fatura real e continua
 * aberta no README.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { lerPdfFatura, extrairTexto, derivarAno, detectarMesReferencia, ErroDePdf } from '../src/importadores/pdf-fatura.mjs';
import { paraCentavos } from '../src/core/money.mjs';

/**
 * Monta um PDF mínimo, mas de verdade: cada linha vira um `Tj` dentro de um
 * stream `FlateDecode`, que é o que os geradores de fatura usam.
 */
function pdfSintetico(linhas, { comprimir = true } = {}) {
  const conteudo = ['BT', '/F1 10 Tf', '12 TL', '50 750 Td']
    .concat(linhas.map((l) => `(${l.replace(/([()\\])/g, '\\$1')}) Tj T*`))
    .concat(['ET'])
    .join('\n');

  const dados = comprimir ? zlib.deflateSync(Buffer.from(conteudo, 'latin1')) : Buffer.from(conteudo, 'latin1');
  const filtro = comprimir ? '/Filter /FlateDecode ' : '';

  const partes = [
    Buffer.from('%PDF-1.4\n', 'latin1'),
    Buffer.from('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n', 'latin1'),
    Buffer.from('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n', 'latin1'),
    Buffer.from('3 0 obj\n<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>\nendobj\n', 'latin1'),
    Buffer.from(`4 0 obj\n<< /Length ${dados.length} ${filtro}>>\nstream\n`, 'latin1'),
    dados,
    Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
  ];
  return Buffer.concat(partes);
}

const FATURA_PADRAO = [
  'BANCO SINTETICO',
  'Fatura 08/2026',
  'Vencimento 27/08/2026',
  'Total da fatura 1.234,56',
  '03 AGO  MERCADO DO BAIRRO  412,90',
  '11 AGO  RESTAURANTE CENTRO  86,50',
  '15 AGO  LOJA DE MOVEIS 3/10  148,00',
  '19 AGO  ESTORNO COMPRA  -50,00',
  'Pagamento efetuado  -900,00',
  'Limite disponivel  4.000,00',
];

// ===========================================================================
// Camada 1 — PDF para texto
// ===========================================================================

test('pdf: extrai texto de stream FlateDecode', () => {
  const r = extrairTexto(pdfSintetico(['PRIMEIRA LINHA', 'SEGUNDA LINHA']));
  assert.equal(r.paginas >= 1, true);
  assert.ok(r.linhas.includes('PRIMEIRA LINHA'));
  assert.ok(r.linhas.includes('SEGUNDA LINHA'));
  assert.equal(r.streamsIgnorados, 0);
});

/**
 * Regressão do ADR-0021. O gerador acima usa `T*` entre as linhas, que é o
 * operador de nova linha mais comum em PDF gerado. Enquanto ele não era
 * reconhecido, a fatura inteira virava UMA linha e nenhum lançamento casava.
 */
test('pdf: `T*` separa linhas — duas linhas não podem virar uma', () => {
  const r = extrairTexto(pdfSintetico(['LINHA A', 'LINHA B', 'LINHA C']));
  assert.equal(r.linhas.length, 3, `esperava 3 linhas, veio: ${JSON.stringify(r.linhas)}`);
  assert.deepEqual(r.linhas, ['LINHA A', 'LINHA B', 'LINHA C'], 'e na ordem de cima para baixo');
});

test('pdf: stream sem compressão também é lido', () => {
  const r = extrairTexto(pdfSintetico(['SEM COMPRESSAO 10,00'], { comprimir: false }));
  assert.ok(r.linhas.includes('SEM COMPRESSAO 10,00'));
});

test('pdf: arquivo que não é PDF falha com mensagem, não com lixo', () => {
  assert.throws(() => lerPdfFatura(Buffer.from('isto nao e um pdf', 'utf8')), ErroDePdf);
});

// ===========================================================================
// PENDÊNCIA Nº 3 — o ano omitido e a virada de ano
// ===========================================================================

test('PENDÊNCIA 3 — o ano do lançamento vem do mês de referência, nunca de "ano corrente"', () => {
  // Fatura de JANEIRO/2027: uma compra de dezembro é de 2026.
  assert.equal(derivarAno(12, '2027-01'), 2026);
  assert.equal(derivarAno(11, '2027-01'), 2026);
  assert.equal(derivarAno(1, '2027-01'), 2027);
  // Fatura de agosto: tudo do mesmo ano.
  assert.equal(derivarAno(7, '2026-08'), 2026);
  assert.equal(derivarAno(8, '2026-08'), 2026);
});

test('PENDÊNCIA 3 — fatura de janeiro lê a compra de dezembro no ano anterior', () => {
  const pdf = pdfSintetico([
    'Fatura 01/2027',
    '28 DEZ  PRESENTE DE NATAL  350,00',
    '02 JAN  MERCADO  120,00',
  ]);
  const r = lerPdfFatura(pdf);

  assert.equal(r.mesReferencia, '2027-01');
  const natal = r.lancamentos.find((l) => l.descricao_original.includes('PRESENTE'));
  const mercado = r.lancamentos.find((l) => l.descricao_original.includes('MERCADO'));

  assert.equal(natal.data, '2026-12-28', 'dezembro de uma fatura de janeiro é do ano ANTERIOR');
  assert.equal(mercado.data, '2027-01-02');
  assert.equal(r.confianca, 'media', 'ano derivado rebaixa a confiança');
  assert.ok(r.avisos.some((a) => /SEM ANO/.test(a)), 'e a tela precisa dizer isso');
});

test('PENDÊNCIA 3 — lançamento COM ano no PDF não passa pela derivação', () => {
  const r = lerPdfFatura(pdfSintetico(['Fatura 01/2027', '28/12/2026  COMPRA  100,00']));
  assert.equal(r.lancamentos[0].data, '2026-12-28');
  assert.equal(r.confianca, 'alta', 'nada foi derivado: a confiança é alta');
});

test('pdf: sem mês de referência descobrível, ABORTA com dica em vez de chutar', () => {
  const pdf = pdfSintetico(['LISTAGEM QUALQUER', '03 AGO  MERCADO  10,00']);
  assert.throws(
    () => lerPdfFatura(pdf),
    (e) => e instanceof ErroDePdf && /mês de referência/.test(e.message) && e.dica.includes('Informe o mês'),
  );
  // Informado à mão, funciona.
  const r = lerPdfFatura(pdf, { mesReferencia: '2026-08' });
  assert.equal(r.lancamentos[0].data, '2026-08-03');
});

test('pdf: o mês de referência é detectado em três formatos', () => {
  assert.equal(detectarMesReferencia(['Fatura 08/2026']), '2026-08');
  assert.equal(detectarMesReferencia(['Fatura de agosto de 2026']), '2026-08');
  assert.equal(detectarMesReferencia(['Vencimento 27/08/2026']), '2026-08');
  assert.equal(detectarMesReferencia(['nada aqui']), null);
});

// ===========================================================================
// Leitura da fatura
// ===========================================================================

test('pdf: o sinal é invertido — compra na fatura é positiva, despesa aqui é negativa', () => {
  const r = lerPdfFatura(pdfSintetico(FATURA_PADRAO));

  const mercado = r.lancamentos.find((l) => l.descricao_original.includes('MERCADO'));
  assert.equal(mercado.valor_centavos, paraCentavos('-412,90'));

  const estorno = r.lancamentos.find((l) => l.descricao_original.includes('ESTORNO'));
  assert.equal(estorno.valor_centavos, paraCentavos('50,00'), 'crédito na fatura vira entrada');
});

test('pdf: linhas de resumo, total e pagamento são ignoradas', () => {
  const r = lerPdfFatura(pdfSintetico(FATURA_PADRAO));
  const descricoes = r.lancamentos.map((l) => l.descricao_original).join(' | ');

  assert.ok(!/Total da fatura/i.test(descricoes), 'somar o total junto duplicaria a fatura inteira');
  assert.ok(!/Pagamento efetuado/i.test(descricoes));
  assert.ok(!/Limite/i.test(descricoes));
  assert.equal(r.lancamentos.length, 4);
});

test('pdf: "3/10" na descrição vira parcela_numero e parcela_total', () => {
  const r = lerPdfFatura(pdfSintetico(FATURA_PADRAO));
  const moveis = r.lancamentos.find((l) => l.descricao_original.includes('MOVEIS'));
  assert.equal(moveis.parcela_numero, 3);
  assert.equal(moveis.parcela_total, 10);

  const mercado = r.lancamentos.find((l) => l.descricao_original.includes('MERCADO'));
  assert.equal(mercado.parcela_numero, null);
});

test('pdf: o formato DD/MM sem ano também é reconhecido', () => {
  const r = lerPdfFatura(pdfSintetico(['Fatura 08/2026', '03/08  MERCADO  99,90']));
  assert.equal(r.lancamentos[0].data, '2026-08-03');
  assert.equal(r.lancamentos[0].valor_centavos, paraCentavos('-99,90'));
});

test('pdf: o período e o método saem preenchidos', () => {
  const r = lerPdfFatura(pdfSintetico(FATURA_PADRAO));
  assert.equal(r.periodo.inicio, '2026-08-03');
  assert.equal(r.periodo.fim, '2026-08-19');
  assert.ok(r.lancamentos.every((l) => l.metodo === 'credito'));
  assert.equal(r.formato, 'pdf_fatura');
});

test('pdf: PDF legível sem nenhuma linha de lançamento ABORTA com dica', () => {
  assert.throws(
    () => lerPdfFatura(pdfSintetico(['Fatura 08/2026', 'texto qualquer sem valor'])),
    (e) => e instanceof ErroDePdf && /não reconheci nenhuma linha/.test(e.message),
  );
});

test('pdf: data impossível é descartada, não vira 30 de fevereiro', () => {
  const r = lerPdfFatura(pdfSintetico([
    'Fatura 02/2026',
    '30 FEV  DATA IMPOSSIVEL  10,00',
    '10 FEV  COMPRA VALIDA  20,00',
  ]));
  assert.equal(r.lancamentos.length, 1);
  assert.equal(r.lancamentos[0].descricao_original, 'COMPRA VALIDA');
});

// ---------------------------------------------------------------------------
// AUD-011 (A9-03): teto de descompressão e varredura linear no leitor de PDF
// ---------------------------------------------------------------------------

/** Roda `fn`, devolve o tempo em ms e o erro (se houve). */
function cronometrarPdf(fn) {
  const inicio = process.hrtime.bigint();
  let erro = null;
  try { fn(); } catch (e) { erro = e; }
  return { ms: Number(process.hrtime.bigint() - inicio) / 1e6, erro };
}

/** Um PDF mínimo com um único stream FlateDecode, com os bytes dados. */
function pdfComStream(comprimido) {
  return Buffer.concat([
    Buffer.from('%PDF-1.4\n', 'latin1'),
    Buffer.from(`1 0 obj\n<< /Length ${comprimido.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'),
    comprimido,
    Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
  ]);
}

test('AUD-011: bomba de descompressão é recusada com ErroDePdf, sem inflar o arquivo inteiro', () => {
  // 64 MB de espaços cabem em ~64 KB comprimidos. Sem teto, 10 MiB assim pedem ~10 GB.
  const bomba = pdfComStream(zlib.deflateSync(Buffer.alloc(64 * 1024 * 1024, 0x20)));
  assert.ok(bomba.length < 200_000, 'a bomba do teste deveria ser pequena');

  const { ms, erro } = cronometrarPdf(() => extrairTexto(bomba));

  assert.ok(erro instanceof ErroDePdf, `esperava ErroDePdf, veio: ${erro?.name ?? 'nenhum erro'}: ${erro?.message ?? ''}`);
  assert.match(erro.message, /grande demais/i, 'a mensagem tem de dizer por que recusou');
  assert.ok(ms < 1500, `levou ${ms.toFixed(0)} ms para recusar a bomba; o teto é 1500 ms`);
});

test('AUD-011: uma fatura comum de 2 MB de texto continua sendo lida (o teto não pega arquivo legítimo)', () => {
  const linhas = Array.from({ length: 40_000 }, (_, i) => `10/08 COMPRA SINTETICA NUMERO ${i} 12,34`);
  const r = extrairTexto(pdfSintetico(linhas));
  assert.equal(r.linhas.length, 40_000);
});

test('AUD-011: 150 KB de dígitos depois de %PDF- não recuam a varredura a cada posição', () => {
  // Com `(\d+)\s+(\d+)\s+obj`, 40 KB levavam 0,7 s e dobrar quadruplicava.
  const hostil = Buffer.from(`%PDF-${'7'.repeat(150_000)}`, 'latin1');
  const { ms } = cronometrarPdf(() => extrairTexto(hostil));
  assert.ok(ms < 1000, `levou ${ms.toFixed(0)} ms em 150 KB de dígitos; o teto é 1000 ms`);
});

test('AUD-011: 300 mil "1 0 obj" sem nenhum endobj não releem o arquivo a cada ocorrência', () => {
  const hostil = Buffer.from(`%PDF-1.4\n${'1 0 obj\n'.repeat(300_000)}`, 'latin1');
  const { ms } = cronometrarPdf(() => extrairTexto(hostil));
  assert.ok(ms < 1000, `levou ${ms.toFixed(0)} ms com 300 mil aberturas sem fechamento; o teto é 1000 ms`);
});

test('AUD-011: 300 mil aberturas e UM endobj lá no fim também não custam uma busca cada', () => {
  const hostil = Buffer.from(`%PDF-1.4\n${'1 0 obj\n'.repeat(300_000)}endobj\n`, 'latin1');
  const { ms } = cronometrarPdf(() => extrairTexto(hostil));
  assert.ok(ms < 2000, `levou ${ms.toFixed(0)} ms com 300 mil aberturas e um fechamento; o teto é 2000 ms`);
});

test('AUD-011: milhares de objetos com `stream` e sem `endstream` não releem o arquivo a cada um (revisão final, I1)', () => {
  // 430 KB disto levavam 2,1 s, e dobrar quadruplicava.
  const hostil = Buffer.from(`%PDF-1.4\n${'1 0 obj\nstream\nendobj\n'.repeat(80_000)}`, 'latin1');
  const { ms } = cronometrarPdf(() => extrairTexto(hostil));
  assert.ok(ms < 1000, `levou ${ms.toFixed(0)} ms com 80 mil streams sem fechamento; o teto é 1000 ms`);
});
