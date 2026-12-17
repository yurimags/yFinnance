# Aceite e publicação do yFinnance Windows 0.1.1 em 17/12/2026

Instaladores aprovados em Windows 11 limpo e publicados na Netlify. O teste encontrou acentos corrompidos na pergunta de desinstalação do primeiro candidato. A revisão `e002218478fd2090184f185c59621cb21e129ca8` instrui o NSIS a ler o roteiro em UTF-8. Os dois pacotes corrigidos repetiram o teste completo antes da publicação.

| Ambiente | Publicação Netlify | Reversão | Instalador SHA-256 |
| --- | --- | --- | --- |
| HML | `6b243511b9239a450e37220d` | `6b22b4848fc706fefcbd4740` | `0ddc915746a4db1048f44c24158cedea34e09631b80f1cc908185e1ca514c1e7` |
| PRD | `6b243644db4a28a49024a228` | `6b22b4bdd7c2f5921a909703` | `0d505f50a42734fcb388f4259a00b8d63a9d67fd7418071f86628e41601ef0ed` |

## Teste no Windows

- VM nova com Windows 11 Enterprise Evaluation em português, Secure Boot e TPM 2.0. Smart App Control ativado e Microsoft Defender com proteção em tempo real ativa. Cada instalador recebeu `ZoneId=3` no laboratório para reproduzir a marca de arquivo baixado da internet.
- Cada pacote foi executado pelo Explorer. O atalho do Menu Iniciar abriu a janela nativa e carregou a tela de entrada do domínio correspondente. A desinstalação por **Aplicativos instalados** exibiu a confirmação em português legível e concluiu após a confirmação de apagar os dados locais do perfil sintético.
- O bloqueio da auditoria anterior ocorreu ao carregar o executável como assembly para inspeção. O bloqueio ficou ausente no fluxo de instalação, abertura e desinstalação dos dois pacotes. Os instaladores seguem sem assinatura Authenticode. O aceite cobre o fluxo observado na VM. Custo adicional de R$ 0, com distribuição pelo site.

## Verificação após a publicação

O ZIP web aprovado foi mantido nos dois ambientes, com SHA-256 `51259871b5ce69cf7184abdf08850cabe2299f67877791604392a8a68d1f2e34`. A promoção conferiu a capacidade, a migração 020 e a separação dos ambientes.

Os dois domínios responderam HTTP 200 no endpoint de saúde e nos downloads. A conferência do arquivo servido confirmou os hashes da tabela. As sondagens validaram o início do OAuth, as proteções do retorno e o catálogo de oito ofertas em leitura. O teste nativo terminou na tela de entrada. O teste usou perfil local sintético e não realizou cobranças.

[Instalador HML](https://yfinnance-hml.ytech.app.br/downloads/yFinnance-HML-Setup-x64.exe) · [Instalador PRD](https://yfinnance.ytech.app.br/downloads/yFinnance-Setup-x64.exe)

As capturas dos passos de instalação, abertura da janela e desinstalação estão em `%LOCALAPPDATA%/yFinnance/qa-windows-limpo-prd-011-6c87ad78/laboratorio/evidencia-utf8-*.png`. Os registros `aceite-vm.json` e `aceite-canonic.json` de cada ambiente estão em `%LOCALAPPDATA%/yFinnance/netlify-candidatos/windows-011-corrected-pdd93wxb/`.
