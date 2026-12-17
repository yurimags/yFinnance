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

## Fila de produção

A publicação depende de concluir o cadastro em HML com uma identidade Google de teste, passar pelo Checkout do Stripe sandbox e confirmar a entrada e a retomada da sessão pelo Windows 0.1.1. Depois desse aceite, conferir versões e capacidade, criar o resguardo independente de PRD e aplicar o esquema 021 com reversão compatível antes de promover o mesmo ZIP. PRD permanece com Stripe live para operação regular. A rodada de testes acontece com Stripe sandbox, dados sintéticos e custo adicional de R$ 0.
