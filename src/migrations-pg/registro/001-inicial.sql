-- ===========================================================================
-- O SCHEMA DA PLATAFORMA — `registro`, em Postgres.
--
-- Portado do estado final das 3 migrations de `src/migrations-assinantes/`
-- (001-assinantes, 002-stripe-eventos, 003-admin), e não da sequência delas.
--
-- ⛔ ESTE ARQUIVO NASCEU DEPOIS DO SCHEMA QUE ELE DESCREVE, e a razão é um
-- defeito: o `registro` do banco de desenvolvimento foi aplicado À MÃO, sem
-- arquivo, e por isso ninguém o revisou. A medição de 20/08/2026 encontrou
-- CINCO divergências contra as convenções que `tenant/001-inicial.sql` fixa no
-- próprio cabeçalho — quatro delas quebram o JS em silêncio. Estão listadas em
-- §2 abaixo, uma a uma, com o sintoma.
--
-- ⛔ NENHUM `create schema` aqui, e nenhum nome qualificado por schema: o
-- arquivo é aplicado DENTRO de um `search_path` já posicionado (regra 21).
-- ===========================================================================


-- ===========================================================================
-- 1. A SEPARAÇÃO FÍSICA, e por que ela é a regra 11 do README
--
-- `registro` e `tenant_*` são schemas DISTINTOS, e nada os liga: nenhuma FK,
-- nenhum JOIN, nunca (regra 19). A assinatura do produto não é transação do
-- usuário, e a garantia não é disciplina de quem escreve a consulta — é o fato
-- de os dois nunca estarem no mesmo `search_path`.
--
-- ⛔ E `registro.admins` NÃO tem coluna nenhuma que o ligue a
-- `tenant_*.usuarios`. Um operador da plataforma e o titular de uma conta são
-- duas pessoas diferentes por construção, mesmo quando são a mesma pessoa.
-- ===========================================================================


-- ===========================================================================
-- 2. ⛔ AS CINCO DIVERGÊNCIAS DO SCHEMA APLICADO À MÃO, e o sintoma de cada uma
--
-- (a) DATAS ERAM `timestamptz`. Voltam a ser `text`.
--     O `pg` devolve `timestamptz` como objeto `Date` do JS. Todo o app compara
--     data como STRING ISO — `s.expira_em <= agoraISO()`, `graca_ate <= agora`.
--     `Date <= string` não explode: coage, e ÀS VEZES acerta. É a armadilha 53
--     na sua forma mais cara, e é a mesma razão pela qual o schema de assinante
--     manteve `text` de propósito. Ver o cabeçalho de `tenant/001-inicial.sql`,
--     item 2: toda a aritmética de data vive em `core/datas.mjs`, e não há UMA
--     operação de data no SQL para `timestamptz` acelerar.
--
-- (b) `admins.ativo` ERA `boolean`. Volta a ser `smallint` 0/1.
--     `admin.mjs:88` devolve `ativo: a.ativo` na resposta da API. Com `boolean`
--     o contrato visto pelo cliente muda de `1` para `true` sem que nenhum
--     teste de banco perceba — é mudança de CONTRATO disfarçada de tipo.
--
-- (c) `admin_auditoria.antes` / `.depois` ERAM `jsonb`. Voltam a ser `text`.
--     ⛔ Esta é a que quebra ALTO. `auditoria.mjs:121` faz
--     `r.antes ? JSON.parse(r.antes) : null`. Com `jsonb`, o `pg` já devolve o
--     objeto pronto, e `JSON.parse` de um objeto lança
--     `SyntaxError: "[object Object]" is not valid JSON` — em toda leitura da
--     trilha de auditoria do console de operação.
--
-- (d) A COLUNA CHAMAVA-SE `momento`. Volta a chamar-se `timestamp`.
--     `auditoria.mjs` escreve e lê `timestamp` nas DUAS trilhas — a do
--     assinante (`audit_log`) e a da plataforma (`admin_auditoria`) — e o
--     schema de assinante já tem `timestamp text not null`. O rename deixava as
--     duas trilhas com nomes diferentes para a mesma coisa, e nenhuma das
--     quatro consultas de `admin_auditoria` encontraria a coluna.
--     ⚠️ `timestamp` é palavra-chave NÃO RESERVADA no Postgres: vale como nome
--     de coluna sem citação. Foi conferido antes de reverter o rename.
--
-- (e) ⛔ `tenant` ACEITAVA ATÉ 63 CARACTERES. Passa a aceitar 56.
--     Esta é a MINA 1 rearmada por um lado só. `util.slug_valido` recusa acima
--     de 56, `core/tenant.mjs` recusa acima de 56, e este CHECK aceitava 63 —
--     ou seja, a tabela que decide quem existe era a mais frouxa das três.
--     Uma linha de 57 caracteres entraria em `registro.assinantes` e só
--     falharia depois, no `create schema`, com o assinante já cobrado.
--     O motivo do 56 está no cabeçalho de `bootstrap/001`: 63 bytes de
--     `max_identifier_length` menos `length('tenant_')`.
-- ===========================================================================


-- ---------------------------------------------------------------------------
-- ASSINANTES — quem contratou, em que estado, e até quando.
--
-- ⚠️ `estado` tem CHECK contra lista fechada porque o entitlement precisa FALHAR
-- FECHADO: um estado que o código não conhece não pode virar acesso liberado.
-- `plano` NÃO tem CHECK, e a ausência é herdada e deliberada — a lista de
-- planos vive em `core/assinantes.mjs` (`PLANOS`) e muda com o código;
-- `limitesDoPlano` já falha em plano desconhecido, com status 500. Um CHECK
-- aqui faria lançar um plano novo virar migration.
-- ---------------------------------------------------------------------------
create table assinantes (
  assinante_id           bigint generated always as identity primary key,

  email                  text not null unique
                         check (email = lower(email) and email like '%_@_%._%'),

  -- ⛔ O teto é 56, não 63. Ver §2 (e). Espelha `util.slug_valido` e
  -- `FORMA_TENANT` de `src/core/tenant.mjs`; alargar um sem os outros dois
  -- reabre a mina do `max_identifier_length`.
  tenant                 text not null unique
                         check (
                           length(tenant) between 3 and 56
                           and tenant = lower(tenant)
                           and tenant ~ '^[a-z0-9][a-z0-9-]*$'
                         ),

  estado                 text not null default 'pendente'
                         check (estado in ('pendente', 'ativa', 'inadimplente', 'cancelada')),

  plano                  text not null default 'essencial',

  stripe_customer_id     text unique,
  stripe_subscription_id text unique,

  -- Datas ISO-8601 em UTC, com sufixo Z e largura fixa: ordem lexicográfica É
  -- ordem cronológica. Ver §2 (a).
  graca_ate              text,
  retencao_ate           text,
  licenca_inicio         text,
  licenca_fim            text,
  suspenso_em            text,
  suspensao_motivo       text,
  ultimo_evento_em       text,

  criado_em              text not null,
  atualizado_em          text not null,

  -- As duas invariantes que impedem estado sem prazo: inadimplente sem fim de
  -- graça é acesso negado para sempre; cancelada sem retenção é dado de cliente
  -- sem data de expurgo, que é o oposto dos 90 dias do ADR-0046.
  constraint assinantes_inadimplente_tem_graca
    check (estado <> 'inadimplente' or graca_ate is not null),
  constraint assinantes_cancelada_tem_retencao
    check (estado <> 'cancelada' or retencao_ate is not null)
);

create index idx_assinantes_estado   on assinantes (estado);
create index idx_assinantes_customer on assinantes (stripe_customer_id);
create index idx_assinantes_plano    on assinantes (plano);


-- ---------------------------------------------------------------------------
-- STRIPE_EVENTOS — a idempotência do webhook.
--
-- A PK é o `event_id` do próprio Stripe: reprocessar o mesmo evento é uma
-- violação de chave primária, e não uma consulta que alguém tem de lembrar de
-- fazer antes. ⚠️ Sem CHECK contra lista de tipos, de propósito: a lista de
-- tipos TRATADOS vive em `integracoes/stripe.mjs` e muda com o código — um
-- CHECK aqui faria o Stripe mandar um tipo novo e o app responder 500 em vez de
-- registrar "recebido, não tratado".
-- ---------------------------------------------------------------------------
create table stripe_eventos (
  event_id      text primary key
                check (length(event_id) between 4 and 255 and left(event_id, 4) = 'evt_'),
  tipo          text not null,
  evento_em     text not null,
  tenant        text,
  aplicado      smallint not null default 0 check (aplicado in (0, 1)),
  motivo        text,
  processado_em text not null,

  -- Aplicado sem tenant seria "mudei o acesso de alguém e não sei de quem".
  constraint stripe_eventos_aplicado_tem_tenant
    check (aplicado = 0 or tenant is not null)
);

create index idx_stripe_eventos_tenant on stripe_eventos (tenant, processado_em);


-- ---------------------------------------------------------------------------
-- ADMINS — os operadores da plataforma (ADR-0057).
--
-- ⛔ Sem NENHUMA coluna que ligue a `tenant_*.usuarios` (regra 19). O hash de
-- senha usa o mesmo esquema do titular (`scrypt`), e mesmo assim é outra
-- tabela, em outro schema: um operador não é um usuário de ninguém.
-- ---------------------------------------------------------------------------
create table admins (
  admin_id         bigint generated always as identity primary key,

  email            text not null unique
                   check (email = lower(email) and email like '%_@_%._%'),
  nome             text not null default '',

  senha_hash       text not null,
  senha_sal        text not null,
  senha_params     text not null,

  -- 0/1, e não `boolean`. Ver §2 (b): sai na resposta da API.
  ativo            smallint not null default 1 check (ativo in (0, 1)),

  falhas_seguidas  integer not null default 0 check (falhas_seguidas >= 0),
  bloqueado_ate    text,
  ultimo_acesso_em text,

  criado_em        text not null,
  atualizado_em    text not null
);


-- ---------------------------------------------------------------------------
-- ADMIN_SESSOES — a sessão do console de operação.
--
-- ⚠️ `token_hash`, nunca o token. Um vazamento desta tabela não vira sessão.
-- ---------------------------------------------------------------------------
create table admin_sessoes (
  sessao_id   bigint generated always as identity primary key,
  admin_id    bigint not null references admins (admin_id) on delete cascade,
  token_hash  text not null unique,
  criado_em   text not null,
  expira_em   text not null,
  revogada_em text,
  motivo      text,
  user_agent  text not null default '',
  ip          text not null default ''
);

create index idx_admin_sessoes_admin on admin_sessoes (admin_id, criado_em);


-- ---------------------------------------------------------------------------
-- ADMIN_AUDITORIA — append-only: o que um operador fez com a conta de quem.
--
-- ⛔ `admin_id` NÃO tem FK e é anulável de propósito: apagar um operador não
-- pode apagar o rastro do que ele fez. `admin_email` fica gravado na linha pela
-- mesma razão — a trilha tem de continuar legível depois que a conta sumiu.
--
-- ⛔ `antes`/`depois` são `text` com JSON dentro, não `jsonb`. Ver §2 (c).
-- ---------------------------------------------------------------------------
create table admin_auditoria (
  auditoria_id bigint generated always as identity primary key,
  timestamp    text not null,
  admin_id     bigint,
  admin_email  text not null,
  acao         text not null,
  alvo_tenant  text,
  antes        text,
  depois       text,
  contexto     text not null default ''
);

create index idx_admin_auditoria_quem on admin_auditoria (admin_id, timestamp);
create index idx_admin_auditoria_alvo on admin_auditoria (alvo_tenant, timestamp);


-- ---------------------------------------------------------------------------
-- ⛔ O TRIGGER DE TRUNCATE — a mina 2 da §0.4, aplicada à tabela append-only.
--
-- `before delete for each row` NÃO dispara em `TRUNCATE`. Uma trilha de
-- auditoria que se pode esvaziar com um comando não é trilha. A regra é
-- permanente: toda tabela append-only nova nasce com este trigger junto.
--
-- ⚠️ A função é criada SEM qualificação de schema, e por isso nasce dentro do
-- schema do assinante/registro corrente — é o mesmo `search_path` que aplica
-- este arquivo. Qualificar exigiria montar o nome por concatenação, que é
-- injeção de schema (regra 20).
-- ---------------------------------------------------------------------------
create or replace function trg_admin_auditoria_sem_truncate()
  returns trigger
  language plpgsql
as $funcao$
begin
  raise exception 'admin_auditoria é append-only: TRUNCATE não é permitido'
    using errcode = 'raise_exception';
end;
$funcao$;

create trigger trg_admin_auditoria_sem_truncate
  before truncate on admin_auditoria
  for each statement
  execute function trg_admin_auditoria_sem_truncate();


-- ---------------------------------------------------------------------------
-- _MIGRATIONS — o histórico, no mesmo formato do schema de assinante.
--
-- Mora DENTRO do schema, e não numa tabela global: cada schema tem a própria
-- versão, e é isso que permite `migrar:frota` iterar assinantes um a um.
-- ---------------------------------------------------------------------------
create table if not exists _migrations (
  nome        text primary key,
  numero      integer not null,
  checksum    text not null,
  aplicada_em text not null,
  duracao_ms  integer not null
);
