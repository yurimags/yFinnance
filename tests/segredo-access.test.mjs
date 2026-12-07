/**
 * ⛔ O segredo do access token precisa ser o MESMO em todas as instâncias.
 *
 * Achado na conferência do preview em 03/12/2026. `dominio/auth.mjs` sorteava
 * o segredo de assinatura na memória a cada subida. Na era local havia um
 * processo só, e isso bastava. Na Vercel a função sobe em mais de uma
 * instância: o login saiu de uma, as chamadas paralelas seguintes caíram numa
 * instância nova (subida às 01:08:59) e tomaram 401 "sessão expirada" às
 * 01:09:09. O cliente renova antes de expirar, e não depois de um 401, então
 * a tela ficava presa no erro.
 *
 * Duas instâncias da função são simuladas aqui com duas cargas do mesmo
 * módulo: a `?instancia=` na URL faz o carregador de ES modules tratá-las como
 * módulos distintos, cada um com o próprio segredo sorteado.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEGREDO_MINIMO, configHospedado } from '../src/core/modo.mjs';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const usuario = { usuario_id: 7, email: 'dono@exemplo.test', papel: 'dono' };

async function instancia(nome) {
  return import(`../src/dominio/auth.mjs?instancia=${nome}`);
}

const BASE = {
  YF_HOSTS: 'exemplo.test',
  DATABASE_URL: 'postgresql://naoexiste:naoexiste@127.0.0.1:5432/naoexiste',
  YF_SEGREDO_PROVISIONAMENTO: 'p'.repeat(SEGREDO_MINIMO),
  YF_ASSINANTE: 'teste-segredo-access',
  STRIPE_WEBHOOK_SECRET: 'whsec_' + 'x'.repeat(32),
  STRIPE_SECRET_KEY: 'sk_test_x',
  STRIPE_PRICE_ID: 'price_x',
};

test('ACCESS: sem segredo definido, a segunda instância recusa o token da primeira', async () => {
  const a = await instancia('sem-segredo-a');
  const b = await instancia('sem-segredo-b');
  const { token } = a.emitirAccess(usuario, { tenant: 'preview' });
  assert.ok(a.verificarAccess(token, { tenant: 'preview' }), 'a própria instância precisa aceitar');
  assert.equal(b.verificarAccess(token, { tenant: 'preview' }), null, 'é o defeito que o segredo compartilhado resolve');
});

test('ACCESS: com o mesmo segredo, a segunda instância aceita o token da primeira', async () => {
  const a = await instancia('com-segredo-a');
  const b = await instancia('com-segredo-b');
  const segredo = 's'.repeat(SEGREDO_MINIMO + 8);
  a.definirSegredoDeAcesso(segredo);
  b.definirSegredoDeAcesso(segredo);

  const { token } = a.emitirAccess(usuario, { tenant: 'preview' });
  const lido = b.verificarAccess(token, { tenant: 'preview' });
  assert.ok(lido, 'o token emitido em A tem de valer em B');
  assert.equal(lido.sub, 7);
  assert.equal(b.verificarAccess(token, { tenant: 'outro' }), null, 'o vínculo com o assinante continua valendo');
});

test('ACCESS: segredo diferente continua recusando', async () => {
  const a = await instancia('segredo-diferente-a');
  const b = await instancia('segredo-diferente-b');
  a.definirSegredoDeAcesso('a'.repeat(SEGREDO_MINIMO));
  b.definirSegredoDeAcesso('b'.repeat(SEGREDO_MINIMO));
  const { token } = a.emitirAccess(usuario);
  assert.equal(b.verificarAccess(token), null);
});

test('ACCESS: segredo curto ou vazio é recusado', async () => {
  const a = await instancia('curto');
  assert.throws(() => a.definirSegredoDeAcesso('curto'), /mínimo/);
  assert.throws(() => a.definirSegredoDeAcesso(''), /mínimo/);
});

test('MODO: no Vercel, YF_SEGREDO_ACCESS é obrigatória', () => {
  assert.throws(
    () => configHospedado({ ...BASE, VERCEL: '1' }),
    (e) => e.name === 'ErroDeConfiguracao' && e.message.includes('YF_SEGREDO_ACCESS'),
  );
  const cfg = configHospedado({ ...BASE, VERCEL: '1', YF_SEGREDO_ACCESS: 'x'.repeat(SEGREDO_MINIMO) });
  assert.equal(cfg.segredoAccess, 'x'.repeat(SEGREDO_MINIMO));
});

test('MODO: YF_SEGREDO_ACCESS curta ou igual ao segredo de provisionamento é recusada', () => {
  assert.throws(
    () => configHospedado({ ...BASE, YF_SEGREDO_ACCESS: 'curta' }),
    /YF_SEGREDO_ACCESS tem 5 caracteres/,
  );
  assert.throws(
    () => configHospedado({ ...BASE, YF_SEGREDO_ACCESS: BASE.YF_SEGREDO_PROVISIONAMENTO }),
    /YF_SEGREDO_ACCESS.*YF_SEGREDO_PROVISIONAMENTO/,
  );
});

test('MODO: fora do Vercel, sem YF_SEGREDO_ACCESS, o processo único sorteia o próprio', () => {
  assert.equal(configHospedado(BASE).segredoAccess, null);
});

test('PORTÃO: os dois entrypoints entregam o segredo ao módulo de autenticação', () => {
  for (const [arquivo, variavel] of [['api/proxy.mjs', 'cfg'], ['servidor-hospedado.mjs', 'config']]) {
    const fonte = fs.readFileSync(path.join(RAIZ, arquivo), 'utf8');
    assert.match(
      fonte,
      new RegExp(String.raw`definirSegredoDeAcesso\(\s*${variavel}\.segredoAccess\s*\)`),
      `${arquivo} não chama definirSegredoDeAcesso(${variavel}.segredoAccess)`,
    );
  }
});

test('PORTÃO: .env.example documenta YF_SEGREDO_ACCESS', () => {
  const exemplo = fs.readFileSync(path.join(RAIZ, '.env.example'), 'utf8');
  assert.match(exemplo, /YF_SEGREDO_ACCESS=/);
});
