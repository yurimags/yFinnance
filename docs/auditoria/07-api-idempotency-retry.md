# A.7: api-idempotency-retry

**Data:** 30/09/2026 · **Skill:** `api-idempotency-retry` · **Alvo:** `POST /api/stripe/webhook` (`src/cobranca.mjs`), `POST /api/telegram/webhook` (`src/dominio/assistente.mjs`, `src/migrations-pg/tenant/004-telegram-updates.sql`), a importação (`src/importadores/dedupe.mjs`, `src/dominio/importacao.mjs`), as rotas `POST`/`PUT` de `src/http/api.mjs` que criam dinheiro ou registro (`transacoes`, `parcelamentos`, `parcelar`, `faturas/:id/pagamento`, `reconciliacoes/:id/resolver`, `assinaturas/provisionar`, `orcamentos/copiar`, `contas`, `admin/admins`, `auth/registrar`, `auth/refresh`), e o cliente (`src/web/app.js`, `src/web/componentes.js`, `src/web/telas.js`)
**Método:** o fluxo da skill: (1) enumerar toda operação que muda estado e classificá-la como segura ou não para retry; (2) para cada uma, achar a chave de idempotência (quem a cunha, escopo, o que acontece com a mesma chave e outro corpo); (3) conferir se a reivindicação da chave é atômica e está **na mesma transação** do efeito, ou antes, ou depois; (4) os três estados (ausente, em voo, completo) e o que a função faz se morrer entre a chave e o efeito; (6) o laço de retry do cliente. Adaptações: não há SDK nem integrador de terceiros; o "cliente" é o próprio front vanilla e os dois servidores de terceiro (Stripe e Telegram) que reentregam por conta própria. Os passos 3 (TTL) e 7 (documentação para integradores) da skill não se aplicam: as chaves existentes são PK permanentes e a API não é pública. Chave `Idempotency-Key` ausente em abstrato **não** virou achado (regra do briefing, C-21): só entrou onde há um caminho concreto de duplicação. Nenhum banco, rede ou `npm test`; a única execução é `hashDedupe`, função pura.

Critério de sucesso deste passo: cada caminho de escrita tem um veredito (duplica ou não, e por quê) ancorado em `arquivo:linha`.

## Resumo
| severidade | quantos |
|---|---|
| Crítica | 0 |
| Alta | 2 |
| Média | 2 |
| Baixa | 1 |

As duas chaves de idempotência que o app declara estão onde a skill manda: `stripe_eventos.event_id` é reivindicada **dentro** da transação do efeito, e o bloqueio da PK dá de graça o estado "em voo". A `unique (conta_id, hash_dedupe)` protege a importação e o provisionamento de recorrências. O problema está em três outros lugares. (1) O lançamento manual é, por decisão correta, não deduplicável (o `nonce` sorteado), então a única defesa contra duplicata é a trava de clique do cliente, e ela é contornada pela tecla Enter e não sobrevive a uma rede que cai depois do commit. (2) Nenhuma rota do código usa `select ... for update` nem `update ... where <estado> returning`: toda guarda de estado ("já lançada", "já paga", "já resolvida", "já desfeito") é lida **fora** da transação e o efeito é gravado sem condição, e o toque duplo no botão do Telegram chega a ela por dois `update_id` diferentes. (3) A reserva do `update_id` do Telegram é gravada fora e antes do efeito, por decisão do ADR-0063, e isso transforma a morte da função no teto de 60 s em mensagem perdida em silêncio.

## Achados

### A7-01: o lançamento manual não tem chave de idempotência, e a trava de clique do cliente é contornada pela tecla Enter e pela rede que cai depois do commit
- **Skill de origem:** api-idempotency-retry
- **Onde:** `src/web/telas.js:1061-1063` e `:1123-1125` (Enter chama `salvar()` direto), `src/web/componentes.js:249-262` (a trava só existe dentro de `botao`), `src/dominio/transacoes.mjs:476` e `src/dominio/parcelamentos.mjs:246` (`nonce` sorteado por chamada), rotas `src/http/api.mjs:304`, `:313`, `:475`
- **Severidade:** Alta
- **Cenário de falha:** três caminhos, todos com o cliente de hoje:
  1. **Enter duas vezes.** No modal "Novo lançamento" o titular digita o valor e aperta Enter; o `keydown` chama `salvar()` sem passar por `botao`, o botão "Registrar" continua habilitado e o modal fica aberto até a resposta (`fecharModal` só depois do `await`). Um segundo Enter, ou Enter seguido de clique em "Registrar", dispara um segundo `POST /api/transacoes` com o mesmo corpo. O servidor sorteia um `nonce` novo para cada um, os dois `hash_dedupe` diferem e a `unique (conta_id, hash_dedupe)` não morde: **dois lançamentos**. Com "Parcelado em N" marcado, o mesmo caminho vai para `POST /api/parcelamentos` e grava **2N parcelas**, cada uma com `nonce` próprio.
  2. **Rede cai depois do commit.** O titular clica "Registrar"; o servidor grava e responde; a resposta se perde (celular trocando de antena, Wi-Fi). `fetch` rejeita, `botao` mostra o erro e **reabilita o botão** (`finally`, `componentes.js:260`), e o modal continua aberto com os mesmos dados. O gesto natural é clicar de novo: segundo lançamento. É a linha "processado, resposta perdida" da tabela da skill, e aqui ela re-executa em vez de devolver o resultado guardado.
  3. **Enter duas vezes em "Parcelar lançamento"** (`telas.js:1123`) dispara dois `POST /api/transacoes/:id/parcelar` quase simultâneos. Se o segundo lê o lançamento original antes do commit do primeiro, os dois gravam N parcelas e o `delete` do segundo apaga zero linhas sem erro (A7-03): 2N parcelas no lugar de uma compra. O desfecho exato depende do entrelaçamento e não foi medido.
- **Prova:**
  ```js
  // src/web/telas.js:1061-1063 (idem :1123-1125)
  m.corpo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); salvar().catch(...); }
  });
  // src/web/componentes.js:252-260  if (b.disabled) return; ... b.disabled = true; ... finally { b.disabled = false; }
  // src/dominio/transacoes.mjs:476
  const nonce = entrada.hash_dedupe ? null : t.origem === 'manual' ? crypto.randomUUID() : null;
  ```
  Contraexemplo executado sobre a função pura:
  ```
  $ node -e "import('./src/importadores/dedupe.mjs').then(({hashDedupe})=>{ ... })"
  dois POST iguais, nonce sorteado por chamada (hoje): hashes DIFERENTES (unique nao morde)
  dois POST iguais, nonce = chave do cliente (proposta): MESMO hash (unique morde)
  ```
  O servidor já aceita `hash_dedupe` vindo do corpo e já traduz `23505` em 409 (`transacoes.mjs:476`, `:513-516`); o cliente só não manda nada (`telas.js:991-1003`).
- **Correção proposta:** duas metades independentes. No cliente, o Enter aciona o próprio botão (`botaoRegistrar.click()`), herdando a trava de voo único. No servidor, sem migration: o formulário sorteia uma chave ao **abrir** (`crypto.randomUUID()`, reusada em toda nova tentativa daquele modal) e manda `chave_idempotencia`; `criar` a usa como `nonce` (e `${chave}:${i}` em cada parcela). A `unique (conta_id, hash_dedupe)` passa a ser a reivindicação atômica, no mesmo `insert` do efeito. No `23505` com chave, devolver o lançamento existente com 200 (replay) em vez de 409, e 409 distinto quando a mesma chave chega com outro valor ou data.
- **Conflita com ADR?** não. O `nonce` do lançamento manual (dois cafés de R$ 8,00 são dois eventos, `dedupe.mjs:44-50`) continua valendo: a chave é por abertura de formulário, não por conteúdo. A regra de não repetir mutação sozinho (`app.js:128-133`) também fica de pé.
- **Status:** aberto

### A7-02: confirmar uma pendência do assistente lê "já lançada" fora da transação, e o toque duplo em "Lançar" grava dois lançamentos
- **Skill de origem:** api-idempotency-retry
- **Onde:** `src/dominio/entrada.mjs:194-196` (leitura e guarda fora da transação) e `:213-252` (efeito sem condição); chamado por `src/dominio/assistente.mjs:300-302` (`ok:`), `:281-285` (`set:`) e pela rota `src/http/api.mjs:1665`
- **Severidade:** Alta
- **Cenário de falha:** o assistente responde a uma foto com os botões "Lançar / Categoria / Descartar". O titular toca "Lançar"; o webhook responde o toque primeiro (`confirmarToque`, `assistente.mjs:392`), o que devolve o botão ao estado normal enquanto o lançamento ainda está sendo gravado (cerca de uma dúzia de idas ao banco em `sa-east-1`). Ele toca de novo. São **dois `callback_query` com `update_id` diferentes**, então a reserva de `telegram_updates` não ajuda: cada um é "novo". As duas entregas chegam a `entrada.confirmar`, as duas leem `situacao = 'pendente'` antes do commit da outra, e as duas abrem transação, chamam `transacoes.criar` (com `nonce` sorteado, então sem colisão de hash) e gravam: **duas despesas iguais**, e a pendência aponta só para a segunda. A primeira não aparece em nenhuma trilha do assistente. O mesmo vale para dois toques numa categoria (`set:`), e para o toque no chat simultâneo a `POST /api/entrada/confirmar/:id`.
- **Prova:**
  ```js
  // src/dominio/entrada.mjs:194-196, FORA da transação
  const m = await porId(db, Number(entradaId));
  if (m.situacao === 'lancada') throw new ErroDeDominio('esta mensagem já virou lançamento', { status: 409 });
  // :213  return transacao(db, async (b) => { const criada = await transacoes.criar(b, {...});
  // :244-249  update entrada_mensagens set situacao = 'lancada', ... where entrada_id = $10   // sem "and situacao <> 'lancada'"
  ```
  `transacao()` abre `begin` puro (`src/core/banco.mjs:147`, `:254`), isto é, READ COMMITTED, e não há `for update` em nenhum arquivo de `src/` (`grep -rni "for update" src/` vazio). O `setWebhook` registrado não passa `max_connections` (`docs/ANDAMENTO-FASE-T.md:241`), e o padrão documentado do Telegram é até 40 entregas simultâneas.
- **Correção proposta:** mover a guarda para dentro da transação e torná-la a reivindicação: primeiro comando `update entrada_mensagens set situacao = 'lancada' where entrada_id = $1 and situacao <> 'lancada' returning entrada_id`; zero linhas vira o mesmo 409 "já virou lançamento" (que `processarToque` já traduz em "Já estava lançado"). O resto do `update` completa a linha no fim da mesma transação. Um teste com duas chamadas `confirmar` em `Promise.all` sobre `Banco`s distintos.
- **Conflita com ADR?** não. O ADR-0063 §3 item 2 cobre a reentrega do **mesmo** update; dois toques são dois updates, e o ADR não trata disso.
- **Status:** aberto

### A7-03: as guardas de estado das operações de dinheiro são lidas fora da transação, e o efeito é gravado sem condição (pagamento de fatura, ajuste de reconciliação, parcelar, desfazer lote)
- **Skill de origem:** api-idempotency-retry
- **Onde:** `src/dominio/faturas.mjs:388-395` e `:422-461`; `src/dominio/reconciliacao.mjs:263` e `:268-316`; `src/dominio/parcelamentos.mjs:288-291` e `:320` com `src/dominio/transacoes.mjs:560-569`; `src/dominio/importacao.mjs:535-537` e `:565-568`
- **Severidade:** Média
- **Cenário de falha:** duas requisições concorrentes para o mesmo recurso (duas abas ou dois aparelhos do titular; o Enter duplo do A7-01 no caso de `parcelar`). O retry **sequencial** é seguro em todas: a segunda lê o estado já gravado e recebe 409 ou 404. O concorrente não:
  - `POST /api/faturas/:id/pagamento`: as duas leem `pagamento_transacao_id` nulo, cada uma grava um par saída/entrada (hash com `nonce` sorteado, `faturas.mjs:432`) e a segunda sobrescreve o ponteiro da fatura. A conta corrente fica **debitada duas vezes**, e o par órfão não é removido por `DELETE /api/faturas/:id/pagamento`, que só apaga o par apontado (`faturas.mjs:494-506`).
  - `POST /api/reconciliacoes/:id/resolver` com `modo: 'ajustar'`: as duas leem `resolvida = 0` e cada uma insere um lançamento de ajuste de `delta_centavos` (`reconciliacao.mjs:288-305`): o saldo que a reconciliação acabou de fechar abre de novo pelo mesmo valor.
  - `parcelar`: `excluir` confere a existência com um `select` e o `delete` não confere linhas afetadas (`transacoes.mjs:561-569`); se a segunda lê o original antes do commit da primeira, as duas gravam N parcelas.
  - `DELETE /api/importar/lotes/:id`: a segunda apaga zero linhas (dado certo), mas a auditoria registra dois "desfazer" com N removidas cada.
- **Prova:** o padrão é o mesmo nas quatro, com as linhas conferidas:
  ```js
  // src/dominio/faturas.mjs:388-390, FORA da transação
  const fatura = normalizar(await db.um('select * from v_faturas where fatura_id = $1', ...));
  if (fatura.pagamento_transacao_id) { throw ... 409 }
  // :457-460, DENTRO, sem condição
  update faturas set pagamento_transacao_id = $1, ... where fatura_id = $5
  // src/dominio/reconciliacao.mjs:263   if (rec.resolvida === 1) throw ... 409     (fora)
  // src/dominio/reconciliacao.mjs:313   update reconciliacoes set resolvida = 1 ... where reconciliacao_id = $3   (sem "and resolvida = 0")
  ```
  Isolamento READ COMMITTED (`src/core/banco.mjs:147`) e nenhum `for update` no código. ⚠️ Com o qa-postgres A, duas requisições na mesma instância compartilham o `Banco` e o desfecho muda (500, ou o trabalho de B dentro da transação de A); em instâncias diferentes, a corrida acima é a pura. Os dois casos não foram medidos (banco pausado).
- **Correção proposta:** a mesma forma nas quatro, sem migration: o primeiro comando dentro da transação reivindica o estado. `update faturas set atualizado_em = $2 where fatura_id = $1 and pagamento_transacao_id is null returning fatura_id` (ou `select ... for update` seguido da releitura da guarda); `update reconciliacoes set resolvida = 1 where reconciliacao_id = $1 and resolvida = 0 returning ...`; `update lotes_importacao set desfeito_em = $1 where lote_id = $2 and desfeito_em is null returning ...`; em `excluir`, zero linhas no `delete` vira 404. Zero linhas é 409 em todas, igual ao retry sequencial de hoje.
- **Conflita com ADR?** não.
- **Status:** aberto

### A7-04: a reserva do `update_id` do Telegram é gravada fora e antes do efeito, e a função que morre no teto de 60 s perde a mensagem em silêncio
- **Skill de origem:** api-idempotency-retry
- **Onde:** `src/dominio/assistente.mjs:362-371` (reserva em autocommit, com o mesmo `desfecho` do sucesso), `:451-454` (reentrega ignorada), `:438-440` (o contrato que o código não cumpre); os prazos em `api/proxy.mjs:74`, `src/integracoes/telegram.mjs:37`, `:54-60`, `:170-174`, `src/integracoes/ia.mjs:24`
- **Severidade:** Média
- **Cenário de falha:** o titular manda a foto de um comprovante. A entrega reserva o `update_id` com `desfecho = 'recebida'` em um comando que já comita, e então baixa o arquivo (`getFile` sem prazo nenhum, `signal: null`; download com prazo de 70 s) e chama o Claude (30 s). A função tem `maxDuration: 60`. Um download lento, ou download mais leitura acima de 60 s, faz a Vercel matar a invocação **depois** da reserva e **antes** de `entrada.receber`. O Telegram não recebe 2xx e reentrega; `reservarUpdate` encontra a linha e responde "repetido, ignorado" com 200. Desfecho: **nenhuma pendência, nenhuma resposta no chat, e a trilha diz `recebida`**, a mesma palavra de uma entrega bem-sucedida (distinguível só por `entrada_id` nulo). O mesmo acontece em qualquer falha de banco depois da reserva: o próprio `anotarDesfecho` do `catch` lança, a rota devolve 500, e a reentrega que o comentário das linhas 438-440 promete ("banco fora do ar merece a reentrega") é descartada como repetida.
- **Prova:**
  ```js
  // src/dominio/assistente.mjs:363-367   insert into telegram_updates (update_id, desfecho, recebido_em)
  //                                      values ($1, 'recebida', $2) on conflict (update_id) do nothing returning update_id
  // :426   return { desfecho: 'recebida', entradaId };      // o sucesso usa o MESMO valor
  // :451-453  if (!(await reservarUpdate(db, updateId))) { ... return { tratado: false, motivo: 'repetido' } }
  // api/proxy.mjs:74                  export const config = { runtime: 'nodejs', maxDuration: 60 };
  // src/integracoes/telegram.mjs:37   const TEMPO_LIMITE_MS = 70_000;
  // src/integracoes/telegram.mjs:60   signal: sinal,        // null em getFile (chamado em :170 sem sinal)
  // src/integracoes/ia.mjs:24         const TEMPO_LIMITE_MS = 30_000;
  ```
  A proteção contra duplicata que o ADR atribui à reserva já existe, para mensagens, na **mesma** gravação do efeito: `entrada.receber` devolve a pendência existente por `(canal, origem_msg_id)` (`src/dominio/entrada.mjs:108-111`), com `unique` por trás (`src/migrations-pg/tenant/001-inicial.sql:512`). Reprocessar a reentrega de uma mensagem não criaria pendência nova; custaria uma segunda leitura do Claude.
- **Correção proposta:** tornar o estado "em voo" explícito e recuperável, preservando o que o ADR quis evitar (o laço infinito de uma mensagem venenosa): reservar com `desfecho = 'em_processamento'` e um contador de tentativas; na reentrega de um update ainda `em_processamento`, com `recebido_em` mais velho que o `maxDuration` e `entrada_id` nulo, reprocessar **uma** vez; na segunda, anotar `erro` e responder no chat. Exige migration no `check` de `desfecho`. Em paralelo (território do A.9): pôr prazo no `getFile` e um orçamento total abaixo de 60 s para download mais leitura.
- **Conflita com ADR?** sim, ADR-0063 §3 item 2, porque ele fixa a gravação ANTES do trabalho para que "a reentrega de uma mensagem que derrubou a função" não seja processada "de novo, e de novo, para sempre". A proposta mantém o teto de reprocessamento, mas troca "no máximo uma vez" por "no máximo duas", e isso é decisão do dono.
- **Status:** aberto

### A7-05: criar operador pelo painel não tem replay, e a resposta perdida deixa um operador ativo cuja senha ninguém conhece
- **Skill de origem:** api-idempotency-retry
- **Onde:** `src/http/api.mjs:1035-1058`; `src/dominio/admin.mjs:255`
- **Severidade:** Baixa
- **Cenário de falha:** um operador cria outro pelo painel. A transação comita (operador e trilha) e a resposta, que é o **único** lugar onde a senha sorteada aparece (`senha_inicial`), se perde. O painel mostra erro; o retry com o mesmo e-mail recebe 409 "já existe administrador com este e-mail". Fica um operador ativo, com sessão possível, cuja senha não está com ninguém, e o painel não tem rota para sortear nova senha nem para desativá-lo (as rotas de `/api/admin/admins` são só `GET` e `POST`). Consertar exige SQL no registro. Sem risco de acesso (144 bits sorteados), mas o e-mail fica preso a uma conta morta.
- **Prova:** `api.mjs:1037` sorteia a senha **antes** da transação e `:1057` a devolve só na resposta; `admin.mjs:255` responde 409 na repetição; a lista de rotas de `api.mjs` não tem `PUT`/`POST` em `/api/admin/admins/:id`.
- **Correção proposta:** uma ação "sortear nova senha" restrita a operador com `ultimo_acesso_em` nulo (`src/migrations-pg/registro/001-inicial.sql:189`), com trilha na mesma transação. Ela resolve a resposta perdida sem guardar a senha em lugar nenhum.
- **Conflita com ADR?** não. "Todo admin pode tudo" é não-objetivo declarado; aqui o operador não consegue fazer o que deveria.
- **Status:** aberto

## Já conhecido (não conta como achado novo)
- **qa-postgres A** (`docs/qa-relatorio-estresse-postgres.md`): o `Banco` compartilhado por assinante torna **condicional** toda atomicidade deste relatório. Uma reserva "em autocommit" (A7-04) ou uma leitura "fora da transação" (A7-02, A7-03) pode, na mesma instância, rodar dentro da transação de outra requisição. Os achados acima valem sem ele (instâncias diferentes); com ele, o desfecho muda, mas não fica seguro. O webhook do Stripe também passa pelo `Banco` do registro compartilhado.
- **qa-postgres C:** a cota do plano faz `count()` e depois insere (`src/http/rotas.mjs:780-781`). Mesmo padrão check-then-act do A7-03, já diagnosticado.
- **A1-03** (C-13, lado servidor): confirmado por leitura. `renovar` lê `usado_em` antes da transação (`src/dominio/auth.mjs:457`, `:475`) e o `update sessoes set usado_em = $1 where sessao_id = $2` (`:496`) não tem `and usado_em is null`; duas renovações intercaladas emitem dois refresh válidos da mesma família. A correção do A1-03 (`returning` e zero linhas tratadas como reuso) é exatamente a reivindicação atômica que a skill pede. Não é achado novo.
- **C-21 do A.1:** é o A7-01, agora com cenário concreto (Enter e resposta perdida).
- **C-09 do A.1:** operador sem desativação. O A7-05 é uma consequência nova da mesma lacuna de rotas.

## Verificado e correto
- Stripe: a reserva `insert into stripe_eventos` é o **primeiro** comando da mesma transação do efeito (`src/cobranca.mjs:118`, `:143`); entrega concorrente do mesmo `evt_` bloqueia na PK até o commit da primeira e sai por `23505` (`:207-212`), que é o "bloquear até o resultado" da skill; falha não duplicada sobe como 500 sem nada gravado, e o Stripe reentrega (`:213`).
- Stripe: `23505` é conferido por SQLSTATE **e** nome da constraint (`src/cobranca.mjs:61-67`); o `23505` de `assinantes.email` (`src/migrations-pg/registro/001-inicial.sql:90`) em dois eventos diferentes do mesmo cliente novo não é confundido com reenvio: vira 500, rollback, e a reentrega casa pelo e-mail já gravado.
- Importação `confirmar` duas vezes (sequencial ou concorrente): `unique (conta_id, hash_dedupe)` (`src/migrations-pg/tenant/001-inicial.sql:362`) no mesmo `insert` do efeito, lote inteiro numa transação, `23505` vira 409 e nada fica (`src/dominio/importacao.mjs:444`, `:485-492`). Ressalva sem impacto em dinheiro: o retry depois de resposta perdida diz "Nada foi importado", que é verdade só para aquela tentativa.
- O mesmo lote duas vezes: hash sem `nonce` para importado (`src/importadores/dedupe.mjs:52-61`); FITID como identidade quando existe.
- `desfazer` duas vezes em sequência: 409 (`src/dominio/importacao.mjs:537`); em concorrência, ver A7-03.
- Provisionamento de recorrências repetido: `origem: 'recorrencia'` não recebe `nonce` (`src/dominio/transacoes.mjs:476`), o hash é determinístico e a `unique` barra a corrida (`src/dominio/assinaturas.mjs:235-249`).
- Telegram, reentrega do **mesmo** update: `on conflict (update_id) do nothing returning` é reivindicação atômica, sem `select` antes (`src/dominio/assistente.mjs:362-371`); mensagem repetida também é barrada por `(canal, origem_msg_id)` (`src/dominio/entrada.mjs:108-111`).
- Contas, categorias, tags, perfis, orçamentos (`copiar`), assinaturas: retry colide numa `unique` de negócio e vira 409 (`src/migrations-pg/tenant/001-inicial.sql:176`, `:205`, `:392`, `:414`, `:497`, `:506`).
- `auth/registrar` concorrente (C-02): no multi-assinante o e-mail tem de ser o da assinatura (`src/http/api.mjs:1510-1519`) e `usuarios.email` é `unique` (`src/migrations-pg/tenant/001-inicial.sql:108`), então só um cadastro vence; no modo de um assinante, exige o segredo de provisionamento (`src/http/rotas.mjs:849-854`). A contagem sem trava de `registrar_` (`src/dominio/auth.mjs:299`) não produz dois donos por um adversário.
- O cliente não reenvia nada sozinho: `requisitar` faz um `fetch` e lança (`src/web/app.js:79-120`), e `api` renova antes em vez de repetir depois de 401, por decisão explícita (`src/web/app.js:128-137`).
- A trava de voo único do `botao` (`src/web/componentes.js:249-262`) cobre o clique duplo em pagar fatura, importar marcadas e demais ações de modal (`src/web/telas.js:2374`, `:1774`); o painel admin tem a própria (`src/web/admin.js:240-270`).
- Upload repetido cria outra linha em `arquivos_importados` por decisão declarada (`src/migrations-pg/tenant/003-arquivos-importados.sql:88`); expira em 30 dias (ADR-0063 §2).

## Não verificado
- **Entrega concorrente do Telegram:** o A7-02 assume o padrão documentado (`max_connections` 40, não sobrescrito no `setWebhook`); não medido.
- **Desfecho real das corridas do A7-02 e do A7-03** (duplicata, 409 ou 500 do qa-postgres A): depende de a Vercel pôr as duas requisições na mesma instância (concorrência dentro da instância) ou em duas, e da latência Vercel até `sa-east-1`; o banco está pausado e o briefing proíbe tocá-lo.
- **Se a Vercel reinvoca uma função por conta própria** num `POST`: assumido que não (sem retry automático para função síncrona), não medido. Nenhum achado depende disso.
- **Quanto tempo o Telegram continua reentregando** um update sem 2xx: o ADR-0063 diz "para sempre"; não conferido. Afeta só a calibração da proposta do A7-04.
- **`POST /api/transacoes/lote`, `PUT` de edição e `DELETE`:** idempotentes por natureza (último valor vence, ou 404 na segunda); a edição concorrente com perda de atualização é concorrência, não retry, e fica para o A.4.
- **`hash_dedupe` aceito do corpo em `POST /api/transacoes`** (`src/dominio/transacoes.mjs:476`): usado aqui como mecanismo da correção; se um valor escolhido pelo cliente pode bloquear de propósito uma linha futura de importação é pergunta do A.2/A.4.
