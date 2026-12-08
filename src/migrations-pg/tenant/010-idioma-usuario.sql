-- Atualizações de idioma e de credenciais usam linhas cifradas distintas.
create table preferencias_usuario (
  usuario_id bigint primary key references _yf_usuarios(usuario_id) on delete cascade,
  idioma text not null check (idioma in ('pt-BR', 'en-US'))
);

select util.cifrar_tabela_v1(current_schema(), 'preferencias_usuario', array['usuario_id'], 'usuario_id');
select util.preparar_fks_restauracao_v1(current_schema());
select util.proteger_acesso(current_schema());
