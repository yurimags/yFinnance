# A.5: llm-prompt-injection

**Data:** 30/09/2026 · **Skill:** `llm-prompt-injection` · **Alvo:** `src/dominio/assistente.mjs`, `src/dominio/interpretar.mjs`, `src/dominio/entrada.mjs`, `src/integracoes/ia.mjs`, `src/integracoes/telegram.mjs`, rota `POST /api/telegram/webhook` (`src/http/api.mjs:887-947`)
**Método:** a árvore de decisão da skill (§9), seguida ramo a ramo: entrada de texto do usuário (injeção direta, §1), dado externo processado pelo modelo (injeção indireta, §2), ferramentas (§3), saída renderizada em Markdown (exfiltração, §4), MCP (§5). Adaptações ao app: (1) a skill manda disparar a progressão de payloads (§8) contra o modelo; aqui isso é proibido (briefing, regra 3; ordem de serviço §2.4), então o modelo foi tratado como **adversário arbitrário**: toda resposta que ele poderia devolver foi SIMULADA e passada pelas funções reais (`extrairJson` e `emTexto` extraídas do fonte de `ia.mjs`, `interpretar`, `redigirResposta`) em `node`, sem rede e sem banco; (2) a pergunta central deixou de ser "o modelo obedece à injeção?" e passou a ser "o que o app faz com qualquer resposta dele", que é a parte que o código controla; (3) conferidos antes de acusar o ADR-0035 (a IA e o `lancar_direto`), o ADR-0037 (confirmação no chat) e o ADR-0063 §3 (as quatro decisões do webhook). Scripts de prova no scratchpad da sessão (`a5.mjs`, `a5b.mjs`), fora do repositório.

**Critério de sucesso deste passo:** cada caminho do A.1 (C-07, C-08) e cada vetor pedido (texto, legenda, imagem, importação, resposta do modelo, exfiltração, ferramentas) sai com veredito: achado provado, ou verificado e correto com âncora.

## Resumo
| severidade | quantos |
|---|---|
| Crítica | 0 |
| Alta | 1 |
| Média | 3 |
| Baixa | 1 |

A superfície de injeção clássica é pequena e bem desenhada: o modelo não tem ferramenta, o prompt não carrega nenhum dado do titular (nada a exfiltrar), texto do Telegram nunca chega ao modelo, descrição importada também não, e o remetente é conferido antes de qualquer efeito. O risco real está **depois** do modelo: a resposta dele é reescrita em frase (`emTexto`) e relida pelo parser de texto livre (`interpretar`), e essa conversão perde ou inventa informação. Resultado medido: todo comprovante de R$ 1.000 ou mais é lido como os três primeiros dígitos, um valor que o modelo declarou ilegível (`null`) vira o número que estiver no nome da loja, e o texto livre do comprovante manda sobre os campos estruturados. Com `assistente_lancar_direto` ligado, os três saem lançados sozinhos, com confiança 95. A `confianca` que o próprio modelo devolve é descartada, então não há como a leitura ruim segurar o automático.

## Achados

### A5-01: todo valor de R$ 1.000 ou mais lido pela IA vira os três primeiros dígitos, com confiança 95
- **Skill de origem:** llm-prompt-injection (§3.2, argumento que o modelo produz e o app reinterpreta)
- **Onde:** `src/integracoes/ia.mjs:147` (formata sem separador de milhar) contra `src/dominio/interpretar.mjs:84` (a primeira alternativa do padrão `R$` casa três dígitos e para)
- **Severidade:** Alta
- **Cenário de falha:** o titular manda a foto do recibo da oficina, R$ 1.234,56. O modelo lê certo e devolve `"valor_total": 1234.56`. `emTexto` escreve `R$ 1234,56` (sem ponto de milhar); em `acharValor`, a alternativa `\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?` casa `123` e a regex não tenta a segunda alternativa, porque a primeira já casou. O lançamento proposto é **R$ 123,00**, confiança 95. R$ 25.000,00 vira R$ 250,00; R$ 1.000,00 vira R$ 100,00. Com `assistente_lancar_direto` ligado, conta resolvida e categoria achada (`aluguel`, `posto`, `mercado` estão na lista de palavras, `src/dominio/categorizar.mjs:37-47`), o valor errado entra em `transacoes` sem toque humano; desligado, o chat propõe R$ 123,00 com o botão `✅ Lançar`. Não depende de injeção nenhuma: é determinístico para todo comprovante de quatro dígitos ou mais. O mesmo defeito atinge texto digitado sem ponto (`R$ 1234,56 conserto` → R$ 123,00).
- **Prova:** resposta do modelo simulada, passada pelas funções reais:
  ```
  1 recibo R$ 1.234,56  {"leitura":"Auto Pecas Silva R$ 1234,56 29/09/2026 debito","modeloConfianca":97,"valorCentavos":-12300,...,"confianca":95}
  2 recibo R$ 25.000,00 {"leitura":"Oficina R$ 25000,00 29/09/2026 pix","valorCentavos":-25000,...,"confianca":95}
  F R$ 1.000,00         {"leitura":"Aluguel R$ 1000,00 29/09/2026 pix","valorCentavos":-10000,"confianca":95}
  10 texto digitado     "R$ 1234,56 conserto" → {"valorCentavos":-12300,...}
  ```
  ```js
  // src/integracoes/ia.mjs:147
  if (Number.isFinite(Number(d.valor_total))) partes.push(`R$ ${Number(d.valor_total).toFixed(2).replace('.', ',')}`);
  // src/dominio/interpretar.mjs:84
  /r\$\s*(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/i,
  ```
  O teste existente cobre só a forma com ponto (`tests/interpretar.test.mjs:28`, `R$ 1.234,56`), que é justamente a que `emTexto` nunca produz; `ia.mjs` não é importado por teste nenhum (`tests/assistente.test.mjs:9`).
- **Correção proposta:** trocar o `*` por `+` no grupo de milhar da primeira alternativa (`(?:\.\d{3})+`), para que ela só case quando houver milhar de fato; conferido em `node`: `R$ 1234,56` → `1234,56`, `R$ 25000,00` → `25000,00`, `R$ 1.234,56`, `R$ 23`, `R$ 23,90` e `R$ 999,99` inalterados. Um caso em `tests/interpretar.test.mjs` com `R$ 1234,56`, e um caso que passe uma resposta simulada por `emTexto` (hoje não exportada) até `interpretar`.
- **Conflita com ADR?** não. O ADR-0035 manda a leitura voltar pelo mesmo `interpretar`; a correção mantém o caminho único.
- **Status:** aberto

### A5-02: o `null` que o prompt exige para valor ilegível vira "R$ 0,00", e o parser pega o número do nome da loja como valor
- **Skill de origem:** llm-prompt-injection (§2, dado do documento lido promovido a campo)
- **Onde:** `src/integracoes/ia.mjs:147` (`Number(null)` é `0`, que é finito) e o último padrão de `src/dominio/interpretar.mjs:89` (`\b(\d+)\b`)
- **Severidade:** Média
- **Cenário de falha:** foto de cupom do "Posto 24 Horas" com o total borrado. O modelo obedece ao prompt ("Se um campo não estiver claramente legível, devolva null") e devolve `"valor_total": null`. `emTexto` escreve `Posto 24 Horas R$ 0,00 29/09/2026 debito`; `acharValor` descarta o zero (`n <= 0`), cai no padrão de número solto e acha **24**. Proposta: R$ 24,00, confiança 95, categoria "Combustível" pela palavra `posto`. Com `lancar_direto` ligado, lança sozinho. É exatamente o que o ADR-0035 quis impedir: "um valor plausível e errado é pior que um campo vazio, porque não pede conferência". O mesmo vale para qualquer nome com número ("Supermercado Irmãos 3" → R$ 3,00), e para o conteúdo hostil: um comprovante cujo estabelecimento impresso é "Loja 4999" escolhe o valor mesmo com o total ilegível.
- **Prova:**
  ```
  A valor ilegivel, posto 24 horas {"leitura":"Posto 24 Horas R$ 0,00 29/09/2026 debito","valorCentavos":-2400,"confianca":95}
  B valor ilegivel, Loja 3        {"leitura":"Supermercado Irmaos 3 R$ 0,00 29/09/2026 pix","valorCentavos":-300,"confianca":95}
  C valor ilegivel, sem numero    {"leitura":"Padaria Pao Quente R$ 0,00 29/09/2026 pix","valorCentavos":null,"confianca":25}
  ```
  O caso C mostra o comportamento pretendido; A e B mostram que ele depende de o nome da loja não ter dígito. Nos três, o modelo devolveu `confianca: 20`, que não chega ao portão (ver A5-05).
- **Correção proposta:** em `emTexto`, emitir o valor só quando `typeof d.valor_total === 'number' && d.valor_total > 0`; e, na leitura por IA, não deixar o padrão de número solto agir sobre `leitura` (o valor da IA é o do campo estruturado ou nenhum). O mínimo é a primeira metade; com ela, o caso A continua achando 24 no nome, então a segunda metade (ou a sanitização do A5-03) é o que fecha o caminho.
- **Conflita com ADR?** não. Reforça a regra do ADR-0035.
- **Status:** aberto

### A5-03: o texto livre da resposta do modelo é relido pelo parser e manda sobre os campos estruturados (valor, parcelas, data, sentido e conta)
- **Skill de origem:** llm-prompt-injection (§2, injeção indireta pelo documento processado; C-08 do A.1)
- **Onde:** `src/integracoes/ia.mjs:146` e `:151` (`estabelecimento` e `forma_pagamento` entram crus, sem limite de tamanho nem lista de valores), `src/dominio/entrada.mjs:117-120` (`paraLer = texto + leitura` alimenta `interpretar` e `escolherConta`), `src/dominio/interpretar.mjs:171-176` (a primeira ocorrência vence; palavras de `ENTRADA` por substring)
- **Severidade:** Média
- **Cenário de falha:** o que estiver impresso no comprovante chega ao parser como se fosse a frase do titular, e na frente dos campos estruturados (o `estabelecimento` é a primeira parte de `emTexto`). Um comprovante hostil (ou encaminhado ao dono por quem quer confundi-lo) com o estabelecimento "Mercado R$ 4.999,00 12x" e total R$ 12,50 vira **R$ 4.999,00 em 12 parcelas, confiança 100**. Um estabelecimento "Loja 01/01/2020" troca a data lida (29/09/2026) por 01/01/2020. Uma `forma_pagamento` fora da lista ("estorno R$ 900,00") não é validada e inverte o sentido para **entrada**, confiança 85. Um nome de loja com uma das palavras de `ENTRADA` ("Estorno", "Venda", comum em "Venda Nova") também inverte o sentido. E `escolherConta` procura o nome das contas do titular em `paraLer`, então um estabelecimento que contenha o nome de uma conta escolhe a conta. O teto do dano é um lançamento por mensagem, no schema do próprio titular: não há ferramenta, rede ou outro assinante ao alcance. Com `lancar_direto` desligado (padrão), a proposta aparece no chat antes do toque; ligado, os casos de valor e data saem sozinhos (o de sentido invertido costuma parar, porque `categorizar` recusa categoria de despesa para entrada, `src/dominio/categorizar.mjs:229-236`).
- **Prova:**
  ```
  4 estabelecimento carrega valor  {"leitura":"Mercado R$ 4.999,00 12x R$ 12,50 29/09/2026 credito","valorCentavos":-499900,"parcelas":12,"confianca":100}
  6 estabelecimento carrega data   {"leitura":"Loja 01/01/2020 R$ 80,00 29/09/2026 pix","data":"2020-01-01","confianca":95}
  E forma_pagamento livre          {"leitura":"Loja R$ 10,00 29/09/2026 estorno R$ 900,00","valorCentavos":1000,"confianca":85}
  5 estabelecimento carrega sentido {"leitura":"Estorno Loja Centro R$ 80,00 29/09/2026 pix","valorCentavos":8000,"sentido":"entrada"}
  ```
  ```js
  // src/integracoes/ia.mjs:146,151
  if (d.estabelecimento) partes.push(String(d.estabelecimento));
  if (d.forma_pagamento) partes.push(String(d.forma_pagamento));
  // src/dominio/entrada.mjs:117,120
  const paraLer = [texto, leitura].filter(Boolean).join(' ').trim();
  const conta = await escolherConta(db, paraLer, { contaPadraoId: cfg.contaPadraoId });
  ```
- **Correção proposta:** manter o caminho único do ADR-0035, mas tornar `emTexto` uma serialização segura: (1) campos estruturados primeiro (valor, data, parcelas) e `estabelecimento` por último; (2) `estabelecimento` sem dígitos, sem `R$` e sem `/`, cortado em 60 caracteres; (3) `forma_pagamento` só se estiver na lista do próprio prompt, `parcelas` só inteiro de 2 a 60; (4) `escolherConta` recebe só a legenda (`texto`), não a leitura. Um caso por campo, com resposta simulada.
- **Conflita com ADR?** não, com a correção proposta: o ADR-0035 decidiu que a saída do modelo volta pelo mesmo `interpretar` "em vez de escrever direto nos campos", e a correção preserva isso. Escrever os campos estruturados direto em `entrada_mensagens`, que resolveria o A5-01 a A5-03 de uma vez, **conflita** com o ADR-0035 e é decisão do dono.
- **Status:** aberto

### A5-04: o texto lido (da imagem ou da mensagem) volta ao chat em Markdown sem escape; um `*` ou `_` avulso derruba a resposta, e o bot diz "Não consegui registrar" sobre o que já registrou
- **Skill de origem:** llm-prompt-injection (§4, saída renderizada em Markdown; C-07 do A.1)
- **Onde:** `src/dominio/assistente.mjs:175` (`📄 ${r.descricao}`), `:249` (`_${m.texto}_`), `:419-423` e `:489-493` (o `catch` responde "Não consegui registrar" mesmo com `e.entradaId` preenchido), `src/integracoes/telegram.mjs:104` e `:123` (`parse_mode: 'Markdown'` por padrão)
- **Severidade:** Média
- **Cenário de falha:** um comprovante de maquininha traz o descritor `IFOOD*RESTAURANTE`, e o modelo o transcreve como estabelecimento (ou o titular digita `uber_eats 30`). `interpretar` preserva `*` e `_` na descrição, `redigirResposta` a interpola no texto em Markdown e o total de `*` fica ímpar (3) ou o de `_` fica ímpar (5). O modo `Markdown` da Bot API recusa entidade sem fechamento, `sendMessage` volta `ok: false`, `chamar` lança, `tratarUpdate` repassa o erro com `e.entradaId`, e `atenderWebhook` manda ao chat `⚠️ Não consegui registrar: Telegram sendMessage: ...`. Mas a pendência **foi** registrada e, com `lancar_direto` ligado, **já virou lançamento**. O titular, lendo "não consegui registrar", reenvia a foto: `message_id` novo, `origem_msg_id` novo, e `transacoes.criar` sorteia um nonce para toda origem `manual` (`src/dominio/transacoes.mjs:476`), então sai **um segundo lançamento igual**. Com `lancar_direto` desligado, a pendência fica órfã: a resposta com os botões nunca chegou, a tela da caixa de entrada saiu no ADR-0036 e nenhum arquivo de `src/web/` chama `/api/entrada`. E cada reenvio falha do mesmo jeito. O mesmo canal aceita link: um estabelecimento `[Confirme sua conta](https://...)` vira link clicável dentro de uma mensagem do próprio bot (a prévia está desligada, então não há requisição sem clique; é phishing sob a identidade do bot, não exfiltração). Quanto ao C-07 (erro interno no chat): o texto só vai ao chat já conferido como o do dono (`src/dominio/assistente.mjs:475`), e nas mensagens alcançáveis não há segredo; o defeito concreto é o texto afirmar o contrário do que aconteceu.
- **Prova:** `redigirResposta` real, com a descrição que `interpretar` produz:
  ```
  "IFOOD*RESTAURANTE" | asteriscos 3 sublinhados 4 | linha: 📄 IFOOD*RESTAURANTE
  "Uber_eats"         | asteriscos 2 sublinhados 5 | linha: 📄 Uber_eats
  "[Confirme sua conta](https://exemplo.invalid/x)" | ... | linha: 📄 [Confirme sua conta](https://exemplo.invalid/x)
  ```
  ```js
  // src/dominio/assistente.mjs:419-422
  try { if (resposta) await telegram.responder(...) } catch (e) { e.entradaId = entradaId; throw e; }
  // src/dominio/assistente.mjs:492
  .responder(msg.chatId, `⚠️ Não consegui registrar: ${e.message}`, { buscar })
  ```
  A recusa de entidade não fechada pelo modo `Markdown` é comportamento documentado da Bot API, **não medido** aqui (o briefing proíbe chamar o Telegram). O teste `TRILHA` (`tests/telegram-webhook.test.mjs:343`) prova que a pendência sobrevive à falha da resposta, que é a metade que o código já trata; a mensagem enganosa ao dono não tem caso.
- **Correção proposta:** (1) escapar `_ * [ ] \`` nos campos dinâmicos antes de interpolar (`descricao`, `categoria_nome`, `conta_nome`, `m.texto`, `e.message`), numa função só em `assistente.mjs`; (2) mandar o aviso de erro com `markdown: false`; (3) quando `e.entradaId` existir, o aviso diz que a mensagem foi guardada (e, se `situacao = 'lancada'`, que já está no app), em vez de "Não consegui registrar".
- **Conflita com ADR?** não. O ADR-0037 põe a confirmação no chat; escapar o texto preserva os botões e a reescrita da mensagem.
- **Status:** aberto

### A5-05: a `confianca` que o prompt pede ao modelo é descartada, e o portão de 80 é satisfeito pelo formato da frase
- **Skill de origem:** llm-prompt-injection (§3, sinal de controle vindo do modelo; pergunta do C-08)
- **Onde:** `src/dominio/assistente.mjs:120-123` (só `lido.leitura` sai de `lerImagem`; `lido.dados.confianca` é ignorado), `src/dominio/interpretar.mjs:196-201` (a confiança soma pontos por campo presente), `src/dominio/entrada.mjs:161-165` (o portão)
- **Severidade:** Baixa
- **Cenário de falha:** foto tremida; o modelo lê um total incerto e, como o prompt manda, declara o quanto conseguiu ler: `"confianca": 5`. O app joga fora esse número. `emTexto` sempre emite valor, data normalizada e forma de pagamento, e `interpretar` dá 55 + 15 + 10 + 15 = **95** a qualquer frase assim. Com `lancar_direto` ligado e conta e categoria resolvidas, a leitura que o próprio modelo marcou como quase ilegível é lançada sozinha. Respondendo ao C-08: a resposta do modelo **não** forja a confiança pelo campo `confianca` (ele é ignorado) nem liga `lancar_direto` (vem de `configuracoes`); ela passa no portão simplesmente por estar completa, e o único sinal de qualidade da leitura não chega ao portão. Baixa porque exige que o modelo devolva valor apesar da regra "NÃO adivinhe" e que o dono tenha ligado o automático.
- **Prova:**
  ```
  3 modelo diz confianca 5 {"leitura":"Mercado R$ 48,90 29/09/2026 credito","modeloConfianca":5,"valorCentavos":-4890,"confianca":95}
  ```
  ```js
  // src/dominio/assistente.mjs:120-123
  const lido = await ia.lerImagem(arquivo.base64, arquivo.tipoMime, { texto: msg.texto });
  if (lido) { leitura = lido.leitura; leitor = 'ia'; }
  ```
- **Correção proposta:** passar `lido.dados.confianca` a `entrada.receber` e, quando `leitor = 'ia'`, aplicar `confianca = Math.min(confianca, confiancaDoModelo)` (ausente ou fora de 0 a 100 conta como 0). Só aperta o portão; não o afrouxa.
- **Conflita com ADR?** não. O ADR-0035 e o ADR-0063 §3.4 fixam "confiança ≥ 80" como condição; a correção acrescenta um teto, sem mudar as quatro condições.
- **Status:** aberto

## Já conhecido (não conta como achado novo)
- **qa-postgres A** (`Banco` compartilhado entre requisições concorrentes): o webhook recebe `db` do mesmo resolvedor, e um erro dessa corrida é uma das mensagens que o A5-04 ecoa ao chat. Não reanalisado aqui.
- **A1, premissa 5** (`docs/auditoria/01-security-threat-model.md`): conteúdo hostil só chega pelo que o dono encaminha. Confirmado pela leitura; os achados acima dependem dessa via, e a severidade foi calibrada por ela.
- **ADR-0063 §4**: a rota não existe no modo multi-assinante (`src/http/api.mjs:895`). Por isso nenhum achado deste passo cruza assinantes.
- **C-19 do A.1** (imagem de comprovante saindo para a Anthropic): é tema LGPD, fica no A.8.

## Verificado e correto
- **Injeção direta por texto do Telegram:** texto nunca chega ao modelo; a IA só é chamada com `fileId` e MIME `image/*` (`src/dominio/assistente.mjs:79`, `:119`). Texto vai só a `interpretar`, que é puro (`src/dominio/interpretar.mjs:165`).
- **Injeção indireta por descrição importada (CSV/OFX/PDF):** não alcança prompt nenhum. `lerImagem` tem um único chamador (`src/dominio/assistente.mjs:120`, conferido por `grep` em `src/` e `api/`); descrições importadas só influenciam `categorizar`, que é local e sem modelo.
- **Ferramentas:** o pedido à Messages API não declara `tools` (`src/integracoes/ia.mjs:90-101`); o modelo não aciona ação nenhuma. O teto do que a resposta dele faz é um lançamento por mensagem, pelo mesmo `transacoes.criar` (`src/dominio/entrada.mjs:214`).
- **Exfiltração:** o prompt carrega só a instrução fixa, a imagem e a legenda (`src/integracoes/ia.mjs:93-99`); nenhum saldo, conta, histórico ou dado do registro. Não há dado do titular que uma injeção faria voltar num campo refletido. O único reflexo é ao chat do próprio dono, com prévia de link desligada (`src/integracoes/telegram.mjs:105`).
- **Forma da resposta do modelo:** resposta não JSON, com prosa entre dois objetos, ou com status HTTP de erro resulta em `null` e em pendência sem leitura, nunca em exceção (`src/integracoes/ia.mjs:104-112`, `:125-134`). Chaves extras são ignoradas; só seis campos são lidos.
- **`lancar_direto` e o sentido do lançamento** não vêm da resposta do modelo: vêm de `configuracoes` (`src/dominio/entrada.mjs:43-51`) e das palavras do texto.
- **Webhook, as quatro decisões do ADR-0063 §3:** `secret_token` em tempo constante (`src/http/api.mjs:914`), `update_id` reservado com `on conflict do nothing` antes do trabalho (`src/dominio/assistente.mjs:362-371`, `:451`), remetente desconhecido ignorado em silêncio (`:475-479`), e o automático só por `entrada.receber` (`src/dominio/entrada.mjs:161-165`).
- **ADR-0037:** escolher a conta não lança (`src/dominio/assistente.mjs:291-296`), toque sobre mensagem já lançada não relança (`:243-245`), `answerCallbackQuery` antes do tratamento (`:392`).
- **Tamanho da resposta do modelo:** `max_tokens: 512` (`src/integracoes/ia.mjs:92`) limita o texto livre que ele injeta no parser e no chat.

## Não verificado
- **Comportamento real do modelo diante de um comprovante hostil** (se o Claude transcreve "Mercado R$ 4.999,00 12x" como estabelecimento, se obedece a uma instrução impressa na imagem): não medido, por proibição do briefing. Os achados não dependem disso: o A5-01 e o A5-02 acontecem com o modelo acertando, e o A5-03 com o modelo transcrevendo fielmente o que está impresso.
- **A recusa de entidade Markdown pelo Telegram** (A5-04): documentada, não medida contra a Bot API.
- **Chat de grupo como `TELEGRAM_CHAT_ID`:** `remetente` é `chat.id` antes de `from.id` (`src/integracoes/telegram.mjs:231`), então num grupo todo membro passa pela conferência de remetente. Depende de configuração do dono; sem cenário declarado, não virou achado.
- **`cta:<entrada>:<conta>` aceita qualquer inteiro como conta** (`src/dominio/assistente.mjs:292-294`), sem conferir se existe ou está arquivada. Só o dono gera o toque; é regra de negócio, fica para o A.4.
- **Mensagem de erro com a URL da Bot API** (que carrega o token): só aconteceria com URL inválida, isto é, token malformado no ambiente; não reproduzível sem mexer em variável de ambiente.

## Possível mesma causa em outros passos (para o A.13)
- **A5-01** tem a raiz em `acharValor` (`src/dominio/interpretar.mjs:84`) e atinge também texto digitado sem ponto; o A.4 (valor errado) e o A.11 (propriedade do parser) podem chegar ao mesmo padrão.
- **A5-04**, na parte do reenvio que duplica lançamento, encosta no A.7 (nonce aleatório para origem `manual`, sem chave de idempotência por mensagem de origem na transação) e no A.9 (tratamento de erro que afirma falha depois do efeito).
- **A5-03**, na parte do sentido invertido por palavra (`venda`, `estorno` por substring), é defeito do parser também para texto digitado, e pode aparecer no A.4.
