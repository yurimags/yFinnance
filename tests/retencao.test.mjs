/**
 * Portão da EXPORTAÇÃO DURANTE A RETENÇÃO (Fase D, §5.3).
 *
 * O ADR-0041 §5 promete 90 dias de retenção *"com exportação"*. Até a Fase D a
 * promessa estava cumprida **no disco** e não **na porta**: os dados ficavam, e
 * o titular levava 402 em `/api/exportar` como em qualquer outra rota.
 *
 * ⛔ A tentação, ao ler o §5.3, é acrescentar `/api/exportar` a `SEM_ASSINATURA`.
 * Seria a mudança de uma linha, e entregaria as duas rotas de exportação a
 * `pendente` e a `inadimplente` fora da graça — dois estados que não têm nada a
 * ver com retenção. A rota nova, com regra própria, é mais estreita.
 *
 * É a única regra deste app que é mais estreita que `temAcesso` em vez de mais
 * larga: **quem paga não entra aqui**. Por isso o arquivo mede as duas bordas —
 * o ativo que é recusado e o prazo vencido que fecha —, e não só o caso feliz.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepararBanco, criarServidor, escutar, fecharTudo, ENDERECO } from '../src/app.mjs';
import { HOSPEDADO, SEGREDO_MINIMO } from '../src/core/modo.mjs';
import { RETENCAO, SEM_ASSINATURA, SEM_TOKEN } from '../src/http/rotas.mjs';
import { ROTAS } from '../src/http/api.mjs';
import { criarResolvedor } from '../src/http/tenants.mjs';
import { fechar } from '../src/core/banco.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import { registroMigrado, fecharBanco } from './ajuda.mjs';

const DOMINIO = 'yfinnance.exemplo.com';
const SEGREDO_PROV = 'z'.repeat(SEGREDO_MINIMO);
const SENHA = 'uma senha bem longa 123';
const CAMINHO = '/api/retencao/exportar';

let servidor;
let porta;
let base;
let registro;
let resolvedor;
let dirTemp;

before(async () => {
  dirTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-retencao-'));
  registro = await registroMigrado();

  resolvedor = criarResolvedor({
    dirDados: dirTemp,
    dominio: DOMINIO,
    registro,
    preparar: (opcoes) => prepararBanco({ ...opcoes, comBackupAutomatico: false }),
  });

  base = prepararBanco({
    caminhoBanco: ':memory:',
    dirBackups: path.join(dirTemp, 'base-backups'),
    dirImportar: path.join(dirTemp, 'base-importar'),
    dirAnexos: path.join(dirTemp, 'base-anexos'),
    comBackupAutomatico: false,
    silencioso: true,
  });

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
});

after(async () => {
  resolvedor.fecharTudo();
  try { fechar(registro); } catch { /* já fechado */ }
  await fecharTudo(servidor, base.db);
  fs.rmSync(dirTemp, { recursive: true, force: true });
});

const hostDe = (tenant) => `${tenant}.${DOMINIO}`;

function pedir({ caminho = CAMINHO, metodo = 'GET', host, corpo, access } = {}) {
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

/**
 * Um assinante ATIVO, com dono e uma conta bancária dentro — e o token dele.
 *
 * Cada caso cria o SEU, com e-mail próprio. Compartilhar assinantes entre casos
 * mediria a ordem de execução (armadilha 18), e aqui é pior que no arquivo do
 * multi-assinante: metade dos casos MUDA o estado da assinatura, que é
 * justamente a variável sob teste.
 */
async function assinanteComDado(email, nomeDaConta) {
  const a = assinantes.criar(registro, { email });
  assinantes.definirEstado(registro, a.tenant, 'ativa');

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

  return { assinante: a, access };
}

const cancelar = (tenant) =>
  assinantes.definirEstado(registro, tenant, 'cancelada', { eventoEm: '2030-01-01T00:00:00.000Z' });

// ---------------------------------------------------------------------------
// 1. O caso que a promessa dos 90 dias exige
// ---------------------------------------------------------------------------

test('RETENÇÃO: o CANCELADO dentro do prazo exporta, e o que sai são os dados DELE', async () => {
  const { assinante: a, access } = await assinanteComDado('cancelada@exemplo.com', 'Conta Que Leva Embora');

  // Antes de cancelar, a rota é recusada — ver o caso do ativo logo abaixo.
  cancelar(a.tenant);

  const r = await pedir({ host: hostDe(a.tenant), access });
  assert.equal(r.status, 200, r.corpo);
  assert.equal(r.json.formato, 'financas-export-v1');
  assert.ok(r.json.dados.contas.some((c) => c.nome === 'Conta Que Leva Embora'),
    'a exportação de retenção não trouxe os dados do titular');
  assert.ok(Number.isInteger(r.json.tabelas.contas));
});

test('RETENÇÃO: e as rotas de DADOS continuam fechadas para ele', async () => {
  // ⛔ Reter para exportar é obrigação; não é permissão de uso. Se este caso
  // reprovar, a rota nova virou uma porta lateral para o produto inteiro.
  const { assinante: a, access } = await assinanteComDado('ainda-fechada@exemplo.com', 'Conta X');
  cancelar(a.tenant);

  assert.equal((await pedir({ caminho: '/api/contas', host: hostDe(a.tenant), access })).status, 402);
  assert.equal((await pedir({ caminho: '/api/estado', host: hostDe(a.tenant), access })).status, 402);
  assert.equal((await pedir({ caminho: '/api/exportar', metodo: 'POST', host: hostDe(a.tenant), access })).status, 402);
});

// ---------------------------------------------------------------------------
// 2. As duas bordas
// ---------------------------------------------------------------------------

test('RETENÇÃO: o assinante ATIVO é RECUSADO — 403, e o texto manda usar /api/exportar', async () => {
  /**
   * ⚠️ A borda que uma implementação por `SEM_ASSINATURA` não teria. Servir os
   * dois não daria erro nenhum e seria pior: duas portas para o mesmo dado, com
   * uma regra a mais para divergir na próxima mudança.
   *
   * 403 e não 402: quem paga não está sem acesso, está na porta errada.
   */
  const { assinante: a, access } = await assinanteComDado('ativa@exemplo.com', 'Conta Y');

  const r = await pedir({ host: hostDe(a.tenant), access });
  assert.equal(r.status, 403, r.corpo);
  assert.match(r.json.erro, /\/api\/exportar/);
  assert.equal(r.json.assinatura, 'ativa');

  // …e o ativo alcança a exportação normal, que é o caminho dele.
  assert.equal((await pedir({ caminho: '/api/exportar', metodo: 'POST', host: hostDe(a.tenant), access })).status, 201);
});

test('RETENÇÃO: INADIMPLENTE também é recusado — estado que não é cancelamento não retém nada', async () => {
  const { assinante: a, access } = await assinanteComDado('inadimplente@exemplo.com', 'Conta Z');
  assinantes.definirEstado(registro, a.tenant, 'inadimplente', { eventoEm: '2030-01-01T00:00:00.000Z' });

  const r = await pedir({ host: hostDe(a.tenant), access });
  assert.equal(r.status, 403, r.corpo);
  assert.equal(r.json.assinatura, 'inadimplente');
});

test('RETENÇÃO: com o prazo VENCIDO a porta fecha — 410, e não 200 nem 403', async () => {
  /**
   * ⛔ 410 diz "existiu e o prazo acabou", que é a verdade e a única resposta
   * que distingue isso de "você não devia estar aqui". Sem esta borda, a
   * retenção seria eterna: `estado === 'cancelada'` sozinho nunca deixa de ser
   * verdade.
   */
  const { assinante: a, access } = await assinanteComDado('vencida@exemplo.com', 'Conta W');
  cancelar(a.tenant);

  // Escrito direto no registro: `definirEstado` não recalcula data já gravada,
  // e é isso que impede um reenvio do Stripe de esticar o prazo.
  registro.prepare('UPDATE assinantes SET retencao_ate = ? WHERE tenant = ?')
    .run('2020-01-01T00:00:00.000Z', a.tenant);

  const r = await pedir({ host: hostDe(a.tenant), access });
  assert.equal(r.status, 410, r.corpo);
  assert.match(r.json.erro, /retenção/i);
});

// ---------------------------------------------------------------------------
// 3. O que a rota nova NÃO afrouxou
// ---------------------------------------------------------------------------

test('RETENÇÃO: sem credencial não passa — ela não entrou em `SEM_TOKEN`', async () => {
  const { assinante: a } = await assinanteComDado('sem-token@exemplo.com', 'Conta V');
  cancelar(a.tenant);

  const r = await pedir({ host: hostDe(a.tenant) });
  assert.equal(r.status, 401, r.corpo);
  assert.ok(!r.corpo.includes('Conta V'));
});

test('RETENÇÃO: o token de um cancelado não exporta o banco de OUTRO', async () => {
  // O isolamento da Fase B continua valendo: o subdomínio diz qual banco, o
  // token diz se pode. Uma rota nova é onde se esquece de conferir o segundo.
  const um = await assinanteComDado('vizinho-um@exemplo.com', 'Conta do Um');
  const dois = await assinanteComDado('vizinho-dois@exemplo.com', 'Conta do Dois');
  cancelar(um.assinante.tenant);
  cancelar(dois.assinante.tenant);

  const r = await pedir({ host: hostDe(dois.assinante.tenant), access: um.access });
  assert.equal(r.status, 401, r.corpo);
  assert.ok(!r.corpo.includes('Conta do Dois'));
});

test('RETENÇÃO: `RETENCAO` tem exatamente este caminho, e ele EXISTE em ROTAS', () => {
  /**
   * ⚠️ A lista pretendida é declarada AQUI, como em `allowlist.test.mjs` e no
   * portão de `SEM_ASSINATURA`: derivar de `RETENCAO` faria o teste deixar de
   * olhar justamente para o caminho que alguém acabou de acrescentar.
   */
  assert.deepEqual([...RETENCAO].sort(), ['/api/retencao/exportar']);

  const declaradas = new Set(ROTAS.map((r) => r.padraoOriginal ?? r.caminho).filter((c) => typeof c === 'string'));
  for (const c of RETENCAO) assert.ok(declaradas.has(c), `${c} está em RETENCAO e não existe em ROTAS`);

  // E os três conjuntos não se sobrepõem: uma rota que estivesse nos dois teria
  // duas regras de acesso, e a primeira a ser avaliada venceria em silêncio.
  for (const c of RETENCAO) {
    assert.ok(!SEM_ASSINATURA.has(c), `${c} está em RETENCAO e em SEM_ASSINATURA`);
    assert.ok(!SEM_TOKEN.has(c), `${c} está em RETENCAO e dispensa credencial`);
  }
});
