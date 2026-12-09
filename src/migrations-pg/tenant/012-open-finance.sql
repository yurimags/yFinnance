-- Instala uma área separada do livro financeiro de cada assinante.
create table open_finance_conexoes (
  id uuid primary key,
  usuario_id bigint not null references _yf_usuarios (usuario_id) on delete cascade deferrable initially immediate,
  instituicao_id text not null,
  instituicao_nome text not null,
  provedor text not null check (provedor = 'ficticio'),
  item_externo_id text,
  consentimento_externo_id text,
  finalidade text not null,
  escopo text[] not null,
  termo_versao text not null,
  consentimento_status text not null default 'pendente'
    check (consentimento_status in ('pendente', 'ativo', 'revogacao_pendente', 'revogado', 'expirado')),
  solicitado_em timestamptz not null,
  consentido_em timestamptz,
  expira_em timestamptz,
  revogacao_solicitada_em timestamptz,
  revogado_em timestamptz,
  sincronizacao_status text not null default 'nunca'
    check (sincronizacao_status in ('nunca', 'em_andamento', 'concluida', 'falhou')),
  sincronizacao_tentativa uuid,
  sincronizacao_iniciada_em timestamptz,
  ultima_sincronizacao_em timestamptz,
  sincronizacao_erro text
);

create index open_finance_conexoes_usuario on open_finance_conexoes (usuario_id, solicitado_em desc, id);

-- Chave de igualdade opaca por conexão e envelope autenticado para o extrato.
create table open_finance_transacoes (
  id bigint generated always as identity primary key,
  conexao_id uuid not null references open_finance_conexoes (id) on delete cascade deferrable initially immediate,
  chave_externa bytea not null check (octet_length(chave_externa) = 32),
  conteudo bytea not null,
  unique (conexao_id, chave_externa)
);

create index open_finance_transacoes_extrato on open_finance_transacoes (conexao_id, id desc);

select util.proteger_acesso(current_schema());
