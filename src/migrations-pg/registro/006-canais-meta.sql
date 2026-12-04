create table meta_vinculos (
  vinculo_id bigint generated always as identity primary key,
  assinante_id bigint not null references _yf_assinantes (assinante_id) on delete cascade,
  canal text not null check (canal in ('whatsapp', 'instagram')),
  usuario_id bigint not null,
  convite_hash text unique,
  expira_em timestamptz,
  chat_hash text unique,
  vinculado_em timestamptz,
  unique (assinante_id, canal)
);

select util.cifrar_tabela_v1(current_schema(), 'meta_vinculos',
  array['vinculo_id', 'assinante_id', 'canal', 'convite_hash', 'chat_hash'], 'vinculo_id');

-- Metadados técnicos. Nenhum payload, endereço de mídia ou ID da Meta.
create table meta_entregas (
  evento_hash text primary key,
  vinculo_id bigint not null references _yf_meta_vinculos (vinculo_id) on delete cascade,
  recebido_em timestamptz not null default now(),
  lease text not null,
  tentar_apos timestamptz not null,
  resposta text check (resposta in ('vinculo', 'previa', 'upload', 'previa_upload', 'silencio')),
  concluido boolean not null default false
);

create index meta_entregas_recebido_em on meta_entregas (recebido_em);

select util.preparar_fks_restauracao_v1(current_schema());
select util.proteger_acesso(current_schema());
