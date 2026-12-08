# Retomada da R9 em 08/12/2026

A worktree de lançamento começou em `cc85d50`. A revisão funcional local é `a93817a`, com a suíte histórica de 1.395/1.395 testes. A referência publicada em homologação segue sendo `275ed4a`. Esta rodada executou somente ensaios locais e manteve as variantes de `/api/estado` em arquivos ignorados pelo Git. [Retomada anterior](../../EXECUCAO-LANCAMENTO-2026-12-07.md) · [Manifesto da suíte anterior](suite-local-retomada-r9.json) · [Manifesto da homologação](deploy-homologacao-r9.json)

## GET /api/estado

**A transação somente leitura com snapshot repetível foi reprovada para publicação.** O DELETE do titular entrou em deadlock em duas execuções quando encontrou uma leitura com a transação já aberta. O controle com a rota de `a93817a` confirmou o DELETE e devolveu o 404 neutro à leitura em andamento.

Os ensaios usaram Node 22.23.5, PostgreSQL 17.6 por TLS em `127.0.0.1:55437/yf_lancamento_sintetico`, API HTTP real e fixtures próprias. O lançador validou o destino e o TLS dos dois DSNs efetivos antes dos testes. O protótipo envolveu apenas o handler existente em `transacao`. O roteador continuou responsável pela sessão e pelo tratamento HTTP. [Rota](../../../src/http/api.mjs) · [Transação](../../../src/core/banco.mjs) · [Roteador](../../../src/http/rotas.mjs)

| Controle | Resultado observado |
| --- | --- |
| Escrita concorrente enquanto a leitura estava pausada após obter as configurações | A escrita alterou configuração e número de contas em um commit. `READ COMMITTED` misturou a configuração anterior com a contagem nova. `REPEATABLE READ` manteve configuração e contagem anteriores até o fim do GET. O GET seguinte viu os dois valores novos. |
| RLS com dois titulares e um pool partilhado | `yf_runtime` sem superusuário ou BYPASSRLS, RLS ativa, schema e escopo corretos. View e tabela física do outro titular retornaram zero nos dois sentidos. Os corpos em repouso foram iguais aos do controle. |
| Pool sob concorrência | Dois leitores ocuparam dois clientes distintos. Oito pedidos entraram na fila de um pool com teto dois. Após liberar os leitores, os dez pedidos responderam 200 com os dados do próprio titular. A fila voltou a zero e os dois clientes ficaram ociosos. |
| Falha intermediária e modo somente leitura | PostgreSQL emitiu `22012` na consulta intermediária e `25006` na tentativa de escrita. Ambos produziram 500 genérico e rollback explícito em um cliente. Uma nova leitura e uma escrita normal pelo mesmo pool passaram. |
| Falha na última leitura de integridade | Tanto no controle quanto no protótipo, o HTTP foi 200 com `integridade.ok=false` e a próxima leitura recuperou. O controle executou `ROLLBACK` na consulta isolada. No protótipo o comando `COMMIT` retornou a etiqueta `ROLLBACK`, pois o diagnóstico absorveu o erro SQL dentro da transação abortada. |
| DELETE em andamento após a primeira consulta do handler | No protótipo, `pg_locks` confirmou a espera pela leitura. Ao retomá-la, o PostgreSQL detectou deadlock, o DELETE retornou 500 e a conta seguiu acessível. As duas execuções repetiram o resultado. No controle, DELETE 200, GET em voo 404, GET posterior 404, schema e registro ausentes. O segundo titular respondeu 200 em todos os ensaios. |

A prova dirigida aprovou 6/6 testes, incluindo os resultados esperados de falha. Outras 61/61 regressões de exclusão, hospedagem, multiassinante e tratamento de dados em erros passaram com o protótipo carregado. O caso suplementar que posiciona o DELETE depois da abertura da transação passou 1/1 no controle e falhou 0/1 em cada execução do protótipo.

A repetição do perfil contou **75 → 27 comandos** PostgreSQL, em **15 → 3 transações** no ciclo HTTP, incluindo a autenticação. As 12 respostas foram 200 e iguais ao controle na fixture estável. Os tempos sem atraso variaram de 84–88 ms no controle e 39–64 ms no protótipo. Com 25 ms experimentais por comando, de 2.343–2.372 ms e 867–872 ms, respectivamente. A coleta é local, de três amostras por condição. [Perfil anterior](perfil-postgres-retomada-r9.md)

Antes de integrar, validar o ordenamento entre o snapshot de leitura e a exclusão do tenant. O novo ensaio deve preservar o 404 após a remoção, impedir o deadlock, verificar o desfecho da transação de integridade e medir espera adicional de pool e de ciclo. A suíte integral de 1.395 é evidência da correção anterior.

## Telegram

**24/24 aprovados**, sem falhas, pulos, cancelamentos ou TODOs, em 89,88 s. O circuito HTTP com PostgreSQL real e Bot API simulada repetiu vínculo por sessão, prévias de texto e OCR, confirmação única, reentrega e revogação. O circuito bloqueou acesso externo e verificou zero tentativas.

O aceite real segue pendente de bot separado, chat privado de homologação e autorização de envio para esse chat. A autorização e os recursos ainda não constam nas evidências disponíveis. O bot historicamente conhecido está vinculado à produção antiga. [Circuito e inventário anteriores](telegram-retomada-r9.md)

## Backup

A repetição local autenticou os dois pacotes sintéticos, com recibo e hashes válidos. O produtor aceitou **41.012.270 bytes** e recusou **78.853.358 bytes** acima do teto individual de **40 MiB**. A sentinela distinguiu excesso de tamanho, execução ausente e execução com falha. Os arquivos temporários gerados foram removidos pelo ensaio. [Método, limites e consulta anterior do destino](backup-retomada-r9.md)

O teste de ida e volta com pacote sintético de aproximadamente 79 MB depende de destino privado acessível, quota com custo zero e janela autorizada. Nenhum desses itens foi confirmado nesta retomada. Operação recorrente, custódia e entrega de alerta mantêm seus portões próprios. [Runbook](../../OPERACAO-RECUPERACAO.md)

## Reprodução e preservação

A partir da worktree de lançamento, com o ambiente sintético TLS já preparado. Os nomes de TAP abaixo seguem a convenção do lançador compartilhado.

~~~powershell
$node = '.vercel/node22/node-v22.23.5-win-x64/node.exe'
$launcher = '.vercel/verificar-telegram-retomada-r9.mjs'
& $node $launcher '.vercel/retomada-r9-estado-verificacao.test.mjs'
& $node $launcher '--import=./.vercel/retomada-r9-estado-repetivel.mjs' tests/exclusao.test.mjs tests/hospedado.test.mjs tests/multiassinante.test.mjs tests/vazamento-erro.test.mjs
$env:YF_PG_POOL_MAX = '3'
$env:YF_ESTADO_CONTROLE = '1'
& $node $launcher '--test-name-pattern=^ESTADO:' '.vercel/retomada-r9-estado-exclusao.test.mjs'
Remove-Item Env:YF_ESTADO_CONTROLE
& $node $launcher '--import=./.vercel/retomada-r9-estado-repetivel.mjs' '--test-name-pattern=^ESTADO:' '.vercel/retomada-r9-estado-exclusao.test.mjs'
Remove-Item Env:YF_PG_POOL_MAX
~~~

| Artefato local sob `.vercel/` | SHA-256 |
| --- | --- |
| `retomada-r9-estado-verificacao.test.mjs` | `85a63fbe7bc6673b2b0ba523d5ec257c2b8636f7f5db79319b77a058edaac534` |
| `retomada-r9-estado-exclusao.test.mjs` | `1aa6e552ad928703cf8fb955e008c4d7dcabd86405599a8a771f0ca32075eb10` |
| `retomada-r9-estado-repetivel.mjs` | `84d5cdfe21e926e2a9e2a5f20f854887058469cbe0f9a9b3f9617fe638853e6d` |
| `telegram-retomada-r9-1796700250566.tap` · transação | `29ed9644de0dad343f45d05a99471e0446092488a8d444ca4ade9fab1e8e2a08` |
| `telegram-retomada-r9-1796700285182.tap` · regressões | `f3a3be78a034d38e03e0b0c5db1d84b1b435ada632674e0072d5734ac0aa249d` |
| `telegram-retomada-r9-1796700356426.tap` · primeiro deadlock | `bc552551e43bf67d6e59c314a153fb3dac76b2be0f5aaac742cd2963fcc1991c` |
| `telegram-retomada-r9-1796700399786.tap` · deadlock repetido | `e6fea8afbf2fe6da3ac5ecd0ef56b18c53b7b9bfcf0b55af412ca9ce0b6634fc` |
| `telegram-retomada-r9-1796700399787.tap` · controle | `00d2c8a17f4b15d9431ceed5a1f044b6d730be8e3b7a4dc80b633d8488b0f4fd` |
| `retomada-r9-estado-transacao-repetivel.json` · perfil | `a34f90e5fd3e5768f7300eebede60ec1cbd7dcc8e8efd24fc88aa0c07a02f6bf` |
| `telegram-retomada-r9-1796700119116.tap` · circuito Telegram | `1c23ecedf0edb25f2563b72236220f20cdb2d8d3df47fb0e9219ab4768ef33ce` |
| `backup-retomada-r9/capacidade-2026-12-08.json` | `9a9025ed48d08863c3801356a5a9546e50f872cb49fe76ae39e857bc74d0dd10` |

O HEAD de `C:\financas` permaneceu em `1c06106`, na branch `redesenho/parte-3`, com as mesmas 18 entradas no status e o mesmo SHA-256 da listagem. A pesquisa de hospedagem preexistente na worktree manteve o SHA-256. A rodada teve zero deploys, pushes, mensagens reais, uploads, mudanças de credenciais e gastos.
