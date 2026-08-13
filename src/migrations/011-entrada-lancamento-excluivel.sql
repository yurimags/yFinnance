-- 011-entrada-lancamento-excluivel.sql — corrige um CHECK da migration 010.
--
-- O DEFEITO, e como ele apareceu:
--
--   A 010 criou `entrada_mensagens` com
--
--     CHECK (situacao <> 'lancada' OR transacao_id IS NOT NULL)
--
--   querendo dizer "mensagem lançada aponta para o lançamento". A intenção
--   está certa NO INSTANTE da confirmação e errada para sempre depois: a
--   coluna é `ON DELETE SET NULL`, então excluir o lançamento zera o
--   `transacao_id` — e o CHECK, que é reavaliado nesse UPDATE implícito,
--   REPROVA. O resultado é que `DELETE FROM transacoes` respondia
--
--     CHECK constraint failed: situacao <> 'lancada' OR transacao_id IS NOT NULL
--
--   e o lançamento ficava IMPOSSÍVEL de excluir. Um lançamento que entrou pelo
--   assistente virava permanente — o oposto do que o app promete, e um jeito
--   silencioso de o total do mês nunca mais poder ser corrigido.
--
--   Foi encontrado ao excluir, pela tela, um lançamento de teste. Nenhum teste
--   de unidade pegaria: eles confirmam a mensagem e conferem o total, e nunca
--   voltam atrás. É a diferença entre "o caminho feliz funciona" e "o caminho
--   inteiro funciona".
--
-- A CORREÇÃO: o CHECK sai. `situacao = 'lancada'` passa a significar "esta
-- mensagem VIROU um lançamento", que é um fato histórico e continua verdadeiro
-- depois de o lançamento ser excluído. `transacao_id IS NULL` junto de
-- `lancada` passa a ser o registro legítimo de "o lançamento foi excluído
-- depois" — e a tela diz isso, em vez de fingir que ele ainda existe.
--
-- Em SQLite não se remove um CHECK: a tabela é recriada. O procedimento é o
-- recomendado pela documentação (tabela nova, cópia, troca), e as chaves
-- estrangeiras ficam desligadas durante o passo — o runner já roda cada
-- migration dentro de uma transação.

PRAGMA foreign_keys = OFF;

CREATE TABLE entrada_mensagens_nova (
  entrada_id        INTEGER PRIMARY KEY AUTOINCREMENT,

  canal             TEXT    NOT NULL DEFAULT 'telegram'
                            CHECK (canal IN ('telegram', 'whatsapp', 'manual')),
  origem_msg_id     TEXT    NOT NULL,
  remetente         TEXT    NOT NULL DEFAULT '',

  tipo              TEXT    NOT NULL
                            CHECK (tipo IN ('texto', 'foto', 'audio', 'documento')),
  texto             TEXT    NOT NULL DEFAULT '',
  leitura           TEXT    NOT NULL DEFAULT '',
  leitor            TEXT    NOT NULL DEFAULT 'regras',

  valor_centavos    INTEGER,
  data_sugerida     TEXT,
  descricao         TEXT    NOT NULL DEFAULT '',
  categoria_id      INTEGER REFERENCES categorias (categoria_id) ON DELETE SET NULL,
  conta_id          INTEGER REFERENCES contas (conta_id) ON DELETE SET NULL,
  metodo            TEXT,
  parcelas          INTEGER NOT NULL DEFAULT 1 CHECK (parcelas >= 1),
  confianca         INTEGER NOT NULL DEFAULT 0 CHECK (confianca BETWEEN 0 AND 100),

  situacao          TEXT    NOT NULL DEFAULT 'pendente'
                            CHECK (situacao IN ('pendente', 'lancada', 'descartada', 'erro')),
  erro              TEXT    NOT NULL DEFAULT '',

  -- Sem CHECK amarrando `situacao` a esta coluna. Ver o cabeçalho.
  transacao_id      INTEGER REFERENCES transacoes (transacao_id) ON DELETE SET NULL,

  recebida_em       TEXT    NOT NULL,
  processada_em     TEXT,
  anexo             TEXT    NOT NULL DEFAULT ''
) STRICT;

INSERT INTO entrada_mensagens_nova
  SELECT entrada_id, canal, origem_msg_id, remetente, tipo, texto, leitura, leitor,
         valor_centavos, data_sugerida, descricao, categoria_id, conta_id, metodo, parcelas,
         confianca, situacao, erro, transacao_id, recebida_em, processada_em, anexo
    FROM entrada_mensagens;

DROP TABLE entrada_mensagens;
ALTER TABLE entrada_mensagens_nova RENAME TO entrada_mensagens;

CREATE UNIQUE INDEX idx_entrada_msg ON entrada_mensagens (canal, origem_msg_id);
CREATE INDEX idx_entrada_situacao ON entrada_mensagens (situacao, recebida_em DESC);
CREATE INDEX idx_entrada_transacao ON entrada_mensagens (transacao_id);

PRAGMA foreign_keys = ON;
