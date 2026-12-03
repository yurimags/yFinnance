do $migrar$
declare alvo text := current_schema();
begin
  perform util.cifrar_tabela_v1(alvo, 'assinantes',
    array['assinante_id','tenant','estado'], 'assinante_id',
    '{"assinantes_email_key":"jsonb_build_array(email)",
      "assinantes_stripe_customer_id_key":"jsonb_build_array(stripe_customer_id)",
      "assinantes_stripe_subscription_id_key":"jsonb_build_array(stripe_subscription_id)"}');
  perform util.cifrar_tabela_v1(alvo, 'stripe_eventos',
    array['event_id','tenant','aplicado'], 'event_id');
  perform util.cifrar_tabela_v1(alvo, 'admins',
    array['admin_id','senha_hash','senha_sal','senha_params','ativo','falhas_seguidas','bloqueado_ate'],
    'admin_id', '{"admins_email_key":"jsonb_build_array(email)"}');
  perform util.cifrar_tabela_v1(alvo, 'admin_sessoes',
    array['sessao_id','admin_id','token_hash','expira_em','revogada_em'], 'sessao_id');
  perform util.cifrar_tabela_v1(alvo, 'admin_auditoria',
    array['auditoria_id','admin_id','alvo_tenant'], 'auditoria_id');
  perform util.proteger_acesso(alvo);
end
$migrar$;
