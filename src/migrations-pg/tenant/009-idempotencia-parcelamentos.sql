-- Reivindicação e resposta pertencem à mesma transação do efeito. Sem expiração:
-- apagar a compra não autoriza uma tentativa atrasada a recriá-la.
create table pedidos_parcelamento (
  chave text primary key,
  impressao text not null,
  resposta jsonb
);

select util.cifrar_tabela_v1(current_schema(), 'pedidos_parcelamento', array['chave'], 'chave');
select util.proteger_acesso(current_schema());
