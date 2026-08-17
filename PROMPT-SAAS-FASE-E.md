# PROMPT — yFinnance SaaS, Fase E: o que roda sozinho, e o que ninguém apagou

> Execute este documento inteiro, na ordem. Ele é auto-contido: não presuma nada
> que não esteja aqui ou no repositório. **Todo número que ele afirma foi medido
> em 17/08/2026, com o comando ao lado — refaça-os antes de confiar.**
>
> Continuação de `PROMPT-SAAS-FASE-D.md`, cuja Fase D foi executada. O que mudou
> está na §1, e a §1.3 traz **seis** coisas que a Fase D mediu e que contradizem
> o que se esperava — inclusive uma afirmação do próprio prompt anterior que a
> medição derrubou, e uma sabotagem que passou e era defeito de verdade.

---

## 0. Onde o trabalho parou

O yFinnance (`C:\financas`) é um controle financeiro pessoal, Node >= 22, ESM,
`node:sqlite` + stdlib, **zero dependência NPM**. Ganhou modo hospedado
(ADR-0040), isolou assinantes por instância (ADR-0041), cobra (ADR-0042), tem o
terceiro modelo de ameaça registrado (ADR-0043) e agora **opera com N clientes
dentro**: migração da frota e restauração por assinante (ADR-0044), exportação
durante a retenção, portal de cobrança com chamador e o e-mail fora do log
(ADR-0045).

A Fase D fez D.1, D.2, D.3, D.5, D.6 e D.7. **Não escreveu uma linha de
agendador, nem de exclusão a pedido do titular, de propósito.**

**Branch:** `saas/stripe-assinaturas`.

```bash
git log --oneline master..HEAD | head -8
```

```
191cfe4 docs(adr): ADR-0044 (frota) e ADR-0045 (o que a operacao exigia), e o cache MEDIDO
cf6b103 fix(log): o e-mail do dono sai do log, e o portao ve o defeito (D.7)
278733e feat(cobranca): o portal do Stripe ganha CHAMADOR; o checkout SAI (D.5)
e4eba94 feat(retencao): a exportacao que SO o cancelado alcanca, e so dentro dos 90 dias (D.3)
0d68b87 feat(frota): migrar N assinantes de uma vez, e restaurar UM (D.1 + D.2)
6473ade docs: prompt da Fase D — integridade, dados e operacao com N clientes
32da618 docs(adr): ADR-0043 — o TERCEIRO modelo de ameaca, e o que ele invalida
98246bc feat(config): as tres chaves do Stripe sao OBRIGATORIAS no modo hospedado (C.6)
```

---

## 1. O que a Fase D mediu, e o que ela mudou

### 1.1 Baseline atual

```bash
npm test
# ℹ tests 628 · ℹ pass 627 · ℹ fail 1
```

Eram 599/598. A **única** falha continua sendo ambiental:
`tests/local.test.mjs`, o portão que exige ausência de `node_modules`.

⚠️ **O dono autorizou apagar e o `rm -rf` foi NEGADO na camada de permissão, em
quatro sessões seguidas.** Não insista. Reporte a falha e siga — ela não é sua.

```bash
node -e "const p=require('./package.json');console.log(p.dependencies,p.devDependencies)"
# {} {}
```

`dependencies` e `devDependencies` vazios continuam sendo Definition of Done.

```bash
ls tests/*.test.mjs | wc -l    # 37 (eram 33)
ls src/migrations | wc -l      # 13 (inalterado — o cliente não conhece cobrança)
ls src/migrations-assinantes | wc -l   # 2
```

⚠️ **A Fase D não criou migration nenhuma**, e isso é medição, não esquecimento:
tudo o que ela fez foi sobre bancos que já existiam.

### 1.2 O que existe agora e não existia

| | |
|---|---|
| `src/manutencao.mjs` | `migrarTenants` (a frota) e `restaurarTenant` (um assinante) |
| `src/ferramentas/migrar-frota.mjs` | `npm run migrar:frota [-- --json]`, saída 0/1/**3** |
| `src/ferramentas/restaurar-tenant.mjs` | `npm run restaurar:tenant <tenant> <backup.db>` |
| `infra/medir-frota.mjs` | **não é portão** — a medição do §5.6 da Fase D |
| `GET /api/retencao/exportar` | a única rota feita para quem NÃO tem direito de uso |
| `POST /api/cobranca/portal` | o portal do Stripe, com chamador |
| `RETENCAO` (em `http/rotas.mjs`) | conjunto novo, exportado e com portão de pertinência |
| `core/backup.mjs#montarExportacao` | a exportação em memória; `exportarJson` passou a usá-la |
| `tests/manutencao.test.mjs` | 10 casos — frota, tenant quebrado no meio, lista vazia, restauração |
| `tests/retencao.test.mjs` | 8 casos — as duas bordas (o ativo recusado, o prazo vencido) |
| `tests/portal.test.mjs` | 8 casos — inclusive o que nasceu de uma sabotagem que passou |
| `tests/observabilidade.test.mjs` | 3 casos — o log que não vaza, e o portão que se prova |
| `docs/decisoes.md` | **ADR-0044** (frota) e **ADR-0045** (operação), mais dois adendos ao 0043 |

Conjuntos exportados e governados por portão (medidos):

```bash
node -e "import('./src/http/rotas.mjs').then(m=>console.log(
  'SEM_TOKEN:',m.SEM_TOKEN.size,'PLATAFORMA:',m.PLATAFORMA.size,
  'SEM_ORIGEM:',m.SEM_ORIGEM.size,'SEM_ASSINATURA:',m.SEM_ASSINATURA.size,
  'RETENCAO:',m.RETENCAO.size,'LIMITE_WEBHOOK:',m.LIMITE_CORPO_WEBHOOK))"
# SEM_TOKEN: 7  PLATAFORMA: 1  SEM_ORIGEM: 1  SEM_ASSINATURA: 7  RETENCAO: 1  LIMITE_WEBHOOK: 262144
```

```bash
node -e "import('./src/http/api.mjs').then(m=>console.log('ROTAS:',m.ROTAS.length))"
# ROTAS: 90    (eram 88 — entraram a exportação de retenção e o portal)
```

⚠️ **`SEM_ASSINATURA` foi de 6 para 7**, e é o único acréscimo àquela lista desde
a Fase C. Foi o portal de cobrança, e a decisão está no `ADR-0045 §2`. O portão
que crava a lista **reprovou** quando ele entrou — a lista foi atualizada junto
com o ADR, nunca antes dele.

### 1.3 ⛔ Seis coisas que a Fase D mediu, e que contradizem o esperado

Esta seção é a mais valiosa deste documento. Leia antes de agir sobre qualquer
linha herdada.

**(a) Uma afirmação do prompt anterior estava errada, e ela mesma avisava.** O
`PROMPT-SAAS-FASE-D.md §4.2` item 2 dizia, na primeira versão, *"não há backup
por assinante"* — escrito por raciocínio — e foi corrigido dentro do próprio
documento depois de medido. A Fase D confirmou a correção: `prepararBanco` chama
`backupAutomatico` com o `dirBackups` que recebe, e o resolvedor passa o de cada
tenant. **O que faltava era a restauração**, e o portão de que o backup cai no
diretório certo. Se você for agir sobre uma frase de ausência deste documento,
rode o comando ao lado dela primeiro.

**(b) Uma sabotagem PASSOU, e desta vez era defeito de verdade.** Trocar a origem
do `customer` do portal por `corpo?.customer ?? ctx.assinante.stripe_customer_id`
deixou os 7 casos do arquivo verdes, porque **nenhum deles mandava corpo**. O
portal do Stripe mostra faturas, endereço de cobrança e os últimos dígitos do
cartão: um `customer` escolhido pelo cliente entregaria isso de qualquer
assinante a quem soubesse um `cus_…`, com 201. É o oposto da armadilha 13 da Fase
C, e o discriminante entre as duas é a mesma pergunta — *o que exatamente isto
passa a permitir?* Lá: nada. Aqui: ler a cobrança de outra pessoa.

**(c) O recíproco de `multiassinante.test.mjs` reprovou, e estava certo.**
`/api/retencao/exportar` é uma rota que um assinante **cancelado** alcança de
propósito, e o portão que exige 402 de toda rota de dados a viu como vazamento.
A saída não foi amansá-lo: foi excluir `RETENCAO` **com portão próprio no mesmo
commit**, que mede as duas bordas. Uma exclusão sem o portão do outro lado é um
conjunto que deixou de ser auditado.

**(d) Uma decisão escrita num arquivo era contrariada noutro.**
`core/tenant.mjs` diz, no cabeçalho, que o identificador de assinante é sorteado
para não pôr o e-mail *"em lugar de log"*. E `http/api.mjs` registrava
`conta criada: ${u.email}`. Nenhum dos dois parece errado isolado — o defeito só
existe entre eles.

**(e) O cache de bancos abertos foi medido, e a resposta não pede código.**
~**800 KB de RSS por assinante aberto**, linear até 200 (`node infra/medir-frota.mjs N`).
Num container de 512 MB a parede fica em **500 a 600** assinantes ativos ao mesmo
tempo. Implementar despejo agora seria inventar um número de operação, e fechar
um banco sob requisição em curso é um risco que a versão sem teto não tem.

**(f) `criarSessaoDeCheckout` foi REMOVIDA, e a garantia de PCI ficou mais
forte.** O portão media o corpo de uma chamada que ninguém fazia; passou a medir
o **arquivo inteiro** de `integracoes/stripe.mjs`. A primeira venda é um Payment
Link do painel: quem ainda não assinou não tem subdomínio, banco nem token, logo
não existe requisição autenticada de onde um checkout pudesse partir.

### 1.4 As decisões já tomadas — não as reabra

| | |
|---|---|
| arquitetura de isolamento | **A — instância por assinante** (ADR-0041 §3) |
| graça após `invoice.payment_failed` | **3 dias** — `assinantes.GRACA_DIAS` |
| retenção após cancelamento | **90 dias**, com exportação — `assinantes.RETENCAO_DIAS` |
| como a requisição diz de qual assinante é | **subdomínio** (`ADR-0041 §7.3`) |
| verificação do webhook | **na mão**, sem SDK (`ADR-0042 §1`) |
| idempotência do evento | **chave primária** de `stripe_eventos` (`ADR-0042 §3`) |
| resposta a quem não tem assinatura | **402**, não 403 (`ADR-0042 §7`) |
| quem autoriza criar a conta | ter **pagado** + o **e-mail da assinatura** |
| multi-assinante | **opt-in** por `YF_DOMINIO_ASSINANTES` |
| migração da frota | **um comando**, no deploy; falha num não aborta os outros (`ADR-0044 §1`) |
| frota vazia | **`ok: false`, saída 3** — quase sempre é o volume errado (`ADR-0044 §2`) |
| exportação na retenção | rota **própria**, regra mais estreita que `temAcesso` (`ADR-0045 §1`) |
| primeira venda | **Payment Link** do painel, fora do app (`ADR-0045 §2`) |
| despejo no cache de bancos | **não implementado**, com o número medido (`ADR-0045 §4`) |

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
7. ⛔ **`restaurarTenant` é a única operação capaz de destruir dado de cliente
   sem volta.** Nunca a chame contra `YF_DIR_DADOS` de produção durante
   desenvolvimento, e nunca inverta a ordem dela (confere, depois copia).

### 2.3 Dependências

8. **Zero dependência NPM**, incluindo o SDK do Stripe — que já foi dispensado e
   não volta.
9. **Não instale nada.** Nem `npm i`, nem `npx <pacote>`, nem "só para teste".

### 2.4 Rede

10. A lista de saídas de rede é fechada e é invariante do produto. São **três**:
    `api.telegram.org`, `api.anthropic.com` e `api.stripe.com`. Uma quarta exige
    ADR, e os **dois** portões de `tests/local.test.mjs` (URL externa **e**
    referência a `fetch`) têm de ser atualizados juntos.
11. **Nunca chame Telegram, Pluggy ou Stripe de verdade.** Duble a fronteira —
    `chamar()` recebe o `fetch` por parâmetro, e `criarServidor({ buscarStripe })`
    injeta o duplo na pilha HTTP inteira. É assim que `tests/portal.test.mjs`
    exercita a rota sem tocar conta nenhuma.
12. **Nenhuma varredura externa.**

### 2.5 Publicação

13. **Não publique nem inicie o modo hospedado sem autorização humana
    explícita.** Nem para "testar rapidinho".

### 2.6 ⛔ O conector Stripe está em LIVE, e só

Medido: `list_available_accounts_or_orgs` devolve **uma** conta,
`acct_1U5DPo2MxD6YAe57` ("yTech"), `livemode: true`. **Não existe contexto de
test mode neste conector.**

- **Não use as ferramentas do Stripe para escrever nada.** Nenhum produto, preço,
  cliente, cobrança **nem Payment Link**. Uma cobrança de teste em live é
  dinheiro real de alguém.
- Criar produto, preço e Payment Link de **teste** é passo humano no Dashboard.
- As chaves `sk_test_…` e o webhook secret de test chegam por **ambiente**.
- Ler documentação pelo conector (`search_stripe_documentation`) é permitido e
  recomendado — é leitura, não escrita.

### 2.7 Segredos

14. Nenhuma chave, token ou senha real em arquivo versionado, log, mensagem de
    commit ou resposta. Placeholder sempre. `.env.example` tem portão próprio.
15. **Nem PII em log.** O e-mail do dono saiu do log na Fase D (`ADR-0045 §3`), e
    `tests/observabilidade.test.mjs` reprova se voltar. O portão varre **nomes**
    no texto da chamada — um valor sensível atrás de variável de nome inocente é
    invisível para ele.
16. Se encontrar um segredo versionado: **não o imprima**, reporte só o caminho.

---

## 3. Método de trabalho, para toda tarefa

1. **Reproduza antes de corrigir.** Sem comando que mostre o defeito, é
   suspeita — vira item de backlog, não vira edição.
2. **Menor mudança possível**, com **teste de regressão no mesmo commit**.
3. **Veja o teste reprovar** contra o código antigo. Teste que nunca foi visto
   falhando não é portão. Na Fase D isso rodou **12 sabotagens** e achou um
   defeito de segurança que nenhum caso media.
4. **Escreva o teste contra a FONTE** (README, ADR, schema, doc do Stripe), nunca
   copiando o valor que o código produz hoje.
5. **Não amanse o portão.** Se um teste reprova depois da sua mudança, a hipótese
   default é que o portão está certo. **Se for o teste que está errado, prove
   com uma medição antes de mudá-lo** — ver armadilhas 8, 13 e 20.
6. Um defeito = um commit. Achado novo vira backlog, não anexo.
7. Ao fim de **cada** tarefa: `npm test`, **saída colada**, toda falha explicada.

### 3.1 Armadilhas medidas — 1 a 5 da Fase A, 6 a 12 da Fase B, 13 a 18 da Fase C, **19 a 25 da Fase D**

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
13. **Uma sabotagem que passa nem sempre é portão cego — às vezes ela não é
    defeito.** Pôr um `SELECT` antes do `INSERT` idempotente deixou 17 casos
    verdes, e a conclusão certa foi que, com a PK de pé, aquilo **não quebra
    nada**. Escrever um portão para uma mudança inofensiva é pior que não ter
    portão — ele pune quem refatora. *Discriminante:* ver a armadilha 22.
14. **Uma guarda pode ser INERTE porque a outra metade da condição já é falsa, e
    nenhuma sabotagem a alcança.** Guarda intestável é guarda que ninguém sabe se
    funciona; a saída é tornar o outro lado alcançável, não remover a guarda.
15. **Alargar uma camada de segurança sem alargar a irmã dela.** Ao alargar uma
    allowlist, `grep` pelo CONCEITO (`hosts`, `origem`), não pelo nome da função
    que você editou.
16. **Teste de comportamento não vê canal lateral de tempo.** Duas implementações
    que devolvem o mesmo resultado para toda entrada são indistinguíveis por
    asserção. Sobra portão estático, e ele tem de dizer qual defeito não pega.
17. **O portão de URL externa audita COMENTÁRIO, e às vezes quem cede é a
    prosa.** Discriminante: *pôr este arquivo na allowlist seria verdade sobre o
    que ele faz?* Se não, a prosa cede.
18. **Fixture que compartilha estado entre casos mede a ORDEM DE EXECUÇÃO.**
    Torne o auxiliar idempotente, ou dê a cada caso a sua fixture.

19. 🆕 **Uma fixture montada por caso pode medir a si mesma.** A primeira versão
    de `manutencao.test.mjs` criava um diretório de migrations NOVO por caso, e o
    segundo caso reprovava com *"a migration consta como aplicada no banco mas o
    arquivo sumiu"*. O erro parecia do código sob teste e era da fixture:
    `planejar` recusa histórico à frente dos arquivos, e recusa **certo**.
    *Revelado por:* a mensagem de erro citar um arquivo que eu mesmo tinha
    acabado de criar. **Quando o defeito aponta para algo que a fixture fabricou,
    suspeite da fixture primeiro.**

20. 🆕 **O recíproco escrito à mão pode reprovar com razão e medir a coisa
    errada.** Eu afirmei que o mesmo `basename` em dois diretórios de backup era
    vazamento. Não é: os backups pré-migração dos N tenants nascem no mesmo
    segundo, da mesma migration, e por isso têm nome igual em diretórios
    diferentes — a nomenclatura é relativa ao diretório, que é o desenho. O
    recíproco certo é *"os N caminhos são N caminhos distintos"*. *Revelado por:*
    a reprovação, e a pergunta "o que este nome SIGNIFICA?" antes de "o que
    conserto no código?". É a armadilha 8 na forma do recíproco.

21. 🆕 **Um erro pode escapar sem a palavra que o identifica.**
    `verificarIntegridade` sobre um backup corrompido lançava `file is not a
    database` — cru, sem a palavra "backup" em lugar nenhum. Quem operasse leria
    uma mensagem que não diz **qual dos dois arquivos** é o problema, exatamente
    no momento em que confundi-los custa o banco vivo. *Revelado por:* asserção
    sobre a MENSAGEM (`/backup/i`) e não só sobre o comportamento. **Em operação
    destrutiva, o texto do erro é parte da garantia.**

22. 🆕 **Uma sabotagem que passa pode ser um defeito real que nenhum caso mede —
    e o discriminante é o mesmo da armadilha 13.** A pergunta é *"o que
    exatamente isto passa a permitir?"*. Lá: nada (a PK já garantia). Aqui: ler a
    cobrança de outra pessoa. *Revelado por:* escrever uma sabotagem que um
    **atacante real** poderia executar — entrada controlada pelo cliente —, e não
    só um refactor interno. **Sabote pelo lado de fora, não só por dentro.**

23. 🆕 **Uma decisão escrita num arquivo pode ser contrariada noutro, e os dois
    parecem certos isolados.** `core/tenant.mjs` proíbe e-mail em log no
    cabeçalho; `http/api.mjs` logava o e-mail. Nenhuma revisão de um arquivo de
    cada vez pega. *Revelado por:* `grep` pelo CONCEITO depois de ler a decisão —
    a mesma disciplina da armadilha 15, aplicada a documentação em vez de
    allowlist.

24. 🆕 **Duas listas escritas à mão para o mesmo conjunto: a segunda envelhece
    calada.** Eu quase deixei a lista pretendida de `SEM_ASSINATURA` declarada em
    DOIS arquivos de teste. Quem acrescentasse um caminho atualizaria a que
    reprovasse primeiro e nem veria a outra. *Revelado por:* a suíte reprovar em
    um só dos dois arquivos. **Uma lista pretendida tem UM dono; os outros
    arquivos afirmam PROPRIEDADES** (`X está em SEM_ASSINATURA`), não a lista.

25. 🆕 **Um portão parcial que não diz o que não pega é lido como completo.** O
    portão de log varre nomes no texto da chamada, então `log.info('app', \`abra
    manualmente: ${url}\`)` — com o token dentro de `url` — é invisível para ele.
    *Revelado por:* medir 106 chamadas / 0 suspeitas e então perguntar *"onde eu
    esconderia uma?"*. **Todo portão estático deve escrever, no próprio texto,
    qual defeito não alcança.**

---

## 4. O terreno da Fase E, medido

### 4.1 O que a Fase D entregou e você vai consumir

```bash
node -e "import('./src/manutencao.mjs').then(m=>console.log(Object.keys(m).join(' ')))"
# migrarTenants PREFIXO_PRE_RESTAURACAO restaurarTenant
```

- `migrarTenants(dirDados, {dirMigrations, silencioso, aoTerminarTenant})` →
  `{ ok, vazio, total, migrados, falharam, motivo, registro, tenants[] }`,
  cada tenant com `{ tenant, aplicadas[], backup, versaoSchema, erro, duracaoMs }`;
- `restaurarTenant(dirDados, tenant, caminhoBackup)` →
  `{ tenant, backup, destino, seguranca, integridade }`, e **lança** se o backup
  não for daquele assinante ou não prestar;
- `montarExportacao(db, {agora})` — a exportação em memória;
- `criarServidor(preparado, { …, buscarStripe })` — o `fetch` injetável da borda
  do Stripe. `null` significa "o de verdade";
- e o que já existia: `criarResolvedor`, `aplicarEvento`, `temAcesso`,
  `retencaoVencida`, `provisionarAssinante`, `excluirAssinante`, `stripe.chamar`.

### 4.2 ⛔ O que a Fase D NÃO fez, e você não pode presumir

Nomeado com precisão, porque presumir aqui custa caro:

1. **NADA roda periodicamente. Não há agendador de espécie nenhuma neste app.**
   ```bash
   grep -rn "setInterval\|\bcron\b" src/ servidor*.mjs
   # 1 resultado em 17/08/2026, e é um COMENTÁRIO em integracoes/telegram.mjs
   # explicando por que o polling do Telegram NÃO usa setInterval.
   ```
   ⚠️ Duas leituras erradas cabem nesta linha, e as duas foram cometidas ao
   escrevê-la: sem `\b`, `cron` casa dentro de `sincronizacao` e devolve dez
   linhas de ruído que parecem agendador; e com `\b` sobra uma ocorrência que
   **é prosa**. Uma varredura por palavra lê comentário — leia o que ela achou
   antes de concluir presença ou ausência.
   A consequência concreta: **ninguém apaga assinante com retenção vencida.** Os
   90 dias acabam e o diretório fica lá, para sempre, até alguém digitar um
   comando — e o comando também não existe (item 2).
2. **A exclusão a pedido do titular NÃO tem rota, e a por retenção não tem
   ferramenta.** `excluirAssinante(dirDados, tenant, { forcar })` existe, tem
   teste, e **zero chamadores em produção**:
   ```bash
   grep -rn "excluirAssinante" src/ servidor*.mjs
   ```
   É a armadilha 4 outra vez, e agora sobre a operação mais destrutiva do app.
3. **Ninguém sabe quantos assinantes existem sem abrir o banco.** Não há
   `GET /api/plataforma/...` nem comando de listagem: contar ativos, em graça e
   cancelados exige `sqlite3` na mão. `ADR-0045 §5`.
4. **A rotação do segredo do webhook não tem procedimento escrito.** A
   verificação já aceita vários `v1` (`tests/stripe.test.mjs`, caso `ROTAÇÃO`),
   e o app aceita **um** segredo por vez em `configHospedado` — então a rotação
   real exige uma janela em que os dois valem, e isso não existe.
5. **Interrupção no meio.** `provisionarAssinante` compensa. `migrarTenants` é
   recuperável rodando de novo, mas **não relata execução interrompida**: o
   relatório só sai no fim. Importação em massa segue não medida.
6. **O `Dockerfile` não foi revisto para o modo multi-assinante**, e a Fase D não
   o tocou. Ele não roda `migrar:frota`, e nada garante que o volume montado é o
   `YF_DIR_DADOS` que o app lê.
7. **Nenhum valor de dinheiro vindo do Stripe é lido pelo app**, e `paraCentavos`
   continua recusando `number`. Se a Fase E passar a ler (para uma tela de
   faturas, por exemplo), é lá.
8. **O despejo do cache de bancos abertos não existe**, com o número medido:
   ~800 KB de RSS por assinante, parede em **500–600** num container de 512 MB.
   Descritores de arquivo **não foram medidos**.

---

## 5. FASE E — o que roda sozinho, e o que ninguém apagou

### 5.1 A retenção que ninguém executa `[P0]`

O app promete apagar depois de 90 dias e **não tem como fazê-lo**. Hoje o dado de
um ex-cliente fica no volume indefinidamente, o que é o oposto da promessa — e,
dependendo de onde ele mora, é obrigação legal descumprida com a documentação
dizendo o contrário.

- um comando que liste assinantes com `retencaoVencida` **e** apague, com
  relatório por assinante, na forma de `migrarTenants` (nunca aborta, nomeia
  quem falhou);
- ⛔ **modo seco por default.** Uma ferramenta cujo primeiro efeito é apagar
  banco de cliente não pode ter o apagar como default de linha de comando;
- ⛔ **e ela não pode apagar quem não venceu.** `excluirAssinante` já recusa sem
  `forcar` — não passe `forcar` neste caminho, em hipótese nenhuma.

⚠️ **Escreva o teste com um assinante VENCIDO, um DENTRO do prazo e um ATIVO**, e
confira que os dois últimos continuam no disco. Com só o vencido, "apagou o
certo" e "apagou todos" são indistinguíveis.

### 5.2 A exclusão a pedido do titular `[P1]`

`excluirAssinante(…, { forcar: true })` existe e não tem chamador. Ou ligue-a a
uma superfície, ou declare em ADR que a exclusão a pedido é atendida à mão por um
humano — "existe e ninguém chama" não é nenhuma das duas.

⚠️ Se ligar a uma rota: ela apaga o banco de quem está fazendo a requisição, e
depois disso não há a quem responder. Pense na ordem (responder, depois apagar?
apagar, depois responder o quê?) e no que acontece se o cliente reenviar.

⚠️ E ela **não pode** ser alcançável por engano: é a única rota do app que
destrói dado por desenho. Considere exigir confirmação explícita no corpo, e não
apenas o método `DELETE`.

### 5.3 Saber quantos são, sem abrir o banco `[P1]`

Métricas de cobrança (quantos ativos, em graça, cancelados, em retenção) sem
consultar o Stripe a cada tela. O registro já tem tudo — falta a superfície.

⚠️ **Isto NÃO é rota de assinante.** Se virar rota, é de **plataforma**, e o
conjunto `PLATAFORMA` tem hoje um único membro com quatro exceções declaradas.
Acrescentar um segundo exige decidir, uma por uma, quais das quatro valem — e o
portão de `webhook.test.mjs` vai reprovar, o que é ele funcionando.

### 5.4 Rotação do segredo do webhook `[P1]`

A verificação aceita vários `v1`; `configHospedado` aceita **um** segredo. Ou o
app passa a aceitar dois durante uma janela, ou o procedimento escrito diz que a
rotação implica perder eventos por alguns segundos — e diz quantos.

### 5.5 O `Dockerfile` e o deploy com frota `[P1]`

Ele não roda `migrar:frota`. Decida onde a migração entra (entrypoint? passo
separado do deploy?) e escreva. ⚠️ Rodar migração **no entrypoint** de N réplicas
faz N processos migrarem a mesma frota ao mesmo tempo — o SQLite sobrevive, e o
relatório de cada um mente sobre o dos outros.

### 5.6 Despejo no cache de bancos abertos `[P2]`

Só quando houver por quê: a parede medida é **500–600** assinantes ativos
simultâneos num container de 512 MB. Antes disso, medir descritores de arquivo
(não medidos) vale mais que implementar.

### 5.7 Dinheiro vindo do Stripe `[P2]`

Ainda sem leitor. Se aparecer, unidade menor inteira casa com centavos, moeda
**explícita**, e `paraCentavos` continua recusando `number`.

---

## 6. FASE F — o que fica para depois

1. **Interrupção no meio da importação em massa**, não medida.
2. **Múltiplas réplicas.** Todo o desenho pressupõe **um** processo por volume.
   Duas réplicas sobre o mesmo SQLite é outra arquitetura, não um ajuste.
3. **Relato de execução interrompida** da migração da frota.
4. **Papéis e escopos dentro de um assinante.** Hoje é um usuário por banco, por
   desenho (`ADR-0043 §4`).

---

## 7. FASE G — verificação executável

Não declare nada pronto por inspeção. Execute e **cole**.

```bash
npm test    # 628 hoje; 627 passam; a 1 falha é a ambiental da §1.1
```

**Não use lista curada de portões.** `npm test` é `node --test`, que descobre os
**37** arquivos de `tests/` sozinho — é a enumeração, e é ela que vale.

Checklist de sabotagem — cada portão novo **visto reprovando** antes de valer:

- [ ] a varredura de retenção apagando assinante **dentro** do prazo → reprova
- [ ] a varredura de retenção apagando o assinante **ativo** → reprova
- [ ] modo seco apagando de verdade → reprova
- [ ] exclusão a pedido alcançável sem confirmação explícita → reprova

Os da Fase D, que têm de continuar verdes:

- [ ] `migrarUm` relançando em vez de coletar → `manutencao.test.mjs` cai em 1
- [ ] lista vazia se declarando sucesso → `manutencao.test.mjs` cai em 1
- [ ] `restaurarTenant` copiando antes de conferir → cai em 2
- [ ] guarda de pertencimento do backup removida → cai em 1
- [ ] backup de migração num diretório compartilhado → cai em 3
- [ ] o ativo alcançando `/api/retencao/exportar` → `retencao.test.mjs` cai em 2
- [ ] `retencaoVencida` ignorada na rota de retenção → cai em 1
- [ ] `/api/retencao/exportar` trocado por `SEM_ASSINATURA` → cai em 5
- [ ] o `customer` do portal vindo do corpo → `portal.test.mjs` cai em 1
- [ ] `/api/cobranca/portal` fora de `SEM_ASSINATURA` → cai em 3
- [ ] o e-mail de volta ao log → `observabilidade.test.mjs` cai em 1

Os da Fase C, que também têm de continuar verdes:

- [ ] `timingSafeEqual` → `===` no HMAC → `stripe.test.mjs` cai em 1 (o estático)
- [ ] janela de replay removida → `stripe.test.mjs` cai em 3
- [ ] status desconhecido → `ativa` → `stripe.test.mjs` cai em 1
- [ ] PK de `stripe_eventos` removida → `cobranca.test.mjs` cai
- [ ] evento gravado fora da transação → `cobranca.test.mjs` cai em 3+
- [ ] outra rota em `SEM_ORIGEM` → `webhook.test.mjs` cai em 1
- [ ] entitlement removido → `multiassinante.test.mjs` cai em 5+
- [ ] `Host` sem assinante caindo no banco base → `multiassinante.test.mjs` cai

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
5. ADRs escritos **quando o código existir**: **0046** (a retenção que executa) e
   **0047** (o que ficou fora do agendamento, e por quê). **0044** e **0045** já
   estão em `docs/decisoes.md`.
6. Nenhum segredo versionado, e nenhuma PII em log.
7. As **11 regras** do README seguem 11. Se a Fase E acrescentar uma 12ª, **o
   título da seção tem de mudar junto** — ele diz o número.

### 8.2 O que reportar ao fim

- comando executado, na íntegra, e saída **medida** — não parafraseada;
- toda falha explicada;
- **o que NÃO foi verificado, nomeado.** Ausência de teste é ausência de teste,
  não presença de defeito nem de correção;
- backlog do que sobrou, priorizado;
- **armadilhas novas**, numeradas a partir da **26**, no formato da §3.1.

### 8.3 Promoção para LIVE — passo humano, fora deste prompt

Não execute. O checklist, atualizado com o que a Fase D acrescentou:

- [ ] tudo acima verde em **test mode**
- [ ] chaves live em ambiente, nunca versionadas
- [ ] endpoint de webhook live registrado, com **secret próprio**
- [ ] **Payment Link** criado no painel (a venda não sai do app — `ADR-0045 §2`),
      em modo assinatura, e o e-mail que ele coleta é o que o cliente vai usar
      para criar a conta
- [ ] `YF_DOMINIO_ASSINANTES` declarada **e presente em `YF_HOSTS`**
- [ ] **DNS curinga e certificado curinga** para o subdomínio por assinante
- [ ] uma assinatura real de ponta a ponta, com **cartão do próprio dono**,
      cancelada em seguida — é o único passo que prova que o `whsec_` está certo
- [ ] conferir que o assinante consegue **criar a conta** no subdomínio dele com
      o e-mail da assinatura, e que outro e-mail leva 403
- [ ] abrir o **portal de cobrança** por `POST /api/cobranca/portal` com a conta
      real, e conferir que ele abre também com a assinatura **vencida**
- [ ] `npm run migrar:frota` executado num deploy real, com a saída guardada
- [ ] **restauração de backup testada depois de haver cliente real**, com o
      serviço parado, e o `pre-restauracao-*.db` conferido
- [ ] exportação de retenção testada com uma conta cancelada de verdade
- [ ] plano de rollback escrito: como desligar a venda (o Payment Link) sem
      derrubar quem já pagou

---

## 9. O que NÃO fazer

- Não instale nada, nem o SDK do Stripe — ele já foi dispensado e não volta.
- Não apague `node_modules` (foi negado quatro vezes; não insista).
- Não escreva na conta Stripe **live** — nem Payment Link.
- Não afrouxe `SEM_ORIGEM`, `PLATAFORMA`, `SEM_ASSINATURA` nem `RETENCAO` para
  resolver um problema novo. Cada um tem portão de pertinência exata, e a
  reprovação é ele funcionando.
- **Não amanse o recíproco de `multiassinante.test.mjs`.** Se a sua rota nova o
  faz reprovar, ou ela está errada, ou ela precisa de conjunto próprio **com
  portão próprio no mesmo commit** — foi o que a `RETENCAO` fez.
- Não confie no redirect do checkout como prova de pagamento.
- **Não afrouxe `registrar_`.** A §B.4 do prompt da Fase B pedia isso, e a
  medição mostrou que seria uma regressão.
- **Não normalize identificador de tenant.** Recuse (armadilha 9). ⚠️ Isso **não**
  vale para o header `Host`, que é insensível a caixa por especificação.
- **Não inverta a ordem de `restaurarTenant`** (confere, depois copia), e não
  remova a guarda de pertencimento por caminho: dois bancos de assinante são
  indistinguíveis por conteúdo.
- **Não faça a migração da frota abortar no primeiro erro**, e não faça lista
  vazia responder sucesso.
- Não reimplemente o descarte de evento fora de ordem: `definirEstado` já o faz.
- Não converta o app para `async` "de passagem": são 413 chamadas síncronas.
- Não invente número de negócio. Graça (3), retenção (90), tolerância de replay
  (300 s) e limite do webhook (256 KB) estão decididos; o resto, **pergunte**.
- Não amanse portão para fechar tarefa — e se achar que o portão está errado,
  **meça antes** (armadilhas 8, 13, 20 e 22).
- **Não escreva portão para uma mudança que não é defeito** (armadilha 13), e
  **não conclua que uma sabotagem que passou é inofensiva** sem responder *o que
  exatamente isto passa a permitir?* (armadilha 22).

---

## 10. ⛔ ÚLTIMA TAREFA — gere o próximo prompt

**Antes de encerrar, escreva `PROMPT-SAAS-FASE-F.md` na raiz do repositório**,
seguindo a estrutura deste documento. Isto não é opcional e não é enfeite: é o
que permite a próxima sessão começar sem redescobrir o terreno.

Ele tem de:

1. **abrir com o estado medido**, não com o pretendido: saída de `npm test`,
   `git log --oneline master..HEAD`, e o que mudou desde este documento;
2. **carregar as regras invioláveis** (§2), o método (§3) e o "o que não fazer"
   (§9) **na íntegra** — o próximo prompt é auto-contido, e um documento que
   depende deste para ser seguro não é auto-contido;
3. **atualizar a lista de armadilhas** da §3.1, numerando as novas a partir da
   **26**, cada uma com o que a revelou;
4. **trazer os números NOVOS com o comando ao lado.** Todo número que você
   afirmar tem de vir de um comando que a próxima sessão possa repetir. Número
   herdado sem comando é boato;
5. **nomear o que ficou por fazer**, com prioridade, e **o que não foi
   verificado** — separando as duas coisas;
6. **repetir esta §10**, apontando para o documento seguinte
   (`PROMPT-SAAS-FASE-G.md`, e assim por diante). A cadeia não pode se
   interromper por esquecimento.

⚠️ **Escreva o prompt seguinte contra o que você MEDIU, não contra o que este
documento previu.** Se a Fase E mostrou que uma premissa daqui estava errada, o
próximo documento diz isso com o comando que a derrubou — é assim que a §1.3
deste existe, e é a parte mais valiosa dele.
