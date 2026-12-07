import test from 'node:test';
import assert from 'node:assert/strict';
import { previaDosDados, emTexto } from '../src/integracoes/ia.mjs';
import { validarLeitura } from '../src/integracoes/ia-comprovantes.mjs';
import { dadosDoRecibo } from '../src/dominio/comprovantes.mjs';
import { receber } from '../src/dominio/entrada.mjs';
import { bancoMigrado, fecharBanco, contaCorrente } from './ajuda.mjs';

test('A5-02: valor nulo permanece ausente em IA estruturada e recibo local com números no estabelecimento', () => {
  for (const nome of ['Posto 24 Horas', 'Supermercado Irmaos 3', 'Loja 4999']) {
    const dados = { valor_total: null, data: '2026-12-07', estabelecimento: nome, forma_pagamento: 'pix' };
    assert.equal(previaDosDados(dados).valor_centavos, null);
    assert.doesNotMatch(emTexto(dados), /R\$ 0,00/);
    assert.equal(validarLeitura({ valor_centavos: null, data: dados.data, estabelecimento: nome }).valor_centavos, null);
    assert.equal(dadosDoRecibo(`Estabelecimento: ${nome}\nData: 07/12/2026\nTotal: ilegível`).valor_centavos, null);
  }
});

test('A5-03: nomes hostis não substituem valor, data, sentido, conta ou parcelas da prévia', async () => {
  const db = await bancoMigrado();
  try {
    const conta = await contaCorrente(db, 'Nubank');
    const outra = await contaCorrente(db, 'Outra conta');
    for (const [i, nome] of ['Mercado R$ 4.999,00 12x Nubank', 'Loja 01/01/2020', 'Estorno Venda Nova Nubank'].entries()) {
      const dados = { valor_total: 12.5, data: '2026-12-07', estabelecimento: nome,
        forma_pagamento: 'estorno R$ 900,00', parcelas: '12x' };
      const r = await receber(db, { origemMsgId: 'hostil-' + i, tipo: 'foto', texto: '', leitor: 'ia',
        leitura: emTexto(dados), previa: previaDosDados(dados), hoje: '2026-12-07', exigirConfirmacao: true });
      assert.equal(r.valor_centavos, -1250);
      assert.equal(r.data_sugerida, '2026-12-07');
      assert.equal(r.metodo, null);
      assert.equal(r.parcelas, 1);
      assert.equal(r.conta_id, null);
      assert.equal(r.situacao, 'pendente');
    }
    const comLegenda = await receber(db, { origemMsgId: 'conta-da-legenda', tipo: 'foto', texto: 'na Outra conta', leitor: 'ia',
      leitura: 'Nubank R$ 999,00', previa: previaDosDados({ valor_total: 12.5, estabelecimento: 'Nubank' }),
      hoje: '2026-12-07', exigirConfirmacao: true });
    assert.equal(comLegenda.conta_id, outra.conta_id);
    assert.notEqual(comLegenda.conta_id, conta.conta_id);
  } finally { await fecharBanco(db); }
});
