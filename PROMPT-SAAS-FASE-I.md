# PROMPT — yFinnance SaaS, Fase I: o mecanismo provado, o conjunto ainda de fora

> Execute este documento inteiro, na ordem. Ele é auto-contido: não presuma nada
> que não esteja aqui ou no repositório. **Todo número que ele afirma foi medido
> em 18/08/2026, com o comando ao lado — refaça-os antes de confiar.**
>
> Continuação de `PROMPT-SAAS-FASE-H.md`, cuja Fase H foi executada. O que
> mudou está na §1, e a §1.3 traz a correção mais importante desta fase: **uma
> alegação escrita sem medir, dentro do MESMO commit que explicava por que
> alegações sem medir são perigosas** — e a medição que a derrubou veio poucos
> minutos depois, ainda na mesma sessão.

---

## 0. Onde o trabalho parou

O yFinnance (`C:\financas`) é um controle financeiro pessoal, Node >= 22, ESM,
`node:sqlite` + stdlib, **zero dependência NPM**. Ganhou modo hospedado
(ADR-0040), isolou assinantes por instância (ADR-0041), cobra (ADR-0042), tem o
terceiro modelo de ameaça registrado (ADR-0043), opera com N clientes dentro
(ADR-0044, ADR-0045), cumpre a promessa dos 90 dias (ADR-0046), registra o que
decidiu não automatizar (ADR-0047), classifica o corpo de um erro por
destinatário (ADR-0048), fechou o vazamento de caminho e o relato antecipado da
exclusão (ADR-0049), e agora **para de mentir sobre a rede no diagnóstico,
estende a varredura de vazamento às rotas paramétricas, prova que `npm run`
não reescreve nem engole nada quando usado com `--`, e decide manter os dados
de infraestrutura na resposta de diagnóstico porque a rota já exige sessão do
titular** (ADR-0050).

**Branch:** `master` (a `saas/stripe-assinaturas` já foi incorporada; não há
divergência de `master..HEAD`).

```bash
git log --oneline -13
```

```
33f16e4 fix(test): retencao:varrer também engole --aplicar sem -- — a afirmação anterior não tinha sido medida (H.3.1)
34e5e32 docs(adr): ADR-0050 — a rede, as sete paramétricas, o -- que o npm engole, e o que ficou sem número
2851380 test(ferramentas): `npm run` de verdade, e o achado real por trás do `--` (H.3)
f4c87e8 feat(infra): a varredura de vazamento de caminho passa a cobrir as 7 rotas paramétricas (H.2)
6510940 fix(http): GET /api/estado para de mentir sobre a rede em modo hospedado (H.1)
5dca0fb docs: prompt da Fase H — o que sobrou quando a medicao virou habito
a2117b8 docs(adr): ADR-0049 — o caminho num 200, o status de um erro de disco, a tabela derivada e o relato antes do ato
72590b4 chore(infra): o DESCRITOR por assinante aberto passa a ser medido (G.5)
242b3f9 feat(retencao): o relato ANTECEDE a exclusao, e nao pode ser calado (G.3)
f91638c docs(readme): a tabela de suites vira DERIVADA, com portao de bijecao (G.4)
3ffd4ab fix(http): erro de DISCO na resolucao de tenant vale 500, nao 404 (G.2)
f617e75 fix(http): o caminho absoluto do volume para de sair em resposta de SUCESSO (G.1)
d373e1f docs: prompt da Fase G — o que a medicao encontrou depois de tudo rodar
```

---

## 1. O que a Fase H mediu, e o que ela mudou

### 1.1 Baseline atual

```bash
npm test
# ℹ tests 715 · ℹ pass 714 · ℹ fail 1 · ℹ duration_ms 9130
```

Eram 709/708. A **única** falha continua sendo ambiental:
`tests/local.test.mjs`, o portão que exige ausência de `node_modules`.

⚠️ **O `rm -rf` de `node_modules` segue fora de cogitação nesta sessão.** Não
insista. Reporte a falha e siga — ela não é sua.

```bash
node -e "const p=require('./package.json');console.log(p.dependencies,p.devDependencies)"
# {} {}
```

`dependencies` e `devDependencies` vazios continuam sendo Definition of Done.

```bash
ls tests/*.test.mjs | wc -l          # 47 (eram 46)
ls src/migrations | wc -l            # 13 (inalterado)
ls src/migrations-assinantes | wc -l # 2  (inalterado)
ls src/ferramentas/*.mjs | wc -l     # 7  (inalterado)
ls infra/*.mjs | wc -l               # 4  (inalterado)
grep -c "^## ADR-" docs/decisoes.md  # 50 (eram 49)
```

⚠️ **A Fase H também não criou migration nenhuma.** É a quarta fase seguida
sem criar — nenhuma das decisões desta fase precisava de schema.

### 1.2 O que existe agora e não existia

| | |
|---|---|
| `http/api.mjs` — `rede` de `GET /api/estado` | lê `ctx.modo`; `somenteLoopback` e `endereco` dizem a verdade nos dois modos |
| `infra/medir-caminhos-resposta.mjs#fabricarFixturasParametricas` | cria pela API pública um id válido por rota `GET .../:id`, e a varredura passa a cobrir 41 das 91 rotas |
| `infra/medir-caminhos-resposta.mjs#varrerParametricas` | visita as 7 paramétricas e afirma `semFixture` — cobertura nomeada, não presumida |
| `tests/npm-run.test.mjs` | `npm run` de verdade para `assinante:excluir` e `retencao:varrer`; existência de arquivo para os 6 |
| `docs/decisoes.md` | **ADR-0050** (as cinco decisões da Fase H, uma delas corrigida no mesmo dia) |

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

⚠️ **NENHUM dos sete conjuntos mudou de tamanho na Fase H**, pelo quinto
documento seguido para os cinco de rota e pelo segundo para os dois de erro. É
o mesmo precedente que a §9 cobra — a Fase H acrescentou uma suíte e um módulo
de medição sem tocar em nenhum deles.

```bash
node -e "import('./src/http/api.mjs').then(m=>console.log('ROTAS:',m.ROTAS.length))"
# ROTAS: 91    (inalterado — a Fase H não acrescentou rota nenhuma)

node infra/medir-caminhos-resposta.mjs
# === modo hospedado ===
#   GET sem parâmetro (VARRIDAS): 34
#   GET com :parâmetro (VARRIDAS com id fabricado): 7
#   não-GET (NÃO varridas): 50
# rotas que devolvem o CAMINHO ABSOLUTO do volume: 0
# === modo local ===
# rotas que devolvem o CAMINHO ABSOLUTO do volume: 3
#   - /api/estado
#   - /api/importar/arquivos
#   - /api/assistente

node infra/medir-frota.mjs 50 | tail -6
# descritores antes → depois         220 → 470  (+250)
# por assinante aberto (descritor)   5.00     ← ainda é o número de WINDOWS
# por assinante aberto               825 KB de RSS

grep -rn "cron" src/ | wc -l    # 19  (18 são sincronização/assíncrono — armadilha 38, reconfirmada)
grep -rnw "cron" src/ | wc -l   # 1
```

### 1.3 ⛔ O que a Fase H mediu, e que contradiz o esperado

**A alegação sem medição mais próxima possível do próprio aviso contra ela.**
O commit que criou `tests/npm-run.test.mjs` (H.3) escreveu, na própria
documentação do arquivo: *"nenhum dos outros cinco recebe flag nem argumento
posicional"*. Ninguém tinha rodado

```bash
grep -n "process.argv" src/ferramentas/*.mjs
```

antes de escrever essa frase. Rodado poucos minutos depois, por desconfiança:

```
src/ferramentas/varrer-retencao.mjs:39:const comJson = process.argv.includes('--json');
src/ferramentas/varrer-retencao.mjs:40:const aplicar = process.argv.includes('--aplicar');
```

`varrer-retencao.mjs` — o comando **mais** destrutivo dos seis, o único capaz
de apagar vários assinantes numa chamada — tinha o mesmo mecanismo de
`--aplicar`, e portanto o mesmo risco de a flag ser engolida pelo `npm run`
sem o `--`. Medido:

```
npm run retencao:varrer --aplicar          # SEM --: "modo SECO" no log
npm run retencao:varrer -- --aplicar       # COM --: "modo APLICAR" no log
```

Confirmado, e corrigido no mesmo dia (commit H.3.1): o teste e o ADR-0050 §3
passaram a cobrir os dois comandos. **A lição não é "meça antes de escrever
código"** — isso já é o método (§3, item 4). A lição é que **explicar por
escrito uma armadilha não imuniza contra cometê-la na frase seguinte**, e o
antídoto continua sendo o mesmo de sempre: rodar o `grep`, não confiar na
lembrança do que "parece óbvio" sobre os outros cinco arquivos.

**O resto reproduziu exatamente como a Fase G tinha deixado.** Todos os
números herdados do `PROMPT-SAAS-FASE-H.md §1.1` e §4.1 foram reconferidos
antes de qualquer edição (§1.1 e §1.2 acima), e nenhum divergiu do que o
documento afirmava — ao contrário da Fase G, que tinha achado cinco
contradições, a Fase H não achou nenhuma nos números herdados. Vale registrar
isso também: nem toda fase precisa achar uma premissa falsa para justificar a
medição — a medição vale mesmo quando confirma.

### 1.4 As decisões já tomadas — não as reabra

Tudo que a `PROMPT-SAAS-FASE-H.md §1.4` listava continua valendo sem mudança.
Acrescido pela Fase H:

| | |
|---|---|
| **`rede.somenteLoopback` em `GET /api/estado`** | lê `ctx.modo`; não é a decisão de `caminhoVisivel` — o campo estava ERRADO, não escondido do destinatário errado (`ADR-0050 §1`) |
| **literal do endereço aberto** | continua exclusivo de `app.mjs`; `api.mjs` descreve hospedado como `'todas as interfaces'`, nunca `'0.0.0.0'` (`ADR-0050 §1`) |
| **cobertura da varredura de vazamento de caminho** | 41 das 91 rotas (34 sem parâmetro + 7 paramétricas com fixture fabricada pela API pública); as 50 de mutação seguem fora, 3 delas destrutivas (`ADR-0050 §2`) |
| **fixture de rota paramétrica** | criada pela API pública (POST de verdade), nunca por acesso direto ao banco (`ADR-0050 §2`) |
| **cobertura de `npm run` de verdade** | só os comandos com FLAG destrutiva (`assinante:excluir`, `retencao:varrer`); os outros quatro só têm o teste de existência de arquivo (`ADR-0050 §3`) |
| **descritores por assinante em Linux** | **não medido nesta fase** — sem ambiente disponível sem recorrer a subir o Docker Desktop para um item `[P2]` (`ADR-0050 §4`) |
| **dados de infraestrutura em `GET /api/estado`** | **ficam** — a rota exige sessão do próprio titular nos dois modos, e o prêmio de uma conta comprometida é o financeiro, não a versão do SQLite (`ADR-0050 §5`) |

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
7. ⛔ **São QUATRO as operações capazes de destruir dado de cliente sem volta**:
   - `restaurarTenant` — nunca contra `YF_DIR_DADOS` de produção em
     desenvolvimento, e nunca invertendo a ordem (confere, depois copia);
   - `varrerRetencao(..., { aplicar: true })` e `npm run retencao:varrer --aplicar`
     — apaga **N** assinantes numa chamada. **Rode sempre o modo seco primeiro**,
     e **use sempre `--` antes de `--aplicar`** — sem ele o npm engole a flag
     silenciosamente e o comando cai em modo seco sem avisar (medido na Fase H,
     `ADR-0050 §3`). Ela escreve `APAGANDO <tenant>` no stderr **antes** de cada
     exclusão, e essa linha é o único registro que sobra;
   - `DELETE /api/assinante` — apaga o assinante da própria requisição;
   - `npm run assinante:excluir <tenant> --aplicar --confirmar="…"` — apaga **um
     assinante nomeado, ignorando a retenção de propósito**. Seco por default;
     a saída 2 significa "havia trabalho e eu não o fiz". **Mesmo aviso do `--`**
     que o item acima — é o mesmo mecanismo, medido no mesmo comando.

### 2.3 Dependências

8. **Zero dependência NPM**, incluindo o SDK do Stripe — que já foi dispensado e
   não volta.
9. **Não instale nada.** Nem `npm i`, nem `npx <pacote>`, nem "só para teste".

### 2.4 Rede

10. A lista de saídas de rede é fechada e é invariante do produto. São **três**:
    ```bash
    grep -rn "https://api\." src/ --include=*.mjs
    # src/integracoes/ia.mjs:23        https://api.anthropic.com/v1/messages
    # src/integracoes/stripe.mjs:36    https://api.stripe.com
    # src/integracoes/telegram.mjs:22  https://api.telegram.org
    ```
    Uma quarta exige ADR, e os **dois** portões de `tests/local.test.mjs` (URL
    externa **e** referência a `fetch`) têm de ser atualizados juntos.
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
   falhando não é portão. ⛔ **COMMITE ANTES DE SABOTAR** (armadilha 32), e
   **confira que a sabotagem entrou no arquivo** antes de interpretar o
   resultado (armadilha 37).
4. **Escreva o teste contra a FONTE** (README, ADR, schema, doc do Stripe), nunca
   copiando o valor que o código produz hoje.
5. **Não amanse o portão.** Se um teste reprova depois da sua mudança, a hipótese
   default é que o portão está certo. **Se for o teste que está errado, prove
   com uma medição antes de mudá-lo** — ver armadilhas 8, 13, 20, 29 e 33.
6. Um defeito = um commit. Achado novo vira backlog, não anexo.
7. Ao fim de **cada** tarefa: `npm test`, **saída colada**, toda falha explicada.
8. ⚠️ **Comece pela varredura, não pela correção, sempre que o defeito for de
   CLASSE** ("caminho absoluto numa resposta", "erro classificado errado",
   "flag engolida pelo npm"). O portão que dimensiona o defeito vale mais que a
   correção do caso que você já conhece.
9. 🆕 **Quando escrever "nenhum outro X faz Y", rode o `grep` antes de escrever
   a frase — não depois.** A Fase H cometeu isso dentro do próprio commit que
   citava a armadilha 5 em prosa (§1.3, armadilha 39).

### 3.1 Armadilhas medidas — 1 a 5 da Fase A, 6 a 12 da B, 13 a 18 da C, 19 a 25 da D, 26 a 29 da E, 30 a 33 da F, 34 a 38 da G, **39 a 42 da H**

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
    a arquivo com acento, leia e escreva em `node` com `'utf8'`.
13. **Uma sabotagem que passa nem sempre é portão cego — às vezes ela não é
    defeito.** *Discriminante:* ver as armadilhas 22, 26 e 37.
14. **Uma guarda pode ser INERTE porque a outra metade da condição já é falsa.**
15. **Alargar uma camada de segurança sem alargar a irmã dela.** Ao alargar uma
    allowlist, `grep` pelo CONCEITO, não pelo nome da função que você editou.
16. **Teste de comportamento não vê canal lateral de tempo.**
17. **O portão de URL externa audita COMENTÁRIO, e às vezes quem cede é a prosa.**
18. **Fixture que compartilha estado entre casos mede a ORDEM DE EXECUÇÃO.**
19. **Uma fixture montada por caso pode medir a si mesma.** Quando o defeito
    aponta para algo que a fixture fabricou, suspeite da fixture primeiro.
    ⚠️ A Fase H aceitou esse risco por escrito em `fabricarFixturasParametricas`:
    o antídoto foi o teste afirmar o DENOMINADOR (`semFixture` vazio), não só a
    ausência de vazamento — uma rota paramétrica nova sem fixture correspondente
    aparece nomeada, em vez de sumir dentro da cobertura.
20. **O recíproco escrito à mão pode reprovar com razão e medir a coisa errada.**
    Pergunte *"o que este nome SIGNIFICA?"* antes de *"o que conserto no código?"*.
21. **Um erro pode escapar sem a palavra que o identifica.** Em operação
    destrutiva, o texto do erro é parte da garantia.
22. **Uma sabotagem que passa pode ser um defeito real que nenhum caso mede.**
    A pergunta é *"o que exatamente isto passa a permitir?"*.
23. **Uma decisão escrita num arquivo pode ser contrariada noutro.**
24. **Duas listas escritas à mão para o mesmo conjunto: a segunda envelhece
    calada.** Uma lista pretendida tem UM dono; os outros arquivos afirmam
    PROPRIEDADES.
25. **Um portão parcial que não diz o que não pega é lido como completo.** Todo
    portão estático deve escrever, no próprio texto, qual defeito não alcança.
26. **Uma sabotagem pode não permitir NADA e ainda assim DESARMAR o detector de
    outra que permite tudo.** *"O que isto impede a suíte de pegar?"* — e depois
    de sabotar uma guarda, sabote a guarda que a pegou.
27. **Documentar uma ausência cria o termo que polui a varredura que a prova.**
    Releia o que a varredura ACHOU, nunca só quantas linhas ela devolveu, e
    recorte comentário antes de varrer código.
28. **`filter(Boolean)` não filtra espaço, e o custo é trocar de QUEM é a culpa.**
    Em toda lista vinda de ambiente, `trim` ANTES de `filter`.
29. **Quem responde pode ser uma camada acima da que você está testando, e aí a
    MENSAGEM não é contrato.** Em rota nova, afirme o STATUS.
30. **A allowlist de "erro deliberado" não é a allowlist de "mensagem segura".**
    Classifique por DESTINATÁRIO, nunca por PROCEDÊNCIA.
31. **O `grep` que acha o sítio de um vazamento não é o `grep` do mecanismo.**
    Para vazamento, conte a FORMA (quem monta a resposta), não o MECANISMO (quem
    captura) — e escreva esse portão ANTES da correção.
32. **Sabotar arquivo NÃO VERSIONADO empilha as sabotagens em silêncio.**
    **COMMITE ANTES DE SABOTAR.**
33. **Uma segunda afirmação da mesma propriedade não envelhece calada: ela nasce
    errada.** Uma propriedade tem UM portão. Os outros arquivos afirmam o
    RECÍPROCO — nunca a mesma coisa por outro caminho.
34. **`ROTAS` tem DUAS FORMAS, e qual delas você recebe depende de quem foi
    importado antes.** `compilarRotas()` troca `caminho` de string por `RegExp`
    nas paramétricas. Trate `typeof` como parte do contrato.
35. **`-m @'…'@` é here-string do PowerShell, e a ferramenta de shell pode ser o
    Bash: o commit sai com `@` como ASSUNTO.** Mensagem multi-linha vai por
    `-F <arquivo>`, e confira com `git log --oneline` depois.
36. **Um `grep` pelo nome do método não vê chamada por ACESSO COMPUTADO.**
    Ao concluir que uma capacidade não existe, varra pelo OBJETO (`log[`,
    `obj[`), não só pelo nome do método.
37. **Uma sabotagem pode não ter sido APLICADA, e o verde resultante é lido
    como portão cego.** Antes de responder as perguntas das armadilhas 22 e 26,
    responda a mais barata: *a sabotagem entrou no arquivo?*
38. **Um número herdado COM comando ao lado pode não ser reproduzível pelo
    comando — porque o termo da varredura é substring de uma palavra comum.**
    Em português, varra com `-w` toda vez que o termo for curto.

39. 🆕 **Uma hipótese sobre o que o `npm run` engole pode estar certa na
    METADE ERRADA.** A suposição inicial da Fase H era que um argumento
    POSICIONAL sem `--` seria engolido. Medido antes de escrever o teste: não
    é — no npm 11 deste ambiente, `npm run <script> arg` chega ao processo
    filho igual a `npm run <script> -- arg`. O que É engolido é uma FLAG:
    `npm run assinante:excluir tenant --aplicar` sem `--` faz o npm ler
    `--aplicar` como configuração DELE PRÓPRIO (`npm warn Unknown cli config`),
    e o script nunca a vê — roda em modo seco em silêncio. *Revelado por:*
    rodar as duas formas (com e sem `--`) e comparar a linha de comando que o
    npm ecoa antes de executar, ANTES de escrever a asserção do teste.
    **Meça as DUAS metades de um risco composto (posicional × flag) em vez de
    generalizar de uma para a outra — elas podem se comportar diferente no
    mesmo `npm run`.**

40. 🆕 **Explicar uma armadilha em prosa não imuniza contra cometê-la na frase
    seguinte.** O commit que criou `tests/npm-run.test.mjs` escreveu, sem rodar
    `grep`, que "nenhum dos outros cinco [comandos] recebe flag" — e a
    afirmação era falsa: `varrer-retencao.mjs`, o mais destrutivo dos seis,
    tem o mesmo `process.argv.includes('--aplicar')`. *Revelado por:*
    `grep -n "process.argv" src/ferramentas/*.mjs`, rodado por desconfiança
    minutos depois de escrever a frase — não antes. **Toda alegação do tipo
    "nenhum outro X faz Y" é a armadilha 5 em nova roupa, e o `grep` que a
    resolve custa segundos: rode-o ANTES de escrever a frase, mesmo — especialmente
    — dentro do commit que está documentando por que isso importa.**

41. 🆕 **A ferramenta de busca por conteúdo desta sessão pode renderizar `/`
    como `\` em certas saídas, e o arquivo real está correto.** Buscar por
    rotas com `-C` de contexto mostrou `'\api\faturas:id/pagamento'` e
    `\ A Pluggy saiu do app` (deveria ser `// A Pluggy saiu`) onde o arquivo
    real tinha `/api/faturas/:id/pagamento` e `// A Pluggy saiu` — confirmado
    lendo o arquivo diretamente. *Revelado por:* comparar a saída da busca por
    conteúdo com a leitura direta do arquivo nas mesmas linhas, depois de
    estranhar uma rota com barras invertidas no meio do caminho. **Nunca edite
    com base só na saída de uma busca por conteúdo quando o resultado parecer
    sintaticamente estranho — confirme com leitura direta do arquivo antes de
    agir; o defeito pode estar na renderização da ferramenta, não no código.**

42. 🆕 **`execFileSync('npm.cmd', args)` sem `shell` falha com `EINVAL` no
    Windows.** É como o Windows resolve arquivos `.cmd` — precisa passar por
    `cmd.exe /c` (ou `shell: true`, que traz um aviso de depreciação sobre
    argumentos não escapados, seguro aqui porque são todos literais fixos do
    teste, nunca entrada externa). *Revelado por:* prototipar a chamada antes
    de escrever o teste final e ver `status null, code EINVAL`. **Ao invocar
    `npm` de dentro de `child_process` em teste que roda neste ambiente
    Windows, use `cmd.exe /c <linha completa>`, nunca `execFileSync('npm.cmd',
    [...])` direto.**

---

## 4. O terreno da Fase I, medido

### 4.1 O que a Fase H entregou e você vai consumir

- `rede: { endereco, porta, somenteLoopback }` de `GET /api/estado` — lê
  `ctx.modo`, nunca cravado; `endereco` diz `'todas as interfaces'` em
  hospedado, sem embutir o literal `0.0.0.0` (exclusivo de `app.mjs`);
- `infra/medir-caminhos-resposta.mjs#fabricarFixturasParametricas` — cria pela
  API pública um id por rota paramétrica; `varrerParametricas` visita as 7 e
  afirma `semFixture`;
- `tests/npm-run.test.mjs` — `npm run` de verdade para `assinante:excluir` e
  `retencao:varrer` (os dois com flag destrutiva), existência de arquivo para
  os 6;
- e o que já existia: `caminhoVisivel`, `statusDoErro`, `corpoDoErro`,
  `ERROS_DO_CLIENTE` (10), `ERROS_DO_OPERADOR` (5), `descreverExclusao`,
  `CONFIRMACAO_EXCLUSAO_OPERADOR`, `varrerRetencao`, `contarAssinantes`,
  `migrarTenants`, `restaurarTenant`, `excluirAssinante`, `montarExportacao`,
  `criarResolvedor`, `fecharTenant`, `aplicarEvento`, `temAcesso`,
  `retencaoVencida`, `provisionarAssinante`, `verificarAssinatura`,
  `stripe.chamar`, `criarServidor({ buscarStripe })`.

### 4.2 ⛔ O que a Fase H NÃO fez, e você não pode presumir

**Não corrigido — o defeito ou lacuna é conhecido e tem comando:**

1. **50 rotas de mutação seguem fora da varredura de vazamento de caminho.**
   ```bash
   node infra/medir-caminhos-resposta.mjs | grep "não-GET"
   # não-GET (NÃO varridas): 50
   ```
   Três são destrutivas; as outras 47 (`PUT`/`POST` não destrutivos) nunca
   foram varridas quanto a devolver caminho absoluto do volume no corpo.

2. **4 dos 6 comandos operacionais não são exercidos por `npm run` de
   verdade** — só `assinante:excluir` e `retencao:varrer` (os dois com flag
   `--aplicar`) são. `migrar-frota.mjs`, `contar-assinantes.mjs` e
   `backup-agora.mjs` só leem `--json`; `restaurar-tenant.mjs` tem argumento
   posicional (`tenant`, `arquivo`) mas nenhuma flag — o risco 2 da armadilha
   39 é especificamente de flag, e `restaurar-tenant` não tem esse mecanismo.
   Ainda assim, ninguém rodou `npm run restaurar:tenant -- <tenant> <arquivo>`
   de verdade para confirmar que o posicional duplo atravessa igual ao único.

3. **Nada verifica que o pipeline real chama `migrar:frota`.**
   `tests/deploy.test.mjs` lê texto — não constrói imagem, não sobe container.

**Não buscado — ausência de achado aqui é ausência de busca:**

4. **Descritores por assinante em Linux.** O comando está pronto
   (`node infra/medir-frota.mjs 50` dentro de um container), mas nenhum
   ambiente Linux com Node esteve disponível nesta sessão — só a distro
   interna `docker-desktop`, parada, sem Node instalado. Subir o Docker
   Desktop inteiro para medir um número `[P2]` foi julgado desproporcional; a
   próxima sessão, se tiver o Docker rodando, mede em minutos.
5. **Vazamento de caminho sob CONDIÇÃO** — disco cheio, arquivo ausente,
   assinante em outro estado. O que a varredura roda é o caminho feliz, nos
   dois planos (34 sem parâmetro + 7 paramétricas).
6. **O corpo de erro de uma resposta de MUTAÇÃO nunca foi varrido em
   runtime.** `tests/vazamento-erro.test.mjs` mede caminhos escolhidos, não
   uma varredura sistemática.
7. **Interrupção no meio da importação em massa**, não medida.
8. **Nenhum valor de dinheiro vindo do Stripe é lido pelo app**, e
   `paraCentavos` continua recusando `number`. Nada mudou, e nada foi
   buscado.
9. **Nenhuma OUTRA rota além de `/api/estado` foi auditada quanto a expor
   dado de infraestrutura** (versão, plataforma, host). O ADR-0050 §5 decidiu
   manter o que `/api/estado` expõe — não decidiu que mais nada expõe nada.

### 4.3 O que a Fase H fez e o documento anterior previa diferente

- a §5.3 do `PROMPT-SAAS-FASE-H.md` sugeria "um caso que roda os sete [comandos]
  e afirma só o código de saída do modo seco" — a Fase H mediu antes de seguir
  essa sugestão ao pé da letra, e decidiu por dois comandos reais (não sete),
  escolhidos pelo mecanismo em risco (flag destrutiva), não por simetria;
- a mesma seção presumia, sem dizer, que o risco do `--` era sobre argumento
  posicional — era sobre flag (armadilha 39);
- a §5.4 esperava um número de Linux ou uma decisão explícita de não medir; o
  que saiu foi a segunda, com a razão registrada (ADR-0050 §4) em vez do
  silêncio que o `PROMPT-SAAS-FASE-H.md §4.2` item 7 criticava.

---

## 5. FASE I — o que sobrou

### 5.1 As 47 rotas de mutação não destrutivas, na varredura de vazamento `[P1]`

§4.2 item 1. A varredura cobre 41 das 91; as 50 de mutação ficam de fora, e 3
são destrutivas — `DELETE /api/assinante`, `DELETE /api/contas/:id` e
similares.

- as **47 não destrutivas** (`POST`/`PUT` que criam ou atualizam, sem apagar)
  são o alvo natural: uma varredura que só POSTA e depois LÊ a resposta do
  próprio POST não precisa reverter nada — o registro criado é descartável, do
  mesmo jeito que `fabricarFixturasParametricas` já descarta o que cria;
- ⚠️ **meça antes de generalizar**: pode haver mutação que não seja
  simplesmente "cria um registro descartável" — webhooks, rotas de
  cobrança, rotas que mudam estado de um assinante. Cada uma dessas precisa de
  decisão própria sobre se entra nesta varredura ou fica documentada como fora;
- **não presuma que o resultado é zero.** A Fase G achou três vazamentos onde
  o documento anterior conhecia um; a Fase H achou zero nas paramétricas. Os
  dois resultados são igualmente válidos — o que não vale é não medir.

### 5.2 O número de descritores em Linux, se houver ambiente `[P2]`

§4.2 item 4. Se a sessão tiver acesso a um container Linux (Docker rodando, ou
outro meio), rode `node infra/medir-frota.mjs 50` lá dentro e compare com o
`ulimit -n` do container. Se **não** tiver, não force — documente de novo como
não verificado, com a mesma honestidade do ADR-0050 §4, e não gaste o
orçamento da fase tentando contornar a ausência de ambiente.

### 5.3 `npm run restaurar:tenant` de verdade, com os dois posicionais `[P2]`

§4.2 item 2. Só falta um: confirmar que `tenant` e `arquivo`, os dois
posicionais, atravessam o `npm run` sem precisar de `--` — a armadilha 39 já
mostrou que posicional único atravessa; múltiplos posicionais são a variação
que ninguém mediu ainda.

### 5.4 Vazamento de caminho sob condição de erro `[P2]`

§4.2 item 5. Forçar `ENOENT`/`EACCES` numa leitura de disco dentro de uma rota
que hoje passa pela varredura do caminho feliz, e conferir se o caminho
absoluto aparece na mensagem de erro que `corpoDoErro` monta. É a interseção
entre `vazamento-caminho.test.mjs` (caminho feliz) e `vazamento-erro.test.mjs`
(erro, mas por caminhos escolhidos à mão) — nenhum dos dois cobre "erro real
disparado pela MESMA rota que a varredura de sucesso visita".

### 5.5 Dinheiro vindo do Stripe `[P2]`

Ainda sem leitor. Se aparecer, unidade menor inteira casa com centavos, moeda
**explícita**, e `paraCentavos` continua recusando `number`.

---

## 6. FASE J — o que fica para depois

1. **Interrupção no meio da importação em massa**, não medida.
2. **Múltiplas réplicas.** Todo o desenho pressupõe **um** processo por volume.
3. **Papéis e escopos dentro de um assinante.** Hoje é um usuário por banco
   (`ADR-0043 §4`).
4. **Um alarme para "o cron nunca foi configurado".** Hoje nada avisa
   (`ADR-0047 §1`).
5. **Um portão que construa a imagem e suba o container** (§4.2 item 3).
6. **Auditoria de OUTRA rota expondo dado de infraestrutura** além de
   `/api/estado` (§4.2 item 9).

---

## 7. FASE I — verificação executável

Não declare nada pronto por inspeção. Execute e **cole**.

```bash
npm test    # 715 hoje; 714 passam; a 1 falha é a ambiental da §1.1
```

**Não use lista curada de portões.** `npm test` é `node --test`, que descobre os
**47** arquivos de `tests/` sozinho — é a enumeração, e é ela que vale.

Os da Fase H, que têm de continuar verdes — **todos vistos reprovando em
18/08/2026, com a contagem ao lado**:

- [ ] `rede.somenteLoopback` voltando a `true` cravado → `hospedado.test.mjs`
      cai em 1 (o caso "diz a verdade no modo hospedado (§5.1)")
- [ ] `fabricarFixturasParametricas` sabotada (campo cru na resposta de uma
      paramétrica) → `vazamento-caminho.test.mjs` cai em **3** (as duas
      varreduras paramétricas + o estático que já existia)
- [ ] `package.json` apontando `assinante:excluir` para arquivo inexistente →
      `npm-run.test.mjs` cai em **5**, `exclusao-manual.test.mjs` cai em 1
- [ ] código de saída de `excluir-assinante.mjs` trocado (4 → 1) →
      `npm-run.test.mjs` cai em 1, isolado
- [ ] `--aplicar` de `varrer-retencao.mjs` parando de checar `process.argv` →
      `npm-run.test.mjs` cai em 1 (o caso do modo SECO/APLICAR)

Os das fases anteriores, reconferidos em 18/08/2026 (Fase H) e antes:

- [ ] `caminhoVisivel` sempre revelando → `vazamento-caminho` cai
- [ ] `/api/assistente` voltando a ecoar o caminho cru → cai em 2
- [ ] o sítio de tenant voltando a `e.status ?? 404` → `status-erro` cai em 2
- [ ] `statusDoErro` obedecendo qualquer status colado → cai em 1
- [ ] uma suíte sumindo da tabela do README → `local.test.mjs` cai em 1 (+1 ambiental)
- [ ] o relato de exclusão passando para DEPOIS do ato → `retencao-varredura` cai em 1
- [ ] `corpoDoErro` devolvendo sempre `e.message` → `vazamento-erro` cai em 2
- [ ] `ERROS_DO_CLIENTE` ignorado (só `status` decide) → cai em 2
- [ ] `import` estático `http/api.mjs -> ../provisionar.mjs` → `camadas` cai em 2
- [ ] o default de `assinante:excluir` deixando de ser seco → `exclusao-manual` cai em 3
- [ ] `CONFIRMACAO_EXCLUSAO_OPERADOR` colapsando na do titular → cai em 2
- [ ] filtro da varredura removido, sem `forcar` → `retencao-varredura` cai em 4
- [ ] filtro removido **com** `forcar` → cai em **1** (só o portão estático)
- [ ] `tenant` do CORPO virando o alvo da exclusão → cai em 2
- [ ] `/api/assinante` posta em `SEM_ASSINATURA` → cai em 4
- [ ] a rota do webhook voltando a ler `webhookSecret` singular → `rotacao` cai em 1
- [ ] `VOLUME` divergindo de `YF_DIR_DADOS` → `deploy.test.mjs` cai em 1
- [ ] `timingSafeEqual` → `===` no HMAC → `stripe.test.mjs` cai em 1
- [ ] entitlement removido → `multiassinante.test.mjs` + `exclusao` caem em 6

---

## 8. Definition of Done

### 8.1 Do trabalho

1. `npm test` verde, **exceto** a falha ambiental da §1.1, explicada.
2. `dependencies` e `devDependencies` seguem `{}`.
3. Todo portão novo **visto reprovando** antes de valer — **depois de commitar**
   (armadilha 32) e **conferindo que a sabotagem aplicou** (armadilha 37).
4. Todo número deste documento reconfirmado, ou corrigido com o comando ao
   lado. ⚠️ **Inclusive os que já vêm com comando** (armadilha 38) — e
   **inclusive as afirmações "nenhum outro X faz Y"**, que precisam do `grep`
   rodado ANTES de escritas, não depois (armadilha 40).
5. ADRs escritos **quando o código existir**: **0051** em diante. **0050** já
   está em `docs/decisoes.md` (50 ADRs no total).
6. Nenhum segredo versionado, e nenhuma PII em log **nem em saída de comando**.
7. As **11 regras** do README seguem 11.
8. **Suíte nova entra na tabela do README no MESMO commit.**
9. **Mensagem de commit multi-linha por `-F <arquivo>`**, e conferida com
   `git log --oneline`.
10. 🆕 **Antes de editar com base numa busca por conteúdo que pareça
    sintaticamente estranha (barras invertidas onde não deveriam estar,
    comentário sem `//`), confirme lendo o arquivo diretamente** — pode ser a
    ferramenta renderizando errado, não o código (armadilha 41).

### 8.2 O que reportar ao fim

- comando executado, na íntegra, e saída **medida** — não parafraseada;
- toda falha explicada;
- **o que NÃO foi verificado, nomeado**, e separado do que não foi corrigido —
  a §4.2 deste documento é o modelo;
- backlog do que sobrou, priorizado;
- **armadilhas novas**, numeradas a partir da **43**, no formato da §3.1.

### 8.3 Promoção para LIVE — passo humano, fora deste prompt

Não execute. O checklist é o mesmo do `PROMPT-SAAS-FASE-H.md §8.3`, sem
alteração — nenhuma decisão da Fase H mudou o caminho para produção. Acrescido:

- [ ] `GET /api/estado` conferido num deploy hospedado real, e `rede` mostrando
      `somenteLoopback: false` — se mostrar `true` num processo que escuta em
      todas as interfaces, a correção da Fase H regrediu
- [ ] `npm run retencao:varrer -- --aplicar` (com o `--`) confirmado como a
      forma que o cron do host realmente usa — se o cron estiver configurado
      sem o `--`, ele roda em modo seco há quem sabe quanto tempo, sem avisar

---

## 9. O que NÃO fazer

- Não instale nada, nem o SDK do Stripe.
- Não apague `node_modules`.
- Não escreva na conta Stripe **live** — nem Payment Link.
- Não afrouxe `SEM_ORIGEM`, `PLATAFORMA`, `SEM_ASSINATURA` nem `RETENCAO`.
  **As Fases E a H acrescentaram uma rota destrutiva, cinco suítes e três
  módulos de medição sem tocar em nenhum dos cinco conjuntos** — é o precedente.
- **Não amanse o recíproco de `multiassinante.test.mjs`.**
- Não confie no redirect do checkout como prova de pagamento.
- **Não afrouxe `registrar_`.**
- **Não normalize identificador de tenant.** Recuse. ⚠️ Isso **não** vale para
  o header `Host`, insensível a caixa por especificação.
- **Não inverta a ordem de `restaurarTenant`**, e não remova a guarda de
  pertencimento por caminho.
- **Não faça a migração da frota abortar no primeiro erro**, e não faça lista
  vazia responder sucesso.
- **Não troque o default de `varrerRetencao` para `aplicar: true`**, e não
  passe `forcar` no caminho da varredura.
- **Não ponha `migrar:frota`, `retencao:varrer` nem `assinante:excluir` no
  entrypoint do container.**
- **Não implemente agendador dentro do processo.**
- **Não deixe o `tenant` do corpo escolher o alvo de nada.**
- **Não importe `provisionar.mjs`, `manutencao.mjs` nem `app.mjs` de dentro de
  `http/`, `core/`, `dominio/`, `integracoes/` ou `importadores/`.**
- **Não classifique um erro por quem o escreveu.** A divisão é de destinatário.
  E **não acrescente classe de erro sem pôr o nome num dos dois conjuntos.**
- **Não monte um segundo corpo de erro em `src/http/`.** Use `corpoDoErro`.
- **Não colapse `CONFIRMACAO_EXCLUSAO` e `CONFIRMACAO_EXCLUSAO_OPERADOR`.**
- **Não crie tabela de auditoria da exclusão.**
- **Não sabote arquivo não versionado.** Commite antes.
- **Não reafirme, num arquivo novo, uma propriedade que já tem portão dono.**
- **Não ponha caminho de disco numa resposta sem passar por `caminhoVisivel`.**
- **Não escreva `caminhoVisivel` como `modo !== HOSPEDADO`.**
- **Não esconda um campo tirando-o da resposta.** `null` diz "não é para você
  ver"; ausente diz "servidor antigo".
- **Não invente um segundo critério para classificar erro.**
- **Não troque tudo para 500 na resolução de tenant.**
- **Não reescreva a tabela de suítes do README à mão sem manter a bijeção.**
- **Não torne o relato de exclusão silenciável**, e não o mova para o stdout.
- **Não crie política de despejo sem o número de LINUX.**
- 🆕 **Não escreva `rede.endereco` como o literal `'0.0.0.0'` em `api.mjs`.**
  O endereço aberto continua exclusivo de `app.mjs` — descreva, não cite
  (`ADR-0050 §1`).
- 🆕 **Não presuma que "posicional" e "flag" se comportam igual sob `npm run`
  sem `--`.** Meça os dois separadamente antes de escrever qualquer asserção
  sobre qual atravessa (armadilha 39).
- 🆕 **Não escreva "nenhum outro comando faz X" sem o `grep` rodado antes.**
  A armadilha 40 é a 5 cometida dentro do texto que a explica.
- Não reimplemente o descarte de evento fora de ordem: `definirEstado` já o faz.
- Não converta o app para `async` "de passagem".
- Não invente número de negócio. Graça (3), retenção (90), tolerância de replay
  (300 s) e limite do webhook (256 KB) estão decididos; o resto, **pergunte**.
- Não amanse portão para fechar tarefa — e se achar que o portão está errado,
  **meça antes**.
- **Não escreva portão para uma mudança que não é defeito**, e **não conclua
  que uma sabotagem que passou é inofensiva** sem responder as TRÊS perguntas:
  *a sabotagem aplicou?* (37), *o que isto passa a permitir?* (22) e *o que
  isto impede a suíte de pegar?* (26).

---

## 10. ⛔ ÚLTIMA TAREFA — gere o próximo prompt

**Antes de encerrar, escreva `PROMPT-SAAS-FASE-J.md` na raiz do repositório**,
seguindo a estrutura deste documento. Isto não é opcional e não é enfeite: é o
que permite a próxima sessão começar sem redescobrir o terreno.

Ele tem de:

1. **abrir com o estado medido**, não com o pretendido: saída de `npm test`,
   `git log --oneline -13`, e o que mudou desde este documento;
2. **carregar as regras invioláveis** (§2), o método (§3) e o "o que não fazer"
   (§9) **na íntegra**;
3. **atualizar a lista de armadilhas** da §3.1, numerando as novas a partir da
   **43**, cada uma com o que a revelou;
4. **trazer os números NOVOS com o comando ao lado**, e **rerodar os
   herdados** — inclusive as afirmações "nenhum outro X faz Y" (armadilha 40);
5. **nomear o que ficou por fazer**, com prioridade, e **o que não foi
   verificado** — em DUAS listas separadas, com título;
6. **repetir esta §10**, apontando para o documento seguinte
   (`PROMPT-SAAS-FASE-K.md`, e assim por diante).

⚠️ **Escreva o prompt seguinte contra o que você MEDIU, não contra o que este
documento previu.** A §1.3 deste tem UM item — a armadilha 39/40, a alegação
sem medição dentro do commit que explicava por que isso importa — e ele só
existe porque alguém desconfiou da própria frase que tinha acabado de escrever
e rodou o `grep`.
