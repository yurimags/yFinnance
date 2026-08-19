# PROMPT — yFinnance SaaS, Fase N: TERMINAR. Do `node:sqlite` ao primeiro assinante pagante.

> Execute este documento inteiro, na ordem, **sem parar**. Ele é auto-contido.
> **Todo número aqui foi medido em 19/08/2026, com o comando ao lado — refaça-os
> antes de confiar** (armadilha 44).
>
> ⛔ **ESTA É A ÚLTIMA FASE.** Não existe "Fase O". O critério de pronto não é
> "compila", não é "a suíte passa" e não é "o deploy subiu": é a §9 inteira
> verde, com **um assinante licenciado usando o produto em produção**.
>
> ⛔ **NÃO PARE PARA PERGUNTAR.** Tudo que exigia decisão humana foi decidido, e
> está na §0.2. Tudo que exigia mão humana está na §0.1 e é feito **UMA VEZ, no
> início, antes de você começar**. Depois disso não há mais bloqueio: siga da
> N.1 à N.10 sem interromper, um commit por etapa, a suíte verde em cada um.
> Se algo travar, a resposta é a §3.12 — **contorne pelo caminho medido, não
> pare** —, e só o que estiver na §0.1 pode legitimamente esperar por alguém.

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
ee38b5b docs(adr-0060): onde a Fase M para, e o que destrava — medido
e61534a feat(pg): o schema do assinante portado para Postgres, e as duas minas que a migração arma (M.1)
47f629e docs: a M.0 decidida — o modo local morre, e o ADR-0040 fica revogado em parte (ADR-0060)
b5aec3b docs: prompt da Fase M — a migração para Postgres/Supabase, auto-contida
```

### 0.1 ⛔ O PRÉ-VOO — as SETE coisas que só um humano faz

**Estas são feitas ANTES de a execução começar, todas de uma vez.** Elas estão
aqui, no topo, exatamente para que a execução depois **não pare no meio**. Cada
uma tem o passo exato. Nenhuma delas é opinião: é acesso a painel, cartão ou DNS.

| # | o quê | onde | por que o agente não faz |
|---|---|---|---|
| **P1** | **Um Postgres 17 de DESENVOLVIMENTO.** Ou `docker run -d -p 5432:5432 -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=yf postgres:17` com o Docker Desktop ligado, ou um **segundo** projeto Supabase gratuito chamado `yfinnance-dev` | máquina local ou supabase.com | o daemon do Docker está parado e ligá-lo é ação de desktop |
| **P2** | **A senha do Postgres de produção** e a **`service_role` key**, postas em `.env` local **e** em `vercel env add` | painel Supabase → Settings → Database / API | segredo de primeira ordem; só o dono os lê |
| **P3** | **Autorização escrita para `npm i pg`** — o ÚNICO pacote permitido (regra 8) | resposta no chat, uma linha | muda a natureza do produto; é decisão do dono |
| **P4** | **As três chaves live do Stripe** em `vercel env add`: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID` | painel Stripe | ⛔ o conector está em LIVE e escrever nele é dinheiro real |
| **P5** | **O Payment Link em modo assinatura**, criado no painel | painel Stripe | idem P4 |
| **P6** | **DNS curinga + certificado curinga** para `*.<domínio>`, e `YF_DOMINIO_ASSINANTES` / `YF_HOSTS` no Vercel | registrador + Vercel | acesso a registrador de domínio |
| **P7** | **Autorização explícita para promover a produção** (`--prod`) e para a assinatura real de ponta a ponta com cartão do dono | resposta no chat | regra 13, e é cartão de crédito de verdade |

⚠️ **P1, P2 e P3 bastam para a execução ir da N.1 até a N.7 sem parar.** P4, P5
e P6 só são necessários na N.9; P7 só na N.10. Se P4–P7 ainda não existirem
quando a execução chegar lá, **faça tudo que não depende deles, deixe os itens
nomeados na §9.3, e siga** — nunca pare esperando.

⛔ **NENHUM destes valores entra no repositório, em log, em mensagem de commit
ou numa resposta.** Placeholder sempre. A chave **publicável**
(`sb_publishable_…`) é a única que pode aparecer: ela é feita para ir ao
navegador.

### 0.2 O que JÁ FOI DECIDIDO — não relitigue

- ⛔ **O modo local MORRE** (ADR-0060 §1, decisão do dono em 19/08/2026). A
  exportação assinada é fase futura, com ADR próprio. **Não reabra.**
- ⛔ **`pg` e mais nada.** Nenhum ORM, nenhum utilitário de data, de validação ou
  de log (ADR-0060 §5).
- ⛔ **Datas continuam `text`; flags continuam 0/1 em `smallint`** (M.1, medido).
  As duas contrariam a tabela de tradução do prompt da Fase M **de propósito**,
  e o motivo está no cabeçalho de `src/migrations-pg/tenant/001-inicial.sql`.
  Não "conserte" isso.
- ⛔ **Isolamento por SCHEMA**, nunca por coluna `tenant_id` (ADR-0041, ADR-0060).
- ⛔ **Supabase Auth e RLS ficam de fora** (ADR-0060 §6).

### 0.3 O que JÁ FOI FEITO — não refaça

**(a) O roteamento do Vercel** foi corrigido (`83813c4`): catch-all por
`rewrites` em `vercel.json`, arquivo `api/proxy.mjs`. O 503 é a função dizendo
`API_ORIGIN não está configurada` — é o estado correto enquanto não há backend.

**(b) O projeto Supabase de produção existe.**

| | |
|---|---|
| ref | `qogpfhaeqlgznkrwanjl` · região `sa-east-1` |
| URL | `https://qogpfhaeqlgznkrwanjl.supabase.co` |
| custo | US$ 0/mês |
| Postgres | **17.6** · `unaccent` **disponível, ainda não instalada em produção** |

**(c) `registro` tem as 5 tabelas** — `admins`, `admin_sessoes`,
`admin_auditoria`, `assinantes`, `stripe_eventos`. **`public` tem ZERO.**

**(d) A M.1 fechou.** `src/migrations-pg/` existe, com `bootstrap/` e `tenant/`,
aplicado e conferido no schema `tenant_modelo`:

```sql
select
 (select count(*) from information_schema.tables where table_schema='tenant_modelo' and table_type='BASE TABLE'),
 (select count(*) from information_schema.views  where table_schema='tenant_modelo'),
 (select count(*) from pg_indexes where schemaname='tenant_modelo' and indexname like 'idx_%');
-- 20 | 4 | 35
```

**(e) `tests/pg-schema.test.mjs` existe**, com 20 casos, e **lê o arquivo, não o
banco**. A N.6 troca isso.

### 0.4 ⛔ AS TRÊS MINAS JÁ ENCONTRADAS — herde-as, não as redescubra

1. **`max_identifier_length` = 63 BYTES, e trunca em SILÊNCIO.**
   `'tenant_' || <63 chars>` = 70. Medido:
   ```sql
   select ('tenant_'||repeat('a',63))::name = ('tenant_'||repeat('a',63)||'X')::name;  -- t
   ```
   Dois assinantes distintos no MESMO schema = colapso do ADR-0041. O teto do
   lado do banco já é **56**; ⛔ **o lado JS ainda não** —
   `src/core/tenant.mjs:FORMA_TENANT` ainda aceita 63. **É a N.4.**
2. **`before delete for each row` NÃO dispara em `TRUNCATE`.** Já corrigido no
   schema com `trg_audit_sem_truncate`. ⛔ Ao criar QUALQUER tabela append-only
   nova, o trigger de TRUNCATE vem junto.
3. **A busca precisa de `util.sem_acento` nos DOIS lados.** Medido, com
   "Padaria do Zé" indexada: `to_tsquery('simple','zé:*')` → **0 linhas**;
   `to_tsquery('simple', util.sem_acento('zé:*'))` → **1**. ⛔ **É a N.3, em
   `transacoes.mjs`**, e falha em silêncio só para nomes acentuados.

---

## 1. O baseline, medido

```bash
npm test 2>&1 | grep -E "^ℹ (tests|pass|fail)"
```

```
ℹ tests 814
ℹ pass 813
ℹ fail 1
```

⚠️ **A única falha é ambiental:** `tests/local.test.mjs:469` exige ausência de
`node_modules`, e ele existe nesta máquina. **A N.1 muda esse portão** — ele
deixa de ser sustentável quando o produto ganha o `pg`.

### 1.1 Inventário

| | | comando |
|---|---:|---|
| suítes de teste | **55** | `ls tests/*.test.mjs \| wc -l` |
| arquivos `.mjs` em `src/` | **53** | `find src -name '*.mjs' \| wc -l` |
| rotas | **103** | `node -e "import('./src/http/api.mjs').then(m=>console.log(m.ROTAS.length))"` |
| delas, de mutação | **57** | `…ROTAS.filter(r=>r.metodo!=='GET').length` |
| ADRs | **60** | `grep -c '^## ADR-' docs/decisoes.md` |
| ferramentas | **8** | `ls src/ferramentas/*.mjs \| wc -l` |

⚠️ **`docs/estado-final.md` diz 91 rotas em QUATRO lugares** (linhas 62, 118,
140, 346) e está errado desde o ADR-0057. São **103**. Corrija na N.8.

### 1.2 ⛔ O trabalho, medido

```bash
grep -rn "\.prepare(" src/ --include=*.mjs | wc -l   # 284
```

| o que | quanto |
|---|---:|
| chamadas `.prepare(` | **284**, em **30** arquivos |
| blocos `transacao(` | **40** |
| `lastInsertRowid` | **17** |
| `.changes` | **14** |
| `SAVEPOINT` | **3** |
| funções `async` no domínio | **2** |
| arquivos que importam `node:sqlite` | **8** |
| suítes que abrem banco | **26** |

⚠️ **A Fase M dizia "27 testes que abrem banco", e são 26.** O comando
`grep -rln … tests/*.mjs` conta `tests/ajuda.mjs`, que é o **helper**, não uma
suíte. Use `tests/*.test.mjs`. É a armadilha 44 dentro do prompt anterior.

### 1.3 Os 30 arquivos, do menor ao maior — **esta é a ordem da N.3**

```
 1  src/app.mjs                       8  src/dominio/categorias.mjs     8
 1  src/core/exclusao.mjs             8  src/dominio/categorizar.mjs    8
 1  src/http/rotas.mjs                9  src/http/api.mjs               9
 1  src/provisionar.mjs              10  src/dominio/relatorios.mjs    10
 2  src/core/backup.mjs              11  src/dominio/entrada.mjs       11
 3  src/dominio/invariantes.mjs      12  src/dominio/admin.mjs         12
 4  src/core/migracoes.mjs           12  src/dominio/reconciliacao.mjs 12
 4  src/dominio/auditoria.mjs        13  src/ferramentas/limpar.mjs    13
 4  src/manutencao.mjs               14  src/core/assinantes.mjs       14
 5  src/dominio/assistente.mjs       15  src/dominio/auth.mjs          15
 5  src/dominio/fluxo.mjs            16  src/dominio/orcamentos.mjs    16
 6  src/cobranca.mjs                 16  src/dominio/parcelamentos.mjs 16
 6  src/core/db.mjs                  19  src/dominio/assinaturas.mjs   19
 6  src/dominio/contas.mjs           19  src/dominio/importacao.mjs    19
                                     20  src/dominio/transacoes.mjs    20
                                     33  src/dominio/faturas.mjs       33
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

4. **Nunca altere base real, `.env`, backup ou credencial.** Teste usa schema
   temporário, criado e destruído pelo teste, **no Postgres de DESENVOLVIMENTO**.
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
   ⛔ **O portão não é apagado — é APERTADO** para a lista **exata** (N.1).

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
    `--prod` não. **Isto não cede à instrução de "não parar":** chegando na
    N.10 sem P7, deixe nomeado e siga.

### 2.6 ⛔ O conector Stripe está em LIVE, e só

Uma conta, `acct_1U5DPo2MxD6YAe57`, `livemode: true`. **Não existe test mode
neste conector.** Não escreva nada por ele — nem produto, nem preço, nem
cliente, nem cobrança, nem Payment Link. Uma cobrança de teste em live é
dinheiro real de alguém. Ler documentação é permitido.

### 2.7 Segredos

13. Nenhuma chave, token ou senha real em arquivo versionado, log, mensagem de
    commit ou resposta. Placeholder sempre.
14. **Nem PII em log.** `tests/observabilidade.test.mjs` reprova se voltar.
15. ⛔ A **`service_role` key ignora RLS e abre tudo.** Ela e a senha do Postgres
    moram em ambiente, nunca em `vercel.json`, nunca no repositório.
16. Se encontrar segredo versionado: **não o imprima**, reporte só o caminho.

### 2.8 As invariantes do desenho novo

17. ⛔ **Nada em `public`.** Portão obrigatório, e ele já existe em forma de
    arquivo — vira ao vivo na N.6.
18. ⛔ **Isolamento por SCHEMA, nunca `tenant_id`.** Se você se pegar escrevendo
    `tenant_id` numa tabela de dados de cliente, **pare: você reabriu o buraco
    que o ADR-0041 fechou**.
19. ⛔ **`registro.admins` e `tenant_*.usuarios` sem nenhuma coluna que os ligue.**
    Nenhuma FK, nenhum JOIN, nunca.
20. ⛔ **`search_path` por conexão e por requisição, NUNCA concatenado.** Use
    `set_config('search_path', $1, true)` com parâmetro, e valide o slug contra
    `util.slug_valido` **antes**.
21. ⛔ **Uma transação = uma conexão.** `BEGIN` numa conexão e `COMMIT` noutra
    corrompe o raciocínio inteiro de `transacao()`. Toda transação toma um
    cliente do pool, faz tudo nele, e o devolve num `finally`.

---

## 3. Método de trabalho, para toda tarefa

1. **Reproduza antes de corrigir.** Sem comando que mostre o defeito, é
   suspeita — vira backlog, não vira edição.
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
12. 🆕 ⛔ **QUANDO TRAVAR, CONTORNE — NÃO PARE.** Ordem de tentativa, nesta
    sequência: (a) reler o erro inteiro, não a primeira linha; (b) reproduzir
    isolado; (c) procurar a mesma classe no repositório, que quase sempre já
    resolveu isso; (d) **caminho alternativo medido**; (e) só então, se e
    somente se o bloqueio for da §0.1, deixar nomeado na §9.3 e **seguir para a
    etapa seguinte**. ⛔ Nunca ficar parado, e nunca inventar que funcionou.

### 3.1 Armadilhas 50 a 57 — herdadas, todas medidas

50. **O catch-all por NOME de arquivo do Vercel não roteia.** Declare por
    `rewrites`, e confira com `curl` em profundidade ≥ 3.
51. **`catch` que engole a falha e segue com o default transforma a causa numa
    mensagem sobre outra coisa.** Custou uma sessão inteira de diagnóstico.
52. **`bigint` chega como STRING no `pg`.** `"1234" + 1` é `"12341"`.
53. **`timestamptz` volta como `Date`.** ⚠️ Neutralizada por desenho: as datas
    ficaram `text`. **Ela volta se alguém "melhorar" o schema.**
54. **Pooler em modo transação NÃO suporta prepared statements.** Porta **6543**
    (transaction) nas funções, **5432** (session) só em conexão longa. Se
    aparecer `prepared statement "s1" already exists`, é isto.
55. **`lastInsertRowid` NÃO EXISTE.** São **17**, e cada um vira
    `INSERT … RETURNING`, conferido individualmente.
56. **`.changes` não existe; é `result.rowCount`.** São **14**, e vários decidem
    lógica. `undefined` vira `0` silencioso.
57. **FTS5 → `tsvector` muda a semântica.** Teste contra o **comportamento
    prometido**, não contra a ordem que o SQLite dava.

### 3.2 🆕 Armadilhas 58 a 66 — as desta fase

58. ⛔ **`await` esquecido não quebra: devolve `Promise` e o teste compara com
    `undefined`.** É o defeito mais provável das 284 conversões, e o mais
    silencioso. `if (await achar(id))` esquecido vira `if (Promise)`, que é
    **sempre verdadeiro**. ⛔ **Portão obrigatório na N.2:** um teste que varre
    `src/` procurando chamada de função `async` sem `await` e sem `.then`, e
    `node --throw-deprecation` para não engolir rejeição.
59. ⛔ **`for (const x of linhas)` com `await` dentro de `transacao()` serializa
    o que era instantâneo.** No SQLite as 284 chamadas custavam microssegundos;
    cada `await` agora é uma ida ao São Paulo. Um laço de 500 parcelas vira 500
    viagens. **Use `INSERT … SELECT` ou multi-VALUES**, e meça — a importação em
    massa é o caminho que mais sofre.
60. ⛔ **`transacao()` que devolve o cliente ao pool ANTES do `COMMIT` corrompe
    em silêncio.** O `finally` roda antes do `await` pendente se o `return` não
    for aguardado. Teste explícito: duas transações concorrentes, uma que falha,
    e conferir que a outra não perdeu nada.
61. ⛔ **`create schema` e `set search_path` NÃO são parametrizáveis por `$1`.**
    Identificador não é valor. Use `format('%I', $1)` **dentro de uma função no
    servidor**, ou `util.schema_do_tenant`, que já valida. ⛔ Concatenar em JS é
    injeção de schema.
62. ⛔ **O `pg` devolve `rows: []` para `INSERT` sem `RETURNING` — e não erro.**
    Um `INSERT` que perdeu o `RETURNING` na conversão devolve `undefined` como
    id, que vira `null` na FK, que estoura três camadas adiante.
63. ⛔ **A função do Vercel aceita 100 MB; `rotas.mjs` aceita 32 MB**
    (`LIMITE_CORPO`). O comentário de `api/proxy.mjs` diz **4,5 MB**, que é
    número velho. Descubra qual manda **medindo**, e corrija o comentário.
64. ⛔ **Cold start com pool cria conexão por invocação e estoura o limite do
    Postgres.** O pool é módulo-global e reaproveitado entre invocações (Fluid
    Compute reusa a instância). `max` do pool baixo, e o pooler na 6543.
65. ⛔ **`drop schema … cascade` com `search_path` errado apaga o schema errado.**
    Sempre nome completo e validado, nunca relativo, nunca `current_schema()`.
66. ⛔ **A suíte hoje tem um portão INTERMITENTE**, e ele vai ser lido dezenas de
    vezes nesta fase. Ver `docs/backlog-fase-m.md` M-BL-02: falha 1 em 3 rodadas
    completas, 0 em 6 isoladas. ⛔ **Conserte-o na N.1**, antes da N.3 — um
    portão que falha por carga ensina a ignorar a rodada em que ele está certo.

---

## 4. O MAPA COMPLETO DO QUE RESTA

Quatro listas. **Nada fora delas, e nada delas fica para trás.**

### 4.A — Software `[o agente faz, e é a maior parte]`

| # | o quê | etapa |
|---|---|---|
| A1 | `pg` instalado, portão de dependência **apertado** para lista exata | N.1 |
| A2 | o portão intermitente do 413 consertado | N.1 |
| A3 | **o modo local removido** — a M.0 foi decidida e **não executada** | N.2 |
| A4 | `core/db.mjs` reescrito sobre `pg`: pool, `transacao`, `SAVEPOINT` | N.2 |
| A5 | **284 chamadas** convertidas, em **30** arquivos, um commit por arquivo | N.3 |
| A6 | os **17** `lastInsertRowid` e os **14** `.changes`, um a um | N.3 |
| A7 | a busca com `util.sem_acento` nos dois lados | N.3 |
| A8 | executor de migrations em Postgres | N.4 |
| A9 | provisionamento: `create schema` + `FORMA_TENANT` apertada para 56 | N.4 |
| A10 | **103 rotas** na função do Vercel, uma função só | N.5 |
| A11 | **55 suítes** contra Postgres de desenvolvimento | N.6 |
| A12 | **8 ferramentas** funcionando | N.7 |
| A13 | backup/restauração por `pg_dump --schema` | N.7 |
| A14 | ADR-0061 e a documentação inteira | N.8 |
| A15 | o console de admin e a **licença** exercitados de ponta a ponta | N.9 |

### 4.B — O que já foi decidido e agora se EXECUTA

- **B1 — o modo local morre.** Saem `servidor.mjs` (195 linhas), `iniciar.bat`,
  o token por inicialização, e as promessas de `README.md:11` e
  `src/web/index.html:47`. ⚠️ `src/core/modo.mjs` some ou vira constante — mas
  ⛔ **as cinco camadas de `seguranca.mjs` NÃO somem**: elas passam a ter um
  modo só, e o portão que as mede é **reescrito, não apagado**.
- **B2 — `verificarPragmas` e `verificarIntegridade`** não têm equivalente. O
  que os substitui: `/api/estado` afirma **conectividade, versão do schema
  aplicado e ausência de migration pendente**. Três fatos conferíveis.
- **B3 — "um processo por volume" (ADR-0056 §1) deixa de valer.** É o único
  ganho da migração inteira. Registre-o.

### 4.C — Humano `[§0.1, feito UMA VEZ no início]`

P1 a P7. **Nada mais.** Se algo novo aparecer que exija humano, ele entra aqui
e a execução **continua** pelo resto.

### 4.D — Fecha só com cliente real `[N.10]`

- **D1** — uma assinatura real de ponta a ponta, com cartão do dono, cancelada
  em seguida. É o **único** passo que prova o `whsec_`.
- **D2** — restauração de backup testada **depois** de haver cliente real.
- **D3** — o cron de retenção configurado no host, e conferido.
- **D4** — as três validações que dependem de extrato real do Nubank
  (`docs/promocao-live.md §8`). ⚠️ Não bloqueiam o go-live; são conhecidas.

---

## 5. FASE N — o plano

### N.1 — O chão: dependência, portão e o flake `[P0]` (A1, A2)

**Ordem exata, e cada item é um commit:**

1. `npm i pg` — **exige P3**. Fixe a versão. Nada mais entra.
2. ⛔ **Aperte `tests/local.test.mjs:469`.** Ele hoje exige
   `dependencies === {}` **e** `!existsSync('node_modules')`. Vira:
   - `dependencies` **exatamente** `{ pg: '<versão fixada>' }` — reprova se
     sobrar ou faltar;
   - `devDependencies` continua `{}`;
   - a asserção de `node_modules` **sai**, e no lugar entra a que a substitui:
     nenhum `import` de pacote externo em `src/` que não seja `pg`, medido por
     varredura de especificadores não-relativos e não-`node:`.
   ⛔ Um portão removido é uma regra que morreu em silêncio. Este fica mais
   estreito, não mais frouxo.
3. **Conserte M-BL-02** (`docs/backlog-fase-m.md`): o portão do 413 falha por
   corrida de socket sob carga. Reproduza sob carga, corrija a corrida — não o
   assert —, e prove com 10 rodadas completas.

**Portão da etapa:** `npm test` verde, **inclusive a falha ambiental**, que
deixa de existir aqui.

### N.2 — O modo local morre, e a costura nasce `[P0]` (A3, A4)

**Primeiro remova, depois construa.** Remover antes deixa a superfície menor
para a N.3 atravessar.

**N.2a — a remoção.** `servidor.mjs`, `iniciar.bat`, o token por inicialização,
`src/core/modo.mjs`, e os textos de `README.md:11` e `src/web/index.html:47`.
⛔ Os **7** arquivos que citam o modo local têm de continuar com portão:
```bash
grep -rln "servidor.mjs\|token por aba\|#token=\|ehHospedado\|lerModo" src/ tests/ *.mjs
```
⚠️ **`seguranca.mjs` fica mais simples, não menos rigorosa.** Com a API na mesma
origem, o `SameSite=Strict` e a allowlist de `Host` **melhoram** — confira,
não presuma.

**N.2b — `core/db.mjs`.** Mantenha **os mesmos nomes e a mesma semântica**,
agora `async`:
```bash
grep -n "^export" src/core/db.mjs
# ErroDeBanco, abrir, verificarPragmas, transacao, emTransacao,
# verificarIntegridade, tabelasDeUsuario, tamanhoDoBancoBytes, fechar
```
- `transacao(db, fn)` toma um cliente do pool, `BEGIN`, roda, `COMMIT`/`ROLLBACK`,
  devolve num `finally` (regra 21, armadilha 60);
- os **3** `SAVEPOINT` viram `savepoint`/`release`, que existem igual;
- `verificarPragmas` e `verificarIntegridade` viram o da §4.B B2;
- pool **módulo-global** (armadilha 64), pooler na **6543** (armadilha 54).

⛔ **E o portão da armadilha 58 nasce aqui**, antes das 284 conversões — ele é o
que as torna seguras.

### N.3 — As 284 chamadas `[P0]` (A5, A6, A7) — a maior etapa

⛔ **UM ARQUIVO POR COMMIT, na ordem da §1.3**, do menor ao maior, com a suíte
daquele módulo verde antes de passar ao próximo. Comece por `src/app.mjs` (1) e
`src/core/exclusao.mjs` (1); termine em `transacoes.mjs` (20) e `faturas.mjs`
(33), que são os mais entrelaçados.

Em cada arquivo, os quatro acidentes:
`lastInsertRowid` → `RETURNING` (55) · `.changes` → `rowCount` (56) ·
`bigint` → string (52) · `await` esquecido (58).

⛔ **`transacoes.mjs` tem uma tarefa a mais:** `consultaFts` vira `consultaBusca`,
e a consulta passa por `util.sem_acento` **nos dois lados** (§0.4 mina 3). O
teste é o comportamento prometido: **acha "Padaria do Zé" digitando `ze` E
digitando `zé`**, com e sem acento, ignorando caixa.

⚠️ Vigie a armadilha 59 em `importacao.mjs` (19) e `parcelamentos.mjs` (16): são
os dois laços que viram N viagens de rede.

### N.4 — Provisionamento e migrations `[P1]` (A8, A9)

- `mkdir` vira `create schema`, via `util.schema_do_tenant` (armadilha 61);
- ⛔ **`FORMA_TENANT` de `src/core/tenant.mjs` passa de 63 para 56**, com o
  comentário do rótulo de DNS atualizado — 56 ainda cabe num rótulo de DNS. É a
  §0.4 mina 1, e o lado JS ainda está aberto;
- o executor de `core/migracoes.mjs` mantém o desenho (checksum, ordem,
  `_migrations`); muda o dialeto e o alvo;
- `npm run migrar:frota` itera **schemas**, não diretórios;
- ⛔ `drop schema` com nome completo e validado (armadilha 65).

### N.5 — A camada HTTP no Vercel `[P1]` (A10)

⛔ **Não crie 103 arquivos de função.** Uma função só, catch-all por `rewrites`
(armadilha 50), que chama o roteador de `src/http/rotas.mjs` — ele já faz
dispatch, já tem as 5 camadas de `seguranca.mjs`, e já está testado. O que muda
é o adaptador `Request`/`Response` ↔ o que `rotas.mjs` espera.

- resolva o limite de corpo **medindo** (armadilha 63) e corrija o comentário;
- `API_ORIGIN` deixa de existir: a API está na mesma origem;
- ⛔ confira o roteamento com `curl` em profundidade ≥ 3, **depois** do deploy
  de preview:
  ```bash
  for p in /api/estado /api/auth/estado /api/admin/login /api/a/b/c/d /admin; do
    printf "%-20s " "$p"; curl -s -o /dev/null -w "%{http_code}\n" -m 20 "$URL_PREVIEW$p"
  done
  ```

### N.6 — A suíte `[P1]` (A11)

**55 suítes; 26 abrem banco.** Cada uma cria e destrói um **schema temporário**
no Postgres **de desenvolvimento** (P1). ⛔ **Nunca contra produção.**

E `tests/pg-schema.test.mjs` **deixa de ler o arquivo e passa a ler o banco** —
os seis itens nomeados no último caso dele viram testes de verdade:

```sql
select count(*) from information_schema.tables where table_schema='public';            -- 0
select table_schema,table_name from information_schema.columns
 where column_name='tenant_id' and table_schema like 'tenant_%';                        -- vazio
select table_name,column_name,data_type from information_schema.columns
 where column_name like '%centavos%' and data_type <> 'bigint';                         -- vazio
```

Mais: `truncate audit_log` levanta exceção · a busca acha com e sem acento ·
`pg_typeof(v_saldos.saldo_centavos)` = `bigint`.

### N.7 — Ferramentas, backup e retenção `[P1]` (A12, A13)

As **8** de `src/ferramentas/`. `backup.mjs` deixa de copiar arquivo e passa a
`pg_dump --schema=tenant_<slug>`; `restaurarTenant` mantém a **ordem sagrada**
(confere, **depois** escreve); `varrer-retencao` passa a `drop schema` — a
quinta operação destrutiva, com as mesmas proteções.

⛔ **Conserte M-BL-01 aqui:** `npm run assinantes:contar` quebra hoje porque
`abrirRegistro` migra, e uma ferramenta de **contagem** é somente leitura por
natureza. Ela é justamente a que o operador roda antes de qualquer operação
perigosa.

⚠️ **Uma ferramenta de backup que nunca foi executada não é backup.** Execute
cada uma das 8, contra o banco de desenvolvimento, e cole a saída.

### N.8 — ADR-0061 e a documentação `[P1]` (A14)

- **ADR-0061**, registrando: a execução da M.0, as três minas da §0.4 e como
  foram fechadas, o que a §4.B custou, e o desenho final da camada de dados;
- **`docs/estado-final.md`:** 91 → **103** em quatro lugares (62, 118, 140, 346);
- **`README.md`:** a promessa do modo local sai; a tabela de suítes fica bijetora;
- **`docs/schema.md`:** o schema Postgres;
- **`docs/admin.md`** e **`docs/promocao-live.md`:** o desenho novo, backup por
  `pg_dump`, cron de retenção sobre schemas;
- **`docs/backlog-fase-m.md`:** M-BL-01, 02 e 03 marcados como fechados, ou com
  a razão de continuarem abertos.

### N.9 — Produção, sem promover ainda `[P1]` (A15)

Exige **P4, P5, P6**. Se não existirem, faça o resto e nomeie na §9.3.

1. `vercel env add` para todas as variáveis; **conferir por nome**, nunca por valor;
2. deploy de **preview**, e as 103 rotas exercitadas;
3. o **primeiro admin** criado por `npm run admin:senha`, e o console aberto;
4. ⛔ **o ciclo de licença exercitado de ponta a ponta** no preview:
   assinante criado → plano definido → licença concedida → licença expirada →
   acesso recusado. É o que "usuários licenciados" quer dizer, e é software:
   **não deixe para o humano**;
5. o webhook do Stripe apontado, com `stripe_eventos` provando idempotência;
6. `GET /api/estado` conferido no deploy real: ⛔ `ambiente.node` e
   `ambiente.plataforma` **continuam ausentes** (ADR-0055).

### N.10 — O go-live `[exige P7]` (D1–D3)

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
```

```sql
select count(*) from information_schema.tables where table_schema='public';   -- 0
select table_schema,table_name from information_schema.columns
 where column_name='tenant_id' and table_schema like 'tenant_%';              -- vazio
select table_name,column_name,data_type from information_schema.columns
 where column_name like '%centavos%' and data_type <> 'bigint';               -- vazio
```

```bash
curl -s "https://<ref>.supabase.co/rest/v1/admins?select=*" \
  -H "apikey: <publicável>" -H "Accept-Profile: registro"    # PGRST106
```

---

## 8. Como reportar

Ao fim de **cada etapa** (N.1 … N.10), nesta ordem:

1. o que mudou, em uma frase;
2. **a saída do `npm test`, colada**, com toda falha explicada;
3. o comando que prova a etapa;
4. o que foi para o backlog.

⛔ **Nunca escreva "pronto", "funcionando" ou "verificado" sem a saída do
comando ao lado.** Se um passo foi pulado, diga que foi pulado e por quê.

---

## 9. Definition of Done

### 9.1 Do software — tudo verificável por comando

- [ ] `grep -rn "\.prepare(" src/` devolve **0**
- [ ] `grep -rln "node:sqlite" src/ tests/ *.mjs` devolve **0**
- [ ] os **17** `lastInsertRowid` e os **14** `.changes` conferidos um a um
- [ ] os **40** `transacao()` sobre pool, com `finally` que devolve o cliente
- [ ] as **55** suítes verdes contra Postgres, **zero falhas** — inclusive a
      ambiental, que deixa de existir na N.1
- [ ] as **8** ferramentas **executadas**, com a saída colada
- [ ] as **103** rotas respondendo no preview, conferidas em profundidade ≥ 3
- [ ] o modo local removido, e nenhum texto do produto prometendo o contrário
- [ ] `FORMA_TENANT` em **56**
- [ ] a busca acha "Padaria do Zé" digitando `ze` **e** digitando `zé`
- [ ] M-BL-01, M-BL-02 e M-BL-03 fechados ou justificados
- [ ] ADR-0061 escrito; `estado-final.md` com **103**

### 9.2 Das invariantes — cada uma com o comando

- [ ] zero tabelas do produto em `public`
- [ ] zero colunas `tenant_id` em schema de tenant
- [ ] zero colunas de centavos fora de `bigint`
- [ ] zero FK entre `registro.admins` e `usuarios`
- [ ] `PGRST106` para o schema do produto
- [ ] `dependencies` **exatamente** `{ pg }`
- [ ] as três URLs de `https://api.` continuam **três**
- [ ] `tests/observabilidade.test.mjs` verde
- [ ] nenhum segredo versionado
- [ ] `ambiente.node` e `ambiente.plataforma` ausentes de `/api/estado`

### 9.3 Do que depende de gente — nomeado, com quem faz

- [ ] P1 a P7 da §0.1, cada um marcado com quem fez e quando
- [ ] D1 — assinatura real de ponta a ponta, cartão do dono, cancelada
- [ ] D2 — restauração testada com cliente real
- [ ] D3 — cron de retenção configurado **e reconferido**
- [ ] D4 — as três validações do extrato Nubank (não bloqueiam)
- [ ] ⛔ **produção NÃO promovida sem P7** (regra 12)

---

## 10. A ordem, em uma linha

**N.1** (chão) → **N.2** (mata o local, nasce a costura) → **N.3** (as 284, um
arquivo por commit) → **N.4** (provisionamento) → **N.5** (HTTP) → **N.6**
(suíte) → **N.7** (ferramentas) → **N.8** (docs) → **N.9** (produção sem
promover) → **N.10** (go-live).

⛔ **Não pule a N.1.** O `pg` sem o portão apertado é a regra 8 morrendo em
silêncio, e o flake do 413 sem conserto é a N.3 inteira lida com desconfiança.

⛔ **E não pare entre elas.** O único ponto onde parar é legítimo é a N.10 sem
P7. Todo o resto: contorne pelo caminho medido (§3.12) e siga.
