# PROMPT — yFinnance SaaS, Fase C: Stripe

> Execute este documento inteiro, na ordem. Ele é auto-contido: não presuma nada
> que não esteja aqui ou no repositório. **Todo número que ele afirma foi medido
> em 17/08/2026, com o comando ao lado — refaça-os antes de confiar.**
>
> Continuação de `PROMPT-SAAS-FASE-B.md`, cuja Fase B foi executada. O que mudou
> desde então está na §1, e a §1.3 traz três coisas que aquele documento afirmava
> e a execução derrubou.

---

## 0. Onde o trabalho parou

O yFinnance (`C:\financas`) é um controle financeiro pessoal, Node >= 22, ESM,
`node:sqlite` + stdlib, **zero dependência NPM**. Ganhou modo hospedado
(ADR-0040), decidiu isolar assinantes por **instância** (ADR-0041) e agora
executou esse isolamento.

A Fase B fez B.1…B.5. **Não escreveu uma linha de Stripe, de propósito.**

**Branch:** `saas/stripe-assinaturas`, 9 commits à frente de `master`.

```bash
git log --oneline master..HEAD
```

```
9f94b90 test(allowlist): o reciproco da allowlist, agora COM assinante (B.5)
e22198d feat(provisionar): nasce um assinante — e a barreira do segundo dono FICA (B.4)
2d936ae feat(assinantes): o registro de quem paga, FORA do banco do cliente (B.3)
cc60b17 fix(auth): o access token valia em TODOS os assinantes (B.1b)
4d3c202 test(isolamento): o portao anti-vazamento, com dois assinantes reais (B.2)
74281e4 feat(tenant): a fronteira entre assinantes, num lugar so (B.1)
6c7b516 docs: prompt da Fase B — isolamento entre assinantes
5788000 docs(adr): ADR-0041 — isolamento entre assinantes e o portao zero
f249334 test(regras): a regra 2 nao tinha portao — so parecia ter (§A.4)
fcac091 fix(auth): quatro rotas de autenticacao estavam mortas (§A.2)
ed6d8c6 feat(seguranca): a allowlist de autenticacao ganha portao (§A.1)
```

---

## 1. O que a Fase B mediu, e o que ela mudou

### 1.1 Baseline atual

```bash
npm test
# ℹ tests 516 · ℹ pass 515 · ℹ fail 1 · ℹ duration_ms ~5900
```

Eram 466/465. A **única** falha continua sendo ambiental:
`tests/local.test.mjs:339`, o portão que exige ausência de `node_modules`.

⚠️ **O dono autorizou apagar e o `rm -rf` foi NEGADO na camada de permissão, em
duas sessões seguidas.** Não insista. Reporte a falha e siga — ela não é sua.

```bash
node -e "const p=require('./package.json');console.log(p.dependencies,p.devDependencies)"
# {} {}
```

`dependencies` e `devDependencies` vazios continuam sendo Definition of Done.

```bash
ls tests/*.test.mjs | wc -l    # 29 (eram 23)
```

### 1.2 O que existe agora e não existia

| | |
|---|---|
| `src/core/tenant.mjs` | a **única** função que monta caminho de assinante; falha fechado |
| `src/core/assinantes.mjs` | registro de quem paga + `temAcesso` (puro) + `GRACA_DIAS`/`RETENCAO_DIAS` |
| `src/migrations-assinantes/001-assinantes.sql` | o registro, **fora** do banco do cliente |
| `src/provisionar.mjs` | `provisionarAssinante` e `excluirAssinante` |
| `tests/tenant.test.mjs` | 9 casos — forma do identificador e montagem de caminho |
| `tests/isolamento.test.mjs` | 6 casos — **dois assinantes reais**, o portão que vale |
| `tests/sessao-tenant.test.mjs` | 6 casos — o vínculo do access token |
| `tests/assinantes.test.mjs` | 15 casos — registro, graça, retenção, fora de ordem |
| `tests/provisionar.test.mjs` | 8 casos — nascer e ser excluído |
| `tests/allowlist-tenant.test.mjs` | 6 casos — o recíproco da allowlist **com** assinante |
| `docs/decisoes.md` | **ADR-0041 §7**, o adendo escrito depois de executar |
| `README.md` | a **11ª regra**: a assinatura do app não é transação do usuário |

### 1.3 ⛔ Três coisas que o prompt da Fase B afirmava, e a medição derrubou

Esta seção é a mais valiosa deste documento. Leia antes de agir sobre qualquer
linha herdada.

**(a) O access token valia em TODOS os assinantes.** Não previsto por ninguém;
achado ao ligar `core/tenant.mjs`. Medido antes da correção:

```
token emitido no tenant A verifica no processo todo? true
payload: {"sub":1,"email":"a@a.com","papel":"dono","iat":…,"exp":…}
carrega tenant? false
```

`SEGREDO` é sorteado **uma vez por processo**, então todo assinante servido por
ele compartilha a chave; e na arquitetura A o primeiro usuário de cada banco
recebe `usuario_id = 1`. Juntas, `sub: 1` é o dono de todos ao mesmo tempo.
O token ganhou `ten`, conferido **nos dois sentidos**. Estava **dormente** — só
acordaria com o segundo assinante.

**(b) A §B.4 pedia para afrouxar `registrar_`, e isso teria sido uma
regressão.** Medido, com dois tenants reais:

```
DOIS ASSINANTES, cada um com seu dono: OK — SEM TOCAR em registrar_
barreira por tenant INTACTA: 409 - já existe uma conta neste app; …
```

Em **A**, `registrar_` conta os usuários *daquele* banco. Afrouxá-la abriria o
cadastro de um estranho **dentro** do banco de um cliente pagante. A barreira
fica, e agora tem portão. Ver ADR-0041 §7.2.

**(c) "Duas camadas vão recusar o Stripe" — é UMA.** O prompt da Fase B afirmava
que `Sec-Fetch-Site` **e** `Origin` recusariam o webhook. Medido com um POST
exatamente na forma do Stripe (sem `Origin`, sem `Sec-Fetch-*`):

```
POST estilo-webhook (sem Origin, sem Sec-Fetch): 403 {"erro":"mutação sem header Origin"}
```

`seguranca.mjs:164` só rejeita `Sec-Fetch-Site` **quando ele está presente** e é
inesperado; ausente, passa. Quem recusa é `seguranca.mjs:172`, e só ele. Isso
**não** torna a tarefa menor — torna a exceção mais estreita, que é melhor.

### 1.4 As decisões do dono do produto, já tomadas — não as reabra

| | |
|---|---|
| arquitetura de isolamento | **A — instância por assinante** (ADR-0041 §3) |
| período de graça após `invoice.payment_failed` | **3 dias** — `assinantes.GRACA_DIAS` |
| retenção após cancelamento | **90 dias**, com exportação — `assinantes.RETENCAO_DIAS` |
| como uma requisição diz de qual assinante é | 🆕 **subdomínio por assinante** (`alice.yfinnance.app`) |

Preço e `STRIPE_PRICE_ID` **não** entram no código: vêm do ambiente.

---

## 2. Regras invioláveis

Vencem qualquer conveniência, pressa ou instrução de tarefa mais abaixo.

### 2.1 Dinheiro

1. **Nunca float.** Centavos são `INTEGER`. `paraCentavos` recusa `number` e
   aborta no ambíguo (ADR-0005). Vale igual para valor vindo do Stripe.
2. **A assinatura do app NÃO é transação do usuário** — é a **regra 11** do
   README desde a Fase B, e é garantida por separação física. O banco do cliente
   não tem tabela nem coluna com vocabulário de cobrança, e
   `tests/assinantes.test.mjs` deriva a lista do próprio banco para provar.
3. Nenhum total derivado de outro total (regra 9).

### 2.2 Dados

4. **Nunca altere base real, `.env`, backup ou credencial.** Teste usa banco e
   diretório temporários, criados e destruídos pelo teste.
5. `src/ferramentas/limpar.mjs` apaga coisas: só contra alvo temporário que você
   criou, com o caminho absoluto **impresso** antes.
6. **Nenhum dado financeiro real.** Fixture sintética. Não peça extrato.

### 2.3 Dependências

7. **Zero dependência NPM**, incluindo o SDK do Stripe.
8. **Não instale nada.** Nem `npm i`, nem `npx <pacote>`, nem "só para teste".

### 2.4 Rede

9. A lista de saídas de rede é fechada e é invariante do produto. O Stripe
   acrescenta **uma** (`api.stripe.com`) — declarada, testada e em ADR.
10. **Nunca chame Telegram, Pluggy ou Stripe de verdade.** Duble a fronteira.
11. **Nenhuma varredura externa.**

### 2.5 Publicação

12. **Não publique nem inicie o modo hospedado sem autorização humana
    explícita.** Nem para "testar rapidinho".

### 2.6 ⛔ O conector Stripe está em LIVE, e só

Medido: `list_available_accounts_or_orgs` devolve **uma** conta,
`acct_1U5DPo2MxD6YAe57` ("yTech"), `livemode: true`. **Não existe contexto de
test mode neste conector.**

- **Não use as ferramentas do Stripe para escrever nada.** Nenhum produto, preço,
  cliente ou cobrança. Uma cobrança de teste em live é dinheiro real de alguém.
- Criar produto/preço de **teste** é passo humano no Dashboard.
- As chaves `sk_test_…` e o webhook secret de test chegam por **ambiente**.
- Ler documentação pelo conector (`search_stripe_documentation`) é permitido e
  recomendado — é leitura, não escrita.

### 2.7 Segredos

13. Nenhuma chave, token ou senha real em arquivo versionado, log, mensagem de
    commit ou resposta. Placeholder sempre.
14. Se encontrar um segredo versionado: **não o imprima**, reporte só o caminho.

---

## 3. Método de trabalho, para toda tarefa

1. **Reproduza antes de corrigir.** Sem comando que mostre o defeito, é
   suspeita — vira item de backlog, não vira edição.
2. **Menor mudança possível**, com **teste de regressão no mesmo commit**.
3. **Veja o teste reprovar** contra o código antigo. Teste que nunca foi visto
   falhando não é portão. Na Fase B isso pegou coisa em 15 sabotagens.
4. **Escreva o teste contra a FONTE** (README, ADR, schema, doc do Stripe), nunca
   copiando o valor que o código produz hoje.
5. **Não amanse o portão.** Se um teste reprova depois da sua mudança, a hipótese
   default é que o portão está certo. **Se for o teste que está errado, prove
   com uma medição antes de mudá-lo** — ver armadilha 8.
6. Um defeito = um commit. Achado novo vira backlog, não anexo.
7. Ao fim de **cada** tarefa: `npm test`, **saída colada**, toda falha explicada.

### 3.1 Armadilhas medidas — 1 a 5 vieram da Fase A, 6 a 11 da Fase B

1. **Portão cujo denominador vem daquilo que ele audita é cego** à mudança que
   existe para pegar. Ancore a amostra na política **pretendida**, declarada no
   teste, não no valor que o código tem hoje.
2. **Fixture simétrica não distingue exclusão de cancelamento.** −500 e +500
   somam zero tanto quando a regra funciona quanto quando ela não existe. Quebre
   a simetria de propósito.
3. **Teste de domínio não vê defeito de pipeline.** A função certa mais o
   chamador que não passa o argumento produz suíte verde e produto quebrado.
4. **Handler correto não é handler alcançado.** Os quatro embutidos em
   `/api/auth/*` estavam certos e inertes.
5. **Afirmação de ausência precisa do comando ao lado.** *"Ninguém lê X"* escrito
   por raciocínio é palpite com cara de medição.

6. 🆕 **Um defeito pode nascer pronto e ficar DORMENTE esperando outra tarefa.**
   O token sem `ten` era inofensivo com um assinante e catastrófico com dois. Ele
   é invisível à revisão da tarefa que o introduziu, porque naquele momento não
   tem sintoma, e invisível à tarefa seguinte, porque já estava lá.
   *Revelado por:* ligar `core/tenant.mjs` e perguntar "o que mais assume que só
   existe um?". **Ao introduzir a segunda instância de qualquer coisa, faça a
   lista do que era global quando havia uma só.**

7. 🆕 **Duas propriedades corretas somam um defeito.** `SEGREDO` por processo é
   uma decisão boa e documentada; `usuario_id = 1` por banco é consequência
   normal do `AUTOINCREMENT`. Nenhuma é defeito. Juntas, apagam a identidade.
   *Revelado por:* escrever o teste com **dois** tenants em vez de um.
   **Nenhuma revisão que olhe uma propriedade de cada vez pega isto.**

8. 🆕 **O portão pode estar acusando a SUA classificação, não o código.**
   `allowlist-tenant.test.mjs` acusou `/api/auth/eu` e `/api/auth/sessoes`, e as
   duas estavam certas — elas identificam de forma opcional e respondem 200 a
   quem chega sem sessão. *Revelado por:* medir as respostas
   (`{"usuario": null}`, `{"sessoes": []}`) **antes** de mexer no teste.
   **Mudar o critério sem olhar a resposta teria sido amansar o portão, e teria
   parecido a mesma coisa.**

9. 🆕 **Validar e SANEAR parecem idênticos em revisão, e produzem opostos.**
   `trim().toLowerCase()` num identificador de tenant faz `Alice` e `alice`
   virarem o mesmo diretório — dois assinantes pagantes no mesmo banco. Um
   saneador tem cara de robustez. **Em identificador que vira caminho de arquivo,
   RECUSE; nunca normalize.**

10. 🆕 **Redundância só é redundância enquanto a guarda anterior estiver certa.**
    O confinamento em `caminhosDoTenant`, o `CHECK` da migration e `validarTenant`
    dizem a mesma coisa três vezes de propósito. **A guarda que existe só
    enquanto outra guarda estiver certa não é guarda** — e a de baixo (o banco) é
    a que sobrevive a um refactor da de cima.

11. 🆕 **O fornecedor REENVIA, e reenviar é o caso normal.** Recalcular a graça a
    cada `payment_failed` daria 9 dias com três reenvios. Aplicar um evento fora
    de ordem ressuscitaria assinatura cancelada. **Toda escrita disparada por
    evento externo precisa responder "e se este exato evento chegar de novo,
    duas vezes, fora de ordem?"** — e a resposta tem de estar em teste.

12. ⚠️ **Este ambiente converte `\\` em `\` mesmo em heredoc citado**, e escrever
    uma classe de caracteres de controle direto num arquivo produz **bytes de
    controle literais** no fonte (aconteceu em `core/tenant.mjs`, e `grep`
    passou a chamá-lo de binário). Construa a barra com `String.fromCharCode(92)`
    e escreva controle como `\u0000`.

---

## 4. O terreno da Fase C, medido

### 4.1 Onde o webhook vai bater, e o que o recusa hoje

```bash
grep -n "mutação sem header Origin" src/http/seguranca.mjs   # 172
grep -n "sec-fetch-site" src/http/seguranca.mjs              # 164
grep -n "LIMITE_CORPO" src/http/rotas.mjs                    # 127, 346
grep -n "function lerCorpo" src/http/rotas.mjs               # 337
grep -n "export function tokensIguais" src/http/seguranca.mjs # 37
```

- `seguranca.mjs:172` — `if (!origem) return { status: 403, … }`. **É este que
  recusa o Stripe**, e é a única exceção que você precisa abrir.
- `seguranca.mjs:164` — `Sec-Fetch-Site` só rejeita quando **presente**. Um POST
  de servidor não o envia. **Não mexa nele.**
- `rotas.mjs:127` — `LIMITE_CORPO` é **32 MB** (dimensionado para OFX de anos).
  Um webhook cabe em dezenas de KB; 32 MB numa rota pública é superfície de
  graça. **Dê à rota do webhook um limite próprio.**
- `rotas.mjs:337` — `lerCorpo` faz `JSON.parse` e **descarta o buffer**. A rota
  do webhook precisa do **buffer cru**, byte a byte.
- `seguranca.mjs:37` — `tokensIguais`, comparação em tempo constante, já testada
  contra tipo e comprimento. **Reuse, não reescreva.**

### 4.2 O que a Fase B já entregou e você vai consumir

```bash
node -e "import('./src/core/assinantes.mjs').then(m=>console.log(Object.keys(m).join(' ')))"
```

- `assinantes.abrirRegistro(dirDados)` → o banco do registro, migrado;
- `assinantes.criar(db, { email })` → sorteia o tenant;
- `assinantes.definirEstado(db, tenant, estado, { agora, eventoEm, stripe })`
  → **já ignora evento fora de ordem** e **já não estende a graça em reenvio**;
- `assinantes.temAcesso(assinante, { agora })` → **puro, falha fechado**;
- `assinantes.retencaoVencida(assinante, { agora })`;
- `provisionarAssinante(dirDados, { email, senha, nome })` → registro +
  diretório + banco migrado + dono, com compensação em caso de falha;
- `excluirAssinante(dirDados, tenant, { agora, forcar })`.

Os quatro estados são `pendente · ativa · inadimplente · cancelada`, e o `CHECK`
da migration recusa qualquer outro — inclusive o vocabulário do Stripe.

### 4.3 ⛔ O que a Fase B NÃO fez, e você não pode presumir

Nomeado com precisão, porque presumir aqui custa caro:

1. **Não há resolução de tenant por `Host`.** `ctx.tenant` existe, é conferido, e
   quem o preenche é o chamador de `criarServidor`. `servidor-hospedado.mjs`
   continua servindo **um** tenant.
   ```bash
   grep -rn "ctx.tenant\|tenant:" servidor-hospedado.mjs   # esperado: vazio
   ```
2. **`provisionarAssinante` não tem rota HTTP.** Quem autoriza criar conta ainda
   é o `X-Provisionamento` do ADR-0040. **Os dois caminhos não estão abertos ao
   mesmo tempo, e é isso que a Fase C troca.**
3. **Nenhum código de Stripe existe.**
   ```bash
   grep -rin "stripe" src/ --include=*.mjs | grep -v "^src/core/assinantes.mjs" | wc -l
   # 0 — as únicas menções vivem no registro, e são nomes de coluna e comentário
   ```
4. **`temAcesso` não tem chamador em produção.** É função pura com teste, e mais
   nada — o entitlement ainda não guarda nenhuma rota. **É a armadilha 4 em
   estado conhecido e declarado**, e fechá-la é tarefa da Fase C.
5. Nenhuma tabela de domínio ganhou `usuario_id`, e não deve ganhar:
   ```bash
   grep -rn "usuario_id" src/migrations/*.sql | grep -v "012-autenticacao" | wc -l   # 0
   ```

---

## 5. FASE C — Stripe

### 5.1 O que o app NUNCA toca

Cartão, CVV, número, validade. **Use Stripe Checkout e Billing Portal
hospedados.** Nenhum dado de cartão entra no seu domínio, log ou banco.
`tests/assinantes.test.mjs` já reprova se aparecer coluna com esse vocabulário.

### 5.2 Sem SDK — verificação de webhook na mão `[P0]`

Com `node:crypto`:

1. Leia `Stripe-Signature`, no formato `t=<timestamp>,v1=<assinatura>` (pode
   trazer vários `v1`; aceite se **qualquer um** casar).
2. Payload assinado: `` `${t}.${corpoCru}` ``.
3. `HMAC-SHA256` com o **webhook signing secret**, em hex.
4. Compare em **tempo constante** com `tokensIguais` (`seguranca.mjs:37`).
5. **Rejeite se `|agora - t| > 300s`.**

⛔ **O corpo tem de ser o RAW, byte a byte, antes de qualquer `JSON.parse`.**
Reserializar muda espaços e ordem, e a assinatura deixa de casar.

### 5.3 A exceção de `Origin`, estreita e testada `[P0]`

A rota do webhook é a **única** que dispensa `Origin`, e o que a protege no
lugar é o HMAC. Ela entra em `SEM_TOKEN`, que **é governado por portão**
(`tests/allowlist.test.mjs`): **esse teste vai reprovar, e a reprovação é o
portão funcionando.** Atualize `PUBLICAS_PRETENDIDAS` **junto com o ADR**, nunca
antes dele.

Teste os dois lados: que o webhook assinado passa, e que **nenhuma outra rota**
ganhou a mesma isenção.

### 5.4 Idempotência `[P0]`

- Tabela `stripe_eventos` com `event_id` como **chave primária**, no banco do
  **registro** (nunca no do cliente). Evento já processado: responda `200` e
  **não reprocesse**. A PK é a garantia, não um `SELECT` antes do `INSERT` —
  este perde a corrida.
- Evento e efeito **na mesma transação** (`transacao(db, fn)`).
- **Fora de ordem é o caso normal.** `definirEstado` já trata via `eventoEm` —
  **use-o, não reimplemente** (armadilha 11).
- Responda **rápido**; trabalho pesado não vai dentro do handler.

### 5.5 Entitlement — ligar `temAcesso` a uma guarda `[P0]`

**O direito de acesso deriva do estado guardado. Nunca do cliente, nunca de um
parâmetro, nunca de "o checkout redirecionou com sucesso."**

| Evento | Estado | Acesso |
|---|---|---|
| `checkout.session.completed` | `ativa` (após confirmar a subscription) | sim |
| `customer.subscription.updated` | conforme `status` | `active`/`trialing` → sim |
| `invoice.payment_failed` | `inadimplente` | **3 dias** de graça, depois não |
| `customer.subscription.deleted` | `cancelada` | não; dados ficam **90 dias** |

- **Falhe fechado:** estado desconhecido ou ausente = **sem acesso**. Já é assim
  em `temAcesso`; o que falta é **chamá-la**.
- Os 3 dias vivem em `assinantes.GRACA_DIAS`, num lugar só. Não espalhe `if`.
- **`hoje` é sempre parâmetro, nunca consulta ao relógio** (ADR-0014).

### 5.6 Resolução de tenant por subdomínio `[P0]`

Decidido pelo dono do produto (ADR-0041 §7.3): `alice.yfinnance.app` → tenant.

- O `Host` já é validado contra `YF_HOSTS` (camada 3 de `modo.mjs`). **Não
  afrouxe essa validação para aceitar curinga sem pensar** — declare a forma.
- A autorização **não vem do nome**: vem do token, que é de um assinante só
  (§1.3a). Apontar o `Host` para o domínio de outro cliente tem de dar **401**.
- **Escreva o teste antes**: dois assinantes, dois `Host`, um token — e o token
  só abre um dos dois.
- ⚠️ O mapa `Host → tenant` sai do **registro**, e um `Host` sem assinante é
  **erro**, nunca "usa o default".

### 5.7 Chaves e configuração `[P1]`

`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`, validadas **na
subida** como `configHospedado` já faz: ausente = erro que impede iniciar.
`.env.example` ganha as chaves com **placeholder**. Teste que o app **recusa
subir** em modo hospedado sem elas.

### 5.8 A nova saída de rede `[P1]`

`api.stripe.com` entra na lista fechada. Declare, teste, registre em ADR. Nos
testes, **duble a fronteira**.

---

## 6. FASE D — integridade, dados e operação

Fica para `PROMPT-SAAS-FASE-D.md`. O que já está pronto e o que falta:

1. ✅ **A assinatura não polui o ledger** — regra 11 do README, com portão que
   deriva a lista do próprio banco.
2. **Dinheiro do Stripe.** Unidade menor inteira casa com centavos, mas
   `paraCentavos` continua recusando `number`. Moeda **explícita**.
3. ✅ **Ciclo de vida** — `excluirAssinante` recusa antes dos 90 dias; `forcar` é
   a exclusão a pedido do titular. **Falta a exportação ligada a esse caminho.**
4. **Backup e restauração por assinante** — os diretórios existem e são isolados
   (`tests/isolamento.test.mjs`), mas **não há rotina por assinante**.
5. ⛔ **Migração com N clientes dentro.** `prepararBanco` migra **um** banco.
   Rodar contra **cada** tenant, com resultado auditável, **não existe**.
6. **Interrupção no meio.** ✅ `provisionarAssinante` compensa. Importação e
   webhook, não medidos.
7. **Desempenho com N tenants.** Não medido. O limite de 50.000 linhas é por
   banco (ADR-0028).
8. **Observabilidade sem vazar.** Nunca chave, nunca corpo cru do webhook, nunca
   e-mail em log de nível baixo.

---

## 7. FASE E — verificação executável

Não declare nada pronto por inspeção. Execute e **cole**.

```bash
npm test    # 516 hoje; 515 passam; a 1 falha é a ambiental da §1.1
```

**Não use lista curada de portões.** `npm test` é `node --test`, que descobre os
**29** arquivos de `tests/` sozinho — é a enumeração, e é ela que vale.

Checklist de sabotagem — cada portão novo **visto reprovando** antes de valer:

- [ ] alterar um byte do corpo do webhook → assinatura recusa
- [ ] reenviar o mesmo `event_id` → nenhum efeito dobrado
- [ ] `subscription.updated` antigo depois de `deleted` → não ressuscita
- [ ] `t` de 10 minutos atrás → recusado por replay
- [ ] estado de assinatura desconhecido → **sem acesso**
- [ ] `temAcesso` com `default: true` → a guarda de entitlement reprova
- [ ] acrescentar OUTRA rota à isenção de `Origin` → o teste da exceção reprova
- [ ] `Host` de outro assinante com token válido → **401**
- [ ] `Host` sem assinante → erro, nunca default
- [ ] subir hospedado sem `STRIPE_WEBHOOK_SECRET` → recusa subir

Os da Fase B, que têm de continuar verdes:

- [ ] `validarTenant` saneando em vez de recusar → `tenant.test.mjs` cai em 2
- [ ] `caminhosDoTenant` centralizando o banco → `isolamento.test.mjs` cai em 4
- [ ] `verificarAccess` ignorando o vínculo → `sessao-tenant.test.mjs` cai em 4
- [ ] afrouxar `registrar_` → `provisionar.test.mjs` cai em 1
- [ ] `rotas.mjs` passando `verificarAccess` cru → `allowlist-tenant` cai em 3

---

## 8. Definition of Done

### 8.1 Do trabalho

1. `npm test` verde, **exceto** a falha ambiental da §1.1, explicada.
2. `dependencies` e `devDependencies` seguem `{}`.
3. Todo portão novo **visto reprovando** antes de valer.
4. Todo número deste documento reconfirmado, ou corrigido com o comando ao lado.
5. ADRs escritos **quando o código existir**: **0042** (Stripe: webhook,
   entitlement, resolução por subdomínio, nova saída de rede) e **0043** (o que
   mudou no modelo de ameaça ao virar SaaS pago). O **0041**, com o **§7**, já
   está em `docs/decisoes.md`.
6. Nenhum segredo versionado.
7. ✅ A 11ª regra do README já existe. **Se a Fase C acrescentar uma 12ª, o
   título da seção tem de mudar junto** — ele diz o número.

### 8.2 O que reportar ao fim

- comando executado, na íntegra, e saída **medida** — não parafraseada;
- toda falha explicada;
- **o que NÃO foi verificado, nomeado.** Ausência de teste é ausência de teste,
  não presença de defeito nem de correção;
- backlog do que sobrou, priorizado;
- **armadilhas novas**, numeradas a partir da 13, no formato da §3.1.

### 8.3 Promoção para LIVE — passo humano, fora deste prompt

Não execute. Deixe o checklist pronto:

- [ ] tudo acima verde em test mode
- [ ] chaves live em ambiente, nunca versionadas
- [ ] endpoint de webhook live registrado, com **secret próprio**
- [ ] DNS curinga e certificado curinga para o subdomínio por assinante
- [ ] uma assinatura real de ponta a ponta, com **cartão do próprio dono**, cancelada em seguida
- [ ] restauração de backup testada **depois** de haver cliente real
- [ ] plano de rollback escrito: como desligar a venda sem derrubar quem já pagou

---

## 9. O que NÃO fazer

- Não instale nada, nem o SDK do Stripe.
- Não apague `node_modules` (foi negado duas vezes; não insista).
- Não escreva na conta Stripe **live**.
- Não afrouxe `Sec-Fetch-Site`/`Origin` para todas as rotas por causa do webhook
  — a exceção é de **uma** rota, e quem recusa hoje é **só** o `Origin`.
- Não confie no redirect do checkout como prova de pagamento.
- **Não afrouxe `registrar_`.** A §B.4 do prompt anterior pedia isso, e a
  medição mostrou que seria uma regressão (§1.3b).
- **Não normalize identificador de tenant.** Recuse (armadilha 9).
- Não reimplemente o descarte de evento fora de ordem: `definirEstado` já o faz.
- Não converta o app para `async` "de passagem": são 413 chamadas síncronas.
- Não invente número de negócio. Graça (3), retenção (90) e roteamento
  (subdomínio) estão decididos; o resto, **pergunte**.
- Não amanse portão para fechar tarefa — e se achar que o portão está errado,
  **meça antes** (armadilha 8).

---

## 10. ⛔ ÚLTIMA TAREFA — gere o próximo prompt

**Antes de encerrar, escreva `PROMPT-SAAS-FASE-D.md` na raiz do repositório**,
seguindo a estrutura deste documento. Isto não é opcional e não é enfeite: é o
que permite a próxima sessão começar sem redescobrir o terreno.

Ele tem de:

1. **abrir com o estado medido**, não com o pretendido: saída de `npm test`,
   `git log --oneline master..HEAD`, e o que mudou desde este documento;
2. **carregar as regras invioláveis** (§2), o método (§3) e o "o que não fazer"
   (§9) **na íntegra** — o próximo prompt é auto-contido, e um documento que
   depende deste para ser seguro não é auto-contido;
3. **atualizar a lista de armadilhas** da §3.1, numerando as novas a partir da
   13, cada uma com o que a revelou;
4. **trazer os números NOVOS com o comando ao lado.** Todo número que você
   afirmar tem de vir de um comando que a próxima sessão possa repetir. Número
   herdado sem comando é boato;
5. **nomear o que ficou por fazer**, com prioridade, e **o que não foi
   verificado** — separando as duas coisas;
6. **repetir esta §10**, apontando para o documento seguinte
   (`PROMPT-SAAS-FASE-E.md`, e assim por diante). A cadeia não pode se
   interromper por esquecimento.

⚠️ **Escreva o prompt seguinte contra o que você MEDIU, não contra o que este
documento previu.** Se a Fase C mostrou que uma premissa daqui estava errada, o
próximo documento diz isso com o comando que a derrubou — é assim que a §1.3
deste existe, e é a parte mais valiosa dele.
