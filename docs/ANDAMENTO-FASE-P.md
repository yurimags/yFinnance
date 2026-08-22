# ANDAMENTO — Fase P

> ## ⛔ ESTE ARQUIVO É O ESTADO DA EXECUÇÃO. ATUALIZE-O EM TEMPO REAL.
>
> **Não é um relatório escrito no fim.** É o estado vivo da Fase P, e a regra é
> uma só:
>
> **Toda vez que um passo muda de estado, este arquivo muda junto — na mesma
> resposta, antes de começar o passo seguinte.**
>
> Isso vale para os quatro eventos:
>
> | evento | o que atualizar |
> |---|---|
> | comecei um passo | status → `EM ANDAMENTO`, carimbar hora de início |
> | terminei um passo | status → `OK`, colar a **evidência** (saída real do comando) |
> | um passo falhou | status → `FALHOU`, colar o erro **literal**, e abrir linha no §5 |
> | descobri algo novo | linha no §5 (achados) ou §6 (decisões pendentes) |
>
> ⚠️ **Evidência não é descrição.** "os testes passaram" não é evidência; o
> bloco com `ℹ pass 684 / ℹ fail 0` é. Um passo sem saída colada continua
> `EM ANDAMENTO`, mesmo que você ache que terminou.
>
> ⚠️ **Nunca marque `OK` por antecipação.** O estado descreve o que já foi
> medido, nunca o que vai dar certo.

**Fase:** P — deixar o ambiente de DEV pronto e funcional
**Aberta em:** 21/08/2026
**Commit base:** `1aaea13`
**Última atualização deste arquivo:** 21/08/2026 — abertura, nada executado

---

## 1. A régua: o que é "pronto"

Definido pelo dono, e não negociável dentro desta fase:

| escopo | o que conta como pronto |
|---|---|
| **DEV** | ambiente **totalmente pronto e funcional** — suíte 100% verde, app subindo, rotas respondendo |
| **PRODUÇÃO** | **apenas** o banco de produção criado, espelhando a **estrutura** do de dev. Nada mais |
| **Deploy** | **somente Vercel**. Nenhuma outra plataforma nesta fase |
| **Stripe** | configurado por inteiro (produto, preço, link, webhook). **Nenhuma cobrança executada** |

⛔ **Fora de escopo nesta fase:** promover para produção, apontar DNS, vender para
cliente real, cobrar de alguém. O banco de produção nasce **vazio e estrutural**.

---

## 2. Placar

| # | Passo | Estado | Evidência |
|---|---|---|---|
| **P.0** | Destravar o Postgres de dev (somente-leitura) | ✅ `OK` | §3 P.0 |
| **P.1** | Suíte de testes 100% verde contra Postgres | 🟡 `EM ANDAMENTO` | §3 P.1 — 6 causas atacadas, 6 commits; **não fechou** |
| **P.2** | Consertar os 3 scripts de `infra/` que importam módulo morto | 🟡 `EM ANDAMENTO` | 1 de 3 reescrito e **não rodado** — banco indisponível |
| **P.3** | Religar importação de extratos (upload + `bytea`) | ⬜ `PENDENTE` | — |
| **P.4** | Religar assistente do Telegram (polling → webhook) | ⬜ `PENDENTE` | — |
| **P.5** | Configurar Stripe (produto, preço, Payment Link, webhook) | ⬜ `PENDENTE` | — |
| **P.6** | Deploy Vercel — preview funcional ponta a ponta | ⬜ `PENDENTE` | — |
| **P.7** | Banco de PRODUÇÃO criado, espelhando a estrutura do dev | ⬜ `PENDENTE` | — |
| **P.8** | Documentação: README, `schema.md`, ADR-0061, ADR da religação | ⬜ `PENDENTE` | — |

**Legenda:** ⬜ `PENDENTE` · 🟡 `EM ANDAMENTO` · ✅ `OK` · 🔴 `FALHOU` · ⏸️ `BLOQUEADO`

**Progresso:** 1 de 9 passos em `OK` (o P.0).

> ### ⛔ Esta tabela decide como a fase termina
>
> Ao parar — por ter acabado ou por ter esbarrado em algo — olhe esta tabela e
> tome **uma das duas saídas** do `§5` do `PROMPT-SAAS-FASE-P.md`:
>
> | o que a tabela mostra | saída |
> |---|---|
> | **qualquer** item fora de `OK`, ou decisão aberta no §6 | **A** — gerar a `PROMPT-SAAS-FASE-Q.md` e o `docs/ANDAMENTO-FASE-Q.md`, carregando o que sobrou e **todo o diagnóstico já medido** |
> | os 9 em `OK`, **cada um com evidência colada no §3** | **B** — imprimir o banner `TERMINAMO YUYUZAO` |
>
> ⚠️ **`OK` sem evidência no §3 não é `OK`.** Nesse caso a saída é a **A**.
> Oito de nove não é "praticamente pronto": é a saída **A**.
>
> ⛔ **Nunca encerre sem tomar uma das duas.** Na dúvida entre A e B, **é A**.

---

## 3. Detalhe por passo

### P.0 — Destravar o Postgres de dev

**Estado:** ✅ `OK` (21/08/2026)
**Bloqueia:** P.1, P.2, P.3, P.4, P.6, P.7 — ou seja, quase tudo.

**Diagnóstico já feito (21/08/2026, não repetir):**

```
default_transaction_read_only : on      ← a trava
transaction_read_only         : on
pg_is_in_recovery()           : false   ← NÃO é réplica; é flag de projeto
tamanho do banco              : 30 MB   ← espaço já foi liberado
schemas de teste órfãos       : 0       ← limpeza já funcionou
```

**Leitura:** a limpeza do commit `1aaea13` funcionou — o espaço voltou. Mas o
Supabase põe o projeto em somente-leitura ao estourar a cota e **não desarma
sozinho** quando o espaço volta. A trava é um flag no banco, e sai por comando.

**Evidência (medida em 21/08/2026):**

Primeira tentativa — o `ALTER DATABASE` do roteiro **falhou**, porque a própria
sessão já nasce somente-leitura:

```
ERRO: 25006 cannot execute ALTER DATABASE in a read-only transaction
```

Origem da trava, localizada:

```
name    : default_transaction_read_only
setting : on
source  : configuration file
file    : /data/pgdata/postgresql.auto.conf  (linha 3)
```

Ou seja: é `ALTER SYSTEM` do Supabase no cluster inteiro, não um `ALTER DATABASE`.
A saída é desarmar **primeiro na sessão** (o GUC é `USERSET`) e só então gravar o
override no banco:

```
OK  : set default_transaction_read_only = off
OK  : alter database postgres set default_transaction_read_only = 'off'
--- conexão NOVA (sessão, 5432) ---
OK  : show default_transaction_read_only -> off
OK  : create schema teste_fumaca_p0
OK  : drop schema teste_fumaca_p0
--- POOLER (DATABASE_URL, 6543) ---
OK  : show default_transaction_read_only -> off
OK  : create/drop schema pelo pooler
```

Escrita provada nas **duas** conexões (sessão e pooler). Nada commitado — o passo
muda estado de banco, não do repo.

---

### P.1 — Suíte 100% verde

**Estado:** 🟡 `EM ANDAMENTO` (início: 21/08/2026)
**Depende de:** P.0

**Linha de base medida em 21/08/2026 (com o banco travado):**

```
ℹ tests 684
ℹ pass 356
ℹ fail 328
ℹ duration_ms 299847
```

Amostra do erro dominante, colhida em `tests/banco.test.mjs`:

```
error: cannot execute CREATE SCHEMA in a read-only transaction
code: '25006'
routine: 'PreventCommandIfReadOnly'
```

⚠️ **Não presuma que P.0 zera as 328.** A hipótese é que a maioria seja cascata
da trava, mas **isso é hipótese, não medição**. A primeira coisa depois do P.0 é
rodar a suíte inteira de novo e registrar a **nova** linha de base aqui.

⚠️ **`tests/webhook.test.mjs` levou 212 segundos** numa rodada e 34 s noutra.
Isso é tempo de *timeout de conexão*, não de asserção falhando. Trate como
sintoma próprio, mesmo que o teste passe a verde.

**Linha de base pós-P.0 (21/08/2026, medida logo após destravar):**

```
ℹ tests 815
ℹ suites 0
ℹ pass 493
ℹ fail 322
ℹ duration_ms 258769.8436
```

⚠️ **A contagem subiu de 684 para 815.** Isso confirma a suspeita registrada na
abertura: com o banco travado a suíte **abortava no meio**, e 131 testes nunca
chegavam a ser contados. O `fail` praticamente não se moveu (328 → 322), o que
**derruba a hipótese** de que a trava explicava as falhas em massa. Ela escondia
outra coisa.

**Triagem por causa (contagem sobre a seção `failing tests`):**

| # | causa | ocorrências | o que é |
|---|---|---|---|
| C-1 | `db.prepare is not a function` | 41 | arquivos de **teste** ainda na API do SQLite (`db.prepare(...).get()`, `?` como placeholder). A Fase O migrou o `src/`, não a suíte |
| C-2 | `AssertionError: Missing expected exception` | 18 | `assert.throws()` sobre função **async** — nunca lança; o certo é `await assert.rejects()` |
| C-3 | `Expected values to be strictly equal` (`'-14590' !== -14590`) | 19 | `bigint`/`int8` do Postgres chega como **string** ao JS |
| C-4 | `TypeError: contaId precisa ser inteiro` | 11 | cascata do C-3 |
| C-5 | `.find/.filter/.length is not a function` sobre `listar(...)` | ~8 | `await` esquecido em função que virou async |
| C-6 | `The "path" argument must be of type string` | 5 | testes da era do disco (`dirDados`), sem equivalente em Postgres |
| C-7 | `relation "…" does not exist` | 10 | **ruído de medição**, não defeito — apareceu só quando duas rodadas de `node --test` disputaram o mesmo banco. Em isolamento o mesmo teste falha com `db.prepare is not a function` |
**Evidência do que foi feito (21/08/2026) — o passo NÃO fechou:**

Sete commits, um por causa, na ordem em que foram medidas:

```
c32a03d fix(banco): o int8 do Postgres chegava como string, e o dinheiro somava concatenando
77db029 fix(entrada): faltava um await em categorizar, e o estrago aparecia noutro teste
e416a1c docs(backup): o comentário afirmava que bigint sempre chega como string
a1cc2f1 fix(testes): a suíte em paralelo estourava o teto de conexões e travava inteira
6760e33 test(p1): a suíte ainda falava SQLite — 82 chamadas e quatro portões de catálogo
43d49ff test(relatorios): 22 promessas usadas como valor no cenário — os números eram fictícios
5b17e54 fix(infra): o medidor de frota media descritores, que o Postgres não tem mais
```

Medições parciais, com evidência:

```
tests/money.test.mjs + tests/conexao.test.mjs   → ℹ tests 24  ℹ pass 24  ℹ fail 0
tests/assistente.test.mjs, antes do 77db029     → ℹ tests 32  ℹ pass 16  ℹ fail 16
tests/assistente.test.mjs, depois do 77db029    → ℹ tests 32  ℹ pass 28  ℹ fail 4
```

⛔ **Não há medição da suíte inteira depois dos sete commits.** A rodada que a
mediria travou por esgotamento de conexão (A-15), e a limpeza do estrago (A-19,
A-18) consumiu o resto da sessão. A primeira coisa do Q.2 é essa medição.

**O que sobrou, nomeado:** 19 arquivos de teste ainda importam API da era do
disco, e cinco deles não têm como ficar verdes sem a injeção do A-23.

---

### P.2 — Scripts de `infra/` quebrados

**Estado:** 🟡 `EM ANDAMENTO` (início: 21/08/2026)

Três arquivos importam `../src/core/db.mjs`, que **não existe mais** — a
migração o renomeou para `src/core/banco.mjs` e trocou a API para async:

- `infra/medir-caminhos-resposta.mjs:52`
- `infra/medir-erro-resposta.mjs:50`
- `infra/medir-frota.mjs:29`

Erro atual: `ERR_MODULE_NOT_FOUND`.

**Evidência parcial (21/08/2026) — o passo NÃO fechou:**

`infra/medir-frota.mjs` foi **reescrito** (`5b17e54`) e **não foi rodado**: o
banco de dev ficou indisponível antes disso.

⛔ E o diagnóstico do roteiro estava incompleto: não era troca de import.
`provisionarAssinante`, `abrirRegistro` e `criarResolvedor` **perderam o
parâmetro `dir`** — o assinante deixou de ser um diretório e virou um schema
(achado A-12).

Os outros dois medem um mundo que encolheu (achado A-25) e não foram tocados.

---

### P.3 — Religar importação de extratos

**Estado:** ⬜ `PENDENTE`
**Depende de:** P.1

Hoje três rotas respondem `501` de propósito (ADR-0062), por dependerem de disco
do servidor que a hospedagem serverless não tem:

- `GET  /api/importar/arquivos`
- `POST /api/importar/inspecionar`
- `POST /api/importar/previa`

Continuam de pé, sem tocar disco: `lotes`, `perfis`, `desfazer`, `confirmar`.

**Caminho escolhido:** os bytes passam a morar em `bytea` no próprio Postgres, e
nasce uma rota de **upload** — que não existe em lugar nenhum do app hoje (não há
multipart). Escolhido porque cabe na regra de **uma dependência só** (`pg`);
Blob/Storage externo exigiria revogá-la com ADR.

**Evidência:** _(colar o ciclo completo: upload → prévia → confirmar → desfazer)_

---

### P.4 — Religar assistente do Telegram

**Estado:** ⬜ `PENDENTE`
**Depende de:** P.3 (compartilha o armazenamento de anexos), P.6 (webhook precisa de URL pública)

Hoje desligado pelo mesmo ADR-0062: fazia *long polling* (`while` + `getUpdates`)
e gravava anexos com `fs.mkdirSync`. Nenhum dos dois sobrevive em função
serverless.

**Caminho:** polling vira **webhook** (o Telegram chama a URL pública da Vercel),
e o anexo vai para o mesmo `bytea` do P.3.

**Evidência:** _(colar uma mensagem de teste entrando e virando pendência na caixa de entrada)_

---

### P.5 — Configurar Stripe

**Estado:** ⬜ `PENDENTE`

**Medido em 21/08/2026:**

```
contas disponíveis : acct_1U5DPo2MxD6YAe57  ("yTech")  livemode: true
produtos           : 0
preços             : 0
webhook endpoints  : 0
```

⚠️ **A conexão funciona, mas nada está configurado.** "Stripe pronto" hoje
significa credencial válida, não produto vendável.

⛔ **Só existe contexto LIVE neste conector — não há sandbox.** Ver decisão
pendente **D-1** no §6 antes de escrever qualquer coisa na conta.

**A configurar:** produto, preço recorrente, Payment Link em modo assinatura,
endpoint de webhook com segredo próprio, e as três variáveis
(`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`).

⛔ **Nenhuma cobrança.** Criar produto e preço não cobra ninguém; abrir o
Payment Link e pagar, sim. O passo termina no link criado, nunca no link usado.

**Evidência:** _(colar os ids criados: `prod_…`, `price_…`, `plink_…`, `we_…`)_

---

### P.6 — Deploy Vercel (preview)

**Estado:** ⬜ `PENDENTE`
**Depende de:** P.1

Vercel CLI **não está instalada** nesta máquina — é o primeiro sub-passo.
`vercel.json` já está configurado (headers de segurança, rewrite de `/api/*`).

Variáveis que o app lê e que precisam existir no ambiente da Vercel:
`DATABASE_URL`, `DATABASE_URL_SESSAO`, `STRIPE_SECRET_KEY`,
`STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`, `YF_DOMINIO_ASSINANTES`, `YF_HOSTS`,
`YF_SEGREDO_PROVISIONAMENTO`, `ADMIN_EMAIL`, `ADMIN_SENHA_HASH`.

⛔ **Preview apenas.** `--prod` está fora do escopo desta fase.

**Evidência:** _(colar a URL do preview e as respostas das rotas de fumaça)_

---

### P.7 — Banco de PRODUÇÃO

**Estado:** ⬜ `PENDENTE`
**Depende de:** P.1 (as migrations precisam estar provadas em dev)

Escopo estrito, definido pelo dono: **criar o projeto e aplicar a estrutura.**
Espelha o dev, e nasce **vazio** — nenhum dado, nenhum assinante.

As quatro migrations que definem a estrutura:

```
src/migrations-pg/bootstrap/001-extensoes-e-util.sql
src/migrations-pg/registro/001-inicial.sql
src/migrations-pg/tenant/001-inicial.sql
src/migrations-pg/tenant/002-semear.sql
```

**Evidência:** _(colar o diff estrutural dev × prod dando vazio)_

---

### P.8 — Documentação

**Estado:** ⬜ `PENDENTE`
**Depende de:** todos os anteriores (documenta o que ficou de pé)

| arquivo | problema hoje |
|---|---|
| `README.md` | descreve o modo local SQLite, que morreu na Fase O. Anuncia "433 de 434 testes verdes" — número de outra era. Vende importação e assistente como se funcionassem |
| `docs/schema.md` | descreve o schema **SQLite v14**, não o Postgres atual |
| `docs/decisoes.md` | **ADR-0061 não existe** — a numeração pula de 0060 para 0062 |
| ADR novo | a religação de importação/assistente revoga parte do ADR-0062 e precisa de registro próprio |

**Evidência:** _(colar os portões de documentação verdes)_

---

## 4. Diário de execução

> Uma linha por evento, **a mais recente no topo**. Hora, passo, o que aconteceu.
> É aqui que se lê a história; o §2 só mostra o retrato de agora.

| quando | passo | o que aconteceu |
|---|---|---|
| 21/08 20:55 | — | **FASE P ENCERRADA PARCIALMENTE — 1 de 9 passos `OK`.** Continuação em `PROMPT-SAAS-FASE-Q.md` e `docs/ANDAMENTO-FASE-Q.md` |
| 21/08 20:55 | — | 🧹 Banco deixado limpo: **0 schemas de tenant**, 148 MB, `default_transaction_read_only = off` |
| 21/08 20:50 | P.1 | 🔴 A medição final da suíte foi **abortada**: o mesmo teste que levava 2-3 s passou a levar 76-220 s. Instância grátis estrangulada (A-27). Abre **D-6** na Fase Q |
| 21/08 20:40 | P.1 | 🧹 61 schemas órfãos derrubados pela porta de sessão. Levou 25 min; um `drop schema` estourou 180 s (A-26) |
| 21/08 — | P.1 | ✅ `tests/relatorios.test.mjs` (`43d49ff`): 22 promessas usadas como valor. O cenário de janeiro não gravava nada — os relatórios eram conferidos contra banco vazio |
| 21/08 — | P.1 | 🔎 Método que achou isso: rodar o **próprio portão** `await-esquecido` sobre `tests/` e `infra/`, coisa que ele hoje não faz. Achou 66 suspeitas; 22 eram reais em `relatorios` |
| 21/08 — | P.1 | 🔴 **O Postgres de dev ficou inacessível.** Nem o pooler, nem a porta de sessão, nem a própria API do Supabase conseguem conectar. Causa: 12 processos `node --test` órfãos da suíte travada segurando conexões. Processos mortos; esperando o servidor liberar as vagas |
| 21/08 — | P.2 | 🟡 `infra/medir-frota.mjs` reescrito: a contagem de DESCRITORES saiu (mede o nada em Postgres), o N padrão caiu de 50 para 5, e o script passou a derrubar o que cria |
| 21/08 — | P.1 | 🔎 Achado A-17: `DATABASE_URL_SESSAO` (5432) parou de aceitar conexão depois da suíte travada — só o pooler responde. Reconferir antes do P.7, que depende dela |
| 21/08 — | P.1 | 🧹 61 schemas de teste órfãos encontrados. `npm run banco:limpar-testes` falha com `statement timeout` pelo pooler; derrubados um a um por script |
| 21/08 — | P.1 | ✅ `tests/backup.test.mjs` reescrito: o backup virou dump lógico SQL, e a restauração agora é schema novo + DDL + dump, que é a sequência real |
| 21/08 — | P.1 | 🔎 Achado A-16: `tests/desempenho.test.mjs` insere 50.000 linhas — contra Supabase remoto isso é a receita do incidente que abriu esta fase. Abre **D-5** |
| 21/08 — | P.1 | ✅ `tests/migracoes.test.mjs` reescrito inteiro para Postgres (schema temporário, `information_schema`, resguardo injetado) |
| 21/08 — | P.1 | 🔴 A suíte inteira **travou** por esgotar as conexões do Supabase. Corrigido: `--test-concurrency=4` e um pool por processo de teste |
| 21/08 — | P.1 | 🟡 C-1/C-2 em curso: 82 chamadas `db.prepare(...).get/all/run(...)` convertidas para `um/todos/executar` com `$n`, em 18 arquivos de teste. Medindo |
| 21/08 — | P.1 | 🔎 `tests/isolamento.test.mjs` reescrito: a varredura anti-vazamento lia `sqlite_master`; agora lê `information_schema` limitado a `current_schema()` |
| 21/08 — | P.1 | ⏸️ `tests/migracoes.test.mjs` **revertido**: usa `abrir(':memory:')` e `sqlite_master` do começo ao fim — é reescrita, não conversão |
| 21/08 — | P.1 | ✅ **C-8 corrigida** (`77db029`): `await` faltando em `src/dominio/entrada.mjs`. `assistente.test.mjs` foi de 16 falhas para 4 |
| 21/08 — | P.1 | 🔎 Achado A-13: o erro `relation "…" does not exist` **não era** disputa entre rodadas — era promessa solta rodando depois do teardown |
| 21/08 — | P.1 | ✅ **C-3/C-4 corrigidas** (`c32a03d`): parser de `int8` em `src/core/conexao.mjs`. `money` e `conexao` verdes (24/24) |
| 21/08 — | P.1 | Triagem por causa fechada: 7 classes, a maior (41) é **arquivo de teste ainda em SQLite** |
| 21/08 — | P.1 | Nova linha de base pós-P.0: `815 tests / 493 pass / 322 fail`. A trava **não** era a causa das falhas em massa |
| 21/08 — | P.1+P.2 | Iniciados em paralelo: nova linha de base da suíte rodando; medidores de `infra/` sendo consertados |
| 21/08 — | P.0 | ✅ Destravado. O `ALTER DATABASE` do roteiro falhava com 25006; foi preciso `set default_transaction_read_only=off` na sessão antes. Escrita provada por sessão **e** pooler |
| 21/08 — | P.0 | Iniciado: desarmar `default_transaction_read_only` pela conexão de sessão |
| 21/08 18:xx | — | Fase P aberta. Diagnóstico inicial registrado. Nada executado ainda |

---

## 5. Achados

> Coisas descobertas durante a execução que ninguém sabia antes. Uma linha cada,
> com onde foi visto.

| # | achado | onde | impacto |
|---|---|---|---|
| A-1 | O Postgres de dev continua somente-leitura mesmo com o espaço liberado — a trava do Supabase não sai sozinha | medido via `show default_transaction_read_only` | causa raiz das 328 falhas |
| A-2 | A conta Stripe está **vazia**: 0 produtos, 0 preços, 0 webhooks | `GET /v1/products`, `GET /v1/webhook_endpoints` | "Stripe pronto" era a credencial, não a configuração |
| A-3 | O conector Stripe só expõe contexto **live**; não há sandbox | `list_available_accounts_or_orgs` | conflita com a regra do próprio repo (test mode primeiro) |
| A-4 | Três scripts de `infra/` importam `src/core/db.mjs`, que não existe mais | `ERR_MODULE_NOT_FOUND` | ferramentas de diagnóstico da frota quebradas |
| A-5 | `ADR-0061` nunca foi escrito — a numeração pula 0060 → 0062 | `grep '^## ADR-' docs/decisoes.md` | lacuna que a própria checklist do projeto cobra |
| A-6 | `tests/webhook.test.mjs` leva 212 s numa rodada | `npm test` | tempo de timeout de conexão, não de asserção |
| A-7 | A trava vem de `ALTER SYSTEM` (`/data/pgdata/postgresql.auto.conf`, linha 3), no **cluster** — não de `ALTER DATABASE`. Por isso o próprio `ALTER DATABASE` era recusado com `25006` | `pg_settings.source = configuration file` | o roteiro do P.0 precisa de um `set … = off` **na sessão** antes do `ALTER DATABASE`; sem isso o passo é impossível |
| A-27 | **O Postgres de dev está estrangulado.** Depois de um dia de rodadas, o MESMO teste que levava 2-3 s passou a levar **76 a 220 segundos**. Não é o código: é o instância grátis do Supabase com o crédito de burst de CPU/IO esgotado. O catálogo tem só 1311 objetos e o banco 158 MB — não é inchaço de catálogo | rodada de 21/08 20:40-20:50: `reentrega da mesma mensagem` em 100 s, `duas mensagens iguais` em 219 s | **medir a suíte hoje é impossível**, e insistir só piora. O Q.0 precisa começar conferindo se a instância recuperou — e o dono precisa saber que a Fase Q pode exigir um plano pago ou um projeto novo |
| A-26 | Um `drop schema … cascade` de UM schema de assinante chega a levar **mais de 180 segundos** no projeto de dev — houve um que estourou até o `statement_timeout` de 3 minutos. Derrubar 61 schemas levou mais de 25 min | medido em 21/08, limpeza pela porta de sessão | a limpeza não é "rodar um comando no fim": ela é lenta o bastante para precisar de plano. E quanto mais schemas acumulam, pior — o que torna o Q.0 urgente, não higiênico |
| A-25 | Dos três medidores de `infra/`, só o `medir-frota` continua medindo o que media. Os outros dois — `medir-caminhos-resposta` e `medir-erro-resposta` — existem para provar que o **caminho absoluto do volume** não vaza na resposta, e produzem o erro QUEBRANDO os diretórios do volume. Numa função Vercel não há volume; no caminho do operador (backup, exportação) ainda há | leitura dos dois cabeçalhos contra `src/app.mjs` (`DIR_ANEXOS_PADRAO` ainda existe) | eles não estão "quebrados por um import": eles medem um mundo que encolheu. O porte tem de dizer explicitamente qual mundo continua medindo, senão vira portão que passa por não ter o que testar |
| A-23 | **O bloqueio estrutural do P.1.** As ferramentas de frota — `migrarTenants`, `varrerRetencao`, `contarAssinantes` — descobrem o mundo sozinhas: varrem TODO schema `tenant_%` e abrem o registro GLOBAL. No SQLite o isolamento vinha de graça, porque cada teste tinha o próprio `dirDados`. Em Postgres não há equivalente: o teste roda contra o mesmo banco de todos os outros | `src/manutencao.mjs:86` (`listarSchemasDeTenant()`), `:402`, `:528`, contra `tests/manutencao.test.mjs` e `tests/retencao-varredura.test.mjs` | esses arquivos **não têm como ficar verdes** sem injeção: `migrarTenants`/`varrerRetencao` precisam aceitar o registro e um filtro de schemas, como `provisionarAssinante` já aceita `registro`. É mudança de `src/`, não de teste |
| A-24 | `tests/retencao-varredura.test.mjs` já está incoerente hoje: `montar()` provisiona no registro **real** (`provisionarAssinante` sem `registro`) e depois procura os assinantes num registro **temporário** (`registroMigrado()`). Nunca acha | leitura de `montar()`, linhas 57-66 | é sintoma do A-23, não causa separada — mas mostra que o arquivo foi convertido às cegas em algum ponto da Fase O |
| A-22 | O portão `await-esquecido` só varre `src/`. Apontado para `tests/` e `infra/`, acusa 66 suspeitas — e as 22 de `relatorios.test.mjs` eram **reais**: o cenário inteiro não gravava nada, e os relatórios passavam conferidos contra um banco vazio | rodada avulsa do próprio portão, com a lista de arquivos trocada | ampliar o portão para `tests/` e `infra/` é barato e paga sozinho. Hoje ele deixa de fora justamente onde a migração da suíte está acontecendo |
| A-20 | `migrarTenants` varre **todos** os schemas `tenant_*` do banco, sem filtro. Rodado dentro da suíte, ele tenta migrar os schemas temporários de qualquer outra suíte que esteja rodando ao mesmo tempo — e o relatório dela vira ruído ou falha | leitura de `src/manutencao.mjs:86` e de `tests/manutencao.test.mjs` | `tests/manutencao.test.mjs` não tem como ser honesto num banco compartilhado sem um filtro de prefixo. É reescrita **mais** decisão de desenho |
| A-21 | `tests/manutencao.test.mjs` provisiona três assinantes reais e **não os derruba**: o `after` só apaga diretórios temporários. Cada rodada deixa três schemas vivos | `after()` do arquivo | é uma das fontes do inchaço que abriu a Fase P, e ela não aparece na limpeza por marca `teste-` — os tenants são sorteados com forma de assinante real |
| A-19 | Matar `npm test` **não mata os processos filhos**: `node --test` deixa um processo por arquivo, e 12 deles ficaram vivos segurando conexão. Enquanto ficaram, o Postgres de dev recusou conexão de TODO MUNDO — inclusive da API do próprio Supabase (`Connection terminated due to connection timeout`) | `Get-Process node` mostrou 12 sobreviventes de 19:46 | interromper a suíte exige matar a árvore, não o `npm`. E o estrago não fica na máquina: ele derruba o banco compartilhado |
| A-17 | Depois da suíte travada, `DATABASE_URL_SESSAO` (porta 5432, conexão direta) passou a recusar conexão — `ECONNRESET` antes do TLS e, depois, `timeout expired`. O pooler (6543) segue respondendo | medido em 21/08, várias tentativas | **o P.7 depende da porta de sessão** para aplicar migrations em produção. Reconferir antes de começá-lo |
| A-18 | `npm run banco:limpar-testes` não termina pelo pooler: cai em `canceling statement due to statement timeout`. Derrubar schema a schema, em consultas curtas, funciona | medido em 21/08 com 61 schemas órfãos | a ferramenta de limpeza precisa ser em lote pequeno, senão ela falha justamente quando é mais necessária — com muitos schemas acumulados |
| A-16 | `tests/desempenho.test.mjs` monta 50.000 lançamentos com um `INSERT` por linha. Em SQLite local isso era instantâneo; contra Supabase são 50.000 idas de rede **e** ~50 MB no banco de dev — exatamente o que estourou a cota e abriu a Fase P | leitura do arquivo, não medição (rodá-lo seria o próprio dano) | precisa de decisão: inserção em lote e N menor, ou o portão de desempenho sai da suíte comum. Ver **D-5** |
| A-15 | A suíte em paralelo **esgota o Postgres de dev**: `node --test` abre um processo por arquivo (tantos quantos os núcleos) e cada um abria pool de 3 — 24 conexões contra `max_connections = 60`. A suíte trava sem erro, e enquanto está travada uma conexão nova pela porta de sessão é recusada com `ECONNRESET` antes do TLS | medido em 21/08 ao rodar `npm test` com a suíte já em grande parte consertada | é uma trava NOVA, que só aparece quando os testes passam a de fato rodar. Corrigido com `--test-concurrency=4` e `YF_PG_POOL_MAX=1` no `tests/setup.mjs` |
| A-13 | O `relation "…" does not exist` que parecia ruído tinha causa real: `entrada.receber` chamava `categorizar(db, …)` **sem `await`**. A promessa solta continuava consultando depois do `drop schema` do teardown, e o erro caía num teste seguinte, sem relação | `src/dominio/entrada.mjs:123`, isolado por bissecção de `--test-name-pattern` | um `await` explicava 15 das 16 falhas de `assistente.test.mjs`. O A-11 estava **errado** ao chamar isso de ruído |
| A-14 | O portão `await-esquecido.test.mjs` **varre o `src/`** e ainda assim não pegou o A-13 — o defeito caiu no ponto cego que o próprio cabeçalho do portão declara: promessa **guardada em variável** (`const cat = … : categorizar(…)`) e usada só depois (`if (!cat)`). Não é falha do portão; é o limite dele, escrito lá | cabeçalho de `tests/await-esquecido.test.mjs` | vale considerar uma quinta forma: variável que recebe chamada `async` sem `await` e é usada como condição no mesmo escopo |
| A-9 | A Fase O migrou `src/` para Postgres mas **não migrou a suíte**: 41 falhas são `db.prepare is not a function` dentro de `tests/` | `tests/assistente.test.mjs:73` e outros | o P.1 não é "consertar await": é terminar a migração da suíte, e isso é trabalho de porte, não de ajuste |
| A-10 | A trava do P.0 **não** era a causa das 328 falhas. Destravado, o `fail` foi de 328 para 322 — mas o `tests` foi de 684 para 815 | comparação das duas linhas de base | a trava fazia a suíte abortar no meio; o vermelho é outro, e é anterior a ela |
| A-11 | Duas rodadas de `node --test` simultâneas contra o mesmo Postgres produzem erros **falsos** (`relation "categorias" does not exist`) que somem em isolamento | medido ao rodar uma suíte avulsa durante a rodada cheia | nunca medir a suíte com outra rodada em curso; o relatório fica com defeito inventado |
| A-12 | Os três medidores de `infra/` não precisam só de troca de import: `provisionarAssinante(dir, …)`, `abrirRegistro(dir)` e `criarResolvedor({dirDados})` **mudaram de assinatura** — o `dir` deixou de existir | `grep` das assinaturas em `src/` | o P.2 é porte de verdade, não a correção de uma linha que o roteiro previa |
| A-8 | Existe o papel `supabase_read_only_user` (oid 16434) com `default_transaction_read_only=on` no `pg_db_role_setting` — mas a app conecta como `postgres`, então **não era essa** a origem | `select * from pg_db_role_setting` | descarta a hipótese de trava por papel |

---

## 6. Decisões pendentes do dono

> ⛔ Um agente **não decide** nada desta lista. Pare e pergunte.

### D-1 — Stripe: configurar em LIVE, sem sandbox disponível

O conector desta máquina só tem contexto **live** (`acct_1U5DPo2MxD6YAe57`).
Mas `docs/promocao-live.md §1` manda, com razão, "tudo do repositório verde em
**test mode** antes de tocar em live".

As três saídas, e o que cada uma custa:

| opção | custo |
|---|---|
| **a)** criar produto/preço/link direto em live | escreve na conta real. Não cobra ninguém, mas o link fica vendável a partir daí |
| **b)** o dono cria um sandbox no Dashboard e passa a chave de teste | mais seguro, e respeita a regra do repo. Custa um passo humano |
| **c)** adiar o P.5 até o fim da fase | destrava tudo o mais, mas deixa a venda por último |

**Estado:** ⬜ aguardando o dono.

### D-5 — O portão de desempenho, com 50.000 linhas, contra banco remoto

`tests/desempenho.test.mjs` cria 50.000 lançamentos para medir paginação,
totais e busca. Em SQLite local era um arquivo temporário e alguns segundos.
Contra o Supabase de desenvolvimento são 50.000 idas de rede e dezenas de MB no
mesmo banco cuja cota estourada travou tudo no P.0.

| opção | custo |
|---|---|
| **a)** inserção em lote (`unnest`) e manter os 50.000 | mede o que se queria medir; ainda escreve dezenas de MB por rodada, e a limpeza tem de ser infalível |
| **b)** baixar N para ~5.000 e ajustar os limites | barato e seguro, mas deixa de medir a ordem de grandeza que o portão existia para medir |
| **c)** tirar o portão da suíte comum e rodá-lo sob demanda | a suíte fica leve e o portão continua existindo — ao custo de ninguém o rodar |

**Estado:** ⬜ aguardando o dono.

### D-2 — Assistente do Telegram: webhook exige URL pública estável

O webhook do Telegram precisa de uma URL pública. A URL de *preview* da Vercel
muda a cada deploy, o que quebraria o assistente a cada publicação.

**Estado:** ⬜ aguardando o dono — usar um domínio fixo já, ou aceitar
reconfigurar o webhook a cada deploy enquanto for só dev?

---

## 7. Portões — o que não pode ser violado

Regras do projeto que continuam valendo dentro da Fase P. Quebrar uma delas
reprova a suíte, e é assim de propósito.

1. **Uma dependência só** (`pg`). Uma segunda exige ADR escrito antes.
2. **Quatro saídas de rede**, e a lista é fechada: Postgres, Stripe, Telegram,
   Claude. Uma quinta exige ADR.
3. **Isolamento por schema**, nunca por coluna `tenant_id`. `search_path` nunca
   montado por concatenação de string.
4. **Nenhum segredo versionado.** `.env` fica fora do git; `.env.example` nunca
   recebe valor real.
5. **Nenhum dado real** em fixture, teste, log ou commit.
6. **CSP sem `unsafe-inline`**; nenhum script ou style inline no HTML.
7. **Migration aplicada é imutável** — corrige-se com migration nova.
8. **A assinatura do app não é transação do usuário** (regra 11): vocabulário de
   cobrança não entra no schema do cliente.
