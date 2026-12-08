# Administração da plataforma

> Painel de operação do modo **hospedado**. Ele não existe no app local: lá
> `criarApp` recebe `registro = null` (`src/app.mjs`), não há registro de
> assinantes para administrar, e toda rota abaixo responde **404**.
>
> ⚠️ **Num processo de um assinante só, o painel FUNCIONA.** Esta linha já disse
> o contrário, e estava errada desde a migração para Postgres (Fase O):
> `api/proxy.mjs` abre o schema do registro **sempre**, mesmo sem
> multi-assinante, porque é ele que o webhook do Stripe escreve — e a cobrança
> existe nos dois modos. O que `YF_DOMINIO_ASSINANTES` liga é a resolução por
> `Host`, não o registro. Medido em 28/08/2026 contra `yfinnance.vercel.app`,
> que roda com `YF_ASSINANTE=preview`: `/admin` responde 200 e o login entra.
>
> O que decide o 404 é `ctx.registro` estar vazio (`exigirRegistro`, em
> `src/http/api.mjs`) — não a contagem de assinantes.

Endereço: **`/admin`**, no **domínio raiz** (nunca no subdomínio de um cliente).
API: **`/api/admin/…`**. Decisão: **ADR-0057**. Suíte: `tests/admin.test.mjs`.

### Uso da plataforma

A aba **Uso** combina indicadores, logins por dia, composição de vínculos do
Telegram, ranking, logins recentes e relatório por conta. Todos usam o mesmo
recorte de 7, 14 ou 30 dias, no horário de São Paulo, além dos filtros de
e-mail, atividade no período e vínculo atual com o bot. Entradas
bem-sucedidas e a primeira sessão após o cadastro contam como login.
Renovações, senhas incorretas e sessões de operadores ficam fora da contagem.

O painel mostra quando a coleta começou e marca os dias sem histórico.
Dias com cobertura e sem eventos aparecem como zero. Uma falha na gravação
auxiliar pode deixar lacunas. A etiqueta **Acesso legado** indica o carimbo
anterior, que também pode representar uma confirmação de senha.

O relatório mostra o e-mail do titular do registro e permite ordenar por
atividade, último login no período ou e-mail. Lançamentos são o total atual do
livro da conta. A consulta lê até 10 schemas de assinante por página.
A composição de Telegram usa vínculos confirmados para o bot configurado.

A consulta e o CSV exigem sessão de operador. A busca segue no corpo do
`POST /api/admin/uso/consulta`. O CSV de atividade abrange todas as contas do
recorte, até 5.000 por exportação, e evita fórmulas em células de texto. Ele
contém e-mail, logins no período, último login observado e estado do vínculo.
Os arquivos são baixados no navegador. A exclusão da conta remove seus
eventos de login do registro.

Em cada ambiente, prepare um resguardo do registro e aplique
`registro/013-uso-logins.sql` com o provisionador do próprio banco pelo executor
com resguardo (`npm run migrar:frota`). Coordene a aplicação e a promoção da
mesma revisão conforme o [roteiro de recuperação](OPERACAO-RECUPERACAO.md).
O candidato a rollback precisa conter as migrations aplicadas. A rotina global
`npm run retencao:varrer -- --aplicar` expurga eventos com mais de 30 dias e
mantém o último login observado por conta.

---

## 1. O modelo de permissão

Este app tem **duas identidades**, e elas não se encontram em lugar nenhum.

| | Titular | Operador |
|---|---|---|
| Quem é | dono de **um** assinante | quem opera a plataforma |
| Onde mora | `usuarios`, no `financas.db` **daquele** cliente | `admins`, no `assinantes.db` (o registro) |
| Credencial | JWT HS256 de 15 min, sem estado | 256 bits aleatórios, guardados como hash, 8 h |
| Revogação | só expirando | **imediata** — apagar a linha da sessão |
| Onde viaja | `Authorization: Bearer` + cookie de refresh | `Authorization: Bearer`, e nada mais |
| Alcança | as rotas do assinante dele | `/api/admin/…`, e nada mais |

**Não existe coluna ligando as duas.** A alternativa — um `papel = 'admin'` na
tabela `usuarios` — é mais barata e é a que abre o buraco: numa arquitetura em
que cada cliente tem o próprio arquivo de banco, o cliente é dono do arquivo que
guardaria o próprio papel. Qualquer caminho que um dia deixasse o titular
influenciar aquela coluna (uma importação, uma restauração de backup fornecido
por ele) promoveria um cliente a operador de **todos** os clientes. Tabelas
separadas fecham a família inteira por construção.

### O que garante a separação, em ordem de execução

1. **`rotas.mjs` não chama `identificar()`** nas rotas de `/api/admin/`. O access
   token do titular não é sequer olhado ali;
2. o **middleware de admin** exige uma sessão viva em `admin_sessoes`, conferida
   contra o registro em **toda** requisição. Falhou → **401**, nunca 403: 403
   confirmaria a quem sonda que ele apresentou algo reconhecido;
3. um token de titular apresentado no painel não casa com nenhuma linha de
   `admin_sessoes`; um token de admin apresentado numa rota de dados não tem
   assinatura HMAC e `verificarAccess` o recusa antes de olhar o conteúdo.

`tests/admin.test.mjs` mede o recíproco: para **toda** rota de admin declarada,
com token de titular válido, nos **dois** endereços (domínio raiz e subdomínio
do próprio titular), a resposta é 401.

### O que o prefixo `/api/admin/` NÃO afrouxa

Ele **troca** a credencial exigida por uma mais estreita; não dispensa nada.

| Camada | Vale no painel? |
|---|---|
| `Origin` em mutação (anti-CSRF) | **sim** — não entrou em `SEM_ORIGEM` |
| allowlist do `Host` | **sim** |
| credencial | **sim**, e é outra — não entrou em `SEM_TOKEN` |
| entitlement (`402`) | **sim, no subdomínio de um assinante.** O painel abre no domínio raiz; num subdomínio a resolução e a assinatura são conferidas normalmente, e um cliente cancelado leva 402 antes de o middleware existir |

---

## 2. Bootstrap do primeiro administrador

O painel **não** tem "primeiro acesso cria a conta". Esse desenho entrega a
plataforma a quem chegar primeiro — é o mesmo raciocínio que fechou a janela de
provisionamento do modo hospedado (ADR-0040 §2).

O primeiro operador nasce de **duas variáveis de ambiente**, aplicadas na subida
de `servidor-hospedado.mjs`.

```bash
# 1. gere o hash — a senha morre no processo desta ferramenta
npm run admin:senha -- "uma senha longa de verdade"
# ADMIN_SENHA_HASH=scrypt:16384:8:1:64$<sal>$<hash>

# 2. declare as DUAS no ambiente do host (ou no .env)
ADMIN_EMAIL=operador@suaempresa.com
ADMIN_SENHA_HASH=scrypt:16384:8:1:64$<sal>$<hash>

# 3. reinicie. O log diz: "administrador inicial criado: #1"
```

⚠️ O `--` do `npm run` **não é decorativo**: sem ele um argumento que comece com
`-` é engolido pelo npm antes de chegar ao script (`tests/npm-run.test.mjs`).

### As três propriedades do bootstrap

- **Nunca senha em texto puro.** `ADMIN_SENHA_HASH` carrega o resultado de
  `scrypt` com sal próprio — o mesmo esquema da migration `012-autenticacao.sql`,
  reusado por importação e não copiado (`derivar`/`lerParams` saem de
  `dominio/auth.mjs`). Uma senha crua na variável é **recusada**: ela não tem a
  forma `params$sal$hash`;
- **idempotente das duas pontas.** Sem as variáveis, não faz nada e o painel não
  abre para ninguém (falha fechado). Com um administrador já cadastrado, **não
  faz nada** — não promove, não reativa, não reescreve senha. Um bootstrap que
  sobrescreve é uma porta dos fundos permanente para quem controla o ambiente, e
  desfaria em silêncio uma troca de senha feita pelo painel;
- **metade da configuração é erro, não "quase pronto".** Declarar só uma das duas
  **derruba a subida** com código de saída **9**. Silenciar deixaria alguém
  convencido de que o painel está protegido por uma senha que nunca existiu.

### Perdi a senha do único operador

Não há recuperação automática, e é de propósito. O caminho é manual, e exige
acesso ao banco:

⚠️ O comando que estava aqui era `sqlite3` sobre `$YF_DIR_DADOS/assinantes.db`,
e ele morreu na migração para Postgres (Fase O): não há arquivo, e os operadores
vivem em `registro.admins`. O caminho hoje é SQL contra o banco:

```sql
delete from registro.admins where email = 'operador@…';
-- declare ADMIN_EMAIL/ADMIN_SENHA_HASH de novo e reinicie: o bootstrap
-- recria o PRIMEIRO operador quando a tabela fica vazia
```

Com **outro** operador de pé, isso deixou de ser o único caminho: o painel cria
operador (§4), e a senha do perdido simplesmente deixa de importar.

---

## 3. Variáveis de ambiente novas

| Variável | Obrigatória? | O que é |
|---|---|---|
| `ADMIN_EMAIL` | não, mas **junto com** a outra | e-mail do primeiro operador |
| `ADMIN_SENHA_HASH` | não, mas **junto com** a outra | `scrypt:N:r:p:keylen$sal$hash`, gerado por `npm run admin:senha` |

Sem as duas, o app sobe normalmente e o painel fica **fechado para todos** — o
log da subida avisa. Com uma só, o app **não sobe** (exit 9).

---

## 4. As rotas

Todas exigem sessão de admin, exceto `POST /api/admin/login`. Mutação exige
`Origin`.

| Método | Caminho | O que faz |
|---|---|---|
| `POST` | `/api/admin/login` | e-mail + senha → token de sessão (8 h). Freio de 5 tentativas, bloqueio de 15 min |
| `POST` | `/api/admin/logout` | revoga a sessão **agora** |
| `GET` | `/api/admin/eu` | quem está operando |
| `GET` | `/api/admin/admins` | os operadores do painel |
| `POST` | `/api/admin/admins` | `{ email, nome, chave_idempotencia }` → cria operador. **A senha é sorteada** uma vez por intenção; reenvio do mesmo autor/chave/corpo repete a resposta original |
| `GET` | `/api/admin/planos` | catálogo de planos, estados e ações de licença |
| `GET` | `/api/admin/assinantes` | lista: `?busca=&estado=&plano=&pagina=&tamanho=` |
| `GET` | `/api/admin/assinantes/:tenant` | ficha: plano, licença, datas, **uso** e a trilha da conta |
| `PUT` | `/api/admin/assinantes/:tenant/plano` | `{ plano, motivo }` — efeito imediato nos limites |
| `PUT` | `/api/admin/assinantes/:tenant/licenca` | `{ acao: conceder\|estender\|renovar\|revogar, dias, motivo }` |
| `POST` | `/api/admin/assinantes/:tenant/suspender` | `{ motivo }` — obrigatório |
| `POST` | `/api/admin/assinantes/:tenant/reativar` | `{ motivo }` |
| `PUT` | `/api/admin/assinantes/:tenant/estado` | `{ estado, motivo }` — exceção declarada à regra do webhook, ver §5 |
| `DELETE` | `/api/admin/assinantes/:tenant` | `{ confirmacao, tenant, motivo }` — ver §6 |
| `GET` | `/api/admin/auditoria` | trilha: `?tenant=&acao=&admin_id=&desde=&limite=` |

**Busca** casa e-mail **ou** identificador, com `%` e `_` escapados. **Paginação**
tem teto de 200 por página, e o `total` é contado com o **mesmo filtro** da
página — um total da tabela inteira prometeria páginas que não existem.

**Uso** (`contas`, `transacoes`, `categorias`, `bytes`, `ultimo_acesso_em`) abre o
banco do cliente em **somente leitura**: uma abertura normal aplicaria migrations
e faria backup automático, ou seja, *ver a ficha de um cliente escreveria no
banco dele*. Quem pagou e nunca abriu o app não tem arquivo — a ficha responde
`disponivel: false` com o motivo, em vez de mostrar quatro zeros, que seria
indistinguível de "entrou e não usou". **Nenhum caminho de disco sai na
resposta** (ADR-0049 §1).

---

## 5. Planos, licença e suspensão — três coisas diferentes

O que decide o acesso são **quatro** perguntas independentes, nesta ordem
(`temAcesso`, em `core/assinantes.mjs`):

1. está **suspenso**? → não entra;
2. a **licença** venceu? → não entra;
3. o **estado da assinatura** (o que o Stripe disse) dá direito? → graça de 3 dias
   para `inadimplente`, `cancelada` e `pendente` não entram;
4. passou nas três → entra.

| Coisa | Quem escreve | Sobrevive a um evento do Stripe? |
|---|---|---|
| `estado`, `graca_ate`, `retencao_ate` | o webhook, **e o painel por exceção** (abaixo) | é ele que os escreve — **não** |
| `plano` | só o painel | **sim** |
| `licenca_inicio`, `licenca_fim` | só o painel | **sim** |
| `suspenso_em`, `suspensao_motivo` | só o painel | **sim** |

Essa separação é a razão de a suspensão ser **coluna própria** e não um estado
novo: o próximo `customer.subscription.updated` reescreve `estado`, e uma
suspensão que morasse ali seria desfeita em silêncio por um evento que ninguém
dispara à mão. `tests/admin.test.mjs` mede exatamente isso.

### Cortesia pelo painel

**Conceder acesso de cortesia** libera o app até o fim do prazo mesmo se a
assinatura estiver pendente. Durante uma cortesia, estender e renovar alteram
esse prazo. Revogar ou deixar o prazo vencer devolve a decisão de acesso às
regras de licença e assinatura. A suspensão continua prevalecendo. A ficha
e a auditoria mostram o prazo da cortesia.

### ⛔ A exceção: `PUT /api/admin/assinantes/:tenant/estado`

A regra acima pressupõe um Stripe **de pé**. Enquanto ele está em placeholder,
`pendente` é um beco sem saída: um assinante recém-criado nunca ganharia acesso,
e `reativar` não resolve — ela só limpa `suspenso_em`, que é outra coluna e outra
pergunta. Por isso o painel pode escrever `estado`.

**O que contém o estrago:** a rota **não** passa `eventoEm`. `ultimo_evento_em`
fica como estava, então o próximo evento **real** do Stripe não cai na guarda de
idempotência e sobrescreve o que o operador pôs. Ou seja — a mão do operador vale
**até** a cobrança falar, e nunca contra ela.

⚠️ Passar `eventoEm` ali inverteria isso e silenciaria o Stripe para sempre. É a
única linha daquela rota que não se pode mexer, e `tests/admin.test.mjs` monta a
armadilha (muda pelo painel, depois manda um evento) para provar que não está
armada.

### Planos e limites

| Plano | Contas | Lançamentos |
|---|---|---|
| `essencial` | 10 | 20.000 |
| `profissional` | 50 | 200.000 |
| `ilimitado` | — | — |

O **efeito é imediato** e não precisa de reinício: o limite é lido da linha do
registro que a resolução de subdomínio acabou de trazer, em toda requisição de
escrita do cliente. Um downgrade vale no próximo `POST` dele, e **não derruba a
sessão** — leitura continua funcionando; o que passa a falhar é a criação, com
**402** e o corpo dizendo `plano`, `limite` e `atual`.

### Licença

- `estender` soma dias ao fim **atual** (ou a agora, se já venceu);
- `renovar` **reconta** a partir de agora — é o que se quer depois de uma
  inadimplência longa;
- `revogar` põe o fim em agora. `licenca_fim = NULL` significa **sem prazo**, que
  é o oposto de revogado.

`licenca_inicio` nasce na primeira concessão e **não se mexe** depois: ele
responde "desde quando este cliente tem licença nossa?".

---

## 6. Exclusão pelo painel

Reusa `excluirAssinante` de `core/exclusao.mjs` — a mesma função da exclusão a
pedido do titular e da ferramenta de linha de comando. Não há segunda
implementação de "como um assinante desaparece".

Três barreiras, além da sessão e do `Origin`:

1. a frase **do operador**, `APAGAR A CONTA DESTE ASSINANTE` — diferente da do
   titular (`APAGAR MINHA CONTA`), e a diferença é o ponto: um operador que
   digita a frase do titular está afirmando algo falso;
2. o `tenant` **ecoado no corpo**, conferido contra a URL. Faz um `curl` copiado
   de outra sessão falhar em vez de apagar a conta errada;
3. a **retenção de 90 dias** (ADR-0041 §5) é respeitada — `forcar: false`. Quem
   cancelou ontem recebe **409**. Os 90 dias existem para o titular exportar, e o
   operador não é dono desse prazo.

A trilha é gravada **antes** do efeito: depois, a linha do assinante já não
existe para ser descrita. Se a exclusão falhar no meio, sobra uma linha de trilha
para uma exclusão que não aconteceu — visível e corrigível. O contrário (dado de
cliente apagado sem registro de quem mandou) não tem conserto.

---

## 7. A trilha de auditoria

Tabela `admin_auditoria`, no registro. Cada linha responde **quem, o quê, sobre
quem, quando e o antes → depois**.

- gravada na **mesma transação** do efeito (`comTrilha`, em `http/api.mjs`).
  Fora dela existiria a janela em que o plano mudou e a trilha não sabe, e essa
  janela não se recupera — não há segunda fonte;
- **append-only por ausência de código**: nada em `src/` faz `UPDATE` ou `DELETE`
  nessa tabela, e `tests/admin.test.mjs` afirma isso por varredura estática
  (SQLite não sabe declarar append-only);
- **sem chave estrangeira** para `assinantes`: apagar um assinante não pode
  apagar o registro de quem mandou apagá-lo;
- guarda o **`tenant`**, nunca o e-mail do cliente — mesma regra de
  `core/tenant.mjs`. O e-mail do **operador** é copiado junto, para que a linha
  de um admin removido não vire um número sem dono.

Por que ela não vive no `audit_log` do cliente: aquele banco é do cliente (entra
no backup e na exportação dele — regra 11 do README), e uma ação sobre um
assinante cujo banco ainda não nasceu não teria onde ser gravada.

---

## 8. O que ficou de fora — declarado, não esquecido

### O Stripe **não é tocado** por nenhuma rota deste painel

Nenhuma chamada de rede sai daqui. Trocar o plano no painel muda o que **este
app** aplica; a assinatura no Stripe continua exatamente como estava. **Isso é
uma divergência real**, e ela aparece em três lugares para não ser descoberta
por acidente: no corpo da resposta (`stripe_nao_alterado: true`), na tela do
modal de troca de plano, e aqui.

Quem faz um upgrade pelo painel **tem de ajustar a assinatura no Dashboard do
Stripe também**. O ponto de integração é `integracoes/stripe.mjs`; ligá-lo exige
decidir prorrateio, ciclo de cobrança e nota fiscal — nada disso cabe num efeito
colateral de um `PUT`.

### O limite de `transacoes` é publicado e **não é aplicado**

`PLANOS` publica dois limites; `LIMITES_POR_ROTA` aplica **um** (`contas`, em
`POST /api/contas`). Aplicar o de lançamentos exigiria um `count(*)` a cada
lançamento importado, no caminho de uma importação de milhares de linhas.

O portão dessa diferença é o caso `LIMITE: o inventário do que é REALMENTE
aplicado` — no dia em que o segundo for aplicado, ele reprova, e a reprovação é o
pedido de uma decisão.

### Outros não-objetivos desta entrega

- **criar assinante pelo painel** — quem cria é o webhook do Stripe, e continua
  sendo. Uma segunda porta daria duas versões de "como um assinante nasce";
- **trocar a senha de um operador pelo painel**. Continua fora: `admins.mjs` não
  tem `trocarSenha`, e quem perde a senha é recriado como operador novo, e o antigo é desativado por `POST /api/admin/admins/:id/desativar` (AUD-013), que fecha o login dele e revoga as sessões abertas;
- ~~**criar o segundo operador**~~ — **existe desde a Fase T**, em
  `POST /api/admin/admins`. A senha é sorteada pelo servidor e mostrada uma vez;
  o cadastro guarda o hash e a resposta inicial fica cifrada no ledger de
  idempotência. A mesma intenção pode repetir essa resposta ao mesmo autor
  após uma falha de rede; listagem e ficha nunca devolvem a senha. A chave é
  obrigatória (8–100 letras ASCII, dígitos, hífen ou sublinhado), escopada por
  operador autor/operação. Mesmo autor e chave com outro corpo recebem 409.
  Não há expiração automática do ledger nem rota geral de recuperação de senha;
- **níveis de permissão entre operadores** (leitura vs. escrita). Todo admin pode
  tudo. É o mesmo não-objetivo dos papéis dentro de um assinante, no ADR-0056 §2;
- **interface** — além da suíte da API, a execução de 07/12/2026 acrescentou
  `infra/validar-navegador-local.mjs`: login real, criação com resposta perdida
  após commit, replay, senha recuperada funcional, desativação/revogação e logout,
  em desktop/celular e nos dois temas. São dados sintéticos em HTTPS local;
  não equivalem a uma publicação hospedada.
