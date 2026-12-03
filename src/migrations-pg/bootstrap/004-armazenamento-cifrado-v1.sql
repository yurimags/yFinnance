-- V1 keeps identifiers, relations and credentials already hashed in the backing
-- table. The original, typed SQL contract is a security-invoker view. Sensitive
-- uniqueness uses keyed equality indexes, never plaintext or an order index.
create or replace function util.cifrar_tabela_v1(
  alvo text, tabela text, claras text[], chave_logica text, iguais jsonb default '{}'::jsonb
)
returns void
language plpgsql
set search_path = pg_catalog
as $funcao$
declare
  base text := '_yf_' || tabela;
  tipo_dados text := '_yf_dados_' || tabela;
  gravar text := '_yf_gravar_' || tabela;
  orig regclass := to_regclass(format('%I.%I', alvo, tabela));
  fs_base text := format('%I.%I', alvo, base);
  fs_view text := format('%I.%I', alvo, tabela);
  fs_tipo text := format('%I.%I', alvo, tipo_dados);
  fs_gravar text := format('%I.%I', alvo, gravar);
  chave_fisica text := case when chave_logica = any(claras) then chave_logica else '_yf_chave' end;
  coluna record;
  regra record;
  igual record;
  contador integer := 0;
  protegido boolean;
  nomes_excluidos text[] := claras;
  definicao_tipo text[] := '{}';
  selecao text[] := '{}';
  coluna_insercao text[] := '{}';
  valor_insercao text[] := '{}';
  atribuicao text[] := '{}';
  atribuicao_legado text[] := '{}';
  descartar text[] := '{}';
  defaults text[] := '{}';
  validacoes text := '';
  busca text := '';
  contexto_chave text;
  chave_nova text;
  chave_anterior text;
  contexto text;
  payload text;
  sql_gravar text;
  marca_antes text;
  marca_depois text;
  sql_marca constant text := $marca$
    select count(*)::text || ':' || coalesce(md5(string_agg(h, '' order by h)), '')
      from (select md5(to_jsonb(dados)::text) h from %s dados) h
  $marca$;
begin
  if orig is null then
    raise exception 'tabela esperada não encontrada: %', tabela;
  end if;
  if not exists (
    select 1 from pg_attribute where attrelid = orig and attname = chave_logica and not attisdropped
  ) then
    raise exception 'chave esperada não encontrada: %', tabela;
  end if;

  execute format('lock table %s in access exclusive mode', fs_view);
  execute format(sql_marca, fs_view) into marca_antes;

  if chave_fisica = '_yf_chave' then
    contexto_chave := format('jsonb_build_array(%L, %L, %L)', alvo, tabela, 'pk');
    chave_nova := format('util.indice_cifrado(to_jsonb(new.%I), %s)', chave_logica, contexto_chave);
    chave_anterior := format('util.indice_cifrado(to_jsonb(old.%I), %s)', chave_logica, contexto_chave);
    execute format('alter table %s add column _yf_chave bytea', fs_view);
    atribuicao_legado := array_append(atribuicao_legado,
      format('_yf_chave = util.indice_cifrado(to_jsonb(dados.%I), %s)', chave_logica, contexto_chave));
    coluna_insercao := array_append(coluna_insercao, '_yf_chave');
    valor_insercao := array_append(valor_insercao, chave_nova);
    atribuicao := array_append(atribuicao, format('_yf_chave = %s', chave_nova));
  else
    chave_nova := format('new.%I', chave_logica);
    chave_anterior := format('old.%I', chave_logica);
  end if;

  for coluna in
    select a.attname, format_type(a.atttypid, a.atttypmod) as tipo, a.attnotnull,
           a.attidentity, a.attgenerated, pg_get_expr(d.adbin, d.adrelid) as expressao
      from pg_attribute a left join pg_attrdef d on a.attrelid = d.adrelid and a.attnum = d.adnum
     where a.attrelid = orig and a.attnum > 0 and not a.attisdropped and a.attname <> '_yf_chave'
     order by a.attnum
  loop
    protegido := not (coluna.attname = any(claras));
    if coluna.attgenerated <> '' then
      if tabela <> 'transacoes' or coluna.attname <> 'busca' then
        raise exception 'coluna gerada sem projeção definida: %.%', tabela, coluna.attname;
      end if;
      busca := coluna.expressao;
      nomes_excluidos := array_append(nomes_excluidos, coluna.attname);
      selecao := array_append(selecao, '(' || busca || ') as busca');
      descartar := array_prepend('drop column busca', descartar);
    else
      if coluna.attidentity <> '' then
        defaults := array_append(defaults, format('alter view %s alter column %I set default nextval(%L::regclass)',
          fs_view, coluna.attname, pg_get_serial_sequence(fs_view, coluna.attname)));
      elsif coluna.expressao is not null then
        defaults := array_append(defaults, format('alter view %s alter column %I set default %s',
          fs_view, coluna.attname, coluna.expressao));
      end if;
      if protegido then
        definicao_tipo := array_append(definicao_tipo, format('%I %s', coluna.attname, coluna.tipo));
        selecao := array_append(selecao, format('aberto.%I', coluna.attname));
        descartar := array_append(descartar, format('drop column %I', coluna.attname));
        if coluna.attnotnull then
          validacoes := validacoes || format(
            'if new.%I is null then raise exception %L using errcode = ''23502'', column = %L; end if;',
            coluna.attname, 'campo obrigatório ausente', coluna.attname);
        end if;
      else
        selecao := array_append(selecao, format('fisico.%I', coluna.attname));
        coluna_insercao := array_append(coluna_insercao, format('%I', coluna.attname));
        valor_insercao := array_append(valor_insercao, format('new.%I', coluna.attname));
        if coluna.attname <> chave_logica then
          atribuicao := array_append(atribuicao, format('%I = new.%I', coluna.attname, coluna.attname));
        end if;
      end if;
    end if;
  end loop;

  for regra in
    select c.conname, pg_get_expr(c.conbin, c.conrelid) as expressao
      from pg_constraint c
     where c.conrelid = orig and c.contype = 'c'
  loop
    validacoes := validacoes || format(
      'if (select (%s) is false from (select (new).*) as campos) then '
      || 'raise exception %L using errcode = ''23514'', constraint = %L; end if;',
      regra.expressao, 'violates check constraint ' || regra.conname, regra.conname);
  end loop;

  -- The configured expressions reference the original typed columns in
  -- deterministic order. A SQL null uses PostgreSQL's normal unique semantics.
  for igual in select key, value from jsonb_each_text(iguais)
  loop
    contador := contador + 1;
    contexto := format('jsonb_build_array(%L, %L, %L)', alvo, tabela, igual.key);
    payload := format(
      'case when exists (select 1 from jsonb_array_elements(valores) e where e = ''null''::jsonb) '
      || 'then null else util.indice_cifrado(valores, %s) end', contexto);
    execute format('alter table %s add column %I bytea', fs_view, '_yf_igual_' || contador);
    coluna_insercao := array_append(coluna_insercao, format('%I', '_yf_igual_' || contador));
    valor_insercao := array_append(valor_insercao,
      format('(select %s from (select (%s) as valores from (select (new).*) as campos) as indice)', payload, igual.value));
    atribuicao := array_append(atribuicao, format('%I = %s', '_yf_igual_' || contador, valor_insercao[cardinality(valor_insercao)]));
    atribuicao_legado := array_append(atribuicao_legado, format('%I = (select %s from (select (%s) as valores) as indice)',
      '_yf_igual_' || contador, payload, igual.value));
    nomes_excluidos := array_append(nomes_excluidos, '_yf_igual_' || contador);
  end loop;

  execute format('alter table %s add column _yf_conteudo bytea', fs_view);
  nomes_excluidos := nomes_excluidos || array['_yf_conteudo','_yf_chave'];
  contexto := format('jsonb_build_array(%L, %L, %s)', alvo, tabela, chave_nova);
  payload := format('util.cifrar_dados(to_jsonb(new) - %L::text[], %s)', nomes_excluidos, contexto);
  coluna_insercao := array_append(coluna_insercao, '_yf_conteudo');
  valor_insercao := array_append(valor_insercao, payload);
  atribuicao := array_append(atribuicao, '_yf_conteudo = ' || payload);
  contexto := format('jsonb_build_array(%L, %L, %s)', alvo, tabela,
    case when chave_fisica = chave_logica then format('dados.%I', chave_logica)
         else format('util.indice_cifrado(to_jsonb(dados.%I), %s)', chave_logica, contexto_chave) end);
  atribuicao_legado := array_append(atribuicao_legado,
    format('_yf_conteudo = util.cifrar_dados(to_jsonb(dados) - %L::text[], %s)', nomes_excluidos, contexto));

  if tabela = 'audit_log' then
    execute format('alter table %s disable trigger trg_audit_sem_update', fs_view);
  end if;
  if tabela = 'transacoes' then
    execute format('drop trigger trg_transacoes_descricao_original_imutavel on %s', fs_view);
  end if;
  execute format('update %s as dados set %s', fs_view, array_to_string(atribuicao_legado, ', '));
  if tabela = 'audit_log' then
    execute format('alter table %s enable trigger trg_audit_sem_update', fs_view);
  end if;

  execute format('alter table %s %s, alter column _yf_conteudo set not null', fs_view, array_to_string(descartar, ', '));
  execute format('alter table %s rename to %I', fs_view, base);
  if chave_fisica = '_yf_chave' then
    execute format('alter table %s add constraint %I primary key (_yf_chave)', fs_base, tabela || '_pkey');
  end if;
  contador := 0;
  for igual in select key from jsonb_each_text(iguais)
  loop
    contador := contador + 1;
    execute format('create unique index %I on %s (%I)', igual.key, fs_base, '_yf_igual_' || contador);
  end loop;

  execute format('create type %s as (%s)', fs_tipo, array_to_string(definicao_tipo, ', '));
  contexto := format('jsonb_build_array(%L, %L, fisico.%I)', alvo, tabela, chave_fisica);
  execute format('create view %s with (security_invoker = true) as select %s from %s fisico '
    || 'cross join lateral jsonb_populate_record(null::%s, util.decifrar_dados(fisico._yf_conteudo, %s)) aberto',
    fs_view, array_to_string(selecao, ', '), fs_base, fs_tipo, contexto);

  foreach payload in array defaults loop
    execute payload;
  end loop;

  if tabela = 'transacoes' then
    validacoes := validacoes || $transacoes$
      if tg_op = 'UPDATE' and new.descricao_original is distinct from old.descricao_original then
        raise exception 'descricao_original e imutavel';
      end if;
    $transacoes$;
    validacoes := validacoes || format('select %s into new.busca from (select (new).*) as campos;', busca);
  end if;

  sql_gravar := format($gravar$
    create function %s() returns trigger
    language plpgsql set search_path = pg_catalog as $corpo$
    begin
      if tg_op = 'DELETE' then
        delete from %s where %I = %s;
        if found then return old; end if;
        return null;
      end if;

      %s
      if tg_op = 'INSERT' then
        insert into %s (%s) overriding system value values (%s);
      else
        if %s is distinct from %s then
          raise exception 'a chave da linha é imutável' using errcode = '23514';
        end if;
        update %s set %s where %I = %s;
        if not found then return null; end if;
      end if;
      return new;
    end
    $corpo$
  $gravar$, fs_gravar, fs_base, chave_fisica, chave_anterior, validacoes,
    fs_base, array_to_string(coluna_insercao, ', '), array_to_string(valor_insercao, ', '),
    chave_nova, chave_anterior, fs_base, array_to_string(atribuicao, ', '), chave_fisica, chave_anterior);
  execute sql_gravar;
  execute format('revoke all on function %s() from public', fs_gravar);
  execute format('create trigger yf_gravar instead of insert or update or delete on %s '
    || 'for each row execute function %s()', fs_view, fs_gravar);

  execute format(sql_marca, fs_view) into marca_depois;
  if marca_antes is distinct from marca_depois then
    raise exception 'conferência dos dados da tabela falhou: %', tabela;
  end if;
end
$funcao$;

revoke all on function util.cifrar_tabela_v1(text,text,text[],text,jsonb) from public, yf_runtime;
grant execute on function util.cifrar_tabela_v1(text,text,text[],text,jsonb) to yf_provisionador;

-- Constraint checks remain immediate in ordinary transactions. The restore
-- command defers them until every table in the backup has been replaced.
create or replace function util.preparar_fks_restauracao_v1(alvo text)
returns void
language plpgsql
set search_path = pg_catalog
as $funcao$
declare
  fk record;
  relacao text;
  definicao text;
begin
  for fk in
    select c.conname, t.relname, pg_get_constraintdef(c.oid) as ddl
      from pg_constraint c join pg_class t on t.oid = c.conrelid
           join pg_namespace n on n.oid = t.relnamespace
     where c.contype = 'f' and n.nspname = alvo
  loop
    relacao := format('%I.%I', alvo, fk.relname);
    definicao := replace(fk.ddl, 'ON DELETE RESTRICT', 'ON DELETE NO ACTION');
    execute format('alter table %s drop constraint %I, add constraint %I %s deferrable initially immediate',
      relacao, fk.conname, fk.conname, definicao);
  end loop;
end
$funcao$;
revoke all on function util.preparar_fks_restauracao_v1(text) from public, yf_runtime;
grant execute on function util.preparar_fks_restauracao_v1(text) to yf_provisionador;
