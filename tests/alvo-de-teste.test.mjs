/**
 * alvo-de-teste.test.mjs — a suíte e a limpeza só rodam contra o banco do `.env`
 * (AUD-014, achado A2-01).
 *
 * `process.loadEnvFile` NÃO sobrescreve variável já definida. Uma
 * `DATABASE_URL` de produção esquecida na janela do terminal (o ADR-0061 §2
 * manda passá-la "na invocação", e no PowerShell ela fica viva na janela
 * inteira) vencia o `.env` em silêncio, e a suíte e a limpeza de schemas de
 * teste rodavam contra a produção.
 *
 * Nenhum caso aqui toca rede: os hosts são fictícios.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { divergenciasDoEnv, exigirAlvoDoEnv } from '../src/core/env.mjs';
import { ErroDeConfiguracao } from '../src/core/modo.mjs';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEV = 'postgres://dev:segredo-dev@dev.exemplo.test:6543/postgres';
const PROD = 'postgres://prod:segredo-prod@prod.exemplo.test:6543/postgres';
const NOMES_DOS_ALVOS = [
  'DATABASE_URL', 'DATABASE_URL_SESSAO',
  'YF_DATABASE_URL_PROVISIONAMENTO', 'YF_DATABASE_URL_TESTE_EXECUCAO',
];

function raizComEnv(conteudo) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financas-alvo-'));
  if (conteudo !== null) fs.writeFileSync(path.join(dir, '.env'), conteudo, 'utf8');
  return dir;
}

test('AUD-014: variável do shell diferente da do `.env` é acusada pelo NOME, nunca pelo valor', () => {
  const autorizadas = Object.fromEntries(NOMES_DOS_ALVOS.map((nome) => [nome, DEV]));
  const raiz = raizComEnv(Object.entries(autorizadas).map(([nome, url]) => nome + '=' + url).join('\n'));
  assert.doesNotThrow(() => exigirAlvoDoEnv({ raiz, ambiente: autorizadas }));
  for (const nome of NOMES_DOS_ALVOS) {
    const ambiente = { ...autorizadas, [nome]: PROD };
    assert.deepEqual(divergenciasDoEnv({ raiz, ambiente }), [nome]);
    assert.throws(
      () => exigirAlvoDoEnv({ raiz, ambiente }),
      (e) => e instanceof ErroDeConfiguracao
        && e.message.includes(nome)
        && !e.message.includes('segredo')
        && !e.message.includes('exemplo.test'),
      'a recusa tem de nomear a variável e não pode carregar a URL (ela tem a senha)',
    );
  }
});

test('AUD-014: ambiente igual ao `.env` passa', () => {
  const raiz = raizComEnv(`DATABASE_URL=${DEV}\nDATABASE_URL_SESSAO="${DEV}"\n`);
  assert.deepEqual(divergenciasDoEnv({ raiz, ambiente: { DATABASE_URL: DEV, DATABASE_URL_SESSAO: DEV } }), []);
  assert.doesNotThrow(() => exigirAlvoDoEnv({ raiz, ambiente: { DATABASE_URL: DEV, DATABASE_URL_SESSAO: DEV } }));
});

test('AUD-014: variável de banco no shell que o `.env` NÃO declara também é divergência', () => {
  const raiz = raizComEnv(`DATABASE_URL=${DEV}\n`);
  const adicionais = NOMES_DOS_ALVOS.filter((nome) => nome !== 'DATABASE_URL');
  const ambiente = { DATABASE_URL: DEV, ...Object.fromEntries(adicionais.map((nome) => [nome, PROD])) };
  assert.deepEqual(divergenciasDoEnv({ raiz, ambiente }), adicionais);
});

test('AUD-014: sem `.env` não há com o que comparar, e a trava do ref de produção ainda vale', () => {
  const raiz = raizComEnv(null);
  assert.deepEqual(divergenciasDoEnv({ raiz, ambiente: { DATABASE_URL: DEV } }), []);
  assert.doesNotThrow(() => exigirAlvoDoEnv({ raiz, ambiente: { DATABASE_URL: DEV } }));

  const refDeProducao = 'abcprodref';
  const urlDeProducao = 'postgres://postgres.' + refDeProducao + ':x@pooler.exemplo.test:6543/postgres';
  for (const nome of NOMES_DOS_ALVOS) {
    const ambiente = { DATABASE_URL: DEV, [nome]: urlDeProducao, YF_REF_PRODUCAO: refDeProducao };
    assert.throws(
      () => exigirAlvoDoEnv({ raiz, ambiente }),
      (e) => e instanceof ErroDeConfiguracao && e.message.includes(nome)
        && /produção/.test(e.message) && !e.message.includes(refDeProducao),
    );
  }
});

test('AUD-014: a SUÍTE recusa subir com `DATABASE_URL` do shell diferente da do `.env`', (t) => {
  if (!fs.existsSync(path.join(RAIZ, '.env'))) return t.skip('sem .env na raiz');
  let saida = '';
  let codigo = 0;
  try {
    execFileSync(process.execPath, ['--import=./tests/setup.mjs', '-e', 'console.log("SUBIU")'], {
      cwd: RAIZ,
      env: { ...process.env, DATABASE_URL: PROD },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (e) {
    codigo = e.status;
    saida = `${e.stdout ?? ''}${e.stderr ?? ''}`;
  }
  assert.notEqual(codigo, 0, 'a suíte subiu apontando para um banco que não é o do `.env`');
  assert.ok(!saida.includes('SUBIU'));
  assert.match(saida, /DATABASE_URL/);
  assert.ok(!saida.includes('segredo-prod'), 'a recusa imprimiu a URL, que carrega a senha');
});

test('AUD-014: a LIMPEZA de schemas de teste recusa rodar com o alvo divergente, antes de conectar', (t) => {
  if (!fs.existsSync(path.join(RAIZ, '.env'))) return t.skip('sem .env na raiz');
  let saida = '';
  let codigo = 0;
  try {
    saida = execFileSync(process.execPath, ['src/ferramentas/limpar-schemas-de-teste.mjs'], {
      cwd: RAIZ,
      env: { ...process.env, DATABASE_URL: PROD, DATABASE_URL_SESSAO: PROD },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 20_000,
    });
  } catch (e) {
    codigo = e.status;
    saida = `${e.stdout ?? ''}${e.stderr ?? ''}`;
  }
  assert.notEqual(codigo, 0, 'a limpeza rodou com o alvo do shell');
  assert.match(saida, /DATABASE_URL/);
  assert.ok(!/conectado|ENOTFOUND|ECONNREFUSED|getaddrinfo/.test(saida), `a limpeza chegou a tentar conectar: ${saida.slice(0, 300)}`);
  assert.ok(!saida.includes('segredo-prod'));
});
