# Cobrança: reavaliação e triagem de risco R3

Autorização recebida em 07/12/2026: observação e fila operador idempotente/cifrada para reembolso, disputa e aviso de fraude; sem política financeira automática. [Especificação e plano](./cobranca-risco-especificacao-r3.md). Nenhuma escrita Stripe, migração remota, gasto, email, push ou deploy foi feita nesta frente.

## Achado confirmado e correção

A revisão de auditoria13/06 e ADR0068 encontrou que os três eventos de risco retornavam `aplicar:false`, motivo `tipo não tratado`. Não havia fila nem consulta operador de `stripe_eventos`; log genérico `sem efeito` não proporcionava triagem. Isso é lacuna de observação, independentemente da decisão comercial sobre reembolso ou bloqueio. A skill Stripe atual e a [documentação de eventos de assinaturas](https://docs.stripe.com/billing/subscriptions/webhooks#refund-events) orientam tratar os sinais de risco e associá-los pelo grafo de recursos.

Agora `src/cobranca.mjs` encaminha os três tipos ao ramo `src/dominio/cobranca-risco.mjs`, após a verificação HMAC existente na API. Reserva de event_id no ledger e ocorrência cifrada são atômicas; rede/500/transientes revertem ambos para permitir retry. Em403/404, a ocorrência fica pendente sem vínculo, preservando apenas o objeto_id autenticado e um motivo operacional genérico para conferência no Workbench; não adivinha tenant/customer/subscription. Cada evento legítimo distinto conserva sua ocorrência, inclusive reembolsos parciais posteriores da mesma cobrança. Nenhum valor é lançado no banco financeiro do titular.

`src/integracoes/stripe-risco.mjs` consulta somente GETs: charge.refunded consulta Charge; disputa/early warning consulta seu próprio objeto e seu Charge. O grafo Acacia liga Charge.invoice, Invoice.subscription, Subscription.customer; também lê o campo moderno direto Invoice.parent.subscription_details.subscription. Verifica ID, modo e coerência de cliente em cada salto. Não usa email ou metadata. Sem assinatura/vínculo local, a ocorrência continua na fila explicitamente sem associação; divergência não concede associação.

Limite explícito: não foi atualizada a versão global do REST; a implementação garante esse grafo Acacia autorizado. Se Charge.invoice não estiver presente, a ocorrência permanece para revisão sem vínculo. A associação por PaymentIntent/InvoicePayments de outros contratos exige ampliação e fixtures antes de mudar a versão; não foi alegado suporte universal. A criação do endpoint preparado conserva Acacia por instrução do coordenador.

## Fila de operador

Migration010 aditiva cria `registro.cobranca_riscos`, sem alterar migrations anteriores, usando `util.cifrar_tabela_v1` e RLS forçada. Payload bruto, email, cartão e documentos não são persistidos. IDs de evento/tenant são estruturais; tipo, objetos Stripe, estado, nota e datas ficam cifrados. Não há FK que apague a ocorrência ao excluir o titular: pode chegar depois da exclusão ou exigir análise sem vínculo. Retenção operacional dessa trilha precisa permanecer descrita na política e rotina do controlador; nenhum expurgo ou prazo foi inventado.

`GET /api/admin/cobranca/riscos` lista pendentes/revisados/todos, com paginação e limite1–100. `POST /api/admin/cobranca/riscos/:id/resolver` exige nota10–500 caracteres, confirmação explícita `conferido_no_stripe:true` e sessão de operador na raiz. Rowlock, alteração para revisada e trilha administrativa append-only ocorrem na mesma transação; replay da revisão retorna o registro existente, sem segunda trilha. Nenhuma chamada Stripe ocorre ao revisar.

O painel ganhou botão **Riscos de cobrança**, filtros, página seguinte e modal com nota. O texto afirma que a revisão não faz reembolso/cancelamento nem muda acesso. Os dados da API são inseridos por componentes textContent. Não foi conectado canal externo ou monitor automático; o operador precisa abrir e consumir a fila. A prova humana de consumo do painel cabe ao coordenador e não foi substituída por testes de código.

## Ciclo de assinatura reavaliado

Sem novo defeito material identificado por esta revisão nos caminhos já corrigidos: PK/transação para reentrega, lock por cliente antes da consulta autoritativa, vínculo assinatura+cliente, preço/mode/quantidade, empate do created, graça sem extensão a cada falha, consulta antes de apagar e 404 remoto fail-closed. A exclusão titular e a do operador compartilham lock com webhook; cancelamento remoto precisa ser confirmado antes do efeito local.

As descrições históricas de auditoria13 AUD005 (“404 não trava”) e N4 (“painel não cancela”) não retratam o código atual; não foram convertidas em nova decisão nem reescritas nesta frente. A regra comercial segue sem cancelamento ou refund automático por sinal de risco.

Prova hospedada do ramo trial sem cartão está em [Alfa](./cobranca-hospedada-r3-clock.md): Stripe cancelado, ledger aplicado uma vez e interface restrita observada pelo coordenador. [Beta](./cobranca-hospedada-r3-beta.md) separa provisionamento confirmado de UI pendente; fatura inicial zero não demonstra renovação paga.

## Verificação e limites

RED antes da fonte: webhook assinado respondeu200, porém GET da fila404; a regressão falhou por ausência real da fila. Primeiro GREEN1/1. Focal ampliado: **9/9**, zero skips, 22,7s no laboratório TLS127.0.0.1:55437/yf_lancamento_sintetico. Casos cobrem os três tipos, partial/full distintos, replay e revisão concorrentes, cifra/RLS com role runtime/escopo errado, modo/ID divergente, grafo cruzado, erro remoto+retry e autorização/paginação. Asserção conserva integralmente o registro do assinante e todas as chamadas simuladas Stripe são GET.

`tests/stripe.test.mjs` + `tests/stripe-reconciliacao.test.mjs`: **35/35**, zero skips. Sintaxe API/admin e `git diff --check` aprovados. Os TAPs focais estão no diretório ignorado `.vercel/cobranca-risco-*-r3.tap`; resultados finais da regressão ampliada e suíte integral pertencem ao fechamento do coordenador.

Regressão ampliada `admin.test`, `cadastro.test`, `cobranca.test`, `webhook.test`: **77/77**, zero skips, 103,2s (Node24 disponível no host, antes do último ajuste403/404). Esse resultado não foi apresentado como prova do runtime de produção.

Após o ajuste autorizado403/404: RED documentado em `.vercel/cobranca-risco-fallback-red-r3.tap` mostrou502 quando a nova regressão exigia retenção200. GREEN com confirmação de conferência e exclusão: **22/22** em `.vercel/cobranca-risco-fallback-green-r3.tap`. A exclusão HTTP cancela/apaga schema+registro apesar da ocorrência existente; reentrega e novo evento posterior não recriam conta/schema, não reabrem acesso e a ocorrência nova fica sem tenant. A ocorrência anterior conserva apenas seu vínculo histórico aleatório e dados operacionais cifrados, conforme documentado acima.

Reexecução com runtime suportado **Node22.23.5 portátil**: `cobranca-risco.test.mjs` + `exclusao.test.mjs` passaram **22/22**. Na mesma chamada, `local.test.mjs` teve um erro apenas documental: o parser procura “Versão atual” e eu havia escrito “Versão atual do candidato”. O documento foi corrigido sem mudar a guarda; rerun Node22 de `local.test.mjs` passou **29/29**, zero skips. O resolvedor de risco não declara outro default fetch: `chamar` existente continua sendo a única saída HTTP real. `docs/schema.md` documenta010/tabela e README recebeu somente a linha da nova suíte autorizada.

Fonte congelada e laboratório liberado ao coordenador após essas verificações. Nenhum teste global foi iniciado por este agente para concorrer com o fechamento; a suíte integral Node22 e a prova humana de consumo da fila continuam com o coordenador.

## Correção arquitetural após a suíte integral

A suíte integral do coordenador encontrou duas falhas de camadas causadas pelo módulo novo na raiz, além de duas falhas de startup do registro permanente v9 aguardando resguardo/migration010. A classificação de camadas estava correta: `http/api.mjs` não deve ganhar outra exceção para biblioteca de raiz.

RED reproduzido em Node22: camadas4/6, acusando `src/cobranca-risco.mjs` sem classificação e `http/api.mjs → cobranca-risco.mjs` fora da travessia permitida. O módulo foi movido para `src/dominio/cobranca-risco.mjs`, junto ao domínio administrativo; imports relativos e referências desta evidência foram atualizados. O módulo depende somente de core, integrações Stripe e auditoria de domínio, sem http/app/provisionamento, portanto não introduz a seta de volta que fecharia ciclo. Nenhuma allowlist ou teste de camadas foi alterado.

GREEN Node22 após mudança: camadas6/6; guarda de await8/8; risco+exclusão+local51/51, zero skips, 46,94s (`.vercel/cobranca-risco-camadas-node22-r3.tap`). Fonte congelada novamente, sem processos pendentes, e laboratório liberado ao coordenador. EntryPoint, registro permanente, resguardo, bootstrap e autorização de migração não foram alterados por esta correção. A guarda de startup permanece ativa e a aplicação010 no laboratório é responsabilidade do coordenador após backup.

Na primeira regressão ampliada houve51/52: o teste de evento desconhecido usava early_fraud_warning, que agora tem tratamento e requer configuração. A fixture passou a `payment_intent.created`, preservando o contrato de ignorar tipo fora do escopo, enquanto a nova suíte exige fila para o aviso de fraude. Nenhum teto/assert de segurança foi removido.

## Preflight antes da ativação remota

- Backup e autorização operacional antes de migrar o registro para010; nenhum banco remoto foi migrado por este agente.
- Conferir capacidade da chave restrita atual antes da ativação; nenhuma ampliação automática. Leituras de Charges/Disputes/Early Fraud Warnings permitem associação automática. A falta de permissão403 ou objeto ausente404 retém alerta cifrado sem vínculo, com conferência manual obrigatória antes de revisar; rede/500 mantém retry. Não conceder poderes de refund.
- Confirmar conta, endpoint, versão e instalação segura do signing secret. [Parâmetros Netlify sandbox](./stripe-webhook-netlify-sandbox-r3.json) preparados, não executados:13eventos após implantação da fila, sem wildcard ou Connect.
- Nova prova do painel consumindo/revisando um risco e suíte integral após estas fontes. Nenhuma conclusão de alertas externos entregues ou produção liberada.

Conector atual contém somente yTech sandbox; o acesso live continua ausente. Nenhuma tentativa de contornar isso ou obter segredos foi feita.
