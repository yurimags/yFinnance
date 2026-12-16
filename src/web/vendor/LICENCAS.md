# Material de terceiro servido pelo app

Motion15.0.1 (MIT) é servido localmente em motion-15.0.1.js. O arquivo foi conferido byte a byte contra o tarball oficial npm, com SRI SHA512 e SHA256 do bundle registrados em docs/evidencias/lancamento-2026-12-07/refino-ux-r8-motion-origem.json. Licença integral: [motion-LICENSE.md](motion-LICENSE.md). Não há CDN no carregamento da aplicação.

# Fontes

As famílias são distribuídas sob a SIL Open Font License 1.1.
A Plus Jakarta Sans é obtida em desenvolvimento com `infra/baixar-fontes.mjs`.
Os dois arquivos WOFF2 da Bricolage Grotesque vieram do Google Fonts, com
pesos de 600 a 800, e são servidos localmente.

| Família | Uso | Pesos | Subsets | Origem |
|---|---|---|---|---|
| Plus Jakarta Sans | toda a interface: títulos, texto e números tabulares | 400 a 800 (variável) | latin, latin-ext | https://github.com/tokotype/PlusJakartaSans |
| Bricolage Grotesque | títulos nas telas de Início, Planejar e novo lançamento | 600 a 800 (variável) | latin, latin-ext | https://github.com/ateliertriay/bricolage |
| Google Sans | botão Entrar com Google | 500 | latin | https://fonts.google.com/specimen/Google+Sans |

Cada família inclui um arquivo original por subset. Os nomes reservados
foram preservados. A licença integral da Bricolage Grotesque acompanha os
arquivos em [bricolage-grotesque-OFL.txt](../fontes/bricolage-grotesque-OFL.txt).
A da Plus Jakarta Sans está no repositório de origem.
A licença da Google Sans acompanha o [arquivo da fonte](../fontes/google-sans-OFL.txt).

# Marca do Google

O [G oficial](https://developers.google.com/static/identity/images/g-logo.png) está armazenado em `google-g.png` e é exibido junto do texto do botão de entrada. [Diretrizes da marca](https://developers.google.com/identity/branding-guidelines)
