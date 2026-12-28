# yFinnance

[Desenvolver pelo celular com o Codex Cloud](docs/DESENVOLVIMENTO-PELO-CELULAR.md)

Controle financeiro pessoal, entregue como **SaaS hospedado**: uma função na
Netlify, Postgres separado por ambiente, um schema por assinante, cobrança pelo Stripe.

O servidor usa `pg` e bibliotecas de OCR local. A lista de destinos declarados
inclui Postgres, Stripe, Telegram, Claude e OpenRouter.

> ⛔ **O modo local não existe mais.** Até a Fase O este app rodava na máquina do
> dono, com `iniciar.bat`, `node:sqlite` e a promessa de *"seus dados, nesta
> máquina"*. O ADR-0060 §1 matou esse modo — não o depreciou, matou: o banco
> virou Postgres, a API virou função, e o disco deixou de existir entre
> requisições.
>
> Se você chegou aqui procurando o `.bat`, ele não está mais aqui, e o histórico
> do git é o lugar de encontrá-lo.

---

## Como isto roda

Não há duplo clique. O produto é um deploy.

```bash
npm ci                      # instala as dependências fixadas no lockfile
npm run banco:preparar      # bootstrap + migrations, contra o alvo escolhido
npm test                    # a suíte, contra um Postgres de verdade
```

Para publicar, siga o [fluxo GitHub Actions e Netlify](docs/DESENVOLVIMENTO-PELO-CELULAR.md#publicação-depois-da-integração). Consulte o [plano de lançamento](docs/PLANO-MESTRE-YFINNANCE.md) antes de promover.

`banco:preparar` usa `DATABASE_URL_SESSAO` em todos os passos, inclusive nas
migrations do registro (ADR-0066). Confira host, banco, papel, ambiente e CA
antes da execução. Para ensaios, use banco isolado e dados sintéticos; o `.env`
antigo deste projeto aponta para produção. O executor
`node infra/executar-suite-local-isolada.mjs` verifica o alvo local antes da suíte.

**Pré-requisito:** Node 22 LTS (runtime fixado na série22 pelo `engines`), e um Postgres alcançável em
`DATABASE_URL`. Tudo o que precisa ser declarado está em **`.env.example`**, com
a razão de cada variável escrita ao lado.

### ⛔ O modo, e ele não tem default

O app serve **um** assinante ou **muitos**, e a escolha é obrigatória:

| variável | modo |
|---|---|
| `YF_ASSINANTE` | um assinante por instância (ADR-0040). O schema dele nasce na subida se ainda não existir |
| `YF_DOMINIO_ASSINANTES` | multi-assinante: `<assinante>.<domínio>` resolve contra o registro |
| `YF_URL_CADASTRO` | cadastro e acesso por `?conta=<slug>` na mesma origem, via Stripe Checkout hospedado (ADR-0068) |

⛔ **Nenhuma das duas não é um modo — é um app quebrado que sobe dizendo que
está bem.** Sem saber de quem é o banco, o entrypoint servia o schema do
REGISTRO como se fosse o do cliente, e toda rota de dados respondia 500 falando
de uma tabela ausente. Medido no preview em 25/08/2026; a história inteira está
no **ADR-0067**.

⛔ **As duas juntas também é erro**, e pela razão do ADR-0066: um alvo declarado
em dois lugares é um comando que não sabe qual é o dele.

### Manutenção

| comando | o que faz |
|---|---|
| `npm run banco:preparar` | bootstrap e migrations do alvo escolhido |
| `npm run migrar:frota` | aplica as migrations em **todos** os schemas de assinante |
| `npm run backup` | resguardo manual |
| `npm run retencao:varrer` | expurga o que passou do prazo |
| `npm run assinantes:contar` | quantos, e em que estado |
| `npm run admin:senha -- "..."` | gera o hash do operador do painel |
| `npm run banco:limpar-testes -- --confirmar` | derruba os schemas que a suíte deixou |

⚠️ **O `--` de `admin:senha` não é decorativo:** sem ele o npm engole argumentos
que comecem com `-` antes de chegarem ao script. Medido — `tests/npm-run.test.mjs`.

⛔ **`migrar:frota` grava um `pg_dump` por schema antes de migrar**, em
`backups/`. É o que torna a operação reversível, e o executor **recusa** migrar
schema povoado sem ele. Esse diretório está fora do git e fora do deploy, e há
portão exigindo as duas coisas.

### Interface

A identidade **Azul meia-noite** (redesenho v2) é de app de banco: o azul
meia-noite (`#0c2279`) no topo da Início, na lateral e nas ações; cartões sem
contorno com cantos de 24 px, botões em pílula, atalhos redondos, Plus Jakarta
Sans e números tabulares, com movimento suave. Cor de marca nunca diz
positivo ou negativo: entrada é verde, saída é a cor do texto e alerta é coral
com texto. O padrão é claro; em **Perfil > Aparência** você escolhe escuro ou
seguir o sistema. O olho do topo da Início esconde os valores no app inteiro.

São quatro áreas: **Início, Extrato, Planejar e Perfil**. A lateral aparece a
partir de 900 px; abaixo disso, a barra inferior mantém as quatro áreas e o
botão de novo lançamento. Favoritos antigos continuam abrindo a tela na área
correspondente.

HTML, CSS e módulos ES são servidos diretamente, sem framework e sem build.
`base.css` define tokens e contraste; `pecas.css` e `pecas.js` compõem a interface;
`casca.css` e `casca.js` organizam a navegação. `ponte.css` adapta as telas antigas
(estilo.css) aos tokens novos. A fonte **Plus Jakarta Sans** (variável, 400 a 800) é OFL 1.1,
hospedada em `src/web/fontes/`, sem busca externa em runtime. A especificação da
identidade está em `docs/superpowers/specs/2026-12-06-redesenho-v2-azul-meia-noite.md`.
A galeria local tem dados inventados e nenhuma gravação; veja a seção ao fim.

### Atalhos de teclado

`N` novo lançamento · `/` buscar · `G` seguido da tecla da tela · `Esc` fechar
janela · `?` esta lista. O Tab percorre tudo, o foco é sempre visível, e o
primeiro Tab da página oferece "pular para o conteúdo".

---

## Como o dinheiro entra: a cobrança

O yFinnance oferece assinatura com Stripe Checkout hospedado. O cadastro público
é habilitado por ambiente com `YF_URL_CADASTRO`. A tela mostra o preço recorrente
do Stripe e oferece 3 dias de teste sem cartão. Se o usuário não adicionar um
meio de pagamento, a assinatura é cancelada ao fim do teste.

O webhook valida a assinatura do evento, o ambiente e o preço do Checkout.
O novo cadastro confirma o e-mail antes de abrir o Checkout. A conclusão exige
a sessão do Stripe e o cookie do navegador que iniciou o Checkout. Depois da
criação da conta, o identificador na URL escolhe
o schema e o token de sessão vinculado à conta autoriza o acesso. O painel
`/admin` usa credenciais separadas e pode conceder cortesia com prazo.

O servidor conserva o modo de um assinante e o modo por subdomínio para
instalações existentes. Veja também [Administração](docs/admin.md) e a
[configuração da confirmação de e-mail](docs/confirmacao-email-cadastro.md).

---

## As 11 regras financeiras

São elas que separam um app correto de um errado. Cada uma tem suíte própria.

| # | Regra | Onde é garantida |
|---:|---|---|
| 1 | Dinheiro é inteiro de centavos; `ratear` fecha exato | `money.mjs` · ADR-0004 |
| 2 | Transferência interna não é receita nem despesa | `v_transacoes.conta_no_resultado` |
| 3 | **Pagamento de fatura NÃO é despesa** | `faturas.registrarPagamento` · ADR-0013 |
| 4 | A interface usa competência. A API preserva a leitura em caixa | `data` / `data_caixa` |
| 5 | Parcelamento: cada parcela é despesa do seu mês | `parcelamentos.mjs` · ADR-0033 |
| 6 | Compra internacional guarda cotação e IOF separados | colunas em `transacoes` |
| 7 | Estorno reduz a despesa, não é receita | `estorno_de_id` |
| 8 | Fuso `America/Sao_Paulo`, datas puras como string | `datas.mjs` · ADR-0014 |
| 9 | Nenhum total derivado de outro total | `transacoes.totais` |
| 10 | Reconciliação contra o saldo do extrato | `reconciliacao.mjs` · ADR-0016 |
| 11 | **A assinatura do app NÃO é transação do usuário** | schema `registro` · ADR-0041 |

A regra 3 é a fonte nº 1 de contagem dupla em app financeiro, e tem o teste que
o Definition of Done nomeia: **o total de despesas do mês não muda ao registrar
o pagamento da fatura.**

A regra 11 é a mesma classe de erro, um nível acima: o que o cliente paga *a
você* não é despesa *dele*.

⛔ **Em Postgres a separação ficou FÍSICA**, e em SQLite era convenção. A
cobrança vive no schema `registro`; o financeiro de cada cliente vive em
`tenant_<slug>`. Eles **nunca** entram no mesmo `search_path`, não têm FK entre
si e não há `JOIN` possível. O portão de `tests/assinantes.test.mjs` deriva a
lista de tabelas do schema de cliente que de fato NASCE, e reprova se aparecer
vocabulário de cobrança nele.

⚠️ Esse portão já mediu a coisa errada uma vez: até a Fase R ele lia
`src/migrations/` — o diretório do SQLite, morto — e nunca conferiu o schema que
o produto cria. Achado C-2.

---

## O que o app faz

**Contas e lançamentos.** Plano de contas hierárquico com 62 categorias
semeadas, filtro composto, busca com acento opcional ("acucar" acha "açúcar"),
tabela virtualizada, edição em lote e log de auditoria *append-only*. Ao
lançar pelo +, a categoria é sugerida pela descrição (`GET /api/categorias/sugerir`),
uma leitura que não aprende nem grava nada.

**Importação.** OFX (SGML e XML, ISO-8859-1 e UTF-8), CSV com mapeamento
assistido de colunas salvo como perfil reutilizável, e PDF de fatura — sem
biblioteca de PDF, só `node:zlib`. Deduplicação por `FITID` + hash + `UNIQUE` no
banco. Pré-visualização obrigatória, lote atômico, **desfazer com um clique**.

⛔ Os bytes do extrato chegam por `POST /api/importar/upload` e ficam em
`arquivos_importados` — coluna `bytea`, **dentro do schema do assinante**, com
prazo de expurgo de **30 dias gravado na própria linha**. Não há disco entre
requisições, e a partir do upload cada arquivo é endereçado por **id**, nunca por
nome: um id inteiro não tem `../`. Ver **ADR-0063**.

**Cartão de crédito.** Linha do tempo de faturas (fechadas, aberta, projetadas),
drill-down mostrando **qual parcela de qual parcelamento** compõe cada fatura,
registro e desfazimento do pagamento. Parcelamentos cuja soma fecha exata, e cuja
edição propaga **somente** para parcelas futuras não conciliadas.

**Recorrência.** Assinaturas que **projetam** cobranças sem criar lançamento, com
histórico de preço, alerta de aumento e alerta de assinatura zumbi. Orçamentos
por categoria e mês, com rollover opcional e alerta de ritmo.

**Projeção.** Fatura projetada de 12 meses e fluxo de caixa de 12 meses, ambos
separando o que é **realizado**, **agendado** e **estimado** — e sempre dizendo o
grau de confiança.

**Relatórios.** Sete análises: por categoria, da receita para o gasto, série
temporal, essencial vs. discricionário, comparativo período a período, maiores
contrapartes e por dia da semana. Todos respeitam o regime ativo, declaram-no na
tela, e exportam CSV.

**Conferência.** Você informa o saldo do extrato numa data; o app compara, mostra
o delta e lista os candidatos. Nada é corrigido sozinho.

**Painel de administração** (`/admin`, ADR-0057). Identidade separada da do
titular, sessão própria, e trilha de auditoria escrita na mesma transação do
efeito. ⚠️ Sem `ADMIN_EMAIL` e `ADMIN_SENHA_HASH` ele não abre para ninguém, que
é o estado seguro — mas declarar só uma das duas **derruba a subida**, porque
configuração pela metade promete uma porta protegida que não existe.

---

## Verificação

```bash
npm test
```

⛔ **A suíte exige um Postgres de verdade.** Não há banco em memória: o produto é
Postgres, e um teste contra outro motor mediria outro produto.

⚠️ **Este documento não escreve o número de testes.** Ele muda a cada suíte nova,
e travá-lo faria toda tarefa reprovar aqui por último, em vez de falhar onde
importa. Para saber o número, rode. Para saber quantas suítes existem:

```bash
ls tests/*.test.mjs | wc -l
```

### ⛔ Quatro coisas que a suíte exige de quem a roda

Cada uma custou um diagnóstico perdido, e as quatro estão no `docs/decisoes.md`:

1. **nunca duas rodadas ao mesmo tempo** contra o mesmo Postgres. Elas produzem
   erros **inventados** (`relation … does not exist`) que somem em isolamento;
2. **interromper a suíte é matar a ÁRVORE**, não o `npm`. `node --test` deixa um
   processo por arquivo, e cada um segura conexão. ⚠️ `nohup npm test &` é a
   mesma armadilha por uma porta nova: a suíte segue rodando invisível;
3. **`npm test | tail -N` perde o placar** — a lista de falhas vem DEPOIS dos
   totais. Rodada longa vai para arquivo inteiro, e o `grep` vem depois;
4. **toda sessão termina com a limpeza:** `npm run banco:limpar-testes -- --confirmar`.

O teto de conexões (`--test-concurrency=4` e um pool por processo) é **decisão**,
e não configuração acidental: sem ele a suíte não fica lenta, fica **pendurada**,
com um erro que fala de rede. **ADR-0064**.

> ⚠️ **Esta tabela não envelhece calada.** Ela já envelheceu uma vez — entre
> 12/08/2026 e 17/08/2026 ficou com 18 linhas para 44 arquivos, listando uma
> suíte que não existe mais (`pluggy.test.mjs`) e nenhuma das de SaaS.
> Reescrevê-la à mão criaria a próxima tabela defasada, então ela virou
> **derivada**: o caso `README — a tabela de suítes é uma bijeção com tests/` em
> `local.test.mjs` reprova a suíte inteira se sobrar ou faltar uma linha. Suíte
> nova sem linha aqui é `npm test` vermelho.

| Suíte | Cobre |
|---|---|
| `adaptador.test.mjs` | a fronteira da função do Vercel: as duas formas de invocação (C-24) |
| `diagnostico-http.test.mjs` | Server-Timing restrito à homologação explícita e flag de servidor, fases contexto/rota, sem alterar cookies, CSP ou status |
| `admin.test.mjs` | o painel de administração: sessão própria, escrita e trilha |
| `cadastro.test.mjs` | oferta, webhook, conclusão de Checkout anterior à confirmação e acesso legado |
| `cadastro-email.test.mjs` | confirmação, expiração, reenvio e retomada com transporte local |
| `cadastro-modo.test.mjs` | isolamento do cadastro entre Stripe live e sandbox |
| `admin-painel.test.mjs` | painel do operador: quem pode ser desativado, textos da confirmação e identidade Azul meia-noite |
| `agregar.test.mjs` | as contas que a tela faz sozinha, sem passar pelo servidor |
| `allowlist-tenant.test.mjs` | o recíproco da allowlist, agora **com** assinante |
| `allowlist.test.mjs` | negar por default, liberar por allowlist — e o recíproco |
| `alvo-de-teste.test.mjs` | a suíte e a limpeza de schemas recusam rodar quando o banco do terminal não é o do `.env` |
| `api-base.test.mjs` | o carregamento inicial exige sessão e devolve os dados de contas, categorias e configurações no mesmo snapshot |
| `google-oauth.test.mjs` | entrada e vínculo Google, proteção do retorno, revogação de sessão e isolamento entre assinantes |
| `desktop-windows.test.mjs` | ponte de login da janela Windows, cancelamento e destino canônico da sessão |
| `assinantes.test.mjs` | o registro de assinantes, e a **regra 11** por separação física |
| `assistente.test.mjs` | caixa de entrada, dedupe, categorização aprendida |
| `adesao-cobranca.test.mjs` | adesão explícita da conta beta ao Checkout live e preservação do titular |
| `atendimento.test.mjs` | autorização, idempotência, encerramento e avaliação de conversas |
| `auth-http.test.mjs` | as 7 rotas de autenticação, pelo HTTP de verdade |
| `categoria-sugerir.test.mjs` | sugestão de categoria da folha do +: leitura, sentido, arquivadas e isolamento |
| `canal-entrada.test.mjs` | `canal_entrada` na listagem de lançamentos: Telegram, WhatsApp, entrada manual nula e isolamento |
| `lancamentos-dados.test.mjs` | funções puras de Lançamentos: filtro, consulta, pílulas, rótulo do dia, agrupamento, origem e repetidas da prévia |
| `auth.test.mjs` | contas, senha, sessões, rotação e reuso de refresh |
| `await-esquecido.test.mjs` | o portão da armadilha 58: nenhuma `Promise` usada como se fosse o valor |
| `backup.test.mjs` | fidelidade da cópia, **restauração real**, rotação, JSON |
| `banco.test.mjs` | a camada de dados sobre Postgres: transação, SAVEPOINT, `search_path` local |
| `camadas.test.mjs` | nenhum módulo de camada importa a raiz de `src/` (ADR-0048 §2) |
| `cadastro-checkout.test.mjs` | seleção de planos, Checkout e credenciais Stripe por ambiente |
| `cadastro-modo.test.mjs` | isolamento entre Stripe de teste e live antes da abertura ou reconciliação de Checkout |
| `cartao.test.mjs` | **regras 3, 4, 5 e 10**, projeção, invariantes |
| `cobranca.test.mjs` | idempotência do evento e entitlement **derivado** |
| `cobranca-risco.test.mjs` | webhook de risco assinado, fila cifrada, replay, associação por IDs, revisão auditada e autorização do operador |
| `banco-emprestimo.test.mjs` | de quem é o cliente emprestado do pool: `fechar()` no meio de uma transação não cruza o schema de dois assinantes |
| `banco.test.mjs` | `search_path` por transação, `RETURNING`, `int8` na borda, isolamento entre schemas |
| `conexao.test.mjs` | a quarta saída (Postgres): host só por variável de ambiente, smoke test |
| `datas.test.mjs` | fuso, virada de mês/ano, bissexto, ida e volta pt-BR |
| `deploy.test.mjs` | `Dockerfile` e volume; `migrar:frota` **fora** do entrypoint |
| `desempenho.test.mjs` | **50.000 lançamentos** |
| `expurgo-anexos.test.mjs` | CLI de expurgo, modo seco, isolamento e reversão do lote importado |
| `erro-do-cliente-http.test.mjs` | as 5 classes de erro do CLIENTE que respondiam 500 |
| `dominio.test.mjs` | contas, categorias, lançamentos, totais, audit log, FTS5 |
| `entrypoint-hospedado.test.mjs` | o `servidor-hospedado.mjs` DE VERDADE sobe, como processo |
| `exclusao-manual.test.mjs` | `assinante:excluir`: seco por default, 3 barreiras, sem PII |
| `estado-transacao.test.mjs` | snapshot de `/api/estado`, RLS e diagnóstico após falha SQL |
| `exclusao.test.mjs` | `DELETE /api/assinante`: frase, alvo e o disco conferido depois |
| `faixas-de-entrada.test.mjs` | os três pisos de entrada: parcela, faixa de datas, controle |
| `hospedado.test.mjs` | a pilha HTTP do modo hospedado, com as regras públicas |
| `importacao-historica.test.mjs` | vários meses por arquivo: natureza, parcelas, pagamento de fatura sem duplicar, transferência própria, estorno, desfazer por lote |
| `importacao-ocorrencias.test.mjs` | compras iguais preservadas por ocorrência, revisão explícita de sobreposição sem identificador, seleção parcial, replay e confirmações concorrentes |
| `importacao-normalizada.test.mjs` | ciclo sintético de PDF, OCR, CSV e OFX, reconciliação, revisão, deduplicação entre formatos e reversão |
| `open-finance.test.mjs` | sessão, consentimento, sincronização idempotente, isolamento, cifra e revogação do extrato fictício |
| `open-finance-dominio.test.mjs` | estados e regras do provedor fictício de Open Finance |
| `importacao-bancos.test.mjs` | Bradesco, Caixa, C6 Bank e Santander sintéticos: oito formatos por banco, ciclo completo, revisão de OCR e deduplicação entre formatos |
| `importacao-upload.test.mjs` | o ciclo inteiro: upload, prévia, confirmar, desfazer — e o arquivo de um assinante invisível para o outro |
| `importadores.test.mjs` | OFX, CSV, dedupe, lote atômico, desfazer |
| `csv-nubank.test.mjs` | CSV sintético de fatura com vírgula decimal, sinais e classificação |
| `interpretar.test.mjs` | o parser do assistente: valor, data, parcelas, sentido |
| `isolamento.test.mjs` | **o anti-vazamento entre assinantes** (ADR-0041 §4) |
| `limites-texto.test.mjs` | todo campo de texto livre tem teto, e a lista não envelhece |
| `identidade.test.mjs` | tokens e contraste AA da identidade, claro e escuro |
| `periodo.test.mjs` | períodos civis, semanas, bissextos e rótulos |
| `tema.test.mjs` | padrão claro e migração da preferência de aparência |
| `pecas.test.mjs` | escala das barras, rótulos do eixo, valores monetários e siglas |
| `resumo-dados.test.mjs` | séries, selos, saldo e leitura do Resumo por período |
| `lancamento-estado.test.mjs` | folha do +: chave por abertura, reenvio sem duplicar, sugestão e edição |
| `galeria.test.mjs` | galeria local só de leitura e separada da produção |
| `web-regressoes.test.mjs` | renderização sintética de Faturas e Conferir |
| `casca.test.mjs` | quatro áreas e compatibilidade dos favoritos |
| `planos-dados.test.mjs` | gasto contra orçamento, cobranças recorrentes e parcelas por mês |
| `mais.test.mjs` | estado do assistente e identificação da conta para exclusão |
| `localizacao.test.mjs` | idioma padrão, semente de categorias, datas e centavos exatos com BRL e USD |
| `localizacao-financeira.test.mjs` | apresentação financeira nos dois idiomas, lançamentos com payload equivalente e totais por moeda |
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
| `protecao-pg.test.mjs` | RLS no papel de execução, migração, saldos, faturas e restauração cifrada |
| `portal.test.mjs` | o portal de cobrança, e o `customer` que **não** vem do corpo |
| `primeiro-acesso.test.mjs` | seleção e retomada das etapas, dados da primeira conta e saldo em centavos |
| `propriedades.test.mjs` | 14 propriedades sobre dinheiro, datas, fatura e importação, com gerador próprio de semente fixa |
| `provisionar.test.mjs` | nasce um assinante, e a barreira do segundo dono fica de pé |
| `recorrencia.test.mjs` | assinaturas, orçamentos, fluxo de caixa |
| `relatorios.test.mjs` | os sete relatórios, regime declarado |
| `renda.test.mjs` | salário e rendas recorrentes; provisionar é seguro de repetir |
| `retencao-varredura.test.mjs` | a varredura dos 90 dias: **seca por default**, `forcar` barrado |
| `retencao.test.mjs` | exportação durante a retenção, com regra mais estreita |
| `rotacao.test.mjs` | **dois** segredos de webhook durante a janela de rotação |
| `segredo-access.test.mjs` | o access token vale em **todas** as instâncias da função, com `YF_SEGREDO_ACCESS` |
| `seguranca.test.mjs` | HTTP real: 401/403/405, CSP, traversal, bind |
| `sessao-tenant.test.mjs` | o access token é **de um assinante**, e de mais nenhum |
| `status-erro.test.mjs` | erro de disco na resolução de tenant é 500, não 404 |
| `stripe.test.mjs` | HMAC em tempo constante, janela de replay, rotação |
| `troca-plano.test.mjs` | Troca pelo titular, preço na moeda da assinatura e confirmação no Portal Stripe |
| `teto-monetario.test.mjs` | o teto de magnitude por lançamento, e a soma que não estoura |
| `checagem-entrega.test.mjs` | sonda privada de entrega, origem canônica e verificação do banco |
| `telegram-transporte.test.mjs` | falhas de rede, privacidade dos logs, edição repetida e limite de espera |
| `telegram-webhook.test.mjs` | segredo, idempotência e isolamento no webhook legado |
| `meta-vinculo.test.mjs` | webhooks assinados, isolamento por canal, recuperação, prévia e confirmação |
| `whatsapp-transporte.test.mjs` | configuração por ambiente, identidade BSUID, mídia, botões e estados de entrega da Cloud API simulada |
| `chat-financeiro-previa.test.mjs` | mensagens ambíguas com valor e período em português e inglês, com controles de despesas válidas |
| `telegram-vinculo.test.mjs` | sessão, vínculo, RLS, prévias e confirmação idempotente de comprovantes e faturas |
| `consulta-gastos.test.mjs` | consultas de gastos somente leitura, agregados e recorte por destinatário |
| `openrouter-toolcall.test.mjs` | contrato do modelo gratuito, privacidade da rota e validação da consulta |
| `contexto-chat-financeiro.test.mjs` | consentimento, ordem de mensagens e expiração do contexto cifrado |
| `plano-chat-financeiro.test.mjs` | validação do plano de consulta e continuidade entre períodos |
| `tenant.test.mjs` | a forma do identificador e a montagem do caminho, falhando fechado |
| `vazamento-caminho.test.mjs` | nenhuma resposta 2xx carrega o caminho do volume |
| `vazamento-erro.test.mjs` | o corpo de erro classificado por **destinatário** |
| `vazamento-infra.test.mjs` | só a rota de diagnóstico expõe dado do host (versão, plataforma) |
| `vercel-pacote.test.mjs` | o pacote da função leva os binários que o pdf.js carrega por `require` dinâmico |
| `webhook.test.mjs` | o webhook do Stripe pela pilha HTTP de verdade |
| `auth-revogacao-concorrencia.test.mjs` | bloqueio de tentativas paralelas e revogação da sessão atual preservando outro navegador |
| `admin-idempotencia.test.mjs` | criação concorrente/replay entrega a senha original uma vez por intenção, com resposta cifrada e isolamento por operador autor |
| `comprovante-campos-seguros.test.mjs` | campos estruturados do comprovante não são substituídos por números ou instruções do texto |
| `confiabilidade-financeira.test.mjs` | pagamentos concorrentes, edição protegida, recorrências, rollover, estorno, teto e reversão de importação |
| `envio-idempotente.test.mjs` | chave e conteúdo estáveis após resposta incerta nos formulários legados |
| `logout-revogacao.test.mjs` | resposta de logout espera o banco e propaga falha de revogação |
| `operacao-portatil.test.mjs` | recuperação autenticada portátil e exportação sem credenciais de autenticação |
| `parcelamentos-chave-http.test.mjs` | os dois caminhos HTTP exigem chave antes de tocar o banco |
| `parcelamentos-idempotencia.test.mjs` | replay cifrado, concorrência, rollback, isolamento e conversão idempotente de lançamento |
| `parcelamentos-lock.test.mjs` | edição e conversão concorrentes usam a mesma ordem de locks, com espera confirmada pelo PostgreSQL |
| `csv-limites.test.mjs` | teto de linhas, colunas e células impede expansão de CSV hostil, preservando 50 mil lançamentos válidos |
| `ciclo-tenant.test.mjs` | DROP e registro no mesmo commit, cache miss sem ressurreição, privilégios mínimos/RLS e disputa entre dois titulares com runtime de uma conexão |
| `seguranca-origem-cookie.test.mjs` | mutações exigem Origin do próprio Host e cookies de refresh homônimos são recusados como ambíguos |
| `reconciliacao-corrente.test.mjs` | resolução usa o saldo atual, serializa concorrência e preserva recusa e modo ignorar |
| `renovacao-sessao.test.mjs` | renovações simultâneas compartilham a mesma Promise, inclusive falha e nova tentativa |
| `stripe-reconciliacao.test.mjs` | eventos usam o estado remoto atual, preço e modo corretos, inclusive cancelamento antes de excluir |
| `telegram-retry-atomico.test.mjs` | falha de persistência permite reentrega sem perder mensagem ou duplicar efeito |
| `tls-pg.test.mjs` | URL não desliga TLS nem troca a CA; certificado incorreto é recusado no banco isolado |
| `auditoria-privacidade.test.mjs` | trilha conserva ação e operador sem perpetuar email do assinante excluído |
| `preparar-banco-protecao.test.mjs` | recriação conta tabelas físicas cifradas, falha fechado e bloqueia escritas entre contagem e decisão |
| `monitoramento-publico.test.mjs` | saúde e oferta precisam responder; rede, redirecionamento, contrato e latência falham sem publicar corpos ou credenciais |
| `direitos-assinante.test.mjs` | direitos autenticados sem acesso financeiro; suspensão exige protocolo cifrado autorizado pelo operador, restrito à sessão, e cancelamento Stripe antes de excluir |
| `transacoes-busca-plano.test.mjs` | busca em banco cifrado com uma avaliação do filtro, total correto em página vazia, filtros/ordens e isolamento RLS |
| `netlify-adaptador.test.mjs` | fronteira Request/Context preserva Response e nunca interpreta contexto da plataforma como resposta Node |
| `log-hospedado.test.mjs` | redação de falhas internas, ID de correlação e mensagens HTTP sanitizadas |
| `netlify-seguranca.test.mjs` | ambiente financeiro explícito, Stripe correto, segredos, CA, chaves e papéis obrigatórios; configuração ambígua recusada |
| `netlify-telegram.test.mjs` | webhook legado sem vínculo recusa antes de acessar um tenant na Netlify |

Para subir o servidor sem abrir o navegador:

```bash
npm run iniciar:hospedado
```

---

## Definition of Done

Verificado **por teste**, e não por leitura:

- [x] Dependências diretas e destinos externos listados em teste e ADR.
      As chamadas a APIs externas ficam em `src/integracoes/`.
- [x] Nenhum segredo versionado; `.env` fora do git; `.env.example` sem valor real
- [x] Isolamento por **schema** Postgres, nunca por coluna `tenant_id`;
      `search_path` nunca montado por concatenação
- [x] Importar OFX → categorizar → fechar → reabrir → dados intactos
- [x] Reimportar o mesmo arquivo → zero duplicatas
- [x] **Total de despesas do mês não muda ao registrar pagamento de fatura**
- [x] `node --test` passa inteiro
- [x] "Verificar integridade" reporta zero inconsistências, incluindo as
      invariantes de regra
- [x] Tabela de transações fluida com **50.000 registros sintéticos**
- [x] Migration aplicada é **imutável** (checksum); corrige-se com migration nova
- [x] `docs/schema.md` e `docs/decisoes.md` batendo com o código
- [x] Nenhum dado real em fixture, teste, log ou commit
- [x] CSP sem `unsafe-inline` — nenhum script, style ou handler inline no HTML

Dependem de uma pessoa, e **não** dá para automatizar aqui:

- [ ] **ciclo completo em sandbox**, do cadastro e Checkout hospedado ao webhook, provisionamento, uso, portal e atualização do acesso; conferir live sem cobrar
- [ ] **uma mensagem digitada no Telegram de verdade** virando pendência. O
      webhook está pronto e provado com entrega sintética contra o preview; o
      que falta é o token de um bot real

---

## Dependências

O servidor usa `pg` 8.23.0 e quatro dependências para OCR local, conforme o
ADR-0069. O lockfile fixa as versões. O portão em `tests/local.test.mjs`
confere as dependências diretas e os módulos que as importam. A suíte usa
o runner nativo `node --test`.

**Movimento no frontend:** o refino de06/12 foi recuperado do worktree de desenho e integrado ao app real: Motion15.0.1(MIT), servido pela mesma origem, faz os indicadores de abas, entrada de cartões, deslizamento de telas e contagem visual de valores. O bundle foi comparado byte a byte ao pacote oficial npm, com SRI e SHA256 registrados. A fonte Bricolage Grotesque(OFL) acompanha a Plus Jakarta Sans. Não há carregamento de CDN.

A camada visual mantém o número final no DOM e fora de aria-hidden; cópias animadas são decorativas. Ocultar valores, trocar para movimento reduzido ou esconder a aba encerra a contagem. Timers de segurança restauram o estado final se o motor parar. Falta de Motion mantém o aplicativo utilizável.

O portão VENDOR mede arquivo/versão/hash/licença, ausência de primitivas de rede/execução dinâmica e scripts self-only. O mapa HTTP serve o caminho exato do bundle; não foi aberto diretório arbitrário nem relaxada a CSP. O painel continua com seu módulo próprio. HUD, malha3D e som do tema antigo permanecem preservados no histórico; esses arquivos não constam da leva de refino encontrada de06/12.

---

## Segurança

⛔ **O modelo de ameaça mudou duas vezes, e este é o terceiro.** As cinco camadas
de `seguranca.mjs` foram desenhadas contra o primeiro — *"qualquer aba aberta no
meu navegador"* —, e quem lê o código sem esta seção conclui que elas cobrem os
outros dois. O modelo de hoje é **"qualquer pessoa na internet"**, e está inteiro
no ADR-0043.

| # | Camada | Falha vira |
|---|---|---|
| 1 | TLS terminado na plataforma; a função não escuta porta | — |
| 2 | guarda de método e caminho | `404` / `405` |
| 3 | allowlist do header `Host` (`YF_HOSTS`) | `403` |
| 4 | access token de titular, vinculado ao assinante | `401` |
| 5 | `Origin` + método em mutação (anti CSRF) | `403` / `405` |

⛔ **O `Host` vem de `x-forwarded-host` quando ele existe**, porque a plataforma
reescreve o `host` para o domínio interno do deploy. Isso só é seguro porque a
**borda sobrescreve** esse header — se o valor do cliente chegasse, forjá-lo
atravessaria a camada 3 inteira. Isso é comportamento de terceiro, então virou
**fumaça permanente** em `infra/medir-fumacas.mjs`, para acusar no dia em que
mudar.

**Duas rotas públicas, e só duas.** As duas são chamadas por servidores de
terceiros, que não têm sessão nossa, e as duas pagam o mesmo preço:
autenticação própria, conferida na própria rota, em tempo constante.

| rota | o que autentica |
|---|---|
| `POST /api/stripe/webhook` | HMAC-SHA256 do corpo cru, janela de 300 s |
| `POST /api/telegram/webhook` | `secret_token` no header, mínimo de 32 caracteres |

A pertinência exata dessas listas (`SEM_TOKEN`, `PLATAFORMA`, `SEM_ORIGEM`) tem
portão próprio. ⚠️ **Mudar qualquer uma delas torna uma rota pública**, é decisão
de segurança e exige ADR — o teste vai reprovar, e a reprovação é o portão
funcionando, não um teste a amansar.

### O que a suíte de fumaça mede no preview

```bash
node infra/medir-fumacas.mjs https://<host-do-preview>
```

Sete verificações: a interface carrega, rota de dados sem token dá 401, `Host`
forjado é recusado, `x-forwarded-host` forjado não atravessa a borda, mutação por
`GET` dá 405, os quatro cabeçalhos de resposta estão lá (com a CSP sem
`unsafe-inline`), e o webhook do Stripe com assinatura inválida dá 400.

⚠️ **Ela não avalia CSP nem executa script** — `fetch` não é navegador. Um script
inline bloqueado chegaria ali como um 200 impecável. Essa parte continua sendo um
passo com navegador de verdade.

---

## Seus dados

- Ficam num **schema Postgres só seu** (`tenant_<slug>`), no projeto Supabase do
  deploy. Nunca em `public`, nunca misturados com os de outro assinante.
- O que a cobrança sabe fica no schema `registro`, separado por construção
  (regra 11).
- Os bytes de um extrato enviado ficam **dentro do seu schema**, com data de
  expurgo na própria linha (30 dias).
- Cancelou? A retenção é de **90 dias com exportação disponível**, e depois o
  schema inteiro cai — `drop schema … cascade` leva tudo junto, inclusive os
  anexos, porque eles nunca estiveram fora dele.
- Nenhum dado real entra em teste, fixture, log ou commit. As fixtures são 100%
  sintéticas.
- **Nenhuma PII em log.** Nem e-mail de titular, nem e-mail de operador.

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

Mande **"Uber 23"** no chat e o lançamento aparece na *Caixa de entrada*,
categorizado. Vale texto, foto de comprovante e áudio.

> ⛔ **Ele funcionava por LONG POLLING, e não funciona mais assim.** O parágrafo
> antigo dizia que o polling era *"a única forma de ter bot sem expor este app,
> que escuta só em 127.0.0.1"*. Aquela restrição morreu com o modo local: o app
> **é** uma URL pública agora — e uma função serverless não pode manter uma
> conexão aberta por 60 segundos, porque não existe processo entre invocações.
>
> O que entra no lugar é `POST /api/telegram/webhook`. **ADR-0063 §3.**

**Como ligar:**

1. no Telegram, fale com **@BotFather** e mande `/newbot` → ele devolve o token;
2. fale com **@userinfobot** → ele devolve o seu id numérico;
3. gere um segredo de webhook com 32 caracteres ou mais;
4. declare as três variáveis (ver `.env.example`, que traz o `curl` do
   `setWebhook` pronto):

```
TELEGRAM_BOT_TOKEN=123456:AAH...
TELEGRAM_CHAT_ID=987654321
TELEGRAM_WEBHOOK_SECRET=<32+ caracteres>
```

5. registre o webhook no Telegram, apontando para `https://<host>/api/telegram/webhook`;
6. em **Ajustes**, ligue `assistente_ativo`.

⛔ **`TELEGRAM_CHAT_ID` não é opcional.** O token identifica o **bot**, não o
interlocutor: sem ele, qualquer pessoa que descubra o nome do bot lança despesa
no seu banco. Mensagem de outro remetente é ignorada **em silêncio** — responder
"não autorizado" confirmaria a um estranho que o bot é de alguém e está ativo.

⚠️ **Sem `TELEGRAM_WEBHOOK_SECRET` a rota responde 404, e não 401.** Uma rota
pública que responde 401 confirma que existe algo atrás dela.

⚠️ **A rota só existe no modo de um assinante.** Um bot tem um token e um chat, e
não carrega de quem é a mensagem; num deploy multi-assinante ela responde 404.

**O que ele entende:**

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
direto o que tiver valor, conta, categoria **e** confiança ≥ 80. Há um caso de
teste para cada uma das quatro condições.

⛔ **A reentrega não duplica.** O Telegram reenvia tudo o que não for 2xx, e a
plataforma pode invocar a função duas vezes para a mesma entrega. O `update_id`
é gravado **antes** do trabalho, em `telegram_updates`, e reprocessar vira
violação de chave primária.

### Leitura de foto de nota por IA — opt-in dentro do opt-in

Desligada em dois níveis: `assistente_ia` nas configurações **e**
`ANTHROPIC_API_KEY`. Faltando qualquer um, a foto vira pendência com o anexo
guardado para você preencher à mão.

⛔ **O anexo vai para `arquivos_importados`** — a mesma tabela `bytea` do
extrato, dentro do seu schema, com o mesmo prazo de 30 dias. E não para uma
tabela nova: duas tabelas de bytes com prazos diferentes é como se descobre,
meses depois, que só uma estava sendo limpa.

Ligada, o que sai desta instância é **a imagem da nota e o texto da mensagem** —
e nada mais: saldo, extrato, nomes de conta e histórico não são enviados. A
categoria continua saindo do **seu** histórico; o modelo só lê o que está na foto.

---

## Pluggy (Open Finance) — NÃO existe, e não vai existir

Houve um plano de integrar a Pluggy para trazer lançamentos do banco
automaticamente. **Ele foi abandonado, e o app não tem essa integração.**

O cliente que falaria com `api.pluggy.ai` saiu na Fase 7; o resíduo — três
tabelas vazias, três chaves de configuração e as variáveis do `.env` — saiu na
Fase L. A decisão está no **ADR-0054**.

**Como os lançamentos entram, então:** pelos importadores de arquivo (OFX, CSV de
conta, CSV de fatura, PDF de fatura), pelo assistente, ou digitados. Todos passam
pela mesma pré-visualização e pelo mesmo dedupe.

Não existe API oficial do Nubank para pessoa física, e a `pynubank` está morta
desde ago/2023 — o banco passou a exigir verificação facial. **Não vou tentar
usá-la**: não funciona e cria risco de bloqueio da conta.

Os testes verificam a ausência de identificadores da Pluggy no código e a
lista fechada de saídas de rede por módulo de integração.

---

## Estrutura

```
financas/
├─ api/proxy.mjs          A FUNÇÃO — a API inteira, num arquivo
│                          ⚠️ o nome ficou; ele deixou de ser proxy na Fase O
├─ servidor-hospedado.mjs  o mesmo app como PROCESSO (o segundo alvo, não legado)
├─ vercel.json             rewrites de /api/* e os cabeçalhos de segurança
├─ src/
│  ├─ app.mjs             montagem: prepararBanco, criarContexto, criarServidor
│  ├─ core/               money · datas · banco · conexao · esquemas · tenant
│  │                      migracoes · backup · exclusao · assinantes · modo · log
│  ├─ migrations-pg/      bootstrap/ · registro/ · tenant/
│  │                      ⛔ três conjuntos, numeração INDEPENDENTE
│  ├─ dominio/            contas · categorias · transacoes · importacao
│  │                      faturas · parcelamentos · reconciliacao · assinaturas
│  │                      orcamentos · fluxo · relatorios · invariantes
│  │                      auditoria · auth · admin · cobranca
│  │                      entrada · interpretar · categorizar · assistente
│  ├─ importadores/       ofx · csv · pdf-fatura · dedupe
│  ├─ integracoes/        stripe · telegram · ia
│  │                      ← os TRÊS únicos módulos que podem falar com a rede,
│  │                        e cada um recebe o `fetch` por parâmetro
│  ├─ http/               seguranca.mjs · rotas.mjs · api.mjs · tenants.mjs
│  ├─ ferramentas/        preparar-banco · migrar-frota · backup-agora
│  │                      varrer-retencao · senha-admin · limpar-schemas-de-teste
│  └─ web/                index.html · admin.html · app.js · telas.js  (sem bundler)
│     └─ vendor/          Motion fixo + MIT + licenças das fontes
├─ infra/                 medidores: espelho, fumaças, alcance de fs, frota
├─ tests/                 node --test, contra um Postgres de verdade
├─ fixtures/              100% sintéticas
└─ docs/                  schema.md · decisoes.md · admin.md · ANDAMENTO-FASE-*.md
```

⚠️ **`src/migrations/` (SQLite) não existe mais no caminho do produto.** Dois
portões liam dele até a Fase R, e por isso nunca conferiram o schema que de fato
nasce — achado C-2.

---

## Fases

| Fase | Escopo | Estado |
|---|---|---|
| **0–7** | o app local completo: banco, importadores, faturas, projeção, relatórios, assistente | **✅** |
| **A–L** | SaaS: assinantes, cobrança, autenticação, painel, retenção, exclusão | **✅** |
| **M–O** | a troca do chão: Postgres/Supabase, a API dentro do Vercel, o modo local morre | **✅** |
| **P–Q** | isolamento medido, e o vazamento por `search_path` (B-4) | **✅** |
| **R** | a suíte volta ao verde, a importação religa por `bytea`, o banco de produção nasce | **✅** |
| **S** | o preview responde, o assistente volta por webhook, a documentação para de mentir | **✅ parcial** |

O [registro de estabilização](docs/ESTABILIZACAO-2026-12-15.md) reúne as
correções verificadas e o roteiro de aceite em HML. A documentação da
[Fase S](docs/ANDAMENTO-FASE-S.md) registra a execução histórica.

### Galeria de desenvolvimento

`node infra/galeria/servidor.mjs` ou configuração `galeria` de `.claude/launch.json`.
Abra `http://127.0.0.1:8750/galeria/pecas.html`. Dados inventados, sem banco,
somente loopback e mutações recusadas. A galeria fica fora de `src/web/`.

Com a galeria no ar, as regressões de navegador ficam em
`infra/galeria/conferir-navegacao.mjs` (casca, parte 1),
`infra/galeria/conferir-parte-2.mjs` (Resumo nos quatro períodos e folha do +) e
`infra/galeria/conferir-parte-3.mjs` (Lançamentos: lista por dia, busca, filtros,
abas, Faturas, Importar, Conferir e retorno de foco pelo teclado).
Cada arquivo é uma função `async (page) => …` para o `browser_run_code` do
Playwright, sem dependência no projeto; os envios da folha são interceptados
antes da rede, e a galeria continua recusando qualquer gravação.

O registro da Parte 3 reúne as regressões e as capturas das quatro abas em
375 e 1280 px, em claro e escuro.
[Execução da Parte 3](docs/superpowers/execucoes/2026-11-17-redesenho-3.md)
