# Privacidade pública e atendimento — revisão 3

## Entrega e estado

Rascunho exclusivo em `.vercel/privacidade-publica-r3.html`, fora da publicação.
Nenhum arquivo de `src/web`, app, rotas, testes, configuração ou página pública
foi alterado por esta frente. A suíte 84085 não foi interrompida nem recebeu
carga de banco, OCR ou navegador desta tarefa. Nenhum e-mail, mensagem, convite,
chamado externo ou serviço pago foi enviado/criado.

**Confirmado expressamente pelo titular:** controlador **Yuri Magalhães de
Souza**; contato **público** **ytechyuri@gmail.com**. Não foi inventado CNPJ,
CPF, endereço, pessoa jurídica, encarregado, horário de atendimento, SLA ou
canal de recuperação já operacional. O e-mail está no draft como `mailto`, sem
qualquer envio. A caixa não foi testada nem acessada.

O HTML usa a identidade existente: favicon do produto, fontes hospedadas pelo
próprio app, paleta/tokens e classes de `estilo.css`, `base.css`, `ponte.css`,
`pecas.css`, `casca.css` e `mais.css`. Não contém JavaScript, estilo inline,
fontes externas, trackers ou recursos externos carregados automaticamente.
Links de referência são navegação voluntária. A CSP do draft recusa scripts,
conexões e formulários; os estilos/fontes/imagens vêm da própria origem. A
marcação visível de rascunho impede apresentá-lo como política já aprovada.

## Fatos usados no texto

| Tema | Fato e evidência atual |
|---|---|
| Hospedagem | Destino final informado pelo coordenador: Netlify Free Legacy, default cmh/Ohio. O OCR é processamento no servidor dos EUA, não exclusivo no aparelho. Região efetiva e fluxo hospedado ainda exigem prova remota. |
| Banco | Produção Supabase/PostgreSQL em São Paulo, cifra, RLS e separação por conta. Neon/PG18 é homologação sintética, não destino autorizado de produção. O país do banco não localiza todo o tratamento. |
| Leitura de documentos | `src/integracoes/ocr.mjs` e `src/dominio/comprovantes.mjs`: Tesseract/PDF.js no servidor; prova Linux sem rede em `netlify-pacote.md`. IA externa OFF é a configuração de lançamento informada; não confundir código de integração existente com ativação. |
| Canais | Stripe Checkout/portal e Telegram. WhatsApp/Instagram expressamente adiados; Open Finance em pausa. Os trechos históricos de OPERACAO e operacao-canais que ainda dizem “permanecem no escopo” não representam a decisão atual. |
| Cadastro/cobrança | `src/http/cadastro.mjs`, `src/integracoes/stripe.mjs`: identificadores e estado comercial; cartão completo é informado ao Stripe. Nenhuma alegação de ciclo live validado foi criada neste draft. |
| Sessão | `src/dominio/auth.mjs`: access de 15 min, refresh de 30 dias por emissão; IP e user-agent na sessão. `src/http/cadastro.mjs`: cookie de prova por 1 h. `src/web/app.js`, `tema.js` e `pecas.js`: preferências locais. Há código legado de token em sessionStorage; por isso o texto não promete que absolutamente todo token está somente em memória. |
| Documentos | `PRAZO_ARQUIVO_DIAS=30` em importacao; `arquivoPorId` recusa vencidos. `core/backup.mjs` omite bytes vencidos na exportação, conserva metadados. CLI de expurgo existe; isso não prova agendamento/execução efetiva. |
| Cancelamento | `RETENCAO_DIAS=90` em assinantes. Exportação bloqueada após o prazo. CLI de varredura existe; nenhuma promessa de remoção automática no 90º dia foi acrescentada. |
| Direitos | ADR-0072, `direitos.mjs`, `exportacao-protegida.mjs`, API e `DIREITOS-DO-TITULAR.md`: exportação/exclusão com sessão própria, inclusive inadimplência/licença vencida; suspensão exige protocolo e decisão limitada à mesma família/suspensão. |
| Exclusão | Stripe confirmado antes de apagar; falha preserva a conta. Exclusão de dados ativos não prova eliminação de cópias, logs ou registros de terceiros. |
| Recuperação de acesso | API oferece autenticação, troca de senha autenticada, refresh/logout/revogação. Não foi localizado fluxo “esqueci minha senha” ou reset por e-mail. Contato externo inicia análise, sem promessa de reset/entrega. |
| Logs e trilha | Logs de status/IDs e erros existem; as sessões guardam metadados e as ações administrativas têm trilha. O texto não afirma ausência absoluta de dados pessoais nos logs. Minimização de e-mail já foi corrigida; cópias históricas não foram limpas nesta frente. |

Base interna relida: [PRIVACIDADE-E-DOCUMENTOS](../../PRIVACIDADE-E-DOCUMENTOS.md),
[operação e recuperação](../../OPERACAO-RECUPERACAO.md),
[direitos do titular](../../DIREITOS-DO-TITULAR.md), ADR-0072 e evidências de
operação/pacote. A documentação interna ainda menciona Vercel como destino e
pendências de identificação do controlador: o draft usa a decisão atual de
Netlify e o nome/e-mail confirmados, sem reescrever esses documentos nesta tarefa.

## Prazos de fornecedores: o que a fonte realmente diz

Consultas públicas em 07/12/2026. Prazo de acesso no painel não é, por si só,
garantia de expurgo de todos os sistemas. Condições de outro plano, produto ou
país não foram promovidas a prazo contratual do yFinnance.

| Serviço/classe | Informação primária | Consequência para este draft |
|---|---|---|
| Netlify, logs de função | A página de [logs](https://docs.netlify.com/build/functions/logs/) informa pelo menos 24 h e ampliação em certos planos. A tabela de [planos Legacy](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-legacy-plans/legacy-pricing-plans/) marca N/A para histórico no Free. A [FAQ](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-legacy-plans/billing-faq-for-legacy-plans/) recomenda conferir os detalhes da própria conta, inclusive planos Legacy mais antigos. | Não anunciar “apagados em 24 h” nem aplicar 7 dias de plano pago. Confirmar prazo máximo real de logs da conta/contrato sem upgrade. |
| Netlify, builds/deploys | [Manage deploys](https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/) descreve limpeza padrão em 30 dias no gratuito, com exceções para deploy publicado e últimos deploys bem-sucedidos; limpeza de deploy inclui seus builds. | Não usar 30 dias como limite de logs de requisição ou como prova de exclusão de dados de usuário. O pacote/CDN atual não contém documentos reais nem `.env`. Confirmar arquivos de build e configurações efetivas. |
| Supabase Free, logs | [Pricing, API & Database](https://supabase.com/pricing) informa **1 dia** no Free. | Escopo específico de logs de API/banco; não estender a sessões, tabelas de auditoria ou outros sistemas. |
| Supabase Free, backups | A [KB de 30/10/2026](https://supabase.com/kb/faqs/platform/free-plan-backups) diz não haver backup diário automático gratuito; recomenda cópia manual. A [KB de 04/11/2026](https://supabase.com/kb/troubleshooting/will-backups-be-accessible-from-the-dashboard-immediately-after-upgrading-to-a-paid-plan-hXY4rs) menciona até 7 cópias disponibilizadas após upgrade, com ressalva de mudança futura. [Database Backups](https://supabase.com/docs/guides/platform/backups) recomenda dumps fora do serviço para Free. | Fontes não permitem prometer 7 dias de proteção/restauração ou PITR no Free. O painel observado pelo coordenador não mostrou backups agendados incluídos. Contradição preservada; sem upgrade ou consulta a dados reais nesta frente. |
| Stripe | A [política, §5](https://stripe.com/en-br/privacy) permite retenção após a transação/fim da relação por obrigações legais, contábeis e prevenção de fraude. Não fixa um prazo universal. | Não inventar 5/7/10 anos nem prometer que excluir a conta elimina registros de cobrança do Stripe. |
| Telegram | A [política, §§3.3/5.2/10](https://telegram.org/privacy/eu) distingue mensagens em nuvem e exclusão de mensagens de metadados de segurança. O máximo de **12 meses** citado no §5.2 refere-se àqueles metadados, se coletados. | Não aplicar 12 meses ao histórico do bot ou aos anexos. Desvincular no app não executa exclusão do histórico do canal. |
| Gmail/Google | A [Ajuda do Gmail](https://support.google.com/mail/answer/7401?hl=pt-BR) descreve lixeira por até **30 dias após excluir**. A [política de retenção Google](https://policies.google.com/technologies/retention?hl=pt-BR) admite cópias técnicas criptografadas por até **6 meses**, com ressalvas de atrasos e outras retenções aplicáveis. | Não confundir lixeira com política de retenção do suporte. Enquanto o operador não excluir, o e-mail pode continuar guardado. Destino, prazo de atendimento e procedimento de eliminação ainda precisam ser adotados. |

As políticas gerais de [Netlify](https://www.netlify.com/privacy/) e
[Supabase](https://supabase.com/privacy) distinguem tratamento próprio e em nome
de clientes, com alcances contratuais específicos. Não foram usadas como atalho
para afirmar prazo de exclusão dos documentos ou cobertura automática de um DPA
no plano Legacy Free. Contratos e mecanismo de transferência precisam de
validação específica.

## Procedimento proposto de suporte e recuperação

**Proposta operacional para aprovação, não rotina já ativa.** O contato público
foi autorizado; abertura e monitoramento da caixa, autenticação forte do operador,
destino restrito do histórico e responsável pela fila não foram comprovados.

1. **Entrada mínima.** Receber no e-mail público apenas assunto do pedido,
   e-mail de cadastro e conta/protocolo, quando disponíveis. Orientar a não
   enviar senha, token, código temporário, cartão, extrato completo ou documento
   de identidade espontaneamente. O remetente do e-mail não comprova titularidade.
2. **Triagem sem exposição.** Separar suporte de uso, exercício de direitos,
   suspeita de incidente, cobrança e perda de acesso. Não confirmar ao solicitante
   que uma conta/e-mail de terceiro existe; não enviar dados financeiros na
   resposta inicial. Registrar recebimento e prazo legal aplicável em destino
   restrito aprovado, sem replicar o pedido nos logs de infraestrutura ou Git.
3. **Quem ainda entra.** Orientar Perfil → Meus dados, mantendo a sessão válida.
   A suspensão usa o protocolo da sessão; o operador vê a fila administrativa e
   registra sua decisão no app. Protocolo não é credencial. Nunca transportar
   autorização de uma família para outra ou remover a suspensão só para contornar
   os direitos. Cobrança vencida/licença não exige reativar o financeiro.
4. **Quem perdeu acesso.** Não há reset automático por e-mail. Não trocar senha,
   e-mail, tenant, vínculo Stripe ou família de sessão por leitura de um protocolo,
   nome, print, Telegram ou alegação de pagamento. Verificar se existe sessão
   ainda válida; caso não exista, a recuperação permanece bloqueada até que o
   controlador aprove e ensaie um procedimento proporcional de verificação e
   uma ferramenta auditável. Não editar hashes/linhas SQL por suporte improvisado.
5. **Comprovação adicional.** Só pedir informação estritamente necessária depois
   de definir finalidade, canal seguro, acesso e prazo para descartá-la. Não
   pedir cópia de documento de identidade por Gmail como regra. Guardar a decisão
   mínima de verificação, sem incorporar comprovantes sensíveis na trilha técnica.
   Essa etapa exige escolha do controlador e validação adequada; não foi inventada.
6. **Entrega ou exclusão.** Preferir a sessão autenticada e as rotas existentes.
   Não remeter exportação a e-mail alternativo, não usar protocolo como link de
   download, não mudar proprietário por atendimento. Exclusão só após confirmação
   do titular e cancelamento Stripe confirmado. Falha remota preserva dados.
7. **Encerramento e datas.** Registrar ação/resultado e comunicar ao titular sem
   conteúdo sensível. Definir/implantar o prazo do histórico de suporte e do
   material de verificação; esvaziar lixeira quando a política exigir e tratar
   cópias do provedor separadamente. Não registrar “concluído” quando só houve
   triagem, abertura de protocolo ou autorização ainda não usada pelo titular.
8. **Recuperação operacional.** Indisponibilidade/perda de banco segue o runbook,
   com resguardo autenticado, chaves e restauração isolada. Antes de devolver um
   restore ao serviço, aplicar o registro aprovado de exclusões/restrições para
   não reintroduzir contas apagadas. Não restaurar produção neste laboratório.
   RPO, RTO, cofre portátil, destino externo, agendamento e alerta devem ser
   comprovados pelo coordenador; não há promessa pública de restauração garantida.

## Referências regulatórias sem alegação de conformidade

A [ANPD sobre direitos](https://www.gov.br/anpd/pt-br/assuntos/titular-de-dados-1/direito-dos-titulares)
explica o atendimento de confirmação/acesso. A declaração completa prevista no
art. 19 tem prazo de até 15 dias; isso não é um SLA universal de reset, exclusão
ou suporte. O procedimento precisa controlar datas e observar o prazo de cada
pedido. O HTML não promete que um reset será possível nem cria “15 dias para tudo”.

A [Resolução CD/ANPD 19/2024](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-19-de-23-de-agosto-de-2024)
regulamenta transferências internacionais e exige instrumento aplicável quando
essa for a hipótese adotada. Informar que o processamento passa por Ohio não
substitui adotar/validar um mecanismo de transferência. Não se afirmou que um
DPA genérico, SCC estrangeira, simples link ou aceite desta página satisfaz a
regulação brasileira. Bases legais, informação sobre dados sensíveis/terceiros,
qualificação do controlador e contratos devem ser conferidos antes da publicação.

## Pendências exatas antes da integração/publicação

- Confirmar operação do contato e fila: responsável real, acesso protegido,
  monitoramento, registro restrito, prazos e resposta; sem enviar mensagens nesta
  auditoria. O contato informado é real autorizado, sua operação ainda é distinta.
- Aprovar e ensaiar recuperação externa de acesso, se for oferecida. Até lá,
  publicar sua ausência de forma clara, sem criar reset ou prometer entrega.
- Comprovar cadência de backup/expurgo/retenção, inventário de cópias históricas,
  destino/prazo de cada classe e bloqueio de reintrodução após restore. Os números
  30/90 não podem ser promovidos a expurgo agendado por existência de CLI.
- Conferir retenção máxima real dos logs/cópias da conta Netlify Legacy e dos
  serviços do banco, inclusive eventual limitação de plano ou cópia interna
  inacessível. Não comprar plano/log drain para preencher documentação.
- Definir retenção e descarte das mensagens de suporte e qualquer evidência de
  identidade; Google/Gmail passa a ser destinatário quando o contato é usado.
- Revisar bases legais, transferências Brasil→EUA e demais países, DPA/contratos,
  informações do controlador e escopo dos direitos com orientação apropriada.
- Integrar só após a conferência do coordenador: URL final, links de cadastro/
  Perfil/Stripe e retirada deliberada da marca de rascunho. Não copiar automaticamente
  o draft para `src/web` durante a suíte. A configuração de região e o estado
  hospedado continuam dependentes da prova remota.

Este documento não encerra os portões operacionais/jurídicos acima. Nenhuma
retention policy foi aplicada, nenhum dado foi apagado e nenhum novo destinatário
recebeu dados por esta frente.

## Conferência da entrega

Checagem estática do HTML: estrutura de tags balanceada, 11 IDs sem duplicação,
âncoras válidas, nove referências a recursos locais existentes; zero scripts,
estilos inline, handlers de evento, formulários, iframes ou recursos externos
automáticos. O nome e o `mailto` foram conferidos literalmente. CSP sem
`unsafe-inline`/`unsafe-eval`. `git diff --check` sem erros.

Nenhuma suíte ou fonte de produção foi alterada; a versão final desta entrega
é apenas HTML ignorado e este Markdown. A identificação foi reconfirmada pelo
coordenador durante a execução. O contato está autorizado para publicação, sem
simular que foi validado por mensagem ou que a rotina de atendimento já opera.
