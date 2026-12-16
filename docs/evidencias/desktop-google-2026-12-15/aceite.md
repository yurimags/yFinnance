# Aceite do yFinnance Desktop e da entrada com Google

| Referência | Valor |
| --- | --- |
| Especificação aprovada | `f3e30fc` |
| Branch | `codex/yfinnance-desktop-google` |
| Implementação da PWA e do OIDC | `5be6e4306c41ccf76914cb2d379e50bd89a6da76` |
| Revisão do contrato de configuração nos testes | `ac8957c` |
| Revisão de configuração do MIME na Netlify | `007128d6bf018277706e87f3c0250151aed37a5d` |
| Revisão de abertura progressiva do Resumo | `56fd72d451140e5916fa48d16ad1bfe68d31903d` |
| Revisão final em homologação | `417a9ba43e17d874ed8d1be88985d1818f885a98` |
| Deploy publicado com Google em homologação | `6b2214ae8cf5a775b8792a58` |
| Origem de homologação | `https://yfinnance-hml.ytech.app.br` |
| Origem de produção | `https://yfinnance.ytech.app.br` |
| Custo adicional | R$ 0 |

[Especificação](../../superpowers/specs/2026-12-15-yfinnance-desktop-google-design.md) · [Plano de implementação](../../superpowers/plans/2026-12-15-yfinnance-desktop-google.md)

## Verificação local

- Edge `159.0.4402.55` e Chrome `159.0.8154.59` no Windows, com perfis temporários e em segundo plano. Ambos reportaram zero erros de instalabilidade. O manifesto e os ícones foram servidos com os tipos corretos. A janela de 540 px permaneceu sem rolagem horizontal.
- Em uma rodada com conta sintética, a tela de entrada abriu em 1,51 s. Da confirmação da senha ao painel, passaram 0,95 s. A retomada na raiz abriu o painel em 2,15 s com o processo aquecido e em 3,35 s após fechar e iniciar um novo processo do Edge no mesmo perfil. A primeira chamada foi a renovação no caminho do assinante e não houve consulta à oferta de cadastro.
- No Chrome, após encerrar o navegador e abrir um novo processo no mesmo perfil, foram 0,48 s entre a navegação para a raiz e o painel. A medida começa depois da inicialização do novo processo. A primeira chamada também foi a renovação, sem consulta à oferta.
- A implementação inicial adicionou aproximadamente 3,47 kB gzip aos sete arquivos modificados da entrada. Os ajustes do Resumo acrescentaram mais 316 bytes gzip entre `app.js` e `resumo.js`. Os dois ícones somam 24.617 bytes e o navegador os solicita para a instalação. A PWA usa as APIs existentes e mantém o cache dos dados financeiros desativado.
- A migração do registro 017 para 018 passou no PostgreSQL 17.6 descartável com TLS, com dump verificado antes da alteração, reaplicação idempotente e RLS forçada nas duas novas tabelas. A migração inicial e os dois modos do servidor hospedado também subiram em um segundo banco com TLS.
- Os 22 testes direcionados de OAuth simulado, roteamento de autenticação e configuração do servidor passaram na revisão acima. O ensaio cobriu senha, autorização por conta, PKCE, estado expirado, remoção do assinante e desvínculo durante um retorno. As regressões locais de cadastro, sessão e cobrança passaram em uma rodada direcionada de 75 testes, incluindo os testes OAuth. A verificação de interface de sessão e casca passou em 36 testes.
- A suíte ampla iniciada durante a integração foi interrompida pela reinicialização da máquina. Os testes direcionados acima foram repetidos com o banco no esquema final. `npm audit --omit=dev` encontrou zero vulnerabilidades conhecidas.
- O ensaio isolado de 50 mil lançamentos passou tanto no candidato quanto na base publicada. A primeira página de 400 linhas levou 1.189 ms no candidato e 1.242 ms na base, com teto de 1.600 ms. Uma rodada anterior do candidato mediu 1.613 ms. O caminho de leitura, o teste e as migrações de assinante são idênticos entre as revisões.
- O Edge headless abriu saudação, saldo e atalhos enquanto quatro respostas de relatório e a única consulta compartilhada de assistente estavam retidas por uma fixture local. A saudação usou o usuário da sessão e dispensou a consulta a `/api/auth/eu`. Quando as respostas foram liberadas, os valores e o atalho para o Telegram apareceram e o aviso de carregamento foi removido. Os 65 testes direcionados de Resumo, período, casca e renovação passaram.

## Comparação de HML

| Artefato | Revisão associada | SHA-256 do ZIP de função |
| --- | --- | --- |
| Base em HML antes da implantação | `a970e7af824a066a35af527429e2a54ad34d3db9` | `18aa37b6235b4a4ea5ab2dd147de434e292d2c71397a6b1954456c5b163a2100` |
| Ponte de reversão em HML | `a970e7a` com compatibilidade com o registro 018 | `dfccd12fbd1c2c9fb209f2ff8f63ed32e0ec2de67c0e429dc472a97186723289` |
| Candidato Desktop e Google | `5be6e4306c41ccf76914cb2d379e50bd89a6da76` | `d4e7c9de5340a0a591381b34d9a89c3002dc0c9594e1caad6319d12cb7fe60c2` |
| Candidato com abertura progressiva do Resumo | `56fd72d451140e5916fa48d16ad1bfe68d31903d` | `7ce2eb208567d35bc3c240f43bbb0b9f9d2aa7f378de728f2ad48293a7cf78cf` |
| Candidato final | `417a9ba43e17d874ed8d1be88985d1818f885a98` | `c480f7c6615b72df13acb5110fcde6594df8e1559251e96797eb478f319f9b35` |

O deploy anterior `6b215b2d5fefe0b3d6f90aa8` respondeu no domínio de HML com saúde HTTP 200, oito opções em reais no catálogo sandbox e os bytes esperados de `app.js` e `telas.js`. O registro estava na versão 017. O Neon HML reportou PostgreSQL 18.7, 25 conexões de 112 disponíveis e 127 tabelas verificadas com RLS forçada. O resguardo assinado `ad6d3277-d52e-4952-9866-653f2bd400b7` tinha SHA-256 `e9ab54519a876b1066195d84652a274932125ee5711ac0050b16923fb40e01b9`. A restauração offline foi verificada antes da alteração.

A ponte preserva os 66 arquivos públicos da base. O candidato tem 69, com o manifesto e os dois ícones. Os pacotes preservam os binários Linux da função Netlify Node 22, conferidos byte a byte. A alteração de dependências acrescenta apenas `jose@6.3.1`, verificado pelo SHA-512 do lockfile. Os dois ZIPs incluem o mesmo SQL de migração com SHA-256 `4a20a7bfc7625862c86c650313df7890807317e5aa67cc065884aaa13ebb8bf0`.

Os recibos e ZIPs estão em `%LOCALAPPDATA%/yFinnance/netlify-candidatos`. O ZIP fica em `fonte/.vercel/netlify-prova-linux/dist/yfinnance.zip` dentro do diretório `google-hml-entrada-417a9ba43e17-96ea98be74cf454ea9999028c4867c8d` para o candidato final e do diretório `google-hml-overlay-bridge-5be6e4306c41-05fe88e60d7f447689d08b5f8e54c52c` para a ponte. O ZIP final tem 46.872.499 bytes. A comparação das 903 entradas com o candidato anterior apontou alteração apenas em `src/web/app.js` e `src/web/resumo.js`.

## Implantação e aceite parcial em HML

A ponte ficou disponível no domínio canônico pelo deploy `6b21f99f2a81356fce1ceead`. A saúde e a oferta responderam HTTP 200 enquanto o registro ainda estava em 017. Os hashes do HTML, de `app.js` e de `telas.js` coincidiram com os da base. O catálogo continuou em sandbox.

A migração 018 foi aplicada em transação só no Neon de HML. O checksum do histórico coincidiu com o do SQL empacotado e as duas tabelas novas ficaram com RLS forçada. A saúde e a oferta sandbox voltaram a responder HTTP 200 sob a ponte com o registro em 018. A ponte é a referência de reversão após a migração.

O deploy HML `6b21f9df911a207b9b2369f5` publicou o ZIP do candidato. As doze sondas iniciais conferiram o redirecionamento de HTTP para HTTPS, a saúde, as oito ofertas sandbox e os hashes do HTML, CSS, JavaScript, manifesto e ícones. O QA detectou depois que a Netlify servia o manifesto como `application/octet-stream`.

O deploy HML `6b21fafffd6730c757ee1246` publicou a correção da revisão `007128d`, com o mesmo ZIP de função e os mesmos ativos. O manifesto respondeu com `application/manifest+json`, CSP e `nosniff`. Seu corpo manteve o SHA-256 `d7dde1c15d5bf349af3867f2498476e33541e3cd7fb8aa5590ed8464cc04c735`. As regras de cabeçalho publicadas em `/_headers` têm SHA-256 `d25c40d4a5da5cce75d1ff84bad83bfa8533fefcf523b17d1309396acd2a7f75`. A saúde e a oferta sandbox continuaram em HTTP 200.

O Stripe sandbox confirmou o Checkout após confirmação de e-mail sintética, com URLs de sucesso e cancelamento no domínio canônico de HML. A sessão foi expirada e o Customer e a fixture foram removidos. Nenhum pagamento ou assinatura foi criado. A última rodada foi no deploy `6b21fcc8ea031c8812f0dfc1`, com o mesmo código de cobrança do candidato final. O recibo versionado tem SHA-256 `680fa8db55364357d3cf1069211b090b0bcb5532acb86cacc6318010f02217c3`. [Recibo do Checkout em sandbox](stripe-hml.json)

O teste independente anterior ao carregamento progressivo confirmou login, retomada entre processos, cookie restrito ao caminho do assinante, logout e tela sem rolagem horizontal a 375 px no Edge e no Chrome. Autorização de dois titulares sintéticos, importação CSV, exportação e Portal sem Customer passaram. Quatro titulares temporários foram removidos. Na reabertura, o Resumo inteiro esperava até 36,25 s no Edge e 27,31 s no Chrome. As últimas respostas eram as duas consultas de relatório por categoria. [Verificação funcional e medição de referência](funcional-hml.json)

O deploy `6b21fcc8ea031c8812f0dfc1` publicou a abertura progressiva do Resumo. No domínio canônico, `resumo.js` teve o SHA-256 esperado `cb83e60742b20ac7cab70cde01f71976c33b37dc4933209c3b7134e2fc4ff16c`. O manifesto preservou o MIME e a CSP. Na reabertura, saldo e atalhos ficaram disponíveis em 18,16 s no Edge e 18,35 s no Chrome. Os relatórios terminaram em 24,72 s e 25,10 s, respectivamente. O traço identificou duas consultas de capacidade do assistente e uma consulta de identidade antes da saudação.

O deploy `6b21feb7e5f08447d162c794` publica o candidato final. Ele reutiliza a identidade da sessão e compartilha a consulta do assistente entre a lateral e o Resumo. O ícone do Telegram aparece depois da confirmação de disponibilidade. O manifesto continua com `application/manifest+json`, CSP e `nosniff`. Saúde e oferta sandbox passaram no domínio de HML. O deploy `6b21fcc8ea031c8812f0dfc1` é a reversão imediata no mesmo registro 018. [Sondas públicas do deploy final](publico-hml.json)

O QA final confirmou login por senha, critérios de instalação, logout e ausência de rolagem horizontal a 375 px no Edge e no Chrome headless. Na entrada por senha e na retomada, a saudação usou a sessão e houve uma chamada a `/api/assistente` e zero chamadas a `/api/auth/eu`. A primeira chamada da retomada foi o refresh. O cookie permaneceu restrito ao caminho do assinante. O titular sintético foi removido. [Evidência de navegadores](navegadores-hml.json)

| Navegador | Login até saldo e atalhos | Reabertura até saldo e atalhos | Reabertura até relatórios |
| --- | ---: | ---: | ---: |
| Edge | 6,91 s | 8,76 s | 16,22 s |
| Chrome | 6,98 s | 7,74 s | 14,99 s |

As medições são amostras de HML. A retomada inclui iniciar um processo novo com o mesmo perfil e chegar ao marco indicado. O gráfico e os relatórios continuam a carregar depois que os atalhos e o saldo ficam disponíveis.

## Google em HML

O projeto dedicado `yfinnance-hml-oauth` usa um cliente Web em modo de testes, com uma conta de teste autorizada e o único URI de redirecionamento `https://yfinnance-hml.ytech.app.br/api/cadastro/google/retorno`. O fluxo solicita apenas `openid`. O console confirmou que o projeto está sem conta de faturamento. As variáveis do cliente foram cadastradas como secretas no contexto publicado do site Netlify de HML. O plano Free Legacy fornece esses segredos aos escopos `builds`, `functions` e `runtime` desse contexto. O site não tem repositório vinculado.

O deploy `6b2214ae8cf5a775b8792a58` reutiliza o ZIP e os cabeçalhos do deploy `6b21feb7e5f08447d162c794`. Saúde, manifesto, Google habilitado e oferta de oito planos no Stripe sandbox passaram. O retorno sem estado teve resposta controlada HTTP 303. Em um fluxo iniciado no Chrome, a autenticação da conta Google de teste retornou ao domínio de HML e exibiu a orientação para vincular a identidade antes de entrar. A verificação do banco confirmou ausência de vínculo com o titular sintético nesse caso. [Recibo da ativação de OAuth](google-hml.json)

Uma consulta ao domínio de produção após a publicação em HML retornou HTTP 200 e confirmou o hash de `app.js` da base anterior.

### Aceite em janelas instaladas em 16/12/2026

| Cenário | Resultado observado em HML |
| --- | --- |
| Identidade Google sem vínculo | Retorno ao domínio pago, orientação sobre vínculo e ausência de conta criada. |
| Vínculo no Perfil | O titular sintético confirmou sua senha e selecionou a conta Google de teste. A página indicou vínculo ativo e a consulta independente ao Neon confirmou o registro. |
| Entrada com Google no Chrome | Depois do logout, o fluxo retornou ao titular correto, com saudação e saldo sintético de R$ 67,42. |
| Instalação e abertura pelo registro do Menu Iniciar no Chrome 159.0.8154.59 | O diálogo de instalação indicou a adição ao Menu Iniciar. Após fechar a janela, a ativação do AppID registrado no Windows abriu uma nova janela do app e retomou a conta. O Google também funcionou iniciado nessa janela instalada. |
| Instalação e abertura pelo registro do Menu Iniciar no Edge 159.0.4402.55 | O diálogo nativo confirmou a instalação. Após fechar a janela, a ativação do AppID registrado no Windows abriu o app no domínio de HML. A autenticação Google ocorreu dentro da janela instalada e, após nova reabertura pelo mesmo atalho, a sessão, a saudação e o saldo estavam disponíveis. |
| Remoção do vínculo | A UI e o Neon confirmaram a remoção. A tentativa seguinte com Google foi bloqueada no domínio de HML. O login por senha voltou a abrir o saldo da conta correta, e o logout foi confirmado. |
| Limpeza e custo | Os dois titulares temporários, seus schemas, vínculos e estados OAuth foram removidos. A conferência independente encontrou zero titulares e schemas com os prefixos reservados. O projeto OAuth está sem conta de faturamento e a ativação usou a Netlify Free Legacy. Custo adicional de R$ 0. |

O Windows passou a listar dois atalhos chamados yFinnance, um de cada navegador. As janelas foram redimensionadas durante a sessão e preservaram o saldo. A homologação usou somente dados financeiros sintéticos e Stripe sandbox.

## Fila de produção

**Aceito em HML e enfileirado em 16/12/2026.** A revisão é `417a9ba43e17d874ed8d1be88985d1818f885a98`, com deploy de aceite `6b2214ae8cf5a775b8792a58` e ZIP SHA-256 `c480f7c6615b72df13acb5110fcde6594df8e1559251e96797eb478f319f9b35`. O aceite abrange a PWA instalada nos dois navegadores e a entrada Google no Chrome, no Edge e nas respectivas janelas instaladas.

A publicação aguarda o pedido de promoção. A preparação do ZIP aprovado para produção inclui a conferência da capacidade e das versões de execução, do registro 018 e plano de reversão, das variáveis equivalentes e do cliente OAuth Web exclusivo de produção, com o retorno `https://yfinnance.ytech.app.br/api/cadastro/google/retorno` e publicação do consentimento apropriada. O Stripe de HML usa sandbox e o de produção usa live.
