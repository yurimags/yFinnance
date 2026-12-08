# Prontidão e controles de homologação de /api/estado — 08/12/2026

Revisão funcional analisada `1ee083de0b6984e48f9fc20f9deb318562156f82`. A worktree começou em `f2510c7`. A revisão publicada de referência é `275ed4ae2178fd7c7745fe115ede9a1d4497f91e`. A campanha desta rodada rodou em Node 22.23.5 e PostgreSQL 17.6 por TLS no banco sintético local. [Manifesto publicado R9](deploy-homologacao-r9.json) · [Suíte integral histórica](correcao-estado-concorrente-2026-12-08.md#suíte-integral-isolada)

## Parecer local

**Apto para ensaio controlado de homologação. Aceite hospedado pendente.** A revisão do diff desde `275ed4a` cobriu a classificação neutra de 404, a transação de leitura, o ciclo de exclusão e o savepoint de integridade. Não há alteração de migrations, configuração dos provedores, dependências, adaptadores ou frontend na comparação. As travas compartilham a chave do titular. A tentativa compartilhada é imediata e a conexão do runtime volta ao pool antes da espera de coordenação. O roteador confirma a ausência do registro antes de classificar relação ausente como 404. [Ciclo do titular](../../../src/core/ciclo-tenant.mjs#L16) · [Diagnóstico de integridade](../../../src/core/banco.mjs#L390) · [Roteador e classificação](../../../src/http/rotas.mjs#L559)

- **75/75 na rodada dirigida**, em 62,73 s, incluindo as duas ordens da exclusão, RLS, integridade e contratos dos adaptadores e do pacote Vercel. A suíte integral histórica de `1ee083d` passou 1.398/1.398 e o inventário de 380 arquivos foi reconferido por SHA-256.
- **1/1 entre processos Node independentes.** O handler com `yf_runtime` abriu o snapshot, `pg_locks` observou a espera do exclusivo no outro processo, a exclusão concluiu e o schema e o registro ficaram ausentes. O resultado do handler permaneceu íntegro. Ao final, nenhuma trava da fixture estava presente. O teste HTTP separado verifica o 404.
- **72/72 GETs locais de medição com HTTP 200**, 24 por condição. Com duas conexões aquecidas, o p95 do empréstimo no handler foi 0,15 / 28,09 / 85,34 ms para 1 / 3 / 8 pedidos simultâneos. Contaram-se 20 comandos por handler e um empréstimo de runtime sem contenção de ciclo. Com trava artificial, a espera do SQL de coordenação foi 238,77 ms e a fila do pool de coordenação em outro pedido foi 251,89 ms. As duas conexões do runtime ficaram livres. O titular de controle respondeu 200 em 37,85 ms e os dois leitores pendentes responderam 200 após a liberação. [Método e primeira amostra](correcao-estado-concorrente-2026-12-08.md#espera-no-pool)

**Ponto de atenção para o aceite.** O pool de coordenação tem uma conexão por processo. Uma exclusão que demora pode enfileirar outros trabalhos de coordenação da mesma instância mesmo com runtime livre. A revisão não reproduziu deadlock no candidato. A campanha hospedada deve observar fila de coordenação, espera da trava e efeito em outro titular. O `Server-Timing` atual expõe contexto, rota, reúso e identificador opaco de instância quando habilitado em homologação. A espera de pool hospedada ainda depende de coleta privada por fase. [Configuração dos pools](../../../src/core/conexao.mjs#L89) · [Instrumentação HTTP existente](../../../api/proxy.mjs#L499)

## Preflight para uma execução futura

1. Conferir no provedor a relação entre o deploy de preview e o SHA funcional, além dos hashes do pacote e da origem HTTPS. A mudança é de backend e os assets são iguais aos da R9. Usar os projetos de homologação já documentados, manter o alias publicado como referência e recusar redirecionamentos, destinos adicionais e prefixos de tenant fora do manifesto da rodada. [Identidades Vercel e Netlify](deploy-homologacao-r9.json)
2. Confirmar que o runtime e o provisionador apontam para o recurso Neon sintético `rapid-water-94447087` e banco `neondb`, com os respectivos endpoints, papéis esperados, CA e TLS válidos. Conferir limite de conexões vigente, gratuidade e saldo antes da carga. Manter a custódia e a ACL existentes. Usar a credencial de manutenção somente nas operações próprias de preparação autorizadas. [Identidade do banco e guarda](neon-homologacao-r3.md)
3. Preparar manifesto privado com aliases A/B e um titular descartável para cada ordem do DELETE por provedor. Confirmar registro, schema, titular, licença de teste, autoria das fixtures e ausência de vínculos Stripe. A e B devem ter contagens ou marcadores distintos e estáveis. Para excluir, usar só o titular descartável daquele caso e a confirmação normal da API. A e B permanecem como controles. [Precedente de separação](isolamento-http-hospedado-r3.md) · [Preparador de fixtures da R5](../../../infra/validar-api-hospedada-r5.mjs)
4. Registrar provedor, região observada, instância, SHA, tamanho dos pools, janela e limite de requisições da campanha. Executar primeiro a sequência de uma requisição por vez. Subir a concorrência somente após verificar a faixa anterior e a folga do plano gratuito. A referência R9 tem amostras de jornadas distintas para contexto frio e reutilizado. [Medição hospedada R9](latencia-netlify-retomada-r9.md)

## Controles da campanha

### GET /api/estado

- Com A e B autenticados, conferir 200, `Cache-Control` de dados protegidos, `banco.caminho=null`, formato do diagnóstico e estrutura de configuração, versão, migrations e contagens. Comparar a parte estável na mesma fixture. Relógio, inicialização, plataforma e tamanho físico do banco variam por execução. Compare marcadores apenas em memória.
- Em ambiente sintético controlado, confirmar um commit de escrita entre duas consultas SQL do mesmo GET. A resposta em voo mantém a marca e a contagem anteriores. O pedido seguinte vê as duas alterações juntas. Para atribuir a prova à transação, registrar que o commit ocorreu entre as consultas, por barreira e observação na fronteira do PostgreSQL. [Teste do snapshot](../../../tests/estado-transacao.test.mjs#L8)

### DELETE concorrente

- **Snapshot primeiro.** Confirmar `ShareLock` concedida e `ExclusiveLock` em espera para o mesmo titular. Liberar a barreira. Esperar GET 200 coerente, DELETE 200, GET posterior 404 neutro e ausência de schema e registro.
- **DELETE primeiro.** Confirmar a trava exclusiva ou a ordem da fila antes de iniciar o GET já autenticado. Observar que a espera de coordenação ocorre após devolver o runtime. Esperar DELETE 200 e GET em voo 404 com o mesmo corpo neutro de uma visita posterior. Revalidar A/B ativos e a ausência do descartável.
- Usar barreiras limitadas e coleta restrita à fixture. O replay no preview sem visibilidade determinística pode ser registrado como amostragem. A prova de ordenação exige a observação das travas no banco ou uma instância diagnóstica privada, além da sequência de HTTP. Se ocorrer timeout, confirmar o estado de schema e registro antes de qualquer nova tentativa. [Regressões HTTP de ambas as ordens](../../../tests/exclusao.test.mjs#L318)

### RLS

- Conferir ao nível HTTP `A → A` e `B → B` com resultados próprios. Trocar as sessões sintéticas e exigir 401 em ambas as direções no estado protegido. Os GETs legítimos seguintes devem continuar com os próprios resultados.
- Na mesma conexão/runtime da prova, verificar `current_user`, ausência de superusuário e BYPASSRLS, escopo correto, RLS ativa e leitura positiva da view e tabela física próprias. Usar o outro schema sintético como controle de zero linhas sob o mesmo escopo. Repetir nos dois sentidos e confirmar que o reúso de cliente preserva o resultado. Evidência HTTP comprova a fronteira de sessão. Evidência no PostgreSQL comprova a política de linhas. [Regressões de isolamento](../../../tests/isolamento.test.mjs)

### Integridade

- Conferir GET de estado 200, diagnóstico normal e migrations esperadas. Verificar também a rota de integridade com seu contrato próprio. Acompanhamento pós-falha deve retornar ao estado normal e deixar os clientes disponíveis.
- No laboratório ou em instância diagnóstica privada e descartável, repetir as duas falhas SQL do teste versionado. Uma falha intermediária deve devolver 500 genérico e `ROLLBACK`. Uma falha recuperável na última consulta deve devolver 200 com `integridade.ok=false`, problema de conectividade e etiqueta PostgreSQL `COMMIT`. Com conta existente, relação ausente continua 500 genérico. Reserve falhas induzidas a processos isolados e fixtures descartáveis. O preview normal recebe as leituras saudáveis e os testes da corrida autorizada. [Teste de falha](../../../tests/estado-transacao.test.mjs#L67) · [Controle 500 com conta presente](../../../tests/exclusao.test.mjs#L298)

### Espera no pool

- Repetir ondas de 1, 3 e até 8 GETs simultâneos, com até 24 amostras por faixa e provedor na configuração já conferida. Separar por região, identificador de instância, contexto novo/reutilizado e situação do ciclo. Comparar apenas estratos equivalentes. Registrar volume, status, p50/p95/máximo em milissegundos, conexão nova/reutilizada, contagem de comandos e pedidos que encontraram a fila ocupada.
- A coleta privada deve medir tempo até empréstimo para runtime e coordenação, abertura de conexão quando separável, duração da aquisição da trava compartilhada e comandos da rota. Correlacionar por ID opaco do pedido e fase. `pool.waitingCount` indica fila instantânea. O intervalo de `pool.connect()` inclui a espera e pode incluir abertura de cliente novo. `yf_rota` agrega trabalho de rota. Duração SQL vista pelo driver inclui o caminho entre runtime e banco. Marcar `ausente` quando a métrica direta faltar.
- Com a contenção prevista para um descartável, acompanhar o runtime ocioso durante o caminho de espera e o GET de A/B. Ao soltar a trava, conferir que os clientes voltaram aos pools e que todos os pedidos terminaram com os estados esperados. Comparar com `275ed4a` na mesma origem, fixture e condição quando houver rodada equivalente autorizada. Os números locais são referências de método, sem limiar hospedado derivado.
- Registrar SHA e versão do coletor. Qualquer pacote privado com instrumentação deve ser identificado separadamente. O diagnóstico mantém credenciais, consultas, parâmetros, cookies, tokens, IDs de banco e corpos completos fora das evidências.

## Registro e saída

Para cada linha da matriz, registrar provedor, origem conferida, identidade do deploy, SHA, cenário, aliases de fixture, ordinal da amostra, ID HTTP/instância opaco, status esperado/observado, afirmações booleanas e fases de tempo disponíveis. Na corrida, registrar ordem observada e estado final de schema e registro. Na falha, registrar SQLSTATE e etiqueta de transação, sem texto do driver. Na coleta de pool, anotar quando a fila de coordenação cresceu e quando esvaziou.

Encerrar a onda diante de 5xx inesperado, timeout, alerta de quota, perda de telemetria exigida pela etapa ou divergência de identidade/RLS. Capturar as provas e preservar o ambiente de referência. Confirmar a conclusão da exclusão ou a recuperação antes de repetir um caso. Uma passagem da saúde ou de assets mantém status próprio. O aceite precisa da matriz funcional, da observação da corrida, da prova de isolamento, da verificação de integridade e da medição por fase. Encerrar apenas as sessões do ensaio e limpar somente as fixtures autorizadas do manifesto.

## Reprodução no laboratório

A partir da worktree, usando o Node 22 e o lançador existente que confere os DSNs efetivos, a identidade do banco sintético e o TLS. Os comandos abaixo foram executados localmente.

~~~powershell
$node = '.vercel/node22/node-v22.23.5-win-x64/node.exe'
$launcher = '.vercel/verificar-telegram-retomada-r9.mjs'
& $node $launcher '--test-concurrency=2' tests/estado-transacao.test.mjs tests/exclusao.test.mjs tests/ciclo-tenant.test.mjs tests/isolamento.test.mjs tests/adaptador.test.mjs tests/netlify-adaptador.test.mjs tests/netlify-seguranca.test.mjs tests/vercel-pacote.test.mjs tests/vazamento-erro.test.mjs
& $node $launcher '--test-name-pattern=^HOMOLOGACAO:' '.vercel/revisao-r9-ciclo-entre-processos.test.mjs'
& $node $launcher '.vercel/revisao-homologacao-r9-pool.test.mjs'
~~~

| Artefato sob `.vercel/` | SHA-256 |
| --- | --- |
| `telegram-retomada-r9-1796701913660.tap` · rodada dirigida | `49fcf1ced5381bbe9c7f0a3ecadb170153e210081d798d9d7d8d6e2c122fd053` |
| `telegram-retomada-r9-1796702016703.tap` · dois processos | `f57fd5dfbc6053e42104a3728166a9fa5e4d5174ce28efe8121351863f3bf3f8` |
| `revisao-r9-ciclo-entre-processos.test.mjs` · prova local suplementar | `76777259387d5296f211273e74c2fde89183794a73089d723f4d44b48d3fd9cc` |
| `telegram-retomada-r9-1796702064156.tap` · medição | `48cddbe522659f98f9d40f9ea561d06c0ce4ee49eb002e05bcd6293515139aef` |
| `revisao-homologacao-r9-pool.test.mjs` · coletor | `1d8bbf409214f063707f7760ffb5fa57ef56cd6543153801ffcc242510a20f96` |
| `revisao-homologacao-r9-pool.json` · agregado | `c1b989db633ee8dd85180ad9d61e373e853926e0c5ad5f4c60c46b824adb0e64` |
| `suite-estado-r9-1796701321487.tap` · suíte integral histórica | `bf034918db2ea274c25067c468d7a04f33dbb331b4980e249d9e3b2b39440079` |

Produção, credenciais, `C:\financas` e a pesquisa de hospedagem preexistente foram preservados. A revisão teve zero chamadas de homologação, deploys, pushes e gastos. Telegram e backup mantêm os portões já documentados no diário.
