param([switch]$Ensaio)
$ErrorActionPreference = 'Stop'
& "$PSScriptRoot/validar-pasta.ps1"
$env:NODE_OPTIONS=$null
$env:NODE_PATH=$null
$agora=[datetime]::UtcNow
function Enviar-AvisoLocal([string]$Texto) {
  $app=(Get-StartApps | Where-Object AppID -like '*WindowsPowerShell*v1.0*powershell.exe' | Select-Object -First 1 -ExpandProperty AppID)
  if(!$app){throw 'Aplicativo de notificacao ausente'}
  $null=[Windows.UI.Notifications.ToastNotification,Windows.UI.Notifications,ContentType=WindowsRuntime]
  $null=[Windows.UI.Notifications.ToastNotifier,Windows.UI.Notifications,ContentType=WindowsRuntime]
  $xml=New-Object 'Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType=WindowsRuntime'
  $xml.LoadXml('<toast><visual><binding template="ToastGeneric"><text>yFinnance</text><text>'+[Security.SecurityElement]::Escape($Texto)+'</text></binding></visual><audio silent="true"/></toast>')
  $toast=[Windows.UI.Notifications.ToastNotification]::new($xml)
  $toast.Tag=[guid]::NewGuid().ToString('N').Substring(0,16)
  $notifier=[Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime]::CreateToastNotifier($app)
  $notifier.Show($toast)
  Start-Sleep -Milliseconds 900
  $null=[Windows.UI.Notifications.ToastNotificationHistory,Windows.UI.Notifications,ContentType=WindowsRuntime]
  $historico=[Windows.UI.Notifications.ToastNotificationManager]::History.GetHistory($app)
  return [bool]($historico|Where-Object Tag -eq $toast.Tag)
}
if($Ensaio){
  $entregue=Enviar-AvisoLocal 'Teste do monitor local concluido. Nenhuma acao necessaria.'
  Write-Output "Alerta no historico: $entregue"
  if(!$entregue){exit 1}
  exit 0
}
$falhas=@()
$web=$null
try {
  $raw=& "$PSScriptRoot/bin/node.exe" "$PSScriptRoot/infra/operacao/monitorar-publico.mjs" 2>$null
  $web=$raw|ConvertFrom-Json
  if($web.Count -ne 2){throw 'monitor'}
  foreach($envName in @('hml','prd')){
    if(!($web|Where-Object { $_.ambiente -eq $envName -and $_.ok -eq $true })){ $falhas+=$envName }
  }
} catch { $falhas+='monitor web' }
foreach($tipo in @('Backup','Recuperacao')){
  try {
    if((Get-ScheduledTask -TaskName "yFinnance-$tipo").State -eq "Disabled"){throw "desativada"}
    $tarefa=Get-ScheduledTaskInfo -TaskName "yFinnance-$tipo"
    if($tarefa.LastTaskResult -notin @(0,267009)){throw 'tarefa'}
    $arquivo=if($tipo -eq 'Backup'){'ultimo'}else{'recuperacao'}
    $r=Get-Content "$PSScriptRoot/$arquivo.json" -Raw | ConvertFrom-Json
    $limite=if($tipo -eq 'Backup'){30}else{192}
    $idade=($agora-([datetimeoffset]::Parse($r.instante)).UtcDateTime).TotalHours
    if($r.ok -ne $true -or $idade -gt $limite -or $idade -lt -0.1){throw 'recibo'}
    if($tipo -eq 'Backup'){
      if($r.destino -notmatch '^resguardo-producao-\d{8}-\d{6}-[a-f0-9]{32}$'){throw 'pasta'}
      $dir=Join-Path "$env:LOCALAPPDATA/yFinnance/execucao-2026-12-07" $r.destino
      if((Get-FileHash -LiteralPath "$dir/pacote.json" -Algorithm SHA256).Hash -ne $r.indiceSha256){throw 'indice'}
      if((($r.arquivos.nome|Sort-Object) -join ',') -ne 'frota.yfbackup,manifesto.yfbackup,papeis.yfbackup'){throw 'inventario'}
      foreach($a in $r.arquivos){
        if((Get-FileHash -LiteralPath (Join-Path $dir $a.nome) -Algorithm SHA256).Hash -ne $a.sha256){throw 'pacote'}
      }
    }elseif(!$r.snapshotOriginalConferido -or $r.origemConsultada -or !$r.manifestoAutenticado){throw 'prova'}
  }catch{$falhas+=$tipo}
}
# O recibo usa o corte da origem. A hora de leitura do arquivo nao renova o prazo.
foreach($ambiente in @('hml','prd')){
  try{
    $nome="yFinnance-Diario-$ambiente"
    $info=Get-ScheduledTaskInfo -TaskName $nome
    if((Get-ScheduledTask -TaskName $nome).State -eq 'Disabled' -or $info.LastTaskResult -notin @(0,267009)){throw 'agenda'}
    $pasta=Join-Path $env:LOCALAPPDATA "yFinnance/diario-20261225/$ambiente"
    $recibo=Get-Content "$pasta/ultimo.json" -Raw | ConvertFrom-Json
    $prazo=if($ambiente -eq 'prd'){45}else{420}
    $idade=($agora-([datetimeoffset]::Parse($recibo.instante)).UtcDateTime).TotalMinutes
    if($recibo.ok -ne $true -or $recibo.ambiente -ne $ambiente -or $recibo.cursor -notmatch '^[0-9]+$' -or
      $idade -lt -1 -or $idade -gt $prazo -or (Get-Item "$pasta/atual.yfdiario").Length -le 0 -or
      !(Test-Path -LiteralPath "$pasta/eventos-$($recibo.cursor).yfdiario" -PathType Leaf)){throw 'diario'}
    if($ambiente -eq 'prd'){
      try{
        $copia=Get-Content "$pasta/externo.json" -Raw|ConvertFrom-Json
        $quando=([datetimeoffset]::Parse($copia.instante)).UtcDateTime
        $arquivo=Join-Path $pasta "eventos-$($recibo.cursor).yfdiario"
        if($quando -gt $agora.AddMinutes(1) -or $copia.sha256 -notmatch '^[a-f0-9]{64}$' -or
          (Get-FileHash -LiteralPath $arquivo -Algorithm SHA256).Hash -ne $copia.sha256){throw 'integridade'}
        if(!$copia.comparacaoIntegral -or !$copia.privado -or [string]$copia.cursor -ne [string]$recibo.cursor){throw 'corte'}
      }catch{$falhas+='copia externa do diario'}
    }
  }catch{$falhas+="diario $ambiente"}
}
# Este alerta mede a idade da ultima prova. Nao consulta o Drive.
try{
  $externo=Get-Content "$PSScriptRoot/externo.json" -Raw|ConvertFrom-Json
  $dias=($agora-([datetimeoffset]::Parse($externo.instante)).UtcDateTime).TotalDays
  if($externo.nome -notmatch '^yf-[0-9]{8}-[0-9]{6}\.zip$' -or $externo.sha256 -notmatch '^[a-f0-9]{64}$' -or
    (Get-FileHash -LiteralPath (Join-Path $PSScriptRoot $externo.nome) -Algorithm SHA256).Hash -ne $externo.sha256){throw 'integridade'}
  if(!$externo.comparacaoIntegral -or !$externo.privado -or $dias -lt -0.01 -or $dias -gt 7){throw 'copia'}
}catch{$falhas+='copia externa'}
$estado=Join-Path $PSScriptRoot 'monitor.json'
$antes=$null
if(Test-Path $estado){try{$antes=Get-Content $estado -Raw|ConvertFrom-Json}catch{}}
$resumo=$falhas -join ', '
$notificado=$false
if($resumo -and ($resumo -ne $antes.problema -or !$antes.aviso)){
  try{$notificado=Enviar-AvisoLocal ("Falha em "+$resumo+". Confira o monitor local.")}catch{}
}elseif($resumo){$notificado=$antes.aviso}
elseif($antes.problema){try{$notificado=Enviar-AvisoLocal 'Servicos, backup e recuperacao voltaram ao normal.'}catch{}}
$relato=[ordered]@{instante=$agora.ToString('o');ok=(!$resumo);problema=$resumo;aviso=$notificado;web=$web}
$json=$relato|ConvertTo-Json -Depth 8 -Compress
[IO.File]::WriteAllText($estado,$json)
[IO.File]::AppendAllText((Join-Path $PSScriptRoot ('monitor-'+$agora.ToString('yyyy-MM')+'.jsonl')),$json+[Environment]::NewLine)
if($resumo){exit 1}
