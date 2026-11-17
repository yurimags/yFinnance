# Redesenho, parte 3: Lançamentos

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: use
> superpowers:executing-plans para executar tarefa a tarefa nesta sessão.
> Os passos usam caixas (`- [ ]`) para acompanhamento.

**Objetivo:** trocar a tabela de Movimento pela área Lançamentos do desenho:
busca e filtros no topo, abas Tudo, Faturas, Importar e Conferir, lista agrupada
por dia que abre a folha da parte 2, marcação de origem (incluindo "pelo
Telegram") e a aba Conferir para as pendências do assistente.

**Arquitetura:** `lancamentos-dados.js` reúne funções puras (agrupamento por
dia, rótulos, origem, filtro e consulta, prévia de importação). `lancamentos.js`
monta a área e a aba Tudo com as peças da parte 1; `conferir.js` monta a aba
Conferir. Faturas e Importar continuam sendo `TELAS.faturas` e `TELAS.importar`,
hospedadas nas abas novas. O servidor recebe só `canal_entrada` na listagem.

**Stack:** HTML, CSS e módulos ES, sem build ou framework; Node >=22; uma
dependência (`pg`); testes `node --test` e galeria local com Playwright do
ambiente.

**Spec:** `docs/superpowers/specs/2026-11-17-redesenho-identidade-e-ux-design.md`,
seções 3 (item 2), 6.1, 6.2, 7.2, 7.6 e 9. O desenho já está aprovado.

**Pré-requisito:** parte 2 na branch `redesenho/parte-2` (`56ea239` ou depois).
Criar `redesenho/parte-3` a partir dela. A master não contém as partes 1 e 2.
Não fazer merge, push ou deploy por conta própria.

## Restrições globais

- Identidade B1 e tokens de `base.css`: cartões de contorno 2px, canto 16px,
  sombra seca 3px; Fraunces em títulos, Source Sans 3 no resto. Valor em lista
  longa é Source Sans 3 com algarismos tabulares, nunca Fraunces (spec 5.2).
- Gasto não é vermelho: saída em `--texto`, entrada em `--entrada`, com "+".
- Padrão claro; escuro e seguir o sistema preservados. Computador a partir de 900px.
- Celular é sempre lista, nunca tabela, e nunca rolagem horizontal (spec 7.2).
- Sem dependência nova, CDN, framework, transpilação ou build. CSP sem inline;
  estilo dinâmico só por classe ou CSSOM. Só `app.js` e `admin.js` chamam `fetch`.
- Cada `.js` e `.css` novo entra em `src/http/rotas.mjs` e no `index.html`; cada
  suíte nova entra na tabela do README. Preservar os portões de `tests/local.test.mjs`.
- Sem schema novo e sem mudança de regra financeira ou de rota de gravação. A
  única mudança de servidor é `canal_entrada` em `GET /api/transacoes` (spec 3.2).
- Dinheiro em centavos inteiros. Totais vêm de `totais` da API, nunca da soma
  da página carregada.
- Texto em português, segunda pessoa, sem travessão em texto de interface.
- Acessibilidade: alvos de 44px, foco visível, teclado, `role=alert` em erro,
  movimento reduzido. Atalho `/` continua focando `[name="busca"]` em Lançamentos.
- Edição de qualquer item usa `abrirLancamento(t)` da parte 2. Não recriar
  formulário de lançamento.
- Preservar as limitações de idempotência de parcelamento (N-3/N-4) e não
  apresentá-las como resolvidas. Não tocar em `docs/ANDAMENTO-FASE-T.md`; só
  `git add` de arquivos nomeados; commits sem atribuição ao Claude.
- Antes de cada suíte completa, rodar `tests/conexao.test.mjs`; se o banco de
  dev `qogpfhaeqlgznkrwanjl` pausou, restaurá-lo. Suíte em segundo plano.
- A galeria monta o mapa de arquivos ao subir: reiniciar `galeria` depois de
  criar arquivos novos em `src/web/` ou `infra/galeria/`.

## Foco de revisão

1. Trocar de aba, de filtro ou de busca com uma resposta antiga chegando: só a
   seleção mais recente escreve na lista. Teste da Task 3 (busca atrasada) e
   uma asserção na Task 5: ir de Conferir para Tudo com a lista de pendências
   atrasada não mostra pendências em Tudo.
2. Lista agrupada por dia em regime de caixa usa `data_caixa ?? data` para o
   grupo e o rótulo, igual ao regime da consulta. Task 2.
3. "Carregar mais" não duplica nem pula itens quando a página termina no meio
   de um dia; o cabeçalho do dia não se repete. Tasks 2 e 3.
4. Confirmar uma pendência duas vezes (duplo toque ou duas abas) grava um
   lançamento só e a segunda tentativa mostra o 409 do servidor. Task 5.
5. Descrição de 120 caracteres, categoria de 40, valor R$ 1.250.000,00 e 300
   itens em 375px nos dois temas, sem corte de valor nem rolagem horizontal.
   Tasks 3 e 4.

## Arquivos e responsabilidades

| Arquivo | Responsabilidade |
|---|---|
| `src/dominio/transacoes.mjs` | `canal_entrada` nas linhas da listagem |
| `src/web/lancamentos-dados.js` | funções puras da área |
| `src/web/lancamentos.js` | área Lançamentos, abas e aba Tudo |
| `src/web/conferir.js` | aba Conferir |
| `src/web/lancamentos.css` | lista, filtros, abas e Conferir nos dois tamanhos |
| `src/web/telas.js` | `TELAS.transacoes` delega para a área nova; prévia de importação |
| `src/web/app.js` | contador de pendências religado a `/api/entrada/resumo` |
| `infra/galeria/conferir-parte-3.mjs` | regressões de navegador |

Fora desta parte: Planos, Mais, primeiro acesso, painel do operador e a limpeza
de `telas.js`, `vendor/` e `anim.js`. Não transformar esta parte numa limpeza
geral; o código de Movimento que deixar de ser usado fica marcado para a limpeza.

---

### Task 1: `canal_entrada` na listagem

**Files:** Create `tests/canal-entrada.test.mjs`; Modify
`src/dominio/transacoes.mjs`, `README.md`.

**Interfaces:** cada item de `GET /api/transacoes` → `linhas[]` ganha
`canal_entrada: 'telegram' | 'whatsapp' | null`, por junção com
`entrada_mensagens.transacao_id`. Canal `manual` (entrada pelo campo de texto)
vira `null`. Nenhuma outra rota muda de forma.

- [ ] **Step 1:** testes HTTP com `servidorDeTeste` de `tests/ajuda.mjs`:
  lançamento manual pela API tem `canal_entrada: null`; mensagem recebida por
  `entrada.receber(db, { canal: 'telegram', origemMsgId: 'tg-1', tipo: 'texto',
  texto: 'mercado 42,90' })` e confirmada por `entrada.confirmar(db, id, { conta_id })`
  aparece com `'telegram'`; o mesmo com `'whatsapp'`; entrada pelo
  `POST /api/entrada/texto` confirmada fica `null`; 30 mensagens confirmadas
  numa página trazem o canal certo em todas as linhas, com `total` e `limite`
  inalterados; a listagem de outro servidorDeTeste (outro assinante) não traz
  nenhuma dessas linhas.
- [ ] **Step 2:** rodar `tests/canal-entrada.test.mjs` (medir o banco antes).
  Esperado: falha por `canal_entrada` indefinido.
- [ ] **Step 3:** em `listar`, depois de `anexarTags`, pendurar o canal numa
  consulta só, como `anexarTags` faz: `select transacao_id, canal from
  entrada_mensagens where transacao_id = any($1) and canal in ('telegram',
  'whatsapp')`. Sem tocar em `v_transacoes` nem em schema. Linha sem mensagem
  recebe `null`.
- [ ] **Step 4:** rodar a suíte nova, `tests/dominio.test.mjs`,
  `tests/assistente.test.mjs`, `tests/camadas.test.mjs` e `tests/local.test.mjs`.
  Esperado: fail 0.
- [ ] **Step 5:** commit `feat(transacoes): canal de entrada na listagem`.

### Task 2: dados puros de Lançamentos

**Files:** Create `src/web/lancamentos-dados.js`, `tests/lancamentos-dados.test.mjs`;
Modify `src/http/rotas.mjs`, `README.md`.

**Interfaces:** sem DOM e sem rede. Consome `periodo.js`, `formato.js` e
`filtroDeAtalho` de `resumo-dados.js`. Produz:

- `FILTRO_PADRAO`: `{ conta_id: '', categoria_id: '', de: '', ate: '', busca: '',
  sentido: '', conciliado: '', sem_categoria: false, origem: '', ordenar_por:
  'data', ordem: 'desc' }`.
- `filtroDosArgs(args, atual) -> filtro`: atalhos do Resumo (via
  `filtroDeAtalho`) começam de `FILTRO_PADRAO` mantendo a ordenação; formatos
  antigos continuam: `conta/ID`, `sem-categoria`, `mes/AAAA-MM`, `busca/TEXTO`
  (decodificado), `categoria/ID`. Args vazios devolvem `atual`.
- `consultaDoFiltro(filtro, { regime, limite, deslocamento }) -> objeto de query`
  com `sem_categoria: '1' | ''`.
- `filtrosAtivos(filtro, { contas, categorias }) -> [{ chave, rotulo }]` para as
  pílulas removíveis (ex.: `{ chave: 'conta_id', rotulo: 'Conta: Cartão' }`,
  `{ chave: 'periodo', rotulo: '1 a 30 de novembro' }`). Busca não vira pílula.
- `rotuloDoDia(dataISO, hojeISO) -> 'hoje' | 'ontem' | 'seg, 9 de nov'` (dia da
  semana abreviado sem ponto, mês abreviado; ano só se diferente do de hoje:
  `'qua, 31 de dez de 2025'`).
- `dataDoItem(t, regime) -> string`: `regime === 'caixa' ? (t.data_caixa ?? t.data) : t.data`.
- `agruparPorDia(linhas, { regime, hojeISO, porData = true }) -> [{ data, rotulo, itens }]`,
  na ordem recebida, sem reordenar. Com `porData: false` (ordenação por valor
  ou descrição) devolve um único grupo com `data: null` e `rotulo: null`.
- `origemDoItem(t, conta) -> string`: `'pelo WhatsApp'`, `'pelo Telegram'`,
  `'importado'` (origem `ofx`, `csv_conta`, `csv_fatura`, `pdf_fatura`),
  `'recorrente'` (`recorrencia`), `'no cartão'` (conta tipo cartão e origem
  manual), ou `''`. Canal tem precedência sobre origem.
- `marcarRepetidas(itens) -> itens` da prévia de importação, cada um com
  `repetidaNoArquivo: boolean`: verdadeiro quando `situacao === 'duplicada'` e o
  mesmo `hash_dedupe` já apareceu antes na lista. Não depender do texto `motivo`.

- [ ] **Step 1:** testes com resultados literais: atalho de categoria descarta
  busca `velha` e conta, preservando `ordenar_por: 'valor'`; `busca/caf%C3%A9`
  vira `café`; `mes/2026-11` vira `de: '2026-11-01'`; rótulos de hoje, ontem,
  `'seg, 9 de nov'` e virada de ano; regime de caixa agrupa pela data de caixa;
  ordenação por valor devolve um grupo; duas páginas concatenadas com o mesmo
  dia na fronteira formam um grupo só; WhatsApp vence `ofx`; cartão manual vira
  `'no cartão'`; prévia com três itens de mesmo hash marca o segundo e o
  terceiro como repetidos no arquivo e um duplicado do banco como não repetido.
- [ ] **Step 2:** rodar `tests/lancamentos-dados.test.mjs`; esperado: módulo ausente.
- [ ] **Step 3:** implementar as funções. Registrar o módulo em `rotas.mjs`.
- [ ] **Step 4:** rodar a suíte nova, `tests/resumo-dados.test.mjs`,
  `tests/periodo.test.mjs` e `tests/local.test.mjs`; esperado: fail 0.
- [ ] **Step 5:** commit `feat(lancamentos): dados puros da lista por dia`.

### Task 3: a aba Tudo

**Files:** Create `src/web/lancamentos.js`, `src/web/lancamentos.css`,
`infra/galeria/conferir-parte-3.mjs`; Modify `src/web/telas.js`,
`src/web/index.html`, `src/http/rotas.mjs`, `infra/galeria/dados/transacoes.json`,
`infra/galeria/conferir-navegacao.mjs`, `README.md`.

**Interfaces:** `lancamentos.js` exporta `renderLancamentos(args) -> Promise<Node>`
e `abasDeLancamentos(atual, { pendentes }) -> Node`. `TELAS.transacoes.render`
continua decidindo a vista; `TELAS.transacoes.lancamentos` passa a chamar
`renderLancamentos`. O filtro vive em `lancamentos.js` (estado de módulo, como
hoje), atualizado por `filtroDosArgs`. Reutilizar `loteMudar` e
`loteCategorizar` de `telas.js` (exportá-los) e `abrirLancamento` da parte 2.

- [ ] **Step 1:** regressão de navegador em `conferir-parte-3.mjs`, no formato
  de `conferir-parte-2.mjs` (função `async (page) => …`, interceptação antes de
  qualquer gravação):
  - celular 375px: lista sem `table`, sem rolagem horizontal, cabeçalhos de dia
    "hoje" e "ontem" a partir do exemplo; item mostra sigla, descrição, origem e
    valor; "pelo Telegram" no item com `canal_entrada: 'telegram'`;
  - tocar no item abre `dialog.folha-lancamento` com "Editar lançamento";
  - busca: digitar dispara uma consulta após a pausa, e uma resposta antiga
    atrasada não substitui a mais nova (rota interceptada com atraso);
  - filtros: botão abre folha de filtros; aplicar conta gera a consulta literal
    com `conta_id`; a pílula "Conta: …" remove o filtro;
  - ordenação: escolher Data, Descrição ou Valor no celular gera
    `ordenar_por` correspondente;
  - atalho do Resumo (`#/transacoes/categoria/1/de/…/ate/…`) chega com
    `sentido=saida` e sem busca antiga;
  - "Carregar mais" pede `deslocamento` igual ao carregado e não repete o
    cabeçalho do dia da fronteira;
  - computador 1280px: caixas de seleção visíveis, barra de lote aparece com
    2 selecionados; no celular as caixas não aparecem;
  - totais do topo vêm de `totais` da resposta (interceptar com totais que
    diferem da soma da página e conferir o texto);
  - `/` foca `[name="busca"]`; nenhum erro de JavaScript.
- [ ] **Step 2:** reiniciar a galeria e rodar a regressão. Esperado: falha porque
  a tela atual é tabela virtual. Guardar a saída.
- [ ] **Step 3:** implementar na ordem da spec 7.2: topo com busca (`name="busca"`,
  pausa de 250ms) e botão Filtros (folha com conta, categoria, sentido, origem,
  período, conferidos e só sem categoria); pílulas de filtros ativos; abas;
  totais do filtro (Entrou, Saiu, Resultado, a partir de `totais`); seletor de
  ordenação (Data, Descrição, Valor e direção); lista agrupada (`ul` por dia com
  `h3` do rótulo, item `button` com sigla, descrição, detalhe com categoria e
  origem, valor tabular); "Carregar mais" de 100 em 100. Cada consulta recebe um
  número de versão; resposta e erro antigos não escrevem. Estado vazio diz o que
  a lista mostra e oferece "Lançar um gasto". No computador, colunas extras
  (conta, método) e seleção com barra de lote; no celular, sem seleção.
  Atualizar a asserção de ordenação de `conferir-navegacao.mjs` para o seletor
  novo, sem enfraquecer o que ela protege (Data, Descrição e Valor alcançáveis
  no celular). Acrescentar `canal_entrada: 'telegram'` a um item do exemplo,
  sem mudar `totais` nem o primeiro item (portão de `tests/galeria.test.mjs`).
- [ ] **Step 4:** regressões de navegador verdes (parte 3, parte 2 e navegação),
  testes das Tasks 1 e 2, `local`, `identidade` e `galeria`. Conferir 375 e
  1280px, claro e escuro, com descrição de 120 caracteres, categoria de 40,
  R$ 1.250.000,00 e 300 itens (interceptação): sem overflow, valor inteiro,
  alvos de 44px, Tab, movimento reduzido. Guardar prints.
- [ ] **Step 5:** commit `feat(lancamentos): lista por dia com busca e filtros`.

### Task 4: abas, Faturas e Importar na área nova

**Files:** Modify `src/web/lancamentos.js`, `src/web/lancamentos.css`,
`src/web/telas.js` (`movimentoEmOutraVista`, `telaDePrevia`),
`infra/galeria/conferir-parte-3.mjs`.

**Interfaces:** abas em pílula `Tudo`, `Faturas`, `Importar` e, só com
pendências, `Conferir (N)`; navegam por URL (`#/transacoes`,
`#/transacoes/faturas`, `#/transacoes/importar`, `#/transacoes/conferir`).
`telaDePrevia` usa `marcarRepetidas` da Task 2.

- [ ] **Step 1:** regressão: as quatro rotas mostram as abas com a ativa
  marcada (`aria-selected` ou `aria-current`); Faturas e Importar renderizam em
  375px sem rolagem horizontal nos dois temas; Conferir só aparece quando
  `/api/entrada/resumo` devolve `pendentes > 0` (interceptar) e mostra o número;
  prévia de importação interceptada (`POST /api/importar/previa` com três itens
  de mesmo hash) mostra "repetida no arquivo" no segundo e no terceiro e "já
  existe" no duplicado do banco, com o texto da AUD-008: a cópia repetida no
  arquivo não é lançamento que já existia.
- [ ] **Step 2:** rodar; esperado: falha nas abas e no texto da prévia.
- [ ] **Step 3:** substituir o cabeçalho "Movimento" e o `segmentado` por
  `abasDeLancamentos`; manter `TELAS.faturas` e `TELAS.importar` como conteúdo,
  só com ajustes de CSS para a identidade e para o celular (sem reescrever as
  telas). Na prévia, o rótulo do item repetido vira "repetida no arquivo" e o
  resumo separa "repetidas no arquivo" de "já existem". Nenhuma regra de
  importação muda; a decisão D-7 continua do dono.
- [ ] **Step 4:** regressões verdes, `tests/importadores.test.mjs`,
  `tests/importacao-upload.test.mjs`, `local` e `galeria`. Prints em 375/1280.
- [ ] **Step 5:** commit `feat(lancamentos): abas, faturas e importação na área nova`.

### Task 5: a aba Conferir e o contador

**Files:** Create `src/web/conferir.js`, `infra/galeria/dados/entrada.json`;
Modify `src/web/lancamentos.js`, `src/web/lancamentos.css`, `src/web/app.js`,
`src/web/casca.js`, `src/http/rotas.mjs`,
`infra/galeria/servidor.mjs`, `infra/galeria/dados/entrada-resumo.json`,
`infra/galeria/conferir-parte-3.mjs`, `README.md`.

**Interfaces:** `conferir.js` exporta `renderConferir() -> Promise<Node>`, que
lê `GET /api/entrada?situacao=pendente` (`mensagens[]` com `entrada_id`,
`texto`, `valor_centavos`, `descricao`, `categoria_id`, `categoria_nome`,
`conta_id`, `conta_nome`, `data_sugerida`, `canal`, `confianca`; ids podem vir
como texto, comparar com `Number()`). Ações: `POST /api/entrada/confirmar/:id`
com ajustes `{ valor_centavos, descricao, categoria_id, conta_id, data }` e
`POST /api/entrada/descartar/:id`. `app.js` troca `atualizarPendencias` para
`GET /api/entrada/resumo` (`pendentes`) e expõe `estado.pendentesConferir`;
`casca.js` ganha `marcarPendencias(n)`, que põe um selo com o número no link
da área Lançamentos (lateral e barra inferior) e o tira em zero. O seletor
antigo `.menu__item` sai.

- [ ] **Step 1:** regressão com a galeria devolvendo duas pendências do
  exemplo: a aba Conferir mostra cada mensagem com o texto original, o que foi
  entendido (valor, descrição, categoria, conta, data) e o canal; Confirmar
  com dados completos envia o POST interceptado uma vez mesmo com duplo toque;
  item sem valor ou sem conta abre "Revisar" (folha com esses campos) e só
  confirma depois de preenchidos; Descartar pede confirmação dentro da tela;
  resposta 409 ("esta mensagem já virou lançamento") aparece com `role=alert`
  e remove o item da lista após recarregar; o selo da área mostra 2 e some
  quando a resposta de resumo volta 0; falha de `/api/entrada/resumo` não
  derruba a casca; ir de Conferir para Tudo enquanto a lista de pendências
  está atrasada (interceptação) não mostra pendências em Tudo.
- [ ] **Step 2:** rodar; esperado: falha pela aba ausente.
- [ ] **Step 3:** implementar. Folha de revisão própria, simples (valor,
  descrição, categoria ativa, conta ativa, data), com `botaoAcao` para a trava
  de envio único; não usar `criarLancamento`, porque o endpoint e a regra são do
  assistente. Sucesso chama `atualizar()`. Estado vazio: "Nada para conferir"
  e o convite do WhatsApp. Exemplo da galeria com duas mensagens sintéticas.
- [ ] **Step 4:** regressões verdes, testes das Tasks 1 a 4, `assistente`,
  `local`, `identidade`, `casca` e `galeria`. Prints em 375/1280, claro e escuro.
- [ ] **Step 5:** commit `feat(lancamentos): conferir o que o assistente entendeu`.

### Task 6: fechar e apresentar a parte 3

**Files:** Modify `README.md`, `docs/RETOMADA.md`; criar
`docs/superpowers/execucoes/2026-11-17-redesenho-3.md` (ajustar a data real).

- [ ] **Step 1:** medir `tests/conexao.test.mjs`; esperado fail 0 e smoke < 3s.
- [ ] **Step 2:** `npm test` em segundo plano; esperado fail 0 e nenhum skip.
  Revisão independente da branch conforme executing-plans, com este Foco de
  revisão; corrigir achados importantes com teste falhando e nova suíte verde.
- [ ] **Step 3:** `package.json` sem diferença; nenhum schema ou rota de gravação
  alterado; nenhum arquivo do dono no índice. Repetir
  `conferir-navegacao.mjs`, `conferir-parte-2.mjs` e `conferir-parte-3.mjs`.
- [ ] **Step 4:** documentar evidências, decisões, menores adiados, limitações
  de preview e N-3/N-4. Commit com arquivos nomeados.
- [ ] **Step 5:** apresentar Tudo, Faturas, Importar e Conferir em 375 e 1280px.
  Não fazer deploy, push ou merge nem iniciar a parte 4 sem pedido do dono.

## Autorrevisão deste plano

Cobertura: spec 3.2 (Task 1); 6.1 e 6.2, busca no topo e `/` (Task 3); 7.2
lista por dia, origem, toque abre a folha, lote só no computador (Task 3),
abas, Faturas, Importar e "repetida no arquivo" (Task 4), Conferir com número
(Task 5); 7.6 marca "pelo Telegram"/"pelo WhatsApp" (Tasks 1 a 3) e endpoints de
pendência (Task 5); 9 funções puras com teste e galeria em 375/1280 (todas).
Os campos foram conferidos no código em 17/11/2026: `listar` devolve
`{ linhas, total, limite, deslocamento }` e a rota soma `totais`;
`entrada_mensagens.canal` aceita `telegram`, `whatsapp` e `manual`; a prévia
marca cópias com `situacao: 'duplicada'` e `hash_dedupe`; `entrada.listar`
devolve `{ mensagens, ...resumo }`.

Limites deliberados: Faturas e Importar são hospedadas e ajustadas, não
reescritas (spec 7.2 pede que mantenham o que fazem). D-7 continua decisão do
dono. O menor adiado da parte 1 sobre o contador antigo é resolvido na Task 5.

**Estado:** plano escrito para revisão do dono; execução ainda não autorizada.
