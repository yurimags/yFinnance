create table telegram_vinculos (
  assinante_id bigint primary key references _yf_assinantes (assinante_id) on delete cascade,
  usuario_id bigint not null,
  geracao text not null,
  convite_hash text unique,
  expira_em text,
  chat_hash text unique,
  permite_ia boolean not null default false
);

select util.cifrar_tabela_v1(current_schema(), 'telegram_vinculos',
  array['assinante_id', 'convite_hash', 'chat_hash'], 'assinante_id');
select util.preparar_fks_restauracao_v1(current_schema());
select util.proteger_acesso(current_schema());
