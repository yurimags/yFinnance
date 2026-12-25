# Telegram em HML, segunda verificação de 25/12/2026

Às 16h53 de Brasília, revisão local `bd39659`, a Bot API real aceitou duas operações de saída para o próprio bot de homologação. O teste exercitou diretamente a API externa. Não alterou o adaptador nem a configuração do bot.

1. Conferimos `getMe`, a correspondência do identificador do bot com o token de HML e o endereço exato `https://yfinnance-hml.ytech.app.br/api/telegram/webhook` por `getWebhookInfo`. O método `getMyCommands` retornou lista vazia. A consulta opcional `getMySettings` não foi aceita e não serviu como prova de permissões.
2. Enviamos um rascunho sintético ao próprio bot via `sendMessageDraft`. Após a primeira sonda, a rodada medida enviou um novo rascunho e o atualizou sob o mesmo identificador. Ambas as respostas trouxeram `ok=true` e `result=true` em 644 e 637 ms, respectivamente. São tempos de resposta da Bot API.
3. Ao final, a fila estava vazia e o Telegram não reportou erro de entrega. Nenhum envio a terceiros, acesso a sessão pessoal, cobrança, uso de IA ou lançamento financeiro ocorreu.

## Limite da evidência

O [rascunho do Telegram](https://core.telegram.org/bots/api#sendmessagedraft) expira em 30 segundos. A aceitação pela API não comprova visualização nem persistência. O [ensaio anterior](telegram.md) obteve HTTP 403 no envio permanente ao próprio bot. Não repetimos essa tentativa.

A [prova antiga em chat privado](../../ETAPA-2-IA-TELEGRAM.md#validação-no-chat-real-e-no-app) usou um alias temporário e um titular sintético. Ela não designa um chat reutilizável. O [roteiro de dois titulares](../lancamento-2026-12-07/telegram-clientes-ia-2026-12-08.md) continua sem dois destinos de QA autorizados. O [servidor de teste do Telegram](https://core.telegram.org/bots/features#dedicated-test-environment) requer conta e bot próprios, separados do bot HML conectado ao serviço normal.

O aceite de entrega privada permanece aberto. Com dois chats exclusivos de QA, testar em HML o vínculo individual, a entrega e confirmação de prévia, a reentrega sem duplicação, a separação de titulares e a revogação. Remover os dados sintéticos e conferir a fila. Manter custo zero, sem usar contas pessoais ou de clientes.
