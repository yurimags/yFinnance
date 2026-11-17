# A.8: lgpd

**Data:** 30/09/2026 · **Skill:** `lgpd` · **Alvo:** `src/core/exclusao.mjs`, `src/core/backup.mjs`, `src/core/log.mjs`, `src/dominio/auditoria.mjs`, `src/ferramentas/{varrer-retencao,excluir-assinante,restaurar-tenant,backup-agora}.mjs`, `src/manutencao.mjs` (`restaurarTenant`, `varrerRetencao`), as rotas `POST /api/exportar`, `GET /api/retencao/exportar`, `DELETE /api/assinante` e as rotas de admin que gravam trilha em `src/http/api.mjs`, `src/http/rotas.mjs` (conjuntos `SEM_ASSINATURA`/`RETENCAO`), `src/cobranca.mjs`, `src/integracoes/{stripe,ia}.mjs`, `src/dominio/importacao.mjs` (expurgo), o que o app diz ao titular (`src/web/telas.js`, README "Seus dados"), e os ADRs 0041 §5, 0045 §1 e §3, 0046, 0047 §1, 0048 §3, 0063 §2 e §5.
**Método:** o fluxo "Gap assessment" e "Data Subject Request Handling" da skill (mapear o ciclo coleta → armazenamento → compartilhamento → exclusão; conferir a capacidade de atender os direitos do art. 18; retenção e necessidade do art. 6; transferência internacional dos arts. 33 a 36; segurança do art. 46; registro e transparência dos arts. 9 e 37). Adaptado ao que é verificável em código: cada achado é um cenário concreto de titular ("pede X → Y continua em Z") com `arquivo:linha`, não parecer jurídico. O que depende de documento fora do repositório (política de privacidade, contrato com Anthropic/Supabase/Stripe, encarregado, RoPA, RIPD) está em "Não verificado". Provas executadas: funções puras em `node -e` (`interpretarEvento`, `montarExportacao` com handle falso em memória, `rotacionar` num diretório do scratchpad), sem banco, sem rede, sem `DATABASE_URL`.

## Resumo
| severidade | quantos |
|---|---|
| Crítica | 0 |
| Alta | 2 |
| Média | 9 |
| Baixa | 1 |

A exclusão do schema está certa: `drop schema ... cascade` leva dados, anexos e `audit_log` do titular, e a linha do registro sai depois. O que falha é tudo o que fica **fora** do schema: a assinatura no Stripe continua cobrando e, na renovação, recria o titular no registro (A8-01); a trilha do operador guarda o e-mail do cliente para sempre (A8-05); os dumps em `backups/` nunca são purgados (A8-06). Do lado do acesso e da portabilidade, o titular não consegue levar os dados: o botão da interface descarta a resposta (A8-03) e a resposta da API infla cada byte de anexo em 16 vezes e passa do teto da função com uma única foto (A8-02), enquanto o expurgo de 30 dias que manteria esses anexos pequenos não tem chamador (A8-04). A exposição hoje é parcial: `DELETE /api/assinante` e o entitlement só agem no modo multi-assinante; A8-02 a A8-04, A8-08, A8-10 a A8-12 valem também no modo de um assinante em produção.

## Mapa do ciclo de vida do dado pessoal (insumo dos achados)
| dado | onde vive | sai na exclusão? | sai na retenção? | exportado? |
|---|---|---|---|---|
| financeiro, `usuarios`, `sessoes`, `audit_log`, anexos (`arquivos_importados`), mensagens do assistente | schema `tenant_<slug>` | sim (`drop schema cascade`) | sim, se alguém rodar `retencao:varrer` | sim, inclusive credenciais (A8-08) |
| e-mail, estado, ids do Stripe | `registro.assinantes` | sim | sim | não |
| e-mail do cliente dentro de `antes`/`depois` | `registro.admin_auditoria` | **não** (A8-05) | **não** | não |
| tenant, tipo e id do evento (sem e-mail, sem payload) | `registro.stripe_eventos` | não (pseudônimo) | não | não |
| cliente, assinatura, cartão, e-mail | Stripe | **não, e a cobrança continua** (A8-01) | não | não |
| dump lógico completo do schema | `backups/` na máquina do operador | **não** (A8-06) | **não** | n/a |
| imagem de comprovante e legenda | Anthropic (EUA) | fora do alcance do app | fora | n/a (A8-10) |
| `tenant`, nomes digitados em mensagens de erro | log da Vercel | não | não | n/a (A8-12) |

## Achados

### A8-01: a exclusão a pedido do titular não cancela a assinatura no Stripe; ele continua sendo cobrado, e a renovação recria o titular no registro com o mesmo e-mail
- **Skill de origem:** lgpd
- **Onde:** `src/http/api.mjs:782` (a rota só chama `excluirAssinante`), `src/core/exclusao.mjs:133-134` (só schema e linha do registro), `src/cobranca.mjs:161` (a fatura paga cria assinante), `src/integracoes/stripe.mjs:321-322`
- **Severidade:** Alta
- **Cenário de falha:** o titular V (`ativa`, `cus_V`/`sub_V`) pede exclusão por `DELETE /api/assinante`. A rota exige `temAcesso` (ela só atende quem tem assinatura de pé, ADR-0047 §3), então por construção a assinatura no Stripe está viva no momento da exclusão. Schema e linha do registro caem; nada chama o Stripe. (1) No mês seguinte o Stripe renova e cobra o cartão de V por um serviço que não existe mais. V não tem como cancelar pelo app: `POST /api/cobranca/portal` depende da linha do registro, que foi apagada, e o subdomínio passa a responder 400. (2) O evento `invoice.payment_succeeded` chega com `customer_email` de V; `acharAssinante` não acha ninguém e `cobranca.mjs:161` cria um assinante **novo** com o e-mail de V, `cus_V` e `sub_V`, e um tenant sorteado que V desconhece. O titular que pediu para ser esquecido volta ao registro a cada ciclo de cobrança, pagando.
- **Prova:** a renovação passada pela função pura:
  ```
  node -e "import('./src/integracoes/stripe.mjs').then(({interpretarEvento})=>console.log(JSON.stringify(interpretarEvento({id:'evt_RENOVA1',type:'invoice.payment_succeeded',created:1790000000,data:{object:{customer:'cus_TITULAR',subscription:'sub_TITULAR',customer_email:'titular@exemplo.com'}}}))))"
  {"id":"evt_RENOVA1","tipo":"invoice.payment_succeeded","eventoEm":"2026-09-21T14:13:20.000Z","aplicar":true,"estado":"ativa","customerId":"cus_TITULAR","subscriptionId":"sub_TITULAR","email":"titular@exemplo.com"}
  ```
  ```js
  // src/cobranca.mjs:161
  if (!assinante && intencao.estado === 'ativa' && intencao.email) {
    assinante = await assinantes.criar(b, { email: intencao.email, estado: 'pendente' });
  ```
  Nenhuma chamada de cancelamento de assinatura existe em `src/integracoes/stripe.mjs` (`grep "subscriptions/"` vazio), e nenhum texto da rota, do ADR-0047 §3 ou do README manda o titular cancelar no Stripe antes.
- **Correção proposta:** antes de `excluirAssinante`, se a linha tem `stripe_subscription_id`, recusar com 409 e a instrução de cancelar pelo portal primeiro (mínimo, sem chamada nova de rede), ou cancelar a assinatura via `DELETE /v1/subscriptions/{id}` (mesma saída de rede já aberta ao Stripe, mas é decisão do dono, porque o ADR-0045 deixou o app sem poder de escrita na cobrança além do portal). Independente disso, a restrição de criação ao `checkout.session.completed` proposta no A6-03 fecha a ressurreição.
- **Conflita com ADR?** não. O ADR-0047 §3 decide quem pode chamar a rota, não o destino da assinatura; nenhum ADR aceita cobrança após exclusão.
- **Status:** aberto

### A8-02: a exportação serializa cada byte de anexo como um número em JSON indentado (16x), e uma única foto de ~300 KB faz a resposta passar do teto da função
- **Skill de origem:** lgpd
- **Onde:** `src/core/backup.mjs:263` (`select *`, `Buffer` preservado), `src/http/rotas.mjs:982` (`JSON.stringify(dados, null, 2)`), rotas `src/http/api.mjs:193` e `:208-212`
- **Severidade:** Alta
- **Cenário de falha:** o titular cancelado, dentro dos 90 dias, chama `GET /api/retencao/exportar`, a única porta que o ADR-0045 §1 lhe deixa. O schema tem em `arquivos_importados` qualquer extrato PDF/OFX ou foto de comprovante já enviado; como o expurgo de 30 dias não roda (A8-04), tem **todos** os já enviados. `bytea` volta do `pg` como `Buffer`, `montarExportacao` o mantém, e o `JSON.stringify(..., null, 2)` do roteador o escreve como `{"type":"Buffer","data":[137,\n 80,\n ...]}`, um número por linha. Uma foto de 300 KB vira 4,9 MiB de resposta, acima dos ~4,5 MB que a função Vercel entrega; a exportação falha, o titular não leva nada, e no dia 90 `retencao:varrer` apaga o schema. Mesmo quando cabe, o formato não é "estruturado e interoperável" (art. 18, V; art. 40): o anexo sai como array de inteiros sem nome de formato, e `bigint` sai ora número, ora string.
- **Prova:** `montarExportacao` executada com um handle falso em memória (sem banco) e o mesmo `JSON.stringify` de `rotas.mjs:982`:
  ```
  arquivo vencido (expira_em 01/01/2026) exportado: true
  foto: 307200 bytes -> corpo da resposta: 5091747 bytes ( 4.9 MiB )
  ```
  O teto de ~4,5 MB está registrado para o corpo do pedido em `docs/decisoes.md:1635` ("Corpo acima de ~4,5 MB não passa pelo proxy"); o mesmo teto para a resposta vem da documentação pública da Vercel e não foi medido aqui.
- **Correção proposta:** em `montarExportacao`, converter `Buffer` em string base64 com o nome da coluna marcado (ou omitir `arquivos_importados.conteudo` e exportar só os metadados, já que os bytes são "ponte, não arquivo" pelo ADR-0063 §2), filtrar arquivos vencidos, e serializar a exportação sem indentação. Um caso em `tests/retencao.test.mjs` com um anexo de 1 MiB e teto de tamanho da resposta.
- **Conflita com ADR?** não. O ADR-0045 §1 exige os dados "no corpo"; a correção mantém isso.
- **Status:** aberto

### A8-03: a interface não entrega a exportação nem oferece exclusão; o botão "Exportar JSON" descarta os dados e diz que eles foram gravados em `dados/backups`
- **Skill de origem:** lgpd
- **Onde:** `src/web/telas.js:1886-1888`; ausência de chamadas a `/api/retencao/exportar`, `DELETE /api/assinante` e `/api/cobranca/portal` em `src/web/`
- **Severidade:** Média
- **Cenário de falha:** o titular abre Ajustes e clica "Exportar JSON". O cliente faz `POST /api/exportar`, recebe o JSON inteiro em memória e mostra `Exportação undefined gerada em dados/backups.`: a rota não devolve `criado`, nenhum arquivo é oferecido para download, e o texto aponta para um diretório do modo local que não existe desde o ADR-0060. Não há na interface nenhum caminho para a exportação de retenção, para a exclusão da conta nem para o portal de cobrança: o cancelado leva 402 sem tela própria, e os direitos dos incisos II, IV e V do art. 18 só se exercem por `curl` com Bearer. A mesma seção ainda oferece "Gerar backup", que sempre leva 501.
- **Prova:**
  ```js
  // src/web/telas.js:1886-1888
  botao('Exportar JSON', async () => {
    const r = await api('/api/exportar', { metodo: 'POST' });
    aviso(`Exportação ${r.criado} gerada em dados/backups.`);
  ```
  `grep -o "api('/api/[a-z/]*'" src/web/*.js` lista 32 rotas e nenhuma de `retencao`, `assinante` ou `cobranca`.
- **Correção proposta:** baixar a resposta como arquivo (`Blob` + `a[download]`) com texto verdadeiro; uma tela para 402/403 que ofereça portal de cobrança e exportação de retenção; um fluxo de exclusão que monte o corpo `{confirmacao, tenant}`.
- **Conflita com ADR?** não.
- **Status:** aberto

### A8-04: o expurgo de 30 dias dos bytes de extratos e comprovantes não tem chamador, e o ADR-0063 e o README afirmam que ele roda
- **Skill de origem:** lgpd
- **Onde:** `src/dominio/importacao.mjs:197-203` (única definição; chamada só em `tests/importacao-upload.test.mjs:285`); promessa em `docs/decisoes.md:5107-5108` e `README.md:458`
- **Severidade:** Média
- **Cenário de falha:** o titular importa uma fatura em PDF e manda fotos de comprovantes ao assistente; cada linha nasce com `expira_em` = recebido + 30 dias. Passados os 30 dias, `arquivoPorId` responde 410 para o próprio titular, mas os bytes continuam no schema, entram em toda exportação (A8-02) e em todo dump de `backups/` (A8-06), por tempo indeterminado. O README diz ao titular "com data de expurgo na própria linha (30 dias)" e o ADR-0063 §5 afirma que "o expurgo de 30 dias já existe e já roda". É o mesmo padrão que o ADR-0046 registrou para a retenção de 90 dias ("existe e ninguém chama"), agora nos dados de maior detalhe (extrato bancário, nota com CPF de terceiros).
- **Prova:** `grep -rn "expurgarArquivosVencidos" src/ api/ tests/` devolve só `src/dominio/importacao.mjs:197` e `tests/importacao-upload.test.mjs:285-286`; `package.json` não tem comando que o chame.
- **Correção proposta:** chamar `expurgarArquivosVencidos` num ponto que já roda por assinante (por exemplo, dentro de `varrerRetencao` para cada schema da frota, ou no `prepararTenant` do resolvedor), e corrigir a frase do ADR-0063 §5.
- **Conflita com ADR?** sim, ADR-0063 §5, porque o ADR afirma um executor que não existe; o prazo do §2 fica de pé.
- **Status:** aberto

### A8-05: a trilha do operador guarda o e-mail do cliente em `antes`/`depois`, para sempre, inclusive na exclusão, contra o `docs/admin.md` §7 e o ADR-0048 §3
- **Skill de origem:** lgpd
- **Onde:** `src/http/api.mjs:1404-1407` (`fichaDoAssinante` inclui `email`), gravada em `src/http/api.mjs:1272` (exclusão) e `:1455-1456` (`comTrilha`: plano, licença, suspensão, estado)
- **Severidade:** Média
- **Cenário de falha:** um operador troca o plano de V, ou o suspende, ou o exclui pelo painel depois da retenção. Cada ação grava em `registro.admin_auditoria` a ficha inteira de V em JSON, com o e-mail. V é excluído (por qualquer caminho); schema e linha do registro caem, mas as linhas da trilha ficam: a tabela é append-only, não tem FK, tem trigger contra `TRUNCATE` e nenhum código que apague. O registro de exclusão pelo painel é literalmente "o tenant t-abc, de v@x, foi apagado", que o ADR-0048 §3 recusou construir porque "reter o identificador de quem pediu para ser esquecido não cumpre exclusão". O `docs/admin.md:285` promete que a trilha "guarda o `tenant`, nunca o e-mail do cliente".
- **Prova:**
  ```js
  // src/http/api.mjs:1404-1407
  function fichaDoAssinante(a) {
    return {
      tenant: a.tenant,
      email: a.email,
  // src/http/api.mjs:1272 (exclusão pelo painel)
      antes: fichaDoAssinante(antes),
  ```
  `src/dominio/auditoria.mjs:111` grava `JSON.stringify(antes)` sem filtro; `src/migrations-pg/registro/001-inicial.sql:225-235` e `:263-266` (sem FK, trigger de truncate).
- **Correção proposta:** uma `fichaParaTrilha` sem `email` (o `tenant` já identifica dentro do servidor), usada em `:1272` e `:1455-1456`; a ficha da resposta ao painel pode continuar com e-mail. As linhas já gravadas com e-mail exigem decisão do dono (migração que reescreve `antes`/`depois`, contra o append-only).
- **Conflita com ADR?** não; a correção cumpre o ADR-0048 §3 e o `docs/admin.md` §7, que o código contraria.
- **Status:** aberto

### A8-06: os dumps em `backups/` do titular excluído nunca são purgados, e a restauração não tem como saber que ele foi excluído
- **Skill de origem:** lgpd
- **Onde:** `src/core/exclusao.mjs:117-139` (não toca `backups/`), `src/core/backup.mjs:45` e `:189-192` (a rotação só conhece `financas-*.sql`), `src/ferramentas/backup-agora.mjs:96` (`export-<tenant>-*.json`), `src/manutencao.mjs:306-340` (`restaurarTenant` não consulta o registro)
- **Severidade:** Média
- **Cenário de falha:** V é excluído a pedido ou pela retenção. Em `backups/` da máquina do operador ficam: (a) todo `pre-migracao-NNN-*.sql` que `migrar:frota` gravou do schema de V, fora da rotação por decisão, para sempre; (b) `pre-restauracao-*.sql` e `export-<tenant>-*.json` (este com `senha_hash`, e-mail e todo o financeiro), que a expressão da rotação nem reconhece, para sempre; (c) os `financas-*.sql` de rotina, até 12 meses. O ADR-0048 §3 decidiu não guardar marca da exclusão, então quem restaura um dump de V daqui a seis meses não tem como saber que ele pediu exclusão; no modo de um assinante o boot recria o schema vazio (`api/proxy.mjs:206-211`, `criarSeFaltar`), e `restaurar:tenant` passa na guarda de `schemaExiste` e devolve todos os dados excluídos. O README diz ao titular que, depois dos 90 dias, "o schema inteiro cai".
- **Prova:** `rotacionar` executada num diretório do scratchpad com um `export-*.json` e um `pre-restauracao-*.sql`: `removidos` não os inclui e os dois continuam no diretório (saída na prova do A8-07). `RE_BACKUP = /^financas-(\d{8})-(\d{6})(?:-(\d+))?\.sql$/` (`src/core/backup.mjs:45`).
- **Correção proposta:** a exclusão devolve a lista de arquivos de `backups/` cujo cabeçalho é `-- yFinnance — dump lógico de tenant_<slug>` (e os `export-<tenant>-*`), e a ferramenta de exclusão os apaga com a mesma confirmação; política de prazo para `pre-migracao`/`pre-restauracao`/`export` declarada em ADR.
- **Conflita com ADR?** sim, parcialmente, ADR-0048 §3: a ausência de marca da exclusão é decisão, e é ela que torna a restauração cega; a purga dos arquivos não conflita com nada.
- **Status:** aberto

### A8-07: a rotação de backups trata o diretório de todos os assinantes como um só, e o backup de um apaga o único backup de outro
- **Skill de origem:** lgpd (art. 46: perda acidental)
- **Onde:** `src/core/backup.mjs:58-62` (nome sem tenant), `:192-216` (`rotacionar` por diretório), `src/ferramentas/backup-agora.mjs:46` e `:102` (diretório único, rotação a cada backup)
- **Severidade:** Média
- **Cenário de falha:** o operador faz backup da frota, um assinante por vez, em `YF_DIR_BACKUPS`. O assinante A tem um backup de ontem. Hoje saem 30 backups de outros assinantes; a cada um, `rotacionar` mantém os 30 mais recentes do diretório e o mais recente do mês, sem saber de quem é cada arquivo. O de A sai. O único resguardo de A foi apagado pelo backup de outra pessoa.
- **Prova:** diretório do scratchpad com `financas-20260929-030000.sql` (tenant A) e 30 `financas-20260930-*.sql` de outros:
  ```
  removidos: [ 'financas-20260929-030000.sql' ]
  fora do dia 30/09: [ 'export-tenantX-20260101-000000.json', 'pre-restauracao-20250101-000000.sql' ]
  ```
- **Correção proposta:** incluir o tenant no nome (`financas-<tenant>-<carimbo>.sql`) e rotacionar por tenant, ou um subdiretório por tenant.
- **Conflita com ADR?** não.
- **Status:** aberto

### A8-08: a exportação ao titular inclui `senha_hash`, `senha_sal`, `senha_params` e os hashes dos refresh tokens (C-18)
- **Skill de origem:** lgpd (art. 6, III e VII; art. 46)
- **Onde:** `src/core/backup.mjs:257-270` (`select *` de toda tabela do schema)
- **Severidade:** Média
- **Cenário de falha:** o titular exerce a portabilidade: exporta e entrega o arquivo a outro serviço, ao contador, ou o guarda num drive. O arquivo leva `usuarios.senha_hash` com sal e parâmetros scrypt (N=16384), e quem o recebe pode atacar a senha offline, sem freio de tentativas; a mesma senha é a do app e, com frequência, de outros serviços. Leva também `sessoes` (família, `token_hash`, validade), `falhas_seguidas`, `bloqueado_ate` e `_saude`. Nada disso é dado que o titular precisa para portar (art. 18, V); é credencial que só aumenta o dano de um arquivo que, por natureza, circula.
- **Prova:** `montarExportacao` com handle falso em memória:
  ```
  colunas de usuarios exportadas: usuario_id,email,nome,senha_hash,senha_sal,senha_params,falhas_seguidas
  colunas de sessoes exportadas: sessao_id,usuario_id,familia,token_hash,expira_em,revogada_em
  ```
  Nenhum teste em `tests/` nem ADR decide incluir essas colunas.
- **Correção proposta:** lista de exclusão em `montarExportacao`: tabelas `sessoes`, `_saude`, `telegram_updates`; colunas `senha_hash`, `senha_sal`, `senha_params`, `falhas_seguidas`, `bloqueado_ate`. O `dumpLogico` de backup continua completo.
- **Conflita com ADR?** não.
- **Status:** aberto

### A8-09: titular suspenso pelo operador ou com licença vencida não consegue exportar nem excluir, e não tem prazo de retenção
- **Skill de origem:** lgpd (art. 18, II, IV e V; art. 15 e 16)
- **Onde:** `src/core/assinantes.mjs:520-526` (`temAcesso` falso para suspenso e licença vencida), `src/core/assinantes.mjs:553-554` (retenção só para `cancelada`), `src/http/rotas.mjs:732-750` (`RETENCAO` só para `cancelada`; o resto leva 402)
- **Severidade:** Média
- **Cenário de falha:** o operador suspende V (`ativa`), ou a licença concedida vence. `POST /api/exportar` e `DELETE /api/assinante` respondem 402 (fora de `SEM_ASSINATURA`); `GET /api/retencao/exportar` responde 403 ("só para conta cancelada"). V não é `cancelada`, então `retencao_ate` não existe e `retencaoVencida` é sempre falso: o schema fica guardado sem prazo, e o titular não tem por onde acessar, portar ou pedir exclusão pelo app. O mesmo desenho alcança o `inadimplente` que nunca vira `cancelada` (ver A6-01, citado, não repetido).
- **Prova:** por leitura, com as linhas conferidas: `if (assinante.suspenso_em) return false;` (`assinantes.mjs:520`); `if (!assinante || assinante.estado !== 'cancelada') return false;` (`:554`); `if (a.estado !== 'cancelada') { ... 403` (`rotas.mjs:734-737`).
- **Correção proposta:** abrir `RETENCAO` (ou um conjunto novo de "direitos do titular" com exportação e exclusão) para `suspenso` e licença vencida, sem afrouxar `SEM_ASSINATURA`; ou exigir que a suspensão grave um prazo de retenção.
- **Conflita com ADR?** sim, parcialmente, ADR-0045 §1, que recusou a exportação para `pendente` e `inadimplente` fora da graça; a suspensão e a licença (ADR-0057, Fase T) nasceram depois e não foram decididas.
- **Status:** aberto

### A8-10: o consentimento que liga a leitura por IA não informa o destinatário nem a transferência internacional, e o texto ao titular é falso sobre o que sai do app (C-19)
- **Skill de origem:** lgpd (art. 33, VIII; art. 9, V; art. 6, VI)
- **Onde:** `src/web/telas.js:1979`, `:1962`, `:1974`; o envio em `src/integracoes/ia.mjs:82-99`
- **Severidade:** Média
- **Cenário de falha:** o titular liga "Ligar leitura por IA" e manda a foto de uma nota (que traz CPF, nome do estabelecimento e às vezes de terceiros) com uma legenda. `ia.mjs` envia imagem **e legenda** a `api.anthropic.com`, fora do Brasil. O único texto que o titular leu antes de ligar diz: "É a única coisa que envia dado para fora — a imagem da nota. Sem ela, a foto fica guardada em dados/anexos/"; não nomeia Anthropic, não diz que é transferência internacional, omite a legenda, e fala de `.env` e `dados/anexos/`, do modo local extinto. A outra nota diz que o assistente "é a única parte do app que fala com a internet", quando todo o dado mora no Supabase e o e-mail vai ao Stripe. Se a base da transferência for o consentimento específico do art. 33, VIII, ele não é informado; se for cláusula contratual, depende de documento fora do repositório (ver "Não verificado").
- **Prova:** `src/web/telas.js:1979` (texto acima); `src/integracoes/ia.mjs:98` envia `Legenda enviada junto: ${texto}`.
- **Correção proposta:** trocar os três textos por um aviso verdadeiro junto do botão: "a imagem e a legenda são enviadas à Anthropic, nos EUA, para leitura; nada mais do seu banco sai", com link para a política; remover as menções a `.env` e `dados/`.
- **Conflita com ADR?** não. O ADR-0063 e o README já dizem "a imagem da nota e o texto da mensagem"; a interface é que diverge.
- **Status:** aberto

### A8-11: o IP do titular e do operador nunca é gravado; não há registro de acesso para atender ordem judicial nem para investigar incidente (C-11)
- **Skill de origem:** lgpd (art. 48; Marco Civil da Internet, art. 15)
- **Onde:** `api/proxy.mjs:339` (`fluxo.socket = null`), `src/http/api.mjs:1479` e `:976` (`req.socket?.remoteAddress ?? ''`)
- **Severidade:** Média
- **Cenário de falha:** (a) chega requisição judicial dos registros de acesso (IP, data e hora) da conta X num dia D; `sessoes.ip` e `admin_sessoes.ip` estão vazios em todas as linhas desde a migração para a Vercel, e o log da função não registra IP. (b) Um refresh token roubado é usado; a tela de sessões do titular e a trilha do operador não mostram origem, e a notificação do art. 48, §1º não consegue descrever de onde veio o acesso. As colunas existem e a intenção de gravar existe; o adaptador é que zera a fonte.
- **Prova:** `null?.remoteAddress ?? ''` é `''`; `api/proxy.mjs:339` com o comentário "Uma função não tem socket exposto; `null` é a resposta honesta".
- **Correção proposta:** no adaptador, preencher `socket.remoteAddress` a partir do cabeçalho de IP que a borda da Vercel sobrescreve (`x-real-ip` ou o primeiro de `x-forwarded-for`), com uma fumaça permanente como a do E-7 provando que o valor do cliente não atravessa; retenção de 6 meses dessas colunas declarada em ADR. A mesma correção habilita o freio por IP do qa-postgres B.
- **Conflita com ADR?** não. Nenhum ADR decide não guardar IP; a obrigação do art. 15 do MCI depende de o controlador ser pessoa jurídica com fim econômico (não verificado).
- **Status:** aberto

### A8-12: mensagens de erro 409 carregam nomes digitados pelo titular (conta, categoria, assinatura) e vão para o log da função
- **Skill de origem:** lgpd (art. 6, III)
- **Onde:** `src/http/rotas.mjs:656` e `:1013` (`log.aviso` com `e.message`); mensagens em `src/dominio/assinaturas.mjs:379`, `src/dominio/contas.mjs:279`, `src/dominio/categorias.mjs:142`
- **Severidade:** Baixa
- **Cenário de falha:** o titular tenta cadastrar pela segunda vez a assinatura "Terapia Dra. Fulana" ou a conta "Conta conjunta com Beltrano". O domínio lança `já existe a assinatura "Terapia Dra. Fulana" nesta conta`, e o roteador escreve a linha inteira no log da Vercel, que registra o host (o subdomínio do tenant) junto. O README promete "Nenhuma PII em log", e o portão de `tests/observabilidade.test.mjs` varre nomes de variável, não o conteúdo de `e.message` (limitação que o próprio ADR-0045 §3 declara).
- **Prova:** `log.aviso('http', \`${metodo} ${caminho} -> ${status} (${e.message})\`)` (`rotas.mjs:656`); `throw new ErroDeDominio(\`já existe a assinatura "${a.nome}" nesta conta\`, ...)` (`assinaturas.mjs:379`).
- **Correção proposta:** logar o `status` e o `campo` do erro de domínio, não a mensagem, para 4xx; a mensagem continua no corpo da resposta ao titular.
- **Conflita com ADR?** não.
- **Status:** aberto

## Já conhecido (não conta como achado novo)
- **ADR-0047 §1:** não há agendador; `retencao:varrer` só roda se o operador ou um cron do host o chamar, e "nada no app avisa". Resposta à pergunta "a retenção vencida é expurgada, e por quem?": o código expurga certo quando chamado (`src/manutencao.mjs:525-560`), e hoje ninguém o chama em produção. Não-objetivo declarado.
- **A6-01 (A.6):** o assinante pode ficar `inadimplente` para sempre sem `retencao_ate`, e a retenção nunca expurga esse schema. Citado no A8-09.
- **A6-03 (A.6):** `invoice.payment_succeeded` cria assinante (`src/cobranca.mjs:161`). É o mecanismo da ressurreição no A8-01; o defeito novo do A8-01 é a assinatura não ser cancelada na exclusão.
- **qa-postgres B:** sem freio por IP no login. O A8-11 é a causa raiz comum (o IP não é lido), com efeito diferente (registro de acesso).
- **ADR-0048 §3:** a exclusão não deixa registro dentro do app, por decisão. Citado no A8-06.
- **ADR-0045 §1:** exportação negada a `pendente` e `inadimplente` fora da graça, por decisão. Citado no A8-09.

## Verificado e correto
- A exclusão derruba o schema com `cascade`, levando dados, anexos `bytea`, mensagens do assistente e `audit_log`: `src/migrations-pg/bootstrap/001-extensoes-e-util.sql:199`, chamado por `src/core/esquemas.mjs:186-199`.
- Ordem schema antes da linha do registro: `src/core/exclusao.mjs:133-134`.
- A exclusão a pedido exige token do próprio tenant, frase literal e `tenant` ecoado, e o alvo é sempre `ctx.tenant`: `src/http/api.mjs:749-761`, `:782`.
- A exclusão pelo painel não fura a retenção (`forcar: false`): `src/http/api.mjs:1282`; a varredura nunca passa `forcar`: `src/manutencao.mjs:560`.
- Relatórios de exclusão e de retenção sem e-mail: `src/ferramentas/excluir-assinante.mjs:160`, `src/manutencao.mjs:529`.
- Logs de conta criada, login e sessão de operador sem e-mail: `src/http/api.mjs:1536`, `:1546`, `:981`.
- `stripe_eventos` não guarda payload nem e-mail, só tenant e ids: `src/migrations-pg/registro/001-inicial.sql:148-161` (a premissa "e-mail no payload" da ordem de serviço não se confirma).
- A exportação só sai ao titular do tenant (token vinculado por `ten`) e a de retenção só a `cancelada` dentro do prazo, com 410 depois: `src/http/rotas.mjs:732-743`; não há rota de admin que exporte dado de cliente.
- A restauração recusa dump de outro tenant e schema inexistente: `src/manutencao.mjs:316-340`.
- A trilha do operador não entra no schema do cliente, logo não vai para a exportação dele: `src/dominio/auditoria.mjs:72-95`.
- O que sai para o Claude é só imagem e legenda, sem saldo, extrato ou histórico: `src/integracoes/ia.mjs:90-99`.

## Não verificado
- **Documentos fora do repositório** (recomendação entre parênteses): política de privacidade publicada com os elementos do art. 9 (publicar e linkar na interface, junto do cadastro e do botão de IA); encarregado nomeado e canal do art. 41 (nomear, ou registrar a dispensa da Res. CD/ANPD 2/2022 e manter o canal); RoPA do art. 37 e RIPD do art. 38 (registrar as operações do mapa acima); base legal por operação (contrato, art. 7, V, para o financeiro; consentimento ou contrato para a IA); contratos de operador com Supabase, Vercel, Stripe, Telegram e Anthropic e o mecanismo de transferência para os EUA (cláusulas-padrão da Res. CD/ANPD 19/2024 ou consentimento específico); plano de resposta a incidente com os prazos da Res. CD/ANPD 15/2024.
- **Retenção do lado dos terceiros:** backups e PITR do Supabase (o `drop schema` não alcança cópias da plataforma), retenção de logs da Vercel, retenção de imagens na Anthropic, histórico do chat no Telegram, dados do cliente no Stripe após exclusão.
- **Teto de resposta da função Vercel** no A8-02: tirado da documentação pública e do teto de pedido já registrado no ADR; não medido nesta máquina.
- **Cabeçalho de IP confiável na borda** (A8-11): qual cabeçalho a Vercel sobrescreve precisa de fumaça como a do E-7.
- **Menores de idade (art. 14):** o cadastro não pergunta idade; se o produto aceitar menores, a regra muda. Depende da política comercial.
- **Mensagens do assistente e `entrada_mensagens`:** conferidas só quanto a morar no schema (saem com o `drop`); o conteúdo e a retenção delas dentro do schema não foram avaliados.
