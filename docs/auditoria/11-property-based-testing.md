# A.11: property-based-testing

**Data:** 30/09/2026 · **Skill:** `property-based-testing` · **Alvo:**
`src/core/money.mjs`, `src/core/datas.mjs`, `src/dominio/faturas.mjs` (calendário
do cartão), `src/dominio/interpretar.mjs`, `src/importadores/{csv,ofx,dedupe}.mjs`,
`src/dominio/importacao.mjs` (prévia e confirmação), `src/web/formato.js`

**Método:** a skill manda afirmar a propriedade mais forte que o código admite
(roundtrip e oráculo acima de invariante, invariante acima de "não quebra"), pôr
as restrições no gerador e não em filtro, e fixar as bordas conhecidas. Adaptado
à decisão **D-1** do dono: **sem biblioteca**. O gerador é um PRNG `mulberry32`
com semente fixa (`20260930`), escrito em `tests/propriedades.test.mjs` sobre
`node:test`. Sem encolhimento automático: os contraexemplos abaixo foram
reduzidos à mão.

Duas fases: uma **exploração** no scratchpad (cerca de 20.000 casos por
propriedade, mais o calendário inteiro de 1900 a 2100) para caçar contraexemplo,
e depois a **suíte** no repositório, só com o que passou.

**Sobre `parcelamentos.mjs` e `invariantes.mjs`:** as funções exportadas são
todas `async` sobre o banco. A propriedade "a soma das parcelas é o total" mora
em `ratear` (`src/core/money.mjs:295`), que é quem `parcelamentos.criar` e
`parcelar` chamam; ela é medida lá. `invariantes.verificar` é um verificador de
regra sobre o banco inteiro, sem forma algébrica a afirmar por gerador: fica para
teste de exemplo, que ele já tem.

## Resumo

| severidade | quantos |
|---|---|
| Crítica | 0 |
| Alta | 1 |
| Média | 1 |
| Baixa | 1 |

## A suíte que entrou: `tests/propriedades.test.mjs`, 14 propriedades

| # | propriedade | forma | casos |
|---|---|---|---|
| 1 | `ratear`: soma = total; espalhamento ≤ 1 centavo; resíduo nas últimas | invariante | 20.000 |
| 2 | `ratear` do navegador = `ratear` do servidor | oráculo | 20.000 |
| 3 | `paraCentavos(formatarBRL(c)) === c`, e `semSimbolo` idem em módulo | roundtrip | 20.000 |
| 4 | navegador: `paraCentavos(paraCampo(c)) === c` | roundtrip | 20.000 |
| 5 | `valorOfx` do `TRNAMT` com ponto devolve os centavos exatos | roundtrip | 20.000 |
| 6 | `interpretar(formatarBRL(x))` devolve `x` como saída | roundtrip | 20.000 |
| 7 | `deBR(formatarBR(d)) === d`, e `lerData` do CSV concorda | roundtrip + oráculo | 20.000 |
| 8 | `diffDias(d, somarDias(d, k)) === k` | inverso | 20.000 |
| 9 | `dataOfx` lê os oito dígitos e ignora hora e fuso | invariante | 20.000 |
| 10 | mês de referência: `+n` e `−n` voltam ao mesmo mês; navegador concorda | inverso + oráculo | 20.000 |
| 11 | fechamento da fatura: no próprio mês, no dia pedido ou no último dia | invariante | 5 anos × 12 meses × 31 dias |
| 12 | compra até o fechamento cai no mês; depois, no seguinte | invariante | idem, × cada dia do mês |
| 13 | dedupe: caixa, acento e espaço não mudam a identidade; o valor muda | invariante | 5.000 |
| 14 | importar o mesmo extrato duas vezes = importar uma vez (banco real) | idempotência | 6 extratos |

Os anos do calendário (1900, 2000, 2024, 2026, 2100) cobrem os quatro tipos de
fevereiro do calendário gregoriano, então os doze meses dão todo mês de 28, 29, 30
e 31 dias.

> ⚠️ **Corrigido pelo A.12 (achado A12-209 em `12-test-guard.md`):** as
> propriedades 11 e 12 tiram a duração do mês de `datas.ultimoDiaDoMes`, que é
> a mesma expressão do código sob teste. Elas provam que o calendário do cartão
> é coerente com `ultimoDiaDoMes`, e **não** que `ultimoDiaDoMes` está certo:
> junho sabotado com 31 dias passa nas duas. A frase acima vale para os meses
> que o gerador visita, não para a duração deles. O oráculo independente (tabela
> literal das doze durações) é a correção proposta lá. A propriedade 13 tem a asserção recíproca (o valor muda o hash) porque
sem ela um hash constante passaria.

**Evidência:**

```
$ node --import=./tests/setup.mjs --test tests/propriedades.test.mjs
✔ PROP ratear: a soma das parcelas é o total, para qualquer total e qualquer número de parcelas (162.1356ms)
✔ PROP ratear: a prévia do navegador dá os MESMOS centavos que o servidor grava (154.6959ms)
✔ PROP paraCentavos(formatarBRL(c)) === c em toda a faixa do teto (166.9042ms)
✔ PROP navegador: paraCentavos(paraCampo(c)) === c — editar um lançamento não muda o valor (79.9748ms)
✔ PROP OFX: valorOfx do TRNAMT com ponto decimal devolve os centavos exatos (47.3206ms)
✔ PROP assistente: interpretar(formatarBRL(x)) devolve x como saída (183.4672ms)
✔ PROP datas: deBR(formatarBR(d)) === d, e o leitor de CSV lê a mesma data (132.9807ms)
✔ PROP datas: diffDias(d, somarDias(d, k)) === k (137.1784ms)
✔ PROP OFX: dataOfx lê os oito primeiros dígitos e ignora hora e fuso (62.1924ms)
✔ PROP mês de referência: somar n e depois −n volta ao mesmo mês, e o navegador concorda (172.5822ms)
✔ PROP fatura: o fechamento cai no próprio mês, no dia pedido ou no último dia quando o mês é curto (9.8473ms)
✔ PROP fatura: toda compra do mês cai na fatura do mês até o fechamento, e na seguinte depois dele (431.6734ms)
✔ PROP dedupe: caixa, acento e espaço não mudam a identidade de um lançamento (118.3553ms)
✔ PROP importação: importar o mesmo extrato duas vezes deixa o banco como importar uma vez (9941.516ms)
ℹ tests 14
ℹ pass 14
ℹ fail 0
ℹ duration_ms 22347.6214
```

## Achados

### A11-01: um extrato com duas compras idênticas no mesmo dia não importa nada, e a mensagem diz que o lançamento "já existe"
- **Skill de origem:** property-based-testing
- **Onde:** `src/dominio/importacao.mjs:429` (o filtro de `confirmar`), com `src/dominio/importacao.mjs:305` (a cópia marcada `duplicada` no lote) e `src/web/telas.js:1696`
- **Severidade:** Alta
- **Cenário de falha:** o titular sobe o extrato do mês, que tem duas corridas de
  R$ 15,00 no mesmo dia com a mesma descrição (caso comum em transporte por
  aplicativo, estacionamento, pedágio). A prévia marca a primeira como `nova` e a
  segunda como `duplicada` ("linha repetida dentro do próprio lote"). A tela
  aceita por padrão os hashes das `nova`. Mas as duas linhas têm o **mesmo hash**,
  e `confirmar` filtra os itens por hash (`itens.filter((i) => aceitos.has(i.hash_dedupe))`),
  então tenta inserir as duas. A segunda viola a unicidade de `hash_dedupe`, e o
  lote inteiro volta atrás com 409: *"o lançamento de 2026-08-03 (UBER SINTETICO)
  já existe nesta conta. Nada foi importado."* Nenhuma linha do mês entra, e a
  mensagem aponta para o lançamento errado (ele não existe; ele está repetido no
  arquivo). Desmarcar a linha também não resolve: tira as duas cópias.
- **Prova:** achado pela propriedade 14 na primeira rodada (extrato sintético com
  15% de linhas repetidas) e reduzido ao caso mínimo, contra o Postgres de
  desenvolvimento reativado:

  ```
  CSV: 03/08/2026;UBER SINTETICO;-15,00  (duas vezes)
  situacoes: [ 'nova', 'duplicada' ] hashes iguais: true
  confirmar -> 409 o lançamento de 2026-08-03 (UBER SINTETICO) já existe nesta conta. Nada foi importado.
  transacoes na conta: 0
  ```

  O caminho real é o da tela: `src/web/telas.js:1696` monta `aceitos` com os
  hashes das `nova` e `src/web/telas.js:1785` os envia em `hashes_aceitos`.
- **Correção proposta:** `confirmar` grava no máximo um item por hash e só os
  itens cuja `situacao` não é `duplicada` (ou identifica o item por índice e não
  por hash). Separado disso, e **decisão do dono**: a segunda corrida legítima
  hoje não tem como entrar pela importação, porque o hash por campos a declara
  duplicada. O `nonce` que resolve isso no lançamento manual (`src/importadores/dedupe.mjs:44`)
  não vale para importação, de propósito. Uma saída é pôr a ordem de ocorrência
  dentro do arquivo no hash (a 2ª "UBER 15,00 em 03/08" do mesmo extrato é outra
  identidade), o que mantém a reimportação idempotente.
- **Conflita com ADR?** não. A parte do `nonce` toca a pendência 4 do README
  ("se o Nubank puser identificador volátil na descrição, a mesma compra vira
  duas") pelo lado oposto, e por isso fica como decisão do dono.
- **Status:** aberto

### A11-02: o valor digitado com "R$" e sem ponto de milhar perde os dígitos depois do terceiro
- **Skill de origem:** property-based-testing (é a mesma causa-raiz do A5-01 do `llm-prompt-injection`, por outra porta)
- **Onde:** `src/dominio/interpretar.mjs:84` (a primeira alternativa da primeira regex de `acharValor`)
- **Severidade:** Média neste relatório; a triagem do A.13 decide junto com o A5-01
- **Cenário de falha:** o titular manda no Telegram *"aluguel R$ 1250"* ou
  *"mercado R$ 1000,00"*. A primeira alternativa, `\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?`,
  casa só os três primeiros dígitos e a regex para ali, porque a alternação aceita
  o primeiro ramo que casa. O lançamento proposto é de R$ 125,00 e de R$ 100,00.
  Com uma data na frase (*"ontem"*, *"05/08"*), a confiança chega a 85 e, com
  `assistente_lancar_direto` ligado, o valor errado é lançado sem conferência. O
  A5-01 mostrou o mesmo defeito na leitura de comprovante por IA; este mostra que
  o texto digitado, a porta principal do assistente, também passa por ele.
- **Prova:** propriedade explorada `interpretar("mercado " + "R$ " + reais sem milhar) === −c`:
  6.921 falhas em 20.000 casos. Casos mínimos:

  ```
  "uber R$ 1000"        -> -10000   (R$ 100,00)  confiança 70
  "mercado R$ 1000,00"  -> -10000   (R$ 100,00)  confiança 70
  "aluguel R$ 1250"     -> -12500   (R$ 125,00)  confiança 70
  "mercado R$ 1.000,00" -> -100000  (correto)
  "mercado 1000,00"     -> -100000  (correto: sem "R$" cai na 3ª regex)
  ```

  Com o ponto de milhar (a forma de `formatarBRL`), a propriedade passa: é a
  número 6 da suíte.
- **Correção proposta:** inverter as alternativas da primeira regex (ou ancorar a
  primeira com `(?![\d])` depois do grupo) para que `R$ 1250` case inteiro; a
  mesma correção fecha o A5-01. O teste vermelho é esta propriedade.
- **Conflita com ADR?** não.
- **Status:** aberto

### A11-03: com vencimento maior que o fechamento num mês curto, a fatura vence no dia em que fecha
- **Skill de origem:** property-based-testing
- **Onde:** `src/dominio/faturas.mjs:119-124` (`dataDeVencimento`)
- **Severidade:** Baixa
- **Cenário de falha:** cartão configurado para fechar dia 30 e vencer dia 31. Em
  abril, os dois dias saturam em 30: fechamento 30/04/2026 e vencimento
  30/04/2026, zero dias para pagar. Em fevereiro, fechar 29 e vencer 30 dá
  28/02 e 28/02. A regra da função decide o mês do vencimento comparando os
  **dias configurados** (`diaVencimento > diaFechamento` → mesmo mês), e não as
  **datas efetivas** depois da saturação. O efeito é a data de vencimento exibida
  e a projeção caírem no dia do fechamento.
- **Prova:** propriedade explorada "vencimento depois do fechamento", sobre o
  calendário de 1900 a 2100: 146 falhas, todas com o dia de fechamento maior ou
  igual ao último dia do mês. Casos mínimos:

  ```
  dataDeFechamento('2026-04', 30) = 2026-04-30   dataDeVencimento('2026-04', 30, 31) = 2026-04-30
  dataDeFechamento('2026-02', 29) = 2026-02-28   dataDeVencimento('2026-02', 29, 30) = 2026-02-28
  ```

- **Correção proposta:** quando a data de vencimento saturada não for posterior à
  de fechamento saturada, empurrar o vencimento para o mês seguinte. Configuração
  rara (fechar no fim do mês e vencer um ou dois dias depois), por isso Baixa.
- **Conflita com ADR?** não.
- **Status:** aberto

## Já conhecido (não conta como achado novo)

- A5-01 (`05-llm-prompt-injection.md`): a leitura por IA escreve `R$ 1234,56` sem
  milhar e `acharValor` fica com `123`. O A11-02 é a mesma causa por outra porta.
- A9-02 a A9-05 (`09-node.md`): os parsers de OFX, PDF e CSV com entrada hostil.
  A exploração daqui não procurou lentidão; as propriedades de `valorOfx`,
  `dataOfx` e `lerData` são sobre valor, e passaram.
- A4-03 (`04-offensive-business-logic.md`): a importação aceita valor acima do
  teto. As propriedades daqui geram valores dentro do teto, de propósito, e não
  medem a recusa.

## Verificado e correto

- `ratear` fecha exato, espalha o resíduo em no máximo um centavo e o põe nas
  últimas parcelas (ADR-0004), em toda a faixa de ±R$ 10 milhões e de 1 a 120
  parcelas (`src/core/money.mjs:295`).
- A prévia do formulário e o servidor produzem os mesmos centavos
  (`src/web/formato.js:189` contra `src/core/money.mjs:295`).
- `formatarBRL`/`paraCentavos` e `paraCampo`/`paraCentavos` do navegador são
  inversos em toda a faixa do teto: formatar e reler nunca cria nem destrói
  centavo.
- `valorOfx` e `dataOfx` leem exato; `lerData` concorda com `formatarBR`.
- O calendário do cartão acerta fechamento e competência da compra em todo mês de
  28, 29, 30 e 31 dias, inclusive fevereiro de 1900, 2000 e 2100.
- Reimportar o mesmo extrato (sem linha repetida dentro dele) não grava nada, e
  aceitar tudo na segunda vez é recusado com 409 sem gravar metade.

## Não verificado

- **Propriedades de lentidão dos parsers:** estão no A.9, medidas lá.
- **Extrato OFX e PDF na propriedade de importação:** só CSV foi gerado. O dedupe
  do OFX usa `FITID`, que é outro ramo de `hashDedupe`.
- **Mais de 6 extratos contra o banco:** cada caso custa dezenas de idas de rede
  até `sa-east-1`; o crédito de burst da instância grátis é o limite (memória do
  projeto).
