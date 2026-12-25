import test from 'node:test';
import assert from 'node:assert/strict';
import { atenderTextoFinanceiro, podePrepararPrevia } from '../src/dominio/chat-financeiro.mjs';

const dia = '2026-12-22';

test('valor e período isolados não indicam despesa, em qualquer ordem', () => {
  for (const periodo of ['este mês', 'essa semana', 'no mês passado', 'na semana que vem',
    'no ultimo mes', 'em dezembro', 'este ano', 'ano anterior', 'por mês', 'neste ano', 'this month', 'last week', 'next year',
    'in December', 'January', 'in the month of February']) {
    for (const texto of ['10 reais ' + periodo, periodo + ' R$ 10,50']) {
      assert.equal(podePrepararPrevia(texto, dia), false, texto);
    }
  }
});

test('prévia preserva o estabelecimento e as declarações explícitas', () => {
  for (const texto of ['10 reais no posto de gasolina', 'R$ 10,50 na padaria', 'mercado 20 ontem',
    '10 reais na padaria Maio', '10 at May Bakery',
    '10 reais neste mês na padaria', 'gastei 10 reais este mês', 'registre 10 reais esta semana']) {
    assert.equal(podePrepararPrevia(texto, dia), true, texto);
  }
});

test('sem IA, o chat não prepara despesas a partir de períodos ambíguos', async t => {
  const anterior = process.env.YF_TELEGRAM_CHAT_IA;
  t.after(() => {
    if (anterior === undefined) delete process.env.YF_TELEGRAM_CHAT_IA;
    else process.env.YF_TELEGRAM_CHAT_IA = anterior;
  });
  process.env.YF_TELEGRAM_CHAT_IA = '0';
  const atender = texto => atenderTextoFinanceiro(null, { texto, dia, idioma: 'pt-BR' });
  for (const texto of ['150 este mes', '100 reais este ano', 'R$ 50 no ultimo mes', '150 em dezembro',
    '150 in December', 'December 150']) {
    assert.equal((await atender(texto)).tipo, 'indisponivel', texto);
  }
  assert.equal((await atender('10 reais no posto de gasolina')).tipo, 'lancamento');
  assert.deepEqual(await atender('/lancar 150 em dezembro'), { tipo: 'lancamento', texto: '150 em dezembro' });
});
