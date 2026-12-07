# Alfa: clock sandbox e estado hospedado

Consulta em 7 de dezembro de 2026. Evidência estruturada: [cobranca-hospedada-r3-clock.json](./cobranca-hospedada-r3-clock.json).

## Alvo e autorização

O coordenador autorizou somente avançar o clock Alfa já criado, acompanhar a mesma assinatura/cliente/tenant e consultar a homologação. Conta reconfirmada pelo conector `list_available_accounts_or_orgs`: `acct_1U5DPz2MjwEX0arv`, yTech sandbox, `livemode=false`. Nenhum acesso live, nova assinatura/cliente, cobrança real ou exclusão foi executado nesta frente. O clock foi criado pelo coordenador antes desta consulta.

## Estado comprovado antes do avanço

- Assinatura `sub_1Uk6PK2MjwEX0arvursFWCBj`, cliente `cus_Vldggkw0C8xbWA`, `livemode=false`, `status=trialing`.
- Clock `clock_1Uk6mY2MjwEX0arvh6MbyBqJ`, `livemode=false`, `status=ready`, `frozen_time=1796668710`.
- `trial_end=1797876782`; `trial_settings.end_behavior.missing_payment_method=cancel`.
- Método de pagamento padrão da assinatura, `default_source` do cliente e `invoice_settings.default_payment_method` do cliente: todos `null`.
- Homologação Neon: tenant `t0657cc01b31fae988943e82e15518ebd`, estado `ativa`, mesmo cliente/assinatura. Evento `evt_1Uk6PL2MjwEX0arvml8QVrEo`, `checkout.session.completed`, aplicado uma vez, sem motivo de recusa, processado em `2026-12-07T18:13:04.340Z`.

A consulta Stripe foi feita por operações descobertas e detalhadas: `GetSubscriptionsSubscriptionExposedId` com `expand=[test_clock]`, e `GetCustomersCustomer`. Expandir o clock na assinatura permitiu verificar `ready` sem inventar um identificador de operação GET para clocks. A leitura Neon executou o script privado existente `.vercel/conferir-webhooks-r3.mjs`, inspecionado antes: valida projeto/host/usuário esperado e executa somente os dois SELECTs do tenant Alfa. Nenhuma credencial consta desta evidência.

## Limite encontrado no conector

Buscas de criação/leitura/listagem/avanço de `test helpers test clocks`, `test_clocks` e do endpoint de avanço retornaram somente `PostTestHelpersTestClocks` ou resultados irrelevantes. A operação de avanço não foi descoberta. As ferramentas exigem um operation ID retornado por busca; não foi inferido ID nem usado o endpoint de criação como substituto. Nenhuma credencial foi extraída para contornar o limite.

Foi informado ao coordenador que o clock está pronto para o avanço legítimo pelo [Dashboard sandbox da conta](https://dashboard.stripe.com/acct_1U5DPz2MjwEX0arv/test/billing/subscriptions/simulations), até `1797876783` (`2026-12-21T18:13:03Z`), um segundo depois do fim do trial. Este agente não usou CUA.

## Estado comprovado após avanço no Dashboard

O coordenador avançou o clock pelo Dashboard. GET autoritativo posterior confirmou `frozen_time=1797878310` (`2026-12-21T18:38:30Z`), `ready`, mesmos IDs de clock, cliente e assinatura, agora `canceled`. `canceled_at=ended_at=trial_end=1797876782`. Nenhum objeto foi clonado ou substituído nesta execução.

O evento real `evt_1Uk6pG2MjwEX0arvKZxyfIVE` foi recuperado de Stripe via operação descoberta `GetEventsId`: `customer.subscription.deleted`, `livemode=false`, versão `2026-07-29.dahlia`, objeto com os mesmos IDs e estado `canceled`. O instante real de emissão (`2026-12-07T18:39:50Z`) difere do tempo simulado de término; ambos foram preservados sem alterar o relógio do aplicativo.

A leitura Neon às `2026-12-07T18:40:17.574Z` encontrou esse evento aplicado uma vez, motivo `null`, processado às `18:39:51.323Z`, e assinante `cancelada`. O ledger mantém o Checkout anterior aplicado uma vez. Isso comprova a propagação do cancelamento real Stripe para o registro da homologação.

O evento Stripe retornou `pending_webhooks=1` nesta consulta. Esse campo não identifica qual destino ainda está pendente e não foi tratado como prova de entrega completa a todos os destinos. A aplicação no destino yFinnance está comprovada pelo ledger do tenant.

## Critérios ainda pendentes nesta evidência

O coordenador confirmou pelo navegador após recarregar: Perfil mostrou a mensagem “sua assinatura foi cancelada” e somente direitos de dados, assinatura e sair, sem área financeira. Esta observação CUA do coordenador foi acrescentada à prova; este agente não capturou uma matriz adicional de respostas HTTP nem testou uma exportação neste ramo. Não há conclusão de renovação paga ou dunning no trial sem cartão.

Preservar a prova antes de apagar a simulação: a exclusão do clock remove cliente e assinaturas associados. Nenhuma exclusão foi executada por este agente.

## Fundamento da estratégia

Desde `2026-05-27.dahlia`, a API aceita cliente existente ao criar o clock; a anexação é irreversível. Isso permite testar os objetos que vieram do Checkout hospedado, sem alterar o cadastro do app ou injetar um `customer` no navegador. Fonte: [changelog oficial](https://docs.stripe.com/changelog/dahlia/2026-05-27/test-clock-creation-customer-parameter).

O fluxo oficial `Run simulation` atua na assinatura escolhida e sua finalização exclui os objetos associados. Fonte: [testes de Billing](https://docs.stripe.com/billing/testing#simulate-subscriptions). Restrições, avanço e comportamento das listagens: [uso avançado](https://docs.stripe.com/billing/testing/test-clocks/api-advanced-usage).

Esta assinatura sem cartão demonstra o ramo de cancelamento ao fim do trial. Ela não demonstra renovação paga ou dunning por falha de cartão. Esses cenários exigem outra execução autorizada com método de teste e não foram marcados como aprovados.
