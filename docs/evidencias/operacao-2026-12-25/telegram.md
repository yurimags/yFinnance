# Telegram em 25/12/2026

Inspeção às 13h17–13h20 de Brasília na revisão local `4f3af84`. O deploy ativo de HML correspondeu ao [pacote publicado de 7af9806](../fechamento-2026-12-25/publicacao.json). Nenhuma configuração mudou.

## Bots reais

A Bot API confirmou por `getMe` que são bots distintos. Os dois retornaram em `getWebhookInfo` a configuração esperada para `message` e `callback_query`, com 40 conexões. O resultado é uma observação pontual.

| Ambiente | Webhook exato conferido | Fila | Último erro de entrega ou sincronização reportado |
| --- | --- | --- | --- |
| HML | https://yfinnance-hml.ytech.app.br/api/telegram/webhook | 0 | Nenhum |
| PRD | https://yfinnance.ytech.app.br/api/telegram/webhook | 0 | Nenhum |

## Provas em homologação

- O webhook real rejeitou uma atualização vazia sem segredo e outra com segredo incorreto, ambas com HTTP 401. Com o segredo exclusivo de HML respondeu HTTP 200 à atualização vazia. A chamada veio do executor de teste.
- O [adaptador da aplicação](../../../src/integracoes/telegram.mjs) usou a Bot API real para obter em memória a imagem do próprio bot de HML. Conferimos o formato JPEG, o comprimento do conteúdo e a contagem de bytes informada pelo Telegram. Nenhuma imagem foi gravada.
- O envio sintético por `responder` teve como único destino o próprio bot de HML. O Telegram recusou a entrega com HTTP 403. A fila continuou zerada. Não houve mensagem a terceiro, consulta a conversa, lançamento, cobrança, inferência ou alteração de webhook.
- O [ensaio anterior de HML](../fechamento-2026-12-25/hml.json) registrou uma prévia, zero transações e remoção do titular sintético com transporte simulado. A suíte local cobre confirmação única, repetição e isolamento nos testes [de vínculo](../../../tests/telegram-vinculo.test.mjs) e [de reentrega](../../../tests/telegram-retry-atomico.test.mjs).

## Limite do aceite

A entrega em chat privado real continua pendente. Não foi localizado destino de QA designado no cofre do projeto, nas configurações locais de teste ou nos nomes de configuração do site de HML. Não se deve usar um assinante como destinatário. Com duas contas de teste isoladas, seguir o [roteiro](../lancamento-2026-12-07/telegram-clientes-ia-2026-12-08.md) em HML, testar vínculo, prévia, confirmação, reentrega, isolamento e revogação, depois remover as contas sintéticas e conferir a fila. Não usar IA paga nem Stripe live.
