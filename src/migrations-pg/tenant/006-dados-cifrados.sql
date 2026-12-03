do $migrar$
declare
  alvo text := current_schema();
  vistas jsonb;
  vista record;
  contas_antes jsonb;
  faturas_antes jsonb;
begin
  select jsonb_object_agg(relname, pg_get_viewdef(c.oid, true)) into vistas
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where nspname = alvo and relkind = 'v';
  select coalesce(jsonb_agg(to_jsonb(s) order by conta_id), '[]') into contas_antes from v_saldos s;
  select coalesce(jsonb_agg(to_jsonb(f) order by fatura_id), '[]') into faturas_antes from v_faturas f;
  for vista in select key from jsonb_each_text(vistas)
  loop
    execute format('drop view %I.%I', alvo, vista.key);
  end loop;

  perform util.cifrar_tabela_v1(alvo, 'usuarios',
    array['usuario_id','senha_hash','senha_sal','senha_params','papel','ativo','falhas_seguidas','bloqueado_ate'],
    'usuario_id', '{"usuarios_email_key":"jsonb_build_array(email)"}');
  perform util.cifrar_tabela_v1(alvo, 'sessoes',
    array['sessao_id','usuario_id','familia','token_hash','expira_em','usado_em','revogada_em'],
    'sessao_id');
  perform util.cifrar_tabela_v1(alvo, 'categorias',
    array['categoria_id','categoria_pai_id','sistema'],
    'categoria_id', '{"idx_categorias_nome_pai":"jsonb_build_array(nome, coalesce(categoria_pai_id, -1))"}');
  perform util.cifrar_tabela_v1(alvo, 'contas',
    array['conta_id'], 'conta_id', '{"contas_nome_key":"jsonb_build_array(nome)"}');
  perform util.cifrar_tabela_v1(alvo, 'tags',
    array['tag_id'], 'tag_id', '{"tags_nome_key":"jsonb_build_array(nome)"}');
  perform util.cifrar_tabela_v1(alvo, 'lotes_importacao',
    array['lote_id','conta_id'], 'lote_id');
  perform util.cifrar_tabela_v1(alvo, 'faturas',
    array['fatura_id','conta_id','pagamento_transacao_id'], 'fatura_id',
    '{"faturas_conta_id_mes_referencia_key":"jsonb_build_array(conta_id, mes_referencia)"}');
  perform util.cifrar_tabela_v1(alvo, 'parcelamentos',
    array['parcelamento_id','conta_id','categoria_id'], 'parcelamento_id');
  perform util.cifrar_tabela_v1(alvo, 'assinaturas',
    array['assinatura_id','conta_id','categoria_id'], 'assinatura_id',
    '{"idx_assinaturas_nome_conta":"jsonb_build_array(nome, conta_id)"}');
  perform util.cifrar_tabela_v1(alvo, 'transacoes',
    array['transacao_id','conta_id','categoria_id','transferencia_par_id','estorno_de_id',
          'lote_importacao_id','fatura_id','parcelamento_id','pagamento_de_fatura_id','assinatura_id'],
    'transacao_id', '{"transacoes_conta_id_hash_dedupe_key":"jsonb_build_array(conta_id, hash_dedupe)"}');
  perform util.cifrar_tabela_v1(alvo, 'orcamentos',
    array['orcamento_id','categoria_id'], 'orcamento_id',
    '{"orcamentos_categoria_id_mes_key":"jsonb_build_array(categoria_id, mes)"}');
  perform util.cifrar_tabela_v1(alvo, 'categorizacao_aprendida',
    array['categoria_id'], 'termo');
  perform util.cifrar_tabela_v1(alvo, 'configuracoes',
    array['chave'], 'chave');
  perform util.cifrar_tabela_v1(alvo, 'perfis_importacao',
    array['perfil_id'], 'perfil_id', '{"perfis_importacao_nome_key":"jsonb_build_array(nome)"}');
  perform util.cifrar_tabela_v1(alvo, 'reconciliacoes',
    array['reconciliacao_id','conta_id','ajuste_transacao_id'], 'reconciliacao_id');
  perform util.cifrar_tabela_v1(alvo, 'entrada_mensagens',
    array['entrada_id','categoria_id','conta_id','transacao_id'], 'entrada_id',
    '{"idx_entrada_msg":"jsonb_build_array(canal, origem_msg_id)"}');
  perform util.cifrar_tabela_v1(alvo, 'audit_log',
    array['audit_id','entidade_id'], 'audit_id');
  perform util.cifrar_tabela_v1(alvo, 'arquivos_importados',
    array['arquivo_id'], 'arquivo_id');

  for vista in select key, value from jsonb_each_text(vistas)
  loop
    execute format('create view %I.%I with (security_invoker = true) as %s', alvo, vista.key, vista.value);
  end loop;
  if contas_antes is distinct from (select coalesce(jsonb_agg(to_jsonb(s) order by conta_id), '[]') from v_saldos s)
      or faturas_antes is distinct from (select coalesce(jsonb_agg(to_jsonb(f) order by fatura_id), '[]') from v_faturas f)
  then
    raise exception 'saldos ou faturas divergiram após migração';
  end if;
  perform util.preparar_fks_restauracao_v1(alvo);
  perform util.proteger_acesso(alvo);
end
$migrar$;
