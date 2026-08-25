-- ===========================================================================
-- TELEGRAM_UPDATES — a idempotência do webhook do assistente.
--
-- ⛔ POR QUE ELA EXISTE, e por que o dedupe que já havia NÃO bastava.
--
-- `entrada_mensagens` já recusa a mesma mensagem duas vezes: `receber` consulta
-- por `(canal, origem_msg_id)` e devolve `duplicada: true`. Isso cobria o long
-- polling, onde o `offset` é o ack e uma reentrega é rara.
--
-- O webhook muda a natureza do problema. O Telegram REENTREGA por padrão:
-- qualquer resposta que não seja 2xx, e qualquer timeout, agenda um reenvio —
-- e a plataforma pode invocar a função duas vezes para a mesma entrega. O que
-- se ganha aqui é uma chave que cobre o que `origem_msg_id` não cobre:
--
--   · o `callback_query` (o toque no botão) NÃO É uma mensagem nova. Ele não
--     tem `message_id` próprio na forma que `origem_msg_id` usa, e uma
--     reentrega dele repetiria a CONFIRMAÇÃO — isto é, lançaria de novo;
--   · uma mensagem que falhou no meio do processamento não deixou linha em
--     `entrada_mensagens`, então o dedupe de lá não a reconhece. O `update_id`
--     reconhece, porque é gravado ANTES do trabalho.
--
-- ⚠️ E ele é gravado antes de propósito. Gravar depois faria a reentrega de uma
-- mensagem que derrubou a função ser processada de novo, e de novo, para
-- sempre — cada tentativa custando uma leitura de IA e um lançamento a mais.
--
-- ===========================================================================
-- ⛔ A CHAVE É O `update_id`, E ELE É DO TELEGRAM
--
-- Mesma decisão que a tabela de eventos do REGISTRO usa para a idempotência da
-- cobrança: reprocessar vira violação de chave primária, e não uma consulta que
-- alguém tem de lembrar de fazer antes. A diferença é o tipo — o Telegram numera
-- `update_id` como inteiro crescente, e não como string com prefixo.
--
-- ⛔ E o nome daquela tabela NÃO é escrito aqui, de propósito. Este arquivo é
-- migration do schema do CLIENTE, e a regra 11 diz que o vocabulário de cobrança
-- não entra nele — inclusive em comentário, porque `comment on table` vira texto
-- DENTRO do banco e viaja no `pg_dump` do assinante. O portão de
-- `tests/cobranca.test.mjs` varre este arquivo inteiro, e ele reprovou aqui: a
-- primeira versão citava a tabela pelo nome.
--
-- ⚠️ `bigint` e não `integer`: o `update_id` é global do bot e só cresce. Um
-- `integer` estouraria em 2.147.483.647, o que parece distante até se lembrar
-- que ele NÃO reinicia e não é por chat.
-- ===========================================================================

create table telegram_updates (
  update_id     bigint primary key check (update_id > 0),

  -- O que este update virou, para que a tabela sirva de trilha e não só de
  -- trava. Sem isto, "por que esta mensagem não apareceu?" não teria resposta
  -- neste banco — e a resposta mais comum é `remetente_desconhecido`.
  --
  -- ⛔ Lista fechada, e `ignorado` é um desfecho legítimo e não uma falha:
  -- mensagem de estranho é ignorada EM SILÊNCIO de propósito (responder "não
  -- autorizado" confirmaria a um desconhecido que o bot existe).
  desfecho      text not null
                check (desfecho in ('recebida', 'toque', 'ignorado', 'sem_interesse', 'erro')),

  -- ⛔ NENHUMA PII AQUI (regra 10). Nem texto da mensagem, nem id de chat, nem
  -- nome de quem mandou. O conteúdo mora em `entrada_mensagens`, que é do dono
  -- e some com o schema dele; esta tabela é só a trava e o carimbo.
  --
  -- ⚠️ `entrada_id` é a ponte para o conteúdo, e é `null` quando não houve
  -- conteúdo a guardar (ignorado, toque, sem interesse). Sem FK de propósito:
  -- uma entrada excluída não pode ressuscitar o direito de reprocessar o
  -- update, e `on delete set null` faria exatamente isso.
  entrada_id    bigint,

  recebido_em   text not null
);

create index idx_telegram_updates_recebido on telegram_updates (recebido_em);

comment on table telegram_updates is
  'A idempotência do webhook do Telegram. A PK é o update_id do próprio '
  'Telegram: reprocessar é violação de chave primária. Sem PII — o conteúdo '
  'mora em entrada_mensagens.';
