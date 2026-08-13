-- 012-autenticacao.sql — Fase 8: contas de usuário, com refresh token rotativo.
--
-- Este app nasceu de UM dono numa máquina, e a identidade era um token gerado
-- por inicialização, passado no fragmento da URL. Isso é adequado para um app
-- local e insuficiente para um produto: não há quem, não há senha, não há como
-- revogar, não há como ter dois.
--
-- As decisões que importam:
--
--   1. SENHA NUNCA É GUARDADA. Fica o `scrypt` dela, com sal por usuário. O
--      `scrypt` é KDF de memória alta (nativo em `node:crypto`, sem
--      dependência) e os parâmetros ficam GRAVADOS na linha — sem isso, subir
--      o custo no futuro invalidaria toda senha já cadastrada, porque não
--      haveria como saber com que parâmetros cada hash foi feito.
--
--   2. O REFRESH TOKEN É GUARDADO COMO HASH, não em claro. Um vazamento do
--      arquivo .db não pode virar sessão ativa. `sha256` basta aqui, e é o
--      certo: o token é aleatório de 256 bits, então não há dicionário a
--      montar e um KDF lento só puniria o servidor a cada renovação.
--
--   3. ROTAÇÃO COM FAMÍLIA. Cada uso do refresh emite um novo e marca o
--      anterior como usado. Se um token JÁ USADO aparecer de novo, ou ele foi
--      roubado ou foi clonado — e nos dois casos a resposta é revogar a
--      FAMÍLIA inteira, derrubando o legítimo junto. É a detecção de reuso do
--      RFC 6819 §5.2.2.3, e é o que torna o roubo de refresh detectável em vez
--      de silencioso.
--
--   4. O ACCESS TOKEN NÃO TEM TABELA. Ele é curto (15 min), assinado em
--      memória e verificado sem tocar o banco — é isso que o torna barato. Quem
--      é revogável é a sessão, e revogar corta a renovação: no pior caso o
--      acesso morre em 15 minutos.
--
-- ⚠️ Os dados ainda são de UM dono: nenhuma tabela de domínio tem `usuario_id`
-- e nenhuma consulta filtra por dono. Enquanto isso for verdade, criar um
-- segundo usuário dá a ele acesso aos MESMOS dados. É por isso que o cadastro
-- é bloqueado depois do primeiro (ver `auth.mjs`) — a barreira está no código,
-- e o isolamento por linha é a fase seguinte.

CREATE TABLE usuarios (
  usuario_id        INTEGER PRIMARY KEY AUTOINCREMENT,
  -- Guardado em minúsculas: e-mail não diferencia caixa na parte do domínio, e
  -- na prática nenhum provedor diferencia na parte local. Sem normalizar,
  -- "Yuri@x.com" e "yuri@x.com" seriam duas contas.
  email             TEXT    NOT NULL UNIQUE CHECK (email = lower(email) AND email LIKE '%_@_%._%'),
  nome              TEXT    NOT NULL DEFAULT '',

  senha_hash        TEXT    NOT NULL,
  senha_sal         TEXT    NOT NULL,
  -- Parâmetros do scrypt usados NESTE hash. Ver decisão 1.
  senha_params      TEXT    NOT NULL DEFAULT 'scrypt:16384:8:1:64',

  papel             TEXT    NOT NULL DEFAULT 'dono' CHECK (papel IN ('dono', 'membro')),
  ativo             INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),

  -- Freio de força bruta. `bloqueado_ate` é ISO; nulo = não bloqueado.
  falhas_seguidas   INTEGER NOT NULL DEFAULT 0 CHECK (falhas_seguidas >= 0),
  bloqueado_ate     TEXT,

  ultimo_acesso_em  TEXT,
  criado_em         TEXT    NOT NULL,
  atualizado_em     TEXT    NOT NULL
) STRICT;

CREATE TABLE sessoes (
  sessao_id         INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id        INTEGER NOT NULL REFERENCES usuarios (usuario_id) ON DELETE CASCADE,

  -- Todas as renovações de um mesmo login compartilham a família. É ela que é
  -- revogada em bloco quando um token usado reaparece.
  familia           TEXT    NOT NULL,
  token_hash        TEXT    NOT NULL UNIQUE,

  criado_em         TEXT    NOT NULL,
  expira_em         TEXT    NOT NULL,
  -- Marcado na renovação. Token com `usado_em` que volta a aparecer é reuso.
  usado_em          TEXT,
  revogada_em       TEXT,
  motivo            TEXT    NOT NULL DEFAULT '',

  -- Diagnóstico: "de onde entrei". Nunca usado para autorizar — IP e user
  -- agent são informados pelo cliente e não provam nada.
  user_agent        TEXT    NOT NULL DEFAULT '',
  ip                TEXT    NOT NULL DEFAULT ''
) STRICT;

CREATE INDEX idx_sessoes_usuario ON sessoes (usuario_id, criado_em DESC);
CREATE INDEX idx_sessoes_familia ON sessoes (familia);
CREATE INDEX idx_sessoes_validade ON sessoes (expira_em);
