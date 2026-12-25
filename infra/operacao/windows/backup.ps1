param([switch]$Verificar,[switch]$Recuperar)
$ErrorActionPreference='Stop'
& "$PSScriptRoot/validar-pasta.ps1"
Set-StrictMode -Version Latest
$base=Join-Path $env:LOCALAPPDATA 'yFinnance/execucao-2026-12-07'
$pg=Join-Path $PSScriptRoot 'infra/operacao'
$script:etapa='iniciar'
$env:PATH="$PSScriptRoot\bin;$PSHOME;C:\Program Files\Docker\Docker\resources\bin;$env:SystemRoot\system32;$env:SystemRoot"
$env:DOCKER_CONTEXT='desktop-linux'
foreach($nome in @('DOCKER_HOST','DOCKER_TLS_VERIFY','DOCKER_CERT_PATH','NODE_OPTIONS','NODE_PATH','PGPASSWORD','PGSERVICE','PGOPTIONS','DATABASE_URL','DATABASE_URL_SESSAO')){[Environment]::SetEnvironmentVariable($nome,$null,'Process')}
function Registrar-Resultado([string]$nome,$r){
 $p=Join-Path $PSScriptRoot "$nome.json"
 $tmp=$p+'.'+[guid]::NewGuid().ToString('N')
 [IO.File]::WriteAllText($tmp,($r|ConvertTo-Json -Depth 8 -Compress),[Text.UTF8Encoding]::new($false))
 [IO.File]::Move($tmp,$p,$true)
}
function Conferir-Pacote([string]$pasta,[string]$id){
 if($pasta -notmatch '^resguardo-producao-[0-9]{8}-[0-9]{6}-[0-9a-f]{32}$'){throw 'nome'}
 $dir=Join-Path $base $pasta
 $acl=& "$PSHOME/pwsh.exe" -NoProfile -NonInteractive -File "$pg/restaurar-producao-offline.ps1" -ConferirAcl -Diretorio $dir
 if($LASTEXITCODE -ne 0 -or $acl -ne 'true'){throw 'acl'}
 $ix=Join-Path $dir 'pacote.json'
 $obj=Get-Content $ix -Raw|ConvertFrom-Json
 if($obj.id -ne $id -or $obj.formato -ne 'yf-prod-pacote-2' -or (($obj.arquivos.nome|Sort-Object) -join ',') -ne 'frota.yfbackup,manifesto.yfbackup,papeis.yfbackup'){throw 'indice'}
 $total=0
 foreach($arq in $obj.arquivos){
  $f=Get-Item -LiteralPath (Join-Path $dir $arq.nome)
  if($f.Length -ne $arq.bytes -or $f.Length -le 0 -or (Get-FileHash $f.FullName -Algorithm SHA256).Hash -ne $arq.sha256){throw 'hash'}
  $total+=$f.Length
 }
 [ordered]@{ok=$true;instante=[datetime]::UtcNow.ToString('o');pacote=$id;bytes=$total;destino=$pasta;arquivos=$obj.arquivos;indiceSha256=(Get-FileHash $ix -Algorithm SHA256).Hash.ToLowerInvariant()}
}
$lock=$null
$nome=if($Recuperar){'recuperacao'}elseif($Verificar){'verificacao'}else{'ultimo'}
try{
 $lock=[IO.File]::Open((Join-Path $PSScriptRoot 'operacao.lock'),'OpenOrCreate','ReadWrite','None')
 $script:etapa='espaco'
 if((Get-PSDrive C).Free -lt 5GB){throw 'espaco'}
 if(!$Verificar -or $Recuperar){
  $script:etapa='docker'
  $endpoint=& docker context inspect desktop-linux --format '{{.Endpoints.docker.Host}}' 2>$null
  if($LASTEXITCODE -ne 0 -or $endpoint -ne 'npipe:////./pipe/dockerDesktopLinuxEngine'){throw 'contexto'}
  & docker info --format '{{.ServerVersion}}' *> $null
  if($LASTEXITCODE -ne 0){& docker desktop start --timeout 120 *> $null; if($LASTEXITCODE -ne 0){throw 'desktop'}}
  & docker image inspect 'postgres@sha256:00bc86618629af00d2937fdc5a5d63db3ff8450acf52f0636ec813c7f4902929' *> $null
  if($LASTEXITCODE -ne 0){throw 'imagem'}
 }
 if($Verificar -or $Recuperar){
  $script:etapa='integridade'
  $last=Get-Content (Join-Path $PSScriptRoot 'ultimo.json') -Raw|ConvertFrom-Json
  if(!$last.ok){throw 'sem pacote'}
  $r=Conferir-Pacote $last.destino $last.pacote
  if($r.indiceSha256 -ne $last.indiceSha256){throw 'indice'}
  if($Recuperar){
   $script:etapa='recuperacao'
   $dados=& "$PSHOME/pwsh.exe" -NoProfile -NonInteractive -File "$pg/restaurar-producao-offline.ps1" -Diretorio (Join-Path $base $last.destino) -MaterialDpapi (Join-Path $env:LOCALAPPDATA 'yFinnance/etapa-1/producao/chaves-e-papeis.dpapi') 2>$null
   $code=$LASTEXITCODE
   $r=$dados|ConvertFrom-Json
   if(!$r.ok){$script:etapa=$r.etapa;throw 'falha'}
   if($code -ne 0 -or $r.pacote -ne $last.pacote -or $r.origemConsultada -or !$r.snapshotOriginalConferido -or !$r.manifestoAutenticado -or !$r.arquivosOriginaisPreservados -or !$r.limpeza.volumeNovoRemovido -or !$r.limpeza.containerNovoRemovido){throw 'restauracao'}
  }
 }else{
  $script:etapa='copiar'
  $inicio=[datetime]::UtcNow.AddSeconds(-2)
  $saida=& "$PSHOME/pwsh.exe" -NoProfile -NonInteractive -File "$pg/resguardar-producao.ps1" -Modo Copiar -Conexao pooler-sessao 2>$null
  if($LASTEXITCODE -ne 0){throw 'resguardo'}
  $c=$saida|ConvertFrom-Json
  if(!$c.manifestoCifrado -or !$c.resumosDoMesmoSnapshot -or $c.itensDadosToc -ne $c.tabelas){throw 'inventario'}
  $script:etapa='conferir'
  $locais=@(Get-ChildItem $base -Directory -Filter 'resguardo-producao-*' | Where-Object {$_.CreationTimeUtc -ge $inicio -and (Test-Path (Join-Path $_.FullName 'pacote.json')) -and (Get-Content (Join-Path $_.FullName 'pacote.json') -Raw|ConvertFrom-Json).id -eq $c.pacote})
  if($locais.Count -ne 1){throw 'id'}
  $r=Conferir-Pacote $locais[0].Name $c.pacote
  Registrar-Resultado 'ultimo-integro' $r
 }
 Registrar-Resultado $nome $r
 Write-Output "$nome ok"
}catch{
 if($null -ne $lock){Registrar-Resultado $nome @{ok=$false;instante=[datetime]::UtcNow.ToString('o');etapa=$script:etapa}}
 Write-Output "$nome falhou em $script:etapa"
 exit 1
}finally{if($null -ne $lock){$lock.Dispose()}}
