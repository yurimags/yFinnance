-- 010-assistente.sql — Fase 7: caixa de entrada do assistente (Telegram).
--
-- ⚠️ AVISO QUE NÃO PODE SUMIR DAQUI: o assistente é a ÚNICA parte deste app
-- que fala com a internet. Ele nasce DESLIGADO (`assistente_ativo = '0'`), e
-- sem token configurado nenhum byte sai desta máquina. O servidor HTTP
-- continua escutando só em 127.0.0.1 — o bot é cliente de saída, e não abre
-- porta nenhuma para fora (restrição 2.2 preservada).
--
-- As três decisões de schema que importam:
--
--   1. MENSAGEM NÃO É LANÇAMENTO. O que chega do Telegram entra em
--      `entrada_mensagens` e fica lá até virar transação — pelo mesmo caminho
--      de sempre (`transacoes.criar`), com as mesmas validações. É a mesma
--      escolha da `pluggy_staging` da migration 009, pelo mesmo motivo: o que
--      vem de fora não escreve direto na tabela que eu confiro.
--
--   2. A TRANSAÇÃO GUARDA `origem = 'manual'`, não uma origem nova. O CHECK de
--      `transacoes.origem` está na migration 003 e, em SQLite, mudar um CHECK
--      exige RECRIAR a tabela — reescrever a tabela central do app para
--      registrar por qual tela eu digitei é risco desproporcional ao ganho. A
--      procedência fica onde ela é de fato útil: nesta tabela (que aponta para
--      a transação) e no log de auditoria, cujo `contexto` diz "assistente".
--
--   3. `origem_msg_id` É ÚNICO POR CANAL. O Telegram REENTREGA a mesma
--      mensagem quando o `getUpdates` é interrompido antes do ack — é
--      comportamento documentado, não falha. Sem esta UNIQUE, cada queda de
--      conexão viraria um lançamento duplicado, e duplicata de dinheiro é o
--      defeito mais caro que este app pode ter.

CREATE TABLE entrada_mensagens (
  entrada_id        INTEGER PRIMARY KEY AUTOINCREMENT,

  canal             TEXT    NOT NULL DEFAULT 'telegram'
                            CHECK (canal IN ('telegram', 'whatsapp', 'manual')),
  -- Identificador da mensagem NO CANAL. É a chave do dedupe.
  origem_msg_id     TEXT    NOT NULL,
  -- Quem mandou. Serve para recusar mensagem de estranho que descubra o bot.
  remetente         TEXT    NOT NULL DEFAULT '',

  tipo              TEXT    NOT NULL
                            CHECK (tipo IN ('texto', 'foto', 'audio', 'documento')),
  -- O texto como chegou (legenda, no caso de foto). Nunca é reescrito: é a
  -- prova do que eu mandei, e é o que me deixa conferir a leitura do parser.
  texto             TEXT    NOT NULL DEFAULT '',
  -- Transcrição/leitura da imagem, quando houve. Separado de `texto` de
  -- propósito: misturar o que EU escrevi com o que a MÁQUINA leu apaga a
  -- diferença entre dado e palpite.
  leitura           TEXT    NOT NULL DEFAULT '',
  -- 'regras' ou 'ia'. Sem isto não dá para saber, olhando a linha, se o valor
  -- veio de um regex ou de um modelo — e a confiança devida a cada um é
  -- diferente.
  leitor            TEXT    NOT NULL DEFAULT 'regras',

  -- O que o parser entendeu. NULL enquanto não entendeu.
  valor_centavos    INTEGER,
  data_sugerida     TEXT,
  descricao         TEXT    NOT NULL DEFAULT '',
  categoria_id      INTEGER REFERENCES categorias (categoria_id) ON DELETE SET NULL,
  conta_id          INTEGER REFERENCES contas (conta_id) ON DELETE SET NULL,
  metodo            TEXT,
  parcelas          INTEGER NOT NULL DEFAULT 1 CHECK (parcelas >= 1),
  -- 0..100. É a confiança do PARSER, não do modelo: quanto dele foi lido da
  -- mensagem e quanto foi assumido por padrão.
  confianca         INTEGER NOT NULL DEFAULT 0 CHECK (confianca BETWEEN 0 AND 100),

  situacao          TEXT    NOT NULL DEFAULT 'pendente'
                            CHECK (situacao IN ('pendente', 'lancada', 'descartada', 'erro')),
  erro              TEXT    NOT NULL DEFAULT '',

  -- Preenchido quando vira lançamento. ON DELETE SET NULL, e não CASCADE:
  -- apagar o lançamento não pode apagar a prova de que ele existiu.
  transacao_id      INTEGER REFERENCES transacoes (transacao_id) ON DELETE SET NULL,

  recebida_em       TEXT    NOT NULL,
  processada_em     TEXT,

  -- Caminho do anexo em dados/anexos/, quando houve foto. O arquivo fica no
  -- disco, não no banco: um .db que engorda com JPEG estraga o backup de 24 h.
  anexo             TEXT    NOT NULL DEFAULT '',

  CHECK (situacao <> 'lancada' OR transacao_id IS NOT NULL)
) STRICT;

CREATE UNIQUE INDEX idx_entrada_msg ON entrada_mensagens (canal, origem_msg_id);
CREATE INDEX idx_entrada_situacao ON entrada_mensagens (situacao, recebida_em DESC);
CREATE INDEX idx_entrada_transacao ON entrada_mensagens (transacao_id);

-- ---------------------------------------------------------------------------
-- Memória de categorização
-- ---------------------------------------------------------------------------
--
-- Quando eu corrijo a categoria de uma mensagem, a correção vira regra. É o
-- que faz "Uber" cair em Transporte na segunda vez sem nenhum modelo e sem
-- nenhuma chamada de rede.
--
-- A chave é o termo NORMALIZADO (minúsculo, sem acento, sem número): o extrato
-- escreve "UBER   *TRIP 4471", "Uber* Trip" e "uber trip help.uber" para a
-- mesma coisa.
CREATE TABLE categorizacao_aprendida (
  termo             TEXT    NOT NULL PRIMARY KEY,
  categoria_id      INTEGER NOT NULL REFERENCES categorias (categoria_id) ON DELETE CASCADE,
  acertos           INTEGER NOT NULL DEFAULT 1 CHECK (acertos >= 0),
  atualizado_em     TEXT    NOT NULL
) STRICT;

-- Configuração do assistente. Fica em `configuracoes` como todo o resto.
-- O TOKEN NÃO ENTRA AQUI: ele vive no .env, que é gitignorado. Segredo em
-- banco é segredo que entra no backup e na exportação JSON.
-- `strftime` e não `datetime('now')`: o CHECK de `configuracoes.atualizado_em`
-- (migration 001) exige o 'T' entre data e hora, e `datetime` devolve espaço.
INSERT INTO configuracoes (chave, valor, tipo, descricao, atualizado_em) VALUES
  ('assistente_ativo', '0', 'booleano',
   'Liga o assistente do Telegram. Exige TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID no .env.',
   strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ('assistente_conta_padrao', '', 'texto',
   'ID da conta usada quando a mensagem não diz de qual conta saiu o dinheiro.',
   strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ('assistente_lancar_direto', '0', 'booleano',
   'Com 1, mensagem de alta confiança vira lançamento sem revisão. Com 0, tudo espera na caixa de entrada.',
   strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  -- Ponteiro do `getUpdates`. Vive aqui e não em memória porque, sem ele, cada
  -- reinício do app reprocessaria as mensagens das últimas 24 h — o dedupe
  -- impediria a duplicata, mas as fotos seriam baixadas de novo.
  ('assistente_offset', '0', 'inteiro',
   'Último update_id confirmado no Telegram. Interno; não mexa à mão.',
   strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ('assistente_ia', '0', 'booleano',
   'Usa a Claude API para ler foto de nota e categorizar. Exige ANTHROPIC_API_KEY no .env. Com 0, nada sai desta máquina.',
   strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));
