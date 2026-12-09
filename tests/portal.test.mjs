/**
 * Portão do PORTAL DE COBRANÇA (Fase D, §5.5).
 *
 * ⛔ O que este arquivo resolve é a armadilha 4 em estado declarado:
 * `criarSessaoDePortal` viveu a Fase C inteira com teste verde e **zero
 * chamadores em produção**. O §4.2 item 5 do prompt da Fase D nomeia as duas
 * saídas legítimas — ligar, ou declarar que a venda acontece fora do app — e diz
 * que "existe e ninguém chama" não é nenhuma delas.
 *
 * A resposta foi as DUAS, uma para cada função:
 *
 *   · `criarSessaoDeCheckout` foi REMOVIDA. A primeira venda é um Payment Link
 *     do painel do Stripe: quem ainda não assinou não tem subdomínio, banco nem
 *     token, e portanto não existe requisição autenticada de onde um checkout
 *     pudesse partir. O que traz esse cliente para dentro já existe e é o
 *     webhook assinado;
 *   · `criarSessaoDePortal` ganhou rota. Quem já paga TEM os três.
 *
 * ⚠️ NENHUM caso aqui toca `api.stripe.com`. O `fetch` entra por
 * `criarServidor({ buscarStripe })` — é para isso que ele foi acrescentado — e o
 * §2.6 do prompt é explícito: o conector deste ambiente está em LIVE, e uma
 * cobrança de teste em live é dinheiro real de alguém.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepararBanco, criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { HOSPEDADO, SEGREDO_MINIMO } from '../src/core/modo.mjs';
import { SEM_ASSINATURA, SEM_TOKEN } from '../src/http/rotas.mjs';
import { fechar } from '../src/core/banco.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import * as stripe from '../src/integracoes/stripe.mjs';
import { CONFIRMACAO_EXCLUSAO } from '../src/core/exclusao.mjs';
import { retornoDoPortal } from '../src/http/adesao.mjs';
import {
  registroMigrado, fecharBanco, prepararDeTeste, resolvedorDeTeste, fecharResolvedor,
} from './ajuda.mjs';

const DOMINIO = 'yfinnance.exemplo.com';
const SEGREDO_PROV = 'z'.repeat(SEGREDO_MINIMO);
const SENHA = 'uma senha bem longa 123';
const CAMINHO = '/api/cobranca/portal';

test('PORTAL: o domínio pago volta à conta na tela Minha assinatura', () => {
  const tenant = 't-exemplo';
  const origemCadastro = 'https://hml.pagado.example';
  const retorno = retornoDoPortal({ tenant, resolvedor: { origemCadastro } });
  assert.equal(retorno, origemCadastro + '/?conta=' + tenant + '#/minha-assinatura');
});

let servidor;
let porta;
let base;
let registro;
let resolvedor;
let dirTemp;
let chamadas;
let respostaDoStripe = null;
const assinaturasStripe = new Map();

before(async () => {
  dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-portal-'));
  registro = await registroMigrado();
  chamadas = [];

  resolvedor = resolvedorDeTeste({ dominio: DOMINIO, registro });

  // O banco BASE, servido no domínio raiz. Era `:memory:`, que em Postgres
  // não quer dizer nada — e `prepararBanco` sem `schema` cai no do REGISTRO.
  base = await prepararDeTeste();

  const criado = criarServidor(base, {
    modo: HOSPEDADO,
    hosts: [DOMINIO],
    segredoProvisionamento: SEGREDO_PROV,
    registro,
    resolvedor,
    stripe: { webhookSecret: 'whsec_x', chaveSecreta: 'sk_test_x', priceId: 'price_x', livemode: false },
    // O duplo da fronteira. Se um dia alguém trocar isto por `globalThis.fetch`,
    // a suíte passa a depender da rede — e o portão do §2.4 em `local.test.mjs`
    // não vê teste, só produção.
    buscarStripe: async (url, opcoes) => {
      chamadas.push({ url, opcoes });
      // AUD-005: um caso pode trocar a resposta do Stripe, uma vez.
      if (respostaDoStripe) return respostaDoStripe(url, opcoes);
      if (new URL(url).pathname.startsWith('/v1/subscriptions/')) {
        const id = new URL(url).pathname.split('/').at(-1);
        const assinatura = assinaturasStripe.get(id);
        assert.ok(assinatura, 'assinatura sintética conhecida pela fronteira');
        if (opcoes.method === 'DELETE') {
          assert.ok(await assinantes.porCustomerStripe(registro, assinatura.customer), 'cancelou depois de apagar o registro');
          assinatura.status = 'canceled';
        }
        return Response.json(assinatura);
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ id: 'bps_1', url: 'https://billing.stripe.com/p/session/teste' }),
      };
    },
  });
  servidor = criado.servidor;
  porta = await escutar(servidor, 0);
  criado.ctx.porta = porta;
});

after(async () => {
  await fecharResolvedor(resolvedor);
  await fecharTudo(servidor, base.db);
  fs.rmSync(dirTemp, { recursive: true, force: true });
});

const hostDe = (tenant) => `${tenant}.${DOMINIO}`;

function pedir({ caminho = CAMINHO, metodo = 'POST', host, access, corpo, idioma } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { Host: host };
    if (metodo !== 'GET' && metodo !== 'HEAD') headers.Origin = `https://${host}`;
    if (access) headers.Authorization = `Bearer ${access}`;
    if (idioma) headers['Accept-Language'] = idioma;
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
      res.on('end', () => resolve({
        status: res.statusCode,
        corpo: texto,
        json: (() => { try { return JSON.parse(texto); } catch { return null; } })(),
      }));
    });
    req.on('error', reject);
    if (dados !== undefined) req.write(dados);
    req.end();
  });
}

/** Um assinante ATIVO com dono, `customer` do Stripe, e o token dele. */
async function comCustomer(email, customerId) {
  const a = await assinantes.criar(registro, { email });
  await assinantes.definirEstado(registro, a.tenant, 'ativa', {
    stripe: customerId ? { customerId } : {},
  });
  const r = await pedir({
    caminho: '/api/auth/registrar', host: hostDe(a.tenant),
    corpo: { email: a.email, senha: SENHA, nome: 'Dono' },
  });
  assert.equal(r.status, 201, r.corpo);
  return { assinante: await assinantes.porTenant(registro, a.tenant), access: r.json.access };
}

// ---------------------------------------------------------------------------
// 1. O chamador que faltava
// ---------------------------------------------------------------------------

test('PORTAL: o dono abre o portal, e o que volta é uma URL do Stripe', async () => {
  const { assinante: a, access } = await comCustomer('ativa@exemplo.com', 'cus_ativa');
  const antes = chamadas.length;

  const r = await pedir({ host: hostDe(a.tenant), access });

  assert.equal(r.status, 201, r.corpo);
  assert.equal(r.json.url, 'https://billing.stripe.com/p/session/teste');
  assert.equal(chamadas.length, antes + 1, 'a rota não chegou a chamar a borda do Stripe');

  const chamada = chamadas.at(-1);
  assert.equal(chamada.url, `${stripe.BASE}/v1/billing_portal/sessions`);
  // O `customer` sai do REGISTRO, nunca do cliente — e a URL de retorno é
  // derivada do subdomínio, não configurada.
  assert.match(chamada.opcoes.body, /customer=cus_ativa/);
  assert.match(chamada.opcoes.body, new RegExp(`return_url=https%3A%2F%2F${a.tenant}`));
  assert.equal(new URLSearchParams(chamada.opcoes.body).get('locale'), 'pt-BR');
});

test('PORTAL: o INADIMPLENTE e o CANCELADO abrem — é a porta de volta deles', async () => {
  /**
   * ⛔ O caso que justifica a entrada em `SEM_ASSINATURA`. Exigir `temAcesso`
   * aqui transformaria uma fatura vencida em conta inacessível **sem caminho de
   * volta**: a pessoa não conseguiria nem trocar o cartão para voltar a pagar.
   */
  const { assinante: a, access } = await comCustomer('parada@exemplo.com', 'cus_parada');

  await assinantes.definirEstado(registro, a.tenant, 'inadimplente', { eventoEm: '2030-01-01T00:00:00.000Z' });
  // Fora da graça: sem acesso nenhum. Escrito direto porque `definirEstado`
  // não recalcula data já gravada — é o que impede um reenvio de esticar o prazo.
  await registro.executar('update assinantes set graca_ate = $1 where tenant = $2',
    ['2020-01-01T00:00:00.000Z', a.tenant]);
  assert.equal((await pedir({ caminho: '/api/contas', metodo: 'GET', host: hostDe(a.tenant), access })).status, 402);
  assert.equal((await pedir({ host: hostDe(a.tenant), access })).status, 201, 'o inadimplente ficou sem portal');

  await assinantes.definirEstado(registro, a.tenant, 'cancelada', { eventoEm: '2030-01-02T00:00:00.000Z' });
  assert.equal((await pedir({ host: hostDe(a.tenant), access })).status, 201, 'o cancelado ficou sem portal');
});

test('IDIOMA: preferência autenticada continua editável sem assinatura e localiza o portal', async () => {
  const { assinante: a, access } = await comCustomer('idioma@exemplo.com', 'cus_idioma');
  await assinantes.definirEstado(registro, a.tenant, 'inadimplente', { eventoEm: '2030-01-01T00:00:00.000Z' });
  await registro.executar('update assinantes set graca_ate = $1 where tenant = $2',
    ['2020-01-01T00:00:00.000Z', a.tenant]);
  const host = hostDe(a.tenant);
  const ler = () => pedir({ caminho: '/api/auth/eu', metodo: 'GET', host, access });
  const salvar = (idioma, token = access) => pedir({
    caminho: '/api/auth/idioma', metodo: 'PUT', host, access: token, corpo: { idioma },
  });

  assert.equal((await ler()).json.usuario.idioma, null);
  assert.equal((await salvar('en-US', '')).status, 401);
  assert.equal((await salvar('en')).status, 400);
  const ingles = await salvar('en-US');
  assert.equal(ingles.status, 200, ingles.corpo);
  assert.deepEqual(ingles.json, { idioma: 'en-US' });
  assert.equal((await ler()).json.usuario.idioma, 'en-US');
  const entrada = await pedir({ caminho: '/api/auth/login', host, corpo: { email: a.email, senha: SENHA } });
  assert.equal(entrada.json.usuario.idioma, 'en-US');
  assert.equal((await pedir({ host, access })).status, 201);
  assert.equal(new URLSearchParams(chamadas.at(-1).opcoes.body).get('locale'), 'en');
  assert.equal((await pedir({ host, access, idioma: 'pt-BR' })).status, 201);
  assert.equal(new URLSearchParams(chamadas.at(-1).opcoes.body).get('locale'), 'pt-BR');
  assert.deepEqual((await salvar('pt-BR')).json, { idioma: 'pt-BR' });
  assert.equal((await ler()).json.usuario.idioma, 'pt-BR');
});

// ---------------------------------------------------------------------------
// 2. O que ele NÃO abriu
// ---------------------------------------------------------------------------

test('PORTAL: sem access token não passa — ele não entrou em `SEM_TOKEN`', async () => {
  const { assinante: a } = await comCustomer('sem-token@exemplo.com', 'cus_semtoken');
  const antes = chamadas.length;

  const r = await pedir({ host: hostDe(a.tenant) });

  assert.equal(r.status, 401, r.corpo);
  assert.equal(chamadas.length, antes, 'chamou o Stripe para quem nem se identificou');
});

test('PORTAL: o token de um assinante não abre o portal de OUTRO', async () => {
  // ⛔ O `customer` sai do registro do tenant do HOST. Sem o vínculo do token,
  // apontar o Host para o domínio alheio abriria a cobrança de outra pessoa —
  // faturas, cartão e endereço incluídos.
  const um = await comCustomer('vizinho-um@exemplo.com', 'cus_um');
  const dois = await comCustomer('vizinho-dois@exemplo.com', 'cus_dois');
  const antes = chamadas.length;

  const r = await pedir({ host: hostDe(dois.assinante.tenant), access: um.access });

  assert.equal(r.status, 401, r.corpo);
  assert.equal(chamadas.length, antes, 'chamou o Stripe com o customer de outra pessoa');
});

test('PORTAL: o `customer` do CORPO é ignorado — ele sai do registro e de mais nada', async () => {
  /**
   * ⛔ ESTE CASO NASCEU DE UMA SABOTAGEM QUE PASSOU.
   *
   * Medido em 17/08/2026: trocar a linha do `customer` por
   * `corpo?.customer ?? ctx.assinante.stripe_customer_id` deixou os 7 casos
   * deste arquivo VERDES — porque nenhum deles mandava corpo. O portal do
   * Stripe mostra faturas, endereço de cobrança e os últimos dígitos do cartão;
   * um `customer` escolhido pelo cliente entregaria isso de qualquer assinante
   * a quem soubesse um `cus_…`, com 201 e cara de resposta legítima.
   *
   * Os outros casos não podiam ver: "token de outro assinante" mede o VÍNCULO
   * do token, e este mede a PROCEDÊNCIA do identificador. São duas coisas, e
   * fechar uma não fecha a outra — é a armadilha 7 (duas propriedades corretas
   * somando um defeito).
   */
  const { assinante: a, access } = await comCustomer('procedencia@exemplo.com', 'cus_meu');
  const antes = chamadas.length;

  const r = await pedir({ host: hostDe(a.tenant), access, corpo: { customer: 'cus_DE_OUTRA_PESSOA' } });

  assert.equal(r.status, 201, r.corpo);
  assert.equal(chamadas.length, antes + 1);
  const enviado = chamadas.at(-1).opcoes.body;
  assert.match(enviado, /customer=cus_meu/);
  assert.ok(!enviado.includes('cus_DE_OUTRA_PESSOA'), 'o cliente escolheu de quem é a cobrança que ele vai ver');
});

test('PORTAL: sem `customer` no registro é 409 — cedo demais, não defeito', async () => {
  const { assinante: a, access } = await comCustomer('sem-customer@exemplo.com', null);
  const antes = chamadas.length;

  const r = await pedir({ host: hostDe(a.tenant), access });

  assert.equal(r.status, 409, r.corpo);
  assert.equal(chamadas.length, antes, 'tentou abrir portal sem cliente do Stripe');
});

test('PORTAL: dispensa ASSINATURA e não dispensa CREDENCIAL', () => {
  /**
   * ⚠️ A lista pretendida de `SEM_ASSINATURA` NÃO é reescrita aqui de propósito.
   * Ela vive em `multiassinante.test.mjs`, e esse portão REPROVOU quando o
   * portal entrou — a reprovação era ele funcionando, e a lista foi atualizada
   * junto com o ADR-0045, nunca antes dele.
   *
   * Copiá-la para cá daria duas listas escritas à mão para o mesmo conjunto, e
   * a segunda envelheceria calada: alguém que acrescentasse um caminho
   * atualizaria a que reprovasse primeiro e nem veria a outra. O que este
   * arquivo afirma é a propriedade DESTA rota, que é o que ele mede.
   */
  assert.ok(SEM_ASSINATURA.has(CAMINHO), 'o portal exige assinatura válida — quem precisa dele não tem');
  assert.ok(!SEM_TOKEN.has(CAMINHO), 'o portal dispensou credencial');
});

test('CHECKOUT: `criarSessaoDeCheckout` NÃO existe mais, e não pode voltar sem chamador', () => {
  /**
   * ⛔ Portão escrito para MORRER quando alguém decidir vender de dentro do app.
   * Se a função voltar, este caso reprova — e a resposta certa não é apagá-lo, é
   * mostrar o chamador em produção, como o portal tem acima. Um símbolo
   * exportado sem chamador é a armadilha 4, e ela custou uma fase inteira.
   */
  assert.equal(stripe.criarSessaoDeCheckout, undefined,
    'voltou a existir uma sessão de checkout; ela precisa de rota e de teste de rota, não só de teste de módulo');
});

// ---------------------------------------------------------------------------
// AUD-005 (A8-01): excluir a conta cancela a assinatura no Stripe (decisão D-3)
// ---------------------------------------------------------------------------

// A frase vem do código, e não escrita à mão aqui: uma cópia envelheceria calada.
const CONFIRMACAO = CONFIRMACAO_EXCLUSAO;

/** Um assinante ATIVO com dono, cliente E assinatura do Stripe. */
async function comAssinatura(email, customerId, subscriptionId) {
  const { assinante, access } = await comCustomer(email, customerId);
  await assinantes.definirEstado(registro, assinante.tenant, 'ativa', {
    stripe: { customerId, subscriptionId },
  });
  assinaturasStripe.set(subscriptionId, { id: subscriptionId, customer: customerId, status: 'active', livemode: false });
  return { assinante: await assinantes.porTenant(registro, assinante.tenant), access };
}

const excluir = ({ assinante, access }) => pedir({
  caminho: '/api/assinante', metodo: 'DELETE', host: hostDe(assinante.tenant), access,
  corpo: { confirmacao: CONFIRMACAO, tenant: assinante.tenant },
});

const respostaHttp = (status, corpo) => async () => ({
  ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(corpo),
});

test('AUD-005: excluir a conta com assinatura ativa CANCELA a assinatura no Stripe antes de apagar', async () => {
  const dono = await comAssinatura('some@exemplo.com', 'cus_some', 'sub_some');
  assert.equal(dono.assinante.stripe_subscription_id, 'sub_some');
  const antes = chamadas.length;

  const r = await excluir(dono);

  assert.equal(r.status, 200, r.corpo);
  const novas = chamadas.slice(antes);
  assert.equal(novas.length, 2, 'esperava consulta autoritativa e cancelamento no Stripe');
  assert.equal(novas[0].url, 'https://api.stripe.com/v1/subscriptions/sub_some');
  assert.equal(novas[0].opcoes.method, 'GET');
  assert.equal(novas[1].url, novas[0].url);
  assert.equal(novas[1].opcoes.method, 'DELETE');
  assert.equal(new URLSearchParams(novas[1].opcoes.body).get('prorate'), 'false');
  assert.equal(new URLSearchParams(novas[1].opcoes.body).get('invoice_now'), 'false');
  assert.equal(await assinantes.porTenant(registro, dono.assinante.tenant), null, 'a conta não foi excluída');
});

test('AUD-005: se o Stripe falha no cancelamento, NADA é apagado e o titular recebe erro legível', async () => {
  const dono = await comAssinatura('fica@exemplo.com', 'cus_fica', 'sub_fica');
  respostaDoStripe = respostaHttp(500, { error: { message: 'An unknown error occurred' } });
  let r;
  try {
    r = await excluir(dono);
  } finally {
    respostaDoStripe = null;
  }

  assert.equal(r.status, 502, r.corpo);
  assert.match(r.json?.erro ?? '', /cancelar a assinatura/i, 'o titular precisa saber o que não deu certo');
  const depois = await assinantes.porTenant(registro, dono.assinante.tenant);
  assert.ok(depois, 'a conta foi apagada com a assinatura ainda cobrando');
  assert.equal(depois.estado, 'ativa');

  const eu = await pedir({ caminho: '/api/auth/eu', metodo: 'GET', host: hostDe(dono.assinante.tenant), access: dono.access });
  assert.equal(eu.status, 200, 'os dados do titular deixaram de ser servidos depois de uma exclusão que falhou');
});

test('AUD-005: 404 não comprova cancelamento; só o estado cancelado confirmado libera a exclusão', async () => {
  const dono = await comAssinatura('ja-foi@exemplo.com', 'cus_jafoi', 'sub_jafoi');
  respostaDoStripe = respostaHttp(404, { error: { code: 'resource_missing', message: 'No such subscription' } });
  let r;
  try {
    r = await excluir(dono);
  } finally {
    respostaDoStripe = null;
  }

  assert.equal(r.status, 502, r.corpo);
  assert.ok(await assinantes.porTenant(registro, dono.assinante.tenant), '404 apagou conta sem comprovar cancelamento');
  const eu = await pedir({ caminho: '/api/auth/eu', metodo: 'GET', host: hostDe(dono.assinante.tenant), access: dono.access });
  assert.equal(eu.status, 200, 'os dados deixaram de ser servidos após uma recusa de exclusão');

  // Assinatura cancelada continua consultável: confirmação remota permite retry.
  assinaturasStripe.get('sub_jafoi').status = 'canceled';
  const antes = chamadas.length;
  const confirmado = await excluir(dono);
  assert.equal(confirmado.status, 200, confirmado.corpo);
  assert.equal(await assinantes.porTenant(registro, dono.assinante.tenant), null);
  assert.deepEqual(chamadas.slice(antes).map((c) => c.opcoes.method), ['GET']);
});

test('AUD-005: conta sem assinatura no Stripe é excluída sem chamada de rede', async () => {
  const dono = await comCustomer('sem-sub@exemplo.com', null);
  const antes = chamadas.length;

  const r = await excluir(dono);

  assert.equal(r.status, 200, r.corpo);
  assert.equal(chamadas.length, antes, 'chamou o Stripe sem ter assinatura para cancelar');
});
