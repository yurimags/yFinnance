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
