# ANDAMENTO: Auditoria retroativa das doze skills

> ## ⛔ ESTE ARQUIVO É O ESTADO DA EXECUÇÃO. ATUALIZE-O EM TEMPO REAL.
>
> **Toda vez que um passo muda de estado, este arquivo muda junto, na mesma
> resposta, antes de começar o passo seguinte.**
>
> | evento | o que atualizar |
> |---|---|
> | comecei um passo | status `EM ANDAMENTO`, hora de início, linha no diário |
> | terminei um passo | status `OK`, a **evidência** (saída real, caminho do relatório com a contagem) |
> | um passo falhou | status `FALHOU`, o erro **literal**, linha no §5 |
> | descobri algo novo | linha no §5 (achados de operação) ou §6 (decisões pendentes) |
>
> ⚠️ **Evidência não é descrição.** ⚠️ **Nunca marque `OK` por antecipação.**

**Auditoria:** as doze skills do commit `c0fe6ac` aplicadas ao código existente
**Aberta em:** 30/09/2026
**Prompt:** `PROMPT-AUDITORIA-SKILLS.md`
**Branch:** `auditoria/skills`, criada a partir da `master` em `c0fe6ac`
**Última atualização deste arquivo:** 30/09/2026, A.0 em andamento

---

## 0. LEIA ISTO ANTES DE CONTINUAR

- Achar e corrigir são fases separadas. **Nada é corrigido antes do A.13.**
- Os ADRs são lei. Skill que recomenda o contrário de um ADR vira decisão
  pendente do dono (§6), nunca mudança silenciosa.
- `docs/ANDAMENTO-FASE-T.md` tem mudança não commitada do dono e **não é
  tocado** nesta auditoria. Nenhum `git add -A`: só arquivos nomeados.

---

## 1. A régua: o que é "pronto"

Doze relatórios em `docs/auditoria/`, um consolidado triado, todo achado
Crítico ou Alto corrigido com teste verde (ou levado ao dono como decisão), e a
suíte inteira em `fail 0` no fim.

---

## 2. Placar

| # | Passo | Estado | Evidência |
|---|---|---|---|
| **A.0** | Preparar: branch, skills, andamento, `docs/auditoria/` | ✅ `OK` | §3: branch criada, 12 de 12 skills, banco de dev **pausado** (O-1) |
| **A.1** | `security-threat-model` | ✅ `OK` | `docs/auditoria/01-security-threat-model.md`, 304 linhas: 0 Crítica, 1 Alta, 2 Médias; 23 caminhos de abuso repassados ao A.2 a A.10 |
| **A.2** | `sharp-edges` | ✅ `OK` | `docs/auditoria/02-sharp-edges.md`: 0 Crítica, 1 Alta, 3 Médias, 3 Baixas; C-05, C-14, C-15 e C-17 confirmados, C-16 refutado (é o E-7 da Fase S) |
| **A.3** | `multi-tenant-safety-checker` | ✅ `OK` | `docs/auditoria/03-multi-tenant-safety-checker.md`: 0 Crítica, 1 Alta, 0 Média, 1 Baixa; as duas cintas do ADR-0065 cobrem todo chamador; o qa-postgres A **atravessa** a fronteira de schema (A3-01 e o caminho do savepoint) |
| **A.4** | `offensive-business-logic` | ✅ `OK` | `docs/auditoria/04-offensive-business-logic.md`: 0 Crítica, 2 Altas, 6 Médias, 1 Baixa (8 com ID; A4-01 é a mesma causa do A1-01) |
| **A.5** | `llm-prompt-injection` | ✅ `OK` | `docs/auditoria/05-llm-prompt-injection.md`: 0 Crítica, 1 Alta, 3 Médias, 1 Baixa |
| **A.6** | `stripe-best-practices` | ✅ `OK` | `docs/auditoria/06-stripe-best-practices.md`: 0 Crítica, 0 Alta, 4 Médias, 1 Baixa |
| **A.7** | `api-idempotency-retry` | ✅ `OK` | `docs/auditoria/07-api-idempotency-retry.md`: 0 Crítica, 2 Altas, 2 Médias, 1 Baixa (o auditor caiu no limite depois de gravar o relatório; conferido completo) |
| **A.8** | `lgpd` | ✅ `OK` | `docs/auditoria/08-lgpd.md`: 0 Crítica, 2 Altas, 9 Médias, 1 Baixa; A8-04 conferido pelo coordenador (`grep` acha só a definição de `expurgarArquivosVencidos`, `src/dominio/importacao.mjs:197`, sem chamador) |
| **A.9** | `node` | ✅ `OK` | `docs/auditoria/09-node.md`: 0 Crítica, 3 Altas, 1 Média, 3 Baixas; A9-01 conferido pelo coordenador (nenhum `on('error')` em `conexao.mjs`/`banco.mjs`) |
| **A.10** | `differential-review` | ✅ `OK` | `docs/auditoria/10-differential-review.md`: base `47f629e`, 22 commits revisados; 0 Crítica, 0 Alta, 3 Médias; A10-01 conferido pelo coordenador (`src/http/api.mjs:1571`, `encerrarSessao` sem `await`) |
| **A.11** | `property-based-testing` | ✅ `OK` | `tests/propriedades.test.mjs`: **14 de 14** (`ℹ pass 14 · ℹ fail 0`, 22,3 s); `docs/auditoria/11-property-based-testing.md`: 3 contraexemplos viraram achados (1 Alta, 1 Média, 1 Baixa) |
| **A.12** | `test-guard` | ✅ `OK` | `docs/auditoria/12-test-guard.md`: 65 arquivos revisados; 0 Crítica, 5 Altas, 9 Médias, 5 Baixas; seis execuções, todas sobre cópias no scratchpad |
| **A.13** | Triagem e ponto de parada | ✅ `OK` | `docs/auditoria/13-triagem.md`: 79 achados, 77 causas, 18 Altos; D-3 a D-6 decididas pelo dono em 16/11/2026 |
| **A.14** | Correções | ✅ `OK` | os 18 Altos (AUD-001 a AUD-018) corrigidos com teste, um commit cada; revisão independente da branch: 1 Crítico e 4 de 5 Importantes corrigidos, o quinto virou N-8. Suíte inteira depois de tudo: `ℹ tests 965 · ℹ pass 965 · ℹ fail 0` |
| **A.15** | Encerramento | ✅ `OK` | incorporada à `master` em 17/11/2026 com o sim do dono (`merge --no-ff`, commit `59db060`); árvore idêntica à da branch, cuja suíte fechou em 965 de 965. **Sem push.** |

**Legenda:** ⬜ `PENDENTE` · 🟡 `EM ANDAMENTO` · ✅ `OK` · 🔴 `FALHOU` · ⏸️ `BLOQUEADO`

---

## 3. Detalhe por passo

### A.0: Preparar

**Estado:** ✅ `OK`, 30/09/2026

**Evidência 1: a branch**

```
$ git checkout -b auditoria/skills
Switched to a new branch 'auditoria/skills'
```

**Evidência 2: as doze skills, em disco e na sessão**

```
$ ls .claude/skills/
api-idempotency-retry
differential-review
lgpd
llm-prompt-injection
multi-tenant-safety-checker
node
offensive-business-logic
property-based-testing
security-threat-model
sharp-edges
stripe-best-practices
test-guard
```

As doze aparecem também na lista de skills da sessão. Nenhuma falta.

**Evidência 3: `docs/auditoria/` criada e este arquivo aberto.**

**Evidência 4: a saúde do banco de dev, medida antes de tudo (§2 item 3)**

```
$ node --import=./tests/setup.mjs --test tests/conexao.test.mjs
✔ DoD — nenhum host de Postgres literal em src/; a quarta saída só existe via variável de ambiente (10.0101ms)
✔ DoD — as três saídas HTTPS declaradas continuam três (regra 9) (6.398ms)
✔ conexao.pool — recusa sem DATABASE_URL, em vez de conectar a lugar nenhum (0.7153ms)
✖ smoke — conecta no Postgres de desenvolvimento, roda select 1, fecha (1100.0814ms)
  error: (ENOTFOUND) tenant/user postgres.<ref-do-dev> not found
ℹ tests 4 · pass 3 · fail 1 · duration_ms 1261.8437
```

Falha rápida (1,1 s), então **não** é estrangulamento. O conector da Supabase
confirma o motivo: `get_project` devolve `"status":"INACTIVE"`. O projeto de dev
está **pausado** (o plano grátis pausa por inatividade). Ver o achado O-1 e a
decisão D-2.

**Consequência:** A.1 a A.10 seguem, porque são leitura de código. O A.11 e o
A.12 só rodam teste contra o banco se o dono decidir a D-2.

**Estado final do A.0:** ✅ `OK`. Branch, skills, andamento e pasta prontos; a
saúde do banco foi medida e registrada.

---

## 4. Diário de execução

| data | passo | evento |
|---|---|---|
| 30/09/2026 | A.0 | aberto; branch `auditoria/skills` criada; doze skills conferidas |
| 30/09/2026 | A.0 | `conexao.test.mjs`: 3 de 4, o smoke falha em 1,1 s; projeto Supabase de dev `INACTIVE` |
| 30/09/2026 | A.0 | `OK` |
| 30/09/2026 | §3 | lidos: README (como roda, cobrança, 11 regras, segurança, dados, assistente), índice de `decisoes.md` e na íntegra ADR-0041, 0043, 0045, 0060 a 0067; `admin.md` inteiro; `schema.md` (convenções, `util`); `estado-final.md` §4 e §6; `qa-relatorio-estresse-postgres.md` inteiro; as memórias do projeto |
| 30/09/2026 | §3 | já diagnosticado, **não** é achado novo: qa-postgres A (handle `Banco` com `#cliente`/`#profundidade` compartilhado, **ainda no código** em `src/core/banco.mjs:104`), B (sem freio por IP no login), C (corrida da cota não medida) |
| 30/09/2026 | A.1 | `EM ANDAMENTO` |
| 30/09/2026 | A.1 | `OK`: relatório com 3 achados (A1-01 Alta: o vínculo por e-mail do Payment Link sobrescreve os ids do Stripe de um assinante existente); a skill manda validar premissas com o dono, e as três perguntas abertas estão no relatório |
| 30/09/2026 | A.2 a A.10 | `EM ANDAMENTO`, em paralelo, um auditor por passo, cada um só escreve o próprio relatório; A.10 parte de `47f629e` (a M.0, que registra o ADR-0060) |
| 30/09/2026 | D-1, D-2 | **decididas pelo dono**: gerador próprio com semente fixa (D-1); reativar o Supabase de dev no início do A.11 (D-2) |
| 30/09/2026 | A.5, A.6, A.7 | `OK` |
| 30/09/2026 | A.5 | A5-01 **reproduzido pelo coordenador**, independente do auditor: `node -e` com a 1ª regex de `acharValor` (`src/dominio/interpretar.mjs:84`) sobre a saída de `emTexto` (`src/integracoes/ia.mjs:147`): `R$ 1234,56 -> 123`, `R$ 25000,00 -> 250`, `R$ 999,99 -> 999,99`. Candidato a Crítica na triagem (grava valor errado) |
| 30/09/2026 | A.2, A.3, A.4, A.8, A.9, A.10 | interrompidos pelo limite de uso da conta (HTTP 429), sem relatório gravado; retomados com o contexto de cada auditor preservado depois do reinício do limite (O-3) |
| 30/09/2026 | A.2, A.3, A.8, A.9, A.10 | `OK` depois da retomada; falta o A.4 |
| 30/09/2026 | A.4 | `OK`. **A.1 a A.10 fechados: dez relatórios em disco** |
| 30/09/2026 | A.11 | `EM ANDAMENTO`; skill `property-based-testing` invocada; D-2 executada: `restore_project` no Supabase de dev → `{"success":true}` |
| 30/09/2026 | A.11 | projeto `COMING_UP` → `ACTIVE_HEALTHY`; `conexao.test.mjs` cronometrado: **4 de 4**, smoke em 241 ms, parede 763 ms → instância saudável |
| 30/09/2026 | A.11 | exploração no scratchpad (≈20 mil casos por propriedade + calendário 1900-2100): 2 contraexemplos puros (valor `R$` sem milhar; vencimento = fechamento em mês curto) |
| 30/09/2026 | A.11 | 1ª rodada da suíte: 13 de 14; a de importação achou o 3º contraexemplo (linha repetida no extrato → 409 e nada importado), reduzido ao caso mínimo contra o banco. Entrou na suíte a versão sem repetição, com o comentário apontando o achado |
| 30/09/2026 | A.11 | 2ª rodada: **14 de 14**; portões do §7 conferidos (sem segredo real nos relatórios, `git diff master -- src/ package.json` vazio); `OK` |
| 16/11/2026 | retomada | projeto parado desde 30/09; o dono relatou que não conseguia fazer login. Supabase de dev `INACTIVE` de novo (O-1); `restore_project` → `{"success":true}`, `ACTIVE_HEALTHY` em cerca de 8 min. Plano da retomada: `docs/superpowers/plans/2026-11-16-voltar-a-funcionar.md` |
| 16/11/2026 | login | `conexao.test.mjs`: **4 de 4**, smoke em 608 ms → instância saudável. `auth.test.mjs` + `auth-http.test.mjs` + `sessao-tenant.test.mjs`: `ℹ tests 48 · ℹ pass 48 · ℹ fail 0`, 63 s |
| 16/11/2026 | login | app hospedado de pé em `localhost:8734` (assinante único `dev-conferencia-local`, 4 migrations de tenant aplicadas na subida). Fluxo pela API, com conta de teste: `registrar 201` → `eu 200 modo sessao` → `logout 200` (cookie `Max-Age=0`) → `eu 200 usuario null` → `login senha errada 401` → `login 200` → `refresh 200` → `eu 200` → `estado {precisa_criar_conta:false, exige_login:true}` |
| 16/11/2026 | login | preview `yfinnance-preview.vercel.app`: `/api/saude 200` (10,9 s, cold start), `/api/auth/estado 200 {precisa_criar_conta:false, exige_login:true}`, `/ 200`. **A entrada pelo navegador com a conta do dono não foi feita pelo agente** (a senha é do dono); fica como conferência dele (O-4) |
| 16/11/2026 | A.13 | triagem escrita. Reconferência: zero commits em `src/` e `api/` desde 29/09, então todo achado segue de pé; A5-01 reexecutado (`R$ 1234,56` → R$ 123,00) e A9-01 conferido por busca. Nenhum Alto conflita com ADR. Ponto de parada: D-3 a D-6 |
| 16/11/2026 | A.14 | plano em `docs/superpowers/plans/2026-11-16-correcoes-da-auditoria.md`. 18 correções, cada uma com o teste vermelho antes; os quatro testes cegos (AUD-015 a 018) provados contra sabotagem. Suíte inteira: 958 de 958 |
| 16/11/2026 | A.14 | revisão independente da branch inteira: achou regressão crítica na AUD-002 (número pontuado que não é dinheiro vencia o valor) e cinco importantes; corrigidos, menos o I2, que é a causa-raiz do qa-postgres A e virou N-8. Em aberto para o dono: D-7 e N-3 a N-8 no fim da triagem |

---

## 5. Achados de operação

> Os achados de **código** moram em `docs/auditoria/NN-<skill>.md` e, depois
> da triagem, em `docs/auditoria/00-consolidado.md`. Aqui ficam só os da
> execução da própria auditoria.

| # | achado | impacto |
|---|---|---|
| O-6 | Banco fora do ar com o app de pé não foi reproduzido ao vivo: o processo hospedado **recusa subir** sem banco (saída 4), e reproduzir no Vercel exigiria pausar o projeto. Lido no código: `ErroDeConexao` está em `ERROS_DO_OPERADOR` (corpo genérico) e a montagem do contexto em `api/proxy.mjs` não fica em cache quando falha | candidato a caso de teste na triagem: a resposta do `proxy.mjs` com o pooler respondendo `tenant/user not found`. `api/proxy.mjs:464` devolve a mensagem de `ErroDeConfiguracao` no corpo do 503; conferir contra os ADRs se isso é deliberado |
| O-5 | No modo hospedado **não há login pelo navegador em `http://localhost`**: a camada anti-CSRF só aceita `Origin` HTTPS da allowlist (`src/http/seguranca.mjs:238`), e a tela responde `403 Origin não permitido`. Não é defeito, é o desenho; o modo local morreu na Fase O | conferência de tela é no preview (HTTPS). Para API local, mandar `Origin: https://localhost:8734`. O lançador está em `.claude/dev-hospedado.mjs` |
| O-4 | A causa do "não consigo fazer login" de 16/11 foi o banco pausado, e ele **vai pausar de novo** a cada semana sem uso enquanto o plano for o grátis | decisão de infraestrutura do dono antes de vender: plano pago do Supabase. Até lá, reativar com `restore_project` |
| O-3 | Nove auditores em paralelo esgotam o limite de uso da conta: seis caíram com HTTP 429 no meio da leitura | se cair de novo, retomar em lotes menores; o relatório só conta quando está gravado e completo em disco |
| O-2 | Os relatórios por skill usam ID provisório `A<N>-NN`; o `AUD-NNN` do §6 só nasce na triagem do A.13, depois da deduplicação | evita renumerar doze arquivos quando duas skills acharem a mesma causa |
| O-1 | O projeto Supabase de dev está **pausado** (`INACTIVE`), e o pooler responde `tenant/user ... not found`, um erro que parece credencial errada | A.11 e A.12 não rodam teste de banco sem reativar; o sintoma é outro que o do estrangulamento (falha em 1 s, não em 100 s) |

---

## 6. Decisões pendentes do dono

| # | decisão | recomendação | estado |
|---|---|---|---|
| D-2 | Reativar o projeto Supabase de dev (`restore_project`) para o A.11, o A.12 e o A.14 | reativar só no A.11, para não gastar crédito de burst durante a leitura | ✅ **decidida (30/09/2026): reativar no início do A.11** |
| D-1 | A.11: fast-check (dependência nova) ou gerador próprio com semente fixa | gerador próprio, preserva a regra de uma dependência | ✅ **decidida (30/09/2026): gerador próprio** |

---

## 7. Portões: o que não pode ser violado

| portão | como se confere |
|---|---|
| Uma dependência: `pg` | `package.json` sem diff no fim |
| Quatro saídas de rede | nenhuma correção abre uma quinta; o teste da allowlist continua verde |
| Nada em produção | nenhum `vercel --prod`, nenhuma escrita no Stripe, nenhum acesso ao banco de produção |
| Nenhum segredo em relatório | `grep` por `DATABASE_URL=`, `sk_`, `whsec_`, token do Telegram nos relatórios antes de cada commit |
| Nada corrigido antes do A.13 | `git diff master -- src/` vazio até o A.14 |
| Fase T intocada | `docs/ANDAMENTO-FASE-T.md` nunca entra em `git add` |
