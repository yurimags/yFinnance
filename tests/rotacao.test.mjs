/**
 * Portão da ROTAÇÃO DO SEGREDO DO WEBHOOK (Fase E, §5.4 — ADR-0047 §4).
 *
 * ⛔ O defeito que este arquivo fecha é uma capacidade pela METADE, e é o tipo
 * mais difícil de ver numa revisão: as duas partes estavam certas e a soma não
 * funcionava.
 *
 *   · `lerCabecalhoDeAssinatura` aceita VÁRIOS `v1` desde a Fase C, e
 *     `tests/stripe.test.mjs` tem o caso `ROTAÇÃO` provando isso. Vários `v1` é o
 *     que o Stripe manda quando o ENDPOINT tem dois segredos;
 *   · `configHospedado` aceitava **um** `STRIPE_WEBHOOK_SECRET`.
 *
 * Durante uma rotação de verdade, quem tem dois valores é o **app** — e ele não
 * tinha onde pôr o segundo. A tolerância a vários `v1` não servia para nada: para
 * trocar o segredo era preciso reiniciar com o novo valor, e todo evento em voo
 * assinado só com o antigo levava 400. O Stripe reenvia, então não é perda
 * imediata de dado; é o começo dos três dias de reenvio depois dos quais ele
 * desiste — e depois disso quem pagou nunca é marcado como pagante.
 *
 * É a armadilha 7 do prompt: duas propriedades corretas somam um defeito, e
 * nenhuma revisão que olhe uma de cada vez o pega.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { configHospedado, HOSPEDADO, SEGREDO_MINIMO } from '../src/core/modo.mjs';
import { assinar, verificarAssinatura, ErroDeStripe } from '../src/integracoes/stripe.mjs';
import { prepararBanco, criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { fechar } from '../src/core/banco.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import {
  prepararDeTeste, fecharBanco, registroMigrado,
} from './ajuda.mjs';

const ANTIGO = 'whsec_o_antigo_que_nunca_e_uma_chave_real';
const NOVO = 'whsec_o_novo_que_tambem_nunca_e_real';
const TERCEIRO = 'whsec_este_nao_esta_configurado_em_lugar_nenhum';

/**
 * Um ambiente hospedado válido, para medir só a variável sob teste.
 *
 * ⚠️ `YF_DIR_DADOS` saiu e `DATABASE_URL` entrou. Não é troca cosmética: o
 * cabeçalho de `src/core/modo.mjs` registra que a primeira MORREU e a segunda
 * tomou o lugar dela. Enquanto a fixture trouxe a variável de ontem, todo caso
 * deste arquivo morria em `ErroDeConfiguracao` — ou seja, o portão da rotação
 * do segredo do webhook não chegava a medir a rotação de coisa nenhuma.
 *
 * ⛔ O valor é sintético e não conecta em lugar nenhum: `configHospedado` só
 * confere que a variável EXISTE, e nenhum caso daqui abre conexão.
 */
function ambiente(webhookSecret) {
  return {
    YF_HOSTS: 'yfinnance.exemplo.com',
    DATABASE_URL: 'postgresql://naoexiste:naoexiste@127.0.0.1:5432/naoexiste',
    // ⛔ `YF_ASSINANTE` entrou na Fase S (achado E-2): exatamente um dos dois
    // modos tem de ser escolhido, ou `configHospedado` recusa subir. Sem esta
    // linha, todo caso deste arquivo morreria em `ErroDeConfiguracao` e o
    // portão da rotação voltaria a não medir rotação nenhuma — o mesmo defeito
    // que o `YF_DIR_DADOS` desta fixture já causou uma vez, logo acima.
    YF_ASSINANTE: 'teste-rotacao',
    YF_SEGREDO_PROVISIONAMENTO: 'z'.repeat(SEGREDO_MINIMO),
    PORT: '8080',
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_SECRET_KEY: 'sk_test_naoeumachavereal',
    STRIPE_PRICE_ID: 'price_x',
  };
}

// ---------------------------------------------------------------------------
// 1. A configuração aceita a lista, e o singular é DERIVADO dela
// ---------------------------------------------------------------------------

test('ROTAÇÃO: `STRIPE_WEBHOOK_SECRET` aceita DOIS valores separados por vírgula', () => {
  const c = configHospedado(ambiente(`${NOVO},${ANTIGO}`));
  assert.deepEqual(c.stripe.webhookSecrets, [NOVO, ANTIGO]);
  // ⚠️ Derivado, e não escrito à mão ao lado: duas listas para o mesmo conjunto
  // fazem a segunda envelhecer calada (armadilha 24).
  assert.equal(c.stripe.webhookSecret, NOVO, 'o singular deixou de ser o primeiro da lista');
});

test('ROTAÇÃO: um valor só continua sendo um valor só', () => {
  const c = configHospedado(ambiente(ANTIGO));
  assert.deepEqual(c.stripe.webhookSecrets, [ANTIGO]);
  assert.equal(c.stripe.webhookSecret, ANTIGO);
});

test('A2-04: configuração recusa segredo de webhook curto ou fora da forma em qualquer posição', () => {
  for(const invalido of ['x','whsec_curto','segredo_sem_prefixo_que_tem_mais_de_trinta_e_dois_caracteres']) {
    for(const valor of [invalido,`${NOVO},${invalido}`]) {
      assert.throws(()=>configHospedado(ambiente(valor)),/STRIPE_WEBHOOK_SECRET/);
    }
  }
});

test('ROTAÇÃO: espaço e vírgula sobrando não viram segredo vazio', () => {
  /**
   * Uma lista colada num painel de variáveis de ambiente ganha espaço e vírgula
   * final com facilidade. Um `''` na lista faria `verificarAssinatura` calcular um
   * HMAC com chave vazia — que é um HMAC válido, de um segredo que qualquer um
   * conhece.
   */
  const c = configHospedado(ambiente(`  ${NOVO} , ${ANTIGO} ,`));
  assert.deepEqual(c.stripe.webhookSecrets, [NOVO, ANTIGO]);
});

test('ROTAÇÃO: lista VAZIA continua sendo configuração faltando, e o app não sobe', () => {
  // O portão da Fase C (`C.6`) continua valendo: as três do Stripe são
  // obrigatórias no modo hospedado. Aceitar lista aqui não podia abrir a porta
  // para "declarei a variável com vírgula e nada dentro".
  for (const valor of ['', '   ', ',', ' , , ']) {
    assert.throws(
      () => configHospedado(ambiente(valor)),
      /STRIPE_WEBHOOK_SECRET/,
      `"${valor}" passou como segredo configurado`,
    );
  }
});

// ---------------------------------------------------------------------------
// 2. A verificação, com os dois segredos válidos ao mesmo tempo
// ---------------------------------------------------------------------------

test('ROTAÇÃO: corpo assinado com o ANTIGO passa enquanto ele estiver na lista', () => {
  /**
   * ⛔ É a janela inteira, e é o que não existia. Sem ela, trocar o segredo exige
   * que nenhum evento esteja em voo — o que não se controla, porque quem escolhe
   * quando entregar é o Stripe.
   */
  const corpo = Buffer.from('{"id":"evt_1","type":"invoice.paid"}', 'utf8');
  const r = verificarAssinatura(corpo, assinar(corpo, ANTIGO), [NOVO, ANTIGO]);
  assert.ok(Number.isInteger(r.carimbo));
});

test('ROTAÇÃO: e o assinado com o NOVO passa também — a ordem da lista não decide', () => {
  const corpo = Buffer.from('{"id":"evt_2","type":"invoice.paid"}', 'utf8');
  assert.ok(verificarAssinatura(corpo, assinar(corpo, NOVO), [NOVO, ANTIGO]).carimbo);
  // …e com a lista invertida, os dois continuam passando. Um `break` no primeiro
  // acerto faria a ordem importar de um jeito que ninguém declarou.
  assert.ok(verificarAssinatura(corpo, assinar(corpo, ANTIGO), [ANTIGO, NOVO]).carimbo);
  assert.ok(verificarAssinatura(corpo, assinar(corpo, NOVO), [ANTIGO, NOVO]).carimbo);
});

test('ROTAÇÃO: um TERCEIRO segredo não passa — a lista não é "qualquer whsec_"', () => {
  /**
   * ⛔ O recíproco, e sem ele este arquivo mediria só que a mudança não quebrou
   * nada. Aceitar lista tinha de continuar RECUSANDO o que não está nela: uma
   * implementação que devolvesse `true` por ter achado qualquer HMAC bem formado
   * passaria em todos os casos acima.
   */
  const corpo = Buffer.from('{"id":"evt_3","type":"invoice.paid"}', 'utf8');
  assert.throws(
    () => verificarAssinatura(corpo, assinar(corpo, TERCEIRO), [NOVO, ANTIGO]),
    ErroDeStripe,
  );
});

test('ROTAÇÃO: string continua valendo, e uma lista de vazios é erro de CONFIGURAÇÃO (500)', () => {
  const corpo = Buffer.from('{"id":"evt_4","type":"invoice.paid"}', 'utf8');
  assert.ok(verificarAssinatura(corpo, assinar(corpo, ANTIGO), ANTIGO).carimbo);

  // ⚠️ 500 e não 400: segredo ausente é defeito NOSSO, e a distinção decide se o
  // Stripe reenvia. Ver o cabeçalho de `verificarAssinatura`.
  for (const vazio of [[], ['', '  '], '', null, undefined]) {
    const e = (() => {
      try { verificarAssinatura(corpo, assinar(corpo, ANTIGO), vazio); return null; } catch (x) { return x; }
    })();
    assert.ok(e instanceof ErroDeStripe, `${JSON.stringify(vazio)} não foi recusado`);
    assert.equal(e.status, 500, `${JSON.stringify(vazio)} virou 400 — o Stripe pararia de reenviar`);
  }
});

// ---------------------------------------------------------------------------
// 3. O CHAMADOR — porque função certa e chamador que não passa o argumento
//    produzem suíte verde e produto quebrado (armadilha 3)
// ---------------------------------------------------------------------------

test('ROTAÇÃO: a ROTA do webhook aceita o segredo ANTIGO, ponta a ponta', async () => {
  /**
   * ⛔ Este é o caso que os oito acima não substituem. `verificarAssinatura`
   * aceitar array não serve de nada se `http/api.mjs` continuar lendo
   * `ctx.stripe.webhookSecret` (singular) — e essa era exatamente a forma da
   * linha antes da Fase E. A suíte de `stripe.test.mjs` ficaria verde inteira.
   */
  const dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-rotacao-'));
  const registro = await registroMigrado();
  const base = await prepararDeTeste();

  const criado = criarServidor(base, {
    modo: HOSPEDADO,
    hosts: ['yfinnance.exemplo.com'],
    segredoProvisionamento: 'z'.repeat(SEGREDO_MINIMO),
    registro,
    // A configuração como `configHospedado` a produz durante uma rotação.
    stripe: { webhookSecrets: [NOVO, ANTIGO], webhookSecret: NOVO, chaveSecreta: 'sk_test_x', priceId: 'price_x', livemode: false },
    buscarStripe: async (url, opcoes) => {
      assert.equal(opcoes.method, 'GET');
      const id = new URL(url).pathname.split('/').at(-1);
      assert.ok(['sub_x', 'sub_y'].includes(id), 'apenas eventos com assinatura válida consultam o Stripe');
      return Response.json({ id, customer: id.replace('sub_', 'cus_'), status: 'active', livemode: false,
        items: { has_more: false, data: [{ price: { id: 'price_x' }, quantity: 1 }] } });
    },
  });
  const porta = await escutar(criado.servidor, 0);
  criado.ctx.porta = porta;

  const enviar = (corpo, segredo) => new Promise((resolve, reject) => {
    const assinatura = assinar(corpo, segredo);
    const req = http.request({
      host: ENDERECO, port: porta, path: '/api/stripe/webhook', method: 'POST',
      headers: {
        Host: 'yfinnance.exemplo.com',
        'Content-Type': 'application/json',
        'Content-Length': corpo.length,
        'Stripe-Signature': assinatura,
      },
    }, (res) => {
      let texto = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { texto += c; });
      res.on('end', () => resolve({ status: res.statusCode, corpo: texto }));
    });
    req.on('error', reject);
    req.write(corpo);
    req.end();
  });

  try {
    // Um evento que a tradução conhece e que não exige assinante nenhum no
    // registro: o que se mede aqui é a ASSINATURA chegando, não o efeito.
    const corpoAntigo = Buffer.from(JSON.stringify({
      id: 'evt_rotacao_antigo', type: 'customer.subscription.updated', created: 1_700_000_000, livemode: false,
      data: { object: { id: 'sub_x', customer: 'cus_x', status: 'active' } },
    }), 'utf8');

    const comAntigo = await enviar(corpoAntigo, ANTIGO);
    assert.ok(comAntigo.status < 400, `o segredo ANTIGO foi recusado pela rota: ${comAntigo.status} ${comAntigo.corpo}`);

    const corpoNovo = Buffer.from(JSON.stringify({
      id: 'evt_rotacao_novo', type: 'customer.subscription.updated', created: 1_700_000_001, livemode: false,
      data: { object: { id: 'sub_y', customer: 'cus_y', status: 'active' } },
    }), 'utf8');
    const comNovo = await enviar(corpoNovo, NOVO);
    assert.ok(comNovo.status < 400, `o segredo NOVO foi recusado pela rota: ${comNovo.status} ${comNovo.corpo}`);

    // E o recíproco na rota: um segredo fora da lista continua dando 400.
    const corpoTerceiro = Buffer.from(JSON.stringify({
      id: 'evt_rotacao_terceiro', type: 'customer.subscription.updated', created: 1_700_000_002, livemode: false,
      data: { object: { id: 'sub_z', customer: 'cus_z', status: 'active' } },
    }), 'utf8');
    assert.equal((await enviar(corpoTerceiro, TERCEIRO)).status, 400, 'a rota aceitou um segredo que não está configurado');
  } finally {
    try { await fecharBanco(registro); } catch { /* já fechado */ }
    await fecharTudo(criado.servidor, base.db);
    fs.rmSync(dirTemp, { recursive: true, force: true });
  }
});
