create table adesoes_cobranca (
  referencia uuid primary key,
  assinante_id bigint not null unique references _yf_assinantes(assinante_id) on delete cascade,
  preco_id text not null,
  checkout_id text unique,
  cliente_sandbox text not null,
  assinatura_sandbox text not null,
  criada_em timestamptz not null,
  concluida_em timestamptz
);

select util.cifrar_tabela_v1(current_schema(), 'adesoes_cobranca',
  array['referencia','assinante_id','checkout_id'], 'referencia');
select util.preparar_fks_restauracao_v1(current_schema());
select util.proteger_acesso(current_schema());
