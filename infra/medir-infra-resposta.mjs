/**
 * Mede que dado de INFRAESTRUTURA do host sai no corpo das respostas 2xx.
 *
 * Irmão de `medir-caminhos-resposta.mjs`, e deliberadamente PARASITA dele: não
 * há aqui nenhuma travessia de rotas, nenhuma fixture e nenhuma lista de
 * caminhos. `varrer()` já visita as rotas, já as deriva de `ROTAS` e já fabrica
 * o estado que as rotas de mutação precisam; esta medição só acrescenta um
 * OBSERVADOR (`sonda`) que olha o corpo que aquela travessia já produziu. Uma
 * segunda travessia escrita à mão seria uma segunda lista para o mesmo conjunto,
 * e envelheceria calada (armadilha 24).
 *
 * ## O que se procura, e por que estes marcadores
 *
 * A pergunta é a da Fase H aplicada ao resto do app: `/api/estado` foi auditada
 * quanto a expor o host, e **nenhuma das outras 82 respostas 2xx jamais foi**.
 * "A varredura não as visitou" e "elas não vazam" são coisas diferentes, e vinham
 * sendo confundidas.
 *
 * ⚠️ `os.tmpdir()` foi DELIBERADAMENTE deixado de fora da lista de marcadores,
 * e a exclusão é o ponto mais importante deste arquivo. Medido em 19/08/2026:
 * incluí-lo faz acender exatamente `GET /api/estado`, `GET /api/assistente` e
 * `GET /api/importar/arquivos` em modo LOCAL — que são, uma a uma, as três
 * rotas que `tests/vazamento-caminho.test.mjs` já crava como as que devolvem a
 * raiz do volume. Sob o diretório temporário da medição, "contém `os.tmpdir()`"
 * é uma forma MAIS FRACA de "contém a raiz", e afirmá-la aqui seria uma segunda
 * asserção da mesma propriedade num arquivo novo — a armadilha 33, que já
 * custou um portão nesta fase (`ADR-0054 §6`). O caminho tem portão dono; este
 * arquivo mede o que aquele NÃO mede.
 *
 * `process.execPath` fica, e não é redundante com o acima: ele é o caminho do
 * binário do Node (`C:\Program Files\nodejs\node.exe`), que não está sob a raiz
 * do volume e que nenhum outro portão procura.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { varrer } from './medir-caminhos-resposta.mjs';
import { HOSPEDADO, LOCAL } from '../src/core/modo.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));

/**
 * Os marcadores, computados do processo que roda a medição — nunca literais.
 *
 * Um literal (`'win32'`, `'v24.19.0'`) transformaria a medição numa afirmação
 * sobre a máquina de quem a escreveu, e ela passaria a achar zero em qualquer
 * outra (armadilha 1: o denominador tem de vir da política, não do ambiente).
 */
export function marcadores() {
  const pkg = JSON.parse(fs.readFileSync(path.join(AQUI, '..', 'package.json'), 'utf8'));
  return {
    'process.version': process.version,
    'process.platform': process.platform,
    'process.arch': process.arch,
    'process.execPath': process.execPath,
    'os.hostname()': os.hostname(),
    'os.type()': os.type(),
    'os.release()': os.release(),
    'package.json#version': pkg.version,
  };
}

/**
 * As rotas que PODEM expor infraestrutura, como POLÍTICA — não como medição.
 *
 * Esta lista é escrita à mão de propósito, e é o contrário de um conjunto
 * derivado do que o código faz hoje: derivá-lo do código faria o portão
 * concordar com qualquer regressão futura (armadilha 1). O portão afirma
 * IGUALDADE EXATA contra ela, nos dois modos — nunca um piso, que é cego à
 * inflação por desenho (armadilha 49).
 *
 * ⚠️ `GET /api/estado` está aqui porque é a rota de DIAGNÓSTICO do app, e
 * `ambiente.node` / `ambiente.plataforma` são o diagnóstico (`src/http/api.mjs`,
 * ~linha 80). Em modo HOSPEDADO isso significa que um assinante aprende a versão
 * do Node e o sistema operacional do host — exposição real, pequena, e agora
 * NOMEADA em vez de acidental. Ver ADR-0055 §1 para a decisão e a condição que
 * a reabriria.
 *
 * ⚠️ Não confundir com o conjunto `PLATAFORMA` de `src/http/rotas.mjs`: aquele
 * é "rotas servidas pela plataforma e não por um assinante" (hoje só o webhook
 * do Stripe), e não tem NADA a ver com expor `process.platform`. Os dois usam a
 * palavra "plataforma" em sentidos diferentes.
 */
export const EXPOEM_INFRAESTRUTURA = new Set(['GET /api/estado']);

/**
 * Quais marcadores aparecem num corpo. Confere as duas formas do valor — cru e
 * escapado por `JSON.stringify` — pela mesma razão que `contemCaminho` confere
 * as duas formas da barra: um `C:\Program Files\...` nasce com `\` e sai no
 * JSON com `\\`.
 */
export function acharMarcadores(corpo, marcas) {
  if (!corpo) return [];
  const achados = [];
  for (const [nome, valor] of Object.entries(marcas)) {
    if (!valor) continue;
    const formas = [valor, JSON.stringify(valor).slice(1, -1)];
    if (formas.some((f) => corpo.includes(f))) achados.push(nome);
  }
  return achados;
}

/**
 * Roda a travessia de `varrer()` num modo e devolve, por rótulo de rota, quais
 * marcadores saíram no corpo — considerando apenas respostas 2xx, porque o que
 * se mede é o que o app entrega quando dá CERTO.
 */
export async function medirInfra({ modo = HOSPEDADO } = {}) {
  const marcas = marcadores();
  const porRota = new Map();
  let respostas2xx = 0;
  await varrer({
    modo,
    sonda: ({ rotulo, status, corpo }) => {
      if (status < 200 || status >= 300) return;
      respostas2xx += 1;
      const achados = acharMarcadores(corpo, marcas);
      if (achados.length === 0) return;
      if (!porRota.has(rotulo)) porRota.set(rotulo, new Set());
      for (const a of achados) porRota.get(rotulo).add(a);
    },
  });
  const expoem = [...porRota.keys()].sort();
  return {
    modo,
    marcas,
    respostas2xx,
    porRota,
    expoem,
    inesperadas: expoem.filter((r) => !EXPOEM_INFRAESTRUTURA.has(r)),
    ausentes: [...EXPOEM_INFRAESTRUTURA].filter((r) => !porRota.has(r)).sort(),
  };
}

async function principal() {
  for (const modo of [HOSPEDADO, LOCAL]) {
    const r = await medirInfra({ modo });
    console.log(`\n=== modo ${modo} ===`);
    console.log(`respostas 2xx observadas: ${r.respostas2xx}`);
    console.log(`marcadores procurados: ${Object.keys(r.marcas).length}`);
    console.log(`rotas que expõem infraestrutura: ${r.expoem.length}`);
    for (const rota of r.expoem) {
      console.log(`  - ${rota}: ${[...r.porRota.get(rota)].sort().join(', ')}`);
    }
    if (r.inesperadas.length > 0) console.log(`  ⚠️ NÃO declaradas: ${r.inesperadas.join(', ')}`);
    if (r.ausentes.length > 0) console.log(`  ⚠️ declaradas e não medidas: ${r.ausentes.join(', ')}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('medir-infra-resposta.mjs')) {
  principal().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
}
