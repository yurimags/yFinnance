# PROMPT — yFinnance SaaS, Fase F: o que sobrou quando tudo já roda

> Execute este documento inteiro, na ordem. Ele é auto-contido: não presuma nada
> que não esteja aqui ou no repositório. **Todo número que ele afirma foi medido
> em 17/08/2026, com o comando ao lado — refaça-os antes de confiar.**
>
> Continuação de `PROMPT-SAAS-FASE-E.md`, cuja Fase E foi executada. O que mudou
> está na §1, e a §1.3 traz **cinco** coisas que a Fase E mediu e que contradizem
> o que se esperava — inclusive um defeito que o próprio portão da tarefa
> encontrou, uma sabotagem que passou por um motivo NOVO, e uma afirmação de
> ausência deste próprio documento que a Fase E poluiu ao documentá-la.

---

## 0. Onde o trabalho parou

O yFinnance (`C:\financas`) é um controle financeiro pessoal, Node >= 22, ESM,
`node:sqlite` + stdlib, **zero dependência NPM**. Ganhou modo hospedado
(ADR-0040), isolou assinantes por instância (ADR-0041), cobra (ADR-0042), tem o
terceiro modelo de ameaça registrado (ADR-0043), opera com N clientes dentro
(ADR-0044, ADR-0045) e agora **cumpre a promessa dos 90 dias** (ADR-0046) e
**registra o que decidiu não automatizar** (ADR-0047).

A Fase E fez E.1, E.2, E.3, E.4 e E.5. **Não escreveu uma linha de agendador, e
isso agora é decisão registrada, não lacuna.**

**Branch:** `saas/stripe-assinaturas`.

```bash
git log --oneline master..HEAD | head -8
```

```
505f011 docs(adr): ADR-0046 (a retencao que executa) e ADR-0047 (o que ficou fora)
946189e chore(deploy): a migracao da frota NAO entra no entrypoint, e o volume ganha portao (E.5)
b28363d feat(cobranca): DOIS segredos de webhook durante a janela de rotacao (E.4)
07b8840 feat(exclusao): o titular apaga a propria conta, com CONFIRMACAO no corpo (E.2)
f033c6f feat(retencao): a varredura que APAGA o vencido, e a contagem da frota (E.1 + E.3)
c41a8e7 docs: prompt da Fase E — o que roda sozinho, e o que ninguem apagou
191cfe4 docs(adr): ADR-0044 (frota) e ADR-0045 (o que a operacao exigia), e o cache MEDIDO
cf6b103 fix(log): o e-mail do dono sai do log, e o portao ve o defeito (D.7)
```

---

## 1. O que a Fase E mediu, e o que ela mudou

### 1.1 Baseline atual

```bash
npm test
# ℹ tests 663 · ℹ pass 662 · ℹ fail 1
```

Eram 628/627. A **única** falha continua sendo ambiental:
`tests/local.test.mjs`, o portão que exige ausência de `node_modules`.

⚠️ **O dono autorizou apagar e o `rm -rf` foi NEGADO na camada de permissão, em
cinco sessões seguidas.** Não insista. Reporte a falha e siga — ela não é sua.

```bash
node -e "const p=require('./package.json');console.log(p.dependencies,p.devDependencies)"
# {} {}
```

`dependencies` e `devDependencies` vazios continuam sendo Definition of Done.

```bash
ls tests/*.test.mjs | wc -l          # 41 (eram 37)
ls src/migrations | wc -l            # 13 (inalterado)
ls src/migrations-assinantes | wc -l # 2  (inalterado)
ls src/ferramentas/*.mjs | wc -l     # 6  (eram 4)
grep -c "^## ADR-" docs/decisoes.md  # 47 (eram 45)
```

⚠️ **A Fase E também não criou migration nenhuma**, e isso é medição, não
esquecimento: nada do que ela fez muda schema. Ela apaga linhas e diretórios, lê
o registro, e conta.

### 1.2 O que existe agora e não existia

| | |
|---|---|
| `manutencao.mjs#varrerRetencao` | apaga quem venceu os 90 dias — **seco por default** |
| `manutencao.mjs#contarAssinantes` | a frota por estado, mais órfãos e sem-diretório |
| `src/ferramentas/varrer-retencao.mjs` | `npm run retencao:varrer [-- --aplicar] [--json]`, saída 0/1/**2**/3 |
| `src/ferramentas/contar-assinantes.mjs` | `npm run assinantes:contar [-- --json]`, saída 0/3 |
| `src/core/exclusao.mjs` | **arquivo novo** — `excluirAssinante` mudou de casa, e `CONFIRMACAO_EXCLUSAO` |
| `DELETE /api/assinante` | a única rota que destrói dado de cliente por desenho |
| `tenants.mjs#fecharTenant` | despejo do cache **por evento**, não por pressão de memória |
| `resolvedor.dirDados` | exposto — a exclusão precisa dele, e derivá-lo de `raiz` seria reimplementar `raizDosTenants` invertida |
| `stripe.webhookSecrets` | lista; `webhookSecret` singular agora é **derivado** dela |
| `tests/retencao-varredura.test.mjs` | 10 casos — a fixture de TRÊS assinantes, e um portão estático |
| `tests/exclusao.test.mjs` | 11 casos — cada recusa confere o DISCO depois |
| `tests/rotacao.test.mjs` | 9 casos — inclusive o ponta a ponta na ROTA |
| `tests/deploy.test.mjs` | 5 casos — o `Dockerfile` e o `.env.example` |
| `docs/decisoes.md` | **ADR-0046** (a retenção que executa) e **ADR-0047** (o que ficou fora) |

Conjuntos exportados e governados por portão (medidos):

```bash
node -e "import('./src/http/rotas.mjs').then(m=>console.log(
  'SEM_TOKEN:',m.SEM_TOKEN.size,'PLATAFORMA:',m.PLATAFORMA.size,
  'SEM_ORIGEM:',m.SEM_ORIGEM.size,'SEM_ASSINATURA:',m.SEM_ASSINATURA.size,
  'RETENCAO:',m.RETENCAO.size,'LIMITE_WEBHOOK:',m.LIMITE_CORPO_WEBHOOK))"
# SEM_TOKEN: 7  PLATAFORMA: 1  SEM_ORIGEM: 1  SEM_ASSINATURA: 7  RETENCAO: 1  LIMITE_WEBHOOK: 262144
```

⚠️ **NENHUM dos cinco conjuntos mudou de tamanho na Fase E**, e isso é o
resultado que se queria: a rota mais destrutiva do app entrou **sem** exceção
nenhuma. Ela é a primeira rota nova desde a Fase C que não precisou de um.

```bash
node -e "import('./src/http/api.mjs').then(m=>console.log('ROTAS:',m.ROTAS.length))"
# ROTAS: 91    (eram 90 — entrou o DELETE /api/assinante)

node -e "import('./src/manutencao.mjs').then(m=>console.log(Object.keys(m).join(' ')))"
# PREFIXO_PRE_RESTAURACAO contarAssinantes migrarTenants restaurarTenant varrerRetencao

node -e "import('./src/core/exclusao.mjs').then(m=>console.log(Object.keys(m).join(' '),m.CONFIRMACAO_EXCLUSAO))"
# CONFIRMACAO_EXCLUSAO excluirAssinante APAGAR MINHA CONTA

node -e "console.log(Object.keys(require('./package.json').scripts).join(' '))"
# iniciar iniciar:sem-navegador iniciar:hospedado backup migrar:frota
# restaurar:tenant retencao:varrer assinantes:contar test test:verboso
```

### 1.3 ⛔ Cinco coisas que a Fase E mediu, e que contradizem o esperado

Esta seção é a mais valiosa deste documento. Leia antes de agir sobre qualquer
linha herdada.

**(a) Uma sabotagem passou por um motivo que nenhum discriminante anterior
cobria.** Pôr `forcar: true` na chamada de exclusão dentro de `varrerRetencao`,
com o filtro intacto, deixou os 9 casos do arquivo verdes. A armadilha 13
pergunta *"isto é defeito?"* — não, hoje: com o filtro de pé, `excluirAssinante`
só recebe quem já venceu, e para esses `forcar` não muda nada. A armadilha 22
pergunta *"o que isto passa a permitir?"* — nada. **A pergunta que a pega é uma
terceira**: *o que isto impede a suíte de pegar?* Medido, trocando o filtro por
`const vencidos = todos`: sem `forcar` a suíte reprova 4 casos (a segunda guarda
barrou); com `forcar`, apagaria os três assinantes e só um portão **estático**
sobreviveria. É a armadilha 26.

**(b) O portão da tarefa achou um defeito na tarefa, e o defeito era meu.**
`.filter(Boolean)` sobre a lista de segredos não remove `'  '` — espaço é
truthy. Uma entrada só de espaço (resíduo típico de lista colada em painel de
variáveis) virava chave **válida e errada**, e o webhook respondia **400**
("assinatura não confere") onde a verdade era **500** ("não configurado"). A
diferença decide se o Stripe reenvia: com 400 ele desiste em três dias. O caso
que pegou isso foi escrito antes do código passar, e reprovou na primeira
execução.

**(c) `fecharTenant` não é higiene, é a garantia — e o modo de falha foi
medido.** Removendo `ctx.resolvedor.fecharTenant(ctx.tenant)` de
`http/api.mjs`, `tests/exclusao.test.mjs` reprova 4 casos com

```
DELETE /api/assinante -> 500: EPERM, Permission denied: …\tenants\t<id>
```

O `rmSync` nem começa. ⚠️ **Em Linux ele passa**, e o defeito fica pior: sobra
uma conexão escrevendo num inode sem nome, sem erro e sem persistir nada. **Isso
último é raciocínio, não medição — esta sessão rodou só em Windows.**

**(d) Documentar uma ausência POLUI a varredura que a prova.** O
`PROMPT-SAAS-FASE-E.md §4.2` mandava rodar

```bash
grep -rn "setInterval\|\bcron\b" src/ servidor*.mjs
```

e dizia "1 resultado, e é um COMENTÁRIO". Hoje são **dois**, e o segundo também é
comentário — é a linha de `varrer-retencao.mjs` que explica *"quem chama este
comando é o cron do host"*. A ausência continua verdadeira e a varredura ficou
mais barulhenta **por causa da documentação dela**. É a armadilha 27, e ela vale
para toda afirmação de ausência que este documento faz.

**(e) O 405 desta API vem de uma camada acima da rota, e a mensagem não é
contrato.** `GET /api/assinante` responde 405 com *"esta rota altera estado e não
aceita GET"* — texto de `avaliar`, não do roteador, e a rota nunca chega a ser
escolhida. Um caso que exigia a lista de métodos no texto reprovou, e o portão
estava certo. **Em rota nova, afirme o STATUS; a mensagem é implementação da
camada que respondeu, e você pode não saber qual é.** É a armadilha 29.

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
| frota vazia | **`ok: false`, saída 3** (`ADR-0044 §2`) |
| exportação na retenção | rota **própria**, regra mais estreita que `temAcesso` (`ADR-0045 §1`) |
| primeira venda | **Payment Link** do painel, fora do app (`ADR-0045 §2`) |
| despejo por pressão de memória | **não implementado**, com o número medido (`ADR-0045 §4`) |
| **agendador dentro do processo** | **não existe e não vai existir** — quem agenda é o cron do host (`ADR-0047 §1`) |
| **varredura de retenção** | **seca por default**; `--aplicar` é obrigatório (`ADR-0046 §2`) |
| **`forcar` no caminho da varredura** | **nunca** — a segunda guarda é o que faz o portão ver (`ADR-0046 §3`) |
| **métricas da frota** | **comando**, não rota — para não pôr um 2º membro em `PLATAFORMA` (`ADR-0047 §2`) |
| **exclusão a pedido** | **rota `DELETE`** com frase de confirmação + `tenant` no corpo (`ADR-0047 §3`) |
| **exclusão imediata de quem já cancelou** | **manual**, por um humano (`ADR-0047 §3`) |
| **rotação do webhook** | **lista** em `STRIPE_WEBHOOK_SECRET`, procedimento em `.env.example` (`ADR-0047 §4`) |
| **`migrar:frota` no container** | **fora do entrypoint** — N réplicas mentiriam no relatório (`ADR-0047 §5`) |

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
7. ⛔ **São TRÊS as operações capazes de destruir dado de cliente sem volta**, e
   a Fase E acrescentou duas delas:
   - `restaurarTenant` — nunca contra `YF_DIR_DADOS` de produção em
     desenvolvimento, e nunca invertendo a ordem (confere, depois copia);
   - `varrerRetencao(..., { aplicar: true })` e `npm run retencao:varrer --aplicar`
     — apaga **N** assinantes numa chamada. **Rode sempre o modo seco primeiro**;
   - `DELETE /api/assinante` — apaga o assinante da própria requisição.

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
    injeta o duplo na pilha HTTP inteira.
12. **Nenhuma varredura externa.**

### 2.5 Publicação

13. **Não publique nem inicie o modo hospedado sem autorização humana
    explícita.** Nem para "testar rapidinho".

### 2.6 ⛔ O conector Stripe está em LIVE, e só

Medido na Fase D: `list_available_accounts_or_orgs` devolve **uma** conta,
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
    commit ou resposta. Placeholder sempre. `.env.example` tem portão próprio, e
    desde a Fase E ele também confere a forma da lista de rotação.
15. **Nem PII em log.** `tests/observabilidade.test.mjs` reprova se voltar. O
    portão varre **nomes** no texto da chamada — um valor sensível atrás de
    variável de nome inocente é invisível para ele.
16. Se encontrar um segredo versionado: **não o imprima**, reporte só o caminho.

---

## 3. Método de trabalho, para toda tarefa

1. **Reproduza antes de corrigir.** Sem comando que mostre o defeito, é
   suspeita — vira item de backlog, não vira edição.
2. **Menor mudança possível**, com **teste de regressão no mesmo commit**.
3. **Veja o teste reprovar** contra o código antigo. Teste que nunca foi visto
   falhando não é portão. Na Fase E isso rodou **13 sabotagens**, achou um
   defeito na própria tarefa (§1.3b) e revelou uma classe nova de sabotagem
   (§1.3a).
4. **Escreva o teste contra a FONTE** (README, ADR, schema, doc do Stripe), nunca
   copiando o valor que o código produz hoje.
5. **Não amanse o portão.** Se um teste reprova depois da sua mudança, a hipótese
   default é que o portão está certo. **Se for o teste que está errado, prove
   com uma medição antes de mudá-lo** — ver armadilhas 8, 13, 20 e 29.
6. Um defeito = um commit. Achado novo vira backlog, não anexo.
7. Ao fim de **cada** tarefa: `npm test`, **saída colada**, toda falha explicada.

### 3.1 Armadilhas medidas — 1 a 5 da Fase A, 6 a 12 da Fase B, 13 a 18 da Fase C, 19 a 25 da Fase D, **26 a 29 da Fase E**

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
    ⚠️ **A Fase E acrescentou uma medição a esta:** um heredoc `<<'FIM'` com
    crase e acento dentro **abortou o shell** (`unexpected EOF`). Para escrever
    bloco grande de texto, use a ferramenta de escrita de arquivo, nunca heredoc.
    E `Add-Content -Encoding utf8` do PowerShell **duplicou a codificação UTF-8**
    de um arquivo que já era UTF-8, produzindo mojibake (`ADR-0046 M-CM-"M-bM-^BM-,`).
    Para acrescentar a arquivo com acento, leia e escreva em `node` com `'utf8'`.
13. **Uma sabotagem que passa nem sempre é portão cego — às vezes ela não é
    defeito.** *Discriminante:* ver as armadilhas 22 e **26**.
14. **Uma guarda pode ser INERTE porque a outra metade da condição já é falsa.**
    A saída é tornar o outro lado alcançável, não remover a guarda.
15. **Alargar uma camada de segurança sem alargar a irmã dela.** Ao alargar uma
    allowlist, `grep` pelo CONCEITO (`hosts`, `origem`), não pelo nome da função
    que você editou.
16. **Teste de comportamento não vê canal lateral de tempo.** Sobra portão
    estático, e ele tem de dizer qual defeito não pega.
17. **O portão de URL externa audita COMENTÁRIO, e às vezes quem cede é a
    prosa.** Discriminante: *pôr este arquivo na allowlist seria verdade sobre o
    que ele faz?* Se não, a prosa cede.
18. **Fixture que compartilha estado entre casos mede a ORDEM DE EXECUÇÃO.**
19. **Uma fixture montada por caso pode medir a si mesma.** Quando o defeito
    aponta para algo que a fixture fabricou, suspeite da fixture primeiro.
20. **O recíproco escrito à mão pode reprovar com razão e medir a coisa errada.**
    Pergunte *"o que este nome SIGNIFICA?"* antes de *"o que conserto no código?"*.
21. **Um erro pode escapar sem a palavra que o identifica.** Em operação
    destrutiva, o texto do erro é parte da garantia.
22. **Uma sabotagem que passa pode ser um defeito real que nenhum caso mede.**
    A pergunta é *"o que exatamente isto passa a permitir?"*. **Sabote pelo lado
    de fora, não só por dentro.**
23. **Uma decisão escrita num arquivo pode ser contrariada noutro**, e os dois
    parecem certos isolados.
24. **Duas listas escritas à mão para o mesmo conjunto: a segunda envelhece
    calada.** Uma lista pretendida tem UM dono; os outros arquivos afirmam
    PROPRIEDADES.
25. **Um portão parcial que não diz o que não pega é lido como completo.** Todo
    portão estático deve escrever, no próprio texto, qual defeito não alcança.

26. 🆕 **Uma sabotagem pode não permitir NADA e ainda assim DESARMAR o detector
    de outra que permite tudo — e é o terceiro discriminante, não o primeiro nem
    o segundo.** `forcar: true` na chamada de exclusão dentro de `varrerRetencao`
    deixou os 9 casos verdes. A armadilha 13 pergunta *"isto é defeito?"* (hoje,
    não). A 22 pergunta *"o que isto passa a permitir?"* (nada). **A pergunta que
    a pega é *"o que isto impede a suíte de pegar?"*.** *Revelado por:* sabotar as
    duas coisas em ordens diferentes — o filtro sozinho reprova 4 casos, o filtro
    **mais** o `forcar` não reprova nenhum. **Depois de sabotar uma guarda,
    sabote a guarda que a pegou.** Quando a resposta é "desarma um detector", o
    portão certo é ESTÁTICO, e ele tem de declarar onde é cego (armadilha 25).

27. 🆕 **Documentar uma ausência cria o termo que polui a varredura que a prova.**
    O prompt da Fase E dizia que `grep -rn "setInterval\|\bcron\b"` devolvia **1**
    linha, um comentário. Hoje devolve **2**, e a segunda é o comentário que a
    Fase E escreveu explicando *quem* agenda, já que o app não agenda. A ausência
    continua verdadeira e a evidência dela ficou mais barulhenta. *Revelado por:*
    reconferir o número do documento anterior no fim da sessão, e não só no
    começo. **Toda afirmação de ausência deste documento tem prazo de validade,
    e quem a documenta é quem a encurta — releia o que a varredura ACHOU, nunca
    só quantas linhas ela devolveu.**

28. 🆕 **`filter(Boolean)` não filtra espaço, e o custo é trocar de QUEM é a
    culpa.** `['', '  ']` vira `['  ']`: espaço é truthy. Numa lista de segredos,
    isso produz um HMAC com chave `'  '` — válido, e errado. O app respondia
    **400** ("assinatura não confere", culpa do Stripe, ele desiste em três dias)
    onde a verdade era **500** ("não configurado", culpa nossa, ele reenvia).
    *Revelado por:* um caso escrito **antes** do código passar, varrendo `['', '  ']`
    e não só `[]`. **Em toda lista vinda de ambiente, `trim` ANTES de `filter`, e
    teste a entrada invisível — não só a vazia.**

29. 🆕 **Quem responde pode ser uma camada acima da que você está testando, e aí
    a MENSAGEM não é contrato.** `GET` numa rota `DELETE` devolve 405 com o texto
    de `avaliar` (*"esta rota altera estado e não aceita GET"*), e não a lista de
    métodos que o roteador montaria — a rota nunca chega a ser escolhida. Um caso
    que exigia `/DELETE/` no texto reprovou, e o portão estava certo. *Revelado
    por:* a reprovação, e ler a mensagem MEDIDA em vez de a esperada. **Em rota
    nova, afirme o STATUS; a mensagem é implementação da camada que respondeu, e
    você pode não saber qual é.** É a armadilha 8 na forma "camada errada".

---

## 4. O terreno da Fase F, medido

### 4.1 O que a Fase E entregou e você vai consumir

```bash
node -e "import('./src/manutencao.mjs').then(m=>console.log(Object.keys(m).join(' ')))"
# PREFIXO_PRE_RESTAURACAO contarAssinantes migrarTenants restaurarTenant varrerRetencao
```

- `varrerRetencao(dirDados, { agora, aplicar, silencioso })` →
  `{ ok, seco, total, vazio, vencidos, apagados, falharam, motivo, assinantes[] }`,
  cada um com `{ tenant, retencaoAte, apagado, diretorio, erro }`. **Sem PII.**
  ⛔ `aplicar` default `false`;
- `contarAssinantes(dirDados, { agora })` →
  `{ total, porEstado, comAcesso, emGraca, emRetencao, retencaoVencida,
     diretoriosOrfaos[], semDiretorio[] }`. Só lê;
- `excluirAssinante(dirDados, tenant, { agora, forcar })` — **agora em
  `src/core/exclusao.mjs`**, reexportada por `provisionar.mjs`;
- `CONFIRMACAO_EXCLUSAO` — a string `'APAGAR MINHA CONTA'`, comparada literal;
- `resolvedor.fecharTenant(tenant)` → `boolean`, e `resolvedor.dirDados`;
- `verificarAssinatura(corpo, cabecalho, segredo)` — `segredo` aceita
  `string | string[]`, com `trim` e `filter` internos;
- e o que já existia: `migrarTenants`, `restaurarTenant`, `montarExportacao`,
  `criarResolvedor`, `aplicarEvento`, `temAcesso`, `retencaoVencida`,
  `provisionarAssinante`, `stripe.chamar`, `criarServidor({ buscarStripe })`.

### 4.2 ⛔ O que a Fase E NÃO fez, e você não pode presumir

1. **Continua sem agendador, e agora isso é DECISÃO (`ADR-0047 §1`), não lacuna.**
   ```bash
   grep -rn "setInterval\|\bcron\b" src/ servidor*.mjs
   # 2 resultados em 17/08/2026, e os DOIS são comentários — ver armadilha 27
   ```
   **Não reabra.** O que falta não é código: é o cron do host chamar
   `npm run retencao:varrer -- --aplicar`, e **nada no app avisa se ninguém o
   configurar**. `npm run assinantes:contar` acusa (`retencaoVencida > 0` emite
   aviso), mas alguém tem de rodá-lo. Essa lacuna é de operação.
2. **A exclusão IMEDIATA de quem já cancelou não tem superfície.** A rota exige
   `temAcesso`, de propósito (`ADR-0047 §3`). Um cancelado que peça apagamento
   imediato é atendido por um humano rodando `excluirAssinante(…, {forcar:true})`
   — que não tem ferramenta de linha de comando própria:
   ```bash
   grep -rn "forcar" src/ferramentas/
   # 0 resultados
   ```
3. **Nenhum portão impede o ciclo `api → provisionar → app → rotas → api` de
   voltar.** A Fase E o evitou movendo `excluirAssinante` para `core/`, e a
   reexportação em `provisionar.mjs` faz o nome antigo continuar funcionando —
   ou seja, alguém que importe `provisionar.mjs` dentro de `http/` reintroduz o
   ciclo e **a suíte não diz nada**. ESM tolera; este projeto não.
4. **Erro de `fs` devolve o caminho ABSOLUTO do servidor no corpo da resposta.**
   Medido, com o despejo do cache removido:
   `{"erro":"EPERM, Permission denied: \\\\?\\C:\\…\\tenants\\t<id>"}`.
   Não é desta rota — é `e.message` subindo pelo `catch` genérico de
   `rotas.mjs` para **qualquer** erro de `fs` em **qualquer** rota. Não foi
   corrigido, e não foi medido em quantas rotas é alcançável.
5. **`varrerRetencao` herdou a limitação de `migrarTenants`: o relatório só sai
   no fim.** Interrupção no meio de uma varredura de N assinantes não é relatada;
   o que já foi apagado, foi.
6. **Descritores de arquivo continuam NÃO MEDIDOS**, e o número de RSS por
   assinante **não foi remedido nesta sessão** — os ~800 KB e a parede de 500–600
   são herdados da Fase D (`node infra/medir-frota.mjs N`). `fecharTenant` existe
   agora e é o primitivo que um despejo usaria, mas **não há política de despejo**.
7. **Nenhum valor de dinheiro vindo do Stripe é lido pelo app**, e `paraCentavos`
   continua recusando `number`.
8. **O `Dockerfile` foi revisto e documentado, mas nada verifica que o pipeline
   real chama `migrar:frota`.** `tests/deploy.test.mjs` lê texto — não constrói
   imagem, não sobe container, não monta volume. Isso é declarado no cabeçalho
   dele, e continua sendo passo humano da §8.3.

---

## 5. FASE F — o que sobrou quando tudo já roda

### 5.1 O caminho de dado do erro `[P0]`

Qualquer erro de `fs` em qualquer rota devolve `e.message` no corpo, e `fs`
carimba o **caminho absoluto** dentro da mensagem. Medido (§4.2 item 4). Num app
local isso é inofensivo; hospedado, é a estrutura do volume do servidor
respondida a quem provocar um erro de disco.

- decida o que sai no corpo de um 500 e o que fica só no log;
- ⚠️ **`e.message` também é o que carrega os erros ÚTEIS** — `ErroDeDominio`,
  `ErroDeAssinatura`, `ErroDeStripe`, `ErroDeBackup` têm mensagem escrita para o
  cliente ler. Trocar tudo por "erro interno" quebraria a interface inteira;
- ⚠️ e o portão tem de medir **quantas** rotas eram alcançáveis, não só que a
  nova não é. Uma correção que conserta um caminho e deixa dez é pior que
  nenhuma, porque parece resolvida.

### 5.2 A exclusão imediata de quem já cancelou `[P1]`

O `ADR-0047 §3` declara que é manual. "Manual" hoje significa abrir um `node -e`
e chamar `excluirAssinante` com `forcar: true` — sem comando, sem confirmação,
sem registro de que aconteceu.

- ou uma ferramenta com o alvo NOMEADO e confirmação explícita, na forma de
  `restaurar:tenant`;
- ⛔ **e ela NÃO pode ser a varredura com uma flag a mais.** `forcar` não pode
  encostar no caminho da varredura em hipótese nenhuma (`ADR-0046 §3`, portão
  estático em `tests/retencao-varredura.test.mjs`);
- ⚠️ pense no que fica registrado. A exclusão a pedido some com a linha do
  registro, então **não há onde anotar que ela foi pedida** — e a próxima pessoa
  a perguntar "o que houve com este cliente?" não tem a quem perguntar.

### 5.3 O portão que impede o ciclo de módulos voltar `[P1]`

`http/` não pode importar `provisionar.mjs`, `manutencao.mjs` nem `app.mjs`, e
nada afirma isso. É barreira sem portão, exatamente como `SEM_TOKEN` era antes da
`T-A.1`.

⚠️ Um portão de `import` é fácil de escrever e fácil de escrever **cego**: ele
tem de ver o defeito que existe para pegar (injete um `import` proibido e
confirme a reprovação), e tem de declarar o que não pega — `import()` dinâmico,
por exemplo.

### 5.4 Relato de execução interrompida `[P2]`

`migrarTenants` e `varrerRetencao` só relatam no fim. Uma varredura interrompida
no meio deixou N assinantes apagados e não disse quais.

⚠️ As duas já aceitam `aoTerminarTenant`/têm o laço no lugar certo. O que falta é
decidir **onde** o relato incremental cai, e "num arquivo no volume" tem o
problema de escrever no volume que a operação está esvaziando.

### 5.5 Descritores de arquivo, e só então o despejo `[P2]`

Medir vale mais que implementar. `fecharTenant` já existe; uma **política** de
despejo sem número medido é inventar operação (`ADR-0045 §4` decidiu isso, e
continua valendo).

### 5.6 Dinheiro vindo do Stripe `[P2]`

Ainda sem leitor. Se aparecer, unidade menor inteira casa com centavos, moeda
**explícita**, e `paraCentavos` continua recusando `number`.

---

## 6. FASE G — o que fica para depois

1. **Interrupção no meio da importação em massa**, não medida.
2. **Múltiplas réplicas.** Todo o desenho pressupõe **um** processo por volume.
   Duas réplicas sobre o mesmo SQLite é outra arquitetura, não um ajuste.
3. **Papéis e escopos dentro de um assinante.** Hoje é um usuário por banco, por
   desenho (`ADR-0043 §4`).
4. **Um alarme para "o cron nunca foi configurado".** Hoje nada avisa
   (`ADR-0047 §1`), e a única evidência é alguém rodar `assinantes:contar`.

---

## 7. FASE G — verificação executável

Não declare nada pronto por inspeção. Execute e **cole**.

```bash
npm test    # 663 hoje; 662 passam; a 1 falha é a ambiental da §1.1
```

**Não use lista curada de portões.** `npm test` é `node --test`, que descobre os
**41** arquivos de `tests/` sozinho — é a enumeração, e é ela que vale.

Os da Fase E, que têm de continuar verdes — **todos vistos reprovando em
17/08/2026, com a contagem ao lado**:

- [ ] filtro da varredura removido, sem `forcar` → `retencao-varredura` cai em 4
- [ ] filtro removido **com** `forcar` → cai em **1** (só o portão estático)
- [ ] `aplicar` com default `true` → cai em 2
- [ ] `if (aplicar)` neutralizado → cai em 2
- [ ] confirmação do corpo removida → `exclusao.test.mjs` cai em 4
- [ ] `tenant` do CORPO virando o alvo da exclusão → cai em 2
- [ ] `/api/assinante` posta em `SEM_ASSINATURA` → cai em 4 (e 4 na suíte inteira)
- [ ] `fecharTenant` removido antes do `rmSync` → cai em 4, com `500: EPERM`
- [ ] a rota do webhook voltando a ler `webhookSecret` singular → `rotacao` cai em 1
- [ ] `trim` removido da lista de segredos → cai em 1
- [ ] `VOLUME` divergindo de `YF_DIR_DADOS` → `deploy.test.mjs` cai em 1
- [ ] `migrar:frota` no `CMD` do Dockerfile → cai em 1

Os das fases anteriores, reconferidos em 17/08/2026:

- [ ] `timingSafeEqual` → `===` no HMAC → `stripe.test.mjs` cai em 1
- [ ] janela de replay removida → `stripe.test.mjs` cai em 3
- [ ] o `customer` do portal vindo do corpo → `portal.test.mjs` cai em 1
- [ ] `retencaoVencida` ignorada na rota de retenção → `retencao.test.mjs` cai em 1
- [ ] o e-mail de volta ao log → `observabilidade.test.mjs` cai em 1
- [ ] entitlement removido → `multiassinante.test.mjs` + `exclusao` caem em 6

Os das Fases B e C que não foram reconferidos nesta sessão (continuam no
documento anterior, e continuam valendo):

- [ ] status desconhecido → `ativa` · PK de `stripe_eventos` removida · evento
      gravado fora da transação · outra rota em `SEM_ORIGEM` · `Host` sem
      assinante caindo no banco base · `validarTenant` saneando ·
      `caminhosDoTenant` centralizando o banco · `verificarAccess` ignorando o
      vínculo · afrouxar `registrar_`

---

## 8. Definition of Done

### 8.1 Do trabalho

1. `npm test` verde, **exceto** a falha ambiental da §1.1, explicada.
2. `dependencies` e `devDependencies` seguem `{}`.
3. Todo portão novo **visto reprovando** antes de valer.
4. Todo número deste documento reconfirmado, ou corrigido com o comando ao lado.
5. ADRs escritos **quando o código existir**: **0048** em diante. **0046** e
   **0047** já estão em `docs/decisoes.md` (47 ADRs no total).
6. Nenhum segredo versionado, e nenhuma PII em log.
7. As **11 regras** do README seguem 11. Se a Fase F acrescentar uma 12ª, **o
   título da seção tem de mudar junto** — ele diz o número.

### 8.2 O que reportar ao fim

- comando executado, na íntegra, e saída **medida** — não parafraseada;
- toda falha explicada;
- **o que NÃO foi verificado, nomeado.** Ausência de teste é ausência de teste,
  não presença de defeito nem de correção;
- backlog do que sobrou, priorizado;
- **armadilhas novas**, numeradas a partir da **30**, no formato da §3.1.

### 8.3 Promoção para LIVE — passo humano, fora deste prompt

Não execute. O checklist, atualizado com o que a Fase E acrescentou:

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
- [ ] 🆕 **`npm run retencao:varrer` rodado em SECO num deploy real**, com a saída
      guardada, ANTES de qualquer `--aplicar`
- [ ] 🆕 **o cron do host configurado** para `retencao:varrer -- --aplicar`, e a
      primeira execução conferida à mão. Sem isto, os 90 dias continuam não
      acontecendo, e nada avisa (`ADR-0047 §1`)
- [ ] 🆕 **`npm run assinantes:contar` rodado**, e `diretoriosOrfaos` conferido
      como vazio
- [ ] 🆕 **uma rotação de segredo de webhook ensaiada em test mode**, os quatro
      passos do `.env.example`, com o passo 4 efetivamente concluído
- [ ] 🆕 **`DELETE /api/assinante` exercitado numa conta de teste real**, e
      conferido que o diretório sumiu do volume
- [ ] plano de rollback escrito: como desligar a venda (o Payment Link) sem
      derrubar quem já pagou

---

## 9. O que NÃO fazer

- Não instale nada, nem o SDK do Stripe — ele já foi dispensado e não volta.
- Não apague `node_modules` (foi negado cinco vezes; não insista).
- Não escreva na conta Stripe **live** — nem Payment Link.
- Não afrouxe `SEM_ORIGEM`, `PLATAFORMA`, `SEM_ASSINATURA` nem `RETENCAO` para
  resolver um problema novo. Cada um tem portão de pertinência exata, e a
  reprovação é ele funcionando. **A Fase E acrescentou uma rota destrutiva sem
  tocar em nenhum dos cinco** — é o precedente.
- **Não amanse o recíproco de `multiassinante.test.mjs`.** Se a sua rota nova o
  faz reprovar, ou ela está errada, ou ela precisa de conjunto próprio **com
  portão próprio no mesmo commit**.
- Não confie no redirect do checkout como prova de pagamento.
- **Não afrouxe `registrar_`.** A medição mostrou que seria uma regressão.
- **Não normalize identificador de tenant.** Recuse (armadilha 9). ⚠️ Isso **não**
  vale para o header `Host`, que é insensível a caixa por especificação.
- **Não inverta a ordem de `restaurarTenant`** (confere, depois copia), e não
  remova a guarda de pertencimento por caminho.
- **Não faça a migração da frota abortar no primeiro erro**, e não faça lista
  vazia responder sucesso.
- 🆕 **Não troque o default de `varrerRetencao` para `aplicar: true`**, e não
  passe `forcar` no caminho da varredura. Os dois têm portão, e o segundo é
  ESTÁTICO porque nenhum portão de comportamento o alcança (armadilha 26).
- 🆕 **Não ponha `migrar:frota` nem `retencao:varrer` no entrypoint do
  container.** Com N réplicas, o relatório de cada uma mente sobre o das outras
  (`ADR-0047 §5`).
- 🆕 **Não implemente agendador dentro do processo** (`ADR-0047 §1`). Se achar que
  precisa, o que falta é o cron do host, não código.
- 🆕 **Não deixe o `tenant` do corpo escolher o alvo de nada.** Ele prova intenção;
  o alvo é sempre `ctx.tenant` (`ADR-0047 §3`, armadilha 22).
- 🆕 **Não importe `provisionar.mjs`, `manutencao.mjs` nem `app.mjs` de dentro de
  `http/`** — fecha o ciclo, e `rotas.mjs` tem efeito de topo. Não há portão
  ainda; é a tarefa §5.3.
- Não reimplemente o descarte de evento fora de ordem: `definirEstado` já o faz.
- Não converta o app para `async` "de passagem".
- Não invente número de negócio. Graça (3), retenção (90), tolerância de replay
  (300 s) e limite do webhook (256 KB) estão decididos; o resto, **pergunte**.
- Não amanse portão para fechar tarefa — e se achar que o portão está errado,
  **meça antes** (armadilhas 8, 13, 20, 22, 26 e 29).
- **Não escreva portão para uma mudança que não é defeito** (armadilha 13), e
  **não conclua que uma sabotagem que passou é inofensiva** sem responder as DUAS
  perguntas: *o que isto passa a permitir?* (22) e *o que isto impede a suíte de
  pegar?* (26).

---

## 10. ⛔ ÚLTIMA TAREFA — gere o próximo prompt

**Antes de encerrar, escreva `PROMPT-SAAS-FASE-G.md` na raiz do repositório**,
seguindo a estrutura deste documento. Isto não é opcional e não é enfeite: é o
que permite a próxima sessão começar sem redescobrir o terreno.

Ele tem de:

1. **abrir com o estado medido**, não com o pretendido: saída de `npm test`,
   `git log --oneline master..HEAD`, e o que mudou desde este documento;
2. **carregar as regras invioláveis** (§2), o método (§3) e o "o que não fazer"
   (§9) **na íntegra** — o próximo prompt é auto-contido, e um documento que
   depende deste para ser seguro não é auto-contido;
3. **atualizar a lista de armadilhas** da §3.1, numerando as novas a partir da
   **30**, cada uma com o que a revelou;
4. **trazer os números NOVOS com o comando ao lado.** Todo número que você
   afirmar tem de vir de um comando que a próxima sessão possa repetir. Número
   herdado sem comando é boato — e número herdado **com** comando tem de ser
   rerodado, porque a armadilha 27 mostra que a própria documentação muda o que
   a varredura devolve;
5. **nomear o que ficou por fazer**, com prioridade, e **o que não foi
   verificado** — separando as duas coisas;
6. **repetir esta §10**, apontando para o documento seguinte
   (`PROMPT-SAAS-FASE-H.md`, e assim por diante). A cadeia não pode se
   interromper por esquecimento.

⚠️ **Escreva o prompt seguinte contra o que você MEDIU, não contra o que este
documento previu.** Se a Fase F mostrou que uma premissa daqui estava errada, o
próximo documento diz isso com o comando que a derrubou — é assim que a §1.3
deste existe, e é a parte mais valiosa dele.
