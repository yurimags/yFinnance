# Beta R7: exclusão pela GUI, cancelamento e replay sem recriação

[JSON sanitizado](./cobranca-hospedada-r7-exclusao.json). Publicação Netlify informada pelo coordenador: R7, SHA prefixo `68df4fa`, build `6b17234a155639665f1c7dd3`, Published **07/12/2026 21:21:39 UTC**. O coordenador conduzirá reload, exportação de direitos e DELETE da Beta pela interface. Esta frente somente consulta; não executou DELETE, cancelamento ou reentrega.

## Snapshot anterior

Leitura coordenada pelo mesmo ciclo de vida do tenant, concluída às **21:26:01.315 UTC**, no projeto Neon de homologação previamente autorizado, exclusivamente Beta `t448c7c39f664e17ddf30d404ab5709ef`. Não foi criado ou provisionado schema.

| Item | Baseline |
|---|---|
| Assinante | `ativa`, cliente `cus_Vle7fenUZDqRdI`, assinatura `sub_1Uk6pL2MjwEX0arvSYyu6B8k` |
| Graça, suspensão, retenção | todas nulas |
| Schema `tenant_t448c7c39f664e17ddf30d404ab5709ef` | existente |
| Contas |1|
| Transações |1|
| Usuários |1|
| Linhas da tabela `sessoes` |11|
| Linhas não revogadas e não expiradas |11|
| Eventos do tenant no ledger |21|
| Risco1 de estorno |revisado, nota presente; nenhum conteúdo da nota lido|

**As11 linhas podem incluir rotações de refresh. Não demonstram11 famílias ou navegadores ativos.** A consulta retornou somente contagens agregadas, sem valores de tokens, cookies, hashes de sessão, senha, email ou conteúdo de usuário. O ledger retornou metadados dos eventos próprios previamente autorizados.

Stripe somente leitura, concluída às **21:26:01.510 UTC**, confirmou sandbox `livemode=false`, mesma assinatura/cliente, **`active`**, `ended_at=null`, `cancel_at=1805654394` (21/03/2027 18:39:54 UTC), `cancel_at_period_end=false`. Portanto, antes do DELETE ainda não havia cancelamento efetivo: o teste seguinte poderá demonstrar se a exclusão cancela a assinatura ativa antes de remover os dados. Não houve cobrança ou chamada de pagamento por esta frente.

## DELETE concluído e estado independente posterior

O coordenador confirmou por CUA “Conta excluída / Seus dados foram apagados / Sua assinatura foi cancelada”, com retorno à URLraiz. Nenhum DELETEBeta foi executado por este agente.

Neon às **21:30:27.609 UTC** confirmou **registro ausente e schema ausente**, preservando os21 eventos anteriores do tenant e risco1 revisado, com nota presente. Não se executou SELECT na tabela de sessões já removida: `contagens=null` representa ausência do schema, não uma contagem de zero fabricada. A remoção estrutural alcançou as tabelas de usuários e sessões observadas no baseline. O valor de token Beta antigo não foi capturado nem enviado por esta frente.

Stripe às **21:30:28.979 UTC** confirmou a mesma assinatura **`canceled`**, `ended_at=1803239984`, `cancel_at=null`, `cancel_at_period_end=false`. O baseline imediatamente anterior estava `active` e agendado para março: portanto o DELETE real encerrou a assinatura antes daquele término futuro. `latest_invoice` permaneceu `in_1Uk8Nu2MjwEX0arvgAnD5i9y`.

A listagem completa de faturas próprias às21:35:37.649 UTC retornou quatro faturas, `has_more=false`: criação gratuita e os três ciclos de1990 centavos BRLTEST já conhecidos, todos `paid`, todos criados antes do instante simulado de encerramento. Nenhuma nova fatura de cancelamento apareceu nesse snapshot. O caminho atual de cancelamento envia `prorate=false` e `invoice_now=false`; esta frente fez apenas GETs Stripe. Essa observação é delimitada às faturas da assinatura, sem inventar uma auditoria universal de toda movimentação da conta Stripe.

A auditoria do risco permaneceu uma única linha, com a revisão anterior preservada. O alerta não foi apagado, reaberto ou resolvido novamente durante a exclusão.

## Reentrega legítima posterior ao DROP

O conector disponível não expôs operação de resend e não havia StripeCLI configurada nesta máquina. Não foi fabricado payload assinado nem usado endpoint interno. O coordenador fez **uma Resend real no Workbench** do evento antigo pago Beta `evt_1Uk8HH2MjwEX0arv2bFGVnox` para `we_1Uk80x2MjwEX0arvPPI1i9LQ`. Confirmou Delivered/Recovered/Resent manually, **HTTP200 às21:32:10 UTC**, resposta `{"recebido":true}`.

Consulta independente às **21:33:31.257 UTC** manteve registro/schema ausentes. O evento pago continuava **uma linha, `aplicado=1`, `processado_em=20:12:51.806 UTC` original**. Comparação programática do registro completo com o baseline anterior foi idêntica; ledger permaneceu21, risco1 revisado. A reentrega não recriou tenant nem renovou acesso.

`GET /api/t/t448c7c39f664e17ddf30d404ab5709ef/auth/estado`, sem credencial, entre **21:33:48.878 e21:33:50.530 UTC**, respondeu **HTTP404** e `não existe assinante para este endereço`, request `01M996TRA39GF9EVCR5DRXAGZE`. Nova leitura depois desse GET confirmou que o resolvedor também não recriou registro/schema. A interface havia rotulado a tentativa de acesso como503, segundo o coordenador; **não se confunde esse texto do frontend com o status404 realmente medido na API**.

## Exportação anterior ao DELETE: atribuição ao coordenador

O coordenador confirmou o arquivo persistido `Downloads/yfinnance-meus-dados.json`:32197 bytes, SHA256 `0f56113b58028ce54fb5c3085bfc09a51082fbfff3fe644168635fc9bdc64244`, concluído às21:26:37 UTC,19 tabelas, uma conta e uma saída de **−3590 centavos**, sem sessões e tabelas internas indicadas no JSON. Este agente não abriu esse arquivo.

O observador `waitForEvent(download)` da CUA expirou45s; a existência e o conteúdo do arquivo confirmaram a conclusão posteriormente. A primeira expectativa de sinal positivo foi corrigida pelo coordenador para−3590, conforme contrato de saída; não se declara defeito de produto a partir desse erro do harness nem se infere duração exata do request pelo timeout do observador.

## Limites e estado final

Cancelamento efetivo, registro/schema ausentes, preservação da revisão/auditoria e reentrega sem recriação foram demonstrados. A remoção do schema não equivale, sozinha, a ter enviado token Beta antigo e observado sua recusa HTTP; a chamada de endereço removido acima foi pública e retornou404.

O replay pertence à operação Workbench do coordenador; este agente somente consultou seus efeitos. A exclusão autorizada posterior da fixture B tem [evidência separada](./api-hospedada-r7-exclusao-b.md). A permanece preservada, sem autorização de cleanup final. Nenhuma fonte, teste, deploy, conta live ou dado de produção foi alterado nesta frente; não se declara prontidão global do lançamento.
