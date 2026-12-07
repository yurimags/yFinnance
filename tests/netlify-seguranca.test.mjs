import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { configHospedado } from '../src/core/modo.mjs';
import { ambienteHospedado, protecaoHospedadaObrigatoria } from '../src/core/ambiente-hospedado.mjs';
import { configuracaoDeChaves } from '../src/core/chaves-dados.mjs';
import { opcoesTlsPg } from '../src/core/tls-pg.mjs';

const base = {
  NETLIFY: 'true', CONTEXT: 'production', YF_AMBIENTE: 'homologacao',
  YF_HOSTS: 'homologacao.exemplo.invalid', YF_ASSINANTE: 'teste-netlify',
  DATABASE_URL: 'postgres://yf_runtime:senha@banco.exemplo.invalid/db',
  YF_DATABASE_URL_PROVISIONAMENTO: 'postgres://yf_provisionador:senha@banco.exemplo.invalid/db',
  YF_PG_CA: 'CA sintética', YF_CHAVES_DADOS: JSON.stringify({ 1: 'a'.repeat(64) }),
  YF_VERSAO_CHAVE_DADOS: '1', YF_CHAVE_INDICES: 'b'.repeat(64),
  YF_SEGREDO_PROVISIONAMENTO: 'p'.repeat(40), YF_SEGREDO_ACCESS: 's'.repeat(40),
  STRIPE_WEBHOOK_SECRET: 'whsec_' + 'w'.repeat(32), STRIPE_SECRET_KEY: 'sk_test_sintetica', STRIPE_PRICE_ID: 'price_sintetico',
};

test('Netlify exige ambiente explícito e recusa contexto indefinido ou plataformas conflitantes', () => {
  for (const alteracao of [{ YF_AMBIENTE: '' }, { YF_AMBIENTE: 'production' }, { CONTEXT: '' },
    { CONTEXT: 'desconhecido' }, { NETLIFY: '' }, { NETLIFY: 'sim' }, { VERCEL: '1' }, { VERCEL_ENV: 'preview' }]) {
    assert.throws(() => configHospedado({ ...base, ...alteracao }), /Netlify|NETLIFY|CONTEXT|YF_AMBIENTE|plataforma/i, JSON.stringify(alteracao));
  }
});

test('Netlify aceita sites separados no contexto production, mas confere modo Stripe também fora do cadastro', () => {
  for (const NETLIFY of ['true', '1']) {
    assert.equal(configHospedado({ ...base, NETLIFY }).stripe.livemode, false);
    assert.equal(configHospedado({ ...base, NETLIFY, YF_AMBIENTE: 'producao', STRIPE_SECRET_KEY: 'sk_live_sintetica' }).stripe.livemode, true);
  }
  for (const CONTEXT of ['production', 'deploy-preview', 'branch-deploy']) {
    assert.equal(configHospedado({ ...base, CONTEXT }).stripe.livemode, false);
    assert.throws(() => configHospedado({ ...base, CONTEXT, STRIPE_SECRET_KEY: 'sk_live_sintetica' }), /Stripe|STRIPE/);
  }
  for (const CONTEXT of ['deploy-preview', 'branch-deploy']) assert.throws(
    () => configHospedado({ ...base, CONTEXT, YF_AMBIENTE: 'producao', STRIPE_SECRET_KEY: 'sk_live_sintetica' }), /produção|producao|CONTEXT/);
  assert.throws(() => configHospedado({ ...base, YF_AMBIENTE: 'producao' }), /Stripe|STRIPE/);
});

test('Netlify exige segredo compartilhado, CA, chaves e conexão de provisionamento em todos os contextos', () => {
  for (const CONTEXT of ['production', 'deploy-preview', 'branch-deploy']) for (const campo of
    ['YF_SEGREDO_ACCESS', 'YF_PG_CA', 'YF_CHAVES_DADOS', 'YF_VERSAO_CHAVE_DADOS', 'YF_CHAVE_INDICES', 'YF_DATABASE_URL_PROVISIONAMENTO']) {
    assert.throws(() => configHospedado({ ...base, CONTEXT, [campo]: '' }), undefined, `${CONTEXT}: ${campo}`);
  }
});

test('Netlify nunca admite exceção de HTTP loopback nem TLS sem CA', () => {
  assert.throws(() => configHospedado({ ...base, YF_DEV_LOOPBACK_HTTP: '1' }), /YF_DEV_LOOPBACK_HTTP/);
  assert.throws(() => opcoesTlsPg('postgres://teste:senha@127.0.0.1/db', { ambiente: { NETLIFY: '1', CONTEXT: 'deploy-preview', YF_AMBIENTE: 'homologacao' } }), /CA/);
  assert.throws(() => opcoesTlsPg(base.DATABASE_URL, { ambiente: { ...base, YF_AMBIENTE: '' } }), /YF_AMBIENTE/);
  const o = opcoesTlsPg('postgres://teste:senha@127.0.0.1/db?sslmode=disable', { ambiente: base });
  assert.deepEqual(o.ssl, { ca: 'CA sintética', rejectUnauthorized: true });
  assert.equal(new URL(o.connectionString).search, '');
});

test('Netlify e Vercel homologação verificam papéis e permissões sem abrir rede neste teste', async () => {
  const anteriores = { ...process.env };
  const Pool = pg.Pool;
  const consultas = [];
  let papelInvalido = {};
  let permissao = true;
  pg.Pool = class {
    constructor(opcoes) { this.papel = new URL(opcoes.connectionString).username; }
    on() {}
    async end() {}
    async query(sql) {
      consultas.push({ sql, papel: this.papel });
      return { rows: [sql.includes('pg_roles')
        ? { papel: this.papel, sessao: this.papel, rolbypassrls: false, rolsuper: false, rolcreaterole: false, ...papelInvalido }
        : { schema: true, ler: true, apagar: true, ler_fisico: true, apagar_fisico: true, cifra: permissao }] };
    }
  };
  let conexao;
  try {
    for (const k of ['VERCEL', 'VERCEL_ENV']) delete process.env[k];
    Object.assign(process.env, base);
    conexao = await import('../src/core/conexao.mjs?netlify-seguranca');
    await conexao.verificarPapeisDeProducao();
    assert.deepEqual(consultas.filter(q => q.sql.includes('pg_roles')).map(q => q.papel).sort(), ['yf_provisionador', 'yf_runtime']);
    for (const falha of [{ papel: 'postgres' }, { sessao: 'postgres' }, { rolbypassrls: true }, { rolsuper: true }, { rolcreaterole: true }]) {
      papelInvalido = falha;
      await assert.rejects(() => conexao.verificarPapeisDeProducao(), /Papel de banco/);
    }
    papelInvalido = {};
    permissao = false;
    await assert.rejects(() => conexao.verificarPapeisDeProducao(), /Permissões de exclusão/);
    await conexao.fechar();
    delete process.env.YF_DATABASE_URL_PROVISIONAMENTO;
    assert.throws(() => conexao.poolProvisionamento(), /YF_DATABASE_URL_PROVISIONAMENTO/);
    // A homologação financeira em contexto production mantém o mesmo preflight.
    Object.assign(process.env, base, { VERCEL: '1', VERCEL_ENV: 'production', YF_AMBIENTE: 'homologacao' });
    delete process.env.NETLIFY; delete process.env.CONTEXT;
    papelInvalido = {}; permissao = true; consultas.length = 0;
    await conexao.verificarPapeisDeProducao();
    assert.deepEqual(consultas.filter(q => q.sql.includes('pg_roles')).map(q => q.papel).sort(), ['yf_provisionador', 'yf_runtime']);
    papelInvalido = { rolbypassrls: true };
    await assert.rejects(() => conexao.verificarPapeisDeProducao(), /Papel de banco/);
  } finally {
    await conexao?.fechar();
    pg.Pool = Pool;
    for (const k of Object.keys(process.env)) if (!(k in anteriores)) delete process.env[k];
    Object.assign(process.env, anteriores);
  }
});

const { NETLIFY: ignorarNetlify, CONTEXT: ignorarContext, ...baseVercel } = base;

test('Vercel production pode ser homologação explícita, com Stripe test nos dois modos de cadastro', () => {
  for (const cadastro of [false, true]) {
    const env = { ...baseVercel, VERCEL: '1', VERCEL_ENV: 'production',
      ...(cadastro ? { YF_URL_CADASTRO: 'https://homologacao.exemplo.invalid' } : {}) };
    assert.equal(configHospedado(env).stripe.livemode, false);
    assert.throws(() => configHospedado({ ...env, STRIPE_SECRET_KEY: 'sk_live_sintetica' }), /STRIPE/);
  }
});

test('Vercel preserva defaults production/live e preview/test sem YF_AMBIENTE, inclusive fora do cadastro', () => {
  const { YF_AMBIENTE, ...legado } = baseVercel;
  for (const cadastro of [false, true]) {
    const env = { ...legado, VERCEL: '1', ...(cadastro ? { YF_URL_CADASTRO: 'https://homologacao.exemplo.invalid' } : {}) };
    assert.equal(ambienteHospedado({ ...env, VERCEL_ENV: 'production' }).ambiente, 'producao');
    assert.equal(ambienteHospedado({ ...env, VERCEL_ENV: 'preview' }).ambiente, 'homologacao');
    assert.equal(configHospedado({ ...env, VERCEL_ENV: 'production', STRIPE_SECRET_KEY: 'sk_live_sintetica' }).stripe.livemode, true);
    assert.throws(() => configHospedado({ ...env, VERCEL_ENV: 'production' }), /STRIPE/);
    assert.equal(configHospedado({ ...env, VERCEL_ENV: 'preview' }).stripe.livemode, false);
    assert.throws(() => configHospedado({ ...env, VERCEL_ENV: 'preview', STRIPE_SECRET_KEY: 'sk_live_sintetica' }), /STRIPE/);
  }
});

test('Vercel recusa ambiente explícito inválido e produção financeira fora do contexto production', () => {
  for (const YF_AMBIENTE of ['', 'production', 'teste']) assert.throws(
    () => configHospedado({ ...baseVercel, VERCEL: '1', VERCEL_ENV: 'production', YF_AMBIENTE }), /YF_AMBIENTE/);
  for (const VERCEL_ENV of ['preview', 'development']) assert.throws(
    () => configHospedado({ ...baseVercel, VERCEL: '1', VERCEL_ENV, YF_AMBIENTE: 'producao', STRIPE_SECRET_KEY: 'sk_live_sintetica' }), /production|produção|producao/);
});

test('Vercel production homologação conserva guarda obrigatória de CA e cifra', () => {
  const env = { ...baseVercel, VERCEL: '1', VERCEL_ENV: 'production' };
  assert.equal(protecaoHospedadaObrigatoria(env), true);
  assert.throws(() => configHospedado({ ...env, YF_DEV_LOOPBACK_HTTP: '1' }), /YF_DEV_LOOPBACK_HTTP/);
  assert.throws(() => opcoesTlsPg(env.DATABASE_URL, { ambiente: { ...env, YF_PG_CA: '' } }), /CA/);
  assert.throws(() => configuracaoDeChaves({ obrigatoria: protecaoHospedadaObrigatoria(env), ambiente: { ...env, YF_CHAVES_DADOS: '' } }), /YF_CHAVES_DADOS/);
});
