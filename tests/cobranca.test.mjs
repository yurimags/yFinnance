/**
 * Portão da idempotência e do entitlement derivado (Fase C, §5.4 e §5.5).
 *
 * ⛔ O tema deste arquivo é a armadilha 11 do prompt: **o fornecedor REENVIA, e
 * reenviar é o caso normal.** Todo caso aqui pergunta a mesma coisa de um jeito
 * diferente: e se este exato evento chegar de novo, duas vezes, fora de ordem?
 *
 * O que ele NÃO prova, e é preciso dizer: que o Stripe de verdade manda estes
 * corpos. As fixtures são sintéticas, escritas a partir da documentação. O que
 * elas provam é o comportamento DESTE lado — e é esse o lado que podemos
 * quebrar sozinhos.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fechar } from '../src/core/banco.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import { aplicarEvento, eventoProcessado, comClienteStripeBloqueado } from '../src/cobranca.mjs';
import pg from 'pg';
import { abrir as abrirHandle } from '../src/core/banco.mjs';
import { registroMigrado, fecharBanco } from './ajuda.mjs';

const T0 = new Date('2026-08-17T12:00:00.000Z');
const maisDias = (d) => new Date(T0.getTime() + d * 86_400_000);
const emSegundos = (d) => Math.floor(d.getTime() / 1000);

async function abrir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-cob-'));
  const db = await registroMigrado();
  return { dir, db, fim: () => { fechar(db); fs.rmSync(dir, { recursive: true, force: true }); } };
}

let seq = 0;
const evt = () => `evt_${String(++seq).padStart(10, '0')}teste`;

const checkoutPago = (email, { id = evt(), quando = T0, customer = 'cus_1', subscription = 'sub_1' } = {}) => ({
  id,
  type: 'checkout.session.completed',
  created: emSegundos(quando),
  data: {
    object: {
      mode: 'subscription',
      payment_status: 'paid',
      customer,
      subscription,
      customer_details: { email },
    },
  },
});

const eventoDeAssinatura = (type, { id = evt(), quando = T0, status = 'active', customer = 'cus_1', subscription = 'sub_1' } = {}) => ({
  id,
  type,
  created: emSegundos(quando),
  data: { object: { id: subscription, customer, subscription, status } },
});

// ---------------------------------------------------------------------------
// 1. Do checkout ao acesso
// ---------------------------------------------------------------------------

test('CHECKOUT: um pagamento confirmado FAZ NASCER o assinante, ativo', async () => {
  const { db, fim } = await abrir();

  const r = await aplicarEvento(db, checkoutPago('quem@pagou.com'), { agora: T0 });
  assert.equal(r.novo, true);
  assert.equal(r.aplicado, true);
  assert.ok(r.tenant, 'o tenant é sorteado no nascimento');

  const a = await assinantes.porTenant(db, r.tenant);
  assert.equal(a.estado, 'ativa');
  assert.equal(a.email, 'quem@pagou.com');
  assert.equal(a.stripe_customer_id, 'cus_1');
  assert.equal(a.stripe_subscription_id, 'sub_1');
  assert.equal(assinantes.temAcesso(a, { agora: T0 }), true);

  fim();
});

test('CHECKOUT: o assinante nasce SÓ pelo webhook — nada aqui lê redirect', () => {
  // ⛔ §5.5: "nunca de o checkout redirecionou com sucesso". A prova possível
  // aqui é negativa e vale o que vale: o módulo não tem parâmetro por onde uma
  // afirmação do cliente pudesse entrar. A entrada é o corpo assinado, e só.
  const fonte = fs.readFileSync(new URL('../src/cobranca.mjs', import.meta.url), 'utf8');
  const corpo = fonte.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');
  for (const proibido of ['req.query', 'session_id', 'redirect', 'success_url', 'corpo.estado']) {
    assert.ok(!corpo.includes(proibido), `cobranca.mjs referencia "${proibido}" — acesso derivado do cliente`);
  }
});

test('CHECKOUT não pago não cria ninguém, e ainda assim fica REGISTRADO', async () => {
  const { db, fim } = await abrir();
  const id = evt();

  const r = await aplicarEvento(db, {
    id, type: 'checkout.session.completed', created: emSegundos(T0),
    data: { object: { mode: 'subscription', payment_status: 'unpaid', customer_details: { email: 'x@x.com' } } },
  }, { agora: T0 });

  assert.equal(r.aplicado, false);
  assert.equal(await assinantes.quantos(db), 0, 'sessão não paga não pode fazer nascer assinante');

  // Registrado mesmo sem efeito: senão o Stripe reenvia para sempre.
  const linha = await eventoProcessado(db, id);
  assert.equal(linha.aplicado, 0);
  assert.ok(linha.motivo, 'o motivo de não ter aplicado precisa estar escrito');

  fim();
});

// ---------------------------------------------------------------------------
// 2. ⛔ Idempotência — o fornecedor reenvia
// ---------------------------------------------------------------------------

test('REENVIO: o MESMO event_id não produz efeito duas vezes', async () => {
  const { db, fim } = await abrir();
  const evento = checkoutPago('quem@pagou.com');

  const primeira = await aplicarEvento(db, evento, { agora: T0 });
  const segunda = await aplicarEvento(db, evento, { agora: T0 });

  assert.equal(primeira.novo, true);
  assert.equal(segunda.novo, false, 'a segunda entrega tem de ser reconhecida como repetida');
  assert.equal(segunda.aplicado, false);

  assert.equal(await assinantes.quantos(db), 1, 'reenvio criou um SEGUNDO assinante');
  assert.equal((await db.um('SELECT count(*) n FROM stripe_eventos')).n, 1);

  fim();
});

test('REENVIO: dez entregas do mesmo evento deixam UMA linha', async () => {
  const { db, fim } = await abrir();
  const evento = checkoutPago('quem@pagou.com');
  for (let i = 0; i < 10; i += 1) await aplicarEvento(db, evento, { agora: T0 });
  assert.equal((await db.um('SELECT count(*) n FROM stripe_eventos')).n, 1);
  assert.equal(await assinantes.quantos(db), 1);
  fim();
});

test('REENVIO: a garantia é a CHAVE PRIMÁRIA, não uma consulta prévia', async () => {
  // Simula quem PERDEU a corrida: a linha já existe quando a transação começa,
  // exatamente como se outra entrega tivesse gravado um instante antes.
  const { db, fim } = await abrir();
  const evento = checkoutPago('quem@pagou.com');

  await db.executar(
    `insert into stripe_eventos (event_id, tipo, evento_em, tenant, aplicado, motivo, processado_em)
     values ($1, $2, $3, null, 0, 'gravado por outra entrega', $4)`,
    [evento.id, evento.type, T0.toISOString(), T0.toISOString()],
  );

  const r = await aplicarEvento(db, evento, { agora: T0 });
  assert.equal(r.novo, false);
  assert.equal(await assinantes.quantos(db), 0, 'quem perde a corrida não pode aplicar nada');

  fim();
});

test('CORRIDA: a garantia está no SCHEMA — `event_id` é CHAVE PRIMÁRIA', async () => {
  /**
   * ⚠️ ESTE CASO NASCEU DE UMA SABOTAGEM QUE NÃO ERA DEFEITO, e o registro
   * vale mais que o caso.
   *
   * Em 17/08/2026 sabotei `cobranca.mjs` pondo um `SELECT` antes do `INSERT` —
   * a forma que o cabeçalho de `002-stripe-eventos.sql` diz ser errada — e os
   * 17 casos ficaram VERDES. A leitura fácil seria "o portão é cego, escreva um
   * caso de corrida". Medindo, a conclusão foi outra: **aquilo não era um
   * defeito.** Com a PK de pé, o `SELECT` é um atalho redundante; quem garante
   * continua sendo o banco, e quem perde a corrida ainda leva 1555.
   *
   * O defeito de verdade é a PK SUMIR — aí o `SELECT` vira a única guarda, e
   * duas entregas simultâneas passam as duas. É isso que este caso crava, e é
   * por isso que ele olha o schema em vez de encenar uma corrida: encenar
   * corrida em SQLite síncrono produziria um teste que depende de ganhar uma
   * disputa, que é sorte com nome de portão.
   *
   * Escrever um caso para reprovar a sabotagem #1 teria criado um portão que
   * pune uma mudança inofensiva — pior que não ter portão nenhum.
   */
  const { db, fim } = await abrir();

  // ⚠️ `pragma_table_info` não existe em Postgres. A chave primária se lê pelo
  // catálogo: a constraint do tipo `PRIMARY KEY` e as colunas que ela cobre.
  const chave = (await db.todos(
    `select kcu.column_name
       from information_schema.table_constraints tc
       join information_schema.key_column_usage kcu
         on kcu.constraint_name = tc.constraint_name
        and kcu.table_schema = tc.table_schema
      where tc.table_schema = current_schema()
        and tc.table_name in ('stripe_eventos', '_yf_stripe_eventos')
        and tc.constraint_type = 'PRIMARY KEY'
      order by kcu.ordinal_position`,
  )).map((c) => c.column_name);
  assert.deepEqual(chave, ['event_id'], 'a idempotência é a PK; sem ela, duas entregas simultâneas passam as duas');

  // E ela recusa o duplicado no nível do banco, sem código nenhum no meio.
  const inserir = () => db.executar(
    `insert into stripe_eventos (event_id, tipo, evento_em, tenant, aplicado, motivo, processado_em)
     values ('evt_0000duplicado', 'x', $1, null, 0, null, $2)`,
    [T0.toISOString(), T0.toISOString()],
  );

  await inserir();
  const e = await inserir().then(() => null, (x) => x);
  assert.ok(e, 'o banco aceitou o mesmo evento duas vezes');
  // ⛔ `23505` é o SQLSTATE de violação de unicidade, e é EXATAMENTE o que
  // `src/cobranca.mjs` reconhece. O `1555` do `node:sqlite` morreu com ele —
  // e o cabeçalho de lá explica por que a troca não foi só de número.
  assert.equal(e.code, '23505', 'o SQLSTATE 23505 é o que `cobranca.mjs` reconhece');

  fim();
});

test('ATOMICIDADE: efeito que falha não deixa o evento marcado como processado', async () => {
  // ⛔ A janela que não se recupera: evento gravado + efeito não aplicado. O
  // Stripe não reenvia o que respondeu 200, então essa janela é permanente.
  const { db, fim } = await abrir();
  const evento = checkoutPago('quem@pagou.com');

  /**
   * A escrita do estado falha NO MEIO da transação.
   *
   * ⛔ A interceptação mudou de método com o Postgres: era `db.prepare`, que
   * não existe mais — o handle de `core/banco.mjs` expõe `um`, `todos` e
   * `executar`. Interceptar `prepare` continuava "funcionando" no sentido de
   * não dar erro: a sabotagem simplesmente nunca disparava, e o caso passou a
   * medir o caminho FELIZ com o nome de atomicidade.
   */
  const originais = { um: db.um.bind(db), executar: db.executar.bind(db) };
  let sabotar = true;
  // ⛔ `um` E `executar`: `definirEstado` escreve com `b.um(… returning *)`, e
  // interceptar só o `executar` deixaria a sabotagem nunca disparar — o caso
  // passaria medindo o caminho FELIZ com o nome de atomicidade.
  for (const metodo of ['um', 'executar']) {
    db[metodo] = async function interceptar(sql, params) {
      if (sabotar && /update\s+assinantes/i.test(sql)) {
        sabotar = false;
        throw new Error('falha simulada no meio da transação');
      }
      return originais[metodo](sql, params);
    };
  }

  await assert.rejects(() => aplicarEvento(db, evento, { agora: T0 }), /falha simulada/);
  Object.assign(db, originais);

  assert.equal((await db.um('SELECT count(*) n FROM stripe_eventos')).n, 0,
    'o evento ficou registrado sem o efeito — a janela permanente');
  assert.equal(await assinantes.quantos(db), 0);

  // E a reentrega, que agora é a única chance, funciona.
  const r = await aplicarEvento(db, evento, { agora: T0 });
  assert.equal(r.aplicado, true);

  fim();
});

// ---------------------------------------------------------------------------
// 3. ⛔ Fora de ordem — e a graça que não pode acumular
// ---------------------------------------------------------------------------

test('GRAÇA: `payment_failed` dá 3 dias, e o acesso cai no quarto', async () => {
  const { db, fim } = await abrir();
  const { tenant } = await aplicarEvento(db, checkoutPago('quem@pagou.com'), { agora: T0 });

  await aplicarEvento(db, eventoDeAssinatura('invoice.payment_failed', { quando: maisDias(1) }), { agora: maisDias(1) });

  const a = await assinantes.porTenant(db, tenant);
  assert.equal(a.estado, 'inadimplente');
  assert.ok(a.graca_ate, 'inadimplente sem prazo é estado incoerente');

  assert.equal(assinantes.temAcesso(a, { agora: maisDias(2) }), true, 'dentro da graça o acesso continua');
  assert.equal(assinantes.temAcesso(a, { agora: maisDias(3.9) }), true);
  assert.equal(assinantes.temAcesso(a, { agora: maisDias(4.1) }), false, 'passada a graça, cai');

  fim();
});

test('GRAÇA: TRÊS `payment_failed` não dão nove dias', async () => {
  // ⛔ Armadilha 11, na forma que custa dinheiro: recalcular a graça a cada
  // reenvio daria 3 dias novos toda vez, e o Stripe reenvia.
  const { db, fim } = await abrir();
  const { tenant } = await aplicarEvento(db, checkoutPago('quem@pagou.com'), { agora: T0 });

  await aplicarEvento(db, eventoDeAssinatura('invoice.payment_failed', { quando: maisDias(1) }), { agora: maisDias(1) });
  const primeiraGraca = (await assinantes.porTenant(db, tenant)).graca_ate;

  // Eventos DIFERENTES (ids distintos), mesma situação — é o caso real.
  await aplicarEvento(db, eventoDeAssinatura('invoice.payment_failed', { quando: maisDias(2) }), { agora: maisDias(2) });
  await aplicarEvento(db, eventoDeAssinatura('invoice.payment_failed', { quando: maisDias(3) }), { agora: maisDias(3) });

  assert.equal((await assinantes.porTenant(db, tenant)).graca_ate, primeiraGraca, 'a graça foi estendida por reenvio');
  assert.equal(assinantes.temAcesso(await assinantes.porTenant(db, tenant), { agora: maisDias(5) }), false);

  fim();
});

test('FORA DE ORDEM: um `updated` antigo NÃO ressuscita assinatura cancelada', async () => {
  const { db, fim } = await abrir();
  const { tenant } = await aplicarEvento(db, checkoutPago('quem@pagou.com'), { agora: T0 });

  // O cancelamento acontece no dia 5…
  await aplicarEvento(db, eventoDeAssinatura('customer.subscription.deleted', { quando: maisDias(5) }), { agora: maisDias(5) });
  assert.equal((await assinantes.porTenant(db, tenant)).estado, 'cancelada');

  // …e um `updated` do dia 3, atrasado na fila do Stripe, chega depois.
  const r = await aplicarEvento(db, eventoDeAssinatura('customer.subscription.updated', {
    quando: maisDias(3), status: 'active',
  }), { agora: maisDias(6) });

  const a = await assinantes.porTenant(db, tenant);
  assert.equal(a.estado, 'cancelada', 'evento atrasado ressuscitou a assinatura');
  assert.equal(assinantes.temAcesso(a, { agora: maisDias(6) }), false);

  // E a auditoria diz POR QUE não aplicou, em vez de parecer que mudou algo.
  assert.equal(r.aplicado, false);
  assert.equal(r.ignoradoPorOrdem, true);
  assert.match((await eventoProcessado(db, r.id)).motivo, /anterior ao último aplicado/);

  fim();
});

test('CANCELAMENTO: retenção de 90 dias, e acesso NENHUM no meio dela', async () => {
  const { db, fim } = await abrir();
  const { tenant } = await aplicarEvento(db, checkoutPago('quem@pagou.com'), { agora: T0 });
  await aplicarEvento(db, eventoDeAssinatura('customer.subscription.deleted', { quando: maisDias(1) }), { agora: maisDias(1) });

  const a = await assinantes.porTenant(db, tenant);
  assert.ok(a.retencao_ate, 'cancelada sem retenção apagaria dado antes dos 90 dias');
  assert.equal(assinantes.temAcesso(a, { agora: maisDias(2) }), false, 'reter para exportar não é permissão de uso');
  assert.equal(assinantes.retencaoVencida(a, { agora: maisDias(89) }), false);
  assert.equal(assinantes.retencaoVencida(a, { agora: maisDias(92) }), true);

  fim();
});

test('RECUPERAÇÃO: pagamento que volta a dar certo LIMPA a graça', async () => {
  const { db, fim } = await abrir();
  const { tenant } = await aplicarEvento(db, checkoutPago('quem@pagou.com'), { agora: T0 });
  await aplicarEvento(db, eventoDeAssinatura('invoice.payment_failed', { quando: maisDias(1) }), { agora: maisDias(1) });
  await aplicarEvento(db, eventoDeAssinatura('invoice.payment_succeeded', { quando: maisDias(2) }), { agora: maisDias(2) });

  const a = await assinantes.porTenant(db, tenant);
  assert.equal(a.estado, 'ativa');
  assert.equal(a.graca_ate, null, 'graça velha de pé daria 3 dias já gastos na próxima falha');
  assert.equal(assinantes.temAcesso(a, { agora: maisDias(30) }), true);

  fim();
});

// ---------------------------------------------------------------------------
// 4. O que não casa com ninguém, e o que não interessa
// ---------------------------------------------------------------------------

test('ANOMALIA: evento de um cliente desconhecido é registrado, não aplicado', async () => {
  const { db, fim } = await abrir();
  const r = await aplicarEvento(db, eventoDeAssinatura('invoice.payment_failed', { customer: 'cus_fantasma' }), { agora: T0 });

  assert.equal(r.aplicado, false);
  assert.equal(r.tenant, null);
  assert.equal(await assinantes.quantos(db), 0, 'um payment_failed não pode fazer nascer conta');
  assert.match((await eventoProcessado(db, r.id)).motivo, /nenhum assinante casou/);

  fim();
});

test('IGNORADO: tipo não tratado fica registrado com `aplicado = 0`', async () => {
  const { db, fim } = await abrir();
  // Avisos de fraude agora entram em triagem; preserva a prova de tipo desconhecido.
  const r = await aplicarEvento(db, eventoDeAssinatura('payment_intent.created'), { agora: T0 });
  assert.equal(r.aplicado, false);
  assert.equal((await eventoProcessado(db, r.id)).aplicado, 0);
  fim();
});

test('VÍNCULO: o assinante é achado pela ASSINATURA antes do e-mail', async () => {
  // O cliente pode trocar de e-mail no Stripe. O `customer_id` não muda, e é
  // por isso que ele vem antes — casar por e-mail apontaria para o errado.
  const { db, fim } = await abrir();
  const { tenant } = await aplicarEvento(db, checkoutPago('antigo@x.com'), { agora: T0 });

  // Outro assinante, com o e-mail que o primeiro tinha… e o `customer_id` do
  // primeiro no evento. Quem tem de receber o efeito é o primeiro.
  await assinantes.criar(db, { email: 'outro@x.com' });

  // ⚠️ `quando` é explícito, e a primeira versão deste caso não o passava: o
  // evento nascia com o MESMO instante do checkout, e `definirEstado` descarta
  // `eventoEm <= ultimo_evento_em`. O caso reprovava com o estado em `ativa`, e
  // parecia defeito de `acharAssinante` — era a regra de ordem funcionando.
  const r = await aplicarEvento(db, eventoDeAssinatura('invoice.payment_failed', {
    customer: 'cus_1', quando: maisDias(1),
  }), { agora: maisDias(1) });
  assert.equal(r.tenant, tenant);
  assert.equal((await assinantes.porTenant(db, tenant)).estado, 'inadimplente');

  fim();
});

test('VÍNCULO: com e-mail de UM e cliente de OUTRO, quem manda é o cliente', async () => {
  /**
   * ⚠️ O caso anterior não distinguia a ordem: `invoice.*` não trazia e-mail, e
   * o ramo do e-mail nunca era alcançado. Sabotar a ordem deixava tudo verde.
   *
   * Aqui os dois ramos apontam para assinantes DIFERENTES de propósito. Se o
   * e-mail vier primeiro, o efeito cai na pessoa errada — que é exatamente o
   * que acontece quando um cliente troca o e-mail no Stripe e o antigo é
   * reaproveitado por outra conta.
   */
  const { db, fim } = await abrir();
  const { tenant: pagante } = await aplicarEvento(db, checkoutPago('paga@x.com', { customer: 'cus_A', subscription: 'sub_A' }), { agora: T0 });
  const outro = await assinantes.criar(db, { email: 'outro@x.com' });

  const r = await aplicarEvento(db, {
    id: evt(), type: 'invoice.payment_failed', created: emSegundos(maisDias(1)),
    data: { object: { customer: 'cus_A', subscription: 'sub_A', customer_email: 'outro@x.com' } },
  }, { agora: maisDias(1) });

  assert.equal(r.tenant, pagante, 'o efeito caiu no assinante do e-mail, não no do cliente');
  assert.equal((await assinantes.porTenant(db, pagante)).estado, 'inadimplente');
  assert.equal((await assinantes.porTenant(db, outro.tenant)).estado, 'pendente', 'um terceiro foi afetado');

  fim();
});

test('NASCIMENTO: só um pagamento CONFIRMADO faz nascer — fatura vencida não', async () => {
  /**
   * ⛔ A guarda `estado === 'ativa'` de `cobranca.mjs`, agora load-bearing.
   *
   * Enquanto `interpretarEvento` só carregava e-mail no checkout, esta guarda
   * era inerte: sabotá-la não mudava nada, porque o outro lado da condição já
   * era falso. Com a fatura trazendo `customer_email`, ela passa a ser a única
   * coisa entre "conta criada por pagamento" e "conta criada por CALOTE".
   */
  const { db, fim } = await abrir();
  const r = await aplicarEvento(db, {
    id: evt(), type: 'invoice.payment_failed', created: emSegundos(T0),
    data: { object: { customer: 'cus_novo', customer_email: 'nunca@pagou.com' } },
  }, { agora: T0 });

  assert.equal(await assinantes.quantos(db), 0, 'uma fatura VENCIDA fez nascer um assinante');
  assert.equal(r.aplicado, false);
  assert.match((await eventoProcessado(db, r.id)).motivo, /nenhum assinante casou/);

  fim();
});

test('AUDITORIA: a tabela de eventos NÃO guarda o corpo cru', async () => {
  // O corpo traz e-mail, id de cliente e, conforme o tipo, os quatro últimos
  // dígitos do cartão. Guardá-lo faria disto um depósito de PII sem pedido.
  const { db, fim } = await abrir();
  const colunas = (await db.todos(
    `select column_name from information_schema.columns
      where table_schema = current_schema() and table_name = 'stripe_eventos'`,
  )).map((c) => c.column_name).sort();
  assert.deepEqual(colunas, ['aplicado', 'evento_em', 'event_id', 'motivo', 'processado_em', 'tenant', 'tipo'].sort());
  for (const proibida of ['payload', 'corpo', 'body', 'json', 'email', 'raw']) {
    assert.ok(!colunas.includes(proibida), `stripe_eventos ganhou a coluna "${proibida}"`);
  }
  fim();
});

test('SEPARAÇÃO: `stripe_eventos` vive no registro, e NUNCA no banco do cliente', () => {
  // Mesma disciplina do caso equivalente de `assinantes.test.mjs`: o
  // vocabulário de cobrança não entra em backup nem em exportação do cliente.
  // ⛔ O ALVO É `migrations-pg/tenant/`, e a correção não é cosmética.
  //
  // Este portão lia `src/migrations/` — as migrations do SQLite, que nenhum
  // código usa desde a Fase O. Ou seja: a regra 11 estava sendo cobrada de um
  // diretório MORTO, e o schema de cliente que de fato nasce em cada assinante
  // nunca passou por ela. O portão ficava verde por medir a coisa errada.
  const dir = new URL('../src/migrations-pg/tenant/', import.meta.url);
  const migrationsDoCliente = fs.readdirSync(dir).filter((n) => n.endsWith('.sql'));

  // Sem isto, apontar o portão para um diretório vazio (ou renomeado) o
  // tornaria vacuamente verde de novo — que é exatamente como ele chegou aqui.
  assert.ok(
    migrationsDoCliente.length > 0,
    'nenhuma migration de assinante encontrada: o portão da regra 11 ficaria vazio',
  );

  for (const nome of migrationsDoCliente) {
    const sql = fs.readFileSync(new URL(nome, dir), 'utf8');
    assert.ok(!/stripe/i.test(sql), `${nome} menciona Stripe — o banco do cliente não pode conhecê-lo`);
  }
});

// ---------------------------------------------------------------------------
// AUD-004 (A1-01, A4-01): o e-mail não religa quem já tem cliente no Stripe
// ---------------------------------------------------------------------------

test('AUD-004: compra nova com o e-mail de um assinante ATIVO não troca o cliente nem a assinatura dele', async () => {
  const { db, fim } = await abrir();
  const nasceu = await aplicarEvento(db, checkoutPago('v@x.com', { customer: 'cus_V', subscription: 'sub_V' }), { agora: T0 });

  const id = evt();
  const r = await aplicarEvento(
    db,
    checkoutPago('v@x.com', { id, quando: maisDias(1), customer: 'cus_NOVO', subscription: 'sub_NOVO' }),
    { agora: maisDias(1) },
  );

  assert.equal(r.aplicado, false, 'o segundo checkout não pode ser aplicado sobre o assinante vinculado');
  const a = await assinantes.porTenant(db, nasceu.tenant);
  assert.equal(a.stripe_customer_id, 'cus_V', 'o cliente do Stripe do assinante foi trocado pelo e-mail');
  assert.equal(a.stripe_subscription_id, 'sub_V', 'a assinatura do assinante foi trocada pelo e-mail');
  assert.equal(a.estado, 'ativa');
  assert.equal(await assinantes.quantos(db), 1, 'a compra duplicada não pode fazer nascer um segundo assinante com o mesmo e-mail');

  const linha = await db.um('select aplicado, motivo, tenant from stripe_eventos where event_id = $1', [id]);
  assert.equal(Number(linha.aplicado), 0);
  assert.match(linha.motivo, /já vinculado a outro cliente/, 'o operador precisa saber por que o evento não entrou');
  assert.equal(linha.tenant, nasceu.tenant, 'e de qual assinante se trata, para reembolsar a excedente');

  fim();
});

test('AUD-004: cancelar a assinatura excedente não derruba o acesso de quem continua pagando a primeira', async () => {
  const { db, fim } = await abrir();
  const nasceu = await aplicarEvento(db, checkoutPago('v@x.com', { customer: 'cus_V', subscription: 'sub_V' }), { agora: T0 });
  await aplicarEvento(
    db,
    checkoutPago('v@x.com', { quando: maisDias(1), customer: 'cus_NOVO', subscription: 'sub_NOVO' }),
    { agora: maisDias(1) },
  );

  await aplicarEvento(
    db,
    eventoDeAssinatura('customer.subscription.deleted', {
      quando: maisDias(2), status: 'canceled', customer: 'cus_NOVO', subscription: 'sub_NOVO',
    }),
    { agora: maisDias(2) },
  );

  const a = await assinantes.porTenant(db, nasceu.tenant);
  assert.equal(a.estado, 'ativa', 'o cancelamento da excedente cancelou o assinante que paga a primeira');
  assert.equal(assinantes.temAcesso(a, { agora: maisDias(2) }), true);

  fim();
});

test('AUD-004: quem CANCELOU e compra de novo com o mesmo e-mail volta, com o cliente novo', async () => {
  const { db, fim } = await abrir();
  const nasceu = await aplicarEvento(db, checkoutPago('v@x.com', { customer: 'cus_V', subscription: 'sub_V' }), { agora: T0 });
  await aplicarEvento(
    db,
    eventoDeAssinatura('customer.subscription.deleted', {
      quando: maisDias(5), status: 'canceled', customer: 'cus_V', subscription: 'sub_V',
    }),
    { agora: maisDias(5) },
  );

  const r = await aplicarEvento(
    db,
    checkoutPago('v@x.com', { quando: maisDias(10), customer: 'cus_VOLTA', subscription: 'sub_VOLTA' }),
    { agora: maisDias(10) },
  );

  assert.equal(r.aplicado, true, 'a recompra de quem cancelou tem de entrar');
  const a = await assinantes.porTenant(db, nasceu.tenant);
  assert.equal(a.estado, 'ativa');
  assert.equal(a.stripe_customer_id, 'cus_VOLTA');
  assert.equal(a.stripe_subscription_id, 'sub_VOLTA');

  fim();
});

test('AUD-004: o INADIMPLENTE que compra de novo com o mesmo e-mail volta a ter acesso (revisão final, I3)', async () => {
  const { db, fim } = await abrir();
  const nasceu = await aplicarEvento(db, checkoutPago('v@x.com', { customer: 'cus_V', subscription: 'sub_V' }), { agora: T0 });
  await assinantes.definirEstado(db, nasceu.tenant, 'inadimplente', { agora: maisDias(1) });

  // O cartão dele falhou; em vez de trocar o cartão no portal, ele paga de novo
  // pelo Payment Link. O Stripe cria um cliente novo. Recusar esse evento o
  // deixaria pagando a assinatura nova e sem acesso depois da graça.
  const r = await aplicarEvento(
    db,
    checkoutPago('v@x.com', { quando: maisDias(2), customer: 'cus_NOVO', subscription: 'sub_NOVO' }),
    { agora: maisDias(2) },
  );

  assert.equal(r.aplicado, true, 'a recompra do inadimplente foi recusada');
  const a = await assinantes.porTenant(db, nasceu.tenant);
  assert.equal(a.estado, 'ativa');
  assert.equal(a.stripe_customer_id, 'cus_NOVO');
  assert.equal(assinantes.temAcesso(a, { agora: maisDias(10) }), true);

  fim();
});

test('A6-01: cancelamento e falha no mesmo segundo terminam cancelados nas duas ordens', async () => {
  for (const tipos of [['invoice.payment_failed', 'customer.subscription.deleted'],
    ['customer.subscription.deleted', 'invoice.payment_failed']]) {
    const db = await registroMigrado();
    try {
      const { tenant } = await aplicarEvento(db, checkoutPago('empate@example.invalid'));
      for (const tipo of tipos) await aplicarEvento(db, eventoDeAssinatura(tipo, { quando: maisDias(1) }));
      const a = await assinantes.porTenant(db, tenant);
      assert.equal(a.estado, 'cancelada');
      assert.ok(a.retencao_ate);
      assert.equal(assinantes.temAcesso(a), false);
    } finally { await fecharBanco(db); }
  }
});

test('estado atual restaura pagamento recuperado mesmo com gatilho antigo e reentrega não aplica duas vezes', async (t) => {
  const db = await registroMigrado();
  try {
    const { tenant } = await aplicarEvento(db, checkoutPago('renovacao@example.invalid'));
    const stripe = { chaveSecreta: 'rk_test_ficticia', livemode: false, priceId: 'price_yf' };
    let remoto = 'past_due';
    const buscarStripe = async () => Response.json({ id: 'sub_1', customer: 'cus_1', livemode: false,
      status: remoto, items: { has_more: false, data: [{ price: { id: 'price_yf' }, quantity: 1 }] } });
    // criarServidor usa null quando não há transporte injetado. A fronteira
    // global continua dublada, mas exercitamos o mesmo default de produção.
    t.mock.method(globalThis, 'fetch', buscarStripe);
    const opcoes = { stripe, buscarStripe: null };
    const falha = { ...eventoDeAssinatura('invoice.payment_failed', { quando: maisDias(3) }), livemode: false };
    await aplicarEvento(db, falha, opcoes);
    assert.equal((await assinantes.porTenant(db, tenant)).estado, 'inadimplente');
    remoto = 'active';
    const recuperada = { ...eventoDeAssinatura('invoice.paid', { quando: maisDias(1) }), livemode: false };
    const aplicado = await aplicarEvento(db, recuperada, opcoes);
    assert.equal(aplicado.assinante.estado, 'ativa');
    assert.equal(aplicado.assinante.graca_ate, null);
    assert.equal(aplicado.assinante.ultimo_evento_em, maisDias(3).toISOString());
    assert.equal((await aplicarEvento(db, recuperada, opcoes)).novo, false);
    remoto = 'canceled';
    const concorrentes = ['invoice.paid', 'customer.subscription.updated'].map((tipo) =>
      ({ ...eventoDeAssinatura(tipo, { quando: maisDias(2) }), livemode: false }));
    await Promise.all(concorrentes.map((e) => aplicarEvento(db, e, opcoes)));
    assert.equal((await assinantes.porTenant(db, tenant)).estado, 'cancelada');
  } finally { await fecharBanco(db); }
});

test('fatura paga avulsa não cria conta e assinatura excedente do mesmo cliente não troca vínculo', async () => {
  const db = await registroMigrado();
  try {
    await aplicarEvento(db, { id: evt(), type: 'invoice.paid', created: emSegundos(T0),
      data: { object: { customer: 'cus_novo', customer_email: 'avulsa@example.invalid' } } });
    assert.equal(await assinantes.quantos(db), 0);
    const { tenant } = await aplicarEvento(db, checkoutPago('vinculo@example.invalid'));
    const excedente = eventoDeAssinatura('customer.subscription.deleted', { quando: maisDias(1), subscription: 'sub_excedente' });
    assert.equal((await aplicarEvento(db, excedente)).conflitoDeVinculo, true);
    const a = await assinantes.porTenant(db, tenant);
    assert.equal(a.estado, 'ativa');
    assert.equal(a.stripe_subscription_id, 'sub_1');
  } finally { await fecharBanco(db); }
});

test('exclusão mantém lock do cliente até apagar registro e checkout atrasado não recria conta', async () => {
  const db = await registroMigrado();
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 3 });
  const paralelo = abrirHandle(db.schema, { pool });
  let liberar;
  let avisar;
  const pronto = new Promise((r) => { avisar = r; });
  const portao = new Promise((r) => { liberar = r; });
  let exclusao;
  let webhook;
  try {
    const cliente = 'cus_exclusao_lock';
    const { tenant } = await aplicarEvento(db, checkoutPago('exclusao@example.invalid', { customer: cliente, subscription: 'sub_exclusao' }));
    let remoto = 'active';
    exclusao = comClienteStripeBloqueado(paralelo, cliente, async (b) => { // await-ok: concorrência deliberada, promessa aguardada após observar o lock
      avisar(); await portao;
      remoto = 'canceled';
      await b.executar('delete from assinantes where tenant = $1', [tenant]);
    });
    await pronto;
    const e = checkoutPago('exclusao@example.invalid', { customer: cliente, subscription: 'sub_exclusao' });
    e.livemode = false; e.data.object.id = 'cs_test_exclusao';
    const itens = { has_more: false, data: [{ price: { id: 'price_yf' }, quantity: 1 }] };
    let consultas = 0;
    webhook = aplicarEvento(paralelo, e, { stripe: { chaveSecreta: 'rk_test_ficticia', livemode: false, priceId: 'price_yf' }, // await-ok: mantém concorrência com exclusão; aguardado após liberar a trava e no finally.
      buscarStripe: async (url) => { consultas++;
        return Response.json(url.includes('/checkout/')
          ? { ...e.data.object, livemode: false, status: 'complete', line_items: itens }
          : { id: 'sub_exclusao', customer: cliente, livemode: false, status: remoto, items: itens });
      } });
    let esperando = false;
    for (let i = 0; i < 100 && !esperando; i++) {
      esperando = Number((await paralelo.um(`select count(*) n from pg_locks where locktype = 'advisory'
        and not granted and classid = ((hashtextextended($1,0) >> 32) & 4294967295)::oid
        and objid = (hashtextextended($1,0) & 4294967295)::oid`, ['stripe-cliente:' + cliente])).n) > 0;
    }
    assert.equal(esperando, true);
    assert.equal(consultas, 0, 'consulta do webhook ocorreu antes de concluir a exclusão');
    liberar(); await exclusao; await webhook;
    assert.equal(await assinantes.quantos(db), 0);
  } finally {
    liberar(); await exclusao; await webhook;
    await pool.end(); await fecharBanco(db);
  }
});
