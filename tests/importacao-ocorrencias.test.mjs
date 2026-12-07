import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoMigrado, fecharBanco, contaCorrente } from './ajuda.mjs';
import * as importacao from '../src/dominio/importacao.mjs';

const cabecalho = 'Data;Descrição;Valor\n';
const compra = '2026-12-02;Compra sintética;-15,00\n';
async function cenario(t) {
  const db = await bancoMigrado(); t.after(() => fecharBanco(db));
  const conta = await contaCorrente(db);
  const enviar = async (texto, nome = 'compras.csv') => Number((await importacao.guardarArquivo(db, { nome, conteudo: Buffer.from(texto) })).arquivo_id);
  const previa = (ids, escolhas = {}) => importacao.previsualizar(db, { arquivoIds: ids, contaId: conta.conta_id, formato: 'csv_conta', escolhas });
  const confirmar = (ids, p, escolhas = {}, hashesAceitos = p.itens.filter((i) => i.situacao !== 'duplicada').map((i) => i.hash_dedupe)) => importacao.confirmarArquivos(db, {
    parametros: { arquivoIds: ids, contaId: conta.conta_id, formato: 'csv_conta', escolhas }, hashesAceitos,
  });
  return { db, conta, enviar, previa, confirmar };
}

test('D7: duas compras iguais no arquivo ficam distintas e a revisão explícita preserva ambas', async (t) => {
  const { db, enviar, previa, confirmar } = await cenario(t);
  const ids = [await enviar(cabecalho + compra + compra)];
  const p = await previa(ids);
  assert.equal(new Set(p.itens.map((i) => i.hash_dedupe)).size, 2);
  const segunda = p.itens[1];
  assert.equal(segunda.duplicidade?.pendente, true);
  await assert.rejects(() => confirmar(ids, p), (e) => e.status === 409 && e.campo === 'escolhas');
  const escolhas = { [segunda.chave_revisao]: { duplicidade: 'distinta' } };
  const revista = await previa(ids, escolhas);
  assert.equal((await confirmar(ids, revista, escolhas)).gravadas, 2);
  assert.deepEqual((await db.todos('select valor_centavos from transacoes order by transacao_id')).map((i) => i.valor_centavos), [-1500, -1500]);
  const repetida = await previa([await enviar(cabecalho + compra + compra)]);
  assert.equal(repetida.resumo.duplicadas, 2);
});

test('selecionar só a segunda ocorrência conserva sua identidade e não faz a primeira sumir no replay', async (t) => {
  const { db, enviar, previa, confirmar } = await cenario(t);
  const ids = [await enviar(cabecalho + compra + compra)];
  const p = await previa(ids);
  const escolhas = { [p.itens[1].chave_revisao]: { duplicidade: 'distinta' } };
  const revista = await previa(ids, escolhas);
  assert.equal((await confirmar(ids, revista, escolhas, [revista.itens[1].hash_dedupe])).gravadas, 1);
  const outra = await previa(ids);
  assert.equal(outra.itens[0].situacao, 'nova');
  assert.equal(outra.itens[1].situacao, 'duplicada');
  assert.equal((await db.um('select count(*)::int n from transacoes')).n, 1);
});

test('sobreposição sem identificador exige decidir e permite distinguir uma compra igual legítima sem perder replay', async (t) => {
  const { db, enviar, previa, confirmar } = await cenario(t);
  const primeiro = [await enviar(cabecalho + compra)];
  await confirmar(primeiro, await previa(primeiro));
  const ids = [await enviar(cabecalho + compra + '2026-12-03;Outro sintético;-9,00\n')];
  const p = await previa(ids);
  assert.equal(p.itens[0].duplicidade?.pendente, true);
  const escolhas = { [p.itens[0].chave_revisao]: { duplicidade: 'distinta' } };
  const revista = await previa(ids, escolhas);
  assert.equal((await confirmar(ids, revista, escolhas)).gravadas, 2);
  assert.equal((await db.um('select count(*)::int n from transacoes')).n, 3);
  assert.equal((await previa([await enviar(cabecalho + compra + '2026-12-03;Outro sintético;-9,00\n')])).resumo.duplicadas, 2);
});

test('a revisão de sobreposição pode excluir a repetição sem duplicar no banco', async (t) => {
  const { db, enviar, previa, confirmar } = await cenario(t);
  const a = await enviar(cabecalho + compra);
  const b = await enviar(cabecalho + compra + '2026-12-03;Outro sintético;-9,00\n');
  const p = await previa([a, b]);
  assert.equal(p.itens[1].duplicidade?.pendente, true);
  const escolhas = { [p.itens[1].chave_revisao]: { duplicidade: 'repetida' } };
  const revista = await previa([a, b], escolhas);
  assert.equal(revista.itens[1].situacao, 'duplicada');
  assert.equal((await confirmar([a, b], revista, escolhas)).gravadas, 2);
  assert.equal((await db.um('select count(*)::int n from transacoes')).n, 2);
});

test('FITIDs diferentes preservam compras iguais e o mesmo FITID não pode ser multiplicado por revisão', async (t) => {
  const { db, conta } = await cenario(t);
  const lido = (fitid) => ({ data: '2026-12-02', descricao_original: 'Compra sintética', valor_centavos: -1500, fitid });
  const p = await importacao.classificar(db, conta, [lido('SYN-A'), lido('SYN-B'), lido('SYN-A')], 'ofx');
  assert.deepEqual(p.map((i) => i.situacao), ['nova', 'nova', 'duplicada']);
  assert.ok(p.every((i) => !i.duplicidade?.pendente));
  const escolhas = Object.fromEntries(p.map(i => [i.chave_revisao, { duplicidade: 'distinta' }]));
  const insistida = await importacao.classificar(db, conta, [lido('SYN-A'), lido('SYN-B'), lido('SYN-A')], 'ofx', { escolhas });
  assert.deepEqual(insistida.map(i => i.situacao), ['nova', 'nova', 'duplicada']);
});

test('duas confirmações concorrentes das ocorrências revisadas gravam um único conjunto', async (t) => {
  const { db, enviar, previa, confirmar } = await cenario(t);
  const ids = [await enviar(cabecalho + compra + compra)];
  const p = await previa(ids);
  const escolhas = { [p.itens[1].chave_revisao]: { duplicidade: 'distinta' } };
  const revista = await previa(ids, escolhas);
  const rs = await Promise.allSettled([confirmar(ids, revista, escolhas), confirmar(ids, revista, escolhas)]);
  assert.equal(rs.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(rs.find((r) => r.status === 'rejected').reason.status, 409);
  assert.equal((await db.um('select count(*)::int n from transacoes')).n, 2);
});
