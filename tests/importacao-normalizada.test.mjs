import test from 'node:test';
import assert from 'node:assert/strict';
import { servidorDeTeste } from './ajuda.mjs';
import { montarMultipart } from '../infra/fixture-hospedado.mjs';
import { pdfFatura } from '../infra/ensaiar-comprovantes.mjs';
import { lerPdfDocumento } from '../src/importadores/pdf-documento.mjs';

const EXTRATO = [
  'EXTRATO DE CONTA', 'Periodo: 01/12/2026 a 05/12/2026',
  'Saldo inicial R$ 1.000,00', 'Total de entradas R$ 100,00', 'Total de saidas R$ 20,00', 'Saldo final R$ 1.080,00',
  '01 DEZ 2026 Total de entradas 100,00', 'Pix recebido Arara 100,00',
  '02 DEZ 2026 Total de saidas 20,00', 'Compra no debito Mercado Ipe 20,00',
];
const FATURA = [
  'FATURA 12/2026', 'Esta e a sua fatura de R$ 30,00',
  '01 DEZ 2026 Mercado Ipe R$ 20,00', '02 DEZ 2026 Oficina Arara', 'R$ 10,00',
];
const CSV_CONTA = 'Data,Valor,Identificador,Descrição\n2026-12-01,100.00,SYN-X,Pix recebido Arara\n'
  + '2026-12-02,-20.00,SYN-X,Compra no debito Mercado Ipe\n';
const CSV_FATURA = 'date,title,amount,id\n2026-12-01,Mercado Ipe,20.00,SYN-F\n2026-12-02,Oficina Arara,10.00,SYN-F\n';
const OFX = '<OFX><STMTRS><CURDEF>BRL<BANKTRANLIST><DTSTART>20261201<DTEND>20261205'
  + '<STMTTRN><DTPOSTED>20261201<TRNAMT>100.00<FITID>OFX-A<MEMO>Pix recebido Arara</STMTTRN>'
  + '<STMTTRN><DTPOSTED>20261202<TRNAMT>-20.00<FITID>OFX-B<MEMO>Compra no debito Mercado Ipe</STMTTRN>'
  + '</BANKTRANLIST><LEDGERBAL><BALAMT>1080.00<DTASOF>20261205</LEDGERBAL></STMTRS></OFX>';

async function alvo(s, cartao) {
  const r = await s.pedir('/api/contas', {
    metodo: 'POST',
    corpo: {
      nome: cartao ? 'Cartão Arara' : 'Conta Ipê', tipo: cartao ? 'cartao_credito' : 'conta_corrente',
      data_saldo_inicial: '2026-12-01', ...(cartao ? { dia_fechamento: 20, dia_vencimento: 27 } : {}),
    },
  });
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  return r.corpo.conta_id;
}

async function enviar(s, nome, conteudo) {
  const tipo = nome.endsWith('.pdf') ? 'application/pdf' : 'text/plain';
  const m = montarMultipart({ arquivos: [{ campo: 'arquivo', nome, tipo, conteudo }] });
  const r = await s.pedir('/api/importar/upload', { metodo: 'POST', corpoCru: m.corpo, tipo: m.tipo });
  assert.equal(r.status, 201, JSON.stringify(r.corpo));
  return r.corpo.arquivo_id;
}

const postar = (s, rota, corpo) => s.pedir('/api/importar/' + rota, { metodo: 'POST', corpo });
const hashes = (p) => p.itens.filter((i) => i.situacao !== 'duplicada').map((i) => i.hash_dedupe);

async function previa(s, corpo) {
  const r = await postar(s, 'previa', corpo);
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  return r.corpo;
}

async function desfazer(s, resultado, quantidade) {
  const r = await s.pedir('/api/importar/lotes/' + resultado.lote_id, { metodo: 'DELETE' });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.equal(r.corpo.removidas, quantidade);
}

test('Nubank sintético: prévia, gravação, reenvio e reversão de extrato e fatura por formato', async (t) => {
  const s = await servidorDeTeste();
  t.after(() => s.fechar());
  const conta = await alvo(s, false);
  const cartao = await alvo(s, true);
  for (const caso of [
    { nome: 'movimentos.pdf', dados: pdfFatura(false, EXTRATO), formato: 'pdf_conta', conciliacoes: 3, valores: [10000, -2000] },
    { nome: 'documento.pdf', dados: pdfFatura(false, FATURA), formato: 'pdf_fatura', conciliacoes: 1, valores: [-2000, -1000] },
    { nome: 'fatura-escaneada.pdf', dados: pdfFatura(true), formato: 'pdf_fatura', conciliacoes: 1, valores: [-2140, -9780, -1520], ocr: true },
    { nome: 'extrato-escaneado.pdf', dados: pdfFatura(true, [
      'EXTRATO DE CONTA', 'Saldo inicial 100,00', 'Saldo final 80,00', '02/12/2026 Mercado Ipe -20,00',
    ]), formato: 'pdf_conta', conciliacoes: 1, valores: [-2000], ocr: true },
    { nome: 'movimentos.csv', dados: CSV_CONTA, formato: 'csv_conta', valores: [10000, -2000] },
    { nome: 'arquivo-001.csv', dados: CSV_FATURA, formato: 'csv_fatura', valores: [-2000, -1000] },
    { nome: 'movimentos.ofx', dados: OFX, formato: 'ofx', valores: [10000, -2000] },
  ]) {
    await t.test(caso.nome, async () => {
      const arquivoId = await enviar(s, caso.nome, caso.dados);
      const fatura = caso.formato.includes('fatura');
      if (!caso.ocr && caso.formato !== 'ofx') {
        const i = await postar(s, 'inspecionar', { arquivo_id: arquivoId });
        assert.equal(i.status, 200, JSON.stringify(i.corpo));
        assert.equal(i.corpo.formato_provavel, caso.formato);
      }
      const parametros = { arquivo_ids: [arquivoId], conta_id: fatura ? cartao : conta, formato: caso.formato };
      const p = await previa(s, parametros);
      const { documento, meta } = p.arquivos[0];
      assert.equal(documento.tipo, fatura ? 'fatura' : 'extrato');
      assert.equal(documento.moeda, 'BRL');
      assert.deepEqual(p.itens.map((i) => i.valor_centavos), caso.valores);
      assert.equal(new Set(hashes(p)).size, caso.valores.length);
      assert.ok(p.itens.every((i) => i.referencia.linha > 0));
      assert.equal(documento.conciliacao.length, caso.conciliacoes ?? 0);
      assert.ok(documento.conciliacao.every((c) => c.coincide));
      if (caso.formato.startsWith('pdf_')) assert.ok(p.itens.every((i) => i.referencia.pagina === 1));
      if (caso.ocr) assert.equal(meta.leitura, 'ocr');
      assert.equal(p.requer_revisao, Boolean(caso.ocr));

      const c = await postar(s, 'confirmar', { ...parametros, hashes_aceitos: hashes(p), revisado: Boolean(caso.ocr) });
      assert.equal(c.status, 201, JSON.stringify(c.corpo));
      assert.equal(c.corpo.gravadas, caso.valores.length);
      const reenvio = await enviar(s, caso.nome, caso.dados);
      const repetida = await previa(s, { ...parametros, arquivo_ids: [reenvio] });
      assert.equal(repetida.resumo.duplicadas, caso.valores.length);
      await desfazer(s, c.corpo, caso.valores.length);
      assert.equal((await previa(s, parametros)).resumo.novas, caso.valores.length);
    });
  }
});

test('correção de campo ilegível reconcilia saídas e saldo antes de confirmar', async (t) => {
  const s = await servidorDeTeste();
  t.after(() => s.fechar());
  const dados = pdfFatura(false, EXTRATO.map((l) => l.replace('Mercado Ipe 20,00', 'Mercado Ipe R$ ???')));
  const id = await enviar(s, 'saldo.pdf', dados);
  const parametros = { arquivo_id: id, conta_id: await alvo(s, false), formato: 'pdf_conta' };
  const p = await previa(s, parametros);
  const d = p.arquivos[0].documento;
  const [linha] = d.ilegiveis;
  assert.deepEqual(linha.campos, ['valor_centavos']);
  assert.equal(linha.valor_centavos, null);
  assert.equal(d.conciliacao.find((c) => c.campo === 'saldo_final_centavos').diferenca_centavos, 2000);
  const c = await postar(s, 'confirmar', { ...parametros, hashes_aceitos: hashes(p), itens: [] });
  assert.equal(c.status, 409);
  assert.equal((await s.pedir('/api/transacoes')).corpo.total, 0);

  const revisoes = { [id]: { ['1:' + linha.referencia.linha]: { valor_centavos: -2000 } } };
  const corrigida = await previa(s, { ...parametros, revisoes });
  assert.equal(corrigida.requer_revisao, false);
  assert.ok(corrigida.arquivos[0].documento.conciliacao.every((r) => r.coincide));
  assert.ok(corrigida.itens[1].categoria_sugerida?.nome);
  const confirmada = await postar(s, 'confirmar', { ...parametros, revisoes, hashes_aceitos: hashes(corrigida) });
  assert.equal(confirmada.status, 201, JSON.stringify(confirmada.corpo));
  assert.equal((await s.pedir('/api/transacoes')).corpo.total, 2);
  await desfazer(s, confirmada.corpo, 2);
});

test('linha ausente exige revisão mesmo quando todas as linhas encontradas estão legíveis', async (t) => {
  const s = await servidorDeTeste();
  t.after(() => s.fechar());
  const id = await enviar(s, 'fatura.pdf', pdfFatura(false, FATURA.slice(0, 3)));
  const parametros = { arquivo_id: id, conta_id: await alvo(s, true), formato: 'pdf_fatura' };
  const p = await previa(s, parametros);
  const d = p.arquivos[0].documento;
  assert.deepEqual(d.ilegiveis, []);
  assert.equal(d.conciliacao[0].diferenca_centavos, -1000);
  const c = await postar(s, 'confirmar', { ...parametros, hashes_aceitos: hashes(p) });
  assert.equal(c.status, 409);
  const revisada = await postar(s, 'confirmar', { ...parametros, hashes_aceitos: hashes(p), revisado: true });
  assert.equal(revisada.status, 201, JSON.stringify(revisada.corpo));
  await desfazer(s, revisada.corpo, 1);
});

test('confirmações concorrentes de CSV e OFX com IDs diferentes gravam cada movimento uma vez', async (t) => {
  const s = await servidorDeTeste();
  t.after(() => s.fechar());
  const conta_id = await alvo(s, false);
  const formatos = [
    { conta_id, formato: 'csv_conta', arquivo_id: await enviar(s, 'movimentos.csv', CSV_CONTA) },
    { conta_id, formato: 'ofx', arquivo_id: await enviar(s, 'movimentos.ofx', OFX) },
  ];
  const previsualizados = await Promise.all(formatos.map((params) => previa(s, params)));
  const resultados = await Promise.all(formatos.map((params, i) => postar(s, 'confirmar', {
    ...params, hashes_aceitos: hashes(previsualizados[i]),
  })));
  assert.deepEqual(resultados.map((r) => r.status).sort(), [201, 409]);
  const outraVez = await Promise.all(formatos.map((params) => previa(s, params)));
  for (const [i, p] of outraVez.entries()) {
    assert.equal(p.resumo.novas, 0);
    assert.ok(p.itens.every(item => item.situacao === 'duplicada' || item.duplicidade?.pendente));
    const escolhas = Object.fromEntries(p.itens.filter(item => item.duplicidade?.pendente)
      .map(item => [item.chave_revisao, { duplicidade: 'repetida' }]));
    assert.equal((await previa(s, { ...formatos[i], escolhas })).resumo.duplicadas, 2);
  }
  assert.equal((await s.pedir('/api/transacoes')).corpo.total, 2);
  await desfazer(s, resultados.find((r) => r.status === 201).corpo, 2);
  assert.equal((await s.pedir('/api/transacoes')).corpo.total, 0);
});

test('leitura assistida só aceita valores inteiros e referências reais, mantém campos locais', async () => {
  const bytes = pdfFatura(false, ['FATURA 12/2026', '02 DEZ 2026 Oficina Arara R$ ???']);
  const r = await lerPdfDocumento(bytes, { tipo: 'fatura' });
  const [local] = r.movimentos;
  const proposta = {
    tipo: 'fatura', moeda: 'BRL',
    movimentos: [{ ...local, data: '2026-12-05', valor_centavos: -1000 }],
  };
  const ler = (saida) => lerPdfDocumento(bytes, { tipo: 'fatura', leituraAssistida: async () => saida });
  const aceito = await ler(proposta);
  assert.equal(aceito.movimentos[0].valor_centavos, -1000);
  assert.equal(aceito.movimentos[0].data, '2026-12-02');
  assert.match(aceito.pendencias.join(' '), /propôs estes lançamentos/);

  for (const invalido of [
    { ...local, valor_centavos: -10.5 },
    { ...local, valor_centavos: -1000, referencia: { pagina: 9, linha: 9 } },
    { ...local, data: '2026-02-30', valor_centavos: -1000 },
  ]) {
    const resultado = await ler({ ...proposta, movimentos: [invalido] });
    assert.deepEqual(resultado.movimentos, r.movimentos);
    assert.match(resultado.pendencias.join(' '), /falhou na validação/);
  }
});
