import test from 'node:test';
import assert from 'node:assert/strict';
import { checarEntrega, conferirBanco } from '../src/http/checagem-entrega.mjs';
import { DIR_MIGRATIONS_REGISTRO, DIR_MIGRATIONS_TENANT, listarArquivos } from '../src/core/migracoes.mjs';

const chave = 'a'.repeat(64);
const env = { CONTEXT: 'production', YF_AMBIENTE: 'homologacao', YF_VERIFICACAO_ENTREGA: chave };
const origem = 'https://yfinnance-hml.ytech.app.br';
function pedido(dominio = origem, valor = chave, method = 'POST') {
  return new Request(dominio + '/api/interno/entrega', { method, headers: { 'x-yf-entrega': valor } });
}

test('domínio, contexto, método e credencial inválidos nunca consultam o banco', async () => {
  let consultas = 0;
  for (const [req, config] of [
    [pedido(origem, '')], [pedido(origem, 'b'.repeat(64))], [pedido(origem, chave, 'GET')],
    [new Request(origem + '/api/saude', pedido())],
    [new Request(origem + '/api/interno/entrega?extra=1', pedido())],
    [pedido('https://yfinnance.ytech.app.br')], [pedido(), { ...env, YF_VERIFICACAO_ENTREGA: undefined }],
    [pedido(), { ...env, CONTEXT: 'deploy-preview' }],
  ]) {
    const r = await checarEntrega(req, config ?? env, () => ++consultas);
    assert.equal(r.status, 404);
    assert.deepEqual(await r.json(), { ok: false });
  }
  assert.equal(consultas, 0);
});

test('retorna apenas o estado sem cache, mesmo diante de erro interno', async () => {
  for (const [dominio, ambiente, major] of [[origem, 'homologacao', 18], ['https://yfinnance.ytech.app.br', 'producao', 17]]) {
    for (const resultado of [true, false, new Error('detalhes privados')]) {
      let versao;
      const r = await checarEntrega(pedido(dominio), { ...env, YF_AMBIENTE: ambiente }, v => {
        versao = v;
        if (resultado instanceof Error) throw resultado;
        return resultado;
      });
      assert.equal(versao, major);
      assert.equal(r.status, resultado === true ? 200 : 503);
      assert.equal(r.headers.get('cache-control'), 'no-store');
      assert.deepEqual(await r.json(), { ok: resultado === true });
    }
  }
});

test('confere todos os históricos em transação de leitura e bloqueia divergência', async () => {
  for (const falha of [null, 'capacidade', 'registro', 'tenant_dois']) {
    let escopo;
    const consultas = [];
    const cliente = {
      async query(sql, args) {
        consultas.push(sql);
        if (sql.includes("set_config('yf.escopo'")) escopo = args[1];
        if (sql.includes('pg_stat_activity')) return { rows: [{ ok: falha !== 'capacidade' }] };
        if (sql.includes('select nspname')) return { rows: [{ nspname: 'tenant_um1' }, { nspname: 'tenant_dois' }] };
        if (sql.includes('from _migrations')) {
          const rows = listarArquivos(escopo === 'registro' ? DIR_MIGRATIONS_REGISTRO : DIR_MIGRATIONS_TENANT);
          if (falha === escopo) rows[0].checksum = 'divergente';
          return { rows };
        }
        return { rows: [] };
      },
      release() { consultas.push('release'); },
    };
    assert.equal(await conferirBanco(18, { connect: async () => cliente }), !falha);
    assert.equal(consultas[0], 'begin isolation level repeatable read read only');
    assert.deepEqual(consultas.slice(-2), ['commit', 'release']);
    assert.equal(escopo, 'registro');
  }
});
