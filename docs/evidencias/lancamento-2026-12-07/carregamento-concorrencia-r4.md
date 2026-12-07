# Espera de carregamento e renovação entre abas — patch local R4

Escopo autorizado: `src/web/app.js`, `src/web/renovacao-sessao.js` e testes relacionados. Nenhuma CUA, alteração de backend, banco remoto, deploy, push, commit ou nova suíte integral. A homologação/performance do coordenador continua representando a fonte r4 anterior; estes resultados são do patch **somente local**.

## Incidente e limite da investigação

O coordenador observou nova aba da Beta presa em “Preparando suas contas…” por mais de60s, sem erro de console. Em leitura posterior, aproximadamente dois minutos depois, a aba já havia aberto; ações seguintes foram rápidas. Não houve cronometração completa nem captura de rede/locks desse episódio. **A causa hospedada continua não demonstrada**: lock entre abas, requisição lenta e suspensão do navegador são possibilidades, não conclusões. Este patch não foi apresentado como redução de latência Netlify nem como prova de solução causal daquele incidente.

## Defeitos recuperáveis comprovados no candidato

1. Uma requisição WebLock enfileirada atrás de outra aba não tinha prazo/cancelamento. `renovarAcesso` podia permanecer pendente e impedir o bootstrap indefinidamente.
2. O fetch e sua leitura JSON não tinham limite. Um servidor sintético real que envia cabeçalho200 e apenas “{” mantinha o await pendente; também faltava limite quando nenhum cabeçalho era enviado.
3. Qualquer erro de refresh, inclusive503 transitório, apagava o acesso em memória e devolviafalse. `api` ignorava essefalse e ainda enviava o POST financeiro sem uma renovação válida. O backend o recusa, mas o envio não deveria ocorrer.
4. Uma resposta200 de refresh sem access/datas válidos também podia limpar acesso e liberar a chamada seguinte. O bootstrap não transformava falha da espera de renovação em tela de erro/retry.

Essas condições foram reproduzidas antes da fonte:5novos casos falharam por espera infinita, perda indevida de acesso ou POST posterior, enquanto o caso preexistente de singleflight passou. Um sexto RED específico demonstrou resposta de refresh inválida sem rejeição. O primeiro ensaio do harness teve dependência DOM ausente; ela foi corrigida antes do RED válido e não foi contada como defeito do produto.

## Correção local

`criarRenovacao` mantém uma promessa por aba e aceita o LockManager/nome da conta. A espera pelo lock é cancelada após15s; sem `steal`, execução paralela ou fallback que contorne a fila. O timer de espera é retirado quando o lock é concedido. A exclusividade permanece até a operação terminar; o timeout de HTTP aborta sua própria requisição, não o trabalho da outra aba. Chaves continuam específicas por prefixo de tenant. Sem Web Locks, permanece o singleflight local anterior, sem inventar armazenamento de tokens para coordenar abas.

`requisitar` usa AbortController com45s incluindo fetch e leitura do corpo, e limpa o timer ao concluir/falhar. Um timeout de escrita informa que o resultado é incerto e manda conferir os dados antes de repetir. Não há retry automático de GET, refresh ou mutação. O botão de erro **Tentar novamente** é ação explícita que recarrega a página, sem reenviar a requisição de negócio anterior.

Refresh só limpa acesso em401. Timeout, rede,5xx ou resposta inválida preservam o access exclusivamente em memória e rejeitam o fluxo: isso não autoriza usar credencial expirada. Uma renovação recusada impede `api` de enviar a operação seguinte. O bootstrap trata a rejeição mostrando erro e retry, em vez de login falso ou preparação eterna. Nenhum novo cache/localStorage/sessionStorage de access foi introduzido.

## Prova determinística e seus limites

Os testes executam os corpos reais de `app.js` em contexto VM, retirando somente imports/exports e o disparo automático do bootstrap; dependências de DOM e concessão de locks são controladas. O helper `criarRenovacao` real é importado. Prazos são encurtados no contexto de teste. Não é teste de Chromium nativo nem prova do estado das abas da homologação.

O ensaio HTTP usa servidor loopback real e fetch real: cabeçalho sem fim de JSON e ausência de cabeçalho abortam; cada POST é recebido uma vez, sem reentrega automática. Outros casos conferem cancelamento da fila sem refresh tardio, manutenção da exclusividade de operação concedida, retry posterior, nomes distintos por conta, memória separada, preservação em503 e recusa401. Estado final não foi fabricado no stub do fluxo de app: ele resulta da implementação executada e é assertado no DOM controlado/contagem de chamadas.

## Verificação Node22.23.5

| Comando focal | Resultado |
|---|---|
| `node --test tests/renovacao-sessao.test.mjs tests/local.test.mjs tests/await-esquecido.test.mjs` |46/46, zero skips;9casos de renovação,29portões locais e8de await |
| `node --import=./tests/setup.mjs --test --test-concurrency=1 tests/sessao-tenant.test.mjs tests/logout-revogacao.test.mjs tests/auth-revogacao-concorrencia.test.mjs` |13/13, zero skips,38,78s; schemas sintéticos isolados no laboratório TLS |
| Sintaxe dos dois módulos e `git diff --check` |Passaram |

TAPs locais ignorados: `.vercel/renovacao-timeout-red-r3.tap`, `.vercel/renovacao-timeout-green-r3.tap` e `.vercel/renovacao-seguranca-r3.tap`. Nenhuma migração ou objeto remoto foi alterado pelos testes.

## Riscos concretos e continuação pelo coordenador

-45s é limite por requisição, não prazo total de abertura. A espera pelo lock e chamadas consecutivas podem somar. O limite também vale para upload/OCR/exportação; uma operação legitimamente demorada pode terminar no servidor após a UI abortar. Não aumentar prazos sem medição e contrato de hospedagem.
-Abortar HTTP não desfaz o efeito no servidor. Não fazer retry automático de POST; conservar as chaves de idempotência e conferir o resultado antes de repetição manual. Um refresh cujo servidor rotacionou o cookie mas cuja resposta se perdeu pode ainda exigir novo login; preservar memória não garante recuperar cookie perdido.
-Timers e pintura dependem de execução do navegador; aba suspensa pode adiar processamento. Não há promessa de15/45s de relógio de parede em contexto suspenso.
-A coordenação entre abas requer Web Locks; onde não existir, esta entrega não introduz polyfill nem propagação de credencial entre abas. O isolamento e a revogação continuam garantidos pelo servidor.
-O coordenador deve revisar/integrar o patch, executar a verificação global apropriada e repetir o fluxo hospedado com medição de rede/locks se o episódio persistir. Não alterar a evidência de performance da fonte anterior para atribuir ganhos a este patch ainda não publicado.

Contrato WebLocks consultado: [MDN request](https://developer.mozilla.org/en-US/docs/Web/API/LockManager/request) distingue cancelar pedido ainda enfileirado de interromper callback concedido; `steal` pode deixar o callback anterior em execução e foi evitado. Nenhum diagnóstico causal remoto foi inferido dessa documentação.
