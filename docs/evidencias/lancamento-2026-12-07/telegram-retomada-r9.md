# Telegram na retomada da R9

Rodada de 07/12/2026, horário de São Paulo. A candidata é a revisão funcional `275ed4ae2178fd7c7745fe115ede9a1d4497f91e`, registrada em `f088c26`. [Registro de lançamento](../../EXECUCAO-LANCAMENTO-2026-12-07.md) · [Matriz da R9](matriz-funcional-r9.md)

## Acesso e entrega real

A consulta histórica de `07/12/2026 13:45:36 UTC` identifica `@yfinnance_teste_e2_bot` ligado ao webhook da produção antiga. A demonstração histórica em chat privado também usou esse bot, com alias temporário removido e webhook devolvido à produção ao final. A consulta atual na Vercel retornou 35 chaves no projeto isolado `yfinnance-homologacao-20261207`, nenhuma com prefixo `TELEGRAM_`. No projeto de homologação da Netlify, o painel de variáveis com filtro `TELEGRAM` exibiu zero nomes, sem abrir valores. [Painel Netlify de homologação](https://app.netlify.com/projects/yfinnance-homologacao-20261207/configuration/env). A consulta à Vercel se restringiu ao inventário, com a opção de descriptografia desativada. O ambiente local efetivo e o `.env` da candidata também não declaravam essas chaves. [Consulta histórica](telegram-remoto.json) · [Ensaio histórico no chat](../../ETAPA-2-IA-TELEGRAM.md)

O envio real da R9 segue pendente de um bot independente, um chat de homologação e autorização de envio a esse chat. Esta rodada registrou zero mensagens enviadas externamente e zero alterações em configuração de bot, webhook ou deploy.

## Prova HTTP local

**24 de 24 testes passaram** no Node 22.23.5, com concorrência 1 e duração de 71,98 s. Foram 23 regressões versionadas e um circuito HTTP suplementar, sem falhas, cancelamentos, pulos ou TODOs. A última execução usou uma extração do commit `275ed4a`, pois o checkout compartilhado recebia outros trabalhos da retomada. [TAP da extração](../../../.vercel/telegram-r9-fonte-275ed4a/.vercel/telegram-retomada-r9-1796692361883.tap)

O ensaio usou as rotas de sessão, vínculo e webhook da aplicação, PostgreSQL 17.6 local por TLS, schemas temporários e, no circuito suplementar, o papel `yf_runtime` sem `BYPASSRLS`. Os dois URLs obrigatórios foram conferidos antes da suíte e responderam `current_database() = yf_lancamento_sintetico` em `127.0.0.1:55437`. Os URLs opcionais de provisionamento e de papel de teste estavam ausentes. A guarda negativa recusou um URL sintético de provisionamento em outra porta antes de abrir conexão.

| Verificação | Resultado observado |
| --- | --- |
| Entrar e vincular | O registro HTTP da fixture autenticou a sessão. A rota de vínculo emitiu o convite e `/start` produziu `sendMessage` para o chat sintético no transporte simulado. |
| Prévia de texto e reentrega | Prévia de R$ 18,50, link para conferência e botão de confirmação. Reentrega deixou uma única pendência e zero lançamentos antes da confirmação. |
| Confirmar e repetir o toque | `answerCallbackQuery` confirmou o toque. `editMessageText` atualizou a mensagem original, sem botões, e o banco registrou uma despesa de `-1850` centavos na conta esperada. O segundo toque manteve um lançamento. |
| Foto e OCR | O transporte simulado respondeu ao `getFile` e ao download de um PNG sintético. O OCR local gerou prévia da Padaria Ipê de R$ 28,70 e o banco registrou o anexo. |
| Desvincular e vincular novamente | `DELETE` removeu o vínculo. Uma nova mensagem no intervalo não gerou prévia, resposta ou escrita. Após vincular novamente, o botão da geração anterior recebeu apenas confirmação de toque e não gerou lançamento. |
| Regressões existentes | Vínculo e isolamento, entrega repetida, confirmação concorrente, PDF texto e escaneado, revisão de comprovante, comportamento do webhook legado e recuperação após falha de persistência. |

O circuito interceptou o cliente externo na fronteira da Bot API. Foram verificados método HTTP, destino, corpo JSON, vínculo ao identificador da mensagem e tamanho do `callback_data`. O circuito bloqueou `fetch` fora do simulador e registrou zero tentativas. A aceitação das chamadas e a exibição das respostas no cliente Telegram permanecem sem prova na R9.

## Reprodução

O [launcher local](../../../.vercel/verificar-telegram-retomada-r9.mjs) carrega o `.env` da extração, valida todos os URLs de banco efetivos antes do primeiro acesso, consulta a identidade do banco e TLS e só então inicia a suíte. O [caso HTTP suplementar](../../../.vercel/telegram-circuito-http-r9.test.mjs) usa dados sintéticos e fica fora da suíte versionada. Para reproduzir, use uma extração de `git archive 275ed4a`, as dependências locais e uma configuração do PostgreSQL sintético já validada. Com a extração em `.vercel/telegram-r9-fonte-275ed4a`, execute na raiz da extração:

```powershell
& ..\node22\node-v22.23.5-win-x64\node.exe .\.vercel\verificar-telegram-retomada-r9.mjs `
  tests/telegram-vinculo.test.mjs tests/telegram-webhook.test.mjs `
  tests/telegram-retry-atomico.test.mjs tests/netlify-telegram.test.mjs `
  tests/comprovante-campos-seguros.test.mjs .vercel/telegram-circuito-http-r9.test.mjs
```

| Artefato local | SHA-256 |
| --- | --- |
| `telegram-r9-fonte-275ed4a.tar` | `3e4676ecf7be008abf1d4214d9f88a6ed985113cae80eae0c0aba758c7f50f94` |
| `telegram-retomada-r9-1796692361883.tap` | `487226fbc94bfc21b432dc3b52bb82f2e7e7f373e11cd9580961e416b4098ad1` |

## Aceite pendente

Com bot e chat isolados e autorizados, preparar a homologação pelo cofre, verificar a identidade do bot e o destino do webhook, vincular um titular sintético e executar o circuito no chat privado. Registrar a prévia de texto e anexos entregue no cliente, a confirmação e o lançamento único no app, o reenvio e o comportamento após a revogação, com segredos e identificadores privados omitidos das evidências.
