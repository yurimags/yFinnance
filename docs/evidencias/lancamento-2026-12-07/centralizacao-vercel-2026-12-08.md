# Centralização da hospedagem na Vercel — 08/12/2026

A publicação usou a revisão funcional `cc0df427bf9ea40c9218c751a9705aad6fde0e30` nos dois projetos. O Vercel confirmou os dois domínios apontando para deploys `READY`, com Node.js 22.x, região `gru1` e a mesma revisão no metadado `yfSourceCommit`. Os dois projetos usam `src/web` como diretório de saída.

| Ambiente | Domínio | Deploy ativo | Dados e acesso |
| --- | --- | --- | --- |
| Homologação | [yfinnance-homologacao-20261207.vercel.app](https://yfinnance-homologacao-20261207.vercel.app) | `dpl_6BEk2PfshVEqmwhS4EKdkkXrR2gn` | Neon isolado, com rotas por cliente e checkout Stripe de teste |
| Produção | [yfinnance.vercel.app](https://yfinnance.vercel.app) | `dpl_J6iQby3VpGutCsRcDjWX342vRSx6` | Supabase de produção e acesso existente de um assinante, com cadastro público fechado |

O mesmo arquivo de origem rastreado pelo Git, com 182 arquivos da aplicação e da configuração Vercel, alimentou os dois builds. SHA-256 do arquivo `fonte.tar` igual a `878ff7b9d22a56d738ed2afc7457eb274e8aa1382d71bdf7b85eecdf909abd45`. Os builds foram preparados sem alterar o domínio e promovidos após os controles operacionais. O projeto de produção mantém o vínculo com Git e o de homologação foi publicado pela CLI. Nenhum push foi feito nesta etapa.

## Prova nos domínios publicados

| GET | Homologação | Produção |
| --- | --- | --- |
| `/` | 200 | 200 |
| `/app.js` | 200 | 200 |
| `/api/saude` | 200 e `ok: true` | 200 e `ok: true` |
| `/api/auth/estado` | 400 sem prefixo de cliente | 200 |
| `/api/estado` | 400 sem prefixo de cliente | 401 sem sessão |
| `/api/cadastro/oferta` | 200 no sandbox | 401 com cadastro público fechado |

- O HTML entregue pelos dois domínios tem SHA-256 `aa7db3a061b066697b3a3fa14c7c6b5a973604e9e61bf5b2eea4982003304d8f`.
- O JavaScript entregue pelos dois domínios tem SHA-256 `5302bd230fc416407b91f61cc89b0cd5ee750b6dd497640367de1f06fc395805`.
- A revisão publicada já havia aprovado **1.399/1.399** testes no PostgreSQL isolado. A prova hospedada desta etapa se limita aos estados e arquivos acima. [Suíte isolada, RLS por cliente, Telegram e IA simulados](telegram-clientes-ia-2026-12-08.md)
- O arquivo local `.vercel/centralizacao-vercel-1796705920205/smoke-vercel.json` conserva códigos, hashes, tempos e identificadores das requisições.

## Banco de produção e reversão

O resguardo local `8ece91d9-3478-4c48-b8a0-69f8563027c1` registrou 485 tabelas em uma captura consistente de produção, cifrada, com permissões locais privadas. Os artefatos permanecem sob o diretório privado `yFinnance/execucao-2026-12-07` do perfil local. SHA-256 dos artefatos:

| Artefato | SHA-256 |
| --- | --- |
| Frota | `f0773cca0ca24f1f9ddebce17a7f4e8105aa76747f71290a7568eb32b40dd78d` |
| Papéis | `3a0c450503691e21ba0e36e1095c3811d914e9c7e799af5879a58932e759127c` |
| Manifesto | `09b558e86feb06f494c431441eabef5f8a10946b72066a089833fe876c79aa2f` |

O registro avançou de 6 para 10. Dois schemas de clientes ativos avançaram de 7 para 9, e o schema legado servido pelo domínio de produção avançou de 6 para 9. Os demais schemas legados ou parciais permaneceram no estado encontrado. A consulta de pós-migração confirmou que todas as tabelas do registro têm RLS forçada e que o provisionador tem os privilégios exigidos pelo código para consultar, excluir do registro e executar a função autorizada de leitura cifrada.

O deploy de transição `dpl_FY1WfHUbsXyRMDjVZY5TyCDQ5MuQ` manteve o aplicativo anterior com um catálogo de migrations compatível e respondeu 200 em raiz, saúde e estado da autenticação durante a atualização. É o alvo de reversão do aplicativo com o schema atual. O deploy anterior `dpl_ADgHw6W1mtobLLrrzaQqhR9ifFg2` tinha um catálogo incompatível com as novas versões.

A CLI criou internamente uma credencial de automação da proteção Vercel para verificar o deploy antes da promoção. As chaves do aplicativo foram preservadas e os registros públicos desta etapa contêm apenas metadados e resultados sanitizados. O checkout `C:/financas` conservou o HEAD e a lista de alterações preexistentes, e a pesquisa de hospedagem preservou o SHA-256 anterior.

## Integrações e retirada da hospedagem antiga

- Os dois domínios servem o código das integrações. A homologação ainda precisa de bot e chats privados independentes. A configuração já existente do Telegram em produção foi preservada, e esta etapa não enviou mensagens reais nem confirmou o cadastro de um lançamento por chat real.
- A IA externa segue sem modelo configurado para o fluxo validado. As provas existentes cobrem OCR local e a simulação do provedor externo.
- Nenhuma cobrança ou contratação foi realizada. O projeto permanece no Hobby, para uso pessoal e não comercial. [Regras de uso da Vercel](https://vercel.com/docs/limits/fair-use-guidelines)
- O domínio antigo da Netlify ainda respondeu 200 na raiz e na saúde após a promoção dos dois domínios Vercel. O resultado da retirada posterior está em [Desativação reversível da Netlify](#desativação-reversível-da-netlify).

## Desativação reversível da Netlify

Em 08/12/2026, entre 11:26:59 e 11:28:04 (horário de Brasília), apliquei **Disable project** pela extensão do ChatGPT no Chrome autenticado. O painel identificou o projeto `yfinnance-homologacao-20261207` pelo ID `e8c6834e-5a66-4738-958b-e9a2ce9551c6` e exibiu **Your project is currently disabled** e o botão **Enable project** após a ação. [Configuração do projeto na Netlify](https://app.netlify.com/projects/yfinnance-homologacao-20261207/configuration/project#danger-zone)

### Netlify e Vercel após a mudança

As consultas públicas usaram GET por HTTPS, com `Cache-Control: no-cache` e sem seguir redirecionamentos. A rodada anterior à ação começou às 11:26:59, e a posterior às 11:28:04. As duas respostas 404 foram a página padrão **Not Found** da Netlify, com cabeçalho `Server: Netlify`.

| Ambiente | Rota | Antes | Depois | ID da requisição após a ação |
| --- | --- | --- | --- | --- |
| Netlify | [`/`](https://yfinnance-homologacao-20261207.netlify.app/) | 200 | 404 | `01M9B0VXVA8F1KDZ4QWZSXPRFZ` |
| Netlify | [`/api/saude`](https://yfinnance-homologacao-20261207.netlify.app/api/saude) | 200 (`ok: true`) | 404 | `01M9B0VXV58XWN7JBK97VWJ354` |
| Vercel homologação | [`/`](https://yfinnance-homologacao-20261207.vercel.app/) | 200 | 200 | `gru1::qfpfh-1796740085609-90eda5a94187` |
| Vercel homologação | [`/app.js`](https://yfinnance-homologacao-20261207.vercel.app/app.js) | 200 | 200 | `gru1::jdlkf-1796740085615-ee6796673985` |
| Vercel homologação | [`/api/saude`](https://yfinnance-homologacao-20261207.vercel.app/api/saude) | 200 (`ok: true`) | 200 (`ok: true`) | `gru1::gru1::7g855-1796740085626-354c0c785045` |
| Vercel produção | [`/`](https://yfinnance.vercel.app/) | 200 | 200 | `gru1::csqjx-1796740085612-a106cb35c409` |
| Vercel produção | [`/app.js`](https://yfinnance.vercel.app/app.js) | 200 | 200 | `gru1::hggs9-1796740085617-cfe926d88f3e` |
| Vercel produção | [`/api/saude`](https://yfinnance.vercel.app/api/saude) | 200 (`ok: true`) | 200 (`ok: true`) | `gru1::gru1::hl526-1796740085618-c4f88ecb400a` |

A consulta à Vercel por nome de domínio confirmou os deploys `dpl_6BEk2PfshVEqmwhS4EKdkkXrR2gn` (homologação) e `dpl_J6iQby3VpGutCsRcDjWX342vRSx6` (produção), ambos `READY`. São os mesmos deploys de `cc0df42` registrados nesta página. O HTML e o JavaScript de ambos os domínios mantiveram os SHA-256 listados em [Prova nos domínios publicados](#prova-nos-domínios-publicados).

### Reversão na Netlify

1. Como proprietário do projeto, abra **Project configuration → Configuration → Danger zone** e selecione **Enable project**. [Painel do projeto](https://app.netlify.com/projects/yfinnance-homologacao-20261207/configuration/project#danger-zone) · [Documentação da Netlify](https://docs.netlify.com/manage/projects/disable-project/)
2. Confirme que o painel volta a oferecer **Disable project**. Repita os GETs públicos na raiz e em `/api/saude` da Netlify e confirme 200 nas duas rotas, com `ok: true` na saúde. Confira também a raiz e a saúde dos dois domínios Vercel.

A reversão ficou documentada. A execução se limitou à desativação na Netlify, às consultas de verificação e a este registro local na worktree de lançamento em `6b7476c`. Nenhum deploy, exclusão de projeto, alteração de credenciais, mudança de plano ou contratação foi realizada. O HEAD e o estado do Git em `C:/financas` foram preservados.
