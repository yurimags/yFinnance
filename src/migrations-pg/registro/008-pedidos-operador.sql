-- O pedido é do operador autor. A resposta inclui a senha inicial e fica
-- cifrada; só o replay da mesma intenção pelo mesmo autor pode recuperá-la.
-- Sem expiração automática: uma resposta perdida não autoriza criar de novo.
create table pedidos_operador (
  chave text primary key,
  admin_id bigint not null,
  operacao text not null check (operacao = 'criar_operador'),
  impressao text not null,
  resposta jsonb
);

select util.cifrar_tabela_v1(current_schema(), 'pedidos_operador', array['chave','admin_id'], 'chave');
select util.proteger_acesso(current_schema());
