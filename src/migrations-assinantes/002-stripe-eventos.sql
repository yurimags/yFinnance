-- 002-stripe-eventos.sql — o livro dos eventos já processados.
--
-- ⛔ ESTA TABELA É A GARANTIA DE IDEMPOTÊNCIA, e a garantia é a CHAVE PRIMÁRIA,
-- não um `SELECT` antes do `INSERT`.
--
-- A diferença não é estilo. Dois webhooks do mesmo evento chegando ao mesmo
-- tempo — e o Stripe reenvia, então isso não é hipótese — fariam os dois
-- `SELECT` responderem "não existe" antes de qualquer um dos dois gravar. O
-- efeito seria aplicado DUAS vezes. Com a PK, o segundo `INSERT` levanta
-- `SQLITE_CONSTRAINT` e a transação inteira dele volta atrás. Quem perde a
-- corrida não faz nada, que é exatamente o que se quer.
--
-- É por isso que o evento e o efeito ficam na MESMA transação: gravar o evento
-- fora dela deixaria a janela em que o evento consta como processado e o efeito
-- não aconteceu — e essa janela não se recupera, porque o Stripe não reenvia o
-- que respondeu 200.
--
-- ## Por que aqui, e não no banco do cliente
--
-- Mesmo motivo da tabela `assinantes` (ver o cabeçalho de 001): o vocabulário
-- de cobrança não entra no `financas.db` de ninguém. Um `evt_…` do Stripe
-- dentro do banco financeiro do cliente entraria em todo backup e em toda
-- exportação JSON dele — é a regra 11 do README.
--
-- ## O que ela NÃO guarda
--
-- O corpo do evento. Ele traz e-mail, identificador de cliente e, conforme o
-- tipo, os quatro últimos dígitos do cartão. Guardar o corpo cru transformaria
-- este arquivo num depósito de PII que ninguém pediu, e para quê: o efeito já
-- foi aplicado na linha do assinante, e a fonte de verdade do histórico é o
-- Stripe. O que fica é o mínimo para responder "já vi este evento?" e, quando
-- algo der errado, "quando, de que tipo, e sobre quem".

CREATE TABLE stripe_eventos (
  -- O `evt_…` do Stripe, EXATAMENTE como veio. É a chave primária, e é a
  -- garantia — ver o cabeçalho. `TEXT PRIMARY KEY` numa tabela STRICT já é
  -- único e não-nulo; o CHECK acrescenta a FORMA, para que uma string vazia ou
  -- um identificador de outro fornecedor não ocupe a chave em silêncio.
  event_id      TEXT PRIMARY KEY
                CHECK (length(event_id) BETWEEN 4 AND 255 AND substr(event_id, 1, 4) = 'evt_'),

  -- O tipo (`invoice.payment_failed`, …). Guardado como TEXTO LIVRE de
  -- propósito, sem CHECK contra uma lista: a lista de tipos que este app TRATA
  -- vive em `integracoes/stripe.mjs` e muda com o código, e um CHECK aqui faria
  -- um tipo novo — que o app decide ignorar — ser RECUSADO pelo banco. Recusar
  -- o registro do ignorado devolveria erro ao Stripe, e ele reenviaria para
  -- sempre exatamente aquilo que já decidimos não tratar.
  tipo          TEXT NOT NULL,

  -- O `created` do evento, em ISO. Mesma unidade de `assinantes.ultimo_evento_em`,
  -- e é o que permite auditar "chegou fora de ordem" depois do fato.
  evento_em     TEXT NOT NULL,

  -- Sobre qual assinante o efeito caiu. NULL quando o evento foi ignorado, ou
  -- quando não foi possível associá-lo a ninguém — e essas duas situações
  -- precisam ser distinguíveis, que é o que `aplicado` faz.
  tenant        TEXT,

  -- 0 = registrado e nada feito (tipo não tratado, ou nenhum assinante casou).
  -- 1 = o efeito foi aplicado na mesma transação que gravou esta linha.
  aplicado      INTEGER NOT NULL DEFAULT 0 CHECK (aplicado IN (0, 1)),

  -- Por que não aplicou. Texto curto e NOSSO — nunca o corpo do evento, nunca
  -- mensagem do Stripe com dado do cliente dentro.
  motivo        TEXT,

  -- Quando NÓS processamos. Diferente de `evento_em`, e a diferença é o atraso
  -- de entrega: numa reentrega de horas, os dois se afastam, e é assim que se
  -- descobre que a fila do Stripe estava represada.
  processado_em TEXT NOT NULL,

  -- Aplicado sem assinante é estado incoerente: o efeito cai em alguém.
  CHECK (aplicado = 0 OR tenant IS NOT NULL)
) STRICT;

-- Para responder "o que aconteceu com este assinante?" sem varrer a tabela.
CREATE INDEX idx_stripe_eventos_tenant ON stripe_eventos (tenant, processado_em);
