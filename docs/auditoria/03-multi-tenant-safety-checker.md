# A.3: multi-tenant-safety-checker

**Data:** 30/09/2026 · **Skill:** `multi-tenant-safety-checker` · **Alvo:** `src/core/tenant.mjs`, `src/core/assinantes.mjs`, `src/core/esquemas.mjs`, `src/core/banco.mjs`, `src/core/conexao.mjs`, `src/core/exclusao.mjs`, `src/http/tenants.mjs`, `src/http/rotas.mjs` (resolução e vínculo do token), `src/http/api.mjs` (rotas que abrem ou apagam tenant), `src/dominio/admin.mjs`, `src/app.mjs` (`prepararBanco`), `api/proxy.mjs`, `servidor-hospedado.mjs`, `src/manutencao.mjs`, `src/ferramentas/{excluir-assinante,restaurar-tenant,backup-agora,varrer-retencao,migrar-frota,limpar}.mjs`, `src/migrations-pg/{bootstrap,registro}/001-*.sql`
**Método:** a skill manda (1) ligar e forçar RLS em toda tabela, (2) pôr o contexto do tenant em toda requisição via `SET LOCAL`, (3) validar o tenant a partir do JWT, (4) proibir SQL cru sem filtro de tenant, (5) escopar jobs de fundo e arquivos por tenant, (6) testar consulta, atualização e exclusão cruzadas, e (7) auditar a configuração. O isolamento aqui é por **schema** (ADR-0060 §4, ADR-0065, ADR-0067), e o ADR-0060 §6 recusa RLS nesta fase, então (1) e o script de auditoria de RLS foram **descartados** (recomendar RLS seria conflito com ADR, e não virou achado). O resto foi traduzido para: (2) `search_path` por `set_config(..., true)` parametrizado e local à transação, e **quem é dono do cliente emprestado** durante a transação; (3) o `ten` do access token contra o tenant resolvido pelo `Host`; (4) as três cintas do slug (`FORMA_TENANT`, `validarSchema`, `util.slug_valido`/`schema_do_tenant` com `%I`) e o CHECK de `registro.assinantes.tenant`, teto 56; (5) as ferramentas de operador e as rotas do painel que atravessam tenants (ficha, exclusão, restauração, backup, migrar-frota, varrer-retencao); (6) os caminhos de abertura de tenant contra o caso do ADR-0065 (lista de chamadores de `abrir`/`prepararBanco`/`criarSeFaltar`) e o ciclo de vida do handle em cache. Nenhum banco, rede ou `npm test`. As provas executadas são funções puras em `node -e` e duas simulações sem rede: o `pg-pool` **real** de `node_modules` com um `Client` falso que imita o que importa do Postgres (`set_config` local à transação, `commit`/`rollback` zeram, `begin` dentro de transação é só aviso), sem `DATABASE_URL`.

## Resumo
| severidade | quantos |
|---|---|
| Crítica | 0 |
| Alta | 1 |
| Média | 0 |
| Baixa | 1 |

As cintas de forma e de vínculo resistiram: o slug tem a mesma regra em quatro lugares (JS, forma do schema, `util.slug_valido`, CHECK do registro), o teto 56 impede a colisão por truncamento, o token de A é recusado em B nos dois sentidos, o cache é por tenant e confere o registro a cada requisição, e toda abertura de tenant passa por uma conferência de existência antes do primeiro uso. **O ponto fraco não está no nome do schema, está no cliente emprestado.** O achado A3-01 mostra que `fechar()` solta um cliente que pertence à transação de outra requisição, e como o `pg-pool` reatribui `client.release` a cada empréstimo, a segunda soltura (a da transação original) libera o empréstimo **do próximo dono**, de outro assinante: o cliente vai a um terceiro assinante com a transação do segundo ainda aberta, e o segundo passa a ler o schema do terceiro. Isso atravessa a fronteira de schema, ao contrário do que o qa-postgres registrou para o achado A. O A3-02 é menor: a exclusão apaga o schema antes da linha do registro, e o `criarSeFaltar` do resolvedor recria o schema de quem acabou de ser apagado.

## Achados

### A3-01: `fechar()` solta o cliente de uma transação alheia, e a soltura atrasada libera o cliente do próximo assinante com a transação dele aberta: um assinante passa a ler e escrever no schema de outro
- **Skill de origem:** multi-tenant-safety-checker
- **Onde:** `src/core/banco.mjs:380-390` (`fechar` faz `rollback` e `release` do `#cliente` sem saber de quem é), `src/core/banco.mjs:272-275` e `:161` (a transação solta pelo `cliente.release()` lido **na hora da chamada**), `src/http/tenants.mjs:231-241` (`fecharTenant` chama `fechar` no handle compartilhado do cache), disparado por `src/http/api.mjs:780` (exclusão a pedido do titular) e `src/http/api.mjs:1280` (exclusão pelo painel); o comportamento do pool em `node_modules/pg-pool/index.js:342` (`client.release = this._releaseOnce(...)` a cada empréstimo) e `:370-378`
- **Severidade:** Alta
- **Cenário de falha:** modo multi-assinante, uma instância da função servindo vários assinantes (Fluid Compute, contexto módulo-global, pool de 3). (1) Uma requisição do assinante A está dentro de `transacao()` no cliente `c1` do pool. (2) Chega a exclusão do próprio A (o titular com outra aba aberta, ou disparando as duas chamadas; ou o painel, se A tem requisição em voo na instância do operador): `fecharTenant(A)` chama `fechar(bancoA)`, que manda `rollback` em `c1` e o devolve ao pool, com a transação de A ainda viva no código. (3) O assinante B, que esperava conexão, recebe `c1`: `begin`, `set_config('search_path', 'tenant_B, ...')`. (4) A transação de A termina e manda `commit` no `c1` que ainda acha ser dela: **comita pela metade o trabalho de B**. Em seguida o `finally` de A chama `cliente.release()`, que agora é a função de soltura **do empréstimo de B**: o pool marca `c1` como livre com B no meio do trabalho. (5) O assinante C recebe `c1` e define `search_path` para `tenant_C`. (6) As consultas seguintes de B, sem qualificação, correm na transação de C e **resolvem no schema de C**: B lê as contas e os lançamentos de C, e uma escrita de B cai nas tabelas de C, respondida com sucesso. O `Release called on client which has already been released` só aparece no fim, para C, depois do dano. Um cliente pagante mal-intencionado controla os passos (1) e (2) (dispara transações longas e pede a exclusão da própria conta); (3) a (5) dependem de carga na instância, e as vítimas são dois terceiros.
- **Prova:** simulação sem rede, `pg-pool` 3.14.0 real com `max: 1` para forçar o reuso, três handles `abrir('tenant_aaa'|'tenant_bbb'|'tenant_ccc', { pool })`, uma transação de A em voo, `fechar(A)` no meio (script em `scratchpad/a3-fechar-cruza.mjs`, fora do repositório). Rastro do protocolo em `c1`:
  ```
  [c1] <- begin
  [c1] <- select set_config('search_path', $1, true)  tenant_aaa, util, extensions
  fecharTenant(A) -> fechar(banco de A) com a transação de A em voo
  [c1] <- rollback                                       <- fechar()
  [c1] <- begin
  [c1] <- select set_config(...)  tenant_bbb, util, extensions
  B: 1ª leitura  -> {"schema":"tenant_bbb","cliente":"c1"}
  A: terminando; o commit vai para o cliente que A AINDA acha que é dele
  [c1] <- commit                                         <- o commit de A, na transação de B
  [c1] <- begin
  [c1] <- select set_config(...)  tenant_ccc, util, extensions
  C: leitura     -> {"schema":"tenant_ccc","cliente":"c1"}
  B: 2ª leitura  -> {"schema":"tenant_ccc","cliente":"c1"}   <== B deveria ver tenant_bbb
  C: lançou Release called on client which has already been released to the pool.
  ```
  O mecanismo no código:
  ```js
  // src/core/banco.mjs:380-389  fechar(banco)
  const i = banco?.[INTERNO];
  if (!i?.cliente) return;
  await i.cliente.query('rollback');
  i.cliente.release();          // solta um cliente que é da transação de outra requisição
  i.soltar();
  // src/core/banco.mjs:272-274  o finally da transação original, mais tarde
  i.soltar();
  cliente.release();            // `release` é lido agora: é o do empréstimo seguinte (pg-pool:342)
  ```
  Não está registrado: `Release called` e `fecharTenant` não aparecem em `docs/ANDAMENTO-FASE-*.md` nem no `qa-relatorio-estresse-postgres.md`, e este último afirma o contrário no §4 ("ele não atravessa a fronteira de schema"), com base no E3, que não exercita `fechar`.
- **Correção proposta:** duas linhas independentes. (a) Em `transacao()` e `#comCliente`, guardar a soltura do próprio empréstimo logo depois do `connect` (`const soltar = cliente.release;`) e chamar `soltar()` no `finally`: uma segunda soltura passa a **lançar** em vez de liberar o empréstimo de outro assinante. (b) `fechar()` não pode tocar cliente de transação em voo: no handle compartilhado do cache, o despejo basta (o handle não segura conexão fora de transação); a correção do qa-postgres A (contexto por transação, sem `#cliente` no handle) elimina o `#cliente` e fecha este caminho por construção. Portão: a simulação acima vira teste de unidade sem banco (`pg-pool` real, `Client` falso), com a asserção "B nunca vê `tenant_ccc`".
- **Conflita com ADR?** não. O ADR-0060 §4 exige "uma transação = uma conexão" e "o cliente é devolvido num `finally`"; o defeito é outro código devolver o cliente antes. ⚠️ Mesma causa-raiz do qa-postgres A (estado de transação no handle compartilhado), com gatilho próprio (`fechar`) e efeito novo (cruza schema). Exposição hoje: nenhuma no deploy de um assinante (`DELETE /api/assinante` responde 404 sem resolvedor, `src/http/api.mjs:734`, e há um só tenant); vale no modo multi-assinante, que é o alvo do produto.
- **Status:** aberto

### A3-02: a exclusão apaga o schema antes da linha do registro, e o `criarSeFaltar` do resolvedor recria o schema de um assinante que acabou de ser apagado
- **Skill de origem:** multi-tenant-safety-checker
- **Onde:** `src/core/exclusao.mjs:133-134` (`dropSchema` e depois `delete from assinantes`), contra `src/http/tenants.mjs:184-206` (registro consultado, depois `preparar`), `api/proxy.mjs:162` e `servidor-hospedado.mjs:173` (`criarSeFaltar: true`), `src/app.mjs:157-165` (cria o schema se ele falta)
- **Severidade:** Baixa
- **Cenário de falha:** o painel ou o titular exclui o assinante T. `dropSchema(T)` comita; antes de o `delete from assinantes` comitar, a função é interrompida (tempo-limite ou reciclagem da Vercel, erro transitório do Postgres; na linha de comando, `Ctrl-C` ou OOM, caso que `src/manutencao.mjs:535` já reconhece para a trilha, não para o schema). A linha de T continua no registro. A próxima requisição qualquer ao subdomínio de T, inclusive anônima (`GET /api/auth/estado`), passa pelo resolvedor numa instância sem T em cache: `porTenant` acha a linha, `prepararTenant(..., { criarSeFaltar: true })` não acha o schema e **cria e migra um schema novo**, vazio e com as 62 categorias. O titular que pediu para ser apagado recebeu erro, mas a conta dele reaparece vazia na tela de criar conta, com a linha de estado (`ativa`, no caso da exclusão a pedido) intacta. A mesma recriação acontece se uma requisição concorrente cair na janela entre as duas instruções, e aí o `delete` que vem depois deixa o schema recriado **órfão** (dado que nenhuma listagem por assinante alcança, o resíduo que o ADR-0065 §3 manda procurar). Reexecutar a exclusão resolve (`drop schema if exists`), mas nada avisa que é preciso.
- **Prova:** por leitura, linhas conferidas:
  ```js
  // src/core/exclusao.mjs:133-134
  const schema = await dropSchema(a.tenant);
  await reg.executar('delete from assinantes where tenant = $1', [a.tenant]);
  // src/http/tenants.mjs:184, 205
  const assinante = await assinantes.porTenant(registro, tenant);
  preparado = preparar({ tenant, silencioso: true });
  // src/app.mjs:157-165
  if (!(await nomeDeSchemaExiste(schema, { pool }))) {
    if (!criarSeFaltar) { throw new ErroDeIntegridade([...]); }
    ...
    await criarSchema(schema.slice('tenant_'.length), { pool });
  ```
  O ADR-0065 §2 nomeia `criarSeFaltar` para "o schema de quem pagou e nunca apareceu"; o resolvedor não distingue esse caso do de quem foi apagado.
- **Correção proposta:** o mínimo é a exclusão marcar a linha antes de apagar o schema (por exemplo `update assinantes set estado = 'cancelada', retencao_ate = <agora> ... returning`, ou uma coluna `excluindo_em`) e o resolvedor recusar `criarSeFaltar` para linha marcada; a ordem "dados antes do dono" do cabeçalho de `excluirAssinante` fica de pé. Alternativa mais barata: o resolvedor só criar schema para `estado in ('pendente','ativa')` sem `retencao_ate`.
- **Conflita com ADR?** não. Preserva a ordem do ADR-0048 e a exceção nomeada do ADR-0065 §2, e só estreita a exceção.
- **Status:** aberto

## Já conhecido (não conta como achado novo)
- **qa-postgres A, e a resposta à pergunta do A.1 (C-04): ele atravessa a fronteira de schema, sim, por dois caminhos.** O cache é por tenant (`src/http/tenants.mjs:152`, chave = slug validado), então dois assinantes nunca compartilham o mesmo `Banco`; o cruzamento vem de uma referência velha a um cliente do pool **global** (`src/core/conexao.mjs:64-75`):
  1. o gatilho `fechar()`, que é o A3-01 acima (leitura e escrita no schema errado);
  2. **sem `fechar`, só com o achado A:** o ramo aninhado de `transacao()` guarda o cliente numa variável local (`src/core/banco.mjs:279`) e, depois do `fn`, manda `release sp_N` ou `rollback to sp_N` nele (`:288-289`, `:296`). Se a transação de fora (outra requisição do mesmo assinante A) já comitou e devolveu o cliente, e o assinante B o pegou, o comando de savepoint de A entra **na transação de B**. Simulação sem rede, mesmo arranjo do A3-01 (script `scratchpad/a3-savepoint-cruza.mjs`):
     ```
     [c1] <- savepoint sp_1                      (A2 "aninhada" na transação de A1)
     [c1] <- commit                              (A1 termina e devolve c1)
     [c1] <- begin / set_config tenant_bbb       (B pega c1)
     B: lê tenant_bbb
     [c1] <- release sp_1                        <- o savepoint de A, na transação de B
     [c1] <- commit                              (o commit de B)
     ```
     No Postgres real, `release sp_1` numa transação sem esse savepoint dá erro e aborta a transação de B, e um `COMMIT` numa transação abortada responde `ROLLBACK` sem erro: **B pode responder sucesso com as escritas perdidas**, que é a "perda silenciosa" que o §6 do qa-postgres deixou como não medida, só que no assinante vizinho. Se B tiver o próprio `sp_1`, o `rollback to sp_1` de A desfaz parte do trabalho de B. Nada de dado de A aparece em B por este caminho (as leituras de A reconsultam `#cliente`, que já é `null`, e tomam conexão nova com o schema certo).
  Consequência para a triagem: a frase "o defeito A é de disponibilidade e de atomicidade; ele não atravessa a fronteira de schema" (`docs/qa-relatorio-estresse-postgres.md` §4) deixa de valer; a correção de A (contexto por transação) fecha os dois caminhos. Não medido em Postgres real (banco pausado).
- **qa-postgres A, alcance a mais:** o handle do **registro** (`ctx.registro`) é UM `Banco` compartilhado por **todos** os assinantes da instância. O resolvedor faz `porTenant(registro, ...)` em toda requisição (`src/http/tenants.mjs:184`), e o webhook do Stripe abre `transacao()` nesse mesmo handle (`src/cobranca.mjs:118`, com `definirEstado` aninhado em `src/core/assinantes.mjs:328`). Durante um webhook, a resolução de qualquer assinante entra na transação dele; se ela abortar (o `23505` da entrega duplicada é caminho previsto, `src/cobranca.mjs:120-128`), a requisição de qualquer assinante da instância recebe `current transaction is aborted` e 500. É o mesmo defeito A, agora entre assinantes pelo registro; a mesma correção resolve.
- **ADR-0065 (B-4):** schema inexistente resolvendo em `util`. Corrigido, e as duas cintas cobrem toda abertura (ver "Verificado e correto"). O que sobra é o handle em cache sobreviver ao `drop` feito por outra instância ou pela linha de comando; como `util` não tem tabela (portão `tests/banco.test.mjs:314`), o efeito é erro, não vazamento.
- **ADR-0065 §2 e ADR-0067 §6:** a corrida de criação do schema no primeiro acesso é aceita e declarada.
- **ADR-0043 §4:** cache sem teto; quem tem o token vê tudo do assinante.
- **Não-objetivos** (`docs/admin.md` §8): todo admin pode tudo; o painel atravessar tenants é o desenho, não achado.

## Verificado e correto
- Forma do slug idêntica nos quatro lugares, teto 56: `src/core/tenant.mjs:87`, `src/core/banco.mjs:68`, `src/migrations-pg/bootstrap/001-extensoes-e-util.sql:95-98`, `src/migrations-pg/registro/001-inicial.sql:97-101`; executado: 56 caracteres passam, 57 recusam em `schemaDoTenant` e `subdominioDe`.
- Slug com hífen (C-03): `schemaDoTenant('a-b')` → `tenant_a-b`, criado por `%I` (`bootstrap:169`) e posto no `search_path` como parâmetro, sem concatenação (`src/core/banco.mjs:148`, `:255`); o `search_path` aceita o hífen sem aspas pela regra de nome não citado do Postgres (lido, não medido). Os slugs reais são `t` + 32 hex (`src/core/tenant.mjs:93-95`, único criador em `src/core/assinantes.mjs:293` com `tenant = null` nos dois chamadores).
- Nenhum `search_path` por `SET` de sessão nem por string: só `set_config(..., $1, true)` dentro de `begin` (`src/core/banco.mjs:147-148`, `:254-255`); DDL de nome variável só por função do banco com `%I` (`src/core/esquemas.mjs:106`, `:195`).
- Token vinculado ao tenant nos dois sentidos, emitido com o tenant resolvido e verificado contra ele: `src/dominio/auth.mjs:146`, `:189-190`, `src/http/api.mjs:1476-1477`, `src/http/rotas.mjs:876`; o refresh é buscado no `sessoes` do schema resolvido, e o cookie é host-only (A.1).
- Handlers recebem o contexto resolvido (`ctx: ativo, db: ativo.db`, `src/http/rotas.mjs:962-963`); o domínio raiz sem subdomínio responde 400 e não o banco base (`:676-683`); `quantosUsuarios` não é lido do banco base no multi-assinante (`:598-601`).
- Cache de handles por tenant, com o registro consultado a cada requisição antes do cache, e a promessa (não o resultado) em cache com despejo em falha: `src/http/tenants.mjs:152`, `:184-207`.
- Subdomínio de um rótulo só, caixa dobrada e forma conferida: `src/http/tenants.mjs:94-105` (executado: `Tabc123.` → `tabc123`, `a.b.` → `null`, `-abc.` → `null`).
- Chamadores das duas cintas do ADR-0065: `prepararBanco` sem `criarSeFaltar` em `src/ferramentas/backup-agora.mjs:74` (com `schemaExiste` antes, `:59`), `src/ferramentas/limpar.mjs:204`, `src/manutencao.mjs:187` (lista do catálogo), `src/provisionar.mjs:87` (depois de `criarSchema`), registro em `api/proxy.mjs:93`; `criarSeFaltar: true` só nas duas exceções nomeadas, resolvedor (`api/proxy.mjs:162`, `servidor-hospedado.mjs:173`) e assinante único (`api/proxy.mjs:207-210`, `servidor-hospedado.mjs:189-191`); `abrir()` direto só com schema fixo (`src/core/assinantes.mjs:168`, `src/ferramentas/preparar-banco.mjs:180`) ou depois de `schemaExiste` (`src/http/api.mjs:1367-1373`, `src/manutencao.mjs:335-342`).
- Restauração recusa backup de outro schema: `src/manutencao.mjs:323`.
- `dropSchema` recusa os schemas da plataforma e todo nome fora de `schema_do_tenant`: `src/core/esquemas.mjs:186-199`, `bootstrap:192-201`.
- Painel: rotas leem e escrevem só o registro; a ficha abre o tenant só para contagens, depois de conferir existência, sem ecoar erro: `src/http/api.mjs:1340-1400`; exclusão com frase, tenant ecoado e retenção: `:1242-1282`; `src/dominio/admin.mjs` não toca schema de assinante.
- Mensagens de erro não ecoam o slug: `src/core/tenant.mjs:43-45`, `src/core/banco.mjs:87-89`, `src/core/esquemas.mjs:56-58`, `bootstrap:120-127`.
- `util` sem tabela e `prepararBanco` recusando schema inexistente, com portão: `tests/banco.test.mjs:314`, `:324`.
- `schemaDoTenant` e `exigirSlug` fazem `trim()`, ao contrário de `validarTenant`: inconsistência sem cenário de falha (o resolvedor só passa slug já validado; o painel e as ferramentas buscam a linha do registro pelo valor cru, sem `trim`, e param em 404). Fica aqui, não como achado.

## Não verificado
- **Os dois cruzamentos contra Postgres real** (A3-01 e o caminho do savepoint): provados com o `pg-pool` real e um `Client` falso; o comportamento de `COMMIT` em transação abortada e de `release` de savepoint inexistente vem da semântica documentada do Postgres, não de medição. Banco pausado.
- **Comportamento do pooler do Supabase (modo transação)** diante do `begin` dentro de transação aberta: o raciocínio vale no nível do cliente `pg`, que é onde as fronteiras de transação são decididas; o pooler não foi observado.
- **Frequência real de concorrência entre assinantes numa instância da Vercel:** o A3-01 exige três assinantes na mesma instância; o E-9 da Fase S mediu mais de uma instância viva, não a concorrência dentro de uma.
- **O que a tela faz ao redor do `DELETE /api/assinante`** (se dispara chamadas em paralelo à exclusão): `src/web/` não foi lido neste passo; não muda a existência do defeito, só a chance de o titular disparar o passo (1) sem querer.
- **Parsing de `search_path` com hífen medido:** lido, não executado no Postgres; os slugs reais não têm hífen.
