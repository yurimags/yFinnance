param([Parameter(Mandatory=$true)][string]$Diretorio,[switch]$ConferirAcl,[string]$MaterialDpapi)
$ErrorActionPreference='Stop'
$me=[Security.Principal.WindowsIdentity]::GetCurrent().User
$system=[Security.Principal.SecurityIdentifier]::new('S-1-5-18')
function Test-Privado([string]$Pasta){
 $p=[IO.Path]::GetFullPath($Pasta);$item=Get-Item -LiteralPath $p
 if(-not $item.PSIsContainer){return $false}
 $ancestor=$item;while($ancestor){if($ancestor.Attributes -band [IO.FileAttributes]::ReparsePoint){return $false};$ancestor=$ancestor.Parent}
 $paths=@($p);foreach($n in @('pacote.json','manifesto.yfbackup','frota.yfbackup','papeis.yfbackup')){$paths+=Join-Path $p $n}
 foreach($file in $paths){$a=Get-Acl -LiteralPath $file;$rules=@($a.Access)
  if($file -eq $p -and -not $a.AreAccessRulesProtected){return $false}
  $owner=([Security.Principal.NTAccount]::new($a.Owner)).Translate([Security.Principal.SecurityIdentifier]).Value
  # A Windows process can create files owned by BUILTIN\Administrators while
  # inheriting the two private ACL entries. That group already has host-wide
  # take-ownership privilege. Never accept an unrelated ordinary owner.
  if(($file -eq $p -and $owner -ne $me.Value) -or ($file -ne $p -and $owner -notin @($me.Value,'S-1-5-32-544')) -or $rules.Count -ne 2){return $false}
  foreach($r in $rules){$sid=$r.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value
   if($sid -notin @($me.Value,$system.Value) -or $r.AccessControlType -ne 'Allow' -or $r.FileSystemRights -ne [Security.AccessControl.FileSystemRights]::FullControl){return $false}}
 }
 return $true
}
if($ConferirAcl){try{Test-Privado $Diretorio | ConvertTo-Json -Compress}catch{Write-Output 'false'};exit}
if(-not (Test-Privado $Diretorio)){throw 'Pasta e arquivos precisam de ACL privada usuário/SYSTEM antes de receber material'}
if(-not $MaterialDpapi){throw 'Use Node e stdin para material portátil; este wrapper opcional requer caminho DPAPI explícito'}
$dp=Get-Item -LiteralPath ([IO.Path]::GetFullPath($MaterialDpapi))
if($dp.PSIsContainer -or ($dp.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $dp.Length -gt 65536){throw 'Material DPAPI incompatível'}
$claro=$null;$obj=$null;$entrada=$null;$filho=$null
try{
 $claro=[Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromHexString(([IO.File]::ReadAllText($dp.FullName)).Trim()),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
 $obj=[Text.Encoding]::Unicode.GetString($claro) | ConvertFrom-Json
 if($obj.dados -notmatch '^[a-f0-9]{64}$' -or $obj.indice -notmatch '^[a-f0-9]{64}$'){throw 'Material de cifra incompatível'}
 $entrada=@{chaves=@{'1'=$obj.dados};atual='1';indice=$obj.indice} | ConvertTo-Json -Compress
 $p=[Diagnostics.ProcessStartInfo]::new('node');$p.ArgumentList.Add((Join-Path $PSScriptRoot 'restaurar-producao-offline.mjs'));$p.ArgumentList.Add([IO.Path]::GetFullPath($Diretorio))
 $p.UseShellExecute=$false;$p.CreateNoWindow=$true;$p.RedirectStandardInput=$true;$p.RedirectStandardOutput=$true;$p.RedirectStandardError=$true
 $filho=[Diagnostics.Process]::Start($p);$filho.StandardInput.Write($entrada);$filho.StandardInput.Close()
 $out=$filho.StandardOutput.ReadToEnd();$null=$filho.StandardError.ReadToEnd();$filho.WaitForExit();Write-Output $out.Trim();if($filho.ExitCode -ne 0){exit $filho.ExitCode}
}finally{if($claro){[Array]::Clear($claro,0,$claro.Length)};$obj=$null;$entrada=$null;if($filho){$filho.Dispose()}}
