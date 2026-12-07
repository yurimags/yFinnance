# Beta R4: ativação paga e renovação em sandbox

Prova somente leitura em 07/12/2026. [JSON sanitizado](./cobranca-hospedada-r4-beta.json). Conta reconfirmada por `list_available_accounts_or_orgs`: yTech sandbox `acct_1U5DPz2MjwEX0arv`, `livemode=false`. Nenhuma cobrança live, escrita Stripe/DB, CUA, alteração de fonte/teste, deploy ou acesso a outra conta realizado por este agente. O coordenador conduziu Checkout, Portal, cartão sintético e avanços do clock pela interface real.

## Identidade preservada

Cliente `cus_Vle7fenUZDqRdI`, assinatura `sub_1Uk6pL2MjwEX0arvSYyu6B8k`, tenant `t448c7c39f664e17ddf30d404ab5709ef`, clock `clock_1Uk84Y2MjwEX0arv4t3bozkS`. São os mesmos objetos do [cadastro Beta](./cobranca-hospedada-r3-beta.md), sem clonagem ou substituição nesta leitura.

Endpoint `we_1Uk80x2MjwEX0arvPPI1i9LQ` confirmado por GET: enabled, test, URL `https://yfinnance-homologacao-20261207.netlify.app/api/stripe/webhook`, versão 2025-02-24.acacia, 13 eventos explícitos (10 de ciclo e 3 de risco). O build `6b1712f897bfe1f65e5205ae`, SHA `1ae68f08a13a5b58586e2e68c503e95c8814b11c`, publicado às 20:11 UTC, foi informado pelo coordenador; não houve reconsulta da hospedagem nesta frente. O patch local de timeouts posterior não integra essa prova de publicação.

## Stripe: estados e fatos financeiros de teste

GET da assinatura expandindo test_clock mostrou `active`, clock `ready`, tempo simulado `1800561584` (**21/01/2027 19:59:44UTC**), já além do primeiro avanço de duas semanas informado inicialmente. O fim do trial é `1797878394` (**21/12/2026 18:39:54UTC**). O período atual do item vai de21/01 a21/02/2027. O preço permanece `price_1UiS1k2MjwEX0arv3LJ3q8TT`.

Listagem filtrada simultaneamente por cliente e assinatura retornou três faturas, sem próxima página:

| Etapa | Fatura | Resultado |
|---|---|---|
| Início do trial | `in_1Uk6pL2MjwEX0arvs8AqJmrd` | paid, zero devido/pago, subscription_create; não comprova pagamento de cartão |
| Primeira cobrança após trial | `in_1Uk8HB2MjwEX0arv0uQUnJlF` | paid, 1990 centavos BRL (R$ 19,90 de teste), subscription_cycle, attempt_count=1 |
| Novo ciclo mensal simulado | `in_1Uk8JA2MjwEX0arvRAR5Qk3k` | paid, 1990 centavos BRL (R$ 19,90 de teste), subscription_cycle, attempt_count=1 |

InvoicePayments para cada fatura não zero retornou um pagamento paid e PaymentIntent succeeded. IDs seguros para encadear prova posterior, sem client_secret ou URL privada:

- Primeira: `pi_3Uk8HE2MjwEX0arv0Zu8KpBN` → `ch_3Uk8HE2MjwEX0arv04LLCDNC`.
- Renovação: `pi_3Uk8JC2MjwEX0arv062PYj7X` → `ch_3Uk8JC2MjwEX0arv03bb7pzA`.

Não houve refund/disputa criada por este agente. Valores e pagamentos acima pertencem exclusivamente ao sandbox; não são receita ou débito bancário real.

## Eventos e aplicação no registro

GET dos eventos confirma `invoice.paid`, mesmo cliente/assinatura/fatura, `livemode=false`, `pending_webhooks=0`:

| Fatura | Evento | Emissão real UTC | Ledger processado UTC |
|---|---|---|---|
| Primeiro ciclo | `evt_1Uk8HH2MjwEX0arv2bFGVnox` |07/12/2026 20:12:51 |20:12:51.806 |
| Renovação | `evt_1Uk8JF2MjwEX0arvpCH6Gm0z` |07/12/2026 20:14:53 |20:14:53.728 |

Os eventos recuperados pela API têm versão2026-07-29.dahlia. A versão do objeto consultado não foi confundida com a versão configurada de um destino de webhook, confirmada separadamente. Os instantes de eventos são de relógio real, enquanto vencimento e pagamento seguem o clock de teste; isso não exigiu alterar o relógio do app.

A consulta Neon às **20:15:54.252UTC** encontrou ambos os IDs com `aplicado=1`, `motivo=null`, uma linha por evento. A agregação de eventIDs duplicados retornou vazia. Há ainda os eventos payment_succeeded dos mesmos ciclos, cada um com seu ID aplicado uma vez; não foram contados como novas faturas/cobranças. Registro do assinante: `ativa`, mesmos vínculos, graça/retenção/suspensão nulas.

Isso demonstra pagamento e renovação reais de objetos sandbox com propagação ao registro, sem duplicação de eventID. Não atribui um número de efeitos financeiros a uma simples contagem de eventos: o aplicativo não grava esses pagamentos como transações financeiras do titular.

## Limite de atribuição ao destino Netlify

O ledger compartilhado não guarda hostname ou endpoint que processou a entrega. Se um endpoint Vercel anterior estiver ativo no mesmo ambiente, a primeira aplicação pode ocorrer por ele e a outra entrega ser tratada como reentrega. `pending_webhooks=0` é informação global do evento, sem identificação de qual host aplicou primeiro. Endpoint Netlify habilitado e ledger aplicado são evidências distintas; este documento não fabrica a entrega específica.

Para fechar nominalmente a ponta Netlify, o coordenador deve preservar a entrega/resposta2xx ao `we_1Uk80x2MjwEX0arvPPI1i9LQ` no Workbench. Nenhuma reentrega, segredo ou mutação foi usada para obter essa evidência por atalho.

## Pendências preservadas

- Dunning: falha de cartão, estado inadimplente, retry e recuperação ainda não estavam demonstrados neste snapshot.
- Exclusão integral Beta: cancelamento remoto antes do DELETE, remoção do registro/schema e resistência a evento atrasado ainda não foram executados neste cliente por esta frente.
- UI autenticada após mudança comercial e evidência específica de entrega ao destino Netlify são provas do coordenador; não inferidas do GET Stripe ou banco.

## Método e segurança

Operações Stripe GET descobertas/detalhadas: GetSubscriptionsSubscriptionExposedId, GetInvoices (filtros customer+subscription), GetInvoicePayments, GetEventsId e GetWebhookEndpointsWebhookEndpoint. Projeções sanitizadas antes de impressão/persistência: sem email do proprietário, client_secret, cartão completo, URL de fatura/recibo ou credenciais.

Helper ignorado `.vercel/conferir-beta-cobranca-r4.mjs` valida projeto Neon, host pooler, banco e role yf_runtime contra o alvo autorizado antes de abrir o registro. Seleciona apenas colunas de estado/ledger da combinação exata tenant+customer+subscription. As consultas de negócio são somente SELECT, com o escopo e as chaves locais à transação da camada de dados. Não provisiona, migra, autentica ou lê hashes/tokens. Não usou o banco local da suíte integral.
