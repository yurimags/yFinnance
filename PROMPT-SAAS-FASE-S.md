# PROMPT — FASE S: o preview responde, o assistente volta, e a fase fecha

> **Para quem executa:** este arquivo é a ordem de serviço. O estado vivo mora em
> **`docs/ANDAMENTO-FASE-S.md`**, e a primeira coisa que você faz nesta fase é
> abrir aquele arquivo. Ele não é relatório de encerramento — é o painel, e se
> atualiza **durante**, nunca depois.

**De onde isto vem:** a Fase R fechou **parcialmente**, com **5 de 9** passos
`OK`. Ela entregou muito mais do que parece pelo placar: a suíte saiu de 115
falhas para **zero em três rodadas seguidas**, a importação de extratos voltou
por `bytea`, o banco de produção nasceu espelhando o dev com **diff vazio**, e
apareceram **onze** defeitos que ninguém procurava — três deles em **produção**.

⛔ **NÃO refaça nenhum diagnóstico do §4.** Está tudo medido, com data e número.

⛔ **A FASE ABRE COM UM DEFEITO JÁ DIAGNOSTICADO, COM LINHA E CAUSA.** É o S.1,
e ele é a diferença entre um preview morto e um preview vivo. Ver o §0.

**Objetivo:** o preview do Vercel responde às seis fumaças, o assistente do
Telegram volta, o Stripe fica configurado, e a documentação para de mentir.

**Arquitetura:** Postgres/Supabase multi-assinante com isolamento por schema
(ADR-0060, ADR-0041, ADR-0061); API como função Vercel sem disco; cobrança por
Stripe hospedado, com o app nunca vendo cartão (ADR-0045).

**Pilha:** Node 22+, uma dependência (`pg` 8.23.0), `node --test` nativo, sem
bundler, sem framework.

**Fase anterior:** `PROMPT-SAAS-FASE-R.md` · **Andamento dela:** `docs/ANDAMENTO-FASE-R.md`
**Estado vivo desta:** `docs/ANDAMENTO-FASE-S.md`

---

## §0 — ⛔ COMECE PELO S.1, E ELE JÁ ESTÁ DIAGNOSTICADO

A Fase R deixou o preview publicado, com as seis variáveis configuradas, o app
subindo corretamente — e **toda rota de API respondendo 500**.

A causa está achada, com arquivo e linha (achado **C-24**):

```
TypeError: Invalid URL
    at comoRequisicaoNode (file:///var/task/api/proxy.mjs:192:15)
    code: 'ERR_INVALID_URL', input: '/api/contas'
```

`api/proxy.mjs` exporta `export default async function servir(request)` — **um
argumento**, esperando um `Request` da Web. O runtime do Vercel invoca o handler
no estilo **Node**, passando `(req, res)`: `request` é um `IncomingMessage`, e
`request.url` é o **caminho** (`/api/contas`), não uma URL absoluta.

⛔ **O app SOBE inteiro.** Está no log, e não é suposição:

```
app  yFinnance v0.2.0 — função do Vercel
app  hosts aceitos: yfinnance-preview.vercel.app, yfinnance-git-master-…
app  multi-assinante DESLIGADO (YF_DOMINIO_ASSINANTES não declarada)
```

Ele morre no **adaptador**, requisição por requisição.

⚠️ **Não há decisão do dono pendente para começar.** As sete decisões da Fase R
(D-1, D-2, D-4, D-5, D-6, D-7 e a do R.7) foram todas respondidas. As que
sobraram são **compras**, listadas no §6 do andamento, e nenhuma delas bloqueia
o S.1.

---

## §1 — A REGRA DE OURO DESTA FASE

⛔ **`docs/ANDAMENTO-FASE-S.md` É ATUALIZADO EM TEMPO REAL, A CADA EXECUÇÃO.**

**Antes de começar um passo** → marque `EM ANDAMENTO` no §2 e abra a linha no
diário do §4.

**Ao terminar** → marque `OK` **e cole a saída real do comando** no §3. Passo sem
evidência colada não está `OK`, está `EM ANDAMENTO`.

**Quando falhar** → marque `FALHOU`, cole o erro **literal** (não a sua paráfrase
dele), e abra linha no §5.

**Quando descobrir qualquer coisa que ninguém sabia** → linha no §5, mesmo que
não mude o plano. Especialmente se não mudar o plano.

⚠️ **Nunca marque `OK` por antecipação.** ⚠️ **Se parar no meio**, o arquivo tem
de estar consistente **naquele instante**.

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
    mesma armadilha por uma porta nova.**
13. **Toda sessão de testes termina com a limpeza de schemas**
    (`npm run banco:limpar-testes -- --confirmar`).
14. ⛔ **Um schema de assinante que NÃO EXISTE resolve em `util`, em silêncio.**
    `prepararBanco` recusa, e há dois portões em `tests/banco.test.mjs`. **Não os
    afrouxe.**

### E três que a Fase R acrescentou, cada uma paga com um defeito

15. ⛔ **`await` faltando num teste faz o Postgres MENTIR sobre o schema.**
    `transacao()` guarda o cliente emprestado num slot único do handle, e
    `set_config('search_path', …, true)` é **local à transação**. Chamadas
    concorrentes sobre o mesmo handle disputam o slot, e quem reusa o cliente
    depois do `commit` roda **sem `search_path`** — e o erro que sai é
    `relation "categorias" does not exist`, apontando para um schema íntegro.
16. ⛔ **Uma Promise nunca é nullish.** `f(...) ?? padrao()` com `f` async **nunca**
    dispara o `??`. Cinco rotas de produção respondiam `200 null` no lugar de 404
    por causa disso.
17. ⛔ **Um comando não pode ter dois alvos.** `abrir()` sem pool cai no
    `DATABASE_URL` do `.env`, e não no alvo que o operador escolheu. Há portão em
    `tests/npm-run.test.mjs`.

---

## §4 — O QUE JÁ FOI MEDIDO. NÃO REFAÇA.

### 4.1 — A suíte está VERDE, e o número é 864

| momento | tests | pass | fail |
|---|---|---|---|
| abertura da Fase R | 826 | 711 | 115 |
| depois do R.1 (as 4 frentes) | 826 | 797 | 29 |
| ⛔ **três rodadas seguidas, R.2** | **826** | **826** | **0** |
| depois do R.3 (importação religada) | 860 | 860 | 0 |
| depois do R.7 (portões novos) | 863 | 863 | 0 |
| ⛔ **fim da fase**, com o portão do `.gitignore` | **864** | _(medir)_ | _(medir)_ |

⚠️ **As 29 falhas do meio NÃO eram interferência.** Rodar os 4 arquivos sozinhos
deu as **mesmas 29**. Só `desempenho` era contenção de verdade.

⚠️ **A linha de 864 é CONTAGEM, não medição.** O último portão da Fase R entrou
depois da rodada completa de 863 e foi verificado só no arquivo dele
(`deploy.test.mjs`, 8/8). **A primeira coisa a fazer no S.1 é rodar a suíte
inteira e colar o número real** — se ele não for 864, alguma coisa mudou e é
melhor descobrir agora.

### 4.2 — A instância de dev, e o que se sabe dela

- ⛔ **O estrangulamento se desfaz com o REPOUSO.** Às 02:35 um `select 1`
  estourava 15 s; às 10:48 do mesmo dia, sem nenhuma mudança, levou **210 ms**.
  Não é código, não é catálogo: é **crédito de burst de CPU/IO**, e ele se
  recompõe com inatividade.
- Três rodadas completas seguidas **couberam** numa janela de burst, e a limpeza
  final levou o banco de 40 MB a **10 MB** com `vacuum full` de **2 segundos**.
- **Zero** schemas órfãos depois das três rodadas: a suíte limpa atrás de si.
- ⚠️ A compra do plano pago (**D-6**) **continua não feita**, e a organização
  original está no teto de **2 projetos ativos**.

### 4.3 — O Vercel: o que já está pronto

| item | estado |
|---|---|
| CLI | ✅ 59.4.0 instalada |
| projeto | ✅ `yurimags21/yfinnance`, linkado |
| variáveis (Preview) | ✅ **as seis**: `DATABASE_URL`, `YF_SEGREDO_PROVISIONAMENTO`, `YF_HOSTS`, e as três do Stripe (placeholders, decisão **D-7**) |
| deploy | ✅ `READY`, `target: preview` |
| URL estável | ✅ `https://yfinnance-preview.vercel.app` |
| `.vercelignore` | ✅ criado — sem ele o deploy subia **17,2 MB**, com o SQLite real do dono |
| **as seis fumaças** | 🔴 **1 passa, 1 diverge, 3 dão 500** — é o **S.1** |

⚠️ **O alias de branch da D-2 NÃO funciona para este projeto.** Ele pertence a
deploys disparados pelo **git**, e aqui se publica por **CLI**. O que funciona é
o alias fixo criado à mão (`vercel alias set`), e ele já existe.

⚠️ **Toda vez que uma variável de ambiente muda, é preciso REDEPLOY** — e depois
reapontar o alias para o deploy novo.

### 4.4 — O banco de produção existe e espelha o dev

```
projeto : yfinnance-producao
ref     : yuudijqtofnotytpludh
região  : sa-east-1
org     : yurimags (wadqjzpdksaatodxlmux)   ← conta DIFERENTE da de dev
```

`diff` estrutural por `infra/medir-espelho.mjs`: **117 linhas de cada lado, diff
vazio.** Produção vazia: as 5 tabelas em zero, zero schemas `tenant_*`.

⛔ **As migrations de `tenant/` NÃO foram aplicadas em produção, e isso está
certo** — elas são por assinante, aplicadas por `provisionarAssinante`.

⚠️ **A senha do banco de produção passou por uma conversa** e **precisa ser
trocada**.

### 4.5 — O Stripe (medido em 21/08/2026, NÃO reconfira)

```
contas disponíveis : acct_1U5DPo2MxD6YAe57 ("yTech")   livemode: true
produtos           : 0
preços             : 0
webhook endpoints  : 0
```

A credencial funciona. A configuração **não existe**. E só há contexto LIVE neste
conector — não há sandbox.

### 4.6 — Os onze achados da Fase R, em uma linha cada

**Três em PRODUÇÃO:**

- **C-8** — cinco rotas `GET /api/<coisa>/:id` respondiam **200 com corpo nulo**
  no lugar de 404. `porId` é async, e o `?? naoEncontrado()` era código morto.
- **C-21** — `preparar-banco` preparava **dois bancos diferentes** na mesma
  execução: bootstrap em produção, migrations em desenvolvimento.
- **C-23** — sem `.vercelignore`, o deploy subia `dados/` — o SQLite **real** do
  dono. 17,2 MB → 42,3 KB depois da correção.

**Cinco portões que mediam a coisa errada:**

- **C-2** — os dois portões de migration liam `src/migrations/` (SQLite, morto).
  O da **regra 11** nunca conferiu o schema de cliente que de fato nasce.
- **C-3** — o inventário **inventava** uma tabela chamada `if`.
- **C-4** — o portão do modo hospedado cobrava variáveis mortas e não cobrava
  `DATABASE_URL`.
- **C-5** — o portão de desempenho **não media desempenho**: `medir()` era
  síncrono e o cronômetro parava na criação da Promise.
- **C-9** — `try/catch` síncrono sobre função async não captura nada.

**E três de operação:** **C-17** (o R.6.3 pedia nove variáveis; o app exige
cinco), **C-20** (duas funções órfãs no `util` do dev, resíduo do B-4),
**C-24** (o adaptador do Vercel — é o **S.1**).

---

## §5 — Ordem de execução

```
S.1 o preview responde ──> S.2 as seis fumaças ──> S.3 Telegram
                                                        │
S.4 Stripe (independente) ──────────────────────────────┤
                                                        ▼
                                                  S.5 documentação
```

---

## S.1 — O preview responde: consertar `api/proxy.mjs`

**Bloqueia:** tudo. **Diagnóstico:** pronto, ver §0.

- [ ] **S.1.1 — Escreva o teste ANTES.** Há uma suíte de adaptador? Se não,
      crie-a — e lembre que **suíte nova precisa de linha na tabela do README**,
      senão `npm test` fica vermelho por documentação.

      Os casos que importam: um `IncomingMessage` com `url` de caminho atravessa;
      um `Request` da Web com URL absoluta também; `Host` vem de
      `x-forwarded-host` quando existe; corpo de `POST` chega inteiro; `GET` sem
      corpo não quebra.

- [ ] **S.1.2 — Conserte.** ⚠️ Duas saídas, e a segunda é provavelmente melhor:

      **(a) modo duplo** — detectar a forma da entrada e adaptar. Mantém o
      caminho Web vivo.
      **(b) passar `(req, res)` direto** para `rotas.mjs`, que **já fala Node
      nativamente**. O adaptador existe para traduzir Web→Node; se o runtime
      entrega Node, traduzir é trabalho para desfazer trabalho.

      ⛔ Seja qual for, os **caminhos de erro** mudam junto: hoje eles devolvem
      `Response`, e no modo Node precisam escrever em `res`.

- [ ] **S.1.3 — Redeploy, e reaponte o alias:**

```bash
vercel deploy
vercel alias set <a-url-nova> yfinnance-preview.vercel.app
```

- [ ] **S.1.4 — andamento:** `OK`, com o log da função **sem** o `TypeError`.

---

## S.2 — As seis fumaças passam

**Depende de:** S.1.

| o quê | esperado | estado na Fase R |
|---|---|---|
| a interface carrega | 200, console sem erro de CSP | ✅ já passa |
| rota de dados sem token | **401** | 🔴 dava 500 |
| `Host` forjado | **403** | ⚠️ dava 404 |
| mutação via `GET` | **405** | 🔴 dava 500 |
| headers de resposta | CSP, `nosniff`, `X-Frame-Options`, HSTS | ✅ os quatro |
| webhook do Stripe com assinatura inválida | **400**, e nada gravado | 🔴 dava 500 |

⚠️ **O `Host` forjado merece pensamento, não conserto automático.** Ele deu
**404**, e não 403, porque a borda do Vercel recusa host desconhecido **antes** de
a requisição chegar à função — a allowlist do app nunca opina. Decida qual é a
resposta certa e **escreva a razão**: se 404 da borda é aceitável (é uma barreira
a mais, e mais cedo), o teste de fumaça muda; se a allowlist tem de ser
exercitada, o caso precisa de um `Host` que a borda aceite e o app recuse.

- [ ] **S.2.1 — as seis, medidas.** ⛔ Cole a saída real, não a descrição dela.
- [ ] **S.2.2 — o console do navegador, sem erro de CSP.** ⚠️ Isto exige um
      navegador de verdade — `curl` não executa script e não avalia CSP.
- [ ] **S.2.3 — andamento:** `OK`.

---

## S.3 — O assistente do Telegram volta

**Depende de:** S.2. **A URL estável já existe:** `yfinnance-preview.vercel.app`.

- [ ] **S.3.1 — Polling vira webhook.** `POST /api/telegram/webhook`. ⛔ Rota
      pública sem sessão: exceção estreita, documentada, com autenticação
      própria. O Telegram oferece `secret_token`, no header
      `X-Telegram-Bot-Api-Secret-Token`. **Compare em tempo constante**, como o
      `stripe.mjs` já faz. ⚠️ `TELEGRAM_CHAT_ID` continua obrigatório, e mensagem
      de remetente desconhecido é ignorada **em silêncio** — responder "não
      autorizado" confirmaria a um estranho que o bot existe.
- [ ] **S.3.2 — Anexos vão para o `bytea` que o R.3 criou**
      (`arquivos_importados`), e não para uma tabela nova. ⚠️ Duas tabelas de
      bytes com prazos diferentes é como se descobre, meses depois, que só uma
      estava sendo limpa.
- [ ] **S.3.3 — Idempotência.** Guarde o `update_id` e ignore repetido, como
      `stripe_eventos` faz com `event_id`. Sem isso, uma reentrega vira
      lançamento duplicado.
- [ ] **S.3.4 — Nada vira lançamento sozinho.** Tudo para na caixa de entrada.
      `assistente_lancar_direto` só passa direto o que tiver valor, conta,
      categoria **e** confiança ≥ 80.
- [ ] **S.3.5 — Teste com o `fetch` injetado.** Nenhum teste chama a API real.
- [ ] **S.3.6 — commit e andamento.**

---

## S.4 — Stripe configurado

**Independente dos demais.** ⛔ **A decisão D-1 escolheu ADIAR, e o adiamento
acabou: é aqui.**

⛔ **NENHUMA COBRANÇA.** Criar produto, preço, link e webhook não cobra ninguém.
Abrir o Payment Link e pagar, sim. **Este passo termina no link criado, nunca no
link usado.**

⚠️ **Só há contexto LIVE neste conector.** Antes de escrever qualquer coisa,
**pergunte ao dono** se prefere criar um sandbox no Dashboard e passar a chave de
teste — a pergunta é a mesma D-1, e a resposta pode ter mudado agora que ela
deixou de ser adiável.

- [ ] **S.4.1 — produto e preço recorrente mensal em BRL**, valor definido pelo
      dono. ⚠️ Preço no Stripe é **imutável**.
- [ ] **S.4.2 — Payment Link em modo assinatura.** O app **não cria sessão de
      checkout** (ADR-0045 §2). ⚠️ O e-mail que o link coleta é a chave que liga
      o pagamento à conta (ADR-0042 §7.1).
- [ ] **S.4.3 — endpoint de webhook**, apontando para
      `https://yfinnance-preview.vercel.app/api/stripe/webhook`, com os seis
      eventos que o app trata e só eles.
- [ ] **S.4.4 — as três variáveis substituem os placeholders da D-7**, e vem
      **redeploy** depois. ⛔ Nenhuma entra no git, nem no `.env.example`, nem
      colada no andamento. Lá vão só os ids públicos.
- [ ] **S.4.5 — prove a rotação** (`rotacao.test.mjs`) com a configuração real.
- [ ] **S.4.6 — andamento:** `OK`, com os ids públicos.

---

## S.5 — A documentação para de mentir

**Depende de:** todos os anteriores.

⚠️ **`docs/schema.md` JÁ FOI REESCRITO** na Fase R, para o Postgres, com os três
conjuntos de migrations e a divisão registro × tenant. **Não o refaça** — só
acrescente o que esta fase mudar.

- [ ] **S.5.1 — reescreva o `README.md`.** Sai `iniciar.bat`, sai "seus dados
      nesta máquina", sai SQLite. Entra Postgres, o modelo hospedado, a cobrança.
      ⚠️ **A tabela de suítes é derivada, e tem portão** (`local.test.mjs`): ela é
      uma **bijeção** com `tests/*.test.mjs`. ⚠️ **Não escreva número de testes à
      mão** — ou o deriva, ou não escreve. ⚠️ O GSAP: a **D-4** decidiu comprar a
      licença comercial; confirme com o dono se a compra saiu antes de declarar.
- [ ] **S.5.2 — ADR da religação da importação.** O que mudou desde o 0062, por
      que `bytea`, o prazo de 30 dias dos arquivos, e como o webhook do Telegram
      se autentica. ⛔ **Não edite o ADR-0062** para fingir que a decisão sempre
      foi esta.
- [ ] **S.5.3 — ADR do teto de conexões da suíte.** `--test-concurrency=4` e
      `YF_PG_POOL_MAX=1` são decisão, não configuração acidental.
- [ ] **S.5.4 — ADR do vazamento por `search_path`** (achado B-4). ⚠️ E ele ganhou
      um capítulo novo: o **C-20** mostrou que o vazamento deixou **resíduo** —
      duas funções órfãs em `util`, encontradas só quando alguém comparou dev com
      um banco limpo.
- [ ] **S.5.5 — ADR do alvo único de um comando** (achado **C-21**). Um comando
      que recebe o alvo numa variável não pode ter um passo que pergunta o alvo a
      outra.
- [ ] **S.5.6 — commit e andamento:** `OK`.

---

## §6 — Encerramento

A Fase S está fechada quando, e só quando:

- [ ] os passos estão `OK` no `docs/ANDAMENTO-FASE-S.md`, **cada um com
      evidência colada**;
- [ ] `npm test` fecha `ℹ fail 0` em **três rodadas seguidas**, com o mesmo
      número de testes nas três;
- [ ] as **seis** fumaças do S.2 batem;
- [ ] o assistente do Telegram recebe uma mensagem de teste e ela vira pendência
      na caixa de entrada;
- [ ] o Stripe tem produto, preço, Payment Link e webhook, e **nenhuma cobrança
      foi executada**;
- [ ] `README.md` descreve o produto que **existe**;
- [ ] a limpeza de schemas rodou por último, e o banco de dev não ficou inchado;
- [ ] nenhuma decisão do §6 do andamento ficou aberta sem o dono ter respondido.

---

## §7 — AS DUAS SAÍDAS: como esta fase termina

⛔ **A Fase S não termina em silêncio.** Duas saídas, e você **tem de tomar uma**.

**Antes de escolher, confira o §2 do `docs/ANDAMENTO-FASE-S.md`.** A saída sai da
tabela de placar, não da sua impressão de como foi a sessão.

⚠️ **Um passo sem evidência colada NÃO está `OK`.**

### SAÍDA A — sobrou qualquer coisa pendente

**Gatilho:** um único item fora de `OK`, ou decisão do §6 ainda sem resposta.

- [ ] **A.1 — crie `PROMPT-SAAS-FASE-T.md`**, seguindo esta série.
- [ ] **A.2 — crie `docs/ANDAMENTO-FASE-T.md`**, com a mesma estrutura.
- [ ] **A.3 — o novo prompt carrega, e não recomeça:** os passos que sobraram,
      **o que já foi medido**, os achados, as decisões abertas, e as restrições
      do §3 na íntegra.

⛔ **Transcreva o diagnóstico, não mande refazê-lo.**

- [ ] **A.4 — feche o andamento da S** com a linha final no diário.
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
      das três rodadas, a URL do preview com as seis fumaças, os ids públicos do
      Stripe, e a mensagem de teste do Telegram virando pendência.
- [ ] **B.2 — feche o andamento** com a linha final no diário.
- [ ] **B.3 — diga o que vem depois**, sem começar: promoção para produção, DNS,
      domínio e primeiro cliente são a fase seguinte, e ela **começa com uma
      decisão do dono, não com um comando**.

⛔ **Não imprima o banner com nada pendente.** Na dúvida entre A e B, **é A**.

---

## §8 — Se você é um agente lendo isto do zero

1. **Comece pelo S.1.** Ele já está diagnosticado — arquivo, linha e causa.
   Não redescubra.
2. Abra **`docs/ANDAMENTO-FASE-S.md`** e leia o §2. Ele diz onde a coisa parou.
3. **Leia o §4 deste arquivo inteiro** antes de medir qualquer coisa. Quase tudo
   o que você ia diagnosticar já está diagnosticado, com data e número.
4. Retome do primeiro passo que não estiver `OK`.
5. **Atualize aquele arquivo a cada evento**, não no fim.
6. Achou algo que ninguém sabia? §5 do andamento, na hora.
7. **Ao parar, tome uma das duas saídas do §7.** Nunca encerre sem tomar uma.
