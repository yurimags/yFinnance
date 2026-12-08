/**
 * Portão da EXCLUSÃO A PEDIDO DO TITULAR (Fase E, §5.2 — ADR-0047 §3).
 *
 * ⛔ `excluirAssinante` viveu três fases com teste verde e **zero chamadores em
 * produção** — medido na abertura da Fase E:
 *
 *     grep -rn "excluirAssinante" src/ servidor*.mjs
 *     src/provisionar.mjs:133:export function excluirAssinante(...)
 *
 * Uma ocorrência, e era a própria definição. É a armadilha 4 ("handler correto
 * não é handler alcançado") sobre a operação mais destrutiva do app.
 *
 * ## ⚠️ O que este arquivo mede que um teste de caminho felizeu não mediria
 *
 * Esta é a única rota do app que destrói dado de cliente por desenho, então o
 * caso que importa **não** é o 200: é cada uma das formas de chegar perto dela e
 * não apagar nada. Todo caso de recusa aqui confere o DISCO depois, porque um 400
 * devolvido depois de o `rmSync` ter rodado é exatamente o defeito que a rota
 * existe para não ter.
 *
 * ⚠️ `DELETE` NÃO é a barreira. Ele diz o que a requisição faz, não que alguém
 * quis fazê-la — a barreira é a frase de confirmação no corpo, mais o `tenant`
 * ecoado. Os dois casos que sabotam isso estão na seção 2.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import pg from 'pg';
import { setTimeout as esperar } from 'node:timers/promises';
import { abrir } from '../src/core/banco.mjs';
import { pool as poolPadrao, poolCoordenacao } from '../src/core/conexao.mjs';
import { opcoesTlsPg } from '../src/core/tls-pg.mjs';
import { criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { HOSPEDADO, SEGREDO_MINIMO } from '../src/core/modo.mjs';
import { PLATAFORMA, RETENCAO, SEM_ASSINATURA, SEM_ORIGEM, SEM_TOKEN } from '../src/http/rotas.mjs';
import { ROTAS } from '../src/http/api.mjs';
import { CONFIRMACAO_EXCLUSAO } from '../src/core/exclusao.mjs';
import { schemaExiste } from '../src/core/esquemas.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import { aplicarEvento } from '../src/cobranca.mjs';
import {
  registroMigrado, fecharBanco, prepararDeTeste, resolvedorDeTeste, fecharResolvedor,
} from './ajuda.mjs';

const DOMINIO = 'yfinnance.exemplo.com';
const SEGREDO_PROV = 'z'.repeat(SEGREDO_MINIMO);
const SENHA = 'uma senha bem longa 123';
const CAMINHO = '/api/assinante';

let servidor;
let porta;
let base;
let registro;
let resolvedor;
let contexto;

/**
 * ⛔ Os tenants que esta suíte fez nascer, para o `after` derrubar.
 *
 * Eles são SORTEADOS por `novoIdDeTenant` e têm forma de assinante real — não
 * carregam a marca `teste-`, e `npm run banco:limpar-testes` não os pega. Uma
 * suíte que não os derrube deixa dado no banco compartilhado para sempre.
 */
const nascidos = new Set();

before(async () => {
  registro = await registroMigrado();
  resolvedor = resolvedorDeTeste({ dominio: DOMINIO, registro });

  // O banco BASE: o schema de um assinante temporário, servido no domínio raiz.
  // Era `:memory:`, que em Postgres não quer dizer nada — e `prepararBanco` sem
  // `schema` cai no do REGISTRO, aplicando nele as migrations de assinante.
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
  porta = await escutar(servidor, 0);
  criado.ctx.porta = porta;
  contexto = criado.ctx;
});

after(async () => {
  await fecharResolvedor(resolvedor, nascidos);
  await fecharTudo(servidor, base.db);
  await fecharBanco(base.db);
  await fecharBanco(registro);
});

const hostDe = (tenant) => `${tenant}.${DOMINIO}`;

/**
 * ⛔ Era `fs.existsSync(caminhosDoTenant(...).dir)`. Em Postgres o dado do
 * assinante não é um diretório: é um SCHEMA. E a diferença que importa para
 * este arquivo é que a pergunta virou `async` — `assert.ok(schemaExiste(t))`
 * sem `await` recebe uma Promise, que é sempre verdadeira, e todo caso de
 * recusa daqui passaria mesmo se a rota tivesse apagado o banco.
 */
const existeOSchema = (tenant) => schemaExiste(tenant);

function pedir({ caminho = CAMINHO, metodo = 'DELETE', host, corpo, access, sinal } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { Host: host };
    if (metodo !== 'GET' && metodo !== 'HEAD') headers.Origin = `https://${host}`;
    if (access) headers.Authorization = `Bearer ${access}`;
    let dados;
    if (corpo !== undefined) {
      dados = JSON.stringify(corpo);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(dados);
    }
    const req = http.request({ host: ENDERECO, port: porta, path: caminho, method: metodo, headers, signal: sinal }, (res) => {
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

/** Um assinante ATIVO, com dono e uma conta bancária dentro — e o token dele. */
async function assinanteAtivo(email, nomeDaConta) {
  const a = await assinantes.criar(registro, { email });
  nascidos.add(a.tenant);
  await assinantes.definirEstado(registro, a.tenant, 'ativa');

  const r = await pedir({
    caminho: '/api/auth/registrar', metodo: 'POST', host: hostDe(a.tenant),
    corpo: { email: a.email, senha: SENHA, nome: 'Dono' },
  });
  assert.equal(r.status, 201, r.corpo);
  const access = r.json.access;

  const conta = await pedir({
    caminho: '/api/contas', metodo: 'POST', host: hostDe(a.tenant), access,
    corpo: { nome: nomeDaConta, tipo: 'conta_corrente' },
  });
  assert.equal(conta.status, 201, conta.corpo);
  assert.ok(await existeOSchema(a.tenant), 'a fixture não criou o schema do assinante');

  return { assinante: a, access };
}

const confirmacaoDe = (tenant) => ({ confirmacao: CONFIRMACAO_EXCLUSAO, tenant });

test('EXCLUSÃO: risco associado não impede delete e eventos de risco não ressuscitam conta', async () => {
 const {assinante:a,access}=await assinanteAtivo('risco-exclusao@example.invalid','Conta Sintética Risco');
 const anterior=contexto.buscarStripe;const modoAnterior=contexto.stripe.livemode;
 const config={chaveSecreta:'rk_test_ficticia',livemode:false,priceId:'price_x'};
 await registro.executar('update assinantes set stripe_customer_id=$1,stripe_subscription_id=$2 where tenant=$3',['cus_excluirrisco','sub_excluirrisco',a.tenant]);
 const buscar=async(url,opts)=>{
  if(url.includes('/charges/'))return Response.json({id:'ch_excluirrisco',livemode:false,customer:'cus_excluirrisco',invoice:'in_excluirrisco'});
  if(url.includes('/invoices/'))return Response.json({id:'in_excluirrisco',livemode:false,customer:'cus_excluirrisco',subscription:'sub_excluirrisco'});
  return Response.json({id:'sub_excluirrisco',livemode:false,customer:'cus_excluirrisco',status:opts.method==='DELETE'?'canceled':'active'});
 };
 const e={id:'evt_excluirrisco',type:'charge.refunded',created:Math.floor(Date.now()/1000),livemode:false,data:{object:{id:'ch_excluirrisco'}}};
 try {
  contexto.buscarStripe=buscar;contexto.stripe.livemode=false;
  await aplicarEvento(registro,e,{stripe:config,buscarStripe:buscar});
  assert.equal((await registro.um('select tenant from cobranca_riscos where event_id=$1',[e.id])).tenant,a.tenant);
  const r=await pedir({host:hostDe(a.tenant),access,corpo:confirmacaoDe(a.tenant)});assert.equal(r.status,200,r.corpo);
  assert.equal(await existeOSchema(a.tenant),false);assert.equal(await assinantes.porTenant(registro,a.tenant),null);
  assert.equal((await aplicarEvento(registro,e,{stripe:config,buscarStripe:buscar})).novo,false);
  await aplicarEvento(registro,{...e,id:'evt_excluirrisco_depois'},{stripe:config,buscarStripe:buscar});
  assert.equal((await registro.um('select tenant from cobranca_riscos where event_id=$1',['evt_excluirrisco_depois'])).tenant,null);
  assert.equal(await existeOSchema(a.tenant),false);assert.equal(await assinantes.porTenant(registro,a.tenant),null);
  assert.notEqual((await pedir({caminho:'/api/contas',metodo:'GET',host:hostDe(a.tenant),access})).status,200);
 }finally{contexto.buscarStripe=anterior;contexto.stripe.livemode=modoAnterior;}
});

// ---------------------------------------------------------------------------
// 1. O que o titular pediu, acontecendo
// ---------------------------------------------------------------------------

test('EXCLUSÃO: o titular apaga a própria conta — o schema sai, e a linha do registro também', async () => {
  const { assinante: a, access } = await assinanteAtivo('vai-embora@exemplo.com', 'Conta Que Some');

  const r = await pedir({ host: hostDe(a.tenant), access, corpo: confirmacaoDe(a.tenant) });
  assert.equal(r.status, 200, r.corpo);
  assert.equal(r.json.excluido, true);
  assert.equal(r.json.tenant, a.tenant);
  assert.equal(r.json.reversivel, false, 'a resposta não avisa que não há volta');

  // ⛔ O DISCO, não o corpo da resposta.
  assert.equal(await existeOSchema(a.tenant), false, 'a rota respondeu 200 e o schema continua no banco');
  assert.equal(await assinantes.porTenant(registro, a.tenant), null, 'a linha do registro sobreviveu — o schema ficaria órfão');
});

test('EXCLUSÃO: leituras que já resolveram a conta durante o DELETE recebem 404', async t => {
  const { assinante: a, access } = await assinanteAtivo('exclusao-leituras@exemplo.invalid', 'Conta para excluir');
  const controle = await assinanteAtivo('exclusao-controle@exemplo.invalid', 'Conta preservada');
  const host = hostDe(a.tenant);
  const sinal = AbortSignal.timeout(20_000);
  const lerContas = (host, access) => pedir({ caminho: '/api/contas', metodo: 'GET', host, access, sinal });
  const antes = await lerContas(host, access);
  assert.equal(antes.status, 200);
  assert.deepEqual(antes.json.contas.map(c => c.nome), ['Conta para excluir']);

  const caminhos = ['/api/auth/estado', '/api/contas', '/api/estado'];
  const chegaram = Promise.withResolvers();
  const retomar = Promise.withResolvers();
  const resolver = resolvedor.resolver.bind(resolvedor);
  let agendadas = 0;
  let resolveram = 0;

  // Essa barreira escolhe a ordem na fronteira HTTP/PG. O resolvedor consulta
  // o registro real, e cada leitura e o DELETE usam o mesmo roteador e banco.
  const fronteira = t.mock.method(resolvedor, 'resolver', async (hostname, ...args) => {
    const aguardar = hostname === host && agendadas < caminhos.length;
    if (aguardar) agendadas++;
    const conta = await resolver(hostname, ...args);
    if (aguardar) {
      if (++resolveram === caminhos.length) chegaram.resolve();
      await retomar.promise;
    }
    return conta;
  });

  const leituras = caminhos.map(caminho => pedir({ caminho, metodo: 'GET', host, access, sinal }));
  try {
    await Promise.race([
      chegaram.promise,
      ...leituras.map(leitura => leitura.then(() => assert.fail('leitura terminou antes da barreira'))),
    ]);
    const apagada = await pedir({ host, access, corpo: confirmacaoDe(a.tenant), sinal });
    assert.equal(apagada.status, 200, apagada.corpo);
    assert.equal(apagada.json.dados_apagados, true);
    assert.equal(await assinantes.porTenant(registro, a.tenant), null);
    assert.equal(await existeOSchema(a.tenant), false);

    retomar.resolve();
    const respostas = await Promise.all(leituras);
    t.diagnostic(JSON.stringify({ delete: apagada.status, leituras: respostas.map((r, i) => [caminhos[i], r.status]) }));
    const depois = await lerContas(host, access);
    assert.equal(depois.status, 404);
    const preservada = await lerContas(hostDe(controle.assinante.tenant), controle.access);
    assert.equal(preservada.status, 200);
    assert.deepEqual(preservada.json.contas.map(c => c.nome), ['Conta preservada']);
    for (const [i, resp] of respostas.entries()) {
      assert.equal(resp.status, 404, caminhos[i] + ': ' + resp.corpo);
      assert.deepEqual(resp.json, depois.json);
    }
  } finally {
    retomar.resolve();
    await Promise.allSettled(leituras);
    fronteira.mock.restore();
  }
});

test('EXCLUSÃO: uma leitura autenticada continua recebendo o mesmo 404 após o commit da exclusão', async t => {
  const { assinante: a, access } = await assinanteAtivo('exclusao-em-consulta@exemplo.invalid', 'Conta efêmera');
  const host = hostDe(a.tenant);
  const { preparado } = await resolvedor.resolver(host);
  const chegou = Promise.withResolvers();
  const retomar = Promise.withResolvers();
  const sinal = AbortSignal.timeout(20_000);
  const todos = preparado.db.todos.bind(preparado.db);
  const consulta = t.mock.method(preparado.db, 'todos', async (...args) => {
    chegou.resolve();
    await retomar.promise;
    return todos(...args);
  });

  const ler = () => pedir({ caminho: '/api/contas', metodo: 'GET', host, access, sinal });
  const pendente = ler();
  try {
    // A sessão já foi verificada quando o manipulador chama a consulta real.
    await Promise.race([chegou.promise, pendente.then(() => assert.fail('leitura terminou antes de consultar'))]);
    const apagada = await pedir({ host, access, corpo: confirmacaoDe(a.tenant), sinal });
    assert.equal(apagada.status, 200, apagada.corpo);
    retomar.resolve();

    const durante = await pendente;
    const depois = await ler();
    assert.equal(durante.status, 404, durante.corpo);
    assert.equal(depois.status, 404, depois.corpo);
    assert.deepEqual(durante.json, depois.json);
  } finally {
    retomar.resolve();
    await Promise.allSettled([pendente]);
    consulta.mock.restore();
  }
});

test('EXCLUSÃO: erro de leitura de uma conta ainda registrada continua sendo HTTP 500', async () => {
  const { assinante: a, access } = await assinanteAtivo('leitura-falha@exemplo.invalid', 'Conta existente');
  const host = hostDe(a.tenant);
  const ler = () => pedir({ caminho: '/api/contas', metodo: 'GET', host, access });
  assert.equal((await ler()).status, 200);
  const { preparado } = await resolvedor.resolver(host);
  await preparado.db.exec('ALTER VIEW contas RENAME TO contas_indisponivel_teste');
  try {
    const falha = await ler();
    assert.equal(falha.status, 500, falha.corpo);
    assert.equal(falha.json.tipo, 'ErroInterno');
    assert.ok(await assinantes.porTenant(registro, a.tenant));
    assert.ok(await existeOSchema(a.tenant));
  } finally {
    await preparado.db.exec('ALTER VIEW contas_indisponivel_teste RENAME TO contas');
  }
  assert.equal((await ler()).status, 200);
});


test('EXCLUSÃO: o DELETE aguarda o snapshot de estado e conclui sem deadlock', { timeout: 30_000 }, async t => {
  const { assinante: a, access } = await assinanteAtivo('estado-snapshot@exemplo.invalid', 'Conta efêmera');
  const host = hostDe(a.tenant);
  const { preparado } = await resolvedor.resolver(host);
  const pool = new pg.Pool({ ...opcoesTlsPg(process.env.DATABASE_URL), max: 2 });
  t.after(() => pool.end());
  const anterior = preparado.db;
  const db = abrir(anterior.schema, { pool });
  preparado.db = db;

  const sinal = AbortSignal.timeout(20_000);
  const ler = () => pedir({ caminho: '/api/estado', metodo: 'GET', host, access, sinal });
  const referencia = await ler();
  assert.equal(referencia.status, 200);

  const iniciou = Promise.withResolvers();
  const retomar = Promise.withResolvers();
  const todos = db.todos.bind(db);
  const consulta = t.mock.method(db, 'todos', async (sql, ...params) => {
    const linhas = await todos(sql, ...params);
    if (sql === 'select chave, valor from configuracoes order by chave') {
      iniciou.resolve();
      await retomar.promise;
    }
    return linhas;
  });
  const leitura = ler();
  let exclusao;
  try {
    await Promise.race([iniciou.promise, leitura.then(() => assert.fail('A leitura terminou antes da barreira'))]);
    let exclusaoTerminou = false;
    exclusao = pedir({ host, access, corpo: confirmacaoDe(a.tenant), sinal });
    exclusao.then(() => { exclusaoTerminou = true; }, () => { exclusaoTerminou = true; });
    let aguardavaSnapshot = false;
    for (let i = 0; i < 300 && !exclusaoTerminou; i++) {
      const { rows: [r] } = await poolPadrao().query(
        "select exists (select 1 from pg_locks where locktype='advisory' and not granted and mode='ExclusiveLock' and objsubid=1 and classid::bigint=((hashtextextended($1, 0)>>32)&4294967295) and objid::bigint=(hashtextextended($1, 0)&4294967295)) as aguarda",
        ['ciclo-tenant:' + a.tenant],
      );
      if (r.aguarda) { aguardavaSnapshot = true; break; }
      await esperar(10);
    }
    retomar.resolve();
    const [durante, apagada] = await Promise.all([leitura, exclusao]);
    const depois = await ler();

    t.diagnostic(JSON.stringify({ aguardavaSnapshot, leitura: durante.status, delete: apagada.status, depois: depois.status }));
    assert.equal(apagada.status, 200, apagada.corpo);
    assert.ok(aguardavaSnapshot, 'DELETE precisa aguardar a trava compartilhada do snapshot');
    assert.equal(durante.status, 200, durante.corpo);
    assert.deepEqual(durante.json.banco.linhas, referencia.json.banco.linhas);
    assert.equal(depois.status, 404);
    assert.equal(await existeOSchema(a.tenant), false);
    assert.equal(await assinantes.porTenant(registro, a.tenant), null);
  } finally {
    retomar.resolve();
    await Promise.allSettled([leitura, exclusao]);
    consulta.mock.restore();
    preparado.db = anterior;
  }
});


test('EXCLUSÃO: o estado libera o runtime enquanto aguarda um DELETE já iniciado', { timeout: 30_000 }, async t => {
  const { assinante: a, access } = await assinanteAtivo('estado-depois-exclusao@exemplo.invalid', 'Conta efêmera');
  const host = hostDe(a.tenant);
  const sinal = AbortSignal.timeout(20_000);
  const ler = () => pedir({ caminho: '/api/estado', metodo: 'GET', host, access, sinal });
  assert.equal((await ler()).status, 200);

  const adquiriu = Promise.withResolvers();
  const retomar = Promise.withResolvers();
  const query = pg.Client.prototype.query;
  const trava = t.mock.method(pg.Client.prototype, 'query', function (sql, ...args) {
    const resposta = query.call(this, sql, ...args);
    if (sql !== 'select pg_advisory_xact_lock(hashtextextended($1, 0))'
        || args[0]?.[0] !== 'ciclo-tenant:' + a.tenant) return resposta;
    return resposta.then(async resultado => {
      adquiriu.resolve();
      await retomar.promise;
      return resultado;
    });
  });
  const exclusao = pedir({ host, access, corpo: confirmacaoDe(a.tenant), sinal });
  let leitura;
  try {
    await Promise.race([adquiriu.promise, exclusao.then(() => assert.fail('O DELETE terminou antes da barreira'))]);
    let leituraTerminou = false;
    leitura = ler();
    leitura.then(() => { leituraTerminou = true; }, () => { leituraTerminou = true; });
    const coordenacao = poolCoordenacao();
    for (let i = 0; i < 300 && !leituraTerminou && coordenacao.waitingCount === 0; i++) await esperar(10);
    const fila = coordenacao.waitingCount;
    const runtime = poolPadrao();
    const runtimeLivre = runtime.idleCount === runtime.totalCount && runtime.waitingCount === 0;
    retomar.resolve();

    const [apagada, durante] = await Promise.all([exclusao, leitura]);
    const depois = await ler();
    t.diagnostic(JSON.stringify({ fila, runtimeLivre, delete: apagada.status, leitura: durante.status, depois: depois.status }));
    assert.equal(apagada.status, 200, apagada.corpo);
    assert.equal(fila, 1, 'a leitura precisa aguardar o ciclo de exclusão');
    assert.ok(runtimeLivre, 'a espera não pode reter o cliente do runtime');
    assert.equal(depois.status, 404);
    assert.equal(durante.status, 404, durante.corpo);
    assert.deepEqual(durante.json, depois.json);
  } finally {
    retomar.resolve();
    await Promise.allSettled([exclusao, leitura]);
    trava.mock.restore();
  }
});

test('EXCLUSÃO: o REENVIO não dá 500 — o subdomínio deixou de pertencer a alguém', async () => {
  /**
   * ⚠️ Não é idempotente, e a resposta ao segundo `DELETE` vem de mais acima que o
   * manipulador: `rotas.mjs` resolve o subdomínio contra o registro e não acha
   * ninguém. O que não podia acontecer era 500 — um cliente que reenvia por
   * timeout leria "erro do servidor" depois de a exclusão ter dado certo.
   */
  const { assinante: a, access } = await assinanteAtivo('reenvia@exemplo.com', 'Conta U');

  assert.equal((await pedir({ host: hostDe(a.tenant), access, corpo: confirmacaoDe(a.tenant) })).status, 200);

  const dupla = await pedir({ host: hostDe(a.tenant), access, corpo: confirmacaoDe(a.tenant) });
  assert.equal(dupla.status, 404, dupla.corpo);
  assert.ok(dupla.status < 500, 'o reenvio virou erro de servidor');
  // E o erro NÃO ecoa o identificador que veio do cliente (regra do `ErroDeTenant`).
  assert.ok(!dupla.corpo.includes(a.tenant), 'a recusa ecoou de volta o identificador enviado pelo cliente');
});

// ---------------------------------------------------------------------------
// 2. As duas provas de intenção — e o disco INTACTO depois de cada recusa
// ---------------------------------------------------------------------------

test('EXCLUSÃO: `DELETE` SEM corpo não apaga nada — 400, e o schema fica', async () => {
  /**
   * ⛔ A sabotagem que este caso vê: remover a exigência de confirmação e deixar
   * o método `DELETE` como única barreira. A suíte inteira ficaria verde — nenhum
   * outro caso manda um `DELETE` sem corpo nesta rota — e a rota passaria a apagar
   * a conta de quem explorasse a API com um cliente que dispara `DELETE`.
   */
  const { assinante: a, access } = await assinanteAtivo('sem-corpo@exemplo.com', 'Conta Intacta');

  const r = await pedir({ host: hostDe(a.tenant), access });
  assert.equal(r.status, 400, r.corpo);
  assert.equal(r.json.campo, 'confirmacao');
  assert.match(r.json.erro, new RegExp(CONFIRMACAO_EXCLUSAO), 'o erro não ensina o que enviar');

  assert.ok(await existeOSchema(a.tenant), 'um DELETE sem confirmação apagou o schema');
  assert.ok(await assinantes.porTenant(registro, a.tenant), 'um DELETE sem confirmação apagou a linha do registro');
});

test('EXCLUSÃO: a frase de confirmação é LITERAL — caixa diferente não vale', async () => {
  // Uma barreira anti-acidente que perdoa a forma não é barreira: ela passa a
  // depender de quem digitou, e o acidente que ela existe para pegar é
  // exatamente o de quem digitou por acaso.
  const { assinante: a, access } = await assinanteAtivo('caixa@exemplo.com', 'Conta T');

  for (const frase of ['apagar minha conta', 'Apagar Minha Conta', ' APAGAR MINHA CONTA ', 'sim', '']) {
    const r = await pedir({ host: hostDe(a.tenant), access, corpo: { confirmacao: frase, tenant: a.tenant } });
    assert.equal(r.status, 400, `"${frase}" foi aceita como confirmação`);
  }
  assert.ok(await existeOSchema(a.tenant));
});

test('EXCLUSÃO: o `tenant` do corpo tem de ser o DESTA conta', async () => {
  /**
   * ⚠️ Não é redundância do subdomínio: faz um `curl` copiado de outra sessão
   * falhar em vez de apagar a conta errada. O subdomínio diz QUAL banco; o corpo
   * prova que quem escreveu sabia qual.
   */
  const um = await assinanteAtivo('tenant-um@exemplo.com', 'Conta do Um');
  const dois = await assinanteAtivo('tenant-dois@exemplo.com', 'Conta do Dois');

  const r = await pedir({
    host: hostDe(um.assinante.tenant), access: um.access,
    corpo: confirmacaoDe(dois.assinante.tenant),
  });
  assert.equal(r.status, 400, r.corpo);
  assert.equal(r.json.campo, 'tenant');

  // ⛔ NENHUM dos dois foi apagado. Um `tenant` de corpo que virasse o ALVO da
  // exclusão seria a sabotagem do portal da Fase D outra vez (armadilha 22), e
  // pior: apagaria o banco de outra pessoa em vez de só o mostrar.
  assert.ok(await existeOSchema(um.assinante.tenant), 'a conta que pediu foi apagada apesar do 400');
  assert.ok(await existeOSchema(dois.assinante.tenant), 'o `tenant` do CORPO decidiu quem morre');
});

// ---------------------------------------------------------------------------
// 3. As barreiras que ela herdou, e que não podem ter sido afrouxadas
// ---------------------------------------------------------------------------

test('EXCLUSÃO: sem credencial não passa — ela não entrou em `SEM_TOKEN`', async () => {
  const { assinante: a } = await assinanteAtivo('sem-token@exemplo.com', 'Conta S');

  const r = await pedir({ host: hostDe(a.tenant), corpo: confirmacaoDe(a.tenant) });
  assert.equal(r.status, 401, r.corpo);
  assert.ok(await existeOSchema(a.tenant), 'uma requisição sem credencial apagou o schema');
});

test('EXCLUSÃO: o token de um NÃO apaga a conta de OUTRO', async () => {
  // O isolamento da Fase B: o subdomínio diz qual banco, o token diz se pode.
  // Numa rota destrutiva, esquecer o segundo é apagar a conta do vizinho.
  const um = await assinanteAtivo('vizinho-um@exemplo.com', 'Conta A');
  const dois = await assinanteAtivo('vizinho-dois@exemplo.com', 'Conta B');

  const r = await pedir({
    host: hostDe(dois.assinante.tenant), access: um.access,
    corpo: confirmacaoDe(dois.assinante.tenant),
  });
  assert.equal(r.status, 401, r.corpo);
  assert.ok(await existeOSchema(dois.assinante.tenant), 'o token de um assinante apagou o banco de outro');
});

test('EXCLUSÃO: sem `Origin` não passa — ela NÃO entrou em `SEM_ORIGEM`', async () => {
  const { assinante: a, access } = await assinanteAtivo('sem-origem@exemplo.com', 'Conta R');

  const r = await new Promise((resolve, reject) => {
    const dados = JSON.stringify(confirmacaoDe(a.tenant));
    const req = http.request({
      host: ENDERECO, port: porta, path: CAMINHO, method: 'DELETE',
      headers: {
        Host: hostDe(a.tenant),
        Authorization: `Bearer ${access}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(dados),
      },
    }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode }));
    });
    req.on('error', reject);
    req.write(dados);
    req.end();
  });

  assert.equal(r.status, 403, 'um DELETE sem Origin passou');
  assert.ok(await existeOSchema(a.tenant));
});

test('EXCLUSÃO: cancelado autenticado pode antecipar a exclusão com confirmação explícita', async () => {
  /**
   * ADR-0072 substitui a exigência de atendimento manual do ADR-0047 §3:
   * cancelamento não remove o direito de exclusão autenticada. As mesmas
   * guardas de sessão, tenant, Origin, frase e cancelamento remoto permanecem.
   */
  const { assinante: a, access } = await assinanteAtivo('cancelou@exemplo.com', 'Conta Q');
  await assinantes.definirEstado(registro, a.tenant, 'cancelada', { eventoEm: '2030-01-01T00:00:00.000Z' });

  const r = await pedir({ host: hostDe(a.tenant), access, corpo: confirmacaoDe(a.tenant) });
  assert.equal(r.status, 200, r.corpo);
  assert.equal(r.json.dados_apagados, true);
  assert.equal(await existeOSchema(a.tenant), false);
  assert.equal(await assinantes.porTenant(registro, a.tenant), null);
});

test('EXCLUSÃO: GET no caminho dá 405, não 404 — ela é mutação conhecida', async () => {
  const { assinante: a, access } = await assinanteAtivo('metodo@exemplo.com', 'Conta P');
  const r = await pedir({ host: hostDe(a.tenant), metodo: 'GET', access });
  assert.equal(r.status, 405, r.corpo);
  /**
   * ⚠️ O 405 sai de `avaliar` (`mutacaoConhecida`), e não do roteador — MEDIDO:
   * a mensagem é "esta rota altera estado e não aceita GET", e não a lista de
   * métodos que o roteador montaria. A primeira versão deste caso exigia
   * `/DELETE/` no texto, por raciocínio, e reprovou. O portão estava certo e a
   * minha expectativa estava errada (armadilha 8): o que o app promete aqui é o
   * STATUS, e a rota nunca chega a ser escolhida.
   */
  assert.match(r.json.erro, /GET/);
  assert.ok(await existeOSchema(a.tenant));
});

// ---------------------------------------------------------------------------
// 4. A pertinência: ela não entrou em nenhum dos cinco conjuntos
// ---------------------------------------------------------------------------

test('EXCLUSÃO: `/api/assinante` existe em ROTAS e está FORA dos cinco conjuntos', () => {
  /**
   * ⚠️ A propriedade é afirmada aqui; a LISTA pretendida de cada conjunto tem UM
   * dono, e não é este arquivo (armadilha 24). `SEM_TOKEN` e `SEM_ASSINATURA` são
   * cravados em `allowlist.test.mjs`, `PLATAFORMA` e `SEM_ORIGEM` em
   * `webhook.test.mjs`, `RETENCAO` em `retencao.test.mjs`. O que este caso diz é
   * só: a rota nova não entrou em nenhum deles.
   */
  const declaradas = new Set(ROTAS.map((r) => r.padraoOriginal ?? r.caminho).filter((c) => typeof c === 'string'));
  assert.ok(declaradas.has(CAMINHO), `${CAMINHO} não está declarada em ROTAS`);

  for (const [nome, conjunto] of [
    ['SEM_TOKEN', SEM_TOKEN], ['SEM_ASSINATURA', SEM_ASSINATURA],
    ['RETENCAO', RETENCAO], ['PLATAFORMA', PLATAFORMA], ['SEM_ORIGEM', SEM_ORIGEM],
  ]) {
    assert.ok(!conjunto.has(CAMINHO), `${CAMINHO} entrou em ${nome} — a rota mais destrutiva do app foi afrouxada`);
  }

  // E o método é só um: um `POST /api/assinante` que também apagasse seria uma
  // segunda porta para a mesma destruição, com uma regra a mais para divergir.
  const metodos = ROTAS.filter((r) => r.caminho === CAMINHO).map((r) => r.metodo);
  assert.deepEqual(metodos, ['DELETE']);
});
