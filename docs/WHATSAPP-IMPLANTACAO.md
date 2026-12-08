# Implantação do WhatsApp no lote da Vercel

Integre o commit da branch `codex/whatsapp-plus` ao candidato do lote e confirme o SHA final. O canal vem desligado quando `YF_WHATSAPP_MODO` está ausente. A apresentação no app exige configuração completa e `YF_WHATSAPP_EXIBIR=1`. Esse valor registra o aceite operacional do ambiente.

## Configuração por ambiente

| Configuração | Homologação | Produção |
| --- | --- | --- |
| `YF_AMBIENTE` | `homologacao`, inclusive se o projeto Vercel de hml estiver no contexto Production | `producao` explícito, em contexto de produção |
| `YF_WHATSAPP_MODO` | `teste` | `producao` |
| `YF_WHATSAPP_WABA_ID`, `YF_WHATSAPP_ACCOUNT_ID`, `YF_WHATSAPP_PERFIL` | ID da WABA de teste, ID do número de teste, número de teste em dígitos | IDs comerciais aprovados e número comercial em dígitos |
| `YF_WHATSAPP_TESTE_DESTINATARIOS` | Lista separada por vírgulas com telefones ou BSUIDs de teste autorizados. Para a variação histórica do nono dígito brasileiro, use o par explícito `recebido:cadastrado` da mesma linha móvel | Ausente |
| `YF_WHATSAPP_APP_SECRET`, `YF_WHATSAPP_VERIFY_TOKEN`, `YF_WHATSAPP_ACCESS_TOKEN` | Segredos próprios do app e do callback de teste | Segredos próprios do app comercial e token de usuário do sistema |
| `YF_META_GRAPH_VERSAO` | Versão Graph suportada para o app de teste | Versão Graph suportada e validada para o app comercial |

Guarde os segredos no ambiente da Vercel correspondente. Use o banco sintético, o callback e os ativos da Meta exclusivos de hml. Confira o banco, app, WABA e número juntos antes de configurar `/api/whatsapp/webhook`. O callback precisa aceitar o GET de verificação e os POSTs assinados da Meta. Inscreva o campo `messages` e confira o app inscrito na WABA. [Variáveis sensíveis na Vercel](https://vercel.com/docs/environment-variables/sensitive-environment-variables) · [Webhook da Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint)

## Sequência de publicação

1. Confira o banco de destino e as migrations pendentes do lote. Em banco já migrado, use o fluxo operacional `npm run migrar:frota -- --json` com o perfil de provisionamento e `YF_DIR_BACKUPS` para o resguardo. O executor aplica `src/migrations-pg/registro/015-whatsapp-entregas.sql` e grava o checksum no registro. Confira o resguardo, RLS forçada na tabela de aliases, permissões do papel de runtime e saúde do candidato. A migration do WhatsApp é aditiva e dispensa alteração nos schemas dos assinantes.
2. Na homologação autorizada, use o candidato do lote com WABA e destino de teste autorizados. Valide desafio, assinatura, isolamento, Plus, downgrade, revogação, texto, imagem, PDF, confirmação, histórico e reentrega. Para comprovar a resposta da Meta, correlacione `delivered` ou `read`, veja a resposta no chat e abra o link de importação enviado pelo bot. O `130497` da prova anterior exige resolução pelo canal oficial da Meta. Um HTTP 2xx de envio confirma aceite da API. [Histórico de testes](ETAPA-4-WHATSAPP-INSTAGRAM.md) · [Status da Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/status)
3. Só inclua o WhatsApp ativo no lote após a prova real e a aprovação dos ativos comerciais. Prepare as variáveis do mesmo candidato que inclui as outras mudanças, confira o ambiente de produção e publique o lote uma vez. Se a prova estiver pendente, o mesmo código pode acompanhar o lote com o canal desligado. [Promoção de deploy na Vercel](https://vercel.com/docs/deployments/promoting-a-deployment)
4. Se precisar desligar a integração após o corte, remova `YF_WHATSAPP_MODO` e `YF_WHATSAPP_EXIBIR` do ambiente alvo e publique o candidato do lote com o canal desligado. Preserve a migration e o histórico financeiro. Antes de usar um deploy anterior ao lote, confira se essa revisão aceita o histórico de migrations do banco.

O registro técnico guarda hashes dos IDs, estado e código de erro. As prévias e os lançamentos ficam no schema do assinante. Em produção, o vínculo exige BSUID. Um vínculo que só conhece o telefone precisa ser refeito por convite autenticado, preservando o histórico. A revogação impede novas gravações do chat. A Meta pode concluir o envio de uma resposta que já estava em trânsito no momento da revogação. Se houver falha de rede após a Meta aceitar a resposta e uma reentrega chegar antes do status, o aviso do chat pode ser repetido. A prévia e o lançamento continuam protegidos contra duplicação.

Para repetir a prova local com banco sintético, execute `npm test -- tests/whatsapp-transporte.test.mjs tests/meta-vinculo.test.mjs tests/telegram-vinculo.test.mjs tests/canal-entrada.test.mjs tests/mais.test.mjs tests/casca.test.mjs`. Use evidência sanitizada na validação do app e do webhook.
