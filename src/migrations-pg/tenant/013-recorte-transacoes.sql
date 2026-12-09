-- Recorte somente leitura. A visão não persiste chaves, datas nem valores.
do $migracao$
declare
  alvo text := current_schema();
  caminho_original text := current_setting('search_path');
  -- O terceiro elemento do contexto original é um bigint, cujo texto coincide com o número no JSON.
  prefixo_aad text := left(jsonb_build_array(alvo, 'transacoes')::text, -1) || ', ';
begin
  perform set_config('search_path', 'pg_catalog', true);

  execute format($vista$
    create view %1$I.v_transacoes_recorte with (security_invoker = true) as
    with configuracao as (
      select nullif(current_setting('yf.chaves_dados', true), '') as chaves
    ), subchaves as (
      select array_agg(versao::integer order by versao) as versoes,
             array_agg(extensions.hmac(convert_to('yfinnance:dados:mac:1', 'UTF8'),
               decode(chave, 'hex'), 'sha256') order by versao) as mac,
             array_agg(extensions.hmac(convert_to('yfinnance:dados:cifra:1', 'UTF8'),
               decode(chave, 'hex'), 'sha256') order by versao) as cifra
        from configuracao cross join lateral jsonb_each_text(
          -- Configurações excepcionais preservam a leitura pelo caminho original.
          case when octet_length(chaves) <= 4096 then
            case when jsonb_typeof(chaves::jsonb) = 'object' then chaves::jsonb else '{}'::jsonb end
          else '{}'::jsonb end
        ) entradas(versao, chave)
       where versao ~ '^[1-9][0-9]{0,7}$' and chave ~ '^[0-9a-f]{64}$'
    )
    select t.transacao_id, t.conta_id, t.categoria_id, t.transferencia_par_id, t.pagamento_de_fatura_id,
           case when case when e.tamanho >= 68 then
             e.posicao is not null and (e.tamanho - 52) %% 16 = 0 and get_byte(t._yf_conteudo, 0) = 0
             and extensions.hmac(substring(t._yf_conteudo from e.tamanho - 31), chaves.mac[e.posicao], 'sha256') =
                 extensions.hmac(extensions.hmac(
                   int4send(octet_length(e.aad)) || e.aad || substring(t._yf_conteudo from 1 for e.tamanho - 32),
                   chaves.mac[e.posicao], 'sha256'), chaves.mac[e.posicao], 'sha256')
           else false end
           then convert_from(extensions.decrypt_iv(substring(t._yf_conteudo from 21 for e.tamanho - 52),
                  chaves.cifra[e.posicao], substring(t._yf_conteudo from 5 for 16), 'aes-cbc/pad:pkcs'), 'UTF8')::jsonb
           -- O caminho original autentica e mantém o erro de envelope ou chave.
           else util.decifrar_dados(t._yf_conteudo, convert_from(e.aad, 'UTF8')::jsonb)
           end as dados
      from %1$I._yf_transacoes t
      cross join subchaves chaves
      cross join lateral (
        select octet_length(t._yf_conteudo) as tamanho,
               convert_to(%2$L || t.transacao_id::text || ']', 'UTF8') as aad,
               array_position(chaves.versoes, case when octet_length(t._yf_conteudo) >= 68 then
                 (get_byte(t._yf_conteudo, 1) << 16) | (get_byte(t._yf_conteudo, 2) << 8) | get_byte(t._yf_conteudo, 3)
               end) as posicao
        offset 0
      ) e
  $vista$, alvo, prefixo_aad);
  execute format('revoke all on %I.v_transacoes_recorte from public, yf_runtime, yf_provisionador', alvo);
  execute format('grant select on %I.v_transacoes_recorte to yf_runtime, yf_provisionador', alvo);

  perform set_config('search_path', caminho_original, true);
end
$migracao$;
