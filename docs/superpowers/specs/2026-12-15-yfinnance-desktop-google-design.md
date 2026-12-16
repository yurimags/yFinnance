# yFinnance para Windows e login com Google

## Primeira versão

O assinante instala o yFinnance pelo Edge ou Chrome no Windows e passa a abri-lo pelo menu Iniciar em janela própria. O app usa a interface, as APIs e os dados da versão web. O recurso funciona com conexão à internet. Navegador e PWA oferecem entrada com e-mail e senha ou com uma conta Google já vinculada.

A distribuição pelo Edge ou Chrome foi escolhida pelo usuário. A PWA aproveita a hospedagem e a sessão existentes, com instalação e atualizações pelo navegador. Um instalador próprio exigiria empacotamento, distribuição e retorno do login pelo navegador do sistema. Essa opção fica fora da primeira versão.

## Instalação e navegação

- Vincular o manifesto ao documento principal. Usar identidade yFinnance e ícones PNG de 192 e 512 px derivados da marca ativa da revisão de implementação. Definir a abertura em janela própria e usar identificador, página inicial e escopo relativos à origem. Manter o manifesto e os ícones acessíveis tanto na Vercel quanto no servidor Node.
- Usar a instalação oferecida pelo Edge e pelo Chrome. Oferecer uma ação de instalação na interface quando o navegador disponibilizar o evento correspondente e ocultá-la na janela já instalada. A versão web continua acessível pela mesma URL.
- Manter a política de cache atual e deixar a primeira versão sem service worker. Dados financeiros, sessões e respostas de autenticação não entram em armazenamento offline. Preservar os fluxos de navegação, importação, exportação, Checkout e Portal.
- HML e PRD têm instalações distintas por origem. Em HML, a instalação abre `https://yfinnance-hml.ytech.app.br/`. Em PRD, abre `https://yfinnance.ytech.app.br/`.
- A abertura pelo menu Iniciar começa na raiz, sem `?conta=<tenant>`. Após autenticação bem-sucedida, lembrar localmente apenas o identificador de rota por origem e perfil do navegador. Na reabertura, usá-lo para tentar o refresh já restrito ao caminho do assinante. Dar prioridade aos retornos explícitos de cadastro, Checkout e Google. Limpar o identificador após logout ou confirmação de sessão inválida e jamais tratá-lo como autorização ou ampliar o escopo do cookie.

## Entrada com Google

- Na tela de entrada, oferecer **Entrar com Google** quando o ambiente estiver configurado. Usar redirecionamento de página inteira em navegador compatível com o Google. Usar a mesma integração na web e na PWA. Após a autenticação, abrir a conta na origem que iniciou o fluxo. Se o navegador concluir o fluxo em uma aba do mesmo perfil, a PWA instalada deve poder recuperar a sessão ao ser reaberta ou recarregada.
- Em **Perfil**, o assinante autenticado escolhe **Vincular conta Google**, confirma a senha atual e autoriza a conta no Google. A confirmação fica vinculada à sessão, ao usuário e ao assinante que iniciaram o fluxo. A conta Google passa a permitir entrada após a confirmação. O e-mail do Google pode ser diferente do e-mail do yFinnance, pois a vinculação exige prova de acesso às duas contas.
- Uma conta Google pode estar vinculada a uma única conta yFinnance por ambiente. Guardar o identificador OIDC estável `sub` como identidade do vínculo. Dar a opção de desvincular a conta Google no Perfil com confirmação da senha atual. Informar que desvincular impede novas entradas com Google e que as sessões já abertas seguem as regras atuais de encerramento e revogação. Preservar o login e a recuperação por e-mail e senha.
- Um usuário Google sem vínculo recebe orientação para entrar com e-mail e senha e vincular pelo Perfil ou seguir o cadastro vigente. O login Google não cria assinante, não altera o e-mail do cadastro e não contorna confirmação de e-mail, Checkout, autorização, suspensão ou bloqueios do produto. O painel administrativo mantém seu fluxo próprio.

## Sessão, dados e ambientes

- Usar OpenID Connect, código de autorização e PKCE S256. Validar `state`, `nonce`, assinatura, emissor, público, expiração e integridade do identificador Google no servidor. Limitar a autorização aos escopos de identidade necessários. Guardar o estado temporário com expiração e consumo atômico compartilhado entre instâncias. Usar cookie correlacionador próprio, de escopo restrito e compatível com o retorno HTTPS do Google.
- Consultar o vínculo no registro para resolver a conta central e abrir a sessão existente do assinante em seu próprio esquema. Revalidar os mesmos controles de acesso aplicáveis ao login por senha e manter revogação, auditoria e métricas da sessão atual. A migração deve permitir a implantação com o recurso desativado e a remoção dos vínculos na exclusão do assinante.
- Permitir o retorno externo do Google somente no GET dedicado, preservando as proteções das demais rotas. Redirecionar para destino relativo controlado pelo servidor. Emitir o refresh cookie do yFinnance com as proteções atuais, inclusive `SameSite=Strict`. O cliente obtém o access token pelo refresh existente. Usar um estado de interface genérico em caso de cancelamento ou falha e evitar códigos, tokens, e-mails e credenciais em URLs finais, logs e evidências.
- Usar clientes OAuth Web distintos e segredos exclusivos do servidor por ambiente. Registrar o retorno de HML em `https://yfinnance-hml.ytech.app.br/api/cadastro/google/retorno` e o de PRD em `https://yfinnance.ytech.app.br/api/cadastro/google/retorno`. Derivar a URI da origem canônica configurada. Manter a opção invisível quando o ambiente estiver desativado. Preparar consentimento e contas Google de teste para HML por acesso autorizado.

## Critérios de aceite

- Instalar por Edge e Chrome no Windows, abrir em janela própria e reabrir pelo SO. Verificar ícone, redimensionamento, navegação por teclado, logout, recarga e atualização. Testar instalação e manifesto na origem local e em HML.
- Em HML, com conta sintética, validar entrada por senha, vínculo e desvínculo, entrada Google no navegador e a partir da PWA, cancelamento e retorno ao domínio pago. Conferir que o app instalado retoma a sessão no mesmo perfil do navegador, inclusive quando o retorno for concluído em uma aba.
- Cobrir com testes de servidor o vínculo duplicado ou concorrente, identificação de outro assinante, usuário sem vínculo ou inativo, sessão de vinculação revogada, retorno inválido ou expirado, estado reutilizado, falha do provedor e recurso desativado. Verificar que login, renovação e logout existentes seguem válidos.
- Verificar com dados sintéticos o acesso aos dados da mesma conta, importação e exportação. Se o Checkout ou o Portal entrar na regressão, usar somente Stripe sandbox e validar o retorno canônico de HML.
- Registrar revisão, evidência de HML e pendências antes de enfileirar PRD. Antes da promoção, conferir versões, capacidade, esquema, migrações e equivalência de configuração. Promover o mesmo artefato aceito, com dados, bancos, credenciais e Stripe isolados por ambiente.

## Referências de implementação

- O checkout `codex/yfinnance-desktop-google` parte de `cc0ed6382c0f4982d8b62fe6569cef84f5ef7e7a`, revisão indicada pelo `main` remoto na inspeção. Conferir novamente a revisão de destino e a configuração de HML antes de publicar.
- Instalação e interface em `src/web/index.html`, `src/web/app.js`, `src/http/rotas.mjs` e `vercel.json`.
- Login canônico, sessão e roteamento em `src/http/cadastro.mjs`, `src/http/api.mjs`, `src/http/tenants.mjs`, `src/http/seguranca.mjs`, `src/dominio/auth.mjs`, `src/core/assinantes.mjs` e `api/proxy.mjs`.
- Configuração e persistência em `.env.example`, `src/core/modo.mjs` e `src/migrations-pg/registro/`.
- [Instalação de PWAs no Edge](https://learn.microsoft.com/en-us/microsoft-edge/progressive-web-apps-chromium/get-started), [requisitos de instalação de PWAs](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable) e [OpenID Connect do Google](https://developers.google.com/identity/openid-connect/openid-connect).
