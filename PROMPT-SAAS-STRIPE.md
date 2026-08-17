# PROMPT — yFinnance como SaaS pago: segurança, integridade, dados e arquitetura

> Execute este documento inteiro, na ordem. Ele é auto-contido: não presuma nada
> que não esteja aqui ou no repositório. Tudo que ele afirma como número foi
> **medido** em 16/08/2026 — os comandos estão junto, refaça-os.

---

## 0. O que é este trabalho

O yFinnance (`C:\financas`) é um controle financeiro pessoal **local**, Node >= 22,
ESM, `node:sqlite` + stdlib, **zero dependência NPM**. Ele ganhou um modo
hospedado opt-in (ADR-0040) e agora vai ganhar **assinatura paga via Stripe**,
para hospedar usuários que compraram acesso.

Isso muda o modelo de ameaça pela segunda vez. A primeira mudança (local →
hospedado) está registrada e foi feita com cuidado. Esta é maior: sai de *"um
dono, uma instância"* para *"vários clientes pagantes"*, e o custo de errar
deixa de ser o próprio bolso e passa a ser **o dinheiro de outra pessoa**.

**Conta Stripe conectada:** `acct_1U5DPo2MxD6YAe57` ("yTech"), e o conector desta
sessão está em **`livemode: true`**. Ver §2.7 — isso é uma armadilha ativa.

---

## 1. PORTÃO ZERO — a decisão de arquitetura que bloqueia todo o resto

**Não escreva uma linha de Stripe antes de responder isto.**

### 1.1 O fato medido

`src/migrations/012-autenticacao.sql:33`, escrito pelo próprio autor:

```
-- ⚠️ Os dados ainda são de UM dono: nenhuma tabela de domínio tem `usuario_id`
-- e nenhuma consulta filtra por dono. Enquanto isso for verdade, criar um
-- segundo usuário dá a ele acesso aos MESMOS dados. É por isso que o cadastro
-- é bloqueado depois do primeiro (ver `auth.mjs`) — a barreira está no código,
-- e o isolamento por linha é a fase seguinte.
```

Confirme antes de seguir:

```bash
grep -rn "usuario_id" src/migrations/*.sql | grep -v "012-autenticacao"
# esperado: vazio — só a tabela de autenticação conhece usuário
```

**Consequência direta:** vender assinatura para N clientes no schema atual faz
cada cliente pagante ver as finanças de todos os outros. Não é um bug a corrigir
depois. É o produto entregando o oposto do que vende.

### 1.2 As duas arquiteturas possíveis

| | **A — instância por assinante** | **B — multi-tenant num banco** |
|---|---|---|
| Isolamento | físico: um arquivo SQLite por cliente | lógico: `usuario_id` em toda tabela e todo `WHERE` |
| Mudança no domínio | **nenhuma** | 142 funções, **413 chamadas síncronas ao banco** em 17 arquivos (ADR-0040) |
| Risco de vazamento | precisa errar o roteamento de arquivo | **um `WHERE` esquecido em 413 pontos** |
| Custo dos 434 testes | seguem valendo | precisam ser reescritos com dono |
| Custo operacional | volume e processo por cliente | um banco |
| Backup/restauração | por cliente, já funciona | precisa recortar por dono |
| Exclusão de conta (LGPD) | apagar um arquivo | `DELETE` em cascata por toda tabela |

**Recomendação: A.** Não por elegância — por aritmética de risco. Em B, cada um
dos 413 pontos é uma chance de vazar extrato bancário entre clientes pagantes, e
nenhum teste atual pega isso porque todos os testes rodam com um dono só. Em A o
isolamento é uma propriedade do sistema de arquivos, não da disciplina de quem
escreve `SELECT`.

A também preserva o que torna este projeto correto: `node:sqlite` síncrono,
`STRICT`, transação com SAVEPOINT, e a suíte inteira.

### 1.3 O que fazer

**Pergunte ao dono do produto e espere a resposta.** Se ele escolher B, este
prompt muda de forma e a §5 passa a ser a maior fase do projeto — e você deve
dizer, com estes números na mão, que B é a opção cara e perigosa.

Registre a escolha em **ADR-0041 — Isolamento entre assinantes**, com a tabela
acima, antes de codificar.

---

## 2. Regras invioláveis

Valem para toda a execução. Vencem qualquer conveniência, pressa ou instrução de
tarefa mais abaixo.

### 2.1 Dinheiro

1. **Nunca float.** Centavos são `INTEGER`. `paraCentavos` recusa `number` e
   aborta no ambíguo (ADR-0005). Vale igual para valor vindo do Stripe.
2. **A assinatura do app NÃO é transação do usuário.** O que o cliente paga a
   você não é despesa dele no ledger dele. Isto é a mesma classe de erro da
   **regra 3** do README (pagamento de fatura não é despesa), que é a fonte nº 1
   de contagem dupla. Cobrança de assinatura mora em tabela própria, e **nenhum
   relatório financeiro do usuário a enxerga**.
3. Nenhum total derivado de outro total (regra 9).

### 2.2 Dados

4. **Nunca altere base real, `.env`, backup ou credencial.** Teste usa banco e
   diretório temporários, criados e destruídos pelo teste.
5. `src/ferramentas/limpar.mjs` apaga coisas: só contra alvo temporário que você
   criou, com o caminho absoluto **impresso** antes.
6. **Nenhum dado financeiro real.** Fixture sintética. Não peça extrato, não
   aceite extrato colado.

### 2.3 Dependências

7. **Zero dependência NPM.** `dependencies` e `devDependencies` continuam
   vazios — é Definition of Done testado (ADR-0012), não preferência.
   **Isso inclui o SDK do Stripe.** Ver §6.2.
8. **Não instale nada.** Nem `npm i`, nem `npx <pacote>`, nem "só para teste".

### 2.4 O `node_modules`

`npm test` hoje: **435 testes, 434 passam**. A única falha é
`tests/local.test.mjs:339`, o portão que exige ausência de `node_modules`.
Medido: 6 entradas (`sharp`, `@emnapi`, `@img`, `detect-libc`, `semver`,
`tslib`), **zero referências** a `sharp` em `src/`, `tests/`, `api/`,
`servidor*.mjs` ou `package.json`.

**Condição ambiental. Reporte, não conserte, NÃO APAGUE.** Pode estar em uso por
outro projeto. Remoção exige confirmação humana explícita.

### 2.5 Rede

9. A lista de saídas de rede é fechada e é invariante do produto. O Stripe
   **acrescenta uma saída** (`api.stripe.com`). Isso tem de ser declarado,
   testado e registrado em ADR — não pode entrar de contrabando.
10. **Nunca chame Telegram ou Pluggy de verdade.** Duble a fronteira.
11. **Nenhuma varredura externa.**

### 2.6 Publicação

12. **Não publique nem inicie o modo hospedado sem autorização humana
    explícita.** Nem para "testar rapidinho".

### 2.7 ⛔ O conector Stripe desta sessão está em LIVE

`list_available_accounts_or_orgs` devolveu `livemode: true`, conta única.

- **Todo desenvolvimento acontece em test mode / sandbox.** Chave `sk_test_…`,
  webhook secret de test, produto e preço de test.
- **Nenhuma escrita na conta live** — nada de criar produto, preço, cliente ou
  cobrança em live por engano. Uma cobrança de teste em live é dinheiro real de
  alguém.
- A promoção para live é **passo humano, separado, com checklist próprio** (§9.3).

### 2.8 Segredos

13. Nenhuma chave, token ou senha real em arquivo versionado, log, mensagem de
    commit ou resposta. Placeholder sempre.
14. Se encontrar um segredo versionado: **não o imprima**, reporte só o caminho e
    a linha.

---

## 3. Método de trabalho, para toda tarefa

1. **Reproduza antes de corrigir.** Sem comando que mostre o defeito, é
   suspeita, e suspeita vira item de backlog — não vira edição.
2. **Menor mudança possível**, com **teste de regressão no mesmo commit**.
3. **Veja o teste reprovar** contra o código antigo. Teste que nunca foi visto
   falhando não é portão.
4. **Escreva o teste contra a FONTE** (README, ADR, schema, doc do Stripe), nunca
   copiando o valor que o código produz hoje — isso ratifica o defeito.
5. **Não amanse o portão.** Se um teste reprova depois da sua mudança, a hipótese
   default é que o portão está certo.
6. Um defeito = um commit. Achado novo vira item de backlog, não anexo.
7. Ao fim de **cada** tarefa: `npm test`, **saída colada**, toda falha explicada.

---

## 4. FASE A — baseline e os portões que faltam

Antes de qualquer coisa nova, feche os buracos que já existem. **A ordem importa:
a §6 vai acrescentar uma rota pública, e o portão que a governa não existe hoje.**

### A.1 — Portão da allowlist de autenticação `[P0, segurança]`

**Fato medido.** `src/http/rotas.mjs` decide o que dispensa token com:

```js
const SEM_TOKEN = new Set(['/api/saude','/api/auth/estado','/api/auth/registrar',
                           '/api/auth/login','/api/auth/refresh','/api/auth/logout']);
const PROVISIONAMENTO = new Set(['/api/saude','/api/auth/estado','/api/auth/registrar']);
```

Os dois são **privados, não exportados, e nenhum teste afirma quem está dentro**:

```bash
grep -rn "SEM_TOKEN\|PROVISIONAMENTO" tests/ src/ | grep -v "src/http/rotas.mjs" | grep -v YF_SEGREDO
# esperado hoje: vazio
```

O desenho é bom — nega por default, allowlist central. Mas **acrescentar uma
linha ali torna uma rota pública com a suíte inteira verde**. É barreira sem
portão.

**Faça:**
- exporte os dois conjuntos;
- teste que afirma a **pertinência exata** (`deepEqual` do conjunto ordenado), com
  comentário dizendo que mudar esta lista é decisão de segurança e exige ADR;
- teste **recíproco**: para toda rota de `ROTAS` **fora** da allowlist, uma
  requisição sem token responde **401**. Derive a lista de `ROTAS`, não a escreva
  à mão — lista escrita à mão envelhece e passa a ratificar.

**Sabotagem obrigatória:** acrescente uma rota qualquer à allowlist e **veja os
dois testes reprovarem** antes de considerar pronto.

### A.2 — HTTP de verdade nas 7 rotas de autenticação `[P0, segurança]`

**Fato medido.** `tests/auth.test.mjs` tem 19 testes e importa
`src/dominio/auth.mjs` — **zero referências a `/api/`**. O domínio é testado; o
pipeline HTTP não.

Só **2** arquivos de teste fazem requisição HTTP real (`local.test.mjs`,
`seguranca.test.mjs`), e **87 rotas** são declaradas em `src/http/api.mjs`:

```bash
grep -oE "^rota\('[A-Z]+', *'[^']+'" src/http/api.mjs | wc -l    # 87
grep -rhoE "/api/[a-z0-9/:_-]+" tests/*.mjs | sort -u | wc -l    # 27
```

**Faça:** teste de HTTP para `login`, `refresh`, `logout`, `revogar`, `senha`,
`eu`, `sessoes` — cobrindo cookie de refresh (`SameSite=Strict`), status certo,
rotação e detecção de reuso de refresh (RFC 6819 §5.2.2.3, citada na migration
012), freio de tentativas, e mapeamento de erro de domínio para status.

### A.3 — HTTP nas rotas que movem dinheiro `[P1, integridade]`

55 das 87 rotas não têm referência literal em `tests/`. Não trate todas: comece
pelas que mexem em valor.

`POST` e `DELETE /api/faturas/:id/pagamento` · `POST /api/transacoes/lote` ·
`POST /api/importar/confirmar` · `POST /api/reconciliacoes/:id/resolver` ·
`POST /api/assinaturas/provisionar`

Para cada uma: validação de entrada, 400 vs 404 vs 405, erro de domínio virando
status certo, e **o efeito no banco** — não só o código HTTP.

### A.4 — Mutação nas regras 2, 7 e 9 `[P1, integridade]`

Regras já cobertas e **verificadas por mim, não reabra**: a regra 1 tem
`ratear` exaustivo em 12.012 combinações (`money.test.mjs:135`); a regra 3 tem o
teste nomeado do DoD (`cartao.test.mjs:80`); backup, restauração real e WAL estão
cobertos (`backup.test.mjs:75`, `db.test.mjs:42`).

Falta saber se os portões das regras **2** (transferência não é resultado),
**7** (estorno reduz despesa) e **9** (nenhum total derivado) **disparam**.
Sabote cada uma no código e veja o teste reprovar. Se não reprovar, o teste é
decoração — conserte o teste.

### A.5 — Cobertura ausente, baixa prioridade

`src/core/env.mjs` (39 linhas) e `src/core/log.mjs` (32) não são importados por
nenhum teste. `env.mjs` passa a importar mais depois da §6 (chaves do Stripe).

---

## 5. FASE B — isolamento entre assinantes

Executa a decisão da §1. **Descrito para a opção A (instância por assinante).**
Se a escolha foi B, pare e reescreva esta fase com o dono do produto.

### B.1 — Fronteira de tenant, explícita

- Um assinante = um diretório de dados = um arquivo SQLite = um conjunto de
  backups. Nada é compartilhado, nem cache, nem diretório temporário.
- A resolução do diretório do tenant acontece em **um lugar só** — o mesmo
  padrão de `modo.mjs`, que decide local vs hospedado num ponto único e
  **falha fechado**.
- **Falhe fechado:** tenant não resolvido, ou resolvido para vazio, é **erro**,
  nunca "usa o default". Um default aqui serve o banco de outra pessoa.

### B.2 — Portão anti-vazamento

Teste que prova, com dois tenants reais criados no temporário:

- dados de A não aparecem em nenhuma consulta de B;
- backup de A não contém linha de B;
- exclusão de A não toca A' nem B;
- caminho de tenant não aceita traversal (`../`), nem separador, nem string
  vazia. O app já resolve estático por **mapa explícito** e não por caminho
  (ADR-0009) — aplique a mesma disciplina.

### B.3 — Registro de assinante

Tabela de controle **fora** do banco financeiro do cliente: quem é, qual tenant,
qual estado de assinatura, `stripe_customer_id`, `stripe_subscription_id`.
O banco financeiro do cliente **não conhece o Stripe** (regra 2.1.2).

### B.4 — O cadastro deixa de ser "um dono só"

Hoje `registrar_` aceita uma conta e recusa a segunda, e isso é **proposital**:
é a barreira que impede o segundo usuário de ver os dados do primeiro. Ao
remover ou afrouxar essa barreira, **o portão da §B.2 tem de existir e estar
verde primeiro**. Nesta ordem, sem exceção.

O `X-Provisionamento` / `YF_SEGREDO_PROVISIONAMENTO` (ADR-0040) muda de papel:
quem autoriza criar conta passa a ser **a assinatura paga**, não um segredo
compartilhado. Registre em ADR; não deixe os dois caminhos abertos em silêncio.

---

## 6. FASE C — Stripe

### 6.1 O que o app NUNCA toca

Cartão, CVV, número, validade. **Use Stripe Checkout e Billing Portal
hospedados.** Nenhum dado de cartão entra no seu domínio, no seu log ou no seu
banco. Isso mantém o escopo de PCI mínimo e é inegociável.

### 6.2 Sem SDK — verificação de webhook na mão

A regra 2.3.7 (zero dependência NPM) vale aqui. Sem o pacote `stripe`, a
verificação de assinatura é sua, com `node:crypto`:

1. Leia o header `Stripe-Signature`, no formato `t=<timestamp>,v1=<assinatura>`
   (pode trazer vários `v1`; aceite se **qualquer um** casar).
2. Monte o payload assinado: `` `${t}.${corpoCru}` ``.
3. `HMAC-SHA256` com o **webhook signing secret**, em hex.
4. Compare em **tempo constante**. O projeto já tem `tokensIguais`, testado como
   resistente a tipo e comprimento — reuse, não reescreva.
5. **Rejeite se `|agora - t| > 300s`** (tolerância de replay).

⛔ **O corpo tem de ser o RAW, byte a byte, antes de qualquer `JSON.parse`.**
Reserializar o JSON muda espaços e ordem, e a assinatura deixa de casar. Este é o
erro nº 1 de integração de webhook. O roteador em `src/http/rotas.mjs` monta o
corpo antes de chamar o manipulador — a rota do webhook precisa do buffer cru.

**Dê a ela um limite de corpo próprio.** `LIMITE_CORPO` é 32 MB (dimensionado
para OFX de anos inteiros); um webhook cabe em dezenas de KB, e 32 MB numa rota
pública é superfície de graça.

### 6.3 ⛔ Duas camadas de segurança vão RECUSAR o Stripe, em silêncio

O webhook é um `POST` de servidor. Ele **não tem** `Origin` e **não tem**
`Sec-Fetch-Site` — headers que só o navegador emite. E o app trata os dois:

- ADR-0010 usa `Sec-Fetch-Site` como quinta camada. `tests/seguranca.test.mjs`
  já prova que `cross-site` vira **403**.
- A rota é pública para o Stripe, então ela entra em `SEM_TOKEN` — **a
  allowlist da §A.1**, e é exatamente por isso que aquele portão vem primeiro.

**Faça a exceção explícita, estreita e testada**, nunca afrouxando a regra geral:
a rota do webhook é a **única** que dispensa `Origin`/`Sec-Fetch-*`, e o que a
protege no lugar é a assinatura HMAC. Teste os dois lados: que o webhook
assinado passa, e que **nenhuma outra rota** ganhou a mesma isenção.

### 6.4 Idempotência — o Stripe reenvia

O Stripe **repete** entrega até receber `2xx`, e pode entregar fora de ordem.

- Tabela `stripe_eventos` com `event_id` como **chave primária**. Evento já
  processado: responda `200` e **não reprocesse**. A PK é a garantia, não um
  `SELECT` antes do `INSERT` — este último perde a corrida.
- Processe evento e efeito **na mesma transação** (`transacao(db, fn)`, com o
  SAVEPOINT que o projeto já usa). Gravar o efeito e falhar ao marcar o evento
  faz dobrar no retry.
- **Fora de ordem é o caso normal**, não a exceção: guarde o `created` do evento
  e ignore o que for mais velho que o estado atual. Um `subscription.updated`
  antigo chegando depois de um `deleted` não pode ressuscitar a assinatura.
- Responda **rápido**. Trabalho pesado não vai dentro do handler do webhook.

### 6.5 Entitlement — a regra de quem pode usar

**O direito de acesso deriva do estado do Stripe guardado por você. Nunca do
cliente, nunca de um parâmetro, nunca de "o checkout redirecionou com sucesso".**
Redirect é dica de UX; a verdade é o webhook.

Máquina de estados mínima, e o que cada um libera:

| Evento | Estado | Acesso |
|---|---|---|
| `checkout.session.completed` | `ativa` (após confirmar a subscription) | sim |
| `customer.subscription.updated` | conforme `status` | `active`/`trialing` → sim |
| `invoice.payment_failed` | `inadimplente` | período de graça declarado, depois não |
| `customer.subscription.deleted` | `cancelada` | não, e os dados **ficam** (§7.3) |

Regras:
- **Falhe fechado:** estado desconhecido ou ausente = **sem acesso**.
- O período de graça é **número declarado**, em um lugar só, com teste. Não
  espalhe `if` de data pelo código.
- **`hoje` é sempre parâmetro, nunca consulta ao relógio** — ADR-0014, e vale
  igual para vencimento de assinatura. Sem isso o teste de expiração é refém do
  calendário da máquina.

### 6.6 Chaves e configuração

- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID` por ambiente.
- Validadas **na subida**, como `configHospedado` já faz: ausente = erro que
  impede iniciar, nunca default silencioso.
- `.env.example` ganha as chaves com **placeholder**. `.env` não é versionado —
  confira antes de commitar.
- Teste que o app **recusa subir** em modo hospedado sem elas.

### 6.7 A nova saída de rede

`api.stripe.com` entra na lista fechada. Declare-a, teste-a, registre em ADR.
Nos testes, **duble a fronteira** — nenhum teste chama o Stripe de verdade, em
test mode ou não.

---

## 7. FASE D — integridade, dados e operação

### 7.1 A assinatura não polui o ledger

Teste explícito, na mesma família da regra 3: **registrar cobrança de assinatura
não altera nenhum total do usuário** — nem despesa, nem receita, nem fluxo de
caixa, nem orçamento, em nenhum dos dois regimes (competência e caixa).

### 7.2 Dinheiro do Stripe

O Stripe usa unidade menor inteira, o que casa com centavos. Ainda assim:
`paraCentavos` continua recusando `number` (ADR-0005), e valor de cobrança nunca
passa por float em nenhum ponto do caminho. Moeda explícita, sempre — nunca
assumida.

### 7.3 Ciclo de vida do dado do cliente

- **Cancelar assinatura não apaga dado.** Janela de retenção declarada, e o
  cliente consegue **exportar** o que é dele antes de perder acesso. O app já
  tem exportação JSON (`backup.test.mjs:236`) — reuse.
- **Exclusão a pedido** apaga de verdade, e o teste prova que não sobrou linha —
  inclusive nos backups, com a política declarada.
- ⚠️ `ON DELETE SET NULL` faz limpeza vazar em silêncio: apagar o dono não apaga
  o dependente, órfã a linha, e ela some de toda consulta por dono. **Apague
  dependentes antes do dono**, e teste contando órfãos.

### 7.4 Backup e restauração, por assinante

Backup por tenant, e **restauração testada de verdade** — apagar e voltar, como
`backup.test.mjs:75` já faz para o caso local. Rotação não toca
`pre-migracao-*` (ADR-0008); mantenha.

### 7.5 Migração com clientes pagantes dentro

- Toda migration roda contra **cada** tenant, e o resultado é auditável: quantos
  migraram, quantos falharam, quais.
- **Uma falha não pode deixar o conjunto pela metade em silêncio.** Backup
  pré-migração por tenant, e caminho de volta declarado.
- Checksum de migration normaliza CRLF (ADR-0007); não quebre isso.

### 7.6 Interrupção no meio

Mate a operação no meio, de propósito, e verifique o estado: importação de
OFX/CSV/PDF, webhook, provisionamento de tenant. **Uma importação pela metade
que parece completa é pior que um erro visível.**

### 7.7 Desempenho

O limite atual é medido em 50.000 linhas com folga (ADR-0028). Meça de novo com
N tenants, com dado sintético de semente fixa — reprodutível ou não é medição.

### 7.8 Observabilidade sem vazar

Log de evento de assinatura: nunca chave, nunca corpo cru do webhook, nunca
e-mail em log de nível baixo. O log serve para você saber que o webhook chegou e
o que ele mudou, não para reconstituir o cliente.

---

## 8. FASE E — verificação executável

Não declare nada pronto por inspeção. Para cada frente abaixo, **execute e cole**.

```bash
npm test                     # 435 testes hoje; 434 passam; a 1 falha é a §2.4
```

**Não use lista curada de portões.** Enumere o que existe e rode tudo — uma lista
escrita à mão envelhece e deixa portão vermelho fora do radar.

Checklist de sabotagem — cada portão novo tem de ser **visto reprovando** antes
de valer:

- [ ] acrescentar rota à allowlist → §A.1 reprova
- [ ] remover `await` do roteador → o teste do ADR-0026 reprova
- [ ] alterar um byte do corpo do webhook → assinatura recusa
- [ ] reenviar o mesmo `event_id` → nenhum efeito dobrado
- [ ] entregar `subscription.updated` antigo depois de `deleted` → não ressuscita
- [ ] `t` de 10 minutos atrás → recusado por replay
- [ ] consulta de um tenant → zero linhas do outro
- [ ] estado de assinatura desconhecido → **sem acesso**
- [ ] subir hospedado sem `STRIPE_WEBHOOK_SECRET` → recusa subir

---

## 9. Definition of Done

### 9.1 Do trabalho todo

1. `npm test` verde, **exceto** a falha ambiental da §2.4, explicada.
2. Nenhuma dependência NPM acrescentada: `dependencies` e `devDependencies`
   seguem `{}`.
3. Todo portão novo **visto reprovando** antes de valer.
4. Todo número deste documento reconfirmado, ou corrigido com o comando ao lado.
5. ADRs escritos: **0041** (isolamento entre assinantes), **0042** (Stripe:
   webhook, entitlement e a nova saída de rede), **0043** (o que mudou no modelo
   de ameaça ao virar SaaS pago).
6. Nenhum segredo versionado.
7. `README.md` atualizado: as 10 regras financeiras ganham a 11ª — *a assinatura
   do app não é transação do usuário*.

### 9.2 O que reportar ao fim

- comando executado, na íntegra, e saída medida — não parafraseada;
- toda falha explicada;
- **o que NÃO foi verificado, nomeado.** Ausência de teste é ausência de teste,
  não presença de defeito, e não presença de correção;
- backlog do que sobrou, priorizado.

### 9.3 Promoção para LIVE — passo humano, fora deste prompt

Não execute. Deixe pronto o checklist:

- [ ] tudo acima verde em test mode
- [ ] chaves live em ambiente, nunca versionadas
- [ ] endpoint de webhook live registrado, com **secret próprio** (o de test não vale)
- [ ] uma assinatura real de ponta a ponta, com **cartão do próprio dono**, e cancelada em seguida
- [ ] restauração de backup testada **depois** de ter cliente real
- [ ] plano de rollback escrito: como desligar venda sem derrubar quem já pagou

---

## 10. O que NÃO fazer

- Não instale nada, nem o SDK do Stripe.
- Não apague `node_modules`.
- Não escreva na conta Stripe **live**.
- Não afrouxe `Sec-Fetch-Site`/`Origin` para todas as rotas por causa do webhook.
- Não confie no redirect do checkout como prova de pagamento.
- Não abra o cadastro de segundo usuário antes do portão anti-vazamento (§B.2).
- Não converta o app para `async` "de passagem": são 413 chamadas síncronas ao
  banco, e ninguém pediu isso.
- Não invente número de negócio (preço, período de graça, retenção). Se não está
  declarado, **pergunte** — em app que cobra, chute é cobrança errada.
- Não amanse portão para fechar tarefa.
