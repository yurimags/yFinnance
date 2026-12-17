alter table google_oauth_estados
  add column cadastro_plano text,
  add column cadastro_mercado text check (cadastro_mercado in ('BR', 'US')),
  add column cadastro_idioma text check (cadastro_idioma in ('pt-BR', 'en-US')),
  add constraint google_oauth_estados_cadastro_coerente check (
    num_nonnulls(cadastro_plano, cadastro_mercado, cadastro_idioma) in (0, 3)
    and (cadastro_plano is null or assinante_id is null)
  );

create table google_cadastros (
  confirmacao_id uuid primary key references _yf_confirmacoes_email_cadastro(id) on delete cascade,
  sub_indice bytea not null unique,
  concluido_em timestamptz
);

select util.preparar_fks_restauracao_v1(current_schema());
select util.proteger_acesso(current_schema());
