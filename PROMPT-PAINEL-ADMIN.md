# ORDEM DE SERVIÇO — o painel `/admin`: consertar o login e refatorar a página

> Você está entrando **sem contexto nenhum** deste projeto. Este documento é
> tudo o que você precisa para começar, e ele foi escrito depois de uma sessão
> de diagnóstico — a evidência do §2 foi **medida**, não suposta.
>
> ⛔ **Leia o §7 antes de escrever a primeira linha de código.** Este
> repositório tem convenções fortes e caras de violar.

---

## 1. O que é este projeto

**yFinnance** — controle financeiro pessoal entregue como SaaS hospedado.

| | |
|---|---|
| repositório | `C:\financas` (Windows, PowerShell + Git Bash disponíveis) |
| runtime | Node 22+, ESM (`type: module`) |
| dependências de NPM | **uma**: `pg`. Não acrescente nenhuma |
| banco | Postgres no Supabase, **um schema por assinante** |
| hospedagem | Vercel: a interface é estática (`src/web/`) e a API inteira é **uma função** (`api/proxy.mjs`) |
| front-end | **JavaScript puro**, sem framework, sem build step. `src/web/*.js` são módulos ES servidos crus |
| idioma | tudo em português — código, comentários, commits, documentação |

O código é **densamente comentado de propósito**, e os comentários registram
decisões e defeitos passados. Eles não são ruído: são a memória do projeto.
Leia os do arquivo que você for tocar antes de tocá-lo.

**Endereços vivos:**

| ambiente | URL | estado |
|---|---|---|
| produção | https://yfinnance.vercel.app | ✅ no ar, publicado em 28/08/2026 |
| preview | https://yfinnance-preview.vercel.app | ✅ no ar, mesmo banco |

Os dois servem **o mesmo** banco e o mesmo assinante (`YF_ASSINANTE=preview`).

---

## 2. ⛔ O DEFEITO, medido em 28/08/2026 contra produção

### O sintoma

**O formulário de login do painel `/admin` é inerte.** Preencher e-mail e senha
e submeter — por clique no botão ou por `Enter` no campo de senha — **não produz
requisição nenhuma**. A tela não muda, e nenhuma mensagem de erro aparece.

### A reprodução, passo a passo

1. abrir https://yfinnance.vercel.app/admin num navegador
2. preencher `ymsou25@gmail.com` / `a2RBDnn6WYTFzBjDYni4hqVT`
3. clicar em **Entrar** (ou apertar `Enter` no campo de senha)
4. observar a aba de rede

### O que foi observado

```
POST /api/admin/login   →  NUNCA APARECE na aba de rede
```

Requisições que a página `/admin` **realmente** fez ao carregar:

```
GET  /admin                 200
GET  /admin.js              200
GET  /componentes.js        200
GET  /estilo.css            200
GET  /fontes.css            200
GET  /anim.js  /som.js  /agregar.js          200
GET  /vendor/motion.js  /vendor/gsap.js
     /vendor/anime.js   /vendor/three.core.min.js   200
POST /api/auth/refresh      401     ← ⚠️ ver §2.1
```

Console: **um** erro, e é o 401 do `refresh` acima. Nada mais.

Estado do DOM no instante da falha, medido por script na página:

```json
{ "formEncontrado": true, "botaoDentroDoForm": true,
  "formClasses": "entrar__caixa",
  "inputs": [ {"name":"email","type":"text","temValor":true},
              {"name":"senha","type":"password","temValor":true} ],
  "erroVisivel": "" }
```

⚠️ **`erroVisivel` vazio é o dado mais informativo daí.** O `catch` do
`entrar()` escreve a mensagem do servidor em `.campo__erro`. Ele está vazio —
então ou `entrar()` **nunca correu**, ou ele está **pendurado num `await`** que
nunca resolve. Não é "a senha está errada" e não é "o servidor recusou".

### 2.1 O segundo achado: código de titular rodando no painel

A página `/admin` dispara `POST /api/auth/refresh` — que é o fluxo de
autenticação do **titular** (o cliente final), não do **operador**. As duas
identidades são separadas por construção neste app (ver `docs/admin.md` §1), e
o painel não deveria tocar nesse caminho. Ela também carrega **quatro** bibliotecas
de animação (`motion`, `gsap`, `anime`, `three.core`) mais `som.js` e
`agregar.js` — para uma tela que é um formulário e uma tabela.

Isto **não é** necessariamente a causa do §2. Trate como achado separado, e
como o principal material do trabalho de refatoração.

### O que JÁ FOI DESCARTADO — não repita este caminho

| hipótese | como foi descartada |
|---|---|
| **o backend está quebrado** | ❌ `curl -X POST https://yfinnance.vercel.app/api/admin/login` com essas credenciais responde **HTTP 200** com `token` e `expira_em`. A API está perfeita |
| **a credencial está errada** | ❌ mesma prova acima |
| **a senha/e-mail não chegam ao handler** | ❌ os dois `input` têm valor no instante do submit (medido) |
| **CSP bloqueando handler inline** | ❌ `el()` em `src/web/componentes.js:19` usa `addEventListener`, não atributo inline. Não há handler inline em lugar nenhum |
| **`/admin` ou `/admin.js` não carregam** | ❌ os dois respondem 200 |
| **o botão está fora do `<form>`** | ❌ medido: está dentro |

**Você começa daqui.** Não refaça o que está na tabela acima.

---

## 3. Credenciais e como falar com o app

**Operador (admin):**

```
e-mail: ymsou25@gmail.com
senha:  a2RBDnn6WYTFzBjDYni4hqVT
```

⚠️ Não existe rota para trocar a senha de admin — o painel não expõe uma e
`src/dominio/admin.mjs` não tem `trocarSenha`. Se precisar de outra, ela se
grava por script, com `formatarHash` + `criar` do próprio módulo.

**Prova de que a API responde** (use para separar front-end de back-end a
qualquer momento):

```bash
curl -s -X POST https://yfinnance.vercel.app/api/admin/login -H "content-type: application/json" -H "origin: https://yfinnance.vercel.app" -d '{"email":"ymsou25@gmail.com","senha":"a2RBDnn6WYTFzBjDYni4hqVT"}'
```

**Publicar:** `vercel deploy --prod` (a CLI já está instalada e o projeto já
está vinculado). O dono **autorizou** deploys de produção para este trabalho —
`yfinnance.vercel.app` é o endereço que ele usa. Não há build step: o deploy
leva 8 segundos.

---

## 4. Os arquivos

| arquivo | linhas | o que é |
|---|---|---|
| `src/web/admin.js` | 623 | **o painel inteiro**. O login está em `desenharEntrada()`, por volta da linha 165 |
| `src/web/admin.html` | 62 | a casca. Sem script inline (a CSP não tem `unsafe-inline`, por decisão) |
| `src/web/componentes.js` | 1404 | `el()`, `modal()`, `campo()`, `botao()` — compartilhado com o app do titular |
| `src/web/estilo.css` | — | compartilhado com o app do titular |
| `src/http/api.mjs` | ~1200-1200 | as rotas `/api/admin/*`, a partir da linha 960 |
| `src/dominio/admin.mjs` | — | operador: `autenticar`, `abrirSessao`, `verificarSessao`, `criar` |
| `src/core/assinantes.mjs` | — | planos, estados, licença, `temAcesso` |
| `src/http/rotas.mjs` | — | o middleware que separa admin de titular (linha ~306 e ~326) |
| `docs/admin.md` | — | **o modelo de permissão, escrito**. Leia antes de tudo |
| `tests/admin.test.mjs` | — | a suíte das rotas de admin |
| `vercel.json` | — | `rewrites` de `/api/*`, `cleanUrls`, e os cabeçalhos de segurança (a CSP mora aqui) |

⚠️ `docs/admin.md` abre dizendo que o painel responde **404** num processo de
um assinante só. **Isso está desatualizado** — foi escrito antes da migração
para Postgres (Fase O). Medido em 28/08: o painel responde 200 e o login
funciona por `curl` no modo de um assinante. Corrigir esse parágrafo faz parte
do trabalho.

---

## 5. O que fazer

### 5.1 Consertar o login (prioridade absoluta)

Diagnostique **antes** de mudar. O sintoma do §2 admite poucas explicações, e
todas são verificáveis em minutos num navegador real:

- o `submit` chega ao handler? (instrumente, não adivinhe)
- `pedir()` em `admin.js` está pendurado? Ele tem timeout? Trata `AbortSignal`?
- alguma coisa em `anim.js` / `som.js` / `agregar.js` explode **antes** de o
  listener ser registrado, deixando o form montado mas mudo?
- a ordem de `defer` das quatro bibliotecas de vendor contra o `type="module"`
  do `admin.js` produz alguma corrida?

⛔ **Não conserte o backend.** Ele responde 200. Se você se pegar editando
`src/http/` ou `src/dominio/` para "consertar o login", pare: você está
consertando a coisa errada.

### 5.2 Refatorar a página

Depois que o login funcionar, e **em commits separados**:

- tirar do `/admin` o que é do app do titular — a começar pelo `POST
  /api/auth/refresh` do §2.1;
- as quatro bibliotecas de animação: o painel precisa de alguma? Se não
  precisar, saem. Se precisar de uma, entra uma;
- o painel é um formulário, uma tabela com filtros, uma ficha e quatro modais.
  Ele deve carregar rápido e falhar **ruidosamente**: um erro que não aparece
  na tela é exatamente o defeito do §2 se repetindo;
- **toda falha de rede precisa virar texto visível.** Não silencie `catch`.

### 5.3 O que está FORA de escopo

Não invente nada disto — são lacunas reais, já levantadas, e o dono decide
sobre elas separadamente:

- **criar assinante pelo painel não existe** (não há `POST /api/admin/assinantes`).
  Existe `provisionarAssinante` em `src/provisionar.mjs:61`, pronta e sem rota;
- **licença indeterminada não é acionável**: as ações são `estender`, `renovar`,
  `revogar`, e `dias` vai de 1 a 3650. `licenca_fim = NULL` significa "sem
  prazo", mas nenhuma ação devolve a coluna para `NULL`;
- **`pendente` → `ativa` não passa pelo painel**: só o webhook do Stripe chama
  `definirEstado`. `reativar` apenas limpa `suspenso_em`;
- Stripe e Telegram estão com **placeholders** neste deploy, de propósito.

---

## 6. Como verificar — e o que conta como prova

⛔ **Não existe test runner de DOM neste repositório.** As ~60 suítes de
`tests/` são de Node; os testes que citam `document` são portões de **texto**
sobre os arquivos de `src/web/`, não execução. Ou seja: **o conserto do login
só se prova num navegador de verdade.**

| camada | como provar |
|---|---|
| a API | `curl`, como no §3 |
| a suíte | `npm test` — ver o aviso do §7 |
| **a página** | abrir num navegador real, submeter o formulário, e colar a linha `POST /api/admin/login → 200` da aba de rede |

**Evidência não é descrição.** "o login está funcionando" não é evidência; a
requisição na aba de rede e a tabela de assinantes desenhada na tela são.

Há duas linhas de teste no banco para o painel listar: `alice@exemplo.com` e
`bruno@exemplo.com`, ambas `pendente`. Se elas aparecerem na tela depois do
login, a volta inteira funcionou.

---

## 7. ⛔ AS REGRAS DESTE REPOSITÓRIO

**Leia primeiro:** `README.md`, `docs/admin.md`, `docs/decisoes.md` (os ADRs).

1. **Uma dependência de NPM, e é `pg`.** Nada de framework, bundler, jsdom,
   Playwright como dependência do projeto. Se precisar de navegador para
   testar, use uma ferramenta do seu ambiente, não uma dependência do `package.json`;
2. **Português em tudo** — identificadores, comentários, mensagens, commits;
3. **Comentário explica POR QUE, não O QUÊ.** O padrão da casa marca decisões
   com ⛔ (regra dura) e ⚠️ (armadilha). Siga-o. Quando consertar um defeito,
   **registre o defeito no comentário** — é assim que este repositório impede
   que ele volte;
4. **Um commit por assunto, com a suíte verde.** Não misture o conserto do
   login com a refatoração da página;
5. **Migrations aplicadas são imutáveis.** `src/migrations-pg/**` — não toque.
   Mudar o texto de uma migration já aplicada muda o checksum e o app **recusa
   subir**. Já aconteceu (achado E-13 da Fase S);
6. **Nada de PII em log** — sem e-mail, senha, token ou chave. Há portão
   automático em `tests/observabilidade.test.mjs`;
7. **A CSP não tem `unsafe-inline`.** Nada de `<script>` inline, nada de
   handler em atributo, nada de CDN. Tudo vem da mesma origem;
8. **`docs/ANDAMENTO-FASE-T.md` é o estado vivo da execução.** Se o dono te
   colocar dentro da Fase T, atualize-o em tempo real. Se este trabalho for
   avulso, pergunte a ele onde registrar.

### ⚠️ Armadilha operacional: o banco de desenvolvimento

`npm test` roda contra um Postgres **de verdade** (Supabase, plano gratuito, em
`sa-east-1`), e ele é o gargalo conhecido deste projeto:

- o crédito de burst do plano gratuito acaba, e **o mesmo teste que levava 2 s
  passa a levar 100 s** — não é o seu código;
- a suíte entope o catálogo com schemas de teste. Existe `npm run
  banco:limpar-testes` para isso;
- se a suíte inteira travar, **não conclua que você quebrou algo**: rode só a
  suíte do que você tocou (`node --test tests/admin.test.mjs`) e diga ao dono.

Para o trabalho deste documento — que é front-end — a suíte é rede de
segurança, não a prova principal. A prova principal é o navegador.

---

## 8. Definição de pronto

1. ✅ o login do painel funciona **num navegador**, com a requisição na aba de
   rede colada como evidência;
2. ✅ a tabela de assinantes desenha depois do login;
3. ✅ toda falha de rede do painel vira **texto visível** na tela;
4. ✅ a página não carrega mais código do app do titular sem razão declarada;
5. ✅ `npm test` sem regressão (ou a explicação do §7 para o que não rodou);
6. ✅ o parágrafo desatualizado de `docs/admin.md` corrigido;
7. ✅ commits separados, em português, um assunto cada.

**Comece reproduzindo o §2 você mesmo.** Se não reproduzir, diga isso antes de
qualquer outra coisa — um defeito que sumiu sozinho é uma informação, não um
alívio.
