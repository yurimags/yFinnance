# Publicação da Política de Privacidade, Google e Windows

| Item | Produção | Homologação |
| --- | --- | --- |
| Deploy canônico | `6b22a133cb6a556fb07c4fa3` | `6b22a0fc196e6a1853bbdff8` |
| Revisão web | `d77dd1a2c0302aa1313917135254434adae31ed6` | Mesma revisão |
| ZIP da função | `ea6b064bf328b957f2cec18e0cccdfaf8674dd033ad2c4032d21950d7f992fdc` | Mesmo ZIP |
| Stripe | Live, catálogo conferido em leitura | Sandbox |
| SHA-256 do instalador | `fe89f727d9d34ee816209a721b274fc1e28debfbacdc15a6ea96ee25b89d01b5` | `fff21c8e1718d08daaf1625b8f0fd0e07227840ad89ba868645f18f616383cfd` |

Custos adicionais de R$ 0. Os dois domínios responderam com saúde HTTP 200, Google ativo, política pública e o instalador correspondente. Cada ambiente devolveu 404 para o caminho do instalador do outro. O clique no site de PRD baixou o mesmo SHA-256 do arquivo instalado na validação. A publicação web final foi homologada em HML antes de levar o mesmo ZIP de função a PRD. [Verificação PRD](verificacao-prd.json) · [Verificação HML](verificacao-hml.json) · [Download pelo navegador](download-prd.json)

## Produção

- Domínio `yfinnance.ytech.app.br` e banco Supabase exclusivos. A leitura inicial encontrou PostgreSQL 17.6, registro 017, três schemas de titulares no 013 e 100 tabelas protegidas com RLS forçada. O resguardo autenticado `11b8bac3-dab1-42c4-8f5e-97c4548d3ccf` cobriu os quatro schemas. Recibo SHA-256 `a82c6b044af70301156add629b61dc970c315bb82303c3d35a936852b520f148`.
- A primeira tentativa de ponte, `6b229d7a73c3a5d24916c753`, retornou 503 durante a inicialização e foi revertida antes de aplicar SQL. Saúde 200 e catálogo live foram conferidos após voltar ao baseline. A ponte corrigida `6b229e76a261f9493af35f41` foi verificada offline com históricos 017, 018 e 019. Em PRD, preservou o runtime anterior, expôs a política e passou no smoke antes da migração. Permanece compatível com o registro 019 para reversão.
- As migrações 018 e 019 foram aplicadas em uma transação. Os hashes coincidiram com HML e as três tabelas Google foram verificadas com RLS forçada. [Recibo das migrações](migracoes-prd.json)
- A primeira publicação web, `6b229ebd17e82b01548eb9ee`, serviu a política e o layout aprovado. A segunda, `6b229f672caf2c80f23d4769`, ativou o cliente Google sem mudar o ZIP web aceito nessa etapa. Esse deploy é o ponto de reversão com Google ativo e sem download. [Provas do fluxo OAuth no deploy final](oauth-prd-fluxos.json)

## Google e política

O projeto `yfinnance-prd-oauth` é exclusivo de produção e está sem vínculo de faturamento. O cliente Web aceita somente o callback `https://yfinnance.ytech.app.br/api/cadastro/google/retorno` e a aplicação solicita `openid`. As duas variáveis OAuth foram gravadas como secretas no contexto de publicação do projeto Netlify de PRD. Uma chave inicialmente exibida durante a configuração foi desativada antes do uso e a aplicação recebeu apenas a substituta protegida.

A propriedade `ytech.app.br` foi comprovada por entrada TXT autorizada no Registro.br. Os CNAME de HML e PRD permaneceram nos respectivos sites. A marca yFinnance foi verificada e publicada no Google. A política é pública e acessível da entrada em ambos os domínios. [Política em PRD](https://yfinnance.ytech.app.br/privacidade.html) · [Política em HML](https://yfinnance-hml.ytech.app.br/privacidade.html)

## Instalador

O candidato PRD vem do projeto Windows na revisão `f7f73ff` e é exclusivo de `yfinnance.ytech.app.br`. A prévia HTTPS do próprio projeto de PRD, deploy `6b229f0e91f3471ce236cad7`, entregou 268.418 bytes com SHA-256 `fe89f727d9d34ee816209a721b274fc1e28debfbacdc15a6ea96ee25b89d01b5` e cabeçalho de anexo. O Chromium de QA baixou esse arquivo e gravou `ZoneId=3`. A instalação pelo shell do Windows terminou com código zero com a marca de Internet preservada, sem eventos de bloqueio correspondentes em CodeIntegrity. O executável instalado e reaberto tinha SHA-256 `9e466746f7154f7104eac5471ba3ad8c06d14782ea43ce0c1e69e1c5a993f144`.

A janela carregou o visual aprovado, o botão Google e o link de privacidade no domínio pago. A autorização Google real voltou pelo navegador e uma identidade sem vínculo foi recusada com orientação na janela. O login completo em conta sintética com vínculo havia sido exercitado em HML, incluindo a recuperação de sessão ao reabrir. O instalador PRD é distribuído sem assinatura digital e o site mostra essa condição junto ao download. Os ensaios financeiros permaneceram no Stripe sandbox.

Os 54 testes focados passaram. Uma rodada de 12 cenários de navegador confirmou teclado, modos web e Windows e publicação por origem. A versão final corrigiu a ação de cancelar a entrada para ficar visível durante a autorização, voltando a ficar oculta após cancelamento ou erro. A correção foi reproduzida comparando a revisão final com a anterior.

## Login completo no instalador de produção

Em 16/12/2026, no deploy `6b22a133cb6a556fb07c4fa3`, vinculamos no site uma identidade Google autorizada a uma conta sintética de produção. O `yFinnance.exe` abriu o Google no navegador padrão, recebeu o retorno local e exibiu “Olá, Titular” com saldo de R$ 67,42. Fechamos a janela sem sair e abrimos o mesmo executável em uma nova janela. O painel voltou com o mesmo saldo e sem abrir outra autorização do Google.

O banco confirmou um único resgate OAuth, que se manteve após a reabertura. As rotações de refresh registradas na conta sintética passaram de uma no primeiro acesso da janela para três após reabrir. O teste de cancelamento voltou à entrada imediatamente, e a aba do Google aberta no teste permaneceu no navegador.

Após os logouts, os cinco registros de sessão da conta sintética estavam revogados. A limpeza confirmou a ausência do titular, do schema, do vínculo, dos estados OAuth, dos retornos Windows e dos recibos transitórios. A conta usou cortesia, sem cliente ou assinatura Stripe. Custo adicional de R$ 0.
