/**
 * Portão da EXCLUSÃO MANUAL pela linha de comando (Fase F, §5.2 — ADR-0048).
 *
 * ## O que existia antes deste arquivo
 *
 * O ADR-0047 §3 decidiu que apagar imediatamente quem já cancelou é operação
 * MANUAL, feita por um humano. "Manual" significava, na prática, abrir um
 * `node -e` e chamar `excluirAssinante(…, { forcar: true })` — sem comando, sem
 * alvo conferido, sem confirmação, e sem nada impresso que pudesse ir para um
 * chamado. A operação mais destrutiva do app era a única sem ferramenta.
 *
 *     grep -rn "forcar" src/ferramentas/     # 0 resultados, em 17/08/2026
 *
 * ## ⛔ O que este arquivo mede que um teste de caminho feliz não mediria
 *
 * Como em `tests/exclusao.test.mjs`, o caso que importa não é o sucesso: é cada
 * forma de chegar perto e NÃO apagar. Toda recusa aqui confere o DISCO e o
 * REGISTRO depois — uma saída 4 devolvida depois de o `rmSync` ter rodado é
 * exatamente o defeito que as barreiras existem para não ter.
 *
 * ## ⚠️ O que este arquivo NÃO pega (armadilha 25)
 *
 *   - o comportamento sob serviço LIGADO. Todos os casos rodam com o banco do
 *     assinante fechado; o modo de falha com conexão aberta (EPERM no Windows,
 *     inode sem nome em Linux) é medido na ROTA, em `tests/exclusao.test.mjs`,
 *     e o cabeçalho da ferramenta o declara;
 *   - o `npm run assinante:excluir` em si — os casos aqui executam o arquivo
 *     `.mjs` direto. Passou a ter dono em `tests/npm-run.test.mjs` (Fase H,
 *     §5.3), que roda o `npm run` de verdade e mede o achado real: sem `--`, a
 *     flag `--aplicar` é engolida pelo PRÓPRIO npm, não pelo script;
 *   - concorrência entre esta ferramenta e `retencao:varrer` sobre o mesmo
 *     tenant. Nada no app impede as duas ao mesmo tempo.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CONFIRMACAO_EXCLUSAO, CONFIRMACAO_EXCLUSAO_OPERADOR, descreverExclusao } from '../src/core/exclusao.mjs';
import { criarSchema, dropSchema, schemaExiste } from '../src/core/esquemas.mjs';
import { fechar } from '../src/core/banco.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import { prepararDeTeste, fecharBanco } from './ajuda.mjs';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const COMANDO = path.join(RAIZ, 'src', 'ferramentas', 'excluir-assinante.mjs');

let dirTemp;
let registro;

/** Os tenants que esta suíte fez nascer. O `after` derruba o que sobrar. */
const nascidos = new Set();

/**
 * ⛔ O REGISTRO AQUI É O GLOBAL, e é a única suíte em que ele tem de ser.
 *
 * A ferramenta sob teste roda em SUBPROCESSO (`execFileSync`), e lá dentro
 * `excluirAssinante` abre o registro por conta própria — o schema `registro` do
 * banco apontado por `DATABASE_URL`. Um registro temporário aqui seria invisível
 * para ela: o comando responderia "assinante não está no registro" em todos os
 * casos, e o arquivo ficaria verde medindo a recusa errada.
 *
 * ⚠️ O preço é que esta suíte ESCREVE no registro compartilhado. Por isso todo
 * tenant criado entra em `nascidos`, e o `after` derruba schema E linha — os
 * slugs são sorteados, com forma de assinante real, e nenhuma limpeza por marca
 * os alcança.
 */
before(async () => {
  dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-exclmanual-'));
  registro = await assinantes.abrirRegistro();
});

after(async () => {
  for (const t of nascidos) {
    try { await dropSchema(t); } catch { /* já derrubado pelo caso */ }
    try { await registro.executar('delete from assinantes where tenant = $1', [t]); } catch { /* idem */ }
  }
  try { await fechar(registro); } catch { /* já fechado */ }
  fs.rmSync(dirTemp, { recursive: true, force: true });
});

/**
 * Um assinante no registro, com SCHEMA de verdade no banco.
 *
 * ⛔ Era um diretório com um `financas.db` de mentira dentro. O schema aqui é
 * criado VAZIO de propósito: a ferramenta derruba o schema inteiro, e migrá-lo
 * gastaria duas migrations por caso para medir exatamente a mesma coisa.
 */
async function assinante(email, estado = 'ativa') {
  const a = await assinantes.criar(registro, { email });
  nascidos.add(a.tenant);
  await assinantes.definirEstado(registro, a.tenant, estado);
  await criarSchema(a.tenant);
  return a.tenant;
}

/**
 * ⛔ `async`, e o `await` de quem chama não é opcional: `assert.ok(promessa)`
 * passa SEMPRE, e todo caso de recusa deste arquivo ficaria verde mesmo se a
 * ferramenta tivesse apagado o banco de alguém.
 */
const existeOSchema = (t) => schemaExiste(t);

async function noRegistro(t) {
  return Boolean(await assinantes.porTenant(registro, t));
}

/** Roda a ferramenta e devolve `{ codigo, saida, json }`. Nunca lança. */
function rodar(args) {
  try {
    const saida = execFileSync(process.execPath, [COMANDO, ...args], {
      env: { ...process.env, YF_DIR_DADOS: dirTemp },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { codigo: 0, saida, json: tentarJson(saida) };
  } catch (e) {
    const saida = `${e.stdout ?? ''}${e.stderr ?? ''}`;
    return { codigo: e.status, saida, json: tentarJson(String(e.stdout ?? '')) };
  }
}

function tentarJson(texto) {
  try { return JSON.parse(texto); } catch { return null; }
}

// ---------------------------------------------------------------------------
// 1. As recusas — e o disco depois de cada uma
// ---------------------------------------------------------------------------

test('sem tenant: recusa com saída 4 e não toca em ninguém', async () => {
  const t = await assinante('sem-alvo@exemplo.invalido');
  const r = rodar([]);

  assert.equal(r.codigo, 4, r.saida);
  assert.ok(/falta o assinante/i.test(r.saida), r.saida);
  assert.ok(await existeOSchema(t), 'apagou o schema de alguém sem alvo nomeado');
  assert.ok(await noRegistro(t));
});

test('o DEFAULT é seco: com o tenant e mais nada, sai 2 e nada é apagado', async () => {
  const t = await assinante('seco@exemplo.invalido');
  const r = rodar([t]);

  assert.equal(r.codigo, 2, r.saida);
  assert.ok(/SECO/.test(r.saida), r.saida);
  assert.ok(await existeOSchema(t), 'o modo SECO apagou o schema');
  assert.ok(await noRegistro(t), 'o modo SECO apagou a linha do registro');
});

test('`--aplicar` SEM confirmação: sai 4 e nada é apagado', async () => {
  const t = await assinante('sem-frase@exemplo.invalido');
  const r = rodar([t, '--aplicar']);

  assert.equal(r.codigo, 4, r.saida);
  assert.ok(await existeOSchema(t), 'apagou sem a frase de confirmação');
  assert.ok(await noRegistro(t));
});

test('`--aplicar` com a frase do TITULAR: sai 4 e nada é apagado', async () => {
  // ⛔ Este é o caso que justifica as duas frases existirem. A do titular está
  // na documentação da rota e circula em chamados; se ela servisse aqui, a
  // barreira do comando dependeria de um texto público.
  const t = await assinante('frase-errada@exemplo.invalido');
  const r = rodar([t, '--aplicar', `--confirmar=${CONFIRMACAO_EXCLUSAO}`]);

  assert.equal(r.codigo, 4, r.saida);
  assert.ok(await existeOSchema(t), 'a frase do titular apagou pela linha de comando');
  assert.ok(await noRegistro(t));
});

test('confirmação com caixa trocada não serve', async () => {
  const t = await assinante('caixa@exemplo.invalido');
  const r = rodar([t, '--aplicar', `--confirmar=${CONFIRMACAO_EXCLUSAO_OPERADOR.toLowerCase()}`]);

  assert.equal(r.codigo, 4, r.saida);
  assert.ok(await existeOSchema(t), 'a comparação normalizou a caixa');
});

test('tenant que não está no registro: sai 3, e não é confundido com sucesso', () => {
  const r = rodar(['nao-existe-mesmo', '--aplicar', `--confirmar=${CONFIRMACAO_EXCLUSAO_OPERADOR}`]);
  assert.equal(r.codigo, 3, r.saida);
});

// ---------------------------------------------------------------------------
// 2. O caminho que apaga
// ---------------------------------------------------------------------------

test('com alvo, --aplicar e a frase do operador: apaga disco E registro', async () => {
  const t = await assinante('vai@exemplo.invalido');
  assert.ok(await existeOSchema(t));

  const r = rodar([t, '--aplicar', `--confirmar=${CONFIRMACAO_EXCLUSAO_OPERADOR}`]);

  assert.equal(r.codigo, 0, r.saida);
  assert.equal(await existeOSchema(t), false, 'o diretório sobreviveu à exclusão');
  assert.equal(await noRegistro(t), false, 'a linha do registro sobreviveu à exclusão');
});

test('apaga quem está ATIVO — é a exclusão a pedido, não a da retenção', async () => {
  // A rota HTTP exige `temAcesso`; `retencao:varrer` exige prazo vencido. Esta
  // ferramenta existe para o caso que nenhuma das duas cobre (ADR-0047 §3), e
  // um `forcar` que respeitasse o prazo não serviria para nada.
  const t = await assinante('ativo@exemplo.invalido', 'ativa');
  const plano = await descreverExclusao(t, { registro });
  assert.equal(plano.retencaoVencida, false, 'a fixture não montou o caso: este assinante já venceu');

  const r = rodar([t, '--aplicar', `--confirmar=${CONFIRMACAO_EXCLUSAO_OPERADOR}`]);
  assert.equal(r.codigo, 0, r.saida);
  assert.equal(await existeOSchema(t), false);
});

test('assinante no registro sem diretório no disco: avisa, e ainda assim apaga a linha', async () => {
  const a = await assinantes.criar(registro, { email: 'sem-dir@exemplo.invalido' });
  assert.equal(await existeOSchema(a.tenant), false, 'a fixture criou diretório e não devia');

  const seco = rodar([a.tenant]);
  assert.equal(seco.codigo, 2, seco.saida);
  assert.ok(/NÃO existe no disco/.test(seco.saida), seco.saida);

  const r = rodar([a.tenant, '--aplicar', `--confirmar=${CONFIRMACAO_EXCLUSAO_OPERADOR}`]);
  assert.equal(r.codigo, 0, r.saida);
  assert.equal(await noRegistro(a.tenant), false);
});

// ---------------------------------------------------------------------------
// 3. O que a saída NÃO pode conter
// ---------------------------------------------------------------------------

test('nem o modo seco nem a exclusão imprimem o e-mail do titular', async () => {
  // A `D.7` tirou o e-mail do dono do log. `excluirAssinante` DEVOLVE `email`,
  // então bastava um `log.info` com o retorno inteiro para a regressão voltar
  // por esta porta nova — e `tests/observabilidade.test.mjs` varre chamadas de
  // log em `src/`, não a saída de um comando.
  const email = 'nao-pode-vazar@exemplo.invalido';
  const t = await assinante(email);

  const seco = rodar([t]);
  assert.ok(!seco.saida.includes(email), `o modo seco imprimiu o e-mail: ${seco.saida}`);

  const aplicado = rodar([t, '--aplicar', `--confirmar=${CONFIRMACAO_EXCLUSAO_OPERADOR}`]);
  assert.equal(aplicado.codigo, 0, aplicado.saida);
  assert.ok(!aplicado.saida.includes(email), `a exclusão imprimiu o e-mail: ${aplicado.saida}`);
});

test('--json também não traz e-mail, e diz se aplicou', async () => {
  const email = 'json@exemplo.invalido';
  const t = await assinante(email);

  const seco = rodar([t, '--json']);
  assert.equal(seco.codigo, 2, seco.saida);
  assert.ok(seco.json, `--json não produziu JSON: ${seco.saida}`);
  assert.equal(seco.json.aplicado, false);
  assert.equal(seco.json.seco, true);
  assert.equal(seco.json.email, undefined, 'o JSON traz o e-mail');

  const r = rodar([t, '--aplicar', `--confirmar=${CONFIRMACAO_EXCLUSAO_OPERADOR}`, '--json']);
  assert.equal(r.codigo, 0, r.saida);
  assert.equal(r.json.aplicado, true);
  assert.equal(r.json.email, undefined, 'o JSON traz o e-mail');
});

// ---------------------------------------------------------------------------
// 4. Portões estáticos
// ---------------------------------------------------------------------------

/**
 * ⚠️ Lê TEXTO. Ele pega as duas constantes colapsadas numa só; não pega alguém
 * comparando a do operador com `.toUpperCase()` dos dois lados no comando — isso
 * é coberto pelo caso de comportamento "caixa trocada" da seção 1.
 */
test('as duas frases de confirmação são DIFERENTES', () => {
  assert.notEqual(
    CONFIRMACAO_EXCLUSAO_OPERADOR, CONFIRMACAO_EXCLUSAO,
    'colapsar as duas frases faz a barreira do comando depender de um texto que circula em documentação',
  );
});

/**
 * ⛔ Este caso afirma SÓ o recíproco. Que `forcar` não está no corpo de
 * `varrerRetencao` é propriedade de UM dono — o portão estático de
 * `tests/retencao-varredura.test.mjs`, que recorta a função e confere o
 * denominador do recorte.
 *
 * ⚠️ A primeira versão daqui reafirmava isso por conta própria, varrendo o
 * `manutencao.mjs` INTEIRO, e reprovou: `forcar` aparece duas vezes no arquivo,
 * nas linhas 358 e 362, e as duas são a PROSA do cabeçalho explicando por que a
 * palavra não pode entrar no corpo. O portão que tem dono recorta a partir de
 * `export function varrerRetencao`, e por isso não vê o comentário. Foi a
 * armadilha 24 aplicada a PORTÃO e não a lista: a segunda afirmação da mesma
 * propriedade não envelheceu calada — nasceu errada, e mais frouxa teria ficado
 * verde escondendo que estava medindo outra coisa.
 */
test('só a exclusão manual passa `forcar: true`, em toda a pasta de ferramentas', () => {
  const usos = [];
  for (const nome of fs.readdirSync(path.join(RAIZ, 'src', 'ferramentas'))) {
    if (!nome.endsWith('.mjs')) continue;
    const texto = fs.readFileSync(path.join(RAIZ, 'src', 'ferramentas', nome), 'utf8');
    // Só a CHAMADA conta; o cabeçalho desta ferramenta discute `forcar` em prosa.
    if (/forcar:\s*true/.test(texto)) usos.push(nome);
  }
  assert.deepEqual(usos, ['excluir-assinante.mjs'], 'só a exclusão manual pode passar `forcar: true`');
});

test('o comando tem script de npm, e ele aponta para este arquivo', () => {
  const pacote = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
  assert.equal(pacote.scripts['assinante:excluir'], 'node src/ferramentas/excluir-assinante.mjs');
});
