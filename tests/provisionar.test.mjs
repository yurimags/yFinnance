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
 *
 * ## ⛔ O PORTE PARA POSTGRES (Fase R)
 *
 * Este arquivo era inteiramente da era do disco e nenhum dos 8 casos chegava a
 * medir coisa alguma. Três coisas mudaram:
 *
 *   1. **`provisionarAssinante` não recebe mais um diretório.** A assinatura é
 *      `provisionarAssinante({ email, senha, nome, registro })` — um objeto só.
 *      Os casos passavam `(dir, { email, … })`, então o objeto com o e-mail ia
 *      para um segundo parâmetro que não existe, e `email` chegava `undefined`.
 *      Os 8 morriam em `ErroDeAssinatura: e-mail inválido` — um erro que manda
 *      procurar um defeito de validação que não existe.
 *
 *   2. **Não há diretório para conferir.** `caminhoBanco`, `dirBackups`,
 *      `dirImportar` e `dirAnexos` não existem: um assinante é um SCHEMA. O que
 *      substitui `fs.existsSync(caminhoBanco)` é `schemaExiste(tenant)`.
 *
 *   3. ⛔ **`excluirAssinante` virou assíncrona.** Os casos usavam
 *      `assert.throws` sobre ela, que passa por acidente — uma função async
 *      nunca lança de forma síncrona, ela REJEITA. É a causa C-2 da Fase P.
 *
 * ## ⚠️ E o registro é TEMPORÁRIO, de propósito
 *
 * Cada caso abre o próprio schema de registro com `registroMigrado()` e o passa
 * adiante em `{ registro }`. Sem isso os assinantes iriam para o `registro`
 * REAL do banco de desenvolvimento, e a Fase Q já mediu o preço disso: vários
 * arquivos ficaram verdes sozinhos quando o registro global parou de ser
 * poluído — a causa das falhas deles estava em outro arquivo.
 *
 * ⛔ E os tenants criados aqui NÃO têm a marca `teste-`: eles são sorteados por
 * `novoIdDeTenant()`, como os de verdade. `npm run banco:limpar-testes` não os
 * pega, então quem os cria é quem os derruba — é o que `comRegistro` faz no
 * `finally`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { abrir, verificarIntegridade } from '../src/core/banco.mjs';
import { schemaExiste, dropSchema } from '../src/core/esquemas.mjs';
import { FORMA_TENANT } from '../src/core/tenant.mjs';
import * as assinantes from '../src/core/assinantes.mjs';
import * as auth from '../src/dominio/auth.mjs';
import { provisionarAssinante, excluirAssinante } from '../src/provisionar.mjs';
import { fecharBanco, registroMigrado } from './ajuda.mjs';

const SENHA = 'senha-bem-longa-1';
const T0 = new Date('2026-08-16T12:00:00.000Z');
const maisDias = (d) => new Date(T0.getTime() + d * 86_400_000);

/**
 * Um registro temporário, e a garantia de que todo tenant nascido dentro dele
 * morre junto.
 *
 * ⛔ O `finally` derruba os schemas ANTES de soltar o registro, e a ordem
 * importa: derrubar o registro primeiro deixaria os schemas sem ninguém que
 * saiba o nome deles — e um schema de assinante órfão não é desarrumação, são
 * ~83 objetos de catálogo que ninguém vai procurar.
 */
async function comRegistro(fn) {
  const registro = await registroMigrado();
  const criados = [];

  /** Provisiona dentro deste registro e anota o tenant para o teardown. */
  const provisionar = async (email, { senha = SENHA, nome = '' } = {}) => {
    const r = await provisionarAssinante({ email, senha, nome, registro });
    criados.push(r.assinante.tenant);
    return r;
  };

  try {
    return await fn({ registro, provisionar });
  } finally {
    for (const tenant of criados) {
      // Tolerante: um caso que já excluiu o assinante passa por aqui de novo.
      try { await dropSchema(tenant); } catch { /* já caiu */ }
    }
    await fecharBanco(registro);
  }
}

/** Os tenants que ESTE registro conhece. Substitui `listarTenants(raiz)`. */
const tenantsDe = async (registro) => (await assinantes.listar(registro)).map((a) => a.tenant).sort();

// ---------------------------------------------------------------------------

test('provisionar cria registro, schema migrado e o dono', async () => {
  await comRegistro(async ({ registro, provisionar }) => {
    const r = await provisionar('alice@exemplo.com', { nome: 'Alice' });

    assert.match(r.assinante.tenant, FORMA_TENANT);
    assert.equal(r.assinante.estado, 'pendente');
    assert.equal(r.usuario.email, 'alice@exemplo.com');
    assert.equal(r.usuario.papel, 'dono');

    // O schema existe, está migrado e íntegro.
    assert.equal(await schemaExiste(r.assinante.tenant), true);
    const db = abrir(r.schema);
    assert.equal((await verificarIntegridade(db)).ok, true);
    assert.equal(await auth.quantosUsuarios(db), 1);
    await fecharBanco(db);

    // E a linha do registro nasceu junto.
    assert.deepEqual(await tenantsDe(registro), [r.assinante.tenant]);
  });
});

/** ⛔ O caso que a §B.4 pedia — e que não precisa de nenhuma barreira afrouxada. */
test('o PRÓXIMO assinante nasce sem tocar em registrar_', async () => {
  await comRegistro(async ({ registro, provisionar }) => {
    const a = await provisionar('alice@exemplo.com');
    const b = await provisionar('bruno@exemplo.com');
    const c = await provisionar('carla@exemplo.com');

    const tenants = [a, b, c].map((x) => x.assinante.tenant);
    assert.equal(new Set(tenants).size, 3, 'três assinantes, três tenants');
    assert.deepEqual(await tenantsDe(registro), [...tenants].sort());
    assert.equal(await assinantes.quantos(registro), 3);

    // Cada um é dono do próprio banco, e de mais nenhum.
    for (const x of [a, b, c]) {
      const db = abrir(x.schema);
      const usuarios = (await db.todos('select email from usuarios')).map((u) => u.email);
      assert.deepEqual(usuarios, [x.assinante.email]);
      await fecharBanco(db);
    }
  });
});

/**
 * ⛔ A barreira que NÃO cai.
 *
 * Se alguém "resolver" a §B.4 afrouxando `registrar_`, este caso reprova — e a
 * reprovação é o portão funcionando. Um segundo usuário dentro do banco de um
 * cliente pagante é um estranho com a chave da casa, não um recurso.
 */
test('DENTRO de um assinante, o segundo dono continua RECUSADO', async () => {
  await comRegistro(async ({ provisionar }) => {
    const a = await provisionar('alice@exemplo.com');

    const db = abrir(a.schema);
    await assert.rejects(
      () => auth.registrar_(db, { email: 'intruso@exemplo.com', senha: SENHA }),
      (e) => e.status === 409,
      'a barreira do segundo dono por tenant caiu',
    );
    assert.equal(await auth.quantosUsuarios(db), 1);
    await fecharBanco(db);
  });
});

test('e-mail repetido é recusado, e NÃO deixa tenant órfão para trás', async () => {
  await comRegistro(async ({ registro, provisionar }) => {
    await provisionar('alice@exemplo.com');

    await assert.rejects(
      () => provisionarAssinante({ email: 'ALICE@Exemplo.com', senha: SENHA, registro }),
      (e) => e.status === 409,
    );

    assert.equal((await tenantsDe(registro)).length, 1, 'sobrou tenant de uma tentativa recusada');
    assert.equal(await assinantes.quantos(registro), 1);
  });
});

/**
 * A compensação: senha fraca reprova na ETAPA 4, depois de o registro e o
 * schema já existirem. Sem desfazer, sobraria um assinante registrado com um
 * banco sem dono — e a próxima tentativa com o mesmo e-mail bateria em "já
 * existe".
 */
test('falha na última etapa desfaz TUDO o que aquela chamada criou', async () => {
  await comRegistro(async ({ registro, provisionar }) => {
    const alice = await provisionar('alice@exemplo.com');
    const antes = await tenantsDe(registro);

    // Observa o tenant que o código real sorteia e depois remove do registro.
    // O trigger pertence somente a este schema sintético; não consulta um
    // inventário global que outras suítes poderiam alterar em paralelo.
    await registro.executar('create table prova_compensacao_tenants (tenant text not null)');
    await registro.executar(`create function prova_compensacao_capturar() returns trigger language plpgsql as $$
      begin insert into "${registro.schema}".prova_compensacao_tenants values(new.tenant); return new; end $$`);
    const fisica = (await registro.um("select to_regclass('_yf_assinantes') is not null as cifrada")).cifrada ? '_yf_assinantes' : 'assinantes';
    await registro.executar(`create trigger prova_compensacao after insert on "${fisica}"
      for each row execute function prova_compensacao_capturar()`);

    await assert.rejects(
      () => provisionarAssinante({ email: 'bruno@exemplo.com', senha: 'curta', registro }),
      /senha/i,
    );

    assert.deepEqual(await tenantsDe(registro), antes, 'ficou tenant de uma chamada que falhou');
    assert.equal(await assinantes.quantos(registro), 1, 'ficou linha de registro de uma chamada que falhou');
    const capturados = await registro.todos('select tenant from prova_compensacao_tenants');
    assert.equal(capturados.length, 1, 'não observou o tenant da tentativa que falhou');
    const falho = capturados[0].tenant;
    assert.notEqual(falho, alice.assinante.tenant);
    try {
      assert.equal(await schemaExiste(falho), false, 'sobrou schema órfão da chamada que falhou');
    } finally {
      // Se a regressão existir, a asserção falha antes desta limpeza sintética.
      if (await schemaExiste(falho)) await dropSchema(falho);
    }

    // E a chamada seguinte, correta, funciona — prova que nada ficou trancado.
    const b = await provisionar('bruno@exemplo.com');
    assert.equal(b.usuario.email, 'bruno@exemplo.com');

    // A compensação apagou só o que era daquela chamada: a Alice continua inteira.
    const db = abrir(alice.schema);
    assert.equal(await auth.quantosUsuarios(db), 1);
    await fecharBanco(db);
  });
});

// ---------------------------------------------------------------------------
// Exclusão
// ---------------------------------------------------------------------------

test('excluir RECUSA enquanto a retenção de 90 dias não venceu', async () => {
  await comRegistro(async ({ registro, provisionar }) => {
    const a = await provisionar('alice@exemplo.com');
    await assinantes.definirEstado(registro, a.assinante.tenant, 'cancelada', { agora: T0 });

    /**
     * ⛔ `assert.rejects`, e não `assert.throws`. `excluirAssinante` é async:
     * ela nunca lança de forma síncrona, então o `throws` antigo passava por
     * acidente e não media nada. Causa C-2 da Fase P.
     */
    await assert.rejects(
      () => excluirAssinante(a.assinante.tenant, { agora: maisDias(89), registro }),
      /retenção/i,
    );
    // Cancelada não é apagada: os 90 dias existem para o titular exportar.
    assert.equal(await schemaExiste(a.assinante.tenant), true);

    // Vencida, apaga.
    const r = await excluirAssinante(a.assinante.tenant, { agora: maisDias(90), registro });
    assert.equal(r.tenant, a.assinante.tenant);
    assert.equal(await schemaExiste(a.assinante.tenant), false);
    assert.deepEqual(await tenantsDe(registro), []);
    assert.equal(await assinantes.quantos(registro), 0);
  });
});

test('a exclusão A PEDIDO do titular não espera prazo — e não toca o vizinho', async () => {
  await comRegistro(async ({ registro, provisionar }) => {
    const a = await provisionar('alice@exemplo.com');
    const b = await provisionar('bruno@exemplo.com');

    await excluirAssinante(a.assinante.tenant, { agora: T0, forcar: true, registro });

    assert.equal(await schemaExiste(a.assinante.tenant), false);
    assert.equal(await schemaExiste(b.assinante.tenant), true, 'a exclusão da Alice alcançou o Bruno');

    const db = abrir(b.schema);
    assert.equal((await verificarIntegridade(db)).ok, true);
    assert.equal(await auth.quantosUsuarios(db), 1);
    await fecharBanco(db);

    assert.equal(await assinantes.quantos(registro), 1);
    assert.equal((await assinantes.porTenant(registro, b.assinante.tenant)).email, 'bruno@exemplo.com');
    assert.equal(await assinantes.porTenant(registro, a.assinante.tenant), null);
  });
});

test('excluir um tenant que não existe é 404, e não apaga nada por engano', async () => {
  await comRegistro(async ({ registro, provisionar }) => {
    const a = await provisionar('alice@exemplo.com');

    await assert.rejects(
      () => excluirAssinante('tenant-que-nao-existe', { forcar: true, registro }),
      (e) => e.status === 404,
    );
    /**
     * ⚠️ `../fora` não é só "um tenant que não existe": é a forma que uma
     * travessia de caminho teria. Ela continua no arquivo depois do porte
     * porque o alvo mudou de diretório para SCHEMA e a pergunta continua a
     * mesma — um identificador fora da forma não pode alcançar nada.
     */
    await assert.rejects(
      () => excluirAssinante('../fora', { forcar: true, registro }),
      (e) => e.status === 404,
    );

    assert.equal(await schemaExiste(a.assinante.tenant), true);
    assert.equal((await tenantsDe(registro)).length, 1);
  });
});
