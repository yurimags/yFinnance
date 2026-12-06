-- As funções da migration 006 verificam o formato antes de cifrar.
-- Amplia os valores aceitos preservando os objetos físicos e suas políticas.
do $$
declare
  definicao text;
  funcao text;
  antiga constant text := '''pdf_fatura''::text';
  nova constant text := '''pdf_fatura''::text, ''pdf_conta''::text';
begin
  foreach funcao in array array['_yf_gravar_lotes_importacao()', '_yf_gravar_transacoes()']
  loop
    definicao := pg_get_functiondef(funcao::regprocedure);
    if length(definicao) - length(replace(definicao, antiga, '')) <> length(antiga) then
      raise exception 'CHECK de formato inesperado em %', funcao;
    end if;
    execute replace(definicao, antiga, nova);
  end loop;
end
$$;
