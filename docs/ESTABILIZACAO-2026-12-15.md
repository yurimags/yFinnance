# Estabilização do yFinnance

O candidato local parte de `544b276`, que incorpora os ajustes de Perfil, Telegram, domínio e Portal posteriores a `cc0ed63`, a revisão conferida em `main` no GitHub. O log operacional atribui a implantação do Telegram de 9/12 a `179235d`. A diferença até `544b276` é documental. O checkout `C:\financas` está numa etapa anterior do redesenho e tem trabalho local em andamento. A branch de estabilização usa um checkout isolado.

## O que foi corrigido

| Área | Correção | Evidência local |
| --- | --- | --- |
| Navegação | O foco chega ao título ao trocar de tela. Reativar a área atual preserva o foco e uma resposta atrasada respeita o foco movido pela pessoa. | [Roteiro de navegação](../infra/galeria/conferir-navegacao.mjs) com 27 cenários em Edge a 375 e 1280 px. |
| Nova conta | O formulário de criação só exibe os campos aplicáveis. A opção Arquivada permanece na edição. | O roteiro percorre Perfil, Contas e cartões e Nova conta pelo teclado e confere o retorno do foco ao fechar. |
| Preparação do banco | O bootstrap cria o schema de extensões em um Postgres vazio. | Em Postgres 17.6 local, a primeira execução aplicou as 17 migrações do registro. A segunda aplicou zero. `pgcrypto` e `unaccent` ficaram em `extensions`. |
| Isolamento de testes | A proteção cobre os quatro destinos PostgreSQL usados na suíte, incluindo as conexões opcionais de provisionamento e do papel de execução. O executor local exige o mesmo banco sintético para todas elas. | [Testes da proteção](../tests/alvo-de-teste.test.mjs) e verificação do executor antes de abrir qualquer conexão. |

A galeria sintética também percorreu 12 telas nos temas claro e escuro a 320 px, sem rolagem horizontal na página nem exceção de JavaScript. O recorte manteve a identidade Azul meia-noite e priorizou problemas reproduzidos de navegação e apresentação.

Em Node 22.23.5 e Postgres 17.6, a rodada completa aprovou 1.529 de 1.531 testes. Os dois casos restantes exigiam login com o papel restrito `yf_runtime`. A revalidação em banco descartável novo, com esse papel sem privilégios de superusuário e sujeito a RLS, aprovou 96 de 96 testes, incluindo os dois casos e os controles finais de destino. Nenhum teste foi pulado nas duas rodadas.

## Roteiro de aceite

A Vercel confirmou em 15/12 que HML e PRD usam projetos distintos e Node 22.x em `gru1`. Os domínios apontavam respectivamente para `dpl_4cUPAP3KXyV91zL8v9MVLBf4Bf2y` e `dpl_8heLWCNgPw3Edmwzqdk3NmS36XgH`. Os deploys por CLI não registraram o SHA do Git nos metadados consultados. A próxima implantação candidata precisa registrar a revisão, a evidência de aceite e a identificação do artefato.

1. Confirmar o que está no artefato atual de HML antes de substituí-lo. Conferir runtime, capacidade, versões e esquema do Postgres, migrações e separação de credenciais e dados. Manter a navegação em [HML](https://yfinnance-hml.ytech.app.br) e [PRD](https://yfinnance.ytech.app.br), inclusive nos retornos de autenticação e cobrança.
2. Validar a revisão candidata em HML com dados sintéticos. Percorrer cadastro e confirmação de e-mail, sessão e recuperação de erro, Extrato e competência, lançamentos e parcelas, importação, Perfil e painel. Usar desktop e celular, teclado, temas claro e escuro e PT/EN.
3. Validar Checkout, webhook, retorno e troca de plano no Stripe sandbox com os preços habilitados. Para o Telegram, usar bot separado de HML e dois titulares, com pausa, revogação e isolamento. A consulta por IA requer acesso próprio em HML a uma rota gratuita com limite zero. A configuração dessa integração só apareceu em PRD durante a consulta de metadados.
4. Registrar o hash e a evidência de HML na fila de publicação. Conferir a equivalência de configuração e promover o artefato aceito somente quando as dependências estiverem resolvidas. Confirmar a versão servida após a promoção.

WhatsApp, Instagram e Open Finance com fornecedor seguem seus próprios critérios de ativação. A estabilização usa recursos locais já disponíveis e não aciona serviços pagos nem realiza cobranças de teste em Stripe live.

## Execução em HML em 15/12

O candidato `ea127e543a6a47b94e5c5294bf55957e1b927070` está ativo em [HML](https://yfinnance-hml.ytech.app.br) e no alias HML que recebe os webhooks do Stripe. A Vercel registrou o deploy `dpl_4b7qyfFekQ2puswhFVsXEacnYjhG` como pronto, com Node 22.x em `gru1`. O pacote prebuilt tem SHA-256 `0f51268b6af9ffbe3e5abd0c972faf013fd9b4b9e63082b3fa3977a63f38c19e`. Seu manifesto foi conferido e a função carregou o binário de canvas em Linux sem acesso à rede. [Deploy candidato](https://vercel.com/yurimags21/yfinnance-homologacao-20261207/4b7qyfFekQ2puswhFVsXEacnYjhG)

Antes da troca, os 182 arquivos versionados presentes no pacote anterior correspondiam byte a byte ao runtime de `179235d` e `544b276`. O pacote candidato alterou quatro deles. Após a troca, a saúde retornou 200 em ambos os aliases HML e os hashes de `app.js` e `telas.js` corresponderam ao candidato. O deploy anterior, `dpl_4cUPAP3KXyV91zL8v9MVLBf4Bf2y`, serve como referência de reversão. PRD continuou servindo `dpl_8heLWCNgPw3Edmwzqdk3NmS36XgH`.

O Neon HML usa o plano gratuito `free_v3` e PostgreSQL 18.7. Uma consulta somente leitura confirmou limite de 112 conexões, 13 observadas, registro na versão 17 e os quatro schemas preexistentes na versão 13. As 19 tabelas verificadas do registro têm RLS forçada e as extensões `pgcrypto` e `unaccent` estavam disponíveis. O candidato não exige novas migrações de tenants ou de registro. A diferença em relação ao PostgreSQL 17.6 de PRD deve ser conferida antes de uma eventual promoção.

| Fluxo | Evidência em HML |
| --- | --- |
| Chrome em desktop e celular | Login de titular sintético. Extrato, Planejar e Perfil terminaram com foco no título e sem rolagem horizontal em 1280 e 375 px. Nova conta abriu sem texto residual, Escape devolveu o foco e a volta ao Perfil selecionou Contas e cartões. Tema escuro e troca PT → EN → PT passaram. |
| Fluxos financeiros | Em 19 verificações HTTP autenticadas, houve criação e edição de despesa, consulta por competência, parcelamento com repetição idempotente e importação CSV com prévia, confirmação e reversão. Também passaram renovação de sessão, logout, revogação e isolamento entre os dois titulares. |
| Painel | A tela de entrada respondeu 200. A API de operador recusou acesso sem sessão e com sessão de titular. |
| Cadastro e Stripe | Checkout sem confirmação retornou 403. O Resend entregou a mensagem sintética no plano gratuito, o e-mail foi confirmado no domínio HML e o Checkout exibiu modo de teste, oferta BRL e retorno HML. A API do Stripe confirmou sessão aberta, sem assinatura, intenção de pagamento ou cobrança. |
| Telegram | O bot é dedicado a HML e tem webhook no domínio pago de HML. O webhook autenticado recebeu uma atualização sintética de chat inexistente sem resposta externa. O bot respondeu no único chat humano disponível e protegeu seu vínculo preexistente. Os dois titulares sintéticos permaneceram separados. |

O convite de Telegram foi revogado e os dois titulares de teste foram removidos do Neon HML. A sessão de Checkout de teste ficou aberta para expiração, sem iniciar pagamento.

**Aceite integral bloqueado.** Completar uma assinatura no sandbox Stripe atual enviaria eventos também a um endpoint legado de PRD. Um sandbox dedicado precisa preservar a consulta às assinaturas HML já vinculadas, cujos IDs pertencem ao sandbox atual. No Telegram, o único chat humano autenticado já está vinculado a uma conta preexistente. Faltou um par de chats livres e autorizados para completar vínculo, pausa e revogação de ponta a ponta. A conversa livre com IA também requer uma chave própria de HML com limite zero. A revisão permanece fora da fila de produção até o aceite integral.

- [Matriz funcional de referência](evidencias/lancamento-2026-12-07/matriz-funcional-r9.md)
- [Registro da integração Telegram](ETAPA-2-IA-TELEGRAM.md)
- [Identidade visual Azul meia-noite](superpowers/specs/2026-12-06-redesenho-v2-azul-meia-noite.md)
