/**
 * ⛔ PORTÃO B.1b — o access token é DE UM ASSINANTE, e de mais nenhum.
 *
 * ## O defeito que este arquivo existe para impedir
 *
 * Medido em 16/08/2026, antes da correção:
 *
 *     token emitido no tenant A verifica no processo todo? true
 *     payload: {"sub":1,"email":"a@a.com","papel":"dono","iat":…,"exp":…}
 *     carrega tenant? false
 *
 * Duas propriedades se somam, e nenhuma delas é defeito sozinha:
 *
 *   1. `SEGREDO`, em `dominio/auth.mjs`, é sorteado UMA VEZ por processo. Todo
 *      assinante servido por aquele processo compartilha a chave de assinatura;
 *   2. na arquitetura A do ADR-0041 cada assinante tem o próprio banco, e o
 *      primeiro usuário de cada banco recebe `usuario_id = 1`.
 *
 * Juntas: o `sub` do token não distingue ninguém. `sub: 1` é o dono de todos os
 * assinantes ao mesmo tempo, e a assinatura confere em todos. Não é um ataque —
 * é o cliente A abrindo o endereço do cliente B com o próprio token no bolso.
 *
 * ## Por que ele estava DORMENTE, e por que isso é o mais perigoso
 *
 * Com um assinante só, o defeito não tem como se manifestar: não existe segundo
 * banco para o token alcançar. Ele acorda exatamente no commit que provisiona o
 * segundo assinante — que é o passo seguinte do ADR-0041 §4. Um defeito que
 * nasce pronto e espera outra tarefa é invisível a toda revisão da tarefa que
 * o introduziu, e a suíte de 466 testes ficou verde durante todo o período.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepararBanco } from '../src/app.mjs';
import { fechar } from '../src/core/banco.mjs';
import { caminhosDoTenant, raizDosTenants, novoIdDeTenant } from '../src/core/tenant.mjs';
import * as auth from '../src/dominio/auth.mjs';

const SENHA = 'senha-bem-longa-1';

function raizTemp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'financas-sess-'));
}

/** Um assinante de verdade, com o dono cadastrado e a sessão aberta. */
function assinanteComDono(raiz, email) {
  const id = novoIdDeTenant();
  const c = caminhosDoTenant(id, raiz);
  const { db } = prepararBanco({
    caminhoBanco: c.caminhoBanco,
    dirBackups: c.dirBackups,
    dirImportar: c.dirImportar,
    dirAnexos: c.dirAnexos,
    comBackupAutomatico: false,
    silencioso: true,
  });
  auth.registrar_(db, { email, senha: SENHA });
  const usuario = auth.porEmail(db, email);
  const sessao = auth.abrirSessao(db, usuario, { tenant: id });
  return { id, db, usuario, access: sessao.access.token };
}

// ---------------------------------------------------------------------------

/**
 * A premissa do defeito, medida em vez de afirmada.
 *
 * Se um dia o `usuario_id` do dono deixar de ser 1 em todo banco, este caso
 * reprova e o comentário acima passa a estar errado — que é o que se quer de
 * uma premissa escrita em teste.
 */
test('a premissa: o dono de CADA assinante recebe usuario_id = 1', () => {
  const dirDados = raizTemp();
  const raiz = raizDosTenants(dirDados);
  const a = assinanteComDono(raiz, 'alice@exemplo.com');
  const b = assinanteComDono(raiz, 'bruno@exemplo.com');

  assert.equal(a.usuario.usuario_id, 1);
  assert.equal(b.usuario.usuario_id, 1);
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.usuario.email, b.usuario.email);

  fechar(a.db);
  fechar(b.db);
  fs.rmSync(dirDados, { recursive: true, force: true });
});

/** ⛔ O caso que vale: o token de um NÃO abre o outro. */
test('o access token de um assinante NÃO verifica no outro', () => {
  const dirDados = raizTemp();
  const raiz = raizDosTenants(dirDados);
  const a = assinanteComDono(raiz, 'alice@exemplo.com');
  const b = assinanteComDono(raiz, 'bruno@exemplo.com');

  // No dono dele, funciona.
  const naCasa = auth.verificarAccess(a.access, { tenant: a.id });
  assert.ok(naCasa, 'o token da Alice tem de valer no assinante da Alice');
  assert.equal(naCasa.sub, 1);
  assert.equal(naCasa.ten, a.id);

  // No do vizinho, não.
  assert.equal(
    auth.verificarAccess(a.access, { tenant: b.id }),
    null,
    'o token da Alice foi aceito no assinante do Bruno',
  );
  assert.equal(
    auth.verificarAccess(b.access, { tenant: a.id }),
    null,
    'o token do Bruno foi aceito no assinante da Alice',
  );

  fechar(a.db);
  fechar(b.db);
  fs.rmSync(dirDados, { recursive: true, force: true });
});

/**
 * A simetria é o que faz isto falhar fechado.
 *
 * Se só o sentido "token com tenant errado" fosse conferido, bastaria emitir um
 * token SEM `ten` para valer em todo assinante — e essa é exatamente a forma
 * dos tokens que existiam antes desta correção. O sentido inverso ("token de
 * assinante onde não se espera assinante") fecha o modo local pelo mesmo preço.
 */
test('recusa nos DOIS sentidos: sem vínculo onde se espera, e com vínculo onde não se espera', () => {
  const u = { usuario_id: 1, email: 'a@exemplo.com', papel: 'dono' };

  const semVinculo = auth.emitirAccess(u).token;
  const comVinculo = auth.emitirAccess(u, { tenant: 'alice' }).token;

  // Token velho (sem `ten`) não vale onde há assinante.
  assert.equal(auth.verificarAccess(semVinculo, { tenant: 'alice' }), null);
  // Token de assinante não vale no modo local.
  assert.equal(auth.verificarAccess(comVinculo), null);
  assert.equal(auth.verificarAccess(comVinculo, { tenant: null }), null);

  // E cada um vale no seu lugar.
  assert.ok(auth.verificarAccess(semVinculo));
  assert.ok(auth.verificarAccess(comVinculo, { tenant: 'alice' }));
});

test('o vínculo é comparado sem coerção e sem normalizar a caixa', () => {
  const u = { usuario_id: 1, email: 'a@exemplo.com', papel: 'dono' };
  const token = auth.emitirAccess(u, { tenant: 'alice' }).token;

  for (const errado of ['Alice', 'ALICE', 'alice ', ' alice', 'alic', 'alice2', '', 0, false, undefined]) {
    assert.equal(
      auth.verificarAccess(token, { tenant: errado }),
      null,
      `deveria recusar tenant ${JSON.stringify(errado)}`,
    );
  }
  assert.ok(auth.verificarAccess(token, { tenant: 'alice' }));
});

test('emitir com tenant fora da forma LANÇA — não emite token frouxo', () => {
  const u = { usuario_id: 1, email: 'a@exemplo.com', papel: 'dono' };
  for (const ruim of ['../fora', 'Alice', 'a/b', '', 'ab']) {
    assert.throws(() => auth.emitirAccess(u, { tenant: ruim }), /assinante/i, `deveria recusar ${JSON.stringify(ruim)}`);
  }
});

/**
 * O caminho completo: `abrirSessao` e `renovar` propagam o vínculo.
 *
 * Os três lugares que abrem sessão (registrar, login, refresh) passam pelo
 * mesmo `deOnde(req, ctx)`, e este caso prova que o token que sai deles carrega
 * o assinante. Sem isto, o login funcionaria e a renovação devolveria um token
 * global — defeito que só apareceria 15 minutos depois de entrar.
 */
test('abrirSessao e renovar emitem token JÁ vinculado ao assinante', () => {
  const dirDados = raizTemp();
  const raiz = raizDosTenants(dirDados);
  const a = assinanteComDono(raiz, 'alice@exemplo.com');
  const outro = novoIdDeTenant();

  assert.ok(auth.verificarAccess(a.access, { tenant: a.id }), 'abrirSessao');
  assert.equal(auth.verificarAccess(a.access, { tenant: outro }), null);

  const s = auth.abrirSessao(a.db, a.usuario, { tenant: a.id });
  const renovada = auth.renovar(a.db, s.refresh.token, { tenant: a.id });
  assert.ok(auth.verificarAccess(renovada.access.token, { tenant: a.id }), 'renovar');
  assert.equal(auth.verificarAccess(renovada.access.token, { tenant: outro }), null);

  fechar(a.db);
  fs.rmSync(dirDados, { recursive: true, force: true });
});
