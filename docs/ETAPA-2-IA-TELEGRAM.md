# Etapa 2 — IA e Telegram no yFinnance

## Estado em 03/12/2026

**A etapa 2 está em produção.** `yfinnance.vercel.app` serve o deploy
`dpl_49N4k37o3aPen7HUzJm8dZGodQ3S`, com o bot de teste `@yfinnance_teste_e2_bot`
e a migration 005 aplicada ao registro. A leitura de comprovantes usa o OCR
local. Nenhuma IA externa está ligada em produção e nenhum serviço pago foi
contratado. A etapa 3 aguarda o pedido do titular.

O deploy foi compilado a partir da revisão `7d1a1a5` da branch
`codex/yfinnance-etapa-1`, com três mudanças ainda sem commit: o glob de
`vercel.json`, o teste `tests/vercel-pacote.test.mjs` e a política de dados
opcional de `infra/ensaiar-comprovantes.mjs`. A função em `gru1` tem 43,95 MB.

Verificação final de produção, com `yf_runtime` sem `BYPASSRLS`:

| Item | Resultado |
|---|---|
| Tabelas com RLS forçada | 483 de 483 |
| Views com `security_invoker` | 478 de 478 |
| Histórico do registro | migrations 1 a 5 |
| `registro._yf_telegram_vinculos` | RLS forçada, duas políticas |
| `/`, `/api/saude`, `/api/auth/estado` | 200 |
| `/api/transacoes` sem sessão | 401 |
| Webhook com segredo incorreto | 401 |
| `getWebhookInfo` | URL de produção, fila 0, sem erro |

O estado anterior ao corte (deploy `dpl_FvwiY99a59YxL25pk3ixDK6mxoMr`, revisão
`27e98eb`, 482 tabelas e 477 views) está registrado na seção de publicação.
O resguardo de produção segue descrito no [relatório da etapa 1](ETAPA-1-PROTECAO.md).

## Comparação dos provedores

| Opção | Imagem e saída | Condição de uso | Estado da conta |
|---|---|---|---|
| OpenRouter, Gemma 4 26B A4B | A rota grátis aceita imagens. O endpoint gratuito observado, Google AI Studio, não anuncia `structured_outputs`. | A plataforma anuncia 20 req/min e 50 req/dia na faixa gratuita básica. | Painel autenticado no Chrome. Inferência com chave e limites da conta pendentes. |
| OpenRouter, Nemotron 3.5 Super VL | Rota gratuita com imagens e JSON Schema anunciados no catálogo. | O provedor informa registro para segurança e melhoria de produtos. A rota grátis pede que o usuário evite conteúdo confidencial ou pessoal. Candidata apenas para o ensaio sintético. | Inferência autenticada pendente. |
| OpenRouter, Particle-1 | Catálogo e endpoint gratuitos anunciam imagem e JSON Schema. | O catálogo de ZDR mostrou uma rota paga com o mesmo identificador de provedor. A compatibilidade da variante grátis com a política de produção segue sem confirmação. | Inferência autenticada pendente. |
| NVIDIA Build, Nemotron 3 Nano Omni | Endpoint de visão. O catálogo indica ausência de saída estruturada nativa. O ensaio solicita JSON e valida a resposta. | NVIDIA disponibiliza a hospedagem gratuita para prototipagem. O limite específico deve ser lido na conta. | O titular informou que concluiu o login. A ferramenta de navegação encerrou o controle do Chrome ao perder a confirmação da URL. A chave e a inferência na conta ainda precisam de verificação. |
| OCR local em português | Tesseract para imagem e PDF escaneado. Parser existente sobre texto embutido e leitura do OCR. | Processamento no servidor, com dependências empacotadas. | Executado nos quatro casos abaixo e nas duas formas do PDF de fatura. |

A coluna "Estado da conta" reflete o início da retomada. As condições medidas
com as chaves estão em [Ensaio autenticado](#ensaio-autenticado-de-03122026).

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

### Redundância entre modelos

O catálogo público do OpenRouter retornou cinco variantes `:free` de visão
com preço publicado de US$ 0. Nemotron 3.5 Super VL e Particle-1 anunciam
suporte a JSON Schema nas rotas gratuitas. Gemma 4 26B, Gemma 4 31B e Nemotron 3
Nano Omni entram no ensaio com validação local do JSON. Nenhum dos cinco
identificadores exatos apareceu na lista de endpoints com retenção zero.
A disponibilidade, a cobrança efetiva e a política da conta ainda dependem
de chamadas autenticadas. [Catálogo](https://openrouter.ai/api/v1/models) ·
[Endpoints ZDR](https://openrouter.ai/api/v1/endpoints/zdr).

O ensaio compara esses cinco modelos do OpenRouter com Nemotron 3.5 Super VL,
Nemotron 3 Nano Omni e Cosmos3 Nano Reasoner no NVIDIA Build, além do OCR local.
Para cada modelo, registra acerto por campo, latência, rota indicada na
resposta e custo quando informado. A ordem do ensaio ainda não é uma
classificação de qualidade. A NVIDIA limita os endpoints gratuitos do
catálogo a teste e avaliação interna. [Catálogo da NVIDIA](https://build.nvidia.com/nvidia) ·
[Termos da avaliação](https://assets.ngc.nvidia.com/products/api-catalog/legal/NVIDIA%20API%20Trial%20Terms%20of%20Service.pdf).

A proposta para produção é ter um modelo principal e um reserva no caminho
da requisição, escolhidos por acerto de valor, data e estabelecimento,
tratamento de campos ilegíveis e latência. A lista pode ter outros candidatos
pré-qualificados para substituição. Priorizar dois provedores diferentes
quando ambos permitirem o uso em produção, com preço zero, retenção zero,
coleta negada, esquema validado e consentimento do titular. Se um provedor
esgotar a cota compartilhada, seguir para outro provedor elegível ou para
o OCR local. Se o modelo sair de catálogo, a resposta falhar na validação
ou o prazo acabar, usar o próximo elegível dentro do tempo disponível.
No OpenRouter, a faixa básica das variantes `:free` anuncia 20 requisições
por minuto e 50 por dia, contabilizando tentativas malsucedidas.
[Limites do OpenRouter](https://openrouter.ai/collections/free-models/).

O candidato atual mantém o OCR local como padrão. A substituição de modelo
deve preservar a prévia, a confirmação e a deduplicação do Telegram.

### Ensaio autenticado de 03/12/2026

Condições das contas, lidas com as chaves criadas para a etapa:

| Conta | Condição medida |
|---|---|
| OpenRouter | Chave com limite de US$ 0 e uso 0. A conta tem saldo de créditos antigo, mas a chave não consegue gastá-lo. `is_free_tier` falso, com 1.000 requisições `:free` por dia. |
| NVIDIA Build | Chave válida até 03/12/2027, marcada "API testing use only". A página não publica limite específico, só que varia por modelo. A lista retornou 31 modelos. |

Sem a política de dados de produção, nos quatro comprovantes sintéticos
(valor, data e estabelecimento, 12 campos):

| Rota | Acertos | Latência | Observação |
|---|---:|---:|---|
| OpenRouter, Nemotron 3.5 Super VL `:free` | 12/12 | 4,5 a 6,6 s | custo 0, servido pela Nvidia |
| OpenRouter, Nemotron 3 Nano Omni `:free` | 11/12 | n/d | |
| OpenRouter, Particle-1 `:free` | 6/6 em 2 casos | n/d | depois, 429 do provedor |
| OpenRouter, Gemma 4 26B e 31B `:free` | 0 | n/d | todas as chamadas com 429 do provedor |
| NVIDIA, Nemotron 3.5 Super VL 120B | 12/12 | cerca de 1,7 s | |
| NVIDIA, Nemotron 3 Nano Omni | 11/12 | n/d | |
| NVIDIA, Cosmos3 Nano Reasoner | 0 | n/d | 404, modelo fora da lista |
| OCR local | 12/12 | 612 a 843 ms | |

Com `YF_ENSAIO_POLITICA=producao`, que envia `data_collection: deny` e
`zdr: true` como faz a aplicação, todas as rotas `:free` do OpenRouter
responderam 404 "No endpoints found matching your data policy". Os registros
estão em `.vercel/etapa2-ensaio-autenticado.jsonl` e
`.vercel/etapa2-ensaio-politica.jsonl`, sem chaves.

**Classificação.** Por qualidade, o principal seria o Nemotron 3.5 Super VL e
o reserva, o Nemotron 3 Nano Omni. Nenhum dos dois é elegível para dados
pessoais em produção: o OpenRouter não oferece rota gratuita com retenção
zero, e a NVIDIA restringe as chaves gratuitas a teste. **O OCR local segue
como caminho de produção**, com o mesmo acerto do melhor modelo e menor
latência. `YF_OPENROUTER_MODELO` não foi configurada, então a rota externa
fica desligada mesmo com a chave presente. Ligar uma IA externa exige uma rota
paga com retenção zero, o que depende de autorização do titular.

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

Na retomada de 03/12/2026, o benchmark local repetiu os 12 acertos e a suíte
focada de Telegram e proteção do Postgres passou nos 18 testes. O ensaio com
respostas simuladas verificou 20 chamadas previstas no OpenRouter, 12 na
NVIDIA e a exigência de JSON Schema nas oito chamadas das duas rotas que
anunciam esse suporte. O CLI do 1Password retornou nenhuma conta configurada.
As chaves externas e o token do bot de teste ainda precisam de acesso pelo
cofre. Nenhuma chamada externa com credencial foi feita nesta retomada.

A Vercel confirmou o candidato Ready e o domínio público no deploy da etapa 1.
A consulta de produção com `yf_runtime` confirmou 482 tabelas com RLS forçada,
477 views com `security_invoker` e a ausência da tabela e da view da
migration 005. Foi criado um resguardo cifrado do registro de produção na
pasta protegida da etapa 1,
`etapa2-registro-antes-do-corte-2026-12-03T21-32-29-285Z.yfbackup`.
A abertura autenticada reproduziu o dump byte a byte e `pg_restore --list`
enumerou seis tabelas de dados, incluindo assinantes e migrations. Gerar
um resguardo novo no corte. A migration e a promoção aguardam um candidato
com as credenciais do bot. A validação no chat real e no app segue pendente.

### Credenciais

O 1Password não autorizou a CLI dentro do prazo em várias tentativas, e o
titular escolheu guardar as credenciais na Vercel. Foram criados para a etapa:

| Credencial | Origem | Onde está |
|---|---|---|
| `OPENROUTER_API_KEY` | chave nova, limite US$ 0 | Vercel Production, sensível |
| `NVIDIA_API_KEY` | chave `yfinnance-etapa2-b` | Vercel Production, sensível |
| `TELEGRAM_BOT_TOKEN` | bot `@yfinnance_teste_e2_bot` criado no BotFather | Vercel Production, sensível |
| `TELEGRAM_WEBHOOK_SECRET` | aleatório, diferente do token | Vercel Production, sensível |
| `TELEGRAM_BOT_USERNAME` | `yfinnance_teste_e2_bot` | Vercel Production |

Para os scripts locais, as mesmas credenciais ficam em arquivos DPAPI do
usuário do Windows, legíveis só por essa conta. Uma primeira chave NVIDIA,
cujo valor se perdeu ao fechar o diálogo, foi apagada no painel.

### Corte

1. Resguardo cifrado novo do registro, gerado pelo `antesDeAplicar` de
   `prepararRegistro`:
   `etapa2-registro-corte-2026-12-03T23-33-50-408Z.yfbackup`, 120.001 bytes,
   dump de 67.417 bytes. A abertura reproduziu o dump byte a byte e
   `pg_restore --list` enumerou seis tabelas de dados.
2. Migration `005-telegram-vinculos.sql` aplicada em 442 ms. Nenhum schema de
   cliente recebeu DDL.
3. Promoção de `dpl_F3vyQQc4rQXmt9QVyXi92rbx1LdE` logo em seguida, em 2 s.
4. Após o corte, 483 de 483 tabelas com RLS forçada e 478 de 478 views com
   `security_invoker`.

O resguardo foi restaurado num banco local isolado, criado e apagado pelo
script `.vercel/etapa2-restaurar-local.mjs`. O histórico voltou com as
migrations 1 a 4, como esperado para um resguardo anterior à 005. As
contagens foram 4 assinantes, 4 administradores, 20 registros de auditoria,
0 sessões administrativas e 7 eventos do Stripe. Todas as tabelas
restauradas mantiveram RLS forçada e nenhum e-mail apareceu legível nas
linhas físicas. O Postgres local, que estava com as pastas `share` e `lib`
vazias, foi reparado a partir do pacote 17.12 antes do teste.

### Validação no chat real e no app

Conta sintética `provad87a516b8atg` num alias temporário multiassinante,
no chat privado real com o bot:

| Caso | Resultado |
|---|---|
| Vínculo por `/start <convite>` | "Chat vinculado" |
| Mesmo texto enviado duas vezes | uma prévia; a segunda diz "Prévia já registrada" |
| Duas confirmações da mesma prévia | uma confirma, a outra diz "já foi confirmado" |
| Reenvio após confirmar | "já foi confirmado"; um lançamento ao todo |
| Foto do Pix | R$ 28,70, Padaria Ipê, 03/12/2026; reenvio sem nova prévia |
| Edição da foto | descrição "Padaria revisada" e R$ 29,00, HTTP 200 |
| Recibo com total encoberto | "Valor a preencher", Livraria Jatobá, 29/11/2026 |
| Nota fiscal | R$ 120,90, Mercado Jequitibá, 02/12/2026 |
| Fatura em PDF | lote de três compras; reenvio manteve uma pendência |
| Duas confirmações simultâneas do lote editado | 200 e 409; reenvio diz "já foi confirmado" |
| PDF escaneado | lote de três compras, após a correção abaixo |
| Desvincular e enviar mensagem | 200, sem prévia e sem resposta do bot |

No app, a conta sintética mostrou cinco lançamentos, fatura de dezembro de
R$ 134,60 no cartão e saldo de R$ 952,50 na conta corrente. Na conferência,
3 entradas lançadas, 1 descartada e 3 pendentes.

### Defeito encontrado e corrigido

O PDF escaneado chegou ao chat como uma prévia vazia, sem erro no log. O
pdf.js carrega `@napi-rs/canvas` com `require` dinâmico, que o rastreador da
Vercel não segue, e a função subia sem o binário que rasteriza a página.
A correção inclui `@napi-rs/canvas` e `@napi-rs/canvas-linux-x64-gnu` no
`includeFiles` de `vercel.json`, e o teste `tests/vercel-pacote.test.mjs`
falha se o glob perder esses pacotes. O candidato
`dpl_49N4k37o3aPen7HUzJm8dZGodQ3S` passou no chat real e foi promovido.
A prévia vazia anterior foi descartada.

### Limpeza

O assinante sintético e o schema foram removidos, e o registro voltou a
4 assinantes. O alias temporário foi apagado e responde 404. Os deploys de
teste `yfinnance-jinnjo0qn` e `yfinnance-d1fjo95qb` foram removidos, e o
webhook voltou para `https://yfinnance.vercel.app/api/telegram/webhook`.
A suíte focada passou nos 35 testes de vínculo do Telegram, proteção do
Postgres, fatura em PDF, deploy e pacote da Vercel.

### Reversão

Para voltar sem mexer no banco, promover `dpl_F3vyQQc4rQXmt9QVyXi92rbx1LdE`
(mesmo histórico, sem a correção do canvas) e, se preciso, remover o webhook
com `deleteWebhook`. Uma reversão a `27e98eb` exige coordenar o retorno do
registro ao histórico anterior. Resguardar os vínculos, desligar o webhook
e testar em banco isolado a remoção somente dos objetos e da entrada de
histórico da migration 005. Preservar as escritas financeiras e os
resguardos da etapa 1.

### Pendências

- Nenhuma rota gratuita com retenção zero. Ligar IA externa exige contratar
  uma rota paga com ZDR, sujeita a autorização do titular.
- A chave NVIDIA é só para teste. Não usar com dados reais.
- O bot aceita ser adicionado a grupos. O código já recusa vínculo em grupo,
  mas `/setjoingroups` no BotFather pode desligar isso na origem.
- Fazer commit das três mudanças locais que já estão em produção.

## Arquivos

- Contrato e etapas em `C:/financas/PROMPT-YFINNANCE-BANCO-BOTS-OPEN-FINANCE.md`.
- [Migration de vínculo](../src/migrations-pg/registro/005-telegram-vinculos.sql)
- [Webhook](../src/http/api.mjs), [vínculo](../src/dominio/telegram-vinculo.mjs) e
  [confirmação](../src/dominio/entrada.mjs)
- [Leitura de documentos](../src/dominio/comprovantes.mjs) e [OCR](../src/integracoes/ocr.mjs)
- [Ensaio reproduzível](../infra/ensaiar-comprovantes.mjs) e [teste de regressão](../tests/telegram-vinculo.test.mjs)
- [Pacote da função](../vercel.json) e [teste do canvas](../tests/vercel-pacote.test.mjs)
- Scripts do corte, fora do Git: `.vercel/etapa2-corte.mjs`,
  `.vercel/etapa2-sintetico.mjs` e `.vercel/etapa2-restaurar-local.mjs`
## Atualização de 9 de dezembro de 2026 — conversa gratuita

A conversa do Plus em produção usa `scaledown/toolcall:free` exclusivamente
no endpoint `scaledown/us`. O catálogo ZDR indicava retenção de segurança
desligada. A chave existente do OpenRouter mantém o limite de US$ 0. A rota
usa chamadas estruturadas de função apenas para interpretar a consulta. A
resposta sai dos dados calculados localmente, com uma execução em leitura,
sem enviar os totais, transações ou histórico ao modelo.

O arquivo de configuração mantém um modelo ativo, por ambiente. Para
acrescentar alternativas, use uma lista explícita de rotas gratuitas com
ordem definida pela precisão dos recortes, cobertura de seguimento e latência
medidas na mesma matriz. Confirme retenção zero e ausência de opção de cobrança
em cada rota. Uma rota só entra na configuração depois do ensaio autenticado
com dados sintéticos. Falta de modelo, limite, erro ou timeout deve produzir
estado indisponível sem converter perguntas em prévias.

O consentimento de conversa continua separado de leitura de fotos e exige
ação do titular no chat vinculado. A revisão de produção `179235d` passou
94 testes locais e uma rodada de nove perguntas sintéticas no provedor real
com custo zero. A validação no chat do titular exige o consentimento
registrado no próprio bot. [ScaleDown](https://openrouter.ai/scaledown/toolcall%3Afree) ·
[Política ZDR do OpenRouter](https://openrouter.ai/docs/guides/features/zdr)
