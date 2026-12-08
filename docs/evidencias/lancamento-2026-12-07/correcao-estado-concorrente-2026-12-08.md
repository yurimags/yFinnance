# Correção da concorrência de /api/estado — 08/12/2026

Base local `b0dd23f`. Revisão funcional desta rodada `1ee083de0b6984e48f9fc20f9deb318562156f82`. A referência de homologação segue em `275ed4a`. Os ensaios usaram Node 22.23.5 e PostgreSQL 17.6 TLS no banco sintético `127.0.0.1:55437/yf_lancamento_sintetico`. [Diagnóstico do protótipo](validacao-retomada-r9-2026-12-08.md) · [Referência publicada](deploy-homologacao-r9.json)

## Coordenação e integridade

O handler usa `REPEATABLE READ READ ONLY`. No início da transação, tenta obter a trava PostgreSQL compartilhada do ciclo do titular imediatamente. O DELETE usa a mesma chave em modo exclusivo. Se a tentativa encontrar um ciclo ocupado, a primeira transação termina e devolve a conexão ao pool do runtime. A requisição aguarda no pool de coordenação existente e só abre o snapshot depois de obter a trava. O caminho sem conflito dispensa o pool de coordenação.

A consulta final de integridade usa um savepoint quando já existe uma transação. PostgreSQL pode reverter apenas essa consulta e confirmar o snapshot. A resposta conserva `integridade.ok=false` com o diagnóstico público de conectividade quando a falha é recuperável. Falhas intermediárias em consultas de estado geram rollback e erro público genérico. [Coordenação](../../../src/core/ciclo-tenant.mjs#L16) · [Diagnóstico](../../../src/core/banco.mjs#L390)

| Ensaio HTTP com PostgreSQL real | Resultado |
| --- | --- |
| Snapshot aberto antes do DELETE | `pg_locks` observou o DELETE à espera da trava exclusiva. GET 200, DELETE 200 e GET posterior 404. Schema e registro removidos. |
| DELETE com a trava exclusiva antes do snapshot | O GET entrou na fila da coordenação com todos os clientes do runtime ociosos. DELETE 200, leitura em voo 404 igual à posterior. |
| Escrita concorrente, cifra e RLS | A leitura manteve configuração e contagem anteriores. O GET seguinte viu a escrita inteira. O papel `yf_runtime` tinha RLS ativa e a tabela física de outro titular retornou zero sob o escopo corrente. |
| Falhas SQL | Falha intermediária retornou 500 genérico e `ROLLBACK`. Falha na consulta final retornou 200 com diagnóstico de conectividade e `COMMIT` efetivo. As leituras seguintes passaram pelo mesmo pool. |

Os dois testes iniciais ficaram vermelhos na base em `READ COMMITTED` sem a trava do snapshot. O histórico anterior também guarda duas reproduções do deadlock do protótipo. No candidato final, a rodada dirigida passou **4/4**, incluindo a verificação documental do inventário de testes. [Corridas de exclusão](../../../tests/exclusao.test.mjs#L318) · [Snapshot e integridade](../../../tests/estado-transacao.test.mjs#L8)

## Espera no pool

Dois titulares sintéticos com RLS e pool de runtime aquecido de duas conexões. Cada condição teve 24 respostas HTTP 200. A instrumentação tomou o tempo de `pool.connect()` até a entrega do cliente dentro do handler. O tempo HTTP inclui autenticação. Houve 20 comandos por handler e um empréstimo do runtime em cada chamada sem conflito. O perfil anterior contava 65 comandos no handler original.

| GETs simultâneos | Empréstimo runtime p50 / p95 / máx. | HTTP total p50 / p95 | Empréstimos que encontraram o pool ocupado |
| ---: | ---: | ---: | ---: |
| 1 | 0,06 / 0,20 / 0,26 ms | 40,15 / 49,52 ms | 0 de 24 |
| 3 | 3,33 / 32,45 / 33,72 ms | 50,93 / 84,38 ms | 24 de 24 |
| 8 | 50,23 / 116,51 / 120,56 ms | 118,34 / 195,68 ms | 24 de 24 |

No controle de contenção, uma conexão independente manteve a trava exclusiva de um titular e duas leituras desse titular chegaram durante a espera. A primeira gastou **236,40 ms** no SQL de aquisição da trava compartilhada. A segunda gastou **253,48 ms** para obter a conexão de coordenação. As duas conexões do runtime estavam ociosas enquanto as leituras aguardavam, e o outro titular respondeu 200 em **46,59 ms**. Após soltar a trava, os dois pedidos pendentes devolveram 200. A duração da trava foi induzida pelo ensaio. Os percentis descrevem amostras locais. [Perfil anterior](perfil-postgres-retomada-r9.md)

## Suíte integral isolada

**1.398/1.398 testes aprovados**, zero falhas, cancelamentos, pulos e TODOs em 417,72 s. Concorrência 4, código de saída 0. Foram conferidos por SHA-256 os mesmos 380 arquivos antes e depois da campanha. A primeira campanha aprovou 1.396/1.397 e detectou a entrada da nova suíte ausente no README. A rodada final incluiu a entrada e a regressão em que o DELETE chega primeiro.

~~~powershell
$node = '.vercel/node22/node-v22.23.5-win-x64/node.exe'
$launcher = '.vercel/verificar-telegram-retomada-r9.mjs'
& $node $launcher '--test-name-pattern=ESTADO:|DELETE aguarda o snapshot|estado libera o runtime|tabela de suítes' tests/estado-transacao.test.mjs tests/exclusao.test.mjs tests/local.test.mjs
& $node $launcher '.vercel/estado-r9-pool.test.mjs'
& $node '.vercel/executar-suite-estado-isolada.mjs'
~~~

O lançador integral confirma todos os DSNs de teste efetivos, banco e TLS e executa `--import=./tests/setup.mjs --test --test-concurrency=4 --test-reporter=tap` sem filtros. Os artefatos brutos são locais, sob `.vercel/`.

| Arquivo local | SHA-256 |
| --- | --- |
| `telegram-retomada-r9-1796700699058.tap` · controle vermelho | `1980dfe839a67cd85078ce88ac4ff1da19c501f25484305c9075e499c86a5eba` |
| `telegram-retomada-r9-1796701271666.tap` · foco final | `72ab2505e4d4a5c20f36b4ca68605499eede85605f4cce0c4341fa1738cdf713` |
| `telegram-retomada-r9-1796701298995.tap` · medição | `0422580915aa8530ee00aa311f81ea2027c2cec0732a4c89e5cd05c2f1e55093` |
| `estado-r9-pool.test.mjs` · coletor | `8691e59260f2ca67de7e614a699cccbbacb18b8320918350925717a138f1fc7e` |
| `estado-r9-pool.json` · agregado | `04f7888c1cb0c78af1ae4cd3b4151ced465fe83d66b93eea4a775fc33ffca9b1` |
| `executar-suite-estado-isolada.mjs` · lançador | `f41e92ccad85b0d8a5f7b2fc29db1d76e6fcfb032f50163d4bc7f924946e00c0` |
| `estado-r9-suite-final-fontes.txt` · hashes da fonte | `ec47ef8407cfe047787411047f25e367d4b6c2ea152439eaf6eb59ee4d6f23e7` |
| `suite-estado-r9-1796700808266.tap` · primeira campanha | `12cd8a30ecad464a1f337252ae046476a359ffe1a672b19ced3098b9d2e7daff` |
| `suite-estado-r9-1796701321487.tap` · suíte final | `bf034918db2ea274c25067c468d7a04f33dbb331b4980e249d9e3b2b39440079` |

A rodada teve zero deploys, pushes e gastos. Produção e credenciais foram preservadas. `C:\financas` manteve HEAD `1c06106`, 18 entradas no status e o mesmo hash dessa listagem. A pesquisa de hospedagem preexistente na worktree conservou o SHA-256.
