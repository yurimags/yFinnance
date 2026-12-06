# Redesenho v2: identidade Azul meia-noite

**Data:** 06/12/2026
**Base:** `redesenho/parte-8` (`579dd2a`), branch `redesenho/v2`
**Escolhas do dono:** azul meia-noite (`#0c2279`, o tom 4 do quadro de tons),
desenho da direção A (Plus Jakarta Sans, atalhos em círculo, botões em
pílula, cartões de 24 px), navegação Início, Extrato, +, Planejar e Perfil,
celular primeiro sem esquecer o computador.

## 1. Intenção

A primeira tentativa do v2 ("Fintech premium") só trocou a cor sobre a mesma
estrutura e ficou genérica. O dono pediu uma identidade própria de app de
banco: um azul com a força do roxo do Nubank, outra fonte, outro desenho de
botões e cartões, mais visões e a suavidade de navegação dos bancos digitais.

## 2. Princípios

1. O azul meia-noite é a marca e aparece em blocos grandes: topo da Início,
   lateral do computador, cartão do Perfil, faixa da entrada, cartão de
   orçamento. Neutros frios em volta.
2. Cor de marca nunca diz positivo ou negativo. Entrada é verde com sinal +,
   saída é a cor do texto, alerta é coral com texto ou ícone.
3. Macio: cartões de 24 px sem contorno, pílulas, círculos, campos
   preenchidos de 16 px.
4. Números em Plus Jakarta Sans 800, tabulares, tracking negativo.
5. Movimento com mola (entrada da tela, cascata de cartões, folha que sobe,
   toque que afunda), desligado por `prefers-reduced-motion`.

## 3. Tokens

| Papel | Claro | Escuro |
|---|---|---|
| Marca (blocos) | `#0c2279` | `#0c2279` |
| Ação | `#0c2279` | `#8ea2ff` |
| Fundo | `#f3f4f8` | `#070a14` |
| Superfície | `#ffffff` | `#0f1424` |
| Superfície 2 | `#eceef4` | `#181f33` |
| Texto | `#0f1424` | `#eef0f7` |
| Texto suave | `#5a6172` | `#9aa3b8` |
| Entrada | `#0a7a48` | `#4fd394` |
| Alerta | `#c43d1a` | `#ff8f6b` |

Pares de texto AA nos dois temas, 20 pares por tema, em
`tests/identidade.test.mjs`.

## 4. Estrutura e visões novas

- **Início:** topo azul com saudação pelo nome (`/api/auth/eu`), olho que
  esconde os valores no app inteiro (guardado no aparelho) e saldo em contas;
  atalhos redondos (Novo, Importar, Faturas, Orçamento, Assinaturas,
  Relatórios, Contas); o período em cartões; destaque da maior categoria;
  cartões de crédito com acesso à fatura.
- **Extrato:** dias em cartões, linhas com sigla redonda, faixa de totais,
  busca em pílula, filtros e ordem em chips, Conferir em cartões.
- **Planejar:** cartão azul "Ainda dá para gastar" calculado dos dados que a
  tela já recebe, orçamento por categoria, contas fixas e parcelas por mês.
- **Perfil:** cartão com avatar, nome e e-mail; entradas em grupos.
- **Entrada, primeiro acesso e painel do operador** na mesma identidade.

## 5. O que não mudou

Rotas e regras do servidor, schema, CSP, dependência única (`pg`), sem
framework e sem build. Os endereços antigos (`#/resumo`, `#/lancamentos`,
`#/planos`, `#/mais`) continuam valendo.
