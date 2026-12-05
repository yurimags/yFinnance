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

O deploy de teste `dpl_BrkhogPvpbGwGY5jh8LSfC63ow4z` atende
`https://yfinnance-etapa4-teste-142a2a782a0e.vercel.app/api/whatsapp/webhook`.
A Meta aceitou o callback, a inscrição da WABA foi confirmada pela Graph API
e `messages` é o único campo inscrito. A amostra assinada do painel voltou
a passar no deploy atual às 22h20, horário de Brasília. O alias mantém o
cadastro de teste isolado do domínio público.
O adaptador desse deploy corresponde ao blob `494418d7d40da1feee72090762e8ef6659912152`.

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
