-- Execução única, pelo proprietário, dentro de BEGIN com SET LOCAL
-- yf.diario_ambiente = 'hml' ou 'prd'. O operador deve validar o destino antes.
-- A origem e o cursor são incluídos no mesmo snapshot que o registro.
set local lock_timeout = '5s';
lock table registro._yf_assinantes in share row exclusive mode;

create table registro.diario_estado (
  unico boolean primary key default true check (unico),
  ambiente text not null check (ambiente in ('hml','prd')),
  origem uuid not null default pg_catalog.gen_random_uuid(),
  inicio timestamptz not null default clock_timestamp(),
  cursor_atual bigint not null default 0 check (cursor_atual >= 0)
);
create table registro.diario_identidades (
  assinante_id bigint primary key,
  identidade uuid not null unique default pg_catalog.gen_random_uuid()
);
create table registro.diario_exclusoes (
  posicao bigint primary key check (posicao > 0),
  identidade uuid not null unique,
  registrado_em timestamptz not null default clock_timestamp()
);

-- Uma política restritiva independente sobrevive às reaplicações de
-- util.proteger_acesso(). Não confiar apenas no REVOKE de hoje.
do $seguranca$
declare
  tabela text;
  papel text;
begin
  foreach tabela in array array['diario_estado','diario_identidades','diario_exclusoes'] loop
    execute format('revoke all on registro.%I from public', tabela);
    for papel in select distinct pg_get_userbyid(acl.grantee)
        from pg_class c, lateral aclexplode(c.relacl) acl
        where c.relnamespace = 'registro'::regnamespace and c.relname = tabela
          and acl.grantee not in (0,c.relowner)
    loop
      execute format('revoke all on registro.%I from %I', tabela, papel);
    end loop;
    execute format('alter table registro.%I enable row level security', tabela);
    execute format('alter table registro.%I force row level security', tabela);
    execute format('create policy diario_proprietario on registro.%I for all to %I using (true) with check (true)', tabela,current_user);
    execute format('create policy diario_guardar on registro.%I as restrictive for all to public using (current_user = %L) with check (current_user = %L)',tabela,current_user,current_user);
  end loop;
  if not (select rolsuper or rolbypassrls from pg_roles where rolname=current_user) then
    raise exception 'operador sem leitura integral';
  end if;
end
$seguranca$;

insert into registro.diario_estado (ambiente) values (current_setting('yf.diario_ambiente'));
insert into registro.diario_identidades (assinante_id) select assinante_id from registro._yf_assinantes;

create function registro.diario_capturar() returns trigger
language plpgsql security definer set search_path = pg_catalog as $captura$
declare
  identificador uuid;
  numero bigint;
begin
  if tg_relid <> 'registro._yf_assinantes'::regclass then raise exception 'origem incorreta'; end if;
  if tg_op = 'INSERT' then
    insert into registro.diario_identidades(assinante_id) values (new.assinante_id);
  elsif tg_op = 'UPDATE' then
    if new.assinante_id is distinct from old.assinante_id then raise exception 'identidade imutável'; end if;
  elsif tg_op = 'DELETE' then
    delete from registro.diario_identidades where assinante_id = old.assinante_id
      returning identidade into strict identificador;
    -- A linha única serializa as transações. Um rollback devolve o cursor.
    update registro.diario_estado set cursor_atual = cursor_atual+1
      returning cursor_atual into strict numero;
    insert into registro.diario_exclusoes(posicao,identidade) values (numero,identificador);
  else
    raise exception 'truncamento fora do diario';
  end if;
  return null;
end
$captura$;
revoke all on function registro.diario_capturar() from public;
create trigger diario_ciclo after insert or delete or update of assinante_id on registro._yf_assinantes
  for each row execute function registro.diario_capturar();
create trigger diario_sem_truncate before truncate on registro._yf_assinantes
  for each statement execute function registro.diario_capturar();
alter table registro._yf_assinantes enable always trigger diario_ciclo;
alter table registro._yf_assinantes enable always trigger diario_sem_truncate;
