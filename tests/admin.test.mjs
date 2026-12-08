/**
 * Portão da ADMINISTRAÇÃO da plataforma (ADR-0057).
 *
 * ⛔ O caso mais importante deste arquivo é `NEGAÇÃO: o token do TITULAR não abre
 * nenhuma rota de admin`. Ele mede a propriedade que o resto do sistema não
 * mede em lugar nenhum: as duas identidades — dono de um assinante e operador da
 * plataforma — vivem em bancos diferentes, em tabelas diferentes, com formatos
 * de credencial diferentes, e a única prova de que elas não se encontram é
 * alguém tentar atravessar de uma para a outra.
 *
 * A lista de rotas do recíproco é DERIVADA de `ROTAS`, nunca escrita à mão: uma
 * lista curada envelhece na primeira rota nova e passa a ratificar o furo em vez
 * de pegá-lo. É a mesma disciplina de `tests/allowlist.test.mjs`.
 *
 * ## O segundo tema: a armadilha 4
 *
 * `temAcesso` viveu a Fase B inteira com teste verde e ZERO consumidores. As
 * escritas de admin correm o mesmo risco em dobro — trocar um plano que ninguém
 * aplica, suspender alguém que continua entrando. Por isso os casos de plano,
 * licença e suspensão NÃO param no 200 da rota de admin: cada um vai conferir,
 * pela porta do TITULAR, que o efeito chegou. É o que separa "a coluna mudou" de
 * "o produto mudou".
 *
 * ## O que este arquivo NÃO pega
 *
 *   - a interface (`src/web/admin.js`). Nenhum teste deste projeto abre
 *     navegador, e este não inventa um;
 *   - a troca de plano no STRIPE — ela não acontece, é declarada fora de escopo
 *     em `docs/admin.md`, e o caso `PLANO` afirma o campo que diz isso na
 *     resposta em vez de deixar a ausência parecer um esquecimento;
 *   - o limite de `transacoes`, que existe em `PLANOS` e não é aplicado em rota
 *     nenhuma. O caso `LIMITE` mede o de `contas`, que é o aplicado, e o caso
 *     `LIMITE: o inventário do que é aplicado` crava a lista para que o dia em
 *     que o segundo entrar seja um dia em que alguém decidiu.
 *
 * ## ⛔ O que a migração para Postgres mudou nesta suíte (O.3)
 *
 * `admins`, `admin_sessoes` e `admin_auditoria` vivem no schema `registro`, e
 * não no schema de assinante nenhum — por isso o fixture é `registroMigrado()`
 * e **nunca** `bancoMigrado()`. Os dois criam schema temporário; o que muda é
 * qual diretório de migration foi aplicado, e aplicar o errado deixaria a suíte
 * procurando `admins` num schema que só tem `transacoes`.
 *
 * ⚠️ E os schemas dos ASSINANTES criados aqui nascem de verdade, pela primeira
 * requisição de cada um. Eles não somem com o handle: o `after` os derruba um a
 * um, porque um `drop schema` que não roda deixa lixo no banco compartilhado de
 * desenvolvimento (ver o cabeçalho de `tests/ajuda.mjs`).
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { prepararTenant, criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { HOSPEDADO, SEGREDO_MINIMO } from '../src/core/modo.mjs';
import { ADMIN_PREFIXO, ADMIN_SEM_SESSAO, LIMITES_POR_ROTA, SEM_TOKEN, SEM_ASSINATURA, PLATAFORMA } from '../src/http/rotas.mjs';
import { ROTAS } from '../src/http/api.mjs';
import { criarSchema, dropSchema, schemaExiste } from '../src/core/esquemas.mjs';
import {
  bancoMigrado, registroMigrado, fecharBanco, prepararDeTeste, resolvedorDeTeste, fecharResolvedor,
} from './ajuda.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import * as admins from '../src/dominio/admin.mjs';
import { registrar_ } from '../src/dominio/auth.mjs';
import { varrerRetencao } from '../src/manutencao.mjs';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOMINIO = 'yfinnance.exemplo.com';
const SEGREDO_PROV = 'z'.repeat(SEGREDO_MINIMO);
const SENHA = 'uma senha bem longa 123';
const SENHA_ADMIN = 'senha do operador 4242';
const EMAIL_ADMIN = 'operador@exemplo.com';

let servidor;
let ctx;
let porta;
let base;
let registro;
let resolvedor;
let dirTemp;
let alice;
let bruno;
let sessaoAdmin;

/**
 * ⛔ O REGISTRO É TEMPORÁRIO, e antes da Fase Q era o GLOBAL.
 *
 * `assinantes.abrirRegistro(dirTemp)` ignorava o argumento — ele é da era do
 * disco — e abria o schema `registro` do banco de desenvolvimento, que é de
 * todo mundo. Consequência medida: `alice@exemplo.com` sobrevivia de uma rodada
 * para a outra, e as 21 falhas deste arquivo eram todas a MESMA,
 * `já existe assinante com este e-mail`, no `before`.
 */
before(async () => {
  dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-admin-'));
  registro = await registroMigrado();

  alice = await assinantes.criar(registro, { email: 'alice@exemplo.com' });
  bruno = await assinantes.criar(registro, { email: 'bruno@exemplo.com' });
  for (const a of [alice, bruno]) await assinantes.definirEstado(registro, a.tenant, 'ativa');

  // O operador nasce pelo MESMO caminho do bootstrap: hash pronto, nunca senha.
  await admins.criar(registro, { email: EMAIL_ADMIN, senhaHash: admins.formatarHash(SENHA_ADMIN), nome: 'Operador' });

  resolvedor = resolvedorDeTeste({ dominio: DOMINIO, registro });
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

  const r = await pedir({ caminho: '/api/admin/login', metodo: 'POST', corpo: { email: EMAIL_ADMIN, senha: SENHA_ADMIN } });
  assert.equal(r.status, 200, `o operador não conseguiu entrar: ${r.corpo}`);
  sessaoAdmin = r.json.token;
});

after(async () => {
  // ⛔ Os tenants aqui são SORTEADOS, com forma de assinante real: nenhuma
  // limpeza por marca os alcança. Quem os derruba é esta linha.
  await fecharResolvedor(resolvedor, [alice?.tenant, bruno?.tenant]);
  await fecharTudo(servidor, base.db);
  await fecharBanco(base.db);
  await fecharBanco(registro);
  fs.rmSync(dirTemp, { recursive: true, force: true });
});

const hostDe = (tenant) => `${tenant}.${DOMINIO}`;

/**
 * ⚠️ O default de `host` é o DOMÍNIO RAIZ, e é onde o painel vive. As rotas de
 * assinante deste arquivo passam o subdomínio à mão — o inverso do que
 * `tests/multiassinante.test.mjs` faz, e é o inverso certo: lá o assunto é o
 * assinante, aqui é a plataforma.
 */
function pedir({ caminho, metodo = 'GET', host = DOMINIO, corpo, bearer } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { Host: host };
    if (metodo !== 'GET' && metodo !== 'HEAD') headers.Origin = `https://${host}`;
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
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

const comoAdmin = (opcoes) => pedir({ ...opcoes, bearer: sessaoAdmin });

/** Cria (ou reencontra) o dono daquele assinante e devolve o access token dele. */
async function virarDono(a) {
  const r = await pedir({
    caminho: '/api/auth/registrar', metodo: 'POST', host: hostDe(a.tenant),
    corpo: { email: a.email, senha: SENHA, nome: 'Dono' },
  });
  if (r.status === 201) return r.json.access;
  assert.equal(r.status, 409, `não consegui criar nem reconhecer o dono: ${r.corpo}`);
  const entrada = await pedir({
    caminho: '/api/auth/login', metodo: 'POST', host: hostDe(a.tenant),
    corpo: { email: a.email, senha: SENHA },
  });
  assert.ok(entrada.json?.access, `não consegui entrar: ${entrada.corpo}`);
  return entrada.json.access;
}

/** As rotas de admin declaradas, com `:param` trocado por um tenant de verdade. */
const rotasDeAdmin = (tenant) => ROTAS
  .map((r) => ({ metodo: r.metodo, caminho: String(r.padraoOriginal ?? r.caminho) }))
  .filter((r) => r.caminho.startsWith(ADMIN_PREFIXO))
  .map((r) => ({ ...r, concreto: r.caminho.replace(':tenant', tenant) }));

// ---------------------------------------------------------------------------
// 1. Negação — o recíproco, derivado de ROTAS
// ---------------------------------------------------------------------------

test('sanidade: existem rotas de admin a medir, e o operador entrou', () => {
  assert.ok(rotasDeAdmin(alice.tenant).length >= 8, 'a amostra tem de conter as rotas do painel');
  assert.ok(typeof sessaoAdmin === 'string' && sessaoAdmin.length > 20, 'o token de sessão de admin não veio');
});

test('NEGAÇÃO: sem credencial nenhuma, toda rota de admin responde 401', async () => {
  const vazaram = [];
  for (const r of rotasDeAdmin(alice.tenant)) {
    if (ADMIN_SEM_SESSAO.has(r.caminho)) continue; // o login é onde a sessão nasce
    const resp = await pedir({ caminho: r.concreto, metodo: r.metodo, corpo: r.metodo === 'GET' ? undefined : {} });
    if (resp.status !== 401) vazaram.push(`${r.metodo} ${r.caminho} -> ${resp.status}`);
  }
  assert.deepEqual(vazaram, [], `rota de admin sem exigir sessão:\n${vazaram.join('\n')}`);
});

/**
 * ⛔ O CASO QUE VALE. Um titular autenticado — com access token válido, emitido
 * por este processo, para um assinante ATIVO — não abre nada do painel.
 *
 * ⚠️ E ele é medido nos DOIS endereços. No domínio raiz, porque é onde o painel
 * vive; no subdomínio dele, porque é o endereço em que o token DELE é válido, e
 * é lá que um `fetch` copiado da aba aberta iria parar. Medir só o primeiro
 * deixaria passar exatamente a tentativa mais provável.
 */
test('NEGAÇÃO: o token do TITULAR não abre nenhuma rota de admin', async () => {
  const token = await virarDono(alice);

  const vazaram = [];
  for (const r of rotasDeAdmin(alice.tenant)) {
    if (ADMIN_SEM_SESSAO.has(r.caminho)) continue;
    for (const host of [DOMINIO, hostDe(alice.tenant)]) {
      const resp = await pedir({
        caminho: r.concreto, metodo: r.metodo, host, bearer: token,
        corpo: r.metodo === 'GET' ? undefined : {},
      });
      // 401 no raiz (não é sessão de admin). No subdomínio, 401 também: o
      // middleware roda depois do entitlement e o assinante está ativo.
      if (resp.status !== 401) vazaram.push(`${r.metodo} ${r.caminho} @${host} -> ${resp.status} ${resp.corpo}`);
    }
  }
  assert.deepEqual(vazaram, [], `o token do titular abriu o painel:\n${vazaram.join('\n')}`);
});

test('NEGAÇÃO: senha errada não abre sessão, e a mensagem não diz qual metade errou', async () => {
  const r = await pedir({ caminho: '/api/admin/login', metodo: 'POST', corpo: { email: EMAIL_ADMIN, senha: 'errada errada' } });
  assert.equal(r.status, 401);
  assert.match(r.json.erro, /e-mail ou senha/i, 'a mensagem distinguiu e-mail de senha');

  const inexistente = await pedir({ caminho: '/api/admin/login', metodo: 'POST', corpo: { email: 'ninguem@exemplo.com', senha: SENHA_ADMIN } });
  assert.equal(inexistente.status, 401);
  assert.equal(inexistente.json.erro, r.json.erro, 'e-mail inexistente respondeu diferente de senha errada');
});

test('NEGAÇÃO: sessão encerrada para de valer IMEDIATAMENTE', async () => {
  const entrada = await pedir({ caminho: '/api/admin/login', metodo: 'POST', corpo: { email: EMAIL_ADMIN, senha: SENHA_ADMIN } });
  const token = entrada.json.token;

  assert.equal((await pedir({ caminho: '/api/admin/eu', bearer: token })).status, 200);
  assert.equal((await pedir({ caminho: '/api/admin/logout', metodo: 'POST', bearer: token })).status, 200);

  // A propriedade que o access token do titular NÃO tem: revogação agora, não
  // em 15 minutos. É a razão inteira de a sessão de admin ter estado.
  const depois = await pedir({ caminho: '/api/admin/eu', bearer: token });
  assert.equal(depois.status, 401, 'a sessão encerrada continuou valendo');
});

test('PORTÃO: o prefixo de admin não entrou em nenhum dos conjuntos de afrouxamento', () => {
  /**
   * ⚠️ O dono da pertinência de cada conjunto é a suíte dele — este caso não
   * reescreve nenhuma das listas (seria a armadilha 24, a segunda lista que
   * envelhece calada). O que ele afirma é o RECÍPROCO para o prefixo novo:
   * nenhuma rota de admin herdou dispensa de credencial, de assinatura ou de
   * `Origin`.
   */
  for (const r of rotasDeAdmin('t0')) {
    assert.ok(!SEM_TOKEN.has(r.caminho), `${r.caminho} dispensou credencial`);
    assert.ok(!SEM_ASSINATURA.has(r.caminho), `${r.caminho} entrou em SEM_ASSINATURA`);
    assert.ok(!PLATAFORMA.has(r.caminho), `${r.caminho} herdou as quatro exceções do webhook`);
  }
});

test('PORTÃO: mutação de admin sem `Origin` é recusada', async () => {
  // A camada 5 vale igual aqui: o painel é uma página de navegador, e uma aba de
  // outra origem não pode disparar uma suspensão.
  const r = await new Promise((resolve, reject) => {
    const dados = JSON.stringify({ motivo: 'x' });
    const req = http.request({
      host: ENDERECO,
      port: porta,
      path: `/api/admin/assinantes/${bruno.tenant}/suspender`,
      method: 'POST',
      headers: {
        Host: DOMINIO,
        Authorization: `Bearer ${sessaoAdmin}`,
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
  assert.equal(r.status, 403, 'mutação de admin passou sem Origin');
});

// ---------------------------------------------------------------------------
// 2. Leitura: lista, filtros, paginação e ficha
// ---------------------------------------------------------------------------

test('LISTA: busca, filtro e paginação, com o total conferindo com o filtro', async () => {
  const todos = await comoAdmin({ caminho: '/api/admin/assinantes' });
  assert.equal(todos.status, 200, todos.corpo);
  assert.ok(todos.json.total >= 2, 'a lista tem de trazer os assinantes do fixture');

  const porEmail = await comoAdmin({ caminho: '/api/admin/assinantes?busca=alice' });
  assert.equal(porEmail.json.total, 1, `a busca por e-mail devolveu ${porEmail.json.total}`);
  assert.equal(porEmail.json.itens[0].tenant, alice.tenant);

  const porTenant = await comoAdmin({ caminho: `/api/admin/assinantes?busca=${bruno.tenant.slice(0, 8)}` });
  assert.equal(porTenant.json.total, 1, 'a busca não casou o tenant');

  const semNinguem = await comoAdmin({ caminho: '/api/admin/assinantes?estado=cancelada&busca=alice' });
  assert.equal(semNinguem.json.total, 0);
  assert.deepEqual(semNinguem.json.itens, []);

  // ⛔ O total acompanha o FILTRO. Um `count(*)` da tabela inteira prometeria
  // páginas que não existem, e o operador concluiria que sumiram assinantes.
  const pagina = await comoAdmin({ caminho: '/api/admin/assinantes?tamanho=1&pagina=1' });
  assert.equal(pagina.json.itens.length, 1);
  assert.equal(pagina.json.tamanho, 1);
  assert.ok(pagina.json.paginas >= 2, 'com tamanho 1 e dois assinantes tem de haver 2+ páginas');

  const segunda = await comoAdmin({ caminho: '/api/admin/assinantes?tamanho=1&pagina=2' });
  assert.notEqual(segunda.json.itens[0].tenant, pagina.json.itens[0].tenant, 'a página 2 repetiu a 1');

  const filtroInvalido = await comoAdmin({ caminho: '/api/admin/assinantes?estado=inventado' });
  assert.equal(filtroInvalido.status, 400, 'estado desconhecido tem de ser recusado, não ignorado');
});

test('FICHA: o detalhe traz plano, licença, uso e último acesso — e nenhum caminho de disco', async () => {
  await virarDono(bruno);
  // Um lançamento pela porta do titular, para o uso não ser todo zero.
  const token = await virarDono(bruno);
  const conta = await pedir({
    caminho: '/api/contas', metodo: 'POST', host: hostDe(bruno.tenant), bearer: token,
    corpo: {
      nome: 'Conta Sintética', tipo: 'conta_corrente', instituicao: 'Banco Sintético',
      saldo_inicial_centavos: 0, data_saldo_inicial: '2026-01-01',
    },
  });
  assert.equal(conta.status, 201, conta.corpo);

  const r = await comoAdmin({ caminho: `/api/admin/assinantes/${bruno.tenant}` });
  assert.equal(r.status, 200, r.corpo);

  assert.equal(r.json.assinante.tenant, bruno.tenant);
  assert.equal(r.json.assinante.plano, 'essencial', 'o plano padrão da migration 003 não chegou');
  assert.equal(r.json.assinante.tem_acesso, true);
  assert.ok(r.json.assinante.criado_em, 'a data de criação tem de estar na ficha');

  assert.equal(r.json.uso.disponivel, true, `o uso não foi lido: ${JSON.stringify(r.json.uso)}`);
  assert.ok(r.json.uso.contas >= 1, 'a conta criada não apareceu no uso');
  assert.ok(r.json.uso.bytes > 0, 'o tamanho do banco veio zero');
  assert.ok(r.json.uso.ultimo_acesso_em, 'o último acesso do titular não chegou à ficha');

  /**
   * ⛔ A ficha abre o banco de um cliente — é o ÚNICO ponto do painel que o faz,
   * e portanto o único que teria caminho absoluto a vazar num corpo 2xx. É a
   * mesma propriedade de `tests/vazamento-caminho.test.mjs`, medida aqui porque
   * a varredura de lá não tem credencial de operador (ver `ehAdmin`, em
   * `infra/medir-caminhos-resposta.mjs`).
   */
  const raiz = dirTemp.replace(/\\/g, '\\\\');
  assert.ok(!r.corpo.includes(raiz), `a ficha carrega o caminho do volume: ${r.corpo.slice(0, 300)}`);
  assert.ok(!r.corpo.includes(dirTemp.split(path.sep).join('/')), 'a ficha carrega o caminho com barra normal');

  // Quem nunca abriu o app não tem banco, e a ficha diz isso em vez de mentir
  // zero — zero seria indistinguível de "entrou e não usou".
  const carla = await assinantes.criar(registro, { email: 'carla@exemplo.com' });
  const nova = await comoAdmin({ caminho: `/api/admin/assinantes/${carla.tenant}` });
  assert.equal(nova.json.uso.disponivel, false);
  assert.match(nova.json.uso.motivo, /ainda não abriu/i);

  const fantasma = await comoAdmin({ caminho: '/api/admin/assinantes/t0000000000000000000000000000000' });
  assert.equal(fantasma.status, 404);
});

// ---------------------------------------------------------------------------
// 3. Escrita — e o efeito conferido pela porta do TITULAR
// ---------------------------------------------------------------------------

test('PLANO: a troca vale, aparece na ficha e diz que o Stripe NÃO foi tocado', async () => {
  const r = await comoAdmin({
    caminho: `/api/admin/assinantes/${alice.tenant}/plano`, metodo: 'PUT',
    corpo: { plano: 'profissional', motivo: 'upgrade combinado por e-mail' },
  });
  assert.equal(r.status, 200, r.corpo);
  assert.equal(r.json.assinante.plano, 'profissional');
  assert.equal(r.json.assinante.limites.contas, assinantes.PLANOS.profissional.limites.contas);
  assert.deepEqual(r.json.mudou.plano, { de: 'essencial', para: 'profissional' });

  // ⚠️ O campo existe para que quem opera pela API não descubra a divergência
  // por conta própria. Ver o cabeçalho da rota e `docs/admin.md`.
  assert.equal(r.json.stripe_nao_alterado, true, 'a resposta deixou de declarar que o Stripe não mudou');

  const depois = await comoAdmin({ caminho: `/api/admin/assinantes/${alice.tenant}` });
  assert.equal(depois.json.assinante.plano, 'profissional');

  const invalido = await comoAdmin({
    caminho: `/api/admin/assinantes/${alice.tenant}/plano`, metodo: 'PUT', corpo: { plano: 'ouro' },
  });
  assert.equal(invalido.status, 400, 'plano inexistente foi aceito');
  assert.equal(invalido.json.campo, 'plano');

  // E de volta, para não deixar estado atravessado para os casos seguintes.
  await comoAdmin({
    caminho: `/api/admin/assinantes/${alice.tenant}/plano`, metodo: 'PUT', corpo: { plano: 'essencial' },
  });
});

/**
 * ⛔ O EFEITO IMEDIATO NOS LIMITES — a metade que separa "a coluna mudou" de "o
 * produto mudou".
 *
 * Sem este caso, trocar de plano seria trocar um rótulo: o painel mostraria
 * `Essencial`, a fatura cobraria `Essencial`, e o app entregaria `Ilimitado`.
 * É a armadilha 4 — a regra que existe, tem teste, e nenhum consumidor.
 */
test('LIMITE: o downgrade barra a criação de conta na requisição SEGUINTE', async () => {
  const dinah = await assinantes.criar(registro, { email: 'dinah@exemplo.com' });
  await assinantes.definirEstado(registro, dinah.tenant, 'ativa');
  await comoAdmin({
    caminho: `/api/admin/assinantes/${dinah.tenant}/plano`, metodo: 'PUT', corpo: { plano: 'ilimitado' },
  });

  const token = await virarDono(dinah);
  const criarConta = (n) => pedir({
    caminho: '/api/contas', metodo: 'POST', host: hostDe(dinah.tenant), bearer: token,
    corpo: {
      nome: `Conta ${n}`, tipo: 'conta_corrente', instituicao: 'Banco Sintético',
      saldo_inicial_centavos: 0, data_saldo_inicial: '2026-01-01',
    },
  });

  const teto = assinantes.PLANOS.essencial.limites.contas;
  for (let i = 0; i < teto; i += 1) {
    const r = await criarConta(i);
    assert.equal(r.status, 201, `a criação ${i} falhou no plano ilimitado: ${r.corpo}`);
  }

  // Ainda ilimitado: a de número `teto + 1` passa.
  const excedente = await criarConta('extra');
  assert.equal(excedente.status, 201, 'o plano ilimitado barrou uma conta');

  // O downgrade, e NENHUM reinício entre ele e a próxima requisição do cliente.
  const troca = await comoAdmin({
    caminho: `/api/admin/assinantes/${dinah.tenant}/plano`, metodo: 'PUT', corpo: { plano: 'essencial' },
  });
  assert.equal(troca.status, 200, troca.corpo);

  const barrada = await criarConta('depois-do-downgrade');
  assert.equal(barrada.status, 402, `o limite do plano não foi aplicado: ${barrada.corpo}`);
  assert.equal(barrada.json.plano, 'essencial');
  assert.equal(barrada.json.limite, teto);
  assert.ok(barrada.json.atual >= teto, 'o corpo do erro não diz quantas contas existem');

  // A sessão do titular NÃO foi derrubada: leitura continua funcionando.
  const leitura = await pedir({ caminho: '/api/contas', host: hostDe(dinah.tenant), bearer: token });
  assert.equal(leitura.status, 200, 'o downgrade derrubou a leitura do cliente');
});

test('LIMITE: o inventário do que é REALMENTE aplicado tem exatamente esta entrada', () => {
  /**
   * ⚠️ `PLANOS` publica dois limites e `LIMITES_POR_ROTA` aplica UM. A diferença
   * é declarada em `docs/admin.md`, e este caso é o portão dela: no dia em que o
   * segundo for aplicado, isto reprova, e a reprovação é o pedido de uma decisão
   * — não um teste a amansar.
   */
  assert.deepEqual([...LIMITES_POR_ROTA.keys()], ['POST /api/contas']);
  assert.deepEqual(
    Object.keys(assinantes.PLANOS.essencial.limites).sort(),
    ['contas', 'transacoes'],
    'os limites publicados mudaram; reveja o que é aplicado',
  );
});

test('LICENÇA: estender soma, renovar reconta, revogar FECHA a porta do titular', async () => {
  const elias = await assinantes.criar(registro, { email: 'elias@exemplo.com' });
  await assinantes.definirEstado(registro, elias.tenant, 'ativa');
  const token = await virarDono(elias);

  assert.equal((await pedir({ caminho: '/api/estado', host: hostDe(elias.tenant), bearer: token })).status, 200);

  const dias = (n) => comoAdmin({
    caminho: `/api/admin/assinantes/${elias.tenant}/licenca`, metodo: 'PUT', corpo: { acao: 'estender', dias: n },
  });

  const primeira = await dias(30);
  assert.equal(primeira.status, 200, primeira.corpo);
  assert.ok(primeira.json.assinante.licenca_inicio, 'a primeira concessão não gravou o início');
  const fim1 = Date.parse(primeira.json.assinante.licenca_fim);

  const segunda = await dias(30);
  const fim2 = Date.parse(segunda.json.assinante.licenca_fim);
  assert.ok(fim2 - fim1 > 29 * 86400_000, 'estender não somou ao prazo que já existia');
  assert.equal(
    segunda.json.assinante.licenca_inicio, primeira.json.assinante.licenca_inicio,
    'o início da vigência foi reescrito — ele responde "desde quando", e não pode mudar',
  );

  // Renovar reconta a partir de AGORA, então encurta um prazo de 60 dias.
  const renovada = await comoAdmin({
    caminho: `/api/admin/assinantes/${elias.tenant}/licenca`, metodo: 'PUT', corpo: { acao: 'renovar', dias: 10 },
  });
  assert.ok(Date.parse(renovada.json.assinante.licenca_fim) < fim2, 'renovar somou em vez de recontar');

  // Com licença válida o titular continua entrando.
  assert.equal((await pedir({ caminho: '/api/estado', host: hostDe(elias.tenant), bearer: token })).status, 200);

  const revogada = await comoAdmin({
    caminho: `/api/admin/assinantes/${elias.tenant}/licenca`, metodo: 'PUT',
    corpo: { acao: 'revogar', motivo: 'contrato encerrado' },
  });
  assert.equal(revogada.status, 200, revogada.corpo);
  assert.equal(revogada.json.assinante.tem_acesso, false, 'a ficha ainda diz que ele tem acesso');

  /**
   * ⛔ A metade que importa: a porta do TITULAR fechou, e fechou com 402 — o
   * status que a interface usa para oferecer cobrança, e não 403, que mandaria
   * a pessoa fazer login de novo para nada. A assinatura no Stripe continua
   * `ativa`; quem barra é a licença.
   */
  const barrado = await pedir({ caminho: '/api/estado', host: hostDe(elias.tenant), bearer: token });
  assert.equal(barrado.status, 402, `a revogação não fechou a porta: ${barrado.corpo}`);
  assert.equal(barrado.json.assinatura, 'ativa', 'o estado do Stripe foi alterado pela revogação');

  const semDias = await comoAdmin({
    caminho: `/api/admin/assinantes/${elias.tenant}/licenca`, metodo: 'PUT', corpo: { acao: 'estender', dias: 0 },
  });
  assert.equal(semDias.status, 400);
  assert.equal(semDias.json.campo, 'dias');

  const acaoInvalida = await comoAdmin({
    caminho: `/api/admin/assinantes/${elias.tenant}/licenca`, metodo: 'PUT', corpo: { acao: 'apagar' },
  });
  assert.equal(acaoInvalida.status, 400);
});

test('CORTESIA: o administrador concede, estende e revoga acesso sem alterar a cobrança', async () => {
  const conta = await assinantes.criar(registro, { email: 'cortesia@exemplo.com' });
  const caminho = '/api/admin/assinantes/' + conta.tenant + '/licenca';
  const acao = (nome, dias) => comoAdmin({ caminho, metodo: 'PUT', corpo: { acao: nome, dias, motivo: 'Cortesia de teste' } });
  const concedida = await acao('conceder', 7);
  assert.equal(concedida.status, 200, concedida.corpo);
  assert.equal(concedida.json.assinante.estado, 'pendente');
  assert.equal(concedida.json.assinante.tem_acesso, true);
  const fimInicial = Date.parse(concedida.json.assinante.cortesia_ate);
  const token = await virarDono(conta);
  const consultar = () => pedir({ caminho: '/api/estado', host: hostDe(conta.tenant), bearer: token });
  assert.equal((await consultar()).status, 200);
  const estendida = await acao('estender', 3);
  assert.equal(Date.parse(estendida.json.assinante.cortesia_ate) - fimInicial, 3 * 86400_000);
  assert.equal(assinantes.temAcesso(estendida.json.assinante, { agora: new Date(fimInicial + 3 * 86400_000) }), false);
  await assinantes.suspender(registro, conta.tenant, { motivo: 'Teste da precedência' });
  assert.equal((await consultar()).status, 402);
  await assinantes.reativar(registro, conta.tenant);
  const revogada = await acao('revogar');
  assert.equal(revogada.json.assinante.cortesia_ate, null);
  assert.equal(revogada.json.assinante.estado, 'pendente');
  assert.equal((await consultar()).status, 402);
});

test('SUSPENSÃO: suspender fecha, reativar reabre, e o webhook não desfaz nem um nem outro', async () => {
  const fabio = await assinantes.criar(registro, { email: 'fabio@exemplo.com' });
  await assinantes.definirEstado(registro, fabio.tenant, 'ativa');
  const token = await virarDono(fabio);
  assert.equal((await pedir({ caminho: '/api/estado', host: hostDe(fabio.tenant), bearer: token })).status, 200);

  const semMotivo = await comoAdmin({
    caminho: `/api/admin/assinantes/${fabio.tenant}/suspender`, metodo: 'POST', corpo: {},
  });
  assert.equal(semMotivo.status, 400, 'suspendeu sem motivo');
  assert.equal(semMotivo.json.campo, 'motivo');

  const susp = await comoAdmin({
    caminho: `/api/admin/assinantes/${fabio.tenant}/suspender`, metodo: 'POST',
    corpo: { motivo: 'uso abusivo relatado' },
  });
  assert.equal(susp.status, 200, susp.corpo);
  assert.equal(susp.json.assinante.suspenso, true);
  assert.equal(susp.json.assinante.tem_acesso, false);

  const fechado = await pedir({ caminho: '/api/estado', host: hostDe(fabio.tenant), bearer: token });
  assert.equal(fechado.status, 402, `a suspensão não fechou a porta: ${fechado.corpo}`);

  /**
   * ⛔ O caso que justifica a coluna própria em vez de um estado novo.
   *
   * Um evento do Stripe chegando agora reescreve `estado`, `graca_ate` e
   * `retencao_ate`. Se a suspensão morasse ali, ela seria desfeita — em
   * silêncio, por um evento que ninguém dispara à mão. Aqui ela sobrevive.
   */
  await assinantes.definirEstado(registro, fabio.tenant, 'ativa', { eventoEm: '2031-01-01T00:00:00.000Z' });
  const aindaFechado = await pedir({ caminho: '/api/estado', host: hostDe(fabio.tenant), bearer: token });
  assert.equal(aindaFechado.status, 402, 'um evento do Stripe desfez a suspensão');

  const reativado = await comoAdmin({
    caminho: `/api/admin/assinantes/${fabio.tenant}/reativar`, metodo: 'POST', corpo: { motivo: 'resolvido' },
  });
  assert.equal(reativado.status, 200, reativado.corpo);
  assert.equal(reativado.json.assinante.suspenso, false);

  const reaberto = await pedir({ caminho: '/api/estado', host: hostDe(fabio.tenant), bearer: token });
  assert.equal(reaberto.status, 200, `a reativação não reabriu: ${reaberto.corpo}`);
});

test('EXCLUSÃO: exige a frase do OPERADOR, o tenant ecoado, e respeita a retenção', async () => {
  const gina = await assinantes.criar(registro, { email: 'gina@exemplo.com' });
  await assinantes.definirEstado(registro, gina.tenant, 'cancelada');

  const semFrase = await comoAdmin({
    caminho: `/api/admin/assinantes/${gina.tenant}`, metodo: 'DELETE', corpo: { tenant: gina.tenant },
  });
  assert.equal(semFrase.status, 400);
  assert.equal(semFrase.json.campo, 'confirmacao');

  // ⛔ A frase do TITULAR não serve aqui, e é essa a diferença que
  // `core/exclusao.mjs` documenta: um operador que a digita afirma algo falso.
  const fraseErrada = await comoAdmin({
    caminho: `/api/admin/assinantes/${gina.tenant}`, metodo: 'DELETE',
    corpo: { confirmacao: 'APAGAR MINHA CONTA', tenant: gina.tenant },
  });
  assert.equal(fraseErrada.status, 400, 'a frase do titular foi aceita pelo operador');

  const tenantTrocado = await comoAdmin({
    caminho: `/api/admin/assinantes/${gina.tenant}`, metodo: 'DELETE',
    corpo: { confirmacao: 'APAGAR A CONTA DESTE ASSINANTE', tenant: bruno.tenant },
  });
  assert.equal(tenantTrocado.status, 400, 'um corpo copiado de outra sessão apagaria a conta errada');
  assert.equal(tenantTrocado.json.campo, 'tenant');

  /**
   * ⛔ A retenção do ADR-0041 §5 vale para o painel também: `forcar: false`. Quem
   * cancelou ontem não pode ser apagado por um clique — os 90 dias existem para
   * o titular exportar, e o operador não é dono desse prazo.
   */
  const cedoDemais = await comoAdmin({
    caminho: `/api/admin/assinantes/${gina.tenant}`, metodo: 'DELETE',
    corpo: { confirmacao: 'APAGAR A CONTA DESTE ASSINANTE', tenant: gina.tenant },
  });
  assert.equal(cedoDemais.status, 409, `a retenção foi ignorada: ${cedoDemais.corpo}`);
  assert.match(cedoDemais.json.erro, /reten[çc][ãa]o/i);
  assert.ok(await assinantes.porTenant(registro, gina.tenant), 'o assinante foi apagado dentro da retenção');

  // Com a retenção vencida, a exclusão acontece — e some do registro.
  await registro.executar('update assinantes set retencao_ate = $1 where tenant = $2',
    ['2020-01-01T00:00:00.000Z', gina.tenant]);

  const apagado = await comoAdmin({
    caminho: `/api/admin/assinantes/${gina.tenant}`, metodo: 'DELETE',
    corpo: { confirmacao: 'APAGAR A CONTA DESTE ASSINANTE', tenant: gina.tenant, motivo: 'prazo vencido' },
  });
  assert.equal(apagado.status, 200, apagado.corpo);
  assert.equal(apagado.json.excluido, true);
  assert.equal(apagado.json.reversivel, false);
  assert.equal(await assinantes.porTenant(registro, gina.tenant), null, 'a linha do registro ficou para trás');
});

// ---------------------------------------------------------------------------
// 4. A trilha
// ---------------------------------------------------------------------------

test('TRILHA: toda ação grava quem, o quê, sobre quem, quando e o de→para', async () => {
  const helio = await assinantes.criar(registro, { email: 'helio@exemplo.com' });
  await assinantes.definirEstado(registro, helio.tenant, 'ativa');

  await comoAdmin({
    caminho: `/api/admin/assinantes/${helio.tenant}/plano`, metodo: 'PUT',
    corpo: { plano: 'profissional', motivo: 'venda fechada' },
  });
  await comoAdmin({
    caminho: `/api/admin/assinantes/${helio.tenant}/suspender`, metodo: 'POST', corpo: { motivo: 'teste' },
  });

  const r = await comoAdmin({ caminho: `/api/admin/auditoria?tenant=${helio.tenant}` });
  assert.equal(r.status, 200, r.corpo);

  const acoes = r.json.registros.map((x) => x.acao);
  assert.deepEqual(acoes, ['suspender', 'plano'], `a trilha veio ${JSON.stringify(acoes)} (mais recente primeiro)`);

  const plano = r.json.registros.find((x) => x.acao === 'plano');
  assert.equal(plano.admin_email, EMAIL_ADMIN, 'a trilha não diz QUEM');
  assert.equal(plano.alvo_tenant, helio.tenant, 'a trilha não diz SOBRE QUEM');
  assert.ok(plano.timestamp, 'a trilha não diz QUANDO');
  assert.equal(plano.antes.plano, 'essencial', 'o "de" não foi gravado');
  assert.equal(plano.depois.plano, 'profissional', 'o "para" não foi gravado');
  assert.equal(plano.contexto, 'venda fechada', 'o motivo digitado pelo operador se perdeu');

  // O login também entra na trilha: saber quem ENTROU é metade da pergunta.
  const tudo = await comoAdmin({ caminho: '/api/admin/auditoria?acao=login' });
  assert.ok(tudo.json.registros.length >= 1, 'nenhum login registrado');

  // E a ficha do assinante carrega a trilha dele, para o operador não ter de
  // cruzar duas telas para saber o que já foi feito naquela conta.
  const ficha = await comoAdmin({ caminho: `/api/admin/assinantes/${helio.tenant}` });
  assert.ok(ficha.json.trilha.length >= 2, 'a ficha não traz a trilha do assinante');
});

test('TRILHA: a exclusão fica registrada mesmo com a linha do assinante apagada', async () => {
  const ivo = await assinantes.criar(registro, { email: 'ivo@exemplo.com' });
  await assinantes.definirEstado(registro, ivo.tenant, 'cancelada');
  await registro.executar('update assinantes set retencao_ate = $1 where tenant = $2',
    ['2020-01-01T00:00:00.000Z', ivo.tenant]);

  await comoAdmin({
    caminho: `/api/admin/assinantes/${ivo.tenant}`, metodo: 'DELETE',
    corpo: { confirmacao: 'APAGAR A CONTA DESTE ASSINANTE', tenant: ivo.tenant },
  });

  /**
   * ⛔ É por isso que `admin_auditoria` não tem chave estrangeira para
   * `assinantes`: apagar um assinante não pode apagar o registro de quem mandou
   * apagá-lo. Sem este caso, uma FK acrescentada "por consistência" levaria a
   * trilha da operação mais destrutiva do app junto com o alvo dela.
   */
  const r = await comoAdmin({ caminho: `/api/admin/auditoria?tenant=${ivo.tenant}` });
  const exclusao = r.json.registros.find((x) => x.acao === 'excluir');
  assert.ok(exclusao, 'a exclusão não deixou trilha');
  assert.equal(exclusao.antes.tenant, ivo.tenant, 'a trilha não guardou o que existia antes');
  assert.equal(exclusao.depois, null);
});

test('TRILHA: nada em src/ altera ou apaga `admin_auditoria` — ela é append-only', () => {
  /**
   * O SQLite não sabe declarar append-only, então a propriedade é do CÓDIGO — e
   * uma propriedade do código sem varredura é uma promessa. Este caso lê `src/`
   * inteiro e reprova qualquer `UPDATE` ou `DELETE` sobre a tabela.
   */
  const suspeitas = [];
  const varrer = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'web') varrer(p); continue; }
      if (!e.name.endsWith('.mjs')) continue;
      const texto = fs.readFileSync(p, 'utf8');
      for (const m of texto.matchAll(/(UPDATE|DELETE\s+FROM)\s+admin_auditoria/gi)) {
        suspeitas.push(`${path.relative(RAIZ, p)}: ${m[0]}`);
      }
    }
  };
  varrer(path.join(RAIZ, 'src'));
  assert.deepEqual(suspeitas, [], 'a trilha de admin deixou de ser append-only');
});

// ---------------------------------------------------------------------------
// 5. Bootstrap
// ---------------------------------------------------------------------------

test('BOOTSTRAP: cria o PRIMEIRO admin por ambiente, e nunca o segundo', async () => {
  // ⛔ Registro TEMPORÁRIO. `abrirRegistro(dir)` ignorava o argumento e abria o
  // schema `registro` do banco compartilhado — onde já há um operador, criado
  // pelo `before` deste arquivo. O bootstrap "nunca cria o segundo", então o
  // caso media o estado deixado por outro.
  const reg = await registroMigrado();

  try {
    const env = {
      ADMIN_EMAIL: 'chefe@exemplo.com',
      ADMIN_SENHA_HASH: admins.formatarHash('outra senha bem longa'),
    };

    const primeiro = await admins.garantirAdminInicial(reg, env);
    assert.equal(primeiro.criado, true);
    assert.equal(await admins.quantos(reg), 1);

    /**
     * ⛔ A segunda chamada NÃO faz nada, e não é otimização: um bootstrap que
     * reescreve a senha a cada subida é uma porta dos fundos permanente para
     * quem controla o ambiente, e desfaria em silêncio a troca de senha feita
     * pelo painel.
     */
    const segundo = await admins.garantirAdminInicial(reg, { ...env, ADMIN_SENHA_HASH: admins.formatarHash('senha diferente ainda') });
    assert.equal(segundo.criado, false);
    assert.equal(await admins.quantos(reg), 1);
    // E a senha ORIGINAL continua sendo a que vale.
    assert.ok(await admins.autenticar(reg, { email: 'chefe@exemplo.com', senha: 'outra senha bem longa' }));

    // Sem as duas variáveis: nada acontece, e o painel fica fechado.
    const vazio = await registroMigrado();
    assert.equal((await admins.garantirAdminInicial(vazio, {})).criado, false);
    assert.equal(await admins.quantos(vazio), 0);

    // Com metade: erro de configuração, e não "quase configurado".
    await assert.rejects(() => admins.garantirAdminInicial(vazio, { ADMIN_EMAIL: 'so-email@exemplo.com' }),
      /JUNTAS/,
    );
    await fecharBanco(vazio);
  } finally {
    await fecharBanco(reg);
  }
});

test('BOOTSTRAP: senha em TEXTO PURO nunca vira credencial, e o hash é recusado se malformado', async () => {
  const reg = await registroMigrado();
  try {
    // O que se passa por `ADMIN_SENHA_HASH` é HASH. Uma senha crua ali não tem a
    // forma `params$sal$hash` e é recusada — em vez de virar uma credencial que
    // "funciona" e guarda a senha do operador em texto no ambiente.
    await assert.rejects(() => admins.garantirAdminInicial(reg, { ADMIN_EMAIL: 'x@exemplo.com', ADMIN_SENHA_HASH: 'minha senha' }),
      /formato/,
    );
    assert.equal(await admins.quantos(reg), 0);

    // E nenhuma coluna do banco guarda a senha: o que existe é hash, sal e
    // parâmetros — o mesmo esquema de `012-autenticacao.sql`.
    await admins.criar(reg, { email: 'y@exemplo.com', senhaHash: admins.formatarHash('mais uma senha longa') });
    const linha = await reg.um('SELECT * FROM admins WHERE email = $1', ['y@exemplo.com']);
    assert.ok(!Object.values(linha).includes('mais uma senha longa'), 'a senha foi gravada em texto puro');
    assert.match(linha.senha_params, /^scrypt:/);
    assert.match(linha.senha_hash, /^[0-9a-f]{128}$/);

    // E a resposta pública nunca carrega o material do hash.
    const p = admins.publico(linha);
    for (const proibido of ['senha_hash', 'senha_sal', 'senha_params']) {
      assert.ok(!(proibido in p), `${proibido} vazou para a resposta`);
    }
  } finally {
    await fecharBanco(reg);
  }
});

// ---------------------------------------------------------------------------
// Criar operador pelo painel
// ---------------------------------------------------------------------------

test('OPERADOR: o painel cria, a senha sai UMA vez e nunca em texto no banco', async () => {
  const email = `novo-${Date.now()}@exemplo.com`;
  const r = await pedir({
    caminho: '/api/admin/admins', metodo: 'POST', bearer: sessaoAdmin,
    corpo: { email, nome: 'Operador Novo', chave_idempotencia: 'operador-novo-001' },
  });

  assert.equal(r.status, 201, `criar operador falhou: ${r.corpo}`);
  assert.equal(r.json.admin.email, email);

  // A senha sorteada volta UMA vez, e é longa de verdade.
  const senha = r.json.senha_inicial;
  assert.ok(typeof senha === 'string' && senha.length >= 20, `senha inicial fraca ou ausente: ${senha}`);

  // ⛔ O QUE VALE: ela abre o painel de fato. Uma senha que volta bonita e não
  // autentica seria pior que erro, porque só apareceria com o operador na mão.
  const entrada = await pedir({ caminho: '/api/admin/login', metodo: 'POST', corpo: { email, senha } });
  assert.equal(entrada.status, 200, `a senha devolvida não entra: ${entrada.corpo}`);

  // Listagem e ficha nunca devolvem a senha. Só o replay do pedido original,
  // com autor e chave iguais, pode recuperar a resposta cifrada.
  const lista = await pedir({ caminho: '/api/admin/admins', bearer: sessaoAdmin });
  assert.equal(lista.status, 200);
  assert.ok(!lista.corpo.includes(senha), 'a senha inicial vazou na listagem de operadores');
  for (const proibido of ['senha_hash', 'senha_sal', 'senha_params']) {
    assert.ok(!lista.corpo.includes(proibido), `${proibido} vazou na listagem`);
  }

  const linha = await registro.um('SELECT * FROM admins WHERE email = $1', [email]);
  assert.ok(!Object.values(linha).includes(senha), 'a senha inicial foi gravada em texto puro');
});

test('OPERADOR: e-mail repetido é 409, e não um segundo operador com o mesmo login', async () => {
  const email = `repetido-${Date.now()}@exemplo.com`;
  const um = await pedir({ caminho: '/api/admin/admins', metodo: 'POST', bearer: sessaoAdmin, corpo: { email, chave_idempotencia: 'operador-repetido-001' } });
  assert.equal(um.status, 201);

  const dois = await pedir({ caminho: '/api/admin/admins', metodo: 'POST', bearer: sessaoAdmin, corpo: { email, chave_idempotencia: 'operador-repetido-002' } });
  assert.equal(dois.status, 409, `o segundo cadastro passou: ${dois.corpo}`);

  const n = await registro.um('SELECT count(*)::int AS n FROM admins WHERE email = $1', [email]);
  assert.equal(n.n, 1, 'ficaram dois operadores com o mesmo e-mail');
});

test('OPERADOR: criar operador entra na trilha, e a senha NÃO', async () => {
  const email = `trilha-${Date.now()}@exemplo.com`;
  const r = await pedir({ caminho: '/api/admin/admins', metodo: 'POST', bearer: sessaoAdmin, corpo: { email, chave_idempotencia: 'operador-trilha-001' } });
  assert.equal(r.status, 201);

  const t = await pedir({ caminho: '/api/admin/auditoria?limite=200', bearer: sessaoAdmin });
  assert.equal(t.status, 200);
  // ⚠️ `depois` volta PARSEADO (`listarAdmin` faz o JSON.parse), então a busca é
  // por campo — não por substring, que num objeto daria "[object Object]".
  const evento = t.json.registros.find((x) => x.acao === 'criar_operador' && x.depois?.email === email);
  assert.ok(evento, 'a criação do operador não entrou na trilha');
  assert.ok(!t.corpo.includes(r.json.senha_inicial), 'a senha inicial vazou para a trilha de auditoria');
});

// ---------------------------------------------------------------------------
// Estado pelo painel
// ---------------------------------------------------------------------------

test('ESTADO: o painel move pendente -> ativa, e o acesso abre junto', async () => {
  const carla = await assinantes.criar(registro, { email: `carla-${Date.now()}@exemplo.com` });
  try {
    // Nasce `pendente`, que é o beco sem saída que esta rota existe para abrir.
    assert.equal((await assinantes.porTenant(registro, carla.tenant)).estado, 'pendente');

    const r = await pedir({
      caminho: `/api/admin/assinantes/${carla.tenant}/estado`, metodo: 'PUT', bearer: sessaoAdmin,
      corpo: { estado: 'ativa', motivo: 'liberado sem cobrança' },
    });
    assert.equal(r.status, 200, `definir estado falhou: ${r.corpo}`);
    assert.equal(r.json.assinante.estado, 'ativa');
    assert.equal(r.json.assinante.tem_acesso, true, 'mudou o estado mas o acesso não abriu');
  } finally {
    await registro.executar('DELETE FROM assinantes WHERE tenant = $1', [carla.tenant]);
  }
});

/**
 * ⛔ O CASO QUE PROTEGE A EXCEÇÃO. `core/assinantes.mjs` reserva `estado` ao
 * webhook, e a rota do painel abre uma exceção declarada a essa regra. O que
 * impede a exceção de virar buraco é ela NÃO tocar `ultimo_evento_em`: se
 * tocasse, o próximo evento real do Stripe cairia na guarda de idempotência e
 * seria ignorado para sempre — o operador silenciaria a cobrança com um clique.
 */
test('ESTADO: a mão do operador NÃO silencia o Stripe depois', async () => {
  const davi = await assinantes.criar(registro, { email: `davi-${Date.now()}@exemplo.com` });
  try {
    const antes = await assinantes.porTenant(registro, davi.tenant);

    await pedir({
      caminho: `/api/admin/assinantes/${davi.tenant}/estado`, metodo: 'PUT', bearer: sessaoAdmin,
      corpo: { estado: 'ativa' },
    });

    const depois = await assinantes.porTenant(registro, davi.tenant);
    assert.equal(depois.ultimo_evento_em, antes.ultimo_evento_em,
      'a rota do painel mexeu em ultimo_evento_em e vai silenciar o Stripe');

    // E a prova viva: um evento do Stripe DEPOIS ainda manda.
    await assinantes.definirEstado(registro, davi.tenant, 'cancelada', { eventoEm: new Date().toISOString() });
    assert.equal((await assinantes.porTenant(registro, davi.tenant)).estado, 'cancelada',
      'o Stripe não conseguiu sobrescrever o que o operador tinha posto');
  } finally {
    await registro.executar('DELETE FROM assinantes WHERE tenant = $1', [davi.tenant]);
  }
});

test('ESTADO: estado desconhecido é recusado, e o assinante não muda', async () => {
  const r = await pedir({
    caminho: `/api/admin/assinantes/${alice.tenant}/estado`, metodo: 'PUT', bearer: sessaoAdmin,
    corpo: { estado: 'inventado' },
  });
  assert.ok(r.status >= 400 && r.status < 500, `estado inválido devolveu ${r.status}`);
  assert.equal((await assinantes.porTenant(registro, alice.tenant)).estado, 'ativa');
});

// ---------------------------------------------------------------------------
// AUD-013 (A4-02): desativar um operador e revogar as sessões dele
// ---------------------------------------------------------------------------

/** Cria um operador pelo painel e abre uma sessão dele. */
async function operadorComSessao(rotulo) {
  const email = `${rotulo}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}@exemplo.com`;
  const criado = await comoAdmin({ caminho: '/api/admin/admins', metodo: 'POST', corpo: { email, nome: rotulo, chave_idempotencia: randomUUID() } });
  assert.equal(criado.status, 201, criado.corpo);
  const senha = criado.json.senha_inicial;
  const entrada = await pedir({ caminho: '/api/admin/login', metodo: 'POST', corpo: { email, senha } });
  assert.equal(entrada.status, 200, entrada.corpo);
  return { id: criado.json.admin.admin_id, email, senha, sessao: entrada.json.token ?? entrada.json.sessao ?? entrada.json.access };
}

const desativar = (id, bearer = sessaoAdmin) => pedir({
  caminho: `/api/admin/admins/${id}/desativar`, metodo: 'POST', bearer, corpo: {},
});

test('AUD-013: desativar um operador derruba a sessão dele NA HORA e fecha o login', async () => {
  const alvo = await operadorComSessao('vazou');
  assert.ok(alvo.sessao, 'o cenário exige a sessão do operador');
  const antes = await pedir({ caminho: '/api/admin/eu', bearer: alvo.sessao });
  assert.equal(antes.status, 200, 'a sessão do operador deveria valer antes');

  const r = await desativar(alvo.id);
  assert.equal(r.status, 200, r.corpo);
  assert.equal(Number(r.json.admin.ativo), 0);

  const depois = await pedir({ caminho: '/api/admin/eu', bearer: alvo.sessao });
  assert.equal(depois.status, 401, 'a sessão do operador desativado continuou valendo');

  const login = await pedir({ caminho: '/api/admin/login', metodo: 'POST', corpo: { email: alvo.email, senha: alvo.senha } });
  assert.equal(login.status, 403, `o operador desativado conseguiu entrar de novo: ${login.corpo}`);
});

test('AUD-013: desativar entra na trilha, com quem fez e sobre quem', async () => {
  const alvo = await operadorComSessao('trilha');
  await desativar(alvo.id);

  const linha = await registro.um(
    "select * from admin_auditoria where acao = 'desativar_operador' order by auditoria_id desc limit 1",
  );
  assert.ok(linha, 'a desativação não deixou linha na trilha');
  assert.ok(String(linha.contexto ?? '').startsWith(`operador #${alvo.id} `), `a trilha não diz sobre quem: ${linha.contexto}`);
  assert.equal(linha.admin_email, EMAIL_ADMIN);
});

test('AUD-013: ninguém desativa a si mesmo, e o operador desconhecido é 404', async () => {
  const eu = await comoAdmin({ caminho: '/api/admin/eu' });
  const meuId = eu.json.admin.admin_id;

  const r = await desativar(meuId);
  assert.equal(r.status, 409, r.corpo);
  const aindaEntro = await comoAdmin({ caminho: '/api/admin/eu' });
  assert.equal(aindaEntro.status, 200, 'o operador se trancou para fora do painel');

  const fantasma = await desativar(987654321);
  assert.equal(fantasma.status, 404, fantasma.corpo);
});

test('AUD-013: sem sessão de operador a rota responde 401, e o operador continua ativo', async () => {
  const alvo = await operadorComSessao('intocado');
  const r = await pedir({ caminho: `/api/admin/admins/${alvo.id}/desativar`, metodo: 'POST', corpo: {} });
  assert.equal(r.status, 401);
  const ainda = await pedir({ caminho: '/api/admin/eu', bearer: alvo.sessao });
  assert.equal(ainda.status, 200);
});

test('USO: só sessões novas entram no ranking, e cada livro fornece somente a própria contagem', async (t) => {
  const telegram = ctx.telegram;
  const ambiente = {
    TELEGRAM_BOT_TOKEN: '100:token-sintetico',
    TELEGRAM_BOT_USERNAME: 'YfUsoTesteBot',
    TELEGRAM_LEGACY_BOT_ID: '999',
  };
  const anterior = Object.fromEntries(Object.keys(ambiente).map((k) => [k, process.env[k]]));
  Object.assign(process.env, ambiente);
  ctx.telegram = { segredoWebhook: 'fixture' };
  const legado = await assinantes.criar(registro, { email: 'uso-legado@exemplo.com', estado: 'ativa' });
  t.after(() => {
    ctx.telegram = telegram;
    for (const [chave, valor] of Object.entries(anterior)) {
      if (valor === undefined) delete process.env[chave];
      else process.env[chave] = valor;
    }
  });

  const tokenAlice = await virarDono(alice);
  const tokenBruno = await virarDono(bruno);
  const abrirLivro = async (a) => (await resolvedor.resolver(hostDe(a.tenant))).preparado.db;
  const livroLegado = await abrirLivro(legado);
  await registrar_(livroLegado, { email: legado.email, senha: SENHA });
  const carimboLegado = '2026-01-01T13:00:00.000Z';
  await livroLegado.executar('update usuarios set ultimo_acesso_em = $1', [carimboLegado]);

  const adicionar = async (a, token, quantidade) => {
    const host = hostDe(a.tenant);
    const livro = await abrirLivro(a);
    const antes = (await livro.um('select count(*)::int as n from transacoes')).n;
    const conta = await pedir({
      caminho: '/api/contas', metodo: 'POST', host, bearer: token,
      corpo: { nome: 'Conta de uso', tipo: 'conta_corrente', saldo_inicial_centavos: 0, data_saldo_inicial: '2026-01-01' },
    });
    assert.equal(conta.status, 201, conta.corpo);
    for (let i = 0; i < quantidade; i += 1) {
      const lancamento = await pedir({
        caminho: '/api/transacoes', metodo: 'POST', host, bearer: token,
        corpo: { conta_id: conta.json.conta_id, data: '2026-02-10', descricao: 'DETALHE-SINTETICO-' + i, valor_centavos: -28463 - i },
      });
      assert.equal(lancamento.status, 201, lancamento.corpo);
    }
    return antes + quantidade;
  };
  const qtdAlice = await adicionar(alice, tokenAlice, 2);
  const qtdBruno = await adicionar(bruno, tokenBruno, 1);
  await registro.executar('delete from uso_logins');

  const entrar = (a, senha = SENHA) => pedir({
    caminho: '/api/auth/login', metodo: 'POST', host: hostDe(a.tenant), corpo: { email: a.email, senha },
  });
  assert.equal((await entrar(alice)).status, 200);
  assert.equal((await entrar(alice)).status, 200);
  assert.equal((await entrar(bruno)).status, 200);
  assert.equal((await entrar(bruno, 'senha incorreta')).status, 401);

  await registro.executar(
    'insert into telegram_vinculos (assinante_id, usuario_id, geracao, chat_hash) values ($1, 1, $3, $4), ($2, 1, $3, $5)',
    [alice.assinante_id, bruno.assinante_id, 'fixture', '100:' + 'a'.repeat(64), '999:' + 'b'.repeat(64)],
  );
  const resumo = await comoAdmin({ caminho: '/api/admin/uso' });
  assert.equal(resumo.status, 200, resumo.corpo);
  assert.deepEqual(resumo.json.ranking.map((a) => [a.tenant, a.logins]), [[alice.tenant, 2], [bruno.tenant, 1]]);
  assert.deepEqual(resumo.json.recentes.map((a) => a.tenant), [bruno.tenant, alice.tenant, alice.tenant]);

  const r = await comoAdmin({ caminho: '/api/admin/uso/contas' });
  assert.equal(r.status, 200, r.corpo);
  const achar = (a) => r.json.itens.find((i) => i.tenant === a.tenant);
  assert.deepEqual(achar(alice), {
    tenant: alice.tenant, lancamentos: qtdAlice, ultimo_login_em: resumo.json.ranking[0].ultimo_login_em,
    ultimo_acesso_legado_em: null, telegram_vinculado: true,
  });
  assert.equal(achar(bruno).lancamentos, qtdBruno);
  assert.equal(achar(bruno).telegram_vinculado, false);
  assert.deepEqual(achar(legado), {
    tenant: legado.tenant, lancamentos: 0, ultimo_login_em: null,
    ultimo_acesso_legado_em: carimboLegado, telegram_vinculado: false,
  });
  assert.doesNotMatch(r.corpo, /DETALHE-SINTETICO|28463|chat_hash|@exemplo/);
});

test('USO: paginação por cursor, histórico limitado, expurgo e exclusão por conta', async () => {
  const semLivro = [];
  for (let i = 0; i < 11; i += 1) {
    semLivro.push(await assinantes.criar(registro, { email: 'uso-pagina-' + i + '@exemplo.com' }));
  }
  const alvo = semLivro.at(-1);
  await registro.executar(
    `insert into uso_logins (assinante_id, ocorrido_em)
     values ($1, now() - interval '100 days'), ($1, now() - interval '90 days')`,
    [alvo.assinante_id],
  );

  const chaves = new Set();
  let depois;
  do {
    const r = await comoAdmin({ caminho: '/api/admin/uso/contas' + (depois ? '?depois=' + depois : '') });
    assert.equal(r.status, 200, r.corpo);
    assert.ok(r.json.itens.length <= 10);
    for (const a of r.json.itens) {
      assert.ok(!chaves.has(a.tenant), 'conta repetida entre páginas');
      chaves.add(a.tenant);
      if (a.tenant === alvo.tenant) {
        assert.equal(a.lancamentos, null);
        assert.ok(a.ultimo_login_em, 'o último login deve sobreviver à janela de 30 dias');
      }
    }
    depois = r.json.proximo_cursor;
  } while (depois);
  assert.ok(semLivro.every((a) => chaves.has(a.tenant)));
  assert.equal(await schemaExiste(alvo.tenant), false, 'o painel não deve provisionar a conta');
  assert.equal((await comoAdmin({ caminho: '/api/admin/uso/contas?depois=9999999999999999999' })).status, 400);

  const resumo = await comoAdmin({ caminho: '/api/admin/uso' });
  assert.ok(!resumo.json.ranking.some((a) => a.tenant === alvo.tenant));
  assert.ok(!resumo.json.recentes.some((a) => a.tenant === alvo.tenant));
  const seco = await varrerRetencao({ registro, silencioso: true });
  assert.equal(seco.loginsExpurgados, 0);
  const aplicado = await varrerRetencao({ registro, silencioso: true, aplicar: true });
  assert.equal(aplicado.loginsExpurgados, 1);
  const restantes = () => registro.um('select count(*)::int as n from uso_logins where assinante_id = $1', [alvo.assinante_id]);
  assert.equal((await restantes()).n, 1);
  await registro.executar('delete from assinantes where assinante_id = $1', [alvo.assinante_id]);
  assert.equal((await restantes()).n, 0);
});

test('PAINEL DE USO: filtros, série com lacunas, ordenação e CSV do recorte completo', async (t) => {
  const anterior = ctx.telegram;
  const vars = ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_BOT_USERNAME', 'TELEGRAM_LEGACY_BOT_ID'];
  const envAnterior = vars.map((k) => process.env[k]);
  ctx.telegram = { segredoWebhook: 'fixture' };
  Object.assign(process.env, {
    TELEGRAM_BOT_TOKEN: '100:token-sintetico', TELEGRAM_BOT_USERNAME: 'YfUsoTesteBot', TELEGRAM_LEGACY_BOT_ID: '999',
  });
  t.after(() => {
    ctx.telegram = anterior;
    vars.forEach((k, i) => {
      if (envAnterior[i] === undefined) delete process.env[k];
      else process.env[k] = envAnterior[i];
    });
  });

  const prefixo = 'painel-fixture-';
  const registros = [];
  for (let i = 0; i < 12; i++) {
    const email = (i === 0 ? '=1+' : '') + prefixo + String(i).padStart(2, '0') + '@exemplo.com';
    registros.push(await assinantes.criar(registro, { email }));
  }
  const [a, b, c] = registros;
  await registro.executar(
    "update _migrations set aplicada_em = to_char(now() - interval '12 days', 'YYYY-MM-DD\"T\"HH24:MI:SSOF') where numero = 13",
  );
  await registro.executar(
    `insert into uso_logins (assinante_id, ocorrido_em)
     values ($1, now() - interval '2 days'), ($1, now() - interval '2 days' + interval '2 minutes'),
            ($2, now() - interval '1 day'), ($3, now() - interval '10 days'), ($3, now() - interval '25 days')`,
    [a.assinante_id, b.assinante_id, c.assinante_id],
  );
  await registro.executar(
    'insert into telegram_vinculos (assinante_id, usuario_id, geracao, chat_hash) values ($1, 1, $3, $4), ($2, 1, $3, $5)',
    [a.assinante_id, b.assinante_id, 'fixture', '100:' + 'c'.repeat(64), '999:' + 'd'.repeat(64)],
  );

  const alvo = { caminho: '/api/admin/uso/consulta', metodo: 'POST' };
  const consulta = (corpo = {}) => comoAdmin({
    ...alvo, corpo: { dias: 7, busca: prefixo.toUpperCase(), ordem: 'email', ...corpo },
  });
  assert.equal((await pedir({ ...alvo, corpo: { busca: prefixo } })).status, 401);
  assert.equal((await consulta({ dias: 90 })).status, 400);
  const primeira = await consulta();
  assert.equal(primeira.status, 200, primeira.corpo);
  assert.equal(primeira.json.resumo.totais.contas, 12);
  assert.equal(primeira.json.resumo.totais.logins, 3);
  assert.equal(primeira.json.resumo.totais.contas_com_login, 2);
  assert.equal(primeira.json.resumo.totais.telegram_vinculado, 1);
  assert.equal(primeira.json.resumo.totais.telegram_sem_vinculo, 11);
  assert.equal(primeira.json.resumo.serie.length, 7);
  assert.equal(primeira.json.resumo.serie.reduce((soma, dia) => soma + dia.logins, 0), 3);
  assert.ok(primeira.json.resumo.serie.some((dia) => dia.logins === 0));
  assert.deepEqual(primeira.json.resumo.ranking.map((r) => r.email), [a.email, b.email]);
  assert.deepEqual(primeira.json.resumo.recentes.map((r) => r.email), [b.email, a.email, a.email]);
  assert.equal(primeira.json.itens.length, 10);
  assert.doesNotMatch(primeira.corpo, /chat_hash|usuario_id|assinante_id/);

  const depois = primeira.json.proximo_cursor;
  const segunda = await consulta({ modo: 'pagina', depois });
  assert.deepEqual([...primeira.json.itens, ...segunda.json.itens].map((r) => r.email), registros.map((r) => r.email));
  assert.equal(segunda.json.proximo_cursor, null);
  const longo = await consulta({ dias: 30 });
  assert.equal(longo.json.resumo.totais.logins, 4);
  assert.equal(longo.json.resumo.serie[0].logins, null);
  assert.ok(longo.json.resumo.serie.some((dia) => dia.logins === 0));
  const quinzena = await consulta({ dias: 14 });
  assert.equal(quinzena.json.resumo.serie.length, 14);
  assert.equal(quinzena.json.resumo.totais.logins, 4);

  const combinados = await consulta({ atividade: 'com_login', telegram: 'vinculado' });
  assert.deepEqual(combinados.json.itens.map((r) => r.email), [a.email]);
  assert.equal(combinados.json.resumo.serie.reduce((soma, dia) => soma + dia.logins, 0), 2);
  const semLogin = await consulta({ atividade: 'sem_login' });
  assert.equal(semLogin.json.resumo.totais.contas, 10);
  assert.deepEqual(semLogin.json.resumo.recentes, []);
  const literal = await consulta({ busca: '%' });
  assert.equal(literal.json.resumo.totais.contas, 0);

  const arquivo = await consulta({ modo: 'csv', depois });
  assert.equal(arquivo.status, 200, arquivo.corpo);
  assert.equal(arquivo.json.csv.split('\r\n').length, 13);
  assert.ok(arquivo.json.csv.includes('"\'=1+' + prefixo));
  assert.ok(arquivo.json.csv.includes(registros.at(-1).email));
  assert.ok(registros.every((r) => !arquivo.json.csv.includes(r.tenant)));
  assert.match(arquivo.json.csv, /^"E-mail";"Logins em 7 dias"/);
  const emIngles = await consulta({ modo: 'csv', idioma: 'en-US' });
  assert.equal(emIngles.status, 200, emIngles.corpo);
  assert.match(emIngles.json.csv, /^"Email";"Logins in 7 days"/);
  assert.match(emIngles.json.csv, /"Connected"/);
  assert.ok(emIngles.json.csv.includes(registros.at(-1).email));

});
