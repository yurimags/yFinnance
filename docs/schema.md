# Schema do banco

Postgres 17 (Supabase) via `pg` · isolamento por **schema**, nunca por coluna
`tenant_id` (ADR-0041, ADR-0060, ADR-0061).

Este documento acompanha as migrations. Ao criar uma migration nova, atualize
aqui na mesma leva — schema e documentação divergentes é como um número errado
passa despercebido. **Há portão:** `tests/local.test.mjs` recusa a suíte se
algum arquivo em `src/migrations-pg/` não aparecer na tabela do seu conjunto, ou
se a versão declarada não bater com a contagem no disco.

⚠️ **Este arquivo descrevia o SQLite v14 até a Fase R.** O app não usa SQLite
desde a Fase O (ADR-0060). O que está escrito abaixo é o banco que **existe**.

---

## Onde cada coisa mora

O banco é um só. O que separa um assinante do outro é o **schema**, e o
`search_path` de uma requisição é `'<schema do assinante>, util, extensions'` —
montado por parâmetro, **nunca** por concatenação de string (regra 20/21).

| schema | quem é | quantos existem |
|---|---|---|
| `extensions` | onde vive `unaccent`. Convenção do Supabase | um |
| `util` | funções compartilhadas. **Nunca dados** | um |
| `registro` | a plataforma: quem contratou, cobrança, operadores | um |
| `tenant_<slug>` | o financeiro de **um** assinante | um por assinante |
| `public` | **vazio de propósito** | um |

⛔ **Nada do produto vai para `public`.** O PostgREST publica `public` com a
chave anônima — a que viaja dentro do navegador de qualquer visitante. Uma
função em `public` vira endpoint RPC (ADR-0060 §4).

⛔ **`registro` e `tenant_*` nunca se ligam:** nenhuma FK, nenhum JOIN, nunca
(regra 19). A garantia não é disciplina de quem escreve a consulta — é o fato de
os dois nunca estarem no mesmo `search_path`.

⛔ **Um schema de assinante que NÃO EXISTE resolve em `util`, em silêncio.** O
Postgres ignora sem erro um schema inexistente no `search_path`. Foi assim que
um schema de assinante inteiro foi parar dentro de `util`, e todo assinante
nesse estado dividia as MESMAS tabelas. `prepararBanco` recusa, e há dois
portões em `tests/banco.test.mjs`. **Não os afrouxe.**

---

## Migrations — `bootstrap`

`src/migrations-pg/bootstrap/` · aplicado **uma vez no banco**, fora de qualquer
schema de assinante. Versão atual: **v4**

| arquivo | o que traz |
|---|---|
| `001-extensoes-e-util.sql` | a extensão `unaccent` em `extensions`, o schema `util` e as suas 5 funções |
| `002-papeis-e-rls.sql` | papéis separados e políticas RLS por schema |
| `003-cifra-dados.sql` | envelopes autenticados e índices de igualdade por HMAC |
| `004-armazenamento-cifrado-v1.sql` | projeções tipadas e restauração transacional |

---

## Migrations — `registro`

`src/migrations-pg/registro/` · aplicado **uma vez**, dentro do schema
`registro`. Versão atual: **v21**.

| arquivo | o que traz |
|---|---|
| `001-inicial.sql` | 6 tabelas, 7 índices e o trigger anti-`TRUNCATE` da auditoria da plataforma |
| `002-cortesia-de-licenca.sql` | prazo de cortesia que o operador concede sem alterar o estado da assinatura |
| `003-rls.sql` | políticas RLS do registro |
| `004-dados-cifrados.sql` | cifragem e conferência dos dados do registro |
| `005-telegram-vinculos.sql` | convites e vínculos cifrados do Telegram, com índices cegos e RLS forçada |
| `006-canais-meta.sql` | vínculos cifrados de WhatsApp e Instagram e metadados de entrega com RLS forçada |
| `007-exclusao-atomica.sql` | grants mínimos de USAGE e SELECT/DELETE ao provisionador na view/base de assinantes para DROP e cadastro no mesmo commit; RLS preservada |
| `008-pedidos-operador.sql` | ledger de criação de operador por autor/operação/chave, fingerprint e resposta com senha inicial cifrada; reivindicação e efeito na mesma transação e RLS forçada |
| `009-solicitacoes-direitos.sql` | protocolos cifrados de exportação/exclusão para conta suspensa, vinculados ao titular, sessão e suspensão; RLS forçada, resolução administrativa auditada |
| `010-cobranca-riscos.sql` | fila cifrada de reembolsos, disputas e avisos de fraude, idempotência por evento, associação por IDs Stripe, RLS forçada e revisão do operador auditada; sem ação financeira automática |
| `011-atendimento.sql` | conversas e mensagens cifradas de atendimento |
| `012-encerramento-atendimento.sql` | encerramento e avaliação cifrada de conversas |
| `013-uso-logins.sql` | eventos de início de sessão por conta, índices para logins recentes e consulta por conta, RLS forçada e exclusão em cascata com o assinante |
| `014-adesao-cobranca-live.sql` | estado cifrado da adesão da conta beta à cobrança live, com referência única e exclusão em cascata |
| `015-whatsapp-entregas.sql` | aliases de identidade WhatsApp em HMAC com RLS e metadados para correlacionar as respostas da Meta |
| `016-idioma-checkout-adesao.sql` | idioma cifrado da tentativa de Checkout, preservado nos reenvios ao Stripe |
| `017-confirmacao-email-cadastro.sql` | confirmação cifrada do cadastro, limites de envio, hashes do link e do cookie, vínculo com o Checkout e exclusão em cascata |
| `018-google-oauth.sql` | vínculo Google por titular e usuário, índice cego do identificador Google e estados OAuth descartáveis com RLS forçada |
| `019-google-oauth-desktop.sql` | retorno local do login Windows com porta limitada, desafio PKCE e código de uso único armazenado por hash, com RLS forçada e exclusão em cascata |
| `020-quota-oauth-origem.sql` | coluna opcional de pseudônimo rotativo da rede para limitar inícios OAuth anônimos sem guardar o IP bruto |
| `021-cadastro-google.sql` | plano, mercado e idioma informados em conjunto no estado OAuth de cadastro sem assinante. A tabela `google_cadastros` vincula a confirmação de e-mail ao índice cego único da identidade Google, registra a conclusão e acompanha a exclusão da confirmação em cascata |

⚠️ Este arquivo **nasceu depois do schema que descreve**: o `registro` de
desenvolvimento foi aplicado à mão, sem arquivo, e por isso ninguém o revisou. A
medição de 20/08/2026 achou cinco divergências, quatro das quais quebravam o JS
em silêncio. Estão listadas no §2 do próprio arquivo, uma a uma, com o sintoma.

---

## Migrations — `tenant`

`src/migrations-pg/tenant/` · aplicado **uma vez por assinante**, dentro de
`tenant_<slug>`. Versão atual: **v13**

| arquivo | o que traz |
|---|---|
| `001-inicial.sql` | 20 tabelas, 35 índices, 4 views, 4 triggers e a coluna gerada `transacoes.busca` |
| `002-semear.sql` | 62 categorias, 15 configurações e a linha única de `_saude` |
| `003-arquivos-importados.sql` | a tabela `arquivos_importados` e 2 índices — os bytes do extrato, entre o upload e o confirmar |
| `004-telegram-updates.sql` | a tabela `telegram_updates` e 1 índice — a idempotência do webhook do assistente, sem PII |
| `005-rls.sql` | políticas RLS de cada cliente |
| `006-dados-cifrados.sql` | cifragem do legado e conferência de saldos e faturas |
| `007-canal-instagram.sql` | admite Instagram no gatilho da view cifrada de entrada, sem regravar os dados |
| `008-extrato-pdf.sql` | admite `pdf_conta` nas funções que validam e cifram lotes e lançamentos de extratos importados |
| `009-idempotencia-parcelamentos.sql` | pedidos por usuário, operação e chave, com impressão do corpo e resposta cifrados; reserva e efeito na mesma transação, RLS forçada e replay persistente |
| `010-idioma-usuario.sql` | preferência de idioma cifrada por usuário, protegida por RLS e removida junto com o usuário |
| `011-chat-financeiro.sql` | consentimento e contexto efêmero de consultas no Telegram em armazenamento cifrado e com RLS |
| `012-open-finance.sql` | conexões por titular e extrato fictício cifrado com chave idempotente por conexão, ambos sob RLS |
| `013-recorte-transacoes.sql` | visão de recorte autenticada do Extrato com subchaves derivadas por consulta, somente leitura sob RLS e sem dados adicionais em disco |

⚠️ A numeração de cada conjunto é **independente** e começa em `001`. Os três
têm um `001-inicial.sql`, e é por isso que `_migrations` ganhou a coluna `alvo`:
apontar o conjunto errado para um schema já migrado dava o diagnóstico errado
("alguém editou uma migration aplicada"), quando o fato era outro.

---

## Convenções obrigatórias

Valem para **toda** tabela criada daqui em diante.

| convenção | forma | por quê |
|---|---|---|
| Dinheiro | `bigint` de centavos, sufixo `_centavos` | nunca ponto flutuante em caminho monetário |
| Sinal | negativo = saída, positivo = entrada | `transacoes.valor_centavos` |
| Data | `text` `YYYY-MM-DD` + `CHECK … ~ '^[0-9]{4}-…'` | ver abaixo |
| Instante | `text` ISO-8601 UTC com sufixo `Z`, largura fixa | ordem lexicográfica **é** ordem cronológica |
| Mês de referência | `text` `YYYY-MM` | `faturas.mes_referencia`, `orcamentos.mes` |
| Booleano | `smallint` 0/1 + `CHECK (col in (0, 1))` | ver abaixo |
| Enum | `text` + `CHECK (col in (…))` | o banco recusa, não só o código |
| Chave | `bigint generated always as identity` | |
| Exclusão | `references … on delete restrict` | falha, não cascateia |

### ⛔ Por que data e instante são `text`, e não `timestamptz`

O `pg` devolve `timestamptz` como objeto `Date` do JS. **Todo** o app compara
data como string ISO — `s.expira_em <= agoraISO()`, `graca_ate <= agora`. E
`Date <= string` não explode: coage, e **às vezes** acerta.

Não há **uma** operação de data no SQL que um tipo nativo fosse acelerar: toda a
aritmética vive em `src/core/datas.mjs`. O tipo nativo pagaria zero e cobraria
uma classe de bug que só aparece em produção.

### ⛔ Por que booleano é `smallint` 0/1, e não `boolean`

Várias dessas colunas **saem na resposta da API** (`admins.ativo` em
`admin.mjs`, por exemplo). Trocar por `boolean` muda o contrato visto pelo
cliente de `1` para `true` sem que nenhum teste de banco perceba — é mudança de
**contrato** disfarçada de tipo.

### ⚠️ `int8` chega como string

`bigint` volta do `pg` como **string**, não como número. Quem soma
`valor_centavos` sem `Number()` concatena texto. É a causa C-3 da Fase P, e ela
já custou uma rodada inteira.

---

## `util` — as 5 funções compartilhadas

Nenhuma delas guarda dado. Todas existem porque o Postgres **não aceita
parâmetro onde vai um identificador**, e a saída errada — montar o
`create schema` por concatenação em JS — deixaria o slug como única coisa entre
um cliente e um `create schema`.

| função | o que faz |
|---|---|
| `util.sem_acento(text)` | o equivalente do `remove_diacritics 2` do FTS5. `IMMUTABLE` por fixação do `regdictionary` — exigência da coluna gerada |
| `util.slug_valido(text)` | a forma do slug: 3 a 56 caracteres, minúsculo, `^[a-z0-9][a-z0-9-]*$` |
| `util.schema_do_tenant(text)` | `'tenant_' \|\| slug`, recusando slug fora da forma **sem ecoar o slug** |
| `util.criar_schema_de_tenant(text)` | cria o schema. **Recusa se já existir** — um schema que existe é o banco de alguém |
| `util.dropar_schema_de_tenant(text)` | ⛔ **destrutiva, sem volta e sem modo seco** |

### ⛔⛔ O teto do slug é 56, e não 63

`max_identifier_length` do Postgres é **63 bytes**, e ele trunca **em silêncio**.
`'tenant_'` mais 63 caracteres dá 70 bytes. Medido no próprio banco:

```sql
select ('tenant_'||repeat('a',63))::name = ('tenant_'||repeat('a',63)||'DIFERENTE')::name;
-- t
```

Dois assinantes **distintos** cujos slugs compartilhem os primeiros 56
caracteres cairiam no **mesmo schema** — o colapso total do isolamento do
ADR-0041. `63 − length('tenant_') = 56`.

O teto vive em **três** lugares e os três têm de concordar: `util.slug_valido`,
`FORMA_TENANT` em `src/core/tenant.mjs`, e o `CHECK` de
`registro.assinantes.tenant`. Alargar um sem os outros dois rearma a mina por um
lado só.

---

## `registro` — o schema da plataforma

Base da migration001: 6 tabelas e 7 índices; migrations posteriores ampliam o registro.

| tabela | o que guarda |
|---|---|
| `assinantes` | quem contratou, em que `estado`, em que `plano`, e até quando |
| `stripe_eventos` | a idempotência do webhook. A PK **é** o `event_id` do Stripe |
| `cobranca_riscos` | ocorrências cifradas de risco Stripe e revisão do operador, sem FK ao assinante; conserva triagem após exclusão e não recria o titular |
| `admins` | os operadores da plataforma (ADR-0057) |
| `admin_sessoes` | a sessão do console de operação — `token_hash`, nunca o token |
| `admin_auditoria` | append-only: o que um operador fez com a conta de quem |
| `uso_logins` | identificador do evento, identificador da conta e horário da nova sessão do titular |
| `_migrations` | o histórico deste schema |

**Índices:** `idx_assinantes_estado`, `idx_assinantes_customer`,
`idx_assinantes_plano`, `idx_stripe_eventos_tenant`, `idx_admin_sessoes_admin`,
`idx_admin_auditoria_quem`, `idx_admin_auditoria_alvo`.

**Lista fechada:** `assinantes.estado in ('pendente', 'ativa', 'inadimplente',
'cancelada')`. O entitlement precisa **falhar fechado** — um estado que o código
não conhece não pode virar acesso liberado.

⚠️ `assinantes.plano` **não** tem `CHECK`, e a ausência é deliberada: a lista de
planos vive em `core/assinantes.mjs` e muda com o código. Um `CHECK` faria
lançar plano novo virar migration.

**Duas invariantes que impedem estado sem prazo:**

- `inadimplente` sem `graca_ate` é acesso negado para sempre;
- `cancelada` sem `retencao_ate` é dado de cliente sem data de expurgo — o
  oposto dos 90 dias do ADR-0046.

**Trigger:** `trg_admin_auditoria_sem_truncate` (`before truncate`). Um
`before delete for each row` **não** dispara em `TRUNCATE`, e uma trilha que se
esvazia com um comando não é trilha.

⛔ `admin_auditoria.admin_id` **não** tem FK e é anulável de propósito: apagar um
operador não pode apagar o rastro do que ele fez. `admin_email` fica gravado na
linha pela mesma razão.

⛔ **Vocabulário de cobrança não entra no schema do cliente** (regra 11).
`stripe_eventos` vive aqui, e nunca em `tenant_*` — senão ele viajaria no backup
e na exportação de quem não tem nada com isso. Há portão em
`tests/cobranca.test.mjs`.

---

## `tenant_<slug>` — o schema de um assinante

21 tabelas, 37 índices, 4 views, 4 triggers — somando as três migrations.
(A migration `001` sozinha traz 20 tabelas e 35 índices; a `003` acrescenta
`arquivos_importados` e os dois índices dela.)

### Tabelas

| tabela | o que guarda |
|---|---|
| `_migrations` | o histórico deste schema |
| `_saude` | uma linha só (`check (id = 1)`): quando o schema nasceu, e a última abertura |
| `usuarios` | o titular e os membros. `papel in ('dono', 'membro')` |
| `preferencias_usuario` | idioma opcional do usuário, `pt-BR` ou `en-US`, em uma linha cifrada própria |
| `sessoes` | refresh por família, com `token_hash` — nunca o token |
| `categorias` | árvore. `tipo in ('despesa', 'receita', 'transferencia', 'investimento')` |
| `contas` | `tipo in ('conta_corrente', 'cartao_credito', 'dinheiro', 'investimento', 'poupanca', 'outro')` |
| `tags` | rótulos livres |
| `lotes_importacao` | um lote por arquivo importado, com `hash_arquivo` e `desfeito_em` |
| `faturas` | do cartão. `status in ('aberta', 'fechada', 'paga', 'futura_projetada')` |
| `parcelamentos` | 2 a 99 parcelas |
| `assinaturas` | recorrentes. `periodicidade in ('semanal', 'mensal', 'bimestral', 'trimestral', 'semestral', 'anual')` |
| `transacoes` | o centro. Ver abaixo |
| `transacao_tags` | N:N, PK composta |
| `orcamentos` | por categoria e mês, com `rollover` |
| `categorizacao_aprendida` | termo → categoria, com contagem de acertos |
| `configuracoes` | chave/valor tipado: `tipo in ('texto', 'inteiro', 'booleano', 'data', 'json')` |
| `perfis_importacao` | mapeamento de CSV por instituição |
| `reconciliacoes` | saldo informado × calculado, e o delta |
| `entrada_mensagens` | a caixa de entrada do assistente. Ver abaixo |
| `audit_log` | **append-only**. Ver abaixo |
| `arquivos_importados` | os bytes de um extrato enviado, entre o upload e o confirmar. Ver abaixo |

### `transacoes` — as listas fechadas

- `origem in ('manual', 'ofx', 'csv_conta', 'csv_fatura', 'pdf_fatura', 'pluggy', 'recorrencia')`
- `metodo` anulável, ou `in ('pix', 'debito', 'credito', 'boleto', 'ted', 'dinheiro', 'transferencia_interna')`
- `valor_centavos <> 0` — lançamento de valor zero não é lançamento
- `hash_dedupe` obrigatório; é o que impede reimportar o mesmo arquivo duas vezes

`transferencia_par_id` e `estorno_de_id` apontam para a própria tabela, as duas
com `on delete restrict`.

### `entrada_mensagens` — nada vira lançamento sozinho

`canal in ('telegram', 'whatsapp', 'manual')`, `tipo in ('texto', 'foto',
'audio', 'documento')`, `situacao in ('pendente', 'lancada', 'descartada',
'erro')`, e `confianca between 0 and 100`.

O índice `idx_entrada_msg` é **único** sobre `(canal, origem_msg_id)`: é a
idempotência do assistente, e é o que impede que uma reentrega vire lançamento
duplicado.

### `audit_log` — append-only, e medido

`acao in ('criar', 'atualizar', 'excluir', 'importar', 'desfazer', 'conciliar',
'sistema')`. `antes`/`depois` são `text` com JSON dentro — **não** `jsonb`,
porque o leitor faz `JSON.parse`, e `jsonb` já devolveria objeto.

Três triggers sobre a mesma função `trg_audit_append_only()`:

| trigger | quando |
|---|---|
| `trg_audit_sem_delete` | `before delete for each row` |
| `trg_audit_sem_update` | `before update for each row` |
| `trg_audit_sem_truncate` | `before truncate for each statement` |

⛔ **Consequência a saber, e ela já custou um defeito:** por causa do
`before delete`, `audit_log` fica **FORA** da restauração de um tenant
(`restaurarTenant`). Não é omissão — é a decisão certa por si, e o comentário do
código afirmava o contrário até a Fase Q.

O quarto trigger é `trg_transacoes_descricao_original_imutavel`: um
`before update of descricao_original` que recusa quando o valor muda de fato. O
que o banco importou não é reescrito.

### `arquivos_importados` — uma ponte, não um arquivo

Os bytes de um extrato vivem em `bytea` no próprio Postgres. A escolha é da
**regra de uma dependência só**: Blob, S3 ou Storage exigiriam um cliente novo,
e portanto um ADR revogando aquela regra, para comprar uma capacidade que este
produto não precisa — os arquivos são pequenos, vivem poucos dias e nunca são
servidos ao público.

⚠️ E o `bytea` dá de graça o que um bucket externo cobraria: os bytes nascem
**dentro do schema do assinante**, então o isolamento do ADR-0041 vale para eles
sem uma linha a mais, o `pg_dump --schema` do resguardo já os leva, e o
`drop schema … cascade` da exclusão de retenção já os apaga.

| coluna | por quê |
|---|---|
| `nome` | é do CLIENTE, e por isso é **dado, nunca caminho**. A barreira contra `../`, byte nulo e barra vive no parser de multipart |
| `tipo_declarado` | o `Content-Type` declarado. **Diagnóstico, nunca decisão** — quem descobre o formato é `inspecionar`, olhando os bytes |
| `bytes` | teto de **10 MiB** por `CHECK`, mais `octet_length(conteudo) = bytes` para a linha não poder mentir sobre si |
| `hash_arquivo` | **não** é UNIQUE: reenviar o mesmo arquivo é legítimo. Quem impede duplicação é o `hash_dedupe` por lançamento |
| `expira_em` | ⛔ o prazo de vida é **30 dias**, e ele é COLUNA e não constante em JS — mudar o prazo no futuro não reescreve o destino do que já existe |

### Views

`v_saldos`, `v_transacoes`, `v_faturas`, `v_assinaturas` — leitura derivada, sem
estado próprio.

### `transacoes.busca` — a coluna gerada que substituiu o FTS5

```sql
alter table transacoes
  add column busca tsvector
  generated always as (
    to_tsvector('simple', util.sem_acento(
      coalesce(descricao,'') || ' ' || coalesce(descricao_original,'') || ' ' ||
      coalesce(contraparte,'') || ' ' || coalesce(observacao,'')
    ))
  ) stored;
```

Índice `idx_transacoes_busca` (GIN). Ela substitui a tabela virtual
`transacoes_fts` e os 3 triggers que a mantinham.

⛔ **A configuração é `simple`, e não `portuguese`.** `portuguese` faz stemming,
e o FTS5 não fazia — seria uma melhora que ninguém pediu e que mudaria em
silêncio quais lançamentos aparecem numa busca por nome de estabelecimento.

⚠️ **A consulta precisa passar pelo MESMO `util.sem_acento`**, nos dois lados:

```sql
where busca @@ to_tsquery('simple', util.sem_acento($1))
```

---

## O que mudou do SQLite para o Postgres

| era | virou |
|---|---|
| `dados/financas.db`, um arquivo por assinante | um schema `tenant_<slug>` por assinante |
| `PRAGMA` conferido em toda abertura | `search_path` por parâmetro, e `prepararBanco` recusando schema inexistente |
| `STRICT` em toda tabela (ADR-0006) | a tipagem do próprio Postgres |
| `INTEGER` de centavos | `bigint` de centavos — que **volta como string** |
| `TEXT … GLOB` para data | `text … ~ '^[0-9]{4}-…'` |
| FTS5 `unicode61 remove_diacritics 2` | coluna gerada `tsvector` + `util.sem_acento` |
| 14 migrations num conjunto só | 3 conjuntos independentes: `bootstrap`, `registro`, `tenant` |
| `VACUUM INTO` como resguardo pré-migração | `pg_dump --schema`, **injetado** — quem não injeta não migra banco povoado |

⚠️ As 14 migrations SQLite continuam em `src/migrations/`, **e nenhum código as
usa**. Elas são história, não schema.

## Proteção do armazenamento PostgreSQL

- `bootstrap/002-papeis-e-rls.sql` cria os papéis de execução e provisionamento e instala políticas por schema para tabelas e views.
- `bootstrap/003-cifra-dados.sql` instala os envelopes autenticados e os índices de igualdade derivados por HMAC.
- `bootstrap/004-armazenamento-cifrado-v1.sql` converte as tabelas para armazenamento cifrado com views tipadas e prepara as chaves estrangeiras para restauração transacional.
- `registro/003-rls.sql` e `tenant/005-rls.sql` habilitam e forçam RLS nas tabelas do registro e dos clientes.
- `registro/004-dados-cifrados.sql` e `tenant/006-dados-cifrados.sql` cifram o legado, conferem os dados por tabela e reaplicam as políticas aos objetos físicos. A migration do cliente também confere `v_saldos` e `v_faturas` antes do commit.

O Postgres recebe as chaves em parâmetros locais à transação, a partir do ambiente do servidor. Os arquivos de backup usam AES-256-GCM. Identificadores usados em relacionamentos, controles de autenticação, metadados de migração e hashes de senha ou sessão mantêm o formato original.
