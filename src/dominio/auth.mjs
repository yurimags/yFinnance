/**
 * auth.mjs — contas, senha e sessões.
 *
 * Zero dependência: `scrypt`, `randomBytes`, `createHmac` e `timingSafeEqual`
 * são todos de `node:crypto`. Nenhuma biblioteca de JWT — o formato é simples
 * o bastante para ser escrito e verificado aqui, e uma dependência a mais num
 * caminho de autenticação é superfície de ataque que eu não controlo.
 *
 * Access curto vinculado à família de sessão; refresh longo, rotativo e revogável.
 *
 *   access   15 min, HS256; a família ativa é conferida no banco a cada requisição.
 *   refresh  30 dias, 256 bits aleatórios, guardado como HASH, em cookie
 *            httpOnly. Cada uso emite outro e queima o anterior.
 *
 * ⚠️ O segredo que assina o access token nunca vai ao banco: lá ele entraria
 * em todo backup e na exportação JSON. Num processo único ele é sorteado na
 * memória a cada subida, e reiniciar só obriga o cliente a renovar com o
 * refresh, que está no banco.
 *
 * ⛔ Na Vercel isso não basta, e a medição é de 03/12/2026: a função sobe em
 * mais de uma instância, cada uma sorteava o próprio segredo, e a segunda
 * recusava com 401 "sessão expirada" o token que a primeira acabara de emitir.
 * Por isso o entrypoint entrega `YF_SEGREDO_ACCESS` a `definirSegredoDeAcesso`,
 * e `configHospedado` exige a variável no Vercel. O sorteio continua sendo o
 * padrão só para o processo único (local e container).
 */
import crypto from 'node:crypto';
import { transacao } from '../core/banco.mjs';
import { agoraISO } from '../core/datas.mjs';
import { validarTenant } from '../core/tenant.mjs';
import { SEGREDO_MINIMO } from '../core/modo.mjs';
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

/**
 * Segredo de assinatura do access token. Sorteado por padrão, o que só serve a
 * um processo único; com mais de uma instância, `definirSegredoDeAcesso`.
 */
let SEGREDO = crypto.randomBytes(64);

/**
 * Fixa o segredo compartilhado entre instâncias, vindo de `YF_SEGREDO_ACCESS`.
 *
 * Chamado uma vez, na subida, antes de qualquer token ser emitido. Trocar o
 * segredo invalida os access tokens vivos, e o cliente renova pelo refresh.
 */
export function definirSegredoDeAcesso(segredo) {
  const texto = String(segredo ?? '');
  if (texto.length < SEGREDO_MINIMO) {
    throw new Error(`segredo do access token com ${texto.length} caracteres; o mínimo é ${SEGREDO_MINIMO}`);
  }
  SEGREDO = Buffer.from(texto, 'utf8');
}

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
 *
 * ⛔ O `sub` É UM `bigint`, E O POSTGRES O ENTREGA COMO STRING (armadilha 52).
 *
 * `usuario.usuario_id` chega aqui vindo de uma linha de `usuarios`, e `bigint`
 * volta do driver como `"1"`, não `1`. Um `sub` textual não estoura em lugar
 * nenhum — ele apenas para de casar: `verificarAccess(t).sub === u.usuario_id`
 * fica dependendo de QUAL das duas pontas leu o valor, porque quem leu a linha
 * compara `"1"` e quem o recebeu de volta pelo JSON compara `1`. O token
 * deixaria de reconhecer o próprio dono — e, no dia em que alguém "consertasse"
 * isso trocando `===` por `==`, passaria a reconhecer quem não devia.
 *
 * Por isso este arquivo NORMALIZA o id na borda, uma vez, em `comIds()`: tudo
 * que sai daqui já tem `usuario_id` e `sessao_id` em número, exatamente como
 * saía do SQLite. `emitirAccess` não precisa converter nada — mas precisa
 * receber uma linha que passou por lá, e é por isso que este parágrafo existe.
 */
export function emitirAccess(usuario, { agora = Date.now(), tenant = null, familia = null } = {}) {
  const cabecalho = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const expira = Math.floor(agora / 1000) + ACCESS_SEGUNDOS;
  const corpo = b64url(JSON.stringify({
    sub: usuario.usuario_id,
    email: usuario.email,
    papel: usuario.papel,
    ...(familia ? { fam: familia } : {}),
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

/**
 * ⛔ A BORDA ONDE O `bigint` VIRA NÚMERO — e por que ela é UMA só.
 *
 * `usuarios.usuario_id` e `sessoes.sessao_id` são `bigint`, e o driver os
 * entrega como TEXTO para não perder precisão além do inteiro seguro do JS
 * (armadilha 52). Nada neste app compara ids com `==`, então um id textual não
 * dá erro: ele apenas deixa de casar, em silêncio, em toda comparação estrita
 * contra o mesmo id vindo de um JSON. Ver o parágrafo do `emitirAccess`.
 *
 * A conversão acontece AQUI, na saída de toda leitura de `usuarios` e de
 * `sessoes`, e em lugar NENHUM além. Espalhar `Number(...)` por cada chamador
 * seria a mesma decisão escrita doze vezes, e o décimo terceiro chamador
 * nasceria sem ela.
 *
 * ⛔ Só toca as chaves que EXISTEM na linha: `listarSessoes` não seleciona
 * `usuario_id`, e inventá-la como `null` mudaria a forma do JSON que a API já
 * devolve.
 */
const CAMPOS_DE_ID = ['usuario_id', 'sessao_id'];

function idDaLinha(valor) {
  const n = Number(valor);
  // Recusa em vez de arredondar em silêncio: um id além de 2^53 lido como
  // Number vira OUTRO id, e o estrago apareceria como "a sessão de outra
  // pessoa" — a última forma em que alguém quer descobrir isto.
  if (!Number.isSafeInteger(n)) {
    throw new ErroDeDominio(`id fora do inteiro seguro do JS: ${valor}`, { status: 500 });
  }
  return n;
}

function comIds(linha) {
  if (!linha) return null;
  const saida = { ...linha };
  for (const campo of CAMPOS_DE_ID) {
    if (campo in saida) saida[campo] = idDaLinha(saida[campo]);
  }
  return saida;
}

/**
 * O id que veio de FORA: argumento de função, `sub` de token, corpo de request.
 *
 * Fora da forma vira `null`, e `where usuario_id = $1` com NULL não casa com
 * ninguém — que é exatamente o que `Number('abc')` fazia no SQLite, e portanto
 * o comportamento que já estava aqui. Deixar o `NaN` chegar ao Postgres
 * trocaria um "não encontrado" honesto por um erro de sintaxe (22P02) subindo
 * até o cliente.
 */
const idDeEntrada = (valor) => {
  const n = Number(valor);
  return Number.isSafeInteger(n) ? n : null;
};

const publico = (u) => (u ? {
  usuario_id: u.usuario_id, email: u.email, nome: u.nome, papel: u.papel,
  ativo: u.ativo, ultimo_acesso_em: u.ultimo_acesso_em, criado_em: u.criado_em,
  idioma: u.idioma ?? null,
} : null);

/**
 * ⛔ `count(*)::int`, e NÃO `count(*)`.
 *
 * `count()` devolve `bigint`, e `bigint` volta como string. Sem o `::int` esta
 * função devolveria `"0"`, e os dois usos que existem hoje leriam o contrário
 * do que perguntaram: `quantosUsuarios(db) === 0` seria FALSO num banco vazio
 * (`"0" === 0`), e a barreira da conta única — o que impede um estranho de
 * criar conta dentro do schema de um cliente pagante — deixaria de existir sem
 * um erro sequer para denunciá-la.
 */
export async function quantosUsuarios(db) {
  const linha = await db.um('select count(*)::int as n from usuarios');
  return linha.n;
}

export async function porEmail(db, email) {
  const alvo = String(email ?? '').trim().toLowerCase();
  return comIds(await db.um(`select u.*, p.idioma from usuarios u
    left join preferencias_usuario p using (usuario_id) where u.email = $1`, [alvo]));
}

export async function porId(db, id) {
  return comIds(await db.um(`select u.*, p.idioma from usuarios u
    left join preferencias_usuario p using (usuario_id) where u.usuario_id = $1`, [idDeEntrada(id)]));
}

export function definirIdioma(db, id, idioma) {
  if (idioma !== 'pt-BR' && idioma !== 'en-US') {
    throw new ErroDeDominio('idioma inválido', { campo: 'idioma' });
  }
  const usuarioId = idDeEntrada(id);
  return transacao(db, async (b) => {
    await b.um('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`idioma:${b.schema}:${usuarioId}`]);
    const existente = await b.um('update preferencias_usuario set idioma = $1 where usuario_id = $2 returning idioma',
      [idioma, usuarioId]);
    return existente ?? b.um('insert into preferencias_usuario (usuario_id, idioma) values ($1, $2) returning idioma',
      [usuarioId, idioma]);
  });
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
export async function registrar_(db, { email, senha, nome = '' }) {
  const limpo = String(email ?? '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(limpo)) {
    throw new ErroDeDominio('e-mail inválido', { campo: 'email' });
  }
  validarSenha(senha);

  const existentes = await quantosUsuarios(db);
  if (existentes > 0) {
    throw new ErroDeDominio(
      'já existe uma conta neste app; múltiplos usuários exigem separar os dados por dono, que ainda não foi feito',
      { status: 409, campo: 'email' },
    );
  }

  const sal = crypto.randomBytes(16).toString('hex');
  const agora = agoraISO();
  /**
   * ⛔ `um()` com `returning`, e nunca `executar()` (armadilha 62).
   *
   * Não há `lastInsertRowid` em Postgres. Um insert que perdesse o `returning`
   * na conversão devolveria `rows: []` — sem erro nenhum — e a linha seguinte
   * buscaria o usuário `undefined`. Com `um()`, a perda vira `null` e estoura
   * aqui, uma linha depois da causa.
   *
   * `criado_em` e `atualizado_em` são o MESMO valor, e por isso o mesmo `$6`.
   */
  const r = await db.um(
    `insert into usuarios (email, nome, senha_hash, senha_sal, senha_params, papel, criado_em, atualizado_em)
     values ($1, $2, $3, $4, $5, 'dono', $6, $6)
     returning usuario_id`,
    [limpo, String(nome).trim(), derivar(senha, sal), sal, ROTULO_PARAMS, agora],
  );

  const u = await porId(db, r.usuario_id);
  await registrar(db, { entidade: 'usuario', entidadeId: u.usuario_id, acao: 'criar', depois: publico(u), contexto: 'cadastro do dono' });
  return publico(u);
}

/**
 * Confere e-mail e senha.
 *
 * Quando o e-mail não existe, ainda assim gasta o tempo de um `scrypt` contra
 * um sal descartável. Sem isso, "e-mail não cadastrado" responde em 1 ms e
 * "senha errada" em 100 ms — e a diferença é um oráculo que diz quais e-mails
 * têm conta aqui.
 *
 * ⛔ A ORDEM DAS CHECAGENS É DE SEGURANÇA, E NÃO DE ESTILO — bloqueio, depois
 * senha, depois `ativo`, e a contagem de falhas por último. A conversão para
 * `async` não mexeu em nenhuma delas, nem no `derivar` descartável do ramo do
 * usuário inexistente, que é a defesa contra o oráculo de tempo e continua
 * SÍNCRONO de propósito: `scryptSync` é o que de fato gasta o tempo, e trocá-lo
 * por uma versão assíncrona devolveria a diferença de latência que ele existe
 * para apagar.
 *
 * ⚠️ `u.falhas_seguidas` é `integer` no schema, e não `bigint` — volta como
 * NÚMERO. `falhas + 1` continua sendo soma, e não concatenação. Se algum dia a
 * coluna virar `bigint`, esta linha passa a produzir `"01"` sem erro nenhum, e
 * o bloqueio por força bruta deixa de acontecer.
 *
 * ⚠️ `u.ativo` é `smallint` 0/1, que também volta como número: `!u.ativo`
 * continua exato. ⛔ Não vire booleano (decisão no cabeçalho de 001-inicial.sql).
 */
export async function autenticar(db, { email, senha, registrarAcesso = true }) {
  const resultado = await transacao(db, async () => {
    await db.um('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`auth:${db.schema}:${String(email ?? '').trim().toLowerCase()}`]);
    try { return { usuario: await autenticarSerializado(db, { email, senha, registrarAcesso }) }; }
    catch (erro) {
      if (!(erro instanceof ErroDeDominio) || ![401, 403, 429].includes(erro.status)) throw erro;
      return { erro };
    }
  });
  // Falha de senha precisa fazer commit do contador antes de responder 401.
  if (resultado.erro) throw resultado.erro;
  return resultado.usuario;
}

function conferirAcessoDoUsuario(u) {
  if (u.bloqueado_ate && u.bloqueado_ate > agoraISO()) {
    throw new ErroDeDominio('muitas tentativas; tente de novo em alguns minutos', { status: 429 });
  }
  if (!u.ativo) throw new ErroDeDominio('esta conta está desativada', { status: 403 });
}

async function autenticarSerializado(db, { email, senha, registrarAcesso }) {
  const u = await porEmail(db, email);

  if (!u) {
    derivar(String(senha ?? ''), 'sal-inexistente-para-igualar-o-tempo');
    throw new ErroDeDominio('e-mail ou senha incorretos', { status: 401 });
  }

  // Comparação de TEXTO ISO-8601 UTC, e é exata: nesta forma a ordem
  // lexicográfica é a ordem cronológica. ⛔ Não vire `timestamptz`.
  conferirAcessoDoUsuario(u);

  const calculado = derivar(senha, u.senha_sal, lerParams(u.senha_params));
  const a = Buffer.from(calculado, 'hex');
  const b = Buffer.from(u.senha_hash, 'hex');
  const confere = a.length === b.length && crypto.timingSafeEqual(a, b);

  if (!confere) {
    const falhas = u.falhas_seguidas + 1;
    const bloqueio = falhas >= MAX_FALHAS
      ? new Date(Date.now() + BLOQUEIO_MINUTOS * 60_000).toISOString()
      : null;
    await db.executar(
      'update usuarios set falhas_seguidas = $1, bloqueado_ate = $2, atualizado_em = $3 where usuario_id = $4',
      [falhas, bloqueio, agoraISO(), u.usuario_id],
    );
    throw new ErroDeDominio('e-mail ou senha incorretos', { status: 401 });
  }

  if (registrarAcesso) await registrarAcessoBemSucedido(db, u.usuario_id);
  else if (u.falhas_seguidas || u.bloqueado_ate) await db.executar(
    'update usuarios set falhas_seguidas = 0, bloqueado_ate = null where usuario_id = $1', [u.usuario_id],
  );
  return u;
}

export async function registrarAcessoBemSucedido(db, usuarioId) {
  const agora = agoraISO();
  await db.executar(
    'update usuarios set falhas_seguidas = 0, bloqueado_ate = null, ultimo_acesso_em = $1, atualizado_em = $1 where usuario_id = $2',
    [agora, usuarioId],
  );
}

/** Confere o titular sob a trava da mesma linha usada por troca de senha e desativação. */
export async function usuarioGoogleAtivo(db, id) {
  const usuarioId = idDeEntrada(id);
  // O refresh mantém a trava da família enquanto insere uma sessão que
  // referencia o usuário. NO KEY UPDATE permite a checagem dessa FK.
  const linha = await db.um('select usuario_id from _yf_usuarios where usuario_id = $1 for no key update', [usuarioId]);
  const usuario = linha && await porId(db, usuarioId);
  if (!usuario) throw new ErroDeDominio('conta indisponível', { status: 403 });
  conferirAcessoDoUsuario(usuario);
  return usuario;
}

export async function trocarSenha(db, usuarioId, { atual, nova }) {
  const u = await porId(db, usuarioId);
  if (!u) throw new ErroDeDominio('usuário não encontrado', { status: 404 });

  await autenticar(db, { email: u.email, senha: atual });
  validarSenha(nova);

  const sal = crypto.randomBytes(16).toString('hex');
  return transacao(db, async () => {
    // `u.usuario_id` e não `usuarioId`: é a MESMA conta — `porId` acabou de a
    // encontrar por ela —, mas este já passou pela borda e é número garantido,
    // enquanto o argumento pode ter chegado como o `sub` textual de um token.
    await db.executar(
      'update usuarios set senha_hash = $1, senha_sal = $2, senha_params = $3, atualizado_em = $4 where usuario_id = $5',
      [derivar(nova, sal), sal, ROTULO_PARAMS, agoraISO(), u.usuario_id],
    );
    // Trocar a senha derruba TODAS as sessões, inclusive esta. É o que torna a
    // troca uma resposta útil a "acho que alguém entrou na minha conta".
    const n = await revogarTudo(db, u.usuario_id, 'senha trocada');
    await registrar(db, { entidade: 'usuario', entidadeId: u.usuario_id, acao: 'atualizar', depois: { senha: 'trocada' }, contexto: 'troca de senha' });
    return { ok: true, sessoes_revogadas: n };
  });
}

// ---------------------------------------------------------------------------
// Sessões (refresh token)
// ---------------------------------------------------------------------------

const hashDoToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

async function novoRefresh(db, { usuarioId, familia, userAgent = '', ip = '' }) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expira = new Date(Date.now() + REFRESH_DIAS * 86400_000).toISOString();
  await db.executar(
    `insert into sessoes (usuario_id, familia, token_hash, criado_em, expira_em, user_agent, ip)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [idDeEntrada(usuarioId), familia, hashDoToken(token), agoraISO(), expira, String(userAgent).slice(0, 300), String(ip).slice(0, 60)],
  );
  return { token, expira_em: expira };
}

export async function abrirSessao(db, usuario, { userAgent = '', ip = '', tenant = null } = {}) {
  const familia = crypto.randomUUID();
  const refresh = await novoRefresh(db, { usuarioId: usuario.usuario_id, familia, userAgent, ip });
  // O refresh vive no schema do assinante. O access leva tenant e família,
  // conferidos pela fronteira HTTP antes de permitir acesso aos dados.
  return { usuario: publico(usuario), refresh, access: emitirAccess(usuario, { tenant, familia }) };
}

/** Tokens antigos sem família exigem novo login; nunca viram JWTs órfãos. */
export async function sessaoDeAccessAtiva(db, usuario) {
  if (!usuario || typeof usuario.fam !== 'string' || !usuario.fam) return false;
  return Boolean(await db.um(
    `select 1 from sessoes s join usuarios u on u.usuario_id = s.usuario_id
      where s.usuario_id = $1 and s.familia = $2 and s.revogada_em is null
        and s.usado_em is null and s.expira_em > $3 and u.ativo = 1 limit 1`,
    [idDeEntrada(usuario.sub), usuario.fam, agoraISO()],
  ));
}

/** Usada após travar o usuário, na transação que altera um vínculo. */
export async function bloquearSessaoAtiva(db, { sub, fam }) {
  await travarFamilia(db, fam);
  return Boolean(await db.um(
    `select sessao_id from _yf_sessoes where usuario_id = $1 and familia = $2
      and revogada_em is null and usado_em is null and expira_em > $3 limit 1 for update`,
    [idDeEntrada(sub), fam, agoraISO()],
  ));
}

function travarFamilia(db, familia) {
  return db.um('select pg_advisory_xact_lock(hashtextextended($1, 0))', [`sessao:${db.schema}:${familia}`]);
}

async function comFamilia(db, token, executar) {
  const s = await db.um('select familia from sessoes where token_hash = $1', [hashDoToken(token)]);
  return transacao(db, async () => {
    if (s) await travarFamilia(db, s.familia);
    const r = await executar(s?.familia ?? null);
    return r;
  });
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
export async function renovar(db, tokenBruto, { userAgent = '', ip = '', tenant = null } = {}) {
  const resultado = await comFamilia(db, tokenBruto, async () => {
    try { return { sessao: await renovarSerializado(db, tokenBruto, { userAgent, ip, tenant }) }; }
    catch (erro) {
      if (!(erro instanceof ErroDeDominio) || ![401, 403].includes(erro.status)) throw erro;
      return { erro };
    }
  });
  if (resultado.erro) throw resultado.erro;
  return resultado.sessao;
}

async function renovarSerializado(db, tokenBruto, { userAgent = '', ip = '', tenant = null } = {}) {
  const hash = hashDoToken(tokenBruto);
  const s = comIds(await db.um('select * from sessoes where token_hash = $1', [hash]));
  if (!s) throw new ErroDeDominio('sessão inválida', { status: 401 });

  // renovar() captura a recusa dentro da transação da família e só a lança
  // depois do commit: o 401 nunca pode desfazer a revogação por reuso.
  if (s.usado_em || s.revogada_em) {
    const r = await db.executar(
      `update sessoes set revogada_em = $1, motivo = 'reuso de refresh token detectado'
        where familia = $2 and revogada_em is null`,
      [agoraISO(), s.familia],
    );
    const n = r.linhas;
    await registrar(db, {
      entidade: 'sessao', entidadeId: s.sessao_id, acao: 'excluir',
      depois: { familia: s.familia, revogadas: n },
      contexto: 'reuso de refresh token: família revogada',
    });
    throw new ErroDeDominio('sessão encerrada por segurança; entre de novo', { status: 401 });
  }

  return transacao(db, async () => {
    if (s.expira_em <= agoraISO()) throw new ErroDeDominio('sessão expirada', { status: 401 });

    const u = await porId(db, s.usuario_id);
    if (!u || !u.ativo) throw new ErroDeDominio('conta indisponível', { status: 403 });

    await db.executar('update sessoes set usado_em = $1 where sessao_id = $2', [agoraISO(), s.sessao_id]);
    const refresh = await novoRefresh(db, { usuarioId: u.usuario_id, familia: s.familia, userAgent, ip });
    return { usuario: publico(u), refresh, access: emitirAccess(u, { tenant, familia: s.familia }) };
  });
}

export async function encerrarSessao(db, tokenBruto) {
  return comFamilia(db, tokenBruto, async (familia) => {
  if (!familia) return { encerradas: 0 };
  const r = await db.executar(
    `update sessoes set revogada_em = $1, motivo = 'logout'
      where familia = $2 and revogada_em is null`,
    [agoraISO(), familia],
  );
  // `linhas` é o `rowCount` do pg, que já é número — o `.changes` do SQLite era
  // quem precisava do `Number()` em volta (armadilha 56).
  return { encerradas: r.linhas };
  });
}

export async function revogarTudo(db, usuarioId, motivo = 'revogação manual') {
  const r = await db.executar(
    'update sessoes set revogada_em = $1, motivo = $2 where usuario_id = $3 and revogada_em is null',
    [agoraISO(), motivo, idDeEntrada(usuarioId)],
  );
  return r.linhas;
}

export async function listarSessoes(db, usuarioId) {
  const linhas = await db.todos(
    `select sessao_id, familia, criado_em, expira_em, usado_em, revogada_em, motivo, user_agent, ip
       from sessoes where usuario_id = $1 order by criado_em desc limit 50`,
    [idDeEntrada(usuarioId)],
  );
  return linhas.map(comIds);
}

/** Higiene: some com o que já não vale. Chamado na subida. */
export async function limparSessoes(db) {
  const r = await db.executar(
    'delete from sessoes where expira_em <= $1 or revogada_em is not null',
    [agoraISO()],
  );
  return { removidas: r.linhas };
}

export { publico };
