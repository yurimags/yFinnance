-- O mesmo locale precisa ser enviado ao Stripe se a primeira resposta se perder.
-- A trigger da view cifra o NEW inteiro e conserva o campo no payload já existente.
alter type _yf_dados_adesoes_cobranca add attribute locale_checkout text;

do $migrar$
declare
  alvo text := current_schema();
begin
  execute format($vista$
    create or replace view %1$I.adesoes_cobranca with (security_invoker = true) as
    select fisico.referencia, fisico.assinante_id, aberto.preco_id, fisico.checkout_id,
           aberto.cliente_sandbox, aberto.assinatura_sandbox, aberto.criada_em, aberto.concluida_em,
           aberto.locale_checkout
      from %1$I._yf_adesoes_cobranca fisico
      cross join lateral jsonb_populate_record(null::%1$I._yf_dados_adesoes_cobranca,
        util.decifrar_dados(fisico._yf_conteudo,
          jsonb_build_array(%1$L, 'adesoes_cobranca', fisico.referencia))) aberto
  $vista$, alvo);
end
$migrar$;
