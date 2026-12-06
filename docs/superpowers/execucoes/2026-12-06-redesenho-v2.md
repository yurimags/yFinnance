# Execução do redesenho v2 (Azul meia-noite)

**Data:** 06/12/2026
**Branch:** `redesenho/v2`, a partir de `redesenho/parte-8` (`579dd2a`)

## Linha do tempo

1. Primeira versão "Fintech premium" (cobalto, Inter). O dono reprovou por
   ser genérica: só trocava a cor.
2. Quadro com três direções e depois quatro tons de azul. Escolhas: tom 4
   (azul meia-noite `#0c2279`), desenho A (Plus Jakarta Sans, círculos,
   pílulas), navegação Início, Extrato, Planejar e Perfil.
3. Base refeita pelo agente principal (tokens, fonte, peças, casca, Início,
   movimento, olho). Três agentes em paralelo, cada um dono dos próprios
   arquivos: Extrato, Planejar, e Perfil com entrada, primeiro acesso e
   painel do operador. Integração e verificação pelo agente principal.

## Arquivos

- Base: `base.css`, `pecas.css`, `pecas.js` (olho), `casca.css`, `casca.js`,
  `ponte.css`, `componentes.js` (ícones novos e marca), `fontes.css` e
  `fontes/` (Plus Jakarta Sans), `favicon.svg`, `favicon.png`, `index.html`,
  `admin.html`, `telas.js` (títulos das áreas).
- Início: `resumo.js`, `resumo.css`.
- Extrato: `lancamentos.css`, `lancamento.css`, `lancamentos.js`, `conferir.js`.
- Planejar: `planos.css`, `planos.js`.
- Perfil e entrada: `mais.css`, `mais.js`, `primeiro-acesso.css`,
  `primeiro-acesso.js`, `admin.css`.
- Galeria: rota `/api/auth/eu` com `dados/auth-eu.json`; conferências 2 a 8
  e a de navegação atualizadas para os nomes, cores e foco novos.
- Testes: `identidade.test.mjs`, `local.test.mjs`, `admin-painel.test.mjs`.

## Verificação

| Conferência | Resultado |
|---|---|
| Navegação | 5/5 |
| Parte 2 (Início e folha do +) | 45/45 |
| Parte 3 (Extrato) | 73/73 |
| Parte 4 (Planejar) | 38/38 |
| Parte 5 (Perfil) | 48/48 |
| Parte 6 (primeiro acesso) | 77/77 |
| Parte 7 (painel) | 103/103 |
| Parte 8 (limpeza) | 51/51 |
| Testes de front sem banco | 126/126 |

Capturas em 375 e 1280 px, claro e escuro, de todas as telas, sem rolagem
horizontal e com foco visível. A suíte com banco não rodou no ambiente do
redesenho (sem `DATABASE_URL`).

## Pendências

- Rodar `npm test` completo com o banco de dev no computador do dono.
- Telas antigas (Relatórios, Orçamentos, Assinaturas, Fluxo, Contas,
  Categorias) recebem a identidade pela `ponte.css`, mas ainda têm o desenho
  de tabela antigo.
- Conferir o login real no preview.
