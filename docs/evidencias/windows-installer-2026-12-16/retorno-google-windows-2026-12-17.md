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
