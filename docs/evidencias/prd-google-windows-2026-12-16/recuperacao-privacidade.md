# Recuperação e privacidade — 16/12/2026

A revisão usou o checkout f01eac8, a migração de registro 019, PostgreSQL 18.7
com TLS em loopback e dois bancos novos no mesmo cluster descartável. O código
veio de uma exportação Git sem arquivo de ambiente. As contas, saldos, chaves
de cifragem, certificado local e registro de exclusão foram gerados para o
ensaio. Nenhum banco, resguardo ou log de clientes foi aberto.

## Resultado do ensaio

1. Criamos dois assinantes sintéticos com acesso a saldos delimitado por escopo,
   geramos uma cópia lógica cifrada da conta a excluir e um dump nativo custom
   completo. A cópia nativa de 869.176 bytes levou 334 ms.
2. A exclusão da aplicação removeu o registro e o esquema no banco de origem.
   O restore lógico recusou a tentativa quando o esquema da conta já havia
   sido excluído.
3. Restauramos o dump nativo em banco vazio com falha transacional em caso
   de erro. O restore levou 836 ms e a cópia anterior à exclusão restaurou
   tanto o registro como o esquema excluído.
4. Consultamos o registro sintético da exclusão guardado fora do dump e
   reaplicamos a exclusão no banco isolado em 203 ms. Confirmamos a ausência
   do registro e do esquema. A outra conta preservou o saldo, e o papel
   de aplicação com RLS só leu os dados no seu próprio escopo.

Cópia concluída em 2026-12-16T15:34:27.046Z e exclusão confirmada em
2026-12-16T15:34:27.244Z. Os tempos cobrem comandos e verificações indicados
em um único ensaio pequeno. O intervalo de 198 ms caracteriza o caso
sintético. Uma estimativa de RPO em produção exige medições de atraso da
rotina de cópia, e o RTO exige medir também acesso ao cofre, transferência,
reconciliação, validação e retorno ao serviço. O ensaio usou papéis já
provisionados no cluster local. A [evidência anterior](../lancamento-2026-12-07/restauracao-nativa.json)
cobre a restauração de papéis em destino separado.

## Inventário por armazenamento

| Armazenamento | Evidência e situação |
| --- | --- |
| PostgreSQL PRD no Supabase | O painel registrado em 07/12 mostrou Free sem backup agendado do projeto. A documentação do plano orienta exportar e manter cópia em destino independente. O histórico interno do provedor e a janela de WAL não foram verificados para o projeto. [Evidência do painel](../lancamento-2026-12-07/backup-provedor.json) · [Documentação Supabase](https://supabase.com/docs/guides/platform/backups) |
| PostgreSQL HML no Neon | HML usa dados sintéticos. A oferta pública Free prevê janela de restauração de até seis horas. A configuração da janela e seu uso precisam ser confirmados para a branch HML. [Auditoria dos ambientes](auditoria-defensiva.md) · [Referência Neon](https://neon.com/faqs?a=3eada3f2-b66a-48de-b55f-241db5f5d130) |
| Resguardos de operador e de migração | Há evidências históricas de cópias autenticadas e de uma cópia nativa local. Cópias legadas, pré-migração, pré-restauração, exportações e dumps nativos exigem cadastro explícito. A última cópia de cada classe, o prazo e a custódia externa ainda aguardam prova operacional. [Evidência histórica](../lancamento-2026-12-07/operacao-canais.md) · [Destino e capacidade](../lancamento-2026-12-07/destino-resguardo-gratuito-r4.md) |
| Logs de funções e deploy da Netlify | A documentação de logs de função informa retenção que varia por plano e detalha a janela de logs da interface. O prazo de cada categoria no plano da conta, de eventuais cópias e dos logs de deploy segue sem comprovação nesta revisão. [Logs de funções](https://docs.netlify.com/build/functions/logs/) · [Planos legados](https://docs.netlify.com/manage/billing/billing-for-legacy-plans/legacy-pricing-plans/) |
| Stripe, Telegram e suporte por e-mail | As plataformas podem manter eventos, conversas, anexos e mensagens em suas próprias contas. A revisão de recuperação não inspecionou conteúdo ou prazos efetivos desses históricos. [Serviços e tratamento](../../PRIVACIDADE-E-DOCUMENTOS.md) |

## Critérios operacionais

O [runbook](../../OPERACAO-RECUPERACAO.md#liberação-do-banco-recuperado) mantém
o banco isolado até reconciliar as exclusões confirmadas depois do snapshot.
Use diário autenticado independente da cópia, com identificador interno e
marcador de criação da conta, sem e-mail ou documento. Uma nova ativação do
mesmo identificador exige conferir a identidade histórica antes de excluir.
A evidência para liberar o destino precisa registrar o instante da cópia, o
intervalo coberto pelo diário e a confirmação da ausência das contas e dos
esquemas reconciliados.

Para uso recorrente em PRD, ainda é preciso comprovar a custódia desse diário
fora da origem, inventariar destinos e prazos reais, definir perda máxima e
tempo aceitável, e demonstrar cópia agendada com alerta entregue. A automação
depende dessas definições e de uma rotina de captura que registre exclusões
confirmadas sem lacunas. O ensaio verificou o procedimento com um diário criado
para o laboratório. Nenhum serviço pago, alteração de produção, envio externo
ou expurgo de cliente foi realizado.
