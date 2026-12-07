-- Triagem operacional, sem efeito sobre cobrança ou direito de acesso.
-- Sem FK ao assinante: a ocorrência pode chegar após sua exclusão ou não casar.
create table cobranca_riscos (
  risco_id bigint generated always as identity primary key,
  event_id text not null unique,
  tipo text not null check(tipo in ('charge.refunded','charge.dispute.created','radar.early_fraud_warning.created')),
  objeto_id text not null,
  charge_id text,
  customer_id text,
  subscription_id text,
  tenant text,
  associacao text not null,
  estado text not null default 'pendente' check(estado in ('pendente','revisada')),
  recebido_em text not null,
  revisado_em text,
  admin_id bigint,
  nota text not null default '',
  constraint cobranca_risco_revisao check(estado='pendente' or (revisado_em is not null and admin_id is not null and length(nota) between 10 and 500))
);
select util.cifrar_tabela_v1(current_schema(), 'cobranca_riscos',
  array['risco_id','event_id','tenant'], 'risco_id');
select util.proteger_acesso(current_schema());
