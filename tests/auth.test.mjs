/**
 * auth.test.mjs — contas, senha e sessões.
 *
 * O que vale a pena testar aqui não é "o login funciona": é o que acontece
 * quando alguém tenta abusar dele. Cada caso abaixo existe por causa de um
 * ataque conhecido, e o nome do teste diz qual.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { bancoMigrado, fecharBanco } from './ajuda.mjs';
import * as auth from '../src/dominio/auth.mjs';

const EMAIL = 'dono@exemplo.com';
const SENHA = 'uma senha longa o bastante';

async function comBanco(fn) {
  const db = await bancoMigrado();
  try {
    return await fn(db);
  } finally {
    await fecharBanco(db);
  }
}

const criarDono = async (db) => {
  await auth.registrar_(db, { email: EMAIL, senha: SENHA, nome: 'Dono' });
  return auth.porEmail(db, EMAIL);
};

// ---------------------------------------------------------------------------
// Senha
// ---------------------------------------------------------------------------

test('a senha NUNCA é guardada, nem em pedaço', () => comBanco(async (db) => {
  await criarDono(db);
  const linha = await db.um('SELECT * FROM usuarios WHERE email = $1', [EMAIL]);
  const tudo = JSON.stringify(linha);

  assert.ok(!tudo.includes(SENHA), 'a senha em claro não pode aparecer em nenhuma coluna');
  assert.ok(!tudo.includes(SENHA.slice(0, 12)), 'nem um prefixo dela');
  assert.match(linha.senha_hash, /^[0-9a-f]{128}$/, 'o hash é scrypt de 64 bytes em hex');
  assert.ok(linha.senha_sal.length >= 32, 'e tem sal próprio');
}));

test('dois usuários com a MESMA senha têm hashes diferentes', () => comBanco(async (db) => {
  // É o que o sal por linha garante. Sem ele, hashes iguais denunciam senhas
  // iguais e uma tabela pré-computada serve para todos de uma vez.
  await criarDono(db);
  const a = await db.um('SELECT senha_hash, senha_sal FROM usuarios WHERE email = $1', [EMAIL]);

  const db2 = await bancoMigrado();
  try {
    await auth.registrar_(db2, { email: 'outro@exemplo.com', senha: SENHA });
    const b = await db2.um('SELECT senha_hash, senha_sal FROM usuarios WHERE email = $1', ['outro@exemplo.com']);
    assert.notEqual(a.senha_sal, b.senha_sal);
    assert.notEqual(a.senha_hash, b.senha_hash);
  } finally {
    await fecharBanco(db2);
  }
}));

test('senha curta é recusada, e o motivo diz o que fazer', () => comBanco(async (db) => {
  await assert.rejects(() => auth.registrar_(db, { email: 'a@b.com', senha: 'curta' }), /pelo menos 10/);
}));

test('e-mail é normalizado para minúsculas', () => comBanco(async (db) => {
  await auth.registrar_(db, { email: '  DONO@Exemplo.COM ', senha: SENHA });
  assert.ok(await auth.porEmail(db, 'dono@exemplo.com'), 'acha em minúsculas');
  assert.ok(await auth.porEmail(db, 'DONO@EXEMPLO.COM'), 'e a busca também normaliza');
}));

// ---------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------

/**
 * Devolve o erro que `fn()` levantou, ou `null` se ela não levantou nenhum.
 *
 * ⛔ ELE EXISTE PORQUE O PADRÃO ANTERIOR NÃO CAPTURAVA NADA.
 *
 * Os casos abaixo faziam:
 *
 *     const a = (() => { try { auth.autenticar(db, …); } catch (e) { return e; } })();
 *
 * `auth.autenticar` é **async**: ela nunca lança de forma síncrona, ela devolve
 * uma Promise REJEITADA. O `catch` síncrono não via nada, a IIFE devolvia
 * `undefined`, e a rejeição ficava solta — caindo depois como
 * `relation "usuarios" does not exist`, num ponto sem relação com a causa,
 * porque a essa altura o schema do teste já tinha sido derrubado.
 *
 * É a causa C-2 da Fase P somada ao achado A-13, e o `await` daqui fecha as
 * duas.
 */
async function erroDe(fn) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e;
  }
}

test('senha errada e e-mail inexistente dão a MESMA resposta', () => comBanco(async (db) => {
  await criarDono(db);
  // Mensagens diferentes viram um oráculo de "quem tem conta aqui".
  const a = await erroDe(() => auth.autenticar(db, { email: EMAIL, senha: 'errada mas longa' }));
  const b = await erroDe(() => auth.autenticar(db, { email: 'ninguem@x.com', senha: 'errada mas longa' }));

  // Sem isto, uma `autenticar` que PASSASSE com senha errada deixaria os dois
  // `null` — e `null.message === null.message` nem chega a ser comparado,
  // mas dois `undefined` iguais passariam num teste escrito com menos cuidado.
  assert.ok(a, 'senha errada tinha de ser recusada');
  assert.ok(b, 'e-mail inexistente tinha de ser recusado');

  assert.equal(a.message, b.message);
  assert.equal(a.status, b.status);
  /**
   * ⚠️ O 401 era o TERCEIRO argumento de `assert.equal(a.status, b.status, 401)`
   * — ou seja, a MENSAGEM de falha, e não um valor esperado. O caso comparava
   * os dois status entre si e nunca conferiu que eles eram 401: duas respostas
   * 500 idênticas teriam passado.
   */
  assert.equal(a.status, 401);
}));

test('cinco erros seguidos bloqueiam a conta por um tempo', () => comBanco(async (db) => {
  await criarDono(db);
  for (let i = 0; i < 5; i++) {
    await assert.rejects(() => auth.autenticar(db, { email: EMAIL, senha: 'errada mas longa' }));
  }
  // A senha CERTA também é recusada durante o bloqueio: se ela passasse, o
  // bloqueio não seria bloqueio, seria aviso.
  const e = await erroDe(() => auth.autenticar(db, { email: EMAIL, senha: SENHA }));
  assert.ok(e, 'a senha CERTA passou durante o bloqueio — o bloqueio virou aviso');
  assert.equal(e.status, 429);
}));

test('login certo zera o contador de falhas', () => comBanco(async (db) => {
  await criarDono(db);
  await assert.rejects(() => auth.autenticar(db, { email: EMAIL, senha: 'errada mas longa' }));
  await auth.autenticar(db, { email: EMAIL, senha: SENHA });
  assert.equal((await db.um('SELECT falhas_seguidas FROM usuarios WHERE email = $1', [EMAIL])).falhas_seguidas, 0);
}));

test('a segunda conta é RECUSADA enquanto os dados não forem separados por dono', () => comBanco(async (db) => {
  await criarDono(db);
  // Enquanto nenhuma tabela de domínio tem `usuario_id`, um segundo usuário
  // enxergaria os lançamentos do primeiro. A barreira é código, não anotação.
  await assert.rejects(() => auth.registrar_(db, { email: 'outro@x.com', senha: SENHA }), /múltiplos usuários/);
}));

// ---------------------------------------------------------------------------
// Access token
// ---------------------------------------------------------------------------

test('o access token é verificado, e adulterá-lo o invalida', () => comBanco(async (db) => {
  const u = await criarDono(db);
  const { token } = auth.emitirAccess(u);

  assert.equal(auth.verificarAccess(token).sub, u.usuario_id);

  const [cab, corpo, assinatura] = token.split('.');
  const outroCorpo = Buffer.from(JSON.stringify({ sub: 999, exp: Math.floor(Date.now() / 1000) + 999 })).toString('base64url');
  assert.equal(auth.verificarAccess(`${cab}.${outroCorpo}.${assinatura}`), null, 'trocar o corpo quebra a assinatura');
  assert.equal(auth.verificarAccess(`${cab}.${corpo}.${assinatura}x`), null, 'mexer na assinatura invalida');
}));

test('"alg: none" não é aceito', () => comBanco(async (db) => {
  // A falha clássica de JWT: aceitar o algoritmo que o próprio token declara.
  const u = await criarDono(db);
  const cab = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const corpo = Buffer.from(JSON.stringify({ sub: u.usuario_id, exp: Math.floor(Date.now() / 1000) + 999 })).toString('base64url');

  assert.equal(auth.verificarAccess(`${cab}.${corpo}.`), null);
  assert.equal(auth.verificarAccess(`${cab}.${corpo}`), null);
}));

test('token expirado é recusado', () => comBanco(async (db) => {
  const u = await criarDono(db);
  const { token } = auth.emitirAccess(u, { agora: Date.now() - (auth.ACCESS_SEGUNDOS + 60) * 1000 });
  assert.equal(auth.verificarAccess(token), null);
}));

// ---------------------------------------------------------------------------
// Refresh: rotação e detecção de reuso
// ---------------------------------------------------------------------------

test('o refresh token é guardado como HASH, nunca em claro', () => comBanco(async (db) => {
  const u = await criarDono(db);
  const s = await auth.abrirSessao(db, u);
  const linha = await db.um('SELECT * FROM sessoes');

  assert.ok(!JSON.stringify(linha).includes(s.refresh.token), 'o token em claro não pode estar no banco');
  assert.match(linha.token_hash, /^[0-9a-f]{64}$/);
}));

test('renovar emite um token novo e queima o anterior', () => comBanco(async (db) => {
  const u = await criarDono(db);
  const s1 = await auth.abrirSessao(db, u);
  const s2 = await auth.renovar(db, s1.refresh.token);

  assert.notEqual(s2.refresh.token, s1.refresh.token);
  assert.ok(s2.access.token);
  assert.equal((await db.um('SELECT count(*) n FROM sessoes')).n, 2, 'a linha antiga fica, marcada como usada');
}));

test('REUSO de refresh derruba a família inteira', () => comBanco(async (db) => {
  const u = await criarDono(db);
  const s1 = await auth.abrirSessao(db, u);
  const s2 = await auth.renovar(db, s1.refresh.token);

  // O atacante usa a cópia velha que roubou.
  await assert.rejects(() => auth.renovar(db, s1.refresh.token), /por segurança/);

  // E o token do DONO, que era legítimo, cai junto: não há como saber qual das
  // duas cópias é a boa, então as duas morrem. É o pior caso aceitável.
  await assert.rejects(() => auth.renovar(db, s2.refresh.token), /sessão/);

  const vivas = (await db.um('SELECT count(*) n FROM sessoes WHERE revogada_em IS NULL')).n;
  assert.equal(vivas, 0, 'nenhuma sessão da família sobrevive');
}));

test('logout encerra a sessão e ela não renova mais', () => comBanco(async (db) => {
  const u = await criarDono(db);
  const s = await auth.abrirSessao(db, u);
  assert.equal((await auth.encerrarSessao(db, s.refresh.token)).encerradas, 1);
  await assert.rejects(() => auth.renovar(db, s.refresh.token), /sessão/);
}));

test('refresh expirado não renova', () => comBanco(async (db) => {
  const u = await criarDono(db);
  const s = await auth.abrirSessao(db, u);
  await db.executar("UPDATE sessoes SET expira_em = '2020-01-01T00:00:00Z'");
  await assert.rejects(() => auth.renovar(db, s.refresh.token), /expirada/);
}));

test('token inventado não vira sessão', () => comBanco(async (db) => {
  await criarDono(db);
  await assert.rejects(() => auth.renovar(db, 'nao-existe-esse-token'), /inválida/);
}));

// ---------------------------------------------------------------------------
// Troca de senha
// ---------------------------------------------------------------------------

test('trocar a senha derruba TODAS as sessões', () => comBanco(async (db) => {
  const u = await criarDono(db);
  const a = await auth.abrirSessao(db, u);
  const b = await auth.abrirSessao(db, u);

  const r = await auth.trocarSenha(db, u.usuario_id, { atual: SENHA, nova: 'outra senha bem longa' });
  assert.equal(r.sessoes_revogadas, 2, 'é o que torna a troca uma resposta a "invadiram minha conta"');

  await assert.rejects(() => auth.renovar(db, a.refresh.token), /sessão/);
  await assert.rejects(() => auth.renovar(db, b.refresh.token), /sessão/);
  await auth.autenticar(db, { email: EMAIL, senha: 'outra senha bem longa' });
}));

test('trocar a senha exige a senha atual', () => comBanco(async (db) => {
  const u = await criarDono(db);
  await assert.rejects(() => auth.trocarSenha(db, u.usuario_id, { atual: 'errada mas longa', nova: 'outra senha bem longa' }));
  // E a senha antiga continua valendo: a tentativa falha inteira, sem meio-termo.
  await auth.autenticar(db, { email: EMAIL, senha: SENHA });
}));
