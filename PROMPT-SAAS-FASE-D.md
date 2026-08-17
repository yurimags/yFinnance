# PROMPT — yFinnance SaaS, Fase D: integridade, dados e operação

> Execute este documento inteiro, na ordem. Ele é auto-contido: não presuma nada
> que não esteja aqui ou no repositório. **Todo número que ele afirma foi medido
> em 17/08/2026, com o comando ao lado — refaça-os antes de confiar.**
>
> Continuação de `PROMPT-SAAS-FASE-C.md`, cuja Fase C foi executada. O que mudou
> está na §1, e a §1.3 traz **seis** coisas que a Fase C mediu e que contradizem
> o que se esperava — inclusive uma sabotagem que **não era defeito**.

---

## 0. Onde o trabalho parou

O yFinnance (`C:\financas`) é um controle financeiro pessoal, Node >= 22, ESM,
`node:sqlite` + stdlib, **zero dependência NPM**. Ganhou modo hospedado
(ADR-0040), isolou assinantes por instância (ADR-0041), e agora cobra: webhook
do Stripe, entitlement e subdomínio por assinante (ADR-0042), com o terceiro
modelo de ameaça registrado (ADR-0043).

A Fase C fez C.1…C.6. **Não escreveu uma linha de backup por assinante, nem de
migração com N clientes dentro, de propósito.**

**Branch:** `saas/stripe-assinaturas`.

```bash
git log --oneline master..HEAD | head -8
```

```
32da618 docs(adr): ADR-0043 — o TERCEIRO modelo de ameaca, e o que ele invalida
98246bc feat(config): as tres chaves do Stripe sao OBRIGATORIAS no modo hospedado (C.6)
5b7ab3d feat(saas): subdominio por assinante, e o entitlement com CHAMADOR (C.4+C.5)
7dc7d2b feat(webhook): a rota publica que escreve no banco, com QUATRO excecoes (C.3)
a640601 feat(cobranca): o evento do Stripe vira estado — UMA VEZ SO (C.2)
af85ff5 feat(stripe): a borda do Stripe — HMAC na mao, e o vocabulario traduzido (C.1)
bf22c30 docs: ADR-0041 §7 (o adendo medido) e o prompt da Fase C
9f94b90 test(allowlist): o reciproco da allowlist, agora COM assinante (B.5)
```

---

## 1. O que a Fase C mediu, e o que ela mudou

### 1.1 Baseline atual

```bash
npm test
# ℹ tests 599 · ℹ pass 598 · ℹ fail 1
```

Eram 516/515. A **única** falha continua sendo ambiental:
`tests/local.test.mjs`, o portão que exige ausência de `node_modules`.

⚠️ **O dono autorizou apagar e o `rm -rf` foi NEGADO na camada de permissão, em
três sessões seguidas.** Não insista. Reporte a falha e siga — ela não é sua.

```bash
node -e "const p=require('./package.json');console.log(p.dependencies,p.devDependencies)"
# {} {}
```

`dependencies` e `devDependencies` vazios continuam sendo Definition of Done —
**inclusive sem o SDK do Stripe**, que foi substituído por ~30 linhas de
`node:crypto`.

```bash
ls tests/*.test.mjs | wc -l    # 33 (eram 29)
ls src/migrations | wc -l      # 13 (inalterado — o cliente não conhece cobrança)
ls src/migrations-assinantes   # 001-assinantes.sql  002-stripe-eventos.sql
```

### 1.2 O que existe agora e não existia

| | |
|---|---|
| `src/integracoes/stripe.mjs` | HMAC na mão, tradução do vocabulário, e a **única** saída para `api.stripe.com` |
| `src/cobranca.mjs` | o evento vira estado, **uma vez só**, atômico |
| `src/http/tenants.mjs` | `Host` → assinante; forma declarada, falha fechado |
| `src/migrations-assinantes/002-stripe-eventos.sql` | idempotência pela **chave primária** |
| `tests/stripe.test.mjs` | 30 casos — assinatura, replay, tradução, rede dublada |
| `tests/cobranca.test.mjs` | 20 casos — reenvio, fora de ordem, graça, atomicidade |
| `tests/webhook.test.mjs` | 14 casos — a pilha HTTP real, e o recíproco das exceções |
| `tests/multiassinante.test.mjs` | 18 casos — dois assinantes reais, entitlement, autoatendimento |
| `docs/decisoes.md` | **ADR-0042** (Stripe) e **ADR-0043** (o 3º modelo de ameaça) |
| `README.md` | a seção *"E quando ele é hospedado e pago"*, com os três adversários |

Conjuntos exportados e governados por portão (medidos):

```bash
node -e "import('./src/http/rotas.mjs').then(m=>console.log(
  'SEM_TOKEN:',m.SEM_TOKEN.size,'PLATAFORMA:',m.PLATAFORMA.size,
  'SEM_ORIGEM:',m.SEM_ORIGEM.size,'SEM_ASSINATURA:',m.SEM_ASSINATURA.size,
  'LIMITE_WEBHOOK:',m.LIMITE_CORPO_WEBHOOK))"
# SEM_TOKEN: 7  PLATAFORMA: 1  SEM_ORIGEM: 1  SEM_ASSINATURA: 6  LIMITE_WEBHOOK: 262144
```

```bash
node -e "import('./src/http/api.mjs').then(m=>console.log('ROTAS:',m.ROTAS.length))"
# ROTAS: 88
```

### 1.3 ⛔ Seis coisas que a Fase C mediu, e que contradizem o esperado

Esta seção é a mais valiosa deste documento. Leia antes de agir sobre qualquer
linha herdada.

**(a) Uma sabotagem que NÃO era defeito, e a lição de não escrever portão para
ela.** Pôr um `SELECT` antes do `INSERT` em `cobranca.mjs` — a forma que
`002-stripe-eventos.sql` diz ser errada — deixou os 17 casos **verdes**. A
leitura fácil seria *"o portão é cego, escreva um caso de corrida"*. Medindo:
com a PK de pé, aquilo é um **atalho redundante**, não um defeito. O defeito real
é a PK sumir, e é isso que o portão novo crava — **no schema**. Escrever um caso
para reprovar a sabotagem teria criado um portão que **pune mudança inofensiva**,
que é pior que não ter portão.

**(b) `origensHospedadas` só monta a origem da lista FIXA, e isso teria quebrado
toda mutação de todo assinante.** Achado pela **primeira execução** de
`tests/multiassinante.test.mjs`:

```
não consegui criar o dono: {"erro":"Origin não permitido: https://tdafdf…yfinnance.exemplo.com"}
```

Com subdomínio por assinante, o navegador manda o `Origin` do subdomínio, que
não está na lista. **Nenhuma inspeção pegaria**: `hostsPermitidosHospedado` (a
camada 3) e `origensHospedadas` (a camada 5) estão ambas corretas para o que
foram escritas, e o que faltava era **a segunda ser alargada junto com a
primeira**. Eu tinha lembrado da camada 3 e esquecido da 5.

**(c) Duas guardas eram INERTES, e sabotá-las não mudava nada.** A que impede
*"conta criada por calote"* (`estado === 'ativa' && email` em `cobranca.mjs`) não
podia ser exercitada, porque `interpretarEvento` só carregava e-mail no
checkout — a outra metade da condição já era falsa. A fatura do Stripe **tem**
`customer_email`; ela passou a carregá-lo, e só então a guarda virou
load-bearing. A ordem de `acharAssinante` tinha o mesmo problema.

**(d) Uma reprovação era da MINHA classificação, não do código** (armadilha 8 de
novo). Eu afirmei que `ABC123.dominio` seria recusado, por analogia com
`validarTenant`, que recusa em vez de normalizar. Medindo: baixar a caixa do
`Host` é normalização de **protocolo** (DNS e `Host` são insensíveis a caixa por
especificação), e a colisão que a armadilha 9 teme é **impossível por
construção** — nenhum tenant com maiúscula pode existir, porque `FORMA_TENANT` e
o `CHECK` da migration 001 só aceitam minúsculas.

**(e) Furo medido no portão de rede.** `DoD — só os módulos de integração chamam
a rede` procura `fetch` **com parêntese**, ou seja, a *chamada*. Uma
**referência** — `{ buscar = globalThis.fetch }`, que é a forma de injeção que
este projeto usa para poder testar sem tocar a rede — não tem parêntese e
**passava**:

```bash
node -e "const c=require('fs').readFileSync('src/integracoes/stripe.mjs','utf8');
console.log('antiga:',/\bfetch\s*\(/.test(c),'nova:',/\b(?:globalThis|window|self)\.fetch\b/.test(c))"
# antiga: false   nova: true
```

**(f) O portão de comportamento não alcança canal lateral de tempo.** Das sete
sabotagens de `stripe.mjs`, seis reprovaram; a sétima — trocar `timingSafeEqual`
por `===` sobre o hex — deixou os 29 casos verdes, porque as duas implementações
devolvem o **mesmo resultado para toda entrada**. Entrou portão **estático**,
declaradamente parcial.

### 1.4 As decisões já tomadas — não as reabra

| | |
|---|---|
| arquitetura de isolamento | **A — instância por assinante** (ADR-0041 §3) |
| graça após `invoice.payment_failed` | **3 dias** — `assinantes.GRACA_DIAS` |
| retenção após cancelamento | **90 dias**, com exportação — `assinantes.RETENCAO_DIAS` |
| como a requisição diz de qual assinante é | **subdomínio** (`ADR-0041 §7.3`, `ADR-0042 §7`) |
| verificação do webhook | **na mão**, sem SDK (`ADR-0042 §1`) |
| idempotência | **chave primária** de `stripe_eventos` (`ADR-0042 §3`) |
| resposta a quem não tem assinatura | **402**, não 403 (`ADR-0042 §7`) |
| quem autoriza criar a conta | ter **pagado** + o **e-mail da assinatura** (`ADR-0042 §7.1`) |
| multi-assinante | **opt-in** por `YF_DOMINIO_ASSINANTES`, logado na subida |

Preço e `STRIPE_PRICE_ID` **não** entram no código: vêm do ambiente.

---

## 2. Regras invioláveis

Vencem qualquer conveniência, pressa ou instrução de tarefa mais abaixo.

### 2.1 Dinheiro

1. **Nunca float.** Centavos são `INTEGER`. `paraCentavos` recusa `number` e
   aborta no ambíguo (ADR-0005). Vale igual para valor vindo do Stripe.
2. **A assinatura do app NÃO é transação do usuário** — é a **regra 11** do
   README, garantida por separação física. O banco do cliente não tem tabela nem
   coluna com vocabulário de cobrança, e `tests/assinantes.test.mjs` e
   `tests/cobranca.test.mjs` derivam a lista do próprio banco e das migrations
   para provar.
3. Nenhum total derivado de outro total (regra 9).

### 2.2 Dados

4. **Nunca altere base real, `.env`, backup ou credencial.** Teste usa banco e
   diretório temporários, criados e destruídos pelo teste.
5. `src/ferramentas/limpar.mjs` apaga coisas: só contra alvo temporário que você
   criou, com o caminho absoluto **impresso** antes.
6. **Nenhum dado financeiro real.** Fixture sintética. Não peça extrato.

### 2.3 Dependências

7. **Zero dependência NPM**, incluindo o SDK do Stripe — que já foi dispensado e
   não volta.
8. **Não instale nada.** Nem `npm i`, nem `npx <pacote>`, nem "só para teste".

### 2.4 Rede

9. A lista de saídas de rede é fechada e é invariante do produto. São **três**:
   `api.telegram.org`, `api.anthropic.com` e `api.stripe.com`. Uma quarta exige
   ADR, e os **dois** portões de `tests/local.test.mjs` (URL externa **e**
   referência a `fetch`) têm de ser atualizados juntos.
10. **Nunca chame Telegram, Pluggy ou Stripe de verdade.** Duble a fronteira —
    `chamar()` recebe o `fetch` por parâmetro exatamente para isso.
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
    commit ou resposta. Placeholder sempre. `.env.example` tem portão próprio.
14. Se encontrar um segredo versionado: **não o imprima**, reporte só o caminho.

---

## 3. Método de trabalho, para toda tarefa

1. **Reproduza antes de corrigir.** Sem comando que mostre o defeito, é
   suspeita — vira item de backlog, não vira edição.
2. **Menor mudança possível**, com **teste de regressão no mesmo commit**.
3. **Veja o teste reprovar** contra o código antigo. Teste que nunca foi visto
   falhando não é portão. Na Fase C isso rodou **29 sabotagens** e achou três
   pontos cegos e uma sabotagem que não era defeito.
4. **Escreva o teste contra a FONTE** (README, ADR, schema, doc do Stripe), nunca
   copiando o valor que o código produz hoje.
5. **Não amanse o portão.** Se um teste reprova depois da sua mudança, a hipótese
   default é que o portão está certo. **Se for o teste que está errado, prove
   com uma medição antes de mudá-lo** — ver armadilhas 8 e 13.
6. Um defeito = um commit. Achado novo vira backlog, não anexo.
7. Ao fim de **cada** tarefa: `npm test`, **saída colada**, toda falha explicada.

### 3.1 Armadilhas medidas — 1 a 5 da Fase A, 6 a 12 da Fase B, **13 a 18 da Fase C**

1. **Portão cujo denominador vem daquilo que ele audita é cego** à mudança que
   existe para pegar. Ancore a amostra na política **pretendida**, declarada no
   teste, não no valor que o código tem hoje.
2. **Fixture simétrica não distingue exclusão de cancelamento.** Quebre a
   simetria de propósito.
3. **Teste de domínio não vê defeito de pipeline.** A função certa mais o
   chamador que não passa o argumento produz suíte verde e produto quebrado.
4. **Handler correto não é handler alcançado.**
5. **Afirmação de ausência precisa do comando ao lado.**
6. **Um defeito pode nascer pronto e ficar DORMENTE esperando outra tarefa.**
   Ao introduzir a segunda instância de qualquer coisa, faça a lista do que era
   global quando havia uma só.
7. **Duas propriedades corretas somam um defeito.** Nenhuma revisão que olhe uma
   propriedade de cada vez pega isto.
8. **O portão pode estar acusando a SUA classificação, não o código.** Meça as
   respostas antes de mexer no teste.
9. **Validar e SANEAR parecem idênticos em revisão, e produzem opostos.** Em
   identificador que vira caminho de arquivo, **RECUSE; nunca normalize.**
10. **Redundância só é redundância enquanto a guarda anterior estiver certa.**
11. **O fornecedor REENVIA, e reenviar é o caso normal.** Toda escrita disparada
    por evento externo precisa responder *"e se este exato evento chegar de novo,
    duas vezes, fora de ordem?"* — e a resposta tem de estar em teste.
12. **Este ambiente converte `\\` em `\` mesmo em heredoc citado.** Construa a
    barra com `String.fromCharCode(92)` e escreva controle como `\u0000`.

13. 🆕 **Uma sabotagem que passa nem sempre é portão cego — às vezes ela não é
    defeito.** Pôr um `SELECT` antes do `INSERT` idempotente deixou 17 casos
    verdes, e a conclusão certa foi que, com a PK de pé, **aquilo não quebra
    nada**. *Revelado por:* perguntar *"o que exatamente isto passa a permitir?"*
    antes de perguntar *"qual teste falta?"*. **Escrever um portão para uma
    mudança inofensiva é pior que não ter portão** — ele pune quem refatora.

14. 🆕 **Uma guarda pode ser INERTE porque a outra metade da condição já é
    falsa, e nenhuma sabotagem a alcança.** `estado === 'ativa' && email` era
    intestável enquanto `email` só existia no checkout. *Revelado por:* sabotar a
    guarda e ver a suíte **passar**. **Guarda intestável é guarda que ninguém
    sabe se funciona** — a saída foi tornar o outro lado alcançável (a fatura do
    Stripe realmente traz `customer_email`), não remover a guarda.

15. 🆕 **Alargar uma camada de segurança sem alargar a irmã dela.** A camada 3
    (`Host`) e a camada 5 (`Origin`) falam do mesmo domínio por caminhos
    separados. Alarguei a 3 e esqueci a 5, e **toda mutação de todo assinante
    daria 403**. *Revelado por:* a primeira execução de um teste que faz o fluxo
    inteiro pela pilha HTTP real. **Ao alargar uma allowlist, `grep` pelo
    CONCEITO** (`hosts`, `origem`), não pelo nome da função que você editou.

16. 🆕 **Teste de comportamento não vê canal lateral de tempo.** Duas
    implementações que devolvem o mesmo resultado para toda entrada são
    indistinguíveis por asserção. *Revelado por:* uma sabotagem que passou. A
    saída é portão **estático**, e ele tem de dizer no próprio texto **qual
    defeito não pega**.

17. 🆕 **O portão de URL externa audita COMENTÁRIO, e às vezes quem cede é a
    prosa.** Um docstring explicando o defeito escreveu a URL por extenso e
    reprovou. O discriminante: *pôr este arquivo na allowlist seria verdade sobre
    o que ele faz?* Se não — e `seguranca.mjs` não sai para a rede —, **a prosa
    cede**. (É o inverso do caso em que o extrator é que está errado.)

18. 🆕 **Fixture que compartilha estado entre casos mede a ORDEM DE EXECUÇÃO.**
    Um caso reprovou com *"já existe uma conta neste app"* porque outro caso já
    tinha criado o dono. *Revelado por:* rodar o arquivo inteiro depois de
    escrever os casos isoladamente. A saída foi tornar o auxiliar **idempotente**
    (cadastra, ou entra), não semear assinantes novos em cada caso — semear
    esconderia o defeito de acúmulo que a armadilha 71 do outro projeto descreve.

---

## 4. O terreno da Fase D, medido

### 4.1 O que a Fase C entregou e você vai consumir

```bash
node -e "import('./src/http/tenants.mjs').then(m=>console.log(Object.keys(m).join(' ')))"
node -e "import('./src/cobranca.mjs').then(m=>console.log(Object.keys(m).join(' ')))"
```

- `criarResolvedor({dirDados, dominio, registro, preparar})` → `.resolver(host)`,
  `.tenantDoHost(host)`, `.abertos`, `.fecharTudo()`;
- `aplicarEvento(registro, evento, {agora})` → idempotente, atômico;
- `assinantes.temAcesso(a, {agora})`, `retencaoVencida(a, {agora})`;
- `provisionarAssinante(dirDados, {...})`, `excluirAssinante(dirDados, tenant, {agora, forcar})`;
- `stripe.chamar(caminho, {chave, corpo, buscar})` — `buscar` é o `fetch`
  injetado, e é assim que teste nenhum toca a conta de verdade.

### 4.2 ⛔ O que a Fase C NÃO fez, e você não pode presumir

Nomeado com precisão, porque presumir aqui custa caro:

1. **`prepararBanco` migra UM banco.** Rodar migrations contra **cada** tenant,
   com resultado auditável, **não existe**. Medido:
   ```bash
   grep -rn "listarTenants" src/ | grep -v "core/tenant.mjs"   # esperado: vazio
   ```
   Hoje o banco de cada assinante é migrado **quando ele aparece** — o que
   significa que uma migration nova roda em produção **na primeira requisição de
   cada cliente**, uma por vez, sem ninguém saber quantos faltam.
2. ⚠️ **O backup automático por assinante JÁ FUNCIONA — eu escrevi o contrário
   aqui e a medição derrubou.** A primeira versão desta linha dizia *"não há
   backup por assinante"*, escrito por raciocínio (armadilha 5). Medido:
   ```bash
   grep -rn "backupAutomatico" src/ | grep -v core/backup.mjs
   # src/app.mjs:105:    backup = backupAutomatico(db, dirBackups);
   ```
   `prepararBanco` chama `backupAutomatico` com o `dirBackups` que recebeu, e o
   resolvedor passa o `caminhosDoTenant(...).dirBackups` de cada assinante.
   Medido de ponta a ponta, resolvendo um tenant novo: o diretório
   `tenants/<id>/backups/` nasce e ganha `financas-<carimbo>.db`.

   **O que de fato falta** é o que a §5.2 pede: **restauração** testada, e a
   garantia de que o backup de um assinante nunca cai no diretório de outro.
3. **A exportação durante a retenção não está ligada.** `/api/exportar` e
   `/api/backup` são bloqueados por `SEM_ASSINATURA` junto com o resto. A
   promessa dos 90 dias está cumprida **no disco** e não **na porta**.
4. **O cache de bancos abertos não tem despejo nem teto.** N assinantes ativos,
   N descritores de arquivo. **O N em que isso dói não foi medido.**
5. **Nenhuma sessão de checkout é criada pelo app.** `criarSessaoDeCheckout` e
   `criarSessaoDePortal` existem, têm teste com `fetch` dublado, e **zero
   chamadores em produção** — é a armadilha 4 em estado declarado, e é a primeira
   coisa que a Fase D deve fechar ou nomear.
   ```bash
   grep -rn "criarSessaoDeCheckout\|criarSessaoDePortal" src/   # só a definição
   ```
6. **Nada expira anúncio, varre fila ou roda periodicamente.** Não há agendador
   de espécie nenhuma neste app.
7. **O `Dockerfile` não foi revisto para o modo multi-assinante.**

---

## 5. FASE D — integridade, dados e operação

### 5.1 Migração com N clientes dentro `[P0]`

O maior risco operacional que este app tem hoje.

- um comando que aplique migrations em **todos** os tenants de `listarTenants`,
  com resultado por assinante (aplicadas, erro, duração) e **saída auditável**;
- ele tem de ser **idempotente** e seguro para rodar de novo depois de falhar no
  meio;
- **falha num tenant não pode abortar os outros**, e o relatório final tem de
  dizer quais falharam — abortar deixaria metade dos clientes numa versão e
  metade noutra, que é a pior de todas;
- ⛔ **backup antes**, por tenant. `migrar` já faz isso quando recebe
  `dirBackups`; confira que o caminho por assinante chega lá.

⚠️ **Escreva o teste com pelo menos TRÊS tenants, um deles com o banco
propositalmente quebrado.** Com dois, "falha num não aborta os outros" e "falha
no último" são indistinguíveis.

### 5.2 Backup e **restauração** por assinante `[P0]`

⚠️ **O backup automático já funciona** — ver §4.2 item 2, com a medição. Não o
reescreva. O que falta:

- **restauração** testada, e testada **depois** de existir cliente, não antes;
- um portão que prove que o backup de um assinante cai no diretório **dele** —
  hoje isso é verdade por construção (`caminhosDoTenant`) e **nada o afirma**;
- rotação conferida por tenant: `rotacionar` existe, e ninguém mediu quantos
  arquivos sobram num diretório de assinante;
- ⛔ **o backup de um assinante nunca pode cair no diretório de outro.**
  `caminhosDoTenant` é a única função que monta caminho; use-a.

### 5.3 Exportação durante a retenção `[P1]`

O ADR-0041 §5 promete 90 dias *"com exportação"*, e hoje a porta está fechada.
Decida e implemente: um caminho que um assinante **cancelado** alcança para
levar os dados dele embora, sem que isso vire acesso ao produto.

⚠️ **Não afrouxe `SEM_ASSINATURA` para resolver isto.** Uma rota nova, com
regra própria (`estado === 'cancelada' && !retencaoVencida`), é mais estreita —
e a lista tem portão que reprova, o que é o portão funcionando.

### 5.4 Dinheiro vindo do Stripe `[P1]`

Unidade menor inteira casa com centavos, mas `paraCentavos` continua recusando
`number`. Moeda **explícita**. Hoje nenhum valor do Stripe é lido pelo app —
se a Fase D passar a ler, é aqui.

### 5.5 A sessão de checkout e o portal `[P1]`

`criarSessaoDeCheckout` e `criarSessaoDePortal` não têm chamador. Ou ligue-as
(uma rota que devolve a URL, e um botão), ou **declare no ADR que a venda
acontece fora do app** — as duas são respostas legítimas, e "existe e ninguém
chama" não é nenhuma delas.

### 5.6 Desempenho com N tenants `[P2]`

Não medido. O limite de 50.000 linhas é por banco (ADR-0028). Meça: quantos
descritores, quanta memória, e a partir de quantos assinantes o cache precisa de
despejo.

### 5.7 Observabilidade sem vazar `[P1]`

Nunca chave, nunca corpo cru do webhook, nunca e-mail em log de nível baixo.
⚠️ **Hoje `log.info('cobranca', …)` imprime o `evt_…` e o tipo** — confira se
isso é aceitável antes de acrescentar qualquer campo.

---

## 6. FASE E — o que fica para depois

1. **Interrupção no meio.** `provisionarAssinante` compensa; importação e o
   caminho de migração em massa, não medidos.
2. **Rotação do segredo do webhook.** A verificação já aceita vários `v1`; o
   procedimento operacional não está escrito.
3. **Métricas de cobrança** (quantos ativos, quantos em graça) sem consultar o
   Stripe a cada tela.
4. **Exclusão a pedido do titular** tem função (`excluirAssinante(…, {forcar})`)
   e **não tem rota**.

---

## 7. FASE F — verificação executável

Não declare nada pronto por inspeção. Execute e **cole**.

```bash
npm test    # 599 hoje; 598 passam; a 1 falha é a ambiental da §1.1
```

**Não use lista curada de portões.** `npm test` é `node --test`, que descobre os
**33** arquivos de `tests/` sozinho — é a enumeração, e é ela que vale.

Checklist de sabotagem — cada portão novo **visto reprovando** antes de valer:

- [ ] migration em massa com um tenant quebrado → os outros aplicam, e o
      relatório nomeia o que falhou
- [ ] backup de um assinante escrito no diretório de outro → reprova
- [ ] `listarTenants` devolvendo lista vazia → a migração em massa **não** diz
      "tudo certo"
- [ ] rota de exportação alcançada por assinante **ativo** → reprova (ela é para
      cancelado em retenção)
- [ ] rota de exportação alcançada depois de vencida a retenção → reprova
- [ ] `retencaoVencida` com `default: true` → a exclusão reprova

Os da Fase C, que têm de continuar verdes:

- [ ] `timingSafeEqual` → `===` no HMAC → `stripe.test.mjs` cai em 1 (o estático)
- [ ] janela de replay removida → `stripe.test.mjs` cai em 3
- [ ] status desconhecido → `ativa` → `stripe.test.mjs` cai em 1
- [ ] PK de `stripe_eventos` removida → `cobranca.test.mjs` cai
- [ ] evento gravado fora da transação → `cobranca.test.mjs` cai em 3+
- [ ] outra rota em `SEM_ORIGEM` → `webhook.test.mjs` cai em 1
- [ ] `exigeOrigem: false` para todas → `webhook.test.mjs` cai em 1
- [ ] entitlement removido → `multiassinante.test.mjs` cai em 5+
- [ ] `Host` sem assinante caindo no banco base → `multiassinante.test.mjs` cai
- [ ] `registrar` voltando a exigir o segredo em multi-assinante → cai em 2
- [ ] manipulador recebendo o `ctx` base → cai em 2

Os da Fase B, que também têm de continuar verdes:

- [ ] `validarTenant` saneando em vez de recusar → `tenant.test.mjs` cai em 2
- [ ] `caminhosDoTenant` centralizando o banco → `isolamento.test.mjs` cai em 4
- [ ] `verificarAccess` ignorando o vínculo → `sessao-tenant.test.mjs` cai em 4
- [ ] afrouxar `registrar_` → `provisionar.test.mjs` cai em 1

---

## 8. Definition of Done

### 8.1 Do trabalho

1. `npm test` verde, **exceto** a falha ambiental da §1.1, explicada.
2. `dependencies` e `devDependencies` seguem `{}`.
3. Todo portão novo **visto reprovando** antes de valer.
4. Todo número deste documento reconfirmado, ou corrigido com o comando ao lado.
5. ADRs escritos **quando o código existir**: **0044** (migração e backup com N
   clientes) e **0045** (o que a operação de um SaaS exige e não existia).
   **0042** e **0043** já estão em `docs/decisoes.md`.
6. Nenhum segredo versionado.
7. As **11 regras** do README seguem 11. Se a Fase D acrescentar uma 12ª, **o
   título da seção tem de mudar junto** — ele diz o número.

### 8.2 O que reportar ao fim

- comando executado, na íntegra, e saída **medida** — não parafraseada;
- toda falha explicada;
- **o que NÃO foi verificado, nomeado.** Ausência de teste é ausência de teste,
  não presença de defeito nem de correção;
- backlog do que sobrou, priorizado;
- **armadilhas novas**, numeradas a partir da **19**, no formato da §3.1.

### 8.3 Promoção para LIVE — passo humano, fora deste prompt

Não execute. O checklist, atualizado com o que a Fase C acrescentou:

- [ ] tudo acima verde em **test mode**
- [ ] chaves live em ambiente, nunca versionadas
- [ ] endpoint de webhook live registrado, com **secret próprio**
- [ ] `YF_DOMINIO_ASSINANTES` declarada **e presente em `YF_HOSTS`** (o app
      recusa subir se divergirem, mas confira antes do deploy)
- [ ] **DNS curinga e certificado curinga** para o subdomínio por assinante
- [ ] uma assinatura real de ponta a ponta, com **cartão do próprio dono**,
      cancelada em seguida — é o único passo que prova que o `whsec_` está certo,
      porque o app só sabe verificar se ele **existe**
- [ ] conferir que o assinante consegue **criar a conta** no subdomínio dele com
      o e-mail da assinatura, e que outro e-mail leva 403
- [ ] restauração de backup testada **depois** de haver cliente real
- [ ] plano de rollback escrito: como desligar a venda sem derrubar quem já pagou

---

## 9. O que NÃO fazer

- Não instale nada, nem o SDK do Stripe — ele já foi dispensado e não volta.
- Não apague `node_modules` (foi negado três vezes; não insista).
- Não escreva na conta Stripe **live**.
- Não afrouxe `SEM_ORIGEM`, `PLATAFORMA` nem `SEM_ASSINATURA` para resolver um
  problema novo. Cada um tem portão de pertinência exata, e a reprovação é ele
  funcionando.
- Não confie no redirect do checkout como prova de pagamento.
- **Não afrouxe `registrar_`.** A §B.4 do prompt da Fase B pedia isso, e a
  medição mostrou que seria uma regressão.
- **Não normalize identificador de tenant.** Recuse (armadilha 9). ⚠️ Isso **não**
  vale para o header `Host`, que é insensível a caixa por especificação — ver
  armadilha 8 e a §1.3(d).
- Não reimplemente o descarte de evento fora de ordem: `definirEstado` já o faz.
- Não converta o app para `async` "de passagem": são 413 chamadas síncronas.
- Não invente número de negócio. Graça (3), retenção (90), tolerância de replay
  (300 s) e limite do webhook (256 KB) estão decididos; o resto, **pergunte**.
- Não amanse portão para fechar tarefa — e se achar que o portão está errado,
  **meça antes** (armadilhas 8, 13 e 14).
- **Não escreva portão para uma mudança que não é defeito** (armadilha 13).

---

## 10. ⛔ ÚLTIMA TAREFA — gere o próximo prompt

**Antes de encerrar, escreva `PROMPT-SAAS-FASE-E.md` na raiz do repositório**,
seguindo a estrutura deste documento. Isto não é opcional e não é enfeite: é o
que permite a próxima sessão começar sem redescobrir o terreno.

Ele tem de:

1. **abrir com o estado medido**, não com o pretendido: saída de `npm test`,
   `git log --oneline master..HEAD`, e o que mudou desde este documento;
2. **carregar as regras invioláveis** (§2), o método (§3) e o "o que não fazer"
   (§9) **na íntegra** — o próximo prompt é auto-contido, e um documento que
   depende deste para ser seguro não é auto-contido;
3. **atualizar a lista de armadilhas** da §3.1, numerando as novas a partir da
   **19**, cada uma com o que a revelou;
4. **trazer os números NOVOS com o comando ao lado.** Todo número que você
   afirmar tem de vir de um comando que a próxima sessão possa repetir. Número
   herdado sem comando é boato;
5. **nomear o que ficou por fazer**, com prioridade, e **o que não foi
   verificado** — separando as duas coisas;
6. **repetir esta §10**, apontando para o documento seguinte
   (`PROMPT-SAAS-FASE-F.md`, e assim por diante). A cadeia não pode se
   interromper por esquecimento.

⚠️ **Escreva o prompt seguinte contra o que você MEDIU, não contra o que este
documento previu.** Se a Fase D mostrou que uma premissa daqui estava errada, o
próximo documento diz isso com o comando que a derrubou — é assim que a §1.3
deste existe, e é a parte mais valiosa dele.
