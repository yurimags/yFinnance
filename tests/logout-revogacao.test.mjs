import test from 'node:test';
import assert from 'node:assert/strict';
import { ROTAS } from '../src/http/api.mjs';
import { abrir } from '../src/core/banco.mjs';
import { carregarEnv } from '../src/core/env.mjs';

carregarEnv();

const rota = (caminho) => ROTAS.find((r) => r.metodo === 'POST' && r.caminho === caminho).manipular;
const tique = () => new Promise((resolve) => setImmediate(resolve));
const bancoControlado = (atualizar) => abrir('tenant_logout-sintetico', { pool: {
  connect: async () => ({ release() {}, async query(sql) {
    if (/^update (?:admin_)?sessoes/i.test(sql.trim())) return atualizar();
    return { rows: /^select familia/i.test(sql) ? [{ familia: 'familia-sintetica' }] : [], rowCount: 0 };
  } }),
} });

// AUD A10-01: o banco é a fronteira controlada para observar a ordem da resposta.
for (const tipo of ['titular', 'operador']) {
  const caminho = tipo === 'titular' ? '/api/auth/logout' : '/api/admin/logout';
  const req = { headers: { cookie: 'yf_refresh=refresh-sintetico', authorization: 'Bearer operador-sintetico' } };
  const contexto = (db) => ({ db, ctx: { registro: db, cookieSeguro: true, caminhoAuth: '/api/auth' }, req });

  test(`logout ${tipo} só confirma depois da revogação`, async () => {
    let concluir;
    const db = bancoControlado(() => new Promise((resolve) => { concluir = resolve; }));
    let respondeu = false;
    const resposta = Promise.resolve(rota(caminho)(contexto(db))).then((r) => { respondeu = true; return r; });
    await tique();
    try { assert.equal(respondeu, false); } finally { concluir({ rowCount: 1, rows: [] }); }
    const r = await resposta;
    assert.equal(r.encerradas, 1);
    if (tipo === 'titular') assert.match(r.__cookie, /Max-Age=0/i);
  });

  test(`logout ${tipo} propaga falha de revogação sem confirmar sucesso`, async () => {
    const falha = new Error('banco indisponível');
    // O handler tem de absorver a rejeição no próprio fluxo, sem promessa solta.
    const db = bancoControlado(() => Promise.reject(falha));
    await assert.rejects(async () => rota(caminho)(contexto(db)), falha);
  });
}
