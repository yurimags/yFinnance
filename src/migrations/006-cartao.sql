-- 006-cartao.sql — Fase 3: faturas, parcelamentos e o vínculo com transacoes.
--
-- As três regras que este schema existe para tornar possíveis:
--
--  6.3  Pagamento de fatura NÃO é despesa. É transferência da conta corrente
--       para a conta cartão. A despesa foi a COMPRA. `pagamento_transacao_id`
--       aponta para a perna da transferência que saiu da conta corrente.
--  6.4  Competência vs. caixa. A compra tem `data` (competência) na data da
--       compra e `data_caixa` na data de pagamento da fatura em que caiu.
--  6.5  Parcelamento. O total NÃO é despesa do mês da compra: cada parcela é
--       despesa do seu próprio mês.

CREATE TABLE faturas (
  fatura_id              INTEGER PRIMARY KEY AUTOINCREMENT,
  conta_id               INTEGER NOT NULL REFERENCES contas (conta_id) ON DELETE RESTRICT,
  mes_referencia         TEXT    NOT NULL CHECK (mes_referencia GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]'),
  data_fechamento        TEXT    NOT NULL CHECK (data_fechamento GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  data_vencimento        TEXT    NOT NULL CHECK (data_vencimento GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  status                 TEXT    NOT NULL DEFAULT 'aberta'
                                 CHECK (status IN ('aberta', 'fechada', 'paga', 'futura_projetada')),
  total_pago_centavos    INTEGER NOT NULL DEFAULT 0,
  pagamento_transacao_id INTEGER REFERENCES transacoes (transacao_id) ON DELETE RESTRICT,
  fonte                  TEXT    NOT NULL DEFAULT 'derivada'
                                 CHECK (fonte IN ('derivada', 'csv_fatura', 'pdf_fatura', 'pluggy', 'manual')),
  criado_em              TEXT    NOT NULL,
  atualizado_em          TEXT    NOT NULL,

  UNIQUE (conta_id, mes_referencia)
) STRICT;

-- `total_centavos` NÃO é coluna: seria saldo denormalizado, que a regra 4.5
-- proíbe. O total vem da view `v_faturas`, somando as transações vinculadas.

CREATE INDEX idx_faturas_conta ON faturas (conta_id, mes_referencia DESC);
CREATE INDEX idx_faturas_status ON faturas (status, data_vencimento);

CREATE TABLE parcelamentos (
  parcelamento_id       INTEGER PRIMARY KEY AUTOINCREMENT,
  descricao             TEXT    NOT NULL,
  valor_total_centavos  INTEGER NOT NULL CHECK (valor_total_centavos <> 0),
  numero_parcelas       INTEGER NOT NULL CHECK (numero_parcelas BETWEEN 2 AND 99),
  data_primeira_parcela TEXT    NOT NULL CHECK (data_primeira_parcela GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  conta_id              INTEGER NOT NULL REFERENCES contas (conta_id) ON DELETE RESTRICT,
  categoria_id          INTEGER REFERENCES categorias (categoria_id) ON DELETE RESTRICT,
  observacao            TEXT    NOT NULL DEFAULT '',
  criado_em             TEXT    NOT NULL,
  atualizado_em         TEXT    NOT NULL
) STRICT;

CREATE INDEX idx_parcelamentos_conta ON parcelamentos (conta_id);

ALTER TABLE transacoes ADD COLUMN fatura_id INTEGER
  REFERENCES faturas (fatura_id) ON DELETE RESTRICT;
ALTER TABLE transacoes ADD COLUMN parcelamento_id INTEGER
  REFERENCES parcelamentos (parcelamento_id) ON DELETE RESTRICT;
ALTER TABLE transacoes ADD COLUMN parcela_numero INTEGER;
ALTER TABLE transacoes ADD COLUMN parcela_total INTEGER;
-- Marca explícita de "isto é o pagamento da fatura X". Redundante com a
-- transferência, e é de propósito: torna a regra 6.3 verificável por consulta.
ALTER TABLE transacoes ADD COLUMN pagamento_de_fatura_id INTEGER
  REFERENCES faturas (fatura_id) ON DELETE RESTRICT;

CREATE INDEX idx_transacoes_fatura ON transacoes (fatura_id);
CREATE INDEX idx_transacoes_parcelamento ON transacoes (parcelamento_id, parcela_numero);
CREATE INDEX idx_transacoes_pagamento_fatura ON transacoes (pagamento_de_fatura_id);

-- Reconciliação (regra 6.10): o saldo que EU li no extrato, numa data.
CREATE TABLE reconciliacoes (
  reconciliacao_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  conta_id              INTEGER NOT NULL REFERENCES contas (conta_id) ON DELETE RESTRICT,
  data                  TEXT    NOT NULL CHECK (data GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  saldo_informado_centavos INTEGER NOT NULL,
  saldo_calculado_centavos INTEGER NOT NULL,
  delta_centavos        INTEGER NOT NULL,
  resolvida             INTEGER NOT NULL DEFAULT 0 CHECK (resolvida IN (0, 1)),
  ajuste_transacao_id   INTEGER REFERENCES transacoes (transacao_id) ON DELETE RESTRICT,
  observacao            TEXT    NOT NULL DEFAULT '',
  criado_em             TEXT    NOT NULL
) STRICT;

CREATE INDEX idx_reconciliacoes_conta ON reconciliacoes (conta_id, data DESC);

-- Recriada para enxergar as colunas novas de `transacoes`.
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

-- Fatura com o total SOMADO, nunca guardado.
CREATE VIEW v_faturas AS
SELECT
  f.*,
  c.nome AS conta_nome,
  c.dia_fechamento,
  c.dia_vencimento,
  c.limite_total_centavos,
  ifnull((SELECT sum(t.valor_centavos) FROM transacoes t WHERE t.fatura_id = f.fatura_id), 0) AS total_centavos,
  (SELECT count(*) FROM transacoes t WHERE t.fatura_id = f.fatura_id) AS qtd_lancamentos,
  ifnull((SELECT sum(t.valor_centavos) FROM transacoes t
           WHERE t.fatura_id = f.fatura_id AND t.parcelamento_id IS NOT NULL), 0) AS total_parcelas_centavos
FROM faturas f
JOIN contas c ON c.conta_id = f.conta_id;
