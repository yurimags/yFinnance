-- Identidades e IDs Meta entram no registro somente como HMACs.
create table meta_whatsapp_aliases (
  chat_hash text primary key check (chat_hash ~ '^[0-9a-f]{64}$'),
  vinculo_id bigint not null unique references _yf_meta_vinculos (vinculo_id) on delete cascade,
  origem_hash text not null check (origem_hash ~ '^[0-9a-f]{64}$')
);

alter table meta_entregas drop constraint meta_entregas_resposta_check;
alter table meta_entregas
  add check (resposta in ('vinculo', 'previa', 'upload', 'previa_upload', 'silencio', 'confirmada', 'revisao')),
  add column previa_id bigint check (previa_id > 0),
  add column resposta_id_hash text check (resposta_id_hash ~ '^[0-9a-f]{64}$'),
  add column resposta_status text check (resposta_status in ('aceito', 'sent', 'delivered', 'read', 'failed', 'janela_encerrada')),
  add column resposta_codigo text check (resposta_codigo ~ '^[0-9]{1,12}$');

create unique index meta_entregas_resposta_id_hash on meta_entregas (resposta_id_hash)
  where resposta_id_hash is not null;

select util.preparar_fks_restauracao_v1(current_schema());
select util.proteger_acesso(current_schema());
