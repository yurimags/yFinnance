-- Desfazer somente a instalação inicial, em transação e sem eventos.
-- Havendo exclusões, a preservação integral do histórico é obrigatória.
set local lock_timeout = '5s';
lock table registro._yf_assinantes in share row exclusive mode;
do $verificar$
begin
 if not exists (select from registro.diario_estado where cursor_atual=0
     and ambiente=current_setting('yf.diario_ambiente') and origem=current_setting('yf.diario_origem')::uuid)
     or exists (select from registro.diario_exclusoes) then
   raise exception 'reversao recusada';
 end if;
end
$verificar$;
drop trigger diario_ciclo on registro._yf_assinantes;
drop trigger diario_sem_truncate on registro._yf_assinantes;
drop function registro.diario_capturar();
drop table registro.diario_estado, registro.diario_identidades, registro.diario_exclusoes;
