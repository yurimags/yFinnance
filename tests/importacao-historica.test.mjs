/**
 * IMPORTAÇÃO HISTÓRICA POR ARQUIVO — etapa 3.
 *
 * Vários meses de fatura e de extrato da mesma pessoa, importados juntos, e as
 * regras que um histórico real põe à prova:
 *
 *   - extrato com salário, Pix recebido, Pix enviado e compra no débito;
 *   - transferência entre contas próprias, pareada com a outra perna;
 *   - compra parcelada em três faturas, sem que a 2/3 vire "duplicada" da 1/3;
 *   - estorno ligado à compra original;
 *   - pagamento de fatura, vindo pelo cartão, pela conta, ou pelos dois, sem
 *     dobrar a despesa das compras;
 *   - extratos sobrepostos, reimportação e desfazer por lote.
 *
 * ⚠️ Nenhum valor, nome ou identificador vem de extrato real (restrição 5).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {
  bancoMigrado, fecharBanco, contaCorrente, cartao, lancar, servidorDeTeste,
} from './ajuda.mjs';
import { montarMultipart } from '../infra/fixture-hospedado.mjs';
import * as importacao from '../src/dominio/importacao.mjs';
import * as faturas from '../src/dominio/faturas.mjs';
import { verificar } from '../src/dominio/invariantes.mjs';
import { naturezaDe } from '../src/importadores/natureza.mjs';

// ---------------------------------------------------------------------------
// Fixtures sintéticas
// ---------------------------------------------------------------------------

/** O mesmo PDF mínimo de `pdf-fatura.test.mjs`: um `Tj` por linha, FlateDecode. */
function pdfSintetico(linhas) {
  const conteudo = ['BT', '/F1 10 Tf', '12 TL', '50 750 Td']
    .concat(linhas.map((l) => `(${l.replace(/([()\\])/g, '\\$1')}) Tj T*`))
    .concat(['ET'])
    .join('\n');
  const dados = zlib.deflateSync(Buffer.from(conteudo, 'latin1'));
  return Buffer.concat([
    Buffer.from('%PDF-1.4\n', 'latin1'),
    Buffer.from('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n', 'latin1'),
    Buffer.from('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n', 'latin1'),
    Buffer.from('3 0 obj\n<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>\nendobj\n', 'latin1'),
    Buffer.from(`4 0 obj\n<< /Length ${dados.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'),
    dados,
    Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1'),
  ]);
}

// Cartão com fechamento dia 20 e vencimento dia 27 (o padrão de `cartao()`).
// A parcela repete a data da compra original em toda fatura, como muitos
// bancos fazem: é o caso que derrubaria um dedupe sem o número da parcela.
const FATURA_JAN = pdfSintetico([
  'BANCO SINTETICO', 'Fatura 01/2026', 'Vencimento 27/01/2026',
  '05/01 MERCADO SABIA 200,00',
  '10/01 LOJA ARARA 1/3 300,00',
  '12/01 FARMACIA IPE 50,00',
]);
const FATURA_FEV = pdfSintetico([
  'BANCO SINTETICO', 'Fatura 02/2026', 'Vencimento 27/02/2026',
  '27/01 PAGAMENTO RECEBIDO -550,00',
  '10/01 LOJA ARARA 2/3 300,00',
  '03/02 POSTO CANELA 150,00',
  '08/02 ESTORNO FARMACIA IPE -50,00',
]);
const FATURA_MAR = pdfSintetico([
  'BANCO SINTETICO', 'Fatura 03/2026', 'Vencimento 27/03/2026',
  '10/01 LOJA ARARA 3/3 300,00',
  '15/03 RESTAURANTE CEDRO 80,00',
]);

const ofx = (linhas) => `OFXHEADER:100
DATA:OFXSGML
VERSION:102
ENCODING:USASCII
CHARSET:1252

<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL
<BANKACCTFROM><BANKID>999<ACCTID>00001<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST>
${linhas.map(([tipo, data, valor, fitid, memo]) => `<STMTTRN><TRNTYPE>${tipo}<DTPOSTED>${data}<TRNAMT>${valor}<FITID>${fitid}<MEMO>${memo}</STMTTRN>`).join('\n')}
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>
`;

// Dois extratos que se sobrepõem em fevereiro (a padaria aparece nos dois).
const EXTRATO_JAN_FEV = ofx([
  ['CREDIT', '20260105', '5000.00', 'E001', 'SALARIO EMPRESA SINTETICA'],
  ['CREDIT', '20260108', '120.00', 'E002', 'PIX RECEBIDO MARIA SINTETICA'],
  ['DEBIT', '20260115', '-80.00', 'E003', 'PIX ENVIADO JOAO SINTETICO'],
  ['DEBIT', '20260127', '-550.00', 'E004', 'PAG FATURA CARTAO ARARA'],
  ['DEBIT', '20260202', '-1000.00', 'E005', 'TED TRANSF RESERVA JATOBA'],
  ['DEBIT', '20260210', '-25.00', 'E006', 'COMPRA DEBITO PADARIA'],
]);
const EXTRATO_FEV_MAR = ofx([
  ['DEBIT', '20260210', '-25.00', 'E006', 'COMPRA DEBITO PADARIA'],
  ['DEBIT', '20260227', '-400.00', 'E007', 'PAGAMENTO FATURA ARARA'],
  ['CREDIT', '20260305', '200.00', 'E008', 'PIX RECEBIDO ANA SINTETICA'],
]);

async function enviar(db, nome, conteudo) {
  const r = await importacao.guardarArquivo(db, {
    nome, conteudo: Buffer.isBuffer(conteudo) ? conteudo : Buffer.from(conteudo, 'utf8'),
  });
  return r.arquivo_id;
}

/** Prévia e confirmação de tudo o que a prévia deixa importar. */
async function importarTudo(db, { arquivoIds, contaId, formato, escolhas = {} }) {
  const previa = await importacao.previsualizar(db, { arquivoIds, contaId, formato, escolhas });
  const aceitos = previa.itens.filter((i) => i.situacao !== 'duplicada').map((i) => i.hash_dedupe);
  const r = aceitos.length === 0 ? null : await importacao.confirmar(db, {
    formato, contaId, itens: previa.itens, hashesAceitos: aceitos, arquivos: previa.arquivos, escolhas,
  });
  return { previa, r };
}

const n = (v) => (v === null || v === undefined ? v : Number(v));
const porDescricao = async (db, texto) => db.um(
  'select * from v_transacoes where descricao_original like $1 order by transacao_id limit 1', [`%${texto}%`],
);
async function invariantesOk(db, etapa) {
  const r = await verificar(db);
  assert.ok(r.ok, `${etapa}: ${JSON.stringify(r.problemas, null, 1)}`);
}

// ---------------------------------------------------------------------------
// Natureza das linhas
// ---------------------------------------------------------------------------

test('natureza: Pix, TED, pagamento de fatura, estorno e parcela', () => {
  const corrente = { tipo: 'conta_corrente' };
  const card = { tipo: 'cartao_credito' };
  const l = (descricao_original, valor_centavos, extra = {}) => ({ descricao_original, valor_centavos, ...extra });

  assert.equal(naturezaDe(l('PIX RECEBIDO MARIA', 100), corrente), 'pix_recebido');
  assert.equal(naturezaDe(l('Pix enviado - João', -100), corrente), 'pix_enviado');
  assert.equal(naturezaDe(l('TED TRANSF RESERVA', -100), corrente), 'transferencia');
  assert.equal(naturezaDe(l('QUALQUER', -100, { metodo: 'transferencia_interna' }), corrente), 'transferencia');
  assert.equal(naturezaDe(l('PAG FATURA CARTAO ARARA', -100), corrente), 'pagamento_fatura');
  assert.equal(naturezaDe(l('Pagamento de fatura', -100), corrente), 'pagamento_fatura');
  assert.equal(naturezaDe(l('PGTO CARTAO CREDITO', -100), corrente), 'pagamento_fatura');
  assert.equal(naturezaDe(l('PAGAMENTO DE BOLETO LUZ', -100), corrente), 'debito', 'boleto não é fatura de cartão');
  assert.equal(naturezaDe(l('ESTORNO TARIFA', 100), corrente), 'estorno');
  assert.equal(naturezaDe(l('SALARIO', 100), corrente), 'credito');

  assert.equal(naturezaDe(l('PAGAMENTO RECEBIDO', 100), card), 'pagamento_fatura');
  assert.equal(naturezaDe(l('ESTORNO LOJA', 100), card), 'estorno');
  assert.equal(naturezaDe(l('LOJA CREDITO AVULSO', 100), card), 'credito');
  assert.equal(naturezaDe(l('LOJA 2/3', -100, { parcela_numero: 2 }), card), 'parcela');
  assert.equal(naturezaDe(l('MERCADO', -100), card), 'compra');
});

// ---------------------------------------------------------------------------
// O histórico inteiro, de ponta a ponta
// ---------------------------------------------------------------------------

test('HISTÓRICO: três faturas e dois extratos, sem duplicar parcela, estorno nem pagamento', async () => {
  const db = await bancoMigrado();
  try {
    const corrente = await contaCorrente(db, 'Conta Ipê');
    const reserva = await contaCorrente(db, 'Reserva Jatobá', { tipo: 'poupanca' });
    const arara = await cartao(db, 'Cartão Arara');

    // A outra perna da TED já está na reserva, lançada à mão.
    const entradaReserva = await lancar(db, reserva.conta_id, '2026-02-02', 'TRANSFERENCIA RECEBIDA CONTA IPE', '1.000,00');

    // --- 1. três faturas, numa prévia só -----------------------------------
    const pdfs = [
      await enviar(db, 'fatura-2026-01.pdf', FATURA_JAN),
      await enviar(db, 'fatura-2026-02.pdf', FATURA_FEV),
      await enviar(db, 'fatura-2026-03.pdf', FATURA_MAR),
    ];
    const previaCartao = await importacao.previsualizar(db, {
      arquivoIds: pdfs, contaId: arara.conta_id, formato: 'pdf_fatura',
    });

    assert.equal(previaCartao.arquivos.length, 3);
    assert.deepEqual(previaCartao.arquivos.map((a) => a.meta.mesReferencia), ['2026-01', '2026-02', '2026-03']);
    assert.equal(previaCartao.resumo.total, 9);
    assert.equal(previaCartao.resumo.duplicadas, 0, 'nenhuma parcela pode sair "duplicada" da anterior');

    const parcelas = previaCartao.itens.filter((i) => i.natureza === 'parcela');
    assert.deepEqual(parcelas.map((i) => [i.parcela_numero, i.mes_fatura, i.data_gravada]), [
      [1, '2026-01', '2026-01-10'],
      [2, '2026-02', '2026-02-10'],
      [3, '2026-03', '2026-03-10'],
    ], 'a parcela cai na fatura que a cobra, no mesmo dia do mês');
    assert.equal(new Set(previaCartao.itens.map((i) => i.hash_dedupe)).size, 9);

    const estorno = previaCartao.itens.find((i) => i.natureza === 'estorno');
    assert.equal(estorno.vinculo?.tipo, 'estorno');
    assert.equal(previaCartao.itens[estorno.vinculo.indice].descricao_original, 'FARMACIA IPE');

    const pagamentoNoCartao = previaCartao.itens.find((i) => i.natureza === 'pagamento_fatura');
    assert.equal(pagamentoNoCartao.valor_centavos, 55000);
    assert.equal(pagamentoNoCartao.vinculo, null, 'duas contas podem ter pago: sem escolha, não há vínculo');
    assert.equal(pagamentoNoCartao.opcoes.length, 2);

    assert.deepEqual(previaCartao.meses.map((m) => m.mes), ['2026-01', '2026-02', '2026-03']);
    assert.deepEqual(previaCartao.lacunas, []);
    assert.equal(previaCartao.totais.importaveis.saidas_centavos, -138000);
    assert.equal(previaCartao.totais.importaveis.entradas_centavos, 60000);

    const rCartao = await importacao.confirmar(db, {
      formato: 'pdf_fatura', contaId: arara.conta_id, itens: previaCartao.itens,
      hashesAceitos: previaCartao.itens.map((i) => i.hash_dedupe), arquivos: previaCartao.arquivos,
    });
    assert.equal(rCartao.lotes.length, 3, 'um lote por fatura, para desfazer uma de cada vez');
    assert.equal(rCartao.gravadas, 9);
    assert.equal(rCartao.vinculos.estornos, 1);

    const totalDaFatura = async (mes) => n((await db.um(
      'select total_centavos from v_faturas where conta_id = $1 and mes_referencia = $2', [arara.conta_id, mes],
    )).total_centavos);
    assert.equal(await totalDaFatura('2026-01'), -55000);
    assert.equal(await totalDaFatura('2026-02'), -40000, '300 + 150 - 50 do estorno');
    assert.equal(await totalDaFatura('2026-03'), -38000);

    const farmacia = await porDescricao(db, 'FARMACIA IPE');
    const estornoGravado = await porDescricao(db, 'ESTORNO FARMACIA');
    assert.equal(n(estornoGravado.estorno_de_id), n(farmacia.transacao_id));

    const orfa = await porDescricao(db, 'PAGAMENTO RECEBIDO');
    assert.equal(orfa.categoria_tipo, 'transferencia');
    assert.equal(n(orfa.conta_no_resultado), 0, 'o pagamento não entra no resultado nem sem par');
    await invariantesOk(db, 'depois das faturas');

    // Reimportar as três faturas não grava nada.
    const repetidas = await importacao.previsualizar(db, {
      arquivoIds: pdfs, contaId: arara.conta_id, formato: 'pdf_fatura',
    });
    assert.equal(repetidas.resumo.duplicadas, 9);
    assert.equal(repetidas.arquivos.every((a) => a.ja_importado.length === 1), true);

    // --- 2. dois extratos sobrepostos, numa prévia só -----------------------
    const extratos = [
      await enviar(db, 'extrato-jan-fev.ofx', EXTRATO_JAN_FEV),
      await enviar(db, 'extrato-fev-mar.ofx', EXTRATO_FEV_MAR),
    ];
    const previaConta = await importacao.previsualizar(db, {
      arquivoIds: extratos, contaId: corrente.conta_id, formato: 'ofx',
    });
    assert.deepEqual(previaConta.periodo, { inicio: '2026-01-05', fim: '2026-03-05' });
    assert.deepEqual(previaConta.meses.map((m) => m.mes), ['2026-01', '2026-02', '2026-03']);
    assert.equal(previaConta.resumo.duplicadas, 1, 'a padaria repetida no segundo extrato');
    assert.match(previaConta.itens.find((i) => i.situacao === 'duplicada').motivo, /repetida dentro do próprio lote/);
    assert.equal(previaConta.naturezas.pix_recebido, 2);
    assert.equal(previaConta.naturezas.pix_enviado, 1);
    assert.equal(previaConta.naturezas.pagamento_fatura, 2);
    assert.equal(previaConta.totais.importaveis.entradas_centavos, 532000);
    assert.equal(previaConta.totais.importaveis.saidas_centavos, -205500);

    const pagJan = previaConta.itens.find((i) => i.descricao_original === 'PAG FATURA CARTAO ARARA');
    assert.equal(pagJan.vinculo.tipo, 'pagamento_fatura');
    assert.equal(pagJan.vinculo.conta_id, arara.conta_id);
    assert.equal(pagJan.vinculo.mes_referencia, '2026-01');
    assert.equal(pagJan.vinculo.transacao_id, n(orfa.transacao_id), 'completa a perna que a fatura deixou');

    const pagFev = previaConta.itens.find((i) => i.descricao_original === 'PAGAMENTO FATURA ARARA');
    assert.equal(pagFev.vinculo.mes_referencia, '2026-02');
    assert.equal(pagFev.vinculo.transacao_id, null, 'sem perna no cartão, a importação cria a entrada');

    const ted = previaConta.itens.find((i) => i.natureza === 'transferencia');
    assert.equal(ted.vinculo.tipo, 'transferencia');
    assert.equal(ted.vinculo.transacao_id, n(entradaReserva.transacao_id));

    const pixEnviado = previaConta.itens.find((i) => i.natureza === 'pix_enviado');
    assert.equal(pixEnviado.vinculo, null, 'Pix para terceiro continua despesa');
    assert.equal(pixEnviado.metodo, 'pix');

    const rConta = await importacao.confirmar(db, {
      formato: 'ofx', contaId: corrente.conta_id, itens: previaConta.itens,
      hashesAceitos: previaConta.itens.filter((i) => i.situacao !== 'duplicada').map((i) => i.hash_dedupe),
      arquivos: previaConta.arquivos,
    });
    assert.equal(rConta.lotes.length, 2);
    assert.equal(rConta.gravadas, 8);
    assert.deepEqual(rConta.vinculos, { pagamentos_de_fatura: 2, transferencias: 1, estornos: 0 });

    // ⛔ O ponto da etapa: o pagamento não dobra a despesa. No resultado ficam
    // só salário, Pix, padaria e as compras do cartão com o estorno.
    const resultado = n((await db.um(
      'select coalesce(sum(valor_centavos), 0)::bigint s from v_transacoes where conta_no_resultado = 1',
    )).s);
    assert.equal(resultado, 500000 + 12000 + 20000 - 8000 - 2500 - 138000 + 5000);
    const fora = await db.todos(
      `select descricao_original from v_transacoes where conta_no_resultado = 0 order by transacao_id`,
    );
    assert.equal(fora.length, 6, 'duas pernas por pagamento de fatura, mais as duas da TED');

    // O saldo do cartão é a fatura de março, a única em aberto: o pagamento de
    // janeiro entrou uma vez só, mesmo tendo vindo pelos dois arquivos.
    const saldoCartao = n((await db.um(
      'select coalesce(sum(valor_centavos), 0)::bigint s from transacoes where conta_id = $1', [arara.conta_id],
    )).s);
    assert.equal(saldoCartao, -38000);

    const faturaJan = await db.um('select * from faturas where conta_id = $1 and mes_referencia = $2', [arara.conta_id, '2026-01']);
    assert.equal(n(faturaJan.pagamento_transacao_id), n((await porDescricao(db, 'PAG FATURA CARTAO')).transacao_id));
    assert.equal(n(faturaJan.total_pago_centavos), 55000);
    const listadas = await faturas.listar(db, { contaId: arara.conta_id, hoje: '2026-03-30' });
    const status = Object.fromEntries(listadas.map((f) => [f.mes_referencia, f.status]));
    assert.equal(status['2026-01'], 'paga');
    assert.equal(status['2026-02'], 'paga');

    const reserva2 = await db.um('select transferencia_par_id from transacoes where transacao_id = $1', [entradaReserva.transacao_id]);
    assert.equal(n(reserva2.transferencia_par_id), n((await porDescricao(db, 'TED TRANSF')).transacao_id));
    await invariantesOk(db, 'depois dos extratos');

    // Reimportar os extratos não grava nada, nem pagamento.
    const outraVez = await importacao.previsualizar(db, {
      arquivoIds: extratos, contaId: corrente.conta_id, formato: 'ofx',
    });
    assert.equal(outraVez.resumo.duplicadas, outraVez.resumo.total);

    // --- 3. desfazer por lote ------------------------------------------------
    const [loteJanFev, loteFevMar] = rConta.lotes;
    const d1 = await importacao.desfazer(db, loteJanFev.lote_id);
    assert.equal(d1.removidas, 6);
    assert.equal(d1.pagamentos_desfeitos, 1);
    assert.equal(d1.pares_soltos, 2, 'a perna do cartão e a entrada da reserva ficam soltas');
    const orfaDeNovo = await db.um('select * from transacoes where transacao_id = $1', [orfa.transacao_id]);
    assert.equal(orfaDeNovo.transferencia_par_id, null);
    assert.equal(orfaDeNovo.pagamento_de_fatura_id, null);
    const faturaJanDepois = await db.um('select * from faturas where fatura_id = $1', [faturaJan.fatura_id]);
    assert.equal(faturaJanDepois.pagamento_transacao_id, null);
    assert.equal(n(faturaJanDepois.total_pago_centavos), 0);
    assert.equal((await db.um('select transferencia_par_id from transacoes where transacao_id = $1', [entradaReserva.transacao_id])).transferencia_par_id, null);
    await invariantesOk(db, 'depois de desfazer o primeiro extrato');

    const d2 = await importacao.desfazer(db, loteFevMar.lote_id);
    assert.equal(d2.removidas, 3, 'Pix, pagamento e a entrada que ele criou no cartão');
    assert.equal(d2.pagamentos_desfeitos, 1);
    assert.equal(n((await db.um(
      'select coalesce(sum(valor_centavos), 0)::bigint s from transacoes where conta_id = $1', [arara.conta_id],
    )).s), -138000 + 5000 + 55000, 'volta ao que as faturas trouxeram');
    await invariantesOk(db, 'depois de desfazer os dois extratos');

    // Desfazer a fatura de fevereiro leva o estorno, a parcela e o pagamento órfão.
    const dFev = await importacao.desfazer(db, rCartao.lotes[1].lote_id);
    assert.equal(dFev.removidas, 4);
    assert.equal(await totalDaFatura('2026-02'), 0);
    assert.equal(await totalDaFatura('2026-01'), -55000, 'a compra original do estorno continua');
    await invariantesOk(db, 'depois de desfazer a fatura de fevereiro');

    // E reimportar o extrato desfeito volta a parear.
    const { r: deNovo } = await importarTudo(db, { arquivoIds: [extratos[0]], contaId: corrente.conta_id, formato: 'ofx' });
    assert.equal(deNovo.gravadas, 6);
    assert.equal(deNovo.vinculos.transferencias, 1);
    await invariantesOk(db, 'depois de reimportar');
  } finally {
    await fecharBanco(db);
  }
});

test('pagamento pela conta antes da fatura: a fatura depois não conta o pagamento de novo', async () => {
  const db = await bancoMigrado();
  try {
    const corrente = await contaCorrente(db, 'Conta Ipê');
    const arara = await cartao(db, 'Cartão Arara');

    const extrato = await enviar(db, 'extrato.ofx', ofx([
      ['DEBIT', '20260127', '-550.00', 'P001', 'PAG FATURA CARTAO ARARA'],
    ]));
    const { r: rConta } = await importarTudo(db, { arquivoIds: [extrato], contaId: corrente.conta_id, formato: 'ofx' });
    assert.equal(rConta.vinculos.pagamentos_de_fatura, 1, 'um cartão só: o vínculo é automático');

    // A fatura de fevereiro traz o mesmo pagamento: ele já existe no cartão.
    const fatura = await enviar(db, 'fatura.pdf', FATURA_FEV);
    const previa = await importacao.previsualizar(db, { arquivoIds: [fatura], contaId: arara.conta_id, formato: 'pdf_fatura' });
    const pagamento = previa.itens.find((i) => i.natureza === 'pagamento_fatura');
    assert.equal(pagamento.situacao, 'duplicada');
    assert.match(pagamento.motivo, /pagamento de fatura já registrado/);
    await invariantesOk(db, 'pagamento pela conta');
  } finally {
    await fecharBanco(db);
  }
});

test('o titular escolhe a conta que pagou, ou recusa o vínculo', async () => {
  const db = await bancoMigrado();
  try {
    const corrente = await contaCorrente(db, 'Conta Ipê');
    await contaCorrente(db, 'Reserva Jatobá', { tipo: 'poupanca' });
    const arara = await cartao(db, 'Cartão Arara');
    const fatura = await enviar(db, 'fatura.pdf', FATURA_FEV);

    const previa = await importacao.previsualizar(db, { arquivoIds: [fatura], contaId: arara.conta_id, formato: 'pdf_fatura' });
    const hash = previa.itens.find((i) => i.natureza === 'pagamento_fatura').hash_dedupe;

    const escolhida = await importacao.previsualizar(db, {
      arquivoIds: [fatura], contaId: arara.conta_id, formato: 'pdf_fatura',
      escolhas: { [hash]: { conta_id: corrente.conta_id } },
    });
    const pag = escolhida.itens.find((i) => i.hash_dedupe === hash);
    assert.equal(pag.vinculo.conta_id, corrente.conta_id);
    assert.equal(pag.vinculo.mes_referencia, '2026-01');

    const r = await importacao.confirmar(db, {
      formato: 'pdf_fatura', contaId: arara.conta_id, itens: escolhida.itens,
      hashesAceitos: escolhida.itens.map((i) => i.hash_dedupe), arquivos: escolhida.arquivos,
      escolhas: { [hash]: { conta_id: corrente.conta_id } },
    });
    assert.equal(r.vinculos.pagamentos_de_fatura, 1);
    const saida = await db.um(
      'select * from v_transacoes where conta_id = $1 and pagamento_de_fatura_id is not null', [corrente.conta_id],
    );
    assert.equal(n(saida.valor_centavos), -55000);
    assert.equal(n(saida.conta_no_resultado), 0);

    // Um vínculo pedido pelo cliente para uma conta que não pode ser a origem
    // (o próprio cartão) é ignorado: quem decide vínculo é o servidor.
    const recusada = await importacao.previsualizar(db, {
      arquivoIds: [fatura], contaId: arara.conta_id, formato: 'pdf_fatura',
      escolhas: { [hash]: { conta_id: arara.conta_id } },
    });
    assert.equal(recusada.itens.find((i) => i.hash_dedupe === hash).situacao, 'duplicada');
    await invariantesOk(db, 'escolha da conta');
  } finally {
    await fecharBanco(db);
  }
});

test('transferência com duas candidatas igualmente perto não é pareada no chute', async () => {
  const db = await bancoMigrado();
  try {
    const corrente = await contaCorrente(db, 'Conta Ipê');
    const a = await contaCorrente(db, 'Reserva A', { tipo: 'poupanca' });
    const b = await contaCorrente(db, 'Reserva B', { tipo: 'poupanca' });
    await lancar(db, a.conta_id, '2026-02-02', 'TRANSFERENCIA RECEBIDA', '300,00');
    await lancar(db, b.conta_id, '2026-02-02', 'TRANSFERENCIA RECEBIDA', '300,00');

    const extrato = await enviar(db, 'extrato.ofx', ofx([
      ['DEBIT', '20260202', '-300.00', 'T001', 'TED TRANSF PROPRIA'],
    ]));
    const previa = await importacao.previsualizar(db, { arquivoIds: [extrato], contaId: corrente.conta_id, formato: 'ofx' });
    assert.equal(previa.itens[0].vinculo, null);
    assert.match(previa.itens[0].motivo, /2 lançamentos noutras contas/);
  } finally {
    await fecharBanco(db);
  }
});

test('HTTP: vários CSVs numa prévia, um lote por arquivo, desfazer um só', async () => {
  const s = await servidorDeTeste();
  try {
    const conta = await s.pedir('/api/contas', {
      metodo: 'POST',
      corpo: { nome: 'Corrente', tipo: 'conta_corrente', data_saldo_inicial: '2026-01-01' },
    });
    const contaId = conta.corpo.conta_id;
    const subir = async (nome, conteudo) => {
      const m = montarMultipart({ arquivos: [{ campo: 'arquivo', nome, tipo: 'text/csv', conteudo }] });
      const r = await s.pedir('/api/importar/upload', { metodo: 'POST', corpoCru: m.corpo, tipo: m.tipo });
      assert.equal(r.status, 201, JSON.stringify(r.corpo));
      return r.corpo.arquivo_id;
    };
    const jan = await subir('extrato-jan.csv', 'Data;Histórico;Valor\n05/01/2026;PIX RECEBIDO SINTETICO;100,00\n20/01/2026;MERCADO SINTETICO;-40,00\n');
    const mar = await subir('extrato-mar.csv', 'Data;Histórico;Valor\n05/03/2026;PIX ENVIADO SINTETICO;-30,00\n');

    const previa = await s.pedir('/api/importar/previa', {
      metodo: 'POST', corpo: { arquivo_ids: [jan, mar], conta_id: contaId, formato: 'csv_conta' },
    });
    assert.equal(previa.status, 200, JSON.stringify(previa.corpo));
    assert.equal(previa.corpo.arquivos.length, 2);
    assert.deepEqual(previa.corpo.lacunas, ['2026-02'], 'fevereiro não veio em nenhum arquivo');
    assert.equal(previa.corpo.totais.importaveis.liquido_centavos, 3000);

    const confirmado = await s.pedir('/api/importar/confirmar', {
      metodo: 'POST',
      corpo: {
        formato: 'csv_conta', conta_id: contaId, itens: previa.corpo.itens, arquivos: previa.corpo.arquivos,
        hashes_aceitos: previa.corpo.itens.map((i) => i.hash_dedupe),
      },
    });
    assert.equal(confirmado.status, 201, JSON.stringify(confirmado.corpo));
    assert.equal(confirmado.corpo.lotes.length, 2);

    const desfeito = await s.pedir(`/api/importar/lotes/${confirmado.corpo.lotes[1].lote_id}`, { metodo: 'DELETE' });
    assert.equal(desfeito.status, 200);
    assert.equal(desfeito.corpo.removidas, 1);
    const lista = await s.pedir('/api/transacoes');
    assert.equal(lista.status, 200);
    const descricoes = lista.corpo.linhas.map((t) => t.descricao_original).sort();
    assert.deepEqual(descricoes, ['MERCADO SINTETICO', 'PIX RECEBIDO SINTETICO']);
  } finally {
    await s.fechar();
  }
});
