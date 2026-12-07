import test from 'node:test';
import assert from 'node:assert/strict';
import { registroMigrado, fecharBanco, servidorDeTeste } from './ajuda.mjs';
import * as admins from '../src/dominio/admin.mjs';
import { ROTAS } from '../src/http/api.mjs';

const criarNoPainel = ROTAS.find((r) => r.metodo === 'POST' && r.caminho === '/api/admin/admins').manipular;
const SENHA = 'senha-sintetica-do-autor-123';
const corpo = { email: 'novo-operador@exemplo.invalido', nome: 'Operador sintético', chave_idempotencia: 'operador-pedido-001' };

async function cenario(t) {
  const registro = await registroMigrado();
  t.after(() => fecharBanco(registro));
  const admin = await admins.criar(registro, { email: 'autor@exemplo.invalido', nome: 'Autor', senhaHash: admins.formatarHash(SENHA) });
  return { registro, admin, enviar: (entrada = corpo, autor = admin) => criarNoPainel({ ctx: { registro }, corpo: entrada, admin: autor }) };
}

test('A7-05: criação concorrente e resposta perdida devolvem o mesmo operador e a senha original', async (t) => {
  const { registro, enviar } = await cenario(t);
  const respostas = await Promise.all([enviar(), enviar(), enviar()]);
  assert.deepEqual(respostas[1], respostas[0]);
  assert.deepEqual(respostas[2], respostas[0]);
  assert.deepEqual(await enviar(), respostas[0]);
  assert.equal((await admins.autenticar(registro, { email: corpo.email, senha: respostas[0].senha_inicial })).admin_id, respostas[0].admin.admin_id);
  assert.equal((await registro.um('select count(*)::int n from admins')).n, 2);
  assert.equal((await registro.um("select count(*)::int n from admin_auditoria where acao='criar_operador'")).n, 1);
  const persistido = await registro.um('select to_jsonb(p)::text dados from _yf_pedidos_operador p');
  assert.ok(!persistido.dados.includes(respostas[0].senha_inicial), 'senha inicial em claro no ledger físico');
  assert.ok(!persistido.dados.includes(corpo.email), 'cadastro em claro no ledger físico');
});

test('a mesma chave com outro cadastro leva409 sem criar operador adicional', async (t) => {
  const { registro, enviar } = await cenario(t);
  await enviar();
  for (const mudanca of [{ email: 'outro-operador@exemplo.invalido' }, { nome: 'Nome diferente' }]) {
    await assert.rejects(() => enviar({ ...corpo, ...mudanca }), (e) => e.status === 409 && e.campo === 'chave_idempotencia');
  }
  assert.equal((await registro.um('select count(*)::int n from admins')).n, 2);
});

test('outro autor não obtém a senha pelo replay da chave do primeiro', async (t) => {
  const { registro, enviar } = await cenario(t);
  const outro = await admins.criar(registro, { email: 'outro-autor@exemplo.invalido', senhaHash: admins.formatarHash(SENHA) });
  const original = await enviar();
  await assert.rejects(() => enviar(corpo, outro), (e) => e.status === 409 && e.campo === 'email');
  const novo = await enviar({ ...corpo, email: 'outra-intencao@exemplo.invalido' }, outro);
  assert.notEqual(novo.admin.admin_id, original.admin.admin_id);
  assert.notEqual(novo.senha_inicial, original.senha_inicial);
});

test('validação recusada desfaz a chave e permite corrigir o formulário', async (t) => {
  const { registro, enviar } = await cenario(t);
  await assert.rejects(() => enviar({ ...corpo, email: 'invalido' }), (e) => e.status === 400);
  const novo = await enviar();
  assert.equal(novo.admin.email, corpo.email);
  assert.equal((await registro.um('select count(*)::int n from pedidos_operador')).n, 1);
});

test('HTTP de criação exige chave e reenvia a resposta original sem expor a senha na listagem', async (t) => {
  const s = await servidorDeTeste({ comRegistro: true });
  t.after(() => s.fechar());
  const admin = await admins.criar(s.registro, { email: 'autor-http@exemplo.invalido', senhaHash: admins.formatarHash(SENHA) });
  const sessao = await admins.abrirSessao(s.registro, admin);
  const cabecalhos = { Authorization: 'Bearer ' + sessao.token };
  const enviar = (entrada) => s.pedir('/api/admin/admins', { metodo: 'POST', cabecalhos, corpo: entrada });
  const semChave = await enviar({ email: 'sem-chave@exemplo.invalido' });
  assert.equal(semChave.status, 400);
  assert.equal(semChave.corpo.campo, 'chave_idempotencia');
  const a = await enviar(corpo);
  const b = await enviar(corpo);
  assert.equal(a.status, 201);
  assert.equal(b.status, 201);
  assert.deepEqual(b.corpo, a.corpo);
  const lista = await s.pedir('/api/admin/admins', { cabecalhos });
  assert.ok(!JSON.stringify(lista.corpo).includes(a.corpo.senha_inicial));
});
