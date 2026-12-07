# Homologação hospedada — 7 de dezembro de 2026

Esta prova usa exclusivamente dados sintéticos e Stripe sandbox. Não é corte de produção.

## Alvos confirmados

- Candidato Git: `0ca3c4ecbb53f0e455e067b4fe3d4f3131a67aea`, tag `yf-lancamento-validado-local-2026-12-07-r3`.
- Vercel: projeto novo `prj_4Mfix06xkS7aw97QWWzb1tSEXfXO`, time `team_6IPOMnOcIYYkEDVqLlKCfocX`; deploy `dpl_9Rx5as3LRDryYPwkRmanotM6s1Ka`, READY. URL `https://yfinnance-homologacao-20261207.vercel.app`.
- Netlify: equipe pessoal `yurimags`, Free Legacy preservado, site `e8c6834e-5a66-4738-958b-e9a2ce9551c6`; deploy `6b16fad84272a2440c7ad12b`, published, fonte Git `0ca3c4e`. URL `https://yfinnance-homologacao-20261207.netlify.app`.
- Contexto técnico production desses projetos de ensaio, **YF_AMBIENTE=homologacao**, Stripe test. Nenhuma variável do projeto de produção anterior foi sobrescrita.
- Banco separado: Neon Free `rapid-water-94447087`, recurso `store_VudXOn9Bhow5gb4G`, PG18.7 São Paulo. Produção permanece no Supabase PG17.6. Não houve cópia de dados pessoais para o Neon.
- Produção anterior preservada: `https://yfinnance.vercel.app`, revisão `5166078bbefa2409bc3f22e8684f7354ffcb0722`.

## Build e respostas públicas

Primeiro build Netlify `6b16f98a0cb929f61dab986e` falhou no scanner: três valores públicos haviam sido classificados como Secret no importador de ambiente: `YF_AMBIENTE`, `AWS_LAMBDA_JS_RUNTIME` e `STRIPE_PRICE_ID`. Os logs identificaram esses três valores públicos no código/documentação; não apontaram credencial real. Foram recriadas somente essas três variáveis como configuração pública, com os mesmos valores. Scanner, cifra, CA, papéis, autenticação e Secret das credenciais permaneceram ativos. Retry com a mesma revisão publicou em 22 segundos; não foi necessário ignorar caminhos ou valores no scanner.

Consulta HTTP pública direta, sem interceptação, depois do deploy:

| Destino | Rota | Resultado | Tempo observado |
| --- | --- | --- | --- |
| Netlify | `/api/saude` | 200, `ok=true` | 8.528 ms, primeira invocação |
| Netlify | `/api/cadastro/oferta` | 200, preço test BRL1.990/mês, 14 dias | 354 ms |
| Vercel | `/api/saude` | 200, `ok=true` | 710 ms na primeira prova |
| Vercel | `/api/cadastro/oferta` | 200, mesma oferta test | 629 ms na primeira prova |

Essas amostras não provam latência sob carga. O ensaio de 50 mil lançamentos encontrou violações de tempo HTTP e tem evidência própria; o corte permanece bloqueado até resolução e nova medição.

## Navegador real e aplicação real

Chrome, sem interceptação de API, usuário e dados inteiramente sintéticos:

1. Cadastro público na homologação Vercel mostrou a oferta correta e abriu Checkout sandbox real. Não foi informado cartão.
2. Checkout retornou ao mesmo navegador; formulário Finalize sua conta aceitou nome/senha sintéticos e provisionou `t0657cc01b31fae988943e82e15518ebd`.
3. Primeiro acesso: criada **Conta Alfa Sandbox**, saldo inicial R$1.500,00; despesa **Mercado sintético r3**, R$25,90, categoria Alimentação/Mercado.
4. Dashboard e recarga real mantiveram saldo **R$1.474,10**, despesa R$25,90 e registro visível. Identidade visual e quatro áreas presentes.
5. Perfil → Minha assinatura → Abrir portal abriu o Portal Stripe real em sandbox com o mesmo cliente: plano R$19,90/mês, trial até21/dez, sem método, fatura de trial R$0,00 paga. Link de retorno trouxe a sessão ao app. URLs temporárias do Portal não são evidência pública e não devem ser registradas.
6. Clock anexado ao mesmo cliente avançou até21/dez18:38UTC. Stripe cancelou a assinatura sem cartão e o webhook genuíno atualizou o registro. Recarregar o app mostrou **“sua assinatura foi cancelada”**, Perfil restrito a assinatura, Meus dados e saída, sem navegação financeira. A prova Stripe/ledger está em `cobranca-hospedada-r3-clock.md/json`.
7. Segundo cadastro pela URL Netlify chegou ao Checkout sandbox real e retornou ao formulário Finalize sua conta. O clique Criar conta e entrar foi executado. A conclusão e os tempos desse provisionamento ainda precisam ser conferidos; não foram marcados como aprovados.

O Chrome bloqueou a automação da aba Beta por interface de outra extensão durante o ensaio. Foram observados também timeouts de CDP e aviso de menu1Password; esses erros de ferramenta não são prova de falha do produto. A sessão e a aba foram preservadas. A investigação do estado autoritativo Stripe/banco continua independentemente desse bloqueio.

## Escopo e limites

WhatsApp/Instagram continuam adiados por decisão explícita do titular; chamadas promocionais dependentes de WhatsApp estão corrigidas no workspace, com capacidade real `disponivel===true`, mas ainda não fazem parte deste deploy. Open Finance pausado; IA externa desligada; OCR local de servidor preservado.

Esta evidência não cobre ainda renovação paga sandbox, inadimplência, exclusão com assinatura, novo webhook Netlify, Telegram com entrega ao chat, operação recorrente ou o corte final. Não substitui a suíte completa nem os demais testes de navegador em desktop/celular, claro/escuro. Nenhuma cobrança real, compra, plano pago ou mensagem a terceiros foi realizada.
