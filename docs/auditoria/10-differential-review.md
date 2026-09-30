# A.10: differential-review

**Data:** 30/09/2026 · **Skill:** `differential-review` · **Alvo:** o histórico `git log 47f629e..HEAD -- src/http src/core src/integracoes src/dominio/auth.mjs src/dominio/admin.mjs src/core/exclusao.mjs api` (21 commits, 3.390 inserções e 1.149 remoções em 19 arquivos), mais o `9d6cba8` (interface do painel, fora dos caminhos mas pedido pelo C-23 do A.1)
**Commit inicial:** `47f629e` (19/08/2026, "a M.0 decidida: o modo local morre"), que registra o ADR-0060 e abre a Fase M. **Motivo:** é o ponto em que o chão muda de SQLite para Postgres e a execução passa a função serverless; tudo depois dele foi escrito sob o modelo atual, e tudo antes dele foi revisado sob o modelo antigo.
**Método:** o fluxo da skill (triagem por risco, análise do diff por commit com a versão de base, `git log -S`/`git log -L` sobre o código removido ou tocado, raio de impacto por contagem de chamadores, cobertura de teste por `grep` em `tests/`, modelagem adversarial nos commits de risco alto, relatório). Adaptações: (1) tamanho MÉDIO (19 arquivos de produção), estratégia FOCUSED: leitura integral dos commits da Fase T (`4e0a60b`, `7b1afe8`, `9d6cba8`) e de `api/proxy.mjs`, e varredura dirigida no resto; (2) a skill pede "ler as duas versões"; como a mudança dominante do intervalo é o porte síncrono (`node:sqlite`) → assíncrono (`pg`), a pergunta central virou **"que garantia a versão de base tinha de graça e a nova perdeu?"**: toda função que no SQLite rodava sem ceder o laço de eventos era atômica por construção, e o porte a partiu em ler → `await` → escrever; (3) a regressão de defeito já corrigido foi buscada pelos IDs B-*, C-*, E-* dos `docs/ANDAMENTO-FASE-*.md` e pelo padrão do B-7 (`{ ...promessa }`); (4) o agente `differential-review:adversarial-modeler` não foi usado: a fase 5 foi feita à mão, e as provas são funções puras em `node -e` com banco falso em memória. Nenhum banco, rede ou `npm test` foi tocado.

## Resumo
| severidade | quantos |
|---|---|
| Crítica | 0 |
| Alta | 0 |
| Média | 3 |
| Baixa | 0 |

Os commits da Fase T resistiram à revisão: a senha sorteada, a trilha sem hash, a rota de estado que não grava `eventoEm` e a interface sem `innerHTML` estão como o commit afirma, e cada um tem teste. O adaptador de `api/proxy.mjs` também. Os três achados vêm do mesmo lugar, o porte de 21/08 (`56f23d5`): uma rota que continuou síncrona sobre uma função que virou assíncrona (A10-01, a mesma classe do B-7, que foi corrigido em duas rotas e esquecido na terceira), e duas funções que eram atômicas no SQLite e viraram "ler, pensar, escrever" sem trava (A10-02 no bloqueio de login, A10-03 na guarda de ordem dos eventos do Stripe). É a família do A1-03 e do C-02 do A.1, e vale como uma varredura só no A.13.

## Commits revisados
| hash | data | assunto | risco | coberto por teste? (arquivo) |
|---|---|---|---|---|
| `52bc980` | 19/08/2026 | fix(http): o 413 esperava o cliente parar de escrever | médio | sim (`tests/erro-do-cliente-http.test.mjs`) |
| `363c6ff` | 19/08/2026 | fix(tenant): o teto do slug passa a ser do Postgres, 63 → 56 | médio | sim (`tests/tenant.test.mjs`) |
| `07130a1` | 19/08/2026 | feat(pg): a quarta saída de rede, o pool módulo-global | alto | sim (`tests/conexao.test.mjs`, `tests/vazamento-erro.test.mjs`); `rejectUnauthorized: false` sem portão (C-14, A.2) |
| `41cc7c4` | 20/08/2026 | feat(fase-o): o modo local morre | alto (remove validação: loopback e `X-Token`) | sim (`tests/allowlist.test.mjs`, `tests/auth-http.test.mjs`, `tests/erro-do-cliente-http.test.mjs`) |
| `1e34432` | 20/08/2026 | feat(pg): a camada de dados sobre Postgres | alto | sim (`tests/banco.test.mjs`); a concorrência no mesmo handle não (qa-postgres A) |
| `69c6ef5` | 20/08/2026 | feat(pg): a fundação da O.3, e os dois buracos da porta do schema | alto | parcial (`tests/banco.test.mjs`) |
| `56f23d5` | 21/08/2026 | wip(pg): a camada HTTP do Vercel, e 65 das 284 chamadas | **alto** (auth, admin, assinantes, adaptador) | parcial (`tests/admin.test.mjs`, `tests/dominio.test.mjs`); **origem de A10-01, A10-02, A10-03**, nenhum com teste |
| `47f9080` | 21/08/2026 | wip(pg): 235 das 284 chamadas convertidas | médio | parcial (`tests/cartao.test.mjs`, `tests/renda.test.mjs`) |
| `1b44ce1` | 21/08/2026 | feat(pg): as 284 chamadas convertidas, o SQLite enterrado | alto | parcial (`tests/await-esquecido.test.mjs`, portão de texto) |
| `1cb5326` | 21/08/2026 | fix(migracoes): o executor dava um diagnóstico errado | baixo | sim (`tests/db.test.mjs`, `tests/assinantes.test.mjs` e outros) |
| `d4ef26a` | 21/08/2026 | feat(o8b): importação e assistente desligados (ADR-0062) | baixo | não (desligamento; religado depois) |
| `c32a03d` | 21/08/2026 | fix(banco): o int8 chegava como string | médio (dinheiro) | não no commit; indireto por `tests/banco.test.mjs` e `tests/backup.test.mjs` |
| `e416a1c` | 21/08/2026 | docs(backup): o comentário sobre bigint | baixo | n/a (comentário) |
| `625fcb5` | 22/08/2026 | fix(frota): um assinante sem schema virava o de todos (B-4) | alto | sim (`tests/banco.test.mjs`, `tests/exclusao.test.mjs`, `tests/manutencao.test.mjs`) |
| `aa4d5f6` | 22/08/2026 | fix(rotas): duas rotas espalhavam uma Promise (B-7) | médio | parcial (`tests/await-esquecido.test.mjs`); a terceira rota escapou (A10-01) |
| `ad0d93d` | 22/08/2026 | feat(r3): a importação volta por bytea, `multipart.mjs` | alto (parser de entrada) | sim (`tests/multipart.test.mjs`, `tests/importacao-upload.test.mjs`) |
| `85c0289` | 25/08/2026 | fix(s1-s2): o preview responde (C-24, E-2) | alto (adaptador) | sim (`tests/adaptador.test.mjs`, `tests/entrypoint-hospedado.test.mjs`) |
| `3834ed5` | 25/08/2026 | feat(s3): o assistente volta por webhook | alto (rota pública nova) | sim (`tests/telegram-webhook.test.mjs`, `tests/allowlist.test.mjs`) |
| `f7a311c` | 25/08/2026 | docs: o cabeçalho de `/api/assistente` | baixo | n/a (comentário) |
| `4e0a60b` | 29/08/2026 | feat(admin): criar operador pelo painel, com senha sorteada | alto (credencial, privilégio) | sim (`tests/admin.test.mjs:813`, `:845`, `:857`) |
| `7b1afe8` | 29/08/2026 | feat(admin): o painel define o estado de um assinante | alto (entitlement) | sim (`tests/admin.test.mjs:875`, `:900`, `:923`) |
| `9d6cba8` | 29/08/2026 | feat(admin): a interface das duas ações novas | baixo (UI, só `textContent`) | não (sem teste de `src/web/admin.js`) |

## Achados

### A10-01: o logout do titular não espera a revogação da sessão: responde 200 antes do `update`, e uma falha do banco vira `unhandledRejection`
- **Skill de origem:** differential-review
- **Onde:** `src/http/api.mjs:1569-1574` (`POST /api/auth/logout`); a função chamada é `src/dominio/auth.mjs:501` (`encerrarSessao`, assíncrona desde `56f23d5`)
- **Severidade:** Média
- **Cenário de falha:** o titular clica em "Sair" (`src/web/app.js:567`). A rota, que continuou síncrona no porte, chama `auth.encerrarSessao(db, token)` sem `await`, guarda a promessa em `r` e devolve `{ ...r, __cookie, __status: 200 }`. `{ ...promessa }` é `{}`: a resposta sai sem `encerradas`, com o cookie apagado, **antes** de o `update sessoes set revogada_em` ter sequer começado. (1) Na função Vercel, o trabalho depois da resposta não tem garantia de terminar (não há `waitUntil`); se a instância for congelada ou reciclada, o refresh continua válido por até 30 dias (`REFRESH_DIAS`), e quem tiver uma cópia do cookie segue renovando sessão depois de o dono "sair". Sair é a revogação que o titular conhece; ele não tem como saber que ela não aconteceu. (2) Se o `update` falhar (conexão caída do pooler, ou o próprio qa-postgres A, cujo sintoma é exatamente `RELEASE SAVEPOINT ...`/`current transaction is aborted` no handle compartilhado), a rejeição não tem dono e vira `unhandledRejection`. No Node 22+, sem handler, o padrão é derrubar o processo: em `servidor-hospedado.mjs` isso derruba o servidor de todos os assinantes, e a rota é pública (sem token, sem assinatura: `src/http/rotas.mjs:126` e `:265`), alcançável por qualquer um com um `Host` de assinante. Nenhum `process.on('unhandledRejection')` existe em `src/`, `api/` ou `servidor-hospedado.mjs`. (3) A promessa solta ainda disputa o `Banco` do assinante com a próxima requisição, que é a janela do qa-postgres A.
- **Prova:** reintroduz o **B-7** (Fase R, corrigido em `aa4d5f6` para `POST /api/admin/logout` e `GET /api/assistente`). A gêmea do admin foi consertada com o comentário que descreve este defeito; a do titular ficou:
  ```js
  // src/http/api.mjs:988-994 (corrigida em aa4d5f6)
  rota('POST', '/api/admin/logout', async ({ ctx, req }) => {
    ...
    return { ...await admins.encerrarSessao(registro, tokenDeAdmin(req)), __status: 200 };
  // src/http/api.mjs:1569-1573 (a que escapou)
  rota('POST', '/api/auth/logout', ({ ctx, db, req }) => {
    const token = lerCookie(req, 'yf_refresh');
    const r = token ? auth.encerrarSessao(db, token) : { encerradas: 0 };
    return { ...r, __cookie: cookieApagado({ seguro: ctx.cookieSeguro }), __status: 200 };
  ```
  Origem: `git show 56f23d5:src/http/api.mjs` já tem a rota síncrona com `encerrarSessao` assíncrona (`auth.mjs:502` naquele commit). O portão `await-esquecido` não pega porque a promessa passa por um ternário e uma variável antes do espalhamento, o ponto cego declarado no A-14. Contraexemplo executado sobre o manipulador real da rota, com um banco falso em memória (sem rede):
  ```
  $ node -e "import('./src/http/api.mjs').then(async (m) => { const r = m.ROTAS.find(...'/api/auth/logout'); ... })"
  resposta: {"__cookie":"(apaga cookie)","__status":200}
  revogacao concluida quando a rota respondeu? false
  resposta com o banco falhando: {"__cookie":"(apaga cookie)","__status":200}
    unhandledRejection: RELEASE SAVEPOINT can only be used in transaction blocks
    [db] UPDATE de revogacao concluiu agora
  ```
  Raio de impacto: `encerrarSessao` do titular tem 1 chamador (`src/http/api.mjs:1571`). Cobertura: `tests/auth.test.mjs:226` testa a função de domínio com `await`; `tests/auth-http.test.mjs:241` testa a rota só pelo cookie apagado, e nenhum caso confere que o refresh antigo recebe 401 depois do logout.
- **Correção proposta:** `async` na rota e `const r = token ? await auth.encerrarSessao(db, token) : { encerradas: 0 };`. Um caso em `tests/auth-http.test.mjs`: login, logout com o cookie, e `POST /api/auth/refresh` com o mesmo cookie tem de dar 401. E ensinar ao portão `await-esquecido` o caso "promessa atribuída e espalhada depois".
- **Conflita com ADR?** não. O ADR-0038 define o logout como revogação do refresh; a correção a cumpre.
- **Status:** aberto

### A10-02: o bloqueio após 5 senhas erradas é contornável com tentativas em paralelo, porque o contador virou ler-somar-escrever sem trava
- **Skill de origem:** differential-review
- **Onde:** `src/dominio/auth.mjs:358` (leitura), `:378` (`u.falhas_seguidas + 1`) e `:383` (escrita do valor absoluto); a cópia do operador em `src/dominio/admin.mjs:317`, `:339` e `:344`
- **Severidade:** Média
- **Cenário de falha:** o atacante conhece o e-mail do titular (ou do operador) e dispara 20 `POST /api/auth/login` com senhas diferentes ao mesmo tempo. As 20 leem `falhas_seguidas = 0` antes de qualquer uma escrever, cada uma calcula `0 + 1` e grava `falhas_seguidas = 1`: 20 senhas foram testadas e o contador andou 1. Repetindo a onda, a conta só tranca na quinta, depois de 100 chutes em vez de 5. Com ondas de N, são 5N chutes por janela de 15 min. O freio por conta é o único que o app tem (o freio por IP não existe, qa-postgres B), então este achado multiplica o B em vez de repeti-lo. No operador o alvo é a conta que abre a plataforma inteira.
- **Prova:** a versão de base era atômica por construção. Em `47f629e`, `autenticar` era `export function autenticar(db, ...)` com `db.prepare(...).get()`, `scryptSync` e `.run()`, todos síncronos: nenhuma outra requisição rodava entre a leitura e a escrita. O porte (`56f23d5`) pôs dois `await` no meio, e nada substituiu a garantia perdida (nem `update ... set falhas_seguidas = falhas_seguidas + 1 returning`, nem `for update`; `grep -rn "for update\|isolation\|advisory" src` não acha nada). Contraexemplo executado contra a função real, com banco falso em memória de 15 ms de latência (script no scratchpad, sem rede):
  ```
  em SERIE, 10 chutes      : {"401":5,"429":5} | falhas_seguidas = 5 | bloqueado = true
  em PARALELO, onda 1 x20 : {"401":20} | falhas_seguidas = 1 | bloqueado = false
  em PARALELO, onda 2 x20 : {"401":20} | falhas_seguidas = 2 | bloqueado = false
  em PARALELO, onda 3 x20 : {"401":20} | falhas_seguidas = 3 | bloqueado = false
  em PARALELO, onda 4 x20 : {"401":20} | falhas_seguidas = 4 | bloqueado = false
  chutes avaliados contra a senha antes do bloqueio: serie = 5 | paralelo = 80
  ```
  Raio de impacto: `auth.autenticar` tem 2 chamadores (`src/http/api.mjs:1544` login, `src/dominio/auth.mjs:403` troca de senha); `admins.autenticar` tem 1 (`src/http/api.mjs:973`). Cobertura: `tests/auth.test.mjs:126` ("cinco erros seguidos bloqueiam a conta") só em série; nenhum teste de login concorrente em `tests/auth*.test.mjs` ou `tests/admin.test.mjs`.
- **Correção proposta:** trocar a escrita por incremento no banco: `update usuarios set falhas_seguidas = falhas_seguidas + 1, bloqueado_ate = case when falhas_seguidas + 1 >= $1 then $2 end ... returning falhas_seguidas`, e o mesmo em `admins`. Um caso com `Promise.all` de 10 senhas erradas exigindo `falhas_seguidas >= 5` depois.
- **Conflita com ADR?** não. O bloqueio de 15 min após 5 falhas é a decisão; a correção a restaura.
- **Status:** aberto

### A10-03: dois eventos DIFERENTES do Stripe para o mesmo assinante, processados ao mesmo tempo, passam os dois pela guarda de ordem, e o mais antigo pode ser o último a gravar
- **Skill de origem:** differential-review
- **Onde:** `src/core/assinantes.mjs:329` (leitura), `:332` (guarda de ordem em JavaScript) e `:348-356` (`update` sem condição de ordem); chamado por `src/cobranca.mjs:173`, dentro da transação aberta em `src/cobranca.mjs:118`
- **Severidade:** Média
- **Cenário de falha:** o Stripe entrega eventos em paralelo e sem ordem garantida. Dois eventos distintos do mesmo assinante (por exemplo `invoice.payment_failed`, `created` T1, → `inadimplente`, e `customer.subscription.deleted`, `created` T2 > T1, → `cancelada`) chegam a duas instâncias da função ao mesmo tempo. As duas transações leem a linha com `ultimo_evento_em = T0`, as duas passam em `eventoEm <= ultimo_evento_em`, e as duas fazem o `update`. Em READ COMMITTED a segunda espera o bloqueio de linha da primeira e depois grava por cima, reavaliando só `where tenant = $8`. Se a mais antiga for a última a gravar: estado `inadimplente` em vez de `cancelada`, `retencao_ate` nulo e `ultimo_evento_em` voltando de T2 para T1. Nenhum evento posterior virá de uma assinatura apagada, então o assinante fica preso: a retenção de 90 dias nunca começa (a varredura não o apaga, e `/api/retencao/exportar` só vale para `cancelada`). O caso simétrico no checkout (`customer.subscription.created` com status `incomplete` → `pendente`, gravando depois de `checkout.session.completed` → `ativa`) deixaria um cliente que pagou com 402 até a fatura seguinte, se o Stripe emitir o `created` como `incomplete` nesse fluxo (não verificado).
- **Prova:** o autor pensou na corrida do MESMO evento (a PK de `stripe_eventos` resolve, `src/cobranca.mjs:120-127`: "Duas entregas simultâneas do mesmo `evt_…` disputam esta linha"), não na de eventos diferentes. Na versão de base (`git show 47f629e:src/core/assinantes.mjs`, linha 288) `definirEstado` era síncrona dentro de `transacao(db, () => ...)` do SQLite, e ler-conferir-gravar era atômico por construção. O porte (`56f23d5`) manteve a guarda em JavaScript sobre uma leitura sem `for update`:
  ```js
  // src/core/assinantes.mjs:329-333
  const a = await porTenant(b, tenant);
  ...
  if (eventoEm && a.ultimo_evento_em && String(eventoEm) <= a.ultimo_evento_em) {
    return { ...a, ignorado: true };
  }
  // src/core/assinantes.mjs:349-355
  update assinantes set estado = $1, ..., ultimo_evento_em = coalesce($6, ultimo_evento_em), ...
   where tenant = $8
  ```
  Raio de impacto: `definirEstado` tem 2 chamadores de produção (`src/cobranca.mjs:173`, `src/http/api.mjs:1204`) e 20+ em testes. Cobertura: `tests/assinantes.test.mjs:308-340` e `tests/cobranca.test.mjs` cobrem a ordem em série; nenhum caso roda duas aplicações concorrentes.
- **Correção proposta:** pôr a guarda no próprio `update`: `... where tenant = $8 and ($6::text is null or ultimo_evento_em is null or ultimo_evento_em < $6) returning *`, tratando zero linhas como `ignorado`; ou `select ... for update` em `porTenant` dentro de `definirEstado`. O empate de segundo continua sendo o A6-01.
- **Conflita com ADR?** não. O ADR-0042 fixa que evento fora de ordem não retrocede; a correção faz isso valer também sob concorrência.
- **Status:** aberto

## Já conhecido (não conta como achado novo)
- **qa-postgres A, com um raio maior do que o relatório descreve.** O relatório fala de "um `Banco` por assinante" no cache de `src/http/tenants.mjs`. O `registro` também é um `Banco` só, módulo-global por instância (`api/proxy.mjs:93-100`), e é compartilhado por **todos** os assinantes: o resolvedor lê `assinantes.porTenant(registro, ...)` a cada requisição (`src/http/tenants.mjs:184`), o webhook do Stripe abre `transacao(registro)` (`src/cobranca.mjs:118`) e as ações do painel abrem `comTrilha` (`src/http/api.mjs:1441`), que no `7b1afe8` ganhou mais um aninhamento (`definirEstado` por savepoint). Um webhook que chegue com uma ação de painel aberta vira savepoint DENTRO da transação do operador (`#comCliente`, `src/core/banco.mjs:143`); se o operador recebe 404/400 e a transação volta, o evento do Stripe volta junto, depois de ter respondido 200 ao Stripe, que não reenvia. Mesma causa do A: a correção precisa cobrir o `registro`, não só o cache de assinantes.
- **A1-03 (lado servidor) e C-02 do A.1:** mesma origem dos A10-02 e A10-03. `renovar` (`src/dominio/auth.mjs:458-498`) e `registrar_` (`:294-331`) eram atômicos no SQLite síncrono e viraram ler → `await` → escrever no `56f23d5`. O A.1 já os entregou ao A.7; aqui fica só a data de nascimento.
- **C-09 e C-10 do A.1 / não-objetivo "todo admin pode tudo":** o `4e0a60b` deixa um operador criar outros sem rota para desativá-los; o `7b1afe8` deixa marcar `ativa` uma assinatura que o Stripe cancelou, e, para assinatura apagada, "o próximo evento real" que desfaria a mão do operador nunca vem. O próprio comentário da rota (`src/http/api.mjs:1170-1172`) nomeia esse risco e o aceita enquanto o Stripe está em placeholder. Fica no A.4.
- **E-7 da Fase S e C-16 do A.1:** `corrigirHost` confia em `x-forwarded-host` (`api/proxy.mjs:307-311`). Precisão para o C-11 do A.1: o `socket = null` de `api/proxy.mjs:339` só vale no caminho Web; a Vercel invoca no estilo Node (C-24), onde `req.socket` é o da plataforma, e o IP que `remoteAddress` devolve lá não foi medido. A conclusão do A.1 (o IP do cliente não é lido) não muda.
- **C-15 do A.1:** o 503 de montagem devolve os nomes das variáveis que faltam e das migrations pendentes (`api/proxy.mjs:463-476`). Fica no A.2.
- **E-8 e E-14 da Fase S:** instância antiga ou concorrente criando o schema na subida (`api/proxy.mjs:206-212`). Tocados, não repetidos.
- **B-4, B-7, C-24, E-2:** conferidos como corrigidos (ver abaixo), exceto a terceira rota do B-7 (A10-01).

## Verificado e correto
- `sortearSenha` usa `crypto.randomBytes(18)` em base64url, 144 bits: `src/dominio/admin.mjs:174-176`.
- `POST /api/admin/admins` não lê `senha` do corpo, e cria e registra a trilha na mesma transação: `src/http/api.mjs:1035-1058`.
- A trilha e a listagem só levam o operador público, sem `senha_hash`/`senha_sal`: `src/dominio/admin.mjs:123-130`, `:221-224`, `:263`.
- A senha inicial não entra em log (só o id): `src/http/api.mjs:1056`; a resposta JSON sai com `Cache-Control: no-store`: `src/http/seguranca.mjs:345`.
- E-mail repetido é 409 pela checagem e, na corrida, o `unique` de `admins.email` segura a integridade: `src/dominio/admin.mjs:254-256`, `src/migrations-pg/registro/001-inicial.sql:176`.
- `PUT .../estado` não passa `eventoEm` nem `stripe`, então o Stripe continua podendo sobrescrever: `src/http/api.mjs:1204`, com teste em `tests/admin.test.mjs:900`.
- Estado desconhecido é recusado antes de qualquer escrita, e sair de `cancelada`/`inadimplente` limpa `retencao_ate`/`graca_ate`: `src/core/assinantes.mjs:326`, `:342-343`.
- O entitlement relê a linha do registro a cada requisição, então a mudança do operador vale em todas as instâncias sem cache: `src/http/tenants.mjs:184`.
- A interface nova (`9d6cba8`) só escreve texto por `textContent`, e `html` cru é recusado pelo auxiliar: `src/web/componentes.js:17-18`, `:59`.
- A remoção do modo local (`41cc7c4`) não abriu porta: o `Host` é conferido sempre (`src/http/seguranca.mjs:215-222`), e sem resolvedor o primeiro cadastro exige o segredo de provisionamento (`src/http/rotas.mjs:849`), que `configHospedado` torna obrigatório (`src/core/modo.mjs:65-69`).
- O adaptador atende às duas formas de invocação, o caminho Web não pode mais dar `ERR_INVALID_URL` (`api/proxy.mjs:327`), `Set-Cookie` em array vira linhas separadas (`coletorDeResposta`), o erro de infraestrutura sai pela porta certa (`erroDeInfra`) e montagem que falhou não fica em cache (`api/proxy.mjs:237-249`).
- O webhook do Telegram dá 404 sem segredo configurado ou no multi-assinante, e compara em tempo constante com recusa de tamanho diferente: `src/http/api.mjs:895`, `:914`, `src/http/seguranca.mjs:34-40`.
- O 413 do corpo cru drena com prazo e corta a conexão se o cliente insistir: `src/http/rotas.mjs:1129-1193`.
- O B-4 continua fechado: schema inexistente é recusado, exceto com `criarSeFaltar`, que só o resolvedor e a subida do modo de um assinante usam: `src/app.mjs:157-165`, `api/proxy.mjs:162`, `:207`.
- As duas correções do B-7 estão de pé: `src/http/api.mjs:988-994` e a rota de `/api/assistente`.
- Uma varredura por chamadas qualificadas sem `await` em `src/http/`, `api/proxy.mjs` e nos módulos de auth/admin/assinantes/exclusão achou só a do A10-01.

## Não verificado
- **Se a Vercel termina a promessa solta do A10-01 depois da resposta, e se o runtime Node dela instala um handler de `unhandledRejection`:** não há acesso à plataforma nesta sessão. O desfecho no `servidor-hospedado.mjs` (processo derrubado) é o padrão do Node, não medido.
- **O tamanho real da janela do A10-02 em produção:** o pool de 3 conexões por instância e o `scryptSync` (que bloqueia o laço por dezenas de ms) estreitam a janela, e várias instâncias a alargam; o contraexemplo usa latência sintética de 15 ms.
- **O status que o Stripe dá ao `customer.subscription.created` num Checkout pago na hora** (o segundo cenário do A10-03): não medido, o conector é somente-leitura e a conta está vazia (A-2 da Fase P).
- **`src/http/multipart.mjs` (`ad0d93d`), TLS de `src/core/conexao.mjs` (`07130a1`) e `src/core/migracoes.mjs` (`69c6ef5`, `1cb5326`):** só triados; ficam com o A.9 e o A.2.
- **Corrida entre a exclusão e o resolvedor:** `excluirAssinante` derruba o schema e só depois apaga a linha do registro (`src/core/exclusao.mjs:133-134`); uma requisição de outra instância no meio veria a linha, não veria o schema, e `criarSeFaltar` recriaria um schema vazio sem dono. O caminho está no código, mas a janela é de milissegundos e não foi medida, então não virou achado.
- **Deriva de documentação sem efeito:** `usoDoAssinante` diz abrir o banco do cliente "em SOMENTE LEITURA" (`src/http/api.mjs:1337`, `:962`), mas usa `abrir(schema)` comum (`:1373`); como só roda `select`, não há cenário de falha.
