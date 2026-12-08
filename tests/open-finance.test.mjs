import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { transacao } from '../src/core/banco.mjs';
import { configuracaoDeChaves } from '../src/core/chaves-dados.mjs';
import { servidorDeTeste } from './ajuda.mjs';

const BASE = '/api/open-finance';

function prepararChaves(t) {
  if (configuracaoDeChaves()) return;
  process.env.YF_CHAVES_DADOS = JSON.stringify({ 1: randomBytes(32).toString('hex') });
  process.env.YF_VERSAO_CHAVE_DADOS = '1';
  process.env.YF_CHAVE_INDICES = randomBytes(32).toString('hex');
  t.after(() => {
    delete process.env.YF_CHAVES_DADOS;
    delete process.env.YF_VERSAO_CHAVE_DADOS;
    delete process.env.YF_CHAVE_INDICES;
  });
}

function post(s, caminho, corpo = {}) {
  return s.pedir(`${BASE}/conexoes${caminho}`, { metodo: 'POST', corpo });
}

async function criar(s, instituicaoId) {
  const r = await post(s, '', { instituicao_id: instituicaoId });
  assert.equal(r.status, 201);
  assert.equal(r.corpo.conexao.consentimento_status, 'pendente');
  assert.equal(r.corpo.conexao.sincronizacao_status, 'nunca');
  return r.corpo.conexao.id;
}

async function estadoDasConexoes(s) {
  const r = await s.pedir(BASE);
  assert.equal(r.status, 200);
  return new Map(r.corpo.conexoes.map((c) => [c.id, c.consentimento_status]));
}

function extrato(s, id, consulta = '', opcoes = {}) {
  return s.pedir(`${BASE}/conexoes/${id}/transacoes${consulta}`, { ...opcoes, incluirCabecalhos: true });
}

test('Open Finance exige habilitação explícita no servidor', async (t) => {
  const s = await servidorDeTeste();
  t.after(() => s.fechar());

  assert.equal((await s.pedir('/api/estado')).corpo.open_finance_disponivel, false);
  assert.equal((await s.pedir(BASE)).status, 404);
  assert.equal((await post(s, '', { instituicao_id: 'banco-horizonte' })).status, 404);
});

test('Open Finance importa uma vez por conexão consentida e revoga somente a conexão escolhida', async (t) => {
  prepararChaves(t);
  const redeExterna = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('O adaptador fictício não deve fazer requisições externas');
  });
  const a = await servidorDeTeste({ openFinanceFicticio: true });
  t.after(() => a.fechar());
  const b = await servidorDeTeste({ openFinanceFicticio: true });
  t.after(() => b.fechar());

  assert.equal((await a.pedir(BASE, { semAuth: true })).status, 401);
  assert.equal((await a.pedir('/api/estado')).corpo.open_finance_disponivel, true);
  const inicio = await a.pedir(BASE);
  assert.equal(inicio.status, 200);
  assert.equal(inicio.corpo.modo, 'ficticio');
  assert.equal(inicio.corpo.validade_dias, 30);
  assert.ok(inicio.corpo.finalidade);
  assert.ok(inicio.corpo.termo_versao);
  assert.deepEqual(inicio.corpo.escopo, ['contas', 'transacoes']);
  assert.deepEqual(inicio.corpo.conexoes, []);
  const primeira = inicio.corpo.instituicoes.find(({ id }) => id === 'banco-horizonte');
  const segunda = inicio.corpo.instituicoes.find(({ id }) => id !== primeira?.id);
  assert.ok(primeira && segunda);
  const contaA = await criar(a, primeira.id);
  const outraA = await criar(a, segunda.id);
  const contaB = await criar(b, primeira.id);
  assert.equal(new Set([contaA, outraA, contaB]).size, 3);

  assert.deepEqual(await estadoDasConexoes(a), new Map([[contaA, 'pendente'], [outraA, 'pendente']]));
  assert.deepEqual(await estadoDasConexoes(b), new Map([[contaB, 'pendente']]));
  assert.equal((await post(a, `/${contaA}/sincronizar`)).status, 409);
  assert.equal((await extrato(a, contaA)).status, 409);
  assert.equal((await extrato(b, contaA)).status, 404);
  assert.equal((await post(b, `/${contaA}/revogar`)).status, 404);

  for (const [corpo, status] of [
    [{ aceite: false, termo_versao: inicio.corpo.termo_versao }, 400],
    [{ aceite: true, termo_versao: 'termo-desatualizado' }, 409],
  ]) {
    assert.equal((await post(a, `/${contaA}/consentir`, corpo)).status, status);
  }
  assert.equal((await estadoDasConexoes(a)).get(contaA), 'pendente');

  for (const [s, id] of [[a, contaA], [a, outraA], [b, contaB]]) {
    const aceite = await post(s, `/${id}/consentir`, {
      aceite: true, termo_versao: inicio.corpo.termo_versao,
    });
    assert.equal(aceite.status, 200);
    assert.equal(aceite.corpo.conexao.consentimento_status, 'ativo');
    const { consentido_em, expira_em } = aceite.corpo.conexao;
    assert.equal(Date.parse(expira_em) - Date.parse(consentido_em), inicio.corpo.validade_dias * 86_400_000);

    const sync = await post(s, `/${id}/sincronizar`);
    assert.equal(sync.status, 200);
    assert.equal(sync.corpo.conexao.sincronizacao_status, 'concluida');
    assert.ok(Number.isFinite(Date.parse(sync.corpo.conexao.ultima_sincronizacao_em)));
    assert.equal(sync.corpo.importadas, 3);
  }

  const primeiroExtrato = await extrato(a, contaA);
  assert.equal(primeiroExtrato.status, 200);
  assert.equal(primeiroExtrato.cabecalhos['cache-control'], 'no-store');
  const linhas = primeiroExtrato.corpo.transacoes;
  assert.equal(linhas.length, 3);
  assert.equal(new Set(linhas.map((linha) => linha.id)).size, 3);
  for (const linha of linhas) {
    assert.equal(linha.moeda, 'BRL');
    assert.ok(Number.isInteger(linha.valor_centavos));
    assert.ok(linha.descricao);
  }
  assert.deepEqual(linhas.map(({ valor_centavos }) => valor_centavos).sort((a, b) => a - b), [-8470, -3200, 225000]);
  const semSessao = await extrato(a, contaA, '', { semAuth: true });
  assert.equal(semSessao.status, 401);
  assert.equal(semSessao.cabecalhos['cache-control'], 'no-store');
  const primeiraPagina = await extrato(a, contaA, '?limite=2');
  assert.equal(primeiraPagina.status, 200);
  assert.deepEqual(primeiraPagina.corpo.transacoes, linhas.slice(0, 2));
  const ultimaDaPagina = primeiraPagina.corpo.transacoes.at(-1).id;
  const segundaPagina = await extrato(a, contaA, `?limite=2&antes_de=${ultimaDaPagina}`);
  assert.equal(segundaPagina.status, 200);
  assert.deepEqual(segundaPagina.corpo.transacoes, linhas.slice(2));

  const reenvio = await post(a, `/${contaA}/sincronizar`);
  assert.equal(reenvio.status, 200);
  assert.equal(reenvio.corpo.importadas, 0);
  assert.deepEqual((await extrato(a, contaA)).corpo.transacoes, linhas);
  assert.equal((await a.pedir('/api/transacoes')).corpo.total, 0);
  assert.equal((await b.pedir('/api/transacoes')).corpo.total, 0);
  assert.deepEqual((await a.pedir('/api/importar/lotes')).corpo.lotes, []);

  const fisicas = await a.db.todos('select chave_externa, conteudo from open_finance_transacoes where conexao_id = $1', [contaA]);
  assert.equal(fisicas.length, linhas.length);
  for (const linha of fisicas) {
    assert.ok(Buffer.isBuffer(linha.chave_externa) && linha.chave_externa.length > 0);
    assert.ok(Buffer.isBuffer(linha.conteudo) && linha.conteudo.length > 0);
    for (const item of linhas) assert.equal(linha.conteudo.includes(item.descricao, 'utf8'), false);
  }

  await t.test('o papel de execução lê o próprio extrato e fica isolado do outro schema', async (subtest) => {
    const { pode } = await a.db.um("select pg_has_role(current_user, 'yf_runtime', 'SET') as pode");
    if (!pode) return subtest.skip('O operador deste banco não pode assumir yf_runtime');
    await transacao(a.db, async (db) => {
      await db.exec('set local role yf_runtime');
      const papel = await db.um('select current_user as nome, rolbypassrls from pg_roles where rolname = current_user');
      assert.deepEqual(papel, { nome: 'yf_runtime', rolbypassrls: false });
      assert.equal((await db.um('select count(*) as total from open_finance_conexoes')).total, 2);
      assert.equal((await db.um('select count(*) as total from open_finance_transacoes')).total, 6);
      assert.equal((await db.um(`select count(*) as total from "${b.db.schema}".open_finance_conexoes`)).total, 0);
      assert.equal((await db.um(`select count(*) as total from "${b.db.schema}".open_finance_transacoes`)).total, 0);
      const removidas = await db.executar(
        `delete from "${b.db.schema}".open_finance_transacoes where conexao_id = $1`, [contaB],
      );
      assert.equal(removidas.linhas, 0);
    });
  });

  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const revogado = await post(a, `/${contaA}/revogar`);
    assert.equal(revogado.status, 200);
    assert.equal(revogado.corpo.conexao.consentimento_status, 'revogado');
  }
  assert.equal((await post(a, `/${contaA}/sincronizar`)).status, 409);
  assert.equal((await extrato(a, contaA)).status, 409);
  assert.equal((await a.db.um('select count(*) as total from open_finance_transacoes where conexao_id = $1', [contaA])).total, 0);
  assert.deepEqual(await estadoDasConexoes(a), new Map([[contaA, 'revogado'], [outraA, 'ativo']]));
  assert.deepEqual(await estadoDasConexoes(b), new Map([[contaB, 'ativo']]));
  assert.equal((await extrato(a, outraA)).corpo.transacoes.length, 3);
  assert.equal((await extrato(b, contaB)).corpo.transacoes.length, 3);
  assert.equal(redeExterna.mock.callCount(), 0);
});
