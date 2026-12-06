# Etapa 4 — WhatsApp e Instagram no yFinnance

## Estado verificado em 04/12/2026

O WhatsApp Business Platform usa a Cloud API. O Instagram usa a API oficial com
Login Unificado para uma conta profissional. A conta do yFinnance emite um
convite de uso único, válido por cinco minutos, separado por canal. A pessoa
envia o convite no chat e confirma a prévia na tela **Lançamentos → Conferir**.

O domínio público passou de `dpl_46PjbxAFymkeCTHSzg4Wa18tJJ2K` (`d773680`)
para `dpl_ADgHw6W1mtobLLrrzaQqhR9ifFg2` (`5166078`), com os dois canais
desligados. Depois do corte, `/`, `/api/saude` e `/api/auth/estado` retornaram
200, `/api/transacoes` sem sessão retornou 401 e os webhooks públicos da
Meta retornaram 404. O OCR local segue como padrão.

O corte aplicou `006-canais-meta.sql` no registro e
`007-canal-instagram.sql` nos dois schemas existentes vinculados a
assinantes. Os outros dois cadastros ainda não têm schema provisionado.
O papel `yf_runtime` segue sem `BYPASSRLS`. O registro contém quatro
assinantes com os e-mails cifrados. As 485 tabelas têm RLS forçada e as
479 views têm `security_invoker`. Isso inclui `_yf_meta_vinculos`,
`meta_entregas` e a view `meta_vinculos`.

O resguardo do corte contém 26 arquivos com prefixo
`etapa4-corte-2026-12-04T20-11-02-188Z-` em
`%LOCALAPPDATA%\yFinnance\etapa-1\producao`. Um snapshot do PostgreSQL
gerou os dumps do registro e dos 25 schemas com prefixo `tenant_`.
As cópias cifradas foram autenticadas e restauradas em um banco local
isolado. O banco restaurado manteve 4 assinantes, 483 tabelas com RLS
forçada, 478 views invocadoras e os e-mails cifrados. O ensaio local
aplicou as migrations previstas e removeu o banco temporário ao final.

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
existente **Yuri Magalhaes**. O app **yFinnance Mensagens Teste** foi criado com os dois casos de
uso.
A Meta liberou a WABA e o número de teste do WhatsApp e o destinatário foi
autorizado no painel. O App Secret, o token de acesso, o token de verificação
e a lista do sandbox estão em segredos da Vercel. A Graph API confirmou a
expiração do token original e a validade do primeiro token renovado.
Após a pausa, um novo token temporário foi emitido e instalado no deploy
de teste. Renove-o se a Graph API retornar erro de expiração.

O deploy de teste `dpl_39Dof2EfdZ3QHujocT4vfCBwakYo` atende
`https://yfinnance-etapa4-teste-142a2a782a0e.vercel.app/api/whatsapp/webhook`.
A Meta aceitou o callback e a Graph API confirmou a inscrição da WABA no
campo `messages`. Em 05/12, o alias passou para o candidato com a
credencial renovada e recebeu eventos reais pelo mesmo callback. O alias
mantém o cadastro de teste isolado do domínio público. O adaptador
corresponde ao blob `494418d7d40da1feee72090762e8ef6659912152`.
No candidato anterior, `dpl_BrkhogPvpbGwGY5jh8LSfC63ow4z`, a amostra
assinada do painel passou às 22h20, horário de Brasília.

No sandbox, a Meta entregou o telefone brasileiro do único destinatário
autorizado sem o nono dígito no webhook. A API aceitou a resposta quando
endereçada à forma cadastrada no painel. O adaptador permite configurar
esse par como `recebido:cadastrado`. Só a primeira forma autoriza a mensagem
de entrada, e a segunda só pode ser a mesma linha móvel com o nono dígito.
Os valores concretos ficam no segredo de destinatários da Vercel.

O painel do Instagram mostra Login Unificado e nenhuma configuração
compatível. Ainda é preciso conectar uma conta profissional de teste,
habilitar mensagens e aceitar o papel de testador na conta que enviará o
Direct.

Cadastre os valores no gerenciador de segredos da Vercel do ambiente de
teste. O segredo de verificação é escolhido para o callback. O App Secret
assina os eventos e o Access Token autoriza chamadas de mídia e resposta.

| Variável | Valor esperado |
|---|---|
| `YF_META_GRAPH_VERSAO` | Versão selecionada e suportada no painel, no formato `vN.0` |
| `YF_WHATSAPP_APP_SECRET`, `YF_WHATSAPP_VERIFY_TOKEN`, `YF_WHATSAPP_ACCESS_TOKEN` | Credenciais do app e token com `whatsapp_business_messaging` |
| `YF_WHATSAPP_ACCOUNT_ID`, `YF_WHATSAPP_WABA_ID` | ID do número de teste e ID da WABA de teste |
| `YF_WHATSAPP_PERFIL`, `YF_WHATSAPP_TESTE_DESTINATARIOS` | Número de teste e destinatários separados por vírgula, com código do país e somente dígitos. Para o caso brasileiro observado, use `recebido:cadastrado` para o mesmo destinatário |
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

## Ensaio real do WhatsApp

- O POST sem assinatura retornou 401. Um convite enviado pelo contato de
  teste efetivou o vínculo. Os registros de entrega confirmaram aceitação
  pela Graph API das respostas de vínculo e de prévia após o ajuste no
  destinatário.
- Dois envios idênticos do texto geraram uma prévia. O roteiro confirmou
  o lançamento com valor editado, total de um e HTTP 409 na segunda
  confirmação. Um recibo PNG foi enviado pelo chat e chegou à prévia.
  A repetição da foto e a confirmação dessa prévia ainda precisam ser
  concluídas.
- Faltam na prova real o PDF, o TXT, a resposta com o link de upload,
  a revogação pelo app e a separação entre contas e canais. Os testes
  locais cobrem a assinatura, a ingestão, a confirmação, as reentregas,
  a revogação e o isolamento com eventos simulados.
- Os dois assinantes sintéticos foram removidos. A conferência final
  encontrou quatro assinantes, zero vínculos Meta e zero entregas Meta.
  O alias inicial de verificação, sete deploys temporários e a cópia
  local de diagnóstico foram removidos. O alias do sandbox e o callback
  seguem disponíveis para retomar o ensaio.

### Retomada de 04/12/2026, horário de Brasília

- `yfinnance.vercel.app` continuou no deploy
  `dpl_ADgHw6W1mtobLLrrzaQqhR9ifFg2`. A página inicial, a saúde e o
  estado de autenticação retornaram 200. Transações sem sessão retornaram
  401 e os webhooks públicos dos dois canais retornaram 404. O alias
  `yfinnance-etapa4-teste-142a2a782a0e.vercel.app` continuou no
  `dpl_BrkhogPvpbGwGY5jh8LSfC63ow4z`. Não houve nova publicação.
- Um assinante sintético novo enviou o convite pelo número de teste já
  autorizado. O banco confirmou o vínculo e a Graph API aceitou a
  resposta às 22h39, comprovando que o token do deploy estava válido. O
  POST sem assinatura retornou 401.
- Dois envios do texto geraram uma prévia e um lançamento com o valor
  editado de R$ 18,90. A segunda confirmação retornou 409. O envio de
  `nota.png` acrescentou uma entrega processada como prévia. O controle do
  navegador parou ao abrir o seletor do reenvio. A foto ficou sem segunda
  entrega e sem confirmação.
- O painel da Meta mostrou `status: failed` e código `130497` na resposta
  após o texto. A Meta aceitou a solicitação pela Graph API e bloqueou a
  entrega ao destinatário brasileiro. A passagem completa exige que uma
  resposta apareça no WhatsApp Web e que o painel confirme a entrega.
  [Códigos de erro da Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes).
- A limpeza automática removeu o assinante sintético e seu schema. As
  consultas de saída confirmaram quatro assinantes com e-mails cifrados,
  zero cadastros e schemas deste ensaio, zero vínculos e entregas Meta,
  migration `006` no registro e `007` nos dois schemas vinculados. Todas
  as 485 tabelas mantiveram RLS forçada e as 479 views mantiveram
  `security_invoker`. `yf_runtime` segue sem `BYPASSRLS`. Os 26 arquivos
  do resguardo do corte continuam presentes.
- Pendências da prova real do WhatsApp: reenvio e confirmação da foto,
  PDF, TXT, recebimento e abertura do link de importação, revogação
  seguida de mensagem real e isolamento entre assinantes. O Login
  Unificado do Instagram ainda precisa de uma conta profissional de
  teste. Mantenha os canais públicos desligados até concluir o circuito
  real.

### Retomada de 04/12/2026, das 23h23 às 23h28 de Brasília

- **Publicação.** A Vercel confirmou `yfinnance.vercel.app` no deploy
  `dpl_ADgHw6W1mtobLLrrzaQqhR9ifFg2` e o alias
  `yfinnance-etapa4-teste-142a2a782a0e.vercel.app` no deploy
  `dpl_BrkhogPvpbGwGY5jh8LSfC63ow4z`. A página inicial, a saúde e o estado de
  autenticação públicos retornaram 200, transações sem sessão retornaram 401
  e os dois webhooks públicos retornaram 404. No sandbox, o POST sem
  assinatura retornou 401 e o webhook do Instagram retornou 404. Os aliases
  e os deploys foram mantidos, sem nova publicação.
- **Entrega no Brasil.** O painel do app de teste mostrou, no evento de
  22h42min04s, `failed` com `130497` e destinatário brasileiro. A Meta
  documenta o código como restrição da conta comercial para enviar a
  determinados países. O painel oferece o caminho **Suporte direto → Fazer
  uma pergunta → Dev: Account & WABA** para a Meta confirmar a restrição
  específica da conta e o caminho de liberação. A análise do painel não
  identificou o motivo específico da conta. O chamado ainda não foi enviado.
  [Códigos de erro da Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes/)
  [Suporte oficial do WhatsApp](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/).
- **Token do sandbox.** Às 23h23, o novo convite entrou pelo WhatsApp Web e
  efetivou o vínculo. A resposta ficou pendente no banco e o webhook retornou
  503 nas tentativas registradas pela Vercel. O log preserva o erro genérico
  e omite o código da Graph API. A validade atual do token ficou indeterminada.
  A Vercel armazena o valor como segredo sem leitura. Antes de repetir os
  anexos, valide uma credencial temporária do próprio app no depurador oficial,
  confirme `is_valid`, expiração e `whatsapp_business_messaging` e, se precisar
  atualizar a credencial, publique somente um candidato sem domínio para o
  sandbox. A aceitação da Graph e o status de entrega devem ser verificados
  no mesmo ensaio. [Depuração de tokens da Meta](https://developers.facebook.com/docs/graph-api/reference/debug_token/)
  [Segredos de ambiente da Vercel](https://vercel.com/docs/environment-variables/sensitive-environment-variables).
- **Entrada, isolamento e revogação.** A execução de
  `.vercel/etapa4-sintetico.mjs whatsapp --somente-entrada` gerou uma prévia
  para dois textos reais idênticos. A edição de R$ 18,90 persistiu em um único
  lançamento e a segunda confirmação retornou 409. Um segundo assinante
  sintético ficou sem vínculo, prévias ou lançamentos. As duas tentativas
  autenticadas de leitura entre assinantes foram recusadas. O Instagram ficou
  indisponível no sandbox. Após revogar o vínculo do WhatsApp, a mensagem real
  apareceu no painel da Meta às 23h27min50s. A Vercel registrou 200 e o total
  de prévias e lançamentos permaneceu igual. A prova com os dois canais em
  operação ainda depende da conta profissional de teste do Instagram.
- **Anexos e Instagram.** O seletor do WhatsApp Web abriu, mas a extensão do
  Chrome exigiu **Permitir acesso a URLs de arquivo** para ler os arquivos
  fictícios locais. Permanecem pendentes o reenvio e a confirmação da foto,
  o PDF, o TXT e o recebimento e a abertura do link de importação pelo chat.
  O painel do Instagram confirmou Login Unificado sem configuração compatível.
  Continue quando houver uma conta profissional de teste com a função de
  testador. O navegador foi operado pela extensão do Chrome nessa prova.
- **Limpeza e proteção.** O ensaio removeu os dois assinantes sintéticos.
  A execução de `.vercel/etapa4-verificar-sintetico.mjs` após a limpeza
  confirmou quatro assinantes com e-mails cifrados, zero cadastros e schemas
  de prova, zero vínculos e entregas Meta, `006-canais-meta.sql` no registro
  e `007-canal-instagram.sql` nos dois schemas vinculados. As 485 tabelas têm
  RLS forçada, as 479 views têm `security_invoker`, `yf_runtime` segue sem
  `BYPASSRLS` e os 26 arquivos de resguardo do corte continuam presentes e não
  vazios. Nenhum método de pagamento foi adicionado.

### Retomada de 05/12/2026, horário de Brasília

- **Publicação.** O painel da Vercel mostrou o domínio público
  `yfinnance.vercel.app` em `dpl_ADgHw6W1mtobLLrrzaQqhR9ifFg2` e o alias
  `yfinnance-etapa4-teste-142a2a782a0e.vercel.app` em
  `dpl_BrkhogPvpbGwGY5jh8LSfC63ow4z`. A página pública abriu na tela de
  login. As navegações diretas da extensão às rotas de API foram recusadas
  pelo controle `Sec-Fetch-Site`. Os códigos HTTP do fluxo da aplicação
  continuam documentados na verificação anterior. O deploy público com
  os canais desligados e o deploy do sandbox foram preservados.
- **Token.** O depurador oficial da Meta mostrou uma credencial
  temporária recém-emitida para `yFinnance Mensagens Teste` como válida,
  com `whatsapp_business_messaging` na WABA de teste e expiração às
  00h00 de 06/12/2026. O valor instalado no deploy continua inacessível
  como segredo da Vercel. A depuração comprova a validade da credencial
  recém-emitida e a permissão da WABA. A validade da credencial do deploy
  segue por verificar no ensaio.
  [Depurador oficial da Meta](https://developers.facebook.com/tools/debug/accesstoken/).
- **Suporte Direto.** O evento de 04/12 às 22h42min04s voltou a mostrar
  `failed` e `130497` para o destinatário brasileiro. O formulário
  `Dev: Account & WABA` → `Account Activity Issues` foi preenchido
  com a WABA e o número de teste. O texto pede a regra aplicável à conta
  e o procedimento gratuito disponível para o sandbox. O envio depende
  da autorização do titular.
  [Códigos de erro da Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes/)
  [Suporte Direto](https://business.facebook.com/direct-support/).
- **WhatsApp Web.** A aba existente alternou entre sincronização e o
  aviso de conexão mesmo após recarregar e exibiu a tela de vincular
  o telefone por QR code. O novo ensaio interativo
  ainda não abriu um assinante sintético. Faltam o reenvio e a
  confirmação de `nota.png`, o PDF `fatura.pdf`, o TXT
  `recibo-etapa4.txt` e o recebimento e a abertura do link de
  importação após `audio-etapa4.wav`. Os arquivos estão em
  `.vercel/etapa2-fixtures`.
- **Instagram.** O painel confirmou Login Unificado sem configuração
  compatível. O ensaio do Direct e a prova entre canais aguardam uma
  conta profissional de teste com a função de testador.
- **Proteções.** A execução de `.vercel/etapa4-verificar-sintetico.mjs`
  encontrou quatro assinantes com e-mails cifrados, zero assinantes e
  schemas de prova, zero vínculos e entregas Meta, `006-canais-meta.sql`
  no registro e `007-canal-instagram.sql` nos dois schemas vinculados.
  As 485 tabelas têm RLS forçada, as 479 views têm `security_invoker`
  e `yf_runtime` segue sem `BYPASSRLS`. Os 26 arquivos de resguardo
  do corte estão presentes e têm conteúdo.

### Ensaio de 05/12/2026, das 22h31 às 22h32 de Brasília

- **Publicação.** A Vercel mostrou `yfinnance.vercel.app` em
  `dpl_ADgHw6W1mtobLLrrzaQqhR9ifFg2`, o deploy com os canais desligados, e
  `yfinnance-etapa4-teste-142a2a782a0e.vercel.app` em
  `dpl_BrkhogPvpbGwGY5jh8LSfC63ow4z`. Os dois destinos foram preservados.
- **Credencial instalada.** O WhatsApp Web voltou a operar. O convite de
  um assinante sintético chegou ao número de teste às 22h31 e efetivou o
  vínculo. O POST sem assinatura retornou 401. O webhook do convite e suas
  reentregas retornaram 503 entre 22h31min52s e 22h32min15s. O roteiro
  encerrou sem registrar aceitação da resposta de vínculo pela Graph API.
  O log omite a causa da rejeição. A validade da credencial instalada e
  o código do erro dessa tentativa seguem indeterminados. O evento
  anterior com `130497` continua sendo a evidência de bloqueio de entrega
  após aceitação pela Graph API.
- **Anexos e link.** O seletor de fotos abriu na conversa de teste. A
  extensão do ChatGPT no Chrome recusou a leitura de `nota.png` até que
  seja habilitada a opção **Permitir acesso a URLs de arquivo** nos
  detalhes da extensão. Faltam o reenvio e a confirmação da foto, o envio
  e a confirmação do lote de `fatura.pdf`, a prévia de
  `recibo-etapa4.txt` e a entrega e a abertura pelo chat do link enviado
  em resposta a `audio-etapa4.wav`. Retome no mesmo número de teste,
  valide a aceitação da resposta de vínculo no deploy em uso e confira
  a entrega da resposta de importação na Meta e no chat.
  [Envio de arquivos pela extensão do Chrome](https://developers.openai.com/codex/app/chrome-extension#upload-files).
- **Suporte Direto e Instagram.** O formulário sobre o `130497`
  permaneceu preenchido, aguardando autorização para envio. Nenhum
  custo foi autorizado ou assumido. O Login Unificado do Instagram
  continuava sem configuração compatível. A prova do Direct e o ensaio
  entre canais aguardam uma conta profissional de teste com a função
  de testador.
- **Limpeza e proteções.** O roteiro removeu o assinante e o schema
  criados nessa tentativa. A execução posterior de
  `.vercel/etapa4-verificar-sintetico.mjs` confirmou quatro assinantes
  com e-mails cifrados, zero assinantes e schemas de prova, zero vínculos
  e entregas Meta, migration `006-canais-meta.sql` no registro e
  `007-canal-instagram.sql` nos dois schemas vinculados. As 485 tabelas
  mantêm RLS forçada, as 479 views mantêm `security_invoker` e
  `yf_runtime` segue sem `BYPASSRLS`. Os 26 resguardos do corte
  continuam presentes e têm conteúdo.

### Retomada de 05/12/2026, das 22h47 às 22h59 de Brasília

- **Credencial e publicação.** O deploy `dpl_BrkhogPvpbGwGY5jh8LSfC63ow4z`
  repetiu o 503 após efetivar um convite real às 22h47. A causa específica
  da resposta da Graph API permaneceu indeterminada. O depurador oficial
  confirmou a validade do novo token, `whatsapp_business_messaging` na WABA
  de teste e vencimento às 00h00 de 06/12. O candidato
  `dpl_39Dof2EfdZ3QHujocT4vfCBwakYo` foi criado sem promoção automática
  e recebeu somente o alias do sandbox. Um novo convite confirmou o
  vínculo e a aceitação da resposta pela Graph API. O POST sem assinatura
  retornou 401. O domínio público ficou em `dpl_ADgHw6W1mtobLLrrzaQqhR9ifFg2`
  e os dois webhooks públicos retornaram 404. O token novo foi fornecido
  apenas ao candidato. O bypass criado automaticamente pela CLI na
  inspeção do candidato foi revogado.
- **Foto e PDF.** Com o acesso a URLs de arquivo habilitado na extensão
  do Chrome, a conversa aberta recebeu dois envios de `nota.png`. O
  roteiro verificou duas entregas aceitas pela Graph API, uma prévia,
  o valor editado de R$ 29,00 confirmado e dois lançamentos no total
  incluindo o texto. `fatura.pdf` gerou um lote de três compras, confirmado
  no cartão de teste, com cinco lançamentos no total.
- **TXT.** `recibo-etapa4.txt` gerou uma única prévia de documento, com
  descrição contendo Papelaria Sol e valor de R$ 12,34, pendente de revisão.
  O ensaio dedicado ficou com zero lançamentos. O roteiro local
  `.vercel/etapa4-sintetico.mjs whatsapp --anexos-finais` confere os
  campos interpretados do TXT e permite repetir o documento e o link
  sem repetir a foto e a fatura.
- **Link de importação.** A opção de áudio do WhatsApp Web recusou o
  WAV. A opção Documento enviou o mesmo `audio-etapa4.wav` e a Meta
  registrou o evento às 22h58min34s com MIME `audio/wav`. O roteiro
  confirmou a aceitação da resposta de importação pela Graph API.
  Às 22h58min36s, o status voltou como `failed` com código `130497`.
  O link não apareceu na conversa, então a entrega e a abertura pelo
  chat seguem pendentes.
- **Suporte Direto e Instagram.** O chamado já aparecia como aberto
  no Suporte Direto, sem orientação da Meta visível. Nenhum envio ou
  comentário foi feito neste ensaio, e nenhum custo foi assumido.
  Retome o Instagram e a prova entre canais quando houver conta
  profissional de teste com a função de testador.
- **Limpeza e proteções.** Após remover os assinantes e schemas sintéticos,
  `.vercel/etapa4-verificar-sintetico.mjs` confirmou quatro assinantes
  com e-mails cifrados, zero assinantes e schemas de prova, zero vínculos
  e entregas Meta, `006-canais-meta.sql` no registro e
  `007-canal-instagram.sql` nos dois schemas vinculados. As 485 tabelas
  têm RLS forçada, as 479 views têm `security_invoker` e `yf_runtime`
  segue sem `BYPASSRLS`. Os 26 resguardos do corte continuam presentes
  e têm conteúdo.

### Retomada de 05/12/2026, após as 23h de Brasília

- **Suporte Direto.** O chamado `29508307565502431` permanece aberto.
  Com autorização do titular, o painel do chamado recebeu a reprodução
  da falha das 22h58min36s e, a pedido do assistente da Meta, o ID do app
  e o ID da resposta sintética rejeitada. O assistente atribuiu o
  `130497` a uma restrição de envio por país e informou não conhecer um
  procedimento gratuito para liberar o destinatário nesse número de
  teste. A documentação geral de restrições por país não lista o Brasil.
  A regra específica da conta e a liberação seguem sem confirmação do
  suporte humano. Nenhum custo foi assumido.
  [Chamado no Suporte Direto](https://business.facebook.com/direct-support/case-detail/29508307565502431/)
  · [Restrições de país na documentação da Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/support#country-restrictions).
- **Entrega e respostas do WhatsApp.** A extensão do Chrome mostrou o
  WAV enviado como Documento na conversa de teste e nenhuma resposta
  de importação após ele. O registro da Meta mantém `failed` com código
  `130497` para a resposta. O yFinnance gera respostas de vínculo, de
  revisão para texto e anexos num chat vinculado e de importação para
  mídia incompatível. O webhook ignora reações, eventos de sistema e
  reentregas já concluídas. Quando a Meta liberar o envio, valide a
  credencial do sandbox e renove-a ali, se necessário. Execute
  `.vercel/etapa4-sintetico.mjs whatsapp --anexos-finais` via
  `.vercel/com-ambiente-etapa2.ps1` com `.vercel/etapa2-fixtures`.
  Confira a resposta do vínculo, do TXT e do WAV na conversa, confirme
  `delivered` na Meta para a resposta ao WAV e abra o link pelo chat.
  Nesta retomada, o ensaio interativo e a validação da credencial
  aguardaram a liberação da Meta.
- **Foto de perfil.** O Gerenciador do WhatsApp exibe a opção **Perfil**
  para o `Test Number` e informa que o perfil do número de telefone de
  teste não pode ser editado. A foto do yFinnance fica pendente de um
  número comercial com perfil editável, mediante autorização para
  qualquer custo.
- **Instagram.** O app ainda mostra Login Unificado sem configuração
  compatível. Retome a prova do Direct e a prova entre canais quando
  houver conta profissional de teste com a função de testador.
- **Publicação, limpeza e proteções.** A Vercel mostrou
  `yfinnance.vercel.app` no deploy `dpl_ADgHw6W1mtobLLrrzaQqhR9ifFg2`,
  com os canais desligados conforme a verificação anterior. O verificador
  `.vercel/etapa4-verificar-sintetico.mjs`, executado com o ambiente da
  etapa 2, confirmou quatro assinantes com e-mails cifrados, zero
  assinantes e schemas de prova, zero vínculos e entregas Meta,
  `006-canais-meta.sql` no registro e `007-canal-instagram.sql` nos dois
  schemas vinculados. As 485 tabelas têm RLS forçada, as 479 views têm
  `security_invoker` e `yf_runtime` segue sem `BYPASSRLS`. Os 26 resguardos
  do corte estão presentes e têm conteúdo.

### Consulta de 05/12/2026, às 23h17 de Brasília

- **Suporte Direto.** Após atualizar o chamado `29508307565502431` pela
  extensão do Chrome, o painel manteve `Status: Open`. O histórico exibia
  a reprodução e os dois IDs já enviados. A última orientação visível era
  do assistente da Meta sobre `130497`, sem resposta do suporte humano ou
  confirmação de liberação para o testador brasileiro. O chamado foi
  apenas consultado, sem novo envio nem custo.
- **WhatsApp e Instagram.** Na conversa aberta, `audio-etapa4.wav` às 22h58
  seguia como a última mensagem, sem resposta de importação. A validação
  da credencial e o ensaio final do WhatsApp aguardam a liberação da Meta.
  O Direct e a prova entre canais aguardam a conta profissional de teste
  com a função de testador.
- **Verificação após a limpeza anterior.** O verificador da etapa 4, no
  ambiente da etapa 2, confirmou quatro assinantes com e-mails cifrados e
  zero assinantes ou schemas de prova, vínculos e entregas Meta. Confirmou
  RLS forçada em 485 tabelas, `security_invoker` nas 479 views e
  `yf_runtime` sem `BYPASSRLS`. As migrations esperadas seguem aplicadas
  e os 26 arquivos de resguardo estão presentes e têm conteúdo.

## Verificação local

Na retomada de 04/12, os três testes de `tests/meta-vinculo.test.mjs`
passaram no PostgreSQL local. O servidor de teste foi desligado ao final.

A regressão do destinatário e os ensaios de webhook com eventos simulados
passaram. A suíte completa passou em 1.107 de 1.108 casos. A leitura da
primeira página de 400 linhas no teste de 50 mil lançamentos levou 2.205 ms
na suíte completa e 1.726 ms na execução isolada, frente ao limite de
1.600 ms. A segunda medição de desempenho passou nas duas rodadas.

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
   no alias, com acesso da Meta ao endpoint protegido por HMAC. Para executar
   o ensaio interativo, use `.vercel/etapa4-sintetico.mjs` com o ambiente de
   `.vercel/com-ambiente-etapa2.ps1` e o nome do canal. O acesso sintético
   existe apenas na memória do processo.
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
- [Teste do fluxo e do destinatário](../tests/meta-vinculo.test.mjs) e [proteção do banco](../tests/protecao-pg.test.mjs)
- [Etapa 1](ETAPA-1-PROTECAO.md), [etapa 2](ETAPA-2-IA-TELEGRAM.md) e [etapa 3](ETAPA-3-IMPORTACAO-HISTORICA.md)
