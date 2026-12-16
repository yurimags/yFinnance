# Privacidade e tratamento de documentos — conferência técnica de 07/12/2026

Este texto descreve o candidato e os ambientes observados. Antes da oferta pública,
faltam os prazos das cópias históricas e dos logs nos fornecedores e o
procedimento comprovado de atendimento. O titular confirmou como controlador
**Yuri Magalhães de Souza** e contato público **ytechyuri@gmail.com**.
Não é uma declaração de conformidade jurídica nem uma política pública aprovada.

## Dados e finalidade

O yFinnance trata cadastro, verificadores de senha, sessões, contas, transações,
faturas, orçamentos, recorrências, arquivos importados e vínculos de mensagens
para oferecer controle financeiro, autenticação e revisão de comprovantes.
Os valores dos arquivos podem conter dados pessoais de terceiros. O titular deve
conferir a prévia antes de confirmar e evitar documentos alheios desnecessários.

O cadastro e o ciclo comercial vigentes usam Stripe Checkout e o portal do Stripe.
O servidor recebe identificadores de cliente, assinatura e eventos de cobrança.
O app não recebe o número completo do cartão digitado no Checkout. O lançamento
live não está liberado: falta comprovar integralmente o ciclo hospedado em sandbox
e configurar o webhook live correto, sem fazer cobranças reais nesta execução.

O candidato também mantém triagem cifrada de reembolsos, disputas e avisos de
fraude do Stripe, com identificadores do evento/objetos, vínculo confirmado
quando disponível, situação e nota do operador. Essa fila não reembolsa nem
modifica o acesso automaticamente. Ocorrências sem vínculo podem chegar após
excluir a conta e não recriam o titular; registros/notas operacionais não são
automaticamente apagados pela exclusão. Sua retenção e o tratamento nas cópias
devem entrar na política operacional pendente, sem inventar um prazo de expurgo.

## Serviços utilizados e canais

- **Vercel:** produção anterior preservada e uma homologação separada. O plano
  Hobby não foi convertido em hospedagem comercial paga nesta execução.
- **Netlify:** destino comercial gratuito preparado, com site de homologação
  real publicado no Free Legacy, função na região padrão Ohio/EUA. Isso ainda
  não significa corte da produção. Documentos enviados para OCR passam pelo
  servidor; “OCR local” significa sem envio a um modelo externo de IA, não
  processamento exclusivo no aparelho do titular.
- **Supabase/PostgreSQL:** armazenamento por schema, RLS forçada e conteúdo
  financeiro cifrado na aplicação/banco, conforme as migrations de proteção.
- **Neon/PostgreSQL:** homologação Free separada, com dados exclusivamente
  sintéticos e chaves próprias. Não recebeu cópias pessoais da produção.
- **Stripe:** Checkout, gestão da assinatura, portal e eventos de cobrança.
- **Telegram:** quando vinculado e habilitado, recebe as mensagens e anexos
  enviados ao bot; o servidor baixa o arquivo para preparar uma prévia. Desvincular
  no app não apaga automaticamente o histórico mantido no Telegram.
- **Meta/WhatsApp/Instagram:** integrações implementadas, ainda sem liberação de
  lançamento e prova completa de entrega nesta execução. Não anunciar funcionamento
  público. A decisão de adiamento está registrada abaixo.
- **Gmail/Google:** recebe pedidos de suporte no contato público fornecido pelo
  controlador. O envio não autentica o remetente nem autoriza redefinir acesso.

Atualização de escopo em 07/12/2026: o titular decidiu expressamente deixar
WhatsApp e Instagram para depois. Ambos ficam desabilitados no lançamento,
sem alegação de funcionamento. A decisão dispensa sua prova como portão deste
corte; preserva as implementações e as pendências de fornecedor para retomada.

IA externa permanece desligada; Open Finance permanece em pausa. O OCR com
Tesseract/pdf.js funciona no servidor. Habilitar OpenRouter, NVIDIA ou outro
provedor exigiria autorização, informação do destinatário/modelo, condições de uso,
tratamento/transferência dos dados e consentimento adequado quando aplicável.
O botão de IA só deve aparecer quando o servidor autorizar essa disponibilidade.

## Retenção, acesso e exclusão

Os bytes dos documentos têm vencimento de 30 dias registrado no banco. O candidato
possui CLI de inventário/expurgo, mas não há rotina agendada comprovada; não afirmar
apagamento automático em 30 dias antes de ativar e monitorar essa rotina.

O titular ativo pode exportar os dados e pedir exclusão. A exportação exclui hashes
de autenticação e tabelas internas. A exclusão com assinatura vinculada exige
confirmação do cancelamento no Stripe antes da remoção. Falha da integração preserva
os dados e permite nova tentativa, para evitar cobrança sem acesso à conta.

Contas canceladas preservam exportação durante a retenção prevista nos ADRs.
O ADR-0072 permite exportação e exclusão autenticadas também após licença
vencida e inadimplência, sem reabrir o financeiro. Sob suspensão de segurança,
o titular solicita protocolo cifrado, que o operador pode autorizar ou recusar;
a autorização fica restrita à sessão e à suspensão correspondentes. A exclusão
continua dependendo de cancelamento confirmado no Stripe. Esse circuito foi
ensaiado com dados sintéticos; a operação da fila e o procedimento de
verificação de legitimidade ainda precisam ser comprovados. A identificação
e o contato acima foram confirmados, sem simular atendimento ou recuperação.
Consulte [Direitos do titular](DIREITOS-DO-TITULAR.md).

Backups, WAL/PITR, logs e históricos nos canais têm ciclos de vida próprios.
Antes de reconectar um banco restaurado ao serviço, a operação confere um
diário de exclusões confirmadas independente da cópia, reaplica as exclusões
que o snapshot antecede e verifica a ausência dos titulares e esquemas.
Sem evidência de cobertura e autenticidade desse diário, o destino permanece
isolado. O procedimento foi exercitado com dados sintéticos. Os prazos reais
por destino e a custódia do diário de produção aguardam comprovação.
[Ensaio e inventário de 16/12/2026](evidencias/prd-google-windows-2026-12-16/recuperacao-privacidade.md).

Referências executáveis e evidências: [operação e recuperação](OPERACAO-RECUPERACAO.md),
[registro único](EXECUCAO-LANCAMENTO-2026-12-07.md). Os pontos em aberto acima são
portões de lançamento, não limitações aceitas pelo titular.
