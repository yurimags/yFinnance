# PROMPT DE CONTINUAÇÃO — App de Controle Financeiro Pessoal
### Retomada a partir da Fase 3. Cole este arquivo inteiro como primeira mensagem, com o diretório de trabalho em `C:\financas`.

---

## 0. O QUE FAZER NESTA SESSÃO

Continue o projeto **da Fase 3 até a Fase 6, em sequência, sem parar para pedir meu aval entre fases.**
Ao terminar uma, comece a próxima. Só pare se bater numa das condições da seção 6.

**Antes de escrever qualquer linha de código, leia nesta ordem** — são curtos e são a fonte de verdade,
não confie neste prompt onde eles discordarem:

1. `README.md` — visão geral, como rodar, pendências de validação abertas
2. `docs/decisoes.md` — os 12 ADRs já registrados (ADR-0001…ADR-0012). **São vinculantes.**
3. `docs/schema.md` — o modelo de dados campo a campo
4. `src/migrations/006-cartao.sql`, `src/dominio/faturas.mjs`, `src/dominio/parcelamentos.mjs` — o trabalho
   da Fase 3 já iniciado e **não terminado** (ver seção 3)

Depois rode `npm test` e confirme **164/164 verdes** antes de mexer em qualquer coisa. Se não estiver
verde, isso é o primeiro problema a resolver.

---

## 1. O QUE É O PROJETO

App de controle financeiro pessoal, uso individual, **pt-BR**, rodando no **Windows**, sem hospedagem,
sem cloud, sem Docker, sem conta em serviço nenhum. Os dados são altamente sensíveis e **não saem da
máquina**.

**Experiência de uso:** duplo clique em `iniciar.bat` → o navegador abre no app → uso → fecho o console.
Sem terminal, sem `npm start` na mão.

O app é **rico em informação e em detalhe** — não um "app de gastos" simplista. Competência vs. caixa,
faturas de cartão com parcelamentos, assinaturas recorrentes, projeção de fluxo de caixa e reconciliação
contra o saldo real do banco.

Meu banco é o **Nubank (pessoa física)**.

> Como é financeiro: **prefiro que o app aborte com erro alto e claro a mostrar silenciosamente um
> número errado.**

---

## 2. RESTRIÇÕES DURAS — NÃO NEGOCIÁVEIS

Se alguma decisão sua violar um destes itens, **pare e me pergunte** em vez de dar um jeitinho.

1. **Zero rede em runtime**, exceto o módulo Pluggy explicitamente ativado por mim (Fase 5). Nenhuma
   telemetria, analytics, "check for updates", fonte de CDN, ou chamada externa de qualquer natureza.
   O app funciona com a internet desligada.
2. **O servidor escuta exclusivamente em `127.0.0.1`.** Nunca `0.0.0.0`.
3. **Nenhum segredo no código nem no frontend.** Credenciais só em `.env` (gitignored), lidas apenas
   pelo backend, **nunca serializadas para o browser**.
4. **Dinheiro é sempre `INTEGER` em centavos.** Nunca `REAL`, nunca `FLOAT`. Divisão só com regra de
   arredondamento explícita e testada.
5. **Node.js 22 LTS + módulo nativo `node:sqlite`.** **Não introduza dependência com binding nativo.**
6. **Dependências: zero até agora, e é para continuar assim.** `package.json` tem `dependencies: {}` e
   `devDependencies: {}`. Toda dependência nova precisa de justificativa escrita no README e de ADR.
   Nada de framework de UI, ORM ou bundler.
7. **O app nunca apaga dado sem confirmação explícita e sem backup automático prévio.**
8. **Nenhum dado financeiro real meu em código, teste, fixture, log ou commit.** Jamais.
   Fixtures 100% sintéticas. **Nunca me peça para colar dado financeiro real no chat.**

---

## 3. ESTADO MEDIDO EM 07/08/2026 — NÃO CONFIE EM RESUMO, ESTE FOI MEDIDO

Ambiente: **Node v22.19.0** · SQLite 3.50.4 embutido · FTS5 disponível · `VACUUM INTO` funciona.

### 3.1 Placar

| | |
|---|---|
| Testes | **164/164 verdes** (`npm test`, runner nativo `node --test`) |
| Dependências de terceiro | **0** |
| Linhas de código | ~10.700 |
| Migrations no disco | **6** (`001`…`006`) |
| Migrations aplicadas em `dados/financas.db` | **4** ⚠️ ver 3.4 |
| ADRs registrados | **12**, todos da Fase 0 ⚠️ ver 3.5 |
| Git | branch `master`, **zero commits**, tudo staged/untracked |

### 3.2 Fases FECHADAS e verificadas

**Fase 0 — fundação.** `iniciar.bat` (valida Node, versão ≥22, `npm ci` condicional, faixa de portas
com fallback), `backup-agora.bat`, servidor com **5 camadas de segurança independentes** (bind
`127.0.0.1`, guarda de loopback, allowlist de `Host` anti-DNS-rebinding, token de sessão por
inicialização, `Origin` + método), CSP sem `unsafe-inline`, `nosniff`, `no-referrer`, `no-store`.
Banco `node:sqlite` com os 4 PRAGMAs (`WAL`, `foreign_keys=ON`, `synchronous=FULL`, `busy_timeout=5000`)
aplicados **e reverificados**. Tabelas `STRICT`. Migrations numeradas, uma transação cada, checksum
imutável com normalização de CRLF, backup automático prévio. Backups por `VACUUM INTO`, rotação 30+12,
exportação JSON, **restauração testada de verdade**. `money.mjs` (centavos, rateio exato) e
`datas.mjs` (datas puras `YYYY-MM-DD`, sem armadilha de fuso).

**Fase 1 — núcleo.** Migrations `003-nucleo.sql` e `004-plano-de-contas.sql` (62 categorias semeadas,
4 de sistema). Domínio: `contas.mjs`, `categorias.mjs`, `transacoes.mjs` (filtro composto, FTS5),
`auditoria.mjs` (audit log append-only). API em `src/http/api.mjs` com tabela de rotas. Frontend em
ES modules nativos: `app.js`, `componentes.js`, `formato.js`, `telas.js`, `estilo.css`.

**Fase 2 — ingestão.** Migration `005-importacao.sql`. Importadores `ofx.mjs` (SGML + XML,
ISO-8859-1 + UTF-8), `csv.mjs` (detecção de cabeçalho, mapeamento assistido de colunas salvo como
perfil, vírgula decimal, BOM, `;` ou `,`), `dedupe.mjs` (hash SHA-256 + precedência absoluta de
`FITID` + `UNIQUE` no banco), `pdf-fatura.mjs` (extração sem dependência, via `node:zlib`).
`importacao.mjs` orquestra: pré-visualização obrigatória, lote atômico, **desfazer com um clique**.

### 3.3 ⚠️ Fase 3 — INICIADA E NÃO TERMINADA. Este é o ponto de retomada.

**Existem no disco, e estão SEM NENHUM CONSUMIDOR:**

| Arquivo | Linhas | Situação |
|---|---:|---|
| `src/migrations/006-cartao.sql` | 118 | tabelas `faturas`, `parcelamentos`, `reconciliacoes`; colunas novas em `transacoes`; views `v_transacoes` e `v_faturas` |
| `src/dominio/faturas.mjs` | 344 | 12 exports, incluindo `garantirFatura`, `vincularCompras`, `registrarPagamento`, `desfazerPagamento`, `projetar` |
| `src/dominio/parcelamentos.mjs` | 231 | 6 exports: `criar`, `atualizar`, `excluir`, `detectarNaoAgrupadas`, … |

**Medido:** `src/http/api.mjs` **não importa** nenhum dos dois. `src/web/telas.js` **não tem** tela de
fatura nem de parcelamento. **Não existe um único teste** para eles. Os 164 testes que passam são os
mesmos do fim da Fase 2.

> **Esta é a armadilha do "extrator sem consumidor": código correto que ninguém chama, e que por isso
> nunca foi provado correto.** Ligá-lo é a primeira tarefa desta sessão, não a segunda. Não escreva
> código novo da Fase 4 antes de a Fase 3 estar ligada, testada e visível na tela.

Ao ligar, **assuma que há defeito**: esse código nunca foi executado. Trate os 3 arquivos como
rascunho a validar contra as regras da seção 4, não como pronto.

### 3.4 ⚠️ O banco vivo está atrás do código

`dados/financas.db` está em **schema v4** — as migrations `005` e `006` **ainda não foram aplicadas**.
Os testes passam porque constroem banco novo em `:memory:` a cada execução. Na próxima inicialização do
app, `005` e `006` vão aplicar (com backup pré-migração automático). Conteúdo atual: 2 contas,
3 transações, 62 categorias — **dados de teste que eu mesmo criei clicando, descartáveis**.

### 3.5 ⚠️ As Fases 1, 2 e 3 não registraram nenhum ADR

Os 12 ADRs (`ADR-0001`…`ADR-0012`) são todos da Fase 0. Toda decisão de arquitetura das Fases 1 a 3
está apenas implícita no código. **Continue a numeração a partir de `ADR-0013`** e registre as decisões
que faltam conforme as encontrar, junto com as novas.

---

## 4. AS 10 REGRAS FINANCEIRAS — CADA UMA PRECISA DE SUÍTE DE TESTE PRÓPRIA

São elas que separam um app correto de um errado. As de nº 1, 2, 8 e 9 já têm cobertura; as demais são
o trabalho da Fase 3 e 4.

1. **Centavos inteiros.** `ratear(total, n)` distribui os centavos restantes garantindo
   `soma(partes) === total` exato. ✅ coberto — e `ADR-0004` fixou: **o residual vai para a ÚLTIMA parcela.**
2. **Transferência interna não é receita nem despesa.** Detecte pares (mesma data ±3 dias, valores
   opostos idênticos, contas diferentes), sugira o pareamento, exclua ambas de todos os totais. ✅ parcial
3. **Pagamento de fatura de cartão NÃO é despesa.** Fonte nº 1 de contagem dupla. A despesa é a compra;
   o pagamento é transferência da conta corrente para a conta cartão.
   **Teste obrigatório: o total de despesas do mês não muda ao registrar o pagamento da fatura.**
4. **Competência vs. caixa.** Toda visão declara o regime. Compra no cartão em 28/01 que cai na fatura
   de fevereiro: competência = janeiro; caixa = data do pagamento da fatura. Toggle global, com o regime
   ativo **visível no cabeçalho de cada relatório**.
5. **Parcelamento:** o total não é despesa do mês da compra. Cada parcela é despesa do seu mês de
   competência. Some as parcelas e confira contra o total.
6. **Compra internacional:** guarde `valor_original`, `moeda_original`, `cotacao`, `iof_centavos`
   separados. No Nubank o IOF vem como lançamento próprio — consolide visualmente mantendo os registros
   distintos.
7. **Estorno/reembolso:** entrada que anula saída anterior. Vincule por `estorno_de_id` e trate como
   **redução da despesa** na categoria original, **não como receita**.
8. **Fuso `America/Sao_Paulo`.** Datas puras como string. **Nunca** `new Date("2026-01-15")` para lógica
   de mês. Exibição sempre `DD/MM/YYYY`. ✅ coberto
9. **Nenhum total derivado de outro total.** Toda agregação parte de `transacoes`. ✅ coberto
10. **Reconciliação:** eu informo o saldo real do extrato numa data; o app compara com o calculado e,
    divergindo, mostra o delta e os candidatos (não conciliados no período).

---

## 5. O QUE FALTA — FASES 3 A 6

### Fase 3 — Cartão *(em curso, ver 3.3)*
Faturas, parcelamentos, pagamento de fatura, competência vs. caixa, reconciliação.
**Entregável:** regras 3, 4, 5 e 10 com teste verde, e as telas de Faturas e Reconciliação funcionando.

- **Tela de faturas:** timeline (passadas, atual, projetadas), drill-down, comparativo mês a mês,
  qual parcela de qual parcelamento compõe cada fatura, registro do pagamento.
- **Parcelamento:** editar propaga **somente** para parcelas futuras não conciliadas — nunca reescreva
  o passado.
- **Reconciliação:** o fluxo da regra 10.

### Fase 4 — Recorrência e projeção
Assinaturas, orçamentos, projeção de fluxo de caixa, alertas, e ligar o `pdf-fatura.mjs` que já existe.
**Entregável:** fatura projetada de 12 meses coerente.

- **Assinaturas:** `projeta` cobranças futuras e **não cria transação real** até a cobrança ser
  observada. Transação importada que casa com assinatura faz o **link**. **Alerta de aumento de preço**
  quando o valor diverge além da tolerância, com histórico em gráfico. **Alerta de zumbi:** assinatura
  ativa cuja cobrança não apareceu no ciclo esperado.
- **Orçamentos:** por categoria e mês, com rollover opcional, barra de progresso e **alerta de ritmo**
  ("70% do orçamento com 40% do mês decorrido").
- **Fatura futura** — nenhuma fonte entrega isso com confiabilidade. Combine, **em ordem de certeza**:
  (1) parcelamentos cadastrados → certeza; (2) assinaturas → projeção; (3) lançamento manual.
  Sempre **visualmente marcada como projeção**, nunca misturada com realizado, **exibindo o grau de
  confiança**.

### Fase 5 — Relatórios e Pluggy
**Entregável:** suíte de relatórios completa.

- **Relatórios:** gasto por categoria, fluxo receita→categoria, série temporal, **essencial vs.
  discricionário**, comparativo período a período, maiores contrapartes, análise por dia da semana.
  Todos respeitam o regime ativo e exportam CSV.
- **Pluggy — opt-in, DESLIGADA por padrão.** Credenciais em `.env` (`PLUGGY_CLIENT_ID`,
  `PLUGGY_CLIENT_SECRET`, `PLUGGY_ITEM_ID`), só backend, nunca no browser. Consuma `/accounts`,
  `/transactions`, `/bills`. **Grave em tabela de staging**, nunca direto em `transacoes` — o resultado
  passa pela mesma pré-visualização e dedupe dos importadores de arquivo.
  - **Limitações conhecidas, trate como incerteza e documente:** a Pluggy busca ~12 meses de transações
    de cartão na conexão inicial e depois apenas os **últimos 7 dias**; o comportamento de parcelas
    futuras varia por instituição e **não está confirmado para o Nubank**. Trate a transição
    `PENDING` → `POSTED` (uma transação antiga pode mudar de status fora da janela de 7 dias).
  - **Aviso obrigatório em destaque no README:** ao usar Pluggy, os dados transitam e ficam armazenados
    na infraestrutura da Pluggy. Isso **contraria** o requisito de "tudo local", e é exatamente por isso
    que é opt-in e desligado por padrão.

### Fase 6 — Fechamento
Polimento visual, acessibilidade, performance com **50.000 registros sintéticos** na tabela virtualizada,
README completo, e o **Definition of Done integral** (seção 7).

---

## 6. COMO SE COMPORTAR

- **Não invente comportamento do Nubank ou da Pluggy.** Se não sabe o layout exato de um CSV ou se um
  endpoint retorna parcelas futuras, escreva `// TODO(validar): …`, registre em "Pendências de validação"
  no README, e **me pergunte**. Chute em app financeiro é bug com atraso.
- **Prefira código explícito e inline a abstração prematura.** Não crie camada de indireção sem no mínimo
  dois consumidores reais.
- **Não escreva módulo de domínio sem ligá-lo à API e à tela na mesma fase.** É exatamente o defeito que
  a seção 3.3 documenta.
- **Registre decisões em `docs/decisoes.md`** — ADRs curtos a partir do `ADR-0013`: contexto, decisão,
  alternativa descartada, consequência.
- **Ao terminar cada fase, me entregue:** o que foi feito, como testar manualmente (passo a passo
  clicável), o que quebrou e por quê, e as pendências abertas. **Depois siga direto para a próxima fase.**
- **Pare e me pergunte apenas se:** algo violar a seção 2, ou você precisar de dado real meu, ou uma das
  pendências da seção 8 bloquear o trabalho.
- Para decisões visuais, use a skill **frontend-design**. A direção já estabelecida é
  **instrumento / livro-razão** — pauta de papel contábil no claro, painel de terminal no escuro. Denso
  em informação, sem card arredondado, sem gradiente, sem fonte de CDN (a CSP bloqueia `font-src`
  externo por design — ver `ADR-0011`).

### UX já estabelecida — mantenha
100% pt-BR · `R$ 1.234,56` · `DD/MM/YYYY` · semana começa domingo · tema claro/escuro respeitando
`prefers-color-scheme` · navegação por teclado (`N` nova transação, `/` buscar, `G` ir para) · usável em
1366 px sem scroll horizontal · estado vazio nunca é tela branca, sempre com o próximo passo ·
**nenhum loading falso** — é local, é instantâneo.

---

## 7. DEFINITION OF DONE — o placar a fechar até o fim da Fase 6

- [x] `iniciar.bat` funciona em máquina limpa, sem intervenção
- [ ] **Desconectar a internet e o app funcionar integralmente** (com Pluggy desligada) — *depende de mim*
- [x] `netstat` confirma bind apenas em `127.0.0.1`
- [x] `Host` forjado → 403; sem token → 401; mutação via GET → 405
- [x] `grep` no código não encontra URL externa fora de `pluggy.mjs` e da documentação
- [x] Fluxo completo: importar OFX → categorizar → fechar app → reabrir → dados intactos
- [x] Reimportar o mesmo arquivo → zero duplicatas
- [ ] **Total de despesas do mês não muda ao registrar pagamento de fatura** ← Fase 3
- [x] Matar o processo no meio de uma importação não corrompe o banco
- [x] `node --test` passa inteiro *(164/164 — precisa continuar verde a cada fase)*
- [ ] "Verificar integridade" reporta zero inconsistências *(existe; falta cobrir as invariantes novas)*
- [ ] Tabela de transações fluida com **50.000 registros sintéticos** ← Fase 6
- [x] Backup automático funcionando; restauração testada de verdade
- [ ] `docs/schema.md` e `docs/decisoes.md` batendo com o código ← desatualizados desde a Fase 1
- [x] Nenhum dado real meu em fixture, teste, log ou commit

---

## 8. PENDÊNCIAS DE VALIDAÇÃO ABERTAS

| # | Pendência | Bloqueia |
|---:|---|---|
| 1 | O Nubank joga o centavo residual do parcelamento na primeira ou na última parcela? Assumi a **última** (`ADR-0004`). A soma total fecha exata de qualquer forma | Fase 3 — não bloqueia, mas confirme comigo se aparecer evidência |
| 2 | Layout exato dos CSV de extrato e de fatura do Nubank | Fase 2 já entrega mapeamento assistido, então **não bloqueia**; me peça um arquivo **anonimizado** se precisar |
| 3 | O PDF de fatura omite o ano nos lançamentos? Em quais casos? **Nunca assuma "ano corrente"** — derive do mês de referência da fatura e trate a virada de ano explicitamente | Fase 4 |
| 4 | A Pluggy retorna parcelas futuras para o Nubank? **Não confirmado.** Valide empiricamente e registre o achado em `docs/decisoes.md` | Fase 5 |

---

## 9. COMANDOS

```bash
npm test                    # 164 testes, runner nativo, banco em :memory:
npm run test:verboso        # mesmo, com reporter spec
npm run iniciar             # sobe o servidor e abre o navegador
npm run iniciar:sem-navegador   # sobe sem abrir aba (use para verificar em terminal)
npm run backup              # backup manual sob demanda
```

O git está iniciado em `master` com **zero commits** e tudo em staging. Não commite sem eu pedir.
