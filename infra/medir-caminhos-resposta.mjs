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

/**
 * O nome de relatório que a rota paramétrica precisa: qualquer um de
 * `relatorios.RELATORIOS` serve, porque o que se procura é vazamento de
 * CAMINHO, não conteúdo do relatório.
 */
const RELATORIO_VALIDO = 'por_categoria';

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
 * Fabrica um id válido por rota paramétrica, para a §5.2 da Fase H: a
 * varredura original visitava só as 34 GET sem `:parâmetro`, e dizia isso no
 * próprio texto (armadilha 25) — as 7 paramétricas e as 50 de mutação ficavam
 * de fora. As paramétricas são baratas: bastam ids fabricados pela própria
 * fixture — o risco da armadilha 19 (medir a fixture, não o app) é aceito
 * porque o teste que consome isto afirma o DENOMINADOR (quantas rotas foram
 * cobertas), não só a ausência de vazamento.
 *
 * Fabrica pela API pública — POST de verdade — e não por acesso direto ao
 * banco: é o que um cliente real faria, e não depende de uma forma interna
 * que pode divergir da rota HTTP.
 *
 * As 50 rotas de mutação continuam FORA da varredura: três são destrutivas, e
 * uma varredura que escreve mede o efeito dela mesma sobre o próprio estado.
 */
async function fabricarFixturasParametricas({ porta, host, modo, credenciais }) {
  const origin = modo === HOSPEDADO ? `https://${host}` : `http://${host}`;
  const postar = async (caminho, corpo) => {
    const r = await pedir({ porta, host, caminho, metodo: 'POST', origin, corpo, ...credenciais });
    if (r.status >= 300) throw new Error(`fixture: POST ${caminho} -> ${r.status} ${r.corpo}`);
    return JSON.parse(r.corpo);
  };
  const buscar = async (caminho) => {
    const r = await pedir({ porta, host, caminho, ...credenciais });
    if (r.status >= 300) throw new Error(`fixture: GET ${caminho} -> ${r.status} ${r.corpo}`);
    return JSON.parse(r.corpo);
  };

  const cartao = await postar('/api/contas', {
    nome: 'Cartão da varredura', tipo: 'cartao_credito', data_saldo_inicial: '2026-01-01',
    dia_fechamento: 20, dia_vencimento: 27,
  });
  const corrente = await postar('/api/contas', {
    nome: 'Conta da varredura', tipo: 'conta_corrente', data_saldo_inicial: '2026-01-01',
    saldo_inicial_centavos: 100000,
  });
  const transacao = await postar('/api/transacoes', {
    conta_id: cartao.conta_id, data: '2026-01-05', descricao: 'Compra da varredura', valor_centavos: -1000,
  });
  await postar('/api/faturas/vincular', { conta_id: cartao.conta_id });
  const { faturas } = await buscar(`/api/faturas?conta_id=${cartao.conta_id}`);
  const parcelamento = await postar('/api/parcelamentos', {
    descricao: 'Parcelamento da varredura', valor_total_centavos: 30000, numero_parcelas: 3,
    data_primeira_parcela: '2026-01-15', conta_id: cartao.conta_id,
  });
  const reconciliacao = await postar('/api/reconciliacoes', {
    conta_id: corrente.conta_id, data: '2026-01-31', saldo_informado_centavos: 100000,
  });
  const assinatura = await postar('/api/assinaturas', {
    nome: 'Assinatura da varredura', conta_id: cartao.conta_id, valor_centavos: 3990,
    periodicidade: 'mensal', dia_cobranca: 15, data_inicio: '2026-01-15',
  });

  return {
    '/api/contas/:id': `/api/contas/${corrente.conta_id}`,
    '/api/transacoes/:id': `/api/transacoes/${transacao.transacao_id}`,
    '/api/faturas/:id': faturas[0] ? `/api/faturas/${faturas[0].fatura_id}` : null,
    '/api/parcelamentos/:id': `/api/parcelamentos/${parcelamento.parcelamento_id}`,
    '/api/reconciliacoes/:id': `/api/reconciliacoes/${reconciliacao.reconciliacao_id}`,
    '/api/assinaturas/:id': `/api/assinaturas/${assinatura.assinatura_id}`,
    '/api/relatorios/:nome': `/api/relatorios/${RELATORIO_VALIDO}`,
  };
}

/**
 * Visita as rotas paramétricas com id fabricado, e devolve o mesmo formato
 * de achado que a varredura sem parâmetro — mais `semFixture`, para as
 * paramétricas que a fabricação não sabe cobrir (nenhuma hoje; existe para
 * que uma rota paramétrica nova não vire cobertura silenciosa).
 */
async function varrerParametricas({ porta, host, modo, credenciais, comParametro, raiz }) {
  const mapa = await fabricarFixturasParametricas({ porta, host, modo, credenciais });
  const visitadas = [];
  const semFixture = [];
  const vazam = [];
  const respostas = [];
  for (const padrao of comParametro) {
    const caminho = mapa[padrao];
    if (!caminho) { semFixture.push(padrao); continue; }
    visitadas.push(padrao);
    const r = await pedir({ porta, host, caminho, ...credenciais });
    respostas.push({ caminho: padrao, status: r.status });
    if (r.status >= 200 && r.status < 300 && contemCaminho(r.corpo, raiz)) vazam.push(padrao);
  }
  return { visitadas, semFixture, vazam, respostas };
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
    const parametricas = await varrerParametricas({
      porta, host, modo: LOCAL, credenciais: { token: criado.ctx.token }, comParametro, raiz: dirTemp,
    });
    return {
      modo: LOCAL, raiz: dirTemp, visitadas, comParametro, naoGet, respostas, vazam, parametricas,
    };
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
    const parametricas = await varrerParametricas({
      porta, host, modo, credenciais: { access }, comParametro, raiz: dirTemp,
    });
    return {
      modo, raiz: dirTemp, visitadas, comParametro, naoGet, respostas, vazam, parametricas,
    };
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
    console.log(`  GET com :parâmetro (VARRIDAS com id fabricado): ${r.parametricas.visitadas.length}`);
    if (r.parametricas.semFixture.length > 0) {
      console.log(`  GET com :parâmetro SEM fixture (NÃO varridas): ${r.parametricas.semFixture.join(', ')}`);
    }
    console.log(`  não-GET (NÃO varridas): ${r.naoGet}`);
    console.log(`respostas 2xx entre as varridas: ${ok2xx}`);
    console.log(`rotas que devolvem o CAMINHO ABSOLUTO do volume: ${r.vazam.length + r.parametricas.vazam.length}`);
    for (const c of r.vazam) console.log(`  - ${c}`);
    for (const c of r.parametricas.vazam) console.log(`  - ${c} (paramétrica)`);
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('medir-caminhos-resposta.mjs')) {
  principal().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
}
