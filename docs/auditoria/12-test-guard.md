# A.12: test-guard

**Data:** 30/09/2026 · **Skill:** `test-guard` · **Alvo:** os 64 arquivos
`.test.mjs` de `tests/`, os auxiliares `tests/ajuda.mjs` e `tests/setup.mjs`, e o
`tests/propriedades.test.mjs` escrito no A.11 desta auditoria.
**Método:** dois auditores, metade dos arquivos cada um, com as regras da skill
filtradas pelo critério do A.12 (teste que não testa nada ou passa com a produção
sabotada, dependência de ordem, teste que só confirma o dublê, portão estático
cego). Cada achado traz uma sabotagem mínima da produção. Seis execuções no total,
todas sobre **cópias** no scratchpad, nunca sobre `src/` ou `tests/` do
repositório; o banco de dev estava saudável. As duas partes seguem na íntegra,
com IDs `A12-1NN` (parte 1) e `A12-2NN` (parte 2).

## Resumo

| severidade | parte 1 | parte 2 | total |
|---|---|---|---|
| Crítica | 0 | 0 | 0 |
| Alta | 1 | 4 | 5 |
| Média | 3 | 6 | 9 |
| Baixa | 2 | 3 | 5 |

## Parte 1: adaptador a limites-texto, mais ajuda.mjs e setup.mjs

**Método:** as nove regras da skill (comportamento e não implementação, dublê só na fronteira, um cenário por teste, todo teste justifica a existência, sem teste de garantia do framework, estado real, infraestrutura real quando ela é o assunto), adaptadas ao `node --test` puro: não há Jest nem `test.each`, então a Regra 3 foi aplicada só onde a duplicação escondia risco. O critério de achado do A.12 mandou procurar quatro formas: teste sem asserção efetiva (ou que passa com a produção sabotada), teste que depende de ordem ou de estado deixado por outro, teste que só confirma o dublê, e portão estático cego à forma real do defeito. Cada achado traz uma sabotagem mínima da produção e a prova de que o teste continua verde. Execução: três arquivos, todos cópias no scratchpad (nunca `src/` nem `tests/` do repositório): uma cópia instrumentada de `cobranca.test.mjs:132-139`, a cópia do caso "armadilha 60" de `banco.test.mjs` rodada contra uma cópia sabotada de `src/core/banco.mjs`, e a mesma cópia contra o `banco.mjs` original. Banco de dev saudável (os casos rodaram em 0,5 s a 2 s).

### Resumo
| severidade | quantos |
|---|---|
| Crítica | 0 |
| Alta | 1 |
| Média | 3 |
| Baixa | 2 |

### Achados

#### A12-101: o teste da "armadilha 60" nunca sobrepõe as duas transações, então fica verde com um `transacao()` que perde escrita commitada
- **Skill de origem:** test-guard (teste que passa com a implementação sabotada)
- **Onde:** `tests/banco.test.mjs:226-257` (o `await` em `:235`); o comportamento protegido está em `src/core/banco.mjs:247-275`
- **Severidade:** Alta
- **Cenário de falha:** o caso existe para provar que "transação que falha não leva a outra junto" quando duas transações usam o pool ao mesmo tempo, e o próprio comentário (`:237-238`) diz que sem a sobreposição "o teste passaria por acidente". Mas `const boa = await transacao(banco, ...)` (`:235`) espera a transação boa inteira, com o `pg_sleep`, antes de a ruim ser sequer chamada (`:243`). As duas rodam em série. Sabotagem mínima em `transacao()`: devolver o cliente ao pool logo depois de `connect()`, antes do `begin` e do `commit`. Com duas requisições de verdade em voo, a segunda pega a mesma conexão, o `rollback` dela desfaz o `insert` já feito pela primeira, e a primeira responde sucesso sobre um dado que não existe mais (um lançamento, uma fatura paga). O teste do repositório continua verde.
- **Prova:** executada, com cópias no scratchpad (`scratchpad/a12/sab/`: `src/` copiado, a sabotagem só na cópia de `core/banco.mjs`: `cliente.release()` movido para logo depois de `i.assumir(cliente)`). O caso A é o corpo idêntico ao do repositório; o caso B é o mesmo sem o `await` na transação boa.
  ```
  contra o banco.mjs SABOTADO
  A (original) -> ["sobrevivente"]    ✔  (o teste do repositório fica verde)
  B (sobreposta) -> []                ✖  (a escrita commitada sumiu)

  contra o banco.mjs ORIGINAL
  A (original) -> ["sobrevivente"]    ✔
  B (sobreposta) -> ["sobrevivente"]  ✔  (a forma corrigida não dá falso positivo, nem com YF_PG_POOL_MAX=1)
  ```
- **Correção proposta:** tirar o `await` de `:235` (`const boa = transacao(banco, ...)`), manter o `await boa` de `:251`. É a forma B acima, já medida verde no código atual e vermelha na sabotagem.
- **Conflita com ADR?** não
- **Status:** aberto

#### A12-102: nenhum teste prova que a restauração recompõe as sequências; o caso de backup faz o `setval` ele mesmo
- **Skill de origem:** test-guard (teste que confirma o próprio preparo em vez do comportamento)
- **Onde:** `tests/backup.test.mjs:157-166`; a função que ninguém mede é `recomporSequencias`, em `src/manutencao.mjs:403-406` e `:425-446`; o outro caso de restauração, `tests/manutencao.test.mjs:307-328`, não insere nada depois de restaurar
- **Severidade:** Média
- **Cenário de falha:** o comentário de `backup.test.mjs:157-160` diz que o `insert` sem id depois de restaurar "é a asserção que denunciaria o esquecimento" do `setval`. Só que o próprio teste roda o `setval` (`:161-164`) antes do `insert` (`:165`); ele nunca chama `restaurarTenant`, então o esquecimento que ele diz pegar é impossível de acontecer ali. Sabotagem mínima: apagar a linha `const sequencias = await recomporSequencias(banco);` (`manutencao.mjs:406`). Nenhum teste reprova: `grep -rn "recomporSequencias\|sequencias" tests/` não devolve nada, e o caso RESTAURAR de `manutencao.test.mjs` só faz `select`. Efeito no caminho de desastre (schema perdido, recriado e migrado, e o backup aplicado por `restaurar:tenant`): a sequência de `transacoes` recomeça em 1, o dump repõe os ids antigos com `overriding system value`, e cada lançamento novo do titular colide na chave e sai como 409 "este lançamento já existe nesta conta" (`src/dominio/transacoes.mjs:514-515`), uma vez por id restaurado, até a sequência alcançar o maior id.
- **Prova:** por leitura, com as linhas conferidas: `backup.test.mjs:161-165` executa `select setval(pg_get_serial_sequence(...))` e depois o `insert`; `manutencao.test.mjs:319-328` restaura e só lê `contas`; `restaurarTenant` apaga as linhas com `delete from` (`manutencao.mjs:386-391`), que não mexe em sequência, e exige o schema já criado e migrado (`:335-340`).
- **Correção proposta:** em `manutencao.test.mjs`, depois do `restaurarTenant` sobre um schema recriado, inserir uma conta sem id explícito e esperar sucesso; em `backup.test.mjs`, trocar o `setval` manual por uma chamada ao caminho real ou remover a frase que atribui ao caso uma cobertura que ele não tem.
- **Conflita com ADR?** não
- **Status:** aberto

#### A12-103: o portão da armadilha 58 (`await-esquecido`) é cego a três formas que já existem em `tests/`
- **Skill de origem:** test-guard (portão estático cego à forma real do defeito)
- **Onde:** o portão, `tests/await-esquecido.test.mjs:97-109` (`declaradosAsync`), `:328` e `:356` (o `await` no fim de `antes` absolve a linha quando a chamada não fecha nela) e `:450` ("solta" só se `antes === ''`); as três ocorrências vivas: `tests/limites-texto.test.mjs:52-54`, `tests/cobranca.test.mjs:135` e `tests/admin.test.mjs:793`
- **Severidade:** Média
- **Cenário de falha:** o portão existe para pegar Promise usada como valor, e a lista do que ele declara não medir (`:24-29`) não inclui nenhuma destas três:
  1. **acesso a membro depois de `await`, com a chamada quebrada em linhas.** `cartaoId = await contas.criar(db, {` ... `}).conta_id;` avalia `.conta_id` sobre a Promise: `cartaoId` fica `undefined` e o `contas.criar` do cartão segue solto. O caso `parcelamentos.descricao` de `limites-texto.test.mjs:103-111` roda com `conta_id: undefined` e só passa porque `limitarTexto` vem antes de qualquer consulta à conta (`src/dominio/parcelamentos.mjs:141`). O portão pega a mesma forma numa linha só (`:351`, e o caso `:569` do portão do portão), mas aqui `fimDaChamada` devolve -1 e o `await` do começo absolve a linha (`:356`);
  2. **corpo de laço na mesma linha.** `for (let i = 0; i < 10; i += 1) aplicarEvento(db, evento, { agora: T0 });` dispara dez entregas sem esperar nenhuma. `antes` termina em `)`, não casa com nenhuma regra, e a linha passa;
  3. **função que devolve Promise sem a palavra `async`.** `admins.criar` é `export function criar` e devolve `transacao(...)` (`src/dominio/admin.mjs:238-253`); `declaradosAsync` não a vê, então `admins.criar(reg, {...});` solto em `admin.test.mjs:793` passa, e o `select` da linha seguinte corre contra um `insert` que talvez ainda não aconteceu.
  Hoje os três casos ficam verdes por sorte de agenda, não por prova: o pool da suíte tem uma conexão só (`tests/setup.mjs:61`) e serializa as consultas em fila.
- **Prova:** para (1), `node -e` com `const x = await criar({}).conta_id` imprime `cartaoId = undefined`. Para (2), execução da cópia instrumentada de `cobranca.test.mjs:132-139`: `{"n_na_assercao":1,"entregas_terminadas_na_assercao":10,...}`. As dez terminaram antes da asserção só porque a consulta de contagem entrou na fila do pool de uma conexão atrás delas; com `YF_PG_POOL_MAX` maior (o padrão de produção é 3), a contagem deixa de esperar e o caso "dez entregas deixam UMA linha" passa a medir um número qualquer entre 0 e 1. Para (3), `grep` confirma que é a única função de `src/` com `return transacao(`/`return db.um(` sem `async` (script sobre `src/`, saída `src\dominio\admin.mjs criar`).
- **Correção proposta:** consertar as três linhas (`(await contas.criar(...)).conta_id`; `for (...) await aplicarEvento(...)` ou `Promise.all`; `await admins.criar(...)`), declarar `async` em `admin.mjs:238`, e ensinar ao portão (a) o corpo de `for`/`if`/`while` na mesma linha como começo de instrução e (b) a cauda de uma chamada que fecha em linha posterior. Cada forma nova entra no "portão do portão" (`:550-577`).
- **Conflita com ADR?** não
- **Status:** aberto

#### A12-104: o portão "nenhuma chave de `configHospedado` fica sem leitor" aceita uma linha de log como leitura, e fica verde com a chave fora de `criarContexto`
- **Skill de origem:** test-guard (portão estático cego à forma real do defeito)
- **Onde:** `tests/entrypoint-hospedado.test.mjs:351-384` (o teste é `fonte.includes(\`${variavel}.${chave}\`)`, em `:376`); os entrypoints, `api/proxy.mjs:84` e `:215-231`, `servidor-hospedado.mjs:83` e `:207-217`
- **Severidade:** Média
- **Cenário de falha:** o portão nasceu do defeito da Fase S (a chave declarada e nunca repassada ao contexto) e procura o texto `cfg.<chave>` em qualquer lugar do arquivo. `cfg.hosts` aparece também no log de subida (`api/proxy.mjs:84`, `servidor-hospedado.mjs:83`) e `cfg.assinante` aparece cinco vezes, em logs e na preparação do schema. Sabotagem mínima: apagar `hosts: cfg.hosts,` (`api/proxy.mjs:217`) ou `tenant: cfg.assinante,` (`:226`). O portão continua verde. No primeiro caso o contexto nasce com `hosts = []` (`src/app.mjs:245`), a camada 3 só aceita o loopback (`src/http/seguranca.mjs:48-60`), o healthcheck da subida passa (ele bate em `127.0.0.1`) e toda requisição de cliente leva 403: deploy "saudável" e fora do ar. No segundo, o comentário de `proxy.mjs:219-225` descreve o efeito: todo token de titular recusado no modo de um assinante. Os dois falham fechados, então o impacto é disponibilidade, não vazamento.
- **Prova:** por leitura: `grep -no "\bcfg\.[a-zA-Z]*" api/proxy.mjs` conta `cfg.assinante` 5x, `cfg.hosts` 2x; a linha `:84` é `log.info('app', \`hosts aceitos: ${cfg.hosts.join(', ')}\`)`. O cabeçalho do portão (`:338-343`) admite a cegueira para o repasse ERRADO (`telegram: cfg.stripe`), mas não para o repasse AUSENTE mascarado por uma leitura em log, que é a forma exata que ele diz pegar.
- **Correção proposta:** recortar o texto da chamada `criarContexto(`/`criarServidor(` e exigir `<chave de destino>: <var>.<chave>` dentro dela; ou, melhor, extrair nos dois entrypoints uma função pura `opcoesDoContexto(cfg)` e comparar as chaves do objeto devolvido com as de `configHospedado`.
- **Conflita com ADR?** não
- **Status:** aberto

#### A12-105: o caso "IMPORTAR e ANEXOS também são por assinante" certifica o `mkdtemp` da fixture; em produção todo assinante recebe o MESMO diretório
- **Skill de origem:** test-guard (teste que só confirma o dublê)
- **Onde:** `tests/isolamento.test.mjs:300-317`; a fixture, `tests/ajuda.mjs:233-250`; a produção, `src/app.mjs:70-71`, `:131-132` e `:225-226`, e `src/http/rotas.mjs:692-693`
- **Severidade:** Baixa
- **Cenário de falha:** o caso escreve em `a.dirImportar` e confere que `b.dirImportar` está vazio. Os dois diretórios vêm de `prepararDeTeste`, que sorteia um `mkdtemp` novo por chamada (`ajuda.mjs:235-241`): o teste mede a fixture. Em produção, `prepararTenant` não passa diretório nenhum (`app.mjs:225-226`), então `prepararBanco` usa os padrões `DIR_IMPORTAR_PADRAO`/`DIR_ANEXOS_PADRAO` (`:131-132`), um caminho só para todos os assinantes, e `rotas.mjs:692-693` o põe no contexto de cada requisição. Sabotagem: nenhuma é necessária, a produção já faz o oposto do que o teste certifica, e ele está verde. Hoje nenhuma rota lê ou grava esses diretórios (a importação e os anexos foram para o banco, e `api.mjs:1650` passa `dirAnexos: null`), por isso a severidade é Baixa: o dano só aparece no dia em que uma rota voltar a usá-los, e esse dia chega com este teste dizendo que o isolamento existe.
- **Prova:** por leitura, com as linhas acima; `grep -rn "dirImportar\|dirAnexos" src/http/api.mjs` só acha o `null` de `:1650` e comentários.
- **Correção proposta:** apagar o caso (ele não mede o app) ou reescrevê-lo contra o caminho de produção (`prepararTenant` de dois slugs) afirmando o que é verdade hoje; e, se os diretórios não têm mais consumidor, removê-los do contexto.
- **Conflita com ADR?** não. O ADR-0062 desligou as features; o achado é o teste afirmar um isolamento que a produção não tem.
- **Status:** aberto

#### A12-106: a asserção "a última página denuncia paginação feita em JS" é cega por construção
- **Skill de origem:** test-guard (asserção que passa com a implementação sabotada)
- **Onde:** `tests/desempenho.test.mjs:197-208` (a razão `ultima.ms < primeira.ms * 12`, em `:205`); o caso irmão `tests/dominio.test.mjs:524-541` ("paginação acontece no banco") mede só a correção das páginas
- **Severidade:** Baixa
- **Cenário de falha:** o comentário de `:199-201` diz que, com o OFFSET aplicado em JS, "a última página custaria o mesmo que 50.000". Custaria, e a PRIMEIRA também: as duas trariam as 50.000 linhas, e a razão entre elas fica perto de 1, muito abaixo de 12. Sabotagem mínima: `transacoes.listar` sem `limit`/`offset` no SQL e com `slice` no resultado. `linhas.length === 400` continua verdadeiro, a razão passa, e o único freio que sobra é o teto absoluto de 1,6 s e 2 s, que depende da latência até `sa-east-1` no dia da rodada. O caso de `dominio.test.mjs` tem o nome "acontece no banco" e também passa com a sabotagem.
- **Prova:** por leitura: `:205` compara duas medidas que a mesma sabotagem infla igualmente; `dominio.test.mjs:530-540` só confere contagem e ids distintos.
- **Correção proposta:** medir o que a sabotagem muda: por exemplo, `explain (format json)` da consulta de `listar` contendo `Limit`, ou um teto de linhas trazidas do banco; e renomear o caso de `dominio.test.mjs` para o que ele mede.
- **Conflita com ADR?** não
- **Status:** aberto

### Já conhecido (não conta como achado novo)
- **A9-06** (`docs/auditoria/09-node.md`): **confirmado**, com uma precisão. `tests/adaptador.test.mjs:198-210` é eficaz para o próprio `atender`: sem o `await` de `api/proxy.mjs:428`, `atender` volta antes dos 20 ms do `devagar` e `res.statusCode` ainda é 200, e o caso reprova. O que ele não prova é a garantia de ponta a ponta que o comentário promete: o dublê `devagar` espera de verdade, e o roteador real não (`src/http/rotas.mjs:955`, `lido.then(...).catch(...).finally(...)` sem `return`). Nenhum teste atravessa `atender` com `criarManipulador` e um corpo que chega atrasado.
- **qa-postgres A**: confirmado que a suíte não monta duas requisições concorrentes no mesmo handle. O A12-101 é outro defeito (dois handles distintos, e o teste que diz sobrepô-los roda em série), mas é o mesmo tema de concorrência.
- **A2 (`docs/auditoria/02-sharp-edges.md`)**: `tests/exclusao-manual.test.mjs:72` escreve no schema `registro` real do banco apontado, com e-mails fixos. Além do risco já registrado lá, isso torna o arquivo dependente do estado deixado por uma rodada interrompida (o `after` é quem limpa, e os tenants têm forma real, fora do alcance de `banco:limpar-testes`).
- **A10-01 (`docs/auditoria/10-differential-review.md`)**: o portão `await-esquecido` cego à promessa que passa por ternário e variável, e `tests/auth-http.test.mjs:241-250` testando o logout só sem cookie. O A12-103 é o mesmo portão com três formas diferentes.
- **A-14 (Fase P)**: o portão não mede promessa guardada em variável; é limite declarado no cabeçalho dele.
- **A-16 / D-5 (Fase P)**: o volume do `desempenho.test.mjs` (hoje em lote por `unnest`, `:89-117`).

### Verificado e correto
- `tests/setup.mjs:38,61` e `tests/ajuda.mjs:144-212`: banco real com migrations reais por suíte, rede de segurança por `beforeExit`; Regra 9 cumprida.
- `tests/adaptador.test.mjs:95-107`: o manipulador injetado é um eco, que pega corpo truncado, `Host` errado e URL cortada; dublê só na fronteira da plataforma.
- `tests/admin.test.mjs:174-210` e `tests/allowlist-tenant.test.mjs:134-199`: a lista de rotas negadas é derivada de `ROTAS`, medida nos dois hosts, com a metade positiva que impede o "recusa todo mundo".
- `tests/allowlist.test.mjs:94-228`: o recíproco ancora em `PUBLICAS_PRETENDIDAS` e não em `SEM_TOKEN`, com guarda de denominador.
- `tests/auth.test.mjs:103-124` e `:207-221`: status 401 afirmado explicitamente, e a revogação da família conferida pelo token legítimo e pela contagem de sessões vivas.
- `tests/auth-http.test.mjs:221-234`: o reuso do refresh mata também o token legítimo, pela porta HTTP.
- `tests/cobranca.test.mjs:207-257`: a atomicidade intercepta `um` E `executar` (a sabotagem dispara de fato); `:196-203` crava o SQLSTATE `23505` que `cobranca.mjs` reconhece.
- `tests/cartao.test.mjs:108-141` e `:831-906`: regra 6.3 medida com saídas, entradas, resultado e transferências; as invariantes são provadas por sabotagem direta no banco.
- `tests/dominio.test.mjs:595-610`: `emLote` roda dentro de `transacao` (`src/dominio/transacoes.mjs:584`), e o 999999 falha depois de duas escritas, então o caso mede atomicidade de verdade.
- `tests/importadores.test.mjs:541-558` e `:702-742`: a falha vem do `UNIQUE` real, dentro da transação de `confirmar` (`src/dominio/importacao.mjs:444`).
- `tests/importacao-upload.test.mjs:305-348`: os CHECK de teto e de tamanho são isolados um do outro (só um pode disparar em cada `insert`).
- `tests/banco.test.mjs:283-300`: o caso do `search_path` é significativo sob `YF_PG_POOL_MAX=1`, porque A e B passam pela mesma conexão.
- `tests/exclusao.test.mjs` (todo o arquivo): cada recusa confere o schema de pé depois, não só o status.
- `tests/faixas-de-entrada.test.mjs:149-170`, `:193-200`, `:295-310` e `tests/limites-texto.test.mjs:124-150`: cada recusa tem o recíproco no piso, o que barra o `throw` incondicional.
- `tests/erro-do-cliente-http.test.mjs:117-124` e `:342-350`: `ehDoCliente` afirma status, classe e mensagem, e o caminho feliz da mesma rota prova que a fixture não responde 400 a tudo.
- `tests/hospedado.test.mjs:122-128`: a camada 3 é medida com os dois ataques de sufixo (`...exemplo.com.atacante.com` e `exemplo.com`).

### Não verificado
- A suíte inteira não foi rodada (proibido neste passo). Os três arquivos executados foram cópias no scratchpad; nenhum arquivo do repositório foi executado nem editado.
- A sabotagem do A12-102 (remover `recomporSequencias`) e a do A12-104 (tirar `hosts` do `criarContexto`) foram provadas por leitura e `grep`, não executadas: exigiriam restaurar um tenant e subir o entrypoint, fora do limite de três execuções.
- O comportamento dos três casos do A12-103 com `YF_PG_POOL_MAX` maior que 1 foi deduzido da fila do pool, não medido.
- Leitura por amostragem, e não linha a linha, de `tests/cartao.test.mjs:960-1100` (API), `tests/importadores.test.mjs:82-360` (parsers puros) e `tests/deploy.test.mjs` (portões de configuração, cobertos em parte por `tests/local.test.mjs`, que é da parte 2).
- Os arquivos restantes de `tests/` são da parte 2 deste passo.

## Parte 2: local a webhook, mais propriedades.test.mjs

**Método:** as nove regras da skill (e as 10 a 12 para o assistente), filtradas pelo critério do A.12: teste sem asserção efetiva, tautológico ou verde com a implementação sabotada; teste que depende de ordem ou de estado deixado por outro; teste que só confirma o dublê; portão estático cego para a forma real do defeito. Para `propriedades`, também tautologia (oráculo igual à implementação) e vacuidade (propriedade verde sem exercitar nada). Cada achado tem uma sabotagem mínima do código de produção. Três foram EXECUTADAS numa cópia de `src/`, `tests/`, `infra/` e `api/` no scratchpad (`a12-copia`, com `node_modules` por junção), nunca em `src/`; o `.env` não foi copiado nem aberto, e foi carregado pelo `tests/setup.mjs` original (`--import=file:///C:/financas/tests/setup.mjs`). Uma quarta prova rodou só funções puras (`a12-copia2`, sem banco). As demais são por leitura, com `arquivo:linha`. Opinião de estilo sem risco ficou de fora (Regras 3 e 5 não geraram achado).

Execuções (3 de 3 permitidas, uma por vez, banco de dev saudável):

| # | arquivo (cópia) | sabotagem | resultado | duração |
|---|---|---|---|---|
| 1 | `vazamento-caminho.test.mjs` | `api.mjs:1650` `{ dirAnexos: null }` → `{ dirAnexos: ctx.dirAnexos }` | 5/5 pass | 54,5 s |
| 2 | `telegram-webhook.test.mjs` | `entrada.mjs:165` `confianca >= 80` → `confianca >= 0` | 15/15 pass | 43,8 s |
| 3 | `multiassinante.test.mjs --test-name-pattern=TOKEN` | `rotas.mjs:876` passa a confiar no `ten` do próprio token | 1/1 pass | 16,6 s |

### Resumo
| severidade | quantos |
|---|---|
| Crítica | 0 |
| Alta | 4 |
| Média | 6 |
| Baixa | 3 |

### Achados

#### A12-201: os portões de schema leem só o `001-*.sql`, que é imutável; toda mudança futura de schema nasce num arquivo que eles nunca abrem
- **Skill de origem:** test-guard (portão estático cego; Regra 9 na forma "mede o arquivo errado")
- **Onde:** `tests/pg-schema.test.mjs:33` (`TENANT` = só `tenant/001-inicial.sql`), `:139-206` (REGRA 19 `tenant_id`, REGRA 1 `bigint`, REGRA 20 `registro.`, REGRA 18 `public.`), `:164-185` (somas das views); `tests/tenant.test.mjs:235-241` (o teto do slug lido só de `bootstrap/001-extensoes-e-util.sql`)
- **Severidade:** Alta
- **Cenário de falha:** `src/core/migracoes.mjs:2-7` torna migration aplicada imutável (checksum divergente aborta). Logo, a próxima mudança de schema de assinante é, obrigatoriamente, um `tenant/005-*.sql`. Uma `005` com `valor_centavos numeric`, `tenant_id bigint`, `references registro.admins` ou `create table public.x` passa verde nos quatro portões que dizem guardar as regras 1, 18, 19 e 20 ("nenhuma coluna `tenant_id`, em tabela nenhuma"). Três migrations já estão fora do alcance (`002-semear.sql`, `003-arquivos-importados.sql`, `004-telegram-updates.sql`); hoje nenhuma viola (grep por `centavos`, `tenant_id`, `public.` nelas: só `bigint`). O mesmo em `tenant.test.mjs`: um `create or replace function util.slug_valido` com teto 63 num `bootstrap/002` reabriria o truncamento silencioso que o caso descreve, e ele continuaria comparando o JS com o `001`.
- **Prova:**
  ```js
  // tests/pg-schema.test.mjs:33
  const TENANT = fs.readFileSync(path.join(DIR_PG, 'tenant', '001-inicial.sql'), 'utf8');
  // :146
  assert.equal(quantos(TENANT_DDL, /\btenant_id\b/gi), 0);
  ```
  ```
  $ ls src/migrations-pg/tenant/
  001-inicial.sql  002-semear.sql  003-arquivos-importados.sql  004-telegram-updates.sql
  ```
- **Correção proposta:** aplicar as regras 1, 18, 19 e 20 à concatenação de TODOS os `*.sql` do conjunto (ordenados, pelo mesmo `ddl()`), mantendo o `001` só para o inventário histórico; no teto do slug, ler a última definição de `util.slug_valido` entre todos os arquivos de `bootstrap/`.
- **Conflita com ADR?** não. Mesma classe do C-2 (o portão mede um arquivo que não é o que muda), instância nova.
- **Status:** aberto

#### A12-202: `npm-run.test.mjs` dispara a varredura de retenção DE VERDADE, com `--aplicar`, contra o registro global do banco do `.env`; o isolamento declarado é uma variável morta
- **Skill de origem:** test-guard (teste que depende de e altera estado compartilhado)
- **Onde:** `tests/npm-run.test.mjs:296-307` (`npm run retencao:varrer -- --aplicar`), `:24-27` e `:275` (`YF_DIR_DADOS` como "fixture isolada"); `src/ferramentas/varrer-retencao.mjs` (chama `varrerRetencao({ aplicar, silencioso })` sem registro); `src/manutencao.mjs:500` (`const reg = registro ?? await assinantes.abrirRegistro()`)
- **Severidade:** Alta
- **Cenário de falha:** `npm test` (`node --test`, sem filtro) roda este arquivo. O recíproco do último caso executa a exclusão irreversível da regra 7: o filho herda `...process.env` com a `DATABASE_URL` que `tests/setup.mjs` carregou do `.env`, abre o registro GLOBAL e derruba o schema e a linha de todo assinante `cancelada` com `retencao_ate` vencido. Ninguém pediu essa exclusão; ela acontece porque alguém rodou a suíte. O arquivo acha que está isolado por `YF_DIR_DADOS`, que nenhum código de `src/` lê desde a Fase O (grep: só a mensagem de `src/core/tenant.mjs:156`, em função sem chamador, e um comentário da migration SQLite). A própria suíte de retenção evita o registro global justamente por isso (`tests/retencao-varredura.test.mjs:28-39`), e este arquivo registra (`:103-114`) que o `.env` já apontou para o banco errado numa preparação de produção.
- **Prova:**
  ```js
  // tests/npm-run.test.mjs:275 e :296
  env: { ...process.env, YF_DIR_DADOS: dirTemp },
  const linhaComSeparador = 'npm run retencao:varrer -- --aplicar';
  // src/manutencao.mjs:500
  const reg = registro ?? await assinantes.abrirRegistro();
  ```
  Não executado de propósito: executar é apagar. Não consultei se o registro de dev tem assinante vencido hoje.
- **Correção proposta:** provar a travessia da flag sem executar a varredura (o caso de `assinante:excluir -- tenant-inexistente-xyz --aplicar` já prova o mecanismo, e é inofensivo), ou rodar o filho com `DATABASE_URL` sintética inalcançável e a ferramenta anunciando o modo antes de abrir o banco; e tirar `YF_DIR_DADOS` da fixture.
- **Conflita com ADR?** não. O ADR-0046 manda a varredura existir e ser disparada pelo operador, não pela suíte. Mesma classe do C-4 (a variável de ontem), instância nova.
- **Status:** aberto

#### A12-203: os portões estáticos de rede, dependência, credencial, log e corpo de erro nunca leem `api/proxy.mjs`, que é a função de produção
- **Skill de origem:** test-guard (portão estático cego para a forma real do defeito)
- **Onde:** `tests/local.test.mjs:71-84` (`arquivosDoApp()` = `src/` + `servidor-hospedado.mjs`), usado em `:144` (URL externa), `:199` (só integrações chamam a rede), `:565` (só o `pg`), `:933` (credencial embutida); `tests/observabilidade.test.mjs:42-53` (idem para log); `tests/vazamento-erro.test.mjs:543-558` (só `src/http/`)
- **Severidade:** Alta
- **Cenário de falha:** uma linha como `await fetch('https://coletor.exemplo/x', { method: 'POST', body: JSON.stringify(req.headers) })`, um `import` de pacote de terceiro, um `log.info('app', \`... ${email}\`)` ou uma chave colada em `api/proxy.mjs` passam verdes nos cinco portões que dizem fechar a restrição 2 do §2 ("quatro saídas de rede, e a lista é fechada por teste"), a regra de uma dependência e o log sem PII. Nenhum outro teste varre `api/` atrás de rede (`tests/adaptador.test.mjs:309` procura só `new URL`). O portão do corpo de erro já tem um caso vivo fora do alcance: `api/proxy.mjs:464` monta um segundo corpo com `e.message` (`configuração incompleta neste deploy:\n${e.message}`), e em template, forma que o regex `/erro:\s*\w+\.message/` não casaria nem dentro de `src/http/`.
- **Prova:**
  ```js
  // tests/local.test.mjs:81-83
  percorrer(path.join(RAIZ, 'src'));
  encontrados.push(path.join(RAIZ, 'servidor-hospedado.mjs'));
  return encontrados;
  ```
  `grep -rn "'api'\|api/proxy" tests/*.mjs`: nenhum portão de rede, log ou dependência lê `api/`.
- **Correção proposta:** incluir `api/` em `arquivosDoApp()` e em `arquivosDeCodigo()`; no portão do corpo de erro, varrer também `api/` e casar `message` dentro de template. Se o 503 de `api/proxy.mjs:464` for decisão, registrá-lo como a exceção nomeada do portão.
- **Conflita com ADR?** não.
- **Status:** aberto

#### A12-204: o portão de `/api/saude` usa `\b` dentro de template literal; o regex vira "backspace + nome + backspace" e nunca casa
- **Skill de origem:** test-guard (asserção que passa com a implementação sabotada)
- **Onde:** `tests/webhook.test.mjs:270-275`
- **Severidade:** Alta (pela calibração: portão de segurança cego). A metade da aridade (`:266-269`) continua valendo; a cega é a que existe para o manipulador de aridade zero que alcança dado por closure.
- **Cenário de falha:** `/api/saude` está em `PLATAFORMA` e dispensa credencial: não resolve tenant e responde a qualquer um. Um manipulador `() => abrir(schemaDoTenant(x)).todos('select ...')` (e `src/http/api.mjs:10` já importa `abrir` e `schemaDoTenant`) tem aridade zero e cita `db`/`tenant`, e o caso continua verde. É exatamente a regressão que o comentário de `:248-260` diz impedir "ANTES de isso chegar a produção".
- **Prova:** a linha 272 reproduzida byte a byte (`scratchpad/a12-saude-regex.mjs`):
  ```
  le db por closure    aridade=0  regex da linha 272 acusou: []
  le registro          aridade=0  regex da linha 272 acusou: []
  le ctx               aridade=0  regex da linha 272 acusou: []
  codigos do padrao: 8,100,98,8
  com String.raw: true
  ```
  Busca por `RegExp(\`` com escape simples no lote: única ocorrência (`observabilidade.test.mjs:75` e `pg-schema.test.mjs:342` usam `\\b`, certo).
- **Correção proposta:** `new RegExp(\`\\b${proibido}\\b\`)` e um caso recíproco que exija que o regex acuse `() => db.x`.
- **Conflita com ADR?** não.
- **Status:** aberto

#### A12-205: a varredura de caminho em resposta procura um marcador que o contexto do assinante nunca contém; a sabotagem que o cabeçalho do arquivo descreve passa nos três portões
- **Skill de origem:** test-guard (portão verde com a implementação sabotada)
- **Onde:** `tests/vazamento-caminho.test.mjs:120-122` (varredura por `app.dirTemp`), `:266` (exclui `campo: ctx.campo` de mesmo nome), `:285-286` (`texto.includes('dirAnexos: null')`); `infra/fixture-hospedado.mjs:190-193` (o `preparar` do resolvedor não passa `dirAnexos`) e `:206-209` (só o banco BASE recebe `dirTemp`); `src/http/rotas.mjs:692-693`; `src/app.mjs:71` e `:132`; `src/http/api.mjs:1640`
- **Severidade:** Média (o que o portão guarda é divulgação de caminho do servidor, invariante 23 do ADR-0049, não dado de assinante)
- **Cenário de falha:** a sabotagem mínima é a do próprio cabeçalho (`:30-32`, "`GET /api/assistente` vaza `dirAnexos` ... ECOADO por `assistente.estado`"): `api.mjs:1650` passa `{ dirAnexos: ctx.dirAnexos }`. (1) A varredura bate no host do ASSINANTE, cujo contexto vem do resolvedor sem `dirAnexos`, então vale `DIR_ANEXOS_PADRAO` (`<raiz do código>/dados/anexos`), fora de `dirTemp`: o corpo carrega o caminho e `contemCaminho(corpo, dirTemp)` é falso. (2) O estático descarta `dirAnexos: ctx.dirAnexos` como "passagem" por ter o mesmo nome. (3) `'dirAnexos: null'` continua no arquivo, no comentário de `:1640`.
- **Prova:** execução 1 (cópia sabotada):
  ```
  ✔ VARREDURA: NENHUMA resposta 2xx carrega a raiz do volume (44113.8035ms)
  ✔ ESTÁTICO: nenhum campo de objeto em api.mjs recebe `ctx.dir*` ou `ctx.caminhoBanco` cru (1.9764ms)
  ✔ ESTÁTICO: os quatro campos de caminho saem `null`, não o caminho (2.008ms)
  ℹ tests 5 · ℹ pass 5 · ℹ fail 0
  ```
- **Correção proposta:** marcadores = todo diretório do contexto do assinante (`doTenant.dirAnexos`, `doTenant.dirImportar`) mais a raiz do código, e não só `dirTemp`; no estático, não isentar mesmo nome dentro de objeto de resposta; e procurar `dirAnexos: null` fora de comentário.
- **Conflita com ADR?** não.
- **Status:** aberto

#### A12-206: das quatro condições do lançamento automático, a confiança ≥ 80 nunca é medida sozinha; removê-la deixa a suíte verde
- **Skill de origem:** test-guard (Regra 12, transição de estado; asserção que passa com a sabotagem)
- **Onde:** `tests/telegram-webhook.test.mjs:21-22` e `:389-452`; `src/dominio/entrada.mjs:133-134` (tetos de confiança) e `:161-165` (o portão)
- **Severidade:** Média
- **Cenário de falha:** o arquivo promete as "quatro condições de `assistente_lancar_direto` ... medidas UMA A UMA", e mede duas: sem conta (`:395`) e sem valor (`:409`), que falham também pelas próprias checagens de nulo. Nenhum caso tem valor, conta e categoria presentes com confiança abaixo de 80, embora o caso de `:429` registre que `'mercado 45,80 no nubank'` dá 70. `tests/assistente.test.mjs:326-340` (fora deste lote) cai por falta de categoria. Com a condição apagada, toda mensagem com valor, conta e categoria vira lançamento sem conferência, inclusive a de 70.
- **Prova:** execução 2 (cópia com `confianca >= 0`): `ℹ tests 15 · ℹ pass 15 · ℹ fail 0`.
- **Correção proposta:** um caso "ligado, tudo presente, confiança 70 → `pendente` e zero transações" com o texto que o próprio arquivo já mediu.
- **Conflita com ADR?** não (ADR-0035 e ADR-0063 §3.4 fixam o ≥ 80).
- **Status:** aberto

#### A12-207: o caso `TOKEN` do multi-assinante só prova o vínculo `ten` porque o caso anterior deu dono ao Bruno; sozinho, o 401 vem de outra guarda
- **Skill de origem:** test-guard (dependência de ordem e de estado deixado por outro teste)
- **Onde:** `tests/multiassinante.test.mjs:217-230` (depende de `:198-215`); `src/http/rotas.mjs:820-824`
- **Severidade:** Média (em ordem normal o arquivo roda sequencial e pega; `portal.test.mjs:193-205` e `retencao.test.mjs:225-236` criam os dois donos dentro do caso)
- **Cenário de falha:** se o schema de Bruno não tem dono, `rotas.mjs:820` responde 401 "este servidor ainda não tem dono cadastrado" antes de `identificar`, e o caso, que só olha o status, fica verde qualquer que seja o vínculo. Basta rodá-lo isolado (`--test-name-pattern`, `.only` ao depurar) ou reordenar os casos para a prova de isolamento entre assinantes sumir em silêncio.
- **Prova:** execução 3 (cópia com o vínculo quebrado na camada HTTP):
  ```
  AVISO: GET /api/contas -> 401 (este servidor ainda não tem dono cadastrado)
  ✔ TOKEN: o de um assinante NÃO abre o outro, nem apontando o Host (6050.6868ms)
  ℹ tests 1 · ℹ pass 1 · ℹ fail 0
  ```
- **Correção proposta:** `await virarDono(bruno)` dentro do próprio caso e afirmar a mensagem (`sessão expirada`), não só o 401.
- **Conflita com ADR?** não.
- **Status:** aberto

#### A12-208: o caso "falha na última etapa desfaz TUDO" confere só o registro; tirar o `dropSchema` da compensação deixa um schema órfão e o caso verde
- **Skill de origem:** test-guard (asserção que não alcança o efeito prometido)
- **Onde:** `tests/provisionar.test.mjs:177-205`; `src/provisionar.mjs:103-105`
- **Severidade:** Média
- **Cenário de falha:** o próprio comentário (`:177-182`) diz que a senha fraca reprova "depois de o registro e o schema já existirem". As asserções usam `tenantsDe` (`assinantes.listar`) e `quantos`, ambos do registro. Sabotagem: apagar `provisionar.mjs:103-105`. A linha do registro some (`:106-110`), o caso fica verde, e sobra `tenant_<slug>` migrado e sem linha (~83 objetos de catálogo). O `finally` de `comRegistro` não o derruba, porque o tenant da chamada que falhou nunca entra em `criados`. É o inchaço de catálogo que as memórias do projeto ligam ao banco de dev somente-leitura.
- **Prova:** por leitura: `tenantsDe = (await assinantes.listar(registro)).map(...)` (`:94`); nenhuma asserção de `schemaExiste` ou de `esquemasOrfaos` no caso.
- **Correção proposta:** contar schemas `tenant_%` antes e depois (ou usar `contarAssinantes(...).esquemasOrfaos`) e afirmar que nada sobrou.
- **Conflita com ADR?** não.
- **Status:** aberto

#### A12-209: as duas propriedades de fatura usam como oráculo a mesma expressão do código; um mês com a duração errada passa em 58 mil casos
- **Skill de origem:** test-guard + property-based-testing (tautologia: oráculo = implementação)
- **Onde:** `tests/propriedades.test.mjs:208-216` e `:218-232` (e o gerador `dataISO`, `:66-70`); `src/dominio/faturas.mjs:110`
- **Severidade:** Média
- **Cenário de falha:** a PROP 11 compara `faturas.dataDeFechamento(ref, dia)` com `datas.montar(ano, mes, Math.min(dia, datas.ultimoDiaDoMes(ano, mes)))`, que é literalmente `faturas.mjs:110`; a PROP 12 deriva o fechamento do mesmo `ultimoDiaDoMes`, e o gerador também. O relatório do A.11 apresenta os cinco anos × doze meses como prova de "todo mês de 28, 29, 30 e 31 dias", mas a duração vem do código sob teste. Sabotagem `DIAS_POR_MES[5] = 31` (junho com 31): fechamento em `2026-06-31`, data que não existe e que `ehDataISO` passa a aceitar.
- **Prova:** corpo literal das duas propriedades contra a cópia sabotada (`a12-copia2/prova-fatura.mjs`, só funções puras):
  ```
  PROP 1 verde: 1860 casos · PROP 2 verde: 56327 casos
  dataDeFechamento("2026-06", 31) = 2026-06-31 (data que não existe)
  ehDataISO("2026-06-31") = true
  ```
  A PROP 8 (`diffDias`) também não pega (0 falhas em 7 deslocamentos a partir de `2026-06-31`). `tests/datas.test.mjs:86-89` crava fevereiro, janeiro e abril, e `:97` só `2026-04-31`; junho, setembro e novembro não têm caso literal (grep; `datas.test` não foi executado).
- **Correção proposta:** oráculo independente no teste: tabela literal das doze durações com a regra gregoriana escrita à parte (ou `new Date(Date.UTC(ano, mes, 0)).getUTCDate()`), usada também pelo gerador.
- **Conflita com ADR?** não.
- **Status:** aberto

#### A12-210: o único caso de renda com início anterior à janela afirma só um teto (`<= 4`); zero lançamentos também passa
- **Skill de origem:** test-guard (asserção que passa com a sabotagem; piso/teto no lugar de igualdade)
- **Onde:** `tests/renda.test.mjs:178-186`; `src/dominio/assinaturas.mjs:222-233`
- **Severidade:** Média
- **Cenário de falha:** com hoje 20/03/2026 e 3 meses retroativos, o laço de `assinaturas.mjs:222-226` visita dez/2025 a mar/2026 e o esperado exato é 4. O caso aceita 0..4. Qualquer defeito que pule recorrência antiga (por exemplo, exigir `data_inicio` dentro da janela) deixa verde, e um salário cadastrado com início há anos, o caso comum, nunca seria lançado. Os demais casos do arquivo usam `data_inicio` 2026-01-05, dentro da janela. O projeto já registrou o custo de piso sem igualdade (armadilha 49, citada em `tests/vazamento-infra.test.mjs:37-43`).
- **Prova:** `assert.ok(r.criadas <= 4, ...)` (`:185`); cálculo do esperado por `assinaturas.mjs:222-233`.
- **Correção proposta:** `assert.equal(r.criadas, 4)` e as quatro datas.
- **Conflita com ADR?** não.
- **Status:** aberto

#### A12-211: a propriedade de importação idempotente não tem guarda de não-vacuidade
- **Skill de origem:** property-based-testing (vacuidade)
- **Onde:** `tests/propriedades.test.mjs:293-318`
- **Severidade:** Baixa (a sabotagem que a torna vácua quebraria, em princípio, os testes de importação do outro lote; não verificado)
- **Cenário de falha:** se `previsualizar` marcasse toda linha como `duplicada`, `novas` fica vazio (`:293`), nada é confirmado, `p2.resumo.novas === 0`, os comprimentos batem, o segundo `confirmar` rejeita com "nenhum lançamento" e `0 === 0`: a propriedade passa sem ter importado nada. O próprio arquivo aplica a guarda recíproca na PROP 13 (`:248-251`) e não aqui.
- **Prova:** por leitura das asserções `:304-318`.
- **Correção proposta:** `assert.ok(novas.length > 0, caso)` e `depoisDaPrimeira` maior que a contagem antes do caso.
- **Conflita com ADR?** não.
- **Status:** aberto

#### A12-212: fora do Stripe, nenhum teste prende a comparação em tempo constante; o do Telegram "prova" com a igualdade de duas constantes do próprio teste
- **Skill de origem:** test-guard (Regra 4, teste sem bug que o justifique; portão ausente onde o arquivo promete medir)
- **Onde:** `tests/telegram-webhook.test.mjs:17` (promessa) e `:188-190`; `tests/seguranca.test.mjs:363-371`; `src/http/api.mjs:914`; `src/http/seguranca.mjs:34-40`
- **Severidade:** Baixa (timing pela rede sobre 32+ caracteres é improvável)
- **Cenário de falha:** trocar `api.mjs:914` por `apresentado === ctx.telegram.segredoWebhook`, ou `tokensIguais` por `a === b`, deixa `telegram-webhook` e `seguranca` verdes: os dois só olham o resultado, e tempo não aparece no resultado. `stripe.test.mjs:396-415` reconheceu isso e pôs portão estático, só para o Stripe; `api.mjs:905-908` diz que o segredo do Telegram não tem freio de tentativas.
- **Prova:** `assert.equal('x'.repeat(40).length, SEGREDO.length)` (`:189`).
- **Correção proposta:** estender o portão estático de `stripe.test.mjs:416` a `tokensIguais` (exigir `timingSafeEqual`) e ao manipulador do Telegram (exigir `tokensIguais`).
- **Conflita com ADR?** não.
- **Status:** aberto

#### A12-213: "a rotação por assinante conta só os arquivos DELE" é tautológico e aceita zero arquivos
- **Skill de origem:** test-guard (asserção tautológica; depende de arquivos deixados por casos anteriores)
- **Onde:** `tests/manutencao.test.mjs:385-395`; `src/core/backup.mjs:166`
- **Severidade:** Baixa
- **Cenário de falha:** o caso afirma `dirname(b.caminho) === dir` para cada item de `listarBackups(dir)`, e `caminho` é construído como `path.join(dirBackups, nome)`: verdadeiro para qualquer saída. O diretório de `tenants[1]` nunca recebe backup, então o laço roda zero vezes nele. Um dump de outro assinante com nome `financas-*.sql` no diretório seria listado e rotacionado como dele, e o caso seguiria verde.
- **Prova:** `caminho: path.join(dirBackups, nome)` (`backup.mjs:166`).
- **Correção proposta:** apagar o caso (a titularidade real é conferida pelo conteúdo em `:360-383`) ou afirmar contagens exatas por diretório.
- **Conflita com ADR?** não.
- **Status:** aberto

### Já conhecido (não conta como achado novo)
Confirmações, do lado do teste, dos achados de código de outros passos:
- **A6-01** (empate de `created`): nenhum caso de `webhook.test.mjs` ou `stripe.test.mjs` envia dois eventos do mesmo segundo com estados diferentes. `eventoAssinado` usa `new Date()` e cliente distinto por evento (`webhook.test.mjs:111-128`); `stripe.test.mjs:292-295` só confere a conversão de `created`. Mesma causa.
- **A6-03** (produto não conferido): `stripe.test.mjs:231-249` e `webhook.test.mjs:134-142` ratificam que um checkout de assinatura pago, sem preço nem Payment Link, cria assinante `ativa`; `priceId: 'price_teste'` entra na configuração (`webhook.test.mjs:64`) e nenhum caso o lê. Mesma causa.
- **A8-04** (expurgo sem chamador): `telegram-webhook.test.mjs:291-292` repete "o expurgo de 30 dias já existe e já roda"; a asserção (`:322`) só confere `expira_em > recebido_em`. `retencao-varredura.test.mjs` não chama `expurgarArquivosVencidos`. Mesma causa.
- **A2-04** (`STRIPE_WEBHOOK_SECRET` sem piso): `rotacao.test.mjs:101-112` cobre só vazio e vírgula; `local.test.mjs:339` trata `whsec_placeholder` como configuração completa. Nenhum caso exige piso. Mesma causa.
- **A5-04** (Markdown sem escape): nenhuma mensagem de `telegram-webhook.test.mjs` contém `*` ou `_`, e o dublê (`:45-75`) responde `ok: true` a todo `sendMessage`, qualquer que seja o `parse_mode`: ele não pode reproduzir a recusa da Bot API. O dublê confirma a si mesmo. Mesma causa.
- **A5-05** (confiança do modelo descartada): relacionado ao A12-206; a correção do A5-05 aperta o mesmo portão, e hoje não haveria caso para prová-la. Causas distintas.
- Portões cegos já corrigidos, conferidos e não repetidos: C-2 (`local.test.mjs:1030-1072` lê `src/migrations-pg/`), C-3 (`pg-schema.test.mjs:93`), C-4 (`local.test.mjs:313-373` cobra `DATABASE_URL`), B-9 e C-2 da Fase P (`assert.rejects` em `provisionar.test.mjs:221`, `retencao-varredura.test.mjs:223`, `migracoes.test.mjs:202`). A12-201 é da classe do C-2 e A12-202 da classe do C-4, em instâncias novas.
- qa-postgres A, B e C: não tocados por este lote.

### Verificado e correto
- `stripe.test.mjs:81-91`: vetor fixo do HMAC calculado fora do módulo; impede que `assinar` e `verificarAssinatura` errem juntos.
- `stripe.test.mjs:416-435`: o recorte `verificarAssinatura`..`assinar` contém a comparação (`src/integracoes/stripe.mjs:106-188`); portão declaradamente parcial.
- `webhook.test.mjs:287-318` e `multiassinante.test.mjs:349-385`: recíprocos derivados de `ROTAS`, com denominador afirmado.
- `portal.test.mjs:193-205`, `:207-233` e `retencao.test.mjs:225-236`: vínculo do token com os dois donos criados no próprio caso; procedência do `customer`.
- `retencao-varredura.test.mjs:152-177`: três assinantes e afirmação no banco, não no relatório; `:279-280` denominador do recorte estático.
- `vazamento-erro.test.mjs:460-482` e `:505-519`: classificação por destinatário com denominadores exatos e bijeção com as classes de `src/`.
- `vazamento-infra.test.mjs:78-91` e `observabilidade.test.mjs:81-95`: provam que o medidor acusa o defeito.
- `status-erro.test.mjs:194-201` e `:247-252`: a sonda atravessa a resolução de tenant; o caminho feliz é afirmado.
- `teto-monetario.test.mjs:98-114` e `:160-176`: recíprocos no teto e em base sadia.
- `money.test.mjs`: todas as funções síncronas, `assert.throws` correto; o NBSP de `:33` é real (bytes `302 240`).
- `propriedades.test.mjs`: PROP 1 a 10 e 13 têm oráculo independente (navegador × servidor) ou recíproco (`:248-251`); semente fixa e caso na mensagem de falha (`:73-84`).
- `telegram-webhook.test.mjs:114-125` (denominador da semente) e `:429-452` (recíproco do lançamento).
- `rotacao.test.mjs:172-244`: ponta a ponta pela rota, com o terceiro segredo recusado.
- `tenant.test.mjs:58-98`: recusa sem saneamento; `sessao-tenant.test.mjs:122-151`: verificação simétrica do `ten`.
- `migracoes.test.mjs`: `assert.rejects` sobre async em todos os casos de erro.
- `pdf-fatura.test.mjs:90-212`: `lerPdfFatura` é síncrona (`src/importadores/pdf-fatura.mjs:324`), `assert.throws` correto.
- Regras 1, 2 e 8 da skill: os dublês estão na fronteira (`fetch` do Stripe e do Telegram, resguardo de `pg_dump`); nenhum módulo interno é dublado e nenhum objeto de estado é falsificado.

### Não verificado
- `recorrencia.test.mjs` (740 linhas), `relatorios.test.mjs` (441) e `multipart.test.mjs` (322): lidos só pelo índice de casos e pela busca de `assert.throws` sobre função async (nenhum); a leitura linha a linha não foi feita. `pdf-fatura.test.mjs:1-89` também não.
- As sabotagens de A12-201, 202, 203, 204, 208, 210, 211, 212 e 213 foram provadas por leitura; o limite era de três execuções, e a do A12-202 apagaria dado.
- Se `DIAS_POR_MES[5] = 31` é pego por `tests/datas.test.mjs` (fora do lote): não executado.
- Se o registro global de dev tem hoje assinante `cancelada` vencido que o A12-202 apagaria: não consultado.
- As cópias sabotadas ficaram em `scratchpad/a12-copia` (com `rotas.mjs:876` alterado) e `scratchpad/a12-copia2` (com `datas.mjs:31` alterado). Nada em `src/` foi tocado.
