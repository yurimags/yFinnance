$ErrorActionPreference='Stop'
& "$PSScriptRoot/validar-pasta.ps1"
$principal=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().User.Value) -LogonType Interactive -RunLevel Limited
foreach($tipo in @('Backup','Recuperacao','Monitor')){
  $nome="yFinnance-$tipo"
  if(Get-ScheduledTask -TaskName $nome -ErrorAction SilentlyContinue){throw "Existente: $nome"}
  $monitor=($tipo -eq 'Monitor')
  $exec=if($monitor){"$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"}else{"$PSScriptRoot\runtime\pwsh.exe"}
  $arquivo=if($monitor){'monitor.ps1'}else{'backup.ps1'}
  if(!(Test-Path -LiteralPath $exec) -or !(Test-Path -LiteralPath "$PSScriptRoot\$arquivo")){throw 'Dependencia indisponivel'}
  $argsExec='-WindowStyle Hidden -NoLogo -NoProfile -NonInteractive -File "'+$PSScriptRoot+'\'+$arquivo+'"'
  if($tipo -eq 'Recuperacao'){$argsExec+=' -Recuperar'}
  $acao=New-ScheduledTaskAction -Execute $exec -Argument $argsExec -WorkingDirectory $PSScriptRoot
  $gatilho=switch($tipo){
    'Backup'{New-ScheduledTaskTrigger -Daily -At '09:00'}
    'Recuperacao'{New-ScheduledTaskTrigger -Weekly -DaysOfWeek Saturday -At '11:00'}
    'Monitor'{New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(15) -RepetitionInterval (New-TimeSpan -Minutes 15)}
  }
  $params=@{StartWhenAvailable=$true;AllowStartIfOnBatteries=$true;DontStopIfGoingOnBatteries=$true;MultipleInstances='IgnoreNew';ExecutionTimeLimit=(New-TimeSpan -Minutes 35)}
  if(!$monitor){$params.RestartCount=3;$params.RestartInterval=New-TimeSpan -Minutes 20}
  else{$params.ExecutionTimeLimit=New-TimeSpan -Minutes 3}
  $config=New-ScheduledTaskSettingsSet @params
  Register-ScheduledTask -TaskName $nome -Action $acao -Trigger $gatilho -Principal $principal -Settings $config -Description "yFinnance $tipo - operacao local, conta interativa" | Select-Object TaskName,State
}
