# Configuração live — conferência somente leitura

Em 07/12/2026, o Dashboard autenticado da Stripe foi consultado sem criar cobrança, cliente, sessão Checkout, reembolso ou alteração live.

- Conta live: `acct_1U5DPo2MxD6YAe57`, yTech. A tela de status exibiu `Active` e `No active tasks to complete`.
- Produto: `prod_VjvvJw2nmk6ZMM`, yFinnance Essencial, `Active`.
- Preço padrão: `price_1UiS3r2MxD6YAe57XVCO770e`, BRL 19,90/mês; zero assinaturas ativas visíveis no produto durante a conferência.
- O período gratuito do aplicativo é configurado na solicitação Checkout; o campo `Trials` do catálogo de preços não constitui prova do Checkout final.

Essa conta é diferente do sandbox `acct_1U5DPz2MjwEX0arv`. Os hosts novos continuam em homologação financeira com Neon isolado e preço de teste. Não se configurou webhook live contra esses hosts.

Pendente antes do corte: destino de produção definitivo, credencial live no ambiente correto, preço live correspondente, assinatura do webhook e retorno/portal da URL definitiva. A presente leitura não equivale à publicação nem a uma prova de cobrança live; nenhuma cobrança real foi autorizada ou executada.
