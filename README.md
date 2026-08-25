# yFinnance

Controle financeiro pessoal, SaaS hospedado (ADR-0060). O modo local morreu na
Fase O — o resto deste documento ainda descreve a fase anterior e será
reescrito por inteiro na O.8.

**Estado: Fases 0 a 7 concluídas.** **433 testes verdes** de 434 — o único
vermelho é `DoD — zero dependência de NPM`, e é ambiente, não código: existe um
`node_modules/` com `sharp` (29 MB) nesta máquina, e **nada no repositório o
referencia**. `rm -rf node_modules` devolve o portão ao verde.

> ⛔ **O modo local não existe mais.** As linhas acima e abaixo ainda descrevem
> a promessa antiga ("seus dados, nesta máquina") — ela saiu do produto na
> Fase O (ADR-0060 §1) e a reescrita completa deste README é a O.8.

> ⚠️ **E a linha "sem hospedagem, sem cloud" saiu daqui, porque deixou de ser
> verdade** (ADR-0040). O app agora **pode** ser hospedado: a interface no
> Vercel, a API num host com disco persistente. **Isso é opcional e não é o
> default** — sem `YF_MODO=hospedado`, todo caminho continua preso a
> `127.0.0.1`, e `core/modo.mjs` falha fechado em qualquer outro valor.
>
> Hospedar troca o modelo de ameaça inteiro. Antes de fazer isso, leia o
> **ADR-0040 §2**: enquanto não existe conta cadastrada, o app local libera
> tudo de propósito — e público, isso entregaria seu financeiro a quem achasse
> a URL. O modo hospedado fecha essa janela exigindo um segredo de
> provisionamento para criar o dono. **Não hospede sem entender esse parágrafo.**

---

## Como usar

Duplo clique em **`iniciar.bat`**. O navegador abre no app. Feche a janela do
console para encerrar.

Único pré-requisito: **Node.js 22 LTS ou superior**
([nodejs.org](https://nodejs.org/pt-br/download)). Se faltar, o `.bat` diz
exatamente isso, em português, sem stack trace.

| Arquivo | O que faz |
|---|---|
| `iniciar.bat` | sobe o app e abre o navegador |
| `backup-agora.bat` | backup manual. `/json` gera também a exportação legível |

Para zerar os dados e recomeçar (faz backup antes, e sem `--confirmar` só
mostra o que seria apagado):

```bash
node --disable-warning=ExperimentalWarning src/ferramentas/limpar.mjs
```

As 62 categorias e as configurações são **preservadas** — apagá-las exigiria
recriar o banco, e não é isso que "começar limpo" quer dizer.

### Atalhos de teclado

`N` novo lançamento · `/` buscar · `G` seguido da tecla da tela · `Esc` fechar
janela · `?` esta lista. O Tab percorre tudo, o foco é sempre visível, e o
primeiro Tab da página oferece "pular para o conteúdo".

---

## As 11 regras financeiras

São elas que separam um app correto de um errado. Cada uma tem suíte própria.

| # | Regra | Onde é garantida |
|---:|---|---|
| 1 | Dinheiro é `INTEGER` de centavos; `ratear` fecha exato | `money.mjs` · ADR-0004 |
| 2 | Transferência interna não é receita nem despesa | `v_transacoes.conta_no_resultado` |
| 3 | **Pagamento de fatura NÃO é despesa** | `faturas.registrarPagamento` · ADR-0013 |
| 4 | Competência vs. caixa, com o regime sempre visível | `data` / `data_caixa` · seletor no cabeçalho |
| 5 | Parcelamento: cada parcela é despesa do seu mês | `parcelamentos.mjs` · ADR-0033 |
| 6 | Compra internacional guarda cotação e IOF separados | colunas em `transacoes` |
| 7 | Estorno reduz a despesa, não é receita | `estorno_de_id` |
| 8 | Fuso `America/Sao_Paulo`, datas puras como string | `datas.mjs` · ADR-0014 |
| 9 | Nenhum total derivado de outro total | `transacoes.totais` |
| 10 | Reconciliação contra o saldo do extrato | `reconciliacao.mjs` · ADR-0016 |
| 11 | **A assinatura do app NÃO é transação do usuário** | `core/assinantes.mjs` · ADR-0041 |

A regra 3 é a fonte nº 1 de contagem dupla em app financeiro, e tem o teste que
o Definition of Done nomeia: **o total de despesas do mês não muda ao registrar
o pagamento da fatura.**

A regra 11 é a mesma classe de erro da 3, um nível acima: o que o cliente paga
*a você* não é despesa *dele*. Ela nasce com o modo pago, e é garantida por
separação física — a cobrança vive em `<YF_DIR_DADOS>/assinantes.db`, e o banco
financeiro do cliente **não tem nenhuma tabela nem nenhuma coluna** com
vocabulário de cobrança (`tests/assinantes.test.mjs` deriva a lista do próprio
banco e falha se aparecer uma).

Violá-la não daria erro: daria backup do cliente com o `stripe_customer_id`
dentro, exportação JSON com ele, e a mensalidade a um `JOIN` de virar linha no
extrato — somada ao mercado e à conta de luz no fluxo de caixa doméstico.

---

## O que o app faz

**Contas e lançamentos.** Plano de contas hierárquico com 62 categorias
semeadas, filtro composto, busca full-text com acento opcional ("acucar" acha
"açúcar"), tabela virtualizada, edição em lote e log de auditoria
*append-only*.

**Importação.** OFX (SGML e XML, ISO-8859-1 e UTF-8), CSV com mapeamento
assistido de colunas salvo como perfil reutilizável, e PDF de fatura — sem
biblioteca de PDF, só `node:zlib`. Deduplicação por `FITID` + hash +
`UNIQUE` no banco. Pré-visualização obrigatória, lote atômico, **desfazer com
um clique**.

**Cartão de crédito.** Linha do tempo de faturas (fechadas, aberta,
projetadas), drill-down mostrando **qual parcela de qual parcelamento** compõe
cada fatura, registro e desfazimento do pagamento. Parcelamentos cuja soma
fecha exata, e cuja edição propaga **somente** para parcelas futuras não
conciliadas. O número de parcelas se informa **no próprio lançamento**, com
prévia do rateio antes de salvar; e um lançamento à vista que já existe pode
ser dividido depois, sem contar a compra duas vezes (ADR-0033).

**Recorrência.** Assinaturas que **projetam** cobranças sem criar lançamento,
com histórico de preço, alerta de aumento e alerta de assinatura zumbi.
Orçamentos por categoria e mês, com rollover opcional e alerta de ritmo ("70%
do orçamento com 40% do mês decorrido").

**Projeção.** Fatura projetada de 12 meses e fluxo de caixa de 12 meses, ambos
separando o que é **realizado**, **agendado** e **estimado** — e sempre
dizendo o grau de confiança.

**Relatórios.** Sete análises: por categoria, da receita para o gasto, série
temporal, essencial vs. discricionário, comparativo período a período, maiores
contrapartes e por dia da semana. Todos respeitam o regime ativo, declaram-no
na tela, e exportam CSV.

**Conferência.** Você informa o saldo do extrato numa data; o app compara,
mostra o delta e lista os candidatos. Nada é corrigido sozinho.

---

## Verificação

```bash
npm test
```

**777 testes, 776 verdes** (medido em 19/08/2026, Node 24.19.0, ~8,6 s). A única
falha é ambiental: `local.test.mjs` exige ausência de `node_modules`, e este
checkout tem um.

```bash
ls tests/*.test.mjs | wc -l     # 53
```

> ⚠️ **Esta tabela não envelhece calada.** Ela já envelheceu uma vez — entre
> 12/08/2026 e 17/08/2026 ficou com 18 linhas para 44 arquivos, listando uma
> suíte que não existe mais (`pluggy.test.mjs`) e nenhuma das de SaaS. Reescrevê-la
> à mão criaria a próxima tabela defasada, então ela virou **derivada**: o caso
> `README — a tabela de suítes é uma bijeção com tests/` em `local.test.mjs`
> reprova a suíte inteira se sobrar ou faltar uma linha. Suíte nova sem linha
> aqui é `npm test` vermelho.

| Suíte | Cobre |
|---|---|
| `adaptador.test.mjs` | a fronteira da função do Vercel: as duas formas de invocação (C-24) |
| `admin.test.mjs` | o painel de administração: sessão própria, escrita e trilha |
| `agregar.test.mjs` | as contas que a tela faz sozinha, sem passar pelo servidor |
| `allowlist-tenant.test.mjs` | o recíproco da allowlist, agora **com** assinante |
| `allowlist.test.mjs` | negar por default, liberar por allowlist — e o recíproco |
| `anim.test.mjs` | animação nunca deixa número errado na tela |
| `assinantes.test.mjs` | o registro de assinantes, e a **regra 11** por separação física |
| `assistente.test.mjs` | caixa de entrada, dedupe, categorização aprendida |
| `auth-http.test.mjs` | as 7 rotas de autenticação, pelo HTTP de verdade |
| `auth.test.mjs` | contas, senha, sessões, rotação e reuso de refresh |
| `await-esquecido.test.mjs` | o portão da armadilha 58: nenhuma `Promise` usada como se fosse o valor |
| `backup.test.mjs` | fidelidade da cópia, **restauração real**, rotação, JSON |
| `banco.test.mjs` | a camada de dados sobre Postgres: transação, SAVEPOINT, `search_path` local |
| `camadas.test.mjs` | nenhum módulo de camada importa a raiz de `src/` (ADR-0048 §2) |
| `cartao.test.mjs` | **regras 3, 4, 5 e 10**, projeção, invariantes |
| `cobranca.test.mjs` | idempotência do evento e entitlement **derivado** |
| `banco.test.mjs` | `search_path` por transação, `RETURNING`, `int8` na borda, isolamento entre schemas |
| `conexao.test.mjs` | a quarta saída (Postgres): host só por variável de ambiente, smoke test |
| `datas.test.mjs` | fuso, virada de mês/ano, bissexto, ida e volta pt-BR |
| `deploy.test.mjs` | `Dockerfile` e volume; `migrar:frota` **fora** do entrypoint |
| `desempenho.test.mjs` | **50.000 lançamentos** |
| `erro-do-cliente-http.test.mjs` | as 5 classes de erro do CLIENTE que respondiam 500 |
| `dominio.test.mjs` | contas, categorias, lançamentos, totais, audit log, FTS5 |
| `entrypoint-hospedado.test.mjs` | o `servidor-hospedado.mjs` DE VERDADE sobe, como processo |
| `exclusao-manual.test.mjs` | `assinante:excluir`: seco por default, 3 barreiras, sem PII |
| `exclusao.test.mjs` | `DELETE /api/assinante`: frase, alvo e o disco conferido depois |
| `faixas-de-entrada.test.mjs` | os três pisos de entrada: parcela, faixa de datas, controle |
| `hospedado.test.mjs` | a pilha HTTP do modo hospedado, com as regras públicas |
| `importacao-upload.test.mjs` | o ciclo inteiro: upload, prévia, confirmar, desfazer — e o arquivo de um assinante invisível para o outro |
| `importadores.test.mjs` | OFX, CSV, dedupe, lote atômico, desfazer |
| `interpretar.test.mjs` | o parser do assistente: valor, data, parcelas, sentido |
| `isolamento.test.mjs` | **o anti-vazamento entre assinantes** (ADR-0041 §4) |
| `limites-texto.test.mjs` | todo campo de texto livre tem teto, e a lista não envelhece |
| `local.test.mjs` | o Definition of Done, como portão — e esta tabela |
| `manutencao.test.mjs` | migração da frota, restauração de tenant, contagem |
| `migracoes.test.mjs` | ordem, checksum, lacuna, falha revertida, backup prévio |
| `money.test.mjs` | centavos, rateio, ambiguidade, ausência de float |
| `multiassinante.test.mjs` | subdomínio decide o banco, token decide se pode |
| `multipart.test.mjs` | o parser de upload escrito à mão: nome nunca vira caminho, e o teto é o do banco |
| `npm-run.test.mjs` | `npm run` de verdade: `--` obrigatório, código de saída não reescrito |
| `observabilidade.test.mjs` | nenhuma PII no log — varredura por nome em `src/` |
| `pdf-fatura.test.mjs` | extração sem dependência, **virada de ano** |
| `pg-schema.test.mjs` | o schema Postgres portado: inventário exato, centavos em `bigint`, auditoria à prova de `TRUNCATE` |
| `portal.test.mjs` | o portal de cobrança, e o `customer` que **não** vem do corpo |
| `provisionar.test.mjs` | nasce um assinante, e a barreira do segundo dono fica de pé |
| `recorrencia.test.mjs` | assinaturas, orçamentos, fluxo de caixa |
| `relatorios.test.mjs` | os sete relatórios, regime declarado |
| `renda.test.mjs` | salário e rendas recorrentes; provisionar é seguro de repetir |
| `retencao-varredura.test.mjs` | a varredura dos 90 dias: **seca por default**, `forcar` barrado |
| `retencao.test.mjs` | exportação durante a retenção, com regra mais estreita |
| `rotacao.test.mjs` | **dois** segredos de webhook durante a janela de rotação |
| `seguranca.test.mjs` | HTTP real: 401/403/405, CSP, traversal, bind |
| `sessao-tenant.test.mjs` | o access token é **de um assinante**, e de mais nenhum |
| `status-erro.test.mjs` | erro de disco na resolução de tenant é 500, não 404 |
| `stripe.test.mjs` | HMAC em tempo constante, janela de replay, rotação |
| `teto-monetario.test.mjs` | o teto de magnitude por lançamento, e a soma que não estoura |
| `telegram-webhook.test.mjs` | o assistente pela porta nova: segredo, idempotência e o estranho ignorado |
| `tenant.test.mjs` | a forma do identificador e a montagem do caminho, falhando fechado |
| `vazamento-caminho.test.mjs` | nenhuma resposta 2xx carrega o caminho do volume |
| `vazamento-erro.test.mjs` | o corpo de erro classificado por **destinatário** |
| `vazamento-infra.test.mjs` | só a rota de diagnóstico expõe dado do host (versão, plataforma) |
| `webhook.test.mjs` | o webhook do Stripe pela pilha HTTP de verdade |

Para subir o servidor sem abrir o navegador:

```bash
npm run iniciar:sem-navegador
```

---

## Definition of Done

Automatizados em `tests/local.test.mjs` e nas demais suítes:

- [x] `netstat` confirma bind apenas em `127.0.0.1` — e **toda** chamada de
      `listen` usa a constante
- [x] `Host` forjado → 403; sem token → 401; mutação via GET → 405
- [x] Nenhuma URL externa fora de `src/integracoes/` e da documentação. São
      **três** saídas, e a lista é fechada — uma quarta exige ADR:
      ```bash
      grep -rn "https://api\." src/ --include=*.mjs
      # src/integracoes/ia.mjs:23        https://api.anthropic.com/v1/messages
      # src/integracoes/stripe.mjs:36    https://api.stripe.com
      # src/integracoes/telegram.mjs:22  https://api.telegram.org
      ```
- [x] Nenhuma chamada de rede fora de `src/integracoes/`, e a fronteira recebe o
      `fetch` por parâmetro — nenhum teste chama a rede de verdade
- [x] CSP sem `unsafe-inline`; nenhum script, style ou handler inline no HTML
- [x] Zero dependência de terceiro
- [x] Nenhum segredo versionado; `.env` ignorado; `.env.example` vazio
- [x] Importar OFX → categorizar → fechar → reabrir → dados intactos
- [x] Reimportar o mesmo arquivo → zero duplicatas
- [x] **Total de despesas do mês não muda ao registrar pagamento de fatura**
- [x] Matar o processo no meio de uma importação não corrompe o banco
- [x] `node --test` passa inteiro
- [x] "Verificar integridade" reporta zero inconsistências, incluindo as
      invariantes de regra (soma de parcelas, fatura no mês certo, pernas do
      pagamento somando zero)
- [x] Tabela de transações fluida com **50.000 registros sintéticos**
- [x] Backup automático funcionando; restauração testada de verdade
- [x] `docs/schema.md` e `docs/decisoes.md` batendo com o código — **verificado
      por teste**
- [x] Nenhum dado real em fixture, teste, log ou commit

Dependem de você, e **não** dá para automatizar aqui:

- [ ] **`iniciar.bat` numa máquina limpa**, sem Node instalado, para ver a
      mensagem de pré-requisito
- [ ] **Desconectar a internet e usar o app inteiro.** Os portões acima provam
      que não há para onde ligar; só o cabo desligado prova que não liga.

---

## Dependências

**Nada a instalar.** `dependencies: {}` e `devDependencies: {}`, verificado por
teste — `npm ci` não roda e `node_modules` não deve existir.

O backend é só a stdlib do Node 22 (`node:sqlite`, `node:http`, `node:crypto`,
`node:zlib`, `node:fs`); o runner é `node --test`, nativo. Não há binding
nativo — portanto não há `node-gyp`, que é onde projetos assim quebram no
Windows (ADR-0001). A extração de texto de PDF foi resolvida com `node:zlib`
(ADR-0021).

**No frontend há três bibliotecas de animação, versionadas** em
`src/web/vendor/` e servidas pelo próprio app (ADR-0030):

| Arquivo | Pacote | Licença | Tamanho |
|---|---|---|---:|
| `motion.js` | motion 13.0.0 | MIT | 136,4 KB |
| `anime.js` | animejs 4.5.0 | MIT | 115,3 KB |
| `gsap.js` | gsap 3.15.0 | *Standard "no charge"* ⚠️ | 71,2 KB |

Nenhuma vem de CDN — a CSP tem `script-src 'self'` e o app funciona offline.
Quatro portões substituem a garantia de "zero dependência":

1. nada a instalar nem resolver (`package.json` vazio, sem `node_modules`);
2. a lista é **fechada**: exatamente três, nomeadas. Uma quarta reprova;
3. **nenhuma contém primitiva de rede** — `fetch`, `XMLHttpRequest`,
   `WebSocket`, `sendBeacon`, `EventSource`. Medido, não presumido;
4. o HTML carrega tudo por caminho relativo; nenhum `src` aponta para fora.

⚠️ **O GSAP não é MIT.** Cobre uso sem custo em produto que não cobra do
usuário final — este app está dentro, mas isso **muda se ele virar produto
pago**. Detalhes em `src/web/vendor/LICENCAS.md`.

`src/web/anim.js` é a única coisa que toca essas bibliotecas. Nenhuma animação
pode atrasar nem corromper a leitura de um número: o valor final vai para o DOM
**antes** de animar, a aba oculta não anima, e um temporizador de segurança
restaura o valor se a animação travar (medido: com a aba em segundo plano o
motor roda ~2 quadros por segundo).

Toda dependência futura precisa de justificativa escrita **aqui** e de ADR.

---

## Segurança do servidor local

Um servidor em `localhost` sem cuidado é alcançável por **qualquer página aberta
no seu navegador**. Cinco camadas independentes, cada uma barrando o ataque
sozinha:

| # | Camada | Falha vira |
|---|---|---|
| 1 | `listen(porta, '127.0.0.1')` explícito | inalcançável de fora |
| 2 | guarda de loopback no socket | `403` |
| 3 | allowlist do header `Host` (anti DNS rebinding) | `403` |
| 4 | token de sessão por inicialização | `401` |
| 5 | `Origin` + método em mutação (anti CSRF) | `403` / `405` |

Mais: CSP sem `unsafe-inline`, `nosniff`, `no-referrer`, `X-Frame-Options:
DENY`, `no-store` nas rotas de dados, e **nenhum** `Access-Control-Allow-Origin`.

O token vai no **fragmento** da URL (`#token=`), não na query: fragmento não é
enviado ao servidor, não entra em log e não vaza por `Referer` (ADR-0003).

Arquivos estáticos vêm de um mapa explícito de rota → arquivo. Não existe
caminho arbitrário a percorrer, então não existe path traversal (ADR-0009).

### E quando ele é hospedado e pago

O app tem **três** modelos de ameaça, não um, e a tabela acima é do primeiro.
`ADR-0043` traz os três lado a lado; o resumo:

| | Adversário | O que ele quer |
|---|---|---|
| local | qualquer **aba** aberta no seu navegador | ler o financeiro pela porta do `localhost` |
| hospedado | qualquer pessoa na internet | achar a URL antes de você criar a senha |
| **pago** | **um cliente pagante** | ver o financeiro de **outro** cliente; usar sem pagar |

O terceiro adversário **tem conta**, e as cinco camadas não dizem nada sobre
ele: elas decidem se a requisição chega, e a pergunta passa a ser *de quem é o
dado que ela alcança*. Quem responde isso:

- **um banco por assinante**, num diretório próprio (`ADR-0041`). Nada é
  compartilhado — nem importação, nem anexos, nem backup;
- o **subdomínio** (`<assinante>.<domínio>`) diz *qual banco abrir*; o **access
  token**, vinculado a um assinante só, diz *se pode*. Apontar o endereço para
  a conta de outro cliente dá `401`;
- o **entitlement** (`402`) deriva do estado de assinatura, que **só o webhook
  do Stripe escreve** — nunca o redirect do checkout, nunca um parâmetro.

⚠️ **Nenhum dado de cartão entra neste app.** A cobrança é Stripe **hospedada**:
não existe tela de cobrança própria, e não existe parâmetro por onde um número de
cartão pudesse passar. Uma tela que não existe é uma superfície que não existe.
A primeira venda é um **Payment Link** do painel do Stripe (o app nem cria a
sessão — `ADR-0045 §2`); trocar cartão, ver faturas e cancelar acontecem no
**portal do Stripe**, aberto por `POST /api/cobranca/portal`. Essa rota funciona
mesmo com a assinatura vencida: quem teve o cartão recusado precisa conseguir
chegar lá para voltar a pagar.

**Cancelou? os dados ficam 90 dias, e você consegue levá-los embora.**
`GET /api/retencao/exportar` devolve o banco inteiro em JSON, e ela é a única
rota deste app feita para quem **não** tem mais direito de uso — quem ainda paga
recebe `403` e usa `/api/exportar`. Passados os 90 dias, `410`.

**Operação da frota** (`ADR-0044`), com o serviço parado e `YF_DIR_DADOS`
apontando para o volume certo:

```
npm run migrar:frota            # aplica as migrations em TODOS os assinantes
npm run migrar:frota -- --json  # o mesmo, em JSON, para guardar como evidência
npm run restaurar:tenant <assinante> <backup.db>
```

A migração **não aborta** quando um assinante falha — ela nomeia quem falhou e
segue. E se ela não encontrar assinante nenhum, sai com código **3** em vez de
dizer "tudo certo": em produção, uma raiz vazia quase sempre é o volume errado.

⚠️ **O identificador do seu endereço NÃO é uma senha.** Ele tem 128 bits e é
inadivinhável, mas viaja — vai por e-mail, fica no histórico, aparece num print.
É por isso que criar a conta exige o **e-mail da assinatura**, e não só conhecer
o endereço (`ADR-0042 §7.1`).

---

## Seus dados

- Ficam em `dados/financas.db`. Só nesta máquina.
- `dados/`, `importar/` e `.env` estão no `.gitignore`.
- Nenhum dado real entra em teste, fixture, log ou commit. As fixtures são
  100% sintéticas.
- Backups em `dados/backups/`. **`dados/` não é versionado — copie para um
  disco externo se quiser cópia fora da máquina.**

---

## Pendências de validação

Suposições **não confirmadas**. Chute em app financeiro é bug com atraso, então
elas estão marcadas com `TODO(validar)` no código e listadas aqui.

| # | Pendência | Onde | Impacto |
|---|---|---|---|
| 1 | O Nubank joga o centavo residual do parcelamento na primeira ou na última parcela? Assumi a última | `money.mjs`, ADR-0004 | 1 centavo numa parcela. A soma total permanece exata |
| 2 | Layout exato do CSV de extrato e do CSV de fatura do Nubank | Fase 2 | mitigado: o mapeamento de colunas é assistido e salvo como perfil |
| 3 | O PDF de fatura do Nubank omite o ano nos lançamentos? Em que casos? | `pdf-fatura.mjs` | **mitigado**: o ano é derivado do mês de referência, a virada de ano tem teste, e a tela avisa quando derivou |
| 4 | O Nubank põe na descrição algum identificador que muda entre exportações do mesmo período (id, hora, sufixo de terminal)? | `dedupe.mjs` | se puser e não estiver na lista de sufixos voláteis, a **mesma compra vira duas** — é o maior impacto desta tabela |

⚠️ **A tabela e os marcadores `TODO(validar)` não são a mesma lista, e não devem
ser.** A pendência **2** não tem marcador porque não há suposição em código para
marcar: o app **não adivinha** o layout do CSV, ele pergunta e salva o que você
respondeu como perfil. A direção que tem portão é a outra — todo `TODO(validar)`
em `src/` precisa de linha aqui, porque suposição não confirmada sem linha na
tabela é suposição que ninguém sabe que existe. Foi assim que a `dedupe.mjs`
passou quatro fases fora desta tabela (Fase L, §5.6).

**Não me peça, e eu não vou pedir, dado financeiro real colado no chat.** Para
entender um formato, descreva a estrutura ou gere um arquivo anonimizado.

---

## Assistente do Telegram — opt-in, DESLIGADO por padrão

Mande **"Uber 23"** no chat e o lançamento aparece no app, categorizado. Vale
texto, foto de comprovante e áudio (o áudio chega como anexo).

> ⚠️ **É a única parte do app que fala com a internet.** Ligado, ele mantém
> uma conexão de **saída** com a API do Telegram. Nenhuma porta é aberta: o
> servidor continua escutando só em `127.0.0.1`. É por isso que é Telegram e
> não WhatsApp — o WhatsApp Cloud API exigiria um **webhook com URL pública**,
> ou seja, expor este app.

**Como ligar** (a tela *Caixa de entrada* tem o mesmo passo a passo, marcando o
que já está feito):

1. no Telegram, fale com **@BotFather** e mande `/newbot` → ele devolve o token;
2. fale com **@userinfobot** → ele devolve o seu id numérico;
3. ponha os dois no `.env`, na raiz do projeto:

```
TELEGRAM_BOT_TOKEN=123456:AAH...
TELEGRAM_CHAT_ID=987654321
```

4. em **Ajustes**, ligue `assistente_ativo`, e reinicie o app.

O `TELEGRAM_CHAT_ID` não é opcional: sem ele, **qualquer pessoa** que descubra
o bot lançaria despesa no seu banco. Mensagem de outro remetente é ignorada em
silêncio — responder "não autorizado" confirmaria a um estranho que o bot é de
alguém e está ativo.

**O que ele faz com a mensagem:**

| Você manda | Ele entende |
|---|---|
| `Uber 23` | saída de R$ 23,00, hoje, categoria *Aplicativo de transporte* |
| `mercado 145,90 no crédito` | forma de pagamento, e a conta se o nome dela estiver na frase |
| `ontem 30 padaria` · `05/08 aluguel 1.250,00` | data relativa e absoluta |
| `tv 3000 em 12x` | vira **parcelamento**, cada parcela no seu mês |
| `recebi 3000 de salário` | entrada, não saída |

**Nada vira lançamento sozinho.** Tudo para na *Caixa de entrada*, onde você
confere e confirma — e é aí que ele **aprende**: a categoria que você corrigir
passa a valer para as próximas mensagens parecidas, sem modelo e sem rede.
Quem quiser o contrário liga `assistente_lancar_direto`, e mesmo assim só vai
direto o que tiver valor, conta, categoria **e** confiança ≥ 80.

### Leitura de foto de nota por IA — opt-in dentro do opt-in

Desligada em dois níveis: `assistente_ia` nas configurações **e**
`ANTHROPIC_API_KEY` no `.env`. Faltando qualquer um, a foto vira pendência com
o arquivo guardado em `dados/anexos/` para você preencher à mão.

Ligada, o que sai desta máquina é **a imagem da nota e o texto da mensagem** —
e nada mais: saldo, extrato, nomes de conta e histórico não são enviados. A
categoria continua saindo do **seu** histórico, aqui dentro; o modelo só lê o
que está na foto.

---

## Pluggy (Open Finance) — NÃO existe, e não vai existir

Houve um plano de integrar a Pluggy para trazer lançamentos do banco
automaticamente. **Ele foi abandonado, e o app não tem essa integração.**

O cliente que falaria com `api.pluggy.ai` saiu na Fase 7, quando o dono pediu
para desfazer a conexão com o banco. O resíduo — três tabelas vazias, três
chaves de configuração e as variáveis do `.env` — saiu na Fase L, pela
migration 014. A decisão está no **ADR-0054**.

Por que isso importa mais do que parece: ativar a Pluggy faria os dados
financeiros **transitarem e ficarem armazenados** na infraestrutura dela, o que
contraria o requisito de "tudo local" deste projeto. A integração nasceu
opt-in e desligada por causa disso, e acabou não nascendo.

**Como os lançamentos entram, então:** pelos importadores de arquivo (OFX, CSV
de conta, CSV de fatura, PDF de fatura), pelo assistente de entrada, ou
digitados. Todos passam pela mesma pré-visualização e pelo mesmo dedupe.

Não existe API oficial do Nubank para pessoa física, e a `pynubank` está morta
desde ago/2023 — o banco passou a exigir verificação facial. **Não vou tentar
usá-la**: não funciona e cria risco de bloqueio da conta.

Há dois portões que impedem a volta: nenhum identificador da Pluggy em código
(`local.test.mjs`), e a lista fechada de três saídas de rede, que reprova na
quarta seja qual for o nome dela.

---

## Estrutura

```
financas/
├─ iniciar.bat            ENTRADA
├─ backup-agora.bat
├─ servidor.mjs           bootstrap: valida, prepara, escuta, abre o navegador
├─ src/
│  ├─ app.mjs             montagem (usado pelo bootstrap e pelos testes)
│  ├─ core/               money · datas · db · migracoes · backup · log · env
│  ├─ migrations/         001…014  (uma transação cada, checksum imutável)
│  ├─ dominio/            contas · categorias · transacoes · importacao
│  │                      faturas · parcelamentos · reconciliacao
│  │                      assinaturas · orcamentos · fluxo · relatorios
│  │                      invariantes · auditoria
│  │                      entrada · interpretar · categorizar · assistente
│  ├─ importadores/       ofx · csv · pdf-fatura · dedupe
│  ├─ integracoes/        stripe · telegram · ia
│  │                      ← os TRÊS únicos módulos que podem falar com a rede,
│  │                        e a lista é fechada por teste
│  ├─ http/               seguranca.mjs · rotas.mjs · api.mjs
│  ├─ ferramentas/        backup-agora.mjs · limpar.mjs
│  └─ web/                index.html · app.js · telas.js · componentes.js
│     │                   formato.js · anim.js · estilo.css  (sem bundler)
│     └─ vendor/          motion · gsap · anime  + LICENCAS.md
├─ dados/                 financas.db + backups/ + anexos/   [gitignored]
├─ importar/              onde você joga OFX/CSV/PDF  [gitignored]
├─ tests/                 394 testes, node --test
├─ fixtures/              100% sintéticas
└─ docs/                  schema.md · decisoes.md (32 ADRs)
```

---

## Fases

| Fase | Escopo | Estado |
|---|---|---|
| **0** | `.bat`, servidor endurecido, banco, migrations, backups, money, datas | **✅** |
| **1** | contas, transações, categorias, tabela virtualizada, FTS5, audit log | **✅** |
| **2** | importadores OFX + CSV + PDF, mapeamento, dedupe, desfazer lote | **✅** |
| **3** | faturas, parcelamentos, competência vs. caixa, reconciliação | **✅** |
| **4** | assinaturas, orçamentos, projeção de fluxo, alertas | **✅** |
| **5** | relatórios, exportação CSV | **✅** |
| **6** | acessibilidade, 50.000 registros, DoD como teste | **✅** |
