# Cadastro com Google em 17/12/2026

O site oferece **Criar conta com Google** na entrada e no cadastro. No aplicativo Windows 0.1.1, a opção abre o cadastro no navegador padrão. Após escolher um plano, a pessoa autoriza o Google, confirma a assinatura no Checkout e conclui o cadastro com o nome. O login por senha e a vinculação autenticada no Perfil continuam disponíveis para contas existentes.

| Item | Evidência |
| --- | --- |
| Revisão da aplicação | `73200bec06382ba02975b1355d3bfb624a6434c1` |
| Revisão complementar dos testes | `581d47f`, sem alteração no código publicado |
| HML | `6b243abe78332a6a6ca253bf` |
| ZIP candidato SHA-256 | `41168600dbaf192401504eeb16ae0dde2671e2fd75864165a21a502320c1f666` |
| Reversão HML compatível com o esquema 021 | `6b243a8cd970e00525c2b1e2` |
| Migração 021 em HML, SHA-256 | `e6f930627887266a965b182f8c542790f431e8c575d5880fc8a24b8bcb87818c` |
| Instalador HML 0.1.1, SHA-256 | `0ddc915746a4db1048f44c24158cedea34e09631b80f1cc908185e1ca514c1e7` |

Os testes locais em PostgreSQL cobriram criação após confirmação do Checkout, vínculo criado junto com o titular, consumo único da autorização, corrida de conclusão, recusa de vinculação com conta existente e continuidade do acesso atual. O Chromium isolado cobriu teclado, desktop e celular com Google e Stripe simulados. A saúde, a página de privacidade e o catálogo sandbox responderam em HML. A nova rota enviou a autorização ao Google com PKCE S256, os escopos `openid email` e callback no domínio de HML.

## Aceite funcional em HML

- Uma identidade Google de teste completou o cadastro, passou pelo Checkout e abriu o painel web de HML. O formulário pediu só o nome do titular sintético.
- A consulta à API do Stripe confirmou Checkout concluído em sandbox, total de R$ 0,00, três dias de teste e ausência de método de pagamento. O Stripe marcou a sessão de valor zero como `paid`.
- O `.exe` 0.1.1.0 de HML recebeu o retorno local do Google. A primeira captura da janela após o retorno ficou em branco, enquanto a árvore de acessibilidade exibia a tela de primeiro acesso. A primeira reabertura restaurou essa tela com a sessão ativa. Após concluir a orientação inicial, o painel abriu.
- Fechamos o painel sem usar **Sair**, conferimos o fim do processo e reabrimos pelo atalho do Menu Iniciar. A nova instância mostrou o painel, com saudação e saldo, sem abrir outra autorização Google. SHA-256 do executável instalado `f3259f9f1a8adae665af7c5ced3cb252c06c2242f184f0e6f5fbdf7eec16a8cc`.

As evidências sanitizadas estão no recibo local `%LOCALAPPDATA%/yFinnance/netlify-candidatos/cadastro-google-021-73200bec0638-j8dtfrqh/candidate/hml/hml-acceptance.json`. Custo adicional de R$ 0.

## Publicação em produção

| Item | Evidência |
| --- | --- |
| Deploy canônico | `6b2442682db18608a92173c3` |
| ZIP promovido, SHA-256 | `41168600dbaf192401504eeb16ae0dde2671e2fd75864165a21a502320c1f666` |
| Reversão compatível com o esquema 021 | `6b244236fbe211d54283c7d0` |
| Resguardo autenticado do esquema 020 | `285698dd-9e6c-4811-8bed-b5f24a60be5a` |
| Migração 021, SHA-256 | `e6f930627887266a965b182f8c542790f431e8c575d5880fc8a24b8bcb87818c` |
| Instalador 0.1.1, SHA-256 | `0d505f50a42734fcb388f4259a00b8d63a9d67fd7418071f86628e41601ef0ed` |

PRD recebeu o mesmo ZIP de HML após o resguardo e a migração. O domínio público respondeu HTTP 200 no endpoint de saúde, trouxe oito ofertas em leitura e apresentou **Criar conta com Google** na entrada e na escolha do plano. O site também apresentou **Entrar com Google**, login por senha e o download Windows. O download 0.1.1 foi conferido pelo SHA-256. O aceite financeiro passou somente no Stripe sandbox de HML. Custo adicional de R$ 0.
