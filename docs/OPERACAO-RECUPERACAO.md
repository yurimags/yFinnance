# Operação, recuperação e privacidade do yFinnance

Este runbook descreve procedimentos disponíveis. A existência dos comandos não comprova agendamento, notificação, cópia externa ou restauração. O resultado verificado de 07/12/2026 está em [operacao-canais.md](evidencias/lancamento-2026-12-07/operacao-canais.md).

## Estado operacional em 25/12/2026

A [agenda local e os alertas](evidencias/operacao-2026-12-25/monitoramento.md) e o [ensaio de recuperação](evidencias/operacao-2026-12-25/backup.md) substituem as pendências históricas de ativação no Windows. O [Telegram](evidencias/operacao-2026-12-25/telegram.md) tem verificação de transporte e limitações separadas. A proteção independente do computador continua pendente.

Os [scripts Windows](../infra/operacao/windows) são modelos de implantação. Não rode a agenda de dentro do Git. A instalação ativa usa uma cópia em pasta privada, restrita à conta do operador e SYSTEM. A pasta contém os cinco scripts na raiz, Node 22 em `bin`, PowerShell 7 em `runtime`, os módulos de operação em `infra/operacao` e as dependências locais do projeto. A tarefa de monitor usa Windows PowerShell para acionar o histórico de notificações. O backup usa o contexto Docker Desktop local e a imagem PostgreSQL já disponível pelo digest verificado. Os recibos e os pacotes nunca entram no repositório.

Para diagnosticar, confira o resultado e a próxima execução das tarefas com `Get-ScheduledTask -TaskName 'yFinnance-*' | Get-ScheduledTaskInfo`. O código zero indica conclusão bem-sucedida. Em caso de erro, consulte o último recibo no diretório privado, verifique espaço e disponibilidade do Docker e execute novamente a tarefa correspondente. Faça primeiro o backup, depois o ensaio de recuperação e por último o monitor. Cada tarefa deve terminar antes da seguinte. O ensaio usa apenas um destino descartável. Não promova um banco restaurado sem conferir as exclusões posteriores à cópia.

## Diário, cópia externa e chaves em 25/12/2026

A [evidência do fechamento](evidencias/operacao-2026-12-25/fechamento.md) atualiza as limitações anteriores. A cópia local é diária. O envio ao Drive pessoal é uma operação separada. O conector não instala um cliente de sincronização. Só considere uma nova cópia externa válida após conferir as permissões privadas da pasta e do arquivo, baixar o objeto e comparar todos os bytes. Nunca coloque os kits ou seus lacres no destino dos dados.

1. Na pasta privada da operação, use `preparar-externo.ps1` com o runtime PowerShell 7. O script exige ensaio de recuperação aprovado para a mesma cópia e reconfere os hashes. Se a cópia mudou, rode primeiro a tarefa de recuperação. O ZIP contém três arquivos cifrados e o índice de integridade. Preserve o anterior até validar o novo.
2. O [diário](../infra/operacao/diario-exclusoes.sql) foi instalado uma única vez por ambiente, separadamente das migrações do aplicativo. Não repita a instalação. A [reversão](../infra/operacao/diario-reverter.sql) recusa origens divergentes ou com eventos. Cópias anteriores à instalação não possuem o marcador e não podem ser reconciliadas automaticamente.
3. As tarefas `yFinnance-Diario-prd` e `yFinnance-Diario-hml` usam a pasta privada `%LOCALAPPDATA%\yFinnance\diario-20261225`. Confira `ultimo.json`, `atual.yfdiario` e o histórico por posição no subdiretório do ambiente. A captura é somente leitura e usa chaves distintas. Uma nova exclusão invalida o estado de atualização da cópia externa do diário. O monitor alerta sobre essa diferença, sobre atraso superior a 45 minutos em PRD ou sete horas em HML, e sobre prova de cópia externa com mais de sete dias. Não faz consulta remota ao Drive.
4. Antes de liberar qualquer banco restaurado, interrompa escritas na origem, obtenha um corte final independente, capture o diário correspondente e autentique-o com a chave própria. Confira origem, posição e instante de corte. Compare o prefixo do diário restaurado com o final. A [reconciliação](../infra/operacao/diario-exclusoes.mjs) exige um adaptador do banco isolado que confira a identidade histórica, remova somente a geração afetada e confirme a ausência do registro e do esquema correspondente. Confira também os eventos de contas criadas e removidas depois da cópia. Mantenha o destino isolado se houver lacunas, se faltar o corte final ou se o histórico reconciliado não corresponder ao original. O [ensaio sintético](../infra/operacao/diario-ensaio.mjs) usa um banco temporário, nunca o banco ativo.
5. Consulte o [procedimento de custódia](evidencias/operacao-2026-12-25/custodia.md) antes de qualquer troca de perfil, máquina ou chaves. Os lacres locais ainda dependem do perfil Windows.

## Preparação do operador

- Use credencial própria do operador, CA verificada e alvo explícito. Não reutilize `.env` de outro checkout. Não copie senhas para terminal, histórico, relatório ou conversa.
- Defina `YF_DIR_BACKUPS` em armazenamento persistente restrito. O CLI de backup grava em `<raiz>/tenant_<slug>/`; arquivos antigos na raiz permanecem preservados e precisam de inventário separado.
- Confirme `YF_CHAVES_DADOS`, `YF_VERSAO_CHAVE_DADOS` e `YF_CHAVE_INDICES` no processo antes da cópia hospedada. O CLI recusa a ausência das chaves antes de conectar ou escrever. O formato lógico legado permanece apenas para compatibilidade e testes de restauração. Não use exportação JSON como resguardo: ela exclui verificadores de senha, sessões e tabelas internas.

## Rotina proposta e prova de funcionamento

A cadência proposta é backup diário, inventário diário de retenção e ensaio mensal de recuperação. O titular precisa confirmar o RPO e RTO aceitáveis; não há compromisso medido de recuperação nesta evidência. Um operador e um destino de alertas precisam ser escolhidos por quem detém o serviço, sem atribuição fictícia no documento.

1. No host externo que ficará ligado, execute `npm run backup -- <tenant>` para cada assinante enumerado e autorizado, com chaves e diretório persistente. Capture apenas horário, código de saída, versão do candidato, contagem e digest do resguardo. Inclua o registro e um dump nativo da frota quando a estratégia exigir reconstruir DDL e papéis; o backup lógico de tenant sozinho não cobre o desastre da plataforma.
2. Confirme abertura autenticada e última cópia de **cada** schema. O corte de migração não equivale ao backup diário; uma cópia antiga e não vazia pode estar íntegra e ainda perder todas as escritas posteriores. Alertar por cópia ausente, mais de 24 h, falha no comando e execução ausente.
3. Execute `node src/ferramentas/expurgar-anexos.mjs <tenant> --json` para enumerar anexos vencidos em cada schema. O default é seco. Código 2 informa pendência; código 1, falha. A aplicação deliberada usa `--aplicar` e deve ser autorizada para o alvo e a política. O comando não agenda e não apaga contas.
4. Execute `npm run retencao:varrer -- --json` em modo seco para contas canceladas. Código 2 significa retenção vencida sem aplicação; 3 significa registro vazio e exige conferir alvo. `--aplicar` destrói contas vencidas; não adicionar automaticamente a esta auditoria.
5. No agendador externo, registre comando, identidade, fuso, próxima execução, última execução e exit code. Configure alerta também para falta de heartbeat, não apenas falha retornada. Simule falha sem dados reais e comprove recebimento no destino escolhido. Execute duas ocorrências reais de backup antes de marcar a rotina ativa.

Não há configuração de cron em `vercel.json` deste candidato. O agendador não deve ser um timer da função web: cada réplica poderia disparar exclusões. Sem acesso ao host e ao destino de alerta, a rotina permanece pendente.

## Recuperação fora do perfil Windows

O arquivo `chaves-e-papeis.dpapi` depende do perfil Windows. Copiá-lo junto ao `.yfbackup` para outro computador não torna a recuperação portátil. Os scripts desta alteração oferecem um pacote autenticado por AES-256-GCM com chave derivada por scrypt e parâmetros fixos; precisam da frase secreta do titular, guardada separadamente em cofre acessível no desastre.

No PowerShell 7 do perfil que consegue abrir o DPAPI, execute com destino novo em volume de recuperação externo ao repositório:

```powershell
./infra/operacao/exportar-recuperacao-dpapi.ps1 `
  -ArquivoDpapi "$env:LOCALAPPDATA/yFinnance/etapa-1/producao/chaves-e-papeis.dpapi" `
  -ArquivoCa "$env:LOCALAPPDATA/yFinnance/etapa-1/producao/prod-ca-2021.crt" `
  -Destino 'E:/recuperacao-yf/chaves.yfrecovery'
```

O script pede a frase secreta duas vezes, abre o DPAPI apenas em memória, incorpora a CA e grava somente material cifrado. Recusa sobrescrever destino existente. Restrinja a ACL do destino no Windows e armazene cópia em local separado da máquina; `mode 0600` do Node não substitui ACL no Windows. O pacote contém material administrativo sensível mesmo cifrado. O cofre, a frase e o disco externo não foram provisionados por esta execução.

Em outro perfil ou plataforma com Node 22+, `abrirMaterial(pacote, senha)` de `infra/operacao/recuperacao-portatil.mjs` devolve o material em memória, sem dependência de Windows/DPAPI. A CLI `validar <arquivo>` lê `{"senha":"..."}` apenas da entrada padrão e imprime somente sucesso/erro. Nunca escreva essa entrada no histórico; use prompt protegido ou integração do cofre. O pacote guarda `chavesEPapeis.dados`, `indice`, `runtime`, `provisionador` e CA. A versão de chave correspondente aos resguardos conferidos é 1; preserve todas as versões após futuras rotações. Não adivinhe credenciais de conexão: as chaves não preservam servidor, identificador do projeto ou papéis completos. Registre esses metadados públicos e o procedimento de obtenção da credencial do operador no cofre.

Portabilidade só estará concluída após o titular gerar o pacote real, guardá-lo fora deste computador, reabri-lo em outro perfil e restaurar um resguardo em Postgres isolado. O teste sintético do módulo é prova de funcionamento do formato; não substitui esses quatro passos.

## Ensaio de restauração isolada

O ensaio executado está em `evidencias/lancamento-2026-12-07/restauracao-nativa.json`.
Reprodução local, depois de preparar o laboratório e a QA sintética:
`node infra/operacao/ensaiar-restauracao-local.mjs`. Ele verifica o alvo fixo,
restaura DDL/dados/papéis em container novo sem rede, confere saldos/faturas
sob `yf_runtime` e remove somente esse container identificado. Resguardos
sintéticos permanecem em `.vercel/resguardo-nativo-*`, fora do Git. Não executá-lo
com dados reais nem confundir essa prova com recuperação do cofre de produção.

1. Use PostgreSQL 17 compatível em banco novo sem dados reais, CA verificada, schema e papéis do candidato, com chaves próprias sintéticas. Preserve o alvo e o pacote necessários para reproduzir o ensaio.
2. Gere usuário, transações, pagamento, fatura e anexo sintéticos; tire resguardo autenticado. Altere os dados sintéticos depois da cópia e restaure com `npm run restaurar:tenant -- <tenant> <arquivo>`.
3. Compare contagens, saldos, total da fatura, bytes do anexo, integridade e acesso isolado de outro assinante antes/depois. Confirme autenticação recusada com senha/chave errada e que a trilha anterior de auditoria permanece. Registre o tempo para estimar RTO e o instante da cópia para RPO.
4. Para disaster recovery nativo, restaure DDL e dados com `pg_restore` em outro banco isolado. Restauração lógica de tenant não prova recuperação dos papéis e do registro. Não conecte scripts de ensaio ao banco de produção; não restaure resguardos reais neste laboratório sintético.

## Exclusão e cópias históricas

O esquema e o registro atual do assinante saem juntos na exclusão. Resguardos,
logs e históricos mantêm seus próprios ciclos de vida. O inventário atualizado
e a medição com dados sintéticos estão no [ensaio de recuperação e privacidade
de 16/12/2026](evidencias/prd-google-windows-2026-12-16/recuperacao-privacidade.md).

### Liberação do banco recuperado

1. Mantenha o destino isolado, sem credenciais de aplicação em uso, tráfego
   público, webhooks ou permissões de clientes. Confira a autenticidade da
   cópia, o instante do snapshot, o ambiente, a versão do esquema, as chaves e
   os papéis.
2. Obtenha no repositório operacional independente do backup o diário
   autenticado das exclusões confirmadas do ambiente depois do snapshot.
   Registre somente o identificador interno estável, o instante, o ambiente
   e a confirmação de conclusão. Controle acesso e audite a custódia. Preserve
   o diário por todo o intervalo em que as cópias correspondentes puderem ser
   restauradas. Se a cobertura, autenticidade ou origem do diário não puder
   ser comprovada, mantenha o destino isolado.
3. Ainda no destino isolado, confira a correspondência da identidade histórica.
   Reaplique as exclusões confirmadas usando a rotina de exclusão da aplicação
   para limpar o registro e o esquema de cada conta restaurada. Confirme a
   ausência dos dois, inclusive quando a conta já não estiver presente.
   A restauração pode recuperar registros antigos de sessão, vínculo ou fila.
   Confira que os registros que podem dar acesso aos titulares excluídos
   desapareceram e revise as filas antes de religar integrações.
4. Confira autenticação, RLS, contagens, integridade e saldos em uma conta
   sintética preservada. Capture instantes, contagens sem identificação
   pessoal e resultado antes de liberar tráfego. Uma divergência mantém o
   destino isolado. O [ensaio](evidencias/prd-google-windows-2026-12-16/recuperacao-privacidade.md)
   demonstra esse passo com um diário sintético. Em produção, a custódia e
   cobertura desse diário, a rotina de inventário e o alerta ainda precisam
   ser comprovados.

## Corte e retorno com banco cifrado

A branch de validação `lancamento/validacao-2026-12-07` tem deploy Git automático
desabilitado especificamente em `vercel.json`, conforme o [contrato da Vercel](https://vercel.com/docs/project-configuration/git-configuration).
Isso permite guardar a revisão no Git sem iniciar Preview com variáveis antigas
e banco de isolamento não comprovado. Não altera o comportamento da main. Depois
de configurar homologação isolada, usar deploy explícito no projeto/conta
conferidos, ou remover esse bloqueio da branch em alteração validada. Um push
dessa branch não é uma publicação e não resolve a indisponibilidade do preview.

Antes de qualquer alteração remota, confirmar projeto/conta Vercel e ref do banco
no registro da execução. Nunca inferir o alvo pelo rótulo “dev”. Guardar os IDs de
deploy e hashes, o inventário de versões de chaves e o instante do resguardo. A
revisão anterior 5166078 não é um retorno compatível após migrations novas: já
recusa históricos com migrations ausentes, como demonstrou o preview antigo.

1. Cumprir os portões comerciais, operacionais e de canais; preparar janela sem
   escritas, inclusive webhooks e consumidores. Não trocar domínio enquanto houver
   escrita em um dos lados sem uma estratégia ensaiada de reconciliação.
2. Gerar resguardo cifrado por tenant, do registro e dump nativo que inclua DDL e
   papéis. Autenticar os arquivos, copiar as chaves de todas as versões para o
   destino de recuperação e comprovar restauração isolada. A cópia local DPAPI
   sozinha não atende esse requisito.
3. Revisar o diff das migrations e os grants mínimos. Executar bootstrap/migrations
   com a identidade de provisionamento/operador adequada, CA verificada e URLs
   explícitas. Conferir histórico, checksums, RLS, views e permissões depois.
   Nunca editar uma migration já aplicada nem desativar guardas de integridade.
4. Criar deploy de produção sem promover alias. Conferir saúde, login, isolamento,
   revogação, CRUD sintético, envio idempotente, importação e integrações habilitadas.
   Promover apenas o ID conferido; registrar alias, revisão e horário.
5. Acompanhar inicialmente saúde, 5xx, latência, webhooks e autorização. Qualquer
   acesso cruzado, duplicação financeira, falha de login ou cobrança/provisionamento
   interrompe a liberação. Não inventar uma janela de observação concluída.
6. Retorno de código exige pacote com **todas** as migrations já presentes no banco
   e compatível com a cifra e as chaves atuais. Preferir correção aditiva/rollback
   de código compatível. Restaurar snapshot antigo depois de novas escritas perde
   dinheiro e eventos: só após suspender escritas, resguardar o estado novo e
   reconciliar essas escritas em ambiente isolado. Um simples alias para 5166078
   não é plano de recuperação válido para este candidato.

## Suporte e recuperação de acesso

Não pedir senhas, chaves ou documentos financeiros em chat aberto. Operador deve
verificar a identidade pelo procedimento adotado pelo controlador, registrar a
ação e revogar sessões quando cabível. O procedimento técnico para recuperar um
operador perdido está em [admin.md](admin.md), incluindo criação de substituto e
desativação do antigo. Não alterar ADMIN_SENHA_HASH esperando substituir um
operador existente: o bootstrap preserva contas existentes por desenho.

O titular confirmou Yuri Magalhães de Souza como controlador e
ytechyuri@gmail.com como contato público de suporte. Essa identificação não
comprova atendimento, recuperação de acesso ou recebimento de alertas. O
critério de verificação do titular e a prova do circuito continuam necessários
antes de declarar suporte/recuperação de acesso em produção prontos.

## Entrega dos canais

**Decisão posterior do titular, 07/12/2026:** WhatsApp e Instagram ficam para
depois do lançamento. Os requisitos abaixo permanecem o roteiro de sua futura
liberação, não portões deste corte. Devem permanecer desligados e sem promessa
de disponibilidade pública. Telegram continua no escopo. Open Finance segue
em pausa e IA externa desligada.

Telegram requer `getMe`, `getWebhookInfo` atual (URL, fila e erro), assinatura/segredo incorreto recusado e prova no chat de teste de texto, foto, PDF, edição e confirmação, reentrega sem duplicação e revogação. O bot existir e o token abrir no DPAPI não comprovam a entrega atual.

WhatsApp requer credencial válida no mesmo sandbox do ensaio, permissões da WABA e número correto, respostas `delivered` e visíveis ao testador, inclusive TXT e link para WAV incompatível, com link aberto pelo chat. O aceite da Graph API sozinho não basta: a etapa 4 registrou `failed/130497` depois do aceite. Consulte o [chamado 29508307565502431](https://business.facebook.com/direct-support/case-detail/29508307565502431/) em leitura, sem novo envio ao suporte.

Para a retomada futura do Instagram, após o lançamento adiado pelo titular: conta profissional de teste, papel de testador, configuração de login compatível, permissões e token precisam existir antes do Direct e do teste entre canais. Depois, provar vínculo, texto, imagem/documentos, revisão, confirmação, duplicação, revogação e separação de titular/canal. Não habilitar nenhum canal apenas por testes simulados. Sem acesso ao painel ou à conta de teste, registre o bloqueio concreto e preserve os webhooks desabilitados no destino público.


## Executor portátil e agenda privada preparados nesta retomada

A prova dos novos cenários e das execuções reais sintéticas está em
[backup-recorrente.md](evidencias/lancamento-2026-12-07/backup-recorrente.md).
O teste existente inteiro tem16casos aprovados. A implementação não ativa agenda.

`infra/operacao/rotina-backup.mjs copiar <config.json>` exige uma configuração
`yf-rotina-backup-1` com `alvo:{host,porta,banco}`, diretório absoluto privado,
`maxIdadeHoras:24` e `verificadores` públicos por versão. Segredos entram só no
processo: `YF_BACKUP_DATABASE_URL` (credencial operacional própria), `YF_PG_CA`,
`YF_CHAVES_DADOS`, `YF_VERSAO_CHAVE_DADOS`, `YF_CHAVE_INDICES`. Nenhuma URL
é inferida do `.env` do app. O cliente binário recebe senha por ambiente, CA
em arquivo temporário e `verify-full`; o passfile padrão do perfil é desativado.
Use pg_dump compatível com a versão do servidor. A configuração pode apontar
`cliente.pgDump`/`cliente.pgDumpall` para os executáveis instalados. O wrapper
`cliente-pg-docker.sh` usa imagem oficial PostgreSQL por digest, sem portas ou
senha em argumentos. O driver `docker-laboratorio` só aceita o laboratório
sintético exato com label/imagem/bind conferidos; nunca é fallback para produção.

A cópia nativa completa inclui DDL, sequências e dados físicos. Papéis são
copiados sem senhas; credenciais operacionais e versões de chaves continuam no
cofre separado. O executor só oferece sucesso após abrir os dois envelopes GCM;
faz lock, assinatura do recibo e gravação atômica do estado. Não apaga cópias
anteriores nem migra/expurga o banco. O teto é128MiB de saída nativa por arquivo;
se ultrapassado, falha e exige revisar capacidade/destino, sem guardar cópia
parcial como sucesso. O formato traz bytes nativos em base64 dentro do envelope;
considere essa expansão no armazenamento. `abrirArquivoNativo` só devolve bytes
depois da autenticação final; nunca entregar fluxo não autenticado ao restaurador.

`node infra/operacao/rotina-backup.mjs conferir <config.json>` é a sentinela local.
Não carrega segredo nem conecta banco; exige recibo assinado, alvo, prazo e
arquivos. Pode rodar em Linux ou outro computador. Os verificadores públicos
vêm de `publicasDeMonitoramento(configuracaoDeChaves(...))` no ambiente seguro do
operador; gravá-los na configuração sem imprimir material privado. Conservar
verificadores e chaves de todas as versões ainda presentes nas cópias.

O destino privado dedicado `yurimags/yFinnance-operacao` está alinhado com a
coordenação. A criação e a ativação ainda não ocorreram. Não reutilizar os
outros repositórios particulares nem conceder acesso desse repositório à
Netlify, que só foi autorizada para yFinnance. Modelos revisáveis e inativos:
`infra/operacao/modelos/backup-privado.yml.example` e
`infra/operacao/modelos/sentinela-privada.yml.example`.

Para ativá-los sem contratação:

1. A coordenação cria o repositório privado dedicado na conta própria e confere
   novamente plano, franquia compartilhada e excedente **US$0 bloqueado**, incluindo
   armazenamento. Nenhum token deve ser extraído do GCM para contornar acesso.
2. Configure somente nesse repo: variáveis `YF_BACKUP_CODE_REF` (SHA40imutável do
   código conferido), `YF_BACKUP_CLIENT_IMAGE` (imagem oficial por digest com
   cliente compatível), `YF_BACKUP_CONFIG_JSON` (somente alvo e verificadores,
   sem URL/senha/chaves), `YF_ACTIONS_EXCEDENTE_BLOQUEADO=true` após conferência
   efetiva do painel. A declaração não substitui o limite do provedor.
3. O produtor recebe os cinco secrets operacionais descritos acima. Use alvo
   explicitamente autorizado e identidade capaz de copiar todos os schemas
   físicos, utilitários, registro e papéis. Não ampliar permissões ou aceitar
   dump parcial silenciosamente. A sentinela recebe apenas o token efêmero
   padrão `github.token` com actions:read e verificadores públicos.
4. Copie os modelos aos nomes `.github/workflows/backup-privado.yml` e
   `sentinela-privada.yml` na branch padrão privada, após revisão. O produtor
   propõe05:17UTCdiário; a sentinela roda a cada hora no minuto47. O modelo
   limita artifact a40MiB e sete dias, sem cache ou fallback pago. Considere
   uso dos demais repositórios da conta; se não couber, falhe e use destino
   próprio já disponível, sem contratar ou publicar o conteúdo no yFinnance.
5. Prove duas ocorrências agendadas, falha e ausência controladas sem PII,
   recuperação isolada e recebimento do alerta pessoal. Um workflow configurado
   para notificar ou um contato de suporte publicado não provam recebimento.
   Os dois cron jobs Actions compartilham provedor/quota; confirme um monitor
   de ausência independente, pois indisponibilidade comum pode impedir ambos.
6. O titular ainda precisa preservar o kit real fora do perfil Windows e sua
   frase em cofre separado, sem segredo no chat. A abertura/restauração Linux
   sintética não elimina essa ação. Registre acesso ao destino privado, chave
   correta e versões antes de depender da rotina contra perda da máquina.

O ensaio de expurgo agendado operou exclusivamente em schema teste-expurgo
próprio. Nenhum modelo novo aplica expurgo de produção. Manter o modo seco
até existir regra de retenção e autorização específica para exclusão real;
não usar esta preparação para apagar legados, anexos ou contas reais.


## Resguardo real local executado após o freeze

A cópia única real autorizada do projeto Supabase qogpfhaeqlgznkrwanjl foi concluída
com guardas estritas e sem mutações no banco. Evidência e digests:
[resguardo-producao-local.md](evidencias/lancamento-2026-12-07/resguardo-producao-local.md).
Os32arquivos anteriores permanecem intactos por tamanho/SHA-256. A nova frota
cifrada tem78.852.061bytes e papéis sem PASSWORD11.740bytes, em pasta nova de
LocalAppData com ACL usuário atual+SYSTEM. Não foi copiada para Git, laboratório
ou nuvem. O backup preserva tabelas físicas e os DDLs explícitos pgcrypto1.3 e
unaccent1.1; o restore exclusivamente sintético confirmou ambas e FTS com acentos.

Entrypoint seguro para futuras execuções expressamente autorizadas:
`infra/operacao/resguardar-producao.ps1`, modos Preparar, Preflight ou Copiar.
Preparar não conecta; Preflight não lê chaves DPAPI; Copiar usa somente os campos
dados/indice da chave já protegida. A credencial do operador vem somente dos
campos DATABASE_URL/DATABASE_URL_SESSAO do arquivo original autorizado e passa
pelas guardas de projeto, host, porta e papel. Não tratar senha de provisionador
como operador com leitura física integral, nem usar enable-row-security para
aceitar cópia parcial. A seleção de sessão no pooler é explícita e mantém ref
exata, CA e verify-full. O comando não agenda nem expurga.

O tamanho real demonstrou um bloqueio concreto do modelo preparado:40MiB por
artifact com sete dias não comportam78,8MB por cópia. O modelo ficou inativo e
não foi relaxado durante a validação. Será necessário dimensionar destino privado
próprio e quota compartilhada comprovada sob custoUS$0 bloqueado; a existência de
pasta OneDrive ou repositórios privados não prova espaço/sincronização. A cópia
única local não substitui rotina recorrente, alerta recebido, monitor independente
ou kit real fora do perfil Windows. Nenhuma dessas condições foi marcada pronta.

## Pacote v2 e verificador sem origem (R5)

O produtor agora prepara três conteúdos GCM (`frota`, `papeis`, `manifesto`) e
um índice mínimo gravado por último. O manifesto vincula os arquivos e contém
bootstrap/owner/ACL, versões, inventário e HMACs do mesmo snapshot do dump;
o restaurador não precisa consultar a origem para obter esses metadados.
O código e o ensaio sintético estão comprovados em
[recuperacao-autossuficiente-r5.md](evidencias/lancamento-2026-12-07/recuperacao-autossuficiente-r5.md).
Uma cópia real v2 ainda aguarda a rodada integral e liberação coordenadas.

Com pacote privado explícito e material versionado vindo de prompt protegido
ou mecanismo de custódia para **stdin**, execute
`node infra/operacao/restaurar-producao-offline.mjs <pasta-absoluta-do-pacote>`.
Não colocar material no argumento, variável persistente, histórico ou chat.
O wrapper opcional Windows recebe `-Diretorio <pasta>` e `-MaterialDpapi
<arquivo-CurrentUser-explícito>`; a CLI Node funciona sem esse wrapper/perfil.
Exige daemon local, imagem oficial 17.6 já cacheada e pasta privada. O modo
entregue verifica em destino offline novo e remove somente seus recursos
após o ensaio; não publica uma aplicação nem reaproveita QA/homologação.
Isso não declara cofre real, custódia independente ou rotina ativa.

**Adendo de execução real R5:** após a rodada integral 1372/1372, foi produzida
nova cópia v2 e recuperada offline sem consultar a origem, conferindo os HMACs
do snapshot original, 485 tabelas, 395 views, 25 saldos e 12 faturas. Recursos
novos foram removidos; pacote e 34 resguardos anteriores permaneceram intactos.
[Prova real](evidencias/lancamento-2026-12-07/recuperacao-real-r5.md).
O material real usado ainda veio do DPAPI original; cofre externo, rotina
recorrente e recebimento de alertas continuam sem declaração de conclusão.
