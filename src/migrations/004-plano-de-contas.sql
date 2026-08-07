-- 004-plano-de-contas.sql — plano de contas inicial em pt-BR.
--
-- `sistema = 1` marca as categorias de que o APP depende: transferência
-- interna e pagamento de fatura são o mecanismo das regras 6.2 e 6.3, não
-- preferência do usuário. Elas não podem ser excluídas.
--
-- `essencial = 1` separa gasto essencial de discricionário. A classificação
-- abaixo é um PADRÃO RAZOÁVEL, não uma verdade: streaming como não essencial
-- e farmácia como essencial é escolha minha, e é editável na tela.

-- ---------------------------------------------------------------------------
-- Sistema
-- ---------------------------------------------------------------------------
INSERT INTO categorias (nome, categoria_pai_id, tipo, essencial, sistema, cor, icone, criado_em, atualizado_em)
VALUES
  ('Transferência entre contas', NULL, 'transferencia', 0, 1, '#6a6458', 'seta', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  ('Pagamento de fatura',        NULL, 'transferencia', 0, 1, '#6a6458', 'cartao', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  ('Ajuste de saldo',            NULL, 'transferencia', 0, 1, '#8a6114', 'ajuste', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now'));

-- ---------------------------------------------------------------------------
-- Receitas
-- ---------------------------------------------------------------------------
INSERT INTO categorias (nome, categoria_pai_id, tipo, essencial, sistema, cor, icone, criado_em, atualizado_em)
VALUES ('Receitas', NULL, 'receita', 0, 0, '#2c5a3c', 'entrada', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now'));

INSERT INTO categorias (nome, categoria_pai_id, tipo, essencial, sistema, cor, icone, criado_em, atualizado_em)
SELECT v.nome, (SELECT categoria_id FROM categorias WHERE nome = 'Receitas' AND categoria_pai_id IS NULL),
       'receita', 0, 0, '#2c5a3c', '', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now')
FROM (SELECT 'Salário' AS nome UNION ALL SELECT 'Freelance / PJ' UNION ALL SELECT 'Rendimentos'
      UNION ALL SELECT 'Reembolso' UNION ALL SELECT 'Venda' UNION ALL SELECT 'Presente recebido'
      UNION ALL SELECT 'Outras receitas') v;

-- ---------------------------------------------------------------------------
-- Moradia — essencial
-- ---------------------------------------------------------------------------
INSERT INTO categorias (nome, categoria_pai_id, tipo, essencial, sistema, cor, icone, criado_em, atualizado_em)
VALUES ('Moradia', NULL, 'despesa', 1, 0, '#8a3421', 'casa', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now'));

INSERT INTO categorias (nome, categoria_pai_id, tipo, essencial, sistema, cor, icone, criado_em, atualizado_em)
SELECT v.nome, (SELECT categoria_id FROM categorias WHERE nome = 'Moradia' AND categoria_pai_id IS NULL),
       'despesa', 1, 0, '#8a3421', '', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now')
FROM (SELECT 'Aluguel' AS nome UNION ALL SELECT 'Condomínio' UNION ALL SELECT 'IPTU'
      UNION ALL SELECT 'Energia' UNION ALL SELECT 'Água' UNION ALL SELECT 'Gás'
      UNION ALL SELECT 'Internet' UNION ALL SELECT 'Manutenção') v;

-- ---------------------------------------------------------------------------
-- Alimentação — mercado é essencial, restaurante não
-- ---------------------------------------------------------------------------
INSERT INTO categorias (nome, categoria_pai_id, tipo, essencial, sistema, cor, icone, criado_em, atualizado_em)
VALUES ('Alimentação', NULL, 'despesa', 1, 0, '#8a6114', 'garfo', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now'));

INSERT INTO categorias (nome, categoria_pai_id, tipo, essencial, sistema, cor, icone, criado_em, atualizado_em)
SELECT v.nome, (SELECT categoria_id FROM categorias WHERE nome = 'Alimentação' AND categoria_pai_id IS NULL),
       'despesa', v.ess, 0, '#8a6114', '', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now')
FROM (SELECT 'Mercado' AS nome, 1 AS ess UNION ALL SELECT 'Padaria / Feira', 1
      UNION ALL SELECT 'Restaurante', 0 UNION ALL SELECT 'Delivery', 0 UNION ALL SELECT 'Café / Lanche', 0) v;

-- ---------------------------------------------------------------------------
-- Transporte
-- ---------------------------------------------------------------------------
INSERT INTO categorias (nome, categoria_pai_id, tipo, essencial, sistema, cor, icone, criado_em, atualizado_em)
VALUES ('Transporte', NULL, 'despesa', 1, 0, '#1f4b73', 'carro', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now'));

INSERT INTO categorias (nome, categoria_pai_id, tipo, essencial, sistema, cor, icone, criado_em, atualizado_em)
SELECT v.nome, (SELECT categoria_id FROM categorias WHERE nome = 'Transporte' AND categoria_pai_id IS NULL),
       'despesa', v.ess, 0, '#1f4b73', '', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now')
FROM (SELECT 'Combustível' AS nome, 1 AS ess UNION ALL SELECT 'Transporte público', 1
      UNION ALL SELECT 'Aplicativo de transporte', 0 UNION ALL SELECT 'Estacionamento', 0
      UNION ALL SELECT 'Manutenção do veículo', 1 UNION ALL SELECT 'IPVA / Licenciamento', 1
      UNION ALL SELECT 'Seguro do veículo', 1) v;

-- ---------------------------------------------------------------------------
-- Saúde — essencial
-- ---------------------------------------------------------------------------
INSERT INTO categorias (nome, categoria_pai_id, tipo, essencial, sistema, cor, icone, criado_em, atualizado_em)
VALUES ('Saúde', NULL, 'despesa', 1, 0, '#2c5a3c', 'saude', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now'));

INSERT INTO categorias (nome, categoria_pai_id, tipo, essencial, sistema, cor, icone, criado_em, atualizado_em)
SELECT v.nome, (SELECT categoria_id FROM categorias WHERE nome = 'Saúde' AND categoria_pai_id IS NULL),
       'despesa', 1, 0, '#2c5a3c', '', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now')
FROM (SELECT 'Plano de saúde' AS nome UNION ALL SELECT 'Farmácia' UNION ALL SELECT 'Consulta / Exame'
      UNION ALL SELECT 'Terapia' UNION ALL SELECT 'Dentista') v;

-- ---------------------------------------------------------------------------
-- Pessoais e lazer — discricionário
-- ---------------------------------------------------------------------------
INSERT INTO categorias (nome, categoria_pai_id, tipo, essencial, sistema, cor, icone, criado_em, atualizado_em)
VALUES ('Pessoais', NULL, 'despesa', 0, 0, '#7a3f6d', 'pessoa', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now'));

INSERT INTO categorias (nome, categoria_pai_id, tipo, essencial, sistema, cor, icone, criado_em, atualizado_em)
SELECT v.nome, (SELECT categoria_id FROM categorias WHERE nome = 'Pessoais' AND categoria_pai_id IS NULL),
       'despesa', 0, 0, '#7a3f6d', '', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now')
FROM (SELECT 'Vestuário' AS nome UNION ALL SELECT 'Cuidados pessoais' UNION ALL SELECT 'Presentes'
      UNION ALL SELECT 'Doações') v;

INSERT INTO categorias (nome, categoria_pai_id, tipo, essencial, sistema, cor, icone, criado_em, atualizado_em)
VALUES ('Lazer', NULL, 'despesa', 0, 0, '#b8632a', 'lazer', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now'));

INSERT INTO categorias (nome, categoria_pai_id, tipo, essencial, sistema, cor, icone, criado_em, atualizado_em)
SELECT v.nome, (SELECT categoria_id FROM categorias WHERE nome = 'Lazer' AND categoria_pai_id IS NULL),
       'despesa', 0, 0, '#b8632a', '', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now')
FROM (SELECT 'Streaming' AS nome UNION ALL SELECT 'Cinema / Show' UNION ALL SELECT 'Viagem'
      UNION ALL SELECT 'Hobbies' UNION ALL SELECT 'Bar') v;

-- ---------------------------------------------------------------------------
-- Educação, assinaturas, serviços, impostos
-- ---------------------------------------------------------------------------
INSERT INTO categorias (nome, categoria_pai_id, tipo, essencial, sistema, cor, icone, criado_em, atualizado_em)
VALUES
  ('Educação',  NULL, 'despesa', 1, 0, '#1f4b73', 'livro',  strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  ('Assinaturas e software', NULL, 'despesa', 0, 0, '#5a5a8a', 'ciclo', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  ('Serviços e taxas', NULL, 'despesa', 1, 0, '#6a6458', 'taxa', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  ('Impostos', NULL, 'despesa', 1, 0, '#99301c', 'imposto', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  ('Pets', NULL, 'despesa', 0, 0, '#8a6114', 'pet', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  ('Não categorizado', NULL, 'despesa', 0, 1, '#837a68', 'interrogacao', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now'));

INSERT INTO categorias (nome, categoria_pai_id, tipo, essencial, sistema, cor, icone, criado_em, atualizado_em)
SELECT v.nome, (SELECT categoria_id FROM categorias WHERE nome = 'Serviços e taxas' AND categoria_pai_id IS NULL),
       'despesa', v.ess, 0, '#6a6458', '', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now')
FROM (SELECT 'Tarifa bancária' AS nome, 1 AS ess UNION ALL SELECT 'Juros e multa', 1
      UNION ALL SELECT 'IOF', 1 UNION ALL SELECT 'Anuidade de cartão', 1) v;

-- ---------------------------------------------------------------------------
-- Investimentos
-- ---------------------------------------------------------------------------
INSERT INTO categorias (nome, categoria_pai_id, tipo, essencial, sistema, cor, icone, criado_em, atualizado_em)
VALUES ('Investimentos', NULL, 'investimento', 0, 0, '#2c5a3c', 'cofre', strftime('%Y-%m-%dT%H:%M:%SZ','now'), strftime('%Y-%m-%dT%H:%M:%SZ','now'));

-- ---------------------------------------------------------------------------
-- Configuração derivada: qual categoria o app usa para cada papel de sistema.
-- Guardada por ID para o código não depender do NOME (que o usuário pode
-- renomear na tela).
-- ---------------------------------------------------------------------------
INSERT INTO configuracoes (chave, valor, tipo, descricao, atualizado_em)
SELECT 'categoria_transferencia_id', CAST(categoria_id AS TEXT), 'inteiro',
       'Categoria de sistema usada ao parear transferência interna (regra 6.2)',
       strftime('%Y-%m-%dT%H:%M:%SZ','now')
FROM categorias WHERE nome = 'Transferência entre contas';

INSERT INTO configuracoes (chave, valor, tipo, descricao, atualizado_em)
SELECT 'categoria_pagamento_fatura_id', CAST(categoria_id AS TEXT), 'inteiro',
       'Categoria de sistema do pagamento de fatura de cartão (regra 6.3)',
       strftime('%Y-%m-%dT%H:%M:%SZ','now')
FROM categorias WHERE nome = 'Pagamento de fatura';

INSERT INTO configuracoes (chave, valor, tipo, descricao, atualizado_em)
SELECT 'categoria_nao_categorizado_id', CAST(categoria_id AS TEXT), 'inteiro',
       'Categoria padrão de lançamento importado ainda sem classificação',
       strftime('%Y-%m-%dT%H:%M:%SZ','now')
FROM categorias WHERE nome = 'Não categorizado';

INSERT INTO configuracoes (chave, valor, tipo, descricao, atualizado_em)
SELECT 'categoria_ajuste_id', CAST(categoria_id AS TEXT), 'inteiro',
       'Categoria do lançamento de ajuste gerado pela reconciliação (regra 6.10)',
       strftime('%Y-%m-%dT%H:%M:%SZ','now')
FROM categorias WHERE nome = 'Ajuste de saldo';
