/**
 * Fase 5 — Pluggy (Open Finance).
 *
 * As afirmações que esta suíte existe para travar:
 *
 *   1. A integração nasce DESLIGADA, e desligada NADA é chamado.
 *   2. Nenhuma credencial sai do backend — `estado()` devolve só booleanos.
 *   3. O que vem da Pluggy vai para a STAGING, nunca direto para `transacoes`,
 *      e passa pelo MESMO dedupe dos importadores de arquivo.
 *   4. PENDING → POSTED com mudança de valor NÃO sobrescreve em silêncio.
 *
 * `fetch` é injetado em todos os testes. Nenhum deles toca a rede — um teste
 * que dependesse da Pluggy de pé não seria teste, e violaria a restrição 2.1.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoMigrado, fecharBanco, contaCorrente, servidorDeTeste } from './ajuda.mjs';
import * as pluggy from '../src/dominio/pluggy.mjs';
import * as transacoes from '../src/dominio/transacoes.mjs';
import { estadoDasCredenciais, credenciais, ErroPluggy, autenticar } from '../src/integracoes/pluggy-api.mjs';
import { ErroDeDominio } from '../src/dominio/contas.mjs';
import { paraCentavos } from '../src/core/money.mjs';

const ENV = {
  PLUGGY_CLIENT_ID: 'cliente-sintetico',
  PLUGGY_CLIENT_SECRET: 'segredo-sintetico',
  PLUGGY_ITEM_ID: 'item-sintetico',
};

const HOJE = '2026-02-10';

/**
 * `fetch` falso. Registra o que foi chamado e devolve respostas fixas.
 * `contas` e `transacoes` são 100% sintéticas (restrição 2.8).
 */
function pluggyFalsa({ contas = [], porConta = {}, faturas = [] } = {}) {
  const chamadas = [];
  const buscar = async (url, opcoes = {}) => {
    chamadas.push({ url, metodo: opcoes.method ?? 'GET' });
    const responder = (dados) => ({ ok: true, status: 200, text: async () => JSON.stringify(dados) });

    if (url.endsWith('/auth')) return responder({ apiKey: 'chave-de-mentira' });
    if (url.includes('/accounts')) return responder({ results: contas });
    if (url.includes('/transactions')) {
      const accountId = new URL(url).searchParams.get('accountId');
      const lista = porConta[accountId] ?? [];
      return responder({ results: lista, total: lista.length });
    }
    if (url.includes('/bills')) return responder({ results: faturas });
    return { ok: false, status: 404, text: async () => JSON.stringify({ message: 'rota falsa não mapeada' }) };
  };
  return { buscar, chamadas };
}

const CONTA_REMOTA = { id: 'acc-1', name: 'Conta Sintética', type: 'BANK', number: '****1234', balance: 1500.5 };

const tx = (id, date, description, amount, status = 'POSTED') => ({ id, date, description, amount, status });

function cenario() {
  const db = bancoMigrado();
  const cc = contaCorrente(db, 'Conta Corrente', { saldo_inicial_centavos: paraCentavos('1.000,00') });
  return { db, cc };
}

// ===========================================================================
// Desligada por padrão
// ===========================================================================

test('PLUGGY nasce DESLIGADA, e desligada nada é chamado', async () => {
  const { db } = cenario();
  assert.equal(pluggy.ativa(db), false, 'o padrão da migration 002 é 0');

  const falsa = pluggyFalsa();
  await assert.rejects(
    () => pluggy.sincronizar(db, { env: ENV, buscar: falsa.buscar, hoje: HOJE }),
    (e) => e instanceof ErroDeDominio && e.status === 409 && /DESLIGADA/.test(e.message),
  );
  assert.equal(falsa.chamadas.length, 0, 'nenhuma requisição pode sair com a integração desligada');
  fecharBanco(db);
});

test('PLUGGY ligada mas sem credencial no .env diz QUAL falta, e não chama a rede', async () => {
  const { db } = cenario();
  pluggy.definirAtiva(db, true);

  const falsa = pluggyFalsa();
  await assert.rejects(
    () => pluggy.sincronizar(db, { env: { PLUGGY_CLIENT_ID: 'x' }, buscar: falsa.buscar, hoje: HOJE }),
    (e) => /PLUGGY_CLIENT_SECRET/.test(e.message) && /PLUGGY_ITEM_ID/.test(e.message),
  );
  assert.equal(falsa.chamadas.length, 0);
  fecharBanco(db);
});

test('PLUGGY: ligar e desligar fica registrado na auditoria, com o aviso de privacidade', () => {
  const { db } = cenario();
  const r = pluggy.definirAtiva(db, true);
  assert.equal(r.ativa, true);
  assert.match(r.aviso, /infraestrutura da Pluggy/);

  const registro = db.prepare("SELECT * FROM audit_log WHERE entidade = 'configuracao' ORDER BY audit_id DESC").get();
  assert.match(registro.contexto, /LIGADA/);
  assert.match(registro.contexto, /contraria o requisito/i);

  pluggy.definirAtiva(db, false);
  assert.equal(pluggy.ativa(db), false);
  fecharBanco(db);
});

// ===========================================================================
// Restrição 2.3 — nenhuma credencial vaza
// ===========================================================================

test('RESTRIÇÃO 2.3 — o estado exposto traz booleanos, nunca o valor da credencial', () => {
  const { db } = cenario();
  const e = pluggy.estado(db, { env: ENV });

  const serializado = JSON.stringify(e);
  for (const segredo of Object.values(ENV)) {
    assert.ok(!serializado.includes(segredo), `o valor "${segredo}" NÃO pode aparecer na resposta`);
  }

  assert.deepEqual(e.credenciais, {
    client_id_presente: true, client_secret_presente: true, item_id_presente: true, completo: true,
  });
  assert.match(e.aviso, /contraria/i);
  assert.equal(e.limitacoes.length, 3);
  fecharBanco(db);
});

test('RESTRIÇÃO 2.3 — `credenciais` devolve os segredos, e só o backend a chama', () => {
  // A separação é o ponto: quem serializa para o navegador é `estadoDasCredenciais`.
  assert.equal(credenciais({ env: ENV }).clientSecret, 'segredo-sintetico');
  assert.equal(estadoDasCredenciais({ env: ENV }).client_secret_presente, true);
  assert.equal('clientSecret' in estadoDasCredenciais({ env: ENV }), false);
});

test('PLUGGY: sem credencial, autenticar aborta antes de qualquer requisição', async () => {
  const falsa = pluggyFalsa();
  await assert.rejects(
    () => autenticar({ env: {}, buscar: falsa.buscar }),
    (e) => e instanceof ErroPluggy && e.status === 400,
  );
  assert.equal(falsa.chamadas.length, 0);
});

// ===========================================================================
// Sincronização → STAGING
// ===========================================================================

test('PLUGGY: a sincronização escreve na STAGING e NÃO em transacoes', async () => {
  const { db } = cenario();
  pluggy.definirAtiva(db, true);

  const falsa = pluggyFalsa({
    contas: [CONTA_REMOTA],
    porConta: {
      'acc-1': [
        tx('t1', '2026-02-03', 'MERCADO SINTETICO', -412.9),
        tx('t2', '2026-02-05', 'SALARIO', 7000),
      ],
    },
  });

  const r = await pluggy.sincronizar(db, { env: ENV, buscar: falsa.buscar, hoje: HOJE });

  assert.equal(r.recebidos, 2);
  assert.equal(r.novos, 2);
  assert.equal(r.contas, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM pluggy_staging').get().n, 2);
  assert.equal(db.prepare('SELECT count(*) AS n FROM transacoes').get().n, 0, 'nada entrou em transacoes');

  // A conta remota ficou registrada, e ainda NÃO mapeada: mapear é meu.
  assert.equal(r.nao_mapeadas, 1);
  const remota = db.prepare('SELECT * FROM pluggy_contas').get();
  assert.equal(remota.account_id, 'acc-1');
  assert.equal(remota.conta_id, null);
  assert.equal(remota.saldo_remoto_centavos, paraCentavos('1.500,50'));
  fecharBanco(db);
});

test('PLUGGY: o valor em reais vira centavos por ARREDONDAMENTO, não truncamento', () => {
  // 39.90 * 100 é 3989.9999... em ponto flutuante. Truncar daria 3989.
  assert.equal(pluggy.paraCentavosPluggy(39.9), 3990);
  assert.equal(pluggy.paraCentavosPluggy(-412.9), -41290);
  assert.equal(pluggy.paraCentavosPluggy(0.07), 7);
  assert.equal(pluggy.paraCentavosPluggy(1234.56), 123456);
  assert.throws(() => pluggy.paraCentavosPluggy('39,90'), ErroPluggy, 'string não é aceita');
  assert.throws(() => pluggy.paraCentavosPluggy(undefined), ErroPluggy);
});

test('PLUGGY: sincronizar duas vezes não duplica na staging', async () => {
  const { db } = cenario();
  pluggy.definirAtiva(db, true);
  const falsa = pluggyFalsa({
    contas: [CONTA_REMOTA],
    porConta: { 'acc-1': [tx('t1', '2026-02-03', 'MERCADO', -100)] },
  });

  await pluggy.sincronizar(db, { env: ENV, buscar: falsa.buscar, hoje: HOJE });
  const segunda = await pluggy.sincronizar(db, { env: ENV, buscar: falsa.buscar, hoje: HOJE });

  assert.equal(segunda.novos, 0);
  assert.equal(segunda.alterados, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM pluggy_staging').get().n, 1);
  fecharBanco(db);
});

test('PLUGGY: PENDING que vira POSTED com outro valor guarda o que era antes', async () => {
  const { db } = cenario();
  pluggy.definirAtiva(db, true);

  const primeira = pluggyFalsa({
    contas: [CONTA_REMOTA],
    porConta: { 'acc-1': [tx('t1', '2026-02-03', 'RESTAURANTE', -100, 'PENDING')] },
  });
  await pluggy.sincronizar(db, { env: ENV, buscar: primeira.buscar, hoje: HOJE });

  const segunda = pluggyFalsa({
    contas: [CONTA_REMOTA],
    porConta: { 'acc-1': [tx('t1', '2026-02-03', 'RESTAURANTE', -112.5, 'POSTED')] },
  });
  const r = await pluggy.sincronizar(db, { env: ENV, buscar: segunda.buscar, hoje: HOJE });

  assert.equal(r.alterados, 1);
  assert.equal(r.novos, 0);

  const linha = db.prepare('SELECT * FROM pluggy_staging WHERE pluggy_id = ?').get('t1');
  assert.equal(linha.valor_centavos, paraCentavos('-112,50'));
  assert.equal(linha.status, 'POSTED');
  assert.equal(linha.status_anterior, 'PENDING', 'o que era antes não pode sumir');
  assert.equal(linha.valor_anterior_centavos, paraCentavos('-100,00'));
  assert.equal(db.prepare('SELECT count(*) AS n FROM pluggy_staging').get().n, 1);
  fecharBanco(db);
});

test('PLUGGY: erro na rede fica registrado na sincronização e não deixa lixo', async () => {
  const { db } = cenario();
  pluggy.definirAtiva(db, true);

  const buscar = async () => { throw new Error('sem rede'); };
  await assert.rejects(() => pluggy.sincronizar(db, { env: ENV, buscar, hoje: HOJE }), /não consegui falar com a Pluggy/);

  const s = db.prepare('SELECT * FROM pluggy_sincronizacoes ORDER BY sincronizacao_id DESC').get();
  assert.match(s.erro, /não consegui falar/);
  assert.ok(s.concluida_em, 'a tentativa fica datada mesmo tendo falhado');
  assert.equal(db.prepare('SELECT count(*) AS n FROM pluggy_staging').get().n, 0);
  fecharBanco(db);
});

test('PLUGGY: 401 da Pluggy vira mensagem sobre o .env, não stack trace', async () => {
  const { db } = cenario();
  pluggy.definirAtiva(db, true);
  const buscar = async () => ({ ok: false, status: 401, text: async () => JSON.stringify({ message: 'invalid credentials' }) });

  await assert.rejects(
    () => pluggy.sincronizar(db, { env: ENV, buscar, hoje: HOJE }),
    (e) => e.status === 401 && /\.env/.test(e.dica),
  );
  fecharBanco(db);
});

// ===========================================================================
// STAGING → prévia → transacoes
// ===========================================================================

async function comStaging() {
  const { db, cc } = cenario();
  pluggy.definirAtiva(db, true);
  const falsa = pluggyFalsa({
    contas: [CONTA_REMOTA],
    porConta: {
      'acc-1': [
        tx('t1', '2026-02-03', 'MERCADO SINTETICO', -412.9),
        tx('t2', '2026-02-05', 'SALARIO', 7000),
        tx('t3', '2026-02-06', 'RESTAURANTE', -86.5, 'PENDING'),
      ],
    },
  });
  await pluggy.sincronizar(db, { env: ENV, buscar: falsa.buscar, hoje: HOJE });
  pluggy.mapearConta(db, 'acc-1', cc.conta_id);
  return { db, cc };
}

test('PLUGGY: sem mapear a conta, a prévia da conta local vem vazia', async () => {
  const { db, cc } = cenario();
  pluggy.definirAtiva(db, true);
  const falsa = pluggyFalsa({ contas: [CONTA_REMOTA], porConta: { 'acc-1': [tx('t1', '2026-02-03', 'X', -10)] } });
  await pluggy.sincronizar(db, { env: ENV, buscar: falsa.buscar, hoje: HOJE });

  const p = pluggy.previa(db, cc.conta_id);
  assert.equal(p.itens.length, 0, 'adivinhar a conta local misturaria extrato de contas diferentes');
  fecharBanco(db);
});

test('PLUGGY: a prévia usa o MESMO dedupe dos importadores de arquivo', async () => {
  const { db, cc } = await comStaging();

  // O mesmo lançamento já existe, lançado à mão.
  transacoes.criar(db, {
    conta_id: cc.conta_id, data: '2026-02-03', descricao: 'MERCADO SINTETICO',
    valor_centavos: paraCentavos('-412,90'), origem: 'manual', hash_dedupe: null,
  });

  const p = pluggy.previa(db, cc.conta_id);
  assert.equal(p.itens.length, 3);
  const mercado = p.itens.find((i) => i.descricao_original === 'MERCADO SINTETICO');
  assert.equal(mercado.situacao, 'suspeita', 'mesmo valor, mesma data, descrição igual');
  assert.ok(mercado.conflito, 'e a prévia mostra COM QUAL lançamento ele conflita');
  fecharBanco(db);
});

test('PLUGGY: a prévia marca a PENDING como provisória', async () => {
  const { db, cc } = await comStaging();
  const p = pluggy.previa(db, cc.conta_id);

  assert.equal(p.resumo.provisorias, 1);
  const pendente = p.itens.find((i) => i.provisoria);
  assert.equal(pendente.descricao_original, 'RESTAURANTE');
  assert.equal(pendente.status, 'PENDING');
  assert.match(p.aviso, /infraestrutura da Pluggy/);
  fecharBanco(db);
});

test('PLUGGY: confirmar grava só o que EU marquei, e marca a staging', async () => {
  const { db, cc } = await comStaging();
  const p = pluggy.previa(db, cc.conta_id);

  // Aceito só os dois POSTED; deixo a PENDING de fora.
  const aceitos = p.itens.filter((i) => !i.provisoria).map((i) => i.hash_dedupe);
  const r = pluggy.confirmar(db, { contaId: cc.conta_id, itens: p.itens, hashesAceitos: aceitos });

  assert.equal(r.staging_importadas, 2);
  assert.equal(db.prepare('SELECT count(*) AS n FROM transacoes').get().n, 2, 'a PENDING não entrou');

  const importadas = db.prepare("SELECT * FROM pluggy_staging WHERE situacao = 'importada'").all();
  assert.equal(importadas.length, 2);
  assert.ok(importadas.every((l) => l.transacao_id !== null), 'a staging aponta para o lançamento criado');

  // E a origem gravada é `pluggy`, não `manual`.
  assert.ok(db.prepare("SELECT count(*) AS n FROM transacoes WHERE origem = 'pluggy'").get().n === 2);

  // A prévia seguinte já não oferece o que foi importado.
  assert.equal(pluggy.previa(db, cc.conta_id).itens.length, 1);
  fecharBanco(db);
});

test('PLUGGY: o lote é reversível, e desfazer não apaga a staging', async () => {
  const { db, cc } = await comStaging();
  const p = pluggy.previa(db, cc.conta_id);
  const r = pluggy.confirmar(db, { contaId: cc.conta_id, itens: p.itens, hashesAceitos: p.itens.map((i) => i.hash_dedupe) });

  assert.equal(db.prepare('SELECT count(*) AS n FROM transacoes').get().n, 3);

  const { desfazer } = await import('../src/dominio/importacao.mjs');
  desfazer(db, r.lote_id);

  assert.equal(db.prepare('SELECT count(*) AS n FROM transacoes').get().n, 0);
  assert.equal(
    db.prepare('SELECT count(*) AS n FROM pluggy_staging').get().n, 3,
    'a staging fica: é o registro do que a Pluggy mandou',
  );
  fecharBanco(db);
});

test('PLUGGY: ignorar tira da prévia sem apagar do banco', async () => {
  const { db, cc } = await comStaging();
  const antes = pluggy.previa(db, cc.conta_id);
  const alvo = antes.itens.find((i) => i.provisoria);

  const r = pluggy.ignorar(db, [alvo.staging_id]);
  assert.equal(r.ignoradas, 1);

  assert.equal(pluggy.previa(db, cc.conta_id).itens.length, 2);
  assert.equal(db.prepare('SELECT count(*) AS n FROM pluggy_staging').get().n, 3);
  fecharBanco(db);
});

test('PLUGGY: remapear a conta leva a staging pendente junto', async () => {
  const { db, cc } = await comStaging();
  const outra = contaCorrente(db, 'Outra Conta');

  pluggy.mapearConta(db, 'acc-1', outra.conta_id);
  assert.equal(pluggy.previa(db, cc.conta_id).itens.length, 0);
  assert.equal(pluggy.previa(db, outra.conta_id).itens.length, 3);
  fecharBanco(db);
});

// ===========================================================================
// Faturas remotas — conferência apenas
// ===========================================================================

test('PLUGGY: /bills é só para conferência, e a resposta diz isso', async () => {
  const { db } = cenario();
  pluggy.definirAtiva(db, true);
  const falsa = pluggyFalsa({
    faturas: [{ id: 'b1', dueDate: '2026-02-27T00:00:00Z', closeDate: '2026-02-20T00:00:00Z', totalAmount: 1234.56, minimumPaymentAmount: 120 }],
  });

  const r = await pluggy.faturasRemotas(db, 'acc-1', { env: ENV, buscar: falsa.buscar });
  assert.equal(r.faturas[0].vencimento, '2026-02-27');
  assert.equal(r.faturas[0].total_centavos, paraCentavos('-1.234,56'));
  assert.match(r.observacao, /pendência nº 4/);
  fecharBanco(db);
});

// ===========================================================================
// API
// ===========================================================================

test('API: a rota de estado não vaza credencial e a sincronização exige estar ligada', async () => {
  const s = await servidorDeTeste();
  try {
    const estado = await s.pedir('/api/pluggy');
    assert.equal(estado.status, 200);
    assert.equal(estado.corpo.ativa, false, 'desligada por padrão');
    assert.equal('client_secret' in estado.corpo.credenciais, false);
    assert.match(estado.corpo.aviso, /contraria/i);

    const sinc = await s.pedir('/api/pluggy/sincronizar', { metodo: 'POST', corpo: {} });
    assert.equal(sinc.status, 409, 'desligada, a rota recusa');

    const ligar = await s.pedir('/api/pluggy/ativa', { metodo: 'PUT', corpo: { ativa: true } });
    assert.equal(ligar.status, 200);
    assert.equal(ligar.corpo.ativa, true);

    const depois = await s.pedir('/api/pluggy');
    assert.equal(depois.corpo.ativa, true);
  } finally {
    await s.fechar();
  }
});
