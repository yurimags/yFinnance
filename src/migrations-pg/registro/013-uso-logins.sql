-- Somente metadados de acesso. O registro não recebe dados do livro financeiro.
create table uso_logins (
  login_id bigint generated always as identity primary key,
  assinante_id bigint not null references _yf_assinantes (assinante_id) on delete cascade,
  ocorrido_em timestamptz not null default clock_timestamp()
);

create index idx_uso_logins_recentes on uso_logins (ocorrido_em desc, login_id desc);
create index idx_uso_logins_assinante on uso_logins (assinante_id, ocorrido_em desc, login_id desc);

select util.preparar_fks_restauracao_v1(current_schema());
select util.proteger_acesso(current_schema());
