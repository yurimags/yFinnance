# Recusa de recriação destrutiva — 07/12/2026

Alvo exclusivo: PostgreSQL 17.6 local, `127.0.0.1:55437`,
`yf_lancamento_sintetico`. Nenhum comando foi executado em produção.

A revisão do CLI encontrou um defeito concreto adicional: `contarRegistro`
consultava somente cinco views lógicas pela conexão crua e convertia qualquer
erro em zero. Na presença da cifra, a falta do contexto de chaves fazia a view
falhar, ocultando os dados da guarda de `--recriar-registro --confirmar`.

Reprodução somente leitura no laboratório antes do corretivo:

```json
{"assinantes_fisicos":2,"contagens":{"assinantes":0,"admins":0,"stripe_eventos":0,"admin_sessoes":0,"admin_auditoria":0},"risco_recriar":true}
```

Não se executou o DROP defeituoso. A implementação corrigida inventaria as
tabelas físicas pelo catálogo, incluindo tabelas futuras, e exclui apenas o
histórico de migrations da contagem. Identificadores são citados por `format`
no Postgres a partir de parâmetros. A transação configura o escopo RLS. Qualquer
erro interrompe a operação; não representa uma tabela vazia.

Na tentativa explícita de recriação, locks exclusivos das tabelas permanecem
na mesma transação da contagem/decisão e do possível DROP. Escritas concorrentes
aguardam até a decisão, em vez de entrarem na janela entre conferir e apagar.
O modo seco libera os locks por rollback. Schema sem dados ainda pode ser
recriado; o caminho normal de banco novo permanece disponível.

Prova do CLI corrigido no mesmo laboratório: contou duas linhas de assinantes,
um operador, sessões e trilha, **oito linhas no total**, e recusou a recriação
antes do DROP. Dados e servidor de QA permaneceram disponíveis.

`tests/preparar-banco-protecao.test.mjs`: dois testes reais passaram. O primeiro
conta conteúdo cifrado sem chave de decifragem na conexão crua, inclui tabela
adicional e observa em `pg_stat_activity` a escrita bloqueada; o rollback libera
a escrita e as duas linhas permanecem. O segundo usa `yf_runtime` sem SELECT na
tabela adicional e exige `42501`, preservando o conteúdo. Não há simulação de
sucesso do driver nem apagamento de dados reais.
