/**
 * O CICLO INTEIRO DA IMPORTAÇÃO, pela porta nova — Fase R, passo R.3.5.
 *
 * ⛔ POR QUE UM ARQUIVO SÓ PARA O CICLO.
 *
 * `tests/importadores.test.mjs` mede cada peça: o OFX, o CSV, o dedupe, a
 * classificação, o lote. Nenhuma delas prova que as peças **se ligam** — e a
 * lição que este projeto já registrou é que código correto que ninguém encadeia
 * nunca foi provado encadeado. O ADR-0062 nasceu exatamente de um encadeamento
 * que parou de existir sem que nenhum teste de peça percebesse.
 *
 * Este arquivo faz o caminho que um titular faz, pela pilha HTTP inteira:
 *
 *     upload → inspecionar → prévia → confirmar → os lançamentos existem
 *            → desfazer → eles somem
 *
 * Mais as duas regras que o ciclo tem de preservar, e que são as caras:
 *
 *   1. **reimportar o mesmo arquivo não duplica** — a promessa do dedupe;
 *   2. **o arquivo de um assinante é invisível para outro** — o ADR-0041.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bancoMigrado, fecharBanco, contaCorrente, servidorDeTeste,
} from './ajuda.mjs';
import { montarMultipart } from '../infra/fixture-hospedado.mjs';
import * as importacao from '../src/dominio/importacao.mjs';
import { TETO_ARQUIVO } from '../src/http/multipart.mjs';

/**
 * Um extrato sintético de três linhas.
 *
 * ⚠️ Nenhum valor, descrição ou identificador vem de extrato real (restrição 5).
 * As datas são de 2026 e os estabelecimentos são inventados.
 */
const CSV = 'Data;Histórico;Valor (R$)\n'
  + '03/08/2026;MERCADO SINTETICO;-89,90\n'
  + '05/08/2026;SALARIO SINTETICO;5.000,00\n'
  + '10/08/2026;PIX SINTETICO;-150,55\n';

const NOME = 'extrato-sintetico.csv';

/** Sobe o arquivo pela rota e devolve o corpo da resposta. */
async function subir(s, { nome = NOME, conteudo = CSV, tipo = 'text/csv' } = {}) {
  const m = montarMultipart({ arquivos: [{ campo: 'arquivo', nome, tipo, conteudo }] });
  return s.pedir('/api/importar/upload', { metodo: 'POST', corpoCru: m.corpo, tipo: m.tipo });
}

// ---------------------------------------------------------------------------
// 1. O ciclo, ponta a ponta
// ---------------------------------------------------------------------------

test('CICLO: upload → inspecionar → prévia → confirmar → desfazer', async () => {
  const s = await servidorDeTeste();
  try {
    const conta = await s.pedir('/api/contas', {
      metodo: 'POST',
      corpo: { nome: 'Corrente', tipo: 'conta_corrente', data_saldo_inicial: '2026-01-01' },
    });
    assert.equal(conta.status, 201, JSON.stringify(conta.corpo));
    const contaId = conta.corpo.conta_id;

    // --- upload -------------------------------------------------------------
    const enviado = await subir(s);
    assert.equal(enviado.status, 201, JSON.stringify(enviado.corpo));
    assert.equal(enviado.corpo.nome, NOME);
    assert.equal(enviado.corpo.bytes, Buffer.byteLength(CSV, 'utf8'));
    assert.equal(enviado.corpo.formato_provavel, 'csv_conta');
    // ⚠️ `arquivo_id` é `bigint` no banco, e `int8` volta do `pg` como STRING.
    // Sem o `Number()` do domínio, ele sairia da API como texto e o cliente o
    // concatenaria em vez de somar (causa C-3 da Fase P).
    assert.equal(typeof enviado.corpo.arquivo_id, 'number');
    assert.ok(enviado.corpo.hash_arquivo.length >= 16, 'o hash tem de vir junto');
    // ⛔ Os BYTES não voltam na resposta. Devolvê-los faria toda tela de
    // upload carregar o extrato inteiro de volta, sem motivo nenhum.
    assert.equal(enviado.corpo.conteudo, undefined, 'a resposta do upload não devolve os bytes');
    const arquivoId = enviado.corpo.arquivo_id;

    // --- ele aparece na listagem -------------------------------------------
    const lista = await s.pedir('/api/importar/arquivos');
    assert.equal(lista.status, 200, JSON.stringify(lista.corpo));
    assert.deepEqual(lista.corpo.arquivos.map((a) => a.nome), [NOME]);
    assert.equal(lista.corpo.arquivos[0].conteudo, undefined, 'a listagem não carrega os bytes');

    // --- inspecionar --------------------------------------------------------
    const inspecao = await s.pedir('/api/importar/inspecionar', {
      metodo: 'POST',
      corpo: { arquivo_id: arquivoId, delimitador: ';', tem_cabecalho: true },
    });
    assert.equal(inspecao.status, 200, JSON.stringify(inspecao.corpo));
    assert.equal(inspecao.corpo.totalLinhas, 4, 'cabeçalho mais três lançamentos');
    assert.ok(inspecao.corpo.mapeamento, 'a inspeção tem de propor um mapeamento');

    // ⛔ NADA entrou no banco só por inspecionar.
    const vazio = await s.pedir('/api/transacoes');
    assert.equal(vazio.corpo.total, 0, 'inspecionar gravou alguma coisa');

    // --- prévia -------------------------------------------------------------
    const previa = await s.pedir('/api/importar/previa', {
      metodo: 'POST',
      corpo: {
        arquivo_id: arquivoId, conta_id: contaId, formato: 'csv_conta',
        mapeamento: inspecao.corpo.mapeamento, tem_cabecalho: true, delimitador: ';',
      },
    });
    assert.equal(previa.status, 200, JSON.stringify(previa.corpo));
    assert.equal(previa.corpo.resumo.total, 3);
    assert.equal(previa.corpo.resumo.novas, 3);
    assert.equal(previa.corpo.arquivo, NOME, 'a prévia devolve o nome que o titular reconhece');
    assert.equal(previa.corpo.hash_arquivo, enviado.corpo.hash_arquivo,
      'o hash da prévia tem de ser o MESMO calculado no upload — dois cálculos divergem um dia');

    // ⛔ E a prévia também não grava.
    const aindaVazio = await s.pedir('/api/transacoes');
    assert.equal(aindaVazio.corpo.total, 0, 'a prévia gravou alguma coisa');

    // --- confirmar ----------------------------------------------------------
    const lote = await s.pedir('/api/importar/confirmar', {
      metodo: 'POST',
      corpo: {
        arquivo: NOME, formato: 'csv_conta', conta_id: contaId,
        bytes: previa.corpo.bytes, hash_arquivo: previa.corpo.hash_arquivo,
        itens: previa.corpo.itens,
        hashes_aceitos: previa.corpo.itens.map((i) => i.hash_dedupe),
      },
    });
    assert.equal(lote.status, 201, JSON.stringify(lote.corpo));

    // --- os lançamentos EXISTEM --------------------------------------------
    const depois = await s.pedir('/api/transacoes');
    assert.equal(depois.corpo.total, 3, 'os três lançamentos do extrato não entraram');
    const descricoes = depois.corpo.linhas.map((l) => l.descricao_original).sort();
    assert.deepEqual(descricoes, ['MERCADO SINTETICO', 'PIX SINTETICO', 'SALARIO SINTETICO']);

    // --- desfazer -----------------------------------------------------------
    const desfeito = await s.pedir(`/api/importar/lotes/${lote.corpo.lote_id}`, { metodo: 'DELETE' });
    assert.equal(desfeito.status, 200, JSON.stringify(desfeito.corpo));

    // --- eles SOMEM ---------------------------------------------------------
    const final = await s.pedir('/api/transacoes');
    assert.equal(final.corpo.total, 0, 'desfazer deixou lançamento para trás');
  } finally {
    await s.fechar();
  }
});

// ---------------------------------------------------------------------------
// 2. As duas regras que o ciclo tem de preservar
// ---------------------------------------------------------------------------

test('REGRA: reimportar o MESMO arquivo não duplica lançamento', async () => {
  const s = await servidorDeTeste();
  try {
    const conta = await s.pedir('/api/contas', {
      metodo: 'POST',
      corpo: { nome: 'Corrente', tipo: 'conta_corrente', data_saldo_inicial: '2026-01-01' },
    });
    const contaId = conta.corpo.conta_id;

    const previaDe = async (arquivoId) => {
      const insp = await s.pedir('/api/importar/inspecionar', {
        metodo: 'POST', corpo: { arquivo_id: arquivoId, delimitador: ';', tem_cabecalho: true },
      });
      return s.pedir('/api/importar/previa', {
        metodo: 'POST',
        corpo: {
          arquivo_id: arquivoId, conta_id: contaId, formato: 'csv_conta',
          mapeamento: insp.corpo.mapeamento, tem_cabecalho: true, delimitador: ';',
        },
      });
    };

    const primeiro = await subir(s);
    const p1 = await previaDe(primeiro.corpo.arquivo_id);
    assert.equal(p1.corpo.resumo.novas, 3);

    await s.pedir('/api/importar/confirmar', {
      metodo: 'POST',
      corpo: {
        arquivo: NOME, formato: 'csv_conta', conta_id: contaId,
        bytes: p1.corpo.bytes, hash_arquivo: p1.corpo.hash_arquivo,
        itens: p1.corpo.itens, hashes_aceitos: p1.corpo.itens.map((i) => i.hash_dedupe),
      },
    });

    /**
     * ⛔ SUBIR DE NOVO É LEGÍTIMO, e por isso `hash_arquivo` não é UNIQUE.
     *
     * O que não pode acontecer é a SEGUNDA prévia oferecer os mesmos três
     * lançamentos como novos. Quem impede é o `hash_dedupe` por lançamento — e
     * é essa distinção que o caso mede: o arquivo pode repetir, o lançamento
     * não.
     */
    const segundo = await subir(s);
    assert.equal(segundo.status, 201, 'reenviar o mesmo arquivo tem de ser permitido');
    assert.equal(segundo.corpo.hash_arquivo, primeiro.corpo.hash_arquivo, 'mesmo conteúdo, mesmo hash');
    assert.notEqual(segundo.corpo.arquivo_id, primeiro.corpo.arquivo_id, 'e mesmo assim é outra linha');

    const p2 = await previaDe(segundo.corpo.arquivo_id);
    assert.equal(p2.corpo.resumo.novas, 0, 'reimportar o mesmo arquivo ofereceu lançamento novo');
    assert.equal(p2.corpo.resumo.duplicadas, 3);
    assert.equal(p2.corpo.ja_importado.length, 1, 'o app tem de avisar que este arquivo exato já entrou');

    const total = await s.pedir('/api/transacoes');
    assert.equal(total.corpo.total, 3, 'a segunda importação duplicou os lançamentos');
  } finally {
    await s.fechar();
  }
});

test('REGRA: o arquivo de um assinante é INVISÍVEL para outro', async () => {
  /**
   * ⛔ O ADR-0041 aplicado aos bytes.
   *
   * Os arquivos moram em `arquivos_importados`, DENTRO do schema do assinante —
   * então o isolamento não é uma consulta que alguém tem de lembrar de filtrar
   * por dono: é o fato de os dois schemas nunca estarem no mesmo `search_path`.
   *
   * ⚠️ O caso usa o MESMO `arquivo_id` nos dois lados de propósito. Os ids são
   * sequências POR SCHEMA, então o primeiro arquivo de cada assinante é o id 1
   * nos dois — que é exatamente a colisão que um vazamento aproveitaria, e a
   * razão de este caso não sortear um id qualquer.
   */
  const a = await bancoMigrado();
  const b = await bancoMigrado();
  try {
    await contaCorrente(a, 'Conta A');
    await contaCorrente(b, 'Conta B');

    const deA = await importacao.guardarArquivo(a, { nome: 'so-do-a.csv', conteudo: Buffer.from(CSV, 'utf8') });
    const deB = await importacao.guardarArquivo(b, { nome: 'so-do-b.csv', conteudo: Buffer.from('Data;Desc;Valor\n01/01/2026;OUTRO;-1,00\n', 'utf8') });

    assert.equal(deA.arquivo_id, deB.arquivo_id, 'a colisão de id que o caso existe para exercitar não aconteceu');

    // Cada um vê só o próprio.
    assert.deepEqual((await importacao.listarArquivos(a)).map((x) => x.nome), ['so-do-a.csv']);
    assert.deepEqual((await importacao.listarArquivos(b)).map((x) => x.nome), ['so-do-b.csv']);

    // E o id do vizinho, no schema errado, devolve o arquivo DELE — nunca o do vizinho.
    assert.equal((await importacao.arquivoPorId(a, deB.arquivo_id)).nome, 'so-do-a.csv');
    assert.equal((await importacao.arquivoPorId(b, deA.arquivo_id)).nome, 'so-do-b.csv');

    // Os bytes também não atravessam.
    const bytesDeA = (await importacao.arquivoPorId(a, deA.arquivo_id)).conteudo.toString('utf8');
    assert.ok(bytesDeA.includes('MERCADO SINTETICO'));
    assert.ok(!bytesDeA.includes('OUTRO'), 'o conteúdo de um assinante apareceu no outro');
  } finally {
    await fecharBanco(a);
    await fecharBanco(b);
  }
});

// ---------------------------------------------------------------------------
// 3. O prazo de vida, e os tetos
// ---------------------------------------------------------------------------

test('PRAZO: o arquivo expira, e o expirado é 410 — não 404', async () => {
  const db = await bancoMigrado();
  try {
    const agora = new Date('2026-08-22T12:00:00.000Z');
    const r = await importacao.guardarArquivo(db, {
      nome: 'vai-expirar.csv', conteudo: Buffer.from(CSV, 'utf8'), agora,
    });

    // Dentro do prazo, resolve.
    const dentro = new Date(agora.getTime() + 29 * 86400000);
    assert.equal((await importacao.arquivoPorId(db, r.arquivo_id, { agora: dentro })).nome, 'vai-expirar.csv');

    /**
     * ⛔ 410 e não 404, e a diferença é o que o titular faz a seguir: 404 diz
     * "você errou o endereço" e manda procurar; 410 diz "isto existiu e o prazo
     * venceu", e a ação certa é reenviar o arquivo.
     */
    const fora = new Date(agora.getTime() + (importacao.PRAZO_ARQUIVO_DIAS + 1) * 86400000);
    await assert.rejects(
      () => importacao.arquivoPorId(db, r.arquivo_id, { agora: fora }),
      (e) => e.status === 410 && /expirou/i.test(e.message),
    );

    // E some da listagem antes mesmo de ser expurgado.
    assert.deepEqual(await importacao.listarArquivos(db, { agora: fora }), []);

    // O expurgo tira a linha de vez.
    assert.equal(await importacao.expurgarArquivosVencidos(db, { agora: fora }), 1);
    assert.equal(await importacao.expurgarArquivosVencidos(db, { agora: fora }), 0, 'o expurgo não é idempotente');
  } finally {
    await fecharBanco(db);
  }
});

test('PRAZO: o número no código é o MESMO da migration', async () => {
  /**
   * ⛔ Dois lugares dizendo o prazo é como o segundo envelhece calado. A
   * migration `tenant/003` explica os 30 dias no cabeçalho e o código os aplica;
   * se alguém mudar um sem o outro, o banco passa a guardar por um prazo e a
   * documentação a prometer outro.
   */
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync(new URL('../src/migrations-pg/tenant/003-arquivos-importados.sql', import.meta.url), 'utf8');
  assert.equal(importacao.PRAZO_ARQUIVO_DIAS, 30);
  assert.match(sql, /\*\*30 dias\*\*/, 'a migration deixou de dizer 30 dias');
});

test('TETO: o CHECK do banco recusa acima de 10 MiB, e não só o parser', async () => {
  /**
   * ⚠️ O parser recusa antes, com 413. Este caso mede a SEGUNDA cinta — a que
   * continua valendo se alguém inserir por outro caminho que não a rota.
   *
   * ⛔ Ele insere `TETO_ARQUIVO + 1` bytes DIRETO, pulando `guardarArquivo`,
   * porque é exatamente esse pulo que o `CHECK` existe para cobrir.
   */
  const db = await bancoMigrado();
  try {
    const grande = Buffer.alloc(TETO_ARQUIVO + 1, 0x41);
    await assert.rejects(
      () => db.executar(
        `insert into arquivos_importados (nome, tipo_declarado, bytes, conteudo, hash_arquivo, recebido_em, expira_em)
         values ($1, '', $2, $3, $4, $5, $6)`,
        ['grande.csv', grande.length, grande, 'h'.repeat(64),
          '2026-08-22T12:00:00.000Z', '2026-09-21T12:00:00.000Z'],
      ),
      /arquivos_importados_bytes_check|violates check constraint/i,
    );
  } finally {
    await fecharBanco(db);
  }
});

test('TETO: a linha não pode mentir sobre o próprio tamanho', async () => {
  // `octet_length(conteudo) = bytes`. Sem esta invariante, `bytes` seria um
  // número que alguém escreveu e ninguém confere — e o teto acima passaria a
  // valer sobre a afirmação em vez do fato.
  const db = await bancoMigrado();
  try {
    await assert.rejects(
      () => db.executar(
        `insert into arquivos_importados (nome, tipo_declarado, bytes, conteudo, hash_arquivo, recebido_em, expira_em)
         values ($1, '', $2, $3, $4, $5, $6)`,
        ['mentiroso.csv', 999999, Buffer.from('doze bytes!!', 'utf8'), 'h'.repeat(64),
          '2026-08-22T12:00:00.000Z', '2026-09-21T12:00:00.000Z'],
      ),
      /tamanho_confere|violates check constraint/i,
    );
  } finally {
    await fecharBanco(db);
  }
});

test('prévia de vários arquivos separa o nome do arquivo do diagnóstico exibido', async () => {
  const s = await servidorDeTeste();
  try {
    const { corpo: conta } = await s.pedir('/api/contas', {
      metodo: 'POST', corpo: { nome: 'Destino sintético', tipo: 'conta_corrente', data_saldo_inicial: '2026-01-01' },
    });
    const csv = await subir(s);
    const nome = 'Revisao: extrato invalido.ofx';
    const ofx = await subir(s, { nome, conteudo: 'extrato sintético', tipo: 'application/x-ofx' });
    assert.equal(csv.status, 201);
    assert.equal(ofx.status, 201);

    const previa = await s.pedir('/api/importar/previa', {
      metodo: 'POST', cabecalhos: { 'Accept-Language': 'en-US' },
      corpo: {
        conta_id: conta.conta_id,
        arquivo_ids: [csv.corpo.arquivo_id, ofx.corpo.arquivo_id],
        formato: 'csv_conta',
      },
    });
    const motivo = 'o formato escolhido não corresponde à extensão do arquivo';
    assert.equal(previa.status, 400);
    assert.equal(previa.corpo.campo, 'arquivo_ids');
    assert.equal(previa.corpo.erro, nome + ': ' + motivo);
    assert.deepEqual(previa.corpo.diagnostico_importacao, { arquivo: nome, erro: motivo });
    assert.equal((await s.pedir('/api/transacoes')).corpo.total, 0);
  } finally {
    await s.fechar();
  }
});
