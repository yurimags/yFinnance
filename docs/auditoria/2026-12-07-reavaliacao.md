# Reavaliação da triagem — 07/12/2026

Referência: [13-triagem.md](13-triagem.md), 79 IDs de origem, **77 causas após as duas fusões**. Esta reavaliação usa as 18 causas `AUD-001` a `AUD-018` e os 59 IDs restantes da seção 5. A4-01 está incorporado a A1-01/AUD-004; A11-02 a A5-01/AUD-002. Não somar as duplicatas novamente.

Escopo: leitura do candidato compartilhado `main + v2`, fontes e testes presentes em `C:/Users/yuri_/.codex/worktrees/yfinnance-lancamento/financas`, relatórios das frentes e evidências de 07/12. Nenhuma fonte foi alterada por esta reavaliação. As linhas antigas dos relatórios são históricas; os caminhos e comportamentos abaixo referem-se ao candidato. Não se reexecutaram aqui as 77 reproduções ou mutações de teste.

**Critérios.** `Corrigido` significa que a causa tem tratamento identificável no código e teste ou evidência citada; não equivale a validação remota, aceite jurídico ou operação contínua. `Permanece` inclui correção parcial e lacuna de teste ainda presente, mesmo quando outros testes passaram. `Decisão pendente` reserva matéria cujo comportamento/prazo não pode ser inventado pela implementação. Uma correção em execução fica aberta até a prova final. A suíte geral e seus resultados pertencem ao registro da execução principal; os TAP intermediários não representam automaticamente o último estado das fontes.

## As 18 causas originalmente altas

| Causa / IDs de origem | Estado | Reconferência e limite |
|---|---|---|
| AUD-001 / A12-202 | Corrigido | `varrer-retencao.mjs` anuncia modo antes de conectar; `npm-run.test.mjs` usa URL inalcançável para testar a flag. A suíte não precisa executar expurgo real para provar transporte de argumento. |
| AUD-002 / A5-01, A11-02 | Corrigido | `interpretar.mjs` distingue milhar agrupado e decimal completo; `interpretar.test.mjs` contém valores com R$ sem ponto e milhar sem centavos. A ambiguidade nova N-3 é registrada separadamente. |
| AUD-003 / A3-01 | Corrigido | Empréstimo da conexão pertence à transação, com `AsyncLocalStorage`, soltura própria e `fechar` sem liberar empréstimo em voo. `banco-emprestimo.test.mjs` cobre sobreposição. Não confundir com A3-02, abaixo. |
| AUD-004 / A1-01, A4-01 | Corrigido | O vínculo Stripe não pode ser substituído por compra de outro cliente com mesmo e-mail; webhook agora confere cliente, assinatura, plano e estado sob lock. `cobranca.test.mjs` e [cobranca.md](../evidencias/lancamento-2026-12-07/cobranca.md). |
| AUD-005 / A8-01 | Corrigido | Exclusão titular/operador confirma estado remoto e cancela antes de remover registro sob lock; 404 remoto falha fechado. Testes de portal/exclusão e prova sandbox de cancelamento em `cobranca.md`. Não houve venda live. |
| AUD-006 / A7-02 | Corrigido | Confirmação da pendência relê estado com lock na transação; `assistente.test.mjs` mede confirmações simultâneas. Não é a mesma reserva de update do A7-04. |
| AUD-007 / A7-01 | Corrigido | Servidor valida replay/conteúdo com chave; estado do formulário em `src/web/lancamento-estado.js` conserva a mesma chave por abertura e envio. `dominio.test.mjs` e `lancamento-estado.test.mjs`. |
| AUD-008 / A11-01 | Decisão pendente | A importação deixou de falhar por hash repetido no próprio arquivo; `importadores.test.mjs` verifica entrada de um item. **A segunda compra idêntica legítima continua suprimida.** N-6/D-7 segue aberto; não há decisão nova autorizando ocorrência no hash. |
| AUD-009 / A9-01 | Corrigido | `core/conexao.mjs` instala ouvintes de erro no pool e nos clientes. A proteção trata erro ocioso; não promete disponibilidade do provedor. |
| AUD-010 / A9-02 | Corrigido | Leitor OFX usa busca linear; casos hostis de espaços e milhares de blocos abertos em `importadores.test.mjs`. |
| AUD-011 / A9-03 | Corrigido | PDF limita descompressão por stream/arquivo e percorre objetos linearmente; `pdf-fatura.test.mjs` tem bombas e entradas incompletas. OCR/PDF rasterizado tem limites próprios. |
| AUD-012 / A8-02 | Corrigido | Exportação representa `bytea` em base64 e tamanho, omitindo bytes vencidos; `backup.test.mjs` prova round-trip e tamanho da foto de 300 KB. Soma arbitrária de muitos anexos não foi certificada como ilimitada. |
| AUD-013 / A4-02 | Corrigido | Rota e domínio desativam operador e sessões atomicamente; o painel atual `src/web/admin.js` tem ação de desativação e confirmação. A antiga pendência de botão N-7 não se aplica ao candidato. |
| AUD-014 / A2-01 | Corrigido | `exigirAlvoDoEnv` é aplicado no setup e limpeza; divergência de ambiente ou referência de produção recusa antes da conexão. Esta execução usa `.env` novo do laboratório sintético. |
| AUD-015 / A12-101 | Corrigido | `banco.test.mjs`/`banco-emprestimo.test.mjs` sobrepõem operações; a triagem registra prova histórica vermelha contra devolução antecipada. Não se repetiu aquela sabotagem nesta leitura. |
| AUD-016 / A12-201 | Corrigido | `pg-schema.test.mjs` varre todas as migrations e definições posteriores; casos recíprocos contra DDL posterior presentes. |
| AUD-017 / A12-203 | Corrigido | Portões incluem `api/`, função de produção, nas varreduras de rede/credencial/log/corpo. O antigo 503 de configuração também foi tratado em A2-05. |
| AUD-018 / A12-204 | Corrigido | Regex de saúde usa `String.raw` e caso recíproco detecta closure sobre dado. `webhook.test.mjs`. |

## As 59 causas originalmente médias e baixas

| ID | Estado | Reconferência e evidência/limite |
|---|---|---|
| A1-02 | Corrigido | `configHospedado` exige segredo de access compartilhado na Vercel; o contexto recebe a configuração. Não depende de sorteio independente por instância hospedada. |
| A1-03 | Corrigido | `src/web/renovacao-sessao.js` reúne renovação concorrente no mesmo contexto JavaScript. Há regressão de refresh; coordenação entre abas não foi declarada comprovada. |
| A2-02 | Corrigido | `opcoesTlsPg` exige verificação/CA remota e impede parâmetros SSL da URL de sobrepor configuração; `tls-pg.test.mjs`. Preparação de banco e conexão usam a política comum. TLS local sintético permanece distinto do remoto. |
| A2-03 | Corrigido | Origin da mutação precisa corresponder ao Host; cookies homônimos ambíguos são recusados em qualquer ordem. `seguranca-origem-cookie.test.mjs`. |
| A2-04 | Corrigido | Todos os segredos da rotação precisam de prefixo `whsec_` e comprimento mínimo de 32 caracteres. `rotacao.test.mjs` cobre valor curto/inválido em posições distintas. |
| A4-03 | Corrigido | Confirmação valida centavos contra teto antes de lote/lançamento. `confiabilidade-financeira.test.mjs` mede extremos positivo/negativo e ausência de gravação. |
| A4-04 | Corrigido | Edição/exclusão genérica recusa pernas de pagamento e operações protegidas de parcelamento. Regressão real de pagamento simultâneo e bloqueio das duas pernas em `confiabilidade-financeira.test.mjs`; parcelamento tem operações próprias. |
| A4-05 | Corrigido | Rollover percorre o histórico necessário, sem janela truncada de 36 meses. Regressão de 40 meses em `confiabilidade-financeira.test.mjs`. |
| A4-06 | Corrigido | Gasto abate estorno explicitamente vinculado por `estorno_de_id`; regressão compra/estorno em `confiabilidade-financeira.test.mjs`. Crédito sem esse vínculo não é adivinhado como estorno. |
| A4-07 | Corrigido | Recorrência preserva competência já provisionada quando muda o dia, inclusive concorrência. Regressão real em `confiabilidade-financeira.test.mjs`. |
| A5-02 | Corrigido | Valor `null`/inválido permanece ausente e nome da loja não vira valor. Prévia estruturada validada e `comprovante-campos-seguros.test.mjs`; [telegram-ia.md](../evidencias/lancamento-2026-12-07/telegram-ia.md). |
| A5-03 | Corrigido | Campos estruturados não voltam ao parser de comandos; estabelecimento não define valor, data, sentido, parcelas ou conta. Casos hostis com números e comandos no nome em `comprovante-campos-seguros.test.mjs`. |
| A5-04 | Corrigido | Strings do titular/documento são escapadas antes da composição Markdown da resposta no assistente. Leitura do corretivo no candidato; não se enviou caso hostil real ao Telegram nesta reavaliação. |
| A6-01 | Corrigido | Empate de segundos não descarta cancelamento; estado atual consultado e preferência restritiva nos empates sem consulta. Regressões de ordens em `cobranca.test.mjs`; `cobranca.md`. |
| A6-02 | Corrigido | Evento, chave, Checkout e assinatura conferem modo test/live coerente; `stripe-reconciliacao.test.mjs` e `cobranca.md`. |
| A6-03 | Corrigido | Preço e quantidade são conferidos; fatura avulsa não cria assinante; assinatura fora do plano perde acesso. Testes de webhook/assinatura e `cobranca.md`. |
| A6-04 | Corrigido | Configuração aceita `rk_test_`/`rk_live_` além de `sk_`; permissões necessárias da chave restrita ainda dependem da conta escolhida. |
| A7-03 | Corrigido | Pagamento e reconciliação relêem estado sob transação/lock; reconciliação recalcula delta corrente e tem espera limitada. `confiabilidade-financeira.test.mjs`, `reconciliacao-corrente.test.mjs` e [reconciliacao-revisao.md](../evidencias/lancamento-2026-12-07/reconciliacao-revisao.md). |
| A7-04 | Corrigido | Reserva, efeito e desfecho do update compartilham transação; falha de infraestrutura faz rollback e reentrega recupera. `telegram-retry-atomico.test.mjs`, prova vermelha/verde em `telegram-ia.md`. Resposta externa ao chat pode repetir após rollback posterior ao envio. |
| A8-03 | Corrigido | Fluxo atual `src/web/mais.js` baixa JSON e oferece exclusão confirmada. Código legado de Ajustes em `telas.js` ainda contém mensagem antiga de diretório; não é usado como evidência de download correto. Estados bloqueados são A8-09. |
| A8-04 | Permanece | Novo CLI `expurgar-anexos.mjs` chama o expurgo por tenant, com modo seco. **Não foi comprovada execução periódica real**; agendador consultado pelo coordenador não mostrou rotina da aplicação. Implementação parcial não comprova cumprimento dos 30 dias. |
| A8-05 | Corrigido | Trilha administrativa minimiza snapshots `antes`/`depois` sem e-mail do cliente; `auditoria-privacidade.test.mjs`. Não houve expurgo retroativo de logs reais. |
| A8-06 | Decisão pendente | Exclusão do schema não apaga backups/WAL/cópias históricas; política de prazo, inventário e prevenção de reintrodução após restauração precisam ser definidos. Nenhuma remoção real autorizada nesta execução. |
| A8-07 | Corrigido | CLIs usam pasta `tenant_<slug>` validada para backup e resguardo pré-restauração. `operacao-portatil.test.mjs` rotaciona B e prova preservação da única cópia de A e do legado. Backups antigos compartilhados continuam preservados. |
| A8-08 | Corrigido | Exportação exclui sessões, verificadores de senha e tabelas internas; teste compara financeiro/identidade preservados sem campos secretos em `operacao-portatil.test.mjs`. Dump operacional segue completo. |
| A8-09 | Decisão pendente | Suspenso, licença vencida e inadimplente fora da graça não têm política de acesso/portabilidade/exclusão/prazo equivalente a cancelado. `mais.js` ainda manda resolver assinatura para baixar dados nesses estados. Não se inventou retenção ou base legal. |
| A8-10 | Permanece | OCR local e bloqueio de IA externa sem política elegível reduzem envio, mas não comprovam consentimento completo. Há texto legado em `telas.js` sobre Anthropic/pasta local que não corresponde ao desenho atual; não se comprovou política atual com destinatário/transferência/retirada por operação. |
| A8-11 | Decisão pendente | Registro de acesso por IP, origem confiável do cabeçalho e prazo/base de retenção não foram comprovados. Não se acrescentou coleta de dados por suposição jurídica. O titular precisa definir a política e validar os deveres aplicáveis. |
| A9-04 | Corrigido | CSV tem limites de bytes, linhas, colunas e células antes da expansão; `LIMITES_CSV` limita também documentos estreitos/hostis. Não há promessa de aceitar extrato arbitrariamente grande. |
| A10-01 | Corrigido | Logout aguarda revogação antes da resposta; regressão em `logout-revogacao.test.mjs` e efeito de access/refresh por sessão em `auth-revogacao-concorrencia.test.mjs`. |
| A10-02 | Corrigido | Tentativas concorrentes de senha são serializadas; testes de titular e operador em `auth-revogacao-concorrencia.test.mjs` verificam bloqueio após cinco falhas simultâneas. |
| A10-03 | Corrigido | Lock por cliente Stripe engloba leitura do estado atual e aplicação; guarda de ordem não é mais ler/escrever solto. Testes de concorrência e `cobranca.md`. |
| A12-102 | Corrigido | Novo caso em `protecao-pg.test.mjs` rebaixa a sequência **antes** da restauração, chama `restaurarTenant` real e insere com `yf_runtime` depois, exigindo ID acima do máximo do resguardo. O coordenador informou verde em 1,8 s. O caso legado `backup.test.mjs` ainda faz `setval` manual, mas deixou de ser a única prova desse efeito. |
| A12-103 | Permanece | Portão continua por linha: `fimDaChamada` na linha corrente, `antes === ''` para chamada solta e declaração baseada em `async`. Não foi demonstrado fechamento das três formas do relatório original; correções de casos individuais não tornam o detector completo. |
| A12-104 | Permanece | Portão de entrypoint ainda usa `fonte.includes(cfg.chave)` sem provar transporte ao contexto. Teste real do adaptador melhora cobertura de login, mas não substitui o recíproco de cada chave. |
| A12-205 | Permanece | Varredura ainda procura `app.dirTemp` enquanto o tenant usa contexto preparado separadamente. Não se repetiu sabotagem que prove detecção do marcador efetivamente inserido nos campos do tenant. Testes novos de vazamento não fecham automaticamente esse denominador específico. |
| A12-206 | Permanece | Caso de confiança abaixo de 80 ainda coincide com conta ausente. Não foi localizada prova isolada da confiança como única condição faltante. Leitura de IA agora exige confirmação, mas o fluxo de texto direto conserva esse portão. |
| A12-207 | Permanece | Caso TOKEN ainda autentica só Alice e depende de Bruno ter dono criado pelo caso anterior. Não houve reprodução isolada nem independência explícita do segundo dono. |
| A12-208 | Permanece | Compensação de provisionamento ainda confere lista de registro e retry; não prova ausência do schema órfão da tentativa falha. A3-02 trata outra corrida. |
| A12-209 | Permanece | Propriedades de fatura continuam usando `ultimoDiaDoMes`, `montar`, `Math.min` e helpers compartilhados como oráculo. A regressão concreta de A11-03 é útil, porém não torna esse oráculo independente. |
| A12-210 | Permanece | Janela de renda ainda afirma só `criadas <= 4`; zero satisfaz. Outros testes provam renda normal, mas não o resultado exato desse cenário retroativo. |
| A2-05 | Corrigido | Adaptador devolve 503 público genérico, sem nomes/tamanhos/valores da configuração; caso no `adaptador.test.mjs` e portão de corpo de erro atualizado. |
| A2-06 | Corrigido | `segredoConfere` recusa vazio/null/undefined; `seguranca-origem-cookie.test.mjs` compara também entradas não vazias. |
| A2-07 | Corrigido | `validarTenant` agora informa “3 a 56 caracteres”, coerente com a regex e o teto do schema PostgreSQL. Correção do coordenador relida nesta atualização. |
| A3-02 | Permanece | Correção comunicada como em execução pelo coordenador; ainda não recebida prova final nesta versão do relatório. Não antecipar fechamento de corrida entre exclusão e `criarSeFaltar`. |
| A4-08 | Corrigido | Conciliar exige delta corrente zero e ajuste usa diferença corrente sob lock; regressões reais em `reconciliacao-corrente.test.mjs`. |
| A5-05 | Corrigido | Leitura de IA exige confirmação; completude de frase já não libera lançamento automático da imagem. Fecha o efeito inseguro original sem tratar autoconfiança do modelo como garantia. `comprovante-campos-seguros.test.mjs` e `telegram-ia.md`. |
| A6-05 | Corrigido | Erro remoto Stripe recebe mensagem pública fixa em `integracoes/stripe.mjs`; não retorna descrição crua ao titular. Testes portal/Stripe conservam estado e mensagem segura. |
| A7-05 | Permanece | Criação administrativa ainda não tem chave de replay. Desativação e reset existem como recuperação, mas não tornam o POST idempotente após perda da resposta. |
| A8-12 | Corrigido | Logs de 4xx usam mensagem genérica, preservando nome digitado somente onde apropriado à resposta ao titular; teste de privacidade no candidato. Não houve limpeza retroativa de logs reais. |
| A9-05 | Corrigido | Inferência de CSV percorre linhas em vez de espalhar array em `Math.max`/`push`; limites explícitos recusam excesso antes de stack overflow. |
| A9-06 | Corrigido | Despacho devolve a Promise da rota e adaptador aguarda resposta. `adaptador.test.mjs` inclui login real no PG sintético, em vez de certificar retorno prematuro só contra dublê. |
| A9-07 | Corrigido | `verificarIntegridade` agora retorna detalhe fixo “não foi possível verificar o banco” na falha de conectividade. Novo caso em `vazamento-erro.test.mjs` exige o relatório genérico; o coordenador reproduziu vermelho antes do corretivo. A prova não induz falha no banco de produção. |
| A11-03 | Corrigido | Regra de vencimento em mês curto considera dias configurados antes do clamp; regressão de borda no candidato. A12-209 continua sendo uma lacuna separada do oráculo de propriedades. |
| A12-105 | Permanece | Teste de diretórios prepara cada cenário com fixture própria e grava arquivos nela. Não certifica alocação desses diretórios pelo entrypoint real. Importação atual persiste bytes no banco; o teste legado não passa a provar o entrypoint por essa mudança. |
| A12-106 | Permanece | Relação de tempo da última/primeira página continua incapaz de distinguir paginação SQL de duas consultas que carreguem tudo. Outros invariantes/paginação não são mutação desse portão de desempenho. |
| A12-211 | Permanece | Propriedade de importação ainda condiciona confirmação a `novas.length`; não exige que a amostra importe ao menos uma linha. |
| A12-212 | Permanece | Testes de igualdade/recusa de segredo não comprovam escolha do comparador em tempo constante; não foi localizada regressão que acuse troca do comparador fora do Stripe. A implementação segura não torna o teste tautológico suficiente. |
| A12-213 | Corrigido | O teste antigo de listagem segue fraco, porém a lacuna de efeito agora é coberta por `operacao-portatil.test.mjs`: cria arquivos reais distintos, remove duas cópias de B e exige A/legado ainda presentes. Não depende de lista vazia. |

## Decisões e candidatos novos fora da contagem de 77

- **N-6/D-7 segue aberto**, como explicitado em AUD-008. Não mudar significado de duas ocorrências idênticas por inferência.
- **N-4:** exclusão administrativa agora integra cancelamento confirmado, conforme `cobranca.md`; não se criou assinatura paga real.
- **N-5:** formulários e rotas de parcelamento têm chave estável e validação de replay; `parcelamentos-idempotencia.test.mjs`. Isso não autoriza alterar parcelas históricas por edição genérica.
- **N-7:** botão de desativar operador presente em `admin.js`.
- **N-8:** contexto transacional por requisição continua sendo correção específica de isolamento; não constitui prova para A3-02.
- **N-1/N-2/N-3:** não reexecutados como novos cenários nesta revisão. N-2 ganhou cobertura de indisponibilidade/503 no adaptador, mas não houve pausa de banco de produção. Não encerrar N-1/N-3 sem conferir saída atual do cenário exato.

## Operação e evidência externa

A matriz de código não substitui a [evidência de operação/canais](../evidencias/lancamento-2026-12-07/operacao-canais.md). Trinta e dois resguardos foram autenticados; isso não demonstra backup periódico nem recuperação fora do perfil. O coordenador consultou o Agendador Windows após liberar o ambiente e encontrou somente tarefas Windows, sem backup da aplicação. Telegram `getMe`/`getWebhookInfo` de `13:45:36Z` confirmaram bot de teste, webhook público, fila zero e ausência de erro, sem enviar mensagens; [telegram-remoto.json](../evidencias/lancamento-2026-12-07/telegram-remoto.json). WhatsApp/Instagram continuam exigindo as provas próprias; o resultado Telegram não as supre.

Documentos de execução consultados: `cobranca.md`, `telegram-ia.md`, `reconciliacao-revisao.md`, `operacao-canais.md` e `resguardos-autenticados.json` na pasta `docs/evidencias/lancamento-2026-12-07/`. A validação geral final, eventuais correções posteriores a esta leitura e a decisão de liberação permanecem no registro principal, que não foi modificado por esta frente.

## Adendo — fortalecimento autorizado dos portões financeiros e de isolamento

Após a matriz inicial, foram corrigidas somente regressões existentes, sem alterar fontes de produção. As descrições anteriores foram preservadas para registrar as lacunas encontradas; **este adendo substitui o estado desses seis IDs para Corrigido**:

- **A12-206:** confiança 70 agora é exercitada com configuração direta ligada, valor, conta e categoria presentes, via webhook HTTP real. Exige pendência e zero transações; conserva o recíproco de confiança suficiente que lança.
- **A12-207:** o caso TOKEN cria seus dois donos e valida tokens nos Hosts corretos. Como a família da sessão também pode causar 401, há controle com família/claims válidas de Bruno, variando somente o tenant assinado: 200 no controle e 401 com `ten` divergente. O caso passou selecionado sem executar o teste anterior de subdomínio.
- **A12-208:** trigger no registro sintético captura o identificador sorteado da chamada que falha na última etapa. Além da compensação do registro, o teste exige ausência desse schema e preservação da conta anterior, sem inventário global sujeito à concorrência das outras suítes.
- **A12-209:** oráculos das duas propriedades de fatura foram substituídos por enumeração de dias com tabelas explícitas de meses comuns/bissextos. Nenhum helper de datas de produção calcula o esperado.
- **A12-210:** cenário retroativo exige quatro salários e datas/centavos exatos entre dezembro de 2025 e março de 2026; zero deixa de satisfazer o teste.
- **A12-211:** cada extrato precisa gerar itens aceitos e aumento real da contagem na primeira importação antes de provar replay sem efeito. A primeira confirmação não é mais pulada quando o gerador/algoritmo produz zero itens.

Os sete cenários focais passaram em **7/7, zero falhas/skips**, com o PostgreSQL sintético local. A execução posterior dos cinco arquivos completos passou em **69/69, zero falhas/skips, 87,0 segundos**. Detalhes de expectativa, independência e comando estão em [auditoria-regressoes-206-211.md](../evidencias/lancamento-2026-12-07/auditoria-regressoes-206-211.md) e no TAP correspondente. Não foram executadas mutações nas fontes de produção. N-6/D-7 e as decisões de privacidade permanecem abertas; fortalecer a propriedade não altera sua política.

## Fechamento da integração das frentes

Este adendo também substitui A3-02 e A7-05 por **Corrigido**: ciclo transacional
com coordenação entre resolver/exclusão, grants mínimos da migration 007,
reentrada encerrada após o lock, e ledger cifrado de criação de operador da
migration 008. Foram cinco regressões de ciclo, cinco de idempotência administrativa
e rodada integrada de 67 testes aprovadas. No navegador real, perda de resposta
após commit 201 seguida de reenvio recuperou a mesma criação; a senha recuperada
autenticou o operador e sua desativação revogou a sessão já aberta.

**N-3 também foi corrigido**, fora das 77 causas: decimal com uma casa preserva
centavos com e sem símbolo/unidade. Tokens inválidos não são cortados em valores
menores; `1,500`, `1,2345`, `23.4567`, `0.500` e `1.234,5678` não fornecem valor,
coerentemente com a recusa de ambiguidade em `money.mjs`. Os dois casos novos
falharam antes e os 24 testes do parser passaram após o corretivo. A11-03 compara
as datas saturadas do fechamento/vencimento; quando o vencimento não é posterior,
usa o mês seguinte.

O texto legado do assistente foi atualizado para vínculo pelo Perfil e OCR no
servidor. Não se afirma que apenas IA transmite dados ou que os anexos moram em
pasta local. **A8-10 permanece aberto** quanto às condições completas de
consentimento/tratamento do provedor; ter chave e modelo configurados não comprova
autorização ou política adequada. Nenhuma IA externa foi ativada.

A matriz inicial e os adendos resultam em 65 causas corrigidas, oito remanescentes
e quatro decisões pendentes. Remanescentes: A8-04 (rotina), A8-10 (condições da IA),
A12-103/104/105/106/205/212 (lacunas dos portões citados).
Não usar essa contagem como percentual de prontidão. As decisões de dinheiro e
privacidade e os portões externos impedem declarar pronto, mesmo com suíte verde.

Achado adicional no CLI de recriação do registro foi reproduzido e corrigido,
com duas regressões reais; [evidência](../evidencias/lancamento-2026-12-07/protecao-recriacao-registro.md).
Supabase Free sem backups gerenciados foi confirmado no painel e o chamado Meta
agora está Closed, sem prova de entrega ou resposta liberando a região. Esses
estados atuais substituem as observações históricas de acesso indisponível.

## Adendo — direitos autenticados de A8-09

O titular autorizou separar direitos de acesso financeiro e oferecer atendimento
interno para conta suspensa. O bloqueio técnico de A8-09 foi tratado pelo
[ADR-0072](../decisoes.md) e pelo novo fluxo de Meus dados: inadimplente, licença
vencida e cancelado autenticados podem exportar/excluir sem reabrir o financeiro;
suspensão de segurança exige protocolo cifrado e autorização do operador para a
sessão solicitante. A exportação legada de cancelado suspenso, que retornava 200,
passou a recusar o atalho. Exclusão mantém confirmação e cancelamento Stripe antes
de remover dados. A decisão do operador não reativa a conta nem sessões.

A [evidência](../evidencias/lancamento-2026-12-07/direitos-assinante.md) contém
reprodução vermelha e **39/39 regressões integradas verdes**, além da repetição
dos portões de fonte/documentação. Esse resultado substitui a afirmação inicial
de que os direitos autenticados estavam indisponíveis. Não declara prazo de
retenção para estados não cancelados, identidade jurídica, suporte para acesso
perdido, responsável humano nomeado ou entrega de alertas; esses pontos não foram
inventados e permanecem decisões/provas operacionais independentes.

WhatsApp e Instagram foram explicitamente adiados pelo titular. O menu preserva
os links e passa a dizer “Indisponível neste lançamento”, sem promessa de vínculo.
Telegram e os recursos existentes foram preservados. O teste do conteúdo da
navegação reproduziu o convite antigo e passou com a apresentação corrigida.

## Adendo da retomada — importação, portões e concorrência

As descrições históricas acima de AUD-008/N-6/D-7 foram superadas pelo
[ADR-0071](../decisoes.md) e pela [prova de ocorrências](../evidencias/lancamento-2026-12-07/importacao-ocorrencias.md).
Ocorrências iguais sem identificador não são descartadas silenciosamente nem
inseridas sem revisão: o titular escolhe distinta/repetida. O hash estável de
arquivo/ocorrência protege replay, seleção parcial e confirmação concorrente.
FITID forte não admite override. Houve138 testes focados aprovados, carga50mil
e conferência real da interface; não é alegação de suporte universal a bancos.

Os seis portões A12-103/104/105/106/205/212 restantes foram reforçados e passaram
em110 testes, com recíprocos que rejeitam mutações em memória do comparador,
do transporte ao contexto, de paginação após carregar50mil e de vazamento do
diretório efetivo do tenant. Referência:
[a12-portoes-regressao.md](../evidencias/lancamento-2026-12-07/a12-portoes-regressao.md).
Isso substitui o estado Permanece desses seis IDs, sem prometer completude de
um detector textual para toda forma possível de JavaScript.

A revisão independente de A8-09 encontrou duas exportações legadas que ainda
entregavam200 após suspensão/logout concorrentes. O helper compartilhado passou
a revalidar assinatura, suspensão e sessão antes da entrega, preservando cada
política. Quatro cenários PG com barreira real reproduziram vermelho e passaram
depois; integração81/81. [Evidência](../evidencias/lancamento-2026-12-07/exports-legados.md).

A repetição pelo navegador revelou e corrigiu outros defeitos: resposta atrasada
do painel substituía a tela recém-escolhida; atualização automática fechava um
modal novo e perdia seu foco/texto; tabela de prévia no celular invadia ações;
exclusão de conta com histórico sem transações retornava500 por FK. Há provas
vermelhas/verdes em `concorrencia-painel.md`, `atualizacao-modal.md`,
`navegador-ocorrencias/` e `conta-historico.md`, na pasta de evidências.
Nenhum histórico foi apagado para tornar exclusão possível; a resposta409
orienta arquivar e as constraints foram preservadas.

Continuam independentes dessas correções: rotina operacional de A8-04; prazos,
tratamento de cópias/restaurações de excluídos e política de registros de acesso;
controlador/contato e recuperação sem sessão. A8-10 não autoriza IA externa,
que continua desligada. As contagens históricas não são percentual de prontidão
e não substituem esses portões ou a suíte completa final.

## Verificação integral da retomada

A rodada `suite-2026-12-07T16-20-46-897Z.tap` encerrou com **1.288/1.288**,
zero falhas/pulos/cancelamentos/TODOs, 445.206 ms. O EXPLAIN da busca de 50 mil
lançamentos mostrou duas avaliações do predicado cifrado; a CTE materializada
passou a compartilhá-lo entre contagem e página, sem índice em claro ou mudança
de cifra/RLS. A FTS final ficou em 1.525 ms para o teto original de 3.600 ms.
As rodadas interrompida e com três falhas permanecem versionadas, com suas
correções descritas no registro único; não foram excluídas para simular verde.

Navegador real: 83 verificações gerais, 36 de importação e 29 de direitos,
mais cinco de modal/foco e a regressão separada de navegação do operador.
Restauração sintética final em container sem rede: saldos e faturas idênticos,
papéis runtime/provisionador sem superusuário/BYPASSRLS, 13.333 ms. Isso não
comprova backup recorrente de produção, entrega de alertas nem kit real de
recuperação fora do perfil Windows. Hospedagem comercial gratuita autenticada,
ciclo Checkout hospedado, operação e dados públicos de privacidade continuam
portões de lançamento. WhatsApp/Instagram foram adiados expressamente pelo
titular; Telegram continua exigindo a prova real do candidato hospedado.
