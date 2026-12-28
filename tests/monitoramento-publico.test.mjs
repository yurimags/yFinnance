import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avaliarAgenda, verificarDisponibilidade } from '../infra/operacao/monitorar-publico.mjs';

function oferta(teste = false) {
  return {
    teste, dias_de_teste: 3, google_disponivel: true, google_cadastro_disponivel: true,
    planos: ['basico', 'plus'].flatMap((nivel, n) =>
      [[1190, 3090, 5990, 11290], [1690, 4490, 8890, 15990]][n].map((centavos, i) => ({
        nivel, centavos, moeda: 'brl', intervalo: i === 3 ? 'year' : 'month', intervalo_total: [1, 3, 6, 1][i],
      }))),
  };
}

test('os dois domínios exigem o catálogo completo e o modo Stripe do ambiente', async () => {
  for (const ambiente of ['hml', 'prd']) {
    const sandbox = ambiente === 'hml';
    const origem = sandbox ? 'https://yfinnance-hml.ytech.app.br' : 'https://yfinnance.ytech.app.br';
    const verificar = async corpo => {
      const r = await verificarDisponibilidade({ ambiente, obter: async url => {
        assert.equal(new URL(url).origin, origem);
        return Response.json(url.endsWith('/saude') ? { ok: true } : corpo);
      } });
      return r.ok;
    };
    assert.equal(await verificar(oferta(sandbox)), true);
    assert.equal(await verificar(oferta(!sandbox)), false);
    for (const alterar of [
      x => x.planos.pop(), x => x.planos[7] = x.planos[6], x => x.planos[0].centavos++,
      x => x.planos[1].moeda = 'usd', x => x.dias_de_teste = 14, x => x.google_cadastro_disponivel = false,
    ]) {
      const corpo = oferta(sandbox);
      alterar(corpo);
      assert.equal(await verificar(corpo), false);
    }
  }
  await assert.rejects(verificarDisponibilidade({ ambiente: 'constructor' }), /Ambiente/);
});

test('monitor exige saúde e oferta válidas, sem seguir redirects ou enviar credenciais', async () => {
  const chamadas = [];
  const r = await verificarDisponibilidade({ obter: async (url, opcoes) => {
    chamadas.push({ url, opcoes });
    return new Response(JSON.stringify(url.endsWith('/saude') ? { ok: true } : oferta()), { status: 200 });
  } });
  assert.equal(r.ok, true);
  assert.equal(chamadas.length, 2);
  for (const { url, opcoes } of chamadas) {
    assert.equal(new URL(url).origin, 'https://yfinnance.ytech.app.br');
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
    return new Response(JSON.stringify(url.endsWith('/saude') ? { ok: true } : oferta()));
  } });
  assert.equal(r.ok, false);
  assert.ok(r.verificacoes.every(v => v.motivo === 'latencia'));
});

test('agenda separa a última execução agendada de despachos manuais e execuções em curso', () => {
  const agora = Date.parse('2026-12-28T18:00:00Z');
  const run = (min, extra = {}) => ({
    path: '.github/workflows/disponibilidade.yml', head_branch: 'main',
    event: 'schedule', status: 'completed', conclusion: 'success',
    created_at: new Date(agora - min * 60000).toISOString(), ...extra,
  });
  const avaliar = (...runs) => avaliarAgenda({ workflow_runs: runs }, agora);
  assert.deepEqual(avaliar(run(45)), { ok: true, motivo: 'ok', minutos: 45 });
  assert.equal(avaliar(run(46), run(1, { event: 'workflow_dispatch' }),
    run(0, { status: 'in_progress' })).motivo, 'atraso');
  assert.equal(avaliar(run(20), run(10, { conclusion: 'failure' })).motivo, 'falha');
  assert.equal(avaliar(run(0, { head_branch: 'homologacao' }), run(1, { path: 'outro' })).motivo, 'sem-historico');
  assert.equal(avaliar(run(-1)).motivo, 'relogio');
  assert.equal(avaliar(run(1, { created_at: 'invalido' })).motivo, 'relogio');
});
