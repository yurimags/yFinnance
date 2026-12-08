create table confirmacoes_email_cadastro (
  id uuid primary key,
  email_indice bytea not null unique,
  email text not null,
  token_hash text unique,
  token_expira_em timestamptz,
  prova_hash text unique,
  prova_expira_em timestamptz,
  enviada_em timestamptz not null,
  janela_iniciada_em timestamptz not null,
  envios integer not null check (envios between 1 and 5),
  plano text not null,
  mercado text not null check (mercado in ('BR', 'US')),
  idioma text not null check (idioma in ('pt-BR', 'en-US')),
  stripe_cliente text,
  stripe_live boolean,
  checkout_id text,
  assinante_id bigint references _yf_assinantes(assinante_id) on delete cascade
);

create index confirmacoes_email_cadastro_expurgo
  on confirmacoes_email_cadastro (enviada_em) where assinante_id is null;

select util.cifrar_tabela_v1(current_schema(), 'confirmacoes_email_cadastro',
  array['id','email_indice','token_hash','prova_hash','enviada_em','assinante_id'], 'id');
select util.preparar_fks_restauracao_v1(current_schema());
select util.proteger_acesso(current_schema());
