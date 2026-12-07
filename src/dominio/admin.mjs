/**
 * admin.mjs — quem OPERA a plataforma, e a sessão que o prova.
 *
 * ⛔ ESTA IDENTIDADE NÃO É A DO TITULAR, e as duas não se tocam em lugar nenhum.
 *
 * `dominio/auth.mjs` autentica o dono de UM assinante, contra a tabela
 * `usuarios` do schema `tenant_<slug>` DELE. Este módulo autentica um operador
 * da plataforma, contra a tabela `admins` do schema `registro` — que não é
 * banco de ninguém. Não existe função aqui que leia `usuarios`, nem lá que leia
 * `admins`, e nenhuma coluna liga as duas.
 *
 * ⛔ Em Postgres essa separação deixou de ser convenção e virou FÍSICA (regra
 * 19): `registro` e `tenant_*` nunca estão no mesmo `search_path`, não há FK
 * entre eles e não existe JOIN possível. Precisar de dado dos dois lados é
 * precisar de DUAS consultas, em dois handles — e é assim que fica.
 *
 * A alternativa recusada foi um `papel = 'admin'` na tabela `usuarios`. Ela é
 * mais barata e é a que abre o buraco: numa arquitetura em que cada cliente tem
 * o próprio banco, o cliente é o dono do arquivo que guardaria o próprio papel.
 * Qualquer caminho de escrita que um dia deixasse o titular influenciar aquela
 * coluna — uma importação, uma restauração de backup fornecido por ele, um
 * `UPDATE` mal escrito — promoveria um cliente a operador de TODOS os clientes.
 * Separar as tabelas fecha a família inteira por construção.
 *
 * ## O desenho da sessão, e por que é o OPOSTO do access token
 *
 *   titular  JWT de 15 min, vinculado à família ativa no schema do titular.
 *   admin    256 bits aleatórios, guardados como hash, 8 h, REVOGÁVEIS agora.
 *
 * As duas identidades permitem revogação imediata, cada qual na sua tabela.
 * A credencial de admin abre a base inteira e nunca identifica um titular.
 *
 * ⚠️ Ela NÃO vai em cookie, e é decisão. Cookie viaja sozinho, e sozinho é o que
 * torna CSRF possível; a interface de admin guarda o token em MEMÓRIA e o manda
 * no `Authorization`. O custo é ter de entrar de novo ao recarregar a página, e
 * para um console de operador isso é preço, não defeito.
 */
import crypto from 'node:crypto';
import { transacao } from '../core/banco.mjs';
import { agoraISO } from '../core/datas.mjs';
import { derivar, lerParams, ROTULO_PARAMS, validarSenha } from './auth.mjs';

/**
 * O erro deste módulo.
 *
 * Classificado em `ERROS_DO_CLIENTE` (ver `http/rotas.mjs`), e o nome do
 * conjunto engana: o critério do ADR-0048 §1 é o DESTINATÁRIO da mensagem, não
 * quem é o cliente. Nenhuma mensagem daqui fala de disco, banco ou configuração
 * — todas falam do pedido que o operador acabou de fazer, e são a interface
 * dele. Um erro de `fs` que apareça no caminho de admin continua sendo do
 * operador de infraestrutura e continua saindo genérico, porque ele não é desta
 * classe.
 */
export class ErroDeAdmin extends Error {
  constructor(mensagem, { status = 400, campo = null } = {}) {
    super(mensagem);
    this.name = 'ErroDeAdmin';
    this.status = status;
    this.campo = campo;
  }
}

/** Oito horas: um turno. Mais que isso é uma credencial esquecida aberta. */
export const SESSAO_HORAS = 8;

const MAX_FALHAS = 5;
const BLOQUEIO_MINUTOS = 15;

const normalizarEmail = (e) => String(e ?? '').trim().toLowerCase();

function validarEmail(email) {
  const limpo = normalizarEmail(email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(limpo)) {
    throw new ErroDeAdmin('e-mail inválido', { campo: 'email' });
  }
  return limpo;
}

/**
 * Um id de `bigint` pronto para virar PARÂMETRO — ou `null` se não for um id.
 *
 * ⛔ `admin_id` e `sessao_id` são `bigint`, e o `pg` os devolve como STRING
 * (armadilha 52). Devolver a string ao banco como `$1` funciona — o Postgres
 * converte. O que NÃO funciona mais é o `Number(id)` que estava aqui antes:
 * `Number('abc')` é `NaN`, e o que no SQLite virava "nenhuma linha" no Postgres
 * vira `invalid input syntax for type bigint`, ou seja, um 500 no lugar de um
 * 404. Esta função devolve `null` para o que não é id, e quem chama trata
 * `null` como "não existe" — o mesmo desfecho de antes, agora explícito em vez
 * de acidental.
 *
 * ⚠️ Não usa `Number` em lugar nenhum de propósito: um `bigint` acima do
 * inteiro seguro do JS sobreviveria como string e morreria como número.
 */
function comoId(valor) {
  const texto = String(valor ?? '').trim();
  return /^\d+$/.test(texto) ? texto : null;
}

/**
 * O que sai numa resposta. NUNCA `senha_hash`, `senha_sal` ou `senha_params`.
 *
 * Existe pelo mesmo motivo do `publico` de `auth.mjs`: um `SELECT *` que vaze
 * para o JSON entrega o material de um ataque offline, e a diferença entre os
 * dois módulos é o alcance — aqui o hash é o da conta que abre a base inteira.
 *
 * ## ⛔ Os dois tipos que esta função decide, e por que são decididos AQUI
 *
 * Esta é a BORDA: o que ela devolve vira JSON e vira contrato com o painel.
 *
 *   · `admin_id` é `bigint`, e o `pg` o entrega como `"1"`. A resposta sempre
 *     carregou um NÚMERO, então a conversão acontece aqui — uma vez, na borda,
 *     como manda a §2.3 da receita — e não espalhada por quem consome. Fora
 *     desta função o id continua sendo a string que veio do banco, que é a
 *     forma em que ele volta ao banco como parâmetro sem perder nada;
 *   · ⛔ `ativo` é `smallint` 0/1 e SAI 0/1. Ele não vira `boolean`, e a
 *     tentação de "melhorar" está recusada no §2 (b) de
 *     `migrations-pg/registro/001-inicial.sql`: trocar o tipo aqui muda o
 *     contrato visto pelo cliente sem que teste de banco nenhum perceba.
 */
export const publico = (a) => (a ? {
  admin_id: a.admin_id === null || a.admin_id === undefined ? null : Number(a.admin_id),
  email: a.email,
  nome: a.nome,
  ativo: a.ativo,
  ultimo_acesso_em: a.ultimo_acesso_em,
  criado_em: a.criado_em,
} : null);

// ---------------------------------------------------------------------------
// O hash da senha, e o formato que viaja em variável de ambiente
// ---------------------------------------------------------------------------

/**
 * `params$sal$hash` — as três partes que conferir uma senha exige, numa string.
 *
 * ⛔ É o formato de `ADMIN_SENHA_HASH`, e é POR ISSO que ele existe: o bootstrap
 * precisa carregar a credencial do primeiro operador por ambiente, e uma senha
 * em texto puro ali estaria no painel da plataforma, no histórico do shell de
 * quem a declarou e em qualquer `docker inspect`. O hash não abre nada — quem o
 * lê tem de quebrar `scrypt` para chegar à senha.
 *
 * `$` como separador porque nenhuma das três partes pode contê-lo: as duas
 * últimas são hexadecimal, e a primeira é `scrypt:N:r:p:keylen`.
 */
export function formatarHash(senha) {
  validarSenha(senha);
  const sal = crypto.randomBytes(16).toString('hex');
  return `${ROTULO_PARAMS}$${sal}$${derivar(senha, sal)}`;
}

/**
 * Sorteia a senha inicial de um operador novo.
 *
 * ⛔ EXISTE PARA QUE NINGUÉM ESCOLHA A SENHA DE OUTRO. Quando o painel ganhou a
 * criação de operador, a alternativa era um campo de senha no formulário — e ela
 * põe a senha de um operador dentro de um corpo JSON, no teclado de quem digitou
 * e, na prática, num "Yfin2026!" que passa em qualquer validação e não resiste a
 * nada. O servidor sorteia uma vez por intenção. O cadastro guarda o hash;
 * somente a resposta de idempotência fica cifrada para replay pelo autor.
 *
 * 18 bytes → 24 caracteres em base64url, 144 bits de entropia. `base64url` e não
 * `hex` porque hex gastaria 36 caracteres para os mesmos bits; e não um alfabeto
 * "amigável" escrito à mão, porque toda tabela de caracteres sem ambiguidade que
 * eu escrevesse seria uma redução de entropia decidida por mim.
 *
 * ⚠️ `randomBytes`, nunca `Math.random()` — que é previsível e não é para isto.
 * O resultado passa em `validarSenha` por construção (24 > 10 caracteres, e
 * base64url de bytes aleatórios não sai um caractere repetido), mas quem o usa
 * chama `formatarHash`, que valida de novo. A redundância é de graça.
 */
export function sortearSenha() {
  return crypto.randomBytes(18).toString('base64url');
}

export function lerHash(texto) {
  const partes = String(texto ?? '').trim().split('$');
  if (partes.length !== 3 || !partes.every(Boolean)) {
    throw new ErroDeAdmin(
      'hash de senha fora do formato `params$sal$hash` (gere com `npm run admin:senha`)',
      { status: 500, campo: 'senha_hash' },
    );
  }
  const [params, sal, hash] = partes;
  if (!/^scrypt:\d+:\d+:\d+:\d+$/.test(params)) {
    throw new ErroDeAdmin('hash de senha com parâmetros desconhecidos', { status: 500, campo: 'senha_hash' });
  }
  if (!/^[0-9a-f]+$/.test(sal) || !/^[0-9a-f]+$/.test(hash)) {
    throw new ErroDeAdmin('hash de senha não é hexadecimal', { status: 500, campo: 'senha_hash' });
  }
  return { params, sal, hash };
}

// ---------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------

/**
 * ⚠️ `count(*)::int`, e não `count(*)`. Em Postgres `count()` é `bigint`, que o
 * `pg` entrega como STRING — e `quantos(db) > 0` sobre `"0"` seria `false` por
 * acidente, mas `"10" > 9` seria `false` também. O `::int` resolve na consulta,
 * que é onde custa nada (receita §2.3).
 */
export async function quantos(db) {
  const r = await db.um('select count(*)::int as n from admins');
  return r.n;
}

export async function porEmail(db, email) {
  return db.um('select * from admins where email = $1', [normalizarEmail(email)]);
}

export async function porId(db, id) {
  const alvo = comoId(id);
  if (alvo === null) return null;
  return db.um('select * from admins where admin_id = $1', [alvo]);
}

export async function listar(db) {
  const linhas = await db.todos('select * from admins order by admin_id');
  return linhas.map(publico);
}

// ---------------------------------------------------------------------------
// Escrita
// ---------------------------------------------------------------------------

/** Criação pelo painel: reivindicação, efeito e resposta cifrada no mesmo commit. */
export async function comPedidoCriacao(db, autorId, corpo, executar) {
  const chave = corpo?.chave_idempotencia;
  if (typeof chave !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(chave)) {
    throw new ErroDeAdmin('informe uma chave de idempotência válida para criar o operador', { campo: 'chave_idempotencia' });
  }
  const autor = comoId(autorId);
  if (autor === null) throw new ErroDeAdmin('operador autor inválido', { status: 401 });
  const hash = (valor) => crypto.createHash('sha256').update(JSON.stringify(valor)).digest('hex');
  const canonico = (valor) => Array.isArray(valor) ? valor.map(canonico)
    : valor && typeof valor === 'object'
      ? Object.fromEntries(Object.keys(valor).sort().map((k) => [k, canonico(valor[k])])) : valor;
  const identidade = hash([autor, 'criar_operador', chave]);
  const impressao = hash(canonico(corpo));
  return transacao(db, async (b) => {
    try {
      await transacao(b, () => b.executar(
        "insert into pedidos_operador (chave,admin_id,operacao,impressao) values ($1,$2,'criar_operador',$3)",
        [identidade, autor, impressao],
      ));
    } catch (e) {
      if (e.code !== '23505' || e.constraint !== 'pedidos_operador_pkey') throw e;
      const anterior = await b.um('select impressao,resposta from pedidos_operador where chave=$1', [identidade]);
      if (anterior?.impressao !== impressao) {
        throw new ErroDeAdmin('esta chave de idempotência já foi usada em outro cadastro; abra o formulário de novo', { status: 409, campo: 'chave_idempotencia' });
      }
      return anterior.resposta;
    }
    const resposta = await executar(b);
    await b.executar('update pedidos_operador set resposta=$1::jsonb where chave=$2', [JSON.stringify(resposta), identidade]);
    return resposta;
  });
}

/**
 * Cria um operador a partir de um HASH pronto, nunca de uma senha crua.
 *
 * A senha crua entra por `formatarHash`, na ferramenta de linha de comando, e
 * morre no processo dela. Aceitar senha aqui daria à rota HTTP — e ao log de
 * qualquer intermediário — a chance de ver a senha de um operador em trânsito
 * dentro de um corpo JSON.
 */
export function criar(db, { email, senhaHash, nome = '' }) {
  const limpo = validarEmail(email);
  const { params, sal, hash } = lerHash(senhaHash);
  const agora = agoraISO();

  /**
   * ⚠️ `criado_em` e `atualizado_em` são o MESMO valor, e por isso reusam o
   * mesmo `$6`. Não é economia: repetir o parâmetro seria abrir a chance de os
   * dois divergirem numa edição futura.
   *
   * ⛔ E o id sai por `returning`, não por `lastInsertRowid` — que não existe
   * em Postgres. Por `um()` e não por `executar()`, porque um `insert` que
   * perdesse o `returning` devolveria `rows: []` sem erro nenhum; assim ele
   * devolve `null` e a linha seguinte estoura na cara de quem quebrou.
   */
  return transacao(db, async (b) => {
    if (await porEmail(b, limpo)) {
      throw new ErroDeAdmin('já existe administrador com este e-mail', { status: 409, campo: 'email' });
    }
    const r = await b.um(
      `insert into admins (email, nome, senha_hash, senha_sal, senha_params, criado_em, atualizado_em)
       values ($1, $2, $3, $4, $5, $6, $6)
       returning admin_id`,
      [limpo, String(nome ?? '').trim(), hash, sal, params, agora],
    );
    return publico(await porId(b, r.admin_id));
  });
}

/**
 * ⛔ O BOOTSTRAP DO PRIMEIRO OPERADOR, e o único caminho que cria um sem já ter
 * um.
 *
 * Ele roda na SUBIDA e é idempotente das duas pontas: sem as variáveis não faz
 * nada, e com um administrador já cadastrado também não faz nada. As duas metades
 * importam.
 *
 *   · sem as variáveis → o painel simplesmente não abre para ninguém. Falha
 *     FECHADO: não existe "primeiro acesso cria o admin", que é o desenho que
 *     entrega a plataforma a quem chegar primeiro (o mesmo raciocínio que fez
 *     `rotas.mjs` fechar a janela de provisionamento do modo hospedado);
 *   · com admin existente → a variável deixa de ter efeito. Sem isso, trocar a
 *     senha pelo painel seria desfeito no próximo deploy, e ninguém entenderia
 *     por que a senha antiga voltou a valer.
 *
 * ⚠️ Ele NÃO promove, NÃO reativa e NÃO reescreve senha de admin existente. Quem
 * perdeu a senha do único operador tem o caminho manual (apagar a linha no
 * registro e reiniciar), e ele está em `docs/admin.md`. Um bootstrap que
 * sobrescreve é uma porta dos fundos permanente para quem controla o ambiente.
 */
export async function garantirAdminInicial(db, env = process.env) {
  const email = normalizarEmail(env.ADMIN_EMAIL);
  const hash = String(env.ADMIN_SENHA_HASH ?? '').trim();

  if (!email && !hash) return { criado: false, motivo: 'ADMIN_EMAIL e ADMIN_SENHA_HASH ausentes' };
  if (!email || !hash) {
    // Uma só das duas é erro de configuração, e não "quase configurado":
    // silenciar aqui deixaria alguém convencido de que o painel está protegido
    // por uma senha que nunca chegou a existir.
    throw new ErroDeAdmin(
      'ADMIN_EMAIL e ADMIN_SENHA_HASH têm de ser declaradas JUNTAS (ver docs/admin.md)',
      { status: 500 },
    );
  }
  if ((await quantos(db)) > 0) return { criado: false, motivo: 'já existe administrador cadastrado' };

  const a = await criar(db, { email, senhaHash: hash, nome: 'Administrador' });
  return { criado: true, admin_id: a.admin_id };
}

/**
 * Confere e-mail e senha do operador.
 *
 * Gasta um `scrypt` contra um sal descartável quando o e-mail não existe, pelo
 * mesmo motivo de `auth.mjs`: sem isso, "não é admin" responde em 1 ms e "senha
 * errada" em 100 ms, e a diferença diz a um estranho qual e-mail é o do
 * operador da plataforma.
 */
export async function autenticar(db, { email, senha }) {
  const resultado = await transacao(db, async () => {
    await db.um('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`admin-login:${db.schema}:${String(email ?? '').trim().toLowerCase()}`]);
    try { return { admin: await autenticarSerializado(db, { email, senha }) }; }
    catch (erro) {
      if (!(erro instanceof ErroDeAdmin) || ![401, 403, 429].includes(erro.status)) throw erro;
      return { erro };
    }
  });
  if (resultado.erro) throw resultado.erro;
  return resultado.admin;
}

async function autenticarSerializado(db, { email, senha }) {
  const a = await porEmail(db, email);

  if (!a) {
    derivar(String(senha ?? ''), 'sal-inexistente-para-igualar-o-tempo');
    throw new ErroDeAdmin('e-mail ou senha incorretos', { status: 401 });
  }

  if (a.bloqueado_ate && a.bloqueado_ate > agoraISO()) {
    throw new ErroDeAdmin('muitas tentativas; tente de novo em alguns minutos', { status: 429 });
  }
  // ⛔ `ativo` é `smallint` 0/1, e `smallint` volta como NÚMERO — `!a.ativo`
  // continua exato. Ver §2 (b) da migration do `registro`: não é `boolean`.
  if (!a.ativo) throw new ErroDeAdmin('este administrador está desativado', { status: 403 });

  const calculado = derivar(senha, a.senha_sal, lerParams(a.senha_params));
  const x = Buffer.from(calculado, 'hex');
  const y = Buffer.from(a.senha_hash, 'hex');
  const confere = x.length === y.length && crypto.timingSafeEqual(x, y);

  if (!confere) {
    // ⚠️ `falhas_seguidas` é `integer`, e `integer` volta como NÚMERO — a soma
    // é aritmética. Fosse `bigint`, isto seria concatenação de string.
    const falhas = a.falhas_seguidas + 1;
    const bloqueio = falhas >= MAX_FALHAS
      ? new Date(Date.now() + BLOQUEIO_MINUTOS * 60_000).toISOString()
      : null;
    await db.executar(
      'update admins set falhas_seguidas = $1, bloqueado_ate = $2, atualizado_em = $3 where admin_id = $4',
      [falhas, bloqueio, agoraISO(), a.admin_id],
    );
    throw new ErroDeAdmin('e-mail ou senha incorretos', { status: 401 });
  }

  // Um `agoraISO()` só, num `$1` só: as duas colunas registram o MESMO
  // instante, e duas chamadas poderiam gravar milissegundos diferentes.
  const agora = agoraISO();
  await db.executar(
    'update admins set falhas_seguidas = 0, bloqueado_ate = null, ultimo_acesso_em = $1, atualizado_em = $1 where admin_id = $2',
    [agora, a.admin_id],
  );

  return a;
}

// ---------------------------------------------------------------------------
// Sessão
// ---------------------------------------------------------------------------

const hashDoToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

export async function abrirSessao(db, admin, { userAgent = '', ip = '' } = {}) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expira = new Date(Date.now() + SESSAO_HORAS * 3600_000).toISOString();
  /**
   * ⚠️ `admin.admin_id` chega como a STRING que o `pg` devolveu para o
   * `bigint`, e vai assim mesmo como `$1`: o Postgres converte, e a FK para
   * `admins (admin_id)` é conferida do lado dele. Um `Number()` aqui não
   * acrescentaria garantia nenhuma e tiraria a dos ids grandes.
   *
   * ⛔ Nada de `returning`: o `sessao_id` não é usado por ninguém, e pedir um
   * id que se joga fora é uma coluna a mais no protocolo por nada.
   */
  await db.executar(
    `insert into admin_sessoes (admin_id, token_hash, criado_em, expira_em, user_agent, ip)
     values ($1, $2, $3, $4, $5, $6)`,
    [
      admin.admin_id, hashDoToken(token), agoraISO(), expira,
      String(userAgent).slice(0, 300), String(ip).slice(0, 60),
    ],
  );
  return { admin: publico(admin), token, expira_em: expira };
}

/**
 * Devolve o administrador da sessão, ou `null`. É o coração do middleware.
 *
 * ⛔ FALHA FECHADO em tudo: token ausente, token de forma errada, sessão
 * inexistente, revogada, expirada, administrador apagado ou desativado. Nenhum
 * desses ramos distingue a causa no retorno — quem chama responde 401 e pronto.
 * Dizer "sessão expirada" versus "sessão inexistente" a quem tenta adivinhar
 * tokens é dizer se ele acertou o formato.
 *
 * ⚠️ A busca é pelo HASH, e a comparação é o `=` do Postgres sobre um índice
 * único. Não há comparação em tempo constante aqui, e isso é correto: o que se
 * compara é o SHA-256 de 256 bits aleatórios, não um segredo curto. Um oráculo
 * de tempo sobre o índice não ajuda a construir um token — seria preciso já ter
 * o hash, e quem tem o hash não tem o token.
 *
 * ⛔ `expira_em` continua sendo `text` ISO-8601 UTC, e a comparação continua
 * sendo de STRING. Em ISO com sufixo `Z` e largura fixa, ordem lexicográfica é
 * ordem cronológica — e é por isso que o schema recusou `timestamptz`, que o
 * `pg` devolveria como `Date` e faria `Date <= string` coagir em silêncio (§2
 * (a) da migration do `registro`).
 */
export async function verificarSessao(db, token) {
  if (typeof token !== 'string' || token.length < 20) return null;

  const s = await db.um('select * from admin_sessoes where token_hash = $1', [hashDoToken(token)]);
  if (!s) return null;
  if (s.revogada_em) return null;
  if (s.expira_em <= agoraISO()) return null;

  const a = await porId(db, s.admin_id);
  if (!a || !a.ativo) return null;

  return { admin: a, sessao_id: s.sessao_id, expira_em: s.expira_em };
}

export async function encerrarSessao(db, token) {
  if (typeof token !== 'string' || !token) return { encerradas: 0 };
  // `linhas` é o `rowCount` do `pg`, e substitui o `.changes` do SQLite
  // (armadilha 56). Já é número: não precisa de `Number()`.
  const r = await db.executar(
    "update admin_sessoes set revogada_em = $1, motivo = 'logout' where token_hash = $2 and revogada_em is null",
    [agoraISO(), hashDoToken(token)],
  );
  return { encerradas: r.linhas };
}

export async function revogarTudo(db, adminId, motivo = 'revogação manual') {
  // Um id fora de forma revoga ZERO sessões, e não estoura: é o mesmo desfecho
  // que o `Number(adminId)` do SQLite dava por acidente. Ver `comoId`.
  const alvo = comoId(adminId);
  if (alvo === null) return 0;
  const r = await db.executar(
    'update admin_sessoes set revogada_em = $1, motivo = $2 where admin_id = $3 and revogada_em is null',
    [agoraISO(), motivo, alvo],
  );
  return r.linhas;
}

/** Higiene: some com o que já não vale. Chamado na subida, como em `auth.mjs`. */
export async function limparSessoes(db) {
  const r = await db.executar(
    'delete from admin_sessoes where expira_em <= $1 or revogada_em is not null',
    [agoraISO()],
  );
  return { removidas: r.linhas };
}

/**
 * Desativa um operador e derruba as sessões dele (AUD-013, achado A4-02).
 *
 * ⛔ Antes disto nada em `src/` ESCREVIA `ativo`, e `revogarTudo` não tinha
 * chamador em rota. Com a senha de um operador vazada (ou com ele desligado),
 * a única reação possível era SQL manual no `registro` de produção, e o
 * procedimento documentado de senha perdida ("recriar como operador novo")
 * deixava a credencial antiga válida para sempre.
 *
 * As três coisas acontecem JUNTAS, e quem chama abre a transação: `ativo = 0`
 * fecha o login, `revogarTudo` derruba a sessão que já está aberta (sem ela, o
 * invasor continuaria dentro até o token expirar), e a rota registra a trilha.
 *
 * ⚠️ Duas recusas, pelas duas formas de alguém ficar trancado para fora:
 * ninguém desativa a si mesmo, e o último operador ativo não pode ser
 * desativado.
 */
export async function desativar(db, adminId, { por } = {}) {
  const alvo = comoId(adminId);
  if (alvo === null) throw new ErroDeAdmin('operador não encontrado', { status: 404 });
  if (alvo === comoId(por)) {
    throw new ErroDeAdmin('não é possível desativar a própria conta; peça a outro operador', { status: 409 });
  }

  const antes = await db.um('select * from admins where admin_id = $1 for update', [alvo]);
  if (!antes) throw new ErroDeAdmin('operador não encontrado', { status: 404 });

  if (antes.ativo) {
    const ativos = await db.um('select count(*)::int as n from admins where ativo = 1');
    if (Number(ativos.n) <= 1) {
      throw new ErroDeAdmin('este é o último operador ativo; crie outro antes de desativá-lo', { status: 409 });
    }
    await db.executar('update admins set ativo = 0 where admin_id = $1', [alvo]);
  }
  // Mesmo já desativado, as sessões são revogadas de novo: repetir o pedido
  // nunca pode deixar uma sessão viva para trás.
  const sessoesRevogadas = await revogarTudo(db, alvo, 'operador desativado pelo painel');
  const depois = await db.um('select * from admins where admin_id = $1', [alvo]);
  return { antes: publico(antes), depois: publico(depois), sessoesRevogadas };
}
