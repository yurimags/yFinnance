/**
 * faixas-de-entrada.test.mjs — os três PISOS de entrada que não existiam
 * (ADR-0059 §§1–3).
 *
 * ## O que junta os três
 *
 * O `limites-texto.test.mjs` mediu o TETO de um campo; o `teto-monetario` mediu
 * o teto de um valor. Estes três achados do QA são o outro lado da mesma
 * pergunta — o PISO —, e cada um tinha o mesmo desenho de defeito: uma
 * validação que confere a FORMA e não confere a FAIXA.
 *
 *   1. **parcela de zero centavo.** `ratear(-1, 3)` devolve `[0, 0, -1]`, e está
 *      certo (regra 6.1: a soma das partes é o total). Ninguém perguntava antes
 *      se um centavo dá para três parcelas — as duas de zero batiam no
 *      `CHECK (valor_centavos <> 0)` e o titular recebia **500 "erro interno do
 *      servidor"** por um pedido que só estava errado;
 *   2. **data fora de qualquer faixa plausível.** `0000-01-01` e `9999-12-31`
 *      existem no calendário e entravam com **201** — e daí em diante moravam no
 *      fluxo de caixa e nos relatórios, esticando o eixo por oito mil anos;
 *   3. **byte NUL em `descricao`.** Aceito e devolvido intacto. Não corrompe o
 *      SQLite; corrompe quem lê depois, porque NUL é fim de string em toda
 *      ferramenta C.
 *
 * ## O formato de cada seção
 *
 * O mesmo dos arquivos do ADR-0058, e pelo mesmo motivo: o ATAQUE, o RECÍPROCO
 * (sem ele, "recusar tudo" ficaria verde) e a COBERTURA com o **denominador
 * afirmado** — a lista de casos tem o seu tamanho conferido, para que encolher a
 * lista reprove em vez de passar mais rápido (armadilha 27).
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepararBanco } from '../src/app.mjs';
import { fechar } from '../src/core/banco.mjs';
import { ErroDeDominio, LIMITES_DE_TEXTO, limitarTexto } from '../src/dominio/contas.mjs';
import {
  ErroDeData, ANO_MINIMO, ANO_MAXIMO, ehDataISO, exigirDataISO, exigirMesISO,
} from '../src/core/datas.mjs';
import { ratear } from '../src/core/money.mjs';
import * as contas from '../src/dominio/contas.mjs';
import * as transacoes from '../src/dominio/transacoes.mjs';
import * as parcelamentos from '../src/dominio/parcelamentos.mjs';
import * as orcamentos from '../src/dominio/orcamentos.mjs';
import { prepararDeTeste, fecharBanco } from './ajuda.mjs';

let dirTemp;
let db;
let contaId;

before(async () => {
  dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-faixas-'));
  const preparado = await prepararDeTeste();
  db = preparado.db;
  contaId = (await contas.criar(db, { nome: 'Corrente', tipo: 'conta_corrente' })).conta_id;
});

after(async () => {
  try { await fecharBanco(db); } catch { /* já fechado */ }
  fs.rmSync(dirTemp, { recursive: true, force: true });
});

/**
 * Roda `fn` e devolve o erro, ou falha dizendo que NADA foi lançado.
 *
 * ⛔ `async`, e o `await` de quem chama não é opcional. Ela era síncrona, com
 * `try { fn(); }` — e depois da migração para Postgres as portas de escrita são
 * `async`, que **nunca lançam**: devolvem promessa rejeitada. O `try` não via
 * nada, e o arquivo reprovava com "foi ACEITO" contra um código que recusa
 * corretamente. É a causa C-2 da Fase P na função que serve o arquivo inteiro.
 */
async function capturar(fn, oQue) {
  let erro = null;
  try { await fn(); } catch (e) { erro = e; }
  assert.ok(erro !== null, `${oQue} foi ACEITO — nenhum erro foi lançado`);
  return erro;
}

// ===========================================================================
// 1. ⛔ PARCELA DE ZERO CENTAVO — o 500 genérico do achado 5
// ===========================================================================

/**
 * As cinco combinações que o QA reproduziu, com o total em centavos e o número
 * de parcelas. Todas têm `|total| < n`, que é exatamente a condição.
 */
const PEQUENAS_DEMAIS = [
  { total: -1, n: 3 },
  { total: -2, n: 3 },
  { total: -2, n: 5 },
  { total: -5, n: 10 },
  { total: -1, n: 2 },
];

test('PARCELA: o rateio de um centavo em três partes DEVOLVE zeros — o defeito não era ele', () => {
  // Fixa a premissa da guarda. Se `ratear` um dia parar de devolver zero aqui,
  // a guarda passa a proteger de um problema que não existe mais, e este caso é
  // o que avisa — em vez de a guarda envelhecer calada.
  // `-0` normalizado para `0` antes de comparar: `assert/strict` usa `Object.is`,
  // e `Object.is(-0, 0)` é falso. O sinal do zero não é o que este caso mede.
  const semZeroNegativo = (v) => (v === 0 ? 0 : v);
  assert.deepEqual(ratear(-1, 3).map(semZeroNegativo), [0, 0, -1]);
  assert.deepEqual(ratear(-2, 5).map(semZeroNegativo), [0, 0, 0, -1, -1]);
});

test('PARCELA: as CINCO combinações do QA são recusadas com 400 legível, não 500', async () => {
  assert.equal(PEQUENAS_DEMAIS.length, 5, 'o denominador das combinações do QA mudou sem este caso saber');

  for (const { total, n } of PEQUENAS_DEMAIS) {
    const e = await capturar(
      () => parcelamentos.criar(db, {
        conta_id: contaId, descricao: 'micro', valor_total_centavos: total,
        numero_parcelas: n, data_primeira_parcela: '2026-08-19',
      }),
      `parcelamento de ${total} centavos em ${n}x`,
    );
    assert.ok(e instanceof ErroDeDominio, `${total}/${n}: veio ${e.name} — "${e.message}"`);
    assert.equal(e.status, 400, `${total}/${n}: pedido errado do titular é 400, nunca 500`);
    assert.ok(
      !/CHECK constraint/i.test(e.message),
      `${total}/${n}: a mensagem ainda é a do banco, e não do domínio — "${e.message}"`,
    );
    assert.match(e.message, /parcela/i, `${total}/${n}: mensagem ilegível — "${e.message}"`);
  }
});

test('PARCELA: pela porta de FORA também — `parcelar` de um lançamento de −1 centavo', async () => {
  // `parcelar` chama `criar`; este caso é o que prova que a guarda está no
  // funil e não numa das duas portas. Era por esta que o QA entrou.
  const t = await transacoes.criar(db, {
    conta_id: contaId, data: '2026-08-19', descricao: 'compra de um centavo', valor_centavos: -1,
  });
  const e = await capturar(
    () => parcelamentos.parcelar(db, t.transacao_id, { numero_parcelas: 3 }),
    'parcelar −1 centavo em 3x',
  );
  assert.ok(e instanceof ErroDeDominio, `veio ${e.name} — "${e.message}"`);
  assert.equal(e.status, 400);

  // ⚠️ E o lançamento original TEM de continuar lá: `parcelar` remove o à vista
  // e cria as parcelas dentro de uma transação. Se a guarda tivesse ficado
  // depois da exclusão, o titular perderia a linha e não ganharia parcela
  // nenhuma — um 400 correto sobre um dado que sumiu.
  assert.ok(await transacoes.porId(db, t.transacao_id), 'o lançamento original desapareceu no erro');
});

test('PARCELA — RECÍPROCO: o caso EXATO no piso (|total| = n) continua entrando', async () => {
  // Sem este caso, `throw` incondicional em `criar` ficaria verde acima e o app
  // pararia de parcelar qualquer coisa. É a armadilha 33.
  const p = await parcelamentos.criar(db, {
    conta_id: contaId, descricao: 'três centavos em três', valor_total_centavos: -3,
    numero_parcelas: 3, data_primeira_parcela: '2026-08-19',
  });
  assert.equal(p.parcelas.length, 3);
  assert.deepEqual(p.parcelas.map((x) => x.valor_centavos), [-1, -1, -1]);
  assert.equal(p.soma_parcelas, -3, 'a soma das partes deixou de ser o total (regra 6.1)');
});

test('PARCELA — RECÍPROCO: R$ 100,00 em 3× continua fechando exato', async () => {
  const p = await parcelamentos.criar(db, {
    conta_id: contaId, descricao: 'compra normal', valor_total_centavos: -10000,
    numero_parcelas: 3, data_primeira_parcela: '2026-08-19',
  });
  assert.deepEqual(p.parcelas.map((x) => x.valor_centavos), [-3333, -3333, -3334]);
  assert.equal(p.soma_parcelas, -10000);
});

// ===========================================================================
// 2. ⛔ FAIXA DE DATAS — o achado 7
// ===========================================================================

/** As datas que o QA gravou com 201, e as duas vizinhas do piso e do teto. */
const FORA_DA_FAIXA = ['0000-01-01', '9999-12-31', '1899-12-31', '2101-01-01'];

test('DATA: as datas fora da faixa são RECUSADAS na escrita de um lançamento', async () => {
  assert.equal(FORA_DA_FAIXA.length, 4, 'o denominador das datas fora da faixa mudou sem este caso saber');

  for (const data of FORA_DA_FAIXA) {
    const e = await capturar(
      () => transacoes.criar(db, { conta_id: contaId, data, descricao: 'data extrema', valor_centavos: -100 }),
      `lançamento em ${data}`,
    );
    assert.ok(e instanceof ErroDeData, `${data}: veio ${e.name} — "${e.message}"`);
    assert.ok(
      e.message.includes(String(ANO_MINIMO)) && e.message.includes(String(ANO_MAXIMO)),
      `${data}: a mensagem não diz qual é a faixa — "${e.message}"`,
    );
  }
});

test('DATA — RECÍPROCO: as duas pontas da faixa continuam entrando', async () => {
  // O piso e o teto são INCLUSIVOS. Sem este caso, um `<`/`<=` trocado passaria
  // despercebido — e o recíproco é o único lugar onde isso aparece.
  for (const data of [`${ANO_MINIMO}-01-01`, `${ANO_MAXIMO}-12-31`, '2026-08-19']) {
    const t = await transacoes.criar(db, { conta_id: contaId, data, descricao: 'ponta da faixa', valor_centavos: -100 });
    assert.equal(t.data, data, `${data} foi recusada, e está DENTRO da faixa`);
  }
});

test('DATA: `ehDataISO` continua respondendo SÓ sobre o calendário', () => {
  /**
   * ⚠️ Este caso protege uma decisão, não um sintoma. A faixa mora em
   * `exigirDataISO`; o predicado `ehDataISO` fica como estava porque é ele que
   * `csv.mjs` e `pdf-fatura.mjs` usam para RECONHECER um pedaço de texto como
   * data. Um reconhecedor que recusa a forma por causa da faixa deixaria de
   * reconhecer a coluna inteira e cairia num erro pior — "esta linha não tem
   * data" — em vez de dizer que o ano está fora da faixa.
   */
  assert.equal(ehDataISO('0000-01-01'), true, 'o predicado passou a julgar faixa, e não devia');
  assert.equal(ehDataISO('9999-12-31'), true);
  assert.equal(ehDataISO('2026-02-30'), false, 'o predicado parou de julgar o calendário');
  assert.throws(() => exigirDataISO('0000-01-01'), ErroDeData);
});

test('DATA: o MÊS tem a mesma faixa — senão sobra a porta lateral do orçamento', async () => {
  for (const mes of ['0000-01', '9999-12']) {
    assert.throws(() => exigirMesISO(mes), ErroDeData, `exigirMesISO aceitou ${mes}`);
    // Pela porta de escrita de verdade, e não só pela função: o mês é o
    // primeiro argumento que `definir` valida, antes mesmo da categoria.
    await assert.rejects(() => orcamentos.definir(db, { mes, categoria_id: 1, valor_centavos: 10000 }),
      ErroDeData,
      `um orçamento em ${mes} foi aceito`,
    );
  }
  assert.equal(exigirMesISO('2026-08'), '2026-08', 'o mês normal deixou de passar');
});

// ===========================================================================
// 3. ⛔ CARACTERE DE CONTROLE EM TEXTO — o achado 9
// ===========================================================================

/**
 * Os quatro que importam, por motivos diferentes: NUL termina string em C, BEL
 * apita no terminal, ESC abre sequência de escape, DEL é o controle fora do
 * bloco C0. Escritos com ESCAPE, e não literais, pela lição de `tenant.mjs`.
 */
const CONTROLES = ['\u0000', '\u0007', '\u001b', '\u007f'];

test('CONTROLE: o byte NUL do QA é RECUSADO em `descricao`, com 400', async () => {
  const e = await capturar(
    () => transacoes.criar(db, {
      conta_id: contaId, data: '2026-08-19', valor_centavos: -100,
      descricao: `pagamento${CONTROLES[0]} suspeito`,
    }),
    'descrição com NUL',
  );
  assert.ok(e instanceof ErroDeDominio, `veio ${e.name} — "${e.message}"`);
  assert.equal(e.status, 400, 'texto do titular malformado é 400, nunca 500');
  assert.equal(e.campo, 'descricao');
  assert.match(e.message, /controle/i, `mensagem ilegível — "${e.message}"`);
});

test('CONTROLE: os QUATRO caracteres, e em CADA campo livre do lançamento', async () => {
  assert.equal(CONTROLES.length, 4, 'o denominador dos controles mudou sem este caso saber');
  const campos = ['descricao', 'contraparte', 'observacao'];
  assert.equal(campos.length, 3, 'o denominador dos campos mudou sem este caso saber');

  for (const c of CONTROLES) {
    for (const campo of campos) {
      const base = { conta_id: contaId, data: '2026-08-19', valor_centavos: -100, descricao: 'ok' };
      const e = await capturar(
        () => transacoes.criar(db, { ...base, [campo]: `antes${c}depois` }),
        `${campo} com U+${c.codePointAt(0).toString(16).padStart(4, '0')}`,
      );
      assert.ok(e instanceof ErroDeDominio, `${campo}: veio ${e.name}`);
      assert.equal(e.status, 400);
    }
  }
});

test('CONTROLE: o funil vale para os NOVE campos do mapa, não só para os do lançamento', async () => {
  // `limitarTexto` é o ponto único por onde todo texto do domínio passa — a
  // mesma razão pela qual o TETO mora nele. Varrer o mapa é o que garante que
  // um campo novo nasce com a recusa, em vez de precisar lembrarem dele.
  const chaves = Object.keys(LIMITES_DE_TEXTO);
  assert.equal(chaves.length, 9, 'o denominador de LIMITES_DE_TEXTO mudou sem este caso saber');
  for (const campo of chaves) {
    const e = await capturar(() => limitarTexto(`a${CONTROLES[0]}b`, campo), `limitarTexto(${campo})`);
    assert.ok(e instanceof ErroDeDominio, `${campo}: veio ${e.name}`);
    assert.equal(e.status, 400, `${campo}: é o texto que está errado, não o servidor`);
  }
});

test('CONTROLE: a porta HTTP de OUTRO módulo também recusa — conta e categoria', async () => {
  const e = await capturar(
    () => contas.criar(db, { nome: `Conta${CONTROLES[0]}`, tipo: 'conta_corrente' }),
    'nome de conta com NUL',
  );
  assert.ok(e instanceof ErroDeDominio);
  assert.equal(e.status, 400);
});

test('CONTROLE — RECÍPROCO: emoji, acento e prosa de várias linhas continuam entrando', async () => {
  /**
   * ⚠️ A metade que o QA disse estar CERTA não pode ter sido quebrada pela
   * correção. E `\n`, `\t` e `\r` ficam de fora da recusa de propósito: a
   * `observacao` existe para o titular escrever prosa, e prosa tem parágrafo —
   * recusá-los trocaria um risco de terceiros por uma perda de função.
   */
  const t = await transacoes.criar(db, {
    conta_id: contaId, data: '2026-08-19', valor_centavos: -100,
    descricao: 'café ☕ na padaria — açaí 😀',
    observacao: 'primeira linha\nsegunda linha\tcom tabulação\r\nterceira',
  });
  assert.equal(t.descricao, 'café ☕ na padaria — açaí 😀', 'o unicode legítimo foi mutilado');
  assert.ok(t.observacao.includes('\n'), 'a quebra de linha da observação foi recusada');
  assert.ok(t.observacao.includes('\t'), 'a tabulação da observação foi recusada');
});
