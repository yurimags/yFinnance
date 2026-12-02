# Mais no yFinnance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Entregar as sete entradas de Mais e suas telas na identidade B1.

**Architecture:** O roteador por hash mantém as telas antigas sob Mais. A área nova usa os componentes B1 e o cliente HTTP já autenticado. A galeria carrega o app real com dados sintéticos e os testes interceptam as mutações apenas no navegador.

**Tech Stack:** HTML, CSS, módulos JS nativos, Node, Playwright externo, `pg`.

**Spec:** `docs/superpowers/specs/2026-11-17-redesenho-identidade-e-ux-design.md`, seções 3, 7.5, 7.6 e 9.

## Global Constraints

- Sem etapa de build e sem framework. Uma dependência (`pg`) e quatro saídas de rede.
- CSP de `vercel.json` preservada. Só `app.js` e `admin.js` chamam `fetch`.
- Regra de negócio, rotas existentes e schema não mudam. Servidor só registra estáticos.
- Contraste AA, foco visível, alvos de 44 px e respeito a `prefers-reduced-motion`.
- Preservar Partes 1 a 4, atalhos legados, arquivos do dono e `docs/ANDAMENTO-FASE-T.md`.
- Commits locais com arquivos nomeados, sem atribuição ao Claude, push, deploy ou merge.

## Review Focus

- Uma falha no estado do Telegram deve manter o convite e oferecer nova leitura.
- A aparência deve persistir e o modo sistema deve refletir o tema do dispositivo.
- Uma exportação com erro deve anunciar a falha sem iniciar download.
- Uma confirmação digitada incorretamente, cancelada, ou repetida não deve duplicar a exclusão.
- Uma falha ao abrir o portal, excluir ou sair não pode parecer sucesso.

### Task 1: Menu, telas de configuração e estado do assistente

**Files:** `src/web/mais.js`, `src/web/mais.css`, `src/web/app.js`, `src/web/casca.js`, `src/web/casca.css`, `src/web/resumo.js`, `src/web/telas.js`, `src/web/index.html`, `src/http/rotas.mjs`, `tests/casca.test.mjs`, `tests/mais.test.mjs`.

**Interfaces:** `renderMais()`, `paginaMais(titulo, conteudo)`, `renderWhatsApp()`, `renderAparencia()`, `textoDoAssistente(assistente)`. O roteador mantém uma entrada Mais ativa para todas as telas da área.

- [x] Testar que `whatsapp` e `aparencia` resolvem para Mais, que contas/categorias/ajustes conservam o destino e que o texto distingue Telegram desligado, ligado, ativo sem escuta e leitura indisponível.
- [x] Rodar `node --test tests/casca.test.mjs tests/mais.test.mjs`. Esperado RED antes da implementação.
- [x] Montar o índice B1, reaproveitar contas/cartões e categorias, manter acesso a Ajustes, ligar a preferência existente ao seletor e compartilhar estado do assistente com Resumo e lateral.
- [x] Rodar `node --test tests/casca.test.mjs tests/mais.test.mjs tests/tema.test.mjs tests/identidade.test.mjs`. Esperado zero falhas e skips.
- [x] Commit com o plano e os arquivos nomeados da tarefa.

### Task 2: Assinatura, dados e encerramento da sessão

**Files:** `src/web/mais.js`, `src/web/mais.css`, `src/web/app.js`, `src/web/casca.js`, `src/web/componentes.js`, `src/web/telas.js`, `tests/casca.test.mjs`, `tests/mais.test.mjs`, `infra/galeria/conferir-parte-5.mjs`, `README.md`.

**Interfaces:** `paginaMais(titulo, conteudo)` da tarefa 1, `api()`, `estaLogado()`, `menuDaConta()`, `sair()` e a confirmação literal `APAGAR MINHA CONTA`.

- [x] Testar os destinos `minha-assinatura`, `meus-dados` e `sair`, a identificação do tenant da sessão e os contratos dos fluxos. A regressão de navegador verifica erro de leitura do Telegram, persistência do tema, JSON real do navegador, erros das ações e cancelamento/duplicação da exclusão.
- [x] Rodar os testes novos antes da implementação. Esperado RED pela ausência dos fluxos.
- [x] Abrir o portal com `POST /api/cobranca/portal`. Baixar o corpo válido de `POST /api/exportar` como JSON. Exigir frase exata antes de `DELETE /api/assinante`, enviar o tenant da sessão e confirmar o resultado antes de encerrar o acesso. Sair com `POST /api/auth/logout`. Manter acesso aos controles existentes de senha e sessão. Em caso de 402 no carregamento, oferecer portal, saída e, se cancelada, a exportação de retenção conforme a autorização do servidor.
- [x] Rodar os testes focados, regressões de navegação e das Partes 2 a 5, e capturar Mais e Meus dados em 375 e 1280 px em claro/escuro. Esperado zero falhas/skips, foco visível, ausência de overflow e de movimento com a preferência reduzida.
- [x] Commit dos arquivos nomeados. Revisar o branch e rodar `node --test tests/conexao.test.mjs` antes de `npm test`, sobre o código commitado no checkout isolado. Esperado conexão ativa no dev e zero falhas/skips.
- [x] Registrar evidências de execução, atualizar `docs/RETOMADA.md` e commitar os dois arquivos pelo nome.
