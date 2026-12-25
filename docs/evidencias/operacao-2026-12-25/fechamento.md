# Fechamento operacional de 25/12/2026

## Diário de exclusões

A revisão `598e22b` registra [o aceite em HML](diario-aceite.json) e a fila de promoção. O mesmo arquivo SQL foi aplicado nos dois ambientes com SHA-256 `1995b287a0f30d9ed64eb0e08b99863c901a2524e645e593e66ea7dc7de5150c`. O recibo também registra o hash do Git com quebras de linha LF. A diferença entre os dois arquivos corresponde somente às quebras de linha.

Antes da promoção foram conferidos os domínios, a versão da aplicação, os planos gratuitos, TLS, as permissões do operador, RLS e os checksums das 21 migrações do registro e 13 de cada titular. HML usava PostgreSQL 18.7 e PRD 17.6, ambos com margem de conexões. A instalação não alterou preços, credenciais, domínios ou o pacote web.

O ensaio de instalação e reversão passou nos dois destinos em transação descartada. Em HML, a criação e remoção de uma conta sintética passaram nas 16 verificações. O diário passou de zero para um evento. A captura abriu as duas cápsulas cifradas, reconheceu exatamente uma exclusão e recusou um corte divergente. Em PRD, o diário iniciou com zero eventos, as identidades existentes foram cobertas e os dois gatilhos foram conferidos. Não houve exclusão de teste em produção.

A captura local usa material separado por ambiente. O Agendador executou com sucesso as tarefas de PRD e HML. Os intervalos escolhidos foram 15 minutos e seis horas respectivamente. O gatilho do banco registra a exclusão dentro da própria transação, mesmo sem o computador ligado. A captura local e o monitor dependem do Windows e da sessão disponível.

O ensaio em PostgreSQL descartável sem rede reproduziu a exclusão após uma cópia, restaurou o banco e reaplicou a exclusão apenas para a identidade histórica correta. A segunda aplicação não removeu outra conta. O procedimento de corte e as restrições de recuperação constam do [runbook](../../OPERACAO-RECUPERACAO.md). Não há reconstrução retroativa de exclusões anteriores à instalação.

## Recuperação e cópia externa

A primeira recuperação após a inclusão do diário encontrou diferença entre permissões padrão explícitas e sua representação nula após a restauração. A revisão `67a8272` recompõe essas permissões somente no clone descartável e somente se a representação esperada reproduzir o resumo autenticado do catálogo inteiro. O verificador confere de novo o catálogo efetivo e todos os demais resumos. O restaurador privado e o arquivo executado têm SHA-256 `ecf31730358d797966009350b25b1f18e70fcc1549019d410af4d28d5b4333d3`.

O mesmo pacote foi restaurado diretamente e pelo agendador. A segunda execução durou 45,4 segundos, confirmou a integridade das 134 tabelas e não consultou a origem. Os contêineres e o volume descartável foram removidos. As cinco tarefas terminaram com código zero. A regressão final passou em 48 de 48 testes de operação, monitoramento, empacotamento e galeria.

Foram preservados dois ZIPs cifrados, um anterior ao diário e outro posterior, e uma cápsula cifrada do diário de produção. A pasta privada do Drive pessoal e os arquivos tinham somente o proprietário. O download de cada um foi comparado integralmente com o original local. O ensaio usou a cópia local equivalente. Não foram enviados kits, senhas ou lacres ao Drive. O monitor alerta se a última prova do ZIP passar de sete dias ou se o diário local avançar além da cópia externa. Ele verifica a prova e os hashes locais, sem consultar o Drive em tempo real. A transferência desta rodada não é uma sincronização automática.

## Parecer e limites

A supervisão condicionou a promoção à atualização do restaurador e ao registro do evento de HML. As duas condições foram atendidas. A segurança conferiu os controles de acesso, e o QA validou a reconciliação com casos negativos. O RH técnico recomendou manter os responsáveis após as correções e a nova prova.

- [Custódia](custodia.md) com dois kits cifrados e verificados. Ainda falta comprovar a recuperação sem o computador ou perfil original.
- [Telegram](telegram-final.md) com rascunho real aceito pela API. A entrega permanente precisa de chats exclusivos de teste.
- A atualização das cópias externas depende de nova execução do envio. Não foi ativado serviço pago.
