/**
 * auth.mjs — contas, senha e sessões.
 *
 * Zero dependência: `scrypt`, `randomBytes`, `createHmac` e `timingSafeEqual`
 * são todos de `node:crypto`. Nenhuma biblioteca de JWT — o formato é simples
 * o bastante para ser escrito e verificado aqui, e uma dependência a mais num
 * caminho de autenticação é superfície de ataque que eu não controlo.
 *
 * O DESENHO, em uma frase: access token curto e sem estado, refresh token
 * longo com estado, rotativo e revogável.
 *
 *   access   15 min, HS256, verificado sem tocar o banco. Vai no `Authorization`.
 *   refresh  30 dias, 256 bits aleatórios, guardado como HASH, em cookie
 *            httpOnly. Cada uso emite outro e queima o anterior.
 *
 * ⚠️ O segredo que assina o access token vive em MEMÓRIA e é sorteado a cada
 * inicialização. Isso é escolha, não esquecimento: gravá-lo no banco o
 * colocaria dentro de todo backup e da exportação JSON. O custo é que reiniciar
 * o app invalida os access tokens vivos — e o cliente simplesmente renova com o
 * refresh, que sobrevive porque está no banco. O usuário não vê nada.
 */
import crypto from 'node:crypto';
import { transacao } from '../core/db.mjs';
import { agoraISO } from '../core/datas.mjs';
import { validarTenant } from '../core/tenant.mjs';
import { ErroDeDominio } from './contas.mjs';
import { registrar } from './auditoria.mjs';

// scrypt: N=16384, r=8, p=1, 64 bytes. ~100 ms nesta máquina — alto o
// suficiente para tornar força bruta cara, baixo o suficiente para o login não
// parecer travado.
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
export const ROTULO_PARAMS = `scrypt:${SCRYPT.N}:${SCRYPT.r}:${SCRYPT.p}:${SCRYPT.keylen}`;

export const ACCESS_SEGUNDOS = 15 * 60;
export const REFRESH_DIAS = 30;

const MAX_FALHAS = 5;
const BLOQUEIO_MINUTOS = 15;
const SENHA_MINIMA = 10;

/** Segredo de assinatura do access token. Só existe nesta execução. */
const SEGREDO = crypto.randomBytes(64);

// ---------------------------------------------------------------------------
// Senha
// ---------------------------------------------------------------------------

/**
 * ⚠️ EXPORTADA na Fase de administração, e não copiada.
 *
 * `dominio/admin.mjs` precisa do MESMO esquema de senha — mesmo `scrypt`, mesmo
 * rótulo de parâmetros, mesmo formato de sal — e uma segunda implementação ali
 * teria dois modos de falha: divergir nos parâmetros (e ficar mais fraca sem que
 * ninguém veja) ou divergir no formato (e um hash gerado por uma não conferir na
 * outra, com a mensagem "senha incorreta"). Nada aqui mudou de comportamento; o
 * que mudou é que o nome saiu do módulo.
 */
export function derivar(senha, sal, params = SCRYPT) {
  return crypto.scryptSync(String(senha).normalize('NFKC'), sal, params.keylen, {
    N: params.N, r: params.r, p: params.p,
    // `scrypt` recusa N alto sem folga de memória; sem isto o login estoura
    // com "Invalid scrypt params" em vez de autenticar.
    maxmem: 256 * 1024 * 1024,
  }).toString('hex');
}

export function lerParams(rotulo) {
  const [tipo, N, r, p, keylen] = String(rotulo).split(':');
  if (tipo !== 'scrypt') return SCRYPT;
  return { N: Number(N), r: Number(r), p: Number(p), keylen: Number(keylen) };
}

export function validarSenha(senha) {
  const s = String(senha ?? '');
  if (s.length < SENHA_MINIMA) {
    throw new ErroDeDominio(`a senha precisa de pelo menos ${SENHA_MINIMA} caracteres`, { campo: 'senha' });
  }
  // Nenhuma exigência de "um maiúsculo, um símbolo": elas empurram para
  // "Senha1!" e reduzem a entropia real. Comprimento é o que paga.
  if (/^(.)\1+$/.test(s)) throw new ErroDeDominio('essa senha é um caractere repetido', { campo: 'senha' });
  return s;
}

// ---------------------------------------------------------------------------
// Access token (JWT HS256, escrito à mão)
// ---------------------------------------------------------------------------

const b64url = (buf) => Buffer.from(buf).toString('base64url');

function assinar(dados) {
  return crypto.createHmac('sha256', SEGREDO).update(dados).digest('base64url');
}

/**
 * Emite o access token, opcionalmente VINCULADO a um assinante.
 *
 * ⛔ O `ten` não é enfeite, e a ausência dele era um vazamento entre clientes
 * pagantes esperando o segundo tenant existir. Medido em 16/08/2026, antes da
 * correção, com `emitirAccess({ usuario_id: 1, … })` e `verificarAccess`:
 *
 *     token emitido no tenant A verifica no processo todo? true
 *     payload: {"sub":1,"email":"a@a.com","papel":"dono","iat":…,"exp":…}
 *     carrega tenant? false
 *
 * Duas coisas se somam para isso ser grave. Primeiro, `SEGREDO` é sorteado UMA
 * VEZ por processo e compartilhado por todos os assinantes servidos por ele —
 * a assinatura de A é válida para B por construção. Segundo, na arquitetura A
 * do ADR-0041 cada assinante tem o próprio banco, e o primeiro usuário de cada
 * banco recebe `usuario_id = 1`. O `sub` do token, portanto, não distingue
 * ninguém: `sub: 1` é o dono de TODOS os assinantes ao mesmo tempo.
 *
 * O efeito seria roubo de sessão cruzado sem nenhum ataque — bastava o cliente
 * A apontar o navegador para o endereço do cliente B com o próprio token no
 * bolso, e a API o reconheceria como dono de lá.
 *
 * ⚠️ Hoje o defeito está DORMENTE, porque existe um assinante só. Ele acorda
 * exatamente no commit que provisiona o segundo — que é o próximo passo do
 * ADR-0041 §4. Corrigir antes é o que torna a ordem daquele parágrafo real.
 */
export function emitirAccess(usuario, { agora = Date.now(), tenant = null } = {}) {
  const cabecalho = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const expira = Math.floor(agora / 1000) + ACCESS_SEGUNDOS;
  const corpo = b64url(JSON.stringify({
    sub: usuario.usuario_id,
    email: usuario.email,
    papel: usuario.papel,
    // Ausente no servidor de UM assinante (ADR-0040), onde não há tenant e um
    // campo nulo só criaria um valor a mais para alguém comparar errado.
    // `verificarAccess` exige que a ausência case com a ausência.
    ...(tenant === null ? {} : { ten: validarTenant(tenant) }),
    iat: Math.floor(agora / 1000),
    exp: expira,
  }));
  const dados = `${cabecalho}.${corpo}`;
  return { token: `${dados}.${assinar(dados)}`, expira_em: new Date(expira * 1000).toISOString() };
}

/**
 * Verifica o access token. Devolve o conteúdo ou `null`.
 *
 * A comparação da assinatura é em tempo constante, e o `alg` do cabeçalho é
 * IGNORADO de propósito: aceitar o algoritmo que o token declara é a falha
 * clássica de JWT (`alg: none`, ou trocar HS256 por RS256 e assinar com a
 * chave pública). Aqui só existe um algoritmo, e é o do servidor.
 */
export function verificarAccess(token, { tenant = null } = {}) {
  if (typeof token !== 'string') return null;
  const partes = token.split('.');
  if (partes.length !== 3) return null;

  const esperado = assinar(`${partes[0]}.${partes[1]}`);
  const a = Buffer.from(esperado);
  const b = Buffer.from(partes[2]);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const corpo = JSON.parse(Buffer.from(partes[1], 'base64url').toString('utf8'));
    if (typeof corpo.exp !== 'number' || corpo.exp * 1000 < Date.now()) return null;

    /**
     * ⛔ O vínculo com o assinante, conferido nos DOIS sentidos.
     *
     * Token sem `ten` onde se espera um assinante é recusado, e token com `ten`
     * onde não se espera nenhum também. A simetria é o que faz isto falhar
     * fechado: se só o primeiro sentido fosse conferido, bastaria emitir um
     * token sem `ten` para valer em todo lugar — e é justamente essa a forma
     * dos tokens que existiam antes desta correção.
     *
     * Comparação estrita, sem coerção e sem normalizar: `validarTenant` já
     * garantiu a forma na emissão, e afrouxar aqui reabriria a colisão de caixa
     * que `core/tenant.mjs` fecha por construção.
     */
    const doToken = Object.prototype.hasOwnProperty.call(corpo, 'ten') ? corpo.ten : null;
    if (doToken !== tenant) return null;

    return corpo;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Usuários
// ---------------------------------------------------------------------------

const publico = (u) => (u ? {
  usuario_id: u.usuario_id, email: u.email, nome: u.nome, papel: u.papel,
  ativo: u.ativo, ultimo_acesso_em: u.ultimo_acesso_em, criado_em: u.criado_em,
} : null);

export function quantosUsuarios(db) {
  return db.prepare('SELECT count(*) AS n FROM usuarios').get().n;
}

export function porEmail(db, email) {
  return db.prepare('SELECT * FROM usuarios WHERE email = ?').get(String(email ?? '').trim().toLowerCase()) ?? null;
}

export function porId(db, id) {
  return db.prepare('SELECT * FROM usuarios WHERE usuario_id = ?').get(Number(id)) ?? null;
}

/**
 * Cria a conta do dono.
 *
 * ⚠️ Recusa a segunda enquanto os dados não forem separados por usuário. Hoje
 * nenhuma tabela de domínio tem `usuario_id`, então um segundo usuário
 * enxergaria e editaria os lançamentos do primeiro. A barreira fica aqui, no
 * código, e some junto com a fase de isolamento — e não numa anotação que
 * alguém leria depois do estrago.
 */
export function registrar_(db, { email, senha, nome = '' }) {
  const limpo = String(email ?? '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(limpo)) {
    throw new ErroDeDominio('e-mail inválido', { campo: 'email' });
  }
  validarSenha(senha);

  if (quantosUsuarios(db) > 0) {
    throw new ErroDeDominio(
      'já existe uma conta neste app; múltiplos usuários exigem separar os dados por dono, que ainda não foi feito',
      { status: 409, campo: 'email' },
    );
  }

  const sal = crypto.randomBytes(16).toString('hex');
  const agora = agoraISO();
  const r = db.prepare(
    `INSERT INTO usuarios (email, nome, senha_hash, senha_sal, senha_params, papel, criado_em, atualizado_em)
     VALUES (?, ?, ?, ?, ?, 'dono', ?, ?)`,
  ).run(limpo, String(nome).trim(), derivar(senha, sal), sal, ROTULO_PARAMS, agora, agora);

  const u = porId(db, Number(r.lastInsertRowid));
  registrar(db, { entidade: 'usuario', entidadeId: u.usuario_id, acao: 'criar', depois: publico(u), contexto: 'cadastro do dono' });
  return publico(u);
}

/**
 * Confere e-mail e senha.
 *
 * Quando o e-mail não existe, ainda assim gasta o tempo de um `scrypt` contra
 * um sal descartável. Sem isso, "e-mail não cadastrado" responde em 1 ms e
 * "senha errada" em 100 ms — e a diferença é um oráculo que diz quais e-mails
 * têm conta aqui.
 */
export function autenticar(db, { email, senha }) {
  const u = porEmail(db, email);

  if (!u) {
    derivar(String(senha ?? ''), 'sal-inexistente-para-igualar-o-tempo');
    throw new ErroDeDominio('e-mail ou senha incorretos', { status: 401 });
  }

  if (u.bloqueado_ate && u.bloqueado_ate > agoraISO()) {
    throw new ErroDeDominio('muitas tentativas; tente de novo em alguns minutos', { status: 429 });
  }
  if (!u.ativo) throw new ErroDeDominio('esta conta está desativada', { status: 403 });

  const calculado = derivar(senha, u.senha_sal, lerParams(u.senha_params));
  const a = Buffer.from(calculado, 'hex');
  const b = Buffer.from(u.senha_hash, 'hex');
  const confere = a.length === b.length && crypto.timingSafeEqual(a, b);

  if (!confere) {
    const falhas = u.falhas_seguidas + 1;
    const bloqueio = falhas >= MAX_FALHAS
      ? new Date(Date.now() + BLOQUEIO_MINUTOS * 60_000).toISOString()
      : null;
    db.prepare('UPDATE usuarios SET falhas_seguidas = ?, bloqueado_ate = ?, atualizado_em = ? WHERE usuario_id = ?')
      .run(falhas, bloqueio, agoraISO(), u.usuario_id);
    throw new ErroDeDominio('e-mail ou senha incorretos', { status: 401 });
  }

  db.prepare('UPDATE usuarios SET falhas_seguidas = 0, bloqueado_ate = NULL, ultimo_acesso_em = ?, atualizado_em = ? WHERE usuario_id = ?')
    .run(agoraISO(), agoraISO(), u.usuario_id);
  return u;
}

export function trocarSenha(db, usuarioId, { atual, nova }) {
  const u = porId(db, usuarioId);
  if (!u) throw new ErroDeDominio('usuário não encontrado', { status: 404 });

  autenticar(db, { email: u.email, senha: atual });
  validarSenha(nova);

  const sal = crypto.randomBytes(16).toString('hex');
  return transacao(db, () => {
    db.prepare('UPDATE usuarios SET senha_hash = ?, senha_sal = ?, senha_params = ?, atualizado_em = ? WHERE usuario_id = ?')
      .run(derivar(nova, sal), sal, ROTULO_PARAMS, agoraISO(), usuarioId);
    // Trocar a senha derruba TODAS as sessões, inclusive esta. É o que torna a
    // troca uma resposta útil a "acho que alguém entrou na minha conta".
    const n = revogarTudo(db, usuarioId, 'senha trocada');
    registrar(db, { entidade: 'usuario', entidadeId: usuarioId, acao: 'atualizar', depois: { senha: 'trocada' }, contexto: 'troca de senha' });
    return { ok: true, sessoes_revogadas: n };
  });
}

// ---------------------------------------------------------------------------
// Sessões (refresh token)
// ---------------------------------------------------------------------------

const hashDoToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

function novoRefresh(db, { usuarioId, familia, userAgent = '', ip = '' }) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expira = new Date(Date.now() + REFRESH_DIAS * 86400_000).toISOString();
  db.prepare(
    `INSERT INTO sessoes (usuario_id, familia, token_hash, criado_em, expira_em, user_agent, ip)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(usuarioId, familia, hashDoToken(token), agoraISO(), expira, String(userAgent).slice(0, 300), String(ip).slice(0, 60));
  return { token, expira_em: expira };
}

export function abrirSessao(db, usuario, { userAgent = '', ip = '', tenant = null } = {}) {
  const familia = crypto.randomUUID();
  const refresh = novoRefresh(db, { usuarioId: usuario.usuario_id, familia, userAgent, ip });
  // O refresh NÃO precisa carregar o assinante: ele é uma linha na tabela
  // `sessoes` do banco DAQUELE assinante, então já é fisicamente isolado. Quem
  // precisa do vínculo é o access, que é sem estado e não toca banco nenhum.
  return { usuario: publico(usuario), refresh, access: emitirAccess(usuario, { tenant }) };
}

/**
 * Troca um refresh por outro.
 *
 * O coração da segurança está no ramo do REUSO: um token que já foi usado e
 * volta a aparecer significa que existem duas cópias dele no mundo. Não dá
 * para saber qual é a do dono, então a família inteira cai — o atacante perde
 * o acesso, e o dono é obrigado a fazer login de novo, o que é o pior caso
 * aceitável.
 */
export function renovar(db, tokenBruto, { userAgent = '', ip = '', tenant = null } = {}) {
  const hash = hashDoToken(tokenBruto);
  const s = db.prepare('SELECT * FROM sessoes WHERE token_hash = ?').get(hash);
  if (!s) throw new ErroDeDominio('sessão inválida', { status: 401 });

  // ⚠️ A revogação por reuso acontece FORA da transação, e isto é o ponto
  // inteiro do mecanismo. Ela estava dentro, junto do `throw` que a acompanha —
  // e um `throw` dentro de `transacao` faz ROLLBACK: a família era marcada como
  // revogada e desmarcada no mesmo instante. O ataque era detectado, a resposta
  // era 401, e nada acontecia. O token roubado seguia válido para a próxima
  // tentativa.
  //
  // Escrever primeiro e só então levantar é o que torna a detecção efetiva.
  if (s.usado_em || s.revogada_em) {
    const n = db.prepare(
      "UPDATE sessoes SET revogada_em = ?, motivo = 'reuso de refresh token detectado' WHERE familia = ? AND revogada_em IS NULL",
    ).run(agoraISO(), s.familia).changes;
    registrar(db, {
      entidade: 'sessao', entidadeId: s.sessao_id, acao: 'excluir',
      depois: { familia: s.familia, revogadas: n },
      contexto: 'reuso de refresh token: família revogada',
    });
    throw new ErroDeDominio('sessão encerrada por segurança; entre de novo', { status: 401 });
  }

  return transacao(db, () => {
    if (s.expira_em <= agoraISO()) throw new ErroDeDominio('sessão expirada', { status: 401 });

    const u = porId(db, s.usuario_id);
    if (!u || !u.ativo) throw new ErroDeDominio('conta indisponível', { status: 403 });

    db.prepare('UPDATE sessoes SET usado_em = ? WHERE sessao_id = ?').run(agoraISO(), s.sessao_id);
    const refresh = novoRefresh(db, { usuarioId: u.usuario_id, familia: s.familia, userAgent, ip });
    return { usuario: publico(u), refresh, access: emitirAccess(u, { tenant }) };
  });
}

export function encerrarSessao(db, tokenBruto) {
  const r = db.prepare("UPDATE sessoes SET revogada_em = ?, motivo = 'logout' WHERE token_hash = ? AND revogada_em IS NULL")
    .run(agoraISO(), hashDoToken(tokenBruto));
  return { encerradas: Number(r.changes) };
}

export function revogarTudo(db, usuarioId, motivo = 'revogação manual') {
  return Number(db.prepare('UPDATE sessoes SET revogada_em = ?, motivo = ? WHERE usuario_id = ? AND revogada_em IS NULL')
    .run(agoraISO(), motivo, Number(usuarioId)).changes);
}

export function listarSessoes(db, usuarioId) {
  return db.prepare(
    `SELECT sessao_id, familia, criado_em, expira_em, usado_em, revogada_em, motivo, user_agent, ip
       FROM sessoes WHERE usuario_id = ? ORDER BY criado_em DESC LIMIT 50`,
  ).all(Number(usuarioId));
}

/** Higiene: some com o que já não vale. Chamado na subida. */
export function limparSessoes(db) {
  const r = db.prepare('DELETE FROM sessoes WHERE expira_em <= ? OR revogada_em IS NOT NULL').run(agoraISO());
  return { removidas: Number(r.changes) };
}

export { publico };
