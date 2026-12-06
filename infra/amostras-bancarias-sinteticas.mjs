// Dados inteiramente inventados. Estes leiautes exercitam os leitores comuns;
// não são cópias de exportações oficiais nem comprovam disponibilidade no banco.
import { pdfFatura } from './ensaiar-comprovantes.mjs';

export const bancosSinteticos = [
  { nome: 'Bradesco', id: 'bradesco', codigo: '237', csv: 'separado', data: '02/12/2026' },
  { nome: 'Caixa', id: 'caixa', codigo: '104', csv: 'tabulado', data: '02-12-2026' },
  { nome: 'C6 Bank', id: 'c6', codigo: '336', csv: 'iso', data: '2026-12-02' },
  { nome: 'Santander', id: 'santander', codigo: '033', csv: 'latino', data: '02/12/26' },
];

function csv(banco, fatura) {
  const descricoes = fatura
    ? ['Mercado Ipe', 'Oficina Arara 1/3', 'Estorno Mercado Ipe']
    : ['Pix recebido Arara', 'Compra no debito Mercado Ipe', 'Tarifa mensal'];
  const valores = fatura ? ['25,40', '10,60', '-5,00'] : ['1500,00', '-25,40', '-10,60'];
  let texto;
  if (banco.csv === 'separado' && !fatura) {
    texto = 'Data;Histórico;Crédito;Débito;Documento\n' + descricoes.map((d, i) =>
      `${banco.data};${d};${i ? '' : valores[i]};${i ? valores[i].slice(1) : ''};SYN-${i}`).join('\n');
    return { dados: Buffer.from(texto + '\n'), opcoes: { mapeamento: { data: 0, descricao: 1, entrada: 2, saida: 3, identificador: 4 } } };
  }
  const delimitador = banco.csv === 'tabulado' ? '\t' : banco.csv === 'iso' ? ',' : ';';
  const cabecalho = banco.csv === 'iso' ? ['Date', 'Description', 'Amount', 'ID'] : ['Data', 'Estabelecimento', 'Valor', 'Código'];
  texto = [cabecalho.join(delimitador), ...descricoes.map((d, i) => [banco.data, d,
    banco.csv === 'iso' ? valores[i].replace(',', '.') : valores[i], `SYN-${i}`].join(delimitador))].join('\n') + '\n';
  return { dados: Buffer.from((banco.csv === 'iso' ? '\uFEFF' : '') + texto, banco.csv === 'latino' ? 'latin1' : 'utf8'), opcoes: {} };
}

function ofx(banco, fatura) {
  const xml = ['caixa', 'santander'].includes(banco.id);
  const tag = (k, v) => `<${k}>${v}${xml ? `</${k}>` : ''}`;
  const descricoes = fatura
    ? ['Mercado Ipe', 'Oficina Arara 1/3', 'Estorno Mercado Ipe']
    : ['Pix recebido Arara', 'Compra no debito Mercado Ipe', 'Tarifa mensal'];
  const valores = fatura ? ['-25.40', '-10.60', '5.00'] : ['1500.00', '-25.40', '-10.60'];
  const bloco = fatura ? 'CCSTMTRS' : 'STMTRS';
  const texto = (xml ? '<?xml version="1.0" encoding="UTF-8"?>\n' : 'OFXHEADER:100\nDATA:OFXSGML\nVERSION:102\nCHARSET:1252\n\n')
    + `<OFX><${bloco}>` + tag('CURDEF', 'BRL')
    + `<${fatura ? 'CCACCTFROM' : 'BANKACCTFROM'}>` + tag('BANKID', banco.codigo) + tag('ACCTID', 'SYN-0001')
    + `</${fatura ? 'CCACCTFROM' : 'BANKACCTFROM'}><BANKTRANLIST>`
    + tag('DTSTART', '20261201') + tag('DTEND', '20261231')
    + descricoes.map((d, i) => '<STMTTRN>' + tag('TRNTYPE', Number(valores[i]) > 0 ? 'CREDIT' : 'DEBIT')
      + tag('DTPOSTED', '20261202120000[-3:BRT]') + tag('TRNAMT', valores[i])
      + tag('FITID', `SYN-${banco.id}-${fatura}-${i}`) + tag('MEMO', d) + '</STMTTRN>').join('')
    + '</BANKTRANLIST><LEDGERBAL>' + tag('BALAMT', fatura ? '-31.00' : '1564.00')
    + tag('DTASOF', '20261231') + `</LEDGERBAL></${bloco}></OFX>`;
  return Buffer.from(texto, xml ? 'utf8' : 'latin1');
}

export function amostrasDoBanco(banco) {
  const extrato = ['EXTRATO DE CONTA', banco.nome + ' - AMOSTRA SINTETICA',
    'Periodo: 01/12/2026 a 31/12/2026', 'Saldo inicial 100,00', 'Total de entradas 1.500,00',
    'Total de saidas 36,00', 'Saldo final 1.564,00',
    '02/12/2026 Pix recebido Arara +1.500,00', '02/12/2026 Compra no debito Mercado Ipe -25,40',
    '02/12/2026 Tarifa mensal -10,60'];
  const fatura = ['FATURA 12/2026', banco.nome + ' - AMOSTRA SINTETICA',
    '02/12/2026 Mercado Ipe 25,40', '02/12/2026 Oficina Arara 1/3 10,60',
    '02/12/2026 Estorno Mercado Ipe -5,00', 'Total da fatura 31,00'];
  return [false, true].flatMap(cartao => {
    const tipo = cartao ? 'fatura' : 'extrato';
    const linhas = cartao ? fatura : extrato;
    return [
      ...[false, true].map(ocr => ({
        chave: `${tipo}-pdf-${ocr ? 'ocr' : 'texto'}`, nome: `${banco.id}-${tipo}-${ocr ? 'ocr' : 'texto'}.pdf`,
        dados: pdfFatura(ocr, linhas), formato: cartao ? 'pdf_fatura' : 'pdf_conta', ocr,
      })),
      { chave: `${tipo}-csv`, nome: `${banco.id}-arquivo-${cartao ? '002' : '001'}.csv`, ...csv(banco, cartao), formato: cartao ? 'csv_fatura' : 'csv_conta' },
      { chave: `${tipo}-ofx`, nome: `${banco.id}-${tipo}.ofx`, dados: ofx(banco, cartao), formato: 'ofx' },
    ].map(caso => ({ ...caso, cartao, tipo, valores: cartao ? [-2540, -1060, 500] : [150000, -2540, -1060],
      opcoes: { ...(caso.opcoes ?? {}), ...(cartao ? { mes_referencia: '2026-12' } : {}) } }));
  });
}
