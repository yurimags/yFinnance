-- Protocolo de direitos de titular autenticado sob suspensão de segurança.
-- Não guarda texto livre, e-mail, token ou conteúdo financeiro.
create table solicitacoes_direitos (
  solicitacao_id bigint generated always as identity primary key,
  protocolo text not null unique,
  assinante_id bigint not null references _yf_assinantes(assinante_id) on delete cascade,
  usuario_id bigint not null,
  familia_hash text not null,
  tipo text not null check (tipo in ('exportar','excluir')),
  estado text not null default 'aberta' check (estado in ('aberta','autorizada','recusada','concluida')),
  suspensao_em text not null,
  criada_em text not null,
  resolvida_em text,
  admin_id bigint
);

select util.cifrar_tabela_v1(current_schema(), 'solicitacoes_direitos',
  array['solicitacao_id','protocolo','assinante_id'], 'solicitacao_id');
select util.preparar_fks_restauracao_v1(current_schema());
select util.proteger_acesso(current_schema());
