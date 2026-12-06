# Execução do redesenho v2 (Fintech premium)

**Data:** 06/12/2026
**Branch:** `redesenho/v2`, a partir de `redesenho/parte-8` (`579dd2a`)

## O que mudou

- `base.css`: tokens novos (neutros frios, cobalto `#2454d6`, verde de
  entrada, coral de alerta), Inter, contorno de 1 px, sombras suaves e escuro
  revisado. O bloco "seguir o sistema" repete o escuro escolhido.
- `ponte.css`: as telas antigas (Relatórios, Orçamentos, Assinaturas, Fluxo,
  Contas, Categorias, Importar, Faturas e painel) apontam para os tokens novos;
  alertas, avisos e toasts sem faixa lateral.
- `pecas.css`, `casca.css`, `resumo.css`, `lancamento.css`, `lancamentos.css`,
  `planos.css`, `mais.css`, `primeiro-acesso.css`, `admin.css`: acabamento
  das quatro áreas, da folha do +, da entrada e do painel.
- Marca: y branco em quadrado cobalto em `marcaY()`, `favicon.svg` e
  `favicon.png`; `theme-color` `#2454d6`.
- Fontes: Inter variável (latin e latin-ext) no lugar de Fraunces e Source
  Sans 3; `infra/baixar-fontes.mjs` e `vendor/LICENCAS.md` atualizados.
- Testes atualizados para a identidade nova: `identidade.test.mjs` (cores e
  16 pares de contraste por tema), `local.test.mjs` (fontes e marca),
  `admin-painel.test.mjs` (theme-color) e as conferências 4 a 7 da galeria
  (cor do texto, foco de 2 px, cor do estouro, topo do painel).

## Verificação

| Conferência | Resultado |
|---|---|
| Navegação | 5/5 |
| Parte 2 (Resumo e folha do +) | 45/45 |
| Parte 3 (Lançamentos) | 73/73 |
| Parte 4 (Planos) | 38/38 |
| Parte 5 (Mais) | 48/48 |
| Parte 6 (primeiro acesso) | 77/77 |
| Parte 7 (painel) | 103/103 |
| Parte 8 (limpeza) | 51/51 |
| Testes de front sem banco | 125/125 |

Capturas em 375 e 1280 px, claro e escuro, de todas as telas, sem rolagem
horizontal e com foco visível. A suíte com banco não rodou no ambiente do
redesenho (sem `DATABASE_URL`): as falhas lá foram as mesmas da base, todas
por falta de banco.

## Pendências

- Rodar `npm test` completo com o banco de dev no computador do dono.
- Conferir o login real no preview, como nas partes anteriores.
