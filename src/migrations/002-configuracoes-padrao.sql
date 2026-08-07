-- 002-configuracoes-padrao.sql
--
-- Valores padrão. Fica separado da 001 de propósito: schema e dado semeado
-- mudam por motivos diferentes e em ritmos diferentes.

INSERT INTO configuracoes (chave, valor, tipo, descricao, atualizado_em) VALUES
  ('regime_padrao', 'competencia', 'texto',
   'Regime exibido por padrão: competencia ou caixa (regra 6.4)',
   strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),

  ('moeda_padrao', 'BRL', 'texto',
   'Moeda das contas novas',
   strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),

  ('fuso', 'America/Sao_Paulo', 'texto',
   'Fuso de referência para "hoje" (regra 6.8)',
   strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),

  ('backup_intervalo_horas', '24', 'inteiro',
   'Idade máxima do último backup antes de gerar um novo na inicialização (secao 4.4)',
   strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),

  ('backup_manter_recentes', '30', 'inteiro',
   'Quantos backups recentes a rotação preserva',
   strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),

  ('backup_manter_mensais', '12', 'inteiro',
   'Quantos backups mensais a rotação preserva',
   strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),

  ('pluggy_ativo', '0', 'booleano',
   'Integração Pluggy. DESLIGADA por padrão (secao 9). Ligar envia dados para fora desta máquina.',
   strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));
