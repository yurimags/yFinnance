# Backup e recuperação na retomada R9

Em 07/12/2026 às 22h09 de Brasília, a verificação de capacidade usou Node 22.23.5 e o código-base `f088c267a927f8a545aa4f6304de79d8376c736b` no worktree de lançamento. Dois pacotes sintéticos completaram a cifra, a reabertura autenticada e a verificação independente por recibo. O modelo de upload aprovou o menor e recusou o maior. [Runbook](../../OPERACAO-RECUPERACAO.md).

## Destino privado

A consulta somente leitura de metadados do GitHub para `yurimags/yFinnance-operacao` retornou **404**. Uma consulta `git ls-remote` sem login interativo também retornou `Repository not found`. A resposta permite concluir que o conector atual não demonstrou acesso ao destino dedicado. Os registros anteriores identificam Drive pessoal e OneDrive Personal como candidatos. Para ambos continuam pendentes a indicação pelo titular como destino de backup, a capacidade livre e a prova de cópia privada remota. [Inventário e limites anteriores](destino-resguardo-gratuito-r4.md), [ações do titular](acoes-minimas-titular-r7.md).

## Capacidade do modelo de upload

O ensaio injetou bytes aleatórios com prefixo `PGDMP` e uma instrução de papel sintética em `executarRotina`. O coletor substituto retornou os buffers da memória em duas chamadas. A URL sintética passada à guarda correspondia a `127.0.0.1:55437/yf_lancamento_sintetico`. O ensaio de capacidade não abriu conexão, usou somente chaves efêmeras e executou em Bash o bloco versionado que chama `conferir`, mede com `du -sb` e exige até 41.943.040 bytes. O subprocesso recebeu o alvo e os verificadores públicos em seu JSON. [Modelo do produtor](../../../infra/operacao/modelos/backup-privado.yml.example), [executor](../../../infra/operacao/rotina-backup.mjs).

| Caso sintético | Bytes nativos injetados | Bytes cifrados da frota | Bytes medidos no diretório | Recibo e hashes | Saída do bloco |
| --- | ---: | ---: | ---: | --- | ---: |
| Abaixo do teto | 23.068.672 | 41.011.313 | 41.012.270 | Válidos | 0 |
| Escala da cópia R5 | 44.354.284 | 78.852.401 | 78.853.358 | Válidos | 1 |

O arquivo de frota sintético ficou 340 bytes acima do tamanho registrado para a frota real. O resultado local mede a barreira anterior à etapa de upload. O ensaio não executou GitHub Actions, ZIP, `pg_dump` ou restauração de banco. O pacote v2 real inclui o manifesto cifrado e o índice. Sua geração e recuperação sem origem têm prova anterior própria. [Recuperação R5](recuperacao-real-r5.md).

## Sentinela

Com metadados injetados em memória, a sentinela aceitou 41.943.041 bytes e 44.040.192 bytes, recusou 44.040.193 bytes e 78.853.358 bytes com motivo `artifact` e distinguiu `ausente` de `falha`. O produtor mede até 40 MiB no diretório antes do upload; a sentinela aplica 42 MiB no tamanho informado para o artifact. As entradas representam medições diferentes. O ensaio comprova a avaliação local de cada limite e de falta de execução. Monitor independente e recebimento por um operador permanecem pendentes. [Sentinela](../../../infra/operacao/sentinela-actions.mjs), [prova histórica de rotina sintética](backup-recorrente.md).

## Janela e sobreposição

Os três envelopes do R5 somam **78.981.422 bytes por cópia**, a partir dos metadados registrados. A tabela usa um teto hipotético de **500 MiB**, uma cópia por dia e um pico de **uma cópia a mais**, se a nova chegar antes da expiração da antiga. Exclui índice, empacotamento, crescimento e consumo compartilhado. Os valores são mínimos aritméticos e não medem quota disponível nem aprovam prazo. [Origem dos tamanhos](recuperacao-real-r5.json).

| Dias | Mínimo sem sobreposição, bytes | Mínimo no pico, bytes | Saldo no pico a 500 MiB, bytes |
| ---: | ---: | ---: | ---: |
| 3 | 236.944.266 | 315.925.688 | 208.362.312 |
| 4 | 315.925.688 | 394.907.110 | 129.380.890 |
| 5 | 394.907.110 | 473.888.532 | 50.399.468 |
| 6 | 473.888.532 | 552.869.954 | −28.581.954 |
| 7 | 552.869.954 | 631.851.376 | −107.563.376 |
| 30 | 2.369.442.660 | 2.448.424.082 | −1.924.136.082 |

Seis cópias totalizam 473.888.532 bytes. Com a sobreposição de uma nova, o pico excede a referência em 28.581.954 bytes, mesmo sem outros consumos. Sete cópias já excedem a referência antes da sobreposição. Encurtar a janela também deixaria a barreira individual de 40 MiB em vigor.

## Reprodução e verificação

Na raiz do mesmo worktree, os comandos usam o Node já preparado. O harness de capacidade, o JSON sanitizado e o TAP do filtro estão em `.vercel/backup-retomada-r9/`, ignorado pelo Git. O harness removeu a pasta efêmera que continha os arquivos cifrados após conferir o caminho real.

```powershell
$node = '.vercel/node22/node-v22.23.5-win-x64/node.exe'
& $node --check '.vercel/backup-retomada-r9/capacidade.mjs'
& $node '.vercel/backup-retomada-r9/capacidade.mjs'
& $node --disable-warning=ExperimentalWarning --test '--test-skip-pattern=^CLI de backup' tests/operacao-portatil.test.mjs
```

A execução de capacidade e sintaxe saiu com código 0. A regressão filtrada passou **32 de 32**, com o caso que lança a CLI separado por filtro. A primeira invocação do filtro executou também esse caso e passou 33 de 33. Ele fixa uma URL fictícia e exige a saída por ausência de chaves antes de qualquer conexão. A verificação posterior dos alvos confirmou dois DSNs no `.env` do worktree, ambos no laboratório indicado, e nenhum DSN no ambiente. O ensaio principal usou somente o coletor em memória.

Esta rodada fez uma consulta de metadados do repositório. Produção e seus resguardos não foram acessados. Nenhuma fonte do aplicativo, modelo, agendamento, retenção, custódia, chave, permissão ou canal externo foi alterado. Nenhum artefato foi enviado e não houve contratação.

## Ação mínima pendente

O titular deve indicar um destino privado que já possa usar sem custo e definir a janela pretendida. Com espaço livre e bloqueio de excedente conferidos na conta escolhida, o próximo ensaio é a ida e volta de um pacote **sintético** dessa escala, com privacidade e SHA-256 verificados. A operação real ainda depende de custódia externa ao perfil Windows, monitor de ausência independente, recebimento de alerta e duas execuções recorrentes comprovadas. A reconciliação de exclusões posteriores ao snapshot exige fonte autorizada e prova offline próprias. [Runbook](../../OPERACAO-RECUPERACAO.md), [portões da R9](matriz-funcional-r9.md).
