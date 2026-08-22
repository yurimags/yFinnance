# PROMPT — FASE R: a decisão do dono destrava a suíte, e o resto acontece

> **Para quem executa:** este arquivo é a ordem de serviço. O estado vivo mora em
> **`docs/ANDAMENTO-FASE-R.md`**, e a primeira coisa que você faz nesta fase é
> abrir aquele arquivo. Ele não é um relatório de encerramento — é o painel, e
> ele se atualiza **durante**, nunca depois.

**De onde isto vem:** a Fase Q fechou **parcialmente**, com **3 de 10** passos
`OK`. Ela não parou por falta de trabalho nem por erro de execução: parou porque
o Postgres de desenvolvimento **deixou de responder em tempo utilizável**, e o
passo que destrava tudo (Q.2 — a suíte verde em três rodadas seguidas) exige
medir a suíte inteira três vezes.

⛔ **NÃO refaça o diagnóstico do §3.** Ele está medido, com data e com relógio.

⛔ **A PRIMEIRA COISA DESTA FASE É A DECISÃO D-6.** Ela é do dono, está no §6 do
andamento, e sem ela a fase inteira mede ruído. Ver o §0.

**Objetivo:** a suíte fecha `ℹ fail 0` em três rodadas seguidas, e a partir daí
os passos que a Q deixou em aberto acontecem na ordem em que dependem uns dos
outros.

**Arquitetura:** Postgres/Supabase multi-assinante com isolamento por schema
(ADR-0060, ADR-0041, ADR-0061); API como função Vercel sem disco; cobrança por
Stripe hospedado, com o app nunca vendo cartão (ADR-0045).

**Pilha:** Node 22+, uma dependência (`pg` 8.23.0), `node --test` nativo, sem
bundler, sem framework.

**Fase anterior:** `PROMPT-SAAS-FASE-Q.md` · **Andamento dela:** `docs/ANDAMENTO-FASE-Q.md`
**Estado vivo desta:** `docs/ANDAMENTO-FASE-R.md`
**Commit base:** `30021b9`

---

## §0 — ⛔ COMECE AQUI, E NÃO PELO PASSO R.1

A Fase Q terminou com **quatro decisões do dono em aberto**, e uma delas —
**D-6** — bloqueia tudo. Antes de tocar em código:

1. leia o **§6 do `docs/ANDAMENTO-FASE-R.md`**;
2. **pergunte ao dono** as quatro, de uma vez, com o custo de cada opção;
3. só então comece.

⚠️ **Não escolha por ele.** D-1 e D-6 custam dinheiro, D-4 é licença de software
num produto que passa a cobrar, e D-5 escreve dezenas de MB por rodada num banco
cuja cota estourada abriu a Fase P.

---

## §1 — A REGRA DE OURO DESTA FASE

⛔ **`docs/ANDAMENTO-FASE-R.md` É ATUALIZADO EM TEMPO REAL, A CADA EXECUÇÃO.**

**Antes de começar um passo** → marque-o `EM ANDAMENTO` no §2 e abra a linha no
diário do §4.

**Ao terminar um passo** → marque `OK` **e cole a saída real do comando** no §3.
Um passo sem evidência colada não está `OK`, está `EM ANDAMENTO`.

**Quando falhar** → marque `FALHOU`, cole o erro **literal** (não a sua paráfrase
dele), e abra linha no §5.

**Quando descobrir qualquer coisa que ninguém sabia** → linha no §5, mesmo que
não mude o plano. Especialmente se não mudar o plano.

⚠️ **Nunca marque `OK` por antecipação.** ⚠️ **Se você parar no meio**, o arquivo
tem de estar consistente **naquele instante**.

---

## §2 — A régua, dada pelo dono (inalterada desde a Fase P)

| escopo | o que conta como pronto |
|---|---|
| **DEV** | totalmente pronto e funcional: suíte 100% verde, app sobe, rotas respondem, importação e assistente funcionando |
| **PRODUÇÃO** | **apenas** o banco criado, espelhando a **estrutura** do dev. Vazio |
| **Deploy** | **só Vercel**, e **só preview**. `--prod` está fora |
| **Stripe** | configurado por inteiro. **Nenhuma cobrança executada** |

⛔ **Fora de escopo, e não invente escopo:** promover para produção, apontar DNS,
comprar domínio, vender para alguém, cobrar de alguém, migrar dado real.

---

## §3 — Restrições que valem em todo passo

Copiadas do produto, não desta fase. Violar qualquer uma reprova a suíte, e é
assim de propósito.

1. **Uma dependência de NPM, exatamente: `pg`.** Uma segunda exige ADR **escrito
   e commitado antes** da linha de código que a usa.
2. **Quatro saídas de rede, lista fechada:** Postgres, Stripe, Telegram, Claude.
   Uma quinta exige ADR. Só `src/integracoes/` pode falar com a rede, e a
   fronteira recebe o `fetch` **por parâmetro** — nenhum teste chama a rede real.
3. **Isolamento por schema Postgres**, nunca por coluna `tenant_id`.
   `search_path` **nunca** montado por concatenação de string.
4. **Nenhum segredo versionado.** `.env` fora do git; `.env.example` nunca recebe
   valor real.
5. **Nenhum dado real** em fixture, teste, log ou commit. Fixtures 100%
   sintéticas.
6. **CSP sem `unsafe-inline`.** Nenhum script, style ou handler inline no HTML.
7. **Migration aplicada é imutável** (checksum). Corrige-se com migration nova.
8. **Regra 11:** vocabulário de cobrança não entra no schema do cliente.
9. **Dinheiro é inteiro de centavos.** Nenhum float em caminho monetário.
10. **Nenhuma PII em log.**
11. **A suíte nunca roda com outra rodada em curso.** Duas rodadas contra o mesmo
    Postgres produzem erros inventados (`relation … does not exist`) que somem em
    isolamento.
12. **Interromper a suíte é matar a ÁRVORE, não o `npm`.** `node --test` deixa um
    processo por arquivo, e cada um segura conexão. ⚠️ **E `nohup npm test &` é a
    mesma armadilha por uma porta nova** — ver o achado B-10 do §5.
13. **Toda sessão de testes termina com a limpeza de schemas**
    (`npm run banco:limpar-testes -- --confirmar`).

### E uma décima quarta, que a Fase Q descobriu na pele

14. ⛔ **Um schema de assinante que NÃO EXISTE resolve em `util`, em silêncio.**
    `search_path` é `'<schema>, util, extensions'`, e o Postgres ignora sem erro
    um schema inexistente. Foi assim que um schema de assinante inteiro foi
    parar dentro de `util`, e todo assinante nesse estado dividia as MESMAS
    tabelas. `prepararBanco` passou a recusar, e há dois portões em
    `tests/banco.test.mjs`. **Não os afrouxe.**

---

## §4 — O QUE JÁ FOI MEDIDO. NÃO REFAÇA.

Cada linha tem data. Refazer qualquer uma delas é gastar o dia que a fase
anterior gastou.

### 4.1 — ⛔ A instância de dev estrangula, e NÃO é inchaço de catálogo

Esta é a medição mais importante desta fase, e é nova — ela **derruba** a
hipótese barata que a Fase Q levantou.

| momento | conectar (sessão) | `information_schema` | catálogo | banco |
|---|---|---|---|---|
| 21/08 23:43, instância descansada | 531 ms | — | 682 objetos | 119 MB |
| 22/08 02:35, depois de ~3 h de trabalho | **49.455 ms** | **12.204 ms** | 3.352 objetos | **41 MB** |

⛔ **O banco estava MENOR e mesmo assim lento.** Um décimo do catálogo, um terço
do tamanho, e cem vezes mais devagar. A explicação por tupla morta de catálogo
(achado B-3 da Fase Q) **não sobrevive a esses números**. O que sobra é o que o
achado A-27 já dizia: o crédito de burst de CPU/IO da instância grátis do
Supabase, esgotado por um dia de trabalho.

⚠️ **Custo prático, medido:** `npm run banco:limpar-testes` levou **9m30s** só no
`vacuum full`, e `tests/isolamento.test.mjs` — 6 casos — não terminou em 4
minutos, morrendo em `authentication did not complete within 15000ms`.

**É a decisão D-6, e ela deixou de ser adiável.**

### 4.2 — A suíte: onde ela está

| momento | tests | pass | fail |
|---|---|---|---|
| banco travado (21/08, manhã) | 684 | 356 | 328 |
| destravado, antes de qualquer conserto | 815 | 493 | 322 |
| depois do Q.0 e do Q.1 (22/08 00:30) | 814 | 628 | **186** |
| depois da conversão em massa da C-2 e da C-5 (22/08 01:20) | 831 | 716 | **115** |
| depois dos portes por arquivo (22/08 02:30) | _não foi possível medir_ | | |

**28 arquivos que estavam vermelhos fecharam `fail 0` isoladamente.** O que
falta está no §5.

### 4.3 — As causas da Fase P, e onde cada uma parou

| # | causa | estado |
|---|---|---|
| C-1 | `db.prepare is not a function` | ✅ corrigida (os 5 últimos na Fase Q) |
| C-2 | `assert.throws` sobre função async | ✅ 46 convertidos em `assert.rejects` |
| C-3 | `int8` chegando como string | ✅ `c32a03d` |
| C-4 | `contaId precisa ser inteiro` | ✅ junto |
| C-5 | `await` esquecido em teste | ✅ 78 `await f().x` → `(await f()).x` |
| C-6 | testes da era do disco | ✅ em grande parte — sobra `local` (documentação) |
| C-8 | `await` esquecido no `src/` | ✅ `77db029` |

### 4.4 — Os seis defeitos de PRODUÇÃO que a Fase Q encontrou

Nenhum deles foi procurado: os seis apareceram porque um teste passou a medir o
que dizia medir.

| # | defeito | onde |
|---|---|---|
| B-4 | **vazamento entre assinantes** — schema inexistente resolve em `util`, e `util` tinha um schema de assinante inteiro dentro | `core/banco.mjs`, `app.mjs` |
| B-5 | `prepararTenant` ignorava o `dirMigrations` de quem chamava | `app.mjs` |
| B-6 | **`restaurarTenant` nunca restaurava** — `audit_log` tem `before delete for each row`, e o comentário afirmava o contrário | `manutencao.mjs` |
| B-7 | `GET /api/assistente` e `POST /api/admin/logout` **espalhavam uma Promise** e respondiam 200 quase vazias | `http/api.mjs` |
| B-8 | com o volume inteiro quebrado, **nenhuma rota falha por disco** — o volume saiu do caminho de requisição | medição de `infra/` |
| B-9 | **`await f().x` lê a Promise** — precedência —, 78 ocorrências, e o portão era cego | portão `await-esquecido` |

### 4.5 — O Stripe (medido em 21/08/2026, NÃO reconfira)

```
contas disponíveis : acct_1U5DPo2MxD6YAe57 ("yTech")   livemode: true
produtos           : 0
preços             : 0
webhook endpoints  : 0
```

A credencial funciona. A **configuração não existe**. E só há contexto LIVE neste
conector — não há sandbox. Ver **D-1**.

### 4.6 — O resto, em uma linha cada

- `DATABASE_URL_SESSAO` (5432) é **IPv6-only** e intermitente: recusa conexão
  enquanto o banco está sob carga, e volta sozinha.
- `max_connections = 60` no projeto de dev; a suíte roda com
  `--test-concurrency=4` e `YF_PG_POOL_MAX=1` por causa disso.
- `npm run banco:limpar-testes` **foi consertado** na Fase Q: conecta pela porta
  de sessão, levanta o `statement_timeout`, derruba um schema por comando, e
  vacua treze catálogos (eram oito).
- O Vercel CLI **não está instalado** nesta máquina.
- `ADR-0061` **foi escrito** na Fase Q. A numeração não tem mais lacuna.
- O GSAP **não é MIT**, e o app passa a cobrar. Ver **D-4**.
- `POST /api/exportar` **não toca disco**: devolve a exportação no corpo.

---

## §5 — Ordem de execução, e por que é esta

```
D-6 (decisão do dono) ──> R.1 fechar a suíte ──> R.2 três rodadas verdes
                                                       │
                    ┌──────────────────────────────────┤
                    ▼                                  ▼
              R.3 importação                    R.4 assistente
                    │                                  │
                    └───────────> R.6 deploy Vercel <──┘
                                        │
                                  R.7 banco de produção
R.5 Stripe (independente, ver D-1)      │
                                  R.8 documentação
```

---

## R.0 — Higiene, e a conferência que decide se a fase pode andar

- [ ] **R.0.1 — a instância recuperou?**

```bash
node --disable-warning=ExperimentalWarning --import=./tests/setup.mjs --test tests/conexao.test.mjs
```

Meça com relógio. **Menos de 2 s no total**: recuperou, siga. **Dezenas de
segundos, ou `ECHECKOUTTIMEOUT`**: não recuperou — pare e volte à **D-6**.
Insistir só gasta mais crédito e mede ruído.

- [ ] **R.0.2 — limpe o que sobrou**

```bash
npm run banco:limpar-testes -- --confirmar
```

⚠️ Ele lista, e **não derruba**, os schemas `tenant_*` sem linha em
`registro.assinantes` — a classe de órfão que a marca `teste-` não pega. Confira
um a um: provisionamento em curso tem exatamente essa aparência.

- [ ] **R.0.3 — andamento:** `OK`, com o antes e o depois.

---

## R.1 — Os arquivos que sobraram, e a documentação que a suíte cobra

**Depende de:** R.0. **Bloqueia:** R.2.

Quatro frentes, e três delas são pequenas.

- [ ] **R.1.1 — `tests/local.test.mjs`: `docs/schema.md` descreve o SQLite v14**

Este é o maior dos quatro, e ele é o **passo R.8.2 antecipado**: há um portão que
compara a versão documentada com o número de migrations no disco, e ele só fecha
quando `docs/schema.md` descrever o Postgres. Ver o R.8.2 para o que o arquivo
tem de dizer.

- [ ] **R.1.2 — `tests/isolamento.test.mjs`**

Já foi portado na Fase Q (schemas no lugar de arquivos, `dropSchema` no lugar de
`rmSync`, guarda de pertencimento por CONTEÚDO do dump). **Nunca chegou a rodar
inteiro** — a instância recusava conexão. Rode e conclua.

- [ ] **R.1.3 — `tests/desempenho.test.mjs` — PARE e pergunte (D-5)**

Ele insere 50.000 linhas, uma a uma. Contra o Supabase são 50.000 idas de rede e
dezenas de MB no mesmo banco cuja cota estourada abriu a Fase P.

- [ ] **R.1.4 — `rotacao`, `seguranca`, `pg-schema`**

Não foram rediagnosticados desde a rodada de 01:20 de 22/08. Meça antes de
consertar: vários arquivos daquela lista ficaram verdes por tabela, sem ninguém
tocá-los, quando o registro global parou de ser poluído.

---

## R.2 — A suíte fica 100% verde, três vezes

**Depende de:** R.1.

- [ ] **R.2.1 — três rodadas seguidas**

```bash
for i in 1 2 3; do npm test 2>&1 | tail -6; done
```

Esperado, nas três: `ℹ fail 0`. E o **mesmo** número de testes nas três — se
oscilar, alguma suíte abortou no meio.

⚠️ **Sem nenhuma outra rodada em curso** (restrição 11), e **sem `nohup`**
(restrição 12).

- [ ] **R.2.2 — limpe, e confirme que o banco não inchou.**
- [ ] **R.2.3 — andamento:** `OK`, com o bloco `ℹ fail 0` das três rodadas.

---

## R.3 — A importação de extratos volta

**Depende de:** R.2.

Três rotas respondem `501` desde o ADR-0062, porque liam arquivo de um diretório
do servidor — e não há disco entre requisições numa função Vercel:

- `GET  /api/importar/arquivos`
- `POST /api/importar/inspecionar`
- `POST /api/importar/previa`

Continuam de pé, sem tocar disco: `lotes`, `perfis`, `desfazer`, `confirmar`.
**`confirmar` recebe os itens no corpo** — quando o upload existir, ela funciona
sem uma linha de mudança. Isso não é sorte: foi projetado assim.

**Escolha:** os bytes vão para `bytea` no próprio Postgres, e nasce uma rota de
**upload**, que não existe hoje (não há multipart em lugar nenhum do app).
Escolhido porque cabe na **regra de uma dependência só**. Se você achar que a
regra deveria cair, **pare e pergunte**.

⛔ **Três fios de tropeço já estão armados**, e os três REPROVAM quando a
importação voltar. Não os apague: conserte-os, porque cada um devolve uma
cobertura que o ADR-0062 tirou.

| onde | o que ele cobra |
|---|---|
| `tests/erro-do-cliente-http.test.mjs` | os casos de `ErroDeCsv`, `ErroDeOfx` e `ErroDePdf` voltam, pela porta nova, com bytes de verdade |
| `tests/vazamento-caminho.test.mjs` | a cobertura de mutação volta de 38 para 41 (POST/PUT 29→31, DELETE 9→10) |
| `infra/medir-caminhos-resposta.mjs` | os rótulos de `importar/` saem de `DESLIGADAS_ADR_0062` |

- [ ] **R.3.1 — Migration: a tabela dos bytes.** Numeração seguinte à `002` em
      `src/migrations-pg/tenant/`. Guarda id, nome, tipo declarado, tamanho, os
      bytes em `bytea`, o hash (o dedupe já depende dele) e o instante. Teto de
      tamanho **no banco**, com `CHECK`. ⚠️ **Prazo de vida:** decida-o, escreva-o
      na migration, e registre no ADR do R.8 — senão o banco de todo assinante
      cresce sem teto.
- [ ] **R.3.2 — O parser de multipart, com teste antes.** Sem dependência. Os
      casos que importam mais que o feliz: corpo maior que o teto → **413** sem
      ler tudo na memória; fronteira ausente → **400** com o campo nomeado; zero
      arquivos → 400, nunca 500; dois arquivos onde cabe um → recusa explícita;
      nome com `../`, byte nulo ou barra → **nunca** vira caminho.
- [ ] **R.3.3 — `POST /api/importar/upload`.** É mutação: passa por `Origin`,
      método, sessão e entitlement. Devolve o id. Não interpreta nada.
- [ ] **R.3.4 — As três rotas voltam**, lendo do `bytea` pelo id. ⛔ Apague
      `importacaoDesligada()` e o comentário do ADR-0062 acima dela.
- [ ] **R.3.5 — O ciclo inteiro, num teste só:** upload → inspecionar → prévia →
      confirmar → os lançamentos existem → desfazer → eles somem. Mais os dois
      que protegem as regras: reimportar o mesmo arquivo não duplica; o arquivo
      de um assinante é invisível para outro.
- [ ] **R.3.6 — os três fios de tropeço consertados**, e commit.

---

## R.4 — O assistente do Telegram volta

**Depende de:** R.3 (compartilha o armazenamento), R.6 (webhook precisa de URL).

⚠️ **Leia D-2 antes de começar.** Se ainda estiver aberta, faça R.4.1 e R.4.2 e
pare.

- [ ] **R.4.1 — Polling vira webhook.** `POST /api/telegram/webhook`. ⛔ Rota
      pública sem sessão: exceção estreita, documentada, com autenticação
      própria. O Telegram oferece `secret_token`, no header
      `X-Telegram-Bot-Api-Secret-Token`. **Compare em tempo constante**, como o
      `stripe.mjs` já faz. ⚠️ `TELEGRAM_CHAT_ID` continua obrigatório, e mensagem
      de remetente desconhecido é ignorada **em silêncio** — responder "não
      autorizado" confirmaria a um estranho que o bot existe.
- [ ] **R.4.2 — Anexos vão para o `bytea` do R.3.** Duas tabelas de bytes com
      prazos diferentes é como se descobre, meses depois, que só uma estava
      sendo limpa.
- [ ] **R.4.3 — Idempotência.** Guarde o `update_id` e ignore repetido, como
      `stripe_eventos` faz com `event_id`. Sem isso, uma reentrega vira
      lançamento duplicado.
- [ ] **R.4.4 — Nada vira lançamento sozinho.** Tudo para na caixa de entrada.
      `assistente_lancar_direto` só passa direto o que tiver valor, conta,
      categoria **e** confiança ≥ 80.
- [ ] **R.4.5 — Teste com o `fetch` injetado.** Nenhum teste chama a API real.
- [ ] **R.4.6 — commit e andamento.**

---

## R.5 — Stripe configurado

**Independente dos demais.** ⛔ **Leia D-1 antes de escrever qualquer coisa.**

⛔ **NENHUMA COBRANÇA.** Criar produto, preço, link e webhook não cobra ninguém.
Abrir o Payment Link e pagar, sim. **Este passo termina no link criado, nunca no
link usado.**

- [ ] **R.5.1 — produto e preço recorrente mensal em BRL**, valor definido pelo
      dono. ⚠️ Preço no Stripe é **imutável**.
- [ ] **R.5.2 — Payment Link em modo assinatura.** O app **não cria sessão de
      checkout** (ADR-0045 §2). ⚠️ O e-mail que o link coleta é a chave que liga
      o pagamento à conta (ADR-0042 §7.1).
- [ ] **R.5.3 — endpoint de webhook**, apontando para a URL do R.6, com os seis
      eventos que o app trata e só eles.
- [ ] **R.5.4 — as três variáveis em ambiente.** ⛔ Nenhuma entra no git, nem no
      `.env.example`, nem colada no andamento. Lá vão só os ids públicos.
- [ ] **R.5.5 — prove a rotação** (`rotacao.test.mjs`) com a configuração real.
- [ ] **R.5.6 — andamento:** `OK`, com os ids públicos.

---

## R.6 — Preview na Vercel

**Depende de:** R.2.

- [ ] **R.6.1 — instale a CLI** (`npm i -g vercel`) — ela não existe nesta máquina.
- [ ] **R.6.2 — `vercel link`.**
- [ ] **R.6.3 — as variáveis de ambiente**, via `vercel env add <NOME> preview`:

```
DATABASE_URL              DATABASE_URL_SESSAO
STRIPE_SECRET_KEY         STRIPE_WEBHOOK_SECRET      STRIPE_PRICE_ID
YF_DOMINIO_ASSINANTES     YF_HOSTS                   YF_SEGREDO_PROVISIONAMENTO
ADMIN_EMAIL               ADMIN_SENHA_HASH
```

⚠️ **`YF_HOSTS` é a allowlist anti-DNS-rebinding.** Errada, tudo responde 403 e
parece que o deploy quebrou. É a primeira a conferir.
⚠️ **`ADMIN_SENHA_HASH` é hash, nunca a senha** (`npm run admin:senha`). Com só
uma das duas variáveis de admin, o app **sai com código 9** de propósito.
⛔ **A `DATABASE_URL` de PRODUÇÃO não entra aqui** (ADR-0061 §2).

- [ ] **R.6.4 — `vercel deploy`.** ⛔ `--prod` está fora do escopo.
- [ ] **R.6.5 — fumaça contra a URL do preview**

| o quê | esperado |
|---|---|
| a interface carrega | 200, console sem erro de CSP |
| rota de dados sem token | **401** |
| `Host` forjado | **403** |
| mutação via `GET` | **405** |
| headers de resposta | CSP, `nosniff`, `X-Frame-Options`, HSTS |
| webhook do Stripe com assinatura inválida | **400**, e nada gravado |

- [ ] **R.6.6 — andamento:** `OK`, com a URL e as respostas.

---

## R.7 — O banco de PRODUÇÃO

**Depende de:** R.2. **A decisão já está escrita:** ADR-0061.

**Escopo estrito: criar o projeto e aplicar a estrutura.** Nasce **vazio**.

- [ ] **R.7.1 — crie o projeto Supabase de produção**, região `sa-east-1`.
      ⚠️ Nome que não se confunda com o de dev.
- [ ] **R.7.2 — aplique as migrations, nesta ordem**

```
src/migrations-pg/bootstrap/001-extensoes-e-util.sql
src/migrations-pg/registro/001-inicial.sql
src/migrations-pg/tenant/001-inicial.sql
src/migrations-pg/tenant/002-semear.sql
```

Mais a que o R.3.1 acrescentou.

⚠️ Use `DATABASE_URL_SESSAO` (5432), não o pooler — e veja o §4.6: essa porta é
IPv6-only e recusa conexão sob carga. Não conclua que ela "não funciona" na
primeira tentativa.

- [ ] **R.7.3 — prove que espelha.** Extraia de `information_schema`, nos dois
      bancos, tabelas/colunas/tipos/`NOT NULL`/defaults/chaves/índices, ordenado,
      e **diffe**. Esperado: **diff vazio**.
- [ ] **R.7.4 — confirme que está vazio.**
- [ ] **R.7.5 — andamento:** `OK`, com o diff vazio colado.

⛔ **A `DATABASE_URL` de produção NÃO entra no `.env` local.** Uma suíte apontada
para produção é como se perde tudo — e `tests/setup.mjs` carrega o `.env` antes
de qualquer módulo de suíte ser avaliado.

---

## R.8 — A documentação para de mentir

**Depende de:** todos os anteriores. ⚠️ **Menos o R.8.2, que o R.1.1 já cobra.**

| arquivo | o que está errado hoje |
|---|---|
| `README.md` | descreve o modo local SQLite. Anuncia "433 de 434 testes verdes", número de outra era |
| `docs/schema.md` | descreve o schema **SQLite v14**, não o Postgres |

⚠️ `docs/decisoes.md` **já foi consertado**: o ADR-0061 existe e a numeração não
tem lacuna. Não renumere nada.

- [ ] **R.8.1 — reescreva o `README.md`.** Sai `iniciar.bat`, sai "seus dados
      nesta máquina", sai SQLite. Entra Postgres, o modelo hospedado, a cobrança.
      ⚠️ **A tabela de suítes é derivada, e tem portão** (`local.test.mjs`): suíte
      nova precisa de linha, senão `npm test` fica vermelho por documentação.
      ⚠️ **Não escreva número de testes à mão** — ou o deriva, ou não escreve.
      ⚠️ O GSAP não é MIT: é **D-4**, e é do dono.
- [ ] **R.8.2 — reescreva `docs/schema.md` para o Postgres**, com a divisão entre
      schema de **registro** e schema de **tenant**. ⚠️ Há portão comparando a
      versão documentada com o número de migrations no disco.
- [ ] **R.8.3 — escreva o ADR da religação** (importação e assistente). Diga o
      que mudou desde o 0062, por que `bytea`, o prazo de vida dos arquivos, e
      como o webhook do Telegram se autentica. ⛔ **Não edite o ADR-0062** para
      fingir que a decisão sempre foi esta.
- [ ] **R.8.4 — escreva o ADR do teto de conexões da suíte.** O
      `--test-concurrency=4` e o `YF_PG_POOL_MAX=1` são decisão, não configuração
      acidental — e sem registro alguém os "otimiza" de volta.
- [ ] **R.8.5 — escreva o ADR do vazamento por `search_path`** (achado B-4). Um
      schema inexistente resolvendo em `util` é a classe de defeito mais cara que
      este produto pode ter, e a correção (`criarSeFaltar`, mais os dois portões
      de `banco.test.mjs`) precisa de razão escrita — senão alguém a remove por
      parecer zelo.
- [ ] **R.8.6 — commit e andamento:** `OK`.

---

## §6 — Encerramento

A Fase R está fechada quando, e só quando:

- [ ] os passos estão `OK` no `docs/ANDAMENTO-FASE-R.md`, **cada um com
      evidência colada**;
- [ ] `npm test` fecha `ℹ fail 0` em **três rodadas seguidas**, com o mesmo
      número de testes nas três;
- [ ] o preview da Vercel responde, e as seis fumaças do R.6.5 batem;
- [ ] o banco de produção existe, espelha a estrutura do dev (diff vazio) e está
      vazio;
- [ ] a limpeza de schemas rodou por último, e o banco de dev não ficou inchado;
- [ ] `README.md` e `docs/schema.md` descrevem o produto que **existe**;
- [ ] nenhuma decisão do §6 do andamento ficou aberta sem o dono ter respondido.

---

## §7 — AS DUAS SAÍDAS: como esta fase termina

⛔ **A Fase R não termina em silêncio.** Duas saídas, e você **tem de tomar uma**.

**Antes de escolher, confira o §2 do `docs/ANDAMENTO-FASE-R.md`.** A saída sai da
tabela de placar, não da sua impressão de como foi a sessão.

⚠️ **Um passo sem evidência colada NÃO está `OK`.**

### SAÍDA A — sobrou qualquer coisa pendente

**Gatilho:** um único item fora de `OK`, ou decisão do §6 ainda sem resposta.

- [ ] **A.1 — crie `PROMPT-SAAS-FASE-S.md`**, seguindo esta série.
- [ ] **A.2 — crie `docs/ANDAMENTO-FASE-S.md`**, com a mesma estrutura.
- [ ] **A.3 — o novo prompt carrega, e não recomeça:** os passos que sobraram,
      **o que já foi medido**, os achados, as decisões abertas, e as restrições
      do §3 na íntegra.

⛔ **Transcreva o diagnóstico, não mande refazê-lo.**

- [ ] **A.4 — feche o andamento da R** com a linha final no diário.
- [ ] **A.5 — diga ao dono, em texto claro:** o que ficou pronto, o que não
      ficou, **por quê**, e onde está o próximo prompt. Sem maquiar o placar.

### SAÍDA B — todos os passos `OK`, com evidência

**Só então**, e nunca antes, imprima exatamente isto:

```
╔═════════════════════════════════════════════════════════════╗
║                                                             ║
║    █████ █████ ████  █   █ █████ █   █   █   █   █  ███     ║
║      █   █     █   █ ██ ██   █   ██  █  █ █  ██ ██ █   █    ║
║      █   ████  ████  █ █ █   █   █ █ █ █████ █ █ █ █   █    ║
║      █   █     █  █  █   █   █   █  ██ █   █ █   █ █   █    ║
║      █   █████ █   █ █   █ █████ █   █ █   █ █   █  ███     ║
║                                                             ║
║          █   █ █   █ █   █ █   █ █████   █    ███           ║
║           █ █  █   █  █ █  █   █    █   █ █  █   █          ║
║            █   █   █   █   █   █   █   █████ █   █          ║
║            █   █   █   █   █   █  █    █   █ █   █          ║
║            █    ███    █    ███  █████ █   █  ███           ║
║                                                             ║
╚═════════════════════════════════════════════════════════════╝

              🏆  T E R M I N A M O   Y U Y U Z A O  🏆
```

- [ ] **B.1 — logo abaixo do banner**, liste as evidências-chave: o `ℹ fail 0`
      das três rodadas, a URL do preview, os ids públicos do Stripe, e o diff
      estrutural vazio entre dev e produção.
- [ ] **B.2 — feche o andamento** com a linha final no diário.
- [ ] **B.3 — diga o que vem depois**, sem começar: promoção para produção, DNS,
      domínio e primeiro cliente são a fase seguinte, e ela **começa com uma
      decisão do dono, não com um comando**.

⛔ **Não imprima o banner com nada pendente.** Na dúvida entre A e B, **é A**.

---

## §8 — Se você é um agente lendo isto do zero

1. **Faça o §0 antes de qualquer coisa.** A D-6 bloqueia a fase inteira.
2. Abra **`docs/ANDAMENTO-FASE-R.md`** e leia o §2. Ele diz onde a coisa parou.
3. **Leia o §4 deste arquivo inteiro** antes de medir qualquer coisa. Quase tudo
   o que você ia diagnosticar já está diagnosticado, com data.
4. Retome do primeiro passo que não estiver `OK`.
5. **Atualize aquele arquivo a cada evento**, não no fim.
6. Achou algo que ninguém sabia? §5 do andamento, na hora.
7. **Ao parar, tome uma das duas saídas do §7.** Nunca encerre sem tomar uma.
