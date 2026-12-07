# Busca e paginação sobre o armazenamento cifrado

## Falha e causa medida

A suíte `suite-2026-12-07T16-04-37-580Z.tap` reprovou a busca full-text em
3.761,31 ms, acima do teto original de 3.600 ms. O diagnóstico começou somente
após encerrar essa suíte. Nenhum limite foi aumentado.

O bootstrap de cifra remove a coluna gerada física `busca`, junto ao seu GIN,
e a projeta na view a partir do conteúdo decifrado. `transacoes.listar` fazia
o filtro na consulta da página e o repetia na consulta separada de contagem.
O custo não era apenas duas viagens: cada plano avaliava o FTS sobre as 50.000
linhas cifradas.

O perfil reutilizou exatamente `bancoGrande` de `tests/desempenho.test.mjs`, em
schema sintético próprio, no lab TLS `127.0.0.1:55437/yf_lancamento_sintetico`.
Nenhum navegador ou suíte pesada concorria. Os SQLs reais, parâmetros e planos
`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` estão em
[`fts-perfil-baseline.json`](fts-perfil-baseline.json).

| Consulta no mesmo perfil | Tempo SQL EXPLAIN | Avaliações do filtro FTS |
|---|---:|---:|
| Página antiga | 1.124,314 ms | 50.000 |
| COUNT antigo | 1.078,989 ms | 50.000 |
| Candidata com conjunto filtrado materializado | 1.138,189 ms | 50.000 uma vez |

O tempo de cliente da listagem antiga foi 2.143,20 ms; a consulta candidata
levou 1.457,56 ms. Ambas devolveram os mesmos 400 IDs e total 6.250. Esses
tempos do perfil isolado não devem ser confundidos com a falha na suíte completa
sob contenção.

## Correção e regressão

`src/dominio/transacoes.mjs`: quando há filtro, uma CTE `filtradas materialized`
contém somente ID e chave de ordenação. Página e contagem reutilizam esse
conjunto. Somente a página é hidratada pela view. A contagem é preservada mesmo
com OFFSET além do fim ou filtro sem resultados; a linha sentinela e o campo
`__yf_total` nunca saem como lançamento. O caminho sem filtro conserva a página
limitada e a contagem física existente.

Não houve migration, índice em texto claro, nova coluna persistida, mudança de
RLS/cifra, relaxamento de filtro ou carregamento integral de linhas no cliente.
O conjunto materializado existe apenas durante a consulta. A cifra ainda exige
uma passagem sobre as linhas para avaliar FTS; esta correção elimina a segunda,
sem afirmar desempenho de índice FTS sobre texto protegido.

O novo `tests/transacoes-busca-plano.test.mjs` primeiro reprovou no código antigo:
dois predicados FTS no plano real, em vez de um. Os dois testes semânticos/RLS já
passavam. Prova: [`fts-regressao-red.tap`](fts-regressao-red.tap).

As regressões verificam também:

- limite de linhas efetivamente recebidas do Postgres, antes de possível slice;
- total e página vazia, incluindo ausência completa de correspondências;
- busca sem acento/prefixo, filtros compostos e ordem por conta/categoria/caixa;
- ausência de metadado interno no retorno;
- acesso sob `yf_runtime` e total zero quando o escopo pertence a outro tenant.

## Validação

`node --import=./tests/setup.mjs --test --test-concurrency=2 tests/transacoes-busca-plano.test.mjs tests/dominio.test.mjs`:
**51/51 passaram, zero falhas e zero skips**, em 58.851 ms.
[`fts-regressao-green.tap`](fts-regressao-green.tap).

`node --import=./tests/setup.mjs --test tests/desempenho.test.mjs`:
**2/2 passaram, zero falhas e zero skips**, em 78.931 ms.
[`fts-desempenho-green.tap`](fts-desempenho-green.tap).

| Cenário de 50.000 | Medida final | Teto original |
|---|---:|---:|
| Primeira página | 863,02 ms | 1.600 ms |
| Última página | 911,40 ms | 2.000 ms |
| Busca FTS | 1.116,70 ms | 3.600 ms |
| Busca sem acento | 1.054,41 ms | 3.600 ms |
| Filtro composto | 2.159,56 ms | 3.600 ms |
| Fluxo de 12 meses | 4.488,90 ms | 6.000 ms |
| Invariantes | 4.503,33 ms | 12.000 ms |

A carga preservou 50.000 lançamentos e levou 16.387 ms. Os dois schemas do
benchmark e o schema do perfil foram descartados pelas fixtures. A execução
final com a guarda adicional de volume SQL e o portão de await passou
**11/11, zero falhas e zero skips**, em 14.180 ms; relatório
[`fts-portoes-final.tap`](fts-portoes-final.tap). Sintaxe dos módulos e
`git diff --check` também passaram.

Suíte integral final `suite-2026-12-07T16-20-46-897Z.tap`: **1.288/1.288**,
zero falhas/pulos, concorrência4. FTS1.525,03 ms; primeira página1.362,86 ms e
última1.665,70 ms, dentro dos mesmos tetos. Carga50mil em18.638 ms.
Estes resultados locais não certificam a latência remota.
