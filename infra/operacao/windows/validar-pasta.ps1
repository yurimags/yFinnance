# Executar apenas a partir da pasta privada de operacao, nunca do checkout.
$esperado = Join-Path $env:LOCALAPPDATA 'yFinnance\operacao-20261225'
if ([IO.Path]::GetFullPath($PSScriptRoot) -ne [IO.Path]::GetFullPath($esperado)) {
  throw 'Modelo fora da pasta privada de operacao.'
}
$aclRaiz = Get-Acl -LiteralPath $PSScriptRoot
$usuario = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$permitidos = @($usuario,'S-1-5-18')
if (!$aclRaiz.AreAccessRulesProtected -or !$aclRaiz.Access.Count -or
    $aclRaiz.GetOwner([Security.Principal.SecurityIdentifier]).Value -notin $permitidos -or
    ((Get-Item -LiteralPath $PSScriptRoot).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
  throw 'Pasta sem isolamento.'
}
foreach ($regra in $aclRaiz.Access) {
  if ($regra.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -notin $permitidos) {
    throw 'Acesso fora do operador e SYSTEM.'
  }
}
