# ANDAMENTO — Fase T

> ## ⛔ ESTE ARQUIVO É O ESTADO DA EXECUÇÃO. ATUALIZE-O EM TEMPO REAL.
>
> **Não é um relatório escrito no fim.** É o estado vivo da Fase T, e a regra é
> uma só:
>
> **Toda vez que um passo muda de estado, este arquivo muda junto — na mesma
> resposta, antes de começar o passo seguinte.**
>
> | evento | o que atualizar |
> |---|---|
> | comecei um passo | status → `EM ANDAMENTO`, carimbar hora de início |
> | terminei um passo | status → `OK`, colar a **evidência** (saída real do comando) |
> | um passo falhou | status → `FALHOU`, colar o erro **literal**, e abrir linha no §5 |
> | descobri algo novo | linha no §5 (achados) ou §6 (decisões pendentes) |
>
> ⚠️ **Evidência não é descrição.** "os testes passaram" não é evidência; o
> bloco com `ℹ fail 0` é.
>
> ⚠️ **Nunca marque `OK` por antecipação.**

**Fase:** T — a cobrança nasce, o bot fala, e as três compras saem do papel
**Aberta em:** 25/08/2026, no encerramento parcial da Fase S
**Prompt:** `PROMPT-SAAS-FASE-T.md`
**De onde vem:** `docs/ANDAMENTO-FASE-S.md` (Fase S encerrada com 4 de 5 passos `OK`)
**Última atualização deste arquivo:** 28/08/2026 21:18 — 2ª tentativa: rodadas 1 e 2 em `fail 0`. Antes: 28/08 19:10 — 2ª tentativa do T.4, rodada 1 em `fail 0`. Antes: 28/08 16:00 — ⛔ o conector do Stripe é **somente-leitura** (F-8). Antes: 28/08 15:45 — segunda tentativa do T.4 armada, com **repouso entre as rodadas**. Antes: 28/08 15:30 — 7/7 fumaças na linha de base. Antes: 28/08 15:20 — ⛔ **a rodada tripla NÃO fechou**: `0 / 0 / 1`. Antes: 28/08 14:45 — rodadas 1 e 2 do T.4 em `fail 0`; a 3 em curso. Antes: 28/08 14:35 — rodada 1 do T.4 fechou `fail 0`; rodada 2 em curso. O conector do Stripe apareceu, e **não serve** (F-5). Antes disso: 28/08 14:05 — o dono respondeu as quatro perguntas. T.3 `OK`; T.1 e T.2 em andamento; T.4 na rodada 1

---

## ⛔ 0. LEIA ISTO ANTES DE COMEÇAR

**Os três passos desta fase começam com uma ação do DONO.** Nenhum deles é
destravado por código, e é por isso que a primeira coisa a fazer é perguntar.

| passo | o que falta, e só o dono pode dar |
|---|---|
| **T.1** Stripe | acesso: conector, CLI ou os ids criados por ele no Dashboard |
| **T.2** Telegram | o `TELEGRAM_BOT_TOKEN` de um bot real, e o `chat_id` dele |
| **T.3** compras | D-4 (GSAP), D-6 (Supabase pago), D-8 (senha de produção) |

⛔ **O S.4 não foi adiado por dúvida.** Verificado em 25/08/2026: não há conector
Stripe na sessão, não há `stripe` CLI, e o `.env` tem só as duas URLs de banco.
As três variáveis do Stripe no Vercel são *Sensitive* e **não se leem de volta** —
`vercel env pull` devolve todas mascaradas, com 13 caracteres.

⛔ **O código do T.2 está PRONTO, testado e provado vivo.** 15 casos verdes e uma
entrega sintética contra o preview que virou pendência de verdade. Não reescreva
nada: o que falta é exclusivamente a credencial.

---

## 1. A régua: o que é "pronto"

Definida pelo dono na Fase P, e não negociável dentro desta:

| escopo | o que conta como pronto |
|---|---|
| **DEV** | ambiente **totalmente pronto e funcional** — suíte 100% verde, app subindo, rotas respondendo |
| **PRODUÇÃO** | **apenas** o banco de produção criado, espelhando a **estrutura** do de dev. Nada mais |
| **Deploy** | **somente Vercel**, e **somente preview**. `--prod` está fora |
| **Stripe** | configurado por inteiro. **Nenhuma cobrança executada** |

⛔ **Fora de escopo:** promover para produção, apontar DNS, comprar domínio,
vender para cliente real, cobrar de alguém.

---

## 2. Placar

| # | Passo | Estado | Evidência |
|---|---|---|---|
| **T.1** | Stripe: produto, preço, Payment Link e webhook | 🟡 `EM ANDAMENTO` | D-1 respondida em 28/08: saída **(a) Dashboard**, em **sandbox**. Aguardando os ids do dono |
| **T.2** | O assistente prova ponta a ponta, com bot real | 🟡 `EM ANDAMENTO` | bot criado e `chat_id` real obtido em 28/08. Aguardando o dono publicar as variáveis |
| **T.3** | As três compras: D-4, D-6, D-8 | ✅ `OK` | perguntado e respondido em 28/08: **nenhuma compra saiu**, e a D-8 foi **dispensada** pelo dono. Ver §3 |
| **T.4** | A rodada tripla verde, com a instância DESCANSADA | 🔴 `FALHOU` (1ª tentativa) · 🟡 2ª em curso | `0/0/1` coladas. **2ª tentativa: as três com 2 h de repouso ENTRE elas** — ver §3 |

**Legenda:** ⬜ `PENDENTE` · 🟡 `EM ANDAMENTO` · ✅ `OK` · 🔴 `FALHOU` · ⏸️ `BLOQUEADO`

**Progresso:** 1 de 4 passos em `OK`.

> ### ⛔ Esta tabela decide como a fase termina
>
> | o que a tabela mostra | saída |
> |---|---|
> | **qualquer** item fora de `OK`, ou decisão aberta no §6 | **A** — gerar a `PROMPT-SAAS-FASE-U.md` e o `docs/ANDAMENTO-FASE-U.md` |
> | os 4 em `OK`, **cada um com evidência colada no §3** | **B** — imprimir o banner `TERMINAMO YUYUZAO` |
>
> ⚠️ **`OK` sem evidência no §3 não é `OK`.** Na dúvida entre A e B, **é A**.

---

## 3. Detalhe por passo

### T.1 — Stripe

**Estado:** 🟡 `EM ANDAMENTO` desde 28/08/2026 14:01 — **a D-1 foi respondida**, e o
que falta agora são os ids que só o Dashboard produz.

⛔ **O conector do Stripe apareceu durante esta sessão, e foi conferido: ele não
resolve.** Medido em 28/08 14:33:

```
list_available_accounts_or_orgs
  → {"accounts":[{"stripe_context":"acct_1U5DPo2MxD6YAe57","livemode":true,"name":"yTech"}]}

GetProducts  livemode: false  → falha
GetProducts  livemode: true   → {"object":"list","data":[],"has_more":false,"url":"/v1/products"}
```

⛔ **E há uma segunda parede, pior que a primeira.** Em 28/08 16:00, **com
autorização explícita do dono** para criar em live, as duas escritas foram
recusadas:

```
PostProducts         → Your API key does not have the required permissions for 'PostProducts'
PostWebhookEndpoints → Your API key does not have the required permissions for 'PostWebhookEndpoints'
```

⚠️ **A chave do conector é SOMENTE-LEITURA.** Ele não cria em live nem em
sandbox — a autorização do dono não tinha o que destravar. **Nada foi criado.**

⚠️ **Uma conta, e só em live.** O dono escolheu **sandbox**, e o conector não
alcança sandbox — as duas coisas não se cruzam. ⛔ **Nada foi criado em live, e
nada será:** um preço no Stripe é imutável, e criar em live contraria a escolha
explícita do dono. A saída **(b)** está descartada por medição, não por
preferência.

**Medido em 21/08/2026 — não reconferir:**

```
contas disponíveis : acct_1U5DPo2MxD6YAe57  ("yTech")  livemode: true
produtos           : 0
preços             : 0
webhook endpoints  : 0
```

⛔ **O bloqueio é de FERRAMENTA, não de decisão** (achado E-1 da Fase S). As três
saídas, e a primeira coisa a fazer é perguntar qual:

**(a)** o dono cria no Dashboard e passa os ids + o `whsec_`;
**(b)** o dono conecta o conector do Stripe numa sessão interativa;
**(c)** o dono instala o `stripe` CLI e faz `stripe login`.

⚠️ **A D-1 volta junto.** O conector da Fase R só tinha contexto **live**. Se a
resposta for (a) ou (c), o sandbox volta a ser possível — e a resposta da D-1
pode mudar.

⚠️ As três variáveis do Stripe estão no preview com **placeholders sintéticos**
(**D-7**). Trocá-las exige **redeploy** e reapontar o alias.

### A receita entregue ao dono em 28/08, para ele executar no Dashboard

⚠️ **Tudo em SANDBOX (test mode).** O seletor fica no topo do Dashboard.

| # | o quê | detalhe que não pode variar |
|---|---|---|
| 1 | **Produto** | nome livre |
| 2 | **Preço** | **recorrente**, **mensal**, moeda **BRL**, **R$ 19,90 = `unit_amount: 1990`** (decidido em 28/08). ⛔ **Preço no Stripe é IMUTÁVEL** — errar o valor significa criar outro e abandonar o primeiro |
| 3 | **Payment Link** | modo **assinatura**, apontando para o preço acima, **coletando e-mail**. ⛔ O app **não cria sessão de checkout** (ADR-0045 §2), e o e-mail é a chave que liga o pagamento à conta (ADR-0042 §7.1) |
| 4 | **Webhook** | URL `https://yfinnance-preview.vercel.app/api/stripe/webhook`, com **os seis eventos e só eles** |

**Os seis eventos, lidos de `src/integracoes/stripe.mjs:227`:**

```
checkout.session.completed
customer.subscription.created
customer.subscription.updated
customer.subscription.deleted
invoice.payment_failed
invoice.payment_succeeded
```

**E as três variáveis, que só o dono publica** (achado **F-3**: o agente não
digita segredo):

```
vercel env add STRIPE_SECRET_KEY     preview --sensitive --force   # sk_test_…
vercel env add STRIPE_WEBHOOK_SECRET preview --sensitive --force   # whsec_…
vercel env add STRIPE_PRICE_ID       preview --sensitive --force   # price_…
```

⚠️ `--force` porque as três **já existem** com os placeholders sintéticos da
**D-7**. O comando pergunta o valor num prompt — nada vai para a linha de
comando nem para o histórico do shell.

**Evidência:** _(colar os ids criados: `prod_…`, `price_…`, `plink_…`, `we_…`)_

---

### T.2 — O assistente ponta a ponta

**Estado:** 🟡 `EM ANDAMENTO` desde 28/08/2026 14:03 — **o bot existe**, e o
`chat_id` real está na mão do dono.

⛔ **O código está pronto. NÃO o reescreva.** Feito e provado na Fase S:

| peça | onde |
|---|---|
| `POST /api/telegram/webhook`, `secret_token` em tempo constante | `src/http/api.mjs` |
| idempotência por `update_id` | `src/migrations-pg/tenant/004-telegram-updates.sql` |
| despacho compartilhado com o laço de polling | `assistente.tratarUpdate` |
| anexo no `bytea` de `arquivos_importados` | `telegram.baixarBytes` |
| 15 casos verdes, `fetch` injetado | `tests/telegram-webhook.test.mjs` |

**Provado vivo em 25/08/2026, com entrega sintética** — a saída inteira está no
§3 do `docs/ANDAMENTO-FASE-S.md`. Em resumo: a mensagem virou pendência com o
valor certo (`-4580`), a reentrega **não** criou a segunda, o estranho foi
ignorado, e `transacoes` ficou em **0**.

**O que falta, e só isso:** um `TELEGRAM_BOT_TOKEN` de verdade.

⚠️ O `TELEGRAM_CHAT_ID` do preview hoje é **sintético** (`555000111`) e precisa
ser trocado pelo real.

⚠️ **A prova que falta é a RESPOSTA no chat.** Sem token, `responder` falha e o
desfecho fica `erro` — foi o que aconteceu nas duas entregas sintéticas. Com
token, o desfecho tem de ser `recebida`.

### A receita entregue ao dono em 28/08 — quatro comandos, e são dele

⛔ **Os quatro tocam segredo ou PII, e por isso o agente não os executa.** Ele
faz o que vem depois: redeploy, alias, aquecimento e a verificação no banco.

```
vercel env add TELEGRAM_BOT_TOKEN      preview --sensitive --force
vercel env add TELEGRAM_CHAT_ID        preview --sensitive --force
vercel env add TELEGRAM_WEBHOOK_SECRET preview --sensitive --force
```

⚠️ **O `TELEGRAM_WEBHOOK_SECRET` tem de ser NOVO** (achado **F-4**: o antigo é
`Sensitive` e irrecuperável). Mínimo de 32 caracteres, gerado pelo próprio dono:

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

E o registro no Telegram, **depois** do redeploy, com o **mesmo** segredo:

```
curl -X POST "https://api.telegram.org/bot<TOKEN>/setWebhook" -H "content-type: application/json" -d "{\"url\":\"https://yfinnance-preview.vercel.app/api/telegram/webhook\",\"secret_token\":\"<SEGREDO>\",\"allowed_updates\":[\"message\",\"callback_query\"]}"
```

**Evidência:** _(colar a linha de `entrada_mensagens`, SEM PII, e o desfecho
`recebida` em `telegram_updates`)_

---

### T.3 — As três compras

**Estado:** ✅ `OK` — perguntado e respondido em 28/08/2026 14:02.

⛔ **Um agente NÃO compra nada.** Este passo é perguntar, registrar a resposta, e
fazer a parte técnica que a compra destrava.

| # | o quê | estado em 25/08/2026 |
|---|---|---|
| **D-6** | plano pago da Supabase | decidido em 22/08, **não comprado** |
| **D-4** | licença comercial do GSAP | decidida em 22/08, **não comprada** |
| **D-8** | trocar a senha do banco de produção | **sem resposta do dono** |

**Evidência — a resposta do dono, literal, em 28/08/2026 14:02:**

```
Nada pago feito, nao sera preciso trocar a senha do banco
```

**O que isso quer dizer, item por item:**

| # | resultado | consequência |
|---|---|---|
| **D-6** | ❌ **não comprada** | ⛔ o teto de burst da instância de dev **continua**. É a causa medida das 23 falhas do T.4 na Fase S (C-1), e ela **não foi removida** — o T.4 desta fase depende de repouso, e não de plano pago |
| **D-4** | ❌ **não comprada** | o README **continua declarando a pendência**, e está certo assim. Nenhuma linha muda |
| **D-8** | ✅ **dispensada pelo dono** | a senha do banco de produção **não será trocada**. Decisão registrada; o risco residual é o do §6 (banco vazio, senha nova) |

⚠️ **O passo está `OK` porque o que ele pedia era perguntar e registrar** — e as
três respostas estão acima. ⛔ **Ele NÃO está `OK` no sentido de "as compras
saíram"**: saíram zero de duas, e isso está dito com todas as letras.

---

### T.4 — A rodada tripla, com a instância descansada

**Estado:** 🟡 `EM ANDAMENTO` — desde 28/08/2026 13:51. **Herdado da Fase S, e ela não conseguiu fechá-lo.**

⛔ **A condição do T.4.1 está satisfeita pela primeira vez.** A instância passou
**três dias** sem carga (última suíte: 25/08). Medido em 28/08/2026 13:50, antes
de qualquer rodada:

```
conexao_ms 351 | select1_ms 18 | schemas 16 em 40 ms
```

⚠️ **18 ms.** O mesmo `select 1` custava **15.172 ms** no pior momento da Fase R
(C-1). É a janela que a Fase S nunca teve, e é por isso que as três rodadas
começam agora, antes de qualquer outra coisa.

⚠️ Campo limpo antes de começar (regra 11): nenhum `node --test` vivo na máquina
— os 9 `node.exe` da sessão são o gateway e os servidores MCP.

⛔ **O código está verde.** Medido em 25/08/2026, sobre o commit final da Fase S:

```
final-1.txt    ℹ tests 893 ℹ pass 871 ℹ fail 22
final-2.txt    ℹ tests 893 ℹ pass 892 ℹ fail 1
final-3.txt    ℹ tests 893 ℹ pass 893 ℹ fail 0
```

A rodada 3 fechou **893/893**. As 23 falhas das duas primeiras são de
**infraestrutura**, com a assinatura do achado **C-1**:

```
✖ DESEMPENHO — primeira página (400 linhas) levou 15509ms; o limite é 1600ms
    6  Error: Connection terminated unexpectedly
    5  Client has encountered a connection error and is not queryable
```

⚠️ **As falhas se concentram nas duas primeiras rodadas e somem na terceira** —
o oposto do que um defeito de código faria.

**O que fazer, e o que NÃO fazer:**

- ⛔ **não rode as três seguidas depois de um dia inteiro de suítes.** Foi assim
  que a Fase S falhou este critério: a instância chega estrangulada na primeira;
- ✅ **rode com a instância DESCANSADA.** A recuperação é por repouso e leva
  horas (C-1: 15.172 ms às 02:35 → 210 ms às 10:48, sem nenhuma mudança);
- ⛔ **não afrouxe o teto do `desempenho.test.mjs` para caber.** Ele mede
  desempenho, e já foi consertado uma vez por medir a coisa errada (C-5);
- ✅ **a D-6 resolve isto de vez.** O plano pago tira o teto de burst.

### A tentativa de 28/08/2026 — e ela FALHOU

**As três rodadas, coladas:**

```
t4-1.txt   ℹ tests 893  ℹ pass 893  ℹ fail 0    ℹ duration_ms 502723.1623
t4-2.txt   ℹ tests 893  ℹ pass 893  ℹ fail 0    ℹ duration_ms 557723.0246
t4-3.txt   ℹ tests 893  ℹ pass 892  ℹ fail 1    ℹ duration_ms 561733.1983
```

**A única falha das três rodadas, literal:**

```
test at testsdesempenho.test.mjs:185:1
✖ DESEMPENHO — 50.000 lançamentos: leitura, totais, busca e relatórios (63848.5128ms)
  AssertionError [ERR_ASSERTION]: primeira página (400 linhas) levou 23814ms; o limite é 1600ms
      at conferir (file:///C:/financas/tests/desempenho.test.mjs:114:10)
```

⛔ **O teto de 1.600 ms NÃO foi tocado** (T.4.2). Ele mede desempenho, e já foi
consertado uma vez por medir a coisa errada (C-5). Movê-lo para caber seria matar
o portão para ganhar um `OK`.

### ⛔ O que esta tentativa provou, e o que ela não provou

**Provou** que o código está verde: **893/893 em duas rodadas seguidas**, e a
terceira falhou **um** teste — um teste de relógio, não de lógica.

**Não provou** o critério, que é três seguidas. E o motivo tem número:

| rodada | duração | `select 1` |
|---|---|---|
| — (antes de tudo) | — | **18 ms** |
| 1 | 502.723 ms | — |
| 2 | 557.723 ms (**+11%**) | — |
| 3 | 561.733 ms, com `fail 1` | — |
| — (logo depois) | — | **46 ms** (**2,5×**) |

⚠️ **As três rodadas gastaram a janela que os três dias de repouso abriram.** É o
C-1 visto de dentro: nada mudou no código entre a rodada 1 e a 3 — mudou o
crédito de burst.

### ⚠️ E o padrão se INVERTEU em relação à Fase S

| | rodada 1 | rodada 2 | rodada 3 |
|---|---|---|---|
| **Fase S** (instância chegou estrangulada) | `fail 22` | `fail 1` | `fail 0` |
| **Fase T** (instância chegou descansada) | `fail 0` | `fail 0` | `fail 1` |

⛔ **Nenhum defeito de código produz os dois padrões.** Um defeito não melhora
sozinho ao longo de três rodadas (Fase S) nem piora sozinho (Fase T). **Crédito
de burst produz exatamente os dois**: a Fase S começou no fundo e foi se
recuperando enquanto rodava; a Fase T começou cheia e foi se esvaziando.

**O que fecha isto de vez:** a **D-6**, e ela **não foi comprada** (T.3). Sem ela,
o critério depende de a instância aguentar **três rodadas seguidas** com o
crédito que o repouso acumulou — e 28/08 mostrou que ela aguenta **duas**.

---

## 4. Diário de execução

> Uma linha por evento, **a mais recente no topo**.

| quando | passo | o que aconteceu |
|---|---|---|
| 28/08 21:18 | T.4 | ✅ **2ª tentativa, rodada 2/3: `ℹ tests 893 ℹ pass 893 ℹ fail 0`, em 512.394 ms.** ⚠️ **Compare com a 1ª tentativa, onde a rodada 2 levou 557.723 ms** — 45 s a menos, e a única diferença são as 2 h de repouso. Repouso 3 em curso; a rodada que decide começa por volta das 23:17 |
| 28/08 21:09 | T.4 | ⚠️ **Pulso antes da rodada 2: `conexao=175ms select1=17ms`.** Praticamente idêntico aos **18 ms** que **três dias** de repouso deram, e contra **46 ms** logo após a drenagem. ⛔ **Duas horas recompõem o crédito tão bem quanto três dias** — o custo do C-1 é muito menor do que a Fase R fazia parecer, desde que se pague em espera |
| 28/08 19:10 | T.4 | ✅ **2ª tentativa, rodada 1/3: `ℹ tests 893 ℹ pass 893 ℹ fail 0`, em 500.431 ms.** ⚠️ **É a rodada mais RÁPIDA já medida** (500.431 ms contra 502.723 ms da 1ª tentativa) — as 2 h de repouso devolveram a instância cheia. Repouso 2 em curso; rodada 2 por volta das 21:09 |
| 28/08 19:02 | T.4 | ⚠️ O pulso diagnóstico do script falhou (`pulso.mjs` mora no scratchpad e não enxerga o `node_modules` do repo). **Não afeta a rodada** — só a medição auxiliar. Corrigido com `createRequire` apontando para o projeto, a tempo das rodadas 2 e 3 |
| 28/08 16:00 | T.1 | ⛔ **O conector do Stripe é SOMENTE-LEITURA — e isso o descarta por completo.** Com autorização explícita do dono para criar em live, `PostProducts` e `PostWebhookEndpoints` **recusaram os dois**: `Your API key does not have the required permissions`. **Nada foi criado.** Achado **F-8** |
| 28/08 15:58 | T.1 | ✅ **O valor da assinatura está decidido: R$ 19,90/mês (1990 centavos), BRL, recorrente mensal.** ⚠️ O dono perguntou de quem era a assinatura antes de responder — é o que **os usuários** pagam para usar o yFinnance, confirmado em `src/cobranca.mjs` (o evento vira estado de **assinante**, via `core/assinantes.mjs`), e não o que o dono paga |
| 28/08 15:45 | T.4 | 🟡 **Segunda tentativa armada: três rodadas com 2 h de repouso ENTRE cada uma** (~6,5 h no total). ⚠️ **Isto não afrouxa o critério** — o critério é "três rodadas seguidas em `fail 0`", e não "três rodadas em meia hora". Espaçá-las é **obedecer** o T.4.1 ("com a instância DESCANSADA"), depois de 28/08 medir que coladas elas gastam a janela |
| 28/08 15:40 | T.2 | `TELEGRAM_CHAT_ID` do preview trocado pelo **id real do dono** (o sintético `555000111` saiu). ⚠️ **Não é verificável por leitura** — a variável é `Sensitive`, e a listagem ainda mostra `3d ago`. A prova real vem no T.2.4: se o id estivesse errado, o assistente ignoraria a mensagem do dono |
| 28/08 15:30 | — | ✅ **Linha de base do preview, três dias depois da Fase S e ANTES de qualquer troca de variável: 7 de 7 fumaças bateram.** ⚠️ O aquecimento cobrou **11,4 s** na primeira requisição (E-9) e depois tudo voltou a centenas de ms. ⚠️ **A fumaça 6 passou com o segredo PLACEHOLDER da D-7** — ela **tem de ser refeita** com o `whsec_` real (T.1.7), senão mede a rejeição errada |
| 28/08 15:20 | — | ✅ **Limpeza de schemas rodada (regra 13)**: nenhum schema de teste sobrou, `vacuum full` feito, banco em **12 MB**. ⚠️ `tenant_preview` ficou de pé e **está certo** — é o assinante do preview, não lixo de suíte |
| 28/08 15:18 | T.4 | ⛔ **Pulso medido logo APÓS as três rodadas: `select 1` em 46 ms**, contra 18 ms antes. 2,5× — mas **longe** dos 23.814 ms que o teste de desempenho viu. Achado **F-6** |
| 28/08 15:15 | T.4 | 🔴 **A RODADA TRIPLA NÃO FECHOU, e não vai ser maquiada.** `fail 0` / `fail 0` / **`fail 1`**. A única falha é `DESEMPENHO — 50.000 lançamentos`, com a assinatura literal do C-1: **23.814 ms contra um teto de 1.600 ms**. ⛔ O teto **não foi tocado** (T.4.2) |
| 28/08 14:45 | T.4 | 🟡 **rodada 3 de 3 iniciada** — a que decide o critério |
| 28/08 14:44 | T.4 | ✅ **RODADA 2 TAMBÉM LIMPA: `ℹ tests 893 ℹ pass 893 ℹ fail 0`**, em 557.723 ms. ⚠️ **11% mais lenta que a 1** (502.723 ms → 557.723 ms) sem nenhuma mudança de código — é o crédito de burst do C-1 sendo consumido pelas próprias rodadas. A janela do repouso **se gasta**, e dá para vê-la se gastando |
| 28/08 14:35 | T.4 | 🟡 **rodada 2 de 3 iniciada**, logo após a 1 |
| 28/08 14:33 | T.1 | ⛔ **O conector do Stripe apareceu na sessão — e NÃO serve.** Ele oferece **uma** conta, `acct_1U5DPo2MxD6YAe57`, com `livemode: true` e nada mais. Uma leitura com `livemode: false` **falha**. A saída **(b)** morre aqui, e o T.1 segue pela **(a)**. Achado **F-5** |
| 28/08 14:30 | T.4 | ✅ **RODADA 1 FECHOU LIMPA: `ℹ tests 893 ℹ pass 893 ℹ fail 0`**, em 502.723 ms. ⛔ **É a primeira vez na série que uma PRIMEIRA rodada passa** — na Fase S ela deu `fail 22`. O repouso do C-1 é a única variável que mudou |
| 28/08 14:05 | T.2 | ⛔ **As nove variáveis do preview são TODAS `Sensitive`** (`vercel env ls` colado no §3). O `TELEGRAM_WEBHOOK_SECRET` **não se lê de volta**, então o T.2.3 vai pelo caminho da **rotação dos dois lados juntos**, e não pelo reaproveitamento |
| 28/08 14:03 | T.2 | 🟡 bot real criado pelo dono e `chat_id` real obtido. ⛔ **O token foi colado no chat** — achado **F-3**, e ele tem de ser revogado no @BotFather assim que o passo fechar |
| 28/08 14:02 | T.3 | ✅ **`OK`** — as três respondidas: D-4 e D-6 **não compradas**, D-8 **dispensada** pelo dono. Zero compras. Ver §3 |
| 28/08 14:01 | T.1 | ✅ **A D-1 caiu na quarta vez de ser perguntada:** saída **(a)**, o dono cria no Dashboard, e em **sandbox**. ⚠️ Sandbox torna a régua "nenhuma cobrança executada" garantida por construção |
| 28/08 13:51 | T.4 | 🟡 **rodada 1 de 3 iniciada**, com a instância medida descansada (`select 1` em 18 ms). É a condição do T.4.1, satisfeita pela primeira vez na série |
| 28/08 13:50 | T.4 | **Pulso da instância de dev medido antes de qualquer coisa:** conexão 351 ms, `select 1` **18 ms**, 16 schemas no catálogo. Três dias de repouso desde a Fase S — achado **F-1** |
| 28/08 13:49 | T.1 | ⛔ **O bloqueio de ferramenta do §0 CONTINUA, e foi reconferido nesta sessão** (não é transcrição): sem conector Stripe, sem `stripe` CLI, e o `.env` segue com as duas URLs de banco e mais nada. Achado **F-2** |
| 25/08 | — | Fase T aberta no encerramento parcial da Fase S (4 de 5 `OK`). Diagnósticos transcritos. Nada executado ainda |
| 25/08 | T.4 | Herdado da Fase S: a rodada tripla não fechou. 893 testes nas três, `fail 22 / 1 / 0`. Infraestrutura, não código — ver §3 (T.4) |

---

## 5. Achados

> Herdados das Fases P, Q, R e S. Achados novos entram no fim, a partir de **F-1**.
>
> ⚠️ **A série é `F`, e não `E`.** A Fase S usou `E-1` a `E-12`, depois de a `D`
> ter colidido com as DECISÕES do §6. Duas coisas diferentes com o mesmo nome no
> mesmo documento é a ambiguidade que envelhece pior.

### Os que mudam como se trabalha

| # | achado | impacto |
|---|---|---|
| A-11 | Duas rodadas de `node --test` simultâneas contra o mesmo Postgres produzem erros **falsos** | nunca medir a suíte com outra rodada em curso |
| A-19 | Matar `npm test` **não mata os filhos**: cada um segura conexão | interromper a suíte é matar a ÁRVORE |
| B-10 | `nohup npm test &` DESTACA a suíte: ela segue rodando invisível | rodada longa vai com o `run_in_background` da ferramenta |
| C-1 | ⛔ **O estrangulamento da instância se DESFAZ com o repouso.** 15.172 ms às 02:35; **210 ms** às 10:48, sem nenhuma mudança | é crédito de burst, não código. A janela de trabalho é finita e se paga em horas de espera |
| C-6 | `npm test \| tail -N` **perde o placar** — a lista de falhas vem DEPOIS dos totais | rodada longa vai para arquivo inteiro, e o `grep` vem depois |
| **E-9** | Depois de `vercel alias set`, a **primeira** requisição ainda pode cair na instância quente do deploy ANTIGO | aquecer com `GET /api/saude` antes de medir qualquer coisa |

### Os defeitos de PRODUÇÃO (herdados, todos corrigidos)

| # | achado | onde |
|---|---|---|
| B-4 | Schema de assinante inexistente resolve em `util` **em silêncio** | corrigido; ADR-0065 |
| C-8 | Cinco rotas `GET /api/<coisa>/:id` respondiam `200 null` no lugar de 404 — **uma Promise nunca é nullish** | corrigido |
| C-21 | `preparar-banco` preparava **dois bancos diferentes** na mesma execução | corrigido; ADR-0066 |
| C-23 | Sem `.vercelignore`, o deploy subia `dados/` — o SQLite **real** do dono | corrigido |
| C-24 | `api/proxy.mjs` derrubava toda requisição de API com 500 (`ERR_INVALID_URL`) | corrigido na Fase S |
| **E-2** | ⛔ **O modo de UM assinante nunca teve schema para servir.** `ctx.db` era o REGISTRO, e `usuarios` não existe lá | corrigido com `YF_ASSINANTE`; ADR-0067 |
| **E-11** | ⛔ **Chave de configuração declarada, validada, documentada e NUNCA LIDA.** A rota do webhook respondia 404 em tudo, e a suíte ficava verde | corrigido; portão novo em `entrypoint-hospedado.test.mjs` |
| **E-12** | ⛔ **`backups/` na raiz escapava dos DOIS ignores** — é o C-23 pela outra porta | corrigido; portão em `deploy.test.mjs` |

### Os que ensinam a medir

| # | achado |
|---|---|
| C-5 | ⛔ O portão de desempenho **não media desempenho**: `medir()` era síncrono e o cronômetro parava na criação da Promise |
| C-9 | `try/catch` **síncrono** sobre função async não captura nada |
| C-12 | `assert.throws` **devolve `undefined`** — é o C-9 na forma síncrona |
| **E-6** | ⛔ **`fetch` DESCARTA um `Host` posto pelo cliente, em silêncio.** A fumaça de `Host` forjado **não media nada** — o header nunca saía da máquina. Refeita com `node:https` |
| **E-10** | A trilha do Telegram mentia quando só a **conversa** falhava: `desfecho: 'erro'` com `entrada_id` nulo |

### Os de contexto da Fase S

| # | achado |
|---|---|
| **E-1** | ⛔ Não há Stripe nesta máquina: sem conector, sem CLI, sem chave. É o que bloqueia o T.1 |
| **E-3** | O C-24 escondia o E-2 **por completo** — enquanto tudo morria no adaptador, nada chegava ao banco. "O preview responde" não é "o preview funciona" |
| **E-4** | A borda do Vercel **mudou de resposta** para o `Host` forjado entre duas fases (404 → 500 → 404) |
| **E-5** | ✅ A plataforma **NÃO** consome o corpo do POST antes do handler — provado pelo webhook do Stripe respondendo 400 com diagnóstico de assinatura |
| **E-7** | ✅ A borda **SOBRESCREVE** `x-forwarded-host` — é isso que torna segura a confiança do adaptador nesse header. Virou fumaça permanente (3b) |
| **E-8** | A primeira requisição depois de um `YF_ASSINANTE` novo pode dar 500: o schema nasce nela. Janela de um boot por assinante |

⛔ **A medição de cada um está no §5 do `docs/ANDAMENTO-FASE-S.md`.**

### Os desta fase — a série **F**

| # | achado | medição |
|---|---|---|
| **F-1** | ✅ **O C-1 confirmado pelo lado bom, e com a maior folga já medida.** A instância passou **três dias** sem carga e voltou a `select 1` em **18 ms** | 28/08 13:50, antes de qualquer rodada: `conexao_ms 351 | select1_ms 18 | schemas 16 em 40 ms`. O mesmo `select 1` custou **15.172 ms** no pior momento da Fase R. ⚠️ **Isto não conserta o C-1** — só abre a janela em que ele não atrapalha, e a janela se gasta |
| **F-2** | ⛔ **O bloqueio de ferramenta do T.1 sobreviveu à troca de sessão.** Não é transcrição do §0: foi reconferido em 28/08 | `command -v stripe` → nada; `ToolSearch` por Stripe → nenhuma ferramenta; `.env` → só `DATABASE_URL` e `DATABASE_URL_SESSAO`. É o **E-1** três dias depois, idêntico |
| **F-3** | ⛔ **O token do bot do Telegram foi colado no chat pelo dono.** Um segredo numa transcrição é um segredo publicado — não importa quem digitou | O agente **não** o escreveu em arquivo, em variável nem em URL: os dois comandos que o tocam foram entregues ao dono para ele executar. ⚠️ **O token tem de ser revogado no @BotFather (`/revoke`) assim que o T.2 fechar** |
| **F-4** | ⛔ **As NOVE variáveis do preview são `Sensitive`, e nenhuma se lê de volta** | `vercel env ls preview` em 28/08 14:04: as nove com `value: Hidden`, `type: Sensitive`. Consequência prática: o `TELEGRAM_WEBHOOK_SECRET` da Fase S é **irrecuperável**, e o T.2.3 tem de **rotacionar os dois lados juntos** |
| **F-5** | ⛔ **O conector do Stripe apareceu no meio da sessão — e não destrava nada.** Ele expõe **uma** conta, e só em `livemode: true` | `list_available_accounts_or_orgs` → `acct_1U5DPo2MxD6YAe57`, `livemode: true`, uma só. `GetProducts` com `livemode: false` **falha**; com `livemode: true` devolve `data: []`. ⚠️ **O dono escolheu sandbox** — a ferramenta que chegou e a decisão que existe **não se cruzam**. ⛔ Nada foi criado em live: preço é imutável, e criar ali contrariaria a escolha dele |
| **F-6** | ⛔ **`select 1` NÃO prevê o teste de desempenho — e por muito.** Depois das três rodadas, o `select 1` estava em **46 ms** (2,5× os 18 ms iniciais), enquanto o teste de desempenho via **23.814 ms** numa página de 400 linhas — **15× o teto** | O estrangulamento do C-1 **não aparece numa consulta trivial**: ele morde a carga sustentada. ⚠️ **Consequência para quem for tentar de novo:** um pulso verde antes de começar **não é licença** para dizer que a rodada tripla vai fechar. O pulso mede se a instância está viva, não se ela tem crédito para 26 minutos de suíte |
| **F-7** | ⛔ **O padrão das rodadas se INVERTEU entre a Fase S e a T, e é isso que absolve o código** | Fase S: `22 → 1 → 0` (melhorando). Fase T: `0 → 0 → 1` (piorando). **Nenhum defeito de código produz os dois.** Crédito de burst produz os dois: a S começou no fundo e se recuperou enquanto rodava; a T começou cheia e se esvaziou. É o argumento mais forte já reunido de que o C-1 é infraestrutura |
| **F-8** | ⛔ **O conector do Stripe é SOMENTE-LEITURA — e é isto que o mata, não o `livemode`** | Com **autorização explícita do dono** para criar em live, `PostProducts` e `PostWebhookEndpoints` devolveram `Your API key does not have the required permissions`. ⚠️ **Duas paredes independentes:** o conector só alcança live (F-5) **e** não escreve. Uma autorização não destrava uma permissão que a chave não tem. ⛔ **Nada foi criado em live.** O T.1 volta inteiro para o Dashboard, e a escolha original do dono (**sandbox**) volta a ser a melhor — o motivo que o fez cogitar live era "o agente consegue", e o agente não consegue |

---

## 6. Decisões pendentes do dono

> ⛔ Um agente **não decide** nada desta lista. Pare e pergunte.

### D-1 (volta pela terceira vez) — Stripe em LIVE, sandbox, ou pelo Dashboard

A Fase R adiou; a Fase S descobriu que o adiamento tinha virado **bloqueio de
ferramenta** (achado E-1) e adiou de novo, com o dono ciente.

⚠️ **Pergunte as DUAS coisas juntas:** como destravar o acesso (conector, CLI ou
ids pelo Dashboard) e, se o acesso vier por CLI ou Dashboard, **live ou
sandbox** — porque aí o sandbox volta a ser possível.

**Estado:** ✅ **RESPONDIDA em 28/08/2026**, na quarta vez de ser perguntada.

| pergunta | resposta do dono |
|---|---|
| como destravar | **(a)** ele cria no Dashboard e passa os ids |
| live ou sandbox | **sandbox (teste)** |

⚠️ **O sandbox muda a natureza da régua.** "Nenhuma cobrança executada" deixa de
depender de disciplina e passa a ser garantido **por construção**: não há dinheiro
real do outro lado. É a resposta que as Fases R e S não tinham como dar, porque o
conector só oferecia contexto live.

### D-4 (herdada) — a licença comercial do GSAP, decidida e NÃO comprada

O dono escolheu **(a) comprar** em 22/08. A compra não saiu, e ele confirmou
isso em 25/08.

⛔ O README **declara a pendência**, e não a licença. Saindo a compra, troque a
linha — e só então.

**Estado:** ✅ **RESPONDIDA em 28/08/2026 — e a compra NÃO saiu.** Palavras do
dono: "Nada pago feito". O README **não muda nesta fase**, e continua declarando
a pendência. A decisão de comprar segue de pé; a compra, não.

### D-6 (herdada) — o plano pago da Supabase, decidido e NÃO comprado

O dono escolheu **(b) plano pago** em 22/08, e confirmou em 25/08 que não
comprou. Ela destrava duas coisas: o teto de burst da instância de dev (C-1) e o
teto de 2 projetos ativos (C-18).

⚠️ Confirme **em qual organização** — dev e produção estão em contas diferentes.

**Estado:** ✅ **RESPONDIDA em 28/08/2026 — e a compra NÃO saiu.**

⛔ **Isto tem consequência direta no T.4, e ela precisa ser dita:** o teto de
burst da instância de dev **continua exatamente onde estava**. As 23 falhas que
reprovaram a rodada tripla da Fase S vieram dele (C-1). Nesta fase, a única
defesa contra elas é o **repouso** — três dias sem carga, medidos em `select 1`
de **18 ms** antes da rodada 1. É uma defesa que funciona, mas que **se gasta**:
cada rodada consome crédito de burst.

### D-8 (herdada) — trocar a senha do banco de PRODUÇÃO

Ela passou por uma conversa durante a Fase R. O banco nasceu vazio e a senha é
nova, então o risco prático é baixo — mas ela **tem de ser trocada** em Project
Settings → Database do projeto `yfinnance-producao`.

⚠️ **Perguntada na Fase S e NÃO respondida.**

**Estado:** ✅ **RESPONDIDA em 28/08/2026 — o dono DISPENSA a troca.** Palavras
dele: "nao sera preciso trocar a senha do banco".

⚠️ **Registrado como decisão do dono, e não como pendência resolvida.** O risco
residual é o que o §6 já descrevia: o banco nasceu vazio e a senha é nova, então
a exposição prática é baixa. Nenhuma `DATABASE_URL` de produção muda.

### D-10 — o `TELEGRAM_CHAT_ID` do preview é sintético

Hoje ele é `555000111`, posto pela Fase S para a entrega sintética. Ele precisa
virar o id real do dono para o T.2 fazer sentido.

**Estado:** ✅ **RESPONDIDA em 28/08/2026** — o dono criou o bot e obteve o
`chat_id` real pelo @userinfobot.

⛔ **O número não é transcrito aqui, e isso é de propósito** (regra 10: nenhuma
PII em log, e este arquivo é versionado). Ele vive só na variável
`TELEGRAM_CHAT_ID` do Vercel, marcada `Sensitive`.

---

## 7. Portões — o que não pode ser violado

1. **Uma dependência só** (`pg`). Uma segunda exige ADR escrito antes.
2. **Quatro saídas de rede**, lista fechada: Postgres, Stripe, Telegram, Claude.
   Só `src/integracoes/` fala com a rede, e recebe o `fetch` **por parâmetro**.
3. **Isolamento por schema**, nunca por coluna `tenant_id`. `search_path` nunca
   montado por concatenação de string.
4. **Nenhum segredo versionado.**
5. **Nenhum dado real** em fixture, teste, log ou commit.
6. **CSP sem `unsafe-inline`.**
7. **Migration aplicada é imutável.**
8. **Regra 11:** vocabulário de cobrança não entra no schema do cliente.
9. **Dinheiro é inteiro de centavos.**
10. **Nenhuma PII em log.**
11. **A suíte nunca roda com outra rodada em curso** (A-11).
12. **Interromper a suíte é matar a ÁRVORE** (A-19, B-10).
13. **Toda sessão de testes termina com a limpeza de schemas.**
14. **Schema de assinante inexistente resolve em `util` em silêncio** (B-4,
    ADR-0065). Os dois portões de `tests/banco.test.mjs` não podem ser afrouxados.
15. **`await` faltando faz o Postgres mentir sobre o schema** (C-7).
16. **Uma Promise nunca é nullish** (C-8).
17. **Um comando não pode ter dois alvos** (C-21, ADR-0066).
18. **EXATAMENTE UM dos dois modos** — `YF_ASSINANTE` ou `YF_DOMINIO_ASSINANTES`,
    nunca nenhum, nunca os dois (E-2, ADR-0067).
19. **Nenhuma chave de `configHospedado` fica sem leitor nos entrypoints** (E-11).
20. **`fetch` não forja `Host`** — medição de allowlist vai com `node:https` (E-6).
21. **`backups/` fica fora do git E fora do deploy** (E-12).
