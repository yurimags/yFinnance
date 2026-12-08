# Latência HTTP da Netlify em homologação — retomada R9

A lentidão permaneceu no deploy R9 da Netlify. A abertura dos dados do Início levou **15,07 s** na Netlify e **1,33 s** na Vercel. A exportação levou **17,74 s** e **0,53 s**, respectivamente. Cada host respondeu a 23 pedidos do fluxo normal, com 22 HTTP 200, uma exportação 201 e logout 200 da sessão criada pelo ensaio.

## Alvo e método

- Fonte publicada 275ed4ae2178fd7c7745fe115ede9a1d4497f91e. A API pública da Netlify confirmou 6b1746a2273f9f370cf2bbdf, estado ready, commit R9 e vínculo ao domínio de homologação. O conector Vercel resolveu o host de homologação para dpl_2ZrRvPwZG5aB3LXL7KUJGSDgqyRH, estado READY, e confirmou o alias do deploy. HTML e app.js coincidiram com o manifesto R9 nos dois hosts. O HTML Netlify desta vez veio com o hash canônico do candidato, sem o comentário injetado na coleta anterior. O primeiro pré-voo interrompeu no HTML por exigir o hash da resposta anterior e encerrou antes do login. A guarda aplicada no ensaio confere o deploy pela API da Netlify e aceita as duas representações do HTML documentadas no manifesto. [Manifesto R9](deploy-homologacao-r9.json) · [API Netlify, site](https://api.netlify.com/api/v1/sites/e8c6834e-5a66-4738-958b-e9a2ce9551c6) · [API Netlify, deploy](https://api.netlify.com/api/v1/sites/e8c6834e-5a66-4738-958b-e9a2ce9551c6/deploys/6b1746a2273f9f370cf2bbdf)
- Uma sessão própria por host. A Netlify foi medida entre **07/12 22:10:44 e 22:12:13** e a Vercel em seguida, entre **22:12:13 e 22:12:18**, horário de Brasília. Usou-se a fixture sintética A já autorizada, com três contas e nove transações. Antes do login, a guarda conferiu projeto Neon de homologação, endpoint pooler, banco, papel de runtime e fixture sem vínculos Stripe. A exportação normal foi validada em memória como financas-export-v1, sem salvar o conteúdo. O único fan-out foi uma abertura real do Início, sete pedidos do leitor da R9. Os demais pedidos foram sequenciais. O ensaio se limitou aos dois hosts de homologação e ao banco sintético.
- Node 22.23.5, HTTPS direto por HTTP/1.1 com keep-alive. A coleta mediu os marcos locais de socket, DNS/TCP/TLS para conexões novas, envio, recepção dos cabeçalhos e fim do corpo. A espera é a diferença entre recepção dos cabeçalhos e o evento local de envio. O resíduo é essa espera descontados yf_ctx e yf_rota. O evento de envio mede a fronteira do cliente, sem sinal de quando o provedor recebeu os bytes. O resíduo reúne o caminho até o provedor e de volta ao cliente e as fases sem instrumentação, entre elas a possível ativação da instância e trabalho anterior ou posterior ao timer. [Instrumentação HTTP publicada](../../../api/proxy.mjs) · [Leitor do Início](../../../src/web/resumo-dados.js)

## Amostra HTTP

Valores em milissegundos. Cada célula com quatro números apresenta **tempo total / contexto / rota / resíduo**. Os controles estáticos apresentam tempo total e espera pós-envio. Os pedidos da tabela reutilizaram a conexão HTTPS após o GET inicial do HTML.

| Operação | Netlify | Vercel |
| --- | ---: | ---: |
| HTML inicial, conexão nova | 215,0 / 174,9 | 308,4 / 225,3 |
| app.js inicial, conexão reutilizada | 411,1 / 377,8 | 22,5 / 19,6 |
| Saúde inicial, contexto novo | 8.181,4 / 6.759,6 / 5,7 / 1.414,7 | 1.226,7 / 173,6 / 2,4 / 1.049,2 |
| Estado de autenticação, antes do login | 5.216,8 / 0 / 5.000,1 / 215,4 | 139,4 / 0 / 99,0 / 39,4 |
| Login | 3.017,1 / 0 / 2.855,2 / 159,1 | 152,9 / 0 / 113,8 / 37,4 |
| Contas, primeira leitura sequencial | 2.659,2 / 0 / 2.498,5 / 159,5 | 87,5 / 0 / 37,1 / 49,5 |
| Estado do painel, primeira leitura sequencial | 10.112,3 / 0,1 / 9.905,8 / 205,4 | 189,9 / 0 / 154,2 / 34,2 |
| Contas, segunda leitura sequencial | 2.678,8 / 0 / 2.513,2 / 164,8 | 111,7 / 0 / 75,3 / 35,6 |
| Estado do painel, segunda leitura sequencial | 10.197,9 / 0 / 10.038,7 / 158,5 | 334,6 / 0 / 297,7 / 36,2 |
| Exportação, HTTP 201 | 17.741,5 / 0 / 17.559,7 / 152,9 | 530,9 / 0 / 470,5 / 39,9 |
| Logout próprio | 2.797,8 / 0 / 2.637,3 / 159,7 | 116,3 / 0 / 79,6 / 36,0 |
| Saúde final, contexto reutilizado | 160,5 / 0 / 0,8 / 158,9 | 35,7 / 0 / 0,3 / 34,7 |
| app.js final, conexão reutilizada | 297,1 / 268,5 | 22,2 / 21,4 |

Na abertura do Início, seis conexões novas por host completaram TLS entre **38,4–45,3 ms** na Netlify e **36,4–41,5 ms** na Vercel, contados desde o início de cada pedido. A transferência dos sete corpos acrescentou no máximo **0,9 ms** e **0,7 ms**, respectivamente. Na exportação, a transferência depois dos cabeçalhos foi de **28,4 ms** e **20,1 ms**.

| Início, um carregamento por host | Netlify | Vercel |
| --- | ---: | ---: |
| Tempo do leitor | 15.070,9 ms | 1.329,3 ms |
| Pedidos com yf_reuso=0 | 6 de 7 | 3 de 7 |
| Identificadores de instância distintos | 7 | 4 |
| Contexto onde yf_reuso=0, intervalo | 6.788,9–7.166,2 ms | 175,1–260,3 ms |
| Rota onde yf_reuso=0, intervalo | 5.560,8–6.709,7 ms | 120,2–175,9 ms |
| Resíduo onde yf_reuso=0, intervalo | 1.292,9–1.589,0 ms | 759,0–846,8 ms |
| Requisição mais lenta e seu tempo | Orçamentos, 15.064,2 ms | Contas, 1.322,4 ms |

Promessa reutilizada significa que a instância já tinha a promessa do contexto no início desse pedido. O campo por si só não informa se ela já estava resolvida, se havia pool disponível ou se o tenant já tinha sido preparado. Os sete pedidos do Início formam um caminho paralelo. O último pedido a concluir aproxima o tempo do leitor.

### Rastros de correlação

O painel **Cloud compute → Functions → yfinnance** mostrou as durações da função no deploy ativo de homologação. Horário local, ordem e duração de rota permitem a correlação abaixo. O identificador curto do relatório da função é registrado à parte do identificador HTTP.

| Netlify, pedido | Início UTC em 08/12 | x-nf-request-id | Relatório da função |
| --- | --- | --- | --- |
| Saúde inicial | 01:10:46.626 | 01M99K80VFZYF9K678JAE53MWC | 23651afe · 7.127,63 ms |
| Estado do painel, primeira leitura | 01:11:08.336 | 01M99K8P1Y6WED446NJKHVPJA5 | e770d5ef · 9.911,56 ms |
| Exportação | 01:11:52.330 | 01M99KA10T82KMXNMGFHABGMDV | d2eaa133 · 17.566,11 ms |
| Logout próprio | 01:12:10.073 | 01M99KAJB9Y7BRJ5WKR4JWPWXZ | 1c1aee36 · 2.643,38 ms |
| Saúde final | 01:12:12.872 | 01M99KAN2SDMD1Y4BKPJWJAZCK | 7bb33dfe · 5,78 ms |

Na saúde inicial, 1.052,4 ms da espera pós-envio excederam a duração reportada pela função. Na exportação esse intervalo foi de 146,5 ms. A comparação combina medição do cliente e duração do runtime e não localiza os pontos de espera dentro da rede do provedor.

Na Vercel, a exportação começou às 01:12:17.967 UTC com x-vercel-id gru1::gru1::g4rjp-1796692338753-ff629e2577ac. Orçamentos, o pedido limitante da Netlify, teve x-nf-request-id 01M99K93557P3VM2F8MERYAWMR. [Log da função Netlify](https://app.netlify.com/projects/yfinnance-homologacao-20261207/functions/yfinnance) · [Interpretação de x-vercel-id](https://vercel.com/blog/life-of-a-vercel-request-navigating-the-edge-network)

## Comparação com R7 e com o navegador R9

| Medição | Netlify | Vercel |
| --- | ---: | ---: |
| R7, Início na primeira e segunda abertura HTTP | 14.842 / 7.390 ms | 1.276 / 1.135 ms |
| R7, exportação com contexto reutilizado | 17.610 ms, rota 17.389,3 ms | 379 ms, rota 309,8 ms |
| R9, navegador, login até entrada pronta | 46.683 ms | 3.174 ms |
| R9, navegador, retorno ao Início até painel montado | 17.624 / 10.954 ms | 631 / 335 ms |
| R9, navegador, feedback nesses dois retornos | 5 / 2 ms | 5 / 2 ms |
| R9, navegador, nova aba renovada | 31.059 ms | 1.685 ms |

No Chromium R9 houve 69 respostas por host, com 66 HTTP 200, dois 401 esperados e um 404 esperado da fixture excluída. Entre respostas 200, a Netlify registrou oito contextos com yf_reuso=0, em 6.718,3–7.527,0 ms, e a Vercel seis, em 129–272,4 ms. R7 e R9 usaram sequências HTTP diferentes. Os tempos do navegador incluem interface, requisições auxiliares e fluxo de sessão, enquanto o leitor HTTP mede apenas os dados do Início. [Ensaio R7](inicio-hospedado-r7.md) · [Chromium hospedado R9](navegador-hospedado-r9.json)

O R6 registrou HTTP 504 durante o Início e até quatro processos à espera da trava de ciclo do tenant. No R7, o monitor observou até três ShareLocks concedidos em paralelo, nenhum processo em espera nas amostras e ExclusiveLock para exportar. A retomada R9 não coletou pg_locks. Os HTTP 200/201 desta sessão não confirmam ausência de espera por lock em outros acessos. [Ensaio R6](inicio-hospedado-r6.md) · [Locks R7](inicio-hospedado-r7-netlify.json)

## Atribuição e limites

1. **Montagem do contexto.** Na primeira saúde da Netlify, 6,76 s foram consumidos antes da rota, cujo corpo retornou em 5,7 ms. O custo de montagem reapareceu em seis pedidos paralelos do Início. A saúde final ficou em 160,5 ms com contexto reutilizado. A instrumentação começa dentro do proxy e não mede separadamente a ativação do runtime nem as etapas internas da montagem.
2. **Duração persistente na rota.** As duas leituras sequenciais de estado na Netlify tiveram 9,91–10,04 s na rota apesar do contexto reutilizado. Na exportação, **17.559,7 de 17.741,5 ms** ficaram na rota, e a função registrou duração praticamente igual. Isso posiciona a maior parte da diferença dentro do intervalo do código da função. Tanto estado como exportação incluem autorização e acesso ao banco, além do trabalho próprio da rota. [Roteador publicado](../../../src/http/rotas.mjs) · [Exportação e ciclo do tenant](../../../src/dominio/exportacao-protegida.mjs)
3. **Região e multiplicação de viagens ao banco.** Em **Cloud compute → Functions → Region**, o projeto Netlify mostrou **CMH (Ohio, US East)** e a interface ofereceu **Upgrade to customize region**. O código publicado não define override. A API do site e do deploy omitiu a região, e a API de listagem da função exige autenticação. Na Vercel, os metadados do deploy e vercel.json indicaram **gru1**, coerente com x-vercel-id gru1::gru1 nas APIs amostradas. O pooler do Neon sintético está em **sa-east-1**, São Paulo. Conexões inter-regionais são uma explicação plausível para parte do custo interno, especialmente em chamadas sequenciais. R5 documentou três leituras independentes em auth/estado e cinco comandos por operação protegida isolada. O código R9 ainda configura escopo e, com cifra habilitada, instala as chaves no início da transação. O ensaio não mediu RTT do runtime ao Neon, espera de pool, DNS/TLS para o banco, tempo SQL, preparação por tenant ou contenção separadamente. A posição geográfica e a duração da rota não quantificam a contribuição individual desses fatores. [Região no painel Netlify](https://app.netlify.com/projects/yfinnance-homologacao-20261207/functions) · [Regiões Netlify](https://docs.netlify.com/build/functions/configuration/#region) · [Regiões Vercel](https://vercel.com/docs/regions) · [Neon de homologação](neon-homologacao-r3.md) · [Instrumentação R5](performance-hospedada-r5.md) · [Transações com escopo](../../../src/core/banco.mjs)
4. **Sensibilidade observada em PostgreSQL local.** O controle com TLS e instância única mediu 75 comandos em /estado, com tempos de 100–143 ms. A introdução de 25 ms por comando no cliente elevou a faixa a 2.336–2.395 ms. Em /contas, com 15 comandos, a mesma intervenção elevou a faixa de 20–26 ms para 464–487 ms. /api/saude fez zero comandos. As amostras em instância única não passam pelo registro e ciclo de tenant do hospedado, e o atraso foi experimental. [Perfil local PostgreSQL](perfil-postgres-retomada-r9.md)
5. **Confirmação causal ainda possível.** Para separar ou quantificar as parcelas, o próximo controle seria medir abertura da conexão e espera do pool, fazer um ping SQL autorizado no mesmo runtime e medir contagem e soma dos comandos por fase, sem registrar SQL, parâmetros ou credenciais. Um A/B de região teria de usar o mesmo código, configuração e fluxo com contexto reutilizado nos dois braços e dependeria de disponibilidade autorizada no plano. Esta retomada manteve a configuração atual do provedor. O volume é de uma sessão por host e não estima p95, disponibilidade ou desempenho comercial.

## Reprodução local e trilhas

Executar da raiz da worktree, mantendo o manifesto R9, os arquivos privados já autorizados e a conferência do alias Vercel antes do login. O script confere o deploy público da Netlify antes de usar a fixture. Ele usa os dois hosts permitidos de homologação e a conexão sintética guardada, recebe HTTP sem seguir redirecionamentos e registra metadados de tempo, com IDs de requisição, sem persistir respostas autenticadas.

~~~powershell
$exe = '.vercel/node22/node-v22.23.5-win-x64/node.exe'
& $exe --check .vercel/inicio-r9-retomada.mjs
& $exe .vercel/inicio-r9-retomada.mjs netlify
& $exe .vercel/inicio-r9-retomada.mjs vercel
~~~

- .vercel/inicio-r9-retomada.mjs · SHA-256 1771d729aafc76d93de07e4b005e793fce0d60fe0beb48e58a44960c36fb4115
- .vercel/latencia-netlify-retomada-r9-netlify.json · SHA-256 5f86eef1d1601691ad82423df3a15da0e12c3dbadf2d4800c0cf030b5fdfa091
- .vercel/latencia-netlify-retomada-r9-vercel.json · SHA-256 062f530c59709a16efd90c20eaa3dd3dfc5b25b722d916878f62789fb5fe5e57

O comando substitui apenas o resultado ignorado do provedor selecionado. A cópia privada .vercel/inicio-r7-modelo-retomada-r9.mjs preserva o ponto de partida. Os arquivos rastreados da R7 mantêm a prova original.
