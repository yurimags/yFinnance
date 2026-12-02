# Plano de implementação da Parte 4 do redesenho do yFinnance

> Para agentes que executarem este plano, use a skill superpowers:executing-plans. As caixas registram o progresso de cada tarefa.

**Objetivo** Entregar a visão mensal de Planos com orçamento por categoria, contas fixas e assinaturas e parcelas a vencer.

**Arquitetura** A casca direciona `#/planos` para um módulo de leitura que recebe a `api()` e usa `el()` e as peças B1. A visão usa o orçamento nos valores do servidor, combina cobranças recorrentes previstas e vinculadas e agrupa as parcelas pelas datas retornadas pela API. Os formulários e detalhes existentes continuam acessíveis.

**Tecnologia** HTML, CSS, módulos JS, Node e galeria local.

**Desenho aprovado** `docs/superpowers/specs/2026-11-17-redesenho-identidade-e-ux-design.md`, seção 7.4.

## Restrições

- Sem etapa de build e sem framework. Uma dependência, `pg`.
- Reutilizar as rotas existentes. No servidor, limitar o diff ao mapa de arquivos estáticos. Preservar CSP, schema e regras financeiras.
- Preservar a identidade B1, as Partes 1 a 3 e os atalhos legados, inclusive `G O`, `G S`, `#/orcamentos/<mês>`, `#/assinaturas/renda`, `#/fluxo` e `#/faturas`.
- Conferir 375 e 1280 px, claro e escuro, teclado, foco visível, alvos de 44 px e movimento reduzido.
- Trabalhar na branch `redesenho/parte-4`, a partir de `1c06106`, isolada das alterações do dono. Usar commits com arquivos nomeados, sem atribuição ao Claude, push, deploy ou merge.
- Deixar a Parte 5, N-3/N-4, login real no preview e D-7 para as respectivas execuções ou decisões.

## Arquivos

- `src/web/planos.js` monta as três seções e acompanha suas leituras.
- `src/web/planos-dados.js` expõe funções de apresentação dos valores e das datas.
- `src/web/planos.css` define a grade e as listas sobre os tokens B1.
- `src/web/casca.js`, `src/web/telas.js`, `src/web/index.html` e `src/http/rotas.mjs` ligam a visão à casca, aos fluxos de edição e aos estáticos.
- `tests/planos-dados.test.mjs`, `tests/casca.test.mjs` e `infra/galeria/conferir-parte-4.mjs` cobrem dados, navegação, interações e capturas.
- `docs/superpowers/execucoes/2026-11-17-redesenho-4.md` e `docs/RETOMADA.md` registram a entrega.

## Foco da revisão

- Orçamentos com acúmulo, limite zerado e estouro que arredonda para 100%.
- Recorrência já observada, semanal agrupada, fora do mês ou marcada como renda.
- Parcelas passadas, do próprio dia e futuras na virada do ano.
- Uma seção indisponível, com as outras seções legíveis e a opção de tentar de novo.
- Nomes longos e valores altos a 375 px, com controles acessíveis pelo teclado.

### Task 1: Dados da visão de Planos

**Interfaces** `progressoOrcamento(item)` retorna `{ fracao, estouro }`. `recorrenciasDoMes(assinaturas, projecoes, linhas, hoje)` retorna `{ itens, total }` em centavos, com vencimento e valor por recorrência. `parcelasPorMes(detalhes, hoje)` retorna grupos com mês, total e itens.

- [x] Criar testes para os cinco casos de orçamento, recorrência realizada mais previsão sem renda, ausência de data futura, e parcelas em meses distintos com total e ordem.
- [x] Rodar `node --test tests/planos-dados.test.mjs` e observar a falha pela ausência do módulo.
- [x] Implementar as três funções. Usar o saldo e o disponível do orçamento, as previsões da API e os lançamentos vinculados do mês, e `data > hoje` como na listagem de parcelas.
- [x] Rodar o teste focado e confirmar zero falhas.
- [x] Commitar com os arquivos nomeados.

### Task 2: Tela, navegação e fluxos existentes

**Interfaces** `renderPlanos({ api, regime, editarOrcamento, editarAssinatura, abrirAssinatura, abrirParcelamento })` retorna o nó da visão. As ações recebem o item ou o ID e reutilizam os formulários e detalhes de `telas.js`.

- [x] Criar a regressão de navegador com os três grupos, falha isolada, estados vazios, atalhos, edição pelos formulários existentes, teclado, largura e temas. Atualizar a expectativa da rota nova nos testes de casca e navegação.
- [x] Rodar a regressão no checkout e observar a falha por ausência da visão de Planos.
- [x] Implementar a visão com as três leituras independentes. Usar `GET /api/orcamentos`, `GET /api/assinaturas`, `GET /api/assinaturas/projecao`, `GET /api/transacoes` paginado a partir do primeiro dia do mês e `GET /api/parcelamentos` com detalhes dos grupos ativos. Usar os subtotais efetivos sem arredondar centavos. Exibir o próximo vencimento que a projeção permite identificar e sinalizar previsão sem data futura.
- [x] Ligar a tela à casca e registrar os arquivos estáticos. Testar estados, atalhos e navegação concorrente.
- [x] Repetir a regressão de navegador e rodar os testes focados, de casca, identidade, galeria e invariantes locais.
- [x] Commitar com os arquivos nomeados.

### Task 3: Evidências e entrega

- [x] Revisar o diff inteiro desde `1c06106`. Verificar que o diff de servidor se limita aos estáticos e que o checkout original conserva o índice, o status e os diffs do dono.
- [x] Na versão commitada e isolada, rodar `node --test tests/conexao.test.mjs`. Se o dev estiver pausado, restaurar `qogpfhaeqlgznkrwanjl` e repetir. Só então rodar `npm test` com zero falhas e zero skips.
- [x] Rodar as regressões de navegação e das Partes 2, 3 e 4 e guardar as quatro capturas, com medidas de foco e movimento reduzido.
- [x] Registrar as evidências e decisões, atualizar `docs/RETOMADA.md`, commitar os documentos e conferir o estado final da branch.
