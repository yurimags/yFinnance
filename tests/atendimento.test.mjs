import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { HOSPEDADO, SEGREDO_MINIMO } from '../src/core/modo.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import * as admins from '../src/dominio/admin.mjs';
import { registrar_ } from '../src/dominio/auth.mjs';
import { criarResolvedor } from '../src/http/tenants.mjs';
import { bancoMigrado, fecharBanco, prepararDeTeste, registroMigrado } from './ajuda.mjs';

test('o atendimento troca mensagens entre o cliente e o operador, com conversa isolada por conta', async (t) => {
  const dominio = 'atendimento.example.test';
  const senha = 'senha longa de um teste de atendimento';
  const registro = await registroMigrado();
  t.after(() => fecharBanco(registro));
  const base = await prepararDeTeste();
  const bancos = new Map();
  const perfis = [];
  for (const nome of ['cliente-a', 'cliente-b']) {
    const db = await bancoMigrado();
    t.after(() => fecharBanco(db));
    const email = `${nome}@example.test`;
    await assinantes.criar(registro, { tenant: db.__slug, email, estado: 'ativa' });
    await registrar_(db, { email, senha, nome });
    bancos.set(db.__slug, db);
    perfis.push({ host: `${db.__slug}.${dominio}`, email });
  }
  const operador = { host: dominio, email: 'operador@example.test' };
  await admins.criar(registro, { email: operador.email, senhaHash: admins.formatarHash(senha), nome: 'Operador de teste' });
  const resolvedor = criarResolvedor({ registro, dominio, preparar: async ({ tenant }) => ({ db: bancos.get(tenant) }) });
  const { servidor } = criarServidor(base, {
    modo: HOSPEDADO, hosts: [dominio], segredoProvisionamento: 'x'.repeat(SEGREDO_MINIMO), registro, resolvedor,
  });
  t.after(async () => { await resolvedor.fecharTudo(); await fecharTudo(servidor, base.db); });
  const porta = await escutar(servidor, 0);

  function pedir(perfil, path, corpo) {
    return new Promise((resolve, reject) => {
      const headers = { Host: perfil.host, Origin: 'https://' + perfil.host, 'Content-Type': 'application/json' };
      if (perfil.token) headers.Authorization = 'Bearer ' + perfil.token;
      const req = http.request({ host: ENDERECO, port: porta, path, headers,
        method: corpo === undefined ? 'GET' : 'POST', signal: AbortSignal.timeout(10000) }, (res) => {
        let texto = '';
        res.setEncoding('utf8');
        res.on('data', (parte) => { texto += parte; });
        res.on('end', () => {
          try { resolve({ status: res.statusCode, corpo: JSON.parse(texto) }); }
          catch (e) { reject(e); }
        });
      });
      req.on('error', reject);
      req.end(corpo === undefined ? undefined : JSON.stringify(corpo));
    });
  }
  const [a, b] = perfis;
  for (const perfil of perfis) {
    const r = await pedir(perfil, '/api/auth/login', { email: perfil.email, senha });
    assert.equal(r.status, 200);
    perfil.token = r.corpo.access;
  }
  const acessoAdmin = await pedir(operador, '/api/admin/login', { email: operador.email, senha });
  assert.equal(acessoAdmin.status, 200);
  operador.token = acessoAdmin.corpo.token;

  const rota = '/api/atendimento';
  const adminRota = '/api/admin/atendimento';
  const inicial = { categoria: 'bug', texto: 'Mensagem inicial de teste', chave_idempotencia: randomUUID() };
  assert.equal((await pedir({ host: a.host }, rota)).status, 401);
  assert.equal((await pedir(a, rota, { ...inicial, categoria: 'outro' })).status, 400);
  const criacoes = await Promise.all([pedir(a, rota, inicial), pedir(a, rota, inicial)]);
  assert.deepEqual(criacoes.map((r) => r.status), [201, 201]);
  assert.equal(criacoes[0].corpo.protocolo, criacoes[1].corpo.protocolo);
  const protocolo = criacoes[0].corpo.protocolo;
  assert.equal((await pedir(a, rota)).corpo.conversas.length, 1);
  assert.deepEqual((await pedir(b, rota)).corpo.conversas, []);
  assert.equal((await pedir(b, rota + '/' + protocolo)).status, 404);
  assert.equal((await pedir(b, rota + '/' + protocolo, inicial)).status, 404);
  assert.equal((await pedir({ host: dominio, token: a.token }, adminRota)).status, 401);
  assert.equal((await pedir(operador, adminRota)).corpo.conversas[0].protocolo, protocolo);

  const antes = await pedir(operador, adminRota + '/' + protocolo);
  assert.deepEqual(antes.corpo.mensagens.map((m) => [m.autor, m.texto]), [['cliente', inicial.texto]]);
  const resposta = { texto: 'Resposta da equipe', chave_idempotencia: randomUUID() };
  const envios = await Promise.all([pedir(operador, adminRota + '/' + protocolo, resposta),
    pedir(operador, adminRota + '/' + protocolo, resposta)]);
  assert.deepEqual(envios.map((r) => r.status), [200, 200]);
  const recentes = await pedir(a, rota + '/' + protocolo + '?depois=' + antes.corpo.mensagens[0].mensagem_id);
  assert.deepEqual(recentes.corpo.mensagens.map((m) => [m.autor, m.texto]), [['equipe', resposta.texto]]);
  const retorno = { texto: 'Continuação do cliente', chave_idempotencia: randomUUID() };
  assert.equal((await pedir(a, rota + '/' + protocolo, retorno)).status, 200);
  const historico = await pedir(operador, adminRota + '/' + protocolo);
  assert.deepEqual(historico.corpo.mensagens.map((m) => m.texto), [inicial.texto, resposta.texto, retorno.texto]);

  const caminho = rota + '/' + protocolo;
  const caminhoAdmin = adminRota + '/' + protocolo;
  assert.equal((await pedir(a, caminho + '/avaliacao', { nota: 4 })).status, 409);
  assert.equal((await pedir(b, caminho + '/encerrar', {})).status, 404);
  assert.equal((await pedir(b, caminho + '/avaliacao', { nota: 5 })).status, 404);
  assert.equal((await pedir({ host: dominio, token: a.token }, caminhoAdmin + '/encerrar', {})).status, 401);
  const fechamento = await pedir(a, caminho + '/encerrar', {});
  assert.equal(fechamento.status, 200);
  assert.equal(fechamento.corpo.encerrada_por, 'cliente');
  const repetido = await pedir(operador, caminhoAdmin + '/encerrar', {});
  assert.equal(repetido.corpo.encerrada_em, fechamento.corpo.encerrada_em);
  assert.equal(repetido.corpo.encerrada_por, 'cliente');
  assert.equal((await pedir(a, caminho, retorno)).status, 200);
  assert.equal((await pedir(operador, caminhoAdmin, { ...resposta, chave_idempotencia: randomUUID() })).status, 409);
  assert.equal((await pedir(a, caminho, { ...retorno, chave_idempotencia: randomUUID() })).status, 409);
  assert.equal((await pedir(a, caminho + '/avaliacao', { nota: 0 })).status, 400);
  assert.equal((await pedir(a, caminho + '/avaliacao', { nota: 5.5 })).status, 400);
  assert.equal((await pedir(a, caminho + '/avaliacao', { nota: 5, comentario: 'a'.repeat(1001) })).status, 400);
  const avaliacao = { nota: 5, comentario: 'Resposta clara' };
  const primeiraAvaliacao = await pedir(a, caminho + '/avaliacao', avaliacao);
  assert.equal(primeiraAvaliacao.status, 200);
  assert.deepEqual((await pedir(a, caminho + '/avaliacao', avaliacao)).corpo, primeiraAvaliacao.corpo);
  assert.equal((await pedir(a, caminho + '/avaliacao', { nota: 1 })).status, 409);
  const encerrada = await pedir(operador, caminhoAdmin);
  assert.deepEqual(encerrada.corpo.conversa.avaliacao, primeiraAvaliacao.corpo);
  assert.equal(encerrada.corpo.mensagens.length, 3);

  const outra = await pedir(a, rota, { ...inicial, categoria: 'sugestao', chave_idempotencia: randomUUID() });
  const outraCliente = rota + '/' + outra.corpo.protocolo;
  const outraEquipe = adminRota + '/' + outra.corpo.protocolo;
  assert.equal((await pedir(operador, outraEquipe + '/encerrar', {})).corpo.encerrada_por, 'equipe');
  const semComentario = await pedir(a, outraCliente + '/avaliacao', { nota: 4 });
  assert.equal(semComentario.status, 200);
  assert.equal(semComentario.corpo.comentario, null);
  assert.equal((await pedir(a, outraCliente)).corpo.conversa.encerrada_por, 'equipe');
});
