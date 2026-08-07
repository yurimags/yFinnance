# Bibliotecas de terceiro versionadas neste repositório

Arquivos em `src/web/vendor/`, servidos pelo próprio app. **Nenhuma vem de CDN**:
a CSP tem `script-src 'self'` e o app precisa funcionar com a internet desligada
(restrição 2.1). Ver **ADR-0030** para a justificativa e o custo medido.

| Arquivo | Pacote | Versão | Licença | Tamanho |
|---|---|---|---|---:|
| `motion.js` | motion | 13.0.0 | MIT | 136.4 KB |
| `gsap.js` | gsap | 3.15.0 | Standard 'no charge' license: https://gsap.com/standard-license. | 71.2 KB |
| `anime.js` | animejs | 4.5.0 | MIT | 115.3 KB |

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
