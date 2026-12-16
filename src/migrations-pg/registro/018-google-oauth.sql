create table google_vinculos (
  assinante_id bigint not null references _yf_assinantes (assinante_id) on delete cascade,
  usuario_id bigint not null,
  sub_indice bytea not null unique,
  primary key (assinante_id, usuario_id)
);

create table google_oauth_estados (
  estado_hash text primary key,
  navegador_hash text not null,
  expira_em timestamptz not null,
  consumido_em timestamptz,
  invalidado_em timestamptz,
  assinante_id bigint references _yf_assinantes (assinante_id) on delete cascade,
  usuario_id bigint,
  familia uuid,
  senha_versao text,
  check (num_nonnulls(assinante_id, usuario_id, familia, senha_versao) in (0, 4))
);

create index google_oauth_estados_expurgo on google_oauth_estados (expira_em);
create index google_oauth_estados_assinante on google_oauth_estados (assinante_id, expira_em);

select util.preparar_fks_restauracao_v1(current_schema());
select util.proteger_acesso(current_schema());
