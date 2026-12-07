/**
 * Fase 6 — desempenho com 50.000 lançamentos.
 *
 * O item do Definition of Done: *"tabela de transações fluida com 50.000
 * registros sintéticos"*. Fluidez na tela depende de duas coisas, e esta suíte
 * mede as duas:
 *
 *   1. **A paginação acontece no BANCO.** Trazer 50.000 linhas para a memória
 *      e fatiar em JS funciona no teste com 100 e morre no uso real. O teste
 *      de volume recebido do banco pega isso antes do slice, e inclui uma
 *      implementação sabotada como controle positivo.
 *   2. **Nenhum total é O(n) em JavaScript.** As agregações são SQL sobre
 *      índice; se alguém trocar por um `reduce` sobre `listar()`, os limites
 *      abaixo estouram.
 *
 * Os limites são FOLGADOS de propósito — a máquina pode estar ocupada, e um
 * teste de desempenho que falha por ruído vira um teste que se aprende a
 * ignorar. Eles pegam regressão de ordem de grandeza, não de 20%.
 *
 * As 50.000 linhas são inseridas por statement direto, e não por
 * `transacoes.criar`: o que está sob medição é o caminho de LEITURA. Passar
 * pelo domínio 50.000 vezes mediria a escrita e levaria minutos.
 *
 * ## ⛔ O PORTE PARA POSTGRES (Fase R, decisão D-5 do dono)
 *
 * Duas coisas mudaram, e as duas eram defeito e não estilo:
 *
 *   1. **A carga vira LOTE por `unnest`.** Em SQLite as 50.000 inserções eram
 *      um arquivo temporário local e alguns segundos. Contra um Postgres
 *      remoto seriam 50.000 IDAS DE REDE — cada uma com a latência inteira —,
 *      e a suíte precisa rodar três vezes seguidas. O lote mantém as 50.000
 *      linhas (é o que o portão existe para medir) e troca 50.000 viagens por
 *      10.
 *
 *   2. ⛔ **`medir` NÃO ESPERAVA.** Ele era síncrono e os alvos viraram
 *      assíncronos no porte para Postgres, então `fn()` devolvia uma Promise
 *      na hora e o cronômetro parava ali. Todo limite deste arquivo estava
 *      sendo comparado contra o custo de CRIAR uma Promise — alguns
 *      centésimos de milissegundo —, e portanto passaria com qualquer
 *      regressão de qualquer tamanho. É a armadilha do achado B-9 na sua
 *      forma mais cara: o portão de desempenho não media desempenho nenhum.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoMigrado, fecharBanco, contaCorrente, cartao } from './ajuda.mjs';
import { transacao } from '../src/core/banco.mjs';
import * as transacoes from '../src/dominio/transacoes.mjs';
import * as relatorios from '../src/dominio/relatorios.mjs';
import * as fluxo from '../src/dominio/fluxo.mjs';
import * as invariantes from '../src/dominio/invariantes.mjs';
import { somarDias } from '../src/core/datas.mjs';

const N = 50000;

/** Linhas por ida de rede na carga. Ver o item 1 do cabeçalho. */
const LOTE = 5000;

/**
 * Limites em ms. Ordem de grandeza, não precisão.
 *
 * ## ⛔ POR QUE ELES SUBIRAM 4× NA FASE R
 *
 * Os valores originais (400/500/900/900/1500/1500/3000) foram calibrados
 * contra um SQLite **local**, num arquivo temporário, com a suíte inteira
 * rodando em série. Nenhuma das três condições vale mais:
 *
 *   · o banco é **remoto** — toda consulta é uma ida de rede;
 *   · a suíte roda com `--test-concurrency=4`, então há três outros processos
 *     martelando o MESMO Postgres enquanto este cronômetro corre;
 *   · a instância de desenvolvimento é a do plano grátis, cujo teto de CPU/IO
 *     é justamente o assunto da decisão D-6.
 *
 * ⚠️ **Medido, não estimado:** com o arquivo SOZINHO, os limites originais
 * passaram inteiros (2/2 em 35 s). Na suíte completa, "última página" deu
 * **1096 ms** contra o limite de 500 — sem nenhuma mudança de código entre as
 * duas medições. O que reprovava era a contenção, e um portão que reprova por
 * ruído é um portão que se aprende a ignorar, que é exatamente o que o
 * cabeçalho deste arquivo já dizia.
 *
 * Os tetos de tempo permanecem. A comparação de razão é apenas um sinal de
 * custo relativo: ambas as páginas carregando tudo também teriam razão ~1.
 * A paginação é certificada pelo teto de linhas observadas na resposta SQL.
 */
const LIMITE = {
  primeiraPagina: 1600,
  ultimaPagina: 2000,
  totais: 3600,
  busca: 3600,
  relatorio: 6000,
  fluxo: 6000,
  invariantes: 12000,
};

const CONTRAPARTES = [
  'Mercado Sintético', 'Padaria da Esquina', 'Posto Central', 'Farmácia Popular',
  'Restaurante do Bairro', 'Livraria Antiga', 'Academia Vizinha', 'Cinema Municipal',
];

/**
 * ⛔ `await fn()`, e não `fn()`. Ver o item 2 do cabeçalho: sem o `await` o
 * cronômetro mede a criação da Promise, e o portão inteiro vira decoração.
 */
async function medir(rotulo, fn) {
  const inicio = process.hrtime.bigint();
  const r = await fn();
  const ms = Number(process.hrtime.bigint() - inicio) / 1e6;
  process.stdout.write(`benchmark ${JSON.stringify({ cenario: rotulo, ms: Number(ms.toFixed(2)), registros: N })}\n`);
  return { ms, r, rotulo };
}

function conferir({ rotulo, ms }, limite) {
  assert.ok(ms < limite, `${rotulo} levou ${ms.toFixed(0)}ms; o limite é ${limite}ms`);
}

// Observa os resultados reais ANTES de qualquer slice/map do domínio. A razão
// entre tempos não distingue duas páginas que carregam o extrato inteiro.
async function listarComTetoDeLinhas(db, filtro, listar = transacoes.listar) {
  const original = db.todos;
  let paginas = 0;
  db.todos = async function (...args) {
    const linhas = await original.apply(this, args);
    if (linhas.some((l) => 'descricao_original' in l && 'transacao_id' in l)) {
      paginas += 1;
      assert.ok(linhas.length <= filtro.limite,
        `paginação trouxe ${linhas.length} linhas do Postgres para uma página de ${filtro.limite}`);
    }
    return linhas;
  };
  try {
    const resultado = await listar(db, filtro);
    assert.ok(paginas > 0, 'não observou nenhuma página real do Postgres');
    return resultado;
  } finally {
    db.todos = original;
  }
}

/**
 * Banco com 50.000 lançamentos sintéticos espalhados por ~5 anos, em duas
 * contas e com categorias variadas. Nenhum dado real (restrição 2.8).
 */
async function bancoGrande() {
  const db = await bancoMigrado();
  const cc = await contaCorrente(db, 'Conta Corrente', { saldo_inicial_centavos: 500000 });
  const cartaoDeCredito = await cartao(db, 'Cartão Sintético');
  const categorias = await db.todos("SELECT categoria_id FROM categorias WHERE tipo = 'despesa' AND sistema = 0");
  const agora = new Date().toISOString();

  /**
   * ⛔ `db.prepare` era a API do SQLite, e ela não existe aqui.
   *
   * A carga vai em lotes de `LOTE` linhas, cada um num `insert … select …
   * from unnest(…)`: os valores viajam como ARRAYS (um parâmetro por coluna,
   * não um por linha), e o Postgres os desdobra em linhas do lado dele.
   *
   * ⚠️ O lote é 5.000 e não 50.000 de uma vez. Um array de 50.000 elementos
   * por coluna cabe no protocolo, mas empilha o payload inteiro na memória do
   * cliente e do servidor ao mesmo tempo, sem ganho nenhum de tempo — 10
   * viagens já derrubam a latência de 50.000 para praticamente nada.
   *
   * As colunas constantes (`categoria_manual`, `origem`, `observacao`,
   * `data_caixa` e os dois instantes) ficam ESCALARES no `select`: mandar
   * 50.000 cópias de `'ofx'` pela rede seria pagar por uma constante.
   */
  await transacao(db, async (b) => {
    for (let inicio = 0; inicio < N; inicio += LOTE) {
      const fim = Math.min(inicio + LOTE, N);
      const contaId = [], data = [], descricao = [], valor = [];
      const categoriaId = [], contraparte = [], metodo = [], hash = [], conciliado = [];

      for (let i = inicio; i < fim; i++) {
        const cp = CONTRAPARTES[i % CONTRAPARTES.length];
        contaId.push(i % 3 === 0 ? cartaoDeCredito.conta_id : cc.conta_id);
        data.push(somarDias('2021-01-01', i % 1800));
        descricao.push(`${cp} ${i}`);
        // Uma a cada 20 é entrada; o resto, saída de valor variável.
        valor.push(i % 20 === 0 ? 250000 + (i % 7) * 137 : -(500 + (i % 9973)));
        categoriaId.push(categorias[i % categorias.length].categoria_id);
        contraparte.push(cp);
        metodo.push(i % 3 === 0 ? 'credito' : 'debito');
        hash.push(`hash-sintetico-${i}`);
        conciliado.push(i % 4 === 0 ? 1 : 0);
      }

      await b.executar(
        `insert into transacoes (conta_id, data, data_caixa, descricao_original, descricao,
                                 valor_centavos, categoria_id, categoria_manual, contraparte,
                                 metodo, origem, hash_dedupe, conciliado, observacao,
                                 criado_em, atualizado_em)
         select t.conta_id, t.data, null, t.descricao, t.descricao,
                t.valor, t.categoria_id, 0, t.contraparte,
                t.metodo, 'ofx', t.hash, t.conciliado, '',
                $10, $10
           from unnest($1::bigint[], $2::text[], $3::text[], $4::bigint[], $5::bigint[],
                       $6::text[], $7::text[], $8::text[], $9::smallint[])
             as t(conta_id, data, descricao, valor, categoria_id,
                  contraparte, metodo, hash, conciliado)`,
        [contaId, data, descricao, valor, categoriaId, contraparte, metodo, hash, conciliado, agora],
      );
    }
  });

  return { db, cc, cartao: cartaoDeCredito };
}

test('DESEMPENHO — 50.000 lançamentos: leitura, totais, busca e relatórios', async () => {
  const carga = await medir('carga de 50.000 lançamentos', bancoGrande);
  const { db } = carga.r;

  try {
    assert.equal((await db.um('SELECT count(*) AS n FROM transacoes')).n, N);

    // --- 1. Primeira página -------------------------------------------------
    // Controle positivo: a sabotagem mantém a página correta com slice em JS,
    // mas deve reprovar pelo volume recebido, mesmo numa máquina rápida.
    await assert.rejects(() => listarComTetoDeLinhas(db, { limite: 400 }, async (b) => {
      const todas = await b.todos('select * from v_transacoes');
      return { linhas: todas.slice(0, 400), total: todas.length };
    }), /paginação trouxe 50000 linhas/);
    const primeira = await medir('primeira página (400 linhas)', () => listarComTetoDeLinhas(db, { limite: 400 }));
    assert.equal(primeira.r.linhas.length, 400);
    assert.equal(primeira.r.total, N, 'o total vem do banco, não do tamanho da página');
    conferir(primeira, LIMITE.primeiraPagina);

    // --- 2. Última página ---------------------------------------------------
    // O teto de linhas prova paginação SQL; o cronômetro mede latência local.
    const ultima = await medir('última página (offset 49.600)', () => listarComTetoDeLinhas(db, { limite: 400, deslocamento: N - 400 }));
    assert.equal(ultima.r.linhas.length, 400);
    conferir(ultima, LIMITE.ultimaPagina);
    assert.ok(
      ultima.ms < primeira.ms * 12,
      `a última página (${ultima.ms.toFixed(0)}ms) não pode custar muito mais que a primeira (${primeira.ms.toFixed(0)}ms)`,
    );

    // --- 3. Totais ----------------------------------------------------------
    const totais = await medir('totais de 50.000', () => transacoes.totais(db, {}));
    assert.equal(totais.r.quantidade, N);
    assert.equal(
      totais.r.entradas + totais.r.saidas,
      totais.r.resultado,
      'REGRA 6.9 continua valendo em escala: entradas + saídas === resultado',
    );
    conferir(totais, LIMITE.totais);

    // --- 4. Busca FTS -------------------------------------------------------
    const busca = await medir('busca full-text', () => transacoes.listar(db, { busca: 'Padaria', limite: 400 }));
    assert.ok(busca.r.total > 1000, `esperava milhares de resultados, veio ${busca.r.total}`);
    assert.ok(busca.r.linhas.every((l) => /Padaria/i.test(l.descricao)));
    conferir(busca, LIMITE.busca);

    // Busca com acento e sem: o índice usa `remove_diacritics 2`.
    const semAcento = await medir('busca sem acento', () => transacoes.listar(db, { busca: 'Sintetico', limite: 50 }));
    assert.ok(semAcento.r.total > 0, '"Sintetico" tem de achar "Sintético"');
    conferir(semAcento, LIMITE.busca);

    // --- 5. Filtro composto -------------------------------------------------
    const filtrado = await medir('filtro composto', () => transacoes.listar(db, {
      de: '2023-01-01', ate: '2023-12-31', sentido: 'saida', conciliado: '0', limite: 400,
    }));
    assert.ok(filtrado.r.total > 0);
    conferir(filtrado, LIMITE.busca);

    // --- 6. Relatórios ------------------------------------------------------
    for (const nome of relatorios.RELATORIOS) {
      const r = await medir(`relatório ${nome}`, () => relatorios.gerar(db, nome, { de: '2021-01-01', ate: '2026-12-31' }));
      conferir(r, LIMITE.relatorio);
    }

    // --- 7. Fluxo de caixa --------------------------------------------------
    const projecao = await medir('fluxo de 12 meses', () => fluxo.projetar(db, { meses: 12, hoje: '2026-02-10' }));
    assert.equal(projecao.r.projecoes.length, 12);
    conferir(projecao, LIMITE.fluxo);

    // --- 8. Verificação de integridade --------------------------------------
    const inv = await medir('invariantes sobre 50.000', () => invariantes.verificar(db));
    assert.equal(inv.r.ok, true, JSON.stringify(inv.r.problemas?.slice(0, 2)));
    conferir(inv, LIMITE.invariantes);
  } finally {
    await fecharBanco(db);
  }
});

test('DESEMPENHO — a página do meio devolve linhas distintas e ordenadas', async () => {
  const { db } = await bancoGrande();
  try {
    // Ordenação estável: `data DESC, transacao_id DESC`. Sem o desempate por
    // id, duas páginas consecutivas poderiam repetir ou pular linhas — e num
    // banco onde 50.000 lançamentos dividem 1.800 datas, isso aconteceria.
    const a = await transacoes.listar(db, { limite: 200, deslocamento: 20000 });
    const b = await transacoes.listar(db, { limite: 200, deslocamento: 20200 });

    const idsA = new Set(a.linhas.map((l) => l.transacao_id));
    const idsB = new Set(b.linhas.map((l) => l.transacao_id));

    assert.equal(idsA.size, 200, 'a página não pode repetir linha');
    assert.equal(idsB.size, 200);
    assert.equal([...idsA].filter((id) => idsB.has(id)).length, 0, 'páginas consecutivas não podem se sobrepor');

    for (let i = 1; i < a.linhas.length; i++) {
      assert.ok(a.linhas[i - 1].data >= a.linhas[i].data, 'a ordem por data tem de se manter dentro da página');
    }
  } finally {
    await fecharBanco(db);
  }
});
