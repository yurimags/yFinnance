# Backup recorrente, monitor independente e recuperação — prova sintética

Foi implementada uma rotina portátil em `infra/operacao/rotina-backup.mjs`. Ela exige alvo explícito (host, porta e banco), credencial operacional própria e CA verificada no cliente nativo. Não carrega `.env` por inferência; não migra, não expurga, não sobrescreve cópias anteriores nem conecta por import. Dump completo em formato custom inclui DDL/dados físicos; os papéis vêm de `pg_dumpall --globals-only --no-role-passwords`. Cada conteúdo é cifrado pelo AES-GCM/HKDF já usado no projeto, em escopos separados por tipo, e reaberto antes do recibo de sucesso. Dump inválido, arquivo acima de128MiB, globais com PASSWORD ou falha parcial impedem sucesso. Conteúdo em claro fica em memória do operador, não é gravado pelo executor nem publicado.

O recibo mínimo tem alvo em digest, horário, UUID, tamanho/hash dos arquivos e estado; é assinado em Ed25519 por semente HKDF de domínio independente. O monitor recebe somente verificadores públicos. Não precisa ler o banco ou receber chave de dados. A assinatura, o alvo, a idade, o estado e os arquivos devem conferir; ausência, atraso, relógio, adulteração e falha são distintos. Lock exclusivo impede outra execução de substituir o resultado da primeira.

## Execução real do ensaio

- Agendador Windows: duas execuções recorrentes de produtor e monitor separados, intervalo PT1M, identidade atual **Limited/Interactive**, sem senha ou elevação. Antes do ensaio, o inventário tinha296 tarefas e nenhuma assinatura do aplicativo. As tarefas QA foram removidas após a prova; não existe rotina de produção ativada.
- Falha deliberada: recibo `falha`; o monitor em outro processo retornou1 e gravou alerta no sink sintético local. Depois, uma cópia válida foi produzida e o produtor permaneceu desligado. A sentinela agendada detectou `atrasado` às18:52:44.163Z, mais de91segundos após a última cópia, para limite QA de60segundos. Não se alterou relógio. Os horários `instante` dos primeiros registros saudáveis são os do recibo do produtor; o Task Scheduler confirma o horário próprio das execuções do monitor.
- Linux: somente os dois módulos públicos, os arquivos cifrados e configuração com verificadores públicos foram montados. Sem `.env`, perfil Windows ou DPAPI; chaves **sintéticas** para abertura fornecidas apenas por stdin. Node22 por digest, `docker --network none`. O monitor abriu sem chaves de dados. Os bytes autenticados foram restaurados por `pg_restore --exit-on-error` em PostgreSQL17.6 novo, sem rede/portas. Papéis sem SUPERUSER/BYPASSRLS; DDL restaurado e valores de7saldos/1fatura de alfa e0/0de beta conferidos por igualdade/digest. O papel postgres de bootstrap já existente no destino foi preservado, removendo só suas duas declarações duplicadas do script de globais antes de aplicar os demais papéis. Nenhum dado foi restaurado no banco fonte.
- Expurgo sintético: schema `teste-expurgo-*` próprio com um anexo vencido e outro vigente. CLI seco retornou2, contou1 e apagou0. Tarefa agendada aplicada retornou0, apagou apenas1vencido, preservou1vigente. O schema e a tarefa QA próprios foram removidos ao final. Não houve exclusão de conta, anexo ou backup real.

Metadados completos, datas e hashes: [backup-recorrente-sintetico.json](backup-recorrente-sintetico.json). O dump nativo tinha2.644.274bytes. A restauração levou17.084ms neste laboratório; não é RTO prometido de produção. Código reproduzível da fase Linux: `node infra/operacao/ensaiar-rotina-sintetica.mjs <diretorio-ignorado-do-ensaio>`, com o laboratório e pacote sintéticos preparados, guardas de alvo e labels obrigatórias. Dumps e arquivos cifrados ficam somente no diretório ignorado `.vercel/rotina-backup-qa`; esta evidência não os inclui.

## Regressões e limites

Teste existente `operacao-portatil.test.mjs`: **16/16 aprovados, zero skips**. Vermelhos preservados para o módulo novo ausente (6casos) e a sentinela Actions ausente (3casos); não são falhas históricas de produção. Os novos casos incluem duas execuções, recíprocos de alvo/credencial, falha parcial sem erro cru, fraude de recibo, perda/corrupção de arquivo, lock, globais com senha, rejeição da CDN, rotação de chaves/verificadores, repo público e metadados Actions faltantes/vencidos. TAP [verde](backup-recorrente-green.tap), [vermelho do executor](backup-recorrente-red.tap) e [vermelho da sentinela](backup-sentinela-red.tap).

A rodada ampliada com local+await teve49/52: três falhas da frente cobrança em andamento (`stripe-risco`, documentação da migration010 e nova linhaREADME), avisadas à coordenação; não foram ocultadas ou corrigidas por esta frente. Sintaxe JavaScript, templates YAML pelo parser disponível e shell Bash/Linux foram conferidos. O primeiro shellcheck encontrou CRLF no arquivo montado do Windows; o wrapper foi normalizado para LF e a repetição passou.

## O que pode ser operacionalizado e o que falta

O conector GitHub autenticado `yurimags` confirmou metadados de sete repositórios privados próprios e o yFinnance público. Nenhum conteúdo dos outros projetos foi aberto ou reutilizado. A coordenação alinhou o destino dedicado **privado** `yurimags/yFinnance-operacao`; sua criação ficou com a coordenação porque a UI estava indisponível. Nenhum token GCM foi extraído e nenhum repositório, OAuth, permissão, push ou pipeline remoto foi criado nesta frente.

Dois modelos inativos em `infra/operacao/modelos/` recusam repositório público/errado e custo zero não conferido. O produtor propõe execução diária, artifacts privados sete dias, limite local40MiB e imagem PostgreSQL oficial fixada por digest. A sentinela horária consulta execução **agendada** e artifact correspondente, baixa-o privadamente e verifica recibo/hash sem segredo do banco ou cifra. Actions oficiais de upload/download foram fixadas por SHA confirmado com ls-remote das tags v4. Os modelos não são uma rotina ativa; precisam do SHA final do código, configuração do alvo autorizado, verificadores públicos, cliente compatível com o servidor e segredos privados do operador. A conta já teve orçamento Actions US$0 com excedente bloqueado conferido pela coordenação. Antes de ativar, conferir também armazenamento/franquia compartilhada e manter bloqueio duro; a variável declarativa dos modelos não substitui o controle de cobrança do provedor. Não há fallback pago ou redução de segurança.

Se Actions parar como um todo ou ficar sem franquia, os dois cron jobs do mesmo provedor podem parar juntos. Eles são processos independentes, **não um monitor externo com garantia contra falha comum**. O ensaio Windows prova a detecção quando o monitor continua e o produtor para. É necessário comprovar monitor de ausência em ambiente independente e chegada no destino pessoal para encerrar esse portão. O monitor público já existente mede saúde/oferta e não substitui essa prova.

OneDrive Personal foi identificado nesta execução como candidato já existente, mas seu cliente estava parado e quota/cópia remota não foram verificadas. Não se usou conta do empregador, não se copiou material para nuvem e não se inventou cofre. Kit real fora do perfil Windows continua exigindo o titular colocar frase/material em destino seguro separado; a prova Linux foi exclusivamente sintética. O contato público confirmado do controlador é diferente de uma caixa de alerta com recebimento comprovado.

Nenhuma rotina ou expurgo real foi ativado. Nenhum backup, chave ou dado pessoal foi publicado no repositório público. Sem contratação ou serviço pago. Procedimento e ações concretas restantes: [OPERACAO-RECUPERACAO.md](../../OPERACAO-RECUPERACAO.md).


## Adendo após preparo do resguardo real

O arquivo de testes ganhou três guardas do resguardo real e terminou em19/19;
o foco conjunto ops+await+local passou56/56. A execução real posterior é separada
em [resguardo-producao-local.md](resguardo-producao-local.md). Ela não foi usada
nas restaurações de laboratório e não ativou a rotina ou destino externo.
O tamanho real de78.852.061bytes revelou que o modelo40MiB ainda preparado deve
recusar produção; esse bloqueio ficou registrado e o modelo permaneceu inativo.

A documentação atual do GitHub informa500MB de armazenamento no plano Free,
compartilhado com Packages; a franquia efetivamente livre da conta ainda precisa
ser conferida. Sete cópias do tamanho real somam mais de551MB antes de considerar
papéis/metadados. Logo, o orçamentoUS$0 bloqueado e o espaço de outros projetos
precisam entrar no dimensionamento; não basta trocar o teto do script. Fontes:
[uso incluído por plano](https://docs.github.com/en/billing/reference/product-usage-included)
e [armazenamento compartilhado](https://docs.github.com/en/billing/concepts/product-billing/github-packages).
Nenhum serviço, preço, destino cloud, quota ou política de retenção real foi
alterado por essa constatação.
