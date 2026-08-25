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
**Última atualização deste arquivo:** 25/08/2026 — abertura, nada executado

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
| **T.1** | Stripe: produto, preço, Payment Link e webhook | ⬜ `PENDENTE` | — |
| **T.2** | O assistente prova ponta a ponta, com bot real | ⬜ `PENDENTE` | — |
| **T.3** | As três compras: D-4, D-6, D-8 | ⬜ `PENDENTE` | — |
| **T.4** | A rodada tripla verde, com a instância DESCANSADA | ⬜ `PENDENTE` | — |

**Legenda:** ⬜ `PENDENTE` · 🟡 `EM ANDAMENTO` · ✅ `OK` · 🔴 `FALHOU` · ⏸️ `BLOQUEADO`

**Progresso:** 0 de 4 passos em `OK`.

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

**Estado:** ⬜ `PENDENTE`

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

**Evidência:** _(colar os ids criados: `prod_…`, `price_…`, `plink_…`, `we_…`)_

---

### T.2 — O assistente ponta a ponta

**Estado:** ⬜ `PENDENTE`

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

**Evidência:** _(colar a linha de `entrada_mensagens`, SEM PII, e o desfecho
`recebida` em `telegram_updates`)_

---

### T.3 — As três compras

**Estado:** ⬜ `PENDENTE`

⛔ **Um agente NÃO compra nada.** Este passo é perguntar, registrar a resposta, e
fazer a parte técnica que a compra destrava.

| # | o quê | estado em 25/08/2026 |
|---|---|---|
| **D-6** | plano pago da Supabase | decidido em 22/08, **não comprado** |
| **D-4** | licença comercial do GSAP | decidida em 22/08, **não comprada** |
| **D-8** | trocar a senha do banco de produção | **sem resposta do dono** |

**Evidência:** _(o que saiu, o que não saiu, e por quê)_

---

### T.4 — A rodada tripla, com a instância descansada

**Estado:** ⬜ `PENDENTE` — **herdado da Fase S, e ela não conseguiu fechá-lo.**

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

**Evidência:** _(colar as TRÊS rodadas, com o mesmo número de testes e `fail 0`
nas três)_

---

## 4. Diário de execução

> Uma linha por evento, **a mais recente no topo**.

| quando | passo | o que aconteceu |
|---|---|---|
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

---

## 6. Decisões pendentes do dono

> ⛔ Um agente **não decide** nada desta lista. Pare e pergunte.

### D-1 (volta pela terceira vez) — Stripe em LIVE, sandbox, ou pelo Dashboard

A Fase R adiou; a Fase S descobriu que o adiamento tinha virado **bloqueio de
ferramenta** (achado E-1) e adiou de novo, com o dono ciente.

⚠️ **Pergunte as DUAS coisas juntas:** como destravar o acesso (conector, CLI ou
ids pelo Dashboard) e, se o acesso vier por CLI ou Dashboard, **live ou
sandbox** — porque aí o sandbox volta a ser possível.

**Estado:** ⬜ aguardando.

### D-4 (herdada) — a licença comercial do GSAP, decidida e NÃO comprada

O dono escolheu **(a) comprar** em 22/08. A compra não saiu, e ele confirmou
isso em 25/08.

⛔ O README **declara a pendência**, e não a licença. Saindo a compra, troque a
linha — e só então.

**Estado:** ⬜ aguardando a compra.

### D-6 (herdada) — o plano pago da Supabase, decidido e NÃO comprado

O dono escolheu **(b) plano pago** em 22/08, e confirmou em 25/08 que não
comprou. Ela destrava duas coisas: o teto de burst da instância de dev (C-1) e o
teto de 2 projetos ativos (C-18).

⚠️ Confirme **em qual organização** — dev e produção estão em contas diferentes.

**Estado:** ⬜ aguardando a compra.

### D-8 (herdada) — trocar a senha do banco de PRODUÇÃO

Ela passou por uma conversa durante a Fase R. O banco nasceu vazio e a senha é
nova, então o risco prático é baixo — mas ela **tem de ser trocada** em Project
Settings → Database do projeto `yfinnance-producao`.

⚠️ **Perguntada na Fase S e NÃO respondida.**

**Estado:** ⬜ aguardando o dono.

### D-10 — o `TELEGRAM_CHAT_ID` do preview é sintético

Hoje ele é `555000111`, posto pela Fase S para a entrega sintética. Ele precisa
virar o id real do dono para o T.2 fazer sentido.

**Estado:** ⬜ aguardando o dono.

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
