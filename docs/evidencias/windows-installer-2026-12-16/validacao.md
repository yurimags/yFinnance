# Aceite do instalador Windows em HML

| Item | Resultado |
| --- | --- |
| Branch | `codex/yfinnance-windows-installer` |
| Revisão servida | `d7a695d732434d7b9e775f01bebf227110e8f150` |
| Deploy ativo de HML | `6b228db005a4029475293488` |
| ZIP da função aceito | `7bdea1875bec4c25c247a027347aeb2f946de04bf753f533450242a402298b5e` |
| Instalador | `yFinnance-HML-Setup-x64.exe`, versão 0.1.0, Windows x64 |
| Tamanho | 268.355 bytes |
| SHA-256 do instalador | `fff21c8e1718d08daaf1625b8f0fd0e07227840ad89ba868645f18f616383cfd` |
| SHA-256 do executável instalado | `543cd45f62cf053256510813dfcdfbc2c638a7fa40ab1c6b5774b3750d90611a` |
| Assinatura Authenticode | `NotSigned` |
| Custo adicional | R$ 0 |

## Janela e autenticação

1. O instalador NSIS executou com código zero. O executável instalado coincidiu com o hash do binário compilado. O atalho no Menu Iniciar apontava para esse executável. A entrada de desinstalação foi registrada para o usuário atual.
2. O processo `yFinnance.exe` abriu a janela própria `yFinnance HML`. A tela de entrada carregou dentro da janela e os controles de maximizar e restaurar funcionaram.
3. No domínio canônico, a conta sintética entrou com senha e exibiu saldo de R$ 67,42. O Google foi vinculado usando a única identidade de teste autorizada no cliente OAuth de HML.
4. O botão da janela abriu o Google no Chrome padrão do Windows. A autorização real voltou ao listener local, e a janela mostrou “Olá, Titular” com saldo de R$ 67,42. O registro PostgreSQL passou de zero para um resgate do código para o titular sintético.
5. Após fechar e reabrir o `.exe`, a janela recuperou a sessão e o saldo. O logout retornou à tela de entrada. A limpeza confirmou a remoção do titular, schema, vínculo e estados OAuth associados.

## Publicação

A versão anterior foi conferida no domínio canônico antes da substituição. O deploy `6b2214ae8cf5a775b8792a58` servia a revisão `417a9ba43e17d874ed8d1be88985d1818f885a98`, ZIP `c480f7c6615b72df13acb5110fcde6594df8e1559251e96797eb478f319f9b35` e registro 018. A ponte `6b228cd9197b34c9e4b7b4d4` foi verificada no registro 018 e no 019. O resguardo HML `95301f2e-1ddb-4ad4-a224-42e88d7beced` foi autenticado, com recibo SHA-256 `08e5d6e9eb4912287d976794c20cd187e5cd5721624e75bbb2c49147a4cefd8a`. Para reverter a aplicação em HML com o registro no 019, use a ponte.

O candidato `6b228d170d3b27f75ee7757e` recebeu o teste real com o download desabilitado. O deploy final publicou o mesmo ZIP da função com o instalador e o link na página de entrada. O link foi conferido visualmente no Chrome e o download respondeu HTTP 200 com `Content-Disposition: attachment`, `Content-Type: application/octet-stream` e `Cache-Control: no-store`. Os 268.355 bytes baixados coincidiram com o SHA-256 local e com o checksum público. Saúde HTTP 200, oito planos no Stripe sandbox, Google ativo e manifesto PWA foram conferidos após a publicação. [Site de HML](https://yfinnance-hml.ytech.app.br/) · [Instalador](https://yfinnance-hml.ytech.app.br/downloads/yFinnance-HML-Setup-x64.exe) · [Checksum](https://yfinnance-hml.ytech.app.br/downloads/yFinnance-HML-Setup-x64.exe.sha256) · [Verificação do deploy](verificacao-hml.json)

## Regressões locais

A compilação x64 e o NSIS passaram sem avisos. O build usa WebView2 SDK `1.0.4402.50` e NSIS `3.13`, com hashes fixados. A suíte focada passou com 101 testes, incluindo OAuth simulado, PKCE, retorno local, resgate concorrente, autenticação e regressões da PWA. A migração 019 passou de 018 para 019 em PostgreSQL 17.6 com TLS e reaplicação idempotente. HML confirmou a migração com `FORCE ROW LEVEL SECURITY` nas três tabelas Google. SHA-256 da migração `0222f9857f0619c4caefa8ee81be5d076768824a67d9c1030759288ce9718ea7`.

A regressão completa com Node 22 e PostgreSQL 18.7 sintético local passou em 1.545 dos 1.551 casos na revisão servida. Cinco falhas vinham de inventários desatualizados de integração, dependências, esquema ou cobertura HTTP. A revisão posterior adequou esses inventários ao OAuth aprovado, preservando as restrições e o binário publicado. Os retestes passaram nas 29 checagens estáticas e nos seis casos de varredura HTTP.

O benchmark de 50 mil lançamentos segue como pendência local. A primeira página de 400 linhas levou 2.100 ms na suíte e 1.994 ms no reteste isolado, para um limite de 1.600 ms. A revisão anterior `222adfa` levou 1.803 ms no mesmo reteste isolado. O teste, as consultas de transações e seu limite permaneceram iguais na revisão do instalador.

O Controle de Aplicativos bloqueou o binário auxiliar `GoogleLoopbackTest` neste Windows. O instalador principal e o login real foram exercitados pelo executável instalado. A distribuição HML é de teste e o aviso de instalador sem assinatura está junto ao link. [Opções de assinatura no Windows](https://learn.microsoft.com/windows/apps/package-and-deploy/code-signing-options)

## Revisão visual da entrada

O G oficial e o ícone de download entraram no deploy HML `6b2298da5888bd7e14213370`, revisão `2e077d51c5b620a252d9ab7245b9cc3692146fa4`, com ZIP `7a4fb34f14f897eb0023f7733b5c3dc7870182e83f122c222dcf2a81ada5b0e9`. Os arquivos do ícone e da fonte são servidos pelo domínio do aplicativo. O executável HML continua com o SHA-256 da tabela de aceite e carrega a interface atualizada do mesmo domínio. [Verificação da nova publicação](icones-hml.json)

Passaram 54 testes focados e 12 cenários no navegador local, incluindo teclado, desktop, celular, temas e as condições de ativação dos atalhos de Windows por ambiente. A comparação de capturas confinou a mudança visual aos botões. No site HML publicado, foram conferidos o desktop de 1280 px, o celular de 375 px, os assets do Google, o download com o checksum anterior, a saúde, o manifesto PWA e a oferta Stripe sandbox. Se for necessária a reversão visual, o deploy `6b228db005a4029475293488` permanece compatível com o registro 019.
