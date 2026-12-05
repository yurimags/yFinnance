# PROMPT: AUDITORIA RETROATIVA, as doze skills passam pelo app inteiro

> **Para quem executa:** este arquivo é a ordem de serviço. O estado vivo mora em
> **`docs/ANDAMENTO-AUDITORIA-SKILLS.md`**, que você cria no passo A.0 e atualiza
> **durante** a execução, nunca depois.

**De onde isto vem:** em 28/09/2026 foram instaladas doze skills do skills.sh em
`.claude/skills/` (commit `c0fe6ac`), escolhidas para a segurança, os testes e o
back-end de um app financeiro. Nenhuma delas foi aplicada ao código que já
existe. Esta ordem de serviço aplica todas, retroativamente.

**Objetivo:** cada skill roda sobre o código existente, os achados viram um
backlog único e deduplicado, e os de severidade **Crítica** e **Alta** são
corrigidos com um teste que prova a correção.

**Critério de pronto:** doze relatórios em `docs/auditoria/`, um consolidado
triado, todo achado Crítico ou Alto corrigido com teste verde (ou levado ao
dono como decisão), e a suíte inteira em `fail 0` no fim.

**Arquitetura:** Postgres/Supabase multi-assinante com isolamento por schema
(ADR-0060, ADR-0065, ADR-0067); API como função Vercel sem disco; cobrança por
Stripe hospedado, com o app nunca vendo cartão (ADR-0045); assistente do
Telegram por webhook, interpretado pelo Claude (ADR-0063).

**Pilha:** Node 22+, uma dependência (`pg` 8.23.0), `node --test` nativo, sem
bundler, sem framework, front vanilla em `src/web/`.

---

## §0 O que esta auditoria NÃO é

⛔ **Não é a Fase T.** `PROMPT-SAAS-FASE-T.md` e `docs/ANDAMENTO-FASE-T.md` não
são tocados. O andamento da Fase T tem mudança não commitada do dono, e ela fica
como está.

⛔ **Não é refactor.** Nada é reescrito para agradar a uma skill. Um achado sem
cenário de falha concreto não é achado, é opinião, e fica fora do consolidado.

⛔ **Os ADRs são lei.** Quando uma skill recomenda o contrário de um ADR, isso
vira **decisão pendente do dono**, nunca mudança silenciosa. Os conflitos já
previstos:

| skill | o que ela recomenda | o que vale aqui |
|---|---|---|
| `node` | TypeScript com type stripping | o app é `.mjs` puro. Use os princípios, descarte os exemplos em TS |
| `multi-tenant-safety-checker` | isolamento por RLS | o isolamento é por **schema** (ADR-0060, ADR-0065). Traduza cada verificação para `search_path`, resolução de schema e allowlist |
| `stripe-best-practices` | o SDK oficial, na versão mais nova | o app chama a API por `fetch`, com uma dependência só. Aplique o conteúdo, não o SDK |
| `property-based-testing` | fast-check | seria dependência nova. Ver a decisão D-1 no A.11 |

---

## §1 A regra de ouro: o andamento é atualizado em tempo real

**Antes de começar um passo:** marque `EM ANDAMENTO` no placar e abra a linha no
diário.

**Ao terminar:** marque `OK` e **cole a evidência real** (a saída do comando, o
caminho do relatório com a contagem de achados). Passo sem evidência não está
`OK`.

**Quando falhar:** marque `FALHOU`, cole o erro **literal** e abra uma linha nos
achados.

⚠️ **Nunca marque `OK` por antecipação.** ⚠️ **Se parar no meio**, o arquivo tem
que dizer exatamente onde parou, para outra sessão continuar sem refazer nada.

---

## §2 Restrições que valem em todo passo

1. **Uma dependência: `pg`.** Nada entra em `package.json`, nem em
   `devDependencies`, sem aprovação explícita do dono.
2. **Quatro saídas de rede, e a lista é fechada por teste:** Postgres, Stripe,
   Telegram e Claude. Nenhuma correção abre uma quinta.
3. **O banco de dev é frágil, e isso está medido** (memórias do projeto):
   - antes de qualquer rodada, cronometre `tests/conexao.test.mjs`. De 2 a 3 s
     por caso, a instância está saudável. Perto de 100 s, está estrangulada:
     **pare**, registre, e não insista, porque cada tentativa gasta mais crédito;
   - `npm run banco:limpar-testes -- --confirmar` **antes e depois** de toda
     rodada da suíte inteira;
   - rodada longa vai com o `run_in_background` da ferramenta, **nunca** com
     `nohup`. Interromper a suíte é matar a árvore inteira de processos `node`;
   - os passos A.1 a A.10 são leitura de código e **não precisam de banco**.
4. **Nada em produção.** Sem `vercel --prod`, sem escrita no Stripe (o conector
   é live e somente-leitura), sem tocar o banco de produção. Os testes ofensivos
   (`offensive-business-logic`, `llm-prompt-injection`) rodam contra o código e
   contra o ambiente local ou de preview, **nunca** contra produção, e nunca
   disparam payload em massa contra a API do Claude.
5. **Nenhum segredo em relatório.** Não copie valores do `.env`, tokens,
   `DATABASE_URL` nem dado de assinante. O repositório é privado (verificado em
   30/09/2026: a API pública do GitHub devolve 404), mas relatório de
   vulnerabilidade continua sendo sensível.
6. **Toda correção segue o mesmo ciclo:** teste vermelho primeiro, depois a
   correção, depois `test-guard` sobre o teste e `differential-review` sobre o
   próprio diff. Um commit por achado, no padrão `fix(seguranca): AUD-NNN ...`.
7. **Trabalhe na branch `auditoria/skills`**, criada a partir da `master`. Não
   faça push sem o dono pedir.
8. **Não refaça diagnóstico que já existe.** Leia `docs/qa-relatorio-estresse*.md`
   e os `docs/ANDAMENTO-FASE-*.md` antes de reportar algo como novo.

---

## §3 Leitura obrigatória antes do A.1

- `README.md`
- `docs/decisoes.md`: o índice inteiro e, na íntegra, os ADRs 0041, 0045 e 0060
  a 0067
- `docs/schema.md`, `docs/admin.md`, `docs/estado-final.md`
- `docs/qa-relatorio-estresse-postgres.md`
- as memórias do projeto (`MEMORY.md` e os arquivos que ele aponta)

---

## §4 O mapa: cada skill e o seu alvo

Toda skill é invocada **pelo nome**, com a ferramenta de skills, no início do
seu passo.

| passo | skill | alvo principal |
|---|---|---|
| A.1 | `security-threat-model` | o repositório inteiro. É o insumo de todos os outros passos |
| A.2 | `sharp-edges` | `src/core/env.mjs`, `modo.mjs`, `conexao.mjs`, `tenant.mjs`, `esquemas.mjs`, `src/http/seguranca.mjs`, `tenants.mjs`: APIs internas em que o caminho fácil é o inseguro |
| A.3 | `multi-tenant-safety-checker` | `src/core/tenant.mjs`, `assinantes.mjs`, `esquemas.mjs`, `src/http/tenants.mjs`, `src/dominio/admin.mjs`. O caso conhecido do ADR-0065 (schema inexistente resolve em `util`, em silêncio) é o ponto de partida |
| A.4 | `offensive-business-logic` | `src/dominio/`: `transacoes`, `parcelamentos`, `faturas`, `orcamentos`, `reconciliacao`, `assinaturas`, `importacao`, `admin`, e `src/cobranca.mjs`. Valor negativo, centavo perdido, corrida em saldo, parcela duplicada, estado de assinatura pulado |
| A.5 | `llm-prompt-injection` | `src/dominio/assistente.mjs`, `interpretar.mjs`, `entrada.mjs`, `src/integracoes/ia.mjs`, `telegram.mjs`. Injeção direta pelo Telegram e indireta por descrição de transação importada |
| A.6 | `stripe-best-practices` | `src/integracoes/stripe.mjs`, `src/cobranca.mjs`, a rota `/api/stripe/webhook` em `src/http/api.mjs` e `rotas.mjs`: assinatura do webhook, chaves, modo de teste |
| A.7 | `api-idempotency-retry` | os dois webhooks (Stripe e Telegram), a importação de extratos (`importadores/dedupe.mjs`) e toda rota `POST` que cria dinheiro ou registro |
| A.8 | `lgpd` | `src/core/exclusao.mjs`, `backup.mjs`, `log.mjs`, `src/dominio/auditoria.mjs`, `src/ferramentas/varrer-retencao.mjs`, `excluir-assinante.mjs`, `restaurar-tenant.mjs`, e o que o app diz ao titular |
| A.9 | `node` | todo `src/` e `api/`: tratamento de erro, promessa sem `await`, `multipart.mjs`, configuração por ambiente, testes instáveis |
| A.10 | `differential-review` | o histórico: os commits desde a abertura da Fase M (ADR-0060) que tocam `src/http`, `src/core`, `src/integracoes` e `src/dominio/{auth,admin,exclusao}` |
| A.11 | `property-based-testing` | `src/core/money.mjs`, `datas.mjs`, `src/dominio/parcelamentos.mjs`, `faturas.mjs`, `invariantes.mjs`, `src/importadores/{csv,ofx,dedupe}.mjs`, `src/web/formato.js` |
| A.12 | `test-guard` | os 64 arquivos de `tests/` e todo teste escrito no A.11 |

---

## §5 Ordem de execução

### A.0 Preparar
- Crie a branch `auditoria/skills`.
- Confirme que as doze skills aparecem na sessão. Se alguma faltar, **pare** e
  diga qual.
- Crie `docs/ANDAMENTO-AUDITORIA-SKILLS.md` com placar (A.0 a A.15), diário,
  achados, decisões pendentes e portões, no mesmo formato dos
  `ANDAMENTO-FASE-*.md`.
- Crie `docs/auditoria/`.

### A.1 a A.10: as auditorias de leitura
Cada passo produz `docs/auditoria/NN-<skill>.md` com os achados no formato do
§6. Nenhum passo corrige nada: **achar e corrigir são fases separadas**, para a
triagem enxergar a mesma causa vista por duas skills.

No A.10, registre no relatório o commit inicial escolhido e o motivo da escolha.

### A.11 Testes baseados em propriedade
⛔ **Decisão D-1, que é do dono:** fast-check (dependência nova) ou um gerador
próprio com semente fixa, escrito em `tests/` sobre `node:test`. **O default
recomendado é o gerador próprio**, porque preserva a regra de uma dependência.
Pergunte antes de começar, com opções clicáveis.

Propriedades que valem ser testadas primeiro:
- a soma das parcelas é igual ao total, em centavos, para qualquer total e
  qualquer número de parcelas;
- nenhum arredondamento cria ou destrói um centavo;
- `interpretar(formatar(x)) == x` para valores em R$;
- importar o mesmo extrato duas vezes dá o mesmo resultado que importar uma vez;
- o fechamento de fatura cai certo em meses de 28, 29, 30 e 31 dias.

Propriedade que passa entra em commit. Propriedade que encontra
contraexemplo **vira achado**, com o contraexemplo mínimo colado, e o conserto
espera o A.14.

### A.12 Revisão dos testes
`test-guard` sobre a suíte existente e sobre os testes novos. Teste que não
testa nada, que depende de ordem ou que só confirma o mock vira achado.

### A.13 Triagem e ponto de parada
Consolide tudo em `docs/auditoria/00-consolidado.md`:
- IDs `AUD-001` em diante, deduplicados: a mesma causa vista por duas skills é
  **um** achado, com as duas origens citadas;
- severidade: **Crítica** (vaza dado entre assinantes, perde ou cria dinheiro,
  executa ação sem autorização), **Alta**, **Média**, **Baixa**;
- a coluna "conflita com ADR?" preenchida em todo achado.

⛔ **PARE AQUI.** Mostre ao dono a tabela-resumo (a contagem por severidade e a
lista dos Críticos e Altos) e pergunte, com opções clicáveis, se segue para o
A.14 com Críticos e Altos, só com Críticos, ou se ele quer rever a lista antes.

### A.14 Correções
Na ordem de severidade, cada achado no ciclo do §2 item 6. Achado que conflita
com ADR não é corrigido: vai para as decisões pendentes, com a recomendação
escrita.

Depois de cada lote de até cinco correções: `tests/conexao.test.mjs`
cronometrado e, se a instância estiver saudável, os arquivos de teste afetados.

### A.15 Encerramento
- Limpe os schemas de teste, rode a suíte inteira em background, limpe de novo.
- Cole o bloco com `ℹ fail 0` no andamento.
- Atualize `README.md` e `docs/decisoes.md` **somente** se algum comportamento
  mudou. Um ADR novo só nasce se o dono decidiu algo novo.
- Médios e Baixos ficam em `docs/auditoria/00-consolidado.md` como backlog, com
  a recomendação de em qual fase entram.

---

## §6 O formato de um achado

```markdown
### AUD-NNN: <o defeito, em uma linha>
- **Skill de origem:** <nome> (e outras, se deduplicado)
- **Onde:** `src/caminho/arquivo.mjs:linha`
- **Severidade:** Crítica | Alta | Média | Baixa
- **Cenário de falha:** <entrada ou estado concreto → resultado errado>
- **Prova:** <trecho de código, contraexemplo ou comando com a saída>
- **Correção proposta:** <o mínimo que resolve>
- **Conflita com ADR?** não | sim, ADR-00NN, porque <motivo>
- **Status:** aberto | corrigido em `<hash>` | decisão do dono
```

---

## §7 As duas saídas: como esta auditoria termina

**Saída completa:** A.0 a A.15 em `OK`, todo Crítico e Alto corrigido ou
levado ao dono, suíte em `fail 0`, branch pronta para o dono decidir o merge.

**Saída parcial (a honesta):** se o banco estrangular ou o dono pedir para
parar, o andamento diz em qual passo parou, o que ficou aberto e o que a
próxima sessão faz primeiro. Uma saída parcial bem escrita vale mais que uma
completa com evidência inventada.

---

## §8 Se você é um agente lendo isto do zero

1. Abra `docs/ANDAMENTO-AUDITORIA-SKILLS.md`. Se ele existir, continue de onde
   parou. Se não existir, comece pelo A.0.
2. Leia o §3 inteiro antes de invocar qualquer skill.
3. Achar e corrigir são fases separadas. Não corrija nada antes do A.13.
4. Diante de qualquer dúvida sobre um ADR, o ADR vence e a dúvida vira decisão
   do dono.
