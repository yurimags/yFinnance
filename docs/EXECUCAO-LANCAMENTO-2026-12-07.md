# Execução única de preparação e lançamento — 07/12/2026

**Estado atual em 08/12/2026.** Homologação e produção servem a revisão funcional `cc0df42` na Vercel, ambas com Node.js 22.x. A versão passou em 1.399/1.399 testes isolados e as duas URLs responderam 200 na saúde. A homologação antiga da Netlify ainda aguarda desativação. [Evidências da centralização](evidencias/lancamento-2026-12-07/centralizacao-vercel-2026-12-08.md)
Os relatos e resultados anteriores permanecem como histórico. O adendo da
retomada no fim deste registro substitui os estados antigos de WhatsApp/Instagram,
D-7 e direitos de contas sem acesso financeiro.
Autorização: pedido integral do titular, incluindo consolidação, push e corte após
validação. Restrição posterior: **custo zero**, sem cobranças reais, contratação,
domínio ou plano, mensagens a terceiros ou exclusão de dados reais.

## Versões e preservação

- Checkout do dono `C:/financas`, branch `redesenho/parte-3`, não foi limpo,
  alterado de branch ou usado para implementar correções. Arquivos modificados
  e não rastreados preexistentes foram preservados.
- Candidato em `C:/Users/yuri_/.codex/worktrees/yfinnance-lancamento/financas`,
  branch `lancamento/validacao-2026-12-07`.
- Identificação imutável da primeira rodada:
  `yf-lancamento-validado-local-2026-12-07` (tag Git; validação **local**, não release).
- Identificação da retomada validada: `yf-lancamento-validado-local-2026-12-07-r2`.
  Esta tag acrescenta os corretivos e a suíte de 1.288 testes descritos no adendo.
- Base consolidada: merge `ac97c0e` de `main` (`1bbaa01`) na integração v2
  (`5f70c97`). O merge preservou OFX parcelado, testes dos quatro bancos,
  amostras e evidências. A integração acrescenta o visual Azul meia-noite;
  o diff da integração em relação ao ancestral é de apresentação e contratos
  de navegação, sem substituição de servidor ou regras financeiras.
- A criação nativa do worktree e uma mudança tardia dos diretórios autorizados
  exigiram restaurar o caminho nativo. Nenhum outro worktree foi removido.

## Consultas externas sem mutação

Projeto Vercel `yfinnance`, `prj_UA2xDMHH9AQQTQZsdPNOlt9Ybhvt`, conta
`team_6IPOMnOcIYYkEDVqLlKCfocX`:

- Produção `https://yfinnance.vercel.app`, deploy
  `dpl_ADgHw6W1mtobLLrrzaQqhR9ifFg2`, revisão
  `5166078bbefa2409bc3f22e8684f7354ffcb0722`, READY, `gru1`.
- Preview antigo: `dpl_GKiEYxaFSVNdnJbCUjQjzJTAR9UC`.
  Log de `/api/saude`: a migration `002-cortesia-de-licenca.sql` consta no
  banco, mas não no pacote antigo. Recusa por integridade do histórico, não
  uma justificativa para apagar histórico ou desativar a proteção.
- Inventário de variáveis sem decifragem: Preview não tem as chaves de dados,
  CA e provisionador presentes em Production. Não copiar a conexão de produção.

Supabase `yfinnance`, ref `qogpfhaeqlgznkrwanjl`, organização
`pfmxgopwazrcsnkbhxjn`, ACTIVE_HEALTHY, PG17.6, São Paulo:

- Catálogo: 485 tabelas, 485 com RLS habilitada e forçada; 479 views, todas com
  `security_invoker=true`.
- `yf_runtime` e `yf_provisionador`: sem superusuário, BYPASSRLS ou CREATEROLE.
- Apenas metadados consultados. Não é uma nova prova integral de isolamento.
- `.env` antigo do dono aponta para esse banco: **não usar para a suíte**.

Stripe (somente consultas live): sandbox `acct_1U5DPz2MjwEX0arv`, live
`acct_1U5DPo2MxD6YAe57`. O detalhe da conferência e dos ensaios fica em
`evidencias/lancamento-2026-12-07/cobranca.md`. Ausência de webhook live
reconfirmada; não houve cobrança real.

## Isolamento local

Container novo `yf-lancamento-20261207`, porta publicada somente em
`127.0.0.1:55437`, banco `yf_lancamento_sintetico`, PostgreSQL 17.6.
Imagem oficial `postgres:17.6`, digest
`sha256:00bc86618629af00d2937fdc5a5d63db3ff8450acf52f0636ec813c7f4902929`.
Senha, chaves de dados e segredos aleatórios próprios, em arquivos ignorados.
Nenhuma cópia de dados de produção. TLS ativado com certificado sintético.
Docker e alvo foram reconferidos. Bootstrap e migrations foram executados apenas
nesse banco. A migration de registro 007 foi aplicada após backup cifrado e pelo
executor com checksums. O primeiro uso de `banco:preparar` recusou corretamente a
migration pendente por ausência do callback de resguardo; o executor foi então
chamado explicitamente com `antesDeAplicar`, sem remover a proteção.

## Evidências e portões

Os resultados abaixo identificam os comandos e saídas reais. Testes de
fronteira com respostas simuladas não equivalem à entrega de mensagens ao chat
ou ao ciclo hospedado Stripe. Amostras bancárias sintéticas não demonstram todos
os layouts reais. Nenhum domínio deve ser trocado com portões pendentes.

| Portão obrigatório | Estado verificado |
|---|---|
| main + v2 sem perda | Merge ac97c0e identificado; incrementos preservados; correções adicionais no candidato |
| Parcelamentos, sessão, concorrência financeira | Regressões reais passaram; rodada integral final ainda necessária após todas as alterações |
| Suíte completa do candidato | Final: 1.251/1.251, zero falhas/cancelamentos/pulos, 406,4 s; TAP preservado |
| 50 mil lançamentos | Cenário representativo executado em PG local; limites originais preservados; resultados abaixo |
| Navegador com API real, desktop/celular e temas | 83 verificações e 20 capturas passaram; complemento do painel confirmou DESATIVADO |
| Ciclo comercial sandbox hospedado | Pendente de prova integral |
| Proteções do banco de produção | Metadados reconferidos; isolamento e restauração demonstrados com papéis reais no banco local sintético |
| Backup recorrente e alertas monitorados | Não demonstrados; ver evidência operacional |
| Restauração isolada e chaves portáteis | Restauração lógica e nativa cifradas sintéticas aprovadas: saldos, faturas, RLS, papéis e nova escrita. Kit real fora do perfil Windows ainda pendente |
| WhatsApp/Instagram reais | Bloqueios históricos; não habilitados ou declarados prontos |
| Produção final e acompanhamento | Sem corte enquanto os critérios não forem cumpridos |

## Correções e contratos preservados

- Parcelamentos e conversão de lançamento exigem chave de idempotência HTTP.
  Ledger cifrado, impressão do conteúdo, escopo de usuário e transação única
  impedem repetição por concorrência ou perda de resposta. Mesma chave com outro
  conteúdo resulta em conflito. As telas preservam chave e conteúdo na repetição.
- Logout aguarda revogação da família da sessão atual, inclusive corrida com
  refresh. Access tokens revogados são recusados. Outra sessão legítima continua
  isolada. Falha não confirma saída nem apaga a sessão da interface. Refresh tem
  voo único e coordenação de abas; a recarga preserva `?conta=`.
- Pagamentos de fatura, edição/conversão de parcelas, reconciliação e reversão
  de importação têm locks e releitura na transação. Resolução de reconciliação usa
  saldo corrente e recusa concorrência que exceda a espera definida. Edição
  genérica protege pernas de pagamento e parcelas. Vencimento em mês curto não
  coincide com o fechamento por saturação dos dias.
- Recorrência mensal não lança a competência novamente ao mudar o dia. Rollover
  percorre mais de 36 meses; estorno vinculado abate o gasto. Confirmação de
  importação recusa centavos acima do teto. Correções OFX e matriz dos quatro
  bancos da main permanecem presentes.
- TLS verifica CA e impede sobreposição pelos parâmetros da URL. Produção exige
  CA. Origin corresponde ao Host, cookies homônimos são recusados e segredo vazio
  não autoriza provisionamento. Webhook exige segredo com forma/tamanho mínimos.
- O roteador e o adaptador devolvem/aguardam o trabalho completo; login com banco
  real denuncia retorno prematuro. Erros públicos de configuração e integridade
  não expõem mensagens do driver. Logs 4xx não repetem nomes digitados. Auditoria
  do operador não perpetua email do cliente nos snapshots.
- Stripe confere conta/modo/plano/cliente/assinatura e consulta estado atual sob
  lock por cliente. Webhooks fora de ordem ou empatados não reativam cancelado.
  Titular e operador confirmam cancelamento remoto antes de excluir. 404 remoto
  falha fechado porque pode significar conta/chave incorreta.
- Reserva, efeito e desfecho do Telegram são atômicos. Campos estruturados do OCR
  não são reinterpretados como comandos financeiros; valor ilegível permanece
  nulo. Texto do titular é escapado nas respostas Markdown. Nenhuma IA externa
  foi ativada e nenhuma mensagem real foi enviada nesta execução.
- CSV limita expansão por bytes, linhas, colunas e células, com parser linear.
  Exportação exclui credenciais/sessões. Backups rotacionam por tenant, CLI exige
  chaves e o expurgo tem modo seco. Kit portátil sintético e runbook estão
  disponíveis, com as lacunas operacionais explicitadas.
- Exclusão usa o mesmo commit para DROP e registro, com coordenação entre
  nascimento e remoção e ordenação de locks consistente. Migração 007 concede
  os privilégios mínimos necessários ao provisionador. O preflight recusa
  produção enquanto esses grants não existirem. A leitura de catálogo confirmou
  que ainda não estavam concedidos em produção; não foram aplicados lá.
- Criação de operador também exige chave. A migration 008 guarda a resposta e
  senha inicial cifradas; replay pelo mesmo autor recupera a primeira criação.
  O navegador perdeu deliberadamente a resposta depois do commit real, reenviou,
  recebeu a mesma senha e entrou com ela; desativação revogou a sessão aberta.
- A recriação de registro não interpreta falhas de leitura cifrada como zero.
  Conta todas as tabelas físicas e mantém locks até decidir; permissão insuficiente
  falha fechado. A reprodução anterior mostrou dois assinantes físicos contra
  cinco contagens zero. O comando corrigido recusou recriação do laboratório
  com oito linhas. Ver `evidencias/lancamento-2026-12-07/protecao-recriacao-registro.md`.

## Campanhas, desempenho e navegador

1. `suite-2026-12-07T13-25-36-393Z.tap`: 1.201 testes, 1.190 passaram, 11 falhas,
   zero pulados. Encontrou espera circular no fallback de pool da exclusão e
   fixtures incompatíveis com a consulta autoritativa Stripe. A espera foi
   reproduzida e corrigida; as fixtures passaram a refletir os contratos reais.
2. `suite-2026-12-07T13-46-23-469Z.tap`: 1.222 testes, 1.220 passaram, 2 falhas,
   zero pulados, 355,7 s. A primeira era uma asserção síncrona que soltava Promise
   e derrubava o schema antes da consulta FTS: agora aguarda `doesNotReject`.
   A segunda era o portão estático de alvo que não reconhecia a opção TLS comum:
   agora exige a mesma opção nos dois clientes, mantendo a proibição de pool
   implícito. Ambos os focados passaram. Novos corretivos posteriores exigem
   uma campanha integral própria.
3. **Final — `suite-2026-12-07T14-43-19-769Z.tap`: 1.249/1.249 passaram, zero
   falhas, cancelados, pulados e TODO, 367.479 ms.** Mesmo comando/concorrência 4,
   PostgreSQL 17.6 local com TLS/CA. As seis lacunas A12-206 a 211 receberam
   controles e oráculos independentes; rodada específica 69/69 preservada.
   Os portões finais de fonte/README/await foram reconferidos 36/36 após a revisão
   textual do modal do operador e do harness de navegador.
4. **Revisão final após N-3 e configuração do push seguro —
   `suite-2026-12-07T14-57-42-536Z.tap`: 1.251/1.251, zero falhas/cancelados/pulos/TODO,
   406.410 ms.** Esta é a campanha integral que substitui as anteriores como
   prova do candidato. Parser: 24/24 focados, com dois vermelhos antes da correção
   de centavos e recusa de tokens inválidos. Configuração/empacotamento/await:
   37/37 após o bloqueio de deploy Git da branch. Nenhum limite foi ampliado.

Comando integral reproduzível: `node infra/executar-suite-local-isolada.mjs`.
O launcher confere os dois URLs e o nome real do banco, usa a CA e executa os
mesmos argumentos de `npm test`, concorrência 4. Não usar `.env` do dono.
Os TAPs versionados normalizam apenas espaços ao fim das linhas para o portão
de whitespace do Git; resultados não foram alterados. Brutos ficam em
`.vercel/evidencias-brutas` e seus hashes estão em `normalizacao-tap.json`.

O benchmark de 50 mil linhas passou 2/2 em execução focada: carga 11.048 ms,
primeira página 780 ms, última 801 ms, totais 775 ms, FTS 1.847 ms, sem acento
1.606 ms, relatórios entre 1.164 e 2.271 ms, fluxo 2.136 ms e invariantes 3.242 ms.
São medições locais, dentro dos limites originais; não demonstram latência da
produção Vercel. CSV hostil de 10 MiB caiu de 534 ms/RSS 459 MiB para recusa em
15 ms/RSS 82 MiB nesta máquina, preservando importação válida de 50 mil linhas.

Navegador: `infra/servidor-qa-local.mjs` serve HTTPS em `localhost:3187`, com
assinantes alfa/beta e operador sintéticos. `--recriar-sinteticos` recria somente
esses dois tenants no alvo fixo local. O teste está em
`infra/validar-navegador-local.mjs`; passar os caminhos do Playwright/Chromium já
instalados pelos argumentos documentados no próprio comando abaixo.

```powershell
node --env-file=.env infra/servidor-qa-local.mjs --recriar-sinteticos
# Em outra sessão, na mesma raiz:
node infra/validar-navegador-local.mjs --playwright=C:/Users/yuri_/AppData/Local/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright/index.mjs --chromium=C:/Users/yuri_/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe
```

As capturas aguardam o título e o fim do carregamento. O ensaio usa UI e API
reais para login, recarga/refresh simultâneo, CRUD, parcelamento, fatura/pagamento,
orçamento, recorrência, relatório, exportação e isolamento. Upload PDF texto,
PDF OCR, CSV e OFX é real, com prévia, revisão obrigatória OCR, confirmação,
reenvio/dedupe e reversão. Os complementos de transporte são um 500 de logout e
perda da resposta de criação de operador **após** o POST real retornar 201.
O reenvio, login com a senha recuperada, desativação e revogação são reais.
As amostras são sintéticas. Não foi comprovado suporte universal a bancos ou
layouts, nem todo o ciclo de cadastro comercial por essas capturas.

## Recuperação nativa demonstrada

`node infra/operacao/ensaiar-restauracao-local.mjs` criou um segundo container
PostgreSQL 17.6 **sem rede e sem portas publicadas**, restaurou `pg_dump -Fc`
e papéis via `pg_dumpall --globals-only --no-role-passwords`, preservando owners
e grants. Com `yf_runtime`, RLS e contexto de cifra sintético, comparou exatamente
os seis saldos e uma fatura de alfa e o vazio de beta. Papéis restaurados
continuam sem superusuário/BYPASSRLS. Resultado: **12.532 ms**, dump de 2.511.583
bytes; SHA-256 e resultado em `restauracao-nativa.json`.

A primeira tentativa encontrou o servidor temporário de initdb em reinício;
a prontidão foi corrigida para TCP interno, que distingue a instância final.
O segundo ensaio passou e o container de restauração foi removido no finally.
Dump e papéis sintéticos ficaram em `.vercel/resguardo-nativo-*`, ignorados no
Git. Isso prova recuperação nativa do laboratório; não é restauração de dados
reais nem prova do cofre/agenda/alerta de produção.

## Ação mínima para destravar os portões externos

Não falta uma nova autorização genérica para publicar. É necessário:

1. Disponibilizar **um banco remoto gratuito isolado**, ou uma alternativa
   existente de homologação com isolamento verificável. A Supabase atual recusou
   o terceiro projeto Free. Não será feito upgrade, pausado outro produto ou
   reutilizado seu banco para contornar o limite. Configurar pelo painel/cofre,
   sem enviar segredos ao chat. As variáveis Stripe Preview já existentes devem
   ser verificadas pelo runtime no ensaio; não é necessário exportá-las ao chat.
2. Definir destino seguro externo das chaves/resguardos, identidade operadora,
   RPO/RTO e destino de alerta. Guardar e reabrir o kit real fora do perfil atual,
   com prova de duas ocorrências da rotina e alerta recebido. Os CLIs/runbook e
   os ensaios sintéticos estão entregues; não se inventou um cofre ou responsável.
3. Decidir D-7: multiplicidade automática com revisão de sobreposição ambígua,
   ou aceitação explícita das ocorrências idênticas como compras distintas.
   Ambas devem preservar reenvio idempotente; o comportamento atual suprime a
   segunda compra e permanece bloqueio. Definir também o atendimento/exportação/
   exclusão de contas suspensas ou sem acesso por licença/inadimplência e os
   prazos de cópias/logs e contato do controlador.
4. Manter WhatsApp/Instagram no lançamento exige credencial/testador e prova
   completa de entrega. A alternativa de lançar sem eles depende de decisão
   explícita do titular. O chamado Meta está Closed, sem liberação comprovada.
   Telegram também exige novo circuito real no chat de teste, além das consultas
   e testes HTTP já feitos. Nenhum canal foi silenciosamente retirado do escopo.

## Bloqueios para o corte, sem exclusão tácita de escopo

- **Homologação hospedada:** falta banco remoto isolado e configuração completa
  de Preview. A tentativa de criar `yfinnance-homologacao-20261207` na organização
  existente recebeu cotação zero e foi **recusada pelo limite de dois projetos
  gratuitos ativos**. Não se pausou ou alterou `yfinnance`/`Arena Mítica`, não
  houve upgrade ou recurso criado. A conexão de produção não foi copiada. A variável sensível de
  Stripe Preview consultada pelo conector não devolve o valor, mesmo pela rota
  de decriptação; não é suficiente autorizar o conector Stripe para o servidor
  Vercel conseguir usar uma chave. A ação do titular é disponibilizar esses
  recursos pelo painel/cofre correto, sem colar segredos no chat. Ambiente pago
  não foi criado. O preview antigo continua sem uma recuperação comprovada.
- **Comercial:** falta prova hospedada integral cadastro → Checkout → webhook →
  provisionamento → login/uso → portal → cancelamento/inadimplência/renovação e
  fim de teste. O ensaio remoto realizado foi somente trial/cancelamento sandbox
  sem cartão, valor devido/pago zero. Live não tinha webhook na consulta feita
  antes da conexão passar a somente sandbox; conferir e configurar no alvo final
  depois dos portões. Não foi feita cobrança real.
- **Operação:** sem backup periódico ou alerta entregue; 32 backups reais foram
  autenticados, não restaurados em outro perfil. Falta destino/cofre fora da
  máquina, responsável, RPO/RTO, recebimento de alertas, rotina de retenção e
  tratamento de cópias e de contas excluídas em restaurações. Há procedimentos
  executáveis em `OPERACAO-RECUPERACAO.md`, sem alegação de rotina ativa.
  O painel Supabase do projeto confirmou plano Free e ausência de backups
  agendados incluídos; não se acionou o upgrade oferecido.
- **Canais:** Telegram getMe/getWebhookInfo atual confirmou bot de teste, webhook
  público, fila zero e sem erro, mas não uma nova entrega no chat. WhatsApp ainda
  tem a última prova histórica `failed/130497`, credencial temporária vencida e
  chamado agora consultado autenticado: **Closed**, sem resposta visível liberando
  entrega; ver `meta-chamado.json`. Isso não comprova remoção do erro. Instagram carece de conta profissional
  testadora/permissões e prova real de Direct. É necessária prova completa ou
  decisão explícita do titular para lançar sem esses recursos. Não houve tal
  decisão. Open Finance em pausa e IA externa desligada foram preservados.
- **Decisões de produto/privacidade:** D-7 sobre duas compras legitimamente
  idênticas continua explicitamente aberta na triagem. A8-09 requer regra para
  exportação/exclusão de suspenso, licença vencida e inadimplente fora da graça.
  Prazos de cópias/logs, contato/controlador e atendimento precisam ser definidos;
  ver `PRIVACIDADE-E-DOCUMENTOS.md`. Não tratar propostas como limitações aceitas.

O projeto Vercel foi reconferido no painel: `yfinnance`, conta `Yuri's projects`
(`yurimags21`), plano **Hobby**, repositório conectado `yurimags/yFinnance`.
As consultas GitHub de `financas` e `yFinnance` devolveram o mesmo repositório
público, ID `1326660120`: o origin antigo é um redirecionamento. A main remota
continuava em `ec3b6c7`. Nenhum histórico remoto foi reescrito.

A branch candidata tem deploy Git automático desabilitado especificamente em
`vercel.json` para permitir resguardar o código no Git sem iniciar Preview com
alvo antigo não isolado. Esse bloqueio não afeta main ou deploy explícito futuro.
Não é uma recuperação de Preview nem uma exclusão de escopo.

Saúde remota reconferida em 07/12, 11h45 de Brasília: produção 200 (uma amostra,
2.187 ms), oferta pública 401 (299 ms), preview antigo 503 (717 ms). Vercel
continua em `dpl_ADgHw6W1mtobLLrrzaQqhR9ifFg2`, SHA 5166078 completo informado
acima. Não houve corte ou período de acompanhamento de uma nova produção.

O candidato não foi integrado à main nem promovido. Os portões pendentes acima
impedem declarar pronto e fazer o corte. A autorização de publicação existe;
o impedimento é a falta das condições e provas exigidas pelo próprio pedido.

## Encerramento dos recursos de ensaio

Depois da rodada integral final e da repetição do navegador no código final
(83 verificações/20 capturas, resultado OK), o servidor de QA foi encerrado e
o container `yf-lancamento-20261207`, com seu volume anônimo, foi removido. O
container de restauração sem rede já havia sido removido pelo próprio ensaio.
Resguardos nativos/lógicos sintéticos e a configuração de laboratório ficaram
ignorados no Git em `.vercel/`/`.env`, para permitir recuperação e inspeção.
Arquivos de evidência ficam versionados sem chaves, tokens ou dados reais.

O cliente sem email/meio de pagamento e a assinatura **canceled** de valor zero
permanecem na sandbox Stripe identificados como evidência do ensaio remoto; não
há cobrança live nem assinatura ativa criada por esta execução. Nenhum recurso
de produção ou do projeto Arena Mítica foi removido. Ver `encerramento-recursos.json`.

## Referências

Entrega de código confirmada no GitHub: commit
[`2697ab1d6b1397a66b9bf852124903352fc93235`](https://github.com/yurimags/yFinnance/commit/2697ab1d6b1397a66b9bf852124903352fc93235),
branch [`lancamento/validacao-2026-12-07`](https://github.com/yurimags/yFinnance/tree/lancamento/validacao-2026-12-07)
e tag anotada `yf-lancamento-validado-local-2026-12-07`, enviada atomicamente e
conferida por `ls-remote`. A main remota permanece `ec3b6c7`. Consulta Vercel
posterior confirmou **zero deploys** para o SHA candidato; o domínio segue no
deploy/revisão de produção anteriores e saúde 200. Metadados em
`git-e-producao-final.json`. Um eventual commit posterior só deste registro/evidência
não altera o código validado identificado pela tag.

- `DIAGNOSTICO-PRODUCAO-2026-12-06.md` no checkout original do dono.
- `ETAPA-1-PROTECAO.md`, `ETAPA-2-IA-TELEGRAM.md`,
  `ETAPA-3-IMPORTACAO-HISTORICA.md`, `ETAPA-4-WHATSAPP-INSTAGRAM.md`.
- `superpowers/execucoes/2026-12-06-redesenho-v2.md` e especificação v2.
- `auditoria/13-triagem.md`, `decisoes.md`.

## Retomada autorizada — custo zero e Meta adiada

Em 07/12/2026 o titular decidiu explicitamente: WhatsApp e Instagram ficam para
depois; concluir os demais bloqueios e publicar sem gastos e sem confirmações
rotineiras. Esta decisão supera o antigo portão de inclusão dos dois canais.
Ambos permanecem implementados, desabilitados e apresentados no Perfil como
indisponíveis neste lançamento. O 130497 e as permissões continuam pendências
de uma liberação futura. Telegram continua no escopo; Open Finance em pausa e
IA externa desligada permanecem preservados. Não se enviaram mensagens a terceiros.

Novos corretivos integrados ao worktree:

- D-7/AUD-008: ocorrências iguais preservadas com revisão explícita, hash estável
  por ocorrência/arquivo, FITID forte, reenvio e concorrência protegidos.138 testes
  focados; 50 mil linhas iguais em1.562 ms, 152 MiB. Interface real em computador/celular,
  claro/escuro: 36 verificações,4 capturas, zero interceptações.
- A8-09: exportar/excluir sem reabrir finanças de inadimplente/licença vencida;
  suspenso usa protocolo cifrado autorizado pelo operador e restrito à sessão.
  Navegador: 29 verificações/4 capturas sem interceptações. Registro 009 aplicado
  **somente ao laboratório**, após resguardo nativo de 94.701 bytes,
  SHA-256 `b7eb3b6a994de5b295e9a15da1fa5a1c9b29867ef724f58d09c32269ec987c51`.
- Exports legados: suspensão/logout durante preparação deixam de entregar dados;
  helper comum às três rotas, barreira PG determinística e integração 81/81.
- Concorrência visual: navegação do operador ignora resposta antiga; atualização
  automática preserva modal, texto e foco, enquanto navegação explícita fecha.
  Prévia mobile recupera rolagem própria e não cobre Cancelar/Importar.
- Conta com histórico: FK permanece; exclusão retorna409 orientando arquivar.
  Domínio 46/46 e dois complementos provaram histórico, rollback e corrida após
  contagem; nenhuma remoção de vínculo para contornar segurança.
- Seis portões A12 reforçados, 110 testes aprovados com controles negativos.
  A fixture de ciclo passou a usar usuário/sessão reais de Beta na chamada direta
  da rota; mantém barreira, pool de uma conexão, expectativas e tempo originais.5/5 aprovados.

A primeira rodada integral desta retomada (`suite-2026-12-07T15-53-27-674Z.tap`)
encontrou a fixture sem sessão e foi interrompida para integrar os corretivos
novos de interface. Não é apresentada como suíte completa aprovada. A repetição
integral de `suite-2026-12-07T16-04-37-580Z.tap` terminou com 1.281/1.284,
três falhas: uma busca FTS acima do teto e duas fixtures/guardas incompatíveis
com o contrato novo de direitos. Os relatos de falha foram preservados.

A busca cifrada executava o predicado FTS duas vezes em 50 mil registros,
uma para página e outra para contagem. O EXPLAIN comprovou as duas passagens.
O corretivo materializa apenas IDs e chaves de ordenação filtrados uma vez,
reutiliza-os na contagem/página e hidrata somente os registros da página.
Não cria índice de texto em claro, não altera cifra/RLS e não eleva limites.
As fixtures agora verificam o contrato explícito de direitos, sessões reais e
o helper de exportação em seu caminho novo; expectativas de isolamento e
barreiras de concorrência permanecem. Ver `fts-paginacao-cifrada.md` e
`fixtures-direitos-portoes.md` nas evidências.

Rodada final completa, fontes congeladas:
`suite-2026-12-07T16-20-46-897Z.tap`, comando `npm test`, concorrência 4:
**1.288 testes, 1.288 aprovados, zero falhas, cancelamentos, pulos ou TODOs**,
445.206 ms. No cenário de 50 mil lançamentos: carga 18.638 ms; primeira página
1.363 ms (teto 1.600), última 1.666 ms (teto 2.000), FTS 1.525 ms
(teto 3.600), busca sem acentos 1.454 ms e filtro composto 2.625 ms.
Os tempos são deste laboratório isolado e não prometem latência hospedada.

Navegador final com aplicação/API HTTPS reais e dados sintéticos:
83 verificações/20 capturas gerais, 36/4 de importações com ocorrências iguais,
29/4 de direitos do titular e cinco de preservação de modal/foco. As duas
últimas baterias de importações/direitos não interceptam respostas. A bateria
geral também contém ensaios complementares de erro de logout e resposta perdida;
isso está discriminado no relatório e não substitui os fluxos reais. Os quatro
arranjos computador/celular e claro/escuro passaram. A regressão separada de
concorrência do painel comprova que uma resposta real antiga não desfaz a
navegação atual. Os PDFs/OCR são sintéticos; a matriz de quatro bancos não é
prova de suporte universal a layouts bancários reais.

Restauração nativa repetida após as conferências: dump sintético de 2.645.944
bytes, SHA-256 `ea6a94526cf9b5b83f5736516bd50e60d211b06764db90ea4717ff29cb6568c7`,
13.333 ms, container novo sem rede/portas, saldos de sete contas e uma fatura
do Alfa e estado vazio do Beta idênticos sob o papel runtime e cifra.
Runtime/provisionador continuam sem superusuário ou BYPASSRLS. O container de
restauração foi removido pelo ensaio; dump e papéis sem senhas ficam ignorados
em `.vercel/`. Isso demonstra recuperação sintética, não a rotina real recorrente.

O ensaio do navegador também preserva as falhas anteriores: limite de 10 contas
corretamente aplicado ao laboratório restaurado acumulado; duas expectativas de
seletor/título e um método PATCH incorretos do harness; corridas de interface,
conflito de histórico e sobreposição mobile efetivamente corrigidos. A repetição
usa recursos sintéticos próprios e cabe nos limites existentes. Nenhum teto,
teste ou guarda de produção foi removido para obter resultado verde.

## Dependências externas reconferidas na retomada

O candidato recebeu monitor público em `109a3c2e1f61f44754cc3d5b37d4c778f40dc7b6`,
enviado à mesma branch depois de confirmar repositório público
`yurimags/yFinnance`, ID 1326660120, e conta Free. Orçamento Actions US$ 0 para
excedentes preservado. [Execução hospedada](https://github.com/yurimags/yFinnance/actions/runs/47855254686)
detectou saúde 200/397 ms e oferta 401/332 ms; failure corresponde ao cadastro
indisponível na produção anterior, não a teste do candidato. Agenda só será
ativa na main; recebimento no Hotmail configurado não foi observado. Não se
alterou preferência global nem se alegou alerta entregue.

Supabase não criou homologação pelo limite Free. Neon Free, sem cartão obrigatório,
foi cotado e a instalação recusou prosseguir sem aceite humano dos termos:
`integration_terms_acceptance_required`. Nenhum recurso foi criado, nenhuma
conexão de produção copiada e nenhum plano pago ativado. Console Neon sem sessão.

Além disso, Vercel Hobby restringe uso comercial e a oferta prevê assinatura paga.
Netlify Free documenta uso comercial permitido e pausa no teto gratuito, mas o
painel exige login/aceite do titular. Não se contornou essa etapa, criou conta
ou aceitou contrato. É necessário dispor do projeto real para provar adaptação,
empacotamento, limites de OCR e implantação no destino comercial sem custo.
Detalhes, fontes e links de desbloqueio:
[hospedagem-gratuita.md](evidencias/lancamento-2026-12-07/hospedagem-gratuita.md).

Essas dependências impedem a homologação hospedada e o ciclo real completo de
Checkout/webhook. A sandbox Stripe foi reconferida; portal e Run simulation estão
acessíveis, endpoint antigo tem 7 eventos e precisa dos 10 do candidato. Nenhuma
mutação Stripe ou cobrança foi feita nesta retomada. Prova preparada em
[stripe-checkout-homologacao.md](evidencias/lancamento-2026-12-07/stripe-checkout-homologacao.md).
Live não foi alterado; a verificação anterior encontrou ausência de webhook.

Backups/alertas privados recorrentes, kit real fora do perfil Windows,
responsável/canal de suporte, controlador/contato e políticas de cópias/logs
continuam sem demonstração. Não se inventou responsável, frase de recuperação
ou aceite jurídico. Os scripts e ensaios sintéticos existentes não os substituem.
O corte não ocorreu: sem migrations ou troca de domínio em produção. A main
remota não foi alterada e o deploy Git da branch candidata continua desabilitado.

## Resguardo verificável da retomada

Código e evidências da retomada enviados atomicamente:
[`cd4d888dc681bf5390703aa583fe897e47dc983e`](https://github.com/yurimags/yFinnance/commit/cd4d888dc681bf5390703aa583fe897e47dc983e),
tag anotada `yf-lancamento-validado-local-2026-12-07-r2`, objeto
`095e3603596255e81bf927b540bda9b616ada631`. `ls-remote` confirmou a tag
resolvida para o mesmo código; main remota preservada em
`ec3b6c73557a5a9be750c5043a5db0f2d72fed71`, contida no candidato.
Conferidos antes do push: repositório público `yurimags/yFinnance`, ID
1326660120, proprietário e permissões, alvo exato da branch e bloqueio de deploy
automático desta branch. Nenhum merge de main ou deploy foi disparado.

Revisão independente somente leitura do diff final: sem achado bloqueador
concreto na busca, direitos, exportações e navegação. Staging por manifesto de
144 arquivos nomeados; sem `.env`/`.vercel`, varredura sem correspondência das
chaves configuradas e sem padrões longos de chave Stripe/JWT. `git diff --cached
--check` passou após remover uma linha vazia final do harness. Dez TAPs tiveram
somente espaços finais normalizados, com hashes bruto/versionado no mapa
`normalizacao-tap-r2.json` e cópias brutas ignoradas preservadas.

Após o push, consulta ao projeto Vercel confirmado retornou zero deploys para
`cd4d888`; alias de produção continua READY no mesmo deploy/SHA5166078.
Nova medição em 07/12, 13h38 de Brasília: saúde200/1.641ms,
oferta401/1.559ms. O monitor reprova corretamente a oferta antiga; esse resultado
não é apresentado como candidato publicado. Metadados em
`git-e-producao-r2.json`. O servidor QA e somente o container sintético próprio
com volume anônimo foram encerrados após o resguardo; evidências e backups locais
foram preservados. O diagnóstico original do dono recebeu apenas adendo,
mantendo seus 11.584 bytes originais intactos (SHA-256
`2eed00f1be4fdf96ae2fac95f48b2dbdbd47fddb4062172c86b10148bb0c1eed`).

A ação mínima imediata do titular é autenticar a conta Netlify Free no navegador
e concluir pessoalmente eventual aceite, sem contratar plano, adicionar cartão
ou colar segredo no chat. Esse acesso destrava a verificação da hospedagem
comercial e do banco isolado; ainda será necessário comprovar os demais portões
externos listados acima. Não se solicita nova aprovação de código, push ou
publicação: essa autorização já existe. O pedido integral de lançamento permanece
pendente das condições efetivas, e não é substituído por um prompt de próxima fase.

## Retomada r3 — acesso Netlify e homologação isolada

O titular autenticou a Netlify e reafirmou custo zero e execução contínua.
Conta pessoal/time `yurimags`, plano **Free Legacy**, sem cartão cadastrado:
100 GB de banda e 300 minutos de build com teto gratuito. O projeto antigo
`yuyuskins` permanece intacto. O banco integrado Netlify exige plano por créditos;
a troca de Legacy é irreversível e não foi feita. Também não se tentou fixar
região `gru`: a documentação limita essa configuração a Pro/Enterprise. O
default gratuito `cmh` exige medir latência com o banco em São Paulo.

O titular autorizou expressamente o OAuth de identidade/email e a instalação
Netlify **somente em `yurimags/yFinnance`**, com leitura de código e escrita de
checks/status/issues/PRs. A tela está selecionada para um repositório; o GitHub
exigiu reautenticação (sudo) antes de concluir. Não houve acesso concedido aos
outros repositórios ou organizações. Nenhuma senha foi solicitada no chat.

Após autorização específica, aceite Neon/adendo Vercel concluído no escopo
`yurimags21`, usuário `ymsou25-5413`, team `team_6IPOMnOcIYYkEDVqLlKCfocX`.
Instalação `icfg_9iDOnaAcINFuImKa2XBAZqUk`, cotação confirmada `free_v3`,
Free, sem cartão. Criado **somente** o recurso de homologação
`store_VudXOn9Bhow5gb4G`, projeto Neon `rapid-water-94447087`, região `gru1`,
auth/realtime desligados. Sem vínculo a produção ou cópia de dados pessoais.
O CLI não resolveu o recurso pelo ID interno, mas o resolveu pelo nome;
consultas confirmaram recurso único antes de conectar. Não se repetiu criação.

Projeto Vercel novo `yfinnance-homologacao-20261207`,
`prj_4Mfix06xkS7aw97QWWzb1tSEXfXO`, sem Git/deploy inicial, Node22, usado
exclusivamente para homologação não comercial. Neon vinculado somente ao
Development desse projeto novo para obtenção segura da configuração. A conexão
runtime/provisionador foi criada à parte; credenciais administrativas da Neon
ficam fora do ambiente da função. Supabase e projeto Vercel originais preservados.
Ver `neon-homologacao-r3.md/json`: CA pública ISRG RootX1 verificada, PostgreSQL18.7,
registro009, papéis sem SUPER/BYPASS/CREATEROLE/CREATEDB/INHERIT, testes reais de
cifra/escopo e tenant009 com rollback. O laboratório local continua PG17.6;
essa diferença de versões é registrada, sem alegar equivalência pelo nome.

Adaptação Netlify implementada com guardas de ambiente explícito e pacote privado
separado da CDN. O primeiro bundle NFT quebrou caminhos baseados em import.meta;
a falha foi reproduzida e o empacotamento `none` preservou módulos e caminhos.
Modelo/worker/WASM e Canvas Linux foram executados em Docker sem rede.
Outro detalhe documentado: `NETLIFY`/`CONTEXT` pertencem ao build e não são
garantidos no runtime. O adaptador deriva os marcadores somente do
`Context.deploy.context` confiável da plataforma e recusa ausência/conflito;
nenhum header ou domínio do visitante escolhe ambiente. Provas vermelhas/verdes
em `netlify-runtime-*.tap`, além do pacote em `netlify-pacote.md/json`.

Rodada integral `suite-2026-12-07T17-44-31-349Z.tap`: **1.294/1.295**,
única falha na bijeção README/novas suítes, zero pulos. README corrigido;
contratos locais29/29 aprovados. A segunda rodada será executada após congelar
os últimos ajustes de ambiente. Não apresentar a primeira como aprovação total.

Contato público fornecido pelo titular nesta retomada: `ytechyuri@gmail.com`.
Não usar outros emails pessoais observados em painéis como contato de suporte.
Oferta, Checkout, operação, kit de recuperação e corte permanecem portões até
suas provas reais. WhatsApp/Instagram continuam adiados pela decisão anterior.

Atualização comprovada da r3: o titular confirmou **Yuri Magalhães de Souza**
como controlador público. Reautenticação GitHub foi concluída pelo titular;
Netlify passou a listar somente o repositório autorizado. O formulário do site
`yfinnance-homologacao-20261207` está preparado na branch candidata, sem tocar
o site antigo ou alterar plano. A criação aguarda resguardo desta revisão.

Suíte completa congelada `suite-2026-12-07T18-07-07-475Z.tap`:
**1.301/1.301**, zero falhas/cancelamentos/pulos/TODOs, 405.051 ms,
concorrência4, PG17.6 sintético local. Revisão independente r3 somente leitura:
nenhum achado bloqueador concreto. Tag da validação:
`yf-lancamento-validado-local-2026-12-07-r3` (não é release de produção).

Pacote Netlify final: 50.347.368 bytes, 109.297.294 bytes extraídos, 765 arquivos,
SHA-256 `4c38ee68f8cdb1896836b52c3ed15d06f596d2bb34f4d94d84a14723adf3a511`.
166 hashes de fontes coincidem com o workspace; CDN contém somente44 arquivos
frontend. Handler original importado intacto; contextos derivados da plataforma,
sem semear NETLIFY/CONTEXT no ensaio; OCR PNG868ms e PDF digitalizado1.441ms,
ambos com texto sintético esperado, Docker sem rede. Isso ainda não substitui
execução no provedor. Não se fixou região paga nem alterou limite para passar.

Homologação isolada provisória saudável em
`https://yfinnance-homologacao-20261207.vercel.app`, projeto novo já identificado,
contexto técnico production **com YF_AMBIENTE=homologacao**, Stripe test e
proteções completas. Não é a produção comercial nem corte da aplicação antiga.
Snapshot de166 arquivos SHA-256
`2f48c88777a4f8297d4805569eb5ccbcef190a809be9a4491336261ba4074ddb`.
Primeiro deploy `dpl_8oqXZyjCtHEHGBkbbnjmQ3cbFu8a`; redeploy posterior só para
aplicar o segredo do webhook correto. Saúde200/710ms e oferta200/629ms em
consultas públicas reais, plano test BRL1.990/mês e14dias. Nenhuma proteção de
autenticação do provedor foi desativada: usou-se o domínio principal do projeto
de ensaio separado. O banco de produção não participou.

Criado endpoint sandbox novo `we_1Uk6Nl2MjwEX0arvh1pIfSoY` (conta test confirmada
antes da escrita), dez eventos, API2025-02-24.acacia, destino somente à homologação.
Segredo aplicado como Secret no projeto novo, sem impressão em logs/chat.
A chave restrita sandbox já existente foi conferida no Dashboard e configurada
privadamente; não se criou chave com permissões mais amplas. O conector/CLI não
permitiu ler os Secrets antigos, e seus placeholders não foram usados como chave.

Checkout real iniciado pela interface pública, em navegador sem interceptação:
`cs_test_a0ttRtyjlPXXSQhq88yuZasXlEvGVMU35mxu7ltdzNl1JPIBIxhP2qnpwz`,
status complete, payment_status paid (trial de valor zero), customer
`cus_Vldggkw0C8xbWA`, subscription `sub_1Uk6PK2MjwEX0arvursFWCBj`, trialing,
livemodefalse. Nome/email inteiramente sintéticos; sem cartão e sem cobrança real.
O retorno no mesmo navegador apresentou Finalize sua conta; envio real de
nome/senha provisionou o tenant `t0657cc01b31fae988943e82e15518ebd` e abriu o
primeiro acesso. Os demais cenários de cobrança e entrega do webhook continuam
exigindo suas provas próprias; esta linha não declara o ciclo inteiro concluído.

### Homologação pública e ciclo real — atualização r3

Netlify Free Legacy publicou a revisão `0ca3c4e` no site de homologação separado
`e8c6834e-5a66-4738-958b-e9a2ce9551c6`, deploy `6b16fad84272a2440c7ad12b`.
O primeiro build recusou três valores públicos importados como Secret; somente
a classificação dessas três variáveis foi corrigida, sem desativar scanner.
URL: `https://yfinnance-homologacao-20261207.netlify.app`.
Saúde200/8.528ms na primeira invocação; oferta200/354ms. Isso não comprova
desempenho sob carga: o ensaio posterior de50mil encontrou falhas reais nos
tetos HTTP, em investigação/correção, sem alteração dos limites para aprovar.

Vercel homolog redeploy confirmado `dpl_9Rx5as3LRDryYPwkRmanotM6s1Ka`, READY,
segredo de webhook aplicado. Checkout real gerou evento
`evt_1Uk6PL2MjwEX0arvml8QVrEo`, aplicado uma vez ao tenant Alfa. Portal real
abriu com mesmo cliente/plano/trial, sem cartão. Relógio sandbox anexado ao
mesmo cliente avançou ao fim do trial; cancelamento real
`evt_1Uk6pG2MjwEX0arvKZxyfIVE` aplicado uma vez e estado local `cancelada`.
Recarga pelo navegador mostrou “sua assinatura foi cancelada”, mantendo só
assinatura, direitos de dados e saída. Sem cobrança real. Provas:
`homologacao-publica-r3.md` e `cobranca-hospedada-r3-clock.md/json`.

Navegador Alfa também demonstrou primeira conta1.500,00 menos gasto25,90,
saldo1.474,10 após recarga. Segundo Checkout pela Netlify retornou ao formulário
final e o servidor provisionou o tenant Beta; a conclusão visual ficou
interrompida por interface de outra extensão no Chrome. Não confundir a
interrupção da ferramenta com falha do servidor ou concluir esse cenário sem
a conferência restante.

WhatsApp/Instagram permanecem adiados por decisão explícita do titular.
Corrigidos cinco módulos frontend para que convites WhatsApp só apareçam com
`/api/assistente.whatsapp.disponivel===true`; ausência/falha/false recusam.
Etapa3 do primeiro acesso passou a “Sua conta está pronta”, preservando o
progresso legado e as rotas/implementações dos canais. RED3 falhas reproduzidas;
57/57 focados/integrados, zero pulos. Sem alteração de app.js ou backend.

Suíte completa local com essa correção de interface:
`suite-ui-2026-12-07T18-38-32-008Z.tap`, **1.304/1.304**, zero
falhas/cancelamentos/pulos/TODOs,389.279ms, PG17.6 sintético local.
Essa rodada antecede as próximas correções de desempenho; não vale como
aprovação antecipada de código que ainda está em desenvolvimento.

Nome público confirmado: **Yuri Magalhães de Souza**; contato
**ytechyuri@gmail.com**. Rascunho da política descreve os tratamentos reais e
pendências operacionais; ainda não foi promovido a política pública pronta.
Produção anterior e main permanecem preservadas até cumprir os portões.

### Revisão4 — fonte congelada e verificação integral Node22

Congeladas as fontes após integração das três frentes e revisão independente.
As consultas de contas, página+totais e três relatórios compartilham a leitura
cifrada em SQL; saldos continuam calculados, sem cache persistente ou mudança
de cifra/RLS. `/auth/estado` não repete a mesma contagem. Permanecem os tetos
dos testes; `/contas` não tinha SLO HTTP próprio e não recebeu um inventado.
Medições HTTP anteriores são distintas das operações de domínio/SQL e o pós-
deploy continua obrigatório. Fixtures remotas: duas contas próprias,50mil cada.

Riscos de cobrança agora têm fila cifrada administrativa, reserva transacional,
associação por IDs Stripe confirmados, nota e conferência explícita do operador.
Nenhuma ação financeira ou mudança de acesso automática. 403/404 de leitura
conservam ocorrência sem vínculo para Workbench; erro transitório preserva retry.
Exclusão e replay não recriam titular. Migration010 aditiva e ambas as raízes de
entrada/camadas mantidas; o módulo ficou em `src/dominio`, sem ampliar allowlist.

Rodadas completas Node22, preservadas:

- `suite-2026-12-07T19-04-41-175Z.tap`:1.331/1.335; duas violações de camada do
  módulo novo e duas recusas de startup por registro local ainda na9. Módulo
  movido ao domínio; lab migrado com resguardo, sem remover guardas. Startup5/5.
- `suite-2026-12-07T19-14-17-163Z.tap`:1.335/1.337; a coordenação iniciou a
  rodada enquanto dois testes novos de backup ainda aguardavam seu módulo de
  apoio. Não eram falhas da aplicação nem motivo para suprimir esses testes.
- **`suite-2026-12-07T19-32-52-875Z.tap`:1.338/1.338**, zero falhas,
  cancelamentos, pulos ou TODOs,392.960ms; comando/parede393.043ms. Node22.23.5
  portátil e PG17.6 sintético fixo127.0.0.1:55437. Esta é a rodada congelada.

`engines`/lock limitam a série22, mantendo piso22. O executável padrão local
era24.19.0; a consulta real de `/estado` constatou Vercel26.13.1 e
Netlify22.23.5 antes desse corte. O piso aberto anterior permitia upgrade major
automático, como avisava o build. Não atribuir às rodadas anteriores prova22.

Pacote Netlify reconstruído Linux/Node22:768 arquivos,50.354.412bytes,
109.313.792bytes extraídos; SHA256
`fffe748e82bd28b0ef49bb12b0f7b3867c6747c7ced6f03574a4b70ab08bb16a`.
169 hashes de fontes;9tenant/10registro/4bootstrap. OCR PNG855ms e PDF
digitalizado1.313ms, rede desativada. Novo stage Vercel separado,169 fontes,
SHA256 `360cbc8de775df866c96f2ff1a56fcaf966507bdc6baca4fb778acbd5b853c8f`.
Deploy `dpl_8jtVdgMUeHu9sB86nhgKqSVtEaDy` READY com `--skip-domain`;
nenhum alias trocado. Consulta autenticada ao novo artefato recusou503 pela
migration010 ainda pendente na homologação; guarda permaneceu ativa. O registro
Neon9 recebeu resguardo lógico cifrado/autenticado11.001bytes, SHA256
`8b3ba1553b659780424b4209b3dfbc0aad96774fb60119e99901328872c0af61`,
sem DDL remoto nessa preparação. Aplicação010/corte da homologação serão
registrados depois, sem confundir esse503 previsto com deploy saudável.

O navegador foi reconectado à mesma instância física Chrome após reinício do
kernel/numeração dos IDs. Nova aba no mesmo perfil recuperou o cookie Beta e
abriu primeiro acesso; não foi preciso pedir senha ou nova autorização ao
titular. A navegação vazia continua em conferência; métricas mostram latência
material no host anterior e não se promete fluidez sem a repetição pós-correção.

Operação sintética comprovou duas execuções realmente agendadas, falha e
ausência pelo monitor separado, expurgo só de fixture e restauração Linux
sem rede/DPAPI:7saldos e1fatura idênticos, outro tenant vazio. Alertas chegaram
somente ao sink local sintético, não ao email. Os modelos privados continuam
inativos; nunca foram apresentados como rotina de produção.

Resguardo REAL one-shot autorizado, apenas leitura/local cifrado: operador
postgres, Supabase qogpfhaeqlgznkrwanjl, TLS/CA estritos,26schemas/485tabelas
físicas/395cifradas. TOC485 exato, papéis semPASSWORD e membros estáveis;
`pgcrypto` e `unaccent` explicitamente incluídas depois de demonstrar sua
omissão no dump filtrado. Ambos GCM autenticados antes de finalizar.
Frota78.852.061bytes SHA256
`ff2dcbf0cad645b8609461a5a825fd524f59e5c12b7d8db68b88a7950d8e125d`;
papéis11.740bytes SHA256
`829789df592aa6cad579aa446ef75435bee1b821917fd07793a3e86997b0a4d4`.
Somente LocalAppData, ACL usuário+SYSTEM. Não houve restore real para testes,
nuvem, migration/expurgo/tarefa de produção. O tamanho real excede o modelo
inativo de40MiB; não aumentar quota nem ativá-lo fingindo que cabe. Ainda é
necessário destino privado/cadência com custo zero comprovado, alerta recebido
e kit real recuperável fora do perfil Windows.

A conferência contratual gerou `privacidade-dpa-r3.md` e HTML proposto ignorado,
sem novo aceite ou mensagem a fornecedores. DPAs padrão têm incorporação,
mas isso não comprova automaticamente cada mecanismo de transferência Brasil→
EUA, o contrato Legacy ou autorização de conteúdo sensível. Nenhuma conclusão
de ilegalidade ou exigência de serviço/advogado pago foi inventada. Essas
questões, políticas e rotinas pendentes não foram marcadas como prontas.

Até aqui produção5166078 e main ec3b6c7 permanecem intocadas. WhatsApp/Instagram
adiados; Telegram, ciclo pago sandbox/renovação/inadimplência, configuração live,
operação e conferência final do candidato continuam exigindo prova própria.

## R5 — recuperação da sessão, publicação efetiva e medição

Em 07/12/2026, o build Netlify `6b170c4d8fee686f98bd3b57` da revisão
`1ae68f08a13a5b58586e2e68c503e95c8814b11c` falhou no scanner: as URLs públicas
`YF_HOSTS` e `YF_URL_CADASTRO` estavam classificadas como Secret. Foram
recriadas com os mesmos destinos públicos, sem exclusão de caminhos/chaves
do scanner, sem desligá-lo e sem alterar os segredos verdadeiros. O retry
`6b170efe530f86d8289afd9a` publicou a revisão correta em18s. `admin.js` remoto
HTTP200, SHA256 `6d163477eb886e8e6fd49111c0e19987f9688ee49e6a264476db05a400793329`,
conferiu byte a byte com o candidato local. Health200 sozinho não foi usado
como prova de revisão. A produção financeira não foi modificada.

O endpoint sandbox Netlify `we_1Uk80x2MjwEX0arvPPI1i9LQ` foi criado em
`acct_1U5DPz2MjwEX0arv`, livemode=false, Acacia,13eventos. Seu segredo novo
foi guardado somente em arquivo ignorado com ACL e nos campos Secret desse
site. Retry `6b1712f897bfe1f65e5205ae` publicou a mesma revisão em19s com o
segredo correto. Nenhum segredo foi colocado nas evidências públicas.

Beta chegou pelo navegador real ao Início vazio R$0,00 e ao portal Stripe.
Cartão oficial de teste final4242 salvo no portal; clock
`clock_1Uk84Y2MjwEX0arv4t3bozkS` anexado somente ao cliente sintético existente.
Fim do trial e renovação mensal geraram, respectivamente, faturas
`in_1Uk8HB2MjwEX0arv0uQUnJlF` e `in_1Uk8JA2MjwEX0arvRAR5Qk3k`, ambas
paid1990BRLTEST. Isso não é cobrança real. Ledger compartilhado, entrega por
destino, inadimplência, recuperação, cancelamento e exclusão continuam sendo
conferidos separadamente; não atribuir o primeiro processamento à Netlify
apenas porque um evento consta aplicado no banco compartilhado.

Medição r4: Vercel26/26 e Netlify26/26 respostas corretas, com duas fixtures
isoladas de50mil lançamentos. Netlify3,93–17,79s; retomada própria com
refresh correto e recarregarBase13,09s. O episódio visual Beta de carregamento
longo não teve tempo completo aferido nem causa comprovada. Nenhum teto foi
aumentado e nenhum desses números foi transformado em SLO novo. Diagnóstico
Server-Timing acrescentado somente com `YF_DIAGNOSTICO_HTTP=1` E homologação
explícita/plataforma válida; produção não recebe os campos. Mede contexto,
rota, reuso da promessa e identificador aleatório da instância, sem dados de
cliente, SQL ou host do banco. A flag foi configurada apenas nos dois projetos
isolados; passa a produzir medidas quando a fonte R5 for implantada.

Regressões controladas demonstraram esperas sem prazo no lock de refresh e
no fetch/corpo, perda indevida de acesso em erro transitório e envio de POST
após refresh401. Correção: fila do lock15s, HTTP/corpo45s, erro recuperável
visível, sessão preservada em falhas transitórias,401 impede mutação. Não há
repetição automática de escrita; timeout avisa que a operação pode ter sido
concluída. Abas suspensas podem atrasar timers, e aborto HTTP não desfaz
transação no servidor. Isso não comprova a causa da lentidão remota.

Após congelamento conjunto da fonte, suíte COMPLETA Node22.23.5 em PostgreSQL
17.6 local exclusivo de dados sintéticos: **1.351/1.351**, zero fail, cancel,
skip ou todo,389346,7151ms, exit0. Evidência integral
`suite-2026-12-07T20-10-18-006Z.tap`. A prova anterior1338 foi preservada.

Restauração OPERACIONAL da cópia real está em execução num destino local
novo, sem rede/portas/conexão com aplicação ou QA. Sua baseline é leitura
posterior ao dump, não o snapshot original. Nenhuma conclusão de recuperação
real aprovada foi antecipada. Cofre independente, rotina recorrente real,
alerta recebido, política/contratos e demais portões continuam pendentes até
prova e decisões aplicáveis. Main e produção antigas permanecem preservadas.

## R6 — consultas repetidas removidas com contrato preservado

R5 foi identificada pelo commit `c4043bea66c77be32e3ddd133e02c54d008927dd`,
tag `yf-lancamento-validado-local-2026-12-07-r5`. Netlify publicou
`6b1714a673c5ef64644c93ac` em18s; app.js e renovacao-sessao.js servidos
conferiram byte a byte. Vercel isolada publicou
`dpl_687P1H3EQoF8Yhn2yQdKN6uuFXKn`,169arquivos/hash de manifesto
`12e46cecbf7e2ba6d4c31104c3faf6f7cc6d5156b507dfa07e80607c20c995a8`,
promovida somente ao alias da homologação. Após propagação do alias, fonte
e Server-Timing conferiram; a primeira leitura imediatamente após promover
ainda vinha do alias anterior. Nada alterou o projeto financeiro de produção.

Server-Timing separou a montagem inicial (Netlify ctx6766ms) das rotas quentes
com banco (auth/estado rota1849ms, mesmo UUID e ctx0). Pares financeiros também
demonstraram custo dentro da rota, sem espera pela promessa de contexto.
As52respostas financeiras R5 foram corretas. Os relatórios preservam a
diferença entre SQL direto, HTTP completo e carregamento visual; não imputar
todo pico a cold start ou rede sem essa distinção.

Dois trabalhos repetidos foram reproduzidos e corrigidos: GETcategorias fazia
duas consultas idênticas para lista/árvore; comparativo fazia duas varreduras
decifradas e duas leituras da hierarquia. Agora a árvore reutiliza a lista
da resposta; comparativo usa uma base MATERIALIZED e dois agregados
independentes, inclusive em períodos sobrepostos/idênticos, regime caixa e
filtro de conta. Só grupos agregados chegam ao Node, sem cache entre requests.
Com50mil registros, SQL sequencial categorias2832→1379ms e comparativo
3837→2630ms, corpos SHA256 idênticos. Não são percentis nem prova pós-deploy.

Após revisão e congelamento da fonte, suíte COMPLETA Node22.23.5 no banco
local exclusivamente sintético: **1.353/1.353**, fail/cancel/skip/todo0,
387200,8358ms, exit0. Evidência `suite-2026-12-07T20-36-44-841Z.tap`.
Resta publicar a fonte R6 e medir especificamente as rotas afetadas.

A recuperação OPERACIONAL real concluiu às20:32:41UTC, exit0:485tabelas,
395views cifradas autenticadas,25saldos/12faturas,0divergênciasHMAC.
Destino sem rede/app/QA removido;2GCM+32históricos preservados. A baseline
era posterior ao dump; quatro schemas já eram parciais na origem; DBACL
precisou de metadados da origem. Não declarar esse ensaio como prova de
cofre independente nem backup autossuficiente para perda total da origem.
Ver `recuperacao-real-offline-r4.md` e suas oito recusas preservadas.

Stripe sandbox Beta passou a inadimplente com cartão oficial0341, graça
real de3dias sem extensão pelo evento repetido. Workbench do endpoint Netlify
comprovou entrega200 do `evt_1Uk8O32MjwEX0arvCQB0ACdW` às20:19:54UTC e
reenvio manual200 às20:24:06UTC; ledger permaneceu aplicado1 e prazo inalterado.
Pelo portal, selecionar4242 recuperou a mesma fatura; readonly confirmou
active/paga1990BRLTEST, graçaNULL. Um estorno de teste foi criado sobre a
primeira fatura (`re_3Uk8HE2MjwEX0arv08MAF1Mh`); a fila administrativa e a
exclusão final ainda exigem conferência. Nenhuma cobrança real foi feita.

CUA comprovou Beta1000,00→974,10 com um gasto25,90 e recarga entre telas;
tema escuro, focoTab/Return e ausência de overflow desktop. A emulação393px
não teve efeito no Chrome e foi resetada; a oferta pública393×852 foi
efetivamente conferida no navegador integrado, sem overflow. Login móvel
autenticado e demais fluxos continuam em andamento. Não extrapolar essa
oferta para uma matriz móvel completa já aprovada.

## R7 — concorrência de inicialização e recuperação autossuficiente

A revisão R6 foi publicada somente na homologação: Netlify
`6b171ad1ac51723152a764b3`, Vercel `dpl_J5M8tiaXVWjokfDPZuGP8rheL1bs`.
O Início real de uma fixture pequena reproduziu HTTP504 com fila na trava
exclusiva de inicialização; uma exportação também retornou502 em30s.
IDs, tempos, corpo e limites da correlação estão em `inicio-hospedado-r6.md`.
Não se atribuiu genericamente o erro à infraestrutura nem se ampliaram limites.

O resolvedor agora verifica schemas existentes sob ciclo compartilhado e
transação REPEATABLE READ READ ONLY, preservando checksum, migrations,
integridade, cifra e isolamento. Provisionamento/exclusão continuam exclusivos,
com releitura do registro e sem promoção implícita de lock. O handle financeiro
volta a aceitar escrita normal após a validação. `_saude.ultima_abertura` só é
gravado no preparo mutável. Regressões multiprocesso e negativas:113/113.
Ver `ciclo-compartilhado-r7.md`. A correção hospedada ainda exige novo deploy
e repetição do mesmo leitor/exportação; reload bem-sucedido não fecha o defeito.

A recuperação ganhou pacote v2 com manifesto cifrado, owner/ACL, bootstrap
PG17 e HMACs do mesmo snapshot do dump. O verificador offline não precisa da
origem nem descobre DPAPI automaticamente. Ensaio exclusivamente sintético
removeu a origem antes da recuperação e conferiu7saldos/1fatura,47tabelas/RLS,
39views; adversariais recusaram misturas, adulteração, Docker remoto e binds.
Não equivale a cofre independente ou rotina real ativa. Um novo resguardo real
e seu ensaio offline foram liberados após a suíte; resultados serão registrados
separadamente, sem modificar as fontes já validadas.

Após revisão e congelamento, suíte COMPLETA Node22.23.5 no banco local
exclusivamente sintético: **1.372/1.372**, fail/cancel/skip/todo0,
429438,908ms, exit0, `suite-2026-12-07T21-12-48-581Z.tap`.

Portal Stripe sandbox Beta confirmou cancelamento programado para21/03/2027;
nenhuma cobrança real. Workbench comprovou entrega200 do estorno sintético;
operador revisou o evento na aplicação e saiu, preservando a sessão do titular.
Conferência live somente leitura encontrou conta/produto/preço ativos, sem
alteração live. Evidências em `conferencia-browser-r7.md` e
`stripe-live-somente-leitura-r7.md`. Exclusão final e cancelamento efetivo ainda
serão ensaiados. Fonte e estado das integrações não são promovidos a prontos
com esses itens pendentes.

## R7 hospedada — resultado consolidado e impedimentos restantes

Revisão funcional68df4fa0095c489898c09e752daea08d21df21c2, tag
yf-lancamento-validado-local-2026-12-07-r7, enviada à branch candidata.
Netlify6b17234a155639665f1c7dd3Published24s; Vercel
dpl_ApnL42oxDvipZWWhWkgbgPxxBwLFREADY/promovido SOMENTE no projeto
prj_4Mfix06xkS7aw97QWWzb1tSEXfXO. URLs/evidências em deploy-homologacao-r7.json.
Main remota ec3b6c7 e produção5166078 não receberam o candidato.

O leitor real e exportação repetidos nos dois provedores passaram46/46HTTP,
quatro aberturas do Início, duas exportações, sem502/504. Netlify concedeu
ShareLocks simultâneos sem waiters; export preservou ciclo exclusivo.
Latência Netlify ainda material(Início14,8/7,4s, export17,6s, uma base/estado22,3s).
As exportações foram atendidas por contextos reutilizados; não se forçou uma
exportação fria. Nenhum SLO/prazo/limite foi ampliado. Ver inicio-hospedado-r7.md.

Ciclo sandbox cobre cadastro/Checkout/provisionamento/login/uso/portal, trial
sem cartão cancelado, conversão paga/renovação, inadimplência/graça/replay,
recuperação da mesma fatura, estorno revisado sem suspensão automática,
cancelamento programado e DELETE de uma assinatura ainda ativa. Beta ficou
canceled/sem registro/schema. Reentrega genuína do invoice.paid antigo200 não
a recriou nem reaplicou o ledger. B também foi excluída pela API, com tokens
recusados contra A e saldo de A preservado. Não houve dinheiro real.

Recuperação REAL v2 concluiu21:27:39UTC:485tabelas/52.015linhas,395views/
51.838linhas autenticadas,25saldos/12faturas/HMACs do SNAPSHOT ORIGINAL,
papéis/owner/ACL/TOC/RLS aprovados SEM consultar origem. Três GCM+índice novos
e34backups anteriores preservados; destino offline removido. Não fecha
custódia fora do DPAPI, rotina recorrente real ou alerta recebido. Ver
recuperacao-real-r5.md.

Impedimentos para afirmar pronto/publicar produção:
1. Destino/custódia de recuperação independente deste perfil/máquina, retenção
   das novas cópias reais e canal operacional de alerta recebido. Os destinos
   gratuitos e limites concretos estão em destino-resguardo-gratuito-r4.md;
   não se escolheu uma exclusão irreversível de backups reais ou concessão de
   acesso novo por inferência. Rotinas sintéticas não foram anunciadas como ativas.
2. Telegram: token/webhook atuais pertencem ao bot ligado à produção antiga;
   homologação não tem bot isolado. Falta sessão/chat de teste legítimos para
   provar entrega de texto/anexos/revisão/confirmação/revogação. Não se
   redirecionou o bot em uso nem enviaram mensagens a terceiros. Alternativa
   de lançar sem Telegram exige decisão explícita; ainda não foi dada.
3. Privacidade/atendimento/retenção: nome/email públicos confirmados. A proposta
   está preparada, mas mecanismo aplicável de transferência Brasil→EUA no
   Netlify/contratoLegacy e escopo OCR, política de tickets/risco/cópias e
   recuperação externa não foram comprovados/decididos. Não foi presumida
   obrigação de contratar serviço pago. Ver privacidade-dpa-r3.md.
4. Após esses portões: configurar destino final, chaves/webhook live corretos
   e executar corte/monitoramento/retorno. Existem nomes Stripe sensíveis na
   produção Vercel; API de leitura omitiu os valores mesmo com decrypt, logo
   não comprova chave live válida nem sua ausência. Conta/produto/preço live
   foram conferidos sem cobrar. Não se habilitou live na homologação.

WhatsApp/Instagram adiados por decisão expressa; OpenFinance pausado; IA
externa desligada/OCR local no servidor funcional. Fixtures A/bench/Alfa e
resguardos preservados para continuidade; somente Beta/B próprias foram
excluídas nos ensaios. Não foram excluídos dados reais.

Nenhuma compra, plano, domínio, cobrança real ou mensagem a terceiro foi feita.
Não há URL/deploy final de produção nesta entrega: o corte permanece bloqueado
pelos itens acima, sem declaração de aplicativo pronto.


## R8 — recuperação do refino e slider solicitado pelo titular

O refino de ontem estava sem commit na worktree yfinnance-refino-v2, com
animações disponíveis apenas na rota de galeria /galeria/motion. O fetch das
refs não encontrou um incremento equivalente já enviado. Antes de integrar,
135 arquivos foram resguardados com SHA/bytes; uma segunda revisão conferiu
os 135 originais e as 135 cópias, sem divergências. Nenhum arquivo original
foi editado. Inventário: refino-ux-r8-preservacao.json.

Integrados o visual marfim/Azul meia-noite, tipografia Bricolage local, cartões,
indicadores, cifras animadas e período. Motion15.0.1 MIT foi conferido byte a
byte com o tarball oficial npm e SRI. Sem CDN, eval, rede adicional ou nova
permissão. Three.js e uma biblioteca CountUp separada não estavam nesse refino;
o efeito de contagem encontrado usa Motion. Não se anunciou sua recuperação
sem uma fonte correspondente. Auth/capabilities/cache/retry e regras financeiras
atuais do Resumo foram preservados na reconciliação manual.

Por pedido expresso, subagentes implementaram e revisaram o slider. Áreas
principais usam eixo vertical; subabas de Extrato/Planejar usam horizontal,
com direção de ida/volta, saída/entrada e cancelamento. O motor não intercepta
rolagem. Cópia é inert/aria-hidden, sem IDs/controles ativos, fora do conteúdo;
limpeza preserva transformações e não disputa translate dos cartões. Há fallback,
proteção contra callbacks antigos e cancelamento ao ocultar valores, focar campo,
sair, reduzir movimento ou ocultar página. Regressões incorporadas no arquivo de
casca existente, sem remover testes. Fonte/testes congelados durante cada suíte.

Baseline refino: 1.375/1.375; foco após integração: 82/82. Suíte COMPLETA final
Node22.23.5/PostgreSQL17.6 local isolado: **1.384/1.384**, zero falhas, pulos,
cancelamentos ou TODO;442188,7269ms;exit0. TAP final:
suite-2026-12-07T22-24-57-161Z.tap. Foram reconferidos297arquivos src/tests/api
sem alteração durante a rodada. API/banco reais no navegador, claro/escuro,
375/393/1280/1920px, eixos observados, teclado, cliques rápidos, privacidade,
limpeza e ausência de overflow de página; console sem erro/aviso. Ver
slider-r8-cua.md, slider-revisao-r8.md e refino-ux-r8-baseline.json.

A fixture LOCAL exclusiva do slider foi excluída após a conferência e a suíte;
servidor e galeria locais próprios encerrados. Neon A/bench/Alfa e resguardos
anteriores permanecem preservados. Não foram removidos dados reais.

Pesquisa de domínios concluída em fontes oficiais, sem compra/DNS. Registro.br:
R$184/5anos ouR$364/10anos para .com.br; .com CloudflareUS$11,17/ano e
PorkbunUS$11,81/ano. GoDaddy/Namecheap/Hostinger comparados incluindo condições
e renovações. Um domínio admite dev/homolog/produção por subdomínios. Ver
pesquisa-dominios-2026-12-07.md. Disponibilidade do nome não foi presumida.

Esta revisão não resolve os impedimentos externos de produção registrados em
R7. WhatsApp/Instagram continuam explicitamente adiados; OpenFinance pausado;
IA externa desligada. Publicação/checagem hospedada R8 será identificada abaixo.


## R8 hospedada — conclusão desta atualização de frontend

Revisão funcional 5b566842500dd7ba5c09ac42c3afdcab7d17d627; Netlify6b17344d993e5560fcb4fcdbPublished21s;
Vercel dpl_5Pu4sXdnBXN3dUw7Y4u58ujeQKSyREADY e alias promovido somente no
projeto de homologação. Manifesto182arquivos, SHA3e5ee823d32adbc5471f39a9be0da2845f8fb66cab538786ec9825505508d085.
Ver deploy-homologacao-r8.json e assets-hospedados-r8-{netlify,vercel}.json.

HTTP200 de saúde nos dois provedores. Arquivos do slider/adapter/CSS conferem
exatamente com a fonte testada nos dois; Motion/fonte conferidos também na
Netlify. Index da Netlify difere apenas pelo comentário HTML não executável do
provedor, cujo texto/ID foram conferidos antes de comparar. Nenhum script extra
ou relaxamento de CSP foi aceito para passar a conferência.

Browser real da Netlify renovou a sessão sintética após reload e exibiu Início,
Planejar, Orçamentos, Perfil e Aparência. Escuro393px/claro1280px, fonte
Bricolage confirmada por estilo computado, dados concluídos, sem ghost final,
sem overflow da página ou erros/avisos coletados. Viewport restaurado e aba da
homologação preservada. Não se confundiu h1 visível com dados já carregados.

A licença OFL da fonte foi preservada literalmente, inclusive um espaço ao fim
da linha21; verificação de whitespace dos demais arquivos aprovada e da licença
com exceção apenas de blank-at-eol. Nenhuma fonte executável foi alterada depois
da suíte. Scanner de46arquivos antes do commit encontrou zero segredos.

Reconferidos alias/projeto da produção original e main: continuam5166078/
dpl_ADgHw6W1mtobLLrrzaQqhR9ifFg2 e ec3b6c7, respectivamente. Este é um deploy
de homologação, não um corte de produção. Impedimentos externos R7 permanecem.

## R9 — estabilização funcional e verificação hospedada

### Correções e revisão

- O Chromium reproduziu na R8, nos dois provedores, GET de estado com HTTP 404 e tela rotulada como 503. A R9 propaga o status original e exibe **Conta indisponível**, com orientação neutra que vale para conta excluída e para endereço inexistente. Sessão expirada, assinatura sem acesso, permissão, falha de rede, timeout e indisponibilidade têm tratamento distinto.
- A URL comercial de titular pendente agora indica a retomada pelo Checkout no navegador em que ele começou. O endpoint comercial continua exigindo o Checkout válido. O cadastro legado foi exercitado pela regressão.
- O aviso de carregamento aparece durante a navegação, conserva o painel anterior durante a espera e desaparece ao concluir a navegação vigente. Em caso de falha, o botão repete a rota e preserva o foco pertinente, inclusive quando há um modal externo. A última seleção continua prevalecendo sobre respostas atrasadas.
- As regressões operacionais comprovam expurgo em modo seco, alcance por tenant, preservação de lançamentos, reversão bem-sucedida após expurgo e recusa de restauração lógica de schema excluído. A revisão independente dos corretivos executou 30 casos focados de navegação e sessão.

### Verificação

**Revisão funcional `275ed4ae2178fd7c7745fe115ede9a1d4497f91e`**, na branch `lancamento/validacao-2026-12-07`. Para a última suíte, 381 arquivos foram conferidos por SHA-256 antes e depois. Node 22.23.5, PostgreSQL 17.6 TLS em loopback, concorrência 4, **1.392 aprovados**, zero falhas, pulos, cancelamentos ou TODOs, em 443,54 s. O TAP original foi preservado localmente, com comando/contagens/hash no [registro da suíte](evidencias/lancamento-2026-12-07/suite-local-r9.json).

O Chromium local aprovou 21 verificações de sessão, primeiro acesso, operador e exclusão pela interface. O DELETE real confirmou HTTP 200, a API retornou 404 na reabertura e o navegador apresentou a mensagem correta, sem 5xx no ensaio final. A exclusão removeu a fixture local. Um piloto de desmontagem direta da fixture durante carregamentos pendentes produziu três 500 em leituras iniciadas antes da remoção do schema. O ensaio final usou a rota de exclusão do produto depois do carregamento. A correção do 404 e o ensaio final não cobrem toda corrida possível com remoção simultânea de schema. [Sessão e exclusão](evidencias/lancamento-2026-12-07/navegador-auth-local-r9.json)

A campanha financeira dirigida aprovou 256 testes locais e 27 testes puros de PDF e CSV. Na revisão final, 59 verificações de importação, valores, reenvio e reversão passaram no Chromium com API e banco reais. Foram quatro ciclos sintéticos em desktop e celular, claro e escuro. A ferramenta do ensaio teve a proteção para a terceira URL de banco conferida separadamente após a suíte, sem alteração da fonte funcional entregue. [Matriz funcional](evidencias/lancamento-2026-12-07/matriz-funcional-r9.md) · [Importações e reprodução](evidencias/lancamento-2026-12-07/importacao-retomada.md) · [Prova de importação da revisão final](evidencias/lancamento-2026-12-07/navegador-importacao-r9.json)

### Publicação e desempenho

| Homologação | Deploy conferido | Saúde e oferta |
| --- | --- | --- |
| [Netlify](https://yfinnance-homologacao-20261207.netlify.app/) | `6b1746a2273f9f370cf2bbdf`, Published e associado a `275ed4a` no painel | 200 / 200 |
| [Vercel](https://yfinnance-homologacao-20261207.vercel.app/) | `dpl_2ZrRvPwZG5aB3LXL7KUJGSDgqyRH`, READY no alias de homologação | 200 / 200 |

Os oito assets de cada provedor conferiram com o commit, incluindo app, casca, slider, Motion e fonte. A Netlify acrescentou apenas o comentário HTML de hospedagem identificado pelo UUID do próprio site. A CSP original estava presente nos dois aliases públicos. O host temporário do Vercel respeitou a lista de hosts da API. A saúde foi confirmada no alias de homologação após apontar para a revisão verificada. [Manifesto dos deploys e dos assets](evidencias/lancamento-2026-12-07/deploy-homologacao-r9.json)

No Chromium hospedado, os dois provedores retornaram 404 para a conta removida, renovaram a sessão em nova aba e responderam 200 ao logout. Houve 138 respostas observadas na campanha após o deploy, sem 5xx ou exceções JavaScript. Os dois 401 por provedor vieram de renovação sem sessão, na abertura anônima e no retorno após a saída. Teclado, foco, claro a 1280 px e escuro com movimento reduzido a 375 px foram conferidos. As telas encerraram sem overflow horizontal ou cópias do slider. [Captura de navegador e HTTP](evidencias/lancamento-2026-12-07/navegador-hospedado-r9.json)

| Medida no Chromium | Netlify R8 → R9 | Vercel R8 → R9 |
| --- | --- | --- |
| Login até o primeiro Início com dados | 35,48 → 46,68 s | 1,56 → 3,17 s |
| Dois retornos ao Início, clique até painel com dados | 18,88 / 11,68 → 17,62 / 10,95 s | 0,78 / 0,48 → 0,63 / 0,34 s |
| Feedback observado no DOM após clique | Ausente → 2 a 9 ms | Ausente → 2 a 9 ms |

Uma jornada de navegador por revisão e provedor, com a mesma fixture sintética e o fan-out normal do aplicativo. As duas voltas usam configurações diferentes de tela e movimento. A primeira jornada observa contextos novos quando o servidor informa `yf_reuso=0`, sem forçar o desligamento da função. Amostras insuficientes para estimar percentis ou atribuir mudança de velocidade à revisão. A animação do retorno ao Início somou cerca de 280 ms nas amostras de desktop. Na Netlify R9, a leitura de estado que levou 21,17 s incluiu 6,76 s de contexto e 13,02 s de rota. O campo de rota agrega conexão/requisições ao banco, validações, consultas e cifragem, sem medição individual desses custos nesta rodada. No R7, a repetição com ShareLocks concorrentes observou zero waiters. A espera maior continua fora do feedback visual. [Medições R7](evidencias/lancamento-2026-12-07/inicio-hospedado-r7.md)

Com 50 mil lançamentos, as leituras locais passaram no foco e na suíte. Primeira página entre 0,86 e 1,41 s, última entre 0,89 e 1,53 s, totais entre 0,78 e 1,16 s, relatórios entre 1,78 e 2,53 s, fluxo entre 3,93 e 4,84 s. Os limites originais foram usados nas duas execuções. Cada número por operação e condição é uma amostra. [Medições de volume](evidencias/lancamento-2026-12-07/desempenho-local-r9.json)

### Estado operacional

A prova de entrada e ciclo Stripe da sandbox foi reaproveitada. A rodada local dedicada a Telegram e operação aprovou 116 testes e mais duas regressões de expurgo e recuperação. A entrega Telegram exige bot e chat separados com autorização de teste. Backup recorrente, expurgo real, retenção das cópias, custódia recuperável fora do perfil Windows, conciliação de exclusões após o snapshot e recebimento de alerta ainda exigem destino, acesso e decisões do titular. Permanecem pendentes o instrumento aplicável às transferências, o escopo documental do OCR e o procedimento humano de suporte e recuperação sem sessão. [Matriz e ações mínimas](evidencias/lancamento-2026-12-07/matriz-funcional-r9.md)

O checkout original em `C:\financas` conservou a branch e o conjunto inicial de alterações. A pesquisa local de hospedagem conservou seu SHA-256. Main permaneceu em `ec3b6c7`, a produção antiga em `5166078` e seu deploy em `dpl_ADgHw6W1mtobLLrrzaQqhR9ifFg2`. Sem contratação, compra de domínio, cobrança real, mensagem externa ou corte de produção nesta execução.

## Retomada da R9 — exclusão concorrente, latência e operação

Em 07/12/2026, a R9 publicada continuou em `275ed4a`. A correção local `a93817a9ad5cc590cd0dac37df056e42310fee32` foi registrada na branch candidata, com revisão independente. O código de homologação permanece na revisão anterior e a retomada não executou deploy.

### Exclusão com leituras concorrentes

O DELETE normal retornou 200. Na R9, três leituras que já tinham o handle retornaram 500 na contagem de usuários quando o schema foi removido. Uma quarta leitura, retomada depois da autenticação, também retornou 500 no handler. A correção responde com o mesmo 404 de uma visita posterior após confirmar a ausência do registro. Relação ausente com conta ainda registrada continuou retornando 500 genérico. O registro/schema excluído permaneceu ausente e o segundo titular conservou seu acesso.

As duas regressões de corrida falharam na extração imutável da R9 e passaram na candidata. O controle 500 passou nos dois casos. A suíte integral congelada conferiu 381 arquivos e aprovou **1.395 de 1.395 testes**, sem falhas, pulos, cancelamentos ou TODOs, em 424,59 s. Node 22.23.5 e PostgreSQL 17.6 por TLS em loopback. [Prova da exclusão](evidencias/lancamento-2026-12-07/exclusao-concorrente-retomada-r9.md) · [Manifesto da suíte](evidencias/lancamento-2026-12-07/suite-local-retomada-r9.json)

### Netlify

A coleta hospedada executou os 23 pedidos normais previstos em cada provedor, com as próprias sessões encerradas e sem 5xx. Dados do Início em 15,07 s na Netlify e 1,33 s na Vercel. Exportação em 17,74 s e 0,53 s. Na Netlify, a primeira saúde mostrou 6,76 s de montagem do contexto. Com contexto reutilizado, a rota de estado ainda levou 9,91–10,04 s e a exportação passou 17,56 s na rota. O painel confirmou a função Netlify em Ohio, enquanto a Vercel e o Neon sintético estavam em São Paulo. O RTT entre a função e o banco precisa de medição própria.

No laboratório, agrupar somente o handler de `/api/estado` em uma transação de leitura reduziu de 75 para 27 comandos PostgreSQL. Com atraso experimental de 25 ms por comando, o tempo passou de 2,35–2,38 s para 0,87–0,89 s, mantendo as respostas iguais na fixture. O protótipo fica separado da correção local da exclusão. A próxima investigação pode validar esse caminho sob falha, concorrência e RLS, e medir espera de pool, abertura da conexão e tempo SQL por fase em homologação. [Amostras hospedadas e logs](evidencias/lancamento-2026-12-07/latencia-netlify-retomada-r9.md) · [Perfil PostgreSQL](evidencias/lancamento-2026-12-07/perfil-postgres-retomada-r9.md)

### Telegram e backup

Telegram aprovou **24/24** com aplicação e PostgreSQL reais e Bot API simulada. A Netlify e a Vercel de homologação exibiram zero nomes `TELEGRAM` no inventário. O bot historicamente conhecido está ligado à produção antiga. O aceite de entrega exige bot separado e chat de teste autorizado. [Prova Telegram](evidencias/lancamento-2026-12-07/telegram-retomada-r9.md)

O modelo de backup aceitou um pacote sintético de 41.012.270 B e recusou 78.853.358 B, acima do teto de 40 MiB. A sentinela distinguiu excesso de tamanho, ausência e falha. A consulta do destino privado dedicado retornou 404; se o titular indicar destino já aprovado e janela de retenção, a prova seguinte é transferir e recuperar um pacote sintético de aproximadamente 79 MB, com acesso privado, SHA-256 e limite de custo conferidos. A ativação real continua condicionada a custódia e recebimento de alertas. [Prova de capacidade e operações](evidencias/lancamento-2026-12-07/backup-retomada-r9.md)

O checkout `C:\financas` e a pesquisa local de hospedagem foram preservados. Sem contratação, mudança em produção ou envio de mensagem externa.


## Retomada da R9 em 08/12/2026 — transação de estado e portões operacionais

### Estado do painel

O ensaio local aprovou 6/6 testes dirigidos e 61/61 regressões com o protótipo. `READ COMMITTED` misturou dados de antes e depois de um commit concorrente. `REPEATABLE READ` manteve coerência, RLS e recuperação após falha intermediária. Uma falha absorvida pela última verificação de integridade preservou o diagnóstico HTTP, mas fez PostgreSQL responder `ROLLBACK` ao `COMMIT`.

**Protótipo reprovado para publicação.** Em duas execuções, uma leitura já dentro da transação provocou deadlock com a exclusão do titular e o DELETE respondeu 500. O controle em `a93817a` respondeu DELETE 200 e GET 404 após a remoção. O perfil local repetiu a redução de 75 para 27 comandos por GET. A revisão funcional local segue `a93817a` e a homologação permanece na revisão publicada `275ed4a`. [Provas, TAPs e reprodução](evidencias/lancamento-2026-12-07/validacao-retomada-r9-2026-12-08.md#get-apiestado)

### Telegram

A rodada local com Bot API simulada aprovou 24/24. O circuito de entrega real aguarda bot independente, chat privado de teste e autorização de envio. [Prova da rodada](evidencias/lancamento-2026-12-07/validacao-retomada-r9-2026-12-08.md#telegram)

### Backup

O ensaio sintético repetiu a recusa de 78.853.358 bytes pelo teto individual de 40 MiB. A próxima prova de cópia e recuperação depende de destino privado, capacidade com custo zero e janela autorizada. [Prova da rodada](evidencias/lancamento-2026-12-07/validacao-retomada-r9-2026-12-08.md#backup)

O checkout original e a pesquisa de hospedagem preexistente foram preservados. A rodada teve zero deploys, pushes, mensagens reais, uploads, mudanças de credenciais e gastos.


## Retomada da R9 em 08/12/2026 — correção do deadlock em /api/estado

A revisão local `1ee083d` coordena o snapshot repetível de leitura com a trava exclusiva do DELETE. Quando a leitura chegou primeiro, o GET e a exclusão retornaram 200 e a próxima visita retornou 404. Quando o DELETE chegou primeiro, a leitura aguardou com o runtime livre e retornou o mesmo 404 de uma nova visita. RLS, rollback após falha intermediária e diagnóstico de integridade com commit efetivo foram conferidos.

No laboratório com duas conexões de runtime aquecidas, o p95 para obter o cliente no handler foi **0,20 ms** com um GET, **32,45 ms** com três e **116,51 ms** com oito GETs simultâneos. A espera da trava e a fila da coordenação foram medidas separadamente. **Suíte final 1.398/1.398 aprovada**, zero falhas, cancelamentos, pulos e TODOs, em 417,72 s. Os 380 arquivos conferidos por SHA-256 ficaram iguais durante a campanha. [Código, corridas, medições e reprodução](evidencias/lancamento-2026-12-07/correcao-estado-concorrente-2026-12-08.md)

A homologação segue em `275ed4a`. A rodada teve zero deploys, pushes e gastos. O checkout `C:\financas`, produção, credenciais e a pesquisa preexistente foram preservados.


## Retomada da R9 em 08/12/2026 — revisão de prontidão e controles de homologação

`1ee083d` ficou apto a ensaio controlado de homologação. A revisão reconferiu a suíte integral histórica de 1.398/1.398 e o inventário de 380 arquivos. A nova rodada local aprovou 75/75 testes dirigidos e a prova adicional confirmou que o snapshot mantém a trava contra a exclusão em outro processo. Os 72 GETs do perfil local retornaram 200.

Foram preparados controles para GET de estado, as duas ordens do DELETE, RLS, falhas de integridade e espera no pool. O aceite hospedado exige correlação com a revisão e o banco sintético e medição privada de empréstimo e espera de trava. A telemetria HTTP atual mede apenas as parcelas agregadas de contexto e rota. A referência publicada segue `275ed4a`. A rodada teve zero deploys, chamadas de homologação, pushes e gastos. [Roteiro, parecer e provas](evidencias/lancamento-2026-12-07/prontidao-homologacao-estado-2026-12-08.md)


## Retomada da R9 em 08/12/2026 — Telegram, isolamento e IA

A homologação da Vercel e da Netlify segue sem nomes de configuração do Telegram e da IA externa. O bot conhecido pertence à produção, que mantém a revisão `5166078`. O teste real da R9 aguarda bot independente e chats privados autorizados.

O circuito local provou que dois clientes com chats separados usam o mesmo bot do ambiente, com vínculo, dados e lançamento próprios. A tentativa de usar o convite de outro cliente no mesmo chat conservou o vínculo original. A revisão local `cc0df42` corrigiu a confirmação enganosa desse caso. As duas despesas foram gravadas uma vez cada no próprio schema, com RLS ativa e zero linhas visíveis do outro titular.

OCR local acertou 12/12 campos em quatro imagens sintéticas. O provedor externo foi simulado, com consentimento individual e retorno ao OCR sob 429. A suíte integral isolada aprovou **1.399/1.399** em 424,71 s, sem falhas, cancelamentos, pulos ou TODOs. A rodagem teve zero deploys, pushes, envios reais e gastos. [Evidências de conexão, isolamento, lançamentos e IA](evidencias/lancamento-2026-12-07/telegram-clientes-ia-2026-12-08.md)

## Centralização na Vercel em 08/12/2026

A homologação e a produção foram promovidas com a mesma revisão `cc0df42`, Node.js 22.x e região `gru1`. Os ambientes têm bancos, configurações de acesso e credenciais independentes. A produção recebeu as migrations necessárias após o resguardo local cifrado. Os dois domínios responderam 200 em `/`, `/app.js` e `/api/saude`, com hashes idênticos do HTML e do JavaScript.

O cadastro público de produção permanece fechado e a oferta do checkout de teste respondeu 200 na homologação. A publicação preservou a configuração do Telegram de produção, com teste real pendente e bot independente de homologação ainda por configurar. O provedor de IA externa segue pendente de configuração. A Netlify antiga continua acessível e a desativação reversível precisa de uma sessão autenticada. A publicação teve zero cobranças, contratações e pushes. [Deploys, backup, controles e verificação](evidencias/lancamento-2026-12-07/centralizacao-vercel-2026-12-08.md)
