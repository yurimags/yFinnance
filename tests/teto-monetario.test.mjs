/**
 * teto-monetario.test.mjs — a conta que ficava TIJOLADA por um valor que o
 * próprio app aceitou (ADR-0058 §2).
 *
 * ## O defeito
 *
 * `ehCentavosValidos` era `Number.isSafeInteger`, e essa é a pergunta errada.
 * Ela mede se UM valor cabe no inteiro seguro; o que quebra é a SOMA. Três
 * lançamentos de `Number.MAX_SAFE_INTEGER` entravam com **201**, e a partir daí
 * todo `SUM()` passava de 2^53 — `node:sqlite` LANÇA na leitura, e `/api/contas`,
 * `/api/transacoes`, `/api/transacoes/totais`, `/api/fluxo` e
 * `/api/relatorios/*` respondiam **500 para sempre**, inclusive a tela de onde
 * o titular removeria as linhas. E `/api/integridade` dizia `ok: true`.
 *
 * ## Os quatro ângulos, e o segundo é o que fecha a classe
 *
 *   1. o valor absurdo é RECUSADO com 400 e mensagem legível;
 *   2. **o valor no teto ainda entra, e três deles somam sem estourar** — é o
 *      recíproco, e sem ele "recusar tudo acima de zero" ficaria verde;
 *   3. a aritmética do teto é medida, não afirmada em prosa: `TETO × volume
 *      plausível` continua longe de 2^53;
 *   4. `/api/integridade` PASSA A ACUSAR uma base já contaminada, em vez de
 *      responder `ok: true` sobre uma conta que não abre.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepararBanco } from '../src/app.mjs';
import { fechar } from '../src/core/banco.mjs';
import { ehCentavosValidos, TETO_CENTAVOS, TETO_BRL } from '../src/core/money.mjs';
import { ErroDeDominio } from '../src/dominio/contas.mjs';
import * as contas from '../src/dominio/contas.mjs';
import * as transacoes from '../src/dominio/transacoes.mjs';
import { verificar } from '../src/dominio/invariantes.mjs';

let dirTemp;
let preparado;
let db;
let contaId;

before(() => {
  dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-teto-'));
  preparado = prepararBanco({
    caminhoBanco: path.join(dirTemp, 'financas.db'),
    dirBackups: path.join(dirTemp, 'backups'),
    dirImportar: path.join(dirTemp, 'importar'),
    dirAnexos: path.join(dirTemp, 'anexos'),
    comBackupAutomatico: false,
    silencioso: true,
  });
  db = preparado.db;
  contaId = contas.criar(db, { nome: 'Corrente', tipo: 'conta_corrente' }).conta_id;
});

after(() => {
  try { fechar(db); } catch { /* já fechado */ }
  fs.rmSync(dirTemp, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// 1. ⛔ O VALOR QUE TIJOLAVA A CONTA É RECUSADO
// ---------------------------------------------------------------------------

test('TETO: MAX_SAFE_INTEGER é RECUSADO como valor de lançamento', () => {
  let erro = null;
  try {
    transacoes.criar(db, { conta_id: contaId, data: '2026-08-19', descricao: 'absurdo', valor_centavos: Number.MAX_SAFE_INTEGER });
  } catch (e) {
    erro = e;
  }
  assert.ok(erro instanceof ErroDeDominio, `MAX_SAFE_INTEGER foi ACEITO como valor de lançamento (erro: ${erro})`);
  assert.equal(erro.status, 400, 'um valor que o cliente mandou é 400, nunca 500');
  assert.equal(erro.campo, 'valor_centavos');
  assert.ok(erro.message.includes(TETO_BRL), `a mensagem não diz qual é o teto: "${erro.message}"`);
});

test('TETO: o negativo simétrico também é recusado — o teto é de MAGNITUDE', () => {
  assert.throws(
    () => transacoes.criar(db, { conta_id: contaId, data: '2026-08-19', descricao: 'absurdo', valor_centavos: -Number.MAX_SAFE_INTEGER }),
    ErroDeDominio,
  );
  assert.equal(ehCentavosValidos(-(TETO_CENTAVOS + 1)), false);
  assert.equal(ehCentavosValidos(TETO_CENTAVOS + 1), false);
});

test('TETO: vale para TODO campo monetário, não só o de transações', () => {
  // O teto mora em `ehCentavosValidos`, que é o ponto de entrada único de valor
  // do domínio — é por isso que um chamador NOVO nasce com ele. Sem este caso,
  // o teto poderia ter sido escrito só dentro de `transacoes.validar`, e
  // `saldo_inicial` continuaria sendo a porta aberta para o mesmo defeito.
  assert.throws(
    () => contas.criar(db, { nome: 'Absurda', tipo: 'conta_corrente', saldo_inicial_centavos: Number.MAX_SAFE_INTEGER }),
    ErroDeDominio,
  );
  assert.throws(
    () => contas.criar(db, { nome: 'Cartão absurdo', tipo: 'cartao_credito', dia_fechamento: 1, dia_vencimento: 10, limite_total_centavos: Number.MAX_SAFE_INTEGER }),
    ErroDeDominio,
  );
});

// ---------------------------------------------------------------------------
// 2. ⛔ O RECÍPROCO — sem ele, "recusar tudo" ficaria verde
// ---------------------------------------------------------------------------

test('TETO: o valor EXATAMENTE no teto entra, e três deles somam sem estourar a leitura', () => {
  for (let i = 0; i < 3; i++) {
    const t = transacoes.criar(db, {
      conta_id: contaId, data: '2026-08-19', descricao: `no teto ${i}`, valor_centavos: TETO_CENTAVOS,
    });
    assert.equal(t.valor_centavos, TETO_CENTAVOS);
  }

  // A LEITURA é o que quebrava. Se o `SUM` estourasse, esta linha lançaria.
  const listadas = contas.listar(db);
  const consolidado = contas.consolidado(db);
  const total = transacoes.totais(db, {});
  assert.ok(listadas.length > 0);
  assert.ok(Number.isSafeInteger(total.entradas), `entradas ilegíveis: ${total.entradas}`);
  assert.ok(Number.isSafeInteger(total.resultado), `resultado ilegível: ${total.resultado}`);
  assert.ok(consolidado, 'o consolidado de contas não pôde ser lido');
});

test('TETO: a aritmética que o justifica é MEDIDA, não prometida em prosa', () => {
  const PISO_DE_DESEMPENHO_DO_DOD = 50_000; // `desempenho.test.mjs`
  const MARGEM_EXIGIDA = 100;               // duas ordens de grandeza

  const cabem = Math.floor(Number.MAX_SAFE_INTEGER / TETO_CENTAVOS);
  assert.ok(
    cabem >= PISO_DE_DESEMPENHO_DO_DOD * MARGEM_EXIGIDA,
    `o teto ${TETO_CENTAVOS} deixa só ${cabem} lançamentos no máximo antes de 2^53; `
    + `o DoD já mede ${PISO_DE_DESEMPENHO_DO_DOD} e a margem exigida é ${MARGEM_EXIGIDA}×`,
  );

  // E o outro lado: um teto tão baixo que atrapalhe uso real também é defeito.
  // R$ 1 milhão num único lançamento tem de continuar cabendo.
  assert.equal(ehCentavosValidos(100_000_000), true, 'R$ 1 milhão num lançamento tem de caber');
});

// ---------------------------------------------------------------------------
// 3. ⛔ A BASE JÁ CONTAMINADA: /api/integridade PASSA A ACUSAR
// ---------------------------------------------------------------------------

test('INTEGRIDADE: uma base já contaminada deixa de responder ok e NOMEIA as linhas', () => {
  // A escrita é DIRETA e por fora da API de propósito: a validação corrigida
  // torna esta linha inalcançável pelo produto, e o que este caso mede é o
  // estado que já existe no disco de quem foi mordido antes da correção.
  const agora = new Date().toISOString();
  db.prepare(
    `INSERT INTO transacoes (conta_id, data, descricao_original, descricao, valor_centavos, origem, hash_dedupe, criado_em, atualizado_em)
     VALUES (?, ?, ?, ?, ?, 'manual', ?, ?, ?)`,
  ).run(contaId, '2026-08-19', 'herança', 'herança', Number.MAX_SAFE_INTEGER, 'heranca-contaminada', agora, agora);

  const r = verificar(db);
  assert.ok(r.verificadas.includes('valor_acima_do_teto'), 'a verificação nem rodou');
  assert.equal(r.ok, false, 'o relatório continuou dizendo que está tudo bem numa conta que não abre');

  const achado = r.problemas.find((p) => p.nome === 'valor_acima_do_teto');
  assert.ok(achado, `a condição não foi acusada: ${JSON.stringify(r.problemas.map((p) => p.nome))}`);
  assert.equal(achado.quantidade, 1);
  // Nomear a LINHA é o que torna o relatório acionável: `DELETE
  // /api/transacoes/:id` não passa por `SUM` nenhum, então este id é o caminho
  // de volta de uma conta tijolada.
  assert.ok(Number.isInteger(achado.exemplos[0].transacao_id), `sem transacao_id: ${JSON.stringify(achado.exemplos[0])}`);
});

test('INTEGRIDADE: e ela NÃO acusa uma base sadia — o recíproco', () => {
  // Sem este caso, `sql: 'SELECT * FROM transacoes'` ficaria verde acima e
  // reprovaria toda base do mundo. É a armadilha 33.
  const limpo = prepararBanco({
    caminhoBanco: ':memory:',
    dirBackups: path.join(dirTemp, 'b2'),
    comBackupAutomatico: false,
    silencioso: true,
  });
  try {
    const c = contas.criar(limpo.db, { nome: 'Sadia', tipo: 'conta_corrente' }).conta_id;
    transacoes.criar(limpo.db, { conta_id: c, data: '2026-08-19', descricao: 'café', valor_centavos: -800 });
    transacoes.criar(limpo.db, { conta_id: c, data: '2026-08-19', descricao: 'no teto', valor_centavos: TETO_CENTAVOS });

    const r = verificar(limpo.db);
    assert.ok(r.verificadas.includes('valor_acima_do_teto'));
    assert.equal(r.problemas.find((p) => p.nome === 'valor_acima_do_teto'), undefined,
      'o valor NO teto foi acusado — a verificação usa `>` e não `>=`, e o teto é inclusivo');
  } finally {
    fechar(limpo.db);
  }
});
