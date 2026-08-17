/**
 * Portão B.1 — a fronteira de tenant, que FALHA FECHADO.
 *
 * Este arquivo mede a *forma* do identificador e a *montagem* do caminho. Quem
 * mede o isolamento de verdade — dois assinantes com dados diferentes, backup,
 * exclusão — é `isolamento.test.mjs`, e ele é o portão que vale.
 *
 * A ordem importa e está no ADR-0041 §4: nada abre o cadastro de um segundo
 * dono antes destes dois estarem verdes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ErroDeTenant,
  FORMA_TENANT,
  novoIdDeTenant,
  validarTenant,
  raizDosTenants,
  caminhosDoTenant,
  tenantExiste,
  listarTenants,
} from '../src/core/tenant.mjs';
import { ErroDeConfiguracao } from '../src/core/modo.mjs';

function temp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'financas-tn-'));
}

// ---------------------------------------------------------------------------
// A forma
// ---------------------------------------------------------------------------

test('o identificador sorteado é válido, e dois sorteios não colidem', () => {
  const a = novoIdDeTenant();
  const b = novoIdDeTenant();
  assert.match(a, FORMA_TENANT);
  assert.equal(validarTenant(a), a);
  assert.notEqual(a, b);
  // 128 bits em hex + prefixo.
  assert.equal(a.length, 33);
});

/**
 * ⛔ O caso que define a arquitetura.
 *
 * A entrada fora da forma é RECUSADA, nunca saneada. Se `validarTenant`
 * normalizasse — aparando, minusculando, trocando o que não casa por `-` —
 * duas entradas distintas virariam o mesmo diretório, e dois assinantes
 * pagantes dividiriam o banco. Um saneador aqui é indistinguível de um
 * validador em toda revisão, e produz o oposto do que o ADR-0041 vende.
 */
test('recusa tudo o que poderia escapar da raiz ou colidir com outro assinante', () => {
  const proibidos = [
    ['', 'vazio'],
    ['..', 'referência ao pai'],
    ['.', 'referência a si'],
    ['../outro', 'traversal explícito'],
    ['..\\outro', 'traversal com separador do Windows'],
    ['a/b', 'separador posix'],
    ['a\\b', 'separador do Windows'],
    ['/etc/passwd', 'caminho absoluto posix'],
    ['C:\\Windows', 'caminho absoluto do Windows'],
    ['C:algo', 'relativo a outra unidade'],
    ['a b', 'espaço'],
    [' abc', 'espaço à esquerda'],
    ['abc ', 'espaço à direita'],
    ['ab', 'curto demais'],
    ['a'.repeat(64), 'longo demais'],
    ['-abc', 'começa com hífen'],
    ['ab.c', 'ponto no meio'],
    ['ab_c', 'sublinhado'],
    ['ab%2fc', 'separador percent-encoded'],
    ['ção', 'fora do ASCII'],
    ['abc\u0000def', 'byte nulo'],
    ['abc\ndef', 'quebra de linha'],
    ['abc\u007f', 'DEL'],
  ];

  for (const [entrada, porque] of proibidos) {
    assert.throws(
      () => validarTenant(entrada),
      ErroDeTenant,
      `deveria recusar ${JSON.stringify(entrada)} (${porque})`,
    );
  }
});

test('recusa o que não é texto — sem coerção silenciosa', () => {
  for (const entrada of [null, undefined, 42, {}, [], true, Symbol('x')]) {
    assert.throws(() => validarTenant(entrada), ErroDeTenant, `deveria recusar ${String(entrada)}`);
  }
});

/**
 * ⛔ Windows e macOS não diferenciam caixa no sistema de arquivos; Linux
 * diferencia. Se `Alice` fosse aceito e normalizado para `alice`, os dois
 * assinantes dividiriam o diretório nos três sistemas. Se fosse aceito COMO
 * ESTÁ, dividiriam em dois dos três — o pior dos mundos, porque o teste passa
 * na máquina de quem escreve e o vazamento acontece em produção.
 *
 * A saída é recusar a caixa alta: a colisão deixa de existir por construção.
 */
test('caixa alta é RECUSADA — colisão maiúscula/minúscula é impossível por construção', () => {
  assert.throws(() => validarTenant('Alice'), ErroDeTenant);
  assert.throws(() => validarTenant('ALICE'), ErroDeTenant);
  assert.throws(() => validarTenant('aLice'), ErroDeTenant);
  assert.equal(validarTenant('alice'), 'alice');

  // O recíproco: nenhum identificador ACEITO tem caixa alta, logo dois
  // identificadores aceitos distintos nunca dobram sob case-folding.
  const dir = temp();
  const raiz = raizDosTenants(dir);
  const aceitos = ['alice', 'alice2', 'a-lice', novoIdDeTenant(), novoIdDeTenant()];
  const dobrados = new Set(aceitos.map((id) => caminhosDoTenant(id, raiz).dir.toLowerCase()));
  assert.equal(dobrados.size, aceitos.length, 'dois assinantes aceitos colidiram sob case-folding');
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Os caminhos
// ---------------------------------------------------------------------------

test('raizDosTenants FALHA FECHADO: sem diretório de dados não há raiz default', () => {
  for (const vazio of [undefined, null, '', '   ']) {
    assert.throws(() => raizDosTenants(vazio), ErroDeConfiguracao, `deveria lançar para ${JSON.stringify(vazio)}`);
  }
  assert.equal(raizDosTenants('/vol'), path.join('/vol', 'tenants'));
});

test('caminhosDoTenant dá QUATRO caminhos, todos dentro do diretório do assinante', () => {
  const dir = temp();
  const raiz = raizDosTenants(dir);
  const c = caminhosDoTenant('alice', raiz);

  assert.equal(c.id, 'alice');
  assert.equal(c.dir, path.resolve(raiz, 'alice'));
  for (const chave of ['caminhoBanco', 'dirBackups', 'dirImportar', 'dirAnexos']) {
    assert.ok(
      c[chave].startsWith(c.dir + path.sep),
      `${chave} (${c[chave]}) tem de ficar dentro do diretório do assinante`,
    );
  }
  // Nada compartilhado: os quatro são distintos entre si.
  const todos = [c.caminhoBanco, c.dirBackups, c.dirImportar, c.dirAnexos];
  assert.equal(new Set(todos).size, 4);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('DOIS assinantes não compartilham NENHUM caminho', () => {
  const dir = temp();
  const raiz = raizDosTenants(dir);
  const a = caminhosDoTenant('alice', raiz);
  const b = caminhosDoTenant('bruno', raiz);

  const deA = [a.dir, a.caminhoBanco, a.dirBackups, a.dirImportar, a.dirAnexos];
  const deB = [b.dir, b.caminhoBanco, b.dirBackups, b.dirImportar, b.dirAnexos];
  for (const x of deA) assert.ok(!deB.includes(x), `${x} apareceu nos dois assinantes`);
  // E nenhum dos dois contém o outro.
  assert.ok(!a.dir.startsWith(b.dir + path.sep));
  assert.ok(!b.dir.startsWith(a.dir + path.sep));

  fs.rmSync(dir, { recursive: true, force: true });
});

test('caminhosDoTenant exige a raiz — não inventa uma', () => {
  for (const vazio of [undefined, null, '', '  ']) {
    assert.throws(() => caminhosDoTenant('alice', vazio), ErroDeConfiguracao);
  }
});

test('tenantExiste não cria nada, e listarTenants ignora o que não tem a forma', () => {
  const dir = temp();
  const raiz = raizDosTenants(dir);

  // Raiz que ainda não existe: lista vazia, e não exceção — o primeiro deploy
  // roda antes de haver qualquer assinante.
  assert.deepEqual(listarTenants(raiz), []);
  assert.equal(tenantExiste('alice', raiz), false);
  assert.equal(fs.existsSync(raiz), false, 'tenantExiste não pode criar diretório');

  fs.mkdirSync(path.join(raiz, 'alice'), { recursive: true });
  fs.mkdirSync(path.join(raiz, 'bruno'), { recursive: true });
  // Restos que NÃO são assinante: um arquivo solto e um diretório fora da forma.
  fs.writeFileSync(path.join(raiz, 'assinantes.db'), 'x');
  fs.mkdirSync(path.join(raiz, 'copia_antiga'), { recursive: true });

  assert.deepEqual(listarTenants(raiz), ['alice', 'bruno']);
  assert.equal(tenantExiste('alice', raiz), true);
  assert.equal(tenantExiste('carla', raiz), false);

  fs.rmSync(dir, { recursive: true, force: true });
});
