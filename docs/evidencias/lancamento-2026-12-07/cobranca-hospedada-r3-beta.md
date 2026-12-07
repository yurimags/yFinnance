# Beta: conclusão de cadastro hospedado e interface pendente

Consulta somente leitura em 7 de dezembro de 2026. [Evidência JSON](./cobranca-hospedada-r3-beta.json). Nenhuma alteração de código ou escrita no Stripe/Neon por este agente. Conta Stripe yTech sandbox `acct_1U5DPz2MjwEX0arv`, `livemode=false`. Não foram lidos hashes de senha, tokens, famílias de sessão, IPs ou user agents.

## Resultado

O provisionamento e a criação do titular **concluíram e foram persistidos**. O estado encontrado não sustenta a hipótese de cadastro ainda preso em SQL. A interface “Criando sua conta…” observada pelo coordenador permanece um problema de conclusão/navegação sem causa identificada por estas consultas. A presença da extensão 1Password na aba não prova causalidade.

## Stripe

Cliente `cus_Vle7fenUZDqRdI`, assinatura `sub_1Uk6pL2MjwEX0arvSYyu6B8k`, Checkout `cs_test_a06PuQ5vJr3LD5hWdBtdlEGFOoc6VqS3C4uPAhSTDLLyfvuetbh1Y4vlsH`, todos de teste. Checkout `complete`, `mode=subscription`, valor total zero BRL, retorno/cancelamento na origem `https://yfinnance-homologacao-20261207.netlify.app`. Assinatura `trialing`, sem clock e sem método padrão. A fatura inicial `in_1Uk6pL2MjwEX0arvs8AqJmrd` está `paid` com valor devido/pago zero; não constitui prova de cobrança de cartão ou renovação paga.

Metadata de cliente, Checkout e assinatura vazia. O vínculo com o tenant é comprovado por IDs no registro da aplicação, não por metadata inexistente. A referência protegida do Checkout existe; seu conteúdo não foi publicado nesta evidência.

## Registro, schema e autenticação

- Tenant `t448c7c39f664e17ddf30d404ab5709ef`, `ativa`, sem suspensão/licença limitadora; mesmos IDs de cliente e assinatura.
- Quatro eventos reais aplicados uma vez no ledger: Checkout concluído, fatura paga, pagamento de fatura bem-sucedido e assinatura criada. Todos processados por volta de `18:39:56Z`, sem motivo de recusa.
- Schema e tabelas de usuários/sessões/histórico de migrations presentes. Nove migrations registradas entre `18:42:27.765Z` e `18:42:33.025Z`; durações registradas somam **4927 ms**. Essa soma mede as migrations, não o tempo completo da requisição nem o intervalo anterior à criação do schema.
- Usuário dono `usuario_id=1`, ativo, sem bloqueio, criado em `18:42:38.189Z`.
- Duas sessões não revogadas persistidas em `18:42:38.800Z` e `18:42:45.693Z`. Isso comprova execução da abertura de sessão no servidor; não comprova que o navegador recebeu os cookies. Sem IDs/tokens/famílias exportados.
- Amostra `pg_stat_activity` às `18:45:37Z`: nenhuma sessão não-idle de `yf_runtime`/`yf_provisionador`. Não há evidência de lock ou consulta longa pendente nessa amostra. A consulta diagnóstica durou 537 ms e não tentou alterar/resolver/migrar o tenant.

O diagnóstico usou script ignorado `.vercel/conferir-beta-r3.mjs`: valida projeto Neon, host, banco e role homologados antes de abrir handles, restringe a conta ao customer Beta, consulta só colunas explícitas e classifica atividade sem retornar textos SQL. Nenhum segredo foi gravado no JSON.

## Distinção entre servidor e navegador

O caminho de cadastro em `src/http/cadastro.mjs` valida Checkout, prepara o schema, cria o titular e abre sessão em transação; a reentrega autentica a senha existente sem substituí-la. Os registros observados provam que esse trabalho chegou ao commit. Duas sessões podem decorrer de requisições repetidas; sem a captura de rede, não foi atribuído um motivo.

Em `src/web/app.js`, o formulário aguarda `requisitar`, valida `destino` e chama `location.assign`; o botão retorna ao estado original no `finally`. `requisitar` chama `fetch` sem limite de espera explícito por `AbortSignal`. Isso permite espera prolongada se o navegador/conexão mantiver a operação pendente, mas não demonstra a causa deste incidente. Não houve alteração do frontend nesta frente.

Ainda faltam a captura de status/duração/resposta da requisição de concluir, recebimento do cookie, navegação executada e eventual erro JS/Netlify. Não foi lido log de provedor nem reproduzido POST de cadastro. Recuperação segura para o coordenador testar pela interface: recarregar ou entrar com as credenciais já definidas, preservando o cliente/tenant existentes. Não criar outro Checkout para contornar a tela.

Renovação paga, dunning e recuperação de pagamento continuam sem prova neste cliente no instante consultado.
