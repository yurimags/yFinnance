# A.1: security-threat-model

**Data:** 30/09/2026 · **Skill:** `security-threat-model` · **Alvo:** o repositório inteiro: `api/proxy.mjs`, `src/http/`, `src/core/`, `src/dominio/`, `src/integracoes/`, `src/cobranca.mjs`, `src/web/` (cliente), `src/ferramentas/` (caminho do operador), `infra/` (medição, fora do deploy), `vercel.json`, `.vercelignore`, `package.json`
**Método:** o fluxo da skill (descoberta ancorada no repositório, modelo do sistema com fronteiras, ativos, modelo de adversário com não-capacidades, caminhos de abuso priorizados por probabilidade x impacto, mitigações existentes com âncora, caminhos de foco, checklist de qualidade). Adaptações: (1) a etapa 6 da skill manda **pausar e validar premissas com o usuário**; como passo delegado de uma auditoria, isso não foi possível, e as premissas ficam explícitas na seção "Escopo e premissas", com o efeito de cada uma sobre a severidade; (2) o ponto de partida foi o ADR-0043 (o terceiro modelo de ameaça), e a seção "O que mudou desde o ADR-0043" registra a diferença; (3) a tabela de ameaças da skill virou a tabela "Caminhos de abuso" pedida pela ordem de serviço, que é o insumo dos passos A.2 a A.10; (4) regra do briefing: lacuna sem cenário concreto fica na tabela como "a aprofundar", e só vira achado o que tem prova. Nenhum banco, rede ou `npm test` foi tocado; as provas executadas são funções puras em `node -e`.

## Resumo
| severidade | quantos |
|---|---|
| Crítica | 0 |
| Alta | 1 |
| Média | 2 |
| Baixa | 0 |

O risco dominante do terceiro modelo continua sendo o do ADR-0043 (um cliente pagante alcançando o dado de outro), e as defesas de fronteira de assinante resistiram a esta leitura: token vinculado por `ten`, cookie de refresh por host, `Sec-Fetch-Site` recusando `same-site`, schema por `set_config` parametrizado. O achado mais grave está numa fronteira que o ADR-0043 listou como "o Stripe é autoridade" e não modelou: **quem compra pelo Payment Link escolhe o e-mail**, e o e-mail religa a cobrança de um assinante já existente. Os dois achados médios nascem da mesma mudança de chão (função Vercel sem estado): o segredo do access token é por instância, e o cliente dispara renovações concorrentes que o detector de reuso trata como roubo.

## O que mudou desde o ADR-0043
| mudança | origem | efeito no modelo de ameaça |
|---|---|---|
| SQLite por arquivo → Postgres/Supabase com isolamento por **schema** | ADR-0060, 0065, 0067 | a fronteira entre assinantes passou de sistema de arquivos para `search_path` por transação (`src/core/banco.mjs:148`); schema inexistente resolvia em `util` (ADR-0065, corrigido); registro e assinantes no mesmo banco |
| processo longo → **função Vercel** sem disco | ADR-0060 | tudo o que era "por boot" virou "por instância": o segredo do access token (`src/dominio/auth.mjs:43`, achado A1-02), o cache de bancos abertos (`src/http/tenants.mjs:206`), a limpeza de sessões de admin a cada partida fria (`api/proxy.mjs:115`); o `Host` passou a vir de `x-forwarded-host` (`api/proxy.mjs:307-311`), seguro só porque a borda sobrescreve o header (E-7 da Fase S); o IP do cliente deixou de existir (`api/proxy.mjs:339`, `socket = null`) |
| assistente do Telegram por **webhook** | ADR-0063 | segunda rota pública sem sessão, autenticada por `secret_token` em tempo constante (`src/http/api.mjs:914`), só no modo de um assinante (`src/http/api.mjs:895`) |
| **Claude** como quarta saída de rede | ADR-0063, `package.json` | imagem de comprovante e legenda saem para a Anthropic (`src/integracoes/ia.mjs:82`); a saída do modelo entra na interpretação do lançamento (`src/dominio/entrada.mjs:117`) e pode lançar sozinha (`src/dominio/entrada.mjs:161-165`) |
| **painel admin** (ADR-0057), e na Fase T **criar operador** e **definir estado** | commits `4e0a60b`, `7b1afe8`, `9d6cba8` | segunda identidade, com sessão no registro; um operador cria outros operadores (`src/http/api.mjs:1035`) e força `estado` sem o Stripe (`src/http/api.mjs:1192`); não há rota para desativar operador |
| o modo em produção hoje é o de **um assinante** (`YF_ASSINANTE`), Stripe em placeholder | ADR-0067, E-1 da Fase S | o entitlement e o resolvedor só agem no modo multi-assinante (`src/http/rotas.mjs:635-744`); os caminhos de cobrança deste relatório são do modo alvo do produto, não do deploy atual |

## Escopo e premissas
- **Dentro:** o código que roda na função (`api/proxy.mjs` importa `src/`), o cliente em `src/web/`, as ferramentas de operador em `src/ferramentas/`, e a configuração de deploy.
- **Fora:** `tests/`, `infra/` e `docs/` (excluídos do deploy por `.vercelignore`), a conta Vercel, a conta Supabase, o painel do Stripe, e a Anthropic como plataforma.
- **Premissas que mais pesam na severidade** (não validadas com o dono, ver o Método):
  1. o produto alvo é o **multi-assinante** com Stripe live; no modo de um assinante, o A1-01 não tem efeito (sem entitlement);
  2. a venda é pelo **Payment Link público** (ADR-0045), em que o comprador digita o próprio e-mail e o Stripe não o verifica;
  3. a Vercel pode servir a mesma URL por mais de uma instância e recicla instâncias em deploy e ociosidade (a Fase S já mediu isso no E-9);
  4. não há adversário com posição de rede entre Vercel e Supabase;
  5. o dono do chat do Telegram é o único remetente aceito, e conteúdo hostil só chega por imagem ou texto que ele mesmo encaminha.
- **Perguntas abertas que mudariam a classificação:** o plano será mensal ou anual (anual alonga a janela do A1-01 até a exclusão por retenção)? A varredura de retenção vai rodar por cron em produção? O lançamento automático do assistente (`lancarDireto`) fica ligado para clientes?

## Modelo do sistema

### Componentes principais
| componente | papel | âncora |
|---|---|---|
| borda Vercel | TLS, estáticos de `src/web`, cabeçalhos de segurança, reescrita `/api/*` → função | `vercel.json` |
| adaptador | converte `Request` web em requisição Node, corrige `Host`, monta o contexto uma vez por instância | `api/proxy.mjs:74`, `:307`, `:339` |
| roteador | `avaliar` (Host, Origin, Sec-Fetch-Site), resolvedor de assinante, entitlement, cota, identidade, sessão de admin | `src/http/rotas.mjs:600-930` |
| rotas | ~110 endpoints de domínio, auth, admin, webhooks | `src/http/api.mjs` |
| resolvedor | subdomínio → linha do registro → `Banco` do schema (cache sem teto) | `src/http/tenants.mjs:178-210` |
| banco | pool `pg` único por instância, `search_path` local à transação | `src/core/conexao.mjs:66-75`, `src/core/banco.mjs:148` |
| registro | `assinantes`, `stripe_eventos`, `admins`, `admin_sessoes`, `admin_auditoria` | `src/migrations-pg/registro/001-inicial.sql` |
| integrações | Stripe (`fetch` + HMAC), Telegram (Bot API), Claude (Messages API) | `src/integracoes/*.mjs` |
| ferramentas de operador | backup, migrar frota, restaurar, excluir, varrer retenção, limpar schemas de teste | `src/ferramentas/`, `package.json` |

### Diagrama
```mermaid
flowchart LR
  subgraph Internet
    NAV["Navegador do titular"]
    OPN["Navegador do operador"]
    COMP["Comprador do Payment Link"]
  end
  subgraph Terceiros
    STR["Stripe"]
    TEL["Telegram"]
    ANT["Claude API"]
  end
  subgraph Vercel
    BORDA["Borda e estaticos"]
    FUN["Funcao api proxy"]
  end
  subgraph Supabase
    REG["Schema registro"]
    TA["Schema tenant A"]
    TB["Schema tenant B"]
  end
  DEV["Maquina do operador e suite"]
  NAV -->|HTTPS| BORDA
  OPN -->|HTTPS| BORDA
  BORDA --> FUN
  COMP -->|checkout hospedado| STR
  STR -->|webhook HMAC| BORDA
  TEL -->|webhook secret token| BORDA
  FUN -->|fetch| STR
  FUN -->|fetch| TEL
  FUN -->|imagem do comprovante| ANT
  FUN -->|pg TLS| REG
  FUN -->|search path| TA
  FUN -->|search path| TB
  DEV -->|DATABASE URL| REG
```

## Ativos
| ativo | por que importa | objetivo |
|---|---|---|
| dado financeiro do titular (`contas`, `transacoes`, `faturas`, anexos em `bytea`) | é o produto; vazamento entre assinantes é o pior caso do ADR-0043 | C, I |
| registro de assinantes (`assinantes`: e-mail, tenant, estado, ids do Stripe) | decide quem entra (`temAcesso`) e liga o pagamento ao schema | I, C |
| credenciais do titular (`usuarios.senha_hash`, `sessoes.token_hash`, cookie `yf_refresh`) | quem as tem vê tudo do assinante (ADR-0043 §4) | C |
| segredo do access token (`SEGREDO`, em memória) | forja de sessão; hoje também disponibilidade (A1-02) | C, A |
| hashes e sessões de operador (`admins`, `admin_sessoes`) | o operador muda estado, plano, licença e exclui assinante | C, I |
| segredos de integração (`STRIPE_WEBHOOK_SECRET`, `STRIPE_SECRET_KEY`, `TELEGRAM_WEBHOOK_SECRET`, token do bot, `ANTHROPIC_API_KEY`, `YF_SEGREDO_PROVISIONAMENTO`, `DATABASE_URL`) | forja de pagamento, de mensagem, custo, acesso total ao banco | C |
| trilhas (`auditoria`, `admin_auditoria`, `stripe_eventos`) | única prova de quem fez o quê; exclusão sem trilha não tem conserto | I |
| disponibilidade da função e do Postgres grátis | a instância estrangula por crédito de burst (memória do projeto) | A |
| imagens de comprovante enviadas ao Claude | dado pessoal saindo do país para um operador de dados | C (LGPD) |

## Fronteiras de confiança
| fronteira | dados que cruzam | canal | garantias | validação |
|---|---|---|---|---|
| navegador → função | credenciais, JSON de domínio, OFX/CSV/PDF | HTTPS, borda Vercel | `Host` na lista ou subdomínio válido (`src/http/seguranca.mjs:220`), `Sec-Fetch-Site` só `same-origin`/`none` (`:234`), `Origin` obrigatório em mutação (`:242-246`), Bearer vinculado ao tenant (`src/dominio/auth.mjs:190`), cookie `HttpOnly; SameSite=Strict; Path=/api/auth` (`src/http/seguranca.mjs:123`), CSP `script-src 'self'` (`vercel.json`) | corpo até 32 MB (`src/http/rotas.mjs:491`), JSON estrito, validação de domínio por módulo |
| Stripe → webhook | eventos de cobrança | HTTPS POST na raiz (`PLATAFORMA`, `src/http/rotas.mjs:187`) | HMAC-SHA256 em tempo constante, janela de 300 s (`src/integracoes/stripe.mjs:147`, `:172`), vários segredos para rotação | corpo cru até 256 KB (`src/http/rotas.mjs:504`), `evt_` por forma (`src/integracoes/stripe.mjs:250`), idempotência pela PK (`src/cobranca.mjs:143`, `:207`) |
| comprador → Stripe → registro | **e-mail digitado pelo comprador** | checkout hospedado | nenhuma sobre o e-mail: o Stripe não o verifica | casamento assinatura → cliente → e-mail (`src/cobranca.mjs:81-97`), ver A1-01 |
| Telegram → webhook | mensagens, `file_id` | HTTPS POST | `X-Telegram-Bot-Api-Secret-Token` em tempo constante (`src/http/api.mjs:914`), 404 no modo multi-assinante (`:895`) | `update_id` reservado antes de tudo (`src/dominio/assistente.mjs:451`), remetente = `TELEGRAM_CHAT_ID` (`:475`) |
| app → Claude | imagem em base64, legenda | HTTPS, chave em header | prazo de 30 s (`src/integracoes/ia.mjs:24`) | saída reduzida a JSON de 6 campos e re-renderizada em texto (`src/integracoes/ia.mjs`, `extrairJson`, `emTexto`) |
| operador → painel | e-mail/senha, ações sobre assinantes | HTTPS, rotas `/api/admin/*` | sessão opaca de 8 h com hash no registro (`src/dominio/admin.mjs`, `verificarSessao`), bloqueio por conta após 5 falhas (`:340`), trilha na mesma transação (`src/http/api.mjs:1441`) | frase de confirmação e `tenant` ecoado na exclusão (`src/http/api.mjs:1242-1253`) |
| titular A ↔ titular B | nenhum dado deveria cruzar | mesmo processo, mesmo pool | `ten` no token (`src/dominio/auth.mjs:190`, `src/http/rotas.mjs:876`), cookie sem `Domain` (host-only), `Sec-Fetch-Site: same-site` recusado, `search_path` parametrizado e local (`src/core/banco.mjs:148`) | `FORMA_TENANT` e `validarTenant` (`src/core/tenant.mjs`), subdomínio de um rótulo só (`src/http/tenants.mjs:94`) |
| dev ↔ produção | `DATABASE_URL`, schemas | máquina do operador | dois projetos Supabase (ADR-0061 §1); URL de produção fora do `.env` (ADR-0061 §2); `.vercelignore` barra `dados/`, `backups/`, `*.sql.gz` | processo, não código; a limpeza filtra `tenant_teste-%` (`src/ferramentas/limpar-schemas-de-teste.mjs`) |

## Adversários e capacidades
Os três modelos do ADR-0043 continuam válidos. Esta leitura acrescenta quatro, porque a superfície mudou.

| # | adversário | capacidades realistas | não-capacidades |
|---|---|---|---|
| 1 | aba qualquer no navegador do titular (ADR-0043, modelo 1) | disparar requisições cross-site | não passa `Sec-Fetch-Site`, `Origin` nem `SameSite=Strict`; não lê resposta sem CORS |
| 2 | qualquer pessoa na internet (modelo 2) | descobrir o domínio, chamar rotas públicas, força bruta de login, bloquear conta alheia por 15 min (5 falhas) | não adivinha tenant de 128 bits; não forja HMAC do Stripe nem `secret_token` do Telegram |
| 3 | **cliente pagante** (modelo 3) | token e cookie válidos no próprio subdomínio; volume de requisições; conteúdo arbitrário nos próprios lançamentos e importações | token não vale em outro tenant; não controla `Host` além da borda (E-7) |
| 4 | **comprador do Payment Link** (novo) | pagar uma vez e **escolher o e-mail** que o Stripe manda no evento; deixar o cartão falhar na renovação | não forja evento; não obtém sessão do titular (o cadastro exige o e-mail E a URL, e a conta já existe) |
| 5 | **operador comprometido ou desligado** (novo) | tudo o que o painel faz: estado, plano, licença, excluir fora da retenção, criar outros operadores | não lê senha de operador (só hash); não passa por cima da retenção (`forcar: false`, `src/http/api.mjs:1282`) |
| 6 | **conteúdo hostil em comprovante** (novo) | texto ou imagem encaminhados pelo próprio dono, lidos pelo Claude | não fala com o bot diretamente (remetente fixo); a saída do modelo não executa ferramenta |
| 7 | **engano de ambiente** (novo, não malicioso) | `.env` de dev apontado para produção roda a suíte e a limpeza contra clientes | nenhuma, se acontecer: só o processo do ADR-0061 §2 impede |

## Superfícies de entrada
| superfície | como se alcança | fronteira | evidência |
|---|---|---|---|
| `/api/auth/{estado,registrar,login,refresh,logout}` | pública | navegador → função | `src/http/rotas.mjs:120` (`SEM_TOKEN`), `src/http/api.mjs:1485-1574` |
| `/api/stripe/webhook` | pública, raiz | Stripe → webhook | `src/http/api.mjs:804` |
| `/api/telegram/webhook` | pública, só modo de um assinante | Telegram → webhook | `src/http/api.mjs:887` |
| ~95 rotas de domínio | Bearer do tenant + entitlement | navegador → função | `src/http/api.mjs:245-1690` |
| `/api/importar/upload` (multipart, OFX/CSV/PDF) | Bearer | navegador → função | `src/http/api.mjs:371`, `src/http/multipart.mjs`, `src/importadores/` |
| `/api/exportar`, `/api/retencao/exportar` | Bearer; a segunda só para `cancelada` na retenção | navegador → função | `src/http/api.mjs:193`, `:208`, `src/http/rotas.mjs` (`RETENCAO`) |
| `DELETE /api/assinante` | Bearer + frase + tenant ecoado | navegador → função | `src/http/api.mjs:733-802` |
| `/api/cobranca/portal` | Bearer, sem entitlement | navegador → função → Stripe | `src/http/api.mjs:639-674` |
| `/api/admin/*` | sessão de operador; alcançável na raiz e em qualquer subdomínio | operador → painel | `src/http/rotas.mjs:660`, `:915`, `src/http/api.mjs:971-1310` |
| estáticos (`/`, `/admin`, `vendor/`) | públicos, pela borda | navegador | `vercel.json` (`outputDirectory: src/web`) |
| ferramentas `npm run ...` | máquina do operador | dev ↔ produção | `package.json` (`scripts`) |

## Caminhos de abuso
Leitura: o que tem **achado** já foi provado aqui; o resto é hipótese com âncora, para o passo indicado aprofundar ou descartar.

| # | caminho (objetivo → passos → impacto) | fronteira | mitigação existente | lacuna | passo |
|---|---|---|---|---|---|
| C-01 | religar a cobrança de outro assinante: pagar o Payment Link com o e-mail da vítima → o evento casa por e-mail → os ids do Stripe da vítima são trocados → a falha ou o cancelamento do comprador derruba a vítima | comprador → Stripe → registro | ordem assinatura → cliente → e-mail (`src/cobranca.mjs:81-97`); guarda de ordem por `eventoEm` (`src/core/assinantes.mjs:332`) | o ramo do e-mail sobrescreve vínculo existente (`src/core/assinantes.mjs:351-352`) | **achado A1-01**; variantes (compra duplicada, reembolso, disputa) no A.4 e A.6 |
| C-02 | tomar a conta de um tenant recém-pago: obter a URL antes do dono e cadastrar | navegador → função | e-mail da assinatura como segundo fator (`src/http/api.mjs:1510-1519`); `registrar_` aceita um usuário (`src/dominio/auth.mjs:301`) | `registrar_` conta e depois insere, sem trava: dois cadastros concorrentes com o e-mail certo | A.7 |
| C-03 | usar o token do tenant A no tenant B | titular A ↔ B | `ten` no token (`src/dominio/auth.mjs:190`), resolvedor por `Host` (`src/http/rotas.mjs:635`) | nenhuma encontrada; conferir `schemaDoTenant` para slugs com hífen e o caso do ADR-0065 | A.3 |
| C-04 | fazer uma requisição do tenant A cair no schema de B por estado compartilhado | titular A ↔ B | `set_config(..., true)` por transação (`src/core/banco.mjs:148`) | o `Banco` guarda `#cliente` na instância (qa-postgres A); confirmar que o vazamento é só dentro do mesmo assinante | A.3 (já conhecido A) |
| C-05 | mutação cross-subdomínio: página em `a.<dominio>` escreve em `b.<dominio>` | titular A ↔ B | `Sec-Fetch-Site` recusa `same-site` (`src/http/seguranca.mjs:234`) | `origemPermitida` aceita QUALQUER subdomínio válido como `Origin` de qualquer outro (`src/http/seguranca.mjs:167`); a defesa real é uma só | A.2 |
| C-06 | forjar ou reenviar evento do Stripe | Stripe → webhook | HMAC + 300 s + PK (`src/integracoes/stripe.mjs:147`, `src/cobranca.mjs:207`) | reenvio dentro da janela é idempotente; conferir `ERROS_DO_CLIENTE` devolvendo texto do Stripe ao titular (`src/integracoes/stripe.mjs:373`) e aceitação de `sk_test_` e `sk_live_` sem checar o ambiente (`src/core/modo.mjs`) | A.6 |
| C-07 | injetar lançamento pelo bot | Telegram → webhook | `secret_token` (`src/http/api.mjs:914`), remetente fixo (`src/dominio/assistente.mjs:475`), `update_id` reservado (`:451`) | nenhuma no transporte; o erro interno volta ao chat em texto (`src/dominio/assistente.mjs:492`) | A.5, A.9 |
| C-08 | comprovante hostil faz o Claude ler valor ou data errados e o lançamento sai sozinho | app → Claude | saída reduzida a 6 campos (`src/integracoes/ia.mjs`, `extrairJson`/`emTexto`); lançamento automático é opt-in e exige confiança >= 80 (`src/dominio/entrada.mjs:161-165`) | a `confianca` que libera o automático vem do texto interpretado, que inclui a leitura do modelo (`src/dominio/entrada.mjs:117`); a legenda entra no prompt (`src/integracoes/ia.mjs:98`) | A.5 |
| C-09 | operador desligado ou com senha vazada mantém acesso e cria operadores de reserva | operador → painel | trilha (`src/http/api.mjs:1045`), sessão de 8 h | não há rota que desative operador ou revogue as sessões dele (`admins.revogarTudo` sem chamador em rota; nenhum `set ativo` em `src/`) | A.4 |
| C-10 | operador marca `ativa` quem não pagou | operador → painel | exceção declarada; não grava `eventoEm`, então o Stripe sobrescreve (`src/http/api.mjs:1192-1210`) | coerência com `graca_ate`/`retencao_ate` e com a trilha; não-objetivo "todo admin pode tudo" | A.4 |
| C-11 | força bruta e bloqueio de conta alheia (login do titular e do operador) | navegador → função, operador → painel | scrypt + bloqueio de 15 min após 5 falhas (`src/dominio/auth.mjs:379`, `src/dominio/admin.mjs:340`) | sem freio por IP; o IP nem é lido (`src/http/api.mjs:976`, `:1479` usam `socket.remoteAddress`, e o adaptador põe `socket = null` em `api/proxy.mjs:339`) | já conhecido B; o IP perdido vai ao A.8 |
| C-12 | sessão do titular cai sozinha depois de deploy ou escala | navegador → função | refresh no banco | `SEGREDO` por instância (`src/dominio/auth.mjs:43`) e cliente que não reage a 401 | **achado A1-02** |
| C-13 | sessão do titular cai sozinha a cada ~14 min de uso | navegador → função | detector de reuso de refresh (`src/dominio/auth.mjs:475`) | renovações concorrentes do próprio cliente (`src/web/app.js:66-76`, `:159`) e `update` sem condição (`src/dominio/auth.mjs:496`) | **achado A1-03**; o lado servidor (corrida, dupla emissão) no A.7 |
| C-14 | ler o tráfego Vercel → Supabase | função → Postgres | TLS ligado | `rejectUnauthorized: false` em todas as conexões (`src/core/conexao.mjs:73`, `src/ferramentas/*.mjs`), sem ADR; o Supabase publica a CA | A.2 |
| C-15 | aprender a configuração do deploy sem credencial | navegador → função | só em estado quebrado | o 503 devolve ao visitante anônimo a lista de variáveis que faltam (`api/proxy.mjs`, `servir`, com `ErroDeConfiguracao`) | A.2 |
| C-16 | `Host` forjado muda o tenant resolvido | navegador → função | a borda sobrescreve `x-forwarded-host` (E-7, fumaça 3b) | confiança num comportamento de terceiro (`api/proxy.mjs:307-311`); fora da Vercel o adaptador aceitaria o header do cliente | A.2 |
| C-17 | suíte ou limpeza rodando contra produção | dev ↔ produção | ADR-0061 §2 (processo), filtro `tenant_teste-%` | nenhuma barreira em código: `limpar-schemas`, `migrar-frota`, `excluir-assinante` operam sobre qualquer `DATABASE_URL` | A.2 |
| C-18 | exportação leva credencial junto | navegador → função | só o dono do tenant exporta | `montarExportacao` lê `select *` de todas as tabelas (`src/core/backup.mjs:263`), incluindo `usuarios.senha_hash`, `senha_sal` e `sessoes` | A.8 |
| C-19 | dado pessoal a terceiro sem base declarada | app → Claude | IA é opt-in por configuração (`src/integracoes/ia.mjs`, `disponivel`) | imagem de comprovante sai para a Anthropic; transferência internacional e retenção do lado de lá | A.8 |
| C-20 | esgotar a função ou o Postgres grátis | navegador → função | corpo com teto (`src/http/rotas.mjs:491`, `:504`), pool `max 3` (`src/core/conexao.mjs`) | cache de tenants sem teto (aceito no ADR-0043 §4, medido no ADR-0045); upload de 32 MB e parsers de PDF/OFX sobre arquivo do cliente | A.9 |
| C-21 | duplicar dinheiro por reenvio do cliente | navegador → função | o cliente não repete POST sozinho (`src/web/app.js:131-135`) | rotas de criação sem chave de idempotência (`POST /api/transacoes`, `/api/importar/confirmar`, `/api/parcelamentos`) | A.7 |
| C-22 | cota do plano furada por concorrência | navegador → função | `count()` antes do insert (`src/http/rotas.mjs:780`) | sem trava | já conhecido C; A.4/A.7 |
| C-23 | regressão de segurança nas mudanças da Fase T (criar operador, definir estado) e do adaptador | todas | portões da suíte | revisão de diff ainda não feita sobre `4e0a60b`, `7b1afe8`, `9d6cba8` e as mudanças de `api/proxy.mjs` | A.10 |

## Achados

### A1-01: um pagamento novo com o e-mail de um assinante existente religa a cobrança dele a outro cliente do Stripe
- **Skill de origem:** security-threat-model
- **Onde:** `src/cobranca.mjs:93-95` (ramo do e-mail em `acharAssinante`) e `src/core/assinantes.mjs:351-352` (sobrescrita dos ids)
- **Severidade:** Alta
- **Cenário de falha:** o assinante V (tenant `tV`, e-mail `v@x`, `cus_V`/`sub_V`, `ativa`) paga normalmente. Alguém (um atacante, ou o próprio V ao comprar duas vezes por engano) conclui o Payment Link digitando `v@x`. O Stripe emite `checkout.session.completed` com `customer: cus_NOVO`, `subscription: sub_NOVO`, `customer_details.email: v@x`. `acharAssinante` não acha `sub_NOVO` nem `cus_NOVO`, cai no e-mail e devolve V; `definirEstado` grava `stripe_customer_id = cus_NOVO` e `stripe_subscription_id = sub_NOVO` na linha de V (o `coalesce` só preserva o antigo quando o novo é nulo). A partir daí: (1) o `invoice.payment_failed` ou o `customer.subscription.deleted` de `sub_NOVO` casa por assinatura e põe V em `inadimplente` e depois `cancelada`, com 402 no app e `retencao_ate` correndo; (2) os eventos `customer.subscription.*` de `sub_V`, que não trazem e-mail, deixam de casar e são gravados como "nenhum assinante casou"; (3) o portal de cobrança de V passa a abrir o cliente `cus_NOVO` (`src/http/api.mjs:647`). V só volta quando uma fatura dele (que traz `customer_email`) religar os ids; num plano anual, a janela passa dos 90 dias da retenção.
- **Prova:** os três eventos do cenário, passados pela função pura `interpretarEvento`:
  ```
  node -e "import('./src/integracoes/stripe.mjs').then(({interpretarEvento})=>{...})"
  {"tipo":"checkout.session.completed","aplicar":true,"estado":"ativa","customerId":"cus_ATACANTE","subscriptionId":"sub_ATACANTE","email":"vitima@exemplo.com"}
  {"tipo":"invoice.payment_failed","aplicar":true,"estado":"inadimplente","customerId":"cus_ATACANTE","subscriptionId":"sub_ATACANTE","email":"vitima@exemplo.com"}
  {"tipo":"customer.subscription.deleted","aplicar":true,"estado":"cancelada","customerId":"cus_ATACANTE","subscriptionId":"sub_ATACANTE","email":null}
  ```
  E o caminho no banco, por leitura:
  ```js
  // src/cobranca.mjs:93-95
  if (intencao.email) {
    const porEmail = await assinantes.porEmail(db, intencao.email);
    if (porEmail) return porEmail;
  // src/core/assinantes.mjs:351-352
  stripe_customer_id = coalesce($4, stripe_customer_id),
  stripe_subscription_id = coalesce($5, stripe_subscription_id),
  ```
  O teste mais próximo (`tests/cobranca.test.mjs:399`, "com e-mail de UM e cliente de OUTRO, quem manda é o cliente") cobre o cliente **conhecido**; o cliente **novo** com e-mail de assinante já vinculado não tem caso. O ADR-0042 §3 registra que "nenhuma fixture punha dois ramos apontando para assinantes diferentes".
- **Correção proposta:** no ramo do e-mail, aceitar o casamento só se o assinante achado ainda não tem `stripe_customer_id`, ou se ele é o mesmo do evento; caso contrário, não aplicar e gravar em `stripe_eventos.motivo` "e-mail casou com assinante já vinculado a outro cliente", para o operador resolver. Um caso novo em `tests/cobranca.test.mjs` com `cus_NOVO` e o e-mail de um assinante vinculado.
- **Conflita com ADR?** não. O ADR-0042 fixa a ordem assinatura → cliente → e-mail e o ADR-0043 §4 aceita que "o Stripe é autoridade sobre pagamento"; aqui o Stripe está certo (houve dois clientes), e o erro é do app ao fundir os dois. ⚠️ Exposição hoje: nenhuma no deploy de um assinante (sem entitlement); vale no modo multi-assinante com Stripe live, que é o alvo do produto.
- **Status:** aberto

### A1-02: o segredo do access token é sorteado por instância da função, e um token de uma instância vale 401 na outra
- **Skill de origem:** security-threat-model
- **Onde:** `src/dominio/auth.mjs:43`; o cliente em `src/web/app.js:66-67` e `src/web/app.js:305-308`
- **Severidade:** Média
- **Cenário de falha:** o titular entra; o access (15 min) é assinado com o `SEGREDO` da instância I1. Um deploy novo, a reciclagem por ociosidade ou a escala da Vercel faz a próxima requisição cair na instância I2, que sorteou outro `SEGREDO`. `verificarAccess` devolve `null`, a rota responde 401 "sessão expirada", e o cliente não renova: `garantirAcesso` só olha o relógio local, que diz que o token ainda vale. A tela mostra "Sua sessão expirou ou é inválida. Faça login novamente." até o access vencer pelo relógio (até 14 min) ou o titular recarregar a página. Uma escrita feita nessa janela falha. O ADR-0038 aceitou "reiniciar invalida os access vivos" com a premissa de que "o cliente renova com o refresh ... o usuário não vê nada"; na Vercel, reiniciar é cada partida fria, e o cliente não renova em 401.
- **Prova:** dois processos Node, como duas instâncias:
  ```
  $ T=$(node -e "...emitirAccess({usuario_id:1,...},{tenant:'t0123...'}).token")
  $ node -e "...verificarAccess(T,{tenant:'t0123...'})"   → outra instância: null
  $ node -e "...emitir e verificar no mesmo processo"      → mesma instância: true
  ```
  ```js
  // src/dominio/auth.mjs:43
  const SEGREDO = crypto.randomBytes(64);
  // src/web/app.js:67
  if (acesso && Date.now() < expiraEm - 60_000) return true;
  ```
  O E-9 da Fase S já mediu duas instâncias vivas servindo o mesmo alias ("a primeira requisição ainda pode cair na instância quente do deploy ANTIGO").
- **Correção proposta:** o mínimo é do lado do cliente: em 401 de uma rota que não seja de auth, tentar **um** `POST /api/auth/refresh` e, só para `GET`, repetir a chamada; `POST` volta o erro para a tela, preservando a regra do ADR-0038 de não repetir mutação. A alternativa de servidor (segredo vindo de variável de ambiente, com rotação) muda a decisão do ADR-0038 e é do dono.
- **Conflita com ADR?** parcialmente, ADR-0038: a decisão de guardar o segredo só em memória fica de pé com a correção de cliente; a premissa "o usuário não vê nada" é a que não vale mais desde o ADR-0060.
- **Status:** aberto

### A1-03: o cliente dispara renovações de refresh concorrentes com o mesmo cookie, e o detector de reuso derruba a sessão do próprio dono
- **Skill de origem:** security-threat-model
- **Onde:** `src/web/app.js:66-76` (`garantirAcesso` sem voo único) e `src/web/app.js:159` (`recarregarBase` com `Promise.all`), contra `src/dominio/auth.mjs:475-487` (reuso revoga a família) e `src/dominio/auth.mjs:496` (`update ... where sessao_id = $2`, sem `and usado_em is null`)
- **Severidade:** Média
- **Cenário de falha:** passados ~14 min desde a última renovação, o titular salva um lançamento. `atualizar()` (`src/web/app.js:289-290`) chama `recarregarBase`, que faz três `api()` em paralelo; as três passam por `garantirAcesso`, as três veem o token no último minuto, e saem três `POST /api/auth/refresh` com o mesmo `yf_refresh`. Processadas em série, a primeira marca `usado_em` e emite um refresh novo; a segunda lê `usado_em` preenchido, cai no ramo de reuso, **revoga a família inteira** (inclusive o refresh que a primeira acabou de emitir) e responde 401; no cliente, o `catch` de `garantirAcesso` faz `definirAcesso(null)` e apaga também o access bom que a primeira devolveu. O titular vê erro, recarrega, o cookie está revogado, e ele volta à tela de login. Processadas intercaladas, as leituras das duas vêm antes do `update` e o servidor emite **dois** refresh válidos da mesma família, que é a situação que o detector existe para impedir. A tela do painel (`src/web/telas.js:133`, quatro chamadas) tem o mesmo padrão.
- **Prova:** por leitura, com as linhas conferidas:
  ```js
  // src/web/app.js:159   const [c, cat, est] = await Promise.all([ api(...), api(...), api(...) ]);
  // src/web/app.js:137   if (exigeLogin) await garantirAcesso();
  // src/web/app.js:67    if (acesso && Date.now() < expiraEm - 60_000) return true;   // sem promessa compartilhada
  // src/web/app.js:72-74 } catch { definirAcesso(null); return false; }
  // src/dominio/auth.mjs:475  if (s.usado_em || s.revogada_em) { ... update sessoes set revogada_em ... where familia = $2 ...
  // src/dominio/auth.mjs:496  await db.executar('update sessoes set usado_em = $1 where sessao_id = $2', ...)
  ```
  Nenhuma ocorrência de "encerrada por segurança", "deslogado" ou equivalente em `docs/`: o sintoma não está registrado como conhecido.
- **Correção proposta:** no cliente, voo único em `garantirAcesso` (guardar a promessa da renovação em curso e devolvê-la às chamadas concorrentes). No servidor, tornar a troca atômica: `update sessoes set usado_em = $1 where sessao_id = $2 and usado_em is null and revogada_em is null returning sessao_id`, e tratar zero linhas como reuso. As duas metades são independentes; a do cliente sozinha já elimina o logout espúrio.
- **Conflita com ADR?** não. O ADR-0038 define a rotação e a revogação da família; a correção preserva as duas.
- **Status:** aberto

## Já conhecido (não conta como achado novo)
- **qa-postgres A:** `Banco` com `#cliente` como estado da instância, compartilhado por assinante entre requisições concorrentes. Toca C-04 e o lado servidor do A1-03 (as três renovações concorrentes batem exatamente nesse `Banco`, então um terceiro desfecho possível é o 500 do achado A). `docs/qa-relatorio-estresse-postgres.md` §3.
- **qa-postgres B:** sem freio por IP em `/api/auth/login`. Toca C-11; o mesmo vale para `/api/admin/login`, e o bloqueio por conta permite a qualquer um trancar a conta de outro por 15 min. O fato novo aqui é só a causa raiz de "por IP" ser inviável hoje: o IP não é lido (`api/proxy.mjs:339`).
- **qa-postgres C:** cota do plano por `count()` sem trava. C-22.
- **ADR-0043 §4:** cache de bancos abertos sem teto (medido no ADR-0045 §4); quem tem o token vê tudo do assinante; o Stripe é autoridade.
- **ADR-0065:** schema inexistente resolvendo em `util` (B-4, corrigido). Ponto de partida do A.3.
- **E-7 da Fase S:** a confiança em `x-forwarded-host` depende da borda (fumaça 3b). C-16.
- **E-9 da Fase S:** duas instâncias servindo o mesmo alias. É a condição que torna o A1-02 real, não o mesmo defeito.
- **Não-objetivos:** papéis dentro do assinante, todo admin pode tudo, painel não toca o Stripe, sem agendador no processo. Não viraram achado.

## Verificado e correto
- Token vinculado ao tenant, e token sem `ten` recusado em tenant: `src/dominio/auth.mjs:189-190`, chamado com o tenant resolvido em `src/http/rotas.mjs:876`.
- `alg` do cabeçalho ignorado e comparação em tempo constante no access: `src/dominio/auth.mjs` (`verificarAccess`).
- Cookie de refresh `HttpOnly`, `SameSite=Strict`, `Path=/api/auth`, sem `Domain` (host-only por subdomínio): `src/http/seguranca.mjs:119-128`.
- `Sec-Fetch-Site` diferente de `same-origin`/`none` recusado antes de qualquer rota: `src/http/seguranca.mjs:234`.
- Subdomínio de um rótulo só e na forma do tenant: `src/http/tenants.mjs:94-103`.
- Webhook do Stripe: HMAC sobre o corpo cru, janela de 300 s, vários segredos, `evt_` por forma, PK como idempotência: `src/integracoes/stripe.mjs:147`, `:172`, `:250`, `src/cobranca.mjs:143`, `:207`.
- Webhook do Telegram: `secret_token` em tempo constante, 404 no multi-assinante, `update_id` reservado antes de qualquer efeito, remetente fixo: `src/http/api.mjs:895`, `:914`, `src/dominio/assistente.mjs:451`, `:475`.
- Criar operador: senha sorteada de 144 bits, não aceita senha no corpo, trilha na mesma transação: `src/dominio/admin.mjs:174`, `src/http/api.mjs:1035-1058`.
- Estado pelo operador não grava `eventoEm`, então o Stripe continua podendo sobrescrever: `src/http/api.mjs:1192-1210`.
- Exclusão pelo painel não fura a retenção (`forcar: false`) e grava a trilha antes do efeito: `src/http/api.mjs:1267-1282`.
- Identificadores do Stripe não saem na ficha do painel: `src/http/api.mjs:1425-1428`.
- `search_path` por `set_config` parametrizado e local à transação: `src/core/banco.mjs:148`.
- Nenhum `innerHTML` com dado da API no cliente, token do titular e do operador só em memória: `src/web/componentes.js:4`, `src/web/app.js:53`, `src/web/admin.js:33`.
- Deploy barra `dados/`, `backups/`, `*.sql.gz`, `tests/`, `infra/`, `docs/`, `.claude/`: `.vercelignore`.
- CSP estrita e cabeçalhos de segurança na borda: `vercel.json`.

## Não verificado
- **Comportamento real do Stripe no Payment Link** (se o e-mail pode ser digitado livremente em todo fluxo e se o Link autocompleta): assumido pela documentação pública do checkout hospedado, não medido; o conector é somente-leitura e o E-1 diz que não há Stripe nesta máquina.
- **Quantas instâncias a Vercel mantém para este projeto**: o A1-02 foi provado entre processos, e a condição de duas instâncias vem do E-9; a frequência em produção não foi medida.
- **O desfecho exato das renovações concorrentes no servidor** (revogação, dupla emissão ou 500 do achado A): depende do entrelaçamento; o banco está pausado e o briefing proíbe tocá-lo.
- **Parsers de OFX, CSV e PDF, e `multipart.mjs`**: não lidos em profundidade; ficam no A.9 e no A.4 (C-20).
- **`src/dominio/interpretar.mjs` e o fluxo completo da leitura do Claude até a confiança**: só a porta de entrada foi lida; fica no A.5 (C-08).
- **`servidor-hospedado.mjs` (caminho Docker do operador)**: lido só para confirmar que não usa o adaptador; o modelo de ameaça dele não foi feito.

## Calibração de criticidade para este app
| nível | o que conta aqui | exemplos |
|---|---|---|
| Crítica | dado de um assinante alcançado por outro; dinheiro criado ou perdido; ação sem autorização em escala | token de A aceito em B; `search_path` de A numa requisição de B; evento forjado ativando conta sem pagamento |
| Alta | um desses com uma condição a mais, ou indisponibilidade que tira o produto do cliente | A1-01 (pagar uma vez e saber o e-mail); operador desligado que continua operando; suíte rodando contra produção |
| Média | defeito real com impacto limitado ou recuperável | A1-02 e A1-03 (sessão perdida, recupera com login); config listada no 503; TLS sem verificação de cadeia |
| Baixa | defeito barato sem efeito de segurança ou dinheiro | mensagem de erro técnica no chat do próprio dono |

## Caminhos de foco para os próximos passos
| caminho | por quê | ligados a |
|---|---|---|
| `src/cobranca.mjs`, `src/core/assinantes.mjs` (`definirEstado`) | vínculo de cobrança por e-mail e ordem de eventos | A1-01, C-01, C-06 |
| `src/dominio/auth.mjs` (`renovar`, `registrar_`, `SEGREDO`) | corrida de refresh, cadastro concorrente, segredo por instância | A1-02, A1-03, C-02 |
| `src/web/app.js` (`garantirAcesso`, `recarregarBase`) | disparo concorrente e ausência de recuperação em 401 | A1-02, A1-03 |
| `src/http/seguranca.mjs` (`origemPermitida`, `avaliar`) | uma só defesa real entre subdomínios | C-05 |
| `src/http/tenants.mjs`, `src/core/banco.mjs`, `src/core/esquemas.mjs` | resolução de schema e estado compartilhado | C-03, C-04 |
| `src/http/api.mjs:971-1310` e `src/dominio/admin.mjs` | poderes do operador sem desativação | C-09, C-10 |
| `src/dominio/assistente.mjs`, `src/dominio/entrada.mjs`, `src/integracoes/ia.mjs` | saída do modelo decidindo lançamento automático | C-07, C-08 |
| `src/core/conexao.mjs`, `src/ferramentas/` | TLS sem cadeia, ferramentas sem trava de ambiente | C-14, C-17 |
| `src/core/backup.mjs` (`montarExportacao`) | credenciais dentro da exportação | C-18 |
| `api/proxy.mjs` | `Host`, IP perdido, 503 com configuração | C-11, C-15, C-16 |

## Checklist de qualidade
- Todas as superfícies descobertas estão na tabela de entrada, e cada uma aparece em ao menos um caminho de abuso.
- Cada fronteira de confiança aparece em ao menos um caminho: navegador → função (C-02, C-11 a C-13, C-20 a C-22), Stripe → webhook (C-06), comprador → registro (C-01), Telegram → webhook (C-07), app → Claude (C-08, C-19), operador → painel (C-09, C-10), titular A ↔ B (C-03 a C-05), dev ↔ produção (C-17).
- Runtime separado de CI/dev: `tests/`, `infra/` e `docs/` estão fora do deploy e fora do modelo, exceto como origem de engano de ambiente (C-17).
- Premissas explícitas e perguntas abertas registradas; a validação com o dono, que a skill pede, não aconteceu (passo delegado), e isso está dito no Método.
- Nenhum segredo, e-mail real, hash ou `DATABASE_URL` neste relatório; os e-mails e ids das provas são sintéticos.
