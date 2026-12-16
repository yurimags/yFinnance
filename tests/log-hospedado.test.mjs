import assert from 'node:assert/strict';
import test from 'node:test';
import { servirComContexto } from '../api/proxy.mjs';
import { falha } from '../src/core/log.mjs';
import { criarManipulador } from '../src/http/rotas.mjs';

const MARCADOR = 'dados_sinteticos_da_excecao';
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function capturarStderr(t) {
  let saida = '';
  t.mock.method(process.stderr, 'write', (pedaco) => {
    saida += String(pedaco);
    return true;
  });
  return () => saida;
}

test('infraestrutura e roteador Web preservam correlação e SQLSTATE, sem copiar exceções', async (t) => {
  const stderr = capturarStderr(t);
  const quebra = Object.assign(new Error(MARCADOR), {
    code: '57P01',
    detail: 'corpo sintético do fornecedor',
  });
  const req = new Request('https://laboratorio.exemplo.invalid/api/contas');
  const opcoes = [
    () => { throw quebra; },
    () => ({ manipular: () => { throw quebra; } }),
  ];
  const respostas = await Promise.all(opcoes.map((obterContexto) => servirComContexto(obterContexto, req)));
  const ids = [];
  for (const [indice, resposta] of respostas.entries()) {
    assert.equal(resposta.status, indice === 0 ? 503 : 500);
    const id = resposta.headers.get('x-request-id');
    assert.match(id, UUID);
    assert.ok(stderr().includes(`sqlstate=57P01 [id=${id}]`));
    assert.ok(!(await resposta.text()).includes(MARCADOR));
    ids.push(id);
  }
  assert.notEqual(...ids);
  assert.match(stderr(), /falha ao montar o contexto/);
  assert.match(stderr(), /exceção no adaptador Web/);
  assert.doesNotMatch(stderr(), /dados_sinteticos|corpo sintético|Error:|at file:/);
});

test('o roteador usa rótulo fixo na falha do resolvedor e mantém o ID para suporte', async (t) => {
  const stderr = capturarStderr(t);
  const host = 'laboratorio.exemplo.invalid';
  const resolvedor = {
    origemCadastro: 'https://' + host,
    resolver: () => { throw Object.assign(new Error(MARCADOR), { code: '08006' }); },
  };
  const manipular = criarManipulador({ porta: 8000, hosts: new Set([host]), resolvedor });
  const resposta = await servirComContexto(() => ({ manipular }), new Request(
    `https://${host}/api/t/teste-sintetico/contas?filtro=${MARCADOR}`, { headers: { host } },
  ));
  assert.equal(resposta.status, 500);
  const id = resposta.headers.get('x-request-id');
  assert.match(id, UUID);
  assert.ok(stderr().includes(`resolução da conta) sqlstate=08006 [id=${id}]`));
  assert.doesNotMatch(stderr(), /dados_sinteticos|teste-sintetico|laboratorio/);
});

test('o log descarta códigos genéricos e não lê mensagem, detalhes ou pilha', (t) => {
  const stderr = capturarStderr(t);
  falha('banco', 'conexão ociosa perdida', {
    code: 'EPIPE',
    get message() { throw new Error('A mensagem do driver não deve ser lida'); },
    get stack() { throw new Error('A pilha do driver não deve ser lida'); },
  });
  assert.match(stderr(), /conexão ociosa perdida \[id=[0-9a-f-]+\]/);
  assert.doesNotMatch(stderr(), /sqlstate|EPIPE/);
});
