-- ===========================================================================
-- A SEMENTE — as 62 categorias, as 15 configurações e a linha de _saude.
--
-- ⛔ ESTA MIGRATION EXISTE PORQUE A PORTA DO SCHEMA ESQUECEU O DADO.
--
-- A 001 trouxe as 20 tabelas, os 34 índices, as 4 views e os 6 triggers do
-- SQLite, conferidos um a um contra o dump. O inventário contava ESTRUTURAS, e
-- por isso não acusou a ausência de uma única LINHA: um schema recém-migrado
-- respondia 0 em `select count(*) from categorias`, contra as 62 que o produto
-- promete, e 0 em `configuracoes`, o que faria `regime_padrao` e `fuso` não
-- existirem para nenhum assinante novo.
--
-- ⚠️ E `_saude` sem a linha `id = 1` faz `prepararBanco` rodar um
-- `update … where id = 1` que afeta ZERO linhas, sem erro nenhum: a data de
-- última abertura simplesmente nunca seria gravada.
--
-- ## Como este arquivo foi produzido, e por que não foi transcrito à mão
--
-- Gerado a partir do ESTADO FINAL de um SQLite com as 14 migrations originais
-- aplicadas (`src/migrations/`), lendo as tabelas e emitindo os literais. As
-- categorias têm hierarquia — `categoria_pai_id` aponta para linhas da mesma
-- tabela — e a 004 as insere em 14 lotes com subconsulta por nome. Transcrever
-- isso à mão é exatamente onde um pai errado passa despercebido.
--
-- ⛔ Por isso os ids são EXPLÍCITOS (`overriding system value`): a hierarquia
-- depende deles, e deixar o Postgres numerar sozinho mudaria os pais.
-- ===========================================================================

insert into categorias
  (categoria_id, nome, categoria_pai_id, tipo, essencial, sistema, cor, icone, criado_em, atualizado_em)
overriding system value
select c.categoria_id, c.nome, c.categoria_pai_id, c.tipo, c.essencial, c.sistema, c.cor, c.icone, u.agora, u.agora
from (values
  (1::bigint, 'Transferência entre contas'::text, null::bigint, 'transferencia'::text, 0::smallint, 1::smallint, '#6a6458'::text, 'seta'::text),
  (2, 'Pagamento de fatura', null, 'transferencia', 0, 1, '#6a6458', 'cartao'),
  (3, 'Ajuste de saldo', null, 'transferencia', 0, 1, '#8a6114', 'ajuste'),
  (4, 'Receitas', null, 'receita', 0, 0, '#2c5a3c', 'entrada'),
  (5, 'Salário', 4, 'receita', 0, 0, '#2c5a3c', ''),
  (6, 'Freelance / PJ', 4, 'receita', 0, 0, '#2c5a3c', ''),
  (7, 'Rendimentos', 4, 'receita', 0, 0, '#2c5a3c', ''),
  (8, 'Reembolso', 4, 'receita', 0, 0, '#2c5a3c', ''),
  (9, 'Venda', 4, 'receita', 0, 0, '#2c5a3c', ''),
  (10, 'Presente recebido', 4, 'receita', 0, 0, '#2c5a3c', ''),
  (11, 'Outras receitas', 4, 'receita', 0, 0, '#2c5a3c', ''),
  (12, 'Moradia', null, 'despesa', 1, 0, '#8a3421', 'casa'),
  (13, 'Aluguel', 12, 'despesa', 1, 0, '#8a3421', ''),
  (14, 'Condomínio', 12, 'despesa', 1, 0, '#8a3421', ''),
  (15, 'IPTU', 12, 'despesa', 1, 0, '#8a3421', ''),
  (16, 'Energia', 12, 'despesa', 1, 0, '#8a3421', ''),
  (17, 'Água', 12, 'despesa', 1, 0, '#8a3421', ''),
  (18, 'Gás', 12, 'despesa', 1, 0, '#8a3421', ''),
  (19, 'Internet', 12, 'despesa', 1, 0, '#8a3421', ''),
  (20, 'Manutenção', 12, 'despesa', 1, 0, '#8a3421', ''),
  (21, 'Alimentação', null, 'despesa', 1, 0, '#8a6114', 'garfo'),
  (22, 'Mercado', 21, 'despesa', 1, 0, '#8a6114', ''),
  (23, 'Padaria / Feira', 21, 'despesa', 1, 0, '#8a6114', ''),
  (24, 'Restaurante', 21, 'despesa', 0, 0, '#8a6114', ''),
  (25, 'Delivery', 21, 'despesa', 0, 0, '#8a6114', ''),
  (26, 'Café / Lanche', 21, 'despesa', 0, 0, '#8a6114', ''),
  (27, 'Transporte', null, 'despesa', 1, 0, '#1f4b73', 'carro'),
  (28, 'Combustível', 27, 'despesa', 1, 0, '#1f4b73', ''),
  (29, 'Transporte público', 27, 'despesa', 1, 0, '#1f4b73', ''),
  (30, 'Aplicativo de transporte', 27, 'despesa', 0, 0, '#1f4b73', ''),
  (31, 'Estacionamento', 27, 'despesa', 0, 0, '#1f4b73', ''),
  (32, 'Manutenção do veículo', 27, 'despesa', 1, 0, '#1f4b73', ''),
  (33, 'IPVA / Licenciamento', 27, 'despesa', 1, 0, '#1f4b73', ''),
  (34, 'Seguro do veículo', 27, 'despesa', 1, 0, '#1f4b73', ''),
  (35, 'Saúde', null, 'despesa', 1, 0, '#2c5a3c', 'saude'),
  (36, 'Plano de saúde', 35, 'despesa', 1, 0, '#2c5a3c', ''),
  (37, 'Farmácia', 35, 'despesa', 1, 0, '#2c5a3c', ''),
  (38, 'Consulta / Exame', 35, 'despesa', 1, 0, '#2c5a3c', ''),
  (39, 'Terapia', 35, 'despesa', 1, 0, '#2c5a3c', ''),
  (40, 'Dentista', 35, 'despesa', 1, 0, '#2c5a3c', ''),
  (41, 'Pessoais', null, 'despesa', 0, 0, '#7a3f6d', 'pessoa'),
  (42, 'Vestuário', 41, 'despesa', 0, 0, '#7a3f6d', ''),
  (43, 'Cuidados pessoais', 41, 'despesa', 0, 0, '#7a3f6d', ''),
  (44, 'Presentes', 41, 'despesa', 0, 0, '#7a3f6d', ''),
  (45, 'Doações', 41, 'despesa', 0, 0, '#7a3f6d', ''),
  (46, 'Lazer', null, 'despesa', 0, 0, '#b8632a', 'lazer'),
  (47, 'Streaming', 46, 'despesa', 0, 0, '#b8632a', ''),
  (48, 'Cinema / Show', 46, 'despesa', 0, 0, '#b8632a', ''),
  (49, 'Viagem', 46, 'despesa', 0, 0, '#b8632a', ''),
  (50, 'Hobbies', 46, 'despesa', 0, 0, '#b8632a', ''),
  (51, 'Bar', 46, 'despesa', 0, 0, '#b8632a', ''),
  (52, 'Educação', null, 'despesa', 1, 0, '#1f4b73', 'livro'),
  (53, 'Assinaturas e software', null, 'despesa', 0, 0, '#5a5a8a', 'ciclo'),
  (54, 'Serviços e taxas', null, 'despesa', 1, 0, '#6a6458', 'taxa'),
  (55, 'Impostos', null, 'despesa', 1, 0, '#99301c', 'imposto'),
  (56, 'Pets', null, 'despesa', 0, 0, '#8a6114', 'pet'),
  (57, 'Não categorizado', null, 'despesa', 0, 1, '#837a68', 'interrogacao'),
  (58, 'Tarifa bancária', 54, 'despesa', 1, 0, '#6a6458', ''),
  (59, 'Juros e multa', 54, 'despesa', 1, 0, '#6a6458', ''),
  (60, 'IOF', 54, 'despesa', 1, 0, '#6a6458', ''),
  (61, 'Anuidade de cartão', 54, 'despesa', 1, 0, '#6a6458', ''),
  (62, 'Investimentos', null, 'investimento', 0, 0, '#2c5a3c', 'cofre')
) as c(categoria_id, nome, categoria_pai_id, tipo, essencial, sistema, cor, icone),
     (select to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as agora) u;

-- A identidade continua de onde a semente parou. Sem isto, o primeiro
-- `insert` de categoria feito pelo usuário colidiria com um id semeado.
select setval(pg_get_serial_sequence('categorias', 'categoria_id'), (select max(categoria_id) from categorias));

insert into configuracoes (chave, valor, tipo, descricao, atualizado_em)
select c.chave, c.valor, c.tipo, c.descricao, u.agora
from (values
  ('assistente_ativo'::text, '0'::text, 'booleano'::text, 'Liga o assistente do Telegram. Exige TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID no .env.'::text),
  ('assistente_conta_padrao', '', 'texto', 'ID da conta usada quando a mensagem não diz de qual conta saiu o dinheiro.'),
  ('assistente_ia', '0', 'booleano', 'Usa a Claude API para ler foto de nota e categorizar. Exige ANTHROPIC_API_KEY no .env. Com 0, nada sai desta máquina.'),
  ('assistente_lancar_direto', '0', 'booleano', 'Com 1, mensagem de alta confiança vira lançamento sem revisão. Com 0, tudo espera na caixa de entrada.'),
  ('assistente_offset', '0', 'inteiro', 'Último update_id confirmado no Telegram. Interno; não mexa à mão.'),
  ('backup_intervalo_horas', '24', 'inteiro', 'Idade máxima do último backup antes de gerar um novo na inicialização (secao 4.4)'),
  ('backup_manter_mensais', '12', 'inteiro', 'Quantos backups mensais a rotação preserva'),
  ('backup_manter_recentes', '30', 'inteiro', 'Quantos backups recentes a rotação preserva'),
  ('categoria_ajuste_id', '3', 'inteiro', 'Categoria do lançamento de ajuste gerado pela reconciliação (regra 6.10)'),
  ('categoria_nao_categorizado_id', '57', 'inteiro', 'Categoria padrão de lançamento importado ainda sem classificação'),
  ('categoria_pagamento_fatura_id', '2', 'inteiro', 'Categoria de sistema do pagamento de fatura de cartão (regra 6.3)'),
  ('categoria_transferencia_id', '1', 'inteiro', 'Categoria de sistema usada ao parear transferência interna (regra 6.2)'),
  ('fuso', 'America/Sao_Paulo', 'texto', 'Fuso de referência para "hoje" (regra 6.8)'),
  ('moeda_padrao', 'BRL', 'texto', 'Moeda das contas novas'),
  ('regime_padrao', 'competencia', 'texto', 'Regime exibido por padrão: competencia ou caixa (regra 6.4)')
) as c(chave, valor, tipo, descricao),
     (select to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as agora) u;

-- ⚠️ Sem esta linha, `prepararBanco` roda um `update _saude … where id = 1`
-- que afeta ZERO linhas, sem erro nenhum, para sempre.
insert into _saude (id, criado_em) values (1, to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
