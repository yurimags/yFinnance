# PROMPT — FASE T: a cobrança nasce, o bot fala, e as três compras saem do papel

> **Para quem executa:** este arquivo é a ordem de serviço. O estado vivo mora em
> **`docs/ANDAMENTO-FASE-T.md`**, e a primeira coisa que você faz nesta fase é
> abrir aquele arquivo. Ele não é relatório de encerramento — é o painel, e se
> atualiza **durante**, nunca depois.

**De onde isto vem:** a Fase S fechou **parcialmente**, com **4 de 5** passos
`OK`. Ela consertou o adaptador que derrubava toda requisição de API, achou e
consertou um segundo defeito de produção que estava **escondido atrás** do
primeiro, religou o assistente do Telegram por webhook, e reescreveu a
documentação inteira. Apareceram **quatorze** achados, três deles de produção.

⛔ **NÃO refaça nenhum diagnóstico do §4.** Está tudo medido, com data e número.

⛔ **A FASE ABRE BLOQUEADA POR FERRAMENTA, e não por decisão.** O S.4 (Stripe)
não foi adiado por dúvida: não há conector, não há CLI e não há chave. Ver o §0.

**Objetivo:** o Stripe fica configurado por inteiro, o assistente prova ponta a
ponta com um bot de verdade, e as três compras pendentes saem do papel.

**Arquitetura:** Postgres/Supabase multi-assinante com isolamento por schema
(ADR-0060, ADR-0041, ADR-0061); API como função Vercel sem disco; cobrança por
Stripe hospedado, com o app nunca vendo cartão (ADR-0045); modo de um assinante
por instância declarado em `YF_ASSINANTE` (ADR-0067).

**Pilha:** Node 22+, uma dependência (`pg` 8.23.0), `node --test` nativo, sem
bundler, sem framework.

**Fase anterior:** `PROMPT-SAAS-FASE-S.md` · **Andamento dela:** `docs/ANDAMENTO-FASE-S.md`
**Estado vivo desta:** `docs/ANDAMENTO-FASE-T.md`

---

## §0 — ⛔ O QUE BLOQUEIA, E NÃO É FALTA DE DECISÃO

A Fase S perguntou ao dono como tratar o Stripe, e ele respondeu: **adiar para a
Fase T**. Mas a razão do adiamento mudou de natureza, e isso importa para quem
abre esta fase.

A **D-1** (herdada da Fase R) adiava por causa do contexto **LIVE**: o conector
só tinha `acct_1U5DPo2MxD6YAe57` em modo live, e criar produto e preço ali é
criar em produção de verdade. Isso continua verdade.

⛔ **Mas o que impede hoje é a FERRAMENTA.** Verificado em 25/08/2026:

- o **conector do Stripe não está conectado** na sessão — nenhuma ferramenta
  `stripe` disponível;
- **não existe `stripe` CLI** na máquina;
- o **`.env` tem só as duas URLs de banco**, e o Vercel guarda as três variáveis
  do Stripe como *Sensitive* — que **não se leem de volta** (medido: `vercel env
  pull` devolve todas mascaradas, com 13 caracteres).

**Nenhuma das três coisas se resolve com código.** Elas se resolvem com uma ação
do dono, e é por isso que o **T.1 começa com uma pergunta**, não com um comando.

⚠️ **E há uma segunda dependência do dono nesta fase:** o **T.2** precisa de um
`TELEGRAM_BOT_TOKEN` real. O webhook está pronto, testado e **provado vivo com
entrega sintética** — o que falta é um bot de verdade, e o token dele só o dono
pode criar.

---

## §1 — A REGRA DE OURO DESTA FASE

⛔ **`docs/ANDAMENTO-FASE-T.md` É ATUALIZADO EM TEMPO REAL, A CADA EXECUÇÃO.**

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
    afrouxe.** (ADR-0065)
15. ⛔ **`await` faltando num teste faz o Postgres MENTIR sobre o schema.**
    `transacao()` guarda o cliente emprestado num slot único do handle, e
    `set_config('search_path', …, true)` é **local à transação**. O erro que sai é
    `relation "categorias" does not exist`, apontando para um schema íntegro.
16. ⛔ **Uma Promise nunca é nullish.** `f(...) ?? padrao()` com `f` async **nunca**
    dispara o `??`. Cinco rotas de produção respondiam `200 null` no lugar de 404.
17. ⛔ **Um comando não pode ter dois alvos.** `abrir()` sem pool cai no
    `DATABASE_URL` do `.env`, e não no alvo que o operador escolheu. (ADR-0066)

### E quatro que a Fase S acrescentou, cada uma paga com um defeito

18. ⛔ **EXATAMENTE UM dos dois modos.** `YF_ASSINANTE` ou
    `YF_DOMINIO_ASSINANTES` — nunca nenhum, nunca os dois. Nenhum não é estado
    seguro: o app sobe, o log diz que está tudo bem, e toda rota de dados
    responde 500. (ADR-0067)
19. ⛔ **Uma chave de configuração declarada e NUNCA LIDA chega ao deploy e não
    chega ao contexto.** `configHospedado` ganhou `telegram` e nenhum entrypoint
    a repassava; a rota respondia 404 em tudo, e a suíte ficava verde porque a
    fixture monta o contexto direto. Há portão novo em
    `tests/entrypoint-hospedado.test.mjs`: *nenhuma chave de `configHospedado`
    fica sem leitor*.
20. ⛔ **`fetch` DESCARTA um `Host` posto pelo cliente, em silêncio.** É
    *forbidden header name*: o undici remove sem erro e sem aviso. Medir `Host`
    forjado com `fetch` mede uma requisição comum. Use `node:https`.
21. ⛔ **`backups/` fica fora do git E fora do deploy.** `migrar:frota` grava um
    `pg_dump` por schema antes de migrar, e a ordem recomendada é migrar antes de
    publicar — o dump nasce a tempo de entrar no deploy. Há portão em
    `tests/deploy.test.mjs`.

---

## §4 — O QUE JÁ FOI MEDIDO. NÃO REFAÇA.

### 4.1 — A suíte, e o número

| momento | tests | pass | fail |
|---|---|---|---|
| abertura da Fase R | 826 | 711 | 115 |
| fim da Fase R (contagem) | 864 | — | — |
| ⛔ **rodada 1 da Fase S, medida** | **864** | 863 | 1 |
| depois do `adaptador.test.mjs` | 877 | 877 | 0 |
| ⛔ **fim da Fase S**, com o `telegram-webhook.test.mjs` | _(ver §3 do andamento da S)_ | | |

⚠️ **A falha única da rodada 1 não era defeito:** foi a bijeção do README
disparando sobre uma suíte criada 4 minutos depois de a rodada começar. O portão
funcionando dentro de uma corrida criada por quem executava.

### 4.2 — A instância de dev

- ⛔ **O estrangulamento se desfaz com o REPOUSO.** Às 02:35 um `select 1`
  estourava 15 s; às 10:48 do mesmo dia, sem nenhuma mudança, levou **210 ms**.
  É **crédito de burst de CPU/IO**, e ele se recompõe com inatividade.
- Uma rodada completa da suíte leva **~8 minutos**.
- ⚠️ A compra do plano pago (**D-6**) **continua não feita**.

### 4.3 — O Vercel, e o preview

| item | estado |
|---|---|
| CLI | ✅ 59.4.0 |
| projeto | ✅ `yurimags21/yfinnance`, linkado |
| URL estável | ✅ `https://yfinnance-preview.vercel.app` |
| variáveis (Preview) | ✅ **nove**: `DATABASE_URL`, `YF_SEGREDO_PROVISIONAMENTO`, `YF_HOSTS`, `YF_ASSINANTE`, `TELEGRAM_CHAT_ID`, `TELEGRAM_WEBHOOK_SECRET`, e as três do Stripe (placeholders, **D-7**) |
| as sete fumaças | ✅ **7 de 7** |
| console do navegador | ✅ limpo, com denominador afirmado |
| assinante do preview | ✅ `preview`, com dono sintético cadastrado |

⚠️ **Toda vez que uma variável muda, é preciso REDEPLOY** — e depois reapontar o
alias com `vercel alias set`.

⚠️ **Depois de reapontar o alias, a PRIMEIRA requisição ainda pode cair na
instância quente do deploy ANTIGO** (achado E-9). Aqueça com um
`GET /api/saude` antes de medir.

⚠️ **Variável marcada como *Sensitive* no Vercel não se lê de volta.** Se
precisar do valor, o caminho é **rotacionar** — foi o que a Fase S fez com
`YF_SEGREDO_PROVISIONAMENTO`.

### 4.4 — O banco de produção existe e espelha o dev

```
projeto : yfinnance-producao
ref     : yuudijqtofnotytpludh
região  : sa-east-1
org     : yurimags (wadqjzpdksaatodxlmux)   ← conta DIFERENTE da de dev
```

`diff` estrutural por `infra/medir-espelho.mjs`: **117 linhas de cada lado, diff
vazio.** Produção vazia.

⛔ **As migrations de `tenant/` NÃO foram aplicadas em produção, e isso está
certo** — elas são por assinante.

⚠️ **A migration `tenant/004-telegram-updates.sql` entrou na Fase S.** O espelho
de produção **não muda** por causa dela (produção não tem schema de tenant), mas
uma nova medição do espelho depois de qualquer migration de `registro/` precisa
ser refeita.

⚠️ **A senha do banco de produção passou por uma conversa** e **precisa ser
trocada** (D-8).

### 4.5 — O Stripe (medido em 21/08/2026, NÃO reconfira)

```
contas disponíveis : acct_1U5DPo2MxD6YAe57 ("yTech")   livemode: true
produtos           : 0
preços             : 0
webhook endpoints  : 0
```

### 4.6 — Os doze achados da Fase S, em uma linha cada

**Três de PRODUÇÃO:**

- **E-2** — ⛔ o modo de UM assinante **nunca teve schema para servir**. `ctx.db`
  era o schema do REGISTRO, e `usuarios` não existe lá: 500 em toda rota de
  dados. Corrigido com `YF_ASSINANTE` (ADR-0067);
- **E-11** — ⛔ `configHospedado` ganhou `telegram` e **nenhum entrypoint a
  repassava**. A rota do webhook respondia 404 em tudo, e a suíte ficava verde;
- **E-12** — ⛔ `backups/` na raiz escapava dos **dois** ignores. É o C-23 pela
  outra porta.

**Dois sobre medição:**

- **E-6** — `fetch` descarta `Host` do cliente em silêncio; a primeira fumaça de
  `Host` forjado **não media nada**;
- **E-10** — a trilha do Telegram mentia quando só a **conversa** falhava:
  `desfecho: 'erro'` com `entrada_id` nulo.

**E dois sobre a própria disciplina:**

- **E-13** — ⛔ **a regra 7 pegou quem a escreveu.** O portão da regra 11 reprovou
  a `tenant/004` por citar a tabela de eventos da cobrança num COMENTÁRIO — e com
  razão, porque `comment on table` vira texto dentro do banco e viaja no
  `pg_dump` do assinante. Corrigir o comentário mudou o checksum de uma migration
  **já aplicada**, e o app recusou subir. ⚠️ Só foi recuperável porque o único
  banco que a tinha era o tenant **sintético** do preview;
- **E-14** — o **E-9 pela segunda vez, e pior**: depois de derrubar o schema, a
  instância quente do deploy ANTIGO o recriou com o texto VELHO da migration.

**E sete de contexto:** **E-1** (não há Stripe nesta sessão), **E-3** (o C-24
escondia o E-2 por completo), **E-4** (a borda do Vercel mudou de resposta para o
`Host` forjado entre duas fases), **E-5** (✅ a plataforma **não** consome o corpo
do POST antes do handler), **E-7** (✅ a borda **sobrescreve** `x-forwarded-host`,
e é isso que torna a confiança do adaptador segura), **E-8** (a primeira
requisição depois de um `YF_ASSINANTE` novo pode dar 500 — o schema nasce nela),
**E-9** (o alias reapontado e a instância quente do deploy antigo).

⛔ **A lista inteira, com a medição de cada uma, está no §5 do
`docs/ANDAMENTO-FASE-S.md`. Leia antes de medir qualquer coisa.**

---

## §5 — Ordem de execução

```
T.1 Stripe  ──┐
              │
T.2 Telegram ─┼──> T.4 rodada tripla ──> encerramento
              │
T.3 compras ──┘
```

Os três primeiros são **independentes**, e os três começam com uma ação do dono.
O **T.4** vem por último de propósito: ele mede a suíte, e medir a suíte antes de
o código parar de mudar é medir outra coisa.

---

## T.1 — O Stripe, configurado por inteiro

**Bloqueia:** nada. **Começa com:** uma pergunta ao dono.

⛔ **NENHUMA COBRANÇA.** Criar produto, preço, link e webhook não cobra ninguém.
Abrir o Payment Link e pagar, sim. **Este passo termina no link criado, nunca no
link usado.**

- [ ] **T.1.1 — pergunte ao dono como destravar**, e não presuma. As três saídas,
      medidas na Fase S:

      **(a)** ele cria no Dashboard e passa os ids + o `whsec_`;
      **(b)** ele conecta o conector do Stripe numa sessão interativa;
      **(c)** ele instala o `stripe` CLI e faz `stripe login`.

      ⚠️ **E pergunte de novo sobre LIVE × sandbox.** O conector da Fase R só
      tinha contexto live. Se a resposta for (a) ou (c), o sandbox volta a ser
      possível, e a **D-1** muda de resposta.

- [ ] **T.1.2 — produto e preço recorrente mensal em BRL**, valor definido pelo
      dono. ⚠️ Preço no Stripe é **imutável**.
- [ ] **T.1.3 — Payment Link em modo assinatura.** O app **não cria sessão de
      checkout** (ADR-0045 §2). ⚠️ O e-mail que o link coleta é a chave que liga
      o pagamento à conta (ADR-0042 §7.1).
- [ ] **T.1.4 — endpoint de webhook**, apontando para
      `https://yfinnance-preview.vercel.app/api/stripe/webhook`, com os seis
      eventos que o app trata e só eles.
- [ ] **T.1.5 — as três variáveis substituem os placeholders da D-7**, e vem
      **redeploy** depois, e o alias reapontado. ⛔ Nenhuma entra no git, nem no
      `.env.example`, nem colada no andamento. Lá vão só os ids públicos.
- [ ] **T.1.6 — prove a rotação** (`rotacao.test.mjs`) com a configuração real.
- [ ] **T.1.7 — refaça a fumaça 6** (`infra/medir-fumacas.mjs`): com o segredo
      real, uma assinatura inválida continua dando **400**.
- [ ] **T.1.8 — andamento:** `OK`, com os ids públicos.

---

## T.2 — O assistente prova ponta a ponta

**Bloqueia:** nada. **Começa com:** o dono criando o bot.

⛔ **O código está PRONTO, testado e provado vivo.** Não o reescreva. O que falta
é exclusivamente a credencial de um bot real.

**O que já está feito, e não se refaz:**

| peça | onde |
|---|---|
| `POST /api/telegram/webhook`, com `secret_token` em tempo constante | `src/http/api.mjs` |
| idempotência por `update_id` | `src/migrations-pg/tenant/004-telegram-updates.sql` |
| o despacho, compartilhado com o laço de polling | `assistente.tratarUpdate` |
| o anexo no `bytea` de `arquivos_importados` | `telegram.baixarBytes` |
| 15 casos verdes, com `fetch` injetado | `tests/telegram-webhook.test.mjs` |

**Provado vivo em 25/08/2026, com entrega sintética:** a mensagem virou pendência
com o valor certo, a reentrega não criou a segunda, o estranho foi ignorado, e
`transacoes` ficou em **0**. A saída está colada no §3 do andamento da Fase S.

- [ ] **T.2.1 — peça ao dono** o `TELEGRAM_BOT_TOKEN` (via @BotFather) e o
      `TELEGRAM_CHAT_ID` (via @userinfobot). ⚠️ O `TELEGRAM_CHAT_ID` do preview
      hoje é **sintético** (`555000111`) e precisa ser trocado pelo real.
- [ ] **T.2.2 — configure as duas no preview**, redeploy, e reaponte o alias.
- [ ] **T.2.3 — registre o webhook** com `setWebhook`. O `curl` pronto está no
      `.env.example`. ⚠️ Use o `secret_token` que já está configurado, ou rotacione
      os dois lados juntos.
- [ ] **T.2.4 — o dono manda uma mensagem de verdade**, e ela vira pendência.
      ⛔ Cole a linha de `entrada_mensagens` **sem PII** — id, valor, situação.
- [ ] **T.2.5 — confirme que a RESPOSTA chega ao chat.** Isto é o que a entrega
      sintética não conseguiu provar: sem token, `responder` falhava e o desfecho
      ficava `erro`. Com token, o desfecho tem de ser `recebida`.
- [ ] **T.2.6 — andamento:** `OK`.

---

## T.3 — As três compras

**Bloqueia:** nada. ⛔ **Um agente NÃO compra nada.** Este passo é de perguntar,
registrar a resposta, e fazer a parte técnica que a compra destrava.

- [ ] **T.3.1 — D-6, o plano pago da Supabase.** Decidido em 22/08, não comprado.
      Ele destrava duas coisas: o teto de burst da instância de dev (achado C-1) e
      o teto de 2 projetos ativos (C-18). ⚠️ Confirme **em qual organização** — o
      banco de dev e o de produção estão em contas **diferentes**.
- [ ] **T.3.2 — D-4, a licença comercial do GSAP.** Decidida em 22/08, não
      comprada. ⛔ Enquanto não sair, o README **declara a pendência**, e é isso
      que ele diz hoje. Saindo, troque a linha — e só então.
- [ ] **T.3.3 — D-8, a senha do banco de PRODUÇÃO.** Ela passou por uma conversa
      na Fase R. O banco nasceu vazio e a senha é nova, então o risco prático é
      baixo — mas ela **tem de ser trocada** em Project Settings → Database do
      projeto `yfinnance-producao`. ⚠️ Trocando, toda `DATABASE_URL` de produção
      guardada em qualquer lugar precisa ser atualizada junto.
- [ ] **T.3.4 — andamento:** o que saiu, o que não saiu, e por quê.

---

## T.4 — A rodada tripla, com a instância DESCANSADA

**Depende de:** T.1, T.2 e T.3 (o código tem de parar de mudar antes).
⛔ **Herdado da Fase S, que não conseguiu fechá-lo.**

O código está verde: a terceira rodada da Fase S fechou **893/893, `fail 0`**. O
que não fechou foi o CRITÉRIO — três seguidas.

```
final-1.txt    ℹ tests 893 ℹ pass 871 ℹ fail 22
final-2.txt    ℹ tests 893 ℹ pass 892 ℹ fail 1
final-3.txt    ℹ tests 893 ℹ pass 893 ℹ fail 0
```

As 23 falhas são **infraestrutura**, com a assinatura do achado **C-1** — uma
página de 400 linhas em **15.509 ms** contra um teto de 1.600 ms, mais seis
`Connection terminated unexpectedly`. ⚠️ E elas se concentram nas duas primeiras
rodadas e somem na terceira, que é o oposto do que um defeito de código faria.

- [ ] **T.4.1 — rode as três com a instância DESCANSADA.** ⛔ Não as rode
      seguidas depois de um dia inteiro de suítes: foi assim que a Fase S falhou
      este critério. A recuperação é por repouso e leva horas (C-1).
- [ ] **T.4.2 — se ainda falhar por desempenho, NÃO afrouxe o teto.** O
      `desempenho.test.mjs` mede desempenho, e já foi consertado uma vez por
      medir a coisa errada (C-5). Um teto movido para caber é um portão morto.
- [ ] **T.4.3 — a D-6 resolve isto de vez.** O plano pago tira o teto de burst,
      e é a mesma compra do T.3.1.
- [ ] **T.4.4 — andamento:** `OK`, com as três rodadas coladas.

---

## §6 — Encerramento

A Fase T está fechada quando, e só quando:

- [ ] os passos estão `OK` no `docs/ANDAMENTO-FASE-T.md`, **cada um com
      evidência colada**;
- [ ] ⛔ `npm test` fecha `ℹ fail 0` em **três rodadas seguidas**, com o mesmo
      número de testes nas três — é o **T.4**, e a Fase S NÃO conseguiu fechá-lo;
- [ ] o Stripe tem produto, preço, Payment Link e webhook, e **nenhuma cobrança
      foi executada**;
- [ ] o assistente recebeu uma mensagem **de uma pessoa**, virou pendência, e a
      resposta chegou ao chat;
- [ ] as sete fumaças continuam batendo depois do último redeploy;
- [ ] a limpeza de schemas rodou por último, e o banco de dev não ficou inchado;
- [ ] nenhuma decisão do §6 do andamento ficou aberta sem o dono ter respondido.

---

## §7 — AS DUAS SAÍDAS: como esta fase termina

⛔ **A Fase T não termina em silêncio.** Duas saídas, e você **tem de tomar uma**.

**Antes de escolher, confira o §2 do `docs/ANDAMENTO-FASE-T.md`.** A saída sai da
tabela de placar, não da sua impressão de como foi a sessão.

⚠️ **Um passo sem evidência colada NÃO está `OK`.**

### SAÍDA A — sobrou qualquer coisa pendente

**Gatilho:** um único item fora de `OK`, ou decisão do §6 ainda sem resposta.

- [ ] **A.1 — crie `PROMPT-SAAS-FASE-U.md`**, seguindo esta série.
- [ ] **A.2 — crie `docs/ANDAMENTO-FASE-U.md`**, com a mesma estrutura.
- [ ] **A.3 — o novo prompt carrega, e não recomeça:** os passos que sobraram,
      **o que já foi medido**, os achados, as decisões abertas, e as restrições
      do §3 na íntegra.

⛔ **Transcreva o diagnóstico, não mande refazê-lo.**

- [ ] **A.4 — feche o andamento da T** com a linha final no diário.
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
      das três rodadas, os ids públicos do Stripe, e a mensagem de verdade do
      Telegram virando pendência com resposta no chat.
- [ ] **B.2 — feche o andamento** com a linha final no diário.
- [ ] **B.3 — diga o que vem depois**, sem começar: promoção para produção, DNS,
      domínio e primeiro cliente são a fase seguinte, e ela **começa com uma
      decisão do dono, não com um comando**.

⛔ **Não imprima o banner com nada pendente.** Na dúvida entre A e B, **é A**.

---

## §8 — Se você é um agente lendo isto do zero

1. **Abra `docs/ANDAMENTO-FASE-T.md`** e leia o §2. Ele diz onde a coisa parou.
2. **Leia o §4 deste arquivo inteiro** antes de medir qualquer coisa. Quase tudo
   o que você ia diagnosticar já está diagnosticado, com data e número.
3. **Os três passos começam com uma ação do dono.** Pergunte cedo, e faça o que
   não depende da resposta enquanto ela não vem.
4. **Atualize aquele arquivo a cada evento**, não no fim.
5. Achou algo que ninguém sabia? §5 do andamento, na hora.
6. **Ao parar, tome uma das duas saídas do §7.** Nunca encerre sem tomar uma.
