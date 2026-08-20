# PROMPT — yFinnance SaaS, Fase O (continuação): da costura de dados ao primeiro assinante pagante

> Execute este documento inteiro, na ordem, **sem parar**. Ele é auto-contido.
> **Todo número aqui foi medido em 20/08/2026, com o comando ao lado — refaça-os
> antes de confiar** (armadilha 44).
>
> ⛔ **O critério de pronto** não é "compila", não é "a suíte passa" e não é "o
> deploy subiu": é a §9 inteira verde, com **um assinante licenciado usando o
> produto em produção**.
>
> ⛔ **NÃO PARE PARA PERGUNTAR.** Tudo que exigia decisão humana está na §0.2, e
> está decidido. O que exige mão humana está na §0.1, com estado medido. Se algo
> travar, a resposta é a §3.12 — **contorne pelo caminho medido, não pare** — e
> só o que estiver na §0.1 pode legitimamente esperar por alguém.
>
> ⚠️ **Este documento substitui `PROMPT-SAAS-FASE-O.md` da O.2b em diante.** A
> O.1 e a O.2a estão FEITAS e medidas (§0.3). O documento anterior continua
> valendo como história — e como aviso: ele errou uma medição de forma
> instrutiva, e a correção está na armadilha 67.

---

## 0. Onde o trabalho parou

O yFinnance (`C:\financas`) é um controle financeiro, Node >= 22, ESM. Tem modo
hospedado (ADR-0040), isola assinantes por instância (ADR-0041), cobra
(ADR-0042), três modelos de ameaça (ADR-0043), opera com N clientes (ADR-0044,
ADR-0045), cumpre os 90 dias (ADR-0046), registra o que não automatiza
(ADR-0047), classifica erro por destinatário (ADR-0048), fechou vazamento de
caminho (ADR-0049, ADR-0055), tirou a Pluggy (ADR-0054), ganhou console de
operação (ADR-0057), fechou os dez achados de QA (ADR-0058, ADR-0059) e
**decidiu migrar para Postgres/Supabase (ADR-0060)**.

**Branch:** `master`, limpa.

```bash
git log --oneline -4
```

```
41cc7c4 feat(fase-o): o modo local morre — e as camadas que restam ficam mais estreitas (O.2a)
07130a1 feat(pg): a quarta saída de rede — o pool módulo-global sobre DATABASE_URL (O.1)
5aa5341 docs: prompt da Fase O — o que falta até o primeiro assinante pagante, auto-contido
bca179b docs(estado-final): as contagens estavam paradas no ADR-0057 — 91 rotas viraram 103
```

### 0.1 ⛔ O PRÉ-VOO — o que só um humano faz, e o que JÁ ESTÁ FEITO

| # | o quê | estado |
|---|---|---|
| **P1** | **Um Postgres de trabalho** | ✅ **RESOLVIDO** — o projeto Supabase `qogpfhaeqlgznkrwanjl` é o banco de **desenvolvimento** (§0.2). |
| **P2** | **A senha do Postgres**, em `.env` como `DATABASE_URL` | ✅ **RESOLVIDO** em 20/08/2026 — `.env` existe, as duas URLs estão lá, e o smoke test conecta de verdade (§0.3). |
| **P3** | **Autorização para `npm i pg`** | ✅ **FEITO** — `pg@8.23.0`, versão fixa, commit `173cbe2`. |
| **P8** | 🆕 **`pg_dump` e `psql` no PATH** | ⛔ **PENDENTE** — medido AUSENTE (§0.4). Bloqueia a O.7. Ver a saída alternativa medida lá. |
| **P9** | 🆕 **Vercel CLI** (`npm i -g vercel`) | ⛔ **PENDENTE** — medido AUSENTE. Bloqueia `vercel env add` e o deploy da O.9. |
| **P4** | **As três chaves live do Stripe** em `vercel env add` | ⛔ **PENDENTE** — só na O.9. |
| **P5** | **O Payment Link em modo assinatura** | ⛔ **PENDENTE** — só na O.9. |
| **P6** | **DNS curinga + certificado curinga** para `*.<domínio>` | ⛔ **PENDENTE** — só na O.9. |
| **P7** | **Autorização explícita para promover a produção** (`--prod`) | ⛔ **PENDENTE** — só na O.10. |

⚠️ **P2 já basta para a execução ir da O.2b até a O.6 sem parar.** P8 morde na
O.7, P9/P4/P5/P6 na O.9, P7 na O.10. Se não existirem quando a execução chegar
lá, **faça tudo que não depende deles, deixe os itens nomeados na §9.3, e siga**
— nunca pare esperando.

⛔ **Sobre segredos, e um erro real que aconteceu.** Em 19/08/2026 o dono colou
no chat cinco valores do painel Supabase (`publishable`, `secret key`, `anon`,
`service_role`, a URL REST) achando que um deles era a senha do Postgres.
**Nenhum era.** Aquilo são chaves de API do PostgREST/Auth; este produto não usa
nenhuma delas — ele fala com o Postgres direto, pelo `pg` (ADR-0060 §6). A senha
do banco mora só em `Settings → Database`, e o Supabase **não a exibe de novo**
depois da criação: perdida, só há **reset**.

⛔ **A forma do `DATABASE_URL`, e as duas portas.** Já resolvido e conferido, mas
a regra permanece para o projeto de produção da O.9:

```
# pooler em modo TRANSAÇÃO — porta 6543. É este que a função do Vercel usa.
postgresql://postgres.<ref>:<senha>@<host-do-pooler>:6543/postgres

# conexão direta / sessão — porta 5432. Só para migration e pg_dump.
postgresql://postgres:<senha>@db.<ref>.supabase.co:5432/postgres
```

⛔ **Copie os dois do painel; não os monte de cabeça** (armadilha 73).

⛔ **NENHUM destes valores entra no repositório, em log, em mensagem de commit ou
numa resposta.** Placeholder sempre. `.env` está no `.gitignore` — conferido:

```bash
git check-ignore -v .env    # .gitignore:20:.env	.env
```

### 0.2 O que JÁ FOI DECIDIDO — não relitigue

- ⛔ **O projeto Supabase `qogpfhaeqlgznkrwanjl` é o banco de DESENVOLVIMENTO.**
  Decisão do dono em 19/08/2026. O projeto de **produção** será criado depois,
  limpo, e a promoção acontece na O.9/O.10.

  A revogação parcial da regra 4 ("nunca contra produção") é segura por um fato
  **medido**, não por conveniência:

  ```sql
  select (select count(*) from registro.assinantes)     as assinantes      -- 0
       , (select count(*) from registro.admins)         as admins          -- 0
       , (select count(*) from registro.stripe_eventos) as eventos_stripe; -- 0
  ```

  ⛔ **Refaça essa medição antes da primeira escrita.** Se qualquer uma delas não
  for 0, **pare**: alguém pôs dado real ali, e a premissa desta fase caiu.

  ⛔ **No instante em que o projeto de produção existir, a regra 4 volta inteira
  para ele.** Registre a divisão no ADR-0061 (O.8), senão ela vira folclore.
- ✅ **O modo local MORREU** (ADR-0060 §1) — executado na O.2a, commit `41cc7c4`.
  A exportação assinada é fase futura, com ADR próprio. **Não reabra.**
- ⛔ **`pg` e mais nada.** Nenhum ORM, nenhum utilitário de data, de validação ou
  de log (ADR-0060 §5). O portão já existe e é EXATO.
- ⛔ **Datas continuam `text`; flags continuam 0/1 em `smallint`.** As duas
  contrariam a tabela de tradução da Fase M **de propósito**, e o motivo está no
  cabeçalho de `src/migrations-pg/tenant/001-inicial.sql`. Não "conserte".
- ⛔ **Isolamento por SCHEMA**, nunca por coluna `tenant_id` (ADR-0041, ADR-0060).
- ⛔ **Supabase Auth e RLS ficam de fora** (ADR-0060 §6).

### 0.3 O que JÁ FOI FEITO — não refaça

**(a) O roteamento do Vercel** foi corrigido (`83813c4`): catch-all por
`rewrites`, arquivo `api/proxy.mjs`.

```bash
node -e "const c=require('./vercel.json');console.log(JSON.stringify(c.rewrites))"
# [{"source":"/api/(.*)","destination":"/api/proxy"}]
```

**(b) O projeto Supabase existe, e está VAZIO de dado de cliente.**

| | |
|---|---|
| ref | `qogpfhaeqlgznkrwanjl` · região `sa-east-1` |
| Postgres | **17.6** (`select version()`) |
| papel | **desenvolvimento** (§0.2) |

**(c) As extensões estão instaladas**: `pg_stat_statements`, `pgcrypto`,
`plpgsql`, `supabase_vault`, `unaccent`, `uuid-ossp`.

**(d) O schema está aplicado e conferido.** Medido em 20/08/2026:

```sql
select
 (select count(*) from information_schema.tables where table_schema='public'),            -- 0
 (select count(*) from information_schema.tables where table_schema='registro'
    and table_type='BASE TABLE'),                                                          -- 5
 (select count(*) from information_schema.tables where table_schema='tenant_modelo'
    and table_type='BASE TABLE'),                                                          -- 20
 (select count(*) from information_schema.views  where table_schema='tenant_modelo'),      -- 4
 (select count(*) from pg_indexes where schemaname='tenant_modelo'
    and indexname like 'idx_%');                                                           -- 35
```

E as três funções de `util` existem: `schema_do_tenant`, `sem_acento`,
`slug_valido`.

**(e) A O.1 fechou** (commit `07130a1`):

- `src/core/conexao.mjs`, pool **módulo-global** sobre `DATABASE_URL`;
- `tests/conexao.test.mjs`, com o **portão da quarta saída** (nenhum host de
  Postgres literal em `src/`) e um **smoke test que conecta de verdade**;
- `ErroDeConexao` classificado como do **OPERADOR** em `rotas.mjs`.

```bash
node --disable-warning=ExperimentalWarning --test tests/conexao.test.mjs
# 4 testes, 4 verdes, 0 pulados
```

**(f) A O.2a fechou** (commit `41cc7c4`) — **a M.0 foi EXECUTADA**. Saíram:
`servidor.mjs` (195 linhas), `iniciar.bat`, o **token por inicialização** (a
camada 4), a **guarda de loopback** (a camada 2), `lerModo`, `ehHospedado`,
`caminhoVisivel`, e as promessas de "seus dados, nesta máquina".

⚠️ **`seguranca.mjs` ficou mais ESTREITA, não menos rigorosa**, e o portão que a
mede foi **reescrito, não apagado**: `tests/seguranca.test.mjs` trocou o token de
inicialização pelo access token caso a caso, e ganhou um recíproco novo —
`X-Token não abre nada: a camada 4 morreu com o modo local` — que reprova se
aquela porta ressuscitar.

Duas mudanças de status entraram junto, as duas **mais estreitas** que o que
substituíram, e as duas cravadas em teste:

- `/api/admin/*` **sem registro de assinantes**: era 401, passa a **404** — a
  recusa que não confirma a existência do painel a quem só tem a URL;
- os **quatro campos de caminho de disco** (`/api/estado` ×2,
  `/api/importar/arquivos`, `/api/assistente`) saem **`null` cravado**. O campo
  continua existindo de propósito: sumir com ele faria a tela não distinguir
  "não é para você ver" de "servidor antigo".

**(g) `FORMA_TENANT` está em 56**, e os dois lados concordam. **Não mexa.**

```bash
node -e "import('./src/core/tenant.mjs').then(m=>console.log(m.FORMA_TENANT.source))"
# ^[a-z0-9][a-z0-9-]{2,55}$
```

### 0.4 ⛔ AS MINAS — o que continua armado

1. ✅ **`max_identifier_length` = 63 BYTES, e trunca em SILÊNCIO** — **FECHADA**.
   Fica a vigilância: alargar `FORMA_TENANT` **ou** `util.slug_valido` sem o
   outro reprova o portão.

2. ⛔ **`before delete for each row` NÃO dispara em `TRUNCATE`.** Já corrigido no
   schema com `trg_audit_sem_truncate`. **ABERTA como regra permanente:** ao
   criar QUALQUER tabela append-only nova, o trigger de TRUNCATE vem junto.

3. ⛔ **A busca precisa de `util.sem_acento` nos DOIS lados** — **ABERTA**, e é a
   O.3, em `transacoes.mjs`. Remedido em 20/08/2026, e **duas** das quatro
   combinações falham:

   ```sql
   with t as (select 'Padaria do Zé'::text as d)
   select
     (select to_tsvector('simple', d) @@ to_tsquery('simple','zé:*') from t),                  -- t
     (select to_tsvector('simple', d) @@ to_tsquery('simple','ze:*') from t),                  -- f  ⛔
     (select to_tsvector('simple', util.sem_acento(d)) @@ to_tsquery('simple','zé:*') from t), -- f  ⛔
     (select to_tsvector('simple', util.sem_acento(d))
             @@ to_tsquery('simple', util.sem_acento('zé:*')) from t);                         -- t
   ```

   ⛔ A segunda dói mais na prática: índice cru e usuário digitando `ze` **sem**
   acento — o caso normal de quem tem pressa. O schema já faz a metade dele
   (`transacoes.busca`), falta o JS.

4. 🆕 ⛔ **`pg_dump` NÃO ESTÁ NO PATH.** Medido em 20/08/2026:

   ```bash
   which pg_dump || echo AUSENTE   # AUSENTE
   which psql    || echo AUSENTE   # AUSENTE
   ```

   Isto é a O.7, e **uma ferramenta de backup que nunca foi executada não é
   backup**. Ver a saída alternativa medida na O.7.

5. 🆕 ⛔ **DUAS FEATURES NÃO SOBREVIVEM AO SERVERLESS**, e o prompt anterior não
   as mencionava. Achadas na O.2a:

   - **importação de extratos** — `GET /api/importar/arquivos` lista um
     DIRETÓRIO do servidor, e `inspecionar`/`previa` leem o arquivo do disco por
     nome. **Não existe rota de upload.** Em função do Vercel não há disco
     compartilhado entre invocações: a pasta estaria sempre vazia;
   - **anexos do assistente do Telegram** — `iniciarLaco()` é polling de longa
     duração (não existe em serverless) e `processar()` grava fotos com
     `fs.mkdirSync` em `ctx.dirAnexos`.

   ⛔ **NÃO invente a arquitetura no meio da O.3.** Isto é a **O.8b**, tem ADR
   próprio, e provavelmente colide com a regra 8 (um pacote só). Ver §5 O.8b.

---

## 1. O baseline, medido

```bash
npm test 2>&1 | grep -E "^ℹ (tests|pass|fail|skipped)"
```

```
ℹ tests 818
ℹ pass 818
ℹ fail 0
ℹ skipped 0
```

⛔ **Se a sua primeira rodada não der 818/0/0, pare e descubra por quê antes de
escrever qualquer linha.**

⚠️ **A suíte roda em ~14 s** (`duration_ms 14020`). Guarde este número: ele é o
que desmente a armadilha 67, e é o que vai denunciar a armadilha 59 quando a O.3
começar a serializar ida e volta de rede.

### 1.1 Inventário

| | | comando |
|---|---:|---|
| suítes de teste | **56** | `ls tests/*.test.mjs \| wc -l` |
| arquivos `.mjs` em `src/` | **54** | `find src -name '*.mjs' \| wc -l` |
| rotas | **103** | `node -e "import('./src/http/api.mjs').then(m=>console.log(m.ROTAS.length))"` |
| delas, de mutação | **57** | `…ROTAS.filter(r=>r.metodo!=='GET').length` |
| ADRs | **60** | `grep -c '^## ADR-' docs/decisoes.md` |
| ferramentas | **8** | `ls src/ferramentas/*.mjs \| wc -l` |
| migrations SQLite | **14** | `ls src/migrations/*.sql \| wc -l` |
| migrations Postgres | **2** | `find src/migrations-pg -name '*.sql' \| wc -l` |

### 1.2 ⛔ O trabalho, medido

| o que | quanto | comando |
|---|---:|---|
| chamadas `.prepare(` | **284** | `grep -rn "\.prepare(" src/ --include=*.mjs \| wc -l` |
| …em quantos arquivos | **30** | `grep -rln "\.prepare(" src/ --include=*.mjs \| wc -l` |
| blocos `transacao(` | **40** | `grep -rn "transacao(" src/ --include=*.mjs \| wc -l` |
| `lastInsertRowid` | **17** | `grep -rn "lastInsertRowid" src/ --include=*.mjs \| wc -l` |
| `.changes` | **14** | `grep -rn "\.changes" src/ --include=*.mjs \| wc -l` |
| `SAVEPOINT` | **3** | `grep -rin "savepoint" src/ --include=*.mjs \| wc -l` |
| arquivos com `node:sqlite` | **6** | `grep -rln "node:sqlite" src/ tests/ *.mjs \| wc -l` |
| **suítes que tocam banco** | **30** | `grep -rlE "prepararBanco\|src/core/db\.mjs" tests/*.test.mjs \| wc -l` |

⚠️ **`node:sqlite` caiu de 7 para 6** — `servidor.mjs` foi deletado na O.2a. Os
seis são:

```
src/core/db.mjs  src/core/money.mjs  src/dominio/invariantes.mjs
tests/db.test.mjs  tests/teto-monetario.test.mjs  servidor-hospedado.mjs
```

⚠️ **`src/core/money.mjs` e `src/dominio/invariantes.mjs` na lista é surpresa, e
importa:** os dois importam `node:sqlite` para uma checagem de tipo/limite, não
para abrir banco. Confira o que cada um faz com ele **antes** de converter — não
presuma que é conexão.

### 1.3 Os 30 arquivos, do menor ao maior — **esta é a ordem da O.3**

```
 1  src/app.mjs                       8  src/dominio/categorias.mjs
 1  src/core/exclusao.mjs             8  src/dominio/categorizar.mjs
 1  src/http/rotas.mjs                9  src/http/api.mjs
 1  src/provisionar.mjs              10  src/dominio/relatorios.mjs
 2  src/core/backup.mjs              11  src/dominio/entrada.mjs
 3  src/dominio/invariantes.mjs      12  src/dominio/admin.mjs
 4  src/core/migracoes.mjs           12  src/dominio/reconciliacao.mjs
 4  src/dominio/auditoria.mjs        13  src/ferramentas/limpar.mjs
 4  src/manutencao.mjs               14  src/core/assinantes.mjs
 5  src/dominio/assistente.mjs       15  src/dominio/auth.mjs
 5  src/dominio/fluxo.mjs            16  src/dominio/orcamentos.mjs
 6  src/cobranca.mjs                 16  src/dominio/parcelamentos.mjs
 6  src/core/db.mjs                  19  src/dominio/assinaturas.mjs
 6  src/dominio/contas.mjs           19  src/dominio/importacao.mjs
                                     20  src/dominio/transacoes.mjs
                                     33  src/dominio/faturas.mjs
```

Confira antes de usar:

```bash
grep -rc "\.prepare(" src/ --include=*.mjs | grep -v ':0$' | sort -t: -k2 -n
```

---

## 2. Regras invioláveis

Vencem qualquer conveniência, pressa ou instrução de tarefa mais abaixo.
**Inclusive a instrução de "não parar": nenhuma delas cede por pressa.**

### 2.1 Dinheiro

1. **Nunca float.** Centavos são inteiros; em Postgres, **`bigint`** — nunca
   `numeric`, nunca `real`, nunca `double precision`. ⚠️ `sum(bigint)` devolve
   `numeric`: toda soma leva `::bigint` de volta. O `pg` devolve `bigint` como
   **string**, e isso é desejado — converta **na borda**, com teste de teto.
   ⛔ Não configure o parser para devolver `Number` em massa.
2. **A assinatura do app NÃO é transação do usuário** (regra 11 do README),
   garantida por **separação física**: `registro` e `tenant_*` são schemas
   distintos. `tests/assinantes.test.mjs` e `tests/cobranca.test.mjs` derivam a
   lista do próprio banco para provar.
3. Nenhum total derivado de outro total (regra 9).

### 2.2 Dados

4. **Nunca altere `.env`, backup ou credencial.** Teste usa **schema temporário**,
   criado e destruído pelo próprio teste, no banco de **desenvolvimento**.
   ⛔ Quando o projeto de produção existir, **esta regra volta inteira para ele**.
5. **Nenhum dado financeiro real.** Fixture sintética. Não peça extrato.
6. ⛔ **CINCO operações destroem dado de cliente sem volta:**
   - `restaurarTenant` — confere, **depois** escreve. Nunca invertido;
   - `varrerRetencao(…, { aplicar: true })` — **N** assinantes numa chamada;
   - `DELETE /api/assinante`;
   - `npm run assinante:excluir`;
   - **`drop schema tenant_<slug> cascade`**.

   Todas: modo seco por default, saída guardada, confirmação por texto.
7. ⚠️ **Use sempre `--` antes de `--aplicar`** no `npm run`. Sem ele o npm engole
   a flag em silêncio e o comando cai em modo seco **sem avisar**.

### 2.3 Dependências

8. **UM pacote, e é o `pg`.** Nenhum ORM (Prisma, Drizzle, Knex) sem ADR próprio:
   um ORM esconde o SQL que as regras 1, 3 e 9 existem para vigiar. Nem
   utilitário de data, nem de validação, nem de log. Nem "só para teste".
   ⛔ O portão já é EXATO — **não o afrouxe para acomodar nada**.

   ```bash
   node -e "console.log(JSON.stringify(require('./package.json').dependencies))"
   # {"pg":"8.23.0"}
   ```

### 2.4 Rede

9. A lista de saídas HTTP é fechada, e são **três**:
   ```bash
   grep -rn "https://api\." src/ --include=*.mjs | wc -l   # 3
   # ia.mjs → api.anthropic.com | stripe.mjs → api.stripe.com | telegram.mjs → api.telegram.org
   ```
   O Postgres é a **quarta** saída, de outra natureza (TCP, não HTTP): portão
   **separado** (`tests/conexao.test.mjs`), que exige o host vindo de ambiente e
   **nunca literal no código**. ⛔ Não relaxe o portão das três para acomodar a
   quarta.
10. **Nunca chame Telegram nem Stripe de verdade.** Duble a fronteira.
11. **Nenhuma varredura externa.**

### 2.5 Publicação

12. ⛔ **Não promova para produção sem o P7.** Preview do Vercel é permitido;
    `--prod` não. **Isto não cede à instrução de "não parar":** chegando na O.10
    sem P7, deixe nomeado e siga.

### 2.6 ⛔ O conector Stripe está em LIVE, e só

Uma conta, `acct_1U5DPo2MxD6YAe57`, `livemode: true`. **Não existe test mode
neste conector.** Não escreva nada por ele — nem produto, nem preço, nem cliente,
nem cobrança, nem Payment Link. Uma cobrança de teste em live é dinheiro real de
alguém. Ler documentação é permitido.

### 2.7 Segredos

13. Nenhuma chave, token ou senha real em arquivo versionado, log, mensagem de
    commit ou resposta. Placeholder sempre.
14. **Nem PII em log.** `tests/observabilidade.test.mjs` reprova se voltar.
15. ⛔ A **`service_role` key ignora RLS e abre tudo.** Ela, a senha do Postgres e
    o `DATABASE_URL` moram em ambiente — nunca em `vercel.json`, nunca no
    repositório. ⚠️ **`DATABASE_URL` carrega a senha embutida**: ele é segredo
    inteiro, não "uma URL".
16. Se encontrar segredo versionado: **não o imprima**, reporte só o caminho.

### 2.8 As invariantes do desenho novo

17. ⛔ **Nada em `public`.** Portão obrigatório, ao vivo na O.6.
18. ⛔ **Isolamento por SCHEMA, nunca `tenant_id`.** Se você se pegar escrevendo
    `tenant_id` numa tabela de dados de cliente, **pare: você reabriu o buraco que
    o ADR-0041 fechou**.
19. ⛔ **`registro.admins` e `tenant_*.usuarios` sem nenhuma coluna que os ligue.**
    Nenhuma FK, nenhum JOIN, nunca.
20. ⛔ **`search_path` por conexão e por requisição, NUNCA concatenado.** Use
    `set_config('search_path', $1, true)` com parâmetro, e valide o slug contra
    `util.slug_valido` **antes**.
21. ⛔ **Uma transação = uma conexão.** `BEGIN` numa conexão e `COMMIT` noutra
    corrompe o raciocínio inteiro de `transacao()`. Toda transação toma um cliente
    do pool, faz tudo nele, e o devolve num `finally`.

### 2.9 🆕 O que a O.2a comprou, e não pode ser desfeito

22. ⛔ **O token por inicialização NÃO VOLTA.** `X-Token` não abre rota nenhuma, e
    há portão nominal para isso (`tests/seguranca.test.mjs`). Se uma conversão da
    O.3 precisar de "só um jeitinho de autenticar no teste", a resposta é criar
    conta pela API e usar o **access token** — que é o que `tests/ajuda.mjs`
    passou a fazer.
23. ⛔ **Nenhum caminho de disco volta a sair em resposta.** Os quatro campos são
    `null` cravado, e `tests/vazamento-caminho.test.mjs` afirma que
    `caminhoVisivel` **não existe mais** em `api.mjs`.

---

## 3. Método de trabalho, para toda tarefa

1. **Reproduza antes de corrigir.** Sem comando que mostre o defeito, é suspeita
   — vira backlog, não vira edição.
2. **Menor mudança possível**, com **teste de regressão no mesmo commit**.
3. **Veja o teste reprovar.** ⛔ **COMMITE ANTES DE SABOTAR**, e **confira que a
   sabotagem entrou no arquivo** antes de interpretar o resultado.
4. **Escreva o teste contra a FONTE** (README, ADR, schema, doc), nunca copiando
   o valor que o código produz hoje.
5. **Não amanse o portão.** Se um teste reprova depois da sua mudança, a hipótese
   default é que o portão está certo.
6. **Um defeito = um commit.** Achado novo vai para `docs/backlog-fase-m.md`.
7. Ao fim de **cada** etapa: `npm test`, **saída colada**, toda falha explicada.
8. **Comece pela varredura, não pela correção**, quando o defeito for de CLASSE.
9. **Rode o `grep` ANTES de escrever "nenhum outro X faz Y"** — não depois.
10. **Exija o comando ao lado de toda contagem em prosa** antes de virar premissa.
11. **Portão de contagem afirma EXATO**, nunca piso.
12. ⛔ **QUANDO TRAVAR, CONTORNE — NÃO PARE.** Ordem de tentativa: (a) reler o
    erro inteiro, não a primeira linha; (b) reproduzir isolado; (c) procurar a
    mesma classe no repositório, que quase sempre já resolveu isso; (d) **caminho
    alternativo medido**; (e) só então, se e somente se o bloqueio for da §0.1,
    deixar nomeado na §9.3 e **seguir para a etapa seguinte**. ⛔ Nunca ficar
    parado, e nunca inventar que funcionou.
13. 🆕 ⛔ **Quando um portão mudar de forma, DIGA O QUE ELE DEIXOU DE MEDIR.** A
    O.2a encolheu três portões (bind, `caminhoVisivel`, varredura por modo), e
    cada um levou junto um comentário dizendo o que saiu e por quê. Um portão que
    encolhe em silêncio vira decoração, e ninguém percebe na fase seguinte.

### 3.1 Armadilhas 50 a 57 — herdadas, todas medidas

50. **O catch-all por NOME de arquivo do Vercel não roteia.** Declare por
    `rewrites`, e confira com `curl` em profundidade ≥ 3.
51. **`catch` que engole a falha e segue com o default transforma a causa numa
    mensagem sobre outra coisa.** Custou uma sessão inteira de diagnóstico.
52. **`bigint` chega como STRING no `pg`.** `"1234" + 1` é `"12341"`.
53. **`timestamptz` volta como `Date`.** ⚠️ Neutralizada por desenho: as datas
    ficaram `text`. **Ela volta se alguém "melhorar" o schema.**
54. **Pooler em modo transação NÃO suporta prepared statements.** Porta **6543**
    (transaction) nas funções, **5432** (session) só em conexão longa. Se aparecer
    `prepared statement "s1" already exists`, é isto.
55. **`lastInsertRowid` NÃO EXISTE.** São **17**, e cada um vira
    `INSERT … RETURNING`, conferido individualmente.
56. **`.changes` não existe; é `result.rowCount`.** São **14**, e vários decidem
    lógica. `undefined` vira `0` silencioso.
57. **FTS5 → `tsvector` muda a semântica.** Teste contra o **comportamento
    prometido**, não contra a ordem que o SQLite dava.

### 3.2 Armadilhas 58 a 66 — as da migração

58. ⛔ **`await` esquecido não quebra: devolve `Promise` e o teste compara com
    `undefined`.** É o defeito mais provável das 284 conversões, e o mais
    silencioso. `if (await achar(id))` esquecido vira `if (Promise)`, que é
    **sempre verdadeiro**. ⛔ **Portão obrigatório na O.2b:** um teste que varre
    `src/` procurando chamada de função `async` sem `await` e sem `.then`, e
    `node --throw-deprecation` para não engolir rejeição.
59. ⛔ **`for (const x of linhas)` com `await` dentro de `transacao()` serializa o
    que era instantâneo.** No SQLite as 284 chamadas custavam microssegundos;
    cada `await` agora é uma ida ao São Paulo. Um laço de 500 parcelas vira 500
    viagens. **Use `INSERT … SELECT` ou multi-VALUES**, e meça.
    ⚠️ **O termômetro é a suíte:** ela roda em **~14 s** hoje. Se passar de um
    minuto, é isto, e não "Postgres é mais lento".
60. ⛔ **`transacao()` que devolve o cliente ao pool ANTES do `COMMIT` corrompe em
    silêncio.** Teste explícito: duas transações concorrentes, uma que falha, e
    conferir que a outra não perdeu nada.
61. ⛔ **`create schema` e `set search_path` NÃO são parametrizáveis por `$1`.**
    Identificador não é valor. Use `format('%I', $1)` **dentro de uma função no
    servidor**, ou `util.schema_do_tenant`, que já valida. ⛔ Concatenar em JS é
    injeção de schema.
62. ⛔ **O `pg` devolve `rows: []` para `INSERT` sem `RETURNING` — e não erro.** Um
    `INSERT` que perdeu o `RETURNING` na conversão devolve `undefined` como id,
    que vira `null` na FK, que estoura três camadas adiante.
63. ⛔ **A função do Vercel aceita 100 MB; `rotas.mjs` aceita 32 MB**
    (`LIMITE_CORPO`, medido em `src/http/rotas.mjs:466`). O comentário de
    `api/proxy.mjs:30` diz **4,5 MB**, que é número velho. Descubra qual manda
    **medindo**, e corrija o comentário.
64. ⛔ **Cold start com pool cria conexão por invocação e estoura o limite do
    Postgres.** O pool é módulo-global e reaproveitado entre invocações (Fluid
    Compute reusa a instância). `max` do pool baixo, e o pooler na 6543.
65. ⛔ **`drop schema … cascade` com `search_path` errado apaga o schema errado.**
    Sempre nome completo e validado, nunca relativo, nunca `current_schema()`.
66. ✅ **O portão intermitente do 413** — **FECHADO** na N.1 (M-BL-02).

### 3.3 Armadilhas 67 a 72 — as da Fase O, uma delas CORRIGIDA

67. ✅ ⛔ **ESTA ARMADILHA ESTAVA ERRADA, e o erro é instrutivo.** O prompt
    anterior afirmava: *"virar os defaults de `modo` PENDURA a suíte inteira —
    `npm test` estoura 10 minutos sem terminar"*, e concluía que a remoção do
    modo local era cara e arriscada.

    **Medido em 20/08/2026, depois da O.2a executada: a suíte roda em ~14 s.**

    O que a Fase N mediu não foi "o custo de remover o modo local". Foi o custo
    de **trocar dois defaults sem fazer o resto do trabalho** — as suítes
    continuavam subindo servidor com `Host` de loopback e `Origin` `http://`, e
    o que ela cronometrou foi a suíte batendo em 403 e esperando.

    ⚠️ **A lição não é "a Fase N exagerou".** É que **uma medição de sondagem
    parcial não mede a mudança inteira**, e apresentá-la como se medisse produz
    um número que assusta na direção errada. A sondagem oposta que aquele
    documento também registrou (forçar `lerModo()` a devolver `HOSPEDADO` quebra
    **um** teste) errava pelo outro lado, pelo mesmo motivo.

    O trabalho real foi o que o próprio documento previa na prosa: **suíte por
    suíte**, host de allowlist + `Origin` HTTPS + conta criada pela API. Sete
    suítes precisaram disso, e `tests/ajuda.mjs` cobriu o resto de uma vez.

68. ⛔ **Um número mágico no lugar do fato que interessa** — a classe que
    produziu M-BL-02 **e** M-BL-04 na mesma sessão. `setTimeout(400)` esperando um
    processo morrer; `reject` imediato no lugar de esperar o `end`. ⚠️ Ao
    converter para `pg`, esta classe **volta com força**: toda espera passa a ser
    de rede. Espere o **evento**, nunca o relógio.
69. ⛔ **`grep` com aspas erradas devolve 0 e parece resposta.** ⛔ **Toda
    contagem de 0 exige um controle positivo** — rode o mesmo padrão contra algo
    que você sabe que existe.
70. ✅ **O `.env` não existia** — **RESOLVIDO** na O.1. Ele existe, está
    gitignorado, e tem as duas URLs.
71. ⛔ **Arquivos com fim de linha MISTO, e com escapes mistos.**
    `src/http/rotas.mjs` tem CRLF e LF no mesmo arquivo; `tests/vazamento-erro.test.mjs`
    tem `\u00e9` literal ao lado de `é`. Substituição por regex ancorada em `\n`
    ou em acento falha em silêncio e parece "padrão não encontrado". Use `\r?\n`,
    e prefira edições pequenas a blocos grandes nesses arquivos.
72. ⛔ **`max_connections` é 60, e 30 suítes abrem banco.** Remedido em
    20/08/2026:

    ```sql
    select setting from pg_settings where name = 'max_connections';   -- 60
    ```

    O runner do Node roda as suítes **em paralelo**. 30 suítes × pool de `max: 2`
    já são 60 — o teto inteiro —, e o Supabase reserva parte dele. ⚠️ O sintoma
    **não** é "sem conexões": é `timeout exceeded when trying to connect`, ou
    suítes que falham em rodadas alternadas e passam isoladas.

    Contramedidas, nesta ordem: pool de teste com `max: 1`; `--test-concurrency`
    limitado; e o pooler na **6543**, que multiplexa. ⛔ Meça as conexões vivas
    durante a rodada antes de culpar o código:

    ```sql
    select count(*) from pg_stat_activity where usename = current_user;
    ```

### 3.4 🆕 Armadilhas 73 a 78 — as desta sessão, medidas

73. ⛔ **O host do pooler do Supabase NÃO se deduz — e o errado RESOLVE em DNS.**
    Medido em 19/08/2026: `aws-0-sa-east-1.pooler.supabase.com` e
    `aws-1-sa-east-1.pooler.supabase.com` **os dois resolvem** (54.94.90.106 e
    54.232.77.43). Só um aceita a conexão; o outro devolve **`XX000`**, que é um
    erro genérico do servidor e não diz "host errado".

    ⛔ **Descubra por conexão, não por DNS nem por dedução.** Um `select 1` contra
    cada candidato custa segundos e resolve. E o painel tem a resposta.

74. ⛔ **A cadeia TLS do pooler NÃO valida com a CA padrão do Node.** Medido:
    `ssl: true` devolve **`SELF_SIGNED_CERT_IN_CHAIN`**. O que funciona é
    `ssl: { rejectUnauthorized: false }` — a conexão continua **cifrada**, só não
    valida a cadeia. ⚠️ Está assim em `conexao.mjs` com o motivo escrito ao lado;
    não "conserte" para `ssl: true` sem trocar a CA junto.

75. ⛔ **`POST /api/auth/registrar` responde 201, não 200.** Custou uma rodada de
    suíte inteira: o helper de teste conferia `!== 200` e reportava
    *"não consegui criar a conta padrão: 201 {…access…}"* — com o access token
    visível na mensagem de erro. ⚠️ A classe é maior que o caso:
    **confira o status contra a rota, não contra o hábito**, e mensagens de erro
    de fixture não devem despejar o corpo inteiro.

76. ⛔ **Remover uma camada MUDA O STATUS de quem estava atrás dela.** Medido na
    O.2a: `/api/admin/*` sem registro respondia **401** porque o token de
    inicialização barrava antes; sem ele, a requisição alcança a checagem de
    registro e responde **404**.

    ⚠️ **Nenhum dos dois é bug** — 404 é inclusive a recusa mais estreita. O
    defeito seria não perceber: o teste que afirmava 401 estava certo sobre a
    propriedade ("não entra sem credencial") e errado sobre o número. Ao remover
    uma camada, **releia o que respondia por causa dela**.

77. ⛔ **Teste que sobe servidor precisa de `Host` da allowlist E `Origin` HTTPS.**
    Com o modo local morto, `Origin: http://127.0.0.1:<porta>` é **403** —
    `origensHospedadas` só monta origem HTTPS, de propósito (regra: aceitar texto
    claro deixaria passar proxy mal configurado). O `Host` de loopback continua
    valendo (o healthcheck depende dele), mas o `Origin` não.

    ⚠️ E o header é **só texto**: `http.request` não confere que ele bate com o
    esquema da conexão. Um teste em HTTP puro manda `Origin: https://…` e passa —
    é o que `tests/ajuda.mjs` faz, com o motivo escrito.

78. ⛔ **Sem dono cadastrado, o banco responde 401 em quase tudo.** É a janela do
    modo hospedado, fechada em `rotas.mjs`: banco sem conta atende **três**
    caminhos (saúde, estado, cadastro) e mais nada. ⚠️ Toda suíte que exercita
    rota de dados precisa **criar a conta primeiro** — e, sem resolvedor de
    tenant, o cadastro exige `X-Provisionamento`.

---

## 4. O MAPA COMPLETO DO QUE RESTA

Quatro listas. **Nada fora delas, e nada delas fica para trás.**

### 4.A — Software `[o agente faz, e é a maior parte]`

| # | o quê | etapa |
|---|---|---|
| ✅ A1 | a conexão: `DATABASE_URL`, pool módulo-global, portão da 4ª saída | **O.1 FEITA** |
| ✅ A2 | **o modo local removido** — a M.0 executada | **O.2a FEITA** |
| A3 | `core/db.mjs` reescrito sobre `pg`: pool, `transacao`, `SAVEPOINT` | O.2b |
| A4 | **284 chamadas** convertidas, em **30** arquivos, um commit por arquivo | O.3 |
| A5 | os **17** `lastInsertRowid` e os **14** `.changes`, um a um | O.3 |
| A6 | a busca com `util.sem_acento` **nos dois lados** | O.3 |
| A7 | executor de migrations em Postgres | O.4 |
| A8 | provisionamento: `create schema` via `util.schema_do_tenant` | O.4 |
| A9 | **103 rotas** na função do Vercel, uma função só | O.5 |
| A10 | **56 suítes** contra o Postgres de desenvolvimento | O.6 |
| A11 | **8 ferramentas** funcionando, e **executadas** | O.7 |
| A12 | backup/restauração por `pg_dump --schema` | O.7 |
| A13 | ADR-0061 e a documentação inteira | O.8 |
| A14 | 🆕 **importação e anexos**: decidir e registrar (ADR-0062) | O.8b |
| A15 | o console de admin e a **licença** exercitados de ponta a ponta | O.9 |

### 4.B — O que já foi decidido e agora se EXECUTA

- ✅ **B1 — o modo local morre.** FEITO na O.2a.
- **B2 — `verificarPragmas` e `verificarIntegridade`** não têm equivalente. O que
  os substitui: `/api/estado` afirma **conectividade, versão do schema aplicado e
  ausência de migration pendente**. Três fatos conferíveis.
- **B3 — "um processo por volume" (ADR-0056 §1) deixa de valer.** É o único ganho
  da migração inteira. Registre-o.
- **B4 — a divisão dev/produção** (§0.2) entra no ADR-0061.
- 🆕 **B5 — o que a O.2a comprou** entra no ADR-0061: as camadas que sobraram, as
  duas mudanças de status (§0.3 item f), e a correção da armadilha 67.

### 4.C — Humano `[§0.1]`

P4, P5, P6, P7, **P8**, **P9**. **Nada mais.** Se algo novo aparecer que exija
humano, ele entra aqui e a execução **continua** pelo resto.

### 4.D — Fecha só com cliente real `[O.10]`

- **D1** — uma assinatura real de ponta a ponta, com cartão do dono, cancelada em
  seguida. É o **único** passo que prova o `whsec_`.
- **D2** — restauração de backup testada **depois** de haver cliente real.
- **D3** — o cron de retenção configurado no host, e conferido.
- **D4** — as três validações que dependem de extrato real do Nubank
  (`docs/promocao-live.md §8`). ⚠️ Não bloqueiam o go-live; são conhecidas.

---

## 5. O plano

### O.2b — `core/db.mjs` sobre `pg`, e o portão que torna a O.3 segura `[P0]` (A3)

Mantenha **os mesmos nomes e a mesma semântica**, agora `async`:

```bash
grep -n "^export" src/core/db.mjs
# ErroDeBanco, abrir, verificarPragmas, transacao, emTransacao,
# verificarIntegridade, tabelasDeUsuario, tamanhoDoBancoBytes, fechar
```

- `transacao(db, fn)` toma um cliente do pool, `BEGIN`, roda, `COMMIT`/`ROLLBACK`,
  devolve num `finally` (regra 21, armadilha 60);
- os **3** `SAVEPOINT` viram `savepoint`/`release`, que existem igual;
- `verificarPragmas` e `verificarIntegridade` viram o da §4.B B2;
- `abrir()` deixa de receber caminho e passa a receber **schema de tenant**.

⛔ **E o portão da armadilha 58 nasce aqui**, antes das 284 conversões — ele é o
que as torna seguras. Um teste que varre `src/` procurando chamada de função
`async` sem `await` e sem `.then`.

⛔ **Confira `money.mjs` e `invariantes.mjs` antes de mexer neles** (§1.2): os
dois importam `node:sqlite` para checagem de tipo/limite, não para abrir banco.

**Portão:** `npm test` verde, com a saída colada, e o teste de concorrência da
armadilha 60 passando.

### O.3 — As 284 chamadas `[P0]` (A4, A5, A6) — a maior etapa

⛔ **UM ARQUIVO POR COMMIT, na ordem da §1.3**, do menor ao maior, com a suíte
daquele módulo verde antes de passar ao próximo. Comece por `src/app.mjs` (1) e
`src/core/exclusao.mjs` (1); termine em `transacoes.mjs` (20) e `faturas.mjs`
(33), que são os mais entrelaçados.

Em cada arquivo, os quatro acidentes:
`lastInsertRowid` → `RETURNING` (55) · `.changes` → `rowCount` (56) ·
`bigint` → string (52) · `await` esquecido (58).

⛔ **`transacoes.mjs` tem uma tarefa a mais:** `consultaFts` vira `consultaBusca`,
e a consulta passa por `util.sem_acento` **nos dois lados** (§0.4 mina 3). O teste
é o **comportamento prometido**: acha "Padaria do Zé" digitando `ze` **E**
digitando `zé`, com e sem acento, ignorando caixa. ⚠️ Cubra as **quatro**
combinações; duas falham hoje, e um teste que só cobre uma fica verde com a mina
aberta.

⚠️ Vigie a armadilha 59 em `importacao.mjs` (19) e `parcelamentos.mjs` (16): são
os dois laços que viram N viagens de rede. **O termômetro é a suíte em ~14 s.**

### O.4 — Provisionamento e migrations `[P1]` (A7, A8)

- `mkdir` vira `create schema`, via `util.schema_do_tenant` (armadilha 61);
- o executor de `core/migracoes.mjs` mantém o desenho (checksum, ordem,
  `_migrations`); muda o dialeto e o alvo;
- `npm run migrar:frota` itera **schemas**, não diretórios;
- ⛔ `drop schema` com nome completo e validado (armadilha 65);
- ⛔ **Conserte M-BL-01 aqui** se o executor novo não o matar sozinho:
  `npm run assinantes:contar` quebra porque `abrirRegistro` migra, e uma
  ferramenta de **contagem** é somente leitura por natureza.
- ✅ `FORMA_TENANT` já está em 56 — **não mexa**.

### O.5 — A camada HTTP no Vercel `[P1]` (A9)

⛔ **Não crie 103 arquivos de função.** Uma função só, catch-all por `rewrites`
(armadilha 50), que chama o roteador de `src/http/rotas.mjs` — ele já faz
dispatch, já tem as camadas de `seguranca.mjs`, e já está testado. O que muda é
o adaptador `Request`/`Response` ↔ o que `rotas.mjs` espera.

- resolva o limite de corpo **medindo** (armadilha 63) e corrija o comentário de
  `api/proxy.mjs:30`;
- `API_ORIGIN` deixa de existir: a API está na mesma origem;
- ⛔ confira o roteamento com `curl` em profundidade ≥ 3, **depois** do deploy de
  preview:
  ```bash
  for p in /api/estado /api/auth/estado /api/admin/login /api/a/b/c/d /admin; do
    printf "%-20s " "$p"; curl -s -o /dev/null -w "%{http_code}\n" -m 20 "$URL_PREVIEW$p"
  done
  ```

### O.6 — A suíte `[P1]` (A10)

**56 suítes; 30 tocam banco** (§1.2). Cada uma cria e destrói um **schema
temporário** no Postgres de **desenvolvimento**. ⛔ Nome do schema derivado do
nome da suíte + aleatório, e `drop schema … cascade` no teardown — **sempre**,
inclusive quando o teste falha.

⛔ **E aqui mora a armadilha 72 — leia antes de rodar a suíte inteira.**

E `tests/pg-schema.test.mjs` **deixa de ler o arquivo e passa a ler o banco** —
os seis itens nomeados no último caso dele viram testes de verdade:

```sql
select count(*) from information_schema.tables where table_schema='public';            -- 0
select table_schema,table_name from information_schema.columns
 where column_name='tenant_id' and table_schema like 'tenant\_%';                       -- vazio
select table_name,column_name,data_type from information_schema.columns
 where column_name like '%centavos%' and data_type <> 'bigint';                         -- vazio
```

Mais: `truncate audit_log` levanta exceção · a busca acha com e sem acento ·
`pg_typeof(v_saldos.saldo_centavos)` = `bigint`.

### O.7 — Ferramentas, backup e retenção `[P1]` (A11, A12)

As **8** de `src/ferramentas/`. `backup.mjs` deixa de copiar arquivo e passa a
`pg_dump --schema=tenant_<slug>`; `restaurarTenant` mantém a **ordem sagrada**
(confere, **depois** escreve); `varrer-retencao` passa a `drop schema` — a quinta
operação destrutiva, com as mesmas proteções.

⛔ **`pg_dump` NÃO está no PATH desta máquina** (P8, medido). Ordem de tentativa,
e **não pare em nenhuma**:

1. pedir o P8 ao humano e seguir com o resto da etapa;
2. **caminho alternativo medido:** um dump lógico em SQL escrito pelo próprio
   `pg` — consulta `information_schema` e gera `INSERT`s. Mais lento e mais
   frágil que `pg_dump`, e **tem de dizer isso no próprio arquivo**;
3. ⛔ o que **não** vale: declarar backup pronto sem ter restaurado nada.

⚠️ **Uma ferramenta de backup que nunca foi executada não é backup.** Execute cada
uma das 8 contra o banco de desenvolvimento, e **cole a saída**.

### O.8 — ADR-0061 e a documentação `[P1]` (A13)

- **ADR-0061**, registrando: a execução da M.0 e o que ela custou (B5), as minas
  e como foram fechadas, o desenho final da camada de dados, a **divisão
  dev/produção** (B4), e ⛔ **a correção da armadilha 67** — uma medição errada
  que atravessou uma fase inteira merece parágrafo próprio;
- **`README.md`:** ⛔ ele está **desatualizado de propósito** desde a O.2a, com um
  aviso no topo dizendo isso. A reescrita inteira é aqui: a promessa do modo
  local sai, a contagem de testes vira 818, a tabela de suítes fica bijetora;
- **`docs/schema.md`:** o schema Postgres;
- **`docs/admin.md`** e **`docs/promocao-live.md`:** o desenho novo, backup por
  `pg_dump`, cron de retenção sobre schemas;
- **`docs/backlog-fase-m.md`:** M-BL-01 e M-BL-03 fechados ou com a razão de
  continuarem abertos (M-BL-02 e M-BL-04 já estão fechados);
- **M-BL-03** decide-se aqui: declare a **faixa** de Node que se testa.

### O.8b — 🆕 Importação e anexos: decidir, registrar, executar `[P1]` (A14)

⛔ **Isto é a mina 5 da §0.4, e não pode chegar na O.9 sem decisão.** Duas
features do produto dependem de disco local e não sobrevivem ao serverless.

O que decidir, e registrar em **ADR-0062**:

- **onde os arquivos passam a viver.** As opções, e nenhuma é óbvia: `bytea` no
  próprio Postgres (não acrescenta dependência — **cabe na regra 8**), Vercel
  Blob ou Supabase Storage (os dois acrescentam SDK e **exigem revogar ou
  excepcionar a regra 8, com ADR explícito**);
- **se a importação ganha rota de upload** (multipart) no lugar da listagem de
  diretório. ⚠️ `GET /api/importar/arquivos` deixa de fazer sentido como está;
- **se o assistente do Telegram migra para webhook**, ou **sai do produto por
  ora**. ⚠️ Sair é resposta legítima e barata: ele nasce desligado, exige
  credencial, e nenhum assinante depende dele hoje.

⛔ **O portão `tests/local.test.mjs` reprova import de terceiro em `src/` fora do
`pg`.** Se a decisão acrescentar pacote, o ADR vem **antes** de afrouxar o
portão, e o portão passa a nomear o segundo pacote — nunca a virar lista aberta.

⚠️ **Se a decisão for grande demais para caber aqui, o caminho medido é
DESLIGAR:** faça as duas rotas responderem "indisponível nesta versão", com o ADR
dizendo por quê e o que volta depois. **Um produto que perde uma feature declarada
é honesto; um que a mantém quebrada em produção, não.**

### O.9 — Produção, sem promover ainda `[P1]` (A15)

Exige **P9, P4, P5, P6**. Se não existirem, faça o resto e nomeie na §9.3.

1. **Crie o projeto Supabase de PRODUÇÃO**, limpo, e aplique as migrations nele.
   ⛔ A partir daqui a regra 4 vale inteira para ele;
2. `vercel env add` para todas as variáveis; **conferir por nome**, nunca por
   valor. ⚠️ Exige P9 (`npm i -g vercel`);
3. deploy de **preview**, e as 103 rotas exercitadas;
4. o **primeiro admin** criado por `npm run admin:senha`, e o console aberto;
5. ⛔ **o ciclo de licença exercitado de ponta a ponta** no preview: assinante
   criado → plano definido → licença concedida → licença expirada → acesso
   recusado. É o que "usuários licenciados" quer dizer, e é software: **não deixe
   para o humano**;
6. o webhook do Stripe apontado, com `stripe_eventos` provando idempotência;
7. `GET /api/estado` conferido no deploy real: ⛔ `ambiente.node` e
   `ambiente.plataforma` **continuam ausentes** (ADR-0055).

### O.10 — O go-live `[exige P7]` (D1–D3)

1. ⛔ **peça a autorização explícita** (regra 12). Sem ela, pare **aqui e só
   aqui**, com todo o resto pronto;
2. `--prod`;
3. **uma assinatura real, com cartão do dono, cancelada em seguida** — o único
   passo que prova o `whsec_` (D1);
4. **backup e restauração testados com cliente real** (D2);
5. **cron de retenção** configurado e conferido (D3);
6. `docs/promocao-live.md` percorrido inteiro, item a item, com a saída guardada.

---

## 6. O que fica de fora, e por quê

- **Supabase Auth (GoTrue).** O app tem auth próprio, testado (ADR-0043). Uma
  migração de banco que também troca o login não tem como ser bissetada.
- **RLS.** Com isolamento por schema, é segunda cinta. Depois, com ADR.
- **Realtime, Storage, Edge Functions.** ⚠️ **Storage volta à mesa na O.8b** — se
  entrar, entra por ADR e revoga parte da regra 8.
- **Qualquer ORM.** Regra 8.
- **A exportação assinada** (a opção (iii) da M.0). Fase própria, ADR próprio.

---

## 7. Verificação executável

```bash
npm test 2>&1 | grep -E "^ℹ (tests|pass|fail|skipped)"
grep -rn "\.prepare(" src/ --include=*.mjs | wc -l        # tem de dar 0
grep -rln "node:sqlite" src/ tests/ *.mjs | wc -l         # tem de dar 0
grep -rn "https://api\." src/ --include=*.mjs | wc -l     # continua 3
grep -rn "X-Token\|x-token" src/ --include=*.mjs | wc -l  # continua 0 (regra 22)
node -e "console.log(JSON.stringify(require('./package.json').dependencies))"
node -e "import('./src/http/api.mjs').then(m=>console.log(m.ROTAS.length))"  # 103
node -e "import('./src/core/tenant.mjs').then(m=>console.log(m.FORMA_TENANT.source))"
```

```sql
select count(*) from information_schema.tables where table_schema='public';   -- 0
select table_schema,table_name from information_schema.columns
 where column_name='tenant_id' and table_schema like 'tenant\_%';             -- vazio
select table_name,column_name,data_type from information_schema.columns
 where column_name like '%centavos%' and data_type <> 'bigint';               -- vazio
```

```bash
curl -s "https://<ref>.supabase.co/rest/v1/admins?select=*" \
  -H "apikey: <publicável>" -H "Accept-Profile: registro"    # PGRST106
```

---

## 8. Como reportar

Ao fim de **cada etapa** (O.2b … O.10), nesta ordem:

1. o que mudou, em uma frase;
2. **a saída do `npm test`, colada**, com toda falha explicada;
3. o comando que prova a etapa;
4. o que foi para o backlog.

⛔ **Nunca escreva "pronto", "funcionando" ou "verificado" sem a saída do comando
ao lado.** Se um passo foi pulado, diga que foi pulado e por quê.

---

## 9. Definition of Done

### 9.1 Do software — tudo verificável por comando

- [ ] `grep -rn "\.prepare(" src/` devolve **0**
- [ ] `grep -rln "node:sqlite" src/ tests/ *.mjs` devolve **0**
- [ ] os **17** `lastInsertRowid` e os **14** `.changes` conferidos um a um
- [ ] os **40** `transacao()` sobre pool, com `finally` que devolve o cliente
- [ ] as **56** suítes verdes contra Postgres, **zero falhas**
- [ ] as **8** ferramentas **executadas**, com a saída colada
- [ ] as **103** rotas respondendo no preview, conferidas em profundidade ≥ 3
- [x] o modo local removido, e nenhum texto do produto prometendo o contrário
- [ ] a busca acha "Padaria do Zé" digitando `ze` **e** digitando `zé` — as
      **quatro** combinações da §0.4 cobertas
- [ ] M-BL-01 e M-BL-03 fechados ou justificados
- [ ] ADR-0061 escrito, **com a divisão dev/produção e a correção da armadilha 67**
- [ ] 🆕 ADR-0062 escrito, e **importação/anexos decididos** (O.8b)
- [ ] 🆕 `README.md` reescrito — hoje ele carrega um aviso de desatualizado

### 9.2 Das invariantes — cada uma com o comando

- [ ] zero tabelas do produto em `public`
- [ ] zero colunas `tenant_id` em schema de tenant
- [ ] zero colunas de centavos fora de `bigint`
- [ ] zero FK entre `registro.admins` e `usuarios`
- [ ] `PGRST106` para o schema do produto
- [ ] `dependencies` **exatamente** `{ pg }` — ou, se a O.8b revogar, exatamente
      os pacotes que o ADR-0062 nomear
- [ ] as três URLs de `https://api.` continuam **três**
- [ ] `FORMA_TENANT` em **56**, e os dois lados concordando
- [ ] `tests/observabilidade.test.mjs` verde
- [ ] 🆕 `X-Token` continua não abrindo nada (regra 22)
- [ ] 🆕 nenhum caminho de disco em resposta (regra 23)
- [ ] nenhum segredo versionado — e `DATABASE_URL` **nunca** commitado
- [ ] `ambiente.node` e `ambiente.plataforma` ausentes de `/api/estado`

### 9.3 Do que depende de gente — nomeado, com quem faz

- [x] **P1, P2, P3** — resolvidos (19–20/08/2026)
- [ ] **P8** — `pg_dump`/`psql` no PATH
- [ ] **P9** — Vercel CLI instalada
- [ ] **P4, P5, P6, P7** — Stripe live, Payment Link, DNS curinga, autorização
- [ ] D1 — assinatura real de ponta a ponta, cartão do dono, cancelada
- [ ] D2 — restauração testada com cliente real
- [ ] D3 — cron de retenção configurado **e reconferido**
- [ ] D4 — as três validações do extrato Nubank (não bloqueiam)
- [ ] ⛔ **produção NÃO promovida sem P7** (regra 12)

---

## 10. A ordem, em uma linha

~~**O.1**~~ ✅ → ~~**O.2a**~~ ✅ → **O.2b** (a costura) → **O.3** (as 284, um
arquivo por commit) → **O.4** (provisionamento) → **O.5** (HTTP) → **O.6**
(suíte) → **O.7** (ferramentas) → **O.8** (docs) → **O.8b** (importação/anexos)
→ **O.9** (produção sem promover) → **O.10** (go-live).

⛔ **Não pule a O.2b.** Sem `db.mjs` sobre `pg` e sem o portão da armadilha 58, a
O.3 inteira vira 284 conversões que ninguém consegue verificar.

⛔ **E não pare entre elas.** O único ponto onde parar é legítimo é a O.10 sem P7.
Todo o resto: contorne pelo caminho medido (§3.12) e siga.
