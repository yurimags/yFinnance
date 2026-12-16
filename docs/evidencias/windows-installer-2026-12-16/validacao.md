# Validação local do instalador Windows

| Item | Resultado |
| --- | --- |
| Branch | `codex/yfinnance-windows-installer` |
| Base do produto | PWA e Google aceitos em HML na revisão `417a9ba` |
| Instalador | `yFinnance-HML-Setup-x64.exe`, versão 0.1.0 |
| Tamanho | 268.355 bytes |
| SHA-256 | `fff21c8e1718d08daaf1625b8f0fd0e07227840ad89ba868645f18f616383cfd` |
| Authenticode | `NotSigned` |
| Custo adicional | R$ 0 |

O instalador local está em `%LOCALAPPDATA%/yFinnance/desktop-hml-prototype/builds/f79f7fe70d1a4570824761b53cd200e1/`. A compilação x64 e o NSIS passaram sem avisos. O build usa o SDK oficial WebView2 `1.0.4402.50` e NSIS portátil `3.13`, com hashes pinados. A janela fixa o domínio de HML e o script de instalação prepara atalho no Menu Iniciar e desinstalação por usuário.

Com Google simulado, a suíte validou o handoff entre navegador e janela, prova PKCE, retorno restrito ao loopback e resgate concorrente com uma única sessão. Reabertura, casca e autenticação web continuaram passando nas regressões locais. A migração 019 passou do registro canônico 018 para 019 em PostgreSQL 17.6 local com TLS, RLS forçada, leitura invisível fora do escopo e reaplicação idempotente. SHA-256 da migração `0222f9857f0619c4caefa8ee81be5d076768824a67d9c1030759288ce9718ea7`.

O Controle de Aplicativos bloqueou o binário de teste `GoogleLoopbackTest` ao iniciar neste Windows, com eventos 3077 e 3033 em CodeIntegrity. O protótipo compilado aguarda instalação e login em ambiente aprovado para essa build. O download no site fica pendente desse aceite e da política de assinatura para distribuição direta. [Política de assinatura e instalação do Windows](https://learn.microsoft.com/windows/apps/package-and-deploy/code-signing-options)

O executável pertence à branch de desenvolvimento. O backend de HML da PWA aceita continua no registro 018. Uma futura implantação em 019 precisa de resguardo e de um artefato de reversão compatível com o registro 019.
