# Confirmação de e-mail no cadastro público

O titular escolhe o plano, informa o e-mail e recebe um link na origem
canônica de `YF_URL_CADASTRO`. O link vence em 30 minutos. Abrir a página
apresenta o botão de confirmação. O clique consome o link e o navegador
recebe a confirmação por cookie. A pessoa pode abrir a mensagem em outro
dispositivo e continuar por lá.

Por endereço, o cadastro permite um envio por minuto e até cinco por janela de
24 horas, contada a partir do primeiro envio.
A nova emissão substitui o link anterior. Se o provedor recusar o reenvio,
o link anterior volta a valer até o vencimento. Em caso de timeout, o link
novo fica válido para eventual entrega. As duas situações contam para o
limite de envio.
A confirmação permite retomar o cadastro pelo mesmo navegador por sete dias.

## Checkout e contas existentes

A confirmação do e-mail ocorre antes da criação do Customer e da sessão do
Stripe Checkout. A sessão usa o Customer com o endereço confirmado, que
aparece preenchido no Checkout. O retorno exige uma confirmação vigente no
navegador, e o servidor confere o endereço antes de concluir o cadastro. Para
retomar a mesma tentativa em outro navegador, peça e confirme um novo link
para o mesmo endereço.
[Stripe Checkout Sessions](https://docs.stripe.com/api/checkout/sessions/create).

Contas existentes continuam entrando com o e-mail e a senha atuais. Sessões
Checkout emitidas antes da mudança podem concluir pelo fluxo anterior, com
o cookie do navegador que abriu a sessão e as provas de origem já exigidas
pelo cadastro.

## Configuração por ambiente

1. Configure `YF_URL_CADASTRO` com a origem HTTPS do ambiente. O endereço no
   e-mail usa essa configuração.
2. Verifique no Resend o domínio do remetente. Configure o endereço em
   `YF_EMAIL_CADASTRO_DE`, por exemplo `yFinnance <contas@example.test>` como
   formato. Desative o rastreamento de cliques no domínio de envio
   transacional para preservar o link de confirmação.
   [Domínios verificados no Resend](https://resend.com/docs/dashboard/domains/introduction).
3. Crie uma chave Resend com permissão de envio restrita ao domínio e guarde-a
   no segredo de servidor `RESEND_API_KEY`. Use chaves distintas por ambiente.
   [Permissões de chave no Resend](https://resend.com/changelog/new-api-key-permissions).
4. Conceda `Customers: Write` à chave Stripe restrita usada no cadastro,
   além das permissões de Checkout já previstas. Homologação usa seu banco
   separado e a chave sandbox como principal. Produção mantém Stripe live.
5. Aplique [a migração 017 do registro](../src/migrations-pg/registro/017-confirmacao-email-cadastro.sql)
   antes de publicar o código que usa a confirmação. Siga a preparação e o
   resguardo de banco já adotados para o ambiente.
   [Operação e recuperação](OPERACAO-RECUPERACAO.md).

O envio retorna indisponível quando a configuração do provedor está ausente.
O login e o retorno de sessões já iniciadas continuam disponíveis. Os
cadastros abandonados são elegíveis ao expurgo após 90 dias.
O limite de envio é por endereço de destino. Para limitar rajadas com muitos
destinatários, a regra de borda deve valer somente para
`POST /api/cadastro/email`, preservando login e retorno do Checkout.

## Verificação local

Use um PostgreSQL local preparado com as migrações do projeto, chaves de
dados sintéticas e Node 22. O cenário HTTP injeta `enviarEmailCadastro`,
captura as mensagens em memória e simula o Stripe. O relógio injetável permite
exercitar a expiração e o reenvio na mesma execução.

```sh
npm test -- tests/cadastro-email.test.mjs tests/cadastro.test.mjs tests/cadastro-checkout.test.mjs
```
