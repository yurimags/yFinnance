# A.2: sharp-edges

**Data:** 30/09/2026 · **Skill:** `sharp-edges` · **Alvo:** `src/core/env.mjs`, `src/core/modo.mjs`, `src/core/conexao.mjs`, `src/core/tenant.mjs`, `src/core/esquemas.mjs`, `src/http/seguranca.mjs`, `src/http/tenants.mjs`, e os pontos de uso deles que decidem o efeito (`api/proxy.mjs`, `src/app.mjs:criarContexto`, `src/http/rotas.mjs:560-882`, `src/ferramentas/limpar-schemas-de-teste.mjs`, `tests/setup.mjs`)
**Método:** as quatro fases da skill. (1) Superfície: cada ponto de escolha do desenvolvedor ou do operador nestes módulos (variáveis de ambiente, parâmetros com default, opções do `pg`, comparações de segredo, allowlists de `Host`/`Origin`, nome e atributos do cookie). (2) Sondagem de borda: vazio, `undefined`, valor curto, parâmetro na URL que sobrescreve a opção do código, rótulo com forma de tenant que não é tenant, cookie duplicado. (3) Os três adversários da skill traduzidos para o app: o "canalha" = quem controla uma página num host irmão do domínio, ou quem adivinha um segredo fraco; o "preguiçoso" = o operador que roda os comandos do projeto na mesma janela de terminal; o "confuso" = quem monta um contexto novo sem ler `configHospedado`. (4) Validação: todo achado tem contraexemplo executado em `node -e` sobre função pura (sem rede, sem `DATABASE_URL` real, hosts `.invalido`), ou trecho de código com a linha conferida. Adaptações: sem TypeScript (os exemplos da skill em PHP/Python viraram `.mjs`); a severidade da skill (Crítica = "default inseguro") foi remapeada para a régua do briefing, que mede impacto no app, não só a ergonomia. Os cinco caminhos que o A.1 mandou aprofundar (C-05, C-14, C-15, C-16, C-17) têm veredito explícito no fim.

## Resumo
| severidade | quantos |
|---|---|
| Crítica | 0 |
| Alta | 1 |
| Média | 3 |
| Baixa | 3 |

As APIs internas deste alvo são, na maior parte, "pit of success" de verdade: `configHospedado` recusa subir com configuração pela metade, `tenant.mjs` e `tenants.mjs` falham fechado, o schema chega ao SQL só como parâmetro. As arestas que sobram estão nas **costuras com o que não é código do app**: o terminal do operador (a variável do shell vence o `.env`, e nenhuma trava impede a suíte de rodar contra produção), o driver `pg` (a URL desliga o TLS por cima da opção do código), e os hosts irmãos do domínio (o `Origin` aceita qualquer rótulo com forma de tenant). Dos cinco caminhos do A.1, quatro se confirmam (C-17 como Alta; C-05 e C-14 como Média; C-15 como Baixa) e um é refutado como achado novo (C-16, já conhecido e sem ganho para quem forja).

## Achados

### A2-01: a variável de ambiente do shell vence o `.env`, e nada em código impede a suíte e a limpeza de rodarem contra o banco de produção
- **Skill de origem:** sharp-edges
- **Onde:** `src/core/env.mjs:25-26` e `:34` (`process.loadEnvFile` não sobrescreve variável já definida); `tests/setup.mjs:38` (a suíte inteira herda isso por `--import`); `src/ferramentas/limpar-schemas-de-teste.mjs:94-108` (alvo lido do ambiente, sem conferência) e `:210-221` (`vacuum full` nos catálogos, com `statement_timeout = 0`); `tests/exclusao-manual.test.mjs:72` (escreve no schema `registro` real do banco apontado)
- **Severidade:** Alta
- **Cenário de falha:** todas as ferramentas de operador leem o alvo de `DATABASE_URL`/`DATABASE_URL_SESSAO` do ambiente (`src/ferramentas/*.mjs`, nenhuma recebe a URL por argumento). O ADR-0061 §2 manda o operador passar a URL de produção "na invocação", e o registro da Fase R (`docs/ANDAMENTO-FASE-R.md:499-500`) mostra que o dono opera pelo PowerShell. No PowerShell, `$env:DATABASE_URL_SESSAO = '<produção>'; npm run banco:preparar` deixa a variável viva **na janela inteira**, não só no comando. Na mesma janela, o protocolo do próprio projeto (§2.3 da ordem de serviço) manda rodar `npm run banco:limpar-testes -- --confirmar`, depois `npm test`, depois a limpeza de novo. O `.env` de desenvolvimento é carregado, mas `loadEnvFile` não o deixa sobrescrever o que o shell já definiu, e os três comandos vão para produção sem erro nenhum. Efeitos, todos em produção: (1) a suíte cria centenas de schemas `tenant_teste-…` e quatro suítes deixam schemas com id sorteado, indistinguíveis de cliente real (`limpar-schemas-de-teste.mjs:160-171`); o catálogo incha, e o projeto de produção é do plano gratuito (`docs/ANDAMENTO-FASE-R.md:628`), cujo teto põe o banco em **somente-leitura** (medido no dev, memória do projeto): toda escrita de todo assinante falha; (2) `exclusao-manual.test.mjs` insere e apaga linhas em `registro.assinantes` de produção; (3) a limpeza com `--confirmar` roda `vacuum full` em `pg_class`, `pg_attribute` e mais onze catálogos, que pede trava exclusiva e sem teto de tempo: as requisições de produção esperam atrás dela. O ADR-0061 §2 previu só o caminho do `.env` ("um `.env` apontado para produção não daria erro nenhum"); o caminho do shell é o mesmo desfecho por outra porta, e a regra do ADR é de processo, sem barreira em código.
- **Prova:** contraexemplo com hosts fictícios, sem rede. Um `.env` de "desenvolvimento" num diretório de rascunho, e a variável do shell apontando para "produção":
  ```
  $ printf 'DATABASE_URL=postgres://u:x@desenvolvimento.invalido:6543/postgres\n' > <rascunho>/.env
  $ DATABASE_URL='postgres://u:x@producao.invalido:6543/postgres' node -e "
      import('./src/core/env.mjs').then(({carregarEnv})=>{
        console.log('carregou .env:', carregarEnv({ raiz: process.argv[1] }));
        console.log('DATABASE_URL efetiva:', new URL(process.env.DATABASE_URL).hostname); });" <rascunho>
  carregou .env: true
  DATABASE_URL efetiva: producao.invalido
  ```
  E a ausência de trava: nenhuma ocorrência de conferência de ambiente ou de projeto em `tests/setup.mjs`, `tests/ajuda.mjs` nem em `src/ferramentas/` (grep por "produção", pelo ref do projeto de produção e por `DATABASE_URL`: só comentários). `src/core/env.mjs:25-26`: "`process.loadEnvFile` ... **não sobrescreve** variável já definida no ambiente — quem exporta a variável no shell continua mandando".
- **Correção proposta:** uma trava em código, no mínimo em `tests/setup.mjs` e em `limpar-schemas-de-teste.mjs`: ler o `.env` com `util.parseEnv` e **recusar rodar** se `DATABASE_URL`/`DATABASE_URL_SESSAO` do ambiente divergirem das do `.env`, ou se o host/usuário da URL contiver o ref do projeto de produção (declarado numa variável como `YF_REF_PRODUCAO`, nunca a URL). As ferramentas de operador que agem em produção de propósito ficam como estão; a trava é só onde a produção nunca é alvo legítimo (suíte e limpeza de testes).
- **Conflita com ADR?** não. Complementa o ADR-0061 §2 com uma barreira em código para o mesmo risco que ele descreve.
- **Status:** aberto

### A2-02: o TLS do Postgres nunca verifica a cadeia, e um parâmetro na `DATABASE_URL` desliga o TLS inteiro por cima da opção do código
- **Skill de origem:** sharp-edges
- **Onde:** `src/core/conexao.mjs:70-74` (`ssl: { rejectUnauthorized: false }`) e o comentário de `:11-13` ("A conexão continua cifrada"); a mesma opção em `src/ferramentas/preparar-banco.mjs:111`, `:126` e `src/ferramentas/limpar-schemas-de-teste.mjs:96`, `:108`
- **Severidade:** Média
- **Cenário de falha:** duas arestas no mesmo ponto. (a) **Sem verificação:** com `rejectUnauthorized: false`, qualquer certificado é aceito; quem estiver no caminho entre a função da Vercel e o pooler do Supabase (DNS envenenado, rota sequestrada, proxy corporativo na máquina do operador rodando as ferramentas) termina o TLS com um certificado próprio e lê e altera todo o tráfego: dados de todos os assinantes, o registro, os hashes de senha. Não há como ligar a verificação por configuração: não existe variável para a CA, e o valor está fixo no código. (b) **Configuração que desliga em silêncio:** o `pg` 8.23.0 faz `Object.assign({}, config, parse(connectionString))`, então o que vem na URL **vence** a opção do código. Uma `DATABASE_URL` com `?sslmode=disable` ou `?ssl=0` (formas comuns em exemplo de DSN) faz a conexão sair **em texto claro**, sem aviso, e o comentário do módulo continua afirmando o contrário. Nada em `configHospedado` confere a URL além da presença (`src/core/modo.mjs:54-63`, por decisão escrita).
- **Prova:** a opção efetiva calculada pelo próprio `pg`, sem conexão (`ConnectionParameters` é puro):
  ```
  $ node -e "const CP=require('./node_modules/pg/lib/connection-parameters.js'); ...
      new CP({ connectionString: base+q, ssl: { rejectUnauthorized: false } }).ssl"
  "(sem parametro)"      -> {"rejectUnauthorized":false}
  "?sslmode=disable"     -> false
  "?ssl=0"               -> false
  "?sslmode=require"     -> {}
  "?sslmode=no-verify"   -> {"rejectUnauthorized":false}
  ```
  `ssl = false` é conexão sem TLS. O motivo do `false` está só na armadilha 74 de `PROMPT-SAAS-FASE-O-CONTINUACAO.md:609-613` ("não 'conserte' para `ssl: true` sem trocar a CA junto"); não há ADR.
- **Correção proposta:** aceitar a CA do Supabase por variável (por exemplo `YF_PG_CA`, o PEM que o painel do Supabase publica) e, presente, usar `ssl: { ca, rejectUnauthorized: true }`; ausente, manter o comportamento atual com um aviso na subida. Em `pool()` e nas ferramentas, recusar (`ErroDeConexao`) uma URL cujos parâmetros desliguem o TLS (`sslmode=disable`, `ssl=0`, `ssl=false`). Corrigir o comentário de `conexao.mjs:11-13`.
- **Conflita com ADR?** não. Não há ADR sobre o TLS do banco; a decisão vive só numa armadilha de prompt. Se o dono quiser manter sem verificação, isso vira ADR.
- **Status:** aberto

### A2-03: a fronteira entre subdomínios irmãos depende só do `Sec-Fetch-Site`: o `Origin` aceita qualquer rótulo com forma de tenant, e o cookie de refresh pode ser sombreado por um cookie de domínio
- **Skill de origem:** sharp-edges
- **Onde:** `src/http/seguranca.mjs:167-173` (`origemPermitida`), `:233-236` (a única barreira que recusa `same-site`), `:97-106` (`lerCookie` devolve a primeira ocorrência), `:119-131` (cookie `yf_refresh` sem o prefixo `__Host-`); rotas autenticadas só pelo cookie em `src/http/api.mjs:1554-1574`
- **Severidade:** Média
- **Cenário de falha:** confirma o C-05, com duas variantes que partem da mesma condição: uma página hostil num host **irmão** do domínio dos assinantes. Não precisa ser um tenant: `www`, `status`, `blog`, `docs` têm a forma de `FORMA_TENANT` (`^[a-z0-9][a-z0-9-]{2,55}$`), e é comum um SaaS apontar um deles para um terceiro (landing page, central de ajuda, página de status). (a) **Mutação cross-subdomínio:** num navegador sem `Sec-Fetch-Site` (Safari anterior ao 16.4), um `fetch(…, {method:'POST', mode:'no-cors', credentials:'include'})` ou um `<form method=post>` sem JavaScript, de `https://www.<domínio>` para `https://<tenant-da-vítima>.<domínio>/api/auth/logout`, passa: o `Origin` é aceito, e o cookie `SameSite=Strict` **viaja**, porque a requisição é same-site. A sessão da vítima é encerrada; um POST em `/api/auth/refresh` gira o refresh dela sem ela saber. O ADR-0010 diz que, sem `Sec-Fetch-Site`, "as outras quatro camadas seguem valendo"; entre subdomínios irmãos, a camada do `Origin` não vale. (b) **Cookie sombreado, em qualquer navegador:** a mesma página grava `yf_refresh=<lixo>; Domain=<domínio>; Path=/api/auth/refresh`. O navegador manda os dois cookies para o tenant da vítima, o de caminho mais longo primeiro; `lerCookie` devolve o primeiro, o refresh falha, e a vítima cai na tela de login a cada vencimento do access (15 min) até limpar os cookies. Um valor `%E0` faz `decodeURIComponent` lançar `URIError`. Impacto limitado à sessão (sem leitura de dado e sem escrita de domínio, que exigem o Bearer em memória), e a exploração exige o host irmão hostil.
- **Prova:** `avaliar` e `lerCookie` executados como funções puras:
  ```
  1 Origin de A, Host de B, sem Sec-Fetch-Site : null            (passa)
  2 Origin www.<dominio>, Host de B            : null            (passa)
  3 Origin status.<dominio>:8443, Host de B     : null            (passa, com porta)
  4 o mesmo 1, com Sec-Fetch-Site: same-site    : { status: 403, motivo: 'Sec-Fetch-Site inesperado: same-site' }
  5 Origin de fora                               : { status: 403, motivo: 'Origin não permitido: https://evil.test' }
  lerCookie dois yf_refresh     = DO_ATACANTE
  lerCookie %E0 lança            = URIError
  ```
  E `/api/auth/logout` (`src/http/api.mjs:1569-1574`) não precisa de corpo nem de Bearer: lê só o cookie. `lerCorpo` aceita corpo vazio como `{}` (`src/http/rotas.mjs:1200-1202`).
- **Correção proposta:** (a) em mutação, exigir `Origin === 'https://' + hostSemPorta(Host)` em vez de "qualquer subdomínio com forma válida": o app nunca chama outra origem (portão "o app.js só fala com a própria origem"), e o painel e os tenants mandam o próprio host. (b) renomear o cookie para `__Host-yf_refresh` (exige `Secure`, `Path=/` e ausência de `Domain`; o `Path=/api/auth` teria de virar `/`, e a troca merece ADR), ou, no mínimo, fazer `lerCookie` recusar a requisição quando o nome aparece mais de uma vez e tratar `URIError` como 401.
- **Conflita com ADR?** não para (a), que só torna verdade a premissa do ADR-0010. A variante (b) com `__Host-` muda o `Path=/api/auth` descrito no ADR que criou o cookie de refresh, então essa metade é decisão do dono.
- **Status:** aberto

### A2-04: `STRIPE_WEBHOOK_SECRET` não tem piso de tamanho nem de forma, e o valor dele é a chave HMAC que autentica todo evento de cobrança
- **Skill de origem:** sharp-edges
- **Onde:** `src/core/modo.mjs:133-146` (só a presença é conferida); em contraste, o mesmo arquivo impõe 32 caracteres a `YF_SEGREDO_PROVISIONAMENTO` (`:65-70`) e a `TELEGRAM_WEBHOOK_SECRET` (`:242-249`), e confere a forma de `STRIPE_SECRET_KEY` (`:149-154`)
- **Severidade:** Média
- **Cenário de falha:** o projeto já sobe com valores de mentira nas variáveis do Stripe por decisão registrada (D-7: "placeholders agora, valores reais no R.5", `docs/ANDAMENTO-FASE-R.md:634`; ainda assim no preview, `docs/ANDAMENTO-FASE-T.md:149-150`). `configHospedado` aceita qualquer texto não vazio, inclusive de um caractere, sem exigir o prefixo `whsec_`. Se o placeholder, ou um valor colado errado, for adivinhável, qualquer pessoa na internet calcula um `Stripe-Signature` válido e faz o app aplicar um `checkout.session.completed` forjado. No modo multi-assinante, isso é a linha da calibração do A.1 "evento forjado ativando conta sem pagamento"; no modo de um assinante de hoje, é escrita falsa em `registro.assinantes` e `stripe_eventos`. A mesma régua que o arquivo já aplica a dois segredos comparados sem freio falta justamente no terceiro, o de maior impacto. O comentário de `:102-105` admite que "um segredo ERRADO produz exatamente o mesmo silêncio", mas trata só o erro de cobrança perdida, não o de chave fraca. Não verifiquei o valor do placeholder atual (regra 4 do briefing), então a exploração hoje não está provada: o que está provado é que a configuração a permite.
- **Prova:** funções puras, chave `x`:
  ```
  configHospedado aceitou webhookSecrets = ["x"]
  mesmo arquivo, Telegram com 1 caractere: · TELEGRAM_WEBHOOK_SECRET tem 1 caracteres; o mínimo é 32
  assinatura forjada com a chave x aceita: {"carimbo":1790792771}
  ```
  (`verificarAssinatura` de `src/integracoes/stripe.mjs:106` com um `v1` calculado por `crypto.createHmac('sha256','x')`.)
- **Correção proposta:** em `configHospedado`, exigir para cada item de `STRIPE_WEBHOOK_SECRET` o prefixo `whsec_` e um comprimento mínimo (os segredos reais do Stripe passam de 32 caracteres), com a mesma mensagem de faltante. Um placeholder que precise subir passa a ter de ser aleatório e longo, que é o único placeholder seguro.
- **Conflita com ADR?** não. O ADR-0042 torna as três variáveis obrigatórias e o ADR-0047 §4 define a lista para rotação; o piso não muda nenhuma das duas.
- **Status:** aberto

### A2-05: o 503 de configuração incompleta devolve a qualquer visitante anônimo a lista das variáveis, o tamanho dos segredos curtos e valores de configuração
- **Skill de origem:** sharp-edges
- **Onde:** `api/proxy.mjs:463-465` (corpo com `e.message` inteiro); as mensagens em `src/core/modo.mjs:69`, `:88`, `:176`, `:247`; o ramo de integridade em `api/proxy.mjs:466-476` lista as migrations pendentes
- **Severidade:** Baixa
- **Cenário de falha:** confirma o C-15. Num deploy com configuração quebrada, qualquer requisição, antes até da allowlist de `Host` (o erro sai de `servir`, antes de `rotas.mjs`), recebe o texto de `ErroDeConfiguracao`: quais integrações existem (Telegram ligado), qual modo (multi-assinante), o valor de `YF_DOMINIO_ASSINANTES` e de `PORT`, e o **comprimento** de `YF_SEGREDO_PROVISIONAMENTO` e de `TELEGRAM_WEBHOOK_SECRET` quando estão curtos. Baixa, e não Média como na régua do A.1: nesse estado a função não serve rota nenhuma, então não há o que atacar com o tamanho do segredo, e o valor corrigido terá outro tamanho; o que sobra é reconhecimento de configuração. O mesmo arquivo já faz o certo no ramo genérico (`api/proxy.mjs:477-480`: "A mensagem do erro NÃO vai para o cliente").
- **Prova:**
  ```
  $ node -e "...configHospedado({ ..., YF_SEGREDO_PROVISIONAMENTO:'abc123', TELEGRAM_WEBHOOK_SECRET:'curtinho' })"
  configuração incompleta neste deploy:
  o app exige variáveis que não estão definidas:

    · YF_SEGREDO_PROVISIONAMENTO tem 6 caracteres; o mínimo é 32
    · TELEGRAM_WEBHOOK_SECRET tem 8 caracteres; o mínimo é 32
  ```
  Nenhum teste nem ADR fixa esse corpo (grep por "configuração incompleta" só acha `api/proxy.mjs:464`).
- **Correção proposta:** mandar `e.message` para `log.erro` e responder um 503 genérico ("configuração incompleta neste deploy; o detalhe está no log"), como o ramo de `:477-480` já faz; o mesmo para a lista de migrations pendentes.
- **Conflita com ADR?** não.
- **Status:** aberto

### A2-06: `segredoConfere` devolve `true` para dois vazios, e `criarContexto` nasce com o segredo de provisionamento vazio
- **Skill de origem:** sharp-edges
- **Onde:** `src/http/seguranca.mjs:25-27` (`String(x ?? '')` dos dois lados); `src/app.mjs:246` (`segredoProvisionamento = ''` como default); o uso em `src/http/rotas.mjs:849-855`
- **Severidade:** Baixa
- **Cenário de falha:** é o padrão "string vazia é igual a string vazia" da skill. Qualquer entrypoint novo, ou fixture exposta, que monte o contexto por `criarContexto`/`criarServidor` sem passar `segredoProvisionamento`, no modo de um assinante, deixa `POST /api/auth/registrar` aberto a quem **não mandar** o header `X-Provisionamento`: `segredoConfere(undefined, '')` é `true`. Como `registrar_` aceita uma conta só, o primeiro estranho vira o dono do banco. Hoje é latente: os dois entrypoints de produção (`api/proxy.mjs:81`, `servidor-hospedado.mjs:72`) passam por `configHospedado`, que exige 32 caracteres; por isso Baixa.
- **Prova:**
  ```
  segredoConfere(undefined, "")        = true
  segredoConfere(undefined, undefined) = true
  ```
- **Correção proposta:** em `segredoConfere`, devolver `false` quando `esperado` for vazio (falha fechada na função que tem o nome de guarda); opcionalmente, `criarContexto` lançar quando não houver resolvedor e o segredo vier vazio.
- **Conflita com ADR?** não. O ADR-0040 define o segredo como a barreira do modo de um assinante; a correção só a torna incondicional.
- **Status:** aberto

### A2-07: a mensagem de `validarTenant` diz "3 a 63 caracteres", e a forma aceita 3 a 56
- **Skill de origem:** sharp-edges
- **Onde:** `src/core/tenant.mjs:132` (mensagem) contra `src/core/tenant.mjs:87` (`FORMA_TENANT`, teto 56 pelo `max_identifier_length` do Postgres)
- **Severidade:** Baixa
- **Cenário de falha:** o operador define `YF_ASSINANTE` com 57 a 63 caracteres; a subida morre em `validarTenant` com uma mensagem que afirma que o valor está dentro do limite. É o erro que "guia para o lado errado" da skill, no único lugar onde o slug é escolhido à mão. Sem impacto de segurança: a recusa acontece.
- **Prova:**
  ```
  validarTenant('a'.repeat(60)) → "identificador de assinante fora da forma (3 a 63 caracteres, ...)"
  ```
- **Correção proposta:** trocar o texto para "3 a 56 caracteres".
- **Conflita com ADR?** não (o ADR-0060 fixa 56, a mensagem é que envelheceu).
- **Status:** aberto

## Veredito dos caminhos que o A.1 mandou aprofundar
| caminho | veredito | onde |
|---|---|---|
| C-05 `Origin` de qualquer subdomínio | **confirmado**, com a variante do cookie sombreado, que não depende de navegador antigo | A2-03 |
| C-14 `rejectUnauthorized: false` sem ADR | **confirmado**, e agravado: a URL pode desligar o TLS por inteiro | A2-02 |
| C-15 503 lista a configuração | **confirmado**, rebaixado para Baixa (nada a atacar nesse estado) | A2-05 |
| C-16 confiança em `x-forwarded-host` | **refutado como achado novo**: é o E-7 da Fase S, com fumaça permanente (3b). E, mesmo forjado, o `Host` não autoriza nada: o token é vinculado por `ten` (`src/http/rotas.mjs:876`), o tenant tem de existir no registro (`src/http/tenants.mjs:184-189`), e forjar o `Host` de um tenant equivale a chamar o subdomínio dele, sem ganho. O único alcance fora da Vercel seria rodar `api/proxy.mjs` noutro host, e `servidor-hospedado.mjs` não usa o adaptador | Já conhecido |
| C-17 suíte e ferramentas contra produção | **confirmado** como Alta, pelo caminho do shell, que o ADR-0061 §2 não cobriu | A2-01 |

## Já conhecido (não conta como achado novo)
- **E-7 da Fase S** (`docs/ANDAMENTO-FASE-S.md:605`): a borda da Vercel sobrescreve `x-forwarded-host`, e `corrigirHost` (`api/proxy.mjs:307-311`) confia nisso. C-16.
- **qa-postgres A:** `src/http/tenants.mjs:191-210` guarda um `preparado` (e portanto um `Banco`) por assinante, compartilhado entre requisições concorrentes. A skill tocou o cache (a promessa em cache está certa contra o `duplicate_schema`); o estado de instância do `Banco` é o achado A.
- **qa-postgres B:** sem freio por IP. Tocado porque `identificar` e o login não têm freio próprio; nada novo aqui.
- **C-06 do A.1 / passo A.6:** `STRIPE_SECRET_KEY` aceita `sk_test_` e `sk_live_` sem conferir o ambiente (`src/core/modo.mjs:149`). Fica com o A.6; o A2-04 é outra aresta da mesma função (o segredo do webhook, não a chave).
- **ADR-0043 §4:** cache de tenants sem teto (`src/http/tenants.mjs:152`), aceito.

## Verificado e correto
- `configHospedado` recusa configuração pela metade e os dois modos juntos ou nenhum: `src/core/modo.mjs:251-263`; `DATABASE_URL` não volta no objeto de config: `:271-284`.
- Segredo de provisionamento e do Telegram com piso de 32: `src/core/modo.mjs:65-70`, `:242-249`.
- `STRIPE_SECRET_KEY` com forma conferida contra `pk_`: `src/core/modo.mjs:149-154`.
- Só `https://` entra na allowlist de `Origin`: `src/core/modo.mjs:294-296`, `src/http/seguranca.mjs:171`.
- `tokensIguais` em tempo constante, com checagem de tipo antes: `src/http/seguranca.mjs:34-40`.
- `identificar` libera anônimo quando o banco não tem usuário, mas `rotas.mjs` fecha isso para tudo fora de `PROVISIONAMENTO` (`/api/saude`, `/api/auth/estado`, `/api/auth/registrar`): `src/http/seguranca.mjs:269`, `src/http/rotas.mjs:169`, `:820-824`.
- `cookieDeRefresh` tem `seguro = false` como default, mas os seis chamadores passam `ctx.cookieSeguro`, que `criarContexto` crava em `true`: `src/http/api.mjs:1539`, `:1549`, `:1564`, `:1573`, `:1596`, `:1605`; `src/app.mjs:344`.
- `exigeOrigem: false` dispensa a exigência e mantém a conferência de um `Origin` presente: `src/http/seguranca.mjs:239-249`; só os dois webhooks estão em `SEM_ORIGEM`: `src/http/rotas.mjs:228`.
- `validarTenant` recusa sem normalizar (sem `trim`, sem baixar caixa): `src/core/tenant.mjs:106-138`.
- Subdomínio de um rótulo só, com a forma do tenant: `src/http/tenants.mjs:94-106`; host sem subdomínio nunca cai num banco default: `:175-189`, `src/http/rotas.mjs:675-683`.
- O resolvedor guarda a promessa e a despeja em falha: `src/http/tenants.mjs:205-207`.
- O nome do schema chega ao SQL só como parâmetro de função do banco: `src/core/esquemas.mjs:106`, `:129`, `:195`.
- `DATABASE_URL` sem valor derruba o pool com erro próprio, sem default: `src/core/conexao.mjs:66-69`.
- `int8` fora do inteiro seguro continua string, sem perda silenciosa: `src/core/conexao.mjs:42-46`.
- A limpeza de testes só derruba schemas com a marca `teste-`, que o id sorteado (hex) não pode conter: `src/ferramentas/limpar-schemas-de-teste.mjs:129-136`.

## Não verificado
- **O valor atual do placeholder do Stripe (D-7)** e, portanto, se o A2-04 é explorável hoje no preview: ler a variável violaria a regra 4 do briefing. O dono confere se o valor é aleatório e longo.
- **O MITM do A2-02 de ponta a ponta:** a semântica de `rejectUnauthorized: false` é a documentada pelo Node e a do `pg` foi calculada pelo próprio driver; não subi servidor TLS local (regra 3, sem rede).
- **O desfecho real da suíte contra produção (A2-01)**: número de schemas e tempo até o somente-leitura foram medidos no dev (memória do projeto), não em produção, e não devem ser.
- **Se o domínio de produção terá hosts irmãos servidos por terceiros** (condição do A2-03): depende de decisão de DNS ainda não tomada; o ADR-0041 prevê DNS curinga para a Vercel, que por si só não cria o host hostil.
- `src/core/banco.mjs` (`validarSchema`, `abrir`) e `src/core/assinantes.mjs` ficaram fora do alvo deste passo; são do A.3.
