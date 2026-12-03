# Parte 6 · Plano de implementação

> Executar com `superpowers:executing-plans`, seguindo as tarefas em ordem e registrando os resultados.

**Objetivo** — Guiar a primeira conta, o primeiro gasto e o convite do WhatsApp. Ao terminar, abrir o Resumo e oferecer ações nas áreas vazias.

**Arquitetura** — O app decide após carregar os dados autenticados. Um módulo apresenta os passos e guarda o progresso por assinante e navegador; o passo do gasto abre a folha já existente. Os estados vazios apontam para os formulários da aplicação.

**Tecnologia** — HTML, CSS e módulos ESM nativos. Node Test e galeria de desenvolvimento com Chromium.

**Desenho** — [Identidade e UX](../specs/2026-11-17-redesenho-identidade-e-ux-design.md), seções 3, 5, 7.7 e 9.

## Restrições

Base `3c748ee`. Preservar B1, Partes 1 a 5, atalhos, esquema, regras financeiras, CSP e a dependência única `pg`. Servidor só recebe entradas de estáticos. Galeria em loopback recusa mutações. Trabalhar em checkout isolado, com commits locais de arquivos nomeados. N-3/N-4, D-7, login real, revogação no logout, painel e limpeza seguem fora desta etapa.

## Foco da revisão

- Assinante existente com dados ou contas arquivadas entra no destino normal.
- Assinantes distintos na mesma origem mantêm progresso separado. Uma recarga confirma a etapa pelos dados carregados.
- Pular a conta oferece uma forma de voltar e permite pular o gasto.
- Validação e erro da API preservam os campos. Falha incerta na criação é conferida pela lista de contas.
- Teclado e movimento reduzido cobrem cada etapa. A folha conserva a chave de idempotência da abertura e o foco ao passar para o convite.

## Tarefa 1 · Primeiro acesso

- [x] Criar `tests/primeiro-acesso.test.mjs` para `etapaInicial({ guardada, contas, transacoes })` e `dadosPrimeiraConta(nome, saldo, hoje)`. Exigir passos `conta`, `gasto`, `whatsapp` e `null` para sessão já atendida. Testar contas arquivadas, recarga, saldo negativo e validação. Rodar `node --test tests/primeiro-acesso.test.mjs` e observar a falha por módulo ausente.
- [x] Criar `src/web/primeiro-acesso.js` e `primeiro-acesso.css`. Ligar `iniciarPrimeiroAcesso({ area, estado, api, tenant, abrirLancamento, aoConcluir })` ao bootstrap em `app.js`. Reaproveitar POST/GET de contas, a folha com callbacks opcionais e o texto de Mais. Registrar estáticos e incluir a folha de estilos.
- [x] Rodar o teste focado. Esperar todos verdes, inclusive os contratos da submissão e retomada. Exercitar a jornada no cenário sintético da galeria.
- [x] Fazer commit local de produção e dos testes do fluxo com caminhos nomeados.

## Tarefa 2 · Estados vazios

- [x] Acrescentar ao roteiro `infra/galeria/conferir-parte-6.mjs` verificações das primeiras ações em Resumo, Lançamentos, Planos, Contas e cartões e Conferir. Observar a falha nas ações ausentes antes da implementação.
- [x] Preservar o link do Resumo para Contas e reaproveitar `formularioConta` em Lançamentos quando faltar conta ativa. Diferenciar filtro vazio de lista nova. Usar os fluxos atuais de orçamento, recorrência, compra parcelada e WhatsApp. Manter os atalhos existentes.
- [x] Rodar o roteiro até passar, verificar 375 e 1280 px em claro e escuro, foco, movimento, erro e retorno de navegação. Guardar PNGs em `.superpowers/evidencias-parte-6` e revisar as imagens. Rodar as regressões de navegação e das Partes 2 a 6 e os testes Node focados.
- [x] Fazer commit local da entrega com caminhos nomeados.

## Tarefa 3 · Verificação e retomada

- [x] Revisar o diff completo desde `3c748ee`. Conferir B1, CSP, dependências, schema, servidor e arquivos do dono.
- [x] Em checkout isolado do código commitado, rodar `node --test tests/conexao.test.mjs` e confirmar 6/6. Restaurar o dev informado e repetir o teste se a pausa impedir a conexão. Depois rodar `npm test` e registrar totais, duração, status e commit.
- [x] Registrar os resultados em `docs/superpowers/execucoes/2026-12-02-redesenho-6.md`, atualizar `docs/RETOMADA.md` e commitar só os arquivos nomeados. Entregar o prompt para a próxima etapa sem iniciá-la.
