# Regressões A12-206 a A12-211 — 07/12/2026

Escopo autorizado: fortalecer testes existentes de confiança Telegram, vínculo do token ao tenant, compensação de provisionamento, propriedades do calendário, renda retroativa e importação não vácua. Alterados somente cinco arquivos de testes, sem fonte de produção, README, limites, skips ou serviços externos. Banco: `.env` sintético do candidato, PostgreSQL 17.6 TLS local em `127.0.0.1:55437`.

| ID | Prova introduzida |
|---|---|
| A12-206 | Mensagem de texto manual, configuração direta ligada, valor exato, conta Nubank e categoria presentes, confiança **70** e zero lançamentos. Ausência de conta/categoria/valor ou confirmação obrigatória de IA não pode explicar a pendência. O recíproco existente com `hoje` permanece e precisa lançar. |
| A12-207 | O próprio caso TOKEN cria/autentica os dois donos e prova 200 nos respectivos Hosts. Além do token real de Alice recusado no Host de Bruno, usa o emissor real com claims/família válidas da sessão de Bruno, variando apenas `ten`: controle correto recebe 200; tenant divergente, 401. Isso impede a guarda de família da sessão de esconder a retirada da guarda de tenant. |
| A12-208 | Trigger de observação no **registro temporário** guarda o tenant realmente sorteado pela tentativa que falha na senha. O teste exige exatamente um observado e `schemaExiste(falho) === false`, além do registro revertido e Alice preservada. Não compara catálogo global sujeito a outras suítes. Se houver regressão, limpa somente o schema sintético observado depois da asserção falhar. |
| A12-209 | Duas propriedades de fatura usam listas explícitas de dias por mês comum/bissexto para 1900, 2000, 2024, 2026 e 2100. O esperado vem de enumeração/slice e avanço de referência local; não usa nenhum helper `datas.*`, `ultimoDiaDoMes`, `montar` ou função de produção para formar o oráculo. Conserva as mesmas bordas e domínio de datas. |
| A12-210 | Provisionamento de renda iniciada em 2024, hoje `2026-03-20`, deve criar exatamente quatro salários de 450.000 centavos, com datas **2025-12-05, 2026-01-05, 2026-02-05 e 2026-03-05**. Zero ou janela truncada não passam no antigo teto. |
| A12-211 | Cada um dos seis extratos sintéticos precisa ter itens aceitos na primeira prévia e aumentar o banco exatamente pelo número de hashes aceitos distintos. A segunda importação continua obrigada a recusar e deixar a contagem inalterada. A condição que pulava silenciosamente a primeira confirmação foi removida. Não muda N-6/D-7. |

Validação focal: os **7 casos selecionados passaram**, zero falhas/skips, em 58,7 segundos, incluindo as duas propriedades de fatura e o caso TOKEN executado sem o caso SUBDOMÍNIO anterior. Nenhum teste troca configuração ou código de produção para passar. `git diff --check` dos cinco arquivos não encontrou erro.

Validação completa dos cinco arquivos: **69/69 passaram**, zero falhas, cancelamentos ou skips, em **87,0 segundos**, com código de saída 0. Comando executado:

```powershell
node --import=./tests/setup.mjs --test --test-reporter=tap --test-concurrency=1 tests/telegram-webhook.test.mjs tests/multiassinante.test.mjs tests/provisionar.test.mjs tests/propriedades.test.mjs tests/renda.test.mjs
```

Saída completa: [auditoria-regressoes-206-211.tap](auditoria-regressoes-206-211.tap). Esse resultado cobre os arquivos desta frente; não substitui a execução final integrada de todo o repositório.

Revisão `test-guard`: cada mudança responde à vacuidade original; oráculos de calendário independentes; HTTP e persistência reais; o trigger somente observa a fronteira PostgreSQL e não substitui helper de domínio. Os novos controles positivos eliminam explicações alternativas para as recusas. Não se executaram mutações nas fontes de produção, conforme a restrição desta frente.
