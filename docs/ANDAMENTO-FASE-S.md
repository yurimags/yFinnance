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
**Última atualização deste arquivo:** 22/08/2026 — abertura, nada executado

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
| **S.1** | O preview responde: consertar `api/proxy.mjs` | ⬜ `PENDENTE` | — |
| **S.2** | As seis fumaças passam | ⬜ `PENDENTE` | — |
| **S.3** | Religar assistente do Telegram (polling → webhook) | ⬜ `PENDENTE` | — |
| **S.4** | Configurar Stripe (produto, preço, Payment Link, webhook) | ⬜ `PENDENTE` | — |
| **S.5** | Documentação: README e quatro ADRs | ⬜ `PENDENTE` | — |

**Legenda:** ⬜ `PENDENTE` · 🟡 `EM ANDAMENTO` · ✅ `OK` · 🔴 `FALHOU` · ⏸️ `BLOQUEADO`

**Progresso:** 0 de 5 passos em `OK`.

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

**Estado:** ⬜ `PENDENTE`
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

**Evidência:** _(colar o log da função SEM o `TypeError`)_

---

### S.2 — As seis fumaças

**Estado:** ⬜ `PENDENTE`
**Depende de:** S.1.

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

**Evidência:** _(colar as seis respostas, e o console do navegador sem erro de CSP)_

---

### S.3 — O assistente do Telegram

**Estado:** ⬜ `PENDENTE`
**Depende de:** S.2.

A URL estável **já existe**: `https://yfinnance-preview.vercel.app`.

⚠️ **O alias de branch da D-2 não se aplica**: ele pertence a deploys do git, e
este projeto publica por CLI. O que existe é um alias fixo criado à mão.

⛔ Anexos vão para `arquivos_importados`, a tabela que o R.3 criou — e **não**
para uma tabela nova.

**Evidência:** _(colar uma mensagem de teste virando pendência na caixa de entrada)_

---

### S.4 — Stripe

**Estado:** ⬜ `PENDENTE`

**Medido em 21/08/2026 — não reconferir:**

```
contas disponíveis : acct_1U5DPo2MxD6YAe57  ("yTech")  livemode: true
produtos           : 0
preços             : 0
webhook endpoints  : 0
```

⛔ Só existe contexto LIVE neste conector. A **D-1** adiou este passo para o fim
da fase R; o adiamento acabou. ⚠️ **Pergunte de novo ao dono** se ele prefere um
sandbox — a resposta pode mudar agora que a decisão deixou de ser adiável.

⚠️ As três variáveis do Stripe estão no preview com **placeholders sintéticos**
(decisão **D-7**). Trocá-las exige **redeploy** e reapontar o alias.

**Evidência:** _(colar os ids criados: `prod_…`, `price_…`, `plink_…`, `we_…`)_

---

### S.5 — Documentação

**Estado:** ⬜ `PENDENTE`
**Depende de:** todos os anteriores.

⚠️ **`docs/schema.md` já foi reescrito** na Fase R, para o Postgres. **Não o
refaça.**

| arquivo | o que falta |
|---|---|
| `README.md` | ainda descreve o modo local SQLite |
| ADR novo | a religação da importação (revoga parte do 0062) |
| ADR novo | o teto de conexões da suíte |
| ADR novo | o vazamento por `search_path` — e o **resíduo** que ele deixou (C-20) |
| ADR novo | o alvo único de um comando (C-21) |

**Evidência:** _(colar os portões de documentação verdes)_

---

## 4. Diário de execução

> Uma linha por evento, **a mais recente no topo**.

| quando | passo | o que aconteceu |
|---|---|---|
| 22/08 | — | Fase S aberta no encerramento parcial da Fase R (5 de 9 `OK`). Diagnóstico do S.1 transcrito. Nada executado ainda |

---

## 5. Achados

> Herdados das Fases P, Q e R. Achados novos entram no fim, a partir de D-1.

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
