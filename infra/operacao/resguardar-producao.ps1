param(
  [ValidateSet('Preparar','Preflight','Copiar','ConferirAcl')][string]$Modo='Preparar',
  [ValidateSet('direta','pooler-sessao')][string]$Conexao='direta',
  [string]$Destino
)
$ErrorActionPreference='Stop'
$ref='qogpfhaeqlgznkrwanjl'
$base=[IO.Path]::GetFullPath((Join-Path $env:LOCALAPPDATA 'yFinnance/execucao-2026-12-07'))
$dpapi=Join-Path $env:LOCALAPPDATA 'yFinnance/etapa-1/producao/chaves-e-papeis.dpapi'
$ca=Join-Path $env:LOCALAPPDATA 'yFinnance/etapa-1/producao/prod-ca-2021.crt'
$me=[Security.Principal.WindowsIdentity]::GetCurrent().User
$system=[Security.Principal.SecurityIdentifier]::new('S-1-5-18')
function Test-DestinoPrivado([string]$Pasta){
  $p=[IO.Path]::GetFullPath($Pasta)
  if(-not $p.StartsWith($base+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){return $false}
  $atual=Get-Item -LiteralPath $p
  while($atual){if($atual.Attributes -band [IO.FileAttributes]::ReparsePoint){return $false};$atual=$atual.Parent}
  $acl=Get-Acl -LiteralPath $p
  $regras=@($acl.Access)
  if(-not $acl.AreAccessRulesProtected -or $regras.Count -ne 2){return $false}
  $owner=([Security.Principal.NTAccount]::new($acl.Owner)).Translate([Security.Principal.SecurityIdentifier]).Value
  if($owner -ne $me.Value){return $false}
  foreach($r in $regras){
    $sid=$r.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value
    if($sid -notin @($me.Value,$system.Value) -or $r.IsInherited -or $r.AccessControlType -ne 'Allow' -or
      $r.FileSystemRights -ne [Security.AccessControl.FileSystemRights]::FullControl){return $false}
  }
  return $true
}
if($Modo -eq 'ConferirAcl'){if(-not $Destino){throw 'Destino ausente'};Test-DestinoPrivado $Destino | ConvertTo-Json -Compress;exit}
if($Destino){throw 'Destino é gerado exclusivamente em LocalAppData; não informe caminho alternativo'}
if($Modo -eq 'Preparar'){
  [PSCustomObject]@{preparado=$true;projeto=$ref;conexao=$Conexao;copiado=$false;conectado=$false;
    materialDpapiExiste=(Test-Path -LiteralPath $dpapi);caExiste=(Test-Path -LiteralPath $ca);destino='LocalAppData/yFinnance/execucao-2026-12-07/<pasta nova ACL user+SYSTEM>'} | ConvertTo-Json -Compress
  exit
}
if(-not (Test-Path -LiteralPath $ca)){throw 'CA esperada indisponível'}
$nome='resguardo-producao-'+[DateTime]::UtcNow.ToString('yyyyMMdd-HHmmss')+'-'+[Guid]::NewGuid().ToString('N')
$pasta=Join-Path $base $nome
New-Item -ItemType Directory -Path $base -Force | Out-Null
New-Item -ItemType Directory -Path $pasta | Out-Null
$acl=[Security.AccessControl.DirectorySecurity]::new()
$acl.SetOwner($me);$acl.SetAccessRuleProtection($true,$false)
foreach($sid in @($me,$system)){
  $regra=[Security.AccessControl.FileSystemAccessRule]::new($sid,[Security.AccessControl.FileSystemRights]::FullControl,
    [Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit',[Security.AccessControl.PropagationFlags]::None,[Security.AccessControl.AccessControlType]::Allow)
  $acl.AddAccessRule($regra)
}
Set-Acl -LiteralPath $pasta -AclObject $acl
if(-not (Test-DestinoPrivado $pasta)){throw 'ACL incompatível: nenhuma credencial ou conexão foi aberta'}
$claro=$null;$material=$null;$entrada='{}';$filho=$null
try{
  if($Modo -eq 'Copiar'){
    $claro=[Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromHexString(([IO.File]::ReadAllText($dpapi)).Trim()),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
    $material=[Text.Encoding]::Unicode.GetString($claro) | ConvertFrom-Json
    # Somente os dois campos de cifra. Senhas runtime/provisionador não são usadas.
    if($material.dados -notmatch '^[a-f0-9]{64}$' -or $material.indice -notmatch '^[a-f0-9]{64}$'){throw 'Material de cifra incompatível'}
    $entrada=@{dados=$material.dados;indice=$material.indice} | ConvertTo-Json -Compress
  }
  $inicio=[Diagnostics.ProcessStartInfo]::new('node')
  $inicio.ArgumentList.Add((Join-Path $PSScriptRoot 'resguardar-producao.mjs'))
  $inicio.ArgumentList.Add($Modo.ToLowerInvariant());$inicio.ArgumentList.Add($Conexao);$inicio.ArgumentList.Add($pasta)
  $inicio.UseShellExecute=$false;$inicio.CreateNoWindow=$true
  $inicio.RedirectStandardInput=$true;$inicio.RedirectStandardOutput=$true;$inicio.RedirectStandardError=$true
  $filho=[Diagnostics.Process]::Start($inicio)
  $filho.StandardInput.Write($entrada);$filho.StandardInput.Close()
  $outTask=$filho.StandardOutput.ReadToEnd();$errTask=$filho.StandardError.ReadToEnd();$filho.WaitForExit()
  if($filho.ExitCode -ne 0){throw 'Resguardo recusado; nenhum dump foi declarado íntegro. Confira guardas e acesso operacional.'}
  Write-Output $outTask.Trim()
}finally{
  if($claro){[Array]::Clear($claro,0,$claro.Length)};$material=$null;$entrada=$null
  if($filho){$filho.Dispose()}
}
