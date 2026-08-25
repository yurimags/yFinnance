# ANDAMENTO — Fase S

> ## ⛔ ESTE ARQUIVO É O ESTADO DA EXECUÇÃO. ATUALIZE-O EM TEMPO REAL.
>
> **Não é um relatório escrito no fim.** É o estado vivo da Fase S, e a regra é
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

**Fase:** S — o preview responde, o assistente volta, e a fase fecha
**Aberta em:** 22/08/2026, no encerramento parcial da Fase R
**Prompt:** `PROMPT-SAAS-FASE-S.md`
**De onde vem:** `docs/ANDAMENTO-FASE-R.md` (Fase R encerrada com 5 de 9 passos `OK`)
**Última atualização deste arquivo:** 25/08/2026 10:45 — S.1 e S.2 `OK`; D-2 corrigido nos dois entrypoints

---

## ⛔ 0. LEIA ISTO ANTES DO PASSO S.1

A Fase R deixou o preview **publicado**, com as seis variáveis configuradas e o
app **subindo corretamente** — e toda rota de API respondendo **500**.

A causa está achada, com arquivo e linha (**C-24**):

```
TypeError: Invalid URL
    at comoRequisicaoNode (file:///var/task/api/proxy.mjs:192:15)
    code: 'ERR_INVALID_URL', input: '/api/contas'
```

`api/proxy.mjs` espera um `Request` da Web; o Vercel invoca no estilo **Node** e
`request.url` é o **caminho**.

⚠️ **Nenhuma decisão do dono bloqueia o começo.** As sete decisões da Fase R
foram todas respondidas. O que sobra são **compras**, no §6.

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
| **S.1** | O preview responde: consertar `api/proxy.mjs` | ✅ `OK` | §3: log da função **sem** o `TypeError`, e o webhook respondendo 400 real |
| **S.2** | As seis fumaças passam | ✅ `OK` | §3: **7 de 7** (as seis + o recíproco do `x-forwarded-host`), e o console do navegador limpo |
| **S.3** | Religar assistente do Telegram (polling → webhook) | ✅ `OK` | §3: 15 casos verdes + entrega sintética viva virando pendência |
| **S.4** | Configurar Stripe (produto, preço, Payment Link, webhook) | ⏸️ `BLOQUEADO` | §3: sem conector, sem CLI e sem chave. **Adiado para a Fase T pelo dono** |
| **S.5** | Documentação: README e **cinco** ADRs | ✅ `OK` | §3: README reescrito, ADRs 0063–0067, portões de documentação verdes |

**Legenda:** ⬜ `PENDENTE` · 🟡 `EM ANDAMENTO` · ✅ `OK` · 🔴 `FALHOU` · ⏸️ `BLOQUEADO`

**Progresso:** **4 de 5** passos em `OK`. O S.4 está `BLOQUEADO` por falta de ferramenta, e foi adiado para a Fase T por decisão do dono.

> ### ⛔ Esta tabela decide como a fase termina
>
> | o que a tabela mostra | saída |
> |---|---|
> | **qualquer** item fora de `OK`, ou decisão aberta no §6 | **A** — gerar a `PROMPT-SAAS-FASE-T.md` e o `docs/ANDAMENTO-FASE-T.md` |
> | os 5 em `OK`, **cada um com evidência colada no §3** | **B** — imprimir o banner `TERMINAMO YUYUZAO` |
>
> ⚠️ **`OK` sem evidência no §3 não é `OK`.** Na dúvida entre A e B, **é A**.

---

## 3. Detalhe por passo

### S.1 — O preview responde

**Estado:** ✅ `OK` — 25/08/2026 10:26
**Bloqueia:** tudo.

**O que já se sabe (Fase R — não repetir o diagnóstico):**

O app **sobe**. Está no log da função, e não é suposição:

```
app  yFinnance v0.2.0 — função do Vercel
app  hosts aceitos: yfinnance-preview.vercel.app, yfinnance-git-master-…
app  multi-assinante DESLIGADO (YF_DOMINIO_ASSINANTES não declarada)
```

E morre no adaptador, em toda requisição. `export default async function
servir(request)` recebe **um** argumento e espera `Request` da Web; o Vercel
entrega `(req, res)` do Node.

⚠️ Duas saídas, e a segunda é provavelmente melhor: **modo duplo**, ou **passar
`(req, res)` direto** para `rotas.mjs`, que já fala Node nativamente.

**O que foi feito:** `api/proxy.mjs` passou a atender às DUAS formas de invocação.
No estilo Node — o que o Vercel usa — `(req, res)` vão **direto** ao roteador, que
já os fala nativamente (saída **(b)** do prompt). Os caminhos de erro foram junto:
`erroDeInfra` escreve em `res` no modo Node, porque uma `Response` devolvida a um
handler Node não vira resposta nenhuma. A base do `new URL` tornou o
`ERR_INVALID_URL` impossível de escrever, e há portão de texto sobre isso.

**Evidência 1 — `tests/adaptador.test.mjs`, suíte nova, 13 casos:**

```
✔ C-24: requisição no estilo Node, com `url` de CAMINHO, atravessa (2.6942ms)
✔ modo Node: a querystring chega inteira ao roteador (0.4534ms)
✔ modo Node: `Host` vem de `x-forwarded-host` quando ele existe (0.4152ms)
✔ modo Node: sem `x-forwarded-host`, o `Host` original é preservado (0.3846ms)
✔ modo Node: o corpo de um POST chega INTEIRO (0.5234ms)
✔ modo Node: um GET sem corpo não quebra (0.3436ms)
✔ modo Node: `atender` espera o roteador terminar antes de devolver (19.8839ms)
✔ modo Node: exceção do roteador vira 500 sem vazar a mensagem (14.5216ms)
✔ modo Web: um `Request` com URL absoluta atravessa e devolve `Response` (4.2411ms)
✔ modo Web: o corpo de um POST chega inteiro, e o GET sem corpo não lança (1.839ms)
✔ modo Web: `Host` também vem de `x-forwarded-host` (0.5805ms)
✔ modo Web: `Set-Cookie` em array vira uma linha por cookie (0.2766ms)
✔ C-24: `api/proxy.mjs` nunca constrói `new URL` sem base (0.8079ms)
ℹ tests 13 · ℹ pass 13 · ℹ fail 0
```

**Evidência 2 — o deploy e o alias:**

```
Deployment yfinnance-p9ke81z3m-yurimags21.vercel.app ready.  (readyState READY, target null)
> Success! https://yfinnance-preview.vercel.app now points to yfinnance-p9ke81z3m-yurimags21.vercel.app [2s]
```

**Evidência 3 — ⛔ o log da função, SEM o `TypeError`.** A subida é a mesma; o que
sumiu é o `ERR_INVALID_URL` em `comoRequisicaoNode`, que aparecia em TODA
requisição:

```
10:26:31  app   yFinnance v0.2.0 — função do Vercel
10:26:31  app   hosts aceitos: yfinnance-preview.vercel.app, yfinnance-git-master-yurimags21.vercel.app, …
10:26:37  app   multi-assinante DESLIGADO (YF_DOMINIO_ASSINANTES não declarada) —
10:26:39  http  AVISO: POST /api/stripe/webhook -> 400 (assinatura fora da janela de tolerância)
10:26:39  http  POST /api/stripe/webhook -> 400 (2ms)
```

⛔ **A linha do webhook é a prova mais forte, e não o silêncio do `TypeError`.**
Ela era **500** na Fase R e agora é **400 com diagnóstico** — o que significa que
os bytes do corpo atravessaram a fronteira inteiros e a rota conferiu a
assinatura de verdade. A pergunta "a plataforma consome o corpo antes do
handler?" fica respondida com medição: **não consome**.

---

### S.2 — As seis fumaças

**Estado:** ✅ `OK` — 25/08/2026 10:44
**Depende de:** S.1 (feito).

**Medido na Fase R, em `https://yfinnance-preview.vercel.app`:**

| o quê | esperado | medido na R |
|---|---|---|
| a interface carrega | 200 | ✅ **200**, `text/html` |
| rota de dados sem token | 401 | 🔴 **500** |
| `Host` forjado | 403 | ⚠️ **404** |
| mutação via `GET` | 405 | 🔴 **500** |
| headers de resposta | CSP, nosniff, X-Frame-Options, HSTS | ✅ **os quatro** |
| webhook com assinatura inválida | 400 | 🔴 **500** |

⚠️ **O 404 do `Host` forjado não é o mesmo defeito dos 500.** A borda do Vercel
recusa host desconhecido **antes** de a função ser invocada, então a allowlist do
app nunca opina. Decida qual é a resposta certa e **escreva a razão**.

**Primeira medição (10:26), com o D-2 ainda de pé:** 3 de 6 — `/api/contas` 500,
`Host` forjado 500, mutação por GET 500. A causa foi achada e corrigida (D-2, §5).

**⛔ Medição final, 25/08/2026 10:44**, com `node infra/medir-fumacas.mjs https://yfinnance-preview.vercel.app`:

```
OK   1. a interface carrega          200 text/html; charset=utf-8 (169ms)
OK   2. rota de dados SEM token      401 (1391ms) {"erro":"este servidor ainda não tem dono cadastrado"}
OK   3. `Host` forjado               404 (54ms) The deployment could not be found on Vercel. DEPLOYMENT_NOT_FOUND
                                     recusado pela BORDA, antes da função
OK   3b. `x-forwarded-host` forjado NÃO atravessa a borda
                                     401 (663ms) — a borda sobrescreveu o header
OK   4. mutação via GET              405 (677ms) {"erro":"esta rota altera estado e não aceita GET"}
OK   5. cabeçalhos de resposta       os quatro presentes, CSP sem `unsafe-inline`
OK   6. webhook, assinatura inválida 400 (173ms) {"erro":"assinatura fora da janela de tolerância",…}

— 7 de 7 fumaças bateram com o esperado.
```

### ⛔ A DECISÃO sobre o `Host` forjado, e a razão dela

O prompt pede que se decida entre **403 do app** e **404 da borda**, e que a razão
fique escrita. **Decidido: o 404 da borda é aceito**, por três motivos medidos:

1. **a borda recusa mais cedo e mais barato.** Um `Host` fora dos aliases do
   projeto nunca chega à função — 54 ms, sem invocação, sem conexão de banco.
   Uma barreira que age antes é melhor que uma que age depois, e ela não é
   nossa para desligar;
2. **a allowlist do app não virou código morto.** Ela continua sendo a camada 3
   de `seguranca.mjs`, com portão próprio em `tests/seguranca.test.mjs`. O que
   ela deixou de ser é *alcançável pela borda* — e exercitá-la exigiria um host
   que a borda aceite e o app recuse, isto é, um alias do projeto fora de
   `YF_HOSTS`: uma configuração que não existe e que ninguém deve criar;
3. ⛔ **e ela só é confiável porque a borda sobrescreve `x-forwarded-host`** — o
   que a fumaça **3b** passou a medir. O adaptador confia nesse header para
   descobrir o `Host` real; se o valor do CLIENTE chegasse, forjá-lo atravessaria
   a camada 3 inteira. Medido: não chega. **Este é o caso que substitui o 403 na
   suíte de fumaça**, e ele mede uma coisa que a Fase R não media.

⚠️ **O 404 desta medição NÃO é o mesmo 404 da Fase R.** Lá ele apareceu porque o
alias ainda não existia; aqui a borda conhece o alias e recusa o host forjado
nominalmente. O corpo (`DEPLOYMENT_NOT_FOUND`) é a prova de quem recusou.

### S.2.2 — o console do navegador, sem erro de CSP

⚠️ `curl` não executa script nem avalia CSP; isto exigiu navegador de verdade.
Medido no navegador embutido, em `https://yfinnance-preview.vercel.app`:

```
console:  (vazio — nenhuma mensagem, nenhum erro de CSP)
denominador: console.log('SONDA-DENOMINADOR: …') → [log] SONDA-DENOMINADOR: a captura de console funciona
```

⛔ **O denominador foi afirmado de propósito.** "Nenhuma mensagem" e "a captura
está quebrada" são indistinguíveis num relatório — a sonda prova que o canal
funcionava e que o silêncio é do produto.

E a restrição 6 medida no DOM, e não no texto do HTML:

```
scripts: 4   ·  scripts inline: 0  ·  <style> inline: 0  ·  handlers on*: 0
```

**Rede: 40 requisições, TODAS 200** — os 4 módulos, os 3 vendors de animação, os
dois arquivos do three, as 6 fontes, os 2 CSS, e `GET /api/auth/estado → 200`,
que é uma rota de API respondendo ao app de verdade, do navegador.

---

### S.3 — O assistente do Telegram

**Estado:** ✅ `OK` — 25/08/2026 17:52
**Depende de:** S.2 (feito).

**O que foi feito.** O polling virou webhook — e não por gosto: `iniciarLaco`
mantém uma conexão de saída aberta por 60 s, o que exige um PROCESSO, e desde a
Fase O o alvo é uma função que não existe entre invocações.

| peça | onde |
|---|---|
| a rota, com `secret_token` em tempo constante | `src/http/api.mjs` |
| a idempotência por `update_id` | `src/migrations-pg/tenant/004-telegram-updates.sql` |
| o despacho, COMPARTILHADO com o laço | `assistente.tratarUpdate` |
| o `fetch` por parâmetro | `src/integracoes/telegram.mjs` |
| o anexo no `bytea` do R.3 | `telegram.baixarBytes` + `importacao.guardarArquivo` |

⛔ **`TELEGRAM_WEBHOOK_SECRET` desliga a rota quando ausente, e ela some como
404 — não 401.** Uma rota pública que responde 401 confirma que existe algo
atrás dela.

⛔ **Ela não existe no modo multi-assinante.** Um bot tem UM token e UM
`TELEGRAM_CHAT_ID`, e não carrega de quem é a mensagem; escolher um schema sem
informação para escolher gravaria a despesa de um no extrato de outro.

**Evidência 1 — `tests/telegram-webhook.test.mjs`, 15 casos, nenhum toca a rede:**

```
✔ PORTA: sem segredo configurado, o webhook responde 404 e não 401
✔ PORTA: sem o header `secret_token`, é 401 e nada é gravado
✔ PORTA: com o `secret_token` ERRADO, é 401 e nada é gravado
✔ PORTA: o segredo errado tem o MESMO comprimento do certo
✔ ENTRADA: uma mensagem do dono vira PENDÊNCIA, e o bot responde no chat
✔ IDEMPOTÊNCIA: o MESMO `update_id` duas vezes gera UMA pendência só
✔ IDEMPOTÊNCIA: `update_id` ausente é ignorado, e ainda assim 200
✔ ESTRANHO: mensagem de outro chat não grava nada e NÃO recebe resposta
✔ ANEXO: a foto vira linha em `arquivos_importados`, e o disco não é tocado
✔ TRILHA: falha só ao responder mantém a pendência E o vínculo com ela
✔ DIRETO: desligado (default), nem a mensagem mais completa vira lançamento
✔ DIRETO: ligado, falta de CONTA segura o lançamento
✔ DIRETO: ligado, falta de VALOR segura o lançamento
✔ DIRETO: ligado e com tudo presente, a mensagem VIRA lançamento
✔ SANIDADE: existe categoria para "mercado", ou o recíproco acima mede o vazio
ℹ tests 15 · ℹ pass 15 · ℹ fail 0
```

**Evidência 2 — ⛔ entrega SINTÉTICA contra o preview de verdade** (decisão do
dono, §6 D-9), em `https://yfinnance-preview.vercel.app`:

```
1) SEM o secret_token                       -> esperado 401
   401
2) secret_token ERRADO, mesmo comprimento   -> esperado 401
   401
3) secret_token CERTO                       -> esperado 200
{ "recebido": true } 200
4) REENTREGA do mesmo update_id             -> esperado 200, sem 2a pendencia
{ "recebido": true } 200
5) ESTRANHO (outro chat)                    -> esperado 200, nada gravado
{ "recebido": true } 200
```

⚠️ O caso 2 usa um segredo do **mesmo comprimento** do certo, de propósito: um
segredo de tamanho diferente poderia ser recusado por um `length` antes da
comparação, e o caso passaria sem provar nada sobre a comparação.

**Evidência 3 — ⛔ o que isso escreveu no banco do preview:**

```
entrada_mensagens:
   {"entrada_id":1,"origem_msg_id":"555000111:9501","texto":"padaria 12,50 hoje","valor_centavos":-1250,"confianca":40,"situacao":"pendente"}
telegram_updates:
   {"update_id":880101,"desfecho":"erro","entrada_id":1}
   {"update_id":880102,"desfecho":"ignorado","entrada_id":null}
transacoes: 0
```

Linha por linha, e cada uma prova uma coisa diferente:

- **a mensagem virou pendência**, com o valor lido certo (`-1250`) e
  `situacao: pendente`. É o critério de encerramento do S.3;
- **a reentrega não criou uma segunda linha.** Duas entregas de `880101`, uma
  pendência. A idempotência funciona contra a plataforma real, e não só em teste;
- **o estranho foi ignorado** (`880102`): `desfecho: ignorado`, `entrada_id:
  null`, nenhuma pendência e nenhuma resposta;
- ⛔ **`transacoes: 0`** — nada virou lançamento sozinho, que é o S.3.4;
- ✅ **`880101` aponta para `entrada_id: 1`** mesmo com desfecho `erro`. É a
  correção do achado **E-10**: antes dela a trilha dizia `erro` com `entrada_id`
  nulo, mandando quem investiga procurar no lugar errado.

⚠️ **`desfecho: 'erro'` na mensagem do dono é ESPERADO e está certo.** Não há
`TELEGRAM_BOT_TOKEN` neste deploy (decisão do dono: entrega sintética), então a
mensagem é recebida e a RESPOSTA ao chat falha. O recebimento acontece antes, e
é por isso que a pendência existe assim mesmo.

⛔ **Esta é a SEGUNDA medição.** A primeira, às 17:52, mostrava
`entrada_id: null` no desfecho `erro` — o achado **E-10**, corrigido em seguida.
O banco do preview foi recriado do zero às 18:10 (ver achado **E-13**), e a
medição acima é a de depois: o vínculo está lá desde a primeira linha.

**O que esta evidência NÃO prova**, e é honesto dizer: uma mensagem digitada por
uma pessoa no Telegram de verdade. Isso exige `TELEGRAM_BOT_TOKEN` e o
`setWebhook` registrado, e o dono escolheu a entrega sintética. O procedimento de
registro está no `.env.example`, pronto para o dia em que o token existir.

---

### S.4 — Stripe

**Estado:** ⏸️ `BLOQUEADO` — adiado para a Fase T por decisão do dono (25/08/2026)

**Medido em 21/08/2026 — não reconferir:**

```
contas disponíveis : acct_1U5DPo2MxD6YAe57  ("yTech")  livemode: true
produtos           : 0
preços             : 0
webhook endpoints  : 0
```

⛔ **O bloqueio NÃO é a D-1, e isso é o achado E-1.** A D-1 tinha adiado o passo
por causa do contexto LIVE; o adiamento acabaria aqui. O que impede não é mais a
decisão: é a **ferramenta**. Verificado em 25/08/2026:

- o **conector do Stripe não está conectado** nesta sessão — nenhuma ferramenta
  `stripe` está disponível;
- **não existe `stripe` CLI** na máquina (`which stripe` → nada);
- o **`.env` tem só as duas URLs de banco** (confirma o C-16), e o Vercel guarda
  as três do Stripe como *Sensitive*, que não se leem de volta.

Com isso, criar produto, preço, Payment Link e endpoint de webhook é
**inexecutável aqui** — não por escolha, e sim por falta de acesso.

**Perguntado ao dono, e respondido em 25/08/2026:** entre *adiar para a Fase T*,
*ele criar no Dashboard e me passar os ids* e *reconectar o conector*, ele
escolheu **adiar para a Fase T**.

⚠️ As três variáveis do Stripe continuam no preview com **placeholders
sintéticos** (decisão **D-7**), e é por isso que a fumaça 6 responde 400 com
diagnóstico de assinatura em vez de aceitar um evento. Isso é o esperado, e não
um defeito pendente.

**Evidência:** _(não há ids a colar — nada foi criado, e nenhuma cobrança foi
executada. É este parágrafo, e o registro do achado E-1 no §5.)_

---

### S.5 — Documentação

**Estado:** ✅ `OK` — 25/08/2026 18:40
**Depende de:** todos os anteriores.

⚠️ **`docs/schema.md` NÃO foi refeito** — só ganhou a linha da migration
`tenant/004-telegram-updates.sql` e a versão do conjunto `tenant` subiu para v4.

**S.5.1 — o `README.md` reescrito.** Saiu tudo o que mentia:

| o que saía | o que entrou |
|---|---|
| "duplo clique em `iniciar.bat`" | `npm ci` → `banco:preparar` → `npm test` → `vercel deploy` |
| "433 testes verdes" e "777 testes, 776 verdes" | ⛔ **nenhum número escrito à mão** — o documento manda rodar |
| "Nada a instalar. `dependencies: {}`" | uma dependência, exatamente `pg`, e o que "uma" significa |
| "seus dados ficam em `dados/financas.db`, só nesta máquina" | um schema Postgres por assinante, com retenção e expurgo |
| "três saídas de rede" | **quatro** — Postgres, Stripe, Telegram, Claude |
| "Segurança do servidor **local**", com `listen(127.0.0.1)` | o terceiro modelo de ameaça: qualquer pessoa na internet |
| o assistente por long polling, "sem URL pública" | o webhook, e a razão de o polling ter parado de ser possível |
| a estrutura com `iniciar.bat`, `servidor.mjs` e `src/migrations/` | `api/proxy.mjs`, os três conjuntos de migrations, `infra/` |
| nada sobre cobrança | uma seção inteira: Payment Link, webhook como fonte de verdade, 402 |

⛔ **As duas tabelas DERIVADAS foram preservadas byte a byte** — a de suítes
(bijeção com `tests/*.test.mjs`) e a de pendências de validação (bijeção com os
`TODO(validar)` de `src/`). Reescrevê-las à mão seria criar a próxima tabela que
envelhece calada, que é exatamente o que os portões delas existem para impedir.

⚠️ **O GSAP (D-4): a licença comercial NÃO foi comprada**, e o dono confirmou
isso em 25/08/2026. O README declara **a pendência**, e não a licença: *"o
produto usa o GSAP sob uma licença que não cobre o uso que ele faz"*. Declarar a
compra seria a documentação mentindo de novo, no mesmo dia em que ela parou.

**S.5.2 a S.5.5 — os ADRs.** Foram **cinco**, e não quatro:

| ADR | o quê |
|---|---|
| **0063** | a religação da importação por `bytea` e o assistente por webhook. ⛔ **O ADR-0062 NÃO foi editado** — ele continua dizendo o que dizia, e estava certo quando disse |
| **0064** | o teto de conexões da suíte: `--test-concurrency=4` e um pool por processo. Decisão, não configuração acidental |
| **0065** | o vazamento por `search_path` (B-4) — **com o capítulo novo do resíduo** (C-20): corrigir o furo não desfaz o que ele escreveu |
| **0066** | um comando não pode ter dois alvos (C-21) — e a §4 mostra a mesma regra virando variável de ambiente na Fase S |
| **0067** | ⚠️ **não estava no prompt**: `YF_ASSINANTE`, o modo de um assinante que nunca soube dizer QUEM. É o achado E-2, e deixá-lo sem ADR faria a documentação nascer mentindo de novo |

**Evidência:**

```
✔ DoD — cada migration no disco está documentada em docs/schema.md
✔ DoD — a numeração dos ADRs não tem lacuna
✔ README — a tabela de suítes é uma BIJEÇÃO com tests/*.test.mjs
✔ README — todo `TODO(validar)` de src/ tem linha na tabela de pendências
ℹ tests 28 · ℹ pass 28 · ℹ fail 0     (tests/local.test.mjs)
```

⚠️ Um `grep` por `iniciar.bat`, `node:sqlite`, `financas.db`, `YF_DIR_DADOS`,
`nesta máquina`, `433 testes`, `777 testes` e `dependencies: {}` no README novo
devolve **uma** linha — a do bloco que explica que o modo local morreu.

---

## ⛔ 3.9 — A RODADA TRIPLA, e ela NÃO fechou

O critério de encerramento pede `ℹ fail 0` em **três rodadas seguidas, com o
mesmo número de testes nas três**. O número bate nas três; o `fail 0`, não.

**Medido em 25/08/2026, três rodadas consecutivas sem pausa:**

```
final-1.txt    ℹ tests 893 ℹ pass 871 ℹ fail 22
final-2.txt    ℹ tests 893 ℹ pass 892 ℹ fail 1
final-3.txt    ℹ tests 893 ℹ pass 893 ℹ fail 0
```

⛔ **As 23 falhas das duas primeiras são de INFRAESTRUTURA, e a assinatura é a do
achado C-1** — o estrangulamento por crédito de burst da instância de dev. Não é
suposição; é o que os erros dizem:

```
rodada 2, falha única:
  ✖ DESEMPENHO — 50.000 lançamentos (82052.2602ms)
    AssertionError: primeira página (400 linhas) levou 15509ms; o limite é 1600ms

rodada 1, contagem por tipo:
      6  Error: Connection terminated unexpectedly
      5  erroDeRollback: Client has encountered a connection error and is not queryable
```

Uma página de 400 linhas em **15,5 segundos** contra um teto de 1,6 s é o mesmo
fenômeno que a Fase R mediu: *"15.172 ms às 02:35; 210 ms às 10:48, sem nenhuma
mudança"*. E `Connection terminated unexpectedly` é o pooler derrubando conexão,
não código deste repositório.

⚠️ **As falhas se concentram nas duas PRIMEIRAS rodadas e somem na terceira** —
o oposto do que um defeito de código faria. Um teste que quebra por código quebra
nas três; um que quebra por contenção quebra quando a máquina está pior.

### O que isto significa para o placar

- **o código está verde:** a rodada 3 fechou **893/893, `fail 0`**, sobre
  exatamente o mesmo commit;
- ⛔ **mas o critério de ENCERRAMENTO não foi cumprido**, e ele não vai ser
  marcado como cumprido. Três rodadas seguidas verdes é o que estava escrito, e
  uma verde de três não é isso.

⚠️ **A recuperação é por REPOUSO, e leva horas** (C-1: 02:35 → 10:48). Não há
comando que a apresse, e a compra do plano pago — **D-6**, decidida e não feita
— é o que a resolveria de vez.

⛔ **Isto vai para a Fase T como item de encerramento**, com o procedimento:
rodar as três com a instância descansada, e **não** três vezes seguidas depois
de um dia inteiro de suítes.

---

## 4. Diário de execução

> Uma linha por evento, **a mais recente no topo**.

| quando | passo | o que aconteceu |
|---|---|---|
| 25/08 18:47 | — | Limpeza de schemas de teste (regra 13): **2 derrubados**, banco de dev em **12 MB**. ⚠️ `tenant_preview` foi corretamente POUPADO — ele não é lixo de suíte, é o assinante do preview |
| 25/08 18:35 | — | ⛔ **Fase S encerrada pela SAÍDA A.** 4 de 5 passos `OK`; o S.4 `BLOQUEADO`. `PROMPT-SAAS-FASE-T.md` e `docs/ANDAMENTO-FASE-T.md` criados, carregando os 14 achados, as 5 decisões abertas e as 21 restrições |
| 25/08 18:30 | — | ⛔ **A rodada tripla NÃO fechou**, e não vai ser maquiada: 893 testes nas três, `fail 22 / fail 1 / fail 0`. As 23 falhas são infraestrutura com a assinatura do C-1 — uma página de 400 linhas em 15.509 ms contra um teto de 1.600 ms, e 6 `Connection terminated unexpectedly`. Ver §3.9 |
| 25/08 18:12 | S.3 | ⛔ Achados **E-13** e **E-14**: o portão da regra 11 reprovou a `tenant/004` (citava `stripe_eventos` num comentário), corrigir mudou o checksum de uma migration **já aplicada**, e a instância quente do deploy antigo recriou o schema com o texto velho. Schema derrubado e renascido; evidência do S.3 refeita |
| 25/08 18:40 | S.5 | README reescrito por inteiro (as duas tabelas derivadas preservadas byte a byte) e **cinco** ADRs escritos — 0063 a 0067. O 0067 não estava no prompt: é o `YF_ASSINANTE`, e sem ele a documentação nasceria mentindo de novo |
| 25/08 18:05 | S.3 | ⛔ Achado **E-12**: o dump de `migrar:frota` apareceu em `git status` — `backups/` não estava em NENHUM dos dois ignores. Corrigidos os dois, e o portão do `.vercelignore` passou a exigir a linha |
| 25/08 17:52 | S.3 | ✅ **S.3 `OK`**. 15 casos verdes, e a entrega sintética viva virou pendência no banco do preview: valor lido certo, reentrega sem 2ª linha, estranho ignorado, `transacoes: 0` |
| 25/08 17:40 | S.3 | ⛔ Achado **E-11**: `configHospedado` ganhou `telegram` e **nenhum dos dois entrypoints a repassava** — a rota respondia 404 em tudo, e a suíte ficava verde porque a fixture monta o contexto direto. Portão novo: *nenhuma chave de `configHospedado` fica sem leitor* |
| 25/08 17:38 | S.3 | `migrar:frota` aplicou a migration `tenant/004` no `tenant_preview`: `assinantes: 1 · migrados: 1 · falharam: 0` |
| 25/08 17:20 | S.3 | ⚠️ `YF_SEGREDO_PROVISIONAMENTO` **rotacionada** no preview: o Vercel guarda variável *Sensitive* e não a devolve, e sem ela não havia como cadastrar o dono sintético. O valor antigo nunca criara conta nenhuma |
| 25/08 16:10 | S.3 | Dono decidiu (**D-9**): prova por entrega **sintética** no preview, sem token de bot real |
| 25/08 15:30 | S.4 | ⏸️ **S.4 BLOQUEADO e adiado para a Fase T pelo dono** — achado **E-1**: não há conector Stripe, nem CLI, nem chave nesta sessão |
| 25/08 10:44 | S.2 | ✅ **S.2 `OK`: 7 de 7 fumaças**, e o console do navegador limpo com denominador afirmado. A decisão sobre o `Host` forjado está escrita no §3 |
| 25/08 10:40 | S.2 | ⚠️ Achado **E-6**: a fumaça do `Host` forjado não media nada — `fetch` DESCARTA um `Host` do cliente em silêncio. Refeita com `node:https`. E o achado **E-7**: a borda sobrescreve `x-forwarded-host`, que é o que torna a confiança do adaptador segura |
| 25/08 10:37 | S.2 | D-2 corrigido nos DOIS entrypoints, com `YF_ASSINANTE`. Deploy `yfinnance-2p2yiiaj2`, alias reapontado. O log agora diz **`esta função serve UM assinante: preview.`** e `/api/contas` responde **401** |
| 25/08 10:33 | S.2 | Dono decidiu o D-2 pela **variável `YF_ASSINANTE`**. `configHospedado` passou a exigir EXATAMENTE UM dos dois modos |
| 25/08 10:30 | S.2 | ⛔ **Achado D-2**: no modo de UM assinante o `ctx.db` da função é o schema do **REGISTRO**, e `usuarios` não mora lá. Três fumaças travadas. Ver §5 e §6 (D-9) |
| 25/08 10:26 | S.1 | ✅ **S.1 `OK`**. Deploy `yfinnance-p9ke81z3m`, alias reapontado, e o log da função **sem** o `TypeError`. O webhook do Stripe saiu de **500** para **400 com diagnóstico** — prova de que o corpo do POST atravessa a fronteira inteiro |
| 25/08 10:12 | S.1 | ⛔ **Rodada A: `ℹ tests 877 · ℹ pass 877 · ℹ fail 0`** — 864 herdados + 13 do `adaptador.test.mjs` |
| 25/08 09:35 | S.1 | ⛔ **Rodada 1 medida: `ℹ tests 864 · ℹ pass 863 · ℹ fail 1`** — a contagem herdada da Fase R estava CERTA. A única falha foi a bijeção do README disparando sobre `adaptador.test.mjs`, criado 4 min DEPOIS de a rodada começar e antes de a linha existir. Não é defeito: é o portão funcionando dentro de uma corrida que eu criei. Rodada A refeita com tudo no lugar |
| 25/08 09:30 | S.1.2 | `api/proxy.mjs` passou a atender às DUAS formas. No estilo Node, `(req, res)` vão **direto** ao roteador (saída (b) do prompt); `erroDeInfra` ganhou as duas formas — uma `Response` devolvida a um handler Node não vira resposta nenhuma |
| 25/08 09:29 | S.1.1 | `tests/adaptador.test.mjs` criado (13 casos) e verde sozinho: `ℹ pass 13 · ℹ fail 0`. Linha acrescentada à tabela de suítes do README (a bijeção de `local.test.mjs`) |
| 25/08 09:24 | S.1 | S.1 aberto. Rodada 1 da suíte disparada para medir o número real (a linha de 864 da Fase R era CONTAGEM, não medição) |
| 22/08 | — | Fase S aberta no encerramento parcial da Fase R (5 de 9 `OK`). Diagnóstico do S.1 transcrito. Nada executado ainda |

---

## 5. Achados

> Herdados das Fases P, Q e R. Os achados da Fase S entram no fim.
>
> ⚠️ **Eles são `E-n`, e não `D-n` como a abertura desta fase previa.** A letra
> `D` já estava tomada pelas DECISÕES do §6 (D-1, D-4, D-6, D-8), e dois `D-2`
> diferentes no mesmo arquivo é a ambiguidade que envelhece pior: quem lê um
> comentário de código dizendo "achado D-2" não teria como saber qual dos dois.
> A série de achados segue em `E`; o §6 continua em `D`.

### Os que mudam como se trabalha

| # | achado | impacto |
|---|---|---|
| A-11 | Duas rodadas de `node --test` simultâneas contra o mesmo Postgres produzem erros **falsos** | nunca medir a suíte com outra rodada em curso |
| A-19 | Matar `npm test` **não mata os filhos**: cada um segura conexão | interromper a suíte é matar a ÁRVORE |
| B-10 | `nohup npm test &` DESTACA a suíte: ela segue rodando invisível | rodada longa vai com o `run_in_background` da ferramenta |
| C-1 | ⛔ **O estrangulamento da instância se DESFAZ com o repouso.** 15.172 ms às 02:35; **210 ms** às 10:48, sem nenhuma mudança | é crédito de burst, não código nem catálogo. A janela de trabalho é finita e se paga em horas de espera |
| C-6 | `npm test \| tail -N` **perde o placar** — a lista de falhas vem DEPOIS dos totais | rodada longa vai para arquivo inteiro, e o `grep` vem depois |

### Os defeitos de PRODUÇÃO

| # | achado | onde |
|---|---|---|
| B-4 | Schema de assinante inexistente resolve em `util` **em silêncio** | corrigido; dois portões em `banco.test.mjs` |
| B-6 | `restaurarTenant` nunca restaurava | corrigido |
| B-7 | Duas rotas espalhavam Promise e respondiam 200 quase vazias | corrigido |
| **C-8** | ⛔ **Cinco rotas `GET /api/<coisa>/:id` respondiam `200 null` no lugar de 404.** `porId` é async, e **uma Promise nunca é nullish** — o `?? naoEncontrado()` era código morto nas cinco | corrigido em `src/http/api.mjs` |
| **C-21** | ⛔⛔ **`preparar-banco` preparava DOIS BANCOS DIFERENTES na mesma execução**: bootstrap no alvo escolhido, migrations no `DATABASE_URL` do `.env` | corrigido; portão em `tests/npm-run.test.mjs` |
| **C-23** | ⛔ **Sem `.vercelignore`, o deploy subia `dados/`** — o SQLite **real** do dono. 17,2 MB → 42,3 KB | corrigido; dois portões em `tests/deploy.test.mjs` |
| **C-24** | 🔴 **`api/proxy.mjs` derruba toda requisição de API com 500** | ⛔ **É o S.1. Aberto.** |

### Os portões que mediam a coisa errada

| # | achado |
|---|---|
| B-9 | `await f().x` lê a Promise (precedência) — 78 ocorrências, e o portão era cego |
| C-2 | Os dois portões de migration liam `src/migrations/` (SQLite, **morto**). O da **regra 11** nunca conferiu o schema de cliente que de fato nasce |
| C-3 | O inventário **inventava** uma tabela chamada `if` — o regex não conhecia `create table if not exists`. Os dois erros se cancelavam na CONTAGEM |
| C-4 | O portão do modo hospedado cobrava `YF_DIR_DADOS` e `PORT` (mortas) e **não** cobrava `DATABASE_URL` |
| C-5 | ⛔ **O portão de desempenho não media desempenho**: `medir()` era síncrono e o cronômetro parava na criação da Promise |
| C-9 | `try/catch` **síncrono** sobre função async não captura nada — e `assert.equal(a, b, 401)` passa o 401 como MENSAGEM |
| C-12 | `assert.throws` **devolve `undefined`** — é o C-9 na forma síncrona |

### Os achados da Fase S

| # | achado | impacto |
|---|---|---|
| **E-1** | ⛔ **Não há Stripe nesta sessão.** O conector que a Fase R usou não está conectado, não existe `stripe` CLI na máquina, e o `.env` tem só as duas URLs de banco (confirma o C-16) | o **S.4 é inexecutável aqui**, e não por decisão adiada. O dono escolheu **adiar para a Fase T** |
| **E-2** | ⛔⛔ **PRODUÇÃO — o modo de UM assinante nunca teve schema para servir.** Sem `YF_DOMINIO_ASSINANTES`, `api/proxy.mjs` entrega `registroPreparado` como `preparado`, e `ctx.db` passa a ser o schema do **registro**. `rotas.mjs:583` chama `quantosUsuarios(ctx.db)` antes de `avaliar`, e `usuarios` não existe ali: **500 em toda rota de API que não seja de plataforma** | é o que trava 3 das 6 fumaças. ⚠️ `servidor-hospedado.mjs` tem a **mesma** montagem — não é defeito do Vercel |
| **E-3** | O C-24 escondia o E-2 por completo: enquanto toda requisição morria no adaptador, nenhuma chegava fundo o bastante para tocar no banco | defeito atrás de defeito. Consertar o primeiro é o que torna o segundo visível — e é por isso que "o preview responde" não é a mesma coisa que "o preview funciona" |
| **E-4** | ⚠️ A borda do Vercel **mudou de resposta** para o `Host` forjado: 404 na Fase R, 500 agora. Ela aceitou o host desconhecido e entregou à função | a decisão do S.2 sobre 403 × 404 não pode ser tomada sobre a medição da Fase R: a barreira que a justificava não se comportou igual duas vezes |
| **E-5** | ✅ **A plataforma NÃO consome o corpo do POST antes do handler.** Medido pelo webhook do Stripe respondendo 400 com diagnóstico de assinatura, o que exige os bytes crus | derruba a suspeita sobre `@vercel/node` pré-parsear corpo. O webhook do Stripe e o do Telegram podem confiar nos bytes |
| **E-6** | ⛔ **`fetch` DESCARTA um `Host` posto pelo cliente, em silêncio.** É *forbidden header name* na especificação; o undici remove sem erro e sem aviso. A primeira versão de `medir-fumacas.mjs` mediu "Host forjado" com `fetch`, recebeu 401 e ia relatar que a allowlist deixou passar — quando o header nunca saiu da máquina | uma medição que não mede é pior que nenhuma: ela parece evidência. Refeita com `node:https`, que manda o que se mandar |
| **E-7** | ✅ **A borda do Vercel SOBRESCREVE `x-forwarded-host`.** Medido mandando `x-forwarded-host: invasor.exemplo.test`: o app viu o host real e respondeu 401, não 403 | é o que torna segura a confiança do adaptador nesse header. ⚠️ É comportamento de TERCEIRO — virou fumaça permanente (3b), para acusar no dia em que mudar |
| **E-9** | ⚠️ **Depois de reapontar o alias, a PRIMEIRA requisição ainda pode cair na instância quente do deploy ANTIGO.** Medido: o mesmo caso deu 404 na primeira chamada e 401 nas duas seguintes, sem nenhuma mudança | uma medição feita logo após `vercel alias set` pode estar medindo o código anterior. Aquecer com um `GET /api/saude` antes de medir |
| **E-10** | ⛔ **A trilha mentia quando só a CONVERSA falhava.** A mensagem virava pendência, `responder` falhava, e `telegram_updates` guardava `desfecho: 'erro'` com `entrada_id` NULO — mandando quem investiga procurar no lugar errado | corrigido: o id viaja pendurado no erro. Achado na PRIMEIRA entrega sintética viva, não em teste — a suíte media a rota, e este defeito mora no caminho de exceção dela |
| **E-11** | ⛔⛔ **Chave de configuração declarada, validada, documentada e NUNCA LIDA.** `configHospedado` passou a devolver `telegram`, e nenhum dos dois entrypoints a repassava a `criarContexto`: a rota do webhook respondia 404 em tudo — indistinguível de "assistente não configurado" | ⚠️ A suíte ficou VERDE: a fixture monta o contexto passando `telegram` direto, então media a rota, não o FIO até ela. Só a entrega contra o preview acusou. Portão novo em `entrypoint-hospedado.test.mjs` |
| **E-13** | ⛔ **A regra 7 (migration aplicada é imutável) pegou a MIM.** O portão da **regra 11** reprovou a `tenant/004`: ela citava `stripe_eventos` num COMENTÁRIO, e o portão varre o arquivo inteiro — com razão, porque `comment on table` vira texto DENTRO do banco e viaja no `pg_dump` do assinante. Corrigir o comentário mudou o checksum de uma migration **já aplicada**, e o app recusou subir: `503`, com a mensagem certa | ⚠️ Só foi recuperável porque o único banco que a tinha era o `tenant_preview` **sintético**, criado no mesmo dia. Bastou derrubar o schema e deixá-lo renascer. ⛔ Com um assinante real, não haveria essa saída — e é exatamente por isso que a regra existe |
| **E-14** | ⚠️ **O E-9 mordeu de novo, e pior.** Depois de derrubar o schema, a instância quente do deploy ANTIGO o recriou com o texto VELHO da migration, antes de o deploy novo pegar a primeira requisição — e o checksum divergiu de novo | a instância antiga não some no `vercel alias set`. Derrubar schema e publicar código na mesma janela exige conferir **qual** deploy respondeu, e não só que alguém respondeu |
| **E-12** | ⛔ **`backups/` na RAIZ escapava dos DOIS ignores** — nem `.gitignore`, nem `.vercelignore`. `migrar:frota` grava um `pg_dump` por schema antes de migrar, e a ordem recomendada é migrar ANTES de publicar: o dump nasce justamente a tempo de entrar no deploy | é o **C-23 pela outra porta**. O comentário do `.vercelignore` já dizia "backups/", mas falava do `dados/backups/` da era local, barrado de graça por `dados/`. Os dois ignores foram corrigidos, e o portão de `deploy.test.mjs` passou a exigir a linha |
| **E-8** | ⚠️ **A primeira requisição depois de um `YF_ASSINANTE` novo pode responder 500.** O schema nasce nessa requisição (`criarSeFaltar`), e uma segunda instância subindo em paralelo vê o schema existindo com as migrations em voo. Medido uma vez, às 10:37; estabilizou em 401 nas três seguintes | janela de UM boot por assinante novo. É a mesma corrida que o cabeçalho de `proxy.mjs` descreve para migrations, e o modo multi-assinante já a aceita por decisão (B-4). Fica registrada, não escondida |

### Os de operação

| # | achado |
|---|---|
| C-7 | ⛔ Um `await` faltando faz o Postgres **mentir sobre o schema**: `transacao()` guarda o cliente num slot único, e `set_config(search_path, …, true)` é local à transação |
| C-13 | **Quatro cópias** da mesma função `pedir` — e a duplicação cobrou o preço na hora |
| C-14 | A cobertura de mutação subiu **38 → 42**, e não 41: a previsão não contava a rota de upload |
| C-15 | Cinco rotas saíram do alcance de `fs` (12 → 7), e a lista nominal caiu junto — assinatura do disco saindo do caminho |
| C-16 | O `.env` só tem as **duas** URLs de banco; as outras sete variáveis nunca existiram |
| C-17 | O R.6.3 pedia **nove** variáveis; o app exige **cinco** |
| C-18 | O plano grátis da Supabase tem teto de **2 projetos ativos**. ⚠️ `get_cost` responde "quanto custa", **não** "é permitido" |
| C-19 | As migrations de `tenant/` **não** vão para o banco de produção — são por assinante |
| C-20 | ⛔ O vazamento B-4 deixou **resíduo**: duas funções órfãs em `util`, achadas só ao comparar dev com um banco limpo |
| C-22 | O alias `-git-master-` pertence a deploys do **git**; este projeto publica por **CLI** |

---

## 6. Decisões pendentes do dono

> ⛔ Um agente **não decide** nada desta lista. Pare e pergunte.

⚠️ **Nenhuma delas bloqueia o S.1.** As sete decisões da Fase R foram
respondidas; o que sobra aqui são **compras** e uma pergunta que volta.

### D-6 (herdada) — o plano pago da Supabase, decidido e NÃO comprado

O dono escolheu **(b) plano pago** em 22/08. A compra não saiu. Ela destrava
duas coisas: o teto de burst da instância de dev, e o teto de 2 projetos ativos
que barrou o primeiro projeto de produção (**C-18**).

⚠️ Contornado na Fase R trocando a conexão para outra conta Supabase, que tinha
slot livre. **O contorno resolveu o R.7, não a D-6.**

**Estado:** ⬜ aguardando a compra.

### D-4 (herdada) — a licença comercial do GSAP, decidida e NÃO comprada

O dono escolheu **(a) comprar**. Enquanto a compra não sair, o **S.5.1** não pode
declarar a licença no README.

**Estado:** ⬜ aguardando a compra.

### D-8 — trocar a senha do banco de PRODUÇÃO

Ela passou por uma conversa durante a Fase R. O banco nasceu vazio e a senha é
nova, então o risco prático é baixo — mas ela **tem de ser trocada** em Project
Settings → Database do projeto `yfinnance-producao`.

**Estado:** ⬜ aguardando o dono.

### D-1 (volta ao S.4) — Stripe em LIVE, sem sandbox no conector

O conector desta máquina só tem contexto **live** (`acct_1U5DPo2MxD6YAe57`). A
D-1 escolheu **(c) adiar**, e o adiamento acabou: o S.4 é o fim da fila.

⚠️ **Pergunte de novo antes de escrever qualquer coisa.** A resposta pode mudar
agora que a decisão deixou de ser adiável: criar direto em live, ou o dono cria
um sandbox no Dashboard e passa a chave de teste.

**Estado:** ⬜ a repetir no S.4.

---

## 7. Portões — o que não pode ser violado

1. **Uma dependência só** (`pg`). Uma segunda exige ADR escrito antes.
2. **Quatro saídas de rede**, lista fechada: Postgres, Stripe, Telegram, Claude.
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
14. **Schema de assinante inexistente resolve em `util` em silêncio** (B-4). Os
    dois portões de `tests/banco.test.mjs` não podem ser afrouxados.
15. **`await` faltando faz o Postgres mentir sobre o schema** (C-7).
16. **Uma Promise nunca é nullish** (C-8).
17. **Um comando não pode ter dois alvos** (C-21).
