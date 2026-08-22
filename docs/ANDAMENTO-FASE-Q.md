# ANDAMENTO — Fase Q

> ## ⛔ ESTE ARQUIVO É O ESTADO DA EXECUÇÃO. ATUALIZE-O EM TEMPO REAL.
>
> **Não é um relatório escrito no fim.** É o estado vivo da Fase Q, e a regra é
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

**Fase:** Q — a suíte fica verde, e só então o resto da Fase P acontece
**Aberta em:** 21/08/2026, no encerramento parcial da Fase P
**Commit base:** `5b17e54`
**Prompt:** `PROMPT-SAAS-FASE-Q.md`
**De onde vem:** `docs/ANDAMENTO-FASE-P.md` (Fase P encerrada com 1 de 9 passos `OK`)
**Última atualização deste arquivo:** 22/08/2026 02:45 — fase ENCERRADA pela saída A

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
| **Q.0** | Higiene do banco: órfãos derrubados e `banco:limpar-testes` consertado | ✅ `OK` | 119 MB → 10 MB; ferramenta pela porta de sessão |
| **Q.1** | Ferramentas de frota param de descobrir o mundo sozinhas (injeção) | ✅ `OK` | 5 arquivos, 60 casos, `fail 0` |
| **Q.2** | Suíte 100% verde, três rodadas seguidas | ⏸️ `BLOQUEADO` | 186 → ~40 falhas; parado pela **D-6** |
| **Q.3** | Os três medidores de `infra/` rodando | ✅ `OK` | os três com saída colada no §3 |
| **Q.4** | Religar importação de extratos (upload + `bytea`) | ⬜ `PENDENTE` | — |
| **Q.5** | Religar assistente do Telegram (polling → webhook) | ⬜ `PENDENTE` | — |
| **Q.6** | Configurar Stripe (produto, preço, Payment Link, webhook) | ⬜ `PENDENTE` | — |
| **Q.7** | Deploy Vercel — preview funcional ponta a ponta | ⬜ `PENDENTE` | — |
| **Q.8** | Banco de PRODUÇÃO criado, espelhando a estrutura do dev | ⬜ `PENDENTE` | — |
| **Q.9** | Documentação: README, `schema.md`, ADR-0061, ADR da religação, ADR do teto de conexões | ⬜ `PENDENTE` | — |

**Legenda:** ⬜ `PENDENTE` · 🟡 `EM ANDAMENTO` · ✅ `OK` · 🔴 `FALHOU` · ⏸️ `BLOQUEADO`

**Progresso:** 3 de 10 passos em `OK`.

> ### ⛔ Esta tabela decide como a fase termina
>
> | o que a tabela mostra | saída |
> |---|---|
> | **qualquer** item fora de `OK`, ou decisão aberta no §6 | **A** — gerar a `PROMPT-SAAS-FASE-R.md` e o `docs/ANDAMENTO-FASE-R.md` |
> | os 10 em `OK`, **cada um com evidência colada no §3** | **B** — imprimir o banner `TERMINAMO YUYUZAO` |
>
> ⚠️ **`OK` sem evidência no §3 não é `OK`.** Na dúvida entre A e B, **é A**.

---

## 3. Detalhe por passo

### Q.0 — Higiene do banco

**Estado:** ✅ `OK` (21/08, sessão da Fase Q)
**Bloqueia:** tudo.

**O que já se sabe (Fase P, 21/08/2026 — não repetir o diagnóstico):**

- `npm run banco:limpar-testes` **não termina** pelo pooler: cai em
  `canceling statement due to statement timeout`. Pela porta de **sessão**, com
  `set statement_timeout = '180s'` antes e um `drop schema … cascade` por
  comando, termina.
- Uma rodada travada da suíte deixou **61 schemas** de teste órfãos.
- Há órfãos que a marca `teste-` **não pega**: `manutencao`,
  `retencao-varredura`, `provisionar` e `isolamento` provisionam assinantes com
  tenant **sorteado**, com forma de assinante real, e não os derrubam.

**Estado em que a Fase P deixou o banco (21/08/2026, 20:55):**

```
tenants           : 0
tamanho           : 148 MB   (eram 30 MB na abertura da Fase P)
somente_leitura   : off
```

⚠️ **148 MB com zero assinantes.** O espaço não voltou quando os schemas caíram
— e essa é a mesma assinatura do incidente que abriu a Fase P. O Q.0 precisa
descobrir onde ele está antes de a cota estourar de novo (o plano grátis dá 500
MB).

⚠️ E veja **D-6**: a instância estava estrangulada ao fim da Fase P. Antes de
qualquer medição, confira se ela recuperou — um teste avulso que leve 2-3 s é o
sinal de que sim; 100 s é o sinal de que não.

**Evidência:**

**Passo 0 — a instância RECUPEROU.** `tests/conexao.test.mjs` avulso, cronometrado:

```
✔ smoke — conecta no Postgres de desenvolvimento, roda select 1, fecha (430.1453ms)
ℹ tests 4
ℹ pass 4
ℹ fail 0
ℹ duration_ms 578.7744

real	0m0.679s
```

430 ms no caso que toca o banco — a faixa de 2-3 s do critério, com folga. O
estrangulamento do A-27 **não estava presente** nesta sessão.

**Passo 1 — antes:**

```
{ de_teste: 0, tenants: 0, tamanho: '119 MB', somente_leitura: 'off',
  objetos_catalogo: 682 }
```

**Passo 2 — zero órfãos a derrubar.** Nenhum schema `tenant_teste-%` e nenhum
schema `tenant_%` de forma nenhuma. A Fase P já os tinha derrubado; o que
sobrava era espaço, não schema.

**Onde estavam os 119 MB** — medido, e é o achado B-2:

```
 nspname       | tam       | rels          rel                      | tam
---------------+-----------+------        --------------------------+--------
 pg_catalog    | 181 MB    | 188          pg_catalog.pg_attribute   | 34 MB
 pg_toast      | 2864 kB   | 156          pg_catalog.pg_depend      | 20 MB
 auth          | 1752 kB   | 114          pg_catalog.pg_class       | 16 MB
 registro      | 512 kB    |  25          pg_catalog.pg_constraint  | 16 MB
 storage       | 368 kB    |  25          pg_catalog.pg_trigger     | 13 MB
```

Nenhum dado de assinante. **Tudo tupla morta de catálogo**, deixada por milhares
de `create schema`/`drop schema` da suíte.

**Passo 3 — `npm run banco:limpar-testes` consertado e rodado:**

```
> node --disable-warning=ExperimentalWarning src/ferramentas/limpar-schemas-de-teste.mjs --confirmar

23:46:43  limpeza       conectado pela porta de SESSÃO (5432).
23:46:43  limpeza       nenhum schema de teste sobrou. O banco está limpo.
23:46:43  limpeza       recuperando o espaço do catálogo (vacuum full)…
23:46:47  limpeza       banco agora: 10 MB

real	0m5.264s
```

**Passo 4 — depois:**

```
{ de_teste: 0, tenants: 0, tamanho: '11 MB', somente_leitura: 'off' }
```

**119 MB → 10 MB em 5,3 s**, pela porta de sessão. Pelo pooler, a mesma
operação não terminava (A-18).

**O que mudou na ferramenta** (`src/ferramentas/limpar-schemas-de-teste.mjs`):

1. conecta pela porta de **SESSÃO** (`DATABASE_URL_SESSAO`), com queda ruidosa
   para o pooler se a 5432 estiver fora (ela é IPv6-only e intermitente, A-17);
2. `set statement_timeout = '180s'` antes dos drops, e `= 0` antes do
   `vacuum full` — um vacuum cancelado no meio não devolve nada;
3. um `drop schema … cascade` **por comando** (já era, agora está documentado
   como requisito, não como estilo);
4. a lista de catálogos do `vacuum full` ganhou `pg_trigger`, `pg_shdepend`,
   `pg_proc`, `pg_rewrite` e `pg_statistic` — ver achado **B-1**;
5. passou a **listar** (nunca derrubar) os schemas `tenant_*` sem linha em
   `registro.assinantes` — a classe de órfão que a marca `teste-` não pega.

---

### Q.1 — Injeção nas ferramentas de frota

**Estado:** ✅ `OK`
**Depende de:** Q.0. **Bloqueia:** Q.2.

**O problema, medido:** `migrarTenants` (`src/manutencao.mjs:86`),
`varrerRetencao` (`:402`) e `contarAssinantes` (`:528`) chamam
`listarSchemasDeTenant()` e `assinantes.abrirRegistro()` sem parâmetro. Varrem
todo schema `tenant_%` do banco e abrem o registro global.

Na era do SQLite o isolamento vinha de graça (cada teste tinha o próprio
`dirDados`). Em Postgres não há equivalente. Consequência medida:

- `tests/manutencao.test.mjs` tentaria migrar os schemas temporários de qualquer
  suíte rodando em paralelo;
- `tests/retencao-varredura.test.mjs` **já está incoerente**: `montar()`
  provisiona no registro **real** e procura os assinantes num registro
  **temporário** (`registroMigrado()`). Nunca acha.

**Evidência — os cinco arquivos dependentes, juntos:**

```
node --test --test-concurrency=4 tests/manutencao.test.mjs tests/retencao-varredura.test.mjs      tests/retencao.test.mjs tests/multiassinante.test.mjs tests/exclusao.test.mjs

ℹ tests 60
ℹ pass 60
ℹ fail 0
```

**O que mudou em `src/manutencao.mjs` (Q.1.1 e Q.1.2):**

`migrarTenants`, `varrerRetencao` e `contarAssinantes` aceitam `registro` e
`tenants`. Nulos, o comportamento é o de sempre. `tenants` é **lista**, nunca
prefixo de texto — um filtro por prefixo convidaria alguém a escrever `teste-`
num comando de produção. Uma lista injetada **vazia** continua saindo com
`ok: false` (portão do Q.1.2, medido em `FROTA: lista VAZIA não diz "tudo
certo"`). Quem injeta o registro é dono dele: as funções não o fecham.

**Helper novo em `tests/ajuda.mjs`:** `resolvedorDeTeste` e `fecharResolvedor`.
Seis suítes montavam o resolvedor com a assinatura da era do SQLite
(`dirDados`, `preparar: (o) => prepararBanco({...o})`), e o `preparar` sem
`schema` caía no DEFAULT — o do **registro** — indo aplicar as migrations de
assinante lá. O erro que saía era `a migration "001-inicial.sql" foi editada
depois de aplicada`, a maior distância possível entre sintoma e causa.

**Três defeitos de produção encontrados no caminho** — B-4, B-5 e B-6 no §5.

---

### Q.2 — Suíte 100% verde

**Estado:** ⏸️ `BLOQUEADO` pela decisão **D-6**
**Depende de:** Q.1.

**Linhas de base já medidas (não refazer):**

| momento | tests | pass | fail |
|---|---|---|---|
| banco travado (21/08, manhã) | 684 | 356 | 328 |
| destravado, antes de qualquer conserto | 815 | 493 | 322 |
| depois dos sete commits da Fase P, do Q.0 e do Q.1 (22/08) | **814** | **628** | **186** |

⛔ **A trava do Postgres NÃO era a causa das falhas em massa.** O vermelho é
anterior a ela: a Fase O migrou o `src/` e não migrou a suíte.

**As causas, e onde cada uma está:**

| # | causa | ocorrências | estado |
|---|---|---|---|
| C-1 | `db.prepare is not a function` | 41 | em grande parte corrigida (`6760e33`) |
| C-2 | `assert.throws` sobre função async | 18 | parcialmente |
| C-3 | `int8` chegando como string | 19 | ✅ `c32a03d` |
| C-4 | `contaId precisa ser inteiro` (cascata da C-3) | 11 | ✅ junto |
| C-5 | `await` esquecido em teste | ~30 | parcialmente (`43d49ff`) |
| C-6 | testes da era do disco | 19 arquivos | **em aberto — é o grosso** |
| C-8 | `await` esquecido no `src/` | 1 | ✅ `77db029` |

**Os 19 arquivos que ainda importam API de disco** (`raizDosTenants`,
`caminhosDoTenant`, `dirDados`, `:memory:`):

```
admin  allowlist-tenant  assinantes  entrypoint-hospedado  exclusao-manual
exclusao  isolamento  manutencao  migracoes  multiassinante  npm-run  portal
provisionar  retencao-varredura  retencao  sessao-tenant  status-erro  tenant
vazamento-caminho
```

⚠️ Alguns deles testam legitimamente as funções de caminho de `core/tenant.mjs`,
que continuam existindo. A lista é ponto de partida, não sentença.

**Evidência parcial — as duas rodadas completas que deu para medir:**

| momento | tests | pass | fail |
|---|---|---|---|
| banco travado (21/08, manhã) | 684 | 356 | 328 |
| destravado, antes de qualquer conserto | 815 | 493 | 322 |
| depois dos sete commits da Fase P, do Q.0 e do Q.1 (22/08 00:30) | **814** | **628** | **186** |
| depois da conversão em massa da C-2 e da C-5 (22/08 01:20) | **831** | **716** | **115** |
| depois dos portes por arquivo (22/08 02:30) | _(não foi possível medir — ver D-6)_ | | |

⛔ **A terceira rodada não aconteceu, e o motivo não é o código.** Ver o §6, D-6,
e a medição de 02:35 logo abaixo.

**Arquivos que estavam vermelhos e fecharam `fail 0` isoladamente** (28 dos 31):

```
admin  allowlist-tenant  assinantes  assistente  auth  banco  cartao  cobranca
deploy  dominio  erro-do-cliente-http  exclusao  exclusao-manual
faixas-de-entrada  importadores  limites-texto  manutencao  multiassinante
npm-run  portal  provisionar  recorrencia  relatorios  retencao
retencao-varredura  status-erro  teto-monetario  vazamento-caminho
vazamento-erro  vazamento-infra
```

**Ainda vermelhos, com a causa já identificada:**

| arquivo | causa | onde resolve |
|---|---|---|
| `isolamento` | portado, mas a rodada não completa — o banco recusa conexão | D-6 |
| `local` | portões de documentação: `docs/schema.md` ainda descreve o SQLite v14 | **Q.9.2** |
| `desempenho` | 50.000 linhas contra banco remoto | **D-5**, decisão do dono |
| `rotacao`, `seguranca`, `pg-schema` | não rediagnosticados desde a rodada de 01:20 | Fase R |

**Q.2.2 — o portão `await-esquecido` foi ampliado** para `src/`, `tests/` e
`infra/`, com um caso por árvore. Três falsos positivos foram consertados no
portão em vez de virarem anotação:

1. **literais de texto** saem junto com os comentários — as fixtures do próprio
   portão eram acusadas, e anotá-las ensinaria a desligá-lo dentro do seu teste;
2. **linha de continuação** deixa de ser "chamada solta" — arrow com retorno
   implícito e argumento de `assert.rejects` aberto na linha de cima são as duas
   formas mais corretas que o projeto tem;
3. **espalhamento** (`...f()`) passou a ser visto — e foi ele que revelou o
   achado **B-7**, duas rotas de produção respondendo 200 quase vazias.

E o portão ganhou a leitura que faltava: **`await f().x` lê a Promise**, porque
`await` tem precedência menor que o acesso a membro (achado **B-9**, 78
ocorrências).

**Evidência final:** _(pendente — as três rodadas seguidas dependem da D-6)_

---

### Q.3 — Os medidores de `infra/`

**Estado:** ✅ `OK`
**Depende de:** Q.2.

`infra/medir-frota.mjs` **já foi reescrito** na Fase P e ainda **não foi
rodado** — o banco estava indisponível. Falta rodá-lo e colar a saída.

Os outros dois (`medir-caminhos-resposta.mjs`, `medir-erro-resposta.mjs`) não
estão quebrados por um import: eles medem vazamento do **caminho absoluto do
volume**, e o volume encolheu. Ver achado A-25 da Fase P.

**Evidência — os três, rodados em 22/08/2026:**

`node infra/medir-frota.mjs` (Q.3.1) — nada saiu `[object Promise]`, `undefined`
ou `NaN`, e ele derruba o que cria:

```
assinantes                         5
provisionar todos                  8909 ms  (1781.8 ms cada)
1a resolução (vai ao registro)     4298 ms  (859.60 ms cada)
2a resolução (cache quente)        344 ms  (68.800 ms cada)
handles no cache                   5
RSS antes → depois                 66.0 → 68.1 MB  (+2.1)
por assinante aberto               437 KB de RSS
```

⚠️ Ele morria em `DATABASE_URL não está definida`: faltava `carregarEnv()`. Os
testes carregam o ambiente em `tests/setup.mjs`; um script de `infra/` roda fora
dele.

`node infra/medir-caminhos-resposta.mjs` (Q.3.2):

```
rotas declaradas em api.mjs: 103
  GET sem parâmetro (VARRIDAS): 34
  GET com :parâmetro (VARRIDAS com id fabricado): 7
  não-GET com mutação sintética (VARRIDAS, 50 chamadas): 38 de 50
  DESLIGADAS por decisão (501, ADR-0062): POST /api/backup, POST /api/importar/inspecionar
respostas 2xx entre as varridas: 31
rotas que devolvem o CAMINHO ABSOLUTO do volume: 0
```

`node infra/medir-erro-resposta.mjs` (Q.3.2):

```
rotas que ALCANÇAM fs (denominador honesto): 12
  chamadas com o disco quebrado: 11
  das quais responderam ERRO (>=400): 3
rotas cujo corpo de ERRO carrega caminho, código de fs ou estrutura: 0
```

**Q.3.2 — qual mundo cada um continua medindo, escrito no cabeçalho de cada um:**

Numa função do Vercel não há volume, e essa metade da pergunta deixou de
existir. No caminho do **operador** ainda há disco — `DIR_IMPORTAR_PADRAO` e
`DIR_ANEXOS_PADRAO` seguem em `src/app.mjs` —, e é esse mundo que os dois
continuam medindo. O que encolheu está escrito: eram três diretórios por
assinante e são **dois** (`dirBackups` saiu do contexto preparado quando o
backup virou dump lógico), e o arquivo do banco não existe mais — banco é
schema, e schema não tem caminho.

⛔ **Achado B-8, medido aqui:** com TODOS os diretórios do volume virados
arquivo, **nenhuma das 12 rotas falha por causa de disco**. O volume saiu do
caminho de requisição.

**Fixture nova:** `infra/fixture-hospedado.mjs`. Os dois medidores montavam o
mesmo cenário em blocos copiados linha a linha; com o Postgres os dois passaram
a estar errados do mesmo jeito.

---

### Q.4 — Religar importação de extratos

**Estado:** ⬜ `PENDENTE`
**Depende de:** Q.2.

Três rotas respondem `501` de propósito (ADR-0062). Caminho escolhido: bytes em
`bytea` no próprio Postgres, mais uma rota de upload com parser de multipart
escrito à mão — porque cabe na regra de uma dependência só.

**Evidência:** _(colar o ciclo completo: upload → prévia → confirmar → desfazer)_

---

### Q.5 — Religar assistente do Telegram

**Estado:** ⬜ `PENDENTE`
**Depende de:** Q.4, Q.7.

**Evidência:** _(colar uma mensagem de teste virando pendência na caixa de entrada)_

---

### Q.6 — Configurar Stripe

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

### Q.7 — Deploy Vercel (preview)

**Estado:** ⬜ `PENDENTE`
**Depende de:** Q.2.

Vercel CLI **não está instalada** nesta máquina. `vercel.json` já está
configurado (headers de segurança, rewrite de `/api/*`).

**Evidência:** _(colar a URL do preview e as respostas das rotas de fumaça)_

---

### Q.8 — Banco de PRODUÇÃO

**Estado:** ⬜ `PENDENTE`
**Depende de:** Q.2.

⚠️ `DATABASE_URL_SESSAO` é **IPv6-only** e intermitente sob carga. Não conclua
que "não funciona" na primeira tentativa — ver achado A-17 da Fase P.

**Evidência:** _(colar o diff estrutural dev × prod dando vazio)_

---

### Q.9 — Documentação

**Estado:** ⬜ `PENDENTE`
**Depende de:** todos os anteriores.

| arquivo | problema hoje |
|---|---|
| `README.md` | descreve o modo local SQLite. Anuncia "433 de 434 testes verdes" |
| `docs/schema.md` | descreve o schema **SQLite v14** |
| `docs/decisoes.md` | **ADR-0061 não existe** — a numeração pula 0060 → 0062 |
| ADR novo | a religação de importação/assistente revoga parte do ADR-0062 |
| ADR novo | o teto de conexões da suíte (`--test-concurrency=4`, `YF_PG_POOL_MAX=1`) é decisão, não configuração acidental |

**Evidência:** _(colar os portões de documentação verdes)_

---

## 4. Diário de execução

> Uma linha por evento, **a mais recente no topo**.

| quando | passo | o que aconteceu |
|---|---|---|
| 22/08 02:45 | — | ⏹️ **Fase Q encerrada pela SAÍDA A**, com 3 de 10 passos `OK`. `PROMPT-SAAS-FASE-R.md` e `docs/ANDAMENTO-FASE-R.md` criados, carregando o diagnóstico inteiro |
| 22/08 02:43 | Q.0 | Limpeza final: 33 schemas órfãos derrubados, banco em **10 MB**, zero tenants. E o `select 1` do smoke **estourou 15 s** mesmo assim — a prova de que a D-6 não é higiene |
| 22/08 02:40 | Q.2 | ⏸️ **BLOQUEADO na D-6.** Conectar pela porta de sessão levou **49 s** (eram 531 ms às 23:43) e uma consulta a `information_schema` levou **12 s**. `isolamento.test.mjs` não termina: `authentication did not complete within 15000ms` |
| 22/08 02:30 | Q.2 | ADR-0061 escrito (Q.9.3). Tabela de suítes do README e marcador fantasma de `parcelamentos.mjs` corrigidos |
| 22/08 02:10 | Q.2 | `faixas-de-entrada`, `banco`, `deploy`, `npm-run`, `isolamento` portados. Em `faixas` o `capturar()` era síncrono — o mesmo defeito de `limites-texto` |
| 22/08 01:45 | Q.2 | ⚠️ Uma rodada interrompida por tempo deixou **6 processos node vivos** segurando conexão (A-19 outra vez). Matados pela árvore antes de qualquer outra medição. As rodadas longas passam a ir para segundo plano |
| 22/08 01:40 | Q.2 | `exclusao-manual`, `limites-texto` e `erro-do-cliente-http` verdes. Em `limites-texto` o `recusa()` era SÍNCRONO: o arquivo reprovava contra um código que recusa certo |
| 22/08 01:30 | Q.2 | `admin` (21 falhas), `portal`, `status-erro` e `cobranca` verdes. `admin` abria o registro GLOBAL, e as 21 falhas eram a mesma linha do `before` |
| 22/08 01:20 | Q.2 | Rodada 2: **831 testes, 716 passam, 115 falham** (era 186). 46 `assert.throws` sobre async viraram `rejects`; 78 `await f().x` viraram `(await f()).x` |
| 22/08 01:10 | Q.3 | ✅ `OK`. Os três medidores rodam. Nasce `infra/fixture-hospedado.mjs`; achado B-8 (nenhuma rota falha mais por disco) |
| 22/08 01:05 | Q.2 | ⛔ **B-7**: `GET /api/assistente` e `POST /api/admin/logout` ESPALHAVAM uma Promise — `{ ...promessa }` é `{}`. As duas respondiam 200 quase vazias. Corrigido, e o portão passou a ver o espalhamento |
| 22/08 00:35 | Q.2 | Portão `await-esquecido` melhorado: strings literais e linhas de CONTINUAÇÃO deixam de ser falso positivo. `src/` e `tests/` ficam LIMPOS; sobram 8 achados, todos nos dois medidores de `infra/` (Q.3) |
| 22/08 00:30 | Q.2 | Linha de base: **814 testes, 628 passam, 186 falham** em 31 arquivos (era 322 na abertura da fase). Duração 6m42s |
| 22/08 00:18 | Q.1 | ✅ `OK`. Cinco arquivos, 60 casos, `fail 0`. Zero schemas órfãos depois de todas as rodadas — o teardown novo segura |
| 22/08 | Q.1 | B-4 corrigido: `prepararBanco` RECUSA schema inexistente; `criarSeFaltar` só no resolvedor de subdomínio; `util` limpo (23 objetos derrubados); dois portões novos em `banco.test.mjs` |
| 21/08 | Q.1 | ⛔ **B-4**: schema de assinante inexistente resolve em `util` por `search_path`, e `util` estava com um schema de assinante inteiro dentro. Vazamento entre assinantes. Consertando antes de seguir |
| 21/08 | Q.1 | `exclusao` e `retencao` verdes depois do porte. Helper `resolvedorDeTeste`/`fecharResolvedor` em `tests/ajuda.mjs` |
| 21/08 23:47 | Q.0 | ✅ `OK`. Banco 119 MB → **10 MB** em 5,3 s. Ferramenta reescrita para a porta de sessão; achados B-1 e B-2 abertos |
| 21/08 23:46 | Q.0 | Órfãos: **zero**. Os 119 MB eram `pg_catalog` inchado (34 MB de `pg_attribute`, 20 de `pg_depend`, 13 de `pg_trigger`), não dado |
| 21/08 23:43 | Q.0 | Passo 0: instância **recuperou** — `conexao.test.mjs` em 430 ms no caso que toca o banco. Segue a fase |
| 21/08 | Q.0 | Passo 0 iniciado: cronometrando `tests/conexao.test.mjs` avulso para saber se a instância recuperou do estrangulamento (A-27/D-6) |
| 21/08 20:55 | — | Fase Q aberta no encerramento parcial da Fase P. Diagnóstico transcrito (§3 do prompt). Nada executado ainda |
| 21/08 20:55 | — | Banco recebido limpo: 0 tenants, 148 MB, leitura-e-escrita. Mas **estrangulado** — ver D-6, que é a decisão que destrava esta fase |

---

## 5. Achados

> Herdados da Fase P (A-1 a A-25) e transcritos aqui porque valem para a
> execução desta fase. Achados novos entram no fim, a partir de B-1.

| # | achado | onde | impacto |
|---|---|---|---|
| A-7 | A trava de somente-leitura vinha de `ALTER SYSTEM` (`postgresql.auto.conf`, linha 3), no **cluster** — não de `ALTER DATABASE`. Por isso o próprio `ALTER DATABASE` era recusado com `25006` | `pg_settings.source = configuration file` | se a trava voltar, é preciso `set … = off` **na sessão** antes do `ALTER DATABASE` |
| A-9 | A Fase O migrou `src/` para Postgres mas **não migrou a suíte** | `tests/assistente.test.mjs:73` e outros | o trabalho é porte, não ajuste |
| A-10 | Destravar o banco **não** zerou as falhas: 328 → 322, com `tests` indo de 684 para 815 | comparação das duas linhas de base | a trava fazia a suíte abortar no meio; o vermelho é outro |
| A-11 | Duas rodadas de `node --test` simultâneas contra o mesmo Postgres produzem erros **falsos** que somem em isolamento | medido em 21/08 | nunca medir a suíte com outra rodada em curso |
| A-13 | `entrada.receber` chamava `categorizar(db, …)` **sem `await`**. A promessa solta seguia consultando depois do `drop schema` do teardown, e o erro caía num teste seguinte, sem relação | `src/dominio/entrada.mjs:123` | um `await` explicava 15 das 16 falhas de `assistente.test.mjs`. Corrigido em `77db029` |
| A-14 | O portão `await-esquecido` **varre o `src/`** e ainda assim não pegou o A-13: promessa guardada em variável e usada depois é ponto cego declarado dele | cabeçalho de `tests/await-esquecido.test.mjs` | vale considerar uma quinta forma |
| A-15 | A suíte em paralelo **esgota o Postgres de dev**: um processo por arquivo × pool de 3 = 24 conexões contra `max_connections = 60`. A suíte trava sem erro | medido em 21/08 | corrigido com `--test-concurrency=4` e `YF_PG_POOL_MAX=1` (`a1cc2f1`) |
| A-16 | `tests/desempenho.test.mjs` insere 50.000 linhas, uma a uma. Contra Supabase são 50.000 idas de rede e dezenas de MB | leitura do arquivo | ver **D-5** |
| A-17 | `DATABASE_URL_SESSAO` (5432) é **IPv6-only** e recusa conexão enquanto o banco está sob carga — `ECONNRESET` antes do TLS, depois `timeout expired`. Volta sozinha | medido várias vezes em 21/08 | **o Q.8 depende dela** |
| A-18 | `npm run banco:limpar-testes` não termina pelo pooler: `statement timeout` | medido com 61 schemas órfãos | é o Q.0.3 |
| A-19 | Matar `npm test` **não mata os filhos**: 12 processos ficaram vivos segurando conexão, e enquanto ficaram o Postgres recusou conexão de todo mundo — inclusive da API do próprio Supabase | `Get-Process node` | interromper a suíte é matar a árvore |
| A-20 | `migrarTenants` varre **todos** os schemas `tenant_*`, sem filtro | `src/manutencao.mjs:86` | é o Q.1 |
| A-21 | `tests/manutencao.test.mjs` provisiona três assinantes reais e **não os derruba** | `after()` do arquivo | fonte de inchaço invisível à limpeza por marca |
| A-22 | O portão `await-esquecido` só varre `src/`. Apontado para `tests/`, acusa 66 suspeitas — e as 22 de `relatorios.test.mjs` eram **reais**: o cenário não gravava nada | rodada avulsa do portão | é o Q.2.2 |
| A-23 | **O bloqueio estrutural.** As ferramentas de frota descobrem o mundo sozinhas; cinco arquivos de teste não têm como ficar verdes sem injeção | `src/manutencao.mjs` | é o Q.1 |
| A-24 | `tests/retencao-varredura.test.mjs` provisiona no registro real e procura no temporário | `montar()`, linhas 57-66 | sintoma do A-23 |
| A-25 | Dos três medidores de `infra/`, só o `medir-frota` continua medindo o que media | cabeçalhos dos dois outros | é o Q.3.2 |
| A-27 | **O Postgres de dev está estrangulado.** Depois de um dia de rodadas, o MESMO teste que levava 2-3 s passou a levar **76 a 220 segundos**. Não é o código: é a instância grátis do Supabase com o crédito de burst de CPU/IO esgotado — o catálogo tem só 1311 objetos e o banco 158 MB, então não é inchaço | rodada de 21/08 20:40-20:50 | **medir a suíte estava impossível ao fim da Fase P.** O Q.0 começa conferindo se a instância recuperou. Ver **D-6** |
| B-1 | A lista de catálogos do `vacuum full` da ferramenta de limpeza estava **incompleta**: faltavam `pg_trigger`, `pg_shdepend`, `pg_proc`, `pg_rewrite` e `pg_statistic`. Com ZERO schemas de tenant, `pg_trigger` sozinho segurava **13 MB** e `pg_shdepend` **3 MB** | medido em 21/08 23:46 | é a explicação do "limpei tudo e o banco continua grande" que abriu o Q.0. Corrigido |
| B-2 | **Os 119 MB com zero assinantes eram 100% tupla morta de `pg_catalog`** — nenhum dado de cliente, nenhum schema órfão. `pg_attribute` 34 MB, `pg_depend` 20 MB, `pg_class` 16 MB, `pg_constraint` 16 MB, `pg_trigger` 13 MB, contra 682 linhas vivas em `pg_class` | `pg_total_relation_size` por schema e por relação | o inchaço do plano grátis não vem do produto: vem da suíte criar e derrubar schema. A restrição 13 (limpar ao fim de toda sessão) é o que impede a cota de estourar |
| B-3 | **Toda consulta a `information_schema` lia 181 MB de catálogo morto.** É uma explicação alternativa e mais barata para o A-27 (o "estrangulamento"): não crédito de burst esgotado, e sim varredura de catálogo inchado — a suíte consulta `information_schema` o tempo todo. ⚠️ Não está PROVADO: a instância já estava rápida antes do vacuum nesta sessão | correlação entre o A-27 e a medição do B-2 | pesa na **D-6**: se for isto, a opção (b) — pagar plano — pode ser desnecessária, e a disciplina de limpeza resolve |
| B-11 | ⛔ **A instância voltou a estrangular, e desta vez NÃO é inchaço de catálogo.** Medido às 02:35: conectar pela porta de SESSÃO levou **49 s** (eram 531 ms às 23:43), e `select count(*) from information_schema.columns` levou **12 s**. O catálogo tem 3352 objetos e o banco 41 MB — um décimo do que tinha quando o B-3 foi levantado | medição direta, com o relógio | **derruba a hipótese B-3**: com catálogo pequeno e banco pequeno, o que sobra é o crédito de burst do plano grátis, exatamente como o A-27 dizia. É a **D-6**, e ela deixou de ser adiável |
| B-10 | `nohup npm test &` dentro da ferramenta de shell DESTACA a suíte: o shell que a lançou termina, o harness reporta "concluído", e a suíte continua rodando invisível segurando conexão. Ela ficou 17 minutos assim, e todo teste rodado nesse intervalo falhava com `ECHECKOUTTIMEOUT` | medido duas vezes em 22/08 | é o A-19 por uma porta nova. Rodada longa vai com `run_in_background` da própria ferramenta, que o harness rastreia — nunca com `nohup &` |
| B-9 | **`await f().x` lê a Promise, não o valor.** `await` tem precedência menor que o acesso a membro: `await listar(db).length` avalia `.length` sobre a Promise (`undefined`) e só então aguarda o `undefined`. 78 ocorrências na suíte | portão `await-esquecido`, depois de conferir "membro do resultado" ANTES de "já tem await" | o portão pulava a suspeita inteira ao ver `await`, então essa forma passou por ele desde que ele existe. É a metade invisível da causa C-5 |
| B-8 | Com **todos** os diretórios do volume virados arquivo, **nenhuma** das 12 rotas que a análise estática diz alcançarem `fs` falha por causa de disco. As 3 que respondem erro respondem por outra razão (entitlement, corpo inválido, id inexistente) | `infra/medir-erro-resposta.mjs`, 22/08 | o volume saiu do caminho de REQUISIÇÃO — ele só existe para o operador. `tests/vazamento-erro.test.mjs` teve de trocar o mecanismo: o erro de operador com caminho absoluto passa a vir de `ErroDeMigracao`, pelo resolvedor |
| B-7 | ⛔ **`GET /api/assistente` respondia 200 com um campo só.** `{ ...assistente.estado(db) }` sem `await`: espalhar uma Promise dá `{}`. Idem `POST /api/admin/logout`. E a consulta solta ia estourar depois, longe, como `relation … does not exist` | portão `await-esquecido` com a leitura de espalhamento | o portão descartava o receptor com `[\w$#.]+$`, que engolia os três pontos junto. Duas rotas de produção respondiam quase vazio há uma fase inteira |
| B-6 | **`restaurarTenant` não restaurava nada**, e o comentário explicava por que funcionava. Ele dizia *"`delete` respeita o trigger"* — mas `audit_log` tem `before delete FOR EACH ROW`, e o `delete` levanta `audit_log e append-only` na primeira linha. Bastava UMA conta criada (que já escreve auditoria) para a restauração abortar | `tests/manutencao.test.mjs`, caso `RESTAURAR` | corrigido: `audit_log` fica FORA da restauração — as linhas vivas ficam e as do dump são descartadas. É a decisão certa por si: se "restaurar" apagasse auditoria, seria o caminho silencioso para zerar o rastro de adulteração |
| B-5 | `prepararTenant` **ignorava** o `dirMigrations` de quem chamava: o literal vinha DEPOIS do espalhamento. `migrarTenants({ dirMigrations })` documenta o parâmetro, o põe no relatório e nunca o usava | medido com uma migration de teste que jamais era aplicada | a frota migrava sempre pelo diretório embutido, e o relatório afirmava outra coisa. Corrigido |
| B-4 | ⛔ **VAZAMENTO ENTRE ASSINANTES.** `abrir(schema)` monta `search_path = '<schema>, util, extensions'`. Quando o schema do assinante **não existe**, o Postgres o ignora em silêncio e resolve tudo em `util` — e `util` tinha um schema de assinante INTEIRO materializado dentro (20 tabelas, 4 views, `_migrations` na versão 2, 62 categorias). Todo assinante sem schema lia e escrevia AS MESMAS tabelas | `prepararTenant('teste-…')` num slug inexistente devolveu `versaoSchema: 2`, `aplicadas: 0`, `schemaExiste: false`, e `select count(*) from categorias` respondeu 62 | é o colapso exato que o ADR-0041 e a restrição 3 existem para impedir. E **nada em `src/` cria o schema na primeira requisição**, apesar de dois comentários (`http/api.mjs:1105`, `http/tenants.mjs`) afirmarem que sim: quem cria é só `provisionarAssinante`. Um assinante nascido pelo webhook do Stripe cairia nesse estado |
| A-26 | Um `drop schema … cascade` de UM schema de assinante chega a levar **mais de 180 s** no projeto de dev. Derrubar 61 schemas levou mais de 25 minutos | medido em 21/08 | a limpeza não é "rodar um comando no fim": é lenta o bastante para precisar de plano, e piora com o acúmulo. Torna o Q.0 urgente, não higiênico |

---

## 6. Decisões pendentes do dono

> ⛔ Um agente **não decide** nada desta lista. Pare e pergunte.

### D-1 — Stripe: configurar em LIVE, sem sandbox disponível

O conector desta máquina só tem contexto **live** (`acct_1U5DPo2MxD6YAe57`).
Mas `docs/promocao-live.md §1` manda, com razão, "tudo do repositório verde em
**test mode** antes de tocar em live".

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

### D-6 — A instância de desenvolvimento aguenta a suíte?

Medido em 21/08 (achado A-27): depois de um dia de rodadas, o mesmo teste que
levava 2-3 s passou a levar 76 a 220 segundos. Não é inchaço de catálogo (1311
objetos, 158 MB) — é o crédito de burst da instância grátis esgotado.

A suíte cria e derruba dezenas de schemas por rodada, e cada `drop schema
cascade` chegou a levar mais de 3 minutos. Enquanto isso durar, **a Fase Q não
tem como medir nada**.

| opção | custo |
|---|---|
| **a)** esperar a instância recuperar entre rodadas | grátis, e transforma cada medição num evento de horas |
| **b)** subir o projeto de dev para um plano pago | dinheiro mensal, e resolve de fato |
| **c)** rodar a suíte contra um Postgres local (Docker) e deixar o Supabase só para o que exige nuvem | grátis, mas o Docker já falhou em subir headless nesta máquina (Fase N, P1) |

### ⛔ MEDIÇÃO NOVA — 22/08/2026, e ela muda a conta

A sessão da Fase Q começou com a instância **saudável**: `conexao.test.mjs`
inteiro em 578 ms, e o caso que toca o banco em 430 ms. Depois de cerca de três
horas de porte e de rodadas, às 02:35:

```
conectar pela porta de SESSÃO (5432)                 : 49.455 ms
select count(*) from information_schema.columns      : 12.204 ms
tenants órfãos                                       : 33
objetos no catálogo                                  : 3.352
tamanho do banco                                     : 41 MB
```

⛔ **Isto derruba a hipótese mais barata.** O achado B-3 levantou a suspeita de
que o "estrangulamento" fosse catálogo inchado — o que a disciplina de limpeza
resolveria de graça. Não é: o catálogo tem 3.352 objetos e o banco 41 MB, contra
os 682 objetos e 119 MB do começo da noite. **O banco está pequeno e mesmo assim
lento.** O que sobra é o que o A-27 já dizia: o crédito de burst de CPU/IO da
instância grátis, esgotado por um dia de trabalho.

⚠️ E o custo prático está medido: `npm run banco:limpar-testes` levou **9m30s**
só no `vacuum full`, e `tests/isolamento.test.mjs` — 6 casos — não termina em 4
minutos, morrendo em `authentication did not complete within 15000ms`.

### ⛔ A PROVA FINAL — 22/08/2026 02:43, com o banco LIMPO

Depois da limpeza (33 schemas órfãos derrubados, `vacuum full`, banco em **10
MB**, **zero** tenants), o teste mais barato da suíte:

```
✖ smoke — conecta no Postgres de desenvolvimento, roda select 1, fecha (15172.0518ms)
ℹ tests 4
ℹ pass 3
ℹ fail 1
```

⛔ **Um `select 1` estourou o teto de 15 s do pooler.** Às 23:43 do mesmo dia,
esse caso levava **430 ms**.

Banco vazio, catálogo limpo, zero schema órfão — e mesmo assim inutilizável. Não
há nada que a disciplina de limpeza possa fazer por isto: o que acabou é o
crédito de CPU/IO da instância grátis, e ele volta com o TEMPO, não com o
cuidado.

**Estado:** ⬜ aguardando o dono. ⚠️ Esta é a decisão que destrava a Fase Q, e ela
**deixou de ser adiável**: o Q.2 exige TRÊS rodadas seguidas da suíte inteira, e
uma rodada leva 7 minutos com a instância descansada. Nenhuma das opções abaixo
é escolha de agente.

### D-5 — O portão de desempenho, com 50.000 linhas, contra banco remoto

`tests/desempenho.test.mjs` cria 50.000 lançamentos. Em SQLite local era um
arquivo temporário e alguns segundos. Contra o Supabase de dev são 50.000 idas de
rede e dezenas de MB no mesmo banco cuja cota estourada abriu a Fase P.

| opção | custo |
|---|---|
| **a)** inserção em lote (`unnest`) e manter os 50.000 | mede o que se queria medir; ainda escreve dezenas de MB por rodada |
| **b)** baixar N para ~5.000 e ajustar os limites | barato e seguro, mas deixa de medir a ordem de grandeza |
| **c)** tirar o portão da suíte comum e rodá-lo sob demanda | suíte leve, portão que ninguém roda |

**Estado:** ⬜ aguardando o dono.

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
12. **Interromper a suíte é matar a ÁRVORE, não o `npm`** (A-19).
13. **Toda sessão de testes termina com a limpeza de schemas** (A-18).
