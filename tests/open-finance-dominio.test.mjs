import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { criarServicoOpenFinance } from '../src/dominio/open-finance.mjs';
import { bancoMigrado, fecharBanco, tempDir } from './ajuda.mjs';
import { registrar_ } from '../src/dominio/auth.mjs';
import { criarBackup, montarExportacao } from '../src/core/backup.mjs';
import { abrirBackup, cifrarBackup } from '../src/core/chaves-dados.mjs';
import { restaurarTenant } from '../src/manutencao.mjs';
import { criarProvedorFicticio } from '../src/integracoes/open-finance-ficticio.mjs';

test('consentimento fictício respeita a data de expiração e os limites da conexão', async () => {
  const provedor = criarProvedorFicticio();
  const instituicaoId = provedor.instituicoes()[0].id;
  const instante = new Date('2026-12-08T12:00:00Z');
  const conexao = { id: randomUUID(), instituicao_id: instituicaoId };
  const consentimento = await provedor.consentir(conexao, instante);
  const ativa = { ...conexao, ...consentimento };

  const primeira = await provedor.ler(ativa, instante);
  const segunda = await provedor.ler(ativa, instante);
  assert.ok(primeira.movimentos.length > 0);
  assert.deepEqual(segunda, primeira);
  assert.ok(primeira.movimentos.every((t) => t.moeda === 'BRL' && Number.isSafeInteger(t.valor_centavos)));

  const ate = new Date(consentimento.expira_em);
  assert.deepEqual(await provedor.ler(ativa, ate), { estado: 'expirado' });
  await assert.rejects(() => provedor.ler({ ...ativa, id: randomUUID() }, instante));
});

async function prepararConexao(t, servico) {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const { usuario_id: usuario } = await registrar_(db, {
    email: 'titular@example.test', senha: 'frase fictícia de teste',
  });
  const conexao = await servico.criar(db, usuario, { instituicao_id: 'banco-horizonte' });
  await servico.consentir(db, usuario, conexao.id, { aceite: true, termo_versao: '1' });
  return { db, usuario, id: conexao.id };
}

async function aguardarInicio(leituraIniciada, falhaSincronizacao) {
  await Promise.race([
    leituraIniciada.promise,
    falhaSincronizacao.then((erro) => { throw erro ?? new Error('a leitura não foi iniciada'); }),
  ]);
}

test('a revogação invalida uma leitura em voo e descarta a cópia existente', async (t) => {
  const provedor = criarProvedorFicticio();
  const servico = criarServicoOpenFinance(); // await-ok: a fábrica é síncrona.
  const { db, usuario, id } = await prepararConexao(t, servico);
  await servico.sincronizar(db, usuario, id);
  const leituraIniciada = Promise.withResolvers();
  const liberarLeitura = Promise.withResolvers();
  const lendo = criarServicoOpenFinance({ // await-ok: a fábrica é síncrona.
    provedor: {
      ...provedor,
      async ler(conexao, instante) {
        leituraIniciada.resolve();
        await liberarLeitura.promise;
        return provedor.ler(conexao, instante);
      },
    },
  });
  const falhaSincronizacao = lendo.sincronizar(db, usuario, id).then(() => null, (erro) => erro);
  try {
    await aguardarInicio(leituraIniciada, falhaSincronizacao);
    await assert.rejects(lendo.sincronizar(db, usuario, id), { status: 409 });
    await assert.rejects(lendo.extrato(db, usuario + 1, id), { status: 404 });
    const revogada = await lendo.revogar(db, usuario, id);
    assert.equal(revogada.consentimento_status, 'revogado');
  } finally {
    liberarLeitura.resolve();
    await falhaSincronizacao;
  }

  assert.equal((await falhaSincronizacao)?.status, 409);
  await assert.rejects(servico.extrato(db, usuario, id), { status: 409 });
  assert.equal((await db.um('select count(*) as total from open_finance_transacoes')).total, 0);
});

test('uma nova tentativa assume a sincronização vencida e somente ela publica o lote', async (t) => {
  const provedor = criarProvedorFicticio();
  const leituraIniciada = Promise.withResolvers();
  const liberarLeitura = Promise.withResolvers();
  let instante = new Date('2026-12-08T12:00:00Z');
  const lendo = criarServicoOpenFinance({ // await-ok: a fábrica é síncrona.
    agora: () => instante,
    provedor: {
      ...provedor,
      async ler(conexao, inicio) {
        leituraIniciada.resolve();
        await liberarLeitura.promise;
        return provedor.ler(conexao, inicio);
      },
    },
  });
  const servico = criarServicoOpenFinance({ provedor, agora: () => instante }); // await-ok: a fábrica é síncrona.
  const { db, usuario, id } = await prepararConexao(t, servico);
  const falhaAntiga = lendo.sincronizar(db, usuario, id).then(() => null, (erro) => erro);
  try {
    await aguardarInicio(leituraIniciada, falhaAntiga);
    instante = new Date('2026-12-08T12:02:01Z');
    const [estadoVencido] = await servico.listar(db, usuario);
    assert.equal(estadoVencido.sincronizacao_status, 'falhou');
    const nova = await servico.sincronizar(db, usuario, id);
    assert.equal(nova.importadas, 3);
    assert.equal(nova.conexao.sincronizacao_status, 'concluida');
  } finally {
    liberarLeitura.resolve();
    await falhaAntiga;
  }
  assert.equal((await falhaAntiga)?.status, 409);
  assert.equal((await servico.extrato(db, usuario, id)).length, 3);
});

test('exportação omite o cache e restauração antiga mantém o consentimento revogado', async (t) => {
  const servico = criarServicoOpenFinance(); // await-ok: a fábrica é síncrona.
  const { db, usuario, id } = await prepararConexao(t, servico);
  await servico.sincronizar(db, usuario, id);
  const dir = tempDir();
  let arquivo;
  t.after(() => {
    if (arquivo) rmSync(arquivo);
    rmdirSync(dir);
  });
  arquivo = await criarBackup(db, dir);

  const exportacao = await montarExportacao(db);
  const copia = JSON.parse(abrirBackup(readFileSync(arquivo, 'utf8'), db.schema));
  for (const tabela of ['open_finance_conexoes', 'open_finance_transacoes']) {
    assert.equal(Object.hasOwn(exportacao.tabelas, tabela), false);
    assert.equal(Object.hasOwn(exportacao.dados, tabela), false);
    assert.equal(Object.hasOwn(copia.tabelas, tabela), false);
    // Simula uma cópia lógica que ainda incluía as tabelas do cache.
    const { dados } = await db.um(`select jsonb_agg(to_jsonb(t))::text as dados from "${tabela}" t`);
    copia.tabelas[tabela] = { colunas: Object.keys(JSON.parse(dados)[0]), dados };
  }
  writeFileSync(arquivo, cifrarBackup(JSON.stringify(copia), db.schema));

  await servico.revogar(db, usuario, id);
  await restaurarTenant(db.__slug, arquivo);
  assert.deepEqual(await servico.listar(db, usuario), []);
  assert.equal((await db.um('select count(*) as total from open_finance_transacoes')).total, 0);
  assert.equal((await db.um('select count(*) as total from usuarios')).total, 1);
});
