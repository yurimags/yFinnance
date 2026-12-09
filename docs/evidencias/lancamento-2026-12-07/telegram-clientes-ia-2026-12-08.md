# Telegram, vínculo por cliente e IA — revisão de 08/12/2026

A revisão começou na worktree de lançamento em `b70424c`. A correção local é `cc0df427bf9ea40c9218c751a9705aad6fde0e30`. O alias Vercel de homologação resolveu para `dpl_2ZrRvPwZG5aB3LXL7KUJGSDgqyRH` READY, associado a `275ed4a` no manifesto. O alias de produção resolveu para `dpl_ADgHw6W1mtobLLrrzaQqhR9ifFg2` READY, revisão `5166078`. O circuito local usou Node 22.23.5 e PostgreSQL 17.6 TLS no banco sintético `127.0.0.1:55437/yf_lancamento_sintetico`. A Bot API e o provedor de IA foram simulados na fronteira de transporte. [Diário de lançamento](../../EXECUCAO-LANCAMENTO-2026-12-07.md)

## Conexão real do Telegram

- **Vercel de homologação.** O inventário do projeto retornou 35 nomes. Nenhum dos nomes era de Telegram, OpenRouter, NVIDIA ou Anthropic. A consulta desabilitou a descriptografia.
- **Netlify de homologação.** O painel retornou zero resultados nos filtros `TELEGRAM`, `OPENROUTER`, `NVIDIA` e `ANTHROPIC`. A consulta usou só o filtro de nome. [Painel da Netlify](https://app.netlify.com/projects/yfinnance-homologacao-20261207/configuration/env)
- **Vercel de produção.** Constam os nomes do usuário, token e segredo de webhook do bot no alvo Production. A última consulta registrada de `getMe` e `getWebhookInfo` é de 07/12/2026 às 10h45 de Brasília e encontrou o bot conhecido ligado à produção, sem fila ou erro naquele instante. A etapa 2 tem uma demonstração real anterior com um chat privado. A revisão atual verificou metadados e manteve esse bot e webhook preservados. [Consulta histórica do webhook](telegram-remoto.json) · [Circuito real anterior](../../ETAPA-2-IA-TELEGRAM.md#validação-no-chat-real-e-no-app)

O aceite real do candidato ainda requer um bot de homologação independente e dois chats privados autorizados para provar entrega e isolamento. A identidade do bot e o destino do webhook devem ser conferidos com o material no cofre, sem registrar credenciais. Os ensaios futuros devem usar clientes sintéticos e os status no Telegram e no app.

## Vínculo por cliente e isolamento

Há **um bot configurado por ambiente**, compartilhado entre clientes. Cada cliente usa seu schema financeiro e seu vínculo de chat privado. O registro guarda uma ligação por assinante e identifica o chat por HMAC. A restrição de unicidade impede que um chat seja associado a dois assinantes ao mesmo tempo. O caminho com resolvedor encaminha cada mensagem ao schema correspondente e verifica acesso. [Vínculo e roteamento](../../../src/dominio/telegram-vinculo.mjs) · [Restrição no registro](../../../src/migrations-pg/registro/005-telegram-vinculos.sql)

Na base, usar o convite de B no chat já vinculado a A foi recusado pelo banco, mas a mensagem genérica dizia que o chat havia sido vinculado. O novo teste falhou nessa confirmação. A correção informa que o chat tem um vínculo e explica a troca de conta. O mesmo convite de B permaneceu utilizável no chat de B. [Regressão com dois titulares](../../../tests/telegram-vinculo.test.mjs#L187)

No circuito corrigido, A e B receberam links para seus próprios subdomínios. O papel `yf_runtime` sem BYPASSRLS observou zero linhas na tabela financeira do outro titular nos dois sentidos. Um botão de A recebido em B não criou lançamento. Desvincular A manteve B vinculado e apto a receber novas prévias.

## Cadastro de lançamentos pelo Telegram

Os dois chats receberam uma prévia de texto cada. Antes de confirmar, ambos tinham zero lançamentos. O toque cruzado foi recusado sem efeito e o toque repetido de A não duplicou a despesa. O resultado gravado foi uma despesa de R$ 18,50 no schema e conta de A e uma despesa de R$ 27,40 no schema e conta de B.

Os testes da mesma frente exercitam reentrega de mensagens, confirmações concorrentes, foto de recibo, revisão manual de campos, fatura em PDF com texto e escaneado, anexos, revogação e recuperação depois de falha de banco. A fatura em lote passa pela conferência no app. As entregas externas e as mensagens visíveis no cliente Telegram da R9 ainda aguardam a prova real.

## OCR e modelos de IA

**OCR local executado de verdade.** Quatro imagens sintéticas produziram os 12 campos esperados, incluindo valor ausente quando ilegível. As leituras demoraram entre 446 e 555 ms. A campanha local também exercitou PDF com texto e PDF escaneado. O benchmark foi executado em processo sem chaves de IA e apontou credencial ausente nas 32 combinações externas.

**IA externa testada por simulação.** A habilitou o consentimento para o seu vínculo e a imagem foi enviada ao provedor simulado com modelo `:free`, saída estruturada, coleta negada e retenção zero exigidas. A resposta válida gerou uma prévia. Em nova imagem, o HTTP 429 do simulador preservou a prévia do OCR local. B manteve o consentimento desligado, passou pelo OCR e gerou zero pedidos ao modelo. As fotos mantiveram a confirmação pendente. [Configuração e resposta](../../../src/integracoes/ia-comprovantes.mjs) · [Fluxo de OCR](../../../src/dominio/comprovantes.mjs#L76)

A configuração de produção da Vercel lista os nomes das chaves de OpenRouter e NVIDIA, sem `YF_OPENROUTER_MODELO` e sem chave Anthropic no inventário. O caminho de comprovantes só disponibiliza a opção externa quando há chave e modelo `:free` explícito. NVIDIA aparece no benchmark, sem integração de runtime nessa rota. No ensaio autenticado de 03/12, houve respostas para amostras sintéticas fora da política exigida pela aplicação. As rotas experimentadas com retenção zero e coleta negada responderam 404. Esta rodada não executou inferência externa autenticada. [Histórico dos modelos](../../ETAPA-2-IA-TELEGRAM.md#ensaio-autenticado-de-03122026)

## Provas e reprodução

A campanha dirigida da base aprovou **87/87** testes em 80,13 s. O cenário de dois clientes ficou vermelho pela confirmação enganosa e passou após a correção. A suíte integral final isolada aprovou **1.399/1.399**, sem falhas, cancelamentos, pulos ou TODOs, em **424,71 s**. Os 380 arquivos de fonte, testes e configuração conferidos antes e depois ficaram iguais.

~~~powershell
$node = '.vercel/node22/node-v22.23.5-win-x64/node.exe'
$launcher = '.vercel/verificar-telegram-retomada-r9.mjs'
& $node $launcher '--test-name-pattern=Telegram de dois clientes' tests/telegram-vinculo.test.mjs
& $node '.vercel/executar-suite-telegram-ia-isolada.mjs'
~~~

O lançador confere os DSNs efetivos, identidade do banco e TLS antes de executar os testes. Os artefatos brutos estão em `.vercel/`.

| Arquivo local | SHA-256 |
| --- | --- |
| `telegram-retomada-r9-1796704211863.tap` · foco da base | `4d2d605c07503f6f1201a106c1815b14fe37e8b19ba98800d5b7a85004d1cf5c` |
| `telegram-retomada-r9-1796704410561.tap` · vermelho da confirmação | `8d1117d0629f3e037b1a8fdb718dc4ad310c966d30224583dabb9b5060a55a84` |
| `telegram-retomada-r9-1796704473576.tap` · verde de dois clientes | `44347d854b91853988c68c9fcf1149a745b65f7357a2dc27f4d6974687c79965` |
| `telegram-ocr-clientes-2026-12-08.jsonl` · OCR | `04f5256161d148f2a36785300a19ef73e2c1d3db0af8aa140bc352b9490f2e90` |
| `executar-suite-telegram-ia-isolada.mjs` · lançador | `7d7048ba1ee3277eeb3e8c2a442224478e339c285fffaaab326fd379a1e1243c` |
| `telegram-ia-r9-suite-fontes.txt` · inventário | `a8c1e2aee5f23af03874d1d9e1e6fdfec030bc00a8e68bcfa4509ea8996d0773` |
| `suite-telegram-ia-r9-1796704531019.tap` · integral | `4a35db6ab59974913b11f28bc1d7dd8ec76169e50b7b3d07ba75afc6fb8d9dc6` |

A rodada teve zero deploys, pushes, alterações de credenciais, envios reais ao Telegram e gastos. `C:\financas` manteve o HEAD e o status inicial. A pesquisa preexistente na worktree foi preservada.
