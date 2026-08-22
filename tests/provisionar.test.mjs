/**
 * Portão B.4 — nasce um assinante, e a barreira do segundo dono CONTINUA de pé.
 *
 * ⛔ Este arquivo mede as duas metades de uma mesma frase, e elas puxam para
 * lados opostos:
 *
 *   · o app tem de aceitar o PRÓXIMO ASSINANTE (um tenant novo, um banco novo);
 *   · o app tem de continuar recusando o SEGUNDO USUÁRIO dentro de um tenant.
 *
 * A §B.4 do prompt tratava as duas como a mesma coisa e pedia para afrouxar
 * `registrar_`. Medido, elas são independentes: dois assinantes já funcionam
 * sem tocar em `registrar_`, e afrouxá-lo abriria o cadastro de um estranho
 * DENTRO do banco de um cliente pagante. Ver o cabeçalho de `provisionar.mjs`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fechar, abrir, verificarIntegridade } from '../src/core/banco.mjs';
import { raizDosTenants, listarTenants, caminhosDoTenant, FORMA_TENANT } from '../src/core/tenant.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import * as auth from '../src/dominio/auth.mjs';
import { provisionarAssinante, excluirAssinante } from '../src/provisionar.mjs';
import {
  prepararDeTeste, fecharBanco, registroMigrado,
} from './ajuda.mjs';

const SENHA = 'senha-bem-longa-1';
const T0 = new Date('2026-08-16T12:00:00.000Z');
const maisDias = (d) => new Date(T0.getTime() + d * 86_400_000);

function temp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'financas-prov-'));
}

// ---------------------------------------------------------------------------

test('provisionar cria registro, diretório, banco migrado e o dono', async () => {
  const dir = temp();
  const r = await provisionarAssinante(dir, { email: 'alice@exemplo.com', senha: SENHA, nome: 'Alice' });

  assert.match(r.assinante.tenant, FORMA_TENANT);
  assert.equal(r.assinante.estado, 'pendente');
  assert.equal(r.usuario.email, 'alice@exemplo.com');
  assert.equal(r.usuario.papel, 'dono');

  // O banco existe, está migrado e íntegro.
  assert.equal(fs.existsSync(r.caminhos.caminhoBanco), true);
  const db = abrir(r.caminhos.caminhoBanco);
  assert.equal((await verificarIntegridade(db)).ok, true);
  assert.equal(await auth.quantosUsuarios(db), 1);
  await fecharBanco(db);

  // E os quatro diretórios do assinante nasceram.
  for (const d of [r.caminhos.dirBackups, r.caminhos.dirImportar, r.caminhos.dirAnexos]) {
    assert.equal(fs.existsSync(d), true, `${d} não foi criado`);
  }

  fs.rmSync(dir, { recursive: true, force: true });
});

/** ⛔ O caso que a §B.4 pedia — e que não precisa de nenhuma barreira afrouxada. */
test('o PRÓXIMO assinante nasce sem tocar em registrar_', async () => {
  const dir = temp();
  const a = await provisionarAssinante(dir, { email: 'alice@exemplo.com', senha: SENHA });
  const b = await provisionarAssinante(dir, { email: 'bruno@exemplo.com', senha: SENHA });
  const c = await provisionarAssinante(dir, { email: 'carla@exemplo.com', senha: SENHA });

  const tenants = [a, b, c].map((x) => x.assinante.tenant);
  assert.equal(new Set(tenants).size, 3, 'três assinantes, três tenants');
  assert.deepEqual(listarTenants(raizDosTenants(dir)).sort(), [...tenants].sort());

  const registro = await registroMigrado();
  assert.equal(await assinantes.quantos(registro), 3);
  await fecharBanco(registro);

  // Cada um é dono do próprio banco, e de mais nenhum.
  for (const x of [a, b, c]) {
    const db = abrir(x.caminhos.caminhoBanco);
    const usuarios = (await db.todos('SELECT email FROM usuarios')).map((u) => u.email);
    assert.deepEqual(usuarios, [x.assinante.email]);
    await fecharBanco(db);
  }

  fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * ⛔ A barreira que NÃO cai.
 *
 * Se alguém "resolver" a §B.4 afrouxando `registrar_`, este caso reprova — e a
 * reprovação é o portão funcionando. Um segundo usuário dentro do banco de um
 * cliente pagante é um estranho com a chave da casa, não um recurso.
 */
test('DENTRO de um assinante, o segundo dono continua RECUSADO', async () => {
  const dir = temp();
  const a = await provisionarAssinante(dir, { email: 'alice@exemplo.com', senha: SENHA });

  const db = abrir(a.caminhos.caminhoBanco);
  await assert.rejects(() => auth.registrar_(db, { email: 'intruso@exemplo.com', senha: SENHA }),
    (e) => e.status === 409,
    'a barreira do segundo dono por tenant caiu',
  );
  assert.equal(await auth.quantosUsuarios(db), 1);
  await fecharBanco(db);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('e-mail repetido é recusado, e NÃO deixa tenant órfão para trás', async () => {
  const dir = temp();
  await provisionarAssinante(dir, { email: 'alice@exemplo.com', senha: SENHA });

  await assert.rejects(() => provisionarAssinante(dir, { email: 'ALICE@Exemplo.com', senha: SENHA }),
    (e) => e.status === 409,
  );

  assert.equal(listarTenants(raizDosTenants(dir)).length, 1, 'sobrou diretório de uma tentativa recusada');
  const registro = await registroMigrado();
  assert.equal(await assinantes.quantos(registro), 1);
  await fecharBanco(registro);

  fs.rmSync(dir, { recursive: true, force: true });
});

/**
 * A compensação: senha fraca reprova na ETAPA 4, depois de o registro e o banco
 * já existirem. Sem desfazer, sobraria um assinante registrado com um banco sem
 * dono — e a próxima tentativa com o mesmo e-mail bateria em "já existe".
 */
test('falha na última etapa desfaz TUDO o que aquela chamada criou', async () => {
  const dir = temp();
  await provisionarAssinante(dir, { email: 'alice@exemplo.com', senha: SENHA });
  const antes = listarTenants(raizDosTenants(dir));

  await assert.rejects(() => provisionarAssinante(dir, { email: 'bruno@exemplo.com', senha: 'curta' }), /senha/i);

  assert.deepEqual(listarTenants(raizDosTenants(dir)), antes, 'ficou diretório de uma chamada que falhou');
  const registro = await registroMigrado();
  assert.equal(await assinantes.quantos(registro), 1, 'ficou linha de registro de uma chamada que falhou');
  await fecharBanco(registro);

  // E a chamada seguinte, correta, funciona — prova que nada ficou trancado.
  const b = await provisionarAssinante(dir, { email: 'bruno@exemplo.com', senha: SENHA });
  assert.equal(b.usuario.email, 'bruno@exemplo.com');

  // A compensação apagou só o que era daquela chamada: a Alice continua inteira.
  const db = abrir(caminhosDoTenant(antes[0], raizDosTenants(dir)).caminhoBanco);
  assert.equal(await auth.quantosUsuarios(db), 1);
  await fecharBanco(db);

  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Exclusão
// ---------------------------------------------------------------------------

test('excluir RECUSA enquanto a retenção de 90 dias não venceu', async () => {
  const dir = temp();
  const a = await provisionarAssinante(dir, { email: 'alice@exemplo.com', senha: SENHA });
  const registro = await registroMigrado();
  await assinantes.definirEstado(registro, a.assinante.tenant, 'cancelada', { agora: T0 });
  await fecharBanco(registro);

  // Cancelada não é apagada: os 90 dias existem para o titular exportar.
  assert.throws(
    () => excluirAssinante(dir, a.assinante.tenant, { agora: maisDias(89) }),
    /retenção/i,
  );
  assert.equal(fs.existsSync(a.caminhos.caminhoBanco), true);

  // Vencida, apaga.
  const r = excluirAssinante(dir, a.assinante.tenant, { agora: maisDias(90) });
  assert.equal(r.tenant, a.assinante.tenant);
  assert.equal(fs.existsSync(a.caminhos.dir), false);
  assert.deepEqual(listarTenants(raizDosTenants(dir)), []);

  const r2 = await registroMigrado();
  assert.equal(await assinantes.quantos(r2), 0);
  await fechar(r2);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('a exclusão A PEDIDO do titular não espera prazo — e não toca o vizinho', async () => {
  const dir = temp();
  const a = await provisionarAssinante(dir, { email: 'alice@exemplo.com', senha: SENHA });
  const b = await provisionarAssinante(dir, { email: 'bruno@exemplo.com', senha: SENHA });

  excluirAssinante(dir, a.assinante.tenant, { agora: T0, forcar: true });

  assert.equal(fs.existsSync(a.caminhos.dir), false);
  assert.equal(fs.existsSync(b.caminhos.caminhoBanco), true, 'a exclusão da Alice alcançou o Bruno');

  const db = abrir(b.caminhos.caminhoBanco);
  assert.equal((await verificarIntegridade(db)).ok, true);
  assert.equal(await auth.quantosUsuarios(db), 1);
  await fecharBanco(db);

  const registro = await registroMigrado();
  assert.equal(await assinantes.quantos(registro), 1);
  assert.equal((await assinantes.porTenant(registro, b.assinante.tenant)).email, 'bruno@exemplo.com');
  assert.equal(await assinantes.porTenant(registro, a.assinante.tenant), null);
  await fecharBanco(registro);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('excluir um tenant que não existe é 404, e não apaga nada por engano', async () => {
  const dir = temp();
  const a = await provisionarAssinante(dir, { email: 'alice@exemplo.com', senha: SENHA });

  assert.throws(() => excluirAssinante(dir, 'tenant-que-nao-existe', { forcar: true }), (e) => e.status === 404);
  assert.throws(() => excluirAssinante(dir, '../fora', { forcar: true }), (e) => e.status === 404);
  assert.equal(fs.existsSync(a.caminhos.caminhoBanco), true);
  assert.equal(listarTenants(raizDosTenants(dir)).length, 1);

  fs.rmSync(dir, { recursive: true, force: true });
});
