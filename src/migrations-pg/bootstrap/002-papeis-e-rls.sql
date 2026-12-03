-- Roles shared by the yFinnance schemas. The operator sets login credentials
-- separately. The existing owner remains responsible for fleet migrations.
do $roles$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'yf_runtime') then
    create role yf_runtime nologin noinherit nosuperuser nocreatedb nocreaterole nobypassrls;
  end if;
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'yf_provisionador') then
    create role yf_provisionador nologin noinherit nosuperuser nocreatedb nocreaterole nobypassrls;
  end if;
end
$roles$;

grant usage on schema util, extensions to yf_runtime, yf_provisionador;
do $grant$
begin
  execute pg_catalog.format('grant create on database %I to yf_provisionador', current_database());
  -- A manutenção também precisa restaurar schemas cujo proprietário é o
  -- provisionador. O papel que executa a aplicação não recebe essa associação.
  execute pg_catalog.format('grant yf_provisionador to %I with inherit true, set true', current_user);
end
$grant$;

revoke execute on function util.criar_schema_de_tenant(text) from public, yf_runtime;
alter function util.dropar_schema_de_tenant(text) security definer;
alter function util.dropar_schema_de_tenant(text) set search_path = pg_catalog;
revoke execute on function util.dropar_schema_de_tenant(text) from public, yf_runtime;
grant execute on function util.criar_schema_de_tenant(text), util.dropar_schema_de_tenant(text)
  to yf_provisionador;

create or replace function util.proteger_acesso(alvo text)
returns void
language plpgsql
set search_path = pg_catalog
as $funcao$
declare
  objeto record;
  tabela text;
  escopo text;
begin
  if alvo <> 'registro' and alvo !~ '^tenant_[a-z0-9][a-z0-9-]{2,55}$' then
    raise exception 'schema fora do escopo do yFinnance' using errcode = '22023';
  end if;
  if not exists (select 1 from pg_namespace where nspname = alvo) then
    raise exception 'schema da aplicação inexistente' using errcode = '3F000';
  end if;

  execute format('revoke all on schema %I from public, yf_runtime', alvo);
  execute format('grant usage on schema %I to yf_runtime', alvo);
  escopo := format('(select nullif(current_setting(''yf.escopo'', true), '''')) = %L', alvo);

  for objeto in
    select c.relname, c.relkind
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = alvo and c.relkind in ('r', 'p', 'v', 'S')
     order by c.relname
  loop
    tabela := format('%I.%I', alvo, objeto.relname);
    if objeto.relkind = 'S' then
      execute 'revoke all on sequence ' || tabela || ' from public, yf_runtime';
      execute 'grant usage on sequence ' || tabela || ' to yf_runtime';
    else
      execute 'revoke all on ' || tabela || ' from public, yf_runtime';
      if objeto.relkind = 'v' then
        execute 'alter view ' || tabela || ' set (security_invoker = true)';
      else
        execute 'alter table ' || tabela || ' enable row level security';
        execute 'alter table ' || tabela || ' force row level security';
        execute 'drop policy if exists yf_escopo on ' || tabela;
        execute 'create policy yf_escopo on ' || tabela
             || ' as restrictive for all to yf_runtime, yf_provisionador using (' || escopo
             || ') with check (' || escopo || ')';
        execute 'drop policy if exists yf_operacoes on ' || tabela;
        execute 'create policy yf_operacoes on ' || tabela
             || ' for all to yf_runtime, yf_provisionador using (true) with check (true)';
      end if;

      if objeto.relname in ('audit_log', 'admin_auditoria', '_yf_audit_log', '_yf_admin_auditoria') then
        execute 'grant select, insert on ' || tabela || ' to yf_runtime';
      elsif objeto.relname = '_migrations' or (objeto.relkind = 'v' and objeto.relname like 'v\_%') then
        execute 'grant select on ' || tabela || ' to yf_runtime';
      else
        execute 'grant select, insert, update, delete on ' || tabela || ' to yf_runtime';
      end if;
    end if;
  end loop;
end
$funcao$;

revoke all on function util.proteger_acesso(text) from public, yf_runtime;
grant execute on function util.proteger_acesso(text) to yf_provisionador;

