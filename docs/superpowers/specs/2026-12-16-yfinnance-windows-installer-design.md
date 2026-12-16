# Instalador próprio do yFinnance para Windows

O aplicativo Windows tem executável próprio, janela com a identidade do yFinnance, atalho no Menu Iniciar e entrada em Aplicativos instalados. O instalador `.exe` é por usuário. A primeira build é x64 e se destina à homologação.

## Janela e distribuição

- A janela usa WebView2 Evergreen para carregar a interface hospedada. Login por senha, dados, recursos e regras de acesso continuam na aplicação yFinnance. O programa precisa de conexão.
- Cada build fixa a origem HTTPS do ambiente e tem perfil de dados isolado. O protótipo usa `yfinnance-hml.ytech.app.br`. A instalação pelo site de produção usa somente artefato aprovado para a origem de produção.
- Cadastro comercial, confirmação da conta e gerência do vínculo Google abrem no navegador do sistema. O Checkout e o Portal Stripe permanecem nos domínios oficiais. O cadastro começa no navegador para que o pagamento e o retorno ocorram no mesmo perfil.
- O instalador é gerado com ferramentas gratuitas. A publicação pela Web depende da validação de integridade e da política de assinatura do instalador. O Windows pode bloquear um executável baixado de fornecedor sem assinatura confiável. [Assinatura e distribuição no Windows](https://learn.microsoft.com/windows/apps/package-and-deploy/code-signing-options)

## Autenticação Google

O aplicativo abre o navegador do sistema para a autorização. O cliente Google de cada ambiente mantém o callback HTTPS canônico. O segundo retorno, do yFinnance para o aplicativo, usa o loopback `127.0.0.1` com porta efêmera e caminho aleatório. A autorização Google nunca acontece dentro do WebView2. [Política do Google](https://developers.google.com/identity/protocols/oauth2/policies) · [OAuth para aplicativos nativos](https://www.rfc-editor.org/rfc/rfc8252.html)

1. Ao iniciar a entrada em HML, o executável calcula o desafio PKCE S256, guarda o verificador em memória e cria o listener apenas no loopback. O navegador abre a rota canônica de início.
2. O servidor associa a tentativa ao estado Google. O retorno Google usa o mesmo callback e valida a identidade e o vínculo. Para uma tentativa Windows válida, o servidor emite um código opaco de uso único, ligado ao desafio e com expiração curta. O destino local é montado pelo servidor com host literal, porta numérica e caminho validado.
3. A janela canônica entrega o código e seu verificador à API de resgate. A API consome o código atomicamente, revalida o vínculo e o acesso e emite o refresh restrito ao caminho do assinante. A janela abre o mesmo painel da web. A tentativa é encerrada no cancelamento, no timeout e no fechamento do aplicativo.

## Aceite

- Compilar e verificar o instalador x64, instalação por usuário, desinstalação, ícone e abertura pelo Menu Iniciar. Confirmar janela própria, senha, logout, reabertura e isolamento de perfil.
- Exercitar a ligação entre navegador externo e janela com credenciais de teste. Cobrir código inválido, expirado ou usado, verificador incorreto, concorrência, vínculo removido, usuário suspenso, cancelamento e troca de ambiente. Confirmar as regressões web e PWA com o recurso ativo.
- Homologar com dados sintéticos e Stripe sandbox antes de incluir o download no site. Anexar o hash e as provas ao aceite e conferir a política de assinatura. O pacote aprovado para produção usa origem e credenciais de produção e só é divulgado após a promoção solicitada.
