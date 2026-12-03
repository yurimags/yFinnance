-- As chaves chegam por parâmetros vinculados e vivem somente na transação.
-- Cifrar com AES-256-CBC + HMAC-SHA256 (encrypt-then-MAC), com subchaves
-- independentes. O MAC é validado antes de tentar decifrar o conteúdo.
do $verificar$
begin
  if not exists (
    select 1 from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid = e.extnamespace
    where e.extname = 'pgcrypto' and n.nspname = 'extensions'
  ) then
    create extension if not exists pgcrypto with schema extensions;
  end if;
  if pg_catalog.to_regprocedure('extensions.hmac(bytea,bytea,text)') is null then
    raise exception 'pgcrypto precisa estar no schema extensions';
  end if;
end
$verificar$;

create or replace function util.chave_de_dados(versao integer)
returns bytea
language plpgsql stable parallel safe
set search_path = pg_catalog
as $funcao$
declare
  chave text;
begin
  chave := nullif(current_setting('yf.chaves_dados', true), '')::jsonb ->> versao::text;
  if chave is null or chave !~ '^[0-9a-f]{64}$' then
    raise exception 'versão de chave de dados indisponível' using errcode = '55000';
  end if;
  return decode(chave, 'hex');
end
$funcao$;

create or replace function util.cifrar_dados(valor jsonb, contexto jsonb)
returns bytea
language plpgsql volatile strict
set search_path = pg_catalog
as $funcao$
declare
  versao integer := nullif(current_setting('yf.versao_chave_dados', true), '')::integer;
  chave bytea := util.chave_de_dados(versao);
  chave_cifra bytea := extensions.hmac(convert_to('yfinnance:dados:cifra:1', 'UTF8'), chave, 'sha256');
  chave_mac bytea := extensions.hmac(convert_to('yfinnance:dados:mac:1', 'UTF8'), chave, 'sha256');
  iv bytea := extensions.gen_random_bytes(16);
  aad bytea := convert_to(contexto::text, 'UTF8');
  corpo bytea;
begin
  corpo := int4send(versao) || iv ||
    extensions.encrypt_iv(convert_to(valor::text, 'UTF8'), chave_cifra, iv, 'aes-cbc/pad:pkcs');
  return corpo || extensions.hmac(int4send(octet_length(aad)) || aad || corpo, chave_mac, 'sha256');
end
$funcao$;

create or replace function util.decifrar_dados(selo bytea, contexto jsonb)
returns jsonb
language plpgsql stable parallel safe strict
set search_path = pg_catalog
as $funcao$
declare
  tamanho integer := octet_length(selo);
  versao integer;
  chave bytea;
  chave_mac bytea;
  mac_esperado bytea;
  mac_gravado bytea;
  aad bytea := convert_to(contexto::text, 'UTF8');
begin
  if tamanho < 68 or (tamanho - 52) % 16 <> 0 or get_byte(selo, 0) <> 0 then
    raise exception 'envelope de dados inválido' using errcode = '22000';
  end if;
  versao := (get_byte(selo, 1) << 16) | (get_byte(selo, 2) << 8) | get_byte(selo, 3);
  chave := util.chave_de_dados(versao);
  chave_mac := extensions.hmac(convert_to('yfinnance:dados:mac:1', 'UTF8'), chave, 'sha256');
  mac_gravado := substring(selo from tamanho - 31);
  mac_esperado := extensions.hmac(
    int4send(octet_length(aad)) || aad || substring(selo from 1 for tamanho - 32), chave_mac, 'sha256');
  -- Double HMAC keeps tag comparison independent of the prefix supplied.
  if extensions.hmac(mac_gravado, chave_mac, 'sha256')
        <> extensions.hmac(mac_esperado, chave_mac, 'sha256') then
    raise exception 'autenticação do envelope de dados falhou' using errcode = '22000';
  end if;
  return convert_from(extensions.decrypt_iv(
    substring(selo from 21 for tamanho - 52),
    extensions.hmac(convert_to('yfinnance:dados:cifra:1', 'UTF8'), chave, 'sha256'),
    substring(selo from 5 for 16), 'aes-cbc/pad:pkcs'), 'UTF8')::jsonb;
end
$funcao$;

create or replace function util.indice_cifrado(valor jsonb, contexto jsonb)
returns bytea
language plpgsql stable parallel safe strict
set search_path = pg_catalog
as $funcao$
declare
  chave text := nullif(current_setting('yf.chave_indices', true), '');
begin
  if chave is null or chave !~ '^[0-9a-f]{64}$' then
    raise exception 'chave de índices indisponível' using errcode = '55000';
  end if;
  return extensions.hmac(convert_to(jsonb_build_array(contexto, valor)::text, 'UTF8'), decode(chave, 'hex'), 'sha256');
end
$funcao$;

revoke all on function util.chave_de_dados(integer), util.cifrar_dados(jsonb,jsonb),
  util.decifrar_dados(bytea,jsonb), util.indice_cifrado(jsonb,jsonb) from public;
grant execute on function util.chave_de_dados(integer), util.cifrar_dados(jsonb,jsonb),
  util.decifrar_dados(bytea,jsonb), util.indice_cifrado(jsonb,jsonb) to yf_runtime, yf_provisionador;
