# Auditoria defensiva de produção — yFinnance — 16/12/2026

O site público e a instalação Windows responderam durante as verificações. O instalador publicado confere com o candidato aprovado e com o pacote usado na instalação local. A distribuição Windows ainda depende de melhorar a comprovação de origem do pacote. A revisão também identificou pontos de privacidade na desinstalação, nos logs e na recuperação de dados.

## Revisão e artefatos

| Item | Identificação verificada |
| --- | --- |
| Código auditado | 6f043419c63dfbaf90a3ac8402893bc5e314c3b1 |
| Revisão publicada | 496c5d27268fe34ab8791c1924992b2278cc067f |
| Netlify PRD | 6b22a59c87b1e2ff0d965923 · yfinnance.ytech.app.br |
| Netlify HML | 6b22a54ec9bd2fa575b7b0e3 · yfinnance-hml.ytech.app.br |
| SHA-256 da função publicada nos dois ambientes | bab191e4b02661147eb0f83f04f00ea1e95e1f16f1207cc92a38eaddc8b48129 |
| SHA-256 do instalador PRD, 268.418 bytes | fe89f727d9d34ee816209a721b274fc1e28debfbacdc15a6ea96ee25b89d01b5 |
| SHA-256 do instalador HML | fff21c8e1718d08daaf1625b8f0fd0e07227840ad89ba868645f18f616383cfd |
| SHA-256 do aplicativo instalado em PRD | 9e466746f7154f7104eac5471ba3ad8c06d14782ea43ce0c1e69e1c5a993f144 |

A consulta de metadados da Netlify confirmou ambos os deploys ativos nos domínios esperados, no plano gratuito. O commit local posterior acrescenta cobertura de teste ao comportamento da tecla Esc. O [aceite da versão anterior](aceite.md) registra a instalação e o login real com Google, o retorno ao painel ao reabrir e a remoção do cadastro sintético usado em PRD.

## Site e APIs públicas

O especialista de QA comparou PRD e HML por HTTPS. Os dois domínios redirecionaram de HTTP para HTTPS, negociaram TLS 1.3 e apresentaram certificados aceitos pelo cliente. Foram verificados a política de privacidade, o manifesto, os arquivos da entrada, a saúde HTTP e o catálogo Stripe com oito ofertas em cada ambiente. O catálogo informou live em PRD e sandbox em HML. Os downloads retornaram somente no domínio do ambiente correspondente e os instaladores cruzados devolveram 404. A diferença de bytes da página de entrada em relação ao artefato ficou restrita à normalização do caminho público da política de privacidade pela hospedagem.

Amostras da entrada e da política apresentaram CSP, HSTS, proibição de enquadramento, nosniff e no-referrer. As respostas de API amostradas aplicaram no-store. O acesso anônimo ao endpoint administrativo devolveu 401. A chamada à rota de contas sem identificação de tenant devolveu 400.

Em quatro execuções Playwright com 1.366 e 390 pixels de largura, a entrada em ambos os domínios exibiu senha, botão com ícone do Google, política de privacidade e um link para o instalador. O conteúdo coube na largura testada, sem exceção JavaScript observada. As execuções usaram um navegador de teste e não iniciaram nova sessão Google em produção.

## Proteção de dados e sessão

A consulta de produção executada em transação somente de leitura com TLS confirmado comparou o histórico de migrações com o checkout e confirmou a versão 019. As 103 tabelas amostradas nos esquemas de registro e dos assinantes tinham RLS ativa e obrigatória e ao menos uma política. A contagem inclui quatro tabelas de migrações e as três tabelas de OAuth. Os papéis de aplicação e provisionamento não eram superusuários, não podiam contornar RLS, criar banco ou papel, e não pertenciam a papel com privilégios de superusuário ou de contorno de RLS. A inspeção usou metadados de catálogo.

A revisão do código encontrou estado e nonce OAuth, validação de emissor e audiência do Google, PKCE, vínculo de conta com senha atual e resgate Windows de uso único. O aplicativo Windows recebe o retorno por interface local e troca o código com o servidor do próprio ambiente. A revisão conferiu ainda cookies, rotação e revogação de sessão, escopo por assinante, assinaturas dos webhooks e uso de TLS no banco. A análise de dependências de produção do lockfile retornou zero avisos conhecidos na data da consulta.

Passaram 96 testes locais. A primeira rodada teve 64 casos de configuração Netlify, renovação de sessão, entrada Windows e modo local. A segunda teve 32 casos com PostgreSQL descartável, identidades sintéticas e OAuth simulado, incluindo isolamento de leitura e escrita com o papel de aplicação, rejeição de autenticação cruzada, expiração, cifra, restauração, origem e cookies. O isolamento funcional entre contas foi exercitado nesse banco de teste. A conferência do banco de produção ficou restrita ao catálogo.

## Instalação Windows

O especialista Windows comparou o instalador público com a cópia preparada e os sete arquivos do pacote com os instalados. A instalação contém o executável yFinnance, três DLLs do WebView2, o ícone e dois arquivos de licença e avisos. O NSIS também grava o desinstalador, o atalho no Menu Iniciar e a entrada de remoção no registro do usuário. O atalho nativo aponta para o executável instalado. O processo PRD estava respondendo com janela própria e subprocesso WebView2 associado.

O manifesto do instalador solicita execução no nível do usuário. As verificações da máquina não encontraram serviço, tarefa agendada ou entrada de inicialização automática do yFinnance. Os perfis locais, os atalhos e os registros de remoção de HML e PRD são distintos. As três DLLs e o WebView2 Runtime da máquina apresentaram assinatura Microsoft válida. O executável yFinnance, o instalador e o desinstalador gerado estavam sem assinatura digital.

O Defender indicou proteção em tempo real ativa e assinaturas do dia. A consulta de eventos de detecção dos últimos sete dias não retornou resultados. O exame do instalador foi estático e complementado pela observação da instalação existente. Nenhuma nova varredura direcionada do arquivo nem extração independente do contêiner NSIS foi executada.

## Pendências para a fila de produção

| Prioridade e responsável | Próxima entrega e critério de aceite |
| --- | --- |
| Alta para distribuição Windows · Deploy e segurança | Vincular o instalador à revisão e a um registro de proveniência verificável fora da origem de download. O checksum atual vem do próprio site. Registrar separadamente a falta de Authenticode e exigir assinatura confiável antes de ampliar a distribuição do instalador como pacote com editor verificado. A auditoria manteve R$ 0 e distribuição fora da Microsoft Store. |
| Média · Windows e QA | Oferecer uma opção explícita para remover dados locais ao desinstalar. Hoje o perfil WebView2 permanece e uma reinstalação no mesmo usuário Windows pode recuperar a sessão vigente. Em HML, verificar a volta à tela de login após escolher a limpeza e a integridade do perfil do outro ambiente. |
| Média · Back-end e segurança | Remover mensagens brutas e pilhas de exceções dos logs hospedados nas fronteiras HTTP e do banco. Reter categoria, SQLSTATE quando aplicável e ID de correlação. Usar dados sintéticos para confirmar que informações sensíveis de exceções internas e de parceiros não entram nos logs. A revisão identificou o risco no código. O conteúdo dos logs de clientes ficou fora do exame. |
| Média · Windows e front-end | Bloquear no WebView2 e na política web as permissões sem uso, como câmera, microfone e localização. Verificar também as restrições a subframes e validar login, exportação e demais funções apoiadas pelo aplicativo com o pacote HML. |
| Média · Operação e privacidade | Inventariar cópias históricas, logs e retenção do provedor. Medir perda máxima de dados e tempo de restauração em ensaio isolado. Verificar como evitar a reintrodução de dados de contas já excluídas após restaurar um backup. |
| Baixa · Back-end e segurança | Revisar a cota de início anônimo do Google. A cota global por modalidade limita a geração de estados, mas pode concentrar o limite num único cliente. Validar em HML um limite por origem que preserve a disponibilidade sem reter endereço IP bruto. |

Referências de implementação e operação. [Instalador NSIS](../../../desktop/windows/installer.nsi) · [Host WebView2](../../../desktop/windows/App.cs) · [Fronteira HTTP hospedada](../../../api/proxy.mjs) · [Recuperação](../../OPERACAO-RECUPERACAO.md) · [Privacidade e documentos](../../PRIVACIDADE-E-DOCUMENTOS.md).

Referências Microsoft. [SmartScreen e assinatura](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation) · [Dados de perfil do WebView2](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/user-data-folder) · [Segurança do WebView2](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/security).

A auditoria não alterou deploys, configuração, registros de clientes ou cobrança. Nenhum pagamento foi feito no Stripe live. As remediações de produto seguem para HML antes de eventual promoção. Custo adicional de R$ 0.
