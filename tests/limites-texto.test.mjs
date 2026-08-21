/**
 * limites-texto.test.mjs — o campo de texto sem teto, e o volume da frota
 * (ADR-0058 §3).
 *
 * ## O defeito
 *
 * `descricao` não tinha teto de tamanho, e o limite de CORPO é de 32 MB
 * (dimensionado para um OFX de anos inteiros). Duas requisições AUTENTICADAS
 * com descrição de 31 MB levaram o banco de um assinante a **260 MB** e o
 * `-wal` a 132 MB — e o backup automático copia o arquivo inteiro, toda vez.
 * Não é vazamento de dado: é o CUSTO da frota, que um cliente pagante infla à
 * vontade sem fazer nada de errado do ponto de vista do app.
 *
 * O repo já tinha a resposta — `contas.nome` limitado a 80 desde a Fase 1 —, e
 * ela estava em UM campo de UM módulo.
 *
 * ## O que este arquivo garante que não volte
 *
 * Não é "descrição tem teto": é que **todo campo de texto livre** tem teto, e
 * que a lista não envelhece calada. O caso de COBERTURA varre `LIMITES_DE_TEXTO`
 * inteiro com o denominador afirmado, e o de INTEGRAÇÃO prova que o teto está no
 * caminho de escrita e não só no mapa.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepararBanco } from '../src/app.mjs';
import { fechar } from '../src/core/banco.mjs';
import { ErroDeDominio, LIMITES_DE_TEXTO, limitarTexto } from '../src/dominio/contas.mjs';
import * as contas from '../src/dominio/contas.mjs';
import * as categorias from '../src/dominio/categorias.mjs';
import * as transacoes from '../src/dominio/transacoes.mjs';
import * as parcelamentos from '../src/dominio/parcelamentos.mjs';
import * as assinaturas from '../src/dominio/assinaturas.mjs';

/** O tamanho que derrubou o volume no teste de estresse. */
const ATAQUE = 31 * 1024 * 1024;

let dirTemp;
let db;
let contaId;
let cartaoId;

before(() => {
  dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-texto-'));
  const preparado = prepararBanco({
    caminhoBanco: path.join(dirTemp, 'financas.db'),
    dirBackups: path.join(dirTemp, 'backups'),
    dirImportar: path.join(dirTemp, 'importar'),
    dirAnexos: path.join(dirTemp, 'anexos'),
    comBackupAutomatico: false,
    silencioso: true,
  });
  db = preparado.db;
  contaId = contas.criar(db, { nome: 'Corrente', tipo: 'conta_corrente' }).conta_id;
  cartaoId = contas.criar(db, {
    nome: 'Cartão', tipo: 'cartao_credito', dia_fechamento: 1, dia_vencimento: 10,
  }).conta_id;
});

after(() => {
  try { fechar(db); } catch { /* já fechado */ }
  fs.rmSync(dirTemp, { recursive: true, force: true });
});

const recusa = (fn, oQue) => {
  let erro = null;
  try { fn(); } catch (e) { erro = e; }
  assert.ok(erro instanceof ErroDeDominio, `${oQue} foi ACEITO com 31 MB (erro: ${erro})`);
  assert.equal(erro.status, 400, `${oQue}: texto longo demais é 400, nunca 500`);
  assert.match(erro.message, /muito long/i, `${oQue}: mensagem ilegível — "${erro.message}"`);
  return erro;
};

// ---------------------------------------------------------------------------
// 1. ⛔ O VETOR MEDIDO PELO QA
// ---------------------------------------------------------------------------

test('ATAQUE: uma descrição de 31 MB é RECUSADA com 400', () => {
  const e = recusa(
    () => transacoes.criar(db, {
      conta_id: contaId, data: '2026-08-19', valor_centavos: -100, descricao: 'x'.repeat(ATAQUE),
    }),
    'descricao',
  );
  assert.equal(e.campo, 'descricao');
  assert.ok(e.message.includes(String(LIMITES_DE_TEXTO.descricao)), `a mensagem não diz o teto: "${e.message}"`);
});

test('ATAQUE: os outros campos livres de um lançamento também recusam', () => {
  const base = { conta_id: contaId, data: '2026-08-19', valor_centavos: -100, descricao: 'ok' };
  recusa(() => transacoes.criar(db, { ...base, contraparte: 'x'.repeat(ATAQUE) }), 'contraparte');
  recusa(() => transacoes.criar(db, { ...base, observacao: 'x'.repeat(ATAQUE) }), 'observacao');
  recusa(() => transacoes.criar(db, { ...base, descricao_original: 'x'.repeat(ATAQUE) }), 'descricao_original');
});

test('ATAQUE: e as OUTRAS portas de escrita de texto, não só a de lançamentos', () => {
  recusa(() => categorias.criar(db, { nome: 'x'.repeat(ATAQUE), tipo: 'despesa' }), 'categorias.nome');
  recusa(() => contas.criar(db, { nome: 'ok', tipo: 'conta_corrente', instituicao: 'x'.repeat(ATAQUE) }), 'contas.instituicao');
  recusa(
    () => parcelamentos.criar(db, {
      conta_id: cartaoId, descricao: 'x'.repeat(ATAQUE), valor_total_centavos: -30000,
      numero_parcelas: 3, data_primeira_parcela: '2026-08-19',
    }),
    'parcelamentos.descricao',
  );
  recusa(
    () => assinaturas.criar(db, {
      conta_id: contaId, nome: 'x'.repeat(ATAQUE), valor_centavos: -1000, dia_cobranca: 5, periodicidade: 'mensal',
    }),
    'assinaturas.nome',
  );
});

// ---------------------------------------------------------------------------
// 2. ⛔ O RECÍPROCO — o teto não pode ter engolido o uso normal
// ---------------------------------------------------------------------------

test('RECÍPROCO: o texto do tamanho EXATO do teto continua entrando', () => {
  // Sem este caso, `throw` incondicional em `limitarTexto` ficaria verde acima e
  // o app pararia de aceitar descrição nenhuma. É a armadilha 33.
  const t = transacoes.criar(db, {
    conta_id: contaId, data: '2026-08-19', valor_centavos: -100,
    descricao: 'd'.repeat(LIMITES_DE_TEXTO.descricao),
    contraparte: 'c'.repeat(LIMITES_DE_TEXTO.contraparte),
    observacao: 'o'.repeat(LIMITES_DE_TEXTO.observacao),
  });
  assert.equal(t.descricao.length, LIMITES_DE_TEXTO.descricao);
  assert.equal(t.contraparte.length, LIMITES_DE_TEXTO.contraparte);
  assert.equal(t.observacao.length, LIMITES_DE_TEXTO.observacao);
});

test('RECÍPROCO: o memo real de um extrato — dezenas de caracteres — passa longe do teto', () => {
  // O teto tem de ser folgado para o dado que os importadores produzem, ou a
  // correção trocaria um vetor de custo por uma importação que rejeita linhas.
  const memo = 'COMPRA CARTAO 1234 SUPERMERCADO EXEMPLO LTDA SAO PAULO BR 19/08 PARC 03/12';
  assert.ok(memo.length < LIMITES_DE_TEXTO.descricao / 2,
    `o teto (${LIMITES_DE_TEXTO.descricao}) está apertado demais para um memo de ${memo.length} caracteres`);
  const t = transacoes.criar(db, { conta_id: contaId, data: '2026-08-19', valor_centavos: -100, descricao: memo });
  assert.equal(t.descricao, memo);
});

// ---------------------------------------------------------------------------
// 3. ⛔ A COBERTURA, com o denominador afirmado (armadilha 24)
// ---------------------------------------------------------------------------

test('COBERTURA: `LIMITES_DE_TEXTO` tem os NOVE campos, e nenhum teto absurdo', () => {
  // ⚠️ O denominador é afirmado de propósito. Um campo novo sem teto é
  // exatamente o defeito que este arquivo existe para impedir de voltar, e um
  // mapa que cresce sem que ninguém confira o número é o mapa envelhecendo
  // calado. Acrescentar campo aqui é decisão, e a reprovação é o portão.
  const chaves = Object.keys(LIMITES_DE_TEXTO).sort();
  assert.deepEqual(chaves, [
    'contraparte', 'cor', 'descricao', 'descricao_original',
    'icone', 'instituicao', 'nome', 'observacao', 'tag',
  ]);
  assert.equal(chaves.length, 9, 'o denominador de LIMITES_DE_TEXTO mudou sem este caso saber');

  for (const [campo, max] of Object.entries(LIMITES_DE_TEXTO)) {
    assert.ok(Number.isInteger(max) && max > 0, `${campo}: teto não é inteiro positivo`);
    // 8 KB é o limite acima do qual um único campo deixa de ser "texto que uma
    // pessoa escreve" e volta a ser vetor de volume.
    assert.ok(max <= 8192, `${campo}: teto de ${max} é grande demais para reduzir o vetor de armazenamento`);
  }
});

test('COBERTURA: um campo SEM teto declarado é erro do OPERADOR, não 400 silencioso', () => {
  // A falha aqui é 500 de propósito: um campo que ninguém dimensionou é defeito
  // de programação, e devolvê-lo como 400 diria ao titular que o pedido dele
  // estava errado.
  let erro = null;
  try { limitarTexto('qualquer', 'campo_que_ninguem_dimensionou'); } catch (e) { erro = e; }
  assert.ok(erro instanceof ErroDeDominio);
  assert.equal(erro.status, 500, 'campo sem teto declarado tem de gritar, não passar');
});

test('COBERTURA: o teto de `nome` continua sendo os 80 que a Fase 1 escolheu', () => {
  // O padrão que já existia não foi "harmonizado" para um número novo: ele é a
  // origem da faixa, e mudá-lo de carona seria mudar comportamento sem ADR.
  assert.equal(LIMITES_DE_TEXTO.nome, 80);
  recusa(() => contas.criar(db, { nome: 'n'.repeat(81), tipo: 'conta_corrente' }), 'contas.nome com 81');
  const ok = contas.criar(db, { nome: 'n'.repeat(80), tipo: 'conta_corrente' });
  assert.equal(ok.nome.length, 80);
});
