-- Uma conversa por canal, chat e geração do vínculo na conta.
-- O estado guarda o consentimento e o recorte da última consulta, com expiração de uso.
create table chat_financeiro_contextos (
  vinculo text primary key check (vinculo ~ '^[a-f0-9]{64}$'),
  estado jsonb not null check (jsonb_typeof(estado) = 'object')
);

select util.cifrar_tabela_v1(current_schema(), 'chat_financeiro_contextos', array['vinculo'], 'vinculo');
select util.proteger_acesso(current_schema());
