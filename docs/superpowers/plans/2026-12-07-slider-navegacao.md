# Slider de navegação — Implementation Plan

> **For agentic workers:** usar implementação por subagente e revisão independente, conforme pedido expresso do titular. Integrar e verificar antes de publicar.

**Goal:** telas verticais entre áreas e horizontais entre subabas, preservando o refino recuperado.

**Architecture:** módulo de direção e controle de painéis; adaptador Motion existente coordena DOM/rotas. Painel antigo é somente cópia visual descartável fora do conteúdo ativo. Não há gesto que intercepte a rolagem da página.

**Tech Stack:** JavaScript ES modules, Motion15.0.1 local/MIT, CSS, node:test Node22.

**Spec:** ../specs/2026-12-07-slider-navegacao.md

## Global Constraints

Preservar dono/worktrees e resguardo135arquivos. Zero gasto/CDN/migration/alteração financeira. CSP e autenticação mantidas. Nenhuma fonte/teste muda durante a suíte já em execução; drafts ficam ignorados e não usam nomes de descoberta automática de testes.

## Review Focus

Cliques rápidos; perda de foco; movimento reduzido dinâmico; logout/ocultar valores durante animação; ghost/remanescentes/overflow após falha ou cancelamento.

## Tarefas

- [x] Subagente implementa draft de src/web/motion-slider.js e mudanças mínimas em motion-interface.js/motion-interface.css; regressões em draft explícito, sem tocar candidato em teste.
- [x] Subagente independente revisa contrato/risco e verifica direção, cancelamento e saída limpa com regressões próprias.
- [x] Root conclui suíte baseline do refino, revisa/integrar drafts e registra RED/GREEN; adiciona mapa HTTP e testes ao arquivo tests/casca.test.mjs existente.
- [x] Foco e suíte completa final no banco local isolado; não ampliar limites nem remover casos para passar.
- [ ] Commit com arquivos nomeados, push e homologação identificada; conferir app/API reais e navegador desktop/móvel/temas. Atualizar execução e preservar pendências externas de produção.
