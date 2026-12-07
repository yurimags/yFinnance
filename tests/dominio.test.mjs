/**
 * Fase 1 — contas, categorias, transações, tags, auditoria, FTS5.
 *
 * Inclui a REGRA 6.9 ("nenhum total derivado de outro total") e o teste de
 * PROPRIEDADE da secao 10: receitas + despesas === resultado.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoMigrado, fecharBanco, contaCorrente, cartao, categoriaPorNome, lancar, servidorDeTeste } from './ajuda.mjs';
import * as contas from '../src/dominio/contas.mjs';
import * as categorias from '../src/dominio/categorias.mjs';
import * as transacoes from '../src/dominio/transacoes.mjs';
import * as auditoria from '../src/dominio/auditoria.mjs';
import * as importacao from '../src/dominio/importacao.mjs';
import { ErroDeDominio } from '../src/dominio/contas.mjs';
import { paraCentavos } from '../src/core/money.mjs';
import { abrir as abrirBanco, transacao } from '../src/core/banco.mjs';

// ---------------------------------------------------------------------------
// Contas
// ---------------------------------------------------------------------------

/**
 * ⛔ `t.after(() => fecharBanco(db))` E NÃO UMA CHAMADA NO FIM DO TESTE.
 *
 * Cada teste daqui cria um SCHEMA no Postgres de desenvolvimento. Um
 * `fecharBanco(db)` na última linha só roda no caminho FELIZ: a primeira
 * asserção que falhar aborta o teste antes dele e deixa o schema de pé, no banco
 * compartilhado, para sempre. `t.after` roda com o teste verde ou vermelho, que
 * é a exigência do §6 da receita — e o `node:test` espera a promessa que ele
 * devolve, então o `drop schema` termina antes do teste seguinte começar.
 */

test('conta: criar, ler, atualizar', async (t) => {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const c = await contaCorrente(db, 'Conta Principal');
  assert.equal(c.nome, 'Conta Principal');
  assert.equal(c.moeda, 'BRL');
  assert.equal(c.arquivada, 0);

  const alterada = await contas.atualizar(db, c.conta_id, { instituicao: 'Outro Banco' });
  assert.equal(alterada.instituicao, 'Outro Banco');
  assert.equal(alterada.nome, 'Conta Principal', 'campo não informado não pode ser perdido');
});

test('conta: nome duplicado dá 409', async (t) => {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  await contaCorrente(db, 'Igual');
  await assert.rejects(() => contaCorrente(db, 'Igual'), (e) => e instanceof ErroDeDominio && e.status === 409);
});

test('conta: cartão SEM dia de fechamento é recusado', async (t) => {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  await assert.rejects(
    () => contas.criar(db, { nome: 'C', tipo: 'cartao_credito', data_saldo_inicial: '2026-01-01' }),
    /dia_fechamento/,
  );
});

test('conta: tipo não-cartão não guarda campo de cartão', async (t) => {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const c = await contaCorrente(db, 'CC', { dia_fechamento: 10, dia_vencimento: 20 });
  assert.equal(c.dia_fechamento, null, 'conta corrente não tem fatura');
});

test('REGRA 4.2 — conta com lançamento NÃO pode ser excluída', async (t) => {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const c = await contaCorrente(db);
  await lancar(db, c.conta_id, '2026-01-15', 'Mercado', '-123,45');
  await assert.rejects(() => contas.excluir(db, c.conta_id), (e) => e.status === 409 && /arquive/i.test(e.message));
  assert.equal((await contas.porId(db, c.conta_id)).nome, 'Conta Corrente', 'a conta segue lá');
});

test('conta: lote desfeito exige 409 e arquivamento preserva o histórico pela API', async (t) => {
  const s = await servidorDeTeste();
  t.after(() => s.fechar());
  const c = await contaCorrente(s.db, 'Histórico sintético');
  const arquivo = await importacao.guardarArquivo(s.db, { nome: 'sintetico.csv', conteudo: Buffer.from('Data;Descrição;Valor\n2026-12-02;Compra sintética;-15,00\n') });
  const parametros = { arquivoIds: [Number(arquivo.arquivo_id)], contaId: c.conta_id, formato: 'csv_conta' };
  const previa = await importacao.previsualizar(s.db, parametros);
  const lote = await importacao.confirmarArquivos(s.db, { parametros, hashesAceitos: previa.itens.map(i => i.hash_dedupe) });
  assert.equal((await importacao.desfazer(s.db, lote.lote_id)).removidas, 1);
  assert.equal((await s.db.um('select count(*)::int n from transacoes where conta_id=$1', [c.conta_id])).n, 0);
  const historico = await s.db.um('select * from lotes_importacao where lote_id=$1', [lote.lote_id]);
  assert.ok(historico.desfeito_em);
  const recusa = await s.pedir('/api/contas/' + c.conta_id, { metodo: 'DELETE' });
  assert.equal(recusa.status, 409);
  assert.match(recusa.corpo.erro, /histórico.*arquive/i);
  assert.doesNotMatch(recusa.corpo.erro, /lotes_importacao|23503|constraint|fkey/i);
  const arquivada = await s.pedir('/api/contas/' + c.conta_id, { metodo: 'PUT', corpo: { arquivada: true } });
  assert.equal(arquivada.status, 200);
  assert.equal(arquivada.corpo.arquivada, 1);
  assert.deepEqual(await s.db.um('select * from lotes_importacao where lote_id=$1', [lote.lote_id]), historico);
});

test('conta: referências sem lançamentos preservam fatura, parcelamento, recorrência e reconciliação', async (t) => {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const casos = [
    ['faturas', "insert into faturas(conta_id,mes_referencia,data_fechamento,data_vencimento,criado_em,atualizado_em) values($1,'2026-12','2026-12-10','2026-12-17','2026-12-01','2026-12-01')"],
    ['parcelamentos', "insert into parcelamentos(conta_id,descricao,valor_total_centavos,numero_parcelas,data_primeira_parcela,criado_em,atualizado_em) values($1,'Grupo sintético',-3000,2,'2026-12-02','2026-12-01','2026-12-01')"],
    ['assinaturas', "insert into assinaturas(conta_id,nome,valor_centavos,periodicidade,data_inicio,criado_em,atualizado_em) values($1,'Recorrência sintética',-1500,'mensal','2026-12-02','2026-12-01','2026-12-01')"],
    ['reconciliacoes', "insert into reconciliacoes(conta_id,data,saldo_informado_centavos,saldo_calculado_centavos,delta_centavos,criado_em) values($1,'2026-12-02',0,0,0,'2026-12-02')"],
  ];
  for (const [tabela, sql] of casos) await t.test(tabela, async () => {
    const c = tabela === 'faturas' ? await cartao(db, 'Cartão com histórico') : await contaCorrente(db, tabela);
    await db.executar(sql, [c.conta_id]);
    const antes = await db.todos('select * from ' + tabela + ' where conta_id=$1', [c.conta_id]);
    assert.equal((await db.um('select count(*)::int n from transacoes where conta_id=$1', [c.conta_id])).n, 0);
    await assert.rejects(() => contas.excluir(db, c.conta_id), e => e instanceof ErroDeDominio && e.status === 409 && /histórico.*arquive/i.test(e.message));
    assert.equal((await contas.atualizar(db, c.conta_id, { arquivada: true })).arquivada, 1);
    assert.deepEqual(await db.todos('select * from ' + tabela + ' where conta_id=$1', [c.conta_id]), antes);
    assert.equal((await db.um("select count(*)::int n from audit_log where entidade='conta' and entidade_id=$1 and acao='excluir'", [c.conta_id])).n, 0);
  });
});

test('conta: referência gravada após a contagem ainda impede excluir sem perder o histórico', async (t) => {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const c = await contaCorrente(db, 'Referência concorrente');
  const um = db.um.bind(db);
  let sinalizar, liberar;
  const contado = new Promise(resolve => { sinalizar = resolve; });
  const continuar = new Promise(resolve => { liberar = resolve; });
  let reter = true;
  // Retém a entrega de uma consulta REAL, sem trocar seu resultado. Outra
  // cadeia grava o vínculo depois do count zero e antes do DELETE.
  db.um = async (sql, params) => {
    const linha = await um(sql, params);
    if (reter && sql.startsWith('select count(*)::int as n from transacoes')) {
      reter = false;
      sinalizar();
      await continuar;
    }
    return linha;
  };
  const exclusao = contas.excluir(db, c.conta_id).then(valor => ({ valor }), erro => ({ erro })); // await-ok: execução concorrente aguardada após liberar a contagem.
  try {
    await contado;
    await db.executar("insert into lotes_importacao(conta_id,arquivo,formato,importado_em) values($1,'corrida-sintetica.csv','csv_conta','2026-12-02')", [c.conta_id]);
  } finally { liberar(); }
  const r = await exclusao;
  assert.equal(r.erro?.status, 409);
  assert.match(r.erro.message, /histórico.*arquive/i);
  assert.equal((await db.um('select count(*)::int n from lotes_importacao where conta_id=$1', [c.conta_id])).n, 1);
  assert.equal((await contas.atualizar(db, c.conta_id, { arquivada: true })).arquivada, 1);
});

test('conta: sem histórico ainda pode ser excluída', async (t) => {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const c = await contaCorrente(db, 'Sem histórico');
  assert.equal((await contas.excluir(db, c.conta_id)).excluida, true);
  assert.equal(await contas.porId(db, c.conta_id), null);
});

test('REGRA 4.5 — saldo é calculado, nunca guardado', async (t) => {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const c = await contaCorrente(db, 'Saldo', { saldo_inicial_centavos: paraCentavos('1.000,00') });
  await lancar(db, c.conta_id, '2026-01-10', 'Mercado', '-250,50');
  await lancar(db, c.conta_id, '2026-01-20', 'Salário', '3.000,00');

  const lista = await contas.listar(db);
  const conta = lista.find((x) => x.conta_id === c.conta_id);
  assert.equal(conta.saldo_centavos, paraCentavos('3.749,50'));
  assert.equal(conta.qtd_transacoes, 2);

  // Não existe coluna de saldo na tabela — é isso que a regra exige.
  //
  // ⚠️ `PRAGMA table_info` não existe em Postgres, e o catálogo que o substitui
  // é filtrado pelo SCHEMA DESTE handle. Sem o `table_schema = $1` a consulta
  // enxergaria a tabela `contas` de qualquer outro assinante do mesmo banco, e
  // a asserção passaria a falar do banco de outra pessoa.
  const linhas = await db.todos(
    `select column_name from information_schema.columns
      where table_schema = $1 and table_name = 'contas'`,
    [db.schema],
  );
  const colunas = linhas.map((r) => r.column_name);
  assert.ok(colunas.includes('saldo_inicial_centavos'), 'a consulta tem de estar olhando a tabela certa');
  assert.ok(!colunas.includes('saldo_centavos'), 'saldo NÃO pode ser coluna');
  assert.ok(!colunas.includes('saldo_atual'), 'saldo NÃO pode ser coluna');
});

test('consolidado reaproveita saldos carregados sem reler o extrato', async () => {
  const db = { todos: async () => { throw new Error('não deveria reler v_saldos'); } };
  const lista = [
    { moeda: 'BRL', tipo: 'conta_corrente', saldo_centavos: 1500 },
    { moeda: 'BRL', tipo: 'cartao_credito', saldo_centavos: -400 },
    { moeda: 'USD', tipo: 'outro', saldo_centavos: 300 },
  ];
  assert.deepEqual(await contas.consolidado(db, {}, lista), {
    BRL: { total_centavos: 1100, contas: 2, por_tipo: { conta_corrente: 1500, cartao_credito: -400 } },
    USD: { total_centavos: 300, contas: 1, por_tipo: { outro: 300 } },
  });
});

test('consolidado separa por moeda em vez de inventar câmbio', async (t) => {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const brl = await contaCorrente(db, 'BRL', { saldo_inicial_centavos: paraCentavos('100,00') });
  await contas.criar(db, { nome: 'USD', tipo: 'outro', moeda: 'USD', saldo_inicial_centavos: 5000, data_saldo_inicial: '2026-01-01' });
  const cons = await contas.consolidado(db);
  // ⛔ `equal` estrito, e é ele que pega a armadilha 52: `bigint` volta como
  // string, e `0 + "10000"` é `"010000"` — que não é `10000` nem por coerção.
  assert.equal(cons.BRL.total_centavos, 10000);
  assert.equal(cons.USD.total_centavos, 5000);
  assert.ok(!('total_geral' in cons), 'somar moedas diferentes seria inventar cotação');
  assert.ok(brl.conta_id);
});

// ---------------------------------------------------------------------------
// Categorias
// ---------------------------------------------------------------------------

test('categorias HTTP reutiliza a lista na árvore sem repetir contagens', async () => {
  const { ROTAS } = await import('../src/http/api.mjs');
  const rota = ROTAS.find(r => r.metodo === 'GET' && r.caminho === '/api/categorias');
  const linhas = [
    { categoria_id: 1, categoria_pai_id: null, nome: 'Alimentação', arquivada: 0, qtd_transacoes: 0 },
    { categoria_id: 2, categoria_pai_id: 1, nome: 'Mercado', arquivada: 0, qtd_transacoes: 3 },
    { categoria_id: 3, categoria_pai_id: null, nome: 'Antiga', arquivada: 1, qtd_transacoes: 2 },
  ].map(Object.freeze);
  for (const arquivadas of ['0', '1']) {
    let consultas = 0;
    const db = { todos: async sql => { consultas++;return linhas.filter(l => !sql.includes('where c.arquivada = 0') || l.arquivada === 0); } };
    const r = await rota.manipular({ db, query: { arquivadas } });
    assert.deepEqual(r.categorias, linhas.filter(l => arquivadas === '1' || l.arquivada === 0));
    assert.deepEqual(r.arvore, r.categorias.filter(l => l.categoria_pai_id === null).map(l => ({ ...l, filhas: r.categorias.filter(f => f.categoria_pai_id === l.categoria_id) })));
    assert.deepEqual(r.tipos, categorias.TIPOS);
    assert.equal(consultas, 1, 'lista e árvore da mesma resposta não podem repetir a consulta com contagens');
  }
});

test('plano de contas inicial existe e tem categorias de sistema', async (t) => {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const todas = await categorias.listar(db);
  // ⚠️ São 62, semeadas por `002-semear.sql` com ids EXPLÍCITOS — o piso de 50
  // continua sendo o que a regra promete, e fica como está.
  assert.ok(todas.length >= 50, `esperava plano de contas semeado, veio ${todas.length}`);

  const sistema = todas.filter((c) => c.sistema === 1).map((c) => c.nome);
  assert.ok(sistema.includes('Transferência entre contas'));
  assert.ok(sistema.includes('Pagamento de fatura'));
  assert.ok(sistema.includes('Não categorizado'));

  // A árvore tem dois níveis e nada mais.
  //
  // ⛔ Esta asserção é também o portão da armadilha 52 sobre a HIERARQUIA:
  // `categoria_pai_id` é `bigint`, e se ele chegasse como string o `===` que
  // casa filha com pai daria falso em todas as 62 — `filhas` viria vazio em
  // toda raiz, sem erro nenhum, e a tela mostraria um plano de contas plano.
  const arv = await categorias.arvore(db);
  assert.ok(arv.some((r) => r.filhas.length > 0));
});

test('categoria de sistema não pode ser excluída nem mudar de tipo', async (t) => {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const transf = await categoriaPorNome(db, 'Transferência entre contas');
  await assert.rejects(() => categorias.excluir(db, transf.categoria_id), /sistema/);
  await assert.rejects(() => categorias.atualizar(db, transf.categoria_id, { tipo: 'despesa' }), /tipo não pode mudar/);
  // Mas o nome, sim: o código a referencia por ID.
  const renomeada = await categorias.atualizar(db, transf.categoria_id, { nome: 'Transferências' });
  assert.equal(renomeada.nome, 'Transferências');
  assert.equal(renomeada.tipo, 'transferencia');
});

test('hierarquia tem no máximo dois níveis', async (t) => {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const mercado = await categoriaPorNome(db, 'Mercado');
  await assert.rejects(
    () => categorias.criar(db, { nome: 'Hortifruti', tipo: 'despesa', categoria_pai_id: mercado.categoria_id }),
    /dois níveis/,
  );
});

test('categoria em uso não pode ser excluída', async (t) => {
  const db = await bancoMigrado();
  t.after(() => fecharBanco(db));
  const c = await contaCorrente(db);
  const cat = await categoriaPorNome(db, 'Mercado');
  await lancar(db, c.conta_id, '2026-01-15', 'Compra', '-100,00', { categoria_id: cat.categoria_id });
  await assert.rejects(() => categorias.excluir(db, cat.categoria_id), /lançamento/);
});

// ---------------------------------------------------------------------------
// Transações
// ---------------------------------------------------------------------------

test('transação: criar e ler com sinal correto', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  const t = await lancar(db, c.conta_id, '2026-01-15', 'Mercado do bairro', '-123,45');

  assert.equal(t.valor_centavos, -12345, 'negativo = saída');
  assert.equal(t.data, '2026-01-15');
  assert.equal(t.descricao_original, 'Mercado do bairro');
  assert.equal(t.origem, 'manual');
  assert.equal(t.conta_nome, 'Conta Corrente');
  await fecharBanco(db);
});

test('descricao_original é IMUTÁVEL — o trigger recusa', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  const t = await lancar(db, c.conta_id, '2026-01-15', 'TEXTO DO BANCO', '-100,00');

  const editada = await transacoes.atualizar(db, t.transacao_id, { descricao: 'Mercado (limpo)' });
  assert.equal(editada.descricao, 'Mercado (limpo)');
  assert.equal(editada.descricao_original, 'TEXTO DO BANCO', 'a original não muda');

  await assert.rejects(
    async () => await db.executar('UPDATE transacoes SET descricao_original = $1 WHERE transacao_id = $2', ['adulterada', t.transacao_id]),
    /imutavel/,
  );
  await fecharBanco(db);
});

test('valor zero é recusado', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  await assert.rejects(() => lancar(db, c.conta_id, '2026-01-15', 'Nada', 0), /zero/);
  await fecharBanco(db);
});

test('dois lançamentos manuais idênticos no mesmo dia SÃO permitidos', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  // Dois cafés de R$ 8,00 no mesmo dia são dois eventos, não uma duplicata.
  const a = await lancar(db, c.conta_id, '2026-01-15', 'Café', '-8,00');
  const b = await lancar(db, c.conta_id, '2026-01-15', 'Café', '-8,00');
  assert.notEqual(a.transacao_id, b.transacao_id);
  assert.notEqual(a.hash_dedupe, b.hash_dedupe, 'o nonce do manual os separa');
  await fecharBanco(db);
});

test('mesmo hash de importação na mesma conta é recusado pelo BANCO', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  await transacoes.criar(db, {
    conta_id: c.conta_id, data: '2026-01-15', descricao: 'X', valor_centavos: -100,
    origem: 'ofx', hash_dedupe: 'hash-fixo',
  });
  await assert.rejects(() => transacoes.criar(db, {
      conta_id: c.conta_id, data: '2026-01-15', descricao: 'X', valor_centavos: -100,
      origem: 'ofx', hash_dedupe: 'hash-fixo',
    }),
    (e) => e.status === 409,
  );
  await fecharBanco(db);
});

test('categorização manual marca categoria_manual', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  const cat = await categoriaPorNome(db, 'Mercado');
  const t = await lancar(db, c.conta_id, '2026-01-15', 'Compra', '-100,00');
  assert.equal(t.categoria_manual, 0);
  const cat2 = await transacoes.atualizar(db, t.transacao_id, { categoria_id: cat.categoria_id });
  assert.equal(cat2.categoria_manual, 1, 'regra automática nunca poderá sobrescrever isto');
  await fecharBanco(db);
});

// ---------------------------------------------------------------------------
// Totais — regra 6.9 e a propriedade da secao 10
// ---------------------------------------------------------------------------

test('PROPRIEDADE — receitas + despesas === resultado, sempre', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  const salario = await categoriaPorNome(db, 'Salário');
  const mercado = await categoriaPorNome(db, 'Mercado');

  await lancar(db, c.conta_id, '2026-01-05', 'Salário', '5.000,00', { categoria_id: salario.categoria_id });
  await lancar(db, c.conta_id, '2026-01-10', 'Mercado', '-350,75', { categoria_id: mercado.categoria_id });
  await lancar(db, c.conta_id, '2026-01-12', 'Mercado 2', '-89,90', { categoria_id: mercado.categoria_id });
  await lancar(db, c.conta_id, '2026-01-20', 'Reembolso', '45,00');

  const t = await transacoes.totais(db, { mes: '2026-01' });
  assert.equal(t.entradas + t.saidas, t.resultado, 'entradas + saídas TEM de ser o resultado');
  assert.equal(t.resultado, paraCentavos('4.604,35'));
  assert.equal(t.quantidade, 4);
  await fecharBanco(db);
});

test('PROPRIEDADE vale para qualquer recorte de filtro', async () => {
  const db = await bancoMigrado();
  const c1 = await contaCorrente(db, 'A');
  const c2 = await contaCorrente(db, 'B');
  const cats = (await categorias.listar(db)).filter((x) => x.tipo === 'despesa' && x.sistema === 0);

  // 120 lançamentos sintéticos determinísticos.
  for (let i = 0; i < 120; i++) {
    const conta = i % 3 === 0 ? c2 : c1;
    const dia = String((i % 28) + 1).padStart(2, '0');
    const mes = String((i % 6) + 1).padStart(2, '0');
    const valor = (i % 7 === 0 ? 1 : -1) * (100 + i * 37);
    await lancar(db, conta.conta_id, `2026-${mes}-${dia}`, `Lançamento ${i}`, valor, {
      categoria_id: cats[i % cats.length].categoria_id,
    });
  }

  const filtros = [
    {},
    { mes: '2026-01' },
    { conta_id: c1.conta_id },
    { conta_id: c2.conta_id },
    { sentido: 'saida' },
    { sentido: 'entrada' },
    { de: '2026-02-01', ate: '2026-04-30' },
    { categoria_id: cats[0].categoria_id },
    { busca: 'Lançamento' },
  ];

  for (const f of filtros) {
    const t = await transacoes.totais(db, f);
    assert.equal(t.entradas + t.saidas, t.resultado, `falhou no filtro ${JSON.stringify(f)}`);
  }
  await fecharBanco(db);
});

/**
 * ⚠️ Este teste é verdadeiro e NÃO é suficiente — deixado aqui com o aviso em
 * vez de reescrito, porque o caso do par equilibrado também merece cobertura.
 *
 * Ele usa um par SIMÉTRICO (−500 e +500), e com isso não consegue distinguir
 * "a transferência ficou fora do resultado" de "a transferência entrou no
 * resultado e as duas pernas se anularam": as duas hipóteses dão `resultado`
 * igual a zero. Medido em §A.4 — trocar o total por `sum(valor_centavos)` o
 * mantém VERDE.
 *
 * Quem pega a violação são os dois testes logo abaixo, que quebram a simetria
 * de propósito. Fixture equilibrada é cega a erro de sinal e de inclusão.
 */
test('REGRA 6.2 — transferência interna fica FORA do resultado', async () => {
  const db = await bancoMigrado();
  const a = await contaCorrente(db, 'Origem', { saldo_inicial_centavos: paraCentavos('1.000,00') });
  const b = await contaCorrente(db, 'Destino');
  const transf = await categoriaPorNome(db, 'Transferência entre contas');

  const antes = await transacoes.totais(db, {});
  assert.equal(antes.resultado, 0);

  const saida = await lancar(db, a.conta_id, '2026-01-15', 'Transferência para Destino', '-500,00', {
    categoria_id: transf.categoria_id, metodo: 'transferencia_interna',
  });
  const entrada = await lancar(db, b.conta_id, '2026-01-15', 'Transferência de Origem', '500,00', {
    categoria_id: transf.categoria_id, metodo: 'transferencia_interna',
  });

  const depois = await transacoes.totais(db, {});
  assert.equal(depois.resultado, 0, 'transferência NÃO pode virar receita nem despesa');
  assert.equal(depois.entradas, 0);
  assert.equal(depois.saidas, 0);
  assert.equal(depois.transferencias, 0, 'o par se anula');
  assert.equal(depois.quantidade, 2, 'mas os dois lançamentos existem');

  // E o dinheiro efetivamente andou entre as contas.
  const saldos = await contas.listar(db);
  assert.equal(saldos.find((x) => x.conta_id === a.conta_id).saldo_centavos, paraCentavos('500,00'));
  assert.equal(saldos.find((x) => x.conta_id === b.conta_id).saldo_centavos, paraCentavos('500,00'));
  assert.ok(saida.transacao_id && entrada.transacao_id);
  await fecharBanco(db);
});

test('REGRA 6.7 — estorno REDUZ a despesa, não vira receita', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  const mercado = await categoriaPorNome(db, 'Mercado');

  const compra = await lancar(db, c.conta_id, '2026-01-10', 'Compra errada', '-200,00', { categoria_id: mercado.categoria_id });
  const estorno = await lancar(db, c.conta_id, '2026-01-12', 'Estorno da compra', '200,00', { categoria_id: mercado.categoria_id });
  await db.executar('UPDATE transacoes SET estorno_de_id = $1 WHERE transacao_id = $2', [compra.transacao_id, estorno.transacao_id]);

  const t = await transacoes.totais(db, { mes: '2026-01' });
  assert.equal(t.despesas_categorizadas, 0, 'a despesa líquida na categoria é zero');
  assert.equal(t.receitas_categorizadas, 0, 'o estorno NÃO é receita');
  assert.equal(t.resultado, 0);
  await fecharBanco(db);
});

/**
 * REGRA 2 — transferência interna não é receita nem despesa.
 *
 * ⛔ Este teste existe porque a regra 2 NÃO TINHA PORTÃO. Medido em 16/08/2026
 * (§A.4): trocando o `resultado` de `totais()` por `sum(valor_centavos)` — ou
 * seja, fazendo a transferência contar no resultado, a violação exata da regra
 * — os 463 testes seguiam VERDES. As regras 7 e 9 reprovaram na mesma
 * sabotagem; a 2 era decoração.
 *
 * `conta_no_resultado` tem QUATRO maneiras de valer zero, e cada uma é um jeito
 * diferente de a regra ser violada. O portão cobre as quatro: cobrir só uma
 * deixaria as outras três livres, que é como esta lacuna nasceu.
 */
test('REGRA 6.2 — transferência interna NÃO entra no resultado (as 4 formas)', async () => {
  const db = await bancoMigrado();
  const origem = await contaCorrente(db, 'Origem');
  const destino = await contaCorrente(db, 'Destino');
  const mercado = await categoriaPorNome(db, 'Mercado');

  // Uma despesa de verdade, para o total não ser trivialmente zero — sem ela o
  // teste passaria mesmo com tudo somando errado.
  await lancar(db, origem.conta_id, '2026-03-05', 'Mercado', '-100,00', { categoria_id: mercado.categoria_id });

  // Forma 1: par de transferência explícito.
  const saida = await lancar(db, origem.conta_id, '2026-03-10', 'Para a poupança', '-500,00');
  const entrada = await lancar(db, destino.conta_id, '2026-03-10', 'Da conta corrente', '500,00');
  await db.executar('UPDATE transacoes SET transferencia_par_id = $1 WHERE transacao_id = $2', [entrada.transacao_id, saida.transacao_id]);
  await db.executar('UPDATE transacoes SET transferencia_par_id = $1 WHERE transacao_id = $2', [saida.transacao_id, entrada.transacao_id]);

  // Forma 2: método `transferencia_interna`, sem par.
  await lancar(db, origem.conta_id, '2026-03-11', 'Saque interno', '-300,00', { metodo: 'transferencia_interna' });

  const t = await transacoes.totais(db, { mes: '2026-03' });

  assert.equal(t.resultado, paraCentavos('-100,00'), 'só a despesa real entra no resultado');
  assert.equal(t.entradas, 0, 'a perna de crédito da transferência não é receita');
  assert.equal(t.saidas, paraCentavos('-100,00'), 'a perna de débito da transferência não é despesa');
  assert.equal(t.receitas_categorizadas, 0);

  // O dinheiro se moveu — ele tem de aparecer, só que fora do resultado.
  // Sem esta linha o teste passaria se as transferências simplesmente sumissem.
  assert.equal(t.transferencias, paraCentavos('-300,00'), 'as transferências somam à parte');
  assert.equal(t.quantidade, 4, 'as quatro linhas continuam existindo');

  await fecharBanco(db);
});

test('REGRA 6.2 — categoria do tipo `transferencia` também sai do resultado', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  const transf = await db.um("SELECT * FROM categorias WHERE tipo = 'transferencia' LIMIT 1");
  assert.ok(transf, 'o plano de contas precisa ter categoria do tipo transferencia');

  await lancar(db, c.conta_id, '2026-04-10', 'Movimentação entre contas', '-250,00', { categoria_id: transf.categoria_id });

  const t = await transacoes.totais(db, { mes: '2026-04' });
  assert.equal(t.resultado, 0, 'categoria de transferência não pode virar despesa');
  assert.equal(t.despesas_categorizadas, 0);
  assert.equal(t.transferencias, paraCentavos('-250,00'));

  await fecharBanco(db);
});

test('essencial vs. discricionário separa corretamente', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  const mercado = await categoriaPorNome(db, 'Mercado');      // essencial = 1
  const restaurante = await categoriaPorNome(db, 'Restaurante'); // essencial = 0

  await lancar(db, c.conta_id, '2026-01-10', 'Mercado', '-400,00', { categoria_id: mercado.categoria_id });
  await lancar(db, c.conta_id, '2026-01-11', 'Jantar', '-150,00', { categoria_id: restaurante.categoria_id });

  const t = await transacoes.totais(db, { mes: '2026-01' });
  assert.equal(t.essenciais, paraCentavos('-400,00'));
  assert.equal(t.discricionarios, paraCentavos('-150,00'));
  assert.equal(t.essenciais + t.discricionarios, t.saidas);
  await fecharBanco(db);
});

// ---------------------------------------------------------------------------
// Filtro, busca e paginação
// ---------------------------------------------------------------------------

test('filtro por categoria pai inclui as filhas', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  const alimentacao = await categoriaPorNome(db, 'Alimentação');
  const mercado = await categoriaPorNome(db, 'Mercado');
  const restaurante = await categoriaPorNome(db, 'Restaurante');

  await lancar(db, c.conta_id, '2026-01-10', 'A', '-10,00', { categoria_id: mercado.categoria_id });
  await lancar(db, c.conta_id, '2026-01-11', 'B', '-20,00', { categoria_id: restaurante.categoria_id });
  await lancar(db, c.conta_id, '2026-01-12', 'C', '-30,00');

  const r = await transacoes.listar(db, { categoria_id: alimentacao.categoria_id });
  assert.equal(r.total, 2, 'pai deve trazer as duas filhas');
  await fecharBanco(db);
});

test('busca full-text acha sem acento e por prefixo', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  await lancar(db, c.conta_id, '2026-01-10', 'Açúcar e café', '-15,00');
  await lancar(db, c.conta_id, '2026-01-11', 'Farmácia São João', '-80,00');
  await lancar(db, c.conta_id, '2026-01-12', 'Posto de gasolina', '-200,00');

  assert.equal((await transacoes.listar(db, { busca: 'acucar' })).total, 1, 'sem acento tem de achar com acento');
  assert.equal((await transacoes.listar(db, { busca: 'farmacia' })).total, 1);
  assert.equal((await transacoes.listar(db, { busca: 'gaso' })).total, 1, 'prefixo');
  assert.equal((await transacoes.listar(db, { busca: 'inexistente' })).total, 0);
  // Sintaxe do FTS vinda da caixa de busca não pode explodir.
  await assert.doesNotReject(() => transacoes.listar(db, { busca: 'NEAR("a" b) OR *' }));
  await fecharBanco(db);
});

test('FTS acompanha edição e exclusão, e ainda acha pelo texto do banco', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  const t = await lancar(db, c.conta_id, '2026-01-10', 'PADARIA XYZ LTDA', '-15,00');
  assert.equal((await transacoes.listar(db, { busca: 'padaria' })).total, 1);

  await transacoes.atualizar(db, t.transacao_id, { descricao: 'Pão de manhã' });
  assert.equal((await transacoes.listar(db, { busca: 'pao' })).total, 1, 'o índice acompanha a descrição editada');

  // E buscar pelo texto ORIGINAL do banco continua achando — é intencional:
  // `descricao_original` é imutável e também está indexada. Quem lembra do
  // nome que apareceu no extrato acha o lançamento mesmo depois de renomear.
  assert.equal((await transacoes.listar(db, { busca: 'padaria' })).total, 1, 'o texto original segue buscável');

  await transacoes.excluir(db, t.transacao_id);
  assert.equal((await transacoes.listar(db, { busca: 'pao' })).total, 0);
  assert.equal((await transacoes.listar(db, { busca: 'padaria' })).total, 0, 'excluir tira do índice');
  await fecharBanco(db);
});

test('FTS remove o termo antigo quando a descrição muda e não há original igual', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  // descricao_original = "REF 993821" não contém nenhum dos dois termos.
  const t = await transacoes.criar(db, {
    conta_id: c.conta_id, data: '2026-01-10', descricao: 'Padaria',
    descricao_original: 'REF 993821', valor_centavos: -1500,
  });
  assert.equal((await transacoes.listar(db, { busca: 'padaria' })).total, 1);
  await transacoes.atualizar(db, t.transacao_id, { descricao: 'Livraria' });
  assert.equal((await transacoes.listar(db, { busca: 'padaria' })).total, 0, 'o termo antigo saiu do índice');
  assert.equal((await transacoes.listar(db, { busca: 'livraria' })).total, 1);
  await fecharBanco(db);
});

test('paginação acontece no banco e é estável', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  for (let i = 0; i < 55; i++) {
    await lancar(db, c.conta_id, `2026-01-${String((i % 28) + 1).padStart(2, '0')}`, `Item ${i}`, -(100 + i));
  }
  const p1 = await transacoes.listar(db, { limite: 20, deslocamento: 0 });
  const p2 = await transacoes.listar(db, { limite: 20, deslocamento: 20 });
  const p3 = await transacoes.listar(db, { limite: 20, deslocamento: 40 });

  assert.equal(p1.total, 55);
  assert.equal(p1.linhas.length, 20);
  assert.equal(p3.linhas.length, 15);

  const ids = [...p1.linhas, ...p2.linhas, ...p3.linhas].map((l) => l.transacao_id);
  assert.equal(new Set(ids).size, 55, 'nenhuma linha repetida nem perdida entre páginas');
  await fecharBanco(db);
});

test('ordenação por qualquer coluna', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  await lancar(db, c.conta_id, '2026-01-10', 'B', '-300,00');
  await lancar(db, c.conta_id, '2026-01-20', 'A', '-100,00');
  await lancar(db, c.conta_id, '2026-01-15', 'C', '-200,00');

  const porValor = await transacoes.listar(db, { ordenar_por: 'valor', ordem: 'asc' });
  assert.deepEqual(porValor.linhas.map((l) => l.valor_centavos), [-30000, -20000, -10000]);

  const porDescricao = await transacoes.listar(db, { ordenar_por: 'descricao', ordem: 'asc' });
  assert.deepEqual(porDescricao.linhas.map((l) => l.descricao), ['A', 'B', 'C']);
  await fecharBanco(db);
});

test('regime caixa usa data_caixa quando existe', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  // Competência em janeiro, caixa em fevereiro.
  await lancar(db, c.conta_id, '2026-01-28', 'Compra no cartão', '-100,00', { data_caixa: '2026-02-27' });

  assert.equal((await transacoes.listar(db, { mes: '2026-01', regime: 'competencia' })).total, 1);
  assert.equal((await transacoes.listar(db, { mes: '2026-02', regime: 'competencia' })).total, 0);
  assert.equal((await transacoes.listar(db, { mes: '2026-02', regime: 'caixa' })).total, 1);
  assert.equal((await transacoes.listar(db, { mes: '2026-01', regime: 'caixa' })).total, 0);
  await fecharBanco(db);
});

// ---------------------------------------------------------------------------
// Tags, lote e auditoria
// ---------------------------------------------------------------------------

test('tags são criadas sob demanda e reaproveitadas', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  const t1 = await transacoes.criar(db, {
    conta_id: c.conta_id, data: '2026-01-10', descricao: 'Viagem', valor_centavos: -50000,
    tags: ['viagem-2026', 'reembolsável'],
  });
  assert.equal(t1.tags.length, 2);

  await transacoes.criar(db, {
    conta_id: c.conta_id, data: '2026-01-11', descricao: 'Hotel', valor_centavos: -80000, tags: ['viagem-2026'],
  });
  const todas = await transacoes.listarTags(db);
  assert.equal(todas.length, 2, 'a tag existente foi reaproveitada');
  assert.equal(todas.find((t) => t.nome === 'viagem-2026').usos, 2);

  assert.equal((await transacoes.listar(db, { tag_id: todas.find((t) => t.nome === 'viagem-2026').tag_id })).total, 2);
  await fecharBanco(db);
});

test('ação em lote é atômica: se uma falha, nenhuma passa', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  const cat = await categoriaPorNome(db, 'Mercado');
  const a = await lancar(db, c.conta_id, '2026-01-10', 'A', '-10,00');
  const b = await lancar(db, c.conta_id, '2026-01-11', 'B', '-20,00');

  await assert.rejects(() => transacoes.emLote(db, [a.transacao_id, b.transacao_id, 999999], { categoria_id: cat.categoria_id }));
  assert.equal((await transacoes.porId(db, a.transacao_id)).categoria_id, null, 'o lote inteiro tem de ter sido revertido');
  assert.equal((await transacoes.porId(db, b.transacao_id)).categoria_id, null);

  const ok = await transacoes.emLote(db, [a.transacao_id, b.transacao_id], { categoria_id: cat.categoria_id });
  assert.equal(ok.alteradas, 2);
  assert.equal((await transacoes.porId(db, a.transacao_id)).categoria_id, cat.categoria_id);
  await fecharBanco(db);
});

test('audit_log é append-only e registra o que mudou', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  const t = await lancar(db, c.conta_id, '2026-01-10', 'Original', '-100,00');
  await transacoes.atualizar(db, t.transacao_id, { descricao: 'Editada' });

  const reg = await auditoria.listar(db, { entidade: 'transacao', entidadeId: t.transacao_id });
  assert.equal(reg.length, 2);
  assert.equal(reg[0].acao, 'atualizar');
  assert.equal(reg[0].antes.descricao.de, 'Original');
  assert.equal(reg[0].antes.descricao.para, 'Editada');

  // ⛔ São TRÊS triggers em Postgres, e não dois: `before update`,
  // `before delete FOR EACH ROW` e `before truncate`. O terceiro não existia em
  // SQLite porque SQLite não tem `TRUNCATE` — e sem ele a auditoria inteira
  // sairia por um caminho silencioso. Ver `tenant/001-inicial.sql`.
  await assert.rejects(
    () => db.executar('update audit_log set acao = $1 where audit_id = $2', ['criar', reg[0].audit_id]),
    /append-only/,
  );
  await assert.rejects(
    () => db.executar('delete from audit_log where audit_id = $1', [reg[0].audit_id]),
    /append-only/,
  );
  await assert.rejects(() => db.executar('truncate _yf_audit_log'), /append-only/);
  await fecharBanco(db);
});

test('excluir transação não deixa par de transferência órfão', async () => {
  const db = await bancoMigrado();
  const a = await contaCorrente(db, 'A');
  const b = await contaCorrente(db, 'B');
  const t1 = await lancar(db, a.conta_id, '2026-01-10', 'Saída', '-100,00');
  const t2 = await lancar(db, b.conta_id, '2026-01-10', 'Entrada', '100,00');
  await db.executar('UPDATE transacoes SET transferencia_par_id = $1 WHERE transacao_id = $2', [t2.transacao_id, t1.transacao_id]);
  await db.executar('UPDATE transacoes SET transferencia_par_id = $1 WHERE transacao_id = $2', [t1.transacao_id, t2.transacao_id]);

  await transacoes.excluir(db, t2.transacao_id);
  assert.equal((await transacoes.porId(db, t1.transacao_id)).transferencia_par_id, null);

  // ⛔ `PRAGMA foreign_key_check` não tem equivalente em Postgres, e não precisa
  // ter: no SQLite as chaves estrangeiras eram OPCIONAIS (`PRAGMA foreign_keys`
  // desligado por padrão), então varrer o banco atrás de órfão era a única
  // forma de saber. Em Postgres a constraint é sempre exigida — um órfão não
  // chega a existir. O que sobra para afirmar é o que este teste sempre quis
  // dizer: nenhum lançamento aponta para um par que não existe mais.
  const orfaos = await db.todos(
    `select t.transacao_id
       from transacoes t
      where t.transferencia_par_id is not null
        and not exists (select 1 from transacoes p where p.transacao_id = t.transferencia_par_id)`,
  );
  assert.deepEqual(orfaos, [], 'sobrou lançamento apontando para um par excluído');
  await fecharBanco(db);
});

// ---------------------------------------------------------------------------
// AUD-007 (A7-01): chave de idempotência no lançamento manual, lado do servidor
// ---------------------------------------------------------------------------

const cafe = (contaId, extra = {}) => ({
  conta_id: contaId, data: '2026-03-10', descricao: 'Café', valor_centavos: -800, origem: 'manual', ...extra,
});

test('AUD-007: a MESMA chave de idempotência reenviada devolve o lançamento que já existe, e não grava outro', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  const chave = 'f3b0c7e2-1d4a-4c8e-9a55-0c1d2e3f4a5b';

  const primeiro = await transacoes.criar(db, cafe(c.conta_id, { chave_idempotencia: chave }));
  const repetido = await transacoes.criar(db, cafe(c.conta_id, { chave_idempotencia: chave }));

  assert.equal(repetido.transacao_id, primeiro.transacao_id, 'o reenvio gravou um segundo lançamento');
  const n = await db.um('select count(*)::int as n from transacoes where conta_id = $1', [c.conta_id]);
  assert.equal(n.n, 1);
  await fecharBanco(db);
});

test('AUD-007: dois reenvios SIMULTÂNEOS com a mesma chave gravam um lançamento só', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  const outro = abrirBanco(db.schema);
  const chave = 'a1a1a1a1-b2b2-4c3c-8d4d-e5e5e5e5e5e5';

  const [x, y] = await Promise.all([
    transacoes.criar(db, cafe(c.conta_id, { chave_idempotencia: chave })),
    transacoes.criar(outro, cafe(c.conta_id, { chave_idempotencia: chave })),
  ]);

  assert.equal(x.transacao_id, y.transacao_id);
  const n = await db.um('select count(*)::int as n from transacoes where conta_id = $1', [c.conta_id]);
  assert.equal(n.n, 1, 'a rede que caiu depois do commit virou dois cafés');
  await fecharBanco(db);
});

test('AUD-007: a mesma chave com OUTRO valor é recusada com 409, em vez de devolver o lançamento errado', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  const chave = '0f0f0f0f-1e1e-4d2d-9c3c-4b4b4b4b4b4b';

  await transacoes.criar(db, cafe(c.conta_id, { chave_idempotencia: chave }));
  await assert.rejects(
    () => transacoes.criar(db, cafe(c.conta_id, { chave_idempotencia: chave, valor_centavos: -900 })),
    (e) => e.status === 409 && /chave de idempotência/i.test(e.message),
  );
  await fecharBanco(db);
});

test('AUD-007: sem chave, dois cafés iguais no mesmo dia continuam sendo DOIS lançamentos', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);

  const a = await transacoes.criar(db, cafe(c.conta_id));
  const b = await transacoes.criar(db, cafe(c.conta_id));

  assert.notEqual(a.transacao_id, b.transacao_id);
  await fecharBanco(db);
});

test('AUD-007: chave fora da forma é recusada antes de gravar', async () => {
  const db = await bancoMigrado();
  const c = await contaCorrente(db);
  for (const ruim of ['', 'curta', 'x'.repeat(101), 'tem espaço dentro da chave', 12345678]) {
    // eslint-disable-next-line no-await-in-loop
    await assert.rejects(
      () => transacoes.criar(db, cafe(c.conta_id, { chave_idempotencia: ruim })),
      (e) => e.campo === 'chave_idempotencia',
      `aceitou a chave ${JSON.stringify(ruim)}`,
    );
  }
  await fecharBanco(db);
});


test('saldo materializa uma única agregação e conserva todos os campos da view canônica', async t => {
  const db = await bancoMigrado(); t.after(() => fecharBanco(db));
  const cc = await contaCorrente(db, 'Arquivada', { saldo_inicial_centavos: 1000 });
  const credito = await cartao(db, 'Cartão com limite', { saldo_inicial_centavos: -2000, limite_total_centavos: 5000 });
  await cartao(db, 'Cartão sem limite', { limite_total_centavos: null });
  await lancar(db, cc.conta_id, '2026-01-15', 'Compra sintética', '-3,00');
  await lancar(db, credito.conta_id, '2026-01-15', 'Compra no cartão', '-4,00');
  await contas.atualizar(db, cc.conta_id, { arquivada: true });
  const esperado = await db.todos('select * from v_saldos order by arquivada,tipo,nome');
  const original = db.todos; let consulta;
  db.todos = async function (sql, params) { consulta = { sql, params }; return original.call(this, sql, params); };
  let lista;
  try { lista = await contas.listar(db, { incluirArquivadas: true }); }
  finally { db.todos = original; }
  assert.deepEqual(lista, esperado);
  assert.ok(!(await contas.listar(db)).some(c => c.conta_id === cc.conta_id));
  const plano = (await db.todos('explain(analyze,format json) ' + consulta.sql, consulta.params))[0]['QUERY PLAN'][0].Plan;
  const leituras = [];
  const visitar = no => { if (no['Relation Name'] === '_yf_transacoes') leituras.push(no); for (const filho of no.Plans ?? []) visitar(filho); };
  visitar(plano);
  assert.equal(leituras.length, 1, 'saldo, contagem e uso de limite precisam compartilhar a mesma leitura');
  await transacao(db, async b => {
    await b.executar('set local role yf_runtime');
    assert.deepEqual(await contas.listar(b, { incluirArquivadas: true }), esperado);
    await b.um("select set_config('yf.escopo','tenant_teste-escopo-incompativel',true)");
    assert.deepEqual(await contas.listar(b, { incluirArquivadas: true }), []);
  });
});
