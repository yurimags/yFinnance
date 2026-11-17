# Bibliotecas de terceiro versionadas neste repositório

Arquivos em `src/web/vendor/`, servidos pelo próprio app. **Nenhuma vem de CDN**:
a CSP tem `script-src 'self'` e o app precisa funcionar com a internet desligada
(restrição 2.1). Ver **ADR-0030** para a justificativa e o custo medido.

| Arquivo | Pacote | Versão | Licença | Tamanho |
|---|---|---|---|---:|
| `motion.js` | motion | 13.0.0 | MIT | 136.4 KB |
| `gsap.js` | gsap | 3.15.0 | Standard 'no charge' license: https://gsap.com/standard-license. | 71.2 KB |
| `anime.js` | animejs | 4.5.0 | MIT | 115.3 KB |
| `three.module.min.js` | three | 0.185.1 | MIT | 357.0 KB |
| `three.core.min.js` | three | 0.185.1 | MIT | 376.4 KB |

> ⚠️ **O three NÃO é UMD, e não podia ser.** As outras três são builds UMD
> carregados por `<script defer>`; o three abandonou o UMD na r160 e só publica
> ESM e CJS. Ele entra por **`import()` dinâmico** dentro de `substrato.js`, e
> isso não é contorno — é melhor: ele é o maior artefato do app (733 KB somados,
> contra 325 KB das outras três juntas), e como `<script defer>` ele atrasaria a
> primeira pintura de **toda** tela, inclusive as que não têm substrato nenhum.
> Dinâmico, o app pinta primeiro e a malha chega depois.
>
> ⚠️ **São DOIS arquivos, e os nomes são os de origem.** `three.module.min.js`
> abre com `import … from "./three.core.min.js"` — um especificador relativo que
> o navegador resolve contra a URL do próprio módulo. Renomeá-los para
> `three.js`/`three.core.js` obrigaria a **editar o build**, e um vendor editado
> deixa de ser o artefato publicado: a próxima atualização silenciosamente perde
> o remendo. Os dois estão no mapa explícito de `rotas.mjs`.

> ⚠️ **O GSAP não é MIT.** Ele usa a *Standard "no charge" license* da GreenSock,
> que permite uso sem custo em produto que não cobra do usuário final por acesso
> ao conteúdo animado. Este app é pessoal e não é distribuído comercialmente, o
> que está dentro da licença — mas ela **não** é permissiva como MIT, e isso muda
> se o app um dia virar produto pago. Texto em https://gsap.com/standard-license

---

## motion@13.0.0

**Origem:** 

```
The MIT License (MIT)

Copyright (c) 2024 [Motion](https://motion.dev) B.V.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## gsap@3.15.0

**Origem:** https://gsap.com

```
(licença no cabeçalho do arquivo distribuído — ver as primeiras linhas de src/web/vendor/gsap.js)
```

---

## animejs@4.5.0

**Origem:** https://animejs.com

```
The MIT License

Copyright (c) 2025 Julian Garnier

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

---

## three@0.185.1

**Origem:** https://threejs.org — build oficial `three.module.min.js` +
`three.core.min.js`, copiados sem alteração.

```
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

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
