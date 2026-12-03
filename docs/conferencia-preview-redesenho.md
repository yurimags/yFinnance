# Conferência do redesenho no preview HTTPS

Preparado em 03/12/2026. Nada aqui foi executado: nem deploy, nem alias, nem
login. Cada passo que muda algo fora desta máquina espera o sim do dono.

**Critério de sucesso:** com login real em `https://yfinnance-preview.vercel.app`,
as seis áreas abaixo funcionam em celular e computador, no claro e no escuro,
sem erro de console, sem overflow e sem bloqueador. O que for menor vai para a
lista de menores, sem travar o fechamento do Projeto 2.

É a conferência "de ponta a ponta" da seção 9 do
[desenho](superpowers/specs/2026-11-17-redesenho-identidade-e-ux-design.md).
A galeria não a substitui: ela usa `api()` falsa, roda só no Chromium e recusa
mutação com 405.

## 1. Decisões do dono antes de começar

| # | Decisão | Opções | Recomendação |
| --- | --- | --- | --- |
| D1 | Deploy de preview | `vercel deploy` sem `--prod`, a partir de um checkout limpo | Sim, de um worktree novo (seção 2) |
| D2 | Apontar o alias | `vercel alias set <url> yfinnance-preview.vercel.app` | Sim, só depois da fumaça da URL nova |
| D3 | Conta para Resumo, Lançamentos, Planos e Mais | Conta do dono no assinante do preview, ou assinante de teste | Conta do dono, sem confirmar exclusão nem mexer na cobrança |
| D4 | Conta para o primeiro acesso | O guia só aparece com 0 contas e 0 lançamentos (`primeiro-acesso.js:16`) | Assinante de teste vazio (seção 3) |
| D5 | Operador do painel | Operador atual (senha do dono) mais um segundo operador de teste para Desativar | Criar o segundo pelo próprio painel e desativá-lo no roteiro |

## 2. Preparação do deploy (não executada)

### 2.1 Por que não fazer o deploy de `C:\financas`

- `C:\financas` está em `redesenho/parte-3`, com oito arquivos modificados pelo
  dono (a exceção de loopback HTTP) e cinco itens não rastreados. Um deploy
  dali publicaria a Parte 3 com essas mudanças, e não a Parte 8.
- `.vercelignore` não lista `.env`, `.env.local` nem `.superpowers/`. Os dois
  checkouts têm `.env`, e o da Parte 8 tem `.superpowers/` com capturas e logs.
  Não confirmei se o CLI exclui `.env` por conta própria. Não depender disso.
- O único `.vercel/project.json` está em `C:\financas` (projeto `yfinnance`).

### 2.2 Sequência proposta

Cada comando abaixo é para o dono rodar, ou para o agente rodar depois do sim.

1. Checkout limpo, só com arquivos rastreados, na ponta da Parte 8:

   ```powershell
   git -C C:\financas worktree add --detach C:\Users\yuri_\.codex\worktrees\preview-redesenho redesenho/parte-8
   ```

2. Vincular sem levar `.env`:

   ```powershell
   New-Item -ItemType Directory -Force C:\Users\yuri_\.codex\worktrees\preview-redesenho\.vercel
   ```

   ```powershell
   Copy-Item C:\financas\.vercel\project.json C:\Users\yuri_\.codex\worktrees\preview-redesenho\.vercel\
   ```

3. Conferir o ambiente de preview, só nomes:

   ```powershell
   vercel env ls preview --cwd C:\Users\yuri_\.codex\worktrees\preview-redesenho
   ```

   Esperado: `DATABASE_URL`, `YF_HOSTS` com `yfinnance-preview.vercel.app`,
   `YF_ASSINANTE`, `YF_SEGREDO_PROVISIONAMENTO`, `ADMIN_SENHA_HASH` e as três
   chaves do Stripe. Confirmar no painel do Vercel se as chaves do Stripe do
   preview são de teste (`sk_test_`) e se a versão de Node do projeto não está
   presa em 20.x, que deixou de aceitar deploy novo em 01/10/2026.

4. Deploy de preview (D1):

   ```powershell
   vercel deploy --cwd C:\Users\yuri_\.codex\worktrees\preview-redesenho
   ```

5. Fumaça na URL nova, antes do alias: `GET /api/saude` 200,
   `GET /api/auth/estado` 200, `GET /` 200, `GET /vendor/gsap.js` 404 e
   `GET /anim.js` 404. O primeiro pedido pode levar uns 10 s (partida a frio
   medida na Fase R).
6. Alias (D2):

   ```powershell
   vercel alias set <url-do-passo-4> yfinnance-preview.vercel.app
   ```

7. Depois da conferência, remover o worktree:

   ```powershell
   git -C C:\financas worktree remove C:\Users\yuri_\.codex\worktrees\preview-redesenho
   ```

**Volta atrás:** apontar o alias de novo para o deploy anterior, cujo nome
aparece em `vercel ls yfinnance`.

## 3. Contas de teste

- **Assinante do preview (D3).** O modo é de um assinante por processo
  (`YF_ASSINANTE`) e aceita um usuário só (`registrar` devolve 409 quando já
  existe um). Em 16/11/2026, `/api/auth/estado` respondeu
  `precisa_criar_conta:false`, ou seja, a conta do dono já existe ali.
- **Assinante vazio para o primeiro acesso (D4).** Uma saída que não altera o
  projeto é um segundo deploy de preview com outro assinante só para ele:
  `vercel deploy -e YF_ASSINANTE=conferencia-redesenho`, sem alias. A conta é
  criada pelo próprio cadastro, com senha que o dono guarda fora do
  repositório. **A confirmar antes:** se esse assinante precisa de registro
  ativo para não receber 402, e em qual banco o `DATABASE_URL` do preview cria
  o schema. Se não fechar, o primeiro acesso fica conferido só na galeria e a
  pendência é registrada.
- **Operadores (D5).** O operador inicial vem de `ADMIN_SENHA_HASH`
  (`npm run admin:senha`). O segundo operador é criado no painel e desativado
  no roteiro P-05.

Nenhuma senha entra neste documento, em commit ou em log.

## 4. Matriz de aparelhos

| Código | Aparelho | Largura | Tema |
| --- | --- | --- | --- |
| CC | Celular real (Android Chrome ou iPhone Safari) | do aparelho | Claro |
| CE | Celular real | do aparelho | Escuro |
| PC | Computador, navegador do dono | 1280 px ou mais | Claro |
| PE | Computador | 1280 px ou mais | Escuro |

O tema muda em Mais > Aparência. Conferir também "seguir o sistema" uma vez em
cada aparelho. A galeria só cobriu o Chromium, por isso o celular deve ser real.

Em cada linha dos roteiros, marcar `ok`, `menor` ou `bloqueia` nas quatro
colunas. Bloqueia é: dado errado, ação que não conclui, tela que quebra,
texto ilegível ou erro no console.

## 5. Roteiros por área

### 5.1 Entrada e sessão

| ID | Passo | Esperado | CC | CE | PC | PE |
| --- | --- | --- | --- | --- | --- | --- |
| E-01 | Abrir o alias sem sessão | Tela de entrada no desenho novo, HTTPS, sem aviso de certificado | | | | |
| E-02 | Entrar com senha errada | Mensagem de erro clara, sem revelar se o e-mail existe | | | | |
| E-03 | Entrar com a senha certa | Resumo do mês, sem erro de console | | | | |
| E-04 | Recarregar a página | Sessão continua (refresh) | | | | |
| E-05 | DevTools > Rede | Nenhum pedido a `/vendor/` ou `anim.js`; nenhuma resposta 4xx/5xx inesperada | | | | |

### 5.2 Resumo

| ID | Passo | Esperado | CC | CE | PC | PE |
| --- | --- | --- | --- | --- | --- | --- |
| R-01 | Alternar Dia, Semana, Mês, Ano | Números mudam; selo de orçamento só em Mês; saldo só quando o período contém hoje | | | | |
| R-02 | Navegar para o período anterior | Gráfico com eixo legível, sem corte | | | | |
| R-03 | "Para onde foi" | Categorias batem com Lançamentos do mesmo período | | | | |
| R-04 | Abrir o + (botão; no PC também a tecla N) | Folha abre com foco no valor; no PC centralizada, no celular sobe de baixo | | | | |
| R-05 | Lançar um gasto de teste de R$ 1,00 | Categoria sugerida ao digitar a descrição; aviso de sucesso; Resumo atualiza | | | | |
| R-06 | Editar e depois excluir o gasto de R$ 1,00 | Edição salva; exclusão remove; nenhum resíduo | | | | |
| R-07 | Esc com a folha aberta (PC) | Fecha e devolve o foco ao botão | | | | |
| R-08 | "Ver mais análises" | Abre Relatórios no período escolhido | | | | |
| R-09 | Convite do WhatsApp | Aparece e abre Mais > Conectar, sem conectar nada | | | | |

### 5.3 Lançamentos

| ID | Passo | Esperado | CC | CE | PC | PE |
| --- | --- | --- | --- | --- | --- | --- |
| L-01 | Aba Tudo: busca e filtros | Lista agrupada por dia; filtro remove e devolve o foco | | | | |
| L-02 | Ordenar por data e inverter | Ordem correta, inclusive em regime de caixa | | | | |
| L-03 | Abrir um lançamento | Folha de edição da Parte 2; cancelar sem salvar | | | | |
| L-04 | Seleção em lote (PC) | Seleciona e limpa; foco volta à primeira caixa | | | | |
| L-05 | Aba Faturas | Faturas do cartão com valores que batem com o banco | | | | |
| L-06 | Aba Importar: prévia de um arquivo de teste | Prévia com rótulos certos; "já existe" para repetidos. **Não confirmar** a importação na conta do dono | | | | |
| L-07 | Aba Conferir | Contador na aba e no menu; confirmar, revisar e descartar uma pendência de teste, se houver | | | | |

### 5.4 Planos

| ID | Passo | Esperado | CC | CE | PC | PE |
| --- | --- | --- | --- | --- | --- | --- |
| P-01 | Orçamento do mês | Gasto, planejado e saldo por categoria; estouro em tomate com texto | | | | |
| P-02 | Contas fixas e assinaturas | Total do mês e próximas datas | | | | |
| P-03 | Parcelas a vencer | Agrupadas por mês, com subtotais; abre o detalhe | | | | |
| P-04 | Atalhos legados | Formulários antigos abrem e fecham | | | | |

### 5.5 Mais

| ID | Passo | Esperado | CC | CE | PC | PE |
| --- | --- | --- | --- | --- | --- | --- |
| M-01 | Contas e cartões | Lista e saldos; abrir "Nova conta" e cancelar. Anotar se aparece "null" no fim (menor conhecido) | | | | |
| M-02 | Categorias | Lista; abrir e cancelar a edição | | | | |
| M-03 | Conectar o WhatsApp | Mostra o estado atual, sem conectar | | | | |
| M-04 | Minha assinatura | Mostra o estado; o portal de cobrança abre. **Não alterar nada no Stripe** | | | | |
| M-05 | Meus dados | Baixar o JSON e abrir; a exclusão pede confirmação digitada. **Não confirmar** | | | | |
| M-06 | Aparência | Claro, escuro e sistema aplicam na hora e persistem ao recarregar | | | | |
| M-07 | Sair | Volta à entrada; voltar no navegador não reabre a área logada | | | | |

### 5.6 Primeiro acesso (assinante vazio, D4)

| ID | Passo | Esperado | CC | CE | PC | PE |
| --- | --- | --- | --- | --- | --- | --- |
| F-01 | Criar a conta no assinante vazio | Cadastro aceito; o guia abre | | | | |
| F-02 | Criar a primeira conta | Conta corrente em BRL com saldo de hoje | | | | |
| F-03 | Lançar um gasto de hoje | Folha do + abre pelo guia; o gasto é salvo | | | | |
| F-04 | Convite do WhatsApp | Aparece e pode ser pulado | | | | |
| F-05 | Concluir | Resumo já mostra o gasto; Contas mostra saldo e quantidade certos | | | | |
| F-06 | Novo navegador, mesmo assinante, recarga | Passos já feitos não voltam | | | | |
| F-07 | Pular todos os passos (outro navegador) | O guia encerra e as telas vazias oferecem a ação certa | | | | |

### 5.7 Painel do operador

| ID | Passo | Esperado | CC | CE | PC | PE |
| --- | --- | --- | --- | --- | --- | --- |
| A-01 | Abrir `/admin` sem sessão | Entrada no desenho do app, topo `noite`, tema do sistema | | | | |
| A-02 | Entrar como operador | Lista de assinantes com cabeçalho; no celular, rótulos nas linhas | | | | |
| A-03 | Abrir um assinante | Detalhe sem alterar plano, licença ou estado | | | | |
| A-04 | Auditoria | Lista carrega | | | | |
| A-05 | Criar o operador de teste e desativá-lo | Desativar só aparece para outro operador ativo; a confirmação trava Cancelar e Esc enquanto o pedido está em voo; a linha muda para inativo | | | | |
| A-06 | Sair do painel | Volta à entrada do painel | | | | |

## 6. Evidências

- Uma captura por área e por combinação: `{area}-{codigo}.png`, por exemplo
  `resumo-CE.png`. Guardar fora do repositório ou em `.superpowers/`
  (ignorado pelo git), nunca com dado real visível em material que circule.
- Anotar a URL do deploy, a hora e o resultado de cada linha.
- Ao terminar, registrar o resultado em `docs/RETOMADA.md`.

## 7. Limpeza depois da conferência

- Gasto de R$ 1,00 do R-06 excluído.
- Operador de teste do A-05 desativado.
- Deploy extra do primeiro acesso removido (`vercel remove <url>`), e o schema
  `conferencia-redesenho` excluído com `npm run assinante:excluir`, se foi criado.
- Worktree `preview-redesenho` removido.

## 8. Fora deste roteiro

N-3/N-4 (idempotência do parcelamento), N-6, D-4 e D-7 continuam decisões
pendentes. Lançar parcelado no preview não está no roteiro por causa do N-3/N-4.

## 9. Resultado da primeira rodada, 03/12/2026

Conduzida pelo agente no navegador do app, com o dono acompanhando, no deploy
`yfinnance-fmer68ofi-yurimags21.vercel.app` (commit `094935d`). O celular foi
emulado em 375 × 812 px no Chromium, não num aparelho real. Assinante
`preview`, que estava vazio; ele ganhou a "Conta teste" (saldo inicial
R$ 100,00) e o gasto "padaria teste" de R$ 1,00.

| ID | Resultado |
| --- | --- |
| E-01 | ok: entrada no desenho novo, HTTPS |
| E-02 | não feito: o agente não digita senha errada de propósito |
| E-03, E-04 | ok depois da correção do token; recarregar mantém a sessão |
| E-05 | ok: nenhum pedido a `/vendor/` nem `anim.js`; console sem erro depois do login |
| F-01 a F-05 | ok: guia de três passos, conta criada, gasto com categoria sugerida ("Padaria / Feira"), convite do WhatsApp, Resumo com R$ 1,00 gasto e saldo R$ 99,00; Contas mostra 1 lançamento |
| F-06, F-07 | não feitos |
| R-01 | ok: Dia, Semana, Mês e Ano trocam período e frase; sem orçamento, não há selo para conferir |
| R-03 | ok: "Para onde foi" bate com Lançamentos |
| R-04, R-07 | ok no celular: a folha sobe de baixo, foco no valor, Esc fecha e devolve o foco ao + |
| R-05 | ok pelo guia; R-06 (editar e excluir) não feito |
| L-01, L-05 | ok: lista agrupada por dia; Faturas mostra o estado sem cartão |
| L-06 | **achado**: ver abaixo |
| L-07 | a aba Conferir mostra uma pendência antiga do Telegram (25/08/2026); nada foi confirmado nem descartado |
| P-01 a P-03 | ok: estados vazios com a ação certa, no computador e no celular |
| M-01 | menor confirmado: o modal Nova conta mostra "null" no fim. Esc fechou e devolveu o foco ao botão, então o menor do foco não se repetiu aqui |
| M-02, M-03 | ok |
| M-04, M-05 | só leitura: portal de cobrança e download não foram acionados |
| M-06 | ok: claro e escuro aplicam na hora e persistem |
| M-07 | não feito |
| A-01 | ok: entrada do painel no desenho novo, topo `noite` |
| A-02 a A-06 | pendentes: o operador do dono existe em `registro.admins`, mas a senha não é a da conta do app |

Sem overflow horizontal em nenhuma tela medida, em 1280 e 375 px.

**Achados novos**

1. **Lentidão de 13 a 14 s por tela.** A função roda em `iad1` (Washington) e
   o banco em `sa-east-1` (São Paulo); medido pela Resource Timing, cada
   chamada da tela levou de 11,8 s a 14,3 s. O banco de dev do plano gratuito
   também pode estar estrangulado. Correção barata: `"regions": ["gru1"]` em
   `vercel.json` e medir de novo.
2. **Troca de tela sem sinal de carregamento.** A barra marca a área nova, mas
   o conteúdo antigo fica na tela até os dados chegarem, até 14 s.
3. **Importar não serve ao cliente hospedado.** A aba pede para salvar o
   arquivo numa "pasta de importação" do servidor e lista `importar/`. Na
   Vercel o cliente não tem essa pasta e não há envio de arquivo.
