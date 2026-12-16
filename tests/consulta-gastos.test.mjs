import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoMigrado, categoriaPorNome, contaCorrente, fecharBanco, lancar } from './ajuda.mjs';
import { criar as criarCategoria } from '../src/dominio/categorias.mjs';
import { executarConsultaDeGastos } from '../src/dominio/consulta-gastos.mjs';

const NOVEMBRO = { de: '2026-11-01', ate: '2026-11-30' };
const OUTUBRO = { deAnterior: '2026-10-01', ateAnterior: '2026-10-31' };

test('consultas reutilizam o recorte do Extrato por competência e exibem fatos por moeda', async t => {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const brl = await contaCorrente(db, 'Conta em reais');
  const usd = await contaCorrente(db, 'Conta em dólares', { moeda: 'USD' });
  const mercado = await categoriaPorNome(db, 'Mercado');
  const alimentacao = await categoriaPorNome(db, 'Alimentação');
  const outroGrupo = await criarCategoria(db, { nome: 'Outro grupo', tipo: 'despesa' });
  for (const [pai, valor] of [[alimentacao, -400], [outroGrupo, -600]]) {
    const feira = await criarCategoria(db, { nome: 'Feira de domingo', tipo: 'despesa', categoria_pai_id: pai.categoria_id });
    await lancar(db, brl.conta_id, '2026-12-03', 'Compra de ' + pai.nome, valor, { categoria_id: feira.categoria_id });
  }
  const compras = [
    [brl, '2026-11-30', 'Compra com caixa em dezembro', -2450, { categoria_id: mercado.categoria_id, contraparte: 'Mercádo Norte', data_caixa: '2026-12-01' }],
    [brl, '2026-11-11', 'Outra compra', -1500, { categoria_id: mercado.categoria_id, contraparte: 'mercado norte' }],
    [brl, '2026-11-01', 'Maior gasto em reais', -30000, {}],
    [usd, '2026-11-02', 'Maior gasto em dólares', -70000, {}],
    [usd, '2026-11-30', 'Compra em dólar', -1800, { categoria_id: mercado.categoria_id, contraparte: 'Mercado Norte' }],
    [brl, '2026-11-09', 'Transferência interna', -200000, { metodo: 'transferencia_interna' }],
    [brl, '2026-11-09', 'Receita', 300000, {}],
    [brl, '2026-10-31', 'Gasto em outubro', -1000, { categoria_id: mercado.categoria_id, contraparte: 'Mercado Norte' }],
    [brl, '2026-12-01', 'Fora do recorte', -500000, { categoria_id: mercado.categoria_id }],
  ];
  for (const [conta, data, descricao, valor, extra] of compras) {
    await lancar(db, conta.conta_id, data, descricao, valor, extra);
  }
  const consultar = (ferramenta, opcoes = {}, idioma) => executarConsultaDeGastos(db, {
    ferramenta, ...NOVEMBRO, deAnterior: null, ateAnterior: null, categoria: null, destinatario: null, limite: 5, ...opcoes,
  }, idioma);
  const textoDe = async (ferramenta, opcoes) => {
    const resultado = await consultar(ferramenta, opcoes);
    assert.equal(resultado.estado, 'ok');
    return resultado.texto;
  };

  await t.test('total inclui as duas datas-limite e exclui receita e transferência', async () => {
    const texto = await textoDe('total');
    assert.match(texto, /01\/11\/2026 a 30\/11\/2026/);
    assert.match(texto, /R\$ 339,50/);
    assert.match(texto, /USD 718,00/);
    assert.doesNotMatch(texto, /Transferência|Fora do recorte/);
  });

  await t.test('filtro pelo nome da categoria inclui os gastos das filhas', async () => {
    const texto = await textoDe('total', { categoria: 'alimentacao' });
    assert.match(texto, /Alimentação/);
    assert.match(texto, /R\$ 39,50/);
    assert.match(texto, /USD 18,00/);
    assert.doesNotMatch(texto, /339,50|718,00/);
    for (const categoria of ['Feira de domingo', 'Categoria inexistente']) {
      assert.deepEqual(await consultar('total', { categoria }), { estado: 'esclarecer', motivo: 'categoria' });
    }
    const qualificado = await textoDe('total', {
      categoria: 'Alimentacao > Feira de domingo', de: '2026-12-03', ate: '2026-12-03',
    });
    assert.match(qualificado, /R\$ 4,00/);
    assert.doesNotMatch(qualificado, /R\$ (6,00|10,00)/);
  });

  await t.test('ranking mantém a maior despesa de cada moeda e respeita o limite por moeda', async () => {
    const texto = await textoDe('maiores', { limite: 1 });
    assert.match(texto, /Maior gasto em reais[^\n]*R\$ 300,00/);
    assert.match(texto, /Maior gasto em dólares[^\n]*USD 700,00/);
    assert.doesNotMatch(texto, /Transferência|Compra com caixa|Outra compra/);
  });

  await t.test('inglês localiza o ranking e preserva valores por moeda e descrições do Extrato', async () => {
    const { estado, texto } = await consultar('maiores', { limite: 1 }, 'en-US');
    assert.equal(estado, 'ok');
    assert.match(texto, /Largest expenses from 11\/01\/2026 to 11\/30\/2026/);
    assert.doesNotMatch(texto, /Accrual basis/i);
    assert.match(texto, /11\/01\/2026 · Maior gasto em reais — R\$300\.00/);
    assert.match(texto, /11\/02\/2026 · Maior gasto em dólares — USD 700\.00/);
    assert.match(texto, /Up to 1 item per currency/);
  });

  await t.test('agrupamentos mantêm a hierarquia de categorias e a contraparte canônica', async () => {
    const categorias = await textoDe('por_categoria');
    assert.match(categorias, /Alimentação[^\n]*R\$ 39,50/);
    assert.match(categorias, /Sem categoria[^\n]*USD 700,00/);
    const destinatarios = await textoDe('por_destinatario', { destinatario: 'mercado norte' });
    assert.match(destinatarios, /R\$ 39,50/);
    assert.match(destinatarios, /USD 18,00/);
    assert.doesNotMatch(destinatarios, /300,00|700,00/);
  });

  await t.test('comparação com recortes sobrepostos calcula cada período de forma independente', async () => {
    const texto = await textoDe('comparar', {
      ...OUTUBRO, ateAnterior: '2026-11-01',
    });
    assert.match(texto, /01\/11\/2026 a 30\/11\/2026/);
    assert.match(texto, /01\/10\/2026 a 01\/11\/2026/);
    assert.match(texto, /R\$ 339,50[^\n]*R\$ 310,00/);
    assert.match(texto, /USD 718,00[^\n]*USD 0,00/);
  });
});
