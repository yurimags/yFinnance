/**
 * Fase 6 — desempenho com 50.000 lançamentos.
 *
 * O item do Definition of Done: *"tabela de transações fluida com 50.000
 * registros sintéticos"*. Fluidez na tela depende de duas coisas, e esta suíte
 * mede as duas:
 *
 *   1. **A paginação acontece no BANCO.** Trazer 50.000 linhas para a memória
 *      e fatiar em JS funciona no teste com 100 e morre no uso real. O teste
 *      da última página é o que pega isso: se o `OFFSET` fosse feito em JS,
 *      ele custaria o mesmo que carregar tudo.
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

/** Limites em ms. Ordem de grandeza, não precisão. */
const LIMITE = {
  primeiraPagina: 400,
  ultimaPagina: 500,
  totais: 900,
  busca: 900,
  relatorio: 1500,
  fluxo: 1500,
  invariantes: 3000,
};

const CONTRAPARTES = [
  'Mercado Sintético', 'Padaria da Esquina', 'Posto Central', 'Farmácia Popular',
  'Restaurante do Bairro', 'Livraria Antiga', 'Academia Vizinha', 'Cinema Municipal',
];

function medir(rotulo, fn) {
  const inicio = process.hrtime.bigint();
  const r = fn();
  const ms = Number(process.hrtime.bigint() - inicio) / 1e6;
  return { ms, r, rotulo };
}

function conferir({ rotulo, ms }, limite) {
  assert.ok(ms < limite, `${rotulo} levou ${ms.toFixed(0)}ms; o limite é ${limite}ms`);
}

/**
 * Banco com 50.000 lançamentos sintéticos espalhados por ~5 anos, em duas
 * contas e com categorias variadas. Nenhum dado real (restrição 2.8).
 */
async function bancoGrande() {
  const db = await bancoMigrado();
  const cc = await contaCorrente(db, 'Conta Corrente', { saldo_inicial_centavos: 500000 });
  const cartaoDeCredito = await cartao(db, 'Cartão Sintético');
  const categorias = db.prepare("SELECT categoria_id FROM categorias WHERE tipo = 'despesa' AND sistema = 0").all();
  const agora = new Date().toISOString();

  const inserir = db.prepare(
    `INSERT INTO transacoes (conta_id, data, data_caixa, descricao_original, descricao, valor_centavos,
                             categoria_id, categoria_manual, contraparte, metodo, origem, hash_dedupe,
                             conciliado, observacao, criado_em, atualizado_em)
     VALUES (?, ?, NULL, ?, ?, ?, ?, 0, ?, ?, 'ofx', ?, ?, '', ?, ?)`,
  );

  await transacao(db, () => {
    for (let i = 0; i < N; i++) {
      const data = somarDias('2021-01-01', i % 1800);
      const contraparte = CONTRAPARTES[i % CONTRAPARTES.length];
      const descricao = `${contraparte} ${i}`;
      // Uma a cada 20 é entrada; o resto, saída de valor variável.
      const valor = i % 20 === 0 ? 250000 + (i % 7) * 137 : -(500 + (i % 9973));
      inserir.run(
        i % 3 === 0 ? cartaoDeCredito.conta_id : cc.conta_id,
        data, descricao, descricao, valor,
        categorias[i % categorias.length].categoria_id,
        contraparte,
        i % 3 === 0 ? 'credito' : 'debito',
        `hash-sintetico-${i}`,
        i % 4 === 0 ? 1 : 0,
        agora, agora,
      );
    }
  });

  return { db, cc, cartao: cartaoDeCredito };
}

test('DESEMPENHO — 50.000 lançamentos: leitura, totais, busca e relatórios', async () => {
  const carga = medir('carga de 50.000 lançamentos', bancoGrande);
  const { db } = carga.r;

  try {
    assert.equal(db.prepare('SELECT count(*) AS n FROM transacoes').get().n, N);

    // --- 1. Primeira página -------------------------------------------------
    const primeira = medir('primeira página (400 linhas)', () => transacoes.listar(db, { limite: 400 }));
    assert.equal(primeira.r.linhas.length, 400);
    assert.equal(primeira.r.total, N, 'o total vem do banco, não do tamanho da página');
    conferir(primeira, LIMITE.primeiraPagina);

    // --- 2. Última página ---------------------------------------------------
    // É este que denuncia paginação feita em JS: se o OFFSET fosse aplicado
    // depois de trazer tudo, a última página custaria o mesmo que 50.000.
    const ultima = medir('última página (offset 49.600)', () => transacoes.listar(db, { limite: 400, deslocamento: N - 400 }));
    assert.equal(ultima.r.linhas.length, 400);
    conferir(ultima, LIMITE.ultimaPagina);
    assert.ok(
      ultima.ms < primeira.ms * 12,
      `a última página (${ultima.ms.toFixed(0)}ms) não pode custar muito mais que a primeira (${primeira.ms.toFixed(0)}ms)`,
    );

    // --- 3. Totais ----------------------------------------------------------
    const totais = medir('totais de 50.000', () => transacoes.totais(db, {}));
    assert.equal(totais.r.quantidade, N);
    assert.equal(
      totais.r.entradas + totais.r.saidas,
      totais.r.resultado,
      'REGRA 6.9 continua valendo em escala: entradas + saídas === resultado',
    );
    conferir(totais, LIMITE.totais);

    // --- 4. Busca FTS -------------------------------------------------------
    const busca = medir('busca full-text', () => transacoes.listar(db, { busca: 'Padaria', limite: 400 }));
    assert.ok(busca.r.total > 1000, `esperava milhares de resultados, veio ${busca.r.total}`);
    assert.ok(busca.r.linhas.every((l) => /Padaria/i.test(l.descricao)));
    conferir(busca, LIMITE.busca);

    // Busca com acento e sem: o índice usa `remove_diacritics 2`.
    const semAcento = medir('busca sem acento', () => transacoes.listar(db, { busca: 'Sintetico', limite: 50 }));
    assert.ok(semAcento.r.total > 0, '"Sintetico" tem de achar "Sintético"');
    conferir(semAcento, LIMITE.busca);

    // --- 5. Filtro composto -------------------------------------------------
    const filtrado = medir('filtro composto', () => transacoes.listar(db, {
      de: '2023-01-01', ate: '2023-12-31', sentido: 'saida', conciliado: '0', limite: 400,
    }));
    assert.ok(filtrado.r.total > 0);
    conferir(filtrado, LIMITE.busca);

    // --- 6. Relatórios ------------------------------------------------------
    for (const nome of relatorios.RELATORIOS) {
      const r = medir(`relatório ${nome}`, () => relatorios.gerar(db, nome, { de: '2021-01-01', ate: '2026-12-31' }));
      conferir(r, LIMITE.relatorio);
    }

    // --- 7. Fluxo de caixa --------------------------------------------------
    const projecao = medir('fluxo de 12 meses', () => fluxo.projetar(db, { meses: 12, hoje: '2026-02-10' }));
    assert.equal(projecao.r.projecoes.length, 12);
    conferir(projecao, LIMITE.fluxo);

    // --- 8. Verificação de integridade --------------------------------------
    const inv = medir('invariantes sobre 50.000', () => invariantes.verificar(db));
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
