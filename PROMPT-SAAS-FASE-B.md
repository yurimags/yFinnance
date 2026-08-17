# PROMPT — yFinnance SaaS, Fase B: isolamento entre assinantes

> Execute este documento inteiro, na ordem. Ele é auto-contido: não presuma nada
> que não esteja aqui ou no repositório. Tudo que ele afirma como número foi
> **medido em 16/08/2026**, com o comando ao lado — refaça-os antes de confiar.
>
> Continuação de `PROMPT-SAAS-STRIPE.md`, cuja Fase A foi executada. O que mudou
> desde então está na §1.

---

## 0. Onde o trabalho parou

O yFinnance (`C:\financas`) é um controle financeiro pessoal, Node >= 22, ESM,
`node:sqlite` + stdlib, **zero dependência NPM**. Ele ganhou modo hospedado
(ADR-0040) e vai ganhar assinatura paga via Stripe.

A execução anterior fez a **Fase A** (portões que faltavam) e o **Portão Zero**
(a decisão de arquitetura). Não escreveu uma linha de Stripe, de propósito.

**Branch:** `saas/stripe-assinaturas`, 4 commits à frente de `master`.

```bash
git log --oneline master..HEAD
# 5788000 docs(adr): ADR-0041 — isolamento entre assinantes e o portao zero
# f249334 test(regras): a regra 2 nao tinha portao — so parecia ter (§A.4)
# fcac091 fix(auth): quatro rotas de autenticacao estavam mortas (§A.2)
# ed6d8c6 feat(seguranca): a allowlist de autenticacao ganha portao (§A.1)
```

---

## 1. O que a Fase A mediu, e o que ela mudou

### 1.1 Baseline atual

```bash
npm test
# ℹ tests 466 · ℹ pass 465 · ℹ fail 1
```

A **única** falha é ambiental: `tests/local.test.mjs:339`, o portão que exige
ausência de `node_modules`. Medido: 6 entradas (`sharp`, `@emnapi`, `@img`,
`detect-libc`, `semver`, `tslib`), **zero referências** a `sharp` em `src/`,
`tests/`, `api/`, `servidor*.mjs` ou `package.json`.

⚠️ **O dono autorizou apagar e o `rm -rf` foi NEGADO na camada de permissão.**
Não insista. Reporte a falha e siga — ela não é sua.

`dependencies: {}` e `devDependencies: {}`. Continua sendo Definition of Done.

### 1.2 Três defeitos corrigidos — leia, porque a Fase B repete a forma

**(a) Quatro rotas de autenticação estavam mortas.** `identificar()` zerava o
dono para todo `/api/auth/*`, e os manipuladores derivam o dono desse campo:

```
GET  /api/auth/eu      -> 200 { "usuario": null, "modo": "local" }   ← com Bearer VÁLIDO
POST /api/auth/senha   -> 401                                        ← sempre
POST /api/auth/revogar -> 401                                        ← sempre
```

Ninguém nunca conseguiu trocar a senha nem derrubar uma sessão roubada. Os 19
testes de `tests/auth.test.mjs` não podiam ver: chamam `trocarSenha(db, …)`
direto, e a função sempre esteve certa — **faltava alguém passar o dono**.

**(b) A regra 2 tinha teste e não tinha portão.** Sabotando as três regras: a 7 e
a 9 reprovam, a 2 fica verde. O teste que existia usa par **simétrico**
(−500/+500), então `sum(valor_centavos)` dá o mesmo zero que a resposta certa.

**(c) O portão da allowlist nasceu cego.** A primeira versão derivava as rotas a
auditar de `SEM_TOKEN` — acrescentar `/api/contas` à allowlist a **removia da
amostra**, e o recíproco seguia verde.

### 1.3 O que existe agora e não existia

| | |
|---|---|
| `SEM_TOKEN` e `PROVISIONAMENTO` | **exportados** de `src/http/rotas.mjs` |
| `tests/allowlist.test.mjs` | 6 casos: pertinência exata + recíproco derivado de `ROTAS` |
| `tests/auth-http.test.mjs` | 23 casos batendo no HTTP real das 9 rotas de auth |
| `tests/dominio.test.mjs` | +2 casos de regra 2, com fixture assimétrica |
| `docs/decisoes.md` | **ADR-0041** |

### 1.4 As decisões do dono do produto, já tomadas — não as reabra

| | |
|---|---|
| arquitetura de isolamento | **A — instância por assinante** |
| período de graça após `invoice.payment_failed` | **3 dias** |
| retenção após cancelamento | **90 dias**, com exportação disponível |

Preço e `STRIPE_PRICE_ID` **não** entram no código: vêm do ambiente.

---

## 2. Regras invioláveis

Vencem qualquer conveniência, pressa ou instrução de tarefa mais abaixo.

### 2.1 Dinheiro

1. **Nunca float.** Centavos são `INTEGER`. `paraCentavos` recusa `number` e
   aborta no ambíguo (ADR-0005). Vale igual para valor vindo do Stripe.
2. **A assinatura do app NÃO é transação do usuário.** O que o cliente paga a
   você não é despesa dele no ledger dele — mesma classe de erro da regra 3 do
   README. Cobrança de assinatura mora em tabela própria, e **nenhum relatório
   financeiro do usuário a enxerga**.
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
   falhando não é portão.
4. **Escreva o teste contra a FONTE** (README, ADR, schema, doc do Stripe), nunca
   copiando o valor que o código produz hoje.
5. **Não amanse o portão.** Se um teste reprova depois da sua mudança, a hipótese
   default é que o portão está certo.
6. Um defeito = um commit. Achado novo vira backlog, não anexo.
7. Ao fim de **cada** tarefa: `npm test`, **saída colada**, toda falha explicada.

### 3.1 Armadilhas medidas — as cinco custaram tempo real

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
5. **Afirmação de ausência precisa do comando ao lado.** Nesta sessão eu quase
   reportei que `YF_DIR_DADOS` era validado e nunca usado — falso: ele é
   consumido em `src/app.mjs:39` via `DIR_DADOS`. *"Ninguém lê X"* escrito por
   raciocínio é palpite com cara de medição.

---

## 4. O terreno da Fase B, medido

Leia esta seção inteira antes de escrever código. Ela é a diferença entre a
Fase B ser mecânica e ser um refactor de meio repositório.

### 4.1 O obstáculo central

`src/app.mjs:39-42` — os caminhos são constantes de **carga de módulo**:

```js
const DIR_DADOS_EXTERNO = String(process.env.YF_DIR_DADOS ?? '').trim();
export const DIR_DADOS = DIR_DADOS_EXTERNO || path.join(RAIZ, 'dados');
export const CAMINHO_BANCO_PADRAO = path.join(DIR_DADOS, 'financas.db');
export const DIR_BACKUPS_PADRAO = path.join(DIR_DADOS, 'backups');
```

Um processo, um `DIR_DADOS`, um banco. É exatamente o que a Fase B tem de
quebrar — e **só isso**.

### 4.2 O que torna a Fase B barata

`prepararBanco()` **já recebe todos os caminhos por parâmetro**
(`src/app.mjs:72-80`): `caminhoBanco`, `dirBackups`, `dirMigrations`,
`dirImportar`, `dirAnexos`, `comBackupAutomatico`, `silencioso`. As constantes
acima são apenas os *defaults*.

Ou seja: **o domínio inteiro já é agnóstico de onde o banco vive.** Os testes
provam isso 23 vezes — todos passam `caminhoBanco: ':memory:'` e um diretório
temporário. Nada em `src/dominio/` precisa mudar.

⚠️ **Não converta nada para `async`.** São **413 chamadas síncronas ao banco** em
17 arquivos, **142 funções** de domínio e **33 blocos** `transacao(db, fn)` com
SAVEPOINT (ADR-0040). Ninguém pediu isso, e `node:sqlite` é síncrono por
natureza.

### 4.3 Onde o banco é amarrado ao servidor

`criarServidor(preparado)` devolve `{ servidor, ctx }`, e o roteador lê
`ctx.db` (`src/http/rotas.mjs`). **Um `ctx`, um `db`.** É aqui que a resolução
por tenant entra.

### 4.4 A barreira que segura tudo hoje

`registrar_` aceita **uma** conta e recusa a segunda. Isso é **proposital**, e é
a única coisa que hoje impede o vazamento descrito no ADR-0041.

```bash
grep -rn "usuario_id" src/migrations/*.sql | grep -v "012-autenticacao"
# esperado: vazio — só a tabela de autenticação conhece usuário
```

### 4.5 O modo, e como ele falha

`src/core/modo.mjs` decide local vs hospedado **num lugar só** e **falha
fechado**: qualquer coisa que não seja `YF_MODO=hospedado` exato é lida como
LOCAL. `configHospedado()` **lança** em vez de assumir default, e valida
`YF_HOSTS`, `YF_DIR_DADOS`, `YF_SEGREDO_PROVISIONAMENTO` (mínimo 32 caracteres)
e `PORT`. **Copie esse padrão** para a resolução de tenant.

⚠️ `YF_DIR_DADOS` é lido na **carga do módulo**, antes de `carregarEnv()` — tem
de ser variável de ambiente de verdade, nunca linha do `.env`.

---

## 5. FASE B — isolamento entre assinantes

Executa a decisão do ADR-0041: **instância por assinante**.

### B.1 — Fronteira de tenant, explícita `[P0]`

- Um assinante = um diretório = um arquivo SQLite = um conjunto de backups.
  Nada compartilhado: nem cache, nem diretório temporário, nem `importar/`,
  nem `anexos/`.
- A resolução do diretório do tenant acontece em **um lugar só** — o mesmo
  padrão de `modo.mjs`.
- ⛔ **Falhe fechado.** Tenant não resolvido, ou resolvido para vazio, é **erro**,
  nunca "usa o default". Um default aqui **serve o banco de outra pessoa**.
- O identificador de tenant **nunca** vem do corpo, da query ou de header
  controlável pelo cliente sem verificação. Ele deriva da **sessão autenticada**.

### B.2 — Portão anti-vazamento `[P0]` — escreva ANTES de B.4

Com **dois tenants reais** criados no temporário, prove:

- [ ] dado de A não aparece em **nenhuma** consulta de B;
- [ ] backup de A não contém linha de B;
- [ ] exclusão de A não toca A' nem B;
- [ ] o caminho de tenant recusa traversal (`../`), separador (`/`, `\`), string
      vazia, `.`, `..`, nome absoluto e nome com caractere de controle;
- [ ] dois tenants com nomes que colidem em maiúsculas/minúsculas **não**
      compartilham diretório (Windows e macOS são case-insensitive; Linux não).

⚠️ Use o mesmo rigor do ADR-0009: o app resolve estático por **mapa explícito**,
não por caminho a partir da URL. Tenant não é exceção.

⚠️ **Fixture assimétrica** (armadilha 2): dê a A e B saldos e quantidades
**diferentes**, senão "vazou tudo" e "não vazou nada" produzem o mesmo total.

### B.3 — Registro de assinante `[P0]`

Tabela de controle **fora** do banco financeiro do cliente: quem é, qual tenant,
estado da assinatura, `stripe_customer_id`, `stripe_subscription_id`.

⛔ **O banco financeiro do cliente não conhece o Stripe** (regra 2.1.2).

### B.4 — O cadastro deixa de ser "um dono só" `[P0]`

⛔ **Só depois de B.2 estar verde.** Nesta ordem, sem exceção.

O `X-Provisionamento` / `YF_SEGREDO_PROVISIONAMENTO` (ADR-0040) muda de papel:
quem autoriza criar conta passa a ser **a assinatura paga**, não um segredo
compartilhado. Registre em ADR; **não deixe os dois caminhos abertos em
silêncio**.

### B.5 — O recíproco da allowlist, agora com tenant `[P1]`

`tests/allowlist.test.mjs` prova hoje que toda rota fora da allowlist exige
credencial — **medido com zero usuários cadastrados**, onde o token de
inicialização guarda tudo. Estenda-o para o estado que importa: **com tenants
cadastrados**, toda rota de dados exige sessão **e** resolve para o tenant certo.

---

## 6. FASE C — Stripe

Só comece com a Fase B verde.

### 6.1 O que o app NUNCA toca

Cartão, CVV, número, validade. **Use Stripe Checkout e Billing Portal
hospedados.** Nenhum dado de cartão entra no seu domínio, log ou banco.

### 6.2 Sem SDK — verificação de webhook na mão

Com `node:crypto`:

1. Leia `Stripe-Signature`, no formato `t=<timestamp>,v1=<assinatura>` (pode
   trazer vários `v1`; aceite se **qualquer um** casar).
2. Payload assinado: `` `${t}.${corpoCru}` ``.
3. `HMAC-SHA256` com o **webhook signing secret**, em hex.
4. Compare em **tempo constante**. O projeto já tem `tokensIguais`, testado
   contra tipo e comprimento — **reuse, não reescreva**.
5. **Rejeite se `|agora - t| > 300s`.**

⛔ **O corpo tem de ser o RAW, byte a byte, antes de qualquer `JSON.parse`.**
Reserializar muda espaços e ordem, e a assinatura deixa de casar. `lerCorpo()`
em `src/http/rotas.mjs:325` faz `JSON.parse` e **descarta** o buffer — a rota do
webhook precisa do buffer cru.

**Limite de corpo próprio:** `LIMITE_CORPO` (`src/http/rotas.mjs:127`) é 32 MB
(dimensionado para OFX de anos inteiros). Um webhook cabe em dezenas de KB; 32 MB numa rota pública é
superfície de graça.

### 6.3 ⛔ Duas camadas vão RECUSAR o Stripe, em silêncio

O webhook é `POST` de servidor: **não tem `Origin`** e **não tem
`Sec-Fetch-Site`**. E `avaliar()` (`src/http/seguranca.mjs:137`) trata os dois —
`tests/seguranca.test.mjs` já prova que mutação sem `Origin` vira **403**.

Além disso, a rota é pública para o Stripe, então ela entra em `SEM_TOKEN` — que
agora é **governado por portão** (`tests/allowlist.test.mjs`). **Esse teste vai
reprovar, e a reprovação é o portão funcionando.** Atualize
`PUBLICAS_PRETENDIDAS` **junto com o ADR**, nunca antes dele.

Faça a exceção **explícita, estreita e testada**: a rota do webhook é a **única**
que dispensa `Origin`/`Sec-Fetch-*`, e o que a protege no lugar é a assinatura
HMAC. Teste os dois lados — que o webhook assinado passa, e que **nenhuma outra
rota** ganhou a mesma isenção.

### 6.4 Idempotência — o Stripe reenvia

- Tabela `stripe_eventos` com `event_id` como **chave primária**. Evento já
  processado: responda `200` e **não reprocesse**. A PK é a garantia, não um
  `SELECT` antes do `INSERT` — este perde a corrida.
- Evento e efeito **na mesma transação** (`transacao(db, fn)`).
- **Fora de ordem é o caso normal**: guarde o `created` e ignore o mais velho que
  o estado atual. Um `subscription.updated` antigo depois de um `deleted` não
  pode ressuscitar a assinatura.
- Responda **rápido**; trabalho pesado não vai dentro do handler.

### 6.5 Entitlement

**O direito de acesso deriva do estado do Stripe guardado por você. Nunca do
cliente, nunca de um parâmetro, nunca de "o checkout redirecionou com sucesso".**
Redirect é dica de UX; a verdade é o webhook.

| Evento | Estado | Acesso |
|---|---|---|
| `checkout.session.completed` | `ativa` (após confirmar a subscription) | sim |
| `customer.subscription.updated` | conforme `status` | `active`/`trialing` → sim |
| `invoice.payment_failed` | `inadimplente` | **3 dias** de graça, depois não |
| `customer.subscription.deleted` | `cancelada` | não; dados ficam **90 dias** |

- **Falhe fechado:** estado desconhecido ou ausente = **sem acesso**.
- Os 3 dias vivem em **um lugar só**, com teste. Não espalhe `if` de data.
- **`hoje` é sempre parâmetro, nunca consulta ao relógio** (ADR-0014). Sem isso o
  teste de expiração é refém do calendário da máquina.

### 6.6 Chaves e configuração

`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID`, validadas **na
subida** como `configHospedado` já faz: ausente = erro que impede iniciar.
`.env.example` ganha as chaves com **placeholder**. Teste que o app **recusa
subir** em modo hospedado sem elas.

### 6.7 A nova saída de rede

`api.stripe.com` entra na lista fechada. Declare, teste, registre em ADR. Nos
testes, **duble a fronteira**.

---

## 7. FASE D — integridade, dados e operação

1. **A assinatura não polui o ledger.** Teste explícito: registrar cobrança de
   assinatura **não altera nenhum total do usuário** — despesa, receita, fluxo de
   caixa e orçamento, nos dois regimes (competência e caixa).
2. **Dinheiro do Stripe.** Unidade menor inteira casa com centavos, mas
   `paraCentavos` continua recusando `number`. Moeda **explícita**, nunca
   assumida.
3. **Ciclo de vida.** Cancelar **não apaga**: 90 dias de retenção, com exportação
   (o app já tem exportação JSON — `tests/backup.test.mjs:236`, reuse).
   Exclusão a pedido apaga de verdade, e o teste conta órfãos.
   ⚠️ `ON DELETE SET NULL` faz limpeza vazar em silêncio: **apague dependentes
   antes do dono**.
4. **Backup e restauração por assinante**, com restauração testada de verdade —
   apagar e voltar (`tests/backup.test.mjs:75`). Rotação não toca
   `pre-migracao-*` (ADR-0008).
5. **Migração com clientes dentro.** Roda contra **cada** tenant, com resultado
   auditável (quantos migraram, quantos falharam, quais). Uma falha **não pode**
   deixar o conjunto pela metade em silêncio. Checksum normaliza CRLF (ADR-0007).
6. **Interrupção no meio.** Mate a operação de propósito e verifique o estado:
   importação de OFX/CSV/PDF, webhook, provisionamento. **Uma importação pela
   metade que parece completa é pior que um erro visível.**
7. **Desempenho.** O limite atual é medido em 50.000 linhas com folga (ADR-0028).
   Meça de novo com N tenants, com semente fixa — reprodutível ou não é medição.
8. **Observabilidade sem vazar.** Nunca chave, nunca corpo cru do webhook, nunca
   e-mail em log de nível baixo.

---

## 8. FASE E — verificação executável

Não declare nada pronto por inspeção. Execute e **cole**.

```bash
npm test    # 466 hoje; 465 passam; a 1 falha é a ambiental da §1.1
```

**Não use lista curada de portões.** `npm test` é `node --test`, que descobre os
**23** arquivos de `tests/` sozinho — é a enumeração, e é ela que vale.

Checklist de sabotagem — cada portão novo **visto reprovando** antes de valer:

- [ ] acrescentar rota à allowlist → `tests/allowlist.test.mjs` reprova **em dois casos**
- [ ] reintroduzir o `return { usuario: null }` de `/api/auth/*` → 4 casos reprovam
- [ ] `resultado` passa a somar tudo → os 2 casos novos de regra 2 reprovam
- [ ] consulta de um tenant → **zero** linhas do outro
- [ ] tenant vazio / não resolvido → **erro**, nunca default
- [ ] `../` no identificador de tenant → recusado
- [ ] alterar um byte do corpo do webhook → assinatura recusa
- [ ] reenviar o mesmo `event_id` → nenhum efeito dobrado
- [ ] `subscription.updated` antigo depois de `deleted` → não ressuscita
- [ ] `t` de 10 minutos atrás → recusado por replay
- [ ] estado de assinatura desconhecido → **sem acesso**
- [ ] subir hospedado sem `STRIPE_WEBHOOK_SECRET` → recusa subir

---

## 9. Definition of Done

### 9.1 Do trabalho

1. `npm test` verde, **exceto** a falha ambiental da §1.1, explicada.
2. `dependencies` e `devDependencies` seguem `{}`.
3. Todo portão novo **visto reprovando** antes de valer.
4. Todo número deste documento reconfirmado, ou corrigido com o comando ao lado.
5. ADRs escritos **quando o código existir**: **0042** (Stripe: webhook,
   entitlement, nova saída de rede) e **0043** (o que mudou no modelo de ameaça
   ao virar SaaS pago). O **0041** já está em `docs/decisoes.md`.
6. Nenhum segredo versionado.
7. `README.md`: as 10 regras financeiras ganham a **11ª** — *a assinatura do app
   não é transação do usuário*.

### 9.2 O que reportar ao fim

- comando executado, na íntegra, e saída **medida** — não parafraseada;
- toda falha explicada;
- **o que NÃO foi verificado, nomeado.** Ausência de teste é ausência de teste,
  não presença de defeito nem de correção;
- backlog do que sobrou, priorizado;
- **armadilhas novas**, numeradas a partir da 6, no formato da §3.1.

### 9.3 Promoção para LIVE — passo humano, fora deste prompt

Não execute. Deixe o checklist pronto:

- [ ] tudo acima verde em test mode
- [ ] chaves live em ambiente, nunca versionadas
- [ ] endpoint de webhook live registrado, com **secret próprio**
- [ ] uma assinatura real de ponta a ponta, com **cartão do próprio dono**, cancelada em seguida
- [ ] restauração de backup testada **depois** de haver cliente real
- [ ] plano de rollback escrito: como desligar a venda sem derrubar quem já pagou

---

## 10. O que NÃO fazer

- Não instale nada, nem o SDK do Stripe.
- Não apague `node_modules` (foi negado; não insista).
- Não escreva na conta Stripe **live**.
- Não afrouxe `Sec-Fetch-Site`/`Origin` para todas as rotas por causa do webhook.
- Não confie no redirect do checkout como prova de pagamento.
- **Não abra o cadastro de segundo usuário antes do portão anti-vazamento (§B.2).**
- Não converta o app para `async` "de passagem": são 413 chamadas síncronas.
- Não invente número de negócio. Graça (3 dias) e retenção (90 dias) estão
  decididos; o resto, **pergunte**.
- Não amanse portão para fechar tarefa.

---

## 11. ⛔ ÚLTIMA TAREFA — gere o próximo prompt

**Antes de encerrar, escreva `PROMPT-SAAS-FASE-C.md` na raiz do repositório**,
seguindo a estrutura deste documento. Isto não é opcional e não é enfeite: é o
que permite a próxima sessão começar sem redescobrir o terreno.

Ele tem de:

1. **abrir com o estado medido**, não com o pretendido: saída de `npm test`,
   `git log --oneline master..HEAD`, e o que mudou desde este documento;
2. **carregar as regras invioláveis** (§2), o método (§3) e o "o que não fazer"
   (§10) **na íntegra** — o próximo prompt é auto-contido, e um documento que
   depende deste para ser seguro não é auto-contido;
3. **atualizar a lista de armadilhas** da §3.1, numerando as novas a partir da 6,
   cada uma com o que a revelou;
4. **trazer os números NOVOS com o comando ao lado.** Todo número que você
   afirmar tem de vir de um comando que a próxima sessão possa repetir. Número
   herdado sem comando é boato;
5. **nomear o que ficou por fazer**, com prioridade, e **o que não foi
   verificado** — separando as duas coisas;
6. **repetir esta §11**, apontando para o documento seguinte
   (`PROMPT-SAAS-FASE-D.md`, e assim por diante). A cadeia não pode se
   interromper por esquecimento.

⚠️ **Escreva o prompt seguinte contra o que você MEDIU, não contra o que este
documento previu.** Se a Fase B mostrou que uma premissa daqui estava errada, o
próximo documento diz isso com o comando que a derrubou — é assim que a §1.2
deste existe, e é a parte mais valiosa dele.
