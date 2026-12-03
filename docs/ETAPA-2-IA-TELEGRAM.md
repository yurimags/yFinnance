# Etapa 2 — IA e Telegram no yFinnance

## Estado em 03/12/2026

A implementação está na revisão `8e13df9` da branch `codex/yfinnance-etapa-1`, no checkout
`C:/Users/yuri_/.codex/worktrees/yfinnance-etapa-1/financas`. O ADR-0069 está na revisão
`548d7dc`.

A Vercel compilou essa revisão no deploy `dpl_BKeCpE8386v2Za1LufXRN5F9vcDD`. A
função em `gru1` tem 29,17 MB. O candidato está Ready e aguarda promoção para
`yfinnance.vercel.app`. Um candidato anterior da etapa serviu a página inicial
com HTTP 200 e recusou a API com HTTP 503, identificando a migration do registro
pendente. A credencial temporária que a CLI gerou para esse teste foi revogada.

O domínio público continua no deploy `dpl_FvwiY99a59YxL25pk3ixDK6mxoMr`, revisão
`27e98eb`. O domínio respondeu 200 em `/api/saude` e `/api/auth/estado` e
401 em `/api/transacoes` sem sessão. A migration 005 só rodou no Postgres local.
Uma consulta somente leitura em produção, autenticada como `yf_runtime`
sem `BYPASSRLS`, contou 482 de 482 tabelas com RLS forçada e 477 views com
`security_invoker`. Confirmou a ausência da tabela da etapa 2 no registro.
O resguardo de produção segue descrito no [relatório da etapa 1](ETAPA-1-PROTECAO.md).

## Comparação dos provedores

| Opção | Imagem e saída | Condição de uso | Estado da conta |
|---|---|---|---|
| OpenRouter, Gemma 4 26B A4B | A rota grátis aceita imagens. O endpoint gratuito observado, Google AI Studio, não anuncia `structured_outputs`. | A plataforma anuncia 20 req/min e 50 req/dia na faixa gratuita básica. | Painel autenticado no Chrome. Inferência com chave e limites da conta pendentes. |
| OpenRouter, Nemotron 3.5 Super VL | Rota gratuita com imagens e JSON Schema anunciados no catálogo. | O provedor informa registro para segurança e melhoria de produtos. A rota grátis pede que o usuário evite conteúdo confidencial ou pessoal. Candidata apenas para o ensaio sintético. | Inferência autenticada pendente. |
| OpenRouter, Particle-1 | Catálogo e endpoint gratuitos anunciam imagem e JSON Schema. | O catálogo de ZDR mostrou uma rota paga com o mesmo identificador de provedor. A compatibilidade da variante grátis com a política de produção segue sem confirmação. | Inferência autenticada pendente. |
| NVIDIA Build, Nemotron 3 Nano Omni | Endpoint de visão. O catálogo indica ausência de saída estruturada nativa. O ensaio solicita JSON e valida a resposta. | NVIDIA disponibiliza a hospedagem gratuita para prototipagem. O limite específico deve ser lido na conta. | O titular informou que concluiu o login. A ferramenta de navegação encerrou o controle do Chrome ao perder a confirmação da URL. A chave e a inferência na conta ainda precisam de verificação. |
| OCR local em português | Tesseract para imagem e PDF escaneado. Parser existente sobre texto embutido e leitura do OCR. | Processamento no servidor, com dependências empacotadas. | Executado nos quatro casos abaixo e nas duas formas do PDF de fatura. |

Fontes oficiais consultadas em 03/12/2026.
[Limites do OpenRouter](https://openrouter.ai/collections/free-models/),
[rotas ZDR](https://openrouter.ai/api/v1/endpoints/zdr),
[endpoint grátis do Gemma](https://openrouter.ai/api/v1/models/google/gemma-4-26b-a4b-it:free/endpoints),
[Nemotron Super VL no OpenRouter](https://openrouter.ai/nvidia/nemotron-3.5-super-vl:free),
[Particle-1](https://openrouter.ai/particle-ai/particle-1:free),
[Nemotron Nano Omni no NVIDIA Build](https://build.nvidia.com/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning),
[FAQ da NVIDIA](https://docs.api.nvidia.com/nim/docs/product).

A aplicação usa OCR local por padrão. A IA externa exige opção do titular,
`OPENROUTER_API_KEY`, modelo `:free` explícito em `YF_OPENROUTER_MODELO`,
parâmetros obrigatórios, coleta negada e retenção zero. Se a rota falhar ou a
cota acabar, a leitura local segue para revisão. O ensaio de bancada usa
somente imagens sintéticas para medir as rotas gratuitas. Nenhum serviço
pago foi contratado.

### Resultados do OCR local

| Documento | Valor | Data | Estabelecimento | Tempo |
|---|---:|---|---|---:|
| Pix | R$ 28,70 | 03/12/2026 | Padaria Ipê | 617 ms |
| Nota fiscal com subtotal, desconto e troco | R$ 120,90 | 02/12/2026 | Mercado Jequitibá | 763 ms |
| Invoice | R$ 1.209,45 | 01/12/2026 | Oficina Arara | 580 ms |
| Recibo com total encoberto | em branco | 29/11/2026 | Livraria Jatobá | 560 ms |

Foram 12 de 12 campos esperados nessa amostra. O PDF com texto e o PDF
escaneado produziram as mesmas três compras, no total de R$ 134,40.
A reprodução usa `node infra/ensaiar-comprovantes.mjs .vercel/etapa2-fixtures`.
Com as chaves disponíveis no processo a partir de um gerenciador de segredos,
o mesmo comando mede os campos e a latência dos provedores. A execução local
registrou ausência das duas credenciais externas.

## Telegram, gravação e deduplicação

- O titular gera um convite de uso único em **Mais → Telegram**. A entrega
  precisa do segredo do webhook e de um chat privado. O vínculo é revogável.
- Texto, fotos e PDFs abrem prévias em **Lançamentos → Conferir**. Uma fatura
  abre uma revisão com as compras. A pessoa escolhe o cartão e pode alterar,
  remover ou acrescentar itens. Os testes usam Node 24 e arquivos de até 8 MB.
  O OCR de PDF rasteriza até oito páginas. Campos ilegíveis ficam editáveis.
- Com `yf_runtime` sem `BYPASSRLS`, o teste rejeitou convite sem sessão,
  webhook com segredo incorreto, vínculo em grupo e confirmação de outro chat.
  Também verificou RLS forçada na nova tabela, ausência de dados sensíveis
  legíveis no armazenamento físico e bloqueio de leitura cruzada.
- Um texto reenviado como nova mensagem resultou em uma única prévia e em
  um lançamento, mesmo com confirmações simultâneas. Reenvios de foto e PDF
  com os mesmos bytes e novos identificadores mantiveram dois anexos ao todo.
  A deduplicação de texto agrupa o mesmo texto no mesmo dia e chat. Para
  repetir intencionalmente um valor no mesmo dia, informe uma descrição que
  distinga a compra. Imagens reexportadas com bytes diferentes podem gerar
  outra prévia.
- A edição do recibo gravou R$ 29,00. Uma fatura inválida não gravou compras
  nem lote. Duas confirmações simultâneas da fatura válida obtiveram 200 e 409.
  Foram gravados três itens em um lote e R$ 134,60 na fatura após a edição de
  um item. Reenviar a fatura manteve os cinco lançamentos no total.
- O teste de restauração da etapa 1 voltou a passar no Postgres local. A
  varredura de 36 GETs, sete GETs paramétricos e 42 rotas de mutação cobertas
  encontrou zero caminhos absolutos. As rotas novas do assistente foram
  exercitadas no teste dedicado. Os dois casos de desempenho passaram
  isoladamente. A primeira suíte paralela excedeu o limite da busca de 50 mil
  itens em 134 ms e foi executada antes de atualizar a fixture e os portões
  do projeto. A suíte final da revisão candidata passou nos 1.098 testes,
  sem falhas ou casos pulados, em 295,8 segundos.

## Publicação e retomada

1. No gerenciador de segredos, providenciar as credenciais das duas contas para
   o ensaio e o token de um bot do yFinnance. A sessão do Telegram Web no
   Chrome foi confirmada. A Vercel não listava as credenciais do Telegram
   nem do OpenRouter. O teste no chat privado real segue pendente.
2. Executar o ensaio autenticado com os quatro comprovantes. Confirmar uma
   rota compatível com preço zero, saída estruturada e retenção zero antes
   de definir o modelo de produção. Até essa confirmação, o padrão é OCR.
3. Configurar `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` e
   `TELEGRAM_WEBHOOK_SECRET` na Vercel. O comando `getMe` precisa confirmar
   o nome do bot. Usar um segredo aleatório diferente do token. Consultar
   `getWebhookInfo` antes de registrar o webhook para preservar qualquer
   integração existente. A URL é
   `https://yfinnance.vercel.app/api/telegram/webhook`. O `secret_token`
   do registro deve coincidir com a variável da Vercel. Inscrever
   `message` e `callback_query` e manter a fila existente.
4. Preparar um candidato com as novas variáveis e sem promoção automática.
   Confirmar o alvo Supabase `qogpfhaeqlgznkrwanjl`, o papel `yf_runtime`
   da aplicação e a conexão autenticada de sessão para migração. Criar um
   resguardo cifrado atual do registro, seguindo a etapa 1. Aplicar
   `005-telegram-vinculos.sql` pelo executor `prepararRegistro` com
   `antesDeAplicar` gerando backup. Nenhum schema de cliente recebe DDL
   nesta etapa. Coordenar a aplicação e a promoção porque o código anterior
   rejeita o histórico com uma migration que desconhece. Verificar a nova
   tabela, a view, as políticas e o total de tabelas protegidas após o corte.
5. Testar no chat real, em conta sintética, o vínculo, texto, foto, PDFs,
   edição, lote, confirmação e reenvios. Conferir os lançamentos e a fatura
   no app. Registrar quais casos passaram e guardar somente evidências
   sintéticas.

Para reverter, priorizar um deploy com o mesmo histórico de migrations e o
bot desativado. Uma reversão a `27e98eb` exige coordenar o retorno do
registro ao histórico anterior. Resguardar os vínculos, desligar o webhook
e testar em banco isolado a remoção somente dos objetos e da entrada de
histórico da migration 005. Preservar as escritas financeiras e os
resguardos da etapa 1.

## Arquivos

- Contrato e etapas em `C:/financas/PROMPT-YFINNANCE-BANCO-BOTS-OPEN-FINANCE.md`.
- [Migration de vínculo](../src/migrations-pg/registro/005-telegram-vinculos.sql)
- [Webhook](../src/http/api.mjs), [vínculo](../src/dominio/telegram-vinculo.mjs) e
  [confirmação](../src/dominio/entrada.mjs)
- [Leitura de documentos](../src/dominio/comprovantes.mjs) e [OCR](../src/integracoes/ocr.mjs)
- [Ensaio reproduzível](../infra/ensaiar-comprovantes.mjs) e [teste de regressão](../tests/telegram-vinculo.test.mjs)
