# Remediação da auditoria de segurança

## Site e API publicados

As correções substituem detalhes de exceções internas por categoria e ID de correlação nos logs de HTTP e do banco. Quando se aplica, o SQLSTATE validado ajuda a investigar a falha. O site bloqueia câmera, microfone, localização e subframes. A escrita na área de transferência por ação do usuário continua disponível na própria origem.

| Item | Identificação |
| --- | --- |
| Revisão publicada | 90455a63c557cd7d6dd177e7bd21af7abd717423 |
| Função promovida, SHA-256 | 25616e8ed6b9a22bd1d6c2ab8f702bcb968605a8e1ebdc3b37b862e1b8a9dbfa |
| HML | 6b22afe3dd8a07becefde4f8 |
| PRD | 6b22b0945eebf874bb5c7e3c |
| Reversão HML | 6b22a54ec9bd2fa575b7b0e3 |
| Reversão PRD | 6b22a59c87b1e2ff0d965923 |
| Esquema compatível | Registro 019 |

Passaram 52 regressões locais integradas e 40 verificações de log, resposta de erro, adaptador e configuração com PostgreSQL local e TLS. Em HML, 22 verificações confirmaram, entre outros pontos, autenticação por senha, leitura dos dados de cada conta sintética, recusa de acesso entre elas, renovação da sessão, logout e revogação. As duas contas foram removidas. O QA independente validou desktop e celular em HML e PRD, conferiu o início OAuth com PKCE e retorno exclusivo em HML e confirmou as permissões efetivas do navegador nos dois ambientes.

A promoção usou o mesmo ZIP aprovado em HML. Em produção, a verificação pública confirmou saúde 200, catálogo live com oito ofertas, OAuth habilitado, página de privacidade e download do instalador existente. Os testes financeiros desta etapa se limitaram à consulta de catálogo no sandbox e à validação do modo esperado do catálogo público em PRD. Nenhum checkout ou cobrança foi criado.

## Windows

A revisão 676ac69 acrescenta a escolha explícita de apagar o perfil local durante a desinstalação e restringe subframes e permissões especiais do WebView2. Os ensaios locais do executável HML confirmaram perfil ocupado, limpeza exclusiva do ambiente, repetição segura e recusa de caminhos redirecionados. O pacote HML examinado tem SHA-256 66cee1e2e882b388d4470f22c595fa85f7d0354979044605c158faf23235ce2d.

A compilação PRD de teste encontrou um bloqueio do Controle de Aplicativos do Windows, confirmado pelos eventos 3033 e 3077. A proteção ficou ativa. O instalador que continua em produção tem SHA-256 fe89f727d9d34ee816209a721b274fc1e28debfbacdc15a6ea96ee25b89d01b5. Seu histórico de origem e implantação está registrado no [aceite anterior](aceite.md) e na [auditoria](auditoria-defensiva.md).

A avaliação não encontrou certificado Authenticode elegível para a distribuição do projeto a R$ 0 fora da Microsoft Store. A opção gratuita da SignPath exige licença de código aberto aprovada pela OSI e ausência de componentes proprietários. O checkout não declara essa licença. A Microsoft documenta certificados autoassinados como opção de teste ou para organizações com confiança administrada. GitHub Artifact Attestations pode comprovar proveniência em projetos públicos elegíveis, sem alterar o reconhecimento do editor pelo Windows. [Opções de assinatura da Microsoft](https://learn.microsoft.com/pt-br/windows/apps/package-and-deploy/code-signing-options) · [Condições da SignPath](https://signpath.org/terms) · [Atestados do GitHub](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations).

## Operação

O [ensaio de recuperação e privacidade](recuperacao-privacidade.md) confirmou que reaplicar as exclusões em um destino isolado remove as contas trazidas de volta por um backup anterior e preserva os dados do outro titular. A rotina permanente depende de custódia separada do diário de exclusões, prazos de retenção definidos, alertas e metas de recuperação medidas.

Custo adicional desta promoção web de R$ 0.
