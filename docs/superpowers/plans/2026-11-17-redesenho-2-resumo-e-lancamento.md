# Redesenho, parte 2: Resumo e folha de lançamento

> **Para quem executa:** SUB-SKILL OBRIGATÓRIA: use
> superpowers:executing-plans para executar tarefa a tarefa nesta sessão.
> Os passos usam caixas (`- [ ]`) para acompanhamento.

**Objetivo:** trocar o conteúdo antigo do Resumo pela leitura de dia, semana,
mês e ano, e trocar o formulário do botão + por uma folha simples com sugestão
de categoria, preservando edição, parcelamento e a API de gravação existente.

**Arquitetura:** `resumo-dados.js` reúne funções puras e um carregador com `api`
injetada. `resumo.js` monta a tela com as peças da parte 1. `lancamento-estado.js`
controla dados, envio e sugestão sem DOM; `lancamento.js` monta a folha. A API
recebe uma única rota de leitura para expor `categorizar()`, sem aprendizado.

**Stack:** HTML, CSS e módulos ES, sem build ou framework; Node >=22;
uma dependência (`pg`); testes `node --test` e galeria local.

**Spec:** `docs/superpowers/specs/2026-11-17-redesenho-identidade-e-ux-design.md`,
seções 3, 7.1, 7.3, 7.6 e 9. O desenho já está aprovado.

**Pré-requisito:** parte 1 na branch `redesenho/parte-1`. Este plano foi escrito
após mostrar ao dono a casca e as telas de entrada em 17/11/2026. Ainda não foi
executado. Não partir de `master` sem os commits da parte 1: criar uma branch
`redesenho/parte-2` a partir da parte 1, ou de uma base que já a incorpore.
Não fazer merge, push ou deploy por conta própria.

## Restrições globais

- Identidade B1: `#14213d`, `#ff5a3c`, `#ffd23f`, `#fffdf7`; Fraunces nos
  títulos e números grandes, Source Sans 3 nos demais textos. Usar os tokens
  de `base.css`, cartões de contorno 2px, canto 16px e sombra seca 3px.
- Padrão claro; preservar escuro e seguir o sistema. Computador a partir de 900px.
- Sem degradê, vidro, brilho, 3D, som ou emoji como ícone. Texto em português,
  segunda pessoa e sem travessão. Gastos usam a tinta normal, não vermelho.
- Sem nova dependência, CDN, framework, transpilação ou etapa de build.
- CSP sem inline. Estilo dinâmico somente por classes ou CSSOM.
- Só `app.js` e `admin.js` chamam `fetch`. Os novos módulos recebem ou importam
  `api()`. Nada de URL externa em `src/web/`.
- Registrar cada `.js` e `.css` novo em `src/http/rotas.mjs`; registrar cada
  suíte nova na tabela do README. Preservar os portões de `tests/local.test.mjs`.
- Sem schema novo nem mudança de regra financeira. Reutilizar os endpoints de
  transações e parcelamentos. A nova rota de categoria é somente leitura.
- Dinheiro em centavos inteiros. Nenhum total exibido é reconstruído a partir
  da lista paginada. Orçamento mensal vem de `situacao.total_restante_centavos`.
- Acessibilidade: alvos de 44px, foco visível, teclado, erro anunciado e movimento
  reduzido respeitado. Usar `folha()` da parte 1, que fecha com Esc e devolve foco.
- Não tocar em `docs/ANDAMENTO-FASE-T.md`; só `git add` de arquivos nomeados;
  commits sem atribuição ao Claude. Preservar arquivos não rastreados do dono.
- Antes de cada suíte completa, rodar `tests/conexao.test.mjs`. Se o banco de dev
  `qogpfhaeqlgznkrwanjl` pausou, restaurá-lo antes de prosseguir. Suíte em segundo
  plano. Nenhuma mudança de origem HTTPS/anti-CSRF para permitir login local.

## Foco de revisão

1. Trocar rapidamente de mês ou área com uma resposta antiga ainda chegando:
   só a seleção mais recente pode atualizar a tela. Testes das Tasks2 e3.
2. Período passado não mostra saldo atual; orçamento só informa selo de Mês,
   nunca orçamento dividido por dia ou somado por ano. Tasks1 e2.
3. Dois gastos iguais em aberturas distintas são dois eventos; perda da resposta
   e nova tentativa na mesma abertura não duplica lançamento simples. Task 5.
4. Sugestão atrasada não troca a categoria que a pessoa escolheu manualmente;
   mudar entrada/saída invalida a sugestão anterior. Task 5.
5. Valor R$1.250.000,00, categoria40 caracteres e mês com31 barras em 375px,
   nos dois temas; sem número cortado nem rótulos sobrepostos. Tasks1,3 e6.

## Arquivos e responsabilidades

| Arquivo | Responsabilidade |
|---|---|
| `src/web/resumo-dados.js` | séries, selos e carregador do período com cache |
| `src/web/resumo.js` | tela do Resumo, sem acesso direto à rede |
| `src/web/resumo.css` | composição da tela nos dois tamanhos |
| `src/web/lancamento-estado.js` | estado de uma abertura, sugestão e envio |
| `src/web/lancamento.js` | formulário da folha, seleção e apresentação de erros |
| `src/web/lancamento.css` | campo monetário e opções da folha |
| `src/http/api.mjs` | rota GET de sugestão, sob a autenticação existente |
| `infra/galeria/conferir-parte-2.mjs` | regressões de navegador sem dependência NPM |

A parte 3 fará a lista nova de Lançamentos, filtros, faturas, importação e a aba
Conferir. `canal_entrada` fica para essa parte. Primeiro acesso, Mais completo,
painel do operador e retirada das bibliotecas antigas continuam nos planos
seguintes. Não transformar esta parte numa limpeza geral de `telas.js`.

---

### Task 1: dados puros do Resumo e eixo mensal legível

**Files:** Create `src/web/resumo-dados.js`, `tests/resumo-dados.test.mjs`;
Modify `src/web/pecas.js`, `src/web/pecas.css`, `tests/pecas.test.mjs`,
`src/http/rotas.mjs`, `README.md`.

**Interfaces:** consumir `periodo.js` (`periodoDe`, `anterior`, `contem`,
`diasDe`, `granularidade`), `formato.js` e as peças da parte 1.
Produzir funções sem DOM:

- `completarSerie(periodo, pontos, hojeISO) -> [{ rotulo, centavos, hoje }]`. Entrada real da API: `pontos[].periodo`,
  `entradas`, `saidas` (negativas). Semana/Mês preenchem dias vazios; Ano preenche
  os12 meses. As barras mostram a magnitude das saídas. Dia não desenha gráfico.
- `seloDoPeriodo({ periodo, atual, anterior, orcamento }) -> { texto, tom }`.
  `atual/anterior` são totais positivos de gasto; `orcamento` é a resposta de
  `/api/orcamentos` ou nulo. Em Mês com `situacao.itens.length >0`, usar o
  restante do servidor, incluindo rollover. Caso contrário comparar gastos.
  Igualdade usa texto neutro; gasto maior usa texto explícito, sem chamar de
  orçamento estourado. Só saldo orçado negativo usa selo de alerta.
- `mostrarSaldo(periodo, hojeISO) -> boolean` chama `contem`.
- `indicesDosRotulos(quantidade, limite=7) -> number[]`, usada por
  `barrasDoPeriodo` para manter todas as barras e ocultar apenas rótulos
  intermediários. A descrição acessível continua com todos os pontos.

- [ ] **Step1:** escrever testes com resultados literais: fevereiro2028 tem29
  pontos, novembro30, mês31 dias não perde a última barra; Ano tem12 pontos;
  saída `-2500` vira barra2500; gasto zero produz zeros. Selo mensal respeita
  resto do servidor sem recalcular `orçado-gasto`; Dia/Semana/Ano ignoram
  orçamento mensal; período passado esconde saldo. Testar sete índices ou
  menos para31 pontos, incluindo primeiro e último.
- [ ] **Step2:** rodar `node --disable-warning=ExperimentalWarning --import=./tests/setup.mjs --test tests/resumo-dados.test.mjs`.
  Esperado: falha pelo módulo ausente e depois pelo comportamento de rótulos.
- [ ] **Step3:** implementar as funções e atualizar `barrasDoPeriodo` para
  consumir a seleção de rótulos. Evitar dependência circular: a função de
  índices mora em `pecas.js` e é reexportada pelo módulo de dados.
  Esta tarefa resolve o achado menor de sobreposição da revisão da parte 1.
- [ ] **Step4:** rodar `tests/resumo-dados.test.mjs`, `tests/pecas.test.mjs`,
  `tests/periodo.test.mjs`, `tests/identidade.test.mjs` e `tests/local.test.mjs`.
  Esperado: fail0.
- [ ] **Step5:** commit `feat(resumo): séries e selos dos quatro períodos`.

### Task 2: carregar um período com cache e controle de concorrência

**Files:** Modify `src/web/resumo-dados.js`, `tests/resumo-dados.test.mjs`.

**Interfaces:** produzir `criarLeitorResumo({ api, hojeISO })` com
`carregar(periodo) -> Promise<DadosResumo>` e `limpar()`. Instância por tela
aberta. Cache por tipo, início e fim; remover promessa rejeitada para permitir
nova tentativa. Não armazenar dados entre usuários ou em localStorage.

`DadosResumo` contém `periodo`, `gastou`, `entrou`, `saldoHoje` (nulo se período
não contém hoje), `serie`, `categorias` (itens ordenados da API), `recentes`
(`linhas`), `selo` e `assistente`. Todos os pedidos usam competência.

| Conteúdo | Pedido e campo real |
|---|---|
| Gastou/entrou | `/api/relatorios/receita_para_categoria?de=&ate=&regime=competencia`, `total_gasto_centavos`/`total_receita_centavos` |
| Série | `/api/relatorios/serie_temporal?de=&ate=&granularidade=dia|mes`, `pontos` |
| Categorias | `/api/relatorios/por_categoria?de=&ate=`, `itens`, `gasto_centavos` |
| Comparação | `por_categoria` do atual e do anterior, `total_gasto_centavos` |
| Recentes | `/api/transacoes?de=&ate=&regime=competencia&limite=3&ordem=desc`, `linhas` |
| Saldo atual | `/api/contas`, `consolidado.BRL.total_centavos` |
| Orçamento de Mês | `/api/orcamentos?mes=AAAA-MM&regime=competencia`, `situacao` |
| Assistente | `/api/assistente`; falha não derruba números financeiros |

- [ ] **Step1:** testar com API injetada e respostas completas, sem banco:
  Semana anterior usa as datas corretas do `periodo.js`, sem chamar
  `/relatorios/comparativo`; trocar e voltar não repete leitura; erro permite
  retentar; Ano pede granularidade `mes`; Dia dispensa série; orçamento só em
  Mês; período passado dispensa leitura de saldo. Resultado de cada número
  vem de seu endpoint, nunca da soma da lista curta.
- [ ] **Step2:** rodar `tests/resumo-dados.test.mjs`; esperado falhar por função
  ausente. Usar promessas controladas para concorrência, sem esperas de relógio.
- [ ] **Step3:** implementar o leitor com API injetada e cache em memória. A
  tela da Task 3 decide qual resposta ainda pertence à seleção atual.
- [ ] **Step4:** rodar `tests/resumo-dados.test.mjs tests/periodo.test.mjs`;
  esperado fail0.
- [ ] **Step5:** commit `feat(resumo): leitura do período com cache por tela`.

### Task 3: montar o Resumo e ligá-lo à casca

**Files:** Create `src/web/resumo.js`, `src/web/resumo.css`;
Modify `src/web/telas.js`, `src/web/casca.js`, `src/web/index.html`,
`src/http/rotas.mjs`, `infra/galeria/dados/*.json` (somente arquivos nomeados),
`infra/galeria/conferir-parte-2.mjs`.

**Interfaces:** `resumo.js` exporta `renderResumo() -> Promise<Node>` e importa
`api`, `estado`, `irPara` e `atualizar` de `app.js`. Usar esses bindings
apenas durante renderização ou callbacks, sem efeitos no topo do módulo. `TELAS.painel.render` aponta para essa função, mantendo o
mapeamento `resumo/painel -> painel`. Os demais relatórios não são removidos.

- [ ] **Step1:** criar a regressão de navegador na galeria: Resumo abre em Mês;
  seletor Dia/Semana/Mês/Ano fica guardado em `financas.periodo` (só o tipo,
  desconhecido volta a Mês). Setas navegam períodos. Testar resposta lenta do
  mês antigo chegando após mudar de mês e após ir para Mais, incluindo falha
  tardia. Sem dados, a primeira ação continua alcançável e sem `NaN`.
- [ ] **Step2:** executar a regressão com Playwright disponível no ambiente,
  sem instalar dependência no projeto. Esperado: falha porque a tela antiga
  não tem os quatro períodos. Guardar a saída da falha.
- [ ] **Step3:** implementar na ordem da seção7.1: saudação simples, rótulo do
  período e setas, pílulas, cartão principal com selo, Entrou/Saiu/Saldo hoje,
  gráfico (exceto Dia), até cinco categorias com Ver todas, três recentes com
  Ver todos, convite do WhatsApp e Ver mais análises. Usar `botaoAcao`, `cartao`,
  `valorGrande`, `pilulas`, `barraDeGasto` e `barrasDoPeriodo` existentes.
  Cada seleção recebe um número de versão; resultado e erro antigos não
  escrevem no DOM. `renderResumo` cria uma instância nova do leitor.
  Categorias navegam para Lançamentos com categoria e intervalo completos;
  adaptar o leitor de args de `TELAS.transacoes` para `categoria/ID/de/ISO/ate/ISO`
  e `periodo/ISO/ISO`, sem mudar regra de consulta. Ao entrar por esses atalhos,
  iniciar filtro de saída com de/até e categoria recebidos, sem carregar um
  filtro antigo de conta, origem ou busca. Testar o payload literal da consulta.
  No cartão do WhatsApp usar texto de em breve; se Telegram ligado, informar
  seu estado real. Manter links permanentes da casca. Mais análises abre
  `#/relatorios/por_categoria/periodo/{tipo}/{de}/{ate}`. Ler esse contexto
  em `TELAS.relatorios` e preservá-lo ao trocar a análise. Comparativo só
  disponível em Mês/Ano nesse caminho; Dia/Semana não podem permanecer numa
  seleção antiga de comparativo. O favorito direto de Relatórios mantém o
  comportamento anterior. Cobrir ambos os caminhos na regressão da galeria.
- [ ] **Step4:** regressão verde e testes das Tasks1/2, casca, identidade,
  agregar e local. Conferir31 barras em 375px, R$1.250.000,00 e categoria40
  caracteres, nos dois temas e em 1280px. Guardar prints; zero erro JS ou
  rolagem horizontal. Testar Tab e movimento reduzido.
- [ ] **Step5:** commit `feat(resumo): como você está em dia, semana, mês e ano`.

### Task 4: expor a sugestão de categoria por leitura autenticada

**Files:** Create `tests/categoria-sugerir.test.mjs`;
Modify `src/http/api.mjs`, `README.md`, `infra/galeria/servidor.mjs` e criar
`infra/galeria/dados/categoria-sugerir.json`.

**Interfaces:** `GET /api/categorias/sugerir?descricao=...&sentido=saida|entrada`
retorna `{ sugestao: null | { categoria_id, nome, motivo, confianca } }`.
`sentido` é opcional, padrão `saida`; outro valor é400. Descrição vazia retorna
nulo. Reutilizar `limitarTexto` exportada de `dominio/contas.mjs` para o limite
já usado pelo campo descrição. Usar `categorizar(db,{ termo:descricao,sentido })`
existente, cujo retorno é `{ categoriaId, motivo, confianca }`. A rota traduz
os nomes e consulta a categoria para devolver nome e recusar arquivada.

- [ ] **Step1:** testes HTTP reais usando `prepararDeTeste`/`fecharBanco` de
  `tests/ajuda.mjs`, com o padrão de credencial e Origin de `auth-http.test.mjs`:
  sem sessão401; termo conhecido devolve categoria do assinante; desconhecido
  e vazio devolvem nulo; sentido incompatível não sugere receita para saída;
  termo longo e sentido inválido dão400; nenhum registro/auditoria é alterado;
  duas contas de assinantes não compartilham histórico ou aprendizado.
- [ ] **Step2:** rodar `tests/categoria-sugerir.test.mjs`; esperado404 antes
  de registrar a rota. Medir banco antes, restaurando dev se necessário.
- [ ] **Step3:** registrar a rota GET junto a Categorias em `api.mjs`, sob o
  contexto `db` já autenticado. Não chamar `aprender`, não abrir conexão nova,
  não registrar mutação em GET. A galeria retorna apenas o exemplo sintético.
- [ ] **Step4:** rodar a suíte nova, `tests/assistente.test.mjs`, camadas e local;
  esperado fail0, sem alterar o resultado dos testes de categorização existentes.
- [ ] **Step5:** commit `feat(categorias): sugestão de categoria para o lançamento`.

### Task 5: estado da folha, sugestão e envio seguro

**Files:** Create `src/web/lancamento-estado.js`,
`tests/lancamento-estado.test.mjs`; Modify `src/http/rotas.mjs`, `README.md`.

**Interfaces:** `criarLancamento({ api, uuid, hojeISO, contas, transacao=null })`
produz uma instância por abertura, com `dados`, `sugerir(descricao,sentido)`,
`escolherCategoria(id)`, `enviar()`, `fechar()` e acesso ao estado de envio/erro.
`uuid` é injetável nos testes; o consumidor fornece `crypto.randomUUID`.
Gerar uma chave ao criar lançamento novo, antes do primeiro envio. Nunca
sortear outra ao retentar a mesma abertura. Edição usa PUT, sem chave nova.

- [ ] **Step1:** testar valor pt-BR via `F.paraCentavos`, saída negativa e entrada
  positiva, data e conta padrão ativa; nenhuma conta impede envio. Mais opções
  preservam data_caixa, contraparte, tags, conciliado e observação na edição.
  Chamadas simultâneas a enviar fazem um pedido; falha libera nova tentativa
  com a mesma chave; duas instâncias novas usam chaves distintas; fechar
  invalida callbacks pendentes. PUT conserva ID e origem do item.
  Testar sugestão A lenta/B rápida e escolha manual no intervalo: resultado
  antigo não sobrescreve escolha, e mudança de sentido reinicia a busca.
- [ ] **Step2:** rodar `tests/lancamento-estado.test.mjs`; esperado módulo ausente.
- [ ] **Step3:** implementar sem DOM nem `fetch`. Sugestão só é aplicada se
  descrição, sentido e versão ainda coincidirem e a pessoa não tiver escolhido
  categoria. Erro de sugestão permite escolher manualmente. `enviar` trava
  sincronicamente antes do primeiro await. No POST simples enviar
  `chave_idempotencia` e o payload já aceito; PUT preserva campos não exibidos.
  Se a rede falhar sem resposta conclusiva, conservar também o payload enviado
  e oferecer reenvio dele, sem permitir trocar a conta e duplicar o evento
  sob outra chave composta. Após erro de validação conclusivo, permitir corrigir
  os campos. Testar conta/valor alterados durante retorno incerto.
  Parcelas>1 usam `/api/parcelamentos`, com os mesmos campos e rateio de hoje;
  edição de parcela não permite mudar campos protegidos do parcelamento.
  A chave do POST simples não é enviada como promessa de idempotência ao
  parcelamento, cujo endpoint ainda não a suporta. Essa pendência N-3/N-4
  permanece explícita. Não adicionar retry automático a gravações.
- [ ] **Step4:** rodar testes novos, `tests/agregar.test.mjs` e local. Confirmar
  integração com as garantias AUD-007 de `tests/dominio.test.mjs`, sem alterar
  a lógica do servidor. Esperado fail0.
- [ ] **Step5:** commit `feat(lancamento): estado por abertura e reenvio sem duplicar`.

### Task 6: montar a folha e integrar criação e edição

**Files:** Create `src/web/lancamento.js`, `src/web/lancamento.css`;
Modify `src/web/telas.js` (`formularioTransacao`), `src/web/index.html`,
`src/http/rotas.mjs`, `infra/galeria/conferir-parte-2.mjs` e `README.md`.

**Interfaces:** `abrirLancamento(transacao=null) -> Node | void`; usar a folha
nativa da parte 1. `telas.js` importa essa função e mantém
`export const formularioTransacao = abrirLancamento` para os consumidores de
edição; `TELAS.transacoes.novo`, N e o + usam a mesma entrada. Se não houver
conta ativa, oferecer Contas sem tentar salvar. Sucesso fecha e chama
`atualizar()`, criando leitor novo do Resumo. Falha conserva a abertura.

- [ ] **Step1:** regressão de navegador para + por toque e N por teclado,
  edição pelo item da lista, foco inicial no valor, teclado decimal, Enter
  único, Esc e devolução do foco. Contar chamadas com interceptação antes de
  gravar dados reais. Escolher categoria manualmente durante resposta atrasada.
  Mais opções abre sem apagar campos; erro aparece com `role=alert`.
- [ ] **Step2:** executar a regressão; esperado falhar pelo formulário antigo.
- [ ] **Step3:** montar valor grande, descrição, pílula tocável de categoria,
  conta já escolhida, Mais opções recolhido e botão Lançar/Salvar. Valor e
  descrição vêm antes das opções. Iniciar sugestão após 250ms de pausa e
  invalidar retorno ao fechar; não iniciar consulta a cada tecla.
  Seleção de categoria usa categorias ativas e respeita entrada/saída.
  Botão e Enter em input entram no mesmo `botaoAcao`, sem chamar o envio por fora da
  trava. Enter na observação multilinha continua inserindo nova linha. Preservar confirmação de exclusão e acesso à edição de parcelamento.
  Mostrar conflitos409 com a instrução do servidor; não sortear chave nova
  silenciosamente, pois o primeiro envio pode já ter sido gravado.
- [ ] **Step4:** regressão verde e testes das Tasks1 a5, local e identidade.
  Na galeria mutação real continua405; testar envio por interceptação de
  Playwright e banco pelos testes HTTP. Conferir folha e Resumo em 375/1280,
  claro/escuro, com categoria longa e valor alto. Guardar prints e verificar
  gráfico31 dias, teclado, foco, movimento reduzido e ausência de erro JS.
- [ ] **Step5:** commit `feat(lancamento): a folha do mais para criar e editar`.

### Task 7: fechar e apresentar a parte 2

**Files:** Modify `README.md`, `docs/RETOMADA.md`; criar registro de execução
em `docs/superpowers/execucoes/2026-11-17-redesenho-2.md` (ajustar data real).

- [ ] **Step1:** medir `tests/conexao.test.mjs`, esperado fail0 e smoke<3s.
- [ ] **Step2:** rodar `npm test` em segundo plano; esperado fail0 e nenhum
  skip de banco. Revisão independente da branch conforme executing-plans;
  corrigir achados importantes com teste falhando e nova suíte verde.
- [ ] **Step3:** conferir diff de `package.json` vazio; nenhum schema ou rota
  de gravação existente alterado; nenhum arquivo do dono no índice. Repetir
  `infra/galeria/conferir-navegacao.mjs` da parte 1 para proteger acessos,
  ordenação, skip link e corrida entre áreas.
- [ ] **Step4:** atualizar documentação com evidências, limitações de preview
  e pendência de idempotência de parcelamento. Commit com arquivos nomeados.
- [ ] **Step5:** apresentar Resumo nos quatro períodos, folha de criação e
  edição. Não fazer deploy/push/merge nem iniciar a parte 3 sem pedido do dono.

## Autorrevisão deste plano

Cobertura: Resumo (§7.1), folha e N-5 simples (§7.3), posição do WhatsApp (§7.6),
restrições e verificação (§3/9) têm tarefa e teste definidos. O estado de
orçamento respeita a resposta real aninhada em `situacao`; série usa `pontos`,
categorias usam `itens`, transações usam `linhas`. Os nomes foram conferidos
no código após a parte 1. O plano preserva o método de execução pedido pelo dono.

Limites deliberados: não entrega WhatsApp, canal_entrada, lista nova completa,
onboarding, cobrança ou painel. Idempotência de parcelamento continua uma
pendência de servidor, sem alegar que a trava visual resolve perda de resposta.
O inventário residual de Three em `LICENCAS.md` e a consulta invisível de
pendências, menores da revisão da parte 1, ficam para a limpeza posterior.

**Estado:** plano escrito para revisão do dono; implementação ainda não autorizada
nesta sessão. A parte 1 permanece em sua branch, sem push, deploy ou merge.
