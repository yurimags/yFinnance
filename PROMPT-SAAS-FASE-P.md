# PROMPT — FASE P: o ambiente de DEV fica pronto, e o de produção nasce vazio

> **Para quem executa:** este arquivo é a ordem de serviço. O estado vivo mora em
> **`docs/ANDAMENTO-FASE-P.md`**, e a primeira coisa que você faz nesta fase é
> abrir aquele arquivo. Ele não é um relatório de encerramento — é o painel, e
> ele se atualiza **durante**, nunca depois.

**Objetivo:** deixar o ambiente de **desenvolvimento** inteiramente funcional —
suíte verde, app subindo, importação e assistente religados, Stripe configurado,
preview na Vercel de pé — e criar o banco de **produção** vazio, espelhando
apenas a estrutura do de dev.

**Arquitetura:** Postgres/Supabase multi-assinante com isolamento por schema
(ADR-0060, ADR-0041); API como função Vercel sem disco; cobrança por Stripe
hospedado, com o app nunca vendo cartão (ADR-0045).

**Pilha:** Node 22+, uma dependência (`pg` 8.23.0), `node --test` nativo, sem
bundler, sem framework.

**Fase anterior:** `PROMPT-SAAS-FASE-O-CONTINUACAO.md`
**Estado vivo:** `docs/ANDAMENTO-FASE-P.md`
**Commit base:** `1aaea13`

---

## §0 — A REGRA DE OURO DESTA FASE

⛔ **`docs/ANDAMENTO-FASE-P.md` É ATUALIZADO EM TEMPO REAL, A CADA EXECUÇÃO.**

Isto não é burocracia de fim de tarefa. É a razão de a fase existir num arquivo
em vez de na cabeça de quem executa. A regra, inteira:

**Antes de começar um passo** → marque-o `EM ANDAMENTO` no §2 e abra a linha no
diário do §4.

**Ao terminar um passo** → marque `OK` **e cole a saída real do comando** no §3.
Um passo sem evidência colada não está `OK`, está `EM ANDAMENTO` — mesmo que
você tenha certeza de que funcionou.

**Quando falhar** → marque `FALHOU`, cole o erro **literal** (não a sua paráfrase
dele), e abra linha no §5.

**Quando descobrir qualquer coisa que ninguém sabia** → linha no §5, mesmo que
não mude o plano. Especialmente se não mudar o plano: é o achado que parece
inofensivo que volta como incidente.

⚠️ **Nunca marque `OK` por antecipação**, nem "adiante" o estado porque o passo
"vai dar certo". O arquivo descreve o que foi **medido**.

⚠️ **Se você parar no meio** — contexto acabou, sessão caiu, o dono interrompeu —
o arquivo tem de estar consistente **naquele instante**. Quem abrir a sessão
seguinte lê só ele, e precisa saber exatamente onde a coisa parou.

⚠️ **Uma atualização por evento, não uma no fim de tudo.** Escrever as nove
atualizações de uma vez no encerramento é exatamente o que este parágrafo existe
para proibir.

---

## §1 — A régua, dada pelo dono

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

---

## §3 — Ordem de execução, e por que é esta

```
P.0 destravar o banco  ─┬─> P.1 suíte verde ─┬─> P.3 importação ──> P.4 assistente
                        │                    │        │                    │
                        └─> P.2 infra/       ├─> P.6 deploy Vercel <───────┘
                                             │        │
                                             └─> P.7 banco de produção
P.5 Stripe (independente, ver D-1)
                                                      └──> P.8 documentação
```

**P.0 vem primeiro porque bloqueia tudo.** Com o banco somente-leitura, nenhum
teste que crie schema passa, e isso é a maioria deles. Qualquer diagnóstico feito
antes do P.0 mede a trava, não o código.

**P.8 vem por último** porque documenta o que ficou de pé, e não o que se
pretendia.

---

## P.0 — Destravar o Postgres de desenvolvimento

**Bloqueia:** P.1, P.2, P.3, P.4, P.6, P.7.

### O que já se sabe (medido em 21/08/2026 — não repita o diagnóstico)

```
default_transaction_read_only : on      ← a trava
transaction_read_only         : on
pg_is_in_recovery()           : false   ← NÃO é réplica: é flag de projeto
pg_database_size              : 30 MB   ← o espaço JÁ foi liberado
schemas de teste órfãos       : 0       ← a limpeza JÁ funcionou
```

A limpeza do commit `1aaea13` fez o trabalho dela. O que sobrou é o flag: o
Supabase põe o projeto em somente-leitura ao estourar a cota e **não o desarma
quando o espaço volta**. Sai por comando.

- [ ] **Passo 1 — marque `EM ANDAMENTO` no `ANDAMENTO-FASE-P.md`.**

- [ ] **Passo 2 — desarme a trava pela conexão de SESSÃO, não pelo pooler**

`DATABASE_URL_SESSAO` (porta 5432, conexão direta) é a certa aqui. `ALTER
DATABASE` pelo pooler em modo transação não se comporta como você espera.

```sql
alter database postgres set default_transaction_read_only = 'off';
```

- [ ] **Passo 3 — reconecte e confirme**

A sessão que rodou o `ALTER` continua com o valor antigo. É preciso **abrir
conexão nova**:

```sql
show default_transaction_read_only;   -- esperado: off
```

- [ ] **Passo 4 — teste de fumaça de escrita**

Só o `show` não prova nada: prove escrevendo.

```sql
create schema teste_fumaca_p0;
drop schema teste_fumaca_p0;
```

Esperado: as duas passam. Se `CREATE SCHEMA` ainda der `25006`
(`PreventCommandIfReadOnly`), a trava é de plataforma e não de banco — **pare e
abra D-3 no §6 do andamento**: o projeto pode continuar marcado como acima da
cota no painel do Supabase, e aí o desarme é humano, no dashboard.

- [ ] **Passo 5 — atualize o andamento**: `OK`, com a saída dos passos 3 e 4
      colada. Linha no diário.

⚠️ **Não commite nada neste passo.** Ele muda o estado de um banco, não do repo.

---

## P.1 — A suíte fica 100% verde

**Depende de:** P.0.

### Linha de base com o banco travado (21/08/2026)

```
ℹ tests 684   ℹ pass 356   ℹ fail 328   ℹ duration_ms 299847
```

⚠️ **Essa medida não vale mais nada depois do P.0.** Ela mediu a trava. A
primeira coisa aqui é medir de novo.

- [ ] **Passo 1 — nova linha de base, e registre-a**

```bash
npm test 2>&1 | tee /tmp/baseline-p1.txt | tail -20
```

Cole o bloco `ℹ tests / pass / fail` no §3 do andamento, sob P.1, rotulado
**"linha de base pós-P.0"**. É contra esse número que o resto do passo se mede.

- [ ] **Passo 2 — triagem por suíte, não por teste**

```bash
npm test 2>&1 | grep -E "^✖ tests" | sort
```

Agrupe as falhas por **causa**, não por arquivo. Uma causa costuma explicar
dezenas de testes. As classes esperadas, pelo que a Fase O deixou em aberto:

| classe | sintoma | onde olhar |
|---|---|---|
| `await` esquecido | `Promise` usada como valor; comparação com `[object Promise]` | o portão `await-esquecido.test.mjs` já acha isso |
| dialeto SQL | `?` em vez de `$1`, `lastInsertRowid`, `AUTOINCREMENT` | `src/dominio/`, `src/core/` |
| `bigint` como string | `"1234" + 1 === "12341"` | soma de centavos vindo do `pg` |
| teardown sujo | suíte passa sozinha, falha em conjunto | `drop schema` no teardown |

- [ ] **Passo 3 — corrija uma causa por vez, com commit próprio**

Uma causa por commit. Um commit que conserta três causas é impossível de
bissetar quando a quarta aparecer.

Depois de cada correção:

```bash
npm test 2>&1 | tail -8
```

E **atualize o andamento com o novo `fail N`** — é assim que o progresso fica
visível a quem abrir o arquivo no meio.

- [ ] **Passo 4 — o caso `webhook.test.mjs`, que é próprio**

Ele levou **212 s** numa rodada e 34 s noutra. Essa variação, nessa ordem de
grandeza, é *timeout de conexão*, não asserção lenta.

Trate mesmo que ele passe a verde: um teste que às vezes demora 3 minutos vai
estourar qualquer CI que venha depois.

```bash
node --disable-warning=ExperimentalWarning --import=./tests/setup.mjs \
  --test tests/webhook.test.mjs 2>&1 | tail -20
```

Procure: `fetch` real escapando do mock, pool que não fecha, `await` num
handler que nunca resolve.

- [ ] **Passo 5 — a suíte inteira, três vezes seguidas**

Verde uma vez pode ser sorte de ordem. Três vezes seguidas é o portão:

```bash
for i in 1 2 3; do npm test 2>&1 | tail -6; done
```

Esperado, nas três: `ℹ fail 0`.

⚠️ **Se o número de testes oscilar entre rodadas** (684 numa, 713 noutra — como
aconteceu em 21/08), isso é sintoma, não ruído: suíte que aborta no meio deixa
testes por contar. Investigue antes de declarar verde.

- [ ] **Passo 6 — limpe os schemas de teste e confirme que o banco não incha**

```bash
npm run banco:limpar-testes -- --confirmar
```

Este é o passo que evita repetir o incidente que abriu a Fase P. Rode-o **ao fim
de toda sessão de testes**, não só aqui.

- [ ] **Passo 7 — andamento:** `OK`, com o bloco `ℹ fail 0` das três rodadas.

---

## P.2 — Os três scripts de `infra/` voltam a rodar

**Depende de:** P.0. Independente do P.1.

Três arquivos importam `../src/core/db.mjs`, que a migração renomeou para
`src/core/banco.mjs` — e cuja API virou **async**:

- `infra/medir-caminhos-resposta.mjs:52`
- `infra/medir-erro-resposta.mjs:50`
- `infra/medir-frota.mjs:29`

- [ ] **Passo 1 — confirme a falha antes de corrigir**

```bash
node infra/medir-frota.mjs 2>&1 | head -5
```

Esperado: `ERR_MODULE_NOT_FOUND … src/core/db.mjs`.

- [ ] **Passo 2 — troque o import nos três**

`src/core/banco.mjs` foi escrito mantendo **os mesmos nomes de export** que o
`db.mjs` tinha (está dito no cabeçalho do próprio arquivo), então o import muda
de caminho e pronto.

⚠️ **Mas a API virou async.** Trocar o caminho e parar aí deixa o script
"rodando" e imprimindo `[object Promise]`. Confira cada chamada e ponha o
`await` onde falta.

- [ ] **Passo 3 — rode os três, de verdade**

```bash
node infra/medir-frota.mjs
node infra/medir-caminhos-resposta.mjs
node infra/medir-erro-resposta.mjs
```

Nenhum pode imprimir `[object Promise]`, `undefined` ou `NaN` onde deveria haver
número.

- [ ] **Passo 4 — commit**

```bash
git add infra/
git commit -m "fix(infra): três medidores importavam o módulo que a Fase O renomeou"
```

- [ ] **Passo 5 — andamento:** `OK`, com a saída dos três.

---

## P.3 — A importação de extratos volta

**Depende de:** P.1 (não construa em cima de suíte vermelha).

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
não de execução. Se você achar que a regra deveria cair, **pare e pergunte**;
não a revogue sozinho.

### Sub-passos

- [ ] **P.3.1 — Migration: a tabela dos bytes**

Migration nova em `src/migrations-pg/tenant/` (numeração seguinte à `002`).
Nunca edite uma aplicada.

A tabela guarda: id, nome do arquivo, tipo declarado, tamanho, os bytes em
`bytea`, o hash (o dedupe já depende dele), e o instante. Um teto de tamanho
**no banco**, com `CHECK` — não só na rota. A rota é a primeira barreira, o
banco é a que não se esquece.

⚠️ **Prazo de vida.** Um arquivo importado não precisa viver para sempre: ele
vira lançamentos e deixa de ter uso. Decida o prazo, escreva-o na migration, e
registre a decisão no ADR do P.8 — senão o banco de todo assinante cresce sem
teto e o incidente do P.0 volta pela porta dos fundos.

- [ ] **P.3.2 — O parser de multipart, com teste antes**

Sem dependência: `multipart/form-data` é formato de fronteira e delimitador, e a
stdlib basta.

Escreva o teste primeiro, e faça-o falhar antes de implementar. Os casos que
importam mais que o caminho feliz:

- corpo maior que o teto → **413**, e o corpo **não** é lido inteiro na memória
  antes de recusar;
- fronteira ausente ou malformada → **400** com o campo nomeado;
- zero arquivos → 400, e não 500;
- dois arquivos quando a rota aceita um → recusa explícita;
- nome de arquivo com `../`, byte nulo ou barra → **nunca** vira caminho. Aqui
  não há caminho nenhum, e é o ponto: o nome é **dado**, não endereço.

- [ ] **P.3.3 — A rota de upload**

`POST /api/importar/upload`. Ela é **mutação**, logo passa por tudo que
`seguranca.mjs` exige de mutação: `Origin`, método, sessão, entitlement.

Devolve o id do arquivo guardado. Não interpreta nada — quem interpreta é a
prévia. Uma rota que fizesse as duas coisas não teria como oferecer a
pré-visualização obrigatória.

- [ ] **P.3.4 — As três rotas de `501` voltam a funcionar**

Agora elas leem do `bytea`, pelo id, em vez de do disco:

- `arquivos` → lista o que **este assinante** subiu e ainda não processou;
- `inspecionar` → detecta formato (OFX/CSV/PDF) a partir dos bytes;
- `previa` → o que a confirmação faria, **sem fazer**.

⛔ **Apague a função `importacaoDesligada()` e o comentário do ADR-0062 acima
dela.** Código morto que explica uma decisão revogada é a próxima fonte de
confusão. A explicação passa a viver no ADR do P.8, que é onde ela deve estar.

- [ ] **P.3.5 — O ciclo inteiro, num teste só**

O teste que prova a fase, ponta a ponta:

**upload → inspecionar → prévia → confirmar → os lançamentos existem → desfazer
→ eles somem.**

E os dois que protegem as regras do produto, que já eram testadas antes e não
podem regredir:

- **reimportar o mesmo arquivo não duplica nada** (dedupe por `FITID` + hash +
  `UNIQUE`);
- **o arquivo de um assinante é invisível para outro** — é o anti-vazamento do
  ADR-0041, e agora ele vale para bytes também.

- [ ] **P.3.6 — commit e andamento:** `OK` com o ciclo colado.

---

## P.4 — O assistente do Telegram volta

**Depende de:** P.3 (compartilha o armazenamento), P.6 (webhook precisa de URL).

⚠️ **Leia D-2 no §6 do andamento antes de começar.** O webhook exige URL pública
**estável**, e a URL de preview da Vercel muda a cada deploy. Se essa decisão
ainda estiver aberta, faça o P.4.1 e o P.4.2 (que não dependem de URL) e pare.

- [ ] **P.4.1 — Polling vira webhook**

Hoje é `while` + `getUpdates` — um laço que só existe enquanto há processo vivo,
e numa função serverless não há. Vira `POST /api/telegram/webhook`, chamado pelo
Telegram.

⛔ **Essa rota é pública e não tem sessão.** Ela entra na mesma categoria do
webhook do Stripe: exceção estreita, documentada, e com autenticação própria —
nunca "aberta". O Telegram oferece `secret_token`, que chega no header
`X-Telegram-Bot-Api-Secret-Token`. **Compare em tempo constante**, como o
`stripe.mjs` já faz. Não invente um esquema novo; copie o que está provado ali.

⚠️ **`TELEGRAM_CHAT_ID` continua obrigatório.** Sem ele, qualquer pessoa que
descubra o bot lança despesa no banco de alguém. Mensagem de remetente
desconhecido é ignorada **em silêncio** — responder "não autorizado"
confirmaria a um estranho que o bot existe e é de alguém.

- [ ] **P.4.2 — Anexos vão para o `bytea` do P.3**

`fs.mkdirSync` e `dados/anexos/` não existem mais. Reaproveite a tabela do P.3.1
em vez de criar uma segunda — duas tabelas de bytes com prazos diferentes é como
se descobre, meses depois, que só uma estava sendo limpa.

- [ ] **P.4.3 — Idempotência, porque o Telegram reentrega**

O `update_id` é único e crescente. Guarde-o e ignore repetido — exatamente como
`stripe_eventos` faz com `event_id`. Sem isso, uma reentrega vira lançamento
duplicado, que é o pior defeito possível num app financeiro.

- [ ] **P.4.4 — Nada vira lançamento sozinho**

A promessa do produto: tudo para na **caixa de entrada**, o titular confere e
confirma, e é aí que o app **aprende** a categoria. Quem quiser o contrário liga
`assistente_lancar_direto`, e mesmo assim só passa direto o que tiver valor,
conta, categoria **e** confiança ≥ 80. Não afrouxe nenhum dos quatro.

- [ ] **P.4.5 — Teste com o `fetch` injetado**

A fronteira recebe o `fetch` por parâmetro (restrição 2 do §2). **Nenhum teste
chama a API do Telegram de verdade.** Cubra: texto vira pendência, remetente
desconhecido é ignorado, `update_id` repetido não duplica, `secret_token` errado
dá 403, foto vira anexo no `bytea`.

- [ ] **P.4.6 — commit e andamento.**

---

## P.5 — Stripe configurado

**Independente dos demais.** ⛔ **Leia D-1 antes de escrever qualquer coisa.**

### O que foi medido em 21/08/2026

```
contas disponíveis : acct_1U5DPo2MxD6YAe57 ("yTech")   livemode: true
produtos           : 0
preços             : 0
webhook endpoints  : 0
```

**"O Stripe está pronto" significa que a credencial funciona.** A configuração
não existe: a conta está vazia.

⛔ **Só há contexto LIVE neste conector — não existe sandbox.** E
`docs/promocao-live.md §1` manda, com razão, "tudo do repositório verde em test
mode antes de tocar em live". As duas coisas não cabem juntas, e **quem decide é
o dono** (D-1). Não escolha por ele.

⛔ **NENHUMA COBRANÇA.** Criar produto, preço, link e webhook **não cobra
ninguém** — é configuração. Abrir o Payment Link e pagar, sim. **Este passo
termina no link criado, nunca no link usado.**

- [ ] **P.5.1 — produto e preço recorrente**

Um produto, um preço recorrente mensal em **BRL**, valor definido pelo dono.

⚠️ O preço nasce com o valor certo. Preço no Stripe é **imutável** — corrigir
significa criar outro e migrar assinantes. Confirme o valor antes, não depois.

- [ ] **P.5.2 — Payment Link em modo assinatura**

O app **não cria sessão de checkout** — isso foi removido de propósito
(ADR-0045 §2), e não é para reintroduzir. A venda é um Payment Link.

⚠️ **O e-mail que o link coleta é o que o cliente vai usar para criar a conta**
(ADR-0042 §7.1). Não é detalhe de formulário: é a chave que liga o pagamento à
conta.

- [ ] **P.5.3 — endpoint de webhook, com segredo próprio**

Aponte para a URL do P.6. Os eventos que o app trata, e **só** eles:

```
checkout.session.completed
customer.subscription.created
customer.subscription.updated
customer.subscription.deleted
invoice.payment_failed
invoice.payment_succeeded
```

⚠️ Assinar mais eventos do que o app trata não quebra nada (o resto é ignorado e
marcado como processado, de propósito), mas polui a fila e o log.

- [ ] **P.5.4 — as três variáveis, em ambiente**

`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`.

⛔ **Nenhuma delas entra no git**, nem em `.env.example`, nem num comentário,
nem colada no andamento. No andamento vão só os **ids públicos** (`prod_`,
`price_`, `plink_`, `we_`) — nunca `sk_` nem `whsec_`.

- [ ] **P.5.5 — prove a rotação, que já está implementada**

`STRIPE_WEBHOOK_SECRET` aceita **dois** segredos durante a janela de rotação, e
`rotacao.test.mjs` cobre isso. Confirme que segue verde com a configuração real
— é o que permite trocar segredo sem derrubar a cobrança.

- [ ] **P.5.6 — andamento:** `OK`, com os ids públicos colados.

---

## P.6 — Preview na Vercel

**Depende de:** P.1.

- [ ] **P.6.1 — instale a CLI (ela não existe nesta máquina)**

```bash
npm i -g vercel
vercel --version
```

- [ ] **P.6.2 — vincule o projeto**

```bash
vercel link
```

- [ ] **P.6.3 — as variáveis de ambiente**

O app lê estas, e sem elas o preview sobe e falha na primeira requisição:

```
DATABASE_URL              DATABASE_URL_SESSAO
STRIPE_SECRET_KEY         STRIPE_WEBHOOK_SECRET      STRIPE_PRICE_ID
YF_DOMINIO_ASSINANTES     YF_HOSTS                   YF_SEGREDO_PROVISIONAMENTO
ADMIN_EMAIL               ADMIN_SENHA_HASH
```

```bash
vercel env add <NOME> preview
```

⚠️ **`YF_HOSTS` é a allowlist anti-DNS-rebinding.** Errada, tudo responde 403 e
parece que o deploy quebrou. É a primeira a conferir quando o preview "não
funciona".

⚠️ **`ADMIN_SENHA_HASH` é hash, nunca a senha.** Gere com `npm run admin:senha`.
Se só uma das duas variáveis de admin estiver setada, o app **sai com código 9**
de propósito — falhar fechado é melhor que subir sem admin.

- [ ] **P.6.4 — deploy de preview**

```bash
vercel deploy
```

⛔ **`--prod` está fora do escopo desta fase.** Não digite essa flag.

- [ ] **P.6.5 — fumaça contra a URL do preview**

Não confie no "Deployment ready". Prove:

| o quê | esperado |
|---|---|
| a interface carrega | 200, e o console do navegador sem erro de CSP |
| rota de dados sem token | **401** |
| `Host` forjado | **403** |
| mutação via `GET` | **405** |
| headers de resposta | CSP, `nosniff`, `X-Frame-Options`, HSTS presentes |
| webhook do Stripe com assinatura inválida | **400**, e nada gravado |

- [ ] **P.6.6 — andamento:** `OK`, com a URL e as respostas coladas.

---

## P.7 — O banco de PRODUÇÃO

**Depende de:** P.1 (as migrations precisam estar provadas em dev antes de virar
o chão de produção).

**Escopo estrito, definido pelo dono: criar o projeto e aplicar a estrutura.**
Espelha o dev. Nasce **vazio** — nenhum assinante, nenhum dado, nenhuma linha.

- [ ] **P.7.1 — crie o projeto Supabase de produção**

Região `sa-east-1`, a mesma do dev — latência e residência de dado devem bater.

⚠️ **Nome que não se confunda com o de dev.** Os dois vão aparecer lado a lado
numa lista, e a `DATABASE_URL` errada num terminal é como se apaga o banco
errado.

- [ ] **P.7.2 — aplique as quatro migrations, nesta ordem**

```
src/migrations-pg/bootstrap/001-extensoes-e-util.sql
src/migrations-pg/registro/001-inicial.sql
src/migrations-pg/tenant/001-inicial.sql
src/migrations-pg/tenant/002-semear.sql
```

Mais a que o P.3.1 acrescentou.

⚠️ Use `DATABASE_URL_SESSAO` (5432), não o pooler.

- [ ] **P.7.3 — prove que espelha, comparando estrutura**

Não olhe as duas telas e diga "parecem iguais". Compare por consulta: para os
dois bancos, extraia de `information_schema` a lista de tabelas, colunas, tipos,
`NOT NULL`, defaults, chaves e índices — ordenada — e **diffe as duas saídas**.

Esperado: **diff vazio**.

- [ ] **P.7.4 — confirme que está vazio**

Nenhuma linha em nenhuma tabela de registro. Um banco de produção que nasce com
dado dentro nasceu errado.

- [ ] **P.7.5 — andamento:** `OK`, com o diff vazio colado.

⛔ **A `DATABASE_URL` de produção NÃO entra no `.env` local, nem no preview da
Vercel.** Ela fica guardada para quando a promoção acontecer — em outra fase.
Uma suíte de testes apontada para produção é como se perde tudo.

---

## P.8 — A documentação para de mentir

**Depende de:** todos os anteriores.

| arquivo | o que está errado hoje |
|---|---|
| `README.md` | descreve o modo local SQLite, morto na Fase O. Anuncia "433 de 434 testes verdes", número de outra era. Vende importação e assistente como se sempre tivessem funcionado |
| `docs/schema.md` | descreve o schema **SQLite v14**, não o Postgres |
| `docs/decisoes.md` | **ADR-0061 não existe** — a numeração pula 0060 → 0062 |

- [ ] **P.8.1 — reescreva o `README.md`**

Ele tem avisos no topo dizendo que está desatualizado e que a reescrita é a
"O.8". A O.8 é agora.

O que muda: sai `iniciar.bat`, sai "seus dados nesta máquina", sai SQLite, sai
`dados/financas.db`. Entra Postgres, entra o modelo hospedado, entra a cobrança.

⚠️ **A tabela de suítes é derivada, e tem portão.** `local.test.mjs` reprova a
suíte inteira se sobrar ou faltar uma linha em relação a `tests/`. Se o P.3 ou o
P.4 criaram suíte nova, ela precisa de linha — senão `npm test` fica vermelho
por documentação.

⚠️ **O número de testes no README vai envelhecer de novo.** Ou o deriva de teste,
ou não escreva número nenhum. Não escreva um número novo à mão para ele mentir
daqui a duas semanas.

⚠️ **O GSAP não é MIT.** A licença cobre uso sem custo em produto que **não
cobra do usuário final** — e este app passa a cobrar. Isso muda a situação, está
avisado em `src/web/vendor/LICENCAS.md`, e **é decisão do dono**: ou compra a
licença, ou troca a biblioteca, ou remove a animação. Abra como **D-4** no §6 do
andamento. Não decida sozinho, e não deixe passar calado.

- [ ] **P.8.2 — reescreva `docs/schema.md` para o Postgres**

Tabelas, colunas, tipos, e a divisão entre schema de **registro** e schema de
**tenant** — que é a estrutura inteira do isolamento e não aparece no documento
atual.

- [ ] **P.8.3 — escreva o ADR-0061**

O número está vago e a checklist da Fase O já o cobrava: registra a divisão entre
os ambientes de dev e produção.

⚠️ Não renumere nada para "fechar o buraco". ADR é registro histórico; renumerar
quebra toda referência cruzada que já aponta para 0062.

- [ ] **P.8.4 — escreva o ADR da religação**

A importação e o assistente voltaram, e isso **revoga parte do ADR-0062**. O ADR
novo precisa dizer: o que mudou desde o 0062, por que `bytea` e não Blob/Storage,
o prazo de vida dos arquivos (P.3.1), e como o webhook do Telegram se autentica.

⛔ **Não edite o ADR-0062 para fingir que a decisão sempre foi esta.** A decisão
foi certa quando foi tomada; o que mudou foi o contexto. Um ADR reescrito
apaga a razão de a decisão ter existido, e é essa razão que impede alguém de
refazer o mesmo caminho errado.

- [ ] **P.8.5 — commit e andamento:** `OK`.

---

## §4 — Encerramento

A Fase P está fechada quando, e só quando:

- [ ] os nove passos estão `OK` no `docs/ANDAMENTO-FASE-P.md`, **cada um com
      evidência colada** — não com uma descrição de que deu certo;
- [ ] `npm test` fecha `ℹ fail 0` em **três rodadas seguidas**;
- [ ] o preview da Vercel responde, e as seis fumaças do P.6.5 batem;
- [ ] o banco de produção existe, espelha a estrutura do dev (diff vazio) e está
      vazio;
- [ ] `npm run banco:limpar-testes -- --confirmar` rodou por último, e o banco de
      dev não ficou inchado;
- [ ] `README.md` e `docs/schema.md` descrevem o produto que **existe**;
- [ ] nenhuma decisão do §6 do andamento ficou aberta sem o dono ter respondido.

⛔ **O que continua fora, e não é esquecimento:** promover para produção, DNS,
domínio, cobrança real, primeiro cliente. Isso é a fase seguinte, e ela começa
com uma decisão do dono — não com um comando.

---

## §5 — AS DUAS SAÍDAS: como esta fase termina

⛔ **A Fase P não termina em silêncio.** Ela tem exatamente duas saídas, e você
**tem de tomar uma das duas** — parar sem tomar nenhuma é deixar o dono sem
saber se acabou.

**Antes de escolher, confira o §2 do `docs/ANDAMENTO-FASE-P.md`.** A saída sai da
tabela de placar, não da sua impressão de como foi a sessão.

⚠️ **Um passo sem evidência colada NÃO está `OK`.** Se o §2 diz `OK` mas o §3 não
tem a saída do comando, o passo está pendente — e a saída é a **A**. Isto não é
formalidade: é a diferença entre "eu acho que fiz" e "está provado".

---

### SAÍDA A — sobrou qualquer coisa pendente

**Gatilho:** um único item que não seja `OK` — passo `PENDENTE`, `EM ANDAMENTO`,
`FALHOU`, `BLOQUEADO`, ou decisão do §6 do andamento ainda sem resposta do dono.

**Um item basta.** Oito de nove não é "praticamente pronto": é a saída A.

**O que fazer:** gerar o **próximo prompt**, para a fase seguinte da série.

- [ ] **A.1 — crie `PROMPT-SAAS-FASE-Q.md`**, na raiz, seguindo esta série
      (`…-O`, `…-O-CONTINUACAO`, `…-P`, agora `…-Q`).

- [ ] **A.2 — crie `docs/ANDAMENTO-FASE-Q.md`**, com a mesma estrutura do
      andamento da P: o §0 com a regra de atualização em tempo real, o §2 com o
      placar, o §3 com o detalhe, o diário, os achados e as decisões pendentes.

- [ ] **A.3 — o novo prompt carrega, e não recomeça:**

| o que | de onde vem |
|---|---|
| os passos que sobraram | §2 do andamento da P, com o estado real de cada um |
| **o que já foi medido** | §3 e §5 da P — diagnóstico feito não se refaz |
| os achados da P | §5 do andamento da P, transcritos |
| as decisões ainda abertas | §6 do andamento da P |
| os portões e restrições | §2 deste prompt, na íntegra |

⛔ **Transcreva o diagnóstico, não mande refazê-lo.** O agente da fase Q não
pode gastar a primeira hora redescobrindo que o banco estava somente-leitura,
que a conta Stripe está vazia, ou que o ADR-0061 nunca existiu. Isso já foi
medido e custou caro; jogue a medição para a frente.

⚠️ **Um passo que falhou entra na Q com o erro literal junto**, não com "deu
problema no P.3". O erro é o ponto de partida de quem continua.

- [ ] **A.4 — feche o andamento da P** com uma linha final no diário dizendo que
      a fase encerrou parcialmente, quantos passos ficaram, e que a continuação
      é a `PROMPT-SAAS-FASE-Q.md`.

- [ ] **A.5 — diga ao dono, em texto claro:** o que ficou pronto, o que não
      ficou, **por quê**, e que o próximo prompt já está gerado e onde. Sem
      maquiar o placar: se sobraram quatro passos, o número é quatro.

---

### SAÍDA B — os nove passos estão `OK`, com evidência

**Gatilho:** todos os nove `OK` no §2, **cada um com evidência colada no §3**, e
nenhuma decisão aberta no §6.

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
       FASE P FECHADA — 9 de 9 passos OK, todos com evidência
     ═══════════════════════════════════════════════════════════════

       ✅  Postgres de dev destravado
       ✅  Suíte 100% verde — três rodadas seguidas
       ✅  Medidores de infra de volta
       ✅  Importação de extratos religada
       ✅  Assistente do Telegram religado
       ✅  Stripe configurado (sem uma única cobrança)
       ✅  Preview na Vercel de pé
       ✅  Banco de produção criado e espelhado
       ✅  Documentação parou de mentir

     ═══════════════════════════════════════════════════════════════
       O ambiente de DEV está pronto e funcional.
     ═══════════════════════════════════════════════════════════════
```

- [ ] **B.1 — logo abaixo do banner**, liste as evidências-chave: o `ℹ fail 0`
      das três rodadas, a URL do preview, os ids públicos do Stripe, e o diff
      estrutural vazio entre dev e produção.

- [ ] **B.2 — feche o andamento** com a linha final no diário: fase encerrada,
      9 de 9.

- [ ] **B.3 — diga o que vem depois**, sem começar: promoção para produção, DNS,
      domínio e primeiro cliente são a fase seguinte, e ela **começa com uma
      decisão do dono, não com um comando**.

⛔ **Não imprima o banner com nada pendente.** Ele é o sinal de que a fase
fechou inteira — usá-lo antes disso o transforma em ruído, e o dono deixa de
poder confiar nele. Na dúvida entre A e B, **é A**.

---

## §6 — Se você é um agente lendo isto do zero

1. Abra **`docs/ANDAMENTO-FASE-P.md`** e leia o §2. Ele diz onde a coisa parou.
2. Não refaça o diagnóstico do P.0 — ele está feito e colado lá.
3. Retome do primeiro passo que não estiver `OK`.
4. **Atualize aquele arquivo a cada evento**, não no fim.
5. Achou algo que ninguém sabia? §5 do andamento, na hora.
6. Bateu numa decisão do §6? **Pare e pergunte.** Não decida por ele — e
   `D-1` (Stripe em live sem sandbox) e `D-4` (licença do GSAP num produto pago)
   custam dinheiro real se você decidir errado.
7. **Ao parar — por ter acabado ou por ter esbarrado em algo — vá para o §5 e
   tome uma das duas saídas.** Sobrou qualquer coisa: gere a
   `PROMPT-SAAS-FASE-Q.md` (saída A). Fecharam os nove com evidência: imprima o
   banner (saída B). **Nunca encerre sem tomar uma das duas** — o dono fica sem
   saber em que pé a coisa parou, que é exatamente o que este arquivo existe
   para impedir.
