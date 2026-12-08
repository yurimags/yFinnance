create table atendimento_conversas (
  conversa_id bigint generated always as identity primary key,
  protocolo uuid not null unique,
  assinante_id bigint not null references _yf_assinantes(assinante_id) on delete cascade,
  usuario_id bigint not null,
  categoria text not null check (categoria in ('duvida','sugestao','problema','bug')),
  atualizada_em timestamptz not null
);

create table atendimento_mensagens (
  mensagem_id bigint generated always as identity primary key,
  conversa_id bigint not null,
  chave uuid not null,
  autor text not null check (autor in ('cliente','equipe')),
  texto text not null check (char_length(texto) between 1 and 3000),
  criada_em timestamptz not null,
  unique (conversa_id, chave)
);

select util.cifrar_tabela_v1(current_schema(), 'atendimento_conversas',
  array['conversa_id','protocolo','assinante_id','atualizada_em'], 'conversa_id');
alter table atendimento_mensagens add constraint atendimento_mensagens_conversa_fk
  foreign key (conversa_id) references _yf_atendimento_conversas(conversa_id) on delete cascade;
select util.cifrar_tabela_v1(current_schema(), 'atendimento_mensagens',
  array['mensagem_id','conversa_id','chave'], 'mensagem_id');
create index idx_atendimento_conversas_conta on _yf_atendimento_conversas
  (assinante_id, atualizada_em desc, conversa_id desc);
create index idx_atendimento_fila on _yf_atendimento_conversas (atualizada_em desc, conversa_id desc);
create index idx_atendimento_mensagens_conversa on _yf_atendimento_mensagens (conversa_id, mensagem_id desc);
select util.preparar_fks_restauracao_v1(current_schema());
select util.proteger_acesso(current_schema());
