import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { guardarArquivo, inspecionar } from '../src/dominio/importacao.mjs';
import { bancoMigrado, fecharBanco, servidorDeTeste, contaCorrente } from './ajuda.mjs';

const comando = fileURLToPath(new URL('../src/ferramentas/expurgar-anexos.mjs', import.meta.url));
const csv = Buffer.from('Data;Histórico;Valor (R$)\n03/08/2026;MERCADO SINTETICO;-89,90\n');

function executar(tenant, codigo, ...opcoes) {
  const resultado = spawnSync(process.execPath, [comando, tenant, '--json', ...opcoes], { encoding: 'utf8' });
  if (resultado.error) throw resultado.error;
  assert.equal(resultado.status, codigo, resultado.stderr);
  const { seco, vencidos, apagados } = JSON.parse(resultado.stdout);
  return { seco, vencidos, apagados };
}

async function idsDeAnexos(db) {
  const linhas = await db.todos('select arquivo_id from arquivos_importados order by arquivo_id');
  return linhas.map(linha => Number(linha.arquivo_id));
}

test('expurgo de anexos só aplica ao vencido do assinante escolhido e preserva o lote importado', async (t) => {
  const s = await servidorDeTeste();
  t.after(() => s.fechar());
  const outro = await bancoMigrado();
  t.after(() => fecharBanco(outro));

  const conta = await contaCorrente(s.db);
  const anexo = await guardarArquivo(s.db, { nome: 'extrato-importado.csv', conteudo: csv });
  const vigente = await guardarArquivo(s.db, { nome: 'anexo-vigente.csv', conteudo: csv });
  const antigo = new Date(Date.now() - 40 * 86400000);
  const deOutro = await guardarArquivo(outro, { nome: 'anexo-do-outro.csv', conteudo: csv, agora: antigo });

  const { mapeamento } = await inspecionar(s.db, anexo.arquivo_id, { delimitador: ';', temCabecalho: true });
  const previa = await s.pedir('/api/importar/previa', { metodo: 'POST', corpo: {
    arquivo_id: anexo.arquivo_id, conta_id: conta.conta_id, formato: 'csv_conta',
    mapeamento, tem_cabecalho: true, delimitador: ';',
  } });
  assert.equal(previa.status, 200, JSON.stringify(previa.corpo));
  const lote = await s.pedir('/api/importar/confirmar', { metodo: 'POST', corpo: {
    arquivo: anexo.nome, conta_id: conta.conta_id, formato: 'csv_conta', bytes: anexo.bytes,
    hash_arquivo: anexo.hash_arquivo, itens: previa.corpo.itens,
    hashes_aceitos: previa.corpo.itens.map(item => item.hash_dedupe),
  } });
  assert.equal(lote.status, 201, JSON.stringify(lote.corpo));

  // Envelhece apenas o anexo já importado, com o mesmo prazo de 30 dias do outro.
  await s.db.executar('update arquivos_importados set recebido_em = $1, expira_em = $2 where arquivo_id = $3',
    [antigo.toISOString(), deOutro.expira_em, anexo.arquivo_id]);
  assert.deepEqual(executar(s.db.__slug, 2), { seco: true, vencidos: 1, apagados: 0 });
  assert.deepEqual(await idsDeAnexos(s.db), [anexo.arquivo_id, vigente.arquivo_id]);

  assert.deepEqual(executar(s.db.__slug, 0, '--aplicar'), { seco: false, vencidos: 1, apagados: 1 });
  assert.deepEqual(await idsDeAnexos(s.db), [vigente.arquivo_id]);
  assert.deepEqual(await idsDeAnexos(outro), [deOutro.arquivo_id]);
  assert.deepEqual(executar(s.db.__slug, 0, '--aplicar'), { seco: false, vencidos: 0, apagados: 0 });

  const lancamentos = await s.pedir('/api/transacoes');
  assert.equal(lancamentos.status, 200);
  assert.equal(lancamentos.corpo.total, 1);
  assert.equal(lancamentos.corpo.linhas[0].valor_centavos, -8990);
  assert.equal((await s.pedir(`/api/importar/lotes/${lote.corpo.lote_id}`, { metodo: 'DELETE' })).status, 200);
  const aposReversao = await s.pedir('/api/transacoes');
  assert.equal(aposReversao.status, 200);
  assert.equal(aposReversao.corpo.total, 0);
});
