# Destino privado gratuito para resguardo — revisão R4

Verificação em 07/12/2026, até 19:58 UTC. Escopo somente leitura nas contas e
documentação: nenhum upload, compartilhamento, criação de repositório, OAuth,
aceite, agendamento, exclusão ou mensagem. Fontes e testes permaneceram
congelados. Os resguardos anteriores e a cópia real local foram preservados.

## Conclusão verificável

Existem duas contas pessoais conectadas com capacidade potencial: GitHub do
titular e Google Drive pessoal. Nenhum destino remoto foi comprovado como uma
rotina privada ativa, com quota livre suficiente, restauração e alerta recebido.
O OneDrive Personal anteriormente identificado no Windows continua alternativa
sem quota remota/sincronização comprovadas. Não se usou conta de empregador.

O caminho com menos integração nova continua o repositório dedicado privado
`yurimags/yFinnance-operacao`, já alinhado pela coordenação, para uma janela
curta de artifacts cifrados. Ele ainda não está acessível pelo conector. Drive
pessoal pode comportar uma janela maior, mas o conector não fornece quota e sua
conexão não constitui credencial exportável ou executor de cron. Não extrair
tokens do navegador, GCM, conector ou perfil para fazer essa integração.

A janela de sete dias do modelo atual não cabe no Free com o tamanho medido;
encurtá-la implica decisão de retenção, não uma correção silenciosa de limite.
O modelo permanece inativo e recusa a cópia atual pelo teto de 40 MiB.

## Contas e capacidades realmente observadas

| Destino | Prova nesta revisão | O que permanece desconhecido |
| --- | --- | --- |
| GitHub pessoal `yurimags` | Perfil autenticado; oito repositórios próprios, sete privados; permissões administrativas nos próprios retornadas pelo conector. `get_repo` do destino dedicado retornou 404; ele também não consta na lista própria. | 404 pode significar inexistência ou ausência de acesso; não se declarou criado. Quota faturável global livre, uso acumulado e Packages não são expostos pelos métodos disponíveis. |
| Artifacts dos sete privados próprios | Sete respostas completas, cada `total_count` igual ao número devolvido, abaixo da página de 100. Cinco repositórios com zero; dois com 15 cada. Total: **30 artifacts não expirados, 1.351.772 bytes**. Apenas metadados, sem download ou leitura dos projetos. | É um inventário pontual de artifacts desses repositórios; não é saldo de cobrança, nem franquia mensal disponível, nem garantia para futuras execuções de outros projetos. Nada foi apagado para liberar espaço. |
| Google Drive pessoal | `get_profile` retornou Yuri em conta Gmail pessoal, sem workspace. `get_file_metadata(root)` retornou Meu Drive, `drive_id=null`, uma permissão `user/owner`, sem anyone/domain na resposta. `list_drives` vazio. Busca metadata-only por pasta própria yFinnance, não descartada: zero resultados. | A normalização do conector omitiu identidade do owner e capabilities solicitadas; não se extrapolou permissão de escrita de uma resposta de leitura. Nenhuma pasta específica de backup existe como prova nesta busca. Quota total/usada/livre e plano pago não vieram no perfil. |
| Upload Drive | A ferramenta publicada aceita arquivo local, MIME e ID de pasta; permite upload de arquivo binário sem conversão para Docs. | Não foi chamada. Não há prova de sucesso com 79 MB, caminho resumable, limite efetivo do conector, privacidade de um futuro arquivo ou rotina sem intervenção. |
| OneDrive Personal | Evidência anterior: registro pessoal e pasta local existem; cliente estava parado. | Não há conector OneDrive nesta sessão; quota/estado remoto não foram consultados. Pasta local não prova cópia externa. Não se iniciou cliente ou sync. |

Os nomes dos demais projetos, IDs pessoais e endereços privados de login foram
omitidos deste arquivo público. Identidade conectada não equivale a escolha
expressa dessa conta como custodiante de todos os resguardos.

## Quotas oficiais e dimensionamento

A cópia real local autenticada tem 78.852.061 bytes de frota e 11.740 de papéis:
**78.863.801 bytes por par**, antes de recibos, ZIP de artifact e crescimento.
Origem: [resguardo-producao-local.json](resguardo-producao-local.json).

| Pares completos | Bytes mínimos | MiB mínimos |
| --- | ---: | ---: |
| 3 | 236.591.403 | 225,63 |
| 4 | 315.455.204 | 300,84 |
| 5 | 394.319.005 | 376,05 |
| 6 | 473.182.806 | 451,26 |
| 7 | 552.046.607 | 526,47 |
| 30 | 2.365.914.030 | 2.256,31 |

GitHub Free inclui 500 MB de artifacts e US$12 de computação por mês; a
documentação atual usa unidades binárias para storage. A franquia de artifacts
é compartilhada com Packages. Sete pares excedem até 500 MiB; seis deixam pouca
folga para sobreposição entre upload/expiração, crescimento e outros projetos.
Três ou quatro dias são **cenários de capacidade**, sem aprovação de prazo.
Uma janela de três dias pode ter quatro pares durante a sobreposição; a de
quatro, cinco. Contar só o estado após a expiração mascara o pico. Fontes:
[franquias por plano](https://docs.github.com/en/billing/reference/product-usage-included),
[billing de Actions](https://docs.github.com/en/billing/concepts/product-billing/github-actions),
[franquia compartilhada](https://docs.github.com/en/billing/concepts/product-billing/github-packages).

Apagar artifacts não apaga consumo já acumulado no ciclo. O orçamento com
bloqueio de excedente US$0, conferido anteriormente pela coordenação, deve
permanecer; esta revisão não obteve novo extrato de cobrança. Não substituir
esse bloqueio por variável declarativa. O cenário de timeout de 30 produtores
de 12 minutos mais 720 sentinelas de 4 minutos chega a 3.240 minutos; a tarifa
Linux ilustrada de US$0,006/min dá US$19,44. É um cenário de consumo, não uma
medição nem cobrança incorrida; mostra por que o limite mensal não pode ser
presumido suficiente. [Medição e tarifa ilustrada](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

Google oferece até 15 GB pessoais compartilhados com Gmail e Photos; isso não
prova 15 GB livres nesta conta. `about.get(fields=storageQuota,maxUploadSize)`
é a API oficial para obter quota, mas **não está exposta pelo conector**:
`get_profile` não a devolveu e `files.get` não substitui `about`. Não se tentou
URL arbitrária, sessão de navegador ou token para contornar essa limitação.
Trinta pares de tamanho atual cabem aritmeticamente numa conta pessoal com
espaço livre suficiente. Drive recomenda upload resumable acima de 5 MB; uma
prova sintética desse tamanho é necessária antes de depender do conector.
Fontes: [armazenamento pessoal compartilhado](https://support.google.com/drive/answer/6374270?hl=en),
[campos oficiais de quota](https://developers.google.com/workspace/drive/api/reference/rest/v3/about),
[upload binário/resumable](https://developers.google.com/workspace/drive/api/guides/manage-uploads).

OneDrive Free oferece 5 GB pessoais compartilhados com outros usos Microsoft.
O saldo real precisa ser visto na conta; não se confundiu espaço livre do
disco com quota cloud. Se cheio, upload/sync e recebimento de Outlook podem
parar, portanto não usar a mesma quota como única prova de alerta.
[Quotas Microsoft](https://support.microsoft.com/en-us/onedrive/microsoft-storage-quotas).

Não se contou com compressão posterior ao AES-GCM para reduzir a reserva.
Não se propôs LFS, release pública, Git de blobs, cache temporário, conta de
empregador, trial, cartão novo ou plano pago como cofre de produção.

## Caminho executável, condicionado às provas faltantes

1. **Destino e custo:** a coordenação cria/verifica o repositório dedicado
   privado por interface autorizada, confere a lista de leitores e o saldo
   atual de storage/compute, mantendo bloqueio de excedente. O nome já foi
   alinhado; não exige nova decisão de nomenclatura. Não usar o repositório
   público para arquivo cifrado real, chaves ou DSN.
2. **Retenção:** o titular escolhe janela aceitável e RPO/RTO antes de mudar
   `retention-days`. Cenário de três dias no Free tem folga maior que seis;
   sete dias requerem outro destino ou espaço comprovado. Expiração de
   artifacts é exclusão real futura e não foi ativada nesta revisão. Os
   resguardos históricos e o snapshot único permanecem fora dessa rotação.
3. **Executor:** publicar somente o código revisado por SHA e configurar o
   produtor com alvo/papel/CA estritos e segredos em mecanismo privado
   autorizado. O resguardo real já provado é Windows/DPAPI e env original
   seletivo; não roda no Actions apenas por copiar o YAML. O driver genérico
   portátil foi provado com dados sintéticos, não como dump integral dessa
   produção gerenciada. Antes de ativar remotamente, preservar as guardas de
   snapshot, escopo, RLS, papéis e extensões do one-shot e demonstrar a mesma
   cobertura, sem ampliar grants. Nunca exportar credenciais do conector.
4. **Prova de agenda e integridade:** só declarar ativo após duas execuções
   realmente agendadas com recibo assinado, arquivo privado legível pelo
   titular, GCM autenticado e contagens/TOC completos. Falha e ausência devem
   provocar alerta no destino próprio escolhido. Uma execução manual não
   prova cron. O GitHub documenta atrasos e eventual descarte de jobs em
   sobrecarga; os horários não são SLA. [Semântica de schedule](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).
5. **Segunda cópia:** se o titular precisa de sete ou trinta dias, verificar
   quota da conta pessoal Drive ou OneDrive pela interface normal e testar
   upload/download sintético equivalente a 79 MB, com pasta exclusiva privada
   e hashes iguais. No Drive, conferir permissões da pasta e do arquivo;
   permissões herdadas importam. Só então alinhar cópia real. O conector
   disponível permite ação assistida, mas não estabelece sozinho acesso
   permanente de um cron externo. OneDrive pessoal já autorizado pode evitar
   novo OAuth, porém depende de cliente rodando e prova remota, não só pasta.
   [Herança de acesso Drive](https://support.google.com/drive/answer/2494822?hl=en).
6. **Chaves e recuperação:** o titular gera o kit real por prompt protegido,
   guarda o pacote cifrado fora deste computador e a frase em local seguro
   separado, com recuperação da própria conta/MFA. Preservar versões de
   `dados`, `indice`, CA e metadados de conexão; as credenciais runtime e
   provisionador do kit não equivalem à credencial operacional de cópia
   integral. Não colocar frase e backup no mesmo repositório. Não solicitar
   segredo pelo chat. Reabrir em outro perfil e ensaiar recuperação em destino
   isolado específico autorizado: o ensaio sintético Linux já existente não
   demonstra custódia do material real. Nesta revisão não houve restauração
   de produção ou cópia dela para testes.

## Responsabilidade, alertas e decisões genuínas

O controlador confirmado é Yuri Magalhães de Souza. Isso não prova aceite de
plantão nem atribui função a terceiro. Permanecem escolhas do titular:
operador efetivo/suplente autorizado, conta pessoal de custódia, janela e
tratamento dos snapshots históricos, RPO/RTO aceitáveis, destino próprio de
alerta e local seguro da frase/material de recuperação. Nenhum nome de
terceiro, contato inventado ou atendimento já prestado foi acrescentado.

O monitor portátil verifica recibo assinado, hash, idade, falha e ausência sem
chave de dados; há provas sintéticas agendadas já preservadas em
[backup-recorrente.md](backup-recorrente.md). Produtor e sentinela no mesmo
GitHub compartilham indisponibilidade/quota. Manter verificação fora desse
domínio de falha, somente com verificadores públicos, e provar chegada de
alerta na conta pessoal do titular com falha sintética autorizada. Notificação
configurada, e-mail público de contato ou JSONL local não comprovam
recebimento. Não foi enviado alerta nesta revisão.

## Entrega e limites

Esta R4 documenta uma rota concreta e seus portões, sem declarar destino,
monitor, cofre ou rotina prontos. Nenhuma fonte/teste/configuração foi alterada;
apenas esta evidência foi criada. Nenhum backup foi movido, removido, publicado
ou enviado a terceiro. Não se acessou payload real, extraiu segredo, aceitou
contrato, contratou serviço ou mudou owner/permissão. A cópia local já
autenticada continua válida como snapshot único, preservada fora do Git;
portabilidade real e operação recorrente permanecem separadamente pendentes.
