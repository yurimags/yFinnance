# PROMPT — yFinnance SaaS, Fase J: 21 rotas cobertas, 19 nomeadas fora, três `[P2]` intactos

> Execute este documento inteiro, na ordem. Ele é auto-contido: não presuma nada
> que não esteja aqui ou no repositório. **Todo número que ele afirma foi medido
> em 18/08/2026, com o comando ao lado — refaça-os antes de confiar.**
>
> Continuação de `PROMPT-SAAS-FASE-I.md`, cuja Fase I foi executada. O que
> mudou está na §1, e a §1.3 traz o achado mais caro desta fase: **a
> contagem "47 não destrutivas, 3 destrutivas" com que o documento anterior
> chegou nunca tinha sido medida, e era falsa** — o real é 40 `POST`/`PUT` e
> 10 `DELETE`. É a MESMA classe de defeito que a Fase H já tinha cometido
> (armadilha 40) e corrigido no mesmo dia — só que desta vez o número errado
> não veio de uma frase solta no meio de um commit, veio do PRÓPRIO
> documento que abre a fase.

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
paramétricas (ADR-0050), e agora **estende a mesma varredura a 21 rotas de
mutação, corrige uma contagem que o próprio prompt da fase anterior tinha
inventado sem medir, e prova que os dois posicionais de `restaurar:tenant`
atravessam o `npm run` juntos, sem `--`** (ADR-0051).

**Branch:** `master` (a `saas/stripe-assinaturas` já foi incorporada; não há
divergência de `master..HEAD`).

```bash
git log --oneline -16
```

```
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
f617e75 fix(http): o caminho absoluto do volume para de sair em resposta de SUCESSO (G.1)
```

---

## 1. O que a Fase I mediu, e o que ela mudou

### 1.1 Baseline atual

```bash
npm test
# ℹ tests 716 · ℹ pass 715 · ℹ fail 1 · ℹ duration_ms ~10-12s
```

Eram 715/714. A **única** falha continua sendo ambiental:
`tests/local.test.mjs`, o portão que exige ausência de `node_modules`.

⚠️ **O `rm -rf` de `node_modules` segue fora de cogitação nesta sessão.** Não
insista. Reporte a falha e siga — ela não é sua.

```bash
node -e "const p=require('./package.json');console.log(p.dependencies,p.devDependencies)"
# {} {}
```

`dependencies` e `devDependencies` vazios continuam sendo Definition of Done.

```bash
ls tests/*.test.mjs | wc -l          # 47 (inalterado — nenhum arquivo NOVO, só dois editados)
ls src/migrations | wc -l            # 13 (inalterado)
ls src/migrations-assinantes | wc -l # 2  (inalterado)
ls src/ferramentas/*.mjs | wc -l     # 7  (inalterado)
ls infra/*.mjs | wc -l               # 4  (inalterado)
grep -c "^## ADR-" docs/decisoes.md  # 51 (eram 50)
```

⚠️ **A Fase I também não criou migration nenhuma** — a quinta fase seguida
sem criar. Nenhuma das decisões desta fase precisava de schema.

⚠️ **A Fase I não criou arquivo de teste novo.** `tests/vazamento-caminho.test.mjs`
e `tests/npm-run.test.mjs` ganharam asserções e um teste a mais cada, mas a
contagem de arquivos (47) não mudou — por isso a tabela de suítes do README
**não** precisou de edição nesta fase (o portão de bijeção continua verde
sem alteração no README).

### 1.2 O que existe agora e não existia

| | |
|---|---|
| `infra/medir-caminhos-resposta.mjs#varrerMutacoes` | fabrica E mede, numa única chamada por rota, 21 das 40 rotas `POST`/`PUT` — cada exclusão nomeada e justificada no comentário da função |
| `tests/vazamento-caminho.test.mjs` | ganhou as asserções `r.mutacoes.vazam` / `r.mutacoes.visitadas` nos dois modos, afirmando o denominador (`>= 21`) |
| `tests/npm-run.test.mjs` | ganhou o caso `restaurar:tenant <tenant> <arquivo>` sem `--`: os dois posicionais chegam juntos |
| `docs/decisoes.md` | **ADR-0051** (as cinco decisões/achados da Fase I) |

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

⚠️ **NENHUM dos sete conjuntos mudou de tamanho na Fase I**, pelo sexto
documento seguido para os cinco de rota e pelo terceiro para os dois de
erro. A varredura de mutação lê `ERROS_DO_CLIENTE`/`ERROS_DO_OPERADOR`
indiretamente (via `corpoDoErro`, sob o capô de cada resposta), mas não
precisou classificar erro NENHUM — nenhuma das 21 chamadas produziu erro
inesperado depois que o defeito da §1.3 abaixo foi corrigido.

```bash
node -e "import('./src/http/api.mjs').then(m=>console.log('ROTAS:',m.ROTAS.length))"
# ROTAS: 91    (inalterado — a Fase I não acrescentou rota nenhuma)

node infra/medir-caminhos-resposta.mjs
# === modo hospedado ===
#   GET sem parâmetro (VARRIDAS): 34
#   GET com :parâmetro (VARRIDAS com id fabricado): 7
#   não-GET com mutação sintética (VARRIDAS, 26 chamadas): 21
#   não-GET restantes (NÃO varridas, ver varrerMutacoes): 29
# rotas que devolvem o CAMINHO ABSOLUTO do volume: 0
# === modo local ===
# rotas que devolvem o CAMINHO ABSOLUTO do volume: 3
#   - /api/estado
#   - /api/importar/arquivos
#   - /api/assistente

node infra/medir-frota.mjs 50 | tail -6
# descritores antes → depois         227 → 477  (+250)
# por assinante aberto (descritor)   5.00     ← ainda é o número de WINDOWS
# por assinante aberto               838 KB de RSS

grep -rn "cron" src/ | wc -l    # 19  (18 são sincronização/assíncrono — armadilha 38, reconfirmada)
grep -rnw "cron" src/ | wc -l   # 1
```

### 1.3 ⛔ O que a Fase I mediu, e que contradiz o esperado

**A contagem "47 não destrutivas, 3 destrutivas" nunca foi medida, e nunca
foi verdade.** O `PROMPT-SAAS-FASE-I.md §5.1` escreveu essa partição em
prosa, sem `grep` ao lado — a mesma armadilha 5/40 que a fase anterior já
tinha cometido e corrigido no mesmo dia, só que desta vez o número errado
não nasceu numa frase de commit: nasceu no PRÓPRIO documento que abre a
fase, herdado sem checagem. Medido antes de tocar em qualquer código:

```bash
grep -oE "^rota\('[A-Z]+'" src/http/api.mjs | sort | uniq -c
#     10 rota('DELETE'
#     41 rota('GET'
#     33 rota('POST'
#      7 rota('PUT'
```

**33 + 7 = 40 `POST`/`PUT`, 10 `DELETE`.** Não 47 e 3. As 10 `DELETE`
incluem seis exclusões de registro comuns (`contas`, `categorias`,
`transacoes`, `parcelamentos`, `assinaturas`, `orcamentos`, todas por
`:id`) que ninguém tinha contado antes de escrever "3" no documento
anterior — o texto original citava dois exemplos (`DELETE /api/assinante`,
`DELETE /api/contas/:id`) e generalizava "e similares" para um número que
nunca foi contado. Ver `ADR-0051 §1`.

**O segundo defeito, achado ao implementar — não ao medir números, mas ao
rodar código.** A primeira versão de `varrerMutacoes` fabricava a fixture
com um `POST` e depois REENVIAVA o mesmo `POST` para "escanear" a resposta
— o padrão que já funciona para as rotas `GET .../:id` da Fase H (criar uma
vez, visitar depois), mas que quebra para rotas de CRIAÇÃO: a segunda `POST
/api/categorias` colidiu com a restrição de nome único da primeira (`409 já
existe "Categoria da varredura" sob o mesmo pai`). Revelado rodando o script
diretamente (`node infra/medir-caminhos-resposta.mjs`) antes de escrever
qualquer teste — exatamente o método pedindo reprodução antes de correção,
aplicado ao próprio código de medição, não só ao código do produto. Ver
`ADR-0051 §3`.

**O resto reproduziu exatamente como a Fase H tinha deixado.** Todos os
números herdados do `PROMPT-SAAS-FASE-I.md §1.1` e §4.1 foram reconferidos
antes de qualquer edição, e nenhum divergiu — a única discrepância da fase
inteira foi a contagem 47/3, e ela estava no PRÓPRIO documento sendo
executado, não numa alegação solta dentro de um commit anterior.

### 1.4 As decisões já tomadas — não as reabra

Tudo que a `PROMPT-SAAS-FASE-I.md §1.4` (e as fases anteriores) listavam
continua valendo sem mudança. Acrescido pela Fase I:

| | |
|---|---|
| **fabricação e medição de rota de CRIAÇÃO são a MESMA chamada** | uma rota `POST`/`PUT` de mutação não pode ser fabricada e depois "revisitada" como as `GET .../:id` — a segunda chamada pode colidir com o efeito da primeira (nome único, estado já mudado). `varrerMutacoes` chama uma vez, mede aquela resposta (`ADR-0051 §3`) |
| **cobertura da varredura de mutação** | 21 das 40 rotas `POST`/`PUT` (26 chamadas — três rotas se repetem para fabricar estado dependente: `POST /api/contas`, `/api/transacoes`, `/api/reconciliacoes`); as 19 restantes e as 10 `DELETE` ficam fora, cada uma com motivo nomeado em `varrerMutacoes` (`ADR-0051 §2`) |
| **nunca chamar Stripe nem invalidar a sessão da varredura** | `stripe/webhook`, `cobranca/portal` e as cinco rotas `auth/*` que trocam ou derrubam token ficam fora da varredura de mutação por esses dois motivos, não por serem "menos importantes" (`ADR-0051 §2`) |
| **dois posicionais atravessam `npm run` juntos, sem `--`** | medido para `restaurar:tenant <tenant> <arquivo>`; a Fase H só tinha medido UM posicional (`ADR-0051 §4`) |
| **descritores por assinante em Linux** | **não medido nesta fase, de novo** — Docker Desktop segue parado; decisão do ADR-0050 §4 reconfirmada, não revertida (`ADR-0051 §5`) |
| **vazamento sob condição de erro** | **ainda não sistemático** — `POST /api/exportar` já tem os dois lados (feliz e quebrado) cobertos por coincidência, não por desenho; a interseção que a Fase I pediu (§5.4) segue aberta (`ADR-0051 §5`) |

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
     que o item acima — é o mesmo mecanismo, medido no mesmo comando. ⚠️ **Não
     confunda com as 10 rotas `DELETE` de registro comuns** (`/api/contas/:id`,
     `/api/transacoes/:id`, etc. — medidas na Fase I, `ADR-0051 §1`): essas
     apagam UM registro dentro do banco de UM assinante, sob a mesma retenção
     e auditoria de qualquer outra escrita; não são uma quinta operação desta
     lista.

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
10. 🆕 **Quando um PROMPT (não só um commit) afirmar uma contagem em prosa,
    trate como qualquer outra alegação de ausência: exige o comando ao lado
    antes de virar premissa de trabalho.** A Fase I cometeu isso na maior
    escala até agora — a contagem errada não estava numa frase de commit,
    estava na abertura do documento que definia o escopo da fase inteira
    (§1.3, armadilha 44).

### 3.1 Armadilhas medidas — 1 a 5 da Fase A, 6 a 12 da B, 13 a 18 da C, 19 a 25 da D, 26 a 29 da E, 30 a 33 da F, 34 a 38 da G, 39 a 42 da H, **43 a 44 da I**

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

43. 🆕 **Fabricar-e-medir em dois passos separados quebra quando o segundo
    passo REPETE o efeito do primeiro.** O padrão que funciona para rota
    `GET .../:id` (criar uma vez com `POST`, visitar depois com `GET` — o
    `GET` é idempotente, repetível à vontade) não funciona para a própria
    rota de CRIAÇÃO: a primeira versão de `varrerMutacoes` fabricava a
    fixture com um `POST /api/categorias` e depois REENVIAVA o mesmo `POST`
    para "medir a resposta", colidindo com a restrição de nome único da
    primeira chamada (`409`). *Revelado por:* rodar
    `node infra/medir-caminhos-resposta.mjs` diretamente, ANTES de escrever
    qualquer teste, e ver o log de HTTP mostrar dois `POST /api/categorias`
    em sequência — o segundo com status inesperado. **Para uma rota que
    CRIA ou MUTA estado, a chamada que fabrica a fixture e a chamada que se
    mede são a MESMA — não fabrique e depois "revisite" como se fosse
    idempotente sem verificar que é.**

44. 🆕 **Uma contagem em prosa dentro do PRÓPRIO documento que define o
    escopo da fase pode estar errada, e o efeito é maior que uma alegação
    dentro de um commit.** O `PROMPT-SAAS-FASE-I.md §5.1` escreveu "as 47
    não destrutivas... 3 são destrutivas" sem `grep` ao lado; o real, medido
    antes de tocar em qualquer código, era 40 `POST`/`PUT` e 10 `DELETE`.
    Diferente da armadilha 40 (que nasceu numa frase de commit e foi
    corrigida na mesma sessão), esta nasceu no texto que ESTABELECE o
    trabalho da fase — se não tivesse sido medida antes de implementar, a
    varredura teria sido dimensionada para excluir só "3" rotas quando na
    verdade há 10 `DELETE` fora de escopo, e a lista de exclusões documentada
    estaria sistematicamente incompleta. *Revelado por:* rodar
    `grep -oE "^rota\('[A-Z]+'" src/http/api.mjs | sort | uniq -c` como
    PRIMEIRO passo da fase, antes de escrever qualquer linha de
    `varrerMutacoes`, seguindo a própria instrução da armadilha 5 aplicada
    ao texto do prompt, não só ao código. **Uma contagem escrita num
    documento de planejamento — mesmo um que EXPLICA por que contagens sem
    medir são perigosas — ainda precisa do comando ao lado antes de virar
    premissa de implementação. O documento que define o escopo não é uma
    fonte mais confiável que um commit só porque chegou primeiro.**

---

## 4. O terreno da Fase J, medido

### 4.1 O que a Fase I entregou e você vai consumir

- `infra/medir-caminhos-resposta.mjs#varrerMutacoes` — fabrica e mede, numa
  única chamada por rota, 21 das 40 rotas `POST`/`PUT`; cada exclusão (as
  outras 19, mais as 10 `DELETE`) nomeada e justificada no comentário da
  função;
- `tests/vazamento-caminho.test.mjs` — `r.mutacoes.vazam` e
  `r.mutacoes.visitadas` afirmados nos dois modos, com o denominador
  (`>= 21`) explícito;
- `tests/npm-run.test.mjs` — o caso de `restaurar:tenant` com dois
  posicionais, sem `--`;
- e tudo que já existia: `rede.somenteLoopback`, `fabricarFixturasParametricas`,
  `varrerParametricas`, `caminhoVisivel`, `statusDoErro`, `corpoDoErro`,
  `ERROS_DO_CLIENTE` (10), `ERROS_DO_OPERADOR` (5), `descreverExclusao`,
  `CONFIRMACAO_EXCLUSAO_OPERADOR`, `varrerRetencao`, `contarAssinantes`,
  `migrarTenants`, `restaurarTenant`, `excluirAssinante`, `montarExportacao`,
  `criarResolvedor`, `fecharTenant`, `aplicarEvento`, `temAcesso`,
  `retencaoVencida`, `provisionarAssinante`, `verificarAssinatura`,
  `stripe.chamar`, `criarServidor({ buscarStripe })`.

### 4.2 ⛔ O que a Fase I NÃO fez, e você não pode presumir

**Não corrigido — o defeito ou lacuna é conhecido e tem comando:**

1. **19 das 40 rotas de mutação `POST`/`PUT` seguem fora da varredura de
   vazamento de caminho, mais as 10 `DELETE`.**
   ```bash
   node infra/medir-caminhos-resposta.mjs | grep "não-GET restantes"
   # não-GET restantes (NÃO varridas, ver varrerMutacoes): 29
   ```
   A lista completa das 19 `POST`/`PUT` excluídas e o motivo de cada uma
   está no comentário de `varrerMutacoes`; as 10 `DELETE` estão fora por
   decisão de escopo (`ADR-0051 §1`), não por terem sido esquecidas.

2. **O vazamento sob condição de erro segue sem varredura sistemática.**
   `tests/vazamento-erro.test.mjs` força um erro de disco real em `POST
   /api/exportar` — uma coincidência feliz com a varredura de sucesso da
   Fase I, não um desenho deliberado. Nenhuma outra das 34+7+21 = 62 rotas
   cobertas pela varredura de sucesso tem o lado "e se o disco falhar aqui"
   medido.

3. **Nada verifica que o pipeline real chama `migrar:frota`.**
   `tests/deploy.test.mjs` lê texto — não constrói imagem, não sobe container.

**Não buscado — ausência de achado aqui é ausência de busca:**

4. **Descritores por assinante em Linux.** Mesmo estado da Fase H: Docker
   Desktop parado (`docker ps` falha com "cannot connect to the Docker API
   at npipe:////./pipe/dockerDesktopLinuxEngine"), nenhum outro ambiente
   Linux disponível. O comando está pronto
   (`node infra/medir-frota.mjs 50` dentro de um container).
5. **Vazamento de caminho sob CONDIÇÃO**, além do único caso de `/api/exportar`
   — disco cheio, arquivo ausente, assinante em outro estado, em qualquer
   outra das 62 rotas cobertas.
6. **Interrupção no meio da importação em massa**, não medida.
7. **Nenhum valor de dinheiro vindo do Stripe é lido pelo app**, e
   `paraCentavos` continua recusando `number`. Nada mudou, e nada foi
   buscado.
8. **Nenhuma OUTRA rota além de `/api/estado` foi auditada quanto a expor
   dado de infraestrutura** (versão, plataforma, host). O ADR-0050 §5
   decidiu manter o que `/api/estado` expõe — não decidiu que mais nada
   expõe nada.
9. **As 19 rotas de mutação excluídas nunca tiveram o corpo de SUCESSO
   examinado manualmente** — só ficaram fora da varredura automática. Não
   se sabe se alguma delas, olhada individualmente, vaza; sabe-se apenas que
   a varredura sistemática não as visitou.

### 4.3 O que a Fase I fez e o documento anterior previa diferente

- a §5.1 do `PROMPT-SAAS-FASE-I.md` chegou com uma contagem (47/3) que a
  própria Fase I mediu como falsa antes de implementar qualquer coisa — ver
  §1.3 e a armadilha 44;
- a §5.1 também presumia, implicitamente, que "fabricar fixture" e "medir a
  resposta" seriam passos separáveis para toda rota de mutação, do mesmo
  jeito que já eram para as paramétricas da Fase H — não são, para rota que
  CRIA (armadilha 43);
- a §5.4 esperava (ou pelo menos permitia) uma varredura sistemática de
  vazamento sob erro; o que saiu foi zero progresso deliberado nessa frente
  — só a constatação de que `/api/exportar` já tinha os dois lados cobertos
  por acaso, vindos de fases diferentes;
- a §5.2 (Linux) permanece idêntica à previsão: "se não tiver ambiente, não
  force" — e não havia ambiente, de novo.

---

## 5. FASE J — o que sobrou

### 5.1 As 19 rotas de mutação restantes, e as 10 `DELETE`, na varredura de vazamento `[P1 ou P2, a decidir]`

§4.2 item 1. Antes de estender `varrerMutacoes`, leia o comentário da função
em `infra/medir-caminhos-resposta.mjs` — ele já nomeia cada uma das 19 e o
motivo da exclusão. Algumas dessas razões podem ter mudado (por exemplo, se
uma suíte de testes já injeta `buscarStripe` de um jeito reaproveitável para
`infra/`, `cobranca/portal` deixaria de ser impossível de medir em runtime).
As 10 `DELETE` são as mais baratas de acrescentar tecnicamente — a varredura
já roda dentro de um diretório temporário que é destruído ao final, então
"destrutivo" aqui não tem o mesmo custo que teria em produção — mas cada uma
precisa da mesma decisão de escopo que a Fase I documentou para as 21 que
entraram: qual corpo de resposta um `DELETE` devolve, e vale a pena varrê-lo.

⚠️ **Meça antes de generalizar.** Não presuma que o resultado é zero vazamentos
novos — a Fase G achou três onde o documento anterior conhecia um.

### 5.2 O número de descritores em Linux, se houver ambiente `[P2]`

§4.2 item 4. Terceira fase seguida sem ambiente Linux disponível. Se a
sessão tiver acesso a um container (Docker rodando, ou outro meio), rode
`node infra/medir-frota.mjs 50` lá dentro e compare com o `ulimit -n` do
container. Se **não** tiver, documente de novo como não verificado — não
gaste o orçamento da fase tentando contornar a ausência de ambiente.

### 5.3 Vazamento de caminho sob condição de erro, sistemático `[P2]`

§4.2 item 2 e item 5. O que existe hoje é UM caso (`/api/exportar`), por
coincidência. Uma versão sistemática forçaria um erro de `fs` real em cada
uma das rotas que `varrer()` já visita no caminho feliz (as 62: 34 GET + 7
paramétricas + 21 de mutação) e conferiria o corpo de erro contra o mesmo
`raiz` que a varredura de sucesso já usa. É trabalho de infraestrutura de
teste, não de correção — a expectativa razoável é achar zero, mas isso não
foi medido para 61 das 62 rotas.

### 5.4 Dinheiro vindo do Stripe `[P2]`

Ainda sem leitor. Se aparecer, unidade menor inteira casa com centavos,
moeda **explícita**, e `paraCentavos` continua recusando `number`.

---

## 6. FASE K — o que fica para depois

1. **Interrupção no meio da importação em massa**, não medida.
2. **Múltiplas réplicas.** Todo o desenho pressupõe **um** processo por volume.
3. **Papéis e escopos dentro de um assinante.** Hoje é um usuário por banco
   (`ADR-0043 §4`).
4. **Um alarme para "o cron nunca foi configurado".** Hoje nada avisa
   (`ADR-0047 §1`).
5. **Um portão que construa a imagem e suba o container** (§4.2 item 3).
6. **Auditoria de OUTRA rota expondo dado de infraestrutura** além de
   `/api/estado` (§4.2 item 8).
7. **As 19 rotas de mutação restantes examinadas individualmente**, mesmo
   sem entrar na varredura automática (§4.2 item 9).

---

## 7. FASE J — verificação executável

Não declare nada pronto por inspeção. Execute e **cole**.

```bash
npm test    # 716 hoje; 715 passam; a 1 falha é a ambiental da §1.1
```

**Não use lista curada de portões.** `npm test` é `node --test`, que descobre os
**47** arquivos de `tests/` sozinho — é a enumeração, e é ela que vale.

Os da Fase I, que têm de continuar verdes — **todos vistos reprovando em
18/08/2026, com a contagem ao lado**:

- [ ] `varrerMutacoes` sabotada (`return` antecipado, sem visitar rota nenhuma)
      → `vazamento-caminho.test.mjs` cai em **2** (as duas asserções de mutação,
      hospedado e local) com "varreu só 0 rotas de mutação distintas"
- [ ] `restaurar-tenant.mjs` perdendo o segundo positional (`arquivo`) →
      `npm-run.test.mjs` cai em 1, com a mensagem batendo em
      "faltam argumentos" em vez de "não está no diretório deste assinante"

Os da Fase H, que têm de continuar verdes — vistos reprovando em 18/08/2026:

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

Os das fases anteriores, reconferidos em 18/08/2026 e antes:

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
   lado. ⚠️ **Inclusive os que já vêm com comando** (armadilha 38), **as
   afirmações "nenhum outro X faz Y"** (armadilha 40), **e qualquer contagem
   em prosa dentro do PRÓPRIO documento** (armadilha 44) — meça-a ANTES de
   implementar contra ela, não depois.
5. ADRs escritos **quando o código existir**: **0052** em diante. **0051** já
   está em `docs/decisoes.md` (51 ADRs no total).
6. Nenhum segredo versionado, e nenhuma PII em log **nem em saída de comando**.
7. As **11 regras** do README seguem 11.
8. **Suíte nova entra na tabela do README no MESMO commit.** (A Fase I não
   criou suíte nova — só editou duas existentes — e por isso não tocou o
   README; se a Fase J criar um arquivo `tests/*.test.mjs` novo, a tabela
   precisa mudar no mesmo commit.)
9. **Mensagem de commit multi-linha por `-F <arquivo>`**, e conferida com
   `git log --oneline`.
10. **Antes de editar com base numa busca por conteúdo que pareça
    sintaticamente estranha** (barras invertidas onde não deveriam estar,
    comentário sem `//`), **confirme lendo o arquivo diretamente** — pode ser
    a ferramenta renderizando errado, não o código (armadilha 41).
11. 🆕 **Para rota que CRIA ou MUTA estado, a fixture e a medição são a
    MESMA chamada** — não fabrique e depois "revisite" presumindo idempotência
    sem verificar (armadilha 43).

### 8.2 O que reportar ao fim

- comando executado, na íntegra, e saída **medida** — não parafraseada;
- toda falha explicada;
- **o que NÃO foi verificado, nomeado**, e separado do que não foi corrigido —
  a §4.2 deste documento é o modelo;
- backlog do que sobrou, priorizado;
- **armadilhas novas**, numeradas a partir da **45**, no formato da §3.1.

### 8.3 Promoção para LIVE — passo humano, fora deste prompt

Não execute. O checklist é o mesmo do `PROMPT-SAAS-FASE-H.md §8.3`, sem
alteração — nenhuma decisão da Fase I mudou o caminho para produção.

---

## 9. O que NÃO fazer

- Não instale nada, nem o SDK do Stripe.
- Não apague `node_modules`.
- Não escreva na conta Stripe **live** — nem Payment Link.
- Não afrouxe `SEM_ORIGEM`, `PLATAFORMA`, `SEM_ASSINATURA` nem `RETENCAO`.
  **As Fases E a I acrescentaram uma rota destrutiva, cinco suítes, quatro
  módulos de medição e uma extensão de varredura sem tocar em nenhum dos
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
  O endereço aberto continua exclusivo de `app.mjs` — descreva, não cite
  (`ADR-0050 §1`).
- **Não presuma que "posicional" e "flag" se comportam igual sob `npm run`
  sem `--`.** Meça os dois separadamente (armadilha 39).
- **Não escreva "nenhum outro comando faz X" sem o `grep` rodado antes.**
  A armadilha 40 é a 5 cometida dentro do texto que a explica.
- 🆕 **Não trate uma contagem escrita num PROMPT como fato só porque está
  num documento de planejamento.** Meça-a antes de implementar contra ela
  (armadilha 44) — o documento que define o escopo da fase não é isento da
  mesma disciplina que vale para uma frase de commit.
- 🆕 **Não fabrique-e-revisite uma rota de CRIAÇÃO como se fosse idempotente
  sem verificar.** Para `POST`/`PUT` que muda estado, a fixture e a medição
  são a mesma chamada (armadilha 43).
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

**Antes de encerrar, escreva `PROMPT-SAAS-FASE-K.md` na raiz do repositório**,
seguindo a estrutura deste documento. Isto não é opcional e não é enfeite: é o
que permite a próxima sessão começar sem redescobrir o terreno.

Ele tem de:

1. **abrir com o estado medido**, não com o pretendido: saída de `npm test`,
   `git log --oneline -16` ou mais, e o que mudou desde este documento;
2. **carregar as regras invioláveis** (§2), o método (§3) e o "o que não fazer"
   (§9) **na íntegra**;
3. **atualizar a lista de armadilhas** da §3.1, numerando as novas a partir da
   **45**, cada uma com o que a revelou;
4. **trazer os números NOVOS com o comando ao lado**, e **rerodar os
   herdados** — inclusive as afirmações "nenhum outro X faz Y" (armadilha 40)
   e **qualquer contagem em prosa que o PRÓPRIO documento anterior tenha
   introduzido** (armadilha 44);
5. **nomear o que ficou por fazer**, com prioridade, e **o que não foi
   verificado** — em DUAS listas separadas, com título;
6. **repetir esta §10**, apontando para o documento seguinte
   (`PROMPT-SAAS-FASE-L.md`, e assim por diante).

⚠️ **Escreva o prompt seguinte contra o que você MEDIU, não contra o que este
documento previu.** A §1.3 deste tem UM item — a contagem 47/3 que o próprio
`PROMPT-SAAS-FASE-I.md` introduziu sem medir — e ele só foi corrigido porque
o primeiro passo da implementação foi rodar o `grep`, não confiar no número
que já estava escrito no documento que definia o trabalho.
