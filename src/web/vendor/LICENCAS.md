# Material de terceiro servido pelo app

O navegador não roda biblioteca de terceiro. As três de animação do tema antigo
(ADR-0030) e a malha 3D saíram no redesenho; o movimento que sobrou é CSS do
próprio app. O único material de terceiro servido é a fonte abaixo, em
`src/web/fontes/`, hospedada pelo próprio app: **nenhuma vem de CDN**, porque a
CSP tem `font-src 'self'`.

# Fontes

A família é SIL Open Font License 1.1, hospedada pelo app.
Download de desenvolvimento: `infra/baixar-fontes.mjs`. Sem rede em runtime.

| Família | Uso | Pesos | Subsets | Origem |
|---|---|---|---|---|
| Plus Jakarta Sans | toda a interface: títulos, texto e números tabulares | 400 a 800 (variável) | latin, latin-ext | https://github.com/tokotype/PlusJakartaSans |

2 arquivos originais (um por subset), sem alteração. A fonte não é vendida
isoladamente. Os nomes reservados foram preservados. A SIL Open Font License 1.1
integral acompanha o repositório de origem acima.
