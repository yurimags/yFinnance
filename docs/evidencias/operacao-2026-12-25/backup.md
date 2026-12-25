# Backup cifrado e recuperação de 25/12/2026

## Cópia de produção

A tarefa local `yFinnance-Backup` foi disparada pelo Agendador do Windows. Terminou com código 0 em 25/12 às 16h24 UTC. A conexão usou o projeto de produção esperado, pooler em modo sessão, TLS com CA validada e PostgreSQL 17.6 em transação de leitura. Não houve alteração de produção nem transferência para outro provedor.

| Verificação | Resultado |
| --- | --- |
| Formato | `yf-prod-pacote-2`, com frota, papéis sem senhas e manifesto cifrados |
| Inventário | 131 tabelas verificadas |
| Tamanho dos três arquivos | 3.023.826 bytes |

A rotina usa Node 22.24.0 e a imagem PostgreSQL 17.6 por digest já presente no Docker Desktop. Exige autorização da conta Windows local, uma pasta nova privada para cada cópia e pelo menos 5 GiB livres. Confere ACL, tamanho e hash dos três arquivos. Grava o resultado por substituição atômica e preserva as cópias anteriores. O bloqueio exclusivo impede executar cópia e recuperação juntas.

## Falha identificada e corrigida

A primeira prova offline recusou o catálogo restaurado. O diagnóstico comparou os metadados e encontrou duas relações com a ordem das permissões trocada após os comandos GRANT. Titulares, permissões, concedentes e demais atributos coincidiam. Nenhum valor de cliente foi usado na evidência.

O [gerador do pacote](../../../infra/operacao/pacote-producao.mjs) passou a ordenar somente as entradas de cada ACL antes de calcular o resumo autenticado. O [restaurador](../../../infra/operacao/restaurar-producao-offline.mjs) continua aceitando o resumo anterior quando a ordem original é reproduzida fielmente. A mudança preserva permissões duplicadas, titulares, concedentes, privilégios, opção de concessão e a distinção entre ACL nula e vazia. A regressão local em [operacao-portatil.test.mjs](../../../tests/operacao-portatil.test.mjs) passou 34 de 34 testes, sem saltos. Uma nova cópia foi feita para validar a correção.

## Restauração offline do mesmo pacote

A tarefa `yFinnance-Recuperacao` terminou com código 0 às 16h24 UTC. O ensaio durou 45,7 segundos. A imagem PostgreSQL 17.6 rodou sem rede, portas publicadas, bind do host ou logs do contêiner. O restaurador não consultou a origem. Conferiu o manifesto autenticado e os resumos do snapshot que gerou a cópia. O teste confirmou a integridade das linhas físicas e das linhas autenticadas nas views cifradas, além da negação por escopo incorreto nas 131 tabelas. Esta execução não exercitou cálculos com saldos e faturas não vazios.

O contêiner de preparo, o de recuperação e o volume de teste foram removidos. Os arquivos originais permaneceram intactos. Não houve restauração sobre um banco ativo.

## Operação e limites

A agenda local prevê cópia diária às 9h e restauração de ensaio aos sábados às 11h, no horário do Windows. A execução depende da máquina e da sessão do titular. O agendador tenta iniciar tarefas atrasadas quando possível. O teste de hoje foi disparado pelo agendador e não comprova continuidade futura.

O executor privado fica em `%LOCALAPPDATA%\yFinnance\operacao-20261225`. As opções `-Verificar` e `-Recuperar` de `backup.ps1` conferem a integridade ou ensaiam a recuperação da última execução bem-sucedida quando o recibo atual está válido. O relatório `ultimo.json` registra o estado da última tentativa de cópia. Em caso de falha, `ultimo-integro.json` mantém a referência da cópia anterior. O recibo do ensaio é `recuperacao.json`.

A proteção atual é local. O único volume de usuário visível é C: e o material de recuperação depende do perfil Windows via DPAPI. Nenhum pacote contendo dados de clientes foi enviado a outro provedor. A reserva independente de arquivos e chaves, a política de retenção e o diário externo de exclusões continuam pendentes. Antes de liberar uma restauração real, seguir [o procedimento de recuperação](../../OPERACAO-RECUPERACAO.md) e [a reconciliação de exclusões](../prd-google-windows-2026-12-16/recuperacao-privacidade.md).
