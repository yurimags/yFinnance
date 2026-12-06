# Redesenho v2: identidade Fintech premium

**Data:** 06/12/2026
**Base:** `redesenho/parte-8` (`579dd2a`), branch `redesenho/v2`
**Escolha do dono:** direção "Fintech premium", aplicada no app do assinante,
na entrada (login e cadastro), no primeiro acesso e no painel do operador.

## 1. Intenção

A B1 (azul-noite, tomate, Fraunces, contorno de 2 px e sombra seca) cumpriu a
reorganização em quatro áreas, mas ficou com cara de cartaz. O dono pediu um
visual profissional, bonito e confiável, no nível dos apps de banco digital.
A estrutura, os fluxos, as rotas e as regras financeiras não mudam: o
redesenho v2 é de identidade e de acabamento.

## 2. Princípios

1. Um acento só (cobalto). Hierarquia por tamanho, peso e espaço.
2. Cor de marca nunca diz positivo ou negativo. Entrada é verde, saída é a
   cor do texto, alerta é coral com ícone ou texto.
3. Números com algarismos tabulares e tracking negativo nos destaques.
4. Contorno de 1 px, sombra curta e suave, canto de 14 px (cartões) e 10 px
   (controles). Sem degradê, vidro, brilho ou faixa lateral colorida.
5. Celular primeiro: barra inferior com o + elevado, folha que sobe de baixo.

## 3. Tokens (base.css)

| Papel | Claro | Escuro |
|---|---|---|
| Fundo | `#f5f6f8` | `#0a0d14` |
| Superfície | `#ffffff` | `#11151f` |
| Superfície 2 | `#eef1f5` | `#181e2b` |
| Contorno | `#e3e7ed` | `#232a3a` |
| Texto | `#101828` | `#edf0f6` |
| Texto suave | `#556070` | `#9ba5b7` |
| Ação (marca) | `#2454d6` | `#7c9bff` |
| Entrada | `#067647` | `#47cd89` |
| Alerta | `#c4320a` | `#ff8a65` |
| Cartão principal | `#101828` | `#1a2340` |

Todos os pares de texto passam AA nos dois temas, medidos em
`tests/identidade.test.mjs` (16 pares por tema). O escuro do sistema repete o
escuro escolhido, também por teste.

## 4. Letra

Inter variável (400 a 700), latin e latin-ext, hospedada em
`src/web/fontes/` e gerada por `infra/baixar-fontes.mjs`. Títulos 600 com
tracking `-0.022em`; número principal 600 com tracking `-0.035em`.

## 5. Componentes

- **Lateral:** clara, contorno à direita, item ativo em cobalto suave.
- **Abas e períodos:** trilho cinza com a opção ativa elevada em branco.
- **Cartão principal:** fundo nanquim, número grande, selo verde de folga.
- **Números do período:** faixa única com divisórias, sem cartões soltos.
- **Listas:** sigla em cobalto suave, título em até duas linhas, valor tabular.
- **Folha do +:** campo de valor em destaque com anel de foco, categoria como
  seletor, ação primária de 48 px.
- **Avisos:** toast escuro com ponto de estado; alertas com fundo tingido.
- **Marca:** y branco em quadrado cobalto (`marcaY()` e `favicon.svg`).

## 6. O que não mudou

Rotas, schema, regras financeiras, CSP, dependência única (`pg`), sem
framework e sem build, nomes de classe usados pelos scripts da galeria.
