# Material de terceiro servido pelo app

O navegador não roda biblioteca de terceiro. As três de animação do tema antigo
(ADR-0030) e a malha 3D saíram no redesenho; o movimento que sobrou é CSS do
próprio app. O único material de terceiro servido são as fontes abaixo, em
`src/web/fontes/`, hospedadas pelo próprio app: **nenhuma vem de CDN**, porque a
CSP tem `font-src 'self'`.

# Fontes

As duas famílias são SIL Open Font License 1.1, hospedadas pelo app.
Download de desenvolvimento: `infra/baixar-fontes.mjs`. Sem rede em runtime.

| Família | Uso | Pesos | Subsets | Origem |
|---|---|---|---|---|
| Fraunces | títulos e números de destaque | 600, 700 | latin, latin-ext | https://github.com/undercasetype/Fraunces |
| Source Sans 3 | texto e números tabulares | 400, 600, 700 | latin, latin-ext | https://github.com/adobe-fonts/source-sans |

10 arquivos originais, sem alteração. As fontes não são vendidas isoladamente.
Os nomes reservados foram preservados. A SIL Open Font License 1.1 integral
acompanha os repositórios de origem acima.
