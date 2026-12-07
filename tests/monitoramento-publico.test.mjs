import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verificarDisponibilidade } from '../infra/operacao/monitorar-publico.mjs';

test('monitor exige saúde e oferta válidas, sem seguir redirects ou enviar credenciais', async () => {
  const chamadas = [];
  const r = await verificarDisponibilidade({ obter: async (url, opcoes) => {
    chamadas.push({ url, opcoes });
    return new Response(JSON.stringify(url.endsWith('/saude') ? { ok: true } : { plano: { centavos: 1990, moeda: 'brl', intervalo: 'month', intervalo_total: 1 } }), { status: 200 });
  } });
  assert.equal(r.ok, true);
  assert.equal(chamadas.length, 2);
  for (const { url, opcoes } of chamadas) {
    assert.equal(new URL(url).origin, 'https://yfinnance.vercel.app');
    assert.equal(opcoes.redirect, 'error');
    assert.equal(opcoes.credentials, 'omit');
    assert.deepEqual(Object.keys(opcoes.headers), ['Accept']);
  }
});

test('401 na oferta impede monitor verde mesmo com saúde 200', async () => {
  const r = await verificarDisponibilidade({ obter: async url => new Response(
    JSON.stringify(url.endsWith('/saude') ? { ok: true } : { erro: 'privado' }),
    { status: url.endsWith('/saude') ? 200 : 401 },
  ) });
  assert.equal(r.ok, false);
  assert.equal(r.verificacoes[1].status, 401);
});

test('corpo privado, HTML 200, redirecionamento e falha de rede nunca aparecem nos logs', async () => {
  const segredo = 'conteudo-privado-que-nao-pode-sair';
  for (const obter of [
    async () => new Response(segredo),
    async () => new Response(JSON.stringify({ ok: false, segredo })),
    async () => { throw new Error(segredo); },
    async () => new Response(null, { status: 302, headers: { Location: 'https://outro.invalid' } }),
  ]) {
    const r = await verificarDisponibilidade({ obter });
    assert.equal(r.ok, false);
    assert.equal(JSON.stringify(r).includes(segredo), false);
  }
});

test('latência acima do teto falha sem aumentar o timeout e sem repetir mutações', async () => {
  let tempo = 0;
  const r = await verificarDisponibilidade({ agora: () => tempo, obter: async url => {
    tempo += 20001;
    return new Response(JSON.stringify(url.endsWith('/saude') ? { ok: true } : { plano: { centavos: 1990, moeda: 'brl', intervalo: 'month', intervalo_total: 1 } }));
  } });
  assert.equal(r.ok, false);
  assert.ok(r.verificacoes.every(v => v.motivo === 'latencia'));
});
