-- 003-nucleo.sql — Fase 1: contas, categorias, transações, tags, auditoria.
--
-- Decisões que valem para todas as fases seguintes:
--
--  * `valor_centavos` NEGATIVO = saída, POSITIVO = entrada. Sempre. Não há
--    coluna "tipo de movimento" — o sinal É o tipo (secao 5 do briefing);
--  * `descricao_original` é IMUTÁVEL: é o que o banco mandou. Um trigger
--    recusa UPDATE nela. `descricao` é a editável;
--  * `data` é COMPETÊNCIA, `data_caixa` é CAIXA. Compra no cartão em 28/01
--    que cai na fatura de fevereiro: data=2026-01-28, data_caixa = dia do
--    pagamento da fatura (regra 6.4);
--  * `categoria_manual` marca categorização feita por mim. Regra automática
--    NUNCA sobrescreve (secao 5, tabela `regras`);
--  * `UNIQUE (conta_id, hash_dedupe)` é a rede final da deduplicação (7.3);
--  * colunas de fase posterior (lote, fatura, parcelamento) entram por
--    ALTER TABLE nas migrations 006 e 008, não aqui.

-- ---------------------------------------------------------------------------
-- contas
-- ---------------------------------------------------------------------------

CREATE TABLE contas (
  conta_id                INTEGER PRIMARY KEY AUTOINCREMENT,
  nome                    TEXT    NOT NULL UNIQUE,
  tipo                    TEXT    NOT NULL
                                  CHECK (tipo IN ('conta_corrente', 'cartao_credito', 'dinheiro',
                                                  'investimento', 'poupanca', 'outro')),
  instituicao             TEXT    NOT NULL DEFAULT '',
  saldo_inicial_centavos  INTEGER NOT NULL DEFAULT 0,
  data_saldo_inicial      TEXT    NOT NULL
                                  CHECK (data_saldo_inicial GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  moeda                   TEXT    NOT NULL DEFAULT 'BRL' CHECK (length(moeda) = 3),
  arquivada               INTEGER NOT NULL DEFAULT 0 CHECK (arquivada IN (0, 1)),

  -- Só para cartão de crédito.
  dia_fechamento          INTEGER CHECK (dia_fechamento IS NULL OR dia_fechamento BETWEEN 1 AND 31),
  dia_vencimento          INTEGER CHECK (dia_vencimento IS NULL OR dia_vencimento BETWEEN 1 AND 31),
  limite_total_centavos   INTEGER CHECK (limite_total_centavos IS NULL OR limite_total_centavos >= 0),

  cor                     TEXT    NOT NULL DEFAULT '',
  criado_em               TEXT    NOT NULL,
  atualizado_em           TEXT    NOT NULL,

  -- Cartão SEM dia de fechamento não permite montar fatura nenhuma. O banco
  -- recusa em vez de deixar a Fase 3 descobrir tarde.
  CHECK (tipo <> 'cartao_credito' OR (dia_fechamento IS NOT NULL AND dia_vencimento IS NOT NULL)),
  -- Conta que não é cartão não tem fatura.
  CHECK (tipo = 'cartao_credito' OR (dia_fechamento IS NULL AND dia_vencimento IS NULL))
) STRICT;

CREATE INDEX idx_contas_tipo ON contas (tipo, arquivada);

-- ---------------------------------------------------------------------------
-- categorias (hierárquicas)
-- ---------------------------------------------------------------------------

CREATE TABLE categorias (
  categoria_id      INTEGER PRIMARY KEY AUTOINCREMENT,
  nome              TEXT    NOT NULL,
  categoria_pai_id  INTEGER REFERENCES categorias (categoria_id) ON DELETE RESTRICT,
  tipo              TEXT    NOT NULL
                            CHECK (tipo IN ('despesa', 'receita', 'transferencia', 'investimento')),
  cor               TEXT    NOT NULL DEFAULT '',
  icone             TEXT    NOT NULL DEFAULT '',
  -- Separa gasto essencial de discricionário (secao 5 e relatório da secao 8).
  essencial         INTEGER NOT NULL DEFAULT 0 CHECK (essencial IN (0, 1)),
  -- Categoria de sistema não pode ser excluída: o app depende dela.
  sistema           INTEGER NOT NULL DEFAULT 0 CHECK (sistema IN (0, 1)),
  arquivada         INTEGER NOT NULL DEFAULT 0 CHECK (arquivada IN (0, 1)),
  criado_em         TEXT    NOT NULL,
  atualizado_em     TEXT    NOT NULL,

  CHECK (categoria_pai_id IS NULL OR categoria_pai_id <> categoria_id)
) STRICT;

CREATE UNIQUE INDEX idx_categorias_nome_pai
  ON categorias (nome, ifnull(categoria_pai_id, -1));
CREATE INDEX idx_categorias_pai ON categorias (categoria_pai_id);
CREATE INDEX idx_categorias_tipo ON categorias (tipo);

-- ---------------------------------------------------------------------------
-- transacoes
-- ---------------------------------------------------------------------------

CREATE TABLE transacoes (
  transacao_id          INTEGER PRIMARY KEY AUTOINCREMENT,
  conta_id              INTEGER NOT NULL REFERENCES contas (conta_id) ON DELETE RESTRICT,

  data                  TEXT    NOT NULL
                                CHECK (data GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  data_caixa            TEXT    CHECK (data_caixa IS NULL
                                       OR data_caixa GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),

  descricao_original    TEXT    NOT NULL,
  descricao             TEXT    NOT NULL,
  -- Zero não é lançamento: é ruído de importação.
  valor_centavos        INTEGER NOT NULL CHECK (valor_centavos <> 0),

  categoria_id          INTEGER REFERENCES categorias (categoria_id) ON DELETE RESTRICT,
  categoria_manual      INTEGER NOT NULL DEFAULT 0 CHECK (categoria_manual IN (0, 1)),

  contraparte           TEXT    NOT NULL DEFAULT '',
  metodo                TEXT    CHECK (metodo IS NULL OR metodo IN
                                  ('pix', 'debito', 'credito', 'boleto', 'ted', 'dinheiro',
                                   'transferencia_interna')),
  origem                TEXT    NOT NULL
                                CHECK (origem IN ('manual', 'ofx', 'csv_conta', 'csv_fatura',
                                                  'pdf_fatura', 'pluggy', 'recorrencia')),

  hash_dedupe           TEXT    NOT NULL,
  fitid                 TEXT,

  transferencia_par_id  INTEGER REFERENCES transacoes (transacao_id) ON DELETE RESTRICT,
  estorno_de_id         INTEGER REFERENCES transacoes (transacao_id) ON DELETE RESTRICT,

  conciliado            INTEGER NOT NULL DEFAULT 0 CHECK (conciliado IN (0, 1)),
  observacao            TEXT    NOT NULL DEFAULT '',

  -- Compra internacional (regra 6.6): guardados separados, nunca fundidos.
  valor_original        TEXT,
  moeda_original        TEXT    CHECK (moeda_original IS NULL OR length(moeda_original) = 3),
  cotacao               TEXT,
  iof_centavos          INTEGER,

  criado_em             TEXT    NOT NULL,
  atualizado_em         TEXT    NOT NULL,

  CHECK (transferencia_par_id IS NULL OR transferencia_par_id <> transacao_id),
  CHECK (estorno_de_id IS NULL OR estorno_de_id <> transacao_id),

  -- Regra 7.3: a deduplicação é garantida pelo BANCO, não só pelo código.
  UNIQUE (conta_id, hash_dedupe)
) STRICT;

CREATE INDEX idx_transacoes_data       ON transacoes (data DESC, transacao_id DESC);
CREATE INDEX idx_transacoes_conta_data ON transacoes (conta_id, data DESC);
CREATE INDEX idx_transacoes_categoria  ON transacoes (categoria_id);
CREATE INDEX idx_transacoes_caixa      ON transacoes (data_caixa);
CREATE INDEX idx_transacoes_par        ON transacoes (transferencia_par_id);
CREATE INDEX idx_transacoes_estorno    ON transacoes (estorno_de_id);
CREATE INDEX idx_transacoes_fitid      ON transacoes (conta_id, fitid);
CREATE INDEX idx_transacoes_conciliado ON transacoes (conta_id, conciliado, data);

-- `descricao_original` é o que o banco mandou. Nada no app pode reescrevê-la:
-- é a âncora da deduplicação e da auditoria.
CREATE TRIGGER trg_transacoes_descricao_original_imutavel
BEFORE UPDATE OF descricao_original ON transacoes
FOR EACH ROW WHEN OLD.descricao_original <> NEW.descricao_original
BEGIN
  SELECT raise(ABORT, 'descricao_original e imutavel');
END;

-- ---------------------------------------------------------------------------
-- tags
-- ---------------------------------------------------------------------------

CREATE TABLE tags (
  tag_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  nome       TEXT    NOT NULL UNIQUE,
  cor        TEXT    NOT NULL DEFAULT '',
  criado_em  TEXT    NOT NULL
) STRICT;

CREATE TABLE transacao_tags (
  transacao_id INTEGER NOT NULL REFERENCES transacoes (transacao_id) ON DELETE CASCADE,
  tag_id       INTEGER NOT NULL REFERENCES tags (tag_id) ON DELETE RESTRICT,
  PRIMARY KEY (transacao_id, tag_id)
) STRICT;

CREATE INDEX idx_transacao_tags_tag ON transacao_tags (tag_id);

-- CASCADE aqui é deliberado e é a ÚNICA exceção ao RESTRICT da secao 4.2:
-- o vínculo transação↔tag não tem valor sem a transação. Já `tag_id` é
-- RESTRICT — apagar uma tag em uso tem de falhar.

-- ---------------------------------------------------------------------------
-- audit_log — append-only
-- ---------------------------------------------------------------------------

CREATE TABLE audit_log (
  audit_id     INTEGER PRIMARY KEY AUTOINCREMENT,
  timestamp    TEXT    NOT NULL,
  entidade     TEXT    NOT NULL,
  entidade_id  INTEGER,
  acao         TEXT    NOT NULL
                       CHECK (acao IN ('criar', 'atualizar', 'excluir', 'importar',
                                       'desfazer', 'conciliar', 'sistema')),
  antes        TEXT,
  depois       TEXT,
  contexto     TEXT    NOT NULL DEFAULT ''
) STRICT;

CREATE INDEX idx_audit_entidade ON audit_log (entidade, entidade_id, audit_id DESC);
CREATE INDEX idx_audit_ts       ON audit_log (audit_id DESC);

-- É o log que responde "por que esse número mudou?". Se ele puder ser editado,
-- não responde nada.
CREATE TRIGGER trg_audit_sem_update
BEFORE UPDATE ON audit_log
BEGIN
  SELECT raise(ABORT, 'audit_log e append-only');
END;

CREATE TRIGGER trg_audit_sem_delete
BEFORE DELETE ON audit_log
BEGIN
  SELECT raise(ABORT, 'audit_log e append-only');
END;

-- ---------------------------------------------------------------------------
-- Busca full-text (FTS5)
-- ---------------------------------------------------------------------------

-- `remove_diacritics 2` faz "acucar" achar "açúcar". `content=` evita duplicar
-- o texto: o índice referencia a tabela original.
CREATE VIRTUAL TABLE transacoes_fts USING fts5 (
  descricao,
  descricao_original,
  contraparte,
  observacao,
  content = 'transacoes',
  content_rowid = 'transacao_id',
  tokenize = "unicode61 remove_diacritics 2"
);

CREATE TRIGGER trg_fts_insert AFTER INSERT ON transacoes BEGIN
  INSERT INTO transacoes_fts (rowid, descricao, descricao_original, contraparte, observacao)
  VALUES (new.transacao_id, new.descricao, new.descricao_original, new.contraparte, new.observacao);
END;

CREATE TRIGGER trg_fts_delete AFTER DELETE ON transacoes BEGIN
  INSERT INTO transacoes_fts (transacoes_fts, rowid, descricao, descricao_original, contraparte, observacao)
  VALUES ('delete', old.transacao_id, old.descricao, old.descricao_original, old.contraparte, old.observacao);
END;

CREATE TRIGGER trg_fts_update AFTER UPDATE ON transacoes BEGIN
  INSERT INTO transacoes_fts (transacoes_fts, rowid, descricao, descricao_original, contraparte, observacao)
  VALUES ('delete', old.transacao_id, old.descricao, old.descricao_original, old.contraparte, old.observacao);
  INSERT INTO transacoes_fts (rowid, descricao, descricao_original, contraparte, observacao)
  VALUES (new.transacao_id, new.descricao, new.descricao_original, new.contraparte, new.observacao);
END;

-- ---------------------------------------------------------------------------
-- VIEWS — regra 4.5: nenhum saldo denormalizado. Todo total sai de transacoes.
-- ---------------------------------------------------------------------------

-- Classificação canônica de cada lançamento. É AQUI que as regras 6.2, 6.3 e
-- 6.7 viram SQL, e todo relatório do app parte desta view.
CREATE VIEW v_transacoes AS
SELECT
  t.*,
  c.tipo  AS conta_tipo,
  c.nome  AS conta_nome,
  cat.tipo      AS categoria_tipo,
  cat.nome      AS categoria_nome,
  cat.essencial AS categoria_essencial,
  -- Regra 6.2 e 6.3: transferência interna (o que inclui pagamento de fatura)
  -- não é receita nem despesa. Fica fora de TODO total de gasto.
  CASE
    WHEN t.transferencia_par_id IS NOT NULL THEN 0
    WHEN cat.tipo = 'transferencia'         THEN 0
    WHEN t.metodo = 'transferencia_interna' THEN 0
    ELSE 1
  END AS conta_no_resultado,
  -- Regra 6.4: a data que vale depende do regime.
  ifnull(t.data_caixa, t.data) AS data_efetiva_caixa
FROM transacoes t
JOIN contas c        ON c.conta_id = t.conta_id
LEFT JOIN categorias cat ON cat.categoria_id = t.categoria_id;

-- Saldo por conta. Sempre calculado, nunca guardado.
CREATE VIEW v_saldos AS
SELECT
  c.conta_id,
  c.nome,
  c.tipo,
  c.moeda,
  c.arquivada,
  c.saldo_inicial_centavos,
  c.saldo_inicial_centavos + ifnull((
    SELECT sum(t.valor_centavos) FROM transacoes t WHERE t.conta_id = c.conta_id
  ), 0) AS saldo_centavos,
  (SELECT count(*) FROM transacoes t WHERE t.conta_id = c.conta_id) AS qtd_transacoes
FROM contas c;
