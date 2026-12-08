/**
 * conexao.test.mjs — a quarta saída de rede (ADR-0060), e o smoke test do
 * Postgres de desenvolvimento.
 *
 * O smoke test PULA (nunca reprova) sem `DATABASE_URL`, para a suíte não
 * ficar refém do `.env` de cada máquina — mas carrega o `.env` primeiro, para
 * pular só quando o segredo de fato não existir em lugar nenhum.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { carregarEnv } from '../src/core/env.mjs';
import { pool, fechar, ErroDeConexao } from '../src/core/conexao.mjs';

carregarEnv();

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function arquivosDeSrc() {
  const encontrados = [];
  const percorrer = (dir) => {
    for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
      const completo = path.join(dir, entrada.name);
      if (entrada.isDirectory()) { percorrer(completo); continue; }
      if (/\.mjs$/.test(entrada.name)) encontrados.push(completo);
    }
  };
  percorrer(path.join(RAIZ, 'src'));
  return encontrados;
}

const relativo = (p) => path.relative(RAIZ, p).replace(/\\/g, '/');

test('DoD — o host de Postgres vem da configuração do ambiente', () => {
  const infracoes = [];
  for (const arquivo of arquivosDeSrc()) {
    const conteudo = fs.readFileSync(arquivo, 'utf8');
    if (/supabase\.co|pooler\.supabase\.com|qogpfhaeqlgznkrwanjl/.test(conteudo)) {
      infracoes.push(relativo(arquivo));
    }
  }
  assert.deepEqual(infracoes, [], `host de Postgres literal em código: ${infracoes.join(', ')}`);
});

test('DoD — os hosts api.* declarados em src/ correspondem aos provedores autorizados', () => {
  const hosts = [];
  for (const arquivo of arquivosDeSrc()) {
    const conteudo = fs.readFileSync(arquivo, 'utf8');
    for (const [, host] of conteudo.matchAll(/https:\/\/(api\.[a-z0-9.-]+)/g)) hosts.push(host);
  }
  assert.deepEqual(hosts.sort(), ['api.anthropic.com', 'api.resend.com', 'api.stripe.com', 'api.telegram.org']);
});

test('conexao.pool — recusa sem DATABASE_URL, em vez de conectar a lugar nenhum', () => {
  const original = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    assert.throws(() => pool(), ErroDeConexao);
  } finally {
    if (original !== undefined) process.env.DATABASE_URL = original;
  }
});

test('smoke — conecta no Postgres de desenvolvimento, roda select 1, fecha', async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip('DATABASE_URL não definida nesta máquina — smoke test pulado, não reprovado');
    return;
  }
  try {
    const r = await pool().query('select 1 as ok');
    assert.equal(r.rows[0].ok, 1);
  } finally {
    await fechar();
  }
});

// ---------------------------------------------------------------------------
// AUD-009 (A9-01): uma conexão perdida não pode derrubar o processo
// ---------------------------------------------------------------------------

test('AUD-009: `error` no pool (conexão OCIOSA perdida) tem ouvinte, e não vira exceção não tratada', async (t) => {
  if (!process.env.DATABASE_URL) return t.skip('DATABASE_URL ausente');
  const p = pool();
  // Sem ouvinte, `emit('error')` de um EventEmitter LANÇA, e no processo real
  // isso é `uncaughtException`: a instância cai com todas as requisições dela.
  assert.ok(p.listenerCount('error') > 0, 'o pool não tem ouvinte de `error`');
  assert.doesNotThrow(() => p.emit('error', Object.assign(new Error('Connection terminated unexpectedly'), { code: 'ECONNRESET' })));
});

test('AUD-009: `error` num cliente EMPRESTADO tem ouvinte desde o `connect`', async (t) => {
  if (!process.env.DATABASE_URL) return t.skip('DATABASE_URL ausente');
  const p = pool();
  const cliente = new EventEmitter();
  // O pg-pool emite `connect` com cada cliente novo. É ali que o ouvinte entra.
  p.emit('connect', cliente);
  assert.ok(cliente.listenerCount('error') > 0, 'o cliente novo ficou sem ouvinte de `error`');
  assert.doesNotThrow(() => cliente.emit('error', new Error('Connection terminated unexpectedly')));
});
