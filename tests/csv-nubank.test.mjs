import test from 'node:test';
import assert from 'node:assert/strict';
import { aplicar, lerCsv, proporMapeamento, tipoCsv } from '../src/importadores/csv.mjs';
import { naturezaDe } from '../src/importadores/natureza.mjs';
import { inspecionar, previsualizar } from '../src/dominio/importacao.mjs';

const cartao = { tipo: 'cartao_credito' };

function faturaCsv(descricaoDoCredito, delimitador = ',') {
  const valor = texto => delimitador === ',' ? '"' + texto + '"' : texto;
  return [
    ['date', 'title', 'amount'],
    ...Array.from({ length: 33 }, (_, i) => ['2026-11-12', 'Compra sintética ' + (i + 1), valor((i + 1) + ',47')]),
    ['2026-11-13', descricaoDoCredito, valor('- 1.234,56')],
  ].map(linha => linha.join(delimitador)).join('\r\n');
}

test('CSV de fatura mantém os centavos, inverte os sinais e distingue compras de pagamentos e estornos', () => {
  for (const [rotulo, natureza, delimitador] of [
    ['Pagamento recebido', 'pagamento_fatura', ','],
    ['Estorno de compra', 'estorno', ','],
    ['Pagamento recebido', 'pagamento_fatura', ';'],
  ]) {
    const lido = lerCsv(faturaCsv(rotulo, delimitador));
    assert.equal(tipoCsv(lido.linhas), 'fatura');
    const { mapeamento, temCabecalho } = proporMapeamento(lido.linhas);
    assert.deepEqual(mapeamento, { data: 0, descricao: 1, valor: 2 });
    assert.equal(temCabecalho, true);
    const { movimentos, rejeitadas } = aplicar(lido.linhas, {
      mapeamento, temCabecalho, inverterSinal: true, numerosLinhas: lido.numerosLinhas,
    });
    assert.deepEqual(rejeitadas, []);
    assert.deepEqual(movimentos.map(m => m.valor_centavos), [
      ...Array.from({ length: 33 }, (_, i) => -((i + 1) * 100 + 47)), 123456,
    ]);
    assert.ok(movimentos.slice(0, -1).every(m => naturezaDe(m, cartao) === 'compra'));
    const credito = movimentos.at(-1);
    assert.equal(naturezaDe(credito, cartao), natureza);
    assert.equal(credito.referencia.linha, 35);
  }
});

test('a prévia aceita o cartão e rejeita a conta Nubank de mesmo nome', async () => {
  const contas = [
    { conta_id: 1, tipo: 'conta_corrente', nome: 'Nubank' },
    { conta_id: 2, tipo: 'cartao_credito', nome: 'Nubank', dia_fechamento: 10, dia_vencimento: 17 },
  ];
  const arquivo = {
    arquivo_id: 7, nome: 'arquivo-sintetico.csv', conteudo: Buffer.from(faturaCsv('Pagamento recebido')),
    hash_arquivo: 'arquivo-sintetico', expira_em: '2026-12-20T00:00:00Z',
  };
  const db = {
    async um(sql, [id]) {
      if (sql.includes('from contas where')) return contas.find(c => c.conta_id === id);
      if (sql.includes('from arquivos_importados')) return arquivo;
      if (sql.includes('from configuracoes')) return { valor: 91 };
      if (sql.includes('from categorizacao_aprendida')) return null;
      throw new Error('Consulta fora da fixture: ' + sql);
    },
    async todos(sql) {
      return sql.includes('from contas') ? contas : [];
    },
  };
  const agora = new Date('2026-12-08T12:00:00Z');
  const inspecao = await inspecionar(db, arquivo.arquivo_id, { agora });
  assert.equal(inspecao.formato_provavel, 'csv_fatura');
  const parametros = { arquivoId: arquivo.arquivo_id, formato: inspecao.formato_provavel, agora };
  await assert.rejects(previsualizar(db, { ...parametros, contaId: 1 }), {
    campo: 'conta_id', message: 'escolha um cartão para fatura ou uma conta para extrato',
  });
  const previa = await previsualizar(db, { ...parametros, contaId: 2 });
  assert.equal(previa.conta.conta_id, 2);
  assert.equal(previa.resumo.total, 34);
  assert.equal(previa.requer_revisao, false);
  assert.deepEqual(previa.itens.slice(-1).map(item => [item.valor_centavos, item.natureza]), [
    [123456, 'pagamento_fatura'],
  ]);
});
