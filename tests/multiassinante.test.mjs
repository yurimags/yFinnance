/**
 * Portão do multi-assinante: subdomínio, entitlement e o que NÃO atravessa
 * (Fase C, §5.5 e §5.6).
 *
 * ⛔ O caso mais importante deste arquivo é `TOKEN: o de um assinante não abre o
 * outro`. Ele mede a soma de duas coisas que a Fase B separou:
 *
 *   · o subdomínio diz QUAL banco abrir;
 *   · o access token diz SE PODE.
 *
 * Confundir as duas seria repetir, um andar acima, o defeito que a `B.1b`
 * corrigiu — lá o token valia em todos os assinantes porque `SEGREDO` é por
 * processo e todo primeiro dono é `usuario_id = 1`. Aqui a tentação é simétrica:
 * deixar o `Host` escolher o banco e esquecer de conferir se o portador daquele
 * token é daquele banco.
 *
 * O segundo tema é a armadilha 4 do prompt em estado declarado: `temAcesso`
 * viveu a Fase B inteira com teste verde e ZERO consumidores em produção. Este
 * arquivo é o consumidor.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import { criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { HOSPEDADO, SEGREDO_MINIMO } from '../src/core/modo.mjs';
import { DIREITOS, RETENCAO, SEM_ASSINATURA, SEM_TOKEN } from '../src/http/rotas.mjs';
import { ROTAS } from '../src/http/api.mjs';
import { subdominioDe, hostSemPorta, aceitaHost } from '../src/http/tenants.mjs';
import { schemaExiste } from '../src/core/esquemas.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import { emitirAccess } from '../src/dominio/auth.mjs';
import {
  registroMigrado, fecharBanco, prepararDeTeste, resolvedorDeTeste, fecharResolvedor,
} from './ajuda.mjs';

const DOMINIO = 'yfinnance.exemplo.com';
const SEGREDO_PROV = 'z'.repeat(SEGREDO_MINIMO);
const SENHA = 'uma senha bem longa 123';

let servidor;
let ctx;
let porta;
let base;
let registro;
let resolvedor;
let alice;
let bruno;

/** Os tenants sorteados que esta suíte fez nascer — o `after` os derruba. */
const nascidos = new Set();

before(async () => {
  registro = await registroMigrado();

  alice = await assinantes.criar(registro, { email: 'alice@exemplo.com' });
  bruno = await assinantes.criar(registro, { email: 'bruno@exemplo.com' });
  for (const a of [alice, bruno]) {
    nascidos.add(a.tenant);
    await assinantes.definirEstado(registro, a.tenant, 'ativa');
  }

  resolvedor = resolvedorDeTeste({ dominio: DOMINIO, registro });

  // O banco BASE. Ele existe e não é de ninguém — e é justamente o que não pode
  // ser servido por engano quando o `Host` não traz subdomínio.
  base = await prepararDeTeste();

  const criado = criarServidor(base, {
    modo: HOSPEDADO,
    hosts: [DOMINIO],
    segredoProvisionamento: SEGREDO_PROV,
    registro,
    resolvedor,
    stripe: { webhookSecret: 'whsec_x', chaveSecreta: 'sk_test_x', priceId: 'price_x' },
  });
  servidor = criado.servidor;
  ctx = criado.ctx;
  porta = await escutar(servidor, 0);
  ctx.porta = porta;
});

after(async () => {
  await fecharResolvedor(resolvedor, nascidos);
  await fecharTudo(servidor, base.db);
  await fecharBanco(base.db);
  await fecharBanco(registro);
});

const hostDe = (tenant) => `${tenant}.${DOMINIO}`;

function pedir({ caminho = '/api/estado', metodo = 'GET', host = DOMINIO, corpo, access } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { Host: host };
    // Mutação sempre com `Origin` legítimo: o que este arquivo mede é assinatura
    // e tenant, não a camada 5. Sem isto, tudo daria 403 pelo motivo errado.
    if (metodo !== 'GET' && metodo !== 'HEAD') headers.Origin = `https://${host}`;
    if (access) headers.Authorization = `Bearer ${access}`;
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
      res.on('end', () => resolve({ status: res.statusCode, corpo: texto, json: (() => { try { return JSON.parse(texto); } catch { return null; } })() }));
    });
    req.on('error', reject);
    if (dados !== undefined) req.write(dados);
    req.end();
  });
}

/** Cria o dono daquele assinante e devolve o access token. */
async function virarDono(a) {
  const r = await pedir({
    caminho: '/api/auth/registrar', metodo: 'POST', host: hostDe(a.tenant),
    corpo: { email: a.email, senha: SENHA, nome: 'Dono' },
  });
  if (r.status === 201) return r.json.access;

  // ⚠️ 409 é o dono JÁ existir — os casos deste arquivo compartilham os dois
  // assinantes do `before`, e o segundo a rodar encontra o banco já com dono.
  // Entrar em vez de reprovar é o certo: o que se quer aqui é um token válido,
  // e insistir no cadastro mediria a ordem de execução dos testes.
  assert.equal(r.status, 409, `não consegui criar nem reconhecer o dono: ${r.corpo}`);
  const entrada = await pedir({
    caminho: '/api/auth/login', metodo: 'POST', host: hostDe(a.tenant),
    corpo: { email: a.email, senha: SENHA },
  });
  assert.ok(entrada.json?.access, `não consegui entrar: ${entrada.corpo}`);
  return entrada.json.access;
}

// ---------------------------------------------------------------------------
// 1. A forma do subdomínio — declarada, não curinga
// ---------------------------------------------------------------------------

test('FORMA: só `<tenant>.<domínio>` casa, com UM rótulo e a forma estreita', () => {
  assert.equal(subdominioDe(`abc123.${DOMINIO}`, DOMINIO), 'abc123');
  assert.equal(subdominioDe(`abc123.${DOMINIO}:443`, DOMINIO), 'abc123', 'a porta do proxy não pode derrubar');

  /**
   * ⚠️ CAIXA ALTA NO HOST É ACEITA, e a primeira versão deste caso afirmava o
   * contrário — por analogia com `validarTenant`, que RECUSA em vez de
   * normalizar (armadilha 9 da Fase B).
   *
   * Medindo, a analogia não se sustenta: baixar a caixa do `Host` é
   * normalização de PROTOCOLO — DNS e o header `Host` são insensíveis a caixa
   * por especificação, e um proxy pode entregar de qualquer jeito. E a colisão
   * que a armadilha 9 teme é impossível aqui por construção: nenhum tenant com
   * maiúscula pode EXISTIR, porque `FORMA_TENANT` e o `CHECK` da migration 001
   * só aceitam minúsculas. `ABC123` não é outro assinante — não é assinante
   * nenhum.
   *
   * É a armadilha 8 de novo: o portão estava acusando a minha classificação, e
   * não o código. A diferença entre corrigir o teste e amansá-lo foi medir de
   * que lado a colisão poderia existir.
   */
  assert.equal(subdominioDe(`ABC123.${DOMINIO}`, DOMINIO), 'abc123');

  for (const recusado of [
    DOMINIO,                        // o domínio raiz não é assinante
    `a.b.${DOMINIO}`,               // dois rótulos — curinga frouxo aceitaria
    `.${DOMINIO}`,                  // rótulo vazio
    `ab.${DOMINIO}`,                // curto demais para FORMA_TENANT
    `-abc.${DOMINIO}`,              // começa com hífen
    `abc_123.${DOMINIO}`,           // sublinhado
    'abc123.outro-dominio.com',     // domínio estranho
    `abc123.${DOMINIO}.evil.com`,   // sufixo que só PARECE o domínio
    '', null, undefined,
  ]) {
    assert.equal(subdominioDe(recusado, DOMINIO), null, `aceitou "${recusado}"`);
  }
});

test('FORMA: sem domínio declarado, a família inteira está DESLIGADA', () => {
  // `null` é o modo de um assinante por processo. Um default aqui abriria o
  // multi-assinante em silêncio, servindo o banco base para qualquer nome.
  for (const semDominio of [null, undefined, '', '   ']) {
    assert.equal(subdominioDe(`abc123.${DOMINIO}`, semDominio), null);
    assert.equal(aceitaHost(`abc123.${DOMINIO}`, { hosts: [], dominio: semDominio }), false);
  }
});

test('FORMA: `hostSemPorta` não estraga IPv6 nem host sem porta', () => {
  assert.equal(hostSemPorta('exemplo.com:443'), 'exemplo.com');
  assert.equal(hostSemPorta('Exemplo.COM'), 'exemplo.com');
  assert.equal(hostSemPorta('[::1]:8734'), '[::1]');
});

// ---------------------------------------------------------------------------
// 2. ⛔ O isolamento, pela pilha HTTP de verdade
// ---------------------------------------------------------------------------

test('SUBDOMÍNIO: cada assinante recebe o PRÓPRIO banco', async () => {
  const tokenAlice = await virarDono(alice);
  const tokenBruno = await virarDono(bruno);

  // Uma conta bancária só na Alice.
  const criada = await pedir({
    caminho: '/api/contas', metodo: 'POST', host: hostDe(alice.tenant), access: tokenAlice,
    corpo: { nome: 'Conta da Alice', tipo: 'conta_corrente' },
  });
  assert.equal(criada.status, 201, criada.corpo);

  const daAlice = await pedir({ caminho: '/api/contas', host: hostDe(alice.tenant), access: tokenAlice });
  const doBruno = await pedir({ caminho: '/api/contas', host: hostDe(bruno.tenant), access: tokenBruno });

  assert.equal(daAlice.json.contas.length, 1);
  assert.deepEqual(doBruno.json.contas, [], 'o banco do Bruno enxergou a conta da Alice');
  assert.ok(!doBruno.corpo.includes('Conta da Alice'));
});

test('TOKEN: o de um assinante NÃO abre o outro, nem apontando o Host', async () => {
  /**
   * ⛔ A tentação que este caso fecha: deixar o `Host` escolher o banco e
   * esquecer de conferir se o portador do token é daquele banco.
   *
   * O token da Alice é criptograficamente válido — foi este processo que o
   * assinou. O que o recusa no domínio do Bruno é o vínculo `ten` da `B.1b`.
   */
  const tokenAlice = await virarDono(alice);
  const tokenBruno = await virarDono(bruno);
  // O caso é autossuficiente, inclusive sob --test-name-pattern: ambos têm
  // dono e sessão, e cada token funciona no próprio Host antes da recusa.
  assert.equal((await pedir({ caminho: '/api/contas', host: hostDe(alice.tenant), access: tokenAlice })).status, 200);
  assert.equal((await pedir({ caminho: '/api/contas', host: hostDe(bruno.tenant), access: tokenBruno })).status, 200);
  const r = await pedir({ caminho: '/api/contas', host: hostDe(bruno.tenant), access: tokenAlice });

  assert.equal(r.status, 401, `o token da Alice abriu o banco do Bruno (${r.status})`);
  assert.ok(!r.corpo.includes('Conta da Alice'));
  // A família de sessão agora é outra guarda: usar só o token real de Alice
  // faria essa guarda esconder uma regressão no vínculo ten. Conservamos
  // todas as claims da sessão de Bruno, variando apenas o tenant assinado.
  const claims = JSON.parse(Buffer.from(tokenBruno.split('.')[1], 'base64url').toString('utf8'));
  assert.ok(claims.fam, 'o controle precisa de uma sessão real válida');
  const usuario = { usuario_id: claims.sub, email: claims.email, papel: claims.papel };
  const controle = emitirAccess(usuario, { familia: claims.fam, tenant: bruno.tenant }).token;
  const outroTenant = emitirAccess(usuario, { familia: claims.fam, tenant: alice.tenant }).token;
  assert.equal((await pedir({ caminho: '/api/contas', host: hostDe(bruno.tenant), access: controle })).status, 200);
  assert.equal((await pedir({ caminho: '/api/contas', host: hostDe(bruno.tenant), access: outroTenant })).status, 401);
});

test('HOST DESCONHECIDO: subdomínio que não é de ninguém dá 404, NUNCA o banco base', async () => {
  // ⛔ O default errado aqui serve o banco de outra pessoa — ou, pior, o base,
  // com 200 e cara de resposta legítima.
  const r = await pedir({ caminho: '/api/contas', host: hostDe('t00000000000000000000000000000000') });
  assert.equal(r.status, 404);
  assert.match(r.json.erro, /não existe assinante/);
  // E o identificador não volta ecoado: ele vem do cliente.
  assert.ok(!r.corpo.includes('t00000000000000000000000000000000'), 'a resposta ecoou a entrada do cliente');
});

test('HOST FORA DA FORMA é barrado na CAMADA 3, antes de qualquer resolução', async () => {
  // Um curinga frouxo aceitaria `a.b.dominio`. A camada 3 existe contra DNS
  // rebinding, e alargá-la sem forma reabriria exatamente isso.
  const r = await pedir({ caminho: '/api/contas', host: `a.b.${DOMINIO}` });
  assert.equal(r.status, 403);
  assert.match(r.json.erro, /Host não permitido/);
});

test('DOMÍNIO RAIZ: sem subdomínio, a API de dados NÃO serve o banco base', async () => {
  const r = await pedir({ caminho: '/api/contas', host: DOMINIO });
  assert.equal(r.status, 400);
  assert.match(r.json.erro, /subdomínio/);
});

// ---------------------------------------------------------------------------
// 3. ⛔ Entitlement — `temAcesso` finalmente tem chamador
// ---------------------------------------------------------------------------

test('ENTITLEMENT: assinatura CANCELADA fecha a porta, com 402 e o motivo', async () => {
  const carla = await assinantes.criar(registro, { email: 'carla@exemplo.com' });
  await assinantes.definirEstado(registro, carla.tenant, 'ativa');
  const token = await virarDono(carla);

  assert.equal((await pedir({ caminho: '/api/contas', host: hostDe(carla.tenant), access: token })).status, 200);

  await assinantes.definirEstado(registro, carla.tenant, 'cancelada', { eventoEm: '2030-01-01T00:00:00.000Z' });
  const depois = await pedir({ caminho: '/api/contas', host: hostDe(carla.tenant), access: token });

  // 402 e não 403: o significado é "pague", e a interface precisa distinguir
  // para mostrar o portal de cobrança em vez da tela de login.
  assert.equal(depois.status, 402);
  assert.equal(depois.json.assinatura, 'cancelada');
  assert.match(depois.json.erro, /cancelada/);
});

test('ENTITLEMENT: dentro da GRAÇA o acesso continua; fora dela, cai', async () => {
  const davi = await assinantes.criar(registro, { email: 'davi@exemplo.com' });
  await assinantes.definirEstado(registro, davi.tenant, 'ativa');
  const token = await virarDono(davi);

  // Inadimplente com graça no futuro: continua entrando.
  await assinantes.definirEstado(registro, davi.tenant, 'inadimplente', { eventoEm: '2030-01-01T00:00:00.000Z' });
  assert.equal((await pedir({ caminho: '/api/contas', host: hostDe(davi.tenant), access: token })).status, 200);

  // A graça no passado: a porta fecha. Escrito direto porque `definirEstado`
  // não recalcula data já gravada — e é isso que impede reenvio de estender.
  await registro.executar('update assinantes set graca_ate = $1 where tenant = $2',
    ['2020-01-01T00:00:00.000Z', davi.tenant]);

  const fora = await pedir({ caminho: '/api/contas', host: hostDe(davi.tenant), access: token });
  assert.equal(fora.status, 402);
  assert.match(fora.json.erro, /pagamento/);
});

test('ENTITLEMENT: sem assinatura, o LOGIN continua funcionando', async () => {
  /**
   * ⛔ Bloquear o login transformaria uma fatura vencida em conta inacessível,
   * e a pessoa não teria como pagar. É por isso que `login`, `refresh`,
   * `logout` e `/api/auth/eu` estão em `SEM_ASSINATURA`.
   */
  const elisa = await assinantes.criar(registro, { email: 'elisa@exemplo.com' });
  await assinantes.definirEstado(registro, elisa.tenant, 'ativa');
  await virarDono(elisa);
  await assinantes.definirEstado(registro, elisa.tenant, 'cancelada', { eventoEm: '2030-01-01T00:00:00.000Z' });

  const entrada = await pedir({
    caminho: '/api/auth/login', metodo: 'POST', host: hostDe(elisa.tenant),
    corpo: { email: elisa.email, senha: SENHA },
  });
  assert.ok(entrada.json?.access, `quem tem fatura vencida ficou sem conseguir entrar: ${entrada.corpo}`);

  const eu = await pedir({ caminho: '/api/auth/eu', host: hostDe(elisa.tenant), access: entrada.json.access });
  assert.equal(eu.status, 200);

  // …mas os dados seguem fechados.
  assert.equal((await pedir({ caminho: '/api/contas', host: hostDe(elisa.tenant), access: entrada.json.access })).status, 402);
});

test('ENTITLEMENT: `SEM_ASSINATURA` tem exatamente os caminhos de autenticação, cobrança e saúde', () => {
  /**
   * ⚠️ Acrescentar uma linha aqui entrega o produto a quem não paga. Como em
   * `allowlist.test.mjs`, a lista pretendida é declarada NO TESTE — derivar de
   * `SEM_ASSINATURA` faria o portão deixar de olhar justamente para o caminho
   * que acabou de ser liberado.
   */
  assert.deepEqual([...SEM_ASSINATURA].sort(), [
    '/api/auth/estado',
    '/api/auth/eu',
    '/api/auth/idioma',
    '/api/auth/login',
    '/api/auth/logout',
    '/api/auth/refresh',
    /**
     * ⛔ Entrou na Fase D (ADR-0045), e este portão REPROVOU quando entrou — foi
     * ele funcionando. Quem mais precisa do portal de cobrança é justamente
     * quem não tem acesso: exigir `temAcesso` fecharia a única porta de volta
     * de quem teve o cartão recusado. Ele continua exigindo access token, e o
     * `customer` do Stripe sai do registro, nunca do cliente.
     */
    '/api/cobranca/adesao',
    '/api/cobranca/adesao/concluir',
    '/api/cobranca/adesao/encerrar',
    '/api/cobranca/minha-assinatura',
    '/api/cobranca/portal',
    '/api/saude',
  ]);

  // E `registrar` fica de FORA: assinatura vencida não começa uso novo.
  assert.ok(!SEM_ASSINATURA.has('/api/auth/registrar'));
  assert.ok(SEM_TOKEN.has('/api/auth/registrar'), 'mas ele continua não exigindo credencial');
});

// Contrato independente de DIREITOS: adicionar finanças à produção deve
// reprovar, mesmo que a nova rota passe a integrar a allowlist de produção.
const DIREITOS_ESPERADOS = [
  'DELETE /api/assinante',
  'GET /api/direitos',
  'GET /api/direitos/exportar',
  'POST /api/direitos/solicitacoes',
];

test('ENTITLEMENT: direitos são exatamente quatro métodos/caminhos autenticados', () => {
  assert.deepEqual([...DIREITOS].sort(), DIREITOS_ESPERADOS);
  const inventario = new Set(ROTAS.map(r => `${r.metodo} ${r.padraoOriginal ?? r.caminho}`));
  for (const chave of DIREITOS_ESPERADOS) {
    assert.ok(inventario.has(chave), `${chave} deve existir no roteador real`);
    assert.ok(!SEM_TOKEN.has(chave.split(' ')[1]), `${chave} não pode dispensar autenticação`);
  }
});

test('ENTITLEMENT: toda rota de dados exige assinatura — recíproco derivado de ROTAS', async () => {
  const fabio = await assinantes.criar(registro, { email: 'fabio@exemplo.com' });
  await assinantes.definirEstado(registro, fabio.tenant, 'ativa');
  const token = await virarDono(fabio);
  await assinantes.definirEstado(registro, fabio.tenant, 'cancelada', { eventoEm: '2030-01-01T00:00:00.000Z' });

  // Sem credencial, inclusive portabilidade e exclusão continuam fechadas.
  // Com sessão real, as respostas próprias provam que a exceção foi exercida
  // sem excluir a conta compartilhada pelo restante deste caso.
  for (const chave of DIREITOS_ESPERADOS) {
    const [metodo, caminho] = chave.split(' ');
    const semSessao = await pedir({ metodo, caminho, host: hostDe(fabio.tenant), corpo: metodo === 'GET' ? undefined : {} });
    assert.equal(semSessao.status, 401, `${chave} sem sessão: ${semSessao.corpo}`);
    const autenticado = await pedir({ metodo, caminho, host: hostDe(fabio.tenant), access: token, corpo: metodo === 'GET' ? undefined : {} });
    assert.equal(autenticado.status, metodo === 'GET' ? 200 : 400, `${chave} com sessão: ${autenticado.corpo}`);
    if (caminho.endsWith('/exportar')) assert.equal(autenticado.json.formato, 'financas-export-v1');
  }

  /**
   * ⚠️ `RETENCAO` entrou nesta exclusão na Fase D, e a exclusão é uma DECISÃO —
   * este portão reprovou quando `/api/retencao/exportar` nasceu, e a reprovação
   * estava certa: é uma rota que um assinante CANCELADO alcança de propósito
   * (ADR-0041 §5, os 90 dias "com exportação"). Ela não é buraco no
   * entitlement: tem regra própria, mais ESTREITA que `temAcesso` — nem o
   * assinante ativo entra —, e portão próprio em `tests/retencao.test.mjs`,
   * que mede as duas bordas.
   *
   * Excluí-la aqui sem o portão de lá seria a armadilha 13 ao contrário: um
   * conjunto deixando de ser auditado por conveniência.
   */
  const alvo = ROTAS
    .map((r) => ({ metodo: r.metodo, caminho: r.padraoOriginal ?? r.caminho }))
    .filter((r) => typeof r.caminho === 'string'
      && r.caminho.startsWith('/api/')
      && !SEM_ASSINATURA.has(r.caminho)
      && !RETENCAO.has(r.caminho)
      // ADR-0072: exceção explícita por MÉTODO e caminho, nunca por prefixo.
      && !DIREITOS_ESPERADOS.includes(`${r.metodo} ${r.caminho}`)
      && r.caminho !== '/api/stripe/webhook');

  assert.ok(alvo.length >= 60, `esperava dezenas de rotas a cobrar, achei ${alvo.length}`);
  for (const chave of ['GET /api/contas', 'GET /api/transacoes', 'POST /api/exportar']) {
    assert.ok(alvo.some(r => `${r.metodo} ${r.caminho}` === chave), `${chave} continua no recíproco financeiro`);
  }

  const vazaram = [];
  for (const { metodo, caminho } of alvo) {
    const r = await pedir({
      caminho: caminho.replace(/:[a-z_]+/g, '1'), metodo, host: hostDe(fabio.tenant), access: token,
    });
    const callbackMeta = ['/api/whatsapp/webhook', '/api/instagram/webhook'].includes(caminho);
    const esperado = callbackMeta ? 404 : 402;
    if (r.status !== esperado) vazaram.push(`${metodo} ${caminho} -> ${r.status}`);
  }
  assert.deepEqual(vazaram, [], `rota servida a quem não tem assinatura:\n${vazaram.join('\n')}`);
});

// ---------------------------------------------------------------------------
// 4. Autoatendimento: quem autoriza é ter pagado, e o e-mail amarra
// ---------------------------------------------------------------------------

test('CADASTRO: o dono se cadastra SEM o segredo de provisionamento', async () => {
  // ⛔ §4.3: os dois caminhos não ficam abertos ao mesmo tempo. Com resolvedor,
  // quem autoriza é a assinatura — nenhum cliente pode conhecer o segredo.
  const gil = await assinantes.criar(registro, { email: 'gil@exemplo.com' });
  await assinantes.definirEstado(registro, gil.tenant, 'ativa');

  const r = await pedir({
    caminho: '/api/auth/registrar', metodo: 'POST', host: hostDe(gil.tenant),
    corpo: { email: gil.email, senha: SENHA },
  });
  assert.equal(r.status, 201, r.corpo);
});

test('CADASTRO: com OUTRO e-mail é 403 — o endereço vaza, a titularidade não', async () => {
  /**
   * O identificador tem 128 bits e é inadivinhável, mas ele VIAJA: vai por
   * e-mail, fica no histórico, aparece num print. Quem o obtivesse antes de o
   * dono cadastrar a senha viraria o dono para sempre.
   */
  const helo = await assinantes.criar(registro, { email: 'helo@exemplo.com' });
  await assinantes.definirEstado(registro, helo.tenant, 'ativa');

  const r = await pedir({
    caminho: '/api/auth/registrar', metodo: 'POST', host: hostDe(helo.tenant),
    corpo: { email: 'invasor@exemplo.com', senha: SENHA },
  });
  assert.equal(r.status, 403);
  // E a resposta não diz QUAL é o e-mail certo — isso responderia "quem é o
  // dono deste tenant?" a quem só tem o endereço.
  assert.ok(!r.corpo.includes('helo@exemplo.com'), 'a recusa revelou o e-mail do titular');

  // O tenant continua sem dono, esperando a pessoa certa.
  const certo = await pedir({
    caminho: '/api/auth/registrar', metodo: 'POST', host: hostDe(helo.tenant),
    corpo: { email: helo.email, senha: SENHA },
  });
  assert.equal(certo.status, 201);
});

test('CADASTRO: assinatura PENDENTE não cria dono nenhum', async () => {
  const ivo = await assinantes.criar(registro, { email: 'ivo@exemplo.com' }); // nasce `pendente`
  const r = await pedir({
    caminho: '/api/auth/registrar', metodo: 'POST', host: hostDe(ivo.tenant),
    corpo: { email: ivo.email, senha: SENHA },
  });
  assert.equal(r.status, 402);
  assert.equal(r.json.assinatura, 'pendente');
});

// ---------------------------------------------------------------------------
// 5. O banco do assinante nasce preguiçosamente, e só para quem está no registro
// ---------------------------------------------------------------------------

/**
 * ⛔ Era `DISCO`, e media `fs.existsSync(dirDados/tenants/<t>/financas.db)`.
 * O que ele afirmava continua valendo, e a coisa afirmada mudou de matéria: o
 * banco de um assinante é um SCHEMA, e a pergunta é `schemaExiste`.
 *
 * ⚠️ E este caso deixou de ser decorativo. Enquanto media disco, ele ficava
 * verde enquanto `src/` **não criava schema nenhum** na primeira requisição —
 * o schema faltante resolvia em `util` pelo `search_path` e todo assinante
 * nesse estado dividia o mesmo banco (achado B-4). Medindo o schema, ele
 * reprova.
 */
test('SCHEMA: o banco do assinante nasce na PRIMEIRA requisição, não no webhook', async () => {
  const joana = await assinantes.criar(registro, { email: 'joana@exemplo.com' });
  nascidos.add(joana.tenant);
  await assinantes.definirEstado(registro, joana.tenant, 'ativa');

  assert.equal(await schemaExiste(joana.tenant), false, 'o schema nasceu antes de a pessoa aparecer');

  await pedir({ caminho: '/api/auth/estado', host: hostDe(joana.tenant) });

  assert.equal(await schemaExiste(joana.tenant), true, 'o schema não nasceu na primeira requisição');
});

test('SCHEMA: um tenant FORA do registro não faz nascer schema nenhum', async () => {
  // A ordem é a garantia: registro primeiro, schema depois. Inverter deixaria
  // qualquer `Host` bem-formado criar um schema no banco — e um `create schema`
  // por requisição forjada é negação de serviço contra a cota do projeto.
  const fantasma = 't11111111111111111111111111111111';
  await pedir({ caminho: '/api/auth/estado', host: hostDe(fantasma) });
  assert.equal(await schemaExiste(fantasma), false);
});

// ---------------------------------------------------------------------------
// DOC × CÓDIGO — a garantia escrita que o código não dava (ADR-0059 §5)
// ---------------------------------------------------------------------------

/**
 * O comentário de `subdominioDe` afirmava *"Recusa e NÃO normaliza…
 * `Alice.yfinnance.app` não vira `alice`"*, e a afirmação era FALSA:
 * `hostSemPorta` faz `toLowerCase()`, e `Host: TCE539….yf.local` resolve com
 * 200. Não era falha de segurança — resolve para o mesmo tenant, e nenhum
 * tenant com maiúscula pode existir —, mas uma garantia escrita que o código
 * não dá é pior que garantia nenhuma: alguém a usa como premissa depois.
 *
 * ⚠️ O caso `FORMA` acima já media o COMPORTAMENTO (caixa alta é aceita e
 * normalizada) e ficava verde com o comentário mentindo ao lado. Este mede a
 * PROSA, que é a metade que estava errada — é a única forma de o defeito 10 do
 * QA reprovar a suíte.
 *
 * O gate é estreito de propósito: recusa a frase que era falsa e exige a
 * palavra do mecanismo real. Não tenta julgar redação.
 */
test('DOC: o comentário de `subdominioDe` descreve a normalização de caixa que o código FAZ', () => {
  const fonte = fs.readFileSync(new URL('../src/http/tenants.mjs', import.meta.url), 'utf8');
  const marca = 'export function subdominioDe';
  const fim = fonte.indexOf(marca);
  assert.ok(fim > 0, 'não achei `subdominioDe` em src/http/tenants.mjs');
  const inicio = fonte.lastIndexOf('/**', fim);
  assert.ok(inicio > 0 && inicio < fim, '`subdominioDe` ficou sem bloco de documentação');
  const doc = fonte.slice(inicio, fim);

  assert.ok(
    !/N[ÃA]O normaliza/i.test(doc),
    'o comentário voltou a afirmar que `subdominioDe` NÃO normaliza — e `hostSemPorta` faz toLowerCase()',
  );
  assert.ok(
    /normaliza/i.test(doc) && /toLowerCase|caixa/i.test(doc),
    'o comentário parou de dizer que a caixa do Host é normalizada',
  );

  // E o comportamento descrito é o comportamento medido — as duas metades
  // conferidas no mesmo caso, que é o que faltava.
  assert.equal(subdominioDe(`ABC123.${DOMINIO}`, DOMINIO), 'abc123');
});
