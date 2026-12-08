# Oferta de assinatura em USD

O mercado Brasil (BRL) é o padrão. No cadastro, a escolha de Estados Unidos
(USD) mostra os Prices fixos daquele mercado. A conta beta também pode escolher
o mercado na adesão iniciada pelo titular. O Checkout usa o idioma do app e o
preço do mercado escolhido. Na oferta USD, o Adaptive Pricing fica desligado.
O teste dura três dias sem cartão. O Stripe cancela
ao fim do teste caso o cliente não adicione um método de pagamento.

| Mercado e plano | Mensal | Trimestral | Semestral | Anual |
|---|---:|---:|---:|---:|
| BRL Básico | R$ 11,90 | R$ 30,90 | R$ 59,90 | R$ 112,90 |
| BRL Plus | R$ 16,90 | R$ 44,90 | R$ 88,90 | R$ 159,90 |
| USD Básico | US$ 4,99 | US$ 13,99 | US$ 25,99 | US$ 44,99 |
| USD Plus | US$ 6,99 | US$ 18,99 | US$ 35,99 | US$ 59,99 |

Os valores são totais por renovação. Os intervalos Stripe são `month × 1`,
`month × 3`, `month × 6` e `year × 1`. O webhook continua reconciliando o
Price e o estado da assinatura no Stripe. Básico e Plus mantêm os entitlements
dos respectivos planos, independentemente da moeda.

## Homologação

Configuração pronta no sandbox yTech. Confirme que as credenciais principais
da homologação pertencem à mesma conta Stripe de teste. Use os IDs na ordem da
tabela.

```dotenv
STRIPE_BASICO_USD_PRECOS=price_1UkVOE2MjwEX0arvrNf1tPU6,price_1UkVOP2MjwEX0arvxk21kNRL,price_1UkVOS2MjwEX0arvHiyzn6YD,price_1UkVOO2MjwEX0arvm1hDk0m6
STRIPE_PLUS_USD_PRECOS=price_1UkVOF2MjwEX0arv1ayLNJY7,price_1UkVOQ2MjwEX0arvZmaDKApy,price_1UkVOT2MjwEX0arvLYkuxhaB,price_1UkVOU2MjwEX0arvLpzhF8HM
STRIPE_USD_PORTAL_CONFIGURATION=bpc_1UkVOr2MjwEX0arvzjlO7bBR
STRIPE_USD_OFERTA=1
```

O sandbox tem um Product por plano, com os oito Prices recorrentes de moeda
única. O Portal USD é ativo, separado da configuração padrão e sem link público
de login. Ele permite atualizar o meio de pagamento, consultar faturas e
cancelar no fim do período. Trocas de plano e ciclo pelo Portal USD estão
desativadas.

Em 08/12/2026, oito Checkouts foram consultados diretamente no sandbox. Cada um
ficou aberto em USD, com moeda, valor e ciclo do Price confirmados nos itens da
sessão. As sessões usaram o teste de três dias e Adaptive Pricing desativado.
Nenhuma sessão foi concluída e a consulta confirmou que nenhuma delas gerou
assinatura. O webhook e a adesão completa são exercitados com Stripe simulado
e Postgres local.

## Lote conjunto na Vercel

1. Confira o commit integrado do lote. Em produção, na mesma conta Stripe live
   yTech, prepare um Product por plano e quatro Prices de moeda única por
   Product, conforme a tabela. Preserve os Products, Prices, Payment Links e
   Portal BRL existentes. Confira modo, moeda, centavos, intervalo, quantidade
   licenciada e vínculo com o Product de cada Price.
2. Prepare o Portal live USD com as mesmas operações do sandbox. Use um
   Portal próprio e mantenha o Portal padrão da conta como está. A configuração
   USD é aplicada de acordo com a moeda da assinatura consultada no Stripe.
3. Configure os dois grupos de IDs USD, o Portal USD e a flag de oferta nos
   ambientes corretos no mesmo lote do código. Homologação usa objetos de
   teste. Produção usa objetos live. As variáveis BRL e as chaves/webhooks
   existentes continuam servindo seus respectivos ambientes. Nenhuma migration
   de banco é necessária para esta oferta.
4. Valide na homologação o cadastro nos dois mercados, o retorno do Checkout, a
   preservação do vínculo beta e o acesso Plus. Na produção, confira as
   variáveis, os Prices, o catálogo e o destino do webhook com consultas de
   leitura. Use o Postgres dedicado de QA para dados sintéticos. A autorização
   deste lote não envolve cobrança ou assinatura real de teste.
5. Para suspender novas adesões USD, remova apenas `STRIPE_USD_OFERTA` no
   ambiente afetado e aplique a mudança na Vercel. Mantenha a versão do código,
   os oito IDs e a configuração do Portal para atender Checkouts em andamento,
   webhooks, renovações e assinaturas USD existentes.

Cobranças USD e moeda de repasse são configurações diferentes. O Dashboard live
yTech mostra liquidação padrão em BRL, com conversão de fundos recebidos
em outras moedas na liquidação. A configuração de Stripe Tax está fora deste
lote. Consulte a documentação da Stripe antes de alterar o tratamento fiscal
da oferta.

- [Checkout e preços fixos por moeda](https://docs.stripe.com/payments/checkout/localize-prices)
- [Configuração do Portal](https://docs.stripe.com/customer-management/configure-portal)
- [Stripe Tax e assinaturas](https://docs.stripe.com/billing/taxes/collect-taxes)
