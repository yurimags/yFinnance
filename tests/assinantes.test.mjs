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

test('o registro vive FORA da raiz dos tenants, e é um arquivo só', async () => {
  const dir = temp();
  const db = await registroMigrado();

  const caminho = assinantes.caminhoDoRegistro(dir);
  const raiz = raizDosTenants(dir);
  assert.equal(fs.existsSync(caminho), true);
  assert.ok(!caminho.startsWith(path.resolve(raiz) + path.sep), 'o registro caiu DENTRO da raiz dos tenants');
  assert.equal(path.dirname(path.resolve(caminho)), path.resolve(dir));

  await fecharBanco(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('caminhoDoRegistro FALHA FECHADO sem diretório de dados', () => {
  for (const vazio of [undefined, null, '', '  ']) {
    assert.throws(() => assinantes.caminhoDoRegistro(vazio), /diretório de dados/);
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
  const tabelas = db.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
  ).all().map((r) => r.name);
  assert.ok(tabelas.length > 5, 'sanidade: o banco do cliente tem de estar migrado de verdade');

  const proibidos = ['stripe', 'assinante', 'subscription', 'customer', 'invoice', 'webhook'];
  const achados = [];
  for (const t of tabelas) {
    for (const p of proibidos) {
      if (t.toLowerCase().includes(p)) achados.push(`tabela ${t}`);
    }
    for (const col of db.prepare(`PRAGMA table_info("${t}")`).all().map((x) => x.name)) {
      for (const p of proibidos) {
        if (col.toLowerCase().includes(p)) achados.push(`${t}.${col}`);
      }
    }
  }
  assert.deepEqual(achados, [], 'o banco financeiro do cliente ganhou vocabulário de cobrança');

  // E o inverso: `assinaturas` é do DOMÍNIO do usuário (Netflix, academia) e
  // tem de continuar existindo. Sem esta linha, o teste acima passaria também
  // num banco que perdeu a tabela por acidente.
  assert.ok(await tabelasDeUsuario(db).includes('assinaturas'), 'a tabela de assinaturas DO USUÁRIO sumiu');

  await fecharBanco(db);
  fs.rmSync(dirDados, { recursive: true, force: true });
});

test('o registro NÃO guarda dado de cartão — não há coluna para ele', async () => {
  const dir = temp();
  const db = await registroMigrado();
  const colunas = db.prepare('PRAGMA table_info(assinantes)').all().map((c) => c.name.toLowerCase());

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
  assert.throws(() => assinantes.criar(db, { email: 'ALICE@exemplo.com' }), (e) => e.status === 409);
  assert.equal(await assinantes.quantos(db), 2);

  await fecharBanco(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('o e-mail inválido é recusado antes de qualquer escrita', async () => {
  const dir = temp();
  const db = await registroMigrado();
  for (const ruim of ['', 'sem-arroba', 'a@b', '@b.com', 'a b@c.com', null]) {
    assert.throws(() => assinantes.criar(db, { email: ruim }), /e-mail/i);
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
    assert.throws(
      () => db.prepare('INSERT INTO assinantes (email, tenant, estado, criado_em, atualizado_em) VALUES (?,?,?,?,?)')
        .run(`x${Math.random()}@e.com`, ruim, 'pendente', 'i', 'i'),
      /CHECK|constraint/i,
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
  assert.equal(await assinantes.porTenant(db, a.tenant).estado, 'cancelada');

  // O `updated` velho chega atrasado.
  const r = await assinantes.definirEstado(db, a.tenant, 'ativa', {
    agora: maisDias(1), eventoEm: '2026-08-16T11:00:00.000Z',
  });
  assert.equal(r.ignorado, true);
  assert.equal(await assinantes.porTenant(db, a.tenant).estado, 'cancelada');
  assert.equal(assinantes.temAcesso(await assinantes.porTenant(db, a.tenant), { agora: maisDias(1) }), false);

  // Um evento NOVO passa normalmente.
  await assinantes.definirEstado(db, a.tenant, 'ativa', { agora: maisDias(2), eventoEm: '2026-08-18T00:00:00.000Z' });
  assert.equal(await assinantes.porTenant(db, a.tenant).estado, 'ativa');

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
  assert.equal(await assinantes.porTenant(db, a.tenant).stripe_customer_id, 'cus_teste_A');
  assert.equal(await assinantes.porCustomerStripe(db, 'cus_teste_A').tenant, a.tenant);

  // Uma transição posterior sem ids não apaga os que já existem.
  await assinantes.definirEstado(db, a.tenant, 'inadimplente', { agora: maisDias(1) });
  assert.equal(await assinantes.porTenant(db, a.tenant).stripe_customer_id, 'cus_teste_A');

  // O mesmo customer não pode pertencer a dois assinantes.
  assert.throws(
    () => assinantes.definirEstado(db, b.tenant, 'ativa', { agora: T0, stripe: { customerId: 'cus_teste_A' } }),
    /UNIQUE|constraint/i,
  );

  await fecharBanco(db);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('estado desconhecido é recusado pelo código E pelo banco', async () => {
  const dir = temp();
  const db = await registroMigrado();
  const a = await assinantes.criar(db, { email: 'alice@exemplo.com' });

  assert.throws(() => assinantes.definirEstado(db, a.tenant, 'trialing', { agora: T0 }), /estado desconhecido/);
  assert.throws(() => assinantes.criar(db, { email: 'c@e.com', estado: 'active' }), /estado desconhecido/);
  assert.throws(
    () => db.prepare('UPDATE assinantes SET estado = ? WHERE tenant = ?').run('active', a.tenant),
    /CHECK|constraint/i,
  );
  assert.throws(() => assinantes.definirEstado(db, 'tenant-que-nao-existe', 'ativa', { agora: T0 }), (e) => e.status === 404);

  await fecharBanco(db);
  fs.rmSync(dir, { recursive: true, force: true });
});
