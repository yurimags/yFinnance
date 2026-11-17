# Voltar a funcionar: plano de implementação

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: use
> superpowers:subagent-driven-development (recomendado) ou
> superpowers:executing-plans para executar tarefa a tarefa. Os passos usam
> caixas (`- [ ]`) para acompanhamento.

**Objetivo:** o yFinnance sobe, o login funciona de ponta a ponta, e todo achado
Crítico ou Alto da auditoria de 30/09/2026 está corrigido com teste, com a
`auditoria/skills` incorporada à `master`.

**Arquitetura:** nenhuma mudança de arquitetura. O trabalho é provar o que já
existe (login), consolidar doze relatórios em uma lista triada e corrigir
achado por achado, teste primeiro. As correções só são detalhadas depois da
triagem, porque dependem do que o dono decidir nela.

**Stack:** Node 22 (ESM, sem build), `pg` 8.23.0, `node --test`, Postgres no
Supabase (`qogpfhaeqlgznkrwanjl`), front estático em `src/web/`.

**Spec:** `docs/superpowers/specs/2026-11-16-voltar-a-funcionar-design.md`

## Restrições globais

- Uma dependência: `pg`. `package.json` sem diff no fim.
- Quatro saídas de rede (Postgres, Claude, Stripe, Telegram). Nenhuma quinta.
- Nada em produção: nenhum `vercel --prod`, nenhuma escrita no Stripe, nenhum
  acesso ao banco de produção.
- `docs/ANDAMENTO-FASE-T.md` tem mudança não commitada do dono. Nunca entra em
  `git add`. Nenhum `git add -A`: só arquivos nomeados.
- Commits sem atribuição ao Claude (sem `Co-Authored-By`).
- Os ADRs de `docs/decisoes.md` são lei. Correção que contraria um ADR vira
  decisão pendente do dono, nunca mudança silenciosa.
- Nenhum segredo em relatório ou commit (`DATABASE_URL=`, `sk_`, `whsec_`,
  token do Telegram).
- Banco grátis: antes de qualquer rodada longa, medir com
  `tests/conexao.test.mjs`. 2 a 3 s por caso é saudável; perto de 100 s é
  estrangulado, e a regra é parar e esperar, não insistir.
- Rodada longa só pelo `run_in_background` da ferramenta, nunca `nohup`.
  Interromper a suíte é matar a árvore de processos `node`.
- Mudança visual está fora do escopo.

## Foco de revisão

1. **Sessão expirada no meio do uso:** o refresh deve renovar sem derrubar o
   usuário; se o refresh também expirou, a tela de login aparece sem erro cru.
   Coberto na Tarefa 1, passo 4.
2. **Banco pausado de novo:** o erro do pooler (`tenant/user ... not found`)
   parece credencial errada. O app deve responder 503 legível, não 500 com
   detalhe de infraestrutura. Coberto na Tarefa 1, passo 5.
3. **Achado duplicado entre relatórios:** a mesma causa com dois IDs (ex.:
   A4-01 e A1-01) deve virar uma linha só na triagem, para não ser corrigida
   duas vezes nem contada duas vezes. Coberto na Tarefa 2, passo 2.
4. **Correção que quebra outro portão:** cada correção roda a suíte do arquivo
   tocado e as suítes `allowlist`, `isolamento` e `vazamento-*`. Coberto na
   Tarefa 3, passo 4.
5. **Teste que passa pelo motivo errado:** o A.12 achou cinco Altos de teste.
   Toda correção exige ver o teste falhar antes. Coberto na Tarefa 3, passo 2.

---

### Task 1: provar o login

**Arquivos:**
- Ler: `servidor-hospedado.mjs`, `src/dominio/auth.mjs`, `src/http/rotas.mjs:120-170`, `infra/fixture-hospedado.mjs`
- Modificar: `docs/ANDAMENTO-AUDITORIA-SKILLS.md` (linha nova no diário e no §5)
- Testes existentes: `tests/conexao.test.mjs`, `tests/auth.test.mjs`, `tests/auth-http.test.mjs`

**Interfaces:**
- Produz: o veredito "login funciona" ou uma causa raiz documentada, do qual a
  Tarefa 2 depende para rodar testes de banco.

- [ ] **Passo 1: medir a saúde do banco**

Rodar: `node --disable-warning=ExperimentalWarning --import=./tests/setup.mjs --test tests/conexao.test.mjs`
Esperado: `fail 0`, com 2 a 3 s por caso. Se estiver perto de 100 s, parar e
avisar o dono.

- [ ] **Passo 2: rodar as suítes de autenticação**

Rodar: o mesmo comando com `tests/auth.test.mjs tests/auth-http.test.mjs tests/sessao-tenant.test.mjs`
Esperado: `fail 0`. Se falhar, usar superpowers:systematic-debugging antes de
qualquer correção.

- [ ] **Passo 3: subir o app e entrar pelo navegador**

Rodar em segundo plano: `npm run iniciar:hospedado` (porta padrão 8734; exige
`YF_HOSTS` e as duas URLs de banco do `.env`). Se houver migration pendente, o
app recusa servir com 503: rodar `npm run banco:preparar` e
`npm run migrar:frota` antes.
No navegador: `GET /api/auth/estado`, registrar uma conta de teste
(`POST /api/auth/registrar`), entrar (`POST /api/auth/login`), conferir
`GET /api/auth/eu`. Se o registro exigir assinante já provisionado, criar um
com `infra/fixture-hospedado.mjs` e registrar isso no andamento.
Esperado: a tela principal carrega com a conta de teste.

- [ ] **Passo 4: sessão**

Recarregar a página (o refresh por cookie mantém a sessão), sair
(`POST /api/auth/logout`) e conferir que `GET /api/auth/eu` passa a responder
401 e a tela de login reaparece.

- [ ] **Passo 5: conferir o erro com o banco fora**

Sem pausar o projeto: subir o app com `DATABASE_URL` apontando para um host
inválido e chamar `POST /api/auth/login`.
Esperado: 503 com mensagem legível, sem host, usuário ou texto do driver no
corpo. Se vazar, abrir como achado novo na triagem (não corrigir aqui).

- [ ] **Passo 6: registrar e commitar**

Anotar a evidência (saídas reais) em `docs/ANDAMENTO-AUDITORIA-SKILLS.md`.

```bash
git add docs/ANDAMENTO-AUDITORIA-SKILLS.md
git commit -m "docs(auditoria): login provado de ponta a ponta com o banco reativado"
```

---

### Task 2: triagem (A.13)

**Arquivos:**
- Ler: `docs/auditoria/01-security-threat-model.md` a `12-test-guard.md`
- Criar: `docs/auditoria/13-triagem.md`
- Modificar: `docs/ANDAMENTO-AUDITORIA-SKILLS.md` (A.13 para `OK`)

**Interfaces:**
- Produz: `docs/auditoria/13-triagem.md`, com uma linha por causa raiz. A
  Tarefa 3 consome a coluna `decisão`.

- [ ] **Passo 1: extrair todos os achados com ID**

Uma tabela com as colunas: `ID`, `relatório`, `severidade`, `arquivo:linha`,
`causa em uma frase`. A contagem por severidade deve bater com a linha de cada
relatório no placar do andamento; divergência é anotada, não acertada no olho.

- [ ] **Passo 2: deduplicar por causa raiz**

Achados de mesma causa viram uma linha, com todos os IDs originais listados.
A severidade da linha é a maior entre eles.

- [ ] **Passo 3: reconferir cada Alto no código atual**

Para cada Alto, abrir o `arquivo:linha` citado e confirmar que o defeito ainda
existe. Marcar `confirmado`, `refutado` (com o motivo) ou `conflita com ADR-NNNN`.

- [ ] **Passo 4: propor a decisão por linha**

Coluna `decisão`: `corrigir agora` (Crítico e Alto confirmados),
`decisão do dono` (conflito com ADR), `pendência` (Médio e Baixo). Ordenar os
`corrigir agora` com cobrança e isolamento entre assinantes primeiro.

- [ ] **Passo 5: conferir segredos e commitar**

Rodar: `grep -n -E "DATABASE_URL=|sk_(live|test)_|whsec_" docs/auditoria/13-triagem.md`
Esperado: nenhuma linha.

```bash
git add docs/auditoria/13-triagem.md docs/auditoria/12-test-guard.md docs/auditoria/11-property-based-testing.md docs/ANDAMENTO-AUDITORIA-SKILLS.md
git commit -m "docs(auditoria): A.12 e A.13, a triagem consolidada"
```

- [ ] **Passo 6: PONTO DE PARADA**

Apresentar a triagem ao dono e obter a resposta sobre cada `decisão do dono`.
Só então escrever `docs/superpowers/plans/2026-11-16-correcoes-da-auditoria.md`,
com uma tarefa por linha `corrigir agora`, no molde da Tarefa 3. Nenhum arquivo
de `src/` muda antes disso.

---

### Task 3: molde de cada correção (A.14)

Repetida uma vez por linha `corrigir agora` da triagem. Os arquivos, o nome do
teste e as asserções de cada uma são definidos no plano de correções, depois do
ponto de parada.

- [ ] **Passo 1: escrever o teste que reproduz o achado**, no arquivo de teste
  do módulo tocado (`tests/<módulo>.test.mjs`), com o ID do achado no nome do caso.
- [ ] **Passo 2: rodar e ver falhar pelo motivo do achado**, não por erro de
  importação ou de banco.
- [ ] **Passo 3: implementar a correção mínima.**
- [ ] **Passo 4: rodar o arquivo de teste tocado mais**
  `tests/allowlist.test.mjs tests/isolamento.test.mjs tests/vazamento-erro.test.mjs tests/vazamento-infra.test.mjs tests/vazamento-caminho.test.mjs`.
  Esperado: `fail 0`.
- [ ] **Passo 5: marcar a linha como corrigida em `13-triagem.md` e commitar**
  só os arquivos nomeados, com o ID do achado na mensagem.

---

### Task 4: encerramento (A.15)

**Arquivos:**
- Modificar: `docs/ANDAMENTO-AUDITORIA-SKILLS.md`, `docs/estado-final.md` (contagens remedidas)

- [ ] **Passo 1: medir o banco** (comando do passo 1 da Tarefa 1).
- [ ] **Passo 2: suíte inteira, em segundo plano**

Rodar: `npm test`
Esperado: `fail 0`, exceto a falha ambiental conhecida de
`tests/local.test.mjs` (existência de `node_modules`), se ainda se aplicar.
Qualquer outra falha volta para a Tarefa 3.

- [ ] **Passo 3: conferir os portões**

`git diff master -- package.json` vazio; `git status` sem
`docs/ANDAMENTO-FASE-T.md` no índice.

- [ ] **Passo 4: atualizar o andamento e o estado final, e commitar.**
- [ ] **Passo 5: incorporar à `master`**

Só com o sim explícito do dono: `git checkout master`,
`git merge --no-ff auditoria/skills`. Nenhum `push` sem pedido.
