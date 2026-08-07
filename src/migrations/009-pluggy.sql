-- 009-pluggy.sql — Fase 5: staging da Pluggy (Open Finance).
--
-- ⚠️ AVISO QUE NÃO PODE SUMIR DAQUI: ativar a Pluggy faz os dados financeiros
-- TRANSITAREM E FICAREM ARMAZENADOS na infraestrutura da Pluggy. Isso
-- CONTRARIA o requisito de "tudo local" deste projeto. É por isso que a
-- integração é opt-in e nasce DESLIGADA (`pluggy_ativo = '0'`, migration 002).
--
-- A decisão de schema que importa:
--
--   O QUE VEM DA PLUGGY NÃO ENTRA EM `transacoes`. Entra em `pluggy_staging`,
--   e de lá passa pela MESMA pré-visualização e pelo MESMO dedupe dos
--   importadores de arquivo, com confirmação minha.
--
-- Sem a staging, um `POSTED` que mudou de valor sobrescreveria em silêncio um
-- lançamento que eu já tinha conferido.

-- Mapeamento conta da Pluggy → conta local. É meu, é explícito, e sem ele
-- nada é importado: adivinhar qual conta local corresponde a qual conta remota
-- é a forma mais fácil de misturar o extrato de duas contas.
CREATE TABLE pluggy_contas (
  pluggy_conta_id   INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id        TEXT    NOT NULL UNIQUE,
  conta_id          INTEGER REFERENCES contas (conta_id) ON DELETE RESTRICT,
  nome_remoto       TEXT    NOT NULL DEFAULT '',
  tipo_remoto       TEXT    NOT NULL DEFAULT '',
  numero_mascarado  TEXT    NOT NULL DEFAULT '',
  saldo_remoto_centavos INTEGER,
  visto_em          TEXT    NOT NULL
) STRICT;

CREATE TABLE pluggy_sincronizacoes (
  sincronizacao_id INTEGER PRIMARY KEY AUTOINCREMENT,
  iniciada_em      TEXT    NOT NULL,
  concluida_em     TEXT,
  janela_inicio    TEXT,
  janela_fim       TEXT,
  contas_vistas    INTEGER NOT NULL DEFAULT 0,
  itens_recebidos  INTEGER NOT NULL DEFAULT 0,
  itens_novos      INTEGER NOT NULL DEFAULT 0,
  itens_alterados  INTEGER NOT NULL DEFAULT 0,
  erro             TEXT,
  observacao       TEXT    NOT NULL DEFAULT ''
) STRICT;

CREATE TABLE pluggy_staging (
  staging_id       INTEGER PRIMARY KEY AUTOINCREMENT,
  sincronizacao_id INTEGER NOT NULL REFERENCES pluggy_sincronizacoes (sincronizacao_id) ON DELETE RESTRICT,

  -- Identidade da transação na Pluggy. É o que permite reconhecer a MESMA
  -- transação quando ela volta com status diferente.
  pluggy_id        TEXT    NOT NULL UNIQUE,
  account_id       TEXT    NOT NULL,
  conta_id         INTEGER REFERENCES contas (conta_id) ON DELETE RESTRICT,

  data             TEXT    NOT NULL CHECK (data GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  descricao        TEXT    NOT NULL,
  valor_centavos   INTEGER NOT NULL,

  -- PENDING vira POSTED, e o valor pode mudar junto. `status_anterior` guarda
  -- o que era, para a tela poder mostrar o que mudou.
  status           TEXT    NOT NULL CHECK (status IN ('PENDING', 'POSTED')),
  status_anterior  TEXT    CHECK (status_anterior IS NULL OR status_anterior IN ('PENDING', 'POSTED')),
  valor_anterior_centavos INTEGER,

  hash_dedupe      TEXT    NOT NULL,
  situacao         TEXT    NOT NULL DEFAULT 'pendente'
                           CHECK (situacao IN ('pendente', 'importada', 'ignorada')),
  transacao_id     INTEGER REFERENCES transacoes (transacao_id) ON DELETE RESTRICT,

  -- O JSON cru, como veio. Quando o formato mudar, é aqui que dá para conferir
  -- o que foi recebido de verdade em vez de reconstruir por memória.
  bruto            TEXT    NOT NULL,

  visto_em         TEXT    NOT NULL,
  atualizado_em    TEXT    NOT NULL
) STRICT;

CREATE INDEX idx_pluggy_staging_situacao ON pluggy_staging (situacao, data DESC);
CREATE INDEX idx_pluggy_staging_conta ON pluggy_staging (conta_id, data DESC);
CREATE INDEX idx_pluggy_staging_sinc ON pluggy_staging (sincronizacao_id);

INSERT INTO configuracoes (chave, valor, tipo, descricao, atualizado_em) VALUES
  ('pluggy_ultima_sincronizacao', '', 'texto',
   'Instante da última sincronização bem-sucedida com a Pluggy',
   strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),

  ('pluggy_dias_janela', '30', 'inteiro',
   'Quantos dias para trás pedir a cada sincronização. A Pluggy atualiza apenas os últimos ~7 dias após a conexão inicial; a folga cobre transição PENDING → POSTED',
   strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));
