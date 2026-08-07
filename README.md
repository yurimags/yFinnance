# Finanças

Controle financeiro pessoal, uso individual, **100% local**. Windows, sem
hospedagem, sem cloud, sem Docker, sem conta em serviço nenhum.

**Estado: Fases 0 a 6 concluídas.** **317 testes verdes**, zero dependência de
terceiro.

---

## Como usar

Duplo clique em **`iniciar.bat`**. O navegador abre no app. Feche a janela do
console para encerrar.

Único pré-requisito: **Node.js 22 LTS ou superior**
([nodejs.org](https://nodejs.org/pt-br/download)). Se faltar, o `.bat` diz
exatamente isso, em português, sem stack trace.

| Arquivo | O que faz |
|---|---|
| `iniciar.bat` | sobe o app e abre o navegador |
| `backup-agora.bat` | backup manual. `/json` gera também a exportação legível |

### Atalhos de teclado

`N` novo lançamento · `/` buscar · `G` seguido da tecla da tela · `Esc` fechar
janela · `?` esta lista. O Tab percorre tudo, o foco é sempre visível, e o
primeiro Tab da página oferece "pular para o conteúdo".

---

## As 10 regras financeiras

São elas que separam um app correto de um errado. Cada uma tem suíte própria.

| # | Regra | Onde é garantida |
|---:|---|---|
| 1 | Dinheiro é `INTEGER` de centavos; `ratear` fecha exato | `money.mjs` · ADR-0004 |
| 2 | Transferência interna não é receita nem despesa | `v_transacoes.conta_no_resultado` |
| 3 | **Pagamento de fatura NÃO é despesa** | `faturas.registrarPagamento` · ADR-0013 |
| 4 | Competência vs. caixa, com o regime sempre visível | `data` / `data_caixa` · seletor no cabeçalho |
| 5 | Parcelamento: cada parcela é despesa do seu mês | `parcelamentos.mjs` |
| 6 | Compra internacional guarda cotação e IOF separados | colunas em `transacoes` |
| 7 | Estorno reduz a despesa, não é receita | `estorno_de_id` |
| 8 | Fuso `America/Sao_Paulo`, datas puras como string | `datas.mjs` · ADR-0014 |
| 9 | Nenhum total derivado de outro total | `transacoes.totais` |
| 10 | Reconciliação contra o saldo do extrato | `reconciliacao.mjs` · ADR-0016 |

A regra 3 é a fonte nº 1 de contagem dupla em app financeiro, e tem o teste que
o Definition of Done nomeia: **o total de despesas do mês não muda ao registrar
o pagamento da fatura.**

---

## O que o app faz

**Contas e lançamentos.** Plano de contas hierárquico com 62 categorias
semeadas, filtro composto, busca full-text com acento opcional ("acucar" acha
"açúcar"), tabela virtualizada, edição em lote e log de auditoria
*append-only*.

**Importação.** OFX (SGML e XML, ISO-8859-1 e UTF-8), CSV com mapeamento
assistido de colunas salvo como perfil reutilizável, e PDF de fatura — sem
biblioteca de PDF, só `node:zlib`. Deduplicação por `FITID` + hash +
`UNIQUE` no banco. Pré-visualização obrigatória, lote atômico, **desfazer com
um clique**.

**Cartão de crédito.** Linha do tempo de faturas (fechadas, aberta,
projetadas), drill-down mostrando **qual parcela de qual parcelamento** compõe
cada fatura, registro e desfazimento do pagamento. Parcelamentos cuja soma
fecha exata, e cuja edição propaga **somente** para parcelas futuras não
conciliadas.

**Recorrência.** Assinaturas que **projetam** cobranças sem criar lançamento,
com histórico de preço, alerta de aumento e alerta de assinatura zumbi.
Orçamentos por categoria e mês, com rollover opcional e alerta de ritmo ("70%
do orçamento com 40% do mês decorrido").

**Projeção.** Fatura projetada de 12 meses e fluxo de caixa de 12 meses, ambos
separando o que é **realizado**, **agendado** e **estimado** — e sempre
dizendo o grau de confiança.

**Relatórios.** Sete análises: por categoria, da receita para o gasto, série
temporal, essencial vs. discricionário, comparativo período a período, maiores
contrapartes e por dia da semana. Todos respeitam o regime ativo, declaram-no
na tela, e exportam CSV.

**Conferência.** Você informa o saldo do extrato numa data; o app compara,
mostra o delta e lista os candidatos. Nada é corrigido sozinho.

---

## Verificação

```bash
npm test
```

**317 testes, 317 verdes** (medido em 07/08/2026, Node 22.19.0, ~5 s).

| Suíte | Cobre |
|---|---|
| `money.test.mjs` | centavos, rateio, ambiguidade, ausência de float |
| `datas.test.mjs` | fuso, virada de mês/ano, bissexto, ida e volta pt-BR |
| `db.test.mjs` | PRAGMAs, `STRICT`, `RESTRICT`, atomicidade, `SAVEPOINT` |
| `migracoes.test.mjs` | ordem, checksum, lacuna, falha revertida, backup prévio |
| `backup.test.mjs` | fidelidade da cópia, **restauração real**, rotação, JSON |
| `seguranca.test.mjs` | HTTP real: 401/403/405, CSP, traversal, bind |
| `dominio.test.mjs` | contas, categorias, lançamentos, totais, audit log |
| `importadores.test.mjs` | OFX, CSV, dedupe, lote atômico, desfazer |
| `pdf-fatura.test.mjs` | extração sem dependência, **virada de ano** |
| `cartao.test.mjs` | **regras 3, 4, 5 e 10**, projeção, invariantes |
| `recorrencia.test.mjs` | assinaturas, orçamentos, fluxo de caixa |
| `relatorios.test.mjs` | os sete relatórios, regime declarado |
| `pluggy.test.mjs` | staging, dedupe compartilhado, zero rede desligada |
| `desempenho.test.mjs` | **50.000 lançamentos** |
| `local.test.mjs` | o Definition of Done, como portão |

Para subir o servidor sem abrir o navegador:

```bash
npm run iniciar:sem-navegador
```

---

## Definition of Done

Automatizados em `tests/local.test.mjs` e nas demais suítes:

- [x] `netstat` confirma bind apenas em `127.0.0.1` — e **toda** chamada de
      `listen` usa a constante
- [x] `Host` forjado → 403; sem token → 401; mutação via GET → 405
- [x] Nenhuma URL externa fora de `pluggy-api.mjs` e da documentação
- [x] Nenhuma chamada de rede fora de `pluggy-api.mjs`
- [x] CSP sem `unsafe-inline`; nenhum script, style ou handler inline no HTML
- [x] Zero dependência de terceiro
- [x] Nenhum segredo versionado; `.env` ignorado; `.env.example` vazio
- [x] Importar OFX → categorizar → fechar → reabrir → dados intactos
- [x] Reimportar o mesmo arquivo → zero duplicatas
- [x] **Total de despesas do mês não muda ao registrar pagamento de fatura**
- [x] Matar o processo no meio de uma importação não corrompe o banco
- [x] `node --test` passa inteiro
- [x] "Verificar integridade" reporta zero inconsistências, incluindo as
      invariantes de regra (soma de parcelas, fatura no mês certo, pernas do
      pagamento somando zero)
- [x] Tabela de transações fluida com **50.000 registros sintéticos**
- [x] Backup automático funcionando; restauração testada de verdade
- [x] `docs/schema.md` e `docs/decisoes.md` batendo com o código — **verificado
      por teste**
- [x] Nenhum dado real em fixture, teste, log ou commit

Dependem de você, e **não** dá para automatizar aqui:

- [ ] **`iniciar.bat` numa máquina limpa**, sem Node instalado, para ver a
      mensagem de pré-requisito
- [ ] **Desconectar a internet e usar o app inteiro** (com a Pluggy desligada,
      que é o padrão). Os portões acima provam que não há para onde ligar; só o
      cabo desligado prova que não liga.

---

## Dependências

**Zero.** `dependencies: {}` e `devDependencies: {}`, verificado por teste.

O runtime é a stdlib do Node 22 (`node:sqlite`, `node:http`, `node:crypto`,
`node:zlib`, `node:fs`); o runner é `node --test`, nativo. Não há árvore de
suprimento a auditar e não há binding nativo — portanto não há `node-gyp`, que
é onde projetos assim quebram no Windows (ADR-0001).

A extração de texto de PDF, que seria a primeira candidata a dependência, foi
resolvida com `node:zlib` (ADR-0021).

Toda dependência futura precisa de justificativa escrita **aqui**, e o critério
é: JS puro, sem binding nativo, licença permissiva.

---

## Segurança do servidor local

Um servidor em `localhost` sem cuidado é alcançável por **qualquer página aberta
no seu navegador**. Cinco camadas independentes, cada uma barrando o ataque
sozinha:

| # | Camada | Falha vira |
|---|---|---|
| 1 | `listen(porta, '127.0.0.1')` explícito | inalcançável de fora |
| 2 | guarda de loopback no socket | `403` |
| 3 | allowlist do header `Host` (anti DNS rebinding) | `403` |
| 4 | token de sessão por inicialização | `401` |
| 5 | `Origin` + método em mutação (anti CSRF) | `403` / `405` |

Mais: CSP sem `unsafe-inline`, `nosniff`, `no-referrer`, `X-Frame-Options:
DENY`, `no-store` nas rotas de dados, e **nenhum** `Access-Control-Allow-Origin`.

O token vai no **fragmento** da URL (`#token=`), não na query: fragmento não é
enviado ao servidor, não entra em log e não vaza por `Referer` (ADR-0003).

Arquivos estáticos vêm de um mapa explícito de rota → arquivo. Não existe
caminho arbitrário a percorrer, então não existe path traversal (ADR-0009).

---

## Seus dados

- Ficam em `dados/financas.db`. Só nesta máquina.
- `dados/`, `importar/` e `.env` estão no `.gitignore`.
- Nenhum dado real entra em teste, fixture, log ou commit. As fixtures são
  100% sintéticas.
- Backups em `dados/backups/`. **`dados/` não é versionado — copie para um
  disco externo se quiser cópia fora da máquina.**

---

## Pendências de validação

Suposições **não confirmadas**. Chute em app financeiro é bug com atraso, então
elas estão marcadas com `TODO(validar)` no código e listadas aqui.

| # | Pendência | Onde | Impacto |
|---|---|---|---|
| 1 | O Nubank joga o centavo residual do parcelamento na primeira ou na última parcela? Assumi a última | `money.mjs`, ADR-0004 | 1 centavo numa parcela. A soma total permanece exata |
| 2 | Layout exato do CSV de extrato e do CSV de fatura do Nubank | Fase 2 | mitigado: o mapeamento de colunas é assistido e salvo como perfil |
| 3 | O PDF de fatura do Nubank omite o ano nos lançamentos? Em que casos? | `pdf-fatura.mjs` | **mitigado**: o ano é derivado do mês de referência, a virada de ano tem teste, e a tela avisa quando derivou |
| 4 | A Pluggy retorna parcelas futuras para o Nubank? **Não confirmado** | `pluggy.mjs` | por isso a projeção de fatura **não usa** `/bills` |

**Não me peça, e eu não vou pedir, dado financeiro real colado no chat.** Para
entender um formato, descreva a estrutura ou gere um arquivo anonimizado.

---

## Pluggy (Open Finance) — opt-in, DESLIGADA por padrão

> ⚠️ **Ao usar a Pluggy, seus dados financeiros transitam e ficam armazenados
> na infraestrutura da Pluggy.** Isso **contraria** o requisito de "tudo local"
> deste projeto. É exatamente por isso que a integração é opt-in e vem
> desligada.

Não existe API oficial do Nubank para pessoa física. A `pynubank` está morta
desde ago/2023 (o banco passou a exigir verificação facial) — **não vou tentar
usá-la**: não funciona e cria risco de bloqueio da conta.

Para ligar: preencha `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET` e
`PLUGGY_ITEM_ID` em `.env` (copie de `.env.example`), e ligue em **Ajustes**.
As credenciais são lidas só pelo servidor e **nunca** são enviadas ao
navegador — a tela vê apenas se cada uma está preenchida.

O caminho é `Pluggy → área de espera → revisão + dedupe → você confirma →
lançamentos`. **Nada escreve direto nos seus lançamentos** (ADR-0025).

**Limitações conhecidas**, mostradas também na tela:

- a Pluggy busca ~12 meses de transações de cartão na conexão inicial e depois
  atualiza apenas os **últimos 7 dias**;
- uma transação `PENDING` pode virar `POSTED` e mudar de valor, inclusive fora
  dessa janela — a área de espera guarda o valor anterior e mostra o que mudou;
- **não está confirmado** se `/bills` traz parcelas futuras do Nubank.

Desligada, **nenhuma requisição sai** — há teste que conta as chamadas e exige
zero.

---

## Estrutura

```
financas/
├─ iniciar.bat            ENTRADA
├─ backup-agora.bat
├─ servidor.mjs           bootstrap: valida, prepara, escuta, abre o navegador
├─ src/
│  ├─ app.mjs             montagem (usado pelo bootstrap e pelos testes)
│  ├─ core/               money · datas · db · migracoes · backup · log
│  ├─ migrations/         001…009  (uma transação cada, checksum imutável)
│  ├─ dominio/            contas · categorias · transacoes · importacao
│  │                      faturas · parcelamentos · reconciliacao
│  │                      assinaturas · orcamentos · fluxo · relatorios
│  │                      pluggy · invariantes · auditoria
│  ├─ importadores/       ofx · csv · pdf-fatura · dedupe
│  ├─ integracoes/        pluggy-api.mjs   ← ÚNICO módulo que fala com a rede
│  ├─ http/               seguranca.mjs · rotas.mjs · api.mjs
│  ├─ ferramentas/        backup-agora.mjs
│  └─ web/                index.html · app.js · telas.js · componentes.js
│                         formato.js · estilo.css   (ES modules, sem bundler)
├─ dados/                 financas.db + backups/     [gitignored]
├─ importar/              onde você joga OFX/CSV/PDF  [gitignored]
├─ tests/                 317 testes, node --test
├─ fixtures/              100% sintéticas
└─ docs/                  schema.md · decisoes.md (29 ADRs)
```

---

## Fases

| Fase | Escopo | Estado |
|---|---|---|
| **0** | `.bat`, servidor endurecido, banco, migrations, backups, money, datas | **✅** |
| **1** | contas, transações, categorias, tabela virtualizada, FTS5, audit log | **✅** |
| **2** | importadores OFX + CSV + PDF, mapeamento, dedupe, desfazer lote | **✅** |
| **3** | faturas, parcelamentos, competência vs. caixa, reconciliação | **✅** |
| **4** | assinaturas, orçamentos, projeção de fluxo, alertas | **✅** |
| **5** | relatórios, exportação CSV, Pluggy opt-in | **✅** |
| **6** | acessibilidade, 50.000 registros, DoD como teste | **✅** |
