import test from 'node:test';
import assert from 'node:assert/strict';
import { categoriaPorNome, contaCorrente, servidorDeTeste } from './ajuda.mjs';

test('base protegida reúne os dados iniciais com a mesma semântica das rotas individuais', async (t) => {
  const srv = await servidorDeTeste({ openFinanceFicticio: true });
  t.after(() => srv.fechar());

  assert.equal((await srv.pedir('/api/base', { semAuth: true })).status, 401);

  const conta = await contaCorrente(srv.db);
  const categoria = await categoriaPorNome(srv.db, 'Mercado');
  const lancamento = await srv.pedir('/api/transacoes', {
    metodo: 'POST',
    corpo: { conta_id: conta.conta_id, data: '2026-01-02', descricao: 'Compra sintética', valor_centavos: -1200 },
  });
  assert.equal(lancamento.status, 201);
  await srv.db.executar('update contas set arquivada = 1 where conta_id = $1', [conta.conta_id]);
  await srv.db.executar('update categorias set arquivada = 1 where categoria_id = $1', [categoria.categoria_id]);

  const base = await srv.pedir('/api/base');
  const contas = await srv.pedir('/api/contas?arquivadas=1');
  const categorias = await srv.pedir('/api/categorias?arquivadas=1');
  const estado = await srv.pedir('/api/estado');
  for (const resposta of [base, contas, categorias, estado]) assert.equal(resposta.status, 200);

  assert.ok(contas.corpo.contas.some((item) => item.conta_id === conta.conta_id && item.arquivada === 1));
  assert.ok(categorias.corpo.categorias.some((item) => item.categoria_id === categoria.categoria_id && item.arquivada === 1));
  assert.equal(estado.corpo.banco.linhas.transacoes, 1);
  assert.deepEqual(base.corpo, {
    contas: contas.corpo.contas,
    consolidado: contas.corpo.consolidado,
    categorias: categorias.corpo.categorias,
    arvore: categorias.corpo.arvore,
    configuracoes: estado.corpo.configuracoes,
    open_finance_disponivel: estado.corpo.open_finance_disponivel,
    banco: { linhas: { transacoes: estado.corpo.banco.linhas.transacoes } },
  });
});
