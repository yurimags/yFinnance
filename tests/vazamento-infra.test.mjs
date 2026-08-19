/**
 * Portão: que dado de INFRAESTRUTURA do host sai no corpo das respostas 2xx.
 *
 * ## Por que este arquivo existe
 *
 * A Fase H auditou `/api/estado` quanto a expor o host, e **ninguém jamais
 * perguntou às outras 82 respostas 2xx**. Isso deixava uma classe inteira sem
 * varredura nenhuma: não é que se soubesse que elas não expõem — é que nunca se
 * mediu, e as duas coisas vinham sendo lidas como a mesma (o mesmo defeito de
 * leitura que a Fase I cometeu com as rotas de mutação, ADR-0052 §1).
 *
 * A varredura mora em `infra/medir-infra-resposta.mjs`, que não tem travessia
 * própria: ela pendura um observador na travessia de `varrer()`. Este arquivo é
 * só o portão.
 *
 * ## O que este portão NÃO mede, de propósito
 *
 * O caminho absoluto do volume. Ele tem portão dono em
 * `tests/vazamento-caminho.test.mjs`, e reafirmá-lo aqui seria a armadilha 33 —
 * uma segunda asserção da mesma propriedade, que nasce errada e envelhece
 * calada. Medido em 19/08/2026: acrescentar `os.tmpdir()` aos marcadores faz
 * acender exatamente as três rotas que aquele portão já crava
 * (`/api/estado`, `/api/assistente`, `/api/importar/arquivos`, modo LOCAL) —
 * isto é, uma versão mais fraca do que já está cravado. Ver o cabeçalho de
 * `medir-infra-resposta.mjs`.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  EXPOEM_INFRAESTRUTURA,
  acharMarcadores,
  marcadores,
  medirInfra,
} from '../infra/medir-infra-resposta.mjs';
import { HOSPEDADO, LOCAL } from '../src/core/modo.mjs';

/**
 * ⚠️ Igualdade EXATA, não piso, e nos dois modos.
 *
 * Um `assert.ok(expoem.length <= 1)` pegaria o aparecimento de uma segunda rota
 * e seria cego a `/api/estado` deixar de ser a rota que expõe — e um
 * `assert.ok(expoem.length >= 1)` seria cego ao contrário. A Fase K mediu o que
 * um piso custa: três defeitos atravessaram duas fases por essa porta
 * (armadilha 49, ADR-0053 §3). Aqui o portão afirma o conjunto inteiro.
 */
for (const modo of [HOSPEDADO, LOCAL]) {
  test(`VARREDURA (${modo}): só as rotas DECLARADAS expõem infraestrutura do host`, async () => {
    const r = await medirInfra({ modo });

    assert.ok(r.respostas2xx > 50, `poucas respostas 2xx observadas (${r.respostas2xx}) — a travessia encolheu`);

    assert.deepEqual(
      r.inesperadas,
      [],
      `rota NÃO declarada expondo infraestrutura: ${r.inesperadas
        .map((x) => `${x} (${[...(r.porRota.get(x) ?? [])].join(', ')})`)
        .join(' | ')}`,
    );
    assert.deepEqual(
      r.ausentes,
      [],
      `rota declarada em EXPOEM_INFRAESTRUTURA que já não expõe nada: ${r.ausentes.join(', ')}`,
    );
    assert.deepEqual(
      r.expoem,
      [...EXPOEM_INFRAESTRUTURA].sort(),
      'o conjunto medido tem de ser EXATAMENTE o declarado',
    );
  });
}

/**
 * O recíproco do portão acima: ele só vale se os marcadores realmente casarem
 * quando o valor está no corpo. Um `acharMarcadores` quebrado devolveria lista
 * vazia sempre, e os três `deepEqual` acima passariam verdes para sempre —
 * exatamente a cegueira que a armadilha 26 descreve.
 */
test('MEDIÇÃO: `acharMarcadores` acha o valor cru E o escapado por JSON', () => {
  const marcas = marcadores();
  assert.ok(Object.keys(marcas).length >= 8, 'a lista de marcadores encolheu');

  const cru = JSON.stringify({ ambiente: { node: marcas['process.version'] } });
  assert.deepEqual(acharMarcadores(cru, marcas).includes('process.version'), true);

  // `process.execPath` no Windows nasce com `\`, e o JSON o escapa para `\\`.
  const escapado = JSON.stringify({ bin: marcas['process.execPath'] });
  assert.deepEqual(acharMarcadores(escapado, marcas).includes('process.execPath'), true);

  assert.deepEqual(acharMarcadores('', marcas), []);
  assert.deepEqual(acharMarcadores('{"ok":true}', marcas), []);
});

/**
 * ⚠️ `EXPOEM_INFRAESTRUTURA` é POLÍTICA escrita à mão, e este teste existe para
 * que ela não seja silenciosamente trocada por um conjunto derivado do código.
 * Um conjunto derivado concordaria com qualquer regressão futura (armadilha 1),
 * e o portão inteiro viraria decoração.
 */
test('POLÍTICA: a lista de quem pode expor infraestrutura é UMA rota, e é a de diagnóstico', () => {
  assert.deepEqual([...EXPOEM_INFRAESTRUTURA], ['GET /api/estado']);
});
