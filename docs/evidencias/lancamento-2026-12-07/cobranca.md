# Cobrança e cadastro — 07/12/2026

Trabalho no candidato `main + v2` em
`C:/Users/yuri_/.codex/worktrees/yfinnance-lancamento/financas`, sem commit.
Referências: `docs/ETAPA-1-PROTECAO.md`, relatórios das etapas 2 a 4,
`docs/decisoes.md` ADR-0068, `docs/auditoria/13-triagem.md` (AUD-005/N-4),
`docs/auditoria/06-stripe-best-practices.md` (A6-01 a A6-05).

## Contas e configuração consultadas

O primeiro comando de conta no conector foi `list_available_accounts_or_orgs`.
Confirmou `acct_1U5DPz2MjwEX0arv`, **yTech sandbox**, `livemode:false`, e
`acct_1U5DPo2MxD6YAe57`, **yTech**, `livemode:true`.
Depois da nova autorização da conexão, a lista passou a conter apenas a sandbox.

| Alvo | Consulta confirmada |
|---|---|
| Sandbox | Preço ativo `price_1UiS1k2MjwEX0arv3LJ3q8TT`, BRL 1.990 centavos/mês |
| Sandbox | Endpoint habilitado `we_1UiRkV2MjwEX0arvzJ2qzUVk`, `https://yfinnance-stripe-preview.vercel.app/api/stripe/webhook`, versão `2025-02-24.acacia` |
| Sandbox | Sete eventos: Checkout completed/async_payment_succeeded; subscription created/updated/deleted; invoice payment_failed/payment_succeeded |
| Live, somente GET | Preço ativo `price_1UiS3r2MxD6YAe57XVCO770e`, BRL 1.990 centavos/mês |
| Live, somente GET | `GET /v1/webhook_endpoints` devolveu `data:[]`, `has_more:false` |

Nenhum endpoint existente foi alterado. A configuração live precisa de um endpoint
antes de liberar vendas. O arquivo `stripe-webhook-live.json` prepara o corpo da
operação, sem executá-la nem conter segredo. A versão mantém a usada na sandbox;
o parser suporta também o vínculo de fatura em `parent.subscription_details`.

## Defeitos corrigidos

- O empate de `created` em segundos já não faz `payment_failed` vencer um
  cancelamento. Sem consulta remota, empate favorece o estado que revoga acesso;
  com Stripe configurado, o estado atual consultado prevalece sobre o snapshot.
- O webhook usa lock transacional por cliente antes de consultar a assinatura.
  Um pagamento antigo não reativa uma assinatura atualmente cancelada. Uma
  recuperação atual pode limpar a inadimplência mesmo com evento mais antigo.
  `ultimo_evento_em` preserva o maior instante para auditoria.
- O vínculo exige assinatura e cliente coerentes. Uma assinatura excedente do
  mesmo cliente não substitui a assinatura registrada. Faturas avulsas e faturas
  pagas de e-mails desconhecidos não criam assinantes: o nascimento exige Checkout.
- Checkout, assinatura e evento conferem ambiente, preço e quantidade. Mudança
  da assinatura vinculada para fora do plano configurado passa a `pendente`,
  removendo acesso. Outro cliente ou ambiente não altera a conta.
- `invoice.paid`, `customer.subscription.paused` e `.resumed` foram acrescentados
  aos eventos tratados, mantendo os anteriores. Consultas remotas têm limite de 15s.
- `cancelarAntesDeExcluir` confere assinatura, cliente e modo com GET antes de
  cancelar. Estado local `cancelada` não dispensa essa confirmação. Status remoto
  `canceled`/`incomplete_expired` permite repetir a exclusão sem outro DELETE.
  Um 404 falha fechado: também pode significar chave de outra conta ou modo.
  DELETE usa `prorate:false` e `invoice_now:false` e exige resposta `canceled`.
- O cadastro grava usuário e primeira sessão atomicamente sob lock. Reentrega
  autentica a senha existente; não substitui a senha pela prova do Checkout.

O agente responsável por `src/http/api.mjs` integrou as opções Stripe ao webhook
e o helper de cancelamento ao titular e operador; este agente não editou essa API.

## Ensaio remoto gratuito, somente sandbox

Conta e modo reafirmados antes de escrever. Sem e-mail, telefone ou cartão;
nenhuma mensagem enviada e nenhum serviço pago contratado.

1. Criado cliente sintético `cus_VlXqVUUFvkVUVj`, com nome identificando o ensaio.
2. Criada assinatura `sub_1Uk0ma2MjwEX0arvc6mB3XSU`, com o preço da sandbox,
   trial de 14 dias e `missing_payment_method:cancel`: resposta `trialing`,
   `livemode:false`, `trial_end:1797855159`.
3. Cancelamento explícito com `prorate:false`, `invoice_now:false`: `canceled`,
   `ended_at:1796645611`. GET posterior confirmou o mesmo estado, sem meio de pagamento.
4. Fatura de trial `in_1Uk0ma2MjwEX0arvUO89sXX6`: `paid`, `livemode:false`,
   `amount_due:0`, `amount_paid:0`, `currency:brl`.

O cliente sintético permanece identificado e sua única assinatura está cancelada.
Não foi feita venda live, cartão real, renovação cobrada, reembolso ou repasse.
Esse ensaio prova o contrato real de trial/cancelamento; não prova entrega do
webhook remoto ao candidato local. As entregas e reentregas foram verificadas
pelos testes HTTP locais com assinatura válida e transporte Stripe dublado.
O conector localizou criação de test clock, mas não disponibilizou avanço nas
buscas efetuadas; expiração automática de 14 dias não foi simulada remotamente.

## Verificação local

Banco novo e isolado Docker PostgreSQL 17.6, TLS, `127.0.0.1:55437`,
`yf_lancamento_sintetico`; `.env` sintético preparado pelo coordenador. Nenhum
teste usou banco remoto ou `.env` antigo. A primeira tentativa recebeu EACCES do
sandbox de execução; foi repetida com a permissão de acesso ao loopback.

| Comando | Resultado |
|---|---|
| `node --test tests/stripe.test.mjs tests/stripe-reconciliacao.test.mjs` | 35/35 passaram |
| `node --import=./tests/setup.mjs --test --test-concurrency=1 tests/assinantes.test.mjs` | 15/15 passaram na execução agrupada |
| `node --import=./tests/setup.mjs --test --test-concurrency=1 tests/cobranca.test.mjs tests/cadastro.test.mjs tests/exclusao.test.mjs` | 39/39 passaram |

Na primeira execução agrupada, cadastro retornou 409 porque a fixture HTTP
devolvia Checkout quando o código passou a consultar assinatura. A fixture foi
completada com a assinatura e os testes repetidos passaram. Regressões novas
cobrem empate nas duas ordens, recuperação com evento antigo, concorrência,
reentrega, fatura avulsa, assinatura excedente, preço removido, modo/cliente
divergentes, cancelamento confirmado e senha de cadastro preservada.

## Pendências para liberação

Confirmar a versão final dos testes após a integração de todas as frentes.
Criar endpoint live e guardar o segredo exclusivamente na configuração sensível
do ambiente, depois dos critérios de liberação. Acrescentar os três novos eventos
ao endpoint sandbox antes do ensaio final do candidato publicado. Não há mutação
live autorizada nesta frente. Stripe Tax não foi habilitado: continua condicionado
à decisão fiscal e aos registros ativos, conforme a configuração atual.

## Integração final da exclusão com o webhook

Os dois blocos de exclusão na API mantêm `comClienteStripeBloqueado` desde o
cancelamento remoto até a remoção do registro. Dentro do lock, a conta é relida;
mudança do cliente Stripe provoca 409. Checkout atrasado espera a exclusão e
consulta a assinatura já cancelada antes de decidir sobre nascimento da conta.

A regressão usa pool PG separado com três conexões e observa em `pg_locks` o
webhook esperando. Não ocorre consulta remota antes do commit da exclusão nem
conta recriada depois. Stripe é dublado nesse teste.

O ensaio expôs espera circular no fallback local: o registro mantinha a única
conexão do runtime enquanto `dropSchema` pedia outra do mesmo pool. O fallback
de `poolProvisionamento` agora possui pool próprio de uma conexão, com a mesma
URL local; não altera TLS/CA ou a exigência de credencial própria em produção.
Exclusão e reconciliação passaram juntas em 16/16 testes depois da correção.

## Ajustes após a primeira suíte completa

O relatório `suite-2026-12-07T13-25-36-393Z.tap` expôs fixtures anteriores à
consulta autoritativa: Checkout sem `cs_test_...`, ambiente não declarado,
ausência de transporte de assinatura na rotação e retorno de sessão de portal
no GET de assinatura. Foram completadas em `webhook`, `rotacao` e `portal`, sem
remover casos ou reduzir as asserções de efeito, assinatura, reentrega ou sigilo.

O teste AUD-005 agora comprova GET antes de DELETE e registro ainda existente
ao cancelar, além dos parâmetros sem prorrateio/fatura final. O caso antigo de
404 foi atualizado para a decisão de falhar fechado: confirma 502 com registro
e acesso aos dados preservados. Depois, status remoto `canceled` confirmado
permite repetir a exclusão com GET, sem novo DELETE.

Também foi encontrado defeito real: `criarServidor` usa `buscarStripe:null`
quando não há transporte injetado. Esse nulo chegava à integração e impedia o
default HTTP, causando 500 `cliente HTTP indisponível`. O chamador normaliza
`null` para `undefined`. O teste de recuperação por estado atual reproduziu o
erro antes e passou depois, com `buscarStripe:null` e `fetch` global dublado;
nenhuma requisição externa real foi feita.

Validação final:
`node --import=./tests/setup.mjs --test --test-concurrency=3 tests/portal.test.mjs tests/rotacao.test.mjs tests/webhook.test.mjs tests/cobranca.test.mjs`
— **66/66 passaram, zero falhas e zero skips**. `git diff --check` sem erros.
