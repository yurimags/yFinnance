# Beta: cancelamento agendado e revisão operacional persistida

Adendo somente leitura de07/12/2026. [JSON sanitizado](./cobranca-hospedada-r7-cancelamento-triagem.json). Preserva os snapshots de [recuperação](./cobranca-hospedada-r5-recuperacao.md) e [estorno pendente](./cobranca-hospedada-r5-estorno.md). Mesmo sandbox yTech `acct_1U5DPz2MjwEX0arv`, `livemode=false`, cliente `cus_Vle7fenUZDqRdI`, assinatura `sub_1Uk6pL2MjwEX0arvSYyu6B8k`, tenant `t448c7c39f664e17ddf30d404ab5709ef`.

## Agendamento pelo Portal real

O coordenador observou por CUA o resultado **Cancels Mar21,2027 / Your service will end Mar21 / Don't cancel subscription**. Esta frente não clicou no Portal nem alterou a assinatura.

A leitura Stripe concluída às **21:14:04.866 UTC** confirmou `active`, `ended_at=null`, `cancel_at=1805654394`, correspondente a **21/03/2027 18:39:54 UTC**, mesmo fim do período atual retornado. O valor retornado de `cancel_at_period_end` é **false** e foi preservado, sem inferir outro valor a partir do texto da interface. O agendamento observado está no timestamp explícito `cancel_at`; **não se afirma cancelamento efetivo já concluído**. `canceled_at=1803239984` também foi conservado como instante simulado do Stripe, não convertido em prova de término do serviço.

Neon às **21:14:03.055 UTC** mostrou `ativa`, graça/suspensão/retenção nulas, mesmos IDs comerciais e nenhum eventID duplicado. Dois eventos reais `customer.subscription.updated` foram confirmados pelo conector com o mesmo agendamento e estado `active`:

| Evento | Emissão UTC | Aplicado | Processamento UTC |
|---|---|---|---|
| `evt_1Uk9CY2MjwEX0arvTTA9Y2tS` |21:12:01|1|21:12:02.948|
| `evt_1Uk9CZ2MjwEX0arvabHwb9yY` |21:12:02|1|21:12:04.996|

Ambos retornavam `pending_webhooks=1` na leitura global; isso não identifica o destino pendente. O ledger compartilhado não atribui a aplicação a um hostname. O snapshot demonstra que o simples pedido de término futuro não bloqueou imediatamente o acesso registrado.

## Risco1 revisado com trilha única

O coordenador confirmou por CUA a entrega ao destino Netlify do evento exato `evt_3Uk8HE2MjwEX0arv0h1vaGUG`, HTTP200 às **20:40:02 UTC**, no Workbench. Depois conferiu o objeto, preencheu a nota e o checkbox, submeteu e observou **Revisada** no painel. A consulta anterior do runtime com403 e ausência de vínculo confirmado continuam preservadas; nenhuma associação foi preenchida manualmente por esta frente.

Leitura Neon às **21:14:03.418 UTC** confirmou uma única ocorrência, `risco_id=1`, `revisada`, `revisado_em=21:12:37.223 UTC`, `admin_id=2`, nota presente. O objeto e a associação operacional403 permaneceram; tenant/customer/subscription/charge_id ainda nulos. O ledger do alerta permanece uma linha, `aplicado=0`, processamento original20:40:02.067 UTC. Revisar não reaplicou cobrança nem mudou entitlement.

A consulta independente da auditoria às **21:15:09.416 UTC** confirmou **uma única linha** `revisar_risco_cobranca`, às **21:12:37.350 UTC**, operador2, mesmo risco/evento, estado anterior `pendente` e posterior `revisada`, nota com tamanho válido de10–500 caracteres. A projeção consultou apenas os campos necessários e um booleano de validade: **não leu nem publicou texto da nota ou email do operador**.

## Observação de sessão e limites

O coordenador fez logout do operador e observou “sessão encerrada”. No mesmo Chrome, a Beta continuou autenticada no Extrato com um lançamento deR$35,90. Essa é observação da interface atribuída ao coordenador e registrada também na [conferência de navegador](./conferencia-browser-r7.md); não foi exercida aqui uma chamada com token antigo de operador para provar sua invalidação por API.

Não houve mutação Stripe/Neon, resolução de fila, login Beta, reset, captura de cookies da GUI, deploy ou edição de fonte por este agente. Cancelamento efetivo, DELETE da Beta e DELETE das fixtures A/B continuam aguardando a liberação operacional do coordenador. O nome R7 identifica este adendo de conferência; não atesta o SHA de cada resposta hospedada anterior.
