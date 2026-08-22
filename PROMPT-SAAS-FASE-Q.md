# PROMPT — FASE Q: a suíte fica verde, e só então o resto da Fase P acontece

> **Para quem executa:** este arquivo é a ordem de serviço. O estado vivo mora em
> **`docs/ANDAMENTO-FASE-Q.md`**, e a primeira coisa que você faz nesta fase é
> abrir aquele arquivo. Ele não é um relatório de encerramento — é o painel, e
> ele se atualiza **durante**, nunca depois.

**De onde isto vem:** a Fase P fechou **parcialmente**. Um passo de nove ficou
`OK` (o P.0), e o P.1 — a suíte verde — revelou-se muito maior do que o prompt
da P supunha. A Fase Q carrega o que sobrou **com todo o diagnóstico já medido
junto**, para que ninguém gaste a primeira hora redescobrindo o que já custou
caro.

⛔ **NÃO refaça o diagnóstico do §3.** Ele está medido, com data. Refazê-lo é
gastar o dia que a Fase P gastou.

**Objetivo:** a suíte fecha `ℹ fail 0` em três rodadas seguidas, e a partir daí
os passos que a P deixou em aberto acontecem na ordem em que dependem uns dos
outros.

**Arquitetura:** Postgres/Supabase multi-assinante com isolamento por schema
(ADR-0060, ADR-0041); API como função Vercel sem disco; cobrança por Stripe
hospedado, com o app nunca vendo cartão (ADR-0045).

**Pilha:** Node 22+, uma dependência (`pg` 8.23.0), `node --test` nativo, sem
bundler, sem framework.

**Fase anterior:** `PROMPT-SAAS-FASE-P.md` · **Andamento dela:** `docs/ANDAMENTO-FASE-P.md`
**Estado vivo desta:** `docs/ANDAMENTO-FASE-Q.md`
**Commit base:** `5b17e54`

---

## §0 — A REGRA DE OURO DESTA FASE

⛔ **`docs/ANDAMENTO-FASE-Q.md` É ATUALIZADO EM TEMPO REAL, A CADA EXECUÇÃO.**

**Antes de começar um passo** → marque-o `EM ANDAMENTO` no §2 e abra a linha no
diário do §4.

**Ao terminar um passo** → marque `OK` **e cole a saída real do comando** no §3.
Um passo sem evidência colada não está `OK`, está `EM ANDAMENTO`.

**Quando falhar** → marque `FALHOU`, cole o erro **literal** (não a sua paráfrase
dele), e abra linha no §5.

**Quando descobrir qualquer coisa que ninguém sabia** → linha no §5, mesmo que
não mude o plano. Especialmente se não mudar o plano.

⚠️ **Nunca marque `OK` por antecipação.** ⚠️ **Se você parar no meio**, o arquivo
tem de estar consistente **naquele instante**. ⚠️ **Uma atualização por evento**,
não uma no fim de tudo.

---

## §1 — A régua, dada pelo dono (inalterada desde a Fase P)

| escopo | o que conta como pronto |
|---|---|
| **DEV** | totalmente pronto e funcional: suíte 100% verde, app sobe, rotas respondem, importação e assistente funcionando |
| **PRODUÇÃO** | **apenas** o banco criado, espelhando a **estrutura** do dev. Vazio |
| **Deploy** | **só Vercel**, e **só preview**. `--prod` está fora |
| **Stripe** | configurado por inteiro. **Nenhuma cobrança executada** |

⛔ **Fora de escopo, e não invente escopo:** promover para produção, apontar DNS,
comprar domínio, vender para alguém, cobrar de alguém, migrar dado real.

---

## §2 — Restrições que valem em todo passo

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

### E mais três, que a Fase P descobriu na pele

11. **A suíte nunca roda com outra rodada em curso.** Duas rodadas contra o mesmo
    Postgres produzem erros inventados (`relation … does not exist`) que somem em
    isolamento — e você vai perder horas caçando um defeito que não existe.
12. **Interromper a suíte é matar a ÁRVORE, não o `npm`.** `node --test` deixa um
    processo por arquivo. Doze sobreviventes derrubaram o banco de dev inteiro
    por vinte minutos, para todo mundo, inclusive para a API do Supabase.
13. **Toda sessão de testes termina com a limpeza de schemas.** Ver o P.0 desta
    fase: a ferramenta oficial não dá conta sozinha hoje.

---

## §3 — O QUE JÁ FOI MEDIDO. NÃO REFAÇA.

Esta seção existe para você não gastar a primeira hora redescobrindo o que a
Fase P descobriu. Cada linha tem data.

### 3.1 — O Postgres de dev (RESOLVIDO, mas leia)

O projeto estava em somente-leitura. **Está destravado** desde 21/08/2026.

A trava **não** era `ALTER DATABASE`: era `ALTER SYSTEM`, em
`/data/pgdata/postgresql.auto.conf` linha 3, no **cluster**. Por isso o próprio
`ALTER DATABASE` era recusado com `25006`. A sequência que funciona, se voltar:

```sql
set default_transaction_read_only = off;                       -- na SESSÃO, primeiro
alter database postgres set default_transaction_read_only = 'off';
```

E então **reconectar** para conferir. Escrita provada pelas duas portas.

⚠️ **A trava volta se a cota estourar de novo.** Ela é a consequência, não a
causa; a causa é schema de teste acumulado.

### 3.2 — A suíte: a linha de base honesta

| momento | tests | pass | fail |
|---|---|---|---|
| com o banco travado (21/08, manhã) | 684 | 356 | 328 |
| **destravado, antes de qualquer conserto** | **815** | **493** | **322** |

⛔ **A trava NÃO era a causa das falhas em massa.** Destravar mudou o `fail` de
328 para 322 — e o `tests` de 684 para 815, porque com o banco travado a suíte
**abortava no meio** e 131 testes nunca eram contados.

O vermelho é anterior à trava: **a Fase O migrou o `src/` para Postgres e não
migrou a suíte.**

### 3.3 — As causas, com contagem

| # | causa | ocorrências | estado |
|---|---|---|---|
| C-1 | `db.prepare is not a function` — teste ainda na API do SQLite | 41 | **em grande parte corrigida** (`6760e33`) |
| C-2 | `assert.throws` sobre função async — nunca lança | 18 | parcialmente corrigida |
| C-3 | `int8` do Postgres chegando como string (`'-14590' !== -14590`) | 19 | ✅ **corrigida** (`c32a03d`) |
| C-4 | `contaId precisa ser inteiro` — cascata da C-3 | 11 | ✅ **corrigida** junto |
| C-5 | `await` esquecido em teste (`listar(...).find is not a function`) | ~30 | parcialmente (`43d49ff`) |
| C-6 | testes da era do disco (`dirDados`, `caminhosDoTenant`) | 19 arquivos | **em aberto — é o grosso do Q.1** |
| C-8 | `await` esquecido no `src/` | 1 | ✅ **corrigida** (`77db029`) |

### 3.4 — Os sete commits que a Fase P deixou

```
5b17e54 fix(infra): o medidor de frota media descritores, que o Postgres não tem mais
43d49ff test(relatorios): 22 promessas usadas como valor no cenário
6760e33 test(p1): a suíte ainda falava SQLite — 82 chamadas e quatro portões de catálogo
a1cc2f1 fix(testes): a suíte em paralelo estourava o teto de conexões e travava inteira
e416a1c docs(backup): o comentário afirmava que bigint sempre chega como string
77db029 fix(entrada): faltava um await em categorizar, e o estrago aparecia noutro teste
c32a03d fix(banco): o int8 do Postgres chegava como string, e o dinheiro somava concatenando
```

### 3.5 — O Stripe (medido em 21/08/2026, NÃO reconfira)

```
contas disponíveis : acct_1U5DPo2MxD6YAe57 ("yTech")   livemode: true
produtos           : 0
preços             : 0
webhook endpoints  : 0
```

A credencial funciona. A **configuração não existe**. E só há contexto LIVE
neste conector — não há sandbox. Ver **D-1** no §6 do andamento.

### 3.6 — ⛔ A instância de dev estava ESTRANGULADA ao fim da Fase P

Medido em 21/08/2026, entre 20:40 e 20:50: o mesmo teste que levava 2-3 s passou
a levar **76 a 220 segundos**. Não é o código, e não é inchaço de catálogo —
1311 objetos e 148 MB. É o crédito de burst de CPU/IO da instância grátis do
Supabase, esgotado por um dia de rodadas.

⚠️ **Enquanto isso durar, a Fase Q não tem como medir nada.** O Q.0 começa
conferindo se recuperou: um teste avulso em 2-3 s diz que sim; em 100 s diz que
não. E a decisão **D-6** — que é a que destrava esta fase — está no §6 do
andamento.

⚠️ **148 MB com ZERO assinantes.** O espaço não voltou quando os schemas caíram.
É a mesma assinatura do incidente que abriu a Fase P, e o plano grátis dá 500 MB.

### 3.7 — O que mais foi medido, em uma linha cada

- `DATABASE_URL_SESSAO` (5432) é **IPv6-only** e intermitente: recusa conexão
  enquanto o banco está sob carga, e volta sozinha. O P.7 depende dela.
- `max_connections = 60` no projeto de dev.
- `npm run banco:limpar-testes` **não termina** pelo pooler: `statement timeout`.
  Pela porta de sessão, com `set statement_timeout = '180s'`, termina.
- O Vercel CLI **não está instalado** nesta máquina.
- `ADR-0061` nunca foi escrito — a numeração pula 0060 → 0062.
- O GSAP **não é MIT**, e o app passa a cobrar. Ver **D-4**.

---

## §4 — Ordem de execução, e por que é esta

```
Q.0 higiene do banco ──> Q.1 injeção nas ferramentas de frota ──> Q.2 suíte verde
                                                                      │
                    ┌─────────────────────────────────────────────────┤
                    ▼                                                 ▼
              Q.3 infra/                                    Q.4 importação ──> Q.5 assistente
                                                                      │              │
                                                            Q.7 deploy Vercel <──────┘
                                                                      │
                                                            Q.8 banco de produção
Q.6 Stripe (independente, ver D-1)                                    │
                                                            Q.9 documentação
```

**Q.1 vem antes do Q.2** e isso é a lição mais cara da Fase P: cinco arquivos de
teste **não têm como ficar verdes** enquanto `migrarTenants`, `varrerRetencao` e
`contarAssinantes` descobrirem o mundo sozinhas. Tentar consertá-los antes é
consertar o sintoma.

---

## Q.0 — Higiene do banco, antes de qualquer medição

**Bloqueia:** tudo. É rápido e é obrigatório.

- [ ] **Passo 0 — a instância recuperou?**

Rode UM arquivo de teste barato e cronometre:

```bash
node --disable-warning=ExperimentalWarning --import=./tests/setup.mjs --test tests/conexao.test.mjs
```

2-3 s por caso: recuperou, siga. 100 s por caso: **não recuperou** — pare e vá
para **D-6** no §6 do andamento. Insistir só gasta mais crédito e mede ruído.

- [ ] **Passo 1 — conte os schemas órfãos e o tamanho do banco**

```sql
select
  (select count(*) from pg_namespace where nspname like 'tenant\_teste-%') as de_teste,
  (select count(*) from pg_namespace where nspname like 'tenant\_%')       as tenants,
  pg_size_pretty(pg_database_size(current_database()))                     as tamanho,
  current_setting('default_transaction_read_only')                         as somente_leitura;
```

- [ ] **Passo 2 — derrube os órfãos pela porta de SESSÃO**

⚠️ Pelo pooler não funciona: `canceling statement due to statement timeout`.
Pela sessão, com `set statement_timeout = '180s'` antes, funciona — um `drop
schema … cascade` por vez.

⚠️ **E há órfãos que a marca `teste-` NÃO pega**: `manutencao.test.mjs`,
`retencao-varredura.test.mjs`, `provisionar.test.mjs` e `isolamento.test.mjs`
provisionam assinantes com tenant **sorteado**, com forma de assinante real, e
não os derrubam. Compare `pg_namespace` com a tabela `assinantes` do registro:
schema de tenant sem linha no registro é órfão.

⛔ **Cuidado mortal aqui.** A distinção entre schema de teste e schema de cliente
pagante é o hífen (ver `MARCA_DE_TESTE` em `tests/ajuda.mjs`). Uma limpeza que
erre a conta por um caractere apaga banco de cliente, e não há como desfazer.
Hoje não há cliente nenhum — e é exatamente por isso que a hora de acertar a
ferramenta é agora.

- [ ] **Passo 3 — conserte `npm run banco:limpar-testes`**

Ela é a ferramenta que evita o incidente que abriu a Fase P, e hoje ela falha
justamente quando é mais necessária: com muitos schemas acumulados.

O conserto: usar a conexão de **sessão**, subir o `statement_timeout` da própria
sessão, e derrubar **um schema por comando** — nunca uma consulta longa que
cancela no meio e não derruba nada.

- [ ] **Passo 4 — andamento:** `OK`, com o antes e o depois de tamanho e contagem.

---

## Q.1 — As ferramentas de frota param de descobrir o mundo sozinhas

**Depende de:** Q.0. **Bloqueia:** Q.2.

### O problema, medido

`migrarTenants`, `varrerRetencao` e `contarAssinantes` (em `src/manutencao.mjs`)
chamam `listarSchemasDeTenant()` e `assinantes.abrirRegistro()` **sem parâmetro
nenhum**. Elas varrem todo schema `tenant_%` do banco e abrem o registro global.

Na era do SQLite isso era seguro de graça: cada teste tinha o próprio
`dirDados`, e "a frota" era o que estivesse naquele diretório. Em Postgres não
há equivalente — o teste roda contra o mesmo banco de todos os outros, e:

- `tests/manutencao.test.mjs` tenta migrar os schemas temporários de qualquer
  suíte que esteja rodando ao mesmo tempo;
- `tests/retencao-varredura.test.mjs` está **incoerente hoje**: `montar()`
  provisiona no registro **real** e procura os assinantes num registro
  **temporário** (`registroMigrado()`). Nunca acha.

### O conserto

- [ ] **Q.1.1 — injeção, como `provisionarAssinante` já faz**

`provisionarAssinante({ …, registro })` já aceita o registro por parâmetro. Faça
o mesmo nas três:

```
migrarTenants({ registro = null, tenants = null, … })
varrerRetencao({ registro = null, tenants = null, … })
contarAssinantes({ registro = null, tenants = null, … })
```

`registro` nulo continua abrindo o global — **nada muda para quem chama hoje**.
`tenants` nulo continua varrendo tudo.

⚠️ **Não invente um filtro por prefixo de string.** Passe a LISTA de tenants, ou
um registro cuja tabela `assinantes` já é a lista. Um filtro por prefixo
convidaria alguém a escrever `'teste-'` em produção, e a Fase P já mostrou o
tamanho do estrago quando a distinção entre schema de teste e de cliente vira
uma comparação de texto.

- [ ] **Q.1.2 — `ok: false` na lista vazia continua valendo**

É o comportamento que impede "migrei todos os zero clientes" de parecer sucesso
quando a `DATABASE_URL` aponta para o banco errado. A injeção **não pode**
afrouxá-lo: uma lista injetada vazia é tão suspeita quanto uma descoberta vazia.

- [ ] **Q.1.3 — reescreva os cinco arquivos que dependem disso**

`manutencao`, `retencao-varredura`, `retencao`, `multiassinante`, `exclusao`.
Cada um monta a própria frota, passa-a por parâmetro, e **derruba tudo o que
criou no `after`** — inclusive as linhas do registro.

- [ ] **Q.1.4 — commit e andamento**, com a saída dos cinco arquivos.

---

## Q.2 — A suíte fica 100% verde

**Depende de:** Q.1.

- [ ] **Q.2.1 — meça de novo, e registre**

```bash
npm test 2>&1 | tee /tmp/baseline-q2.txt | tail -20
```

⚠️ **Sem nenhuma outra rodada em curso** (restrição 11).

- [ ] **Q.2.2 — amplie o portão `await-esquecido` para `tests/` e `infra/`**

Ele hoje só varre `src/`. Apontado para `tests/`, acusou 66 suspeitas, e as 22
de `relatorios.test.mjs` eram **reais** — o cenário inteiro não gravava nada e
os relatórios passavam conferidos contra um banco vazio.

⚠️ Espere falso positivo em `banco.test.mjs` (promessa passada a
`assert.rejects`) e no próprio `await-esquecido.test.mjs` (as fixtures dele).
Ou o portão ganha uma exceção para "chamada como ARGUMENTO", ou esses pontos
ganham a anotação `await-ok` com a razão escrita ao lado.

- [ ] **Q.2.3 — os arquivos da era do disco, um a um**

Dezenove arquivos ainda importam `raizDosTenants`, `caminhosDoTenant`,
`dirDados` ou `:memory:`. Para cada um, a pergunta é sempre a mesma, e ela **não
é** "como faço isto compilar":

> **o que este caso afirmava, e como isso se diz em Postgres?**

Exemplos já resolvidos na Fase P, para calibrar:

| era | virou |
|---|---|
| "o registro é um ARQUIVO fora da raiz dos tenants" | "o registro é o schema `registro`, e nenhum tenant pode ter esse nome" |
| `PRAGMA foreign_key_check` | consulta por órfão — em Postgres a FK é sempre exigida, e o órfão não chega a existir |
| `sqlite_master` | `information_schema`, **sempre** limitado a `current_schema()` |
| `errcode 1555` | SQLSTATE `23505` |
| backup por cópia de arquivo | dump lógico + schema novo + DDL + dump por cima |

⛔ **`information_schema` sem `current_schema()` é a armadilha desta fase.** A
varredura anti-vazamento de `isolamento.test.mjs` passaria por acidente, olhando
o banco inteiro.

- [ ] **Q.2.4 — decida o `desempenho.test.mjs` (D-5) antes de tocá-lo**

Ele insere 50.000 linhas, uma a uma. Contra Supabase são 50.000 idas de rede e
dezenas de MB no mesmo banco cuja cota estourada abriu a Fase P. **Pare e
pergunte** — está no §6 do andamento.

- [ ] **Q.2.5 — três rodadas seguidas**

```bash
for i in 1 2 3; do npm test 2>&1 | tail -6; done
```

Esperado, nas três: `ℹ fail 0`. E o **mesmo** número de testes nas três — se
oscilar, alguma suíte abortou no meio.

- [ ] **Q.2.6 — limpe, e confirme que o banco não inchou.**

- [ ] **Q.2.7 — andamento:** `OK`, com o bloco `ℹ fail 0` das três rodadas.

---

## Q.3 — Os medidores de `infra/`

**Depende de:** Q.2 (não meça contra suíte vermelha).

`infra/medir-frota.mjs` **já foi reescrito** na Fase P: a contagem de descritores
saiu (mede o nada em Postgres), o N padrão caiu de 50 para 5, e o script passou a
derrubar o que cria. **Falta rodá-lo e colar a saída.**

- [ ] **Q.3.1 — rode o `medir-frota` e cole o resultado**

```bash
node infra/medir-frota.mjs
```

Nada pode sair `[object Promise]`, `undefined` ou `NaN`. E, ao terminar,
`pg_namespace` tem de voltar à contagem de antes.

- [ ] **Q.3.2 — os outros dois medem um mundo que encolheu**

`medir-caminhos-resposta.mjs` e `medir-erro-resposta.mjs` existem para provar que
o **caminho absoluto do volume** não vaza na resposta, e produzem o erro
QUEBRANDO os diretórios do volume.

Numa função Vercel não há volume. No caminho do operador (backup, exportação)
ainda há — `DIR_ANEXOS_PADRAO` continua existindo em `src/app.mjs`.

⛔ **Eles não estão "quebrados por um import".** O porte tem de dizer, no
cabeçalho de cada um, **qual mundo ele continua medindo** — senão vira portão que
passa por não ter o que testar, que é pior que portão nenhum.

- [ ] **Q.3.3 — commit e andamento**, com a saída dos três.

---

## Q.4 — A importação de extratos volta

**Depende de:** Q.2.

### O problema, e por que a solução é esta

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

Escolhido porque cabe na **regra de uma dependência só**. Vercel Blob ou Supabase
Storage exigiriam revogar essa regra com ADR — e essa é uma decisão de produto,
não de execução. Se você achar que a regra deveria cair, **pare e pergunte**.

- [ ] **Q.4.1 — Migration: a tabela dos bytes**

Migration nova em `src/migrations-pg/tenant/` (numeração seguinte à `002`).
Nunca edite uma aplicada.

A tabela guarda: id, nome do arquivo, tipo declarado, tamanho, os bytes em
`bytea`, o hash (o dedupe já depende dele), e o instante. Um teto de tamanho
**no banco**, com `CHECK` — não só na rota.

⚠️ **Prazo de vida.** Decida-o, escreva-o na migration, e registre a decisão no
ADR do Q.9 — senão o banco de todo assinante cresce sem teto e o incidente do
P.0 volta pela porta dos fundos.

- [ ] **Q.4.2 — O parser de multipart, com teste antes**

Sem dependência: `multipart/form-data` é formato de fronteira e delimitador, e a
stdlib basta. Escreva o teste primeiro, e faça-o falhar. Os casos que importam
mais que o caminho feliz:

- corpo maior que o teto → **413**, e o corpo **não** é lido inteiro na memória
  antes de recusar;
- fronteira ausente ou malformada → **400** com o campo nomeado;
- zero arquivos → 400, e não 500;
- dois arquivos quando a rota aceita um → recusa explícita;
- nome de arquivo com `../`, byte nulo ou barra → **nunca** vira caminho. Aqui
  não há caminho nenhum, e é o ponto: o nome é **dado**, não endereço.

- [ ] **Q.4.3 — A rota de upload**

`POST /api/importar/upload`. Ela é **mutação**, logo passa por tudo que
`seguranca.mjs` exige de mutação: `Origin`, método, sessão, entitlement.
Devolve o id do arquivo guardado. Não interpreta nada.

- [ ] **Q.4.4 — As três rotas de `501` voltam a funcionar**

Agora leem do `bytea`, pelo id, em vez de do disco.

⛔ **Apague a função `importacaoDesligada()` e o comentário do ADR-0062 acima
dela.** A explicação passa a viver no ADR do Q.9.

- [ ] **Q.4.5 — O ciclo inteiro, num teste só**

**upload → inspecionar → prévia → confirmar → os lançamentos existem → desfazer
→ eles somem.** Mais os dois que protegem as regras do produto:

- reimportar o mesmo arquivo não duplica nada;
- o arquivo de um assinante é invisível para outro.

- [ ] **Q.4.6 — commit e andamento.**

---

## Q.5 — O assistente do Telegram volta

**Depende de:** Q.4 (compartilha o armazenamento), Q.7 (webhook precisa de URL).

⚠️ **Leia D-2 no §6 do andamento antes de começar.** Se ainda estiver aberta,
faça o Q.5.1 e o Q.5.2 e pare.

- [ ] **Q.5.1 — Polling vira webhook**

`POST /api/telegram/webhook`. ⛔ Rota pública sem sessão: exceção estreita,
documentada, com autenticação própria. O Telegram oferece `secret_token`, no
header `X-Telegram-Bot-Api-Secret-Token`. **Compare em tempo constante**, como o
`stripe.mjs` já faz. Copie o que está provado ali.

⚠️ **`TELEGRAM_CHAT_ID` continua obrigatório.** Mensagem de remetente
desconhecido é ignorada **em silêncio** — responder "não autorizado" confirmaria
a um estranho que o bot existe e é de alguém.

- [ ] **Q.5.2 — Anexos vão para o `bytea` do Q.4**

Reaproveite a tabela do Q.4.1. Duas tabelas de bytes com prazos diferentes é como
se descobre, meses depois, que só uma estava sendo limpa.

- [ ] **Q.5.3 — Idempotência, porque o Telegram reentrega**

Guarde o `update_id` e ignore repetido — como `stripe_eventos` faz com
`event_id`. Sem isso, uma reentrega vira lançamento duplicado.

- [ ] **Q.5.4 — Nada vira lançamento sozinho**

Tudo para na caixa de entrada. Quem quiser o contrário liga
`assistente_lancar_direto`, e mesmo assim só passa direto o que tiver valor,
conta, categoria **e** confiança ≥ 80.

- [ ] **Q.5.5 — Teste com o `fetch` injetado.** Nenhum teste chama a API do
      Telegram de verdade.

- [ ] **Q.5.6 — commit e andamento.**

---

## Q.6 — Stripe configurado

**Independente dos demais.** ⛔ **Leia D-1 antes de escrever qualquer coisa.**

⛔ **NENHUMA COBRANÇA.** Criar produto, preço, link e webhook não cobra ninguém.
Abrir o Payment Link e pagar, sim. **Este passo termina no link criado, nunca no
link usado.**

- [ ] **Q.6.1 — produto e preço recorrente mensal em BRL**, valor definido pelo
      dono. ⚠️ Preço no Stripe é **imutável**.
- [ ] **Q.6.2 — Payment Link em modo assinatura.** O app **não cria sessão de
      checkout** (ADR-0045 §2). ⚠️ O e-mail que o link coleta é a chave que liga
      o pagamento à conta (ADR-0042 §7.1).
- [ ] **Q.6.3 — endpoint de webhook**, apontando para a URL do Q.7, com os seis
      eventos que o app trata e só eles.
- [ ] **Q.6.4 — as três variáveis em ambiente.** ⛔ Nenhuma entra no git, nem no
      `.env.example`, nem colada no andamento. Lá vão só os ids públicos.
- [ ] **Q.6.5 — prove a rotação** (`rotacao.test.mjs`) com a configuração real.
- [ ] **Q.6.6 — andamento:** `OK`, com os ids públicos.

---

## Q.7 — Preview na Vercel

**Depende de:** Q.2.

- [ ] **Q.7.1 — instale a CLI** (`npm i -g vercel`) — ela não existe nesta máquina.
- [ ] **Q.7.2 — `vercel link`.**
- [ ] **Q.7.3 — as variáveis de ambiente**, via `vercel env add <NOME> preview`:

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

- [ ] **Q.7.4 — `vercel deploy`.** ⛔ `--prod` está fora do escopo.
- [ ] **Q.7.5 — fumaça contra a URL do preview**

| o quê | esperado |
|---|---|
| a interface carrega | 200, console sem erro de CSP |
| rota de dados sem token | **401** |
| `Host` forjado | **403** |
| mutação via `GET` | **405** |
| headers de resposta | CSP, `nosniff`, `X-Frame-Options`, HSTS |
| webhook do Stripe com assinatura inválida | **400**, e nada gravado |

- [ ] **Q.7.6 — andamento:** `OK`, com a URL e as respostas.

---

## Q.8 — O banco de PRODUÇÃO

**Depende de:** Q.2.

**Escopo estrito: criar o projeto e aplicar a estrutura.** Nasce **vazio**.

- [ ] **Q.8.1 — crie o projeto Supabase de produção**, região `sa-east-1`.
      ⚠️ Nome que não se confunda com o de dev.
- [ ] **Q.8.2 — aplique as migrations, nesta ordem**

```
src/migrations-pg/bootstrap/001-extensoes-e-util.sql
src/migrations-pg/registro/001-inicial.sql
src/migrations-pg/tenant/001-inicial.sql
src/migrations-pg/tenant/002-semear.sql
```

Mais a que o Q.4.1 acrescentou.

⚠️ Use `DATABASE_URL_SESSAO` (5432), não o pooler. E veja o §3.6: essa porta é
IPv6-only e recusa conexão enquanto o banco está sob carga. Não conclua que ela
"não funciona" na primeira tentativa.

- [ ] **Q.8.3 — prove que espelha.** Extraia de `information_schema`, nos dois
      bancos, tabelas/colunas/tipos/`NOT NULL`/defaults/chaves/índices, ordenado,
      e **diffe**. Esperado: **diff vazio**.
- [ ] **Q.8.4 — confirme que está vazio.**
- [ ] **Q.8.5 — andamento:** `OK`, com o diff vazio colado.

⛔ **A `DATABASE_URL` de produção NÃO entra no `.env` local, nem no preview da
Vercel.** Uma suíte de testes apontada para produção é como se perde tudo.

---

## Q.9 — A documentação para de mentir

**Depende de:** todos os anteriores.

| arquivo | o que está errado hoje |
|---|---|
| `README.md` | descreve o modo local SQLite, morto na Fase O. Anuncia "433 de 434 testes verdes", número de outra era |
| `docs/schema.md` | descreve o schema **SQLite v14**, não o Postgres |
| `docs/decisoes.md` | **ADR-0061 não existe** — a numeração pula 0060 → 0062 |

- [ ] **Q.9.1 — reescreva o `README.md`.** Sai `iniciar.bat`, sai "seus dados
      nesta máquina", sai SQLite. Entra Postgres, o modelo hospedado, a cobrança.

⚠️ **A tabela de suítes é derivada, e tem portão** (`local.test.mjs`). Suíte nova
precisa de linha, senão `npm test` fica vermelho por documentação.
⚠️ **Não escreva número de testes à mão** — ou o deriva, ou não escreve.
⚠️ **O GSAP não é MIT** e o app passa a cobrar. É **D-4**, e é do dono.

- [ ] **Q.9.2 — reescreva `docs/schema.md` para o Postgres**, com a divisão entre
      schema de **registro** e schema de **tenant**.
- [ ] **Q.9.3 — escreva o ADR-0061** (divisão entre dev e produção). ⚠️ Não
      renumere nada para "fechar o buraco".
- [ ] **Q.9.4 — escreva o ADR da religação** (importação e assistente). Diga o que
      mudou desde o 0062, por que `bytea`, o prazo de vida dos arquivos, e como o
      webhook do Telegram se autentica. ⛔ **Não edite o ADR-0062** para fingir
      que a decisão sempre foi esta.
- [ ] **Q.9.5 — escreva também o ADR do teto de conexões da suíte.** O
      `--test-concurrency=4` e o `YF_PG_POOL_MAX=1` são decisão, não configuração
      acidental — e sem registro alguém os "otimiza" de volta.
- [ ] **Q.9.6 — commit e andamento:** `OK`.

---

## §5 — Encerramento

A Fase Q está fechada quando, e só quando:

- [ ] os dez passos estão `OK` no `docs/ANDAMENTO-FASE-Q.md`, **cada um com
      evidência colada**;
- [ ] `npm test` fecha `ℹ fail 0` em **três rodadas seguidas**, com o mesmo
      número de testes nas três;
- [ ] o preview da Vercel responde, e as seis fumaças do Q.7.5 batem;
- [ ] o banco de produção existe, espelha a estrutura do dev (diff vazio) e está
      vazio;
- [ ] a limpeza de schemas rodou por último, e o banco de dev não ficou inchado;
- [ ] `README.md` e `docs/schema.md` descrevem o produto que **existe**;
- [ ] nenhuma decisão do §6 do andamento ficou aberta sem o dono ter respondido.

---

## §6 — AS DUAS SAÍDAS: como esta fase termina

⛔ **A Fase Q não termina em silêncio.** Duas saídas, e você **tem de tomar uma**.

**Antes de escolher, confira o §2 do `docs/ANDAMENTO-FASE-Q.md`.** A saída sai da
tabela de placar, não da sua impressão de como foi a sessão.

⚠️ **Um passo sem evidência colada NÃO está `OK`.**

### SAÍDA A — sobrou qualquer coisa pendente

**Gatilho:** um único item fora de `OK`, ou decisão do §6 ainda sem resposta.

- [ ] **A.1 — crie `PROMPT-SAAS-FASE-R.md`**, seguindo esta série.
- [ ] **A.2 — crie `docs/ANDAMENTO-FASE-R.md`**, com a mesma estrutura.
- [ ] **A.3 — o novo prompt carrega, e não recomeça:** os passos que sobraram,
      **o que já foi medido** (§3 desta e §3/§5 do andamento), os achados, as
      decisões abertas, e os portões do §2 na íntegra.

⛔ **Transcreva o diagnóstico, não mande refazê-lo.**

- [ ] **A.4 — feche o andamento da Q** com a linha final no diário.
- [ ] **A.5 — diga ao dono, em texto claro:** o que ficou pronto, o que não
      ficou, **por quê**, e onde está o próximo prompt. Sem maquiar o placar.

### SAÍDA B — os dez passos estão `OK`, com evidência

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

     ═══════════════════════════════════════════════════════════════
       FASE Q FECHADA — 10 de 10 passos OK, todos com evidência
     ═══════════════════════════════════════════════════════════════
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

## §7 — Se você é um agente lendo isto do zero

1. Abra **`docs/ANDAMENTO-FASE-Q.md`** e leia o §2. Ele diz onde a coisa parou.
2. **Leia o §3 deste arquivo inteiro** antes de medir qualquer coisa. Quase tudo
   o que você ia diagnosticar já está diagnosticado, com data.
3. Retome do primeiro passo que não estiver `OK`.
4. **Atualize aquele arquivo a cada evento**, não no fim.
5. Achou algo que ninguém sabia? §5 do andamento, na hora.
6. Bateu numa decisão do §6? **Pare e pergunte.** `D-6` (a instância de dev
   aguenta a suíte?) é a que **destrava esta fase** — as outras podem esperar.
   `D-1` (Stripe em live sem sandbox), `D-4` (licença do GSAP num produto pago) e
   `D-5` (50.000 linhas contra banco com cota) custam dinheiro real se você
   decidir errado.
7. **Ao parar, tome uma das duas saídas do §6.** Nunca encerre sem tomar uma.
