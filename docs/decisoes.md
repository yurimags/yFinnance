# Decisões arquiteturais (ADR)

Registro curto: contexto, decisão, alternativa descartada, consequência.
Uma entrada por decisão que custaria caro reverter ou que alguém tentaria
"consertar" sem saber por que está assim.

---

## ADR-0001 — `node:sqlite` em vez de `better-sqlite3`

**Contexto.** O app precisa de SQLite síncrono. A escolha padrão do ecossistema
é `better-sqlite3`, que é excelente e tem binding nativo.

**Decisão.** Usar o módulo nativo `node:sqlite`, embutido no Node 22+.

**Alternativa descartada.** `better-sqlite3` exige `node-gyp`, que exige
toolchain de C++ no Windows (Visual Studio Build Tools). É o ponto onde este
tipo de projeto quebra na máquina do usuário, e quebra de um jeito que não dá
para diagnosticar sem conhecer compilação nativa.

**Consequência.** Piso de Node 22 (não negociável — não há polyfill). O
`node:sqlite` emite `ExperimentalWarning`, silenciado com
`--disable-warning=ExperimentalWarning` nos scripts. Medido nesta máquina:
Node 22.19.0 traz SQLite **3.50.4**, com FTS5, WAL e `VACUUM INTO` disponíveis
— ou seja, nada do que a secao 8 pede fica de fora.

**Risco aceito.** Sendo experimental, a API pode mudar entre versões maiores do
Node. A superfície usada é pequena (`DatabaseSync`, `prepare`, `exec`, `run`,
`get`, `all`) e está concentrada em `src/core/db.mjs`.

---

## ADR-0002 — Quem abre o navegador é o servidor, não o `.bat`

**Contexto.** A secao 3.1 do briefing descreve o `iniciar.bat` aguardando o
healthcheck e só então abrindo o navegador.

**Decisão.** O `.bat` cuida de ambiente (Node presente, versão, `npm ci`) e
sobe o processo. O **servidor** faz o healthcheck contra o próprio loopback e
abre o navegador.

**Alternativa descartada.** Fazer o `.bat` esperar exigiria: um segundo
processo em `start /b`, `curl` em laço, e ler porta e token de um arquivo de
sessão — parseando JSON em batch. Três peças frágeis para um comportamento
observável idêntico.

**Consequência.** O comportamento visível é o exigido: o navegador só abre
depois do healthcheck verde. `--sem-navegador` desliga a abertura (usado em
teste e em execução headless).

---

## ADR-0003 — Token de sessão vai no fragmento da URL, não na query

**Contexto.** A secao 3.2 pede token gerado a cada inicialização e passado na
URL de abertura.

**Decisão.** `http://127.0.0.1:PORTA/#token=UUID`.

**Alternativa descartada.** `?token=UUID`. A query **é enviada ao servidor**,
entra em log de acesso, sobra no histórico do navegador e vaza pelo `Referer`.
O fragmento nunca sai do navegador.

**Consequência.** `app.js` lê `location.hash`, grava em `sessionStorage` e
limpa a barra de endereço com `history.replaceState`. O token não aparece em
captura de tela nem no corpo de nenhuma resposta — há teste para isso.

---

## ADR-0004 — O centavo residual do rateio vai para a ÚLTIMA parcela

**Contexto.** `ratear(10000, 3)` precisa somar exatamente 10000. Um centavo
sobra e alguma parcela tem de absorvê-lo.

**Decisão.** Padrão `resto: 'ultimas'`, seguindo a secao 6.5 do briefing
("a última costuma absorver a diferença de arredondamento"). `ratear(10000, 3)`
= `[3333, 3333, 3334]`. O parâmetro `{ resto: 'primeiras' }` existe e é testado.

**Consequência / pendência.** `TODO(validar)`: **não foi confirmado contra uma
fatura real do Nubank** se o banco joga o residual na primeira ou na última
parcela. Se for na primeira, trocar o padrão é uma linha em `money.mjs`. Até
lá, um parcelamento importado pode divergir em 1 centavo numa parcela — a soma
total permanece exata em qualquer caso, e é isso que a regra 6.1 protege.

---

## ADR-0005 — `paraCentavos` recusa número e aborta no ambíguo

**Contexto.** Extratos e CSVs trazem `1.234,56`, `1,234.56`, `(1.234,56)`,
`R$ 1.234,56`, e o separador decimal varia por locale de exportação.

**Decisão.** (a) A função aceita **apenas string**. (b) Entrada genuinamente
ambígua **lança** em vez de escolher.

**Alternativa descartada.** Aceitar `number` e multiplicar por 100. `1234` é
"1234 reais" ou "1234 centavos"? Adivinhar erra por fator 100 e o erro é
silencioso. Para número há `deReais(n)` e `deCentavos(n)`, cujo nome diz a
unidade.

**Casos que abortam, com o motivo:**

| Entrada | Por quê |
|---|---|
| `1,500` | 1500 (en-US) ou 1,5 (pt-BR)? Sem contexto, não dá |
| `0.500` | Grupo de milhar não começa com `0`; são decimais de 3 casas |
| `1,2345` | Mais de 2 casas decimais não é dinheiro em BRL |

**Consequência.** `1.500` (ponto + 3 dígitos) **é** aceito como 1500,00 —
leitura pt-BR, que é o locale do app. Está documentado e testado.

---

## ADR-0006 — Tabelas `STRICT`

**Contexto.** Por padrão o SQLite aplica *type affinity*: `INSERT` de `12.5`
numa coluna `INTEGER` é aceito e guardado como `12.5`.

**Decisão.** Toda tabela nasce `STRICT` (SQLite 3.37+).

**Consequência.** Dinheiro fracionário é recusado pelo **banco**, não só pelo
código — que é o ponto da secao 4.2. Custo: `STRICT` só admite os tipos
`INT`, `INTEGER`, `REAL`, `TEXT`, `BLOB`, `ANY`. Data e instante são `TEXT`
com `CHECK ... GLOB`, o que já era a convenção.

---

## ADR-0007 — O checksum de migration normaliza CRLF

**Contexto.** O checksum torna migration aplicada imutável. No Windows, o git
pode reescrever a quebra de linha no checkout.

**Decisão.** Hashear com `\r\n` → `\n`.

**Alternativa descartada.** Hashear os bytes crus. Um `git clone` com
`core.autocrlf=true` mudaria o checksum de todas as migrations e o app
**abortaria para sempre**, por uma diferença que não é de conteúdo.

**Consequência.** Uma migration que difira **apenas** na quebra de linha é
considerada idêntica. Aceitável: quebra de linha não muda semântica de SQL.

---

## ADR-0008 — A rotação de backup não toca em `pre-migracao-*`

**Contexto.** A secao 4.4 define 30 diários + 12 mensais. A secao 4.3 exige
backup antes de cada migration.

**Decisão.** A rotação age só sobre `financas-*.db`. Backups de pré-migração
são preservados indefinidamente.

**Consequência.** São raros (um por migration) e são a última defesa contra uma
migration ruim descoberta semanas depois. Se acumularem, a limpeza é manual e
consciente.

---

## ADR-0009 — Arquivos estáticos por mapa explícito, não por caminho

**Contexto.** A secao 3.2 exige impedir path traversal.

**Decisão.** `rotas.mjs` tem um `Map` de rota → nome de arquivo. A URL nunca
vira caminho de sistema.

**Alternativa descartada.** `path.resolve` + verificação de prefixo. Funciona,
mas é uma checagem que pode ser esquecida ao adicionar rota. O mapa **não tem**
a classe de bug: não existe caminho arbitrário a percorrer.

**Consequência.** Cada arquivo novo do frontend precisa de uma linha no mapa.
Aceitável — são 5 arquivos.

**Nota.** Quando a Fase 2 precisar listar `importar/`, isso será uma **listagem
controlada de nomes** com resolução validada, nunca leitura por caminho vindo
do cliente.

---

## ADR-0010 — `Sec-Fetch-Site` como quinta camada

**Contexto.** A secao 3.2 pede loopback, Host, token e Origin. São quatro.

**Decisão.** Recusar também quando `Sec-Fetch-Site` estiver presente e não for
`same-origin` nem `none`.

**Consequência.** Barra requisição de outra aba antes de olhar token ou Origin.
Ausente (cliente antigo, `curl`), as outras quatro camadas seguem valendo — a
verificação é aditiva, não substitutiva.

---

## ADR-0011 — Tipografia do sistema, sem fonte de arquivo

**Contexto.** A restrição 2.1 proíbe rede em runtime, e a CSP tem
`font-src 'self'`. Nenhuma fonte de CDN é possível.

**Decisão.** Usar famílias já presentes no Windows 11, escolhidas por
caráter e não por serem padrão: **Bahnschrift** (grotesca industrial de largura
variável) para títulos, **Cascadia Mono** para todo número e valor técnico,
**Sitka Text** para prosa. Cada uma tem cadeia de reserva.

**Alternativa descartada.** Auto-hospedar `.woff2`. Adicionaria ~200 KB de
binário ao repositório e uma questão de licença, para resolver um problema que
o sistema já resolve.

**Consequência.** O app tem identidade tipográfica sem baixar um byte. Em
outro sistema operacional a cadeia de reserva assume e o layout se mantém —
mas o caráter muda.

---

## ADR-0012 — Zero dependência de terceiro na Fase 0

**Contexto.** A restrição 2.6 pede política mínima e justificada.

**Decisão.** `dependencies: {}` e `devDependencies: {}`. Medido.

**Consequência.** Não há árvore de suprimento a auditar, `npm ci` não roda (e o
`iniciar.bat` detecta isso e pula), e o app funciona sem internet desde o
primeiro minuto. O runner é `node --test`, nativo.

**Quando isso vai mudar.** A Fase 4 precisa extrair texto de PDF de fatura.
Não há solução na stdlib. Essa será a primeira dependência a justificar por
escrito no README — e o critério é: JS puro, sem binding nativo, licença
permissiva.

---

# Fase 3 — cartão, competência vs. caixa, reconciliação

> As Fases 1 e 2 não registraram ADR nenhum. Os de nº 0013 a 0018 recuperam o
> que ficou implícito no código e registram as decisões novas da Fase 3.

---

## ADR-0013 — Faturas, parcelamentos e reconciliação ficam no domínio, e são ligados à API e à tela na MESMA fase

**Contexto.** `006-cartao.sql`, `faturas.mjs` e `parcelamentos.mjs` existiam no
disco desde a Fase 3 inicial — 693 linhas, 18 exports — e **nenhum consumidor**.
`api.mjs` não os importava, `telas.js` não tinha tela, e não havia um único
teste. Os 164 testes verdes eram os mesmos do fim da Fase 2.

**Decisão.** Módulo de domínio novo só entra acompanhado da rota e da tela que o
usam, e do teste que o exercita. A regra vale para as fases seguintes.

**Alternativa descartada.** "Escrevo o domínio agora e ligo depois." Foi o que
produziu o estado acima. Código que ninguém chama nunca foi provado correto — e
os três arquivos, ao serem ligados, tinham **cinco defeitos** (ADR-0014 e
ADR-0015).

**Consequência.** Ligar veio antes de escrever qualquer coisa da Fase 4. A suíte
foi de 164 para 207 testes.

---

## ADR-0014 — `hoje` é sempre parâmetro, nunca consulta ao relógio

**Contexto.** `garantirFatura`, `vincularCompras` e `projetar` chamavam
`hojeISO()` internamente. `parcelamentos.listar` era pior: usava `date('now')`
**dentro do SQL**.

**Decisão.** Toda função que separa passado de futuro recebe `hoje` como opção,
com `hojeISO()` de padrão.

**Alternativa descartada.** Manter a leitura interna e testar com o relógio
real. Um teste assim passa hoje e falha em março, e a projeção de 12 meses não
teria como ser verificada de forma alguma.

**Consequência (e o defeito que isso revelou).** `date('now')` no SQLite é
**UTC**. Às 21h de Brasília o banco já está no dia seguinte, então a parcela do
dia deixava de ser "futura" três horas antes da hora. É a regra 6.8 valendo
também dentro do SQL, e não só no JavaScript.

---

## ADR-0015 — A projeção da fatura soma três parcelas DISJUNTAS

**Contexto.** `projetar` fazia `realizado + parcelas_futuras`, com `realizado`
vindo de `v_faturas.total_centavos` (soma de tudo o que aponta para a fatura) e
`parcelas` de uma consulta às parcelas daquele mês. Como uma parcela futura
**já está vinculada à fatura** pelo `fatura_id`, ela entrava nas duas somas.

**Defeito medido.** Fatura projetada inflada pelo valor das parcelas — o número
mais visível da tela, errado por duplicação.

**Decisão.** As três colunas saem do mesmo conjunto, partidas pela data de
competência contra `hoje`, e por isso não se sobrepõem:

| Coluna | O que é | Confiança |
|---|---|---|
| `realizado` | vinculado à fatura, `data <= hoje` | total |
| `agendado` | vinculado à fatura, `data > hoje` | alta |
| `estimado` | assinaturas projetadas (Fase 4) | média |

**Consequência.** Há teste que soma os 12 meses e confere contra o total do
parcelamento. Ele falha se a duplicação voltar.

**Nota.** Uma fatura já paga aceita **um** pagamento. Corrigir valor ou pagar
o restante é desfazer e registrar de novo — `desfazerPagamento` remove as duas
pernas e devolve o status ao que o calendário mandar. Um histórico de pagamentos
parciais exigiria tabela própria, e não há caso de uso que peça isso.

---

## ADR-0016 — A reconciliação nunca conserta sozinha, e o ajuste é `transferencia`

**Contexto.** A regra 6.10 pede comparar o saldo do extrato com o calculado e,
divergindo, mostrar delta e candidatos.

**Decisões.**

1. **O saldo é calculado sobre `data`, não sobre `data_caixa`.** O extrato de
   conta corrente lista o lançamento na data em que ele bateu na conta, e para
   conta corrente `data_caixa` é nulo — as duas coincidem. Para cartão elas
   **não** coincidem, e por isso `analisar` **recusa cartão explicitamente**:
   cartão se confere pela fatura, não por saldo em data.
2. **O app não corrige nada por conta própria.** Mostra o delta, lista os não
   conciliados do período e espera. Três saídas: `conciliar`, `ajustar`,
   `ignorar`.
3. **O lançamento de ajuste usa a categoria de sistema "Ajuste de saldo", cujo
   tipo é `transferencia`** — decisão herdada da Fase 1 e agora deliberada. O
   ajuste move o **saldo** e fica fora de receita e despesa. Ele é o app
   admitindo que não sabe o que houve; contá-lo como despesa criaria um gasto
   fantasma no relatório por categoria.

**Alternativa descartada.** Ajustar o saldo por um campo de correção na conta.
Seria um saldo denormalizado por outro nome, e a regra 4.5 o proíbe. O ajuste
é um lançamento de verdade, visível em qualquer listagem, para sempre.

---

## ADR-0017 — "Verificar integridade" cobre as REGRAS, e a verificação tautológica foi removida

**Contexto.** `PRAGMA integrity_check` responde se o **arquivo** está são. Não
responde se a soma das parcelas bate, nem se um pagamento de fatura escapou
para dentro das despesas. `ctx.invariantes` existia em `app.mjs` e era `null`.

**Decisão.** `dominio/invariantes.mjs`, ligado a `ctx.invariantes` e exposto em
`GET /api/integridade`. Cada verificação devolve **as linhas ofensoras**, não um
booleano: relatório que só diz "algo está errado" não conserta nada.

**O achado que vale registrar.** A primeira versão tinha a verificação óbvia —
"pagamento de fatura com `conta_no_resultado = 1`". Ela é **tautológica**:
`v_transacoes` calcula `conta_no_resultado` a partir de
`pagamento_de_fatura_id IS NOT NULL`, então a consulta nunca devolveria linha.
Descobri porque **escrevi o teste que a sabotava e ele passou**. Foi substituída
por duas que podem falhar de verdade: as pernas somam zero, e a categoria é do
tipo `transferencia`.

**Consequência.** Uma verificação que não pode falhar não é verificação; é
decoração. Toda invariante nova precisa de um teste que a sabote e veja o
vermelho.

---

## ADR-0018 — Dois defeitos herdados, corrigidos ao ligar a Fase 3

**1. `v_saldos` era uma projeção parcial, e é a única fonte de `estado.contas`.**

A view devolvia 8 colunas; `contas` tem 13. Como `contas.listar()` lê dela e o
frontend guarda o resultado em `estado.contas`, o efeito medido foi:

- o cabeçalho da tela de faturas escrevia *"fecha dia undefined"*;
- o formulário de edição de conta lia `c.instituicao` e `c.dia_fechamento` de um
  objeto que não os tem — **editar qualquer conta apagava a instituição e jogava
  `data_saldo_inicial` para hoje**, e editar um cartão perdia o ciclo da fatura.

Migration `007` recria a view com `c.*`. O saldo continua calculado, nunca
guardado. Há teste que pega o objeto da listagem, muda um campo e regrava — que
é literalmente o que a tela faz.

**2. Uma entrada do mapa de estáticos apontando para arquivo inexistente
derrubava o PROCESSO.**

`ESTATICOS` registrava `graficos.js`, que nunca existiu. `servirEstatico` faz
`fs.readFileSync` **de dentro do listener do `http`**, e um `throw` síncrono ali
é `uncaughtException`: bastava um `GET /graficos.js` para o app morrer. A
entrada foi removida e a leitura passou a responder 404 em vez de lançar.

**Consequência.** O mapa explícito do ADR-0009 elimina path traversal, mas não
elimina entrada errada. As duas guardas convivem.

---

# Fase 4 — recorrência, orçamento e projeção de caixa

---

## ADR-0019 — Assinatura PROJETA; ela não lança

**Contexto.** Uma assinatura mensal de R$ 39,90 é conhecida com antecedência.
A tentação é gerar as 12 transações do ano e "acertar depois".

**Decisão.** `assinaturas.mjs` **não cria transação nenhuma**. A assinatura
projeta a cobrança; quando ela aparece de verdade — importada ou lançada à mão
— é **vinculada** por `transacoes.assinatura_id`.

**Alternativa descartada.** Gerar as transações futuras. Elas seriam gasto que
não aconteceu, dentro de `transacoes`, e portanto dentro de **todos** os totais
— o oposto exato da regra 6.9. O saldo de dezembro passaria a depender de uma
previsão, sem que nada na tela dissesse isso.

**Consequência.** Há teste que cria uma assinatura e afirma que **nenhum total
mudou** e que zero lançamentos foram criados. Excluir a assinatura preserva as
cobranças observadas: elas são gastos que aconteceram; só o vínculo cai.

**Sem tabela de histórico de preço.** O histórico É a coluna `assinatura_id`,
consultada por data. Uma tabela separada seria uma segunda fonte do mesmo
número — e a lição das fases anteriores é que duas fontes sempre divergem.

---

## ADR-0020 — Os dois alertas, e por que cada um tem a forma que tem

**Aumento de preço.** Dispara quando a última cobrança observada diverge do
valor esperado **estourando as DUAS tolerâncias**, a absoluta (padrão R$ 1,00)
e a percentual (padrão 5%).

Só a percentual transformaria R$ 0,50 numa assinatura de R$ 9,90 em alarme. Só
a absoluta deixaria passar R$ 40,00 numa de R$ 400,00. Exigir as duas é o que
faz o alerta valer a interrupção. Redução também dispara, e é nomeada como
`reducao` — cobrar menos que o esperado também é divergência.

**Zumbi.** Assinatura ativa cujo ciclo esperado passou sem cobrança. A folga é
por periodicidade (10 dias para mensal, 45 para anual), porque cobrança atrasa
alguns dias por motivo banal e um alerta que dispara todo mês vira ruído.

O texto do alerta diz as três explicações possíveis, em vez de acusar uma: ou
eu cancelei e esqueci de desativar, ou a cobrança falhou, ou o extrato daquele
período ainda não foi importado. A terceira é a mais comum, e um alerta que a
omitisse me faria procurar no lugar errado.

**Cobrança já observada não é projetada de novo.** Mesma armadilha do
ADR-0015: ela já está em `realizado`, e projetá-la outra vez a contaria duas
vezes.

---

## ADR-0021 — `T*` nunca foi reconhecido no leitor de PDF

**Contexto.** `pdf-fatura.mjs` foi escrito na Fase 2 com 415 linhas e **zero
testes**. Ao escrevê-los, 10 de 15 falharam.

**Causa.** O detector de operadores era
`/^(T\*|TD|Td|Tm|TL|BT|ET)\b/`. O `\b` no fim **não pode casar depois de
`T*`**: `*` não é caractere de palavra, e `\b` exige que o caractere seguinte
seja um — mas depois de `T*` vem sempre espaço ou quebra de linha.

**Efeito medido.** `T*` é o operador de "próxima linha", e o mais comum em PDF
gerado. Como ele nunca era visto, o Y nunca mudava: **a fatura inteira virava
UMA linha de texto**, nenhum padrão de lançamento casava, e a leitura terminava
em *"extraí o texto do PDF, mas não reconheci nenhuma linha de lançamento"*.

**Correção.** `(?![A-Za-z0-9])` no lugar do `\b`. E `TL`, que era lido e
descartado, passou a definir a entrelinha que `T*` consome.

**Consequência.** Terceira ocorrência do mesmo padrão nesta retomada: código
correto na aparência, ligado ao resto do app, e **nunca executado por um
teste**. `lerPdfFatura` já era importado por `importacao.mjs` desde a Fase 2 —
ter consumidor não é o mesmo que estar provado.

⚠️ Isto continua **não** provando que o app lê a fatura do Nubank. Os PDFs do
teste são gerados pelo próprio teste. A pendência nº 3 do README segue aberta.

---

## ADR-0022 — O fluxo de caixa soma pela data de caixa e ignora o pagamento de fatura

**Contexto.** Uma compra no cartão pode aparecer duas vezes no fluxo: como
compra (no dia em que gastei) e como pagamento de fatura (no dia em que o
dinheiro saiu do banco).

**Decisão.** O fluxo soma por `data_efetiva_caixa` e filtra
`pagamento_de_fatura_id IS NULL`.

Uma compra no cartão tem `data_caixa` = vencimento da fatura em que caiu (regra
6.4), então ela já representa a saída de dinheiro na data certa. As duas pernas
do pagamento — que somam zero entre si — são descartadas pelo filtro.

**Consequência verificável.** Há teste que projeta o fluxo, registra o
pagamento da fatura, projeta de novo e afirma que **o saldo final não mudou**.
Se mudasse, a compra estaria sendo contada duas vezes.

**Três decisões menores que vêm junto:**

1. **Saldo de partida é o LÍQUIDO** — conta corrente, poupança e dinheiro.
   Cartão fica de fora: o saldo dele é dívida, e a dívida já entra pelo
   vencimento das compras.
2. **Fatura vencida e não paga entra no primeiro mês**, como `atrasado`. Sem
   isso ela sumiria da projeção — a data de caixa dela já passou — e o fluxo
   sairia otimista pelo valor exato da dívida atrasada.
3. **Assinatura no cartão sai do caixa no vencimento da fatura**, não no dia da
   cobrança. Uma cobrança dia 25 num cartão que fecha dia 20 só vira dinheiro
   no mês seguinte.

---

## ADR-0023 — O rollover é recalculado, nunca acumulado

**Contexto.** Orçamento com rollover carrega a sobra (ou o estouro) de um mês
para o seguinte.

**Decisão.** O saldo acumulado é **recalculado desde o primeiro mês orçado**
daquela categoria, a cada consulta. Não existe coluna de acumulado.

**Alternativa descartada.** Guardar o acumulado. Editar um orçamento de três
meses atrás deixaria o acumulado de hoje errado, em silêncio — e "em silêncio"
é o que este app recusa.

**Duas regras da cadeia, que valem ler:**

- ela **quebra** em qualquer mês sem orçamento ou com `rollover = 0`. Se eu não
  orcei fevereiro, não há sobra de fevereiro para carregar;
- o **estouro também rola**. Gastar R$ 100 a mais em fevereiro reduz o
  disponível de março. Rolar só a sobra transformaria o rollover num
  mecanismo que só dá, e nunca cobra.

**`gasto_sem_orcamento_centavos`.** A situação do mês reporta o gasto que está
**fora** de qualquer orçamento. Sem essa linha, um mês inteiramente "dentro do
orçamento" pode ter estourado por fora dele — e a tela estaria tecnicamente
certa e materialmente enganosa.

---

# Fase 5 — relatórios e Pluggy

---

## ADR-0024 — Todo relatório declara o regime, e o CSV é gerado no navegador

**Contexto.** Os sete relatórios da secao 8 respondem perguntas diferentes
sobre o mesmo dado. Em competência e em caixa eles dão **números diferentes**,
e os dois estão certos.

**Decisões.**

1. **O regime vai na resposta**, não só no cabeçalho da tela. `r.regime` e
   `r.periodo` são obrigatórios em todos os sete, e há teste que percorre a
   lista inteira conferindo. Um número financeiro sem o recorte que o produziu
   é um número que alguém vai citar errado.
2. **`conta_no_resultado = 1` não é opcional** em nenhum recorte. Sem isso,
   pagar a fatura viraria a maior "despesa" do mês — e há teste que registra o
   pagamento e afirma que o total não muda.
3. **O CSV é gerado no navegador**, por `Blob`. Dois motivos: a tela já tem
   exatamente os números à vista, então o arquivo não pode divergir do que eu
   vejo; e nenhuma resposta da API precisa deixar de ser JSON. Separador `;`,
   decimal com vírgula e BOM — é o que o Excel em pt-BR abre sem perguntar
   nada.

**Duas escolhas de conteúdo que evitam número enganoso:**

- **"Da receita para o gasto" é PROPORÇÃO, não rastreamento**, e a resposta diz
  isso num campo `observacao`. O dinheiro é fungível: o extrato não informa que
  *este* salário pagou *aquele* mercado. Chamar de rastreamento inventaria um
  vínculo que o dado não tem.
- **A média por dia da semana divide pelos dias que tiveram movimento**, não
  pelo número de lançamentos. Um recorte com 5 sábados e 4 domingos faria
  sábado parecer mais caro só por ser mais frequente.

**Variação percentual a partir de zero é `null`**, nunca `Infinity` nem 100%.

---

## ADR-0025 — A Pluggy escreve na STAGING, e reusa o dedupe dos arquivos

**Contexto.** A restrição 2.9 é explícita: o que vem da Pluggy passa pela mesma
pré-visualização e pelo mesmo dedupe dos importadores de arquivo.

**Decisão.** O caminho é `Pluggy → pluggy_staging → prévia + dedupe → eu
confirmo → transacoes`. Nada escreve direto em `transacoes`.

**Como a garantia é obtida.** `importacao.classificar` foi **extraída** de
`previsualizar` e passou a ter dois consumidores reais: os arquivos e a Pluggy.
O jeito de garantir que é o mesmo dedupe é ser literalmente o mesmo código —
não uma segunda implementação que se pretende equivalente.

**Consequências que a staging compra:**

- **`PENDING` → `POSTED` com mudança de valor não sobrescreve em silêncio.** A
  linha guarda `status_anterior` e `valor_anterior_centavos`, e a tela mostra o
  que mudou. Reescrever por baixo um número que eu já conferi é exatamente o
  que este app recusa.
- **Desfazer o lote devolve a staging para `pendente`.** Ela não é apagada: é o
  registro do que a Pluggy mandou.
- **Mapear conta remota → conta local é meu, e é obrigatório.** Sem mapeamento,
  a prévia da conta vem vazia. Adivinhar seria a forma mais fácil de misturar
  o extrato de duas contas.

**Segurança (restrição 2.3).** `credenciais()` devolve os segredos e só o
backend a chama; `estadoDasCredenciais()` devolve **booleanos de presença** e é
o que vai para a tela. Há teste que serializa a resposta inteira e afirma que
nenhum valor de credencial aparece nela.

**Restrição 2.1 preservada.** Desligada — que é o padrão — **nenhuma requisição
sai**, e há teste com `fetch` falso que conta as chamadas e exige zero. Toda a
suíte injeta `fetch`: um teste que dependesse da Pluggy de pé não seria teste.

⚠️ **Limitações registradas no código e na tela**, não só aqui: janela de ~7
dias após a conexão inicial; transição `PENDING → POSTED` fora dessa janela; e
**não está confirmado** se `/bills` traz parcelas futuras do Nubank. Por causa
da terceira, a projeção de fatura deste app **não usa** `/bills`.

---

## ADR-0026 — O roteador nunca fez `await` no manipulador

**Contexto.** Todas as rotas até a Fase 5 eram síncronas. `rotas.mjs` fazia
`const resultado = rota.manipular(...)` e serializava direto.

**Defeito.** A sincronização com a Pluggy é a primeira rota `async`. Uma Promise
serializada por `JSON.stringify` vira **`{}`**, e o roteador respondia **HTTP
200 com corpo vazio** — sucesso falso. A rejeição virava `unhandledRejection`,
fora do `catch` que converte erro de domínio em status.

**Correção.** `await` no resultado do manipulador. Uma linha.

**Consequência.** Rota assíncrona agora propaga erro pelo mesmo caminho das
síncronas: `ErroDeDominio` vira o status certo, com `campo` e mensagem em
português. O teste que pegou isso afirma que sincronizar com a Pluggy
**desligada** responde 409 — e antes respondia 200 com `{}`.

**Padrão que se repete.** É a quarta vez nesta retomada que um caminho existia,
parecia certo e **nunca tinha sido executado**. Aqui o agravante é que o
suporte a `async` parecia existir: o `.then` estava lá, o `.catch` estava lá,
e faltava exatamente a palavra que ligava os dois ao manipulador.

---

# Fase 6 — fechamento

---

## ADR-0027 — O Definition of Done virou suíte de teste

**Contexto.** Metade dos itens do DoD era verificada à mão e registrada em
prosa no README: *"grep no código não encontra URL externa"*, *"netstat
confirma bind apenas em 127.0.0.1"*, *"zero dependência"*.

**Decisão.** `tests/local.test.mjs` mede o que dava para medir:

| Item do DoD | Como virou portão |
|---|---|
| nenhuma URL externa | varre todo `src/` e `servidor.mjs`, com três exceções nomeadas e justificadas |
| só a Pluggy fala com a rede | procura `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` e import de `node:http` |
| bind só em 127.0.0.1 | confere a constante e **toda** chamada de `listen` |
| zero dependência | lê o `package.json` |
| nenhum segredo versionado | `.gitignore` + `.env.example` vazio + varredura por credencial embutida |
| CSP sem `unsafe-inline` | lê a constante e o HTML |
| mapa de estáticos íntegro | nos dois sentidos — nenhum arquivo fora do mapa, nenhuma entrada apontando para arquivo que não existe |
| docs batendo com o código | toda migration aparece em `schema.md`, e a versão declarada é a contagem real |
| ADRs sem lacuna | numeração contígua, sem repetição |

**O que o teste achou na primeira execução.** `docs/schema.md` declarava
**v7** com **9 migrations** no disco — eu tinha atualizado a tabela de
migrations e esquecido a linha do topo. Exatamente o tipo de divergência que o
item *"docs batendo com o código"* existia para pegar e que, enquanto era
prosa, ninguém pegava.

**A armadilha, de novo.** A primeira versão do teste de bind reprovava por
causa do **comentário** `// nunca 0.0.0.0` — o portão acusando a documentação
dele mesmo. É a mesma forma do ADR-0017. A correção foi remover comentários
antes de procurar, e **não** afrouxar o padrão.

**O que continua fora do alcance de teste automático**, e por isso segue como
verificação manual no README: desconectar a internet de verdade, `netstat` no
sistema, e o `iniciar.bat` numa máquina limpa.

---

## ADR-0028 — Desempenho é medido em 50.000 linhas, com limites folgados

**Contexto.** O DoD pede *"tabela de transações fluida com 50.000 registros
sintéticos"*. "Fluida" não é verificável; tempo de resposta é.

**Decisão.** `tests/desempenho.test.mjs` carrega 50.000 lançamentos sintéticos
e mede o caminho de leitura. Medido nesta máquina (Node 22.19.0):

| Operação | Medido | Limite |
|---|---:|---:|
| primeira página (400 linhas) | 12 ms | 400 ms |
| última página (offset 49.600) | 27 ms | 500 ms |
| totais de 50.000 | 41 ms | 900 ms |
| busca full-text | 18 ms | 900 ms |
| relatório por categoria | 34 ms | 1.500 ms |
| relatório por dia da semana | 105 ms | 1.500 ms |

**Os limites são ~15× o medido, de propósito.** Um teste de desempenho que
falha por a máquina estar ocupada vira um teste que se aprende a ignorar. Estes
pegam regressão de **ordem de grandeza** — que é o que acontece quando alguém
troca uma agregação SQL por um `reduce` sobre `listar()`.

**O teste que importa é o da ÚLTIMA página.** Se a paginação fosse feita em
JavaScript, ela custaria o mesmo que carregar as 50.000 linhas. Há asserção
explícita de que a última página não pode custar mais de 12× a primeira.

**Por que `dia_da_semana` é o mais lento.** Ele traz as linhas para o
JavaScript de propósito: `strftime('%w')` do SQLite interpretaria a data como
UTC, e em `America/Sao_Paulo` devolveria o dia anterior para parte dos
lançamentos. É a regra 6.8 valendo dentro do SQL. 105 ms para 50.000 linhas é
o preço de estar certo, e é aceitável.

**A carga usa `INSERT` direto, não `transacoes.criar`.** O que está sob medição
é a LEITURA; passar 50.000 vezes pelo domínio mediria a escrita e levaria
minutos.

---

## ADR-0029 — Acessibilidade: armadilha de foco, e o `aria-live` que saiu

**Três mudanças, e a do meio é a que corrige um erro anterior.**

**1. O modal prende e devolve o foco.** `aria-modal="true"` diz ao leitor de
tela que o resto da página está inerte, mas **não impede o Tab** de sair. Um
laço no `keydown` agora circula entre os focáveis do diálogo. Ao fechar, o foco
volta para onde estava — e se aquele elemento não existir mais (a tela pode ter
sido redesenhada), vai para o `<main>`.

**2. `aria-live="polite"` saiu do `<main>`.** Ele estava lá desde a Fase 0 e
estava **errado**: com o `<main>` inteiro como região viva, cada navegação faz
o leitor de tela reler a página completa. Quem anuncia é a pilha de avisos, que
já tem `aria-live`, e o `aria-busy` que o roteador liga durante o carregamento.
Mais região viva é menos informação, não mais.

**3. Link "pular para o conteúdo".** Primeiro elemento focável do documento,
invisível até receber foco. Com 12 itens de menu, percorrer a navegação inteira
a cada troca de tela é o que faz alguém desistir do teclado.

Mais: foco visível em **tudo** o que é alcançável por teclado — item de menu,
cabeçalho ordenável, caixa de seleção, lista virtualizada — e não só em
`.botao`. E `prefers-reduced-motion` desliga as animações de entrada das seções.

---

# Pós-fase 6 — identidade visual e conexão

---

## ADR-0030 — Três bibliotecas de animação, versionadas, e o que isso custou

> **Superado em 02/12/2026 pela etapa de limpeza do redesenho** (Parte 8,
> desenho de 17/11/2026, seções 5.3 e 8). `motion.js`, `gsap.js`, `anime.js`,
> `anim.js` e `tests/anim.test.mjs` saíram. O movimento que restou é CSS do
> próprio app e o número aparece pronto. O texto abaixo fica como registro.

**Contexto.** Pedido explícito do dono do projeto: usar `three.js`, `gsap`,
`anime.js` e `motion.dev`. Isso colide com duas restrições fixadas por ele
mesmo — a 2.1 (zero rede em runtime) e a 2.6 (zero dependência).

**Decisão.** Versionar **três** em `src/web/vendor/`, servidas pelo próprio
app. **`three.js` ficou de fora**: ele é WebGL 3D, este app mostra números em
tabela, e a restrição 2.6 exige justificativa escrita — que eu não tinha.

| Arquivo | Pacote | Licença | Tamanho |
|---|---|---|---:|
| `motion.js` | motion 13.0.0 | MIT | 136,4 KB |
| `anime.js` | animejs 4.5.0 | MIT | 115,3 KB |
| `gsap.js` | gsap 3.15.0 | *Standard "no charge"* | 71,2 KB |
| | | **total** | **323 KB** |

**Erro meu, corrigido aqui.** Ao apresentar as opções eu estimei "~105 KB". O
número real é **323 KB** — três vezes maior. A estimativa veio dos tamanhos
divulgados dos núcleos, não dos bundles UMD auto-contidos que o navegador
precisa. Como o app é local e os arquivos não são baixados pela rede, o custo
não é de desempenho: é de **superfície a auditar** e de tamanho de repositório.

**CDN é impossível, e isso é bom.** A CSP tem `script-src 'self'` e o app
precisa funcionar offline. Versionar é a única forma — e tem a vantagem de o
código ser exatamente o que foi auditado, sem depender de um terceiro continuar
servindo a mesma coisa.

**O que substitui a garantia perdida.** "Zero dependência" era item do DoD.
Ele foi decomposto em quatro portões, que juntos dizem mais do que o original:

1. `dependencies` e `devDependencies` continuam **vazios** — não há nada a
   instalar nem a resolver, e `node_modules` não deve existir;
2. a lista de bibliotecas é **fechada**: exatamente três, nomeadas. Uma quarta
   reprova o teste;
3. **nenhuma delas contém primitiva de rede** — `fetch(`, `XMLHttpRequest`,
   `WebSocket`, `sendBeacon`, `importScripts`, `EventSource`. Medido, não
   presumido. É isto que sustenta a restrição 2.1;
4. o HTML carrega tudo por caminho **relativo**; nenhum `src` aponta para fora.

⚠️ **O GSAP não é MIT.** Usa a *Standard "no charge" license* da GreenSock, que
cobre uso sem custo em produto que não cobra do usuário final. Este app é
pessoal e não distribuído, então está dentro — mas **muda se ele virar produto
pago**. Registrado em `src/web/vendor/LICENCAS.md`.

**Uma camada só.** `src/web/anim.js` é a única coisa que toca os globais
`Motion`, `gsap` e `anime`. Nenhuma tela chama as três APIs direto, e nenhuma
animação pode atrasar a leitura de um número: o valor final é escrito no DOM
**antes** de animar, então biblioteca ausente ou `prefers-reduced-motion`
deixam o número certo, sem transição.

---

## ADR-0031 — Direção visual nova: documento financeiro sóbrio

**Contexto.** A direção anterior era "livro-razão / instrumento": pauta
listrada de fundo, versalete, índices de seção, tipografia condensada. O dono
do projeto avaliou como confusa.

**O que estava errado, concretamente:**

| Problema | Efeito |
|---|---|
| MAIÚSCULAS em menu, títulos, rótulos, botões e marcas | quando tudo grita, nada se destaca; caixa alta destrói a forma da palavra, que é como se lê rápido |
| três vozes tipográficas (condensada + serifada + mono) | nenhuma hierarquia legível, três personalidades na mesma tela |
| `letter-spacing: 0.22em` nos títulos | separa as letras a ponto de virar esforço |
| pauta listrada de fundo a cada 28px | competia com as linhas das próprias tabelas |
| coluna de índices `00/01/02` | 3,25rem de largura sem nenhuma informação |
| 12 itens de menu no mesmo nível | nada dizia que "Faturas" e "Lançamentos" são a mesma atividade |
| acento diferente em cada tema (ferrugem/dourado) | a identidade trocava junto com o tema |

**Decisão.** Hierarquia por **tamanho e espaço**, não por caixa alta e régua.

- **Duas vozes**: uma neutra (Segoe UI Variable) para tudo textual, mono
  (Cascadia) **só** para número, data e valor — que é o único lugar onde ela
  ajuda a ler, porque alinha coluna de dinheiro;
- **um matiz de acento**, o mesmo nos dois temas;
- **cor com função**: verde/vermelho reservados a sinal de dinheiro, âmbar a
  aviso, azul a interativo. Nada decorativo;
- **seções viram superfícies** com borda e sombra leve, separadas por espaço;
- **menu agrupado** em quatro blocos por pergunta que respondem: Visão geral,
  Movimento, Planejamento, Organização;
- **número principal em destaque** (`.hero__valor`), contado por animação a
  partir do zero;
- a tecla de atalho sai da coluna fixa e vira dica no hover.

**O que NÃO mudou.** Nenhuma fonte de arquivo, nenhuma origem externa — as
famílias já existem no Windows 11 e têm cadeia de reserva (ADR-0011 continua
valendo). E `prefers-reduced-motion` desliga tudo.

---

## ADR-0032 — Credencial pode ENTRAR pelo navegador; continua sem SAIR

**Contexto.** Conectar a Pluggy exigia: achar Ajustes, rolar até a seção, ligar
o interruptor, **sair do app**, abrir o `.env` no bloco de notas, colar três
valores, salvar, voltar e sincronizar. O pedido foi que a conexão fosse
"rápida, simples e intuitiva".

**A tensão.** A restrição 2.3 diz: *"Credenciais só em `.env`, lidas apenas
pelo backend, nunca serializadas para o browser."*

**Decisão.** Um formulário no assistente de conexão envia as credenciais para
o backend, que as grava no `.env`. A restrição continua valendo **no sentido
em que foi escrita** — nenhuma resposta desta API devolve valor de credencial,
nem eco, nem prefixo, nem tamanho. O que muda é o sentido inverso: o valor
pode entrar.

**Por que é aceitável aqui, e não seria num app hospedado:**

- o servidor escuta só em `127.0.0.1` e a requisição não sai da máquina;
- o valor é escrito direto no arquivo — **não passa pelo banco, não entra em
  log, não volta em resposta nenhuma**;
- os campos são `type="password"` com `autocomplete="off"`;
- o `.env` é gravado com modo `0600`, e linhas de outras chaves são
  preservadas.

**O que a conexão ganhou.** Um botão permanente na lateral, que diz o estado em
uma linha; um assistente com três passos visíveis, sendo o primeiro o aviso de
privacidade — que não tem como ser pulado; e o **teste da conexão junto do
salvamento**: autentica de verdade, conta quantas contas achou e já sincroniza.
Credencial errada aparece na hora, não numa sincronização três dias depois.

**O que não mudou.** A integração continua opt-in, nasce desligada, e desligada
**nenhuma requisição sai** — teste com `fetch` falso conta as chamadas e exige
zero.

---

## ADR-0033 — O parcelamento vive no formulário de lançamento, e um lançamento à vista pode virar parcelado depois

**Contexto.** A regra 6.5 estava implementada desde a Fase 3, com a soma das
parcelas fechando exata e cada parcela caindo na fatura do seu mês. Mas o único
caminho para chegar nela era o botão **Novo parcelamento**, na tela de Faturas.

Quem lançava uma compra pelo caminho normal — **Novo lançamento**, que é o
caminho que todo mundo usa — não tinha onde dizer que tinha dividido no crédito.
O resultado não era um erro visível: era R$ 3.000,00 caindo inteiro no mês da
compra, com os onze meses seguintes zerados. Um número errado exibido em
silêncio, que é exatamente o que a secao 1 do briefing recusa.

**Decisão.** Duas entradas para a mesma regra, e nenhuma delas nova:

1. **No próprio formulário de lançamento**, o campo *"Dividido em quantas
   vezes?"*, que nasce em `1` (à vista). A partir de `2`, o valor digitado passa
   a ser o **total** e o formulário posta em `/api/parcelamentos` em vez de
   `/api/transacoes`. Nenhuma regra nova: é o mesmo `parcelamentos.criar`.
2. **`POST /api/transacoes/:id/parcelar`**, para o lançamento que já existe.
   Cria o parcelamento a partir dele e **remove o original na mesma transação**.

**Por que o original é removido, e não reaproveitado como parcela 1.** Manter o
lançamento e pendurar as parcelas 2..N nele contaria a compra duas vezes: os
R$ 3.000,00 do mês da compra continuariam lá, somados às N parcelas. Reescrever
o original para virar a parcela 1 seria possível, mas obrigaria a duplicar em
`parcelar` toda a lógica de vínculo com fatura, `hash_dedupe` e descrição
`i/N` que `criar` já faz. Deletar e recriar dentro do mesmo `SAVEPOINT` custa
uma linha e não abre uma segunda fonte de verdade — se `criar` mudar, `parcelar`
acompanha de graça.

**Consequência: a operação é atômica ou não acontece.** Não existe instante em
que a compra esteja contada duas vezes, nem em que ela tenha sumido. Um teste
prova a metade feia: `numero_parcelas` inválido não deixa nem parcelamento nem
parcela para trás, e o lançamento original continua lá.

**O que `parcelar` recusa, e por quê.** Parcela de um parcelamento existente
(reparcelar reescreveria um total que não é dela), lançamento **conciliado**
(o extrato já bateu com aquela linha — regra 6.10), e transferência ou pagamento
de fatura (não são compra — regras 6.2 e 6.3). As três respondem 409.

**Tags passaram a valer para o parcelamento.** O formulário é o mesmo, e uma tag
marcada nele não podia sumir só porque o usuário digitou `10` num campo ao lado.
`parcelamentos.criar` aceita `tags` e as aplica a **cada** parcela.

**O rateio ficou em dois lugares, e isso é vigiado por teste.** A prévia do
formulário mostra *"9× de R$ 300,00 e 1× de R$ 300,05"* **antes** de salvar, e
para isso `src/web/formato.js` ganhou uma cópia de `ratear` — ele já espelha
`money.mjs` e `datas.mjs` de propósito, por ser a única fonte de formatação do
frontend (ADR-0011 e o cabeçalho do arquivo). Uma prévia que arredondasse por
conta própria mostraria na tela um valor de parcela que o banco não vai gravar.
`tests/cartao.test.mjs` compara as duas implementações em dez casos, incluindo
residual negativo e `n` grande. A autoridade continua sendo o servidor: a tela
só desenha, e o que ela desenha é conferido.

**Alternativa descartada.** Deixar como estava e documentar que "parcelamento se
faz em Faturas". É a resposta que transfere para o usuário o custo de saber onde
o app guardou uma regra — e o sintoma de que ela estava escondida foi
justamente alguém lançar uma compra parcelada sem encontrar o campo.

---

## ADR-0034 — A direção visual passa a ser de PAINEL, e o app se chama yFinnance

**Contexto.** A direção anterior ("documento financeiro sóbrio", ADR-0031)
acertou o essencial e continua valendo: hierarquia por tamanho e espaço, duas
vozes tipográficas, mono exclusiva de número, cor com função. O que ela não
resolvia:

- a lateral era branca com uma borda, isto é, **visualmente idêntica ao
  conteúdo**. O olho não tinha âncora e o app parecia um documento longo, não
  um lugar com cômodos;
- o número mais importante da tela chegava como texto solto numa fileira. Não
  havia onde pôr a variação contra o período anterior — a leitura "quanto" e
  "para onde" não cabiam no mesmo gesto;
- não existia barra superior: buscar, ver pendências e trocar tema estavam
  espalhados por tela.

**Decisão.** Lateral como **superfície sólida colorida**, barra superior fixa,
e o número em destaque vira **cartão** (`kpi`): ícone pastel que identifica,
valor grande em mono, pílula de variação, nota de apoio. O painel ganhou fluxo
de caixa em área/linha/barra e rosca de participação por categoria.

**A cor da marca é escolhida pelo usuário** (`data-cor` na raiz, seis opções).
Ela pinta lateral, botões e destaque — e **nunca** diz se um número é bom ou
ruim: entrada é verde e saída é vermelha em todas as seis. A paleta categórica
da rosca também exclui verde e vermelho, pelo mesmo motivo: reaproveitá-los
para "categoria 3" faria o gráfico mentir para quem lê rápido.

**O nome passa a ser yFinnance**, com marca própria: um "y" cujo braço direito
é uma reta ascendente terminada em ponto — em 16px ainda é um "y", grande é uma
linha de tendência. Duas retas e um círculo, porque favicon não tem espaço para
detalhe.

**Compatibilidade.** Nenhuma tela foi reescrita. Todas as classes que
`telas.js` emite continuam existindo — o que mudou foi como elas se parecem.
A única renomeação foi `.marca` → `.etiqueta` no componente de estado, porque
`.marca` disputava o nome com a marca do app e obrigava o CSS a uma lista de
seletores de escopo (`.tabela .marca`, `.alerta .marca`…) só para desempatar.

**Um portão novo, escrito por causa de um defeito real.** `node --check
arquivo.js` analisa o arquivo como **script CommonJS**, onde declarar duas
funções com o mesmo nome é legal; em módulo é `SyntaxError`. Uma função `passo`
duplicada passou pelo `--check` e o navegador recusou o `telas.js` inteiro — a
tela ficava presa em "Lendo o estado do servidor…", sem erro no terminal.
`local.test.mjs` agora analisa **todo** arquivo de `src/web` com
`--input-type=module --check`. Visto reprovando antes de valer.

---

## ADR-0035 — O assistente do Telegram, e por que não é WhatsApp

**Contexto.** Lançar despesa exige abrir o app, e o gasto acontece na rua. O
pedido era o do PlannerFin: mandar mensagem, áudio ou **foto do comprovante**
num chat e o lançamento aparecer categorizado.

**Isto contraria a restrição 2.1** ("zero rede"), e a contradição é assumida,
não escondida: o assistente é a primeira coisa deste app capaz de falar com a
internet.

**Decisão: Telegram, por long polling.** O WhatsApp Cloud API exige conta Meta
Business verificada, número dedicado e um **webhook com URL pública** — ou
seja, exigiria expor este app, que escuta só em `127.0.0.1` por decisão de
segurança (restrição 2.2). O Telegram abre uma conexão de **saída** e espera:
nenhuma porta aberta, nenhum túnel, nenhum endereço público. É a única forma de
ter bot sem desmontar a restrição.

**O que protege a invariante:**

- nasce desligado (`assistente_ativo = '0'`, migration 010) e exige
  `TELEGRAM_BOT_TOKEN` **e** `TELEGRAM_CHAT_ID` no `.env`;
- `local.test.mjs` mantém a lista de módulos que podem sair para a rede
  **fechada em três** (`pluggy-api`, `telegram`, `ia`) e a de hosts permitidos
  fechada em três. Um quarto de qualquer um dos dois reprova;
- o `chatId` não é opcional: sem ele, qualquer pessoa que descubra o bot lança
  despesa no banco alheio. Mensagem de outro remetente é ignorada **em
  silêncio** — responder "não autorizado" confirmaria a um estranho que o bot é
  de alguém e está ativo.

**Mensagem não é lançamento.** O que chega para em `entrada_mensagens` e só
vira transação por `entrada.confirmar`, que chama `transacoes.criar` — mesma
porta, mesmas validações, mesmo dedupe, mesmo log de auditoria de um lançamento
digitado à mão. É a escolha da `pluggy_staging` (ADR-0028), pelo mesmo motivo.
A mensagem crua **nunca** é reescrita nem apagada: é a prova de onde o número
veio, e é o que permite reinterpretar quando o parser melhorar.

**A categorização é minha, não do modelo.** Quatro fontes, da mais específica
para a mais genérica: o que eu já corrigi (exato), o que eu já corrigi
(contido), o meu histórico de lançamentos, e só então uma lista de palavras.
Confirmar na tela **ensina** — inclusive quando eu apenas concordo com o
palpite, porque concordar também é informação. Nada disso usa rede.

**A IA é opcional dentro do opcional**, e ligá-la exige `assistente_ia = '1'`
**e** `ANTHROPIC_API_KEY`. O que sai é a **imagem da nota** e o texto da
mensagem; saldo, extrato, nomes de conta e histórico não são enviados. O modelo
**extrai** (valor, data, estabelecimento) e a saída dele volta para o **mesmo**
`interpretar` das mensagens de texto — em vez de escrever direto nos campos —
para que exista um caminho só de "frase → lançamento". O prompt manda devolver
`null` quando não conseguir ler: um valor plausível e errado é pior que um
campo vazio, porque não pede conferência.

**Nada vira lançamento sozinho por padrão.** `assistente_lancar_direto` existe,
e mesmo ligado só passa o que tiver valor, conta, categoria **e** confiança
≥ 80. O custo de esperar é um clique; o de errar é um número errado no
relatório do mês.

**Três defeitos que só a execução revelou**, e que valem como aviso:

1. **o `CHECK` da migration 010 impedia EXCLUIR** qualquer lançamento vindo do
   assistente. `transacao_id` é `ON DELETE SET NULL`, e
   `CHECK (situacao <> 'lancada' OR transacao_id IS NOT NULL)` é reavaliado
   nesse UPDATE implícito e reprova. Nenhum teste do caminho feliz pegaria:
   eles confirmam e conferem o total, e **nunca voltam atrás**. Migration 011
   remove o CHECK; `lancada` com `transacao_id` nulo passou a ser o registro
   legítimo de "o lançamento foi excluído depois";
2. **o `.env` não era lido na subida.** `carregarEnv` vivia dentro de
   `pluggy-api.mjs` e só era chamado de dentro das funções da Pluggy — o
   assistente lia `process.env` no boot e encontrava vazio, **com o arquivo
   preenchido do lado**. Virou `core/env.mjs`, chamado uma vez em
   `servidor.mjs`;
3. **casar estabelecimento por substring é generoso demais.** Com
   `alvo.includes('mercado')`, a mensagem "mercado 45,90" herdava a categoria
   de `MERCADOLIVRE*4PRODUTO` — *Compras online*, plausível e errada. Achado em
   dado real, na primeira mensagem de verdade. Agora casa **palavra**, com
   folga de dois caracteres para plural.

---

## ADR-0036 — Sete abas em vez de treze, e o que mudou de casa

**Contexto.** O app tinha treze abas. Treze itens no mesmo nível não são
navegação: são um índice, e um índice obriga a decorar onde mora cada coisa.
Três pares eram, na prática, o mesmo assunto em telas separadas.

**Decisão.** Sete abas. O que saiu não perdeu função — mudou de casa, para
junto da atividade a que pertence:

| Saiu | Foi para | Por quê |
|---|---|---|
| Faturas, Importar | dentro de **Lançamentos** | fatura é o lançamento visto pelo cartão; importar é como o lançamento entra |
| Fluxo de caixa | dentro de **Relatórios** | é a oitava análise, e Relatórios já é a tela de análise |
| Contas | dentro de **Ajustes** | é cadastro, não análise — mexe-se nele três vezes por ano |
| Conferência | saiu da interface | a API e os testes ficam, então volta sem reescrever nada (regra 10 preservada) |
| Caixa de entrada | saiu | a confirmação passou para o chat, que é onde a mensagem nasce |
| Pluggy | removida do app | pedido do usuário. As tabelas da migration 009 ficam: migration aplicada é imutável |

**`comoVista` é a peça que tornou isso barato.** As telas embutidas foram
escritas como página inteira e começam pelo próprio `cabecalhoDeTela`. Em vez
de recortar ~500 linhas por tela, a hospedeira renderiza a tela inteira, retira
o cabeçalho e reaproveita as ações dele no seu próprio. Duas faixas de título
empilhadas seriam o sintoma de que a consolidação foi só cosmética.

**Categorias foi reescrita, não reestilizada.** Ela mostrava as 62 categorias em
quatro blocos de cartõezinhos iguais, com contagem de lançamentos como único
número. Três defeitos, todos atacados: **tudo tinha o mesmo peso** (Moradia, com
40% do salário, ocupava o mesmo espaço que uma categoria com um lançamento em
março); **não havia dinheiro na tela**, e contar lançamentos não distingue 12
cafés de 12 aluguéis; e os quatro tipos apareciam juntos, incluindo
"Transferências (sistema)", que não é escolha de ninguém. Agora é uma lista
ordenada por valor, com barra de participação, e vistas separadas por tipo.

**Assinaturas perdeu seis colunas.** Eram dez, e o que se quer saber de uma
assinatura é nome, quanto custa, de quanto em quanto tempo e se o preço mudou. O
resto continua a um clique, no detalhe — que já existia e ninguém abria, porque
a tabela dava a impressão de já mostrar tudo.

---

## ADR-0037 — A confirmação do assistente acontece no chat

**Contexto.** A `Caixa de entrada` (ADR-0035) existia porque as mensagens
precisavam de um lugar para esperar confirmação. Só que o gasto acontece na rua,
a mensagem é mandada na rua, e a confirmação ficava numa tela do computador —
isto é, o assistente economizava o lançamento e devolvia uma pendência.

**Decisão.** O bot responde com a proposta montada e **botões na própria
mensagem**: `✅ Lançar`, `🏷️ Categoria`, `❌ Descartar`. Confirmar é um toque, no
mesmo lugar onde a mensagem nasceu. A tela sumiu; a configuração do assistente
virou uma seção de Ajustes.

**O que a decisão obrigou a resolver:**

- **`allowed_updates` passou a incluir `callback_query`.** Sem isso o toque no
  botão não chega ao app, e o botão parece morto;
- **`answerCallbackQuery` é obrigatório**, mesmo sem texto: enquanto ele não
  chega, o Telegram gira um relógio no botão por até 30 s. É a diferença entre
  "travou" e "funcionou" na percepção de quem tocou. Ele é enviado ANTES do
  tratamento, para valer mesmo se o tratamento falhar;
- **a mensagem é reescrita, não respondida.** O "confere?" VIRA "lançado", no
  lugar onde estava — e os botões somem. Sem apagar os botões, tocar de novo
  numa mensagem antiga tentaria lançar duas vezes. Além disso, `processarToque`
  recusa agir sobre mensagem já resolvida: o botão pode ficar numa conversa
  antiga e o dedo escorregar meses depois;
- **escolher a categoria pelo botão LANÇA; escolher a conta NÃO.** A conta é
  pré-requisito (sem ela não há lançamento), então escolhê-la devolve a proposta
  completa para uma última olhada no valor. A categoria é a última incógnita, e
  aí confirmar e classificar são o mesmo gesto.

**A lista de categorias é ordenada pelo meu uso**, filtrada pelo tipo certo
(receita ou despesa), e limitada a oito. Uma lista alfabética das 62 exigiria
rolar o teclado inteiro para achar "Mercado".

---

## ADR-0038 — Autenticação com access e refresh token

**Contexto.** A identidade era um UUID gerado por inicialização, passado no
fragmento da URL. Adequado para um app local; insuficiente para um produto: não
há quem, não há senha, não há como revogar, não há como ter dois.

**Decisão.** Access token curto e sem estado, refresh token longo com estado,
rotativo e revogável. Zero dependência — `scrypt`, `randomBytes`, `createHmac`
e `timingSafeEqual` são de `node:crypto`, e o JWT é escrito à mão porque o
formato é simples e uma dependência a mais num caminho de autenticação é
superfície que eu não controlo.

**As escolhas que mais importam, e o porquê de cada uma:**

- **o segredo que assina o access token vive em MEMÓRIA**, sorteado a cada boot.
  Gravá-lo no banco o colocaria em todo backup e na exportação JSON. O custo é
  que reiniciar invalida os access vivos — e o cliente renova com o refresh, que
  está no banco. O usuário não vê nada;
- **o `alg` do cabeçalho é ignorado.** Aceitar o algoritmo que o próprio token
  declara é a falha clássica de JWT (`alg: none`; trocar HS256 por RS256 e
  assinar com a chave pública). Aqui só existe um algoritmo, e é o do servidor;
- **o access token fica em memória no cliente**, nunca em `localStorage`: os dois
  storages são legíveis por qualquer script, e um XSS levaria o token. Quem
  sobrevive ao reload é o refresh, em cookie `HttpOnly` + `SameSite=Strict` +
  `Path=/api/auth`;
- **a renovação é preventiva**, um minuto antes de expirar — e não uma reação ao
  401. Reagir ao 401 exigiria refazer a requisição, e a que falhou pode ter sido
  um POST: repetir uma mutação por conta própria é como se lança a mesma despesa
  duas vezes;
- **e-mail inexistente gasta o mesmo tempo de senha errada**, com um `scrypt`
  contra sal descartável. Sem isso, uma resposta em 1 ms e outra em 100 ms viram
  um oráculo de quais e-mails têm conta aqui.

**Criar a senha FECHA a porta que existia antes dela.** Enquanto não há conta,
o token de inicialização vale — é o app local de sempre. A partir da primeira
conta, ele deixa de valer para tudo que não seja `/api/auth/*`. Uma senha que
convive com um bypass é decoração.

⚠️ **Um defeito real, achado pelo teste de reuso.** A revogação da família
estava DENTRO da transação de rotação, junto do `throw` que a acompanha — e
`throw` dentro de `transacao` faz `ROLLBACK`. A família era marcada como
revogada e desmarcada no mesmo instante: o ataque era detectado, a resposta era
401, e **nada acontecia**; o token roubado seguia válido para a próxima
tentativa. Hoje a revogação é escrita fora da transação, antes do `throw`. O
teste que pegou isso (`REUSO de refresh derruba a família inteira`) verifica que
o token do DONO também cai — não há como saber qual das duas cópias é a boa.

⚠️ **Os dados ainda são de um dono.** Nenhuma tabela de domínio tem
`usuario_id`, e nenhuma consulta filtra por dono. Enquanto isso for verdade,
`auth.registrar_` **recusa** a segunda conta, com o motivo na mensagem. A
barreira está no código, não numa anotação que alguém leria depois do estrago —
e o isolamento por linha é a fase seguinte, a que falta para o app ser
multiusuário de verdade.

## ADR-0039 — A identidade yTech, e as quatro premissas que a medição derrubou

O yFinnance passa a ser, sem ambiguidade, o mesmo organismo que a página
institucional da yTech: o corte de canto a 45°, o ângulo reto, o nó quadrado, a
voz técnica em texto pequeno, o substrato de grafeno em WebGL, o retículo que se
prende, o texto que resolve a partir de ruído, as trilhas ortogonais, a
automontagem, e o som sintetizado.

Nada disso foi copiado por cima. O yTech é React + TypeScript + Vite; aqui são
ES modules puros, sem build e sem framework. O que atravessou foi a **regra**,
reimplantada no idioma daqui — e em quatro pontos a regra de lá não sobreviveu
ao contato com um app de dinheiro.

### 1. Um hex não serve aos dois fundos

O `estilo.css` afirmava, na primeira tela, que *"as seis foram conferidas contra
branco em contraste AA"*. Verdade — e por isso mesmo inútil contra o navy
`#06101d`. Medido:

| cor | contra navy | contra branco |
|---|---:|---:|
| azul `#2563eb` | **3.70** | 5.17 |
| verde `#059669` | 5.07 | **3.77** |
| violeta `#7c3aed` | **3.35** | 5.70 |
| grafite `#475467` | **2.48** | 7.69 |
| carmim `#e11d48` | **4.07** | 4.70 |
| âmbar `#d97706` | 5.99 | **3.19** |

Quatro reprovam AA no navy, e o grafite não alcança nem os 3:1 de componente. O
inverso também é verdade: as variantes que passam no navy reprovam no branco
(verde 2.54, âmbar 2.03).

A conclusão não é "escolher melhor". É que **um hex não serve aos dois fundos**,
e cada cor virou um par por tema — que é o que `--marca-lateral` já fazia
sozinha, sem ninguém ter generalizado. Os doze valores e os doze contrastes
estão comentados no arquivo.

⚠️ **O azul ficou em 4.09, e é o padrão.** Não foi clareado porque ele é o
`--acc-yfinnance` extraído da logo, e clareá-lo para ganhar 0,4 seria inventar a
cor do produto. A regra que resolve vale para as seis, e está escrita: **texto
corrido e valor monetário nunca usam `--marca`.** Eles usam `--tinta` (16.89) ou
as cores de função; `--marca` veste componente, onde o piso é 3:1. Onde ela
precisa virar texto, o app usa `--marca-hi` — 7.82.

**Cor de marca continua nunca dizendo positivo ou negativo.** Verde e vermelho,
sempre, em qualquer marca e em qualquer tema, inclusive na impressão.

### 2. O tema padrão inverteu, e o claro foi re-derivado

O escuro navy é a identidade da casa e passa a ser o default. O claro **não foi
abandonado**: mesma geometria, mesma tipografia, mesma linguagem HUD, mesmo
movimento, com a tinta invertida e o substrato desenhado em traço claro sobre
papel. Um app de dinheiro lido em sala clara precisa dele, e matá-lo seria
perder usabilidade em nome de estética.

Quem já tinha `auto` gravado continua em `auto`. A inversão vale para quem chega
sem preferência — reescrever a escolha de quem já escolheu seria decidir por ele.

### 3. `clip-path` recorta o anel de foco

O corte a 45° substitui `--raio`, que virou `0`. O efeito colateral não é
cosmético: o anel de `:focus-visible` é desenhado **fora** da caixa, e o clip o
corta — o elemento fica focado e sem indicação visível, que é defeito de
acessibilidade e não de estilo. Todo elemento cortado troca o `outline` por uma
sombra **interna**, que é pintada dentro da caixa e sobrevive ao recorte.

### 4. As primitivas vêm antes da conversão

`telas.js` tem 3.699 linhas e ~60 funções que montam DOM à mão, sem componente
reutilizável de verdade. Aplicar a identidade tela a tela produziria sessenta
cópias do mesmo cabeçalho, divergindo em silêncio, uma por vez, sem nada
reprovar.

Por isso as primitivas nasceram primeiro — `decodificar`, `trilha`, `rotuloHud`,
`vazioNaoMontado`, `alvoDoReticulo`, `led` — e a conversão passou por **pontos
únicos**: `cabecalhoDeTela` alcança todas as telas, `kpi()` alcança todo cartão,
`movimento()` toda linha da lista, `modal()` e `aviso()` todo som.

⛔ **`decodificar` NUNCA toca valor monetário, data ou saldo.** Um número que se
embaralha mostra, por alguns quadros, um valor que não existe — o mesmo defeito
que a rede de segurança do `anim.contar` foi escrita para impedir. Para número
existe `contar`, que interpola em centavos inteiros e escreve o final antes de
animar. E o subtítulo das telas não é decodificado pelo mesmo motivo: ele
carrega competência.

---

### O three não é UMD, e isso saiu melhor

O three abandonou o build UMD na r160. Ele entra por `import()` dinâmico dentro
de `substrato.js`, e não por `<script defer>` como as outras três — o que também
o tira do caminho crítico: ele é o maior artefato do app (733 KB contra 325 das
outras três somadas) e como script no `<head>` atrasaria a primeira pintura de
**toda** tela, inclusive as que não têm substrato nenhum.

São dois arquivos, com os nomes de origem, porque `three.module.min.js` abre com
`import … from "./three.core.min.js"`. Renomeá-los obrigaria a editar o build, e
um vendor editado deixa de ser o artefato publicado: a próxima atualização perde
o remendo em silêncio.

### As fontes são hospedadas aqui

Chakra Petch, Space Grotesk e JetBrains Mono são OFL 1.1 — 14 `.woff2`, 272 KB,
`latin` + `latin-ext`. O download aconteceu **uma vez**, em desenvolvimento, por
`infra/baixar-fontes.mjs`; em runtime a CSP declara `font-src 'self'` e nada sai
desta máquina.

⚠️ Um `<link>` para o Google Fonts funcionaria perfeitamente na máquina de quem
tem internet, e falharia **em silêncio** — caindo para a pilha do sistema — na
máquina de quem não tem. Que é exatamente o usuário que a restrição 2.1 protege.
O `latin-ext` não é opcional pelo mesmo motivo: sem ele os glifos de português
caem para a fonte do sistema **no meio** de uma palavra acentuada.

---

## Os quatro defeitos que a verificação achou

Nenhum deles apareceu lendo código.

### ⛔ 1. O app ficava em branco para sempre numa aba em segundo plano

A automontagem esconde o conteúdo (`body[data-montando] .app { visibility:
hidden }`) e o progresso era movido por `requestAnimationFrame` — que o navegador
**não dispara** enquanto a página não compõe quadros. Medido numa aba oculta:
`pct: 000%`, `visibility: hidden`, **224 segundos depois**.

O gatilho é banal: `iniciar.bat` abre o navegador, e basta a janela nascer atrás
de outra, ou o usuário trocar de aba nos dois segundos da subida. O que ele
encontra ao voltar é um app que "não abriu".

É a **mesma armadilha** que o `anim.contar` documenta — animação interrompida
deixando na tela um estado que não é o correto — numa forma pior: lá sobra um
número parcial, aqui não sobra nada. A correção são duas redes (`setTimeout`,
que corre com o relógio de parede, e `visibilitychange`) mais progresso derivado
do relógio em vez de acumulado quadro a quadro.

> **A lição, e ela é geral:** toda vez que a apresentação **esconde** conteúdo,
> o caminho que o revela precisa de uma rede que não dependa de quadro nenhum.

### ⛔ 2. A trilha nunca acendia uma etapa, e não havia erro nenhum

`svg()` é irmão de `el()` mas **de propósito não traduz nada**: em SVG o nome do
atributo é `stroke-width`, e traduzir camelCase criaria uma segunda grafia. O
preço é que o atalho `dados` não existe lá — e usá-lo produz um atributo
literalmente chamado `dados` com o valor `[object Object]`.

Nenhum erro, nenhum aviso, e a trilha simplesmente nunca acendia. Achado medindo
`[data-vencida="true"]` no navegador, e não lendo o código.

### ⚠️ 3. O portão do vendor estava certo, e o meu instrumento estava errado

`three.core.min.js` **contém `fetch(`**, no `FileLoader`. Fingir que não seria
pior do que dizer a verdade, então a isenção foi registrada — mas ela **não fica
sozinha**. Uma isenção documentada é a forma mais confortável de um defeito
sobreviver: ela faz o portão passar e chega com a justificativa pronta. Ela
custou dois portões novos:

- **`SUBSTRATO — a malha não carrega ativo nenhum`** varre o nosso código e
  reprova no dia em que alguém acrescentar uma textura, que é o dia em que a
  isenção deixaria de valer;
- **`SUBSTRATO — a CSP bloqueia qualquer destino externo`** prova que a barreira
  é do navegador (`connect-src 'self'`), e não promessa nossa.

⚠️ **E o número da isenção estava errado na primeira medição.** Contei com
`grep -c`, que conta **linhas** — e o build é minificado, então as três
ocorrências moram na mesma linha. Medi 1 onde havia 3. A varredura que se escreve
para medir o estrago erra nas duas direções, e essa errou para o lado
**otimista**, que é o que ninguém investiga. O portão passou a usar a mesma conta
da asserção.

### ⚠️ 4. Uma reprovação que não é minha

`DoD — zero dependência de NPM` reprova porque existe um `node_modules/` na raiz.
**Medido na baseline, antes de qualquer mudança: 411 passam, 1 reprova, e é esta.**
Ela não foi tocada — apagar `node_modules` é destrutivo e está fora do escopo
deste trabalho —, mas fica registrada aqui em vez de continuar sendo um vermelho
que todo mundo aprende a ignorar.

---

## Degradação, verificada no navegador

Não afirmada — executada, com os arquivos movidos do disco e a página recarregada:

| cenário | resultado medido |
|---|---|
| sem `three.module.min.js` | app **inteiro**, gradiente CSS no lugar, montagem fecha, login funciona, bevel intacto, `indisponivel: true` reportado |
| sem o `vendor/` todo | as quatro ausentes, app **inteiro**, identidade intacta — bevel, fontes, HUD e retículo não dependem de biblioteca |
| malha de pé | 38.347 de 38.400 pixels acesos no centro do framebuffer, cor média `rgb(34,64,103)` |

`prefers-reduced-motion` não foi executado neste ambiente (a Browser pane não
compõe quadros). O caminho existe e é o mesmo do yTech — malha em um quadro
estático montado, retículo não montado, `decodificar` devolvendo o texto final,
`anim` inteiro em repouso —, mas **está afirmado, não medido**, e é a primeira
coisa a verificar na próxima sessão.

---

## Correção: o retículo nasce DESLIGADO

Entregue ligado, porque é um dos comportamentos-assinatura. **Na primeira
sessão de uso real, a falta do mouse normal foi a primeira coisa notada** — e a
objeção é correta: o retículo esconde o cursor nativo da página inteira, e isso
é uma troca real. Ele ganha em leitura de linha (o rótulo carrega contraparte,
categoria e valor sem o olho sair da posição) e perde em tudo que o cursor do
sistema já resolvia — arrastar seleção, mirar num alvo de 12px, e sobretudo a
memória muscular de quem abre o app todo dia.

Num app de dinheiro, *"eu não consigo usar o mouse do meu jeito"* é motivo
suficiente. Ele passa a ser **opcional e desligado por padrão**, em Aparência,
com a escolha persistida.

⚠️ **E desligá-lo levaria a informação junto, se não fosse resolvido.**
`alvoDoReticulo` **remove** o `title` de propósito — dois balões sobre a mesma
linha, um do navegador com um segundo de atraso e um nosso imediato, seriam a
mesma informação em dois lugares. Com o retículo desligado, isso deixaria o
cartão e a linha mudos.

A correção promove `data-cursor` + `data-cursor-valor` para `title` **no
`pointerover`**, e não na criação do nó: as telas são reconstruídas a cada
navegação e a preferência pode mudar no meio, então o momento do hover é o
único em que os dois estados já são conhecidos. Medido: com o retículo
desligado, o cartão de saldo ganha
`title="Saldo consolidado · R$ 19.629,86"`.

A promoção vale também onde o retículo **nunca** vai existir — toque e
movimento reduzido —, e ali ela é a única forma de o rótulo chegar a alguém.

O laço de animação continua vivo quando desligado, sem fazer trabalho: matá-lo
economizaria um `if` por quadro e custaria um segundo caminho de
inicialização para religar, com a chance de os dois divergirem.

## A marca: o desenho anterior não era a logo

`marcaY()` desenhava um **"y" minúsculo** com braço ascendente terminado em
ponto. Bonito, coerente com a linguagem da yTech — e não era a logo do produto.

A logo real (`Logos/yFinnance.png`) é um **Y maiúsculo que também é símbolo de
moeda**: duas barras horizontais atravessando a haste, como no ¥, com o braço
direito terminando num nó circular. As duas leituras no mesmo traço são o ponto
— é a inicial da casa **e** é dinheiro. Sem as barras, metade do significado
some.

**A geometria foi medida, não estimada.** O PNG foi decodificado (IHDR → IDAT →
inflate → unfilter) e varrido linha a linha; os números abaixo são posições
reais, convertidas para o `viewBox` de 32:

| elemento | medida |
|---|---|
| haste | x 15.36–16.92 (centro 16.14, espessura 1.56) |
| nó do braço direito | centro 22.3 / 8.7, raio 2.15 |
| barras | y 20.47 e 22.28, x 12.6–19.75, espessura 0.92 |
| extensão total | y 6.23 → 27.56 |
| raio do canto | 6.0 em 32 |
| gradiente | `#3677f0` (topo-esq) → `#1f54df` (baixo-dir), centro `#2463e9` |

A conferência foi feita com **o mesmo instrumento nos dois lados**: o SVG novo
foi rasterizado a 1254px no navegador e submetido ao mesmo perfil por linha que
mediu o PNG. Desvio máximo: **0,18 em 32 unidades — 0,56%.**

⚠️ **A primeira versão errou o braço direito em 0,5 unidade**, e a rasterização
mostrou. Eu havia desenhado os dois braços como um `V` de traço único, com
vértice comum. Na logo eles **não** convergem no mesmo ponto: o esquerdo entra
na haste em y≈17.95 e o direito em y≈18.39, e é essa assimetria que dá o
desequilíbrio do desenho. Os dois pontos passaram a ser **resolvidos** — cada
reta é a que passa pelo centro medido do braço e pelo topo dele —, não
escolhidos.

⚠️ **`--acc-yfinnance` (#2e6bf2) cai dentro do gradiente medido.** A logo
**confirma** o token que o `ADR-0039` já usava; ele não foi escolhido ao lado
dela. É a premissa da yTech se verificando: a paleta foi extraída, não inventada.

### A logo é o único elemento que não segue `data-cor`

A primeira versão derivava o quadrado de `--marca`, para respeitar a cor
escolhida pelo usuário. **A medição derrubou:** com o glifo branco — que é o da
logo —, quatro das seis reprovam no tema escuro (âmbar 2.54, grafite 3.08,
verde 3.11, carmim 3.32), porque essas seis foram deliberadamente clareadas
para funcionar como acento sobre navy. Sobre o azul da logo o branco mede 4.16
no ponto mais claro e 6.19 no mais escuro.

A decisão que resolve não é ajustar a mistura: é que **a cor escolhida recolore
o acento do app, não a identidade do produto.** Recolorir a logo em seis
variantes é o que faz uma marca parecer caseira, e a própria yTech resolve
assim — `--acc-yfinnance` é fixo por produto.

Há um portão para isso, porque a regressão é convincente: *"o símbolo não segue
a cor que eu escolhi"* parece esquecimento, e a correção óbvia reintroduz o
defeito sem nada reclamar.

### ⛔ O favicon deixou de ser SVG, e o sintoma era mudo

Um comentário do `favicon.svg` citava o token de acento **pelo nome do CSS**,
com os dois hifens. `- -` é **ilegal dentro de comentário XML**: o arquivo
inteiro deixa de ser SVG válido, o navegador não desenha o ícone, e **não
reclama em lugar nenhum**.

É a mesma família da armadilha que este projeto já registrou duas vezes — *o
comentário que explica a regra é o que quebra a regra*. Achado com `DOMParser`
no navegador; nenhuma leitura do arquivo o pegaria.

Portão novo, e ele verifica também comentário aberto sem fechar e elemento sem
fechamento. Mais a conferência que de fato importa: o favicon rasterizado a
16px ocupa **26 de 256 pixels** com o glifo — ele sobrevive ao tamanho em que
vai ser visto.

⚠️ **O favicon é MAIS GROSSO que a logo, de propósito.** A logo mede 1,56 de
haste e 0,92 de barra em 32; a 16px isso dá 0,78 e 0,46 pixel, e meio pixel
vira um cinza chapado. Aqui a haste vai a 2,7 e as barras a 1,9. As proporções
e as posições continuam sendo as da logo: **o que engorda é o traço, não a
forma.** Um portão exige que os dois desenhos partilhem os mesmos pontos.

## O que este ADR não fez

**Três telas foram convertidas** — painel, lançamentos e importação —, e com
elas todas as que passam por `cabecalhoDeTela`, `kpi`, `movimento`, `modal` e
`aviso`. As demais ~57 funções de montagem de `telas.js` **não** foram
revisitadas uma a uma: elas herdaram a paleta, a geometria e a tipografia por
variável, mas não ganharam retículo, trilha nem estado vazio não-montado.

Isso é trabalho mecânico e sem decisão nova pendente — as primitivas existem, e
é por isso que elas vieram primeiro.

---

## ADR-0040 — O app passa a poder ser HOSPEDADO, e o que isso custou

> ⛔ **REVOGADO EM PARTE pelo ADR-0060 (19/08/2026).** A §1 deste ADR — *"por que
> a API NÃO roda no Vercel"* — deixou de valer: o dono do produto reabriu a
> decisão e escolheu migrar para Postgres/Supabase com a API dentro do Vercel,
> **contra** a medição registrada abaixo, que o ADR-0060 §2 repete na íntegra. A
> §2 (a janela de exposição) e a §3 (as cinco camadas) **continuam valendo**.
> ADR revogado não se apaga: a medição da §1 é o que dá tamanho ao que foi
> assinado no lugar dela.

O yFinnance nasceu local por decisão, e o README dizia "sem hospedagem, sem
cloud, sem Docker, sem conta em serviço nenhum". Isso mudou por pedido do dono
do produto: a interface passa a ser servida pelo Vercel, com deploy automático a
cada push em `master`, e a API passa a rodar num host com disco persistente.

O modo local **não mudou** — continua sendo o default de todo caminho, e o que
este ADR registra é o que foi preciso acrescentar ao lado dele.

### 1. Por que a API NÃO roda no Vercel

Medido antes de decidir:

| | |
|---|---:|
| funções de domínio exportadas | 142 |
| delas, `async` | **2** |
| handlers `async` em `api.mjs` | **0** |
| chamadas síncronas ao banco | **413**, em 17 arquivos |
| blocos `transacao(db, fn)`, com SAVEPOINT aninhado | 33 |

O servidor é síncrono de ponta a ponta, porque `node:sqlite` expõe
`DatabaseSync`. **Todo** banco alcançável pela rede — Turso, Neon, Vercel
Postgres, Supabase — tem cliente assíncrono, e não existe driver síncrono para
banco remoto. Rodar a API em serverless exigiria converter as 142 funções, as
413 chamadas, os 33 blocos de transação e os 434 testes para `async`, num
ledger financeiro.

Um host com volume persistente roda o `node:sqlite` praticamente intacto. É o
caminho escolhido. A divisão fica: **Vercel serve `src/web/`; o `/api/*` de lá é
encaminhado para o host da API** por `api/[...caminho].mjs`.

O encaminhamento é proxy, e não URL absoluta no front, para preservar três
coisas de uma vez: o portão `DoD — o app.js só fala com a própria origem`,
a ausência de CORS, e o `SameSite=Strict` do cookie de refresh.

### 2. ⛔ A janela de exposição, que era o defeito de verdade

`identificar()` tem esta linha, e ela está certa para o app local:

```js
if (!temUsuarios) return { ok: true, usuario: null, modo: 'local' };
```

Sem conta cadastrada, o token de inicialização libera a API inteira. Em
`127.0.0.1` isso é o que permite abrir o programa e usar antes de criar login.
**Público, entrega o financeiro a quem descobrir a URL** — e, como `registrar_`
aceita **uma** conta e recusa a segunda, um estranho que chegasse primeiro
viraria o dono, para sempre.

Hospedado, portanto, banco sem dono atende exatamente três caminhos —
`/api/saude`, `/api/auth/estado` e `/api/auth/registrar` — e o cadastro exige o
header `X-Provisionamento` batendo com `YF_SEGREDO_PROVISIONAMENTO`, comparado
em tempo constante, com mínimo de 32 caracteres.

Isso é medido por `tests/hospedado.test.mjs`, e o caso que guarda a janela
percorre cinco rotas de dados exigindo 401 em todas.

### 3. As cinco camadas de `seguranca.mjs`, uma a uma

| | Local | Hospedado |
|---|---|---|
| 1. bind | `127.0.0.1`, faixa 8734–8743 | endereço aberto, `PORT` da plataforma |
| 2. guarda de loopback | ativa | **desligada** — recusaria 100% do tráfego real |
| 3. allowlist de `Host` | `127.0.0.1:porta` | `YF_HOSTS`, mais loopback |
| 4. token de inicialização | ativo | **desligado** — é entregue abrindo o navegador em `#token=`, e não há navegador do outro lado |
| 5. `Origin` + método | `http://127.0.0.1:porta` | **só** `https://<host>` |

As camadas 2 e 4 não foram enfraquecidas: elas foram **substituídas** pela
autenticação de `auth.mjs`, que hospedado passa a ser obrigatória — é o
parágrafo 2 acima.

O loopback continua na allowlist da camada 3 de propósito: o healthcheck da
subida e o do orquestrador batem no container por `127.0.0.1`. Isso não
reabre DNS rebinding, que é o que a camada 3 impede — `127.0.0.1` não serve de
alvo — e forjar esse `Host` de fora não rende nada, porque as rotas de dados
seguem exigindo access token e mutação segue exigindo `Origin` HTTPS.

### 4. O cookie ganhou `Secure`, e o apagamento também

`seguranca.mjs` previa isto por escrito: *"Em servidor de verdade, com TLS, esta
é a primeira linha a mudar — e é por isso que ela está isolada aqui"*. A
previsão estava certa e o isolamento pagou: foram seis chamadas, num arquivo.

⚠️ `cookieApagado()` precisou do mesmo tratamento, e por um motivo que não é
simétrico por acaso: o navegador trata `Secure` como parte da **identidade** do
cookie. Apagar sem o atributo deixaria o cookie seguro **vivo** depois do
logout.

### 5. O que o portão do endereço passou a garantir

`DoD — o endereço de escuta é 127.0.0.1 e não é configurável` deixou de ser
verdade e foi reescrito. A garantia antiga era "é impossível abrir"; a nova é:

- o default é `127.0.0.1` em todo caminho, inclusive no parâmetro de `escutar`;
- abrir exige o opt-in exato `YF_MODO=hospedado`, e `modo.mjs` **falha fechado**
  em qualquer outro valor — medido contra 10 variações;
- existe **uma** fonte para o endereço aberto, e a varredura que proíbe a
  literal solta continua valendo (por isso `ENDERECO_HOSPEDADO` é montado por
  partes).

Trocar a garantia sem registrar por que transformaria o portão em decoração.

### 6. Dois defeitos meus, achados relendo e não executando

**O `.dockerignore` excluía `src/web/`.** `rotas.mjs` monta o mapa de estáticos
na carga do módulo e deriva a lista de fontes de `fs.readdirSync(DIR_WEB/fontes)`.
Sem a pasta, o import lança antes do primeiro log e o container morre com um
erro que não menciona nem web nem fonte.

**O teste do modo reprovou a si mesmo.** Listei `HOSPEDADO ` entre os valores
que não podem ligar o modo e, três linhas abaixo, afirmei que `  Hospedado  `
liga. `lerModo` normaliza com `trim().toLowerCase()`, e normalizar é o certo:
variável vinda de painel de plataforma quase sempre carrega espaço, e recusar
por isso daria um servidor preso ao loopback com a configuração aparentemente
correta — o modo de falhar mais difícil de diagnosticar.

### 7. Dívidas conhecidas deste desenho

- **Corpo acima de ~4,5 MB não passa pelo proxy.** `rotas.mjs` aceita 32 MB
  (`LIMITE_CORPO`, dimensionado para "um OFX de anos inteiros") e a função do
  Vercel corta antes. A plataforma responde 413 na borda, então não há como
  traduzir a mensagem de dentro. Importação grande precisa de outro caminho.
- **`docker build` não foi executado.** O daemon está parado nesta máquina. O
  Dockerfile é revisão, não medição.
- **`YF_DIR_DADOS` tem de ser variável de ambiente de verdade**, não linha do
  `.env`: `app.mjs` a lê na carga do módulo, antes de `carregarEnv()`.
- **Um único dono, e nenhum isolamento por usuário.** `registrar_` já recusava a
  segunda conta porque nenhuma tabela de domínio tem `usuario_id`. Hospedar não
  muda isso, mas aumenta a consequência: não convide ninguém.

### 8. As variáveis do modo hospedado

| variável | obrigatória | o que é |
|---|---|---|
| `YF_MODO` | sim | exatamente `hospedado`; qualquer outra coisa é local |
| `YF_HOSTS` | sim | domínios aceitos no `Host`, separados por vírgula |
| `YF_DIR_DADOS` | sim | caminho do volume persistente |
| `YF_SEGREDO_PROVISIONAMENTO` | sim | ≥ 32 caracteres; libera o cadastro do dono |
| `PORT` | sim | injetada pela plataforma |

No Vercel, uma só: `API_ORIGIN`, a URL do host da API. Sem ela, o proxy responde
503 com o motivo escrito, em vez de um 502 que pareceria API fora do ar.

### 9. O `vercel.json` não aceita comentário, nem pela convenção `"//"`

A primeira versão deste arquivo trazia a explicação do desenho dentro do
próprio JSON, na convenção `"//"` que boa parte do ecossistema aceita. O Vercel
valida o schema **estritamente** e recusou o deploy inteiro:

```
The `vercel.json` schema validation failed with the following message:
should NOT have additional property `//`
```

⚠️ **E ele falha ANTES de construir**, então não há log de build para consultar
— `get_deployment_build_logs` responde *"No build log events found"*, que soa
como problema de permissão. O motivo real só aparece no campo `errorMessage` do
próprio deployment.

A prosa foi para cá. E como `vercel.json` passou a ser uma **segunda fonte** dos
cabeçalhos de segurança — inevitável, porque o Vercel serve `src/web/` como
arquivo estático sem passar pelo Node, então `cabecalhosDeDocumento()` não roda
lá —, nasceu o portão `VERCEL — os cabeçalhos servidos pelo Vercel são os mesmos
que o Node serve`. Ele importa `CSP` e `cabecalhosBase()` de `seguranca.mjs` e
compara valor a valor, proíbe a chave `"//"` que derrubou o deploy, e crava
`outputDirectory: src/web` — servir a raiz do repositório publicaria código,
testes e documentação.

Visto reprovando nas duas sabotagens antes de valer: chave `"//"` acrescentada,
e `'unsafe-inline'` injetado na CSP do Vercel.

### 10. O Vercel injeta um `<script>` de CDN no HTML, e a CSP o barra

Medido no primeiro preview verde: o Vercel acrescenta ao fim do documento

```html
<script async data-explicit-opt-in="true" src="https://vercel.live/_next-live/feedback/feedback.js"></script>
```

Num app cuja identidade é `script-src 'self'` e "nenhuma vem de CDN", isso é o
oposto do combinado. **A CSP segurou** — a tag entra no HTML e o navegador
recusa carregá-la —, e é a primeira vez que a política é exercitada contra algo
que não fomos nós que escrevemos.

Ainda assim é injeção de terceiro no documento, e vale desligar em
*Project Settings → Deployment Protection → Vercel Toolbar*. Fica registrado
para que ninguém "conserte" a CSP ao ver o erro no console: **o erro é o portão
funcionando.**

Também medido: o Vercel serve os estáticos com `access-control-allow-origin: *`.
Não afeta este app — não há credencial em resposta estática e o `/api/*` passa
pela função, que não devolve esse cabeçalho —, mas é diferente do que o Node
serve, e por isso está escrito aqui.

---

## ADR-0041 — Isolamento entre assinantes: uma instância por cliente

**Contexto.** O app vai ganhar assinatura paga via Stripe, para hospedar
clientes que compraram acesso. Isso muda o modelo de ameaça pela segunda vez: de
*"um dono, uma instância"* para *"vários clientes pagantes"*. O custo de errar
deixa de ser o próprio bolso e passa a ser o dinheiro de outra pessoa.

### 1. O fato que bloqueia tudo

`src/migrations/012-autenticacao.sql:33`, escrito na época pelo próprio autor:

> ⚠️ Os dados ainda são de UM dono: nenhuma tabela de domínio tem `usuario_id` e
> nenhuma consulta filtra por dono. Enquanto isso for verdade, criar um segundo
> usuário dá a ele acesso aos MESMOS dados.

Reconfirmado em 16/08/2026, e não é afirmação de ausência escrita por raciocínio
— é o comando:

```
grep -rn "usuario_id" src/migrations/*.sql | grep -v "012-autenticacao"
→ vazio
```

Só a tabela de autenticação conhece usuário. **Vender assinatura no schema atual
faz cada cliente pagante ver as finanças de todos os outros.** Não é um bug a
corrigir depois da venda: é o produto entregando o oposto do que vende.

### 2. As duas arquiteturas, medidas

| | **A — instância por assinante** | **B — multi-tenant num banco** |
|---|---|---|
| Isolamento | físico: um arquivo SQLite por cliente | lógico: `usuario_id` em toda tabela e todo `WHERE` |
| Mudança no domínio | **nenhuma** | 142 funções, **413 chamadas síncronas** em 17 arquivos |
| Risco de vazamento | errar o roteamento de arquivo | **um `WHERE` esquecido em 413 pontos** |
| Custo dos testes | seguem valendo | reescrever todos com dono |
| Backup/restauração | por cliente, já funciona | recortar por dono |
| Exclusão (LGPD) | apagar um arquivo | `DELETE` em cascata por toda tabela |
| Custo operacional | volume e processo por cliente | um banco |

### 3. Decisão: **A**, por aritmética de risco

Não por elegância. Em **B**, cada um dos 413 pontos é uma chance de vazar
extrato bancário entre clientes pagantes, e **nenhum teste atual pega isso**,
porque todos rodam com um dono só — a suíte ficaria verde durante todo o período
em que o vazamento existisse. É exatamente a forma de defeito que este projeto já
encontrou duas vezes nesta semana: a regra 2 tinha teste e não tinha portão
(§A.4), e quatro rotas de autenticação estavam mortas sob uma suíte verde (§A.2).

Em **A** o isolamento é propriedade do sistema de arquivos, não da disciplina de
quem escreve `SELECT`. E preserva o que torna este projeto correto: `node:sqlite`
síncrono, `STRICT`, transação com SAVEPOINT, e os 466 testes.

**Consequência aceita:** volume e processo por cliente, e um passo de
provisionamento que hoje não existe. É custo operacional, pago em dinheiro e em
automação — não em risco de vazar dado financeiro alheio.

### 4. O que a decisão obriga, antes de qualquer linha de Stripe

1. a resolução do diretório do tenant acontece **num lugar só**, como `modo.mjs`,
   e **falha fechado**: tenant não resolvido, ou resolvido para vazio, é **erro**.
   Um default aqui serve o banco de outra pessoa;
2. portão anti-vazamento com **dois tenants reais**, provando que consulta,
   backup e exclusão de um não alcançam o outro, e que o caminho não aceita
   traversal — a mesma disciplina do mapa explícito do ADR-0009;
3. o registro de assinante (quem é, qual tenant, estado da assinatura, ids do
   Stripe) vive **fora** do banco financeiro do cliente. O banco do cliente
   **não conhece o Stripe**;
4. `registrar_` recusa a segunda conta **de propósito** — é a barreira que
   segura o item 1 deste ADR. Ela só pode ser afrouxada **depois** de (2) estar
   verde. Nesta ordem, sem exceção.

### 5. Parâmetros de negócio, decididos pelo dono do produto

Registrados aqui para não serem inventados depois — em app que cobra, chute é
cobrança errada:

| | |
|---|---|
| período de graça após `invoice.payment_failed` | **3 dias** |
| retenção dos dados após cancelamento | **90 dias**, com exportação disponível |

O preço e o `STRIPE_PRICE_ID` **não** entram no código: vêm do ambiente.

### 6. O que este ADR NÃO decide

O webhook, o entitlement e a nova saída de rede (`api.stripe.com`) ficam para o
**ADR-0042**, e o modelo de ameaça consolidado do SaaS pago para o **ADR-0043**.
Os dois só serão escritos quando o código existir — um ADR descrevendo mecanismo
que ainda não roda é a "barreira afirmada" que este repositório já pagou caro
para aprender a não escrever.

### 7. Adendo, escrito depois de executar a Fase B (16/08/2026)

A decisão do §3 se manteve, e **nenhuma linha de domínio precisou mudar** — a
aposta do §2 estava certa. O que a execução corrigiu foram duas coisas que este
ADR e o prompt da Fase B davam por certas.

#### 7.1 ⛔ O access token valia em TODOS os assinantes

Não previsto por este ADR, achado ao ligar `core/tenant.mjs`. Medido antes da
correção:

```
token emitido no tenant A verifica no processo todo? true
payload: {"sub":1,"email":"a@a.com","papel":"dono","iat":…,"exp":…}
carrega tenant? false
```

Duas propriedades se somam, e **nenhuma é defeito sozinha**: `SEGREDO` é
sorteado uma vez por processo, então todo assinante servido por ele compartilha
a chave de assinatura; e na arquitetura A o primeiro usuário de cada banco
recebe `usuario_id = 1`. Juntas, o `sub` não distingue ninguém — `sub: 1` é o
dono de todos os assinantes ao mesmo tempo.

O §3 diz que em **A** *"o isolamento é propriedade do sistema de arquivos, não
da disciplina de quem escreve `SELECT`"*. Continua verdade **para os dados**, e
era falso para a **identidade**: o arquivo isola o banco e não isola o token que
escolhe qual banco abrir. O token ganhou `ten`, conferido nos dois sentidos.

⚠️ O defeito estava **dormente** — com um assinante só não há segundo banco a
alcançar — e acordaria exatamente no passo seguinte deste ADR. É a forma mais
cara de defeito deste repositório: nasce pronto, espera outra tarefa, e é
invisível à revisão da tarefa que o introduziu.

#### 7.2 O item 4 do §4 estava certo pela metade

O §4.4 diz que `registrar_` recusar a segunda conta é a barreira que segura o
item 1, e que ela *"só pode ser afrouxada depois de (2) estar verde"*. Medido:

```
DOIS ASSINANTES, cada um com seu dono: OK — SEM TOCAR em registrar_
barreira por tenant INTACTA: 409 - já existe uma conta neste app; …
```

Ela **não precisa ser afrouxada nunca**. Em **A**, `registrar_` conta os
usuários *daquele* banco, e dois assinantes são dois primeiros donos em dois
arquivos. Afrouxá-la não destravaria nada: abriria o cadastro de um segundo
usuário **dentro** do banco de um cliente pagante — o vazamento do §1 numa forma
pior, um estranho entrando pela porta da frente em vez de um cliente vendo o
dado do outro por engano.

A barreira **fica**, e agora tem portão (`tests/provisionar.test.mjs`). O que
faltava não era afrouxar a negação do segundo usuário, e sim ter um caminho que
cria o **próximo assinante** — `src/provisionar.mjs`.

#### 7.3 Decidido pelo dono do produto: **subdomínio por assinante**

A pergunta que este ADR não fazia: como uma requisição HTTP diz de qual
assinante ela é. Decidido `alice.yfinnance.app` → tenant.

O que a torna segura já existe: o header `Host` é validado contra `YF_HOSTS`
(camada 3 de `modo.mjs`), e a sessão continua sendo validada **dentro do banco
daquele tenant**, com o token vinculado pelo §7.1. Apontar o `Host` para o
domínio de outro cliente dá **401**, não vazamento — a autorização não vem do
nome, vem do token, e o token é de um assinante só.

Custo aceito: DNS curinga e certificado curinga. Fica para o **ADR-0042**, com
o código.

#### 7.4 O que a Fase B NÃO fez, e não deve ser presumido

`ctx.tenant` existe e é conferido, mas **quem o preenche é o chamador de
`criarServidor`** — não há resolução por `Host` ainda, e o bootstrap
(`servidor-hospedado.mjs`) continua servindo um tenant só. O provisionamento
tem função (`provisionarAssinante`) e **não tem rota HTTP**: quem autoriza
continua sendo o segredo do ADR-0040, e a troca para "quem autoriza é a
assinatura paga" é da Fase C. Os dois caminhos **não** estão abertos ao mesmo
tempo, e é de propósito que a decisão não esteja enterrada em
`provisionar.mjs`.

---

## ADR-0042 — Stripe: webhook, entitlement, subdomínio e a terceira saída de rede

**Contexto.** O ADR-0041 decidiu *isolar* assinantes e a Fase B executou o
isolamento, sem escrever uma linha de Stripe. Falta o que transforma o registro
de assinantes num produto pago: saber quem pagou, saber por quanto tempo, e
saber de qual assinante é uma requisição.

Este ADR registra as quatro decisões da Fase C. Cada uma tem portão, e cada
portão foi **visto reprovando** antes de valer.

### 1. A verificação do webhook é escrita à mão, sem SDK

`node:crypto` faz HMAC-SHA256 sobre `<t>.<corpo cru>`, compara com
`timingSafeEqual` e recusa fora de uma janela de 300 s. Cabe em trinta linhas;
o SDK oficial traria uma árvore de dependências no caminho do dinheiro, contra
o ADR-0002.

Três detalhes que não são estilo:

- **o corpo entra como `Buffer` e a função RECUSA texto ou objeto.** Reserializar
  um JSON muda espaço em branco e ordem de chave, e a assinatura deixa de casar
  — com um sintoma que aponta para o lugar errado (*"o Stripe mandou assinatura
  errada"*). Recusar faz o defeito aparecer em quem já tinha feito `JSON.parse`;
- **a janela vale dos DOIS lados.** Carimbo no futuro também é recusado, senão
  relógio adiantado (ou forjado sobre um HMAC roubado) vira brecha permanente;
- **vários `v1` são aceitos.** É o caso normal durante rotação do segredo do
  endpoint: o Stripe assina com o antigo e o novo ao mesmo tempo.

⚠️ **O portão de comportamento não alcança o canal lateral de tempo.** Das sete
sabotagens aplicadas a `integracoes/stripe.mjs`, seis reprovaram algum dos 29
casos; a sétima — trocar `timingSafeEqual` por `candidata === esperado` — deixou
tudo verde, porque as duas implementações devolvem o **mesmo resultado para toda
entrada**. Entrou um portão **estático**, declaradamente parcial: ele não prova
que a comparação é constante, prova que a primitiva certa está lá e a errada
não.

### 2. A exceção de `Origin` é de UMA rota, e é da exigência

O prompt da Fase B afirmava que **duas** camadas recusariam o webhook
(`Sec-Fetch-Site` **e** `Origin`). Medido em 17/08/2026, com um POST exatamente
na forma do Stripe:

```
POST estilo-webhook (sem Origin, sem Sec-Fetch): 403 {"erro":"mutação sem header Origin"}
```

É **uma**. `seguranca.mjs:164` só rejeita `Sec-Fetch-Site` quando ele está
*presente* e é inesperado; ausente, passa. Isso não tornou a tarefa menor —
tornou a exceção mais estreita, que é melhor.

`avaliar` ganhou `exigeOrigem`, e o nome é preciso: **dispensa a exigência, não a
conferência.** Um `Origin` presente continua tendo de estar na allowlist, e é
isso que mantém a barreira anti-CSRF de pé — uma aba que tente este caminho manda
`Origin` e leva 403 antes de o HMAC ser olhado.

O webhook é a única rota do app com **quatro** exceções ao mesmo tempo: sem
`Origin`, sem tenant, sem assinatura, sem credencial. Quatro exceções é muita
exceção, e por isso elas são conjuntos **exportados** (`PLATAFORMA`,
`SEM_ORIGEM`, mais a entrada em `SEM_TOKEN`) em vez de `if (caminho === …)`
espalhados. `tests/webhook.test.mjs` crava a pertinência exata e prova o
recíproco contra `ROTAS`: **nenhuma outra mutação dispensou `Origin`**.

⚠️ Acrescentar o webhook a `SEM_TOKEN` **fez `tests/allowlist.test.mjs`
reprovar**, e a reprovação é o portão funcionando. A `PUBLICAS_PRETENDIDAS` foi
atualizada **junto com este ADR**, nunca antes dele — é a disciplina que o
próprio arquivo exige.

E o webhook tem **limite de corpo próprio**: 256 KB, contra os 32 MB gerais. Os
32 MB foram dimensionados para um OFX de anos chegando por rota com credencial;
aqui a rota é pública e o HMAC só é conferido **depois** de o corpo inteiro estar
na memória.

### 3. Idempotência é a CHAVE PRIMÁRIA, e o efeito é atômico com o registro

`stripe_eventos` no banco do registro, com `event_id` como PK. Evento e efeito
na **mesma transação** — gravar o evento fora dela abriria a janela em que ele
consta processado e o efeito não aconteceu, e essa janela **não se recupera**,
porque o Stripe não reenvia o que respondeu 200.

Fora de ordem **não é reimplementado**: `definirEstado` já descarta evento mais
velho que o último aplicado, e duas políticas de ordenação divergiriam na
primeira edição de uma delas.

⚠️ **Uma sabotagem que não era defeito, e o que se aprendeu com ela.** Pôr um
`SELECT` antes do `INSERT` — a forma que `002-stripe-eventos.sql` diz ser errada
— deixou os 17 casos verdes. A leitura fácil seria *"o portão é cego"*. Medindo:
com a PK de pé, aquilo é um **atalho redundante**, não um defeito; quem perde a
corrida ainda leva 1555. O defeito real é a PK sumir, e é isso que o portão novo
crava — **no schema**. Escrever um caso para reprovar a sabotagem teria criado um
portão que pune mudança inofensiva, que é pior que não ter portão.

⚠️ **E duas guardas eram inertes.** A que impede *"conta criada por calote"*
(`estado === 'ativa' && email`) não podia ser sabotada, porque
`interpretarEvento` só carregava e-mail no checkout — a outra metade da condição
já era falsa. A fatura do Stripe **tem** `customer_email`; ela passou a
carregá-lo, e só então a guarda virou load-bearing e testável. A ordem de
`acharAssinante` (assinatura → cliente → e-mail) tinha o mesmo problema: nenhuma
fixture punha dois ramos apontando para assinantes diferentes.

⚠️ **Redundância individualmente intestável, mantida e documentada.** O
reconhecimento do 1555 tem duas metades (código numérico e mensagem). Cada uma
sozinha faz a suíte passar; só remover as **duas** reprova. É a armadilha 10 da
Fase B, e o que um portão não distingue o comentário no código tem de dizer.

### 4. Os códigos de resposta do webhook são o contrato do Stripe, invertido

**2xx significa "não preciso de reentrega"**, e qualquer outra coisa agenda
reenvio por até três dias. Isso decide cada caminho:

| Situação | Código | Por quê |
|---|---|---|
| assinatura inválida | **400** | nunca vai conferir; reenviar é martelar a rota |
| evento já processado | **200** | reenvio é o caso normal |
| tipo não tratado | **200**, registrado | erro faria reenviar para sempre o que decidimos ignorar |
| segredo não configurado | **500** | o defeito é nosso e tem conserto — queremos a reentrega |

A resposta é deliberadamente magra (`{ recebido: true }`): ela volta para a
internet por rota pública, e `tenant`, e-mail e estado não entram.

### 5. Consequências

- `api.stripe.com` é a **terceira** saída de rede do app, e a primeira que não é
  opt-in atrás de `.env` — no modo hospedado ela é o produto;
- o app passa a ter uma rota pública que **escreve no banco**, o que nunca teve;
- o segredo do webhook é configuração obrigatória do modo hospedado: ausente, o
  app **não sobe**.

### 6. ⛔ Furo medido no portão de rede, corrigido no mesmo commit

`DoD — só os módulos de integração chamam a rede` procura `fetch` **com
parêntese**, ou seja, a *chamada*. Uma **referência** — `{ buscar =
globalThis.fetch }`, que é a forma de injeção que este projeto usa justamente
para poder testar sem tocar a rede — não tem parêntese e **passava**. Medido:
`stripe.mjs` entrou no repositório e esse portão ficou **verde** enquanto o de
URL externa reprovava.

O padrão que existe para pegar saída de rede não pode ser cego para a forma que
um módulo bem escrito usa. Corrigido, e verificado que a regra nova pega o que a
antiga não pegava.

### 7. Subdomínio por assinante, e o entitlement que finalmente tem chamador

`http/tenants.mjs` resolve `Host` → tenant. Três coisas o mantêm honesto:

- **a forma é declarada, não curinga.** `<forma-de-tenant>.<domínio>`, com
  exatamente **um** rótulo antes do domínio. Um curinga frouxo (`*.dominio`)
  reabriria o DNS rebinding para qualquer nome terminado no domínio — que é
  justamente o que a camada 3 existe para impedir;
- **`Host` sem assinante é ERRO**, nunca fallback. Servir o banco base ali seria
  o vazamento que o ADR-0041 existe para impedir, com 200 e cara de resposta
  legítima;
- **a autorização não vem do nome.** O subdomínio diz *qual banco abrir*; o
  access token diz *se pode*, pelo vínculo `ten` da `B.1b`. Apontar o `Host`
  para o domínio de outro cliente dá **401**.

O banco do assinante nasce **preguiçosamente**, na primeira requisição, e só
para tenant que já está no registro. O webhook cria só a linha: provisionar
disco a partir dele faria o volume crescer com quem pagou e nunca usou, e faria
a entrega do evento depender de I/O de disco.

O entitlement é `SEM_ASSINATURA` — allowlist de seis caminhos, tudo o mais
exige `temAcesso`. `login`, `refresh`, `logout` e `/api/auth/eu` estão dentro
porque **bloquear o login transformaria fatura vencida em conta inacessível, e a
pessoa não teria como pagar**. `registrar` fica de fora: assinatura vencida não
começa uso novo. Resposta **402**, não 403 — o significado é *"pague"*, e a
interface precisa distinguir para mostrar o portal em vez da tela de login.

⚠️ **`temAcesso` viveu a Fase B inteira com teste verde e ZERO consumidores.**
Era a armadilha 4 em estado conhecido e declarado (§4.3 item 4 do prompt).
Escrever a função pura nunca é o trabalho; ligá-la a uma guarda é.

#### 7.1 ⛔ Dois caminhos de provisionamento, e eles não ficam abertos juntos

Com resolvedor, `X-Provisionamento` **deixa de ser exigido** — nenhum cliente
pode conhecer um segredo compartilhado. Quem autoriza passa a ser ter pagado.

Isso sozinho seria uma troca ruim. O identificador tem 128 bits e é
inadivinhável, mas ele **viaja**: vai por e-mail, fica no histórico, aparece num
print. Quem o obtivesse antes de o dono cadastrar a senha viraria o dono, para
sempre, porque `registrar_` aceita uma conta só.

O segundo fator é o **e-mail**: o cadastro tem de usar o e-mail do assinante, que
é o que a pessoa deu ao Stripe. A recusa é 403 e **não diz qual é o e-mail
certo** — isso responderia *"quem é o dono deste tenant?"* a quem só tem o
endereço.

#### 7.2 ⛔ Um defeito que só a primeira execução do teste revelou

`origensHospedadas` monta a origem HTTPS de cada host da **lista fixa**, e nada
mais. Com subdomínio por assinante, o navegador de quem está em
`alice.yfinnance.app` manda o `Origin` daquele subdomínio — que não está na
lista. **Toda mutação de todo assinante daria 403.**

O app teria subido, servido as telas, e falhado ao criar a primeira conta
bancária, com uma mensagem sobre `Origin` que não aponta para a causa. Nenhuma
inspeção pegaria: as duas funções (`hostsPermitidosHospedado` e
`origensHospedadas`) estão certas para o que foram escritas, e o que faltava era
**a segunda ser alargada junto com a primeira**.

#### 7.3 ⚠️ Uma reprovação que era da CLASSIFICAÇÃO, não do código

O primeiro caso do teste afirmava que `ABC123.dominio` seria **recusado**, por
analogia com `validarTenant`, que recusa em vez de normalizar (armadilha 9).

Medindo, a analogia não se sustenta. Baixar a caixa do `Host` é normalização de
**protocolo**: DNS e o header `Host` são insensíveis a caixa por especificação.
E a colisão que a armadilha 9 teme é **impossível por construção** aqui: nenhum
tenant com maiúscula pode existir, porque `FORMA_TENANT` e o `CHECK` da migration
001 só aceitam minúsculas. `ABC123` não é outro assinante — não é assinante
nenhum.

É a **armadilha 8** de novo. A diferença entre corrigir o teste e amansá-lo foi
medir de que lado a colisão poderia existir.

### 8. Limitações declaradas

- **o cache de bancos abertos não tem despejo nem teto.** Com N assinantes
  ativos, N descritores de arquivo. É a §6.7 da Fase D, e o N em que isso dói
  **não foi medido**;
- **a exportação durante a retenção não está ligada.** O ADR-0041 §5 promete 90
  dias *"com exportação"*, e `/api/exportar` é bloqueado junto com o resto. A
  promessa está cumprida **no disco** e não **na porta**. É a §6.3 da Fase D;
- **`YF_DOMINIO_ASSINANTES` é opt-in.** Ausente, o app roda no modo de um
  assinante por processo do ADR-0040, e o segredo de provisionamento continua
  sendo a barreira. Os dois modos são mutuamente exclusivos por construção, e a
  escolha é logada na subida.

---

## ADR-0043 — O modelo de ameaça ao virar SaaS pago

**Contexto.** Este é o **terceiro** modelo de ameaça deste app, e cada troca
invalidou pressupostos do anterior. Registrá-los juntos é o ponto: quem lê o
código de `seguranca.mjs` encontra cinco camadas desenhadas contra o **primeiro**
modelo, e sem esta página conclui que elas cobrem os outros dois.

| | Modelo | Adversário | O que ele quer |
|---|---|---|---|
| 1 | local (ADR-0003/0009) | **qualquer aba** aberta no navegador do dono | ler o financeiro pela porta do `localhost` |
| 2 | hospedado (ADR-0040) | qualquer pessoa na internet | achar a URL antes de o dono criar a senha |
| 3 | **SaaS pago** (este) | **um cliente pagante**, e quem descobre um endereço | ver o financeiro de OUTRO cliente; usar sem pagar |

### 1. O adversário novo tem conta, e isso muda tudo

Nos dois primeiros modelos o adversário era **de fora**: não tinha credencial, e
toda camada podia negar por default. No terceiro ele **entra pela porta da
frente** — pagou, tem senha, tem token válido. As cinco camadas de
`seguranca.mjs` não dizem nada sobre ele: elas decidem *se a requisição pode
chegar*, e a pergunta agora é *de quem é o dado que ela alcança*.

Foi por isso que a Fase B teve de existir antes de qualquer linha de Stripe, e é
por isso que o defeito mais grave dela — o access token valendo em **todos** os
assinantes (`ADR-0041 §7.1`) — era invisível: com um assinante, ele não tem
sintoma nenhum.

### 2. As três superfícies novas, e o que protege cada uma

| Superfície | Quem a protege | O que ela NÃO protege |
|---|---|---|
| rota pública que **escreve no banco** (o webhook) | HMAC do corpo + janela de 300 s + limite de 256 KB | não impede um corpo assinado ser **reenviado** — a idempotência é a PK, não a assinatura |
| **subdomínio** por assinante | forma declarada (camada 3) + registro (existe?) + token vinculado (é seu?) | não impede o endereço **vazar** — ele viaja por e-mail, histórico e print |
| **entitlement** | `temAcesso` sobre o estado que só o webhook escreve | não impede o Stripe estar errado sobre quem pagou |

### 3. ⛔ O identificador de tenant NÃO é credencial, e essa é a mudança mais fácil de errar

O ADR-0041 §3 escolheu sorteá-lo com 128 bits, e isso é excelente contra
adivinhação. A conclusão tentadora — *"então o endereço já autoriza"* — é falsa,
e a Fase C teve de tratá-la em dois pontos:

- **acessar dados**: o token é vinculado ao assinante (`B.1b`), então o endereço
  sozinho dá 401;
- **virar o dono**: aqui o endereço quase bastou. Com `X-Provisionamento`
  dispensado no autoatendimento, quem obtivesse a URL antes do dono criar a senha
  viraria o dono **para sempre** — `registrar_` aceita uma conta só. O segundo
  fator é o **e-mail da assinatura** (ADR-0042 §7.1).

A regra que fica: **um identificador que viaja em e-mail, histórico de navegador
e print não é segredo.** Ele é endereço.

### 4. O que este modelo aceita como risco, declarado

- **quem tem o token de um assinante vê tudo daquele assinante.** Não há papéis
  nem escopos, e `registrar_` aceita um usuário por banco. É o desenho, não uma
  lacuna;
- **o Stripe é autoridade sobre pagamento.** Se ele disser errado, o app fica
  errado junto. Não há segunda fonte, e criar uma seria duas verdades sobre
  dinheiro;
- **o cache de bancos abertos não tem teto.** N assinantes ativos, N descritores.
  Um cliente que gere muitas requisições não afeta o dado de outro, mas afeta o
  **processo** de todos. Não medido — Fase D §6.7;
- **um `500` prolongado no webhook perde eventos.** O Stripe reenvia por três
  dias e desiste. Depois disso, o estado de assinatura fica congelado e nada
  parece quebrado. É a razão de `STRIPE_WEBHOOK_SECRET` ser obrigatória na
  subida, e a razão de a §8.3 do prompt exigir uma assinatura real de ponta a
  ponta antes de ir para LIVE.

### 5. O que NÃO mudou, e continua valendo

Nenhum dado de cartão entra neste domínio, em nenhum momento: a cobrança é
Stripe Checkout **hospedado**, e o app não tem sequer um parâmetro por onde um
número de cartão pudesse passar (`tests/stripe.test.mjs` afirma isso sobre a
sessão de checkout). A ausência de tela de cobrança própria é uma ausência de
superfície PCI — e é uma decisão, não uma pendência.

> ⚠️ **Adendo (ADR-0045, Fase D).** A frase acima continua verdadeira e a
> ancoragem dela mudou: `criarSessaoDeCheckout` foi **removida** — a primeira
> venda é um Payment Link do painel do Stripe —, então o portão deixou de medir
> o corpo daquela chamada e passou a medir o **arquivo inteiro** de
> `integracoes/stripe.mjs`. É uma garantia mais forte, não mais fraca: antes ela
> valia para uma função, agora para todos os caminhos do módulo.

> ⚠️ **Adendo (ADR-0045, Fase D) — o item 3 da §4 foi MEDIDO.** *"o cache de
> bancos abertos não tem teto… Não medido"* deixou de ser verdade: são
> **~800 KB de RSS por assinante aberto**, lineares até 200. Ver `ADR-0045 §4`.

---

## ADR-0044 — Migrar e restaurar com N clientes dentro

**Contexto.** Os ADRs 0040–0043 fizeram o app ser hospedado, isolar assinantes e
cobrar. Nenhum deles respondeu à pergunta que aparece no **primeiro deploy depois
do segundo cliente**: quem aplica a migration nova, em quantos bancos, e o que
acontece quando um deles falha.

Até aqui a resposta era implícita e ninguém a tinha escrito: o banco de cada
assinante era migrado **quando ele aparecia**, pelo resolvedor de
`http/tenants.mjs`, na primeira requisição dele. Isso funciona e esconde
exatamente o que importa numa frota — uma migration entra em produção em N
momentos diferentes, e a primeira que falha só é descoberta quando aquela pessoa
reclama.

### 1. A decisão

Existe um comando, `npm run migrar:frota`, e ele é o lugar onde a migração da
frota acontece no deploy. `migrarTenants` (em `src/manutencao.mjs`) migra o
**registro** e depois cada assinante, com quatro regras:

1. **falha num tenant não aborta os outros.** Abortar deixaria metade da frota
   numa versão de schema e metade noutra — a pior saída possível, pior até que
   não ter migrado ninguém, porque não há um estado ao qual voltar;
2. **o relatório nomeia quem falhou**, com o motivo e a duração. Um resumo que só
   diz "3 de 4" obriga a ir procurar no log qual foi;
3. **backup antes, por tenant.** `migrar` já o faz quando recebe `dirBackups`, e
   o caminho vem de `caminhosDoTenant` — a única função do projeto que monta
   caminho de assinante;
4. **é idempotente.** Rodar de novo depois de uma falha no meio é o caminho
   normal de recuperação, não uma operação de risco.

### 2. ⛔ Lista vazia responde `ok: false`, e isso é decisão

O comando sai com **3** — nem 0 nem 1 — quando não encontra assinante nenhum.

Em produção, a causa esmagadoramente mais provável de a raiz dos tenants estar
vazia é `YF_DIR_DADOS` apontando para o volume errado. Responder *"tudo certo,
migrei todos os zero clientes"* é literalmente verdadeiro e é a mensagem
exatamente ao contrário do que se precisa ouvir — e ela chegaria no momento em
que ainda dá para corrigir sem ninguém ter perdido nada. Quem realmente não tem
assinante lê `vazio: true` com o motivo, e segue.

É a mesma disciplina de `temAcesso`: a assimetria do custo escolhe o default.

### 3. A restauração, e por que a ordem é a garantia inteira

`restaurarTenant` é a única operação deste app capaz de **destruir dado de
cliente sem volta**. A ordem é: (1) o backup é deste assinante? (2) o backup
presta? (3) só então guarda o estado atual e sobrescreve. Copiar primeiro e
conferir depois troca um backup ruim pelo banco bom.

⛔ **A guarda de pertencimento é de CAMINHO, e não de conteúdo.** Dois bancos de
assinante são indistinguíveis por dentro — mesmo schema, e o `usuario_id = 1` de
cada um. Nenhuma inspeção do arquivo separa os dois; o que os separa é
`caminhosDoTenant`. Um backup fora do diretório daquele assinante é recusado
**antes** de qualquer leitura.

E "o backup presta" tem três condições, não duas: abre, passa no
`integrity_check`, **e tem `_migrations`**. A terceira não é preciosismo — um
SQLite qualquer passa nas duas primeiras, e restaurar o arquivo errado deixaria o
assinante com um banco válido e vazio de significado, sobre o qual o app subiria
aplicando as 13 migrations do zero. Sucesso aparente, dado nenhum.

### 4. O que foi medido, e o que isso derrubou

- **o backup automático por assinante JÁ FUNCIONAVA.** O prompt da Fase D
  afirmava o contrário, e a afirmação tinha sido escrita por raciocínio.
  `prepararBanco` chama `backupAutomatico` com o `dirBackups` que recebe, e o
  resolvedor passa o de cada tenant. O que faltava era a **restauração** e o
  portão de que o backup cai no diretório certo;
- **cinco sabotagens** foram vistas reprovando, cada uma pelo caso certo —
  inclusive a que põe o backup de migração num diretório compartilhado.

### 5. O que este ADR NÃO resolve

- **interrupção no meio da migração da frota.** Cada migration é atômica e cada
  tenant é independente, então o estado parcial é sempre *"alguns migrados,
  outros não"*, que é recuperável rodando de novo. O que não existe é o **relato**
  de uma execução interrompida: o relatório só sai no fim;
- **paralelismo.** São N aberturas com `synchronous = FULL` e um
  `integrity_check` cada. Medido: **~8,3 ms por assinante** para abrir e migrar,
  linear até 200. Paralelizar disputaria I/O do mesmo volume para economizar num
  comando que roda uma vez por deploy;
- **restauração com o serviço no ar.** O comando exige serviço parado, e nada o
  força — ele não sabe se alguém tem aquele banco aberto.

---

## ADR-0045 — O que a operação de um SaaS exige e não existia

**Contexto.** Três coisas que a Fase C deixou nomeadas, e uma que ninguém tinha
olhado. Estão juntas porque têm a mesma forma: **algo que existe, é verdadeiro, e
não tem chamador** — ou tem o chamador errado.

### 1. A exportação durante a retenção

O ADR-0041 §5 promete 90 dias de retenção *"com exportação"*. Até aqui a promessa
estava cumprida **no disco** e não **na porta**: `/api/exportar` está fora de
`SEM_ASSINATURA`, e o cancelado levava 402 nela como em qualquer outra rota. O
dado existia e o titular não o alcançava sozinho.

⛔ **A saída NÃO foi acrescentar `/api/exportar` a `SEM_ASSINATURA`.** Seria a
mudança de uma linha, e entregaria as duas rotas de exportação a `pendente` e a
`inadimplente` fora da graça — dois estados que não têm nada a ver com retenção.

Nasceu `GET /api/retencao/exportar`, com conjunto próprio (`RETENCAO`) e a **única
regra deste app mais estreita que `temAcesso` em vez de mais larga**:

| quem | resposta | por quê |
|---|---|---|
| cancelada, dentro do prazo | **200**, dados no corpo | é a promessa dos 90 dias |
| qualquer outro estado, inclusive **ativa** | **403** | não está sem acesso, está na porta errada — use `/api/exportar` |
| cancelada, prazo vencido | **410** | existiu e o prazo acabou, que é o que 410 significa |

Os dados vão **no corpo**, e não num arquivo no diretório de backups: o titular
não tem acesso ao disco do servidor, e escrever ali deixaria mais uma cópia dos
dados de um cliente cancelado no volume que a exclusão de retenção existe para
esvaziar.

⚠️ O recíproco de `multiassinante.test.mjs` — *"toda rota de dados exige
assinatura"* — **reprovou** quando esta rota nasceu, e a reprovação era ele
funcionando. A exclusão dele foi deliberada e veio com portão próprio, que mede
as duas bordas.

### 2. O portal de cobrança ganhou chamador; o checkout saiu

`criarSessaoDeCheckout` e `criarSessaoDePortal` viveram a Fase C inteira com
teste verde e **zero chamadores em produção**. A Fase D exigia uma de duas
respostas — ligar, ou declarar que a venda acontece fora do app. As duas foram
tomadas, uma para cada função, e o critério é **quem já tem identidade neste
app**:

- **`criarSessaoDePortal` ganhou rota.** `POST /api/cobranca/portal`. Quem já
  paga tem subdomínio, banco e token. Ela entrou em `SEM_ASSINATURA`, e é o único
  acréscimo àquela lista desde a Fase C: **quem mais precisa dela é justamente
  quem não tem acesso** — o cartão recusado, a assinatura cancelada. Exigir
  `temAcesso` fecharia a única porta de volta, que é o mesmo raciocínio que pôs
  `login` e `refresh` lá. Ela **continua exigindo access token**, e o `customer`
  sai da linha do registro;
- **`criarSessaoDeCheckout` foi removida.** A primeira venda é um **Payment
  Link** do painel do Stripe — uma URL, não uma chamada de API. Quem ainda não
  assinou não tem subdomínio, banco nem token: não existe requisição autenticada
  de onde um checkout pudesse partir. E o que traz esse cliente para dentro já
  existe e é o único caminho confiável — `checkout.session.completed`, assinado,
  pelo webhook. O portão que a substitui está escrito para **morrer** se ela
  voltar: se voltar, precisa de rota, não de teste de módulo.

⛔ **Uma sabotagem PASSOU, e virou caso.** Trocar a origem do `customer` por
`corpo?.customer ?? ctx.assinante.stripe_customer_id` deixou os 7 casos do portal
verdes, porque nenhum deles mandava corpo. O portal do Stripe mostra faturas,
endereço de cobrança e os últimos dígitos do cartão: um `customer` escolhido pelo
cliente entregaria isso de qualquer assinante a quem soubesse um `cus_…`, com 201
e cara de resposta legítima. Os outros casos não podiam ver — *"token de outro
assinante"* mede o **vínculo** do token, e este mede a **procedência** do
identificador. São duas coisas, e fechar uma não fecha a outra.

### 3. O e-mail saiu do log

`core/tenant.mjs` diz, no cabeçalho, que o identificador de assinante é sorteado
justamente para não pôr o e-mail *"em lugar de log, em nome de backup e em
mensagem de erro"*. E `http/api.mjs` registrava `conta criada: ${u.email}` e
`login: ${u.email}` — a decisão estava escrita num arquivo e contrariada noutro.

Local, é inofensivo: um dono, uma máquina. Hospedado, o log do servidor passa a
acumular o e-mail do dono de **cada cliente pagante**, num arquivo que é o mais
copiado, encaminhado e enviado a fornecedor de observabilidade de todo o sistema.
Fica o que identifica a conta dentro do servidor e ninguém fora dele: o id do
usuário e, quando existe, o tenant.

⚠️ O portão é **declaradamente parcial** e diz qual defeito não pega: ele varre
**nomes** no texto da chamada de log, então um valor sensível atrás de uma
variável de nome inocente é invisível. Há um caso assim, legítimo:
`servidor.mjs` imprime `abra manualmente: ${url}`, e `url` contém o token de
inicialização — de propósito, no modo local, em 127.0.0.1, no fragmento da URL.

### 4. O cache de bancos abertos, finalmente medido

O ADR-0043 §4 registrava *"o cache de bancos abertos não tem teto… Não medido"*.
Medido em 17/08/2026, com `node infra/medir-frota.mjs N`:

| N | 1ª resolução | cache quente | RSS acrescido | por assinante |
|---:|---|---|---|---|
| 50 | 403 ms (8,06 ms cada) | 3 ms | +39,7 MB | **814 KB** |
| 200 | 1.665 ms (8,32 ms cada) | 4 ms | +152,1 MB | **779 KB** |

É **linear**, a ~800 KB de RSS por assinante aberto, com bancos recém-criados.
Extrapolando: 500 assinantes ≈ 390 MB; 1.000 ≈ 780 MB. Num container de 512 MB, a
parede fica por volta de **500 a 600 assinantes simultaneamente ativos**.

⛔ **O despejo NÃO foi implementado, e isso é decisão.** Escolher agora um teto
seria inventar um número de operação; e fechar um banco sob uma requisição em
curso é um risco real que a versão sem teto não tem. O que muda é que a próxima
pessoa tem o número: revisitar antes de 500 assinantes ativos, não quando doer.

⚠️ **Não medido:** descritores de arquivo. Cada banco em WAL abre o `.db`, o
`-wal` e o `-shm`, o que sugere ~3N — mas isso é raciocínio, não medição, e o
limite de descritores por processo varia por sistema. Fica nomeado como o que
falta.

### 5. O que continua sem dono

- **exclusão a pedido do titular** tem função (`excluirAssinante(…, {forcar})`) e
  **não tem rota**;
- **nada roda periodicamente.** Não há agendador de espécie nenhuma neste app,
  então ninguém apaga assinante com retenção vencida — a exclusão é um comando
  que alguém digita;
- **rotação do segredo do webhook**: a verificação já aceita vários `v1`, e o
  procedimento operacional não está escrito;
- **valor vindo do Stripe** continua sem leitor. Nenhum campo de dinheiro do
  Stripe é lido pelo app, e por isso `paraCentavos` não foi tocado. Quando
  houver leitor, é ali.

---

## ADR-0046 — A retenção que executa, e por que ela é seca por default

**Contexto.** O ADR-0041 §5 promete que os dados de um assinante cancelado são
apagados depois de **90 dias**. Na abertura da Fase E, medido:

```
grep -rn "excluirAssinante" src/ servidor*.mjs
src/provisionar.mjs:133:export function excluirAssinante(dirDados, tenant, ...)
```

Uma ocorrência, e era a **própria definição**. A função sabia apagar desde a Fase
B, tinha teste, e **nenhum chamador em produção**. Some-se a segunda medição:

```
grep -rn "setInterval\|\bcron\b" src/ servidor*.mjs
src/integracoes/telegram.mjs:66: * minuto. Um `getUpdates` sem timeout, num `setInterval`, seria uma requisição
```

Uma ocorrência, e é **comentário**. Não há agendador de espécie nenhuma neste app.

Juntas, as duas dizem uma coisa só: os 90 dias venciam e o diretório ficava no
volume **para sempre**. Isso não é lentidão — é o **oposto** da promessa, com a
documentação afirmando o contrário. Dependendo de onde o titular mora, é obrigação
legal descumprida por um app que declara cumpri-la.

**Decisão.** `varrerRetencao(dirDados, { agora, aplicar, silencioso })` em
`src/manutencao.mjs`, e o comando `npm run retencao:varrer`.

### 1. Na forma de `migrarTenants`, e não numa forma nova

Mesmo desenho da migração da frota, e por isso: **nunca aborta** (a exceção de um
vira campo do relatório), **nomeia quem falhou**, e o relatório sai inteiro. Uma
segunda forma de "operar N assinantes" divergiria da primeira na primeira mudança.

### 2. SECO POR DEFAULT — a decisão mais importante daqui

`aplicar` começa em `false`, e a ferramenta exige `--aplicar` para apagar. Um
comando cujo primeiro efeito é destruir o banco de um cliente não pode fazê-lo
para quem digitou o nome dele sem argumento nenhum — e "sem argumento nenhum" é
exatamente o que se digita ao explorar um comando desconhecido em produção.

O modo seco percorre a **mesma** lista com a **mesma** regra e só não chama a
exclusão. Se o seco e o aplicado divergissem na escolha de quem entra, o seco
deixaria de ser ensaio.

**Saída 2** para "seco com vencido na lista": não é erro e não é sucesso, é *"há
trabalho pendente e eu não o fiz"*. Um 0 ali faria um `&&` de deploy seguir como
se a retenção estivesse cumprida.

### 3. `forcar` NUNCA é passado por este caminho

`excluirAssinante` recusa sozinha quem não venceu. Passar `forcar` — *"eu já
filtrei, ela não precisa conferir de novo"* — removeria a segunda guarda, e a
redundância só é redundância enquanto a primeira estiver certa: a primeira aqui é
um `filter`, a uma refatoração de distância de mudar de sentido.

**Medido**, trocando o filtro por `const vencidos = todos`:

| | resultado |
|---|---|
| sem `forcar` | `pass 5 · fail 4` — a segunda guarda barrou, e o relatório acusou `falharam: 2` |
| com `forcar` | apagaria os três; só um portão **estático** sobrevive a isso |

Daí o portão estático em `tests/retencao-varredura.test.mjs`, e daí a **armadilha
26**: uma sabotagem pode não permitir nada hoje e ainda assim **desarmar o
detector** de outra que permite tudo.

### 4. `vazio` significa outra coisa aqui, e não o que significa na frota

Duas ausências, e confundi-las é o defeito:

| | resposta | por quê |
|---|---|---|
| nenhum assinante **no registro** | `ok: false`, saída **3** | como em `migrar:frota`: quase sempre é `YF_DIR_DADOS` errado |
| nenhum assinante **vencido** | `ok: true`, saída **0** | é o caso **normal**, e é o que se vê quase sempre |

Tratar o segundo como erro treinaria quem opera a ignorar a saída, que é o jeito
mais rápido de perder um portão.

### 5. A fixture tem TRÊS assinantes, e é isso que faz o teste provar algo

Com só o vencido, *"apagou o certo"* e *"apagou todos"* são a **mesma** medição:
as duas dão `apagados: 1` e as duas deixam o disco parecendo certo. A fixture tem
um vencido, um cancelado **dentro** do prazo e um **ativo**, e os casos afirmam o
**disco** — não o relatório, que pode dizer `apagados: 1` enquanto o `rmSync`
levou o diretório do vizinho.

### 6. Nenhuma PII no relatório

Nem `email`, nem nada. Ele é impresso em stdout de deploy e vai para agregador de
log; o `tenant` é sorteado justamente para poder aparecer lá (ADR-0045 §3, regra
15). Há portão.

**Consequências.**
- a promessa dos 90 dias passa a ter executor, e ele é auditável;
- **quem chama continua sendo humano ou cron do host** — ver ADR-0047 §1;
- `contarAssinantes` expõe `retencaoVencida`, e um portão amarra os dois números
  ao mesmo predicado: um painel dizendo "3 para apagar" e um comando apagando 2
  seriam duas contas escritas à mão para o mesmo conjunto (armadilha 24).

---

## ADR-0047 — O que ficou fora do agendamento, e por quê

**Contexto.** A Fase E fechou a retenção (ADR-0046) e mais quatro lacunas de
operação. Este ADR registra as **decisões de não fazer** e as de fazer fora do
app, que são as que ninguém encontra lendo código.

### 1. NÃO existe agendador neste app, e não vai existir

**Medido:** `grep -rn "setInterval\|\bcron\b" src/ servidor*.mjs` devolve **uma**
linha, e é um comentário em `telegram.mjs` explicando por que o polling do
Telegram *não* usa `setInterval`.

⚠️ Duas leituras erradas cabem nessa varredura, e as duas foram cometidas: sem
`\b`, `cron` casa dentro de `sincronizacao` e devolve dez linhas que parecem
agendador; com `\b`, sobra uma que **é prosa**. Uma varredura por palavra lê
comentário.

A decisão é **manter assim**. Um agendador dentro do processo, neste desenho,
significaria: com N réplicas, N processos disparando a mesma varredura destrutiva
no mesmo instante; nenhum relato de execução perdida quando o processo reinicia no
meio; e um horário embutido no código que ninguém consegue mudar sem deploy. O
cron do host tem os três resolvidos por já ser cron.

O que o app entrega é **um comando idempotente, seco por default, com saída
significativa por código**. O que o host entrega é *quando*.

⚠️ **O que isso custa, dito claramente:** se ninguém configurar o cron, a retenção
não roda, e **nada no app avisa**. `npm run assinantes:contar` acusa
(`retencaoVencida > 0` emite aviso), mas alguém tem de rodá-lo. Essa é a lacuna
que fica, e ela é de operação, não de código.

### 2. As métricas da frota são COMANDO, não rota

`npm run assinantes:contar` (`contarAssinantes`), e **não** um
`GET /api/plataforma/…`.

O conjunto `PLATAFORMA` tem hoje **um** membro com **quatro** exceções declaradas
(sem `Origin`, sem tenant, sem assinatura, sem credencial). Uma segunda rota ali
obrigaria a decidir as quatro uma por uma — e a saída barata, herdar as quatro,
deixaria a contagem da frota atrás das mesmas dispensas do webhook, cuja
credencial é um HMAC que essa rota não teria. Ou seja: a contagem de clientes
ficaria pública.

A alternativa (autenticar de outro jeito) significa inventar uma credencial de
operador, que é uma superfície nova inteira para responder quatro números. O
comando responde os quatro sem superfície nenhuma. Alinhado com austeridade: o
menor mecanismo que resolve.

⚠️ **Consequência aceita:** não há painel. Ver os números exige acesso ao host.

`contarAssinantes` também acusa **`diretoriosOrfaos`** — diretório no volume sem
linha no registro. É o resíduo possível de uma exclusão interrompida entre o
`rmSync` e o `DELETE`, e o **único** estado do app em que existe dado de cliente
que nenhuma listagem por assinante encontra. `semDiretorio` vem nomeado ao lado
porque é o caso **normal** (pagou e não apareceu ainda), e confundir os dois é o
erro que a saída existe para não permitir.

### 3. A exclusão a pedido do titular é ROTA — com confirmação no corpo

`DELETE /api/assinante`. Quatro barreiras, e **nenhuma delas é o método**:

1. access token vinculado a este assinante (fora de `SEM_TOKEN`);
2. `temAcesso` (fora de `SEM_ASSINATURA` e de `RETENCAO`);
3. `Origin` — `DELETE` é mutação, `avaliar` já exige;
4. a frase literal `APAGAR MINHA CONTA` no corpo, **mais** o `tenant` ecoado.

⚠️ A quarta existe porque as três primeiras ainda deixam a rota alcançável por
**acidente**: um cliente de API a explorar rotas, um `fetch` copiado com o método
errado, um botão sem confirmação. `DELETE` é o método **certo** e uma barreira
**fraca** — ele diz o que a requisição faz, não que alguém quis fazê-la.

O `tenant` ecoado não é redundância do subdomínio: faz um `curl` copiado de outra
sessão falhar em vez de apagar a conta errada. E ele **não** é o alvo da
exclusão — o alvo é sempre `ctx.tenant`. Deixar o corpo escolher a vítima seria a
sabotagem do portal da Fase D (armadilha 22) numa forma pior: lá se lia a cobrança
de outra pessoa, aqui se apagaria o banco dela.

**Por que ela EXIGE assinatura, quando o que ela faz é ir embora.** Parece
invertido. Pôr esta rota em `SEM_ASSINATURA` a entregaria também a `pendente` e a
`inadimplente` fora da graça, e afrouxar aquele conjunto para resolver um problema
novo é o que o §9 do prompt proíbe. Quem já cancelou tem os outros dois caminhos:
`/api/retencao/exportar` leva os dados, e a varredura os apaga no prazo.

**A exclusão IMEDIATA de quem já cancelou é atendida À MÃO** — um humano roda
`excluirAssinante(…, { forcar: true })` — e este ADR diz isso em vez de deixar
parecer automático. É a lacuna que fica, e é uma escolha, não um esquecimento.

**A ordem: apagar e ENTÃO responder.** Não há terceira opção. Responder antes
exigiria apagar fora do ciclo da requisição, e uma falha ali seria uma exclusão
que respondeu 200 e não aconteceu. O reenvio **não** é idempotente: o segundo
`DELETE` leva **404** de `rotas.mjs`, porque o subdomínio deixou de pertencer a
alguém. É honesto, é medido, e o que não podia acontecer era 500.

**O despejo do cache vem ANTES do `rmSync`, e a ordem é a garantia.** MEDIDO
em 17/08/2026, removendo `ctx.resolvedor.fecharTenant(ctx.tenant)`: 4 casos
reprovam, com

```
DELETE /api/assinante -> 500: EPERM, Permission denied: …\tenants\t<id>
```

O `rmSync` nem começa, e o titular recebe erro de servidor num pedido correto. Em
Linux ele **passa**, e o defeito fica pior: sobra uma conexão escrevendo num inode
sem nome, sem erro e sem persistir nada. Daí `fecharTenant` em `http/tenants.mjs`
— despejo **por evento** ("este assinante deixou de existir"), e não o despejo por
pressão de memória do ADR-0045 §4, que continua não existindo.

### 3b. `excluirAssinante` mudou de arquivo

Ela mora em `src/core/exclusao.mjs`. Importá-la de `provisionar.mjs` dentro de
`http/api.mjs` fecharia o ciclo `api → provisionar → app → rotas → api`, e
`rotas.mjs` tem efeito de topo (`compilarRotas()`) — um ciclo ali quebra pela
**ordem de avaliação**, com erro apontando para o módulo errado. Ela nunca usou
`prepararBanco`: sempre pertenceu a `core/`, e o que a mantinha fora era só a
vizinhança de `provisionarAssinante`, que a **reexporta**.

⚠️ **Alternativa recusada:** injetar a função pelo `ctx`, como `buscarStripe`. É
boa para *fronteira* (o `fetch` que o teste precisa dublar) e ruim aqui: um
servidor montado sem a injeção responderia **404**, silenciosamente, e 404 é
indistinguível de *"este app não tem assinantes"*. Seria a armadilha 4 na rota
mais destrutiva do app.

### 4. A rotação do webhook aceita DOIS segredos numa janela

`STRIPE_WEBHOOK_SECRET` passa a aceitar uma **lista** separada por vírgula.

O que existia era uma capacidade pela metade, e é a armadilha 7 em estado puro —
duas propriedades corretas somando um defeito:

- `lerCabecalhoDeAssinatura` aceita vários `v1` desde a Fase C, com teste. Vários
  `v1` é o que o Stripe manda quando **o endpoint** tem dois segredos;
- `configHospedado` aceitava **um** valor.

Durante uma rotação de verdade quem tem dois segredos é **o app**, e não havia
onde pôr o segundo. A tolerância a vários `v1` não servia para nada: trocar exigia
reiniciar com o novo valor, e todo evento em voo assinado só com o antigo levava
**400** — a resposta que faz o Stripe reenviar por três dias e desistir.

`webhookSecret` (singular) continua existindo e é **derivado** (`webhookSecrets[0]`):
duas listas escritas à mão para o mesmo conjunto fazem a segunda envelhecer calada
(armadilha 24). O procedimento de quatro passos está em `.env.example`.

⚠️ **Defeito encontrado ao escrever o portão, não antes dele:** a primeira versão
usava `.filter(Boolean)` sem `trim`, e `'  '` é truthy — uma entrada só de espaço
(resíduo típico de lista colada em painel de variáveis) virava chave **válida e
errada**, respondendo **400** onde a verdade é **500**. A diferença decide se o
Stripe reenvia. O `trim` está nos dois lados agora.

⚠️ **Não gatilhado:** a ausência de `break` no laço de comparação. Sair no
primeiro acerto vazaria, pelo tempo, **qual** segredo casou — cerca de um bit
sobre qual dos dois é o atual. É canal lateral, e a armadilha 16 já diz que
asserção não o vê: **medido**, a sabotagem que põe o `break` deixa 39 casos verdes.
Sobra o comentário no código, e este parágrafo.

### 5. A migração da frota NÃO entra no entrypoint do container

`npm run migrar:frota` é **passo separado** do pipeline, com o volume montado e o
serviço antigo derrubado. O `Dockerfile` documenta o comando e o motivo da
ausência; `tests/deploy.test.mjs` crava que ele não está em `ENTRYPOINT`, `CMD`
nem `RUN`, e que continua documentado.

Com N réplicas, um `migrar:frota` no entrypoint faz N processos migrarem a mesma
frota ao mesmo tempo. O SQLite **sobrevive** (WAL mais `busy_timeout`), e é por
isso que é ruim: cada réplica vê `aplicadas: []` para o que a vizinha acabou de
aplicar e conclui que não havia nada a fazer. A saída guardada no deploy deixa de
significar o que diz.

⚠️ Um `flock` resolveria a corrida e não o problema: as N-1 bloqueadas ainda
teriam de escolher entre esperar (deploy serializado pelo tempo de migração) e
seguir (servindo tráfego contra schema antigo). As duas são piores que rodar o
comando uma vez, fora do container que serve.

⚠️ **Consequência aceita:** o `CMD` **não** falha se a migração não tiver rodado.
O app migra o banco de cada assinante quando ele aparece, então subir sem migrar a
frota é seguro e **silencioso**. É o custo de não pôr a migração no entrypoint, e
ele é pago com disciplina de pipeline, não com código.

**E o volume passou a ter portão.** `ENV YF_DIR_DADOS` e `VOLUME [...]` tinham de
ser o mesmo caminho e **nada os amarrava**. Divergindo, o container sobe, o
healthcheck passa, o app grava no sistema de arquivos efêmero da camada, e a perda
aparece no deploy seguinte com tudo verde. A igualdade é afirmada entre os dois
valores **declarados no arquivo**, e não contra uma constante do teste: um portão
cujo esperado é uma constante obriga a editar dois lugares para mudar o caminho, e
o segundo é o que se esquece.

### 6. O que a Fase E NÃO fez, nomeado

- **despejo do cache por pressão de memória** — continua não existindo. O número
  medido na Fase D não mudou: ~800 KB de RSS por assinante aberto, parede em
  500–600 num container de 512 MB. `fecharTenant` existe agora e é o primitivo que
  um despejo usaria, mas **não** há política de despejo, e não deve haver antes de
  o número doer. **Descritores de arquivo continuam não medidos**;
- **dinheiro vindo do Stripe** continua sem leitor, e `paraCentavos` continua
  recusando `number`;
- **múltiplas réplicas** continua sendo outra arquitetura. Todo o desenho
  pressupõe um processo por volume;
- **relato de execução interrompida** da migração da frota: o relatório só sai no
  fim. `varrerRetencao` herdou a mesma limitação.

---

## ADR-0048 — O que sai no corpo de um erro, quem pode importar quem, e a exclusão que um humano faz

**Contexto.** A Fase F pegou as três coisas que sobraram quando tudo já rodava:
um vazamento de caminho absoluto no corpo de qualquer erro de disco, uma
barreira de arquitetura sem portão, e uma operação destrutiva sem ferramenta.
As três já existiam antes de haver cliente; nenhuma delas aparece em teste de
caminho feliz.

### 1. O corpo de um erro é classificado por DESTINATÁRIO, não por autoria

**O defeito, medido antes de existir correção.** `rotas.mjs` devolvia
`e.message` cru, e `fs` carimba o caminho absoluto dentro da própria mensagem.
Na rota real `POST /api/exportar`, com o diretório de backups virado arquivo:

```
{"erro":"EEXIST: file already exists, mkdir 'C:\\...\\financas-vazamento-oTdI6P\\backups'"}
```

Num app local isso é inofensivo. Hospedado, é a estrutura do volume do servidor
respondida a quem provocar um erro de disco.

**Medido:** `node infra/medir-alcance-fs.mjs` — **15 das 91 rotas** alcançam
`fs`. A §4.2 item 4 do prompt da Fase E dizia que esse número não existia; agora
existe, e o script que o produz é repetível.

**A primeira hipótese estava errada, e a medição a derrubou.** Classificar por
autoria — "erro que o app escreveu" versus "erro que veio de fora" — parecia
óbvio e teria consertado metade:

```
src/core/backup.mjs:50     falha ao gerar backup em ${destino}: ${e.message}
src/core/db.mjs:65         não foi possível abrir o banco em ${caminho}: ...
src/core/migracoes.mjs:41  diretório de migrations não encontrado: ${dir}
```

Três classes do PRÓPRIO app, com mensagem escrita à mão, interpolando caminho
absoluto. Uma allowlist por autoria as deixaria passar, e a correção pareceria
pronta vazando por dentro dela — o pior desfecho, porque ninguém volta a olhar.

**A decisão:** dois conjuntos exportados em `rotas.mjs`, e a divisão é de
destinatário.

| | quem lê | o que acontece |
|---|---|---|
| `ERROS_DO_CLIENTE` | o titular | a mensagem é a interface; vai inteira para o corpo |
| `ERROS_DO_OPERADOR` | quem tem acesso ao servidor | vai inteira para o **log**, genérica para o corpo |

Mais uma segunda porta: `Error` cru com `status` numérico explícito — a forma que
~20 pontos de `api.mjs` usam para dizer "escrevi esta frase para o titular ler",
inclusive um 502. Restringi-la a `name === 'Error'` impede que um erro do
operador entre por ali caso alguém lhe dê um `status` um dia.

⚠️ **O `tipo` também vira genérico.** O nome da classe real é reconhecimento
barato sobre o que quebrou por dentro.

**O portão de pertinência é o que impede a lista de envelhecer calada.**
`tests/vazamento-erro.test.mjs` enumera toda `export class X extends Error` de
`src/` e exige que cada uma esteja em exatamente um dos dois conjuntos. Classe
de erro nova sem destinatário reprova a suíte — o default silencioso não decide
por quem esqueceu (armadilha 24).

**⛔ O vazamento tinha DOIS sítios, e a leitura achou um.** `grep -n catch` em
`rotas.mjs` mostrou o `catch` genérico do fim do arquivo. Quem achou o segundo
foi o portão **estático** — o que exige que só um lugar monte corpo de erro em
todo `src/http/`. O segundo é a resolução de tenant, e ele é **mais largo** que o
primeiro: atravessado por toda requisição do modo hospedado, não pelas 15 rotas
que alcançam `fs`. Corrigir só o `catch` teria sido a correção pela metade que
esta seção existe para evitar.

### 2. Camada não importa ponto de entrada

**Contexto.** `src/app.mjs:15` importa `http/rotas.mjs`. Logo, qualquer módulo de
`src/http/` que importe `app.mjs` fecha o ciclo
`api → provisionar → app → rotas → api`. A Fase E o evitou movendo
`excluirAssinante` para `core/exclusao.mjs`, e `provisionar.mjs` reexporta o nome
antigo — o caminho de volta continuou aberto, e **nada afirmava que era
proibido**. Barreira sem portão, como `SEM_TOKEN` antes da `T-A.1`.

ESM tolera ciclo. O sintoma não seria um `ReferenceError` previsível: `rotas.mjs`
tem efeito de topo (`compilarRotas()` na linha 22), então o ciclo produziria uma
tabela de rotas pela metade, dependendo de quem foi importado primeiro. Defeito
ordem-dependente e mudo.

**A decisão:** a regra **não** é uma blocklist de três nomes — seria a segunda
lista que envelhece calada no dia em que um quinto módulo de raiz aparecer. É
uma regra de camada, com duas listas classificatórias e portão de pertinência
sobre as duas: diretório novo em `src/` e módulo novo na raiz reprovam a suíte
até serem classificados.

**Medido em 17/08/2026:** uma única travessia camada → raiz em todo o `src/`, e é
`http/api.mjs -> cobranca.mjs`. Ela é isenta porque `cobranca.mjs` não alcança
`http/` — e isso tem caso próprio, porque a isenção depende disso e nada mais o
garantiria.

⚠️ **O portão achou o próprio erro de classificação.** A primeira versão derivava
as camadas de `readdirSync` e reprovou com 10 travessias, todas de
`ferramentas/*` para `app.mjs` e `manutencao.mjs`. O portão estava certo sobre o
fato e errado sobre o nome: `ferramentas/` é o diretório dos pontos de entrada de
linha de comando, e importar o topo é o que eles existem para fazer. Armadilha 20
— perguntar *o que este nome SIGNIFICA?* antes de *o que conserto no código?*.

**Declara o que não pega:** especificador computado (`import('../' + nome)`),
`createRequire`, e ciclo interno a uma camada.

### 3. A exclusão manual é comando, e o registro dela NÃO fica no app

**Contexto.** O ADR-0047 §3 decidiu que apagar imediatamente quem já cancelou é
manual. "Manual" significava, na prática, `node -e` com
`excluirAssinante(…, {forcar: true})` — sem alvo conferido, sem confirmação, sem
saída. A operação mais destrutiva do app era a única sem ferramenta.

**A decisão:** `npm run assinante:excluir <tenant>`, no molde de
`restaurar:tenant`, com **três** barreiras — alvo posicional obrigatório, modo
seco por default (saída 2), e `--confirmar` com a frase do operador.

**Duas frases, e a diferença é o ponto.** `APAGAR MINHA CONTA` é dita pelo
titular sobre a própria conta. Um operador que a digita afirma algo falso, e
frase que se lê falsa é frase que se cola sem ler. Pior: ela circula em
documentação e em chamados — uma barreira que aceita texto público não é
barreira. Daí `CONFIRMACAO_EXCLUSAO_OPERADOR`, com portão cravando que as duas
diferem.

**`descreverExclusao` é nova** porque um "seco" que chamasse `excluirAssinante` e
desfizesse depois não seria seco: seria uma exclusão com sorte.

**⛔ `forcar` não encostou no caminho da varredura.** O ADR-0046 §3 o proíbe no
corpo de `varrerRetencao`, e o portão que garante isso é estático porque nenhum
portão de comportamento o alcança (armadilha 26). Uma flag `--forcar` na
varredura teria posto exatamente essa palavra naquele caminho. O recíproco tem
caso próprio: `forcar: true` só aparece nesta ferramenta, em toda `ferramentas/`.

**O que NÃO foi construído, e não é esquecimento.** A exclusão apaga a linha do
registro, então não há, depois dela, onde anotar que ela foi pedida. **Não** foi
criada tabela de auditoria, e a razão é direta: guardar *"o tenant t-abc, de
fulano@x, foi apagado em tal data"* é reter o identificador de quem pediu para
ser esquecido, dentro do banco que a exclusão existe para esvaziar. Um registro
de auditoria que preserva o identificador do excluído não cumpre exclusão
nenhuma — cumpre metade dela e documenta a outra.

O que existe no lugar é a **saída do comando**, completa de propósito, para ir ao
chamado que originou o pedido, **fora do volume**. É o mesmo tratamento que o
ADR-0044 dá à saída de `migrar:frota`.

⚠️ E ela **não traz e-mail**. `excluirAssinante` devolve `email`, então bastava um
`log.info` com o retorno inteiro para a regressão da `D.7` voltar por porta nova
— e `tests/observabilidade.test.mjs` varre chamadas de log em `src/`, não a saída
de um comando. Há caso próprio para isso.

### 4. O que a Fase F NÃO fez

- **relato de execução interrompida** (`migrarTenants`, `varrerRetencao`) segue
  saindo só no fim. A decisão de **onde** o relato incremental cai não foi
  tomada, e "num arquivo no volume" continua tendo o problema de escrever no
  volume que a operação esvazia;
- **descritores de arquivo** continuam **não medidos**, e o RSS por assinante
  (~800 KB, parede em 500–600) **não foi remedido nesta sessão** — segue herdado
  da Fase D. Não há política de despejo, e não deve haver antes de o número doer;
- **dinheiro vindo do Stripe** continua sem leitor;
- **`GET /api/importar/arquivos` devolve `ctx.dirImportar` — caminho absoluto —
  num corpo 200, por desenho antigo.** Foi *encontrado* pela Fase F e **não
  corrigido**: é resposta de sucesso, não de erro, e o portão da §1 declara
  explicitamente que não o alcança. É a primeira linha do backlog da Fase G;
- **o status do sítio de resolução de tenant** continua `e.status ?? 404`, então
  um erro de `fs` ali responde **404** com corpo genérico. O corpo parou de
  vazar; a incoerência do status não foi tocada.
---

## ADR-0049 — O caminho do volume numa resposta que deu certo, o status de um erro de disco, a tabela que se deriva e o relato que antecede o ato

**Contexto.** A Fase G pegou o que a Fase F fechou pela metade e o que três
documentos seguidos adiaram. Duas das quatro decisões abaixo existem porque uma
premissa escrita no prompt anterior estava errada, e a medição a derrubou antes
de virar código.

### 1. Caminho de disco numa resposta de SUCESSO sai por DESTINATÁRIO, não é removido

**O defeito, dimensionado antes de existir correção.** O `PROMPT-SAAS-FASE-G.md`
conhecia **uma** rota vazando caminho absoluto num corpo `200` —
`GET /api/importar/arquivos` — e declarava, no item 3 da §4.2, que o resto não
tinha sido buscado: *"ausência de achado aqui é ausência de busca"*.

A busca virou `infra/medir-caminhos-resposta.mjs`, que sobe um servidor de
verdade e faz `GET` em toda rota sem parâmetro. Em 17/08/2026:

```
rotas declaradas em api.mjs: 91
  GET sem parâmetro (VARRIDAS): 34
  GET com :parâmetro (NÃO varridas): 7
  não-GET (NÃO varridas): 50
rotas que devolvem o CAMINHO ABSOLUTO do volume: 3
  - /api/estado
  - /api/importar/arquivos
  - /api/assistente
```

**TRÊS, e a que ninguém conhecia é a pior.** `GET /api/estado` vaza **duas**
vezes — `banco.caminho` e `backups.diretorio` — e é a rota de diagnóstico,
aberta a qualquer titular autenticado: ela entrega a estrutura do volume inteira
de uma vez. `GET /api/assistente` vaza `dirAnexos`, e esse é o sítio que nenhuma
leitura do manipulador acharia: o campo não é montado ali, é **ecoado** por
`assistente.estado`, que recebe `{ dirAnexos }` e o devolve.

É a armadilha 31 num terreno novo. Contar a **forma** — o que sai na resposta —
achou o triplo do que contar o **mecanismo** — quem escreve o campo — teria
achado. Medir em runtime não foi preferência de estilo: foi a única coisa capaz
de ver o eco indireto.

**Decisão.** `caminhoVisivel(modo, caminho)`, em `core/modo.mjs`, é o único
caminho pelo qual um caminho de disco chega a uma resposta. Em `LOCAL` devolve o
caminho; em qualquer outra coisa devolve `null`.

Três consequências, e as três são deliberadas:

1. **A divisão é a mesma do ADR-0048 §1: destinatário.** Em modo local quem lê é
   a pessoa que tem o disco na mão — a tela de importação manda ela pôr arquivos
   naquela pasta, e a de diagnóstico existe para dizer onde o banco está.
   Esconder ali não protege ninguém e quebra o produto. Em modo hospedado quem lê
   não tem o disco;
2. **Falha fechado para o lado OPOSTO ao de `lerModo`.** Ali tudo que não é o
   opt-in exato vira `LOCAL`, porque o risco de errar é abrir a API para a
   internet. Aqui tudo que não é `LOCAL` exato **esconde**, porque o risco de
   errar é mostrar o volume. Escrever `modo !== HOSPEDADO` revelaria o caminho
   para qualquer `ctx` montado à mão sem `modo`;
3. **`null`, nunca campo ausente.** Uma tela que lê `info.banco.caminho`
   distingue `null` ("não é para você ver") de `undefined` ("servidor antigo, ou
   li o campo errado"). As três telas consumidoras em `src/web/telas.js` foram
   ajustadas para dizer isso em vez de imprimir vazio.

**O portão afirma os DOIS lados**, e isso não é zelo: um portão que só exigisse
ausência em hospedado ficaria **verde** se alguém apagasse os campos de todo
mundo, e a tela local perderia informação sem ninguém perceber. É o mesmo modo de
falha que o último item da §8.3 do prompt descreve para o log — a correção
**move** a informação, e se ela sumir dos dois lados a operação ficou cega.

**O que ele não alcança**, declarado no próprio arquivo: as 7 rotas paramétricas,
as 50 de mutação, vazamento sob condição, e caminho absoluto que não seja o do
volume. O recíproco estático cobre as 91 rotas contra a **forma** do defeito, e
em troca não vê o eco indireto — cada metade cobre o ponto cego da outra, que é a
diferença entre recíproco e a armadilha 33.

### 2. O status de um erro reusa o discriminante do corpo

**O defeito.** A resolução de tenant respondia `e.status ?? 404`. Um erro de
disco ali — `prepararBanco` falhando, volume não montado, permissão negada —
chega sem `status`, e virava **404**. Num serviço com subdomínio por cliente, 404
é ruído normal: a falha de infraestrutura não sumia do painel por acidente, sumia
por **classificação**. E o log saía como `aviso`, então o outro lado também
calava.

**Decisão.** `statusDoErro(e, padrao)` reusa `ERROS_DO_CLIENTE` — a mesma divisão
de destinatário do ADR-0048 §1, que já tem portão de pertinência exata. Erro do
cliente honra o `status` que traz, ou cai no padrão de quem chamou (404 naquele
sítio). Erro do operador ou desconhecido vale **500**, mesmo com 4xx colado; um
5xx próprio sobrevive, porque é a única forma de um erro de servidor dizer algo
mais específico que "quebrou". O nível do log acompanha o status.

**Por que não um critério novo.** A §5.2 do prompt avisava que a resposta não é
"troque tudo para 500": `ErroDeTenant` e `ErroDeAssinante` chegam ali
legitimamente e os dois são do cliente. A pergunta "de quem é a culpa deste erro"
já tinha sido respondida uma vez, e inventar a segunda resposta seria a armadilha
24 sobre a decisão mais cara do arquivo. **Assinante inexistente continua 404**, e
há caso afirmando isso — trocar tudo para 500 encheria o painel do ruído oposto.

### 3. A tabela de suítes do README é DERIVADA, com portão de bijeção

**O defeito.** Medida em 12/08/2026 e parada: 18 linhas para 44 arquivos,
listando `pluggy.test.mjs` — que não existe mais — e nenhuma das suítes de SaaS.
Armadilha 24 sobre documentação.

**Decisão.** A tabela fica, com as 44 linhas, e ganha dono: o caso
`README — a tabela de suítes é uma BIJEÇÃO com tests/*.test.mjs`, em
`local.test.mjs`, reprova a suíte se sobrar ou faltar uma linha.

Das duas saídas que a §5.4 oferecia — derivar ou parar de enumerar —, derivar
ganhou porque a coluna "Cobre" tem valor real: o nome do arquivo sozinho não diz
que `isolamento.test.mjs` é *o* portão. **Bijeção, nos dois sentidos**: só um
sentido deixaria passar a linha de uma suíte apagada, que é exatamente o que a
linha do `pluggy` era.

O portão declara que **não** confere se a descrição diz a verdade. Ele afirma que
a linha existe, e nada mais.

Duas linhas do Definition of Done foram junto: elas ainda diziam *"nenhuma URL
externa fora de `pluggy-api.mjs`"*, arquivo que não existe — e afirmação de REDE
é a mais cara de deixar errada, porque contradiz a lista fechada de três saídas
que vale hoje (armadilha 23). A linha agora traz o `grep` que as mede.

### 4. O relato de uma exclusão ANTECEDE a exclusão, e não pode ser calado

**A premissa errada, e a medição que a derrubou.** O `PROMPT-SAAS-FASE-G.md §4.2`
item 4 afirmava que `varrerRetencao` e `migrarTenants` *"seguem relatando só no
fim"*, e a §5.3 pedia decidir **onde** o relato incremental cai — uma decisão que
três documentos seguidos adiaram. Medindo antes de escrever a primeira linha:

```
grep -n "log\[" src/manutencao.mjs
 91: log[r.erro ? 'erro' : 'info']('frota', `registro: …`)
101: log[linha.erro ? 'erro' : 'info']('frota', `${tenant}: …`)
437: log[linha.erro ? 'erro' : 'info']('retencao', `${a.tenant}: …`)
```

As duas **já** relatam linha a linha, dentro do laço, e no destino exato que a
§5.3 chutava como provável ("stdout linha a linha, e o host que redirecione"). A
decisão que ninguém tomava já estava tomada no código. Um `grep` por `log.info`
não a via, porque a chamada é por **acesso computado** — armadilha 36.

**O que faltava de verdade era a ORDEM.** A linha do assinante é escrita *depois*
de `excluirAssinante` retornar. Uma interrupção entre as duas — `Ctrl-C`, OOM
kill, timeout do host — apaga o assinante e não deixa registro nenhum. E o
ADR-0048 §3 decidiu que o app **não** guarda auditoria da exclusão, justamente
porque reter o identificador de quem pediu para ser esquecido não cumpre
exclusão. A saída do comando é o único registro que existe, e ela não pode
começar depois do ato.

**Decisão.** Antes de apagar, `varrerRetencao` escreve `APAGANDO <tenant>`. Duas
propriedades, e as duas têm portão:

1. vai para o **stderr**. O stdout é do `--json`, e uma linha de progresso ali
   quebraria o `JSON.parse` de quem consome o comando;
2. **não obedece `silencioso`.** `--json` passa `silencioso: true`, e é
   exatamente a invocação em que o relato importa mais, porque nada mais sai até
   o fim. Uma operação destrutiva que pode ser calada por completo é o defeito,
   não a configuração.

`migrarTenants` **não** ganhou o par disto, e a assimetria é medida: migrar é
transacional e tira backup pré-migração, então uma interrupção no meio não perde
dado. Aqui perde.

⚠️ O portão estático desta decisão reprovou contra o código **correto** na
primeira versão: o bloco de comentário que explica por que o relato não obedece
`silencioso` contém a palavra três vezes. Armadilha 27 pela terceira vez — e
desta vez ela disparou dentro do mesmo commit que escreveu a prosa. O recorte
agora tira comentário antes de varrer.

### 5. O descritor por assinante aberto passa a ser medido, e a política continua não existindo

`criarResolvedor` afirma desde a Fase C que *"com N assinantes ativos, são N
descritores de arquivo abertos"*, e que o número em que isso dói não foi medido.
Medido em 17/08/2026 (`node infra/medir-frota.mjs 50`, Windows):

```
bancos abertos no cache            50
descritores antes → depois         233 → 483  (+250)
por assinante aberto (descritor)   5.00
por assinante aberto               826 KB de RSS
```

**Cinco handles por assinante, não um.** Com base de 233 e `ulimit -n` de 1024, a
parede de descritor fica por volta de **158** assinantes — acima da parede de RSS
herdada da Fase D (500–600 num container de 512 MB, aqui remedida em 826 KB por
assinante). **A memória morde primeiro.**

Por isso o ADR-0045 §4 continua valendo sem mudança: nenhuma política de despejo
entra sem número, e o número que agora existe diz que a urgência está noutro
lugar. `process.report` não serve para isto — os handles são abertos pelo SQLite
em código nativo, e o libuv não os conhece; a contagem é do sistema operacional,
por plataforma, e devolve `null` onde não sabe medir, porque um zero silencioso
viraria "medido, e é zero".

## ADR-0050 — A rede que dizia a verdade errada, as sete paramétricas, o `--` que o npm engole, e o que ficou sem número

**Contexto.** A Fase H fechou os dois `[P1]` que a Fase G deixou nomeados e
decidiu os três `[P2]`, um deles fechando com "documentado, não corrigido" — que
é uma decisão tão legítima quanto as outras, quando escrita.

### 1. `rede.somenteLoopback` mentia em hospedado — e não é a decisão do ADR-0049 §1

**O defeito.** `GET /api/estado` cravava `somenteLoopback: true` e
`endereco: '127.0.0.1'` incondicionalmente. Em `YF_MODO=hospedado`,
`enderecoDeEscuta` liga em todas as interfaces — a afirmação era falsa sempre
que importava mais.

**Por que não é `caminhoVisivel` de novo.** O ADR-0049 §1 esconde um campo
CERTO de um destinatário que não devia vê-lo. Aqui o campo estava **errado**
para todo mundo que o lia em modo hospedado — esconder não conserta um valor
falso, só o torna ausente-e-ainda-errado-por-omissão.

**Decisão.** `rede` passa a ler `ctx.modo` — a mesma fonte que decide o bind em
`escutar()` — e diz a verdade: `somenteLoopback: ctx.modo !== HOSPEDADO`. O
campo `endereco` não pode citar o literal `0.0.0.0`: é o único endereço aberto
do código inteiro, vive exclusivamente em `app.mjs`, e um portão estático
(`tests/local.test.mjs`) varre `src/` inteiro por ele. Hospedado, o campo diz
`'todas as interfaces'` — verdade sem violar a fonte única.

**O que ficou sem medir.** Nenhum consumidor em `src/web/` lê `rede.*` hoje —
é só diagnóstico. Se uma tela passar a depender do valor, o contrato deste
campo (string descritiva vs. endereço literal) é decisão nova, não herdada
deste ADR.

### 2. A varredura de vazamento de caminho passa a cobrir as 7 rotas paramétricas

**O que a Fase G declarou não buscado.** `infra/medir-caminhos-resposta.mjs`
visitava as 34 rotas `GET` sem `:parâmetro` e dizia, no próprio texto, que as 7
paramétricas e as 50 de mutação ficavam de fora.

**Decisão.** `fabricarFixturasParametricas` cria, pela API pública (POST de
verdade — uma conta cartão, uma conta corrente, um lançamento, uma fatura
vinculada, um parcelamento, uma reconciliação e uma assinatura), um id válido
por rota `GET .../:id`, e a varredura passa a visitar 41 das 91. **Nenhuma
vaza**, nos dois modos.

**A armadilha 19, aceita por escrito.** Um id fabricado mede a fixture, não
necessariamente o app — por isso o portão (`tests/vazamento-caminho.test.mjs`)
afirma o **denominador** (`semFixture` vazio, `>= 7` visitadas), não só a
ausência de vazamento. Uma rota paramétrica nova sem fixture correspondente
aparece nomeada em `semFixture`, em vez de desaparecer dentro da cobertura.

**O que continua fora, e por quê.** As 50 rotas de mutação: três são
destrutivas, e uma varredura que escreve mede o efeito dela mesma sobre o
próprio estado que acabou de criar. Isto não é um "ainda não", é uma fronteira
que só se move com uma fixture de reversão — fora do escopo desta fase.

### 3. `npm run` de verdade, para um comando — e o achado real não era o suposto

**O que existia.** Toda suíte de ferramenta chamava o `.mjs` direto. O
cabeçalho de `tests/exclusao-manual.test.mjs` já nomeava o risco: *"um erro no
`package.json` passaria"* pelo `npm run` em si.

**Decisão de escopo, medida antes de escrita — e corrigida DEPOIS da primeira
medição.** Testar os 6 comandos operacionais executando cada um de verdade
multiplicaria fixture por seis sem que ninguém tivesse medido defeito nos
outros cinco. `tests/npm-run.test.mjs` divide o trabalho: existência de
arquivo (barata, os 6 de uma vez, derivada do `package.json`) e execução real
só dos comandos que têm o mecanismo em risco.

**O achado, e por que a primeira hipótese estava errada.** A hipótese inicial
era que um argumento POSICIONAL sem `--` seria engolido pelo `npm run`.
Medido antes de escrever o teste: **não é** — no npm 11 deste ambiente,
`npm run assinante:excluir tenant-x` chega ao script igual a
`npm run assinante:excluir -- tenant-x`. O que é engolido é uma **FLAG**:

```
npm run assinante:excluir tenant-x --aplicar
npm warn Unknown cli config "--aplicar". [...]
> node src/ferramentas/excluir-assinante.mjs tenant-x     ← sem --aplicar
```

O `npm` lê `--aplicar` como configuração DELE, não repassa ao script, e a
exclusão roda em modo seco **em silêncio** — sem erro, sem aviso do lado da
ferramenta. É o motivo medido para o `--` ser obrigatório no comando de
exclusão (§2.2 do prompt), não estilo de runbook.

**A segunda medição que a primeira versão deste ADR pulou.** A primeira
redação afirmava *"nenhum dos outros cinco recebe flag nem argumento
posicional"* — sem `grep`. Medido em seguida: falso.
`varrer-retencao.mjs` também lê `process.argv.includes('--aplicar')`, e é o
comando **mais** destrutivo dos seis (§2.2 regra 7: apaga vários assinantes
numa chamada). O mesmo engolimento acontece lá — `npm run retencao:varrer
--aplicar` sem `--` cai em modo SECO, com o log dizendo isso — e por isso
`tests/npm-run.test.mjs` cobre os DOIS comandos de verdade, não só um.
`restaurar-tenant.mjs` tem argumento posicional mas nenhuma flag, e fica de
fora por não ter o mecanismo específico deste risco; `migrar-frota.mjs`,
`contar-assinantes.mjs` e `backup-agora.mjs` só leem `--json` e não têm modo
destrutivo — a redação anterior errou por não ter rodado o `grep` que teria
achado isso em segundos (a mesma armadilha 5 do método: *"afirmação de
ausência precisa do comando ao lado"*, e desta vez o comando não tinha sido
rodado nem para a própria decisão que este ADR registrava).

### 4. Descritores por assinante em Linux: não medido nesta fase, e por quê

**O que ficou sem número.** `contarDescritores` lê `/proc/self/fd` em Linux;
o número que existe (5,00 por assinante) é de Windows, e o ADR-0049 §5 já
registrava que ele não serve para dimensionar `ulimit -n` de container.

**Decisão.** Não forçar a medição. O único caminho disponível nesta sessão era
subir o Docker Desktop (parado) para um container Linux — ação com custo e
raio de efeito desproporcionais a um item `[P2]` cujo pior desfecho é "o número
continua sem existir", não "o número está errado". Fica para a próxima fase,
com o comando já pronto (`node infra/medir-frota.mjs 50` dentro do container),
e o `ADR-0049 §5` segue valendo sem mudança: nenhuma política de despejo entra
sem esse número.

### 5. Dados de infraestrutura em `GET /api/estado`: fica, e a razão é o destinatário

**A pergunta.** `node`, `sqlite`, `plataforma` e `hoje` saem em toda resposta
de `/api/estado` — reconhecimento barato para quem procura CVE por versão, e
também o primeiro dado que um chamado de suporte pede.

**Decisão: fica.** A mesma régua de destinatário do ADR-0048 §1 e do ADR-0049
§1 se aplica, e aqui ela aponta para manter: a rota exige sessão válida **do
próprio assinante** nos dois modos (`tests/hospedado.test.mjs`,
`sem dono cadastrado, NENHUMA rota de dados responde`). Quem lê já autenticou
como o titular daquele tenant — não é um visitante anônimo varrendo a
internet por versão de SQLite. Se a conta de um titular for comprometida, o
prêmio para quem a invadiu é o financeiro inteiro daquele assinante, não a
versão do Node; a superfície adicional que este campo abre é marginal frente
ao que a sessão já expõe.

**O que faria a decisão mudar.** Uma rota de diagnóstico alcançável sem sessão
(a `sem dono cadastrado` prova que hoje não existe), ou uma tela de terceiro
com acesso mais estreito que o do titular (não existe: hoje é um usuário por
banco, `ADR-0043 §4`). Se qualquer uma das duas nascer, este item volta a ser
uma pergunta aberta, não uma resposta.

## ADR-0051 — 21 rotas de mutação, uma contagem que não era 47/3, e dois posicionais que atravessam juntos

**Contexto.** O `PROMPT-SAAS-FASE-I.md` chegou com um único item `[P1]`
(§5.1: estender a varredura de vazamento de caminho às rotas de mutação não
destrutivas) e quatro `[P2]` (Linux, `restaurar:tenant` com dois posicionais,
vazamento sob condição de erro, dinheiro do Stripe). Esta fase fechou o
`[P1]`, mediu e corrigiu a premissa numérica com que ele chegou, fechou um
`[P2]`, e documentou os outros três como não verificados — não corrigidos.

### 1. "47 não destrutivas, 3 destrutivas" nunca foi medido, e nunca foi verdade

O documento da Fase I escreveu essa contagem em prosa, sem comando ao lado —
exatamente o padrão que a armadilha 5 (e a 40, cometida na fase anterior
dentro do texto que a explicava) pede para não repetir. Medido antes de
tocar em qualquer código:

```
grep -oE "^rota\('[A-Z]+'" src/http/api.mjs | sort | uniq -c
     10 rota('DELETE'
     41 rota('GET'
     33 rota('POST'
      7 rota('PUT'
```

**33 + 7 = 40 rotas `POST`/`PUT`, 10 `DELETE`.** Não 47 e 3. A soma (50)
bate com o `naoGet` que `infra/medir-caminhos-resposta.mjs` já vinha
reportando desde a Fase G — só a partição entre "destrutiva" e "não" estava
errada. As 10 `DELETE` incluem seis exclusões de registro comuns
(`contas`, `categorias`, `transacoes`, `parcelamentos`, `assinaturas`,
`orcamentos`, todas por `:id`) que ninguém tinha contado antes de escrever
"3" — o texto original citava `DELETE /api/assinante` e `DELETE
/api/contas/:id` como exemplo e generalizava "e similares" para um número
que nunca foi contado.

### 2. A varredura de mutação: 21 rotas distintas, com corpo sintético, zero vazamento

`varrerMutacoes`, em `infra/medir-caminhos-resposta.mjs`, cobre 21 das 40
rotas `POST`/`PUT` — a fixture e a chamada medida são a MESMA requisição
(ver §3), fabricadas em sequência pela API pública dentro do mesmo diretório
temporário que a varredura já destrói ao final. Ficam de fora, cada uma com
motivo nomeado no comentário da função:

  - **serviço externo de verdade** — `POST /api/stripe/webhook` (exige
    assinatura HMAC válida) e `POST /api/cobranca/portal` (chama
    `buscarStripe`; a regra 2.6 do prompt proíbe qualquer chamada real à
    conta LIVE, e esta varredura roda fora do arreio de testes que injeta o
    duplo);
  - **invalidação da própria sessão da varredura** — `auth/login`,
    `auth/refresh`, `auth/logout`, `auth/senha`, `auth/revogar` trocam ou
    derrubam o token com que o resto da varredura autentica; rodá-las
    mediria a ORDEM DE EXECUÇÃO da varredura, não a rota (armadilha 18);
  - **bytes de arquivo reais** — `importar/inspecionar`, `/previa`,
    `/confirmar` recebem conteúdo de extrato; fabricar um em torno da
    fixture não muda o que se está medindo (vazamento de caminho), só
    aumenta o risco de a fixture ser o próprio achado (armadilha 19);
  - **mantença interna, não ação de titular** — `assinaturas/provisionar`
    roda pelo cron, não por um cliente; sem uma assinatura vencida fabricada
    o caminho exercitado seria vazio;
  - **as 10 `DELETE`** — fora por decisão explícita de escopo (§5.1 do
    prompt: "sem apagar"), não por serem as únicas destrutivas — ver §1.

Nenhuma das 21 vaza, nos dois modos (hospedado e local). O teste afirma o
DENOMINADOR (`>= 21` rotas distintas, não só ausência de vazamento) pela
mesma razão que a varredura paramétrica da Fase H afirma `semFixture`: uma
rota nova sem chamada correspondente precisa aparecer como cobertura menor,
não desaparecer em silêncio.

### 3. O defeito da primeira versão: fabricar e escanear em passos separados

A primeira redação desta função criava a fixture com um `POST` e depois
REENVIAVA o mesmo `POST` para "escanear" a resposta — o padrão que
`fabricarFixturasParametricas` usa para as rotas `GET .../:id` (cria uma
vez, visita depois). Para rotas de CRIAÇÃO isso não funciona: a segunda
`POST /api/categorias` colidiu com a restrição de nome único da primeira
(`409 já existe "Categoria da varredura" sob o mesmo pai`), medido rodando o
script antes de escrever qualquer teste. A correção: a chamada que cria a
fixture É a chamada medida — uma função, uma execução por rota, sem réplica.

### 4. `npm run restaurar:tenant <tenant> <arquivo>`: os dois posicionais atravessam juntos

A Fase H mediu que UM posicional (`npm run assinante:excluir -- <tenant>`)
atravessa o `npm run` sem precisar de `--` — o risco real era de FLAG, não
de posicional (armadilha 39). `restaurar-tenant.mjs` tem DOIS posicionais e
nenhuma flag; ninguém tinha medido se o segundo sobrevive junto do primeiro.

Medido: sim. `npm run restaurar:tenant tenant-teste-restaurar
backup-inexistente.db` chega a `restaurarTenant` com os dois valores — a
prova é a mensagem "este backup não está no diretório deste assinante", que
só aparece se `tenant` tiver virado um caminho de diretório válido (não
`undefined`) E `arquivo` tiver chegado como string (idem); qualquer um dos
dois ausente cairia no "faltam argumentos" da própria ferramenta antes de
chegar lá. `tests/npm-run.test.mjs` ganhou o caso.

### 5. O que ficou como "não verificado", e por quê — não "corrigido"

  - **Descritores por assinante em Linux (§5.2, `[P2]`).** Mesmo estado da
    Fase H: Docker Desktop parado, sem outro ambiente Linux disponível.
    Subir o Docker inteiro para um número `[P2]` continua desproporcional —
    a decisão do ADR-0050 §4 não mudou, só foi reconfirmada;
  - **Vazamento sob condição de erro, sistemático (§5.4, `[P2]`).**
    `tests/vazamento-erro.test.mjs` já força um erro de disco real em `POST
    /api/exportar` — que por coincidência é uma das 21 rotas que a
    varredura de sucesso desta fase agora cobre —, mas isso é UM caso
    escolhido à mão, não uma varredura sistemática que force erro em cada
    rota do caminho feliz e confira o corpo. A interseção que o prompt pede
    (§5.4) não está fechada; só tem um ponto de dado a mais do que tinha;
  - **Dinheiro do Stripe (§5.5, `[P2]`).** Sem leitor. Nada mudou, nada foi
    buscado — mesma frase do `ADR-0050`, ainda verdadeira.

Nenhum dos três teve o orçamento da fase gasto tentando contorná-los, na
mesma régua do item 4 do ADR-0050: o custo de forçar supera o valor de um
item `[P2]` cujo pior desfecho já conhecido é "continua sem número", não
"o número está errado".

## ADR-0052 — 34 rotas de mutação, um buraco sem nome na lista da Fase I, e um rótulo que mentia sobre o que contava

**Contexto.** O `PROMPT-SAAS-FASE-J.md` chegou com um item de escopo a
decidir (§5.1: as 19 rotas de mutação restantes, e as 10 `DELETE`, na
varredura de vazamento de caminho) e dois `[P2]` herdados (Linux, vazamento
sob erro sistemático). Esta fase tratou o §5.1 como `[P1]`, estendeu a
varredura de 21 para 34 rotas distintas (33 em modo local), e documentou os
dois `[P2]` como ainda não verificados — mesma régua do ADR-0051.

### 1. A lista de exclusões da Fase I tinha um buraco que o próprio comentário não nomeava

O comentário de `varrerMutacoes` escrito na Fase I dava um motivo para CADA
categoria de rota fora da varredura — serviço externo, sessão, bytes de
arquivo, mantença interna, ou "é uma das 10 `DELETE`". Cinco rotas não
cabiam em nenhuma categoria: `POST /api/parcelamentos`, `PUT
/api/contas/:id`, `PUT /api/transacoes/:id`, `PUT /api/parcelamentos/:id`,
`PUT /api/assinaturas/:id`. Não exigem Stripe, não derrubam sessão, não
pedem bytes de arquivo, não são cron — simplesmente não tinham entrado.

Isto só apareceu porque medir "quais das 40 estão cobertas" foi o primeiro
passo, antes de escrever qualquer linha nova (a mesma disciplina da
armadilha 44, aplicada agora ao CÓDIGO da fase anterior, não só ao prompt
dela): a lista de labels usados em `chamar()` tem 21 entradas, e comparada
rota a rota contra as 40 `POST`/`PUT`, cinco delas não se encaixavam em
nenhuma das quatro razões documentadas. **Uma lista de exclusões com motivo
para cada item pode ainda assim estar incompleta — o motivo dado para as
outras 14 não prova que a 15ª tem algum.**

### 2. As 13 rotas que entraram, e como evitaram o erro da Fase I (armadilha 43)

Cobertas com entidades DESCARTÁVEIS, criadas só para isto — nunca sobre
`contaCorrente`, `cartaoPagamento`, `cartaoParcelar` ou a `categoria`
principal, que o resto da função ainda usa depois:

  - **4 `PUT` de registro comum** (`contas/:id`, `transacoes/:id`,
    `parcelamentos/:id`, `assinaturas/:id`) e **`POST
    /api/parcelamentos`** — mesmo padrão de criação/edição que as demais;
  - **6 das 10 `DELETE`** (`contas/:id`, `categorias/:id`,
    `transacoes/:id`, `parcelamentos/:id`, `assinaturas/:id`,
    `orcamentos/:id`) — em ordem que respeita as próprias restrições de
    negócio: a transação sai antes da conta (`contas.excluir` recusa conta
    com lançamento), o parcelamento sai antes da conta pela mesma razão, o
    orçamento sai antes da categoria (`orcamentos` referencia
    `categoria_id`);
  - **`DELETE /api/faturas/:id/pagamento`**, desfazendo o mesmo pagamento
    que a chamada anterior na mesma função acabara de registrar — zero
    fixture nova;
  - **`DELETE /api/assinante`**, só em modo HOSPEDADO e como a ÚLTIMA
    chamada da função — ver §3.

Ficam fora as mesmas 14 rotas que a Fase I já tinha justificado (menos as 5
do item 1, mais `auth/registrar`, que passou a ter motivo explícito: chamá-
la de novo criaria um SEGUNDO dono a meio da varredura, trocando o que está
autenticado — armadilha 18), e mais 2 `DELETE` (`importar/lotes/:id`,
`entrada/aprendido/:termo`) que dependem de estado que nada nesta função
fabrica. Zero vazamento nas 34 (33 em local).

### 3. `DELETE /api/assinante` dentro da própria varredura: por que é seguro aqui

É uma das quatro operações irreversíveis da regra 7 do prompt, e por isso
mereceu verificação própria antes de entrar. Duas perguntas:

  - **O mecanismo já está provado neste SO?** Sim — `tests/exclusao.test.mjs`
    já chama `DELETE /api/assinante` por HTTP contra um servidor vivo no
    Windows deste ambiente, e passa. O comentário da própria rota em
    `src/http/api.mjs` documenta por que a ordem importa:
    `ctx.resolvedor.fecharTenant(ctx.tenant)` roda ANTES do `rmSync`, porque
    sem isso o Windows recusa apagar um arquivo aberto (`EPERM`) e o Linux
    apaga silenciosamente um inode sem nome — medido na Fase G/H, não
    redescoberto aqui;
  - **É seguro CHAMÁ-LA dentro da medição?** Sim, com uma condição: só como
    a ÚLTIMA linha de `varrerMutacoes`, e só em modo hospedado. O assinante
    inteiro é descartável — criado só para esta medição, dentro do
    `dirTemp` que a varredura já destrói ao final — e nenhuma chamada depois
    dela tentaria reusar um token que acabou de ser invalidado.

Em modo LOCAL a rota nem existe (`ctx.registro`/`ctx.assinante` não
existem fora do hospedado — ADR-0041 §7.3), por isso o denominador local é
33, não 34: não é lacuna, é a mesma rota indisponível por arquitetura.

### 4. O defeito que a própria implementação cometeu, achado antes de commitar

A primeira versão desta extensão rotulava as chamadas de criação novas como
`'POST /api/contas (descartável)'`, `'POST /api/transacoes (descartável)'`,
`'POST /api/assinaturas (descartável)'` e `'POST /api/categorias
(descartável)'` — rótulos DIFERENTES dos já usados (`'POST /api/contas
(mutação)'` etc.) para a MESMA rota. Como `rotasUnicasMutacao` conta
`new Set(r.mutacoes.visitadas).size` sobre o RÓTULO, não sobre o
método+caminho, cada rótulo novo virava uma entrada extra no `Set` — a
varredura reportou 38 rotas distintas em hospedado quando só 34 rotas
DISTINTAS (por método+caminho) estavam de fato cobertas; as outras 4 eram a
mesma rota contada duas vezes sob nomes diferentes.

Achado rodando `node infra/medir-caminhos-resposta.mjs` e comparando o
número contra a lista de labels escrita à mão — não pelo teste, que só
afirma um piso (`>= 34`) e não teria acusado um número ACIMA do esperado.
Corrigido reaproveitando o rótulo original nas quatro chamadas de criação
que reusam uma rota já contada. **Um rótulo novo para uma chamada que
reaproveita uma rota já coberta não mede uma rota a mais — mede a mesma rota
duas vezes, e infla o denominador sem cobrir nada.**

### 5. O que ficou como "não verificado", e por quê

  - **Descritores por assinante em Linux (§5.2, `[P2]`).** Quarta fase
    seguida sem ambiente Linux: `docker ps` falha com "cannot connect to
    the Docker API at npipe:////./pipe/dockerDesktopLinuxEngine". Mesma
    decisão do ADR-0050 §4, reconfirmada outra vez, não revertida;
  - **Vazamento sob condição de erro, sistemático (§5.3, `[P2]`).** Segue
    exatamente como o ADR-0051 §5 descreveu: `POST /api/exportar` é o único
    caso com os dois lados (feliz e quebrado) cobertos, e por coincidência,
    não por desenho. Construir a interseção — forçar erro de `fs` em cada
    uma das agora 62 rotas do caminho feliz (34 GET + 7 paramétricas + 34
    mutação, se em vez de 21 mutação como no ADR-0051) e conferir o corpo —
    é trabalho de infraestrutura de teste, não de correção, e não coube no
    orçamento desta fase.

Nenhum dos dois teve o orçamento gasto tentando contorná-lo — mesma régua
do ADR-0050 §4 e do ADR-0051 §5: o custo de forçar supera o valor de um
item `[P2]` cujo pior desfecho já conhecido é "continua sem número".

---

## ADR-0053 — três contagens erradas ao mesmo tempo, um complemento correto que as escondia, e o piso que por desenho não acusa

**Contexto.** O `PROMPT-SAAS-FASE-K.md` chegou com quatro `[P2]` e nenhum
`[P1]`: as 16 rotas de mutação restantes (§5.1), o número de descritores em
Linux (§5.2), o vazamento sob condição de erro (§5.3) e dinheiro vindo do
Stripe (§5.4). A §8.1 item 4 mandava reconferir todo número do documento
**antes** de implementar contra ele — inclusive "qualquer lista de exclusões
com motivo por categoria" (armadilha 45). Essa reconferência foi feita
primeiro, e é ela que produziu o trabalho desta fase: nenhum dos quatro `[P2]`
foi tocado, porque a verificação prévia achou defeito no que já estava
commitado.

### 1. Duas contagens em prosa, erradas, com o complemento certo

`node infra/medir-caminhos-resposta.mjs` reporta 34 rotas de mutação cobertas.
Comparando os rótulos de `chamar()` contra o inventário não-GET de `ROTAS`,
rota a rota:

```
inventário não-GET: 50 | POST+PUT: 40 | DELETE: 10
COBERTAS: 34 | POST+PUT: 26 | DELETE: 8
FORA:     16 | POST+PUT: 14 | DELETE: 2
```

Duas afirmações commitadas contradizem isso:

- **`PROMPT-SAAS-FASE-K.md` §1.2 e §4.1**: *"fabrica E mede 34 das 40 rotas
  `POST`/`PUT` em hospedado (33 em local), mais 8 das 10 `DELETE`"*. Isso
  somaria 42 rotas cobertas num conjunto que tem 34. O **34 é o total
  não-GET**; a fatia `POST`/`PUT` é **26**. O número certo foi atribuído ao
  subconjunto errado, e a soma resultante excede o próprio total;
- **o cabeçalho de `varrerMutacoes`**: *"O que a Fase J acrescentou (14
  rotas...)"*. `git show d76a148` mede a Fase I em 21 rótulos distintos, e o
  bloco logo abaixo enumera 13 acréscimos — 21 + 13 = 34. O **14** era
  contaminação do outro 14 que aparece poucas linhas adiante ("as 14 rotas
  restantes"): dois papéis diferentes, o mesmo número, e nenhum dos dois
  derivado de nada.

A mesma prosa ainda dizia "os MESMOS quatro motivos" sobre uma lista de
**seis** marcadores, e chamava de "14 rotas restantes" uma enumeração que
cobre **16** (14 `POST`/`PUT` + 2 `DELETE`).

**O que fez os três sobreviverem a duas revisões foi o COMPLEMENTO estar
certo.** "14 fora, 2 `DELETE` fora, 16 no total" bate exatamente com a saída
da ferramenta, e bateu em todas as leituras. Um complemento correto dá à
atribuição do total uma aparência de verificada que ela não tem: conferir que
`total − cobertas = fora` não testa se `cobertas` foi atribuído ao
subconjunto certo, porque o mesmo 16 sai de "26 de 40 mais 8 de 10" e de "34
de 40 mais 8 de 10" quando quem soma já acredita no total. **Verificar o
complemento não é verificar a decomposição** (armadilha 47).

### 2. O sufixo decorativo, e o 34 que estava certo por coincidência

O terceiro defeito só ficou visível depois de a contagem passar a ser
derivada, e é o mais sério dos três.

A Fase J corrigiu a armadilha 46 — rótulo novo para rota já contada infla o
denominador — reaproveitando um rótulo único por rota, mas escreveu esse
rótulo como `'POST /api/contas (mutação)'`. O sufixo é decoração: **ele faz o
rótulo deixar de casar com qualquer rota de `ROTAS`**. Cinco rótulos ficaram
assim, e a comparação automática contra o inventário os classifica como
fantasmas.

O total 34 estava correto **por coincidência**: cada um dos cinco rótulos
sufixados era o único rótulo daquelas cinco rotas, então `Set.size` calhava de
valer o número de rotas distintas. Bastava alguém acrescentar depois uma
chamada sem sufixo à mesma rota — `'POST /api/contas'` — para o `Set` passar a
dizer 35 cobrindo 34. Isto é a armadilha 46 reaberta **pela própria correção
da armadilha 46**: a correção trocou "dois rótulos descritivos para uma rota"
por "um rótulo que não é o nome da rota", e o segundo é pior, porque nenhuma
verificação automática consegue comparar um rótulo decorado com um inventário.

**A identidade de uma rota numa lista de cobertura tem de ser o próprio
`MÉTODO /caminho`, comparável por igualdade contra o inventário. Qualquer
anotação anexada à identidade transforma um portão verificável numa string
que só um humano consegue conferir** (armadilha 48).

### 3. O piso não acusa, por desenho

Os três defeitos passaram por `npm test` verde durante duas fases, e não por
descuido de quem revisou: `assert.ok(new Set(visitadas).size >= 34)` afirma um
PISO. Um piso pega o desaparecimento de cobertura e é cego a todo o resto —
inflação de rótulo, sufixo decorativo, e rota contada duas vezes. A Fase J já
tinha registrado esse limite em prosa (armadilha 46: *"um teste que só afirma
piso não acusa a inflação"*) e mesmo assim deixou o piso no lugar, porque o
achado daquela fase tinha sido corrigido à mão antes do commit e o portão
parecia acessório.

Medido, com a sabotagem aplicada e conferida no arquivo (armadilha 37) — uma
segunda chamada a `POST /api/backup` sob rótulo novo:

```
hospedado | Set.size = 35 | portao ANTIGO (>= 34) => PASSA (cego)
local     | Set.size = 34 | portao ANTIGO (>= 33) => PASSA (cego)
```

Contra o portão desta fase, as duas asserções reprovam nomeando o rótulo:
`rótulo que não casa com rota real de ROTAS — inflaria a contagem: POST
/api/backup (segunda vez)`.

**Um achado corrigido à mão antes do commit não está fechado enquanto o portão
que o pegaria continuar sendo um piso.** A correção manual resolve a instância;
o piso deixa a classe aberta.

### 4. Decisão

- `coberturaMutacoes(visitadas, rotas = ROTAS)` deriva a cobertura comparando
  rótulos contra o inventário não-GET, e devolve **a fatia por método** —
  `escritaCobertas/escritaTotal` e `exclusaoCobertas/exclusaoTotal` — além do
  total. A fatia existe porque o total sozinho foi exatamente o que permitiu a
  má atribuição do §1;
- os rótulos perdem o sufixo `(mutação)`. Identidade de rota é
  `MÉTODO /caminho`, e nada mais;
- a ferramenta imprime a fatia e **a lista nominal** do que fica de fora, em
  vez de só a contagem. Uma lista nominal não pode ser mal atribuída;
- o portão de `tests/vazamento-caminho.test.mjs` troca os dois pisos por
  afirmação **exata** (34/50, 26/40, 8/10 em hospedado; 33/50, 26/40, 7/10 em
  local) e por `fantasmas` vazio;
- `total` é afirmado em 50 com mensagem própria, para que uma rota nova em
  `ROTAS` reprove pedindo recontagem, em vez de deslocar as outras asserções
  em silêncio.

### 5. O que esta fase NÃO fez

Os quatro `[P2]` do `PROMPT-SAAS-FASE-K.md` seguem intactos, e é decisão, não
esquecimento: a verificação prévia que a §8.1 item 4 exigia achou defeito em
código commitado, e a regra 6 do método ("um defeito = um commit; achado novo
vira backlog") mandava fechar isto antes de abrir escopo novo.

- **§5.1** — as 16 rotas de mutação restantes (14 `POST`/`PUT`, 2 `DELETE`).
  Seguem fora, pelos seis motivos que o comentário de `varrerMutacoes` nomeia,
  agora conferidos item a item contra `coberturaMutacoes().fora` e sem buraco
  sem nome;
- **§5.2** — descritores por assinante em Linux. **Quinta fase seguida sem
  ambiente**: `docker ps` falha com *"failed to connect to the docker API at
  npipe:////./pipe/dockerDesktopLinuxEngine"*. Não verificado, de novo;
- **§5.3** — vazamento sob condição de erro, sistemático. Segue com **um** caso
  coberto (`POST /api/exportar`, por coincidência) de 75 chamadas;
- **§5.4** — dinheiro vindo do Stripe. Nenhum valor monetário do Stripe é lido
  pelo app, e `paraCentavos` continua recusando `number`. Nada mudou, nada foi
  buscado.

Nenhum dos sete conjuntos de rota/erro mudou de tamanho, pelo oitavo documento
seguido para os cinco de rota e pelo quinto para os dois de erro. Nenhuma
migration criada — sétima fase seguida. Nenhum arquivo de teste novo, logo a
tabela de suítes do README segue com bijeção intacta.

---

## ADR-0054 — a Pluggy sai do produto: o que já não existia, o que ainda prometia, e o portão que tinha virado refém

**Contexto.** O dono decidiu, na Fase L, que **não haverá integração com a
Pluggy neste app**. A instrução foi curta — "não vamos ter mais integração com
Pluggy nesse app" — e a primeira coisa a fazer não era remover nada, e sim
medir o que de fato existia.

### 1. A integração já tinha saído, e não era isso que restava

O cliente que falaria com `api.pluggy.ai` saiu na **Fase 7**, quando o dono
pediu para desfazer a conexão com o banco. Medido antes de qualquer edição:

- `src/integracoes/` tem três arquivos — `ia.mjs`, `stripe.mjs`,
  `telegram.mjs`. Não há `pluggy.mjs` nem `pluggy-api.mjs`;
- a lista fechada de saídas de rede tem três hosts, e nenhum é o dela;
- não há rota;
- **dois portões já afirmavam a ausência**: `tests/seguranca.test.mjs` exige
  `e.pluggy === undefined` em `GET /api/estado`, e `tests/local.test.mjs`
  reprova na quarta URL externa.

O que restava era **resíduo em quatro camadas**: três tabelas da migration 009,
três chaves de `configuracoes`, o valor `'pluggy'` em `ORIGENS`, código
defensivo que tratava as tabelas como opcionais, e a documentação.

**A distinção que decidiu o escopo:** resíduo de schema que nomeia um
fornecedor não é herança inerte, é **promessa**. Um `pluggy_ativo` em
`configuracoes` diz que existe algo para ligar; um `pluggy_staging` diz que
existe um lugar para onde dados iriam. Nenhum dos dois era verdade, e nenhum
tinha leitor. Enquanto a decisão era "opt-in desligado", o resíduo se explicava
sozinho; com a decisão virando "não existe", ele passou a mentir.

### 2. A remoção é para frente: migration 014, nunca edição da 009

`versao_schema` é a CONTAGEM de arquivos em `src/migrations/`
(`tests/seguranca.test.mjs`). Apagar ou editar a 009 renumeraria o schema
inteiro para trás e faria todo banco existente se declarar mais novo que o
código. Migration aplicada é imutável: a 009 continua contando que a staging
existiu, e a 014 conta que ela saiu.

Medido antes do `DROP`, em `dados/financas.db`, somente contagens:

```
pluggy_staging 0 · pluggy_sincronizacoes 0 · pluggy_contas 0
transacoes com origem='pluggy': 0
```

Zero linhas e zero transações — o que era esperado, porque o cliente nunca
existiu. **Esta migration não destrói dado de ninguém. Ela destrói uma
promessa.**

### 3. O CHECK que NÃO muda, e o teto que passa a decidir

`transacoes.origem` tem um CHECK, na migration 003, que aceita sete valores —
`'pluggy'` entre eles. Ele **fica**. Mudar um CHECK em SQLite exige recriar a
tabela, e a migration 010 já registrou essa decisão nestas palavras:
*"reescrever a tabela central do app para registrar por qual tela eu digitei é
risco desproporcional ao ganho"*. Vale igual aqui, e com ganho ainda menor.

A assimetria resultante é deliberada e tem um sentido só: **o CHECK é o piso,
com sete valores; `ORIGENS` em `src/dominio/transacoes.mjs` é o teto, com
seis.** `transacoes.criar` consulta o teto, e é o único caminho de escrita — o
app recusa `origem = 'pluggy'` antes de o banco ter chance de aceitá-la. Um
piso mais largo que o teto é seguro; o inverso não seria.

### 4. O portão de não-retorno varre CÓDIGO, não prosa

Remover não é decidir; o que torna a decisão durável é o portão. O novo caso de
`tests/local.test.mjs` reprova se qualquer arquivo de `src/` (mais
`servidor.mjs`) trouxer um identificador da Pluggy de volta — **com os
comentários removidos**, e a distinção é o que o torna utilizável.

As migrations 009 e 014 nomeiam a Pluggy porque contam a história. `env.mjs`,
`rotas.mjs`, `servidor.mjs` e `estilo.css` a citam para explicar por que uma
decisão foi tomada. Apagar essas frases não deixaria o produto mais limpo:
deixaria as decisões inexplicáveis. O que não pode voltar é **identificador** —
uma tabela, uma variável, uma chave, uma URL.

O portão diz, no próprio texto, o que não alcança (armadilha 25): um cliente da
Pluggy escrito sob outro nome. Para esse, quem responde é o portão de URL
externa, que reprova na quarta saída de rede seja qual for o nome dela. Ambas
as metades do portão novo — a varredura de código e a asserção sobre `ORIGENS`
— foram vistas reprovando **separadamente**, porque a primeira asserção
interrompe o caso e esconderia a segunda (armadilha 39).

### 5. Dois achados colaterais, medidos e não presumidos

**A documentação estava mais desatualizada que o código.** O README descrevia a
Pluggy como recurso vivo, com aviso de privacidade, três credenciais e um botão
"Conectar banco" no rodapé da barra lateral. `grep -rn "Conectar banco" src/`
não devolve nada — a tela saiu na Fase 7 e o texto ficou. A mesma seção de
estrutura listava `pluggy-api` em `integracoes/` (nunca existiu ali) e
`001…011` em `migrations/` (são 14), e o bloco de verificação dizia 44 suítes
(são 47).

**O comentário de `classificar()` afirmava "DOIS consumidores reais": a
importação por arquivo e a sincronização com a Pluggy.** `grep -rn
"classificar" src/` mostra um. Corrigido, e a razão de a função continuar
separada trocada de "dois chamadores" para "um contrato" — a restrição 2.9
exige que tudo que vira lançamento passe pelo mesmo dedupe, e a porta fica
pronta para a próxima fonte. É a armadilha 5 numa afirmação de PLURALIDADE, e
não de ausência: "tem dois consumidores" precisa do `grep` do mesmo jeito que
"nenhum outro faz X" precisa.

### 6. O portão que tinha virado refém das chaves que saíram

O caso que guardava o `.env.example` afirmava que `PLUGGY_CLIENT_ID`,
`PLUGGY_CLIENT_SECRET` e `PLUGGY_ITEM_ID` **existiam** com valor vazio. Elas
eram as únicas chaves não comentadas do arquivo — todas as outras são exemplos
comentados —, e por isso o portão só conseguia se expressar através delas.
Removê-las quebrava o portão por construção.

**Reapontá-lo para outra chave qualquer seria trocar de refém**, e a primeira
versão desta correção fez pior: reescreveu a asserção como "nenhum valor deste
arquivo parece um segredo de verdade", varrendo todas as chaves. Isso já tinha
**portão dono** — o caso `.env.example não carrega credencial`, no mesmo
arquivo, com regexes por forma e a decisão deliberada de não ecoar o que casou.
A duplicata era ainda mais fraca que a dona, porque estava ancorada (`^…$`).

*Revelado por:* a sabotagem. Ao plantar um `whsec_` de aparência real, **duas**
asserções reprovaram, e é essa a assinatura da armadilha 33 — uma propriedade
com dois portões. A duplicata foi removida; ficou apenas o que não tem dono em
lugar nenhum: a varredura de credencial embutida em `src/`, que o portão dono
não alcança porque ele só lê o `.env.example`. Ela foi generalizada de
`PLUGGY_CLIENT_SECRET` para as formas do Stripe, a única credencial que o app
ainda usa, e reporta **só o caminho** — nunca o valor (regra 16).

### 7. Consequências

- `docs/schema.md` vai a **v14**, com a linha da 014 e a seção da Fase 5 virada
  registro histórico;
- a pendência de validação 4 do README (`/bills` e parcelas futuras do Nubank)
  **deixa de existir**: era pergunta sobre uma integração que não haverá. As
  pendências passam de quatro a três;
- `npm run migrar:frota` é necessário no próximo deploy hospedado, porque a 014
  precisa alcançar todo assinante;
- os dois portões de ausência da Fase 7 (`e.pluggy === undefined` e a lista de
  três saídas) **ficam**, e a prosa de ambos foi corrigida: eles diziam que "as
  tabelas de staging continuam no banco", o que a 014 tornou falso.

### 8. O que reabriria esta decisão

Nada disto é vedado para sempre; o que está registrado é que **não é um item de
backlog**, e que voltar atrás custa uma decisão nova. Reabriria: o dono querer
sincronização automática com o banco e aceitar explicitamente que os dados
financeiros transitem e fiquem armazenados na infraestrutura de um terceiro.
Isso contraria o requisito de "tudo local", e é por isso que a escolha é dele e
não pode ser tomada por inércia de um schema que ninguém removeu.
## ADR-0055 — a Fase L mede as três classes que faltavam: infraestrutura na resposta, as exclusões que eram hipótese, e o corpo de erro das 16

**Contexto.** As Fases G a K varreram o **caminho do volume** no corpo das
respostas de sucesso, e o fizeram cada vez mais fundo: 21 rotas de mutação, 34,
depois a contagem derivada e o portão exato. Sobravam três buracos de natureza
diferente, e nenhum deles era "mais fundo na mesma varredura":

1. **outro dado**, não o caminho — versão do Node, plataforma, host. Só
   `/api/estado` tinha sido auditada, na Fase H;
2. **outra pergunta sobre a mesma lista** — 16 rotas de mutação estavam fora da
   varredura por uma lista de motivos herdada da Fase I, e ninguém tinha testado
   os motivos;
3. **o outro lado da resposta** — o corpo de ERRO. A Fase F cravou um caso.

### 1. Infraestrutura na resposta: uma rota, e ela é a de diagnóstico

`infra/medir-infra-resposta.mjs` procura `process.version`, `process.platform`,
`process.arch`, `process.execPath`, `os.hostname()`, `os.type()`, `os.release()`
e a versão do `package.json` no corpo de **toda** resposta 2xx. Medido em
19/08/2026, nos dois modos: das **83** respostas 2xx, exatamente **uma** expõe
infraestrutura — `GET /api/estado`, com versão, plataforma e arquitetura.

**Decisão.** `GET /api/estado` **pode** expor isso, e é a única que pode. É a
rota de diagnóstico, e `ambiente.node` / `ambiente.plataforma` são o
diagnóstico. `EXPOEM_INFRAESTRUTURA` é escrita à mão como POLÍTICA, e o portão
afirma igualdade exata contra ela — derivá-la do código faria o portão
concordar com qualquer regressão futura (armadilha 1).

⚠️ **A exposição é real e agora está nomeada em vez de acidental.** Em modo
hospedado, um assinante aprende a versão do Node e o sistema operacional do
host. É pequena, é de uma rota autenticada, e é o preço de ter diagnóstico.
**O que reabriria:** um relato de vulnerabilidade específica de versão do Node
que torne a versão exata um alvo — aí `ambiente` passa a depender de papel, e
o papel não existe hoje (ver ADR-0056 §2).

⚠️ **`os.tmpdir()` ficou DELIBERADAMENTE fora dos marcadores**, e esta é a parte
que mais importa deste arquivo. Medido: incluí-lo acende exatamente
`/api/estado`, `/api/assistente` e `/api/importar/arquivos` em modo LOCAL — que
são, uma a uma, as três rotas que `tests/vazamento-caminho.test.mjs` **já crava**
como as que devolvem a raiz. Sob o diretório temporário da medição, "contém
`os.tmpdir()`" é uma forma mais fraca de "contém a raiz", e afirmá-la num
arquivo novo seria a armadilha 33 — a mesma que custou um portão na L.0.

⚠️ **`PLATAFORMA` não tem nada a ver com isto.** O prompt da Fase L §5.1 dizia
que "`PLATAFORMA` tem 1 rota justamente porque uma delas pode expor plataforma
de propósito". Medido: `PLATAFORMA` é o conjunto de **rotas servidas pela
plataforma e não por um assinante** (hoje só `POST /api/stripe/webhook`), e não
tem relação nenhuma com `process.platform`. Duas palavras iguais, sentidos
diferentes — armadilha 44 numa afirmação do próprio documento da fase.

### 2. As exclusões da varredura de mutação eram HIPÓTESE, e sete caíram

A lista de motivos pelos quais 16 rotas ficavam fora foi escrita na Fase I,
herdada pela J e pela K, e **nunca testada**. É a armadilha 45 na forma mais
cara: uma lista de exclusões com motivo por categoria lida como completa.

Testados um a um, **sete motivos não sobreviveram**:

- **as 3 de `entrada/`.** O motivo dizia que `confirmar/:id` e `descartar/:id`
  precisam de "uma ENTRADA PENDENTE que `POST /api/entrada/texto` só cria quando
  o texto não casa com nada". Medido: `entrada.receber` deixa a mensagem em
  `'pendente'` **sempre**, exceto sob `lancarDireto`, que é opt-in e vem
  desligado. Qualquer texto serve. E `DELETE /api/entrada/aprendido/:termo`,
  dado por dependente de "um fluxo de aprendizado que a varredura não fabrica",
  só precisava de um `categoria_id` no confirmar: é ele que dispara `aprender()`;
- **as 4 de `importar/`.** O motivo era "exigir bytes de arquivo reais". A regra
  6 proíbe dado financeiro **real**, não fixture — e um CSV sintético de três
  linhas é o que `tests/importadores.test.mjs` já usa. Escrito no `dirImportar`
  do servidor sob medição, cobre `inspecionar`, `previa` e `confirmar`; e o
  `lote_id` que `confirmar` devolve destrava `DELETE /api/importar/lotes/:id`,
  que estava fora **só por depender de outra rota que estava fora**.

Medido em 19/08/2026:

| | antes | depois |
|---|---|---|
| hospedado | 34 de 50 | **41 de 50** |
| — `POST`/`PUT` | 26 de 40 | **31 de 40** |
| — `DELETE` | 8 de 10 | **10 de 10 (todas)** |
| local | 33 de 50 | **40 de 50** |

Zero vazamento novo, zero fantasma.

**Decisão.** O portão passa a cravar `coberturaMutacoes().fora`
**nominalmente**, nos dois modos. Uma contagem não diz QUAIS: trocar uma rota
coberta por outra manteria o número e mudaria o conjunto, e nenhum caso
acusaria. A contagem exata da Fase K pega desaparecimento; a lista nominal pega
substituição.

#### As 9 que restam, examinadas à mão

O que faltava não era cobri-las — é que ninguém tinha **olhado o corpo de
sucesso** de nenhuma delas. "A varredura não a visitou" e "ela não vaza" vinham
sendo lidas como a mesma coisa desde a Fase I. Examinadas uma a uma nesta fase:

| rota | corpo de sucesso | vaza? |
|---|---|---|
| `POST /api/auth/login` | `{ usuario, access, expira_em }` | não |
| `POST /api/auth/refresh` | `{ usuario, access, expira_em }` | não |
| `POST /api/auth/registrar` | `{ usuario, access, expira_em }` | não |
| `POST /api/auth/logout` | `{ encerradas }` | não |
| `POST /api/auth/senha` | `{ ok, sessoes_revogadas }` | não |
| `POST /api/auth/revogar` | `{ revogadas }` | não |
| `POST /api/assinaturas/provisionar` | `{ criadas: [transações] }` | não |
| `POST /api/cobranca/portal` | `{ url }` — URL do Stripe | não |
| `POST /api/stripe/webhook` | `{ recebido: true }` | não |

Conferido no mesmo exame: `__cookie` e `__status` são **destruturados para fora
do corpo** antes de serializar (`rotas.mjs`, o `const { __cookie, __status,
...dados }`), então nem o token de refresh nem a diretiva de status chegam ao
JSON. As seis de `auth/` devolvem um `access` token — é a credencial sendo
emitida, é o propósito da rota, e não é vazamento.

**Decisão.** As 9 ficam fora por três motivos, e agora medidos, não supostos:
6 invalidam a sessão que a própria varredura usa (armadilha 18), 2 exigem a
conta Stripe **live** (regra 2.6), 1 exige assinatura vencida cuja fabricação
exigiria escrever no banco por fora da API (armadilha 19).

⚠️ **Uma delas é alcançável e não foi automatizada:** `POST /api/auth/registrar`
é chamada de verdade no *bootstrap* da varredura hospedada, e o corpo dela é
lido ali para extrair o `access`. Bastaria rotulá-la para virar a 42ª. Não foi
feito nesta fase porque a chamada mora fora de `varrerMutacoes`, e enfiá-la lá
mudaria o significado de "o que a varredura de mutação cobre". Fica nomeado
aqui, medido, e não num backlog sem dono.

### 3. O corpo de ERRO: o denominador não era 75

**O prompt da Fase L §4.A dizia "74 das 75 chamadas nunca tiveram o lado 'e se o
disco falhar aqui' medido"**, o que sugere 75 rotas capazes de erro de `fs`.
Medido com `infra/medir-alcance-fs.mjs`: **16 das 91** alcançam `fs`. As outras
75 não têm "e se o disco falhar aqui" — elas não tocam o disco. Varrê-las com o
disco quebrado mediria o nada e devolveria cobertura inflada de graça. É a
armadilha 44 outra vez, e outra vez numa contagem do próprio documento da fase.

O denominador honesto é **16**, e a Fase F cobria **1**.

`infra/medir-erro-resposta.mjs` produz o erro pelo mecanismo que a Fase F já
provou neste SO — os três diretórios do volume viram **arquivos**, e o
`mkdirSync` de `garantirDiretorio` esbarra neles e lança um erro de `fs` real,
com o caminho absoluto dentro da mensagem. Não há `fs` monkeypatchado.

⛔ **O arquivo do BANCO fica intacto de propósito.** Quebrá-lo derrubaria a
abertura do banco na resolução de tenant, e todas as 16 responderiam o mesmo 500
de "não abriu o banco": a medição diria "nenhuma vaza" sem nunca ter chegado a
rota nenhuma (armadilha 4 — handler correto não é handler alcançado).

Medido em 19/08/2026, nos dois modos: **15 chamadas** (`DELETE /api/assinante` é
irreversível e não entra numa varredura que roda 15 vezes), **10 respostas de
erro**, e **zero** corpos carregando caminho, código de `fs` ou estrutura do
volume. A expectativa era zero — `corpoDoErro` existe para isso — e deu zero.

**Isso não torna o portão acessório.** Era exatamente a "expectativa razoável"
do lado do sucesso que a Fase G descobriu estar errada, e a diferença entre
"medimos e deu zero" e "presumimos que é zero" é a razão de existir da fase
inteira. A sabotagem confirma o valor: trocando o corpo genérico de
`corpoDoErro` por `e.message`, o portão novo acusa **`GET /api/estado`** e
**`POST /api/backup`** — duas rotas que o caso único da Fase F nunca tocava.

⚠️ **Só o corpo de ERRO é examinado, e a restrição foi medida antes de ser
escrita.** Varrer também os 2xx acendia dois falsos positivos, e os dois eram a
propriedade do lado do SUCESSO, que já tem portão dono:

- `GET /api/retencao/exportar` casava `"backups"` dentro do **texto** de uma
  configuração — *"Quantos backups recentes a rotação preserva"*. É rótulo para
  humano, não estrutura de volume;
- `GET /api/assistente` devolvia `dirAnexos` num 200 em modo LOCAL — uma das
  três rotas de `MOSTRAM_O_DISCO_EM_LOCAL`, decidida no ADR-0049 §1.

Reafirmá-las aqui seria a armadilha 33. Este arquivo mede o corpo de erro; o
corpo de sucesso é de outro portão.

As **5** rotas que a quebra de disco não alcança ficam cravadas nominalmente por
modo: `importar/lotes` e `importar/perfis` leem do banco, `assistente` tolera o
diretório ausente, e as duas diferenças entre os modos (`auth/revogar` e
`retencao/exportar`) são de **autorização**, não de disco.

### 4. `medir-alcance-fs.mjs` deixa de ser um script que só imprime

Passou a exportar `alcanceFs()`, e a lista das 16 é **importada** pela varredura
de erro. Copiá-la seria uma segunda lista escrita à mão para o mesmo conjunto: a
rota nova que passasse a tocar `fs` entraria lá e não aqui, e a segunda
envelheceria calada (armadilha 24). A saída do CLI não mudou.

**Consequência.** As três classes que faltavam têm portão exato e nominal. O que
sobra da §4.A do prompt está no ADR-0056 (os não-objetivos) e em
`docs/estado-final.md` (o que depende de ambiente ou de dado real).

## ADR-0056 — três não-objetivos que estavam virando decisão por omissão: réplicas, papéis, e o alarme do cron

**Contexto.** Três itens vinham sendo carregados de fase em fase como se fossem
backlog: múltiplas réplicas, papéis dentro de um assinante, e um alarme para "o
cron nunca foi configurado". Nenhum deles é backlog. Cada um é uma **escolha de
desenho** que o produto já tomou na prática, e que ninguém tinha escrito.

Um item que fica anos numa lista sem dono é uma decisão tomada por omissão — com
a desvantagem de que ninguém sabe que ela foi tomada, e de que a primeira pessoa
a esbarrar nela vai achar que é um bug. Este ADR transforma os três em desenho:
o que foi decidido, **o que quebra se for violado**, e **a condição que reabre**.

### 1. Um processo por volume é INVARIANTE do produto, não limitação temporária

**Decisão.** O yFinnance roda **um processo por volume de dados**. Múltiplas
réplicas servindo o mesmo volume são um **não-objetivo**.

O desenho inteiro pressupõe isso, e não em um lugar só:

- **`node:sqlite` com o arquivo num volume.** Dois processos escrevendo o mesmo
  arquivo por um sistema de arquivos de rede é a receita clássica de corrupção;
  não é o modo em que SQLite é seguro, e nada no app tenta torná-lo seguro;
- **o cache de bancos abertos do resolvedor** (`abertos`, em
  `src/http/tenants.mjs`) é **por processo**. Duas réplicas teriam dois caches
  divergentes do mesmo arquivo;
- **`fecharTenant`**, que a exclusão a pedido do titular usa para soltar o banco
  antes do `rmSync`, só fecha o handle **desta** réplica. A outra seguraria o
  arquivo, e no Windows o `rmSync` falharia; no Linux o arquivo sumiria com o
  handle aberto e a outra réplica passaria a escrever num inode órfão;
- **`tests/deploy.test.mjs`** já registra o risco no *entrypoint*, e era o único
  lugar onde isto estava escrito.

**O que quebra se for violado:** corrupção do banco de um assinante pagante, e
do tipo que não aparece na hora. A migração da frota rodando em duas réplicas ao
mesmo tempo é o caso pior — duas transações de schema no mesmo arquivo.

**A condição que reabre:** trocar `node:sqlite` por um servidor de banco de
verdade. Enquanto o estado for um arquivo num volume, escalar é **vertical**, e
o limite é o de descritores por processo — que é justamente o que a §4.C do
prompt da Fase L não conseguiu medir por falta de ambiente Linux.

⚠️ Isto **não** proíbe mais de um processo na mesma máquina servindo volumes
**diferentes**. O invariante é volume, não host.

### 2. Papéis e escopos dentro de um assinante são não-objetivo

**Decisão.** Um assinante tem **um usuário**. Papéis (dono, contador,
somente-leitura) e escopos por permissão são **não-objetivo**.

Já estava assim, e já estava justificado em `ADR-0043 §4`: `registrar_` aceita
uma conta só, e é ela que vira o dono. O que faltava era dizer que isso é
desenho e não etapa.

A razão é o que o produto é: um **controle financeiro pessoal**, vendido a uma
pessoa. Papel só faz sentido quando há mais de uma pessoa olhando o mesmo
dinheiro, e o dia em que houver, o que muda não é uma tabela de permissões — é o
produto.

**O que quebra se for violado às pressas:** um `papel` na tabela de usuários,
sem que **cada uma das 91 rotas** decida o que aquele papel pode fazer, é pior
do que não ter papel nenhum. Rota nova nasceria sem verificação e o app teria a
aparência de controle de acesso sem o controle — que é o pior desfecho possível,
a mesma forma de defeito que a Fase F achou na classificação de erro.

**A condição que reabre:** um cliente que precise dar acesso ao **contador**.
Aí o desenho certo provavelmente não é papel dentro do assinante, e sim um
segundo assinante com visão somente-leitura sobre o primeiro — o que preserva o
isolamento físico por instância (ADR-0041), que é a propriedade mais valiosa
deste app e que uma tabela de permissões dentro do banco destruiria.

### 3. O alarme de "o cron nunca foi configurado": não-objetivo, com um relato

**Contexto.** A retenção de 90 dias (ADR-0046) depende de um cron **do host**
chamar `npm run retencao:varrer -- --aplicar`. `ADR-0047 §1` já registrava que
**nada avisa** se esse cron nunca foi criado. O risco é concreto e é jurídico:
dado de ex-cliente ficaria além dos 90 dias prometidos, em silêncio.

**Decisão.** Um **alarme** é não-objetivo. Um **relato** entra.

A regra "não implemente agendador dentro do processo" não é conveniência: um
agendador interno reintroduz, por outra porta, exatamente o acoplamento que
`ADR-0047` removeu, e num app de um processo por volume ele multiplicaria por
assinante. Um alarme de verdade — que dispara sozinho, avisa alguém, tem
silenciamento e tem estado — **é** um agendador com outro nome, e ainda por cima
um que precisa de um canal de notificação que este app deliberadamente não tem
para o operador.

O que existe de barato e honesto é o outro lado: **o app não precisa avisar; ele
precisa saber responder quando perguntado.** A varredura de retenção já deixa
rastro, e quem opera já tem um comando que lista assinantes. Fazer esse comando
dizer **há quanto tempo a última varredura de retenção rodou** transforma "não
sei se o cron existe" em "o número está na tela", sem timer nenhum, sem estado
novo e sem canal novo. É o operador que decide olhar — e é ele quem já tem de
olhar, porque é ele quem criou o cron.

⚠️ **O relato não foi implementado nesta fase**, e isto está nomeado de propósito
em vez de virar um item de backlog sem dono: ele muda a saída de uma ferramenta
de operação, e a Fase L fechou com o orçamento nas três varreduras. A decisão
que este ADR trava é a de **cima** — alarme não, agendador nunca — e ela é a que
não pode ser tomada por omissão. Ver `docs/promocao-live.md`, onde "conferir que
o cron de retenção existe" é item **humano** do checklist, que é o controle que
de fato vale hoje.

**O que quebra se for violado:** um agendador dentro do processo faria a
retenção rodar em toda réplica e em todo assinante, e `varrerRetencao(...,
{ aplicar: true })` apaga **N** assinantes numa chamada. É a operação mais
destrutiva deste app rodando sozinha, sem ninguém ter digitado nada.

**A condição que reabre:** um orquestrador que ofereça job agendado como
recurso da plataforma (um `CronJob` do Kubernetes, um scheduler do provedor).
Aí o agendamento sai do processo e continua fora dele, que é o ponto — o que
está proibido é o `setInterval`, não o cron.

**Consequência.** Os três saem da lista de pendências e entram no desenho.
Depois deste ADR, quem quiser qualquer um dos três está **mudando uma decisão**,
com a condição de reabertura escrita, e não completando um item esquecido.

---

## ADR-0057 — o painel de administração: uma segunda identidade, e por que ela não podia ser uma coluna

**Contexto.** A plataforma tinha assinantes e nenhuma forma de operá-los. Trocar
o plano de um cliente, estender uma licença, suspender quem abusou ou apagar
quem cancelou eram, todos, `sqlite3` no volume — sem confirmação, sem registro de
quem fez, e com a mesma chance de acertar a linha errada que qualquer `UPDATE`
digitado à mão às onze da noite.

A alternativa mais barata era óbvia e é a que este ADR recusa.

### 1. Admin é uma TABELA PRÓPRIA, num banco próprio — não uma coluna em `usuarios`

**Decisão.** `admins`, `admin_sessoes` e `admin_auditoria` vivem no REGISTRO
(`assinantes.db`, migration `003-admin.sql`). Não há coluna, chave ou referência
ligando um operador a um usuário de assinante.

A alternativa recusada era `papel = 'admin'` na tabela `usuarios`, que já tem uma
coluna `papel`. Ela custaria zero migration e abriria a família inteira: na
arquitetura A do ADR-0041, **cada cliente é dono do arquivo de banco que
guardaria o próprio papel**. Qualquer caminho de escrita que um dia deixasse o
titular influenciar aquela coluna — uma importação mal validada, a restauração de
um backup que ele forneceu, um `UPDATE` com `WHERE` frouxo — promoveria um
cliente a operador de TODOS os clientes.

**O que quebra se for violado:** escalonamento de privilégio a partir de um
arquivo que o próprio adversário controla. É o pior caminho de ataque que este
produto poderia ter, e ele deixa de existir por construção quando as tabelas são
separadas.

### 2. A sessão de admin tem ESTADO — ao contrário do access token do titular

**Decisão.** 256 bits aleatórios, guardados como SHA-256, 8 horas, conferidos
contra o banco em toda requisição. O `logout` apaga a linha e o efeito é imediato.

Isso é o oposto deliberado de `emitirAccess`: o JWT do titular é sem estado
porque é conferido em toda requisição de todo cliente, e tocar o banco ali
custaria caro. Para uma credencial que abre a base inteira, "não dá para cancelar
antes de expirar" é a propriedade errada — a pergunta que importa é o que
acontece nos quinze minutos entre descobrir o vazamento e o token morrer.

O custo é uma consulta por requisição de admin. São dezenas por dia, não milhões.

⚠️ E ela **não vai em cookie**: cookie viaja sozinho, e viajar sozinho é o que
torna CSRF possível. O painel guarda o token em memória e o manda no
`Authorization`. O preço é entrar de novo ao recarregar a página, e para um
console de operador isso é preço.

### 3. O prefixo `/api/admin/` TROCA a credencial; não afrouxa nada

**Decisão.** `ehRotaDeAdmin` é um PREFIXO, e não uma lista como `SEM_TOKEN`,
`PLATAFORMA` e `SEM_ORIGEM`.

A diferença é a mais perigosa de `rotas.mjs`, e por isso está escrita lá: aqueles
conjuntos são listas porque cada membro é uma **exceção** que alguém teve de
justificar, e uma rota nova que entrasse por engano ficaria pública. Aqui é o
contrário — o prefixo impõe a barreira **mais forte**, e uma rota nova sob ele
nasce protegida. Herdar a barreira mais forte em silêncio é seguro; herdar a
dispensa não seria, e é exatamente o defeito que `tests/auth-http.test.mjs`
cravou para `/api/auth/`.

Nenhuma rota de admin entrou em nenhum dos cinco conjuntos existentes, e
`tests/admin.test.mjs` afirma o recíproco. As pertinências exatas de
`SEM_TOKEN`, `SEM_ASSINATURA`, `RETENCAO`, `PLATAFORMA` e `SEM_ORIGEM`
continuam **inalteradas** — o painel foi construído para não precisar tocá-las.

### 4. Suspensão e licença são COLUNAS PRÓPRIAS, e o webhook não as toca

**Decisão.** `suspenso_em`, `suspensao_motivo`, `licenca_inicio` e `licenca_fim`
são escritas só pelo painel. `estado`, `graca_ate` e `retencao_ate` continuam
sendo escritas só pelo webhook.

A tentação era acrescentar `'suspensa'` ao `CHECK` de `estado`. Duas coisas o
impedem, e a segunda é a que vale: `definirEstado` recalcula estado, graça e
retenção a cada evento do Stripe, então uma suspensão que morasse ali seria
**desfeita pelo próximo `customer.subscription.updated`** — em silêncio, por um
evento que ninguém dispara à mão. A primeira é operacional: mudar um `CHECK` em
tabela `STRICT` já povoada exige recriá-la, copiando linhas de clientes pagantes
entre duas tabelas dentro de uma migration.

**O que quebra se for violado:** um cliente suspenso volta a ter acesso sozinho,
horas depois, quando o Stripe reenviar qualquer evento da assinatura dele.

### 5. Trocar o plano precisava ter CONSUMIDOR, senão seria um rótulo

**Decisão.** `LIMITES_POR_ROTA`, em `rotas.mjs`, aplica o limite de contas do
plano na criação de conta do cliente, com **402** e o número no corpo.

Sem isso, a Fase teria repetido a armadilha 4 em estado puro: `temAcesso` viveu a
Fase B inteira com teste verde e zero consumidores, e "trocar de plano" sem
aplicação seria a mesma coisa — o painel mostraria `Essencial`, a fatura cobraria
`Essencial`, e o app entregaria `Ilimitado`. O caso `LIMITE: o downgrade barra a
criação de conta na requisição SEGUINTE` é o consumidor, medido pela porta do
titular e não pela do painel.

⚠️ **E o limite de `transacoes` é publicado e NÃO é aplicado.** Aplicá-lo poria um
`count(*)` no caminho de uma importação de milhares de linhas. A diferença tem
portão próprio (`LIMITE: o inventário do que é REALMENTE aplicado`), para que o
dia em que o segundo entrar seja um dia em que alguém decidiu — e não um dia em
que alguém achou que já estava aplicado.

### 6. O que este ADR declara FORA de escopo

- **o Stripe não é tocado por nenhuma rota do painel.** Nenhuma chamada de rede
  sai dali. Trocar o plano aqui e não trocar o preço lá é uma divergência real, e
  ela é dita em três lugares — no corpo da resposta (`stripe_nao_alterado`), na
  tela, e em `docs/admin.md` — em vez de descoberta na primeira fatura errada.
  Ligar a integração exige decidir prorrateio, ciclo e nota fiscal;
- **criar assinante pelo painel.** Quem cria é o webhook, e continua sendo: uma
  segunda porta daria duas versões de "como um assinante nasce", e elas
  divergiriam na primeira mudança de fluxo de cobrança;
- **níveis de permissão entre operadores.** Todo admin pode tudo. É o mesmo
  não-objetivo dos papéis dentro de um assinante (ADR-0056 §2), pelo mesmo
  motivo: o número de operadores é um, e um sistema de papéis para um usuário é
  complexidade que se paga sempre e serve nunca;
- **teste de interface.** Nenhuma suíte deste projeto abre navegador, e esta não
  inventou uma. O que está coberto é a API inteira, incluindo a negação.

**A condição que reabre:** o segundo operador. No dia em que houver dois, a troca
de senha pelo painel e a distinção entre leitura e escrita deixam de ser
complexidade especulativa e passam a ser requisito.

---

## ADR-0058 — o modo do produto que não subia, o valor que tijolava a conta, o campo sem teto, e o `??` que virava digitação em incidente

**Data:** 19/08/2026 · **Estado:** aceito · **Origem:** `docs/qa-relatorio-estresse.md`,
achados 1 a 4 (teste de estresse do modo hospedado, 19/08/2026).

Quatro correções que não têm tema em comum — deploy, precisão monetária,
armazenamento, contrato HTTP —, mas têm **classe** em comum, e a classe é a que
este repositório já registrou várias vezes: *a montagem certa, e ninguém a
alcançando pelo caminho de produção* (a armadilha 4). Em três dos quatro casos a
peça certa já existia e estava a uma linha de ser usada.

### 1. `/api/saude` entra em `PLATAFORMA`, e o entrypoint passa a ter teste

**O defeito.** Com `YF_DOMINIO_ASSINANTES` declarada — o modo do produto SaaS —
`npm run iniciar:hospedado` **nunca subia**. `verificarSaude()` (`app.mjs`) bate
no próprio processo com `Host: 127.0.0.1:<porta>`, que é o domínio RAIZ;
`/api/saude` não estava em `PLATAFORMA`, então a requisição caía na resolução de
tenant, não achava assinante nenhum e levava **400**. O entrypoint gastava as 40
tentativas e saía com `exit 6`. O healthcheck do orquestrador (Fly/Railway/
Render), que também chega pelo IP do container, falharia pelo mesmo motivo.

**A correção, e por que ela é correta e não conveniente.** `PLATAFORMA` significa
uma coisa só em `rotas.mjs`: *esta rota não pergunta de quem é o banco*.
`/api/saude` satisfaz isso **por construção** — o manipulador em `api.mjs` é
`() => ({ ok: true })`, uma constante literal, sem `db`, sem `ctx`, sem registro.
Não há dado de assinante a expor porque não há leitura nenhuma. E ela é a rota do
ORQUESTRADOR, não a de um cliente: quem a chama é a plataforma, pelo IP, antes de
qualquer subdomínio existir. Servi-la de dentro de um assinante é que seria o
acidente.

A alternativa — fazer `verificarSaude` forjar um `Host` de tenant — foi recusada:
um processo não tem subdomínio de assinante para inventar para si, o orquestrador
também não tem, e o healthcheck externo continuaria quebrado. Consertaria a
subida e deixaria o produto de pé com o healthcheck de produção vermelho.

**A outra metade da correção, e a mais valiosa.** O defeito atravessou uma suíte
de **745 casos verdes**, e não por descuido: todos montam o servidor por
`criarServidor()` e injetam o contexto à mão. **Nunca existiu um caso que
rodasse `servidor-hospedado.mjs`.** `tests/deploy.test.mjs` chega perto e para na
porta — ele lê o `Dockerfile` como TEXTO, e texto de Dockerfile não sobe processo.
Quer dizer: o app era medido, e o PRODUTO não.

`tests/entrypoint-hospedado.test.mjs` fecha a classe inteira, não esta instância:
ele sobe o entrypoint como **processo filho** (`node:child_process`), com o
ambiente que uma plataforma injeta, nas duas configurações que existem, e afirma
que o processo fica **de pé** e responde ao healthcheck em vez de sair com código
!= 0. Com `/api/saude` fora de `PLATAFORMA` ele reprova com `exit 6`, medido.

⚠️ E ele traz o portão que impede a si mesmo de virar cerimônia: `verificarSaude`
e o `process.exit(6)` **não podem sair** do entrypoint. Sem isso, alguém
"consertaria" o bug removendo o healthcheck, e a suíte aplaudiria.

**Portões atualizados, e os dois ficaram mais fortes:**

- `tests/webhook.test.mjs` afirmava `PLATAFORMA` com UM caminho. Agora afirma
  DOIS, com o denominador cravado — **e mede a razão de cada um estar lá**: o
  manipulador de `/api/saude` tem de continuar com **aridade zero** e sem citar
  `db`, `ctx`, `registro`, `resolvedor`, `assinante` nem `tenant`. Um corpo novo
  nessa rota reprova antes de chegar a produção. Mede também que ela **não**
  herdou as outras três exceções do webhook;
- `tests/status-erro.test.mjs` usava `/api/saude` como sonda, e a escolha era
  acidental. Quando ela virou rota de plataforma, três casos passaram a responder
  200 e reprovaram — o portão funcionando. A sonda passou a ser
  `/api/auth/estado`, e há agora um caso que **afirma que a sonda atravessa a
  resolução de tenant**. Sem ele, pôr a sonda em `PLATAFORMA` um dia deixaria os
  quatro casos de porta verdes sem medir nada.

### 2. Teto de magnitude por lançamento: 10^9 centavos

**O defeito.** `ehCentavosValidos` era `Number.isSafeInteger`, e essa é a pergunta
errada: ela mede se UM valor cabe no inteiro seguro, e o que quebra é a **soma**.
Três lançamentos de `Number.MAX_SAFE_INTEGER` entravam com **201**, e a partir daí
todo `SUM()` de `v_saldos`, de `transacoes.totais`, do fluxo e dos relatórios
passava de 2^53 — `node:sqlite` **lança** na leitura. Resultado: 500 permanente
em `/api/contas`, `/api/transacoes`, `/api/transacoes/totais`, `/api/fluxo` e
`/api/relatorios/*`, **inclusive a tela de onde o titular removeria as linhas**.
Conta tijolada por um valor que o próprio app disse que era válido.

**O número, e por que este número.** `TETO_CENTAVOS = 1_000_000_000` (R$ 10
milhões por lançamento). Ele atende as duas pressões opostas:

| | Pressão | Medida |
|---|---|---|
| folga | o maior lançamento de pessoa física é a compra de um imóvel | R$ 10 milhões cobre com duas ordens de grandeza de sobra |
| aperto | a soma de qualquer volume plausível não pode chegar perto de 2^53 | 2^53 / 10^9 = **9.007.199** lançamentos no teto absoluto; o piso do DoD são 50.000 — margem de **180×** |

Os 10^15 centavos que o relatório de QA sugeriu **não servem**: com eles bastam
**nove** lançamentos para estourar 2^53, o que reabre o mesmo defeito com mais
passos. A aritmética não fica em prosa — `tests/teto-monetario.test.mjs` a
**calcula** e exige margem de 100× sobre o piso do DoD.

**Onde o teto mora.** Em `ehCentavosValidos`, que é o ponto de entrada único de
valor monetário do domínio: `transacoes`, `contas`, `faturas`, `parcelamentos`,
`orcamentos`, `assinaturas` e `reconciliacao` todos passam por ali. É por isso que
um chamador novo nasce com o teto, e é por isso que o teto não foi escrito dentro
de `transacoes.validar` — ali ele deixaria `saldo_inicial_centavos` como a mesma
porta aberta.

**A leitura NÃO passa a degradar, e isto é decisão declarada.** Ler os `SUM()`
como `BigInt` ou como `TEXT` nas views trocaria o tipo de **todo total do app** —
e a regra 1 (`money.mjs`, ADR-0004) diz que dinheiro é inteiro de centavos, não
`BigInt` seletivo. Seria uma mudança larga para um estado que já não pode nascer.
O que a correção entrega para uma base **já contaminada** é o caminho de volta:
`/api/integridade` deixa de responder `ok: true` e passa a **nomear as linhas**
(verificação `valor_acima_do_teto`), e `DELETE /api/transacoes/:id` não passa por
`SUM` nenhum. Diagnóstico e conserto, sem tocar no tipo dos totais.

⚠️ A verificação mede **linha** e não **soma**, de propósito: a soma é exatamente
o que não se pode ler sem estourar, e perguntar por ela mataria a verificação do
mesmo erro que ela existe para diagnosticar.

⚠️ E o teto não é eterno: ele vale enquanto o produto for finanças **pessoais**.
Contabilidade de empresa reabre a decisão — e aí a resposta é ler os totais como
`BigInt`, não subir o teto.

### 3. Teto de tamanho em todo campo de texto livre

**O defeito.** `descricao` não tinha teto, e o limite de CORPO é de 32 MB
(dimensionado para um OFX de anos inteiros). Duas requisições **autenticadas** com
descrição de 31 MB levaram o banco de um assinante a 260 MB e o `-wal` a 132 MB —
e o backup automático copia o arquivo inteiro, toda vez. Não é confidencialidade:
é o **custo da frota**, que um cliente pagante infla à vontade sem fazer nada de
errado do ponto de vista do app.

**A correção segue o padrão que já existia**, em vez de inventar um: `contas.nome`
está limitado a 80 desde a Fase 1. O que faltava era ele estar em UM campo de UM
módulo. Agora há `LIMITES_DE_TEXTO` em `dominio/contas.mjs` — ao lado de
`ErroDeDominio`, que todo módulo de domínio já importa de lá — com **nove**
campos e uma função `limitarTexto` que recusa com **400** e diz o número.

| Faixa | Campos | Razão |
|---|---|---|
| 80 | `nome`, `instituicao` | identificador que uma pessoa digita e depois lê numa lista — é o teto que já existia, e ele **não** foi "harmonizado" de carona |
| 500 | `descricao`, `descricao_original` | uma ordem de grandeza acima do memo mais longo que OFX e CSV produzem, e **62 mil vezes** menor que os 31 MB que passavam |
| 120 | `contraparte` | nome de estabelecimento |
| 2000 | `observacao` | o único campo que existe para o titular escrever prosa |
| 40 | `tag`, `cor`, `icone` | rótulos curtos por natureza |

Aplicado em `transacoes`, `contas`, `categorias`, `parcelamentos`, `assinaturas`,
`orcamentos`, `reconciliacao` e nos perfis de `importacao` — todas as portas de
escrita de texto livre que a varredura achou.

⚠️ **Um campo sem teto declarado é 500, não 400.** Chamar `limitarTexto` com um
campo que não está no mapa é defeito de programação; devolvê-lo como 400 diria ao
titular que o pedido dele estava errado.

⚠️ **Isto não substitui a cota por assinante.** O teto por campo fecha o vetor
barato — um campo gigante. O caro — milhões de lançamentos legítimos — continua
sendo trabalho de `PLANOS`, e continua não feito.

`tests/limites-texto.test.mjs` mede o ataque de 31 MB, o recíproco (o texto do
tamanho exato do teto entra; o memo real de um extrato passa longe do teto) e a
**cobertura com denominador afirmado**: os nove campos, nomeados, e nenhum teto
acima de 8 KB.

### 4. O `catch` final classifica por DESTINATÁRIO, e não por `??`

**O defeito.** O `.catch` do fim de `rotas.mjs` — o que serve as 91 rotas — usava
`e.status ?? 500`. O `??` é o defeito: ele lê *"o erro não declarou status"* como
*"o servidor quebrou"*. Cinco classes do **cliente** não declaram status —
`ErroDeData`, `ErroDeCsv`, `ErroDeOfx`, `ErroDePdf`, `ErroMonetario` —, então data
em `DD/MM/AAAA`, 29/02 em ano não bissexto, mês 13 e CSV vazio respondiam **HTTP
500** com a mensagem certa dentro. Erro de digitação carimbado como falha de
servidor: polui o painel por onde se descobre incidente de verdade, e faz a
interface tratar o conserto como indisponibilidade.

**A peça certa já existia.** `statusDoErro(e, padrao)` foi escrita no ADR-0049 §2
para exatamente isto, e tinha **um** consumidor: a resolução de tenant. Armadilha
4 outra vez, e desta vez sobre a linha que decide o status de 91 rotas.

**Por que a classificação é explícita, e o que isso impede.** O padrão 400 só
alcança quem está em `ERROS_DO_CLIENTE` — conjunto com portão de pertinência
exata contra as classes declaradas em `src/` (`tests/vazamento-erro.test.mjs`).
Uma classe de erro **nova** não cai em 400 por omissão: ela reprova a suíte até
alguém dizer de quem ela é. Erro do operador, erro sem nome e erro nulo continuam
500. Era esse o risco de a correção óbvia ("troque para 400") criar o defeito
simétrico — falha de infraestrutura sumindo do painel pelo lado que importa mais.

E o **nível do log acompanha o status**, como já acontecia no `catch` da resolução
de tenant: um 400 saindo como `erro` esconderia os 500 no meio do ruído de
digitação.

**Portão atualizado, e ele ficou mais forte.** O caso `erro do CLIENTE sem status`
de `vazamento-erro.test.mjs` afirmava **500** — e o 500 era o defeito, não a
decisão. A metade que aquele arquivo existe para medir (a mensagem chega ao
titular) sempre esteve certa. O caso passou a afirmar 400 **e ganhou o par que
faltava**: um caso de denominador afirmado que passa as **onze** classes do
cliente e as **cinco** do operador por `statusDoErro`, mais a classe desconhecida,
o `Error` cru e o `null`. Medir só o 400 permitiria trocar `statusDoErro` por
"tudo 400" e ficar verde; os dois juntos, não.

`tests/erro-do-cliente-http.test.mjs` mede o que sai pela **socket**, por rota
real, para `ErroDeData` (três formas), `ErroDeCsv`, `ErroDeOfx` e `ErroDePdf`, com
o recíproco do erro de infraestrutura (continua ≥500 e continua genérico) e o
caminho feliz (continua 201).

### 5. O que esta correção NÃO fez, nomeado

- **`ErroMonetario` não tem caso de HTTP**, e é declaração, não esquecimento. Ela
  está em `ERROS_DO_CLIENTE` e a correção a alcança, mas hoje **não existe rota
  por onde ela escape**: medido, os dois chamadores de `paraCentavos` fora de
  `money.mjs` capturam a exceção linha a linha (`csv.mjs` manda para
  `meta.rejeitadas`, `pdf-fatura.mjs` pula a linha), e `transacoes` valida por
  `ehCentavosValidos`, que devolve `ErroDeDominio`. Fabricar uma rota para
  exercitá-la mediria a fixture, não o produto (armadilha 19). A classificação
  dela é medida onde é verdadeira: no caso de denominador afirmado;
- **a leitura de `SUM` continua estourando** numa base já contaminada, com a
  razão e o caminho de volta escritos no §2 acima;
- **os achados 5 a 10 do relatório de QA** — parcelamento de valor menor que o
  número de parcelas, overflow horizontal da tela de Lançamentos no mobile, faixa
  plausível de datas, 413 antes do `req.destroy()`, byte NUL em texto, e o
  comentário de `subdominioDe` sobre caixa — **não foram tocados**. Estão no
  relatório, não neste ADR, e não foram medidos aqui. **Tratados depois, no
  ADR-0059** — esta linha ficou como estava, e o ponteiro é o acréscimo;
- **cota por assinante** (nº de lançamentos, bytes no volume) continua não
  existindo. O teto por campo do §3 não é substituto dela, e dizer que é seria a
  correção que parece pronta e conserta metade.

**O que reabriria estas decisões:** contabilidade de empresa (§2, e a resposta
seria `BigInt`, não teto maior); um segundo consumidor de `/api/saude` que precise
ler algo (§1, e aí ela sai de `PLATAFORMA` e o healthcheck precisa de outra
resposta); e o dia em que o custo do volume for dominado por lançamentos legítimos
em vez de por campos gigantes (§3, e aí a resposta é cota, não teto).

---

## ADR-0059 — os seis pisos que faltavam: parcela de zero, data sem faixa, byte de controle, 413 que ninguém recebia, comentário que mentia, e a tela mais usada rolando de lado

**Data:** 19/08/2026 · **Estado:** aceito · **Origem:** `docs/qa-relatorio-estresse.md`,
achados 5 a 10 (teste de estresse do modo hospedado, 19/08/2026). Fecha o
relatório: o ADR-0058 tratou os achados 1 a 4, este trata os seis restantes.

Os seis **reproduziram** no estado atual do código, antes de qualquer correção —
nenhum tinha sido resolvido de raspão pelas correções 1 a 4. E cinco deles têm a
mesma forma, que é a irmã da forma do ADR-0058: lá era *a peça certa e ninguém a
chamando*; aqui é **a validação que confere a FORMA e não confere a FAIXA**. Data
que existe no calendário mas não no mundo; valor que é inteiro mas não dá para o
número de parcelas; texto que é `string` mas carrega byte de controle; status que
é calculado mas nunca sai pela socket.

### 1. Não existe parcela de zero centavo

**O defeito.** `POST /api/transacoes {"valor_centavos":-1}` seguido de
`POST /api/transacoes/:id/parcelar {"numero_parcelas":3}` respondia **500 "erro
interno do servidor"**. `ratear(-1, 3)` devolve `[0, 0, -1]` — e está **certo**:
a regra 6.1 manda a soma das partes ser exatamente o total, e com um centavo para
três partes duas delas só podem ser zero. O defeito nunca foi o rateio: era
ninguém perguntar, antes, se o pedido fazia sentido. As duas parcelas de zero
batiam no `CHECK (valor_centavos <> 0)` da migration 003, e a mensagem que chegava
ao titular era a do SQLite. Cinco combinações reproduzidas pelo QA (−1/3, −2/3,
−2/5, −5/10, −1/2).

**A correção.** Uma guarda em `parcelamentos.criar`: `Math.abs(total) >= n`, com
`ErroDeDominio` legível e 400.

Duas escolhas dentro dela, e nenhuma é estilo:

- **mora em `criar`, não em `parcelar`.** `parcelar` chama `criar`; pôr a
  conferência na porta de fora deixaria a de dentro aberta, e a criação direta de
  parcelamento aceita exatamente o mesmo pedido. É a mesma disciplina de funil do
  teto monetário (ADR-0058 §2) e do teto de texto (§3 de lá);
- **`Math.abs`.** Despesa é negativa. Comparar o total com sinal contra `n`
  aprovaria −5 em 3 parcelas, que é justamente o caso a barrar.

`ratear` **não** foi tocado. Fazê-lo devolver "pelo menos 1 centavo por parte"
quebraria a regra 6.1 — a soma deixaria de ser o total —, e trocar um 500 por um
centavo inventado é pior que o 500.

### 2. Faixa plausível de datas: 1900 a 2100

**O defeito.** `ehDataISO` responde *"existe no calendário?"*, e essa é a pergunta
certa pela metade. `0000-01-01` e `9999-12-31` existem no calendário e entravam
com **201**. Não corrompem dado nenhum: tornam ilegível a tela em que aparecem —
um lançamento no ano 9999 estica o eixo do fluxo de caixa por oito mil anos, e um
no ano zero puxa toda média para trás — e o titular não tem como adivinhar de
onde veio o buraco.

**A correção.** `ANO_MINIMO = 1900` e `ANO_MAXIMO = 2100` em `src/core/datas.mjs`,
conferidos em `exigirDataISO` **e** em `exigirMesISO`. O mês entra junto porque
sem ele sobra a porta lateral: um orçamento em `0000-01` ou uma fatura em
`9999-12` esticam os mesmos eixos.

**A faixa fica em `exigirDataISO`, e NÃO em `ehDataISO`.** É a decisão desta
seção, e ela tem consequência medida: o predicado é o que `csv.mjs` e
`pdf-fatura.mjs` usam para **reconhecer** um pedaço de texto como data. Um
reconhecedor que recusa a forma por causa da faixa deixaria de reconhecer a coluna
inteira e cairia num erro pior — *"esta linha não tem data"* — em vez de dizer que
o ano está fora da faixa. `tests/faixas-de-entrada.test.mjs` afirma essa assimetria
explicitamente, para que "harmonizar as duas" seja uma decisão e não uma limpeza.

Por que 1900–2100 e não uma janela simétrica em volta de hoje: nenhum registro
financeiro **pessoal** é anterior a 1900, e o horizonte mais longo que o app
projeta é uma recorrência mensal — décadas, nunca séculos.

### 3. Caractere de controle não é texto

**O defeito.** O byte NUL entrava em `descricao` e voltava intacto na resposta.
Não corrompe o SQLite — corrompe **quem lê depois**: NUL é fim de string em toda
ferramenta C, `\r` sozinho quebra linha em planilha, e ESC abre sequência de
escape no terminal de quem inspeciona o banco.

**A correção.** A recusa entra em `limitarTexto` (`src/dominio/contas.mjs`), pelo
mesmo motivo pelo qual o teto de tamanho mora ali: é o ponto único por onde todo
texto do domínio passa, e um campo novo nasce com a garantia em vez de depender de
alguém lembrar. `tests/faixas-de-entrada.test.mjs` varre as **nove** chaves de
`LIMITES_DE_TEXTO` com o denominador afirmado.

**`\t`, `\n` e `\r` ficam de fora da recusa, e isso é decisão.** A `observacao`
existe para o titular escrever prosa, e prosa tem parágrafo — recusá-los trocaria
um risco de terceiros por uma perda de função. O recíproco (emoji, acento e prosa
de várias linhas continuam entrando) é caso da suíte: sem ele, "recusar tudo"
ficaria verde.

O mesmo teste já existia em `src/core/tenant.mjs` para o identificador de
assinante. Aqui ele vale para o texto que a pessoa escreve — e, como lá, o regex é
escrito com **escapes** e não com os caracteres literais, porque byte de controle
solto no fonte é invisível na revisão.

### 4. O 413 tem de chegar ao cliente

**O defeito.** `lerCorpoCru` chamava `req.destroy()` **antes** do `reject`. O
servidor calculava o 413 certo e o registrava no log — e a socket já estava morta
quando a resposta ia ser escrita. O cliente recebia `ECONNRESET`. Um erro de
tamanho, que é do cliente e tem conserto óbvio (*"mande menos"*), chegava como
falha de rede, que não tem conserto nenhum. O mesmo valia para o webhook acima de
256 KB — e ali o custo é maior, porque o Stripe **reentrega** o que parece falha
de transporte.

**A correção, e o que ela NÃO afrouxa.** No estouro, os pedaços já lidos são
liberados e nada mais é acumulado — a memória continua presa no teto, que é a
proteção inteira. O que continua é a **leitura** da socket, descartando cada
pedaço, para que o cliente termine de escrever e possa então ler a resposta que já
está no caminho. O `Connection: close` do `catch` fecha a conexão **depois** disso:
o que sobrou de corpo não é começo de requisição nenhuma.

**Por que o teste tinha de ser de socket.** `statusDoErro` já devolvia 413 antes
da correção. Um teste da função ficaria verde sobre um cliente que nunca recebeu
nada — o caso em `tests/erro-do-cliente-http.test.mjs` manda 33 MB de verdade e
**falha explicitamente** se o cliente receber `ECONNRESET` em vez de uma resposta
HTTP. Com o recíproco de sempre: a requisição do tamanho normal, na mesma rota,
continua 201.

### 5. O comentário de `subdominioDe` dizia o oposto do que o código faz

**O defeito.** O bloco afirmava que a função *recusa e não normaliza*, e que
`Alice.yfinnance.app` não vira `alice`. É falso: `hostSemPorta` faz
`toLowerCase()`, e `Host: TCE539….yf.local` resolve com **200**. Não é falha de
segurança — resolve para o mesmo tenant, e nenhum assinante com maiúscula pode
existir, porque `FORMA_TENANT` e o `CHECK` da migration 001 só aceitam minúsculas.
É pior de outro jeito: **uma garantia escrita que o código não dá**, e alguém a
usa como premissa depois.

**A correção.** O comentário passa a descrever o comportamento real e a **razão**
dele, que não é descuido tolerado: nome de DNS é insensível à caixa (RFC 4343), e
`Alice.` e `alice.` são o mesmo nome para todo resolvedor do mundo — fazê-los abrir
bancos diferentes é que criaria dois assinantes onde o DNS enxerga um. Fica
registrada a assimetria com `validarTenant`, que **recusa** maiúscula: ali a caixa
vira nome de **diretório**, e dobrar `Alice` em `alice` num sistema de arquivos
sensível à caixa daria dois diretórios para o mesmo assinante. *Host normaliza;
identificador não.*

**O portão.** `tests/multiassinante.test.mjs` já media o COMPORTAMENTO (caixa alta
aceita e normalizada) — e ficava **verde com o comentário mentindo ao lado**. O
caso novo mede a **prosa**: lê o bloco de documentação de `subdominioDe` em
`src/http/tenants.mjs`, recusa a frase que era falsa e exige a palavra do mecanismo
real, e confere o comportamento no mesmo caso. É o único desenho em que o achado 10
consegue reprovar a suíte.

### 6. A tela de Lançamentos no mobile

**O defeito, medido.** Em visor de 375 px, `#/transacoes` tinha
`document.documentElement.scrollWidth` de **792 px**: a grade de sete colunas de
`.lv__linha` soma 43,4rem de **mínimos** mais 3,6rem de gaps, e `minmax(10rem, …)`
não encolhe abaixo do mínimo declarado. A coluna de valor — a que importa —
terminava em `right: 792`, fora da tela, e o documento inteiro rolava na
horizontal. O Painel tinha um overflow menor e de **causa diferente**: `.secao` é
item de grade, e item de grade nasce com `min-width: auto`, então as duas seções
com tabela ficavam com 374 px dentro de uma coluna de 343 e empurravam a página
para 391 px.

**A correção**, em `src/web/estilo.css`, dentro da media query `max-width: 620px`
que já existia: quatro colunas em vez de sete (`1.4rem 4.7rem minmax(0, 1fr)
6.4rem`), com categoria, conta e método fora da linha; e `.secao { min-width: 0 }`,
que devolve à `.rolagem` — já `overflow-x: auto` — o trabalho de rolar a tabela
DENTRO da seção em vez de a página rolar por fora.

**Por que NÃO duas linhas por lançamento**, que era a sugestão do relatório: a
altura da linha é fixada em **JS** (`ALTURA_LINHA`, aplicada como `style.height`
inline pela lista virtual), e estilo inline vence a folha. Dobrar a altura por CSS
cortaria o conteúdo pela metade — o dado sumiria em vez de rolar. Fazer isso
direito é mudar a virtualização, não escrever uma media query, e não é o tamanho
deste achado. O que não cabe na linha continua a **um toque**: a linha é clicável
e abre o lançamento inteiro.

**Os 6,4rem da coluna de valor foram medidos, não estimados:** com essa fonte,
`−R$ 999.999,99` ocupa 102 px. Acima disso o número reticencia, e um lançamento
pessoal de mais de um milhão é raro o bastante para pagar esse preço. Quem cede
espaço é a descrição, que já reticencia por desenho.

**A verificação foi visual-geométrica, e não por captura de tela.** O painel do
navegador não compõe quadros neste ambiente — a mesma limitação que o próprio
relatório de QA registrou —, então a evidência é a medição no DOM, com o app real
rodando: `#/transacoes` de **792 → 375** px de `scrollWidth`, `.lv__c-valor` de
`right: 792` → `right: 335`, nenhuma célula visível cortada (`scrollWidth` igual à
largura em todas), altura de linha inalterada (28 px), e o desktop em 1280 px
continuando com as **sete** colunas e sem overflow. O Painel foi de **391 → 375**.

⚠️ **Não há teste automatizado para esta seção, e dizer que há seria pior que não
ter.** Medir grade de CSS exige navegador, e a suíte não tem nenhum — um teste que
afirmasse a string de `grid-template-columns` mediria o arquivo, não o layout
(armadilha 19). Fica declarado aqui como o único dos seis achados sem portão.

### 7. O que esta correção NÃO fez, nomeado

- **cota por assinante** continua não existindo, como no ADR-0058 §5;
- **rejeitar campo desconhecido no corpo** (melhoria 12 do relatório), **limite de
  taxa por IP nas rotas públicas** (melhoria 10), o **HUD de coordenadas**
  (melhoria 13) e o **`aria-label` do seletor de regime** (melhoria 14) não foram
  tocados — são melhorias do relatório, não achados, e nenhum foi medido aqui;
- **a decoração `.substrato__grao`** continua mais larga que o visor. É camada
  fixa e não gera rolagem — medido —, e mexer nela seria mudar o desenho visual
  sem defeito que o justifique;
- **a interface no modo hospedado com TLS** continua não exercitada, pela mesma
  razão do relatório: `origensHospedadas` só aceita `https://`.

**O que reabriria estas decisões:** contabilidade de empresa ou importação de
registro histórico anterior a 1900 (§2, e a resposta é mover a faixa, não
removê-la); um campo de texto que precise legitimamente de byte de controle (§3, e
a resposta é um teto por campo, não desligar o funil); e uma lista virtual com
altura de linha variável (§6, e aí as duas linhas por lançamento voltam à mesa).

## ADR-0060 — A Fase M troca o chão: Postgres/Supabase, a API dentro do Vercel, e o modo local que morre para isso ser verdade

**Data:** 19/08/2026 · **Estado:** aceito · **Revoga:** ADR-0040 §1 ·
**Origem:** decisão do dono do produto, reabrindo o ADR-0040.

⛔ **Esta decisão foi tomada CONTRA a medição, e não por desconhecê-la.** O
ADR-0040 mediu, antes de decidir, que a API não caberia no Vercel, e a §2 deste
ADR repete o número na íntegra. O dono reabriu a decisão em 19/08/2026 sabendo
dele. Um ADR que registrasse só o caminho escolhido esconderia exatamente a
parte que importa: o tamanho do que se assinou.

### 1. A decisão da M.0 — o modo local morre

O produto era duas coisas no mesmo repositório: um app local, com banco em
arquivo, e um SaaS hospedado. O Postgres remoto só serve a segunda, e mantê-lo
ao lado da primeira exigiria que **cada uma das 284 chamadas ao banco** valesse
em dois dialetos que divergem justamente onde esta fase mais mexe — FTS5 contra
`tsvector`, `lastInsertRowid` contra `RETURNING`, `TEXT` de data contra
`timestamptz`. Três eram as saídas, e a escolhida é a primeira:

- **(i) matar o modo local — ESCOLHIDA.** O app vira SaaS puro. Saem
  `servidor.mjs` (195 linhas), `iniciar.bat`, o token por inicialização e as
  promessas de `README.md:11` e `src/web/index.html:47`;
- **(ii) manter as duas camadas — recusada.** Preserva a promessa e dobra a
  superfície de forma **permanente**: a suíte passa a rodar duas vezes, e todo
  defeito de dialeto só aparece de um dos lados. Num ledger financeiro, uma
  divergência de dialeto é dinheiro errado que um dos dois lados não acusa;
- **(iii) local vira export — adiada, não recusada.** A exportação assinada dos
  dados do titular preserva o espírito de "seus dados são seus" sem manter dois
  bancos, mas ela é uma **feature nova**, não uma consequência desta migração.
  Embuti-la aqui alargaria o intervalo de commits que precisa ser bissetado
  quando a migração quebrar. Fica como fase própria, com ADR próprio.

**Consequência, que é obrigação e não observação:** enquanto `README.md:11`
disser *"Local por padrão"* e `src/web/index.html:47` disser *"Seus dados, nesta
máquina"*, o produto mente para o usuário. Os dois textos mudam **dentro** desta
fase (M.8), não depois dela.

### 2. A alternativa recusada, com o número que a favorecia

O `Dockerfile` deste repositório existe, e sua primeira linha diz *"a API, para
host com DISCO PERSISTENTE"*. Subir esse container num host com volume — Fly.io,
Railway, Render, um VPS — e apontar `API_ORIGIN` para ele resolveria o mesmo
problema **em horas, sem tocar em nenhuma das 284 chamadas**, por cerca de
US$ 5/mês. Foi apresentada e recusada.

O que o ADR-0040 mediu, e que continua verdade, remedido em 19/08/2026:

| | ADR-0040 | remedido 19/08/2026 | comando |
|---|---:|---:|---|
| chamadas síncronas ao banco | 413, em 17 arquivos | **284 `.prepare(`**, em 30 | `grep -rn "\.prepare(" src/ --include=*.mjs \| wc -l` |
| blocos `transacao(` | 33 | **40** | `grep -rn "transacao(" src/ --include=*.mjs \| wc -l` |
| funções `async` no domínio | **2** | **2** | `grep -rn "export async function" src/dominio/*.mjs \| wc -l` |
| `lastInsertRowid` | — | **17** | `grep -rn "lastInsertRowid" src/ --include=*.mjs \| wc -l` |
| `.changes` | — | **14** | `grep -rn "\.changes" src/ --include=*.mjs \| wc -l` |
| casos de teste | 434 | **794**, em 54 suítes | `npm test` |

Os números mudaram de forma — a contagem antiga somava outras chamadas além de
`.prepare` — e **a conclusão não mudou**: o servidor é síncrono de ponta a ponta
porque `node:sqlite` expõe `DatabaseSync`, e todo cliente Postgres é assíncrono.
As 284 chamadas não são "trocar o driver": cada uma contamina de `async`/`await`
a função que a contém, e daí para cima até a rota.

**O que se compra com isso** está na §3, item B5, e é uma coisa só. Vale
registrar que é uma coisa só.

### 3. O que esta fase destrói, item a item

Nenhum destes é efeito colateral aceitável em silêncio.

- **B1 — o modo local.** Decidido na §1: morre.
- **B2 — o funcionamento offline.** Some junto, e é a perda de que o usuário
  mais vai reclamar. Não há mitigação dentro desta fase; a mitigação é a
  exportação da opção (iii), adiada.
- **B3 — `PRAGMA journal_mode=WAL` / `synchronous=FULL`** e o
  `verificarPragmas` que os confere (`src/core/db.mjs:102`). Não têm
  equivalente. O que os substitui é a durabilidade do Postgres, que é **outra
  afirmação** — o portão que a mede é **reescrito, não apagado**. Um portão
  removido é uma regra que morreu em silêncio.
- **B4 — `verificarIntegridade`** (`PRAGMA integrity_check`). Postgres não tem
  equivalente direto, e `/api/estado` passa a afirmar outra coisa: conectividade,
  versão do schema aplicado e ausência de migration pendente — três fatos
  conferíveis — em vez de uma varredura de páginas que não existe mais.
- **B5 — a invariante "um processo por volume" (ADR-0056 §1) deixa de valer.**
  ⛔ **Este é o único ganho arquitetural real da fase**, e é o que se comprou com
  a §2: várias funções podem servir o mesmo banco ao mesmo tempo. Tudo o mais
  nesta migração é custo.
- **B6 — o ADR-0040 §1 fica revogado**, e marcado como tal no próprio ADR-0040,
  com este ADR ao lado. ADR revogado não se apaga.

### 4. As invariantes que esta fase cria, e por quê

- ⛔ **Nada em `public`.** O PostgREST publica `public` com a chave anônima — a
  que vai dentro do navegador de qualquer visitante. `registro.admins` guarda os
  hashes scrypt dos operadores, e um operador abre a base de **todos** os
  assinantes. Medido, não afirmado:

  ```
  GET /rest/v1/admins  com Accept-Profile: registro
  → PGRST106 "Invalid schema: registro"
    hint: "Only the following schemas are exposed: public, graphql_public"
  ```

- ⛔ **Isolamento por SCHEMA, nunca por coluna `tenant_id`.** É a tradução
  direta do "um arquivo de banco por assinante" que é a propriedade de segurança
  central do produto (ADR-0041). Um `WHERE tenant_id = ?` esquecido vaza a base
  inteira; um schema errado não é alcançável sem trocar o `search_path` de
  propósito. Escrever `tenant_id` numa tabela de dados de cliente é reabrir o
  buraco que o ADR-0041 fechou.
- ⛔ **`registro.admins` e `tenant_*.usuarios` continuam sem nenhuma coluna que
  os ligue** (ADR-0057). Nenhuma FK, nenhum JOIN, nunca.
- ⛔ **Centavos são `bigint`.** Nunca `numeric`, nunca `real`, nunca
  `double precision` (regra 1). O driver `pg` devolve `bigint` como **string**, e
  isso é o comportamento desejado: converter em massa para `Number`
  reintroduziria a perda de precisão acima de 2^53 que a regra existe para
  impedir.
- 🆕 **`search_path` é definido por conexão e por requisição, e nunca
  concatenado.** `set search_path = tenant_abc` montado com string é injeção de
  schema. O slug é validado contra a mesma regex do CHECK de
  `registro.assinantes.tenant` **antes** de ser usado.
- 🆕 **Uma transação = uma conexão.** `BEGIN` numa conexão do pool e `COMMIT`
  noutra corrompe o raciocínio inteiro de `transacao()`. Toda transação toma um
  cliente, faz tudo nele, e o devolve num `finally`.
- 🆕 **`drop schema tenant_<slug> cascade` entra na lista das operações
  destrutivas** — eram quatro, passam a cinco — com as mesmas proteções: modo
  seco primeiro, saída guardada, confirmação por texto.

### 5. A regra de zero dependência NPM cai — com limite, e não vira licença

O produto tinha zero dependência NPM, travado por `tests/local.test.mjs:469`.
Postgres não tem driver na stdlib, então a regra cai. **Exatamente um pacote de
acesso a dados**, e `pg` (node-postgres) é a escolha: é driver, não ORM, e
mantém o SQL à vista — o que importa num ledger onde cada `SELECT` já foi
revisado. **Nenhum ORM** (Prisma, Drizzle, Knex) sem ADR próprio: um ORM esconde
o SQL que as regras 1, 3 e 9 existem para vigiar. Nada de utilitário de data, de
validação ou de log.

⛔ **O portão não é apagado — é apertado.** `tests/local.test.mjs:469` passa a
afirmar a lista **exata** de dependências permitidas, e reprova tanto se
aparecer uma a mais quanto se a lista divergir do `package.json`.

### 6. O que fica de fora, e por quê

- **Supabase Auth (GoTrue).** O app tem auth próprio, testado, com JWT de 15 min
  e refresh em cookie `HttpOnly` (ADR-0043). Uma migração de banco que também
  troca o login não tem como ser bissetada quando quebrar.
- **RLS.** Com isolamento por schema e a aplicação falando por papel próprio,
  RLS é segunda cinta. Vale ter depois, com ADR — não no meio desta fase.
- **Realtime, Storage, Edge Functions.** Nada disso é necessário.

### 7. O estado medido em que a fase começa

Não há dado real a migrar, e isso foi conferido antes de assumir:

```
registro.assinantes (Supabase qogpfhaeqlgznkrwanjl)   = 0
assinantes (dados/assinantes.db, local)               = 0
information_schema.tables where table_schema='public' = 0
PostgreSQL 17.6 · unaccent disponível, ainda não instalada
```

A migração é greenfield, não cutover. É a diferença entre uma fase cara e uma
fase perigosa, e ela caiu do lado bom por acidente de cronograma — não por
desenho.

### 8. O que NÃO é fechável aqui

- a senha do Postgres e a `service_role` key: só o dono as pega no painel do
  Supabase e as põe em `vercel env add`. Elas moram em ambiente, nunca em
  `vercel.json`, nunca no repositório, nunca numa resposta. A chave
  **publicável** pode aparecer: ela é feita para ir ao navegador;
- `API_ORIGIN` deixa de existir com a API na mesma origem — a decisão do valor,
  se o desenho ficar híbrido, é do dono;
- ⛔ **produção não é promovida sem autorização humana explícita** (regra 13).
  Preview do Vercel é permitido; `--prod` não.

### 9. ⛔ Onde a fase PARA, e por quê — medido em 19/08/2026

A M.0 e a M.1 fecharam. A **M.2 em diante está bloqueada por ambiente**, e o
bloqueio não é de conveniência: é a impossibilidade de *verificar*.

```
docker ps        → failed to connect ... o daemon não está rodando
which psql       → não existe nesta máquina
which pg_dump    → não existe nesta máquina
ls .env          → não existe
grep DATABASE .env.example → nenhuma linha
```

O único Postgres alcançável é o projeto **de produção**, e só pelo MCP — que
executa SQL avulso, mas não é conexão que a aplicação possa usar. Some-se a
isso a regra da M.6: ⛔ **a suíte não roda contra o projeto de produção.**

**A consequência, dita sem rodeio:** a M.2 (reescrever `core/db.mjs` sobre `pg`)
e a M.3 (as 284 chamadas, em 30 arquivos) podem ser ESCRITAS sem banco, e não
podem ser VERIFICADAS sem banco. Escrever 284 conversões de síncrono para
assíncrono num ledger financeiro sem executar um único teste contra um Postgres
de verdade é exatamente o que o método deste repositório proíbe — "reproduza
antes de corrigir", "teste de regressão no mesmo commit", "veja o teste
reprovar". Entregar isso compilando e sem rodar seria entregar a aparência do
trabalho.

⚠️ E o `pg_dump` ausente bloqueia a M.7 por conta própria: `backup.mjs` passa a
depender dele, e uma ferramenta de backup que nunca foi executada não é backup.

**O que destrava, e é do dono:**

| | o quê | onde |
|---|---|---|
| 1 | um Postgres 17 **de desenvolvimento** — Docker local, ou um segundo projeto Supabase gratuito | qualquer um dos dois serve |
| 2 | a URL de conexão dele, em `.env` (nunca versionada) | `YF_PG_URL` |
| 3 | autorização para `npm i pg` — o único pacote que a regra 8 permite | regra 8 do plano |

O item 3 tem uma consequência a decidir junto: `tests/local.test.mjs:469` exige
hoje `dependencies === {}` **e** ausência de `node_modules`. A regra 8 manda
apertá-lo para lista exata em vez de apagá-lo, e é o que será feito — mas a
segunda metade (`node_modules` não existe) deixa de ser sustentável e precisa
virar outra coisa, porque o produto passa a ter uma dependência de verdade.

---

## ADR-0061 — DESENVOLVIMENTO e PRODUÇÃO são dois projetos Supabase, e o de produção nasce vazio

**Data:** 22/08/2026 · **Estado:** aceito · **Decorre de:** ADR-0060 (o chão
virou Postgres/Supabase) · **Escrito na:** Fase Q, passo Q.9.3.

### 0. ⛔ Por que este número existe, e por que ele não foi renumerado

A numeração pulava de 0060 para 0062. A lacuna nasceu na Fase O: o ADR-0062 foi
escrito no meio da fase, com o número que a contagem sugeria, e o 0061 — que
seria a divisão entre os dois ambientes — nunca chegou a ser escrito porque o
projeto de produção ainda não existia.

⚠️ **A lacuna não foi fechada renumerando o 0062.** ADR é registro histórico:
"ADR-0062" já está citado em `src/http/api.mjs`, em três suítes e no README, e
renumerar transformaria referências corretas em referências a outra decisão. O
número volta para o lugar dele com o conteúdo que sempre foi dele.

### 1. A decisão

São **dois projetos Supabase distintos**, não dois schemas do mesmo projeto:

| | desenvolvimento | produção |
|---|---|---|
| projeto | `qogpfhaeqlgznkrwanjl` (`sa-east-1`) | projeto próprio, `sa-east-1` |
| quem escreve nele | a suíte, dezenas de vezes por rodada | só o app, e só por assinante real |
| conteúdo | schemas temporários que nascem e morrem | os schemas dos clientes |
| como nasce | já existe | **vazio**, com a estrutura aplicada e nada dentro |

⛔ **A separação é de PROJETO, e não de schema.** Um único projeto com
`registro_dev` ao lado de `registro` seria mais barato e é recusado: o
isolamento do produto inteiro é por schema (ADR-0041), então um erro de
`search_path` — ou um `DATABASE_URL` apontado para o lugar errado — deixaria a
suíte escrevendo no banco de um cliente pagante. O mesmo mecanismo não pode ser
a fronteira entre assinantes E a fronteira entre ambientes: se ele falhar, falha
nas duas ao mesmo tempo.

### 2. ⛔ A `DATABASE_URL` de produção NÃO vive no `.env` local

Nem no `.env` local, nem no preview da Vercel, nem colada num andamento.

A razão é medida, não teórica: `tests/setup.mjs` carrega o `.env` **antes** de
qualquer módulo de suíte ser avaliado, e as suítes criam e derrubam schema o
tempo todo. Um `.env` apontado para produção não daria erro nenhum — daria uma
suíte verde e um banco de clientes cheio de `tenant_teste-…`, e a limpeza de
schemas rodaria em cima dele achando que está limpando desenvolvimento.

O acesso a produção é do OPERADOR, por comando explícito, com a URL passada na
invocação.

### 3. O que "espelhar a estrutura" quer dizer, e como se prova

Produção recebe, nesta ordem:

```
src/migrations-pg/bootstrap/001-extensoes-e-util.sql
src/migrations-pg/registro/001-inicial.sql
src/migrations-pg/tenant/001-inicial.sql      (no schema `tenant_modelo`)
src/migrations-pg/tenant/002-semear.sql
```

E a prova é um **diff vazio**: `information_schema` dos dois bancos —
tabelas, colunas, tipos, `NOT NULL`, defaults, chaves e índices —, ordenado, e
comparado. ⚠️ A prova é ESTRUTURAL e não de conteúdo: o dev tem lixo de suíte, e
produção tem de estar vazia. Um diff que incluísse linhas nunca daria vazio, e
"quase igual" não é uma resposta que se possa auditar.

### 4. ⚠️ Pela porta de SESSÃO, e ela é intermitente

As migrations vão pela porta 5432 (`DATABASE_URL_SESSAO`), não pelo pooler: o
pooler opera em modo transação, cancela comando longo por `statement_timeout`, e
uma migration cancelada no meio é a pior saída possível.

Medido na Fase P: essa porta é **IPv6-only** no Supabase e recusa conexão
enquanto o banco está sob carga — `ECONNRESET` antes do TLS, depois `timeout
expired`, e volta sozinha. ⛔ Não conclua que ela "não funciona" na primeira
tentativa.

### 5. O que esta decisão NÃO decide

Não decide promoção, DNS, domínio nem primeiro cliente. Produção nasce vazia e
sem tráfego; ligá-la a alguém é decisão de outra fase, e começa por uma decisão
do dono — não por um comando.

---

## ADR-0062 — Importação de extratos e assistente do Telegram são DESLIGADOS, e a razão não é técnica no sentido que parece

**Data:** 21/08/2026 · **Estado:** aceito · **Decorre de:** ADR-0060 (a API
passa a rodar em função do Vercel) · **Origem:** decisão do dono do produto em
21/08/2026, entre três opções apresentadas com o custo de cada uma.

### 1. O que foi descoberto, e quando

As duas features dependem de um DISCO DO SERVIDOR que sobrevive entre
requisições. Nenhuma das duas foi mencionada no plano da Fase O; as duas
apareceram na O.2a, quando o modo local foi removido e ficou visível o que
dependia dele.

- **importação de extratos** — `GET /api/importar/arquivos` LISTA um diretório
  do servidor, e `inspecionar`/`previa` leem o arquivo do disco POR NOME. ⛔ Não
  existe rota de upload em lugar nenhum deste app: o fluxo nasceu de um produto
  que rodava na máquina do dono, onde "largar o extrato numa pasta" era a
  interface;
- **anexos do assistente** — `iniciarLaco()` é polling de longa duração (um
  `while` escutando o Telegram, que não existe em função) e `processar()` grava
  fotos de comprovante com `fs.mkdirSync`.

### 2. ⛔ O sintoma, se nada fosse feito, seria SUCESSO APARENTE

É isto que torna a decisão urgente em vez de adiável. Numa função do Vercel a
pasta está sempre vazia, e as três rotas responderiam **200**:

- `arquivos` devolveria `[]`, que se lê como *"não tenho extrato para importar"*;
- `inspecionar` devolveria *"arquivo não encontrado"* para um arquivo que o
  cliente acabou de mandar.

Nenhuma das duas respostas parece falha de servidor. O dono concluiria que ele
errou, e tentaria de novo.

### 3. As três opções, e o custo medido de cada uma

| | o quê | custo |
|---|---|---|
| **(i)** | **DESLIGAR — ESCOLHIDA** | as rotas respondem 501 com motivo. Nenhuma dependência nova, nenhum atraso |
| (ii) | `bytea` no próprio Postgres | cabe na regra 8 (uma dependência só). Exige rota de upload multipart, migration nova, e o assistente migrar de polling para webhook |
| (iii) | Vercel Blob ou Supabase Storage | ⛔ exige **revogar ou excepcionar a regra 8** com ADR explícito: acrescenta SDK de terceiro em `src/` |

A (ii) e a (iii) são features NOVAS, não conversões de dialeto. Enfiá-las no
meio da migração misturaria duas mudanças que precisam poder ser bissetadas
separadamente — que é a mesma disciplina da §6 do ADR-0060, que recusou trocar
o login junto com o banco.

### 4. ⛔ 501, e não 404 nem lista vazia

As três respostas são distinguíveis, e a diferença é o que a pessoa faz a
seguir:

- **lista vazia** → *"não tenho o que importar"*, e ela não faz nada. É a pior:
  mente sem parecer mentira;
- **404** → *"esta versão é velha"*, e ela procura no lugar errado;
- **501 com motivo** → *"isto está desligado de propósito, e volta"*. É a única
  das três que é verdade.

⚠️ **Um produto que perde uma feature declarada é honesto; um que a mantém
quebrada em produção, não.**

### 5. O que continua de pé, e por quê importa dizer

`lotes`, `perfis`, `desfazer` e `confirmar` NÃO tocam disco e continuam
funcionando. ⚠️ `confirmar` recebe os itens no CORPO da requisição — quando o
upload existir, ela funciona **sem uma linha de mudança**, e é por isso que ela
não foi desligada junto.

O lançamento manual, que é o caminho principal do produto, está inteiro. A rota
`GET /api/assistente` também fica: ela diz que o assistente está desligado e por
quê. Removê-la faria a tela pedir e receber 404, que é indistinguível de
"servidor antigo".

### 6. O que a volta exige, quando for a hora

- **decidir onde os bytes moram** — e a escolha entre (ii) e (iii) acima é a
  decisão inteira;
- **uma rota de upload multipart**, que não existe hoje;
- **o assistente por WEBHOOK**, não por polling: o Telegram entrega, a função
  responde;
- ⛔ **se a escolha acrescentar pacote, o ADR vem ANTES de afrouxar o portão** de
  `tests/local.test.mjs`, e o portão passa a NOMEAR o segundo pacote — nunca a
  virar lista aberta.

---

## ADR-0063 — A importação volta por `bytea`, o assistente volta por webhook, e o que o ADR-0062 desligou passa a ter data de volta

**Data:** 25/08/2026 · **Estado:** aceito · **Decorre de:** ADR-0062 (que
desligou as duas) e ADR-0060 (a API dentro do Vercel) · **Revoga em parte:** o
ADR-0062 §1 e §6 — o que ele deixou como "quando for a hora" aconteceu.

⚠️ **O ADR-0062 NÃO foi editado.** Ele continua dizendo o que dizia, e estava
certo quando disse: desligar era a decisão correta em 21/08/2026, com uma
migração em curso e nenhuma das duas features convertida. Reescrevê-lo para
fingir que a decisão sempre foi esta apagaria a única coisa que um ADR tem de
preservar — a ordem em que se soube das coisas.

### 1. A pergunta que o 0062 deixou aberta, e a resposta

O ADR-0062 §6 listou o que a volta exigia, e a primeira linha era a decisão
inteira: **onde os bytes moram**. Ele ofereceu duas saídas —
`bytea` no próprio Postgres, ou um armazenamento externo (Vercel Blob,
Supabase Storage).

**Escolhido: `bytea`.** A razão é a **regra 8** — uma dependência de NPM,
exatamente `pg`. Blob e Storage exigiriam um cliente novo, e portanto um ADR
revogando aquela regra, para comprar uma capacidade que este produto não tem:
os arquivos são pequenos, vivem poucos dias e nunca são servidos ao público.

⛔ **E o `bytea` traz de graça três coisas que o armazenamento externo cobraria
caro**, cada uma por já existir:

| o que | por que sai de graça |
|---|---|
| isolamento (ADR-0041) | os bytes nascem DENTRO do schema do assinante |
| resguardo | `pg_dump --schema` já os leva junto |
| expurgo | `drop schema … cascade` da retenção já os apaga |

Um bucket externo teria de repetir as três, e cada repetição é uma chance de
esquecer uma — e a que se esquece é sempre a terceira.

### 2. O prazo é 30 dias, e ele é COLUNA e não constante

`arquivos_importados.expira_em` guarda a data de expurgo em cada linha.

Os bytes são uma **ponte**, não um arquivo: existem para atravessar quatro
requisições (`upload` → `inspecionar` → `previa` → `confirmar`), e depois disso
o produto não precisa deles — o que vale são os lançamentos, e o `desfazer` de
um lote usa `lotes_importacao`, nunca o conteúdo original.

Trinta dias é generoso de propósito: dá margem para refazer uma importação que
deu errado e para investigar uma queixa de *"isto importou torto"* com o arquivo
real na mão.

⛔ **Por que COLUNA:** com a data na linha, mudar o prazo no futuro não reescreve
o destino dos arquivos que já existem, e qualquer um responde *"quando isto sai
daqui?"* olhando a linha. Uma constante em JS deixaria a resposta dependendo de
qual versão do código rodar a varredura.

### 3. O assistente volta por WEBHOOK, e o polling parou de ser possível

`iniciarLaco` mantém uma conexão de saída aberta por 60 segundos esperando
mensagem. Isso exige um **processo** — e desde o ADR-0060 o alvo é uma função,
que não existe entre invocações.

⚠️ Isso não é preferência de desenho. O comentário original de
`integracoes/telegram.mjs` dizia que o polling era *"a única forma de ter bot sem
desmontar a restrição"* de escutar só em `127.0.0.1`. Aquela restrição morreu com
o modo local: o app **é** uma URL pública agora. A razão do polling caiu junto, e
o que sobrou foi a impossibilidade.

Entra `POST /api/telegram/webhook`, com quatro decisões:

1. **autenticação própria.** Rota pública sem sessão — a segunda deste app,
   depois do webhook do Stripe. Quem autentica é o `secret_token` do Telegram,
   no header `X-Telegram-Bot-Api-Secret-Token`, comparado em **tempo constante**
   com `tokensIguais`. Mínimo de 32 caracteres, pela mesma régua do segredo de
   provisionamento: ele não tem freio de tentativas próprio, e o único custo de
   um ataque é a rede;
2. **idempotência por `update_id`**, gravada ANTES do trabalho, em
   `telegram_updates`. Mesma decisão de `stripe_eventos.event_id`: reprocessar
   vira violação de chave primária, e não uma consulta que alguém tem de lembrar
   de fazer. ⚠️ Gravar DEPOIS faria a reentrega de uma mensagem que derrubou a
   função ser processada de novo, e de novo, para sempre;
3. **remetente desconhecido é ignorado EM SILÊNCIO.** O token identifica o BOT,
   não o interlocutor: qualquer pessoa que descubra o nome do bot pode escrever
   para ele. ⛔ E não se responde nada — *"não autorizado"* confirmaria a um
   estranho que o bot é de alguém e está ativo;
4. **nada vira lançamento sozinho.** Quem decide é `entrada.receber`, que já
   exigia valor, conta, categoria **e** confiança ≥ 80, com
   `assistente_lancar_direto` ligado. O webhook não afrouxa nada disso, e há um
   caso de teste para cada uma das quatro condições.

### 4. ⛔ A rota NÃO existe no modo multi-assinante, e responde 404

Um bot do Telegram tem UM token e UM `TELEGRAM_CHAT_ID`. Ele não carrega
subdomínio, não carrega `Host` de assinante e não tem como dizer de quem é a
mensagem. Servi-la num deploy multi-assinante exigiria escolher um schema sem
nenhuma informação para escolher — e escolher errado grava a despesa de alguém
dentro do extrato de outro, que é o ADR-0041 desfeito.

⚠️ Ligar um bot por assinante é um produto diferente, com tabela de bots e
roteamento por token. É decisão, não extensão.

**404 e não 401**, tanto no modo multi-assinante quanto quando
`TELEGRAM_WEBHOOK_SECRET` não é declarada: uma rota pública que responde 401
confirma que existe algo atrás dela. Para quem não configurou o assistente, ela
simplesmente não está lá — e essa é a verdade, não um disfarce.

### 5. O anexo vai para a MESMA tabela do extrato

`telegram.baixarBytes` substituiu `baixarArquivo`: ela não toca disco e devolve
os bytes, que `importacao.guardarArquivo` grava em `arquivos_importados`.

⛔ **Mesma tabela, e não uma nova.** Duas tabelas de bytes com prazos diferentes
é como se descobre, meses depois, que só uma estava sendo limpa. O expurgo de 30
dias já existe e já roda; o anexo do assistente entra debaixo dele sem uma linha
a mais.

⚠️ A lista de EXTENSÕES, porém, é outra (`EXTENSOES_DE_ANEXO`). São duas
perguntas diferentes — *"isto é um extrato?"* e *"isto é um anexo de mensagem?"*
— e uma lista só responderia mal às duas: alargar `EXTENSOES` para caber a foto
do assistente ofereceria um JPEG ao parser de extrato.

⚠️ E `entrada_mensagens.anexo` passou a guardar `arquivo:<id>`, não um nome. Um
id inteiro não tem `../`, não colide entre assinantes, e não promete um arquivo
que não está lá — que era exatamente o que o nome de um arquivo escrito em disco
efêmero fazia.

---

## ADR-0064 — O teto de conexões da suíte: `--test-concurrency=4` e um pool por processo

**Data:** 25/08/2026 · **Estado:** aceito · **Decorre de:** ADR-0060 (Postgres
com pooler no lugar de arquivo local) · **Origem:** medição de 21/08/2026, com a
suíte TRAVADA.

### 1. O que aconteceu, e não é lentidão

`node --test` roda os arquivos em **paralelo** — um processo por arquivo, tantos
quantos forem os núcleos. Cada processo abre o próprio pool, e o pool padrão de
`pg` é `max: 3`. Com 8 arquivos em voo são **24 conexões de um lado só**, contra
um `max_connections` de 60 medido no projeto de desenvolvimento.

Medido em 21/08/2026: a suíte inteira **travou** — parou de emitir resultado e
ficou pendurada. E, com ela pendurada, uma conexão nova pela porta de sessão era
recusada com `ECONNRESET` **antes mesmo do TLS**.

⛔ Isso não se parece com falta de conexão. Parece rede quebrada, ou banco fora
do ar — e foi diagnosticado como as duas coisas antes de ser diagnosticado como
o que é: a fila do pooler cheia, e `pool.connect()` esperando por vaga que não
vem.

### 2. A decisão, em duas metades

| onde | valor | por quê |
|---|---|---|
| `package.json` | `--test-concurrency=4` | teto de arquivos em voo, independente do número de núcleos da máquina |
| `tests/setup.mjs` | `YF_PG_POOL_MAX=1` | **um** pool por processo de teste |

Um pool por processo basta: dentro de um arquivo os casos rodam em sequência,
então a segunda e a terceira conexões nunca serviram para nada aqui — só
ocupavam vaga do arquivo vizinho.

⚠️ **Não confunda com o teto de PRODUÇÃO.** Lá o pool serve requisições
concorrentes na mesma instância, e 3 é o número certo. Quem manda em produção é
o default de `core/conexao.mjs`, e ele **não muda** por causa desta linha.

### 3. ⛔ Por que isto é DECISÃO, e não configuração acidental

Os dois números parecem afrouxamento de performance — o tipo de linha que
alguém remove numa limpeza, para "deixar a suíte usar a máquina toda". Removê-los
não deixa a suíte mais rápida: deixa-a **pendurada**, com um erro que fala de
rede.

E o custo de diagnosticar de novo já é conhecido, porque foi pago: o sintoma
aponta para o lugar errado, e a máquina onde ele aparece é a que tem mais
núcleos — isto é, quase nunca a de quem escreveu a mudança.

### 4. O que este ADR NÃO promete

Ele não elimina contenção: quatro arquivos ainda disputam o mesmo Postgres, e a
suíte de **desempenho** continua sendo a única que sofre de verdade com vizinho
(medido na Fase R — as outras 29 falhas daquele momento não eram interferência,
e rodar os quatro arquivos sozinhos deu as mesmas 29).

O que ele garante é que a disputa não vira **fila cheia**, que é a diferença
entre uma suíte lenta e uma suíte que não termina.

---

## ADR-0065 — Um schema de assinante que não existe resolve em `util`, em silêncio — e o vazamento deixa resíduo

**Data:** 25/08/2026 · **Estado:** aceito · **Decorre de:** ADR-0041 (isolamento
por schema) · **Origem:** achado B-4 da Fase Q, medido em 21/08/2026, e o achado
C-20 da Fase R, que mostrou o rastro.

### 1. ⛔ O defeito, e por que ele é o pior desta série

`abrir` monta `search_path = '<schema>, util, extensions'`. O Postgres **ignora
em silêncio** um schema que não existe no `search_path`: ele não avisa, não
lança, não registra. Todo nome sem qualificação passa a resolver no próximo da
lista — `util`.

Medido em 21/08/2026: `prepararTenant` de um slug **inexistente** devolveu
`versaoSchema: 2`, `migracoesAplicadas: []`, e `select count(*) from categorias`
respondeu **62**. Porque `util` tinha um schema de assinante inteiro dentro,
deixado por este mesmo defeito.

⛔ **O efeito é o colapso do ADR-0041:** *todo* assinante sem schema
compartilharia as MESMAS tabelas, lendo e escrevendo o dado um do outro, **sem um
único erro para denunciá-lo**. Não há mensagem, não há 500, não há linha de log.
O app funciona, e funciona errado.

### 2. A correção, em duas cintas

1. **`prepararBanco` RECUSA** um schema que não existe, com `ErroDeIntegridade` e
   a razão escrita. Faltar schema é defeito, e defeito tem de doer;
2. **`criarSeFaltar`** é a exceção, e ela é NOMEADA. Vale para os caminhos em que
   o schema de quem pagou e nunca apareceu nasce na primeira requisição — o
   resolvedor de subdomínio, e o assinante único do ADR-0067.

⛔ Há **dois portões** em `tests/banco.test.mjs`, e eles não podem ser
afrouxados. Afrouxá-los devolve o vazamento inteiro, e ele volta calado.

### 3. ⛔ O CAPÍTULO NOVO: o vazamento deixa RESÍDUO

Isto é o que a Fase R acrescentou, e é a parte que ninguém procurava.

Corrigir o vazamento **não desfaz o que ele escreveu**. Enquanto ele esteve
ativo, tudo o que deveria ter nascido no schema de um assinante nasceu em `util`
— e continuou lá depois da correção, invisível, porque nada compara um banco com
o que ele deveria ser.

O achado **C-20** encontrou **duas funções órfãs** em `util`, e só as encontrou
porque alguém comparou o banco de desenvolvimento com um banco limpo. Nenhum
teste as via: elas não quebravam nada, não apareciam em consulta nenhuma, e o
`search_path` já não passava por ali.

⚠️ **A lição operacional, e ela vale para qualquer vazamento de isolamento:**
depois de fechar o furo, *procure o rastro*. Um defeito de isolamento tem duas
metades — o caminho errado, e o que o caminho errado escreveu — e a segunda não
se conserta consertando a primeira.

### 4. O parente próximo, e por que ele mora aqui

O achado **C-7** é o mesmo tipo de mentira, por outro caminho: um `await`
faltando faz o Postgres **mentir sobre o schema**. `transacao()` guarda o cliente
emprestado num slot único do handle, e `set_config('search_path', …, true)` é
**local à transação**. Chamadas concorrentes sobre o mesmo handle disputam o
slot, e quem reusa o cliente depois do `commit` roda **sem `search_path`**.

O erro que sai é `relation "categorias" does not exist`, apontando para um schema
íntegro — e o defeito está num `await` esquecido, em outro arquivo, num teste que
já passou.

⛔ **As duas coisas juntas dão a regra:** neste app, `relation … does not exist`
quase nunca é sobre a relação. É sobre o `search_path`, e o `search_path` quase
nunca está onde se está olhando.

---

## ADR-0066 — Um comando não pode ter dois alvos

**Data:** 25/08/2026 · **Estado:** aceito · **Origem:** achado C-21 da Fase R,
um defeito de PRODUÇÃO.

### 1. O que aconteceu

`npm run banco:preparar` recebe o alvo por argumento — a URL do banco que se
quer preparar. Ele fazia duas coisas: o **bootstrap** (extensões e `util`) e as
**migrations**.

O bootstrap ia para o alvo escolhido. As migrations iam para o `DATABASE_URL` do
`.env`.

⛔ **Um comando, uma execução, DOIS BANCOS DIFERENTES.** Rodado contra produção,
ele criava as extensões em produção e aplicava as migrations em desenvolvimento
— e não dizia nada, porque as duas metades funcionaram.

### 2. A causa, e ela é banal

`abrir()` sem pool cai no `DATABASE_URL` do `.env`. A função de migração abria o
banco sem receber o pool do alvo, então ela pegava o default — que é o do
ambiente, não o do argumento.

⚠️ O default não estava errado. O que estava errado era **existir um default num
caminho onde o alvo já tinha sido escolhido**. Um valor de fallback é uma
resposta para "não me disseram qual"; aqui tinham dito, e ninguém repassou.

### 3. A regra

⛔ **Um comando que recebe o alvo numa variável não pode ter um passo que
pergunta o alvo a outra.**

Todo passo de um comando herda o alvo de quem o invocou, por parâmetro, até o
fim. Se um passo precisa abrir conexão, ele recebe a conexão — nunca a procura.

Há portão em `tests/npm-run.test.mjs`.

### 4. ⛔ A mesma regra, na forma de variável de ambiente

A Fase S encontrou o parente deste defeito em outro lugar, e a regra pegou:
`YF_ASSINANTE` e `YF_DOMINIO_ASSINANTES` declaradas **juntas** seriam dois alvos
para a mesma pergunta ("de quem é o banco que esta instância serve?"). O domínio
venceria, em silêncio, e o schema nomeado em `YF_ASSINANTE` nunca seria servido —
o operador leria a própria configuração e concluiria o contrário do que está
rodando.

`configHospedado` recusa subir com as duas. Ver ADR-0067 §3.

### 5. Por que a família toda cabe aqui

Este defeito é da mesma família de dois outros já registrados, e o que os une é
mais útil que cada um isolado:

- **C-21** (este): dois alvos, e o segundo passo não sabe do primeiro;
- **B-4 / ADR-0065**: um `search_path` que resolve noutro lugar em silêncio;
- **E-11** (Fase S): uma chave de configuração declarada, validada, documentada
  e **nunca lida** — o valor chegava ao deploy e não chegava ao contexto.

Nos três, **nada falha**. Cada metade funciona, e a costura entre elas é que não
existe. É por isso que nenhum deles apareceu em teste de unidade, e os três só
foram vistos quando alguém comparou o que o sistema fazia com o que ele dizia
fazer.

---

## ADR-0067 — `YF_ASSINANTE`: o modo de um assinante por processo passa a dizer QUEM

**Data:** 25/08/2026 · **Estado:** aceito · **Decorre de:** ADR-0040 (um
assinante por processo) e ADR-0060 (o banco vira schema) · **Origem:** achado
E-2 da Fase S, um defeito de PRODUÇÃO medido no preview em 25/08/2026 · **Decisão
do dono** em 25/08/2026, entre três opções apresentadas.

### 1. O buraco, e ele atravessou uma migração inteira

O ADR-0042 §7 registra que `YF_DOMINIO_ASSINANTES` é opt-in: *"ausente, o app
roda no modo de um assinante por processo do ADR-0040"*. Esse modo existia, era
logado na subida, e tinha teste.

O que ele **nunca teve**, depois do Postgres, foi uma forma de dizer **qual
schema servir**.

Em SQLite a pergunta não existia: um assinante por processo era um ARQUIVO, e o
caminho vinha de `YF_DIR_DADOS`. Quando o banco virou schema, a variável que
respondia "qual" morreu junto com o volume, e **nada tomou o lugar dela**.

O resultado: os dois entrypoints entregavam o handle do **registro** como se
fosse o banco do cliente. `ctx.db` passava a ser o schema que tem `assinantes`,
`admins` e `stripe_eventos` — e não tem `usuarios`, `contas` nem `transacoes`.

### 2. ⛔ O sintoma, e por que ele demorou duas fases para aparecer

A primeira coisa que `rotas.mjs` faz numa rota de API é `quantosUsuarios(ctx.db)`
— antes de `avaliar`, antes da autenticação. E `usuarios` não existe no registro:

```
error: relation "usuarios" does not exist
    at async quantosUsuarios (src/dominio/auth.mjs:272)
    at async manipular (src/http/rotas.mjs:583)
```

**500 em toda rota de dados**, com uma mensagem que fala de tabela e não de
configuração.

⚠️ Ele não apareceu antes porque o achado **C-24** o escondia por completo: o
adaptador do Vercel derrubava *toda* requisição com `ERR_INVALID_URL`, e nenhuma
chegava fundo o bastante para tocar no banco. Consertar o primeiro foi o que
tornou o segundo visível — e é por isso que *"o preview responde"* não é a mesma
coisa que *"o preview funciona"*.

⚠️ E a suíte inteira estava verde: as fixtures **sempre** preparam um tenant e
passam ELE. A suíte media um caminho que nenhum entrypoint percorria.

### 3. A decisão: `YF_ASSINANTE`, e EXATAMENTE UM dos dois modos

O dono escolheu, entre três opções, a **variável explícita**:

| | o quê | custo |
|---|---|---|
| **(a)** | **`YF_ASSINANTE` nomeando o schema — ESCOLHIDA** | uma linha de configuração; o log da subida passa a dizer QUEM a instância serve |
| (b) | derivar do registro (se há exatamente 1 assinante, é ele) | sem variável nova, mas mais código: recusar com 0 ou 2+, e o provisionamento passa a ter de criar o schema |
| (c) | não resolver — exigir sempre multi-assinante | precisaria de um domínio de verdade, que está fora do escopo desta fase |

`configHospedado` passou a exigir **exatamente um** dos dois modos:

- ⛔ **nenhum não é estado seguro, é estado quebrado.** O app sobe, o log diz que
  está tudo bem, e toda rota de dados responde 500. É a configuração PELA METADE
  que `core/modo.mjs` inteiro existe para recusar;
- ⛔ **os dois juntos é o ADR-0066 em forma de variável de ambiente.** Um alvo
  declarado em dois lugares, e o domínio venceria em silêncio.

### 4. O que fica de fora, e por quê

**A FORMA do slug não é conferida em `configHospedado`.** `FORMA_TENANT` mora em
`core/tenant.mjs`, que importa `ErroDeConfiguracao` de `core/modo.mjs`; trazê-la
para lá fecharia um ciclo `modo → tenant → modo` para comprar uma segunda opinião
sobre o que é um slug válido. Copiar o regex seria pior: duas listas para o mesmo
conjunto, e a segunda envelhecendo calada.

É a mesma divisão já feita com `DATABASE_URL`: a **presença** é assunto de
configuração, a **forma** é de quem usa o valor. Um slug malformado morre na
subida, em `validarTenant`, com uma mensagem melhor do que a que caberia ali.

### 5. ⛔ A migration roda só no boot que CRIA o schema

`prepararTenant` migra por default, e deixar assim contradiria o cabeçalho de
`api/proxy.mjs` em cheio — *"esta função não aplica migration"*. N instâncias
sobem num pico, todas tentam a mesma migration pendente, e o `insert into
_migrations` de duas colide na chave primária.

A pergunta *"o schema já existia?"* é feita antes, e a resposta decide:

- **não existia** → este boot o cria, e migra o que acabou de criar. Não há
  segunda instância disputando um schema que não existia até agora;
- **já existia** → não migra. `prepararBanco` ainda VERIFICA e recusa servir com
  `ErroDeIntegridade` (503) se houver pendência. Quem migra é passo de deploy.

⚠️ No `servidor-hospedado.mjs` a migration continua rodando na subida, e a
diferença não é inconsistência: é a **contagem de subidas**. Um processo sobe uma
vez, e migrar na subida serializa naturalmente.

### 6. A janela que sobra, declarada

A primeira requisição depois de um `YF_ASSINANTE` novo paga pela criação do
schema, e uma segunda instância subindo em paralelo pode ver o schema existindo
com as migrations em voo — e responder 500. Medido uma vez em 25/08/2026;
estabilizou nas três chamadas seguintes.

É a mesma corrida que o modo multi-assinante já aceita por decisão (ADR-0065 §2),
e a janela é de **um boot por assinante novo**. Fica registrada, e não escondida:
quem vir esse 500 na estreia de um assinante saberá que é isto, e não outra coisa.

## ADR-0068 — Cadastro e cortesia no mesmo domínio do Vercel

**Decisão de 03/12/2026.** A origem HTTPS configurada em `YF_URL_CADASTRO`
serve a entrada pública, os planos do Stripe e um teste inicial de 14 dias
sem cartão. Cada titular continua associado a um schema. A API do titular
recebe o identificador no caminho, exige sessão vinculada ao mesmo assinante
e limita o cookie de renovação ao caminho de autenticação daquele titular.

O navegador vai para o Stripe Checkout. Um cookie protegido associa a
sessão de Checkout ao navegador que a iniciou. O webhook valida a assinatura,
o ambiente e o preço configurado. O cadastro conclui depois do vínculo da
assinatura no registro. As chaves de teste e produção são restritas e distintas.

A cortesia administrativa tem prazo próprio e conserva o estado do Stripe.
O painel registra concessão, extensão e revogação na trilha existente. A
suspensão continua prevalecendo.

Os modos anteriores continuam disponíveis quando a origem de cadastro está
ausente. O Preview do Stripe usa um alias próprio para preservar o acesso ao
Preview legado.

## ADR-0069 — Vínculo do Telegram, prévia de comprovantes e OCR no servidor

**Data** 03/12/2026 · **Estado** aceito para a etapa 2

O domínio do webhook continua sendo o da plataforma. O segredo da Bot API
autentica a entrega. Um convite aleatório de uso único e validade de cinco
minutos vincula o chat privado à sessão do titular. O registro resolve o
assinante pelo identificador cego do chat. Ele cifra o titular, a geração do
vínculo, a expiração e a preferência de IA. A relação referencia o assinante
dentro do registro, com RLS forçada. O webhook usa o schema resolvido para a
mensagem e para o lançamento. O titular pode revogar o vínculo pelo app.

O parser da caixa de entrada interpreta texto. O leitor de faturas recebe
linhas de texto do PDF ou do OCR local. A caixa de entrada cifrada guarda a
prévia e a referência ao anexo. Escritas financeiras usam a confirmação da
caixa de entrada ou a transação de importação de lote. O reenvio de bytes
idênticos ou de texto com a mesma grafia no mesmo dia encontra a prévia
existente no mesmo chat. Compras idênticas em posições distintas da mesma
fatura continuam sendo compras distintas.

O OCR em português roda na função Node.js. Este ADR amplia a lista de
dependências diretas para `tesseract.js`, `@tesseract.js-data/por`,
`pdfjs-dist` e `@napi-rs/canvas`, com versões fixas e lockfile. O Tesseract
usa seu modelo em português embalado no deploy. O PDF.js e o Canvas
rasterizam a página que precisa de OCR. O frontend continua usando os
módulos do próprio app.

OCR local é o padrão. Uma eventual rota multimodal em produção exige
opt-in do titular, modelo `:free` explicitamente configurado e roteamento
com parâmetros obrigatórios, coleta negada e retenção zero. O OpenRouter
é o único destino novo no código executado pelo app. O cliente da NVIDIA
fica no ensaio de bancada com imagens sintéticas. Os resultados e a
validação da liberação constam em `docs/ETAPA-2-IA-TELEGRAM.md`.



## ADR-0070 — WhatsApp e Instagram usam a entrada do assistente

**Decisão.** Dois callbacks recebem o desafio em GET e as mensagens em POST.
Entram nas listas de exceção de sessão e de Origin, com roteamento antes da
resolução por Host. A verificação compara o token do desafio em tempo
constante. A entrega exige HMAC-SHA256 sobre os bytes recebidos, o objeto e
a conta esperada em cada canal. O WhatsApp também exige WABA, número da
Cloud API e lista de destinatários de teste. As rotas de convite e revogação
continuam exigindo sessão, assinante ativo e Origin.

Cada vínculo usa um convite de cinco minutos e uma chave HMAC por canal,
conta da Meta e remetente. O registro cifra os dados do vínculo e guarda
apenas metadados técnicos das entregas. Uma reserva com expiração protege
a execução concorrente. A situação da resposta permite retomar falhas
depois da gravação sem baixar o anexo de novo. O app usa a mesma caixa de
entrada e a mesma transação de confirmação do Telegram.

O transporte baixa mídias em HTTPS apenas de hosts da Meta aceitos pelo
adaptador, sem seguir redirecionamentos e com limite durante a leitura.
A prévia exige revisão. A confirmação grava no schema do assinante. O OCR
dos novos canais permanece local.

A aplicação com os canais desligados pode iniciar antes das duas migrations
aditivas desta etapa. Os demais requisitos de integridade permanecem
obrigatórios. O boot exige a migration do registro para qualquer canal ativo
e a do tenant quando o Instagram está ativo. O deploy desativado é a opção
de reversão depois do corte.
Mais detalhes em [Etapa 4](ETAPA-4-WHATSAPP-INSTAGRAM.md).

## Adendo de execução — 07/12/2026, A7-04 e A5-02/A5-03

Na revisão de lançamento autorizada nesta execução, a correção do A7-04 mantém
a reserva de `update_id` antes do trabalho, como no ADR-0063 §3, mas confirma
reserva, efeito e desfecho na mesma transação. Falha de banco ou interrupção
anterior ao commit libera a reentrega; conteúdo inválido continua tendo desfecho
terminal. Isso substitui a justificativa de persistir a reserva separadamente.

A correção dos A5-02 e A5-03 aplica também ao adaptador antigo de imagens a
prévia estruturada do ADR-0069. Valor ilegível permanece nulo; estabelecimento
não controla valor, data, sentido, parcelas ou conta. A legenda pode indicar a
conta e a leitura de imagem exige confirmação. O texto gerado deixa de ser
reinterpretado como instrução financeira; o lançamento continua pela confirmação
normal de `entrada.mjs`. Nenhum provedor externo foi ativado e nenhuma cobrança
ou mensagem real integrou os testes. As decisões históricas permanecem acima;
as provas estão em [Telegram e IA](evidencias/lancamento-2026-12-07/telegram-ia.md).

## ADR-0071 — Ocorrências iguais na importação exigem revisão explícita

**Data** 07/12/2026 · **Estado** aceito na retomada do lançamento (D-7)

Compras legítimas podem ter conta, data, valor e descrição iguais. A prévia
preserva todas as linhas. Sem identificador bancário, uma ocorrência adicional
no mesmo arquivo ou a sobreposição entre arquivos pede uma decisão explícita:
compra distinta ou repetição. A linha pendente não pode ser selecionada nem
confirmada; marcar todas conserva essa restrição. Uma compra distinta recebe
identidade determinística pela posição entre ocorrências iguais no documento;
quando a distinção é entre documentos, a identidade inclui o hash dos bytes do
arquivo e a ocorrência. A revisão é revalidada na transação de confirmação.

O FITID continua preferido, combinado com os campos e a origem, pois há bancos
que reutilizam identificadores genéricos para movimentos diferentes. FITIDs
diferentes preservam compras iguais; repetir a mesma identidade bancária não
pode ser convertido em nova compra pela revisão. Reenviar os mesmos bytes
identifica as ocorrências já gravadas, inclusive após seleção parcial. Entre
arquivos sem identificador suficiente, a revisão conservadora impede escolher
silenciosamente entre repetição e compra nova. Uma linha descartada não cria
lançamento nem prova que outro documento representa a mesma compra.

Permanecem a trava por conta na confirmação, a unicidade por identidade, a
revalidação contra gravações concorrentes e os limites de upload e leitura.
Nenhuma migration é necessária. As regressões incluem compras iguais, seleção
parcial, sobreposição, FITID, concorrência e formatos bancários. Evidência em
[Importação de ocorrências](evidencias/lancamento-2026-12-07/importacao-ocorrencias.md).

## ADR-0072 — Direitos autenticados separados do acesso financeiro

**Decisão do titular em 07/12/2026, durante o fechamento de A8-09.** Inadimplência,
licença vencida e cancelamento não retiram do titular autenticado os caminhos de
exportação e exclusão. O uso financeiro continua sujeito ao entitlement. A
exclusão de cancelado deixa de exigir atendimento manual, substituindo nesse
ponto o ADR-0047 §3. Continuam obrigatórios sessão ativa, vínculo ao tenant,
Origin, frase de confirmação, identificação da conta e cancelamento confirmado
no Stripe antes de apagar; uma falha remota preserva a conta.

A suspensão de segurança continua bloqueando acesso direto ao conteúdo e à
exclusão. O titular autenticado pode registrar internamente um pedido de cópia ou
exclusão. O registro contém protocolo aleatório, tipo e estado, identificadores
do titular e da conta, hash da família da sessão, referência da suspensão e datas.
Não contém texto livre, e-mail, token ou conteúdo financeiro. A migration
`registro/009-solicitacoes-direitos.sql` cifra os dados de atendimento e aplica
RLS forçada e view com `security_invoker`; o vínculo à conta tem exclusão em
cascata. O protocolo é identificador de acompanhamento, nunca credencial.

O operador autenticado vê a fila no próprio painel, analisa a legitimidade e
autoriza ou recusa. A decisão e sua trilha fazem commit juntas. A autorização vale
somente para a sessão solicitante e a suspensão referenciada: outra sessão ou
uma nova suspensão não a herda. Ela não altera licença, estado da assinatura,
suspensão ou sessões. A cópia pode ser repetida na mesma sessão se a resposta se
perder. A exclusão autorizada ainda exige a confirmação do titular e segue o
cancelamento remoto e a exclusão atômica existentes. A retenção já vencida de
conta cancelada continua impedindo a exportação; este ADR não a prorroga.

As rotas de direitos têm conjunto explícito por método e caminho, sem ingressar
na allowlist pública. O legado de exportação de cancelados também recusa conta
suspensa, evitando um atalho de acesso. Exportação, suspensão, reativação e
exclusão coordenam o ciclo do tenant; registro e tenant não retêm a mesma conexão
do runtime durante o trabalho, preservando a execução com pool de uma conexão.
Antes da entrega, a exportação revalida estado, autorização e sessão. Resolução
administrativa obtém lock de assinante antes de pedido, na ordem da cascata de
exclusão.

Esse canal é atendimento interno para quem tem sessão válida; não constitui
prova de identidade fora dela, canal de recuperação de acesso perdido, nomeação
de encarregado, endereço jurídico, prazo humano de resposta ou notificação
externa. Nada disso foi inventado. O procedimento e as provas sintéticas estão
em [Direitos do titular](DIREITOS-DO-TITULAR.md) e na
[evidência de A8-09](evidencias/lancamento-2026-12-07/direitos-assinante.md).
