# Prompt — converter o yFinnance numa planilha Excel

> **Como usar:** entregue este arquivo inteiro a um assistente capaz de gerar
> `.xlsx` (ou siga-o à mão). Ele é auto-contido: descreve o modelo de dados, as
> regras financeiras, as fórmulas e a identidade visual sem depender de acesso
> ao código do app.

---

## 1. O que construir

Uma pasta de trabalho `.xlsx` chamada **yFinnance.xlsx**: um controle financeiro
pessoal completo, para uma pessoa, em português do Brasil, moeda BRL, fuso
`America/Sao_Paulo`.

Ela substitui um app web que já existe. **Traga o controle financeiro inteiro.
Deixe de fora**, porque não faz sentido numa planilha: assistente de Telegram,
leitura de nota por IA, login com senha, API HTTP, importador de OFX/PDF e log
de auditoria. Importação por **colar CSV** fica.

O resultado tem de ser usável por alguém que **não sabe Excel**: quem abre digita
em áreas claramente marcadas, e tudo mais se calcula sozinho.

---

## 2. As 10 regras financeiras — inegociáveis

São elas que separam um controle correto de um errado. Se alguma fórmula
conflitar com uma regra, a regra vence.

| # | Regra | Como se manifesta na planilha |
|---:|---|---|
| 1 | **Dinheiro nunca perde centavo.** Toda divisão fecha exata | o rateio de parcelas usa a fórmula da §7.3, que joga o resíduo na última parcela |
| 2 | **Transferência entre contas não é receita nem despesa** | coluna `NoResultado` = 0; some do saldo de uma conta e entra na outra |
| 3 | **Pagamento de fatura NÃO é despesa** | a despesa foi a compra. Pagar a fatura só move dinheiro da conta para o cartão. `NoResultado` = 0 |
| 4 | **Competência vs. caixa**, com o regime sempre visível na tela | célula única `Regime` controla toda a planilha; o cabeçalho do Painel imprime qual está ativo |
| 5 | **Parcelamento: cada parcela é despesa do mês dela** | 10× de R$ 300 não é R$ 3.000 em janeiro; é R$ 300 em cada um dos 10 meses |
| 6 | **Compra internacional guarda cotação e IOF separados** | colunas próprias, nunca fundidas no valor |
| 7 | **Estorno reduz a despesa; não é receita** | coluna `EstornoDe` aponta para a linha estornada |
| 8 | **Datas são texto `AAAA-MM-DD` na origem**, e datas de verdade no cálculo | evita o fuso comer um dia |
| 9 | **Nenhum total sai de outro total** | todo total é `SOMASES` sobre os lançamentos, nunca soma de subtotais |
| 10 | **Conferência contra o extrato** | aba `Conferência`: você digita o saldo do extrato numa data e a planilha mostra a diferença |

> A regra 3 é a fonte nº 1 de erro em controle financeiro caseiro. Teste
> obrigatório: **registrar o pagamento da fatura não pode mudar o total de
> despesas do mês.**

---

## 3. Sinais e convenções

- **Valor negativo = saída. Positivo = entrada.** Uma coluna só, `Valor`, com
  sinal. Nunca duas colunas "débito/crédito".
- Datas nas tabelas de entrada: formato de data real do Excel, exibidas como
  `dd/mm/aaaa`.
- Mês de referência: texto `AAAA-MM` (ex.: `2026-08`), porque ordena
  alfabeticamente igual à ordem cronológica.
- Percentuais como número (0,42), formatados como `0,0%`.

---

## 4. Estrutura de abas

Sete abas visíveis, na ordem, mais duas ocultas de apoio.

| Aba | Papel | Quem escreve |
|---|---|---|
| **Painel** | visão do mês: KPIs, gráficos, alertas | ninguém — só fórmula |
| **Lançamentos** | a tabela central | você |
| **Cartões** | faturas, parcelamentos | você (parcelamentos) |
| **Recorrências** | salário/renda e assinaturas | você |
| **Orçamento** | teto por categoria e mês | você |
| **Relatórios** | 8 análises com seletor | ninguém |
| **Projeção** | fluxo de caixa de 12 meses | ninguém |
| `_Cadastros` (oculta) | contas, categorias, listas | você, raramente |
| `_Calc` (oculta) | colunas auxiliares e o calendário | ninguém |

Use **Tabelas do Excel** (Inserir → Tabela) em todas as áreas de dados, com
nomes: `tblLancamentos`, `tblContas`, `tblCategorias`, `tblRecorrencias`,
`tblOrcamento`, `tblParcelamentos`. Fórmulas devem referenciar
`tblLancamentos[Valor]`, nunca `C2:C5000` — assim a planilha cresce sozinha.

---

## 5. Modelo de dados

### 5.1 `_Cadastros` → `tblContas`

| Coluna | Tipo | Notas |
|---|---|---|
| `Conta` | texto | único. Ex.: "Nubank Conta" |
| `Tipo` | lista | `Conta corrente` · `Cartão de crédito` · `Dinheiro` · `Investimento` · `Poupança` · `Outro` |
| `SaldoInicial` | moeda | saldo no dia em que você começou a controlar |
| `DataSaldoInicial` | data | |
| `DiaFechamento` | inteiro 1–31 | **só** para cartão |
| `DiaVencimento` | inteiro 1–31 | **só** para cartão |
| `Limite` | moeda | só cartão |
| `Arquivada` | Sim/Não | arquivada some das listas, mantém o histórico |

Validação obrigatória: cartão de crédito **exige** `DiaFechamento` e
`DiaVencimento`; conta que não é cartão não pode tê-los. Sem isso não há como
montar fatura nenhuma.

### 5.2 `_Cadastros` → `tblCategorias`

Hierarquia de **dois níveis, nunca três**. Colunas: `Categoria`, `Pai` (vazio
para as de primeiro nível), `Tipo` (`Despesa` · `Receita` · `Transferência` ·
`Investimento`), `Essencial` (Sim/Não), `Sistema` (Sim/Não).

Semear com estas, que são o plano de contas do app (as quatro marcadas
`Sistema` não podem ser apagadas — as regras 2, 3 e 10 dependem delas):

- **Sistema:** `Transferência entre contas`, `Pagamento de fatura`,
  `Ajuste de saldo`, `Não categorizado`
- **Alimentação** › Mercado · Restaurante · Delivery · Padaria / Feira · Café / Lanche
- **Moradia** › Aluguel · Condomínio · Energia · Água · Gás · Internet · IPTU · Manutenção
- **Transporte** › Aplicativo de transporte · Combustível · Transporte público · Estacionamento · Manutenção do veículo · IPVA / Licenciamento · Seguro do veículo
- **Saúde** › Plano de saúde · Farmácia · Consulta / Exame · Terapia · Dentista · Academia
- **Pessoais** › Vestuário · Cuidados pessoais · Presentes · Doações · Pix pessoais · Família · Compras online
- **Lazer** › Streaming · Cinema / Show · Hobbies · Viagem · Bar
- **Educação**, **Pets**, **Impostos**, **Assinaturas e software**
- **Serviços e taxas** › Tarifa bancária · Juros e multa · IOF · Anuidade de cartão
- **Receitas** › Salário · Freelance / PJ · Rendimentos · Reembolso · Venda · Presente recebido · Outras receitas
- **Investimentos**

Marcar como `Essencial = Sim`: Moradia inteira, Mercado, Saúde inteira,
Transporte público, Educação, Impostos.

### 5.3 `Lançamentos` → `tblLancamentos`

A tabela central. Colunas **digitadas**:

`Data` · `Descrição` · `Valor` · `Conta` · `Categoria` · `Método` ·
`DataCaixa` · `Conciliado` · `Observação` · `ParcelamentoID` · `ParcelaN` ·
`ParcelaDe` · `EstornoDe` · `RecorrênciaID` · `MoedaOriginal` · `ValorOriginal` ·
`Cotação` · `IOF`

`Método`: lista com `Pix` · `Débito` · `Crédito` · `Boleto` · `TED` ·
`Dinheiro` · `Transferência interna`.

Colunas **calculadas** (fórmula, protegidas contra edição):

```excel
[@Mês]           =TEXTO([@Data];"aaaa-mm")

[@DataEfetiva]   =SE(Regime="Caixa"; SE([@DataCaixa]<>""; [@DataCaixa]; [@Data]); [@Data])

[@MêsEfetivo]    =TEXTO([@DataEfetiva];"aaaa-mm")

[@NoResultado]   =SE(OU([@Método]="Transferência interna";
                        [@Categoria]="Transferência entre contas";
                        [@Categoria]="Pagamento de fatura";
                        [@Categoria]="Ajuste de saldo"); 0; 1)

[@CategoriaPai]  =SEERRO(SE(PROCX([@Categoria];tblCategorias[Categoria];tblCategorias[Pai];"")="";
                        [@Categoria];
                        PROCX([@Categoria];tblCategorias[Categoria];tblCategorias[Pai]));"Não categorizado")

[@Essencial]     =SEERRO(PROCX([@Categoria];tblCategorias[Categoria];tblCategorias[Essencial]);"Não")

[@MêsFatura]     =SE(PROCX([@Conta];tblContas[Conta];tblContas[Tipo])<>"Cartão de crédito"; "";
                     SE(DIA([@Data])<=PROCX([@Conta];tblContas[Conta];tblContas[DiaFechamento]);
                        TEXTO([@Data];"aaaa-mm");
                        TEXTO(FIMMÊS([@Data];0)+1;"aaaa-mm")))
```

> `[@MêsFatura]` é a **regra 5 do cartão**: a compra entra na fatura do mês em
> que ela fecha. Comprou dia 22 com fechamento dia 20 → cai na fatura do mês
> seguinte. Errar isto joga a despesa no mês errado e o mês "fecha" errado.

**Validação de dados** em `Conta` e `Categoria`: lista vinda de `tblContas` /
`tblCategorias`, com "Ignorar em branco" desligado. **Formatação condicional:**
linha inteira em cinza-claro quando `NoResultado = 0` (transferência e
pagamento de fatura não são gasto, e a cor diz isso antes da leitura).

### 5.4 `Recorrências` → `tblRecorrencias`

Uma tabela só para salário **e** assinaturas — a mecânica é idêntica, só o sinal
muda.

| Coluna | Notas |
|---|---|
| `Nome` | "Salário", "Netflix" |
| `Tipo` | `Renda` ou `Despesa` — **é o tipo que define o sinal**, nunca a categoria |
| `Valor` | sempre digitado positivo |
| `Conta` | onde entra ou de onde sai |
| `Categoria` | |
| `Periodicidade` | `Mensal` · `Semanal` · `Bimestral` · `Trimestral` · `Semestral` · `Anual` |
| `Dia` | dia do mês em que cai. **31 satura**: fevereiro vira 28/29 |
| `Início` / `Fim` | `Fim` vazio = sem previsão de término |
| `Ativa` | Sim/Não |
| `Lançar automaticamente` | Sim/Não — ver §7.5 |
| `ValorMensalEquivalente` | fórmula: uma anual de R$ 120 pesa R$ 10/mês |

```excel
[@ValorMensalEquivalente]
  =[@Valor] * ESCOLHER(CORRESP([@Periodicidade];{"Semanal";"Mensal";"Bimestral";"Trimestral";"Semestral";"Anual"};0);
                       52/12; 1; 1/2; 1/3; 1/6; 1/12)
  * SE([@Tipo]="Renda"; 1; -1)
```

Data da ocorrência num mês `M` (usada na projeção e no provisionamento):

```excel
=DATA(ANO(M); MÊS(M); MÍNIMO([@Dia]; DIA(FIMMÊS(M;0))))
```

### 5.5 `Orçamento` → `tblOrcamento`

`Mês` (`AAAA-MM`) · `Categoria` · `Limite` · `Rollover` (Sim/Não) ·
`SobraAnterior` (fórmula) · `Disponível` = `Limite + SobraAnterior` ·
`Gasto` (fórmula) · `Restante` · `%Gasto` · `Ritmo`.

```excel
[@Gasto]  =-SOMASES(tblLancamentos[Valor];
                    tblLancamentos[MêsEfetivo];[@Mês];
                    tblLancamentos[CategoriaPai];[@Categoria];
                    tblLancamentos[NoResultado];1)

[@Ritmo]  =SE([@Disponível]=0;"";[@Gasto]/[@Disponível] - FraçãoDoMês)
```

`Ritmo > 0,15` significa **acelerado**: gastou 70% do teto com 40% do mês
decorrido. É o alerta mais útil da aba, e tem de ser visível — pinte a linha.

---

## 6. Célula de controle: o regime

Numa área destacada do `Painel`, célula nomeada **`Regime`**, com validação de
lista: `Competência` · `Caixa`.

- **Competência**: quando o gasto aconteceu (data da compra).
- **Caixa**: quando o dinheiro saiu da conta (data de pagamento da fatura).

Toda análise usa `MêsEfetivo`, que já responde ao regime. **O regime ativo tem
de estar impresso no cabeçalho de toda aba de análise** — um número sem o regime
declarado é um número ambíguo.

Ao lado, célula nomeada **`MêsRef`** (o mês analisado) com uma **Segmentação de
Dados** ou lista suspensa alimentada por `_Calc`.

---

## 7. Os cálculos que exigem cuidado

### 7.1 Saldo de uma conta

```excel
=PROCX(conta;tblContas[Conta];tblContas[SaldoInicial])
 + SOMASES(tblLancamentos[Valor]; tblLancamentos[Conta];conta)
```

Note: **sem** filtro de `NoResultado`. Transferência não entra no *resultado*,
mas move o *saldo* — confundir os dois é o erro clássico.

### 7.2 Resultado do mês

```excel
Entradas = SOMASES(tblLancamentos[Valor]; tblLancamentos[MêsEfetivo];MêsRef;
                   tblLancamentos[NoResultado];1; tblLancamentos[Valor];">0")
Saídas   = SOMASES(tblLancamentos[Valor]; tblLancamentos[MêsEfetivo];MêsRef;
                   tblLancamentos[NoResultado];1; tblLancamentos[Valor];"<0")
Resultado = Entradas + Saídas
```

### 7.3 Parcelamento com rateio exato — regra 1

Ao lançar uma compra parcelada, gere **N linhas**, uma por mês. O valor de cada:

```excel
Parcela_i = SE(i < N;
               ARRED(Total/N; 2);
               Total - ARRED(Total/N; 2) * (N-1))
```

A última parcela absorve o resíduo. **Confira sempre:** a soma das N parcelas
tem de dar exatamente o total. R$ 100,00 em 3× vira 33,33 + 33,33 + 33,34.

Cada linha recebe o mesmo `ParcelamentoID`, `ParcelaN` de 1 a N e `ParcelaDe` =
N. A descrição fica `"Compra — 3/10"`.

Data da parcela `i`: `=FIMMÊS(DataPrimeira; i-1) - (DIA(FIMMÊS(DataPrimeira;i-1)) - MÍNIMO(DIA(DataPrimeira); DIA(FIMMÊS(DataPrimeira;i-1))))`
— ou, mais simples e legível, `=DATA(ANO(D); MÊS(D)+i-1; MÍNIMO(DIA(D); DIA(FIMMÊS(DATA(ANO(D);MÊS(D)+i-1;1);0))))`.

### 7.4 Fatura do cartão

Total da fatura de um mês:

```excel
=-SOMASES(tblLancamentos[Valor]; tblLancamentos[Conta];cartão;
          tblLancamentos[MêsFatura];mês)
```

Vencimento: `=DATA(ANO(mês&"-01"); MÊS(mês&"-01"); DiaVencimento)`.

**Pagar a fatura gera DUAS linhas**, e nenhuma delas é despesa:

| Data | Descrição | Valor | Conta | Categoria |
|---|---|---|---|---|
| venc. | Pagamento fatura ago/26 | −1.240,00 | Nubank Conta | Pagamento de fatura |
| venc. | Pagamento fatura ago/26 | +1.240,00 | Nubank Cartão | Pagamento de fatura |

As duas com `NoResultado = 0`. O saldo da conta cai, a dívida do cartão zera, e
**o total de despesas do mês não se move** — porque a despesa foi a compra.

### 7.5 Renda recorrente e provisionamento

Para cada recorrência com `Lançar automaticamente = Sim`, gere as linhas de
`Lançamentos` das datas **já vencidas** (data ≤ hoje), com `RecorrênciaID`
preenchido, sinal vindo do `Tipo`.

Três guardas, e cada uma cobre um jeito diferente de duplicar:

1. **nunca no futuro** — provisionar o que ainda não caiu vira saldo que não existe;
2. **uma por data** — antes de gerar, verifique com `CONT.SES(tblLancamentos[RecorrênciaID]; id; tblLancamentos[Data]; data)`. É o que torna seguro rodar a geração de novo;
3. **janela de 3 meses para trás** — senão uma renda com início de dois anos atrás despeja 24 linhas de uma vez.

> ⚠️ Deixe **Não** como padrão e escreva o aviso ao lado do campo: *"ligue só se
> você não importa extrato desta conta — senão o salário entra duas vezes"*.

### 7.6 Projeção de 12 meses (aba `Projeção`)

Linha por mês, 12 meses a partir do atual. Três origens **disjuntas**:

| Coluna | O que é | Fórmula |
|---|---|---|
| `Realizado` | já lançado, com `DataEfetiva` no mês | `SOMASES` sobre lançamentos |
| `Agendado` | parcelas e compras futuras já registradas | `SOMASES` com `DataEfetiva > HOJE()` |
| `Estimado` | recorrências ativas ainda não lançadas naquele mês | `SOMARPRODUTO` sobre `tblRecorrencias` |
| `Saldo final` | acumulado | `saldo_anterior + Realizado + Agendado + Estimado` |

O saldo do mês 0 parte do **saldo líquido de caixa**: soma das contas que **não
são cartão de crédito**. O cartão é dívida, não caixa — ele entra na projeção
pelas compras, na data de vencimento da fatura.

Destaque em vermelho o **primeiro mês com saldo final negativo**, e escreva a
frase: *"Saldo negativo previsto em março de 2027"*. É a informação mais
acionável da planilha inteira.

### 7.7 Conferência (regra 10)

Você digita `Conta`, `Data` e `SaldoDoExtrato`. A planilha calcula:

```excel
SaldoCalculado = SaldoInicial + SOMASES(tblLancamentos[Valor];
                   tblLancamentos[Conta];conta; tblLancamentos[Data];"<="&data)
Diferença      = SaldoDoExtrato - SaldoCalculado
```

Se `Diferença = 0`, mostre **"Os dois saldos batem"** em verde. Se não, liste os
lançamentos não conciliados daquela conta até a data, e destaque aquele cujo
valor é **exatamente** a diferença — quase sempre é ele. **Nunca corrija
sozinho.**

---

## 8. As telas

### 8.1 `Painel`

De cima para baixo:

1. **Saudação e período** — "Bom dia" / "Boa tarde" / "Boa noite" por
   `=SE(HORA(AGORA())<12;"Bom dia";SE(HORA(AGORA())<18;"Boa tarde";"Boa noite"))`,
   mais o mês por extenso e o regime ativo.
2. **Quatro cartões de indicador**, lado a lado: `Saldo consolidado` ·
   `Entradas do mês` · `Saídas do mês` · `Resultado do mês`. Cada cartão tem
   ícone, rótulo pequeno, **valor grande**, e uma pílula com a variação contra o
   mês anterior.
3. **Fluxo de caixa, 12 meses** — gráfico de área/linha com duas séries,
   entradas e saídas.
4. **Gastos por categoria** — rosca com o total no centro e legenda com valor e
   percentual.
5. **Suas contas** — tabela pequena com saldo por conta.
6. **Últimos lançamentos** — as 7 linhas mais recentes.
7. **Atenção** — alertas dinâmicos, escondidos quando não há o que dizer:
   lançamentos sem categoria, orçamento estourado, orçamento acelerado, fatura
   vencida em aberto, saldo negativo previsto, assinatura que sumiu.

### 8.2 `Relatórios`

Uma célula de seleção e **oito** análises:

1. Gasto por categoria (com subcategorias somando no pai)
2. Da receita para o gasto — quanto entrou, quanto saiu, taxa de poupança
3. Evolução no tempo, com média móvel de 3 meses
4. Essencial vs. discricionário
5. Comparativo com o período anterior — o que subiu, o que caiu, o que é novo
6. Maiores contrapartes
7. Por dia da semana
8. Projeção de caixa (aponta para a aba `Projeção`)

### 8.3 `Cartões`

Seletor de cartão. Linha do tempo das faturas (fechadas · aberta · projetadas),
com total, vencimento e status. Abaixo, a lista de parcelamentos com total,
número de parcelas, quantas faltam e quanto falta pagar.

---

## 9. Identidade visual

O app usa esta paleta. **Não invente outra.**

| Papel | Hex | Onde |
|---|---|---|
| Marca | `#2563EB` | cabeçalhos de aba, barra lateral, destaques |
| Marca escura | `#1E3A8A` | faixa do topo |
| Entrada / positivo | `#067647` | valores positivos, barras de entrada |
| Saída / negativo | `#B42318` | valores negativos, barras de saída |
| Atenção | `#B54708` | alertas de ritmo, orçamento perto do teto |
| Informação | `#175CD3` | pílulas neutras |
| Tinta | `#101828` | texto principal |
| Tinta média | `#4B5565` | rótulos |
| Tinta fraca | `#8794A5` | notas e legendas |
| Fundo | `#F1F4F9` | fundo das abas |
| Papel | `#FFFFFF` | cartões e tabelas |
| Borda | `#E6EAF0` | linhas de tabela e contorno de cartão |

Paleta categórica para a rosca, nesta ordem — **verde e vermelho ficam de fora
de propósito**, porque neste contexto os dois já significam entrada e saída, e
reaproveitá-los para "categoria 3" faz o gráfico mentir:

`#2563EB` · `#F59E0B` · `#7C3AED` · `#0891B2` · `#DB2777` · `#65A30D` ·
`#C2410C` · `#0D9488`

**Tipografia:** Segoe UI (ou Calibri como reserva). Números **sempre** em fonte
monoespaçada tabular — Consolas ou Cascadia Mono — para que a coluna de dinheiro
alinhe pela vírgula. Coluna de dinheiro que não alinha é coluna que se lê errado.

**Formato de moeda:** `R$ #.##0,00;[Vermelho]-R$ #.##0,00;"—"`. Zero vira
travessão: uma tela cheia de `R$ 0,00` é ruído.

**Regras de aparência**, todas obrigatórias:

- linhas de grade **desligadas** em todas as abas visíveis;
- cartões desenhados com preenchimento branco, borda `#E6EAF0` e **cantos
  suavizados por formas**, não por bordas grossas;
- congelar painéis abaixo do cabeçalho em toda tabela;
- altura de linha 22px, respiro lateral de meia coluna vazia entre blocos;
- **nenhuma célula de fórmula desprotegida**: proteja a planilha deixando
  destravadas apenas as áreas de digitação, sem senha (é conveniência, não
  segurança);
- barras de dados na coluna `%Gasto` do orçamento e na participação por
  categoria — a comparação visual é o que a tabela sozinha não dá;
- escala de cor **não**: barra de dados sim, semáforo de três cores não. Semáforo
  em tabela financeira vira festa junina.

---

## 10. Ordem de construção

1. `_Cadastros` com contas e as 62 categorias, e as listas de validação.
2. `_Calc` com o calendário de meses e as colunas auxiliares.
3. `Lançamentos` com todas as colunas calculadas da §5.3 — **e teste a regra 3
   antes de seguir**: lance uma compra no cartão, pague a fatura, confirme que o
   total de despesas não mudou.
4. `Cartões`, com a fórmula de `MêsFatura` já validada em três casos: compra
   antes do fechamento, no dia do fechamento, e depois.
5. `Recorrências` + provisionamento.
6. `Orçamento`.
7. `Projeção`.
8. `Relatórios`.
9. `Painel` por último — ele só consome o que as outras produzem.
10. Formatação, proteção e a aba de instruções.

---

## 11. Aceite — como saber que ficou certo

Não entregue sem passar nestes:

- [ ] **regra 3:** registrar o pagamento da fatura **não muda** o total de despesas do mês;
- [ ] **regra 1:** R$ 100,00 em 3× soma exatamente R$ 100,00 (33,33 + 33,33 + 33,34);
- [ ] **regra 2:** transferir R$ 500 entre duas contas não altera entradas nem saídas, e move os dois saldos;
- [ ] **regra 5:** uma compra de 10× aparece em 10 meses distintos, R$ 300 em cada;
- [ ] **cartão:** compra no dia seguinte ao fechamento cai na fatura do mês **seguinte**;
- [ ] **regime:** alternar Competência↔Caixa muda os totais do mês, e o cabeçalho diz qual está ativo;
- [ ] **provisionamento:** rodar duas vezes não duplica o salário;
- [ ] **projeção:** cadastrar um salário faz o saldo projetado **subir**;
- [ ] **31:** recorrência no dia 31 cai em 28/02 (ou 29 em bissexto), não some;
- [ ] a planilha abre sem nenhum `#REF!`, `#N/D` ou `#VALOR!` visível — use `SEERRO` com resultado significativo, nunca `SEERRO(...;"")` para esconder erro real;
- [ ] alguém que nunca viu a planilha consegue lançar uma despesa em menos de 30 segundos, sem instrução.

---

## 12. Aba `Como usar`

Uma aba de instruções, em português claro, cobrindo: onde digitar, o que **não**
tocar, como lançar compra parcelada, como pagar fatura, como cadastrar o
salário, o que significa cada alerta do Painel, e a diferença entre competência
e caixa em duas frases.

Termine com esta observação, que é a mais importante da planilha:

> **Todo número aqui sai dos seus lançamentos.** Se um total parecer errado, ele
> não está errado sozinho — há um lançamento faltando, duplicado ou na conta
> errada. Comece pela aba Conferência.
