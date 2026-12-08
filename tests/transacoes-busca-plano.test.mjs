import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoMigrado, fecharBanco, contaCorrente, categoriaPorNome } from './ajuda.mjs';
import { transacao } from '../src/core/banco.mjs';
import * as transacoes from '../src/dominio/transacoes.mjs';

async function cenario(t) {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const zeta = await contaCorrente(db, 'Zeta');
  const alfa = await contaCorrente(db, 'Alfa');
  const mercado = await categoriaPorNome(db, 'Mercado');
  const restaurante = await categoriaPorNome(db, 'Restaurante');
  const criar = (conta, categoria, dia, caixa, descricao) => transacoes.criar(db, {
    conta_id: conta.conta_id, categoria_id: categoria.categoria_id,
    data: `2026-12-${dia}`, data_caixa: `2026-12-${caixa}`,
    descricao, valor_centavos: -Number(dia) * 100,
  });
  const a = await criar(zeta, mercado, '01', '10', 'Padaria São João');
  const b = await criar(alfa, restaurante, '02', '05', 'Padaria do café');
  await criar(alfa, mercado, '03', '05', 'Outro estabelecimento');
  const c = await criar(alfa, mercado, '04', '11', 'Padaria do bairro');
  return { db, alfa, mercado, a: a.transacao_id, b: b.transacao_id, c: c.transacao_id };
}

function filtrosFts(plano) {
  const encontrados = [];
  const visitar = no => {
    for (const campo of ['Filter', 'Index Cond', 'Recheck Cond']) {
      if (no[campo]?.includes('@@')) encontrados.push({ campo, condicao: no[campo], loops: no['Actual Loops'] });
    }
    for (const filho of no.Plans ?? []) visitar(filho);
  };
  visitar(plano);
  return encontrados;
}

test('FTS: página e total avaliam o predicado uma única vez no plano real do Postgres', async t => {
  const { db } = await cenario(t);
  const consultas = [];
  const originais = { todos: db.todos, um: db.um };
  for (const metodo of Object.keys(originais)) db[metodo] = async function (sql, params = []) {
    const r = await originais[metodo].call(this, sql, params);
    if (Array.isArray(r) && r.some(l => 'descricao_original' in l && 'transacao_id' in l)) {
      assert.ok(r.length <= 1, `a página filtrada trouxe ${r.length} lançamentos antes de paginar em JS`);
    }
    consultas.push({ sql, params });
    return r;
  };
  let r;
  try { r = await transacoes.listar(db, { busca: 'padar', limite: 1 }); }
  finally { for (const metodo of Object.keys(originais)) db[metodo] = originais[metodo]; }
  assert.equal(r.total, 3);
  assert.equal(r.linhas.length, 1);
  const avaliacoes = [];
  for (const q of consultas) {
    const plano = (await db.todos('explain (analyze, format json) ' + q.sql, q.params))[0]['QUERY PLAN'][0].Plan;
    avaliacoes.push(...filtrosFts(plano));
  }
  assert.equal(avaliacoes.length, 1,
    `o plano repetiu a busca cifrada entre página e total: ${JSON.stringify(avaliacoes)}`);
});

test('FTS: total continua correto com página vazia, filtros compostos e ordenação por joins', async t => {
  const { db, alfa, mercado, a, b, c } = await cenario(t);
  for (const [ordenar_por, esperado] of [
    ['conta', [b, c, a]], ['categoria', [a, c, b]], ['data_caixa', [b, a, c]],
  ]) {
    const r = await transacoes.listar(db, { busca: 'padária', ordenar_por, ordem: 'asc', limite: 2, deslocamento: 1 });
    assert.equal(r.total, 3);
    assert.deepEqual(r.linhas.map(l => l.transacao_id), esperado.slice(1, 3));
    for (const linha of r.linhas) {
      assert.equal(linha.busca, undefined);
      assert.ok(!Object.keys(linha).some(chave => chave.startsWith('__yf_')), 'metadado interno vazou na linha');
    }
  }
  const composto = await transacoes.listar(db, { busca: 'padaria', conta_id: alfa.conta_id,
    categoria_id: mercado.categoria_id, regime: 'caixa', de: '2026-12-11', ate: '2026-12-11' });
  assert.equal(composto.total, 1);
  assert.deepEqual(composto.linhas.map(l => l.transacao_id), [c]);
  for (const [filtro, total] of [[{ busca: 'padaria', deslocamento: 99 }, 3], [{ busca: 'inexistente' }, 0]]) {
    const vazio = await transacoes.listar(db, filtro);
    assert.equal(vazio.total, total);
    assert.deepEqual(vazio.linhas, []);
  }
});

test('FTS: materialização preserva RLS sob yf_runtime e não devolve total de outro escopo', async t => {
  const { db } = await cenario(t);
  const outro = await bancoMigrado();
  t.after(() => fecharBanco(outro));
  await transacao(db, async b => {
    await b.executar('set local role yf_runtime');
    assert.equal((await transacoes.listar(b, { busca: 'padaria' })).total, 3);
    await b.um("select set_config('yf.escopo',$1,true)", [outro.schema]);
    const r = await transacoes.listar(b, { busca: 'padaria' });
    assert.equal(r.total, 0);
    assert.deepEqual(r.linhas, []);
  });
});

test('intervalo de competência mantém a página, o total e o escopo ao adiar as junções', async t => {
  const { db, b } = await cenario(t);
  const filtro = { de: '2026-12-01', ate: '2026-12-03', sentido: 'saida', conciliado: '0', limite: 1, deslocamento: 1 };
  await transacao(db, async bd => {
    await bd.executar('set local role yf_runtime');
    const pagina = await transacoes.listar(bd, filtro);
    const completa = await transacoes.listar(bd, filtro, { incluirTotais: true });
    assert.equal(pagina.total, 3);
    assert.deepEqual(pagina.linhas.map(linha => linha.transacao_id), [b]);
    assert.deepEqual(pagina.linhas, completa.linhas);
    const vazio = await transacoes.listar(bd, { ...filtro, deslocamento: 9 });
    assert.equal(vazio.total, 3);
    assert.deepEqual(vazio.linhas, []);
    await bd.um("select set_config('yf.escopo','tenant_teste-escopo-incompativel',true)");
    const outro = await transacoes.listar(bd, filtro);
    assert.equal(outro.total, 0);
    assert.deepEqual(outro.linhas, []);
  });
});


test('página e totais HTTP usam um único recorte SQL, inclusive vazio e OFFSET além do fim', async t => {
  const { db } = await cenario(t);
  for (const [filtro, quantidade, resultado] of [
    [{ limite: 2 }, 4, -1000],
    [{ busca: 'padaria', limite: 2 }, 3, -700],
    [{ busca: 'inexistente', limite: 2 }, 0, 0],
    [{ deslocamento: 99, limite: 2 }, 4, -1000],
  ]) {
    const esperados = await transacoes.totais(db, filtro);
    const consultas = [];
    const original = db.todos;
    db.todos = async function (sql, params) {
      const linhas = await original.call(this, sql, params);
      if (linhas.some(l => 'descricao_original' in l)) assert.ok(linhas.length <= filtro.limite);
      consultas.push({ sql, params });
      return linhas;
    };
    let pagina;
    try { pagina = await transacoes.listar(db, filtro, { incluirTotais: true }); }
    finally { db.todos = original; }
    assert.equal(pagina.total, quantidade);
    assert.equal(pagina.totais.resultado, resultado);
    assert.deepEqual(pagina.totais, esperados);
    assert.ok(pagina.linhas.every(l => !Object.keys(l).some(k => k.startsWith('__yf_'))));
    const principais = consultas.filter(q => /from v_transacoes/i.test(q.sql));
    assert.equal(principais.length, 1, 'a resposta não pode reler o conjunto para somar');
    if (filtro.busca) {
      const q = principais[0];
      const plano = (await db.todos('explain (analyze, format json) ' + q.sql, q.params))[0]['QUERY PLAN'][0].Plan;
      assert.equal(filtrosFts(plano).length, 1, 'FTS não pode se repetir entre página e totais');
    }
  }
  await transacao(db, async b => {
    await b.executar('set local role yf_runtime');
    await b.um("select set_config('yf.escopo','tenant_teste-escopo-incompativel',true)");
    const r = await transacoes.listar(b, { busca: 'padaria' }, { incluirTotais: true });
    assert.equal(r.total, 0);
    assert.equal(r.totais.quantidade, 0);
    assert.equal(r.totais.resultado, 0);
    assert.deepEqual(r.linhas, []);
  });
});
