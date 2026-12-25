# Custódia das chaves em 25/12/2026

## Estado verificado

O operador gerou dois kits cifrados distintos a partir da revisão `bd39659`. Um preserva as versões das chaves de dados, a chave de índices e a CA necessária para verificar a conexão. O outro preserva a chave do diário. Nenhuma senha de conexão ou de papel de banco entrou nos kits. A autenticação de um operador em outro servidor deve ser provisionada separadamente.

Os kits usam o [formato portátil do projeto](../../../infra/operacao/recuperacao-portatil.mjs). Cada kit recebeu uma senha aleatória independente de 32 bytes, protegida localmente pelo DPAPI do perfil Windows. O diretório privado e seus arquivos permitem acesso apenas à conta do operador e a SYSTEM. A pasta com os lacres locais fica separada da pasta com os kits. Não houve envio desses arquivos ao repositório, ao destino das cópias de dados ou a terceiros.

A verificação reabriu os dois kits em processos distintos com Node 22.24.0, conferiu o material contra as origens locais e autenticou o manifesto cifrado do último [backup](backup.md). Não consultou o banco nem leu o conteúdo das tabelas. Os quatro ensaios negativos recusaram a recriação dos dois kits e a exportação de ambos ao próprio disco fixo. Os quatro arquivos cifrados permaneceram inalterados.

## Operação privada

No PowerShell 7 do perfil de operação, as verificações locais não imprimem valores secretos.

```powershell
$raiz = Join-Path $env:LOCALAPPDATA 'yFinnance/custodia-20261225'
& "$raiz/custodia.ps1" -Modo Verificar -Tipo banco
& "$raiz/custodia.ps1" -Modo Verificar -Tipo diario
```

O modo `Exportar` recebe `-Tipo banco` ou `-Tipo diario` e `-Destino` com um caminho novo terminado em `.yfkit` em pasta privada de mídia removível NTFS. Ele exige confirmação da frase via entrada protegida, cifra novamente o material com essa frase e verifica a reabertura do arquivo exportado. Use uma frase distinta para cada kit, guardada em cofre independente do disco, da cópia de dados e do perfil Windows. A frase nunca deve entrar na linha de comando, em logs ou em mensagens. Em rotações, preserve as versões necessárias para abrir cópias antigas.

## Limite da prova

A preparação local não protege sozinha contra perda do computador ou do perfil Windows. Não havia mídia removível ou cofre independente de recuperação designado e acessível nesta execução. O teste positivo de exportação, a reabertura em outro perfil e o ensaio com material externo continuam pendentes. A exportação da chave do diário não substitui a preservação independente do conteúdo do diário.
