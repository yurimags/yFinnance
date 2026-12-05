# Relatório de QA — testes retroativos e de estresse do yFinnance sobre Postgres

**Data:** 04/09/2026 · **Ambiente:** localhost, Windows 11, Node v24.19.0, npm
11.17.0, Postgres 17.6 (Supabase de DESENVOLVIMENTO, `sa-east-1`) · **Base:**
`04caae3`, com `docs/ANDAMENTO-FASE-T.md` modificado e `PROMPT-PAINEL-ADMIN.md`
não rastreado — nenhum dos dois tocado por esta campanha.

> ⚠️ **Este relatório NÃO substitui `docs/qa-relatorio-estresse.md`.** Aquele
> mediu o app de 19/08/2026, que rodava sobre **SQLite**. Este mede o app
> **depois do ADR-0060**, e a maior parte do que ele encontra só existe porque o
> chão mudou. Os dois se leem juntos.

---

## Sumário executivo

A parte **retroativa** está verde e é para ser comemorada: **899 de 899 testes
passam**, e os dez defeitos do relatório de 19/08 estão todos fechados com
portão próprio na suíte (ADR-0058 e ADR-0059). A campanha confirmou três deles
por medição independente — o 413 do corpo grande, o teto monetário e a
paginação no banco — e nenhum regrediu.

A parte de **estresse** encontrou um defeito **crítico e novo**, que a suíte
inteira não pode ver por construção:

> ⛔ **O app não serve requisições concorrentes do MESMO assinante.** Com 10
> requisições simultâneas, **9 respondem 500**. Com 40, **as 40 respondem 500**.
> A causa não é o banco, não é o pool e não é a rede: é que `Banco` guarda o
> cliente e a profundidade da transação como estado de INSTÂNCIA, e o resolvedor
> compartilha UM `Banco` por assinante entre todas as requisições dele.

Isto vale em produção. O contexto de `api/proxy.mjs` é módulo-global **de
propósito**, e o Fluid Compute reaproveita a instância entre invocações
concorrentes — que é exatamente a condição que reproduz o defeito.

O isolamento entre assinantes **não** foi rompido: mesmo com 52 de 60
requisições em 500, nenhuma linha de um assinante apareceu no outro.

---

## 1. Testes retroativos — a suíte

Duas rodadas completas, com a instância **descansada** (`select 1` em 16 ms
antes da primeira; a régua da Fase T é 18 ms).

| rodada | comando | tests | pass | fail | duração |
|---|---|---|---|---|---|
| 1 | `npm test --silent` | 899 | 898 | **1** | 507,9 s |
| 2 | `npm test` | 899 | **899** | **0** | 518,5 s |

```
ℹ tests 899
ℹ pass 899
ℹ fail 0
ℹ duration_ms 518514.8467
```

### ⛔ A falha da rodada 1 foi MINHA, e não do produto

O único `fail` da rodada 1 foi
`` `npm run assinante:excluir tenant --aplicar` SEM `--` `` — e a causa é a
flag `--silent` com que **eu** chamei a suíte.

O teste afirma sobre a linha que o npm **ecoa** antes de rodar o script
(`> node src/ferramentas/excluir-assinante.mjs …`). Rodar a suíte com
`--silent` põe `npm_config_loglevel=silent` no ambiente, e ele é **herdado**
pelo `npm run` filho que o teste inspeciona — que então não imprime o eco, e a
asserção não acha o que procurava. Medido em separado:

```
$ npm_config_loglevel=silent  npm run assinante:excluir -- tenant-inexistente-xyz --aplicar
23:01:49  exclusao      ERRO: este assinante não está no registro — …
   (o banner "> node src/ferramentas/…" NÃO sai)

$ npm run assinante:excluir -- tenant-inexistente-xyz --aplicar
> yfinnance@0.2.0 assinante:excluir
> node src/ferramentas/excluir-assinante.mjs tenant-inexistente-xyz --aplicar
```

A rodada 2, sem a flag, fecha `fail 0`. **Nada no produto mudou entre as duas.**

> ⚠️ Fica como armadilha registrada: `npm test --silent` reprova
> `tests/npm-run.test.mjs`, e a mensagem não dá nenhuma pista da causa.

### Teto de conexões e limpeza — os portões 11 e 13

| medida | antes das rodadas | depois das rodadas | depois da campanha |
|---|---|---|---|
| `select 1` | 16 ms | 15 ms | 15 ms |
| schemas `tenant_%` | 1 (`tenant_preview`) | 1 | 1 |
| linhas em `pg_class` | 834 | **834** | **834** |

⛔ **`pg_class` voltou ao número exato** depois de 1 798 testes. O teardown das
suítes não deixou um schema órfão sequer — o inchaço de catálogo que a Fase Q
teve de limpar à mão não aconteceu. `npm run banco:limpar-testes` confirmou:
*"nenhum schema de teste sobrou"*.

O `tenant_preview` que a limpeza reporta **não é lixo**: é o assinante do
preview do Vercel, sem linha no registro, e foi deixado onde estava.

---

## 2. A campanha de estresse

Nova, em `tests/estresse.mjs`. Não é suíte e não roda no `npm test`.

```bash
YF_PG_POOL_MAX=3 node --import=./tests/setup.mjs tests/estresse.mjs
```

⛔ **`YF_PG_POOL_MAX=3` não é decoração.** `tests/setup.mjs` fixa o pool em `1`,
que é o número certo para a SUÍTE (ADR-0064) e o errado para medir a fila: o de
produção é **3**. Sem essa variável, toda cauda deste relatório sairia
pessimista por um fator que produção não tem.

**Custo:** ~1 700 idas de rede, 96 s de parede. O crédito de burst da instância
não se moveu — `select 1` continuou em 15 ms no fim.

---

## 3. Achados

| # | Severidade | Área | Sintoma | Cenário |
|---|---|---|---|---|
| **A** | **Crítica** | Concorrência / disponibilidade | Duas requisições simultâneas do mesmo assinante corrompem a transação uma da outra. 10 em paralelo → 9×500; 40 → 40×500 | E1, E2, E3, E8, **E9** |
| **B** | **Média** | Superfície pública | Nenhum freio por IP em `/api/auth/login`. 60 tentativas de contas distintas: 60 processadas, p50 de 3,3 s cada | E5 |
| **C** | — | Cota de plano | **Não medível** enquanto A existir: a corrida pela última vaga do plano nem chega a acontecer, porque as 12 requisições morrem antes | E8 |

### ⛔ Achado A — o handle de assinante não é seguro para concorrência

**Severidade: crítica.** É o defeito mais caro que este projeto já registrou
depois do porte, e ele estava invisível para 899 testes verdes.

#### O mecanismo

`src/core/banco.mjs` guarda dois campos como estado de **instância**:

```js
class Banco {
  /** O cliente EMPRESTADO enquanto há transação aberta. `null` fora dela. */
  #cliente = null;
  /** Profundidade de aninhamento, para os SAVEPOINTs. */
  #profundidade = 0;
```

e `src/http/tenants.mjs` mantém **um `Banco` por assinante**, no cache
`abertos`, compartilhado por todas as requisições daquele assinante. Com A
dentro de uma transação e B chegando no meio:

1. **A** — `profundidade === 0` → pega um cliente do pool, `begin`,
   `set_config`, `entrar()` → `profundidade = 1`;
2. **B** — lê `profundidade === 1`, **conclui que está aninhada**, e usa
   `i.cliente`: o cliente de A, no meio da transação de A;
3. as duas passam a emitir consultas no mesmo socket. O `pg` avisa
   `Calling client.query() when the client is already executing a query`, e o
   que sai do outro lado depende do intercalamento.

Pior que o 500: **o trabalho de B vai para dentro da transação de A.** Um
`rollback` de A — uma regra de negócio recusando o pedido de A, coisa
rotineira — carrega junto o que B escreveu.

#### A reprodução mínima (E9) — 12 idas de rede, 2,8 s

```
--- E9 — a causa, isolada: duas transações no mesmo handle
    A: ENTROU
    A: saiu do sleep
    B: ENTROU
    B: saiu do sleep
  A (chegou primeiro): ok (A)
  B (chegou 150 ms depois): REJEITADA -> RELEASE SAVEPOINT can only be used in transaction blocks
  HANDLE COMPARTILHADO: *** QUEBRA CONFIRMADA — uma transação envenenou a outra ***
  o handle ainda responde depois: sim
```

Três assinaturas distintas do mesmo defeito apareceram nas reproduções:

- `RELEASE SAVEPOINT can only be used in transaction blocks`;
- `relation "contas" does not exist` — o `search_path` é **local à transação**,
  e some quando a transação de A termina debaixo de B;
- `current transaction is aborted, commands ignored until end of transaction block`.

⛔ **A JANELA IMPORTA, e é por isso que ninguém tropeçou nisto antes.** Disparar
A e B no mesmo tick **não** reproduz: as duas leem `profundidade === 0` antes de
qualquer uma incrementar, e cada uma pega o próprio cliente. É preciso B chegar
com A **já dentro** do `fn` — que é o caso do HTTP real, e não o de um teste.

#### O efeito pela porta HTTP (E1)

Um assinante, uma conta, `POST /api/transacoes` repetido:

| em paralelo | resultado | p50 | parede |
|---|---|---|---|
| 1 | `{"201": 1}` | 387 ms | 387 ms |
| 10 | **`{"201": 1, "500": 9}`** | 875 ms | 1 195 ms |
| 40 | **`{"500": 40}`** | 2 135 ms | 2 359 ms |
| 120 | **`{"201": 3, "500": 117}`** | 6 395 ms | 6 895 ms |

Das 171 escritas disparadas, **5 foram aceitas**.

O rastro nomeia o lugar, e ele é a primeira coisa que toda rota de API faz:

```
at async #comCliente      (src/core/banco.mjs:147)
at async Banco.um         (src/core/banco.mjs:167)
at async quantosUsuarios  (src/dominio/auth.mjs:272)
at async manipular        (src/http/rotas.mjs:600)
```

#### Não é transitório (E2)

Cinco ondas de 30, em sequência — a onda seguinte só começa quando a anterior
termina:

| onda | resultado |
|---|---|
| 1 | `{"201": 8, "500": 22}` |
| 2 | `{"500": 30}` |
| 3 | `{"500": 30}` |
| 4 | `{"500": 30}` |
| 5 | `{"500": 30}` |

A deriva de p50 entre a onda 1 e a 5 é **−351 ms**: o pool **não** vaza conexão
e o sistema **não** degrada progressivamente. Ele simplesmente não serve
concorrência — e a onda 1, que pegou o handle limpo, é a única que entrega algo.

#### Por que 899 testes verdes não viram

Dentro de um arquivo de teste os casos rodam em **sequência**, e
`--test-concurrency=4` paraleliza **arquivos** — cada um em processo próprio,
com pool próprio e `Banco` próprio. *Duas requisições concorrentes contra o
mesmo handle* é uma situação que a suíte inteira nunca monta.

E o relatório de 19/08 mediu justamente o recíproco em SQLite — *"200 escritas
paralelas → 200×201, zero `SQLITE_BUSY`"* — porque lá cada consulta era uma
chamada síncrona a um arquivo local, sem cliente emprestado e sem estado de
transação no handle. **O defeito nasceu no porte, e nasceu invisível.**

#### ⛔ Vale em produção

`api/proxy.mjs` documenta que o contexto é módulo-global **de propósito**:

> *"Fluid Compute reaproveita a instância entre invocações. Montar o contexto
> dentro do handler abriria um handle novo […] a cada requisição."*

É exatamente a condição do defeito. Duas abas do mesmo cliente, um refresh
enquanto uma listagem carrega, ou a interface disparando duas chamadas na
montagem da tela já bastam.

#### O que corrigir

O estado de transação tem de sair da instância compartilhada. As duas saídas
razoáveis, em ordem de preferência:

1. **Contexto por transação, e não por handle.** `transacao()` cria um objeto
   de banco NOVO, amarrado ao cliente que ela tomou, e passa esse objeto para
   `fn`. `#cliente`/`#profundidade` deixam de existir no handle compartilhado —
   e `emTransacao(banco)` passa a perguntar ao contexto, não ao handle. É a
   correção que ataca a causa, e mantém o cache de handles como está.
2. **`AsyncLocalStorage`** guardando o cliente da transação corrente. Resolve
   sem mudar assinatura de ninguém, mas põe estado implícito no caminho de todo
   dado — e este repo evita isso por princípio.

⚠️ **A correção precisa nascer com o E9 no papel de portão**, e ele tem de
falhar antes e passar depois. Um teste de concorrência que não montar a janela
(B chegando com A já dentro do `fn`) passa com o defeito intacto.

### Achado B — a rota pública não tem freio por IP

**Severidade: média.** É a **melhoria 10** do relatório de 19/08, que o
ADR-0059 §7 nomeou explicitamente como *não feita*. Continua não feita, e agora
está medida.

```
--- E5 — enxurrada em rota pública — existe freio por IP?
  60 logins de contas distintas   n=60  min=1447  p50=3336  p95=5052  max=5172  {"401":60}
  freio por IP: NÃO EXISTE — 60/60 processadas
```

O freio de cinco tentativas de `auth.mjs` é **por conta**. Sessenta tentativas
com sessenta e-mails diferentes nunca o encostam: cada uma é a primeira
tentativa de uma conta que não existe.

O que dá peso ao achado é o **custo por requisição recusada**: p50 de 3,3 s,
p95 de 5,1 s — o hash de senha, que é caro de propósito. Sessenta requisições
não autenticadas ocuparam o servidor por 6,9 s. A assimetria é toda do lado
errado: barato de disparar, caro de recusar.

⚠️ **Interage com o achado A.** Enquanto A existir, uma enxurrada dessas contra
um assinante também derruba as requisições legítimas dele.

### Achado C — a cota do plano não pôde ser medida

O E8 existe para uma pergunta específica: a checagem de cota em
`src/http/rotas.mjs` faz `count()` e **depois** insere, sem trava e sem
transação em volta dos dois —

```js
const atual = await regraDeLimite.contar(ativo.db);   // SELECT count(*)
if (atual >= teto) -> 402
…                                                      // e só DEPOIS a rota INSERE
```

— e em Postgres remoto a janela entre as duas é uma ida de rede inteira. Doze
pedidos simultâneos para a última vaga do plano deveriam mostrar se ela é
furável.

```
  borda montada: 9 contas, teto do plano = 10 (falta 1)
  12 pedidos simultâneos para 1 vaga -> {"500":12}
  contas no fim: 9   teto: 10   EXCEDENTE: -1
```

⛔ **As 12 morreram do achado A antes de chegar à corrida.** A cota terminou
íntegra por acidente, não por defesa: nenhuma conta foi criada porque nenhuma
requisição sobreviveu. **A pergunta segue em aberto**, e o E8 tem de ser
repetido depois da correção de A.

---

## 4. O que foi verificado e está correto

- **Isolamento entre assinantes sob concorrência (E3).** Dois assinantes
  escrevendo ao mesmo tempo, 60 requisições, das quais 52 falharam com o achado
  A — e ainda assim: *"A tem 4 suas, 0 do vizinho; B tem 4 suas, 0 do vizinho"*.
  **`ISOLAMENTO: INTACTO`.** O defeito A é de disponibilidade e de atomicidade;
  ele **não** atravessa a fronteira de schema.
- **Paginação no BANCO (E4).** Com 500 linhas, a última página (`offset 450`)
  custa **0,96×** a primeira — a razão seria proporcional ao volume se alguém
  fatiasse em JS. Leituras saudáveis: listagem 236 ms, totais 138 ms, relatório
  por categoria 206 ms, fluxo de caixa 463 ms (p50).
- **413 no corpo acima de 32 MB (E6).** `118 ms — status 413`. O **bug 8** de
  19/08 (que respondia `ECONNRESET`) está corrigido, como o ADR-0059 §4 afirma.
- **Custo do servidor fora do banco (E7).** `GET /api/saude` ×50: p50 de
  **0 ms**, máximo de 1 ms. Toda a latência dos outros números é banco e rede —
  nenhuma é processamento do app.
- **Os dez achados de 19/08.** Todos com portão na suíte, e os quatro que dão
  para conferir por leitura conferem: `TETO_CENTAVOS = 1_000_000_000`
  (bug 2); `statusDoErro(e, 400)` no `.catch` final de `rotas.mjs` (bug 4);
  `/api/saude` dentro de `PLATAFORMA` (bug 1); faixa `ANO_MINIMO 1900` /
  `ANO_MAXIMO 2100` (bug 7); guarda `Math.abs(total) < n` em
  `parcelamentos.mjs` (bug 5).

---

## 5. Prioridades

| # | O que fazer | Impacto | Esforço |
|---|---|---|---|
| 1 | **Tirar `#cliente`/`#profundidade` do handle compartilhado** (achado A), com o E9 como portão | **Crítico: o produto não serve dois pedidos ao mesmo tempo** | Médio |
| 2 | Repetir o **E8** depois de (1), para finalmente medir a corrida da cota | Alto: é dinheiro do plano | Baixo (já escrito) |
| 3 | Freio por IP em `/api/auth/login`, `/api/auth/registrar` e no webhook (achado B) | Médio | Médio |
| 4 | Pôr um caso de **concorrência real** na suíte — o E9 é o molde | Alto: fecha a classe de defeito que 899 testes não viam | Baixo |
| 5 | Registrar a armadilha do `npm test --silent` | Baixo, mas custa uma hora a quem tropeçar | Baixo |

---

## 6. O que NÃO foi medido — dito em voz alta

- **Perda silenciosa de dado pelo achado A.** O mecanismo permite que o
  trabalho de B seja descartado pelo `rollback` de A com B tendo respondido
  sucesso. Nas três janelas que tentei, **B sempre falhou antes** de chegar
  lá — então o 500 está confirmado e a **perda silenciosa não está**. Ela
  continua sendo consequência plausível do mesmo mecanismo, e não um fato
  medido.
- **Concorrência acima de 120**, e concorrência entre mais de dois assinantes.
- **O comportamento real no Vercel.** O raciocínio de que o defeito vale lá vem
  da leitura de `api/proxy.mjs` e do modelo do Fluid Compute; **nenhuma
  requisição foi disparada contra o preview** nesta campanha.
- **A cota de `transacoes`** (20 000 no plano essencial). Só `POST /api/contas`
  está em `LIMITES_POR_ROTA`, e 20 000 inserções estouram o orçamento da
  campanha.
- **Qualquer coisa de interface.** Sem navegador, como no relatório anterior.
- **A rodada TRIPLA da Fase T (T.4).** Foram **duas** rodadas, e a primeira saiu
  contaminada pela minha `--silent`. Isto **não** fecha o T.4, e o
  `docs/ANDAMENTO-FASE-T.md` não foi alterado por esta campanha.
