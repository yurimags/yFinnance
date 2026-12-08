# Open Finance somente leitura

Em 8 de dezembro de 2026, esta fatia funciona no servidor de desenvolvimento com um provedor determinístico e dados em BRL gerados pelo yFinnance. Cada usuário pode autorizar, sincronizar e revogar várias conexões de forma independente. A configuração local é opcional.

## Executar a simulação

1. Prepare um PostgreSQL descartável de loopback com o schema inicial `extensions`, configuração de cifra conforme `.env.example` e `npm run banco:preparar`. Use uma conta e uma configuração Stripe de teste para o servidor hospedado, conforme o fluxo local já existente.
2. Configure `YF_HOSTS` para o endereço e a porta de loopback usados no navegador, `YF_ASSINANTE` para um assinante sintético, `YF_DEV_LOOPBACK_HTTP=1` e `YF_OPEN_FINANCE_FICTICIO=1`. Inicie com `npm run iniciar:hospedado`. A opção restringe o HTTP e as URLs PostgreSQL a loopback e é recusada no Vercel ou com `NODE_ENV=production`.
3. Abra **Mais → Open Finance** com a sessão do assinante. Selecione um banco fictício e revise o propósito, os dados e a validade de 30 dias. A conexão continua pendente até aceitar a versão do termo. Depois, sincronize, consulte o extrato, repita a sincronização e revogue uma conexão para observar o efeito nas outras.
4. Rode `node --import=./tests/setup.mjs --test tests/open-finance.test.mjs tests/open-finance-dominio.test.mjs` no banco preparado. Use a mesma configuração local para `npm test`.

O servidor usa a sessão para identificar o titular. Dentro do schema de cada assinante, o serviço filtra conexões pelo usuário e o Postgres aplica RLS ao schema. Data, conta, descrição, moeda e valor de cada movimento ficam em envelope cifrado e autenticado. A chave de unicidade deriva da conexão e dos identificadores da conta e da transação, sem guardar os identificadores dos movimentos em texto claro. A revogação bloqueia a conexão e exclui o extrato local na mesma transação. Uma tentativa concorrente que perdeu a autorização não publica o lote. Em caso de falha na confirmação da revogação, a conexão permanece bloqueada e aceita nova tentativa.

O extrato pertence à área Open Finance. O livro financeiro, os importadores de arquivo e o assistente continuam consultando suas próprias tabelas. Nesta fatia, a deduplicação cobre leituras repetidas da mesma conexão. A reconciliação entre conexões, entre arquivos e Open Finance, e as alterações ou remoções de transações no provedor dependem da integração posterior. A consulta usa sincronização manual. O cache fica fora da exportação geral e do backup lógico. A restauração descarta o cache atual e ignora cópias antigas dele.

## Banco Central do Brasil

- O art. 14 da Resolução Conjunta nº 1 prevê que o titular possa consultar instituições envolvidas, dados ou serviços compartilhados, prazo, data da solicitação e finalidade. O art. 15 prevê revogação a pedido, inclusive pelo canal original quando disponível, com efeito imediato no compartilhamento de dados. [Resolução Conjunta nº 1 e alterações](https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?numero=1&tipo=Resolu%C3%A7%C3%A3o+Conjunta)
- O Manual de Experiência do Cliente v9.0 detalha a jornada e a informação sobre o ambiente de gestão de consentimentos. [Instrução Normativa BCB nº 760, de 9 de julho de 2026](https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?numero=760&tipo=Instru%C3%A7%C3%A3o+Normativa+BCB)
- A Resolução Conjunta nº 21 alterou o enquadramento de parcerias e a transmissão de dados de Open Finance a entidades parceiras, com vigência na publicação em 26 de outubro de 2026. A habilitação real exige identificar a instituição integradora e validar o contrato, as responsabilidades sobre os dados e a jornada aplicável. [Resolução Conjunta nº 21, de 22 de outubro de 2026](https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?numero=21&tipo=Resolu%C3%A7%C3%A3o+Conjunta)

## Pluggy como referência de sandbox

| Etapa | Contrato publicado |
| --- | --- |
| Acesso e correlação | Chave de API restrita ao servidor. O Connect Token do widget tem escopo limitado e aceita uma referência opaca em `options.clientUserId` e produtos em `options.products`. [Autenticação](https://docs.pluggy.ai/en/docs/authentication), [Criar Connect Token](https://docs.pluggy.ai/en/reference/auth/connect-token-create) |
| Consentimento regulado | O widget direciona o usuário para autenticar-se e confirmar os dados na instituição. `GET /consents` permite conferir vínculo com o item, produtos, expiração e revogação. [Criação de item regulado](https://v2.docs.pluggy.ai/en/docs/open-finance/creating-item), [API de consentimentos](https://v2.docs.pluggy.ai/en/reference/consent/consents-list), [Consentimento e expiração](https://v2.docs.pluggy.ai/en/docs/connections/consents) |
| Somente leitura | `GET /accounts?itemId=…` lista contas e `GET /v2/transactions?accountId=…` pagina por cursor. A documentação registra estabilidade do ID durante a mesma conexão e novos IDs após conectar novamente, com `providerId` disponível em conexões reguladas. [Contas](https://docs.pluggy.ai/en/reference/account/accounts-list), [Transações por cursor](https://docs.pluggy.ai/en/reference/transaction/transactions-list-by-cursor), [Identidade e alterações de transações](https://v2.docs.pluggy.ai/en/docs/products/transactions) |
| Revogação | A exclusão do item revoga o consentimento Open Finance quando aplicável e apaga os dados associados na Pluggy. A jornada também precisa refletir revogações iniciadas na instituição. [Ciclo de vida do item](https://v2.docs.pluggy.ai/en/docs/connections/item-lifecycle) |
| Ambiente | A documentação descreve conectores live e sandbox sob a mesma API. A configuração de uma futura integração precisa restringir explicitamente o conector de teste. [Sandbox e fluxo Open Finance](https://v2.docs.pluggy.ai/en/docs/guides/sandbox) |

O ADR-0054 mantém a Pluggy fora do produto. Este trabalho usa a documentação para definir os pontos de validação, sem cliente de rede, credenciais, contratação ou comunicação com a Pluggy. A jornada bancária e o consentimento do sandbox do parceiro, a revogação na instituição, a paginação remota, a cobertura de bancos e a estabilidade de identificadores ficam pendentes de validação. Cartões, faturas, parcelas e reconciliação com arquivos ficam para uma fatia posterior.

## Integração de migrations

`src/migrations-pg/tenant/009-open-finance.sql` é inédita nesta branch, a partir da sequência 001–008 de `main` em `1bbaa01`. O candidato V1 traz `009-idempotencia-parcelamentos.sql` e `010-idioma-usuario.sql`. Em integração futura, use o próximo número livre no destino para a migration de Open Finance antes de aplicá-la a qualquer ambiente compartilhado. O executor compara os nomes e checksums do histórico aplicado.
