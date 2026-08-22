# ANDAMENTO — Fase R

> ## ⛔ ESTE ARQUIVO É O ESTADO DA EXECUÇÃO. ATUALIZE-O EM TEMPO REAL.
>
> **Não é um relatório escrito no fim.** É o estado vivo da Fase R, e a regra é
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

**Fase:** R — a decisão do dono destrava a suíte, e o resto acontece
**Aberta em:** 22/08/2026, no encerramento parcial da Fase Q
**Commit base:** `30021b9`
**Prompt:** `PROMPT-SAAS-FASE-R.md`
**De onde vem:** `docs/ANDAMENTO-FASE-Q.md` (Fase Q encerrada com 3 de 10 passos `OK`)
**Última atualização deste arquivo:** 22/08/2026 — abertura, nada executado

---

## ⛔ 0. LEIA ISTO ANTES DO PASSO R.0

A Fase Q não parou por falta de trabalho. Ela parou porque **o Postgres de
desenvolvimento deixou de responder em tempo utilizável**, e o passo que destrava
tudo — a suíte verde em três rodadas seguidas — exige medir a suíte inteira três
vezes.

**A decisão D-6 (§6) bloqueia a fase inteira.** Pergunte-a ao dono, junto com as
outras três, ANTES de tocar em código.

---

## 1. A régua: o que é "pronto"

Definida pelo dono na Fase P, e não negociável dentro desta:

| escopo | o que conta como pronto |
|---|---|
| **DEV** | ambiente **totalmente pronto e funcional** — suíte 100% verde, app subindo, rotas respondendo |
| **PRODUÇÃO** | **apenas** o banco de produção criado, espelhando a **estrutura** do de dev. Nada mais |
| **Deploy** | **somente Vercel**, e **somente preview**. `--prod` está fora |
| **Stripe** | configurado por inteiro. **Nenhuma cobrança executada** |

⛔ **Fora de escopo:** promover para produção, apontar DNS, vender para cliente
real, cobrar de alguém. O banco de produção nasce **vazio e estrutural**.

---

## 2. Placar

| # | Passo | Estado | Evidência |
|---|---|---|---|
| **R.0** | Higiene: a instância recuperou, e os órfãos caíram | ⬜ `PENDENTE` | — |
| **R.1** | Os arquivos que sobraram, e `docs/schema.md` | ⬜ `PENDENTE` | — |
| **R.2** | Suíte 100% verde, três rodadas seguidas | ⬜ `PENDENTE` | — |
| **R.3** | Religar importação de extratos (upload + `bytea`) | ⬜ `PENDENTE` | — |
| **R.4** | Religar assistente do Telegram (polling → webhook) | ⬜ `PENDENTE` | — |
| **R.5** | Configurar Stripe (produto, preço, Payment Link, webhook) | ⬜ `PENDENTE` | — |
| **R.6** | Deploy Vercel — preview funcional ponta a ponta | ⬜ `PENDENTE` | — |
| **R.7** | Banco de PRODUÇÃO criado, espelhando a estrutura do dev | ⬜ `PENDENTE` | — |
| **R.8** | Documentação: README, `schema.md`, três ADRs novos | ⬜ `PENDENTE` | — |

**Legenda:** ⬜ `PENDENTE` · 🟡 `EM ANDAMENTO` · ✅ `OK` · 🔴 `FALHOU` · ⏸️ `BLOQUEADO`

**Progresso:** 0 de 9 passos em `OK`.

> ### ⛔ Esta tabela decide como a fase termina
>
> | o que a tabela mostra | saída |
> |---|---|
> | **qualquer** item fora de `OK`, ou decisão aberta no §6 | **A** — gerar a `PROMPT-SAAS-FASE-S.md` e o `docs/ANDAMENTO-FASE-S.md` |
> | os 9 em `OK`, **cada um com evidência colada no §3** | **B** — imprimir o banner `TERMINAMO YUYUZAO` |
>
> ⚠️ **`OK` sem evidência no §3 não é `OK`.** Na dúvida entre A e B, **é A**.

---

## 3. Detalhe por passo

### R.0 — Higiene, e a conferência que decide se a fase pode andar

**Estado:** ⬜ `PENDENTE`
**Bloqueia:** tudo.

**O que já se sabe (Fase Q, 22/08/2026 — não repetir o diagnóstico):**

A instância começou a sessão da Fase Q **saudável** e terminou **estrangulada**:

| momento | conectar (sessão) | `information_schema` | catálogo | banco |
|---|---|---|---|---|
| 21/08 23:43 | 531 ms | — | 682 objetos | 119 MB |
| 22/08 02:35 | **49.455 ms** | **12.204 ms** | 3.352 objetos | **41 MB** |

⛔ **O banco estava MENOR e mesmo assim cem vezes mais lento.** Isso derruba a
hipótese de inchaço de catálogo (achado B-3 da Fase Q). Ver **D-6**.

**Evidência:** _(colar o `conexao.test.mjs` cronometrado, e o antes/depois da limpeza)_

---

### R.1 — Os arquivos que sobraram, e a documentação que a suíte cobra

**Estado:** ⬜ `PENDENTE`
**Depende de:** R.0. **Bloqueia:** R.2.

**28 arquivos que estavam vermelhos fecharam `fail 0` isoladamente na Fase Q:**

```
admin  allowlist-tenant  assinantes  assistente  auth  banco  cartao  cobranca
deploy  dominio  erro-do-cliente-http  exclusao  exclusao-manual
faixas-de-entrada  importadores  limites-texto  manutencao  multiassinante
npm-run  portal  provisionar  recorrencia  relatorios  retencao
retencao-varredura  status-erro  teto-monetario  vazamento-caminho
vazamento-erro  vazamento-infra
```

**O que sobra, com a causa já identificada:**

| arquivo | causa | onde resolve |
|---|---|---|
| `isolamento` | **já portado**, nunca rodou inteiro — o banco recusava conexão | R.1.2 |
| `local` | `docs/schema.md` ainda descreve o SQLite v14 | R.1.1 (= R.8.2) |
| `desempenho` | 50.000 linhas contra banco remoto | **D-5** |
| `rotacao`, `seguranca`, `pg-schema` | não rediagnosticados desde 22/08 01:20 | R.1.4 |

⚠️ **Meça antes de consertar.** Vários arquivos daquela lista ficaram verdes
sozinhos quando o registro global parou de ser poluído — a causa era de outro
arquivo.

**Evidência:** _(colar os arquivos restantes verdes)_

---

### R.2 — Suíte 100% verde, três rodadas

**Estado:** ⬜ `PENDENTE`
**Depende de:** R.1.

**Linhas de base já medidas (não refazer):**

| momento | tests | pass | fail |
|---|---|---|---|
| banco travado (21/08, manhã) | 684 | 356 | 328 |
| destravado, antes de qualquer conserto | 815 | 493 | 322 |
| depois do Q.0 e do Q.1 (22/08 00:30) | 814 | 628 | **186** |
| depois da conversão em massa da C-2 e da C-5 (22/08 01:20) | 831 | 716 | **115** |
| depois dos portes por arquivo | _não foi possível medir_ | | |

**Evidência final:** _(colar o bloco `ℹ fail 0` das três rodadas)_

---

### R.3 — Religar importação de extratos

**Estado:** ⬜ `PENDENTE`
**Depende de:** R.2.

Três rotas respondem `501` de propósito (ADR-0062). Caminho escolhido: bytes em
`bytea` no próprio Postgres, mais uma rota de upload com parser de multipart
escrito à mão — porque cabe na regra de uma dependência só.

⛔ **Três fios de tropeço já estão armados** e REPROVAM quando a importação
voltar. Não os apague; conserte-os:

| onde | o que ele cobra |
|---|---|
| `tests/erro-do-cliente-http.test.mjs` | os casos de `ErroDeCsv`/`Ofx`/`Pdf` voltam, pela porta nova |
| `tests/vazamento-caminho.test.mjs` | a cobertura de mutação volta de 38 para 41 |
| `infra/medir-caminhos-resposta.mjs` | os rótulos saem de `DESLIGADAS_ADR_0062` |

**Evidência:** _(colar o ciclo completo: upload → prévia → confirmar → desfazer)_

---

### R.4 — Religar assistente do Telegram

**Estado:** ⬜ `PENDENTE`
**Depende de:** R.3, R.6. **Ver D-2.**

**Evidência:** _(colar uma mensagem de teste virando pendência na caixa de entrada)_

---

### R.5 — Configurar Stripe

**Estado:** ⬜ `PENDENTE`

**Medido em 21/08/2026 — não reconferir:**

```
contas disponíveis : acct_1U5DPo2MxD6YAe57  ("yTech")  livemode: true
produtos           : 0
preços             : 0
webhook endpoints  : 0
```

⛔ Só existe contexto LIVE neste conector. Ver **D-1**.

**Evidência:** _(colar os ids criados: `prod_…`, `price_…`, `plink_…`, `we_…`)_

---

### R.6 — Deploy Vercel (preview)

**Estado:** ⬜ `PENDENTE`
**Depende de:** R.2.

Vercel CLI **não está instalada** nesta máquina. `vercel.json` já está
configurado (headers de segurança, rewrite de `/api/*`).

**Evidência:** _(colar a URL do preview e as respostas das rotas de fumaça)_

---

### R.7 — Banco de PRODUÇÃO

**Estado:** ⬜ `PENDENTE`
**Depende de:** R.2. **A decisão já está escrita:** ADR-0061.

⚠️ `DATABASE_URL_SESSAO` é **IPv6-only** e intermitente sob carga. Não conclua
que "não funciona" na primeira tentativa.

**Evidência:** _(colar o diff estrutural dev × prod dando vazio)_

---

### R.8 — Documentação

**Estado:** ⬜ `PENDENTE`
**Depende de:** todos os anteriores (menos o R.8.2, que o R.1.1 já cobra).

| arquivo | problema hoje |
|---|---|
| `README.md` | descreve o modo local SQLite. Anuncia "433 de 434 testes verdes" |
| `docs/schema.md` | descreve o schema **SQLite v14** |
| ADR novo | a religação de importação/assistente revoga parte do ADR-0062 |
| ADR novo | o teto de conexões da suíte (`--test-concurrency=4`, `YF_PG_POOL_MAX=1`) |
| ADR novo | o vazamento por `search_path` (achado B-4) e por que a correção fica |

⚠️ `docs/decisoes.md` **já foi consertado** na Fase Q: o ADR-0061 existe e a
numeração não tem lacuna. **Não renumere nada.**

**Evidência:** _(colar os portões de documentação verdes)_

---

## 4. Diário de execução

> Uma linha por evento, **a mais recente no topo**.

| quando | passo | o que aconteceu |
|---|---|---|
| 22/08 02:45 | — | Fase R aberta no encerramento parcial da Fase Q (3 de 10 `OK`). Diagnóstico transcrito (§4 do prompt). Nada executado ainda |
| 22/08 02:45 | — | ⛔ A fase abre **bloqueada na D-6**: a instância de dev leva 49 s para aceitar conexão e 12 s para uma consulta a `information_schema` |

---

## 5. Achados

> Herdados das Fases P e Q. Achados novos entram no fim, a partir de C-1.

| # | achado | onde | impacto |
|---|---|---|---|
| A-9 | A Fase O migrou `src/` para Postgres mas **não migrou a suíte** | vários | o trabalho é porte, não ajuste |
| A-11 | Duas rodadas de `node --test` simultâneas contra o mesmo Postgres produzem erros **falsos** que somem em isolamento | medido em 21/08 | nunca medir a suíte com outra rodada em curso |
| A-13 | Promessa solta sobrevive ao `drop schema` do teardown, e o erro cai num teste seguinte, sem relação | `src/dominio/entrada.mjs` | um `await` explicava 15 das 16 falhas de `assistente.test.mjs` |
| A-15 | A suíte em paralelo esgota o Postgres: um processo por arquivo × pool de 3 = 24 conexões contra `max_connections = 60` | medido em 21/08 | corrigido com `--test-concurrency=4` e `YF_PG_POOL_MAX=1` |
| A-17 | `DATABASE_URL_SESSAO` (5432) é **IPv6-only** e recusa conexão sob carga; volta sozinha | medido várias vezes | **o R.7 depende dela** |
| A-19 | Matar `npm test` **não mata os filhos**: cada um segura conexão, e enquanto ficam o Postgres recusa conexão de todo mundo | `Get-Process node` | interromper a suíte é matar a ÁRVORE |
| A-26 | Um `drop schema … cascade` de UM assinante chega a passar de **180 s** no projeto de dev | medido em 21/08 | a limpeza é lenta o bastante para precisar de plano |
| A-27 | Depois de um dia de rodadas, o mesmo teste que levava 2-3 s passou a levar 76 a 220 s. Não é o código | rodada de 21/08 | confirmado e agravado pelo **B-11** |
| B-1 | A lista de catálogos do `vacuum full` estava incompleta: faltavam `pg_trigger`, `pg_shdepend`, `pg_proc`, `pg_rewrite`, `pg_statistic` | 21/08 23:46 | corrigido. Era a explicação do "limpei tudo e o banco continua grande" |
| B-2 | 119 MB com zero assinantes eram **100% tupla morta de `pg_catalog`** — nenhum dado de cliente | medição por relação | o inchaço vem da suíte criar e derruba schema, não do produto |
| B-3 | Hipótese: toda consulta a `information_schema` lia 181 MB de catálogo morto | correlação | ⛔ **DERRUBADA pelo B-11** |
| B-4 | ⛔ **VAZAMENTO ENTRE ASSINANTES.** Schema inexistente é ignorado pelo `search_path` em silêncio, e tudo resolve em `util` — que tinha um schema de assinante INTEIRO dentro | `prepararTenant` de slug inexistente devolvia `versaoSchema: 2` e 62 categorias | corrigido: `prepararBanco` recusa, `criarSeFaltar` só no resolvedor, dois portões em `banco.test.mjs`. **Precisa de ADR (R.8.5)** |
| B-5 | `prepararTenant` ignorava o `dirMigrations` do chamador (literal depois do espalhamento) | migration de teste nunca aplicada | corrigido |
| B-6 | **`restaurarTenant` nunca restaurava**: `audit_log` tem `before delete for each row`, e o comentário afirmava o contrário | `manutencao.test.mjs` | corrigido — `audit_log` fica FORA da restauração, e é a decisão certa por si |
| B-7 | `GET /api/assistente` e `POST /api/admin/logout` **espalhavam uma Promise** e respondiam 200 quase vazias | portão `await-esquecido` com leitura de espalhamento | corrigido |
| B-8 | Com **todos** os diretórios do volume virados arquivo, **nenhuma** das 12 rotas falha por disco | `medir-erro-resposta.mjs` | o volume saiu do caminho de REQUISIÇÃO — só existe para o operador |
| B-9 | **`await f().x` lê a Promise** (precedência), 78 ocorrências, e o portão era cego | portão ampliado | corrigido |
| B-10 | `nohup npm test &` DESTACA a suíte: o harness reporta "concluído" e ela segue rodando invisível, segurando conexão por 17 minutos | medido duas vezes | é o A-19 por porta nova. Rodada longa vai com `run_in_background` da ferramenta |
| B-11 | ⛔ **A instância estrangula com o banco PEQUENO.** 22/08 02:35: conectar pela sessão levou **49 s** e `information_schema` **12 s**, com 3.352 objetos e 41 MB — contra 682 objetos e 119 MB às 23:43, quando levava 531 ms | medição direta | **derruba o B-3.** O que sobra é o crédito de burst do plano grátis. É a **D-6** |

---

## 6. Decisões pendentes do dono

> ⛔ Um agente **não decide** nada desta lista. Pare e pergunte.

### D-6 — A instância de desenvolvimento aguenta a suíte? ⛔ BLOQUEIA A FASE

A suíte cria e derruba dezenas de schemas por rodada, e uma rodada inteira leva
~7 minutos com a instância descansada. O passo R.2 exige **três rodadas
seguidas**.

Medido em 22/08 (achado B-11): depois de ~3 h de trabalho, conectar pela porta de
sessão levou **49 s** e uma consulta a `information_schema` levou **12 s** — com
o banco em 41 MB e 3.352 objetos de catálogo, ou seja, **pequeno**. Não é
inchaço; é o teto de CPU/IO da instância grátis.

| opção | custo |
|---|---|
| **a)** esperar a instância recuperar entre rodadas | grátis, e transforma cada medição num evento de horas. ⚠️ Já foi tentado, e é o que produziu este bloqueio |
| **b)** subir o projeto de dev para um plano pago | dinheiro mensal, e resolve de fato. É a única opção que torna as três rodadas seguidas viáveis no mesmo dia |
| **c)** rodar a suíte contra um Postgres local (Docker) e deixar o Supabase só para o que exige nuvem | grátis e rápido, mas o Docker já falhou em subir headless nesta máquina (Fase N, P1), e passa a haver DOIS Postgres a manter iguais |
| **d)** um projeto Supabase grátis SÓ para a suíte, separado do de dev | grátis, e divide o burst em dois — mas cada um continua com o mesmo teto |

### ⛔ A prova que fecha o argumento

Depois da limpeza final da Fase Q — 33 schemas órfãos derrubados, `vacuum full`,
banco em **10 MB**, **zero** tenants —, o teste mais barato da suíte:

```
✖ smoke — conecta no Postgres de desenvolvimento, roda select 1, fecha (15172.0518ms)
```

Um `select 1` estourou o teto de 15 s do pooler. Às 23:43 do mesmo dia, esse
caso levava **430 ms**. **Banco vazio, catálogo limpo, e mesmo assim
inutilizável** — não há nada que a disciplina de limpeza possa fazer por isto.

**Estado:** ⬜ aguardando o dono.

### D-1 — Stripe: configurar em LIVE, sem sandbox disponível

O conector desta máquina só tem contexto **live** (`acct_1U5DPo2MxD6YAe57`). Mas
`docs/promocao-live.md §1` manda, com razão, "tudo do repositório verde em **test
mode** antes de tocar em live".

| opção | custo |
|---|---|
| **a)** criar produto/preço/link direto em live | escreve na conta real. Não cobra ninguém, mas o link fica vendável a partir daí |
| **b)** o dono cria um sandbox no Dashboard e passa a chave de teste | mais seguro, respeita a regra do repo. Custa um passo humano |
| **c)** adiar o Stripe para o fim da fase | destrava tudo o mais |

**Estado:** ⬜ aguardando o dono.

### D-2 — Assistente do Telegram: webhook exige URL pública estável

A URL de *preview* da Vercel muda a cada deploy, o que quebraria o assistente a
cada publicação.

**Estado:** ⬜ aguardando o dono — usar um domínio fixo já, ou aceitar
reconfigurar o webhook a cada deploy enquanto for só dev?

### D-4 — A licença do GSAP num produto que passa a cobrar

O GSAP **não é MIT**. A licença cobre uso sem custo em produto que não cobra do
usuário final, e este app passa a cobrar. Está avisado em
`src/web/vendor/LICENCAS.md`.

| opção | custo |
|---|---|
| **a)** comprar a licença comercial | dinheiro, recorrente |
| **b)** trocar a biblioteca | trabalho, e a animação muda |
| **c)** remover a animação | trabalho pequeno, e o produto perde acabamento |

**Estado:** ⬜ aguardando o dono.

### D-5 — O portão de desempenho, com 50.000 linhas, contra banco remoto

`tests/desempenho.test.mjs` cria 50.000 lançamentos. Em SQLite local era um
arquivo temporário e alguns segundos. Contra o Supabase são 50.000 idas de rede e
dezenas de MB no mesmo banco cuja cota estourada abriu a Fase P.

| opção | custo |
|---|---|
| **a)** inserção em lote (`unnest`) e manter os 50.000 | mede o que se queria medir; ainda escreve dezenas de MB por rodada |
| **b)** baixar N para ~5.000 e ajustar os limites | barato e seguro, mas deixa de medir a ordem de grandeza |
| **c)** tirar o portão da suíte comum e rodá-lo sob demanda | suíte leve, portão que ninguém roda |

**Estado:** ⬜ aguardando o dono. ⚠️ Ela interage com a **D-6**: na opção (b) da
D-6, a (a) daqui fica barata.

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
12. **Interromper a suíte é matar a ÁRVORE**, e `nohup npm test &` é a mesma
    armadilha por porta nova (A-19, B-10).
13. **Toda sessão de testes termina com a limpeza de schemas.**
14. **Schema de assinante inexistente resolve em `util` em silêncio** (B-4). Os
    dois portões de `tests/banco.test.mjs` não podem ser afrouxados.
