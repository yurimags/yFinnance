# Direitos do titular autenticado

O acesso está em **Perfil → Meus dados**, inclusive quando a inicialização do
financeiro responde 402. Não é preciso recuperar a assinatura ou usar o produto
financeiro para pedir a exclusão ou baixar os dados. Os endpoints continuam
exigindo uma sessão ativa vinculada à própria conta. O pedido não libera contas,
lançamentos, relatórios nem sessões encerradas.

Sem suspensão de segurança, a tela oferece download JSON e exclusão confirmada.
Inadimplência, licença vencida e cancelamento não exigem atendimento manual para
essas ações. Exportação de conta cancelada cujo prazo de retenção venceu continua
indisponível. Exclusão conserva a frase literal e a conta da sessão; se houver
assinatura Stripe, confirma e cancela antes de apagar os dados. Falha no Stripe
mantém os dados e permite repetir.

## Conta sob revisão de segurança

1. Na mesma sessão autenticada, abra Meus dados e escolha solicitar cópia ou
   solicitar exclusão. Não há campo de documentos, financeiro, e-mail ou texto
   livre; o servidor obtém a identidade da sessão e o vínculo da conta.
2. Anote o protocolo apresentado e use Atualizar andamento nessa tela. O
   protocolo não autentica nem permite acesso em outra conta ou sessão.
3. Depois de uma autorização do operador, a mesma sessão pode baixar a cópia ou
   confirmar a exclusão. O financeiro continua bloqueado. Se a resposta de
   download se perder, é possível repetir sem obter nova autorização.
4. Uma nova entrada ou outra sessão não herda a autorização. Se a sessão antiga
   não estiver mais disponível, registre novo pedido após autenticar novamente.
   Isso não reativa a sessão encerrada. Uma recusa permanece visível e permite
   registrar novo pedido.

Este fluxo só existe para quem consegue autenticar. Não promete recuperar acesso
perdido nem constitui verificação de identidade fora da sessão. Não foi criado
endereço de contato, identificação jurídica ou destinatário de alerta fictício.

## Atendimento pelo operador

No painel de administração, abra **Direitos dos titulares**. A lista apresenta os
100 pedidos mais recentes, protocolo, conta, identificador do usuário, tipo,
data e estado. Não mostra hash da família, token, e-mail do titular nem conteúdo
financeiro. O operador continua autenticado pela sessão administrativa normal;
um access token de titular não permite abrir a fila ou decidir um pedido.

Antes de autorizar, confira a legitimidade do pedido no contexto da conta e da
sessão indicada, conforme o procedimento de segurança adotado pelo controlador.
O sistema prova apenas que a solicitação veio de uma sessão válida; não afirma
ter conferido documento ou identidade externa. A confirmação de Autorizar avisa
qual direito será liberado e que a suspensão permanece. Recusar apresenta ao
titular um resultado de não autorização, sem inventar impedimento jurídico.

A decisão é idempotente e auditada na mesma transação. Tentativa de substituir
uma decisão já tomada por outra é recusada. Alteração da suspensão torna inválida
a autorização anterior. O operador não baixa dados nem apaga a conta pelo botão
de decisão: libera exclusivamente a ação posterior da sessão solicitante. Não
marcar o atendimento como realizado fora do que foi efetivamente disponibilizado.

A fila deve ser acompanhada pela operação do serviço. Esta implementação não
atribui pessoa responsável, não cria prazo contratual de atendimento e não
comprova entrega de alerta externo. A ausência desses elementos permanece no
registro operacional; a existência do formulário não serve como prova deles.

## Verificação e corte

Referência de política: [ADR-0072](decisoes.md). Migration do registro:
`009-solicitacoes-direitos.sql`, imutável após aplicada. Em 07/12, ela foi aplicada
somente ao laboratório sintético após resguardo nativo; publicação e qualquer
migration remota ficam sob coordenação do corte. Não se usou dado real em teste.

As regressões reais cobrem exportação/exclusão nos estados restritos, suspensão,
protocolo duplicado, isolamento de sessão/conta, recusa e autorização
administrativa, cifras/RLS, repetição de download e cancelamento Stripe antes da
exclusão. Consulte a [evidência](evidencias/lancamento-2026-12-07/direitos-assinante.md).
