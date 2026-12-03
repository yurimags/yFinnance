# Fechamento do Projeto 2 (redesenho)

Preparado em 03/12/2026. Nada foi integrado, enviado ou publicado. Merge,
push e deploy esperam um sim do dono, cada um.

## Base conferida

| Item | Valor |
| --- | --- |
| `redesenho/parte-8` antes deste registro | `19ae68e`, árvore limpa no checkout isolado |
| Código validado | `d59df93`, 1.083/1.083 em checkout isolado; de `d59df93` a `19ae68e` só há documentação |
| `master` | `f20efa7`, sem worktree que a tenha em uso |
| `origin/master` | `c0fe6ac`; a `master` local está 38 commits à frente |
| `C:\financas` | `redesenho/parte-3` em `1c06106`, 8 arquivos modificados e 5 itens não rastreados do dono, índice vazio |

## 1. Comparação entre `master` e `redesenho/parte-8`

- **Merge-base:** `f20efa7`, que é a própria `master`. A `master` não tem
  nenhum commit fora da Parte 8, portanto **não há conflito possível**: o
  merge pode ser avanço rápido ou merge commit sem conflito.
- **Commits:** 52 até `19ae68e`, mais o deste registro.
- **Tamanho:** 149 arquivos, +10.356 e -4.719 linhas. O peso está em
  `src/web/` (front novo), `src/web/fontes/`, `infra/galeria/`, `tests/` e
  documentação.
- **Servidor:** só dois arquivos. `src/http/api.mjs` ganha
  `GET /api/categorias/sugerir` (leitura pura). `src/http/rotas.mjs` muda o
  mapa de estáticos (módulos novos entram; `anim.js` e `/vendor/` saem).
- **Sem mudança em:** schema, migrations, `package.json`, `vercel.json`,
  CSP e a dependência única `pg`.
- **Convenção da `master`:** integrações entram por merge commit com
  mensagem `merge: ...` (`da9b13e`, `59db060`, `27582bb`).

### Arquivos locais do dono contra a Parte 8

| Arquivo modificado em `C:\financas` | Mudou de `1c06106` para a Parte 8? |
| --- | --- |
| `.claude/dev-hospedado.mjs`, `docs/ANDAMENTO-FASE-T.md`, `servidor-hospedado.mjs`, `src/app.mjs`, `src/core/modo.mjs`, `src/http/seguranca.mjs` | Não; seguem sem atrito numa troca de branch |
| `src/http/rotas.mjs` | Sim (mapa de estáticos, no topo); a mudança do dono é na linha 617 |
| `tests/local.test.mjs` | Sim (portões); o dono acrescenta dois testes depois da linha 488 |

Uma simulação de merge em três vias (`git merge-file`, fora do repositório)
juntou as mudanças do dono com a Parte 8 nos dois arquivos **sem conflito**.
Os cinco itens não rastreados não existem na Parte 8.

## 2. Plano de integração local na `master`

Nada de `C:\financas` é tocado. O merge acontece num worktree temporário.

| Passo | O que faz | Comando | Precisa de sim |
| --- | --- | --- | --- |
| 0 | Marcar o ponto de volta | `git branch backup/master-antes-do-redesenho master` | Junto com o passo 2 |
| 1 | Worktree temporário na `master` | `git worktree add C:\Users\yuri_\.codex\worktrees\integracao-master master` | Junto com o passo 2 |
| 2 | Merge sem avanço rápido, na convenção da casa | `git merge --no-ff redesenho/parte-8 -m "merge: redesenho, a nova identidade e a nova experiência (Projeto 2)"` | **Sim do merge** |
| 3 | Provar que o código é o validado | `git diff redesenho/parte-8 master` vazio; `git diff d59df93 master -- . ':!docs'` vazio | Não |
| 4 | Testes | `node --test tests/conexao.test.mjs`, `tests/local.test.mjs` e os 18 focados de front; suíte completa só se o dono pedir (cerca de 12 min, sujeita ao estrangulamento do banco de dev) | Não |
| 5 | Remover o worktree temporário | `git worktree remove ...\integracao-master` | Não |
| 6 | Push da `master` | `git push origin master` leva 38 commits antigos mais os do redesenho | **Sim do push**, separado |
| 7 | Trazer `C:\financas` para a `master` | `git stash push` só dos 8 arquivos, `git switch master`, `git stash pop` | **Decisão do dono**; a simulação diz que aplica sem conflito |

**Volta atrás antes do push:** `git branch -f master backup/master-antes-do-redesenho`,
feito fora de qualquer worktree que use a `master`.

**Ordem recomendada:** primeiro a conferência no preview (roteiro em
[conferencia-preview-redesenho.md](../../conferencia-preview-redesenho.md)),
depois os P1 da lista abaixo, e só então o merge. Assim a `master` recebe
código já conferido com login real. Se o dono preferir integrar antes, o plano
é o mesmo e a conferência passa a ser feita a partir da `master`.

## 3. Achado novo na preparação do deploy

`.vercelignore` não lista `.env`, `.env.local` nem `.superpowers/`. Os
checkouts `C:\financas` e o da Parte 8 têm `.env`. Não foi confirmado se o CLI
do Vercel exclui `.env` por padrão. O roteiro manda fazer o deploy de um
worktree novo, que só tem arquivos rastreados. Correção definitiva: três
linhas no `.vercelignore` e um caso em `tests/deploy.test.mjs` (cerca de 1 h).
Vale conferir, na aba Source dos deploys anteriores no painel do Vercel, se
algum `.env` subiu.

## 4. Menores adiados das Partes 2 a 8, priorizados

Custo em horas de desenvolvimento, estimativa minha, com teste que falha antes,
regressão da galeria da área e uma rodada dos testes focados. A suíte completa
fica fora do custo de cada item e entra uma vez no fim.

### P0, achado na conferência do preview em 03/12/2026, bloqueia tudo

**O token de acesso só vale na instância da função que o emitiu.** O segredo
que assina o token é sorteado na memória a cada subida
(`src/dominio/auth.mjs:43`, `crypto.randomBytes(64)`). Na Vercel, quando uma
segunda instância sobe, ela recusa o token da primeira com 401 "sessão
expirada". O cliente renova o token antes de expirar e não depois de um 401,
então a tela fica presa no erro.

Medido no preview, com login real: o login e as três leituras seguintes deram
200; `GET /api/entrada/resumo`, `GET /api/assistente` e `POST /api/contas`
deram 401. O log da função mostra uma subida nova
("yFinnance v0.2.0, função do Vercel") às 01:08:59 e os 401 às 01:09:09.
Depois de recarregar, o refresh deu 200 e o par paralelo deu 401 de novo.
O defeito é anterior ao redesenho: o comentário do módulo supõe um processo
só, como na era local. Nada foi gravado, porque a criação da conta tomou 401.

| Saída | Custo |
| --- | --- |
| Segredo de assinatura vindo de variável de ambiente obrigatória no modo hospedado (por exemplo `YF_SEGREDO_ACCESS`, 64 bytes), com recusa de subir sem ela, mais teste de que duas instâncias aceitam o mesmo token | 2 a 3 h, mais criar a variável no Preview e na Production do Vercel |
| Paliativo no cliente: em 401, renovar uma vez e repetir só GET | 1 a 2 h; não cobre POST e esconde a causa |

Recomendação: a primeira saída, antes de retomar a conferência.

**Corrigido em 03/12/2026, com o sim do dono.** `definirSegredoDeAcesso()` em
`src/dominio/auth.mjs` fixa o segredo; `configHospedado()` lê
`YF_SEGREDO_ACCESS`, exige a variável quando `VERCEL` está definida, recusa
menos de 32 caracteres e recusa repetir `YF_SEGREDO_PROVISIONAMENTO`. Os dois
entrypoints entregam o segredo antes de qualquer token. Fora do Vercel, sem a
variável, o processo único continua sorteando o próprio. `.env.example` e a
tabela de suítes do README foram atualizados.

`tests/segredo-access.test.mjs` simula duas instâncias com duas cargas do
módulo. Antes da correção: 1/9 (só o caso que documenta o defeito passou).
Depois: 9/9. Portões e configuração (`local`, `deploy`, `allowlist`,
`rotacao`, `adaptador` e o novo) 72/72; autenticação com banco (`conexao`,
`auth`, `auth-http`, `sessao-tenant`, `allowlist-tenant`,
`entrypoint-hospedado`) 65/65. Uma simulação de merge em três vias juntou
`src/core/modo.mjs` e `servidor-hospedado.mjs` com as mudanças locais do dono
sem conflito. Suíte completa no checkout da Parte 8: **1.092/1.092**, zero
falhas, zero skips, saída 0, 758,19 s (1.083 anteriores mais os 9 novos).

Com o sim do dono, `YF_SEGREDO_ACCESS` foi criada no Vercel em Preview e em
Production, com um valor aleatório de 64 caracteres para cada ambiente,
guardado como segredo e não exibido.

### Achados da primeira rodada da conferência, 03/12/2026

O resultado item a item está na seção 9 do
[roteiro](../../conferencia-preview-redesenho.md).

| # | Prioridade | Achado | Custo |
| --- | --- | --- | --- |
| A | P0 | Cada tela leva 13 a 14 s: função em `iad1`, banco em `sa-east-1`, e o banco de dev pode estar estrangulado. Fixar `"regions": ["gru1"]` em `vercel.json` e medir de novo | 0,5 h mais um deploy; se não bastar, investigar o pool e as consultas por tela |
| B | P1 | Troca de tela sem indicador de carregamento: o conteúdo anterior fica até os dados chegarem | 1 a 2 h |
| C | P1, decisão do dono | Importar depende de uma pasta do servidor, que o cliente hospedado não tem; não há envio de arquivo | Esconder a aba no modo hospedado: 1 h. Envio de arquivo: estimar à parte |

**A, corrigido em 03/12/2026, com o sim do dono** (`e8ff22d`):
`"regions": ["gru1"]` em `vercel.json`, com portão em `tests/deploy.test.mjs`
(falhou antes, passou depois; `deploy`, `local`, `galeria` e `segredo-access`
49/49). O deploy `yfinnance-c2cu7bfdw-yurimags21.vercel.app` roda em `gru1` e
está no alias.

| Medida | `iad1` | `gru1` |
| --- | --- | --- |
| Partida a frio, `/api/saude` | 10,5 s | 1,4 s |
| `/api/auth/estado` (uma consulta), cinco medições | 1,63 a 1,65 s | 0,16 a 0,33 s |
| Resumo (8 chamadas), até a tela aparecer | cerca de 14 s | 1,07 s |
| Lançamentos | mais de 10 s | 0,96 s |
| Planos e Mais | mais de 9 s | 0,42 s |

Com as telas abaixo de 1,1 s, o achado B cai para P2.

### P1, antes de abrir para clientes

| # | Origem | Achado | Por que antes | Custo |
| --- | --- | --- | --- | --- |
| 1 | P5 | Logout não aguarda a revogação: `encerrarSessao` é `async` e `api.mjs:1650` espalha a promessa sem `await` | Segurança: a sessão pode seguir válida no banco depois de "Sair", e uma rejeição fica sem tratamento | 1 a 2 h |
| 2 | Novo | `.vercelignore` sem `.env` e `.superpowers/` | Evita levar segredo ou evidência num deploy | 1 h |
| 3 | P8 | Modal Nova conta mostra "null" no fim | Todo cliente novo vê | 0,5 h |
| 4 | P8 | A 375 px o aviso cobre a barra inferior | O celular é o uso principal; o aviso esconde a navegação | 1 h |
| 5 | P3 | Pagamento de fatura com rótulo de transferência | Rótulo financeiro errado | 1 h |
| 6 | P3 | Conferir não mostra as parcelas que o assistente entendeu | O cliente confirma uma compra parcelada sem ver as parcelas | 2 a 3 h |
| 7 | P3 | Busca digitada pode se perder na pausa de 250 ms | Perda de entrada | 1 a 2 h |
| 8 | P2 | Erro ao excluir aparece fora da folha e não é anunciado | O cliente não percebe que a exclusão falhou | 1 a 2 h |
| 9 | P3 | Contador de pendências desatualizado depois de um 409 | Número errado na navegação | 1 h |
| 10 | P8 | Esc no modal Nova conta não devolve o foco ao botão | Acessibilidade; mesmo padrão já corrigido nas Partes 5 e 7 | 1 h |

**Subtotal P1: 10,5 a 14,5 h**, mais uma suíte completa.

### P2, nas primeiras semanas com clientes

| # | Origem | Achado | Custo |
| --- | --- | --- | --- |
| 11 | P2 | "Ver mais análises" leva o regime e a conta de Relatórios; o Resumo é competência e todas as contas, e os números podem divergir | 1 a 2 h |
| 12 | P2 | "Ver todas" de "Para onde foi" inclui entradas | 1 h |
| 13 | P2 | Depois de salvar, o Resumo volta ao período atual e não ao navegado | 1 h |
| 14 | P3 | Falta mensagem específica para valor ambíguo | 1 a 2 h |
| 15 | P3 | Depois de editar numa lista vinda de atalho, o filtro volta ao recorte do atalho | 1 h |
| 16 | P2 | Pílula de categoria sem `aria-controls` | 0,5 h |
| 17 | Spec | A descrição digitada vai na URL do GET de sugestão; decidir a retenção de logs ou passar a POST | 0,5 h para decidir; 2 a 3 h se virar POST |

**Subtotal P2: 6 a 8 h** (até 10,5 h se o item 17 virar POST).

### P3, dívida interna, sem efeito visível ao cliente

| # | Origem | Achado | Custo |
| --- | --- | --- | --- |
| 18 | P7 | Depois de um 401 em Desativar, o foco não vai ao e-mail (só operador) | 0,5 h |
| 19 | P8 | `heroValor()` sem chamador e com R$ 0,00 para valor ausente: remover | 0,5 h |
| 20 | P8 | Folha do + sem a transição curta da seção 5.3 | 0,5 a 1 h |
| 21 | P3 | Abas redesenhadas mesmo sem mudança | 1 a 2 h |
| 22 | P2 | Regressão sem medição automática de overflow, rótulos e tema escuro | 2 a 3 h |
| 23 | P8 | Roteiro da galeria não abre modal do painel nem empilha avisos | 1 h |
| 24 | P8 | Parte JS do portão `MARCA` não pega `class` em template literal | 1 h |
| 25 | P8 | `infra/galeria/servidor.mjs` ainda percorre `vendor/` | 0,25 h |

**Subtotal P3: 6,75 a 9,25 h.**

### Fora desta lista

N-3/N-4 (idempotência do parcelamento), N-6, D-4 e D-7 continuam decisões
pendentes do dono e não foram estimados aqui.
