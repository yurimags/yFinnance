create table google_oauth_desktop (
  estado_hash text primary key references google_oauth_estados (estado_hash) on delete cascade,
  porta integer not null check (porta between 1024 and 65535),
  retorno text not null check (retorno ~ '^[A-Za-z0-9_-]{43}$'),
  desafio text not null check (desafio ~ '^[A-Za-z0-9_-]{43}$'),
  codigo_hash text unique check (codigo_hash ~ '^[A-Za-z0-9_-]{43}$'),
  assinante_id bigint references _yf_assinantes (assinante_id) on delete cascade,
  usuario_id bigint,
  sub_indice bytea,
  codigo_expira_em timestamptz,
  resgatado_em timestamptz,
  check (num_nonnulls(codigo_hash, assinante_id, usuario_id, sub_indice, codigo_expira_em) in (0, 5)),
  check (resgatado_em is null or codigo_hash is not null)
);

create index google_oauth_desktop_titular on google_oauth_desktop (assinante_id, usuario_id);

select util.preparar_fks_restauracao_v1(current_schema());
select util.proteger_acesso(current_schema());
