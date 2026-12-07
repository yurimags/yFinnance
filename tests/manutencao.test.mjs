/**
 * Portão da OPERAÇÃO com N clientes dentro (Fase D, §5.1 e §5.2).
 *
 * ⛔ O risco que este arquivo mede é o maior que o app tem hoje, e ele não é
 * "a migration está errada": é **metade dos clientes numa versão de schema e
 * metade noutra**. Até a Fase D, o banco de cada assinante era migrado *quando
 * ele aparecia* — na primeira requisição de cada um, uma por vez, sem ninguém
 * saber quantos faltavam nem qual falhou.
 *
 * Os três casos que dão o nome ao arquivo:
 *
 *   1. **falha num tenant não aborta os outros**, e o relatório NOMEIA quem
 *      falhou. Abortar deixaria a frota partida ao meio, que é a pior de todas
 *      as saídas — pior que não ter migrado ninguém;
 *   2. **lista vazia NÃO é sucesso.** Em produção, a causa esmagadoramente mais
 *      provável de não haver assinante nenhum é `DATABASE_URL` apontando para o
 *      banco errado, e um "tudo certo" ali é a mensagem exatamente ao contrário
 *      do que se precisa ouvir;
 *   3. **o backup pré-migração de um assinante é DELE**, e o arquivo diz de
 *      quem é.
 *
 * ⚠️ São TRÊS tenants, e o quebrado é o do MEIO. Com dois, "não abortou" e
 * "falhou no último" são indistinguíveis.
 *
 * ## ⛔ A FROTA DESTE ARQUIVO É INJETADA, e sem isso ele não tem como passar
 *
 * Na era do SQLite, "a frota" era o que estivesse em `dirTemp/tenants` — e cada
 * suíte tinha o seu `dirTemp`. O isolamento vinha de graça.
 *
 * Em Postgres o banco de desenvolvimento é UM só, compartilhado por todas as
 * suítes. `migrarTenants()` sem parâmetro varre **todo** schema `tenant_%` do
 * banco: este arquivo tentaria migrar os schemas temporários de qualquer outra
 * suíte rodando ao mesmo tempo, e o caso da "lista vazia" nunca veria uma lista
 * vazia. Por isso o registro e a lista de tenants vão por parâmetro, e por isso
 * o `after` derruba tudo o que o `before` fez nascer — os tenants aqui são
 * SORTEADOS, com forma de assinante real, e `npm run banco:limpar-testes` não
 * os pega pela marca.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { migrarTenants, restaurarTenant } from '../src/manutencao.mjs';
import { provisionarAssinante } from '../src/provisionar.mjs';
import { DIR_MIGRATIONS } from '../src/app.mjs';
import { abrir, fechar, verificarIntegridade } from '../src/core/banco.mjs';
import { dropSchema, schemaExiste } from '../src/core/esquemas.mjs';
import { excluirAssinante } from '../src/core/exclusao.mjs';
import { porTenant } from '../src/core/assinantes.mjs';
import { abrirBackup } from '../src/core/chaves-dados.mjs';
import { criarBackup, listarBackups } from '../src/core/backup.mjs';
import { tempDir, fecharBanco, registroMigrado } from './ajuda.mjs';

const SENHA = 'uma senha bem longa 123';

let dirTemp;
let dirMig; // as migrations REAIS, mais as que os casos acrescentam
let registro; // ⛔ TEMPORÁRIO. Ver o cabeçalho: o registro global é de todos.
let tenants; // [três slugs sorteados] — ordenados, para o `deepEqual` não medir ordem

/** O diretório de backups DESTE tenant. Convenção do operador, não do app. */
const backupsDe = (tenant) => path.join(dirTemp, 'backups', tenant);

before(async () => {
  dirTemp = tempDir('financas-manut-');
  /**
   * ⛔ O diretório temporário TEM DE SE CHAMAR `tenant`, e isso não é estilo.
   *
   * `_migrations.alvo` guarda o NOME DO CONJUNTO — o último trecho do caminho —
   * e o executor recusa migrar um schema com um conjunto de nome diferente do
   * que o produziu. É a guarda que impede aplicar o schema de assinante sobre o
   * do registro, e ela é maior que este teste: a cópia aqui é do conjunto
   * `tenant`, então ela se chama `tenant`.
   */
  dirMig = path.join(tempDir('financas-mig-'), 'tenant');
  fs.mkdirSync(dirMig, { recursive: true });
  for (const nome of fs.readdirSync(DIR_MIGRATIONS).filter((n) => n.endsWith('.sql'))) {
    fs.copyFileSync(path.join(DIR_MIGRATIONS, nome), path.join(dirMig, nome));
  }

  registro = await registroMigrado();
  const criados = [];
  for (const email of ['alice@exemplo.com', 'bruno@exemplo.com', 'carla@exemplo.com']) {
    const r = await provisionarAssinante({ email, senha: SENHA, nome: 'Dono', registro });
    criados.push(r.assinante.tenant);
  }
  tenants = criados.sort();
  assert.equal(tenants.length, 3);
});

after(async () => {
  // ⛔ Primeiro os schemas, depois o registro. Os três nasceram com forma de
  // assinante REAL — sem esta linha eles ficam no banco de desenvolvimento para
  // sempre, e nenhuma limpeza por marca os alcança.
  for (const t of tenants ?? []) {
    try { await dropSchema(t); } catch { /* já derrubado pelo caso */ }
  }
  await fecharBanco(registro);
  for (const d of [dirTemp, path.dirname(dirMig)]) fs.rmSync(d, { recursive: true, force: true });
});

/** A frota deste arquivo, e só ela. Todo caso passa isto. */
const frota = (extra = {}) => ({
  dirMigrations: dirMig, silencioso: true, registro, tenants, ...extra,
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

const abrirTenant = (tenant) => abrir(`tenant_${tenant}`);

/**
 * ⛔ Era `sqlite_master`, e vira `information_schema` — **sempre** limitado a
 * `current_schema()`.
 *
 * Sem esse limite a pergunta muda de sentido: `information_schema.tables` sem
 * filtro enxerga o banco INTEIRO, e "o tenant do meio tem a tabela nova"
 * ficaria verde porque o tenant do lado a tem. É a armadilha desta fase.
 */
async function temTabela(tenant, tabela) {
  const db = abrirTenant(tenant);
  try {
    const r = await db.um(
      `select count(*)::int as n from information_schema.tables
        where table_schema = current_schema() and table_name = $1`,
      [tabela],
    );
    return r.n === 1;
  } finally {
    await fechar(db);
  }
}

// ---------------------------------------------------------------------------
// 1. A migração da frota
// ---------------------------------------------------------------------------

test('FROTA: a migration nova é aplicada em TODOS os assinantes, e o relatório nomeia cada um', async () => {
  const nova = acrescentarMigration('fase-d-um', 'create table teste_frota_um (id bigint primary key);\n');

  const r = await migrarTenants(frota({ dirBackups: path.join(dirTemp, 'frota-um') }));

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
  const r = await migrarTenants(frota());
  assert.equal(r.ok, true);
  assert.equal(r.falharam, 0);
  for (const linha of r.tenants) assert.deepEqual(linha.aplicadas, []);
});

/**
 * ⛔ Era "o backup nasce no DIRETÓRIO daquele assinante", e a garantia mudou de
 * lugar — para melhor.
 *
 * Em SQLite, dois bancos de assinante eram indistinguíveis por conteúdo (mesmo
 * schema, mesmo `usuario_id = 1`), e a ÚNICA coisa que dizia de quem era um
 * backup era a pasta em que ele estava. Mover o arquivo enganava a guarda.
 *
 * O dump lógico diz de quem ele é, na PRIMEIRA LINHA:
 * `-- yFinnance — dump lógico de tenant_<slug>`. É a mesma garantia que
 * `restaurarTenant` passou a exigir, e é estritamente mais forte: um arquivo
 * movido continua sabendo a quem pertence.
 */
test('FROTA: o backup PRÉ-MIGRAÇÃO de cada assinante diz de QUEM ele é', async () => {
  acrescentarMigration('fase-d-dois', 'create table teste_frota_dois (id bigint primary key);\n');
  const dirBackups = path.join(dirTemp, 'frota-dois');

  const r = await migrarTenants(frota({ dirBackups }));
  assert.equal(r.ok, true, JSON.stringify(r.tenants, null, 2));

  for (const linha of r.tenants) {
    assert.ok(linha.backup, `${linha.tenant} migrou um schema com histórico e NÃO gerou backup`);
    assert.ok(fs.existsSync(linha.backup));
    const texto = fs.readFileSync(linha.backup, 'utf8');
    if (texto.startsWith('{')) {
      assert.equal(JSON.parse(abrirBackup(texto, 'tenant_' + linha.tenant)).schema, 'tenant_' + linha.tenant);
    } else {
      assert.match(texto.split('\n')[0], new RegExp('dump lógico de tenant_' + linha.tenant + '$'));
    }
  }

  // …e o recíproco: os N backups são N ARQUIVOS distintos. Nascem no mesmo
  // segundo, da mesma migration e no mesmo diretório — o desempate por sufixo
  // de `criarBackup` é o que impede um de sobrescrever o outro.
  const caminhos = r.tenants.map((t) => path.resolve(t.backup));
  assert.equal(new Set(caminhos).size, 3, 'dois assinantes escreveram no MESMO arquivo de backup');
});

test('FROTA: um schema QUEBRADO no meio não impede os outros, e o relatório diz qual falhou', async () => {
  /**
   * ⛔ O caso que dá nome ao arquivo. O quebrado é o do MEIO — com ele no fim,
   * "não abortou" e "falhou por último" seriam a mesma medição.
   *
   * ⚠️ Como se quebra UM assinante em Postgres, sem tocar nos outros: não dá
   * para corromper bytes de arquivo, porque não há arquivo. O que quebra a
   * migração de um schema só é o **histórico divergente** — uma linha de
   * `_migrations` com checksum que não bate com o arquivo. `planejar` recusa, e
   * recusa exatamente pelo motivo pelo qual a imutabilidade existe (restrição
   * 7). É reversível: some com o `delete` do `finally`.
   */
  const quebrado = tenants[1];
  const db = abrirTenant(quebrado);
  let checksumReal;
  try {
    checksumReal = (await db.um('select checksum from _migrations where nome = $1', ['001-inicial.sql'])).checksum;
    await db.executar('update _migrations set checksum = $1 where nome = $2',
      ['checksum-que-nao-bate-com-arquivo-nenhum', '001-inicial.sql']);
  } finally {
    await fechar(db);
  }

  try {
    const nova = acrescentarMigration('fase-d-tres', 'create table teste_frota_tres (id bigint primary key);\n');
    const r = await migrarTenants(frota({ dirBackups: path.join(dirTemp, 'frota-tres') }));

    assert.equal(r.ok, false, 'a frota com um schema quebrado NÃO pode se declarar verde');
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
    // Desfaz o sabotamento: o assinante volta ao histórico verdadeiro.
    const conserto = abrirTenant(quebrado);
    try {
      await conserto.executar('update _migrations set checksum = $1 where nome = $2',
        [checksumReal, '001-inicial.sql']);
    } finally {
      await fechar(conserto);
    }
  }
});

test('FROTA: lista VAZIA não diz "tudo certo" — falha fechado', async () => {
  /**
   * ⛔ Em produção, a causa esmagadoramente mais provável de não haver schema de
   * assinante nenhum é `DATABASE_URL` apontando para o banco errado. Responder
   * `ok: true` ali é dizer "migrei todos os zero clientes", que é verdade e é a
   * mensagem exatamente ao contrário do que se precisa ouvir.
   *
   * ⚠️ E a lista vem INJETADA vazia, não descoberta vazia — de propósito. A
   * injeção do Q.1 não pode afrouxar esta regra: uma frota vazia é suspeita
   * venha de onde vier. Enquanto a lista era descoberta, este caso dependia de
   * o banco de desenvolvimento não ter assinante nenhum no instante da rodada,
   * o que nunca foi verdade com outra suíte no ar.
   */
  const r = await migrarTenants({
    dirMigrations: DIR_MIGRATIONS, silencioso: true, registro, tenants: [],
  });
  assert.equal(r.total, 0);
  assert.equal(r.vazio, true);
  assert.equal(r.ok, false, 'lista vazia se declarou sucesso');
  assert.match(r.motivo ?? '', /nenhum schema de assinante/i);
});

test('FROTA: o REGISTRO de assinantes também é migrado, e aparece separado no relatório', async () => {
  // Ele não é um tenant e tem sequência própria de migrations. Sem esta linha,
  // "migrei a frota" deixaria de fora justamente o schema que diz quem é a frota.
  const r = await migrarTenants(frota());
  assert.ok(r.registro, 'o registro não foi migrado nem reportado');
  assert.equal(r.registro.erro, null);
  assert.ok(Array.isArray(r.registro.aplicadas));
  // ⛔ E é o registro INJETADO, não o global. Migrar o `registro` do banco
  // compartilhado a partir de uma suíte é tocar o estado de todo mundo.
  assert.equal(r.registro.schema, registro.schema);
});

// ---------------------------------------------------------------------------
// 2. Restauração
// ---------------------------------------------------------------------------

const inserirConta = (db, nome) => db.executar(
  `insert into contas (nome, tipo, data_saldo_inicial, criado_em, atualizado_em)
   values ($1, 'conta_corrente', '2026-01-01', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
  [nome],
);

test('RESTAURAR: o schema volta ao conteúdo do backup, e o estado atual é guardado antes', async () => {
  const alvo = tenants[0];
  const dirBackups = backupsDe(alvo);

  // Estado A: uma conta chamada ANTES.
  let db = abrirTenant(alvo);
  await inserirConta(db, 'ANTES');
  const backup = await criarBackup(db, dirBackups, { prefixo: 'financas' });
  // Estado B: outra conta, que a restauração tem de desfazer.
  await inserirConta(db, 'DEPOIS');
  await fechar(db);

  const r = await restaurarTenant(alvo, backup, { dirBackups });
  assert.equal(r.tenant, alvo);
  assert.ok(r.seguranca, 'a restauração jogou fora o estado atual sem guardar cópia');
  assert.ok(fs.existsSync(r.seguranca));

  db = abrirTenant(alvo);
  const nomes = (await db.todos('select nome from contas order by nome')).map((l) => l.nome);
  await fechar(db);
  assert.ok(nomes.includes('ANTES'));
  assert.ok(!nomes.includes('DEPOIS'), 'a restauração não desfez o estado posterior ao backup');
});

test('RESTAURAR: backup CORROMPIDO é recusado ANTES de encostar no schema vivo', async () => {
  /**
   * ⛔ A ordem é a garantia inteira. Aplicar primeiro e conferir depois troca um
   * backup ruim pelo schema bom — a única operação deste app que destrói dado de
   * cliente sem volta.
   */
  const alvo = tenants[2];
  const dirBackups = backupsDe(alvo);

  let db = abrirTenant(alvo);
  await inserirConta(db, 'INTOCADA');
  await fechar(db);

  fs.mkdirSync(dirBackups, { recursive: true });
  const ruim = path.join(dirBackups, 'financas-20200101-000000.sql');
  fs.writeFileSync(ruim, 'isto nao e um dump logico', 'utf8');

  await assert.rejects(() => restaurarTenant(alvo, ruim, { dirBackups }), /backup|dump/i);

  db = abrirTenant(alvo);
  const ok = await verificarIntegridade(db);
  const achou = (await db.um("select count(*)::int as n from contas where nome = 'INTOCADA'")).n;
  await fechar(db);
  assert.equal(ok.ok, true, 'o schema vivo foi corrompido por um backup ruim');
  assert.equal(achou, 1, 'o schema vivo perdeu dado por causa de um backup ruim');

  fs.rmSync(ruim, { force: true });
});

test('RESTAURAR: backup de OUTRO assinante é recusado pelo CONTEÚDO, não pelo caminho', async () => {
  /**
   * ⛔ Aqui a garantia ficou mais forte com o Postgres, e vale registrar.
   *
   * Em SQLite, dois bancos de assinante eram indistinguíveis por dentro, e a
   * única separação possível era a pasta. Mover o arquivo de lugar enganava a
   * guarda inteira.
   *
   * O dump lógico se identifica na primeira linha, e `restaurarTenant` compara
   * essa linha com o alvo. Por isso este caso põe o backup de C **dentro do
   * diretório de A**: pelo caminho, ele passaria. Pelo conteúdo, não passa.
   */
  const [a, , c] = tenants;
  const dirDeA = backupsDe(a);
  const db = abrirTenant(c);
  let doOutro;
  try {
    doOutro = await criarBackup(db, dirDeA, { prefixo: 'de-outro' });
  } finally {
    await fechar(db);
  }

  await assert.rejects(() => restaurarTenant(a, doOutro, { dirBackups: dirDeA }), /assinante|tenant/i);
});

test('RESTAURAR: um backup lógico anterior à exclusão não recria o assinante', async (t) => {
  const { assinante: { tenant } } = await provisionarAssinante({
    email: 'restauracao-apos-exclusao@example.test', senha: SENHA, nome: 'Titular sintético', registro,
  });
  t.after(async () => {
    if (await schemaExiste(tenant)) await dropSchema(tenant);
  });

  const db = abrirTenant(tenant);
  const dirBackups = backupsDe(tenant);
  let backup;
  try {
    await inserirConta(db, 'Conta antes da exclusão');
    backup = await criarBackup(db, dirBackups, { prefixo: 'financas' });
  } finally {
    await fechar(db);
  }

  await excluirAssinante(tenant, { forcar: true, registro });
  await assert.rejects(() => restaurarTenant(tenant, backup, { dirBackups }), /schema .* não existe/i);
  assert.equal(await schemaExiste(tenant), false);
  assert.equal(await porTenant(registro, tenant), null);
  assert.ok(fs.existsSync(backup));
});

test('RESTAURAR: a rotação por assinante conta só os arquivos DELE', () => {
  // O diretório por assinante é convenção do OPERADOR — o app não a impõe mais,
  // porque não há volume. O que este caso guarda é que ela continua funcionando:
  // um `listarBackups` apontado ao diretório de um não enxerga o de outro.
  for (const t of tenants) {
    const dir = backupsDe(t);
    for (const b of listarBackups(dir)) {
      assert.equal(path.resolve(path.dirname(b.caminho)), path.resolve(dir));
    }
  }
});
