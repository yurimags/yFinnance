$ErrorActionPreference='Stop'
& "$PSScriptRoot/validar-pasta.ps1"
$base=$PSScriptRoot
$r=Get-Content "$base/ultimo.json" -Raw|ConvertFrom-Json
$test=Get-Content "$base/recuperacao.json" -Raw|ConvertFrom-Json
if($r.destino -notmatch '^resguardo-producao-[0-9]{8}-[0-9]{6}-[0-9a-f]{32}$'){throw 'Destino'}
if(!$r.ok -or !$test.ok -or $test.pacote -ne $r.pacote -or !$test.snapshotOriginalConferido -or $test.origemConsultada){throw 'Prova insuficiente'}
& "$base/runtime/pwsh.exe" -NoProfile -File "$base/backup.ps1" -Verificar | Out-Null
if($LASTEXITCODE){throw 'Integridade'}
$prova=Get-Content "$base/verificacao.json" -Raw|ConvertFrom-Json
if(!$prova.ok -or $prova.pacote -ne $r.pacote -or $prova.indiceSha256 -ne $r.indiceSha256 -or $prova.destino -ne $r.destino){throw 'Copia divergente'}
$dir=Join-Path "$env:LOCALAPPDATA/yFinnance/execucao-2026-12-07" $r.destino
$nome="yf-"+([datetimeoffset]$r.instante).UtcDateTime.ToString("yyyyMMdd-HHmmss")+".zip"
$dest=Join-Path $base $nome
if(!(Test-Path $dest)){
$zip=[IO.Compression.ZipFile]::Open($dest,'Create')
try{foreach($n in @('manifesto.yfbackup','papeis.yfbackup','frota.yfbackup','pacote.json')){
 [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,(Join-Path $dir $n),$n)|Out-Null
}}finally{$zip.Dispose()}}
$zip=[IO.Compression.ZipFile]::OpenRead($dest)
try{
 if($zip.Entries.Count -ne 4){throw 'Quantidade'}
 foreach($n in @('manifesto.yfbackup','papeis.yfbackup','frota.yfbackup','pacote.json')){$stream=$zip.GetEntry($n).Open()
 $esperado=if($n -eq 'pacote.json'){$prova.indiceSha256}else{($prova.arquivos|Where-Object nome -eq $n).sha256}
 try{if((Get-FileHash -InputStream $stream).Hash -ne $esperado){throw 'Divergencia'}}finally{$stream.Dispose()}}
}finally{$zip.Dispose()}
[pscustomobject]@{arquivo=$nome;bytes=(Get-Item $dest).Length;sha256=(Get-FileHash $dest).Hash}
