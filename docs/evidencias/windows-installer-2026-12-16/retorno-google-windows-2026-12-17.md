# Retorno Google no yFinnance Windows 0.1.2

O aplicativo 0.1.1 entregava o callback do Google ao WebView2 enquanto a janela do Windows podia continuar minimizada. A visibilidade da superfície era atualizada ao concluir uma navegação. A captura original exibiu a janela branca enquanto a árvore de acessibilidade já continha o conteúdo autenticado. Minimizar e restaurar um painel já carregado no 0.1.1 não reproduziu o sintoma.

O 0.1.2 restaura a janela no callback válido e sincroniza a visibilidade do WebView2 com o estado da janela e da navegação. O retorno Google com sessão autenticada no Windows abre o painel diretamente. O progresso do guia era local ao perfil e a janela do aplicativo usava um perfil separado do navegador. O painel vazio mantém a ação **Criar sua primeira conta**.

## Aceite funcional em HML

| Item | Evidência |
| --- | --- |
| Revisão | `1429cff1f7bd5cf68e8a112d868ae17573906a6b` |
| Deploy canônico | `6b24442991ac80611cefd79d` |
| ZIP SHA-256 | `14434568d75257bc87431e926af07f4d193eaf886853fbb189ec91d9b5064871` |
| Instalador 0.1.2 SHA-256 | `7ca2a29a13256ae6780bc46e556faa050919d32ba8b23ec27e1168c5a0d7d347` |
| Executável instalado SHA-256 | `a03ad36b01b9c41d7cbf633674f18c414c68d4b8b368cf371c8e1c2a50a44d5f` |

Em um perfil WebView2 de HML inicialmente vazio, abrimos a autorização Google de uma conta de teste HML já vinculada e minimizamos a janela. A resposta válida chegou pelo retorno local. A mesma janela, PID 8368, restaurou sozinha e exibiu visualmente o painel com saudação e saldo. Fechamos pelo comando normal da janela sem sair da conta. O PID 19680, iniciado pelo atalho do Menu Iniciar, abriu direto no painel com a sessão ativa. A contagem de novas autorizações Google de HML foi zero.

Na tentativa anterior, o prazo de cinco minutos do retorno local expirou. Uma captura após restaurar manualmente aquela tentativa expirada ficou em branco. O teste com retorno válido foi feito em outra instância e verificou a renderização real antes e depois de reabrir.

O ensaio isolado usou WebView2 real, retorno Google simulado e perfil sintético. A janela maximizada foi minimizada, recebeu o retorno e voltou maximizada com o painel renderizado. As rodadas Node 22 passaram 47/47 e 40/40, com casos em comum. O teste nativo de loopback também passou. Recibo sanitizado em `%LOCALAPPDATA%/yFinnance/netlify-candidatos/windows-google-resume-1429cff1f7bd-ztnyiq4s/hml/hml-acceptance.json`.

## Publicação em produção

| Item | Evidência |
| --- | --- |
| Deploy canônico | `6b2446c24f251b56aeb805da` |
| Reversão | `6b2442682db18608a92173c3` |
| ZIP homologado e promovido, SHA-256 | `14434568d75257bc87431e926af07f4d193eaf886853fbb189ec91d9b5064871` |
| Instalador PRD 0.1.2, SHA-256 | `dc7c49627376575de05403beebe03643fe81ac45c253d42091a2736573cd3f63` |
| Executável PRD 0.1.2.0, SHA-256 | `78c34faf94cc4eb2ad0a307813b26b70301a9bbfcfe0ff762ddc34fa659cf5f3` |

Os dois domínios responderam à verificação de saúde e ao catálogo de oito ofertas em leitura. O Google e o cadastro estavam ativos. Os arquivos de download servidos foram conferidos pelos hashes de cada ambiente, e a lógica corrigida de primeiro acesso foi verificada no JavaScript público. HML usa Stripe sandbox e PRD usa Stripe live. O aceite funcional foi executado em HML e o smoke de PRD ocorreu em leitura pública, com custo adicional de R$ 0.

## Expiração e nova tentativa no Windows 0.1.3

O 0.1.2 tratava a expiração do loopback como retorno sem credencial. A janela só era restaurada para uma credencial válida. O 0.1.3 distingue o fim do prazo nativo de cinco minutos, restaura a janela e apresenta o aviso junto ao botão **Entrar com Google**. O cancelamento explícito continua encerrando a solicitação.

| Item | Evidência |
| --- | --- |
| Revisão | `0cb2c3c48738c8069fa016fa169fb68056c42e84` |
| Deploy canônico HML | `6b24485299bdb96158beb398` |
| ZIP SHA-256 | `b8633c7bc106d06e8b58d869544b3069307130c245f126ecf320b1a62268a383` |
| Instalador HML 0.1.3, SHA-256 | `af9528d7da951902e9e0e64b4b03442d1c39346c71e3975b5e105797e6180caf` |
| Executável instalado em HML, SHA-256 | `3d631ab8a6cd1fabe68e2f8061d45eb99381ef8171228890bb2361738b55999c` |

O teste real começou pela tela de entrada de HML com uma janela minimizada e a autorização Google em aberto. Após o prazo integral, a mesma janela se restaurou sem intervenção, renderizou a entrada com o aviso de expiração e manteve o botão habilitado. Clicamos no botão, autorizamos a conta de teste já vinculada em uma aba nova e vimos o painel. Fechamos o aplicativo sem sair da conta. A nova instância pelo atalho abriu no painel com a sessão ativa.

Os 67 testes selecionados em Node 22 passaram. O ensaio nativo isolado com WebView2 real confirmou a expiração, restauração e renderização. O recibo funcional sanitizado fica em `%LOCALAPPDATA%/yFinnance/netlify-candidatos/windows-google-timeout-0cb2c3c48738-jw1ubung/hml/hml-acceptance.json`.

Após o aceite, o mesmo ZIP foi publicado em PRD no deploy `6b244a6fb92a6d75c5494e6f`. A reversão é `6b2446c24f251b56aeb805da`. O instalador PRD 0.1.3 foi conferido por SHA-256 `c9e268cbde3837b99c85be5682714c68d0e78e5942575cd123308ed83e9b57fb`. A verificação pública confirmou saúde, tratamento de expiração no JavaScript e separação entre os catálogos Stripe de HML e PRD. Custo adicional de R$ 0.
