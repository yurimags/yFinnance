-- A migration 006 transferiu o CHECK da coluna cifrada para a função da
-- view. Amplia só esse CHECK, sem alterar a tabela física ou regravar dados.
do $$
declare
  definicao text := pg_get_functiondef('_yf_gravar_entrada_mensagens()'::regprocedure);
  antiga constant text := '(ARRAY[''telegram''::text, ''whatsapp''::text, ''manual''::text])';
  nova constant text := '(ARRAY[''telegram''::text, ''whatsapp''::text, ''manual''::text, ''instagram''::text])';
begin
  if (length(definicao) - length(replace(definicao, antiga, ''))) <> length(antiga) then
    raise exception 'CHECK de canal da entrada_mensagens inesperado';
  end if;
  execute replace(definicao, antiga, nova);
end
$$;
