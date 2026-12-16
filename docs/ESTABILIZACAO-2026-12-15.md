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

O candidato `ea127e543a6a47b94e5c5294bf55957e1b927070` foi publicado primeiro em [HML](https://yfinnance-hml.ytech.app.br) na Vercel, cujo alias então recebia os webhooks do Stripe. A Vercel registrou o deploy `dpl_4b7qyfFekQ2puswhFVsXEacnYjhG` como pronto, com Node 22.x em `gru1`. O pacote prebuilt tem SHA-256 `0f51268b6af9ffbe3e5abd0c972faf013fd9b4b9e63082b3fa3977a63f38c19e`. Seu manifesto foi conferido e a função carregou o binário de canvas em Linux sem acesso à rede. [Deploy candidato](https://vercel.com/yurimags21/yfinnance-homologacao-20261207/4b7qyfFekQ2puswhFVsXEacnYjhG)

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

**Resultado da primeira rodada.** Completar uma assinatura no sandbox Stripe compartilhado enviaria eventos também a um endpoint legado de PRD. Os IDs de assinaturas HML existentes pertenciam a esse sandbox. No Telegram, o único chat humano autenticado já estava vinculado a uma conta preexistente. Faltavam dois chats livres para concluir vínculo, pausa e revogação pelo transporte real e uma chave própria de IA com limite zero. As provas complementares foram executadas nas rodadas seguintes.

## Preparação da produção

O arquivo prebuilt aceito nos testes da aplicação em HML foi extraído para a área local de publicação com vínculo exclusivo ao projeto PRD. O hash do arquivo e os 428 itens do manifesto conferiram em Linux sem rede. O alvo de reversão do aplicativo é `dpl_8heLWCNgPw3Edmwzqdk3NmS36XgH`.

Em consulta somente leitura, o Supabase de PRD apresentou PostgreSQL 17.6, 14 conexões em uso de um limite de 60 e os hashes esperados das 17 migrações do registro e das 13 migrações de cada um dos três schemas de clientes. As 78 tabelas verificadas nesses schemas têm RLS forçada. Esta revisão não requer alteração no banco. O domínio pago de produção respondeu HTTP 200 com o artefato anterior e catálogo em modo live. O domínio de HML respondeu HTTP 200 com `ea127e5` e catálogo em modo teste.

A segunda rodada integral em Node 22.23.5 e Postgres 17.6, com o papel restrito preparado antes dos testes, aprovou 1.531 de 1.531 casos, sem falhas, cancelamentos ou testes pulados.

No Stripe sandbox, a reentrega dirigida do evento de Checkout da fixture sintética R3 chegou somente ao webhook de HML e retornou HTTP 200. O registro permaneceu com o horário de processamento original e o titular descartado não foi recriado. Também foi possível correlacionar, apenas em leitura, uma ativação sandbox anterior de HML com seu registro aplicado. O código de Checkout, webhook e Portal é o mesmo na base publicada e no candidato. As 46 regressões locais de Stripe, reconciliação, cadastro e Portal passaram com transporte simulado. Uma nova assinatura e uma troca de plano completa continuaram fora do ensaio isolado.

Dois testes de Telegram passaram com o código exato do candidato, dois titulares sintéticos no Neon HML e transporte simulado sem saída para Telegram ou OpenRouter. A prova percorreu vínculo, isolamento entre os titulares, pausa, retomada, reentrega, confirmação e revogação. A contagem de schemas temporários foi zero ao final. O SHA-256 do TAP é `518892558d6f17ffbd2db6b968495249dcb6cf1195b14a320d8738b6973db11a`. A prova complementa a resposta real do bot e o webhook remoto. O catálogo atual confirmou a rota ZDR de produção com preço zero, e a credencial de PRD documentada apresentou limite e consumo de US$ 0 na consulta de metadados. A inferência real em HML permanece sem prova por ausência de chave própria.

O único time Vercel habilitado no acesso atual está no plano Hobby. A Vercel restringe esse plano a uso pessoal ou não comercial, enquanto o catálogo de produção oferece assinaturas live. Essa condição impede concluir a publicação comercial no destino atual com o orçamento de R$ 0. O pacote segue preparado localmente. [Termos da Vercel](https://vercel.com/legal/terms) · [Condição de hospedagem registrada no projeto](promocao-live.md)

## Migração autorizada para a Netlify

O titular autorizou a migração com custo adicional de R$ 0 no time existente Netlify Free Legacy. O projeto Netlify anterior de HML está desativado. Os novos projetos de HML e PRD têm configuração isolada. O DNS permanece no Registro.br. No início da migração, os CNAMEs de HML e PRD apontavam para a Vercel com TTL de 3.600 segundos. [Uso comercial no Free](https://www.netlify.com/blog/introducing-netlify-free-plan/) · [Cotas sem cobrança no Free Legacy](https://docs.netlify.com/manage/billing/billing-for-legacy-plans/billing-faq-for-legacy-plans/)

O primeiro deploy do [Netlify HML](https://yfinnance-hml-20261215.netlify.app) serviu `ea127e5` no deploy `6b214debac46c34c12b6c33e`. O ZIP da função tem SHA-256 `f21f93c3a82ab1eb25aa2f9a1741c6aabcce9a5cc55818dfb5cd4734e73e4ac4`. O adaptador Netlify e os portões de segurança passaram em 12 testes locais. A prova offline leu PNG e PDF rasterizado por OCR. Os hashes de `app.js` e `telas.js` no destino conferem com o candidato e a CSP continua ativa.

Na Netlify, os testes autenticados com dois titulares passaram em 11 verificações, incluindo isolamento, gravação e leitura de despesa no Neon HML e revogação de sessão. Os dois titulares descartáveis foram removidos. O catálogo retornou oito planos sandbox e apontou o cadastro para o domínio pago de HML. O webhook do Telegram Netlify retornou 401 sem o segredo e 200 para a atualização sintética autenticada, sem mensagens nem gravação.

O Registro.br confirmou o CNAME de HML apontando para `yfinnance-hml-20261215.netlify.app.`. O painel rejeitou a substituição no mesmo salvamento por conflito de CNAME. A troca em duas gravações produziu um breve NXDOMAIN no domínio de HML entre a retirada e a publicação do novo registro. Depois, os dois autoritativos e os recursivos do Google e da Cloudflare confirmaram o novo destino. O CNAME de PRD continuou apontando para a Vercel. A reversão de HML usa `ef7b21c9d4ece263.vercel-dns-017.com.` e a de PRD usa `297cad516d528ef2.vercel-dns-017.com.`.

O certificado gerenciado de HML foi emitido para `yfinnance-hml.ytech.app.br`, com validade até 15 de março de 2027 às 13h42 UTC. O TLS e a rota de saúde passaram nas duas bordas verificadas da Netlify. Pelo domínio público, os hashes de `app.js` e `telas.js` coincidiram com o candidato. O catálogo de cadastro retornou oito planos em sandbox. A mesma rota Netlify recusou webhook Stripe sem assinatura e aceitou a atualização sintética R3 autenticada, preservando o registro original e o Neon HML sem o titular descartado.

O QA independente aprovou 15 verificações HTTP no domínio oficial. Dois titulares sintéticos foram autenticados, mantiveram extratos isolados, tiveram suas sessões revogadas e foram removidos. No Chrome em 1.280 e 375 px, Extrato, Planejar e Perfil abriram sem rolagem horizontal e com foco no H1 por teclado. Cadastro de conta, retorno de foco, temas, alternância PT/EN e saída passaram. Uma medição de entrada até carregar a base levou 21,476 s. O selo exibido no desktop foi depois desligado na configuração nativa de HML e PRD, no mesmo plano gratuito. O HTML canônico HML passou a coincidir integralmente com o artefato. O JSON sanitizado tem SHA-256 `db71e9a0dbae38512491208e37eb8a2e3680864dd04875aadee0cdbe36ea5fb8`. [Evidência de QA](evidencias/estabilizacao-2026-12-15/qa-netlify-hml-canonico-2026-12-15.json)

O ensaio Stripe do mesmo código em sandbox descartável completou cadastro sintético, abertura e retomada de Checkout, faturamento com cartão de teste, ativação, troca Basic → Plus no Portal hospedado, retorno à conta e cancelamento. A finalização hospedada da sessão nova exigia reivindicar o sandbox descartável. A entrega real de um Checkout concluído foi coberta pelo reenvio dirigido da fixture R3 no HML canônico. O ensaio deixou zero clientes, sessões abertas e assinaturas vigentes no sandbox descartável. SHA-256 da evidência `98b1462150b0787f0bc04ad0d9f3f7c5d0d735c58438b39b10f2d708c12c0852`. [Aceite Stripe](evidencias/estabilizacao-2026-12-15/stripe-aceite-hml-2026-12-15.md)

A chave exclusiva de IA de HML autorizada pelo titular manteve saldo, teto e uso de US$ 0. O código consultou o provedor real com dados sintéticos e respondeu R$ 18,50 pelo transporte simulado do Telegram, sem criar lançamento ou pendência. O Neon HML terminou com zero schemas do ensaio. SHA-256 da evidência `be6cb76a0856f730b3d61213ad81da239666340b2f541f11bed5c736b8067729`. [Aceite OpenRouter](evidencias/estabilizacao-2026-12-15/openrouter-hml-sanitizado.json)

O projeto PRD técnico `94dcc34f-997b-44d0-8eee-0d5e48be14f7` foi criado no mesmo plano gratuito. As credenciais exclusivas de produção autorizadas são uma chave Stripe live restrita e uma chave Send-only do Resend para `mensagens.ytech.app.br`. As provas Stripe live usam consulta de catálogo e metadados, sem cobrança de teste.

O primeiro [deploy técnico PRD](https://yfinnance-prd-20261215.netlify.app) foi `6b21530ed6129956b3cf020b`, com o mesmo SHA-256 do primeiro ZIP HML. A saúde respondeu HTTP 200 e o catálogo de cadastro trouxe oito ofertas BRL em live e o retorno para `yfinnance.ytech.app.br`. A chave restrita consultou 13 preços live e seis configurações ativas do Portal que ocupam as oito posições do catálogo atual. Os hashes de `app.js` e `telas.js` conferiram e os endpoints recusaram requisições sem assinatura ou sem segredo. O DNS público de PRD ainda aponta para o deploy anterior durante essa verificação.

O resguardo cifrado de PRD `2a84f839-2113-472c-bf50-36d98b4493c3` concluiu em 15 de dezembro às 14h48 UTC, com snapshot sincronizado de quatro schemas e 100 tabelas. A pasta local tem ACL para o titular e o sistema. O inventário tem SHA-256 `00b8be476adf98733e4e7e81f08240a50536f0edf4a227a8b3e1efc5b52a9098`.

O titular autorizou a emissão gratuita de um certificado DNS-01 para preparar o TLS no novo destino antes do corte de PRD. Após a reautenticação, o Registro.br publicou o TXT temporário e os dois servidores autoritativos e dois recursivos confirmaram o registro. O certificado Let's Encrypt para `yfinnance.ytech.app.br` foi instalado e validado nas duas bordas da Netlify antes da mudança do CNAME. A prévia retornou saúde 200 e oito planos live pela autoridade de produção e o certificado inicial vence em 15 de março de 2027 às 13h56 UTC. O HTTP passou a redirecionar para HTTPS nas duas bordas. O TXT foi retirado após a emissão.

O segredo de assinatura do access token mudou no novo destino. O refresh continua no banco de produção. Uma aba antiga com token em memória pode precisar ser recarregada para renovar a sessão no novo destino.

## Regressão de abertura encontrada antes do corte

Em HML, uma segunda abertura autenticada na Netlify levou 30,139 s. A Vercel HML levou 1,096 s no mesmo fluxo, com o mesmo candidato e titular sintético. As chamadas retornaram HTTP 200. A categoria limitou a abertura na Netlify com 14,328 s. A fixture foi removida. Em PRD, três leituras públicas do estado de autenticação de um titular já provisionado levaram 6,240 s, 2,078 s e 2,079 s na prévia Netlify e 0,422 s, 0,197 s e 0,156 s na Vercel. As funções gratuitas da Netlify rodam em Ohio. O Neon HML e o Supabase PRD estão em São Paulo. A região multiplica o custo de comandos SQL sequenciais, junto com a inicialização do contexto. [Medições históricas](evidencias/lancamento-2026-12-07/latencia-netlify-retomada-r9.md) · [Regiões da Netlify](https://docs.netlify.com/build/functions/configuration/#region)

O ajuste concentra as leituras de contas, categorias, configurações e contagem de transações em um snapshot protegido, com uma requisição do navegador. A abertura usa também os dados públicos do usuário devolvidos pela renovação da sessão para carregar o idioma. Os endpoints existentes de diagnóstico, contas e categorias permanecem disponíveis. O ajuste exige novo empacotamento e nova validação em HML antes da publicação.

O novo candidato é `a970e7af824a066a35af527429e2a54ad34d3db9`. O ZIP Linux tem SHA-256 `18aa37b6235b4a4ea5ab2dd147de434e292d2c71397a6b1954456c5b163a2100`, com 816 itens verificados. As 34 migrações no pacote são idênticas às do artefato anterior. A prova offline leu PNG e PDF sintéticos. O pacote foi enviado para o deploy HML `6b215b2d5fefe0b3d6f90aa8`.

A suíte final aprovou 1.532 de 1.532 testes em Node 22.23.5 e PostgreSQL 17.6, com TLS e o papel restrito `yf_runtime`. A prova usou o checkout `8ff95dc`, que acrescenta ao candidato somente a entrada do novo teste no inventário do README. O TAP local tem SHA-256 `d8f6166c73266d143c776a7c7da84721ccd1cbfe7fdf46a705ba17c928f6cc44`.

## Fila de produção

A revisão `a970e7af824a066a35af527429e2a54ad34d3db9` entrou na fila depois dos ensaios no deploy HML `6b215b2d5fefe0b3d6f90aa8`. O artefato a promover é o ZIP `18aa37b6235b4a4ea5ab2dd147de434e292d2c71397a6b1954456c5b163a2100`.

O Chrome abriu o painel em 4,107 s a 1.280 px e 2,358 s a 375 px, com foco por teclado, idiomas, temas e logout aprovados. A sequência HTTP completa de entrada, estado, refresh e base levou 16,829 s e 16,028 s em dois titulares sintéticos. A nova base levou 3,315 s e 3,298 s e retornou 401 sem token, com token de outro titular e após logout. Os dois titulares foram removidos. Os tempos do navegador e da sequência HTTP medem etapas diferentes. SHA-256 `8c801be620fea003b80509161c83227de6149b0dca6cf976a4d9f4efb190e157`. [Evidência do novo candidato](evidencias/estabilizacao-2026-12-15/qa-netlify-hml-a970e7a-2026-12-15.json)

O Stripe registrou nova reentrega oficial da fixture sandbox R3 apenas ao destino de HML às 15h26 de 15 de dezembro, com HTTP 200 e `recebido: true`. A saúde e a oferta sandbox permaneceram ativas no domínio HML. O aplicativo confirmou os binários de OCR no ZIP, CSP ativa, o selo da hospedagem desligado e nenhuma alteração de migração.

## Publicação em produção

O mesmo ZIP foi promovido no deploy Netlify PRD `6b215c3b1210808f0e5bda3b`. Nas duas bordas, o SNI pago passou em dez sondas de saúde, catálogo live, HTML, JavaScript e CSP. O Registro.br publicou `yfinnance-prd-20261215.netlify.app.` em `yfinnance.ytech.app.br`. A operação exigiu duas gravações e houve resposta DNS negativa temporária entre elas. Às 15h29 UTC, os autoritativos e quatro recursivos públicos já apontavam para a Netlify. Parte do cache manteve a Vercel respondendo HTTP 200 durante a transição. O artefato preservado em `%LOCALAPPDATA%/yFinnance/netlify-candidatos/a970e7af824a-8f319e7628c741dc8fd0526959ca5f85/fonte/.vercel/netlify-prova-linux/dist/yfinnance.zip` foi conferido novamente pelo SHA-256 da fila.

O certificado gerenciado da Netlify foi confirmado às 15h31 UTC nas duas bordas, com SAN do domínio pago e renovação automática habilitada. O HTTP redireciona para HTTPS.

O webhook Stripe live `we_1UkRIW2MxD6YAe57rQDdvO6m` passou a usar `https://yfinnance.ytech.app.br/api/stripe/webhook`, preservando o segredo, a versão `2026-07-29.dahlia`, 13 tipos de evento e o estado ativo. Os pagamentos de teste ficaram no sandbox. O destino Stripe sandbox `we_1UkPdw2MjwEX0arvLrHsVyfE`, que ainda enviava eventos ao alias Vercel de PRD, foi desativado. A API confirmou zero destinos sandbox ativos apontando para PRD e o endpoint canônico de HML ativo com dez tipos de evento.

O bot oficial passou a usar `https://yfinnance.ytech.app.br/api/telegram/webhook`, com o mesmo segredo, os tipos `message` e `callback_query`, 40 conexões e preservação de entregas pendentes. O Telegram confirmou fila zero e ausência de erro. A rota da Netlify retornou 401 sem segredo e 200 para uma atualização sintética vazia autenticada, sem gravação nem mensagem. O bot dedicado de HML passou pela mesma prova no seu domínio e permaneceu separado.

A entrada pública abriu no Chrome pelo domínio oficial. A fila foi concluída com custo adicional de R$ 0. A evidência técnica do deploy, DNS, certificado, integrações e resguardo tem SHA-256 `ac9e76f3af939d2d7f709000bd0c793b56d97e9798030240313f40994c345b2f`. [Evidência de produção](evidencias/estabilizacao-2026-12-15/netlify-prd-infra-2026-12-15.json)

## Candidato yFinnance Desktop e entrada com Google

A revisão `417a9ba` passou na homologação da PWA e do login Google em Edge e Chrome. O mesmo artefato entrou na fila de produção e aguarda promoção. [Revisão, artefato e evidências](evidencias/desktop-google-2026-12-15/aceite.md)

## Instalador Windows e login Google na janela própria

Homologado em 16/12/2026. Revisão `d7a695d732434d7b9e775f01bebf227110e8f150`, deploy HML `6b228db005a4029475293488`, ZIP da função `7bdea1875bec4c25c247a027347aeb2f946de04bf753f533450242a402298b5e` e instalador `fff21c8e1718d08daaf1625b8f0fd0e07227840ad89ba868645f18f616383cfd`. O download de teste, exclusivo de HML, foi liberado após o login real com Google, a reabertura da sessão e a validação do artefato. [Aceite e reversão](evidencias/windows-installer-2026-12-16/validacao.md)

A fila de produção aguarda solicitação de promoção, conferência de versão, capacidade, configuração equivalente, Google OAuth exclusivo de produção e resguardo com reversão compatível com o registro 019. O benchmark local de primeira página com 50 mil lançamentos superou seu limite nas duas revisões comparadas. A publicação Windows de produção exige build com o domínio de produção, definição da assinatura e aceite desse instalador. O binário de HML fixa o domínio de homologação.

### Atualização visual homologada

O candidato web na fila passa a ser a revisão `2e077d51c5b620a252d9ab7245b9cc3692146fa4`, publicada em HML no deploy `6b2298da5888bd7e14213370`, ZIP `7a4fb34f14f897eb0023f7733b5c3dc7870182e83f122c222dcf2a81ada5b0e9`. Os dois ícones foram conferidos em desktop e celular. O download HML preservou o instalador aprovado e seu SHA-256. [Evidência do deploy](evidencias/windows-installer-2026-12-16/icones-hml.json)

### Preparação para levar a entrada com Google e o Windows a produção

Em 16/12/2026, o deploy canônico de PRD era `6b215c3b1210808f0e5bda3b` no site Netlify próprio. Saúde e oferta responderam HTTP 200, com oito planos no Stripe live. O registro Supabase estava em PostgreSQL 17.6, com migrações 001–017 conferidas e 19 conexões observadas de um limite de 60. A leitura confirmou que as variáveis do cliente Google estavam configuradas somente em HML. Repetir essas verificações na abertura da janela de promoção.

1. Preparar a página pública e a política de privacidade do produto, confirmar propriedade de `ytech.app.br` e registrar um projeto Google OAuth exclusivo de PRD. Usar o callback `https://yfinnance.ytech.app.br/api/cadastro/google/retorno` e somente `openid`. [Pré-requisitos do Google OAuth em produção](https://developers.google.com/identity/protocols/oauth2/production-readiness/policy-compliance)
2. Gerar um resguardo autenticado do registro de produção. Preparar a versão de reversão do deploy atual com as migrações 018 e 019 conhecidas e testar a ponte antes de aplicar as duas no banco de produção. Promover o ZIP aprovado em HML após conferir segredos, esquema e capacidade. Exercitar cobranças de teste apenas no Stripe sandbox.
3. Fechar o aceite do candidato Windows de produção. A configuração de compilação fixa o domínio PRD e isola perfil, instalação e desinstalação de HML. A compilação local `f7f73ff` gerou o candidato `yFinnance-Setup-x64.exe` com SHA-256 `fe89f727d9d34ee816209a721b274fc1e28debfbacdc15a6ea96ee25b89d01b5`. Os dois executáveis foram inspecionados com as respectivas origens e perfis.
4. Definir a distribuição pública Windows dentro do orçamento aprovado. A assinatura com confiança pública para um produto proprietário distribuído fora da Microsoft Store ainda precisa de uma opção compatível com o limite de R$ 0. Ativar o link de PRD apenas junto ao instalador aprovado e seu checksum. [Opções de assinatura no Windows](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options)

### Promoção do site, Política de Privacidade, Google e instalador Windows

A publicação autorizada foi concluída em 16/12/2026. PRD serve o deploy `6b22a133cb6a556fb07c4fa3` e HML serve `6b22a0fc196e6a1853bbdff8`. A revisão `d77dd1a2c0302aa1313917135254434adae31ed6` chegou a PRD com o mesmo ZIP homologado, SHA-256 `ea6b064bf328b957f2cec18e0cccdfaf8674dd033ad2c4032d21950d7f992fdc`. Google usa o projeto exclusivo `yfinnance-prd-oauth`, com marca verificada e publicada. A política pública e o instalador aprovado estão disponíveis no domínio pago. O download direto de PRD foi liberado com aviso de ausência de assinatura digital após o teste de instalação. [Aceite da publicação e reversão](evidencias/prd-google-windows-2026-12-16/aceite.md)

Os webhooks de Telegram e Stripe sandbox usam o domínio pago de HML. A troca no Stripe preservou o endpoint `we_1Uk6Nl2MjwEX0arvh1pIfSoY`, a versão da API, a assinatura e os dez tipos de evento. O painel do Stripe confirmou a reentrega manual da fixture R3 às 14h51 de 15 de dezembro, direcionada somente a esse endpoint, com HTTP 200 e `recebido: true`. Antes do corte, o bot oficial e o webhook Stripe live apontavam para o alias Vercel de PRD. Os projetos e a reversão continuam separados.

- [Matriz funcional de referência](evidencias/lancamento-2026-12-07/matriz-funcional-r9.md)
- [Registro da integração Telegram](ETAPA-2-IA-TELEGRAM.md)
- [Identidade visual Azul meia-noite](superpowers/specs/2026-12-06-redesenho-v2-azul-meia-noite.md)
