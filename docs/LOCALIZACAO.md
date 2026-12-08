# Localização do yFinnance

O aplicativo abre em `pt-BR` quando o navegador ainda não tem preferência. O seletor da entrada e do cadastro usa `localStorage`. Depois do login, a preferência do usuário em `GET /api/auth/eu` tem prioridade. Uma conta sem preferência herda a seleção guardada no navegador, quando disponível. O Perfil salva pelo `PUT /api/auth/idioma`, inclusive quando a assinatura restringe o acesso ao restante do app. A administração mantém a seleção no navegador.

Idiomas usam `pt-BR` e `en-US`. A apresentação lê a moeda das contas, dos cartões ou do preço ofertado onde a API a informa. O início do cadastro de conta financeira continua com moeda padrão BRL. A seleção de idioma não escolhe mercado, preço, imposto ou fuso e não aplica câmbio. IDs, datas ISO, centavos e textos informados por clientes e operadores continuam no formato original de transporte e armazenamento.

## Inventário

| Jornada | Arquivos principais | Verificação |
| --- | --- | --- |
| Login, oferta, conclusão e onboarding | [app.js](../src/web/app.js), [primeiro-acesso.js](../src/web/primeiro-acesso.js), [idioma.js](../src/web/idioma.js) | Navegador com oferta simulada em BRL/USD, seletor público, erro de login/Checkout, preferência da conta e passos iniciais. |
| Navegação, Perfil, assinatura, aparência e direitos | [casca.js](../src/web/casca.js), [mais.js](../src/web/mais.js), [componentes.js](../src/web/componentes.js) | Navegador e [mais.test.mjs](../tests/mais.test.mjs). Testes focados de login, preferências, Portal e adesão usam PostgreSQL local e transporte Stripe simulado. |
| Resumo, Extrato, revisão, Planejar, relatórios, faturas, cadastros financeiros e importação | [telas.js](../src/web/telas.js), [resumo.js](../src/web/resumo.js), [lancamentos.js](../src/web/lancamentos.js), [lancamento.js](../src/web/lancamento.js), [planos.js](../src/web/planos.js), [conferir.js](../src/web/conferir.js) | Chrome simulou relatórios, faturas, filtros do Extrato, criação e edição de lançamento, Planejar, orçamentos e prévia OFX nos dois idiomas. Testes de [localização financeira](../tests/localizacao-financeira.test.mjs) cobrem a apresentação, os totais por moeda e a equivalência do payload nos dois idiomas. |
| Categorias e formatos | [idioma.js](../src/web/idioma.js), [formato.js](../src/web/formato.js) | [localizacao.test.mjs](../tests/localizacao.test.mjs) confere os 62 registros da semente, renomes, nomes personalizados, formatos e precisão dos centavos. A tradução exige ID e nome original da semente. |
| Administração e atendimento | [admin.js](../src/web/admin.js), [admin-dados.js](../src/web/admin-dados.js), [admin-uso.js](../src/web/admin-uso.js), [atendimento.js](../src/web/atendimento.js) | Navegador simulado verifica as sete seções administrativas e o atendimento de titular e operador. CSV administrativo validado nos dois idiomas em [admin.test.mjs](../tests/admin.test.mjs). |
| Telegram vinculado | [mais.js](../src/web/mais.js), [lancamentos-canal.js](../src/web/lancamentos-canal.js), [mensagens-chat.mjs](../src/dominio/mensagens-chat.mjs), [telegram-vinculo.mjs](../src/dominio/telegram-vinculo.mjs) | Navegador verifica vínculo e histórico. [telegram-vinculo.test.mjs](../tests/telegram-vinculo.test.mjs) usa dois titulares com idiomas diferentes e verifica a prévia, os rótulos dos botões, a data, a moeda e a confirmação com transporte simulado. |
| Checkout Stripe público e de adesão beta, e Portal | [cadastro.mjs](../src/http/cadastro.mjs), [adesao.mjs](../src/http/adesao.mjs), [stripe.mjs](../src/integracoes/stripe.mjs) | [Cadastro](../tests/cadastro-checkout.test.mjs), [adesão](../tests/adesao-cobranca.test.mjs), [Portal](../tests/portal.test.mjs) e [autenticação](../tests/auth-http.test.mjs). A API da Stripe recebe `en` ou `pt-BR` no [Checkout](https://docs.stripe.com/api/checkout/sessions/create) e no [Portal](https://docs.stripe.com/api/customer_portal/sessions/create). Checkout conserva o idioma associado à tentativa durante reenvios idempotentes. O cadastro público conserva o idioma em novos links emitidos com o mesmo cookie de tentativa até ele expirar. Tentativas antigas continuam compatíveis. |

## Diagnósticos e auditoria

| Superfície | Cobertura | Dados que passam como recebidos |
| --- | --- | --- |
| Inspeção, prévia e reversão da importação | [diagnosticos-importacao.js](../src/web/diagnosticos-importacao.js) e [telas.js](../src/web/telas.js) traduzem detecção de colunas, avisos de PDF e OCR, revisão dos totais, motivos de duplicidade e vínculos, erros de upload e prévia e aviso de reversão. | Nomes de arquivo, identificadores do extrato, nomes de conta, descrições das linhas e valores do documento. |
| Prévia de comprovantes no app | [conferir.js](../src/web/conferir.js) usa o mesmo catálogo para os avisos de fatura do assistente, inclusive prévias antigas, e para os erros de confirmação. | Texto original da mensagem, texto extraído, nomes de comerciantes e dados informados na revisão. |
| Auditoria do titular | [auditoria-dados.js](../src/web/auditoria-dados.js) traduz ações, entidades, campos alterados, motivos gerados pelo app e diagnósticos de integridade. | Arquivos, descrições, nomes, identificadores e contextos sem origem comprovada. |
| Auditoria administrativa | [admin-dados.js](../src/web/admin-dados.js) traduz contextos gerados cuja origem é identificável e resumos de mudanças na trilha geral e na ficha do assinante. | Motivos livres e protocolos. Motivos de exclusão históricos com texto igual ao padrão são ambíguos e permanecem como registrados. |

Erros por arquivo em prévias de lote separam o nome do arquivo da mensagem para preservar nomes com dois-pontos. A API conserva a mensagem original, e os logs e registros de auditoria permanecem no formato existente. Em inglês, diagnósticos desconhecidos de leitura exibem uma instrução de revisão. O texto técnico permanece no diagnóstico original. [Testes de localização](../tests/localizacao-financeira.test.mjs), [contrato HTTP da importação](../tests/importacao-upload.test.mjs) e [auditoria administrativa](../tests/admin-painel.test.mjs).

## Cobertura restante

- OCR e leitura assistida extraem o conteúdo no idioma do documento. Nomes e trechos do extrato, respostas livres de terceiros e entradas do cliente permanecem no idioma de origem. A interface localiza os avisos e as instruções ao redor desses dados.
- A interface hospedada por provedores e textos definidos fora do yFinnance dependem das configurações do serviço. O aplicativo controla os textos que envia, o locale na abertura do Checkout e do Portal, e as instruções de recuperação exibidas no próprio app.
- Quando a API financeira retorna um agregado legado sem discriminar as moedas das contas, a tela mantém a regra monetária que o relatório já usava. A separação completa desses agregados exige mudanças no cálculo e no contrato do servidor. Com uma conta ou cartão identificado, a apresentação pode usar a moeda do registro.
- O Telegram vinculado usa o idioma salvo para textos de vínculo, prévia e confirmação. Uma conversa ainda sem conta identificada e os fluxos antigos de assistente de ambiente único usam o padrão pt-BR. A interpretação automática de texto livre e o OCR usam as regras e os modelos existentes.
- Administração guarda idioma por navegador porque possui sessão própria. Trocar o idioma reabre a seção atual e reinicia filtros temporários e a posição da conversa.

## Integração com as outras frentes

- **Preços regionais em dólar do yFinnance.** Conciliar `src/http/{cadastro,adesao,api}.mjs`, `src/integracoes/stripe.mjs`, `src/web/{app,mais,pecas}.js` e testes de cobrança. Preservar lado a lado a seleção de mercado e moeda, a configuração do Portal, a compatibilidade de tentativas antigas e o parâmetro `locale`. Verificar BRL e USD nos dois idiomas com o mesmo preço e mercado enviados ao Stripe quando apenas o idioma muda.
- **Retomada do WhatsApp no yFinnance.** O commit `8481bff` usa o mesmo contrato `renderLancamentosCanal(api, abrirLancamento, canal)`. Manter a implementação localizada de `lancamentos-canal.js` e seguir o inventário abaixo.
- **Migrações.** Nesta frente isolada, o idioma usa tenant `010` e registro `015`. No lote combinado, o WhatsApp já usa registro `015`. Renumerar `015-idioma-checkout-adesao.sql` para `016` antes de migrar o lote integrado. Ensaiar a atualização a partir do candidato `18f2358` em PostgreSQL descartável, incluindo tentativas de Checkout e vínculos existentes.

### Inventário para integrar o WhatsApp

| Onde | Textos controlados pelo yFinnance | Contrato a preservar |
| --- | --- | --- |
| `src/dominio/meta-vinculo.mjs`, `textoDaResposta` | Em `vinculo` e `confirmada`, reutilizar `mensagensDoChat(idioma).vinculado` e `.confirmado`. Em `previa`, `previa_upload` e `revisao`, localizar prévia, quantidade de compras, data, valor em BRL e instrução para revisar no app. Reutilizar `textoDaPrevia` nas partes que compartilham o mesmo formato. | Propagar `destino.idioma` de `abrirContaDoChat` junto com o destino autorizado. Em cada envio, usar a mesma preferência para corpo e botão. Preservar limites, mensagem original, descrição, nome da conta e links. |
| `src/dominio/meta-vinculo.mjs`, `atenderMeta` | Rotular o botão interativo com `mensagensDoChat(idioma).confirmar`. Localizar a orientação de upload para `upload` e `previa_upload`, incluindo exemplos OFX, CSV e PDF. | Manter `silencio` sem saída e preservar ID assinado do botão, código de resposta, correlação, estados de envio e deduplicação. Janela de envio e elegibilidade seguem as regras do canal. |
| `src/web/mais.js`, `casca.js`, `resumo.js`, `telas.js`, `conferir.js` e `lancamento.js` | Traduzir convite, configuração, indisponibilidade, plano Plus, expiração, confirmação do vínculo, desligamento, prévias, rótulos de acessibilidade e origem. A revisão de anexos já tem tradução compartilhada de OCR nesta branch. | Preservar consentimento, rotas, direitos do plano e identificação do canal. O histórico usa `lancamentos-canal.js` para Telegram e WhatsApp. |
| `src/integracoes/meta-mensagens.mjs` | Erros técnicos e estados da Meta continuam no transporte. Para estados exibidos ao titular, oferecer instruções de recuperação localizadas. | Preservar códigos Graph e logs. A interface do cliente WhatsApp e o conteúdo recebido de fora do app dependem do provedor e do remetente. |

Na validação, cobrir vínculo, mídia indisponível, prévia, lote de compras, upload alternativo, confirmação e reentrega do mesmo evento nos dois idiomas. Usar transporte simulado e conferir que os mesmos IDs e valores atravessam o fluxo.

Validar o lote integrado com fixtures e transportes simulados. A publicação na Vercel fica para a etapa posterior à integração e à validação do lote.
