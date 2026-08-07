-- 005-importacao.sql — Fase 2: lotes de importação e perfis de mapeamento CSV.
--
-- Secao 7.3: "Todo lote tem lote_importacao_id e é reversível com um clique."
-- É essa coluna que torna a reversão possível sem adivinhação.

CREATE TABLE lotes_importacao (
  lote_id            INTEGER PRIMARY KEY AUTOINCREMENT,
  conta_id           INTEGER NOT NULL REFERENCES contas (conta_id) ON DELETE RESTRICT,
  arquivo            TEXT    NOT NULL,
  formato            TEXT    NOT NULL
                             CHECK (formato IN ('ofx', 'csv_conta', 'csv_fatura', 'pdf_fatura', 'pluggy', 'manual')),
  bytes              INTEGER NOT NULL DEFAULT 0,
  hash_arquivo       TEXT    NOT NULL DEFAULT '',
  importado_em       TEXT    NOT NULL,
  qtd_novas          INTEGER NOT NULL DEFAULT 0,
  qtd_duplicadas     INTEGER NOT NULL DEFAULT 0,
  qtd_suspeitas      INTEGER NOT NULL DEFAULT 0,
  periodo_inicio     TEXT,
  periodo_fim        TEXT,
  desfeito_em        TEXT,
  observacao         TEXT    NOT NULL DEFAULT ''
) STRICT;

CREATE INDEX idx_lotes_conta ON lotes_importacao (conta_id, importado_em DESC);

-- Perfil de mapeamento de colunas de CSV (secao 7.2: "salvando o mapeamento
-- como perfil reutilizável"). O layout do CSV do Nubank NÃO está cravado em
-- código de propósito — ver README, pendência de validação nº 2.
CREATE TABLE perfis_importacao (
  perfil_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  nome           TEXT    NOT NULL UNIQUE,
  formato        TEXT    NOT NULL CHECK (formato IN ('csv_conta', 'csv_fatura')),
  delimitador    TEXT    NOT NULL DEFAULT ',',
  -- Mapeamento campo → índice de coluna, em JSON.
  mapeamento     TEXT    NOT NULL,
  tem_cabecalho  INTEGER NOT NULL DEFAULT 1 CHECK (tem_cabecalho IN (0, 1)),
  formato_data   TEXT    NOT NULL DEFAULT 'auto',
  encoding       TEXT    NOT NULL DEFAULT 'auto',
  assinatura     TEXT    NOT NULL DEFAULT '',
  criado_em      TEXT    NOT NULL,
  usado_em       TEXT
) STRICT;

-- ALTER TABLE ADD COLUMN com REFERENCES exige default NULL — e é exatamente
-- o que queremos: lançamento manual não pertence a lote nenhum.
ALTER TABLE transacoes ADD COLUMN lote_importacao_id INTEGER
  REFERENCES lotes_importacao (lote_id) ON DELETE RESTRICT;

CREATE INDEX idx_transacoes_lote ON transacoes (lote_importacao_id);

-- A view precisa ser recriada para enxergar a coluna nova: `SELECT t.*` foi
-- resolvido na criação, não é reavaliado.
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
    WHEN t.transferencia_par_id IS NOT NULL THEN 0
    WHEN cat.tipo = 'transferencia'         THEN 0
    WHEN t.metodo = 'transferencia_interna' THEN 0
    ELSE 1
  END AS conta_no_resultado,
  ifnull(t.data_caixa, t.data) AS data_efetiva_caixa
FROM transacoes t
JOIN contas c        ON c.conta_id = t.conta_id
LEFT JOIN categorias cat ON cat.categoria_id = t.categoria_id;
