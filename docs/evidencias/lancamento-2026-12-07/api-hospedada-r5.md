# API hospedada R5: prova HTTP real com fixtures descartáveis

Execução autorizada pelo coordenador em07/12/2026. Resultado em [JSON sanitizado](./api-hospedada-r5.json); harness em [infra/validar-api-hospedada-r5.mjs](../../../infra/validar-api-hospedada-r5.mjs). Nenhuma fonte do produto, migration ou teste foi alterado nesta frente.

## Alvo e segurança

Única origem HTTP: `https://yfinnance-homologacao-20261207.netlify.app`, publicação R5 `c4043be` informada pelo coordenador. Cada requisição usa o caminho real `/api/t/<tenant>/...`, Origin da homologação, sessão emitida por login real e transporte HTTPS sem interceptação. Os resultados guardam status, duração, tamanho, `x-nf-request-id` e `Server-Timing`; não guardam corpos de autenticação, cookies, senhas ou tokens.

Projeto Neon fixo `rapid-water-94447087`, recurso `store_VudXOn9Bhow5gb4G`, banco `neondb`, runtime `yf_runtime` no host `ep-square-firefly-b6ramjn4-pooler.c-2.sa-east-1.aws.neon.tech`, provisionamento `yf_provisionador` no host correspondente sem pooler. As guardas conferem projeto/store/host/banco/role antes da preparação e das escritas. Não usa `.env` de produção, owner, nem credenciais de operador preexistente.

Foram criados somente `teste-http-r5-mxdq9yvm-950349-a` e `teste-http-r5-mxdq9yvm-950349-b`, após conferir ausência no registro e no catálogo. Cada um recebeu registro pelo caminho genuíno `assinantes.criar`, plano essencial padrão, cortesia de um dia por `definirLicenca`, schema preparado pela rotina real e um titular sintético por `auth.registrar_`. Não há Stripe associado. Senhas aleatórias e sessões permanecem exclusivamente no manifesto ignorado `.vercel/api-hospedada-r5-privado.json`, com herança removida e acesso restrito ao usuário local e SYSTEM antes de gravar credenciais.

## Contratos exercitados

- Login e recusa de access/refresh da outra fixture; Origin de mutação.
- Contas e lançamentos CRUD com centavos inteiros; parcelamento concorrente e replay da mesma chave, conflito de conteúdo, soma residual exata.
- Vínculo de fatura, pagamento, reversão; orçamento, cópia de mês; recorrência provisionada duas vezes; relatórios e integridade.
- CSV com duas compras iguais e revisão explícita, duas confirmações concorrentes, reenvio e reversão; arquivo invisível para o outro tenant.
- Oito leiautes **inteiramente sintéticos** da amostra Bradesco existente: conta/cartão em PDF textual, PDF imagem com OCR, CSV e OFX. Espera valores conhecidos, confirmação revisada obrigatória para OCR, reenvio sem duplicação e reversão. Isso não atesta documentos reais do banco nem suporte universal.
- Transferência entre contas com soma zero, vínculo e reversão; sobreposição sem FITID com escolha explícita; estorno importado preservando compra original.
- Exportações normal/direitos, isolamento, logout e revogação. Fila pendente sob suspensão tem cenário preparado, ainda não executado enquanto a fixture está disponível para UI; não se fabrica aprovação administrativa.

O consumidor deliberadamente descarta uma resposta bem-sucedida de parcelamento e reapresenta a chave; essa prova valida replay sem afirmar que ocorreu uma perda real de rede. Não há webhook falso ou evento financeiro Stripe nesta execução.

## Ocorrências preservadas

A primeira execução recebeu HTTP200 em `POST /orcamentos/copiar`; o harness esperava201 indevidamente. O resultado vermelho foi conservado no JSON, e a expectativa foi corrigida para o contrato200 declarado na API, sem alterar produto ou relaxar regra financeira.

O coordenador pediu preservar ambas as fixtures para UI. A execução inicial foi interrompida antes do caso de exclusão HTTP; suas respostas já registradas foram preservadas. Ao retomar, casos concluídos com sucesso não são repetidos; lotes da amostra D7 eventualmente confirmados durante a interrupção são consultados e desfeitos explicitamente antes de repetir esse cenário. Esse procedimento e os IDs são registrados no JSON. Nenhuma outra amostra/conta/tenant é alvo dessa retomada.

## Encerramento e limites

Rodadas `http`, `extras` e `portas` concluídas até20:58:46 UTC: **213 chamadas HTTP**, oito formatos sintéticos aprovados e os cenários adicionais de transferência/sobreposição/estorno aprovados. O histórico mantém25 execuções de cenário,23 aprovações e dois vermelhos: um erro de expectativa do harness corrigido e uma falha operacional de exportação ainda aberta. Consolidando o rótulo inicial de sessão duplicado e o resultado mais recente de cada cenário, são22 cenários aprovados e um cenário com falha. Esse número não transforma a falha de exportação em sucesso.

As duas fixtures **não devem ser removidas enquanto o coordenador não liberar a prova UI**. Neste snapshot inicial não tinham sido executados suspensão temporária, exclusão HTTP ou cleanup. A retomada autorizada posterior fez a suspensão com restauração, conforme [adendo de comparação estável e direitos](./api-hospedada-estavel-direitos.md); A/B continuam preservadas. A etapa `limpar` revalida manifesto, registro, email sintético, plano e ausência de Stripe antes de excluir somente esses IDs, e confere ausência de registro/schema depois.

Não se afirma teste de aprovação por operador real: não foi fornecida credencial de operador para esta frente. Não se afirma passagem real da graça, esgotamento de retries ou cobrança real. As provas Stripe Beta estão nos arquivos separados de inadimplência/recuperação.

Reprodução exige Node22 e os arquivos privados ignorados já existentes. Etapas explícitas: `--etapa=planejar`, `--etapa=preparar --executar`, `--etapa=http --executar`, `--etapa=extras --executar`, `--etapa=portas --executar`; `--retomar` evita repetir cenários já aprovados. Suspensão temporária de A exige `--direitos-suspensao` na etapaextras. Exclusão HTTP de B exige a opção separada `--excluir-fixture-b`; limpeza total exige `--etapa=limpar --executar` e liberação operacional do coordenador. Não executar sobre outro projeto ou fixtures preexistentes.

## Falha real de exportação preservada

`POST /api/t/teste-http-r5-mxdq9yvm-950349-a/exportar` retornou **HTTP502 após30.158ms**, 68 bytes não JSON, sem `Server-Timing`; request ID **`01M994D07512YBYQ0MC3QMNJZ3`**. A rodada terminou às20:51:51.358 UTC; não foi timeout local de60s. A resposta impediu os passos seguintes desse caso combinado. Não foi aumentado prazo nem modificada a API para obter um verde.

Uma chamada posterior da verificação independente de privacidade respondeu **201**,17.673ms,66.182 bytes, entre20:53:56.564 e20:54:14.237 UTC, request `01M994HQYEY03QFQXJXEW437WN`. O conteúdo teve contas comparadas com uma leitura real anterior e ausência de chaves internas de autenticação. Essa resposta não determina a causa nem encerra o502 anterior.

A etapa `portas` separou os efeitos que o502 impedira: download real por `GET /direitos/exportar` aprovado, token de A recusado em B, conta normal sem protocolo obrigatório, solicitação administrativa desnecessária recusada400. Logout real recusou o access e o refresh da própria família com401, preservando uma segunda família de login da mesma fixture, confirmada por GET200. A segunda família do harness também foi encerrada.

Nas versões iniciais, `etapas.sucesso=true` significava conclusão da função, mesmo quando um caso falhava. Os resultados individuais em `casos` e o exit1 cumulativo são a autoridade; o JSON esclarece a semântica histórica, e o harness foi corrigido para novas etapas. O rótulo inicial “Sessão isolada e Origin” não exercitava Origin externo: o cenário independente posterior de Origin403 sem efeito é a prova desse controle.

## Publicação em transição

Durante a execução, o coordenador informou o push R6 `6933768d8d15dcc11c024a553b9e45c7f40b9750`, alterando somente leitura de categorias e comparativo. A origem é mutável; não se atribui toda a rodada ao SHA R5 nem ao R6. O ID e o instante de publicação Netlify R6 ainda não foram fornecidos a esta frente.

[Observação local timestampada](./api-hospedada-r5-observacao.jsonl) acompanha novas respostas a partir de07/dezembro20:46 UTC, preservando requestIDs. Os primeiros111 registros já existiam nessa primeira leitura e não têm timestamp individual. Essa observação indica quando a gravação local foi vista, não o instante do servidor; metadados de início/fim exatos do cliente entraram em `extras`/`portas`. A atribuição a builds exige cruzamento com o provedor/coordenador.
