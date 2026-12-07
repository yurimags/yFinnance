import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoMigrado, registroMigrado, fecharBanco, servidorDeTeste } from './ajuda.mjs';
import * as auth from '../src/dominio/auth.mjs';
import * as admins from '../src/dominio/admin.mjs';

test('cinco senhas erradas concorrentes bloqueiam a sexta tentativa correta', async (t) => {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const email = 'concorrencia@exemplo.invalido';
  const senha = 'senha-sintetica-bem-comprida';
  await auth.registrar_(db, { email, senha });
  const tentativas = await Promise.allSettled(Array.from({ length: 5 }, () => auth.autenticar(db, { email, senha: 'errada-sintetica-comprida' })));
  assert.equal(tentativas.filter((r) => r.status === 'rejected').length, 5);
  await assert.rejects(() => auth.autenticar(db, { email, senha }), (e) => e.status === 429);
});

test('cinco senhas erradas concorrentes também bloqueiam o operador', async (t) => {
  const db = await registroMigrado();
  t.after(() => fecharBanco(db));
  const email = 'operador-concorrencia@exemplo.invalido';
  const senha = 'senha-sintetica-bem-comprida';
  await admins.criar(db, { email, senhaHash: admins.formatarHash(senha), nome: 'Operador sintético' });
  await Promise.allSettled(Array.from({ length: 5 }, () => admins.autenticar(db, { email, senha: 'errada-sintetica-comprida' })));
  await assert.rejects(() => admins.autenticar(db, { email, senha }), (e) => e.status === 429);
});

test('logout invalida access e refresh só da sessão atual, preservando outro navegador', async (t) => {
  const s = await servidorDeTeste();
  t.after(() => s.fechar());
  const dono = await s.db.um('select * from usuarios limit 1');
  const a = await auth.abrirSessao(s.db, dono, { tenant: s.db.__slug });
  const b = await auth.abrirSessao(s.db, dono, { tenant: s.db.__slug });
  const consultar = (access) => s.pedir('/api/contas', { semAuth: true, cabecalhos: { Authorization: `Bearer ${access}` } });
  assert.equal((await consultar(a.access.token)).status, 200);
  const sair = await s.pedir('/api/auth/logout', { metodo: 'POST', semAuth: true,
    cabecalhos: { Cookie: `yf_refresh=${encodeURIComponent(a.refresh.token)}` } });
  assert.equal(sair.status, 200);
  assert.equal((await consultar(a.access.token)).status, 401);
  assert.equal((await consultar(b.access.token)).status, 200);
  await assert.rejects(() => auth.renovar(s.db, a.refresh.token, { tenant: s.db.__slug }), (e) => e.status === 401);
  assert.ok((await auth.renovar(s.db, b.refresh.token, { tenant: s.db.__slug })).access.token);
});
