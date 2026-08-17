# PROMPT — yFinnance SaaS, Fase G: o que a medição encontrou depois de tudo rodar

> Execute este documento inteiro, na ordem. Ele é auto-contido: não presuma nada
> que não esteja aqui ou no repositório. **Todo número que ele afirma foi medido
> em 17/08/2026, com o comando ao lado — refaça-os antes de confiar.**
>
> Continuação de `PROMPT-SAAS-FASE-F.md`, cuja Fase F foi executada. O que mudou
> está na §1, e a §1.3 traz **quatro** coisas que a Fase F mediu e que
> contradizem o que se esperava — inclusive uma hipótese de desenho que a
> medição matou antes de virar código, um vazamento que tinha **dois** sítios
> quando o documento anterior descrevia um, e um erro de método que corrompeu
> cinco medições em silêncio.

---

## 0. Onde o trabalho parou

O yFinnance (`C:\financas`) é um controle financeiro pessoal, Node >= 22, ESM,
`node:sqlite` + stdlib, **zero dependência NPM**. Ganhou modo hospedado
(ADR-0040), isolou assinantes por instância (ADR-0041), cobra (ADR-0042), tem o
terceiro modelo de ameaça registrado (ADR-0043), opera com N clientes dentro
(ADR-0044, ADR-0045), cumpre a promessa dos 90 dias (ADR-0046), registra o que
decidiu não automatizar (ADR-0047), e agora **para de vazar a estrutura do
volume no corpo de um erro, tem portão contra o ciclo de módulos, e dá ao humano
uma ferramenta para a exclusão que o ADR-0047 mandou fazer à mão** (ADR-0048).

**Branch:** `saas/stripe-assinaturas`.

```bash
git log --oneline master..HEAD | head -8
```

```
c7ad8ba docs(adr): ADR-0048 — o corpo do erro, as camadas, e a exclusao que um humano faz
49849d4 feat(exclusao): a exclusao manual ganha COMANDO, com alvo nomeado e confirmacao (F.2)
f102824 test(camadas): o portao que impede o ciclo de modulos voltar (F.3)
ff3e1f8 fix(http): o corpo do erro para de carregar o caminho absoluto do servidor (F.1)
5eb8b78 docs: prompt da Fase F — o que sobrou quando tudo ja roda
505f011 docs(adr): ADR-0046 (a retencao que executa) e ADR-0047 (o que ficou fora)
946189e chore(deploy): a migracao da frota NAO entra no entrypoint, e o volume ganha portao (E.5)
b28363d feat(cobranca): DOIS segredos de webhook durante a janela de rotacao (E.4)
```

---

## 1. O que a Fase F mediu, e o que ela mudou

### 1.1 Baseline atual

```bash
npm test
# ℹ tests 692 · ℹ pass 691 · ℹ fail 1
```

Eram 663/662. A **única** falha continua sendo ambiental:
`tests/local.test.mjs`, o portão que exige ausência de `node_modules`.

⚠️ **O dono autorizou apagar e o `rm -rf` foi NEGADO na camada de permissão, em
seis sessões seguidas.** Não insista. Reporte a falha e siga — ela não é sua.

```bash
node -e "const p=require('./package.json');console.log(p.dependencies,p.devDependencies)"
# {} {}
```

`dependencies` e `devDependencies` vazios continuam sendo Definition of Done.

```bash
ls tests/*.test.mjs | wc -l          # 44 (eram 41)
ls src/migrations | wc -l            # 13 (inalterado)
ls src/migrations-assinantes | wc -l # 2  (inalterado)
ls src/ferramentas/*.mjs | wc -l     # 7  (eram 6)
grep -c "^## ADR-" docs/decisoes.md  # 48 (eram 47)
```

⚠️ **A Fase F também não criou migration nenhuma**, e isso é medição, não
esquecimento. Ela teve a oportunidade — o §5.2 perguntava onde registrar uma
exclusão — e **decidiu não criar tabela**, pela razão do ADR-0048 §3.

### 1.2 O que existe agora e não existia

| | |
|---|---|
| `rotas.mjs#ERROS_DO_CLIENTE` | 10 nomes — a mensagem é a interface do titular |
| `rotas.mjs#ERROS_DO_OPERADOR` | 5 nomes — vai inteira para o log, genérica para o corpo |
| `rotas.mjs#corpoDoErro` | o **único** lugar que monta corpo de erro em `src/http/` |
| `core/exclusao.mjs#descreverExclusao` | o que a exclusão apagaria, sem apagar |
| `core/exclusao.mjs#CONFIRMACAO_EXCLUSAO_OPERADOR` | `'APAGAR A CONTA DESTE ASSINANTE'` |
| `src/ferramentas/excluir-assinante.mjs` | `npm run assinante:excluir <tenant>`, saída 0/1/**2**/3/**4** |
| `infra/medir-alcance-fs.mjs` | quantas rotas alcançam `fs` — **repetível** |
| `tests/vazamento-erro.test.mjs` | 9 casos — 1 portão estático, 2 de pertinência |
| `tests/camadas.test.mjs` | 6 casos — regra de camada, não blocklist |
| `tests/exclusao-manual.test.mjs` | 14 casos — cada recusa confere o DISCO depois |
| `docs/decisoes.md` | **ADR-0048** (as três decisões da Fase F) |

Conjuntos exportados e governados por portão (medidos):

```bash
node -e "import('./src/http/rotas.mjs').then(m=>console.log(
  'SEM_TOKEN:',m.SEM_TOKEN.size,'PLATAFORMA:',m.PLATAFORMA.size,
  'SEM_ORIGEM:',m.SEM_ORIGEM.size,'SEM_ASSINATURA:',m.SEM_ASSINATURA.size,
  'RETENCAO:',m.RETENCAO.size,'CLIENTE:',m.ERROS_DO_CLIENTE.size,
  'OPERADOR:',m.ERROS_DO_OPERADOR.size))"
# SEM_TOKEN: 7  PLATAFORMA: 1  SEM_ORIGEM: 1  SEM_ASSINATURA: 7  RETENCAO: 1
# CLIENTE: 10  OPERADOR: 5
```

⚠️ **NENHUM dos cinco conjuntos de rota mudou de tamanho na Fase F**, pelo
terceiro documento seguido. Os dois novos são de **erro**, não de rota, e por
isso não tocam em `multiassinante.test.mjs`.

```bash
node -e "import('./src/http/api.mjs').then(m=>console.log('ROTAS:',m.ROTAS.length))"
# ROTAS: 91    (inalterado — a Fase F não acrescentou rota nenhuma)

node -e "import('./src/core/exclusao.mjs').then(m=>console.log(Object.keys(m).join(' ')))"
# CONFIRMACAO_EXCLUSAO CONFIRMACAO_EXCLUSAO_OPERADOR descreverExclusao excluirAssinante

node -e "import('./src/manutencao.mjs').then(m=>console.log(Object.keys(m).join(' ')))"
# PREFIXO_PRE_RESTAURACAO contarAssinantes migrarTenants restaurarTenant varrerRetencao

node -e "console.log(Object.keys(require('./package.json').scripts).join(' '))"
# iniciar iniciar:sem-navegador iniciar:hospedado backup migrar:frota
# restaurar:tenant retencao:varrer assinantes:contar assinante:excluir test test:verboso

node infra/medir-alcance-fs.mjs
# rotas declaradas em api.mjs: 91
# rotas que ALCANÇAM fs: 15
```

### 1.3 ⛔ Quatro coisas que a Fase F mediu, e que contradizem o esperado

Esta seção é a mais valiosa deste documento. Leia antes de agir sobre qualquer
linha herdada.

**(a) A allowlist de "erro deliberado" NÃO é a allowlist de "mensagem segura", e
a medição matou o desenho antes de ele virar código.** A hipótese natural para o
§5.1 era classificar por autoria: mensagem que o app escreveu vai para o corpo,
mensagem que veio de fora não vai. Medido antes de escrever a primeira linha:

```bash
grep -rn "ErroDeBackup(\|ErroDeBanco(\|ErroDeMigracao(" src/ | grep -v "class Erro"
# src/core/backup.mjs:50   falha ao gerar backup em ${destino}: ${e.message}
# src/core/db.mjs:65       não foi possível abrir o banco em ${caminho}: ${e.message}
# src/core/migracoes.mjs:41 diretório de migrations não encontrado: ${dirMigrations}
```

Três classes do **próprio app**, com mensagem escrita à mão, interpolando caminho
absoluto — e duas delas embrulhando a mensagem de `fs` de onde nasceram. A
allowlist por autoria teria consertado metade e parecido pronta. A divisão que
sobrevive é de **destinatário** (quem lê), não de autoria (quem escreveu).

**(b) O vazamento tinha DOIS sítios, e o mais largo não estava num `catch` que a
leitura tivesse enumerado.** O `PROMPT-SAAS-FASE-F.md §4.2` item 4 dizia *"é
`e.message` subindo pelo `catch` genérico"* — singular. `grep -n catch
src/http/rotas.mjs` devolve 6 linhas, e ler as duas com binding levou ao `catch`
do fim do arquivo. Quem achou o segundo foi o **portão estático** — o que exige
que só um lugar monte corpo de erro em `src/http/` —, e ele reprovou com **3**
montadores, não 1. O segundo é a resolução de tenant: atravessada por **toda**
requisição do modo hospedado, mais larga que as 15 rotas que alcançam `fs`.
É a armadilha 31.

**(c) Sabotar arquivo NÃO VERSIONADO corrompeu cinco medições em silêncio.** As
sabotagens de F.2 rodaram com `git checkout <arquivo>` entre elas, e o arquivo
era novo — `git` respondeu `did not match any file(s) known to git` e seguiu. As
cinco sabotagens se **empilharam**, e as contagens de `fail` reportadas eram
soma de defeitos, não medição de cada um. O sintoma só apareceu na quinta
(`pass 0 · fail 1`, o arquivo deixou de carregar). Refeito depois do commit, com
`git checkout` funcionando, os números foram outros. É a armadilha 32.

**(d) Uma segunda afirmação da mesma propriedade não envelhece calada — ela
nasce errada.** `tests/exclusao-manual.test.mjs` reafirmou por conta própria que
`forcar` não está no caminho da varredura, varrendo `src/manutencao.mjs`
inteiro. Reprovou: `forcar` aparece nas linhas 358 e 362, e as duas são a
**prosa do cabeçalho** explicando por que a palavra não pode entrar no corpo. O
portão que tem dono (`tests/retencao-varredura.test.mjs`) recorta a partir de
`export function varrerRetencao`, e por isso não vê o comentário. É a armadilha
24 aplicada a **portão** e não a lista — e note que uma reafirmação mais frouxa
teria ficado **verde** escondendo que media outra coisa. É a armadilha 33.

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
| agendador dentro do processo | **não existe e não vai existir** (`ADR-0047 §1`) |
| varredura de retenção | **seca por default**; `--aplicar` é obrigatório (`ADR-0046 §2`) |
| `forcar` no caminho da varredura | **nunca** — portão ESTÁTICO (`ADR-0046 §3`) |
| métricas da frota | **comando**, não rota (`ADR-0047 §2`) |
| exclusão a pedido do titular | **rota `DELETE`** com frase + `tenant` no corpo (`ADR-0047 §3`) |
| rotação do webhook | **lista** em `STRIPE_WEBHOOK_SECRET` (`ADR-0047 §4`) |
| `migrar:frota` no container | **fora do entrypoint** (`ADR-0047 §5`) |
| **corpo de um erro** | classificado por **DESTINATÁRIO**, não por autoria (`ADR-0048 §1`) |
| **`tipo` no corpo de erro acidental** | **genérico** (`'ErroInterno'`) — o nome da classe é reconhecimento (`ADR-0048 §1`) |
| **camada × ponto de entrada** | regra de **camada**, não blocklist de nomes (`ADR-0048 §2`) |
| **`ferramentas/`** | é **ponto de entrada**, não camada — pode importar o topo (`ADR-0048 §2`) |
| **exclusão manual** | **comando** com 3 barreiras; alvo posicional obrigatório (`ADR-0048 §3`) |
| **as duas frases de confirmação** | **diferentes de propósito** (`ADR-0048 §3`) |
| **registro de auditoria da exclusão** | **NÃO existe, e não vai existir** — reter o identificador de quem pediu para ser esquecido não cumpre exclusão (`ADR-0048 §3`) |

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
7. ⛔ **São QUATRO as operações capazes de destruir dado de cliente sem volta**, e
   a Fase F acrescentou a quarta:
   - `restaurarTenant` — nunca contra `YF_DIR_DADOS` de produção em
     desenvolvimento, e nunca invertendo a ordem (confere, depois copia);
   - `varrerRetencao(..., { aplicar: true })` e `npm run retencao:varrer --aplicar`
     — apaga **N** assinantes numa chamada. **Rode sempre o modo seco primeiro**;
   - `DELETE /api/assinante` — apaga o assinante da própria requisição;
   - `npm run assinante:excluir <tenant> --aplicar --confirmar="…"` — apaga **um
     assinante nomeado, ignorando a retenção de propósito**. Seco por default;
     a saída 2 significa "havia trabalho e eu não o fiz".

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
    variável de nome inocente é invisível para ele. ⚠️ E ele varre `src/`, **não
    a saída de um comando**: `tests/exclusao-manual.test.mjs` teve de escrever
    caso próprio para o e-mail não voltar pelo stdout de `assinante:excluir`.
16. Se encontrar um segredo versionado: **não o imprima**, reporte só o caminho.

---

## 3. Método de trabalho, para toda tarefa

1. **Reproduza antes de corrigir.** Sem comando que mostre o defeito, é
   suspeita — vira item de backlog, não vira edição.
2. **Menor mudança possível**, com **teste de regressão no mesmo commit**.
3. **Veja o teste reprovar** contra o código antigo. Teste que nunca foi visto
   falhando não é portão. Na Fase F isso rodou **11 sabotagens**, matou uma
   hipótese de desenho antes de virar código (§1.3a), achou um segundo sítio de
   vazamento que a leitura não viu (§1.3b), e expôs um erro de método que
   corrompeu cinco medições (§1.3c).
   ⛔ **COMMITE ANTES DE SABOTAR.** Ver a armadilha 32.
4. **Escreva o teste contra a FONTE** (README, ADR, schema, doc do Stripe), nunca
   copiando o valor que o código produz hoje.
5. **Não amanse o portão.** Se um teste reprova depois da sua mudança, a hipótese
   default é que o portão está certo. **Se for o teste que está errado, prove
   com uma medição antes de mudá-lo** — ver armadilhas 8, 13, 20, 29 e 33.
6. Um defeito = um commit. Achado novo vira backlog, não anexo.
7. Ao fim de **cada** tarefa: `npm test`, **saída colada**, toda falha explicada.

### 3.1 Armadilhas medidas — 1 a 5 da Fase A, 6 a 12 da B, 13 a 18 da C, 19 a 25 da D, 26 a 29 da E, **30 a 33 da F**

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
    ⚠️ Um heredoc `<<'FIM'` com crase e acento dentro **aborta o shell**
    (`unexpected EOF`) — para bloco grande de texto, use a ferramenta de escrita
    de arquivo. E `Add-Content -Encoding utf8` do PowerShell **duplica a
    codificação** de arquivo que já é UTF-8, produzindo mojibake. Para acrescentar
    a arquivo com acento, leia e escreva em `node` com `'utf8'` — foi assim que o
    ADR-0048 entrou em `docs/decisoes.md`, e a acentuação saiu íntegra.
13. **Uma sabotagem que passa nem sempre é portão cego — às vezes ela não é
    defeito.** *Discriminante:* ver as armadilhas 22 e 26.
14. **Uma guarda pode ser INERTE porque a outra metade da condição já é falsa.**
15. **Alargar uma camada de segurança sem alargar a irmã dela.** Ao alargar uma
    allowlist, `grep` pelo CONCEITO, não pelo nome da função que você editou.
16. **Teste de comportamento não vê canal lateral de tempo.**
17. **O portão de URL externa audita COMENTÁRIO, e às vezes quem cede é a prosa.**
18. **Fixture que compartilha estado entre casos mede a ORDEM DE EXECUÇÃO.**
19. **Uma fixture montada por caso pode medir a si mesma.** Quando o defeito
    aponta para algo que a fixture fabricou, suspeite da fixture primeiro.
    ⚠️ A Fase F pagou isto **três** vezes no mesmo caso de teste: o alvo era
    `ErroMonetario`, e a fixture entregou `ErroDeDominio` duas vezes seguidas
    (conta inexistente, depois a validação da camada de API disparando antes de
    `paraCentavos`), até o caso migrar para o caminho do CSV. E a guarda de
    fixture `assert.ok(Number.isInteger(contaId))` pegou que a resposta de
    `POST /api/contas` devolve **`conta_id`**, não `id`. **Guarda de fixture paga
    o próprio custo.**
20. **O recíproco escrito à mão pode reprovar com razão e medir a coisa errada.**
    Pergunte *"o que este nome SIGNIFICA?"* antes de *"o que conserto no código?"*.
21. **Um erro pode escapar sem a palavra que o identifica.** Em operação
    destrutiva, o texto do erro é parte da garantia.
22. **Uma sabotagem que passa pode ser um defeito real que nenhum caso mede.**
    A pergunta é *"o que exatamente isto passa a permitir?"*.
23. **Uma decisão escrita num arquivo pode ser contrariada noutro.**
24. **Duas listas escritas à mão para o mesmo conjunto: a segunda envelhece
    calada.** Uma lista pretendida tem UM dono; os outros arquivos afirmam
    PROPRIEDADES. ⚠️ Ver a armadilha **33** para a forma que isto assume em
    PORTÃO, que é pior.
25. **Um portão parcial que não diz o que não pega é lido como completo.** Todo
    portão estático deve escrever, no próprio texto, qual defeito não alcança.
26. **Uma sabotagem pode não permitir NADA e ainda assim DESARMAR o detector de
    outra que permite tudo.** A pergunta que a pega é *"o que isto impede a suíte
    de pegar?"*. **Depois de sabotar uma guarda, sabote a guarda que a pegou.**
27. **Documentar uma ausência cria o termo que polui a varredura que a prova.**
    ⚠️ **A Fase F repetiu o padrão, e com número maior.** O
    `PROMPT-SAAS-FASE-F.md §4.2` item 2 afirmava
    `grep -rn "forcar" src/ferramentas/` → **0 resultados**, como prova de que a
    exclusão manual não tinha ferramenta. Hoje:
    ```bash
    grep -rn "forcar" src/ferramentas/ | wc -l   # 4
    ```
    Uma é a chamada; **três são a prosa** do cabeçalho explicando por que a
    palavra não pode entrar no caminho da varredura. A varredura de `cron`
    continua em **2**, as duas comentário. **Releia o que a varredura ACHOU,
    nunca só quantas linhas ela devolveu.**
28. **`filter(Boolean)` não filtra espaço, e o custo é trocar de QUEM é a culpa.**
    Em toda lista vinda de ambiente, `trim` ANTES de `filter`, e teste a entrada
    invisível — não só a vazia.
29. **Quem responde pode ser uma camada acima da que você está testando, e aí a
    MENSAGEM não é contrato.** Em rota nova, afirme o STATUS.

30. 🆕 **A allowlist de "erro deliberado" não é a allowlist de "mensagem segura":
    um erro pode ser escrito pelo app E carregar o caminho do servidor, porque
    ele embrulha a mensagem de onde nasceu.** Classificar por AUTORIA parecia
    óbvio e teria consertado metade do vazamento, deixando `ErroDeBackup`,
    `ErroDeBanco` e `ErroDeMigracao` — três classes do próprio app que
    interpolam caminho absoluto — passando por dentro da allowlist. *Revelado
    por:* `grep` nos CONSTRUTORES das classes antes de escrever a primeira linha
    da correção, e não depois. **Ao decidir o que sai numa resposta, classifique
    por DESTINATÁRIO (quem lê), nunca por PROCEDÊNCIA (quem escreveu) — e leia a
    mensagem real de cada classe antes de confiar na classe.**

31. 🆕 **O `grep` que acha o sítio de um vazamento não é o `grep` do mecanismo.**
    O documento anterior dizia que o caminho absoluto subia *"pelo `catch`
    genérico"*, singular, e `grep -n catch` levou exatamente a ele. Havia um
    **segundo** montador de corpo de erro, fora de qualquer `catch` enumerado, na
    resolução de tenant — e ele é **mais largo** que o primeiro: atravessado por
    toda requisição do modo hospedado, não pelas 15 rotas que alcançam `fs`.
    *Revelado por:* um portão estático que contava quem monta corpo de erro em
    `src/http/`, e reprovou com **3** onde se esperava 1. **Para vazamento,
    conte a FORMA (quem monta a resposta), não o MECANISMO (quem captura) — e
    escreva esse portão ANTES da correção, porque é ele que dimensiona o
    defeito.**

32. 🆕 **Sabotar arquivo NÃO VERSIONADO empilha as sabotagens em silêncio, e as
    contagens viram soma de defeitos em vez de medição.** As cinco sabotagens de
    F.2 rodaram com `git checkout <arquivo>` entre elas; o arquivo era novo, e
    `git` respondeu `did not match any file(s) known to git` e seguiu — mensagem
    fácil de passar batido no meio de saídas de teste. Os números reportados
    (`fail 3`, `fail 7`, `fail 8`, `fail 1`, `fail 1`) eram cumulativos, e o
    último só denunciou porque o arquivo deixou de carregar. *Revelado por:*
    `pass 0 · fail 1` num arquivo que tinha 14 casos. **COMMITE ANTES DE SABOTAR.
    Se não puder, restaure por edição inversa explícita e confira VERDE entre
    cada sabotagem — uma restauração não conferida não é restauração.**

33. 🆕 **Uma segunda afirmação da mesma propriedade não envelhece calada: ela
    nasce errada — e mais frouxa teria nascido VERDE.** É a armadilha 24 aplicada
    a PORTÃO em vez de lista, e é pior, porque lista errada é visível e portão
    errado se disfarça de rigor. `tests/exclusao-manual.test.mjs` reafirmou por
    conta própria que `forcar` não está no caminho da varredura, varrendo
    `src/manutencao.mjs` inteiro; reprovou porque a palavra aparece duas vezes no
    arquivo, e as duas são a **prosa do cabeçalho** explicando por que ela não
    pode entrar no corpo. O portão que tem dono recorta a partir de
    `export function varrerRetencao` e confere o denominador do recorte.
    *Revelado por:* a reprovação, e ler **onde** o `grep` casou em vez de
    quantas vezes. **Uma propriedade tem UM portão. Os outros arquivos afirmam o
    RECÍPROCO — nunca a mesma coisa por outro caminho.**

---

## 4. O terreno da Fase G, medido

### 4.1 O que a Fase F entregou e você vai consumir

- `corpoDoErro(e)` → `{ erro, campo, tipo }`. **O único** montador de corpo de
  erro em `src/http/`, e há portão estático disso. Duas portas para a mensagem
  real: `ERROS_DO_CLIENTE.has(e.name)`, ou `e.name === 'Error'` **com**
  `Number.isInteger(e.status)`;
- `ERROS_DO_CLIENTE` (10) e `ERROS_DO_OPERADOR` (5), exportados de `rotas.mjs`,
  com portão de pertinência EXATA contra `export class X extends Error` de
  `src/`. ⛔ **Classe de erro nova sem destinatário reprova a suíte** — é de
  propósito;
- `descreverExclusao(dirDados, tenant, { agora })` →
  `{ tenant, noRegistro, estado, retencaoVencida, diretorio, existeNoDisco }`.
  **Sem e-mail**, e a ausência é decisão;
- `CONFIRMACAO_EXCLUSAO_OPERADOR` — `'APAGAR A CONTA DESTE ASSINANTE'`, comparada
  literal, e **diferente** de `CONFIRMACAO_EXCLUSAO` com portão cravando isso;
- `npm run assinante:excluir <tenant> [--aplicar --confirmar="…"] [--json]`;
- `node infra/medir-alcance-fs.mjs` — a medição repetível de quantas rotas
  alcançam `fs`;
- e o que já existia: `varrerRetencao`, `contarAssinantes`, `migrarTenants`,
  `restaurarTenant`, `excluirAssinante`, `montarExportacao`, `criarResolvedor`,
  `fecharTenant`, `aplicarEvento`, `temAcesso`, `retencaoVencida`,
  `provisionarAssinante`, `verificarAssinatura`, `stripe.chamar`,
  `criarServidor({ buscarStripe })`.

### 4.2 ⛔ O que a Fase F NÃO fez, e você não pode presumir

1. **`GET /api/importar/arquivos` devolve `ctx.dirImportar` — caminho absoluto —
   num corpo `200`.** Encontrado pela Fase F e **não corrigido**: a §5.1 dela era
   sobre o corpo de **erro**, e o portão de `tests/vazamento-erro.test.mjs`
   **declara explicitamente** que não alcança resposta de sucesso.
   ```bash
   grep -n "diretorio: ctx.dirImportar" src/http/api.mjs   # 1 resultado
   ```
   ⚠️ Antes de "corrigir": em modo LOCAL esse caminho é informação útil ao dono,
   e a tela de importação pode depender dele. Meça o consumidor em `src/web/`
   antes de mudar o contrato.
2. **O sítio de resolução de tenant responde `e.status ?? 404`**, então um erro
   de `fs` ali devolve **404** com corpo genérico. O corpo parou de vazar; a
   incoerência do status **não foi tocada**, e nenhum caso a mede.
3. **Nenhuma outra resposta de sucesso foi auditada quanto a caminho absoluto.**
   Só a de importação foi encontrada, e foi por acaso — **não** houve varredura
   sistemática. Ausência de achado aqui é ausência de busca.
4. **`varrerRetencao` e `migrarTenants` seguem relatando só no fim.** Interrupção
   no meio de uma varredura de N assinantes não é relatada; o que já foi apagado,
   foi. A decisão de **onde** o relato incremental cai continua não tomada, e
   "num arquivo no volume" continua tendo o problema de escrever no volume que a
   operação esvazia.
5. **Descritores de arquivo continuam NÃO MEDIDOS**, e o RSS por assinante
   (~800 KB, parede em 500–600 num container de 512 MB) **não foi remedido nesta
   sessão** — segue herdado da Fase D (`node infra/medir-frota.mjs N`). Não há
   política de despejo.
6. **Nenhum valor de dinheiro vindo do Stripe é lido pelo app**, e `paraCentavos`
   continua recusando `number`.
7. **A tabela de suítes do `README.md` está DEFASADA, e não desde a Fase F.**
   ```bash
   grep -n "testes, 394 verdes" README.md   # diz 394, medido em 12/08/2026
   ls tests/*.test.mjs | wc -l              # 44
   ```
   Ela lista `pluggy.test.mjs`, que **não existe mais**, e não traz nenhuma das
   suítes de SaaS. Encontrada pela Fase F, **não corrigida** — achado novo vira
   backlog, não anexo (§3.6). É a armadilha 24 sobre documentação.
8. **Nada verifica que o pipeline real chama `migrar:frota`.**
   `tests/deploy.test.mjs` lê texto — não constrói imagem, não sobe container.
9. **`assinante:excluir` não foi exercido pelo `npm run`.** Os 14 casos executam
   o `.mjs` direto; há caso estático para o script do `package.json`, mas ele lê
   texto e não executa o npm.

---

## 5. FASE G — o que sobrou

### 5.1 Caminho absoluto em resposta de SUCESSO `[P0]`

A §5.1 da Fase F fechou o corpo de **erro**. Ninguém varreu o corpo de
**sucesso**, e já se conhece um caso vivo (§4.2 item 1).

- comece pela **varredura**, não pela correção: quantas rotas devolvem algo
  derivado de `ctx.dirDados`, `ctx.dirBackups`, `ctx.dirImportar` ou
  `ctx.dirAnexos`? O portão tem de dizer o número, como
  `infra/medir-alcance-fs.mjs` disse 15;
- ⚠️ **e não presuma que a correção é remover.** Em modo local o caminho é
  informação legítima ao dono, que tem acesso ao disco. O modo hospedado é que
  não pode. `HOSPEDADO` já existe em `core/modo.mjs`;
- ⚠️ meça o consumidor em `src/web/` antes de mudar o contrato de uma rota que a
  tela usa.

### 5.2 O status do erro de `fs` na resolução de tenant `[P1]`

Hoje é 404 com corpo genérico (§4.2 item 2). Um 404 que significa "o disco
falhou" faz o orquestrador tratar falha de infraestrutura como assinante
inexistente — e é exatamente o tipo de erro que some do painel.

- ⚠️ **não troque tudo para 500 sem medir.** `ErroDeTenant` e `ErroDeAssinante`
  chegam ali legitimamente com 404 e 400, e os dois são do CLIENTE;
- o discriminante provavelmente é o mesmo do ADR-0048 §1, e reusá-lo é melhor que
  inventar um segundo.

### 5.3 Relato de execução interrompida `[P2]`

`migrarTenants` e `varrerRetencao` só relatam no fim (§4.2 item 4).

⚠️ As duas já têm o laço no lugar certo. O que falta é **decidir onde o relato
cai**, e essa decisão não foi tomada em três fases seguidas — o que sugere que a
resposta talvez seja "stdout linha a linha, e o host que redirecione", e não um
arquivo. Se for isso, é ADR de uma seção, não código de uma semana.

### 5.4 A tabela de suítes do README `[P2]`

Defasada desde 12/08/2026 (§4.2 item 7).

⚠️ **A correção óbvia é a errada.** Reescrever a tabela à mão cria a próxima
tabela que envelhece calada — é a armadilha 24 pela segunda vez no mesmo
arquivo. Ou ela é **derivada** (um portão que confere que toda suíte de `tests/`
aparece nela), ou ela deixa de enumerar e passa a apontar para o diretório.

### 5.5 Descritores de arquivo, e só então o despejo `[P2]`

Medir vale mais que implementar. `fecharTenant` já existe; uma **política** de
despejo sem número medido é inventar operação (`ADR-0045 §4`, ainda vale).

### 5.6 Dinheiro vindo do Stripe `[P2]`

Ainda sem leitor. Se aparecer, unidade menor inteira casa com centavos, moeda
**explícita**, e `paraCentavos` continua recusando `number`.

---

## 6. FASE H — o que fica para depois

1. **Interrupção no meio da importação em massa**, não medida.
2. **Múltiplas réplicas.** Todo o desenho pressupõe **um** processo por volume.
   Duas réplicas sobre o mesmo SQLite é outra arquitetura, não um ajuste.
3. **Papéis e escopos dentro de um assinante.** Hoje é um usuário por banco, por
   desenho (`ADR-0043 §4`).
4. **Um alarme para "o cron nunca foi configurado".** Hoje nada avisa
   (`ADR-0047 §1`), e a única evidência é alguém rodar `assinantes:contar`.
5. **Um teste que exerça os `npm run` de verdade**, e não só os arquivos que eles
   apontam (§4.2 item 9).

---

## 7. FASE G — verificação executável

Não declare nada pronto por inspeção. Execute e **cole**.

```bash
npm test    # 692 hoje; 691 passam; a 1 falha é a ambiental da §1.1
```

**Não use lista curada de portões.** `npm test` é `node --test`, que descobre os
**44** arquivos de `tests/` sozinho — é a enumeração, e é ela que vale.

Os da Fase F, que têm de continuar verdes — **todos vistos reprovando em
17/08/2026, com a contagem ao lado**:

- [ ] `corpoDoErro` devolvendo sempre `e.message` → `vazamento-erro` cai em 2
- [ ] `ERROS_DO_CLIENTE` ignorado (só `status` decide) → cai em 2
- [ ] o sítio da resolução de tenant voltando a vazar → cai em **1** (só o estático)
- [ ] `import` estático `http/api.mjs -> ../provisionar.mjs` → `camadas` cai em 2
- [ ] `import()` DINÂMICO com literal em `http/tenants.mjs` → cai em 2
- [ ] o default de `assinante:excluir` deixando de ser seco → `exclusao-manual` cai em 3
- [ ] a confirmação deixando de ser conferida → cai em 3
- [ ] `CONFIRMACAO_EXCLUSAO_OPERADOR` colapsando na do titular → cai em 2
- [ ] a comparação da confirmação normalizando a caixa → cai em 1
- [ ] o e-mail voltando à saída do comando → cai em 1
- [ ] o alvo posicional ganhando default → cai em 1

Os das fases anteriores, reconferidos em 17/08/2026 (Fase E) e antes:

- [ ] filtro da varredura removido, sem `forcar` → `retencao-varredura` cai em 4
- [ ] filtro removido **com** `forcar` → cai em **1** (só o portão estático)
- [ ] `aplicar` com default `true` → cai em 2 · `if (aplicar)` neutralizado → 2
- [ ] confirmação do corpo removida → `exclusao.test.mjs` cai em 4
- [ ] `tenant` do CORPO virando o alvo da exclusão → cai em 2
- [ ] `/api/assinante` posta em `SEM_ASSINATURA` → cai em 4
- [ ] `fecharTenant` removido antes do `rmSync` → cai em 4, com `500: EPERM`
- [ ] a rota do webhook voltando a ler `webhookSecret` singular → `rotacao` cai em 1
- [ ] `trim` removido da lista de segredos → cai em 1
- [ ] `VOLUME` divergindo de `YF_DIR_DADOS` → `deploy.test.mjs` cai em 1
- [ ] `migrar:frota` no `CMD` do Dockerfile → cai em 1
- [ ] `timingSafeEqual` → `===` no HMAC → `stripe.test.mjs` cai em 1
- [ ] janela de replay removida → `stripe.test.mjs` cai em 3
- [ ] o `customer` do portal vindo do corpo → `portal.test.mjs` cai em 1
- [ ] `retencaoVencida` ignorada na rota de retenção → `retencao.test.mjs` cai em 1
- [ ] o e-mail de volta ao log → `observabilidade.test.mjs` cai em 1
- [ ] entitlement removido → `multiassinante.test.mjs` + `exclusao` caem em 6

Os das Fases B e C que não foram reconferidos nesta sessão (continuam nos
documentos anteriores, e continuam valendo):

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
3. Todo portão novo **visto reprovando** antes de valer — e **depois de commitar**
   (armadilha 32).
4. Todo número deste documento reconfirmado, ou corrigido com o comando ao lado.
5. ADRs escritos **quando o código existir**: **0049** em diante. **0048** já está
   em `docs/decisoes.md` (48 ADRs no total).
6. Nenhum segredo versionado, e nenhuma PII em log **nem em saída de comando**.
7. As **11 regras** do README seguem 11. Se a Fase G acrescentar uma 12ª, **o
   título da seção tem de mudar junto** — ele diz o número.

### 8.2 O que reportar ao fim

- comando executado, na íntegra, e saída **medida** — não parafraseada;
- toda falha explicada;
- **o que NÃO foi verificado, nomeado.** Ausência de teste é ausência de teste,
  não presença de defeito nem de correção;
- backlog do que sobrou, priorizado;
- **armadilhas novas**, numeradas a partir da **34**, no formato da §3.1.

### 8.3 Promoção para LIVE — passo humano, fora deste prompt

Não execute. O checklist, com o que a Fase F acrescentou:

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
- [ ] `npm run retencao:varrer` rodado em SECO num deploy real, com a saída
      guardada, ANTES de qualquer `--aplicar`
- [ ] **o cron do host configurado** para `retencao:varrer -- --aplicar`, e a
      primeira execução conferida à mão. Sem isto, os 90 dias continuam não
      acontecendo, e nada avisa (`ADR-0047 §1`)
- [ ] `npm run assinantes:contar` rodado, e `diretoriosOrfaos` conferido vazio
- [ ] uma rotação de segredo de webhook ensaiada em test mode, os quatro passos
      do `.env.example`, com o passo 4 efetivamente concluído
- [ ] `DELETE /api/assinante` exercitado numa conta de teste real, e conferido
      que o diretório sumiu do volume
- [ ] 🆕 **`npm run assinante:excluir` rodado em SECO** contra um tenant de teste
      real, com a saída guardada, ANTES de qualquer `--aplicar`. Conferir que a
      saída **não traz e-mail** e que ela basta sozinha para virar registro de
      chamado — porque não sobra registro nenhum no app (`ADR-0048 §3`)
- [ ] 🆕 **provocar um erro de disco numa rota, num deploy real, e conferir que o
      corpo da resposta NÃO traz caminho** — e que o log do servidor traz.
      A correção move a informação; se ela sumir dos dois lados, a operação
      ficou cega e ninguém percebe até precisar
- [ ] plano de rollback escrito: como desligar a venda (o Payment Link) sem
      derrubar quem já pagou

---

## 9. O que NÃO fazer

- Não instale nada, nem o SDK do Stripe — ele já foi dispensado e não volta.
- Não apague `node_modules` (foi negado seis vezes; não insista).
- Não escreva na conta Stripe **live** — nem Payment Link.
- Não afrouxe `SEM_ORIGEM`, `PLATAFORMA`, `SEM_ASSINATURA` nem `RETENCAO` para
  resolver um problema novo. Cada um tem portão de pertinência exata, e a
  reprovação é ele funcionando. **As Fases E e F acrescentaram uma rota
  destrutiva e três suítes sem tocar em nenhum dos cinco** — é o precedente.
- **Não amanse o recíproco de `multiassinante.test.mjs`.**
- Não confie no redirect do checkout como prova de pagamento.
- **Não afrouxe `registrar_`.** A medição mostrou que seria uma regressão.
- **Não normalize identificador de tenant.** Recuse (armadilha 9). ⚠️ Isso **não**
  vale para o header `Host`, que é insensível a caixa por especificação.
- **Não inverta a ordem de `restaurarTenant`** (confere, depois copia), e não
  remova a guarda de pertencimento por caminho.
- **Não faça a migração da frota abortar no primeiro erro**, e não faça lista
  vazia responder sucesso.
- **Não troque o default de `varrerRetencao` para `aplicar: true`**, e não passe
  `forcar` no caminho da varredura. Os dois têm portão, e o segundo é ESTÁTICO
  porque nenhum portão de comportamento o alcança (armadilha 26).
- **Não ponha `migrar:frota`, `retencao:varrer` nem `assinante:excluir` no
  entrypoint do container** (`ADR-0047 §5`).
- **Não implemente agendador dentro do processo** (`ADR-0047 §1`).
- **Não deixe o `tenant` do corpo escolher o alvo de nada.** Ele prova intenção;
  o alvo é sempre `ctx.tenant` (`ADR-0047 §3`, armadilha 22).
- **Não importe `provisionar.mjs`, `manutencao.mjs` nem `app.mjs` de dentro de
  `http/`, `core/`, `dominio/`, `integracoes/` ou `importadores/`.** Agora há
  portão (`tests/camadas.test.mjs`), e a reprovação é ele funcionando.
- 🆕 **Não classifique um erro por quem o escreveu.** A divisão é de destinatário
  (`ADR-0048 §1`, armadilha 30). E **não acrescente classe de erro sem pôr o nome
  num dos dois conjuntos** — a suíte reprova, e a reprovação é o portão.
- 🆕 **Não monte um segundo corpo de erro em `src/http/`.** Use `corpoDoErro`. Há
  portão estático, e foi ele que achou o sítio que a leitura não viu (armadilha 31).
- 🆕 **Não colapse `CONFIRMACAO_EXCLUSAO` e `CONFIRMACAO_EXCLUSAO_OPERADOR`**, e
  não normalize a caixa de nenhuma das duas (`ADR-0048 §3`).
- 🆕 **Não crie tabela de auditoria da exclusão.** Reter o identificador de quem
  pediu para ser esquecido não cumpre exclusão (`ADR-0048 §3`). Se achar que
  precisa, o que falta é o chamado do lado de fora, não schema.
- 🆕 **Não sabote arquivo não versionado.** Commite antes (armadilha 32).
- 🆕 **Não reafirme, num arquivo novo, uma propriedade que já tem portão dono.**
  Afirme o recíproco (armadilha 33).
- Não reimplemente o descarte de evento fora de ordem: `definirEstado` já o faz.
- Não converta o app para `async` "de passagem".
- Não invente número de negócio. Graça (3), retenção (90), tolerância de replay
  (300 s) e limite do webhook (256 KB) estão decididos; o resto, **pergunte**.
- Não amanse portão para fechar tarefa — e se achar que o portão está errado,
  **meça antes** (armadilhas 8, 13, 20, 22, 26, 29 e 33).
- **Não escreva portão para uma mudança que não é defeito** (armadilha 13), e
  **não conclua que uma sabotagem que passou é inofensiva** sem responder as DUAS
  perguntas: *o que isto passa a permitir?* (22) e *o que isto impede a suíte de
  pegar?* (26).

---

## 10. ⛔ ÚLTIMA TAREFA — gere o próximo prompt

**Antes de encerrar, escreva `PROMPT-SAAS-FASE-H.md` na raiz do repositório**,
seguindo a estrutura deste documento. Isto não é opcional e não é enfeite: é o
que permite a próxima sessão começar sem redescobrir o terreno.

Ele tem de:

1. **abrir com o estado medido**, não com o pretendido: saída de `npm test`,
   `git log --oneline master..HEAD`, e o que mudou desde este documento;
2. **carregar as regras invioláveis** (§2), o método (§3) e o "o que não fazer"
   (§9) **na íntegra** — o próximo prompt é auto-contido, e um documento que
   depende deste para ser seguro não é auto-contido;
3. **atualizar a lista de armadilhas** da §3.1, numerando as novas a partir da
   **34**, cada uma com o que a revelou;
4. **trazer os números NOVOS com o comando ao lado.** Todo número que você
   afirmar tem de vir de um comando que a próxima sessão possa repetir. Número
   herdado sem comando é boato — e número herdado **com** comando tem de ser
   rerodado, porque a armadilha 27 já se repetiu **duas** vezes: a documentação
   muda o que a varredura devolve, e quem documenta é quem encurta o prazo de
   validade da própria afirmação;
5. **nomear o que ficou por fazer**, com prioridade, e **o que não foi
   verificado** — separando as duas coisas. A §4.2 deste documento é o modelo:
   ela distingue "não corrigido" (item 1, com o `grep` que o acha) de "não
   buscado" (item 3, que declara que ausência de achado é ausência de busca);
6. **repetir esta §10**, apontando para o documento seguinte
   (`PROMPT-SAAS-FASE-I.md`, e assim por diante). A cadeia não pode se
   interromper por esquecimento.

⚠️ **Escreva o prompt seguinte contra o que você MEDIU, não contra o que este
documento previu.** Se a Fase G mostrou que uma premissa daqui estava errada, o
próximo documento diz isso com o comando que a derrubou — é assim que a §1.3
deste existe, e é a parte mais valiosa dele.
