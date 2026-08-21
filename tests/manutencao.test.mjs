/**
 * Portão da OPERAÇÃO com N clientes dentro (Fase D, §5.1 e §5.2).
 *
 * ⛔ O risco que este arquivo mede é o maior que o app tem hoje, e ele não é
 * "a migration está errada": é **metade dos clientes numa versão de schema e
 * metade noutra**. Até aqui, o banco de cada assinante era migrado *quando ele
 * aparecia* — na primeira requisição de cada um, uma por vez, sem ninguém saber
 * quantos faltavam nem qual falhou.
 *
 * Os três casos que dão o nome ao arquivo:
 *
 *   1. **falha num tenant não aborta os outros**, e o relatório NOMEIA quem
 *      falhou. Abortar deixaria a frota partida ao meio, que é a pior de todas
 *      as saídas — pior que não ter migrado ninguém;
 *   2. **lista vazia NÃO é sucesso.** O motivo mais provável de a raiz dos
 *      tenants estar vazia em produção é `YF_DIR_DADOS` apontando para o volume
 *      errado, e um "tudo certo" ali é a mensagem exatamente ao contrário do
 *      que se precisa ouvir;
 *   3. **o backup de um assinante cai no diretório DELE.** Hoje isso é verdade
 *      por construção (`caminhosDoTenant` é a única função que monta caminho),
 *      e nada o afirmava.
 *
 * ⚠️ São TRÊS tenants, e o quebrado é o do MEIO. Com dois, "não abortou" e
 * "falhou no último" são indistinguíveis.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { migrarTenants, restaurarTenant } from '../src/manutencao.mjs';
import { provisionarAssinante } from '../src/provisionar.mjs';
import { DIR_MIGRATIONS } from '../src/app.mjs';
import { raizDosTenants, caminhosDoTenant } from '../src/core/tenant.mjs';
import { abrir, fechar, verificarIntegridade } from '../src/core/banco.mjs';
import { criarBackup, listarBackups } from '../src/core/backup.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import {
  prepararDeTeste, fecharBanco, registroMigrado,
} from './ajuda.mjs';

const SENHA = 'uma senha bem longa 123';

let dirTemp;
let dirMig; // as migrations REAIS, mais as que os casos acrescentam
let tenants; // [alice, bruno, carla] — ordenados como `listarTenants` devolve

before(async () => {
  dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-manut-'));
  dirMig = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-mig-'));
  for (const nome of fs.readdirSync(DIR_MIGRATIONS).filter((n) => n.endsWith('.sql'))) {
    fs.copyFileSync(path.join(DIR_MIGRATIONS, nome), path.join(dirMig, nome));
  }
  for (const email of ['alice@exemplo.com', 'bruno@exemplo.com', 'carla@exemplo.com']) {
    await provisionarAssinante(dirTemp, { email, senha: SENHA, nome: 'Dono' });
  }
  const registro = await registroMigrado();
  tenants = await assinantes.listar(registro).map((a) => a.tenant).sort();
  await fecharBanco(registro);
  assert.equal(tenants.length, 3);
});

after(() => {
  for (const d of [dirTemp, dirMig]) fs.rmSync(d, { recursive: true, force: true });
});

/**
 * Acrescenta uma migration ao diretório do teste e devolve o nome dela.
 *
 * ⚠️ O diretório é ÚNICO e CUMULATIVO, e a primeira versão deste arquivo
 * montava um diretório novo por caso — o que fazia o segundo caso reprovar por
 * "a migration consta como aplicada no banco mas o arquivo sumiu". Estava
 * medindo a própria fixture: `planejar` recusa histórico à frente dos arquivos,
 * e recusa CERTO. As migrations reais são copiadas byte a byte pelo mesmo
 * motivo — checksum divergente aborta, e é assim que tem de ser.
 */
function acrescentarMigration(sufixo, sql) {
  const numero = String(fs.readdirSync(dirMig).filter((n) => n.endsWith('.sql')).length + 1).padStart(3, '0');
  const nome = `${numero}-${sufixo}.sql`;
  fs.writeFileSync(path.join(dirMig, nome), sql, 'utf8');
  return nome;
}

const abrirTenant = (tenant) => abrir(caminhosDoTenant(tenant, raizDosTenants(dirTemp)).caminhoBanco);

async function temTabela(tenant, tabela) {
  const db = abrirTenant(tenant);
  try {
    return (await db.um("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name = $1", [tabela])).n === 1;
  } finally {
    await fecharBanco(db);
  }
}

// ---------------------------------------------------------------------------
// 1. A migração da frota
// ---------------------------------------------------------------------------

test('FROTA: a migration nova é aplicada em TODOS os assinantes, e o relatório nomeia cada um', async () => {
  const nova = acrescentarMigration('fase-d-um', 'CREATE TABLE teste_frota_um (id INTEGER PRIMARY KEY);\n');

  const r = await migrarTenants(dirTemp, { dirMigrations: dirMig, silencioso: true });

  assert.equal(r.vazio, false);
  assert.equal(r.ok, true, JSON.stringify(r.tenants, null, 2));
  assert.equal(r.total, 3);
  assert.equal(r.falharam, 0);
  assert.deepEqual(r.tenants.map((t) => t.tenant).sort(), tenants);

  for (const linha of r.tenants) {
    assert.deepEqual(linha.aplicadas, [nova], `${linha.tenant}: ${linha.erro ?? 'sem erro'}`);
    assert.equal(linha.erro, null);
    assert.ok(Number.isFinite(linha.duracaoMs), 'a duração é parte do que torna a saída auditável');
  }
  for (const t of tenants) assert.ok(await temTabela(t, 'teste_frota_um'), `${t} ficou para trás`);
});

test('FROTA: rodar de novo não aplica nada e continua verde — é idempotente', async () => {
  const r = await migrarTenants(dirTemp, { dirMigrations: dirMig, silencioso: true });

  assert.equal(r.ok, true);
  assert.equal(r.falharam, 0);
  for (const linha of r.tenants) assert.deepEqual(linha.aplicadas, []);
});

test('FROTA: o backup PRÉ-MIGRAÇÃO nasce no diretório DAQUELE assinante', async () => {
  acrescentarMigration('fase-d-dois', 'CREATE TABLE teste_frota_dois (id INTEGER PRIMARY KEY);\n');
  const raiz = raizDosTenants(dirTemp);

  const r = await migrarTenants(dirTemp, { dirMigrations: dirMig, silencioso: true });
  assert.equal(r.ok, true);

  for (const linha of r.tenants) {
    assert.ok(linha.backup, `${linha.tenant} migrou um banco com histórico e NÃO gerou backup`);
    const meu = caminhosDoTenant(linha.tenant, raiz).dirBackups;
    assert.equal(path.dirname(path.resolve(linha.backup)), path.resolve(meu),
      'o backup de um assinante caiu fora do diretório dele');
    assert.ok(fs.existsSync(linha.backup));

  }

  /**
   * …e o recíproco: os N backups são N caminhos DISTINTOS.
   *
   * ⚠️ A primeira versão deste recíproco comparava o NOME do arquivo entre os
   * diretórios, e reprovou — corretamente, e medindo a coisa errada. Os três
   * backups pré-migração nascem no mesmo segundo, da mesma migration, e por
   * isso têm o mesmo `basename` (`pre-migracao-015-<carimbo>.db`) em três
   * diretórios diferentes. Isso não é vazamento: é a nomenclatura sendo
   * relativa ao diretório, que é o desenho. É a armadilha 8 outra vez — o
   * portão acusando a minha classificação.
   */
  const caminhos = r.tenants.map((t) => path.resolve(t.backup));
  assert.equal(new Set(caminhos).size, 3, 'dois assinantes escreveram no MESMO arquivo de backup');
});

test('FROTA: um banco QUEBRADO no meio não impede os outros, e o relatório diz qual falhou', async () => {
  /**
   * ⛔ O caso que dá nome ao arquivo. O quebrado é o do MEIO — com ele no fim,
   * "não abortou" e "falhou por último" seriam a mesma medição.
   */
  const raiz = raizDosTenants(dirTemp);
  const quebrado = tenants[1];
  const caminho = caminhosDoTenant(quebrado, raiz).caminhoBanco;
  const original = fs.readFileSync(caminho);
  fs.writeFileSync(caminho, 'isto definitivamente nao e um banco sqlite', 'utf8');

  try {
    const nova = acrescentarMigration('fase-d-tres', 'CREATE TABLE teste_frota_tres (id INTEGER PRIMARY KEY);\n');
    const r = await migrarTenants(dirTemp, { dirMigrations: dirMig, silencioso: true });

    assert.equal(r.ok, false, 'a frota com um banco quebrado NÃO pode se declarar verde');
    assert.equal(r.total, 3);
    assert.equal(r.falharam, 1);

    const linhaQuebrada = r.tenants.find((t) => t.tenant === quebrado);
    assert.ok(linhaQuebrada.erro, 'o relatório não nomeou o motivo do que falhou');
    assert.deepEqual(linhaQuebrada.aplicadas, []);

    for (const t of tenants.filter((x) => x !== quebrado)) {
      const linha = r.tenants.find((l) => l.tenant === t);
      assert.equal(linha.erro, null, `${t} foi arrastado pela falha do vizinho: ${linha.erro}`);
      assert.deepEqual(linha.aplicadas, [nova]);
      assert.ok(await temTabela(t, 'teste_frota_tres'));
    }
  } finally {
    fs.writeFileSync(caminho, original);
  }
});

test('FROTA: lista VAZIA não diz "tudo certo" — falha fechado', async () => {
  /**
   * ⛔ O motivo mais provável de a raiz dos tenants estar vazia em produção é
   * `YF_DIR_DADOS` apontando para o volume errado. Responder `ok: true` ali é
   * dizer "migrei todos os zero clientes", que é verdade e é a mensagem
   * exatamente ao contrário do que se precisa ouvir.
   */
  const vazio = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-vazio-'));
  try {
    const r = await migrarTenants(vazio, { dirMigrations: DIR_MIGRATIONS, silencioso: true });
    assert.equal(r.total, 0);
    assert.equal(r.vazio, true);
    assert.equal(r.ok, false, 'lista vazia se declarou sucesso');
    assert.match(r.motivo ?? '', /nenhum assinante/i);
  } finally {
    fs.rmSync(vazio, { recursive: true, force: true });
  }
});

test('FROTA: o REGISTRO de assinantes também é migrado, e aparece separado no relatório', async () => {
  // Ele não é um tenant e tem sequência própria de migrations (`migrations-assinantes`).
  // Sem esta linha, "migrei a frota" deixaria de fora justamente o banco que diz
  // quem é a frota.
  const r = await migrarTenants(dirTemp, { dirMigrations: dirMig, silencioso: true });
  assert.ok(r.registro, 'o registro não foi migrado nem reportado');
  assert.equal(r.registro.erro, null);
  assert.ok(Array.isArray(r.registro.aplicadas));
});

// ---------------------------------------------------------------------------
// 2. Restauração
// ---------------------------------------------------------------------------

test('RESTAURAR: o banco volta ao conteúdo do backup, e o estado atual é guardado antes', async () => {
  const raiz = raizDosTenants(dirTemp);
  const alvo = tenants[0];
  const caminhos = caminhosDoTenant(alvo, raiz);

  // Estado A: uma conta chamada ANTES.
  let db = abrirTenant(alvo);
  await db.executar("INSERT INTO contas (nome, tipo, data_saldo_inicial, criado_em, atualizado_em) VALUES ('ANTES', 'conta_corrente', '2026-01-01', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')");
  const backup = await criarBackup(db, caminhos.dirBackups, { prefixo: 'financas' });
  // Estado B: outra conta, que a restauração tem de desfazer.
  await db.executar("INSERT INTO contas (nome, tipo, data_saldo_inicial, criado_em, atualizado_em) VALUES ('DEPOIS', 'conta_corrente', '2026-01-01', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')");
  await fecharBanco(db);

  const r = await restaurarTenant(dirTemp, alvo, backup);
  assert.equal(r.tenant, alvo);
  assert.ok(r.seguranca, 'a restauração jogou fora o estado atual sem guardar cópia');
  assert.ok(fs.existsSync(r.seguranca));

  db = abrirTenant(alvo);
  const nomes = (await db.todos('SELECT nome FROM contas ORDER BY nome')).map((l) => l.nome);
  await fecharBanco(db);
  assert.ok(nomes.includes('ANTES'));
  assert.ok(!nomes.includes('DEPOIS'), 'a restauração não desfez o estado posterior ao backup');
});

test('RESTAURAR: backup CORROMPIDO é recusado ANTES de encostar no banco vivo', async () => {
  /**
   * ⛔ A ordem é a garantia inteira. Copiar primeiro e conferir depois troca um
   * backup ruim pelo banco bom — a única operação deste app que destrói dado de
   * cliente sem volta.
   */
  const raiz = raizDosTenants(dirTemp);
  const alvo = tenants[2];
  const caminhos = caminhosDoTenant(alvo, raiz);

  let db = abrirTenant(alvo);
  await db.executar("INSERT INTO contas (nome, tipo, data_saldo_inicial, criado_em, atualizado_em) VALUES ('INTOCADA', 'conta_corrente', '2026-01-01', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')");
  await fecharBanco(db);

  const ruim = path.join(caminhos.dirBackups, 'financas-20200101-000000.db');
  fs.writeFileSync(ruim, 'isto nao e um banco', 'utf8');

  assert.throws(() => restaurarTenant(dirTemp, alvo, ruim), /backup/i);

  db = abrirTenant(alvo);
  const ok = await verificarIntegridade(db);
  const achou = (await db.um("SELECT count(*) AS n FROM contas WHERE nome = 'INTOCADA'")).n;
  await fecharBanco(db);
  assert.equal(ok.ok, true, 'o banco vivo foi corrompido por um backup ruim');
  assert.equal(achou, 1, 'o banco vivo perdeu dado por causa de um backup ruim');

  fs.rmSync(ruim, { force: true });
});

test('RESTAURAR: backup de OUTRO assinante é recusado pelo caminho, não pelo conteúdo', async () => {
  /**
   * ⚠️ Dois bancos de assinante são indistinguíveis por conteúdo — mesmo schema,
   * e o `usuario_id = 1` de cada um. Nenhuma inspeção do arquivo separa os dois:
   * o que separa é ONDE ele está, e é por isso que a guarda é de caminho.
   */
  const raiz = raizDosTenants(dirTemp);
  const [a, , c] = tenants;
  const db = abrirTenant(c);
  let doOutro;
  try {
    doOutro = await criarBackup(db, caminhosDoTenant(c, raiz).dirBackups, { prefixo: 'financas' });
  } finally {
    await fecharBanco(db);
  }

  assert.throws(() => restaurarTenant(dirTemp, a, doOutro), /assinante/i);
});

test('RESTAURAR: a rotação por assinante conta só os arquivos DELE', () => {
  const raiz = raizDosTenants(dirTemp);
  for (const t of tenants) {
    const dir = caminhosDoTenant(t, raiz).dirBackups;
    for (const b of listarBackups(dir)) {
      assert.equal(path.resolve(path.dirname(b.caminho)), path.resolve(dir));
    }
  }
});
