# Telegram e campos de comprovantes — 07/12/2026

Frente adicional solicitada pelo coordenador durante a revisão do candidato:
A7-04, A5-02 e A5-03 de `docs/auditoria/07-api-idempotency-retry.md` e
`docs/auditoria/05-llm-prompt-injection.md`.

## A7-04 — reserva e efeito atômicos

Reprodução com PostgreSQL local real, migrations reais e transporte Telegram
dublado: um trigger sintético em `telegram_updates` lança SQLSTATE `08006` ao
anotar o desfecho. Antes da correção, a chamada falhava, mas a reserva e a
pendência permaneciam gravadas. A asserção de rollback esperava zero e recebia
um. A reentrega ficaria bloqueada pelo `update_id` reservado em autocommit.

`atenderWebhook` passou a envolver reserva, efeito e desfecho na mesma transação.
A PK continua reservada antes do trabalho e bloqueia a entrega concorrente até
o commit. Uma interrupção ou falha de banco desfaz a reserva e os dados juntos;
a reentrega pode recuperar a mensagem. Conteúdo inválido continua produzindo um
desfecho terminal, em vez de iniciar reentregas sem fim. Falha apenas na resposta
ao chat conserva a pendência e o vínculo de auditoria, como antes.

O teste reproduz o erro, verifica zero reservas e zero pendências após rollback,
remove o trigger e verifica recuperação na reentrega. Outro teste entrega o
mesmo update concorrentemente e verifica uma pendência, uma linha de auditoria
e uma resposta no transporte dublado.

Isso revisa a justificativa de autocommit do ADR-0063 §3: o `insert` continua
antes do trabalho, mas só se torna durável junto do efeito. Não exige migration
nem novo estado de processamento. O fluxo de vínculo da etapa 2 já prepara a
leitura antes de persistir a prévia sob dedupe e lock; não usa aquela reserva.
A resposta enviada ao Telegram é um efeito externo: pode repetir se o banco
falhar depois do envio e a transação precisar ser refeita. O lançamento
financeiro permanece protegido pela transação e pela confirmação da entrada.

## A5-02 e A5-03 — documento sem autoridade de comando

O fluxo antigo de IA convertia `null` em `R$ 0,00` e concatenava o nome do
estabelecimento à frase relida pelo parser. Um nome como `Loja 4999` podia virar
valor; nomes contendo data, parcelas, `estorno` ou nome de conta comandavam campos.

- `previaDosDados` valida valor numérico positivo, faixa de centavos, data,
  estabelecimento limitado a 160 caracteres, forma de pagamento por lista
  fechada e parcelas inteiras de 2 a 60. `null`, strings e valores inválidos
  permanecem ausentes; a serialização não inventa zero.
- O assistente antigo usa a mesma prévia estruturada do caminho atual. A leitura
  livre serve à exibição; não volta ao parser. Valores, data e sentido não são
  inferidos do nome da loja. A conta pode vir da legenda, padrão ou escolha
  explícita, nunca do texto lido do documento.
- Leitura por IA exige confirmação. A confiança de uma frase completa já não
  permite lançamento automático dessa leitura. Texto manual conserva seu fluxo.
- O limite da chamada opcional antiga de IA caiu de 30 para 12 segundos; a
  integração Telegram já limita `getFile` e download a 8 segundos cada.

O teste usa `Posto 24 Horas`, `Supermercado Irmaos 3`, `Loja 4999`, preço e
parcelas no nome, data falsa, `Estorno Venda Nova Nubank` e forma de pagamento
fora da lista. Verifica valor nulo preservado, valor/data estruturados mantidos,
saída financeira, parcelas/método seguros, conta sem adivinhação e seleção
explícita pela legenda. A leitura local de recibo também conserva total ilegível
como `null`. O OCR e o vínculo atuais continuaram passando na suíte existente.

## Verificação

Somente o banco sintético Docker local em `127.0.0.1:55437`, PostgreSQL 17.6 TLS.
Nenhuma chamada real ao Telegram ou IA, mensagem a terceiro ou ativação de IA
externa. As chaves de teste são sintéticas e o transporte é dublado.

| Comando | Resultado |
|---|---|
| `node --import=./tests/setup.mjs --test --test-concurrency=1 tests/comprovante-campos-seguros.test.mjs tests/telegram-webhook.test.mjs tests/telegram-retry-atomico.test.mjs` | 19/19 passaram |
| `node --import=./tests/setup.mjs --test --test-concurrency=1 tests/assistente.test.mjs tests/telegram-vinculo.test.mjs tests/comprovante-campos-seguros.test.mjs` | 38/38 passaram |
| `git diff --check` e sintaxe dos módulos alterados | sem erros |

Arquivos de implementação: `src/dominio/assistente.mjs`,
`src/dominio/entrada.mjs`, `src/integracoes/ia.mjs`.
Regressões novas: `tests/telegram-retry-atomico.test.mjs`,
`tests/comprovante-campos-seguros.test.mjs`.
