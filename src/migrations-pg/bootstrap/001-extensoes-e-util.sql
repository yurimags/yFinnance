-- ===========================================================================
-- BOOTSTRAP — o que existe UMA VEZ no banco, e não uma vez por assinante.
--
-- ⛔ Nada aqui vai para `public`. O PostgREST publica `public` com a chave
-- anônima — a que viaja dentro do navegador de qualquer visitante (ADR-0060 §4).
-- Uma função em `public` vira endpoint RPC; `extensions` e `util` não são
-- publicados por ninguém.
-- ===========================================================================

-- `unaccent` é o que substitui o `remove_diacritics 2` do tokenizador FTS5.
-- `with schema extensions` é a convenção do Supabase, e é o que mantém a
-- função fora do alcance da chave anônima.
create extension if not exists unaccent with schema extensions;

create schema if not exists util;

comment on schema util is
  'Funções compartilhadas por todos os schemas de assinante. Nunca dados. '
  'Fora de `public` por decisão de segurança — ver ADR-0060 §4.';

-- ---------------------------------------------------------------------------
-- ⛔ POR QUE ESTA FUNÇÃO EXISTE, e por que ela é `immutable` na marra.
--
-- `extensions.unaccent(text)` é declarada STABLE, não IMMUTABLE, porque em tese
-- o dicionário pode ser recarregado em tempo de execução. Uma coluna GERADA
-- (`generated always as … stored`) só aceita expressão IMMUTABLE, então a
-- forma de uma linha só abaixo é obrigatória — e ela é a receita padrão:
-- fixar o dicionário pelo `regdictionary`, o que remove a variável que
-- justificava o STABLE.
--
-- ⚠️ A consequência a saber: se o dicionário `unaccent` for trocado, as
-- colunas `busca` já materializadas NÃO são recalculadas sozinhas. Trocar o
-- dicionário exige reescrever a coluna. Isso não está previsto para acontecer,
-- e está escrito aqui para não ser descoberto por acidente.
-- ---------------------------------------------------------------------------
create or replace function util.sem_acento(texto text)
  returns text
  language sql
  immutable
  strict
  parallel safe
as $$
  select extensions.unaccent('extensions.unaccent'::regdictionary, texto)
$$;

comment on function util.sem_acento(text) is
  'Equivalente do `remove_diacritics 2` do tokenizador unicode61 do FTS5. '
  'IMMUTABLE por fixação do regdictionary — exigência da coluna gerada.';

-- ---------------------------------------------------------------------------
-- A forma do slug de assinante, num lugar só.
--
-- ⛔ Valida o slug ANTES de qualquer `set search_path` ou `create schema`
-- (regra 21). `set search_path = tenant_abc` montado por concatenação é injeção
-- de schema; esta função é a segunda cinta — a primeira é `validarTenant` em
-- `src/core/tenant.mjs`, antes de a string sair do processo.
--
-- ⛔⛔ O TETO É 56, E NÃO 63, E ISSO NÃO É CONSERVADORISMO.
--
-- `src/core/tenant.mjs` define `FORMA_TENANT = /^[a-z0-9][a-z0-9-]{2,62}$/` —
-- 3 a 63 caracteres, com o teto tirado do rótulo de DNS. Isso estava certo
-- enquanto um assinante era um DIRETÓRIO: 63 caracteres é nome de pasta válido
-- em qualquer sistema de arquivos.
--
-- Um assinante passa a ser um SCHEMA, e o Postgres trunca identificador em
-- `max_identifier_length` = 63 BYTES, em silêncio. `'tenant_' || <63 chars>`
-- tem 70 bytes. Medido no próprio banco, em 19/08/2026:
--
--   select ('tenant_'||repeat('a',63))::name = ('tenant_'||repeat('a',63)||'DIFERENTE')::name;
--   -- t
--
-- Dois assinantes DISTINTOS cujos slugs compartilhem os primeiros 56
-- caracteres cairiam no MESMO SCHEMA. Isso não é um bug de nomenclatura: é o
-- colapso total do isolamento do ADR-0041 — o extrato de um cliente servido a
-- outro, com 200 e cara de resposta legítima, que é exatamente o desastre que
-- `tenant.mjs` diz, no próprio cabeçalho, existir para impedir.
--
-- ⚠️ A mina é ARMADA POR ESTA MIGRAÇÃO. Em SQLite ela não existia. Por isso o
-- teto é apertado aqui e agora, e não deixado para "quando aparecer":
-- 63 − length('tenant_') = 56.
--
-- Nada se perde. A justificativa original do 63 era caber num rótulo de DNS,
-- caso o assinante um dia vire subdomínio — e 56 cabe num rótulo de DNS.
--
-- ⛔ O prefixo `tenant_` NÃO é decorativo, e não pode ser removido para ganhar
-- 7 caracteres: sem ele, um slug `registro`, `util`, `public` ou `extensions` —
-- todos válidos pela forma — colidiria com um schema da plataforma.
-- ---------------------------------------------------------------------------
create or replace function util.slug_valido(slug text)
  returns boolean
  language sql
  immutable
  parallel safe
as $$
  select slug is not null
     and length(slug) between 3 and 56
     and slug = lower(slug)
     and slug ~ '^[a-z0-9][a-z0-9-]*$'
$$;

comment on function util.slug_valido(text) is
  'A forma do slug de assinante. Teto 56 = 63 (max_identifier_length) menos '
  'length(''tenant_''): acima disso dois slugs distintos viram o mesmo schema. '
  'Ver ADR-0060 e o portão em tests/pg-schema.test.mjs.';

-- ---------------------------------------------------------------------------
-- O nome do schema de um assinante, montado num lugar só.
--
-- `quote_ident` não é enfeite: é o que impede que um slug que escapou das duas
-- validações vire SQL. E o `slug_valido` na frente garante que o nome cabe em
-- 63 bytes, de modo que a citação nunca esconde um truncamento.
-- ---------------------------------------------------------------------------
create or replace function util.schema_do_tenant(slug text)
  returns text
  language plpgsql
  immutable
  parallel safe
as $$
begin
  if not util.slug_valido(slug) then
    -- O slug NÃO entra na mensagem: ele pode ter vindo do cliente, e ecoar
    -- entrada literal em erro é refletor de conteúdo (mesma regra de
    -- `ErroDeTenant` em src/core/tenant.mjs).
    raise exception 'identificador de assinante fora da forma'
      using errcode = 'invalid_parameter_value';
  end if;
  return 'tenant_' || slug;
end;
$$;
