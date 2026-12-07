# Beta R5: recuperação da inadimplência pelo Portal real

Prova de 07/12/2026, exclusivamente yTech sandbox `acct_1U5DPz2MjwEX0arv`, `livemode=false`, conta reconfirmada pelo conector. [JSON sanitizado](./cobranca-hospedada-r5-recuperacao.json). O [snapshot de inadimplência e reentrega](./cobranca-hospedada-r5-inadimplencia.md) permanece separado e preservado.

O coordenador informou a operação real por CUA no Portal: **Update payment method / pay open invoice for subscription**, selecionou o radio do cartão de teste **4242** já existente e Continue. O Portal passou a exibir a fatura de21/fevereiro paga, BRL19,90, próximo ciclo21/março, Current Subscription Visa4242. Esta observação de interface pertence ao coordenador; este agente não fez CUA, login, pagamento ou alteração de método.

## Confirmação independente somente leitura

Consulta Stripe às **20:37:41.601 UTC** confirmou os mesmos cliente, assinatura e fatura do episódio de falha:

| Objeto | Resultado |
|---|---|
| Assinatura `sub_1Uk6pL2MjwEX0arvSYyu6B8k` | `active`, `livemode=false` |
| Cliente `cus_Vle7fenUZDqRdI` | Método padrão ainda `pm_1Uk8Kl2MjwEX0arvjFCEsYJ5`, anteriormente confirmado final0341 |
| Método padrão próprio da assinatura | `pm_1Uk83p2MjwEX0arvDfVnjMiK`, cartão4242 conforme CUA do coordenador |
| Fatura `in_1Uk8Nu2MjwEX0arvgAnD5i9y` | `paid`, devidos1990/pagos1990 centavos BRLTEST, `next_payment_attempt=null` |
| PaymentIntent `pi_3Uk8Nw2MjwEX0arv1FiH4Won` | Mesmo PI antes recusado, agora `succeeded`, método4242 acima, `last_payment_error=null` |
| Charge de sucesso | `ch_3Uk8Nw2MjwEX0arv16qTAO39` |

O método do Customer não foi trocado para4242 por inferência: a assinatura tem preferência própria, e o pagamento confirmado usou esse método. O `paid_at=1803239984` usa o relógio simulado do Stripe; os horários abaixo são a emissão/processamento reais em07/dezembro.

Evento real `evt_1Uk8bt2MjwEX0arveJ0c5aMJ`, `invoice.paid`, criado às **20:34:09 UTC**, refere a mesma fatura/cliente/assinatura e retornou `pending_webhooks=0`. O evento `evt_1Uk8bu2MjwEX0arvvlmLG4WE`, `customer.subscription.updated`, criado às20:34:10 UTC, contém `active`; retornou `pending_webhooks=1` na leitura, que não identifica destino pendente.

Consulta Neon guardada às **20:37:16.419 UTC** confirmou tenant `t448c7c39f664e17ddf30d404ab5709ef`, mesmos IDs Stripe, **estado `ativa` e `graca_ate=null`**, sem suspensão/licença/cortesia/retenção. O evento `invoice.paid` aparece uma única vez, `aplicado=1`, `processado_em=20:34:10.208 UTC`. Os demais eventos de recuperação também aparecem aplicados uma vez, sem duplicados no ledger. Não houve renovação manual da graça: o pagamento removeu a janela do estado hospedado.

## Limites e pendências

Esta prova encerra a recuperação do episódio de inadimplência observado; não demonstra esgotamento de todos os retries automáticos nem bloqueio HTTP após três dias reais de graça. A reentrega Netlify do evento anterior foi documentada separadamente. O ledger compartilhado não identifica qual hostname aplicou primeiro. Cancelamento/exclusão da Beta e triagem de reembolso de teste continuam com o coordenador, sem escrita desta frente.

As consultas não imprimiram email, segredo de cliente, URL privada de fatura, credencial, hash de senha ou token. O helper Neon manteve as guardas do projeto de homologação, host, banco, role e combinação exata tenant/cliente/assinatura.
