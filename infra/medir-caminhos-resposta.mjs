/**
 * medir-caminhos-resposta.mjs — quantas respostas de SUCESSO carregam o caminho
 * absoluto do volume.
 *
 * Irmão de `medir-alcance-fs.mjs`, e com a mesma razão de existir: a Fase F
 * fechou o corpo de ERRO e declarou, no próprio texto de
 * `tests/vazamento-erro.test.mjs`, que não alcança resposta de sucesso. O
 * `PROMPT-SAAS-FASE-G.md §4.2` item 3 é explícito: *"não houve varredura
 * sistemática. Ausência de achado aqui é ausência de busca."*
 *
 * Isto é a busca.
 *
 * ## Como ele mede
 *
 * Sobe um servidor HOSPEDADO de verdade, com um assinante provisionado num
 * diretório temporário, cria o dono, e faz `GET` em toda rota de `ROTAS` que
 * seja `GET` e não tenha `:parâmetro`. Depois procura, no corpo de cada resposta
 * 2xx, a raiz do volume — o diretório temporário — em qualquer lugar do texto.
 *
 * Medir em RUNTIME, e não por `grep`, é deliberado: o caminho não precisa
 * aparecer no manipulador para sair na resposta. `GET /api/assistente` devolve
 * `dirAnexos` porque `assistente.estado` ECOA o que recebeu — um `grep` por
 * `ctx.dir` no corpo do objeto de resposta não o veria como vazamento, e a
 * varredura por `ctx.dir*` em `src/http/` acha 12 linhas das quais só algumas
 * chegam ao corpo. A resposta é a única testemunha honesta.
 *
 * ## ⚠️ O que ele NÃO alcança (armadilha 25)
 *
 *   - **rota com `:parâmetro`** — precisaria de um id válido por rota, e
 *     fabricá-lo mudaria a medição de "o que o app devolve" para "o que a minha
 *     fixture provocou". Elas são contadas e nomeadas na saída, não escondidas;
 *   - **`POST`, `PUT`, `DELETE`** — mutação. Uma varredura que escreve mede o
 *     efeito dela mesma, e três das rotas de mutação são destrutivas;
 *   - **rota que só vaza sob CONDIÇÃO** (disco cheio, arquivo ausente, um
 *     assinante com estado diferente). O que roda aqui é o caminho feliz;
 *   - **caminho absoluto que não seja o do volume** — `process.execPath`,
 *     `os.tmpdir()` fora da raiz, o diretório do próprio código. A raiz do
 *     volume é o que o ADR-0041 isola, e é o que esta medição procura.
 *
 * Uso: `node infra/medir-caminhos-resposta.mjs`
 * Saída 0 sempre — é MEDIÇÃO, não portão. O portão é
 * `tests/vazamento-caminho.test.mjs`.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { prepararBanco, criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { HOSPEDADO, LOCAL, SEGREDO_MINIMO } from '../src/core/modo.mjs';
import { ROTAS } from '../src/http/api.mjs';
import { criarResolvedor } from '../src/http/tenants.mjs';
import { fechar } from '../src/core/db.mjs';
import * as assinantes from '../src/core/assinantes.mjs';

const DOMINIO = 'yfinnance.exemplo.com';
const SEGREDO_PROV = 'z'.repeat(SEGREDO_MINIMO);
const SENHA = 'uma senha bem longa 123';

/**
 * As rotas que esta varredura visita: `GET`, sem `:parâmetro`.
 *
 * Derivado de `ROTAS`, nunca escrito à mão — uma segunda lista para o mesmo
 * conjunto envelheceria calada (armadilha 24), e rota nova entraria na varredura
 * sem ninguém lembrar de acrescentá-la.
 *
 * ⚠️ `ROTAS` tem DUAS FORMAS, e qual delas você recebe depende de quem foi
 * importado antes. `rotas.mjs` chama `compilarRotas()` no topo (linha 22), e ela
 * TROCA `caminho` de string por `RegExp` nas rotas paramétricas, guardando o
 * texto em `padraoOriginal`. Importar `api.mjs` sozinho devolve strings;
 * importar qualquer coisa que puxe `app.mjs` — como este arquivo faz — devolve a
 * forma compilada. Um `caminho.includes(':')` cru quebra na segunda, e foi assim
 * que a primeira versão desta medição morreu. O discriminante é `parametrica`,
 * que só a forma compilada tem, com o `typeof` cobrindo a não compilada.
 */
export function rotasVarridas(rotas = ROTAS) {
  const gets = rotas.filter((r) => r.metodo === 'GET');
  const temParametro = (r) => (typeof r.caminho === 'string' ? r.caminho.includes(':') : true);
  const textoDe = (r) => (typeof r.caminho === 'string' ? r.caminho : r.padraoOriginal);
  return {
    visitadas: gets.filter((r) => !temParametro(r)).map(textoDe),
    comParametro: gets.filter(temParametro).map(textoDe),
    naoGet: rotas.filter((r) => r.metodo !== 'GET').length,
  };
}

/**
 * Procura a raiz do volume no texto da resposta.
 *
 * ⚠️ Confere as DUAS formas da barra. No Windows um caminho nasce com `\`, e o
 * `JSON.stringify` o escapa para `\\` — procurar só a forma nativa acharia zero
 * num sistema e tudo no outro, e a medição passaria a depender do sistema
 * operacional de quem a roda.
 */
export function contemCaminho(texto, raiz) {
  if (!texto || !raiz) return false;
  const barra = String.fromCharCode(92);
  const formas = new Set([raiz, raiz.split(barra).join('/'), JSON.stringify(raiz).slice(1, -1)]);
  for (const f of formas) if (f && texto.includes(f)) return true;
  return false;
}

function pedir({ porta, caminho, metodo = 'GET', host = DOMINIO, corpo, access, token, origin }) {
  return new Promise((resolve, reject) => {
    const headers = { Host: host };
    if (metodo !== 'GET' && metodo !== 'HEAD') headers.Origin = origin ?? `https://${host}`;
    if (access) headers.Authorization = `Bearer ${access}`;
    if (token) headers['X-Token'] = token;
    let dados;
    if (corpo !== undefined) {
      dados = JSON.stringify(corpo);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(dados);
    }
    const req = http.request({ host: ENDERECO, port: porta, path: caminho, method: metodo, headers }, (res) => {
      let texto = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { texto += c; });
      res.on('end', () => resolve({ status: res.statusCode, corpo: texto }));
    });
    req.on('error', reject);
    if (dados !== undefined) req.write(dados);
    req.end();
  });
}

/**
 * Sobe um servidor no modo pedido, varre, e devolve o achado.
 *
 * O `modo` é parâmetro porque a resposta certa NÃO é a mesma nos dois: em modo
 * local o caminho é informação legítima ao dono, que tem o disco na mão
 * (ADR-0049 §1). Uma medição que só olhasse o modo hospedado não conseguiria
 * distinguir "foi corrigido" de "foi removido de todo mundo".
 */
export async function varrer({ modo = HOSPEDADO } = {}) {
  return modo === HOSPEDADO ? varrerHospedado() : varrerLocal();
}

/**
 * A varredura do modo LOCAL, que é OUTRO servidor — e tem de ser.
 *
 * A primeira versão deste arquivo tentou variar só o `modo` sobre a mesma
 * fixture hospedada, e o modo local respondeu **403 `header Host não permitido`**
 * em tudo: multi-assinante só existe hospedado (`ADR-0041 §7.3`), e a camada 3
 * de `seguranca.mjs` recusa o subdomínio antes de qualquer rota. Não é
 * inconveniência de fixture — é a arquitetura dizendo que os dois modos não
 * compartilham a mesma porta de entrada. Aqui: sem registro, sem resolvedor,
 * `Host` de loopback, e o token de inicialização no lugar do access token.
 */
async function varrerLocal() {
  const dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-caminhos-local-'));
  const preparado = prepararBanco({
    caminhoBanco: path.join(dirTemp, 'financas.db'),
    dirBackups: path.join(dirTemp, 'backups'),
    dirImportar: path.join(dirTemp, 'importar'),
    dirAnexos: path.join(dirTemp, 'anexos'),
    comBackupAutomatico: false,
    silencioso: true,
  });
  const criado = criarServidor(preparado);
  const porta = await escutar(criado.servidor, 0);
  criado.ctx.porta = porta;
  const host = `${ENDERECO}:${porta}`;
  try {
    const { visitadas, comParametro, naoGet } = rotasVarridas();
    const vazam = [];
    const respostas = [];
    for (const caminho of visitadas) {
      const r = await pedir({ porta, caminho, host, token: criado.ctx.token });
      respostas.push({ caminho, status: r.status });
      if (r.status >= 200 && r.status < 300 && contemCaminho(r.corpo, dirTemp)) vazam.push(caminho);
    }
    return { modo: LOCAL, raiz: dirTemp, visitadas, comParametro, naoGet, respostas, vazam };
  } finally {
    await fecharTudo(criado.servidor, preparado.db);
    fs.rmSync(dirTemp, { recursive: true, force: true });
  }
}

async function varrerHospedado() {
  const modo = HOSPEDADO;
  const dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-caminhos-'));
  const registro = assinantes.abrirRegistro(dirTemp);
  const assinante = assinantes.criar(registro, { email: 'medicao@exemplo.com' });
  assinantes.definirEstado(registro, assinante.tenant, 'ativa');

  const resolvedor = criarResolvedor({
    dirDados: dirTemp,
    dominio: DOMINIO,
    registro,
    preparar: (opcoes) => prepararBanco({ ...opcoes, comBackupAutomatico: false }),
  });

  const base = prepararBanco({
    caminhoBanco: ':memory:',
    dirBackups: path.join(dirTemp, 'base-backups'),
    dirImportar: path.join(dirTemp, 'base-importar'),
    dirAnexos: path.join(dirTemp, 'base-anexos'),
    comBackupAutomatico: false,
    silencioso: true,
  });

  const criado = criarServidor(base, {
    modo,
    hosts: [DOMINIO],
    segredoProvisionamento: SEGREDO_PROV,
    registro,
    resolvedor,
    stripe: { webhookSecret: 'whsec_x', chaveSecreta: 'sk_test_x', priceId: 'price_x' },
  });
  const porta = await escutar(criado.servidor, 0);
  criado.ctx.porta = porta;

  const host = `${assinante.tenant}.${DOMINIO}`;
  try {
    const reg = await pedir({
      porta, caminho: '/api/auth/registrar', metodo: 'POST', host,
      corpo: { email: assinante.email, senha: SENHA, nome: 'Dono' },
    });
    const access = JSON.parse(reg.corpo)?.access;
    if (!access) throw new Error(`não consegui criar o dono: ${reg.status} ${reg.corpo}`);

    const { visitadas, comParametro, naoGet } = rotasVarridas();
    const vazam = [];
    const respostas = [];
    for (const caminho of visitadas) {
      const r = await pedir({ porta, caminho, host, access });
      respostas.push({ caminho, status: r.status });
      if (r.status >= 200 && r.status < 300 && contemCaminho(r.corpo, dirTemp)) vazam.push(caminho);
    }
    return { modo, raiz: dirTemp, visitadas, comParametro, naoGet, respostas, vazam };
  } finally {
    resolvedor.fecharTudo();
    try { fechar(registro); } catch { /* já fechado */ }
    await fecharTudo(criado.servidor, base.db);
    fs.rmSync(dirTemp, { recursive: true, force: true });
  }
}

async function principal() {
  for (const modo of [HOSPEDADO, LOCAL]) {
    const r = await varrer({ modo });
    const ok2xx = r.respostas.filter((x) => x.status >= 200 && x.status < 300).length;
    console.log(`\n=== modo ${modo} ===`);
    console.log(`rotas declaradas em api.mjs: ${ROTAS.length}`);
    console.log(`  GET sem parâmetro (VARRIDAS): ${r.visitadas.length}`);
    console.log(`  GET com :parâmetro (NÃO varridas): ${r.comParametro.length}`);
    console.log(`  não-GET (NÃO varridas): ${r.naoGet}`);
    console.log(`respostas 2xx entre as varridas: ${ok2xx}`);
    console.log(`rotas que devolvem o CAMINHO ABSOLUTO do volume: ${r.vazam.length}`);
    for (const c of r.vazam) console.log(`  - ${c}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('medir-caminhos-resposta.mjs')) {
  principal().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
}
