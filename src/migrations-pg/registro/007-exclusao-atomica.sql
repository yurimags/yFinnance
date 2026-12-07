-- O DROP e a remoção do registro usam a mesma conexão do provisionador.
-- Sem INSERT/UPDATE, sem acesso aos demais cadastros e sem relaxar RLS.
-- A view cifrada é security-invoker: SELECT/DELETE precisam também da base.
do $permissoes$
begin
  execute format('grant usage on schema %I to yf_provisionador', current_schema());
  execute format('grant select, delete on %I.assinantes, %I._yf_assinantes to yf_provisionador',
    current_schema(), current_schema());
end
$permissoes$;
