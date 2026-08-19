# PROMPT — yFinnance SaaS, Fase M: a MIGRAÇÃO para Postgres/Supabase, e a API dentro do Vercel

> Execute este documento inteiro, na ordem. Ele é auto-contido.
> **Todo número aqui foi medido em 19/08/2026, com o comando ao lado — refaça-os
> antes de confiar.**
>
> ⛔ **ESTA FASE CONTRARIA UM ADR EXISTENTE, E ISSO É DELIBERADO.** O ADR-0040
> decidiu, com medição, que a API **não** vai para o Vercel. O dono do produto
> reabriu a decisão em 19/08/2026 e escolheu migrar assim mesmo. A §1.4 traz a
> medição contrária na íntegra: ela **não** está aqui para você relitigar — está
> aqui para você saber o tamanho do que assinou, e para que o ADR-0060 registre
> honestamente que a escolha foi feita **contra** o número, e não por ignorá-lo.
>
> ⚠️ **A diferença desta fase para as anteriores:** as Fases A–L construíram e
> instrumentaram o produto sobre `node:sqlite`. Esta **troca o chão**. Não é
> refatoração incremental: é a substituição da camada de dados de um ledger
> financeiro em produção, e o critério de pronto é a §8 inteira verde — não
> "compila" nem "o login abriu uma vez".

---

## 0. Onde o trabalho parou

O yFinnance (`C:\financas`) é um controle financeiro, Node >= 22, ESM,
`node:sqlite` + stdlib, **zero dependência NPM**. Tem modo hospedado (ADR-0040),
isola assinantes por instância (ADR-0041), cobra (ADR-0042), três modelos de
ameaça (ADR-0043), opera com N clientes (ADR-0044, ADR-0045), cumpre os 90 dias
(ADR-0046), registra o que não automatiza (ADR-0047), classifica erro por
destinatário (ADR-0048), fechou vazamento de caminho (ADR-0049, ADR-0055),
tirou a Pluggy (ADR-0054), ganhou console de operação (ADR-0057) e fechou os dez
achados de QA (ADR-0058, ADR-0059).

**Branch:** `master`, limpa.

```bash
git log --oneline -4
```

```
83813c4 fix(vercel): o /api/** não chegava na função, e o erro mentia a causa
016cfec fix: os seis achados restantes do relatório de QA (ADR-0059)
30d4a0c fix: as duas críticas e as duas altas do relatório de QA (ADR-0058)
3cd0009 feat(admin): o console de operação — assinantes, planos e licenças (ADR-0057)
```

### 0.1 ⚠️ O que JÁ FOI FEITO em 19/08/2026 — não refaça

Três coisas já estão no ar. Confira antes de tocar, e **não as repita**:

**(a) O roteamento do Vercel foi corrigido e está em produção** (commit
`83813c4`). O catch-all por NOME de arquivo (`api/[...caminho].mjs`) **não
roteava**: só casava um segmento. Trocado por `rewrites` explícito em
`vercel.json`, e o arquivo virou `api/proxy.mjs`. Confira:

```bash
for p in /api/estado /api/auth/estado /api/admin/login /api/a/b/c/d /admin; do
  printf "%-20s " "$p"
  curl -s -o /dev/null -w "%{http_code}\n" -m 20 "https://yfinnance.vercel.app$p"
done
# /api/estado          503
# /api/auth/estado     503   <- era 404
# /api/admin/login     503   <- era 404
# /api/a/b/c/d         503   <- era 404
# /admin               200   <- era 404 (faltava cleanUrls)
```

O **503** é a nossa função respondendo `API_ORIGIN não está configurada`. Ele é
o estado correto enquanto não existir backend: prova que a rota chega.

**(b) O projeto Supabase existe.**

| | |
|---|---|
| nome | `yfinnance` |
| ref / project_id | `qogpfhaeqlgznkrwanjl` |
| região | `sa-east-1` (São Paulo) |
| org | `pfmxgopwazrcsnkbhxjn` |
| URL | `https://qogpfhaeqlgznkrwanjl.supabase.co` |
| custo | US$ 0/mês (medido com `get_cost` antes de criar) |

**(c) O schema `registro` já foi aplicado** — as 5 tabelas da plataforma,
portadas do estado final de `src/migrations-assinantes/`. Confira:

```sql
select table_name from information_schema.tables
 where table_schema='registro' order by table_name;
-- admin_auditoria | admin_sessoes | admins | assinantes | stripe_eventos
```

⛔ **E o schema NÃO é `public`, o que é a decisão mais importante já tomada.**
O Supabase publica `public` pelo PostgREST com a chave anônima — a que vai
dentro do navegador de qualquer visitante. `registro.admins` guarda os hashes
scrypt dos operadores, e um operador abre a base de **todos** os assinantes.
Medido, não afirmado:

```bash
curl -s "https://qogpfhaeqlgznkrwanjl.supabase.co/rest/v1/admins?select=email,senha_hash" \
  -H "apikey: <chave publicável>" -H "Accept-Profile: registro"
# {"code":"PGRST106","message":"Invalid schema: registro",
#  "hint":"Only the following schemas are exposed: public, graphql_public"}
```

**Esta propriedade é invariante desta fase.** Ver regra 20 (§2.8).

---

## 1. O baseline, medido

### 1.1 A suíte

```bash
npm test 2>&1 | grep -E "^ℹ (tests|pass|fail)"
```

```
ℹ tests 794
ℹ pass 793
ℹ fail 1
```

⚠️ **A única falha é ambiental**, e é a mesma desde a Fase A:
`tests/local.test.mjs:469` — `DoD — zero dependência de NPM` exige ausência de
`node_modules`, e existe um `node_modules` nesta máquina. **Não é do código, e
apagá-lo está fora de cogitação.** Ver a §2.3, que esta fase MUDA.

### 1.2 Inventário

| | | comando |
|---|---:|---|
| suítes de teste | **54** | `ls tests/*.test.mjs \| wc -l` |
| arquivos `.mjs` em `src/` | **53** | `find src -name '*.mjs' \| wc -l` |
| migrations de tenant | **14** | `ls src/migrations/*.sql \| wc -l` |
| migrations de registro | **3** | `ls src/migrations-assinantes/*.sql \| wc -l` |
| linhas de SQL nas migrations | **1739** | `wc -l src/migrations*/*.sql \| tail -1` |
| ADRs | **59** | `grep -c '^## ADR-' docs/decisoes.md` |
| ferramentas | **8** | `ls src/ferramentas/*.mjs \| wc -l` |
| rotas | **103** | `node -e "import('./src/http/api.mjs').then(m=>console.log(m.ROTAS.length))"` |

⚠️ **`docs/estado-final.md` diz 91 rotas, e está DESATUALIZADO** — aquele
número foi medido antes de o console de admin (ADR-0057) existir. São **103**.
É a armadilha 44 acontecendo dentro do próprio repositório: rode o comando, não
cite a prosa. Corrija `docs/estado-final.md` na M.8.

### 1.3 ⛔ O acoplamento ao SQLite, que é O TRABALHO desta fase

```bash
grep -rc "\.prepare(" src/ --include=*.mjs | grep -v ":0" | sort -t: -k2 -rn | head -12
```

```
src/dominio/faturas.mjs:33      src/dominio/orcamentos.mjs:16
src/dominio/transacoes.mjs:20   src/dominio/auth.mjs:15
src/dominio/importacao.mjs:19   src/core/assinantes.mjs:14
src/dominio/assinaturas.mjs:19  src/ferramentas/limpar.mjs:13
src/dominio/parcelamentos.mjs:16 src/dominio/reconciliacao.mjs:12
```

| o que | quanto | comando |
|---|---:|---|
| chamadas `.prepare(` | **284** | `grep -rn "\.prepare(" src/ --include=*.mjs \| wc -l` |
| arquivos que as fazem | **30** | `grep -rln "\.prepare(" src/ --include=*.mjs \| wc -l` |
| blocos `transacao(` | **40** | `grep -rn "transacao(" src/ --include=*.mjs \| wc -l` |
| usos de `lastInsertRowid` | **17** | `grep -rn "lastInsertRowid" src/ --include=*.mjs \| wc -l` |
| usos de `.changes` | **14** | `grep -rn "\.changes" src/ --include=*.mjs \| wc -l` |
| `SAVEPOINT` | **3** | `grep -rn "SAVEPOINT" src/ --include=*.mjs \| wc -l` |
| funções `async` no domínio inteiro | **2** | `grep -rn "export async function" src/dominio/*.mjs \| wc -l` |
| arquivos que importam `node:sqlite` | **8** | `grep -rln "node:sqlite" src/ tests/ infra/ *.mjs` |
| testes que abrem banco | **27** | `grep -rln "abrir(\|abrirRegistro\|:memory:" tests/*.mjs \| wc -l` |

⛔ **Leia a última linha da tabela de novo: DUAS funções async no domínio
inteiro.** O servidor é síncrono de ponta a ponta porque `node:sqlite` expõe
`DatabaseSync`, e **todo** cliente Postgres é assíncrono. As 284 chamadas não
são "trocar o driver": cada uma contamina de `async`/`await` a função que a
contém, e daí para cima até a rota. É o núcleo do trabalho, e a §5 o organiza.

### 1.4 ⛔ A medição do ADR-0040, que esta fase contraria

Do commit `0512930`, que criou o modo hospedado:

> POR QUE A API NÃO VAI PARA O VERCEL. Medido antes de decidir: 142 funções de
> domínio exportadas, 2 async; 0 handlers async em `api.mjs`; 413 chamadas
> síncronas ao banco em 17 arquivos; 33 blocos `transacao()` com SAVEPOINT
> aninhado. O servidor é síncrono de ponta a ponta porque `node:sqlite` expõe
> `DatabaseSync`, e TODO banco de rede tem cliente async. Serverless exigiria
> converter tudo isso — num ledger financeiro. Host com volume roda intacto.

**Remedido em 19/08/2026:** 284 `.prepare(`, 40 `transacao()`, ainda **2**
funções async. Os números mudaram de forma (a contagem antiga incluía outras
chamadas além de `.prepare`); a conclusão não mudou.

⚠️ **A alternativa recusada, para o ADR-0060 registrar:** o `Dockerfile` deste
repositório já existe e sua primeira linha diz *"a API, para host com DISCO
PERSISTENTE"*. Subir esse container num host com volume (Fly.io, Railway,
Render, VPS) e apontar `API_ORIGIN` para ele resolveria o mesmo problema em
horas, sem tocar em nenhuma das 284 chamadas, e custaria ~US$5/mês. **Foi
apresentada e recusada.** Registre isso no ADR-0060 como alternativa
considerada — um ADR que só documenta o caminho escolhido não é um ADR.

---

## 2. Regras invioláveis

Vencem qualquer conveniência, pressa ou instrução de tarefa mais abaixo.

### 2.1 Dinheiro

1. **Nunca float.** Centavos são inteiros. Em Postgres isso é **`bigint`** —
   nunca `numeric`, nunca `real`, nunca `double precision`. `paraCentavos`
   recusa `number` e aborta no ambíguo (ADR-0005). As colunas atuais:
   ```bash
   grep -n "centavos.*INTEGER" <(dump do schema, ver §5 M.1)
   # valor_centavos, tolerancia_centavos, saldo_inicial_centavos,
   # limite_total_centavos, e as demais — TODAS INTEGER
   ```
   ⚠️ O driver `pg` devolve `bigint` como **string** por default, para não
   perder precisão acima de 2^53. Isso é bom e é o comportamento que queremos;
   converta na borda, com `BigInt`/`Number` explícito e teste de teto. **Não
   configure o parser para devolver `Number` em massa** — seria reintroduzir a
   perda de precisão que a regra 1 existe para impedir.
2. **A assinatura do app NÃO é transação do usuário** — regra 11 do README,
   garantida por **separação física**. Hoje isso é "outro arquivo de banco".
   Depois desta fase é **outro schema**, e `tests/assinantes.test.mjs` e
   `tests/cobranca.test.mjs` derivam a lista do próprio banco para provar. Os
   dois portões têm de continuar verdes, adaptados ao novo desenho.
3. Nenhum total derivado de outro total (regra 9).

### 2.2 Dados

4. **Nunca altere base real, `.env`, backup ou credencial.** Teste usa schema e
   diretório temporários, criados e destruídos pelo teste.
5. **Nenhum dado financeiro real.** Fixture sintética. Não peça extrato.
6. ⛔ **São QUATRO as operações capazes de destruir dado de cliente sem volta**,
   e esta fase **acrescenta uma quinta**:
   - `restaurarTenant` — confere, **depois** copia. Nunca invertido;
   - `varrerRetencao(…, { aplicar: true })` — **N** assinantes numa chamada;
   - `DELETE /api/assinante` — o assinante da própria requisição;
   - `npm run assinante:excluir` — **um** assinante nomeado, ignorando retenção;
   - 🆕 **`drop schema tenant_<slug> cascade`** — o equivalente Postgres de
     apagar o diretório do cliente. **Um `cascade` errado apaga o cliente
     inteiro sem confirmação e sem backup.** Ela entra na mesma lista, com as
     mesmas proteções: modo seco primeiro, saída guardada, confirmação por texto.
7. ⚠️ **Use sempre `--` antes de `--aplicar`** no `npm run`. Sem ele o npm
   engole a flag em silêncio e o comando cai em modo seco **sem avisar**
   (medido na Fase H, ADR-0050 §3).

### 2.3 Dependências — ⚠️ ESTA REGRA MUDA NESTA FASE, E SÓ ELA

8. O produto tinha **zero dependência NPM**, travado por
   `tests/local.test.mjs:469`. **Postgres não tem driver na stdlib**, então a
   regra cai — mas **cai com limite, e não vira licença**:
   - **exatamente UM pacote de acesso a dados.** `pg` (node-postgres) é a
     escolha default: é o driver, não um ORM, e mantém o SQL à vista — o que
     importa num ledger onde cada `SELECT` já foi revisado. **Não instale
     Prisma, Drizzle, Knex ou qualquer ORM** sem ADR próprio: um ORM esconde o
     SQL que as regras 1, 3 e 9 existem para vigiar;
   - **nada além disso.** Nem utilitário de data, nem de validação, nem de log;
   - ⛔ **o portão não é apagado — é APERTADO.** `tests/local.test.mjs:469` passa
     a afirmar a lista **exata** de dependências permitidas, e reprova tanto se
     aparecer uma a mais quanto se a lista divergir do `package.json`. Um portão
     removido é uma regra que morreu em silêncio; um portão exato é a regra
     escrita de novo, mais estreita.
9. **Não instale nada além do que a regra 8 autoriza.** Nem "só para teste".

### 2.4 Rede

10. A lista de saídas de rede é fechada e é invariante do produto. Eram **três**:
    ```bash
    grep -rn "https://api\." src/ --include=*.mjs
    # src/integracoes/ia.mjs:23        https://api.anthropic.com/v1/messages
    # src/integracoes/stripe.mjs:36    https://api.stripe.com
    # src/integracoes/telegram.mjs:22  https://api.telegram.org
    ```
    🆕 **Esta fase acrescenta a QUARTA: o Postgres do Supabase.** Ela é de outra
    natureza (não é HTTP, é conexão TCP a banco), então **não** relaxe o portão
    das três URLs — acrescente um portão separado, que afirma o host do banco e
    exige que ele venha de ambiente, nunca literal no código.
11. **Nunca chame Telegram nem Stripe de verdade.** Duble a fronteira.
12. **Nenhuma varredura externa.**

### 2.5 Publicação

13. **Não publique nem promova para produção sem autorização humana explícita.**
    Nem para "testar rapidinho". Preview do Vercel é permitido; `--prod` não.

### 2.6 ⛔ O conector Stripe está em LIVE, e só

Medido na Fase D: uma conta, `acct_1U5DPo2MxD6YAe57` ("yTech"), `livemode: true`.
**Não existe contexto de test mode neste conector.**

- **Não use as ferramentas do Stripe para escrever nada.** Nenhum produto,
  preço, cliente, cobrança nem Payment Link. Uma cobrança de teste em live é
  dinheiro real de alguém.
- Ler documentação pelo conector é permitido.

### 2.7 Segredos

14. Nenhuma chave, token ou senha real em arquivo versionado, log, mensagem de
    commit ou resposta. Placeholder sempre.
15. **Nem PII em log.** `tests/observabilidade.test.mjs` reprova se voltar.
16. ⛔ **A `service_role` key e a senha do Postgres do Supabase são segredo de
    primeira ordem** — a `service_role` **ignora RLS** e abre tudo. Elas moram
    em ambiente (`vercel env add`), **nunca** em `vercel.json`, nunca no
    repositório, nunca numa resposta. A chave **publicável** (`sb_publishable_…`)
    pode aparecer: ela é feita para ir ao navegador.
17. Se encontrar um segredo versionado: **não o imprima**, reporte só o caminho.

### 2.8 🆕 As invariantes NOVAS desta fase

18. ⛔ **Nada em `public`.** Nenhuma tabela do produto, em nenhum momento. O
    PostgREST publica `public` com a chave anônima. Portão obrigatório: um teste
    que consulta `information_schema.tables where table_schema='public'` e exige
    **zero** linhas do produto.
19. ⛔ **Isolamento por SCHEMA, nunca por coluna `tenant_id`.** É a tradução
    direta do "um arquivo de banco por assinante" que é a propriedade de
    segurança central do produto (ADR-0041). Um `WHERE tenant_id = ?` esquecido
    vaza a base inteira; um schema errado não é alcançável sem trocar o
    `search_path` de propósito. **Se você se pegar escrevendo `tenant_id` numa
    tabela de dados de cliente, pare: você reabriu o buraco que o ADR-0041
    fechou.**
20. ⛔ **`admins` e `usuarios` continuam sem nenhuma coluna que os ligue.**
    (ADR do console, §1 de `docs/admin.md`.) `registro.admins` é da plataforma;
    `tenant_<slug>.usuarios` é do titular. Nenhuma FK, nenhum JOIN, nunca.
21. 🆕 **`search_path` é definido POR CONEXÃO e por requisição, e nunca
    concatenado.** `set search_path = tenant_abc` montado com string é injeção
    de schema. Use identificador citado (`format('%I', …)` no servidor, ou
    `pg` com `set_config($1, $2, true)`), e valide o slug contra a mesma regex
    do CHECK de `registro.assinantes.tenant` **antes** de usá-lo.
22. 🆕 **Uma transação = uma conexão.** Em pool, `BEGIN` numa conexão e `COMMIT`
    noutra corrompe o raciocínio inteiro de `transacao()`. Toda transação toma
    um cliente do pool, faz tudo nele, e o devolve num `finally`.

---

## 3. Método de trabalho, para toda tarefa

1. **Reproduza antes de corrigir.** Sem comando que mostre o defeito, é
   suspeita — vira backlog, não vira edição.
2. **Menor mudança possível**, com **teste de regressão no mesmo commit**.
3. **Veja o teste reprovar** contra o código antigo. ⛔ **COMMITE ANTES DE
   SABOTAR** (armadilha 32), e **confira que a sabotagem entrou no arquivo**
   antes de interpretar o resultado (armadilha 37).
4. **Escreva o teste contra a FONTE** (README, ADR, schema, doc), nunca copiando
   o valor que o código produz hoje.
5. **Não amanse o portão.** Se um teste reprova depois da sua mudança, a hipótese
   default é que o portão está certo.
6. Um defeito = um commit. Achado novo vira backlog, não anexo.
7. Ao fim de **cada** tarefa: `npm test`, **saída colada**, toda falha explicada.
8. ⚠️ **Comece pela varredura, não pela correção, sempre que o defeito for de
   CLASSE.**
9. **Quando escrever "nenhum outro X faz Y", rode o `grep` ANTES de escrever a
   frase — não depois** (armadilha 40).
10. **Quando um PROMPT afirmar uma contagem em prosa, exija o comando ao lado
    antes de virar premissa** (armadilha 44).
11. **Portão de contagem afirma EXATO**, nunca piso (armadilha 49).

### 3.1 🆕 Armadilhas 50 a 57 — as desta migração, medidas ou previstas

50. ⛔ **O catch-all por NOME de arquivo do Vercel não roteia neste projeto.**
    Medido: `api/[...caminho].mjs` casava um segmento só, e `/api/auth/estado`
    dava 404 do próprio Vercel. **Sempre declare rota por `rewrites`**, e
    **sempre verifique com `curl` em profundidade ≥ 3** depois do deploy.
51. ⛔ **Um `catch` que engole a falha e segue com o default transforma a causa
    numa mensagem sobre outra coisa.** Medido: `app.js` engolia a falha de
    `/api/auth/estado` e a tela acusava "token de sessão ausente nesta aba" —
    e custou uma sessão inteira de diagnóstico. Corrigido em `83813c4`.
    **Todo `catch` que decide por default guarda o erro e o expõe.**
52. ⛔ **`bigint` do Postgres chega como STRING no `pg`.** `row.valor_centavos`
    é `"1234"`, não `1234`. `"1234" + 1` é `"12341"`. Num ledger isso é dinheiro
    errado, silencioso, e nenhum teste que compare com `==` pega. Converta na
    borda, com teste de teto (`tests/teto-monetario.test.mjs` já existe).
53. ⛔ **`timestamptz` volta como `Date`, e o domínio inteiro espera string ISO.**
    `agoraISO()` produz string; `s.expira_em <= agoraISO()` comparando `Date`
    com string coage para algo que **às vezes** acerta. Resolva num lugar só —
    um parser de tipo na borda que devolve ISO — e teste a comparação de sessão
    expirada explicitamente.
54. ⛔ **Pooler em modo transação NÃO suporta prepared statements.** O Supavisor
    na porta **6543** (modo transaction, o que serverless exige) quebra
    `PREPARE`. O `pg` usa prepared statements quando você passa `name` na query.
    Se aparecer `prepared statement "s1" already exists`, é isto. Use a porta
    **5432** (session) só onde houver conexão longa, e **6543** nas funções.
55. ⛔ **`AUTOINCREMENT` do SQLite virou `generated always as identity`, e
    `lastInsertRowid` NÃO EXISTE em Postgres.** São **17** usos. O substituto é
    `INSERT … RETURNING <pk>`, que é melhor (uma viagem em vez de duas), mas
    **cada um dos 17 tem de ser conferido individualmente** — alguns estão
    dentro de `transacao()` e dependem da ordem.
56. ⛔ **`.changes` não existe; é `result.rowCount`.** São **14** usos, e vários
    decidem lógica (`{ encerradas: r.changes }`). Um `undefined` aqui vira `0`
    silencioso, e "logout não encerrou nada" passa despercebido.
57. ⛔ **FTS5 não existe em Postgres, e a tradução MUDA a semântica.**
    `tokenize = "unicode61 remove_diacritics 2"` com `content='transacoes'`
    (external content) vira `tsvector` + `unaccent` + GIN. **Os resultados de
    busca não serão idênticos** — `MATCH` do FTS5 e `@@` do Postgres rankeiam
    diferente. Escreva o teste contra o COMPORTAMENTO PROMETIDO ao usuário
    (acha "padaria" digitando "padaria"), não contra a ordem que o SQLite dava.

---

## 4. ⛔ O MAPA COMPLETO DO QUE RESTA

Quatro listas, separadas por natureza. Nada fora delas.

### 4.A — A migração propriamente dita `[esta fase]`

| # | o quê | tamanho |
|---|---|---|
| A1 | **A decisão do modo local** (§5, M.0) — bloqueia tudo | decisão |
| A2 | Schema do tenant em Postgres: **20 tabelas reais** + 4 views + 6 triggers | grande |
| A3 | **FTS5 → `tsvector` + `unaccent` + GIN** (armadilha 57) | médio |
| A4 | `core/db.mjs` reescrito: a costura sync → async | médio |
| A5 | **284 chamadas `.prepare()`** convertidas, em 30 arquivos | **o maior** |
| A6 | **40 blocos `transacao()`** + 3 `SAVEPOINT` sobre pool | médio |
| A7 | Executor de migrations (`core/migracoes.mjs` é SQLite-específico) | médio |
| A8 | Provisionamento de tenant: `mkdir` vira `create schema` | médio |
| A9 | Camada HTTP: **103** rotas → função do Vercel | grande |
| A10 | **54 suítes** adaptadas; 27 abrem banco | **grande** |
| A11 | As 8 ferramentas de `src/ferramentas/` | médio |
| A12 | Backup/restauração: cópia de arquivo → `pg_dump` por schema | médio |
| A13 | ADR-0060, e os ADRs que esta fase invalida | doc |

### 4.B — O que esta fase DESTRÓI, e precisa de decisão explícita

Não são efeitos colaterais aceitáveis em silêncio. Cada um precisa de linha no
ADR-0060 dizendo o que foi feito:

- **B1 — O modo local.** O README promete *"Local por padrão"* e a interface diz
  *"Seus dados, nesta máquina"* (`src/web/index.html:47`). Com Postgres remoto,
  isso deixa de ser verdade. **É a §5 M.0.**
- **B2 — O funcionamento offline.** Hoje o app roda sem rede. Depois, não.
- **B3 — `PRAGMA journal_mode=WAL` / `synchronous=FULL`** e o `verificarPragmas`
  que os confere (`src/core/db.mjs:102`). Não têm equivalente; o que os
  substitui é a durabilidade do Postgres, e isso é outra afirmação — o portão
  que a media tem de ser reescrito, não apagado.
- **B4 — `verificarIntegridade`** (`PRAGMA integrity_check`). Postgres não tem
  equivalente direto. Decida o que a rota `/api/estado` passa a afirmar.
- **B5 — A invariante "um processo por volume"** (ADR-0056 §1). Ela **deixa de
  valer**, e isso é o único ganho arquitetural real desta fase: várias funções
  podem servir o mesmo banco. Registre-o como o que se comprou.
- **B6 — O ADR-0040** passa a ter uma decisão que o contradiz. **Não o apague:**
  ADR revogado é marcado como revogado, com o ADR que o revoga ao lado.

### 4.C — Bloqueado por ambiente `[não fazível pelo agente]`

- **C1** — a senha do Postgres e a `service_role` key: só o dono as pega no
  painel do Supabase e as põe em `vercel env add`.
- **C2** — `API_ORIGIN` deixa de existir se a API passar a rodar no próprio
  Vercel; se ficar híbrido, é o dono quem decide o valor.
- **C3** — a migração de **dado real**, se já houver assinante em produção.
  ⚠️ **Confira antes de assumir que não há:** `npm run assinantes:contar`.

### 4.D — Depende do mundo real `[humano]`

- **D1** — o checklist de `docs/promocao-live.md` inteiro continua valendo, e
  ganha itens novos (backup do Postgres, restauração testada, cron de retenção
  apontando para o novo desenho).
- **D2** — uma assinatura real de ponta a ponta, com cartão do dono, cancelada
  em seguida. É o único passo que prova o `whsec_`.

---

## 5. FASE M — o plano

### M.0 — ⛔ A DECISÃO DO MODO LOCAL `[P0 — BLOQUEIA TUDO]`

**Não escreva uma linha de código antes de fechar isto.** O produto é hoje duas
coisas no mesmo repositório, e o Postgres só serve uma delas:

```bash
grep -n "Local por padrão\|nesta máquina" README.md src/web/index.html
# README.md:11              "Local por padrão" e não mais "100% local"
# src/web/index.html:47     Seus dados, nesta máquina
sed -n 1,25p src/core/modo.mjs   # o opt-in YF_MODO=hospedado, que falha FECHADO
```

São três saídas, e **só a terceira não mente para o usuário**:

- **(i) Matar o modo local.** O app vira SaaS puro. `servidor.mjs`, o
  `iniciar.bat`, o token por aba e a promessa da interface saem. É a menos
  trabalhosa e a mais honesta **se** o produto for mesmo só SaaS daqui em
  diante. Exige mudar README, a interface e o `docs/`.
- **(ii) Manter as duas camadas.** `node:sqlite` no local, Postgres no
  hospedado, atrás da costura de `core/db.mjs`. **Preserva a promessa e dobra a
  superfície:** toda query passa a ter de funcionar nos dois dialetos, e a suíte
  roda duas vezes. ⚠️ Os dois dialetos divergem exatamente onde esta fase mais
  mexe (FTS, `RETURNING`, tipos), então isto é **caro e permanente**.
- **(iii) Local vira export.** O modo local deixa de ser um servidor e vira uma
  exportação assinada dos dados do usuário. Preserva o espírito ("seus dados são
  seus") sem manter dois bancos.

**Entregável:** a decisão, escrita no ADR-0060, com a alternativa recusada e a
consequência para README e interface. **Só depois siga.**

### M.1 — O schema do tenant, portado `[P0]` (§4.A A2, A3)

Extraia o **estado final**, não as 14 migrations uma a uma — a 014 desfaz a 009,
e replicar isso importaria defeitos. Este script produz o dump:

```js
// scratch/dump-schema.mjs
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { abrir } from '../src/core/db.mjs';
import { migrar } from '../src/core/migracoes.mjs';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yf-schema-'));
const db = abrir(path.join(dir, 'financas.db'));
migrar(db, 'src/migrations');
const linhas = db.prepare(
  `SELECT type, name, sql FROM sqlite_master
    WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'
    ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1
                       WHEN 'view' THEN 2 ELSE 3 END, name`).all();
fs.writeFileSync('scratch/schema-tenant.sql',
  linhas.map((l) => `-- [${l.type}] ${l.name}\n${l.sql};\n`).join('\n'));
```

Medido em 19/08/2026, ele devolve:

```
financas.db {"table":25,"index":34,"view":4,"trigger":6}
```

⚠️ **As 25 "tabelas" incluem 5 do FTS5** — a virtual `transacoes_fts` e as
quatro sombras `_config`, `_data`, `_docsize`, `_idx`. **Tabelas reais: 20.**
Contar 25 e prometer 25 é errar por 5. Confira você mesmo, não confie nesta
linha:

```bash
grep -c "^-- \[table\]" scratch/schema-tenant.sql            # 25
grep -c "^-- \[table\] transacoes_fts" scratch/schema-tenant.sql  # 5
```

As traduções que já sabemos:

| SQLite | Postgres | nota |
|---|---|---|
| `INTEGER PRIMARY KEY AUTOINCREMENT` | `bigint generated always as identity` | armadilha 55 |
| `TEXT` com data ISO | `timestamptz` | armadilha 53 |
| `INTEGER CHECK (x IN (0,1))` | `boolean` | |
| `INTEGER` de centavos | **`bigint`** | regra 1 — nunca `numeric` |
| `GLOB '*[^a-z0-9-]*'` | regex `~ '^[a-z0-9][a-z0-9-]*$'` | GLOB não tem quantificador |
| `STRICT` | nativo | |
| `raise(ABORT, …)` em trigger | `raise exception` em função `plpgsql` | ver abaixo |
| `VIRTUAL TABLE … fts5` | coluna `tsvector` gerada + índice GIN | armadilha 57 |

**Os 6 triggers**, um a um:

- `trg_fts_insert` / `trg_fts_update` / `trg_fts_delete` — **somem.** Uma coluna
  `tsvector` **gerada** (`generated always as (…) stored`) mantém o índice em dia
  sozinha; três triggers viram zero. Este é o único lugar onde a migração
  simplifica, e vale registrá-lo.
- `trg_audit_sem_delete` / `trg_audit_sem_update` — fazem `audit_log` ser
  **append-only**. Portar como trigger `before` que faz `raise exception`, **e**
  reforçar com privilégio (`revoke update, delete on … from <papel da app>`).
  Duas camadas, porque o trigger é contornável por quem pode `alter table`.
- `trg_transacoes_descricao_original_imutavel` — mesma técnica.

**As 4 views** (`v_saldos`, `v_transacoes`, `v_faturas`, `v_assinaturas`)
portam quase direto; confira `IFNULL` → `coalesce` e as datas.

**Entregável:** migration aplicada num schema `tenant_modelo`, mais um portão que
compara a lista de tabelas/índices/constraints contra o inventário esperado.

### M.2 — A costura: `core/db.mjs` reescrito `[P0]` (§4.A A4, A6)

É **o** ponto de alavanca: 284 chamadas passam por aqui. A superfície atual:

```bash
grep -n "^export" src/core/db.mjs
# ErroDeBanco, abrir, verificarPragmas, transacao, emTransacao,
# verificarIntegridade, tabelasDeUsuario, tamanhoDoBancoBytes, fechar
```

Mantenha **os mesmos nomes e a mesma semântica**, agora `async`. `transacao(db,
fn)` toma um cliente do pool, `BEGIN`, roda, `COMMIT`/`ROLLBACK`, e o devolve num
`finally` (regra 22). Os 3 `SAVEPOINT` viram `savepoint`/`release` do Postgres,
que existem com a mesma semântica.

⚠️ **Pool e pooler são coisas diferentes e você precisa dos dois:** `pg.Pool` no
processo, e o **Supavisor** do Supabase na porta 6543 (armadilha 54).

### M.3 — As 284 chamadas `[P0]` (§4.A A5) — a maior tarefa

**Não faça num commit.** Um módulo de domínio por commit, com a suíte daquele
módulo verde antes de passar ao próximo. A ordem sugerida é do menos ao mais
acoplado, para que os erros de método apareçam barato:

```bash
grep -rc "\.prepare(" src/ --include=*.mjs | grep -v ":0" | sort -t: -k2 -n
```

Comece por `src/dominio/admin.mjs` (**12** chamadas): ele é pequeno, tem suíte
própria (`tests/admin.test.mjs`), e é o caminho do login de admin — que é o
objetivo declarado do dono. Termine em `faturas.mjs` (**33**) e
`transacoes.mjs` (**20**), que são os mais entrelaçados.

Em cada arquivo, os três acidentes: `lastInsertRowid` → `RETURNING`
(armadilha 55), `.changes` → `rowCount` (armadilha 56), `bigint` → string
(armadilha 52).

### M.4 — Provisionamento e migrations `[P1]` (§4.A A7, A8)

`criar diretório + copiar migrations` vira `create schema tenant_<slug>` +
aplicar o schema nele. **Valide o slug contra a regex antes de interpolar**
(regra 21). O executor de `core/migracoes.mjs` (checksum, ordem, `_migrations`)
mantém o desenho; muda o dialeto e o alvo.

⚠️ `npm run migrar:frota` passa a iterar schemas, não diretórios. O aviso do
`docs/promocao-live.md` §3 continua valendo.

### M.5 — A camada HTTP no Vercel `[P1]` (§4.A A9)

**Não crie 103 arquivos de função.** Uma função só, catch-all por `rewrites`
(armadilha 50), que chama o roteador existente de `src/http/rotas.mjs` — ele já
faz dispatch, já tem as 5 camadas de `seguranca.mjs`, e já está testado. O que
muda é o adaptador: `Request`/`Response` do Vercel ↔ o que `rotas.mjs` espera.

⚠️ **Limite de corpo.** A função do Vercel aceita **100 MB** hoje (o
`api/proxy.mjs` documenta 4,5 MB, que é número velho — corrija o comentário).
`rotas.mjs` aceita 32 MB (`LIMITE_CORPO`). Confira qual manda.

⚠️ **`seguranca.mjs` camada 3 (allowlist de `Host`)** e a decisão de cookie
`SameSite=Strict` foram desenhadas para o proxy. Com a API na mesma origem, elas
ficam **mais** simples, não menos — mas confira, não presuma.

### M.6 — A suíte `[P1]` (§4.A A10)

**54 suítes, 27 abrem banco.** Elas usam banco temporário em arquivo ou
`:memory:`. O equivalente é um **schema temporário** por suíte, criado e
dropado pelo teste (regra 4), num projeto Supabase **de desenvolvimento** — ou,
melhor, num Postgres local em container.

⛔ **Não rode a suíte contra o projeto de produção.** Nunca.

### M.7 — Ferramentas, backup e retenção `[P2]` (§4.A A11, A12)

As **8** ferramentas de `src/ferramentas/`. `backup.mjs` deixa de copiar arquivo
e passa a `pg_dump --schema=tenant_<slug>`; `restaurarTenant` mantém a ordem
sagrada (confere, **depois** escreve); `varrer-retencao` passa a `drop schema`
(regra 6, quinta operação destrutiva).

### M.8 — ADR-0060 e a documentação `[P1]` (§4.A A13, §4.B)

Um ADR que registre: a decisão da M.0, a alternativa recusada da §1.4 **com o
número**, cada item da §4.B, e o ADR-0040 marcado como revogado por este. Mais
`README.md`, `docs/admin.md`, `docs/schema.md` e `docs/promocao-live.md`.

---

## 6. O que fica de fora desta fase, e por quê

- **Autenticação do Supabase (GoTrue).** O app tem auth próprio, testado, com
  JWT de 15 min e refresh em cookie `HttpOnly` (ADR-0043). Trocá-lo por
  Supabase Auth é outra migração, com outro modelo de ameaça. **Não misture as
  duas** — uma migração de banco que também troca o login não tem como ser
  bissetada quando quebrar.
- **RLS.** Com isolamento por schema (regra 19) e a aplicação falando por papel
  próprio, RLS é uma segunda cinta. Vale ter, **depois**, e com ADR — não no
  meio desta fase.
- **Realtime, Storage, Edge Functions.** Nada disso é necessário.
- **Qualquer ORM.** Regra 8.

---

## 7. FASE M — verificação executável

Rode tudo, cole a saída:

```bash
npm test 2>&1 | grep -E "^ℹ (tests|pass|fail)"
```

```sql
-- nada em public (regra 18)
select count(*) from information_schema.tables where table_schema='public';

-- o registro está inteiro
select table_name from information_schema.tables
 where table_schema='registro' order by table_name;

-- nenhum tenant tem coluna tenant_id (regra 19)
select table_schema, table_name from information_schema.columns
 where column_name='tenant_id' and table_schema like 'tenant_%';

-- nenhuma coluna de dinheiro virou float (regra 1)
select table_schema, table_name, column_name, data_type
  from information_schema.columns
 where column_name like '%centavos%' and data_type <> 'bigint';
```

```bash
# o schema do produto não é alcançável pela API pública (regra 18)
curl -s "https://<ref>.supabase.co/rest/v1/admins?select=*" \
  -H "apikey: <publicável>" -H "Accept-Profile: registro"
# espera-se PGRST106

# o roteamento em profundidade (armadilha 50)
for p in /api/estado /api/auth/estado /api/admin/login /api/a/b/c/d; do
  curl -s -o /dev/null -w "$p %{http_code}\n" "https://yfinnance.vercel.app$p"
done

# a lista de dependências é EXATA (regra 8)
node -e "console.log(JSON.stringify(require('./package.json').dependencies))"
```

---

## 8. Definition of Done

### 8.1 Do trabalho

- [ ] **M.0 decidida e escrita em ADR** antes de qualquer código
- [ ] as **20** tabelas do tenant, **4** views e os **6** triggers portados —
      com a contagem conferida contra o dump, não contra este documento
- [ ] o FTS5 traduzido, e o teste escrito contra o **comportamento prometido**
- [ ] as **284** chamadas convertidas; `grep -rn "\.prepare(" src/` devolve **0**
- [ ] os **17** `lastInsertRowid` e os **14** `.changes` conferidos um a um
- [ ] os **40** `transacao()` sobre pool, com `finally` que devolve o cliente
- [ ] as **54** suítes verdes contra Postgres
- [ ] as **8** ferramentas funcionando
- [ ] ADR-0060 escrito, ADR-0040 marcado como revogado
- [ ] README e a interface honestos quanto à M.0

### 8.2 Das invariantes — cada uma com o comando

- [ ] zero tabelas do produto em `public` (regra 18)
- [ ] zero colunas `tenant_id` em schema de tenant (regra 19)
- [ ] zero colunas de centavos fora de `bigint` (regra 1)
- [ ] zero FK entre `registro.admins` e `usuarios` (regra 20)
- [ ] `PGRST106` para o schema do produto (regra 18)
- [ ] `dependencies` exatamente a lista autorizada (regra 8)
- [ ] as três URLs de `https://api.` continuam três (regra 10)
- [ ] `tests/observabilidade.test.mjs` verde (regra 15)
- [ ] nenhum segredo versionado (regra 14, 16)

### 8.3 Do que NÃO é fechável aqui

- [ ] §4.C inteira nomeada, com quem faz
- [ ] `docs/promocao-live.md` atualizado para o novo desenho
- [ ] ⛔ **produção NÃO promovida sem autorização humana explícita** (regra 13)

---

## 9. A ordem, em uma linha

**M.0** (decidir) → **M.1** (schema) → **M.2** (costura) → **M.3** (as 284, um
módulo por commit, começando por `admin.mjs`) → **M.4** (provisionamento) →
**M.5** (HTTP) → **M.6** (suíte) → **M.7** (ferramentas) → **M.8** (ADR e docs).

⛔ **Não pule a M.0.** Todo o resto herda a resposta dela, e descobrir na M.5
que o modo local precisava viver é refazer a M.2 e a M.3 inteiras.
