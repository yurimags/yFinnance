create table atendimento_encerramentos (
  conversa_id bigint primary key references _yf_atendimento_conversas(conversa_id) on delete cascade,
  encerrada_em timestamptz not null,
  encerrada_por text not null check (encerrada_por in ('cliente','equipe')),
  nota smallint check (nota between 1 and 5),
  comentario text check (char_length(comentario) <= 1000),
  avaliada_em timestamptz,
  check ((nota is null) = (avaliada_em is null)),
  check (comentario is null or nota is not null)
);

select util.cifrar_tabela_v1(current_schema(), 'atendimento_encerramentos', array['conversa_id'], 'conversa_id');
select util.preparar_fks_restauracao_v1(current_schema());
select util.proteger_acesso(current_schema());
