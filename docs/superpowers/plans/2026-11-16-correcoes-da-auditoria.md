# Correções da auditoria: plano de implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: superpowers:executing-plans
> (escolha do dono em 16/11/2026: nesta sessão). Cada tarefa segue
> superpowers:test-driven-development.

**Objetivo:** os 18 achados Altos de `docs/auditoria/13-triagem.md` corrigidos,
cada um com um teste que falha antes e passa depois.

**Arquitetura:** nenhuma mudança de arquitetura. Cada tarefa é uma correção
mínima no arquivo citado. O requisito de cada tarefa é a seção do achado no
relatório de origem (cenário de falha, prova e correção proposta), lida na
íntegra antes de escrever o teste.

**Stack:** Node 22 ESM, `pg` 8.23.0, `node --test`, Postgres no Supabase de dev.

**Spec:** `docs/superpowers/specs/2026-11-16-voltar-a-funcionar-design.md` e
`docs/auditoria/13-triagem.md`.

## Decisões do dono (16/11/2026)

- **D-3:** na exclusão a pedido do titular com assinatura ativa, o app
  **cancela a assinatura no Stripe e exclui**.
- **D-4:** AUD-002 promovida a **Crítica**.
- **D-5:** AUD-007 corrige **só o servidor**; a tela fica para o redesenho.
- **D-6:** Médios e Baixos viram pendência; A6-01, A6-02 e A6-03 vão para o
  projeto de cobrança.

## Restrições globais

- Uma dependência: `pg`. Quatro saídas de rede. Nenhuma migration nova sem
  necessidade demonstrada pelo achado.
- Nada em produção: nenhum `vercel --prod`, nenhuma escrita no Stripe real,
  nenhum acesso ao banco de produção. O Stripe nos testes é sempre o `buscar`
  injetado.
- `docs/ANDAMENTO-FASE-T.md` nunca entra em `git add`. Só arquivos nomeados.
- Commits sem atribuição ao Claude, com o ID `AUD-NNN` na mensagem.
- Os ADRs são lei. Se a leitura do achado revelar conflito, parar e registrar
  como decisão do dono.
- **`npm test` inteiro só depois da Task 1** (AUD-001), e só com o banco medido
  como saudável por `tests/conexao.test.mjs`.
- Mudança visual fora do escopo.

## Foco de revisão

1. Correção que conserta o caso do relatório e quebra o vizinho: cada tarefa
   roda o arquivo de teste inteiro do módulo, não só o caso novo.
2. AUD-002: valores que já funcionavam (`R$ 1.234,56`, `R$ 23`, `R$ 23,90`,
   `R$ 999,99`, `20 gasolina`) continuam iguais; o teste lista todos.
3. AUD-003: o caminho normal de `fechar()` (sem transação em voo) continua
   soltando o cliente; o teste cobre os dois.
4. AUD-005: falha do Stripe no cancelamento **não** exclui a conta; o titular
   recebe erro legível e nada é apagado.
5. AUD-015 a AUD-018: cada portão corrigido é provado contra uma sabotagem
   (cópia alterada no scratchpad), para não trocar um teste cego por outro.

## Molde de toda tarefa

- [ ] Ler a seção do achado no relatório de origem, inteira.
- [ ] Escrever o teste no arquivo indicado, com o `AUD-NNN` no nome do caso.
- [ ] Rodar e ver falhar pelo motivo do achado.
- [ ] Implementar a correção mínima.
- [ ] Rodar o arquivo de teste inteiro do módulo: `fail 0`.
- [ ] Marcar a linha em `docs/auditoria/13-triagem.md` como `corrigido` e commitar.

Comando de teste, para qualquer arquivo:
`node --disable-warning=ExperimentalWarning --import=./tests/setup.mjs --test <arquivos>`

---

### Task 1: AUD-001, a suíte não dispara a varredura de retenção de verdade

**Achado:** `docs/auditoria/12-test-guard.md`, A12-202.
**Arquivos:** `tests/npm-run.test.mjs:296-307`; se a correção pedir, `src/ferramentas/varrer-retencao.mjs`.
**Pronto quando:** o caso prova a travessia da flag `--aplicar` sem executar a varredura contra o registro do `.env`.

### Task 2: AUD-002 (Crítica), valor com "R$" e sem ponto de milhar

**Achado:** `docs/auditoria/05-llm-prompt-injection.md` A5-01 e `11-property-based-testing.md` A11-02.
**Arquivos:** `src/dominio/interpretar.mjs:84`; teste em `tests/interpretar.test.mjs`.
**Pronto quando:** `R$ 1234,56` → 123456 centavos, `R$ 25000,00` → 2500000, e os cinco casos do Foco de revisão 2 inalterados.

### Task 3: AUD-003, `fechar()` não solta cliente de transação alheia

**Achado:** `docs/auditoria/03-multi-tenant-safety-checker.md` A3-01.
**Arquivos:** `src/core/banco.mjs:380-390` (e `:272-275`, `:161`); teste em `tests/banco.test.mjs` ou `tests/isolamento.test.mjs`.
**Pronto quando:** com uma transação em voo, `fechar()` não devolve o cliente ao pool antes de ela terminar, e o rastro da prova do relatório não se reproduz.

### Task 4: AUD-004, o vínculo por e-mail não religa assinante existente

**Achado:** `docs/auditoria/01-security-threat-model.md` A1-01 e `04-offensive-business-logic.md` A4-01.
**Arquivos:** `src/cobranca.mjs:93-95`; teste em `tests/cobranca.test.mjs`.

### Task 5: AUD-005, a exclusão cancela a assinatura no Stripe (D-3)

**Achado:** `docs/auditoria/08-lgpd.md` A8-01.
**Arquivos:** `src/http/api.mjs:782`, `src/integracoes/stripe.mjs` (função nova `cancelarAssinatura`, mesma saída de rede); testes em `tests/exclusao.test.mjs` e `tests/stripe.test.mjs`.
**Pronto quando:** exclusão com `stripe_subscription_id` chama `DELETE /v1/subscriptions/{id}` antes de apagar; falha do Stripe aborta a exclusão com erro legível.

### Task 6: AUD-006, toque duplo em "Lançar" grava uma vez

**Achado:** `docs/auditoria/07-api-idempotency-retry.md` A7-02.
**Arquivos:** `src/dominio/entrada.mjs:194-196`; teste em `tests/assistente.test.mjs`.

### Task 7: AUD-007, chave de idempotência no lançamento manual, lado do servidor (D-5)

**Achado:** `docs/auditoria/07-api-idempotency-retry.md` A7-01.
**Arquivos:** a rota de criação de lançamento em `src/http/api.mjs` e `src/dominio/transacoes.mjs`; teste em `tests/dominio.test.mjs` ou no arquivo HTTP que já cobre a rota. `src/web/telas.js` **não** é tocado.

### Task 8: AUD-008, extrato com duas compras idênticas no mesmo dia

**Achado:** `docs/auditoria/11-property-based-testing.md` A11-01.
**Arquivos:** `src/dominio/importacao.mjs:429`; teste em `tests/propriedades.test.mjs` (restaurar a versão com repetição) e `tests/importadores.test.mjs`.

### Task 9: AUD-009, ouvinte de `error` no pool e nos clientes

**Achado:** `docs/auditoria/09-node.md` A9-01.
**Arquivos:** `src/core/conexao.mjs:70-74`; teste em `tests/conexao.test.mjs`.

### Task 10: AUD-010, OFX linear

**Achado:** `docs/auditoria/09-node.md` A9-02.
**Arquivos:** `src/importadores/ofx.mjs:53`; teste em `tests/importadores.test.mjs` com teto de tempo para 160 KB.

### Task 11: AUD-011, PDF com teto de descompressão e varredura linear

**Achado:** `docs/auditoria/09-node.md` A9-03.
**Arquivos:** `src/importadores/pdf-fatura.mjs:38-44`; teste em `tests/pdf-fatura.test.mjs`.

### Task 12: AUD-012, exportação com anexo

**Achado:** `docs/auditoria/08-lgpd.md` A8-02.
**Arquivos:** `src/core/backup.mjs:263`; teste em `tests/backup.test.mjs`.

### Task 13: AUD-013, desativar operador e revogar a sessão dele

**Achado:** `docs/auditoria/04-offensive-business-logic.md` A4-02.
**Arquivos:** `src/http/api.mjs:1035`, `src/dominio/admin.mjs`, `docs/admin.md`; teste em `tests/admin.test.mjs`. Rota nova entra nos conjuntos de portão de `src/http/rotas.mjs` que se aplicarem.

### Task 14: AUD-014, barreira contra a suíte no banco errado

**Achado:** `docs/auditoria/02-sharp-edges.md` A2-01.
**Arquivos:** `tests/setup.mjs:38`, `src/ferramentas/limpar-schemas-de-teste.mjs:94-108`; teste em `tests/npm-run.test.mjs` ou arquivo próprio.

### Task 15: AUD-015, o teste da armadilha 60 sobrepõe as transações

**Achado:** `docs/auditoria/12-test-guard.md` A12-101. **Arquivo:** `tests/banco.test.mjs:226-257`.

### Task 16: AUD-016, portões de schema leem todas as migrations

**Achado:** `docs/auditoria/12-test-guard.md` A12-201. **Arquivo:** `tests/pg-schema.test.mjs:33`.

### Task 17: AUD-017, portões estáticos leem `api/proxy.mjs`

**Achado:** `docs/auditoria/12-test-guard.md` A12-203. **Arquivo:** `tests/local.test.mjs:71-84`. Se o 503 de `api/proxy.mjs:464` acusar, tratar conforme o A2-05 (Baixa): exceção nomeada no portão, sem mudar o comportamento.

### Task 18: AUD-018, regex do portão de `/api/saude`

**Achado:** `docs/auditoria/12-test-guard.md` A12-204. **Arquivo:** `tests/webhook.test.mjs:270-275`.

### Task 19: encerramento (A.15)

Igual à Task 4 de `2026-11-16-voltar-a-funcionar.md`: medir o banco, `npm test`
em segundo plano com `fail 0`, portões, andamento, e incorporação à `master` só
com o sim explícito do dono.
