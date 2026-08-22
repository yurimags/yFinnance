/**
 * Portão B.3 — o registro de assinantes, e a separação que ele existe para manter.
 *
 * ⛔ O caso mais importante deste arquivo é `o banco do CLIENTE não conhece o
 * Stripe`. Ele não mede o registro: mede a AUSÊNCIA dele do outro lado, que é
 * a regra 11 do README e o item 3 do ADR-0041 §4.
 *
 * A razão de ser um portão, e não uma convenção, é que a violação seria
 * confortável. Pôr `stripe_customer_id` numa coluna de `usuarios` resolveria um
 * `JOIN` a menos e não daria erro nenhum — daria backup do cliente com o id do
 * Stripe dentro, exportação JSON com ele, e a mensalidade a um passo de virar
 * linha no extrato dele. Dinheiro na conta errada não estoura; vira relatório.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepararBanco } from '../src/app.mjs';
import { fechar } from '../src/core/banco.mjs';
import { tabelasDeUsuario } from '../src/core/banco.mjs';
import { caminhosDoTenant, raizDosTenants, FORMA_TENANT } from '../src/core/tenant.mjs';
import { SCHEMA_REGISTRO } from '../src/core/esquemas.mjs';
import { schemaDoTenant } from '../src/core/banco.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import {
  prepararDeTeste, fecharBanco, registroMigrado,
} from './ajuda.mjs';

function temp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'financas-asn-'));
}

/** Um instante fixo. `agora` é sempre parâmetro (ADR-0014). */
const T0 = new Date('2026-08-16T12:00:00.000Z');
const maisDias = (d) => new Date(T0.getTime() + d * 86_400_000);

// ---------------------------------------------------------------------------
// Onde ele vive
// ---------------------------------------------------------------------------

/**
 * ⛔ O QUE ESTES DOIS CASOS AFIRMAVAM, e como isso se diz em Postgres.
 *
 * Antes: "o registro é um ARQUIVO, e ele vive FORA da raiz onde ficam os
 * arquivos dos assinantes". A separação era de diretório, e `caminhoDoRegistro`
 * era quem a garantia — falhando fechado sem diretório de dados.
 *
 * Agora não há arquivo nenhum. A separação virou de SCHEMA: o registro mora em
 * `registro`, nome fixo e único por banco, e o assinante mora em
 * `tenant_<slug>`. O que continua sendo verdade — e é o que importa — é que
 * nenhum dos dois pode ser o outro: um registro com nome de tenant seria
 * varrido pela limpeza de schemas de teste, e um tenant chamado `registro`
 * atropelaria a plataforma.
 */
test('o registro vive num SCHEMA próprio, que não tem forma de assinante', async () => {
  assert.equal(SCHEMA_REGISTRO, 'registro');
  assert.ok(!SCHEMA_REGISTRO.startsWith('tenant_'), 'o registro caiu no espaço de nomes dos assinantes');

  // E o inverso: todo assinante nasce com prefixo, então nenhum pode colidir
  // com o registro por acidente.
  assert.ok(schemaDoTenant('cliente-um').startsWith('tenant_'));
  assert.notEqual(schemaDoTenant('registro'), SCHEMA_REGISTRO);
});

test('abrirRegistro aponta para o schema do registro, e não para um tenant', async () => {
  const reg = await assinantes.abrirRegistro();
  try {
    assert.equal(reg.schema, SCHEMA_REGISTRO);
  } finally {
    await fecharBanco(reg);
  }
});

// ---------------------------------------------------------------------------
// ⛔ A separação
// ---------------------------------------------------------------------------

test('o banco do CLIENTE não conhece o Stripe — nenhuma tabela, nenhuma coluna', async () => {
  const dirDados = temp();
  const raiz = raizDosTenants(dirDados);
  const c = caminhosDoTenant('cliente-um', raiz);
  const { db } = await prepararDeTeste();

  // Derivado do banco, e não de uma lista escrita à mão: uma lista curada mede
  // o que quem a escreveu lembrou de olhar, e envelhece na próxima migration.
  const tabelas = (await db.todos(
    `select table_name from information_schema.tables
      where table_schema = current_schema() and table_type = 'BASE TABLE'
      order by table_name`,
  )).map((r) => r.table_name);
  assert.ok(tabelas.length > 5, 'sanidade: o banco do cliente tem de estar migrado de verdade');

  const proibidos = ['stripe', 'assinante', 'subscription', 'customer', 'invoice', 'webhook'];
  const achados = [];
  for (const t of tabelas) {
    for (const p of proibidos) {
      if (t.toLowerCase().includes(p)) achados.push(`tabela ${t}`);
    }
    const colunas = (await db.todos(
      `select column_name from information_schema.columns
        where table_schema = current_schema() and table_name = $1`,
      [t],
    )).map((x) => x.column_name);
    for (const col of colunas) {
      for (const p of proibidos) {
        if (col.toLowerCase().includes(p)) achados.push(`${t}.${col}`);
      }
    }
  }
  assert.deepEqual(achados, [], 'o banco financeiro do cliente ganhou vocabulário de cobrança');

  // E o inverso: `assinaturas` é do DOMÍNIO do usuário (Netflix, academia) e
  // tem de continuar existindo. Sem esta linha, o teste acima passaria também
  // num banco que perdeu a tabela por acidente.
  assert.ok((await tabelasDeUsuario(db)).includes('assinaturas'), 'a tabela de assinaturas DO USUÁRIO sumiu');

  await fecharBanco(db);
  fs.rmSync(dirDados, { recursive: true, force: true });
});

test('o registro NÃO guarda dado de cartão — não há coluna para ele', async () => {
  const dir = temp();
  const db = await registroMigrado();
  const colunas = (await db.todos(
    `select column_name from information_schema.columns
      where table_schema = current_schema() and table_name = 'assinantes'`,
  )).map((c) => c.column_name.toLowerCase());

  for (const proibida of ['cartao', 'card', 'cvv', 'numero', 'validade', 'pan', 'senha', 'token']) {
    assert.ok(!colunas.some((c) => c.includes(proibida)), `o registro tem coluna com "${proibida}"`);
  }
  await fecharBanco(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Criação
// ---------------------------------------------------------------------------

test('criar sorteia o tenant, normaliza o e-mail e recusa o duplicado', async () => {
  const dir = temp();
  const db = await registroMigrado();

  const a = await assinantes.criar(db, { email: '  Alice@Exemplo.COM ' });
  assert.equal(a.email, 'alice@exemplo.com');
  assert.match(a.tenant, FORMA_TENANT);
  assert.equal(a.estado, 'pendente');
  assert.equal(a.stripe_customer_id, null);
  assert.equal(a.graca_ate, null);

  const b = await assinantes.criar(db, { email: 'bruno@exemplo.com' });
  assert.notEqual(a.tenant, b.tenant, 'dois assinantes não podem dividir tenant');

  // Mesmo e-mail em outra caixa é o MESMO assinante, e é recusado. Aceitar
  // criaria um segundo tenant, um segundo banco, e o dinheiro num deles só.
  await assert.rejects(() => assinantes.criar(db, { email: 'ALICE@exemplo.com' }), (e) => e.status === 409);
  assert.equal(await assinantes.quantos(db), 2);

  await fecharBanco(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('o e-mail inválido é recusado antes de qualquer escrita', async () => {
  const dir = temp();
  const db = await registroMigrado();
  for (const ruim of ['', 'sem-arroba', 'a@b', '@b.com', 'a b@c.com', null]) {
    await assert.rejects(() => assinantes.criar(db, { email: ruim }), /e-mail/i);
  }
  assert.equal(await assinantes.quantos(db), 0);
  await fecharBanco(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('o BANCO recusa tenant fora da forma, mesmo se o código deixar passar', async () => {
  const dir = temp();
  const db = await registroMigrado();
  // Escrita crua, contornando `validarTenant` de propósito: a constraint é a
  // última linha de defesa, e uma constraint que confia no código acima não é
  // constraint.
  for (const ruim of ['../fora', 'Alice', 'ab', 'a'.repeat(64), 'a b']) {
    // ⛔ Pela porta do BANCO, não pela do domínio: o que se mede aqui é o
    // CHECK da coluna, e ele é a última cinta — a que sobra se `criar` for
    // afrouxado. `assert.rejects`, porque `executar` é async.
    await assert.rejects(
      () => db.executar(
        `insert into assinantes (email, tenant, estado, criado_em, atualizado_em)
         values ($1, $2, $3, $4, $5)`,
        [`x${Math.random()}@e.com`, ruim, 'pendente', 'i', 'i'],
      ),
      /check|constraint|slug/i,
      `o banco aceitou tenant ${JSON.stringify(ruim)}`,
    );
  }
  await fecharBanco(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Estado e entitlement
// ---------------------------------------------------------------------------

test('temAcesso FALHA FECHADO: ausente, desconhecido, pendente e cancelada não passam', () => {
  assert.equal(assinantes.temAcesso(null), false);
  assert.equal(assinantes.temAcesso(undefined), false);
  assert.equal(assinantes.temAcesso('ativa'), false, 'string não é assinante');
  assert.equal(assinantes.temAcesso({}), false);
  assert.equal(assinantes.temAcesso({ estado: 'sei-la' }), false);
  assert.equal(assinantes.temAcesso({ estado: 'ATIVA' }), false, 'a comparação não normaliza caixa');
  assert.equal(assinantes.temAcesso({ estado: 'pendente' }), false);
  assert.equal(assinantes.temAcesso({ estado: 'ativa' }), true);
});

test('inadimplente tem exatamente os 3 dias de graça do ADR-0041 §5', async () => {
  const dir = temp();
  const db = await registroMigrado();
  const a = await assinantes.criar(db, { email: 'alice@exemplo.com' });

  await assinantes.definirEstado(db, a.tenant, 'ativa', { agora: T0 });
  assert.equal(assinantes.temAcesso(await assinantes.porTenant(db, a.tenant), { agora: T0 }), true);

  const inad = await assinantes.definirEstado(db, a.tenant, 'inadimplente', { agora: T0 });
  assert.equal(inad.estado, 'inadimplente');
  assert.equal(inad.graca_ate, maisDias(assinantes.GRACA_DIAS).toISOString());

  // Dentro da graça: passa. No instante do vencimento e depois: não.
  assert.equal(assinantes.temAcesso(inad, { agora: T0 }), true);
  assert.equal(assinantes.temAcesso(inad, { agora: maisDias(2.99) }), true);
  assert.equal(assinantes.temAcesso(inad, { agora: maisDias(3) }), false, 'a graça é exclusiva no fim');
  assert.equal(assinantes.temAcesso(inad, { agora: maisDias(4) }), false);

  await fecharBanco(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * A graça não se renova a cada evento repetido.
 *
 * O Stripe REENVIA. Se `definirEstado` recalculasse a data em toda chamada,
 * três reenvios de `payment_failed` dariam nove dias de graça a quem não pagou
 * — e o reenvio é o comportamento normal do fornecedor, não uma anomalia.
 */
test('reaplicar inadimplente NÃO estende a graça', async () => {
  const dir = temp();
  const db = await registroMigrado();
  const a = await assinantes.criar(db, { email: 'alice@exemplo.com' });

  const um = await assinantes.definirEstado(db, a.tenant, 'inadimplente', { agora: T0 });
  const dois = await assinantes.definirEstado(db, a.tenant, 'inadimplente', { agora: maisDias(2) });
  assert.equal(dois.graca_ate, um.graca_ate, 'o reenvio esticou a graça');
  assert.equal(assinantes.temAcesso(dois, { agora: maisDias(3.5) }), false);

  await fecharBanco(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('voltar a ativa LIMPA a graça — ela não fica de tocaia para a próxima falha', async () => {
  const dir = temp();
  const db = await registroMigrado();
  const a = await assinantes.criar(db, { email: 'alice@exemplo.com' });

  await assinantes.definirEstado(db, a.tenant, 'inadimplente', { agora: T0 });
  const ativa = await assinantes.definirEstado(db, a.tenant, 'ativa', { agora: maisDias(1) });
  assert.equal(ativa.graca_ate, null);

  // Nova falha, muito depois: a graça é contada de agora, não da antiga.
  const denovo = await assinantes.definirEstado(db, a.tenant, 'inadimplente', { agora: maisDias(30) });
  assert.equal(denovo.graca_ate, maisDias(33).toISOString());

  await fecharBanco(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('cancelada: sem acesso, com 90 dias de retenção', async () => {
  const dir = temp();
  const db = await registroMigrado();
  const a = await assinantes.criar(db, { email: 'alice@exemplo.com' });

  await assinantes.definirEstado(db, a.tenant, 'ativa', { agora: T0 });
  const canc = await assinantes.definirEstado(db, a.tenant, 'cancelada', { agora: T0 });

  assert.equal(canc.retencao_ate, maisDias(assinantes.RETENCAO_DIAS).toISOString());
  assert.equal(assinantes.temAcesso(canc, { agora: T0 }), false, 'cancelada não dá acesso');
  assert.equal(assinantes.temAcesso(canc, { agora: maisDias(1) }), false);

  // Reter para exportar é obrigação, não permissão de uso: o dado fica, o
  // acesso não. E só depois dos 90 dias o diretório pode ser apagado.
  assert.equal(assinantes.retencaoVencida(canc, { agora: maisDias(89) }), false);
  assert.equal(assinantes.retencaoVencida(canc, { agora: maisDias(90) }), true);
  assert.equal(assinantes.retencaoVencida({ estado: 'ativa' }, { agora: maisDias(999) }), false);

  await fecharBanco(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * ⛔ Fora de ordem é o CASO NORMAL, não a anomalia.
 *
 * O Stripe não garante ordem de entrega. Um `subscription.updated` antigo
 * chegando depois de um `deleted` reabriria o acesso de quem cancelou — e o
 * sintoma seria "cliente cancelou e continua entrando", que ninguém reclama.
 */
test('evento mais VELHO que o último aplicado é ignorado — não ressuscita assinatura', async () => {
  const dir = temp();
  const db = await registroMigrado();
  const a = await assinantes.criar(db, { email: 'alice@exemplo.com' });

  await assinantes.definirEstado(db, a.tenant, 'cancelada', { agora: T0, eventoEm: '2026-08-16T12:00:00.000Z' });
  assert.equal((await assinantes.porTenant(db, a.tenant)).estado, 'cancelada');

  // O `updated` velho chega atrasado.
  const r = await assinantes.definirEstado(db, a.tenant, 'ativa', {
    agora: maisDias(1), eventoEm: '2026-08-16T11:00:00.000Z',
  });
  assert.equal(r.ignorado, true);
  assert.equal((await assinantes.porTenant(db, a.tenant)).estado, 'cancelada');
  assert.equal(assinantes.temAcesso(await assinantes.porTenant(db, a.tenant), { agora: maisDias(1) }), false);

  // Um evento NOVO passa normalmente.
  await assinantes.definirEstado(db, a.tenant, 'ativa', { agora: maisDias(2), eventoEm: '2026-08-18T00:00:00.000Z' });
  assert.equal((await assinantes.porTenant(db, a.tenant)).estado, 'ativa');

  await fecharBanco(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('os ids do Stripe são gravados, únicos, e nunca sobrescritos por nulo', async () => {
  const dir = temp();
  const db = await registroMigrado();
  const a = await assinantes.criar(db, { email: 'alice@exemplo.com' });
  const b = await assinantes.criar(db, { email: 'bruno@exemplo.com' });

  await assinantes.definirEstado(db, a.tenant, 'ativa', {
    agora: T0, stripe: { customerId: 'cus_teste_A', subscriptionId: 'sub_teste_A' },
  });
  assert.equal((await assinantes.porTenant(db, a.tenant)).stripe_customer_id, 'cus_teste_A');
  assert.equal((await assinantes.porCustomerStripe(db, 'cus_teste_A')).tenant, a.tenant);

  // Uma transição posterior sem ids não apaga os que já existem.
  await assinantes.definirEstado(db, a.tenant, 'inadimplente', { agora: maisDias(1) });
  assert.equal((await assinantes.porTenant(db, a.tenant)).stripe_customer_id, 'cus_teste_A');

  // O mesmo customer não pode pertencer a dois assinantes.
  await assert.rejects(() => assinantes.definirEstado(db, b.tenant, 'ativa', { agora: T0, stripe: { customerId: 'cus_teste_A' } }),
    /UNIQUE|constraint/i,
  );

  await fecharBanco(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('estado desconhecido é recusado pelo código E pelo banco', async () => {
  const dir = temp();
  const db = await registroMigrado();
  const a = await assinantes.criar(db, { email: 'alice@exemplo.com' });

  await assert.rejects(() => assinantes.definirEstado(db, a.tenant, 'trialing', { agora: T0 }), /estado desconhecido/);
  await assert.rejects(() => assinantes.criar(db, { email: 'c@e.com', estado: 'active' }), /estado desconhecido/);
  await assert.rejects(
    async () => await db.executar('UPDATE assinantes SET estado = $1 WHERE tenant = $2', ['active', a.tenant]),
    /CHECK|constraint/i,
  );
  await assert.rejects(() => assinantes.definirEstado(db, 'tenant-que-nao-existe', 'ativa', { agora: T0 }), (e) => e.status === 404);

  await fecharBanco(db);
  fs.rmSync(dir, { recursive: true, force: true });
});
