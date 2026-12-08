# Diagnóstico de prontidão do yFinnance

Verificado em 06/12/2026, horário de Brasília (consultas externas já em
07/12 UTC). Escopo: leitura do Git, código e documentação, consultas aos
conectores Vercel/Supabase, GETs públicos e testes sem banco. Não houve
publicação, merge, push, migração, contratação ou alteração de dados de clientes.

## Conclusão

O aplicativo já tem uma versão em produção. O fechamento para lançar a versão
mais recente a clientes pagantes ainda não está demonstrado. Os principais
impedimentos são a divergência entre as versões, o preview indisponível, a
ausência de validação completa do candidato consolidado e a falta de evidência
atual do ciclo comercial e operacional inteiro.

Não há base para atribuir um percentual confiável de conclusão. Funcionalidade
implementada, teste local e publicação são estados diferentes neste projeto.

## Evidência verificada nesta execução

| Item | Resultado |
| --- | --- |
| Domínio público | `https://yfinnance.vercel.app` |
| Deploy que atende o domínio | `dpl_ADgHw6W1mtobLLrrzaQqhR9ifFg2`, READY, Production, `gru1` |
| Revisão informada pelo deploy | `5166078` |
| Produção: `GET /api/saude` | 200, `{ "ok": true }` |
| Produção: `GET /api/auth/estado` | 200, `precisa_criar_conta: false`, `exige_login: true` |
| Produção: `GET /api/transacoes` sem sessão | 401 |
| Produção: `GET /api/cadastro/oferta` sem sessão | 401; a oferta pública não está acessível nesse domínio |
| Produção: GET dos webhooks WhatsApp e Instagram | 404 em ambos, compatível com os canais desligados |
| Preview: `https://yfinnance-preview.vercel.app/api/saude` | 503, `o serviço não conseguiu iniciar. O erro está no log do servidor.` |
| Projeto Supabase `qogpfhaeqlgznkrwanjl` | ACTIVE_HEALTHY, São Paulo |
| Catálogo do banco: tabelas de registro/tenants | 485/485 com RLS habilitada e forçada |
| Catálogo do banco: views de registro/tenants | 479/479 com `security_invoker` |
| Papel `yf_runtime` | Sem superusuário e sem BYPASSRLS |
| Testes sem banco na integração v2 | 96 aprovados, 0 falhas, 0 skips |

As consultas ao banco leram apenas metadados de catálogo. RLS e permissões
verificadas não equivalem a uma nova auditoria integral de isolamento. Não houve
login real nem ensaio comercial nesta execução. A causa do 503 do preview não
foi diagnosticada; exige leitura dos logs do deploy correspondente.

O inventário de variáveis da Vercel foi consultado sem solicitar decifragem nem
exibir valores. As variáveis de proteção do banco e de provisionamento presentes
em Production não aparecem no inventário de Preview, e `YF_URL_CADASTRO` aparece
somente em Preview. É necessário reconciliar a configuração com o código de
cada ambiente. A existência de uma variável não prova que seu valor funciona.

## Onde está cada versão

| Base | Estado e implicação |
| --- | --- |
| `C:/financas`, `redesenho/parte-3`, `1c06106` | Checkout aberto, antigo e com alterações do dono. Não representa a ponta do produto. |
| `main`, `1bbaa01` | Inclui trabalho de proteção, assistentes, cadastro e importação, inclusive a correção OFX e a matriz sintética dos quatro bancos de 06/12. Está um commit à frente da referência local `origin/main` (`ec3b6c7`); não foi feito fetch nesta execução. |
| `integracao/v2-main`, `5f70c97` | Integra a identidade Azul meia-noite e as áreas Início, Extrato, Planejar e Perfil sobre uma base anterior da main. Seu ancestral comum com a main atual é `ec3b6c7`. |
| Produção, `5166078` | Atende o público, mas não contém os incrementos posteriores da main nem a identidade v2. |

**Divergência concreta:** `integracao/v2-main` não contém o commit `1bbaa01`.
Comparada à main atual, perde a leitura de parcelas em `src/importadores/ofx.mjs`,
o teste correspondente em `tests/importadores.test.mjs`,
`tests/importacao-bancos.test.mjs`, o gerador de amostras e as evidências novas.
Isso decorre da base anterior, não de uma remoção intencional comprovada.
O próximo candidato deve reunir os dois trabalhos e conservar esses arquivos.

## O que já tem entrega e evidência histórica

- Núcleo financeiro: contas, lançamentos, faturas, parcelamentos, orçamentos,
  recorrências e relatórios, com regras e testes próprios.
- Proteção do Postgres: papéis separados, RLS forçada, views com permissões do
  invocador, persistência cifrada e ensaios de backup/restauração registrados
  em `docs/ETAPA-1-PROTECAO.md` da main.
- Telegram e leitura local de comprovantes: publicados, com vínculo por convite,
  prévia, confirmação e deduplicação registrados em `docs/ETAPA-2-IA-TELEGRAM.md`.
  IA externa permanece desligada; o caminho de produção documentado usa OCR local.
- Importação histórica: uma versão está publicada; a normalização mais recente
  e a cobertura adicional ainda precisam entrar no próximo corte. Na main,
  `docs/ETAPA-3-IMPORTACAO-HISTORICA.md` registra 177 verificações focadas,
  repetição de 44 casos dos quatro bancos e conferência visual com dados
  sintéticos. Não prova todos os layouts reais de cada banco.
- Redesenho v2: implementado e integrado em branch própria. O registro de
  06/12 informa 126 testes de front e regressões de galeria; declara que a
  suíte com banco e o login real no preview ainda faltam.
- Cadastro Stripe, teste de 14 dias e cortesia administrativa: implementados
  na main. Não se deve seguir o procedimento antigo de Payment Link como se
  ainda fosse o contrato atual: o código novo usa Checkout hospedado.

## O que falta, em ordem

### 1. Formar um único candidato e recuperar a homologação

- Reunir a main `1bbaa01` e a integração `5f70c97`, preservando importação OFX,
  matriz dos bancos, visual v2 e os contratos de cadastro/assistentes.
- Ler os logs e corrigir o 503 do preview; verificar ambiente, chaves, papéis,
  CA, alvo do banco e configuração do cadastro.
- Confirmar que o banco de testes é isolado antes de executar qualquer suíte
  que crie ou remova schemas. O mesmo ref Supabase é chamado de dev nos
  documentos antigos e de produção nos documentos recentes; o nome não é
  uma garantia de isolamento.
- Rodar a suíte completa e a conferência real HTTPS no mesmo candidato.

Critério de saída: uma revisão identificada, com todos os incrementos,
homologação saudável e resultados completos preservados.

### 2. Fechar confiabilidade financeira e de sessão

- Implementar idempotência no servidor para criação de parcelamentos. O código
  atual ainda chama `parcelamentos.criar(db, corpo)` sem chave; o teste da
  folha confirma explicitamente o envio sem chave. Uma resposta perdida pode
  provocar uma segunda série de parcelas no reenvio.
- Corrigir o logout do titular: `src/http/api.mjs` chama
  `auth.encerrarSessao` sem aguardar sua Promise antes de responder.
- Reproduzir a carga e o desempenho após a consolidação. A campanha ampla da
  etapa 4 registra 1.107/1.108, com leitura acima do limite inclusive isolada.
  Não atribuir automaticamente a falha ao plano gratuito nem afrouxar o teto.
- Reclassificar os achados Médios/Baixos de `docs/auditoria/13-triagem.md`
  contra o código atual. Parte foi superada por mudanças posteriores; o
  relatório antigo não é um inventário atual de defeitos confirmados.

Critério de saída: reenvio não duplica dinheiro, logout revoga a sessão e
concorrência/desempenho atendem critérios definidos com evidência.

### 3. Provar a entrada de novos clientes e a cobrança

- Disponibilizar e conferir o cadastro no ambiente correto. No domínio público
  atual a rota de oferta respondeu 401 e `YF_URL_CADASTRO` não consta para
  Production no inventário consultado.
- Ensaiar em modo de teste o ciclo cadastro → Checkout → webhook → criação
  da conta → login → uso → portal → cancelamento/inadimplência → estado de
  acesso, além de reentregas e isolamento entre contas.
- Conferir preço, produto, modo e segredos no ambiente de lançamento, sem
  confundir recursos de teste com recursos live.
- Definir a prova live e a abertura da venda como uma etapa separada, com
  autorização explícita para qualquer cobrança.

Critério de saída: o cliente inicia e administra a assinatura, acessa sua
própria conta e tem o acesso atualizado pelos eventos corretos.

### 4. Fechar a operação antes de ampliar o público

- Confirmar rotina de backup, cópia das chaves, restauração periódica e
  recuperação fora do perfil Windows atual. Os ensaios registrados são úteis,
  mas não demonstram uma rotina contínua configurada hoje.
- Confirmar execução e acompanhamento da retenção, expurgo de anexos, exclusão
  e tratamento das cópias de segurança.
- Definir alertas, responsável por incidentes, limite de capacidade, recuperação
  de acesso e procedimento de retorno compatível com o banco cifrado e suas
  migrations. Não basta voltar o código antigo.
- Revisar comunicações de privacidade, suporte e promessas comerciais contra
  o que a aplicação efetivamente entrega. Não foi feita análise jurídica aqui.
- Atualizar README, RETOMADA e checklist de produção: ainda misturam fases e
  arquitetura antiga SQLite com o produto Postgres e o cadastro atual.

Critério de saída: procedimentos executáveis e responsáveis definidos para
falha, recuperação, exclusão e atendimento.

### 5. Tratar as integrações adicionais como entregas próprias

- WhatsApp: código e sandbox existem. O registro mais recente da etapa 4
  mantém bloqueio de entrega pela Meta (`130497`), chamado aberto, verificação
  de credencial e partes do circuito real pendentes. Não foi consultado o
  chamado Meta nesta execução; esse estado é histórico de 05/12.
- Instagram: falta a conta profissional de teste e a prova real do Direct e
  do isolamento entre canais.
- Open Finance: segue em pausa nos registros atuais. Não é condição para
  oferecer a importação por arquivo, desde que isso esteja claro no produto.
- IA externa: permanece opcional e desligada. O produto pode operar com OCR
  local; ativação depende de condições técnicas e de tratamento de dados
  aprovadas para o provedor escolhido.

Esses recursos podem ficar fora do primeiro lançamento, com os canais
desligados e comunicação compatível. Se forem prometidos no lançamento,
passam a compor seus critérios de aceitação.

## Referências para continuar

- `C:/Users/yuri_/.codex/worktrees/yfinnance-main/financas/docs/ETAPA-1-PROTECAO.md`
- `C:/Users/yuri_/.codex/worktrees/yfinnance-main/financas/docs/ETAPA-2-IA-TELEGRAM.md`
- `C:/Users/yuri_/.codex/worktrees/yfinnance-main/financas/docs/ETAPA-3-IMPORTACAO-HISTORICA.md`
- `C:/Users/yuri_/.codex/worktrees/yfinnance-main/financas/docs/ETAPA-4-WHATSAPP-INSTAGRAM.md`
- `C:/financas/.worktrees/integracao/docs/superpowers/execucoes/2026-12-06-redesenho-v2.md`
- `C:/financas/.worktrees/integracao/docs/superpowers/specs/2026-12-06-redesenho-v2-azul-meia-noite.md`
- `C:/financas/.worktrees/integracao/docs/auditoria/13-triagem.md`

Restrições: preservar as alterações do dono em `C:/financas`, inclusive
`docs/ANDAMENTO-FASE-T.md`; não usar `git add -A`; não publicar, enviar push,
fundir branches principais, migrar produção, mudar credenciais, contratar
serviços ou realizar cobranças sem pedido específico. Testes destrutivos
somente em banco isolado, com dados sintéticos e alvo conferido. Nenhuma
próxima etapa foi iniciada por este diagnóstico.

---

## Adendo da execução autorizada de 07/12/2026

Este adendo preserva o diagnóstico acima. O pedido posterior do titular autorizou
consolidação, commits, push e publicação após os critérios, com custo zero e sem
cobranças reais. As antigas restrições de publicação eram o contexto daquele
diagnóstico, não revogação dessa autorização posterior.

O registro único atualizado está em
`C:/Users/yuri_/.codex/worktrees/yfinnance-lancamento/financas/docs/EXECUCAO-LANCAMENTO-2026-12-07.md`.
A base candidata é o merge `ac97c0e` de main `1bbaa01` com v2 `5f70c97`;
correções adicionais, campanhas e revisão final estão identificadas nesse registro.
O checkout do dono foi preservado, com atualização documental apenas por adendo.

Foram executadas campanhas completas no PostgreSQL local novo e isolado,
regressões financeiras/de autenticação, restauração cifrada sintética com RLS,
carga de 50 mil lançamentos e navegador com UI/API reais nos dois temas e tamanhos.
Resultados intermediários não substituem a rodada final nem provam o ciclo
comercial hospedado. A evidência distingue layouts sintéticos de bancos reais.

Produção permanecia em `5166078`, deploy `dpl_ADgHw6W1mtobLLrrzaQqhR9ifFg2`.
O preview antigo recusa migration presente no banco e ausente no pacote antigo;
a guarda foi preservada. Falta homologação remota isolada/configurada. Não se
copiou o banco de produção e não se contratou infraestrutura paga.

Continuam portões de liberação: ciclo Checkout hospedado completo, operação de
backup/alerta e recuperação fora da máquina, direitos/retenção e decisão D-7,
provas reais de canais ou decisão explícita de exclusão de escopo. WhatsApp130497
é evidência histórica até nova consulta autenticada; Instagram não tem prova
completa. Telegram respondeu às consultas de bot/webhook sem nova mensagem de
ensaio. Não houve decisão tácita de lançar sem recursos, corte em produção,
cobrança real ou enfraquecimento de proteção para contornar o 503.

Consultar o registro único para os resultados finais desta execução e seus
arquivos de evidência; não interpretar este adendo como anúncio de prontidão.

### Atualização final de evidência em 07/12/2026

A suíte final do candidato passou 1.251/1.251, com zero falhas/pulos; arquivo
`suite-2026-12-07T14-57-42-536Z.tap` no registro único. O chamado Meta foi consultado
autenticado e está Closed, sem resposta visível liberando entrega. O painel
Supabase Free confirmou ausência de backups agendados incluídos. A tentativa de
homologação com cotação zero foi recusada pelo limite de dois projetos gratuitos
ativos; não houve upgrade nem alteração dos projetos existentes. Esses fatos
substituem os relatos anteriores de falta de leitura atual dos painéis.

A produção continua preservada; esses resultados não tornam completos o ciclo
Checkout hospedado, operação de recuperação, decisões de privacidade/deduplicação
ou testes reais dos canais. O registro único contém o commit candidato e os
passos mínimos para remover os bloqueios, sem necessidade de novo prompt.

Código candidato enviado: 2697ab1d6b1397a66b9bf852124903352fc93235, tag yf-lancamento-validado-local-2026-12-07, branch lancamento/validacao-2026-12-07 no repositório yurimags/yFinnance. Produção 5166078 preservada; sem corte.


## Retomada validada localmente — 07/12/2026, r2

O titular adiou explicitamente WhatsApp e Instagram e manteve a ordem de
publicar os demais recursos sem gastos nem aprovações rotineiras. Os canais
Meta ficam preservados e desabilitados, apresentados como indisponíveis neste
lançamento. Open Finance continua em pausa; IA externa desligada e OCR local.

Candidato da retomada: branch lancamento/validacao-2026-12-07, tag anotada
yf-lancamento-validado-local-2026-12-07-r2 (validação LOCAL, não release).
Preserva main/v2, OFX parcelado e matriz de quatro bancos. Foram corrigidos:
ocorrências legitimamente iguais/importações sobrepostas com revisão explícita;
direitos de exportação/exclusão para estados sem acesso financeiro e protocolo
de segurança; exportações legadas sob suspensão/logout concorrentes; busca
cifrada com passagem FTS única; corridas de navegação/modal e rolagem mobile;
exclusão de conta histórica com resposta409 preservando constraints. Mantêm-se
os corretivos anteriores de idempotência, logout e isolamento.

Suíte completa congelada: 1.288/1.288, zero falhas/pulos/cancelamentos/TODOs,
445.206 ms, TAP suite-2026-12-07T16-20-46-897Z.tap. As rodadas anteriores com
falhas foram preservadas com diagnóstico/correções, sem aumento de limites.
50mil lançamentos: FTS1.525 ms para teto3.600, páginas1.363/1.666 ms para
tetos1.600/2.000. Navegador real:83 verificações gerais,36 importação,29 direitos,
mais5 modal/foco;28 capturas finais em computador/celular e claro/escuro.
Restauração nativa sintética:13.333 ms, dump2.645.944 bytes, saldos/faturas iguais
e runtime/provisionador sem superusuário/BYPASSRLS. Nenhum dado pessoal real
foi copiado ao laboratório. Revisão independente final sem achado bloqueador
concreto. Ensaios locais não certificam operação ou latência hospedada.

Bloqueios externos reais: Supabase Free recusou terceiro projeto; Neon Free
exige aceite humano; Vercel Hobby restringe uso comercial. Netlify Free permite
uso comercial com limite rígido sem cobrança e é alternativa a verificar,
mas falta autenticação/aceite do titular no painel. Nenhuma conta ou contrato
foi aceito pelo agente. O primeiro passo mínimo é entrar em app.netlify.com
na conta Free, sem cartão/upgrade, devolvendo o controle. O banco integrado
pode evitar segundo cadastro Neon; compatibilidade e segurança ainda precisam
ser demonstradas. Nenhum recurso pago, contratação ou cobrança real ocorreu.

Continuam obrigatórios: homologação hospedada isolada; Checkout/webhook e
ciclo de assinatura reais sandbox; configuração live sem cobrança; prova
Telegram no candidato; backup/alertas recorrentes, recebimento e kit real
fora do perfil Windows; identidade/contato público e tratamento operacional
de cópias/logs. Não se inventaram responsáveis ou decisões jurídicas.

Produção continua em https://yfinnance.vercel.app, revisão5166078, deploy
dpl_ADgHw6W1mtobLLrrzaQqhR9ifFg2. Oferta pública antiga responde401. Sem
migrations/corte, sem integração à main até cumprir os portões. Registro único
EXECUCAO-LANCAMENTO-2026-12-07.md e evidências hospedagem-gratuita.md,
fts-paginacao-cifrada.md e direitos-assinante.md contêm provas reproduzíveis.
Não está pronto para declaração de lançamento concluído.

Código da retomada enviado e conferido: cd4d888dc681bf5390703aa583fe897e47dc983e, tag yf-lancamento-validado-local-2026-12-07-r2. Main ec3b6c7 preservada; zero deploys do candidato; produção 5166078 READY e saúde200, oferta401, reconferidas às13h38 de Brasília. Detalhes no registro único e git-e-producao-r2.json.


## Atualização da execução contínua — 07/12/2026, r3 hospedada

As conclusões históricas acima permanecem preservadas. O registro corrente é
[EXECUCAO-LANCAMENTO-2026-12-07.md](EXECUCAO-LANCAMENTO-2026-12-07.md).

- Candidato resguardado/enviado até41cce8a12aad6054cfd06f1f519a285cdbc99946.
  Main remota ec3b6c7 e produção5166078 permaneceram intactas.
- Homologação separada Neon Free rapid-water-94447087/PG18.7, São Paulo,
  chaves próprias, sem cópia pessoal de produção. Produção Supabase continua
  PG17.6. Papéis e CA estritos, sem enfraquecer RLS/cifra para servir preview.
- Netlify Free Legacy: site e8c6834e-5a66-4738-958b-e9a2ce9551c6, deploy
  6b16fad84272a2440c7ad12b da revisão0ca3c4e, saúde/oferta200. URL:
  https://yfinnance-homologacao-20261207.netlify.app. É homologação, não corte.
  O primeiro build recusou três valores públicos classificados como Secret;
  apenas essas classificações foram corrigidas. Scanner permaneceu ativo.
- Homolog Vercel dpl_9Rx5as3LRDryYPwkRmanotM6s1Ka READY, projeto próprio,
  YF_AMBIENTE=homologacao/Stripe test, sem alterar a configuração da produção.
- Cadastro/Checkout sandbox/nome-senha/primeiro uso reais pelo navegador:
  saldo1.500,00 menos despesa25,90 =1.474,10, preservado após recarga. Portal
  Stripe real aberto; webhook genuíno aplicado uma vez. Clock no mesmo cliente
  provou fim do trial sem cartão→cancelada→financeiro bloqueado no navegador.
  Beta concluiu provisionamento/autenticação no servidor após Checkout Netlify;
  conferência visual foi interrompida por outra extensão do Chrome. Não inferir
  erro de produto nem declarar o ciclo Beta inteiro concluído.
- Prova API real nos dois provedores:50 verificações de sessão/cookies/
  renovação/logout/revogação imediata/isolamento entre contas e operador, sem
  falhas. Só sessões sintéticas deste ensaio foram encerradas.
- Suíte completa com correção de convites de canais:1.304/1.304, zero pulos.
  Rodada nova em Node22 após alterações de desempenho/risco:1.331/1.335,
  quatro falhas preservadas (camadas do módulo novo e registro local antigo).
  Módulo movido à camada correta, sem ampliar allowlist; laboratório migrado
  com resguardo. Nova rodada integral em andamento, sem aprovação antecipada.
- Ensaio hospedado de50mil lançamentos por conta encontrou latência material
  em rotas reais. Causa parcial comprovada: leituras/decifrações e contagens
  repetidas. Correções sem DDL/caches de saldo/relaxamento de segurança passam
  por regressões e exigem medição posterior hospedada. Tetos não aumentados.
- Fila cifrada de risco de cobrança implementada no candidato, sem ação
  financeira automática. Migration010 só aplicada no lab, ainda não em
  produção nem Neon neste registro. Novos13eventos não foram habilitados.
- Backup/monitor/expurgo recorrentes comprovados apenas com dados sintéticos;
  pacote abriu/restaurou em Linux sem perfil Windows. Agenda/destino externo
  de produção, alerta recebido e kit real fora do perfil ainda são portões.
- Nome público confirmado pelo titular: Yuri Magalhães de Souza; contato
  ytechyuri@gmail.com. Não confundir identificação confirmada com política
  pública e atendimento já operacionais.
- Decisão expressa: WhatsApp e Instagram ficam para depois; permanecem
  indisponíveis neste lançamento. Telegram segue no escopo e exige prova
  real do candidato; Open Finance pausado e IA externa desligada.

Nenhuma cobrança real, compra ou plano pago foi executado. Não há declaração
 de aplicativo pronto nem publicação final nesta atualização. Evidências estão
 em docs/evidencias/lancamento-2026-12-07 no worktree de lançamento.


## Atualização comprovada — 07/12/2026, R7 hospedada

Histórico anterior integralmente preservado. Estado corrente detalhado em
EXECUCAO-LANCAMENTO-2026-12-07.md no worktree de lançamento.
- Revisão68df4fa0095c489898c09e752daea08d21df21c2, tagR7, suíte COMPLETA
  Node22.23.5:1.372/1.372, zero fail/cancel/skip/todo. Fonte congelada.
- Homologação Netlify https://yfinnance-homologacao-20261207.netlify.app,
  deploy6b17234a155639665f1c7dd3; Vercel dpl_ApnL42oxDvipZWWhWkgbgPxxBwLF
  no projeto isolado. Neonrapid-water-94447087 sem dados pessoais de produção.
- Timeout reproduzido com fila exclusiva de inicialização: corrigido com
  validação READONLY/ciclo compartilhado, mantendo mutações exclusivas.
  Ensaio hospedado46/46HTTP,4Inícios,2exports, sem502/504; latência Netlify
  remanescente14,8/7,4s(Início),17,6s(export) documentada, sem ampliar limites.
- Ciclo sandbox completo até cancelamento/DELETE: assinatura Beta canceled,
  registro/schema ausentes. Reenvio real invoice.paid200 não recriou conta.
  Estorno revisado no painel, exportaçãoGUI e móvelclaro/escuro conferidos.
- Backup realv2+recuperação OFFLINE comprovados:485tabelas,395views cifradas,
  25saldos/12faturas contra o SNAPSHOT ORIGINAL, SEM consultar a origem.
  Novo pacote cifrado+34backups anteriores preservados; destino removido.
- Ainda faltam custódia fora do DPAPI, agenda/destino/alerta reais, Telegram
  isolado entregue ao chat e decisões/instrumentos de privacidade/retencão.
  Proposta pública pronta com Yuri Magalhães de Souza/ytechyuri@gmail.com,
  sem publicar promessas não demonstradas. WhatsApp/Instagram adiados.
- Main ec3b6c7 e produção5166078 não foram cortadas. Nenhum gasto, cobrança
  real, compra, plano, mensagem a terceiro ou exclusão de dado real.
  NÃO declarar produção pronta enquanto os portões restantes estiverem abertos.


## Adendo R8 — refino recuperado e slider — 07/12/2026

Revisão funcional 5b566842500dd7ba5c09ac42c3afdcab7d17d627, tag yf-lancamento-validado-local-2026-12-07-r8.
Refino de UX/UI antes sem commit e restrito à galeria foi resguardado e integrado
à aplicação.135 originais e135 cópias conferidos sem alteração. Motion15.0.1
MIT local e Bricolage local; contadores, cartões e indicadores preservados.
Slider vertical nas áreas principais e horizontal nas subabas, com regressões
e revisão independente por subagentes conforme pedido expresso.

Suíte completa final1.384/1.384, zero falhas/pulos/cancelamentos/TODO;Node22.23.5
e PostgreSQL17.6 local isolado;442188,7269ms. Navegador/API reais sintéticos,
claro/escuro, computador/celular, direções observadas, teclado, privacidade e
limpeza sem overflow. Fixture local criada nesta rodada foi removida; dados
reais e resguardos permanecem preservados.

Homologação https://yfinnance-homologacao-20261207.netlify.app (Published
6b17344d993e5560fcb4fcdb) e alias Vercel de homologação (READY
dpl_5Pu4sXdnBXN3dUw7Y4u58ujeQKSy). Assets comparados ao candidato;saúde200
nos dois. Conferência real pós-publicação na Netlify com sessão renovada,
Início/Planejar/Orçamentos/Perfil/Aparência e dados concluídos.

Produção original5166078 e main ec3b6c7 não receberam o candidato: permanecem
os impedimentos externos de custódia/rotina operacional, Telegram e privacidade
registrados no adendo R7. WhatsApp/Instagram adiados por decisão do titular.
Nenhum gasto, contratação, cobrança real ou compra de domínio. Pesquisa oficial
de preços/subdomínios está em pesquisa-dominios-2026-12-07.md.

Evidências únicas na worktree de lançamento:docs/EXECUCAO-LANCAMENTO-2026-12-07.md
e docs/evidencias/lancamento-2026-12-07/deploy-homologacao-r8.json.

## Adendo R9 — estabilização e conferência funcional — 07/12/2026

A revisão funcional `275ed4ae2178fd7c7745fe115ede9a1d4497f91e` corrigiu a tela 503 que escondia o 404 de conta indisponível, a orientação para conclusão de Checkout e a resposta de carregamento com recuperação de foco. A suíte integral aprovou **1.392/1.392** com Node 22.23.5 e PostgreSQL 17.6 local. Chromium com API e banco reais confirmou sessão, exclusão, operador e importações sintéticas. O registro integral, resultados por frente e limites de prova estão na [execução única](EXECUCAO-LANCAMENTO-2026-12-07.md#r9--estabilização-funcional-e-verificação-hospedada).

Os ambientes de homologação publicaram a revisão com saúde e oferta 200, conteúdo estático conferido e renovação real de sessão. Netlify `6b1746a2273f9f370cf2bbdf` e Vercel `dpl_2ZrRvPwZG5aB3LXL7KUJGSDgqyRH`. O aviso de navegação apareceu em 2 a 9 ms. Na Netlify, a espera por dados ainda chegou a 46,68 s no primeiro Início após login, com 17,62 e 10,95 s em dois retornos. A Vercel registrou 3,17 s, 0,63 s e 0,34 s sob o mesmo procedimento. [Evidência vinculada à revisão](evidencias/lancamento-2026-12-07/deploy-homologacao-r9.json) · [Amostras HTTP e navegador](evidencias/lancamento-2026-12-07/navegador-hospedado-r9.json)

Continuam em aberto a entrega real de Telegram em bot e chat isolados, o destino/agenda/alerta de backup, a custódia independente do DPAPI e os instrumentos e decisões de retenção e atendimento. Nenhum corte de produção, contratação, compra ou cobrança real ocorreu.

## Adendo da retomada R9 — 07/12/2026

A exclusão normal com leituras concorrentes confirmou HTTP 200 e remoção do schema e do registro. A R9 retornava 500 a leituras já em curso quando o schema sumia. A correção local `a93817a9ad5cc590cd0dac37df056e42310fee32` passou a responder 404 quando o registro confirma a ausência e preservou o 500 de falhas para conta existente. **1.395/1.395** na suíte integral local. [Ensaio HTTP e suite](evidencias/lancamento-2026-12-07/exclusao-concorrente-retomada-r9.md)

A nova amostra de homologação confirmou Início em 15,07 s na Netlify e 1,33 s na Vercel e exportação em 17,74 s e 0,53 s. A Netlify executou em Ohio e a Vercel e o Neon sintético em São Paulo. Um protótipo local agrupou as leituras de estado em uma transação e reduziu 75 para 27 comandos PostgreSQL. O perfil local e a coleta hospedada delimitam o que foi medido. [Latência Netlify](evidencias/lancamento-2026-12-07/latencia-netlify-retomada-r9.md) · [Perfil PostgreSQL](evidencias/lancamento-2026-12-07/perfil-postgres-retomada-r9.md)

A prova local de Telegram passou, com entrega externa pendente de bot e chat isolados. O modelo de backup recusou uma cópia sintética na escala da real e o destino dedicado não estava acessível. Custódia, retenção e alertas permanecem pendentes de decisão e prova. Sem custos, mudança em produção ou publicação nesta retomada. [Registro consolidado](EXECUCAO-LANCAMENTO-2026-12-07.md#retomada-da-r9--exclusão-concorrente-latência-e-operação)
