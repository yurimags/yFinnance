import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoMigrado, fecharBanco, contaCorrente, cartao, categoriaPorNome } from './ajuda.mjs';
import * as transacoes from '../src/dominio/transacoes.mjs';
import * as faturas from '../src/dominio/faturas.mjs';
import * as assinaturas from '../src/dominio/assinaturas.mjs';
import * as orcamentos from '../src/dominio/orcamentos.mjs';
import { somarMesesNoMes } from '../src/core/datas.mjs';
import * as importacao from '../src/dominio/importacao.mjs';
import { TETO_CENTAVOS } from '../src/core/money.mjs';

// Regressões da revisão de lançamento de 07/12: dinheiro e concorrência reais no PG isolado.
test('pagamentos simultâneos gravam um único par e a edição genérica preserva o pagamento', async t => {
  const db = await bancoMigrado(); t.after(() => fecharBanco(db));
  const cc = await contaCorrente(db);
  const c = await cartao(db);
  await transacoes.criar(db, { conta_id:c.conta_id, data:'2026-12-02', descricao:'Compra sintética', valor_centavos:-10000 });
  await faturas.vincularCompras(db,c.conta_id,{hoje:'2026-12-15'});
  const [f] = await faturas.listar(db,{contaId:c.conta_id,hoje:'2026-12-15'});
  const pagar = () => faturas.registrarPagamento(db,f.fatura_id,{contaOrigemId:cc.conta_id,data:'2026-12-15'});
  const rs = await Promise.allSettled([pagar(),pagar()]);
  assert.equal(rs.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(rs.find(r=>r.status==='rejected').reason.status,409);
  const pago = rs.find(r=>r.status==='fulfilled').value;
  assert.equal((await db.um('select count(*)::int n from transacoes where pagamento_de_fatura_id=$1',[f.fatura_id])).n,2);
  for (const id of [pago.transacao_saida_id,pago.transacao_entrada_id]) {
    await assert.rejects(()=>transacoes.atualizar(db,id,{valor_centavos:1234}),e=>e.status===409);
    await assert.rejects(()=>transacoes.excluir(db,id),e=>e.status===409);
  }
  await faturas.desfazerPagamento(db,f.fatura_id);
  assert.equal((await db.um('select count(*)::int n from transacoes')).n,1);
});

test('mudar o dia da recorrência e provisionar em paralelo preserva uma cobrança por competência', async t => {
  const db=await bancoMigrado(); t.after(()=>fecharBanco(db));
  const cc=await contaCorrente(db);
  const a=await assinaturas.criar(db,{nome:'Mensal sintética',conta_id:cc.conta_id,valor_centavos:9000,periodicidade:'mensal',dia_cobranca:5,data_inicio:'2026-12-01',lancar_automatico:1});
  await assinaturas.provisionar(db,{hoje:'2026-12-20',mesesRetroativos:0});
  await assinaturas.atualizar(db,a.assinatura_id,{dia_cobranca:10});
  await Promise.all([assinaturas.provisionar(db,{hoje:'2026-12-20',mesesRetroativos:0}),assinaturas.provisionar(db,{hoje:'2026-12-20',mesesRetroativos:0})]);
  const linhas=await db.todos('select data,valor_centavos from transacoes where assinatura_id=$1',[a.assinatura_id]);
  assert.deepEqual(linhas,[{data:'2026-12-05',valor_centavos:-9000}]);
});

test('rollover percorre mais de 36 meses e estorno vinculado reduz o gasto da categoria', async t=>{
  const db=await bancoMigrado(); t.after(()=>fecharBanco(db));
  const cc=await contaCorrente(db);
  const cat=await categoriaPorNome(db,'Mercado');
  for(let i=0;i<40;i++) await orcamentos.definir(db,{categoria_id:cat.categoria_id,mes:somarMesesNoMes('2023-01',i),valor_centavos:10000,rollover:1});
  assert.equal(await orcamentos.saldoAcumulado(db,cat.categoria_id,'2026-05'),400000);
  const compra=await transacoes.criar(db,{conta_id:cc.conta_id,data:'2026-05-02',descricao:'Compra sintética',valor_centavos:-10000,categoria_id:cat.categoria_id});
  const estorno=await transacoes.criar(db,{conta_id:cc.conta_id,data:'2026-05-03',descricao:'Estorno sintético',valor_centavos:3000,categoria_id:cat.categoria_id});
  await db.executar('update transacoes set estorno_de_id=$1 where transacao_id=$2',[compra.transacao_id,estorno.transacao_id]);
  assert.equal(await orcamentos.gastoDaCategoria(db,cat.categoria_id,'2026-05'),7000);
});

test('confirmação de importação rejeita valor além do teto sem gravar lote ou lançamento', async t=>{
  const db=await bancoMigrado(); t.after(()=>fecharBanco(db));
  const cc=await contaCorrente(db);
  for(const valor of [TETO_CENTAVOS+1,-TETO_CENTAVOS-1]) {
    const [item] = await importacao.classificar(db,cc,[{data:'2026-12-01',descricao_original:'Sintético',valor_centavos:valor}],'csv_conta');
    await assert.rejects(()=>importacao.confirmar(db,{
      arquivo:'sintetico.csv',formato:'csv_conta',contaId:cc.conta_id,
      itens:[item], hashesAceitos:[item.hash_dedupe],
    }),e=>e.status===400 && e.campo==='itens');
  }
  assert.equal((await db.um('select count(*)::int n from transacoes')).n,0);
  assert.equal((await db.um('select count(*)::int n from lotes_importacao')).n,0);
});

test('reversões simultâneas de uma importação produzem um único efeito e uma recusa explícita',async t=>{
  const db=await bancoMigrado();t.after(()=>fecharBanco(db));const cc=await contaCorrente(db);
  const [item]=await importacao.classificar(db,cc,[{data:'2026-12-01',descricao_original:'Reversão sintética',valor_centavos:-1200}],'csv_conta');
  const lote=await importacao.confirmar(db,{arquivo:'reversao.csv',formato:'csv_conta',contaId:cc.conta_id,itens:[item],hashesAceitos:[item.hash_dedupe]});
  const resultados=await Promise.allSettled([importacao.desfazer(db,lote.lote_id),importacao.desfazer(db,lote.lote_id)]);
  assert.equal(resultados.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(resultados.find(r=>r.status==='rejected').reason.status,409);
  assert.equal((await db.um('select count(*)::int n from transacoes')).n,0);
});
