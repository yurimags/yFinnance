# Remediação da auditoria de segurança

## Site e API publicados

As correções substituem detalhes de exceções internas por categoria e ID de correlação nos logs de HTTP e do banco. Quando se aplica, o SQLSTATE validado ajuda a investigar a falha. O site bloqueia câmera, microfone, localização e subframes. A escrita na área de transferência por ação do usuário continua disponível na própria origem.

| Item | Identificação |
| --- | --- |
| Revisão publicada | 90455a63c557cd7d6dd177e7bd21af7abd717423 |
| Função promovida, SHA-256 | 25616e8ed6b9a22bd1d6c2ab8f702bcb968605a8e1ebdc3b37b862e1b8a9dbfa |
| HML | 6b22afe3dd8a07becefde4f8 |
| PRD | 6b22b0945eebf874bb5c7e3c |
| Reversão HML antes da migração 020 | 6b22a54ec9bd2fa575b7b0e3 |
| Reversão PRD antes da migração 020 | 6b22a59c87b1e2ff0d965923 |
| Esquema compatível | Registro 019 |

Passaram 52 regressões locais integradas e 40 verificações de log, resposta de erro, adaptador e configuração com PostgreSQL local e TLS. Em HML, 22 verificações confirmaram, entre outros pontos, autenticação por senha, leitura dos dados de cada conta sintética, recusa de acesso entre elas, renovação da sessão, logout e revogação. As duas contas foram removidas. O QA independente validou desktop e celular em HML e PRD, conferiu o início OAuth com PKCE e retorno exclusivo em HML e confirmou as permissões efetivas do navegador nos dois ambientes.

A promoção usou o mesmo ZIP aprovado em HML. Em produção, a verificação pública confirmou saúde 200, catálogo live com oito ofertas, OAuth habilitado, página de privacidade e download do instalador existente. Os testes financeiros desta etapa se limitaram à consulta de catálogo no sandbox e à validação do modo esperado do catálogo público em PRD. Nenhum checkout ou cobrança foi criado.

## Cota de início do Google

Foram aprovados 55 testes locais com PostgreSQL e TLS, incluindo concorrência, cota por rede, isolamento entre redes, OAuth web e Windows e migração 019 para 020. A cota usa a origem fornecida pela Netlify, separa web e Windows e registra somente um pseudônimo rotativo por ambiente no PostgreSQL. O endereço IP bruto fica fora do armazenamento e dos logs da aplicação.

| Item | Identificação |
| --- | --- |
| Revisão da cota | b417e6e16ce10a130c20c9c421ceef45fda24939 |
| ZIP comum HML e PRD, SHA-256 | 11282035c4f6af68afb210adacc7e6abd828e3769b6313fa160338cfef52ef66 |
| HML em que a cota passou | 6b22b257612595edfea7e82d |
| PRD da cota | 6b22b35d9054c8cf7bf475a9 |
| Reversão HML compatível com 020 | 6b22b1d9b93ccb5197b5f8f2 |
| Reversão PRD compatível com 020 | 6b22b31c29b84b144038d21c |
| Migração 020, SHA-256 | 3e7ec36bf8f2a50f61c9d1a2215f8353897a8aef859aba56e138800829f30a85 |

Cada ambiente recebeu a migração 020 após a verificação de um resguardo autenticado da versão 019 e da versão de transição compatível com os dois esquemas. O QA de HML confirmou o início web 200 e o início Windows 303, PKCE e o callback exclusivo do domínio. Os testes observaram o início do fluxo. A autenticação de uma conta Google e o limite de cota em tráfego hospedado ficaram fora desse ensaio. O registro 020 foi conferido em ambos os bancos. O smoke de produção verificou saúde, política, catálogo e instalador publicado.

## Windows

A revisão 676ac69 acrescenta a escolha explícita de apagar o perfil local durante a desinstalação e restringe subframes e permissões especiais do WebView2. Os ensaios locais do executável HML confirmaram perfil ocupado, limpeza exclusiva do ambiente, repetição segura e recusa de caminhos redirecionados. A versão 0.1.1 abriu a janela e navegou em HML. O ciclo do instalador exato em modo silencioso passou na instalação, na remoção com preservação do perfil local e na reversão à versão 0.1.0. A confirmação interativa de apagar ficou pendente em um perfil Windows separado, com a rotina de limpeza verificada em perfis sintéticos.

O pacote HML examinado tem SHA-256 66cee1e2e882b388d4470f22c595fa85f7d0354979044605c158faf23235ce2d e ficou disponível no deploy 6b22b394e6896bf0599a430a. O site publicou também a procedência do pacote, com revisão, checksum e estado da assinatura. Esse deploy usa o mesmo ZIP da cota de produção.

A compilação PRD de teste encontrou um bloqueio do Controle de Aplicativos do Windows, confirmado pelos eventos 3033 e 3077. A proteção ficou ativa. O instalador que continua em produção tem SHA-256 fe89f727d9d34ee816209a721b274fc1e28debfbacdc15a6ea96ee25b89d01b5. Seu histórico de origem e implantação está registrado no [aceite anterior](aceite.md) e na [auditoria](auditoria-defensiva.md).

A avaliação não encontrou certificado Authenticode elegível para a distribuição do projeto a R$ 0 fora da Microsoft Store. A opção gratuita da SignPath exige licença de código aberto aprovada pela OSI e ausência de componentes proprietários. O checkout não declara essa licença. A Microsoft documenta certificados autoassinados como opção de teste ou para organizações com confiança administrada. GitHub Artifact Attestations pode comprovar proveniência em projetos públicos elegíveis, sem alterar o reconhecimento do editor pelo Windows. [Opções de assinatura da Microsoft](https://learn.microsoft.com/pt-br/windows/apps/package-and-deploy/code-signing-options) · [Condições da SignPath](https://signpath.org/terms) · [Atestados do GitHub](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations).

## Download único na entrada

O [aceite do 0.1.1 em Windows limpo](windows-011-aceite-limpo.md) registra a publicação posterior dos instaladores em HML e PRD.

A entrada oferece apenas **Baixar yFinnance para Windows** quando o domínio tem um instalador publicado. O botão de instalação da PWA deixa de ser montado nessa tela, inclusive quando o navegador emite o evento de oferta após o carregamento da página. O download mantém o ícone, o aviso de assinatura e o arquivo correto por ambiente. A entrada por senha, Google, privacidade e a instalação pelo menu do navegador foram preservadas.

| Item | Identificação |
| --- | --- |
| Revisão entregue | 30ed3b436cf6f4347694b3887f9792074febca71 |
| ZIP promovido, SHA-256 | 51259871b5ce69cf7184abdf08850cabe2299f67877791604392a8a68d1f2e34 |
| app.js servido, SHA-256 | ded06460af4688596af25b936fc9b01b44b4db0adae505e4f3985548f8cd3d7f |
| HML | 6b22b4848fc706fefcbd4740 |
| PRD | 6b22b4bdd7c2f5921a909703 |
| Reversão HML | 6b22b394e6896bf0599a430a |
| Reversão PRD | 6b22b35d9054c8cf7bf475a9 |

O candidato passou em seis cenários locais de Chromium e em 78 testes Node integrados. O QA de HML conferiu o botão único antes e depois do evento de instalação tardio, em 1.280 e 375 pixels, e verificou saúde, catálogo sandbox e o instalador HML 0.1.1. A promoção manteve o mesmo ZIP e o download aprovado de cada domínio. O QA repetiu a verificação em produção e confirmou o CTA único em desktop e celular após o evento tardio, a saúde HTTP 200 e o catálogo de oito ofertas em leitura.

## Operação

O [ensaio de recuperação e privacidade](recuperacao-privacidade.md) confirmou que reaplicar as exclusões em um destino isolado remove as contas trazidas de volta por um backup anterior e preserva os dados do outro titular. A rotina permanente depende de custódia separada do diário de exclusões, prazos de retenção definidos, alertas e metas de recuperação medidas.

Custo adicional das publicações de R$ 0.
