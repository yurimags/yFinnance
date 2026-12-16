# Aceite Stripe em homologação em 15/12/2026

A revisão `ea127e543a6a47b94e5c5294bf55957e1b927070` foi homologada no deploy Netlify `6b214debac46c34c12b6c33e`. O SHA-256 do artefato é `f21f93c3a82ab1eb25aa2f9a1741c6aabcce9a5cc55818dfb5cd4734e73e4ac4`. As sondas de navegação, oferta e saúde estão na [evidência de QA do domínio canônico](qa-netlify-hml-canonico-2026-12-15.json).

## Webhook no domínio canônico

- A lista do Stripe confirmou o destino `we_1Uk6Nl2MjwEX0arvh1pIfSoY` habilitado na conta yTech sandbox, versão `2025-02-24.acacia` e 10 eventos inscritos. A API Stripe alterou a URL do destino existente para `https://yfinnance-hml.ytech.app.br/api/stripe/webhook`. A leitura posterior comprovou que a alteração se limitou à URL. O destino anterior era `https://yfinnance-homologacao-20261207.vercel.app/api/stripe/webhook`.
- A sondagem canônica rejeitou a entrega sem assinatura com HTTP 400. O reenvio dirigido do evento sintético [R3](../lancamento-2026-12-07/cobranca-hospedada-r3-beta.json), `evt_1Uk6pL2MjwEX0arv0wTBOsrz` do tipo `checkout.session.completed`, foi registrado pelo Stripe Workbench como `Delivered` e `Resent manually` às 14:51:22 no painel em 15/12/2026. O endpoint devolveu HTTP 200 e `{"recebido":true}`.
- As consultas ao Neon HML, em transações somente leitura antes e depois do reenvio, encontraram `aplicado=1`, evento original às 18:39:55 UTC de 07/12/2026 e processamento original às 18:39:56.226 UTC. O titular sintético e o schema continuaram ausentes. A entrega foi direcionada ao endpoint de HML.

## Ensaio Stripe separado

O ensaio integrou o código da mesma revisão com Stripe CLI 1.56.4, um sandbox anônimo de descarte, Firefox sem interface e PostgreSQL 17.6 local, com TLS e 17 migrações do registro. O contexto do servidor recebeu a chave temporária e uma caixa de e-mail em memória. O sandbox começou com zero endpoints cadastrados e expira em 22/12/2026. O encaminhamento de eventos assinados da Stripe CLI foi feito por loopback.

| Passo | Resultado observado |
| --- | --- |
| Cadastro por e-mail | A oferta Stripe retornou 200 e identificou o modo de teste. O Checkout anterior à prova retornou 403. O pedido de e-mail retornou 202 e a confirmação com o token da caixa sintética retornou 200. |
| Sessão Checkout | Criação e retomada retornaram 201 e a mesma sessão sandbox. O preço Basic foi 1.190 centavos em BRL. A Stripe informou sessão aberta, sem pagamento e sem assinatura. Sucesso e cancelamento apontavam para a origem do ensaio. |
| Fatura e ativação | A API Stripe criou uma assinatura de teste para um titular sintético previamente vinculado. Um cartão de teste da Stripe pagou a fatura de 1.190 centavos em BRL. A entrega assinada de `invoice.paid` devolveu 200, foi aplicada uma vez e ativou o titular. |
| Assinatura e idempotência | A entrega sem assinatura devolveu 400. A repetição da entrega assinada devolveu 200 e manteve o registro de evento idêntico. |
| Portal e troca | A rota autenticada de Portal devolveu 201 e a troca devolveu 200. As duas páginas hospedadas devolveram 200 no Firefox. A confirmação Basic → Plus no Portal gerou `customer.subscription.updated` com HTTP 200 e o plano registrado passou para `plus`. O navegador voltou à origem e conta do ensaio. |
| Cancelamento | A Stripe entregou `customer.subscription.deleted` com HTTP 200 e o registro ficou `cancelada`. A rodada final recebeu cinco entregas assinadas com HTTP 200. |

A página hospedada de Checkout exigiu reivindicar o sandbox para concluir a sessão. A chamada de confirmação usada pelo fixture oficial Stripe também retornou 400 pela exigência de reivindicação. O Test Clock retornou 403 pela mesma exigência, impedindo avançar um segundo ciclo. A prova de pagamento acima veio da API de assinatura e fatura. A prova de checkout concluído no domínio canônico veio da reentrega do evento histórico R3.

A limpeza expirou as sessões abertas, cancelou as assinaturas de teste, removeu os Customers sintéticos, arquivou os preços e produtos e esvaziou os controles sintéticos da configuração padrão do Portal. O ensaio gastou R$ 0 e usou somente a conta descartável. [Stripe CLI e sandboxes anônimos](https://docs.stripe.com/cli/sandbox) · [Cartões de teste da Stripe](https://docs.stripe.com/testing)

A leitura final confirmou zero Customers, zero sessões abertas, zero preços ou produtos ativos, zero assinaturas vigentes, zero webhooks registrados e zero Test Clocks no sandbox descartável. As duas assinaturas encerradas constam como canceladas. O contêiner local foi removido e o perfil temporário ficou protegido pelo DPAPI CurrentUser até expirar.
