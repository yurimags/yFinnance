# Beta R5: inadimplência e graça em sandbox

Snapshot somente leitura de 07/12/2026. [JSON sanitizado](./cobranca-hospedada-r5-inadimplencia.json). Preserva o [snapshot pago R4](./cobranca-hospedada-r4-beta.md). Conta reconfirmada no conector: yTech sandbox `acct_1U5DPz2MjwEX0arv`, `livemode=false`. Nenhuma operação Stripe/Neon de escrita, login Beta, reset de senha, token, CUA, deploy ou alteração de fonte/teste nesta frente.

O coordenador informou ambos os hosts R5 no commit `c4043be`, com flag de diagnóstico somente na homologação. Esta frente não reexecutou login ou diagnóstico autenticado para validar essa publicação. O coordenador conduziu o Portal real e avançou o clock; este agente apenas consultou seus resultados.

## Falha de cobrança preservando os objetos

- Cliente `cus_Vle7fenUZDqRdI`, assinatura `sub_1Uk6pL2MjwEX0arvSYyu6B8k`, tenant `t448c7c39f664e17ddf30d404ab5709ef`.
- Clock `clock_1Uk84Y2MjwEX0arv4t3bozkS`, `ready`, `frozen_time=1803239984`, após o avanço de janeiro para fevereiro informado pelo coordenador.
- Assinatura `past_due`, método padrão próprio `null`; o método padrão do cliente foi confirmado como `pm_1Uk8Kl2MjwEX0arvjFCEsYJ5`.
- Fatura `in_1Uk8Nu2MjwEX0arvgAnD5i9y`: `open`, 1990 centavos BRL de teste devidos, zero pagos, `attempt_count=1`, motivo `subscription_cycle`, ainda sem paid_at.

O cartão de teste oficial final 0341 foi selecionado pelo coordenador no Portal. InvoicePayments confirmou `pi_3Uk8Nw2MjwEX0arv1FiH4Won`, `requires_payment_method`, `livemode=false`, Charge `ch_3Uk8Nw2MjwEX0arv1zpjQZwg` e erro `card_declined`/`generic_decline` no mesmo método padrão, final 0341. A projeção não inclui segredo de cliente ou dados completos de cartão. A cobrança não foi reexecutada por esta frente.

## Evento real e propagação

Stripe retornou `evt_1Uk8O32MjwEX0arvCQB0ACdW`, `invoice.payment_failed`, emitido em **07/12/2026 20:19:49 UTC**, versão2026-07-29.dahlia, mesmo cliente/assinatura/fatura. A consulta indicava `pending_webhooks=1`; não é confirmação de entrega completa a todos os destinos nem identifica qual ainda aguarda.

O evento anterior `evt_1Uk8O02MjwEX0arvZHJGRa3E`, `customer.subscription.updated`, foi recuperado com objeto `past_due`, mesma assinatura/cliente, emitido às20:19:48UTC. Neon mostrou:

| Evento | Aplicado | Processado UTC |
|---|---|---|
| Atualização para past_due |1|20:19:49.571|
| Falha da fatura |1|20:19:52.783|

Consulta completa às **20:22:50.819 UTC**: assinante `inadimplente`; licença, cortesia, suspensão e retenção nulas; mesmos IDs comerciais; nenhuma duplicação de eventID no ledger. Ambos os eventos estão presentes uma vez e sem motivo de recusa. O ledger compartilhado não identifica o hostname que aplicou primeiro; a prova posterior por destino está registrada abaixo e atribuída ao coordenador.

## Graça: tempo real do app, sem inventar passagem de tempo

`graca_ate=2026-12-10T20:19:49.571Z`: exatamente três dias após o primeiro processamento de mudança para inadimplente. A falha da fatura aplicada três segundos depois não acrescentou uma nova janela. Essa observação é consistente com a conservação de `a.graca_ate` em `definirEstado`.

O prazo usa relógio real do app. O clock avançado do Stripe não altera `Date` no servidor yFinnance; portanto não é válido declarar graça expirada só porque o Stripe já está em fevereiro/2027.

A função **real** `temAcesso` foi aplicada ao snapshot completo do assinante, passando o argumento explícito de instante, sem alterar banco, relógio do processo, estado ou configuração:

| Instante avaliado | Resultado |
|---|---|
| Momento da consulta real, ainda em07/12 |true — acesso financeiro dentro da graça |
|10/12/2026 20:19:49.570 UTC, um ms antes |true |
|10/12/2026 20:19:49.571 UTC, no limite |false |
|Um ms depois do limite |false |

Isso prova a fronteira da regra sobre o estado hospedado, **não uma resposta HTTP autenticada observada nesses instantes**. Não foi alterada a graça para fabricar bloqueio, nem a senha para obter sessão. O helper de runtime hospedado existente foi apenas inspecionado e não executado porque faz login; HTTP/UI da Beta continuam com o coordenador.

## Próximo retry e pendências

A fatura informa `next_payment_attempt=1803403780`. Esse é agendamento observado, não prova de tentativa já feita. O JSON preserva o instante convertido em UTC. Não avançar ou chamar pagamento foi parte desta consulta.

- UI autenticada durante a graça foi comprovada posteriormente pelo coordenador, conforme adendo abaixo. Bloqueio HTTP/UI após o prazo real continua pendente.
- Retry automático seguinte, esgotamento e ação final da política de dunning ainda não foram demonstrados neste snapshot.
- Recuperação pelo Portal/método válido, pagamento da fatura, retorno para `active` e limpeza da graça ainda pendentes.
- Exclusão integral Beta com cancelamento remoto, remoção do schema/registro e não recriação por evento atrasado ainda pendente.
- Entrega e reentrega individual ao endpoint Netlify foram comprovadas pelo coordenador, conforme adendo. O `pending_webhooks=1` acima permanece como snapshot histórico, sem atribuição a outro destino.

## Adendo: destino Netlify, reentrega e acesso durante a graça

O coordenador observou por CUA o [histórico do endpoint sandbox](https://dashboard.stripe.com/acct_1U5DPz2MjwEX0arv/test/workbench/webhooks/we_1Uk80x2MjwEX0arvPPI1i9LQ/events): endpoint `we_1Uk80x2MjwEX0arvPPI1i9LQ` ativo, 13 eventos. O detalhe de `evt_1Uk8O32MjwEX0arvCQB0ACdW` mostrou entrega HTTP200 às **20:19:54 UTC**, resposta `{"recebido":true}`. Após clicar **Resend uma vez** e atualizar o histórico, o mesmo ID mostrou nova entrega HTTP200 às **20:24:06 UTC**, com indicadores Delivered/Recovered/Resent manually. Esta é prova de destino atribuída ao coordenador, não uma inferência do ledger nem CUA deste agente.

A lista também mostrou `invoice.paid` HTTP200 às **20:12:53** e **20:14:55 UTC**. Não se atribui um ID individual a essas duas linhas: o detalhe assíncrono ainda mostrava o evento de falha. Permanecem preservadas as duas falhas iniciais HTTP400 às **19:59:00** e **19:59:16 UTC**, anteriores à configuração válida do segredo, informadas pelo coordenador.

Nova consulta Neon **somente leitura às20:28:41.267 UTC**, posterior à reentrega, confirmou exatamente uma linha para o evento de falha, `aplicado=1`, `processado_em=20:19:52.783 UTC` original, sem duplicados. O assinante continuava `inadimplente`, `ultimo_evento_em=20:19:49 UTC`, e **a graça permaneceu exatamente `2026-12-10T20:19:49.571Z`**. Comparação programática com o snapshot anterior confirmou a igualdade do registro do evento e do prazo: a reentrega não reaplicou nem prorrogou a janela.

Na interface real, o coordenador entrou no Início Beta durante a graça e criou **Conta Beta r5 sintética**, saldo sintético **R$1.000,00**, confirmando sua persistência. Em atualização posterior, confirmou o fechamento do modal e a persistência de **Mercado Beta r5 sintético R$25,90**: a conta passou a **R$974,10**, com um lançamento. Após navegar ao Início, permaneceram saldo R$974,10, saída R$25,90 e categoria Mercado 100%. Isso comprova uso financeiro autenticado durante a graça. O relato inicial de envio ainda sem retorno fica preservado no JSON junto à confirmação posterior. Recuperação, expiração real da graça e exclusão permanecem separadas dessa prova.

## Segurança da consulta

Helper ignorado `.vercel/conferir-beta-inadimplencia-r5.mjs` conserva guardas de projeto, host, banco e role do runtime Neon; consulta exclusivamente a combinação Beta autorizada. As consultas de negócio são SELECT, com configuração transacional de escopo/chaves da camada de dados. Não usa o laboratório da suíte integral nem lê hash de senha, token, família de sessão ou email do titular. A computação pura posterior não escreve no banco.
