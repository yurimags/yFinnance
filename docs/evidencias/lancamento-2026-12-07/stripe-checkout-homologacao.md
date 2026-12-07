# Ensaio hospedado de cobrança — sandbox

## Estado observado em 2026-12-07

Preparação concluída; **o ciclo hospedado ainda não foi executado**. Nenhuma
mutação Stripe foi feita nesta retomada. Aguardamos a URL HTTPS de homologação
saudável e confirmada pelo coordenador antes de alterar o destino do webhook ou
abrir Checkout. Meta WhatsApp/Instagram está fora deste ensaio. Custo permitido:
zero; apenas dados e pagamentos de teste.

O conector `list_available_accounts_or_orgs` retornou somente a conta
`acct_1U5DPz2MjwEX0arv`, `livemode:false`, nome `yTech sandbox`. O Dashboard
autenticado confirma o banner Sandbox e informa que as mudanças não afetam
clientes nem pagamentos reais. A lista de Simulations estava vazia.

O endpoint `we_1UiRkV2MjwEX0arvzJ2qzUVk` está habilitado, API
`2025-02-24.acacia`, apontando para a URL antiga
`https://yfinnance-stripe-preview.vercel.app/api/stripe/webhook`. Seus sete
eventos atuais são Checkout completed/async success, subscription created/
updated/deleted e invoice payment failed/succeeded. Faltam
`customer.subscription.paused`, `customer.subscription.resumed` e `invoice.paid`
para o contrato de dez eventos em `stripe-webhook-live.json`. Não foi alterado.

O portal padrão `bpc_1UiSNO2MjwEX0arvS0GrCY20` está ativo na sandbox:
cancelamento `at_period_end`, sem prorrateio, histórico de faturas e alteração de
cartão habilitados. Pause e troca de plano desabilitados. URLs de privacidade e
termos ausentes; são configuração comercial separada, sem prova de aceite aqui.

## Contrato que o ensaio precisa comprovar

`src/http/cadastro.mjs` consulta preço ativo/modo correto e protege a conclusão
com cookie HttpOnly `yf_cadastro` e referência SHA-256. O retorno precisa ocorrer
no mesmo navegador. `src/integracoes/stripe.mjs` cria Checkout `subscription`,
14 dias de trial, coleta cartão `if_required`, fim sem cartão `cancel`, retorno
`/?checkout={CHECKOUT_SESSION_ID}`. A mesma prova usa chave de idempotência por
uma hora; outro cadastro exige contexto de navegador independente.

O webhook só provisiona depois de Checkout confirmado e consulta autoritativa
da assinatura. Reentrega deve conservar conta, senha e efeito financeiro. Os
testes locais são evidência distinta; não substituem entrega assinada do Stripe
para o runtime hospedado.

## Matriz de execução e evidência

| Fluxo | Prova de aprovação | Estado |
|---|---|---|
| Oferta hospedada | Preço mensal BRL e trial compatíveis com sandbox, sem credenciais expostas | Pendente URL saudável |
| Checkout real sem cartão | Banner sandbox, sessão concluída, retorno ao mesmo navegador | Pendente |
| Webhook e cadastro | Entrega Stripe 2xx; conta provisionada; senha definida; acesso pelo tenant correto | Pendente |
| Portal real | Retorno ao app e atualização com cartão de teste 4242 | Pendente |
| Fim do trial com cartão | Simulação avança 14 dias; assinatura active, invoice paga e acesso preservado | Pendente |
| Renovação | Avanço de um mês e, se necessário, mais uma hora para finalizar invoice; novo período reconhecido | Pendente |
| Falha e recuperação | Cartão sintético de falha; evento real e acesso conforme política; pagamento recuperado restaura acesso | Pendente |
| Cancelamento no portal | Cancelamento no fim do período, sem cobrança adicional; avanço confirma canceled | Pendente |
| Fim do trial sem cartão | Cadastro em contexto separado; avanço confirma cancelamento e bloqueio financeiro sem apagar dados | Pendente |
| Reentrega | Dashboard reenvia evento já aplicado; resposta 2xx, sem recriação ou duplicação | Pendente |
| Assinatura inválida | Probe negativo separado retorna erro e não produz efeito; não conta como entrega real | Pendente |
| Exclusão sintética | Cancelamento confirmado antes da exclusão, por fluxo normal do produto | Pendente |

Cada linha executada deve acrescentar horário, IDs Stripe de teste, resultado
HTTP e comportamento observado. Não registrar cookies, senha, tokens, chaves ou
segredos de webhook. Usar apenas nome/e-mail sintéticos sob `example.invalid`,
sem enviar mensagens reais a terceiros. Não interceptar nem substituir APIs
essenciais durante o ensaio do navegador.

## Relógio de teste

O conector descobriu `PostTestHelpersTestClocks`, mas não uma operação de avanço.
O Dashboard permite abrir a assinatura existente e escolher **Run simulation**.
O botão foi observado na assinatura sintética anteriormente cancelada
`sub_1Uk0ma2MjwEX0arvc6mB3XSU`, ainda identificada como Canceled, BRL 19,90/mês,
trial de 14 dias. O botão não foi acionado; essa inspeção não criou simulação.
Segundo a documentação oficial, há limite de três assinaturas e 25 objetos
relacionados por cliente; avanço limitado a dois intervalos. Renovação pode
precisar mais uma hora para finalização da fatura. **Finish simulation** apaga os
objetos sintéticos associados: não usar antes de capturar as evidências e
verificar exclusão pelo produto.

Referências: [testes de Billing](https://docs.stripe.com/billing/testing) e
[uso avançado de test clocks](https://docs.stripe.com/billing/testing/test-clocks/api-advanced-usage).

## Condições antes de alterar o endpoint

Confirmar origem exata de homologação, deploy Preview com chave `_test_`, preço
da sandbox, banco gratuito isolado e segredo do endpoint disponível somente no
ambiente sensível. Atualizar o endpoint existente para a URL confirmada e os dez
eventos somente após essa confirmação. Não criar endpoint live, não cobrar em
live e não comprar créditos para contornar limites.
