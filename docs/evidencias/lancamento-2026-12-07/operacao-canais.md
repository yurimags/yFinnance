# Operação e canais — evidência de 07/12/2026

Checkout candidato: `C:/Users/yuri_/.codex/worktrees/yfinnance-lancamento/financas`. Esta frente não publicou deploy, enviou mensagens, contratou serviço, configurou agendador, excluiu dados reais nem acessou banco de produção. Os resguardos existentes foram lidos e autenticados em memória; seus dados não foram restaurados, escritos em claro ou incluídos neste relatório.

## Provas observadas

| Verificação | Resultado e limite |
|---|---|
| Material local | `AppData/Local/yFinnance/etapa-1/producao` contém 32 arquivos `.yfbackup`, total de 95.870.993 bytes, CA e `chaves-e-papeis.dpapi`. Inclui os 26 resguardos do corte da etapa 4. Não são evidência de backup diário atual. |
| Abertura DPAPI | O arquivo de chaves de 1.710 bytes abre com a conta Windows atual. Formato: hex de DPAPI CurrentUser, conteúdo JSON UTF-16LE; campos `indice`, `provisionador`, `dados`, `runtime`. Os campos `dados` e `indice` têm formato hexadecimal de 64 posições. Valores não foram exibidos. |
| Autenticação dos resguardos | Às `2026-12-07T12:08:56.547Z`, os **32 de 32** arquivos passaram por `abrirBackup` com autenticação GCM, schema e versão do envelope. A chave foi transferida via stdin em memória a `infra/operacao/verificar-resguardos.mjs`; nenhuma conexão de banco. Evidência com nome, tamanho, versão e SHA-256 em [resguardos-autenticados.json](resguardos-autenticados.json). Isso prova abertura autenticada, não restauração de DDL, consistência funcional ou recuperação em outra máquina. |
| ACL local | A ACL da raiz `AppData/Local/yFinnance` concede FullControl a `SYSTEM`, `Administradores` e ao usuário Windows. Não foi alterada; ACL de cada destino externo não foi inspecionada. |
| Agendador Windows | `Get-ScheduledTask` falhou com recurso CIM indisponível; `schtasks /Query /FO CSV` falhou com “Endereço de rede inválido”. Portanto, **não se confirmou existência nem ausência** de tarefa de backup/retenção/alerta. |
| Vercel no candidato | `vercel.json` não contém `crons`. Não foi comprovado outro scheduler externo ou recebimento de alertas. Não há fundamento para declarar rotina ativa. |
| Telegram local | Os arquivos binários DPAPI de token (262 bytes) e segredo do webhook (262 bytes) abriram em memória. Isso prova acesso local aos segredos, sem comprovar validade na plataforma. |
| Telegram remoto | As consultas somente leitura `getMe`/`getWebhookInfo` falharam na rede restrita com `HttpRequestException`; a tentativa de executar fora do sandbox ficou pendente e foi interrompida. Nenhuma mensagem enviada. Validade atual do token, URL/fila/erro atual do webhook não foram verificadas. |
| Meta em leitura | Criação de aba CUA recusada por “Owl extension-created tabs must be active” e opção de visibilidade indisponível. Após a troca do ambiente, inventário mostrou somente a aba de plugins; não havia painel Meta acessível na sessão. Nenhuma modificação em canais ou suporte. |
| Stripe DPAPI | Inventário por nome em `AppData/Local/yFinnance` encontrou somente chaves/papéis da etapa 1 e NVIDIA/OpenRouter/Telegram da etapa 2. Nenhum arquivo com nome Stripe, cadastro ou sandbox. Não foram lidos valores para essa busca. |

## Correções presentes no candidato

1. **Rotação por assinante (A8-07).** `src/core/diretorio-backup.mjs` valida o slug e define `<raiz>/tenant_<slug>`. `backup-agora.mjs` grava e rotaciona apenas essa pasta. `restaurar-tenant.mjs` usa a mesma pasta para o resguardo anterior à restauração e descreve o procedimento Postgres correto. Arquivos legados da raiz são preservados; a correção não os move nem expurga.
2. **Exportação sem credenciais (A8-08).** `montarExportacao` exclui `sessoes`, `_saude`, `_migrations`, `telegram_updates`, `meta_entregas`, verificadores de senha, contagem de falhas e bloqueio. Mantém dados financeiros e identidade do titular; o dump operacional completo usado para restauração permanece completo. O formato base64 dos anexos e a omissão dos bytes vencidos continuam preservados.
3. **Chamador do expurgo de anexos (A8-04, implementação).** `src/ferramentas/expurgar-anexos.mjs` exige assinante explícito, conta anexos vencidos em modo seco por padrão e aplica somente com `--aplicar`. Rejeita flags desconhecidas. O modo seco abre diretamente o banco e não passa pelo update de `_saude` do bootstrap. Não agenda, não toca contas e não foi aplicado a dados reais. O fato de o chamador existir não resolve a falta de rotina comprovada.
4. **Recuperação portátil preparada.** `infra/operacao/recuperacao-portatil.mjs` cifra material com AES-256-GCM e scrypt (`N=32768,r=8,p=1`), sem DPAPI; frase e material entram somente via stdin, a CLI nunca imprime conteúdo e recusa sobrescrita. O wrapper PowerShell abre o DPAPI em memória, pede frase protegida duas vezes e inclui a CA. Foi testado com material sintético; **nenhum kit real foi criado**, pois faltam frase/cofre/destino de recuperação do titular.
5. **Runbook.** [OPERACAO-RECUPERACAO.md](../../OPERACAO-RECUPERACAO.md) diferencia implementação, abertura, restauração, agendamento e alerta comprovado, cobre cópias fora do perfil, legado de retenção e critérios de entrega real de cada canal.

## Validação executada por esta frente

- `node --test tests/operacao-portatil.test.mjs`: **3 passaram, 0 falharam, 0 pulados**, repetido após instalação das dependências. Prova round-trip sem DPAPI, recusa de frase errada e adulteração de sal/nonce/tag/dados/formato/KDF, rotação sintética de B preservando a única cópia de A e o legado, exportação com financeiro sem credenciais.
- `node --check` dos CLIs de backup/restauração e parser PowerShell do wrapper: sem erro. O primeiro teste antes de `npm ci` falhou por ausência do pacote `pg`; a repetição acima passou.
- Revisão dos três testes com as regras de `test-guard`: cenários distintos; cifra/arquivos reais em diretório sintético; único stub na fronteira do driver para transformação da exportação. Nenhum mock de helper interno.
- O comando de regressão com banco foi solicitado fora do sandbox e permaneceu pendente até a interrupção. **Esta frente não afirma ter executado a restauração sintética nem a prova RLS**. A execução final é coordenada pela frente principal no Postgres 17.6 novo, TLS, `127.0.0.1:55437`, `.env` sintético deste checkout. O resultado dessa execução deve ser lido no relatório final da execução principal; não confundir com os 32 resguardos reais abertos acima.

Comando entregue à frente principal para prova de restauração e RLS, sem novos testes em produção:

```powershell
node --import=./tests/setup.mjs --test --test-concurrency=1 tests/backup.test.mjs tests/protecao-pg.test.mjs tests/retencao.test.mjs tests/operacao-portatil.test.mjs
```

## Estado real dos canais e bloqueios mínimos

- **WhatsApp permanece no escopo.** A última prova disponível em `ETAPA-4-WHATSAPP-INSTAGRAM.md`, de 05/12 às 22h58min36s de Brasília, é aceite da Graph API seguido de `failed/130497`; o link de importação não chegou ao chat. O chamado `29508307565502431` estava aberto às 23h17, sem liberação humana registrada. A credencial temporária documentada venceu em 06/12 às 00h00. Nesta execução não se confirmou novo token nem liberação. Para avançar, o titular precisa disponibilizar leitura do painel/chamado e uma credencial válida do sandbox; provar entrega `delivered`, resposta no chat e abertura do link antes de habilitar produção. Não enviar novo chamado/comentário por inferência de autorização.
- **Instagram permanece no escopo.** A documentação registra login sem configuração compatível e ausência de conta profissional de teste com papel de testador. Não houve nova prova de permissões, token ou Direct. A conta/configuração de teste é a ação mínima do titular; depois, repetir o circuito e a separação entre canais.
- **Telegram tem histórico positivo da etapa 2**, porém não se revalidou o estado remoto nesta frente. O acesso DPAPI atual não resolve esse ponto. A verificação somente leitura do bot/webhook e o circuito real de teste devem anteceder qualquer declaração de prontidão atual.
- **Operação:** faltam acesso verificável ao agendador/host, identidade operadora escolhida pelo titular e destino real de alerta. Nada disso foi atribuído ficticiamente ou ativado sem acesso. Faltam kit real fora da máquina e reabertura em outro perfil; não considerar DPAPI local suficiente contra perda do perfil Windows.
- **Privacidade:** a exclusão do schema não alcança backups históricos, WAL/PITR, logs ou histórico nas plataformas. Prazos reais e inventário do provedor, tratamento de `pre-migracao`/`pre-restauracao`/exportações legadas e prevenção de reintrodução de titular excluído após restore continuam sem prova operacional. Nenhuma exclusão real foi feita para preencher essa lacuna.

Referências lidas: `ETAPA-1-PROTECAO.md`, `ETAPA-2-IA-TELEGRAM.md`, `ETAPA-3-IMPORTACAO-HISTORICA.md`, `ETAPA-4-WHATSAPP-INSTAGRAM.md`, `auditoria/08-lgpd.md`, `ANDAMENTO-AUDITORIA-SKILLS.md` e decisões de retenção/agendamento em `decisoes.md`. Evidência histórica não foi promovida a validação atual.

## Adendo posterior — consultas da execução principal

Os impedimentos da primeira sessão acima foram preservados como histórico. Após liberar o ambiente, o coordenador conseguiu consultar o Agendador de Tarefas: a listagem mostrou tarefas Windows, sem rotina de backup da aplicação. Isso confirma a ausência nessa listagem local; não demonstra ausência em host externo que não foi inventariado. Não se instalou tarefa nem se atribuiu operador/destino de alerta por inferência.

Em `2026-12-07T13:45:36.9150309Z`, o coordenador executou somente `getMe` e `getWebhookInfo`. Ambos responderam com sucesso: bot `yfinnance_teste_e2_bot`, webhook `https://yfinnance.vercel.app/api/telegram/webhook`, fila **0**, último erro e data de erro **null**, mensagens enviadas **0**. Evidência: [telegram-remoto.json](telegram-remoto.json). Isso supera o bloqueio de consulta remota inicial e comprova credencial/webhook atuais naquele instante; não equivale ao circuito real de anexos e confirmação no chat. Não altera o estado de WhatsApp/Instagram nem comprova a liberação do `130497`.

A execução principal também integrou minimização dos snapshots administrativos sem e-mail (A8-05), logs públicos 4xx genéricos (A8-12) e política TLS remota com CA verificada e proteção contra parâmetros SSL da URL. Esses corretivos constam dos testes `auditoria-privacidade.test.mjs` e `tls-pg.test.mjs`; a reavaliação consolidada está em [2026-12-07-reavaliacao.md](../../auditoria/2026-12-07-reavaliacao.md). Não foi feita limpeza retroativa de logs nem criado kit portátil real.

**Decisões preservadas:** N-6/D-7 continua aberto sobre duas compras idênticas legítimas no mesmo arquivo. A8-09 continua aberto sobre direitos, acesso e prazo em suspensão, licença vencida e inadimplência fora da graça; não foi inventada política de privacidade/retencão para esses estados. A8-06 continua exigindo política verificável para cópias históricas e restauração de titulares excluídos.

## Estado final conferido pelo coordenador

A validação integral terminou com 1.251/1.251 testes aprovados, zero falhas e pulos.
O painel Supabase confirmou plano Free sem backups agendados incluídos; não foi
feito upgrade. A tentativa de projeto de homologação, com cotação zero, foi
recusada pelo limite de dois projetos gratuitos ativos. Nenhum projeto foi
pausado ou alterado para abrir vaga.

O chamado Meta 29508307565502431 foi lido autenticado em 07/12/2026 e está Closed.
Não apareceu resposta liberando a entrega; status fechado não comprova solução
do 130497. A leitura do painel agora está disponível. Permanecem a credencial
válida, homologação isolada e a prova de entrega real antes de habilitar o canal.

O kit portátil continua sem destino/cofre do titular e o backup diário/alerta
continua sem execução monitorada demonstrada. Essas observações substituem os
antigos bloqueios de leitura do agendador e do painel; não são limitações aceitas.
