# A.6: stripe-best-practices

**Data:** 30/09/2026 · **Skill:** `stripe-best-practices` · **Alvo:** `src/integracoes/stripe.mjs`, `src/cobranca.mjs`, `src/core/assinantes.mjs` (`definirEstado`, guarda de ordem), `src/core/modo.mjs` (config do Stripe), `src/http/api.mjs` (`POST /api/stripe/webhook`, `POST /api/cobranca/portal`), `src/http/rotas.mjs` (corpo cru, limites, classificação de erro, conjuntos de exceção). ADRs 0042, 0045, 0047 §4.
**Método:** a skill manda (a) verificar a assinatura de todo webhook antes de processar, com o segredo tratado como credencial; (b) dirigir o efeito por webhook, para `checkout.session.completed` só com `payment_status` pago, e cobrir o ciclo `customer.subscription.*` e `invoice.*`; (c) resolver o evento pelo grafo de objetos do Stripe até o recurso dono da fronteira; (d) chaves por ambiente, **chave restrita (`rk_`) no lugar da secreta**, nunca chave em log ou mensagem de erro; (e) sandbox separada de live. Adaptação: o SDK que a skill recomenda **não** foi recomendado (ADR-0002 e ADR-0042 §1: uma dependência, verificação à mão com `node:crypto`); o conteúdo foi aplicado ao `fetch` e ao HMAC próprios. Nenhuma chamada ao Stripe, ao banco ou à rede: as provas são funções puras (`interpretarEvento`, `verificarAssinatura`, `assinar`, `configHospedado`, `criarSessaoDePortal` com `fetch` injetado, `corpoDoErro`) executadas em `node` com valores fictícios. As referências da skill em `.claude/skills/stripe-best-practices/references/` (`security.md`, `billing.md`, `payments.md`) foram lidas localmente; os links para `docs.stripe.com` não foram abertos.

## Resumo
| severidade | quantos |
|---|---|
| Crítica | 0 |
| Alta | 0 |
| Média | 4 |
| Baixa | 1 |

A verificação do webhook está correta em tudo o que a skill pede (corpo cru, tempo constante, janela nos dois sentidos, vários `v1`, vários segredos, teto de corpo, idempotência pela PK na mesma transação). Os defeitos estão **depois** da assinatura: o que o app aceita como verdade de um evento legítimo. A guarda de ordem descarta o segundo evento do mesmo segundo, seja qual for; nada confere `livemode` nem o produto comprado; e a configuração recusa a chave restrita que a própria skill manda usar.

## Achados

### A6-01: a guarda de ordem descarta todo evento com o mesmo `created` do último aplicado, e o cancelamento que chega depois da falha no mesmo segundo nunca é gravado
- **Skill de origem:** stripe-best-practices
- **Onde:** `src/core/assinantes.mjs:332` (a comparação `<=`), com `eventoEm` em granularidade de segundo vindo de `src/integracoes/stripe.mjs:253-255`
- **Severidade:** Média
- **Cenário de falha:** o assinante V está `inadimplente` e o Stripe esgota as retentativas com a política "cancelar a assinatura". A mesma operação gera `invoice.payment_failed` e `customer.subscription.deleted`, e os dois podem sair com o mesmo `created` (em segundos). O Stripe não garante ordem de entrega. Se `invoice.payment_failed` chega primeiro, ele é aplicado e grava `ultimo_evento_em = T`; o `deleted`, com `eventoEm = T`, cai em `T <= T` e volta `ignorado: true`, registrado como "evento anterior ao último aplicado". V fica `inadimplente` para sempre: `retencao_ate` nunca é preenchido, `retencaoVencida` devolve `false` para quem não está `cancelada` (`src/core/assinantes.mjs:553-554`), então a varredura de retenção nunca apaga o schema (dado mantido além dos 90 dias do ADR-0046), e `/api/retencao/exportar` responde 403 porque exige `cancelada` (`src/http/rotas.mjs:733-737`). O painel mostra o estado errado. Só um evento posterior de V desfaz isso, e depois de um cancelamento não vem nenhum. A regra de desempate não é "o mais novo vence", é "o primeiro a chegar no segundo vence".
- **Prova:** os dois eventos, pela função pura, com a comparação da guarda:
  ```
  1. inadimplente 2026-09-21T14:13:20.000Z | cancelada 2026-09-21T14:13:20.000Z
  1. guarda de definirEstado descarta o deleted? true
  ```
  ```js
  // src/core/assinantes.mjs:332
  if (eventoEm && a.ultimo_evento_em && String(eventoEm) <= a.ultimo_evento_em) {
    return { ...a, ignorado: true };
  ```
  O time já esbarrou no empate e o classificou como a regra funcionando: `tests/cobranca.test.mjs:387-390` ("o evento nascia com o MESMO instante do checkout, e `definirEstado` descarta `eventoEm <= ultimo_evento_em`"). Nenhum caso cobre dois eventos do mesmo segundo com estados **diferentes**. Não medido: com que frequência o Stripe emite os dois no mesmo segundo (ver "Não verificado").
- **Correção proposta:** o mínimo: no empate (`eventoEm === ultimo_evento_em`), aplicar só se o estado novo for "mais terminal" (`cancelada` vence `inadimplente`, que vence `ativa`), e manter o descarte para `eventoEm` estritamente menor. A forma que a skill recomenda, e mais robusta, é tratar o evento de assinatura como gatilho e reler `GET /v1/subscriptions/{id}` para gravar o status atual; ela usa a saída de rede do Stripe que já existe, mas põe uma chamada dentro do webhook e é decisão do dono. Caso novo em `tests/cobranca.test.mjs`: `payment_failed` e `deleted` com o mesmo `created`, nas duas ordens, estado final `cancelada`.
- **Conflita com ADR?** não. O ADR-0042 §3 manda não reimplementar a ordem fora de `definirEstado`; a correção fica dentro dele.
- **Status:** aberto

### A6-02: o app não confere `livemode` do evento contra o modo da chave, e aceita `sk_test_` e `sk_live_` sem olhar o ambiente
- **Skill de origem:** stripe-best-practices
- **Onde:** `src/integracoes/stripe.mjs:246-260` (`interpretarEvento` não lê `evento.livemode`), `src/core/modo.mjs:149` (as duas formas aceitas), `src/core/modo.mjs:133-136` (lista de segredos)
- **Severidade:** Média
- **Cenário de falha:** o T.1 está sendo montado em **sandbox**, com o endpoint apontado para `https://yfinnance-preview.vercel.app/api/stripe/webhook` (`docs/ANDAMENTO-FASE-T.md:161`). Na passagem para live, o operador segue o procedimento de rotação do `.env.example` (`STRIPE_WEBHOOK_SECRET=whsec_NOVO,whsec_ANTIGO`), com NOVO = live e ANTIGO = sandbox, e o endpoint da sandbox continua ativo para a mesma URL. A partir daí, qualquer pessoa que abra o Payment Link da **sandbox** (é uma URL pública como a de live) e pague com um cartão de teste gera um `checkout.session.completed` com `livemode: false`, assinado com um segredo que está na lista: o app cria um assinante `ativa` no registro de produção, sem dinheiro nenhum. O inverso também quebra: `sk_test_` num deploy que recebe eventos live faz todo `POST /api/cobranca/portal` falhar com "No such customer ... exists in live mode, but a test mode key was used", e esse texto chega ao titular (A6-05). Nada no boot avisa que a chave e os eventos são de ambientes diferentes.
- **Prova:**
  ```
  2. {"aplicar":true,"estado":"ativa","email":"x@exemplo.com"}      // checkout com livemode:false
  3. sk_test_ []                                                     // aceita, sem aviso
  3. sk_live_ []
  ```
  ```js
  // src/core/modo.mjs:149
  } else if (!/^sk_(test|live)_/.test(stripe.chaveSecreta)) {
  ```
  `grep -rn livemode src/ api/` não devolve nada.
- **Correção proposta:** derivar o modo da chave (`_live_` ou `_test_`) em `configHospedado` e passá-lo a `aplicarEvento`; em `interpretarEvento`, `evento.livemode !== (modo === 'live')` vira `aplicar: false, motivo: 'livemode diverge do modo da chave'` (200, registrado em `stripe_eventos`, para o Stripe não reenviar). No boot, um aviso quando `VERCEL_ENV === 'production'` e a chave é de teste. Documentar no `.env.example` que a rotação do ADR-0047 §4 não é o caminho para a troca sandbox → live.
- **Conflita com ADR?** não. O ADR-0047 §4 criou a lista para a rotação de um mesmo endpoint e não trata da troca de ambiente.
- **Status:** aberto

### A6-03: nenhum evento confere o produto comprado; `STRIPE_PRICE_ID` é obrigatório e nunca lido, e uma fatura paga de qualquer produto da conta cria assinante
- **Skill de origem:** stripe-best-practices
- **Onde:** `src/core/modo.mjs:142` e `:155-157` (exigido); nenhum leitor de `priceId` em `src/` ou `api/`; `src/integracoes/stripe.mjs:279-294` (o checkout só confere `mode` e `payment_status`); `src/cobranca.mjs:161` (cria a partir de **qualquer** intenção `ativa` com e-mail)
- **Severidade:** Média
- **Cenário de falha:** a conta Stripe tem, além do yFinnance, qualquer outro preço ou produto recorrente: um preço promocional de R$ 1 criado para teste, um link antigo, outro produto do dono. Quem assina esse outro produto gera `checkout.session.completed` com `mode: 'subscription'` e `payment_status: 'paid'`, e o app cria um assinante `ativa` do yFinnance. O mesmo vale para `invoice.payment_succeeded` de qualquer fatura com `customer_email`: `interpretarEvento` devolve `ativa` com e-mail (`src/integracoes/stripe.mjs:321-322`) e `cobranca.mjs:161` cria a conta. Isso contradiz o próprio comentário de `src/cobranca.mjs:148-153` ("Só a partir de um checkout de ASSINATURA e PAGO ... os demais eventos não criam ninguém"). O operador configura `STRIPE_PRICE_ID` achando que ele restringe a venda, e ele não restringe nada: é a mesma classe do achado E-11 da Fase T ("chave de configuração declarada, validada, documentada e NUNCA LIDA").
- **Prova:**
  ```
  2.  {"aplicar":true,"estado":"ativa","email":"x@exemplo.com"}   // checkout de payment_link 'plink_OUTRO_PRODUTO'
  2b. {"aplicar":true,"estado":"ativa","email":"z@exemplo.com"}   // invoice.payment_succeeded qualquer
  ```
  ```js
  // src/cobranca.mjs:161
  if (!assinante && intencao.estado === 'ativa' && intencao.email) {
    assinante = await assinantes.criar(b, { email: intencao.email, estado: 'pendente' });
  ```
  `grep -rn priceId src/ api/`: só `src/core/modo.mjs:142`, `:155` e um comentário em `src/app.mjs:282`.
- **Correção proposta:** o mínimo: (1) só `checkout.session.completed` cria assinante (acrescentar `intencao.tipo === 'checkout.session.completed'` à condição de `cobranca.mjs:161`, alinhando o código ao comentário); (2) aceitar o checkout só quando `session.payment_link` for o link configurado (variável nova, por exemplo `STRIPE_PAYMENT_LINK_ID`) ou, nos eventos `customer.subscription.*`, quando `items.data[].price.id` contiver `STRIPE_PRICE_ID`; ou (3) remover `STRIPE_PRICE_ID` da lista de obrigatórias, se o dono decidir que a conta é exclusiva do produto. ⚠️ A mudança (1) muda o caminho do pagamento assíncrono (boleto), que hoje só é coberto porque a fatura cria a conta (ver "Verificado e correto"); nesse caso é preciso tratar `checkout.session.async_payment_succeeded`, como a skill manda.
- **Conflita com ADR?** não. O ADR-0045 fixa "o preço e o `STRIPE_PRICE_ID` não entram no código: vêm do ambiente" (`docs/decisoes.md:1794`), o que pressupõe que o valor seja usado; o ADR-0042 §3 tornou o e-mail da fatura load-bearing só para a guarda contra "conta criada por calote", não para criar conta por fatura paga.
- **Status:** aberto

### A6-04: a configuração recusa a chave restrita (`rk_`), e o app é obrigado a guardar uma `sk_` com poder total sobre a conta para fazer uma única chamada
- **Skill de origem:** stripe-best-practices
- **Onde:** `src/core/modo.mjs:149-153`; o único uso da chave é `src/integracoes/stripe.mjs:406-411` (`POST /v1/billing_portal/sessions`)
- **Severidade:** Média
- **Cenário de falha:** dois lados. (1) O operador segue a recomendação do Stripe e cria uma chave restrita `rk_live_…` só com escrita em sessões do portal de cobrança. `configHospedado` a põe em `faltando`, o modo hospedado não sobe e toda rota responde 503 (que ainda lista a variável ao visitante, C-15 do A.1). (2) Como a única forma aceita é `sk_`, a variável `STRIPE_SECRET_KEY` na Vercel carrega uma chave que pode reembolsar, criar cobranças, ler todos os clientes e mexer em repasses. Quem ler essa variável (membro da equipe Vercel, token de deploy vazado, `vercel env pull` numa máquina comprometida) tem a conta inteira, quando o app precisaria de uma permissão.
- **Prova:**
  ```
  3. rk_live_ ["  · STRIPE_SECRET_KEY não tem a forma de chave secreta (`sk_test_…` ou `sk_live_…`)"]
  ```
  `grep -n "chamar(" src/integracoes/stripe.mjs`: um chamador, `criarSessaoDePortal` (linha 407).
- **Correção proposta:** aceitar `^(sk|rk)_(test|live)_` em `src/core/modo.mjs:149`, mantendo a recusa de `pk_` que motivou a regra; no `.env.example`, recomendar uma `rk_` com só "Customer portal: Write". Complementar ao A6-02: o prefixo continua dando o modo.
- **Conflita com ADR?** não. Nenhum ADR exige `sk_`; o comentário de `modo.mjs:150-152` justifica a regex pelo erro de colar a `pk_`, que a correção preserva.
- **Status:** aberto

### A6-05: o texto de erro do Stripe volta inteiro ao titular no portal de cobrança
- **Skill de origem:** stripe-best-practices
- **Onde:** `src/integracoes/stripe.mjs:371-373` (monta `Stripe recusou: <message do Stripe>`) com `src/http/rotas.mjs:412` (`ErroDeStripe` em `ERROS_DO_CLIENTE`) e `src/http/rotas.mjs:442-449` (`corpoDoErro` devolve `e.message`)
- **Severidade:** Baixa
- **Cenário de falha:** qualquer recusa do Stripe em `POST /api/cobranca/portal` chega ao navegador do titular com status 502 e a frase do Stripe: o id do cliente, o modo da chave ("a test mode key was used"), o estado de configuração da conta ("your live mode default configuration has not been created", quando o portal não foi salvo no Dashboard) e, para chave inválida ou expirada, a chave mascarada com o prefixo e os últimos caracteres. A skill manda nunca incluir chave em mensagem de erro; a classificação de `ErroDeStripe` como erro "do cliente" foi pensada para as mensagens da verificação do webhook, que são do app, e pega junto as mensagens do Stripe, que são do operador. É o C-06 do A.1, confirmado.
- **Prova:** `criarSessaoDePortal` com um `fetch` injetado que devolve a forma de erro do Stripe (valores fictícios), passado por `corpoDoErro` e `statusDoErro`:
  ```
  502 {"erro":"Stripe recusou: No such customer: 'cus_FICTICIO'; a similar object exists in live mode, but a test mode key was used to make this request.","campo":null,"tipo":"ErroDeStripe"}
  ```
- **Correção proposta:** em `chamar`, lançar a recusa do Stripe com uma classe do operador (ou `ErroDeStripe` com mensagem genérica "o Stripe recusou o pedido; tente de novo em instantes" e o `dados.error.message` só no log, sem a chave, que o Stripe já mascara). As mensagens da verificação do webhook continuam como estão: vão para o Stripe, não para o titular.
- **Conflita com ADR?** não. O ADR-0048 §1 é o discriminante do/para quem; a correção só põe esta mensagem no lado certo dele.
- **Status:** aberto

## Já conhecido (não conta como achado novo)
- **A1-01** (vínculo por e-mail sobrescreve os ids do Stripe). Aprofundamento do lado Stripe, sem achado novo:
  - o caminho não depende só do checkout: `invoice.payment_succeeded` e `invoice.payment_failed` também carregam `customer_email` (`src/integracoes/stripe.mjs:319-322`) e passam pelo mesmo ramo do e-mail em `src/cobranca.mjs:93-95`;
  - consequência no portal: depois da religação, `POST /api/cobranca/portal` de V abre o portal hospedado do **cliente do comprador** (`src/http/api.mjs:647`, `:659-666`): V vê nome, endereço, final do cartão e faturas de outra pessoa e pode cancelar a assinatura dela. É dado pessoal de terceiro atravessando a fronteira, o que reforça a severidade Alta do A1-01;
  - a recomendação da skill que ataca a causa é resolver o evento pelo grafo do Stripe (assinatura, depois cliente) e usar o e-mail só como último recurso **para quem ainda não tem vínculo**, que é exatamente a correção proposta no A1-01. Complemento do lado Stripe: o Payment Link aceita `client_reference_id` na URL, que vem na sessão de checkout; para quem já é assinante, a recompra deveria passar pelo portal, não por um Payment Link novo.
- **C-06 do A.1**: "texto do Stripe devolvido ao titular" é o A6-05; "`sk_test_`/`sk_live_` sem conferir o ambiente" é parte do A6-02.
- **C-15 do A.1**: o 503 lista as variáveis que faltam; aparece no cenário do A6-04 e não é contado aqui.
- **E-11 da Fase T** (`docs/ANDAMENTO-FASE-T.md:455`): a mesma classe de defeito do `STRIPE_PRICE_ID` do A6-03, noutra variável; o A6-03 é ocorrência nova.
- **Não-objetivo "painel não toca o Stripe"** (`src/http/api.mjs:1097-1118`, `docs/admin.md` §8): o plano trocado no painel não muda o preço no Stripe. Não é achado.

## Verificado e correto
- HMAC sobre o corpo **cru**: a rota declara `corpoCru: true` e recebe o Buffer de `lerCorpoCru` (`src/http/rotas.mjs:951-952`); a verificação recusa string ou objeto (`src/integracoes/stripe.mjs:107-112`, prova 4f) e roda antes do `JSON.parse` (`src/http/api.mjs:825` e `:829`).
- Payload assinado é `<t>.<bytes do corpo>`, sem reserialização: `src/integracoes/stripe.mjs:89-91`.
- Comparação em tempo constante, com guarda de comprimento e sem `break`: `src/integracoes/stripe.mjs:164-173`.
- Janela de 300 s nos dois sentidos (`Math.abs`): `src/integracoes/stripe.mjs:46`, `:147`; prova 4e (+301 s e -301 s recusados).
- `t=` ausente, não inteiro ou não positivo é recusado: `src/integracoes/stripe.mjs:79-82`. `t=` duplicado: vale o primeiro (`:75`), o que é inofensivo porque o HMAC amarra o `t` usado; prova 4b (um segundo `t` forjado não muda nada) e 4c (trocar o primeiro `t` quebra a assinatura).
- Vários `v1` aceitos, e `v1` não hexadecimal é descartado sem exceção: `src/integracoes/stripe.mjs:76`, `:157-163`, `:168`; prova 4d.
- Vários segredos (ADR-0047 §4), aparados nos dois pontos, com 500 (e não 400) quando a lista fica vazia: `src/core/modo.mjs:133-136`, `src/integracoes/stripe.mjs:138-141`; prova 4a com a lista `['whsec_b','whsec_a']`.
- Limite de corpo do webhook de 256 KB, com drenagem para o 413 chegar ao Stripe: `src/http/rotas.mjs:504`, `:1127-1171`.
- Idempotência por `event.id` gravada **antes** do efeito e na **mesma** transação, com `23505` conferido pelo nome da PK: `src/cobranca.mjs:143`, `:59-67`, `:206-212`.
- Tipo não tratado e sessão não paga são registrados com 200 e sem efeito: `src/cobranca.mjs:138-141`, `src/integracoes/stripe.mjs:260`, `:279-283`.
- `checkout.session.completed` só vale para `mode: 'subscription'` e `payment_status` `paid` ou `no_payment_required`: `src/integracoes/stripe.mjs:279-283`. O pagamento assíncrono (boleto) hoje chega pela `invoice.payment_succeeded`, que traz o e-mail e cria a conta em `src/cobranca.mjs:161`; funciona, mas depende do comportamento que o A6-03 propõe restringir.
- Eventos do ciclo que a skill exige estão assinados: `customer.subscription.{created,updated,deleted}`, `invoice.payment_failed`, `invoice.payment_succeeded` (`src/integracoes/stripe.mjs:226-233`), e o T.1 configura o endpoint com "os seis eventos e só eles" (`docs/ANDAMENTO-FASE-T.md:161`).
- Status desconhecido falha fechado em `pendente`, e `deleted` não depende de `status`: `src/integracoes/stripe.mjs:210-223`, `:303`.
- O `customer` do portal sai do registro, nunca do corpo; a rota exige access token e está em `SEM_ASSINATURA` por decisão; a URL de retorno é derivada do subdomínio: `src/http/api.mjs:647`, `:661`, `src/http/rotas.mjs:278`.
- O webhook só existe na raiz e é a única mutação sem `Origin` além do Telegram: `src/http/rotas.mjs:187-188`, `:228`.
- A chave nunca entra em log nem na mensagem que o app monta: `src/integracoes/stripe.mjs:349-373` (o que vaza no A6-05 é o texto do próprio Stripe).
- Segredos na Vercel como variáveis `Sensitive`, que é o que a skill recomenda para a Vercel: `docs/ANDAMENTO-FASE-T.md:488` (F-4).
- Nenhuma chave `sk_`/`rk_` real no código: `grep -rnE "[sr]k_(live|test)_[A-Za-z0-9]{8,}" src/ api/ tests/` devolve só os marcadores de teste `sk_test_placeholder` (`tests/local.test.mjs:340`) e `sk_test_naoeumachavereal` (`tests/rotacao.test.mjs:67`); `.env.example` só tem `sk_test_...`.
- A venda por Payment Link hospedado e o portal hospedado são o que a skill recomenda para assinatura sem PCI: ADR-0045, `src/integracoes/stripe.mjs:378-398`.

## Não verificado
- **Com que frequência o Stripe emite `invoice.payment_failed` e `customer.subscription.deleted` no mesmo segundo**, e em que ordem os entrega (A6-01): não medido; o conector é live e somente-leitura, e este passo não chama o Stripe.
- **A versão de API do endpoint do webhook.** `chamar` não envia `Stripe-Version` e o parser lê `invoice.subscription` (`src/integracoes/stripe.mjs:319-322`). Pelo changelog público, a partir de `2025-03-31.basil` esse campo saiu da fatura e foi para `parent.subscription_details.subscription`. Se o endpoint do T.1 nascer numa versão atual, as faturas chegam com `subscriptionId` nulo e o casamento cai para cliente ou e-mail, que é o ramo do A1-01. Não virou achado porque não encontrei resultado errado além de enfraquecer o casamento, e a versão do endpoint não foi conferida. Fica para o T.1: fixar a versão do endpoint e ter uma fixture de fatura na forma nova.
- **Reembolso, disputa e `early_fraud_warning`**: não são assinados, e um reembolso total não tira o acesso. A skill manda resolvê-los pelo grafo até a assinatura; se isso é defeito depende da política de reembolso, que é regra de negócio (A.4).
- **Allowlist de IPs do Stripe no webhook** (defesa em profundidade da skill): o adaptador não tem o IP do cliente (`api/proxy.mjs:339`, C-11 do A.1), então não dá para aplicar no app; na borda da Vercel não foi verificado.
- **O comportamento real do Payment Link** (se o e-mail é livre, se o `client_reference_id` chega na sessão): pela documentação pública, não medido.
- **`servidor-hospedado.mjs`** (caminho Docker): não lido; o webhook passa pelas mesmas `rotas.mjs` e `api.mjs`.
