# Triagem de risco Stripe — especificação e plano

Autorização do coordenador em 07/12/2026: implementar observação de refund, disputa e early fraud warning com fila operador real; nenhuma ação financeira ou de entitlement automática. A escolha de implementação abaixo é técnica, dentro desse escopo, sem redefinir política comercial.

## Desenho

Os três eventos passam pela mesma verificação HMAC antes de um ramo separado no orquestrador. O evento e uma ocorrência cifrada no registro são gravados na mesma transação, com event_id único. Consultas Stripe GET resolvem evento→Charge→Invoice→Subscription para o grafo Acacia; suportar também o vínculo moderno direto de Invoice, sem casar por email/metadata. IDs/mode/customer incoerentes não autorizam associação. Falhas transitórias remotas revertem a reserva para permitir retry; grafo sem assinatura/tenant fica explicitamente sem associação na fila. Nenhum schema financeiro é provisionado.

Delimitação técnica: a implementação não atualiza a versão do cliente REST e usa o grafo Acacia autorizado. Se Charge.invoice não vier, preserva a ocorrência na fila como sem vínculo para o operador, sem adivinhar assinatura por cliente. Uma migração para versões que exigem PaymentIntent/InvoicePayments pede a ampliação explícita desse resolvedor e suas fixtures antes de mudar a versão; não afirmar associação automática universal. O conector listou InvoicePayments, mas a busca de referência não trouxe o contrato aninhado suficiente para acrescentá-lo sem conjectura nesta entrega.

Tabela aditiva010 cobranca_riscos com IDs de evento/objeto/cobrança/assinatura/cliente, tipo, tenant opcional, pendente/revisada, datas e nota mínima. Dados não essenciais do payload não são persistidos. Cifra e RLS seguem utilitários existentes. Não apagar registros automaticamente ou inventar retenção. Fila com limite/paginação; somente operadores autenticados da plataforma na raiz podem listar/resolver. Nota obrigatória10–500 caracteres, instrução sem dados pessoais. Resolver sob rowlock e auditoria na mesma transação; retry da revisão não duplica trilha. A revisão apenas registra trabalho concluído pelo operador, sem chamar Stripe.

Interface usa botão Riscos de cobrança no topo existente, lista tipo/evento/conta/situação e mostra associação ausente. Modal pede nota e confirmação explícita de conferência no Stripe, e explica que registrar revisão não faz reembolso/cancelamento nem muda acesso. Texto entra por textContent; nenhum HTML de payload.

Adendo autorizado: lookup403/404 não prende o alerta em retries eternos. Grava pendência sem associação/IDs inferidos, com objeto do evento assinado cifrado e motivo mínimo. Rede/500/transientes continuam revertendo reserva para retry. Não ampliar a chave restrita automaticamente.

## Alternativas consideradas

Somente log não cria fila acompanhável. Usar motivo livre do ledger como banco de estado dificulta revisão concorrente e auditoria; rejeitado. Fila aditiva separada conserva ledger e decisões existentes; escolhida. Alertas externos, canais pagos e automação comercial excluídos.

## Plano TDD

- [ ] Regressão HTTP assinada demonstra que evento de risco legítimo precisa aparecer na fila; RED contra código atual.
- [ ] Implementar grafo GET validado, migration010 cifrada/RLS e ingestão idempotente sem alterar assinante.
- [ ] Regressões: três tipos; parcial/total; replay concorrente; modo errado; graph/customer cruzado; desconhecido sem email; falha remota+retry; assinante permanece inalterado.
- [ ] API admin listar/resolver com nota/trilha, 401 semadmin e isolamento de host/tenant; revisão repetida/concorrente única.
- [ ] Interface operacional no painel, testes focalizados e regressões cobranca/webhook/cadastro/admin locais. Root roda suíte final e prova humana do painel.

## Limites de entrega

Somente PostgreSQL TLS de laboratório127.0.0.1:55437/yf_lancamento_sintetico, schemas sintéticos descartáveis. Sem migrar homologação ou produção, Stripe writes, push/deploy ou mensagens. Migration010 exige backup+preflight do registro antes da aplicação remota pelo responsável. Não afirmar que alertas foram entregues ou consumidos apenas por testes de código.
