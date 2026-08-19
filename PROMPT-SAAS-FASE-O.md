# PROMPT — yFinnance SaaS, Fase O: TERMINAR. Do `node:sqlite` ao primeiro assinante pagante.

> Execute este documento inteiro, na ordem, **sem parar**. Ele é auto-contido.
> **Todo número aqui foi medido em 19/08/2026, com o comando ao lado — refaça-os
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
> ⚠️ **Por que existe uma Fase O se a Fase N se declarou a última.** Porque ela
> estava errada, e o motivo é instrutivo: supôs que o pré-voo humano estaria
> feito antes de a execução começar, e ele não estava. A execução parou na N.2
> por falta de um Postgres de desenvolvimento — não por falta de plano. **A lição
> virou a §0.1 deste documento:** o banco de trabalho agora é um fato verificado
> por comando, não uma suposição.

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
git log --oneline -6
```

```
bca179b docs(estado-final): as contagens estavam paradas no ADR-0057 — 91 rotas viraram 103
363c6ff fix(tenant): o teto do slug era do DNS e passa a ser do Postgres — 63 -> 56
600a18b fix(teste): o teardown do entrypoint esperava 400 ms pelo que devia esperar por evento
52bc980 fix(http): o 413 esperava o cliente parar de escrever — a corrida do M-BL-02, fechada
173cbe2 feat(pg): a única dependência do projeto, e o portão que a mantém única (N.1)
6a28be2 docs: prompt da Fase N
```

### 0.1 ⛔ O PRÉ-VOO — o que só um humano faz, e o que JÁ ESTÁ FEITO

⚠️ **Esta seção encolheu**, e a razão é o aviso lá em cima: a Fase N travou
porque tratou o pré-voo como suposição. Aqui cada item tem **estado medido**.

| # | o quê | estado |
|---|---|---|
| **P1** | **Um Postgres de trabalho** | ✅ **RESOLVIDO** — decisão do dono, 19/08/2026: o projeto Supabase que existe vira o banco de **desenvolvimento**. Ver §0.2. |
| **P2** | **A senha do Postgres**, em `.env` local como `DATABASE_URL` | ⛔ **PENDENTE** — painel Supabase → Settings → Database. Segredo de primeira ordem; só o dono o lê. |
| **P3** | **Autorização para `npm i pg`** | ✅ **FEITO** — `pg@8.23.0`, versão fixa, commit `173cbe2`. |
| **P4** | **As três chaves live do Stripe** em `vercel env add` | ⛔ **PENDENTE** — só na O.9. |
| **P5** | **O Payment Link em modo assinatura** | ⛔ **PENDENTE** — só na O.9. |
| **P6** | **DNS curinga + certificado curinga** para `*.<domínio>` | ⛔ **PENDENTE** — só na O.9. |
| **P7** | **Autorização explícita para promover a produção** (`--prod`) | ⛔ **PENDENTE** — só na O.10. |

⚠️ **P2 basta para a execução ir da O.1 até a O.8 sem parar.** P4, P5 e P6 só são
necessários na O.9; P7 só na O.10. Se não existirem quando a execução chegar lá,
**faça tudo que não depende deles, deixe os itens nomeados na §9.3, e siga** —
nunca pare esperando.

⛔ **A forma do `DATABASE_URL`, e as duas portas.** O Supabase oferece dois
endereços, e escolher errado custa uma sessão de diagnóstico (armadilha 54):

```
# pooler em modo TRANSAÇÃO — porta 6543. É este que a função do Vercel usa.
postgresql://postgres.<ref>:<senha>@<host-do-pooler>:6543/postgres

# conexão direta / sessão — porta 5432. Só para migration e pg_dump.
postgresql://postgres:<senha>@db.<ref>.supabase.co:5432/postgres
```

⛔ **Copie os dois do painel; não os monte de cabeça.** Guarde como
`DATABASE_URL` (6543) e `DATABASE_URL_SESSAO` (5432).

⛔ **NENHUM destes valores entra no repositório, em log, em mensagem de commit ou
numa resposta.** Placeholder sempre. A chave **publicável** (`sb_publishable_…`)
é a única que pode aparecer: ela é feita para ir ao navegador.

### 0.2 O que JÁ FOI DECIDIDO — não relitigue

- 🆕 ⛔ **O projeto Supabase `qogpfhaeqlgznkrwanjl` é o banco de
  DESENVOLVIMENTO.** Decisão do dono em 19/08/2026. O projeto de **produção**
  será criado depois, limpo, e a promoção acontece na O.9/O.10.

  ⚠️ **Isto revoga em parte a regra 4 e a N.6 da Fase N**, que diziam "nunca
  contra produção" — porque este projeto **deixou de ser produção**. E a
  revogação é segura por um fato **medido**, não por conveniência:

  ```sql
  select (select count(*) from registro.assinantes)     as assinantes      -- 0
       , (select count(*) from registro.admins)         as admins          -- 0
       , (select count(*) from registro.stripe_eventos) as eventos_stripe; -- 0
  ```

  ⛔ **Refaça essa medição antes da primeira escrita.** Se qualquer uma delas não
  for 0, **pare**: alguém pôs dado real ali, e a premissa desta fase caiu.

  ⛔ **No instante em que o projeto de produção existir, a regra 4 volta inteira
  para ele.** Registre a divisão no ADR-0061 (O.8), senão ela vira folclore.
- ⛔ **O modo local MORRE** (ADR-0060 §1). A exportação assinada é fase futura,
  com ADR próprio. **Não reabra.**
- ⛔ **`pg` e mais nada.** Nenhum ORM, nenhum utilitário de data, de validação ou
  de log (ADR-0060 §5). O portão já existe e é EXATO.
- ⛔ **Datas continuam `text`; flags continuam 0/1 em `smallint`.** As duas
  contrariam a tabela de tradução da Fase M **de propósito**, e o motivo está no
  cabeçalho de `src/migrations-pg/tenant/001-inicial.sql`. Não "conserte".
- ⛔ **Isolamento por SCHEMA**, nunca por coluna `tenant_id` (ADR-0041, ADR-0060).
- ⛔ **Supabase Auth e RLS ficam de fora** (ADR-0060 §6).

### 0.3 O que JÁ FOI FEITO — não refaça

**(a) O roteamento do Vercel** foi corrigido (`83813c4`): catch-all por
`rewrites`, arquivo `api/proxy.mjs`. O 503 é a função dizendo `API_ORIGIN não
está configurada` — estado correto enquanto não há backend.

```bash
node -e "const c=require('./vercel.json');console.log(JSON.stringify(c.rewrites))"
# [{"source":"/api/(.*)","destination":"/api/proxy"}]
```

**(b) O projeto Supabase existe, e está VAZIO de dado de cliente.**

| | |
|---|---|
| ref | `qogpfhaeqlgznkrwanjl` · região `sa-east-1` |
| URL | `https://qogpfhaeqlgznkrwanjl.supabase.co` |
| Postgres | **17.6** |
| papel | 🆕 **desenvolvimento** (§0.2) |

**(c) As extensões já estão instaladas** — e a Fase N dizia que `unaccent` não
estava. Medido:

```sql
select extname, extversion from pg_extension order by 1;
-- pg_stat_statements 1.11 | pgcrypto 1.3 | plpgsql 1.0
-- supabase_vault 0.3.1 | unaccent 1.1 | uuid-ossp 1.1
```

**(d) O schema está aplicado e conferido.**

```sql
select
 (select count(*) from information_schema.tables where table_schema='public'),           -- 0
 (select count(*) from information_schema.tables where table_schema='registro'
    and table_type='BASE TABLE'),                                                         -- 5
 (select count(*) from information_schema.tables where table_schema='tenant_modelo'
    and table_type='BASE TABLE'),                                                         -- 20
 (select count(*) from information_schema.views  where table_schema='tenant_modelo'),     -- 4
 (select count(*) from pg_indexes where schemaname='tenant_modelo'
    and indexname like 'idx_%');                                                          -- 35
```

E as três funções de `util` existem: `schema_do_tenant`, `sem_acento`,
`slug_valido`.

**(e) A Fase N.1 fechou inteira**, e com ela:

- `pg@8.23.0` instalado, **versão fixa**;
- o portão de dependência **apertado**, não apagado: `dependencies` tem de ser
  exatamente `{ pg }`, `devDependencies` vazio, e **nenhum import de pacote de
  terceiro em `src/` além do `pg`** — medido por varredura de especificadores, o
  que substituiu a asserção de `node_modules` por uma mais forte;
- **M-BL-02 fechado** (o 413 intermitente). A causa não era carga, era **ORDEM**;
- **M-BL-04 fechado** (achado no processo): o teardown esperava 400 ms onde devia
  esperar o evento `exit`.

**(f) A §0.4 mina 1 está FECHADA** (`363c6ff`): `FORMA_TENANT` foi de 63 para
**56**, e o portão afirma que os dois lados **concordam** — não que cada um vale
56 separadamente.

```bash
node -e "import('./src/core/tenant.mjs').then(m=>console.log(m.FORMA_TENANT.source))"
# ^[a-z0-9][a-z0-9-]{2,55}$
```

**(g) `docs/estado-final.md`** teve as contagens corrigidas: 91 → **103** rotas,
56 → **60** ADRs, alcance de `fs` **remedido** (16 de 103).

### 0.4 ⛔ AS MINAS — uma fechada, duas abertas

1. ✅ **`max_identifier_length` = 63 BYTES, e trunca em SILÊNCIO** — **FECHADA**
   (item (f)). O que fica é a vigilância: alargar `FORMA_TENANT` **ou**
   `util.slug_valido` sem o outro reprova o portão.

   ```sql
   select ('tenant_'||repeat('a',56)||'b')::name = ('tenant_'||repeat('a',56)||'c')::name; -- t (57 colide)
   select ('tenant_'||repeat('a',55)||'b')::name = ('tenant_'||repeat('a',55)||'c')::name; -- f (56 não)
   ```

2. ⛔ **`before delete for each row` NÃO dispara em `TRUNCATE`.** Já corrigido no
   schema com `trg_audit_sem_truncate`. **ABERTA como regra permanente:** ao
   criar QUALQUER tabela append-only nova, o trigger de TRUNCATE vem junto.

3. ⛔ **A busca precisa de `util.sem_acento` nos DOIS lados** — **ABERTA**, e é a
   O.3, em `transacoes.mjs`.

   🆕 ⚠️ **A Fase N descreveu esta mina ERRADO, e o erro importa.** Ela afirmava
   que `to_tsquery('simple','zé:*')` devolve 0 linhas. Não devolve — com índice
   CRU, acento casa com acento. Medido, as quatro combinações:

   ```sql
   with t as (select 'Padaria do Zé'::text as d)
   select
     (select to_tsvector('simple', d) @@ to_tsquery('simple','zé:*') from t),                  -- t
     (select to_tsvector('simple', d) @@ to_tsquery('simple','ze:*') from t),                  -- f  ⛔
     (select to_tsvector('simple', util.sem_acento(d)) @@ to_tsquery('simple','zé:*') from t), -- f  ⛔
     (select to_tsvector('simple', util.sem_acento(d))
             @@ to_tsquery('simple', util.sem_acento('zé:*')) from t);                         -- t
   ```

   ⛔ **São DUAS combinações que falham, não uma**, e a segunda dói mais na
   prática: índice cru e usuário digitando `ze` **sem** acento — o caso normal de
   quem tem pressa. A regra é **`util.sem_acento` nos dois lados**; o schema já
   faz a metade dele (`transacoes.busca`), falta o JS.

---

## 1. O baseline, medido

```bash
npm test 2>&1 | grep -E "^ℹ (tests|pass|fail)"
```

```
ℹ tests 818
ℹ pass 818
ℹ fail 0
```

⚠️ **Zero falhas, inclusive a ambiental** — ela deixou de existir na N.1, porque
o portão que a causava foi reescrito. ⛔ **Se a sua primeira rodada não der
818/0, pare e descubra por quê antes de escrever qualquer linha.**

### 1.1 Inventário

| | | comando |
|---|---:|---|
| suítes de teste | **55** | `ls tests/*.test.mjs \| wc -l` |
| arquivos `.mjs` em `src/` | **53** | `find src -name '*.mjs' \| wc -l` |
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
| arquivos com `node:sqlite` | **7** | `grep -rln "node:sqlite" src/ tests/ *.mjs \| wc -l` |
| **suítes que tocam banco** | 🆕 **30** | `grep -rlnE "prepararBanco\|src/core/db\.mjs" tests/*.test.mjs \| wc -l` |

🆕 ⚠️ **A contagem de suítes que tocam banco está errada há DUAS fases.** A Fase M
disse 27, a Fase N "corrigiu" para 26, e as duas mediram a coisa errada — uma
contava o helper `tests/ajuda.mjs`, a outra contava só quem importa `node:sqlite`
diretamente (que são **2**). O número que importa é quem **abre banco**: por
`prepararBanco` (21) ou por `src/core/db.mjs` (25), união **30**. É a armadilha
44 pela terceira vez seguida, no mesmo campo.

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
   lista do próprio banco para provar. Os dois portões continuam verdes.
3. Nenhum total derivado de outro total (regra 9).

### 2.2 Dados

4. **Nunca altere `.env`, backup ou credencial.** Teste usa **schema temporário**,
   criado e destruído pelo próprio teste, no banco de **desenvolvimento**.
   🆕 ⛔ E quando o projeto de produção existir, **esta regra volta inteira para
   ele**: nada de teste toca produção, nunca.
5. **Nenhum dado financeiro real.** Fixture sintética. Não peça extrato.
6. ⛔ **CINCO operações destroem dado de cliente sem volta:**
   - `restaurarTenant` — confere, **depois** escreve. Nunca invertido;
   - `varrerRetencao(…, { aplicar: true })` — **N** assinantes numa chamada;
   - `DELETE /api/assinante`;
   - `npm run assinante:excluir`;
   - **`drop schema tenant_<slug> cascade`** — o equivalente de apagar o
     diretório do cliente.

   Todas: modo seco por default, saída guardada, confirmação por texto.
7. ⚠️ **Use sempre `--` antes de `--aplicar`** no `npm run`. Sem ele o npm engole
   a flag em silêncio e o comando cai em modo seco **sem avisar**.

### 2.3 Dependências

8. **UM pacote, e é o `pg`.** Nenhum ORM (Prisma, Drizzle, Knex) sem ADR próprio:
   um ORM esconde o SQL que as regras 1, 3 e 9 existem para vigiar. Nem
   utilitário de data, nem de validação, nem de log. Nem "só para teste".
   ⛔ O portão já é EXATO — **não o afrouxe para acomodar nada**.

### 2.4 Rede

9. A lista de saídas HTTP é fechada, e são **três**:
   ```bash
   grep -rn "https://api\." src/ --include=*.mjs
   # ia.mjs → api.anthropic.com | stripe.mjs → api.stripe.com | telegram.mjs → api.telegram.org
   ```
   🆕 O Postgres é a **quarta** saída, de outra natureza (TCP, não HTTP): portão
   **separado**, que exige o host vindo de ambiente e **nunca literal no código**.
   ⛔ Não relaxe o portão das três para acomodar a quarta.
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
    **sempre verdadeiro**. ⛔ **Portão obrigatório na O.2:** um teste que varre
    `src/` procurando chamada de função `async` sem `await` e sem `.then`, e
    `node --throw-deprecation` para não engolir rejeição.
59. ⛔ **`for (const x of linhas)` com `await` dentro de `transacao()` serializa o
    que era instantâneo.** No SQLite as 284 chamadas custavam microssegundos;
    cada `await` agora é uma ida ao São Paulo. Um laço de 500 parcelas vira 500
    viagens. **Use `INSERT … SELECT` ou multi-VALUES**, e meça.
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
    (`LIMITE_CORPO`). O comentário de `api/proxy.mjs` diz **4,5 MB**, que é número
    velho. Descubra qual manda **medindo**, e corrija o comentário.
64. ⛔ **Cold start com pool cria conexão por invocação e estoura o limite do
    Postgres.** O pool é módulo-global e reaproveitado entre invocações (Fluid
    Compute reusa a instância). `max` do pool baixo, e o pooler na 6543.
65. ⛔ **`drop schema … cascade` com `search_path` errado apaga o schema errado.**
    Sempre nome completo e validado, nunca relativo, nunca `current_schema()`.
66. ✅ **O portão intermitente do 413** — **FECHADO** na N.1 (M-BL-02).

### 3.3 🆕 Armadilhas 67 a 72 — as desta fase, medidas

67. ⛔ **Virar os defaults de `modo` PENDURA a suíte inteira.** Medido: trocar
    `modo = LOCAL` por `modo = HOSPEDADO` em `src/app.mjs:134` e
    `src/http/seguranca.mjs:193` faz `npm test` estourar **10 minutos sem
    terminar**. ⚠️ E a sondagem oposta engana: forçar `lerModo()` a devolver
    `HOSPEDADO` quebra **um** teste só, o que faz a remoção do modo local parecer
    trivial. **Não é.** O peso está nos defaults, e a O.2a existe por isso.
68. ⛔ **Um número mágico no lugar do fato que interessa** — a classe que
    produziu M-BL-02 **e** M-BL-04 na mesma sessão. `setTimeout(400)` esperando um
    processo morrer; `reject` imediato no lugar de esperar o `end`. ⚠️ Ao
    converter para `pg`, esta classe **volta com força**: toda espera passa a ser
    de rede. Espere o **evento**, nunca o relógio.
69. ⛔ **`grep` com aspas erradas devolve 0 e parece resposta.** Medido nesta
    sessão: `grep -rln "from '\.\./src/core/db\.mjs'"` devolveu `No such file or
    directory` e **0**, e 0 é exatamente o que se esperaria de uma varredura
    limpa. ⛔ **Toda contagem de 0 exige um controle positivo** — rode o mesmo
    padrão contra algo que você sabe que existe.
70. ⛔ **O `.env` NÃO EXISTE nesta máquina** (`ls -a | grep '^\.env$'` → vazio);
    só há `.env.example`. Quem supuser que ele existe vai debugar uma conexão
    ausente achando que é rede.
71. ⛔ **Arquivos com fim de linha MISTO.** `src/http/rotas.mjs` tem CRLF e LF no
    mesmo arquivo. Substituição por regex ancorada em `\n` falha em silêncio e
    parece "padrão não encontrado". Use `\r?\n` sempre.
72. ⛔ **`max_connections` é 60, e a suíte tem 30 suítes que abrem banco.**
    Medido:

    ```sql
    select setting from pg_settings where name = 'max_connections';   -- 60
    ```

    O runner do Node roda as suítes **em paralelo**. 30 suítes × um pool de
    `max: 2` já são 60 — o teto inteiro —, e o Supabase reserva parte dele para
    uso interno. ⚠️ O sintoma **não** é "sem conexões": é `timeout exceeded when
    trying to connect`, ou suítes que falham em rodadas alternadas e passam
    isoladas. Ou seja, **ele se parece exatamente com o flake que a N.1 acabou
    de matar**, e vai ser lido como "deve ser aquilo de novo".

    Contramedidas, nesta ordem: pool de teste com `max: 1`; `--test-concurrency`
    limitado; e o pooler na **6543**, que multiplexa. ⛔ Meça as conexões vivas
    durante a rodada antes de culpar o código:

    ```sql
    select count(*) from pg_stat_activity where usename = current_user;
    ```

---

## 4. O MAPA COMPLETO DO QUE RESTA

Quatro listas. **Nada fora delas, e nada delas fica para trás.**

### 4.A — Software `[o agente faz, e é a maior parte]`

| # | o quê | etapa |
|---|---|---|
| A1 | a conexão: `DATABASE_URL`, pool módulo-global, portão da 4ª saída | O.1 |
| A2 | **o modo local removido** — a M.0 foi decidida e **não executada** | O.2 |
| A3 | `core/db.mjs` reescrito sobre `pg`: pool, `transacao`, `SAVEPOINT` | O.2 |
| A4 | **284 chamadas** convertidas, em **30** arquivos, um commit por arquivo | O.3 |
| A5 | os **17** `lastInsertRowid` e os **14** `.changes`, um a um | O.3 |
| A6 | a busca com `util.sem_acento` **nos dois lados** | O.3 |
| A7 | executor de migrations em Postgres | O.4 |
| A8 | provisionamento: `create schema` via `util.schema_do_tenant` | O.4 |
| A9 | **103 rotas** na função do Vercel, uma função só | O.5 |
| A10 | **55 suítes** contra o Postgres de desenvolvimento | O.6 |
| A11 | **8 ferramentas** funcionando, e **executadas** | O.7 |
| A12 | backup/restauração por `pg_dump --schema` | O.7 |
| A13 | ADR-0061 e a documentação inteira | O.8 |
| A14 | o console de admin e a **licença** exercitados de ponta a ponta | O.9 |

### 4.B — O que já foi decidido e agora se EXECUTA

- **B1 — o modo local morre.** Saem `servidor.mjs` (195 linhas), `iniciar.bat`, o
  token por inicialização, e as promessas de `README.md:11` e
  `src/web/index.html:47`. ⚠️ `src/core/modo.mjs` some ou vira constante — mas
  ⛔ **as cinco camadas de `seguranca.mjs` NÃO somem**: elas passam a ter um modo
  só, e o portão que as mede é **reescrito, não apagado**.
- **B2 — `verificarPragmas` e `verificarIntegridade`** não têm equivalente. O que
  os substitui: `/api/estado` afirma **conectividade, versão do schema aplicado e
  ausência de migration pendente**. Três fatos conferíveis.
- **B3 — "um processo por volume" (ADR-0056 §1) deixa de valer.** É o único ganho
  da migração inteira. Registre-o.
- 🆕 **B4 — a divisão dev/produção** (§0.2) entra no ADR-0061: qual projeto é
  qual, o que cada um pode receber, e quando a regra 4 volta inteira.

### 4.C — Humano `[§0.1]`

P2, P4, P5, P6, P7. **Nada mais.** Se algo novo aparecer que exija humano, ele
entra aqui e a execução **continua** pelo resto.

### 4.D — Fecha só com cliente real `[O.10]`

- **D1** — uma assinatura real de ponta a ponta, com cartão do dono, cancelada em
  seguida. É o **único** passo que prova o `whsec_`.
- **D2** — restauração de backup testada **depois** de haver cliente real.
- **D3** — o cron de retenção configurado no host, e conferido.
- **D4** — as três validações que dependem de extrato real do Nubank
  (`docs/promocao-live.md §8`). ⚠️ Não bloqueiam o go-live; são conhecidas.

---

## 5. FASE O — o plano

### O.1 — A conexão `[P0]` (A1)

⛔ **Antes de qualquer linha:** refaça a medição da §0.2 (0 assinantes, 0 admins,
0 eventos). Se não for 0, pare.

1. `.env` criado a partir de `.env.example` (ele **não existe** — armadilha 70),
   com `DATABASE_URL` (6543) e `DATABASE_URL_SESSAO` (5432). **Exige P2.**
   ⛔ `.env` está no `.gitignore`; confirme antes de escrever nele.
2. `src/core/conexao.mjs`: pool **módulo-global** (armadilha 64), `max` baixo,
   host **sempre de ambiente** (regra 9). ⛔ Nenhum host literal no código.
3. **Portão da quarta saída:** um teste que afirma que nenhum arquivo de `src/`
   traz host de Postgres literal, e que o portão das três URLs `https://api.`
   continua valendo **3**.
4. Um teste de fumaça: conecta, `select 1`, fecha. ⛔ Ele **pula com aviso** se
   `DATABASE_URL` não estiver definida — nunca reprova por ausência de segredo,
   senão a suíte vira refém do `.env` de cada máquina.

**Portão:** `npm test` verde, e o de fumaça **passando de verdade** (não pulado)
na sua máquina, com a saída colada.

### O.2 — O modo local morre, e a costura nasce `[P0]` (A2, A3)

**Primeiro remova, depois construa.**

**O.2a — a remoção.** `servidor.mjs`, `iniciar.bat`, o token por inicialização,
`src/core/modo.mjs`, e os textos de `README.md:11` e `src/web/index.html:47`.

⛔ **Armadilha 67: isto NÃO é trocar dois defaults.** Trocar `modo = LOCAL` por
`HOSPEDADO` em `app.mjs:134` e `seguranca.mjs:193` **pendura a suíte por mais de
10 minutos**. O trabalho real é o arranque dos testes: quem hoje sobe um servidor
local sem `hosts`, sem origem e sem token passa a precisar de configuração
hospedada. Faça **suíte por suíte**, não de uma vez.

Os arquivos que citam o modo local têm de continuar com portão:
```bash
grep -rln "servidor.mjs\|token por aba\|#token=\|ehHospedado\|lerModo" src/ tests/ *.mjs
```
⚠️ **`seguranca.mjs` fica mais simples, não menos rigorosa.** Com a API na mesma
origem, o `SameSite=Strict` e a allowlist de `Host` **melhoram** — confira, não
presuma.

**O.2b — `core/db.mjs`.** Mantenha **os mesmos nomes e a mesma semântica**, agora
`async`:
```bash
grep -n "^export" src/core/db.mjs
# ErroDeBanco, abrir, verificarPragmas, transacao, emTransacao,
# verificarIntegridade, tabelasDeUsuario, tamanhoDoBancoBytes, fechar
```
- `transacao(db, fn)` toma um cliente do pool, `BEGIN`, roda, `COMMIT`/`ROLLBACK`,
  devolve num `finally` (regra 21, armadilha 60);
- os **3** `SAVEPOINT` viram `savepoint`/`release`, que existem igual;
- `verificarPragmas` e `verificarIntegridade` viram o da §4.B B2.

⛔ **E o portão da armadilha 58 nasce aqui**, antes das 284 conversões — ele é o
que as torna seguras.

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
combinações da §0.4 — duas delas falham hoje, e um teste que só cobra uma fica
verde com a mina aberta.

⚠️ Vigie a armadilha 59 em `importacao.mjs` (19) e `parcelamentos.mjs` (16): são
os dois laços que viram N viagens de rede.

### O.4 — Provisionamento e migrations `[P1]` (A7, A8)

- `mkdir` vira `create schema`, via `util.schema_do_tenant` (armadilha 61);
- o executor de `core/migracoes.mjs` mantém o desenho (checksum, ordem,
  `_migrations`); muda o dialeto e o alvo;
- `npm run migrar:frota` itera **schemas**, não diretórios;
- ⛔ `drop schema` com nome completo e validado (armadilha 65);
- ⛔ **Conserte M-BL-01 aqui** se o executor novo não o matar sozinho:
  `npm run assinantes:contar` quebra porque `abrirRegistro` migra, e uma
  ferramenta de **contagem** é somente leitura por natureza.
- ✅ `FORMA_TENANT` já está em 56 — **não mexa** (§0.3 item (f)).

### O.5 — A camada HTTP no Vercel `[P1]` (A9)

⛔ **Não crie 103 arquivos de função.** Uma função só, catch-all por `rewrites`
(armadilha 50), que chama o roteador de `src/http/rotas.mjs` — ele já faz
dispatch, já tem as 5 camadas de `seguranca.mjs`, e já está testado. O que muda é
o adaptador `Request`/`Response` ↔ o que `rotas.mjs` espera.

- resolva o limite de corpo **medindo** (armadilha 63) e corrija o comentário;
- `API_ORIGIN` deixa de existir: a API está na mesma origem;
- ⛔ confira o roteamento com `curl` em profundidade ≥ 3, **depois** do deploy de
  preview:
  ```bash
  for p in /api/estado /api/auth/estado /api/admin/login /api/a/b/c/d /admin; do
    printf "%-20s " "$p"; curl -s -o /dev/null -w "%{http_code}\n" -m 20 "$URL_PREVIEW$p"
  done
  ```

### O.6 — A suíte `[P1]` (A10)

**55 suítes; 30 tocam banco** (§1.2). Cada uma cria e destrói um **schema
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

⛔ **`pg_dump` NÃO está no PATH desta máquina** (medido). Resolva isso como parte
da etapa — sem ele, backup é promessa.

⚠️ **Uma ferramenta de backup que nunca foi executada não é backup.** Execute cada
uma das 8 contra o banco de desenvolvimento, e **cole a saída**.

### O.8 — ADR-0061 e a documentação `[P1]` (A13)

- **ADR-0061**, registrando: a execução da M.0, as três minas e como foram
  fechadas, o que a §4.B custou, o desenho final da camada de dados, e 🆕 **a
  divisão dev/produção** (B4);
- **`README.md`:** a promessa do modo local sai; a tabela de suítes fica bijetora;
- **`docs/schema.md`:** o schema Postgres;
- **`docs/admin.md`** e **`docs/promocao-live.md`:** o desenho novo, backup por
  `pg_dump`, cron de retenção sobre schemas;
- **`docs/backlog-fase-m.md`:** M-BL-01 e M-BL-03 fechados ou com a razão de
  continuarem abertos (M-BL-02 e M-BL-04 já estão fechados);
- **M-BL-03** decide-se aqui: declare a **faixa** de Node que se testa, em vez de
  deixá-la aberta para cima por inércia.

### O.9 — Produção, sem promover ainda `[P1]` (A14)

Exige **P4, P5, P6**. Se não existirem, faça o resto e nomeie na §9.3.

1. 🆕 **Crie o projeto Supabase de PRODUÇÃO**, limpo, e aplique as migrations
   nele. ⛔ A partir daqui a regra 4 vale inteira para ele;
2. `vercel env add` para todas as variáveis; **conferir por nome**, nunca por
   valor;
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
- **Realtime, Storage, Edge Functions.** Nada disso é necessário.
- **Qualquer ORM.** Regra 8.
- **A exportação assinada** (a opção (iii) da M.0). Fase própria, ADR próprio.

---

## 7. Verificação executável

```bash
npm test 2>&1 | grep -E "^ℹ (tests|pass|fail)"
grep -rn "\.prepare(" src/ --include=*.mjs | wc -l        # tem de dar 0
grep -rln "node:sqlite" src/ tests/ *.mjs | wc -l         # tem de dar 0
grep -rn "https://api\." src/ --include=*.mjs | wc -l     # continua 3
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

Ao fim de **cada etapa** (O.1 … O.10), nesta ordem:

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
- [ ] as **55** suítes verdes contra Postgres, **zero falhas**
- [ ] as **8** ferramentas **executadas**, com a saída colada
- [ ] as **103** rotas respondendo no preview, conferidas em profundidade ≥ 3
- [ ] o modo local removido, e nenhum texto do produto prometendo o contrário
- [ ] a busca acha "Padaria do Zé" digitando `ze` **e** digitando `zé` — as
      **quatro** combinações da §0.4 cobertas
- [ ] M-BL-01 e M-BL-03 fechados ou justificados
- [ ] ADR-0061 escrito, **com a divisão dev/produção**

### 9.2 Das invariantes — cada uma com o comando

- [ ] zero tabelas do produto em `public`
- [ ] zero colunas `tenant_id` em schema de tenant
- [ ] zero colunas de centavos fora de `bigint`
- [ ] zero FK entre `registro.admins` e `usuarios`
- [ ] `PGRST106` para o schema do produto
- [ ] `dependencies` **exatamente** `{ pg }`
- [ ] as três URLs de `https://api.` continuam **três**
- [ ] `FORMA_TENANT` em **56**, e os dois lados concordando
- [ ] `tests/observabilidade.test.mjs` verde
- [ ] nenhum segredo versionado — e `DATABASE_URL` **nunca** commitado
- [ ] `ambiente.node` e `ambiente.plataforma` ausentes de `/api/estado`

### 9.3 Do que depende de gente — nomeado, com quem faz

- [ ] P2, P4, P5, P6, P7 da §0.1, cada um marcado com quem fez e quando
- [ ] D1 — assinatura real de ponta a ponta, cartão do dono, cancelada
- [ ] D2 — restauração testada com cliente real
- [ ] D3 — cron de retenção configurado **e reconferido**
- [ ] D4 — as três validações do extrato Nubank (não bloqueiam)
- [ ] ⛔ **produção NÃO promovida sem P7** (regra 12)

---

## 10. A ordem, em uma linha

**O.1** (conexão) → **O.2** (mata o local, nasce a costura) → **O.3** (as 284, um
arquivo por commit) → **O.4** (provisionamento) → **O.5** (HTTP) → **O.6**
(suíte) → **O.7** (ferramentas) → **O.8** (docs) → **O.9** (produção sem
promover) → **O.10** (go-live).

⛔ **Não pule a O.1.** Sem conexão medida, a O.3 inteira vira código que ninguém
executou — que é exatamente onde a Fase N parou.

⛔ **E não pare entre elas.** O único ponto onde parar é legítimo é a O.10 sem P7.
Todo o resto: contorne pelo caminho medido (§3.12) e siga.
