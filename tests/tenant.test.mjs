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
import { fileURLToPath } from 'node:url';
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

const RAIZ_TENANT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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

/**
 * ⛔ O TETO DE 56, E OS DOIS LADOS QUE TÊM DE CONCORDAR (§0.4 mina 1).
 *
 * `max_identifier_length` é 63 BYTES, e o Postgres trunca em SILÊNCIO — sem
 * aviso, sem erro, sem nada no log. Medido em Postgres 17.6:
 *
 *   select ('tenant_'||repeat('a',56)||'b')::name
 *        = ('tenant_'||repeat('a',56)||'c')::name;   -- t  (dois slugs de 57)
 *   select ('tenant_'||repeat('a',55)||'b')::name
 *        = ('tenant_'||repeat('a',55)||'c')::name;   -- f  (dois slugs de 56)
 *
 * Um slug de 57 faz dois assinantes DISTINTOS caírem no MESMO schema, lendo e
 * escrevendo os dados um do outro. É o colapso exato do ADR-0041, sem nenhum
 * erro para denunciá-lo — o pior tipo de defeito que um isolamento pode ter.
 *
 * ⚠️ O teto vive em dois lugares, e um portão em cada um separadamente não
 * bastaria: o que causa o dano é eles DIVERGIREM. Se o dia em que alguém
 * alargar o regex daqui não for o dia em que `util.slug_valido` também alargar,
 * a mina reabre por um lado só. Por isso este caso lê o SQL e compara.
 */
test('TETO: o slug para em 56 — o limite é o do Postgres, não o do DNS', () => {
  const base = 'a'.repeat(60);

  assert.ok(FORMA_TENANT.test(`t${base.slice(0, 55)}`), 'um slug de 56 tem de ser ACEITO: 7 + 56 = 63, e cabe inteiro');
  assert.equal(`t${base.slice(0, 55)}`.length, 56);

  assert.ok(!FORMA_TENANT.test(`t${base.slice(0, 56)}`), 'um slug de 57 tem de ser RECUSADO: `tenant_` + 57 = 64, e o Postgres trunca em silêncio');

  // E o recíproco, que impede o conserto por excesso: apertar até 40 "também
  // resolveria" a mina, e quebraria identificadores válidos por nada.
  assert.ok(FORMA_TENANT.test('t' + 'b'.repeat(2)), 'o piso de 3 continua');
  assert.ok(!FORMA_TENANT.test('ab'), 'menos de 3 continua recusado');
});

test('TETO: o lado JS e o lado SQL declaram o MESMO 56', () => {
  // ⛔ TODOS os arquivos de `bootstrap/`, e a ÚLTIMA definição (AUD-016). A `001`
  // é imutável: um `create or replace function util.slug_valido` com outro teto
  // nasceria numa `002`, e ler só a `001` compararia o JS com a função antiga.
  const dirBootstrap = path.join(RAIZ_TENANT, 'src', 'migrations-pg', 'bootstrap');
  const sql = fs.readdirSync(dirBootstrap).filter((n) => n.endsWith('.sql')).sort()
    .map((n) => fs.readFileSync(path.join(dirBootstrap, n), 'utf8')).join('\n');

  const m = [...sql.matchAll(/length\(slug\)\s+between\s+(\d+)\s+and\s+(\d+)/gi)].at(-1);
  assert.ok(m, 'util.slug_valido não declara mais uma faixa de comprimento — o portão perdeu o que media');

  const [, pisoSql, tetoSql] = m.map(Number);

  // O lado JS, derivado do próprio regex e não de um número repetido aqui: se
  // alguém mudar o regex, é o regex que este caso passa a medir.
  const faixa = FORMA_TENANT.source.match(/\{(\d+),(\d+)\}/);
  assert.ok(faixa, 'FORMA_TENANT deixou de declarar uma faixa {min,max}');
  const pisoJs = Number(faixa[1]) + 1;   // +1: o primeiro caractere está fora das chaves
  const tetoJs = Number(faixa[2]) + 1;

  assert.equal(tetoJs, tetoSql, `o teto divergiu: JS aceita ${tetoJs}, SQL aceita ${tetoSql} — um dos dois lados reabriu a mina`);
  assert.equal(pisoJs, pisoSql, `o piso divergiu: JS ${pisoJs}, SQL ${pisoSql}`);

  // E o número, afirmado contra a FONTE (método, regra 4): 63 do Postgres menos
  // os 7 de `tenant_`. Não é o valor que o código produz hoje — é a conta.
  assert.equal(tetoJs, 63 - 'tenant_'.length, 'o teto tem de ser max_identifier_length (63) menos length(\'tenant_\')');
});
