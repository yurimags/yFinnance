-- 008-recorrencia.sql — Fase 4: assinaturas e orçamentos.
--
-- A decisão que dá forma a este schema:
--
--   ASSINATURA NÃO É TRANSAÇÃO. Ela PROJETA cobranças futuras e não cria
--   lançamento nenhum até a cobrança ser observada de verdade — importada do
--   extrato ou lançada à mão. Quando a cobrança aparece, ela é VINCULADA
--   (`transacoes.assinatura_id`), e é desse vínculo que sai o histórico de
--   preço, o alerta de aumento e o alerta de zumbi.
--
-- Criar a transação junto com a assinatura pareceria mais simples e produziria
-- gasto que nunca aconteceu — exatamente o erro que a regra 6.9 existe para
-- impedir. Todo total continua saindo de `transacoes`.

CREATE TABLE assinaturas (
  assinatura_id       INTEGER PRIMARY KEY AUTOINCREMENT,
  nome                TEXT    NOT NULL,
  conta_id            INTEGER NOT NULL REFERENCES contas (conta_id) ON DELETE RESTRICT,
  categoria_id        INTEGER REFERENCES categorias (categoria_id) ON DELETE RESTRICT,

  -- Valor ESPERADO. O valor real de cada cobrança está na transação vinculada,
  -- e é a comparação entre os dois que dispara o alerta de aumento.
  valor_centavos      INTEGER NOT NULL CHECK (valor_centavos <> 0),

  periodicidade       TEXT    NOT NULL
                              CHECK (periodicidade IN ('semanal', 'mensal', 'bimestral',
                                                       'trimestral', 'semestral', 'anual')),
  dia_cobranca        INTEGER CHECK (dia_cobranca IS NULL OR dia_cobranca BETWEEN 1 AND 31),
  data_inicio         TEXT    NOT NULL CHECK (data_inicio GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  data_fim            TEXT    CHECK (data_fim IS NULL OR data_fim GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  ativa               INTEGER NOT NULL DEFAULT 1 CHECK (ativa IN (0, 1)),

  -- Tolerância do alerta de aumento. As duas valem ao mesmo tempo: só alerta
  -- se estourar AS DUAS. Assim um reajuste de R$ 0,50 em assinatura de R$ 9,90
  -- não vira alarme, e um de R$ 40,00 em assinatura de R$ 400,00 vira.
  tolerancia_centavos INTEGER NOT NULL DEFAULT 100 CHECK (tolerancia_centavos >= 0),
  tolerancia_pct      INTEGER NOT NULL DEFAULT 5 CHECK (tolerancia_pct >= 0 AND tolerancia_pct <= 100),

  observacao          TEXT    NOT NULL DEFAULT '',
  criado_em           TEXT    NOT NULL,
  atualizado_em       TEXT    NOT NULL,

  CHECK (data_fim IS NULL OR data_fim >= data_inicio)
) STRICT;

CREATE UNIQUE INDEX idx_assinaturas_nome_conta ON assinaturas (nome, conta_id);
CREATE INDEX idx_assinaturas_ativa ON assinaturas (ativa, conta_id);

-- O vínculo cobrança observada → assinatura. NÃO existe tabela de histórico de
-- preço: o histórico É esta coluna, consultada por data. Uma tabela separada
-- seria uma segunda fonte do mesmo número, esperando para divergir.
ALTER TABLE transacoes ADD COLUMN assinatura_id INTEGER
  REFERENCES assinaturas (assinatura_id) ON DELETE RESTRICT;

CREATE INDEX idx_transacoes_assinatura ON transacoes (assinatura_id, data);

-- ---------------------------------------------------------------------------
-- Orçamentos (secao 7.5)
-- ---------------------------------------------------------------------------

CREATE TABLE orcamentos (
  orcamento_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  categoria_id   INTEGER NOT NULL REFERENCES categorias (categoria_id) ON DELETE RESTRICT,
  mes            TEXT    NOT NULL CHECK (mes GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'),
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
  -- Sobra (ou estouro) do mês anterior entra no disponível deste mês.
  rollover       INTEGER NOT NULL DEFAULT 0 CHECK (rollover IN (0, 1)),
  observacao     TEXT    NOT NULL DEFAULT '',
  criado_em      TEXT    NOT NULL,
  atualizado_em  TEXT    NOT NULL,

  UNIQUE (categoria_id, mes)
) STRICT;

CREATE INDEX idx_orcamentos_mes ON orcamentos (mes);

-- ---------------------------------------------------------------------------
-- Views
-- ---------------------------------------------------------------------------

-- `v_transacoes` precisa ser recriada para enxergar `assinatura_id`:
-- `SELECT t.*` foi resolvido na criação e não é reavaliado.
DROP VIEW v_transacoes;
CREATE VIEW v_transacoes AS
SELECT
  t.*,
  c.tipo  AS conta_tipo,
  c.nome  AS conta_nome,
  cat.tipo      AS categoria_tipo,
  cat.nome      AS categoria_nome,
  cat.essencial AS categoria_essencial,
  CASE
    WHEN t.transferencia_par_id IS NOT NULL   THEN 0
    WHEN t.pagamento_de_fatura_id IS NOT NULL THEN 0
    WHEN cat.tipo = 'transferencia'           THEN 0
    WHEN t.metodo = 'transferencia_interna'   THEN 0
    ELSE 1
  END AS conta_no_resultado,
  ifnull(t.data_caixa, t.data) AS data_efetiva_caixa
FROM transacoes t
JOIN contas c        ON c.conta_id = t.conta_id
LEFT JOIN categorias cat ON cat.categoria_id = t.categoria_id;

-- Assinatura com o que foi OBSERVADO: quantas cobranças, a última data e o
-- último valor real. Tudo somado na hora, nada guardado.
CREATE VIEW v_assinaturas AS
SELECT
  a.*,
  c.nome AS conta_nome,
  c.tipo AS conta_tipo,
  cat.nome AS categoria_nome,
  (SELECT count(*) FROM transacoes t WHERE t.assinatura_id = a.assinatura_id) AS cobrancas_observadas,
  (SELECT max(t.data) FROM transacoes t WHERE t.assinatura_id = a.assinatura_id) AS ultima_cobranca,
  (SELECT t.valor_centavos FROM transacoes t
    WHERE t.assinatura_id = a.assinatura_id
    ORDER BY t.data DESC, t.transacao_id DESC LIMIT 1) AS ultimo_valor_centavos,
  (SELECT t.valor_centavos FROM transacoes t
    WHERE t.assinatura_id = a.assinatura_id
    ORDER BY t.data ASC, t.transacao_id ASC LIMIT 1) AS primeiro_valor_centavos
FROM assinaturas a
JOIN contas c ON c.conta_id = a.conta_id
LEFT JOIN categorias cat ON cat.categoria_id = a.categoria_id;
