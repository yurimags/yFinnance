# PROMPT — yFinnance SaaS, Fase K: 34 rotas de mutação, o buraco sem nome que a Fase I deixou, o rótulo que inflava a contagem

> Execute este documento inteiro, na ordem. Ele é auto-contido: não presuma nada
> que não esteja aqui ou no repositório. **Todo número que ele afirma foi medido
> em 18/08/2026, com o comando ao lado — refaça-os antes de confiar.**
>
> Continuação de `PROMPT-SAAS-FASE-J.md`, cuja Fase J foi executada. O que
> mudou está na §1. A §1.3 traz os dois achados desta fase: **a lista de
> exclusões que a Fase I escreveu, com um motivo para cada categoria, ainda
> assim deixou 5 rotas fora de TODA categoria** — não porque alguém tenha
> decidido excluí-las, mas porque ninguém tinha comparado a lista de rotas
> cobertas, rota a rota, contra as 40 `POST`/`PUT` que existem. E **a própria
> implementação desta fase cometeu um defeito antes de ser commitada**: um
> rótulo novo para uma chamada que reaproveitava uma rota JÁ contada inflou o
> "34" para "38" — achado comparando a saída da varredura contra a lista de
> rótulos escrita à mão, porque o teste só afirma um PISO e não acusaria um
> número maior que o esperado.

---

## 0. Onde o trabalho parou

O yFinnance (`C:\financas`) é um controle financeiro pessoal, Node >= 22, ESM,
`node:sqlite` + stdlib, **zero dependência NPM**. Ganhou modo hospedado
(ADR-0040), isolou assinantes por instância (ADR-0041), cobra (ADR-0042), tem o
terceiro modelo de ameaça registrado (ADR-0043), opera com N clientes dentro
(ADR-0044, ADR-0045), cumpre a promessa dos 90 dias (ADR-0046), registra o que
decidiu não automatizar (ADR-0047), classifica o corpo de um erro por
destinatário (ADR-0048), fechou o vazamento de caminho e o relato antecipado da
exclusão (ADR-0049), parou de mentir sobre a rede e estendeu a varredura às
paramétricas (ADR-0050), estendeu a mesma varredura a 21 rotas de mutação e
corrigiu a contagem 47/3 que a Fase I tinha inventado sem medir (ADR-0051), e
agora **estende a varredura de 21 para 34 rotas de mutação (33 em modo local),
fecha o buraco sem nome que a lista de exclusões da Fase I tinha deixado, e
documenta um defeito de rotulagem achado e corrigido antes de commitar**
(ADR-0052).

**Branch:** `master` (a `saas/stripe-assinaturas` já foi incorporada; não há
divergência de `master..HEAD`).

```bash
git log --oneline -18
```

```
e7089c4 docs(adr): ADR-0052 — 34 rotas de mutação, o buraco sem nome na lista da Fase I, o rótulo que inflava a contagem
2ece0ea feat(infra): a varredura de vazamento de caminho passa a cobrir 34 rotas de mutação (J.1)
6081f05 docs: prompt da Fase J — 21 rotas cobertas, 19 nomeadas fora, três P2 intactos
71376bf docs(adr): ADR-0051 — 21 rotas de mutação, a contagem 47/3 que nunca foi medida, os dois positionais
983d380 test(ferramentas): npm run restaurar:tenant com os DOIS posicionais, de verdade (I.3)
d76a148 feat(infra): a varredura de vazamento de caminho passa a cobrir 21 rotas de mutação (I.1)
3a56804 docs: prompt da Fase I — o mecanismo provado, o conjunto ainda de fora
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
```

---

## 1. O que a Fase J mediu, e o que ela mudou

### 1.1 Baseline atual

```bash
npm test
# ℹ tests 716 · ℹ pass 715 · ℹ fail 1 · ℹ duration_ms ~9-12s
```

Ainda 715/714. A **única** falha continua sendo ambiental:
`tests/local.test.mjs`, o portão que exige ausência de `node_modules`.

⚠️ **O `rm -rf` de `node_modules` segue fora de cogitação nesta sessão.** Não
insista. Reporte a falha e siga — ela não é sua.

```bash
node -e "const p=require('./package.json');console.log(p.dependencies,p.devDependencies)"
# {} {}
```

`dependencies` e `devDependencies` vazios continuam sendo Definition of Done.

```bash
ls tests/*.test.mjs | wc -l          # 47 (inalterado — nenhum arquivo NOVO, dois editados)
ls src/migrations | wc -l            # 13 (inalterado)
ls src/migrations-assinantes | wc -l # 2  (inalterado)
ls src/ferramentas/*.mjs | wc -l     # 7  (inalterado)
ls infra/*.mjs | wc -l               # 4  (inalterado)
grep -c "^## ADR-" docs/decisoes.md  # 52 (eram 51)
```

⚠️ **A Fase J também não criou migration nenhuma** — a sexta fase seguida
sem criar. Nenhuma das decisões desta fase precisava de schema.

⚠️ **A Fase J não criou arquivo de teste novo.** `tests/vazamento-caminho.test.mjs`
ganhou dois números maiores (`>= 21` → `>= 34` hospedado, `>= 33` local), mas
a contagem de arquivos (47) não mudou — por isso a tabela de suítes do README
**não** precisou de edição nesta fase.

### 1.2 O que existe agora e não existia

| | |
|---|---|
| `infra/medir-caminhos-resposta.mjs#varrerMutacoes` | fabrica E mede 34 das 40 rotas `POST`/`PUT` em hospedado (33 em local, sem `DELETE /api/assinante`), mais 8 das 10 `DELETE` — cada exclusão restante nomeada e justificada no comentário da função |
| `tests/vazamento-caminho.test.mjs` | os dois `>= 21` viraram `>= 34` (hospedado) e `>= 33` (local) |
| `docs/decisoes.md` | **ADR-0052** (os cinco achados da Fase J) |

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

⚠️ **NENHUM dos sete conjuntos mudou de tamanho na Fase J**, pelo sétimo
documento seguido para os cinco de rota e pelo quarto para os dois de erro.

```bash
node -e "import('./src/http/api.mjs').then(m=>console.log('ROTAS:',m.ROTAS.length))"
# ROTAS: 91    (inalterado — a Fase J não acrescentou rota nenhuma, só cobriu mais das que já existiam)

node infra/medir-caminhos-resposta.mjs
# === modo hospedado ===
#   GET sem parâmetro (VARRIDAS): 34
#   GET com :parâmetro (VARRIDAS com id fabricado): 7
#   não-GET com mutação sintética (VARRIDAS, 44 chamadas): 34
#   não-GET restantes (NÃO varridas, ver varrerMutacoes): 16
# rotas que devolvem o CAMINHO ABSOLUTO do volume: 0
# === modo local ===
#   GET sem parâmetro (VARRIDAS): 34
#   GET com :parâmetro (VARRIDAS com id fabricado): 7
#   não-GET com mutação sintética (VARRIDAS, 43 chamadas): 33
#   não-GET restantes (NÃO varridas, ver varrerMutacoes): 17
# rotas que devolvem o CAMINHO ABSOLUTO do volume: 3
#   - /api/estado
#   - /api/importar/arquivos
#   - /api/assistente

node infra/medir-frota.mjs 50 | tail -6   # inalterado desde a Fase G — não remedido nesta fase (§4.2 item 4)

grep -rn "cron" src/ | wc -l    # 19  (18 são sincronização/assíncrono — armadilha 38, reconfirmada)
grep -rnw "cron" src/ | wc -l   # 1
```

### 1.3 ⛔ O que a Fase J mediu, e que contradiz o esperado

**A lista de exclusões que a Fase I escreveu tinha um buraco sem nome.** O
comentário de `varrerMutacoes` dava um motivo para cada CATEGORIA de rota
fora da varredura — serviço externo, sessão, bytes de arquivo, mantença
interna, "é uma das 10 `DELETE`" — mas cinco rotas não cabiam em nenhuma
delas: `POST /api/parcelamentos`, `PUT /api/contas/:id`, `PUT
/api/transacoes/:id`, `PUT /api/parcelamentos/:id`, `PUT
/api/assinaturas/:id`. Medido comparando os 21 rótulos escritos à mão em
`chamar()` contra as 40 rotas `POST`/`PUT` uma a uma — não confiando que "cada
categoria tem um motivo" implicasse "toda rota fora tem uma categoria". Ver
`ADR-0052 §1` e a armadilha 45.

**O segundo defeito, cometido pela própria implementação desta fase e achado
antes de commitar.** A primeira versão rotulava as chamadas de criação novas
(`POST /api/contas`, `/transacoes`, `/assinaturas`, `/categorias`, todas já
cobertas sob outro rótulo) como `'... (descartável)'` — um rótulo DIFERENTE
do já usado para a mesma rota. Como a contagem de rotas distintas é
`new Set(r.mutacoes.visitadas).size` sobre o RÓTULO, não sobre método+caminho,
isso inflou "34" para "38": 4 entradas extras no `Set`, cada uma a MESMA rota
contada duas vezes sob nomes diferentes. **O teste não acusou isto** — ele só
afirma um piso (`>= 34`), e 38 passa em `>= 34` sem denunciar nada. Achado
rodando `node infra/medir-caminhos-resposta.mjs` e comparando o número contra
a lista de rótulos escrita à mão, ANTES de commitar. Ver `ADR-0052 §4` e a
armadilha 46.

**O resto reproduziu exatamente como a Fase I tinha deixado.** Todos os
números herdados do `PROMPT-SAAS-FASE-J.md §1.1` e §4.1 foram reconferidos
antes de qualquer edição, e nenhum divergiu.

### 1.4 As decisões já tomadas — não as reabra

Tudo que a `PROMPT-SAAS-FASE-J.md §1.4` (e as fases anteriores) listavam
continua valendo sem mudança. Acrescido pela Fase K:

| | |
|---|---|
| **uma lista de exclusões com motivo para cada categoria pode ainda estar incompleta** | o motivo dado para as outras 14 rotas não prova que a 15ª tem algum — a verificação é comparar a lista de rotas COBERTAS contra o inventário completo, rota a rota, não confiar na prosa do comentário (`ADR-0052 §1`) |
| **um rótulo novo para uma rota já contada infla o denominador sem cobrir nada a mais** | `new Set(visitadas).size` conta STRINGS, não rotas; duas chamadas à mesma rota HTTP com rótulos diferentes viram DUAS entradas no Set — reaproveite o rótulo original ao adicionar uma nova chamada a uma rota JÁ coberta (`ADR-0052 §4`) |
| **`DELETE /api/assinante` dentro da própria varredura de medição é seguro, com uma condição** | só como a ÚLTIMA linha da função, só em modo hospedado, e só porque `tests/exclusao.test.mjs` já provou o mecanismo (`fecharTenant` antes do `rmSync`) neste SO — não é uma decisão nova, é reaproveitar uma prova que já existia (`ADR-0052 §3`) |
| **descritores por assinante em Linux** | **não medido nesta fase, de novo** — Docker Desktop segue parado; decisão do ADR-0050 §4 reconfirmada pela quarta vez (`ADR-0052 §5`) |
| **vazamento sob condição de erro** | **ainda não sistemático** — mesmo estado do ADR-0051 §5: `POST /api/exportar` é o único caso coberto, por coincidência (`ADR-0052 §5`) |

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
   - `DELETE /api/assinante` — apaga o assinante da própria requisição. ⚠️ A
     Fase J passou a chamar ESTA rota dentro de `infra/medir-caminhos-resposta.mjs`,
     mas só sobre um assinante criado exclusivamente para a medição, dentro de
     um diretório temporário, como a ÚLTIMA chamada da função — não é uma
     brecha na regra, é o mesmo cuidado aplicado a uma medição, não a produção;
   - `npm run assinante:excluir <tenant> --aplicar --confirmar="…"` — apaga **um
     assinante nomeado, ignorando a retenção de propósito**. Seco por default;
     a saída 2 significa "havia trabalho e eu não o fiz". **Mesmo aviso do `--`**
     que o item acima — é o mesmo mecanismo, medido no mesmo comando. ⚠️ **Não
     confunda com as 10 rotas `DELETE` de registro comuns** (`/api/contas/:id`,
     `/api/transacoes/:id`, etc.): essas apagam UM registro dentro do banco de
     UM assinante, sob a mesma retenção e auditoria de qualquer outra escrita;
     não são uma quinta operação desta lista.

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
    injeta o duplo na pilha HTTP inteira. Vale também para QUALQUER ferramenta
    de medição/varredura nova: `varrerMutacoes` fica de fora das rotas que
    tocam Stripe justamente porque roda fora do arreio que injeta o duplo.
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
9. **Quando escrever "nenhum outro X faz Y", rode o `grep` antes de escrever
   a frase — não depois** (armadilha 40).
10. **Quando um PROMPT (não só um commit) afirmar uma contagem em prosa,
    trate como qualquer outra alegação de ausência: exige o comando ao lado
    antes de virar premissa de trabalho** (armadilha 44).
11. 🆕 **Uma lista de exclusões com motivo para cada categoria ainda pode
    estar incompleta.** Depois de escrever ou herdar uma lista assim, compare
    o INVENTÁRIO COMPLETO contra o que está de fato coberto, item a item — não
    confie que "toda categoria tem motivo" implique "toda rota tem categoria"
    (armadilha 45).
12. 🆕 **Ao adicionar uma chamada nova que reaproveita uma rota já contada por
    outra chamada, reuse o MESMO rótulo.** Um rótulo novo para uma rota velha
    infla um denominador baseado em `Set` de string sem cobrir nada a mais, e
    um teste que só afirma PISO (`>=`) não acusa a inflação (armadilha 46).

### 3.1 Armadilhas medidas — 1 a 5 da Fase A, 6 a 12 da B, 13 a 18 da C, 19 a 25 da D, 26 a 29 da E, 30 a 33 da F, 34 a 38 da G, 39 a 42 da H, 43 a 44 da I, **45 a 46 da J**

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
39. **Uma hipótese sobre o que o `npm run` engole pode estar certa na
    METADE ERRADA.** Meça as DUAS metades de um risco composto (posicional ×
    flag) em vez de generalizar de uma para a outra.
40. **Explicar uma armadilha em prosa não imuniza contra cometê-la na frase
    seguinte.** Toda alegação do tipo "nenhum outro X faz Y" é a armadilha 5
    em nova roupa — rode o `grep` ANTES de escrever a frase.
41. **A ferramenta de busca por conteúdo desta sessão pode renderizar `/`
    como `\` em certas saídas, e o arquivo real está correto.** Nunca edite
    com base só na saída de uma busca por conteúdo que pareça sintaticamente
    estranha — confirme com leitura direta do arquivo antes de agir.
42. **`execFileSync('npm.cmd', args)` sem `shell` falha com `EINVAL` no
    Windows.** Use `cmd.exe /c <linha completa>`, nunca `execFileSync('npm.cmd',
    [...])` direto.
43. **Fabricar-e-medir em dois passos separados quebra quando o segundo
    passo REPETE o efeito do primeiro.** Para rota que CRIA ou MUTA estado, a
    fixture e a medição são a MESMA chamada — não fabrique e depois "revisite"
    presumindo idempotência sem verificar.
44. **Uma contagem em prosa dentro do PRÓPRIO documento que define o escopo da
    fase pode estar errada, e o efeito é maior que uma alegação dentro de um
    commit.** O documento que ESTABELECE o trabalho não é fonte mais confiável
    que um commit só porque chegou primeiro — meça ANTES de implementar contra
    ela.

45. 🆕 **Uma lista de exclusões com motivo nomeado para cada CATEGORIA ainda
    pode deixar rotas de fora sem categoria nenhuma.** O comentário de
    `varrerMutacoes` escrito na Fase I listava quatro razões (serviço externo,
    sessão, bytes de arquivo, mantença interna) mais "é uma das 10 `DELETE`" —
    e parecia completo porque toda rota FORA parecia caber numa delas. Não
    cabia: `POST /api/parcelamentos` e as 4 `PUT` de registro comum
    (`contas/:id`, `transacoes/:id`, `parcelamentos/:id`, `assinaturas/:id`)
    simplesmente não tinham entrado, e nenhuma das quatro razões as explicava.
    *Revelado por:* comparar os 21 rótulos usados em `chamar()`, um a um,
    contra a lista completa das 40 rotas `POST`/`PUT` obtida por `grep` — não
    por confiar que a prosa do comentário already cobria tudo. **Uma lista de
    exclusões com razão para cada item existente não é prova de que todo item
    ausente tem uma razão — a verificação é o inventário completo comparado
    contra a cobertura real, item a item, não a legibilidade da prosa.**

46. 🆕 **Um rótulo novo para uma chamada que reaproveita uma rota JÁ contada
    infla o denominador sem cobrir rota nenhuma a mais — e o teste que só
    afirma um PISO não acusa.** A primeira versão desta extensão rotulou as
    chamadas de criação de entidades descartáveis como `'POST /api/contas
    (descartável)'` etc. — string DIFERENTE de `'POST /api/contas (mutação)'`,
    já usada para a MESMA rota HTTP mais acima na função. Como a contagem de
    "rotas distintas" é `new Set(visitadas).size` sobre o RÓTULO (uma decisão
    original da Fase I, não desta), cada rótulo novo virou uma entrada extra
    no Set, mesmo apontando para o mesmo método+caminho — a varredura reportou
    38 quando só 34 rotas de fato distintas estavam cobertas. *Revelado por:*
    rodar `node infra/medir-caminhos-resposta.mjs` e comparar o número contra
    a lista de rótulos escrita à mão, ANTES de commitar — não pelo teste, que
    só afirma `>= 34` e não reprovaria com 38. **Ao adicionar uma chamada nova
    que reaproveita uma rota já coberta por outra chamada na mesma função,
    reuse o MESMO rótulo — um rótulo descritivo novo para a mesma rota é uma
    inflação silenciosa do denominador, não uma rota nova coberta.**

---

## 4. O terreno da Fase K, medido

### 4.1 O que a Fase J entregou e você vai consumir

- `infra/medir-caminhos-resposta.mjs#varrerMutacoes` — fabrica e mede, numa
  única chamada por rota, 34 das 40 rotas `POST`/`PUT` em modo hospedado (33
  em local), mais 8 das 10 `DELETE`; cada exclusão restante (14 `POST`/`PUT`,
  2 `DELETE`) nomeada e justificada no comentário da função;
- `tests/vazamento-caminho.test.mjs` — `r.mutacoes.vazam` e
  `r.mutacoes.visitadas` afirmados nos dois modos, com o denominador
  explícito (`>= 34` hospedado, `>= 33` local);
- e tudo que já existia: `rede.somenteLoopback`, `fabricarFixturasParametricas`,
  `varrerParametricas`, `caminhoVisivel`, `statusDoErro`, `corpoDoErro`,
  `ERROS_DO_CLIENTE` (10), `ERROS_DO_OPERADOR` (5), `descreverExclusao`,
  `CONFIRMACAO_EXCLUSAO_OPERADOR`, `varrerRetencao`, `contarAssinantes`,
  `migrarTenants`, `restaurarTenant`, `excluirAssinante`, `CONFIRMACAO_EXCLUSAO`,
  `montarExportacao`, `criarResolvedor`, `fecharTenant`, `aplicarEvento`,
  `temAcesso`, `retencaoVencida`, `provisionarAssinante`, `verificarAssinatura`,
  `stripe.chamar`, `criarServidor({ buscarStripe })`.

### 4.2 ⛔ O que a Fase J NÃO fez, e você não pode presumir

**Não corrigido — o defeito ou lacuna é conhecido e tem comando:**

1. **14 das 40 rotas de mutação `POST`/`PUT` seguem fora da varredura de
   vazamento de caminho, mais 2 das 10 `DELETE`.**
   ```bash
   node infra/medir-caminhos-resposta.mjs | grep "não-GET restantes"
   # hospedado: não-GET restantes (NÃO varridas, ver varrerMutacoes): 16
   # local:     não-GET restantes (NÃO varridas, ver varrerMutacoes): 17
   ```
   (16 = 14 `POST`/`PUT` + 2 `DELETE`; local tem +1 porque `DELETE
   /api/assinante` não existe nesse modo.) A lista completa e o motivo de
   cada uma está no comentário de `varrerMutacoes`: 2 chamam serviço externo
   de verdade (`stripe/webhook`, `cobranca/portal`), 6 invalidam a própria
   sessão (`auth/login`, `/refresh`, `/logout`, `/senha`, `/revogar`,
   `/registrar`), 3 exigem bytes de arquivo reais (`importar/inspecionar`,
   `/previa`, `/confirmar`), 3 dependem de estado que a varredura não
   fabrica (`assinaturas/provisionar`, `entrada/confirmar/:id`,
   `entrada/descartar/:id`), e 2 `DELETE` dependem de um lote confirmado ou
   um termo aprendido (`importar/lotes/:id`, `entrada/aprendido/:termo`).

2. **O vazamento sob condição de erro segue sem varredura sistemática.**
   `tests/vazamento-erro.test.mjs` força um erro de disco real em `POST
   /api/exportar` — uma coincidência feliz, não um desenho deliberado.
   Nenhuma outra das agora 34+7+34 = 75 chamadas cobertas pela varredura de
   sucesso tem o lado "e se o disco falhar aqui" medido.

3. **Nada verifica que o pipeline real chama `migrar:frota`.**
   `tests/deploy.test.mjs` lê texto — não constrói imagem, não sobe container.

**Não buscado — ausência de achado aqui é ausência de busca:**

4. **Descritores por assinante em Linux.** Mesmo estado da Fase H, I e J:
   Docker Desktop parado (`docker ps` falha com "cannot connect to the
   Docker API at npipe:////./pipe/dockerDesktopLinuxEngine"), nenhum outro
   ambiente Linux disponível. O comando está pronto
   (`node infra/medir-frota.mjs 50` dentro de um container).
5. **Vazamento de caminho sob CONDIÇÃO**, além do único caso de `/api/exportar`
   — disco cheio, arquivo ausente, assinante em outro estado, em qualquer
   outra das 75 chamadas cobertas.
6. **Interrupção no meio da importação em massa**, não medida.
7. **Nenhum valor de dinheiro vindo do Stripe é lido pelo app**, e
   `paraCentavos` continua recusando `number`. Nada mudou, e nada foi
   buscado.
8. **Nenhuma OUTRA rota além de `/api/estado` foi auditada quanto a expor
   dado de infraestrutura** (versão, plataforma, host).
9. **As 14 rotas de mutação e 2 `DELETE` que ficam fora nunca tiveram o
   corpo de SUCESSO examinado manualmente** — só ficaram fora da varredura
   automática. Não se sabe se alguma delas, olhada individualmente, vaza;
   sabe-se apenas que a varredura sistemática não as visitou.

### 4.3 O que a Fase J fez e o documento anterior previa diferente

- a §5.1 do `PROMPT-SAAS-FASE-J.md` deixava a decisão P1/P2 em aberto; esta
  fase tratou como P1 e mediu que o real ganho era 13 rotas novas (34/33),
  não as "19 restantes" que o número da Fase I sugeria — 5 delas já
  deveriam ter entrado na Fase I e não tinham motivo para ficar fora
  (armadilha 45);
- a Fase J também cometeu, e corrigiu na MESMA sessão antes de commitar, um
  defeito de rotulagem que nenhuma fase anterior tinha cometido — não porque
  o padrão de rotular por string fosse novo (a Fase I já rotulava assim),
  mas porque a Fase J foi a primeira a ADICIONAR uma chamada nova para uma
  rota JÁ coberta, e o risco de colisão de contagem só existe nesse caso
  (armadilha 46);
- §5.2 (Linux) e §5.3/5.4 (vazamento sob erro sistemático, dinheiro do
  Stripe) permanecem idênticos à previsão: sem ambiente, sem progresso.

---

## 5. FASE K — o que sobrou

### 5.1 As 14 rotas de mutação e 2 `DELETE` restantes, na varredura de vazamento `[P2]`

§4.2 item 1. O que falta agora é genuinamente mais difícil que o que a Fase K
[sic — Fase J] cobriu: 2 rotas exigem Stripe de verdade (ou pelo menos
`ctx.assinante.stripe_customer_id` fabricado, o que a Fase J avaliou e
recusou por armadilha 19), 6 invalidam sessão (exigiriam uma SEGUNDA sessão
paralela, só para essas seis, isolada do token que o resto da varredura
usa), 3 exigem bytes de arquivo reais, 3 exigem estado que ninguém fabrica
ainda (assinatura vencida, entrada pendente), e 2 `DELETE` dependem de
rotas que já estão fora. Rebaixado a `[P2]` porque o ganho marginal por
rota é menor e o custo de fixture é maior que o que a Fase J cobriu.

⚠️ **Se for tentado: meça antes de generalizar**, e trate a lista de motivos
do comentário de `varrerMutacoes` como HIPÓTESE a reconferir, não como fato
— a Fase J mostrou que uma lista assim pode ter buraco sem nome (armadilha
45).

### 5.2 O número de descritores em Linux, se houver ambiente `[P2]`

§4.2 item 4. Quarta fase seguida sem ambiente Linux disponível. Se a sessão
tiver acesso a um container (Docker rodando, ou outro meio), rode
`node infra/medir-frota.mjs 50` lá dentro e compare com o `ulimit -n` do
container. Se **não** tiver, documente de novo como não verificado — não
gaste o orçamento da fase tentando contornar a ausência de ambiente.

### 5.3 Vazamento de caminho sob condição de erro, sistemático `[P2]`

§4.2 item 2 e item 5. O que existe hoje é UM caso (`/api/exportar`), por
coincidência. Uma versão sistemática forçaria um erro de `fs` real em cada
uma das rotas que `varrer()` já visita no caminho feliz (as 75: 34 GET + 7
paramétricas + 34 de mutação) e conferiria o corpo de erro contra o mesmo
`raiz` que a varredura de sucesso já usa. É trabalho de infraestrutura de
teste, não de correção — a expectativa razoável é achar zero, mas isso não
foi medido para 74 das 75 chamadas.

### 5.4 Dinheiro vindo do Stripe `[P2]`

Ainda sem leitor. Se aparecer, unidade menor inteira casa com centavos,
moeda **explícita**, e `paraCentavos` continua recusando `number`.

---

## 6. FASE L — o que fica para depois

1. **Interrupção no meio da importação em massa**, não medida.
2. **Múltiplas réplicas.** Todo o desenho pressupõe **um** processo por volume.
3. **Papéis e escopos dentro de um assinante.** Hoje é um usuário por banco
   (`ADR-0043 §4`).
4. **Um alarme para "o cron nunca foi configurado".** Hoje nada avisa
   (`ADR-0047 §1`).
5. **Um portão que construa a imagem e suba o container** (§4.2 item 3).
6. **Auditoria de OUTRA rota expondo dado de infraestrutura** além de
   `/api/estado` (§4.2 item 8).
7. **As 14 rotas de mutação e 2 `DELETE` restantes examinadas
   individualmente**, mesmo sem entrar na varredura automática (§4.2 item 9).

---

## 7. FASE K — verificação executável

Não declare nada pronto por inspeção. Execute e **cole**.

```bash
npm test    # 716 hoje; 715 passam; a 1 falha é a ambiental da §1.1
```

**Não use lista curada de portões.** `npm test` é `node --test`, que descobre os
**47** arquivos de `tests/` sozinho — é a enumeração, e é ela que vale.

Os da Fase J, que têm de continuar verdes — **todos vistos reprovando em
18/08/2026, com a contagem ao lado**:

- [ ] `varrerMutacoes` sabotada (`return` antecipado antes das rotas novas)
      → `vazamento-caminho.test.mjs` cai em **2** (as duas asserções de
      mutação, hospedado e local), com "varreu só 22 rotas de mutação
      distintas" (o `return` fica DEPOIS do desfazimento de pagamento de
      fatura, e ANTES do bloco de entidades descartáveis)

Os da Fase I, H, e anteriores, reconferidos e ainda válidos — ver
`PROMPT-SAAS-FASE-J.md §7` para a lista completa com contagem; nenhum item
dela mudou nesta fase.

---

## 8. Definition of Done

### 8.1 Do trabalho

1. `npm test` verde, **exceto** a falha ambiental da §1.1, explicada.
2. `dependencies` e `devDependencies` seguem `{}`.
3. Todo portão novo **visto reprovando** antes de valer — **depois de commitar**
   (armadilha 32) e **conferindo que a sabotagem aplicou** (armadilha 37).
4. Todo número deste documento reconfirmado, ou corrigido com o comando ao
   lado. ⚠️ **Inclusive os que já vêm com comando** (armadilha 38), **as
   afirmações "nenhum outro X faz Y"** (armadilha 40), **qualquer contagem
   em prosa dentro do PRÓPRIO documento** (armadilha 44), **e qualquer lista
   de exclusões com motivo por categoria** (armadilha 45) — meça-a ANTES de
   implementar contra ela, não depois.
5. ADRs escritos **quando o código existir**: **0053** em diante. **0052** já
   está em `docs/decisoes.md` (52 ADRs no total).
6. Nenhum segredo versionado, e nenhuma PII em log **nem em saída de comando**.
7. As **11 regras** do README seguem 11.
8. **Suíte nova entra na tabela do README no MESMO commit.** (A Fase J não
   criou suíte nova — só editou uma existente — e por isso não tocou o
   README; se a Fase K criar um arquivo `tests/*.test.mjs` novo, a tabela
   precisa mudar no mesmo commit.)
9. **Mensagem de commit multi-linha por `-F <arquivo>`**, e conferida com
   `git log --oneline`.
10. **Antes de editar com base numa busca por conteúdo que pareça
    sintaticamente estranha** (barras invertidas onde não deveriam estar,
    comentário sem `//`), **confirme lendo o arquivo diretamente** — pode ser
    a ferramenta renderizando errado, não o código (armadilha 41).
11. **Para rota que CRIA ou MUTA estado, a fixture e a medição são a MESMA
    chamada** — não fabrique e depois "revisite" presumindo idempotência sem
    verificar (armadilha 43).
12. 🆕 **Ao adicionar uma chamada nova a uma rota já coberta por outra
    chamada, reuse o rótulo original** — um rótulo descritivo novo para a
    MESMA rota infla o denominador sem cobrir nada a mais, e um teste que só
    afirma piso (`>=`) não acusa (armadilha 46).
13. 🆕 **Ao herdar ou escrever uma lista de exclusões com motivo por
    categoria, compare o inventário COMPLETO contra a cobertura real, item a
    item** — a prosa parecer completa não é prova de que é (armadilha 45).

### 8.2 O que reportar ao fim

- comando executado, na íntegra, e saída **medida** — não parafraseada;
- toda falha explicada;
- **o que NÃO foi verificado, nomeado**, e separado do que não foi corrigido —
  a §4.2 deste documento é o modelo;
- backlog do que sobrou, priorizado;
- **armadilhas novas**, numeradas a partir da **47**, no formato da §3.1.

### 8.3 Promoção para LIVE — passo humano, fora deste prompt

Não execute. O checklist é o mesmo do `PROMPT-SAAS-FASE-H.md §8.3`, sem
alteração — nenhuma decisão da Fase J ou K mudou o caminho para produção.

---

## 9. O que NÃO fazer

- Não instale nada, nem o SDK do Stripe.
- Não apague `node_modules`.
- Não escreva na conta Stripe **live** — nem Payment Link.
- Não afrouxe `SEM_ORIGEM`, `PLATAFORMA`, `SEM_ASSINATURA` nem `RETENCAO`.
  **As Fases E a J acrescentaram uma rota destrutiva, cinco suítes, quatro
  módulos de medição e duas extensões de varredura sem tocar em nenhum dos
  cinco conjuntos** — é o precedente.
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
  `http/`, `core/`, `dominio/`, `importadores/`.**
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
- **Não escreva `rede.endereco` como o literal `'0.0.0.0'` em `api.mjs`.**
  O endereço aberto continua exclusivo de `app.mjs` — descreva, não cite.
- **Não presuma que "posicional" e "flag" se comportam igual sob `npm run`
  sem `--`.** Meça os dois separadamente (armadilha 39).
- **Não escreva "nenhum outro comando faz X" sem o `grep` rodado antes.**
  A armadilha 40 é a 5 cometida dentro do texto que a explica.
- **Não trate uma contagem escrita num PROMPT como fato só porque está
  num documento de planejamento.** Meça-a antes de implementar contra ela
  (armadilha 44).
- **Não fabrique-e-revisite uma rota de CRIAÇÃO como se fosse idempotente
  sem verificar.** Para `POST`/`PUT` que muda estado, a fixture e a medição
  são a mesma chamada (armadilha 43).
- 🆕 **Não confie que uma lista de exclusões com motivo por categoria está
  completa só porque toda categoria tem um motivo escrito.** Compare o
  inventário completo contra a cobertura real, item a item (armadilha 45).
- 🆕 **Não rotule uma chamada nova com um nome descritivo diferente quando
  ela reaproveita uma rota já contada por outro rótulo.** Reuse o rótulo
  original — um `Set` de string não sabe que dois rótulos apontam para o
  mesmo método+caminho (armadilha 46).
- **Não chame `DELETE /api/assinante` (nem qualquer operação irreversível da
  regra 7) dentro de uma ferramenta de medição sem que seja a ÚLTIMA chamada,
  sobre uma entidade criada só para aquela medição, e sem que o mecanismo já
  esteja provado por outro teste no mesmo SO.**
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

**Antes de encerrar, escreva `PROMPT-SAAS-FASE-L.md` na raiz do repositório**,
seguindo a estrutura deste documento. Isto não é opcional e não é enfeite: é o
que permite a próxima sessão começar sem redescobrir o terreno.

Ele tem de:

1. **abrir com o estado medido**, não com o pretendido: saída de `npm test`,
   `git log --oneline -18` ou mais, e o que mudou desde este documento;
2. **carregar as regras invioláveis** (§2), o método (§3) e o "o que não fazer"
   (§9) **na íntegra**;
3. **atualizar a lista de armadilhas** da §3.1, numerando as novas a partir da
   **47**, cada uma com o que a revelou;
4. **trazer os números NOVOS com o comando ao lado**, e **rerodar os
   herdados** — inclusive as afirmações "nenhum outro X faz Y" (armadilha 40),
   **qualquer contagem em prosa que o PRÓPRIO documento anterior tenha
   introduzido** (armadilha 44), **e qualquer lista de exclusões com motivo
   por categoria** (armadilha 45);
5. **nomear o que ficou por fazer**, com prioridade, e **o que não foi
   verificado** — em DUAS listas separadas, com título;
6. **repetir esta §10**, apontando para o documento seguinte
   (`PROMPT-SAAS-FASE-M.md`, e assim por diante).

⚠️ **Escreva o prompt seguinte contra o que você MEDIU, não contra o que este
documento previu.** A §1.3 deste tem DOIS itens — o buraco sem nome na lista
de exclusões da Fase I, e o defeito de rotulagem cometido pela própria
implementação desta fase — e os dois só foram achados porque a comparação
(rota a rota contra o inventário; número reportado contra a lista de
rótulos escrita à mão) rodou ANTES de considerar o trabalho pronto.
