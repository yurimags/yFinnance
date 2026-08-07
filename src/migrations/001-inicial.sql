-- 001-inicial.sql
--
-- Fase 0. Estabelece as convenções que TODA migration posterior segue:
--
--   * dinheiro é INTEGER de centavos, nunca REAL (restrição 2.4);
--   * data é TEXT "YYYY-MM-DD" validada por GLOB no próprio schema (4.2);
--   * instante é TEXT ISO 8601 em UTC, também validado por GLOB;
--   * todo enum tem CHECK — o banco recusa valor inválido mesmo com bug no
--     código, que é exatamente o ponto da secao 4.2.
--
-- Esta migration ainda NÃO cria contas/transacoes/faturas: esse é o escopo da
-- Fase 1, e criar tabela antes do useCase que a preenche é dívida disfarçada
-- de progresso.

CREATE TABLE configuracoes (
  chave          TEXT    PRIMARY KEY,
  valor          TEXT    NOT NULL,
  tipo           TEXT    NOT NULL
                         CHECK (tipo IN ('texto', 'inteiro', 'booleano', 'data', 'json')),
  descricao      TEXT    NOT NULL,
  atualizado_em  TEXT    NOT NULL
                         CHECK (atualizado_em GLOB
                           '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*')
) STRICT;

-- STRICT (SQLite 3.37+) faz o banco recusar o tipo errado na coluna em vez de
-- aplicar a afinidade de tipo e converter em silêncio. Sem STRICT, um
-- INSERT de 12.5 numa coluna INTEGER é aceito e vira 12.5 — o "número errado
-- em silêncio" que este projeto recusa por princípio.

CREATE TABLE _saude (
  id              INTEGER PRIMARY KEY CHECK (id = 1),
  criado_em       TEXT    NOT NULL
                          CHECK (criado_em GLOB
                            '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*'),
  ultima_abertura TEXT
) STRICT;

INSERT INTO _saude (id, criado_em) VALUES (1, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'));
