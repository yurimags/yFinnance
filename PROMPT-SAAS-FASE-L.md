# PROMPT — yFinnance SaaS, Fase L: o FECHAMENTO. Todo o restante, mapeado, priorizado e executável numa passada

> Execute este documento inteiro, na ordem. Ele é auto-contido.
> **Todo número aqui foi medido em 19/08/2026, com o comando ao lado — refaça-os
> antes de confiar.**
>
> **Este é o último prompt de implementação previsto.** As Fases A–K construíram
> o produto e o instrumentaram; a §4 deste documento é o **mapa completo do que
> resta**, em quatro listas separadas por natureza, e a §5 é o plano que fecha
> **tudo o que é fechável em software**. O que não é fechável em software está
> na §6, nomeado, com o motivo — não escondido num "backlog" sem dono.
>
> ⚠️ **A diferença desta fase para as anteriores:** as Fases G a K foram
> descobertas — cada uma achou o defeito da seguinte. Esta é **encerramento**.
> O critério de pronto não é "mais uma medição"; é **a §4 inteira resolvida:
> feita, ou nomeada como não-fazível com a razão registrada em ADR.**

---

## 0. Onde o trabalho parou

O yFinnance (`C:\financas`) é um controle financeiro pessoal, Node >= 22, ESM,
`node:sqlite` + stdlib, **zero dependência NPM**. Tem modo hospedado (ADR-0040),
isola assinantes por instância (ADR-0041), cobra (ADR-0042), tem três modelos de
ameaça (ADR-0043), opera com N clientes (ADR-0044, ADR-0045), cumpre os 90 dias
(ADR-0046), registra o que decidiu não automatizar (ADR-0047), classifica erro
por destinatário (ADR-0048), fechou o vazamento de caminho (ADR-0049), parou de
mentir sobre a rede (ADR-0050), estendeu a varredura a 21 e depois a 34 rotas de
mutação (ADR-0051, ADR-0052), **na Fase K parou de contar cobertura à mão**
(ADR-0053), e **na L.0 tirou a Pluggy do produto** (ADR-0054).

**O produto está funcionalmente completo.** O que resta não é funcionalidade: é
verificação, três não-objetivos arquiteturais e um checklist humano de promoção.
A §4 é a lista inteira.

**Branch:** `master`, limpa.

```bash
git log --oneline -6
```

```
04f2226 docs(adr): ADR-0053 — três contagens erradas, o complemento certo que as escondia, e o piso cego por desenho
ab62fef fix(infra): a cobertura da varredura de mutação passa a ser DERIVADA, e o portão passa a ser EXATO (K.1)
eb10248 docs: prompt da Fase K — 34 rotas cobertas, o buraco sem nome fechado, o rótulo corrigido
e7089c4 docs(adr): ADR-0052 — 34 rotas de mutação, o buraco sem nome na lista da Fase I, o rótulo que inflava a contagem
2ece0ea feat(infra): a varredura de vazamento de caminho passa a cobrir 34 rotas de mutação (J.1)
6081f05 docs: prompt da Fase J — 21 rotas cobertas, 19 nomeadas fora, três P2 intactos
```

---

## 1. O que a Fase K mediu, e o que ela mudou

### 1.1 Baseline atual

```bash
npm test
# ℹ tests 717 · ℹ pass 716 · ℹ fail 1 · ℹ duration_ms ~7-12s
```

717/716. A **única** falha continua sendo ambiental: `tests/local.test.mjs`, o
portão que exige ausência de `node_modules`.

⚠️ **O `rm -rf` de `node_modules` segue fora de cogitação.** Não insista.
Reporte a falha e siga — ela não é sua.

```bash
node -e "const p=require('./package.json');console.log(p.dependencies,p.devDependencies)"
# {} {}
```

`dependencies` e `devDependencies` vazios continuam sendo Definition of Done.

```bash
ls tests/*.test.mjs | wc -l          # 47 (inalterado — nenhum arquivo NOVO, um editado)
ls src/migrations | wc -l            # 14 (era 13 — a 014 removeu a Pluggy)
ls src/migrations-assinantes | wc -l # 2  (inalterado)
ls src/ferramentas/*.mjs | wc -l     # 7  (inalterado)
ls infra/*.mjs | wc -l               # 4  (inalterado)
grep -c "^## ADR-" docs/decisoes.md  # 54 (eram 53)
```

⚠️ **A Fase K não criou migration** — sétima fase seguida. **Nem arquivo de
teste novo**, logo a tabela de suítes do README não precisou de edição.

### 1.2 O que existe agora e não existia

| | |
|---|---|
| `infra/medir-caminhos-resposta.mjs#coberturaMutacoes` | deriva a cobertura comparando rótulos contra o inventário não-GET de `ROTAS`; devolve total, **fatia por método**, lista nominal do que fica de fora, e `fantasmas` |
| `tests/vazamento-caminho.test.mjs` | os dois pisos `>=` viram afirmação **exata** (34/50, 26/40, 8/10 hospedado; 33/50, 26/40, 7/10 local) mais `fantasmas` vazio |
| `docs/decisoes.md` | **ADR-0053** |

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

⚠️ **NENHUM dos sete conjuntos mudou de tamanho na Fase K** — oitavo documento
seguido para os cinco de rota, quinto para os dois de erro.

```bash
node -e "import('./src/http/api.mjs').then(m=>console.log('ROTAS:',m.ROTAS.length))"
# ROTAS: 91   (inalterado)

node infra/medir-caminhos-resposta.mjs
# === modo hospedado ===
#   GET sem parâmetro (VARRIDAS): 34
#   GET com :parâmetro (VARRIDAS com id fabricado): 7
#   não-GET com mutação sintética (VARRIDAS, 44 chamadas): 34 de 50
#       dos quais POST/PUT: 26 de 40
#       dos quais DELETE:   8 de 10
#   não-GET restantes (NÃO varridas): 16   [os 16 nomeados um a um na saída]
# rotas que devolvem o CAMINHO ABSOLUTO do volume: 0
# === modo local ===
#   não-GET com mutação sintética (VARRIDAS, 43 chamadas): 33 de 50
#       dos quais POST/PUT: 26 de 40
#       dos quais DELETE:   7 de 10
#   não-GET restantes (NÃO varridas): 17
# rotas que devolvem o CAMINHO ABSOLUTO do volume: 3
#   - /api/estado
#   - /api/importar/arquivos
#   - /api/assistente

grep -rn "https://api\." src/ --include=*.mjs   # 3, e só 3
grep -rn "cron" src/ | wc -l                    # 19
grep -rnw "cron" src/ | wc -l                   # 1  (armadilha 38, reconfirmada)
grep -rn "TODO(validar)" src/ --include=*.mjs | wc -l   # 3
```

`node infra/medir-frota.mjs 50` — **inalterado desde a Fase G, não remedido**
(§4.C item 1).

### 1.2.1 ⚠️ A L.0 JÁ FOI EXECUTADA — a Pluggy saiu do produto

Fora do plano da §5, e por decisão do dono no meio da sessão: *"não vamos ter
mais integração com Pluggy nesse app"*. Cinco commits, ADR-0054.

O achado que mudou o escopo antes de qualquer edição: **a integração já tinha
saído na Fase 7** — não há `src/integracoes/pluggy*.mjs`, não há rota, a lista
de saídas de rede sempre teve três hosts sem ela, e dois portões já afirmavam a
ausência. O que restava era resíduo em quatro camadas, e resíduo de schema que
nomeia um fornecedor não é herança inerte: é **promessa**.

| | |
|---|---|
| `src/migrations/014-remover-pluggy.sql` | derruba `pluggy_staging`, `pluggy_sincronizacoes`, `pluggy_contas` e as 3 chaves de `configuracoes`. Medido antes do DROP: **0 linhas nas três, 0 transações com `origem='pluggy'`** |
| `ORIGENS` | perde `'pluggy'`, vai a 6 valores. O CHECK da migration 003 **fica** com 7 (mudar CHECK em SQLite exige recriar `transacoes`; decisão já registrada na 010). O piso do banco é mais largo que o teto do app, e é o teto que decide |
| `importacao.mjs`, `limpar.mjs` | perdem `temStagingPluggy()` e as tabelas da lista |
| `.env.example`, README, `docs/schema.md` | a seção e as 3 variáveis saem; a seção do README vira "NÃO existe, e não vai existir"; schema vai a **v14** |
| `tests/local.test.mjs` | portão novo: **nenhum identificador da Pluggy em CÓDIGO** (comentários removidos — as migrations e os comentários que explicam decisões podem nomeá-la) |

⚠️ **`npm run migrar:frota` é necessário no próximo deploy hospedado**: a 014
precisa alcançar todo assinante. Entra no checklist da L.7.

Dois achados colaterais, medidos e não presumidos:

- **a documentação estava mais desatualizada que o código.** O README descrevia
  um botão "Conectar banco" que `grep -rn "Conectar banco" src/` não acha — a
  tela saiu na Fase 7 e o texto ficou. A mesma árvore listava `pluggy-api` em
  `integracoes/` (nunca existiu ali) e `001…011` em `migrations/`;
- **o portão do `.env.example` tinha virado refém.** Ele afirmava que as três
  chaves `PLUGGY_*` existiam com valor vazio — eram as ÚNICAS não comentadas do
  arquivo. A primeira correção reescreveu a asserção como "nenhum valor parece
  segredo de verdade", que **já tinha portão dono** no mesmo arquivo. A
  sabotagem denunciou: **duas** asserções reprovaram juntas, assinatura da
  armadilha 33. A duplicata saiu; ficou só a varredura de credencial embutida
  em `src/`, que o portão dono não alcança (ADR-0054 §6).

### 1.3 ⛔ O que a Fase K mediu, e que contradiz o esperado

A Fase K não tocou em nenhum dos quatro `[P2]` que o `PROMPT-SAAS-FASE-K.md`
listava. O motivo é que a verificação prévia que a §8.1 item 4 daquele
documento exigia — reconferir todo número **antes** de implementar contra ele —
achou **três defeitos em código e prosa já commitados**:

1. **`PROMPT-SAAS-FASE-K.md` §1.2 e §4.1 diziam "34 das 40 rotas `POST`/`PUT`,
   mais 8 das 10 `DELETE`".** Isso soma 42 cobertas num conjunto que tem 34. O
   34 é o total **não-GET**; a fatia `POST`/`PUT` é **26**. Medido comparando
   os rótulos de `chamar()` contra o inventário de `ROTAS`, rota a rota.

2. **O cabeçalho de `varrerMutacoes` dizia que a Fase J acrescentou 14 rotas.**
   Acrescentou **13** — `git show d76a148` mede a Fase I em 21 rótulos, e o
   bloco abaixo do cabeçalho enumera 13. O 14 era contaminação do outro 14 que
   aparece poucas linhas adiante ("as 14 rotas restantes"). A mesma prosa dizia
   "quatro motivos" sobre uma lista de **seis**, e "14 restantes" sobre uma
   enumeração de **16**.

   **O que fez os dois sobreviverem a duas revisões foi o COMPLEMENTO estar
   certo.** "14 fora + 2 `DELETE` fora = 16" bate com a ferramenta, e bateu em
   todas as leituras. Conferir que `total − cobertas = fora` **não testa se
   `cobertas` foi atribuído ao subconjunto certo** (armadilha 47).

3. **O mais sério, e só visível depois de derivar: cinco rótulos carregavam o
   sufixo decorativo `(mutação)` e não casavam com rota nenhuma de `ROTAS`.** O
   total 34 estava certo **por coincidência** — cada rótulo sufixado era o
   único rótulo daquela rota. Bastava alguém acrescentar depois `'POST
   /api/contas'` sem sufixo para o `Set` dizer 35 cobrindo 34. Isto é a
   armadilha 46 reaberta **pela própria correção da armadilha 46** (armadilha
   48).

   E os três passaram por `npm test` verde durante duas fases porque o portão
   era um **piso**. Medido, com a sabotagem conferida no arquivo:
   ```
   hospedado | Set.size = 35 | portao ANTIGO (>= 34) => PASSA (cego)
   local     | Set.size = 34 | portao ANTIGO (>= 33) => PASSA (cego)
   ```

**O resto reproduziu exatamente.** Todos os números herdados do
`PROMPT-SAAS-FASE-K.md` §1.1 foram reconferidos antes de qualquer edição, e
nenhum outro divergiu.

### 1.4 As decisões já tomadas — não as reabra

Tudo que o `PROMPT-SAAS-FASE-K.md §1.4` (e as fases anteriores) listavam
continua valendo. Acrescido pela Fase K:

| | |
|---|---|
| **contagem de cobertura é DERIVADA, nunca escrita à mão** | `coberturaMutacoes()` compara rótulos contra `ROTAS`; prosa que repita um número dela é ornamento, e a lista nominal é que manda (`ADR-0053 §4`) |
| **identidade de rota numa lista de cobertura é `MÉTODO /caminho`, e nada mais** | qualquer anotação anexada à identidade transforma um portão verificável numa string que só humano confere (`ADR-0053 §2`) |
| **portão de cobertura afirma EXATO, nunca piso** | um piso pega desaparecimento e é cego a inflação, sufixo e contagem dupla — foi o que deixou três defeitos passarem duas fases (`ADR-0053 §3`) |
| **achado corrigido à mão antes do commit não está fechado** | enquanto o portão que o pegaria for um piso, a instância foi resolvida e a classe segue aberta (`ADR-0053 §3`) |
| **verificar o complemento não é verificar a decomposição** | `total − cobertas = fora` bate mesmo quando `cobertas` foi atribuído ao subconjunto errado (`ADR-0053 §1`) |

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
   - `DELETE /api/assinante` — apaga o assinante da própria requisição. A
     varredura de `infra/medir-caminhos-resposta.mjs` a chama, mas só sobre um
     assinante criado exclusivamente para a medição, num diretório temporário,
     como a **última** chamada da função;
   - `npm run assinante:excluir <tenant> --aplicar --confirmar="…"` — apaga **um
     assinante nomeado, ignorando a retenção de propósito**. Seco por default;
     a saída 2 significa "havia trabalho e eu não o fiz". **Mesmo aviso do `--`**.
     ⚠️ **Não confunda com as 10 rotas `DELETE` de registro comuns**
     (`/api/contas/:id`, `/api/transacoes/:id`, etc.): essas apagam UM registro
     dentro do banco de UM assinante, sob a mesma retenção e auditoria de
     qualquer outra escrita; não são uma quinta operação desta lista.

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
11. **Nunca chame Telegram nem Stripe de verdade.** Duble a fronteira —
    `chamar()` recebe o `fetch` por parâmetro, e `criarServidor({ buscarStripe })`
    injeta o duplo na pilha HTTP inteira. Vale para QUALQUER ferramenta de
    medição nova.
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
- Ler documentação pelo conector (`search_stripe_documentation`) é permitido.

### 2.7 Segredos

14. Nenhuma chave, token ou senha real em arquivo versionado, log, mensagem de
    commit ou resposta. Placeholder sempre. `.env.example` tem portão próprio.
15. **Nem PII em log.** `tests/observabilidade.test.mjs` reprova se voltar. O
    portão varre **nomes** no texto da chamada — um valor sensível atrás de
    variável de nome inocente é invisível para ele. ⚠️ E ele varre `src/`, **não
    a saída de um comando**.
16. Se encontrar um segredo versionado: **não o imprima**, reporte só o caminho.

---

## 3. Método de trabalho, para toda tarefa

1. **Reproduza antes de corrigir.** Sem comando que mostre o defeito, é
   suspeita — vira item de backlog, não vira edição.
2. **Menor mudança possível**, com **teste de regressão no mesmo commit**.
3. **Veja o teste reprovar** contra o código antigo. ⛔ **COMMITE ANTES DE
   SABOTAR** (armadilha 32), e **confira que a sabotagem entrou no arquivo**
   antes de interpretar o resultado (armadilha 37).
4. **Escreva o teste contra a FONTE** (README, ADR, schema, doc do Stripe), nunca
   copiando o valor que o código produz hoje.
5. **Não amanse o portão.** Se um teste reprova depois da sua mudança, a hipótese
   default é que o portão está certo. **Se for o teste que está errado, prove
   com uma medição antes de mudá-lo.**
6. Um defeito = um commit. Achado novo vira backlog, não anexo.
7. Ao fim de **cada** tarefa: `npm test`, **saída colada**, toda falha explicada.
8. ⚠️ **Comece pela varredura, não pela correção, sempre que o defeito for de
   CLASSE.** O portão que dimensiona o defeito vale mais que a correção do caso
   que você já conhece.
9. **Quando escrever "nenhum outro X faz Y", rode o `grep` antes de escrever a
   frase — não depois** (armadilha 40).
10. **Quando um PROMPT afirmar uma contagem em prosa, exija o comando ao lado
    antes de virar premissa** (armadilha 44).
11. **Uma lista de exclusões com motivo por categoria ainda pode estar
    incompleta.** Compare o INVENTÁRIO COMPLETO contra o que está de fato
    coberto, item a item (armadilha 45).
12. **Ao adicionar uma chamada que reaproveita uma rota já contada, reuse o
    MESMO rótulo** (armadilha 46).
13. 🆕 **Ao conferir uma contagem decomposta, confira a DECOMPOSIÇÃO, não o
    complemento.** `total − cobertas = fora` bate mesmo com `cobertas`
    atribuído ao subconjunto errado (armadilha 47).
14. 🆕 **Identidade numa lista de cobertura é a chave crua, comparável por
    igualdade contra o inventário.** Nunca decore a chave (armadilha 48).
15. 🆕 **Portão de contagem afirma EXATO.** Um piso é cego a inflação por
    desenho, e "o achado já foi corrigido à mão" não fecha a classe
    (armadilha 49).

### 3.1 Armadilhas medidas — 1 a 5 da Fase A, 6 a 12 da B, 13 a 18 da C, 19 a 25 da D, 26 a 29 da E, 30 a 33 da F, 34 a 38 da G, 39 a 42 da H, 43 a 44 da I, 45 a 46 da J, **47 a 49 da K**

1. **Portão cujo denominador vem daquilo que ele audita é cego** à mudança que
   existe para pegar. Ancore a amostra na política **pretendida**.
2. **Fixture simétrica não distingue exclusão de cancelamento.** Quebre a
   simetria de propósito.
3. **Teste de domínio não vê defeito de pipeline.**
4. **Handler correto não é handler alcançado.**
5. **Afirmação de ausência precisa do comando ao lado.**
6. **Um defeito pode nascer pronto e ficar DORMENTE esperando outra tarefa.**
7. **Duas propriedades corretas somam um defeito.**
8. **O portão pode estar acusando a SUA classificação, não o código.**
9. **Validar e SANEAR parecem idênticos em revisão, e produzem opostos.** Em
   identificador que vira caminho de arquivo, **RECUSE; nunca normalize.**
10. **Redundância só é redundância enquanto a guarda anterior estiver certa.**
11. **O fornecedor REENVIA, e reenviar é o caso normal.**
12. **Este ambiente converte `\\` em `\` mesmo em heredoc citado.** Construa a
    barra com `String.fromCharCode(92)`. Um heredoc `<<'FIM'` com crase e acento
    **aborta o shell** — use a ferramenta de escrita de arquivo. E
    `Add-Content -Encoding utf8` **duplica a codificação**: para acrescentar a
    arquivo com acento, leia e escreva em `node` com `'utf8'`.
13. **Uma sabotagem que passa nem sempre é portão cego — às vezes ela não é
    defeito.** *Discriminante:* ver 22, 26 e 37.
14. **Uma guarda pode ser INERTE porque a outra metade da condição já é falsa.**
15. **Alargar uma camada de segurança sem alargar a irmã dela.**
16. **Teste de comportamento não vê canal lateral de tempo.**
17. **O portão de URL externa audita COMENTÁRIO, e às vezes quem cede é a prosa.**
18. **Fixture que compartilha estado entre casos mede a ORDEM DE EXECUÇÃO.**
19. **Uma fixture montada por caso pode medir a si mesma.**
20. **O recíproco escrito à mão pode reprovar com razão e medir a coisa errada.**
21. **Um erro pode escapar sem a palavra que o identifica.**
22. **Uma sabotagem que passa pode ser um defeito real que nenhum caso mede.**
23. **Uma decisão escrita num arquivo pode ser contrariada noutro.**
24. **Duas listas escritas à mão para o mesmo conjunto: a segunda envelhece
    calada.**
25. **Um portão parcial que não diz o que não pega é lido como completo.**
26. **Uma sabotagem pode não permitir NADA e ainda assim DESARMAR o detector de
    outra que permite tudo.**
27. **Documentar uma ausência cria o termo que polui a varredura que a prova.**
28. **`filter(Boolean)` não filtra espaço.** `trim` ANTES de `filter`.
29. **Quem responde pode ser uma camada acima da que você está testando.** Em
    rota nova, afirme o STATUS.
30. **A allowlist de "erro deliberado" não é a de "mensagem segura".**
    Classifique por DESTINATÁRIO.
31. **O `grep` que acha o sítio de um vazamento não é o `grep` do mecanismo.**
32. **Sabotar arquivo NÃO VERSIONADO empilha as sabotagens em silêncio.**
33. **Uma segunda afirmação da mesma propriedade nasce errada.**
34. **`ROTAS` tem DUAS FORMAS**, e qual delas você recebe depende de quem foi
    importado antes. Trate `typeof` como parte do contrato.
35. **`-m @'…'@` é here-string do PowerShell, e a ferramenta pode ser o Bash.**
    Mensagem multi-linha vai por `-F <arquivo>`, e confira com `git log`.
36. **Um `grep` pelo nome do método não vê chamada por ACESSO COMPUTADO.**
37. **Uma sabotagem pode não ter sido APLICADA**, e o verde é lido como cegueira.
38. **Um número herdado COM comando ao lado pode não ser reproduzível** — em
    português, varra com `-w` toda vez que o termo for curto.
39. **Uma hipótese sobre o que o `npm run` engole pode estar certa na METADE
    ERRADA.** Meça posicional × flag separadamente.
40. **Explicar uma armadilha em prosa não imuniza contra cometê-la na frase
    seguinte.**
41. **A busca por conteúdo desta sessão pode renderizar `/` como `\`.** Confirme
    com leitura direta antes de editar.
42. **`execFileSync('npm.cmd', args)` sem `shell` falha com `EINVAL` no
    Windows.** Use `cmd.exe /c <linha completa>`.
43. **Fabricar-e-medir em dois passos quebra quando o segundo REPETE o efeito do
    primeiro.** Para rota que CRIA ou MUTA, fixture e medição são a MESMA chamada.
44. **Uma contagem em prosa dentro do PRÓPRIO documento que define o escopo da
    fase pode estar errada.**
45. **Uma lista de exclusões com motivo por CATEGORIA ainda pode deixar itens de
    fora sem categoria nenhuma.**
46. **Um rótulo novo para uma chamada que reaproveita rota JÁ contada infla o
    denominador — e o piso não acusa.**

47. 🆕 **Um complemento correto faz uma decomposição errada parecer verificada.**
    O `PROMPT-SAAS-FASE-K.md` §1.2 dizia "34 das 40 `POST`/`PUT`, mais 8 das 10
    `DELETE`" — 42 cobertas num conjunto de 34. O cabeçalho de `varrerMutacoes`
    dizia "14 rotas acrescentadas" onde foram 13, "quatro motivos" sobre seis
    marcadores, e "14 restantes" sobre uma lista de 16. Os três atravessaram
    duas revisões porque **o complemento batia**: 14 + 2 = 16 de fora, idêntico
    à saída da ferramenta, em toda leitura. *Revelado por:* derivar a fatia por
    método comparando rótulos contra o inventário de `ROTAS`, em vez de
    reconferir a soma. **Conferir `total − cobertas = fora` não testa se
    `cobertas` foi atribuído ao subconjunto certo — a verificação é recalcular
    cada fatia a partir do inventário, não fechar a subtração.**

48. 🆕 **Decorar a chave de identidade destrói a verificabilidade que a lista
    existia para ter — e a decoração costuma ser a "correção" da armadilha
    anterior.** A Fase J corrigiu a armadilha 46 dando um rótulo único por rota,
    mas escreveu esse rótulo como `'POST /api/contas (mutação)'`. O sufixo faz o
    rótulo deixar de casar com qualquer rota de `ROTAS`: cinco ficaram assim, e
    o total 34 estava certo **por coincidência** — cada rótulo sufixado era o
    único daquela rota. Uma chamada futura sem sufixo à mesma rota faria o `Set`
    dizer 35 cobrindo 34. *Revelado por:* escrever `coberturaMutacoes()` e ver
    5 fantasmas aparecerem numa lista que duas fases davam por correta.
    **Identidade numa lista de cobertura é a chave crua (`MÉTODO /caminho`),
    comparável por igualdade contra o inventário. Anotação vai em campo
    separado, nunca concatenada — chave decorada só um humano confere, e foi
    exatamente isso que se quis eliminar.**

49. 🆕 **Um portão de contagem escrito como PISO é cego por desenho, e "o achado
    já foi corrigido à mão" não fecha a classe.** `assert.ok(size >= 34)` pega
    desaparecimento de cobertura e nada mais: nem inflação, nem sufixo, nem
    contagem dupla. A Fase J **registrou esse limite em prosa** (armadilha 46:
    *"um teste que só afirma piso não acusa a inflação"*) e mesmo assim deixou o
    piso, porque o achado daquela fase tinha sido corrigido antes do commit e o
    portão parecia acessório. Três defeitos atravessaram duas fases por essa
    porta. *Revelado por:* sabotar com uma segunda chamada a `POST /api/backup`
    sob rótulo novo e medir os dois portões lado a lado — `Set.size = 35`,
    `>= 34` **passa**. **Portão de contagem afirma EXATO. E corrigir a instância
    à mão antes de commitar deixa a CLASSE aberta enquanto o portão for piso —
    o critério de fechado é o portão, não o commit limpo.**

---

## 4. ⛔ O MAPA COMPLETO DO QUE RESTA

Esta é a lista inteira, em **quatro listas separadas por natureza**. Nada fora
delas está pendente. Cada item traz **o comando que o mede** e **o que
significa estar pronto**.

### 4.A — Verificação fechável em software `[esta fase]`

Tudo aqui é fazível nesta máquina, sem ambiente novo e sem dado real. **A §5 é o
plano que executa esta lista.**

| # | O que falta | Comando que mede hoje | Pronto quando |
|---|---|---|---|
| A1 | **16 rotas não-GET fora da varredura de vazamento** (14 `POST`/`PUT`, 2 `DELETE`) | `node infra/medir-caminhos-resposta.mjs` → linhas `fora:` | cada uma **coberta**, ou **examinada individualmente** e o motivo de ficar fora registrado em ADR com o corpo de sucesso conferido à mão |
| A2 | **Vazamento sob CONDIÇÃO DE ERRO, sistemático** — 74 das 75 chamadas nunca tiveram o lado "e se o disco falhar aqui" medido; só `POST /api/exportar` tem, por coincidência | `tests/vazamento-erro.test.mjs` (1 caso) | uma varredura que force erro de `fs` real em cada rota que `varrer()` já visita, conferindo o corpo de erro contra a mesma `raiz`, com portão exato |
| A3 | **Nenhuma outra rota auditada quanto a expor dado de INFRAESTRUTURA** (versão, plataforma, host) além de `/api/estado` | — não existe | uma varredura irmã da de caminho, procurando `process.version`, `os.platform()`, `os.hostname()`, `process.execPath` no corpo de toda resposta 2xx, com portão |
| A4 | **Nada verifica que o pipeline REAL chama `migrar:frota`** — `tests/deploy.test.mjs` lê texto, não constrói imagem | `grep -n "migrar:frota" tests/deploy.test.mjs` | ou um portão que construa a imagem e suba o container, ou — se Docker seguir parado — a impossibilidade registrada em ADR e o item promovido ao checklist humano da §8.3 |
| A5 | **Interrupção no meio da importação em massa**, nunca medida | — não existe | um teste que mate a importação no meio e afirme que o banco não fica em estado parcial silencioso |

### 4.B — Não-objetivos arquiteturais `[NÃO fazer — decidir e registrar]`

Estes **não são backlog**. São escolhas de desenho que o produto assumiu, e o
que falta é **registrá-las como decisão explícita**, não implementá-las. Um item
que fica anos num "backlog" sem dono é uma decisão tomada por omissão; a §5.4
manda transformá-las em ADR.

| # | O quê | Estado hoje | O que a Fase L faz |
|---|---|---|---|
| B1 | **Múltiplas réplicas** | todo o desenho pressupõe **um** processo por volume (`tests/deploy.test.mjs` linha ~60 já registra o risco no entrypoint) | ADR declarando "um processo por volume" como **invariante do produto**, com o que quebraria se violado |
| B2 | **Papéis e escopos dentro de um assinante** | um usuário por banco (`ADR-0043 §4`) | ADR declarando **não-objetivo**, com a condição que o reabriria |
| B3 | **Alarme para "o cron nunca foi configurado"** | nada avisa (`ADR-0047 §1`); os 90 dias dependem de um cron do host | ADR decidindo entre (a) não-objetivo assumido, ou (b) o menor mecanismo possível dentro da regra "não implemente agendador dentro do processo" |

### 4.C — Bloqueado por ambiente ausente `[não fazível aqui]`

Nada disto é fazível nesta máquina. **Não gaste orçamento tentando contornar.**

| # | O quê | Bloqueio, medido | Comando pronto para quando houver ambiente |
|---|---|---|---|
| C1 | **Descritores por assinante em Linux** — **quinta fase seguida sem ambiente** | `docker ps` → *"failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine"* | `node infra/medir-frota.mjs 50` dentro de um container, comparado ao `ulimit -n` dele |
| C2 | **Política de despejo de assinante ocioso** | depende de C1 — a regra §9 proíbe criar política sem o número de Linux | — |
| C3 | **A imagem construída e o container de pé** (item A4, se Docker seguir parado) | mesmo bloqueio de C1 | `docker build` + subir o container + conferir o entrypoint |

### 4.D — Depende de dado do mundo real `[humano, fora de qualquer prompt]`

| # | O quê | Onde | Por que nenhum agente fecha |
|---|---|---|---|
| D1 | Nubank joga o centavo residual do parcelamento na primeira ou na última parcela? | `money.mjs`, ADR-0004 | precisa de uma fatura real conferida por um humano. Impacto: 1 centavo numa parcela; a soma total já é exata |
| D2 | Layout exato do CSV de extrato e de fatura do Nubank | Fase 2 | mitigado: mapeamento de colunas assistido e salvo como perfil |
| D3 | O PDF de fatura do Nubank omite o ano? Em que casos? | `pdf-fatura.mjs` | mitigado: ano derivado do mês de referência, virada de ano testada, tela avisa quando derivou |
| D4 | **Promoção para LIVE** — o checklist inteiro da §8.3 | Stripe Dashboard, DNS, deploy | exige conta real, cartão real e autorização humana (regras 2.5 e 2.6) |

⚠️ **A pendência da Pluggy (`/bills` e parcelas futuras) SAIU** com o ADR-0054:
era pergunta sobre uma integração que não haverá. As pendências do README passam
de quatro a três.

⚠️ **E os três marcadores `TODO(validar)` NÃO correspondem às três pendências.**
Medido:

```bash
grep -rn "TODO(validar)" src/ --include=*.mjs
# src/core/money.mjs:240        centavo residual do parcelamento   -> pendência 1
# src/importadores/pdf-fatura.mjs:11  nada conferido contra fatura real -> pendência 3
# src/importadores/dedupe.mjs:18      sufixos voláteis               -> SEM linha no README
```

A pendência **2** (layout do CSV de extrato e de fatura) tem linha no README e
**nenhum marcador**; `dedupe.mjs` tem marcador e **nenhuma linha**. Três e três
por coincidência, não por correspondência — é o item L.6.

---

## 5. FASE L — o plano que fecha a §4.A e a §4.B

Ordem obrigatória. Cada item é **um commit**, com portão visto reprovando
**depois** de commitado (armadilha 32) e com a sabotagem conferida no arquivo
(armadilha 37).

### L.1 — A varredura de dado de INFRAESTRUTURA `[P1]` (§4.A item A3)

O menor item de valor mais alto, e o único da §4.A que abre uma classe de
defeito ainda **nunca varrida**. `/api/estado` foi auditada na Fase H; ninguém
perguntou às outras 74 chamadas.

Escreva `infra/medir-infra-resposta.mjs`, irmão de `medir-caminhos-resposta.mjs`
e **reaproveitando** `varrer()` dele — não uma segunda travessia escrita à mão
(armadilha 24). Procure no corpo de toda resposta 2xx: `process.version`,
`process.platform`, `os.hostname()`, `process.execPath`, `os.tmpdir()`, e a
versão do `package.json`.

⚠️ **Espere achar coisa legítima.** `PLATAFORMA` tem 1 rota justamente porque
uma delas pode expor plataforma de propósito. O portão é o **recíproco**: a
lista do que expõe é uma constante declarada, e a varredura afirma igualdade
exata contra ela — **nunca um piso** (armadilha 49), **nunca um conjunto
derivado do que o código faz hoje** (armadilha 1).

**Pronto quando:** o portão existe, foi visto reprovando, e o conjunto do que
expõe infraestrutura está declarado e é exatamente o medido.

### L.2 — As 16 rotas restantes, examinadas `[P1]` (§4.A item A1)

Não tente cobri-las todas na varredura automática — a Fase J já mediu que 2
exigem Stripe real, 6 invalidam a sessão, 3 exigem bytes de arquivo, 3 exigem
estado não fabricado, e 2 `DELETE` dependem de rotas já fora.

O que **é** fazível e nunca foi feito: **examinar o corpo de sucesso de cada uma
individualmente**, à mão, e registrar o achado. Hoje não se sabe se alguma
vaza — sabe-se apenas que a varredura não as visitou, e essas duas coisas vêm
sendo confundidas desde a Fase I.

Comece pelas que **dá** para cobrir automaticamente com fixture honesta, e meça
antes de decidir:

- as 3 de `entrada/` (`confirmar/:id`, `descartar/:id`, `aprendido/:termo`)
  precisam de uma **entrada pendente**, que `POST /api/entrada/texto` cria
  quando o texto não casa com nada. Isso é fixture honesta, não fabricação de
  estado por fora — **meça se funciona antes de aceitar a exclusão herdada**
  (armadilha 45: a lista de motivos é HIPÓTESE, não fato);
- as 3 de `importar/` precisam de bytes de extrato: um CSV sintético de duas
  linhas é dado sintético legítimo (regra 6 proíbe dado real, não fixture).

As que sobrarem: exame manual, corpo colado no ADR, e a exclusão registrada com
o motivo **conferido**, não herdado.

**Pronto quando:** `coberturaMutacoes().fora` só contém rotas cujo corpo de
sucesso foi olhado por um humano nesta fase, com o resultado no ADR.

### L.3 — O vazamento sob condição de erro, sistemático `[P1]` (§4.A item A2)

O maior item da §4.A, e o último buraco de tamanho real. Hoje: **1 de 75**.

Force um erro de `fs` real em cada rota que `varrer()` já visita, e confira o
corpo de erro contra a mesma `raiz` que a varredura de sucesso usa. A
expectativa razoável é achar **zero** — `corpoDoErro` existe para isso — mas
"expectativa razoável" é exatamente o que a Fase G descobriu estar errado no
caminho de sucesso.

⚠️ Reaproveite `contemCaminho` e a fixture de `varrer()`. **Não monte um segundo
corpo de erro nem uma segunda travessia** (armadilhas 24 e 33).

**Pronto quando:** o número 1/75 vira N/75 com N medido, o portão é exato, e o
que não for alcançável está nomeado no próprio texto do portão (armadilha 25).

### L.4 — Os três não-objetivos viram ADR `[P1]` (§4.B)

Um único ADR, três seções: réplicas, papéis, alarme de cron. Cada uma diz **o
que foi decidido, o que quebraria se violado, e a condição que reabriria a
decisão**. Isto encerra a §4.B — depois dele, esses três itens deixam de ser
"pendências" e passam a ser desenho.

Para **B3** especificamente, decida entre as duas saídas e registre a escolha:
não-objetivo assumido, ou o menor mecanismo compatível com "não implemente
agendador dentro do processo" (por exemplo: `assinantes:contar` passar a
reportar há quanto tempo a última varredura de retenção rodou, deixando o alarme
para o operador). **Não implemente agendador.**

### L.5 — A interrupção da importação em massa `[P2]` (§4.A item A5)

O único item da §4.A que pode ficar para trás sem comprometer o fechamento, se
o orçamento acabar. Se ficar, **diga isso explicitamente** na §8.2 — não o
deixe evaporar.

### L.6 — A correspondência `TODO(validar)` × D1–D4 `[P2]`

`grep -rn "TODO(validar)" src/ --include=*.mjs` devolve **3**, e o README lista
**4** pendências. Confira qual das quatro não tem marcador, e resolva: ou o
marcador entra, ou a pendência sai do README por já estar mitigada. Não presuma
qual — meça.

### L.7 — O checklist de promoção para LIVE, consolidado `[P1]`

**Não execute nada dele.** Consolide a §8.3 do `PROMPT-SAAS-FASE-H.md` mais o
que as Fases I, J, K e L acrescentaram num documento único e definitivo —
`docs/promocao-live.md` — porque depois desta fase não haverá outro prompt para
carregá-lo adiante. Ele é o **entregável final do projeto**: a lista do que só
um humano com conta real, cartão real e DNS real pode fechar.

Inclua os itens da §4.C e §4.D que dependem de ambiente ou dado real — eles não
somem só porque nenhum agente os alcança.

---

## 6. O que fica de fora desta fase, e por quê

Não há Fase M prevista. Se algo destes for feito depois, será por decisão nova,
não por continuidade automática:

1. **§4.C inteira** (descritores em Linux, política de despejo, imagem
   construída) — bloqueio de ambiente medido cinco fases seguidas. Registrado,
   não esquecido.
2. **§4.D inteira** (as três validações do Nubank e a promoção LIVE) — depende
   de dado e conta reais.
3. **As rotas que exigem Stripe real na varredura de vazamento** — a regra 2.6
   proíbe, e fabricar `stripe_customer_id` por fora mediria a fixture
   (armadilha 19).
4. **Qualquer coisa que exija dependência NPM, uma quarta saída de rede, ou
   agendador dentro do processo** — são invariantes, não pendências.

---

## 7. FASE L — verificação executável

Não declare nada pronto por inspeção. Execute e **cole**.

```bash
npm test    # 717 hoje; 716 passam; a 1 falha é a ambiental da §1.1
```

**Não use lista curada de portões.** `npm test` é `node --test`, que descobre os
**47** arquivos de `tests/` sozinho — é a enumeração, e é ela que vale.

Os da Fase K, que têm de continuar verdes — **vistos reprovando em 19/08/2026,
com a contagem ao lado**:

- [ ] rótulo decorado (`'POST /api/backup (segunda vez)'` numa segunda chamada
      à mesma rota) → `vazamento-caminho.test.mjs` cai em **2**, nomeando o
      rótulo fantasma nos dois modos. ⚠️ **O portão ANTERIOR (`>= 34`) PASSAVA
      nesta mesma sabotagem** — `Set.size = 35` — e é essa a razão de ele ter
      mudado (armadilha 49)
- [ ] uma rota removida da varredura → cai em **2** por contagem exata, dizendo
      qual fatia (`POST/PUT` ou `DELETE`) encolheu

Os das Fases I, J, H e anteriores seguem válidos — ver `PROMPT-SAAS-FASE-K.md
§7` e `PROMPT-SAAS-FASE-J.md §7`; nenhum item mudou nesta fase.

---

## 8. Definition of Done

### 8.1 Do trabalho

1. `npm test` verde, **exceto** a falha ambiental da §1.1, explicada.
2. `dependencies` e `devDependencies` seguem `{}`.
3. Todo portão novo **visto reprovando** antes de valer — **depois de commitar**
   (armadilha 32) e **conferindo que a sabotagem aplicou** (armadilha 37).
4. Todo número deste documento reconfirmado, ou corrigido com o comando ao lado.
   ⚠️ **Inclusive os que já vêm com comando** (38), **"nenhum outro X faz Y"**
   (40), **contagem em prosa do próprio documento** (44), **lista de exclusões
   com motivo por categoria** (45), **e toda contagem DECOMPOSTA — recalcule
   cada fatia a partir do inventário, não feche a subtração** (47).
5. ADRs escritos **quando o código existir**: **0055** em diante. **0054** já
   está em `docs/decisoes.md` (54 ADRs no total).
6. Nenhum segredo versionado, e nenhuma PII em log **nem em saída de comando**.
7. As **11 regras** do README seguem 11.
8. **Suíte nova entra na tabela do README no MESMO commit.** A Fase L
   provavelmente criará arquivo de teste novo (L.1 e L.3) — a tabela **vai**
   precisar mudar, e a bijeção tem portão.
9. **Mensagem de commit multi-linha por `-F <arquivo>`**, conferida com
   `git log --oneline`.
10. **Antes de editar com base numa busca por conteúdo sintaticamente estranha,
    confirme lendo o arquivo** (armadilha 41).
11. **Para rota que CRIA ou MUTA estado, fixture e medição são a MESMA chamada**
    (armadilha 43).
12. **Identidade numa lista de cobertura é a chave crua, nunca decorada**
    (armadilha 48).
13. **Portão de contagem afirma EXATO, nunca piso** (armadilha 49).
14. 🆕 **A §4 inteira resolvida**: cada item da §4.A feito ou explicitamente
    adiado com razão; cada item da §4.B virado ADR; §4.C e §4.D nomeadas como
    fora de alcance no relatório final. **Item sem destino é falha de
    fechamento.**

### 8.2 O que reportar ao fim

- comando executado, na íntegra, e saída **medida** — não parafraseada;
- toda falha explicada;
- **o que NÃO foi verificado, nomeado**, e separado do que não foi corrigido;
- **a §4 percorrida item a item**, cada um com destino: feito / adiado com razão
  / fora de alcance;
- **armadilhas novas**, numeradas a partir da **50**, no formato da §3.1.

### 8.3 Promoção para LIVE — passo humano, fora deste prompt

Não execute. O entregável da L.7 é `docs/promocao-live.md`, que consolida o
checklist da §8.3 do `PROMPT-SAAS-FASE-H.md` mais tudo que as Fases I–L
acrescentaram. **Depois desta fase, esse arquivo é o único lugar onde ele
vive** — nenhum prompt seguinte o carregará.

---

## 9. O que NÃO fazer

- Não instale nada, nem o SDK do Stripe.
- Não apague `node_modules`.
- Não escreva na conta Stripe **live** — nem Payment Link.
- Não afrouxe `SEM_ORIGEM`, `PLATAFORMA`, `SEM_ASSINATURA` nem `RETENCAO`.
  **As Fases E a K acrescentaram uma rota destrutiva, cinco suítes, quatro
  módulos de medição e três extensões de varredura sem tocar em nenhum dos
  cinco conjuntos** — é o precedente.
- **Não amanse o recíproco de `multiassinante.test.mjs`.**
- Não confie no redirect do checkout como prova de pagamento.
- **Não afrouxe `registrar_`.**
- **Não normalize identificador de tenant.** Recuse. ⚠️ Não vale para o header
  `Host`, insensível a caixa por especificação.
- **Não inverta a ordem de `restaurarTenant`**, e não remova a guarda de
  pertencimento por caminho.
- **Não faça a migração da frota abortar no primeiro erro**, e não faça lista
  vazia responder sucesso.
- **Não troque o default de `varrerRetencao` para `aplicar: true`.**
- **Não ponha `migrar:frota`, `retencao:varrer` nem `assinante:excluir` no
  entrypoint do container.**
- **Não implemente agendador dentro do processo** — vale inclusive para o
  alarme de cron da §5.4/B3.
- **Não deixe o `tenant` do corpo escolher o alvo de nada.**
- **Não importe `provisionar.mjs`, `manutencao.mjs` nem `app.mjs` de dentro de
  `http/`, `core/`, `dominio/`, `importadores/`.**
- **Não classifique um erro por quem o escreveu.** A divisão é de destinatário.
  E **não acrescente classe de erro sem pôr o nome num dos dois conjuntos.**
- **Não monte um segundo corpo de erro em `src/http/`.** Use `corpoDoErro` —
  vale especialmente para a L.3.
- **Não colapse `CONFIRMACAO_EXCLUSAO` e `CONFIRMACAO_EXCLUSAO_OPERADOR`.**
- **Não crie tabela de auditoria da exclusão.**
- **Não sabote arquivo não versionado.** Commite antes.
- **Não reafirme, num arquivo novo, uma propriedade que já tem portão dono** —
  vale para a L.1 e a L.3, que reaproveitam `varrer()` justamente por isto.
- **Não ponha caminho de disco numa resposta sem passar por `caminhoVisivel`.**
- **Não escreva `caminhoVisivel` como `modo !== HOSPEDADO`.**
- **Não esconda um campo tirando-o da resposta.** `null` diz "não é para você
  ver"; ausente diz "servidor antigo".
- **Não troque tudo para 500 na resolução de tenant.**
- **Não reescreva a tabela de suítes do README à mão sem manter a bijeção.**
- **Não torne o relato de exclusão silenciável**, e não o mova para o stdout.
- **Não crie política de despejo sem o número de LINUX** (§4.C item C2).
- **Não escreva `rede.endereco` como o literal `'0.0.0.0'` em `api.mjs`.**
- **Não presuma que "posicional" e "flag" se comportam igual sob `npm run` sem
  `--`** (armadilha 39).
- **Não escreva "nenhum outro comando faz X" sem o `grep` rodado antes** (40).
- **Não trate uma contagem escrita num PROMPT como fato** (44).
- **Não fabrique-e-revisite uma rota de CRIAÇÃO como se fosse idempotente** (43).
- **Não confie que uma lista de exclusões com motivo por categoria está
  completa** (45) — vale nominalmente para a L.2, cuja lista herdada é
  HIPÓTESE.
- **Não rotule uma chamada nova com nome descritivo diferente quando ela
  reaproveita rota já contada** (46).
- 🆕 **Não feche uma contagem decomposta pela subtração.** Recalcule cada fatia
  a partir do inventário — o complemento bate mesmo com a atribuição errada (47).
- 🆕 **Não concatene anotação na chave de identidade de uma lista de
  cobertura.** Campo separado (48).
- 🆕 **Não escreva portão de contagem como piso (`>=`), e não considere fechada
  uma classe cujo achado foi corrigido à mão** (49).
- **Não chame `DELETE /api/assinante` (nem qualquer operação irreversível da
  regra 7) dentro de uma ferramenta de medição sem que seja a ÚLTIMA chamada,
  sobre entidade criada só para aquela medição, e com o mecanismo já provado
  por outro teste no mesmo SO.**
- Não reimplemente o descarte de evento fora de ordem: `definirEstado` já o faz.
- Não converta o app para `async` "de passagem".
- Não invente número de negócio. Graça (3), retenção (90), tolerância de replay
  (300 s) e limite do webhook (256 KB) estão decididos; o resto, **pergunte**.
- Não amanse portão para fechar tarefa — e se achar que o portão está errado,
  **meça antes**.
- **Não escreva portão para uma mudança que não é defeito**, e **não conclua que
  uma sabotagem que passou é inofensiva** sem responder as TRÊS perguntas: *a
  sabotagem aplicou?* (37), *o que isto passa a permitir?* (22) e *o que isto
  impede a suíte de pegar?* (26).

---

## 10. ⛔ ÚLTIMA TAREFA — o fechamento, não o próximo prompt

**Esta é a última fase de implementação prevista. Não escreva
`PROMPT-SAAS-FASE-M.md`** — a cadeia de prompts existe para carregar terreno
entre sessões, e a §4 deste documento é o terreno inteiro. Continuá-la por
inércia é o que transformou quatro fases de assinaturas em onze.

No lugar dele, entregue **dois** documentos:

1. **`docs/promocao-live.md`** (item L.7) — o checklist humano consolidado, o
   entregável final do projeto;
2. **`docs/estado-final.md`** — o fechamento, com:
   - o estado medido: `npm test`, `git log --oneline -12`, os sete conjuntos, a
     saída das varreduras, contagem de ADRs, suítes e migrations;
   - **a §4 deste documento percorrida item a item**, cada um com destino final:
     feito nesta fase / não fazível, com o bloqueio nomeado / decidido como
     não-objetivo, com o ADR que o registra;
   - as armadilhas 1 a 49 mais as novas, como está na §3.1 — porque depois desta
     fase elas não têm outro lar;
   - **o que abriria uma fase nova**, e só isso: as condições concretas
     (aparecer ambiente Linux; aparecer cliente real; aparecer leitor de dinheiro
     do Stripe). Não uma lista de desejos.

⚠️ **Escreva os dois contra o que você MEDIU**, não contra o que este documento
previu. A §1.3 deste tem TRÊS itens, e os três só apareceram porque a
verificação prévia rodou **antes** de qualquer implementação — inclusive contra
o código que a fase anterior tinha acabado de commitar.

Se algum item da §4.A ficar por fazer, **ele vai para `docs/estado-final.md` com
o motivo, não para um prompt novo.** Um item nomeado num documento de
fechamento é uma decisão; um item empurrado para a fase seguinte é uma dívida.
