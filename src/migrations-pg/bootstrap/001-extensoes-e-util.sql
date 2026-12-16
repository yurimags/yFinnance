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
create schema if not exists extensions;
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

-- ---------------------------------------------------------------------------
-- ⛔ CRIAR E APAGAR O SCHEMA DE UM ASSINANTE — por que isto é função de BANCO
-- e não string montada em JS.
--
-- O Postgres não aceita parâmetro (`$1`) onde vai um IDENTIFICADOR. Isso é
-- limitação do protocolo, e a saída errada — a que quase todo projeto toma — é
-- montar `create schema tenant_${slug}` em JS. Aí o slug é a única coisa entre
-- um cliente e um `create schema`, e a validação vira disciplina de quem
-- escreveu aquela linha.
--
-- ⛔ E `DO $$ … $$` NÃO RESOLVE: um bloco anônimo não recebe parâmetro nenhum.
-- Medido em 20/08/2026 — `bind message supplies 1 parameters, but prepared
-- statement "" requires 0`. A tentativa de usar um bloco anônimo com `$1` foi
-- feita e falhou; está escrito aqui para que ninguém a refaça.
--
-- Uma FUNÇÃO recebe parâmetro. O nome chega validado por `slug_valido`, citado
-- por `%I`, e o `execute` acontece dentro do banco. É a terceira cinta; as
-- outras duas são `FORMA_TENANT` em `src/core/tenant.mjs` e `validarSchema` em
-- `src/core/banco.mjs`.
-- ---------------------------------------------------------------------------
create or replace function util.criar_schema_de_tenant(slug text)
  returns text
  language plpgsql
as $$
declare alvo text;
begin
  -- Levanta sozinha se o slug estiver fora da forma, e sem ecoar o slug.
  alvo := util.schema_do_tenant(slug);

  -- ⛔ Recusa se já existir. Um schema que já existe é o banco de alguém, e o
  -- custo de errar aqui é destruir dado de cliente pagante. `if not exists`
  -- seria a escolha cômoda e a errada: ela devolveria "criado" para um schema
  -- que já tinha dono.
  if exists (select 1 from pg_namespace where nspname = alvo) then
    raise exception 'schema de assinante já existe'
      using errcode = 'duplicate_schema';
  end if;

  execute format('create schema %I', alvo);
  return alvo;
end;
$$;

comment on function util.criar_schema_de_tenant(text) is
  'Cria tenant_<slug>. Recusa slug fora da forma e schema já existente.';

-- ---------------------------------------------------------------------------
-- ⛔ A QUINTA OPERAÇÃO QUE DESTRÓI DADO DE CLIENTE SEM VOLTA (regra 6).
--
-- `cascade` apaga o financeiro inteiro de uma pessoa. Não há desfazer, não há
-- lixeira, e o `pg_dump` que existir foi feito ANTES — nunca aqui.
--
-- ⚠️ Ela NÃO tem modo seco, de propósito. O modo seco é de quem chama
-- (`descreverExclusao`, `varrerRetencao`), que é quem sabe se a retenção
-- venceu. Uma função que apaga e também finge apagar é uma função em que um
-- `if` errado vira perda de dado.
--
-- ⛔ E ela recusa QUALQUER nome que não passe por `schema_do_tenant`: `public`,
-- `util`, `extensions` e `registro` não são slugs válidos, e por isso não têm
-- como chegar aqui.
-- ---------------------------------------------------------------------------
create or replace function util.dropar_schema_de_tenant(slug text)
  returns text
  language plpgsql
as $$
declare alvo text;
begin
  alvo := util.schema_do_tenant(slug);
  execute format('drop schema if exists %I cascade', alvo);
  return alvo;
end;
$$;

comment on function util.dropar_schema_de_tenant(text) is
  '⛔ DESTRUTIVA. Apaga tenant_<slug> e tudo dentro. Sem volta, sem modo seco.';
