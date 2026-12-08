# Perfil PostgreSQL na retomada da R9

Em 07/12/2026, o laboratório usou Node 22.23.5, PostgreSQL 17.6 por TLS e um titular sintético. O cliente HTTP exercitou o roteador, a sessão, a cifra e o banco reais. A instrumentação contou chamadas de `pg.Client.query` sem gravar instruções, parâmetros, conteúdo das respostas ou credenciais. Cada faixa tem três amostras sequenciais na mesma fixture. A instância local usa um titular por servidor. O caminho hospedado acrescenta a consulta de registro e, quando necessário, a preparação do tenant.

## Sensibilidade a idas ao banco

| Leitura | Comandos PostgreSQL por chamada | Tempo original | Com 25 ms adicionados por comando |
| --- | ---: | ---: | ---: |
| Saúde | 0 | 2–4 ms | 1 ms |
| Sessão do titular (`/api/auth/eu`) | 15 | 19–27 ms | 462–495 ms |
| Contas | 15 | 20–26 ms | 464–487 ms |
| Estado do painel | 75 | 100–143 ms | 2.336–2.395 ms |

O estado do painel usou 15 transações separadas: duas no roteador e 13 no handler. Cada transação executou cinco comandos: início, configuração de schema/escopo, configuração de cifra, operação SQL e commit. O tempo acrescido é uma intervenção no cliente do laboratório, sem relação calibrada com a latência real do Neon ou da Netlify. [Rota de estado](../../../src/http/api.mjs) · [Transações](../../../src/core/banco.mjs) · [Cronometragem hospedada](latencia-netlify-retomada-r9.md)

## Experimento com uma transação somente leitura

Um segundo ensaio, no mesmo tipo de fixture, envolveu apenas o handler já existente de `GET /api/estado` em uma transação `READ ONLY` com o escopo e a cifra da aplicação. O roteador, a verificação de sessão e o PostgreSQL continuaram reais. Cada uma das 12 respostas do ensaio teve HTTP 200 e corpo igual ao controle.

| Execução do estado | Comandos | Transações totais | Tempo original | Com 25 ms por comando |
| --- | ---: | ---: | ---: | ---: |
| R9 | 75 | 15 | 88–94 ms | 2.348–2.376 ms |
| Handler em uma transação de leitura | 27 | 3 | 50–74 ms | 866–891 ms |

O handler evitou 48 comandos, **64% do total** no laboratório. O experimento não mediu contenção de pool sob concorrência, comportamento sob falha no meio da transação ou impacto no tempo de preparação de instâncias da Netlify. O protótipo ficou fora do código entregue e dos deploys. O resultado sustenta trabalhar primeiro no número de viagens sequenciais de `/api/estado`, com testes de falha, RLS e concorrência antes de qualquer publicação.

## Reprodução

A partir da worktree de lançamento, o lançador ignorado valida os três DSNs efetivos, quando presentes, e confirma `current_database()` no PostgreSQL sintético TLS. Os programas de diagnóstico criam e removem o próprio schema. A intervenção adiciona atraso somente ao processo do ensaio.

```powershell
$node = '.vercel/node22/node-v22.23.5-win-x64/node.exe'
& $node '.vercel/retomada-r9-testar-isolado.mjs' '.vercel/retomada-r9-estudo-sql.test.mjs'
& $node '.vercel/retomada-r9-testar-isolado.mjs' '.vercel/retomada-r9-estado-transacao.test.mjs'
```

Amostras locais em `.vercel/retomada-r9-estudo-sql.json` e `.vercel/retomada-r9-estado-transacao.json`. Os dois casos de diagnóstico executaram com saída 0.

SHA-256 das amostras: `1711e2708307dfdc0eb03e9ee807999f7f486e2413b1819e5fcc653f902d318f` (perfil por rota) e `da1d04eb725130ac62aa3135033017e00dac823c80ff6209f441479635de2520` (ensaio comparativo).
