# PROMPT — yFinnance SaaS, Fase H: o que sobrou quando a medição virou hábito

> Execute este documento inteiro, na ordem. Ele é auto-contido: não presuma nada
> que não esteja aqui ou no repositório. **Todo número que ele afirma foi medido
> em 17/08/2026, com o comando ao lado — refaça-os antes de confiar.**
>
> Continuação de `PROMPT-SAAS-FASE-G.md`, cuja Fase G foi executada. O que mudou
> está na §1, e a §1.3 traz **cinco** coisas que a Fase G mediu e que contradizem
> o que se esperava — inclusive **duas premissas do documento anterior que eram
> simplesmente falsas**, um vazamento que tinha o triplo do tamanho descrito, e
> um número herdado que não é reproduzível pelo comando que o acompanhava.

---

## 0. Onde o trabalho parou

O yFinnance (`C:\financas`) é um controle financeiro pessoal, Node >= 22, ESM,
`node:sqlite` + stdlib, **zero dependência NPM**. Ganhou modo hospedado
(ADR-0040), isolou assinantes por instância (ADR-0041), cobra (ADR-0042), tem o
terceiro modelo de ameaça registrado (ADR-0043), opera com N clientes dentro
(ADR-0044, ADR-0045), cumpre a promessa dos 90 dias (ADR-0046), registra o que
decidiu não automatizar (ADR-0047), classifica o corpo de um erro por
destinatário (ADR-0048), e agora **para de entregar a estrutura do volume numa
resposta que deu certo, chama erro de disco de erro de disco, tem uma tabela de
suítes que não envelhece calada, e escreve que vai apagar antes de apagar**
(ADR-0049).

**Branch:** `saas/stripe-assinaturas`.

```bash
git log --oneline master..HEAD | head -8
```

```
a2117b8 docs(adr): ADR-0049 — o caminho num 200, o status de um erro de disco, a tabela derivada e o relato antes do ato
72590b4 chore(infra): o DESCRITOR por assinante aberto passa a ser medido (G.5)
242b3f9 feat(retencao): o relato ANTECEDE a exclusao, e nao pode ser calado (G.3)
f91638c docs(readme): a tabela de suites vira DERIVADA, com portao de bijecao (G.4)
3ffd4ab fix(http): erro de DISCO na resolucao de tenant vale 500, nao 404 (G.2)
f617e75 fix(http): o caminho absoluto do volume para de sair em resposta de SUCESSO (G.1)
d373e1f docs: prompt da Fase G — o que a medicao encontrou depois de tudo rodar
c7ad8ba docs(adr): ADR-0048 — o corpo do erro, as camadas, e a exclusao que um humano faz
```

---

## 1. O que a Fase G mediu, e o que ela mudou

### 1.1 Baseline atual

```bash
npm test
# ℹ tests 709 · ℹ pass 708 · ℹ fail 1 · ℹ duration_ms 7620
```

Eram 692/691. A **única** falha continua sendo ambiental:
`tests/local.test.mjs`, o portão que exige ausência de `node_modules`.

⚠️ **O dono autorizou apagar e o `rm -rf` foi NEGADO na camada de permissão, em
sete sessões seguidas.** Não insista. Reporte a falha e siga — ela não é sua.

```bash
node -e "const p=require('./package.json');console.log(p.dependencies,p.devDependencies)"
# {} {}
```

`dependencies` e `devDependencies` vazios continuam sendo Definition of Done.

```bash
ls tests/*.test.mjs | wc -l          # 46 (eram 44)
ls src/migrations | wc -l            # 13 (inalterado)
ls src/migrations-assinantes | wc -l # 2  (inalterado)
ls src/ferramentas/*.mjs | wc -l     # 7  (inalterado)
ls infra/*.mjs | wc -l               # 4  (eram 3)
grep -c "^## ADR-" docs/decisoes.md  # 49 (eram 48)
```

⚠️ **A Fase G também não criou migration nenhuma**, e é a terceira fase seguida
sem criar. Isso é medição, não esquecimento: nenhuma das cinco decisões do
ADR-0049 precisa de schema, e o ADR-0048 §3 já tinha decidido que a exclusão
**não** ganha tabela de auditoria.

### 1.2 O que existe agora e não existia

| | |
|---|---|
| `core/modo.mjs#caminhoVisivel` | o **único** caminho pelo qual um caminho de disco chega a uma resposta |
| `rotas.mjs#statusDoErro` | o status do erro, pelo discriminante do corpo (`ERROS_DO_CLIENTE`) |
| `infra/medir-caminhos-resposta.mjs` | a varredura de runtime: quantas rotas devolvem o caminho do volume |
| `infra/medir-frota.mjs#contarDescritores` | descritores por assinante aberto — **repetível**, e `null` onde não sabe medir |
| `manutencao.mjs` — relato antecipado | `APAGANDO <tenant>` no **stderr**, antes do ato, e **não silenciável** |
| `tests/vazamento-caminho.test.mjs` | 7 casos — 2 de varredura (hospedado E local), 2 estáticos |
| `tests/status-erro.test.mjs` | 7 casos — 3 de unidade, 4 pela porta |
| `local.test.mjs` — bijeção do README | a tabela de suítes ganhou dono |
| `docs/decisoes.md` | **ADR-0049** (as cinco decisões da Fase G) |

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

⚠️ **NENHUM dos sete conjuntos mudou de tamanho na Fase G**, pelo quarto documento
seguido para os cinco de rota e pelo primeiro para os dois de erro. A Fase G
acrescentou duas suítes, dois módulos de medição e cinco decisões **sem tocar em
nenhum deles**. É o precedente que a §9 cobra.

```bash
node -e "import('./src/http/api.mjs').then(m=>console.log('ROTAS:',m.ROTAS.length))"
# ROTAS: 91    (inalterado — a Fase G não acrescentou rota nenhuma)

node -e "import('./src/core/modo.mjs').then(m=>console.log(Object.keys(m).join(' ')))"
# ErroDeConfiguracao HOSPEDADO LOCAL SEGREDO_MINIMO caminhoVisivel configHospedado
# ehHospedado lerModo origensHospedadas

node -e "console.log(Object.keys(require('./package.json').scripts).join(' '))"
# iniciar iniciar:sem-navegador iniciar:hospedado backup migrar:frota
# restaurar:tenant retencao:varrer assinantes:contar assinante:excluir test test:verboso

node infra/medir-alcance-fs.mjs | tail -2
# rotas declaradas em api.mjs: 91
# rotas que ALCANÇAM fs: 15

node infra/medir-caminhos-resposta.mjs
# === modo hospedado ===
#   GET sem parâmetro (VARRIDAS): 34
#   GET com :parâmetro (NÃO varridas): 7
#   não-GET (NÃO varridas): 50
# rotas que devolvem o CAMINHO ABSOLUTO do volume: 0
# === modo local ===
# rotas que devolvem o CAMINHO ABSOLUTO do volume: 3
#   - /api/estado
#   - /api/importar/arquivos
#   - /api/assistente
```

### 1.3 ⛔ Cinco coisas que a Fase G mediu, e que contradizem o esperado

Esta seção é a mais valiosa deste documento. Leia antes de agir sobre qualquer
linha herdada.

**(a) O vazamento de caminho em resposta de sucesso tinha TRÊS rotas, não uma — e
a que ninguém conhecia é a que entrega o volume inteiro.** O
`PROMPT-SAAS-FASE-G.md §4.2` item 1 nomeava `GET /api/importar/arquivos`, com o
`grep` que o achava, e o item 3 declarava honestamente que o resto não tinha sido
buscado. A busca — `infra/medir-caminhos-resposta.mjs`, que sobe servidor de
verdade e faz `GET` nas 34 rotas sem parâmetro — achou:

```
- /api/estado            (banco.caminho E backups.diretorio — DUAS vezes)
- /api/importar/arquivos (diretorio)
- /api/assistente        (dirAnexos)
```

`GET /api/estado` é a rota de diagnóstico, aberta a qualquer titular autenticado,
e entrega a estrutura do volume de uma vez. `GET /api/assistente` é o sítio que
**nenhuma leitura do manipulador acharia**: o campo não é montado ali, é ECOADO
por `assistente.estado`, que recebe `{ dirAnexos }` e o devolve. É a armadilha 31
num terreno novo — contar a FORMA (o que sai na resposta) achou o triplo do que
contar o MECANISMO (quem escreve o campo) teria achado.

**(b) A premissa da §5.3 era falsa: as duas varreduras JÁ relatam linha a linha,
e um `grep` pelo nome do método não as vê.** O item 4 da §4.2 afirmava que
`varrerRetencao` e `migrarTenants` *"seguem relatando só no fim"*, e a §5.3 pedia
decidir onde o relato incremental cai — decisão que três documentos adiaram.
Medido antes de escrever a primeira linha:

```bash
grep -n "log\[" src/manutencao.mjs
#  91: log[r.erro ? 'erro' : 'info']('frota', `registro: …`)
# 101: log[linha.erro ? 'erro' : 'info']('frota', `${tenant}: …`)
# 437: log[linha.erro ? 'erro' : 'info']('retencao', `${a.tenant}: …`)
```

As duas já relatam dentro do laço, e no destino exato que a §5.3 chutava como
provável. A decisão que ninguém tomava estava tomada no código desde sempre, e
ficou invisível porque a chamada é por **acesso computado** — `grep "log.info"`
devolve zero. É a armadilha 36. O que faltava de verdade era a ORDEM, e essa
sim virou código.

**(c) Um número herdado COM comando ao lado não é reproduzível pelo comando.** A
armadilha 27 do documento anterior afirmava que a varredura de `cron` em `src/`
*"continua em 2, as duas comentário"*. Hoje:

```bash
grep -rn "cron" src/ | wc -l          # 19
grep -rnw "cron" src/ | wc -l         # 1
```

Os 18 restantes são `sincronização`, `sincronizar`, `assíncrono`, `síncrono` — o
termo da varredura é **substring de uma palavra comum em português**. Não é o
código que mudou: é o comando que nunca mediu o que dizia medir. É a armadilha
38, e ela invalida a forma como três documentos vinham conferindo essa ausência.

**(d) A armadilha 27 disparou pela TERCEIRA vez, e desta vez dentro do mesmo
commit.** O portão estático do relato antecipado exige que a linha `APAGANDO`
não esteja dentro de um `if (!silencioso)`. Ele reprovou contra o código
**correto**: o bloco de comentário que explica *por que* o relato não pode
obedecer `silencioso` contém a palavra três vezes. Não houve intervalo entre
escrever a prosa e ela poluir a varredura — foi imediato. O recorte agora tira
comentário antes de varrer.

**(e) Uma sabotagem que "passa" pode não ter sido aplicada, e o shell não avisa.**
A sabotagem que movia o relato para depois do ato passou com a suíte verde, o que
seria leitura de "portão cego" pela armadilha 22. Não era: o `node -e "…"` com
`${a.tenant}` dentro de aspas duplas teve o `$` expandido pelo **bash** antes de
o node ver, o `replace` não casou, e nada foi sabotado. Só refazendo por arquivo
de script a sabotagem aplicou e o portão reprovou. É a armadilha 37 — irmã da
32, e com o mesmo remédio: **confira que a sabotagem APLICOU antes de interpretar
o resultado dela.**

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
| despejo por pressão de memória | **não implementado**, e agora com os DOIS números (`ADR-0045 §4`, `ADR-0049 §5`) |
| agendador dentro do processo | **não existe e não vai existir** (`ADR-0047 §1`) |
| varredura de retenção | **seca por default**; `--aplicar` é obrigatório (`ADR-0046 §2`) |
| `forcar` no caminho da varredura | **nunca** — portão ESTÁTICO (`ADR-0046 §3`) |
| métricas da frota | **comando**, não rota (`ADR-0047 §2`) |
| exclusão a pedido do titular | **rota `DELETE`** com frase + `tenant` no corpo (`ADR-0047 §3`) |
| rotação do webhook | **lista** em `STRIPE_WEBHOOK_SECRET` (`ADR-0047 §4`) |
| `migrar:frota` no container | **fora do entrypoint** (`ADR-0047 §5`) |
| corpo de um erro | classificado por **DESTINATÁRIO**, não por autoria (`ADR-0048 §1`) |
| `tipo` no corpo de erro acidental | **genérico** (`'ErroInterno'`) (`ADR-0048 §1`) |
| camada × ponto de entrada | regra de **camada**, não blocklist de nomes (`ADR-0048 §2`) |
| `ferramentas/` | é **ponto de entrada**, não camada (`ADR-0048 §2`) |
| exclusão manual | **comando** com 3 barreiras; alvo posicional obrigatório (`ADR-0048 §3`) |
| as duas frases de confirmação | **diferentes de propósito** (`ADR-0048 §3`) |
| registro de auditoria da exclusão | **NÃO existe, e não vai existir** (`ADR-0048 §3`) |
| **caminho de disco numa resposta** | por **DESTINATÁRIO**; `caminhoVisivel` é o único portal (`ADR-0049 §1`) |
| **`caminhoVisivel` falha fechado** | tudo que não é `LOCAL` **exato** esconde — oposto de `lerModo` (`ADR-0049 §1`) |
| **campo escondido vira `null`** | nunca ausente: `null` ≠ `undefined` para a tela (`ADR-0049 §1`) |
| **status de um erro** | mesmo discriminante do corpo — `ERROS_DO_CLIENTE` (`ADR-0049 §2`) |
| **erro do operador com 4xx colado** | **500 assim mesmo**; só um 5xx próprio sobrevive (`ADR-0049 §2`) |
| **tabela de suítes do README** | **derivada**, com bijeção nos dois sentidos (`ADR-0049 §3`) |
| **relato de exclusão** | **ANTES** do ato, no **stderr**, e **não silenciável** (`ADR-0049 §4`) |
| **relato antecipado em `migrarTenants`** | **não existe, de propósito** — migrar é transacional (`ADR-0049 §4`) |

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
     — apaga **N** assinantes numa chamada. **Rode sempre o modo seco primeiro**.
     Desde a Fase G ela escreve `APAGANDO <tenant>` no stderr **antes** de cada
     exclusão, e essa linha é o único registro que sobra;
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
   falhando não é portão. Na Fase G isso rodou **12 sabotagens**, e uma delas
   ensinou que uma sabotagem pode não ter sido APLICADA (armadilha 37).
   ⛔ **COMMITE ANTES DE SABOTAR** (armadilha 32), e **confira que a sabotagem
   entrou no arquivo** antes de interpretar o resultado (armadilha 37).
4. **Escreva o teste contra a FONTE** (README, ADR, schema, doc do Stripe), nunca
   copiando o valor que o código produz hoje.
5. **Não amanse o portão.** Se um teste reprova depois da sua mudança, a hipótese
   default é que o portão está certo. **Se for o teste que está errado, prove
   com uma medição antes de mudá-lo** — ver armadilhas 8, 13, 20, 29 e 33.
6. Um defeito = um commit. Achado novo vira backlog, não anexo.
7. Ao fim de **cada** tarefa: `npm test`, **saída colada**, toda falha explicada.
8. ⚠️ **Comece pela varredura, não pela correção, sempre que o defeito for de
   CLASSE** ("caminho absoluto numa resposta", "erro classificado errado"). A
   Fase G tinha um caso conhecido e achou três; a Fase F tinha um sítio conhecido
   e achou dois. O portão que dimensiona o defeito vale mais que a correção do
   caso que você já conhece.

### 3.1 Armadilhas medidas — 1 a 5 da Fase A, 6 a 12 da B, 13 a 18 da C, 19 a 25 da D, 26 a 29 da E, 30 a 33 da F, **34 a 38 da G**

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
    ADR-0048 e o ADR-0049 entraram em `docs/decisoes.md`, com a acentuação
    íntegra nos dois.
13. **Uma sabotagem que passa nem sempre é portão cego — às vezes ela não é
    defeito.** *Discriminante:* ver as armadilhas 22, 26 e **37**.
14. **Uma guarda pode ser INERTE porque a outra metade da condição já é falsa.**
15. **Alargar uma camada de segurança sem alargar a irmã dela.** Ao alargar uma
    allowlist, `grep` pelo CONCEITO, não pelo nome da função que você editou.
16. **Teste de comportamento não vê canal lateral de tempo.**
17. **O portão de URL externa audita COMENTÁRIO, e às vezes quem cede é a prosa.**
18. **Fixture que compartilha estado entre casos mede a ORDEM DE EXECUÇÃO.**
19. **Uma fixture montada por caso pode medir a si mesma.** Quando o defeito
    aponta para algo que a fixture fabricou, suspeite da fixture primeiro. A Fase
    G pagou isto de novo, e de um jeito novo: um `after()` registrado **de dentro
    do `before()`** roda assim que o `before` termina, e os quatro casos de porta
    reprovaram com `ECONNREFUSED` — apontando para a rede em vez de para o hook.
    Hook de suíte vai no TOPO do arquivo.
20. **O recíproco escrito à mão pode reprovar com razão e medir a coisa errada.**
    Pergunte *"o que este nome SIGNIFICA?"* antes de *"o que conserto no código?"*.
21. **Um erro pode escapar sem a palavra que o identifica.** Em operação
    destrutiva, o texto do erro é parte da garantia.
22. **Uma sabotagem que passa pode ser um defeito real que nenhum caso mede.**
    A pergunta é *"o que exatamente isto passa a permitir?"*.
23. **Uma decisão escrita num arquivo pode ser contrariada noutro.** A Fase G
    achou isto no README: duas linhas do Definition of Done ainda diziam
    *"nenhuma URL externa fora de `pluggy-api.mjs`"* — arquivo que não existe —,
    contra a lista fechada de três saídas que vale hoje.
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
    ⚠️ **Três ocorrências medidas, e a terceira foi imediata.** Na Fase F,
    `grep -rn "forcar" src/ferramentas/` foi de 0 para 4, três delas prosa. Na
    Fase G, o portão estático do relato antecipado reprovou contra o código
    **correto**, porque o comentário que explica *por que* o relato não obedece
    `silencioso` contém a palavra três vezes — sem intervalo nenhum entre
    escrever a prosa e ela poluir a varredura. **Releia o que a varredura ACHOU,
    nunca só quantas linhas ela devolveu**, e recorte comentário antes de varrer
    código.
28. **`filter(Boolean)` não filtra espaço, e o custo é trocar de QUEM é a culpa.**
    Em toda lista vinda de ambiente, `trim` ANTES de `filter`, e teste a entrada
    invisível — não só a vazia.
29. **Quem responde pode ser uma camada acima da que você está testando, e aí a
    MENSAGEM não é contrato.** Em rota nova, afirme o STATUS.
30. **A allowlist de "erro deliberado" não é a allowlist de "mensagem segura":
    um erro pode ser escrito pelo app E carregar o caminho do servidor.**
    Classifique por DESTINATÁRIO (quem lê), nunca por PROCEDÊNCIA (quem escreveu)
    — e leia a mensagem real de cada classe antes de confiar na classe.
31. **O `grep` que acha o sítio de um vazamento não é o `grep` do mecanismo.**
    Para vazamento, conte a FORMA (quem monta a resposta), não o MECANISMO (quem
    captura) — e escreva esse portão ANTES da correção, porque é ele que
    dimensiona o defeito. ⚠️ A Fase G confirmou de novo, e com fator 3: um
    portão de runtime que olhava a RESPOSTA achou três rotas onde a leitura dos
    manipuladores achava uma.
32. **Sabotar arquivo NÃO VERSIONADO empilha as sabotagens em silêncio, e as
    contagens viram soma de defeitos em vez de medição.** **COMMITE ANTES DE
    SABOTAR.** Se não puder, restaure por edição inversa explícita e confira
    VERDE entre cada sabotagem — uma restauração não conferida não é restauração.
33. **Uma segunda afirmação da mesma propriedade não envelhece calada: ela nasce
    errada — e mais frouxa teria nascido VERDE.** Uma propriedade tem UM portão.
    Os outros arquivos afirmam o RECÍPROCO — nunca a mesma coisa por outro
    caminho. ⚠️ O par de portões da §5.1 da Fase G é o modelo do que **é**
    recíproco: a varredura de runtime vê o eco indireto e só alcança 34 das 91
    rotas; o portão estático alcança as 91 e não vê o eco. Cada metade cobre o
    ponto cego da outra, e as duas dizem isso no próprio texto.

34. 🆕 **`ROTAS` tem DUAS FORMAS, e qual delas você recebe depende de quem foi
    importado antes.** `rotas.mjs` chama `compilarRotas()` no topo, e ela TROCA
    `caminho` de string por `RegExp` nas rotas paramétricas, guardando o texto em
    `padraoOriginal`. Importar `api.mjs` sozinho devolve strings; importar
    qualquer coisa que puxe `app.mjs` devolve a forma compilada. *Revelado por:*
    `TypeError: r.caminho.includes is not a function`, numa medição que rodava
    perfeitamente enquanto não importava o app. **Estrutura exportada que um
    efeito de topo MUTA não tem uma forma — tem duas, e a sua depende da ordem de
    import. Trate `typeof` como parte do contrato, não como paranoia.**

35. 🆕 **`-m @'…'@` é here-string do PowerShell, e a ferramenta de shell é o
    Bash: o commit sai com `@` como ASSUNTO.** O corpo chega íntegro, o `git`
    não reclama, e `git log --oneline` passa a mostrar `@ fix(http): …`. Dois
    commits saíram assim antes de alguém olhar o log de uma linha. *Revelado
    por:* `git log --oneline -1`. **Mensagem de commit com mais de uma linha vai
    por `-F <arquivo>`, nunca por here-string — e confira com `git log --oneline`
    depois, porque o modo de falha é silencioso e só aparece na primeira linha.**

36. 🆕 **Um `grep` pelo nome do método não vê chamada por ACESSO COMPUTADO, e
    três documentos seguidos concluíram "não existe" a partir disso.**
    `grep "log.info" src/manutencao.mjs` devolve o relato incremental que existe
    desde sempre? Não: as chamadas são `log[linha.erro ? 'erro' : 'info'](…)`. A
    §5.3 da Fase G pedia decidir onde o relato incremental cai, e ele já caía
    exatamente onde ela chutava. *Revelado por:* `grep -n "log\[" src/manutencao.mjs`,
    rodado por desconfiança antes de escrever código. **Ao concluir que uma
    capacidade não existe, varra pelo OBJETO (`log[`, `obj[`), não só pelo nome
    do método — e prefira importar o módulo e olhar o que ele faz.**

37. 🆕 **Uma sabotagem pode não ter sido APLICADA, e o verde resultante é lido
    como portão cego.** A sabotagem que movia o relato para depois do ato passou
    com a suíte verde. Não era portão cego: o `node -e "…"` continha
    `${a.tenant}` dentro de aspas duplas, o **bash** expandiu o `$` antes de o
    node ver, o `replace` não casou, e o arquivo não mudou. Refeita por arquivo
    de script, ela reprovou na hora. *Revelado por:* `grep` no arquivo depois de
    sabotar, procurando a linha que deveria ter se movido. **Antes de responder
    as perguntas das armadilhas 22 e 26, responda a mais barata: *a sabotagem
    entrou no arquivo?* Imprima a diferença, ou faça o script imprimir o que
    trocou.**

38. 🆕 **Um número herdado COM comando ao lado pode não ser reproduzível pelo
    comando — porque o termo da varredura é substring de uma palavra comum.**
    Três documentos afirmaram que `grep -rn "cron" src/` devolvia 2, "as duas
    comentário". Hoje devolve **19**, e 18 são `sincronização`, `sincronizar`,
    `assíncrono`, `síncrono`. O código não mudou: o comando nunca mediu o que
    dizia medir. *Revelado por:* `grep -rnw` ao lado do `grep -rn`, e olhar o que
    casou. **Em português, varra com `-w` toda vez que o termo for curto —
    `cron`, `ia`, `db`, `log`, `id` são todos substring de palavra frequente. E
    reconfira número herdado mesmo quando ele vem com o comando: o comando é a
    afirmação, não a prova.**

---

## 4. O terreno da Fase H, medido

### 4.1 O que a Fase G entregou e você vai consumir

- `caminhoVisivel(modo, caminho)` de `core/modo.mjs` — o **único** portal de
  caminho de disco para uma resposta. `LOCAL` revela, todo o resto esconde, e o
  escondido é `null` e não campo ausente;
- `statusDoErro(e, padrao)` de `http/rotas.mjs` — o status pelo mesmo
  discriminante do corpo. ⛔ **Classe de erro nova sem destinatário continua
  reprovando a suíte**, agora por dois portões em vez de um;
- `infra/medir-caminhos-resposta.mjs` — sobe servidor nos DOIS modos e conta
  quantas respostas 2xx carregam a raiz do volume. Exporta `varrer`,
  `contemCaminho` e `rotasVarridas`, que `tests/vazamento-caminho.test.mjs` usa;
- `infra/medir-frota.mjs` — agora com `descritores antes → depois` e
  `por assinante aberto (descritor)`. `null` onde não sabe medir;
- o relato antecipado de `varrerRetencao`, no stderr, não silenciável;
- a bijeção README ↔ `tests/` em `local.test.mjs`: **suíte nova sem linha na
  tabela do README reprova `npm test`**;
- e o que já existia: `corpoDoErro`, `ERROS_DO_CLIENTE` (10), `ERROS_DO_OPERADOR`
  (5), `descreverExclusao`, `CONFIRMACAO_EXCLUSAO_OPERADOR`, `varrerRetencao`,
  `contarAssinantes`, `migrarTenants`, `restaurarTenant`, `excluirAssinante`,
  `montarExportacao`, `criarResolvedor`, `fecharTenant`, `aplicarEvento`,
  `temAcesso`, `retencaoVencida`, `provisionarAssinante`, `verificarAssinatura`,
  `stripe.chamar`, `criarServidor({ buscarStripe })`.

### 4.2 ⛔ O que a Fase G NÃO fez, e você não pode presumir

Separado em **não corrigido** (com o comando que o acha) e **não buscado**
(ausência de achado é ausência de busca).

**Não corrigido — o defeito é conhecido e tem comando:**

1. **`GET /api/estado` mente sobre a rede no modo hospedado.**
   ```bash
   grep -n "somenteLoopback: true" src/http/api.mjs   # 1 resultado
   ```
   O corpo diz `rede: { endereco: '127.0.0.1', porta, somenteLoopback: true }`
   **cravado**, mesmo quando o processo escuta em `0.0.0.0`. Encontrado ao
   corrigir os caminhos da mesma rota e **não corrigido**: é campo de
   diagnóstico, não de segurança, e mudá-lo é decisão de contrato de tela que
   ninguém tomou. Mas é uma afirmação falsa numa resposta, e a §2.4 do prompt
   anterior chamava isso de "decisão contrariada noutro arquivo" (armadilha 23).
2. **`assinante:excluir` continua sem ser exercido pelo `npm run`.** Os 14 casos
   executam o `.mjs` direto; há caso estático para o script do `package.json`,
   mas ele lê texto e não executa o npm. Vale para os outros seis comandos.
3. **Nada verifica que o pipeline real chama `migrar:frota`.**
   `tests/deploy.test.mjs` lê texto — não constrói imagem, não sobe container.

**Não buscado — ausência de achado aqui é ausência de busca:**

4. **Rota com `:parâmetro` (7) e rota de mutação (50) nunca foram varridas quanto
   a caminho absoluto.** `infra/medir-caminhos-resposta.mjs` visita **34** das
   91, e diz isso na saída. Fabricar id válido por rota mediria a fixture; três
   das rotas de mutação são destrutivas. **34 de 91 é o que existe.**
5. **Nenhuma resposta foi auditada quanto a OUTRO dado de infraestrutura** —
   versão de Node, versão do SQLite, plataforma, arquitetura, nome de host. `GET
   /api/estado` devolve os cinco primeiros hoje, e ninguém decidiu se isso é
   reconhecimento barato do outro lado.
6. **O corpo de erro de uma resposta de MUTAÇÃO nunca foi varrido em runtime.**
   `tests/vazamento-erro.test.mjs` mede caminhos escolhidos, não uma varredura.
7. **Descritor de arquivo agora tem número (5,00 por assinante, Windows), mas
   NÃO em Linux.** `contarDescritores` lê `/proc/self/fd` lá e ninguém rodou. O
   número que decide `ulimit` de container é o de Linux, não o de Windows.
8. **Interrupção no meio da importação em massa**, não medida.
9. **Nenhum valor de dinheiro vindo do Stripe é lido pelo app**, e `paraCentavos`
   continua recusando `number`. Nada mudou, e nada foi buscado.

### 4.3 O que a Fase G FEZ e o documento anterior previa diferente

- a §5.1 previa "um caso vivo"; eram **três** (§1.3a);
- a §5.3 previa uma decisão a tomar; ela **já estava tomada no código** (§1.3b),
  e o que faltava era outra coisa (a ordem do relato);
- a §5.5 previa que o descritor pudesse ser a restrição; **é a memória** que
  morde primeiro (`ADR-0049 §5`), e o ADR-0045 §4 sai da Fase G sem mudança.

---

## 5. FASE H — o que sobrou

### 5.1 A resposta de diagnóstico que mente sobre a rede `[P1]`

`GET /api/estado` crava `somenteLoopback: true` (§4.2 item 1). No modo hospedado
é falso, e é a mesma rota que a Fase G acabou de sanear.

- ⚠️ **não é a mesma decisão do ADR-0049 §1.** Lá o campo é escondido porque o
  destinatário não pode vê-lo; aqui o campo é **errado**, e escondê-lo não o
  conserta. As duas saídas honestas são dizer a verdade (`ctx.modo` já está no
  contexto) ou tirar o campo;
- meça o consumidor em `src/web/` antes de mudar o contrato — a Fase G teve de
  ajustar três sítios em `telas.js` por causa disso.

### 5.2 A varredura de caminho nas 57 rotas que ela não alcança `[P1]`

`infra/medir-caminhos-resposta.mjs` visita 34 das 91 (§4.2 item 4).

- as 7 paramétricas são baratas: bastam ids fabricados pela própria fixture, e o
  risco da armadilha 19 é aceitável se o caso afirmar o denominador;
- as 50 de mutação são o problema real, e **três são destrutivas**. Uma varredura
  que escreve mede o efeito dela mesma;
- ⚠️ **não presuma que o resultado é zero.** A Fase G achou três em 34 quando o
  documento anterior conhecia uma. O número é o produto, não a correção.

### 5.3 Um teste que exerça os `npm run` de verdade `[P2]`

§4.2 item 2. Sete comandos, e os testes chamam os `.mjs` direto.

⚠️ O valor está no que só o `npm run` quebra: `package.json` apontando para
arquivo que sumiu, `--` engolido pelo npm antes de chegar no `process.argv`,
código de saída que o npm reescreve. **Um caso por comando é caro e repetitivo;
um caso que roda os sete e afirma só o código de saída do modo seco talvez
cubra o que importa.** Decida com uma medição, não por simetria.

### 5.4 O descritor em Linux `[P2]`

§4.2 item 7. `contarDescritores` já sabe ler `/proc/self/fd`; ninguém rodou lá.

⚠️ O número de Windows (5,00) **não** serve para dimensionar `ulimit -n` de
container. E o resultado pode inverter a conclusão do `ADR-0049 §5` — se em Linux
forem 2 por assinante, a memória segue mordendo primeiro; se forem 12, não.

### 5.5 Outro dado de infraestrutura em resposta `[P2]`

§4.2 item 5. Versão de Node, versão do SQLite, plataforma e arquitetura saem em
`GET /api/estado`.

⚠️ **Isto pode não ser defeito** (armadilha 13). Versão de runtime é
reconhecimento barato para quem procura CVE, e é também o primeiro campo que
alguém pede num chamado de suporte. A decisão é de destinatário, como as duas
anteriores — e se a resposta for "fica", ela merece uma linha de ADR dizendo por
quê, não o silêncio de hoje.

### 5.6 Dinheiro vindo do Stripe `[P2]`

Ainda sem leitor. Se aparecer, unidade menor inteira casa com centavos, moeda
**explícita**, e `paraCentavos` continua recusando `number`.

---

## 6. FASE I — o que fica para depois

1. **Interrupção no meio da importação em massa**, não medida.
2. **Múltiplas réplicas.** Todo o desenho pressupõe **um** processo por volume.
   Duas réplicas sobre o mesmo SQLite é outra arquitetura, não um ajuste.
3. **Papéis e escopos dentro de um assinante.** Hoje é um usuário por banco, por
   desenho (`ADR-0043 §4`).
4. **Um alarme para "o cron nunca foi configurado".** Hoje nada avisa
   (`ADR-0047 §1`), e a única evidência é alguém rodar `assinantes:contar`.
5. **Um portão que construa a imagem e suba o container** (§4.2 item 3).

---

## 7. FASE H — verificação executável

Não declare nada pronto por inspeção. Execute e **cole**.

```bash
npm test    # 709 hoje; 708 passam; a 1 falha é a ambiental da §1.1
```

**Não use lista curada de portões.** `npm test` é `node --test`, que descobre os
**46** arquivos de `tests/` sozinho — é a enumeração, e é ela que vale.

Os da Fase G, que têm de continuar verdes — **todos vistos reprovando em
17/08/2026, com a contagem ao lado**:

- [ ] `caminhoVisivel` sempre revelando → `vazamento-caminho` cai em 2
- [ ] `caminhoVisivel` com `!== HOSPEDADO` em vez de `=== LOCAL` → cai em **1**
- [ ] `/api/assistente` voltando a ecoar o caminho cru → cai em 2 (a varredura de
      runtime **e** a contagem estática de usos; o portão estático de campo cru
      NÃO o pega, e diz isso)
- [ ] `caminhoVisivel` escondendo de todo mundo → cai em 2, um deles o lado LOCAL
- [ ] a varredura passando a visitar zero rotas → cai em 3
- [ ] o sítio de tenant voltando a `e.status ?? 404` → `status-erro` cai em 2
- [ ] `statusDoErro` obedecendo qualquer status colado → cai em 1
- [ ] `statusDoErro` mandando 500 em tudo → cai em 3
- [ ] uma suíte sumindo da tabela do README → `local.test.mjs` cai em 1 (+1 ambiental)
- [ ] linha no README para suíte inexistente → cai em 1 (+1 ambiental)
- [ ] o relato de exclusão passando para DEPOIS do ato → `retencao-varredura` cai em 1
- [ ] o relato virando `log.info` (stdout) → cai em 2

Os das fases anteriores, reconferidos em 17/08/2026 (Fase F) e antes:

- [ ] `corpoDoErro` devolvendo sempre `e.message` → `vazamento-erro` cai em 2
- [ ] `ERROS_DO_CLIENTE` ignorado (só `status` decide) → cai em 2
- [ ] `import` estático `http/api.mjs -> ../provisionar.mjs` → `camadas` cai em 2
- [ ] `import()` DINÂMICO com literal em `http/tenants.mjs` → cai em 2
- [ ] o default de `assinante:excluir` deixando de ser seco → `exclusao-manual` cai em 3
- [ ] `CONFIRMACAO_EXCLUSAO_OPERADOR` colapsando na do titular → cai em 2
- [ ] o e-mail voltando à saída do comando → cai em 1
- [ ] filtro da varredura removido, sem `forcar` → `retencao-varredura` cai em 4
- [ ] filtro removido **com** `forcar` → cai em **1** (só o portão estático)
- [ ] `aplicar` com default `true` → cai em 2 · `if (aplicar)` neutralizado → 2
- [ ] confirmação do corpo removida → `exclusao.test.mjs` cai em 4
- [ ] `tenant` do CORPO virando o alvo da exclusão → cai em 2
- [ ] `/api/assinante` posta em `SEM_ASSINATURA` → cai em 4
- [ ] `fecharTenant` removido antes do `rmSync` → cai em 4, com `500: EPERM`
- [ ] a rota do webhook voltando a ler `webhookSecret` singular → `rotacao` cai em 1
- [ ] `VOLUME` divergindo de `YF_DIR_DADOS` → `deploy.test.mjs` cai em 1
- [ ] `timingSafeEqual` → `===` no HMAC → `stripe.test.mjs` cai em 1
- [ ] janela de replay removida → `stripe.test.mjs` cai em 3
- [ ] o `customer` do portal vindo do corpo → `portal.test.mjs` cai em 1
- [ ] o e-mail de volta ao log → `observabilidade.test.mjs` cai em 1
- [ ] entitlement removido → `multiassinante.test.mjs` + `exclusao` caem em 6

---

## 8. Definition of Done

### 8.1 Do trabalho

1. `npm test` verde, **exceto** a falha ambiental da §1.1, explicada.
2. `dependencies` e `devDependencies` seguem `{}`.
3. Todo portão novo **visto reprovando** antes de valer — **depois de commitar**
   (armadilha 32) e **conferindo que a sabotagem aplicou** (armadilha 37).
4. Todo número deste documento reconfirmado, ou corrigido com o comando ao lado.
   ⚠️ **Inclusive os que já vêm com comando** — a armadilha 38 mostra que um
   comando pode nunca ter medido o que dizia medir.
5. ADRs escritos **quando o código existir**: **0050** em diante. **0049** já está
   em `docs/decisoes.md` (49 ADRs no total).
6. Nenhum segredo versionado, e nenhuma PII em log **nem em saída de comando**.
7. As **11 regras** do README seguem 11. Se a Fase H acrescentar uma 12ª, **o
   título da seção tem de mudar junto** — ele diz o número.
8. 🆕 **Suíte nova entra na tabela do README no MESMO commit.** A bijeção é
   portão desde a Fase G, e esquecer reprova `npm test` num arquivo que não tem
   nada a ver com a sua mudança.
9. 🆕 **Mensagem de commit multi-linha por `-F <arquivo>`**, e conferida com
   `git log --oneline` (armadilha 35).

### 8.2 O que reportar ao fim

- comando executado, na íntegra, e saída **medida** — não parafraseada;
- toda falha explicada;
- **o que NÃO foi verificado, nomeado**, e separado do que não foi corrigido. A
  §4.2 deste documento é o modelo: ela divide as duas coisas em duas listas com
  título, e a segunda diz na cara que ausência de achado é ausência de busca;
- backlog do que sobrou, priorizado;
- **armadilhas novas**, numeradas a partir da **39**, no formato da §3.1.

### 8.3 Promoção para LIVE — passo humano, fora deste prompt

Não execute. O checklist, com o que a Fase G acrescentou:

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
- [ ] `npm run assinante:excluir` rodado em SECO contra um tenant de teste real,
      com a saída guardada, ANTES de qualquer `--aplicar`. Conferir que a saída
      **não traz e-mail** e que ela basta sozinha para virar registro de chamado
      — porque não sobra registro nenhum no app (`ADR-0048 §3`)
- [ ] provocar um erro de disco numa rota, num deploy real, e conferir que o
      corpo da resposta NÃO traz caminho — e que o log do servidor traz. A
      correção move a informação; se ela sumir dos dois lados, a operação ficou
      cega e ninguém percebe até precisar
- [ ] 🆕 **`GET /api/estado` conferido num deploy hospedado real**, e os dois
      campos de caminho (`banco.caminho`, `backups.diretorio`) confirmados
      `null`. É a rota que entrega a estrutura do volume inteira, e o portão da
      §5.1 da Fase G a mede com servidor de teste, não com o seu
- [ ] 🆕 **provocar erro de disco na RESOLUÇÃO DE TENANT** — desmontar o volume,
      ou tirar permissão do diretório de um assinante — e conferir que a resposta
      é **500** e não 404, e que o log sai como `ERRO` e não como `AVISO`. Um 404
      ali é ruído normal do serviço, e é assim que a falha de infraestrutura some
      do painel (`ADR-0049 §2`)
- [ ] 🆕 **`node infra/medir-frota.mjs 50` rodado no CONTAINER**, em Linux, e o
      `por assinante aberto (descritor)` comparado ao `ulimit -n` de lá. O número
      que existe hoje é de Windows, e não serve para dimensionar container
      (`ADR-0049 §5`)
- [ ] plano de rollback escrito: como desligar a venda (o Payment Link) sem
      derrubar quem já pagou

---

## 9. O que NÃO fazer

- Não instale nada, nem o SDK do Stripe — ele já foi dispensado e não volta.
- Não apague `node_modules` (foi negado sete vezes; não insista).
- Não escreva na conta Stripe **live** — nem Payment Link.
- Não afrouxe `SEM_ORIGEM`, `PLATAFORMA`, `SEM_ASSINATURA` nem `RETENCAO` para
  resolver um problema novo. Cada um tem portão de pertinência exata, e a
  reprovação é ele funcionando. **As Fases E, F e G acrescentaram uma rota
  destrutiva, quatro suítes e dois módulos de medição sem tocar em nenhum dos
  cinco** — é o precedente.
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
  `http/`, `core/`, `dominio/`, `integracoes/` ou `importadores/`.** Há portão
  (`tests/camadas.test.mjs`), e a reprovação é ele funcionando.
- **Não classifique um erro por quem o escreveu.** A divisão é de destinatário
  (`ADR-0048 §1`, armadilha 30). E **não acrescente classe de erro sem pôr o nome
  num dos dois conjuntos** — a suíte reprova, e a reprovação é o portão.
- **Não monte um segundo corpo de erro em `src/http/`.** Use `corpoDoErro`.
- **Não colapse `CONFIRMACAO_EXCLUSAO` e `CONFIRMACAO_EXCLUSAO_OPERADOR`**, e
  não normalize a caixa de nenhuma das duas (`ADR-0048 §3`).
- **Não crie tabela de auditoria da exclusão** (`ADR-0048 §3`). Se achar que
  precisa, o que falta é o chamado do lado de fora, não schema.
- **Não sabote arquivo não versionado.** Commite antes (armadilha 32).
- **Não reafirme, num arquivo novo, uma propriedade que já tem portão dono.**
  Afirme o recíproco (armadilha 33).
- 🆕 **Não ponha caminho de disco numa resposta sem passar por `caminhoVisivel`**
  (`ADR-0049 §1`). Há dois portões, e eles cobrem o ponto cego um do outro.
- 🆕 **Não escreva `caminhoVisivel` como `modo !== HOSPEDADO`.** Ele falha
  fechado para o lado OPOSTO ao de `lerModo`, e isso é decisão, não descuido
  (`ADR-0049 §1`).
- 🆕 **Não esconda um campo tirando-o da resposta.** `null` diz "não é para você
  ver"; ausente diz "servidor antigo" (`ADR-0049 §1`).
- 🆕 **Não invente um segundo critério para classificar erro.** `statusDoErro` e
  `corpoDoErro` compartilham `ERROS_DO_CLIENTE` de propósito (`ADR-0049 §2`).
- 🆕 **Não troque tudo para 500 na resolução de tenant.** Assinante inexistente é
  404, e há caso afirmando isso (`ADR-0049 §2`).
- 🆕 **Não reescreva a tabela de suítes do README à mão sem manter a bijeção**, e
  não relaxe o portão para um sentido só (`ADR-0049 §3`).
- 🆕 **Não torne o relato de exclusão silenciável**, e não o mova para o stdout —
  o stdout é do `--json` (`ADR-0049 §4`).
- 🆕 **Não crie política de despejo sem o número de LINUX.** O de Windows existe
  e não serve para dimensionar container (`ADR-0049 §5`, `ADR-0045 §4`).
- Não reimplemente o descarte de evento fora de ordem: `definirEstado` já o faz.
- Não converta o app para `async` "de passagem".
- Não invente número de negócio. Graça (3), retenção (90), tolerância de replay
  (300 s) e limite do webhook (256 KB) estão decididos; o resto, **pergunte**.
- Não amanse portão para fechar tarefa — e se achar que o portão está errado,
  **meça antes** (armadilhas 8, 13, 20, 22, 26, 29 e 33).
- **Não escreva portão para uma mudança que não é defeito** (armadilha 13), e
  **não conclua que uma sabotagem que passou é inofensiva** sem responder as TRÊS
  perguntas: *a sabotagem aplicou?* (37), *o que isto passa a permitir?* (22) e
  *o que isto impede a suíte de pegar?* (26).

---

## 10. ⛔ ÚLTIMA TAREFA — gere o próximo prompt

**Antes de encerrar, escreva `PROMPT-SAAS-FASE-I.md` na raiz do repositório**,
seguindo a estrutura deste documento. Isto não é opcional e não é enfeite: é o
que permite a próxima sessão começar sem redescobrir o terreno.

Ele tem de:

1. **abrir com o estado medido**, não com o pretendido: saída de `npm test`,
   `git log --oneline master..HEAD`, e o que mudou desde este documento;
2. **carregar as regras invioláveis** (§2), o método (§3) e o "o que não fazer"
   (§9) **na íntegra** — o próximo prompt é auto-contido, e um documento que
   depende deste para ser seguro não é auto-contido;
3. **atualizar a lista de armadilhas** da §3.1, numerando as novas a partir da
   **39**, cada uma com o que a revelou;
4. **trazer os números NOVOS com o comando ao lado**, e **rerodar os herdados**.
   A armadilha 27 já se repetiu **três** vezes, e a armadilha 38 mostrou que um
   número herdado pode vir com um comando que nunca mediu o que dizia medir.
   Número herdado sem comando é boato; número herdado com comando é **hipótese
   até você rerodar**;
5. **nomear o que ficou por fazer**, com prioridade, e **o que não foi
   verificado** — em DUAS listas separadas, com título. A §4.2 deste documento é
   o modelo, e a separação é o que impede a próxima sessão de ler "não achamos"
   como "não existe";
6. **repetir esta §10**, apontando para o documento seguinte
   (`PROMPT-SAAS-FASE-J.md`, e assim por diante). A cadeia não pode se
   interromper por esquecimento.

⚠️ **Escreva o prompt seguinte contra o que você MEDIU, não contra o que este
documento previu.** Se a Fase H mostrou que uma premissa daqui estava errada, o
próximo documento diz isso com o comando que a derrubou. A §1.3 deste tem
**cinco** itens, e dois deles são premissas do documento anterior que a medição
matou — é a parte mais valiosa dele, e ela só existe porque alguém mediu antes
de obedecer.
