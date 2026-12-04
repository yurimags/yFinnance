# Etapa 4 — WhatsApp e Instagram no yFinnance

## Escopo e estado em 03/12/2026

O WhatsApp Business Platform usa a Cloud API. O Instagram usa a API oficial com
Login Unificado para uma conta profissional. A conta do yFinnance emite um
convite de uso único, válido por cinco minutos, separado por canal. A pessoa
envia o convite no chat e confirma a prévia na tela **Lançamentos → Conferir**.

O domínio de produção serve `dpl_46PjbxAFymkeCTHSzg4Wa18tJJ2K` (`d773680`).
O registro tem migrations 1 a 5, 483 de 483 tabelas com RLS forçada e 478 de
478 views com `security_invoker`. O OCR local segue como padrão. A etapa
aguarda as contas da Meta, as migrations de produção e a validação de ponta
a ponta nos chats de teste.

## Formatos e confirmação

| Entrada | Como chega à revisão |
|---|---|
| Texto no WhatsApp ou Instagram | O interpretador sugere valor, descrição, data e conta. |
| JPEG, PNG e WebP entregues como imagem | OCR local, com os campos ilegíveis em branco. |
| PDF entregue como documento | Prévia de recibo ou lote de compras da fatura. Usa o texto embutido ou OCR local. |
| TXT entregue pelo WhatsApp | O interpretador sugere campos com base no conteúdo. |
| DOC, DOCX, XLS, XLSX, PPT, PPTX e outros documentos reconhecidos sem leitor financeiro | O anexo fica cifrado e a prévia é preenchida manualmente. Para importação histórica, exporte o documento em OFX, CSV ou PDF e use **Lançamentos → Importar**. |
| Mídia incompatível, indisponível ou acima de 8 MiB | A resposta orienta a usar **Lançamentos → Importar** com OFX, CSV ou PDF. O link também aparece na tela de vínculo, inclusive para arquivos que o chat impede de enviar. |

A disponibilidade real de PDF recebido pelo Direct depende do cliente e do
evento produzido pela Meta. O adaptador trata PDF quando o webhook entrega
um anexo do tipo arquivo. O anúncio oficial sobre PDF descreve o envio pela
API. A recepção pelo app de teste ainda precisa ser conferida. Áudio, vídeo,
figurinhas e publicações compartilhadas não entram no OCR.

O identificador do evento impede reprocessar a mesma reentrega. Quando uma
prévia já foi gravada e o envio da resposta falha, a próxima tentativa
retoma a resposta pelo registro da entrega. Texto repetido no mesmo dia pelo
mesmo chat ou arquivo com os mesmos bytes gera uma única prévia naquele
canal. A confirmação é transacional e só ocorre depois da revisão no app.
Uma falha de rede depois que a Meta aceitou a resposta pode fazer o chat
receber de novo o aviso, sem duplicar a prévia ou o lançamento.

## Configuração de teste

O titular concluiu o cadastro no Meta for Developers e indicou o portfólio
existente **Yuri Magalhaes**. O app **yFinnance Mensagens Teste** foi criado com os dois casos de uso. A Meta
liberou a WABA e o número de teste do WhatsApp. O destinatário de teste
precisa ser autorizado no painel. O Instagram aguarda uma conta profissional
de teste. Ao conectá-la via Login Unificado, habilite o acesso às mensagens
e aceite o papel de testador na conta que vai enviar o Direct.

Cadastre os valores no gerenciador de segredos da Vercel do ambiente de
teste. O segredo de verificação é escolhido para o callback. O App Secret
assina os eventos e o Access Token autoriza chamadas de mídia e resposta.

| Variável | Valor esperado |
|---|---|
| `YF_META_GRAPH_VERSAO` | Versão selecionada e suportada no painel, no formato `vN.0` |
| `YF_WHATSAPP_APP_SECRET`, `YF_WHATSAPP_VERIFY_TOKEN`, `YF_WHATSAPP_ACCESS_TOKEN` | Credenciais do app e token com `whatsapp_business_messaging` |
| `YF_WHATSAPP_ACCOUNT_ID`, `YF_WHATSAPP_WABA_ID` | ID do número de teste e ID da WABA de teste |
| `YF_WHATSAPP_PERFIL`, `YF_WHATSAPP_TESTE_DESTINATARIOS` | Número de teste e destinatários de teste separados por vírgula, com código do país e somente dígitos |
| `YF_INSTAGRAM_APP_SECRET`, `YF_INSTAGRAM_VERIFY_TOKEN`, `YF_INSTAGRAM_ACCESS_TOKEN` | Credenciais do app e token de integração concedido à conta profissional, com `instagram_basic` e `instagram_manage_messages` |
| `YF_INSTAGRAM_ACCOUNT_ID`, `YF_INSTAGRAM_PERFIL` | ID numérico e nome de usuário da conta profissional |

Configure o callback de WhatsApp em `/api/whatsapp/webhook` e o do
Instagram em `/api/instagram/webhook`. Assine o campo `messages` e confirme
as inscrições da WABA e da conta profissional no painel ou pela API oficial.
Use a lista de destinatários de teste do WhatsApp. A integração responde
apenas a mensagens recebidas dentro da janela de atendimento e não envia
templates. Confirme no painel que o ensaio usa os recursos de teste antes
de transmitir mensagens. Qualquer custo exige autorização do titular.

Fontes da Meta:
[WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/),
[download de mídia do WhatsApp](https://www.postman.com/meta/whatsapp-business-platform/request/zsq66eh/download-media),
[Instagram com Login Unificado](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started),
[campos do webhook do Instagram](https://developers.facebook.com/docs/graph-api/webhooks/reference/instagram).

## Corte e reversão

1. Verifique o domínio, o alvo Supabase `qogpfhaeqlgznkrwanjl`, o papel
   `yf_runtime` e os totais da etapa 3. Faça resguardo autenticado do registro
   e de cada schema antes de migrar. Valide a abertura dos resguardos.
2. Guarde um deploy com os dois canais desligados e ambas as migrations no
   pacote. Esse código aceita a ausência apenas das duas migrations desta
   etapa enquanto os canais estão desligados. Confirme o candidato sem
   domínio e promova-o antes de aplicar as novas migrations no banco
   compartilhado. O histórico continua sendo conferido por nome e checksum.
3. Aplique `006-canais-meta.sql` no registro antes de ativar qualquer canal.
   Aplique `007-canal-instagram.sql` nos schemas de assinantes antes de
   ativar o Instagram. Verifique RLS forçada em `_yf_meta_vinculos`
   e `meta_entregas`, a view `meta_vinculos` com `security_invoker`,
   papel sem BYPASSRLS, integridade e totais de assinantes. A migration
   de assinantes só amplia a validação da coluna cifrada na view de entrada.
4. Crie um deploy de produção sem domínio com as credenciais de teste e com
   `YF_URL_CADASTRO` apontando para um alias temporário, como em
   `.vercel/etapa3-sintetico.mjs`. Use dados sintéticos. Configure o callback
   no alias, com acesso da Meta ao endpoint protegido por HMAC.
5. Em cada canal, faça vínculo, envie texto e imagem, valide a edição e a
   confirmação no app, reenvie e confira o total. Teste PDF, um documento
   aceito e um arquivo incompatível. Confirme a recusa de assinatura
   inválida, a revogação, a separação entre contas e entre canais e a
   limpeza do assinante sintético. Promova quando o circuito real passar.

Após a migration, a reversão operacional é promover o deploy da etapa 4
com ambos os canais desligados e desassociar os callbacks da Meta. Isso
preserva os vínculos, os lançamentos, a cifragem e o histórico. Os deploys
`dpl_46PjbxAFymkeCTHSzg4Wa18tJJ2K` e
`dpl_49N4k37o3aPen7HUzJm8dZGodQ3S` são opções do estado anterior à migration.
Eles recusam um banco cujo histórico contenha migrations novas. Antes de
qualquer reversão do banco, ensaie a restauração isolada e reconcilie as
escritas posteriores ao resguardo.

## Arquivos

- [Webhooks](../src/http/api.mjs), [transporte](../src/integracoes/meta-mensagens.mjs) e [vínculo](../src/dominio/meta-vinculo.mjs)
- [Prévia compartilhada](../src/dominio/assistente.mjs) e [confirmação](../src/dominio/entrada.mjs)
- [Migration do registro](../src/migrations-pg/registro/006-canais-meta.sql) e [migration do tenant](../src/migrations-pg/tenant/007-canal-instagram.sql)
- [Teste do fluxo](../tests/meta-vinculo.test.mjs) e [proteção do banco](../tests/protecao-pg.test.mjs)
- [Etapa 1](ETAPA-1-PROTECAO.md), [etapa 2](ETAPA-2-IA-TELEGRAM.md) e [etapa 3](ETAPA-3-IMPORTACAO-HISTORICA.md)
