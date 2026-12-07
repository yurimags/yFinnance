# Beta R5: estorno sandbox e fila operacional real

Prova exclusivamente sandbox yTech `acct_1U5DPz2MjwEX0arv`, `livemode=false`. [JSON sanitizado](./cobranca-hospedada-r5-estorno.json). O coordenador executou pelo conector o estorno **de teste** `re_3Uk8HE2MjwEX0arv08MAF1Mh`, `succeeded`, 1990 centavos BRL, da Charge `ch_3Uk8HE2MjwEX0arv04LLCDNC`, referente à primeira fatura Beta. Este agente não fez operação financeira, revisão de fila ou sincronização manual de dados.

## Evento e recebimento

O conector retornou evento real `evt_3Uk8HE2MjwEX0arv0h1vaGUG`, `charge.refunded`, criado em **07/12/2026 20:40:00 UTC**, `pending_webhooks=0`. A Charge do evento é `livemode=false`, mesmo cliente Beta `cus_Vle7fenUZDqRdI`, BRL1990, `amount_refunded=1990`, `refunded=true`. Isso confirma o estorno sandbox; não é evento sintético injetado no endpoint.

Apenas o endpoint novo Netlify tem os três eventos de risco, segundo configuração anteriormente conferida pelo coordenador; o destino Vercel de dez eventos permaneceu preservado. A presente consulta não extrai histórico individual de entrega por destino. O ledger, por si, não identifica hostname aplicador.

## Associação403 preservada para revisão

Consulta Neon **somente leitura às20:52:44.578 UTC** encontrou exatamente uma ocorrência (`risco_id=1`), pendente, recebida às **20:40:02.067 UTC**, com objeto assinado `ch_3Uk8HE2MjwEX0arv04LLCDNC`. A consulta autoritativa do app ao Stripe encontrou uma restrição real de permissão:

> Consulta Stripe403; conferir objeto no Workbench antes de revisar

A fila reteve o alerta para atendimento, conforme política autorizada; **não inferiu o vínculo a partir de dados incompletos**. `charge_id`, `customer_id`, `subscription_id` e `tenant` continuam nulos nessa ocorrência. O fato de o conector desta frente conseguir ler o cliente no evento não autoriza preencher esses campos manualmente, pois sua credencial é distinta da chave de runtime.

O ledger contém uma única linha, motivo `risco registrado para revisão operacional`, `aplicado=0`, processada às20:40:02.067 UTC. Esse zero significa ausência de mutação de entitlement; não significa perda do alerta. A ocorrência cifrada é a entrega à fila de triagem.

## Acesso não alterado automaticamente

Na mesma leitura, Beta `t448c7c39f664e17ddf30d404ab5709ef` permanecia **`ativa`**, `graca_ate=null`, sem suspensão ou retenção, com os mesmos IDs Stripe. A consulta independente da assinatura confirmou **`active` e `cancel_at_period_end=false`**, sandbox. Portanto, o estorno observado não provocou cancelamento ou bloqueio automático. A recuperação anterior está preservada em [arquivo separado](./cobranca-hospedada-r5-recuperacao.md).

Naquele snapshot ainda faltava o coordenador conferir o objeto no Workbench, revisar a ocorrência pelo painel de operador e demonstrar a trilha correspondente. A conferência posterior por GUI e a persistência com auditoria única estão no [adendo de cancelamento e triagem](./cobranca-hospedada-r7-cancelamento-triagem.md). Não se declara alerta entregue a um humano apenas porque a linha existe. Não se atribui teste de disputa ou aviso de fraude a este único evento de estorno. Notas de revisão não foram lidas nem publicadas; não houve exposição de email, credencial ou URL privada.
