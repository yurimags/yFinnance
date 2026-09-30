# A.9: node

**Data:** 30/09/2026 · **Skill:** `node` · **Alvo:** todo `src/` (exceto `src/web/`, que é cliente) e `api/proxy.mjs`; foco em `src/http/{rotas,multipart,tenants}.mjs`, `src/core/{banco,conexao,env,modo}.mjs`, `src/importadores/{csv,ofx,pdf-fatura}.mjs`, `src/dominio/{importacao,assistente}.mjs`, `src/integracoes/*.mjs`
**Método:** as regras da skill aplicadas ao `.mjs` puro (os exemplos em TypeScript, `close-with-grace`, `p-limit`, `lru-cache` e `env-schema` foram descartados: são dependência nova ou TS, e a regra 8 do produto proíbe). Usadas: `error-handling.md` (nunca engolir erro, fronteiras assíncronas, rejeição não tratada), `async-patterns.md` (promessa solta, `Promise.all`, cancelamento com `AbortController`), `environment.md` (leitura no import vs por chamada, configuração pela metade), `streams.md`/`performance.md` (memória e CPU sobre entrada do cliente) e `caching.md` (cache sem teto). Varredura por `grep` do que o portão `tests/await-esquecido.test.mjs` declara que não mede (`.forEach(async`, `.map(async`, `Promise.all`, `new Promise`, `setTimeout`, `catch {}`, `.catch(() => {})`, estado módulo-global, ouvintes de `error`), leitura de cada ponto achado, e provas por funções puras em `node -e` (parsers, roteador com contexto sem banco, `pg.Pool`/`pg.Client` sem conexão). Nenhum banco, rede ou `npm test` foi tocado. Scripts de prova no scratchpad da sessão, fora do repositório.

## Resumo
| severidade | quantos |
|---|---|
| Crítica | 0 |
| Alta | 3 |
| Média | 1 |
| Baixa | 3 |

O que a skill mais pega aqui é **entrada hostil sobre o laço de eventos**. Os três parsers de extrato rodam síncronos, sobre até 10 MiB escolhidos pelo cliente, com o formato também escolhido pelo cliente (`POST /api/importar/previa`, campo `formato`), e dois deles têm custo quadrático medido: 160 KB de OFX custam 15 s de CPU; 40 KB de PDF custam 0,7 s e crescem ao quadrado; um PDF de 64 KB infla para 64 MB sem teto. Numa função Fluid Compute, que atende requisições concorrentes na mesma instância, um laço bloqueado é indisponibilidade para todos os assinantes daquela instância. O segundo tema é o **`pg` sem ouvinte de `error`**: a queda de conexão que o próprio projeto já mediu no pooler (`Connection terminated unexpectedly`, Fases S e T) derruba o processo inteiro em vez de falhar uma requisição.

## Achados

### A9-01: o pool e os clientes do `pg` não têm ouvinte de `error`, e uma queda de conexão do pooler derruba o processo inteiro
- **Skill de origem:** node (`error-handling.md`: fronteiras assíncronas e erro não tratado)
- **Onde:** `src/core/conexao.mjs:70-74` (o `new pg.Pool` sem `.on('error', …)`); o mecanismo em `node_modules/pg-pool/index.js:51-63` (`makeIdleListener` faz `pool.emit('error', err, client)`) e `node_modules/pg/lib/client.js:202-222` com `_handleErrorEvent` (`this.emit('error', err)`), `pg` 8.23.0 / `pg-pool` 3.14.0
- **Severidade:** Alta
- **Cenário de falha:** o pooler do Supabase encerra uma conexão (reciclagem, pausa do plano grátis, estrangulamento por crédito de burst, queda de rede). Dois desfechos, os dois fatais: (1) a conexão estava **ociosa** no pool: `pg-pool` a remove e emite `error` no `Pool`, que não tem ouvinte; o `EventEmitter` relança, vira `uncaughtException` e o processo morre; (2) a conexão estava **emprestada** (dentro de `transacao()` ou de `#comCliente`): o `pg-pool` tirou o ouvinte ocioso no empréstimo (`index.js:344`), o `Client` chega ao `end` inesperado, rejeita a consulta ativa **e** faz `emit('error')` sem ouvinte, e o processo morre do mesmo jeito. Na Vercel, a instância cai com todas as requisições concorrentes dela (Fluid Compute atende várias por instância), que recebem erro sem ter nada a ver com a conexão perdida; no `servidor-hospedado.mjs` (Docker) o servidor inteiro sai do ar até o orquestrador reiniciar. O gatilho não é hipótese: `docs/ANDAMENTO-FASE-S.md:487` e `docs/ANDAMENTO-FASE-T.md:314` registram 6 `Error: Connection terminated unexpectedly` numa rodada da suíte, classificados como "o pooler derrubando conexão, não código deste repositório". O pooler é de fato a causa da queda; o processo morrer por ela é código deste repositório.
- **Prova:** sem rede, os dois caminhos:
  ```
  $ node -e "...new pg.Pool({connectionString:'postgres://u@127.0.0.1:1/x'}); p.listenerCount('error'); p.emit('error', new Error('Connection terminated unexpectedly'))"
  ouvintes de error no pool: 0
  emit sem ouvinte lança: Connection terminated unexpectedly

  $ node -e "...new pg.Client(...); c.listenerCount('error'); c._handleErrorEvent(new Error('Connection terminated unexpectedly'))"
  ouvintes de error no Client emprestado: 0
  o caminho do fim de conexão lança para fora: Connection terminated unexpectedly
  ```
  `grep -rn "on('error'" src api` devolve só `req.on('error', …)` (`src/app.mjs:418`, `src/http/rotas.mjs:1186`): nenhum ouvinte em pool ou cliente do `pg`. O mesmo vale para `src/ferramentas/preparar-banco.mjs:111,124` e `src/ferramentas/limpar-schemas-de-teste.mjs:96,108` (ferramentas de operador; ali a morte do processo é menos grave, mas pode interromper uma migração no meio).
- **Correção proposta:** em `pool()`, `instancia.on('error', (e) => log.erro('banco', \`conexão ociosa perdida: ${e.code ?? ''} ${e.message}\`))` (o `pg-pool` já removeu o cliente; só falta não morrer). Para o cliente emprestado, um ouvinte no `connect` do pool: `instancia.on('connect', (c) => c.on('error', (e) => log.erro(...)))`; a consulta ativa já é rejeitada pelo `_errorAllQueries`, e `release()` já descarta cliente não consultável (`index.js:392`). Um teste de fumaça sem rede: emitir `error` no pool e no cliente e afirmar que nada lança.
- **Conflita com ADR?** não. O ADR-0060 e a armadilha 64 fixam o pool módulo-global; a correção não muda isso.
- **Status:** aberto

### A9-02: o regex que normaliza o OFX é quadrático, e 160 KB de OFX seguram o laço de eventos por 15 segundos
- **Skill de origem:** node (`performance.md`: trabalho síncrono sobre entrada do cliente bloqueia o laço)
- **Onde:** `src/importadores/ofx.mjs:53`, alcançado por `src/dominio/importacao.mjs:365-366` a partir de `POST /api/importar/previa` (`src/http/api.mjs:388-398`)
- **Severidade:** Alta
- **Cenário de falha:** um titular autenticado (adversário 3 do A.1, cliente pagante) sobe por `POST /api/importar/upload` um arquivo de até 10 MiB com `<OFX><A>` seguido de espaços e um caractere que não é `<`, e pede `POST /api/importar/previa` com `formato: "ofx"`. O formato é escolhido pelo cliente, e `lerOfx` roda síncrono. Em `/<([A-Z0-9._]+)>([^<\r\n]*)(?=\s*<)/gi`, o grupo `[^<\r\n]*` e o `\s*` do lookahead disputam os mesmos espaços: cada recuo do primeiro reabre a varredura do segundo, O(n²). Medido: 80 KB → 3,4 s; 160 KB → 14,9 s (dobrar o arquivo quadruplica o tempo). Extrapolado para o teto de 10 MiB, são horas; na Vercel o `maxDuration` de 60 s corta a invocação, mas até lá o laço da instância está parado, e toda requisição de qualquer assinante servida por ela espera ou cai em 504. A prévia é repetível à vontade sobre o mesmo `arquivo_id`, então um único upload rende quantos bloqueios o cliente quiser pedir.
- **Prova:**
  ```
  $ node ofx-redos.mjs      (lerOfx sobre '<OFX><A>' + ' '.repeat(n) + 'x')
  espacos bytes 10009 ms 56
  espacos bytes 20009 ms 231
  espacos bytes 40009 ms 758
  espacos bytes 80009 ms 3439
  $ node -e "...lerOfx('<OFX><A>' + ' '.repeat(160000) + 'x')"
  160 KB ms 14916
  ```
  O mesmo arquivo tem uma segunda forma quadrática, mais branda: `extrairBlocos` (`ofx.mjs:60-63`) com `<STMTTRN>` aberto e nunca fechado reescaneia até o fim a cada abertura (360 KB → 1,4 s, medido no mesmo script).
- **Correção proposta:** trocar o lookahead por uma varredura linear (quebrar em `<`, e para cada pedaço decidir se é tag de valor), ou no mínimo tirar a sobreposição: `([^<\r\n]*?)(?=[ \t]*(?:\r?\n)?\s*<)` não resolve sozinho; o que resolve é não ter dois quantificadores sobre espaço adjacentes. Em `extrairBlocos`, procurar o fechamento com `indexOf` a partir da abertura e parar no primeiro sem par. Um teste de tempo com 1 MiB de entrada hostil e teto de 1 s.
- **Conflita com ADR?** não. O ADR-0063 reabre a importação por `bytea` e não aceita custo de CPU sem teto.
- **Status:** aberto

### A9-03: o leitor de PDF tem duas varreduras quadráticas e descomprime `FlateDecode` sem teto de saída
- **Skill de origem:** node (`performance.md`, `streams.md`: memória e CPU sobre entrada do cliente)
- **Onde:** `src/importadores/pdf-fatura.mjs:38-44` (`objetos`: o regex `(\d+)\s+(\d+)\s+obj\b` e o `indexOf('endobj')` por ocorrência), `:68` (`zlib.inflateSync(dados)` sem `maxOutputLength`), `:179` (um `slice` + regex por caractere do stream inflado), alcançados por `src/dominio/importacao.mjs:375-376` a partir de `POST /api/importar/previa` com `formato: "pdf_fatura"`
- **Severidade:** Alta
- **Cenário de falha:** mesmo adversário e mesma rota do A9-02, três entradas: (1) um PDF que é `%PDF-` seguido de 10 MiB de dígitos: `\d+` engole a sequência, `\s+` falha, e o recuo percorre tudo de novo a cada posição inicial, O(n²); (2) `%PDF-` seguido de milhões de `1 0 obj` sem `endobj`: cada ocorrência faz um `indexOf` até o fim do arquivo, O(n²); (3) uma **bomba de descompressão**: um objeto com `/Filter /FlateDecode` e um stream de espaços comprimido na razão de ~1000:1. `inflateSync` não tem `maxOutputLength`, então 10 MiB comprimidos pedem ~10 GB; antes disso a instância estoura a memória. Mesmo abaixo do teto de string (~536 MB), cada stream inflado é varrido caractere a caractere com um `slice` e um regex por posição (`:179`), a ~34 ms por MB medidos.
- **Prova:**
  ```
  $ node pdf-redos.mjs     (extrairTexto)
  obj-sem-endobj bytes 320009 ms 165 ...
  obj-sem-endobj bytes 640009 ms 667 ...
  digitos bytes 10009 ms 45 ...
  digitos bytes 20009 ms 187 ...
  digitos bytes 40009 ms 699 ...
  bomba-8MB-inflado  bytes 8248  ms 246  rssMB 70  | ok linhas=1
  bomba-32MB-inflado bytes 32709 ms 971  rssMB 121 | ok linhas=1
  bomba-64MB-inflado bytes 65323 ms 2181 rssMB 260 | ok linhas=1
  ```
  Os dígitos quadruplicam a cada dobra (40 KB → 0,7 s; 10 MiB extrapolado passa de 10 horas). A bomba de 64 KB vira 64 MB e 260 MB de RSS; o mesmo arquivo em 10 MiB mira dezenas de GB.
- **Correção proposta:** `zlib.inflateSync(dados, { maxOutputLength: TETO })` com um teto por stream e um teto somado por arquivo (ex.: 50 MB), recusando com `ErroDePdf` acima dele; em `objetos`, trocar o regex por um que não recue sobre dígitos (ancorar no `obj` e ler os números para trás) e procurar `endobj` uma vez só, avançando o cursor; em `linhasDoStream`, testar o operador sem `slice` por caractere (comparar `charCodeAt` antes de chamar o regex). Testes de tempo e de memória com as três entradas acima.
- **Conflita com ADR?** não. A restrição 2.6 (sem biblioteca de PDF) é mantida; o teto é `node:zlib` da stdlib.
- **Status:** aberto

### A9-04: um CSV de 10 MiB vira 2,3 GB de memória e uma resposta que não cabe numa string
- **Skill de origem:** node (`streams.md`, `performance.md`: amplificação de memória sobre entrada do cliente)
- **Onde:** `src/importadores/csv.mjs:62-87` (`analisar`: um array de strings por campo, e `map`/`filter` que copiam tudo), `:303` e `:319` (`rejeitadas` guarda a linha crua inteira, `bruto: linha`), e `src/dominio/importacao.mjs:370-373` (a prévia devolve `meta.rejeitadas`), serializado com indentação em `src/http/rotas.mjs:982`
- **Severidade:** Média
- **Cenário de falha:** o titular sobe 10 MiB de `x\n` (5 milhões de linhas) e pede a prévia com `formato: "csv_conta"` e `mapeamento: {"data": 0}` (o mapeamento também vem do cliente). `lerCsv` leva o processo a 1,6 GB; `aplicar` rejeita as 5 milhões de linhas guardando cada uma em `rejeitadas`, e o processo chega a 2,3 GB; `JSON.stringify(..., null, 2)` lança `RangeError: Invalid string length`, que vira 500. Numa instância com o limite de memória padrão da Vercel (2 GB, não medido nesta conta), o processo morre por falta de memória antes do 500, levando junto as requisições concorrentes da instância, como no A9-01. A amplificação medida é de ~230 vezes o tamanho do arquivo.
- **Prova:**
  ```
  $ node csv-hostil.mjs 5000000
  arquivo bytes 10000000
  lerCsv ms 2083 rssMB 1636
  proporMapeamento LANCOU RangeError: Maximum call stack size exceeded
  aplicar{data:0} ms 1501 rssMB 2339
  JSON da previa (rejeitadas) LANCOU RangeError: Invalid string length
  ```
- **Correção proposta:** limitar linhas (ex.: 200 mil) e colunas por linha em `analisar`, recusando com `ErroDeCsv` acima disso; em `rejeitadas`, guardar só o número da linha e o motivo, e devolver no máximo as primeiras N (com a contagem total ao lado). Um teste com o arquivo acima afirmando `ErroDeCsv` e RSS abaixo de um teto.
- **Conflita com ADR?** não.
- **Status:** aberto

### A9-05: `Math.max(...linhas)` e `push(...linhas)` estouram a pilha a partir de ~124 mil linhas, e um extrato grande legítimo leva 500
- **Skill de origem:** node (`error-handling.md`: erro de programação que vira falha opaca)
- **Onde:** `src/importadores/csv.mjs:201` (`Math.max(...linhas.map((l) => l.length))`, chamado sempre por `inspecionar` em `src/dominio/importacao.mjs:227`) e `src/importadores/pdf-fatura.mjs:247` (`linhas.push(...linhasDoStream(conteudo))`)
- **Severidade:** Baixa
- **Cenário de falha:** um CSV legítimo de ~125 mil linhas (cerca de 80 bytes por linha, dentro do teto de 10 MiB: um extrato de anos de uma conta movimentada) é enviado e inspecionado. O espalhamento passa o limite de argumentos do V8, lança `RangeError: Maximum call stack size exceeded`, que não está em `ERROS_DO_CLIENTE`, e o titular recebe 500 "erro interno do servidor" em vez de uma mensagem sobre o tamanho do arquivo. O mesmo vale para um stream de PDF com mais de ~124 mil linhas visuais.
- **Prova:** o limite medido e o estouro no fluxo real:
  ```
  $ node -e "...binária sobre Math.max(...new Array(m).fill(1))"
  limite do spread ~ 124081 node v24.19.0
  $ node csv-hostil.mjs 200000
  proporMapeamento LANCOU RangeError: Maximum call stack size exceeded
  ```
  (medido no Node 24 local; o limite depende da pilha e é da mesma ordem no Node 22).
- **Correção proposta:** `linhas.reduce((m, l) => Math.max(m, l.length), 0)` e um laço `for … of` com `push` item a item. O teto de linhas do A9-04 também fecha este caminho.
- **Conflita com ADR?** não.
- **Status:** aberto

### A9-06: o despacho da rota é uma cadeia solta, então o roteador resolve antes de a resposta existir, e o teste do adaptador certifica isso contra um dublê
- **Skill de origem:** node (`async-patterns.md`: promessa não devolvida nem aguardada)
- **Onde:** `src/http/rotas.mjs:955-1025` (`lido.then(...).catch(...).finally(...)` sem `return` nem `await` dentro de `interno`); o contrato contrariado em `api/proxy.mjs:424-428` e em `tests/adaptador.test.mjs:191-210`
- **Severidade:** Baixa
- **Cenário de falha:** no estilo Node, `atender` faz `await manipular(entrada, saida)` com o comentário "devolver antes de ele terminar entrega a instância de volta à plataforma com a resposta pela metade". Mas `interno` só monta a cadeia de leitura do corpo e despacho e retorna; a promessa resolve antes de o corpo ser lido e antes de a rota rodar. Consequências concretas: (1) a garantia que o comentário e o teste afirmam não vale para o roteador de produção (o teste usa um `devagar` escrito à mão, que aguarda de verdade); (2) se o `.catch` da cadeia lançar (ele lê `e.message` sem `?.` em `:1012-1013`, ao contrário de `e?.encerrarConexao` em `:1019`), a rejeição não é pega nem pelo `.catch` de `manipular` (`:1029`) nem pelo `try` de `atender`, e vira `unhandledRejection`, que no Node 22 encerra o processo. Nenhum caminho atual rejeita com `null`/`undefined` (conferido por `grep`), então (2) é latente. Se a Vercel encerra a invocação pelo `res.end` ou pela promessa não foi verificado (ver "Não verificado").
- **Prova:** o roteador real, com contexto sem banco e um corpo que chega em 50 ms:
  ```
  $ node despacho-solto.mjs
  atender resolveu em 2 ms; headersSent = false
  res.end chamado em 99 ms, status 404
  ```
- **Correção proposta:** `return lido.then(...).catch(...).finally(...)` (ou `await`) em `interno`, e `e?.message` no `.catch`. O teste do adaptador passa a exercitar `criarManipulador` com um corpo atrasado.
- **Conflita com ADR?** não. O ADR-0026 exige aguardar o manipulador da rota, e a correção estende isso ao próprio roteador.
- **Status:** aberto

### A9-07: a mensagem crua de erro do banco sai para o cliente por `/api/integridade` e `/api/status`, fora do discriminante do ADR-0048
- **Skill de origem:** node (`error-handling.md`: erro com detalhe interno na resposta)
- **Onde:** `src/core/banco.mjs:323` (`detalhe: e.code ? \`${e.code}: ${e.message}\` : e.message`), devolvido por `src/http/api.mjs:148-150` (`banco: r`) e `src/http/api.mjs:122` (`integridade`)
- **Severidade:** Baixa
- **Cenário de falha:** o titular abre a tela de integridade enquanto o pooler está instável (o estado medido no A9-01). A consulta de `quantosUsuarios` do roteador passa por uma conexão já aberta; a de `_migrations` pede uma conexão nova, e ela falha com `getaddrinfo ENOTFOUND <host do pooler>` ou `connect ETIMEDOUT <ip>:6543`. O `catch` de `verificarIntegridade` transforma o erro em dado (`problemas[0].detalhe`), a rota responde 409 com esse texto no corpo, e o host ou IP do banco chega ao navegador. O ADR-0048 manda erro de banco para o log e texto genérico para o corpo; aqui o erro nunca chega a `corpoDoErro` porque não é lançado. Impacto limitado: exige sessão válida e só revela infraestrutura, não dado de outro assinante.
- **Prova:** por leitura, com as linhas conferidas:
  ```js
  // src/core/banco.mjs:319-324
  } catch (e) {
    problemas.push({ tipo: 'conectividade', detalhe: e.code ? `${e.code}: ${e.message}` : e.message });
  // src/http/api.mjs:148-150
  const r = await verificarIntegridade(db, { pendentes: ... });
  const tudo = { ok: r.ok && inv.ok, banco: r, invariantes: inv };
  ```
  O mesmo desvio existe no assistente, onde qualquer `e.message` vai ao chat do Telegram (`src/dominio/assistente.mjs:492` e `:549`), já apontado no C-07 do A.1; ali o envio usa Markdown e o `.catch(() => {})` engole a falha, que é o terreno do A5-04 (citado, não repetido).
- **Correção proposta:** em `verificarIntegridade`, `detalhe: 'o banco não respondeu'` e a mensagem inteira para `log.erro`; o `code` pode ficar se for útil ao titular, o `message` não.
- **Conflita com ADR?** não. É o ADR-0048 §1 aplicado a um erro que virou dado.
- **Status:** aberto

## Já conhecido (não conta como achado novo)
- **qa-postgres A** (`docs/qa-relatorio-estresse-postgres.md`): o `Banco` guarda `#cliente`/`#profundidade` na instância e é compartilhado por assinante entre requisições concorrentes (`src/core/banco.mjs:104-106`, `:143`, `:250-252`). É estado por instância de um tipo diferente do A1-02; não foi reanalisado.
- **A1-02** (C-12): o `SEGREDO` por instância (`src/dominio/auth.mjs:43`). Procurei outro estado por instância com o mesmo efeito e **não achei**: a limpeza de sessões de admin na partida fria apaga só as vencidas ou revogadas (`src/dominio/admin.mjs:449-454`); o bloqueio por falhas mora no banco (`src/dominio/auth.mjs:367-383`); o entitlement e o plano são relidos do registro a cada requisição (`src/http/rotas.mjs:733-781`); o cache de tenants só guarda o handle, não o assinante (`src/http/tenants.mjs:184-210`).
- **ADR-0043 §4 e C-20**: o cache de bancos abertos sem teto. Confirmado sem vetor de crescimento pelo cliente: uma entrada só nasce depois que `assinantes.porTenant` acha a linha (`src/http/tenants.mjs:184-206`), então o teto é o número de assinantes; uma promessa rejeitada sai do cache (`:207`).
- **C-07 do A.1 e A5-04**: o erro interno em texto no chat do Telegram e o envio em Markdown sem escape. Citados no A9-07, não repetidos.
- **ADR-0064 e as "falhas de infraestrutura" das Fases S e T**: os 6 `Connection terminated unexpectedly` foram classificados como pooler. O A9-01 mostra que o pooler é o gatilho e a ausência de ouvinte é o que transforma o gatilho em morte do processo de teste; é provável que parte daquelas falhas seja o A9-01, não só contenção (hipótese, não medida: exigiria rodar a suíte).

## Verificado e correto
- Corpo cortado na socket antes de o multipart ver um byte, com drenagem limitada em bytes e em 5 s e relógio com `unref`: `src/http/rotas.mjs:1127-1194`; teto de upload derivado do teto do arquivo: `src/http/multipart.mjs:66`.
- Multipart: tipo conferido antes da fronteira (`multipart.mjs:92-106`), corpo truncado recusado em vez de aceito pela metade (`:196-210`), campos em `Object.create(null)` (sem `__proto__`, `:187`), tudo em `Buffer` com `indexOf` linear (`:207`), teto por arquivo e pela soma dos campos (`:231-255`), mais de um arquivo recusado (`:271`). Nenhum caminho quadrático achado.
- `statusDoErro`/`corpoDoErro`: o `DatabaseError` do `pg` tem `name` `'error'`, fora dos dois conjuntos e diferente de `'Error'`, e sai 500 genérico: `src/http/rotas.mjs:442-489`.
- Nenhum `.forEach(async`, `.map(async`, `.filter(async` nem `Promise.all` no código do servidor (`grep` em `src/` sem `src/web/`, e `api/`); os `Promise.all` estão só no cliente.
- `transacao` aguarda `fn` antes do `commit` e devolve o cliente no `finally`, nos dois níveis: `src/core/banco.mjs:247-298`; `#comCliente` idem: `:142-163`. `release()` sem erro descarta cliente não consultável (`pg-pool/index.js:392`).
- Configuração lida por chamada e não no import: `src/core/conexao.mjs:56-76`, `src/core/modo.mjs:36`, `src/integracoes/ia.mjs:27`, `src/integracoes/telegram.mjs:41-45`; configuração pela metade recusa subir: `src/core/modo.mjs:265-269`; `DATABASE_URL` não sai do objeto de config: `:271-284`.
- Montagem do contexto que falhou não fica em cache: `api/proxy.mjs:237-249`.
- Chamada ao Claude com `AbortController` cobrindo também a leitura do corpo, e `clearTimeout` no `finally`: `src/integracoes/ia.mjs:78-115`.
- Regexes de dinheiro lineares (âncoras e classes simples): `src/core/money.mjs:50-181`; `lerData`/`lerParcela` do CSV sem quantificadores sobrepostos: `src/importadores/csv.mjs:107`, `:123`, `:357`, `:363`.
- Estático ausente não derruba o processo: `src/http/rotas.mjs:1061-1067`.

## Não verificado
- **Se a Vercel encerra uma invocação no estilo Node pela promessa do handler ou pelo `res.end`**: decide se o A9-06 tem efeito em produção. Não há documentação da plataforma no repositório e a rede estava fora do escopo.
- **O limite de memória da função neste projeto Vercel**: o A9-03 e o A9-04 assumem o padrão de 2 GB; o OOM foi inferido do RSS medido localmente, não provocado na plataforma.
- **Se a importação está ligada no deploy atual** (modo de um assinante): se estiver, o A9-02 a A9-05 são autoinflingidos pelo próprio dono; no modo multi-assinante, que é o alvo do produto, um assinante degrada os outros da mesma instância.
- **Chamadas ao Stripe e ao Telegram sem prazo** (`src/integracoes/stripe.mjs:357`, `src/integracoes/telegram.mjs:54-61` para `sendMessage`/`editMessageText`/`answerCallbackQuery`): herdam o prazo padrão do `fetch` (300 s), maior que o `maxDuration` de 60 s. Nenhuma delas roda com conexão do pool emprestada (conferido em `src/http/api.mjs:639-674` e `src/dominio/entrada.mjs:213`), então o efeito é uma requisição pendurada até o 504, sem cenário de dano medido. Fica como observação para o A.7 (reentrega do webhook do Telegram).
- **Testes instáveis** (tema da skill): a suíte é do A.12 e o banco está pausado; só a relação com o A9-01 foi registrada acima.
- **`src/ferramentas/`** foi lida só para ouvintes de `error` e pools; o resto é do A.2 e do A.8.
